// Minecraft install (vanilla + Fabric/Quilt/Forge/NeoForge + Mojang Java runtime) and launch.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const installer = require('@xmcl/installer');
const { Version, launch, createMinecraftProcessWatcher } = require('@xmcl/core');
const paths = require('./paths');
const { fetchJson, fetchText } = require('./net');

const events = new EventEmitter();
const running = new Map();   // instanceId -> { proc, startedAt }
const logs = new Map();      // instanceId -> string[]

// ---------- version lists ----------
let manifestCache = null;
async function versionManifest() {
  if (manifestCache && Date.now() - manifestCache.at < 10 * 60e3) return manifestCache.data;
  const data = await fetchJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
  manifestCache = { at: Date.now(), data };
  return data;
}

async function listMinecraftVersions(includeSnapshots) {
  const m = await versionManifest();
  return m.versions
    .filter(v => includeSnapshots ? true : v.type === 'release')
    .map(v => ({ id: v.id, type: v.type, releaseTime: v.releaseTime }));
}

const loaderCache = new Map();
async function cached(key, fn) {
  const hit = loaderCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60e3) return hit.data;
  const data = await fn();
  loaderCache.set(key, { at: Date.now(), data });
  return data;
}

/** NeoForge numbers its builds after the Minecraft version: 1.21.1 -> 21.1.x, 26.1 -> 26.1.x */
function neoforgePrefix(mc) {
  if (mc.startsWith('1.')) {
    const [, minor, patch = '0'] = mc.split('.');
    return `${minor}.${patch}.`;
  }
  return mc + '.';
}

async function listLoaderVersions(type, mc) {
  switch (type) {
    case 'fabric':
      return cached(`fabric:${mc}`, async () => {
        const list = await fetchJson(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mc)}`);
        return list.map(x => ({ version: x.loader.version, stable: !!x.loader.stable }));
      });
    case 'quilt':
      return cached(`quilt:${mc}`, async () => {
        const list = await fetchJson(`https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(mc)}`);
        return list.map(x => ({ version: x.loader.version, stable: !/beta|pre|rc/i.test(x.loader.version) }));
      });
    case 'neoforge':
      return cached(`neoforge:${mc}`, async () => {
        const data = await fetchJson('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge');
        const prefixes = [neoforgePrefix(mc), mc + '.'];
        let list = data.versions.filter(v => prefixes.some(p => v.startsWith(p)));
        if (mc === '1.20.1') {
          const legacy = await fetchJson('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/forge');
          return legacy.versions.filter(v => v.startsWith('1.20.1-')).reverse().map(v => ({ version: v, stable: true, legacy: true }));
        }
        return list.reverse().map(v => ({ version: v, stable: !/beta|alpha/i.test(v) }));
      });
    case 'forge':
      return cached(`forge:${mc}`, async () => {
        const xml = await fetchText('https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml');
        const all = [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map(m => m[1]);
        let promos = {};
        try { promos = (await fetchJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json')).promos || {}; } catch { }
        const rec = promos[`${mc}-recommended`];
        return all.filter(v => v.startsWith(mc + '-')).map(v => v.slice(mc.length + 1)).reverse()
          .map(v => ({ version: v, stable: true, recommended: v === rec || v.startsWith(rec + '-') }));
      });
    default:
      return [];
  }
}

async function latestLoaderVersion(type, mc) {
  const list = await listLoaderVersions(type, mc);
  if (!list.length) throw new Error(`No ${type} release exists for Minecraft ${mc}`);
  return (list.find(x => x.recommended) || list.find(x => x.stable) || list[0]).version;
}

// ---------- install ----------
const shared = () => paths.shared();
const okMarker = (id) => path.join(shared(), 'versions', id, '.campfire-ok');
const isMarked = (id) => fs.existsSync(okMarker(id));
const mark = (id) => { fs.mkdirSync(path.dirname(okMarker(id)), { recursive: true }); fs.writeFileSync(okMarker(id), new Date().toISOString()); };

// Mojang's CDN sometimes drops a few connections; retry the whole step (finished files are skipped).
async function withRetry(fn, task, label, attempts = 4) {
  let last;
  for (let i = 1; i <= attempts; i++) {
    try { return await fn(i - 1); } catch (e) {
      last = e;
      if (i < attempts) { task.update(`${label} — retrying (${i}/${attempts - 1})`); await new Promise(r => setTimeout(r, 1500 * i)); }
    }
  }
  const msg = (last && last.errors && last.errors[0] && last.errors[0].message) || (last && last.message) || String(last);
  throw new Error(`${label} failed: ${msg}`);
}

// Patient connection pool (slow Wi-Fi, WSL/NAT setups time out at undici's 10 s default), and fewer
// parallel downloads on each retry.
// Built like @xmcl/file-transfer's own default agent (retry + redirect interceptors, which it relies on),
// just with longer timeouts and IPv4/IPv6 racing.
const { Agent, interceptors } = require('undici');
const dispatcher = new Agent({
  connect: { timeout: 30000, autoSelectFamily: true, autoSelectFamilyAttemptTimeout: 500 },
  connections: 24, keepAliveTimeout: 30000, headersTimeout: 60000, bodyTimeout: 120000,
}).compose(interceptors.retry({ maxRetries: 3 }), interceptors.redirect({ maxRedirections: 5 }));
const dl = (attempt = 0) => ({
  dispatcher,
  assetsDownloadConcurrency: Math.max(4, 16 >> attempt),
  librariesDownloadConcurrency: Math.max(2, 8 >> attempt),
});
const DL = dl(0);

function trackXmcl(xtask, task, label, from, to) {
  // xmcl discovers sub-downloads as it goes, so progress/total can shrink; never move the bar backwards.
  let best = from;
  return xtask.startAndWait({
    onUpdate() {
      const p = xtask.total > 0 ? xtask.progress / xtask.total : 0;
      best = Math.max(best, from + (to - from) * Math.min(1, p));
      task.update(label, best);
    },
  });
}

async function ensureVanilla(mc, task, from = 0, to = 0.5) {
  if (isMarked(mc)) return;
  const m = await versionManifest();
  const meta = m.versions.find(v => v.id === mc);
  if (!meta) throw new Error(`Unknown Minecraft version ${mc}`);
  task.update(`Downloading Minecraft ${mc}`, from);
  await withRetry((a) => trackXmcl(installer.installTask(meta, shared(), { side: 'client', ...dl(a) }), task, `Downloading Minecraft ${mc}`, from, to), task, `Downloading Minecraft ${mc}`);
  mark(mc);
}

function javaComponentFor(mc) {
  try {
    const json = JSON.parse(fs.readFileSync(path.join(shared(), 'versions', mc, mc + '.json'), 'utf8'));
    return (json.javaVersion && json.javaVersion.component) || 'jre-legacy';
  } catch { return 'java-runtime-delta'; }
}

// Mojang's java runtime index (fetched here because @xmcl's helper passes an option undici 7 rejects).
function javaPlatform() {
  const a = process.arch;
  if (process.platform === 'win32') return a === 'arm64' ? 'windows-arm64' : a === 'ia32' ? 'windows-x86' : 'windows-x64';
  if (process.platform === 'darwin') return a === 'arm64' ? 'mac-os-arm64' : 'mac-os';
  return a === 'ia32' ? 'linux-i386' : 'linux';
}

async function javaManifest(component) {
  const all = await fetchJson(installer.DEFAULT_RUNTIME_ALL_URL);
  const entry = ((all[javaPlatform()] || {})[component] || [])[0];
  if (!entry) throw new Error(`Mojang has no ${component} Java runtime for ${javaPlatform()}`);
  const m = await fetchJson(entry.manifest.url);
  return { files: m.files, target: component, version: entry.version };
}

function ensureExecutable(file) {
  if (process.platform === 'win32') return;
  try { const m = fs.statSync(file).mode; if ((m & 0o111) !== 0o111) fs.chmodSync(file, m | 0o755); } catch { }
}

function javaPaths(component) {
  const dir = path.join(paths.runtime(), component);
  const bin = path.join(dir, 'bin');
  const win = process.platform === 'win32';
  return { dir, java: path.join(bin, win ? 'java.exe' : 'java'), javaw: path.join(bin, win ? 'javaw.exe' : 'java') };
}

async function ensureJava(component, task, from = 0.5, to = 0.7) {
  const p = javaPaths(component);
  const marker = path.join(p.dir, '.campfire-ok');
  if (fs.existsSync(marker) && fs.existsSync(p.java)) { ensureExecutable(p.java); return p; }
  task.update(`Downloading Java (${component})`, from);
  const manifest = await javaManifest(component);
  await withRetry(() => trackXmcl(installer.installJavaRuntimeTask({ destination: p.dir, manifest, dispatcher }), task, `Downloading Java (${component})`, from, to), task, `Downloading Java`);
  // On Linux/macOS the runtime's binaries need the execute bit; Mojang's manifest says which ones.
  if (process.platform !== 'win32') {
    for (const [rel, f] of Object.entries(manifest.files)) {
      if (f.type === 'file' && f.executable) { try { fs.chmodSync(path.join(p.dir, rel), 0o755); } catch { } }
    }
    ensureExecutable(p.java);
  }
  fs.writeFileSync(marker, new Date().toISOString());
  return p;
}

/** Returns { id: version id to launch, ver: resolved loader version }. */
async function ensureLoader(mc, loader, javaExe, task, from = 0.7, to = 0.98) {
  if (!loader || !loader.type || loader.type === 'vanilla') return { id: mc, ver: null };
  let ver = loader.version;
  if (!ver || ver === 'latest') ver = await latestLoaderVersion(loader.type, mc);
  const label = `Installing ${loader.type} ${ver}`;
  task.update(label, from);
  let id;
  const known = knownLoaderId(loader.type, mc, ver);
  if (known && isMarked(known)) return { id: known, ver };
  id = await withRetry(() => installLoaderProfile(loader.type, mc, ver, javaExe), task, label);
  task.update(`Downloading ${loader.type} libraries`, from + (to - from) * 0.5);
  const resolved = await Version.parse(shared(), id);
  await withRetry((a) => trackXmcl(installer.installDependenciesTask(resolved, { side: 'client', ...dl(a) }), task, `Downloading ${loader.type} libraries`, from + (to - from) * 0.5, to), task, `Downloading ${loader.type} libraries`);
  mark(id);
  return { id, ver };
}

async function installLoaderProfile(type, mc, ver, javaExe) {
  let id;
  switch (type) {
    case 'fabric':
      id = await installer.installFabric({ minecraftVersion: mc, version: ver, minecraft: shared(), side: 'client' });
      break;
    case 'quilt':
      id = await installer.installQuiltVersion({ minecraftVersion: mc, version: ver, minecraft: shared(), side: 'client' });
      break;
    case 'neoforge': {
      const legacy = ver.startsWith('1.20.1-');
      id = await installer.installNeoForged(legacy ? 'forge' : 'neoforge', ver, shared(), { java: javaExe, side: 'client', ...DL });
      break;
    }
    case 'forge':
      id = await installer.installForge({ mcversion: mc, version: ver }, shared(), {
        java: javaExe, side: 'client', mavenHost: ['https://maven.minecraftforge.net/'], ...DL,
      });
      break;
    default:
      throw new Error(`Unsupported loader ${type}`);
  }
  return id;
}

function knownLoaderId(type, mc, ver) {
  if (type === 'fabric') return `fabric-loader-${ver}-${mc}`;
  if (type === 'quilt') return `quilt-loader-${ver}-${mc}`;
  if (type === 'neoforge') return ver.startsWith('1.20.1-') ? null : `neoforge-${ver}`;
  return null;
}

/** Make sure everything an instance needs is on disk. Returns { versionId, java }. */
async function ensureInstalled(inst, task) {
  await ensureVanilla(inst.minecraft, task, 0, 0.55);
  const java = await ensureJava(javaComponentFor(inst.minecraft), task, 0.55, 0.72);
  const { id: versionId, ver } = await ensureLoader(inst.minecraft, inst.loader, java.java, task, 0.72, 0.98);
  return { versionId, java, loaderVersion: ver };
}

// ---------- launch ----------
const DEFAULT_JVM = [
  '-XX:+UnlockExperimentalVMOptions', '-XX:+UseG1GC', '-XX:G1NewSizePercent=20', '-XX:G1ReservePercent=20',
  '-XX:MaxGCPauseMillis=50', '-XX:G1HeapRegionSize=32M',
];

function supportsQuickPlay(resolved) {
  return JSON.stringify((resolved.arguments && resolved.arguments.game) || []).includes('quickPlayMultiplayer');
}

// Minecraft prints log4j XML events to stdout; turn them back into "[time] [thread/LEVEL]: message" lines.
function makeLogParser(emit) {
  let rest = '';
  let ev = null;
  return (chunk) => {
    rest += chunk.toString();
    const lines = rest.split(/\r?\n/);
    rest = lines.pop();
    for (const line of lines) {
      const t = line.trim();
      const start = /^<log4j:Event logger="[^"]*" timestamp="(\d+)" level="(\w+)" thread="([^"]*)">/.exec(t);
      if (start) { ev = { ts: Number(start[1]), level: start[2], thread: start[3], raw: '' }; continue; }
      if (ev) {
        if (t.startsWith('</log4j:Event>')) {
          const msg = (/<log4j:Message><!\[CDATA\[([\s\S]*?)\]\]><\/log4j:Message>/.exec(ev.raw) || [])[1] || '';
          const thr = (/<log4j:Throwable><!\[CDATA\[([\s\S]*?)\]\]><\/log4j:Throwable>/.exec(ev.raw) || [])[1] || '';
          const time = new Date(ev.ts).toTimeString().slice(0, 8);
          const [first, ...more] = msg.split(/\r?\n/);
          emit(`[${time}] [${ev.thread}/${ev.level}]: ${first}`);
          more.forEach(l => emit(l));
          thr.split(/\r?\n/).filter(Boolean).forEach(l => emit(l));
          ev = null;
        } else ev.raw += line + '\n';
        continue;
      }
      if (t) emit(line);
    }
  };
}

function pushLog(id, line) {
  let arr = logs.get(id);
  if (!arr) { arr = []; logs.set(id, arr); }
  arr.push(line);
  if (arr.length > 3000) arr.splice(0, arr.length - 3000);
  events.emit('log', { instanceId: id, line });
}

/**
 * opts: { account, memoryMB, jvmArgs[], server: 'host:port' | null, resolution }
 */
async function launchInstance(inst, versionId, java, opts) {
  if (running.has(inst.id)) throw new Error(`${inst.name} is already running`);
  const resolved = await Version.parse(shared(), versionId);
  const acc = opts.account;
  const launchOpts = {
    gamePath: inst.gameDir,
    resourcePath: shared(),
    javaPath: java.javaw,
    version: resolved,
    gameProfile: { name: acc.name, id: acc.id },
    accessToken: acc.type === 'msa' ? acc.mcToken : '0',
    userType: acc.type === 'msa' ? 'msa' : 'legacy',
    properties: {},
    launcherName: 'Campfire',
    launcherBrand: 'Campfire',
    maxMemory: opts.memoryMB,
    minMemory: Math.min(1024, opts.memoryMB),
    extraJVMArgs: [...DEFAULT_JVM, ...(opts.jvmArgs || [])],
    resolution: opts.resolution,
    extraExecOption: { cwd: inst.gameDir, detached: false, windowsHide: false },
    // Attach the error handler the moment the process exists, so a failed spawn can't crash the launcher.
    spawn: (cmd, args, options) => {
      const child = require('child_process').spawn(cmd, args, options);
      child.on('error', (e) => {
        pushLog(inst.id, `[Campfire] Couldn't start Java: ${e.message}`);
        if (running.has(inst.id)) { running.delete(inst.id); events.emit('state', { instanceId: inst.id, state: 'exited', code: -1, playedMs: 0 }); }
      });
      return child;
    },
  };
  if (opts.server) {
    if (supportsQuickPlay(resolved)) launchOpts.quickPlayMultiplayer = opts.server;
    else {
      const [ip, port] = opts.server.split(':');
      launchOpts.server = { ip, port: port ? Number(port) : 25565 };
    }
  }
  fs.mkdirSync(inst.gameDir, { recursive: true });
  logs.set(inst.id, []);
  pushLog(inst.id, `[Campfire] Launching ${inst.name} (${versionId}) as ${acc.name}`);
  const proc = await launch(launchOpts);
  running.set(inst.id, { proc, startedAt: Date.now(), syncMtime: syncStateMtime(inst) });
  events.emit('state', { instanceId: inst.id, state: 'running' });
  proc.stdout && proc.stdout.on('data', makeLogParser(l => pushLog(inst.id, l)));
  proc.stderr && proc.stderr.on('data', makeLogParser(l => pushLog(inst.id, l)));
  const watcher = createMinecraftProcessWatcher(proc);
  watcher.on('minecraft-window-ready', () => events.emit('state', { instanceId: inst.id, state: 'window' }));
  proc.on('exit', (code) => {
    const r = running.get(inst.id);
    running.delete(inst.id);
    pushLog(inst.id, `[Campfire] Game exited with code ${code}`);
    // A server-side sync mod (declared in the feed as sync.stateFile) rewrites its state file, then closes the
    // game, after it updated mods on join. Seeing that file change right before exit means: relaunch.
    const m = syncStateMtime(inst);
    const modsSynced = !!(r && m && m !== r.syncMtime && Date.now() - m < 120000);
    if (modsSynced) pushLog(inst.id, `[Campfire] ${(inst.sync && inst.sync.name) || 'The server'} updated the mods and closed the game.`);
    events.emit('state', { instanceId: inst.id, state: 'exited', code, killed: !!(r && r.killed), modsSynced, syncName: inst.sync && inst.sync.name, playedMs: r ? Date.now() - r.startedAt : 0 });
  });
  return proc;
}

/** Path of the instance's sync-mod state file (feed: sync.stateFile, relative to the game folder), or null. */
function syncStatePath(inst) {
  const rel = inst.sync && inst.sync.stateFile;
  if (!rel || path.isAbsolute(rel) || String(rel).split(/[\\/]/).includes('..')) return null;
  return path.join(inst.gameDir, rel);
}

function syncStateMtime(inst) {
  const p = syncStatePath(inst);
  try { return p ? fs.statSync(p).mtimeMs : 0; } catch { return 0; }
}

function kill(instanceId) {
  const r = running.get(instanceId);
  if (r) { r.killed = true; r.proc.kill(); }
}

module.exports = {
  events, listMinecraftVersions, listLoaderVersions, latestLoaderVersion, ensureInstalled,
  launchInstance, kill, isRunning: (id) => running.has(id), runningIds: () => [...running.keys()],
  getLog: (id) => logs.get(id) || [],
};

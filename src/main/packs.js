// Modpack import (.mrpack / CurseForge zip) and the server-pack sync engine.
//
// Every file a pack or server feed puts into an instance is recorded in
// .campfire/managed.json. On the next sync, managed files that the pack no longer
// lists are deleted, while anything the player added by hand is left alone.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { open, readAllEntries, readEntry } = require('@xmcl/unzip');
const paths = require('./paths');
const store = require('./store');
const instances = require('./instances');
const { fetchJson, download, downloadMany, fileMatches, fetchRaw } = require('./net');

const NEVER_OVERWRITE = new Set(['options.txt', 'servers.dat', 'optionsof.txt', 'optionsshaders.txt']);

async function openZip(file) {
  const zip = await open(file, { lazyEntries: true, autoClose: false });
  const entries = await readAllEntries(zip);
  return { zip, entries };
}

function safeRel(rel) {
  const norm = path.posix.normalize(String(rel).replace(/\\/g, '/'));
  if (norm.startsWith('../') || norm.startsWith('/') || /^[a-z]:/i.test(norm) || norm.includes('/../')) throw new Error('Unsafe path in pack: ' + rel);
  return norm;
}

// Files a pack must never install: per-player secrets, and the server list Campfire manages itself.
const SKIP = [/^automodpack\/\.private\//i, /^servers\.dat$/i, /^usercache\.json$/i, /^launcher_accounts/i, /^logs\//i, /^crash-reports\//i];
const skipRel = (rel) => SKIP.some(r => r.test(rel));

function loaderFromDeps(deps = {}) {
  const mc = deps.minecraft;
  if (deps['fabric-loader']) return { minecraft: mc, loader: { type: 'fabric', version: deps['fabric-loader'] } };
  if (deps['quilt-loader']) return { minecraft: mc, loader: { type: 'quilt', version: deps['quilt-loader'] } };
  if (deps.neoforge) return { minecraft: mc, loader: { type: 'neoforge', version: deps.neoforge } };
  if (deps.forge) return { minecraft: mc, loader: { type: 'forge', version: deps.forge } };
  return { minecraft: mc, loader: null };
}

/** Read an .mrpack into a "desired files" map: rel -> { urls, sha1 } | { zipEntry } */
async function readMrpack(file) {
  const { zip, entries } = await openZip(file);
  const indexEntry = entries.find(e => e.fileName === 'modrinth.index.json');
  if (!indexEntry) throw new Error('Not a Modrinth pack (modrinth.index.json missing)');
  const index = JSON.parse((await readEntry(zip, indexEntry)).toString('utf8'));
  const desired = new Map();
  for (const f of index.files || []) {
    if (f.env && f.env.client === 'unsupported') continue;
    desired.set(safeRel(f.path), { urls: f.downloads, sha1: f.hashes && f.hashes.sha1, size: f.fileSize });
  }
  for (const prefix of ['overrides/', 'client-overrides/']) {
    for (const e of entries) {
      if (!e.fileName.startsWith(prefix) || e.fileName.endsWith('/')) continue;
      const rel = safeRel(e.fileName.slice(prefix.length));
      if (!skipRel(rel)) desired.set(rel, { zip, entry: e });
    }
  }
  return { index, desired, zip, ...loaderFromDeps(index.dependencies) };
}

/** Read a CurseForge modpack zip into desired files. Needs a CurseForge API key. */
async function readCurseForgeZip(file) {
  const { zip, entries } = await openZip(file);
  const mEntry = entries.find(e => e.fileName === 'manifest.json');
  if (!mEntry) throw new Error('Not a CurseForge pack (manifest.json missing)');
  const manifest = JSON.parse((await readEntry(zip, mEntry)).toString('utf8'));
  const cf = require('./content');
  const fileIds = manifest.files.map(f => f.fileID);
  const modIds = [...new Set(manifest.files.map(f => f.projectID))];
  const [filesRes, modsRes] = await Promise.all([
    cf.cfApi('/v1/mods/files', { json: { fileIds } }),
    cf.cfApi('/v1/mods', { json: { modIds } }),
  ]);
  const classOf = Object.fromEntries(modsRes.data.map(m => [m.id, m.classId]));
  const nameOf = Object.fromEntries(modsRes.data.map(m => [m.id, { name: m.name, url: m.links && m.links.websiteUrl }]));
  const desired = new Map();
  const blocked = [];
  for (const f of filesRes.data) {
    const folder = cf.CF_FOLDER[classOf[f.modId]] || 'mods';
    const sha1 = (f.hashes || []).find(h => h.algo === 1);
    if (!f.downloadUrl) { blocked.push({ name: (nameOf[f.modId] || {}).name || f.fileName, file: f.fileName, url: ((nameOf[f.modId] || {}).url || '') + '/files/' + f.id, folder }); continue; }
    desired.set(`${folder}/${f.fileName}`, { urls: [f.downloadUrl], sha1: sha1 && sha1.value });
  }
  const overrides = (manifest.overrides || 'overrides') + '/';
  for (const e of entries) {
    if (!e.fileName.startsWith(overrides) || e.fileName.endsWith('/')) continue;
    const rel = safeRel(e.fileName.slice(overrides.length));
    if (!skipRel(rel)) desired.set(rel, { zip, entry: e });
  }
  const mc = manifest.minecraft.version;
  const primary = (manifest.minecraft.modLoaders || []).find(l => l.primary) || manifest.minecraft.modLoaders[0];
  let loader = null;
  if (primary) {
    const [type, ...rest] = primary.id.split('-');
    loader = { type: type === 'fabric' ? 'fabric' : type, version: rest.join('-') };
  }
  return { manifest, desired, zip, blocked, minecraft: mc, loader, name: manifest.name, version: manifest.version };
}

/** Prism/MultiMC instance export: read Minecraft + loader from mmc-pack.json. */
function loaderFromMmcPack(json) {
  const comps = (json && json.components) || [];
  const v = (uid) => (comps.find(c => c.uid === uid) || {}).version;
  const mc = v('net.minecraft');
  const pairs = [['net.neoforged', 'neoforge'], ['net.minecraftforge', 'forge'], ['net.fabricmc.fabric-loader', 'fabric'], ['org.quiltmc.quilt-loader', 'quilt']];
  for (const [uid, type] of pairs) if (v(uid)) return { minecraft: mc, loader: { type, version: v(uid) } };
  return { minecraft: mc, loader: null };
}

/**
 * A plain zip of a game folder (mods/, config/, shaderpacks/, options.txt …), optionally wrapped in one
 * top-level folder ("MyPack/mods/…") or a Prism export (".minecraft/" + mmc-pack.json).
 */
async function readFolderZip(file) {
  const { zip, entries } = await openZip(file);
  const files = entries.filter(e => !e.fileName.endsWith('/'));
  const GAME_DIRS = /^(mods|config|resourcepacks|shaderpacks|kubejs|defaultconfigs|scripts|\.minecraft)$/i;
  const tops = new Set(files.map(e => e.fileName.split('/')[0]));
  let prefix = '';
  if (tops.size === 1 && files.every(e => e.fileName.includes('/'))) {
    const t = [...tops][0];
    if (!GAME_DIRS.test(t)) prefix = t + '/';
  }
  let info = { minecraft: null, loader: null };
  const mmc = files.find(e => e.fileName === prefix + 'mmc-pack.json');
  if (mmc) { try { info = loaderFromMmcPack(JSON.parse((await readEntry(zip, mmc)).toString('utf8'))); } catch { } }
  const desired = new Map();
  let icon = null;
  for (const e of files) {
    let rel = e.fileName.slice(prefix.length);
    if (rel.startsWith('.minecraft/')) rel = rel.slice('.minecraft/'.length);
    else if (/^(instance\.cfg|mmc-pack\.json|patches\/)/i.test(rel)) continue;
    if (rel === 'icon.png') { icon = e; continue; }
    rel = safeRel(rel);
    if (!rel || skipRel(rel)) continue;
    desired.set(rel, { zip, entry: e });
  }
  return { desired, zip, icon, name: prefix ? prefix.slice(0, -1) : null, ...info };
}

/** Open any supported pack: .mrpack, CurseForge zip, or plain game-folder zip. */
async function readAnyPack(file) {
  const { zip, entries } = await openZip(file);
  const names = new Set(entries.map(e => e.fileName));
  let isCf = false;
  if (names.has('manifest.json')) {
    try { isCf = !!JSON.parse((await readEntry(zip, entries.find(e => e.fileName === 'manifest.json'))).toString('utf8')).minecraft; } catch { }
  }
  closeZip(zip);
  if (names.has('modrinth.index.json')) return readMrpack(file);
  if (isCf) return readCurseForgeZip(file);
  return readFolderZip(file);
}

/** Write desired files into an instance and prune managed files that went away. */
async function applyDesired(inst, desired, task, { from = 0, to = 1, label = 'Syncing files' } = {}) {
  const mFile = path.join(instances.metaDir(inst.id), 'managed.json');
  const prev = store.readJson(mFile, { files: {} }).files || {};
  const next = {};
  const downloads = [];
  const extracts = [];
  for (const [rel, d] of desired) {
    const dest = path.join(inst.gameDir, rel);
    if (d.entry) { extracts.push({ rel, dest, d }); continue; }
    // A player may have disabled a managed mod: keep it disabled if it's the same file.
    if (d.sha1 && await fileMatches(dest + '.disabled', d.sha1)) { next[rel] = d.sha1; continue; }
    downloads.push({ urls: d.urls, dest, sha1: d.sha1 });
    next[rel] = d.sha1 || true;
  }
  const total = downloads.length + extracts.length || 1;
  const step = (n) => from + (to - from) * Math.min(1, n / total);
  task.update(`${label}: ${total} files`, from);
  await downloadMany(downloads, {
    concurrency: 8,
    onProgress: (done) => task.update(`${label}: ${done}/${total}`, step(done)),
  });
  let n = downloads.length;
  for (const { rel, dest, d } of extracts) {
    n++;
    if (n % 10 === 0 || n === total) task.update(`${label}: ${n}/${total}`, step(n));
    const base = path.basename(rel);
    if (NEVER_OVERWRITE.has(base) && fs.existsSync(dest)) { next[rel] = true; continue; }
    const buf = await readEntry(d.zip, d.entry);
    await fs.promises.mkdir(path.dirname(dest), { recursive: true });
    await fs.promises.writeFile(dest, buf);
    next[rel] = crypto.createHash('sha1').update(buf).digest('hex');
  }
  // Remove files the pack used to manage but no longer lists.
  let removed = 0;
  for (const rel of Object.keys(prev)) {
    if (next[rel]) continue;
    for (const p of [path.join(inst.gameDir, rel), path.join(inst.gameDir, rel + '.disabled')]) {
      try { await fs.promises.unlink(p); removed++; } catch { }
    }
  }
  store.writeJsonAtomic(mFile, { files: next, updated: Date.now() });
  task.update(`${label}: done${removed ? `, removed ${removed} old file(s)` : ''}`, to);
}

function closeZip(z) { try { z && z.close(); } catch { } }

async function importPackFile(file, task, opts = {}) {
  const isMr = /\.mrpack$/i.test(file);
  task.update('Reading pack', 0.02);
  const pack = isMr ? await readMrpack(file) : await readAnyPack(file);
  try {
    if (!pack.minecraft) throw new Error("This zip doesn't say which Minecraft version it's for. Create an instance with the right version and loader, then drop the files into its folder.");
    const name = opts.name || pack.name || (pack.index && pack.index.name) || path.basename(file).replace(/\.(mrpack|zip)$/i, '');
    const inst = instances.create({
      name, minecraft: pack.minecraft, loader: pack.loader, iconRemote: opts.iconUrl || null,
      extra: { packVersion: (pack.index && pack.index.versionId) || pack.version || null, source: opts.source || null },
    });
    if (opts.iconUrl) await instances.setIconFromUrl(inst.id, opts.iconUrl);
    await applyDesired(inst, pack.desired, task, { from: 0.05, to: 0.95, label: 'Downloading mods' });
    return { instance: instances.get(inst.id), blocked: pack.blocked || [] };
  } finally { closeZip(pack.zip); }
}

// ---------- server packs ----------
function serverHash(server) {
  const relevant = { minecraft: server.minecraft, loader: server.loader, pack: server.pack, mods: server.mods, files: server.files };
  return crypto.createHash('sha1').update(JSON.stringify(relevant)).digest('hex').slice(0, 16);
}

async function resolveModrinthMod(spec, mc, loaderType) {
  // spec: "slug" | "slug@versionId"
  const [idOrSlug, versionId] = spec.split('@');
  let version;
  if (versionId) version = await fetchJson(`https://api.modrinth.com/v2/version/${versionId}`);
  else {
    const q = new URLSearchParams({ game_versions: JSON.stringify([mc]) });
    if (loaderType) q.set('loaders', JSON.stringify([loaderType]));
    const list = await fetchJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(idOrSlug)}/version?${q}`);
    version = list.find(v => v.version_type === 'release') || list[0];
    if (!version) throw new Error(`${idOrSlug} has no version for ${loaderType || 'vanilla'} ${mc}`);
  }
  const file = version.files.find(f => f.primary) || version.files[0];
  return { filename: file.filename, url: file.url, sha1: file.hashes.sha1 };
}

function mb(n) { return (n / 1048576).toFixed(0) + ' MB'; }

/** Download (or reuse) a server's pack into the cache, keeping only the newest copy per server. */
/** A pack pinned by sha256/sha1/version only changes when the feed changes. Anything else is a "living" pack:
 *  the file behind its URL can be replaced, and Campfire checks its revision on every Play. */
function isPinned(p) { return !!(p && (p.sha256 || p.sha1 || p.version)); }

/** Current revision of a server's pack: the pin, or the host's ETag / Last-Modified+size. null if unreachable. */
async function packRevision(server) {
  const p = server && server.pack;
  if (!p || !p.url) return null;
  if (isPinned(p)) return String(p.sha256 || p.sha1 || p.version);
  try {
    const res = await fetchRaw(p.url, { method: 'HEAD', timeout: 10000 });
    const etag = res.headers.get('etag');
    const lm = res.headers.get('last-modified');
    return etag || (lm ? lm + '|' + (res.headers.get('content-length') || '') : null);
  } catch { return null; }
}

async function fetchServerPack(server, task, from = 0, to = 0.3) {
  const p = server.pack;
  const rev = server._packRev || p.sha256 || p.sha1 || p.version || '';
  const key = crypto.createHash('sha1').update(p.url + '|' + rev).digest('hex').slice(0, 12);
  const ext = /\.mrpack(\?|$)/i.test(p.url) ? '.mrpack' : '.zip';
  const dir = path.join(paths.cache(), 'packs');
  const packFile = path.join(dir, `${server.id}-${key}${ext}`);
  const pinned = !!(p.sha256 || p.sha1);
  if (pinned || !fs.existsSync(packFile)) {   // pinned: download() re-checks the hash and skips if unchanged
    task.update('Downloading server pack', from);
    await download(p.url, packFile, {
      sha1: p.sha1, sha256: p.sha256,
      onProgress: (got, total) => task.update(`Downloading server pack ${mb(got)}${total ? ' / ' + mb(total) : ''}`, total ? from + (to - from) * (got / total) : null),
    });
  }
  try {
    for (const f of fs.readdirSync(dir)) if (f.startsWith(server.id + '-') && path.join(dir, f) !== packFile && !f.endsWith('.part')) fs.unlinkSync(path.join(dir, f));
  } catch { }
  return packFile;
}

/** Bring a server instance in line with its feed entry. */
async function syncServer(inst, server, task) {
  const desired = new Map();
  let zipToClose = null;
  try {
    if (server.pack && server.pack.url) {
      const packFile = await fetchServerPack(server, task, 0.02, 0.32);
      task.update('Reading server pack', 0.33);
      const pack = await readAnyPack(packFile);
      zipToClose = pack.zip;
      for (const [k, v] of pack.desired) desired.set(k, v);
    }
    const loaderType = inst.loader ? inst.loader.type : null;
    for (const m of server.mods || []) {
      const spec = typeof m === 'string' ? m : (m.modrinth || '');
      if (!spec) continue;
      const clean = spec.replace(/^modrinth:/, '');
      task.update(`Resolving ${clean}`);
      const r = await resolveModrinthMod(clean, inst.minecraft, loaderType);
      desired.set(`mods/${r.filename}`, { urls: [r.url], sha1: r.sha1 });
    }
    for (const f of server.files || []) {
      desired.set(safeRel(f.path), { urls: [f.url], sha1: f.sha1 });
    }
    await applyDesired(inst, desired, task, { from: 0.34, to: 0.6, label: 'Installing server files' });
  } finally { closeZip(zipToClose); }
}

/** Loader/Minecraft for a server entry, falling back to its pack's dependencies. */
async function serverGameInfo(server) {
  if (server.minecraft) return { minecraft: server.minecraft, loader: server.loader && server.loader.type !== 'vanilla' ? server.loader : null };
  if (server.pack && server.pack.url) {
    const packFile = await fetchServerPack(server, { update() { } });
    const pack = await readAnyPack(packFile);
    closeZip(pack.zip);
    if (pack.minecraft) return { minecraft: pack.minecraft, loader: pack.loader };
  }
  throw new Error(`Server "${server.name}" has no Minecraft version in the feed`);
}

module.exports = { isPinned, packRevision, importPackFile, syncServer, serverHash, serverGameInfo, readMrpack, readAnyPack, readFolderZip, applyDesired, loaderFromDeps };

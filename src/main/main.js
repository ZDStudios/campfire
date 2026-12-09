// Campfire main process: window, IPC API, and the install → update → launch pipeline.
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');

const paths = require('./paths');
const store = require('./store');
const auth = require('./auth');
const game = require('./game');
const instances = require('./instances');
const packs = require('./packs');
const content = require('./content');
const feed = require('./feed');
const tasks = require('./tasks');
const { installServer, addToServerList, resetServer, userAddedFiles, trustAutomodpack, syncInfo } = require('./servers');
const updater = require('./updater');
const brand = require('../brand.json');

const DEV = process.env.CAMPFIRE_DEV === '1' || process.argv.includes('--dev');
let win = null;

// Recording mode (scripts/record-video.js): fixed 1x scale so frames are exactly 1280x800.
if (process.env.CAMPFIRE_RECORD) app.commandLine.appendSwitch('force-device-scale-factor', '1');
// A custom data folder (tests, side-by-side copies) gets its own userData and so its own single-instance lock.
if (process.env.CAMPFIRE_HOME) app.setPath('userData', process.env.CAMPFIRE_HOME);
if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
app.setAppUserModelId('network.campfire.launcher');

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

tasks.bus.on('change', list => send('tasks', list));
updater.events.on('state', st => send('update-state', st));
game.events.on('log', e => send('game-log', e));
game.events.on('state', e => {
  send('game-state', e);
  if (e.state === 'exited') {
    try {
      const inst = instances.get(e.instanceId);
      instances.update(inst.id, { playtimeMs: (inst.playtimeMs || 0) + (e.playedMs || 0) });
    } catch { }
    const s = store.getSettings();
    if (s.onLaunch === 'minimize' && win && game.runningIds().length === 0) { win.restore(); win.show(); }
    if (e.modsSynced && !e.killed) {
      // The server's sync mod just brought the mods in line and closed the game: start it again for them.
      const now = Date.now();
      const recent = (autoRestarts.get(e.instanceId) || []).filter(t => now - t < 5 * 60e3);
      if (recent.length < 2) {
        autoRestarts.set(e.instanceId, [...recent, now]);
        send('sync-restart', { instanceId: e.instanceId, name: e.syncName || null });
        setTimeout(() => play(e.instanceId, { join: true }).catch(err => send('game-crash', { instanceId: e.instanceId, code: err.message })), 2500);
        return;
      }
    }
    if (!e.killed && e.code && e.code !== 0 && (e.playedMs || 0) < 120000) send('game-crash', { instanceId: e.instanceId, code: e.code });
  }
  if (e.state === 'window') {
    const s = store.getSettings();
    if (s.onLaunch === 'minimize' && win) win.minimize();
    if (s.onLaunch === 'close') app.quit();
  }
});

// ---------- play pipeline ----------
const busy = new Set();
const autoRestarts = new Map();   // instanceId -> timestamps of sync-mod auto-restarts

async function play(instanceId, { join } = {}) {
  if (busy.has(instanceId)) throw new Error('Already working on this instance');
  if (game.isRunning(instanceId)) throw new Error('Already running');
  busy.add(instanceId);
  let inst = instances.get(instanceId);
  try {
    return await tasks.run(`Starting ${inst.name}`, async (task) => {
      const s = store.getSettings();
      if (!s.selectedAccount) throw new Error('Sign in with a Microsoft account first (Settings → Accounts).');
      task.update('Checking account', 0.01);
      const account = await auth.ensureFresh(s.selectedAccount);

      let server = null;
      if (inst.serverId) {
        task.update('Checking for server updates', 0.02);
        server = await feed.find(inst.serverId, { force: true }).catch(() => null);
        if (server && packs.serverHash(server) !== inst.serverHash) {
          task.update('Updating to the latest server pack', 0.03);
          inst = await installServer(server.id, task);
        } else if (server && server.pack && server.pack.url && !packs.isPinned(server.pack)) {
          // Living pack: same link, new content. Sync before launching so the mods match the server exactly.
          task.update('Checking the server pack', 0.03);
          const rev = await packs.packRevision(server);
          if (rev && rev !== inst.packRev) {
            task.update('The server pack changed: updating', 0.03);
            inst = await installServer(server.id, task);
          }
        }
      }
      const scaled = inst.serverId ? { update: (d, p) => task.update(d, p == null ? null : 0.6 + p * 0.35) } : task;
      const { versionId, java, loaderVersion } = await game.ensureInstalled(inst, scaled);
      if (server) {
        await addToServerList(inst, server); trustAutomodpack(inst, server);
        inst = instances.update(inst.id, { sync: syncInfo(server) });
      }
      const pin = inst.loader && inst.loader.version === 'latest' && loaderVersion ? { loader: { ...inst.loader, version: loaderVersion } } : {};
      instances.update(inst.id, { versionId, lastPlayed: Date.now(), ...pin });

      const address = join !== false && (inst.autoJoin !== false) ? (server ? server.address : (inst.server && inst.server.address)) : null;
      task.update('Launching Minecraft', 0.97);
      const jvm = `${s.jvmArgs || ''} ${inst.jvmArgs || ''}`.trim().split(/\s+/).filter(Boolean);
      await game.launchInstance(inst, versionId, java, {
        account, memoryMB: inst.memoryMB || s.memoryMB, jvmArgs: jvm,
        server: address || null, resolution: s.resolution,
      });
      return true;
    }, { instanceId });
  } finally { busy.delete(instanceId); }
}

// ---------- IPC API ----------
const api = {
  'app.info': () => ({ name: brand.name, tagline: brand.tagline, updateUrl: brand.updateUrl || '', version: app.getVersion(), dev: DEV, dataDir: paths.root(), totalMemMB: Math.round(require('os').totalmem() / 1048576) }),
  'settings.get': () => store.getSettings(),
  'settings.set': (patch) => store.setSettings(patch),

  'accounts.list': () => ({ accounts: auth.listAccounts(), selected: store.getSettings().selectedAccount }),
  'accounts.login': () => auth.login(win),
  'accounts.remove': (id) => auth.removeAccount(id),
  'accounts.select': (id) => store.setSettings({ selectedAccount: id }),
  'accounts.addOffline': (name) => { if (!DEV) throw new Error('Offline accounts are disabled'); return auth.addOffline(name); },

  'feed.load': (force) => feed.load({ force }),
  'feed.status': (address) => feed.status(address),
  'servers.install': async (serverId) => {
    const s = await feed.find(serverId);
    return tasks.run(`Installing ${s ? s.name : serverId}`, (task) => installServer(serverId, task), { instanceId: 'server-' + serverId });
  },
  'servers.play': async (serverId) => {
    const id = 'server-' + serverId;
    if (!instances.exists(id)) await api['servers.install'](serverId);
    return play(id, { join: true });
  },
  'servers.resync': async (serverId) => {
    const s = await feed.find(serverId);
    return tasks.run(`Re-downloading ${s ? s.name : serverId}`, (task) => installServer(serverId, task), { instanceId: 'server-' + serverId });
  },
  'servers.reset': async (serverId) => {
    const s = await feed.find(serverId);
    return tasks.run(`Resetting ${s ? s.name : serverId}`, (task) => resetServer(serverId, task), { instanceId: 'server-' + serverId });
  },
  'servers.userAdded': (serverId) => {
    const id = 'server-' + serverId;
    return instances.exists(id) ? userAddedFiles(instances.get(id)) : [];
  },
  'servers.needsUpdate': async (serverId) => {
    const id = 'server-' + serverId;
    if (!instances.exists(id)) return null;
    const s = await feed.find(serverId);
    return s ? packs.serverHash(s) !== instances.get(id).serverHash : false;
  },

  'instances.list': () => instances.list().map(i => ({ ...i, running: game.isRunning(i.id) })),
  'instances.get': (id) => ({ ...instances.get(id), running: game.isRunning(id) }),
  'instances.create': async (opts) => {
    const inst = instances.create(opts);
    tasks.run(`Preparing ${inst.name}`, async (task) => {
      const r = await game.ensureInstalled(inst, task);
      instances.update(inst.id, { versionId: r.versionId });
    }, { instanceId: inst.id }).catch(() => { });
    return inst;
  },
  'instances.update': (id, patch) => instances.update(id, patch),
  'instances.remove': async (id) => { if (game.isRunning(id)) throw new Error('Close the game first'); await instances.remove(id); },
  'instances.duplicate': (id) => instances.duplicate(id),
  'instances.openFolder': (id, sub) => {
    const inst = instances.get(id);
    const p = sub ? path.join(inst.gameDir, sub) : inst.gameDir;
    fs.mkdirSync(p, { recursive: true });
    return shell.openPath(p);
  },
  'instances.pickIcon': async (id) => {
    const r = await dialog.showOpenDialog(win, { filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return instances.get(id);
    return instances.setIconFromFile(id, r.filePaths[0]);
  },
  'instances.play': (id, opts) => play(id, opts),
  'instances.kill': (id) => game.kill(id),
  'instances.log': (id) => game.getLog(id),
  'instances.repair': async (id) => {
    const inst = instances.get(id);
    const shared = paths.shared();
    for (const v of [inst.minecraft, inst.versionId].filter(Boolean)) {
      try { fs.unlinkSync(path.join(shared, 'versions', v, '.campfire-ok')); } catch { }
    }
    return tasks.run(`Repairing ${inst.name}`, (task) => game.ensureInstalled(inst, task));
  },

  'content.list': (id, kind) => instances.listContent(id, kind),
  'content.toggle': (id, kind, file) => instances.toggleContent(id, kind, file),
  'content.delete': (id, kind, file) => instances.deleteContent(id, kind, file),
  'content.checkUpdates': (id, kind) => instances.checkUpdates(id, kind),
  'content.applyUpdates': (id, kind, updates) => tasks.run('Updating mods', async (task) => {
    const entries = Object.entries(updates);
    let n = 0;
    for (const [file, upd] of entries) {
      task.update(`Updating ${upd.filename}`, n++ / entries.length);
      await instances.applyUpdate(id, kind, file, upd);
    }
  }),
  'content.addFiles': async (id, kind, filePaths) => {
    const inst = instances.get(id);
    const dir = path.join(inst.gameDir, instances.KINDS[kind] || 'mods');
    fs.mkdirSync(dir, { recursive: true });
    for (const f of filePaths) fs.copyFileSync(f, path.join(dir, path.basename(f)));
  },

  'mc.versions': (snapshots) => game.listMinecraftVersions(snapshots),
  'mc.loaders': (type, mc) => game.listLoaderVersions(type, mc),

  'browse.search': (source, opts) => content.search(source, opts),
  'browse.project': (source, id) => content.project(source, id),
  'browse.versions': (source, id, opts) => content.versions(source, id, opts),
  'browse.install': (source, projectId, instanceId, opts = {}) =>
    tasks.run(`Installing ${opts.title || 'content'}`, (task) => content.installToInstance(source, projectId, instanceId, { ...opts, task })),
  'browse.installModpack': (source, projectId, opts = {}) =>
    tasks.run(`Installing ${opts.title || 'modpack'}`, async (task) => {
      const r = await content.installModpack(source, projectId, { ...opts, task });
      tasks.run(`Preparing ${r.instance.name}`, (t2) => game.ensureInstalled(r.instance, t2)).catch(() => { });
      return r;
    }),

  'import.pick': async () => {
    const r = await dialog.showOpenDialog(win, { filters: [{ name: 'Modpacks', extensions: ['mrpack', 'zip'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    return api['import.file'](r.filePaths[0]);
  },
  'import.file': (file) => tasks.run(`Importing ${path.basename(file)}`, async (task) => {
    const r = await packs.importPackFile(file, task);
    tasks.run(`Preparing ${r.instance.name}`, (t2) => game.ensureInstalled(r.instance, t2)).catch(() => { });
    return r;
  }),
  'tasks.list': () => tasks.snapshot(),

  'update.state': () => updater.getState(),
  'update.check': () => updater.check({ manual: true }),
  'update.download': () => updater.downloadAndInstall(),
  'update.install': () => updater.restartAndInstall(),

  'shell.open': (url) => { if (/^https?:\/\//i.test(url)) return shell.openExternal(url); },
  'shell.openData': () => shell.openPath(paths.root()),
  'win.minimize': () => win.minimize(),
  'win.maximize': () => (win.isMaximized() ? win.unmaximize() : win.maximize()),
  'win.close': () => win.close(),
};

ipcMain.handle('call', async (_e, method, ...args) => {
  const fn = api[method];
  if (!fn) throw new Error('Unknown API ' + method);
  try {
    return await fn(...args);
  } catch (e) {
    // Electron strips custom error props; keep the message readable.
    throw new Error(e && e.message ? e.message : String(e));
  }
});

// ---------- window ----------
function createWindow() {
  nativeTheme.themeSource = 'dark';
  win = new BrowserWindow({
    width: 1260, height: 800, minWidth: 980, minHeight: 640,
    frame: false, show: false, backgroundColor: '#14110f',
    title: brand.name,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      devTools: DEV,
      backgroundThrottling: !process.env.CAMPFIRE_CAPTURE && !process.env.CAMPFIRE_RECORD,
    },
  });
  win.removeMenu();
  if (DEV) win.webContents.on('console-message', (e) => console.log(`[renderer:${e.level}] ${e.message} (${(e.sourceId || '').split('/').pop()}:${e.lineNumber})`));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  win.on('maximize', () => send('win-state', { maximized: true }));
  win.on('unmaximize', () => send('win-state', { maximized: false }));
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { hash: process.env.CAMPFIRE_ROUTE || '' });
  if (process.env.CAMPFIRE_RECORD) startRecording();
  win.once('ready-to-show', () => {
    if (process.env.CAMPFIRE_RECORD) { win.setContentSize(1280, 800); win.setPosition(-5000, 0); win.showInactive(); return; }
    if (!process.env.CAMPFIRE_CAPTURE) return win.show();
    win.setPosition(-5000, 0); win.showInactive();   // off-screen but rendering, for screenshots
  });

  // Verification helper: CAMPFIRE_CAPTURE=out.png renders the page offscreen and saves a screenshot.
  if (process.env.CAMPFIRE_CAPTURE) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        if (process.env.CAMPFIRE_CAPTURE_JS) {
          try { const r = await win.webContents.executeJavaScript(process.env.CAMPFIRE_CAPTURE_JS); if (r !== undefined) console.log('capture js =>', typeof r === 'string' ? r : JSON.stringify(r)); } catch (e) { console.log('capture js error', e.message); }
          await new Promise(r => setTimeout(r, Number(process.env.CAMPFIRE_CAPTURE_JS_WAIT || 1500)));
        }
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.CAMPFIRE_CAPTURE, /\.jpe?g$/i.test(process.env.CAMPFIRE_CAPTURE) ? img.toJPEG(86) : img.toPNG());
        app.quit();
      }, Number(process.env.CAMPFIRE_CAPTURE_DELAY || 2500));
    });
  }
}

// ---------- video recording (dev tool) ----------
// Captures frames off-screen while a director script (CAMPFIRE_DIRECTOR) drives the UI. The script talks back with
// console.log('REC:speed:3' | 'REC:pause' | 'REC:resume' | 'REC:end'). Frame times use a virtual clock that stops while
// paused and runs faster at speed > 1, so frames.txt (ffconcat) plays back at the intended pace.
function startRecording() {
  const out = process.env.CAMPFIRE_RECORD;
  const fps = Number(process.env.CAMPFIRE_RECORD_FPS || 30);
  fs.mkdirSync(out, { recursive: true });
  let speed = 1, paused = true, ended = false, vt = 0, last = 0, n = 0;
  const frames = [];
  win.webContents.on('console-message', (e) => {
    const m = String(e.message || '');
    if (!m.startsWith('REC:')) { if (m.startsWith('DIRECTOR')) console.log(m); return; }
    const [, cmd, arg] = m.split(':');
    if (cmd === 'speed') speed = Number(arg) || 1;
    if (cmd === 'pause') paused = true;
    if (cmd === 'resume') { paused = false; last = Date.now(); }
    if (cmd === 'end') ended = true;
  });
  win.webContents.once('did-finish-load', async () => {
    const script = fs.readFileSync(process.env.CAMPFIRE_DIRECTOR, 'utf8');
    win.webContents.executeJavaScript(script).catch(err => { console.log('director error', err.message); ended = true; });
    while (!ended) {
      const t0 = Date.now();
      if (!paused) {
        vt += (t0 - last) * speed; last = t0;
        const img = await win.webContents.capturePage();
        const file = `f${String(n++).padStart(6, '0')}.jpg`;
        fs.writeFileSync(path.join(out, file), img.toJPEG(92));
        frames.push({ file, t: vt });
      }
      await new Promise(r => setTimeout(r, Math.max(1, 1000 / fps - (Date.now() - t0))));
    }
    const lines = ['ffconcat version 1.0'];
    frames.forEach((f, i) => {
      const next = frames[i + 1] ? frames[i + 1].t : f.t + 1000 / fps;
      lines.push(`file ${f.file}`, `duration ${Math.max(0.001, (next - f.t) / 1000).toFixed(4)}`);
    });
    if (frames.length) lines.push(`file ${frames[frames.length - 1].file}`);
    fs.writeFileSync(path.join(out, 'frames.txt'), lines.join('\n'));
    console.log(`recorded ${frames.length} frames, ${(vt / 1000).toFixed(1)}s of video`);
    app.quit();
  });
}

app.whenReady().then(() => {
  fs.mkdirSync(paths.root(), { recursive: true });
  createWindow();
  if (!process.env.CAMPFIRE_CAPTURE && !process.env.CAMPFIRE_RECORD) updater.startAutoCheck((st) => send('update-available', st));
});
app.on('window-all-closed', () => app.quit());

// Self-updates from brand.json's updateUrl (GitHub Releases, or a folder on your own server).
//
// - Installed Windows copy (NSIS) and Linux AppImage: electron-updater downloads the new version in the
//   background and installs it on restart.
// - Portable exe / .deb / anything else: we read campfire.json from the same folder, download the matching
//   file, and either launch the new portable exe or open the .deb in the system installer.
const { app, shell } = require('electron');
const { EventEmitter } = require('events');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const store = require('./store');
const tasks = require('./tasks');
const { fetchJson, download } = require('./net');

const brand = require('../brand.json');
const UPDATE_URL = (brand.updateUrl || '').replace(/\/$/, '');
const events = new EventEmitter();

const state = { status: 'idle', current: app.getVersion(), version: null, notes: '', progress: 0, error: null, mode: null, checkedAt: 0 };
function set(patch) { Object.assign(state, patch); events.emit('state', { ...state }); }

function mode() {
  if (!app.isPackaged || !UPDATE_URL) return 'dev';
  if (process.platform === 'win32') return process.env.PORTABLE_EXECUTABLE_FILE ? 'portable' : 'nsis';
  if (process.platform === 'linux') return process.env.APPIMAGE ? 'appimage' : 'manual';
  return 'manual';
}

function newer(a, b) {   // is a > b (semver-ish)
  const pa = String(a).split(/[.-]/).map(n => parseInt(n, 10) || 0), pb = String(b).split(/[.-]/).map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

let au = null;
function autoUpdater() {
  if (au) return au;
  au = require('electron-updater').autoUpdater;
  au.autoDownload = false;
  au.autoInstallOnAppQuit = !process.env.CAMPFIRE_CAPTURE;   // test/screenshot runs never install anything
  au.logger = null;
  au.setFeedURL({ provider: 'generic', url: UPDATE_URL });
  // Installer builds ship resources/app-update.yml; if it's ever missing, write an equivalent one.
  const shipped = path.join(process.resourcesPath, 'app-update.yml');
  if (!fs.existsSync(shipped)) {
    const own = path.join(app.getPath('userData'), 'app-update.yml');
    fs.writeFileSync(own, `provider: generic
url: ${UPDATE_URL}
updaterCacheDirName: campfire-launcher-updater
`);
    au.updateConfigPath = own;
  }
  au.on('download-progress', (p) => { set({ progress: p.percent / 100 }); if (dlTask) dlTask.update(`${Math.round(p.percent)}% · ${(p.bytesPerSecond / 1048576).toFixed(1)} MB/s`, p.percent / 100); });
  au.on('update-downloaded', () => { set({ status: 'ready', progress: 1 }); if (dlTask) { dlTask.done('Ready. Restart to finish'); dlTask = null; } });
  au.on('error', (e) => { set({ status: 'error', error: String(e && e.message || e) }); if (dlTask) { dlTask.fail(e); dlTask = null; } });
  return au;
}

let manifest = null;   // campfire.json, used by every mode for notes and by the manual modes for downloads
let dlTask = null;

async function check({ manual = false } = {}) {
  const m = mode();
  set({ mode: m, error: null });
  if (m === 'dev') { set({ status: 'none', checkedAt: Date.now() }); return { ...state }; }
  if (['checking', 'downloading'].includes(state.status)) return { ...state };
  if (state.status === 'ready') return { ...state };
  set({ status: 'checking' });
  try {
    manifest = await fetchJson(`${UPDATE_URL}/campfire.json?t=${Date.now()}`, { timeout: 15000 });
    if (!newer(manifest.version, app.getVersion())) { set({ status: 'none', version: manifest.version, checkedAt: Date.now() }); return { ...state }; }
    if (m === 'nsis' || m === 'appimage') {
      const r = await autoUpdater().checkForUpdates();
      if (!r || !r.updateInfo || !newer(r.updateInfo.version, app.getVersion())) { set({ status: 'none', checkedAt: Date.now() }); return { ...state }; }
    }
    set({ status: 'available', version: manifest.version, notes: manifest.notes || '', checkedAt: Date.now() });
  } catch (e) {
    const why = e.status === 404 ? 'no release has been published yet' : e.status ? `the update server answered ${e.status}` : e.message;
    set({ status: manual ? 'error' : 'idle', error: `Couldn't check for updates: ${why}.`, checkedAt: Date.now() });
  }
  return { ...state };
}

function manualFile() {
  const f = (manifest && manifest.files) || {};
  const m = mode();
  if (m === 'portable') return f.winPortable;
  if (process.platform === 'linux') return f.linuxDeb || f.linuxAppImage;
  return f.winSetup;
}

async function downloadAndInstall() {
  const m = mode();
  if (state.status !== 'available') return { ...state };
  set({ status: 'downloading', progress: 0 });
  dlTask = tasks.create(`Updating Campfire to ${state.version}`);
  if (m === 'nsis' || m === 'appimage') {
    autoUpdater().downloadUpdate().catch(() => { });
    return { ...state };
  }
  // Manual modes: download the file ourselves.
  try {
    const file = manualFile();
    if (!file) throw new Error('No download for this platform in campfire.json');
    const dir = m === 'portable' ? path.dirname(process.env.PORTABLE_EXECUTABLE_FILE) : app.getPath('downloads');
    const dest = path.join(dir, file.name);
    await download(`${UPDATE_URL}/${encodeURIComponent(file.name)}`, dest, {
      sha256: file.sha256,
      onProgress: (got, total) => { const p = total ? got / total : 0; set({ progress: p }); dlTask.update(`${(got / 1048576).toFixed(0)} / ${(total / 1048576).toFixed(0)} MB`, p); },
    });
    set({ status: 'ready', progress: 1, downloadedFile: dest });
    dlTask.done('Ready. Restart to finish'); dlTask = null;
  } catch (e) {
    set({ status: 'error', error: e.message });
    if (dlTask) { dlTask.fail(e); dlTask = null; }
  }
  return { ...state };
}

function restartAndInstall() {
  const m = mode();
  if (state.status !== 'ready') return;
  if (m === 'nsis' || m === 'appimage') { setImmediate(() => autoUpdater().quitAndInstall(true, true)); return; }
  const file = state.downloadedFile;
  if (m === 'portable' && file) {
    // Start the new portable exe, then leave. The old exe stays next to it; delete it whenever you like.
    spawn(file, [], { detached: true, stdio: 'ignore' }).unref();
    app.quit();
    return;
  }
  if (file) shell.openPath(file);   // .deb → system package installer
}

let timer = null;
function startAutoCheck(onAvailable) {
  const run = async () => {
    if (store.getSettings().autoUpdate === false) return;
    const before = state.status;
    const s = await check();
    if (s.status === 'available' && before !== 'available') onAvailable(s);
  };
  setTimeout(run, 1500);   // soon after boot: the window shows the prompt as soon as the check finishes
  clearInterval(timer);
  timer = setInterval(run, 4 * 3600e3);
}

module.exports = { events, check, downloadAndInstall, restartAndInstall, startAutoCheck, getState: () => ({ ...state, mode: mode() }), newer };

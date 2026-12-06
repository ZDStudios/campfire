// Where Campfire keeps its data. Everything lives under one root so the
// portable exe and the installed copy share instances, accounts and caches.
const path = require('path');
const os = require('os');

// Many home networks (and WSL) hand out IPv6 DNS answers without working IPv6; prefer IPv4 everywhere.
// paths.js is loaded first by every main-process module, so this applies app-wide.
require('dns').setDefaultResultOrder('ipv4first');

let electronApp = null;
try {
  const e = require('electron');
  if (e && typeof e === 'object' && e.app) electronApp = e.app;
} catch { /* running under plain node (tests) */ }

function root() {
  if (process.env.CAMPFIRE_HOME) return process.env.CAMPFIRE_HOME;
  if (electronApp) return electronApp.getPath('userData');
  return path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'Campfire');
}

module.exports = {
  root,
  shared: () => path.join(root(), 'shared'),        // assets, libraries, versions (shared by all instances)
  instances: () => path.join(root(), 'instances'),  // one folder per instance
  runtime: () => path.join(root(), 'runtime'),      // Mojang java runtimes
  cache: () => path.join(root(), 'cache'),          // downloaded packs, feed cache, icons
  appDir: () => path.join(__dirname, '..', '..'),
};

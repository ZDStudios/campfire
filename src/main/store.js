// Settings (plain JSON) and accounts (encrypted with Windows DPAPI via safeStorage).
const fs = require('fs');
const path = require('path');
const paths = require('./paths');

let safeStorage = null;
try {
  const e = require('electron');
  if (e && typeof e === 'object') safeStorage = e.safeStorage;
} catch { }

const DEFAULTS = {
  setupDone: false,
  theme: 'ember',
  memoryMB: 4096,
  jvmArgs: '',
  onLaunch: 'minimize',       // minimize | keep | close
  feedUrls: null,             // null = use brand.json defaults
  cfApiKey: '',
  showSnapshots: false,
  autoUpdate: true,
  selectedAccount: null,
  resolution: { width: 1280, height: 720, fullscreen: false },
};

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

const settingsFile = () => path.join(paths.root(), 'settings.json');
const accountsFile = () => path.join(paths.root(), 'accounts.dat');

function getSettings() {
  return { ...DEFAULTS, ...readJson(settingsFile(), {}) };
}

function setSettings(patch) {
  const next = { ...getSettings(), ...patch };
  writeJsonAtomic(settingsFile(), next);
  return next;
}

function getAccounts() {
  try {
    const raw = fs.readFileSync(accountsFile());
    let text;
    if (raw.slice(0, 4).toString() === 'PLN:') text = raw.slice(4).toString('utf8');
    else if (safeStorage && safeStorage.isEncryptionAvailable()) text = safeStorage.decryptString(raw);
    else return [];
    return JSON.parse(text);
  } catch { return []; }
}

function saveAccounts(list) {
  const text = JSON.stringify(list);
  if (safeStorage && safeStorage.isEncryptionAvailable()) {
    writeJsonAtomic(accountsFile(), safeStorage.encryptString(text));
  } else {
    writeJsonAtomic(accountsFile(), Buffer.from('PLN:' + text, 'utf8'));
  }
}

module.exports = { getSettings, setSettings, getAccounts, saveAccounts, readJson, writeJsonAtomic };

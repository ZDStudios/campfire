// Instances: each one is a folder with instance.json and a minecraft/ game directory.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const paths = require('./paths');
const store = require('./store');
const { fetchJson, hashFile, download } = require('./net');

const KINDS = { mods: 'mods', resourcepacks: 'resourcepacks', shaderpacks: 'shaderpacks' };

function dirOf(id) { return path.join(paths.instances(), id); }
function metaDir(id) { return path.join(dirOf(id), '.campfire'); }

function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'instance';
}

function hydrate(raw) {
  const dir = dirOf(raw.id);
  const iconFile = path.join(dir, 'icon.png');
  return {
    ...raw,
    dir,
    gameDir: path.join(dir, 'minecraft'),
    iconUrl: fs.existsSync(iconFile) ? pathToFileURL(iconFile).href + '?v=' + (raw.iconRev || 0) : (raw.iconRemote || null),
  };
}

function list() {
  let ids = [];
  try { ids = fs.readdirSync(paths.instances()); } catch { return []; }
  return ids.map(id => {
    const j = store.readJson(path.join(dirOf(id), 'instance.json'), null);
    return j ? hydrate(j) : null;
  }).filter(Boolean).sort((a, b) => (b.lastPlayed || b.created || 0) - (a.lastPlayed || a.created || 0));
}

function get(id) {
  const j = store.readJson(path.join(dirOf(id), 'instance.json'), null);
  if (!j) throw new Error('Instance not found');
  return hydrate(j);
}

function exists(id) { return fs.existsSync(path.join(dirOf(id), 'instance.json')); }

function save(inst) {
  const { dir, gameDir, iconUrl, ...raw } = inst;
  store.writeJsonAtomic(path.join(dirOf(raw.id), 'instance.json'), raw);
  return hydrate(raw);
}

function create({ id, name, minecraft, loader, iconRemote, serverId, group, extra }) {
  if (!name || !minecraft) throw new Error('Name and Minecraft version are required');
  let finalId = id || `${slug(name)}-${crypto.randomBytes(2).toString('hex')}`;
  fs.mkdirSync(path.join(dirOf(finalId), 'minecraft'), { recursive: true });
  const inst = {
    id: finalId, name, minecraft,
    loader: loader && loader.type && loader.type !== 'vanilla' ? { type: loader.type, version: loader.version || 'latest' } : null,
    created: Date.now(), lastPlayed: 0, playtimeMs: 0,
    memoryMB: null, jvmArgs: '', iconRemote: iconRemote || null, serverId: serverId || null, group: group || null,
    ...(extra || {}),
  };
  return save(inst);
}

function update(id, patch) {
  const cur = get(id);
  const allowed = ['name', 'memoryMB', 'jvmArgs', 'minecraft', 'loader', 'group', 'lastPlayed', 'playtimeMs', 'versionId', 'iconRemote', 'iconRev', 'server', 'serverHash', 'packVersion', 'autoJoin', 'sync', 'packRev'];
  for (const k of Object.keys(patch)) if (allowed.includes(k)) cur[k] = patch[k];
  return save(cur);
}

async function setIconFromUrl(id, url) {
  try {
    const dest = path.join(dirOf(id), 'icon.png');
    await download(url, dest);
    const cur = get(id);
    return update(id, { iconRev: (cur.iconRev || 0) + 1 });
  } catch { return get(id); }
}

function setIconFromFile(id, file) {
  fs.copyFileSync(file, path.join(dirOf(id), 'icon.png'));
  const cur = get(id);
  return update(id, { iconRev: (cur.iconRev || 0) + 1 });
}

function setIconFromDataUrl(id, dataUrl) {
  const b64 = String(dataUrl).replace(/^data:image\/\w+;base64,/, '');
  fs.writeFileSync(path.join(dirOf(id), 'icon.png'), Buffer.from(b64, 'base64'));
  const cur = get(id);
  return update(id, { iconRev: (cur.iconRev || 0) + 1 });
}

async function remove(id) {
  await fs.promises.rm(dirOf(id), { recursive: true, force: true, maxRetries: 3 });
}

async function duplicate(id) {
  const src = get(id);
  const copy = create({ name: src.name + ' (copy)', minecraft: src.minecraft, loader: src.loader });
  await fs.promises.cp(src.gameDir, copy.gameDir, { recursive: true });
  return update(copy.id, { memoryMB: src.memoryMB, jvmArgs: src.jvmArgs });
}

// ---------- content (mods / resource packs / shaders) ----------
/**
 * Mods a server-side sync mod installed. The feed names its state file (sync.stateFile, relative to the game
 * folder); we read its "managed" list (array of file names, or an object keyed by file name).
 */
function syncModManaged(gameDir, stateFile) {
  if (!stateFile || path.isAbsolute(stateFile) || String(stateFile).split(/[\\/]/).includes('..')) return new Set();
  const st = store.readJson(path.join(gameDir, stateFile), null);
  const m = st && st.managed;
  const names = Array.isArray(m) ? m : (m && typeof m === 'object' ? Object.keys(m) : []);
  return new Set(names.map(n => String(n).split(/[\\/]/).pop()));
}

/** Files Campfire's pack sync manages, plus mods the server's sync mod manages. */
function managedPaths(id) {
  const m = store.readJson(path.join(metaDir(id), 'managed.json'), { files: {} });
  const out = { ...(m.files || {}) };
  try {
    const inst = store.readJson(path.join(dirOf(id), 'instance.json'), {});
    const stateFile = inst.sync && inst.sync.stateFile;
    for (const n of syncModManaged(path.join(dirOf(id), 'minecraft'), stateFile)) out[`mods/${n}`] = 'sync-mod';
  } catch { }
  return out;
}

async function hashCached(id, file, rel) {
  const cacheFile = path.join(metaDir(id), 'hashes.json');
  const cache = store.readJson(cacheFile, {});
  const st = await fs.promises.stat(file);
  const key = rel;
  const hit = cache[key];
  if (hit && hit.size === st.size && hit.mtime === st.mtimeMs) return hit.sha1;
  const sha1 = await hashFile(file);
  cache[key] = { size: st.size, mtime: st.mtimeMs, sha1 };
  store.writeJsonAtomic(cacheFile, cache);
  return sha1;
}

const projectMetaCache = new Map();

async function lookupModrinth(hashes) {
  const need = hashes.filter(h => !projectMetaCache.has(h));
  if (need.length) {
    try {
      const versions = await fetchJson('https://api.modrinth.com/v2/version_files', { json: { hashes: need, algorithm: 'sha1' } });
      const projectIds = [...new Set(Object.values(versions).map(v => v.project_id))];
      const projects = projectIds.length
        ? await fetchJson(`https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(projectIds))}`)
        : [];
      const byId = Object.fromEntries(projects.map(p => [p.id, p]));
      for (const h of need) {
        const v = versions[h];
        const p = v && byId[v.project_id];
        projectMetaCache.set(h, p ? {
          projectId: p.id, slug: p.slug, title: p.title, icon: p.icon_url, description: p.description,
          versionNumber: v.version_number, versionId: v.id,
        } : null);
      }
    } catch { /* offline: show filenames */ }
  }
  return Object.fromEntries(hashes.map(h => [h, projectMetaCache.get(h) || null]));
}

function prettyName(file) {
  return file.replace(/\.disabled$/, '').replace(/\.(jar|zip)$/i, '')
    .replace(/[-_+](mc)?\d[\w.+-]*$/i, '').replace(/[-_]/g, ' ').trim() || file;
}

async function listContent(id, kind = 'mods') {
  const inst = get(id);
  const folder = path.join(inst.gameDir, KINDS[kind] || 'mods');
  let files = [];
  try { files = await fs.promises.readdir(folder); } catch { return []; }
  files = files.filter(f => /\.(jar|zip)(\.disabled)?$/i.test(f));
  const managed = managedPaths(id);
  const items = [];
  for (const f of files) {
    const full = path.join(folder, f);
    const rel = `${KINDS[kind]}/${f}`;
    let st;
    try { st = await fs.promises.stat(full); } catch { continue; }
    if (!st.isFile()) continue;
    const sha1 = await hashCached(id, full, rel).catch(() => null);
    items.push({
      file: f, rel, enabled: !f.endsWith('.disabled'), size: st.size, sha1,
      managed: !!(managed[rel] || managed[rel.replace(/\.disabled$/, '')]),
      name: prettyName(f),
    });
  }
  const meta = await lookupModrinth(items.map(i => i.sha1).filter(Boolean));
  for (const i of items) {
    const m = i.sha1 && meta[i.sha1];
    if (m) Object.assign(i, { name: m.title, icon: m.icon, projectId: m.projectId, slug: m.slug, version: m.versionNumber, description: m.description });
  }
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

function toggleContent(id, kind, file) {
  const folder = path.join(get(id).gameDir, KINDS[kind]);
  const from = path.join(folder, file);
  const to = file.endsWith('.disabled') ? from.slice(0, -'.disabled'.length) : from + '.disabled';
  fs.renameSync(from, to);
}

async function deleteContent(id, kind, file) {
  await fs.promises.unlink(path.join(get(id).gameDir, KINDS[kind], file));
}

/** Find newer Modrinth versions for installed mods. Returns { [file]: {versionId, versionNumber, url, sha1, filename} } */
async function checkUpdates(id, kind = 'mods') {
  const inst = get(id);
  const items = (await listContent(id, kind)).filter(i => i.sha1 && i.projectId && !i.managed);
  if (!items.length) return {};
  const body = { hashes: items.map(i => i.sha1), algorithm: 'sha1' };
  if (kind === 'mods') {
    body.loaders = inst.loader ? [inst.loader.type] : ['minecraft'];
    body.game_versions = [inst.minecraft];
  } else {
    body.game_versions = [inst.minecraft];
  }
  const latest = await fetchJson('https://api.modrinth.com/v2/version_files/update', { json: body });
  const out = {};
  for (const i of items) {
    const v = latest[i.sha1];
    if (!v) continue;
    const file = v.files.find(f => f.primary) || v.files[0];
    if (!file || file.hashes.sha1 === i.sha1) continue;
    out[i.file] = { versionId: v.id, versionNumber: v.version_number, url: file.url, sha1: file.hashes.sha1, filename: file.filename };
  }
  return out;
}

async function applyUpdate(id, kind, oldFile, upd) {
  const folder = path.join(get(id).gameDir, KINDS[kind]);
  const disabled = oldFile.endsWith('.disabled');
  await download(upd.url, path.join(folder, upd.filename + (disabled ? '.disabled' : '')), { sha1: upd.sha1 });
  if (oldFile !== upd.filename + (disabled ? '.disabled' : '')) {
    try { await fs.promises.unlink(path.join(folder, oldFile)); } catch { }
  }
}

module.exports = {
  syncModManaged, managedPaths,
  list, get, exists, create, update, remove, duplicate, setIconFromUrl, setIconFromFile, setIconFromDataUrl,
  listContent, toggleContent, deleteContent, checkUpdates, applyUpdate, dirOf, metaDir, KINDS, slug,
};

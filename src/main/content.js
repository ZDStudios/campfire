// Modrinth + CurseForge: search, project details, versions, and install into instances.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const store = require('./store');
const paths = require('./paths');
const instances = require('./instances');
const { fetchJson, download } = require('./net');

const MR = 'https://api.modrinth.com/v2';
const CF = 'https://api.curseforge.com';
const CF_CLASS = { mod: 6, modpack: 4471, resourcepack: 12, shader: 6552 };
const CF_FOLDER = { 6: 'mods', 12: 'resourcepacks', 6552: 'shaderpacks' };
const CF_LOADER = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
const FOLDER = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' };

function cfKey() {
  const k = store.getSettings().cfApiKey;
  if (!k) {
    const e = new Error('CurseForge needs an API key. Get a free one at console.curseforge.com and paste it in Settings → Integrations.');
    e.code = 'NO_CF_KEY';
    throw e;
  }
  return k;
}

function cfApi(p, opts = {}) {
  return fetchJson(CF + p, { ...opts, headers: { 'x-api-key': cfKey(), ...(opts.headers || {}) } });
}

// ---------- search ----------
async function search(source, { query = '', type = 'mod', mc, loader, offset = 0, limit = 24, sort = 'relevance' }) {
  if (source === 'curseforge') {
    const q = new URLSearchParams({
      gameId: '432', classId: String(CF_CLASS[type]), searchFilter: query, index: String(offset), pageSize: String(limit),
      sortField: sort === 'downloads' ? '6' : sort === 'updated' ? '3' : '2', sortOrder: 'desc',
    });
    if (mc) q.set('gameVersion', mc);
    if (loader && type === 'mod' && CF_LOADER[loader]) q.set('modLoaderType', String(CF_LOADER[loader]));
    const r = await cfApi(`/v1/mods/search?${q}`);
    return {
      total: Math.min(r.pagination.totalCount, 10000),
      hits: r.data.map(m => ({
        source: 'curseforge', id: String(m.id), slug: m.slug, title: m.name, description: m.summary,
        icon: m.logo && m.logo.thumbnailUrl, author: (m.authors[0] || {}).name, downloads: m.downloadCount,
        updated: m.dateModified, categories: (m.categories || []).map(c => c.name).slice(0, 3), type,
        url: m.links && m.links.websiteUrl,
      })),
    };
  }
  const facets = [[`project_type:${type}`]];
  if (mc) facets.push([`versions:${mc}`]);
  if (loader && (type === 'mod' || type === 'modpack') && loader !== 'vanilla') facets.push([`categories:${loader}`]);
  const q = new URLSearchParams({ query, offset: String(offset), limit: String(limit), index: sort, facets: JSON.stringify(facets) });
  const r = await fetchJson(`${MR}/search?${q}`);
  return {
    total: r.total_hits,
    hits: r.hits.map(h => ({
      source: 'modrinth', id: h.project_id, slug: h.slug, title: h.title, description: h.description,
      icon: h.icon_url, author: h.author, downloads: h.downloads, updated: h.date_modified,
      categories: (h.display_categories || h.categories || []).slice(0, 3), type: h.project_type,
      gallery: h.featured_gallery || (h.gallery && h.gallery[0]) || null, url: `https://modrinth.com/${h.project_type}/${h.slug}`,
    })),
  };
}

async function project(source, id) {
  if (source === 'curseforge') {
    const [m, d] = await Promise.all([cfApi(`/v1/mods/${id}`), cfApi(`/v1/mods/${id}/description`).catch(() => ({ data: '' }))]);
    const p = m.data;
    return {
      source, id: String(p.id), title: p.name, description: p.summary, body: d.data, bodyFormat: 'html',
      icon: p.logo && p.logo.thumbnailUrl, downloads: p.downloadCount, url: p.links.websiteUrl,
      gallery: (p.screenshots || []).map(s => s.url).slice(0, 8), authors: p.authors.map(a => a.name),
    };
  }
  const p = await fetchJson(`${MR}/project/${id}`);
  return {
    source, id: p.id, title: p.title, description: p.description, body: p.body, bodyFormat: 'markdown',
    icon: p.icon_url, downloads: p.downloads, url: `https://modrinth.com/${p.project_type}/${p.slug}`,
    gallery: (p.gallery || []).map(g => g.url).slice(0, 8), type: p.project_type,
    gameVersions: p.game_versions, loaders: p.loaders,
  };
}

async function versions(source, id, { mc, loader, type } = {}) {
  if (source === 'curseforge') {
    const q = new URLSearchParams({ pageSize: '50' });
    if (mc) q.set('gameVersion', mc);
    if (loader && CF_LOADER[loader] && type !== 'resourcepack' && type !== 'shader') q.set('modLoaderType', String(CF_LOADER[loader]));
    const r = await cfApi(`/v1/mods/${id}/files?${q}`);
    return r.data.map(f => ({
      id: String(f.id), name: f.displayName, number: f.fileName, type: ['', 'release', 'beta', 'alpha'][f.releaseType] || 'release',
      gameVersions: f.gameVersions, date: f.fileDate, downloads: f.downloadCount,
      file: { url: f.downloadUrl, filename: f.fileName, sha1: ((f.hashes || []).find(h => h.algo === 1) || {}).value },
      deps: (f.dependencies || []).filter(d => d.relationType === 3).map(d => String(d.modId)),
    }));
  }
  const q = new URLSearchParams();
  if (mc) q.set('game_versions', JSON.stringify([mc]));
  if (loader && loader !== 'vanilla' && (type === 'mod' || type === 'modpack' || !type)) q.set('loaders', JSON.stringify([loader]));
  const list = await fetchJson(`${MR}/project/${id}/version?${q}`);
  return list.map(v => {
    const f = v.files.find(x => x.primary) || v.files[0];
    return {
      id: v.id, name: v.name, number: v.version_number, type: v.version_type, gameVersions: v.game_versions,
      loaders: v.loaders, date: v.date_published, downloads: v.downloads,
      file: f && { url: f.url, filename: f.filename, sha1: f.hashes.sha1 },
      deps: v.dependencies.filter(d => d.dependency_type === 'required').map(d => ({ projectId: d.project_id, versionId: d.version_id })),
    };
  });
}

// ---------- install into an instance ----------
async function installedProjectIds(inst, kind) {
  try {
    const items = await instances.listContent(inst.id, kind);
    return new Set(items.map(i => i.projectId).filter(Boolean));
  } catch { return new Set(); }
}

/**
 * Install a mod / resource pack / shader into an instance, plus required dependencies (Modrinth).
 * Returns { installed: [filename], skipped: [{name, reason, url}] }
 */
async function installToInstance(source, projectId, instanceId, { versionId, type = 'mod', task } = {}) {
  const inst = instances.get(instanceId);
  const loader = inst.loader ? inst.loader.type : null;
  const folder = FOLDER[type] || 'mods';
  const installed = [];
  const skipped = [];
  const have = await installedProjectIds(inst, folder);
  const seen = new Set();

  async function one(pid, vid, isDep) {
    if (seen.has(pid)) return;
    seen.add(pid);
    if (isDep && have.has(pid)) return;
    const list = await versions(source, pid, { mc: inst.minecraft, loader: type === 'mod' ? loader : null, type });
    let v = vid ? list.find(x => x.id === vid) : (list.find(x => x.type === 'release') || list[0]);
    if (!v && vid && source === 'modrinth') {
      const raw = await fetchJson(`${MR}/version/${vid}`);
      const f = raw.files.find(x => x.primary) || raw.files[0];
      v = { id: raw.id, file: { url: f.url, filename: f.filename, sha1: f.hashes.sha1 }, deps: [] };
    }
    if (!v) { skipped.push({ name: pid, reason: `No version for ${loader || 'vanilla'} ${inst.minecraft}` }); return; }
    if (!v.file || !v.file.url) {
      skipped.push({ name: v.file ? v.file.filename : pid, reason: 'The author blocks third-party downloads. Download it manually.', url: `https://www.curseforge.com/projects/${pid}` });
      return;
    }
    if (task) task.update(`Downloading ${v.file.filename}`);
    await download(v.file.url, path.join(inst.gameDir, folder, v.file.filename), { sha1: v.file.sha1 });
    installed.push(v.file.filename);
    for (const d of v.deps || []) {
      if (source === 'modrinth') { if (d.projectId) await one(d.projectId, d.versionId, true); }
      else await one(d, null, true);
    }
  }
  await one(projectId, versionId, false);
  return { installed, skipped };
}

/** Install a modpack from Modrinth/CurseForge as a new instance. */
async function installModpack(source, projectId, { versionId, task } = {}) {
  const packs = require('./packs');
  const proj = await project(source, projectId);
  const list = await versions(source, projectId, { type: 'modpack' });
  const v = versionId ? list.find(x => x.id === versionId) : (list.find(x => x.type === 'release') || list[0]);
  if (!v || !v.file || !v.file.url) throw new Error('This modpack has no downloadable version');
  task.update(`Downloading ${proj.title}`, 0.01);
  const key = crypto.createHash('sha1').update(v.file.url).digest('hex').slice(0, 16);
  const file = path.join(paths.cache(), 'packs', key + (source === 'modrinth' ? '.mrpack' : '.zip'));
  await download(v.file.url, file, { sha1: v.file.sha1 });
  const res = await packs.importPackFile(file, task, { name: proj.title, iconUrl: proj.icon, source: { source, projectId, versionId: v.id } });
  try { fs.unlinkSync(file); } catch { }
  return res;
}

module.exports = { search, project, versions, installToInstance, installModpack, cfApi, CF_FOLDER };

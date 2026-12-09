// Installing / updating a server from the feed into its own instance.
const fs = require('fs');
const path = require('path');
const feed = require('./feed');
const packs = require('./packs');
const game = require('./game');
const instances = require('./instances');
const nbt = require('./nbt');
const store = require('./store');

async function addToServerList(inst, server) {
  if (!server || !server.address) return;
  let icon = null;
  try { const st = await feed.status(server.address); icon = st.favicon; } catch { }
  try { nbt.upsertServer(path.join(inst.gameDir, 'servers.dat'), { name: server.name, ip: server.address, icon }); } catch (e) { console.error('servers.dat', e); }
}

/**
 * AutoModpack asks players to confirm the server's certificate fingerprint on first join.
 * If the feed lists it (automodpack.fingerprint), trust it up front so nobody has to paste anything.
 */
function trustAutomodpack(inst, server) {
  const fp = server.automodpack && server.automodpack.fingerprint;
  if (!fp || !server.address) return;
  const host = server.address.replace(/:\d+$/, '').toLowerCase();
  const file = path.join(inst.gameDir, 'automodpack', '.private', 'automodpack-known-hosts.json');
  const data = store.readJson(file, { hosts: {} });
  data.hosts = data.hosts || {};
  if (data.hosts[host] === fp) return;
  data.hosts[host] = fp;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

async function installServer(serverId, task) {
  const server = await feed.find(serverId, { force: true });
  if (!server) throw new Error('That server is no longer in the feed');
  const id = 'server-' + server.id;
  const info = await packs.serverGameInfo(server);
  let inst;
  if (instances.exists(id)) {
    inst = instances.update(id, { name: server.name, minecraft: info.minecraft, loader: info.loader });
  } else {
    inst = instances.create({ id, name: server.name, minecraft: info.minecraft, loader: info.loader, serverId: server.id, group: 'Servers', extra: { autoJoin: true, memoryMB: server.memoryMB || null } });
  }
  if (server.icon) inst = await instances.setIconFromUrl(id, server.icon);
  else if (server.address) {
    try { const st = await feed.status(server.address); if (st.favicon) inst = instances.setIconFromDataUrl(id, st.favicon); } catch { }
  }
  task.update('Syncing mods', 0.02);
  server._packRev = await packs.packRevision(server);
  await packs.syncServer(inst, server, task);
  trustAutomodpack(inst, server);
  const scaled = { update: (d, p) => task.update(d, p == null ? null : 0.6 + p * 0.38) };
  const res = await game.ensureInstalled(inst, scaled);
  await addToServerList(inst, server);
  return instances.update(id, {
    serverHash: packs.serverHash(server), packRev: server._packRev || null, server: { address: server.address, name: server.name }, versionId: res.versionId, sync: syncInfo(server),
    loader: inst.loader ? { ...inst.loader, version: res.loaderVersion || inst.loader.version } : null,
  });
}

/** Mods/resource packs/shaders the player added on top of the server pack. */
function userAddedFiles(inst) {
  const managed = instances.managedPaths(inst.id);   // Campfire's pack files + the sync mod's mods
  const out = [];
  for (const dir of ['mods', 'resourcepacks', 'shaderpacks']) {
    let files = [];
    try { files = fs.readdirSync(path.join(inst.gameDir, dir)); } catch { }
    for (const f of files) {
      const rel = `${dir}/${f}`;
      if (!/\.(jar|zip)(\.disabled)?$/i.test(f)) continue;
      if (managed[rel] || managed[rel.replace(/\.disabled$/, '')]) continue;
      out.push(rel);
    }
  }
  return out;
}

/** Remove everything the player added and put the server pack back exactly as published. */
async function resetServer(serverId, task) {
  const inst = instances.get('server-' + serverId);
  const extra = userAddedFiles(inst);
  task.update(`Removing ${extra.length} added file(s)`, 0.01);
  for (const rel of extra) { try { fs.unlinkSync(path.join(inst.gameDir, rel)); } catch { } }
  // Re-enable any server mods the player switched off, then re-sync.
  const modsDir = path.join(inst.gameDir, 'mods');
  try { for (const f of fs.readdirSync(modsDir)) if (f.endsWith('.disabled')) fs.renameSync(path.join(modsDir, f), path.join(modsDir, f.slice(0, -9))); } catch { }
  await installServer(serverId, task);
  return { removed: extra.length };
}

/** The feed's sync-mod declaration ({ name, stateFile }), kept on the instance for the restart + managed-mods logic. */
function syncInfo(server) {
  const s = server && server.sync;
  return s && typeof s === 'object' && s.stateFile ? { name: s.name || null, stateFile: String(s.stateFile) } : null;
}

module.exports = { installServer, addToServerList, resetServer, userAddedFiles, trustAutomodpack, syncInfo };

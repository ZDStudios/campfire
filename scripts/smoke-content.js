// Modpack import from Modrinth + installing a mod with dependencies + update check.
process.env.CAMPFIRE_HOME = process.env.CAMPFIRE_HOME || require('path').join(__dirname, '..', '.test-home');
const content = require('../src/main/content');
const instances = require('../src/main/instances');
(async () => {
  const task = { update(d, p) { if (p != null && Math.round(p * 100) % 25 === 0) console.log('  ', Math.round(p * 100) + '%', d); } };
  const r = await content.installModpack('modrinth', 'fabulously-optimized', { task });
  const mods = await instances.listContent(r.instance.id, 'mods');
  console.log('PACK', r.instance.name, r.instance.minecraft, JSON.stringify(r.instance.loader), `${mods.length} mods, ${mods.filter(m => m.projectId).length} identified via Modrinth, managed=${mods.filter(m => m.managed).length}`);
  console.log('  e.g.', mods.slice(0, 4).map(m => `${m.name} (${m.version})`).join(', '));
  // Install a mod with required deps into the fabric smoke instance
  const target = instances.list().find(i => i.loader && i.loader.type === 'fabric' && !i.serverId && i.id.startsWith('smoke'));
  const res = await content.installToInstance('modrinth', 'modmenu', target.id, { type: 'mod' });
  console.log('MOD install into', target.name, JSON.stringify(res));
  const upd = await instances.checkUpdates(target.id, 'mods');
  console.log('UPDATES', Object.keys(upd).length);
})().catch(e => { console.error('FAILED', e); process.exit(1); });

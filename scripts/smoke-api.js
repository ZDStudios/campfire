// Quick checks of the network-facing pieces (no game download).
process.env.CAMPFIRE_HOME = process.env.CAMPFIRE_HOME || require('path').join(__dirname, '..', '.test-home');
const game = require('../src/main/game');
const content = require('../src/main/content');
const { ping } = require('../src/main/ping');
const nbt = require('../src/main/nbt');
(async () => {
  const t = (name, p) => p.then(r => console.log('OK  ', name, r)).catch(e => console.log('FAIL', name, e.message));
  await t('mc versions', game.listMinecraftVersions(false).then(v => `${v.length} releases, newest ${v[0].id}`));
  await t('fabric 1.21.1', game.listLoaderVersions('fabric', '1.21.1').then(v => v[0]));
  await t('quilt 1.21.1', game.listLoaderVersions('quilt', '1.21.1').then(v => v[0]));
  await t('neoforge 1.21.1', game.listLoaderVersions('neoforge', '1.21.1').then(v => `${v.length} builds, newest ${v[0].version}`));
  await t('forge 1.20.1', game.listLoaderVersions('forge', '1.20.1').then(v => `${v.length} builds, rec ${(v.find(x=>x.recommended)||{}).version}`));
  await t('ping hypixel', ping('mc.hypixel.net').then(r => `${r.players.online}/${r.players.max} ${r.version} ${r.latency}ms icon=${!!r.favicon}`));
  await t('modrinth search', content.search('modrinth', { query: 'sodium', type: 'mod', mc: '1.21.1', loader: 'fabric' }).then(r => `${r.total} hits, first ${r.hits[0].title}`));
  await t('modrinth versions', content.versions('modrinth', 'automodpack', { mc: '1.21.1', loader: 'neoforge', type: 'mod' }).then(v => `${v[0].number} ${v[0].file.filename}`));
  const fs = require('fs'), os = require('os'), path = require('path');
  const f = path.join(os.tmpdir(), 'cf-servers-test.dat');
  try { fs.unlinkSync(f); } catch {}
  nbt.upsertServer(f, { name: 'A', ip: 'a.example:25565' });
  nbt.upsertServer(f, { name: 'B', ip: 'b.example' });
  nbt.upsertServer(f, { name: 'A2', ip: 'a.example:25565' });
  const r = nbt.read(fs.readFileSync(f));
  console.log('OK   servers.dat', r.servers.value.items.map(s => s.name.value + '@' + s.ip.value).join(', '));
})();

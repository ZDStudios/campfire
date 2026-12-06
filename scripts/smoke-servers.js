// Install every server from the bundled feed exactly like the Install button does.
process.env.CAMPFIRE_HOME = process.env.CAMPFIRE_HOME || require('path').join(__dirname, '..', '.test-home');
const { installServer } = require('../src/main/servers');
const feed = require('../src/main/feed');
const instances = require('../src/main/instances');
const nbt = require('../src/main/nbt');
const fs = require('fs'), path = require('path');
(async () => {
  const f = await feed.load({ force: true });
  const only = process.argv[2];
  for (const s of f.servers) {
    if (only && s.id !== only) continue;
    let last = -1;
    const task = { update(d, p) { const pct = Math.floor((p || 0) * 10) * 10; if (pct !== last) { last = pct; console.log(`  [${s.id}] ${pct}% ${d}`); } } };
    const t0 = Date.now();
    const inst = await installServer(s.id, task);
    const mods = fs.existsSync(path.join(inst.gameDir, 'mods')) ? fs.readdirSync(path.join(inst.gameDir, 'mods')) : [];
    const sd = nbt.read(fs.readFileSync(path.join(inst.gameDir, 'servers.dat'))).servers.value.items.map(x => x.name.value + '@' + x.ip.value + (x.icon ? ' +icon' : ''));
    console.log(`OK ${s.id}: ${inst.versionId} loader=${JSON.stringify(inst.loader)} mods=${JSON.stringify(mods)} servers.dat=${JSON.stringify(sd)} icon=${!!inst.iconUrl} ${((Date.now() - t0) / 1000) | 0}s`);
  }
})().catch(e => { console.error('FAILED', e); process.exit(1); });

// Install a server from the feed the way the Install button does (first server, or the id given), logging progress.
process.env.CAMPFIRE_HOME = process.env.CAMPFIRE_HOME || require('path').join(__dirname, '..', '.test-home');
const { installServer } = require('../src/main/servers');
const instances = require('../src/main/instances');
const fs = require('fs'), path = require('path');
(async () => {
  let lastLabel = '', lastPct = -1, back = 0, prev = 0;
  const task = { update(d, p) {
    if (p != null) { if (p < prev - 0.001) back++; prev = p; }
    const pct = p == null ? lastPct : Math.floor(p * 20) * 5;
    const label = (d || '').replace(/[\d.]+ MB.*$/, 'MB…').replace(/\d+\/\d+$/, 'n/N');
    if (pct !== lastPct || label !== lastLabel) { console.log(`${pct}%  ${d}`); lastPct = pct; lastLabel = label; }
  } };
  const t0 = Date.now();
  const feed = await require('../src/main/feed').load({ force: true });
  const id = process.argv[2] || (feed.servers[0] || {}).id;
  const inst = await installServer(id, task);
  const mods = fs.readdirSync(path.join(inst.gameDir, 'mods'));
  const managed = JSON.parse(fs.readFileSync(path.join(inst.dir, '.campfire', 'managed.json'), 'utf8')).files;
  console.log(`DONE in ${((Date.now() - t0) / 1000) | 0}s; progress went backwards ${back}x`);
  console.log(`mods=${mods.length} automodpack=${mods.filter(m => /automodpack/.test(m)).join(',')} iris=${mods.some(m => /^iris/.test(m))}`);
  console.log(`config files=${fs.readdirSync(path.join(inst.gameDir, 'config'), { recursive: true }).length} shaderpacks=${fs.readdirSync(path.join(inst.gameDir, 'shaderpacks')).join(',')}`);
  console.log(`options.txt=${fs.existsSync(path.join(inst.gameDir, 'options.txt'))} managed=${Object.keys(managed).length} icon=${inst.iconUrl ? 'yes' : 'no'} loader=${JSON.stringify(inst.loader)}`);
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });

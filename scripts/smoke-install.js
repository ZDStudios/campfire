// Full install + offline launch test: node scripts/smoke-install.js <mc> <loader|vanilla> [--launch]
process.env.CAMPFIRE_HOME = process.env.CAMPFIRE_HOME || require('path').join(__dirname, '..', '.test-home');
const game = require('../src/main/game');
const instances = require('../src/main/instances');
const [mc = '1.21.1', loaderType = 'fabric'] = process.argv.slice(2);
const doLaunch = process.argv.includes('--launch');
(async () => {
  const id = `smoke-${mc}-${loaderType}`.replace(/\./g, '_');
  const inst = instances.exists(id) ? instances.get(id) : instances.create({ id, name: `Smoke ${mc} ${loaderType}`, minecraft: mc, loader: { type: loaderType } });
  let lastPct = -1, lastD = '';
  const task = { update(d, p) { const pct = p == null ? lastPct : Math.floor(p * 20) * 5; if (pct !== lastPct || (d !== lastD && /retry/i.test(d || ''))) { lastPct = pct; console.log(`${pct}% ${d}`); } lastD = d; } };
  const t0 = Date.now();
  const { versionId, java } = await game.ensureInstalled(inst, task);
  console.log('INSTALLED', versionId, java.javaw, `${((Date.now() - t0) / 1000).toFixed(0)}s`);
  if (!doLaunch) return;
  const proc = await game.launchInstance(inst, versionId, java, { account: { id: '00000000000000000000000000000001', name: 'CampfireTest', type: 'offline' }, memoryMB: 3072, jvmArgs: [] });
  if (process.env.RAWLOG) { let n = 0; proc.stdout.on('data', b => { if (n++ < 3) require('fs').appendFileSync(process.env.RAWLOG, b); }); }
  game.events.on('log', e => { if (/Setting user|Loading Minecraft|Backend library|OpenGL|ERROR|Exception/i.test(e.line)) console.log('LOG', e.line.slice(0, 200)); });
  game.events.on('state', e => {
    console.log('STATE', e.state, e.code ?? '');
    if (e.state === 'window') setTimeout(() => { console.log('Window opened OK, closing game'); game.kill(inst.id); }, 4000);
    if (e.state === 'exited') process.exit(0);
  });
  setTimeout(() => { console.log('TIMEOUT waiting for window'); game.kill(inst.id); setTimeout(() => process.exit(1), 2000); }, 240000);
})().catch(e => { console.error('FAILED', e); process.exit(1); });

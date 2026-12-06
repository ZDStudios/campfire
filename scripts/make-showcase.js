// Builds .showcase-home: a tidy profile for website/README screenshots, using the fictional
// "Ember Valley SMP" demo server (scripts/demo). Pair with scripts/shot-showcase.sh.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const dst = path.join(root, '.showcase-home');
const logo = fs.readFileSync(path.join(__dirname, 'demo', 'ember-valley.png'));
fs.rmSync(dst, { recursive: true, force: true });
fs.mkdirSync(path.join(dst, 'instances'), { recursive: true });

const feedFile = path.join(dst, 'demo-servers.json');
fs.writeFileSync(feedFile, JSON.stringify({
  title: 'Demo', servers: [{
    id: 'ember-valley', name: 'Ember Valley SMP', featured: true,
    tagline: 'Survival with friends, a sprinkle of Create, sunsets every night.',
    description: 'A cozy **Fabric 1.21.1** survival world for a small group of friends.\n\nPress **Install** once: Campfire downloads Minecraft, Java, Fabric and the whole client pack, then adds the server to your list. Every **Play** checks for a newer pack first.',
    address: 'play.example.com', minecraft: '1.21.1', loader: { type: 'fabric', version: '0.16.10' },
    pack: { url: 'https://example.com/EmberValley-Client.zip', sha256: '0'.repeat(64) }, memoryMB: 6144,
    icon: 'data:image/png;base64,' + logo.toString('base64'), tags: ['Survival', 'Create'],
  }],
}, null, 2));
fs.writeFileSync(path.join(dst, 'settings.json'), JSON.stringify({ setupDone: true, theme: process.argv[2] || 'ember', feedUrls: [feedFile], selectedAccount: 'c06f89064c8a49119c29ea1dbd1aab82' }, null, 2));
fs.writeFileSync(path.join(dst, 'accounts.dat'), 'PLN:' + JSON.stringify([{ id: 'c06f89064c8a49119c29ea1dbd1aab82', name: 'Steve', type: 'msa', addedAt: Date.now() }]));

const mk = (id, j, icon) => {
  const d = path.join(dst, 'instances', id);
  fs.mkdirSync(path.join(d, 'minecraft', 'mods'), { recursive: true });
  fs.writeFileSync(path.join(d, 'instance.json'), JSON.stringify({ id, created: Date.now() - 9e8, ...j }, null, 2));
  if (icon) fs.writeFileSync(path.join(d, 'icon.png'), icon);
};
mk('server-ember-valley', { name: 'Ember Valley SMP', minecraft: '1.21.1', loader: { type: 'fabric', version: '0.16.10' }, serverId: 'ember-valley', group: 'Servers', autoJoin: true, memoryMB: 6144, playtimeMs: 41 * 3600e3 + 17 * 60e3, lastPlayed: Date.now() - 3600e3, iconRev: 1 }, logo);
mk('vanilla-survival', { name: 'Vanilla Survival', minecraft: '26.3', loader: null, playtimeMs: 30 * 3600e3, lastPlayed: Date.now() - 30 * 3600e3 });
mk('creative-builds', { name: 'Creative Builds', minecraft: '1.21.4', loader: { type: 'fabric', version: '0.16.10' }, playtimeMs: 50 * 3600e3, lastPlayed: Date.now() - 50 * 3600e3 });
mk('skyblock-practice', { name: 'Skyblock Practice', minecraft: '1.20.1', loader: { type: 'forge', version: '47.4.28' }, playtimeMs: 6 * 3600e3, lastPlayed: Date.now() - 4 * 86400e3 });
console.log('showcase profile ready (demo server: Ember Valley SMP)');

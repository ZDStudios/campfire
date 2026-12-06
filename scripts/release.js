// Publish the built files in dist/ so every Campfire picks them up (GitHub Releases or your own server).
//
//   npm run dist                      (Windows setup + portable)
//   wsl -e bash scripts/build-linux.sh (Linux AppImage + deb, optional)
//   npm run release
//
// Where to publish (release.json, see release.example.json):
//   { "github": "owner/repo" }           → a GitHub Release (needs the gh CLI, logged in)
//   { "host", "key", "dir" }             → scp to your own server; keeps the current and previous version
// Env overrides: CAMPFIRE_RELEASE_GITHUB / CAMPFIRE_RELEASE_HOST / CAMPFIRE_RELEASE_KEY / CAMPFIRE_RELEASE_DIR.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const { version } = require('../package.json');
const brand = require('../src/brand.json');
let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(path.join(root, 'release.json'), 'utf8')); } catch { }
const GITHUB = process.env.CAMPFIRE_RELEASE_GITHUB || cfg.github;
const HOST = process.env.CAMPFIRE_RELEASE_HOST || cfg.host;
const KEY = (process.env.CAMPFIRE_RELEASE_KEY || cfg.key || '~/.ssh/id_ed25519').replace(/^~(?=[\/])/, os.homedir());
const DIR = process.env.CAMPFIRE_RELEASE_DIR || cfg.dir;
if (!GITHUB && (!HOST || !DIR)) { console.error('Set "github" or "host"+"dir" in release.json (see release.example.json).'); process.exit(1); }
const sshArgs = ['-i', KEY, '-o', 'IdentitiesOnly=yes'];

const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const info = (name) => {
  const f = path.join(dist, name);
  return fs.existsSync(f) ? { name, sha256: sha256(f), size: fs.statSync(f).size } : null;
};

const N = brand.name;
const files = {
  winSetup: info(`${N}-Setup-${version}.exe`),
  winPortable: info(`${N}-${version}-Portable.exe`),
  linuxAppImage: info(`${N}-${version}.AppImage`),
  linuxDeb: info(`${N}-${version}.deb`),
};
if (!files.winSetup) { console.error(`dist/${N}-Setup-${version}.exe not found. Run npm run dist first.`); process.exit(1); }
for (const [k, v] of Object.entries(files)) if (!v) { console.warn(`(skipping ${k}: not built)`); delete files[k]; }

const notesFile = path.join(root, 'build', 'release-notes.md');
const manifest = {
  version, date: new Date().toISOString(),
  notes: fs.existsSync(notesFile) ? fs.readFileSync(notesFile, 'utf8').trim() : '',
  files,
};
fs.writeFileSync(path.join(dist, 'campfire.json'), JSON.stringify(manifest, null, 2));

// Binaries first, manifests last: a client never sees a version whose files aren't there yet.
const binaries = Object.values(files).map(f => f.name);
const blockmap = `${N}-Setup-${version}.exe.blockmap`;
if (fs.existsSync(path.join(dist, blockmap))) binaries.push(blockmap);
const manifests = ['latest.yml', 'latest-linux.yml', 'campfire.json'].filter(n => fs.existsSync(path.join(dist, n)));

if (GITHUB) {
  // One GitHub Release per version; latest.yml / latest-linux.yml / campfire.json ride along as assets so
  // https://github.com/<repo>/releases/latest/download/<file> serves the updater.
  const all = [...binaries, ...manifests].map(n => path.join(dist, n));
  console.log(`Publishing ${all.length} file(s) to GitHub release v${version} on ${GITHUB} …`);
  execFileSync('gh', ['release', 'create', `v${version}`, ...all, '--repo', GITHUB, '--title', `${brand.name} ${version}`,
    '--notes-file', fs.existsSync(notesFile) ? notesFile : path.join(dist, 'campfire.json')], { stdio: 'inherit' });
  console.log(`Released ${version} → https://github.com/${GITHUB}/releases/tag/v${version}`);
  process.exit(0);
}

const scp = (names) => execFileSync('scp', [...sshArgs, ...names.map(n => path.join(dist, n)), `${HOST}:${DIR}/`], { stdio: 'inherit' });
console.log(`Uploading ${binaries.length} file(s) to ${HOST}:${DIR} …`);
execFileSync('ssh', [...sshArgs, HOST, `mkdir -p ${DIR}`]);
scp(binaries);
scp(manifests);

// Prune: keep this version and the one before it.
const prune = `cd ${DIR} && ls ${N}-* 2>/dev/null | grep -oE '[0-9]+\\.[0-9]+\\.[0-9]+' | sort -uV | head -n -2 | while read v; do rm -f ${N}-*"$v"*; done; ls -la`;
console.log(execFileSync('ssh', [...sshArgs, HOST, prune]).toString());
console.log(`Released ${version} → ${brand.updateUrl}/campfire.json`);

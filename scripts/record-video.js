// Records the setup walkthrough video: node scripts/record-video.js
// 1. builds a fresh .video-home profile (reusing already-downloaded game files so the install is quick)
// 2. runs a packaged copy (dist-video/win-unpacked) in recording mode with scripts/video/director.js
// 3. encodes the MP4 (+ poster) with ffmpeg from the imageio-ffmpeg pip package
// Env: CAMPFIRE_VIDEO_SERVER (server id to install), CAMPFIRE_VIDEO_URL (outro text), CAMPFIRE_VIDEO_MUSIC (mp3),
//      CAMPFIRE_VIDEO_OUT (mp4 path), CAMPFIRE_VIDEO_GAMEFILES (a CAMPFIRE_HOME with shared/, runtime/, cache/packs to reuse)
const fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const home = path.join(root, '.video-home');
const test = process.env.CAMPFIRE_VIDEO_GAMEFILES || path.join(root, '.test-home');
const frames = path.join(os.tmpdir(), 'campfire-video-frames');
const exe = path.join(root, 'dist-video', 'win-unpacked', 'Campfire.exe');
const music = process.env.CAMPFIRE_VIDEO_MUSIC || '';
const out = process.env.CAMPFIRE_VIDEO_OUT || path.join(root, 'dist-video', 'campfire-setup.mp4');
const poster = out.replace(/\.mp4$/i, '-poster.jpg');
const DEMO = 'c06f89064c8a49119c29ea1dbd1aab82';

if (!fs.existsSync(exe)) {
  console.log('Building a packaged copy for recording…');
  execFileSync('npx', ['electron-builder', '--config', 'electron-builder.config.js', '--win', 'dir', '--publish', 'never', '-c.directories.output=dist-video'], { cwd: root, stdio: 'inherit', shell: true });
}

// ---- profile ----
fs.rmSync(home, { recursive: true, force: true });
fs.mkdirSync(path.join(home, 'cache', 'packs'), { recursive: true });
fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ setupDone: false, theme: 'ember' }, null, 2));
fs.writeFileSync(path.join(home, 'accounts.dat'), 'PLN:' + JSON.stringify([{ id: DEMO, name: 'Steve', type: 'msa', addedAt: Date.now() }]));
for (const d of ['shared', 'runtime']) if (fs.existsSync(path.join(test, d))) fs.symlinkSync(path.join(test, d), path.join(home, d), 'junction');
for (const f of fs.existsSync(path.join(test, 'cache', 'packs')) ? fs.readdirSync(path.join(test, 'cache', 'packs')) : []) {
  if (!f.endsWith('.part')) fs.copyFileSync(path.join(test, 'cache', 'packs', f), path.join(home, 'cache', 'packs', f));
}

// ---- record ----
fs.rmSync(frames, { recursive: true, force: true });
const director = path.join(os.tmpdir(), 'campfire-director.js');
fs.writeFileSync(director, `window.__DEMO_ACCOUNT__ = ${JSON.stringify(DEMO)};\n` + fs.readFileSync(path.join(__dirname, 'video', 'director.js'), 'utf8'));
console.log('Recording (off-screen)…');
const r = spawnSync(exe, [], {
  env: { ...process.env, CAMPFIRE_HOME: home, CAMPFIRE_RECORD: frames, CAMPFIRE_DIRECTOR: director, CAMPFIRE_RECORD_FPS: '30' },
  stdio: 'inherit', timeout: 15 * 60e3,
});
if (r.error) throw r.error;

// ---- encode ----
const list = path.join(frames, 'frames.txt');
if (!fs.existsSync(list)) { console.error('No frames recorded'); process.exit(1); }
const seconds = fs.readFileSync(list, 'utf8').split('\n').filter(l => l.startsWith('duration')).reduce((a, l) => a + Number(l.split(' ')[1]), 0);
const ffmpeg = execFileSync('python', ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())']).toString().trim();
const args = ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list];
if (music && fs.existsSync(music)) {
  args.push('-stream_loop', '-1', '-i', music, '-filter_complex',
    `[0:v]fps=30,format=yuv420p[v];[1:a]volume=0.55,afade=t=in:st=0:d=1.5,afade=t=out:st=${Math.max(0, seconds - 3).toFixed(2)}:d=3[a]`,
    '-map', '[v]', '-map', '[a]', '-c:a', 'aac', '-b:a', '160k', '-t', seconds.toFixed(2));
} else {
  args.push('-vf', 'fps=30,format=yuv420p');
}
args.push('-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-movflags', '+faststart', out);
execFileSync(ffmpeg, args, { stdio: 'inherit' });
execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-ss', '1.6', '-i', out, '-frames:v', '1', '-q:v', '3', poster], { stdio: 'inherit' });
console.log(`Wrote ${out} (${seconds.toFixed(1)} s, ${(fs.statSync(out).size / 1048576).toFixed(1)} MB) and ${poster}`);

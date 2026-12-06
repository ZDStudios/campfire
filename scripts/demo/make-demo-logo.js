// Renders scripts/demo/ember-valley.png (512px), the logo of the fictional demo server used in screenshots.
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
const px = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
const tree = (x, y, s, c) => px(x + s, y, s, s, c) + px(x, y + s, s * 3, s, c) + px(x - s, y + s * 2, s * 5, s, c) + px(x + s, y + s * 3, s, s * 2, '#3b2414');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" shape-rendering="crispEdges">
  <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff9a4d"/><stop offset=".55" stop-color="#e8573a"/><stop offset="1" stop-color="#5b1f3a"/></linearGradient></defs>
  <rect width="64" height="64" rx="14" fill="url(#sky)"/>
  ${px(38, 14, 10, 2, '#ffe6b0')}${px(36, 16, 14, 6, '#ffd98a')}${px(38, 22, 10, 2, '#ffd98a')}
  ${px(0, 36, 64, 28, '#2b5a3a')}${px(0, 32, 14, 4, '#2b5a3a')}${px(22, 30, 18, 6, '#2b5a3a')}${px(50, 33, 14, 3, '#2b5a3a')}
  ${px(0, 46, 64, 18, '#1d4029')}${px(8, 42, 20, 4, '#1d4029')}${px(36, 43, 24, 3, '#1d4029')}
  ${tree(6, 30, 3, '#163521')}${tree(46, 33, 3, '#163521')}${tree(24, 36, 3, '#0f2818')}
  ${px(0, 56, 64, 8, '#0f2818')}
  <text x="32" y="61" text-anchor="middle" font-family="Consolas, monospace" font-weight="700" font-size="7" fill="#ffd98a" letter-spacing=".5">EMBER VALLEY</text>
</svg>`;
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  const html = `<!doctype html><body style="margin:0;background:transparent"><img style="width:512px;height:512px;image-rendering:pixelated;display:block" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></body>`;
  await w.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
  await new Promise(r => setTimeout(r, 500));
  fs.writeFileSync(path.join(__dirname, 'ember-valley.png'), (await w.webContents.capturePage()).resize({ width: 512, height: 512 }).toPNG());
  app.quit();
});

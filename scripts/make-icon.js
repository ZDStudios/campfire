// Renders the Campfire mark to build/icon.png (512px) using Electron. Run: npx electron scripts/make-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
const html = `<!doctype html><html><body style="margin:0;background:transparent">
<div style="width:512px;height:512px;border-radius:112px;background:radial-gradient(circle at 50% 70%,#3a1f12 0%,#1a120e 60%,#110c0a 100%);display:grid;place-items:center;overflow:hidden">
<svg viewBox="0 0 32 32" width="380" height="380" shape-rendering="crispEdges" style="--accent:#ff8a3d;--accent-2:#ffb347;filter:drop-shadow(0 0 18px #ff8a3d88)">
  <path fill="#ff8a3d" d="M15 2h2v3h2v3h2v3h2v4h1v5h-1v3h-2v2H11v-2H9v-3H8v-5h1v-4h2V9h2V5h2z"/>
  <path fill="#ffb347" d="M15 10h2v3h2v3h1v4h-1v2h-6v-2h-1v-4h1v-3h2z"/>
  <path fill="#fff6" d="M15 15h2v3h1v3h-4v-3h1z"/>
  <rect x="4" y="24" width="24" height="3" rx="1" fill="#8a5a3b" transform="rotate(9 16 25.5)"/>
  <rect x="4" y="24" width="24" height="3" rx="1" fill="#6b4329" transform="rotate(-9 16 25.5)"/>
</svg></div></body></html>`;
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 512, height: 512, show: false, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  w.webContents.setZoomFactor(1);
  await w.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
  await new Promise(r => setTimeout(r, 600));
  const img = (await w.webContents.capturePage()).resize({ width: 512, height: 512 });
  fs.mkdirSync(path.join(__dirname, '..', 'build'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, '..', 'build', 'icon.png'), img.toPNG());
  fs.writeFileSync(path.join(__dirname, '..', 'src', 'assets', 'icon.png'), img.resize({ width: 256, height: 256 }).toPNG());
  app.quit();
});

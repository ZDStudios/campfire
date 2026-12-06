// Runs inside the Campfire window during `node scripts/record-video.js`.
// Drives the real UI with a visible cursor and captions; talks to the recorder via console.log('REC:…').
(async () => {
  const REC = (c) => console.log('REC:' + c);
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const q = (s) => document.querySelector(s);
  const DEMO_ACCOUNT = window.__DEMO_ACCOUNT__;
  const V = window.__VIDEO__ || {};   // { server: 'id', url: 'outro URL' } from scripts/record-video.js
  async function waitFor(sel, ms = 20000) {
    const t = Date.now();
    while (Date.now() - t < ms) { const el = typeof sel === 'function' ? sel() : q(sel); if (el) return el; await sleep(100); }
    throw new Error('timeout waiting for ' + sel);
  }

  // ---- overlay: cursor, captions, title cards ----
  const st = document.createElement('style');
  st.textContent = `
    .dock { bottom: auto !important; top: 56px; }
    .card .faint.mono { visibility: hidden; }   /* data-folder path: don't show local usernames in a public video */
    #rec-layer { position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; }
    #rec-cursor { opacity: 1; transition: opacity .3s; } #rec-cursor { position: absolute; left: 0; top: 0; width: 26px; height: 26px; margin: -3px 0 0 -4px; filter: drop-shadow(0 3px 6px #0009); transition: transform .7s cubic-bezier(.45,0,.2,1); }
    #rec-cursor svg { width: 100%; height: 100%; transition: transform .12s; }
    #rec-cursor.down svg { transform: scale(.82); }
    .rec-ripple { position: absolute; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; border: 3px solid var(--accent); animation: recRip .65s ease-out forwards; }
    @keyframes recRip { to { transform: scale(4.2); opacity: 0; } }
    #rec-cap { position: absolute; left: 50%; bottom: 34px; transform: translate(-50%, 24px); opacity: 0; display: flex; align-items: center; gap: 14px;
      padding: 14px 24px 14px 14px; border-radius: 18px; background: color-mix(in srgb, #0d0b0a 86%, transparent); backdrop-filter: blur(12px);
      border: 1px solid #ffffff22; color: #fff; font: 600 21px 'Bricolage', 'Segoe UI', sans-serif; letter-spacing: -.01em; box-shadow: 0 20px 50px -10px #000c;
      transition: opacity .35s, transform .45s cubic-bezier(.2,.8,.2,1); max-width: 1100px; white-space: nowrap; }
    #rec-cap.show { opacity: 1; transform: translate(-50%, 0); }
    #rec-cap b { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 11px; background: var(--accent); color: var(--accent-ink); font-size: 20px; }
    #rec-card { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; opacity: 0; transition: opacity .6s;
      background: radial-gradient(circle at 50% 60%, color-mix(in srgb, var(--accent) 22%, #120d0b) 0%, #0c0908 70%); color: #fff; }
    #rec-card.show { opacity: 1; }
    #rec-card h1 { font: 800 64px 'Bricolage', sans-serif; letter-spacing: -.03em; margin: 18px 0 8px; }
    #rec-card p { font: 500 22px 'Segoe UI', sans-serif; color: #ffffffb0; margin: 0; }
    #rec-card .rec-logo { width: 120px; height: 120px; margin: 0 auto; filter: drop-shadow(0 10px 40px var(--accent)); animation: recFloat 3s ease-in-out infinite; }
    @keyframes recFloat { 50% { transform: translateY(-8px); } }`;
  document.head.appendChild(st);
  const layer = document.createElement('div');
  layer.id = 'rec-layer';
  layer.innerHTML = `<div id="rec-card"></div><div id="rec-cap"><b></b><span></span></div>
    <div id="rec-cursor"><svg viewBox="0 0 24 24"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.6-6.8L4 20z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg></div>`;
  document.body.appendChild(layer);
  const cursor = q('#rec-cursor');
  let cx = 900, cy = 560;
  cursor.style.transform = `translate(${cx}px, ${cy}px)`;

  async function moveTo(target, { dur = 750, dx = 0, dy = 0 } = {}) {
    const el = typeof target === 'string' || typeof target === 'function' ? await waitFor(target) : target;
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    cx = r.left + r.width / 2 + dx; cy = r.top + r.height / 2 + dy;
    cursor.style.transition = `transform ${dur}ms cubic-bezier(.45,0,.2,1)`;
    cursor.style.transform = `translate(${cx}px, ${cy}px)`;
    await sleep(dur + 60);
    return el;
  }
  async function press() {
    const rp = document.createElement('i'); rp.className = 'rec-ripple'; rp.style.left = cx + 'px'; rp.style.top = cy + 'px';
    layer.appendChild(rp); setTimeout(() => rp.remove(), 700);
    cursor.classList.add('down'); await sleep(130); cursor.classList.remove('down');
  }
  async function click(target, opts) { const el = await moveTo(target, opts); await press(); el.click(); await sleep(250); return el; }
  async function caption(n, text) {
    const c = q('#rec-cap');
    if (c.classList.contains('show')) { c.classList.remove('show'); await sleep(300); }
    c.querySelector('b').textContent = n; c.querySelector('b').style.display = n ? '' : 'none';
    c.querySelector('span').textContent = text;
    c.classList.add('show');
  }
  const hideCaption = () => q('#rec-cap').classList.remove('show');
  async function card(html, ms, keep = false) {
    const c = q('#rec-card'); c.innerHTML = `<div>${html}</div>`; c.classList.add('show');
    cursor.style.opacity = '0';
    await sleep(ms);
    if (!keep) { c.classList.remove('show'); cursor.style.opacity = '1'; await sleep(650); }
  }

  // ---- the walkthrough ----
  await waitFor('#su-card');
  const feedNow = S.feed || await api('feed.load');
  const srv = (feedNow.servers || []).find(x => x.id === V.server) || (feedNow.servers || []).find(x => x.featured) || (feedNow.servers || [])[0] || { name: 'your server' };
  const NAME = srv.name;
  await sleep(400);
  REC('resume');
  await card(`<div class="rec-logo">${logoSvg()}</div><h1>Setting up Campfire</h1><p>From download to playing ${esc(NAME)}</p>`, 2800);

  await caption('1', 'Open Campfire and press Get started');
  await sleep(1000);
  await click('[data-su=next]');
  await sleep(800);

  await caption('2', 'Pick a theme. You can change it any time.');
  await sleep(700);
  await click('[data-theme-pick=midnight]'); await sleep(1000);
  await click('[data-theme-pick=nether]'); await sleep(1000);
  await click('[data-theme-pick=ember]'); await sleep(900);
  await click('[data-su=next]');
  await sleep(700);

  await caption('3', 'Sign in with the Microsoft account that owns Minecraft');
  await moveTo('[data-su=login]');
  await sleep(700);
  await press();
  await sleep(500);
  // The real sign-in happens in Microsoft's own window; skip ahead to "signed in" for the video.
  REC('pause');
  await api('accounts.select', DEMO_ACCOUNT);
  await loadAccounts(); renderSidebar();
  q('[data-su=back]').click(); await sleep(80); q('[data-su=next]').click(); await sleep(600);
  REC('resume');
  await caption('3', "Microsoft's sign-in window opens. Sign in, and you're back.");
  await sleep(2600);
  await click('[data-su=next]');
  await sleep(900);
  await caption('', "That's the whole setup");
  await sleep(1500);
  await click('[data-su=finish]');
  await sleep(1400);

  await caption('4', `Press Install on ${NAME}`);
  await sleep(900);
  await click('[data-act=server-install]');
  await sleep(600);
  await caption('4', `Minecraft, Java, the mod loader and the whole ${NAME} pack download for you`);
  REC('speed:3');
  await waitFor('[data-act=server-play]', 300000);
  REC('speed:1');
  await sleep(1400);

  await caption('5', 'Press Play. Campfire checks for updates, then joins the server.');
  await moveTo('[data-act=server-play]');
  await sleep(500);
  await press();
  await sleep(2200);

  await caption('', 'Every server has its own page');
  await click(() => [...document.querySelectorAll('.hero [data-act=server-details]')].find(b => b.tagName === 'BUTTON'));
  await sleep(2600);
  await caption('', 'Advanced: add your own mods, reset to the server pack, tune memory');
  await click('[data-act=srv-tab][data-tab=advanced]');
  await sleep(3000);

  await caption('', 'And Campfire keeps itself up to date');
  await click('[data-act=nav][data-page=settings]');
  await sleep(700);
  const upd = await waitFor('#st-updates');
  q('#main').scrollTo({ top: upd.offsetTop - 260, behavior: 'smooth' });
  await sleep(900);
  await moveTo('[data-act=upd-check]');
  await press(); q('[data-act=upd-check]').click();
  await sleep(2400);
  hideCaption();
  await card(`<div class="rec-logo">${logoSvg()}</div><h1>See you in ${esc(NAME)}</h1><p>${esc(V.url || '')}</p>`, 3400, true);
  REC('end');
})().catch(e => { console.log('DIRECTOR error: ' + e.message); console.log('REC:end'); });

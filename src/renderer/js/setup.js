// First-run setup: welcome → theme → Microsoft sign-in → ready.
function startSetup() {
  let step = 0;
  const host = document.createElement('div');
  host.className = 'setup';
  host.innerHTML = `<div class="scene">${sceneSvg(7)}</div><div class="embers">${[...Array(18)].map((_, i) =>
    `<i style="left:${5 + Math.random() * 90}%;animation-duration:${6 + Math.random() * 8}s;animation-delay:${-Math.random() * 10}s;--dx:${Math.round(Math.random() * 80 - 40)}px"></i>`).join('')}</div>
    <div class="setup-card" id="su-card"></div>`;
  $('#overlay').appendChild(host);
  const card = $('#su-card', host);
  const steps = () => `<div class="steps">${[0, 1, 2, 3].map(i => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div>`;

  const views = [
    () => `${steps()}
      <div class="logo-big">${logoSvg()}</div>
      <h1>Welcome to ${esc(S.info.name || 'Campfire')}</h1>
      <p class="lead">${esc(S.info.tagline || '')} Your friends' servers show up here with their mods ready to go. Press Install, then Play, and you're in.</p>
      <div class="setup-foot"><span class="grow"></span><button class="btn primary lg" data-su="next">Get started${icon('right')}</button></div>`,
    () => `${steps()}
      <h1>Pick your look</h1>
      <p class="lead">You can change it any time in Settings.</p>
      <div class="theme-grid">${themeCardsHtml(S.settings.theme)}</div>
      <div class="setup-foot"><button class="btn ghost" data-su="back">${icon('left')}Back</button><span class="grow"></span><button class="btn primary lg" data-su="next">Continue${icon('right')}</button></div>`,
    () => {
      const acc = currentAccount();
      return `${steps()}
      <h1>Sign in to play</h1>
      <p class="lead">Use the Microsoft account that owns Minecraft: Java Edition. Your password goes straight to Microsoft; ${esc(S.info.name || 'Campfire')} only keeps a sign-in token, encrypted on this PC.</p>
      <div class="signin-box">
        ${acc ? `<div class="account-big"><img src="${esc(avatarUrl(acc, 80))}" alt=""><div><div style="font-weight:700;font-size:17px">${esc(acc.name)}</div><div class="faint">Signed in ${icon('check', 'sm')}</div></div></div>` : ''}
        <button class="ms-btn" data-su="login"><span class="ms"><i style="background:#f25022"></i><i style="background:#7fba00"></i><i style="background:#00a4ef"></i><i style="background:#ffb900"></i></span>${acc ? 'Use a different account' : 'Sign in with Microsoft'}</button>
        <p class="faint" id="su-err" style="max-width:520px"></p>
        ${S.info.dev && !acc ? `<button class="btn ghost sm" data-su="offline">Dev: add an offline account</button>` : ''}
      </div>
      <div class="setup-foot"><button class="btn ghost" data-su="back">${icon('left')}Back</button><span class="grow"></span>
        ${acc ? `<button class="btn primary lg" data-su="next">Continue${icon('right')}</button>` : `<button class="btn ghost" data-su="next">Skip for now</button>`}</div>`;
    },
    () => `${steps()}
      <div class="logo-big">${logoSvg()}</div>
      <h1>You're all set${currentAccount() ? ', ' + esc(currentAccount().name) : ''}</h1>
      <p class="lead" id="su-ready">Checking the server list…</p>
      <div class="setup-foot"><span class="grow"></span><button class="btn primary lg" data-su="finish">Let's go${icon('right')}</button></div>`,
  ];

  const draw = () => {
    card.innerHTML = views[step]();
    card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
    if (step === 3) {
      api('feed.load', true).then(f => {
        S.feed = f;
        const n = f.servers.length;
        const el = $('#su-ready', card);
        if (el) el.textContent = n ? `${n} server${n === 1 ? ' is' : 's are'} waiting for you. Hit Install on one and you'll be playing in a couple of minutes.` : 'No servers in the list yet, but you can make your own instances in the Library.';
      }).catch(() => { const el = $('#su-ready', card); if (el) el.textContent = 'Create instances in the Library, or add a server feed in Settings.'; });
    }
  };

  card.addEventListener('click', async (e) => {
    const th = e.target.closest('[data-theme-pick]');
    if (th) {
      S.settings = await api('settings.set', { theme: th.dataset.themePick });
      applyTheme(S.settings.theme);
      $$('[data-theme-pick]', card).forEach(x => x.classList.toggle('on', x === th));
      return;
    }
    const b = e.target.closest('[data-su]'); if (!b) return;
    const a = b.dataset.su;
    if (a === 'next') { step = Math.min(3, step + 1); draw(); }
    if (a === 'back') { step = Math.max(0, step - 1); draw(); }
    if (a === 'login' || a === 'offline') {
      b.disabled = true;
      try {
        if (a === 'login') await api('accounts.login'); else await api('accounts.addOffline', 'DevPlayer');
        await loadAccounts(); renderSidebar(); draw();
      } catch (err) {
        b.disabled = false;
        const el = $('#su-err', card); if (el) { el.style.color = 'var(--danger)'; el.textContent = cleanErr(err); }
      }
    }
    if (a === 'finish') {
      S.settings = await api('settings.set', { setupDone: true });
      host.style.transition = 'opacity .3s'; host.style.opacity = '0';
      setTimeout(() => host.remove(), 300);
      navigate('home', {}, { replace: true });
    }
  });
  draw();
}

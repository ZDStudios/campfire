// Home: featured server, the server feed, and recent instances.
function serverInstance(server) { return S.instances.find(i => i.id === 'server-' + server.id); }

function serverButton(server, { big = false } = {}) {
  const inst = serverInstance(server);
  const cls = big ? 'btn primary lg' : 'btn primary sm';
  const id = 'server-' + server.id;
  if (taskFor(id)) return `<button class="${cls}" disabled>${icon('refresh', 'spin')}Working <span data-progress-for="${id}"></span></button>`;
  if (S.running.has(id)) return `<button class="${big ? 'btn lg' : 'btn sm'}" data-act="stop-instance" data-id="${id}">${icon('stop')}Stop</button>`;
  if (!inst) return `<button class="${cls}" data-act="server-install" data-id="${esc(server.id)}">${icon('download')}Install</button>`;
  return `<button class="${cls}" data-act="server-play" data-id="${esc(server.id)}">${icon('play')}Play</button>`;
}

function statusHtml(server) {
  const st = S.statuses[server.address];
  if (!server.address) return '';
  if (!st) return `<span class="status"><span class="dot"></span>Checking…</span>`;
  if (!st.online) return `<span class="status"><span class="dot off"></span>Offline</span>`;
  return `<span class="status"><span class="dot on"></span>${st.players ? `${st.players.online}/${st.players.max} online` : 'Online'}</span>`;
}

function serverChips(server) {
  return `<span class="chip">${icon('cube')}${esc(server.minecraft || 'Pack')}</span>
    <span class="chip">${esc(loaderLabel(server.loader))}</span>
    ${(server.tags || []).filter(t => t.toLowerCase() !== loaderLabel(server.loader).toLowerCase()).slice(0, 2).map(t => `<span class="chip">${esc(t)}</span>`).join('')}`;
}

PAGES.home = {
  render() {
    const acc = currentAccount();
    return `
      <div class="page-head"><div class="grow">
        <h1>${greeting()}${acc ? ', ' + esc(acc.name) : ''}</h1>
        <p class="muted">Pick a server and jump in. Mods and settings are handled for you.</p>
      </div><button class="btn ghost" data-act="feed-refresh" title="Refresh servers">${icon('refresh')}Refresh</button></div>
      <div id="home-feed">${this.feedHtml()}</div>
      <div id="home-recent">${this.recentHtml()}</div>`;
  },

  feedHtml() {
    const f = S.feed;
    if (!f) return `<div class="hero"><div class="scene">${sceneSvg(1)}</div><div class="content"><p class="muted">Loading servers…</p></div></div>`;
    const ann = f.announcements.map(a => `<div class="announce">${icon('megaphone')}<div class="grow">${esc(a.text)}</div></div>`).join('');
    const warn = f.offline ? `<div class="announce">${icon('wifi')}<div class="grow">Couldn't reach the server list. Showing the last copy we saved.</div></div>` : '';
    if (!f.servers.length) {
      return `${ann}${warn}<div class="card empty"><div class="art">${icon('server')}</div><h3>No servers yet</h3>
        <p class="faint">Add a server feed URL in Settings → Server feed, or create your own instance in the Library.</p>
        <button class="btn" data-act="nav" data-page="settings">Open settings</button></div>`;
    }
    const featured = f.servers.find(s => s.featured) || f.servers[0];
    const rest = f.servers.filter(s => s !== featured);
    return `${ann}${warn}
      <section class="hero" data-act="server-details" data-id="${esc(featured.id)}" data-parallax style="cursor:pointer">
        <div class="scene">${sceneSvg(3)}${featured.banner ? `<img class="banner" src="${esc(featured.banner)}" alt="">` : ''}<div class="shade"></div></div>
        <div class="content">
          ${featured.icon ? `<img class="server-icon" src="${esc(featured.icon)}" alt="">` : ''}
          <div class="eyebrow">${icon('server', 'sm')}FEATURED SERVER · ${esc(f.servers.length)} ${f.servers.length === 1 ? 'SERVER' : 'SERVERS'} IN YOUR LIST</div>
          <h1>${esc(featured.name)}</h1>
          ${featured.tagline || featured.description ? `<p class="desc">${esc(featured.tagline || featured.description)}</p>` : ''}
          <div class="row" style="flex-wrap:wrap">${serverChips(featured)}<span data-status="${esc(featured.id)}">${statusHtml(featured)}</span></div>
          <div class="actions">${serverButton(featured, { big: true })}
            <button class="btn lg" data-act="server-details" data-id="${esc(featured.id)}">Details</button></div>
        </div>
      </section>
      ${rest.length ? `<div class="section-title"><h2>All servers</h2></div>
      <div class="grid stagger">${rest.map((s, i) => this.cardHtml(s, i)).join('')}</div>` : ''}`;
  },

  cardHtml(s, i) {
    return `<article class="server-card" data-act="server-details" data-id="${esc(s.id)}">
      <div class="top"><div class="scene">${sceneSvg(i + 5)}${s.banner ? `<img class="banner" src="${esc(s.banner)}" alt="">` : ''}</div>
        ${s.icon ? `<img class="icon" src="${esc(s.icon)}" alt="">` : `<div class="icon" style="display:grid;place-items:center">${icon('server')}</div>`}
      </div>
      <div class="body">
        <h3>${esc(s.name)}</h3>
        <p class="muted ellipsis" style="font-size:13px">${esc(s.tagline || s.description || s.address || '')}</p>
        <div class="meta">${serverChips(s)}</div>
        <div class="foot"><span class="grow" data-status="${esc(s.id)}">${statusHtml(s)}</span>${serverButton(s)}</div>
      </div>
    </article>`;
  },

  recentHtml() {
    const mine = S.instances.filter(i => !i.serverId).slice(0, 6);
    if (!mine.length) return '';
    return `<div class="section-title"><h2 class="grow">Jump back in</h2><button class="btn ghost sm" data-act="nav" data-page="library">See library${icon('right', 'sm')}</button></div>
      <div class="inst-row stagger">${mine.map(instCardHtml).join('')}</div>`;
  },

  mount(root) {
    let alive = true;
    const load = async (force) => {
      try {
        S.feed = await api('feed.load', force);
      } catch (e) { errToast(e); S.feed = { servers: [], announcements: [], offline: true }; }
      if (!alive) return;
      const box = $('#home-feed', root);
      if (box) { box.innerHTML = this.feedHtml(); parallax(box); }
      for (const s of S.feed.servers) {
        if (!s.address) continue;
        api('feed.status', s.address).then(st => {
          S.statuses[s.address] = st;
          if (!alive) return;
          // No icon in the feed? Use the server's own icon from its status ping.
          if (!s.icon && st.favicon) { s.icon = st.favicon; const box = $('#home-feed', root); if (box) { box.innerHTML = this.feedHtml(); parallax(box); } return; }
          const el = $(`[data-status="${CSS.escape(s.id)}"]`, root);
          if (el) el.innerHTML = statusHtml(s);
        }).catch(() => { });
      }
    };
    load(false);
    ACTIONS['feed-refresh'] = () => { S.statuses = {}; load(true); };
    return () => { alive = false; };
  },
};

function instCardHtml(i) {
  const running = S.running.has(i.id);
  return `<div class="inst-card" data-act="open-instance" data-id="${esc(i.id)}">
    ${instIcon(i)}
    <div class="grow"><div class="title ellipsis">${esc(i.name)}</div>
      <div class="sub">${esc(i.minecraft)} · ${esc(loaderLabel(i.loader))}${running ? ' · <span style="color:var(--ok)">Running</span>' : ''}</div></div>
    ${running
      ? `<button class="btn sm icon play running" data-act="stop-instance" data-id="${esc(i.id)}" title="Stop">${icon('stop', 'sm')}</button>`
      : `<button class="btn primary sm icon play" data-act="play-instance" data-id="${esc(i.id)}" title="Play">${icon('play', 'sm')}</button>`}
  </div>`;
}

// ---------- server actions ----------
async function runServer(kind, id) {
  if (kind === 'play' && !currentAccount()) { openAccounts(); toast('Sign in with your Microsoft account to play.', 'info'); return; }
  const work = api(kind === 'play' ? 'servers.play' : 'servers.install', id);
  // Task events will flip the button into its "Working" state.
  setTimeout(() => refreshPage(), 150);
  try {
    await work;
    if (kind === 'install') toast('Installed! Hit Play to join.');
  } catch (e) { errToast(e); }
  await loadInstances();
  renderSidebar();
  if (['home', 'server'].includes(S.route.page)) refreshPage();
}

Object.assign(ACTIONS, {
  'server-install': (el) => runServer('install', el.dataset.id),
  'server-play': (el) => runServer('play', el.dataset.id),
  'server-details': (el, e) => { const b = e.target.closest('button'); if (b && b !== el) return; navigate('server', { id: el.dataset.id }); },
});

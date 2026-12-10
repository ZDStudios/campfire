// Server page: hero, overview (details, players), mods, logs, and Advanced (add-your-own, reset, tuning).
PAGES.server = {
  tab: 'overview',
  lastId: null,

  server(id) { return S.feed && S.feed.servers.find(s => s.id === id); },

  render({ id }) {
    if (this.lastId !== id) { this.tab = 'overview'; this.lastId = id; }
    const s = this.server(id);
    if (!s) return `<button class="btn ghost sm" data-act="back">${icon('left', 'sm')}Back</button><div class="card empty" style="margin-top:14px"><p class="muted">Loading server…</p></div>`;
    const inst = serverInstance(s);
    if (!inst && this.tab !== 'overview') this.tab = 'overview';
    const st = S.statuses[s.address];
    const tabs = [['overview', 'Overview', 'info'], ['mods', 'Mods', 'puzzle'], ['logs', 'Logs', 'terminal'], ['advanced', 'Advanced', 'settings']];
    return `
      <button class="btn ghost sm" data-act="back" style="margin-bottom:14px">${icon('left', 'sm')}Back</button>
      <section class="hero srv-hero" data-parallax>
        <div class="scene">${sceneSvg(3)}${s.banner ? `<img class="banner" src="${esc(s.banner)}" alt="">` : ''}<div class="shade"></div></div>
        <div class="content srv-hero-row">
          ${s.icon ? `<img class="server-icon big floaty" src="${esc(s.icon)}" alt="">` : `<div class="server-icon big floaty" style="display:grid;place-items:center;background:var(--surface-2)">${icon('server', 'lg')}</div>`}
          <div class="grow" style="min-width:0">
            <div class="eyebrow">${icon('server', 'sm')}${inst ? 'INSTALLED' : 'NOT INSTALLED YET'}${st && st.online && st.latency ? ` · ${st.latency} MS` : ''}</div>
            <h1>${esc(s.name)}</h1>
            ${s.tagline ? `<p class="desc">${esc(s.tagline)}</p>` : ''}
            <div class="row" style="flex-wrap:wrap;margin-top:12px">${serverChips(s)}<span data-status="${esc(s.id)}">${statusHtml(s)}</span></div>
          </div>
          <div class="srv-actions">${serverButton(s, { big: true })}</div>
        </div>
      </section>
      <div class="tabs" style="margin-top:22px">${tabs.map(([k, l, ic]) => {
        const locked = !inst && k !== 'overview';
        return `<button class="${this.tab === k ? 'on' : ''}" ${locked ? 'disabled title="Install first"' : ''} data-act="srv-tab" data-tab="${k}">${icon(ic, 'sm')}${l}</button>`;
      }).join('')}</div>
      <div id="srv-body"></div>`;
  },

  mount(root, { id }) {
    let alive = true;
    const offs = [];
    const go = async () => {
      if (!this.server(id)) {
        try { S.feed = await api('feed.load'); } catch { }
        if (!alive) return;
        if (!this.server(id)) { root.innerHTML = `<div class="card empty"><h3>That server isn't in the list anymore</h3><button class="btn" data-act="nav" data-page="home">Home</button></div>`; return; }
        return renderPage();
      }
      const s = this.server(id);
      const inst = serverInstance(s);
      const body = $('#srv-body', root);
      if (this.tab === 'overview') this.mountOverview(body, s, inst, () => alive);
      else if (this.tab === 'mods') PAGES.instance.mountContent(body, inst, 'mods', () => alive);
      else if (this.tab === 'logs') offs.push(PAGES.instance.mountLogs(body, inst));
      else this.mountAdvanced(body, s, inst, () => alive);
      if (s.address) api('feed.status', s.address).then(st => {
        if (!alive) return;
        const prev = S.statuses[s.address];
        S.statuses[s.address] = st;
        const el = $(`[data-status="${CSS.escape(s.id)}"]`, root);
        if (el) el.innerHTML = statusHtml(s);
        if (!prev && this.tab === 'overview') this.fillPlayers(root, s);
      }).catch(() => { });
      parallax(root);
    };
    go();
    return () => { alive = false; offs.forEach(f => f && f()); };
  },

  mountOverview(body, s, inst, alive) {
    const desc = s.description ? DOMPurify.sanitize(marked.parse(s.description)) : '<p>No description yet.</p>';
    const loaderTxt = s.loader ? `${loaderLabel(s.loader)} ${s.loader.version && s.loader.version !== 'latest' ? s.loader.version : ''}` : 'Vanilla';
    const packTxt = s.pack ? (s.pack.url.split('/').pop().split('?')[0] || 'Server pack') : (s.mods && s.mods.length ? `${s.mods.length} mod${s.mods.length > 1 ? 's' : ''}` : 'None');
    body.innerHTML = `
      <div class="srv-grid">
        <div class="stagger">
          <div class="card pad"><h3 style="margin-bottom:8px">About</h3><div class="md">${desc}</div></div>
          <div class="card pad"><h3 style="margin-bottom:12px">How it works</h3>
            <ol class="steps-list">
              <li><b>Install</b><span>Downloads Minecraft ${esc(s.minecraft || '')}, ${esc(loaderLabel(s.loader))}, Java and the server's mods.</span></li>
              <li><b>Play</b><span>Checks for a newer pack first, then joins ${esc(s.address || 'the server')} directly.</span></li>
              <li><b>Stay in sync</b><span>${s.sync && s.sync.stateFile ? `${esc(s.sync.name || 'The server')} checks your mods every time you join. If the server changed, it updates them and Campfire restarts the game for you.` : 'Mods update on their own. Anything you add yourself stays.'}</span></li>
            </ol></div>
          <div class="card pad" id="srv-players"><h3>Online now</h3><p class="faint" style="margin-top:6px">Checking…</p></div>
        </div>
        <div class="stagger">
          <div class="card pad info-list">
            ${this.infoRow('globe', 'Address', `<span class="mono">${esc(s.address || '—')}</span>`, s.address ? `<button class="btn ghost sm icon" data-copy="${esc(s.address)}" title="Copy">${icon('copy', 'sm')}</button>` : '')}
            ${this.infoRow('cube', 'Minecraft', esc(s.minecraft || 'From pack'))}
            ${this.infoRow('puzzle', 'Mod loader', esc(loaderTxt.trim()))}
            ${this.infoRow('package', 'Server pack', `<span class="ellipsis" style="max-width:190px;display:inline-block;vertical-align:bottom">${esc(packTxt)}</span>`)}
            ${this.infoRow('chip', 'Recommended RAM', s.memoryMB ? `${(s.memoryMB / 1024).toFixed(0)} GB` : 'Default')}
            ${s.sync && s.sync.stateFile ? this.infoRow('refresh', 'Mod sync', `${esc(s.sync.name || 'Sync mod')}, on every join`) : ''}
            ${s.automodpack && s.automodpack.fingerprint ? this.infoRow('lock', 'AutoModpack', 'Fingerprint trusted automatically') : ''}
            ${inst ? this.infoRow('clock', 'Played', inst.playtimeMs ? fmtDuration(inst.playtimeMs) : 'Not yet') : ''}
          </div>
          ${s.website ? `<button class="btn" style="width:100%;margin-top:12px" data-act="link" data-href="${esc(s.website)}">${icon('external')}Website</button>` : ''}
        </div>
      </div>`;
    body.addEventListener('click', (e) => {
      const c = e.target.closest('[data-copy]');
      if (c) { navigator.clipboard.writeText(c.dataset.copy); toast('Address copied'); }
    });
    this.fillPlayers(body, s);
  },

  infoRow(ic, label, value, extra = '') {
    return `<div class="info-row">${icon(ic, 'sm')}<span class="faint">${label}</span><span class="grow"></span><span class="v">${value}</span>${extra}</div>`;
  },

  fillPlayers(root, s) {
    const box = $('#srv-players', root);
    const st = S.statuses[s.address];
    if (!box || !st) return;
    if (!st.online) { box.innerHTML = `<h3>Online now</h3><p class="faint" style="margin-top:6px">The server is offline right now.</p>`; return; }
    const p = st.players || { online: 0, max: 0, sample: [] };
    box.innerHTML = `<div class="row"><h3 class="grow">Online now</h3><span class="big-num"><b data-count="${p.online}">0</b><span class="faint"> / ${p.max}</span></span></div>
      ${p.sample && p.sample.length ? `<div class="player-row">${p.sample.map((pl, i) => `<span class="player" style="--i:${i}"><img src="${esc(playerFaceUrl(s, pl))}" alt="">${esc(typeof pl === 'string' ? pl : pl.name)}</span>`).join('')}</div>`
        : `<p class="faint" style="margin-top:6px">${p.online ? 'Players are online (names hidden by the server).' : 'Nobody is on yet. Be the first!'}</p>`}
      ${st.motd ? `<p class="muted mono" style="margin-top:12px;font-size:12px">${esc(st.motd)}</p>` : ''}`;
    countUp(box);
  },

  async mountAdvanced(body, s, inst, alive) {
    body.innerHTML = `
      <div class="callout warn stagger-1">${icon('alert')}<div><b>Advanced options.</b> The server pack is set up to match ${esc(s.name)}. Adding or removing mods can stop you joining or crash the game.
        Client-side extras like minimaps, shaders and resource packs are usually fine. Anything you change here can be undone with <b>Reset to server pack</b>.</div></div>
      <div class="adv-grid stagger">
        <div class="card pad"><h3>${icon('plus', 'sm')} Add your own</h3><p class="faint">Your additions stay when the pack updates.</p>
          <div class="row" style="flex-wrap:wrap;margin-top:12px">
            <button class="btn" data-adv="browse" data-type="mod">${icon('puzzle')}Mods</button>
            <button class="btn" data-adv="browse" data-type="resourcepack">${icon('image')}Resource packs</button>
            <button class="btn" data-adv="browse" data-type="shader">${icon('sun')}Shaders</button></div></div>
        <div class="card pad"><h3>${icon('copy', 'sm')} Your changes</h3><p class="faint" id="adv-changes">Counting…</p>
          <div class="row" style="margin-top:12px"><button class="btn danger" data-adv="reset">${icon('refresh')}Reset to server pack</button></div></div>
        <div class="card pad"><h3>${icon('download', 'sm')} Repair</h3><p class="faint">Download the server pack again, or re-check Minecraft's own files.</p>
          <div class="row" style="flex-wrap:wrap;margin-top:12px"><button class="btn" data-adv="resync">${icon('download')}Re-download pack</button>
            <button class="btn" data-act="inst-repair" data-id="${esc(inst.id)}">${icon('refresh')}Repair game files</button></div></div>
        <div class="card pad"><h3>${icon('folder', 'sm')} Files</h3><p class="faint">Screenshots, worlds, configs and crash reports live here.</p>
          <div class="row" style="flex-wrap:wrap;margin-top:12px"><button class="btn" data-act="inst-folder" data-id="${esc(inst.id)}">${icon('folder')}Game folder</button>
            <button class="btn" data-act="inst-folder" data-id="${esc(inst.id)}" data-sub="config">Configs</button>
            <button class="btn" data-act="inst-folder" data-id="${esc(inst.id)}" data-sub="screenshots">Screenshots</button></div></div>
      </div>
      <div class="section-title"><h2>Performance &amp; launch</h2></div>
      <div id="adv-settings"></div>`;
    PAGES.instance.mountSettings($('#adv-settings', body), inst);
    const count = async () => {
      try {
        const added = await api('servers.userAdded', s.id);
        if (!alive()) return;
        const el = $('#adv-changes', body);
        if (el) el.innerHTML = added.length ? `You've added <b>${added.length}</b> file${added.length > 1 ? 's' : ''}: ${added.slice(0, 4).map(f => esc(f.split('/').pop())).join(', ')}${added.length > 4 ? '…' : ''}` : 'Nothing added. You\'re running the exact server pack.';
      } catch { }
    };
    count();
    body.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-adv]'); if (!b) return;
      const a = b.dataset.adv;
      if (a === 'browse') {
        if (await confirmServerModAdd(inst)) navigate('browse', { target: inst.id, type: b.dataset.type });
      } else if (a === 'reset') {
        if (!await confirmDialog('Reset to the server pack?', 'This removes every mod, resource pack and shader you added, re-enables server mods you turned off, and downloads the server pack again. Worlds, screenshots and settings are kept.', { okText: 'Reset', danger: true })) return;
        b.disabled = true;
        try { const r = await api('servers.reset', s.id); toast(`Reset done. Removed ${r.removed} added file(s).`); } catch (err) { errToast(err); }
        b.disabled = false; count();
      } else if (a === 'resync') {
        b.disabled = true;
        try { await api('servers.resync', s.id); toast('Server pack re-downloaded'); } catch (err) { errToast(err); }
        b.disabled = false; count();
      }
    });
  },
};

// Adding content to a server instance: warn once per session.
const warnedServerMods = new Set();
async function confirmServerModAdd(inst) {
  if (!inst || !inst.serverId || warnedServerMods.has(inst.id)) return true;
  const ok = await confirmDialog('Add to a server pack?',
    `${inst.name} is set up to match its server. Mods the server doesn't have can stop you joining or crash the game. Client-side mods (minimaps, shaders, performance) are usually fine. Your additions stay when the pack updates, and Advanced → Reset to server pack undoes them.`,
    { okText: 'I understand, continue' });
  if (ok) warnedServerMods.add(inst.id);
  return ok;
}

// Numbers that count up from 0 (players online).
function countUp(root) {
  $$('[data-count]', root).forEach(el => {
    const target = Number(el.dataset.count) || 0;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !target) { el.textContent = target; return; }
    const t0 = performance.now(), dur = 700;
    const tick = (t) => { const k = Math.min(1, (t - t0) / dur); el.textContent = Math.round(target * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
}

// Hero scenes drift gently with the mouse.
function parallax(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  $$('[data-parallax]', root).forEach(hero => {
    const svg = $('.scene svg', hero), stars = $('.scene .stars', hero);
    hero.addEventListener('mousemove', (e) => {
      const r = hero.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      if (svg) svg.style.transform = `translate(${x * -14}px, ${y * -6}px) scale(1.04)`;
      if (stars) stars.style.transform = `translate(${x * -6}px, ${y * -4}px)`;
    });
    hero.addEventListener('mouseleave', () => { if (svg) svg.style.transform = ''; if (stars) stars.style.transform = ''; });
  });
}

Object.assign(ACTIONS, {
  'srv-tab': (el) => { if (el.disabled) return; PAGES.server.tab = el.dataset.tab; renderPage(); },
});

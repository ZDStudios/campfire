// Settings: appearance, accounts, game defaults, server feed, integrations, about.
function themeCardsHtml(current) {
  return THEMES.map(t => `<button class="theme-card ${t.id === current ? 'on' : ''}" data-theme-pick="${t.id}">
      <div class="pv" data-theme="${t.id}" style="background:var(--bg)"><div class="scene">${sceneSvg(t.id.length)}</div>
        <div class="mock"><i class="a"></i><i style="width:46px"></i><i style="width:20px"></i></div></div>
      <div class="lbl" data-theme="${t.id}"><span>${esc(t.name)}</span><span class="sw">${t.sw.map(c => `<b style="background:${c}"></b>`).join('')}</span></div>
    </button>`).join('');
}

PAGES.settings = {
  render() {
    const s = S.settings;
    const feeds = Array.isArray(s.feedUrls) ? s.feedUrls : [];
    return `
      <div class="page-head"><div class="grow"><h1>Settings</h1><p class="muted">Make ${esc(S.info.name || 'Campfire')} yours.</p></div></div>

      <div class="section-title">${icon('palette')}<h2>Theme</h2></div>
      <div class="theme-grid" style="margin-top:0">${themeCardsHtml(s.theme)}</div>

      <div class="section-title">${icon('users')}<h2 class="grow">Accounts</h2><button class="btn sm" data-act="accounts">Manage</button></div>
      <div class="list">${S.accounts.map(a => `<div class="item"><img class="avatar" src="${esc(avatarUrl(a))}" alt=""><div class="grow"><div class="name">${esc(a.name)}</div>
        <div class="file">${a.type === 'offline' ? 'Offline (dev)' : 'Microsoft account'}</div></div>${a.id === S.selected ? `<span class="chip accent">${icon('check')}Active</span>` : ''}</div>`).join('')
        || `<div class="item"><div class="grow muted">Not signed in.</div><button class="btn primary sm" data-act="accounts">Sign in</button></div>`}</div>

      <div class="section-title">${icon('chip')}<h2>Game</h2></div>
      <div class="settings-grid">
        <label class="field full"><span class="row"><span class="grow">Default memory</span><span class="muted" id="st-mem-v">${(s.memoryMB / 1024).toFixed(1)} GB</span></span>
          <input type="range" id="st-mem" min="1024" max="${Math.min(32768, Math.floor((S.info.totalMemMB || 16384) / 1024) * 1024)}" step="512" value="${s.memoryMB}" style="accent-color:var(--accent)">
          <span class="hint">Your PC has ${((S.info.totalMemMB || 0) / 1024).toFixed(0)} GB. Leave some for Windows; 4 GB suits vanilla, 6–8 GB suits big modpacks.</span></label>
        <div class="field">When the game starts
          <div class="seg" id="st-onlaunch">${[['minimize', 'Minimize launcher'], ['keep', 'Keep open'], ['close', 'Close launcher']].map(([v, l]) => `<button data-v="${v}" class="${s.onLaunch === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <div class="field">Window size
          <div class="row"><input class="input" id="st-w" type="number" value="${s.resolution.width}" style="width:96px"><span class="faint">×</span><input class="input" id="st-h" type="number" value="${s.resolution.height}" style="width:96px">
          <label class="row faint" style="font-weight:500">Fullscreen <span class="switch"><input type="checkbox" id="st-fs" ${s.resolution.fullscreen ? 'checked' : ''}><span></span></span></label></div></div>
        <label class="field full">Extra Java arguments (all instances)<input class="input mono" id="st-jvm" value="${esc(s.jvmArgs)}" placeholder="Leave empty unless you know you need it"></label>
        <div class="field full"><span class="row"><span class="grow">Show snapshots when creating instances</span><label class="switch"><input type="checkbox" id="st-snap" ${s.showSnapshots ? 'checked' : ''}><span></span></label></span></div>
      </div>

      <div class="section-title">${icon('server')}<h2 class="grow">Server feed</h2><button class="btn sm" id="st-feed-test">${icon('refresh', 'sm')}Reload servers</button></div>
      <label class="field">Feed URLs, one per line
        <textarea class="input mono" id="st-feeds" rows="3" placeholder="https://raw.githubusercontent.com/you/servers/main/servers.json">${esc(feeds.join('\n'))}</textarea>
        <span class="hint">The list of servers everyone sees on Home. Leave empty to use the built-in list. Each URL points at a servers.json file (GitHub, your VPS, anywhere).</span></label>
      <p class="faint" id="st-feed-status" style="margin-top:8px;font-size:12.5px"></p>

      <div class="section-title">${icon('key')}<h2>Integrations</h2></div>
      <label class="field">CurseForge API key
        <input class="input mono" id="st-cf" type="password" value="${esc(s.cfApiKey)}" placeholder="$2a$10$…">
        <span class="hint">Needed to browse CurseForge and import CurseForge packs. Get a free key at <a data-act="link" data-href="https://console.curseforge.com/" style="cursor:pointer">console.curseforge.com</a>. Modrinth needs no key.</span></label>

      <div class="section-title">${icon('download')}<h2>Updates</h2></div>
      <div id="st-updates">${updateSectionHtml()}</div>

      <div class="section-title">${icon('info')}<h2>About</h2></div>
      <div class="card" style="padding:16px;display:flex;gap:14px;align-items:center">
        <span style="width:44px;height:44px">${logoSvg()}</span>
        <div class="grow"><div style="font-weight:700">${esc(S.info.name)} ${esc(S.info.version)}</div><div class="faint mono">${esc(S.info.dataDir)}</div></div>
        <button class="btn" data-act="open-data">${icon('folder')}Open data folder</button>
        <button class="btn ghost" data-act="rerun-setup">Run setup again</button>
      </div>`;
  },

  mount(root) {
    const save = debounce(async (patch) => { try { S.settings = await api('settings.set', patch); } catch (e) { errToast(e); } }, 300);
    root.addEventListener('click', async (e) => {
      const th = e.target.closest('[data-theme-pick]');
      if (th) {
        S.settings = await api('settings.set', { theme: th.dataset.themePick });
        applyTheme(S.settings.theme);
        $$('[data-theme-pick]', root).forEach(x => x.classList.toggle('on', x === th));
      }
      const ol = e.target.closest('#st-onlaunch button');
      if (ol) { $$('#st-onlaunch button', root).forEach(x => x.classList.toggle('on', x === ol)); save({ onLaunch: ol.dataset.v }); }
    });
    $('#st-mem', root).oninput = (e) => { $('#st-mem-v', root).textContent = (e.target.value / 1024).toFixed(1) + ' GB'; save({ memoryMB: Number(e.target.value) }); };
    const res = () => save({ resolution: { width: Number($('#st-w', root).value) || 1280, height: Number($('#st-h', root).value) || 720, fullscreen: $('#st-fs', root).checked } });
    $('#st-w', root).oninput = res; $('#st-h', root).oninput = res; $('#st-fs', root).onchange = res;
    $('#st-jvm', root).oninput = (e) => save({ jvmArgs: e.target.value });
    $('#st-snap', root).onchange = (e) => save({ showSnapshots: e.target.checked });
    $('#st-cf', root).oninput = (e) => save({ cfApiKey: e.target.value.trim() });
    $('#st-feeds', root).oninput = (e) => {
      const urls = e.target.value.split(/\s+/).map(x => x.trim()).filter(Boolean);
      save({ feedUrls: urls.length ? urls : null });
    };
    const testFeed = async () => {
      const el = $('#st-feed-status', root);
      el.textContent = 'Loading…';
      await new Promise(r => setTimeout(r, 350));
      try {
        const f = await api('feed.load', true);
        S.feed = f;
        el.innerHTML = `${f.usingBundled ? 'Using the built-in list. ' : ''}Found <b>${f.servers.length}</b> server${f.servers.length === 1 ? '' : 's'}.` +
          (f.errors.length ? ` <span style="color:var(--danger)">${esc(f.errors.join(' · '))}</span>` : '');
      } catch (e) { el.textContent = cleanErr(e); }
    };
    $('#st-feed-test', root).onclick = testFeed;
    wireUpdateSection($('#st-updates', root));
    testFeed();
  },
};

Object.assign(ACTIONS, {
  'open-data': () => api('shell.openData'),
  'rerun-setup': () => startSetup(),
});

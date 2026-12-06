// Library: all instances, new instance, modpack import.
PAGES.library = {
  filter: 'all',
  render() {
    const list = S.instances.filter(i => this.filter === 'all' || (this.filter === 'servers' ? i.serverId : !i.serverId));
    const counts = { all: S.instances.length, servers: S.instances.filter(i => i.serverId).length, mine: S.instances.filter(i => !i.serverId).length };
    return `
      <div class="page-head"><div class="grow"><h1>Library</h1><p class="muted">Every instance you have, from server packs to your own worlds.</p></div>
        <button class="btn" data-act="import-pack">${icon('upload')}Import pack</button>
        <button class="btn primary" data-act="new-instance">${icon('plus')}New instance</button></div>
      <div class="tabs">
        ${[['all', 'All'], ['servers', 'Servers'], ['mine', 'My instances']].map(([k, l]) => `<button class="${this.filter === k ? 'on' : ''}" data-act="lib-filter" data-f="${k}">${l}<span class="count">${counts[k]}</span></button>`).join('')}
      </div>
      ${list.length ? `<div class="inst-row stagger">${list.map(instCardHtml).join('')}</div>` : `
        <div class="card empty"><div class="art">${icon('cube')}</div><h3>Nothing here yet</h3>
          <p class="faint">Create an instance with any Minecraft version and mod loader, or import a .mrpack / CurseForge zip.</p>
          <div class="row"><button class="btn" data-act="import-pack">${icon('upload')}Import pack</button><button class="btn primary" data-act="new-instance">${icon('plus')}New instance</button></div></div>`}`;
  },
  mount() {
    loadInstances().then(() => { if (S.route.page === 'library') { $('#main .page').innerHTML = this.render(); } });
  },
};

function openNewInstance() {
  const st = { mc: null, loader: 'vanilla', loaderVersion: '', snapshots: !!S.settings.showSnapshots, versions: [] };
  const m = modal({
    title: 'New instance',
    body: `
      <label class="field">Name<input class="input" id="ni-name" placeholder="My survival world" maxlength="48"></label>
      <label class="field"><span class="row"><span class="grow">Minecraft version</span>
        <span class="row faint" style="font-weight:500;font-size:12px">Snapshots <label class="switch"><input type="checkbox" id="ni-snap" ${st.snapshots ? 'checked' : ''}><span></span></label></span></span>
        <select class="input" id="ni-mc"><option>Loading…</option></select></label>
      <div class="field">Mod loader
        <div class="seg" id="ni-loader">${['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'].map(l => `<button data-l="${l}" class="${l === 'vanilla' ? 'on' : ''}">${LOADER_NAMES[l]}</button>`).join('')}</div></div>
      <label class="field hidden" id="ni-lv-wrap">Loader version<select class="input" id="ni-lv"></select></label>`,
    foot: `<button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="ni-create">${icon('plus')}Create</button>`,
  });
  const r = m.root;
  const loadVersions = async () => {
    try {
      st.versions = await api('mc.versions', st.snapshots);
      $('#ni-mc', r).innerHTML = st.versions.map(v => `<option value="${esc(v.id)}">${esc(v.id)}${v.type !== 'release' ? ` (${esc(v.type)})` : ''}</option>`).join('');
      st.mc = st.versions[0] && st.versions[0].id;
      loadLoaders();
    } catch (e) { errToast(e); }
  };
  const loadLoaders = async () => {
    const wrap = $('#ni-lv-wrap', r);
    if (st.loader === 'vanilla') { wrap.classList.add('hidden'); return; }
    wrap.classList.remove('hidden');
    const sel = $('#ni-lv', r);
    sel.innerHTML = '<option>Loading…</option>';
    try {
      const list = await api('mc.loaders', st.loader, st.mc);
      if (!list.length) { sel.innerHTML = `<option value="">No ${LOADER_NAMES[st.loader]} for ${esc(st.mc)}</option>`; st.loaderVersion = ''; return; }
      const best = list.find(x => x.recommended) || list.find(x => x.stable) || list[0];
      sel.innerHTML = list.slice(0, 80).map(x => `<option value="${esc(x.version)}" ${x === best ? 'selected' : ''}>${esc(x.version)}${x.recommended ? ' (recommended)' : !x.stable ? ' (beta)' : ''}</option>`).join('');
      st.loaderVersion = best.version;
    } catch (e) { sel.innerHTML = `<option value="">Couldn't load versions</option>`; }
  };
  $('#ni-snap', r).onchange = (e) => { st.snapshots = e.target.checked; loadVersions(); };
  $('#ni-mc', r).onchange = (e) => { st.mc = e.target.value; loadLoaders(); };
  $('#ni-lv', r).onchange = (e) => { st.loaderVersion = e.target.value; };
  $('#ni-loader', r).onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $$('#ni-loader button', r).forEach(x => x.classList.toggle('on', x === b));
    st.loader = b.dataset.l; loadLoaders();
  };
  $('#ni-create', r).onclick = async () => {
    const name = $('#ni-name', r).value.trim() || `${LOADER_NAMES[st.loader]} ${st.mc}`;
    if (!st.mc) return;
    if (st.loader !== 'vanilla' && !st.loaderVersion) { toast(`${LOADER_NAMES[st.loader]} isn't available for ${st.mc}`, 'err'); return; }
    try {
      const inst = await api('instances.create', { name, minecraft: st.mc, loader: st.loader === 'vanilla' ? null : { type: st.loader, version: st.loaderVersion } });
      m.close();
      await loadInstances();
      navigate('instance', { id: inst.id });
      toast(`Created ${inst.name}. Downloading the game in the background.`);
    } catch (e) { errToast(e); }
  };
  setTimeout(() => $('#ni-name', r).focus(), 50);
  loadVersions();
}

async function importPack() {
  try {
    const res = await api('import.pick');
    if (!res) return;
    await loadInstances();
    navigate('instance', { id: res.instance.id });
    if (res.blocked && res.blocked.length) showBlocked(res.blocked);
    else toast(`Imported ${res.instance.name}`);
  } catch (e) { errToast(e); }
}

function showBlocked(list) {
  modal({
    title: 'A few files need a manual download',
    body: `<p class="muted">These authors don't allow other launchers to download their files. Download each one and drop it into the instance's folder.</p>
      <div class="list">${list.map(b => `<div class="item"><div class="grow"><div class="name">${esc(b.name)}</div><div class="file">${esc(b.file)} → ${esc(b.folder || 'mods')}/</div></div>
      ${b.url ? `<button class="btn sm" data-act="link" data-href="${esc(b.url)}">${icon('external', 'sm')}Open</button>` : ''}</div>`).join('')}</div>`,
    foot: '<button class="btn primary" data-close>Got it</button>',
  });
}

Object.assign(ACTIONS, {
  'new-instance': () => openNewInstance(),
  'import-pack': () => importPack(),
  'lib-filter': (el) => { PAGES.library.filter = el.dataset.f; refreshPage('library'); },
});

// Instance detail: content (mods / resource packs / shaders), logs, settings.
const KIND_INFO = {
  mods: { label: 'Mods', icon: 'puzzle', browse: 'mod' },
  resourcepacks: { label: 'Resource packs', icon: 'image', browse: 'resourcepack' },
  shaderpacks: { label: 'Shaders', icon: 'sun', browse: 'shader' },
};

PAGES.instance = {
  tab: 'mods',
  render({ id }) {
    const inst = S.instances.find(i => i.id === id);
    if (!inst) return `<div class="card empty"><h3>Instance not found</h3><button class="btn" data-act="nav" data-page="library">Back to library</button></div>`;
    const running = S.running.has(id);
    const t = taskFor(id);
    const tabs = [['mods', 'Mods'], ['resourcepacks', 'Resource packs'], ['shaderpacks', 'Shaders'], ['logs', 'Logs'], ['settings', 'Settings']];
    return `
      <button class="btn ghost sm" data-act="back" style="margin-bottom:14px">${icon('left', 'sm')}Back</button>
      <div class="inst-head">
        <div data-act="inst-icon" data-id="${esc(id)}" title="Change icon">${instIcon(inst, 'lg')}</div>
        <div class="grow">
          <h1 class="ellipsis">${esc(inst.name)}</h1>
          <div class="meta">
            <span class="chip">${icon('cube')}Minecraft ${esc(inst.minecraft)}</span>
            <span class="chip">${esc(loaderLabel(inst.loader))}${inst.loader && inst.loader.version && inst.loader.version !== 'latest' ? ' ' + esc(inst.loader.version) : ''}</span>
            ${inst.serverId ? `<span class="chip accent">${icon('server')}Server pack</span>` : ''}
            <span class="chip">${icon('clock')}${inst.playtimeMs ? fmtDuration(inst.playtimeMs) + ' played' : 'Not played yet'}</span>
          </div>
        </div>
        <button class="btn icon" data-act="inst-folder" data-id="${esc(id)}" title="Open folder">${icon('folder')}</button>
        ${t ? `<button class="btn primary lg" disabled>${icon('refresh', 'spin')}Working <span data-progress-for="${esc(id)}"></span></button>`
        : running ? `<button class="btn lg" data-act="stop-instance" data-id="${esc(id)}">${icon('stop')}Stop</button>`
          : `<button class="btn primary lg" data-act="play-instance" data-id="${esc(id)}">${icon('play')}Play</button>`}
      </div>
      <div class="tabs">${tabs.map(([k, l]) => `<button class="${this.tab === k ? 'on' : ''}" data-act="inst-tab" data-tab="${k}">${l}<span class="count hidden" data-count="${k}"></span></button>`).join('')}</div>
      <div id="inst-body"></div>`;
  },

  mount(root, { id }) {
    const inst = S.instances.find(i => i.id === id);
    if (!inst) return;
    const body = $('#inst-body', root);
    let alive = true;
    const offs = [];
    if (this.tab in KIND_INFO) this.mountContent(body, inst, this.tab, () => alive);
    else if (this.tab === 'logs') offs.push(this.mountLogs(body, inst));
    else this.mountSettings(body, inst);
    return () => { alive = false; offs.forEach(f => f && f()); };
  },

  // ----- content tab -----
  async mountContent(body, inst, kind, alive) {
    const info = KIND_INFO[kind];
    const st = { items: null, updates: {}, filter: '' };
    const draw = () => {
      if (!alive()) return;
      const items = (st.items || []).filter(i => !st.filter || i.name.toLowerCase().includes(st.filter) || i.file.toLowerCase().includes(st.filter));
      const nUpd = Object.keys(st.updates).length;
      const cnt = $(`[data-count="${kind}"]`); if (cnt && st.items) { cnt.textContent = st.items.length; cnt.classList.remove('hidden'); }
      $('#ct-list', body).innerHTML = st.items === null ? `<div class="list"><div class="item"><span class="muted">Loading…</span></div></div>`
        : !items.length ? `<div class="card empty"><div class="art">${icon(info.icon)}</div><h3>No ${info.label.toLowerCase()} yet</h3>
            <p class="faint">Browse Modrinth or CurseForge, or drop files onto this page.</p>
            <button class="btn primary" data-act="inst-browse" data-id="${esc(inst.id)}" data-type="${info.browse}">${icon('compass')}Browse ${info.label.toLowerCase()}</button></div>`
          : `<div class="list">${items.map(i => `
            <div class="item ${i.enabled ? '' : 'disabled'}">
              ${i.icon ? `<img class="ic" src="${esc(i.icon)}" alt="">` : `<div class="ic">${icon(info.icon, 'sm')}</div>`}
              <div class="grow"><div class="name ellipsis">${esc(i.name)} ${i.managed ? `<span class="chip" title="${inst.serverId ? 'Managed by the server. It updates automatically.' : 'Part of the modpack'}" style="height:20px;margin-left:6px">${icon('lock')}${inst.serverId ? 'Server' : 'Pack'}</span>` : ''}</div>
                <div class="file ellipsis">${esc(i.version ? i.version + ' · ' : '')}${esc(i.file)}</div></div>
              ${st.updates[i.file] ? `<button class="btn sm" data-upd="${esc(i.file)}" title="Update to ${esc(st.updates[i.file].versionNumber)}">${icon('arrowUp', 'sm')}${esc(st.updates[i.file].versionNumber)}</button>` : ''}
              <label class="switch" title="${i.enabled ? 'Disable' : 'Enable'}"><input type="checkbox" data-toggle="${esc(i.file)}" ${i.enabled ? 'checked' : ''}><span></span></label>
              <button class="btn ghost sm icon" data-del="${esc(i.file)}" title="Delete">${icon('trash', 'sm')}</button>
            </div>`).join('')}</div>`;
      const ub = $('#ct-update-all', body);
      ub.classList.toggle('hidden', !nUpd);
      ub.innerHTML = `${icon('arrowUp')}Update all (${nUpd})`;
    };
    const load = async () => {
      try { st.items = await api('content.list', inst.id, kind); } catch (e) { st.items = []; errToast(e); }
      draw();
    };
    body.innerHTML = `
      <div class="toolbar">
        <div class="search grow" style="max-width:320px">${icon('search')}<input class="input" id="ct-filter" placeholder="Filter ${info.label.toLowerCase()}…"></div>
        <span class="grow"></span>
        <button class="btn primary hidden" id="ct-update-all"></button>
        <button class="btn" id="ct-check">${icon('refresh')}Check for updates</button>
        <button class="btn" data-act="inst-folder" data-id="${esc(inst.id)}" data-sub="${kind}">${icon('folder')}Folder</button>
        <button class="btn primary" data-act="inst-browse" data-id="${esc(inst.id)}" data-type="${info.browse}">${icon('plus')}Add ${info.label.toLowerCase()}</button>
      </div>
      <div class="dropzone" id="ct-drop">Drop .jar or .zip files here to add them</div>
      <div id="ct-list"></div>`;
    $('#ct-filter', body).oninput = (e) => { st.filter = e.target.value.toLowerCase(); draw(); };
    $('#ct-check', body).onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.innerHTML = `${icon('refresh', 'spin')}Checking…`;
      try {
        st.updates = await api('content.checkUpdates', inst.id, kind);
        const n = Object.keys(st.updates).length;
        toast(n ? `${n} update${n > 1 ? 's' : ''} available` : 'Everything is up to date', n ? 'info' : 'ok');
      } catch (err) { errToast(err); }
      b.disabled = false; b.innerHTML = `${icon('refresh')}Check for updates`;
      draw();
    };
    $('#ct-update-all', body).onclick = async () => {
      try { await api('content.applyUpdates', inst.id, kind, st.updates); st.updates = {}; toast('Updated'); } catch (e) { errToast(e); }
      load();
    };
    body.addEventListener('change', async (e) => {
      const f = e.target.dataset.toggle; if (!f) return;
      try { await api('content.toggle', inst.id, kind, f); } catch (err) { errToast(err); }
      load();
    });
    body.addEventListener('click', async (e) => {
      const del = e.target.closest('[data-del]');
      const upd = e.target.closest('[data-upd]');
      if (del) {
        const item = st.items.find(i => i.file === del.dataset.del);
        const extra = item && item.managed && inst.serverId ? ' It belongs to the server pack and will come back on the next update.' : '';
        if (await confirmDialog(`Delete ${item ? item.name : 'file'}?`, 'The file will be removed from this instance.' + extra, { okText: 'Delete', danger: true })) {
          try { await api('content.delete', inst.id, kind, del.dataset.del); } catch (err) { errToast(err); }
          load();
        }
      }
      if (upd) {
        const u = st.updates[upd.dataset.upd];
        try { await api('content.applyUpdates', inst.id, kind, { [upd.dataset.upd]: u }); delete st.updates[upd.dataset.upd]; } catch (err) { errToast(err); }
        load();
      }
    });
    const dz = $('#ct-drop', body);
    dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
    dz.ondragleave = () => dz.classList.remove('over');
    dz.ondrop = async (e) => {
      e.preventDefault(); dz.classList.remove('over');
      const files = [...e.dataTransfer.files].map(f => window.campfire.pathForFile(f)).filter(p => /\.(jar|zip)$/i.test(p));
      if (!files.length) return toast('Only .jar and .zip files can be added here', 'err');
      if (!await confirmServerModAdd(inst)) return;
      try { await api('content.addFiles', inst.id, kind, files); toast(`Added ${files.length} file(s)`); } catch (err) { errToast(err); }
      load();
    };
    draw();
    load();
  },

  // ----- logs tab -----
  mountLogs(body, inst) {
    body.innerHTML = `<div class="toolbar"><span class="muted grow">${S.running.has(inst.id) ? 'Live output from the running game.' : 'Output from the last session.'}</span>
      <button class="btn sm" id="log-copy">${icon('copy', 'sm')}Copy</button>
      <button class="btn sm" data-act="inst-folder" data-id="${esc(inst.id)}" data-sub="logs">${icon('folder', 'sm')}Logs folder</button>
      <button class="btn sm" data-act="inst-folder" data-id="${esc(inst.id)}" data-sub="crash-reports">${icon('alert', 'sm')}Crash reports</button></div>
      <div class="log mono" id="log"></div>`;
    const box = $('#log', body);
    const cls = (l) => /\/ERROR\]|Exception|\bat [\w.$]+\(/.test(l) ? 'err' : /\/WARN\]/.test(l) ? 'warn' : l.startsWith('[Campfire]') ? 'cf' : '';
    const add = (lines) => {
      const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
      box.insertAdjacentHTML('beforeend', lines.map(l => `<div class="${cls(l)}">${esc(l)}</div>`).join(''));
      while (box.childElementCount > 3000) box.firstElementChild.remove();
      if (atBottom) box.scrollTop = box.scrollHeight;
    };
    api('instances.log', inst.id).then(lines => { if (lines.length) add(lines); else box.innerHTML = '<div class="faint">No output yet. Press Play to start the game.</div>'; box.scrollTop = box.scrollHeight; });
    $('#log-copy', body).onclick = () => { navigator.clipboard.writeText(box.innerText); toast('Log copied'); };
    return window.campfire.on('game-log', (e) => { if (e.instanceId === inst.id) { if (box.querySelector('.faint')) box.innerHTML = ''; add([e.line]); } });
  },

  // ----- settings tab -----
  mountSettings(body, inst) {
    const mem = inst.memoryMB || 0;
    const total = Math.floor((S.info.totalMemMB || 16384) / 1024) * 1024;
    body.innerHTML = `
      <div class="settings-grid">
        <label class="field full">Name<input class="input" id="is-name" value="${esc(inst.name)}" maxlength="48"></label>
        <label class="field full"><span class="row"><span class="grow">Memory</span><span id="is-mem-v" class="muted">${mem ? (mem / 1024).toFixed(1) + ' GB' : `Default (${(S.settings.memoryMB / 1024).toFixed(1)} GB)`}</span></span>
          <input type="range" id="is-mem" min="0" max="${Math.min(total, 32768)}" step="512" value="${mem}" style="accent-color:var(--accent)">
          <span class="hint">Slide to 0 to use the default from Settings. Big modpacks usually want 6–8 GB.</span></label>
        <label class="field full">Extra Java arguments<input class="input mono" id="is-jvm" value="${esc(inst.jvmArgs || '')}" placeholder="-XX:+UseZGC">
          <span class="hint">Added after the defaults. Leave empty if you're not sure.</span></label>
        ${inst.serverId || (inst.server && inst.server.address) ? `<div class="field full"><span class="row"><span class="grow">Join the server automatically when you press Play</span>
          <label class="switch"><input type="checkbox" id="is-join" ${inst.autoJoin !== false ? 'checked' : ''}><span></span></label></span></div>` : ''}
      </div>
      <div class="section-title"><h2>Maintenance</h2></div>
      <div class="row" style="flex-wrap:wrap">
        <button class="btn" data-act="inst-repair" data-id="${esc(inst.id)}">${icon('refresh')}Repair game files</button>
        <button class="btn" data-act="inst-duplicate" data-id="${esc(inst.id)}">${icon('copy')}Duplicate</button>
        <button class="btn danger" data-act="inst-delete" data-id="${esc(inst.id)}">${icon('trash')}Delete instance</button>
      </div>`;
    const save = debounce(async (patch) => {
      try { await api('instances.update', inst.id, patch); await loadInstances(); renderSidebar(); } catch (e) { errToast(e); }
    }, 400);
    $('#is-name', body).oninput = (e) => { const v = e.target.value.trim(); if (v) { save({ name: v }); $('#main h1').textContent = v; } };
    $('#is-mem', body).oninput = (e) => {
      const v = Number(e.target.value);
      $('#is-mem-v', body).textContent = v ? (v / 1024).toFixed(1) + ' GB' : `Default (${(S.settings.memoryMB / 1024).toFixed(1)} GB)`;
      save({ memoryMB: v || null });
    };
    $('#is-jvm', body).oninput = (e) => save({ jvmArgs: e.target.value });
    const join = $('#is-join', body); if (join) join.onchange = (e) => save({ autoJoin: e.target.checked });
  },
};

Object.assign(ACTIONS, {
  'inst-tab': (el) => { PAGES.instance.tab = el.dataset.tab; renderPage(); },
  'inst-folder': (el) => api('instances.openFolder', el.dataset.id, el.dataset.sub || ''),
  'inst-icon': async (el) => { try { await api('instances.pickIcon', el.dataset.id); await loadInstances(); renderPage(); } catch (e) { errToast(e); } },
  'inst-browse': async (el) => {
    const inst = S.instances.find(i => i.id === el.dataset.id);
    if (await confirmServerModAdd(inst)) navigate('browse', { target: el.dataset.id, type: el.dataset.type });
  },
  'inst-repair': async (el) => { try { await api('instances.repair', el.dataset.id); toast('Game files repaired'); } catch (e) { errToast(e); } },
  'inst-duplicate': async (el) => { try { const c = await api('instances.duplicate', el.dataset.id); await loadInstances(); navigate('instance', { id: c.id }); toast('Duplicated'); } catch (e) { errToast(e); } },
  'inst-delete': async (el) => {
    const inst = S.instances.find(i => i.id === el.dataset.id);
    if (!await confirmDialog(`Delete ${inst ? inst.name : 'instance'}?`, 'This deletes its worlds, mods and settings from this PC. This cannot be undone.', { okText: 'Delete forever', danger: true })) return;
    try { await api('instances.remove', el.dataset.id); await loadInstances(); navigate('library', {}, { replace: true }); toast('Instance deleted'); } catch (e) { errToast(e); }
  },
});

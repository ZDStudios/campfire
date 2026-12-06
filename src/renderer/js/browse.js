// Browse Modrinth / CurseForge for mods, modpacks, resource packs and shaders.
const TYPE_INFO = {
  mod: { label: 'Mods', icon: 'puzzle' },
  modpack: { label: 'Modpacks', icon: 'package' },
  resourcepack: { label: 'Resource packs', icon: 'image' },
  shader: { label: 'Shaders', icon: 'sun' },
};

PAGES.browse = {
  st: { source: 'modrinth', type: 'mod', query: '', offset: 0, target: '', sort: 'relevance' },
  render(params) {
    const st = this.st;
    if (params.type) st.type = params.type;
    if (params.target !== undefined) st.target = params.target;
    if (params.type || params.target) st.offset = 0;
    const targets = S.instances;
    return `
      <div class="page-head"><div class="grow"><h1>Browse</h1><p class="muted">Find mods, modpacks, resource packs and shaders.</p></div>
        <div class="seg" id="br-source">
          <button data-src="modrinth" class="${st.source === 'modrinth' ? 'on' : ''}">Modrinth</button>
          <button data-src="curseforge" class="${st.source === 'curseforge' ? 'on' : ''}">CurseForge</button></div></div>
      <div class="tabs">${Object.entries(TYPE_INFO).map(([k, v]) => `<button class="${st.type === k ? 'on' : ''}" data-type="${k}">${icon(v.icon, 'sm')}${v.label}</button>`).join('')}</div>
      <div class="browse-controls">
        <div class="search grow" style="min-width:240px">${icon('search')}<input class="input" id="br-q" placeholder="Search ${TYPE_INFO[st.type].label.toLowerCase()}…" value="${esc(st.query)}"></div>
        ${st.type !== 'modpack' ? `<div class="target-pill">${icon('cube', 'sm')}<span class="faint" style="font-size:12.5px">Install to</span>
          <select id="br-target"><option value="">Pick an instance…</option>${targets.map(i => `<option value="${esc(i.id)}" ${i.id === st.target ? 'selected' : ''}>${esc(i.name)} (${esc(i.minecraft)} ${esc(loaderLabel(i.loader))})</option>`).join('')}</select></div>` : ''}
        <select class="input" id="br-sort" style="width:150px">${[['relevance', 'Relevance'], ['downloads', 'Downloads'], ['updated', 'Recently updated']].map(([v, l]) => `<option value="${v}" ${st.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      </div>
      <div id="br-results" class="results stagger"></div>
      <div class="pager" id="br-pager"></div>`;
  },

  targetInst() { return S.instances.find(i => i.id === this.st.target) || null; },

  mount(root) {
    const st = this.st;
    let alive = true;
    let reqId = 0;
    const run = async () => {
      const my = ++reqId;
      const box = $('#br-results', root);
      box.innerHTML = [...Array(4)].map(() => `<div class="result" style="opacity:.5"><div class="ph"></div><div class="grow"><div class="t">&nbsp;</div><div class="d">&nbsp;</div></div></div>`).join('');
      const inst = st.type !== 'modpack' ? this.targetInst() : null;
      try {
        const r = await api('browse.search', st.source, {
          query: st.query, type: st.type, offset: st.offset, sort: st.sort,
          mc: inst ? inst.minecraft : undefined, loader: inst && st.type === 'mod' ? (inst.loader ? inst.loader.type : 'vanilla') : undefined,
        });
        if (!alive || my !== reqId) return;
        this.last = r;
        box.innerHTML = r.hits.length ? r.hits.map(h => this.resultHtml(h)).join('') : `<div class="card empty"><div class="art">${icon('search')}</div><h3>No results</h3><p class="faint">${inst ? `Nothing matches for ${esc(inst.minecraft)} ${esc(loaderLabel(inst.loader))}. ` : ''}Try another search.</p></div>`;
        const pages = Math.ceil(r.total / 24), page = Math.floor(st.offset / 24) + 1;
        $('#br-pager', root).innerHTML = pages > 1 ? `<button class="btn sm" data-pg="-1" ${page <= 1 ? 'disabled' : ''}>${icon('left', 'sm')}</button>
          <span class="faint">Page ${page} of ${fmtNum(pages)}</span><button class="btn sm" data-pg="1" ${page >= pages ? 'disabled' : ''}>${icon('right', 'sm')}</button>` : '';
      } catch (e) {
        if (!alive || my !== reqId) return;
        const msg = cleanErr(e);
        box.innerHTML = `<div class="card empty"><div class="art">${icon(st.source === 'curseforge' ? 'key' : 'wifi')}</div><h3>${st.source === 'curseforge' && /API key/.test(msg) ? 'CurseForge needs a key' : "Couldn't search"}</h3>
          <p class="faint" style="max-width:460px">${esc(msg)}</p>${/API key/.test(msg) ? `<button class="btn" data-act="nav" data-page="settings">Open settings</button>` : ''}</div>`;
        $('#br-pager', root).innerHTML = '';
      }
    };
    const debounced = debounce(() => { st.offset = 0; run(); }, 350);
    $('#br-q', root).oninput = (e) => { st.query = e.target.value; debounced(); };
    $('#br-sort', root).onchange = (e) => { st.sort = e.target.value; st.offset = 0; run(); };
    const tsel = $('#br-target', root); if (tsel) tsel.onchange = (e) => { st.target = e.target.value; st.offset = 0; run(); };
    root.addEventListener('click', (e) => {
      const src = e.target.closest('[data-src]'); if (src) { st.source = src.dataset.src; st.offset = 0; S.route.params = {}; renderPage(); return; }
      const ty = e.target.closest('.tabs [data-type]'); if (ty) { st.type = ty.dataset.type; st.offset = 0; S.route.params = {}; renderPage(); return; }
      const pg = e.target.closest('[data-pg]'); if (pg) { st.offset = Math.max(0, st.offset + Number(pg.dataset.pg) * 24); run(); $('#main').scrollTop = 0; return; }
      const ins = e.target.closest('[data-install]'); if (ins) { e.stopPropagation(); const h = this.last.hits.find(x => x.id === ins.dataset.install); this.install(h, null, ins); return; }
      const res = e.target.closest('[data-proj]'); if (res) { const h = this.last.hits.find(x => x.id === res.dataset.proj); openProject(h); }
    });
    $('#br-q', root).focus();
    run();
    return () => { alive = false; };
  },

  resultHtml(h) {
    return `<div class="result" data-proj="${esc(h.id)}">
      ${h.icon ? `<img src="${esc(h.icon)}" alt="" loading="lazy">` : `<div class="ph"></div>`}
      <div class="grow">
        <div class="row" style="gap:8px"><span class="t ellipsis">${esc(h.title)}</span>${h.author ? `<span class="by">by ${esc(h.author)}</span>` : ''}</div>
        <div class="d">${esc(h.description)}</div>
        <div class="stats"><span>${icon('download', 'sm')}${fmtNum(h.downloads)}</span><span>${icon('clock', 'sm')}${timeAgo(h.updated)}</span>
          ${(h.categories || []).map(c => `<span class="chip" style="height:20px">${esc(c)}</span>`).join('')}</div>
      </div>
      <button class="btn primary" data-install="${esc(h.id)}">${icon('download')}${h.type === 'modpack' ? 'Install pack' : 'Install'}</button>
    </div>`;
  },

  async install(hit, versionId, btn) {
    const st = this.st;
    try {
      if (st.type === 'modpack') {
        if (btn) btn.disabled = true;
        const r = await api('browse.installModpack', hit.source, hit.id, { versionId, title: hit.title });
        await loadInstances();
        toast(`${r.instance.name} is ready in your Library`);
        if (r.blocked && r.blocked.length) showBlocked(r.blocked);
        return;
      }
      let target = this.targetInst();
      if (!target) target = await pickInstance();
      if (!target) return;
      if (btn) btn.disabled = true;
      const r = await api('browse.install', hit.source, hit.id, target.id, { versionId, type: st.type, title: hit.title });
      if (r.installed.length) toast(`Installed ${r.installed.length > 1 ? r.installed.length + ' files' : hit.title} into ${target.name}`);
      if (r.skipped.length) showBlocked(r.skipped.map(s => ({ name: s.name, file: s.reason, url: s.url })));
    } catch (e) { errToast(e); }
    finally { if (btn) btn.disabled = false; }
  },
};

function pickInstance() {
  return new Promise((resolve) => {
    if (!S.instances.length) { toast('Create an instance in the Library first', 'info'); return resolve(null); }
    let picked = null;
    const m = modal({
      title: 'Install into which instance?',
      body: `<div class="list">${S.instances.map(i => `<div class="item" style="cursor:pointer" data-pick="${esc(i.id)}">${instIcon(i)}<div class="grow"><div class="name">${esc(i.name)}</div><div class="file">${esc(i.minecraft)} · ${esc(loaderLabel(i.loader))}</div></div>${icon('right')}</div>`).join('')}</div>`,
    });
    m.root.addEventListener('click', (e) => {
      const p = e.target.closest('[data-pick]');
      if (p) { picked = S.instances.find(i => i.id === p.dataset.pick); PAGES.browse.st.target = picked.id; m.close(); resolve(picked); }
      else if (e.target.closest('[data-close]') || e.target === m.root) resolve(null);
    });
  });
}

async function openProject(hit) {
  const st = PAGES.browse.st;
  const inst = st.type !== 'modpack' ? PAGES.browse.targetInst() : null;
  const m = modal({
    wide: true, title: esc(hit.title),
    iconHtml: hit.icon ? `<img src="${esc(hit.icon)}" style="width:44px;height:44px;border-radius:10px" alt="">` : '',
    body: `<p class="muted">${esc(hit.description)}</p><div id="pj-body"><p class="faint">Loading…</p></div>`,
    foot: `${hit.url ? `<button class="btn ghost" data-act="link" data-href="${esc(hit.url)}">${icon('external')}Open website</button>` : ''}<span class="grow"></span>
      <button class="btn primary" data-pj-install>${icon('download')}Install latest</button>`,
  });
  m.root.addEventListener('click', (e) => {
    const v = e.target.closest('[data-ver]');
    if (e.target.closest('[data-pj-install]')) { m.close(); PAGES.browse.install(hit, null); }
    if (v) { m.close(); PAGES.browse.install(hit, v.dataset.ver); }
  });
  try {
    const [p, vers] = await Promise.all([
      api('browse.project', hit.source, hit.id),
      api('browse.versions', hit.source, hit.id, { mc: inst ? inst.minecraft : undefined, loader: inst && inst.loader ? inst.loader.type : undefined, type: st.type }).catch(() => []),
    ]);
    const html = p.bodyFormat === 'html' ? p.body : marked.parse(p.body || '');
    $('#pj-body', m.root).innerHTML = `
      ${p.gallery && p.gallery.length ? `<div class="gallery">${p.gallery.map(g => `<img src="${esc(g)}" alt="" loading="lazy">`).join('')}</div>` : ''}
      <div><h3 style="margin:6px 0 8px">Versions${inst ? ` for ${esc(inst.minecraft)} ${esc(loaderLabel(inst.loader))}` : ''}</h3>
      <div class="list version-list">${vers.slice(0, 30).map(v => `<div class="item"><div class="grow"><div class="name">${esc(v.name || v.number)}</div>
        <div class="file">${esc((v.gameVersions || []).slice(0, 4).join(', '))}${v.loaders ? ' · ' + esc(v.loaders.join(', ')) : ''} · ${timeAgo(v.date)}</div></div>
        ${v.type !== 'release' ? `<span class="chip">${esc(v.type)}</span>` : ''}<button class="btn sm" data-ver="${esc(v.id)}">${icon('download', 'sm')}Install</button></div>`).join('') || '<div class="item"><span class="muted">No compatible versions.</span></div>'}</div></div>
      <div class="md">${DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'iframe', 'form'], FORBID_ATTR: ['style'] })}</div>`;
    $$('#pj-body .md a', m.root).forEach(a => { const href = a.getAttribute('href'); a.removeAttribute('href'); a.dataset.act = 'link'; a.dataset.href = href || ''; a.style.cursor = 'pointer'; });
  } catch (e) { $('#pj-body', m.root).innerHTML = `<p class="faint">${esc(cleanErr(e))}</p>`; }
}

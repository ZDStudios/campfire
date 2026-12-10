// Shared renderer state, helpers, routing, modals and toasts.
const api = (method, ...args) => window.campfire.call(method, ...args);

const S = {
  info: {}, settings: {}, accounts: [], selected: null,
  feed: null, statuses: {}, instances: [], tasks: [], running: new Set(),
  route: { page: 'home', params: {} }, history: [],
};

const PAGES = {};
const ACTIONS = {};

// ---------- helpers ----------
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function fmtNum(n) {
  if (n == null) return '';
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(n);
}
function fmtBytes(b) {
  if (b > 1 << 20) return (b / (1 << 20)).toFixed(1) + ' MB';
  if (b > 1 << 10) return Math.round(b / (1 << 10)) + ' KB';
  return b + ' B';
}
function timeAgo(t) {
  if (!t) return 'Never';
  const s = (Date.now() - (typeof t === 'number' ? t : Date.parse(t))) / 1000;
  if (s < 60) return 'Just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  if (s < 86400 * 30) return Math.floor(s / 86400) + 'd ago';
  return new Date(t).toLocaleDateString();
}
function fmtDuration(ms) {
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}
const LOADER_NAMES = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge', vanilla: 'Vanilla' };
function loaderLabel(l) { return l && l.type ? LOADER_NAMES[l.type] || l.type : 'Vanilla'; }
function avatarUrl(acc, size = 64) {
  if (!acc) return 'https://mc-heads.net/avatar/MHF_Steve/' + size;
  return `https://mc-heads.net/avatar/${acc.type === 'offline' ? 'MHF_Steve' : acc.id}/${size}`;
}
// Face for a player in a server's "online now" list. The feed can give one per name ("faces").
// Otherwise it is looked up by account id, never by name: a name alone can belong to someone else,
// and offline-style ids (version 3, used by bots and offline servers) have no Mojang account.
function playerFaceUrl(server, player, size = 32) {
  const { name, id } = typeof player === 'string' ? { name: player } : player;
  const custom = server.faces && Object.prototype.hasOwnProperty.call(server.faces, name) && server.faces[name];
  if (custom) return custom;
  const hex = String(id || '').replace(/-/g, '');
  const real = hex.length === 32 && hex[12] !== '3' && !/^0+$/.test(hex);
  return `https://mc-heads.net/avatar/${real ? hex : id ? 'MHF_Steve' : encodeURIComponent(name)}/${size}`;
}
function currentAccount() { return S.accounts.find(a => a.id === S.selected) || null; }
function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Late night' : h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : 'Evening';
}
function taskFor(instanceId) { return S.tasks.find(t => t.instanceId === instanceId && t.state === 'running'); }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function instIcon(inst, cls = '') {
  return `<div class="inst-icon ${cls}">${inst && inst.iconUrl ? `<img src="${esc(inst.iconUrl)}" alt="">` : icon('cube', 'lg')}</div>`;
}

// ---------- theme ----------
const THEMES = [
  { id: 'ember', name: 'Ember', sw: ['#13100e', '#ff8a3d', '#ffb347'] },
  { id: 'midnight', name: 'Midnight', sw: ['#0c1018', '#5cc8ff', '#8fdcff'] },
  { id: 'grove', name: 'Grove', sw: ['#0e130f', '#8bd450', '#b5e67f'] },
  { id: 'nether', name: 'Nether', sw: ['#140c0c', '#ff5a3c', '#ff9a3c'] },
  { id: 'end', name: 'The End', sw: ['#100d16', '#e6dd7a', '#c79cff'] },
  { id: 'daylight', name: 'Daylight', sw: ['#f6f1ea', '#e8661e', '#7fb069'] },
];
function applyTheme(id) {
  const set = () => { document.documentElement.dataset.theme = id || 'ember'; };
  if (document.documentElement.dataset.theme && document.startViewTransition && !reducedMotion()) {
    document.documentElement.dataset.nav = 'theme';
    document.startViewTransition(set);
  } else set();
}

// ---------- routing ----------
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Page changes cross-fade/slide the content area with the View Transitions API.
function transition(fn, dir = 'fwd') {
  if (!document.startViewTransition || reducedMotion()) return fn();
  document.documentElement.dataset.nav = dir;
  document.startViewTransition(fn);
}
function navigate(page, params = {}, { replace = false } = {}) {
  if (!replace) S.history.push(S.route);
  S.route = { page, params };
  transition(() => { renderSidebar(); renderPage(); });
}
function back() {
  const prev = S.history.pop();
  if (prev) { S.route = prev; transition(() => { renderSidebar(); renderPage(); }, 'back'); } else navigate('home', {}, { replace: true });
}

let pageCleanup = null;
function renderPage() {
  const main = $('#main');
  if (pageCleanup) { try { pageCleanup(); } catch { } pageCleanup = null; }
  const P = PAGES[S.route.page] || PAGES.home;
  main.innerHTML = `<div class="page">${P.render(S.route.params)}</div>`;
  main.scrollTop = 0;
  if (P.mount) pageCleanup = P.mount(main.firstElementChild, S.route.params) || null;
}
// Re-render only if we're still on the same page (used by async refreshes).
function refreshPage(page) { if (!page || S.route.page === page) renderPage(); }

function renderSidebar() {
  const p = S.route.page;
  const nav = [
    ['home', 'home', 'Home'], ['library', 'library', 'Library'], ['browse', 'compass', 'Browse'], ['settings', 'settings', 'Settings'],
  ];
  const acc = currentAccount();
  const running = S.instances.filter(i => S.running.has(i.id));
  $('#sidebar').innerHTML = `
    ${nav.map(([id, ic, label]) => `<button class="nav-item ${p === id || (id === 'library' && p === 'instance') ? 'active' : ''}" data-act="nav" data-page="${id}">${icon(ic)}${label}</button>`).join('')}
    ${running.length ? `<div class="side-label">PLAYING NOW</div><div class="side-running">${running.map(i => `
      <button class="nav-item" data-act="open-instance" data-id="${esc(i.id)}"><span class="dot on"></span><span class="ellipsis">${esc(i.name)}</span></button>`).join('')}</div>` : ''}
    <div class="bottom">
      <button class="account-chip" data-act="accounts">
        <img class="avatar" src="${esc(avatarUrl(acc))}" alt="">
        <div class="grow"><div class="name ellipsis">${acc ? esc(acc.name) : 'Not signed in'}</div>
        <div class="sub">${acc ? (acc.type === 'offline' ? 'Offline (dev)' : 'Microsoft account') : 'Click to sign in'}</div></div>
        ${icon('down', 'sm')}
      </button>
    </div>`;
}

// ---------- overlays ----------
function toast(msg, kind = 'ok', ms = 4500) {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `${icon(kind === 'err' ? 'alert' : kind === 'info' ? 'info' : 'check')}<div class="grow">${esc(msg)}</div>`;
  $('#dock').appendChild(el);
  setTimeout(() => { el.classList.add('leaving'); setTimeout(() => el.remove(), 220); }, ms);
}
function errToast(e) { toast(String(e && e.message || e).replace(/^Error invoking remote method 'call': (Error: )?/, ''), 'err', 9000); }
function cleanErr(e) { return String(e && e.message || e).replace(/^Error invoking remote method 'call': (Error: )?/, ''); }

function modal({ title, body, foot = '', wide = false, onMount, iconHtml = '' }) {
  const root = document.createElement('div');
  root.className = 'modal-back';
  root.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog">
    <div class="mh">${iconHtml}<h2 class="grow">${title}</h2><button class="btn ghost icon sm" data-close>${icon('x')}</button></div>
    <div class="mb">${body}</div>${foot ? `<div class="mf">${foot}</div>` : ''}</div>`;
  const close = () => {
    document.removeEventListener('keydown', onKey);
    if (root.classList.contains('closing')) return;
    root.classList.add('closing');
    setTimeout(() => root.remove(), reducedMotion() ? 0 : 170);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
  root.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', onKey);
  $('#overlay').appendChild(root);
  const m = { root, close, el: root.firstElementChild };
  if (onMount) onMount(m);
  return m;
}

function confirmDialog(title, text, { okText = 'Confirm', danger = false } = {}) {
  return new Promise((resolve) => {
    const m = modal({
      title: esc(title), body: `<p class="muted">${esc(text)}</p>`,
      foot: `<button class="btn ghost" data-close>Cancel</button><button class="btn ${danger ? 'danger solid' : 'primary'}" data-ok>${esc(okText)}</button>`,
    });
    let done = false;
    m.root.addEventListener('click', (e) => {
      if (e.target.closest('[data-ok]')) { done = true; m.close(); resolve(true); }
      else if (e.target.closest('[data-close]') && !done) resolve(false);
    });
  });
}

// ---------- tasks dock ----------
// Task cards are keyed by id and updated in place, so progress ticks don't replay the
// card's entrance animation or reset the bar (that's what made it flash).
function renderTasks() {
  const dock = $('#dock');
  const live = new Set(S.tasks.map(t => String(t.id)));
  $$('.task', dock).forEach(el => { if (!live.has(el.dataset.task)) el.remove(); });
  let prev = null;
  for (const t of S.tasks) {
    let el = $(`.task[data-task="${t.id}"]`, dock);
    if (!el) {
      el = document.createElement('div');
      el.dataset.task = t.id;
      el.innerHTML = `<div class="t"><span class="ti"></span><span class="grow ellipsis tt"></span><span class="faint tp"></span></div>
        <div class="d"></div><div class="bar"><i></i></div>`;
      if (prev) prev.after(el); else dock.prepend(el);
    }
    prev = el;
    const pct = Math.round(t.progress * 100);
    const cls = `task ${t.state}`;
    if (el.className !== cls) {
      el.className = cls;
      $('.ti', el).innerHTML = t.state === 'running' ? icon('refresh', 'sm spin') : t.state === 'error' ? icon('alert', 'sm') : icon('check', 'sm');
    }
    const tt = $('.tt', el); if (tt.textContent !== t.title) tt.textContent = t.title;
    $('.tp', el).textContent = t.state === 'running' ? `${pct}%` : '';
    const d = $('.d', el); if (d.textContent !== t.detail) { d.textContent = t.detail; d.title = t.detail; }
    const bar = $('.bar', el); bar.style.display = t.state === 'error' ? 'none' : '';
    $('.bar > i', el).style.width = `${pct}%`;
  }
  // Let pages update their progress buttons without a full re-render.
  $$('[data-progress-for]').forEach(el => {
    const t = taskFor(el.dataset.progressFor);
    el.textContent = t ? `${Math.round(t.progress * 100)}%` : '';
  });
}

// ---------- data refresh ----------
async function loadAccounts() {
  const r = await api('accounts.list');
  S.accounts = r.accounts; S.selected = r.selected;
}
async function loadInstances() {
  S.instances = await api('instances.list');
  S.running = new Set(S.instances.filter(i => i.running).map(i => i.id));
}

// ---------- shared actions ----------
async function playInstance(id, btn) {
  if (!currentAccount()) { openAccounts(); toast('Sign in with your Microsoft account to play.', 'info'); return; }
  if (btn) { btn.disabled = true; }
  try {
    await api('instances.play', id);
    await loadInstances();
    renderSidebar();
  } catch (e) { errToast(e); }
  finally { if (btn) btn.disabled = false; refreshPage(); }
}

function openAccounts() {
  const render = () => `
    <div class="list">${S.accounts.map(a => `
      <div class="item"><img class="avatar" src="${esc(avatarUrl(a))}" alt="">
        <div class="grow"><div class="name">${esc(a.name)}</div><div class="file">${a.type === 'offline' ? 'Offline (dev only)' : 'Microsoft account'}</div></div>
        ${a.id === S.selected ? `<span class="chip accent">${icon('check')}Active</span>` : `<button class="btn sm" data-acc-use="${esc(a.id)}">Use</button>`}
        <button class="btn ghost sm icon" title="Remove" data-acc-remove="${esc(a.id)}">${icon('trash', 'sm')}</button>
      </div>`).join('') || '<div class="item"><div class="grow muted">No accounts yet.</div></div>'}</div>`;
  const m = modal({
    title: 'Accounts', body: `<div data-acc-list>${render()}</div>`,
    foot: `${S.info.dev ? '<button class="btn ghost" data-acc-offline>Add offline (dev)</button>' : ''}<button class="btn primary" data-acc-add>${icon('plus')}Add Microsoft account</button>`,
  });
  const rerender = async () => { await loadAccounts(); $('[data-acc-list]', m.root).innerHTML = render(); renderSidebar(); };
  m.root.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    try {
      if (t.dataset.accUse) { await api('accounts.select', t.dataset.accUse); await rerender(); }
      if (t.dataset.accRemove) { if (await confirmDialog('Remove account?', 'You can sign in again any time.', { okText: 'Remove', danger: true })) { await api('accounts.remove', t.dataset.accRemove); await rerender(); } }
      if (t.hasAttribute('data-acc-add')) { t.disabled = true; const a = await api('accounts.login'); toast(`Signed in as ${a.name}`); await rerender(); t.disabled = false; }
      if (t.hasAttribute('data-acc-offline')) { await api('accounts.addOffline', 'Player' + Math.floor(Math.random() * 999)); await rerender(); }
    } catch (err) { t.disabled = false; errToast(err); }
  });
}

// Global click delegation: elements with data-act="name" call ACTIONS[name](el, event).
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACTIONS[el.dataset.act];
  if (fn) { e.preventDefault(); e.stopPropagation(); fn(el, e); }
});

Object.assign(ACTIONS, {
  'nav': (el) => navigate(el.dataset.page),
  'back': () => back(),
  'open-instance': (el) => {
    const id = el.dataset.id;
    const inst = S.instances.find(i => i.id === id);
    // Server instances open their server page (overview, mods, advanced).
    if (inst && inst.serverId && S.feed && S.feed.servers.some(s => s.id === inst.serverId)) navigate('server', { id: inst.serverId });
    else navigate('instance', { id });
  },
  'play-instance': (el) => playInstance(el.dataset.id, el),
  'stop-instance': async (el) => { await api('instances.kill', el.dataset.id); },
  'accounts': () => openAccounts(),
  'link': (el) => api('shell.open', el.dataset.href),
  'win-min': () => api('win.minimize'),
  'win-max': () => api('win.maximize'),
  'win-close': () => api('win.close'),
});

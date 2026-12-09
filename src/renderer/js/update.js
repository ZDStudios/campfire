// App self-update UI: the "update available" prompt, the "restart to finish" prompt, and the Settings section.
let updatePromptOpen = false;
let wantRestartPrompt = false;

function updateNotesHtml(st) {
  return st.notes ? `<div class="md" style="max-height:220px;overflow:auto">${DOMPurify.sanitize(marked.parse(st.notes))}</div>` : '';
}

function showUpdatePrompt(st) {
  if (updatePromptOpen || !st || st.status !== 'available') return;
  updatePromptOpen = true;
  const m = modal({
    title: 'New update available',
    iconHtml: `<span style="width:40px;height:40px">${logoSvg()}</span>`,
    body: `<p class="muted">${esc(S.info.name)} <b style="color:var(--text)">${esc(st.version)}</b> is out. You have ${esc(st.current)}. Do you want to update?</p>${updateNotesHtml(st)}`,
    foot: `<button class="btn ghost" data-close>Cancel</button><button class="btn primary" data-upd-now>${icon('download')}Yes, update now</button>`,
  });
  const done = () => { updatePromptOpen = false; };
  m.root.addEventListener('click', (e) => {
    if (e.target.closest('[data-upd-now]')) { m.close(); done(); startUpdateFromPrompt(); }
    else if (e.target.closest('[data-close]') || e.target === m.root) done();
  });
}

/** "Yes, update now": open Settings → Updates and start downloading straight away. Restarts by itself when done. */
async function startUpdateFromPrompt() {
  autoRestart = true;
  wantRestartPrompt = true;
  if (S.route.page !== 'settings') navigate('settings');
  setTimeout(() => {
    const box = $('#st-updates');
    if (box) { box.scrollIntoView({ behavior: 'smooth', block: 'center' }); box.classList.add('flash'); setTimeout(() => box.classList.remove('flash'), 1600); }
  }, 350);
  S.update = { ...(S.update || {}), status: 'downloading', progress: 0 }; refreshUpdateSection();
  try { await api('update.download'); } catch (err) { autoRestart = false; errToast(err); }
}

let autoRestart = false;      // the player said "update now": restart on our own once it's downloaded
let countdown = null;         // { left, timer } while "Restarting in 5…" is showing
function startCountdown() {
  if (countdown) return;
  if (S.running.size) { autoRestart = false; return; }   // never pull the rug out from under a running game
  countdown = { left: 5, timer: setInterval(() => {
    countdown.left--;
    if (countdown.left <= 0) { clearInterval(countdown.timer); countdown = null; api('update.install'); return; }
    refreshUpdateSection();
  }, 1000) };
}
function cancelCountdown() { if (countdown) { clearInterval(countdown.timer); countdown = null; } autoRestart = false; refreshUpdateSection(); }

function showRestartPrompt(st) {
  const m = modal({
    title: 'Ready to update',
    body: `<p class="muted">${esc(S.info.name)} ${esc(st.version)} is downloaded. Restart now to finish, or it installs the next time you close ${esc(S.info.name)}.</p>
      ${S.running.size ? '<p style="color:var(--warn)">A game is still running. Restarting the launcher won\'t close it.</p>' : ''}`,
    foot: `<button class="btn ghost" data-close>Later</button><button class="btn primary" data-restart>${icon('refresh')}Restart now</button>`,
  });
  m.root.addEventListener('click', (e) => { if (e.target.closest('[data-restart]')) api('update.install'); });
}

function updateSectionHtml() {
  const st = S.update || {};
  const line = {
    dev: S.info.dev || !S.info.updateUrl ? (S.info.updateUrl ? 'Updates are off while running from source.' : "Automatic updates aren't set up for this build.") : 'Updates are off.',
    idle: 'Not checked yet.',
    checking: 'Checking…',
    none: `You're on the latest version.`,
    available: `Version <b>${esc(st.version)}</b> is available.`,
    downloading: `Downloading ${esc(st.version)}… ${Math.round((st.progress || 0) * 100)}%`,
    ready: countdown ? `${esc(st.version)} is ready. Restarting in <b>${countdown.left}</b>…` : `${esc(st.version)} is downloaded. Restart to finish.`,
    error: `<span style="color:var(--danger)">${esc(st.error || 'Update failed')}</span>`,
  }[st.mode === 'dev' ? 'dev' : st.status || 'idle'];
  const btn = countdown ? `<button class="btn ghost" data-act="upd-cancel">Not now</button><button class="btn primary" data-act="upd-install">${icon('refresh')}Restart now</button>`
    : st.status === 'available' ? `<button class="btn primary" data-act="upd-download">${icon('download')}Download update</button>`
    : st.status === 'ready' ? `<button class="btn primary" data-act="upd-install">${icon('refresh')}Restart to update</button>`
      : `<button class="btn" data-act="upd-check" ${st.status === 'checking' || st.status === 'downloading' ? 'disabled' : ''}>${icon('refresh')}Check for updates</button>`;
  return `<div class="card" style="padding:16px;display:flex;gap:14px;align-items:center;flex-wrap:wrap">
      <div class="grow"><div style="font-weight:700">${esc(S.info.name)} ${esc(S.info.version)}</div>
        <div class="muted" style="font-size:13px">${line}${st.checkedAt ? ` <span class="faint">· checked ${timeAgo(st.checkedAt)}</span>` : ''}</div></div>
      ${btn}
      ${st.status === 'downloading' ? `<div class="bar" style="flex-basis:100%"><i style="width:${Math.round((st.progress || 0) * 100)}%"></i></div>` : ''}
    </div>
    <div class="field" style="margin-top:12px"><span class="row"><span class="grow">Check for updates automatically</span>
      <label class="switch"><input type="checkbox" id="st-autoupd" ${S.settings.autoUpdate !== false ? 'checked' : ''}><span></span></label></span></div>`;
}

function refreshUpdateSection() {
  const box = $('#st-updates');
  if (box) { box.innerHTML = updateSectionHtml(); wireUpdateSection(box); }
}

function wireUpdateSection(box) {
  const t = $('#st-autoupd', box);
  if (t) t.onchange = async (e) => { S.settings = await api('settings.set', { autoUpdate: e.target.checked }); };
}

Object.assign(ACTIONS, {
  'upd-check': async () => {
    S.update = { ...(S.update || {}), status: 'checking' }; refreshUpdateSection();
    try {
      S.update = await api('update.check');
      if (S.update.status === 'available') showUpdatePrompt(S.update);
    } catch (e) { errToast(e); }
    refreshUpdateSection();
  },
  'upd-download': async () => { wantRestartPrompt = true; try { await api('update.download'); } catch (e) { errToast(e); } },
  'upd-install': () => { if (countdown) { clearInterval(countdown.timer); countdown = null; } api('update.install'); },
  'upd-cancel': () => cancelCountdown(),
});

function initUpdates() {
  api('update.state').then(st => { S.update = st; refreshUpdateSection(); if (st.status === 'available' && S.settings.setupDone) showUpdatePrompt(st); });
  window.campfire.on('update-state', (st) => {
    const prev = S.update && S.update.status;
    S.update = st;
    refreshUpdateSection();
    if (st.status === 'ready' && prev !== 'ready' && wantRestartPrompt) {
      wantRestartPrompt = false;
      if (autoRestart && S.route.page === 'settings' && !S.running.size) { startCountdown(); refreshUpdateSection(); }
      else showRestartPrompt(st);
    }
    if (st.status === 'error') autoRestart = false;
  });
  window.campfire.on('update-available', (st) => { S.update = st; refreshUpdateSection(); if (S.settings.setupDone) showUpdatePrompt(st); });
}

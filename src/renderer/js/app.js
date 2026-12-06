// Boot: load state, wire live events, render.
(async function boot() {
  S.info = await api('app.info');
  S.settings = await api('settings.get');
  applyTheme(S.settings.theme);
  document.title = S.info.name;
  $('#brand-name').textContent = S.info.name;
  $('#brand-logo').innerHTML = logoSvg('logo');
  await Promise.all([loadAccounts(), loadInstances()]);
  S.tasks = await api('tasks.list');

  window.campfire.on('tasks', (list) => {
    const before = new Set(S.tasks.filter(t => t.state === 'running').map(t => t.instanceId).filter(Boolean));
    S.tasks = list;
    renderTasks();
    const after = new Set(S.tasks.filter(t => t.state === 'running').map(t => t.instanceId).filter(Boolean));
    // A task for an instance started or finished: refresh buttons on pages that show it.
    const changed = [...before].some(x => !after.has(x)) || [...after].some(x => !before.has(x));
    if (changed && ['home', 'instance'].includes(S.route.page)) loadInstances().then(() => { renderSidebar(); refreshPage(); });
  });
  window.campfire.on('game-state', async (e) => {
    await loadInstances();
    renderSidebar();
    if (e.state !== 'window' && (S.route.page === 'home' || (S.route.page === 'instance' && S.route.params.id === e.instanceId)) && !(S.route.page === 'instance' && PAGES.instance.tab === 'logs')) refreshPage();
  });
  window.campfire.on('sync-restart', (e) => {
    const inst = S.instances.find(i => i.id === e.instanceId);
    toast(`${e.name || 'The server'} updated ${inst ? inst.name + "'s" : 'the'} mods. Starting the game again…`, 'info', 8000);
  });
  window.campfire.on('game-crash', (e) => {
    const inst = S.instances.find(i => i.id === e.instanceId);
    toast(`${inst ? inst.name : 'The game'} closed unexpectedly (code ${e.code}). Check the Logs tab.`, 'err', 12000);
  });

  initUpdates();

  const start = (location.hash || '').replace('#', '');
  renderSidebar();
  navigate(PAGES[start] ? start : 'home', {}, { replace: true });
  renderTasks();
  if (!S.settings.setupDone || start === 'setup') startSetup();
})().catch(e => {
  document.body.innerHTML = `<pre style="padding:20px;color:#f88">${String(e && e.stack || e)}</pre>`;
});

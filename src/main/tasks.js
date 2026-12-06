// Background task tracker. The renderer shows these as progress cards.
const { EventEmitter } = require('events');

const bus = new EventEmitter();
const tasks = new Map();
let seq = 0;
let pending = null;

function snapshot() {
  return [...tasks.values()].map(t => ({ ...t }));
}

function emit() {
  if (pending) return;
  pending = setTimeout(() => { pending = null; bus.emit('change', snapshot()); }, 80);
}

function create(title, meta = {}) {
  const t = { id: ++seq, title, detail: 'Starting…', progress: 0, state: 'running', error: null, ...meta, started: Date.now() };
  tasks.set(t.id, t);
  emit();
  const api = {
    id: t.id,
    update(detail, progress) {
      if (detail != null) t.detail = detail;
      if (progress != null && Number.isFinite(progress)) t.progress = Math.max(0, Math.min(1, progress));
      emit();
    },
    done(detail = 'Done') {
      t.state = 'done'; t.detail = detail; t.progress = 1; emit();
      setTimeout(() => { tasks.delete(t.id); emit(); }, 4000);
    },
    fail(err) {
      t.state = 'error'; t.error = String(err && err.message || err); t.detail = t.error; emit();
      setTimeout(() => { tasks.delete(t.id); emit(); }, 15000);
    },
  };
  return api;
}

/** Run fn(task) as a tracked task, failing the task if it throws. */
async function run(title, fn, meta) {
  const task = create(title, meta);
  try {
    const result = await fn(task);
    task.done();
    return result;
  } catch (e) {
    task.fail(e);
    throw e;
  }
}

module.exports = { bus, create, run, snapshot };

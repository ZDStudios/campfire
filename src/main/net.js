// HTTP helpers: JSON fetch and verified, resumable-by-retry file downloads.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const UA = 'campfire-launcher/1.0.0 (Minecraft launcher for friends)';

async function fetchRaw(url, opts = {}) {
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers: { 'User-Agent': UA, ...(opts.headers || {}) },
    body: opts.body,
    redirect: 'follow',
    signal: opts.signal || AbortSignal.timeout(opts.timeout || 30000),
  });
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.text()).slice(0, 300); } catch { }
    if (/^\s*</.test(detail)) detail = '';   // an HTML error page says nothing useful
    const err = new Error(`HTTP ${res.status} from ${new URL(url).host}${detail ? ': ' + detail : ''}`);
    err.status = res.status;
    err.body = detail;
    throw err;
  }
  return res;
}

async function fetchJson(url, opts = {}) {
  const headers = { Accept: 'application/json', ...(opts.headers || {}) };
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    opts = { ...opts, method: opts.method || 'POST', body: JSON.stringify(opts.json) };
  }
  const res = await fetchRaw(url, { ...opts, headers });
  return res.json();
}

async function fetchText(url, opts = {}) {
  return (await fetchRaw(url, opts)).text();
}

function hashFile(file, algo = 'sha1') {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash(algo);
    fs.createReadStream(file).on('error', reject).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex')));
  });
}

async function fileMatches(file, sha1, sha256) {
  try {
    await fs.promises.access(file);
    if (sha256) return (await hashFile(file, 'sha256')) === sha256.toLowerCase();
    if (!sha1) return true;
    return (await hashFile(file)) === sha1.toLowerCase();
  } catch { return false; }
}

/**
 * Download one file. `urls` may be a string or a list of mirrors.
 * Verifies sha1 / sha256 when given; writes to a temp file and renames on success.
 * `idleTimeout` aborts only when no data arrives for that long, so big files on slow links still finish.
 * onProgress(receivedBytes, totalBytes) reports progress (total is 0 when the server doesn't say).
 */
async function download(urls, dest, { sha1, sha256, headers, onBytes, onProgress, idleTimeout = 60000 } = {}) {
  const list = Array.isArray(urls) ? urls : [urls];
  if ((sha1 || sha256) && await fileMatches(dest, sha1, sha256)) return dest;
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const url of list) {
      const tmp = dest + '.part';
      const ctrl = new AbortController();
      let idle;
      const poke = () => { clearTimeout(idle); idle = setTimeout(() => ctrl.abort(new Error(`Download stalled: ${path.basename(dest)}`)), idleTimeout); };
      try {
        poke();
        const res = await fetchRaw(url, { headers, signal: ctrl.signal });
        const total = Number(res.headers.get('content-length')) || 0;
        let received = 0;
        const h1 = crypto.createHash('sha1');
        const h256 = sha256 ? crypto.createHash('sha256') : null;
        const body = Readable.fromWeb(res.body);
        body.on('data', chunk => {
          poke();
          h1.update(chunk); if (h256) h256.update(chunk);
          received += chunk.length;
          if (onBytes) onBytes(chunk.length);
          if (onProgress) onProgress(received, total);
        });
        await pipeline(body, fs.createWriteStream(tmp));
        clearTimeout(idle);
        if (sha1 && h1.digest('hex') !== sha1.toLowerCase()) throw new Error(`Checksum mismatch for ${path.basename(dest)}`);
        if (h256 && h256.digest('hex') !== sha256.toLowerCase()) throw new Error(`Checksum mismatch for ${path.basename(dest)} (SHA-256). The file on the server changed; update sha256 in the server feed.`);
        await fs.promises.rename(tmp, dest);
        return dest;
      } catch (e) {
        clearTimeout(idle);
        lastErr = e;
        try { await fs.promises.unlink(tmp); } catch { }
        if (e.status === 404 || e.status === 403 || /Checksum mismatch/.test(e.message)) { attempt = 3; break; }
      }
    }
  }
  throw lastErr || new Error('Download failed');
}

/** Download many files with limited concurrency. items: [{urls, dest, sha1}] */
async function downloadMany(items, { concurrency = 8, onProgress } = {}) {
  let done = 0;
  let index = 0;
  const failures = [];
  async function worker() {
    while (index < items.length) {
      const item = items[index++];
      try { await download(item.urls, item.dest, { sha1: item.sha1, headers: item.headers }); }
      catch (e) { failures.push({ item, error: e }); }
      done++;
      if (onProgress) onProgress(done, items.length, item);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length || 1) }, worker));
  if (failures.length) {
    const err = new Error(`${failures.length} download(s) failed: ${failures.slice(0, 3).map(f => path.basename(f.item.dest) + ' (' + f.error.message + ')').join(', ')}`);
    err.failures = failures;
    throw err;
  }
}

module.exports = { UA, fetchRaw, fetchJson, fetchText, download, downloadMany, hashFile, fileMatches };

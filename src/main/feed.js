// The server feed: a JSON file hosted anywhere (GitHub raw, your VPS, a gist...) that lists
// the servers your friends should see. See docs/SERVER-FEED.md for the format.
const fs = require('fs');
const path = require('path');
const paths = require('./paths');
const store = require('./store');
const { fetchJson } = require('./net');
const { ping } = require('./ping');

const brand = require('../brand.json');
const cacheFile = () => path.join(paths.cache(), 'feed-cache.json');

function feedUrls() {
  const s = store.getSettings();
  return (Array.isArray(s.feedUrls) ? s.feedUrls : brand.feedUrls).filter(Boolean);
}

function normalize(server, feedTitle) {
  const s = { ...server };
  s.id = String(s.id || s.name || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  s.loader = s.loader && typeof s.loader === 'string' ? { type: s.loader, version: 'latest' } : s.loader || null;
  s.tags = s.tags || [];
  s.feed = feedTitle;
  return s;
}

async function readOne(url) {
  if (/^https?:\/\//i.test(url)) {
    const bust = url.includes('?') ? '&' : '?';
    return fetchJson(url + bust + 't=' + Math.floor(Date.now() / 30000), { timeout: 10000, headers: { 'Cache-Control': 'no-cache' } });
  }
  const p = url.replace(/^file:\/\//, '');
  return JSON.parse(fs.readFileSync(path.isAbsolute(p) ? p : path.join(paths.appDir(), p), 'utf8'));
}

let last = null;
const statusCache = new Map();

async function load({ force = false } = {}) {
  if (!force && last && Date.now() - last.fetchedAt < 20000) return last;
  const urls = feedUrls();
  const usingBundled = urls.length === 0;
  const sources = usingBundled ? [brand.bundledFeed] : urls;
  const cache = store.readJson(cacheFile(), {});
  const servers = new Map();
  const announcements = [];
  const errors = [];
  let offline = false;
  for (const url of sources) {
    let data;
    try {
      data = await readOne(url);
      cache[url] = data;
    } catch (e) {
      errors.push(`${url}: ${e.message}`);
      data = cache[url];
      offline = true;
    }
    if (!data) continue;
    const title = data.title || 'Servers';
    if (data.announcement) announcements.push({ feed: title, text: data.announcement });
    for (const raw of data.servers || []) {
      if (raw.hidden) continue;
      const s = normalize(raw, title);
      if (s.id && !servers.has(s.id)) servers.set(s.id, s);
    }
  }
  try { store.writeJsonAtomic(cacheFile(), cache); } catch { }
  // Servers without a logo in the feed fall back to the icon from their last status ping.
  for (const s of servers.values()) {
    if (s.icon || !s.address) continue;
    const hit = statusCache.get(s.address);
    if (hit && hit.data && hit.data.favicon) s.icon = hit.data.favicon;
  }
  last = { servers: [...servers.values()], announcements, errors, offline, usingBundled, fetchedAt: Date.now() };
  return last;
}

async function find(id, opts) {
  const f = await load(opts);
  return f.servers.find(s => s.id === id) || null;
}

async function status(address) {
  // Screenshot/demo tooling only: a fixed status for every server.
  if (process.env.CAMPFIRE_DEMO_STATUS) { try { return JSON.parse(process.env.CAMPFIRE_DEMO_STATUS); } catch { } }
  const hit = statusCache.get(address);
  if (hit && Date.now() - hit.at < 15000) return hit.data;
  let data;
  try { data = await ping(address); } catch (e) { data = { online: false, error: e.message }; }
  statusCache.set(address, { at: Date.now(), data });
  return data;
}

module.exports = { load, find, status, feedUrls };

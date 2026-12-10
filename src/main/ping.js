// Minecraft Server List Ping (status only), with SRV record lookup.
const net = require('net');
const dns = require('dns').promises;

function varint(n) {
  const out = [];
  n >>>= 0;
  do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n);
  return Buffer.from(out);
}

function packet(id, ...parts) {
  const body = Buffer.concat([varint(id), ...parts]);
  return Buffer.concat([varint(body.length), body]);
}

function mcString(s) {
  const d = Buffer.from(s, 'utf8');
  return Buffer.concat([varint(d.length), d]);
}

function readVarint(buf, offset) {
  let result = 0, shift = 0, pos = offset;
  for (;;) {
    if (pos >= buf.length) return null;
    const b = buf[pos++];
    result |= (b & 0x7f) << shift;
    if (!(b & 0x80)) return { value: result >>> 0, size: pos - offset };
    shift += 7;
    if (shift > 35) throw new Error('VarInt too big');
  }
}

async function resolve(address) {
  let [host, port] = address.split(':');
  if (port) return { host, port: Number(port) };
  try {
    const srv = await dns.resolveSrv(`_minecraft._tcp.${host}`);
    if (srv.length) return { host: srv[0].name, port: srv[0].port, original: host };
  } catch { }
  return { host, port: 25565 };
}

function flatten(desc) {
  if (!desc) return '';
  if (typeof desc === 'string') return desc;
  let s = desc.text || '';
  if (Array.isArray(desc.extra)) s += desc.extra.map(flatten).join('');
  return s;
}

async function ping(address, timeout = 4000) {
  const { host, port, original } = await resolve(address);
  return new Promise((resolveP, reject) => {
    const started = Date.now();
    const sock = net.connect({ host, port });
    let buf = Buffer.alloc(0);
    const done = (err, val) => { clearTimeout(timer); sock.destroy(); err ? reject(err) : resolveP(val); };
    const timer = setTimeout(() => done(new Error('Timed out')), timeout);
    sock.on('error', e => done(e));
    sock.on('connect', () => {
      const portBuf = Buffer.alloc(2); portBuf.writeUInt16BE(port);
      sock.write(packet(0x00, varint(767), mcString(original || host), portBuf, varint(1)));
      sock.write(packet(0x00));
    });
    sock.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      const len = readVarint(buf, 0);
      if (!len || buf.length < len.size + len.value) return;
      let o = len.size;
      const id = readVarint(buf, o); o += id.size;
      const slen = readVarint(buf, o); o += slen.size;
      try {
        const json = JSON.parse(buf.toString('utf8', o, o + slen.value));
        done(null, {
          online: true,
          latency: Date.now() - started,
          players: json.players ? { online: json.players.online, max: json.players.max, sample: (json.players.sample || []).map(p => ({ name: p.name, id: p.id })) } : null,
          version: json.version ? json.version.name : null,
          motd: flatten(json.description).replace(/§./g, ''),
          favicon: json.favicon || null,
        });
      } catch (e) { done(e); }
    });
  });
}

module.exports = { ping };

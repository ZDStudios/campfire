// Minimal uncompressed NBT reader/writer, enough to merge entries into servers.dat
// without losing anything the player added themselves.
const fs = require('fs');

const T = { END: 0, BYTE: 1, SHORT: 2, INT: 3, LONG: 4, FLOAT: 5, DOUBLE: 6, BYTE_ARRAY: 7, STRING: 8, LIST: 9, COMPOUND: 10, INT_ARRAY: 11, LONG_ARRAY: 12 };

// Values are wrapped as { type, value } so they round-trip exactly.
function read(buf) {
  let o = 0;
  const str = () => { const n = buf.readUInt16BE(o); o += 2; const s = buf.toString('utf8', o, o + n); o += n; return s; };
  function payload(type) {
    switch (type) {
      case T.BYTE: { const v = buf.readInt8(o); o += 1; return v; }
      case T.SHORT: { const v = buf.readInt16BE(o); o += 2; return v; }
      case T.INT: { const v = buf.readInt32BE(o); o += 4; return v; }
      case T.LONG: { const v = buf.readBigInt64BE(o); o += 8; return v; }
      case T.FLOAT: { const v = buf.readFloatBE(o); o += 4; return v; }
      case T.DOUBLE: { const v = buf.readDoubleBE(o); o += 8; return v; }
      case T.BYTE_ARRAY: { const n = buf.readInt32BE(o); o += 4; const v = buf.subarray(o, o + n); o += n; return Buffer.from(v); }
      case T.STRING: return str();
      case T.LIST: {
        const et = buf.readInt8(o); o += 1; const n = buf.readInt32BE(o); o += 4;
        const items = []; for (let i = 0; i < n; i++) items.push(payload(et));
        return { elementType: et, items };
      }
      case T.COMPOUND: {
        const out = {};
        for (;;) {
          const t = buf.readInt8(o); o += 1;
          if (t === T.END) break;
          const name = str();
          out[name] = { type: t, value: payload(t) };
        }
        return out;
      }
      case T.INT_ARRAY: { const n = buf.readInt32BE(o); o += 4; const a = []; for (let i = 0; i < n; i++) { a.push(buf.readInt32BE(o)); o += 4; } return a; }
      case T.LONG_ARRAY: { const n = buf.readInt32BE(o); o += 4; const a = []; for (let i = 0; i < n; i++) { a.push(buf.readBigInt64BE(o)); o += 8; } return a; }
      default: throw new Error('Bad NBT tag ' + type);
    }
  }
  const rootType = buf.readInt8(o); o += 1;
  if (rootType !== T.COMPOUND) throw new Error('NBT root is not a compound');
  str();
  return payload(T.COMPOUND);
}

function write(root) {
  const parts = [];
  const u8 = (v) => { const b = Buffer.alloc(1); b.writeInt8(v); parts.push(b); };
  const str = (s) => { const d = Buffer.from(s, 'utf8'); const b = Buffer.alloc(2); b.writeUInt16BE(d.length); parts.push(b, d); };
  function payload(type, v) {
    let b;
    switch (type) {
      case T.BYTE: u8(v); break;
      case T.SHORT: b = Buffer.alloc(2); b.writeInt16BE(v); parts.push(b); break;
      case T.INT: b = Buffer.alloc(4); b.writeInt32BE(v); parts.push(b); break;
      case T.LONG: b = Buffer.alloc(8); b.writeBigInt64BE(BigInt(v)); parts.push(b); break;
      case T.FLOAT: b = Buffer.alloc(4); b.writeFloatBE(v); parts.push(b); break;
      case T.DOUBLE: b = Buffer.alloc(8); b.writeDoubleBE(v); parts.push(b); break;
      case T.BYTE_ARRAY: b = Buffer.alloc(4); b.writeInt32BE(v.length); parts.push(b, Buffer.from(v)); break;
      case T.STRING: str(v); break;
      case T.LIST: u8(v.items.length ? v.elementType : T.END); b = Buffer.alloc(4); b.writeInt32BE(v.items.length); parts.push(b); v.items.forEach(i => payload(v.elementType, i)); break;
      case T.COMPOUND: for (const [k, e] of Object.entries(v)) { u8(e.type); str(k); payload(e.type, e.value); } u8(T.END); break;
      case T.INT_ARRAY: b = Buffer.alloc(4 + v.length * 4); b.writeInt32BE(v.length); v.forEach((x, i) => b.writeInt32BE(x, 4 + i * 4)); parts.push(b); break;
      case T.LONG_ARRAY: b = Buffer.alloc(4 + v.length * 8); b.writeInt32BE(v.length); v.forEach((x, i) => b.writeBigInt64BE(BigInt(x), 4 + i * 8)); parts.push(b); break;
    }
  }
  u8(T.COMPOUND); str('');
  payload(T.COMPOUND, root);
  return Buffer.concat(parts);
}

/**
 * Put `entry` ({ name, ip, icon? }) at the top of servers.dat, replacing any
 * entry with the same ip, and keep every other server the player has.
 */
function upsertServer(file, entry) {
  let root = {};
  try { root = read(fs.readFileSync(file)); } catch { }
  const list = (root.servers && root.servers.value) || { elementType: T.COMPOUND, items: [] };
  const sameIp = (s) => s.ip && String(s.ip.value).toLowerCase() === entry.ip.toLowerCase();
  const existing = list.items.find(sameIp);
  const items = list.items.filter(s => !sameIp(s));
  const comp = existing ? { ...existing } : {};
  comp.name = { type: T.STRING, value: entry.name };
  comp.ip = { type: T.STRING, value: entry.ip };
  if (entry.icon) comp.icon = { type: T.STRING, value: entry.icon.replace(/^data:image\/png;base64,/, '') };
  if (!comp.acceptTextures) comp.acceptTextures = { type: T.BYTE, value: 1 };
  root.servers = { type: T.LIST, value: { elementType: T.COMPOUND, items: [comp, ...items] } };
  fs.writeFileSync(file, write(root));
}

module.exports = { read, write, upsertServer, T };

/* AN OLD EXCEL FILE (.xls), READ WITHOUT A LIBRARY.
   ─────────────────────────────────────────────────────────────────────────
   Salik and the traffic department both give their lists as .xls: the format
   of Excel 97 to 2003, which is not a zip of XML but a small file system (OLE2)
   holding one stream of numbered records (BIFF8). The product read .xlsx and
   CSV, so every one of the 35 files operations downloads in a month had to be
   opened and saved again before it could be used (measured 2026-12-29).

   This gives the same answer src/salary/xlsx.js gives for an .xlsx: sheets by
   name, each a list of rows of cells — text, number, Date, or null. It reads
   what is stored and runs nothing: no formula is worked out (the value the file
   holds for it is taken), no macro is looked at.

   THE FILE COMES FROM OUTSIDE, so nothing in it is believed: a chain of blocks
   that turns back on itself, a length past the end of the file, a row or a
   column Excel cannot have — each ends in an error with words, never in a loop
   and never in memory running out. A file with a password says so. */
import { codeKind, formatKind, serialTime, serialToDate } from './xlsx.js';

const MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
export const isXls = (buf) => Buffer.isBuffer(buf) && buf.length >= 8 && buf.subarray(0, 4).equals(MAGIC.subarray(0, 4));
const FREE = 0xfffffffa; // this and above: no block (free, end of chain, the tables' own)
const bad = (why) => new Error(why);

/* ── the small file system ─────────────────────────────────────────────── */
function streamOf(buf, names) {
  if (buf.length < 512 || !buf.subarray(0, 8).equals(MAGIC)) throw bad('it is not an old Excel file');
  const size = 1 << buf.readUInt16LE(30); const small = 1 << buf.readUInt16LE(32);
  if (![512, 4096].includes(size) || small !== 64) throw bad('its blocks have a size Excel does not use');
  const block = (n) => { const a = (n + 1) * size; if (n >= FREE || a >= buf.length) throw bad('it is cut off: a block is missing'); return buf.subarray(a, Math.min(a + size, buf.length)); };
  const most = Math.ceil(buf.length / size);
  const fatBlocks = []; for (let i = 0; i < 109; i += 1) { const n = buf.readUInt32LE(76 + i * 4); if (n < FREE) fatBlocks.push(n); }
  for (let n = buf.readUInt32LE(68), seen = 0; n < FREE; seen += 1) {
    if (seen > most) throw bad('its list of blocks goes round in a circle');
    const b = block(n); for (let i = 0; i + 8 <= b.length; i += 4) { const x = b.readUInt32LE(i); if (x < FREE) fatBlocks.push(x); }
    n = b.readUInt32LE(size - 4);
  }
  if (fatBlocks.length > most) throw bad('its list of blocks is longer than the file');
  const table = (list) => { const out = []; for (const b of list) for (let i = 0; i + 4 <= b.length; i += 4) out.push(b.readUInt32LE(i)); return out; };
  const fat = table(fatBlocks.map(block));
  const chain = (start, next, get, limit) => {
    const out = []; for (let n = start; n < FREE; n = next[n] ?? 0xffffffff) { if (out.length > limit) throw bad('its blocks go round in a circle'); out.push(get(n)); } return out;
  };
  const read = (start) => Buffer.concat(chain(start, fat, block, most));
  const dir = read(buf.readUInt32LE(48)); const entries = [];
  for (let i = 0; i + 128 <= dir.length; i += 128) {
    const len = dir.readUInt16LE(i + 64); if (!len || len > 64) continue;
    entries.push({ name: dir.toString('utf16le', i, i + len - 2), type: dir[i + 66], start: dir.readUInt32LE(i + 116), size: dir.readUInt32LE(i + 120) });
  }
  const e = names.map((n) => entries.find((x) => x.type === 2 && x.name.toLowerCase() === n.toLowerCase())).find(Boolean);
  if (!e) throw bad('there is no workbook in it');
  if (e.size > buf.length) throw bad('it says it is longer than it is');
  if (e.size >= buf.readUInt32LE(56)) return read(e.start).subarray(0, e.size);
  const root = entries.find((x) => x.type === 5); if (!root) throw bad('there is no workbook in it');
  const mini = read(root.start); const miniFat = table(chain(buf.readUInt32LE(60), fat, block, most));
  return Buffer.concat(chain(e.start, miniFat, (n) => mini.subarray(n * small, (n + 1) * small), Math.ceil(mini.length / small))).subarray(0, e.size);
}

/* ── text ──────────────────────────────────────────────────────────────── */
/* Characters are one byte each (the first 256) or two. */
const chars = (b, at, n, wide) => (wide ? b.toString('utf16le', at, at + n * 2) : b.toString('latin1', at, at + n));
/** A text inside one record: its length (two bytes), a flag, its characters. */
function textIn(b, at) {
  if (at + 3 > b.length) return '';
  const n = b.readUInt16LE(at); const f = b[at + 2]; let p = at + 3; if (f & 8) p += 2; if (f & 4) p += 4;
  return chars(b, p, n, f & 1);
}
/* THE TABLE OF TEXTS runs over many records, because one holds 8,224 bytes. A
   text can be cut anywhere, and the piece that goes on starts with a flag of its
   own saying how wide its characters are — they can change half way. */
function sharedTexts(parts) {
  const out = []; let k = 0; let p = 8;
  const more = () => { while (k < parts.length && p >= parts[k].length) { p -= parts[k].length; k += 1; } return k < parts.length; };
  const skip = (n) => { p += n; more(); };
  const byte = () => { if (!more()) return null; const v = parts[k][p]; p += 1; return v; };
  while (more()) {
    const lo = byte(); const hi = byte(); const f = byte(); if (f == null) break;
    let left = lo | (hi << 8); let runs = 0; let extra = 0;
    if (f & 8) runs = byte() | (byte() << 8);
    if (f & 4) extra = (byte() | (byte() << 8) | (byte() << 16)) + byte() * 0x1000000;
    let wide = f & 1; let s = '';
    while (left > 0) {
      if (k >= parts.length) break;
      if (p >= parts[k].length) { k += 1; p = 0; if (k >= parts.length) break; wide = parts[k][0] & 1; p = 1; }
      const n = Math.min(left, Math.floor((parts[k].length - p) / (wide ? 2 : 1))); if (!n) { p = parts[k].length; continue; }
      s += chars(parts[k], p, n, wide); p += n * (wide ? 2 : 1); left -= n;
    }
    out.push(s); skip(runs * 4 + extra);
  }
  return out;
}
/* A number packed into four bytes: whole or the top of a double, and maybe a
   hundredth of what is written. */
function packed(b, at) {
  const v = b.readInt32LE(at); let n;
  if (v & 2) n = v >> 2; else { const d = Buffer.alloc(8); d.writeInt32LE(v & ~3, 4); n = d.readDoubleLE(0); }
  return v & 1 ? n / 100 : n;
}

/* ── the records ───────────────────────────────────────────────────────── */
function* records(b, from = 0) {
  for (let p = from; p + 4 <= b.length;) {
    const id = b.readUInt16LE(p); const n = b.readUInt16LE(p + 2); if (p + 4 + n > b.length) throw bad('it is cut off in the middle');
    yield { id, data: b.subarray(p + 4, p + 4 + n) }; p += 4 + n;
  }
}

function sheetRows(b, from, { texts, kindOf, base }) {
  const rows = []; let depth = 0; let waiting = null; let last = null;
  const put = (d, v) => {
    const r = d.readUInt16LE(0); const c = d.readUInt16LE(2); if (c > 255) throw bad('a cell is in a column Excel does not have');
    while (rows.length <= r) rows.push([]);
    const row = rows[r]; while (row.length < c) row.push(null); row[c] = v;
  };
  const number = (n, xf) => { const k = kindOf(xf); return k === 'date' ? serialToDate(n + base) ?? n : k === 'time' ? serialTime(n) : n; };
  for (const { id, data: d } of records(b, from)) {
    if (id === 0x0809) { depth += 1; continue; }
    if (id === 0x000a) { depth -= 1; if (depth <= 0) break; continue; }
    if (depth !== 1) continue; // a chart drawn on the sheet
    if (id === 0x0207) { if (waiting) { put(waiting, textIn(d, 0)); waiting = null; } continue; }
    if (d.length < 6 || ![0xfd, 0x204, 0xd6, 0x203, 0x27e, 0xbd, 0x06, 0x205].includes(id)) continue;
    const xf = d.readUInt16LE(4); last = id;
    if (id === 0xfd) put(d, texts[d.readUInt32LE(6)] ?? null);
    else if (id === 0x204 || id === 0xd6) put(d, textIn(d, 6));
    else if (id === 0x203) put(d, number(d.readDoubleLE(6), xf));
    else if (id === 0x27e) put(d, number(packed(d, 6), xf));
    else if (id === 0xbd) {
      const c0 = d.readUInt16LE(2); const at = Buffer.from(d.subarray(0, 4));
      for (let i = 0; 4 + (i + 1) * 6 + 2 <= d.length; i += 1) { at.writeUInt16LE(c0 + i, 2); put(at, number(packed(d, 4 + i * 6 + 2), d.readUInt16LE(4 + i * 6))); }
    } else if (id === 0x06) {
      /* A formula: the value the file holds for it. */
      if (d.readUInt16LE(12) !== 0xffff) put(d, number(d.readDoubleLE(6), xf));
      else if (d[6] === 0) { waiting = d; put(d, null); } else put(d, d[6] === 1 ? d[8] === 1 : null);
    } else if (id === 0x205) put(d, d[7] ? null : d[6] === 1);
  }
  return last == null ? [] : rows;
}

/** { sheets: [{ name, state, rows }], sheetNames }, as readWorkbook gives. */
export function readXls(buf) {
  const b = streamOf(buf, ['Workbook', 'Book']); const parts = []; const list = []; const formats = new Map(); const xfs = []; let base = 0; let inTexts = false; let first = true;
  for (const { id, data: d } of records(b)) {
    if (first) { if (id !== 0x0809 || d.readUInt16LE(0) !== 0x0600) throw bad('it is from before Excel 97'); first = false; }
    if (id === 0x3c && inTexts) { parts.push(d); continue; } inTexts = false;
    if (id === 0x2f) throw bad('it has a password');
    if (id === 0x0a) break;
    if (id === 0x85 && d.length > 7) list.push({ at: d.readUInt32LE(0), state: ['visible', 'hidden', 'veryHidden'][d[4] & 3] || 'hidden', sheet: d[5] === 0, name: chars(d, 8, d[6], d[7] & 1) });
    else if (id === 0xfc) { parts.push(d); inTexts = true; } else if (id === 0x22) base = d.readUInt16LE(0) ? 1462 : 0;
    else if (id === 0x041e) formats.set(d.readUInt16LE(0), codeKind(textIn(d, 2)));
    else if (id === 0xe0) xfs.push(d.readUInt16LE(2));
  }
  const ctx = { texts: parts.length ? sharedTexts(parts) : [], kindOf: (xf) => (xfs[xf] == null ? false : formatKind(xfs[xf], formats)), base };
  const sheets = list.filter((s) => s.sheet).map((s) => ({ name: s.name, state: s.state, get rows() { const value = sheetRows(b, s.at, ctx); Object.defineProperty(this, 'rows', { value }); return value; } }));
  return { sheets, sheetNames: sheets.map((s) => s.name) };
}

/* A SMALL WRITER OF OLD EXCEL FILES (.xls), FOR TESTS ONLY.
   The real Salik and fine files hold plates and names and never enter this
   repository, so every file a test reads is made here, from made-up lines, in
   the same shape: OLE2 around BIFF8, its texts in one shared table that runs
   over a record's end in the middle of a text, as Excel's do. */
import { deflateRawSync } from 'node:zlib';

const u16 = (...n) => { const b = Buffer.alloc(n.length * 2); n.forEach((x, i) => b.writeUInt16LE(x & 0xffff, i * 2)); return b; };
const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4)); return b; };
const rec = (id, data) => Buffer.concat([u16(id, data.length), data]);
const wide = (s) => [...s].some((c) => c.charCodeAt(0) > 255);
const chars = (s) => (wide(s) ? Buffer.from(s, 'utf16le') : Buffer.from(s, 'latin1'));

function sst(texts) {
  const MAX = 8224; const out = []; let cur = u32(texts.length, texts.length);
  const close = () => { out.push(cur); cur = Buffer.alloc(0); };
  for (const s of texts) {
    const flag = wide(s) ? 1 : 0; let data = chars(s); if (cur.length + 3 > MAX) close(); cur = Buffer.concat([cur, u16(s.length), Buffer.from([flag])]);
    while (data.length) { let room = MAX - cur.length; if (flag) room -= room % 2; if (room <= 0) { close(); cur = Buffer.from([flag]); continue; } cur = Buffer.concat([cur, data.subarray(0, room)]); data = data.subarray(room); }
  }
  close(); return Buffer.concat(out.map((d, i) => rec(i ? 0x3c : 0xfc, d)));
}

/** [{ name, rows: [[text | number | null]] }] → the bytes of an .xls. */
export function xls(sheets) {
  const texts = []; const at = new Map(); const id = (s) => { if (!at.has(s)) { at.set(s, texts.length); texts.push(s); } return at.get(s); };
  const bof = (kind) => rec(0x809, Buffer.concat([u16(0x600, kind, 0x0dbb, 0x07cc), u32(0, 0x600)])); const eof = rec(0x0a, Buffer.alloc(0));
  const bodies = sheets.map((sh) => { const l = [bof(0x10)];
    sh.rows.forEach((r, i) => r.forEach((v, c) => { if (v == null || v === '') return;
      if (typeof v === 'number') { if (Number.isInteger(v) && Math.abs(v) < 5e8) l.push(rec(0x27e, Buffer.concat([u16(i, c, 0), u32((v << 2) | 2)]))); else { const d = Buffer.alloc(8); d.writeDoubleLE(v); l.push(rec(0x203, Buffer.concat([u16(i, c, 0), d]))); } } else l.push(rec(0xfd, Buffer.concat([u16(i, c, 0), u32(id(String(v)))]))); }));
    l.push(eof); return Buffer.concat(l); });
  const names = (pos) => Buffer.concat(sheets.map((s, i) => rec(0x85, Buffer.concat([u32(pos[i]), Buffer.from([0, 0, s.name.length, 0]), Buffer.from(s.name, 'latin1')]))));
  const table = sst(texts); const head = bof(5); let from = head.length + names(sheets.map(() => 0)).length + table.length + eof.length; const pos = bodies.map((b) => { const p = from; from += b.length; return p; });
  let book = Buffer.concat([head, names(pos), table, eof, ...bodies]); const size = Math.max(4096, book.length); book = Buffer.concat([book, Buffer.alloc(Math.ceil(size / 512) * 512 - book.length)]);
  /* The wrapper: one sector of directory, the book, the table of sectors. */
  const n = book.length / 512; let f = 1; while (f * 128 < 1 + n + f) f += 1; const fat = Buffer.alloc(f * 512, 0xff); fat.writeInt32LE(-2, 0);
  for (let i = 1; i <= n; i += 1) fat.writeInt32LE(i === n ? -2 : i + 1, i * 4); for (let i = 0; i < f; i += 1) fat.writeInt32LE(-3, (1 + n + i) * 4);
  const entry = (name, type, child, start, len) => { const b = Buffer.alloc(128); b.write(name, 0, 'utf16le'); b.writeUInt16LE(name ? name.length * 2 + 2 : 0, 64); b[66] = type; b[67] = 1; b.writeInt32LE(-1, 68); b.writeInt32LE(-1, 72); b.writeInt32LE(child, 76); b.writeInt32LE(start, 116); b.writeUInt32LE(len, 120); return b; };
  const dir = Buffer.concat([entry('Root Entry', 5, 1, -2, 0), entry('Workbook', 2, -1, 1, size), entry('', 0, -1, 0, 0), entry('', 0, -1, 0, 0)]);
  const h = Buffer.alloc(512); Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(h); h.writeUInt16LE(0x3e, 24); h.writeUInt16LE(3, 26); h.writeUInt16LE(0xfffe, 28); h.writeUInt16LE(9, 30); h.writeUInt16LE(6, 32); h.writeUInt32LE(f, 44); h.writeInt32LE(0, 48); h.writeUInt32LE(4096, 56); h.writeInt32LE(-2, 60); h.writeInt32LE(-2, 68);
  for (let i = 0; i < 109; i += 1) h.writeInt32LE(i < f ? 1 + n + i : -1, 76 + i * 4);
  return Buffer.concat([h, dir, book, fat]);
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const said = (d) => `${d.slice(8)} ${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`; const dash = (d) => d.split('-').reverse().join('-');
const clock = (t, sec) => { const [h, m, s = '00'] = t.split(':'); const n = Number(h); return `${String(n % 12 || 12).padStart(2, '0')}:${m}${sec ? `:${s}` : ''} ${n < 12 ? 'AM' : 'PM'}`; };
const row = (cells) => { const r = Array(23).fill(null); for (const [i, v] of Object.entries(cells)) r[i] = v; return r; };

/** Salik's Trips Report. lines: [{ txn, day, time, plate: ['T', '10001'], amount, gate, posted, tag }] */
export function salikXls({ account, from, to, lines, count = lines.length, total = null, type = 'Charged trips', last = true }) {
  const sum = total ?? Math.round(lines.reduce((a, l) => a + l.amount, 0) * 100) / 100;
  const rows = Array.from({ length: 14 }, () => row({})); rows[2] = row({ 2: 'Trips Report' }); rows[5] = row({ 2: `Account No: ${account}` }); rows[7] = row({ 2: `Trip(s) From ${dash(from)} To ${dash(to)}` }); rows[9] = row({ 2: `Trip(s) Type: ${type}` });
  rows.push(row({ 2: 'Transaction ID', 3: 'Trip Date', 5: 'Trip Time', 6: 'Transaction Post Date', 7: 'Toll Gate', 9: 'Direction', 10: 'Tag Number', 17: 'Category', 18: 'Code', 19: 'Number', 20: 'Amount', 21: 'VAT', 22: 'Total Amount (AED)\n(Incl. VAT)' }));
  for (const l of lines) rows.push(row({ 2: String(l.txn), 3: said(l.day), 5: clock(l.time, true), 6: said(l.posted || l.day), 7: l.gate || 'Made-up Gate', 9: 'North', 10: l.tag || 900001, 17: 'Private', 18: l.plate[0], 19: l.plate[1], 20: l.amount, 21: 0, 22: l.amount }));
  if (last) rows.push(row({ 9: 'TotalTrips:', 10: count, 19: 'Total Amount (AED):', 20: sum, 21: 0, 22: sum }));
  return xls([{ name: 'ViewTrips', rows }]);
}
/** The traffic department's list. lines: [{ number, day, time, plate, fee, status, source, what }] */
export function finesXls({ file_no, lines, printed = null }) {
  const pay = lines.filter((l) => /yes/i.test(l.status || 'YES')).reduce((a, l) => a + ([20, 70].includes(l.fee % 100) ? l.fee - 20 : l.fee), 0);
  return xls([{ name: 'Detect Traffic Violations', rows: [['Traffic File No', 'Total Tickets', 'Total Amount'], [String(file_no), lines.length, printed ?? pay],
    ['Plate Number', 'Plate Category', 'Plate Code', 'License Number', 'License From', 'Ticket Number', 'Ticket Date', 'Ticket Time', 'Fines source', 'Ticket Fee', 'Ticket Status', 'The terms of the offense'],
    ...lines.map((l) => [l.plate[1], 'Private', l.plate[0], '', '', String(l.number), l.day.split('-').reverse().join('/'), clock(l.time), l.source || 'Dubai Police', l.fee, l.status || 'YES', l.what || 'مخالفة / Exceeding the speed limit'])] }, { name: 'Sheet2', rows: [] }]);
}
/** A .zip of { name: bytes }, each with the time it was saved (Dubai's clock). */
export function zipOf(files) {
  const parts = []; const dir = []; let at = 0;
  for (const [name, x] of Object.entries(files)) {
    const [d, t] = (x.taken || '2026-01-02T03:04:06').split('T'); const [y, mo, da] = d.split('-').map(Number); const [h, mi, s] = t.split(':').map((v) => Number(v.slice(0, 2)));
    const time = u16((h << 11) | (mi << 5) | (s >> 1), ((y - 1980) << 9) | (mo << 5) | da); const nm = Buffer.from(name); const z = deflateRawSync(x.bytes); const sizes = u32(0, z.length, x.bytes.length);
    const loc = Buffer.concat([u32(0x04034b50), u16(20, 0, 8), time, sizes, u16(nm.length, 0), nm, z]);
    dir.push(Buffer.concat([u32(0x02014b50), u16(20, 20, 0, 8), time, sizes, u16(nm.length, 0, 0, 0, 0), u32(0, at), nm])); parts.push(loc); at += loc.length;
  }
  const d = Buffer.concat(dir); return Buffer.concat([...parts, d, u32(0x06054b50), u16(0, 0, dir.length, dir.length), u32(d.length, at), u16(0)]);
}

/* READING A SALIK STATEMENT, WITHOUT HAVING SEEN ONE.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 3. Salik's own report is read by its content, with
   nothing to confirm, since real ones were held (2026-12-29: src/known_files.js).
   THIS is for any other file, whose columns nobody has seen: it guesses nothing
   it cannot show: it
   reads the rows as they are written, proposes which column is which, and a
   person confirms the columns against the file's own first lines before
   anything is read as money. The proof that the reading is right is not in this
   code: it is that every line adds up, to the fils, to the total printed on the
   statement. A file that does not is refused (api/cost_routes.js).

   WHAT IT TAKES: a CSV, an .xlsx (src/salary/xlsx.js, the reader the payroll
   workbooks and the HR export already use) or an old .xls (src/salary/xls.js).
   A PDF is not read.

   WHAT COULD BE DIFFERENT ON A REAL ONE, and what happens then:
     · the header is not the first row           the row is proposed, and a
                                                 person can choose another
     · the date and the time are two columns     both can be chosen
     · 03/11/2026: March or November             worked out only when a number
                                                 over 12 settles it; otherwise
                                                 the person says which comes first
     · money is written below zero               all below zero is read as a cost;
                                                 a mixture is refused, unless the
                                                 lines that are not crossings are
                                                 left out by their type
     · top-ups and refunds sit among crossings   a "type" column can be chosen
                                                 with the one value that is a
                                                 crossing; every line left out is
                                                 counted and its amount shown
     · a total row at the bottom                 not a crossing: it is proposed
                                                 as the statement's own total
     · a line it cannot read                     the file is refused, naming the
                                                 row. No line is dropped quietly

   No driver is named or worked out here. That is Stage 5. */
import { createHash } from 'node:crypto';
import { parse as parseCsv } from 'csv-parse/sync';
import { readWorkbook } from './salary/xlsx.js';
import { isXls, readXls } from './salary/xls.js';

export const MAX_STATEMENT = 4 * 1024 * 1024;
const MAX_UNPACKED = 40 * 1024 * 1024;
export const MAX_LINES = 60000;
export const FIELDS = Object.freeze([
  { key: 'date', label: 'Date (or date and time)', need: true, like: /trip.*date|transaction.*date|date.*time|^date|post.*date/i },
  { key: 'time', label: 'Time, if it is a column of its own', need: false, like: /^(trip |transaction )?time$/i },
  { key: 'amount', label: 'Amount', need: true, like: /amount|charge|toll.*fee|^fee|value|aed/i },
  { key: 'gate', label: 'Toll gate', need: false, like: /gate|location|toll name/i },
  { key: 'plate', label: 'Plate', need: false, like: /plate|vehicle.*(no|number)|car.*no/i },
  { key: 'tag', label: 'Tag number', need: false, like: /tag/i },
  { key: 'type', label: 'Type of line, if top-ups are in the file too', need: false, like: /type|description|category/i },
]);

export const fingerprint = (buf) => createHash('sha256').update(buf).digest('hex');
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');
const cellText = (v) => (v == null ? '' : v instanceof Date ? stamp(v) : typeof v === 'object' ? String(v.error || '') : String(v).trim());
/* A workbook's date is the wall clock written in the cell, carried as UTC. */
const stamp = (d) => {
  const t = d.toISOString();
  return t.slice(11, 19) === '00:00:00' ? t.slice(0, 10) : `${t.slice(0, 10)} ${t.slice(11, 19)}`;
};

/** The file as rows of cells: { sheet, sheets, rows } or { refused }. */
export function readTable(buf, { sheet = null } = {}) {
  if (!Buffer.isBuffer(buf) || !buf.length) return { refused: 'The file arrived empty. Choose it again.' };
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return { refused: 'That is a PDF. Download the statement as a CSV or an Excel file.' };
  const old = isXls(buf);
  if (old || (buf[0] === 0x50 && buf[1] === 0x4b)) {
    let wb;
    /* The rows of an .xls are read when they are first asked for, so a damaged
       one was refused nowhere and the page got a server error. */
    try { wb = old ? readXls(buf) : readWorkbook(buf, { maxBytes: MAX_UNPACKED }); for (const s of wb.sheets) if (s.state === 'visible') void s.rows; } catch (e) { return { refused: `The Excel file could not be opened: ${String(e.message || e)}` }; }
    const seen = wb.sheets.filter((s) => s.state === 'visible' && s.rows.some((r) => r.some((c) => c != null)));
    if (!seen.length) return { refused: 'The Excel file has no sheet with anything in it.' };
    /* The tab with the most rows is the list of crossings, until a person
       says otherwise. */
    const pick = (sheet && seen.find((s) => s.name === sheet)) || [...seen].sort((a, b) => b.rows.length - a.rows.length)[0];
    return { sheet: pick.name, sheets: seen.map((s) => s.name), rows: pick.rows };
  }
  let text = buf.toString('utf8');
  if (text.includes('\uFFFD')) text = buf.toString('latin1');
  text = text.replace(/^\uFEFF/, '');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008]/.test(text.slice(0, 2000))) return { refused: 'That file is not a CSV or an Excel file.' };
  const head = text.split(/\r?\n/).slice(0, 20).join('\n');
  const delimiter = [',', ';', '\t'].map((d) => [d, head.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  try {
    const rows = parseCsv(text, { delimiter, relax_column_count: true, relax_quotes: true, skip_empty_lines: false, trim: true });
    return { sheet: null, sheets: [], rows: rows.map((r) => r.map((c) => (c === '' ? null : c))) };
  } catch (e) { return { refused: `The CSV could not be read: ${String(e.message || e).slice(0, 160)}` }; }
}

/** A money cell: 4.20, "AED 1,234.50", "(4.20)", "-4.20". Null when it is not. */
export function moneyOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? r2(v) : null;
  const s = cellText(v).replace(/^AED\s*|\s*AED$/i, '').replace(/,/g, '').trim();
  const m = /^(\()?(-)?(\d+(?:\.\d{1,4})?)(\))?$/.exec(s);
  if (!m || Boolean(m[1]) !== Boolean(m[4])) return null;
  return r2(Number(m[3]) * (m[1] || m[2] ? -1 : 1));
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const real = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null; };
/** { day, time } from a cell. `order` is 'dmy' or 'mdy' for 03/11/2026. */
export function whenOf(v, order) {
  if (v instanceof Date) { const t = v.toISOString(); return { day: t.slice(0, 10), time: t.slice(11, 19) }; }
  const s = cellText(v);
  if (!s) return null;
  const tm = /(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([ap]\.?m\.?)?/i.exec(s);
  let time = null;
  if (tm) {
    let h = Number(tm[1]);
    if (tm[4]) h = (h % 12) + (/^p/i.test(tm[4]) ? 12 : 0);
    if (h > 23 || Number(tm[2]) > 59 || Number(tm[3] || 0) > 59) return null;
    time = `${pad(h)}:${tm[2]}:${tm[3] || '00'}`;
  }
  const d = (tm ? s.slice(0, tm.index) + s.slice(tm.index + tm[0].length) : s).replace(/[T,]/g, ' ').trim();
  if (!d) return { day: null, time };
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(d);
  if (m) { const day = real(Number(m[1]), Number(m[2]), Number(m[3])); return day ? { day, time } : null; }
  m = /^(\d{1,2})[-/. ]([A-Za-z]{3,9})[-/. ](\d{2,4})$/.exec(d);
  if (m) {
    const k = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1; const y = Number(m[3]) + (m[3].length === 2 ? 2000 : 0);
    const day = k ? real(y, k, Number(m[1])) : null; return day ? { day, time } : null;
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(d);
  if (m) {
    const y = Number(m[3]) + (m[3].length === 2 ? 2000 : 0);
    const day = order === 'mdy' ? real(y, Number(m[1]), Number(m[2])) : real(y, Number(m[2]), Number(m[1]));
    return day ? { day, time } : null;
  }
  return null;
}

/* Which way round 03/11/2026 is, from the column itself: a first number over 12
   can only be a day, a second one over 12 can only be a day too. Null when
   nothing settles it, and then a person has to say. */
function orderOf(cells) {
  let dmy = 0; let mdy = 0; let slashed = 0;
  for (const c of cells) {
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(cellText(c));
    if (!m || c instanceof Date) continue;
    slashed += 1;
    if (Number(m[1]) > 12) dmy += 1;
    if (Number(m[2]) > 12) mdy += 1;
  }
  if (!slashed) return { order: 'dmy', sure: true };
  if (dmy && !mdy) return { order: 'dmy', sure: true };
  if (mdy && !dmy) return { order: 'mdy', sure: true };
  return { order: 'dmy', sure: false };
}

const isTotalRow = (row) => row.some((c) => typeof c === 'string' && /\btotal\b/i.test(c));

/** What the file looks like, and a first guess at its columns. A guess: the
    page shows it beside the file's own lines and a person confirms it. */
export function proposeMap(rows) {
  let header = -1; let best = 0;
  for (let i = 0; i < Math.min(rows.length, 40); i += 1) {
    const cells = rows[i].map(cellText);
    const hits = FIELDS.filter((f) => cells.some((c) => c && c.length < 40 && f.like.test(c))).length;
    if (hits > best) { best = hits; header = i; }
  }
  if (header < 0) header = 0;
  const heads = (rows[header] || []).map(cellText);
  const taken = new Set(); const columns = {};
  for (const f of FIELDS) {
    const i = heads.findIndex((h, k) => h && !taken.has(k) && f.like.test(h));
    if (i >= 0) { columns[f.key] = i; taken.add(i); } else columns[f.key] = null;
  }
  const body = rows.slice(header + 1);
  const o = columns.date == null ? { order: 'dmy', sure: true } : orderOf(body.map((r) => r[columns.date]));
  /* The statement's own total, if a row says so. */
  let total = null;
  for (const r of rows) {
    if (!isTotalRow(r)) continue;
    const nums = r.map(moneyOf).filter((x) => x != null && x !== 0);
    if (nums.length) total = Math.abs(nums[nums.length - 1]);
  }
  const types = columns.type == null ? [] : [...new Set(body.map((r) => cellText(r[columns.type])).filter(Boolean))].slice(0, 30);
  return { header, columns, order: o.order, order_sure: o.sure, type_value: null, types,
    heads: heads.map((h, i) => ({ i, label: h || `Column ${i + 1}` })), total,
    sample: rows.slice(header + 1, header + 7).map((r) => heads.map((_, i) => cellText(r[i]))) };
}

/** Every crossing the file holds, read by the confirmed columns.
    → { lines, read_total, left_out, from, to, bad, refused } */
export function readCrossings(rows, map) {
  const c = map.columns || {};
  const col = (k) => (Number.isInteger(c[k]) && c[k] >= 0 ? c[k] : null);
  if (col('date') == null || col('amount') == null) return { refused: 'Choose the date column and the amount column.' };
  const order = map.order === 'mdy' ? 'mdy' : 'dmy';
  const lines = []; const bad = []; const left = { count: 0, amount: 0 };
  const start = Number.isInteger(map.header) && map.header >= -1 ? map.header + 1 : 1;
  for (let i = start; i < rows.length; i += 1) {
    const r = rows[i];
    if (r.every((x) => cellText(x) === '')) continue;
    const amount = moneyOf(r[col('amount')]);
    const w = whenOf(r[col('date')], order);
    /* The total row is the statement's own sum, not a crossing. */
    if (isTotalRow(r) && !w?.day) continue;
    if (map.type_value && col('type') != null && cellText(r[col('type')]) !== map.type_value) {
      left.count += 1; left.amount = r2(left.amount + (amount || 0)); continue;
    }
    if (!w?.day || amount == null) { bad.push({ row: i + 1, why: !w?.day ? `"${cellText(r[col('date')]) || 'nothing'}" is not a date` : `"${cellText(r[col('amount')]) || 'nothing'}" is not an amount` }); continue; }
    let time = w.time;
    if (col('time') != null) {
      const t = whenOf(r[col('time')], order);
      if (t?.time) time = t.time;
    }
    lines.push({ row: i + 1, day: w.day, time: time || '00:00:00', gate: col('gate') == null ? null : cellText(r[col('gate')]) || null,
      plate: col('plate') == null ? null : cellText(r[col('plate')]) || null, tag: col('tag') == null ? null : cellText(r[col('tag')]) || null, amount });
    if (lines.length > MAX_LINES) return { refused: `The file holds more than ${MAX_LINES.toLocaleString('en-US')} lines. Load it in shorter periods.` };
  }
  if (bad.length) {
    return { refused: `${bad.length === 1 ? 'One line' : `${bad.length} lines`} could not be read, so the file was not used. Row ${bad[0].row}: ${bad[0].why}.${bad.length > 1 ? ` Then rows ${bad.slice(1, 6).map((b) => b.row).join(', ')}${bad.length > 6 ? ' and more' : ''}.` : ''} Check the columns.`, bad };
  }
  if (!lines.length) return { refused: 'No crossing was found under those columns.' };
  const minus = lines.filter((l) => l.amount < 0).length;
  if (minus && minus < lines.filter((l) => l.amount !== 0).length) {
    return { refused: `Some amounts are above zero and ${minus} are below it, so the file holds more than crossings. Choose the column that says what each line is, and the value that means a crossing.` };
  }
  if (minus) for (const l of lines) l.amount = Math.abs(l.amount);
  const days = lines.map((l) => l.day).sort();
  /* Two lines the same in every way are two crossings when the statement says
     so twice: each carries its number, so a second file repeats them exactly. */
  const seen = new Map();
  for (const l of lines) {
    const k = [l.day, l.time, l.gate, l.plate, l.tag, l.amount].join('|');
    seen.set(k, (seen.get(k) || 0) + 1); l.nth = seen.get(k);
  }
  return { lines, read_total: r2(lines.reduce((a, l) => a + l.amount, 0)), left_out: left, from: days[0], to: days[days.length - 1] };
}
/* The list of all cars (src/car_sheet.js) reads its cells the same way. */
export { cellText, orderOf };

/* A LIST OF FINES, AS THE POLICE OR THE RTA GIVE IT.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars (audit C12): fines came in by typing, one at a time,
   with ten boxes each, and the fines of a hundred cars come as one list.

   The traffic department's own list is read by its content, with nothing to
   confirm (src/known_files.js, since real ones were held on 2026-12-29). THIS is
   for any other list. So, as with a Salik statement
   (src/salik_statement.js, whose readers of a cell this uses), the columns are
   proposed by their headings and a person confirms them beside the file's own
   first lines. A row that cannot be read is named with its reason and the rest
   go on: a fine is a line by itself and there is no total to hold it to.

   THE PLATE. We write a Dubai plate as its letter and its number. A list may
   give the letter in a column of its own, or no letter at all. Without one the
   car is taken only when exactly one of ours has that number, and the row says
   so. */
import { cellText, moneyOf, orderOf, whenOf } from './salik_statement.js';
import { normPlate } from './config.js';

export const MAX_FINES = 1000;
export const FINE_FIELDS = Object.freeze([
  { key: 'number', label: 'Fine number', need: true, like: /(fine|ticket|violation|notice|offen[cs]e)\s*(no|num|number|id|ref)|^(ticket|reference)( no\.?| number)?$|^(no|number)\.?$/i },
  { key: 'pay_before', label: 'Pay before', need: false, like: /pay.*before|due|last day/i },
  { key: 'date', label: 'Date (or date and time)', need: true, like: /date|day/i },
  { key: 'time', label: 'Time, if it is a column of its own', need: false, like: /time/i },
  { key: 'plate_code', label: 'Plate letter, if it is a column of its own', need: false, like: /plate\s*(code|letter|color|colour)|^code$/i },
  { key: 'plate', label: 'Plate', need: true, like: /plate|vehicle.*(no|number)|car.*(no|number)/i },
  { key: 'amount', label: 'Amount (AED)', need: true, like: /amount|fee|value|total|aed|fine$/i },
  { key: 'reason', label: 'What it is for', need: true, like: /reason|description|violation|offen[cs]e|article|detail|type/i },
  { key: 'place', label: 'Where it happened', need: false, like: /location|place|street|road|area/i },
  { key: 'authority', label: 'Who gave it, if the list is from more than one', need: false, like: /authority|source|issued by|department|beneficiary/i },
]);

/** What the file looks like, and a first guess at its columns. */
export function proposeFines(rows) {
  let header = -1; let best = 0;
  for (let i = 0; i < Math.min(rows.length, 40); i += 1) {
    const cells = rows[i].map(cellText);
    const hits = FINE_FIELDS.filter((f) => cells.some((c) => c && c.length < 40 && f.like.test(c))).length;
    if (hits > best) { best = hits; header = i; }
  }
  if (header < 0) header = 0;
  const heads = (rows[header] || []).map(cellText); const taken = new Set(); const columns = {};
  for (const f of FINE_FIELDS) {
    const i = heads.findIndex((h, k) => h && !taken.has(k) && f.like.test(h));
    if (i >= 0) { columns[f.key] = i; taken.add(i); } else columns[f.key] = null;
  }
  const o = columns.date == null ? { order: 'dmy', sure: true } : orderOf(rows.slice(header + 1).map((r) => r[columns.date]));
  return { header, columns, order: o.order, order_sure: o.sure, heads: heads.map((h, i) => ({ i, label: h || `Column ${i + 1}` })),
    sample: rows.slice(header + 1, header + 7).map((r) => heads.map((_, i) => cellText(r[i]))) };
}

/** Every row as { row, number, plate, day, time, amount, reason, authority,
    pay_before, bad }. `bad` says in words what could not be read. */
export function readFineRows(rows, map) {
  const c = map.columns || {}; const col = (k) => (Number.isInteger(c[k]) && c[k] >= 0 ? c[k] : null);
  const lack = FINE_FIELDS.filter((f) => f.need && col(f.key) == null);
  if (lack.length) return { refused: `Choose the column for: ${lack.map((f) => f.label).join(', ')}.` };
  const order = map.order === 'mdy' ? 'mdy' : 'dmy'; const start = Number.isInteger(map.header) && map.header >= -1 ? map.header + 1 : 1; const out = [];
  for (let i = start; i < rows.length; i += 1) {
    const r = rows[i]; if (r.every((x) => cellText(x) === '')) continue;
    const of = (k) => (col(k) == null ? '' : cellText(r[col(k)]));
    const number = of('number'); const w = whenOf(r[col('date')], order);
    /* A last line with the sum of the list is no fine. */
    if (!w?.day && r.some((x) => typeof x === 'string' && /\btotal\b/i.test(x))) continue;
    const bad = []; if (!number || !/[A-Za-z0-9]/.test(number)) bad.push('it has no fine number');
    if (!w?.day) bad.push(`“${of('date') || 'nothing'}” is not a date`);
    let time = w?.time || null; if (col('time') != null) { const t = whenOf(r[col('time')], order); if (t?.time) time = t.time; }
    if (!time) bad.push('it has no time, and the driver is found by the minute');
    const code = of('plate_code').replace(/[^A-Za-z0-9]/g, ''); const typed = normPlate(of('plate').replace(/[^A-Za-z0-9 -]/g, ' ')); if (!typed) bad.push('it has no plate');
    const plate = typed && code && /^\d+$/.test(typed) && code.length <= 2 ? `${code.toUpperCase()}${typed}` : typed;
    const amount = moneyOf(r[col('amount')]); if (amount == null || amount <= 0) bad.push(`“${of('amount') || 'nothing'}” is not an amount`);
    let before = null; if (col('pay_before') != null && of('pay_before')) { before = whenOf(r[col('pay_before')], order)?.day || null; if (!before) bad.push(`“${of('pay_before')}” is not a day to pay before`); else if (w?.day && before < w.day) bad.push('the day to pay before is earlier than the fine itself'); }
    const why = [of('reason'), of('place')].filter(Boolean).join(', ').slice(0, 300); if (why.length < 3) bad.push('it does not say what the fine is for');
    out.push({ row: i + 1, number: number.slice(0, 60), plate, day: w?.day || null, time: time ? time.slice(0, 5) : null, amount, reason: why, authority: of('authority') || null, pay_before: before, bad });
    if (out.length > MAX_FINES) return { refused: `The file holds more than ${MAX_FINES.toLocaleString('en-US')} fines. Load it in shorter periods.` };
  }
  if (!out.length) return { refused: 'No fine was found under those columns.' };
  return { rows: out };
}

/** The car a list means: its plate as we write it, or the only one of ours with
    that number. → { car, note } | { why } */
export function carOfPlate(plate, cars) {
  const same = cars.find((c) => c.plate === plate); if (same) return { car: same, note: null };
  const digits = String(plate || '').replace(/\D/g, ''); const letters = String(plate || '').replace(/[^A-Z]/g, '');
  if (digits.length < 3) return { why: `${plate} is not on our car list` };
  const near = cars.filter((c) => c.plate.replace(/\D/g, '') === digits);
  if (!letters && near.length === 1) return { car: near[0], note: `the list gives no letter: ${near[0].plate} is our only car with that number` };
  return { why: !letters && near.length > 1 ? `the list gives no letter, and ${near.map((c) => c.plate).join(' and ')} have that number` : `${plate} is not on our car list` };
}

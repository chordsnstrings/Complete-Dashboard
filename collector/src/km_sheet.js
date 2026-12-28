/* THE KILOMETERS OF MANY CARS, FROM ONE SPREADSHEET.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars and upkeep. Once a month somebody walks the yard and
   writes what each dashboard shows. The template has our plates in it
   (GET /api/export/car-km.xlsx); a list of their own works too, because the
   columns are proposed by their headings and a person confirms them, as with a
   Salik statement (src/salik_statement.js, whose readers of a cell this uses). */
import { cellText, moneyOf, orderOf, whenOf } from './salik_statement.js';
import { normPlate } from './config.js';

export const KM_FIELDS = Object.freeze([
  { key: 'plate', label: 'Plate', need: true, like: /plate|vehicle.*(no|number)|car.*(no|number)/i },
  { key: 'km', label: 'Kilometers now', need: true, like: /(km|kilomet(er|re)s?|odometer|mileage|reading)(?!.*last)/i },
  { key: 'day', label: 'Day it was read', need: false, like: /day|date/i },
  { key: 'why', label: 'Note', need: false, like: /note|why|remark|comment/i },
]);

export function proposeKm(rows) {
  let header = 0; let best = -1;
  for (let i = 0; i < Math.min(rows.length, 20); i += 1) {
    const cells = rows[i].map(cellText); const hits = KM_FIELDS.filter((f) => cells.some((c) => c && c.length < 60 && f.like.test(c))).length;
    if (hits > best) { best = hits; header = i; }
  }
  const heads = (rows[header] || []).map(cellText); const taken = new Set(); const columns = {};
  /* The template's own words first: it also carries the last reading. */
  for (const f of KM_FIELDS) { const i = heads.findIndex((h, k) => !taken.has(k) && h.toLowerCase() === f.label.toLowerCase()); columns[f.key] = i >= 0 ? i : null; if (i >= 0) taken.add(i); }
  for (const f of KM_FIELDS) if (columns[f.key] == null) { const i = heads.findIndex((h, k) => h && !taken.has(k) && !/\blast\b/i.test(h) && f.like.test(h)); if (i >= 0) { columns[f.key] = i; taken.add(i); } }
  const body = rows.slice(header + 1); const o = columns.day == null ? { order: 'dmy', sure: true } : orderOf(body.map((r) => r[columns.day]));
  return { header, columns, order: o.order, order_sure: o.sure, heads: heads.map((h, i) => ({ i, label: h || `Column ${i + 1}` })),
    sample: body.filter((r) => r.some((c) => cellText(c))).slice(0, 5).map((r) => heads.map((_, i) => cellText(r[i]))) };
}

/** Rows as { row, plate, km, day, why, bad }. A car with no number in its box
    was not read that day: it is passed over and counted. */
export function readKmRows(rows, map) {
  const c = map.columns || {}; const col = (k) => (Number.isInteger(c[k]) && c[k] >= 0 ? c[k] : null);
  const lack = KM_FIELDS.filter((f) => f.need && col(f.key) == null); if (lack.length) return { refused: `Choose the column for: ${lack.map((f) => f.label).join(', ')}.` };
  const order = map.order === 'mdy' ? 'mdy' : 'dmy'; const out = []; let empty = 0;
  for (let i = (Number.isInteger(map.header) ? map.header : 0) + 1; i < rows.length; i += 1) {
    const r = rows[i]; if (!r || r.every((x) => cellText(x) === '')) continue;
    const of = (k) => (col(k) == null ? '' : cellText(r[col(k)])); const plate = normPlate(of('plate')); if (plate && !of('km')) { empty += 1; continue; }
    const bad = []; if (!plate) bad.push('it has no plate'); const km = moneyOf(r[col('km')]); if (km == null || km <= 0) bad.push(`“${of('km') || 'nothing'}” is not a number of kilometers`);
    let day = null; if (of('day')) { day = whenOf(r[col('day')], order)?.day || null; if (!day) bad.push(`“${of('day')}” is not a date`); }
    out.push({ row: i + 1, plate, km, day, why: of('why').slice(0, 200) || null, bad }); if (out.length > 2000) return { refused: 'The file holds more than 2,000 rows. Choose the right sheet.' };
  }
  if (!out.length) return { refused: empty ? 'No row has kilometers typed in it yet.' : 'There is no row under the headings.' };
  return { rows: out, empty };
}

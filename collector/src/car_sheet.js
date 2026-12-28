/* ONE SPREADSHEET OF ALL CARS, READ INTO ROWS A PERSON CONFIRMED.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7: "a spreadsheet of all cars is accepted once",
   with a template to download. The office holds how each car is owned, what it
   cost, its insurance and its registration in a spreadsheet nobody here has
   seen, so this file guesses nothing it cannot show: it proposes which column
   is which, a person confirms the columns against the file's own first rows,
   and every row that is not understood is refused BY NAME, with its number and
   its reason. The other rows go in. An empty cell says nothing: it changes
   nothing and is never read as nought. A plate we do not have yet is added by
   the same row when its VIN and the rest are on it (api/car_add.js), so twenty
   new cars are one file.

   Cells are read by the reader the Salik statement uses (src/salik_statement.js):
   the same CSV and .xlsx, the same amounts, the same dates, and the same
   question when 03/11/2026 can be read two ways. */
import { cellText, orderOf, moneyOf, whenOf } from './salik_statement.js';
import { normPlate } from './config.js';

const F = (key, label, kind, like, eg, note = '', more = {}) => ({ key, label, kind, like, eg, note, ...more });
/** The columns, in the order of the template. `kind` is how a cell is read. */
export const SHEET_FIELDS = Object.freeze([
  F('plate', 'Plate', 'plate', /^plate|^(car|vehicle)s?$|plate.*(no|number)|car.*(no|number)|vehicle.*(no|number)/i, 'A12345', 'Needed on every row.'),
  /* A car that is not on our list yet (api/car_add.js): with these seven filled
     in, the row adds it first. On a car we have they change nothing. */
  F('vin', 'VIN', 'text', /^vin\b|chassis|vehicle identification/i, 'MADEUPVN000000001', 'Only for a new car: 17 letters and digits, from the registration card.', { fresh: true }),
  F('make', 'Make', 'text', /^(make|brand|manufacturer)$/i, 'Toyota', 'Only for a new car.', { fresh: true }),
  F('model', 'Model', 'text', /^(model|car model)$/i, 'Camry', 'Only for a new car.', { fresh: true }),
  F('year', 'Model year', 'number', /^(model )?year$|year of (make|manufacture)/i, 2026, 'Only for a new car.', { fresh: true }),
  F('color', 'Color', 'text', /^colou?r$/i, 'White', 'Only for a new car.', { fresh: true }),
  F('fleet_id', 'Fleet', 'text', /^(fleet|our fleet)$/i, 'Ecosine', 'Only for a new car: which of our fleets it is in.', { fresh: true }),
  F('first_day', 'First day with us', 'day', /first day|in service|joined/i, '2026-12-01', 'Only for a new car: the day it became ours.', { fresh: true }),
  F('held_as', 'Ownership', 'held', /held|owner.*type|ownership|status/i, 'Owned', 'Owned, Financed, Leased or Investor.'),
  F('owner', 'Owner or company', 'text', /^owner$|owner.*name|registered.*(to|name)|owner or/i, 'The company', 'The investor, the bank or the leasing company, if it is not ours.'),
  F('from_day', 'Held since', 'day', /purchase.*date|bought|^since$|held since|date.*(purchase|acqui)|start.*date/i, '2025-03-01', 'The day we got the car.'),
  F('price', 'Price paid (AED)', 'money', /purchase.*(price|cost|amount)|^price|cost.*car|value/i, 120000, 'Only for a car that is owned or financed.'),
  F('life_years', 'Years we keep it', 'number', /year.*(keep|use|life)|life/i, '', 'Leave empty to use the company\u2019s rule.'),
  F('resale', 'What it will sell for (AED)', 'money', /resale|residual|sell for/i, '', 'Leave empty to use the company\u2019s rule.'),
  F('registration_to', 'Registration ends', 'day', /(registration|mulkiya|reg).*(end|exp|valid|to)/i, '2027-02-28', 'The last day on the registration card.'),
  F('registration_no', 'Registration card number', 'text', /(registration|mulkiya).*(no|number)/i, ''),
  F('insurance_to', 'Insurance ends', 'day', /insur.*(end|exp|valid.*to|to$)|policy.*(end|exp)/i, '2027-02-28', 'The last day the policy covers.'),
  F('insurance_from', 'Insurance starts', 'day', /insur.*(start|from|begin)|policy.*(start|from)/i, '2026-03-01', 'Needed when a premium is given: it is spread over the days it covers.'),
  F('insurer', 'Insurance company', 'text', /insurer|insur.*(company|name|provider)/i, 'Test Insurance'),
  F('policy_no', 'Policy number', 'text', /policy.*(no|number)/i, 'P-1001'),
  F('premium', 'Premium before VAT (AED)', 'money', /premium(?!.*vat)|premium.*before/i, 3000),
  F('premium_vat', 'VAT on the premium (AED)', 'zero', /^vat|premium.*vat|vat.*(premium|insur|policy)/i, 150, 'Type 0 if the bill shows none. It is never guessed.'),
  F('permit_to', 'RTA permit ends', 'day', /permit/i, ''),
  F('contract_with', 'Leased from or bank', 'text', /leas.*(from|company)|bank|financ.*(by|company)/i, '', 'For a lease or a loan.'),
  F('contract_no', 'Contract number', 'text', /contract.*(no|number)/i, ''),
  F('contract_total', 'Contract total (AED)', 'money', /contract.*(total|value|amount)|total.*contract/i, '', 'Every payment together, with VAT.'),
  F('contract_borrowed', 'Amount borrowed (AED)', 'money', /borrow|financed amount|principal/i, '', 'For a loan.'),
  F('contract_deposit', 'Paid at signing (AED)', 'money', /deposit|down.?pay|signing/i, ''),
  F('contract_monthly', 'Monthly payment (AED)', 'money', /month.*(pay|instal|rent)|instal/i, ''),
  F('contract_count', 'Number of monthly payments', 'number', /(number|no\.?|count).*(pay|instal|month)|term|tenor/i, ''),
  F('contract_first', 'First monthly payment', 'day', /first.*(pay|instal)/i, '', 'The date the first one is due.'),
]);
const HELD = [[/^own|company|paid/i, 'owned'], [/financ|loan|bank|mortgag/i, 'financed'], [/leas|rent/i, 'leased'], [/invest/i, 'investor']];

/** Which column is which: a guess, shown beside the file's own rows. */
export function proposeColumns(rows) {
  let header = 0; let best = -1;
  for (let i = 0; i < Math.min(rows.length, 20); i += 1) {
    const cells = rows[i].map(cellText);
    const hits = SHEET_FIELDS.filter((f) => cells.some((c) => c && c.length < 60 && (c.toLowerCase() === f.label.toLowerCase() || f.like.test(c)))).length;
    if (hits > best) { best = hits; header = i; }
  }
  const heads = (rows[header] || []).map(cellText); const taken = new Set(); const columns = {};
  /* The template's own words first: they are exact, and a pattern would take
     "Registration card number" for a plate number. */
  for (const f of SHEET_FIELDS) { const i = heads.findIndex((h, k) => !taken.has(k) && h.toLowerCase() === f.label.toLowerCase()); columns[f.key] = i >= 0 ? i : null; if (i >= 0) taken.add(i); }
  for (const f of SHEET_FIELDS) if (columns[f.key] == null) { const i = heads.findIndex((h, k) => h && !taken.has(k) && f.like.test(h)); if (i >= 0) { columns[f.key] = i; taken.add(i); } }
  const body = rows.slice(header + 1); const days = SHEET_FIELDS.filter((f) => f.kind === 'day' && columns[f.key] != null);
  const o = orderOf(body.flatMap((r) => days.map((f) => r[columns[f.key]])));
  return { header, columns, order: o.order, order_sure: o.sure, heads: heads.map((h, i) => ({ i, label: h || `Column ${i + 1}` })),
    sample: body.filter((r) => r.some((c) => cellText(c))).slice(0, 5).map((r) => heads.map((_, i) => cellText(r[i]))) };
}

/** The file's rows, read by the confirmed columns:
    { rows: [{ row, plate, …, bad: [why] }], refused }. */
export function readCarRows(rows, map) {
  const c = map.columns || {}; const col = (k) => (Number.isInteger(c[k]) && c[k] >= 0 ? c[k] : null);
  if (col('plate') == null) return { refused: 'Choose the column that holds the plate.' };
  const used = SHEET_FIELDS.filter((f) => col(f.key) != null);
  const twice = used.find((f, i) => used.findIndex((g) => col(g.key) === col(f.key)) !== i);
  if (twice) return { refused: `The column "${cellText((rows[map.header] || [])[col(twice.key)])}" is chosen twice. Choose each column once.` };
  if (used.length < 2) return { refused: 'Choose at least one more column beside the plate.' };
  const order = map.order === 'mdy' ? 'mdy' : 'dmy'; const out = [];
  for (let i = map.header + 1; i < rows.length; i += 1) {
    const r = rows[i];
    if (!r || r.every((x) => cellText(x) === '')) continue;
    const o = { row: i + 1, bad: [] };
    for (const f of used) {
      const cell = r[col(f.key)]; const s = cellText(cell);
      if (!s) { o[f.key] = null; continue; }
      if (f.kind === 'text') o[f.key] = s.slice(0, 200);
      else if (f.kind === 'plate') o[f.key] = normPlate(s);
      else if (f.kind === 'day') { const w = whenOf(cell, order); if (w?.day) o[f.key] = w.day; else o.bad.push(`"${s}" under ${f.label} is not a date`); }
      else if (f.kind === 'held') { const h = HELD.find(([re]) => re.test(s)); if (h) o[f.key] = h[1]; else o.bad.push(`"${s}" under ${f.label} is not Owned, Financed, Leased or Investor`); }
      else { const n = moneyOf(cell); if (n == null || n < 0 || (n === 0 && f.kind === 'money')) o.bad.push(`"${s}" under ${f.label} is not ${f.kind === 'number' ? 'a number' : 'an amount'}`); else o[f.key] = n; }
    }
    if (!o.plate) o.bad.push('there is no plate');
    out.push(o);
    if (out.length > 2000) return { refused: 'The file holds more than 2,000 rows. A list of our cars is far shorter: choose the right sheet.' };
  }
  if (!out.length) return { refused: 'There is no row under the headings.' };
  return { rows: out };
}

/* THE DRIVER SHEET, READ INTO ROWS A PERSON CONFIRMED.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. Before pay can be run from here, each
   driver needs a category, a joining date, a basic wage, a worker number, an
   account and the leave days left: six facts for about 315 people, typed one at
   a time and approved one at a time. HR already holds them in a spreadsheet, so
   one spreadsheet is what this reads. It works as the sheet of all cars does
   (src/car_sheet.js): it proposes which column is which, a person confirms the
   columns against the file's own rows, and a row it does not understand is
   refused by its number with the reason, while the others go on.

   Three things this file is careful about.
     · An empty cell says nothing. It changes nothing and is never a nought. A
       cell our own download filled with "on file, ends in 1234" says nothing
       either: a whole account number never leaves the app, so the download
       cannot hold one to send back.
     · Excel spoils numbers. A mobile typed as a number loses its first 0, which
       is put back; a worker number typed as a number can be rounded to fifteen
       digits, which cannot be seen afterwards, so one in the form 1.0E+13 is
       refused with what to do about it.
     · A number is never repeated. A reason is printed on a page, so it says what
       is wrong with an account and never the account (src/pay/iban.js).

   Pure: it reads cells and knows nothing of who is on our records. That is
   api/people_sheet.js. */
import { cellText, orderOf, moneyOf, whenOf } from './salik_statement.js';
import { uaeMobile } from './smsala.js';
import { tidyNumber, ibanProblem, routeProblem, workerProblem } from './pay/iban.js';

const F = (key, label, kind, like, eg, note = '') => ({ key, label, kind, like, eg, note });
/** The columns, in the order of the download. `kind` is how a cell is read. */
export const SHEET_FIELDS = Object.freeze([
  F('person_id', 'Driver number', 'person', /^(driver|person) ?(no\.?|number|id)$/i, 512, 'Leave it as it is. A row without one is looked for by its mobile, never by name alone. If neither the mobile nor the name is here, the row makes a new driver.'),
  F('name', 'Name', 'text', /name/i, 'Test Driver One', 'Needed on every row.'),
  F('phone', 'Mobile', 'phone', /mobile|phone/i, '0500000000', 'A UAE mobile. Texts and the driver\u2019s sign-in code go to this one first.'),
  F('fleet', 'Fleet', 'fleet', /fleet|company/i, 'Ecosine', 'Ecosine or Egari.'),
  F('category', 'Category', 'category', /categor|^plan$|driver type/i, 'Commissioned Driver', 'New Driver, Commissioned Driver, Fixed Salary Driver (the hotel plan) or Investor.'),
  F('joined', 'Joining date', 'day', /join|hire|date.*(start|employ)|contract.*date/i, '2024-03-01', 'The first day of the contract.'),
  F('basic_wage', 'Basic wage a month (AED)', 'money', /basic|wage|salary/i, 1500, 'From the contract. For a Fixed Salary Driver it is the salary pay is worked out from.'),
  F('worker_no', 'Worker number', 'worker', /worker|labou?r.*(card|no|number)|person code|mohre/i, '10000000000000', 'The 14 digits on the labor card. Set the column to Text, or Excel rounds it.'),
  F('iban', 'IBAN', 'iban', /iban|account/i, 'AE00 0000 0000 0000 0000 000', 'The account the pay goes to: AE and 21 digits. Its check digits are tested.'),
  F('route_code', 'Bank code', 'route', /(bank|rout).*(code|no|number)/i, '000000000', 'The 9 digits of the bank. Needed with an IBAN.'),
  F('leave_left', 'Leave days left', 'days', /leave.*(left|balance|remain)|(left|balance).*leave/i, 12.5, 'Days of annual leave left on the day chosen when the sheet is loaded. 0 is an answer.'),
  F('unpaid_before', 'Unpaid days before', 'days', /unpaid/i, 0, 'Days without pay before that day, since the joining date.'),
  F('starts_on', 'Starts on', 'day', /starts? on|effective|^since$/i, '', 'The day a changed category, wage or fleet starts. Empty: the joining date for what was not here yet, today for a change.'),
]);
/* The words the category page uses, and the ones a person writes for them. */
export const CATEGORY_WORDS = Object.freeze({ new: 'New Driver', commissioned: 'Commissioned Driver', fixed_salary: 'Fixed Salary Driver', investor: 'Investor' });
const CATEGORY = [[/invest/i, 'investor'], [/fixed|hotel|salar/i, 'fixed_salary'], [/commission/i, 'commissioned'], [/\bnew\b|trial/i, 'new']];
/* What our own download writes where it may not write the value. */
export const NOTHING_SAID = /^(on file|not shown|not open)\b/i;

/** Which column is which: a guess, shown beside the file's own rows. */
export function proposeColumns(rows) {
  let header = 0; let best = -1;
  for (let i = 0; i < Math.min(rows.length, 20); i += 1) {
    const cells = rows[i].map(cellText);
    const hits = SHEET_FIELDS.filter((f) => cells.some((c) => c && c.length < 60 && (c.toLowerCase() === f.label.toLowerCase() || f.like.test(c)))).length;
    if (hits > best) { best = hits; header = i; }
  }
  const heads = (rows[header] || []).map(cellText); const taken = new Set(); const columns = {};
  for (const f of SHEET_FIELDS) { const i = heads.findIndex((h, k) => !taken.has(k) && h.toLowerCase() === f.label.toLowerCase()); columns[f.key] = i >= 0 ? i : null; if (i >= 0) taken.add(i); }
  for (const f of SHEET_FIELDS) if (columns[f.key] == null) { const i = heads.findIndex((h, k) => h && !taken.has(k) && f.like.test(h)); if (i >= 0) { columns[f.key] = i; taken.add(i); } }
  const body = rows.slice(header + 1); const days = SHEET_FIELDS.filter((f) => f.kind === 'day' && columns[f.key] != null);
  const o = orderOf(body.flatMap((r) => days.map((f) => r[columns[f.key]])));
  /* The sample goes to a page: a column that holds accounts or worker numbers
     shows its last four, and so does any other cell long enough to be one. */
  const dark = new Set(SHEET_FIELDS.filter((f) => ['iban', 'worker'].includes(f.kind)).map((f) => columns[f.key]));
  const show = (v, i) => { const s = cellText(v); return (dark.has(i) && s && !NOTHING_SAID.test(s)) || /\d(?:[\s-]?\d){11,}/.test(s) ? `ends in ${tidyNumber(s).slice(-4)}` : s; };
  return { header, columns, order: o.order, order_sure: o.sure, heads: heads.map((h, i) => ({ i, label: h || `Column ${i + 1}` })),
    sample: body.filter((r) => r.some((c) => cellText(c))).slice(0, 5).map((r) => heads.map((_, i) => show(r[i], i))) };
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);
/* One cell, read: { v } or { bad }. */
const READ = {
  text: (c, s) => ({ v: s.replace(/\s+/g, ' ').slice(0, 120) }),
  person: (c, s) => (/^p?\d{1,12}$/i.test(s) ? { v: Number(s.replace(/^p/i, '')) } : { bad: 'the driver number is not a number of ours' }),
  phone: (c, s) => { const d = s.replace(/[\s\-.()]/g, ''); const v = uaeMobile(/^5\d{8}$/.test(d) ? `0${d}` : d); return v ? { v } : { bad: 'the mobile is not a UAE mobile number' }; },
  category: (c, s) => { if (/cancel|resign|terminat|^left/i.test(s)) return { bad: 'a driver who left is marked on Driver category, with the last working day' }; const k = CATEGORY.find(([re]) => re.test(s)); return k ? { v: k[1] } : { bad: `"${s.slice(0, 40)}" is not New Driver, Commissioned Driver, Fixed Salary Driver or Investor` }; },
  day: (c, s, f, order) => { const w = whenOf(c, order); return w?.day ? { v: w.day } : { bad: `"${s.slice(0, 40)}" under ${f.label} is not a date` }; },
  money: (c, s, f) => { const n = moneyOf(c); return n == null || n <= 0 ? { bad: `"${s.slice(0, 40)}" under ${f.label} is not an amount` } : n > 100000 ? { bad: 'the basic wage is more than AED 100,000 a month' } : { v: n }; },
  days: (c, s, f) => { const n = moneyOf(c); return n == null || n < 0 || n > 9999 ? { bad: `"${s.slice(0, 40)}" under ${f.label} is not a number of days` } : { v: n }; },
  worker: (c, s) => { if (/e\+/i.test(s) || (typeof c === 'number' && !Number.isSafeInteger(c))) return { bad: 'Excel rounded the worker number. Set the column to Text and type it again' }; const p = workerProblem(s); return p ? { bad: p } : { v: tidyNumber(s) }; },
  iban: (c, s) => { const p = ibanProblem(s); return p ? { bad: p } : { v: tidyNumber(s) }; },
  route: (c, s) => { const p = routeProblem(s); return p ? { bad: p } : { v: tidyNumber(s) }; },
};

/** The file's rows, read by the confirmed columns: { rows: [{ row, name, …,
    bad: [why] }] } or { refused }. `fleets` is [{ id, name }]; `leave` names
    keys that are not taken now (a column nobody may send yet). */
export function readDriverRows(rows, map, { fleets = [], leave = [] } = {}) {
  const c = map.columns || {}; const col = (k) => (Number.isInteger(c[k]) && c[k] >= 0 ? c[k] : null);
  if (col('name') == null) return { refused: 'Choose the column that holds the name.' };
  const used = SHEET_FIELDS.filter((f) => col(f.key) != null);
  const twice = used.find((f, i) => used.findIndex((g) => col(g.key) === col(f.key)) !== i);
  if (twice) return { refused: `The column "${cellText((rows[map.header] || [])[col(twice.key)])}" is chosen twice. Choose each column once.` };
  if (used.filter((f) => !['name', 'person_id', 'starts_on'].includes(f.key)).length < 1) return { refused: 'Choose at least one more column beside the name.' };
  const order = map.order === 'mdy' ? 'mdy' : 'dmy'; const out = [];
  const fleet = (s) => { const t = s.toLowerCase(); const hit = fleets.filter((f) => t === f.id || t === String(f.name).toLowerCase() || t.includes(f.id)); return hit.length === 1 ? { v: hit[0].id } : { bad: `"${s.slice(0, 40)}" is not one of our fleets` }; };
  for (let i = map.header + 1; i < rows.length; i += 1) {
    const r = rows[i];
    if (!r || r.every((x) => cellText(x) === '')) continue;
    const o = { row: i + 1, bad: [] };
    for (const f of used) {
      const s = cellText(r[col(f.key)]); o[f.key] = null;
      if (!s || NOTHING_SAID.test(s) || leave.includes(f.key)) continue;
      const got = f.kind === 'fleet' ? fleet(s) : READ[f.kind](r[col(f.key)], s, f, order);
      if (got.bad) o.bad.push(got.bad); else o[f.key] = got.v;
    }
    if (!o.name && !o.person_id) o.bad.push('there is no name');
    out.push(o);
    if (out.length > 1500) return { refused: 'The file holds more than 1,500 rows. A list of our drivers is far shorter: choose the right sheet.' };
  }
  if (!out.length) return { refused: 'There is no row under the headings.' };
  return { rows: out };
}
/** The first letter raised, for a reason shown on its own. */
export const asSentence = (s) => (/[.?!]$/.test(s) ? cap(s) : `${cap(s)}.`);

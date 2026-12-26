/* THE SALARY BANK FILE: ITS LAYOUT, AS ONE TABLE.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10. The UAE's wage protection system (WPS) takes a
   "salary information file": one line for each worker and one for the employer.

   THE GUIDE THIS WAS READ FROM IS OLD. It is Dubai Islamic Bank's, version 1-1,
   and its own sample is dated January 2016. No later one was found on
   25 December 2026, and a bank may want something else today. So everything that
   describes the file is in LINES below and nowhere else: when the bank sends its
   current format, this table changes and nothing beside it does. Each file kept
   says which layout it was made on.

   Two things in the guide do not agree with themselves, and the sample line is
   followed: the salary month is said to be "MM-YYYY" in a field of 6 characters,
   and the sample has "012016". It also asks for an encrypted file; the app makes
   the plain one, and the bank's own program encrypts it.

   THE THIRD KIND OF LINE IS NOT MADE. The guide has an optional line that splits
   the variable part into housing, travel, overtime and so on. Nothing here is
   any of those: a driver's share and his tips are variable pay.

   Pure. A value that does not fit its field refuses the whole file with the
   person and the reason; nothing is cut to size and nothing is left empty. */
export const GUIDE = Object.freeze({ id: 'dib-1-1-2016', name: 'Dubai Islamic Bank, salary information file, version 1-1', year: 2016, dated: 'January 2016', read_on: '2026-12-25',
  url: 'https://www.dib.ae/docs/default-source/wps-guidelines/wps-file-format-reference-guide_v1-1.pdf' });

const amount = (fils) => { const s = String(Math.abs(fils)).padStart(3, '0'); return `${s.slice(0, -2)}.${s.slice(-2)}`; };
const KIND = {
  word: { bad: (v, f) => (v === f.is ? null : 'is not what the bank asks for'), out: (v) => v },
  code: { bad: (v, f) => (/^[0-9A-Z]+$/.test(v) && v.length >= f.size[0] && v.length <= f.size[1] ? null : `must have ${f.size[0] === f.size[1] ? f.size[0] : `${f.size[0]} to ${f.size[1]}`} digits or letters`), out: (v) => v },
  digits: { bad: (v, f) => (/^\d+$/.test(v) && v.length === f.size[1] ? null : `must be ${f.size[1]} digits`), out: (v) => v },
  day: { bad: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '2010-10-01' ? null : 'is not a day'), out: (v) => v },
  time: { bad: (v) => (/^([01]\d|2[0-3])[0-5]\d$/.test(v) ? null : 'is not a time'), out: (v) => v },
  month: { bad: (v) => (/^(0[1-9]|1[0-2])20\d{2}$/.test(v) ? null : 'is not a month'), out: (v) => v },
  whole: { bad: (v, f) => (Number.isInteger(v) && v >= 0 && String(v).length <= f.size[1] ? null : 'must be a whole number, not below 0'), out: (v, f) => String(v).padStart(f.pad || 1, '0') },
  /* In fils, like every amount in src/pay. The guide: a negative amount is not
     permitted and the file is rejected. */
  amount: { bad: (v, f) => (!Number.isInteger(v) ? 'is not an amount' : v < 0 ? `is below zero (minus AED ${amount(v)}), and the bank refuses the whole file for it` : amount(v).length > f.size[1] ? 'is too large' : null), out: amount },
  note: { bad: (v, f) => (v.length > f.size[1] ? `is longer than ${f.size[1]} characters` : /[,\r\n"]/.test(v) ? 'has a comma or a quote in it, which splits the line' : null), out: (v) => v },
};

/* `at` is the name of the value this file's maker hands over; `label` is what a
   person is told when it is wrong; `size` is [least, most] characters. */
export const LINES = Object.freeze({
  person: Object.freeze([
    { at: 'line', label: 'Kind of line', kind: 'word', is: 'EDR', size: [3, 3] },
    { at: 'worker_no', label: 'Worker number', kind: 'code', size: [14, 35] },
    { at: 'route_code', label: 'Bank code', kind: 'digits', size: [9, 9] },
    { at: 'account', label: 'Account (IBAN)', kind: 'code', size: [23, 23] },
    { at: 'from', label: 'First day paid', kind: 'day', size: [10, 10] },
    { at: 'to', label: 'Last day paid', kind: 'day', size: [10, 10] },
    { at: 'days', label: 'Days in the period', kind: 'whole', size: [1, 4] },
    { at: 'fixed', label: 'Fixed pay', kind: 'amount', size: [4, 15] },
    { at: 'variable', label: 'Variable pay', kind: 'amount', size: [4, 15] },
    { at: 'unpaid_days', label: 'Days of leave without pay', kind: 'whole', size: [1, 4] },
  ]),
  company: Object.freeze([
    { at: 'line', label: 'Kind of line', kind: 'word', is: 'SCR', size: [3, 3] },
    { at: 'employer_no', label: 'Employer number', kind: 'code', size: [13, 35] },
    { at: 'route_code', label: 'The company\u2019s bank code', kind: 'digits', size: [9, 9] },
    { at: 'made_on', label: 'Day the file was made', kind: 'day', size: [10, 10] },
    { at: 'made_at', label: 'Time the file was made', kind: 'time', size: [4, 4] },
    { at: 'month', label: 'Salary month', kind: 'month', size: [6, 6] },
    { at: 'people', label: 'Number of drivers', kind: 'whole', size: [1, 10], pad: 2 },
    { at: 'total', label: 'Total to pay', kind: 'amount', size: [4, 15] },
    { at: 'currency', label: 'Currency', kind: 'word', is: 'AED', size: [3, 3] },
    { at: 'reference', label: 'The company\u2019s reference', kind: 'note', size: [0, 35], optional: true },
  ]),
});

/** One line as the bank reads it: { text } or { wrong: [reasons] }. */
export function writeLine(kind, values) {
  const wrong = []; const cells = LINES[kind].map((f) => {
    const v = f.kind === 'word' ? f.is : values[f.at];
    if (v == null || v === '') { if (!f.optional) wrong.push(`${f.label} is missing`); return ''; }
    const bad = KIND[f.kind].bad(v, f); if (bad) wrong.push(`${f.label} ${bad}`);
    return bad ? '' : KIND[f.kind].out(v, f);
  });
  return wrong.length ? { wrong } : { text: cells.join(',') };
}

/** The whole file, or everybody who stops it: { text, people, total } or
    { refused: [{ key, wrong }] }. The total is added up HERE from the lines
    that were written, and must be the sum the run says (`expect`, in fils). */
export function writeFile({ people, company, month, made_on, made_at, expect }) {
  const refused = []; const lines = []; let total = 0;
  const seen = new Map();
  for (const p of people) {
    /* What the caller found wrong with his numbers is said in its own words, once. */
    const l = writeLine('person', p); const wrong = [...(p.wrong || []), ...(l.wrong || []).filter((w) => !(p.wrong?.length && /^(Worker number|Bank code|Account)/.test(w)))];
    if (p.to <= p.from) wrong.push('He is paid for a single day, and the bank wants a last day after the first');
    if (p.worker_no && seen.has(p.worker_no)) wrong.push(`His worker number is also ${seen.get(p.worker_no)}\u2019s`); else if (p.worker_no) seen.set(p.worker_no, p.name);
    if (wrong.length) refused.push({ key: p.key, name: p.name, wrong: [...new Set(wrong)] }); else { lines.push(l.text); total += p.fixed + p.variable; }
  }
  if (!people.length) refused.push({ key: null, name: 'The file', wrong: ['Nobody is in it'] });
  const last = writeLine('company', { ...company, made_on, made_at, month: `${month.slice(5, 7)}${month.slice(0, 4)}`, people: people.length, total });
  if (last.wrong) refused.push({ key: 'company', name: 'The company', wrong: last.wrong });
  if (!refused.length && total !== expect) refused.push({ key: 'company', name: 'The total', wrong: [`The lines come to AED ${amount(total)} and the pay run says AED ${amount(expect)}`] });
  return refused.length ? { refused } : { text: `${[...lines, last.text].join('\r\n')}\r\n`, people: lines.length, total };
}

/* ── what the bank answered, loaded as a list ─────────────────────────────
   No bank has shown us its answer file, so this reads any list with the worker
   number (or the account) on each line and a word that means accepted or
   rejected; what is left on the line is the reason. A line it cannot read
   refuses the whole list: half an answer would show somebody as paid. The line
   is named by its number, never by what is in it. */
const YES = /^(accepted|accept|ok|success|successful|processed|paid|credited|approved|yes)$/i; const NO = /^(rejected|reject|refused|failed|fail|returned|return|error|no)$/i;
const cellsOf = (l) => { const sep = l.includes('\t') ? '\t' : l.includes(';') && !l.includes(',') ? ';' : ','; return l.split(sep).map((c) => c.replace(/^\s*"?|"?\s*$/g, '')).filter((c) => c !== ''); };
/** `find` answers the file line of a worker number or account, or null. */
export function readAnswers(text, find) {
  const rows = String(text || '').split(/\r?\n/).map((l, i) => ({ n: i + 1, cells: cellsOf(l) })).filter((r) => r.cells.length);
  if (!rows.length) return { error: 'The list is empty.' };
  const out = []; const wrong = []; const seen = new Map();
  for (const [i, r] of rows.entries()) {
    const who = r.cells.map((c) => find(c.replace(/[\s-]/g, '').toUpperCase())).find(Boolean) || null; const said = r.cells.find((c) => YES.test(c) || NO.test(c));
    if (!who && !said && i === 0) continue; // the row of headings
    if (!who) { wrong.push(`Line ${r.n}: no driver in this file has a number on it`); continue; }
    if (!said) { wrong.push(`Line ${r.n}: it does not say accepted or rejected`); continue; }
    if (seen.has(who)) { wrong.push(`Line ${r.n}: the same driver is on line ${seen.get(who)}`); continue; }
    seen.set(who, r.n); const yes = YES.test(said);
    /* "Processed" in one column and "Rejected" in the next: the first word won,
       and a driver the bank sent back read as paid (2026-12-27). */
    if (YES.test(said) ? r.cells.some((c) => NO.test(c)) : r.cells.some((c) => YES.test(c))) { wrong.push(`Line ${r.n}: it says both accepted and rejected`); continue; }
    const why = r.cells.filter((c) => c !== said && !find(c.replace(/[\s-]/g, '').toUpperCase()) && /[A-Za-z]{3}/.test(c) && !/^AE\d/i.test(c)).join(', ').slice(0, 300) || null;
    if (!yes && !why) { wrong.push(`Line ${r.n}: rejected, with no reason`); continue; }
    out.push({ who, answer: yes ? 'accepted' : 'rejected', why: yes ? null : why });
  }
  return wrong.length ? { error: `Nothing was kept. ${wrong.slice(0, 6).join('. ')}.${wrong.length > 6 ? ` And ${wrong.length - 6} more lines.` : ''}` } : out.length ? { rows: out } : { error: 'No line in it names a driver.' };
}

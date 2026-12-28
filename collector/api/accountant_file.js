/* THE MONTHLY FILE FOR THE ACCOUNTANT.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md 9.2: "A monthly file; the legal books stay outside." One
   Excel file a month: the Income Statement, every cost with its VAT, what is
   owed to every supplier, and what is missing. When the month is closed the
   statement is the one kept on the day it closed, and the first sheet says so;
   while it is open the first sheet says that every figure can still move.

   NO DRIVER IS NAMED IN IT. It leaves the company. So:
     · a cost that is for a driver says "A driver", with the number of the cost,
       and the company can look the number up;
     · what a person TYPED about a cost is not in the file at all. A sentence
       like "visa for ..." is where a name would be, and no rule can find every
       way to write one. The sheet says that the text was left out;
     · reasons a person typed (a check left open, a thing set aside) are part of
       the closed month and are printed, with every driver's name on our records
       taken out first (withoutNames);
     · what the drivers were paid is one total, never a line for each of them.

   TWO READERS, ONE FILE (Stage 10). `who` is 'accountant' or 'tax'. The tax
   adviser's has every sheet of the accountant's and one more, VAT, so the two
   can never hold two figures for one thing. What is on the sheets is read in
   api/monthly_pack.js, which Month close shows too. */
import { Workbook } from '../src/xlsx_write.js';
import { sayWho, fleetNames } from './cost_statement.js';
import { monthName } from './period_lock.js';
import { vatNotes } from './monthly_pack.js';
import { EBITDA_WHY, DEF, T } from './public/terms.js';

/** `text` with every name in `names` replaced. A name is matched whole, in any
    case and with any spacing, the longest first, so "Test Driver One" does not
    leave "One" behind. */
export function withoutNames(text, names) {
  let s = String(text ?? '');
  for (const n of [...new Set(names.map((x) => String(x || '').trim()).filter((x) => x.length > 3))].sort((a, b) => b.length - a.length)) {
    if (!s) break;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${n.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')}(?![\\p{L}\\p{N}])`, 'giu');
    s = s.replace(re, 'a driver');
  }
  return s;
}
const FOR = { car: 'Car', person: 'A driver', fleet: 'Fleet', office: 'Office', app: 'Read by the app' };
const STATE = { open: 'Not met', left: 'Left open with a reason', done: 'Met' };
export const READERS = Object.freeze({ accountant: 'the accountant', tax: 'the tax adviser' });
const BOLD = (v) => [v, 'bold'];
/* Every table ends with its total, so nobody has to add a column up to compare
   it with a page. A cell that is not added up says nothing. */
const totals = (sheet, cells) => sheet.push(cells.map((c) => (c == null ? ['', 'text'] : typeof c === 'number' ? [c, 'money'] : BOLD(c))));
const NOTHING = [['Nothing is recorded for the month.', 'text']];
/* A column in which nothing is known adds up to nothing, and not to AED 0.00. So
   does a sheet with no row on it, which says so instead of a line of noughts. */
const sum = (l, f) => (l.every((r) => f(r) == null) ? null : l.reduce((a, r) => a + Math.round((Number(f(r)) || 0) * 100), 0) / 100);

export async function accountantFile(q, d) {
  const names = (await q(`SELECT DISTINCT full_name AS n FROM driver WHERE full_name IS NOT NULL UNION SELECT DISTINCT driver_name FROM driver_payout_day WHERE driver_name IS NOT NULL`)).map((r) => r.n);
  const clean = (t) => withoutNames(t, names); const nameOf = await fleetNames(q); const m = monthName(d.month); const wb = new Workbook(); const pack = d.pack; const who = d.who || 'accountant';
  const op = d.lines.find((l) => l.key === 'operating_profit'); const sheets = pack.sheets.filter((s) => !s.only || s.only === who);

  /* The first sheet: what is not complete comes before any figure. */
  /* The day the balances are of. A month that is not over has no end yet: the
     sheets of 27 December said what was owed "at the end of 2026-12-31" and what
     a car is worth on that day (the review, 2026-12-27). */
  const day = d.last < d.today ? d.last : d.today; const when = d.last < d.today ? `at the end of ${d.last}` : `on ${day}, before the month is over`;
  const s0 = wb.sheet('Read this first', { widths: [34, 110] });
  s0.push([[`${m}: the monthly file for ${READERS[who]}`, 'title']]).blank();
  s0.pair('State', d.closed ? `Closed on ${d.closed.at}${d.closed.kept ? ' (Dubai time)' : ''} by ${sayWho(d.closed.by)}${d.closed.asked_by ? `, asked for by ${sayWho(d.closed.asked_by)}` : ''}. ${d.closed.kept ? 'The statement and the balances are as they stood then.' : 'No figures were kept on that day, so the statement and the balances are as they stand today.'}` : 'NOT CLOSED. Every figure here can still change. Use the file of the closed month for the books.');
  s0.blank().push([[pack.open.length ? 'What is not complete' : 'Nothing is known to be missing', 'bold']]);
  for (const o of pack.open) s0.push([[o.what, 'text'], [clean(o.says), 'wrap']]);
  s0.blank();
  s0.pair('Operating Profit', op?.value == null ? `Not measured: ${clean(op?.why || 'a part is missing')}.` : op.value, op?.value == null ? 'wrap' : 'money');
  const eb = d.statement?.ebitda; s0.pair('EBITDA', eb?.value == null ? `Not measured: ${EBITDA_WHY}.` : eb.value, eb?.value == null ? 'wrap' : 'money');
  s0.pair('What EBITDA is', DEF[T.EBITDA]);
  const dp = pack.driver_pay; s0.pair('Driver pay, in total', dp?.value == null ? `Not measured: ${clean(dp?.why || 'nothing is recorded')}.` : Math.abs(dp.value), dp?.value == null ? 'wrap' : 'money');
  s0.pair('Do the sheets add up', pack.apart.length ? `No: ${pack.apart.join(', ')}. The next sheet has each difference.` : 'Yes. Every total that a page of the app also gives is the same there, and the costs add up to the Income Statement. The next sheet shows it.');
  s0.pair('Currency', 'AED. Every amount is in dirhams.');
  s0.pair('VAT', 'The statement counts each cost with its VAT, because nobody has said that the company claims it back. The Costs sheet has the amount before VAT, the VAT and the total of every bill. Where they are empty, nobody has said how much VAT is in the total.');
  s0.pair('Not in the file', 'Drivers\u2019 names and what each one was paid; who bought a car; the words on a bank line; and the text a person typed about a cost, where a name could be. Each cost has its number: the company can look it up.');
  s0.pair('What this is not', 'It is not the legal books. What a loan costs and corporate tax are not in it. What the cars lost in value is worked out from the prices and the rules the company typed, not from an auditor\u2019s schedule.');

  /* Each sheet is added up from its own rows, beside what its page says. */
  const sA = wb.sheet('Does it add up', { widths: [34, 34, 18, 18, 14, 90] });
  sA.push([['Each sheet, and the page of the app it comes from', 'title']]).blank().push([BOLD('Sheet'), BOLD('What its total is'), BOLD('Total, AED'), BOLD('Its page says'), BOLD('Difference'), BOLD('The page, and what to know')]);
  for (const s of sheets) sA.push([[s.name, 'text'], [s.count != null ? `${s.what}: ${s.count} of ${s.of}` : s.what, 'text'], [s.total, 'money'], [s.page_total, 'money'], [s.apart, 'money'], [[s.page ? `Page: ${s.page}.` : '', s.total == null && s.absent ? `${clean(s.absent)}.`.replace(/\.\.$/, '.') : '', s.note, s.on_page != null && s.total != null && Math.abs(s.on_page - s.total) >= 0.005 ? `The page shows today: AED ${s.on_page.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.` : ''].filter(Boolean).join(' '), 'wrap']]);
  sA.blank().push([BOLD('Where each cost of the Income Statement is')]).push([BOLD('Line'), BOLD('On Costs'), BOLD('On Garage work'), BOLD('On Cars'), BOLD('Difference'), BOLD('On the statement')]);
  for (const t of pack.tie) sA.push([[d.lines.find((l) => l.key === t.key)?.label || t.key, 'text'], [t.costs, 'money'], [t.garage, 'money'], [r2(t.cars + t.sold), 'money'], [t.apart, 'money'], [t.statement, 'money']]);

  const s1 = wb.sheet('Income Statement', { widths: [36, 18, 100] });
  s1.push([[`Income Statement, ${m}, both fleets`, 'title']]).blank().header(['Line', 'AED', 'What it is made of, or why it is not measured'], ['text', 'money', 'wrap']);
  for (const l of d.lines) s1.push([[l.label, l.kind === 'total' ? 'bold' : 'text'], [l.value, 'money'], [l.value == null ? `Not measured: ${clean(l.why || 'no reason was given')}` : `${l.incomplete ? 'Not all in yet. ' : ''}${clean(l.why || '')}`, 'wrap']]);
  if (d.changes.length || d.late.bills) {
    const c = wb.sheet('Changed since it closed', { widths: [36, 18, 18, 18] });
    c.header(['Line', 'When it closed', 'Today', 'Difference'], ['text', 'money', 'money', 'money']); for (const x of d.changes) c.row([x.label, x.was, x.now, x.by]);
    if (d.late.bills) c.row([`${d.late.bills} late ${d.late.bills === 1 ? 'bill' : 'bills'} for ${m}, counted in a later month`, null, d.late.amount, null]);
  }

  const s2 = wb.sheet('Costs', { widths: [8, 28, 16, 12, 12, 28, 18, 18, 12, 12, 12, 12, 14, 12, 14, 16, 38, 9, 12, 12] });
  s2.header(['Cost', 'Type', 'For', 'Fleet', 'Car', 'Supplier', 'TRN', 'Bill number', 'Bill date', 'For days from', 'to', 'Late, for month', 'Before VAT', 'VAT', 'With VAT', `In ${m}`, 'State', 'Picture', 'Entered by', 'Approved by'],
    ['int', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'money', 'money', 'money', 'money', 'text', 'text', 'text', 'text']);
  for (const r of pack.costs) s2.row([r.id, r.type, FOR[r.belongs_to] || '', r.fleet_id ? nameOf(r.fleet_id) : 'Both', r.plate || '', r.supplier || '', r.trn || '', r.invoice_number || '', r.bill_date || '', r.a || '', r.b || '', r.late_for || '', r.net, r.vat, r.gross, r.here,
    r.pay ? 'Counted. Every driver together' : r.by_app ? 'Counted. Read by the app, no bill' : r.reverses_id ? `Undoes cost ${r.reverses_id}` : r.refused ? 'Turned down, not counted' : r.waiting ? 'Waits for a second person, not counted' : r.undone ? 'Undone by a second line' : r.stock ? 'Bought for the shelf. It is a cost when it is used, on the garage visit' : r.not_used ? 'Not counted: a statement says it' : 'Counted', r.by_app ? '' : r.proof ? 'Yes' : 'No', r.entered_by ? sayWho(r.entered_by) : '', r.approved_by ? sayWho(r.approved_by) : '']);
  /* No total under the bill's own amounts: a bill for a year is in twelve
     months, and only its part of this one adds up. */
  totals(s2, [null, `In ${m}, counted`, null, null, null, null, null, null, null, null, null, null, null, null, null, sum(pack.costs, (r) => r.here)]);

  /* The garage's work is not in the cost book: it is on the visit. */
  const s3 = wb.sheet('Garage work', { widths: [30, 18, 12, 12, 16, 14, 12, 14, 18, 16] });
  s3.header(['Garage', 'Invoice', 'Date', 'Car', 'Who pays', 'Before VAT', 'VAT', 'With VAT', 'The company\u2019s part', 'Printed on the invoice'], ['text', 'text', 'text', 'text', 'text', 'money', 'money', 'money', 'money', 'money']);
  for (const r of pack.garage) s3.row([r.garage || 'Not decided', r.number || 'No invoice yet', r.day || '', r.plate, { company: 'The company', insurer: 'The insurer', driver: 'The driver', warranty: 'A warranty' }[r.who] || r.who, r.net, r.vat, r.gross, r.here, r.printed]);
  if (!pack.garage.length) s3.push(NOTHING); else totals(s3, ['Total', null, null, null, null, sum(pack.garage, (r) => r.net), sum(pack.garage, (r) => r.vat), sum(pack.garage, (r) => r.gross), sum(pack.garage, (r) => r.here)]);

  const s4 = wb.sheet('Suppliers', { widths: [34, 22, 18, 14, 14, 14, 14, 14, 14] });
  s4.push([[`What the company owed each supplier ${when}: bills less payments`, 'title']]).blank();
  s4.header(['Supplier', 'Kind', 'TRN', 'Billed', 'Paid', 'Left on bills', 'Paid ahead', 'Owed', 'Late'], ['text', 'text', 'text', 'money', 'money', 'money', 'money', 'money', 'money']);
  for (const p of d.payees) s4.row([p.name, p.kind_label, p.trn || '', p.billed, p.paid, p.left, p.ahead, p.balance, p.late]);
  if (!d.payees.length) s4.push(NOTHING); else totals(s4, ['Total', null, null, ...['billed', 'paid', 'left', 'ahead', 'balance', 'late'].map((k) => sum(d.payees, (p) => p[k]))]);

  const H = pack.hotels; const s5 = wb.sheet('Hotels', { widths: [44, 16, 16, 16, 16, 18, 26] });
  s5.push([[`What each hotel and company owed ${when}: rides billed less payments`, 'title']]).blank();
  s5.header(['Who owes it', 'Rides not paid', 'Billed', 'Received', 'Owed', 'Oldest ride not paid', 'Rides with no price'], ['text', 'int', 'money', 'money', 'money', 'text', 'int']);
  for (const r of H.rows) s5.row([clean(r.name), r.bookings, r.billed, r.received, r.owed, r.oldest_on || '', r.no_price]);
  if (H.owed == null) s5.push([BOLD('Total'), ['', 'text'], ['', 'text'], ['', 'text'], [`Not measured: ${H.owed_why}`, 'wrap']]);
  else if (!H.rows.length) s5.push(NOTHING); else totals(s5, ['Total', null, sum(H.rows, (r) => r.billed), sum(H.rows, (r) => r.received), sum(H.rows, (r) => r.owed)]);
  s5.blank().push([BOLD('Where the hotels\u2019 part stands'), BOLD('Rides'), BOLD('AED')]);
  for (const [k, l] of [['invoiced', 'On a numbered invoice'], ['draft', 'On a draft'], ['none', 'On no invoice']]) s5.push([[l, 'text'], [H.split[k].bookings, 'int'], [H.split[k].amount, 'money']]);

  const s6 = wb.sheet('Hotel invoices', { widths: [16, 12, 12, 30, 10, 8, 14, 8, 12, 14, 16, 12, 14, 14, 14, 22] });
  s6.push([[`Invoices dated in ${m}, and older ones that are still open or were cancelled in it`, 'title']]).blank();
  s6.header(['Number', 'Date', 'Fleet', 'Hotel', 'For month', 'Rides', 'Before VAT', 'VAT %', 'VAT', 'With VAT', 'Credit note', 'On', 'Taken back', 'Paid', 'Not paid', 'State'], ['text', 'text', 'text', 'text', 'text', 'int', 'money', 'text', 'money', 'money', 'text', 'text', 'money', 'money', 'money', 'text']);
  for (const i of H.invoices) s6.row([i.no, i.day, i.fleet_name, clean(i.account), i.month.slice(0, 7), i.bookings, i.net, String(i.vat_pct ?? ''), i.vat, i.gross, i.credit_no || '', i.credited_on || '', i.credit || null, i.settled, i.left, i.state]);
  const own = H.invoices.filter((i) => i.of_month); const mine = (f) => sum(own, f) ?? 0; if (!H.invoices.length) s6.push(NOTHING); else totals(s6, [`Dated in ${m}`, null, null, null, null, null, mine((i) => i.net), null, mine((i) => i.vat), mine((i) => i.gross)]);
  if (H.invoices.length) totals(s6, ['All of them', null, null, null, null, null, null, null, null, null, null, null, sum(H.invoices, (i) => i.credit), sum(H.invoices, (i) => i.settled), sum(H.invoices, (i) => i.left)]);

  const s7 = wb.sheet('Cars', { widths: [12, 12, 16, 12, 12, 14, 16, 16, 16, 16, 16, 16, 16, 70] });
  s7.push([[`Each car: what it lost in value in ${m}, and its lease and loan`, 'title']]).push([['A lease payment is a cost, and it is on the Costs sheet when it is recorded. A loan payment pays back the loan: it is not a cost, and it is on no line of the statement.', 'wrap']]).blank();
  s7.header(['Car', 'Fleet', 'How it is held', 'Since', 'Left us on', 'Price', `Value lost in ${m}`, 'Lost so far', `Worth on ${day}`, 'Lease payments due', 'Lease still to come', 'Loan payments due', 'Loan still to come', 'What is not known'], ['text', 'text', 'text', 'text', 'text', 'money', 'money', 'money', 'money', 'money', 'money', 'money', 'money', 'wrap']);
  const C = pack.cars.rows; for (const c of C) s7.row([c.plate, nameOf(c.fleet_id), c.held || 'Nobody has said', c.from || '', c.left_on || '', c.price, c.lost, c.so_far, c.worth, c.lease_due, c.lease_left, c.loan_due, c.loan_left, [...c.missing, c.none].filter(Boolean).join('; ')]);
  if (!C.length) s7.push(NOTHING); else totals(s7, ['Total', null, null, null, null, null, ...['lost', 'so_far', 'worth', 'lease_due', 'lease_left', 'loan_due', 'loan_left'].map((k) => sum(C, (c) => c[k]))]);

  if (pack.sales.length) {
    const s8 = wb.sheet('Cars sold', { widths: [12, 12, 14, 16, 18, 14, 18, 18, 18, 80] });
    s8.header(['Car', 'Fleet', 'Sold on', 'Price', 'Worth in the books', 'On', 'Price less worth', 'Cost of selling', 'Gain or loss', 'Why there is no figure'], ['text', 'text', 'text', 'money', 'money', 'text', 'money', 'money', 'money', 'wrap']);
    for (const s of pack.sales) s8.row([s.plate, nameOf(s.fleet_id), s.on, s.price, s.worth, s.worth == null ? '' : s.worth_day || s.on, s.gain, s.costs || null, s.after, s.gain == null ? s.why : '']);
    if (pack.sold_rest) s8.row(['Others', '', '', null, null, '', null, pack.sold_rest, r2(-pack.sold_rest), 'Bills for selling a car that is not in the list above.']);
    totals(s8, ['Total', null, null, null, null, null, sum(pack.sales, (s) => s.gain), r2((sum(pack.sales, (s) => s.costs) ?? 0) + pack.sold_rest) || null, pack.sold_all]);
    s8.blank().push([['The total is the line of the Income Statement. The cost of selling is on the Costs sheet too: it is one cost, shown twice. A bill for a car whose sale has no figure yet is taken off the total already.', 'wrap']]);
  }

  const s9 = wb.sheet('Bank', { widths: [34, 16, 16, 12, 12, 14, 18, 18, 20] });
  s9.push([[`The bank\u2019s lines dated in ${m}, and how many have a match`, 'title']]).blank();
  if (!pack.bank.length) s9.push([['No bank account is on the list for this month, so no bank line was read.', 'wrap']]);
  else {
    s9.header(['Account', 'Loaded from', 'to', 'Lines', 'Matched', 'With no match', 'Money in', 'Money out', 'Amount with no match'], ['text', 'text', 'text', 'int', 'int', 'int', 'money', 'money', 'money']);
    for (const b of pack.bank) s9.row([clean(b.name), b.covers_from || 'No statement loaded', b.covers_to || '', b.lines, b.matched, b.lines - b.matched, ...(b.covers_from ? [b.money_in, b.money_out, b.open] : [null, null, null])]);
    const n = (f) => [pack.bank.reduce((a, b) => a + f(b), 0), 'int'];
    s9.push([BOLD('Total'), ['', 'text'], ['', 'text'], n((b) => b.lines), n((b) => b.matched), n((b) => b.lines - b.matched), ...['money_in', 'money_out', 'open'].map((k) => { const v = sum(pack.bank, (b) => (b.covers_from ? b[k] : null)); return v == null ? ['', 'text'] : [v, 'money']; })]);
  }

  if (who === 'tax') {
    const V = pack.vat; const sv = wb.sheet('VAT', { widths: [44, 14, 16, 16, 16, 24, 30] });
    sv.push([[`VAT on what is dated in ${m}`, 'title']]).blank().header(['What', 'How many', 'Before VAT', 'VAT', 'With VAT', 'Bills with VAT not said', 'VAT, supplier has no tax number'], ['text', 'int', 'money', 'money', 'money', 'money', 'money']);
    for (const [side, label, total] of [['paid', 'VAT on bills the company received', V.paid], ['charged', 'VAT on invoices the company made', V.charged]]) {
      const l = V.rows.filter((r) => r.side === side); sv.push([BOLD(label)]);
      if (!l.length) { sv.push([['None is dated in this month.', 'text']]).blank(); continue; }
      for (const r of l) sv.row([r.name, r.bills, r.net, r.vat, r.gross, r.not_said || null, r.no_trn || null]);
      totals(sv, ['Total', null, sum(l, (r) => r.net), total, sum(l, (r) => r.gross), sum(l, (r) => r.not_said), sum(l, (r) => r.no_trn)]); sv.blank();
    }
    for (const [k, v] of vatNotes()) sv.push([BOLD(k), [v, 'wrap']]);
  }

  const s10 = wb.sheet('Checks and what is missing', { widths: [36, 26, 90, 22] });
  s10.header(['What', 'State', 'What it says', 'Whose job'], ['text', 'text', 'wrap', 'text']);
  for (const c of d.checks) s10.row([c.label, STATE[c.state], `${clean(c.says)}${c.left ? ` Left for ${clean(c.left.who)}: ${clean(c.left.why)}` : ''}`, c.left ? clean(c.left.who) : c.whose]);
  if (!d.closed) for (const i of d.items) s10.row([i.label || 'A cost', 'Missing', clean(i.text), i.owner]);
  for (const a of d.set_aside) s10.row([a.label || a.category, 'Set aside', clean(a.why), sayWho(a.by)]);
  return wb;
}
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

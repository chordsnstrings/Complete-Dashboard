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
       taken out first (withoutNames). */
import { Workbook } from '../src/xlsx_write.js';
import { COUNTED, WAITING, OWN_PART, UNDONE, sayWho, fleetNames } from './cost_statement.js';
import { monthName } from './period_lock.js';
import { EBITDA_WHY } from './public/terms.js';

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
const FOR = { car: 'Car', person: 'A driver', fleet: 'Fleet', office: 'Office' };
const STATE = { open: 'Not met', left: 'Left open with a reason', done: 'Met' };

export async function accountantFile(q, d) {
  const names = (await q(`SELECT DISTINCT full_name AS n FROM driver WHERE full_name IS NOT NULL UNION SELECT DISTINCT driver_name FROM driver_payout_day WHERE driver_name IS NOT NULL`)).map((r) => r.n);
  const clean = (t) => withoutNames(t, names); const nameOf = await fleetNames(q); const m = monthName(d.month); const wb = new Workbook();
  const op = d.lines.find((l) => l.key === 'operating_profit');

  const s0 = wb.sheet('Read this first', { widths: [34, 90] });
  s0.push([[`${m}: the monthly file for the accountant`, 'title']]).blank();
  s0.pair('State', d.closed ? `Closed on ${d.closed.at}${d.closed.kept ? ' (Dubai time)' : ''} by ${sayWho(d.closed.by)}${d.closed.asked_by ? `, asked for by ${sayWho(d.closed.asked_by)}` : ''}. ${d.closed.kept ? 'The statement and the balances are as they stood then.' : 'No figures were kept on that day, so the statement and the balances are as they stand today.'}` : 'NOT CLOSED. Every figure here can still change. Use the file of the closed month for the books.');
  s0.pair('Operating Profit', op?.value == null ? `Not measured: ${op?.why || 'a part is missing'}.` : op.value, op?.value == null ? 'wrap' : 'money');
  s0.pair('EBITDA', `${EBITDA_WHY[0].toUpperCase()}${EBITDA_WHY.slice(1)}.`);
  s0.pair('Currency', 'AED. Every amount is in dirhams.');
  s0.pair('VAT', 'The statement counts each cost with its VAT, because nobody has said that the company claims it back. The Costs sheet has the amount before VAT, the VAT and the total of every bill. Where they are empty, nobody has said how much VAT is in the total.');
  s0.pair('Not in the file', 'Drivers\u2019 names, and the text a person typed about a cost, where a name could be. Each cost has its number: the company can look it up.');
  s0.pair('What this is not', 'It is not the legal books. Loans, corporate tax and what the cars lost in value are not in it.');

  const s1 = wb.sheet('Income Statement', { widths: [36, 18, 100] });
  s1.push([[`Income Statement, ${m}, both fleets`, 'title']]).blank().header(['Line', 'AED', 'What it is made of, or why it is not measured'], ['text', 'money', 'wrap']);
  for (const l of d.lines) s1.push([[l.label, l.kind === 'total' ? 'bold' : 'text'], [l.value, 'money'], [l.value == null ? `Not measured: ${clean(l.why || 'no reason was given')}` : `${l.incomplete ? 'Not all in yet. ' : ''}${clean(l.why || '')}`, 'wrap']]);
  if (d.changes.length || d.late.bills) {
    const c = wb.sheet('Changed since it closed', { widths: [36, 18, 18, 18] });
    c.header(['Line', 'When it closed', 'Today', 'Difference'], ['text', 'money', 'money', 'money']); for (const x of d.changes) c.row([x.label, x.was, x.now, x.by]);
    if (d.late.bills) c.row([`${d.late.bills} late ${d.late.bills === 1 ? 'bill' : 'bills'} for ${m}, counted in a later month`, null, d.late.amount, null]);
  }

  /* Every entry that touches the month, those that wait and those that were
     undone too, each with its state: the counted ones add up to the statement. */
  const rows = await q(`SELECT e.id, c.label AS type, c.line, e.belongs_to, e.fleet_id, e.plate, s.name AS supplier, s.trn, e.invoice_number, to_char(e.bill_date, 'YYYY-MM-DD') AS bill_date, to_char(e.service_from, 'YYYY-MM-DD') AS a, to_char(e.service_to, 'YYYY-MM-DD') AS b,
        to_char(e.late_for, 'YYYY-MM') AS late_for, e.net::float AS net, e.vat::float AS vat, e.gross::float AS gross, e.reverses_id, (e.receipt_sha IS NOT NULL) AS proof, e.entered_by, e.approved_by, ${WAITING('e')} AS waiting, (e.refused_by IS NOT NULL) AS refused, ${UNDONE('e')} AS undone,
        CASE WHEN ${COUNTED('e')} THEN (round(o.own * (least(e.book_to, $2::date) - e.book_from + 1) / (e.book_to - e.book_from + 1), 2) - round(o.own * greatest(0, $1::date - e.book_from) / (e.book_to - e.book_from + 1), 2))::float END AS here
      FROM cost_entry e JOIN cost_category c ON c.code = e.category LEFT JOIN supplier s ON s.id = e.supplier_id CROSS JOIN LATERAL (SELECT ${OWN_PART('e')} AS own) o
     WHERE e.book_from <= $2::date AND e.book_to >= $1::date ORDER BY c.sort, e.bill_date, e.id`, [d.month, d.last]);
  const s2 = wb.sheet('Costs', { widths: [8, 28, 10, 12, 12, 28, 18, 18, 12, 12, 12, 12, 14, 12, 14, 16, 24, 9, 12, 12] });
  s2.header(['Cost', 'Type', 'For', 'Fleet', 'Car', 'Supplier', 'TRN', 'Bill number', 'Bill date', 'For days from', 'to', 'Late, for month', 'Before VAT', 'VAT', 'With VAT', `In ${m}`, 'State', 'Picture', 'Entered by', 'Approved by'],
    ['int', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'money', 'money', 'money', 'money', 'text', 'text', 'text', 'text']);
  for (const r of rows) s2.row([Number(r.id), r.type, FOR[r.belongs_to] || '', r.fleet_id ? nameOf(r.fleet_id) : 'Both', r.plate || '', r.supplier || '', r.trn || '', r.invoice_number || '', r.bill_date, r.a, r.b, r.late_for || '', r.net, r.vat, r.gross, r.here,
    r.reverses_id ? `Undoes cost ${r.reverses_id}` : r.refused ? 'Turned down, not counted' : r.waiting ? 'Waits for a second person, not counted' : r.undone ? 'Undone by a second line' : 'Counted', r.proof ? 'Yes' : 'No', sayWho(r.entered_by), r.approved_by ? sayWho(r.approved_by) : '']);
  /* The garage's work is not in the cost book: it is on the visit. */
  const g = await q(`SELECT i.id, g.name AS garage, i.number, to_char(i.invoice_date, 'YYYY-MM-DD') AS day, v.plate, coalesce(v.who_pays, 'company') AS who, sum(l.parts + l.labour)::float AS net, sum(l.vat)::float AS vat, sum(l.parts + l.labour + l.vat)::float AS gross, i.total_incl::float AS printed
      FROM garage_line l JOIN garage_visit v ON v.id = l.visit_id LEFT JOIN garage_invoice i ON i.id = l.invoice_id LEFT JOIN garage g ON g.id = coalesce(i.garage_id, v.garage_id)
     WHERE l.voided_at IS NULL AND v.voided_at IS NULL AND coalesce(i.invoice_date, (v.in_at AT TIME ZONE 'Asia/Dubai')::date) BETWEEN $1::date AND $2::date GROUP BY v.id, i.id, g.name ORDER BY 4 NULLS FIRST, 1`, [d.month, d.last]);
  const s3 = wb.sheet('Garage work', { widths: [30, 18, 12, 12, 16, 14, 12, 14, 16] });
  s3.header(['Garage', 'Invoice', 'Date', 'Car', 'Who pays', 'Before VAT', 'VAT', 'With VAT', 'Printed on the invoice'], ['text', 'text', 'text', 'text', 'text', 'money', 'money', 'money', 'money']);
  for (const r of g) s3.row([r.garage || 'Not decided', r.number || 'No invoice yet', r.day || '', r.plate, { company: 'The company', insurer: 'The insurer', driver: 'The driver', warranty: 'A warranty' }[r.who] || r.who, r.net, r.vat, r.gross, r.printed]);

  const s4 = wb.sheet('Suppliers', { widths: [34, 22, 18, 14, 14, 14, 14, 14, 14] });
  s4.push([[`What the company owed each supplier at the end of ${d.last}: bills less payments`, 'title']]).blank();
  s4.header(['Supplier', 'Kind', 'TRN', 'Billed', 'Paid', 'Left on bills', 'Paid ahead', 'Owed', 'Late'], ['text', 'text', 'text', 'money', 'money', 'money', 'money', 'money', 'money']);
  for (const p of d.payees) s4.row([p.name, p.kind_label, p.trn || '', p.billed, p.paid, p.left, p.ahead, p.balance, p.late]);

  const s5 = wb.sheet('Checks and what is missing', { widths: [36, 26, 90, 22] });
  s5.header(['What', 'State', 'What it says', 'Whose job'], ['text', 'text', 'wrap', 'text']);
  for (const c of d.checks) s5.row([c.label, STATE[c.state], `${clean(c.says)}${c.left ? ` Left for ${clean(c.left.who)}: ${clean(c.left.why)}` : ''}`, c.left ? clean(c.left.who) : c.whose]);
  if (!d.closed) for (const i of d.items) s5.row([i.label || 'A cost', 'Missing', clean(i.text), i.owner]);
  for (const a of d.set_aside) s5.row([a.label || a.category, 'Set aside', clean(a.why), sayWho(a.by)]);
  return wb;
}

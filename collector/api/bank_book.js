/* THE BANK'S OWN LINES, AND WHAT EACH ONE IS.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 9, COMPANY-SYSTEM-PLAN 4.9.

   THE DEFECT. Every settlement on this product was what a platform or the card
   company REPORTED. Nobody could say that the bank has it, and the pages said
   so in words. Here a person loads the bank's statement, and each line is tied
   to the row on our side that it is.

   THE RULES.
     · A statement is read whole or not at all (src/bank_statement.js), and is
       refused when the same file, or any of its days, is already in.
     · One row on our side answers one line (bank_match_target_uq). One line may
       be SEVERAL rows of ours that add up to it (RUN, 2026-12-28): the bank
       shows one transfer for every salary of a month, and a hotel pays two
       invoices at once. Such lines could only be called "Something else", so
       salaries were never seen in the bank. Each row is a match of its own,
       numbered by `part`, and undoing the line undoes them all.
     · The file of salaries given to the bank is one row here, with its number
       and its total (bank_file, sql/schema_v179.sql). The pay of a driver in it
       is then not offered by itself, and the other way round: one payment is
       never seen in the bank twice.
     · End of service that was paid is a row, and so is a charging advance paid by
       bank (review of 2026-12-28: neither was, so the largest payments to
       drivers could only be called "Something else"). A last money is one
       transfer and two rows, its pay and its end of service, which add up. The
       month's cost of end of service is none: it is what the month added, and
       the bank never sees it.
     · Cash the office took to the bank is a row too (cash_box_move), and a cost
       paid in cash from the box is none: the bank never sees it.
     · A SUGGESTION IS ONLY A SUGGESTION. It is made when the amount is the same
       to the fils, the days fit, and there is exactly one such row for exactly
       one such line. A person confirms it. Nothing is matched by itself.
     · A person may match a line to a row of another amount, with a reason. The
       difference is kept and shown.
     · An undone match stays to be read, with who undid it and why.
     · Every line is matched or on the list of lines with no match. The two add
       up to the lines on the statement.
     · A line somebody only NAMES (a loan, money between two accounts) is
       matched and is no cost: Operating Profit changes only through the cost
       book, so a bank charge is recorded there first and then matched.

   A month that is closed still takes its bank lines and matches. They change no
   figure of the month, and the month page lists what was matched after it
   closed. */
import express from 'express';
import { ALL_PAYOUTS } from './payout_routes.js';
import { COUNTED, UNDONE, sayWho, fleetNames } from './cost_statement.js';
import { PAID } from './supplier_book.js';
import { MOVED } from './cash_box.js';
import { monthEnd, monthName } from './period_lock.js';
import { fingerprint } from '../src/salik_statement.js';
import { formatOf, readMt940, readCamt053, openTable, readTableStatement, amountOf, accountPrint, accountLast4, sameAccount, BANK_FIELDS, MAX_BANK_FILE } from '../src/bank_statement.js';

const FILES = ['text/csv', 'text/plain', 'text/xml', 'application/xml', 'application/vnd.ms-excel', 'application/octet-stream', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
const body = express.raw({ type: FILES, limit: MAX_BANK_FILE });
const PLATFORM = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'Hotel' };
const FORMAT = { csv: 'CSV', xlsx: 'Excel', mt940: 'MT940', camt053: 'camt.053' };
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const gap = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const cap1 = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
export const NAMED = Object.freeze([['between', 'Money between our own accounts'], ['loan', 'A loan or its interest'], ['tax', 'Tax or a government refund'], ['owner', 'Money from or to the owner'], ['returned', 'A payment that came back'], ['other', 'Something else']]);
export const KIND = { payout: 'Platform settlement', card: 'Card machines', hotel: 'Hotel payment', supplier: 'Supplier payment', cost: 'Cost', pay: 'Pay', recovered: 'Recovered trip', cash: 'Cash banked', named: 'Named by a person' };
/* How many days after our side's day the bank may show it: [earliest, latest].
   A supplier payment is typed on the day it was sent; a bill recorded as a cost
   carries the day of the bill, which can be weeks before the money leaves. */
const DAYS = { payout: [-1, 5], card: [0, 7], hotel: [-10, 10], supplier: [-3, 10], cost: [-5, 45], pay: [-10, 45], recovered: [-3, 7], cash: [-3, 7] };

/* Everything on our side that a bank line can be, between two days. Money in is
   above nought and money out below, as the bank writes it. No row here carries
   a driver's name. */
const registerSql = () => `WITH ${ALL_PAYOUTS}
  SELECT *, NULL::bigint[] AS files FROM (SELECT 'payout' AS kind, platform || ':' || fleet_id || ':' || payout_ext_id AS target, amount::float AS amount, to_char(paid_on, 'YYYY-MM-DD') AS on, fleet_id, platform AS what, NULL::text AS more, NULL::text AS link
    FROM allp WHERE paid_on BETWEEN $1::date AND $2::date AND amount > 0
  UNION ALL SELECT 'card', id::text, net::float, to_char(coalesce(report_date, day_to), 'YYYY-MM-DD'), fleet_id, to_char(day_from, 'YYYY-MM-DD'), to_char(day_to, 'YYYY-MM-DD'), NULL
    FROM ni_report WHERE status = 'ok' AND net > 0 AND coalesce(report_date, day_to) BETWEEN $1::date AND $2::date
  UNION ALL SELECT 'hotel', id::text, amount::float, to_char(paid_on, 'YYYY-MM-DD'), NULL, reference, bookings::text, NULL FROM hotel_payment WHERE paid_on BETWEEN $1::date AND $2::date
  UNION ALL SELECT 'supplier', p.id::text, -p.amount::float, to_char(p.paid_on, 'YYYY-MM-DD'), NULL, coalesce(s.name, g.name), p.reference, NULL
    FROM supplier_payment p LEFT JOIN supplier s ON s.id = p.supplier_id LEFT JOIN garage g ON g.id = p.garage_id WHERE ${PAID('p')} AND p.way <> 'cash' AND p.paid_on BETWEEN $1::date AND $2::date
  UNION ALL SELECT CASE WHEN e.category IN ('payroll_total', 'office_staff') THEN 'pay' ELSE 'cost' END, e.id::text, -e.gross::float, to_char(e.bill_date, 'YYYY-MM-DD'), e.fleet_id, c.label, coalesce(e.plate, ''), NULL
    FROM cost_entry e JOIN cost_category c ON c.code = e.category WHERE e.supplier_id IS NULL AND e.reverses_id IS NULL AND ${COUNTED('e')} AND NOT ${UNDONE('e')} AND e.bill_date BETWEEN $1::date AND $2::date AND NOT EXISTS (SELECT 1 FROM cash_box_cost k WHERE k.entry_id = e.id) AND NOT EXISTS (SELECT 1 FROM service_month m WHERE m.cost_entry_id = e.id)
  UNION ALL SELECT 'pay', 'f' || f.id, -f.total::float, to_char(f.made_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD'), NULL, 'Salary bank file ' || f.file_no || ' of ' || to_char(r.month, 'FMMonth YYYY'), f.people || CASE WHEN f.people = 1 THEN ' driver' ELSE ' drivers' END, NULL
    FROM bank_file f JOIN pay_run r ON r.id = f.run_id WHERE (f.made_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date AND NOT EXISTS (SELECT 1 FROM bank_file g WHERE g.run_id = f.run_id AND g.file_no > f.file_no AND g.who = 'everybody')
  UNION ALL SELECT 'cash', 'b' || b.id, (CASE WHEN b.kind = 'to_bank' THEN b.amount ELSE -b.amount END)::float, to_char(b.on_day, 'YYYY-MM-DD'), CASE WHEN b.box <> 'office' THEN b.box END, CASE WHEN b.kind = 'to_bank' THEN 'Cash the office took to the bank' ELSE 'Cash taken out of the bank for the office' END, 'line ' || b.id || ' of the cash box', NULL
    FROM cash_box_move b WHERE (b.kind = 'to_bank' OR b.from_bank) AND b.undone_by IS NULL AND b.on_day BETWEEN $1::date AND $2::date
  UNION ALL SELECT 'cash', 'l' || l.id, abs(l.amount)::float, to_char(l.effective_on, 'YYYY-MM-DD'), NULL, 'A driver\u2019s cash, put into the bank', 'entry ' || l.id, NULL
    FROM driver_ledger_standing l WHERE l.settles_via = 'bank' AND l.type_code IN ('cash_deposit', 'repayment') AND l.effective_on BETWEEN $1::date AND $2::date
  UNION ALL SELECT 'recovered', m.id::text, m.amount::float, to_char(m.received_on, 'YYYY-MM-DD'), NULL, 'case ' || m.case_id, m.bank_ref, NULL
    FROM unbooked_money m WHERE m.kind = 'received' AND m.way = 'bank' AND m.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM unbooked_money u WHERE u.reverses_id = m.id) AND m.received_on BETWEEN $1::date AND $2::date) x
  UNION ALL SELECT 'pay', 'l' || l.id, -abs(l.amount)::float, to_char(l.effective_on, 'YYYY-MM-DD'), NULL, 'Paid to a driver', 'entry ' || l.id, NULL,
      (SELECT array_agg(fp.file_id) FROM pay_run_person rp JOIN bank_file_person fp ON fp.run_person_id = rp.id WHERE rp.paid_entry_id = l.id)
    FROM driver_ledger_standing l WHERE l.settles_via = 'bank' AND l.type_code IN ('pay_out', 'cash_advance', 'salary_advance', 'charging_advance', 'refund', 'reimbursement') AND l.effective_on BETWEEN $1::date AND $2::date
  UNION ALL SELECT 'pay', 's' || s.id, -s.paid::float, to_char(s.paid_on, 'YYYY-MM-DD'), NULL, 'End of service paid to a driver', 'line ' || s.id || ' of End of service', NULL, NULL
    FROM service_payment s WHERE s.approved_by IS NOT NULL AND s.undone_by IS NULL AND s.paid_on BETWEEN $1::date AND $2::date`;
const wordsFor = (r, nameOf) => {
  const f = r.fleet_id ? `, ${nameOf(r.fleet_id)}` : '';
  if (r.kind === 'payout') return `${PLATFORM[r.what] || r.what} settlement${f}`;
  if (r.kind === 'card') return `Card machines, ${r.what === r.more ? r.what : `${r.what} to ${r.more}`}${f}`;
  if (r.kind === 'hotel') return `Hotel payment for ${r.more} ${Number(r.more) === 1 ? 'booking' : 'bookings'}${r.what ? `, ${r.what}` : ''}`;
  if (r.kind === 'supplier') return `Payment to ${r.what}${r.more ? `, ${r.more}` : ''}`;
  if (r.kind === 'recovered') return `Recovered trip, ${r.what}`;
  return `${r.what}${r.more ? `, ${r.more}` : ''}${f}`;
};
async function registerOf(q, from, to) {
  const nameOf = await fleetNames(q); const rows = await q(registerSql(), [from, to]);
  return rows.filter((r) => r.amount).map((r) => ({ kind: r.kind, target: r.target, amount: r2(r.amount), on: r.on, fleet_id: r.fleet_id, platform: r.kind === 'payout' ? r.what : null, words: wordsFor(r, nameOf), ...(r.files?.length ? { files: r.files.map(Number) } : {}) }));
}
/* Rows of ours that a line can still be. A row matched already is not one of
   them, nor is the pay of a driver whose bank file was seen, nor a bank file
   when the bank showed one of its drivers by himself. */
export function freeOf(regs, held) {
  const taken = new Set(held.map((m) => `${m.kind}|${m.target}`)); const paid = payoutMatches(held, regs.filter((r) => r.kind === 'payout'));
  const one = new Set(regs.filter((r) => r.files && taken.has(`pay|${r.target}`)).flatMap((r) => r.files));
  return regs.filter((r) => !taken.has(`${r.kind}|${r.target}`) && !(r.kind === 'payout' && paid.has(r.target)) && !r.files?.some((f) => taken.has(`pay|f${f}`)) && !(r.kind === 'pay' && r.target[0] === 'f' && one.has(Number(r.target.slice(1)))));
}
const standingSql = `SELECT m.id, m.line_id, m.kind, m.target, m.said_amount::float AS said_amount, to_char(m.said_on, 'YYYY-MM-DD') AS said_on, m.words, m.how, m.why, m.by_whom, to_char(m.at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS matched_on,
     (CASE WHEN n.n = 1 THEN l.amount ELSE m.said_amount + CASE WHEN m.part = n.first THEN l.amount - n.said ELSE 0 END END)::float AS amount, l.amount::float AS line_amount, to_char(l.booked_on, 'YYYY-MM-DD') AS booked_on, l.account_id
   FROM bank_match m JOIN bank_line l ON l.id = m.line_id JOIN LATERAL (SELECT count(*) AS n, sum(x.said_amount) AS said, min(x.part) AS first FROM bank_match x WHERE x.line_id = m.line_id AND x.undone_at IS NULL) n ON true WHERE m.undone_at IS NULL`;
/* `amount` above is what the bank shows for THAT row: the line itself when it
   is one row, and otherwise what we said for it, with a difference that was
   explained on the first of them. The parts always add up to the line. */

/* BOLT LISTS A SETTLEMENT TWICE IN ITS LIFE: first as the day its balance fell,
   and days later as a settlement with an id of its own (ALL_PAYOUTS in
   api/payout_routes.js). A match made on the first name must still hold under
   the second, so it is found again by platform, fleet, amount and day. ONLY
   for a target that is such a day (":ledger:"): Uber's and Yango's ids do not
   change, and a payout of theirs that was withdrawn must not hand its match to
   another of the same amount. */
export function payoutMatches(matches, payouts) {
  const by = new Map(); const left = [];
  const keys = new Set(payouts.map((p) => p.target));
  for (const m of matches) if (m.kind === 'payout') { if (keys.has(m.target)) by.set(m.target, m); else if (m.target.includes(':ledger:')) left.push(m); }
  for (const m of left) {
    const head = m.target.split(':').slice(0, 2).join(':');
    const p = payouts.find((x) => !by.has(x.target) && x.target.startsWith(`${head}:`) && Math.abs(x.amount - (m.said_amount || 0)) < 0.005 && Math.abs(gap(m.said_on, x.on)) <= 2);
    if (p) by.set(p.target, m);
  }
  return by;
}
/** The bank line a cost is matched to, if any: it is not undone from under it. */
export const costAtBank = async (tq, entryId) => (await tq(`${standingSql} AND m.kind IN ('cost', 'pay') AND m.target = $1::text`, [String(entryId)]))[0] || null;
/** For Settlements received: which of these rows the bank shows, and how far
    the loaded statements reach for each fleet. */
export async function bankHas(q, rows) {
  const read = await q(`SELECT s.account_id, a.fleet_id, to_char(s.covers_from, 'YYYY-MM-DD') AS a, to_char(s.covers_to, 'YYYY-MM-DD') AS b FROM bank_statement s JOIN bank_account a ON a.id = s.account_id WHERE s.status = 'ok'`);
  if (!read.length) return { statements: 0, of: () => null };
  const matches = await q(`${standingSql} AND m.kind = 'payout'`); const names = new Map((await q(`SELECT id, name FROM bank_account`)).map((a) => [String(a.id), a.name]));
  const found = payoutMatches(matches, rows.map((r) => ({ target: `${r.platform}:${r.fleet_id}:${r.payout_ext_id}`, amount: Number(r.amount), on: r.on })));
  return { statements: read.length, of: (r) => {
    const m = found.get(`${r.platform}:${r.fleet_id}:${r.payout_ext_id}`);
    if (m) return { has: true, on: m.booked_on, amount: m.amount, account: names.get(String(m.account_id)) || null, difference: r2(m.amount - Number(r.amount)) };
    const seen = read.some((s) => (!s.fleet_id || s.fleet_id === r.fleet_id) && s.a <= r.on && s.b >= plus(r.on, 1));
    return { has: false, looked: seen };
  } };
}

/** Lines with no match, each with what it may be. The pay of a driver who is in
    a bank file is not suggested by itself: the bank shows the file. */
export function propose(lines, all, accounts) {
  const regs = all.filter((r) => !r.files);
  const fits = (l, r) => {
    const f = accounts.get(String(l.account_id))?.fleet_id; if (f && r.fleet_id && r.fleet_id !== f) return false;
    const [a, b] = DAYS[r.kind]; const d = gap(r.on, l.booked_on); return Math.sign(l.amount) === Math.sign(r.amount) && d >= a && d <= b;
  };
  /* By amount first. Each line was compared with every row of ours, and each
     comparison read two dates: a year of statements took the page minutes. */
  const cents = (n) => Math.round(n * 100); const byAmount = new Map(); for (const r of regs) { const k = cents(r.amount); if (byAmount.has(k)) byAmount.get(k).push(r); else byAmount.set(k, [r]); }
  const nears = regs.filter((r) => ['payout', 'card', 'hotel', 'supplier'].includes(r.kind)).sort((x, y) => x.amount - y.amount);
  /* Rows of ours whose amount could be within the rule below: the first at or
     above ±10 or 5% of theirs, found by halving. */
  const around = (v) => { const room = Math.max(10, Math.abs(v) * 0.06) + 0.01; let lo = 0; let hi = nears.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (nears[mid].amount < v - room) lo = mid + 1; else hi = mid; } const out = []; for (; lo < nears.length && nears[lo].amount <= v + room; lo += 1) out.push(nears[lo]); return out; };
  const same = lines.map((l) => (byAmount.get(cents(l.amount)) || []).filter((r) => fits(l, r)));
  const claims = new Map(); same.forEach((s) => s.forEach((r) => claims.set(r, (claims.get(r) || 0) + 1)));
  return lines.map((l, i) => {
    const s = same[i];
    if (s.length === 1 && claims.get(s[0]) === 1) return { ...l, suggestion: s[0], could_be: null };
    if (s.length) return { ...l, suggestion: null, could_be: { exact: s.length, words: s.length === 1 ? `${s[0].words}, but another line has the same amount` : `${s.length} rows on our side have this amount`, on: s[0].on, difference: 0 } };
    const near = around(l.amount).filter((r) => fits(l, r) && Math.abs(l.amount - r.amount) <= Math.max(10, Math.abs(r.amount) * 0.05)).sort((x, y) => Math.abs(l.amount - x.amount) - Math.abs(l.amount - y.amount))[0];
    return { ...l, suggestion: null, could_be: near ? { exact: 0, words: near.words, on: near.on, said: near.amount, difference: r2(Math.abs(l.amount) - Math.abs(near.amount)) } : null };
  });
}
const linesSql = `SELECT l.id, l.account_id, l.statement_id, l.line_no, to_char(l.booked_on, 'YYYY-MM-DD') AS booked_on, l.amount::float AS amount, l.reference, l.words, a.name AS account
    FROM bank_line l JOIN bank_statement s ON s.id = l.statement_id AND s.status = 'ok' JOIN bank_account a ON a.id = l.account_id`;

/** How the bank stands for one month: what the month's checklist reads. */
export async function bankMonth(q, month, today) {
  const last = monthEnd(month);
  const accounts = await q(`SELECT id, name FROM bank_account WHERE starts_on <= $2::date AND (retired_on IS NULL OR retired_on >= $1::date) ORDER BY id`, [month, last]);
  const st = await q(`SELECT account_id, to_char(covers_from, 'YYYY-MM-DD') AS a, to_char(covers_to, 'YYYY-MM-DD') AS b FROM bank_statement WHERE status = 'ok' AND covers_from <= $2::date AND covers_to >= $1::date ORDER BY covers_from`, [month, last]);
  const [n] = await q(`SELECT count(DISTINCT l.id)::int AS lines, count(DISTINCT m.line_id)::int AS matched FROM bank_line l JOIN bank_statement s ON s.id = l.statement_id AND s.status = 'ok' LEFT JOIN bank_match m ON m.line_id = l.id AND m.undone_at IS NULL WHERE l.booked_on BETWEEN $1::date AND $2::date`, [month, last]);
  const short = accounts.filter((a) => { let need = month; for (const s of st.filter((x) => String(x.account_id) === String(a.id))) if (s.a <= need) need = s.b >= need ? plus(s.b, 1) : need; return need <= last; });
  return { accounts: accounts.length, not_covered: short.map((a) => a.name), lines: n.lines, matched: n.matched, unmatched: n.lines - n.matched, today };
}

/** Rows that together are exactly the line, when there is one such set: two of
    a kind, or all of a kind on one day. More than one set is no answer. */
export function addsUp(amount, rows) {
  const c = (n) => Math.round(n * 100); const want = c(amount); const sets = [];
  if (rows.some((r) => c(r.amount) === want)) return null;
  const days = new Map(); for (const r of rows) { const k = `${r.kind}|${r.on}`; days.set(k, [...(days.get(k) || []), r]); }
  for (const l of days.values()) if (l.length > 2 && c(l.reduce((a, r) => a + r.amount, 0)) === want) sets.push(l);
  const by = new Map(); for (const r of rows) { const k = `${r.kind}|${c(r.amount)}`; for (const x of by.get(`${r.kind}|${want - c(r.amount)}`) || []) sets.push([x, r]); by.set(k, [...(by.get(k) || []), r]); if (sets.length > 3) break; }
  return sets.length === 1 ? sets[0].map((r) => ({ kind: r.kind, target: r.target })) : null;
}

export function bankBook(app, kit) {
  const { q, wrap, read, write, run, no, missing, clash, text, reason, day, aMonth, id, blank, aed, today, monthOf } = kit;
  const oneAtATime = (tq) => tq(`SELECT pg_advisory_xact_lock(hashtext('bank_book'))`);
  const accountsOf = (rq) => rq(`SELECT a.id, a.name, a.bank, a.fleet_id, a.last4, to_char(a.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(a.retired_on, 'YYYY-MM-DD') AS retired_on, (a.number_print IS NOT NULL) AS knows_number FROM bank_account a ORDER BY a.retired_at NULLS FIRST, a.id`);
  const openLines = async (rq) => rq(`${linesSql} LEFT JOIN bank_match m ON m.line_id = l.id AND m.undone_at IS NULL WHERE m.id IS NULL ORDER BY l.booked_on, l.account_id, l.line_no`);
  /* Every open line with its suggestion, over every month: a line of the 30th
     and a payout of the 1st are the same money, and a month's list alone would
     call a pair unique that is not. */
  const proposals = async (rq, accounts) => {
    const open = (await openLines(rq)).map((l) => ({ ...l, id: Number(l.id), amount: r2(l.amount) })); if (!open.length) return { open: [], regs: [] };
    const from = plus(open[0].booked_on, -60); const to = plus(open[open.length - 1].booked_on, 20); const [regs, held] = [await registerOf(rq, from, to), await rq(standingSql)];
    const free = freeOf(regs, held);
    return { open: propose(open, free, new Map(accounts.map((a) => [String(a.id), a]))), regs: free };
  };

  app.get('/api/costs/bank', read(async (req) => {
    const now = today(); const accounts = await accountsOf(q); const nameOf = await fleetNames(q);
    const st = await q(`SELECT s.id, s.account_id, a.name AS account, s.format, s.file_name, to_char(s.covers_from, 'YYYY-MM-DD') AS covers_from, to_char(s.covers_to, 'YYYY-MM-DD') AS covers_to, s.opening::float AS opening, s.closing::float AS closing,
        s.money_in::float AS money_in, s.money_out::float AS money_out, s.lines, s.status, s.why, s.loaded_by, to_char(s.loaded_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS loaded_on, s.withdrawn_by, s.withdrawn_why,
        (SELECT count(*)::int FROM bank_line l WHERE l.statement_id = s.id AND l.amount > 0) AS in_lines, (SELECT count(DISTINCT l.id)::int FROM bank_line l JOIN bank_match m ON m.line_id = l.id AND m.undone_at IS NULL WHERE l.statement_id = s.id) AS matched
       FROM bank_statement s JOIN bank_account a ON a.id = s.account_id ORDER BY s.covers_from DESC NULLS LAST, s.id DESC`);
    const good = st.filter((s) => s.status === 'ok'); const newest = good.map((s) => s.covers_to).sort().pop();
    const month = blank(req.query.month) ? monthOf(newest || plus(monthOf(now), -1)) : aMonth(req.query.month); const last = monthEnd(month);
    const only = blank(req.query.account) ? null : id(req.query.account, 'That account'); const mine = (x) => !only || String(x.account_id ?? x.id) === only;
    const { open } = await proposals(q, accounts); const here = open.filter((l) => mine(l) && l.booked_on >= month && l.booked_on <= last); const older = open.filter((l) => mine(l) && l.booked_on < month);
    const each = (await q(`SELECT l.id, l.account_id, a.name AS account, to_char(l.booked_on, 'YYYY-MM-DD') AS booked_on, l.amount::float AS amount, l.words, l.reference, m.id AS match_id, m.kind, m.target, m.said_amount::float AS said_amount, to_char(m.said_on, 'YYYY-MM-DD') AS said_on, m.words AS is, m.how, m.why, m.by_whom, to_char(m.at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS matched_on
        FROM bank_line l JOIN bank_match m ON m.line_id = l.id AND m.undone_at IS NULL JOIN bank_account a ON a.id = l.account_id JOIN bank_statement s ON s.id = l.statement_id AND s.status = 'ok'
       WHERE l.booked_on BETWEEN $1::date AND $2::date ORDER BY l.booked_on, l.line_no, l.id, m.part`, [month, last])).filter(mine)
      .map((m) => ({ ...m, id: Number(m.id), match_id: Number(m.match_id), account_id: Number(m.account_id) }));
    /* A row of ours that was undone somewhere else after a line was matched to
       it: the match still stands, and the page says that it needs a person. */
    const targets = each.filter((m) => m.target && m.kind !== 'payout'); if (targets.length) { const on = targets.map((m) => m.said_on).sort(); const alive = new Set((await registerOf(q, on[0], on.at(-1))).map((r) => `${r.kind}|${r.target}`)); for (const m of targets) if (!alive.has(`${m.kind}|${m.target}`)) m.gone = true; }
    /* One line of the bank is one line here, however many rows of ours it is. */
    const byLine = new Map(); for (const m of each) byLine.set(m.id, [...(byLine.get(m.id) || []), m]);
    const matched = [...byLine.values()].map((l) => { const m = l[0]; const said = l.some((x) => x.said_amount == null) ? null : r2(l.reduce((a, x) => a + x.said_amount, 0)); const kinds = new Set(l.map((x) => x.kind));
      return { ...m, said_amount: said, kind_label: kinds.size > 1 ? 'Several rows' : KIND[m.kind], is: l.length === 1 ? m.is : `${l.length} rows on our side: ${l.slice(0, 3).map((x) => x.is).join('; ')}${l.length > 3 ? `; and ${l.length - 3} more` : ''}`, gone: l.some((x) => x.gone) || undefined, difference: said == null ? null : r2(Math.abs(m.amount) - Math.abs(said)),
        parts: l.length > 1 ? l.map((x) => ({ match_id: x.match_id, kind: x.kind, kind_label: KIND[x.kind], target: x.target, said_amount: x.said_amount, said_on: x.said_on, is: x.is, gone: Boolean(x.gone) })) : null }; });
    const undone = await q(`SELECT m.id, to_char(l.booked_on, 'YYYY-MM-DD') AS booked_on, l.amount::float AS amount, m.words AS was, m.by_whom, m.undone_by, m.undone_why, to_char(m.undone_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS undone_on FROM bank_match m JOIN bank_line l ON l.id = m.line_id WHERE m.undone_at IS NOT NULL AND l.booked_on BETWEEN $1::date AND $2::date ORDER BY m.undone_at DESC LIMIT 50`, [month, last]);
    /* Where one statement stops and the next begins later. */
    const holes = []; for (const a of accounts) { const s = good.filter((x) => String(x.account_id) === String(a.id)).sort((x, y) => x.covers_from.localeCompare(y.covers_from)); for (let i = 1; i < s.length; i += 1) if (gap(s[i - 1].covers_to, s[i].covers_from) > 1) holes.push({ account_id: Number(a.id), account: a.name, from: plus(s[i - 1].covers_to, 1), to: plus(s[i].covers_from, -1), moved: r2(s[i].opening - s[i - 1].closing) }); }
    /* What each platform says it paid in the month, and what the bank shows for
       those same settlements. Only a matched line counts as shown. */
    const pays = (await registerOf(q, month, last)).filter((r) => ['payout', 'card'].includes(r.kind)); const held = await q(standingSql); const byP = payoutMatches(held, pays.filter((p) => p.kind === 'payout')); const byC = new Map(held.filter((m) => m.kind === 'card').map((m) => [m.target, m]));
    const groups = new Map();
    for (const p of pays) { const k = p.kind === 'card' ? 'card' : p.platform; const g = groups.get(k) || { key: k, label: k === 'card' ? 'Card machines' : PLATFORM[k] || k, said: 0, rows: 0, bank: 0, found: 0, said_found: 0 }; const m = p.kind === 'card' ? byC.get(p.target) : byP.get(p.target); g.said += p.amount; g.rows += 1; if (m) { g.bank += m.amount; g.found += 1; g.said_found += p.amount; } groups.set(k, g); }
    const [cash] = await q(`SELECT coalesce(sum(abs(amount)), 0)::float AS handed_in FROM driver_ledger_standing WHERE type_code = 'cash_deposit' AND coalesce(settles_via, 'cash') NOT IN ('bank', 'netted_against_pay') AND effective_on BETWEEN $1::date AND $2::date`, [month, last]);
    const [box] = await q(`SELECT coalesce(sum(m.amount), 0)::float AS taken FROM cash_box_move m WHERE m.kind = 'to_bank' AND ${MOVED('m')} AND m.on_day BETWEEN $1::date AND $2::date`, [month, last]);
    const months = []; for (let m = monthOf(now), i = 0; i < 14; i += 1) { months.push({ month: m, name: monthName(m), loaded: good.some((s) => s.covers_from <= monthEnd(m) && s.covers_to >= m) }); m = monthOf(plus(m, -1)); }
    const sug = here.filter((l) => l.suggestion); const none = here.filter((l) => !l.suggestion);
    return { today: now, month, month_name: monthName(month), months, account: only ? Number(only) : null, ever: good.length,
      accounts: accounts.map((a) => { const s = good.filter((x) => String(x.account_id) === String(a.id)); return { ...a, id: Number(a.id), fleet_name: a.fleet_id ? nameOf(a.fleet_id) : null, statements: s.length, covered_to: s.map((x) => x.covers_to).sort().pop() || null, open_lines: open.filter((l) => String(l.account_id) === String(a.id)).length }; }),
      statements: st.filter((s) => mine(s) && (s.status === 'refused' ? s.loaded_on >= plus(now, -30) : s.covers_from <= last && s.covers_to >= month)).map((s) => ({ ...s, id: Number(s.id), account_id: Number(s.account_id), format_label: FORMAT[s.format], out_lines: s.lines - s.in_lines })),
      lines: { total: here.length + matched.length, matched: matched.length, suggested: sug.length, none: none.length }, matched, suggested: sug, none, undone: undone.map((u) => ({ ...u, id: Number(u.id) })), older: { lines: older.length, from: older[0]?.booked_on || null }, holes,
      platforms: [...groups.values()].map((g) => ({ ...g, said: r2(g.said), bank: g.found ? r2(g.bank) : null, difference: g.found ? r2(g.bank - g.said_found) : null, said_found: undefined, not_found: g.rows - g.found })).sort((a, b) => b.said - a.said),
      cash: { handed_in: r2(cash.handed_in), taken: r2(box.taken), banked: r2(matched.filter((m) => m.kind === 'cash' && m.amount > 0).reduce((a, m) => a + m.amount, 0)) }, named: NAMED.map(([code, label]) => ({ code, label })), columns: BANK_FIELDS.map(({ key, label, need }) => ({ key, label, need })),
      fleets: (await q(`SELECT DISTINCT fleet_id AS id FROM vehicle WHERE fleet_id IS NOT NULL ORDER BY 1`)).map((f) => ({ id: f.id, name: nameOf(f.id) })) };
  }));

  /* What one line could be: the rows of our side near it in amount and day. */
  app.get('/api/costs/bank/line', read(async (req) => {
    const accounts = await accountsOf(q); const { open, regs } = await proposals(q, accounts); const l = open.find((x) => x.id === Number(id(req.query.id, 'That line'))); if (!l) missing('That line is already matched, or is not on a statement.');
    const f = accounts.find((a) => String(a.id) === String(l.account_id))?.fleet_id;
    const near = regs.filter((r) => Math.sign(r.amount) === Math.sign(l.amount) && Math.abs(gap(r.on, l.booked_on)) <= 60 && (!f || !r.fleet_id || r.fleet_id === f)).map((r) => ({ ...r, kind_label: KIND[r.kind], difference: r2(Math.abs(l.amount) - Math.abs(r.amount)), days: gap(r.on, l.booked_on) }));
    near.sort((a, b) => Math.abs(a.difference) - Math.abs(b.difference) || Math.abs(a.days) - Math.abs(b.days));
    return { line: l, choices: near.slice(0, 60), more: Math.max(0, near.length - 60), adds_up: addsUp(l.amount, near), named: NAMED.map(([code, label]) => ({ code, label })) };
  }));

  app.post('/api/costs/bank/account', write(async (tq, b, by) => {
    await oneAtATime(tq);
    if (!blank(b.retire)) {
      const [a] = await tq(`SELECT id, name, retired_at FROM bank_account WHERE id = $1::bigint FOR UPDATE`, [id(b.retire, 'That account')]); if (!a) missing('There is no such account.'); if (a.retired_at) clash(`${a.name} was already closed.`);
      const on = day(b.on, 'The day it closed'); await tq(`UPDATE bank_account SET retired_on = $2::date, retired_by = $3, retired_at = now() WHERE id = $1`, [a.id, on, by]);
      return { sentence: `${a.name} closed on ${on}. Statements are not asked for after that month, and its lines stay.` };
    }
    const name = text(b.name, 'The name', 80); const bank = text(b.bank, 'The bank', 80); if (!name) no('Give the account a name, like "Main account".'); if (!bank) no('Type the name of the bank.');
    const fleet = blank(b.fleet_id) ? null : String(b.fleet_id); if (fleet) { const [f] = await tq(`SELECT 1 AS x WHERE EXISTS (SELECT 1 FROM fleet WHERE id = $1) OR EXISTS (SELECT 1 FROM vehicle WHERE fleet_id = $1)`, [fleet]); if (!f) no('Choose the fleet, or both.'); }
    const number = blank(b.number) ? null : String(b.number); if (number && !accountPrint(number)) no('That account number is too short. Type the IBAN, or leave it empty.');
    const from = aMonth(b.starts_on);
    const [row] = await tq(`INSERT INTO bank_account (name, bank, fleet_id, last4, number_print, starts_on, added_by) VALUES ($1,$2,$3,$4,$5,$6::date,$7) RETURNING id`, [name, bank, fleet, number ? accountLast4(number) : null, number ? accountPrint(number) : null, from, by]);
    return { id: Number(row.id), sentence: `${name} at ${bank} is on the list. A statement is expected for every month from ${monthName(from)}.${number ? ` Only its last four characters are kept, ${accountLast4(number)}, and a file for another account will be refused.` : ' No number was typed, so a file for another account cannot be refused.'}` };
  }));

  /* THREE STEPS for a CSV or an Excel file (columns, reading, save) and two for
     the bank formats, which name their own columns. A check and a save run the
     same lines. The bytes come as the body and the rest in ?about=. */
  app.post('/api/costs/bank/statement', body, wrap((req, res) => {
    let b; try { b = JSON.parse(String(req.query.about || '{}')); } catch { b = {}; }
    return run(req, res, b, async (tq, _b, by, { dry, ip }) => {
      const bytes = Buffer.isBuffer(req.body) ? req.body : null; if (!bytes?.length) no('The file arrived empty. Choose the statement again.');
      const name = text(String(b.name || '').split(/[\\/]/).pop(), 'The file name', 200) || 'statement'; const f = formatOf(bytes); if (f.refused) no(f.refused);
      /* The lock comes before the look for the same file: with it after, a file
         sent twice at once was told that it overlaps itself (company_money_pg). */
      await oneAtATime(tq);
      const sha = fingerprint(bytes); const [held] = await tq(`SELECT id, file_name, loaded_by, to_char(loaded_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on FROM bank_statement WHERE file_sha256 = $1 AND status = 'ok'`, [sha]);
      if (held) clash(`This same file was loaded before: "${held.file_name}", by ${sayWho(held.loaded_by)} on ${held.on}.`, { duplicate_of: Number(held.id) });
      const file = { name, format: f.format, format_label: FORMAT[f.format] }; let got; let map = null;
      if (f.format === 'mt940') got = readMt940(bytes); else if (f.format === 'camt053') got = readCamt053(bytes); else {
        const t = openTable(bytes, { sheet: b.sheet || null }); if (t.refused) no(t.refused);
        Object.assign(file, { sheet: t.sheet, sheets: t.sheets, names: t.names, sample: t.sample, map: t.map, order_known: t.order_known, suggested: t.suggested ? { ...t.suggested, opening: t.suggested.opening == null ? null : t.suggested.opening / 100, closing: t.suggested.closing == null ? null : t.suggested.closing / 100 } : null });
        if (!b.map) return { step: 'columns', file };
        map = { header: t.map.header, order: b.map.order || t.map.order }; for (const c of BANK_FIELDS) if (!blank(b.map[c.key])) map[c.key] = Number(b.map[c.key]);
        const paper = (v) => (blank(v) ? null : amountOf(String(v)));
        got = readTableStatement(t.rows, map, { opening: paper(b.opening), closing: paper(b.closing), account: t.account, from: blank(b.covers_from) ? null : day(b.covers_from, 'The first day'), to: blank(b.covers_to) ? null : day(b.covers_to, 'The last day') });
      }
      const [a] = await tq(`SELECT id, name, number_print, last4, retired_at FROM bank_account WHERE id = $1::bigint`, [id(b.account_id, 'That account')]); if (!a) no('Choose the account the statement is for.');
      const m2 = (n) => r2(n / 100);
      const put = async (status, why) => Number((await tq(`INSERT INTO bank_statement (account_id, format, file_name, file_sha256, file_bytes, column_map, covers_from, covers_to, opening, closing, money_in, money_out, lines, status, why, loaded_by, loaded_ip)
          VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::date,$8::date,$9::numeric,$10::numeric,$11::numeric,$12::numeric,$13,$14,$15,$16,$17) RETURNING id`,
      [a.id, f.format, name, sha, bytes, map ? JSON.stringify(map) : null, got.from ?? null, got.to ?? null, got.opening == null ? null : m2(got.opening), got.closing == null ? null : m2(got.closing), got.in == null ? null : m2(got.in), got.out == null ? null : m2(got.out), got.lines?.length || 0, status, why, by, ip]))[0].id);
      /* A refused file is kept with its reason when somebody meant to save it,
         and nothing in it is used. */
      const refuse = async (why, step = 'read') => { if (!dry) return { refused_id: await put('refused', why), refused: why }; return no(why, { file, step }); };
      if (got.refused) return refuse(got.refused, map ? 'columns' : 'read');
      /* The number in the file against the one typed for this account, and
         against every other account's: an account with no number took any file,
         also one that names another account on this same list. */
      const is = got.account ? sameAccount(got.account, a.number_print, a.last4) : null; const ends = got.account ? accountLast4(got.account) || got.account.slice(-4) : null;
      if (got.account && is !== 'number') {
        const other = (await tq(`SELECT id, name, number_print, last4 FROM bank_account WHERE id <> $1 AND number_print IS NOT NULL`, [a.id])).find((o) => sameAccount(got.account, o.number_print, o.last4) === 'number');
        if (other) return refuse(`This file is for ${other.name}: it names that account's number. Choose ${other.name} and load it again. Nothing was kept.`);
        if (a.number_print && !is) return refuse(`This file is for an account that ends in ${ends}. ${a.name} ends in ${a.last4}. Nothing was kept.`);
      }
      if (got.to >= today()) return refuse(`The statement runs to ${got.to}. A day that is not over can still move, so load it up to yesterday.`);
      const near = await tq(`SELECT id, file_name, to_char(covers_from, 'YYYY-MM-DD') AS a, to_char(covers_to, 'YYYY-MM-DD') AS b, opening::float AS opening, closing::float AS closing FROM bank_statement WHERE account_id = $1 AND status = 'ok' ORDER BY covers_from`, [a.id]);
      /* An MT940 opening balance is dated the evening before, by the rule. A bank
         that dates it the first day itself is seen from the statement before,
         when that one ends the day before with the same balance. */
      if (got.opens_on && near.some((s) => plus(s.b, 1) === got.opens_on && r2(s.closing) === m2(got.opening))) got.from = got.opens_on;
      const over = near.find((s) => s.a <= got.to && s.b >= got.from);
      if (over) return refuse(`${got.from} to ${got.to} overlaps "${over.file_name}", which covers ${over.a} to ${over.b}. A day is never read twice: load a statement for the days that are missing.`);
      const prev = near.find((s) => plus(s.b, 1) === got.from); const next = near.find((s) => plus(got.to, 1) === s.a);
      if (prev && r2(prev.closing) !== m2(got.opening)) return refuse(`It opens with ${aed(m2(got.opening))} and the statement before it closed with ${aed(prev.closing)}. They must be the same.`);
      if (next && r2(next.opening) !== m2(got.closing)) return refuse(`It closes with ${aed(m2(got.closing))} and the statement after it opens with ${aed(next.opening)}. They must be the same.`);
      const reading = { from: got.from, to: got.to, opening: m2(got.opening), closing: m2(got.closing), money_in: m2(got.in), money_out: m2(got.out), in_lines: got.lines.filter((l) => l.fils > 0).length, out_lines: got.lines.filter((l) => l.fils < 0).length, lines: got.lines.length, pending: got.pending || 0, skipped: got.skipped || 0,
        account_last4: ends, account_known: is === 'number', account_by_last4: is === 'last4', sample: got.lines.slice(0, 5).map((l) => ({ day: l.day, amount: m2(l.fils), words: l.words })) };
      if (b.step === 'read') return { step: 'read', file, reading };
      const sid = await put('ok', null); const L = got.lines;
      await tq(`INSERT INTO bank_line (statement_id, account_id, line_no, booked_on, value_on, amount, balance, reference, words) SELECT $1, $2, x.n, x.d::date, x.v::date, x.a, x.b, x.r, x.w
          FROM unnest($3::int[], $4::text[], $5::text[], $6::numeric[], $7::numeric[], $8::text[], $9::text[]) AS x(n, d, v, a, b, r, w)`,
      [sid, a.id, L.map((l) => l.line_no), L.map((l) => l.day), L.map((l) => l.value || null), L.map((l) => l.fils / 100), L.map((l) => (l.balance == null ? null : l.balance / 100)), L.map((l) => l.reference), L.map((l) => l.words)]);
      return { step: 'done', id: dry ? null : sid, file, reading, sentence: `${a.name}, ${got.from} to ${got.to}: ${L.length} ${L.length === 1 ? 'line' : 'lines'}. It opens with ${aed(m2(got.opening))}, ${aed(m2(got.in))} came in, ${aed(m2(got.out))} went out, and it closes with ${aed(m2(got.closing))}, as the bank printed.` };
    });
  }));
  app.post('/api/costs/bank/statement/withdraw', write(async (tq, b, by) => {
    await oneAtATime(tq);
    const [s] = await tq(`SELECT id, file_name, status FROM bank_statement WHERE id = $1::bigint FOR UPDATE`, [id(b.id, 'That statement')]); if (!s) missing('There is no such statement.'); if (s.status !== 'ok') clash('That statement is not in use.');
    const why = reason(b.why, 'Say why it is taken out.');
    const gone = await tq(`UPDATE bank_match m SET undone_by = $2, undone_at = now(), undone_why = $3 FROM bank_line l WHERE l.id = m.line_id AND l.statement_id = $1 AND m.undone_at IS NULL RETURNING m.id`, [s.id, by, `The statement was taken out: ${why}`]);
    await tq(`UPDATE bank_statement SET status = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdrawn_why = $3 WHERE id = $1`, [s.id, by, why]);
    return { id: Number(s.id), matches: gone.length, sentence: `"${s.file_name}" is taken out, and its lines are in no total.${gone.length ? ` ${gone.length} ${gone.length === 1 ? 'match is' : 'matches are'} undone with it.` : ''}` };
  }));

  /* ── matching ──────────────────────────────────────────────────────── */
  app.post('/api/costs/bank/match', write(async (tq, b, by) => {
    await oneAtATime(tq);
    const want = (Array.isArray(b.matches) ? b.matches : []).filter((x) => x && typeof x === 'object'); if (!want.length) no('Choose at least one line.'); if (want.length > 500) no('That is more than 500 lines at once.');
    const accounts = await accountsOf(tq); const { open, regs } = await proposals(tq, accounts); const out = []; const usedL = new Set(); const usedR = new Set();
    for (const x of want) {
      const l = open.find((y) => y.id === Number(x.line_id)); if (!l) clash('That bank line is already matched, or is not on a statement. Load the page again.');
      if (usedL.has(l.id)) no('One line is there twice.'); usedL.add(l.id);
      if (Array.isArray(x.rows) && x.rows.length > 1) {
        if (x.rows.length > 300) no('That is more than 300 rows for one line.');
        const rows = x.rows.map((y) => { const r = regs.find((z) => z.kind === String(y?.kind) && z.target === String(y?.target)); if (!r) clash('One of those rows is already matched to another line, or it was undone. Load the page again.'); if (usedR.has(r)) clash(`${cap1(r.words)} is chosen twice.`); usedR.add(r); return r; });
        const wrong = rows.find((r) => Math.sign(r.amount) !== Math.sign(l.amount)); if (wrong) no(`The bank line is money ${l.amount > 0 ? 'in' : 'out'} and ${wrong.words} is money ${wrong.amount > 0 ? 'in' : 'out'}.`);
        const f = rows.find((r) => r.target?.[0] === 'f' && r.kind === 'pay'); if (f && rows.some((r) => r.files?.includes(Number(f.target.slice(1))))) clash(`${cap1(f.words)} already has one of those payments in it. Choose the file or the driver, not both.`);
        const said = r2(rows.reduce((a, r) => a + r.amount, 0)); const diff = r2(Math.abs(l.amount) - Math.abs(said));
        if (diff !== 0 && (blank(x.why) || String(x.why).trim().length < 3)) clash(`The bank shows ${aed(Math.abs(l.amount))} and the ${rows.length} rows add up to ${aed(Math.abs(said))}: ${aed(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}. Choose the rows that are missing, or say why they are the same money.`, { ask_why: true, difference: diff });
        rows.forEach((r, i) => out.push({ l, part: i + 1, of: rows.length, kind: r.kind, target: r.target, said: r.amount, on: r.on, words: r.words, how: 'person', why: text(x.why, 'The reason') })); continue;
      }
      if (Array.isArray(x.rows) && x.rows.length === 1) Object.assign(x, { kind: x.rows[0]?.kind, target: x.rows[0]?.target });
      const kind = String(x.kind || ''); if (!KIND[kind]) no('Say what the line is.');
      if (blank(x.target)) {
        if (!['named', 'cash'].includes(kind)) no('Choose the row on our side that this line is.');
        if (kind === 'cash' && l.amount < 0) no('Cash put into the bank is money in. This line is money out.');
        const label = kind === 'cash' ? 'Cash put into the bank' : NAMED.find(([c]) => c === x.named)?.[1]; if (!label) no('Choose what the line is from the list.');
        out.push({ l, kind, target: null, said: null, on: null, words: label, how: 'person', why: reason(x.why, 'Say in a few words what this money is.') }); continue;
      }
      const r = regs.find((y) => y.kind === kind && y.target === String(x.target)); if (!r) clash('That row is already matched to another line, or it was undone. Load the page again.');
      if (usedR.has(r)) clash(`${cap1(r.words)} is chosen for two lines. One line, one match.`); usedR.add(r);
      if (Math.sign(r.amount) !== Math.sign(l.amount)) no(`The bank line is money ${l.amount > 0 ? 'in' : 'out'} and ${r.words} is money ${r.amount > 0 ? 'in' : 'out'}.`);
      const as = l.suggestion && l.suggestion.kind === r.kind && l.suggestion.target === r.target; const diff = r2(Math.abs(l.amount) - Math.abs(r.amount));
      if (b.suggested === true && !as) clash('One of the suggestions no longer stands. Load the page again.');
      if (diff !== 0 && (blank(x.why) || String(x.why).trim().length < 3)) clash(`The bank shows ${aed(Math.abs(l.amount))} and ${r.words} says ${aed(Math.abs(r.amount))}: ${aed(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}. Say why they are the same money.`, { ask_why: true, difference: diff });
      out.push({ l, kind, target: r.target, said: r.amount, on: r.on, words: r.words, how: as ? 'suggested' : 'person', why: text(x.why, 'The reason') });
    }
    for (const m of out) await tq(`INSERT INTO bank_match (line_id, kind, target, said_amount, said_on, words, how, why, by_whom, part) VALUES ($1,$2,$3,$4::numeric,$5::date,$6,$7,$8,$9,$10)`, [m.l.id, m.kind, m.target, m.said, m.on, m.words, m.how, m.why, by, m.part || 1]);
    if (usedL.size === 1 && out.length > 1) return { matched: 1, rows: out.length, sentence: `The line of ${out[0].l.booked_on}, ${aed(Math.abs(out[0].l.amount))} ${out[0].l.amount > 0 ? 'in' : 'out'}, is ${out.length} rows on our side: ${out.slice(0, 4).map((m) => `${m.words}, ${aed(Math.abs(m.said))}`).join('; ')}${out.length > 4 ? `; and ${out.length - 4} more` : ''}.` };
    return { matched: usedL.size, sentence: out.length === 1 ? `The line of ${out[0].l.booked_on}, ${aed(Math.abs(out[0].l.amount))} ${out[0].l.amount > 0 ? 'in' : 'out'}, is ${out[0].words}.` : `${usedL.size} lines are matched.` };
  }));
  app.post('/api/costs/bank/unmatch', write(async (tq, b, by) => {
    await oneAtATime(tq); const why = reason(b.why, 'Say why the match is undone.');
    const gone = await tq(`UPDATE bank_match SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE line_id = $1::bigint AND undone_at IS NULL RETURNING id, words`, [id(b.line_id, 'That line'), by, why]); const m = gone[0]; if (!m) missing('That line has no match.');
    return { id: Number(m.id), rows: gone.length, sentence: gone.length > 1 ? `The line is no longer those ${gone.length} rows. It is on the list of lines with no match again, the ${gone.length} rows can be matched again, and the old match is kept in the history.` : `The line is no longer "${m.words}". It is on the list of lines with no match again, and the old match is kept in the history.` };
  }));
}

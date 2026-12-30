/* CLOSING A MONTH.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 9, COMPANY-SYSTEM-PLAN 4.10.

   WHAT WAS HERE. One person could close a month as soon as no cost was
   missing (Stage 3). Nobody looked at the bank, the unauthorized trips or the
   garage first, no second person was asked, and nothing kept what the month
   said on the day it closed: a restatement from Uber in January changed
   November's profit and no page would have told anybody.

   THE CHECKS. Each one reads its own page's figures. Nobody ticks a box. There
   are two kinds:
     · a COST that is missing cannot be left. It is recorded, or set aside with a
       reason on What is missing, one thing at a time. Operating Profit is made
       of these lines, and it is never shown from a part;
     · any other check that is not met can be left as it is by a named person,
       with a reason. Both are printed on the closed month.
   What the app does not keep at all (the office's cash box) is said and is not
   counted as a check: nobody can pass it and nobody can fail it here.

   TWO PEOPLE. One asks for the month to be closed and another closes it. The
   database refuses the same name twice (period_close_ask).

   THE FIGURES AS THEY STOOD. Closing keeps the whole Income Statement of the
   month, its checks, what was owed to every supplier and what every hotel owed
   us, in the same
   transaction that locks the month. Afterwards the month is worked out again
   from what is recorded, as every page does, and set beside what was kept:
   changesOf() lists every line that differs and what arrived late. Every page
   shows the figure of today, so there is one Net Revenue and not two, and the
   closed one is shown here and in the accountant's file. */
import { makeIncomeStatement } from './where_money_routes.js';
import { closedMonths, holdToClose, closedSentence, monthEnd, monthName } from './period_lock.js';
import { sayWho, COUNTED, UNDONE } from './cost_statement.js';
import { payeesOf, PAY_WAITS } from './supplier_book.js';
import { bankMonth } from './bank_book.js';
import { boxCounted, MOVE_WAITS } from './cash_box.js';
import { NO_COST_YET } from './cashbox_routes.js';
import { OPEN_ASK } from './ledger_ask.js';
import { TAKEN, TAKEN_OPEN } from './cash_taken.js';
import { TRIP_RUN_SQL } from './run_kinds.js';
import { accountantFile, READERS } from './accountant_file.js';
import { packOf, hotelsOn } from './monthly_pack.js';
import { exportStamp, stampWorkbook } from './access/watermark.js';
import { T } from './public/terms.js';
import { refuseOwn } from './access/actor.js';
import { COMPLETED_SQL } from './income_sql.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const f2 = (n) => r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const some = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const PLATFORM = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'the hotel bookings' };
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

/* A label is a finished statement ("Salik is all in"), so a sentence that lists
   what is NOT done read as its opposite. In a sentence the check has this name. */
export const SHORT = Object.freeze({ trips: 'Trips and fares', statements: 'Platform statements', charging: 'Charging', salik: 'Salik', unbooked: 'Unauthorized trips', pay: 'Driver pay', cars: 'Vehicle costs', garage: 'Garage visits', suppliers: 'Supplier bills', office: 'Office and bank costs', cashbox: 'Office cash', bank: 'Bank' });

/** The lines of a statement in the order it is read, each with its figure. */
export function linesOf(d) {
  const c = Object.fromEntries((d.cost_of_revenue?.lines || []).map((l) => [l.key, l])); const o = Object.fromEntries((d.operating_costs?.lines || []).map((l) => [l.key, l]));
  const L = (key, label, x, kind = 'line') => ({ key, label, value: x?.value ?? null, why: x?.value == null ? x?.absent_reason || null : x?.estimate_reason || x?.note || null, kind, ...(x?.estimate ? { estimate: true } : {}), incomplete: Boolean(x?.incomplete), at_most: Boolean(x?.at_most), at_least: Boolean(x?.at_least) });
  const V = (key, label, value, why = null, kind = 'line') => ({ key, label, value: value ?? null, why, kind, incomplete: false });
  return [V('gross_revenue', T.GROSS_REVENUE, d.gross_revenue), V('platform_commission', T.PLATFORM_COMMISSION, d.platform_commission), V('tips', T.TIPS, d.tips, d.tips == null ? 'no platform reports it for this month' : null),
    V('tolls', T.TOLLS, d.tolls, d.tolls == null ? 'the platforms put it inside refunds for this month' : null), V('refunds', T.REFUNDS, d.refunds), { ...V('net_revenue', T.NET_REVENUE, d.net_revenue, d.net_revenue_absent_reason || d.net_revenue_open || null, 'total'), ...(d.net_revenue != null && d.net_revenue_open ? { estimate: true } : {}) },
    ...(d.investors ? [L('investor_fees', T.INVESTOR_FEES, d.investors.fees)] : []), ...(d.recovered_trips ? [L('recovered_trips', T.RECOVERED_TRIPS, d.recovered_trips)] : []),
    L('charging', T.CHARGING_COST, c.charging), L('driver_pay', T.DRIVER_PAY, c.driver_pay), L('salik_paid', T.SALIK_PAID, c.salik_paid), L('gross_profit', T.GROSS_PROFIT, d.gross_profit, 'total'),
    L('vehicle', T.CAR_COSTS, o.vehicle), L('employment', T.EMPLOYMENT_COSTS, o.employment), L('fees', T.FEE_COSTS, o.fees), L('office', T.OFFICE_COSTS, o.office),
    /* Only a month in which a car was sold has this line (api/car_sales.js). */
    ...(o.car_sales ? [L('car_sales', T.CAR_SALES, o.car_sales)] : []), L('operating_profit', T.OPERATING_PROFIT, d.operating_profit, 'total')];
}
/** What differs between the month as it was closed and the month today. */
export function changesOf(was, now) {
  const a = linesOf(was); const b = new Map(linesOf(now).map((l) => [l.key, l])); const out = [];
  for (const l of a) { const n = b.get(l.key); b.delete(l.key); const x = l.value; const y = n?.value ?? null; if (x == null && y == null) continue; if (x == null || y == null || Math.abs(x - y) >= 0.005) out.push({ key: l.key, label: l.label, was: x, now: y, by: x == null || y == null ? null : r2(y - x) }); }
  for (const n of b.values()) if (n.value != null) out.push({ key: n.key, label: n.label, was: null, now: n.value, by: null });
  return out;
}
const lastSnapshot = async (q, month) => (await q(`SELECT s.id, s.statement, s.checks, s.suppliers, s.hotels, to_char(s.taken_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS taken_at, e.by_whom, a.asked_by
     FROM period_snapshot s JOIN period_lock_event e ON e.id = s.event_id LEFT JOIN LATERAL (SELECT asked_by FROM period_close_ask k WHERE k.month = s.month AND k.ended_as = 'closed' AND k.ended_at <= s.taken_at ORDER BY k.id DESC LIMIT 1) a ON true
    WHERE s.month = $1::date ORDER BY s.id DESC LIMIT 1`, [month]))[0] || null;
/* A bill for the month that came after it closed is in the next open month and
   says which month it belongs to (bookDays in api/cost_routes.js). Only one that
   counts is "counted in a later month": a bill that still waited for a second
   person, and one that was undone, were in this figure until the review. */
const lateBills = async (q, month) => { const [r] = await q(`SELECT count(*)::int AS n, coalesce(sum(gross), 0)::float AS gross FROM cost_entry e WHERE e.late_for = $1::date AND e.reverses_id IS NULL AND ${COUNTED('e')} AND NOT ${UNDONE('e')}`, [month]); return { bills: r.n, amount: r2(r.gross) }; };

/** For the Income Statement of exactly one closed month; null for any other. */
export async function closedMonthOf(q, from, to, live) {
  if (!/-01$/.test(from) || monthEnd(from) !== to || !(await closedMonths(q)).some((c) => c.month === from)) return null;
  const s = await lastSnapshot(q, from); if (!s) return { month: from, name: monthName(from), kept: false };
  const kept = linesOf(s.statement); const pick = (k) => kept.find((l) => l.key === k)?.value ?? null; const est = kept.find((l) => l.key === 'gross_profit' && l.estimate);
  return { month: from, name: monthName(from), kept: true, closed_by: s.by_whom, asked_by: s.asked_by, closed_at: s.taken_at, net_revenue: pick('net_revenue'), gross_profit: pick('gross_profit'), operating_profit: pick('operating_profit'), ...(est ? { estimate_reason: est.why } : {}), changes: changesOf(s.statement, live), late: await lateBills(q, from) };
}

/** The checklist. `m` is what What is missing says for the month. */
export async function checksOf(q, month, { m, statement, today }) {
  const last = monthEnd(month); const out = [];
  const add = (key, label, whose, href, open, says, { leave = true, count = null, must = null } = {}) => out.push({ key, label, short: SHORT[key] || label, whose, href, state: open ? 'open' : 'done', says, count, may_leave: open ? leave : false, ...(open && !leave && must ? { must } : {}) });
  /* Read by the app: every platform that carried a trip in the month must have
     been read again after its last day, or a trip of the 30th can be missing. */
  const seen = await q(`SELECT DISTINCT t.platform FROM trip t WHERE t.platform <> 'fms' AND ${COMPLETED_SQL('t.status')} AND t.requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND t.requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`, [month, last]);
  /* A run that is `partial` counts when it did read the last day: one of its
     windows covers it and came back. A run of 2 December that read 20 to 26
     November and was refused the days after was "read after the last day of the
     month" (found 2026-12-29). Yango lists no window for its trips and is partial
     for as long as its console refuses us (docs/COVERAGE.md, Runs). */
  const runs = new Map((await q(`SELECT source, max(finished_at) > (($1::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai') AS after FROM collection_run WHERE (status = 'ok' OR status = 'partial' AND (source = 'yango' OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(detail) = 'array' THEN detail ELSE '[]'::jsonb END) w
      WHERE w->>'error' IS NULL AND coalesce(w->>'kind', '') <> 'alerts' AND left(w->>'from', 10) <= $2::text AND left(w->>'to', 10) >= $2::text))) AND ${TRIP_RUN_SQL} GROUP BY 1`, [last, last])).map((r) => [r.source, r.after]));
  const unread = seen.map((s) => s.platform).filter((p) => !runs.get(p));
  add('trips', 'All trips and fares collected', 'The app', 'sources', !seen.length || unread.length, !seen.length ? 'No trip is held for this month.' : unread.length ? `${list(unread.map((p) => PLATFORM[p] || p))} ${unread.length === 1 ? 'was' : 'were'} not read after the last day of the month.` : `${list(seen.map((s) => PLATFORM[s.platform] || s.platform))} ${seen.length === 1 ? 'was' : 'were'} read after the last day of the month.`);
  const net = statement.net_revenue;
  add('statements', 'Platform statements received', 'The app', 'reconcile', net == null || Boolean(statement.net_revenue_open), net == null ? `${T.NET_REVENUE} is not measured: ${statement.net_revenue_absent_reason}.` : statement.net_revenue_open ? `${statement.net_revenue_open[0].toUpperCase()}${statement.net_revenue_open.slice(1)}.` : `${T.NET_REVENUE} is AED ${f2(net)}, from the platforms\u2019 own statements.`);
  const items = m.items; const of = (f) => items.filter(f); const n = (l) => l.reduce((a, i) => a + (i.count || 1), 0);
  const cost = (key, label, whose, got, done) => add(key, label, whose, `missing?month=${month}`, got.length > 0, got.length ? `${some(n(got), 'thing')} missing: ${got.slice(0, 2).map((i) => i.text).join('; ')}${got.length > 2 ? '; and more' : ''}.` : done, { leave: false, count: n(got) || null });
  const val = (k) => linesOf(statement).find((l) => l.key === k)?.value; const amt = (k) => (val(k) == null ? 'Nothing is recorded, or it was set aside with a reason.' : `${linesOf(statement).find((l) => l.key === k).at_most ? 'At most ' : ''}AED ${f2(Math.abs(val(k)))}.`);
  cost('charging', 'Charging is all in', 'Finance', of((i) => i.line === 'charging'), amt('charging'));
  cost('salik', 'Salik is all in', 'Finance', of((i) => i.line === 'salik_paid'), amt('salik_paid'));
  const [u] = await q(`SELECT count(*)::int AS cases, count(*) FILTER (WHERE status IN ('found', 'reviewed', 'asked', 'answered') OR choose_one)::int AS open FROM unbooked_case WHERE started_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND started_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`, [month, last]);
  add('unbooked', 'Unauthorized trips decided', 'Supervisors', 'to-review', u.open > 0, u.open ? `${u.open} of ${some(u.cases, 'case')} still ${u.open === 1 ? 'waits' : 'wait'} for a decision.` : u.cases ? `All ${some(u.cases, 'case')} are decided.` : 'No case was opened for this month.', { count: u.open || null });
  cost('pay', 'Driver pay is all in', 'Finance', of((i) => i.line === 'driver_pay'), amt('driver_pay'));
  /* The sale of a car stands under the car costs. Until this was here a month
     closed over a sale whose price still waited, and kept a profit without it. */
  cost('cars', 'Every working car has its costs', 'Fleet manager', of((i) => ['vehicle', 'employment', 'car_sales'].includes(i.line)), amt('vehicle'));
  /* A visit with no work line is a cost nobody knows, and the car costs are read
     from those lines: an invoice typed with its total alone is owed to the garage
     and counts in no month. So this one cannot be left either, like any other
     cost. A visit that cost nothing has a line of AED 0 (api/garage_routes.js). */
  /* And one that came after its own month closed is asked for by the next month:
     nothing else shows it, and an invoice of it is owed with its cost in no
     month (the review typed one for AED 500). It can be left with a reason,
     because a line dated in the closed month needs that month reopened. */
  const shut = (await closedMonths(q)).map((c) => c.month).filter((x) => x < month);
  const old = !shut.length ? [] : await q(`SELECT to_char(date_trunc('month', v.back_at AT TIME ZONE 'Asia/Dubai'), 'YYYY-MM-DD') AS month, count(*)::int AS n FROM garage_visit v WHERE v.voided_at IS NULL AND v.back_at < ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
      AND to_char(date_trunc('month', v.back_at AT TIME ZONE 'Asia/Dubai'), 'YYYY-MM-DD') = ANY($2::text[]) AND NOT EXISTS (SELECT 1 FROM garage_line l WHERE l.visit_id = v.id AND l.voided_at IS NULL) GROUP BY 1 ORDER BY 1`, [month, shut]);
  const oldN = old.reduce((a, o) => a + o.n, 0); const oldSays = oldN ? `${some(oldN, 'visit')} that finished in ${list(old.map((o) => monthName(o.month)))}, already closed, ${oldN === 1 ? 'has' : 'have'} no work line, so ${oldN === 1 ? 'its cost is' : 'their costs are'} in no month.` : '';
  const [g] = await q(`WITH v AS (SELECT v.back_at, v.voided_at, NOT EXISTS (SELECT 1 FROM garage_line l WHERE l.visit_id = v.id AND l.voided_at IS NULL) AS bare, EXISTS (SELECT 1 FROM garage_invoice i WHERE i.visit_id = v.id AND i.voided_at IS NULL) AS billed FROM garage_visit v)
      SELECT count(*)::int AS visits, count(*) FILTER (WHERE bare)::int AS bare, count(*) FILTER (WHERE bare AND billed)::int AS billed FROM v WHERE v.voided_at IS NULL AND v.back_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND v.back_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`, [month, last]);
  add('garage', 'Garage visits billed', 'Technician', 'garage', g.bare > 0 || oldN > 0, [g.bare ? `${g.bare} of ${some(g.visits, 'finished visit')} ${g.bare === 1 ? 'has' : 'have'} no work line, so ${g.bare === 1 ? 'its cost is' : 'their costs are'} in no month.${!g.billed ? '' : g.bare === 1 ? ' It has an invoice whose lines are not typed.' : ` ${g.billed} of them ${g.billed === 1 ? 'has' : 'have'} an invoice whose lines are not typed.`} Type AED 0 if nothing was charged.` : g.visits ? `All ${some(g.visits, 'finished visit')} have their work written down.` : oldN ? '' : 'No garage visit finished in this month.', oldSays].filter(Boolean).join(' '), { count: g.bare + oldN || null, leave: !g.bare, must: 'Write down what was done and what it cost, on the garage visit. Type 0 if nothing was charged.' });
  const bills = of((i) => i.kind === 'overhead' && i.supplier); const { payees } = await payeesOf(q, last, today);
  const off = payees.filter((p) => p.says && p.says.as_of >= month && Math.abs(p.says.balance - p.balance) >= 0.005 && p.says.as_of === last);
  /* A payment dated in the month that still waits can be neither approved nor
     turned down once the month is closed, and its bill could not be paid again
     either: the review closed a month over one and it was stuck. */
  const [w] = await q(`SELECT count(*)::int AS n, coalesce(sum(p.amount), 0)::float AS amount FROM supplier_payment p WHERE ${PAY_WAITS('p')} AND p.paid_on BETWEEN $1::date AND $2::date`, [month, last]);
  if (bills.length) cost('suppliers', 'Supplier bills entered', 'Finance', bills, '');
  else if (w.n) add('suppliers', 'Supplier bills entered', 'Finance', 'suppliers', true, `${some(w.n, 'supplier payment')} of this month, AED ${f2(w.amount)}, ${w.n === 1 ? 'waits' : 'wait'} for a second person.`, { count: w.n, leave: false, must: 'A second person approves each payment or turns it down, on Suppliers. After the month closes nobody can.' });
  else add('suppliers', 'Supplier bills entered', 'Finance', 'suppliers', off.length > 0, off.length ? `${list(off.map((p) => p.name))} ${off.length === 1 ? 'says' : 'say'} another balance on ${last} than we have.` : 'Every bill expected from a supplier is in.', { count: off.length || null });
  cost('office', 'Office and bank costs entered', 'Finance', of((i) => ['office', 'fees'].includes(i.line) && !bills.includes(i)), amt('office'));
  const b = await bankMonth(q, month, today);
  add('bank', 'Bank matched to the last line', 'Finance', `bank-match/${month}`, !b.accounts || b.not_covered.length > 0 || b.unmatched > 0, !b.accounts ? 'No bank account is on the list for this month, so no bank line was read.'
    : b.not_covered.length ? `The statements loaded for ${list(b.not_covered)} do not cover every day of the month.${b.unmatched ? ` ${some(b.unmatched, 'line is', 'lines are')} not matched yet.` : ''}` : b.unmatched ? `${b.unmatched} of ${some(b.lines, 'line')} ${b.unmatched === 1 ? 'is' : 'are'} not matched yet.` : `All ${some(b.lines, 'line')} are matched.`, { count: b.unmatched || null });
  const boxes = await boxCounted(q, last); const open = boxes.filter((x) => !x.count);
  /* CASH THAT LEFT AND IS IN NO COST, AND WHAT WAITS (review of 2026-12-28). The
     check looked for a count alone. AED 800 paid out of the box on the 30th and
     never put in the cost book let the month close with a profit 800 too high;
     and what waits for a second person can no longer be approved once the month
     is closed. None of the three can be left, as with a supplier's payment. */
  const [mv] = await q(`SELECT count(*) FILTER (WHERE ${NO_COST_YET('m')})::int AS bare, coalesce(sum(m.amount) FILTER (WHERE ${NO_COST_YET('m')}), 0)::float AS bare_sum, count(*) FILTER (WHERE ${MOVE_WAITS('m')})::int AS waits, coalesce(sum(m.amount) FILTER (WHERE ${MOVE_WAITS('m')}), 0)::float AS waits_sum FROM cash_box_move m WHERE m.kind = 'paid' AND m.on_day BETWEEN $1::date AND $2::date`, [month, last]);
  const [ask] = await q(`SELECT count(*)::int AS n, coalesce(sum(a.amount), 0)::float AS sum FROM ledger_ask a WHERE ${OPEN_ASK('a')} AND NOT ${TAKEN('a')} AND a.effective_on BETWEEN $1::date AND $2::date`, [month, last]);
  /* Cash Operations took in the month and Accounts has not accepted: closed over,
     it could never be accepted on the day it was taken, and what those drivers
     held on the last day would stand too high for good (api/cash_taken.js). */
  const [took] = await q(`SELECT count(*)::int AS n, coalesce(sum(a.amount), 0)::float AS sum FROM ledger_ask a WHERE ${TAKEN_OPEN('a')} AND a.effective_on BETWEEN $1::date AND $2::date`, [month, last]);
  const held = [mv.bare ? `${some(mv.bare, 'purchase')} from the office cash, AED ${f2(mv.bare_sum)}, ${mv.bare === 1 ? 'is' : 'are'} in no cost yet, on Office cash box.` : null, mv.waits ? `${some(mv.waits, 'payment')} out of the office cash, AED ${f2(mv.waits_sum)}, ${mv.waits === 1 ? 'waits' : 'wait'} for a second person, on Office cash box.` : null,
    ask.n ? `${some(ask.n, 'advance or payment', 'advances or payments')} to drivers, AED ${f2(ask.sum)}, ${ask.n === 1 ? 'waits' : 'wait'} for a second person, on Advance or deduction.` : null,
    took.n ? `${some(took.n, 'hand-in')} Operations took from drivers, AED ${f2(took.sum)}, ${took.n === 1 ? 'waits' : 'wait'} for Accounts, on Cash hand-in.` : null].filter(Boolean);
  add('cashbox', 'Office cash counted', held.length ? 'Finance' : 'Cash desk', mv.bare || mv.waits ? 'cash-box' : ask.n ? 'advance' : took.n ? 'deposits' : 'cash-box', open.length > 0 || held.length > 0, [...held, cashWords(boxes, last)].join(' '),
    { count: open.length + mv.bare + mv.waits + ask.n + took.n || null, leave: !held.length, must: 'Finance puts each purchase in the cost book, a second person approves or turns down what waits, and Accounts accepts the cash Operations took or sends it back. After the month closes nobody can.' });
  return out;
}
/** A check that was left open is not a check that is met, and the page said that
    every one was. */
export const readyWords = (checks) => { const l = checks.filter((c) => c.state === 'left').length; return l ? `${checks.length - l} of ${checks.length} checks are met and ${l} ${l === 1 ? 'is' : 'are'} left open with a reason.` : 'Every check is met.'; };
/* Said, and not counted: what the app has nothing to check against. The office
   cash box was the one line of it until RUN (2026-12-28) gave the box a count of
   its own (api/cash_box.js); the list stays for the next such thing. */
export const NOT_CHECKED = Object.freeze([]);
/** One sentence for the office cash: counted on or after the last day, and what
    the count said. A difference cannot be saved without its reason. */
export function cashWords(boxes, last) {
  return boxes.map(({ name, count: c, before }) => (!c ? `${name} ${before ? `was last counted on ${before}, before the last day of the month` : 'was never counted'}. Count it on ${last} or later.`
    : `${name} was counted on ${c.counted_on} by ${c.counted_by}: AED ${f2(c.total)}${c.difference == null ? ', the first count' : c.difference === 0 ? ', as it should be' : `, AED ${f2(Math.abs(c.difference))} ${c.difference > 0 ? 'more' : 'less'} than it should hold: ${String(c.why).replace(/[.\s]+$/, '')}`}.`)).join(' ');
}

export function monthClose(app, kit) {
  const { q, wrap, read, write, no, missing, clash, text, reason, aMonth, id, blank, addDays, today, monthOf, missingOf, everyFleet, answer, F, W } = kit;
  const wait = `SELECT id, asked_by, to_char(asked_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS asked_at, note FROM period_close_ask WHERE month = $1::date AND ended_as IS NULL`;
  const leftSql = `SELECT id, check_key, who, why, found, set_by, to_char(set_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS set_on FROM period_check_exception WHERE month = $1::date AND undone_at IS NULL ORDER BY id`;
  /* The whole answer for one month, the same for the page and for the save. */
  const standing = async (rq, month) => {
    const now = today(); const m = await missingOf(rq, month, null); const statement = await makeIncomeStatement({ q: rq, F, W })({ from: month, to: m.last });
    const checks = await checksOf(rq, month, { m, statement, today: now }); const left = (await rq(leftSql, [month])).map((x) => ({ ...x, id: Number(x.id) }));
    for (const c of checks) { const x = left.find((y) => y.check_key === c.key); if (x && c.state === 'open' && c.may_leave) { c.state = 'left'; c.left = x; } }
    return { m, statement, checks, left, open: checks.filter((c) => c.state === 'open'), ask: (await rq(wait, [month]))[0] || null };
  };
  const refusal = (s, month) => (!s.m.finished ? `${monthName(month)} is not over yet. It can be closed from ${addDays(s.m.last, 1)}.`
    : s.open.length ? `${s.open.length} of ${some(s.checks.length, 'check')} ${s.open.length === 1 ? 'is' : 'are'} not met: ${list(s.open.map((c) => c.short))}.` : null);

  app.get('/api/costs/month', read(async (req) => {
    const now = today(); const shut = await closedMonths(q); const month = blank(req.query.month) ? monthOf(addDays(monthOf(now), -1)) : aMonth(req.query.month); if (month > monthOf(now)) no('That month has not started.');
    const closed = shut.find((c) => c.month === month) || null; const s = await standing(q, month); const snap = closed ? await lastSnapshot(q, month) : null; const why = refusal(s, month);
    const history = await q(`SELECT id, action, by_whom AS by, to_char(at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS at, why FROM period_lock_event WHERE month = $1::date
        UNION ALL SELECT id, 'asked', asked_by, to_char(asked_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI'), note FROM period_close_ask WHERE month = $1::date
        UNION ALL SELECT id, ended_as, ended_by, to_char(ended_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI'), ended_why FROM period_close_ask WHERE month = $1::date AND ended_as IN ('refused', 'withdrawn') ORDER BY 4 DESC, 2`, [month]);
    const months = []; for (let x = monthOf(now), k = 0; k < 14; k += 1) { months.push({ month: x, name: monthName(x), closed: shut.some((c) => c.month === x) }); x = monthOf(addDays(x, -1)); }
    const bankLater = closed && snap ? await q(`SELECT count(*)::int AS n FROM bank_match b JOIN bank_line l ON l.id = b.line_id WHERE l.booked_on BETWEEN $1::date AND $2::date AND (b.at AT TIME ZONE 'Asia/Dubai')::timestamp > $3::timestamp`, [month, s.m.last, snap.taken_at]) : [{ n: 0 }];
    return { month, month_name: monthName(month), last: s.m.last, finished: s.m.finished, today: now, months, closed: closed ? { by: snap?.by_whom || closed.by, asked_by: snap?.asked_by || null, at: snap?.taken_at || closed.on || null, kept: Boolean(snap) } : null,
      checks: closed && snap ? snap.checks : s.checks, not_checked: NOT_CHECKED, met: (closed && snap ? snap.checks : s.checks).filter((c) => c.state === 'done').length, left_open: (closed && snap ? snap.checks : s.checks).filter((c) => c.state === 'left').length, of: (closed && snap ? snap.checks : s.checks).length, left: s.left, set_aside: s.m.st.set_aside,
      statement: linesOf(closed && snap ? snap.statement : s.statement), frozen: Boolean(closed && snap), changes: closed && snap ? changesOf(snap.statement, s.statement) : [], late: closed ? await lateBills(q, month) : { bills: 0, amount: 0 }, bank_later: bankLater[0].n,
      ask: s.ask ? { ...s.ask, id: Number(s.ask.id) } : null, can_ask: !closed && !s.ask && !why, can_close: !closed && Boolean(s.ask) && !why, close_why: closed ? `${monthName(month)} is closed.` : why || (s.ask ? `${sayWho(s.ask.asked_by)} asked for it to be closed. Another person closes it.` : `${readyWords(s.checks)} One person asks for it to be closed, and another closes it.`),
      history: history.map((h) => ({ ...h, id: Number(h.id) })) };
  }));

  app.post('/api/costs/month/ask', write(async (tq, b, by, { fleet }) => {
    everyFleet(fleet); await holdToClose(tq); const month = aMonth(b.month); const note = text(b.note, 'The note');
    const already = (await closedMonths(tq)).find((c) => c.month === month); if (already) clash(closedSentence(already));
    if (!blank(b.end)) {
      const [a] = await tq(`${wait} FOR UPDATE`, [month]); if (!a) missing('Nobody has asked for that month to be closed.');
      const own = a.asked_by === by; const as = own ? 'withdrawn' : 'refused'; await tq(`UPDATE period_close_ask SET ended_as = $2, ended_by = $3, ended_at = now(), ended_why = $4 WHERE id = $1`, [a.id, as, by, reason(b.why, 'Say why, in a few words.')]);
      return { month, sentence: `${monthName(month)} stays open. ${sayWho(a.asked_by)} asked for it to be closed, and ${own ? 'took it back' : `${sayWho(by)} turned it down`}.` };
    }
    const s = await standing(tq, month); const why = refusal(s, month); if (why) { if (!s.m.finished) no(why); clash(why, { missing: s.open.length }); }
    if (s.ask) clash(`${sayWho(s.ask.asked_by)} already asked for ${monthName(month)} to be closed. Another person closes it.`);
    await tq(`INSERT INTO period_close_ask (month, asked_by, note) VALUES ($1::date, $2, $3)`, [month, by, note]);
    return { month, sentence: `${monthName(month)} can be closed. A second person closes it now: anybody but you.` };
  }));

  app.post('/api/costs/month/close', write(async (tq, b, by, { fleet }) => {
    everyFleet(fleet); await holdToClose(tq); const month = aMonth(b.month);
    const already = (await closedMonths(tq)).find((c) => c.month === month); if (already) clash(closedSentence(already));
    const s = await standing(tq, month); const why = refusal(s, month); if (why) { if (!s.m.finished) no(why); clash(why, { missing: s.open.length }); }
    if (!s.ask) clash(`Nobody has asked for ${monthName(month)} to be closed. One person asks, and another closes it.`, { ask_first: true });
    refuseOwn(clash, by, s.ask.asked_by, 'You asked for this month to be closed. A second person must close it.');
    const [e] = await tq(`INSERT INTO period_lock_event (month, action, by_whom, why, set_aside, at) VALUES ($1::date, 'closed', $2, $3, $4, clock_timestamp()) RETURNING id`, [month, by, text(b.why, 'The note') || s.ask.note, s.m.st.set_aside.length + s.left.length]);
    await tq(`UPDATE period_close_ask SET ended_as = 'closed', ended_by = $2, ended_at = now() WHERE id = $1`, [s.ask.id, by]);
    /* Read once more with the month closed: only now is every cost line
       complete, and only now is there an Operating Profit to keep. */
    const kept = await makeIncomeStatement({ q: tq, F, W })({ from: month, to: s.m.last }); const { payees } = await payeesOf(tq, s.m.last, s.m.last); const hotels = await hotelsOn(tq, { month, last: s.m.last });
    await tq(`INSERT INTO period_snapshot (month, event_id, statement, checks, suppliers, hotels) VALUES ($1::date, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb)`, [month, e.id, JSON.stringify({ ...kept, by_day: undefined }), JSON.stringify(s.checks), JSON.stringify(payees), JSON.stringify(hotels)]);
    const op = kept.operating_profit; const about = op.estimate ? ` It is ${op.estimate_reason}.` : '';
    return { month, operating_profit: op.value ?? null, sentence: `${monthName(month)} is closed. Nothing dated in it can be added until somebody reopens it with a reason. ${op.value == null ? `${T.OPERATING_PROFIT} is not measured: ${op.absent_reason}.` : `${T.OPERATING_PROFIT} is AED ${f2(op.value)}, kept as it stands now.${about}`}` };
  }));

  app.post('/api/costs/month/leave', write(async (tq, b, by, { fleet }) => {
    everyFleet(fleet); await holdToClose(tq);
    if (!blank(b.undo)) {
      const [x] = await tq(`SELECT id, to_char(month, 'YYYY-MM-DD') AS month FROM period_check_exception WHERE id = $1::bigint AND undone_at IS NULL FOR UPDATE`, [id(b.undo, 'That line')]); if (!x) missing('There is no such line.');
      const shut = (await closedMonths(tq)).find((c) => c.month === x.month); if (shut) clash(closedSentence(shut));
      await tq(`UPDATE period_check_exception SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [x.id, by, reason(b.why)]); return { sentence: 'The check must be met again before the month can close.' };
    }
    const month = aMonth(b.month); const shut = (await closedMonths(tq)).find((c) => c.month === month); if (shut) clash(closedSentence(shut));
    const who = text(b.who, 'The name', 80); if (!who) no('Type the name of the person whose job it stays.'); const why = reason(b.why, 'Say why the month can close without it. It is printed on the closed month.');
    const s = await standing(tq, month); const c = s.checks.find((x) => x.key === String(b.check || '')); if (!c) no('Choose the check from the list.');
    if (c.state === 'done') clash(`"${c.label}" is met, so there is nothing to leave.`); if (c.state === 'left') clash(`"${c.label}" is already left open, for ${c.left.who}.`);
    if (!c.may_leave && c.must) clash(`"${c.label}" cannot be left. ${c.must}`);
    if (!c.may_leave) clash(`"${c.label}" is part of the profit, so it cannot be left. Record what is missing, or set each thing aside with a reason on What is missing.`);
    await tq(`INSERT INTO period_check_exception (month, check_key, who, why, found, set_by) VALUES ($1::date, $2, $3, $4, $5, $6)`, [month, c.key, who, why, c.says, by]);
    return { month, sentence: `"${c.label}" stays open for ${who}: ${why}. The closed month will print it.` };
  }));

  /* What goes to the accountant and to the tax adviser, read once for the page
     and for the file (api/monthly_pack.js). */
  const packFor = async (month) => {
    if (month > monthOf(today())) no('That month has not started.');
    const closed = (await closedMonths(q)).find((c) => c.month === month) || null; const snap = closed ? await lastSnapshot(q, month) : null; const s = await standing(q, month); const now = today();
    const { payees } = snap ? { payees: snap.suppliers } : await payeesOf(q, s.m.last, now); const statement = snap ? snap.statement : s.statement;
    const d = { month, month_name: monthName(month), last: s.m.last, today: now, closed: closed ? { by: snap?.by_whom || closed.by, asked_by: snap?.asked_by || null, at: snap?.taken_at || closed.on, kept: Boolean(snap) } : null, statement, lines: linesOf(statement), checks: snap ? snap.checks : s.checks, not_checked: NOT_CHECKED, items: s.m.items, set_aside: s.m.st.set_aside,
      payees, hotels: snap?.hotels || null, changes: snap ? changesOf(snap.statement, s.statement) : [], late: closed ? await lateBills(q, month) : { bills: 0, amount: 0 } };
    return { ...d, pack: await packOf(q, d) };
  };

  /* GET /api/costs/month/packs?month=: what is in the two files, every sheet's
     total beside its page's, and what is not complete. */
  app.get('/api/costs/month/packs', read(async (req) => {
    const d = await packFor(aMonth(req.query.month)); const p = d.pack;
    return { month: d.month, month_name: d.month_name, last: d.last, today: d.today, closed: d.closed, open: p.open, sheets: p.sheets, tie: p.tie.map((t) => ({ ...t, label: d.lines.find((l) => l.key === t.key)?.label || t.key })), apart: p.apart, driver_pay: p.driver_pay ? { value: p.driver_pay.value, why: p.driver_pay.why ?? null } : null };
  }));

  /* GET /api/export/accountant.xlsx?month=&for=: the file for the accountant,
     or with `for=tax` the tax adviser's: the same sheets and one more. */
  app.get('/api/export/accountant.xlsx', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const who = blank(req.query.for) ? 'accountant' : String(req.query.for); if (!Object.hasOwn(READERS, who)) no('The file is for the accountant or for the tax adviser.');
      const month = aMonth(req.query.month); const d = await packFor(month); const wb = await accountantFile(q, { ...d, who });
      stampWorkbook(wb, exportStamp(req), { what: `The monthly file for ${READERS[who]}, ${monthName(month)}`, asked: req.query });
      const buf = wb.toBuffer();
      res.setHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('content-disposition', `attachment; filename="${who === 'tax' ? 'tax-adviser' : 'accountant'}-${month.slice(0, 7)}${d.closed ? '' : '-not-closed'}.xlsx"`); res.setHeader('content-length', String(buf.length));
      return res.end(buf);
    } catch (e) { return answer(res, e); }
  }));
}

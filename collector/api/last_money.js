/* THE LAST MONEY OF A DRIVER WHO LEAVES, in one figure, and what it writes.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md); findings P22 and Pb7; sql/schema_v183.sql.

   WHAT WAS WRONG, tried on a practice copy on 2026-12-28. One leaver was due
   3,795.34 of end of service and leave. He also owed an advance, deductions and
   the cash of his rides, 4,220.90 together, and each of the four stood on a page
   of its own. Everything he owed was taken off by a figure typed by hand, a
   second person approved it, and afterwards the account still showed all of it
   as owed: the next person to open the page would have asked for it again.

   ONE FIGURE:  last pay + end of service + leave not taken
                − tolls − deductions − advance − cash still held.
                + what was paid back beyond the advance.
   Every part is read where its own page reads it, and nothing is worked out a
   second time here:
     last pay         the pay engine over the month (src/pay/estimate.js), for
                      each of the last two months with no pay recorded
     end of service   lastPay() of api/service_routes.js, given in
     deductions       the driver's account, less what pay runs and earlier last
                      moneys took of each line (OPEN_TAKES)
     cash             the fares of api/cash_held.js. NOT the whole of what is
                      held: a cash advance is in that and in the advance too
   Fines nobody has decided yet are SAID and never taken off: who pays them is a
   person's decision, on Fines.

   A PART THAT IS NOT KNOWN LEAVES THE FIGURE ABSENT, with the reason. A named
   person can then type the pay that was agreed, or leave end of service for
   later, or, when only Uber can clear the reason, pay on what is known. Each
   needs words, and the second person reads them.

   WHAT IS KEPT BACK GOES in this order: the cash, tolls, deductions, the
   advance. It comes out of the pay first, then out of end of service. What is
   more than the driver is due stays on the account and is said. */
import { cashHeld } from './cash_held.js';
import { takenWaiting, takenSentence } from './cash_taken.js';
import { closedMonthRefusal, holdOpen, monthOf, monthEnd, monthName } from './period_lock.js';
import { accountLine, clash, reason, money, aed, undoLines } from './pay_form.js';
import { workMonth } from '../src/pay/estimate.js';
import { workOut, toFils, toAed as A, KNOWN_ENOUGH } from '../src/pay/engine.js';
import { backOf, prevMonth, addDays, OPEN_TAKES, KEPT_OVER } from '../src/pay/facts.js';
import { trialOf } from '../src/pay/rules.js';
import { fromBefore } from '../src/pay/settle.js';
import { needWords } from '../src/pay/work.js';

const D = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
export const refOf = (id) => `last_money:${id}`;

/** What stands on one driver's account and can come off money the company owes:
    { deductions: [{ id, type, label, left, on, note }], advance, overpaid, back, back_trips }, in fils. */
export async function accountOwed(q, person) {
  const lines = await q(`SELECT l.id::text AS id, l.type_code AS type, l.book, l.amount::text AS amount, ${D('l.effective_on')} AS day, l.note, t.label FROM driver_ledger_standing l LEFT JOIN ledger_type t ON t.code = l.type_code
      WHERE l.person_id = $1 AND (l.book IN ('deduction', 'advance') OR l.type_code = 'given_back_in_pay') ORDER BY l.effective_on, l.id`, [person]);
  const takes = await q(`SELECT k.entry::text AS id, sum(k.amount)::text AS amount, max(abs(e.amount))::text AS of, bool_or(o.book = 'unbooked') AS trip FROM (${OPEN_TAKES}) k JOIN driver_ledger o ON o.id = k.entry LEFT JOIN driver_ledger_standing e ON e.id = k.entry WHERE k.person_id = $1 GROUP BY 1`, [person]);
  const took = new Map(takes.map((t) => [t.id, toFils(t.amount)]));
  const own = lines.filter((l) => l.book !== 'advance').map((l) => ({ id: l.id, type: l.type, amount: toFils(l.amount) }));
  const { back, trips, waived } = backOf(own, takes.map((t) => ({ id: t.id, amount: toFils(t.amount), of: toFils(t.of), trip: t.trip === true })));
  let free = waived;
  const deductions = lines.filter((l) => l.book === 'deduction' && Number(l.amount) > 0 && l.type !== 'deduction_given_back').map((l) => {
    let left = toFils(l.amount) - (took.get(l.id) || 0); const w = Math.min(left, free); left -= w; free -= w;
    return { id: Number(l.id), type: l.type, label: l.label || l.type, left, on: l.day, note: l.note };
  }).filter((d) => d.left > 0);
  /* Money for an unauthorized trip that is to come from pay: a book of its own. */
  const fromPay = (await q(`SELECT l.id::text AS id, abs(l.amount)::text AS amount, ${D('l.effective_on')} AS day, l.note FROM unbooked_money m JOIN unbooked_case c ON c.id = m.case_id JOIN driver_ledger_standing l ON l.id = m.ledger_id
      WHERE m.kind = 'received' AND m.way = 'from_pay' AND NOT c.choose_one AND l.person_id = $1 ORDER BY m.received_on, m.id`, [person]))
    .map((l) => ({ id: Number(l.id), type: 'from_pay', label: 'Unauthorized trip, from the driver\u2019s pay', left: toFils(l.amount) - (took.get(l.id) || 0), on: l.day, note: l.note })).filter((d) => d.left > 0);
  /* PAID BACK BEYOND THE ADVANCE is the driver's own money (review of 2026-12-28:
     it was cut to nothing here, so he left without it and nobody was told). A
     refund lowers the same book and was money that did reach him, and what was
     written off was never paid back: neither makes him one. */
  const adv = (f) => lines.filter((l) => l.book === 'advance' && f(l.type)).reduce((a, l) => a + toFils(l.amount), 0);
  return { deductions, fromPay, advance: Math.max(0, adv(() => true)), overpaid: Math.max(0, adv((t) => t === 'refund') - adv((t) => !['refund', 'writeoff'].includes(t))), back, back_trips: trips };
}

/** Take `fils` off deductions, the oldest first, then the advance: what each
    gets. Pure. */
export function share(fils, { deductions = [], advance = 0 }) {
  let left = fils; const part = (x) => { const y = Math.min(x, left); left -= y; return y; };
  const d = deductions.map((x) => ({ ...x, take: part(x.left) })).filter((x) => x.take > 0);
  return { deductions: d, advance: part(advance), over: left };
}

/** Write what was taken off as lines on the account, each charge named. Used by
    the last money and by an end of service paid on its own page (Pb7: until
    2026-12-28 nothing was written, and the debt stood for ever). */
export async function writeTakes(tq, { person, off, on, by, ip, ref, words, anchor = null }) {
  const own = off.deductions.filter((d) => d.type !== 'from_pay'); const sum = own.reduce((a, d) => a + d.take, 0);
  const put = (type, fils, note, extra = {}) => (fils > 0 ? accountLine(tq, { person, type, amount: A(fils), on, by, ip, note, ref, ...extra }) : null);
  const taken = await put('deduction_taken', sum, `${words}: tolls and deductions that were kept back`);
  await put('repayment', off.advance, `${words}: the advance, paid back out of it`, { settles: 'netted_against_pay' });
  for (const d of off.deductions) await tq(`INSERT INTO account_take (ledger_entry_id, amount, taken_entry_id) VALUES ($1, $2::numeric, $3)`, [d.id, A(d.take), d.type === 'from_pay' ? anchor || taken : taken]);
}

/* One month of pay: recorded already, or what the engine makes of it now. */
async function payOf(q, { person, month, last_day, today, netSplit, typed, kept_over = null, last = true, skip = null }) {
  const name = monthName(month);
  const [have] = await q(`SELECT sum(-amount)::float AS amount, bool_or(source_ref LIKE 'pay_run:%') AS by_run, bool_or(source_ref LIKE 'last_money:%') AS last FROM driver_ledger_standing WHERE person_id = $1 AND type_code = 'salary' AND effective_on BETWEEN $2::date AND $3::date`, [person, month, monthEnd(month)]);
  if (have?.amount != null) {
    /* Paid on what was known: what Uber filed since is settled here, because no
       later run will hold a driver who has left (src/pay/settle.js). */
    const [d] = (await fromBefore({ q, netSplit, before: addDays(monthEnd(month), 1), today, person, only: month })).get(person) || [];
    return { month, state: 'recorded', amount: 0, tolls: 0, settle: d && d.ready ? d : null, ...(have.last ? { carry: null } : {}),
      note: `${name} was ${have.by_run ? 'paid by the pay run' : have.last ? 'in an earlier last money' : 'typed by hand'}: ${aed(have.amount)}${d && !d.ready ? '. It was paid on what was known, and what is missing has not come. Once this is approved it is not worked out again' : ''}`, waits: [] };
  }
  const [nil] = await q(`SELECT why FROM pay_nothing_due WHERE person_id = $1 AND month = $2::date AND undone_at IS NULL`, [person, month]);
  if (nil) return { month, state: 'nothing_due', amount: 0, tolls: 0, note: `Nothing is due for ${name}: ${nil.why}`, waits: [] };
  const done = await workMonth({ q, netSplit, month, today, last, skip }); const x = done.rows.find((r) => r.f.person_id === person) || null;
  /* Everything a leaver did is in once the last day has passed: the month does
     not have to end first. */
  const over = last_day < today; const r = x ? workOut({ rules: done.facts.rules, limits: null, facts: { ...x.f, over: x.f.over || over, tolls: kept_over == null ? x.f.tolls : { ...x.f.tolls, carry_in: kept_over } }, month }) : null;
  const trial = done.facts.version ? trialOf(month, done.facts.rules) : null;
  /* Kept over for the month after: a figure, null while the statement is not in,
     and nothing at all when tolls are no part of his pay. */
  const carry = r?.tolls ? (r.tolls.known ? r.tolls.carry_out : null) : undefined;
  const tolls = r?.tolls?.known ? r.tolls.charged : 0; const crossings = r?.tolls?.waiting || 0;
  /* Whether his tolls of this month are in this figure at all: kept with it, for
     TOLLS_OUT (src/pay/toll_refund.js). */
  const plan = r?.plan ?? null; const took = r?.tolls?.known === true;
  if (typed) return { month, state: 'typed', plan, took, amount: typed.fils, tolls, trips: x?.f.trips || 0, carry, note: `Typed for ${name}: ${typed.why}`, waits: [], app: r?.pay ?? null, tolls_known: !r || r.tolls == null || r.tolls.known === true, tolls_why: r?.tolls?.why || null, crossings };
  if (!x || (!x.f.trips && !r?.pay && !tolls)) return { month, state: 'none', amount: 0, tolls: 0, carry, note: `No trip and no pay in ${name}`, waits: [] };
  const waits = !done.facts.version ? [{ code: 'no_rules', text: `No approved pay rules cover ${name}`, whose: 'The owner, on Pay rules' }] : trial ? [{ code: 'trial', text: trial, whose: 'Finance: type the pay that was agreed' }] : r.waits;
  return { month, state: 'worked_out', plan, took, amount: r.pay, tolls, trips: x.f.trips, waits, carry, note: `${x.f.trips} ${x.f.trips === 1 ? 'trip' : 'trips'} in ${name}${r.pct != null ? `, ${r.pct}% of a base of ${aed(A(r.base))}` : ''}`, crossings };
}

/** Everything the last money is made of. `service` is lastPay() of this driver;
    `said` is what a named person typed: { pay: [{ month, amount, why }], cash,
    cash_why, service_later, known_why }. In fils. */
export async function lastMoney(q, { person, name, last_day, today, netSplit, service, service_paid = null, said = {} }) {
  const typed = new Map((said.pay || []).map((p) => [p.month, { fils: toFils(p.amount), why: p.why }]));
  const months = []; const m1 = monthOf(last_day);
  /* ONE MONTH AND THEN THE OTHER (review of 2026-12-28). A pay run hands the toll
     refund it kept over to the next run. Here both months were worked out side by
     side: what the first kept over was lost, and what earlier runs had kept was
     used in both. The first month's own figure starts the second. */
  /* AND THE REFUNDS UBER NAMES LATE ARE USED ONCE. The first month takes every one
     of its rides, unless a run has paid the second already: that run took the ones
     named in its month, and he was given AED 60 twice (2026-12-29). The second
     leaves out what the first took, and what came back of a first month whose
     tolls nobody charged. */
  const [ran] = await q(`SELECT 1 AS x FROM driver_ledger_standing WHERE person_id = $1 AND type_code = 'salary' AND source_ref LIKE 'pay_run:%' AND effective_on BETWEEN $2::date AND $3::date LIMIT 1`, [person, m1, monthEnd(m1)]);
  const one = (m, more) => payOf(q, { person, month: m, last_day, today, netSplit, typed: typed.get(m), ...more });
  const m0 = await one(prevMonth(m1), { last: !ran }); months.push(m0);
  months.push(await one(m1, { kept_over: m0.carry, skip: m0.state === 'recorded' ? null : m0.carry != null ? 'before' : 'month_before' }));
  let kept_over = months[1].carry !== undefined ? months[1].carry : months[0].carry;
  if (kept_over === undefined) { const [k] = await q(KEPT_OVER('rp.person_id = $1::bigint', '$2::date'), [person, m1]); kept_over = toFils(k?.carry || 0); }
  /* What the last month was refunded beyond its own tolls has no month after it.
     It comes off the tolls of the one before, paid here too: he pays what his
     tolls cost less all that was paid back of them. */
  const back = Math.min(kept_over || 0, months[0].tolls || 0); if (back > 0) { months[0].tolls -= back; kept_over -= back; }
  const lines = []; const blocks = []; const known = [];
  const line = (key, label, fils, note, extra = {}) => lines.push({ key, label, fils, note, ...extra });
  let pay = months.reduce((a, m) => a + (m.state === 'recorded' ? 0 : m.amount || 0), 0); let tolls = 0; const settle = [];
  for (const m of months) {
    if (m.state === 'recorded') {
      line('pay', `Pay for ${monthName(m.month)}`, 0, m.note, { month: m.month, state: 'settled', to: ['pay-run', null, { month: m.month }] });
      if (m.settle) {
        /* It never takes the pay below nothing: the driver is told what is left. */
        const amount = Math.max(m.settle.amount, -pay); const over = m.settle.amount - amount; pay += amount; settle.push({ row: m.settle.row, month: m.month, amount, left: over });
        line('settle', `Settled from ${monthName(m.month)}`, amount, `${m.settle.note}${over ? `. ${aed(A(-over))} more was paid than was due, and no pay is left to take it from` : ''}`, { month: m.month, state: 'known' });
      }
      continue;
    }
    if (['none', 'nothing_due'].includes(m.state)) { line('pay', `Pay for ${monthName(m.month)}`, 0, m.note, { month: m.month, state: m.state }); continue; }
    const hard = m.waits.filter((w) => !KNOWN_ENOUGH.includes(w.code)); const soft = m.waits.filter((w) => KNOWN_ENOUGH.includes(w.code));
    for (const w of hard) blocks.push({ key: 'pay', month: m.month, text: w.text, whose: w.whose });
    if (m.amount == null && !hard.length) blocks.push({ key: 'pay', month: m.month, text: `The pay for ${monthName(m.month)} cannot be worked out`, whose: 'Finance: type the pay that was agreed' });
    known.push(...soft.map((w) => ({ month: m.month, code: w.code, text: w.text })));
    line('pay', `Pay for ${monthName(m.month)}`, hard.length ? null : m.amount, soft.length && !hard.length ? `${m.note}. It is on what is known and final: it is not worked out again when the rest comes` : m.note, { month: m.month, state: m.state === 'typed' ? 'typed' : hard.length ? 'missing' : soft.length ? 'estimate' : 'known', app: m.app ?? null, to: ['driver-pay', person, { month: m.month }] });
    tolls += m.tolls;
    if (m.tolls) line('tolls', `Tolls of ${monthName(m.month)} the platforms did not refund`, -m.tolls, 'The Salik statement, less what was refunded', { month: m.month, state: 'known', to: ['salik', person, { month: m.month }] });
    if (m.tolls_known === false) line('tolls_said', `Tolls of ${monthName(m.month)}`, null, `${m.tolls_why || 'The Salik statement is not in'}, so they are not taken off`, { month: m.month, state: 'said', to: ['salik', null, { month: m.month }] });
  }
  if (kept_over > 0) line('tolls_kept', 'Toll refunds kept over', null, `${aed(A(kept_over))} more was refunded by the platforms than the crossings cost. It was kept for a later month, there is none, and it is not paid out`, { state: 'kept', to: ['salik', person, { month: m1 }] });
  /* ── end of service and leave ── */
  const later = !!said.service_later; let svc = 0; let leave = 0;
  if (service_paid) line('service', 'End of service', 0, `Paid already, on ${service_paid}`, { state: 'settled', to: ['end-of-service', 'left'] });
  else if (service.missing.length) {
    if (later) line('service', 'End of service', 0, `Left for later: ${said.service_later}`, { state: 'later', to: ['end-of-service', 'left'] });
    else { line('service', 'End of service and leave', null, `Not on file: ${needWords(service.missing)}`, { state: 'missing', to: ['contracts', null, { person }] }); blocks.push({ key: 'service', text: `End of service cannot be worked out: ${needWords(service.missing)} ${service.missing.length === 1 ? 'is' : 'are'} not on file`, whose: 'HR, on Contracts' }); }
  } else if (later) line('service', 'End of service', 0, `Left for later: ${said.service_later}`, { state: 'later', to: ['end-of-service', 'left'] });
  else {
    svc = service.service.amount; leave = service.leave;
    line('service', 'End of service', svc, `${Number(service.service.days).toLocaleString('en-US')} days of service${service.service.under ? ', less than a year, so nothing is due' : ''}`, { state: 'known', to: ['end-of-service', 'left'] });
    line('leave', `Leave not taken, ${Math.max(0, service.leave_days)} days`, leave, 'At the basic wage', { state: 'known', to: ['end-of-service', 'left'] });
  }
  /* ── what comes off ── */
  const owes = await accountOwed(q, person); const deductions = [...owes.deductions, ...(pay > 0 ? owes.fromPay : [])];
  if (!(pay > 0) && owes.fromPay.length) line('from_pay', 'Unauthorized trips, to come from pay', null, `${aed(A(owes.fromPay.reduce((a, d) => a + d.left, 0)))} was to come from pay, and no pay is left to take it from`, { state: 'said', to: ['money-recovered'] });
  /* PAY THAT WAS RECORDED BEFORE AND NEVER MARKED AS PAID. The account cannot say
     whether the bank paid it and nobody wrote it down, so it is said, and it is
     in the figure once a person says that it never reached the driver. What a run
     still has to pay is paid there, on Pay run, and not a second time here. */
  const [stands] = await q(`SELECT (SELECT coalesce(-sum(amount), 0)::float FROM driver_ledger_standing WHERE person_id = $1 AND book = 'pay') AS all_pay,
      (SELECT coalesce(sum(p.transfer), 0)::float FROM pay_run_person p JOIN driver_ledger_standing s ON s.id = p.salary_entry_id WHERE p.person_id = $1 AND p.paid_on IS NULL) AS on_run`, [person]);
  const onRun = toFils(stands.on_run); const rest0 = toFils(stands.all_pay) - onRun; const unpaid = rest0 > 0 && said.unpaid_why ? rest0 : 0;
  if (onRun > 0) line('on_run', 'Pay a run approved and nobody recorded as paid', null, `${aed(A(onRun))}. Record that payment on Pay run`, { state: 'said', to: ['pay-run'] });
  if (unpaid) line('unpaid', 'Pay recorded before that never reached the driver', unpaid, said.unpaid_why, { state: 'typed', to: ['driver-pay', person] });
  else if (rest0 > 0) line('unpaid', 'Pay recorded before, and never recorded as paid', null, `${aed(A(rest0))}. If it never reached the driver, say so and it goes into this figure`, { state: 'said', to: ['driver-pay', person] });
  else if (rest0 < 0) line('unpaid', 'More was paid out than pay was recorded', null, `${aed(A(-rest0))}. Look at the account before this is approved`, { state: 'said', to: ['driver-pay', person] });
  if (owes.back) line('given_back', 'Taken before and corrected since', owes.back, 'An earlier pay run took it for a deduction that was undone after', { state: 'known', to: ['advances'] });
  if (owes.overpaid) line('overpaid', 'Paid back beyond the advance', owes.overpaid, 'The driver paid back more than was advanced, so it is paid out here', { state: 'known', to: ['advances'] });
  for (const d of deductions) line('deduction', d.label, -d.left, d.note && d.note !== d.type ? d.note : `Written on the account for ${d.on}`, { state: 'known', entry: d.id, on: d.on, to: ['advances'] });
  if (owes.advance) line('advance', 'Advance not paid back', -owes.advance, 'What stands on the driver\u2019s account', { state: 'known', to: ['advances'] });
  const held = await cashHeld(q, { from: addDays(today, -29), to: today, today, person }); const c = held.held.people.find((x) => Number(x.person_id) === person) || null; const app = c ? toFils(c.fares_held) : 0;
  const cash = said.cash == null ? app : toFils(said.cash);
  if (said.cash != null) line('cash', 'Cash of rides still held', -cash, `Counted, ${said.cash_why}. The app says ${aed(A(app))}`, { state: 'typed', to: ['deposits', person] });
  else if (cash) line('cash', 'Cash of rides still held', -cash, c.start_basis === 'count' ? `Counted on ${c.start_on}, and what was collected and handed in since` : 'Collected in the last 30 days, less what was handed in', { state: 'known', to: ['deposits', person] });
  /* Cash the driver gave to Operations and Accounts has not accepted. It is still
     in the figure above, so paid now it would be kept back from a driver who has
     handed it over; accepted afterwards, it would be on the account twice. So it
     is answered first, whichever way (api/cash_taken.js). */
  const took = (await takenWaiting(q, { person })).get(person);
  if (took) { line('cash_taken', 'Cash Operations took from the driver', null, `${takenSentence(took)}. Until then it is still in the line above`, { state: 'missing', to: ['deposits'] }); blocks.push({ key: 'cash_taken', text: takenSentence(took), whose: 'Accounts: accept it or send it back on Cash hand-in' }); }
  /* ── said, not guessed ── */
  const fines = await q(`SELECT count(*)::int AS n, sum(amount)::float AS a FROM fine_notice WHERE person_id = $1 AND decision IS NULL AND withdrawn_by IS NULL`, [person]);
  if (fines[0].n) line('fines', `${fines[0].n === 1 ? '1 fine' : `${fines[0].n} fines`} nobody has decided`, null, `${aed(fines[0].a)}. It is not taken off until somebody says who pays`, { state: 'said', to: ['fine'] });
  const cross = months.reduce((a, m) => a + (m.crossings || 0), 0);
  if (cross) line('crossings', `${cross} toll ${cross === 1 ? 'crossing' : 'crossings'} that may be this driver\u2019s`, null, 'Nobody has said yet, so nothing is taken off for them', { state: 'said', to: ['salik', 'doubtful'] });

  const owed = pay + svc + leave + owes.back + unpaid + owes.overpaid; const offTotal = cash + tolls + deductions.reduce((a, d) => a + d.left, 0) + owes.advance;
  const kept = Math.min(owed, offTotal); const complete = !blocks.length;
  let left = kept; const part = (x) => { const y = Math.min(x, left); left -= y; return y; };
  const cashOff = part(cash); const tollsOff = part(tolls); const rest = share(left, { deductions, advance: owes.advance });
  return { person, name, last_day, months: months.map(({ month, state, plan, took, amount, tolls: t }) => ({ month, state, plan: plan ?? null, took: took ?? null, amount: amount ?? null, tolls: t })), lines, blocks, known, said,
    pay, service: svc, leave_days: service.missing?.length || later || service_paid ? 0 : service.leave_days, leave, given_back: owes.back, unpaid, overpaid: owes.overpaid, back_trips: owes.back_trips, tolls, owed, off_total: offTotal, kept, transfer: owed - kept, still_owed: offTotal - kept, cash_app: app,
    off: { cash: cashOff, tolls: tollsOff, deductions: rest.deductions, advance: rest.advance }, settle,
    net: complete ? owed - offTotal : null, why_not: complete ? null : blocks[0].text };
}
/** The part of it that is pay, on the account's pay book. The rest is end of
    service. What is kept back comes out of the pay first. */
export const payPart = (x) => x.pay + x.given_back + (x.unpaid || 0) + (x.overpaid || 0);
/** What must still be so when the second person approves. */
export const sealOf = (x) => JSON.stringify([x.pay, x.service, x.leave, x.given_back, x.unpaid || 0, x.overpaid || 0, x.tolls, x.kept, x.transfer, x.off_total, x.off.cash, x.off.tolls, x.off.advance, x.off.deductions.map((d) => [d.id, d.take]), x.blocks.length, x.known.map((k) => k.code)]);

/** The lines a second person's approval writes on the account, all with one
    source_ref, so taking it back takes all of them back. */
export async function writeLastMoney(tq, { id, x, person, today, by, ip }) {
  await tq(`SELECT pg_advisory_xact_lock(hashtext('driver_ledger:' || $1::text))`, [person.id]);
  const ref = refOf(id); const days = x.months.filter((m) => ['worked_out', 'typed'].includes(m.state)).map((m) => [m, monthEnd(m.month) <= today ? monthEnd(m.month) : x.last_day]);
  await holdOpen(tq); const shut = await closedMonthRefusal(tq, [...new Set([today, ...days.map((d) => d[1])])]); if (shut) clash(shut);
  const put = (type, fils, note, extra = {}) => (fils > 0 ? accountLine(tq, { person, type, amount: A(fils), on: today, by, ip, note, ref, ...extra }) : null);
  let tollsLeft = x.off.tolls; const tollTakes = [];
  const settle = x.settle.reduce((a, s) => a + s.amount, 0); let less = Math.max(0, -settle);
  for (const [m, on] of days) {
    const cut = Math.min(less, m.amount); less -= cut;
    await accountLine(tq, { person, type: 'salary', amount: A(m.amount - cut), on, from: m.month, to: monthEnd(m.month), by, ip, note: `Last pay, ${monthName(m.month)}: driver pay`, ref });
    const t = await put('salik', m.tolls, `Last pay, ${monthName(m.month)}: tolls the platforms did not refund`, { on, from: m.month, to: monthEnd(m.month) });
    const take = Math.min(tollsLeft, m.tolls); tollsLeft -= take; if (t && take) tollTakes.push({ id: t, type: 'salik', take });
  }
  if (settle > 0) await put('salary', settle, `Settled from ${x.settle.map((s) => monthName(s.month)).join(' and ')}: paid then on what was known`);
  const fromPay = Math.min(x.kept, payPart(x));
  const anchor = await put('kept_from_pay', fromPay, 'Last money: kept from the last pay');
  await put('deduction_given_back', x.given_back - x.back_trips, 'Last money: taken by an earlier run for a deduction that was undone since');
  await put('given_back_in_pay', x.given_back, 'Last money: given back');
  await put('repayment_given_back', x.overpaid || 0, 'Last money: paid back beyond the advance'); await put('repayment_back_in_pay', x.overpaid || 0, 'Last money: paid back beyond the advance, paid out with it');
  await put('cash_deposit', x.off.cash, 'Last money: the cash of rides still held, kept back', { settles: 'netted_against_pay' });
  await writeTakes(tq, { person, off: { deductions: [...tollTakes, ...x.off.deductions], advance: x.off.advance }, on: today, by, ip, ref, words: 'Last money', anchor });
  return { ref, from_pay: fromPay, from_service: x.kept - fromPay };
}

/** Take back everything one approval wrote. */
export async function undoLastMoney(tq, { id, person, by, ip, why }) {
  await tq(`SELECT pg_advisory_xact_lock(hashtext('driver_ledger:' || $1::text))`, [person]);
  return undoLines(tq, { person, ref: refOf(id), by, ip, note: `Last money taken back: ${why}` });
}

/** What a person typed over the app's own answer, checked. */
export function readSaid(b, { last_day, today }) {
  const m1 = monthOf(last_day); const may = [prevMonth(m1), m1];
  const pay = (Array.isArray(b.pay) ? b.pay : []).filter((p) => p && p.amount != null && String(p.amount).trim() !== '').map((p) => {
    const month = `${String(p.month || '').slice(0, 7)}-01`; if (!may.includes(month)) clash('Pay is typed for the last month or the one before it.');
    return { month, amount: money(p.amount, `The pay for ${monthName(month)}`, { zero: true }), why: reason(p.why, `Say why the pay for ${monthName(month)} is typed, and who agreed it.`) };
  });
  const out = { pay };
  if (b.cash != null && String(b.cash).trim() !== '') { out.cash = money(b.cash, 'The cash still held', { zero: true }); out.cash_why = reason(b.cash_why, 'Say who counted the cash, and when.'); }
  if (b.unpaid_why) out.unpaid_why = reason(b.unpaid_why, 'Say how you know that the pay recorded before never reached the driver.');
  if (b.service_later) out.service_later = reason(b.service_later, 'Say why end of service is left for later.');
  if (last_day > today) clash(`The last day is ${last_day}. The last money can be worked out for approval from that day.`);
  return out;
}

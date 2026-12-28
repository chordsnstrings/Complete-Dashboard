/* END OF SERVICE: what builds up, one month of it as a cost, and what is paid.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; sql/schema_v179.sql; the sum is
   src/pay/service.js and the facts src/pay/work.js.

     GET  /api/pay/service?month=   what each driver would be owed today, what
                                    is missing for whom, the months recorded, and
                                    who left                           GATED
     POST /api/pay/service/month    record one finished month in the cost book,
                                    as one total for the whole company
     POST /api/pay/service/paid     what a driver who left was paid
     POST /api/pay/service/answer   a second person, for either
     POST /api/pay/service/undo     either is undone, with a reason

   THE MONTH'S COST IS A MOVEMENT, not a second guess at the balance: what had
   built up at its last day, plus what was paid out in it, less what the month
   before closed with. So the costs of the months add up to what is owed and what
   was paid, whatever changed in between: a raise lifts the whole of what a man is
   owed, and that is a cost of the month of the raise.

   WHAT HAD BUILT UP BEFORE THE FIRST MONTH IS IN NO MONTH. Recorded as a cost of
   the first one it would be years of service on one Income Statement. The same
   for a driver whose papers are typed late. Both are `found`, and the page says
   how much.

   MONTHS ARE RECORDED IN ORDER, because each starts where the last ended. One
   that others stand on is not undone under them.

   A SERVICE IS PAID FOR ONCE, whatever his last day is said to be afterwards.
   The payment was looked for by the exact last day, so a day corrected on
   Category made the whole of it owed again, and let a second payment through
   (found 2026-12-27). It is the service, from one joining to one leaving, that
   is settled: `paid_to` in src/pay/work.js.

   LEAVE HE DID NOT USE is paid with it and builds up in no month, so it is a
   cost of the month it is paid in. The month says how much of it that is. */
import { dubaiIso } from '../src/util.js';
import { fleetNames } from './cost_statement.js';
import { costTools } from './cost_routes.js';
import { standingMonths, SERVICE } from './service_cost.js';
import { closedMonthRefusal, holdOpen, monthOf, monthEnd, monthName, nextMonth } from './period_lock.js';
import { payForms, personOf, audit, undoLines, no, missing, clash, blank, text, reason, day, aMonth, id, money, aed } from './pay_form.js';
import { prevMonth, addDays } from '../src/pay/facts.js';
import { accountOwed, share, writeTakes } from './last_money.js';
import { readWork, needWords } from '../src/pay/work.js';
import { serviceOn, leaveOn, leavePaid, monthOfService } from '../src/pay/service.js';
import { toFils, toAed as A } from '../src/pay/engine.js';
import { refuseOwn } from './access/actor.js';

const drivers = (n) => `${n} ${n === 1 ? 'driver' : 'drivers'}`;

const offWords = (t) => [...t.deductions.map((d) => `${aed(A(d.take))} for ${d.label.toLowerCase()} of ${d.on}`), t.advance ? `${aed(A(t.advance))} of the advance` : null].filter(Boolean).join(', ');
const refOf = (p) => `service_payment:${p.id}`;

/** What his last day comes to: { missing } or { service, leave, total } in fils. */
export function lastPay(p, rules) {
  const s = serviceOn({ joined: p.joined, absences: p.absences, on: p.left, before: p.before, basic: p.basic?.fils ?? null, rules });
  const l = leaveOn({ joined: p.joined, absences: p.absences, on: p.left, opening: p.opening, before: p.before, rules });
  const lacks = [...new Set([...s.missing, ...l.missing])]; if (lacks.length) return { missing: lacks };
  const leave = leavePaid(l.exact_left, p.basic.fils, rules);
  return { missing: [], service: s, leave_days: Math.round(l.exact_left * 100) / 100, leave, total: s.amount + leave };
}

export function serviceRoutes(app, { q, wrap, tx }) {
  const { gated, write: save } = payForms({ q, wrap, tx });
  const today = () => dubaiIso();
  const write = (fn) => save(async (tq, b, by, o) => {
    if (o.fleet) no('End of service is one total for the whole company. Choose every fleet.');
    await tq(`SELECT pg_advisory_xact_lock(hashtext('end_of_service'))`);
    return fn(tq, b, by, o);
  }, { gate: true });
  const COUNTS = `approved_by IS NOT NULL AND undone_by IS NULL`;

  /* ── one month, a driver at a time ─────────────────────────────────── */
  const workOutMonth = async (rq, month) => {
    const end = monthEnd(month); const before = addDays(month, -1); const months = await standingMonths(rq); const last = months.find((m) => m.month === prevMonth(month)) || null;
    const was = new Map(last ? (await rq(`SELECT person_id::text AS p, sum(closing)::text AS closing FROM service_month_person WHERE month_id = $1 GROUP BY 1`, [last.id])).map((r) => [Number(r.p), toFils(r.closing)]) : []);
    const paid = new Map(); for (const r of await rq(`SELECT person_id::int AS p, to_char(paid_on, 'YYYY-MM-DD') AS on, to_char(last_day, 'YYYY-MM-DD') AS last, (paid + taken_off)::text AS amount, leave_amount::text AS leave FROM service_payment WHERE ${COUNTS} AND paid_on <= $1::date`, [end])) paid.set(r.p, [...(paid.get(r.p) || []), { on: r.on, last: r.last, fils: toFils(r.amount), leave: toFils(r.leave) }]);
    const w = await readWork(rq, { on: end, also: [...was.keys(), ...paid.keys()] }); const lines = []; const without = [];
    const owed = (p, on) => serviceOn({ joined: p.joined, absences: p.absences, on: p.left && p.left < on ? p.left : on, before: p.before, basic: p.basic?.fils ?? null, rules: w.rules });
    for (const p of w.people) {
      const known = was.has(p.person_id); const opening = known ? was.get(p.person_id) : 0; const now = owed(p, end); const mine = paid.get(p.person_id) || [];
      /* Paid for THIS service by the end of this month: a man who left, was paid
         and came back builds up again from the day he came back, and until that
         day is typed he is named and nothing of the old service is owed. */
      const settledFor = p.paid_to ? mine.find((x) => x.last === p.paid_to) || null : null; const settled = mine.filter((x) => x.on >= month).reduce((a, x) => a + x.fils, 0);
      /* He was counted last month and cannot be now: a paper of his was not
         carried over to his new plan, or he is not paid by us any more. What had
         built up is still owed, so it is carried as it was and he is named. */
      const lacks = p.category !== 'company' && !p.left ? ['last_day'] : now.missing;
      if (lacks.length && settledFor && p.came_back && p.category === 'company') without.push({ person_id: p.person_id, name: p.name, missing: lacks, came_back: true, paid_to: p.paid_to });
      if (lacks.length && !settledFor) { if (p.category === 'company' || known) without.push({ person_id: p.person_id, name: p.name, missing: lacks }); if (!known && !settled) continue; }
      const carried = lacks.length > 0 && !settledFor;
      const line = { person_id: p.person_id, name: p.name, days: now.days ?? 0, basic: now.basic ?? 0, closing: settledFor ? 0 : carried ? opening : now.amount, opening, settled, leave: mine.filter((x) => x.on >= month).reduce((a, x) => a + x.leave, 0),
        found: known || carried || (settledFor && settledFor.on < month) ? 0 : (owed(p, before).amount || 0) };
      if (line.closing || line.opening || line.found || line.settled) lines.push(line);
    }
    return { month, end, last, lines, without, leave: lines.reduce((a, l) => a + l.leave, 0), total: monthOfService(lines), started: months[0]?.month || null, months };
  };
  /* The next month to record: the one after the last that stands, or any
     finished month when none does. */
  const nextOf = (months, now) => {
    const done = prevMonth(monthOf(now)); if (!months.length) return { month: done, first: true, why: null };
    let m = months[0].month; const have = new Set(months.map((x) => x.month));
    while (have.has(m)) m = nextMonth(m);
    const later = months.find((x) => x.month > m);
    if (later) return { month: m, why: `${monthName(m)} was undone after ${monthName(later.month)} was recorded. Undo ${monthName(later.month)} first, then record both again.` };
    return { month: m, why: m > done ? `${monthName(m)} is not over yet. It can be recorded from 1 ${monthName(nextMonth(m))}.` : null };
  };

  const paymentRows = async () => (await q(`SELECT s.id::int AS id, s.person_id::int AS person_id, d.full_name AS name, (SELECT min(x.external_id) FROM driver_platform_id x WHERE x.driver_id = d.id AND x.detached_at IS NULL) AS ext_id, to_char(s.last_day, 'YYYY-MM-DD') AS last_day, s.service_amount::float AS service_amount, s.leave_days::float AS leave_days, s.leave_amount::float AS leave_amount, s.taken_off::float AS taken_off, s.taken_off_why,
        s.paid::float AS paid, s.difference_why, to_char(s.paid_on, 'YYYY-MM-DD') AS paid_on, s.bank_ref, s.entered_by, s.approved_by, s.refused_by, s.refused_why, s.undone_by, s.undone_why, s.last_money_id::int AS last_money_id FROM service_payment s JOIN driver d ON d.id = s.person_id ORDER BY s.id DESC LIMIT 300`))
    .map((r) => ({ ...r, state: r.undone_by ? 'undone' : r.refused_by ? 'turned down' : r.approved_by ? 'agreed' : 'waiting' }));

  /* ── what the page reads ───────────────────────────────────────────── */
  app.get('/api/pay/service', gated(async () => {
    const now = today(); const nameOf = await fleetNames(q); const w = await readWork(q, { on: now }); const r = w.rules;
    const payments = await paymentRows(); const done = payments.filter((p) => ['agreed', 'waiting'].includes(p.state));
    /* What had built up when this month began, on the wage of that day: a raise
       this month is a cost of this month, over all his years. */
    const w0 = new Map((await readWork(q, { on: addDays(monthOf(now), -1) })).people.map((p) => [p.person_id, p]));
    const people = []; const leavers = [];
    for (const p of w.people) {
      const base = { person_id: p.person_id, name: p.name, ext_id: p.ext_id, fleet_name: p.fleet_id ? nameOf(p.fleet_id) : null, joined: p.joined, basic_wage: p.basic ? A(p.basic.fils) : null, basic_from: p.basic?.from || null, opening_unpaid: p.before };
      if (p.left) {
        const x = lastPay(p, r); const mine = done.find((x) => x.person_id === p.person_id && x.last_day >= (p.joined || x.last_day)) || null;
        leavers.push({ ...base, last_day: p.left, pay_by: addDays(p.left, r.pay_within_days), late: !mine && addDays(p.left, r.pay_within_days) < now, missing: x.missing, missing_words: x.missing.length ? needWords(x.missing) : null, days: x.service?.days ?? null, under: x.service?.under ?? null, service_amount: x.service ? A(x.service.amount) : null, leave_days: x.leave_days ?? null, leave_amount: x.leave == null ? null : A(x.leave), total: x.total == null ? null : A(x.total), payment: mine ? { id: mine.id, state: mine.state, last_day: mine.last_day } : null });
        continue;
      }
      const s = serviceOn({ joined: p.joined, absences: p.absences, on: now, before: p.before, basic: p.basic?.fils ?? null, rules: r });
      const at = serviceOn({ joined: p.joined, absences: p.absences, on: addDays(monthOf(now), -1), before: p.before, basic: w0.get(p.person_id)?.basic?.fils ?? p.basic?.fils ?? null, rules: r });
      people.push({ ...base, missing: s.missing, missing_words: s.missing.length ? needWords(s.missing, p) : null, days: s.days ?? null, unpaid: s.unpaid ?? null, under: s.under ?? null, year_on: s.year_on ?? null, wage_days: s.wage_days ?? null, amount: s.missing.length ? null : A(s.amount), capped: s.capped === true,
        this_month: s.missing.length ? null : A(s.amount - at.amount), not_said: !!p.joined && p.joined < r.record_from && !p.before, came_back: p.came_back, paid_to: p.came_back ? p.paid_to : null });
    }
    const known = people.filter((p) => !p.missing.length); const months = await standingMonths(q); const next = nextOf(months, now); const add = (k) => A(known.reduce((a, p) => a + toFils(p[k]), 0));
    const draft = next.why ? null : await workOutMonth(q, next.month);
    return { today: now, record_from: r.record_from, people, leavers: leavers.sort((a, b) => (a.last_day < b.last_day ? 1 : -1)), payments, confirmed: w.confirmed,
      totals: { people: people.length, known: known.length, under: known.filter((p) => p.under).length, owed: add('amount'), this_month: add('this_month'), leavers: leavers.filter((l) => !l.payment).length },
      months: months.map((m) => ({ ...m, month_name: monthName(m.month) })).reverse(),
      next: { month: next.month, month_name: monthName(next.month), first: next.first === true, why_not: next.why, people: draft?.lines.length ?? null, cost: draft ? A(draft.total.cost) : null, without: draft?.without.length ?? null },
      choices: next.first ? Array.from({ length: 6 }, (_, i) => { let m = next.month; for (let k = 0; k < i; k += 1) m = prevMonth(m); return { month: m, name: monthName(m) }; }) : null,
      rules: { first_days: r.service_first_days, first_years: r.service_first_years, after_days: r.service_after_days, least_years: r.service_least_years, most_years: r.service_most_years, within: r.pay_within_days } };
  }));

  /* ── a month of it, in the cost book ───────────────────────────────── */
  app.post('/api/pay/service/month', write(async (tq, b, by, { dry, ip }) => {
    const month = aMonth(b.month); const now = today(); if (monthEnd(month) >= now) no(`${monthName(month)} is not over yet, so what built up in it is not final.`);
    const next = nextOf(await standingMonths(tq), now);
    if (!next.first && month !== next.month) clash(next.why && month < next.month ? `${monthName(month)} is recorded already.` : `Months are recorded in order, because each starts where the last one ended. ${next.why || `${monthName(next.month)} is next.`}`);
    if (next.why) clash(next.why);
    /* A payment of this month that nobody has answered yet would be left out, and
       could never be approved afterwards: the month it belongs to is recorded. */
    const [wait] = await tq(`SELECT d.full_name AS name, to_char(s.paid_on, 'YYYY-MM-DD') AS on FROM service_payment s JOIN driver d ON d.id = s.person_id WHERE s.approved_by IS NULL AND s.refused_by IS NULL AND s.undone_by IS NULL AND s.paid_on BETWEEN $1::date AND $2::date ORDER BY s.id LIMIT 1`, [month, monthEnd(month)]);
    if (wait) clash(`What ${wait.name} was paid on ${wait.on} waits for a second person. Approve it or turn it down first: once ${monthName(month)} is recorded it cannot go into it.`);
    const m = await workOutMonth(tq, month); const t = m.total; const n = m.lines.length;
    if (!n && !m.without.length) no(`Nobody had any end of service in ${monthName(month)}, so there is nothing to record.`);
    if (!n) no(`Nothing can be worked out: ${drivers(m.without.length)} ${m.without.length === 1 ? 'has' : 'have'} no joining date or no basic wage on file. Record those on Contracts first.`, { without: m.without.slice(0, 50) });
    let entry = null; let need = { needs: false, why: null };
    if (t.cost) {
      await costTools.oneAtATime(tq); const type = await costTools.typeOf(tq, SERVICE); const gross = A(t.cost);
      need = await costTools.second(tq, type, gross, m.end); const book = await costTools.bookDays(tq, month, m.end, b.late === true, 'This month\u2019s end of service');
      entry = await costTools.insert(tq, { category: SERVICE, belongs_to: 'office', fleet_id: null, plate: null, person_id: null, bill_date: m.end, service_from: month, service_to: m.end, book_from: book.from, book_to: book.to, late_for: book.late, net: null, vat: null, gross, people: n,
        description: `End of service of ${monthName(month)}, one total for ${drivers(n)}`, no_proof_why: 'Worked out by the app from the joining dates, the basic wages and the leave record', needs_second: need.needs, second_why: need.why, entered_by: by, ip }, [{ bearer: 'company', amount: gross }]);
    } else { const shutM = await closedMonthRefusal(tq, [month]); if (shutM) clash(shutM); }
    const [row] = await tq(`INSERT INTO service_month (month, people, without, opening, found, settled, closing, cost, cost_entry_id, recorded_by) VALUES ($1::date, $2, $3, $4::numeric, $5::numeric, $6::numeric, $7::numeric, $8::numeric, $9, $10) RETURNING id`, [month, n, m.without.length, A(t.opening), A(t.found), A(t.settled), A(t.closing), A(t.cost), entry, by]);
    await tq(`INSERT INTO service_month_person (month_id, person_id, service_days, basic_wage, opening, found, settled, closing) SELECT $2::bigint, x.person_id, x.days, x.basic, x.opening, x.found, x.settled, x.closing FROM jsonb_to_recordset($1::jsonb) AS x(person_id bigint, days int, basic numeric, opening numeric, found numeric, settled numeric, closing numeric)`,
      [JSON.stringify(m.lines.map((l) => ({ person_id: l.person_id, days: l.days, basic: A(l.basic), opening: A(l.opening), found: A(l.found), settled: A(l.settled), closing: A(l.closing) }))), row.id]);
    await audit(tq, { by, ip, action: 'end_of_service', why: `recorded ${monthName(month)}`, payload: { month, people: n, cost: A(t.cost) } });
    return { id: dry ? null : Number(row.id), month, people: n, without: m.without.length, needs_second: need.needs, opening: A(t.opening), found: A(t.found), settled: A(t.settled), closing: A(t.closing), cost: A(t.cost), leave_paid: A(m.leave),
      lacks: m.without.slice(0, 50).map((x) => ({ person_id: x.person_id, name: x.name, words: needWords(x.missing, x) })),
      sentence: `End of service for ${monthName(month)}: ${aed(A(t.cost))} for ${drivers(n)}, one total in the cost book.${m.leave ? ` ${aed(A(m.leave))} of it is leave that those who left had not used.` : ''}${t.found ? ` ${aed(A(t.found))} had built up before ${monthName(month)} and is in no month\u2019s cost.` : ''}${m.without.length ? ` ${drivers(m.without.length)} ${m.without.length === 1 ? 'is' : 'are'} not in it: something is missing.` : ''}${need.needs ? ' It counts once a second person approves it.' : ''}` };
  }));

  /* ── what a driver who left was paid ───────────────────────────────── */
  app.post('/api/pay/service/paid', write(async (tq, b, by, { dry, ip }) => {
    const p = await personOf(tq, b.person_id); const now = today(); const w = await readWork(tq, { on: now, also: [p.id] }); const me = w.people.find((x) => x.person_id === p.id);
    if (!me.left) no(`${p.name} is not marked as gone. Set Cancelled and his last working day on Category first.`);
    const x = lastPay(me, w.rules); if (x.missing.length) no(`What he is owed cannot be worked out: ${needWords(x.missing)} ${x.missing.length === 1 ? 'is' : 'are'} not on file. Record ${x.missing.length === 1 ? 'it' : 'them'} on Contracts first.`, { missing: x.missing });
    const [have] = await tq(`SELECT to_char(last_day, 'YYYY-MM-DD') AS last FROM service_payment WHERE person_id = $1 AND last_day >= $2::date AND refused_by IS NULL AND undone_by IS NULL ORDER BY id DESC LIMIT 1`, [p.id, me.joined]); if (have) clash(`What ${p.name} was paid for this service, with ${have.last} as his last day, is recorded already.${have.last === me.left ? '' : ` Category now says ${me.left}.`} Undo that line first if it is wrong.`);
    const on = day(b.paid_on, 'The day it was paid'); if (on > now) no('That day is in the future. Record the payment on the day it is made.'); if (on < me.left) no(`He left on ${me.left}. This is paid on that day or after it.`);
    const [last] = await tq(`SELECT id FROM last_money WHERE person_id = $1 AND refused_by IS NULL AND undone_by IS NULL AND last_day >= $2::date AND service_amount + leave_amount > 0 ORDER BY id DESC LIMIT 1`, [p.id, me.joined]); if (last) clash(`End of service is in ${p.name}\u2019s last money, on Leaving drivers. Record the payment there.`);
    const ref = text(b.ref, 'The bank reference', 120); if (!ref) no('Type the bank\u2019s reference, or how it was paid, so it can be found again.');
    const off = blank(b.taken_off) ? 0 : toFils(money(b.taken_off, 'What was taken off', { zero: true })); const offWhy = off ? reason(b.taken_off_why, 'Say what he owed that was taken off, such as an advance.') : null;
    const paid = toFils(money(b.paid, 'What was paid', { zero: true })); const apart = paid + off - x.total; const why = text(b.why, 'The reason');
    /* WHAT IS TAKEN OFF HAS TO STAND ON THE ACCOUNT, line by line, because the
       approval writes it there. Until 2026-12-28 any figure was taken and
       nothing was written, so the driver still showed as owing what had been
       kept back. */
    const took = off ? share(off, await accountOwed(tq, p.id)) : null;
    if (took?.over) no(`${off === took.over ? 'Nothing' : `Only ${aed(A(off - took.over))}`} stands on ${p.name}\u2019s account as an advance or a deduction, so ${aed(A(off))} cannot be taken off. Record what the driver owes on Advance or deduction first. Cash still held is taken off on Leaving drivers.`);
    if (off > x.total) no(`He is owed ${aed(A(x.total))}, so no more than that can be taken off.`);
    if (apart && (!why || why.length < 3)) no(`It comes to ${aed(A(x.total))}${off ? ` and ${aed(A(off))} was taken off` : ''}, so ${aed(A(x.total - off))} is left to pay. ${aed(A(paid))} is ${aed(Math.abs(A(apart)))} ${apart > 0 ? 'more' : 'less'}. Say why.`, { needs_why: true });
    await holdOpen(tq); const shut = await closedMonthRefusal(tq, [on]); if (shut) clash(shut);
    const counted = (await standingMonths(tq)).find((m) => m.month === monthOf(on)); if (counted) clash(`End of service for ${monthName(monthOf(on))} is recorded already, without this payment. Undo that month first, then record it again.`);
    const [row] = await tq(`INSERT INTO service_payment (person_id, last_day, service_amount, leave_days, leave_amount, taken_off, taken_off_why, paid, difference_why, paid_on, bank_ref, worked_out, entered_by) VALUES ($1, $2::date, $3::numeric, $4::numeric, $5::numeric, $6::numeric, $7, $8::numeric, $9, $10::date, $11, $12::jsonb, $13) RETURNING id`,
      [p.id, me.left, A(x.service.amount), x.leave_days, A(x.leave), A(off), offWhy, A(paid), apart ? why : null, on, ref, JSON.stringify({ joined: me.joined, basic: A(me.basic.fils), days: x.service.days, unpaid: x.service.unpaid }), by]);
    await audit(tq, { by, ip, action: 'end_of_service', person: p.id, why: ref, payload: { paid: A(paid), taken_off: A(off), on } });
    const due = addDays(me.left, w.rules.pay_within_days);
    return { id: dry ? null : Number(row.id), service_amount: A(x.service.amount), leave_days: x.leave_days, leave_amount: A(x.leave), total: A(x.total), checks: [on <= due ? { ok: true, text: `Paid within ${w.rules.pay_within_days} days of his last day.` } : { ok: false, text: `It was due by ${due}, ${w.rules.pay_within_days} days after his last day.` }, ...(off ? [{ ok: true, text: `Written on the account when it is approved: ${offWords(took)}.` }] : [])],
      sentence: `${p.name}: ${aed(A(x.service.amount))} end of service and ${aed(A(x.leave))} for ${x.leave_days > 0 ? x.leave_days : 0} days of leave he did not use.${off ? ` ${aed(A(off))} was taken off.` : ''} ${aed(A(paid))} paid on ${on}. It goes against what had built up once a second person approves it.` };
  }));

  /* ── a second person, and undoing ──────────────────────────────────── */
  const monthRow = async (tq, v) => { const [m] = await tq(`SELECT id, cost_entry_id, undone_by, to_char(month, 'YYYY-MM-DD') AS m FROM service_month WHERE id = $1::bigint FOR UPDATE`, [id(v, 'That month')]); if (!m) missing('There is no such line.'); return m; };
  const payRow = async (tq, v) => { const [p] = await tq(`SELECT s.*, to_char(s.paid_on, 'YYYY-MM-DD') AS on, d.full_name AS name FROM service_payment s JOIN driver d ON d.id = s.person_id WHERE s.id = $1::bigint FOR UPDATE OF s`, [id(v, 'That payment')]); if (!p) missing('There is no such line.'); return p; };
  const openFor = async (tq, p) => { await holdOpen(tq); const shut = await closedMonthRefusal(tq, [p.on]); if (shut) clash(shut); const c = (await standingMonths(tq)).find((m) => m.month === monthOf(p.on)); if (c) clash(`End of service for ${monthName(monthOf(p.on))} is recorded already. Undo that month first.`); };
  app.post('/api/pay/service/answer', write(async (tq, b, by, o) => {
    if (!blank(b.month_id)) { const m = await monthRow(tq, b.month_id); if (!m.cost_entry_id) clash('That month came to nothing, so there is no cost to answer.'); return costTools.answer(tq, { id: String(m.cost_entry_id), answer: b.answer, why: b.why }, by, o); }
    const p = await payRow(tq, b.payment_id); if (p.approved_by || p.refused_by) clash('That was already answered.');
    if (b.answer === 'refuse') { await tq(`UPDATE service_payment SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [p.id, by, reason(b.why, 'Say why it is turned down.')]); return { id: Number(p.id), sentence: 'Turned down. It is in no total.' }; }
    if (b.answer !== 'approve') no('Say whether you approve it or not.'); refuseOwn(no, by, p.entered_by, 'A second person must approve it: you entered it yourself.');
    await openFor(tq, p);
    /* In the same transaction: what was taken off comes off the account. */
    const off = toFils(p.taken_off); let wrote = '';
    if (off) {
      await tq(`SELECT pg_advisory_xact_lock(hashtext('driver_ledger:' || $1::text))`, [p.person_id]);
      const t = share(off, await accountOwed(tq, Number(p.person_id))); if (t.over) clash(`Less stands on ${p.name}\u2019s account now than was taken off: ${aed(A(t.over))} of it was paid or corrected since. Turn this down and record it again.`);
      await writeTakes(tq, { person: { id: Number(p.person_id), name: p.name }, off: t, on: p.on, by, ip: o.ip, ref: refOf(p), words: 'End of service' }); wrote = ` The ${aed(A(off))} that was taken off is written on the account: ${offWords(t)}.`;
    }
    await tq(`UPDATE service_payment SET approved_by = $2, approved_at = now() WHERE id = $1`, [p.id, by]);
    await audit(tq, { by, ip: o.ip, action: 'end_of_service', person: Number(p.person_id), why: p.bank_ref, payload: { payment: Number(p.id), answer: 'approved' } });
    return { id: Number(p.id), sentence: `Approved: ${aed(Number(p.paid))} to ${p.name}. It goes against what had built up in ${monthName(monthOf(p.on))}.${wrote}` };
  }));
  app.post('/api/pay/service/undo', write(async (tq, b, by, o) => {
    if (!blank(b.month_id)) {
      const m = await monthRow(tq, b.month_id); const later = (await standingMonths(tq)).filter((x) => x.month > m.m).at(-1); if (later) clash(`${monthName(later.month)} was recorded after it and starts where it ended. Undo ${monthName(later.month)} first.`);
      if (m.cost_entry_id) return costTools.reverse(tq, { id: String(m.cost_entry_id), why: b.why }, by, o);
      const nil = reason(b.why, 'Say why it is undone.'); if (m.undone_by) clash('That was already undone.');
      await tq(`UPDATE service_month SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [m.id, by, nil]);
      await audit(tq, { by, ip: o.ip, action: 'end_of_service', why: nil, payload: { month: m.m, undone: true } });
      return { id: Number(m.id), sentence: `${monthName(m.m)} is undone. It had come to nothing, so no cost changes. It can be recorded again.` };
    }
    const p = await payRow(tq, b.payment_id); if (p.refused_by) clash('That was turned down, so it is in no total already.'); if (p.undone_by) clash('That was already undone.');
    if (p.last_money_id) clash(`This is a part of ${p.name}\u2019s last money. Take it back on Leaving drivers, which takes back all of it.`);
    const why = reason(b.why, 'Say why it is undone.'); let lines = [];
    if (p.approved_by) { await openFor(tq, p); await tq(`SELECT pg_advisory_xact_lock(hashtext('driver_ledger:' || $1::text))`, [p.person_id]); lines = await undoLines(tq, { person: p.person_id, ref: refOf(p), by, ip: o.ip, note: `End of service undone: ${why}` }); }
    await tq(`UPDATE service_payment SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [p.id, by, why]);
    await audit(tq, { by, ip: o.ip, action: 'end_of_service', person: Number(p.person_id), why, payload: { payment: Number(p.id), undone: true } });
    return { id: Number(p.id), sentence: `The payment to ${p.name} is undone. What the company owes stands again${lines.length ? ', and so does what the driver owes: the lines on the account are taken back too' : ''}. The line stays on the list.` };
  }));
}

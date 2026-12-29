/* THE PAY RUN: worked out by the app, checked, approved by a second person,
   paid, and compared with what was paid.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 5.9 to 5.12; sql/schema_v164.sql; the sum is
   src/pay/engine.js.

     GET  /api/pay/run?month=     the month's runs, person by person   GATED
     POST /api/pay/run/prepare    work the month out and keep it
     POST /api/pay/run/decide     over a limit: how much comes off, or leave
                                  him out of this run
     POST /api/pay/run/approve    a second person. Writes the driver accounts
     POST /api/pay/run/drop       a run nobody approved is put aside
     POST /api/pay/run/paid       what reached him, and the reason when it is
                                  not what the run said
     POST /api/pay/run/undo       one approved line, undone as a whole

   MORE THAN ONE RUN A MONTH. Pay that is final is paid on payday and the rest a
   few days later, so a person who waits is left out with the reason and whose
   job it is, and comes in with the next run. Nobody is in two standing runs of
   one month, and nobody whose salary was typed on Monthly payroll is in one.

   WHAT AN APPROVED LINE WRITES, all or nothing, all with one source_ref:
     salary          his Driver pay (the figure on the Income Statement)
     salik           his share of the month's tolls, in full
     deduction_taken what came off for tolls, fines and damage
     repayment       what came off for his advance
     kept_from_pay   the whole of what was kept, so what he is still owed is
                     what will be transferred
     deduction_given_back and given_back_in_pay
                     what an earlier run took for a deduction that was corrected
                     or waived since (src/pay/facts.js backOf), given back
   Money for an unauthorized trip that is to come from his pay is in
   kept_from_pay alone: it stands on his account in a book of its own.
   What a limit left for later stays on his account as owed.

   A MONTH OF NO PAY IS A LINE OF 0.00 (sql/schema_v165.sql), for a driver who
   drove in it. Somebody who did nothing and is owed nothing is not in the run
   at all: he would be a payslip about nothing.

   PAID ON WHAT IS KNOWN (RUN, finding M16; src/pay/settle.js). A driver could
   wait for ever for something nobody here can clear: a trip without a fare, or a
   day Uber never put on its statement (21 of 126 drivers of November on a
   practice copy, 2026-12-28). A named person may now pay him on what is known,
   Uber's own fee standing in, with a reason; another person approves the run.
   When Uber has filed the rest, the month is worked out again and the difference
   is a line of its own in the next run. Every other reason still holds him.

   A TRIAL MONTH IS WORKED OUT AND NOT APPROVED. The rules say which month is
   the first one paid by them. Until 2026-12-25 nothing read that: the trial of
   December could be approved, and paid beside what payroll paid. */
import { dubaiIso } from '../src/util.js';
import { makeNetSplit } from './net_split.js';
import { fleetNames } from './cost_statement.js';
import { closedMonthRefusal, monthOf, monthEnd, monthName, nextMonth, holdOpen } from './period_lock.js';
import { payForms, audit, accountLine, undoLines, no, missing, clash, blank, text, reason, day, aMonth, id, money, aed, same, r2 } from './pay_form.js';
import { shownPay } from './pay_routes.js';
import { workMonth, waitsOf } from '../src/pay/estimate.js';
import { matchTolls } from '../src/toll_match.js';
import { fromBefore } from '../src/pay/settle.js';
import { versionFor, trialOf } from '../src/pay/rules.js';
import { takeOff, overLimits, toFils, PLAN_WORDS, KNOWN_ENOUGH } from '../src/pay/engine.js';
import { limitsOn, prevMonth, ruleVersions } from '../src/pay/facts.js';
import { refuseOwn } from './access/actor.js';

const A = (f) => (f == null ? null : Math.round(f) / 100);
const refOf = (p) => `pay_run:${p.run_id}:${p.id}`;
const people = (n) => `${n} ${n === 1 ? 'driver' : 'drivers'}`;
/* What is compared at approval: a figure that moved since the run was worked
   out is a run nobody checked. Every figure the approval writes or keeps is in
   it: a refund that grew while nothing was charged moved only what is kept for
   next month, and the run kept the old amount. */
const seal = (r) => JSON.stringify([r.plan, r.pay, r.base, r.share, r.salary, r.tips, r.tolls?.charged ?? null, r.tolls?.carry_in ?? null, r.tolls?.carry_out ?? null, r.take_off?.total ?? null, r.given_back || 0, (r.from_before || []).map((b) => [b.row, b.amount]), r.waits.map((w) => w.code)]);
/* What a named person may pay on what is known: only reasons Uber alone can clear. */
const mayBeKnown = (r) => r.pay != null && r.waits.length > 0 && r.waits.every((w) => KNOWN_ENOUGH.includes(w.code));
/* Nothing to pay, to take, to give back or to keep, and he completed no trip.
   A part month nobody has decided on changes nothing for a man with nothing. */
const nothing = ({ f, r }) => !f.trips && r.pay === 0 && !r.given_back && !r.tolls?.cost && !r.tolls?.refund && r.waits.every((w) => w.code === 'part_month');

export function payRunRoutes(app, { q, wrap, tx, F, W }) {
  const { gated, write: save } = payForms({ q, wrap, tx, unique: { pay_run_waiting_uq: 'A run for that month already waits. Approve it or put it aside first.' } });
  const today = () => dubaiIso();
  const write = (fn) => save(async (tq, b, by, o) => {
    if (o.fleet) no('A pay run covers the whole company: a driver can work for both fleets in one month. Choose every fleet.');
    await tq(`SELECT pg_advisory_xact_lock(hashtext('pay_run'))`);
    return fn(tq, b, by, o);
  }, { gate: true });
  const runOf = async (tq, v) => { const [r] = await tq(`SELECT r.*, to_char(r.month, 'YYYY-MM-DD') AS m FROM pay_run r WHERE r.id = $1::bigint FOR UPDATE`, [id(v, 'That run')]); if (!r) missing('There is no such pay run.'); return r; };
  const waiting = (r) => { if (r.dropped_by) clash('That run was put aside.'); if (r.approved_by) clash('That run was already approved.'); };
  /* Everybody whose salary for the month stands already: by a run, or typed. */
  const standing = async (tq, month) => new Map((await tq(`SELECT person_id::text AS p, bool_or(source_ref LIKE 'pay_run:%') AS by_run, sum(-amount)::float AS amount FROM driver_ledger_standing
      WHERE type_code = 'salary' AND effective_on BETWEEN $1::date AND $2::date GROUP BY 1`, [month, monthEnd(month)])).map((r) => [Number(r.p), r]));

  /* WHAT THE BANK SAID of each line of a run: the file that took it, or else the
     last file he is in, and the last answer in it (Stage 10,
     api/bank_file_routes.js). A run paid by a bank
     file is not paid as a whole any more: recording "the payment" for everybody
     wrote a payment to a driver whose line the bank had sent back. */
  const bankSays = async (rq, runId) => new Map((await rq(`SELECT DISTINCT ON (fp.run_person_id) fp.run_person_id::text AS p, f.file_no, a.answer, a.why, to_char(a.answered_on, 'YYYY-MM-DD') AS on
      FROM bank_file_person fp JOIN bank_file f ON f.id = fp.file_id LEFT JOIN LATERAL (SELECT answer, why, answered_on FROM bank_answer WHERE file_person_id = fp.id ORDER BY id DESC LIMIT 1) a ON true
      WHERE f.run_id = $1::bigint ORDER BY fp.run_person_id, (a.answer IS NOT DISTINCT FROM 'accepted') DESC, f.file_no DESC`, [runId])).map((r) => [Number(r.p), { file_no: r.file_no, answer: r.answer || null, why: r.why || null, on: r.on || null }]));

  /* ── what the page reads ───────────────────────────────────────────── */
  app.get('/api/pay/run', gated(async (req) => {
    const now = today(); const month = blank(req.query.month) ? prevMonth(monthOf(now)) : aMonth(req.query.month);
    const runs = await q(`SELECT r.id::int AS id, r.version_id::int AS version_id, r.prepared_by, to_char(r.prepared_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS prepared_at, r.approved_by, to_char(r.approved_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS approved_at,
        r.dropped_by, r.dropped_why FROM pay_run r WHERE r.month = $1::date ORDER BY r.id`, [month]);
    const rows = await q(`SELECT p.*, p.id::int AS id, p.run_id::int AS run_id, p.person_id::int AS person_id, p.pay::float AS pay, p.base::float AS base, p.pct::float AS pct, p.tolls::float AS tolls, p.deductions::float AS deductions, p.advance::float AS advance, p.transfer::float AS transfer, p.take::float AS take, p.toll_carry_out::float AS kept_over,
        p.paid_amount::float AS paid_amount, to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on, (s.id IS NOT NULL) AS stands, (SELECT note FROM driver_ledger c WHERE c.reverses_id = p.salary_entry_id) AS undone FROM pay_run_person p JOIN pay_run r ON r.id = p.run_id
        LEFT JOIN driver_ledger_standing s ON s.id = p.salary_entry_id WHERE r.month = $1::date ORDER BY p.name, p.id`, [month]);
    const nameOf = await fleetNames(q); const bank = new Map(); for (const r of runs) for (const [k, v] of await bankSays(q, r.id)) bank.set(k, v);
    const shape = (p, r) => {
      const res = shownPay(p.result, { whole: true });
      const state = p.left_out ? 'left out' : p.salary_entry_id ? (p.stands ? (p.paid_on || p.transfer === 0 ? 'paid' : 'approved') : 'undone') : r.approved_by ? 'left out' : p.state;
      return { id: p.id, run_id: p.run_id, person_id: p.person_id, name: p.name, ext_id: p.result.ext_id ?? null, fleet_id: p.fleet_id, fleet_name: p.fleet_id ? nameOf(p.fleet_id) : null, plan: p.plan, plan_label: PLAN_WORDS[p.plan], state,
        base: p.base, pct: p.pct, share: res.share, salary: res.salary, tips: res.tips, leave: res.leave, pay: p.pay, tolls: p.tolls, deductions: p.deductions, advance: p.advance, given_back: res.given_back || 0, transfer: p.transfer, kept_over: p.kept_over, take: p.take,
        waits: res.waits, may_be_known: !p.salary_entry_id && mayBeKnown(p.result), known: p.result.known || null, from_before: (p.result.from_before || []).map((b) => ({ month: b.month, month_name: monthName(b.month), amount: A(b.amount), left: A(b.left) })), breaches: res.breaches, lines: res.lines, near_step: res.near_step, decided_by: p.decided_by, decided_why: p.decided_why, undone: p.undone || null, bank: bank.get(p.id) || null,
        paid_amount: p.paid_amount, paid_on: p.paid_on, paid_ref: p.paid_ref, paid_by: p.paid_by, difference: p.paid_amount == null || p.transfer == null ? null : r2(p.paid_amount - p.transfer), difference_why: p.difference_why };
    };
    const out = runs.map((r) => {
      const mine = rows.filter((p) => p.run_id === r.id).map((p) => shape(p, r));
      const pays = mine.filter((p) => ['ready', 'approved', 'paid'].includes(p.state)); const sum = (k, of = pays) => r2(of.reduce((a, p) => a + (p[k] || 0), 0));
      const paid = pays.filter((p) => p.paid_on);
      return { ...r, state: r.dropped_by ? 'put aside' : !r.approved_by ? 'waiting' : pays.length && pays.every((p) => p.state === 'paid') ? 'paid' : 'approved', people: mine,
        totals: { drivers: pays.length, company: sum('share'), hotel: sum('salary'), tips: sum('tips'), leave: sum('leave'), pay: sum('pay'), tolls: sum('tolls'), deductions: sum('deductions'), advance: sum('advance'), given_back: sum('given_back'), from_before: r2(pays.reduce((a, p) => a + p.from_before.reduce((x, b) => x + b.amount, 0), 0)), transfer: sum('transfer'), company_drivers: pays.filter((p) => p.plan === 'company').length, hotel_drivers: pays.filter((p) => p.plan === 'hotel').length },
        paid: { drivers: paid.length, amount: sum('paid_amount', paid), difference: sum('difference', paid), differ: paid.filter((p) => p.difference).length } };
    });
    const have = await standing(q, month); const typed = [...have.values()].filter((x) => !x.by_run);
    const live = out.find((r) => r.state === 'waiting'); const over = monthEnd(month) < now;
    const shut = await closedMonthRefusal(q, [month]);
    /* Everybody who was paid on what was known, whatever month is on the screen:
       what still waits for Uber, what goes into the next run, what is settled. */
    const owedBack = [...(await fromBefore({ q, netSplit: makeNetSplit({ q, F, W }), before: nextMonth(monthOf(now)), today: now, all: true })).values()].flat()
      .map((x) => ({ person_id: x.person_id, name: x.name, month: x.month, month_name: monthName(x.month), why: x.why, by: x.by, on: x.on, was: A(x.was), now: A(x.now), amount: A(x.amount), state: x.settled ? 'settled' : x.ready ? (x.amount ? 'next' : 'same') : 'waits', waits_for: x.waits_for || null, settled: x.settled ? { ...x.settled, amount: A(x.settled.amount), month_name: x.settled.month ? monthName(x.settled.month) : null } : null }));
    const nil = (await q(`SELECT person_id FROM pay_nothing_due WHERE month = $1::date AND undone_at IS NULL`, [month])).length;
    const ver = versionFor(await ruleVersions(q), month); const trial = trialOf(month, ver?.rules);
    return { month, month_name: monthName(month), today: now, over, trial, runs: out, on_known: owedBack, nothing_due: nil, typed: { drivers: typed.length, amount: r2(typed.reduce((a, x) => a + x.amount, 0)) },
      months: (await q(`SELECT to_char(x, 'YYYY-MM-DD') AS m FROM generate_series(date_trunc('month', $1::date) - interval '11 months', date_trunc('month', $1::date), interval '1 month') x ORDER BY 1 DESC`, [now])).map((r) => ({ month: r.m, name: monthName(r.m) })),
      can_prepare: over && !live && !shut && !!ver, why_not: !ver ? `No approved pay rules cover ${monthName(month)}.` : !over ? `${monthName(month)} is not over yet. The run can be worked out from 1 ${monthName(nextMonth(month))}.` : shut || (live ? 'A run already waits.' : null) };
  }));

  /* ── work it out ───────────────────────────────────────────────────── */
  app.post('/api/pay/run/prepare', write(async (tq, b, by, { dry, ip }) => {
    const month = aMonth(b.month); const now = today();
    if (monthEnd(month) >= now) no(`${monthName(month)} is not over yet, so nothing in it is final.`);
    const shut = await closedMonthRefusal(tq, [month]); if (shut) clash(shut);
    const [w] = await tq(`SELECT id FROM pay_run WHERE month = $1::date AND approved_by IS NULL AND dropped_by IS NULL`, [month]);
    if (w) clash(`A run for ${monthName(month)} already waits. Approve it or put it aside first.`);
    /* Who had the car at each crossing, as things stand NOW. The collector looks
       every hour, and for two months back: a driver moved from a fixed salary to
       commission in between was charged AED 100 for a toll in a hotel job, with
       nothing to say that a person had to look (2026-12-29). */
    await matchTolls(tq, { since: month });
    const done = await workMonth({ q: tq, netSplit: makeNetSplit({ q: tq, F, W }), month, today: now });
    if (done.why || !done.facts.version) no(`No approved pay rules cover ${monthName(month)}.`);
    const have = await standing(tq, month);
    /* A driver with trips and no plan is somebody to pay whom nobody can: he is
       listed as waiting, never left out in silence. */
    const nil = new Set((await tq(`SELECT person_id::text AS p FROM pay_nothing_due WHERE month = $1::date AND undone_at IS NULL`, [month])).map((x) => Number(x.p)));
    const could = done.rows.filter(({ f, r }) => (['company', 'hotel'].includes(r.plan) || (r.plan === 'none' && f.trips)) && !have.has(f.person_id) && !nil.has(f.person_id));
    const all = could.filter((x) => !nothing(x)); const idle = could.length - all.length; const trial = trialOf(month, done.facts.rules);
    if (!all.length) no(have.size ? `Everybody of ${monthName(month)} is already paid or recorded.` : `Nobody has pay for ${monthName(month)}.`);
    const [run] = await tq(`INSERT INTO pay_run (month, version_id, prepared_by) VALUES ($1::date, $2::bigint, $3) RETURNING id`, [month, done.facts.version.id, by]);
    const count = { ready: 0, waiting: 0, stopped: 0 }; let transfer = 0; let pay = 0;
    const lines = all.map(({ f, r }) => {
      const state = r.waits.length || r.pay == null ? 'waiting' : r.breaches.length ? 'stopped' : 'ready';
      count[state] += 1; if (state === 'ready') { transfer += r.transfer; pay += r.pay; }
      const off = r.take_off || { tolls: 0, advance: 0, deductions: [] };
      return { person_id: f.person_id, name: f.name || `driver ${f.person_id}`, fleet_id: f.fleet_id, plan: r.plan, state, base: A(r.base), pct: r.pct, pay: A(r.pay), tolls: A(off.tolls), toll_carry_out: A(r.tolls?.carry_out || 0), deductions: A(off.deductions.reduce((a, d) => a + d.take, 0)), advance: A(off.advance), transfer: A(r.transfer), result: { ...r, ext_id: f.ext_id, trips: f.trips, days_worked: f.days_worked, kwh: f.kwh } };
    });
    await tq(`INSERT INTO pay_run_person (run_id, person_id, name, fleet_id, plan, state, base, pct, pay, tolls, toll_carry_out, deductions, advance, transfer, result)
        SELECT $2::bigint, x.person_id, x.name, x.fleet_id, x.plan, x.state, x.base, x.pct, x.pay, x.tolls, x.toll_carry_out, x.deductions, x.advance, x.transfer, x.result FROM jsonb_to_recordset($1::jsonb)
          AS x(person_id bigint, name text, fleet_id text, plan text, state text, base numeric, pct numeric, pay numeric, tolls numeric, toll_carry_out numeric, deductions numeric, advance numeric, transfer numeric, result jsonb)`, [JSON.stringify(lines), run.id]);
    await audit(tq, { by, ip, action: 'pay_run', why: `worked out ${monthName(month)}`, payload: { month, ...count } });
    const known = all.filter(({ r }) => mayBeKnown(r)).length;
    return { id: dry ? null : Number(run.id), month, ...count, may_be_known: known, pay: A(pay), transfer: A(transfer), why: waitsOf(all.map((x) => x.r)).map((x) => ({ text: x.text, people: x.people })).slice(0, 8), left_out: have.size, idle, trial,
      sentence: `${people(count.ready)} ready, ${aed(A(transfer))} to transfer.${count.waiting ? ` ${people(count.waiting)} ${count.waiting === 1 ? 'waits' : 'wait'} for something.` : ''}${count.stopped ? ` ${people(count.stopped)} stopped by a limit: a named person decides.` : ''}${have.size ? ` ${people(have.size)} already paid or recorded for ${monthName(month)} ${have.size === 1 ? 'is' : 'are'} not in it.` : ''}${nil.size ? ` ${people(nil.size)} ${nil.size === 1 ? 'has' : 'have'} nothing due, as somebody said, and ${nil.size === 1 ? 'is' : 'are'} not in it.` : ''}${idle ? ` ${people(idle)} ${idle === 1 ? 'has' : 'have'} no trip and nothing to be paid, so ${idle === 1 ? 'he is' : 'they are'} not in it.` : ''} ${trial || 'Nothing is paid until a second person approves it.'}` };
  }));

  /* ── paid on what is known: one, or everybody who waits for Uber alone ── */
  const onKnown = async (tq, b, by, ip) => {
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : [b.id]).map((x) => id(x, 'That driver')))]; if (!ids.length) no('Choose who is paid on what is known.');
    const why = reason(b.why, 'Say why they are paid on what is known. It is kept with your name.');
    const rows = await tq(`SELECT * FROM pay_run_person WHERE id = ANY($1::bigint[]) ORDER BY name FOR UPDATE`, [ids]); if (rows.length !== ids.length) missing('One of them is not in that run.');
    if (new Set(rows.map((p) => String(p.run_id))).size !== 1) no('They are not all in one run.'); const run = await runOf(tq, rows[0].run_id); waiting(run);
    const trial = trialOf(run.m, versionFor(await ruleVersions(tq), run.m)?.rules); if (trial) clash(trial);
    let sum = 0; let stopped = 0;
    for (const p of rows) {
      const r = p.result; if (r.known) clash(`${p.name} is paid on what is known already.`);
      if (!mayBeKnown(r)) { const w = r.waits.find((x) => !KNOWN_ENOUGH.includes(x.code)); clash(w ? `${p.name} waits for something that can be cleared: ${w.text}. ${w.whose}. That comes first.` : r.pay == null ? `The pay of ${p.name} is not worked out.` : `${p.name} does not wait for anything.`); }
      const known = { why, by, on: today(), text: r.waits.map((w) => w.text).join('. '), codes: r.waits.map((w) => w.code) }; const state = r.breaches.length ? 'stopped' : 'ready'; if (state === 'stopped') stopped += 1; else sum += r.transfer;
      await tq(`UPDATE pay_run_person SET state = $2, left_out = false, decided_by = $3, decided_at = now(), decided_why = $4, result = $5::jsonb WHERE id = $1`, [p.id, state, by, why, JSON.stringify({ ...r, known })]);
      await audit(tq, { by, ip, action: 'pay_run_decide', person: Number(p.person_id), why, payload: { on_known: known.codes } });
    }
    return { id: Number(rows[0].id), drivers: rows.length, transfer: A(sum), sentence: `${rows.length === 1 ? rows[0].name : people(rows.length)} ${rows.length === 1 ? 'is' : 'are'} paid on what is known, with Uber\u2019s own fee as the estimate: ${aed(A(sum))} to transfer.${stopped ? ` A limit stops ${people(stopped)}: decide how much comes off.` : ''} When Uber has filed the rest, the difference is a line of its own in the next run. Somebody else approves the run.` };
  };

  /* ── a limit stopped him ───────────────────────────────────────────── */
  app.post('/api/pay/run/decide', write(async (tq, b, by, { ip }) => {
    if (b.on_known === true) return onKnown(tq, b, by, ip);
    const [p] = await tq(`SELECT * FROM pay_run_person WHERE id = $1::bigint FOR UPDATE`, [id(b.id, 'That driver')]); if (!p) missing('He is not in that run.');
    waiting(await runOf(tq, p.run_id));
    const why = reason(b.why, 'Say why, in a few words. It is kept with your name.');
    if (b.leave_out === true) {
      await tq(`UPDATE pay_run_person SET left_out = true, decided_by = $2, decided_at = now(), decided_why = $3 WHERE id = $1`, [p.id, by, why]);
      await audit(tq, { by, ip, action: 'pay_run_decide', person: Number(p.person_id), why, payload: { left_out: true } });
      return { id: Number(p.id), sentence: `${p.name} is left out of this run. He can be in the next one.` };
    }
    const r = p.result; if ((r.waits.length && !r.known) || r.pay == null) clash(`${p.name} waits for something: ${r.waits[0]?.text || 'his pay is not worked out'}. That comes first.`);
    if (!r.breaches.length) no(`No limit stops ${p.name}, so there is nothing to decide.`);
    const [run] = await tq(`SELECT to_char(month, 'YYYY-MM-DD') AS m FROM pay_run WHERE id = $1`, [p.run_id]);
    const most = Math.min(...r.breaches.map((x) => (x.code === 'all_deductions' ? x.most : Infinity)));
    const take = toFils(money(b.take, 'What comes off his pay', { zero: true }));
    if (take > r.pay) no(`That is more than his pay of ${aed(A(r.pay))}.`);
    /* What would have come off with nobody's answer; the answer is a part of it,
       in the same order: tolls, then his advance, then fines and damage. */
    const asked = r.asked || r.take_off; if (take > asked.total) no(`Only ${aed(A(asked.total))} would come off.`);
    const off = takeOff({ tolls: asked.tolls, advance: asked.advance, deductions: asked.deductions.map((d) => ({ ...d, left: d.take })), take });
    const still = overLimits(await limitsOn(tq, monthEnd(run.m)), { pay: r.pay, month: run.m, tolls: off.tolls, advance: off.advance, deductions: off.deductions });
    if (still.length && b.over_limit !== true) no(`${still[0].text}. To take more than the limit, say so as well: a judge can order it, the app cannot.`, { needs: 'over_limit' });
    const back = r.given_back || 0;
    const next = { ...r, asked, take_off: off, transfer: r.pay - off.total + back, lines: r.lines.filter((l) => l.key !== 'deduction' || off.deductions.some((d) => d.id === l.entry)).map((l) => (l.key === 'tolls' ? { ...l, amount: -off.tolls } : l.key === 'advance' ? { ...l, amount: -off.advance } : l.key === 'transfer' ? { ...l, amount: r.pay - off.total + back }
      : l.key === 'deduction' ? { ...l, amount: -off.deductions.find((d) => d.id === l.entry).take } : l)) };
    await tq(`UPDATE pay_run_person SET take = $2::numeric, left_out = false, decided_by = $3, decided_at = now(), decided_why = $4, state = 'ready', tolls = $5::numeric, deductions = $6::numeric, advance = $7::numeric, transfer = $8::numeric, result = $9::jsonb WHERE id = $1`,
      [p.id, A(take), by, why, A(off.tolls), A(off.deductions.reduce((a, d) => a + d.take, 0)), A(off.advance), A(next.transfer), JSON.stringify(next)]);
    await audit(tq, { by, ip, action: 'pay_run_decide', person: Number(p.person_id), why, payload: { take: A(take), over_limit: still.length > 0 } });
    return { id: Number(p.id), transfer: A(next.transfer), most: Number.isFinite(most) ? A(most) : null,
      sentence: `${aed(A(take))} comes off ${p.name}\u2019s pay and ${aed(A(next.transfer))} is transferred.${off.left_for_later ? ` ${aed(A(off.left_for_later))} stays on his account for a later month.` : ''}` };
  }));

  app.post('/api/pay/run/drop', write(async (tq, b, by, { ip }) => {
    const r = await runOf(tq, b.id); waiting(r); const why = reason(b.why, 'Say why the run is put aside.');
    await tq(`UPDATE pay_run SET dropped_by = $2, dropped_at = now(), dropped_why = $3 WHERE id = $1`, [r.id, by, why]);
    await audit(tq, { by, ip, action: 'pay_run', why, payload: { id: Number(r.id), dropped: true } });
    return { id: Number(r.id), sentence: `The run for ${monthName(r.m)} is put aside. Nothing was written. Work it out again when you are ready.` };
  }));

  /* ── a second person approves ──────────────────────────────────────── */
  app.post('/api/pay/run/approve', write(async (tq, b, by, { ip }) => {
    const r = await runOf(tq, b.id); waiting(r);
    const trial = trialOf(r.m, versionFor(await ruleVersions(tq), r.m)?.rules); if (trial) clash(trial);
    refuseOwn(no, by, r.prepared_by, 'A second person must approve it: you worked this run out yourself.');
    await holdOpen(tq); const shut = await closedMonthRefusal(tq, [r.m]); if (shut) clash(shut);
    const rows = await tq(`SELECT * FROM pay_run_person WHERE run_id = $1 ORDER BY person_id`, [r.id]);
    const stop = rows.filter((p) => p.state === 'stopped' && !p.left_out);
    if (stop.length) clash(`${people(stop.length)} ${stop.length === 1 ? 'is' : 'are'} stopped by a limit. Say how much comes off, or leave ${stop.length === 1 ? 'him' : 'them'} out: ${stop.slice(0, 5).map((p) => p.name).join(', ')}.`);
    const go = rows.filter((p) => p.state === 'ready' && !p.left_out);
    if (!go.length) no('Nobody in this run is ready to be paid.');
    if (go.some((p) => p.decided_by && same(p.decided_by, by) && p.take != null)) no('You decided how much comes off one of these drivers, so another person must approve the run.');
    if (go.some((p) => p.result.known && same(p.result.known.by, by))) no('You said that one of these drivers is paid on what is known, so another person must approve the run.');
    /* THE FIGURES ARE WORKED OUT ONCE MORE and must be the ones that were
       checked. A late charge or a corrected fare since then is a run nobody saw. */
    const fresh = new Map((await workMonth({ q: tq, netSplit: makeNetSplit({ q: tq, F, W }), month: r.m, today: today() })).rows.map((x) => [x.f.person_id, x.r]));
    const moved = go.filter((p) => { const x = fresh.get(Number(p.person_id)); return !x || seal(x) !== seal({ ...p.result, take_off: p.result.asked || p.result.take_off }); });
    if (moved.length) clash(`The figures of ${people(moved.length)} changed since this run was worked out: ${moved.slice(0, 5).map((p) => p.name).join(', ')}. Put it aside and work it out again.`, { moved: moved.length });
    const have = await standing(tq, r.m); const twice = go.filter((p) => have.has(Number(p.person_id)));
    if (twice.length) clash(`${twice[0].name} already has a salary for ${monthName(r.m)} on his account. Put this run aside and work it out again.`);
    /* Said to be due nothing for this month after the run was worked out
       (review of 2026-12-28): approving it would have paid him all the same. */
    const nil = await tq(`SELECT person_id::int AS p, said_by FROM pay_nothing_due WHERE month = $1::date AND undone_at IS NULL AND person_id = ANY($2::bigint[]) ORDER BY 1`, [r.m, go.map((p) => p.person_id)]);
    if (nil.length) clash(`${people(nil.length)} in this run ${nil.length === 1 ? 'is' : 'are'} due nothing for ${monthName(r.m)}, as was said since: ${nil.slice(0, 5).map((x) => `${go.find((p) => Number(p.person_id) === x.p).name}, said by ${x.said_by}`).join('; ')}. Put this run aside and work it out again.`);
    const on = monthEnd(r.m); let pay = 0; let transfer = 0;
    for (const p of go) {
      const person = { id: Number(p.person_id), name: p.name }; await tq(`SELECT pg_advisory_xact_lock(hashtext('driver_ledger:' || $1::text))`, [person.id]);
      const x = p.result; const ref = refOf(p); const put = (type, fils, note, extra = {}) => (fils > 0 ? accountLine(tq, { person, type, amount: A(fils), on, from: r.m, to: on, by, ip, note, ref, ...extra }) : null);
      const words = `${monthName(r.m)} pay run`;
      const salary = await accountLine(tq, { person, type: 'salary', amount: A(x.pay), on, from: r.m, to: on, by, ip, note: `${words}: driver pay`, ref });
      const tolls = await put('salik', x.tolls?.charged || 0, `${words}: tolls the platforms did not refund`);
      /* Money for an unauthorized trip has its own book: it was never a
         deduction he owes, so only his pay hears that it was kept. */
      const kept = x.take_off.tolls + x.take_off.deductions.reduce((a, d) => a + (d.type === 'from_pay' ? 0 : d.take), 0);
      await put('deduction_taken', kept, `${words}: tolls and deductions that came off his pay`);
      await put('repayment', x.take_off.advance, `${words}: came off his pay for his advance`, { settles: 'netted_against_pay' });
      await put('kept_from_pay', x.take_off.total, `${words}: kept from his pay`);
      await put('deduction_given_back', (x.given_back || 0) - (x.given_back_trips || 0), `${words}: taken by an earlier run for a deduction that was undone since`);
      await put('given_back_in_pay', x.given_back || 0, `${words}: given back with his pay`);
      const takes = [...x.take_off.deductions.map((d) => [d.id, d.take]), ...(tolls && x.take_off.tolls ? [[tolls, x.take_off.tolls]] : [])];
      for (const [entry, fils] of takes) await tq(`INSERT INTO pay_run_take (run_person_id, ledger_entry_id, amount) VALUES ($1, $2, $3::numeric)`, [p.id, entry, A(fils)]);
      await tq(`UPDATE pay_run_person SET salary_entry_id = $2 WHERE id = $1`, [p.id, salary]);
      pay += x.pay; transfer += x.transfer;
    }
    await tq(`UPDATE pay_run SET approved_by = $2, approved_at = now() WHERE id = $1`, [r.id, by]);
    await audit(tq, { by, ip, action: 'pay_run', why: `approved ${monthName(r.m)}`, payload: { id: Number(r.id), drivers: go.length, pay: A(pay), transfer: A(transfer) } });
    const rest = rows.length - go.length;
    return { id: Number(r.id), drivers: go.length, pay: A(pay), transfer: A(transfer), sentence: `Approved: ${people(go.length)}, driver pay of ${aed(A(pay))}, ${aed(A(transfer))} to transfer. One salary line is on each account, dated ${on}.${rest ? ` ${people(rest)} ${rest === 1 ? 'is' : 'are'} not in it and can come in the next run.` : ''}` };
  }));

  /* ── what reached him ──────────────────────────────────────────────── */
  app.post('/api/pay/run/paid', write(async (tq, b, by, { ip }) => {
    const r = await runOf(tq, b.run_id); if (!r.approved_by) no('Only an approved run is paid.');
    const on = day(b.paid_on, 'The day it was paid'); const now = today();
    if (on > now) no('That day is in the future. Record the payment on the day it is made.'); if (on < r.m) no(`That is before ${monthName(r.m)}.`);
    const ref = text(b.ref, 'The bank reference', 120); if (!ref) no('Type the bank\u2019s reference, so the payment can be found again.');
    await holdOpen(tq); const shut = await closedMonthRefusal(tq, [on]); if (shut) clash(shut);
    const open = await tq(`SELECT p.*, p.transfer::float AS transfer FROM pay_run_person p JOIN driver_ledger_standing s ON s.id = p.salary_entry_id WHERE p.run_id = $1 AND p.paid_on IS NULL AND p.transfer > 0 ORDER BY p.person_id FOR UPDATE OF p`, [r.id]);
    const said = await bankSays(tq, r.id); const back = open.filter((p) => said.get(Number(p.id))?.answer === 'rejected');
    let lines;
    if (b.all === true) { lines = open.filter((p) => !back.includes(p)).map((p) => ({ p, amount: r2(p.transfer), why: null })); if (!lines.length && back.length) clash(`The bank rejected everybody who is left: ${back.map((p) => p.name).join(', ')}. Make another file for them, or record on his line how each was paid.`); }
    else {
      const p = open.find((x) => String(x.id) === String(b.id)); if (!p) clash('He is not waiting to be paid in this run.');
      const amount = money(b.amount, 'What was paid'); const why = text(b.why, 'The reason');
      if (r2(amount) !== r2(p.transfer) && (!why || why.length < 3)) no(`The run says ${aed(p.transfer)} and ${aed(amount)} was paid: ${aed(Math.abs(p.transfer - amount))} apart. Say why.`);
      lines = [{ p, amount: r2(amount), why: r2(amount) === r2(p.transfer) ? null : why }];
    }
    if (!lines.length) clash('Everybody in this run is already recorded as paid.');
    for (const { p, amount, why } of lines) {
      const person = { id: Number(p.person_id), name: p.name }; await tq(`SELECT pg_advisory_xact_lock(hashtext('driver_ledger:' || $1::text))`, [person.id]);
      const entry = await accountLine(tq, { person, type: 'pay_out', amount, on, from: r.m, to: monthEnd(r.m), by, ip, note: `${monthName(r.m)} pay, bank reference ${ref}${why ? `. ${why}` : ''}`, ref: refOf(p), settles: 'bank' });
      await tq(`UPDATE pay_run_person SET paid_entry_id = $2, paid_amount = $3::numeric, paid_on = $4::date, paid_ref = $5, paid_by = $6, difference_why = $7 WHERE id = $1`, [p.id, entry, amount, on, ref, by, why]);
    }
    const total = r2(lines.reduce((a, l) => a + l.amount, 0));
    await audit(tq, { by, ip, action: 'pay_run_paid', why: ref, payload: { id: Number(r.id), drivers: lines.length, total, on } });
    return { drivers: lines.length, amount: total, left: open.length - lines.length, sentence: `${lines.length === 1 ? lines[0].p.name : people(lines.length)}: ${aed(total)} paid on ${on}, reference ${ref}.${open.length - lines.length ? ` ${people(open.length - lines.length)} still to pay${b.all === true ? `, because the bank rejected ${back.length === 1 ? 'him' : 'them'}: ${back.map((p) => p.name).join(', ')}` : ''}.` : ' Nobody in this run is left to pay.'}` };
  }));

  /* ── one line undone, all of it ────────────────────────────────────── */
  app.post('/api/pay/run/undo', write(async (tq, b, by, { ip }) => {
    const [p] = await tq(`SELECT p.*, to_char(r.month, 'YYYY-MM-DD') AS m, r.prepared_by FROM pay_run_person p JOIN pay_run r ON r.id = p.run_id WHERE p.id = $1::bigint FOR UPDATE OF p`, [id(b.id, 'That line')]); if (!p?.salary_entry_id) missing('He has no approved line there.');
    const why = reason(b.why, 'Say what was wrong. It is kept beside the line.');
    /* Undone, he can be in the next run and in its bank file. So a line the bank
       has, or may have, taken cannot be undone: he would be paid twice. */
    const sent = (await bankSays(tq, p.run_id)).get(Number(p.id));
    if (sent && sent.answer !== 'rejected') clash(sent.answer ? `The bank accepted ${aed(p.transfer)} for him in file ${sent.file_no}, so undoing his line would pay him twice. If the money came back, record that the bank rejected him first.` : `He is in file ${sent.file_no} and the bank\u2019s answer is not recorded. Record it first: if that file was never sent, record him as rejected and say so.`);
    await tq(`SELECT pg_advisory_xact_lock(hashtext('driver_ledger:' || $1::text))`, [p.person_id]);
    const [stands] = await tq(`SELECT 1 AS x FROM driver_ledger_standing WHERE person_id = $1 AND source_ref = $2 LIMIT 1`, [p.person_id, refOf(p)]); if (!stands) clash('That line was already undone.');
    /* A later run counted on this one: the refund it kept over, what it had
       already taken, and what was left from a month paid on what was known. */
    const [later] = await tq(`SELECT to_char(r.month, 'YYYY-MM-DD') AS m FROM pay_run_person x JOIN pay_run r ON r.id = x.run_id JOIN driver_ledger_standing s ON s.id = x.salary_entry_id WHERE x.person_id = $1 AND r.month > $2::date ORDER BY 1 LIMIT 1`, [p.person_id, p.m]);
    if (later) clash(`${p.name} was paid for ${monthName(later.m)} after it. Undo that line first.`);
    const [last] = await tq(`SELECT 1 AS x FROM last_money WHERE person_id = $1 AND approved_by IS NOT NULL AND undone_by IS NULL AND last_day >= $2::date LIMIT 1`, [p.person_id, p.m]);
    if (last) clash(`${p.name} left, and the last money counted on this month. Take that back on Leaving drivers first.`);
    /* One hand writes every undoing (api/pay_form.js undoLines). */
    const lines = await undoLines(tq, { person: p.person_id, ref: refOf(p), by, ip, note: `Pay run line undone: ${why}` });
    await audit(tq, { by, ip, action: 'pay_run_undo', person: Number(p.person_id), why, payload: { line: Number(p.id), entries: lines.length } });
    return { id: Number(p.id), sentence: `${p.name}\u2019s pay for ${monthName(p.m)} is undone, with everything the run wrote on his account${p.paid_on ? ', the payment too. Money that already reached him has to be recorded again with the next run' : ''}. He can be in the next run.` };
  }));
}

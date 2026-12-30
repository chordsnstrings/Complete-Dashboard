/* SALIK: what it cost, what came back, what drivers are charged, what is left.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 4.3 and 4.4; the tolls are api/salik_sql.js, who
   had the car src/toll_match.js, a driver's part src/pay/engine.js tollsOf.

     GET  /api/salik             a month: cost = refunded + charged + left with
                                 the company, to the fils. Driver by driver
                                 only where pay by driver is shown
     GET  /api/salik/crossings   one driver's crossings and why each is his GATED
     GET  /api/salik/doubtful    crossings a person has to settle. It names who may
                                 have driven, as Trips and Shifts do today, and
                                 says nothing about pay, so the switch leaves it
     POST /api/salik/decide      whose they are, by a named person

   A decision charges nobody: it says whose the crossing is, and the charge is a
   line of the pay run, which a second person approves. */
import { dubaiIso } from '../src/util.js';
import { makeNetSplit } from './net_split.js';
import { fleetNames, salikCover } from './cost_statement.js';
import { closedMonthRefusal, monthOf, monthEnd, monthName } from './period_lock.js';
import { payGate } from './pay_gate.js';
import { payForms, personOf, audit, no, missing, clash, blank, reason, aMonth, id, r2 } from './pay_form.js';
import { readFacts, prevMonth } from '../src/pay/facts.js';
import { tollsOf, PLAN_WORDS } from '../src/pay/engine.js';
import { tollGroups } from './salik_sql.js';
import { TOLLS_OUT } from '../src/pay/toll_refund.js';

const A = (f) => (f == null ? null : Math.round(f) / 100);
export const TOLL_STEPS = Object.freeze({ 0: 'A signed handover', 1: 'A booking was running on that car', 2: 'The same driver before and after', 3: 'Only one driver used the car that day', 4: 'Two or more drivers that day', 5: 'Nobody had a booking' });

export function salikRoutes(app, { q, wrap, tx, F, W }) {
  const { fleetOf, read, gated, write } = payForms({ q, wrap, tx });
  const monthOfReq = (req) => { const now = monthOf(dubaiIso()); const m = blank(req.query.month) ? prevMonth(now) : aMonth(req.query.month); if (m > now) no('That month has not started.'); return m; };

  app.get('/api/salik', read(async (req) => {
    const month = monthOfReq(req); const today = dubaiIso(); const end = monthEnd(month); const gate = await payGate(q, req);
    const facts = await readFacts({ q, netSplit: makeNetSplit({ q, F, W }), month, today });
    const noRefund = facts.rules?.tolls_no_refund || 'company';
    const [groups, cover, nameOf, statements] = [await tollGroups(q, { from: month, to: end, noRefund }), await salikCover(q, [{ month, from: month, to: end }]), await fleetNames(q),
      await q(`SELECT id::int AS id, fleet_id, account, file_name, to_char(covers_from, 'YYYY-MM-DD') AS from, to_char(covers_to, 'YYYY-MM-DD') AS to, status, read_total::float AS total, lines_kept AS crossings FROM statement_import WHERE kind = 'salik' AND status IN ('ok', 'waiting') AND covers_from <= $2::date AND covers_to >= $1::date ORDER BY fleet_id, covers_from, id`, [month, end])];
    const cost = groups.reduce((a, g) => a + g.amount, 0); const crossings = groups.reduce((a, g) => a + g.crossings, 0);
    const worked = facts.people.filter((p) => p.trips || p.tolls.cost || p.tolls.refund);
    const fleets = [...new Set([...facts.people.filter((p) => p.trips).map((p) => p.fleet_id), ...statements.filter((s) => s.status === 'ok').map((s) => s.fleet_id)].filter(Boolean))].sort();
    const short = fleets.filter((f) => !cover.better.has(`${month}|${f}`));
    /* What Uber paid back is read by trip (src/pay/toll_refund.js). Until every
       week of the month is, the split would put tolls on drivers that were paid. */
    const late = fleets.map((f) => facts.company.refunds_missing[f]).find(Boolean) || null;
    const inFull = crossings > 0 && !short.length && !late;
    /* EVERY PART IS COUNTED BY ITSELF and the parts are held to the whole: what
       is left with the company is the sum of its reasons, never the difference. */
    const left = { nobody: 0, no_refund: 0, plan: 0, plan_refund: 0, investor: 0, carried: 0 };
    for (const g of groups) if (!g.his) left[g.no_refund && g.state === 'found' ? 'no_refund' : 'nobody'] += g.amount;
    let charged = 0; let refunded = facts.company.refunds_unplaced || 0; let kept = 0;
    const rows = worked.map((p) => {
      const t = tollsOf(p.tolls); const pays = p.plan === 'company'; const his = pays ? t.charged : 0;
      refunded += t.refund; charged += his;
      if (pays) { left.carried += t.cost - t.refund - his; kept += t.carry_out; } else if (p.plan === 'investor') left.investor += t.cost - t.refund; else { left.plan += t.cost; left.plan_refund += t.refund; }
      return { person_id: p.person_id, name: p.name, ext_id: p.ext_id, fleet_name: p.fleet_id ? nameOf(p.fleet_id) : null, plan: p.plan, plan_label: PLAN_WORDS[p.plan], crossings: p.tolls.crossings, waiting: p.tolls.waiting, cost: A(t.cost), refund: A(t.refund), kept_before: A(t.carry_in), pays: pays ? A(his) : null, kept_over: pays ? A(t.carry_out) : 0 };
    }).sort((a, b) => (b.pays ?? -1) - (a.pays ?? -1) || b.cost - a.cost || a.person_id - b.person_id);
    const unplaced = facts.company.refunds_unplaced || 0;
    const borne = left.nobody + left.no_refund + left.plan - left.plan_refund + left.investor + left.carried - unplaced;
    const reasons = [['nobody', 'Crossings no driver is named for yet, or a person left with the company', left.nobody], ['no_refund', 'Crossings during hotel jobs and others that state no refund', left.no_refund],
      ['plan', 'Drivers not on the company plan, less what was refunded for them', left.plan - left.plan_refund], ['investor', 'Investors\u2019 own tolls, less what was refunded for them. Each investor owes this, and the app does not collect it yet', left.investor], ['carried', 'Refunds above a driver\u2019s cost, kept over for his next month', left.carried], ['unplaced', 'Refunds on accounts of no known driver', -unplaced]].filter((r) => r[2]).map(([key, label, v]) => ({ key, label, amount: A(v) }));
    /* The ones still in question are counted once, in `doubtful`: a crossing held
       between two bookings a day apart was in both lists, and the page's table
       added up to AED 20 more than the statement. */
    const by = new Map(); for (const g of groups) { if (['doubtful', 'nobody', 'not_looked'].includes(g.state)) continue; const k = g.state === 'decided' ? 'decided' : g.step ?? 'none'; const x = by.get(k) || { crossings: 0, amount: 0 }; x.crossings += g.crossings; x.amount += g.amount; by.set(k, x); }
    const found = [...by].map(([k, x]) => ({ key: String(k), label: k === 'decided' ? 'A person decided' : TOLL_STEPS[k] || 'Not looked at yet', crossings: x.crossings, amount: A(x.amount), then: k === 'decided' ? 'As decided' : k <= 2 ? 'Filled in' : k === 3 ? 'A person confirms' : k === 4 ? 'A person chooses' : k === 5 ? 'Stays with the company' : 'The app looks on its next pass' }))
      .sort((a, b) => a.key.localeCompare(b.key));
    const doubtful = groups.filter((g) => ['doubtful', 'nobody', 'not_looked'].includes(g.state)); const ask = groups.filter((g) => g.state === 'doubtful');
    /* What was read of Uber's payments report, week by week, statement or not. The
       refunds have to be held against the real tolls before a driver is charged one,
       and until a statement was loaded nothing in the app said what had been read:
       after the deploy of 2026-12-29 nobody could tell AED 0 from "not read". The sum
       is of the same rows the pay takes (src/pay/toll_refund.js), not of the week's own total. */
    const weeks = await q(`SELECT to_char(w.week, 'YYYY-MM-DD') AS week, to_char(w.through, 'YYYY-MM-DD') AS through, w.fleet_id, w.orders, w.has_tolls, r.trips, r.amount FROM uber_payments_week w
        CROSS JOIN LATERAL (SELECT count(*)::int AS trips, coalesce(sum(x.amount), 0)::float AS amount FROM uber_toll_refund x WHERE x.fleet_id = w.fleet_id AND x.week BETWEEN w.week AND w.week + 6) r
       WHERE w.week BETWEEN date_trunc('week', $1::date)::date AND $2::date ORDER BY w.week, w.fleet_id`, [month, end]);
    return { month, month_name: monthName(month), today, over: end < today, months: (await q(`SELECT to_char(x, 'YYYY-MM-DD') AS m FROM generate_series(date_trunc('month', $1::date) - interval '11 months', date_trunc('month', $1::date), interval '1 month') x ORDER BY 1 DESC`, [today])).map((r) => ({ month: r.m, name: monthName(r.m) })),
      complete: inFull, absent_reason: !crossings ? `No Salik statement for ${monthName(month)} is in, so what the tolls cost is not known.` : short.length ? `The Salik statement of ${short.map(nameOf).join(' and ')} does not cover every day of ${monthName(month)}: these are the crossings that are in.` : late ? `${late}, so what the drivers owe is not known.` : null, waits_for: !crossings || short.length ? 'statement' : late ? 'refunds' : null,
      cost: crossings ? A(cost) : null, crossings, refunded: late ? null : A(refunded), charged: inFull ? A(charged) : null, left: inFull ? A(borne) : null, kept_over: inFull ? A(kept) : null, reasons: inFull ? reasons : [], found,
      doubtful: { crossings: doubtful.reduce((a, g) => a + g.crossings, 0), amount: A(doubtful.reduce((a, g) => a + g.amount, 0)), to_decide: ask.reduce((a, g) => a + g.crossings, 0) },
      uber_weeks: weeks.map((w) => ({ ...w, fleet_name: nameOf(w.fleet_id), amount: w.has_tolls ? w.amount : null })),
      no_refund_rule: noRefund, statements: statements.map((s) => ({ ...s, fleet_name: nameOf(s.fleet_id) })),
      by_driver: gate.shown ? rows : null, by_driver_why: gate.shown ? null : gate.why, opens_when: gate.shown ? null : gate.opens_when, drivers: rows.filter((r) => r.pays).length };
  }));

  const SEE = `w.crossing_id::int AS id, w.fleet_id, to_char(w.crossed_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS at, w.gate, w.plate, w.amount::float AS amount, w.state, w.step, w.how, w.platform, w.no_refund, w.candidates, w.decided_bearer, w.decided_by, w.decided_why, w.person_id::int AS person_id`;
  app.get('/api/salik/crossings', gated(async (req) => {
    const p = await personOf(q, req.query.person); const month = monthOfReq(req);
    const rows = await q(`SELECT ${SEE} FROM toll_whose w WHERE w.person_id = $1 AND w.crossed_day BETWEEN $2::date AND $3::date ORDER BY w.crossed_at, w.crossing_id LIMIT 2000`, [p.id, month, monthEnd(month)]);
    return { month, month_name: monthName(month), person_id: p.id, name: p.name, total: r2(rows.reduce((a, r) => a + r.amount, 0)), rows: rows.map((r) => ({ ...r, step_label: TOLL_STEPS[r.step] || null })) };
  }));

  app.get('/api/salik/doubtful', read(async (req) => {
    const month = monthOfReq(req); const fleet = fleetOf(req); const nameOf = await fleetNames(q); const decided = req.query.decided === '1';
    const rows = await q(`SELECT ${SEE}, d.full_name AS name FROM toll_whose w LEFT JOIN driver d ON d.id = w.person_id WHERE w.crossed_day BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR w.fleet_id = $3)
        AND ($4 AND w.state = 'decided' OR NOT $4 AND w.state IN ('doubtful', 'nobody', 'not_looked')) ORDER BY w.plate, w.crossed_at, w.crossing_id LIMIT 1000`, [month, monthEnd(month), fleet, decided]);
    const [n] = await q(`SELECT count(*) FILTER (WHERE w.state = 'doubtful')::int AS ask, count(*) FILTER (WHERE w.state = 'nobody')::int AS nobody, count(*) FILTER (WHERE w.state = 'not_looked')::int AS not_looked, count(*) FILTER (WHERE w.state = 'decided')::int AS decided,
        coalesce(sum(w.amount) FILTER (WHERE w.state = 'doubtful'), 0)::float AS ask_amount, count(*)::int AS all FROM toll_whose w WHERE w.crossed_day BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR w.fleet_id = $3)`, [month, monthEnd(month), fleet]);
    return { month, month_name: monthName(month), today: dubaiIso(), counts: n, decided, rows: rows.map((r) => ({ ...r, fleet_name: nameOf(r.fleet_id), step_label: TOLL_STEPS[r.step] || null, candidates: (r.candidates || []).filter((c) => c.person_id).map((c) => ({ person_id: Number(c.person_id), name: c.name })) })) };
  }));

  app.post('/api/salik/decide', write(async (tq, b, by, { fleet, ip }) => {
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : [b.ids]).filter((x) => !blank(x)).map((x) => id(x, 'That crossing')))];
    if (!ids.length) no('Choose at least one crossing.'); if (ids.length > 500) no('Decide at most 500 crossings at a time.');
    const forDriver = b.bearer === 'driver'; if (!forDriver && b.bearer !== 'company') no('Say whose they are: a driver\u2019s, or the company\u2019s.');
    const p = forDriver ? await personOf(tq, b.person_id) : null; const why = reason(b.why, 'Say how you know, in a few words. The driver can be shown it.');
    await tq(`SELECT pg_advisory_xact_lock(hashtext('pay_run'))`);
    const rows = await tq(`SELECT w.crossing_id::text AS id, w.person_id::int AS person_id, w.amount::float AS amount, to_char(date_trunc('month', w.crossed_day), 'YYYY-MM-DD') AS month FROM toll_whose w WHERE w.crossing_id = ANY($1::bigint[]) AND ($2::text IS NULL OR w.fleet_id = $2)`, [ids, fleet]);
    if (rows.length !== ids.length) missing('One of these crossings is no longer in use. Load the page again.');
    const months = [...new Set(rows.map((r) => r.month))];
    const shut = await closedMonthRefusal(tq, months); if (shut) clash(shut);
    /* A run or a last money that is approved charged these tolls as they stood: a
       driver on the company plan's, and nobody else's. One that still waits for a
       person has no driver here and was in neither. A last money paid before the
       statement was in charged none of that month: they may go to the company or
       to another driver, and not to him, whom no later pay charges. */
    const touched = [...new Set([...rows.map((r) => r.person_id), p?.id].filter(Boolean))];
    const [paid] = await tq(`SELECT x.name, x.by_what, x.took, to_char(x.month, 'YYYY-MM-DD') AS m FROM ${TOLLS_OUT} x WHERE x.person_id = ANY($1::bigint[]) AND x.month = ANY($2::date[]) AND (x.took OR x.person_id = $3::bigint) ORDER BY x.took DESC LIMIT 1`, [touched, months, p?.id ?? null]);
    if (paid && !paid.took) clash(`${paid.name}\u2019s last money was approved without the tolls of ${monthName(paid.m)}, and no later pay takes them. Leave these with the company, or take that last money back on Leavers first.`);
    if (paid?.by_what === 'last_money') clash(`${paid.name}\u2019s last money already covers the tolls of ${monthName(paid.m)}. Take it back on Leavers first.`);
    if (paid) clash(`${monthName(paid.m)}\u2019s pay run already charged ${paid.name} for his tolls. Undo his line on Pay run first.`);
    await tq(`INSERT INTO toll_decision (crossing_id, bearer, person_id, why, decided_by) SELECT x, $2, $3, $4, $5 FROM unnest($1::bigint[]) x`, [ids, b.bearer, p?.id ?? null, why, by]);
    await audit(tq, { by, ip, action: 'toll', person: p?.id ?? null, why, payload: { crossings: ids.length, bearer: b.bearer } });
    const sum = r2(rows.reduce((a, r) => a + r.amount, 0)); const n = `${ids.length} ${ids.length === 1 ? 'crossing' : 'crossings'}, AED ${sum.toFixed(2)}`;
    return { crossings: ids.length, amount: sum, sentence: p ? `${n}: ${p.name} had the car. They count in his tolls, less what the platforms refunded him. Nothing is charged until the pay run is approved.` : `${n}: left with the company. No driver is charged for them.` };
  }));
}

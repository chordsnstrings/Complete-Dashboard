/* DRIVER PAY: the rules, every driver's estimate, leave, and profit per driver.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 5; docs/COMPANY-SYSTEM-PLAN.md section 5;
   sql/schema_v164.sql. The sum is src/pay/engine.js, the estimates are what
   the collector wrote (src/pay/estimate.js): a page request works nobody's pay
   out. The pay run is api/pay_run_routes.js.

     GET  /api/pay/rules            every version, what is in force, the limits,
                                    the switch, how often the range was right.
                                    Names nobody
     POST /api/pay/rules/propose    a new version from a month; the check says
                                    what last month would have cost
     POST /api/pay/rules/answer     a second person approves it or not
     POST /api/pay/switch           an Owner shows pay by driver before signing
                                    in is required, or stops showing it
     GET  /api/pay/drivers          a month so far, driver by driver     GATED
     GET  /api/pay/driver           one driver: every line and why       GATED
     GET  /api/pay/terms            what is agreed with one driver       GATED
     POST /api/pay/term             a hotel salary, or what comes off a month
     POST /api/pay/term/answer      a second person
     GET  /api/pay/leave            leave and absence                    GATED
     POST /api/pay/leave            record it, or undo it
     GET  /api/pay/profit           profit per driver, a month           GATED

   GATED: api/pay_gate.js. Closed, the answer is the reason and nothing else.
   A driver's leave is behind the same gate: it says who was ill, and it is one
   of the facts his pay is worked out from. */
import { dubaiIso } from '../src/util.js';
import { makeNetSplit } from './net_split.js';
import { makeWhereStatement, incomeStatement, recoveredLine } from './where_money_routes.js';
import { costStatement, fleetNames, COUNTED, UNDONE } from './cost_statement.js';
import { investorBlock } from './investor.js';
import { monthOf, monthEnd, monthName, nextMonth } from './period_lock.js';
import { signedInActor } from './access/actor.js';
import { payGate, practice } from './pay_gate.js';
import { payForms, personOf, audit, no, shut, missing, clash, blank, text, reason, day, aMonth, id, money, aed, same, r2 } from './pay_form.js';
import { checkRules, versionFor, ruleLines, changesBetween, bandWords, trialOf, CHOICES } from '../src/pay/rules.js';
import { readFacts, limitsOn, ruleVersions, prevMonth } from '../src/pay/facts.js';
import { whatIf, LAST_MONTH_UNTIL } from '../src/pay/estimate.js';
import { stepsOf, shareOf, toFils, PLAN_WORDS } from '../src/pay/engine.js';
import { tollsByPerson, tollsCharged } from './salik_sql.js';
import { LINK_SQL } from './charging_routes.js';
import { log } from '../src/log.js';

export const LEAVE_KINDS = Object.freeze([['annual_leave', 'Annual leave'], ['sick', 'Sick'], ['unpaid_leave', 'Unpaid leave'], ['absent', 'Absent without leave'], ['other', 'Other']]);
export const TERM_KINDS = Object.freeze({ basic_salary: 'Basic salary a month', advance_a_month: 'Comes off each month for his advance' });
const LEAVE = Object.fromEntries(LEAVE_KINDS);
const A = (f) => (f == null ? null : Math.round(f) / 100);

/* A stored result is in fils; a page is sent dirhams. Here and nowhere else. */
const line = (l) => ({ key: l.key, label: l.label, amount: A(l.amount), state: l.state, ...(l.note ? { note: l.note } : {}), ...(l.entry ? { entry: l.entry } : {}) });
export function shownPay(res, { whole = false } = {}) {
  const rg = res.range;
  const at = (x) => (x ? { base: A(x.base), pct: x.pct, pay: A(x.pay) } : null);
  return {
    category: res.category, subcategory: res.subcategory, trips: res.trips, days_worked: res.days_worked,
    base: A(res.base), pct: res.pct, step: res.step, share: A(res.share), salary: A(res.salary), tips: A(res.tips), leave: A(res.leave ?? null), pay: A(res.pay), transfer: A(res.transfer),
    take_off: res.take_off ? { tolls: A(res.take_off.tolls), advance: A(res.take_off.advance), deductions: A(res.take_off.deductions.reduce((a, d) => a + d.take, 0)), total: A(res.take_off.total) } : null, given_back: A(res.given_back || 0),
    tolls: res.tolls ? { known: res.tolls.known, why: res.tolls.why || null, cost: A(res.tolls.cost ?? null), refund: A(res.tolls.refund), charged: A(res.tolls.charged ?? null), kept: A(res.tolls.carry_out ?? null), waiting: res.tolls.waiting || 0 } : null,
    next: res.next ? { pct: res.next.pct, at: A(res.next.at), more: A(res.next.more), trips: res.next.trips, worth: A(res.next.worth) } : null,
    safety: res.safety ? { above: A(res.safety.above), usual_charge: A(res.safety.usual_charge), safe: res.safety.safe, drop: A(res.safety.drop), pct_after: res.safety.pct_after } : null,
    near_step: A(res.near_step), waits: res.waits, breaches: (res.breaches || []).map((b) => ({ code: b.code, text: b.text, most: A(b.most) })),
    range: rg ? { low: at(rg.low), usual: at(rg.usual), high: at(rg.high), days_left: rg.days_left, work_days: rg.work_days, per_day: A(rg.per_day), from_days: rg.from_days, shared: rg.shared, chance: rg.chance } : null,
    net_revenue: A(res.net), fee: A(res.fee), not_paid: res.not_paid || null,
    ...(whole ? { lines: res.lines.map(line), kwh: res.kwh, employed: res.employed, absences: (res.absences || []).map((a) => ({ ...a, label: LEAVE[a.kind] })), per_trip: A(res.per_trip),
      changed: res.changed ? { ...res.changed, by: A(res.changed.by), pay_was: A(res.changed.pay_was), pay_now: A(res.changed.pay_now), base_was: A(res.changed.base_was), base_now: A(res.changed.base_now),
        lines: (res.changed.lines || []).map((l) => ({ ...l, was: A(l.was), now: A(l.now), by: A(l.by) })) } : null } : {}),
  };
}

/* The month's last pass, and one driver's row in it. The staff page of a driver
   and his own page (api/me_routes.js) read them here and show them with
   shownPay above, so the two cannot say different amounts. */
export const estimatePass = async (q, month) => (await q(`SELECT to_char(day, 'YYYY-MM-DD') AS day, to_char(worked_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS at, people, company FROM pay_estimate_pass WHERE month = $1::date ORDER BY day DESC LIMIT 1`, [month]))[0] || null;
export const estimateRow = async (q, person, month, day) => (await q(`SELECT fleet_id, plan, result, version_id::int AS version_id FROM pay_estimate_day WHERE person_id = $1 AND month = $2::date AND day = $3::date`, [person, month, day]))[0] || null;

export function payRoutes(app, { q, wrap, tx, F, W }) {
  if (practice()) log.warn('pay', 'PAY_BY_DRIVER=practice: pay by driver is shown to anybody who can open this server');
  const { read, gated, write } = payForms({ q, wrap, tx });
  const netSplit = makeNetSplit({ q, F, W });
  const today = () => dubaiIso();
  const monthOfReq = (req) => { const m = blank(req.query.month) ? monthOf(today()) : aMonth(req.query.month); if (m > monthOf(today())) no('That month has not started.'); return m; };

  /* ── the rules ─────────────────────────────────────────────────────── */
  const stateOf = (v, force) => (v.refused_by ? 'turned down' : !v.approved_by ? 'waiting' : v.id === force?.id ? 'in force' : v.effective_month > monthOf(today()) ? 'starts later' : 'earlier');
  app.get('/api/pay/rules', read(async (req) => {
    const now = today(); const rows = await ruleVersions(q);
    const force = versionFor(rows, monthOf(now));
    const [limits, tests, passes, runs, gate, [cats]] = [await limitsOn(q, now), await q(`SELECT to_char(month, 'YYYY-MM-DD') AS month, on_day, drivers, in_range, right_pct, typical_error_pct::float AS typical_error_pct, bias_pct::float AS bias_pct FROM pay_backtest ORDER BY month DESC, on_day`),
      await q(`SELECT to_char(month, 'YYYY-MM-DD') AS month, to_char(max(worked_at) AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS at FROM pay_estimate_pass GROUP BY 1 ORDER BY 1 DESC LIMIT 1`),
      await q(`SELECT DISTINCT to_char(r.month, 'YYYY-MM-DD') AS month FROM pay_run r JOIN pay_run_person p ON p.run_id = r.id JOIN driver_ledger_standing s ON s.id = p.salary_entry_id ORDER BY 1 DESC`), await payGate(q, req),
      await q(`SELECT count(DISTINCT person_id)::int AS n FROM driver_category_change WHERE effective_from <= $1::date`, [now])];
    const steps = (r) => { const w = bandWords(r.company.bands); const s = stepsOf(r.company.bands);
      return s.map((x, i) => ({ from: w[i].from, to: w[i].to, pct: x.pct, words: w[i].words, pay_at_start: A(shareOf(s, x.from).share), jump: i ? A(shareOf(s, x.from).share - shareOf(s, x.from - 1).share) : null })); };
    const signed = signedInActor(req);
    return { today: now, in_force: force?.id ?? null, starts: rows.filter((v) => v.approved_by && !v.refused_by).map((v) => v.effective_month).sort()[0] || null,
      versions: rows.map((v) => ({ id: v.id, effective_month: v.effective_month, state: stateOf(v, force), what_changed: v.what_changed, prepared_by: v.prepared_by, prepared_on: v.prepared_on, approved_by: v.approved_by, approved_on: v.approved_on,
        refused_by: v.refused_by, refused_why: v.refused_why, would_have: v.would_have, rules: v.rules, lines: ruleLines(v.rules), steps: steps(v.rules) })),
      choices: Object.entries(CHOICES).map(([key, c]) => ({ key, label: c.label, unset: c.unset ?? null, of: Object.entries(c.of).map(([code, label]) => ({ code, label })) })),
      limits: limits.rows, tested: tests, last_estimate: passes[0] || null, paid_months: runs.map((r) => r.month), people_with_category: cats.n,
      gate: { shown: gate.shown, by: gate.by || null, why: gate.why || null, opens_when: gate.opens_when || null, set_by: gate.set_by || null, on: gate.on || null, may_switch: !!signed && !!req.fm?.access?.caps?.includes('cost.policy') } };
  }));

  /* The first month a change may start: not one that was paid, not a closed
     one, and never before the month we are in, whose estimates people have
     read. The month we are in is allowed: December is a trial. */
  const firstFree = async (tq) => {
    const [r] = await tq(`SELECT to_char(max(r.month), 'YYYY-MM-DD') AS month FROM pay_run r JOIN pay_run_person p ON p.run_id = r.id JOIN driver_ledger_standing s ON s.id = p.salary_entry_id`);
    const now = monthOf(today()); const after = r?.month ? nextMonth(r.month) : now;
    return after > now ? after : now;
  };
  app.post('/api/pay/rules/propose', write(async (tq, b, by, { dry, ip }) => {
    await tq(`SELECT pg_advisory_xact_lock(hashtext('pay_rules'))`);
    const from = aMonth(b.effective_month); const why = reason(b.what_changed, 'Say what changes and why, in a few words.');
    const got = checkRules(b.rules); if (got.error) no(got.error);
    const free = await firstFree(tq);
    if (from < free) no(`A change can start in ${monthName(free)} at the earliest: months before it are paid or past, and keep the rules they were paid on.`);
    const rows = await ruleVersions(tq);
    const wait = rows.find((v) => !v.approved_by && !v.refused_by);
    if (wait) clash(`A change from ${monthName(wait.effective_month)} still waits for a second person. Answer that one first.`);
    const old = versionFor(rows, from);
    const diff = old ? changesBetween(old.rules, got.rules) : ruleLines(got.rules).map((l) => ({ label: l.label, was: 'nothing', now: l.value }));
    if (!diff.length) no('These rules are the same as the ones in force. Change something first.');
    /* What it would have cost: the last finished month, worked out on both. */
    const last = prevMonth(monthOf(today()));
    const would = await whatIf({ q: tq, netSplit: makeNetSplit({ q: tq, F, W }), month: last, today: today(), rules: got.rules });
    const cost = { month: last, drivers: would.drivers, now: would.now, then: would.then };
    /* A month before the first version has no rules of its own: the ones being
       replaced are the fair comparison. */
    if (cost.now == null && old) cost.now = (await whatIf({ q: tq, netSplit: makeNetSplit({ q: tq, F, W }), month: last, today: today(), rules: old.rules })).then;
    const [row] = await tq(`INSERT INTO pay_rule_version (effective_month, rules, what_changed, prepared_by, would_have) VALUES ($1::date, $2::jsonb, $3, $4, $5::jsonb) RETURNING id`, [from, JSON.stringify(got.rules), why, by, JSON.stringify(cost)]);
    await audit(tq, { by, ip, action: 'pay_rules', why, payload: { from, changes: diff } });
    const more = cost.now == null ? null : r2(cost.then - cost.now);
    const side = (k) => Object.fromEntries(diff.map((d) => [d.label, d[k]]));
    return { log: { about: { type: 'pay rules', name: `from ${monthName(from)}` }, before: side('was'), after: { ...side('now'), state: 'waiting for a second person' } }, id: dry ? null : Number(row.id), effective_month: from, changes: diff, would_have: cost, rules: got.rules,
      sentence: `From ${monthName(from)}: ${diff.map((d) => `${d.label.toLowerCase()} goes from "${d.was}" to "${d.now}"`).join('; ')}. `
        + (more == null ? '' : `If every driver of ${monthName(last)} had been on the company plan, pay would have been ${aed(cost.then)} instead of ${aed(cost.now)}, ${more === 0 ? 'the same' : `${aed(Math.abs(more))} ${more > 0 ? 'more' : 'less'}`}. `)
        + 'It counts once a second person approves it.' };
  }));
  app.post('/api/pay/rules/answer', write(async (tq, b, by, { ip }) => {
    await tq(`SELECT pg_advisory_xact_lock(hashtext('pay_rules'))`);
    const [v] = await tq(`SELECT id, to_char(effective_month, 'YYYY-MM-DD') AS month, prepared_by, approved_by, refused_by, what_changed FROM pay_rule_version WHERE id = $1::bigint FOR UPDATE`, [id(b.id, 'That version')]);
    if (!v) missing('There is no such version of the rules.');
    if (v.approved_by || v.refused_by) clash('That change was already answered.');
    if (b.answer === 'refuse') {
      const why = reason(b.why, 'Say why it is turned down.');
      await tq(`UPDATE pay_rule_version SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [v.id, by, why]);
      await audit(tq, { by, ip, action: 'pay_rules', why, payload: { id: Number(v.id), answer: 'refused' } });
      return { log: { about: { type: 'pay rules', name: `from ${monthName(v.month)}` }, before: { state: 'waiting for a second person' }, after: { state: 'turned down', why } }, id: Number(v.id), sentence: `The change from ${monthName(v.month)} is turned down. The rules in force stay as they are.` };
    }
    if (b.answer !== 'approve') no('Say whether you approve it or not.');
    if (same(by, v.prepared_by)) no('A second person must approve it: you prepared it yourself.');
    const free = await firstFree(tq);
    if (v.month < free) clash(`It was to start in ${monthName(v.month)}, and the first month it can start is now ${monthName(free)}. Turn it down and propose it again.`);
    await tq(`UPDATE pay_rule_version SET approved_by = $2, approved_at = now() WHERE id = $1`, [v.id, by]);
    await audit(tq, { by, ip, action: 'pay_rules', why: v.what_changed, payload: { id: Number(v.id), answer: 'approved' } });
    return { log: { about: { type: 'pay rules', name: `from ${monthName(v.month)}` }, before: { state: 'waiting for a second person' }, after: { state: 'approved' } }, id: Number(v.id), sentence: `Approved. From ${monthName(v.month)} pay is worked out by these rules. Months before it keep the rules they had.` };
  }));

  /* ── the switch ────────────────────────────────────────────────────── */
  app.post('/api/pay/switch', write(async (tq, b, by, { ip, req }) => {
    if (!signedInActor(req) || !req.fm?.access?.caps?.includes('cost.policy')) shut('Only an Owner who is signed in can turn this on or off.');
    if (typeof b.shown !== 'boolean') no('Say whether pay by driver is shown or not.');
    const why = reason(b.why);
    await tq(`INSERT INTO pay_switch (shown, why, set_by) VALUES ($1, $2, $3)`, [b.shown, why, by]);
    await audit(tq, { by, ip, action: 'pay_switch', why, payload: { shown: b.shown } });
    /* What a run wrote is on the drivers' own accounts, and those pages are not
       behind this switch: closing it does not take a salary line back. Four
       addresses still answered one after the switch was off (2026-12-26). */
    const [on] = b.shown ? [{ n: 0 }] : await tq(`SELECT count(*)::int AS n FROM driver_ledger_standing WHERE type_code = 'salary'`);
    return { shown: b.shown, sentence: b.shown ? 'Pay by driver is shown to everybody who can open this app, with or without signing in, until you turn it off or signing in is required.' : `Pay by driver is no longer shown. It opens by itself when signing in is required.${on.n ? ` ${on.n} salary ${on.n === 1 ? 'line' : 'lines'} already on driver accounts can still be read there and on Monthly payroll.` : ''}` };
  }));

  /* ── a month so far, driver by driver ──────────────────────────────── */
  const passOf = (month) => estimatePass(q, month);
  const whyNone = async (month) => { const v = versionFor(await ruleVersions(q), month);
    if (!v) return `No approved pay rules cover ${monthName(month)}.`;
    return month === monthOf(today()) || (month === prevMonth(monthOf(today())) && Number(today().slice(8)) <= LAST_MONTH_UNTIL) ? `Pay for ${monthName(month)} has not been worked out yet. The app does it after each round of collecting, about once an hour.`
      : `Pay for ${monthName(month)} was never worked out: the estimates began later.`; };
  /* What was recorded as paid for the month: his standing salary line. */
  const recordedFor = async (month) => new Map((await q(`SELECT person_id::text AS p, sum(-amount)::float AS amount, bool_or(source_ref LIKE 'pay_run:%') AS by_run FROM driver_ledger_standing WHERE type_code = 'salary' AND effective_on BETWEEN $1::date AND $2::date GROUP BY 1`, [month, monthEnd(month)])).map((r) => [Number(r.p), r]));
  const months = async () => (await q(`SELECT DISTINCT to_char(month, 'YYYY-MM-DD') AS month FROM pay_estimate_pass ORDER BY 1 DESC LIMIT 24`)).map((r) => ({ month: r.month, name: monthName(r.month) }));
  app.get('/api/pay/drivers', gated(async (req) => {
    const month = monthOfReq(req); const pass = await passOf(month); const base = { month, month_name: monthName(month), today: today(), months: await months() };
    if (!pass) return { ...base, people: [], absent_reason: await whyNone(month) };
    const [rows, rec, nameOf] = [await q(`SELECT person_id::text AS person_id, name, fleet_id, plan, result FROM pay_estimate_day WHERE month = $1::date AND day = $2::date ORDER BY name, person_id`, [month, pass.day]), await recordedFor(month), await fleetNames(q)];
    const c = pass.company; const plans = Object.fromEntries(Object.entries(c.plans).map(([k, p]) => [k, { label: PLAN_WORDS[k], people: p.people, known: p.known, pay: A(p.pay), low: A(p.low), usual: A(p.usual), high: A(p.high) }]));
    const paid = Object.entries(plans).filter(([k]) => ['company', 'hotel'].includes(k)).map(([, p]) => p); const add = (k) => (paid.some((p) => p.known) ? r2(paid.reduce((a, p) => a + p[k], 0)) : null);
    return { ...base, absent_reason: null, day: pass.day, worked_at: pass.at, over: c.over === true, trial: trialOf(month, versionFor(await ruleVersions(q), month)?.rules), to: c.to, version_id: c.version_id,
      company: { pay: add('pay'), low: add('low'), usual: add('usual'), high: add('high'), known: paid.reduce((a, p) => a + p.known, 0), of: paid.reduce((a, p) => a + p.people, 0), plans, steps: c.steps, near_step: c.near_step, tolls_known: c.tolls_known,
        net_revenue: A(c.net_revenue), net_revenue_absent_reason: c.net_revenue_absent_reason || null, unplaced: A(c.unplaced?.net ?? null),
        charging_unmatched: { ...c.charging_unmatched, cost: A(c.charging_unmatched?.cost ?? null) }, recorded: rec.size ? r2([...rec.values()].reduce((a, r) => a + r.amount, 0)) : null },
      waits: c.waits,
      people: rows.map((r) => { const p = shownPay(r.result); const x = rec.get(Number(r.person_id));
        return { person_id: Number(r.person_id), name: r.name, ext_id: r.result.ext_id, fleet_id: r.fleet_id, fleet_name: r.fleet_id ? nameOf(r.fleet_id) : null, plan: r.plan, plan_label: PLAN_WORDS[r.plan], ...p, recorded: x ? r2(x.amount) : null, difference: x && p.pay != null ? r2(x.amount - p.pay) : null }; }) };
  }));

  /* ── one driver ────────────────────────────────────────────────────── */
  const who = async (req) => {
    if (!blank(req.query.person)) return personOf(q, req.query.person);
    const ext = text(req.query.id, 'The driver', 200); if (!ext) no('Say which driver.');
    const [r] = await q(`SELECT driver_id::text AS id FROM driver_platform_id WHERE external_id = $1 AND detached_at IS NULL ORDER BY driver_id LIMIT 1`, [ext]);
    if (!r) missing('That driver is on no person record yet, so his pay cannot be put together. The app links him on its next pass.');
    return personOf(q, r.id);
  };
  app.get('/api/pay/driver', gated(async (req) => {
    const p = await who(req); const month = monthOfReq(req); const pass = await passOf(month);
    const base = { month, month_name: monthName(month), today: today(), person_id: p.id, name: p.name, months: await months() };
    const row = pass ? await estimateRow(q, p.id, month, pass.day) : null;
    if (!row) return { ...base, result: null, absent_reason: pass ? `${p.name} has no trip in ${monthName(month)} and no pay plan, so there is nothing to work out.` : await whyNone(month) };
    const [hist, rec, run, terms, v] = [await q(`SELECT to_char(day, 'YYYY-MM-DD') AS day, base::float AS base, pct::float AS pct, pay::float AS pay, pay_low::float AS low, pay_usual::float AS usual, pay_high::float AS high FROM pay_estimate_day WHERE person_id = $1 AND month = $2::date ORDER BY day`, [p.id, month]),
      (await recordedFor(month)).get(p.id), (await q(`SELECT p.id, p.run_id, p.state, r.approved_by, to_char(r.approved_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS approved_on, p.paid_amount::float AS paid_amount, to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on FROM pay_run_person p JOIN pay_run r ON r.id = p.run_id
        JOIN driver_ledger_standing s ON s.id = p.salary_entry_id WHERE p.person_id = $1 AND r.month = $2::date ORDER BY p.id DESC LIMIT 1`, [p.id, month]))[0] || null,
      await termsOf(p.id), (await ruleVersions(q)).find((x) => x.id === row.version_id)];
    const nameOf = await fleetNames(q); const res = shownPay(row.result, { whole: true });
    return { ...base, absent_reason: null, ext_id: row.result.ext_id, fleet_id: row.fleet_id, fleet_name: row.fleet_id ? nameOf(row.fleet_id) : null, plan: row.plan, plan_label: PLAN_WORDS[row.plan], day: pass.day, worked_at: pass.at, over: row.result.over === true, trial: trialOf(month, v?.rules), result: res, history: hist,
      steps: v ? bandWords(v.rules.company.bands) : null, rules: v ? ruleLines(v.rules) : null, recorded: rec ? r2(rec.amount) : null, recorded_by_run: rec?.by_run === true, difference: rec && res.pay != null ? r2(rec.amount - res.pay) : null,
      run: run ? { ...run, id: Number(run.id), run_id: Number(run.run_id) } : null, terms };
  }));

  /* ── what is agreed with one driver ────────────────────────────────── */
  const termsOf = async (person) => (await q(`SELECT t.id, t.person_id::text AS person_id, d.full_name AS name, t.kind, t.amount::float AS amount, to_char(t.from_month, 'YYYY-MM-DD') AS from_month, t.note, t.entered_by, to_char(t.entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS entered_on,
        t.approved_by, to_char(t.approved_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS approved_on, t.refused_by, t.refused_why FROM pay_person_term t JOIN driver d ON d.id = t.person_id WHERE ($1::bigint IS NULL OR t.person_id = $1) ORDER BY t.id DESC LIMIT 500`, [person]))
    .map((t) => ({ ...t, id: Number(t.id), person_id: Number(t.person_id), kind_label: TERM_KINDS[t.kind], state: t.refused_by ? 'turned down' : t.approved_by ? 'agreed' : 'waiting' }));
  app.get('/api/pay/terms', gated(async () => {
    /* The people a term can be about: on the hotel plan, or owing an advance. */
    const people = await q(`SELECT d.id::text AS person_id, d.full_name AS name, c.subcategory = 'fixed_salary' AS hotel, coalesce(a.left, 0)::float AS advance_left FROM driver d
        LEFT JOIN LATERAL (SELECT category, subcategory FROM driver_category_change x WHERE x.person_id = d.id AND x.effective_from <= $1::date ORDER BY x.effective_from DESC, x.set_at DESC, x.id DESC LIMIT 1) c ON true
        LEFT JOIN LATERAL (SELECT sum(l.amount) AS left FROM driver_ledger_standing l WHERE l.person_id = d.id AND l.book = 'advance') a ON true
       WHERE c.subcategory = 'fixed_salary' OR a.left > 0 ORDER BY d.full_name, d.id`, [today()]);
    return { today: today(), terms: await termsOf(null), people: people.map((p) => ({ ...p, person_id: Number(p.person_id), hotel: p.hotel === true })), kinds: Object.entries(TERM_KINDS).map(([code, label]) => ({ code, label })), hotel_salary: versionFor(await ruleVersions(q), monthOf(today()))?.rules.hotel.basic_salary ?? null };
  }));
  const paidUpTo = async (tq, person) => (await tq(`SELECT to_char(max(r.month), 'YYYY-MM-DD') AS m FROM pay_run r JOIN pay_run_person p ON p.run_id = r.id JOIN driver_ledger_standing s ON s.id = p.salary_entry_id WHERE p.person_id = $1`, [person]))[0]?.m || null;
  app.post('/api/pay/term', write(async (tq, b, by, { dry, ip }) => {
    const p = await personOf(tq, b.person_id);
    if (!Object.hasOwn(TERM_KINDS, b.kind)) no('Say what is agreed: a basic salary, or what comes off for his advance.');
    const amount = money(b.amount, TERM_KINDS[b.kind], { zero: b.kind === 'advance_a_month' }); const from = aMonth(b.from_month);
    const note = reason(b.note, b.kind === 'advance_a_month' ? 'Say where his written agreement is kept.' : 'Say where the amount comes from, such as his contract.');
    await tq(`SELECT pg_advisory_xact_lock(hashtext('driver_ledger:' || $1::text))`, [p.id]);
    const upTo = await paidUpTo(tq, p.id); if (upTo && from <= upTo) no(`${p.name} was already paid for ${monthName(upTo)}. Start it in ${monthName(nextMonth(upTo))} or later.`);
    if (b.kind === 'basic_salary') {
      const [c] = await tq(`SELECT subcategory FROM driver_category_change WHERE person_id = $1 AND effective_from <= $2::date ORDER BY effective_from DESC, set_at DESC, id DESC LIMIT 1`, [p.id, monthEnd(from)]);
      if (c?.subcategory !== 'fixed_salary') no(`${p.name} is not on the hotel plan in ${monthName(from)}, so a basic salary would never be used. Set his category first.`);
    }
    const [w] = await tq(`SELECT id FROM pay_person_term WHERE person_id = $1 AND kind = $2 AND approved_by IS NULL AND refused_by IS NULL`, [p.id, b.kind]);
    if (w) clash('One of these already waits for a second person. Answer that one first.');
    const [row] = await tq(`INSERT INTO pay_person_term (person_id, kind, amount, from_month, note, entered_by) VALUES ($1, $2, $3::numeric, $4::date, $5, $6) RETURNING id`, [p.id, b.kind, amount, from, note, by]);
    await audit(tq, { by, ip, action: 'pay_term', person: p.id, why: note, payload: { kind: b.kind, amount, from } });
    return { log: { about: { type: 'driver', id: p.id, name: p.name }, after: { [TERM_KINDS[b.kind]]: amount, from, state: 'waiting for a second person' } }, id: dry ? null : Number(row.id), sentence: `${p.name}, from ${monthName(from)}: ${b.kind === 'basic_salary' ? `a basic salary of ${aed(amount)} a month` : amount ? `${aed(amount)} comes off each month until his advance is paid back` : 'nothing comes off for his advance'}. It counts once a second person approves it.` };
  }, { gate: true }));
  app.post('/api/pay/term/answer', write(async (tq, b, by, { ip }) => {
    const [t] = await tq(`SELECT t.*, to_char(t.from_month, 'YYYY-MM-DD') AS m, d.full_name AS name FROM pay_person_term t JOIN driver d ON d.id = t.person_id WHERE t.id = $1::bigint FOR UPDATE OF t`, [id(b.id, 'That line')]);
    if (!t) missing('There is no such line.');
    if (t.approved_by || t.refused_by) clash('That was already answered.');
    if (b.answer === 'refuse') { await tq(`UPDATE pay_person_term SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [t.id, by, reason(b.why, 'Say why it is turned down.')]); return { id: Number(t.id), sentence: `Turned down. Nothing changes for ${t.name}.` }; }
    if (b.answer !== 'approve') no('Say whether you approve it or not.');
    if (same(by, t.entered_by)) no('A second person must approve it: you entered it yourself.');
    const upTo = await paidUpTo(tq, t.person_id); if (upTo && t.m <= upTo) clash(`${t.name} was paid for ${monthName(upTo)} in the meantime. Turn this down and enter it again from a later month.`);
    await tq(`UPDATE pay_person_term SET approved_by = $2, approved_at = now() WHERE id = $1`, [t.id, by]);
    await audit(tq, { by, ip, action: 'pay_term', person: Number(t.person_id), why: t.note, payload: { id: Number(t.id), answer: 'approved' } });
    return { log: { about: { type: 'driver', id: Number(t.person_id), name: t.name }, before: { state: 'waiting for a second person' }, after: { [TERM_KINDS[t.kind]]: Number(t.amount), from: t.m, state: 'approved' } }, id: Number(t.id), sentence: `Approved. It counts for ${t.name} from ${monthName(t.m)}.` };
  }, { gate: true }));

  /* ── leave and absence ─────────────────────────────────────────────── */
  app.get('/api/pay/leave', gated(async (req) => {
    const month = blank(req.query.month) ? monthOf(today()) : aMonth(req.query.month); const end = monthEnd(month);
    const rows = await q(`SELECT a.id, a.person_id::text AS person_id, d.full_name AS name, a.kind, to_char(a.from_day, 'YYYY-MM-DD') AS from_day, to_char(a.to_day, 'YYYY-MM-DD') AS to_day, a.to_day - a.from_day + 1 AS days, a.note, a.entered_by, to_char(a.entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS entered_on, a.undone_by, a.undone_why,
          (SELECT min(p.external_id) FROM driver_platform_id p WHERE p.driver_id = a.person_id AND p.detached_at IS NULL) AS ext_id FROM person_absence a JOIN driver d ON d.id = a.person_id
         WHERE a.from_day <= $2::date AND a.to_day >= $1::date ORDER BY a.undone_at IS NOT NULL, a.from_day DESC, a.id DESC`, [month, end]);
    const now = today();
    const standing = rows.filter((r) => !r.undone_by);
    return { month, month_name: monthName(month), from: month, to: end, today: now, kinds: LEAVE_KINDS.map(([code, label]) => ({ code, label })), away_today: new Set(standing.filter((r) => r.from_day <= now && r.to_day >= now).map((r) => r.person_id)).size,
      people: new Set(standing.map((r) => r.person_id)).size, rows: rows.map((r) => ({ ...r, id: Number(r.id), person_id: Number(r.person_id), days: Number(r.days), label: LEAVE[r.kind] })) };
  }));
  app.post('/api/pay/leave', write(async (tq, b, by, { dry, ip }) => {
    if (!blank(b.undo)) {
      const [a] = await tq(`SELECT a.*, to_char(a.from_day, 'YYYY-MM-DD') AS f, to_char(a.to_day, 'YYYY-MM-DD') AS t, d.full_name AS name FROM person_absence a JOIN driver d ON d.id = a.person_id WHERE a.id = $1::bigint FOR UPDATE OF a`, [id(b.undo, 'That line')]);
      if (!a) missing('There is no such line.'); if (a.undone_by) clash('That was already undone.');
      const why = reason(b.why, 'Say why it is undone.');
      await tq(`UPDATE person_absence SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [a.id, by, why]);
      await audit(tq, { by, ip, action: 'absence', person: Number(a.person_id), why, payload: { undone: Number(a.id) } });
      return { id: Number(a.id), sentence: `${LEAVE[a.kind]} of ${a.name}, ${a.f} to ${a.t}, is undone. The line stays on the list.` };
    }
    const p = await personOf(tq, b.person_id); if (!Object.hasOwn(LEAVE, b.kind)) no('Choose the kind of leave or absence.');
    const from = day(b.from_day, 'The first day'); const to = day(b.to_day, 'The last day');
    if (to < from) no('The last day is before the first.'); if (Date.parse(to) - Date.parse(from) > 366 * 864e5) no('That is more than a year. Check the days.');
    const note = text(b.note, 'The note', 300); if (b.kind === 'other' && !note) no('Say what kind of absence it is.');
    if (b.kind === 'absent' && to > today()) no('An absence without leave is recorded once it has happened. For days to come, choose a kind of leave.');
    await tq(`SELECT pg_advisory_xact_lock(hashtext('absence:' || $1::text))`, [p.id]);
    const [o] = await tq(`SELECT kind, to_char(from_day, 'YYYY-MM-DD') AS f, to_char(to_day, 'YYYY-MM-DD') AS t FROM person_absence WHERE person_id = $1 AND undone_at IS NULL AND from_day <= $3::date AND to_day >= $2::date LIMIT 1`, [p.id, from, to]);
    if (o) clash(`${p.name} already has ${LEAVE[o.kind].toLowerCase()} from ${o.f} to ${o.t}. Undo that line first, or choose other days.`);
    /* A day he drove is a day he was not away: said, and never refused, because
       the leave can begin after a morning's work. */
    const [t] = await tq(`SELECT count(DISTINCT (t.requested_at AT TIME ZONE 'Asia/Dubai')::date)::int AS n FROM trip t JOIN driver_platform_id x ON x.platform = t.platform AND x.external_id = t.driver_ext_id AND x.detached_at IS NULL
        WHERE x.driver_id = $1 AND t.status = 'completed' AND t.platform <> 'fms' AND t.requested_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Dubai') AND t.requested_at < (($3::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`, [p.id, from, to]);
    const [row] = await tq(`INSERT INTO person_absence (person_id, kind, from_day, to_day, note, entered_by) VALUES ($1, $2, $3::date, $4::date, $5, $6) RETURNING id`, [p.id, b.kind, from, to, note, by]);
    await audit(tq, { by, ip, action: 'absence', person: p.id, why: note || LEAVE[b.kind], payload: { kind: b.kind, from, to } });
    const n = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
    /* Leave typed after the month was paid changes nothing in it, and nothing
       said so: the days were lost to his pay at the month's end. */
    const done = b.kind === 'other' ? [] : await tq(`SELECT DISTINCT to_char(r.month, 'YYYY-MM-DD') AS m FROM pay_run_person x JOIN pay_run r ON r.id = x.run_id JOIN driver_ledger_standing s ON s.id = x.salary_entry_id WHERE x.person_id = $1 AND r.month BETWEEN $2::date AND $3::date ORDER BY 1`, [p.id, monthOf(from), to]);
    return { id: dry ? null : Number(row.id), days: n, checks: [{ ok: !t.n, text: t.n ? `He completed trips on ${t.n} of these days. Check them.` : 'He completed no trip on these days.' },
      ...done.map((r) => ({ ok: false, text: `His pay for ${monthName(r.m)} is approved already, so these days change nothing in it. To count them, undo his line on Pay run and work it out again.` }))],
      sentence: `${p.name}: ${LEAVE[b.kind].toLowerCase()}, ${from} to ${to}, ${n} ${n === 1 ? 'day' : 'days'}. The estimate of his month counts no work on them. ${b.kind === 'other' ? 'It changes nothing else in his pay by itself.' : 'What a day of it adds to his pay, or takes off it, is a rule on Pay rules.'}` };
  }, { gate: true }));

  /* ── profit per driver ─────────────────────────────────────────────── */
  app.get('/api/pay/profit', gated(async (req) => {
    const month = blank(req.query.month) ? prevMonth(monthOf(today())) : aMonth(req.query.month); if (month > monthOf(today())) no('That month has not started.');
    const end = monthEnd(month); const to = end < today() ? end : today(); const p = [month, to, null, null];
    const facts = await readFacts({ q, netSplit, month, today: today() });
    const [w, costs, recovered, investors, his, charged, pay, charges, people] = [await makeWhereStatement({ q, F, W })(p, { topOnly: true }), await costStatement(q, { from: month, to }), await recoveredLine(q, { from: month, to }), await investorBlock(q, netSplit, p),
      await tollsByPerson(q, { from: month, to, noRefund: 'driver' }), await tollsCharged(q, { from: month, to: end }), await recordedFor(month),
      new Map((await q(`WITH link AS (${LINK_SQL}) SELECT l.person_id::text AS p, sum(s.cost_incl_vat)::text AS cost, count(*) FILTER (WHERE s.cost_incl_vat IS NULL)::int AS no_cost, count(*)::int AS n FROM charging_session s JOIN link l ON l.yc_user_id = s.yc_user_id WHERE s.kwh > 0 AND (s.started_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date GROUP BY 1`, [month, to])).map((r) => [Number(r.p), r])),
      new Map((await q(`SELECT e.person_id::text AS p, sum(o.own)::text AS own FROM cost_entry e CROSS JOIN LATERAL (SELECT coalesce(sum(s.amount), 0) AS own FROM cost_share s WHERE s.entry_id = e.id AND s.bearer = 'company') o WHERE e.person_id IS NOT NULL AND ${COUNTED('e')} AND NOT ${UNDONE('e')} AND e.reverses_id IS NULL AND e.book_from <= $2::date AND e.book_to >= $1::date AND e.book_from >= $1::date AND e.book_to <= $2::date GROUP BY 1`, [month, end])).map((r) => [Number(r.p), toFils(r.own)]))];
    const is = incomeStatement(w.top, Object.fromEntries(costs.cost_of_revenue.map((l) => [l.key, l])), { from: month, to, ops: costs.operating_costs, investors, recovered });
    const cor = Object.fromEntries(costs.cost_of_revenue.map((l) => [l.key, l]));
    const over = end < today(); const nameOf = await fleetNames(q);
    /* `noRefund: 'driver'` above: a crossing during his hotel job is never his to
       pay, and it is still a cost of his trips. Left out, AED 2,568 of a made-up
       November stood on "nobody" though the app knew who had the car. */
    const rows = facts.people.filter((x) => x.trips || x.net.net || pay.has(x.person_id) || his.has(x.person_id) || charges.has(x.person_id)).map((x) => {
      const investor = x.plan === 'investor'; const why = [];
      const net = investor ? x.investor_fee_so_far : x.unmeasured.length ? null : x.net.net;
      if (net == null) why.push(investor ? 'their monthly amount is not typed' : x.unmeasured[0]);
      const rec = x.recovered.amount || 0;
      /* An investor charges at his own cost. PowerDrive's bill holds it all the
         same, so on the Income Statement it is in the charging line, and here in
         the row of what is placed on nobody. */
      const c = charges.get(x.person_id); const charging = investor ? 0 : c && !c.no_cost ? toFils(c.cost) : c ? null : x.charging_known || !x.should_charge ? 0 : null;
      if (charging == null) why.push(c ? `${c.no_cost} of their charging sessions have no cost from PowerDrive` : 'no PowerDrive wallet is matched to them');
      const paid = pay.get(x.person_id); const driverPay = investor ? 0 : paid ? toFils(paid.amount) : null;
      if (driverPay == null) why.push(over ? 'their pay is not recorded yet' : 'the month is not over, so their pay is not recorded');
      const t = his.get(x.person_id); const salik = x.tolls.known ? (t?.cost || 0) - (charged.get(x.person_id) || 0) : null;
      if (salik == null) why.push(x.tolls.why);
      const all = [net, charging, driverPay, salik]; const profit = all.some((v) => v == null) ? null : net + rec - charging - driverPay - salik;
      return { person_id: x.person_id, name: x.name, ext_id: x.ext_id, fleet_id: x.fleet_id, fleet_name: x.fleet_id ? nameOf(x.fleet_id) : null, investor, trips: x.trips, net_revenue: A(net), recovered: A(rec), charging: A(charging), driver_pay: A(driverPay), salik_borne: A(salik), profit: A(profit), missing: why, employment: A(people.get(x.person_id) || 0) };
    });
    /* THE TOTAL IS THE INCOME STATEMENT'S, line for line, and what no driver's
       row holds is a row of its own: the difference, never hidden in a rounding. */
    const st = { net_revenue: investors ? is.investors?.net_revenue_and_fees ?? null : is.net_revenue, recovered: is.recovered_trips?.value ?? 0,
      charging: cor.charging?.value == null ? null : r2(-cor.charging.value), driver_pay: cor.driver_pay?.value == null ? null : r2(-cor.driver_pay.value), salik_borne: cor.salik_paid?.value == null ? null : r2(-cor.salik_paid.value) };
    const part = (k) => r2(rows.reduce((acc, r) => acc + (r[k] || 0), 0));
    const rest = Object.fromEntries(Object.keys(st).map((k) => [k, st[k] == null ? null : r2(st[k] - part(k))]));
    const why = { net_revenue: is.net_revenue_absent_reason, ...Object.fromEntries([['charging', 'charging'], ['driver_pay', 'driver_pay'], ['salik_borne', 'salik_paid']].map(([k, l]) => [k, cor[l]?.value == null ? cor[l]?.absent_reason || null : cor[l]?.state !== 'complete' ? cor[l]?.state_text || cor[l]?.note || null : null])) };
    return { month, month_name: monthName(month), from: month, to, over, today: today(), months: (await q(`SELECT to_char(x, 'YYYY-MM-DD') AS m FROM generate_series(date_trunc('month', $1::date) - interval '11 months', date_trunc('month', $1::date), interval '1 month') x ORDER BY 1 DESC`, [today()])).map((r) => ({ month: r.m, name: monthName(r.m) })),
      rows, not_placed: rest, statement: st, statement_why: why, gross_profit: is.gross_profit, investors: rows.filter((r) => r.investor).length };
  }));
}

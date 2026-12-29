/* THE DAILY ESTIMATE: every driver's month so far, kept day by day.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 5.5 to 5.8; sql/schema_v164.sql. Written by the
   collector after the :15 and :45 roll-ups (src/index.js), because reading a
   whole fleet's month and drawing 1,000 months for every driver does not belong
   in a page request. The pages read the stored rows.

   The last pass of a day stands for that day and the days before are kept, so
   "what changed since yesterday" is a comparison of two things that were shown,
   and how good the estimates were can be counted for ever.

   LAST MONTH IS WORKED OUT TOO until the 15th: its late fares, charges and the
   Salik statement arrive in the first days of the next one.

   Nothing here is pay. What is paid is worked out again from the facts by the
   pay run (api/pay_run_routes.js), and approved by a person. */
import { readFacts, limitsOn, addDays, monthStart, monthEnd, prevMonth, ruleVersions } from './facts.js';
import { workOut, whatChanged } from './engine.js';
import { project, patternOf, sharedPattern, weekdayWeights, backtest, PATTERN_MIN_DAYS } from './project.js';
import { versionFor } from './rules.js';
import { fromBefore } from './settle.js';
import { netOf } from '../../api/net_split.js';

export const LAST_MONTH_UNTIL = 15;
/** Within this much of a step, a person looks before payday (5.7). In fils. */
export const NEAR_STEP = 30000;
const aed = (f) => (f == null ? null : Math.round(f) / 100);

/** Every driver's result for a month: { facts, limits, rows: [{ f, r, p }] },
    `p` the likely range at month end. The one place facts meet the rules. */
export async function workMonth({ q, netSplit, month, today, history = false, last = false, skip = null }) {
  const facts = await readFacts({ q, netSplit, month, today, history, last, skip });
  if (!facts.version) return { facts, limits: null, rows: [], why: 'no_rules' };
  const limits = await limitsOn(q, facts.to);
  const { rules } = facts;
  /* What Uber filed since for a month that was paid on what was known. */
  const back = await fromBefore({ q, netSplit, before: month, today });
  if (back.size) for (const f of facts.people) f.from_before = (back.get(f.person_id) || []).filter((b) => b.ready && b.amount);
  const rows = facts.people.map((f) => ({ f, r: workOut({ rules, limits, facts: f, month }), p: null }));
  if (history && !facts.over) {
    const weights = weekdayWeights(facts.fleetDays.filter((d) => d.day < today));
    const onSteps = rows.filter((x) => x.r.plan === 'company' && x.r.base != null);
    const leaveOf = (f) => (d) => f.absences.some((a) => a.a <= d && a.b >= d) || (f.employed && (d > f.employed.to || d < f.employed.from));
    const pat = new Map(onSteps.map(({ f }) => {
      const days = [...new Set([...f.history.fares.keys(), ...f.history.kwh.keys()])].map((day) => ({ day, fares: f.history.fares.get(day) || 0, kwh: f.history.kwh.get(day) || 0 }));
      return [f.person_id, patternOf(days, { day: today, rate: rules.charging_per_kwh, leave: leaveOf(f), since: f.history.fares.size ? [...f.history.fares.keys()].sort()[0] : null })];
    }));
    const shared = sharedPattern([...pat.values()]);
    for (const x of onSteps) {
      const own = pat.get(x.f.person_id);
      const part = x.f.employed && rules.part_month === 'calendar_days' ? x.f.employed.days / x.f.employed.of : 1;
      x.p = project({ bands: rules.company.bands, part, base: x.r.base, extra: (x.r.tips || 0) + (x.r.leave || 0) + (x.r.leave_ahead || 0), month, day: today, person: x.f.person_id, pattern: own.n >= PATTERN_MIN_DAYS ? own : shared, weights, leave: leaveOf(x.f), doneToday: x.f.history.fares.get(today) || 0 });
    }
  }
  return { facts, limits, rows };
}

/* What a row keeps, still in fils: the pages turn it into dirhams once
   (api/pay_routes.js). */
const keep = ({ f, r, p }, changed) => ({ category: f.category, subcategory: f.subcategory, ext_id: f.ext_id, trips: f.trips, days_worked: f.days_worked, kwh: f.kwh, over: f.over,
  lines: r.lines, waits: r.waits, base: r.base, pct: r.pct, step: r.step, steps: r.steps || null, share: r.share, salary: r.salary, tips: r.tips, leave: r.leave, pay: r.pay, tolls: r.tolls, take_off: r.take_off, given_back: r.given_back || 0, transfer: r.transfer,
  breaches: r.breaches, next: r.next, safety: r.safety, per_trip: r.per_trip ?? null, not_paid: r.not_paid || null, fee: f.investor_fee, net: f.unmeasured.length ? null : f.net.net,
  employed: f.employed, absences: f.absences, near_step: nearStep(r), range: p, changed });
/** How far the base is from the nearest step, when that is close enough for a
    person to look. */
export function nearStep(r) {
  if (r.base == null || !r.steps) return null;
  const d = r.steps.slice(1).map((s) => r.base - s.from).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  return d != null && Math.abs(d) <= NEAR_STEP ? d : null;
}

/* A REASON THAT HOLDS FOR EVERYBODY IT COUNTS. The list said "2 crossings may
   be his: 2 drivers" when one of the two had three, and "He worked 21 days"
   for men who worked other numbers of days: the first man's words over
   everybody. Where the words differ, these say what is true of all of them. */
const ALL = {
  no_plan: 'The driver has no category, or is marked Cancelled and has trips that no category covers, so no pay plan applies',
  plan_changed: 'His plan changed inside the month. The app does not split a month between two plans',
  part_month: 'He was with us for a part of the month, and nobody has decided what a part month pays',
  unmeasured: 'Net Revenue cannot be worked out for a platform he drove on',
  no_fare: 'Some of his trips have no fare yet', no_fee: 'Uber has not filed its commission on some of his trips, so his base is too high',
  not_filed: 'Uber\u2019s statement is not in for some days he drove, so his tips and the tax on its commission are missing',
  no_wallet: 'He worked in an electric car and no charging is matched to him, so his base is too high',
  no_tolls: 'A Salik statement for the month is not in, or not all in',
  no_refunds: 'What Uber paid back of the tolls is not all in yet, so what they cost him is not known',
  doubtful_tolls: 'Some crossings may be his and nobody has said yet',
  typed_tolls: 'A Salik deduction was typed on his account for this month by hand, and the statement\u2019s tolls would come on top of it',
};
/** Everything results wait for: [{ code, people, text, whose }], most first. */
export function waitsOf(results) {
  const m = new Map();
  for (const r of results) for (const w of r.waits) { const x = m.get(w.code) || { code: w.code, people: 0, text: w.text, whose: w.whose }; x.people += 1; if (x.text !== w.text) x.text = ALL[w.code] || x.text; m.set(w.code, x); }
  return [...m.values()].sort((a, b) => b.people - a.people);
}

/** Totals of the company for one pass, with no name in them. */
export function companyOf({ facts, rows }) {
  const by = {};
  for (const { r } of rows) { const b = by[r.plan] || { people: 0, pay: 0, known: 0, low: 0, usual: 0, high: 0 }; by[r.plan] = b; b.people += 1; if (r.pay != null) { b.pay += r.pay; b.known += 1; } }
  for (const { r, p } of rows) if (r.pay != null) { const b = by[r.plan]; b.low += p ? p.low.pay : r.pay; b.usual += p ? p.usual.pay : r.pay; b.high += p ? p.high.pay : r.pay; }
  const steps = rows.filter((x) => x.r.plan === 'company' && x.r.pct != null).reduce((m, x) => m.set(x.r.pct, (m.get(x.r.pct) || 0) + 1), new Map());
  return { ...facts.company, plans: by, waits: waitsOf(rows.map((x) => x.r)), steps: [...steps].map(([pct, people]) => ({ pct, people })).sort((a, b) => a.pct - b.pct),
    tolls_known: rows.filter((x) => x.r.plan === 'company' && x.r.tolls?.known).length, near_step: rows.filter((x) => nearStep(x.r) != null).length, version_id: facts.version.id, to: facts.to, over: facts.over };
}

/** Work a month out and store it as the estimate of `today`. */
export async function writeEstimate({ q, netSplit, month, today }) {
  const done = await workMonth({ q, netSplit, month, today, history: true });
  if (done.why) return { month, people: 0, skipped: 'no approved rules cover this month' };
  const before = new Map((await q(`SELECT DISTINCT ON (person_id) person_id::text AS id, to_char(day, 'YYYY-MM-DD') AS day, result FROM pay_estimate_day
      WHERE month = $1::date AND day < $2::date ORDER BY person_id, day DESC`, [month, today])).map((r) => [r.id, r]));
  const out = done.rows.map((x) => {
    const old = before.get(String(x.f.person_id));
    const c = old ? whatChanged(old.result, x.r) : null;
    const res = keep(x, c && (c.lines.length || c.by) ? { ...c, since: old.day } : old ? { since: old.day, lines: [], by: 0 } : null);
    return { person_id: x.f.person_id, name: x.f.name, fleet_id: x.f.fleet_id, plan: x.r.plan, base: aed(x.r.base), pct: x.r.pct, pay: aed(x.r.pay),
      pay_low: aed(x.p?.low.pay ?? null), pay_usual: aed(x.p?.usual.pay ?? null), pay_high: aed(x.p?.high.pay ?? null), result: res };
  });
  for (let i = 0; i < out.length; i += 100) {
    await q(`INSERT INTO pay_estimate_day (person_id, month, day, worked_at, version_id, name, fleet_id, plan, base, pct, pay, pay_low, pay_usual, pay_high, result)
        SELECT x.person_id, $2::date, $3::date, now(), $4::bigint, x.name, x.fleet_id, x.plan, x.base, x.pct, x.pay, x.pay_low, x.pay_usual, x.pay_high, x.result
          FROM jsonb_to_recordset($1::jsonb) AS x(person_id bigint, name text, fleet_id text, plan text, base numeric, pct numeric, pay numeric, pay_low numeric, pay_usual numeric, pay_high numeric, result jsonb)
        ON CONFLICT (person_id, month, day) DO UPDATE SET worked_at = now(), version_id = EXCLUDED.version_id, name = EXCLUDED.name, fleet_id = EXCLUDED.fleet_id, plan = EXCLUDED.plan, base = EXCLUDED.base,
          pct = EXCLUDED.pct, pay = EXCLUDED.pay, pay_low = EXCLUDED.pay_low, pay_usual = EXCLUDED.pay_usual, pay_high = EXCLUDED.pay_high, result = EXCLUDED.result`,
    [JSON.stringify(out.slice(i, i + 100)), month, today, done.facts.version.id]);
  }
  /* Somebody the earlier pass of today had and this one does not (two records
     found to be one man): his row of today would stand beside the new one. */
  await q(`DELETE FROM pay_estimate_day WHERE month = $1::date AND day = $2::date AND NOT (person_id = ANY($3::bigint[]))`, [month, today, out.map((x) => x.person_id)]);
  await q(`INSERT INTO pay_estimate_pass (month, day, people, company) VALUES ($1::date, $2::date, $3, $4::jsonb)
      ON CONFLICT (month, day) DO UPDATE SET worked_at = now(), people = EXCLUDED.people, company = EXCLUDED.company`, [month, today, out.length, JSON.stringify(companyOf(done))]);
  return { month, people: out.length };
}

/** The collector's pass: this month, and last month in its first days. */
export async function payPass({ q, netSplit, today }) {
  const versions = await ruleVersions(q);
  const month = monthStart(today); const last = prevMonth(month);
  const months = [...(Number(today.slice(8)) <= LAST_MONTH_UNTIL && versionFor(versions, last) ? [last] : []), ...(versionFor(versions, month) ? [month] : [])];
  const out = [];
  for (const m of months) out.push(await writeEstimate({ q, netSplit, month: m, today }));
  return out;
}

/* ── how often the range was right ─────────────────────────────────────────
   Finished months, each read to its last day, with everything after day 5, 10,
   15, 20 and 25 hidden in turn. Every driver with 15 working days or more is
   counted as if he were on the company plan, because the months before the
   rules began have no categories. What is kept names nobody. */
export const TEST_DAYS = Object.freeze([5, 10, 15, 20, 25]);
export async function payBacktest({ q, netSplit, today, months = 6 }) {
  const versions = await ruleVersions(q);
  const rules = (versionFor(versions, monthStart(today)) || versions.filter((v) => v.approved_by).at(-1))?.rules;
  if (!rules) return [];
  const out = [];
  let m = prevMonth(monthStart(today));
  for (let i = 0; i < months; i += 1, m = prevMonth(m)) {
    const f = await readFacts({ q, netSplit, month: m, today: addDays(monthEnd(m), 1), history: true });
    const before = await netSplit([addDays(m, -56), monthEnd(m), null, null]);
    const days = new Map();
    for (const a of before.atoms) {
      const key = a.acct ? before.keyOf(a.acct, a.person_key) : null;
      if (!key?.startsWith('p:') || before.unmeasured.has(a.platform)) continue;
      const d = days.get(key.slice(2)) || new Map(); days.set(key.slice(2), d);
      const x = d.get(a.day) || { day: a.day, fares: 0, kwh: 0 }; d.set(a.day, x); x.fares += netOf(a) - a.tips - a.tolls;
    }
    for (const p of f.people) for (const [day, kwh] of p.history.kwh) { const d = days.get(String(p.person_id)); if (!d) continue; const x = d.get(day) || { day, fares: 0, kwh: 0 }; x.kwh += kwh; d.set(day, x); }
    const people = [...days].map(([id, d]) => ({ id, days: [...d.values()] }));
    for (const onDay of TEST_DAYS) {
      const r = backtest({ bands: rules.company.bands, rate: rules.charging_per_kwh, people, month: m, onDay });
      if (!r) continue;
      out.push({ month: m, ...r });
      await q(`INSERT INTO pay_backtest (month, on_day, drivers, in_range, right_pct, typical_error_pct, bias_pct) VALUES ($1::date, $2, $3, $4, $5, $6, $7)
          ON CONFLICT (month, on_day) DO UPDATE SET run_at = now(), drivers = EXCLUDED.drivers, in_range = EXCLUDED.in_range, right_pct = EXCLUDED.right_pct, typical_error_pct = EXCLUDED.typical_error_pct, bias_pct = EXCLUDED.bias_pct`,
      [m, r.on_day, r.drivers, r.in_range, r.right_pct, r.typical_error_pct, r.bias_pct]);
    }
  }
  return out;
}

/** What a month's total would be under other rules: total driver pay now and
    then, over the drivers on the company plan. Shown before a rule is approved. */
export async function whatIf({ q, netSplit, month, today, rules }) {
  const f = await readFacts({ q, netSplit, month, today });
  const all = f.people.filter((p) => !p.unmeasured.length && p.net.net);
  const sum = (r) => all.reduce((a, p) => { const x = workOut({ rules: r, facts: { ...p, plan: 'company' }, month }); return a + (x.pay ?? 0); }, 0);
  const now = f.rules;
  return { month, drivers: all.length, now: now ? aed(sum(now)) : null, then: aed(sum(rules)) };
}

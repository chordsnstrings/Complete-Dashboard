/* WHAT EACH DRIVER'S CONTRACT SAYS, HIS LEAVE, AND THE RULES IN FORCE.
   ─────────────────────────────────────────────────────────────────────────
   sql/schema_v179.sql; docs/MASTER-PLAN.md Stage 10. One reading for the leave
   balances, End of service, the pay run and the bank file, so a joining date
   cannot be one thing on one page and another on the next. The sums are
   src/pay/service.js; the leave record is Stage 5's own (person_absence).

   WHO IS IN IT: everybody the company pays (Category: company, on any plan),
   and those who left on or after the first month leave is recorded here. The
   day a driver left is the last working day on Category, which is where he is
   marked as gone. It is not typed a second time.

   HIS BASIC WAGE is the one typed from his contract; for a driver on the hotel
   plan it is his basic salary on Pay rules, which is the same thing under the
   name that plan uses.

   A SERVICE THAT WAS PAID FOR IS OVER. A driver who left, was paid his end of
   service and came back was counted again from the day he FIRST joined, so the
   years already paid for were owed and cost a second time (the review of
   2026-12-27: AED 6,679.73 owed again to a driver paid AED 6,535.89 a week
   before). `paid_to` is the last day an approved payment covers in the service
   the joining date on file starts. While he is gone it says his service is
   settled; once he is back that joining date is used up, and the day he came
   back is what is missing. For the same reason the leave he had left, and the
   unpaid days typed for the time before leave was recorded here, count only
   when their day is in the service they are read for.

   HIS FLEET is the one somebody set from a day (driver_fleet, sql/schema_v181.sql)
   on the day asked about. Where nobody did, it is read off the last pay
   estimate, which follows the car he booked in: a driver lent to the other
   fleet for a week moved there on Contracts, Leave and End of service.
   `fleet_from` says which of the two it was.

   Accounts and worker numbers leave here as their last four only. The bank file
   is the one place that opens a sealed one (api/bank_file_routes.js). */
import { planOver, monthStart, ruleVersions } from './facts.js';
import { versionFor } from './rules.js';
import { toFils } from './engine.js';
import { NEEDS } from './service.js';

const D = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const ON = (c) => D(`(${c} AT TIME ZONE 'Asia/Dubai')`);
export const RULE_WORDS = Object.freeze({
  leave_year_days: ['Annual leave a year', 'days'], leave_month_days: ['Leave for each month, in the first year', 'days'], leave_first_months: ['No leave in the first', 'months'], leave_carry_days: ['Leave that may go into the next year', 'days'],
  sick_full_days: ['Sick days with full pay, a year', 'days'], sick_half_days: ['Then with half pay', 'days'], sick_unpaid_days: ['Then without pay', 'days'],
  service_first_days: ['End of service, for each of the first years', 'days of basic wage'], service_first_years: ['The first years are', 'years'], service_after_days: ['End of service, for each year after', 'days of basic wage'],
  service_least_years: ['Nothing is owed under', 'year of service'], service_most_years: ['The most it can come to', 'years of the wage'], year_days: ['A year is', 'days'], month_days: ['A month is', 'days'], pay_within_days: ['Paid after his last day within', 'days'], record_from: ['Leave is recorded in this app from', ''],
});

/** Every rule row, newest first, and the ones in force on `on` as
    { code: value }. A row somebody proposed counts once it is approved. */
export async function workRules(q, on) {
  const rows = (await q(`SELECT id::int AS id, code, value::float AS value, ${D('day')} AS day, ${D('effective_from')} AS since, source, source_url, ${D('read_on')} AS read_on, set_by, ${ON('set_at')} AS set_on, approved_by, ${ON('approved_at')} AS approved_on, refused_by, refused_why
      FROM work_rule ORDER BY effective_from DESC, id DESC`)).map((r) => ({ ...r, state: r.refused_by ? 'turned down' : r.approved_by ? 'agreed' : 'waiting' }));
  const force = {}; const standing = [];
  for (const code of Object.keys(RULE_WORDS)) {
    const r = rows.find((x) => x.code === code && x.state === 'agreed' && x.since <= on) || rows.filter((x) => x.code === code && x.state === 'agreed').at(-1);
    if (r) { force[code] = r.day ?? r.value; standing.push(r); }
  }
  const [c] = await q(`SELECT up_to::int AS up_to, adviser, ${D('confirmed_on')} AS confirmed_on, note, entered_by FROM work_rule_confirm ORDER BY id DESC LIMIT 1`);
  const law = standing.filter((r) => r.code !== 'record_from');
  return { rules: force, rows, standing, confirmed: c ? { ...c, whole: law.every((r) => r.id <= c.up_to) } : null };
}

/** Everybody's contract facts and leave as they stand on `on` (YYYY-MM-DD).
    `also` adds people by id whatever their category says. */
export async function readWork(q, { on, also = [] }) {
  const { rules, rows: ruleRows, standing, confirmed } = await workRules(q, on);
  const [cats, names, facts, terms, absences, versions, settled] = await Promise.all([
    q(`SELECT person_id::text AS person_id, category, subcategory, ${D('effective_from')} AS effective_from, ${D('new_since')} AS new_since, ${D('last_working_day')} AS last_working_day, row_number() OVER (ORDER BY set_at, id)::int AS set_order FROM driver_category_change WHERE effective_from <= $1::date`, [on]),
    q(`SELECT d.id::text AS id, d.full_name AS name, (SELECT min(p.external_id) FROM driver_platform_id p WHERE p.driver_id = d.id AND p.detached_at IS NULL) AS ext_id,
         (SELECT f.fleet_id FROM driver_fleet f WHERE f.person_id = d.id AND f.undone_at IS NULL AND f.from_day <= $1::date ORDER BY f.from_day DESC, f.id DESC LIMIT 1) AS fleet_set,
         (SELECT e.fleet_id FROM pay_estimate_day e WHERE e.person_id = d.id AND e.fleet_id IS NOT NULL ORDER BY e.month DESC, e.day DESC LIMIT 1) AS fleet_seen FROM driver d`, [on]),
    q(`SELECT f.id::int AS id, f.person_id::text AS person_id, f.kind, ${D('f.from_day')} AS day, f.amount::text AS amount, f.last4, f.route_code, f.note, f.entered_by, ${ON('f.entered_at')} AS entered_on, f.approved_by, ${ON('f.approved_at')} AS approved_on, f.refused_by, f.refused_why FROM work_fact f ORDER BY f.id DESC`),
    q(`SELECT DISTINCT ON (person_id) person_id::text AS person_id, amount::text AS amount, ${D('from_month')} AS since FROM pay_person_term WHERE kind = 'basic_salary' AND approved_by IS NOT NULL AND from_month <= $1::date ORDER BY person_id, from_month DESC, id DESC`, [on]),
    q(`SELECT person_id::text AS person_id, kind, ${D('from_day')} AS a, ${D('to_day')} AS b FROM person_absence WHERE undone_at IS NULL ORDER BY from_day`),
    ruleVersions(q),
    q(`SELECT person_id::text AS person_id, ${D('max(last_day)')} AS last FROM service_payment WHERE approved_by IS NOT NULL AND undone_by IS NULL AND last_day <= $1::date GROUP BY 1`, [on]),
  ]);
  const paidTo = new Map(settled.map((r) => [r.person_id, r.last]));
  const group = (rows) => { const m = new Map(); for (const r of rows) m.set(r.person_id, [...(m.get(r.person_id) || []), r]); return m; };
  const catBy = group(cats); const factBy = group(facts); const absBy = group(absences); const termBy = new Map(terms.map((t) => [t.person_id, t]));
  const hotel = versionFor(versions, monthStart(on))?.rules?.hotel?.basic_salary ?? null; const extra = new Set(also.map(String));
  const people = [];
  for (const n of names) {
    const c = catBy.get(n.id); if (!c && !extra.has(n.id)) continue;
    const p = planOver(c, monthStart(on), on);
    /* planOver answers for a month: one who left before it is 'gone'. */
    const left = p.left && p.left <= on ? p.left : null; const last = [...(c || [])].filter((x) => x.category !== 'cancelled').sort((a, b) => (a.effective_from < b.effective_from ? 1 : a.effective_from > b.effective_from ? -1 : b.set_order - a.set_order))[0] || null;
    const paidByUs = last?.category === 'company';
    if (!extra.has(n.id) && (!paidByUs || (left && left < rules.record_from))) continue;
    const all = factBy.get(n.id) || []; const good = all.filter((f) => f.approved_by); const of = (kind, upTo = true) => good.find((f) => f.kind === kind && (!upTo || f.day <= on)) || null;
    const isHotel = last?.subcategory === 'fixed_salary';
    const wage = [...good].filter((f) => f.kind === 'basic_wage' && f.day <= (left || on)).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : b.id - a.id))[0] || null;
    const term = isHotel ? termBy.get(n.id) || (hotel == null ? null : { amount: hotel, since: null }) : null;
    const basic = term ? { fils: toFils(term.amount), from: 'pay_rules', since: term.since } : wage ? { fils: toFils(wage.amount), from: 'contract', since: wage.day, note: wage.note } : null;
    const first = of('joined', false); const paid_to = first && paidTo.has(n.id) && paidTo.get(n.id) >= first.day ? paidTo.get(n.id) : null; const joined = paid_to && !left ? null : first;
    const inIt = (kind) => (joined ? good.find((f) => f.kind === kind && f.day <= on && f.day >= joined.day) || null : null); const opening = inIt('leave_left'); const before = inIt('unpaid_before');
    const person = { person_id: Number(n.id), name: n.name || `driver ${n.id}`, ext_id: n.ext_id, fleet_id: n.fleet_set || n.fleet_seen, fleet_from: n.fleet_set ? 'set' : n.fleet_seen ? 'accounts' : null, category: last?.category || null, subcategory: last?.subcategory || null, hotel: isHotel, left, paid_to,
      joined: joined?.day || null, joined_note: joined?.note || null, basic, opening: opening ? { day: opening.day, days: Number(opening.amount) } : null, before: before ? { day: before.day, days: Number(before.amount) } : null,
      worker_no: of('worker_no', false), bank: of('bank_account', false), absences: (absBy.get(n.id) || []).map((a) => ({ kind: a.kind, a: a.a, b: a.b })), waiting: all.filter((f) => !f.approved_by && !f.refused_by), history: all };
    person.came_back = !!paid_to && !left; person.joined_before = person.came_back ? first.day : null;
    person.missing = [person.joined ? null : 'joined', basic ? null : 'basic_wage', person.joined && person.joined < rules.record_from && !person.opening ? 'leave_left' : null, person.worker_no ? null : 'worker_no', person.bank ? null : 'bank_account'].filter(Boolean);
    people.push(person);
  }
  people.sort((a, b) => a.name.localeCompare(b.name) || a.person_id - b.person_id);
  return { on, rules, rule_rows: ruleRows, standing, confirmed, people };
}
/** "the day he joined and his basic wage", for a sentence. */
export const needWords = (codes, p = null) => { const w = codes.map((c) => (c === 'joined' && p?.came_back ? `the day he came back, after ${p.paid_to}` : NEEDS[c])); return w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`; };

/** What each driver was paid a day, on average, over his last six approved pay
    runs before a month: { person: { a_day, months } }. In fils. The days are
    the ones he was with us: a man who joined on the 16th earned his pay in
    fifteen days, and over thirty his day came to half of what it was. */
export async function averageDay(q, month) {
  const rows = await q(`SELECT p.person_id::text AS person_id, sum(p.pay)::text AS pay, count(*)::int AS months, sum(coalesce(nullif((p.result->'employed'->>'days')::int, 0), (date_trunc('month', r.month) + interval '1 month')::date - r.month))::int AS days
      FROM pay_run_person p JOIN pay_run r ON r.id = p.run_id JOIN driver_ledger_standing s ON s.id = p.salary_entry_id
     WHERE r.month < $1::date AND r.month >= ($1::date - interval '6 months') GROUP BY 1`, [month]);
  return new Map(rows.map((r) => [Number(r.person_id), { a_day: toFils(r.pay) / Number(r.days), months: r.months }]));
}

/* LEAVE EARNED AND END OF SERVICE, FROM A JOINING DATE AND THE DATED RULES.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; COMPANY-SYSTEM-PLAN "Leave and end of service".
   Pure: no clock, no database. The numbers are the rows of work_rule in force
   (sql/schema_v179.sql), never written here, so a change of the law is a dated
   row. EVERY AMOUNT IS IN FILS, as in src/pay/engine.js.

   ONE COUNT OF SERVICE DAYS FOR BOTH. From the first day of the contract to the
   day asked about, both counted, less the days without pay (Article 33: unpaid
   leave is not in the term of service; Article 51: nor are unpaid days of
   absence). A year is 365 of them and a month 30 (Article 67), so nothing here
   asks how long February is.

   END OF SERVICE. 21 days of the basic wage for each of the first five years,
   30 for each year after, parts of a year by the day, nothing before one whole
   year, and never more than two years of the wage. The wage is the last basic
   wage, and a day of it is a thirtieth of the month's. The law caps it at two
   years of the WAGE, which can be more than the basic one; the app holds the
   basic wage only and caps by that. It is met after 25 years, so it has not
   mattered yet, and the page says which one is used.

   LEAVE. Nothing in the first six months; then 2 days for each whole month until
   the first year is over; then 30 for each year, by the day.

   WHAT IS NOT KNOWN IS NAMED, never counted as zero: every function answers
   `missing` with what has to be typed. */
const DAY = 864e5;
export const plusDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const between = (a, b) => (b < a ? 0 : Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY) + 1);
const later = (a, b) => (a > b ? a : b); const earlier = (a, b) => (a < b ? a : b);
const r1 = (n) => Math.round(n * 10) / 10;

/** What each missing thing is called, and whose job it is. */
export const NEEDS = Object.freeze({
  joined: 'the day he joined', basic_wage: 'his basic wage', leave_left: 'the leave he had left before it was recorded here',
  last_day: 'his last working day with the company', worker_no: 'his worker number', bank_account: 'his bank account',
});

/** His leave and absence lines as single days: { kind: Set of days }, so a day
    on two lines counts once. */
export function daysOf(absences, from, to) {
  const out = {};
  for (const a of absences || []) {
    const s = out[a.kind] || (out[a.kind] = new Set());
    for (let d = later(a.a, from); d <= earlier(a.b, to); d = plusDays(d, 1)) s.add(d);
  }
  return out;
}

/** Sick days split as the law pays them, year of service by year of service:
    { full, half, none } as sets of days. */
export function sickSplit({ joined, absences, to, rules }) {
  const out = { full: new Set(), half: new Set(), none: new Set() };
  const days = [...(daysOf(absences, joined, to).sick || [])].sort(); const used = new Map();
  for (const d of days) {
    const year = Math.floor((between(joined, d) - 1) / rules.year_days); const n = (used.get(year) || 0) + 1; used.set(year, n);
    out[n <= rules.sick_full_days ? 'full' : n <= rules.sick_full_days + rules.sick_half_days ? 'half' : 'none'].add(d);
  }
  return out;
}

/** The days without pay from his joining to `to`: unpaid leave, absence, sick
    days past the paid ones, and what was typed for the time before leave was
    recorded here. */
export function unpaidDays({ joined, absences, to, rules, before = null }) {
  const from = before ? later(joined, plusDays(before.day, 1)) : joined;
  const d = daysOf(absences, from, to); const none = sickSplit({ joined, absences, to, rules }).none;
  const set = new Set([...(d.unpaid_leave || []), ...(d.absent || []), ...[...none].filter((x) => x >= from)]);
  return (before && before.day <= to ? before.days : 0) + set.size;
}

/** His term of service on a day, in days that count. */
export const serviceDays = ({ joined, to, unpaid }) => Math.max(0, between(joined, to) - unpaid);

/** Days of annual leave earned in `days` of service. */
export function earnedLeave(days, rules) {
  if (days >= rules.year_days) return (rules.leave_year_days * days) / rules.year_days;
  if (days <= rules.leave_first_months * rules.month_days) return 0;
  return Math.floor(days / rules.month_days) * rules.leave_month_days;
}

/** His leave on a day: { missing } or { earned, taken, left, booked, … }. The
    count starts at his joining, or at the day he was said to have so many left.
    He joined before leave was recorded here and nobody said: his balance is not
    known, because what he took before is on no record. */
export function leaveOn({ joined, absences = [], on, opening = null, before = null, rules }) {
  if (!joined) return { missing: ['joined'] };
  if (joined > on) return { missing: [], not_started: true, earned: 0, taken: 0, left: 0, booked: 0, unpaid: 0, sick: 0, from: joined, opening: 0, days: 0 };
  if (joined < rules.record_from && !opening) return { missing: ['leave_left'], since: joined };
  const start = opening ? opening.day : null;
  const at = (day) => serviceDays({ joined, to: day, unpaid: unpaidDays({ joined, absences, to: day, rules, before }) });
  const days = at(on); const earned = earnedLeave(days, rules) - (start ? earnedLeave(at(start), rules) : 0);
  const from = start ? plusDays(start, 1) : joined; const now = daysOf(absences, from, on);
  const taken = (now.annual_leave || new Set()).size; const booked = (daysOf(absences, plusDays(on, 1), plusDays(on, 400)).annual_leave || new Set()).size;
  const left = (opening ? opening.days : 0) + earned - taken;
  return { missing: [], from, opening: opening ? opening.days : 0, days, earned: r1(earned), taken, left: r1(left), exact_left: left, booked, sick: (now.sick || new Set()).size,
    unpaid: unpaidDays({ joined, absences, to: on, rules, before }),
    first_on: days <= rules.leave_first_months * rules.month_days ? plusDays(on, rules.leave_first_months * rules.month_days + 1 - days) : null,
    over_carry: left > rules.leave_year_days + rules.leave_carry_days };
}

/** End of service if he left on `on`: { missing } or { days, amount, … }, in
    fils. `basic` is the last basic wage of a month. */
export function serviceOn({ joined, absences = [], on, before = null, basic, rules }) {
  const missing = [...(joined ? [] : ['joined']), ...(basic == null ? ['basic_wage'] : [])];
  if (missing.length) return { missing };
  if (joined > on) return { missing: [], days: 0, unpaid: 0, first: 0, after: 0, amount: 0, whole: 0, capped: false, under: true, year_on: plusDays(joined, rules.year_days - 1), basic };
  const unpaid = unpaidDays({ joined, absences, to: on, rules, before }); const days = serviceDays({ joined, to: on, unpaid });
  const least = rules.service_least_years * rules.year_days; const upTo = rules.service_first_years * rules.year_days;
  const first = Math.min(days, upTo); const after = Math.max(0, days - upTo);
  const whole = Math.round((basic * (rules.service_first_days * first + rules.service_after_days * after)) / (rules.year_days * rules.month_days));
  const cap = Math.round(basic * 12 * rules.service_most_years); const under = days < least;
  return { missing: [], days, unpaid, first, after, whole, cap, capped: !under && whole > cap, under, year_on: under ? plusDays(on, least - days) : null, amount: under ? 0 : Math.min(whole, cap), basic, wage_days: Math.round(((rules.service_first_days * first + rules.service_after_days * after) / rules.year_days) * 100) / 100 };
}

/** Leave he did not use, paid when he leaves on the BASIC wage (Article 29). */
export const leavePaid = (leftDays, basic, rules) => (leftDays > 0 ? Math.round((leftDays * basic) / rules.month_days) : 0);

/** One month's cost of end of service from its lines: closing + settled −
    opening − found, a driver at a time. */
export function monthOfService(lines) {
  const sum = (k) => lines.reduce((a, l) => a + l[k], 0);
  const t = { opening: sum('opening'), found: sum('found'), settled: sum('settled'), closing: sum('closing') };
  return { ...t, cost: t.closing + t.settled - t.opening - t.found };
}

/** His leave inside one month, as pay counts it. `paid` is annual leave and
    sick days with pay (a half day for one at half pay); `unpaid` the rest.
    WHICH SICK DAYS ARE PAID IS COUNTED FROM HIS JOINING, a year at a time. For
    a man whose joining date nobody typed the count used to start again on the
    first of each month, so sixty sick days, 2 November to 31 December, were paid
    as 45 and not as 30 (found 2026-12-27). While his sick days on record are no more than
    the days at full pay it makes no difference where his year starts; past
    that, `unsure` says it cannot be known. */
export function leaveInMonth({ joined, absences, from, to, rules }) {
  const d = daysOf(absences, from, to); const start = joined || (absences || []).reduce((a, x) => (x.kind === 'sick' && x.a < a ? x.a : a), from);
  const all = joined ? 0 : (daysOf(absences, start, to).sick || new Set()).size; const unsure = all > rules.sick_full_days && (d.sick || new Set()).size > 0;
  const s = sickSplit({ joined: start, absences, to, rules }); const inside = (x) => [...x].filter((y) => y >= from && y <= to).length;
  const annual = (d.annual_leave || new Set()).size; const sick = { full: inside(s.full), half: inside(s.half), none: inside(s.none) };
  const off = new Set([...(d.unpaid_leave || []), ...(d.absent || [])]).size;
  return { annual, sick, off, paid: annual + sick.full + sick.half / 2, unpaid: off + sick.none + sick.half / 2, of: between(from, to), unsure };
}

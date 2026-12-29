/* LEAVE: THE ONE PLACE A DAY AWAY IS WRITTEN, AND WHAT IS SAID BEFORE IT IS.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md) finding P11 and P12, 2026-12-28. Leave had one door:
   HR typed leave that somebody had agreed somewhere else. Now it can be asked
   for, by the office or by the driver on his own page, and answered by a second
   person. Both doors end here, in recordAbsence(), so a day away is checked the
   same way and stored in the same row whichever way it came.

   PAY READS ONLY WHAT IS IN person_absence (src/pay/facts.js, src/pay/work.js).
   A request is a row of leave_request and writes nothing there until it is
   approved, so days that are only asked for cannot change a salary or a balance.

   WHAT IS SAID, never refused, because the people answering may know better:
   more days than are left, more drivers away on one day than the set number,
   trips already driven on those days, a month already paid. What IS refused: a
   second line over the same days.

   The subject is a driver OR somebody of the office. The two are kept in two
   tables (person_absence, staff_absence), so no count of drivers away can hold
   an office person. */
import { no, clash, audit } from './pay_form.js';
import { monthOf, monthName } from './period_lock.js';
import { readWork, workRules, needWords } from '../src/pay/work.js';
import { leaveOn, plusDays, between } from '../src/pay/service.js';
import { dubaiIso } from '../src/util.js';
import { COMPLETED_SQL } from './income_sql.js';

export const LEAVE_KINDS = Object.freeze([['annual_leave', 'Annual leave'], ['sick', 'Sick'], ['unpaid_leave', 'Unpaid leave'], ['absent', 'Absent without leave'], ['other', 'Other']]);
export const LEAVE = Object.freeze(Object.fromEntries(LEAVE_KINDS));
/* What can be asked for. A sick day and an absence are recorded at once. */
export const ASKED_KINDS = Object.freeze(['annual_leave', 'unpaid_leave', 'other']);
/* Until somebody sets one: a starting value nobody has confirmed. */
export const START_LIMIT = 5;

const D = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
/* needWords was written for a page that says "he". */
const they = (s) => s.replace(/\bhis\b/g, 'their').replace(/\bhe\b/g, 'they');
const r1 = (n) => Math.round(n * 10) / 10;

/** How many drivers may be away on one day before the page says so. */
export async function awayLimit(q) {
  const [r] = await q(`SELECT most::int AS most, why, set_by, to_char(set_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS set_on FROM leave_away_limit ORDER BY id DESC LIMIT 1`);
  return r || { most: START_LIMIT, why: null, set_by: null, set_on: null };
}

/** Annual leave as it stands on a day, for a driver or for an office person:
    { left, booked, on } or { missing: 'the day they joined' }. The sum is
    src/pay/service.js leaveOn, the one the Leave page prints. */
export async function leaveLeft(q, { person = null, staff = null, on }) {
  const { rules, one } = staff == null
    ? await readWork(q, { on, also: [person] }).then((w) => ({ rules: w.rules, one: w.people.find((p) => p.person_id === Number(person)) }))
    : { rules: (await workRules(q, on)).rules, one: await staffWork(q, staff) };
  if (!one) return { missing: 'their contract' };
  const l = leaveOn({ joined: one.joined, absences: one.absences, on, opening: one.opening, before: one.before || null, rules });
  return l.missing.length ? { missing: they(needWords(l.missing, one)) } : { left: r1(l.exact_left ?? l.left), booked: l.booked, on };
}
export async function staffWork(q, staff) {
  const [s] = await q(`SELECT ${D('joined_on')} AS joined, leave_left::float AS days, ${D('leave_left_on')} AS day FROM office_staff_line WHERE staff_id = $1 ORDER BY id DESC LIMIT 1`, [staff]);
  if (!s) return null;
  const absences = await q(`SELECT kind, ${D('from_day')} AS a, ${D('to_day')} AS b FROM staff_absence WHERE staff_id = $1 AND undone_at IS NULL ORDER BY from_day`, [staff]);
  return { joined: s.joined, absences, opening: s.day ? { day: s.day, days: s.days } : null };
}

/** What a person should know before leave is asked for or agreed. Each is
    { ok, text }; none of them stops anything. */
export async function leaveChecks(q, { person = null, staff = null, kind, from, to }) {
  const checks = []; const today = dubaiIso(); const n = between(from, to);
  if (kind === 'annual_leave') {
    const eve = plusDays(from, -1); const on = eve > today ? eve : today;
    const l = await leaveLeft(q, { person, staff, on });
    if (l.missing) checks.push({ ok: false, text: `The days left cannot be counted: ${l.missing} is not on file.`, about: 'left' });
    else {
      const left = r1(l.left - l.booked);
      checks.push({ ok: n <= left, text: `${days(n)} asked for, and ${left < 0 ? `the days taken are ${r1(-left)} more than were earned` : `${days(left)} left`} on ${on}${l.booked ? ', with what is booked taken off' : ''}.${n > left ? ' That is more than is left.' : ''}`, about: 'left' });
    }
  }
  if (person != null) {
    const { most } = await awayLimit(q);
    /* The day of the span on which most OTHER drivers are away already. */
    const [w] = await q(`SELECT ${D('g::date')} AS day, count(DISTINCT a.person_id)::int AS n FROM generate_series($1::date, $2::date, interval '1 day') g JOIN person_absence a ON a.undone_at IS NULL AND a.from_day <= g::date AND a.to_day >= g::date AND a.person_id <> $3
        GROUP BY g ORDER BY 2 DESC, 1 LIMIT 1`, [from, to, person]);
    const others = w?.n || 0;
    checks.push(others + 1 > most ? { ok: false, text: `On ${w?.day || from} this makes ${others + 1} drivers away. The set number is ${most}.`, about: 'many' }
      : { ok: true, text: others ? `At most ${others + 1} drivers are away on one of these days. The set number is ${most}.` : 'No other driver is away on these days.', about: 'many' });
  }
  return checks;
}

/** The days themselves: a real span, and nobody away twice on one day. */
export async function freeDays(tq, { person = null, staff = null, name, from, to }) {
  const [table, col, who] = staff == null ? ['person_absence', 'person_id', person] : ['staff_absence', 'staff_id', staff];
  await tq(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`absence:${staff == null ? '' : 'staff:'}${who}`]);
  const [o] = await tq(`SELECT kind, ${D('from_day')} AS f, ${D('to_day')} AS t FROM ${table} WHERE ${col} = $1 AND undone_at IS NULL AND from_day <= $3::date AND to_day >= $2::date LIMIT 1`, [who, from, to]);
  if (o) clash(`${name} already has ${LEAVE[o.kind].toLowerCase()} from ${o.f} to ${o.t}. Undo that line first, or choose other days.`);
}
export function spanProblem({ kind, from, to, note, today }) {
  if (to < from) no('The last day is before the first.'); if (Date.parse(to) - Date.parse(from) > 366 * 864e5) no('That is more than a year. Check the days.');
  if (kind === 'other' && !note) no('Say what kind of absence it is.');
  if (kind === 'absent' && to > today) no('An absence without leave is recorded once it has happened. For days to come, choose a kind of leave.');
}

/** One line of leave or absence, written. Answers { id, days, checks }. */
export async function recordAbsence(tq, { person = null, staff = null, name, kind, from, to, note, by, ip }) {
  await freeDays(tq, { person, staff, name, from, to });
  const n = between(from, to);
  if (staff != null) {
    const [row] = await tq(`INSERT INTO staff_absence (staff_id, kind, from_day, to_day, note, entered_by) VALUES ($1, $2, $3::date, $4::date, $5, $6) RETURNING id`, [staff, kind, from, to, note, by]);
    await audit(tq, { by, ip, action: 'absence', why: note || LEAVE[kind], payload: { staff, kind, from, to } });
    return { id: Number(row.id), days: n, checks: [] };
  }
  /* A day he drove is a day he was not away: said, and never refused, because
     the leave can begin after a morning's work. */
  const [t] = await tq(`SELECT count(DISTINCT (t.requested_at AT TIME ZONE 'Asia/Dubai')::date)::int AS n FROM trip t JOIN driver_platform_id x ON x.platform = t.platform AND x.external_id = t.driver_ext_id AND x.detached_at IS NULL
        WHERE x.driver_id = $1 AND ${COMPLETED_SQL('t.status')} AND t.platform <> 'fms' AND t.requested_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Dubai') AND t.requested_at < (($3::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`, [person, from, to]);
  const [row] = await tq(`INSERT INTO person_absence (person_id, kind, from_day, to_day, note, entered_by) VALUES ($1, $2, $3::date, $4::date, $5, $6) RETURNING id`, [person, kind, from, to, note, by]);
  await audit(tq, { by, ip, action: 'absence', person, why: note || LEAVE[kind], payload: { kind, from, to } });
  /* Leave typed after the month was paid changes nothing in it, and nothing
     said so: the days were lost to his pay at the month's end. */
  const done = kind === 'other' ? [] : await tq(`SELECT DISTINCT to_char(r.month, 'YYYY-MM-DD') AS m FROM pay_run_person x JOIN pay_run r ON r.id = x.run_id JOIN driver_ledger_standing s ON s.id = x.salary_entry_id WHERE x.person_id = $1 AND r.month BETWEEN $2::date AND $3::date ORDER BY 1`, [person, monthOf(from), to]);
  return { id: Number(row.id), days: n, checks: [{ ok: !t.n, text: t.n ? `Trips were completed on ${t.n} of these days. Check them.` : 'No trip was completed on these days.' },
    ...done.map((r) => ({ ok: false, text: `The pay for ${monthName(r.m)} is approved already, so these days change nothing in it. To count them, undo the line on Pay run and work it out again.` }))] };
}
/** Take a line back. It stays, with the reason. */
export async function undoAbsence(tq, { row, staff = false, person = null, by, ip, why }) {
  await tq(`UPDATE ${staff ? 'staff_absence' : 'person_absence'} SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1 AND undone_at IS NULL`, [row, by, why]);
  await audit(tq, { by, ip, action: 'absence', person, why, payload: { undone: Number(row), ...(staff ? { staff: true } : {}) } });
}

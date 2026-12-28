/* What the shift plan and written texts put on the To do page (the contract: one
   plain sentence, a count, who it is for, where it opens; no name, no phone).
   Cheap on purpose: the plan's own rows, never the whole day reading. */
import { dubaiIso } from '../src/util.js';
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export async function todoItems(q, { today = dubaiIso(), fleet = null } = {}) {
  const next = plus(today, 1);
  const [[plan], [texts]] = await Promise.all([
    q(`SELECT count(*) FILTER (WHERE p.day = $2::date)::int AS next, count(*) FILTER (WHERE p.day < $1::date)::int AS before,
          count(DISTINCT p.id) FILTER (WHERE p.day >= $1::date AND (a.id IS NOT NULL OR v.id IS NOT NULL OR o.id IS NOT NULL))::int AS broken, to_char(min(p.day) FILTER (WHERE p.day >= $1::date AND (a.id IS NOT NULL OR v.id IS NOT NULL OR o.id IS NOT NULL)), 'YYYY-MM-DD') AS broken_day
        FROM shift_plan p LEFT JOIN person_absence a ON a.person_id = p.person_id AND a.undone_at IS NULL AND p.day BETWEEN a.from_day AND a.to_day
        LEFT JOIN garage_visit v ON v.plate = p.plate AND v.voided_at IS NULL AND v.back_at IS NULL AND v.state <> 'written_off' AND (v.expected_back IS NULL OR v.expected_back >= p.day)
        LEFT JOIN car_out_of_service o ON o.plate = p.plate AND o.from_day <= p.day AND (o.to_day IS NULL OR (o.to_day >= p.day AND o.from_day < p.day))
       WHERE p.undone_at IS NULL AND p.day BETWEEN $1::date - 7 AND $2::date + 6 AND ($3::text IS NULL OR p.fleet_id = $3)`, [today, next, fleet]),
    q(`SELECT count(*)::int AS n, to_char(min(written_at AT TIME ZONE 'Asia/Dubai'), 'YYYY-MM-DD') AS oldest FROM person_text WHERE needs_second AND approved_at IS NULL AND undone_at IS NULL AND ($1::text IS NULL OR fleet_id = $1)`, [fleet])]);
  const s = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  return [
    /* Only once the plan is in use: a company that has never planned a day is
       not late with tomorrow. */
    !plan.next && plan.before && { key: 'shift-tomorrow', kind: 'today', count: 1, text: 'Nobody is planned for tomorrow yet.', owners: ['OPS'], href: ['shift-plan', next], due: today, oldest: null },
    plan.broken && { key: 'shift-broken', kind: 'waiting', count: plan.broken, text: `${s(plan.broken, 'driver is', 'drivers are')} planned who cannot come, or on a car that cannot go out.`, owners: ['OPS', 'TEC'], href: ['shift-plan', plan.broken_day], due: plan.broken_day, oldest: null },
    texts.n && { key: 'text-second', kind: 'waiting', count: texts.n, text: `${s(texts.n, 'text to many drivers waits', 'texts to many drivers wait')} for a second person.`, owners: ['OPS', 'HRO', 'MGT'], href: ['send-text'], due: null, oldest: texts.oldest },
  ].filter(Boolean);
}

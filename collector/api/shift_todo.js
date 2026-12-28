/* What the shift plan and written texts put on the To do page (the contract: one
   plain sentence, a count, who it is for, where it opens; no name, no phone).
   Cheap on purpose: the plan's own rows, never the whole day reading.

   WHO CANNOT COME AND WHICH CAR CANNOT GO OUT is what the plan's own page
   refuses (api/shift_plan.js driverSays and carsOf): away, or left us by that
   day; in the garage, off the road, sold or given back by that day, or with a
   paper that is over on that day. This line knew the first of each only, so a
   plan with a driver who had left on Tuesday was in order here and red on its
   page (review, 2026-12-28). */
import { papersDue } from './papers.js';
import { leftBy } from '../src/car_left.js';
import { dubaiIso } from '../src/util.js';
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export async function todoItems(q, { today = dubaiIso(), fleet = null } = {}) {
  const next = plus(today, 1);
  const [[plan], rows, [texts]] = await Promise.all([
    q(`SELECT count(*) FILTER (WHERE p.day = $2::date)::int AS next, count(*) FILTER (WHERE p.day < $1::date)::int AS before
        FROM shift_plan p WHERE p.undone_at IS NULL AND p.day BETWEEN $1::date - 7 AND $2::date AND ($3::text IS NULL OR p.fleet_id = $3)`, [today, next, fleet]),
    q(`SELECT p.id::int AS id, to_char(p.day, 'YYYY-MM-DD') AS day, p.plate,
          EXISTS (SELECT 1 FROM person_absence a WHERE a.person_id = p.person_id AND a.undone_at IS NULL AND p.day BETWEEN a.from_day AND a.to_day)
          OR coalesce((SELECT c.category = 'cancelled' AND (c.last_working_day IS NULL OR c.last_working_day < p.day) FROM driver_category_change c WHERE c.person_id = p.person_id AND c.effective_from <= p.day ORDER BY c.effective_from DESC, c.set_at DESC, c.id DESC LIMIT 1), false)
          OR EXISTS (SELECT 1 FROM garage_visit v WHERE v.plate = p.plate AND v.voided_at IS NULL AND v.back_at IS NULL AND v.state <> 'written_off' AND (v.expected_back IS NULL OR v.expected_back >= p.day))
          OR EXISTS (SELECT 1 FROM car_out_of_service o WHERE o.plate = p.plate AND o.from_day <= p.day AND (o.to_day IS NULL OR (o.to_day >= p.day AND o.from_day < p.day)))
          OR ${leftBy('p.plate', 'p.day')} AS broken
        FROM shift_plan p WHERE p.undone_at IS NULL AND p.day BETWEEN $1::date AND $2::date + 6 AND ($3::text IS NULL OR p.fleet_id = $3)`, [today, next, fleet]),
    q(`SELECT count(*)::int AS n, to_char(min(written_at AT TIME ZONE 'Asia/Dubai'), 'YYYY-MM-DD') AS oldest FROM person_text WHERE needs_second AND approved_at IS NULL AND undone_at IS NULL AND ($1::text IS NULL OR fleet_id = $1)`, [fleet])]);
  /* Read once, for today, and held against the day of each row. */
  const papers = rows.some((r) => !r.broken) ? new Map((await papersDue(q, { fleet, today })).cars.flatMap((c) => c.plates.map((x) => [x, Object.values(c.papers)]))) : new Map();
  const over = (r) => (papers.get(r.plate) || []).some((x) => (x.to ? x.to < r.day : x.state === 'expired') && !(x.exception && x.exception.until >= r.day));
  const bad = rows.filter((r) => r.broken || over(r)); const first = bad.map((r) => r.day).sort()[0] || null;
  const s = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  return [
    /* Only once the plan is in use: a company that has never planned a day is
       not late with tomorrow. */
    !plan.next && plan.before && { key: 'shift-tomorrow', kind: 'today', count: 1, text: 'Nobody is planned for tomorrow yet.', owners: ['OPS'], href: ['shift-plan', next], due: today, oldest: null },
    bad.length && { key: 'shift-broken', kind: 'waiting', count: bad.length, text: `${s(bad.length, 'driver is', 'drivers are')} planned who cannot come, or on a car that cannot go out.`, owners: ['OPS', 'TEC'], href: ['shift-plan', first], due: first, oldest: null },
    texts.n && { key: 'text-second', kind: 'waiting', count: texts.n, text: `${s(texts.n, 'text to many drivers waits', 'texts to many drivers wait')} for a second person.`, owners: ['OPS', 'HRO', 'MGT'], href: ['send-text'], due: null, oldest: texts.oldest },
  ].filter(Boolean);
}

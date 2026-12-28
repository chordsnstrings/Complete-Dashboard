/* WHO IS AWAY, AND NOTHING ABOUT WHY.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. Leave is an HR record, and a sick day is a
   medical one, so Operations and the Dispatcher are refused the Leave page. They
   planned cars for men who were on leave, because nothing they could open said
   so. This is the one reading for them: a person, from when to when, and whether
   it is agreed. The kind never leaves this function.

   Drivers only. Somebody of the office who is away is on Office staff, and no
   plan of cars has a place for them.

   `asked: true` adds the days a driver asked for and nobody has answered
   (leave_request, schema_v182), marked agreed: false. A plan that leaves them
   out keeps a car for somebody who may not come; a count of who IS away must
   leave them out, so that is what is answered when nothing is said. */
const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
export async function awayBetween(q, { from, to = from, asked = false } = {}) {
  return q(`SELECT x.person_id::int AS person_id, d.full_name AS name, ${ymd('x.from_day')} AS from, ${ymd('x.to_day')} AS to, x.agreed
      FROM (SELECT person_id, from_day, to_day, true AS agreed, id FROM person_absence WHERE undone_at IS NULL AND from_day <= $2::date AND to_day >= $1::date
            ${asked ? 'UNION ALL SELECT person_id, from_day, to_day, false, id FROM leave_request WHERE person_id IS NOT NULL AND answer IS NULL AND taken_at IS NULL AND from_day <= $2::date AND to_day >= $1::date' : ''}) x
      JOIN driver d ON d.id = x.person_id
     ORDER BY x.from_day, x.agreed DESC, x.id`, [from, to]);
}

/* WHO IS AWAY, AND NOTHING ABOUT WHY.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. Leave is an HR record, and a sick day is a
   medical one, so Operations and the Dispatcher are refused the Leave page. They
   planned cars for men who were on leave, because nothing they could open said
   so. This is the one reading for them: a person, from when to when, and whether
   it is agreed. The kind never leaves this function. */
const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
export async function awayBetween(q, { from, to = from } = {}) {
  return q(`SELECT a.person_id::int AS person_id, d.full_name AS name, ${ymd('a.from_day')} AS from, ${ymd('a.to_day')} AS to, true AS agreed
      FROM person_absence a JOIN driver d ON d.id = a.person_id
     WHERE a.undone_at IS NULL AND a.from_day <= $2::date AND a.to_day >= $1::date
     ORDER BY a.from_day, a.id`, [from, to]);
}

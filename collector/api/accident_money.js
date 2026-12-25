/* WHOSE COST AN ACCIDENT'S REPAIR IS, AND THE SAME MONEY TWICE.
   ─────────────────────────────────────────────────────────────────────────
   Read by api/accident_routes.js and api/garage_routes.js, because both can
   make one repair count twice.

   WHOSE COST. The Income Statement's own rule (garageSql in
   api/cost_statement.js), line by line: the company pays unless the visit says
   somebody else pays the garage, and THE EXCESS on an insured repair is the
   company's all the same. The accident page took a visit whole. An insurer
   that paid AED 9,000 of a repair with an excess of AED 1,000 left the page
   saying the whole AED 10,000 was "not a cost of ours" while the Income
   Statement held the AED 1,000, and a driver asked to pay the excess was "not
   compared, the repair has no cost yet" (the review of 2026-12-25). The two
   are held together by test/accidents.test.mjs section 11.

   TWICE. A repair the insurer (or the driver) paid the garage for is out of
   the company's cost already. Money from the same one that comes to the
   company as well can only be for what the company itself paid. That was asked
   when money arrived and when Who pays was changed on a joined visit, and in
   three places it was not: a visit the insurer pays joined to the accident
   AFTER the money, one opened from the accident, and a driver who paid the
   garage and was then charged on his account. Each lowered the company's cost
   twice. So it is one question, asked after every write that can make it so. */
import { UNDONE } from './cost_statement.js';

/** True when a garage line is the company's cost. `v` the visit, `l` the line. */
export const companyLine = (v = 'v', l = 'l') => `(coalesce(${v}.who_pays, 'company') = 'company' OR (${l}.work_type = 'excess' AND ${v}.who_pays IS DISTINCT FROM 'driver'))`;

/** Whether one accident now holds the same money twice: { who, visit, came,
    ours } or null. `extra` is money about to be written: { insurer: 900 }. */
export async function countedTwice(q, accidentId, extra = {}) {
  const direct = await q(`SELECT id::int AS id, who_pays FROM garage_visit WHERE accident_id = $1 AND voided_at IS NULL AND who_pays IN ('insurer', 'driver') ORDER BY in_at, id`, [accidentId]);
  if (!direct.length) return null;
  const came = await q(`SELECT m.kind, sum(-e.gross)::float AS came FROM accident_money m JOIN cost_entry e ON e.id = m.cost_entry_id
      WHERE m.accident_id = $1 AND e.refused_by IS NULL AND NOT ${UNDONE('e')} GROUP BY 1`, [accidentId]);
  const [o] = await q(`SELECT coalesce(sum(l.parts + l.labour + l.vat), 0)::float AS ours FROM garage_line l JOIN garage_visit v ON v.id = l.visit_id
      WHERE v.accident_id = $1 AND v.voided_at IS NULL AND l.voided_at IS NULL AND ${companyLine()}`, [accidentId]);
  for (const who of ['insurer', 'driver']) {
    const v = direct.find((x) => x.who_pays === who);
    const sum = Number(came.find((x) => x.kind === who)?.came || 0) + Number(extra[who] || 0);
    if (v && sum > 0 && sum > o.ours + 0.004) return { who, visit: v.id, came: Math.round(sum * 100) / 100, ours: o.ours };
  }
  return null;
}

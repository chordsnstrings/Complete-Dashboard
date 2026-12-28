/* WHO THERE IS, for a form that must name a driver; and people as records of
   their own, before any platform knows them.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. The defect that opened this file: every
   form in the product picked its driver from GET /api/ledger/people, which is
   about driver CASH. Tried as each role on a practice copy, the Leave form was
   empty for the HR officer, the Handover form for Operations and the Technician,
   and "It was another driver" for Operations and Safety. Each of them may SAVE
   that form and none of them could, because a list of names asked for the right
   to see money. The accounts page keeps its own list (it carries the cash rule);
   a form that needs a name reads this one, which carries a name and a number. */
import { personMap } from './person_map.js';

const one = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Everybody with a name, for choosing one: { person_id, name }. With a fleet,
    those who have an account collected from it or drove for it this year. */
export async function peopleNames(q, { fleet = null } = {}) {
  const map = await personMap(q);
  if (!map.ok) return null;
  let keep = null;
  if (fleet) {
    keep = new Set((await q(
      `SELECT DISTINCT m.driver_id::int AS id FROM driver_platform_id m
        WHERE m.detached_at IS NULL AND (
          EXISTS (SELECT 1 FROM driver_platform_state s WHERE s.platform = m.platform AND s.driver_ext_id = m.external_id AND s.fleet_id = $1)
          OR EXISTS (SELECT 1 FROM driver_compliance c WHERE c.platform = m.platform AND c.driver_ext_id = m.external_id AND c.fleet_id = $1))`, [fleet])).map((r) => r.id));
  }
  return [...map.person.values()].filter((p) => p.name && (!keep || keep.has(p.person_id)))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    .map((p) => ({ person_id: p.person_id, name: p.name }));
}

export function peopleRoutes(app, { q, wrap }) {
  app.get('/api/people/names', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const people = await peopleNames(q, { fleet: one(req.query.fleet) });
    /* A list that could not be read is not a company with nobody in it. */
    if (!people) return res.status(503).json({ people: [], error: 'The list of drivers could not be read just now. Try again in a minute.' });
    return res.json({ people });
  }));
}

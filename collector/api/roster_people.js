/* ONE LINE PER PERSON ON THE ROSTER, THE SAME PERSON THE DRIVERS PAGE LISTS.
   ═════════════════════════════════════════════════════════════════════════
   /api/roster grouped by person_key: the folded NAME plus the hand-checked
   register. The Drivers page groups by the person spine (driver +
   driver_platform_id, api/person_map.js), which also holds every pair somebody
   confirmed on the Same person page. So a driver filed under a short name on
   one platform and under his full legal name on another was one person there
   and two here.

   MEASURED on production, 2026-12-25, the 30 days to that date:

     /api/roster                        341 lines
     /api/drivers/directory             323 people
       the 341 lines are                305 of those 323 people
       lines that are a second record    36
       people on no platform's roster    18  (drove before; platforms dropped them)

   and it was not only the headcount. 11 people were "idle" on one line and
   working on another, 8 "never driven" on one line and working on another: an
   operator reading "78 recruited, never driven" was reading 17 people whose
   other record drives. The audit proposed printing "341 roster records − 18
   merged = 323 people"; that arithmetic happens to land on 323 and is not what
   happened (36 out, 18 in), so the page folds the lines and says the real one.

   Folded over the 305, every per-person figure of the two pages is equal:
   bookings, completed, km, fares and what the platform settled (0 of 305
   differ). The fold is done here, over the rows the SQL already grouped,
   because the money and the work are keyed on person_key in five CTEs and the
   spine is a table of 800 accounts held in memory: a person's lines are ADDED,
   exactly as api/driver_routes.js adds a person's accounts. */

import { personOf as registerKey } from './identity_map.js';

/* Three-valued, because a platform that said nothing about somebody is not a
   platform that refused them: null only when nobody made a claim. */
const or3 = (a, b) => (a === true || b === true ? true : a == null && b == null ? null : false);
const and3 = (a, b) => (a === false || b === false ? false : a == null && b == null ? null : true);
const add = (a, b) => (a == null && b == null ? null : (Number(a) || 0) + (Number(b) || 0));
const later = (a, b) => (a == null ? b : b == null ? a : (new Date(b) > new Date(a) ? b : a));
const earlier = (a, b) => (a == null ? b : b == null ? a : (new Date(b) < new Date(a) ? b : a));
const union = (a, b) => [...new Set([...(a || []), ...(b || [])])].sort();

/* `personOf(id)` answers the spine's person for an account id, or null while
   the spine has not placed it; such a line keeps its own key. */
export function foldRosterPeople(rows, personOf) {
  const by = new Map();
  for (const r of rows) {
    const ids = r.driver_ext_ids || [];
    let pid = null;
    for (const id of ids) { pid = personOf(id); if (pid != null) break; }
    const k = pid != null ? `person:${pid}` : `key:${r.person}`;
    const cur = by.get(k);
    if (!cur) {
      by.set(k, { ...r, person_id: pid ?? null, records: 1 });
      continue;
    }
    cur.records += 1;
    /* The line with the work gives the link and the key; the longest name wins,
       the Drivers page's own rule, so the two pages print one name. */
    if ((r.trips || 0) > (cur.trips || 0) || ((r.trips || 0) === (cur.trips || 0) && (r.lifetime_trips || 0) > (cur.lifetime_trips || 0))) {
      cur.person = r.person;
      cur.driver_ext_id = r.driver_ext_id || cur.driver_ext_id;
    } else cur.driver_ext_id = cur.driver_ext_id || r.driver_ext_id;
    if ((r.name || '').length > (cur.name || '').length) cur.name = r.name;
    cur.driver_ext_ids = union(cur.driver_ext_ids, r.driver_ext_ids);
    cur.fleets_worked = cur.fleets_worked || r.fleets_worked ? union(cur.fleets_worked, r.fleets_worked) : null;
    for (const f of ['credential_fleets', 'platforms', 'states', 'plates', 'payout_day_list', 'statement_period_list']) cur[f] = union(cur[f], r[f]);
    cur.accounts = (cur.accounts || 0) + (r.accounts || 0);
    cur.can_earn_anywhere = or3(cur.can_earn_anywhere, r.can_earn_anywhere);
    cur.cannot_earn_anywhere = and3(cur.cannot_earn_anywhere, r.cannot_earn_anywhere);
    cur.stopped_everywhere = and3(cur.stopped_everywhere, r.stopped_everywhere);
    if (r.score != null && (cur.score == null || Number(r.score) > Number(cur.score))) cur.score = r.score;
    cur.reason = cur.reason || r.reason;
    cur.trips = (cur.trips || 0) + (r.trips || 0);
    cur.completed = (cur.completed || 0) + (r.completed || 0);
    for (const f of ['revenue', 'statement_fares', 'payout', 'km', 'lifetime_trips']) cur[f] = add(cur[f], r[f]);
    cur.observed_at = later(cur.observed_at, r.observed_at);
    cur.last_trip = later(cur.last_trip, r.last_trip);
    cur.last_ever = later(cur.last_ever, r.last_ever);
    cur.first_trip = earlier(cur.first_trip, r.first_trip);
  }
  return [...by.values()].sort((a, b) => (b.trips || 0) - (a.trips || 0) || String(a.name || '').localeCompare(String(b.name || '')));
}

/* HOW THIS LIST AND THE DRIVERS PAGE MEET.
   The Drivers page lists everybody anybody ever named: the platforms' own
   lists, the compliance record and every person who has ever driven. This page
   lists who a platform names today, so people who drove once and whose
   accounts are closed are on that page and not on this one (18 on 2026-12-25).
   `known` is that page's other two sources, read with no window; the answer is
   how many people in them are not on the lines above. */
export function peopleOffTheRoster(lines, known, personOf) {
  const onIds = new Set(), onPeople = new Set(), onNames = new Set();
  for (const r of lines) {
    if (r.person_id != null) onPeople.add(r.person_id);
    for (const id of r.driver_ext_ids || []) onIds.add(id);
    onNames.add(r.person);
  }
  const off = new Set();
  for (const k of known) {
    const pid = personOf(k.driver_ext_id);
    if (pid != null) { if (!onPeople.has(pid)) off.add(`person:${pid}`); continue; }
    /* The register's key, else the folded name: what person_key stores, so a
       person the spine has not placed yet still meets his own line. */
    const name = registerKey(k.driver_ext_id, k.driver_name);
    if (onIds.has(k.driver_ext_id) || onNames.has(name)) continue;
    off.add(`name:${name}`);
  }
  return off.size;
}

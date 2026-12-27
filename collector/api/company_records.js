import { normaliseName, wordsOf } from '../src/fleet_names.js';

/* THE COMPANY'S OWN ACCOUNTS ARE NOT DRIVERS (Stage 2, 2026-12-25).
   Uber lists the fleet itself on its driver roster: two of the 323 person
   records on production are the two companies, each with one Uber account
   under the name Uber registers the fleet by, no trip and no HR row. HR was
   asked to give them a category and the Tiers tab judged them.

   Told apart by the PLATFORM'S OWN WORD, never by how a name looks: a record
   is a company's when a platform it has an account on reports exactly that
   name for one of our own fleet accounts (fleet_legal_name, filled by
   src/sources/discovery.js), case, punctuation and the legal form folded by
   the rule the fleet names already use. A driver who merely shares a word
   with a fleet's name is not caught, and a fleet no platform names catches
   nobody. The record is marked, not dropped: the page leaves it off its lists
   and says how many it left off. */
export async function companyRecords(q) {
  const names = await q(`SELECT DISTINCT platform, name FROM fleet_legal_name`).catch(() => []);
  const reported = new Set(names.map((n) => `${n.platform}|${normaliseName(n.name)}`).filter((k) => !k.endsWith('|')));
  if (!reported.size) return new Set();
  const first = [...new Set(names.map((n) => wordsOf(n.name)[0]?.key).filter(Boolean))].map((w) => `${w.replace(/[%_\\]/g, '\\$&')}%`);
  const rows = await q(`
    SELECT d.id, d.full_name, a.platform FROM driver d JOIN driver_platform_id a ON a.driver_id = d.id
     WHERE a.detached_at IS NULL AND lower(btrim(d.full_name)) LIKE ANY($1::text[])`, [first]);
  return new Set(rows.filter((r) => reported.has(`${r.platform}|${normaliseName(r.full_name)}`)).map((r) => Number(r.id)));
}

/* AND NOT IN A HEADCOUNT (the second reading of the screens, 2026-12-26).
   Platforms and drivers said "An account opened for the company counts as a
   driver here. No platform marks one", while Driver category already told the
   two apart by the rule above. One rule now for both, and for the Drivers page,
   whose list is this headcount plus those on no platform's list.

   A record with work or money on it stays: leaving it out would take its
   bookings off a page whose rows add up to the fleet. */
/* `company` is null where the records could not be read: nobody is left out then,
   and the page says so. */
export const isCompanyRow = (company, r) => !!company && r.person_id != null && company.has(Number(r.person_id))
  && !(Number(r.trips) > 0) && !(Number(r.lifetime_trips) > 0) && !Number(r.payout) && !Number(r.revenue);

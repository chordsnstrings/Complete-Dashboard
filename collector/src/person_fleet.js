/* THE FLEET A DRIVER WORKS FOR, ONE READING.
   ─────────────────────────────────────────────────────────────────────────
   HR sets it from a day (driver_fleet, sql/schema_v181.sql); before that it is
   read off his accounts. Contracts and Driver category read it so. The lists a
   driver is chosen from, the shift plan's drivers and the texts to a fleet read
   the accounts alone, so a driver HR had moved stood on the old fleet's lists
   and on none of the new one's, and a driver with no account yet stood on none
   at all (review, 2026-12-28).

     1. the newest row of driver_fleet in force on the day
     2. else the accounts: he is in every fleet he has one in
     3. else, for a driver with no account, the fleet he starts in

   `day` is a parameter of the caller, like $2. */
const SET = (person, day) => `(SELECT f.fleet_id FROM driver_fleet f WHERE f.person_id = ${person} AND f.undone_at IS NULL AND f.from_day <= ${day}::date ORDER BY f.from_day DESC, f.id DESC LIMIT 1)`;
const TO_COME = (person) => `(SELECT f.fleet_id FROM driver_fleet f WHERE f.person_id = ${person} AND f.undone_at IS NULL ORDER BY f.from_day, f.id LIMIT 1)`;

/** One fleet for a person, as an expression, or NULL when nothing says. */
export const personFleetSql = (person, day) => `coalesce(${SET(person, day)},
    (SELECT s.fleet_id FROM driver_platform_id m JOIN driver_platform_state s ON s.platform = m.platform AND s.driver_ext_id = m.external_id WHERE m.driver_id = ${person} AND m.detached_at IS NULL AND s.fleet_id IS NOT NULL ORDER BY s.observed_at DESC NULLS LAST LIMIT 1),
    ${TO_COME(person)})`;

/** Is a person in this fleet, as a condition. */
export const inFleetSql = (person, day, fleet) => `(CASE WHEN ${SET(person, day)} IS NOT NULL THEN ${SET(person, day)} = ${fleet}
    WHEN EXISTS (SELECT 1 FROM driver_platform_id m WHERE m.driver_id = ${person} AND m.detached_at IS NULL) THEN EXISTS (SELECT 1 FROM driver_platform_id m WHERE m.driver_id = ${person} AND m.detached_at IS NULL AND (
          EXISTS (SELECT 1 FROM driver_platform_state s WHERE s.platform = m.platform AND s.driver_ext_id = m.external_id AND s.fleet_id = ${fleet})
          OR EXISTS (SELECT 1 FROM driver_compliance c WHERE c.platform = m.platform AND c.driver_ext_id = m.external_id AND c.fleet_id = ${fleet})))
    ELSE ${TO_COME(person)} = ${fleet} END)`;

/** Which of these people are NOT in the fleet: the check before something is
    written about a driver for a reader who may see one fleet only. Every list
    was narrowed to it and the two writes beside them were not: a call written
    down for, and a text sent to, a driver of the other fleet, by number (review
    of 2026-12-30). `fleet` null: everybody is in. */
export const notInFleet = async (q, people, day, fleet) => (!fleet || !people.length ? [] : (await q(`SELECT x.id::int AS id FROM unnest($1::bigint[]) AS x(id) WHERE (${inFleetSql('x.id', '$2', '$3')}) IS NOT TRUE`, [people, day, fleet])).map((r) => r.id));
/** What they are told. Without the name: it is not theirs to read. */
export const NOT_THIS_FLEET = 'This driver does not drive for this fleet.';

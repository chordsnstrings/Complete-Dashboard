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

/* ONE NAME PER PERSON.
   ═════════════════════════════════════════════════════════════════════════
   The providers spell one person several ways, and every page chose for
   itself. Measured on production for 14–20 December 2026: of the 242 people on
   /api/economics/drivers, 120 carried another name than the same person had on
   /api/drivers/directory, and Driver category named 122 of 323 people
   differently again. A supervisor who reads "test driver" on one page and "TEST
   DRIVER ONE OF TWO" on the next cannot tell that it is one man.

   The rule is the directory's own, applied once over everything ever filed: the
   FULLEST name on any account of the person (the trips, the document registers,
   the platforms' rosters, the person spine). Between two of the same length the
   one that is not all capitals or all small letters, then the alphabet, so the
   answer is the same on every request. A window or a filter never changes it.

   Read-only, and by the person spine (driver_platform_id) alone: an account the
   spine has not placed keeps the name its own page read. Not kept between
   requests: it is under a thousand accounts, and a reader held to one fleet
   must not leave his part of the names behind for the next reader. */
const oneCase = (s) => s === s.toUpperCase() || s === s.toLowerCase();
/** True when `a` is the better name of the two. */
export const fuller = (a, b) => {
  if (!b) return Boolean(a);
  if (!a) return false;
  if (a.length !== b.length) return a.length > b.length;
  if (oneCase(a) !== oneCase(b)) return !oneCase(a);
  return a < b;
};
const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** WHO IS ONE PERSON, for a query that folds in SQL: a CTE `spine` of
    (external_id, person), to be read as
    coalesce(spine.person, the register's stored person_key, the account).
    The rule is personKeyer's (api/net_split.js), the one Drivers, Revenue per
    car and driver and Top earners fold on. An account filed to two persons is
    held by neither. */
export const PERSON_SPINE = `spine AS (
      SELECT external_id, 'p:' || min(driver_id) AS person
        FROM driver_platform_id
       WHERE detached_at IS NULL AND external_id IS NOT NULL
       GROUP BY external_id HAVING count(DISTINCT driver_id) = 1)`;

/** { ok, byId: Map, of(personId), ofAccount(extId) }: the name, or null where nobody filed one. */
export async function personNames(q) {
  let rows = [];
  let ok = true;
  try {
    rows = await q(
      `SELECT a.driver_id::text AS id, a.external_id AS acct, n.name
         FROM driver_platform_id a
         JOIN (SELECT driver_ext_id, driver_name AS name FROM driver_lifetime
               UNION SELECT driver_ext_id, full_name FROM driver_compliance
               UNION SELECT driver_ext_id, full_name FROM driver_platform_state) n
           ON n.driver_ext_id = a.external_id
        WHERE a.detached_at IS NULL
        UNION ALL
       SELECT a.driver_id::text, a.external_id, coalesce(d.full_name, '')
         FROM driver_platform_id a JOIN driver d ON d.id = a.driver_id
        WHERE a.detached_at IS NULL`);
  } catch { ok = false; }
  const byId = new Map();
  const acct = new Map();
  for (const r of rows) {
    acct.set(r.acct, r.id);
    const name = tidy(r.name);
    if (fuller(name, byId.get(r.id))) byId.set(r.id, name);
  }
  return { ok, byId,
    of: (id) => (id == null ? null : byId.get(String(id)) || null),
    ofAccount: (ext) => (ext == null ? null : byId.get(acct.get(ext)) || null) };
}

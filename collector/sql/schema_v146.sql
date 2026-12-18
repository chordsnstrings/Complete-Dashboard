/* THE PLAIN FOLD OF A TRIP'S DRIVER NAME, INDEXED (2026-12-18, FIX-STATUS DRVQ)
   ─────────────────────────────────────────────────────────────────────────
   api/unauthorized_sql.js personKeysForDriver() finds every person key a
   driver's resolved key set touches on trip. One of its ways in is the PLAIN
   fold of driver_name — driver_routes.js nameKey()'s spelling, 'name:' and the
   name lower-cased with its runs of white space made one — compared with the
   keys a channel that names drivers without numbering them leaves behind.
   Nothing indexed that expression, and it sat in one OR with the account id
   and the collapsing fold, so every call read the whole trip index: 764,238
   trips, 33.6 s for one driver on production on 2026-12-18, run three times
   per /api/driver/unauthorized request (every driver page's Overview and
   Trips tabs ask for it). Four driver pages open at once were twelve such
   scans, holding every connection the API has, and the whole dashboard waited.

   The lookup is now one branch per way in (the account on
   trip_driver_requested_idx, the collapsing fold on trip_person_key_idx), and
   this index serves the plain fold. The expression is spelt EXACTLY as the
   query spells it (api/unauthorized_sql.js NAME_FOLD) — an index on any other
   spelling of the same fold is no index at all to the planner, and
   test/driver_person_keys.test.mjs checks the two agree. Partial on
   driver_name IS NOT NULL: a NULL name folds to NULL and matches no key, and
   the query says IS NOT NULL so the planner may use it.

   A plain CREATE INDEX, not CONCURRENTLY: a migration file runs as one
   transaction (src/db.js), where CONCURRENTLY is refused. It holds trip's
   writes for the build — seconds — while the API is still answering 503 for
   its boot. IF NOT EXISTS, so a replay is a no-op. */
CREATE INDEX IF NOT EXISTS trip_name_fold_idx
    ON trip (('name:' || lower(regexp_replace(btrim(driver_name), '\s+', ' ', 'g'))))
 WHERE driver_name IS NOT NULL;

/* vehicle_driver_day.computed_at — WHEN THE CUSTODY REBUILD LAST WROTE A ROW
   (2026-12-17, FIX-STATUS SIB4)
   ─────────────────────────────────────────────────────────────────────────
   src/custody.js rebuildCustody materialises custody_live over a window —
   each collection run over its own (3 days half-hourly, 30 at the catch-up,
   history on the Sunday backfill) and every full rollup over all of it
   (CAL-R6) — and it only ever UPSERTED. A (plate, day, driver, platform)
   that custody_live stops producing stayed in the table with whatever it
   last held: a Bolt stand-in trip superseded by the portal's own row
   (src/sources/bolt_orders.js deletes it), a booking re-keyed to another
   account, a plate repaired. Measured on production 2026-12-17 over
   3–16 December: 0 such rows today — the defect is latent, and the next
   supersede or re-key makes it real, on the vehicle page's "who drove it",
   the attribution of every alert and the handover view.

   The fix is the shape refreshDriverDays carries since CAL-M5: stamp every
   row the rebuild writes, then delete the rows in the window it rebuilt that
   it did not stamp. That needs this column. NULL on every row written before
   it existed, which the sweep treats as unstamped; the first rebuild over a
   window stamps everything custody_live still produces there.

   custody_live's columns are untouched (sql/schema_v19.sql, schema_v137.sql):
   this is a column on the TABLE, which a later file may add. */
ALTER TABLE vehicle_driver_day ADD COLUMN IF NOT EXISTS computed_at TIMESTAMPTZ;

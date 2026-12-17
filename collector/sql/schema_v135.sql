/* BOLT: A QUOTED PRICE ON A BOOKING THAT NEVER RAN IS NOT A FARE (FIX-STATUS BQP)
   ─────────────────────────────────────────────────────────────────────────
   From September 2026 Bolt's portal writes the price QUOTED to the rider on a
   booking the rider cancelled, and src/sources/bolt.js stored it in
   trip.price — so every revenue figure, driver_day.money, the leaderboards,
   the public API and the tiers counted rides nobody ran. 778 rows, AED 44,966
   (3 Sep – 17 Dec 2026); in November AED 13,132.80 on top of AED 29,188.50 of
   real Bolt fares.

   The portal says which prices are money: `fare_finalised` (unix seconds) is
   0 when nothing was charged. Measured 2026-12-17 on production: every
   finished ride has it set; on a booking that never ran it is set exactly when
   the rider paid a cancellation or no-show fee, and the price is then that
   fee (263 of 263). portalRow applies the rule from now on; this clears the
   quotes already stored. Lossless: the quote stays in raw.price.

   Only rows the portal served (raw carries fare_finalised), only statuses that
   are not a finished ride, only where nothing was finalised. Idempotent: a
   second run finds nothing. The full rollup at boot rebuilds driver_day,
   rollup_*, vehicle_driver_day and money_event from the corrected rows. */
UPDATE trip
   SET price = NULL
 WHERE platform = 'bolt'
   AND price IS NOT NULL
   AND raw ? 'fare_finalised'
   AND lower(btrim(coalesce(status, ''))) NOT IN ('finished', 'completed', 'complete', 'closed', 'delivered')
   AND coalesce(CASE WHEN raw->>'fare_finalised' ~ '^[0-9]+(\.[0-9]+)?$'
                     THEN (raw->>'fare_finalised')::numeric END, 0) <= 0;

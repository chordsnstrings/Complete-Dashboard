/* v138 — two trip fields a channel filed that are not what they claim to be
   (2026-12-17, the calculation audit, CAL-T5 and CAL-T2). Both collectors
   now apply the rule at ingest; this clears what is already stored. Both are
   lossless — the channel's own value stays in raw — and idempotent: a second
   run finds nothing. The full rollup at boot rebuilds driver_day, rollup_*,
   vehicle_driver_day (CAL-R6) and money_event from the corrected rows.
   ═════════════════════════════════════════════════════════════════════════

   1. BOLT: A QUOTED ROUTE DISTANCE ON A BOOKING THAT NEVER RAN IS NOT KM
      (CAL-T5).
      ─────────────────────────────────────────────────────────────────────
      BQP (sql/schema_v135.sql) cleared the price Bolt's portal QUOTES on a
      booking the rider cancelled and left its distance — the quoted route —
      in distance_km, where every km sum counts it (they filter on
      has_distance, over all bookings). Measured on production 2026-12-17,
      not-run Bolt bookings carrying a distance: Jul 18 (166 km), Aug 21
      (207), Sep 260 (2,727), Oct 300 (3,287), Nov 302 (2,976) against
      5,407 km of completed rides in November (+55%). Over everything held:
      client_cancelled 808 rows 9,153.6 km, driver_cancelled_after_accept 181
      / 1,657.2, driver_rejected 139 / 1,392.5, the backup-offer statuses 26
      / 383.4, driver_did_not_respond 6 / 52.2. src/sources/bolt.js portalRow
      now keeps a distance only on a `finished` ride.

      Only rows the portal served (raw carries `distance`, where the quote
      stays), only statuses that are not a finished ride — the same status
      list as schema_v135. */
UPDATE trip
   SET distance_km = NULL
 WHERE platform = 'bolt'
   AND distance_km IS NOT NULL
   AND raw ? 'distance'
   AND lower(btrim(coalesce(status, ''))) NOT IN ('finished', 'completed', 'complete', 'closed', 'delivered');

/* 2. HOTEL: AN END TIME HOURS PAST ANY DRIVE THE BOOKING COULD HAVE BEEN IS
      NOT A DROP-OFF (CAL-T2).
      ─────────────────────────────────────────────────────────────────────
      The portal's endTime is when a booking was closed. Measured on
      production, November 2026: 93 drop-offs ran longer than 3 h at an
      average of 13.2 h (one 114.1 h) and 59 pick-and-drops at 12.8 h (one
      60 h), against medians of 15.8 and 23.8 minutes — 80% of the channel's
      on-job hours on /api/supply/balance, and days stretched to a midnight
      drop-off in driver_day.

      The rule is src/sources/hotel.js believableEnd, with its three numbers
      (HOTEL_END_LIMIT: 3 hours, 1 hour of slack, 40 km/h) written out here;
      test/cal_rollups.test.mjs holds this file to them. Not an hourly hire;
      the booking lasted longer than the longer of 3 h and 1 h plus its route
      at 40 km/h. The end becomes UNKNOWN, as the ingest now stores it — not a
      capped time nobody recorded. raw.endTime keeps the portal's value. */
UPDATE trip
   SET ended_at = NULL
 WHERE platform = 'hotel'
   AND ended_at IS NOT NULL
   AND requested_at IS NOT NULL
   AND raw ? 'endTime'
   AND lower(coalesce(product, '')) <> 'hourly'
   AND extract(epoch FROM (ended_at - requested_at)) / 3600.0
       > greatest(3, 1 + (CASE WHEN distance_km > 0 THEN distance_km ELSE 0 END) / 40.0);

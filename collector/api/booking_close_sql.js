/* THE END A BOOKING AUTHORIZES THE CAR UNTIL — NOT THE END IT WAS DRIVEN TO
   (2026-12-17, independent review of CAL-T2).
   ─────────────────────────────────────────────────────────────────────────
   CAL-T2 stores a hotel booking's ended_at as NULL where the portal's close
   came hours after any drive the booking could have been (src/sources/hotel.js
   believableEnd; sql/schema_v138.sql clears the ones already stored). That is
   right for every reader that asks how long somebody was ON A JOB — on-job
   minutes, a day's span, supply's on-job hours — and those readers are what
   the finding was about.

   It is not right for the three readers that ask whether a booking EXPLAINS a
   car's movement, because their doctrine runs the other way. src/reconcile.js
   bookingWindow: "the cost of over-covering is a missed flag and the cost of
   under-covering is a false accusation". api/unauthorized_sql.js's exclusion
   set: "on this side the looser set refuses more brackets". api/feed_routes.js
   CABMAN seat check: "an over-covered booking can only flatter the pad, an
   under-covered one accuses it". Each of them read the portal's close, and a
   NULL end sends each to its short estimate instead (about 2 minutes a km, at
   most 3 hours) — moving every one toward an accusation.

   Measured on production 2026-12-17: 394 seat-sensor journeys on 25 plates
   (22 Aug – 17 Dec) are judged authorized today by a hotel booking whose end
   v138 clears; 252 of them start after that booking's estimated window, and
   132 of those overlap no other completed booking on the car — so the next
   reconcile pass over their window (the Sunday backfill re-judges twelve
   months) would have filed about 130 of them as unauthorized, 85 of them on
   pick-and-drop bookings, where a guest's return leg hours later is real work.

   So these readers take the booking's recorded close back from raw, where
   believableEnd left it, and nothing they decide changes: the close is the
   same instant ended_at held before (0 of 5,947 hotel rows differ on
   production). Only a hotel row; only an ISO-shaped string (the portal sends
   2026-12-17T15:38:51.497Z; a NULL endTime is a booking still running and
   stays NULL), so a malformed value can never throw inside a pass. */
const ISO = "'^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]+)?)?(Z|[+-][0-9]{2}(:?[0-9]{2})?)$'";
export const authorizingEnd = (a) => `coalesce(${a}.ended_at,
  CASE WHEN ${a}.platform = 'hotel' AND jsonb_typeof(${a}.raw -> 'endTime') = 'string'
            AND (${a}.raw ->> 'endTime') ~ ${ISO}
       THEN (${a}.raw ->> 'endTime')::timestamptz END)`;

/* CHARGING: A SESSION'S OWN PLATE IS RE-CHECKED AGAINST WHO DROVE (FIX-STATUS CAL-K1)
   ─────────────────────────────────────────────────────────────────────────
   attributeSessions (src/sources/yocharge.js) put a charge on the car named
   by the PowerDrive account's registered vehicle_number before looking at
   who drove what. Four accounts carry a colleague's plate, so in November
   2026 226 charges, 6,258.4 kWh and AED 7,885.54 (5.9% of on-car kWh) sat on
   cars the linked driver did not drive within ±12 h — L44305 overstated by
   2,239.8 kWh, L46194 and L73539 reading 0 charges over 30 and 24 worked
   days (measured on production 2026-12-17). The rule now keeps the session's
   plate only where the linked person's own plated bookings within ±12 h
   agree with it, or where there are none.

   attributeSessions re-does a row only when it is unattributed, its link
   changed (attributed_person differs from the customer's current person),
   it is recent, or it is a no_trip / session_plate inside RECHECK_DAYS — so
   the months already put on cars by the old rule would keep it. Clearing
   attributed_person on the session_plate rows of a linked customer makes
   each of them eligible ONCE on the next collector run (the wallet pass runs
   three-hourly), which writes attributed_person back. plate and plate_basis
   are left as they are until then, so no charge leaves a car before the new
   rule has decided where it goes; a row whose customer is linked to nobody
   is not touched — with no person there are no bookings to contradict its
   plate, and the rule keeps it.

   Idempotent in effect: a second run would only make the same rows eligible
   again, and the rule gives them the same answer. */
UPDATE charging_session cs
   SET attributed_person = NULL
 WHERE cs.plate_basis = 'session_plate'
   AND cs.attributed_person IS NOT NULL;

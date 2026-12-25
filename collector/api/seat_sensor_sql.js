/* A SEAT SENSOR THAT ALWAYS READS A PASSENGER PROVES NOTHING.
   ─────────────────────────────────────────────────────────────────────────
   THE DEFECT (the audit of 2026-12-24, unauthorized trips #2). A car whose FMS
   count read a passenger on 5,526 of 5,543 position reports, 99.7%, was marked
   "ok" in the sensor-health table and carried 27 unauthorized journeys. The
   health rules knew the two ways a sensor can be dead, never the way it can be
   stuck: no car carries a passenger on nine readings out of ten, because every
   car drives to its next booking empty.

   THE RULE, once, for the sensor-health table, the unauthorized trips page and
   the cases a driver is asked about (src/unbooked_cases.js): with at least 20
   counted readings, more than 90 in 100 saying "passenger" is a sensor in
   doubt. The 90 is a setting (To review → Places and rules, `stuck_pct`). The journeys stay in every total, so no figure moves; they are
   counted out loud beside it, and no driver is asked about one. */
export const STUCK_READINGS = 20;
export const isStuck = (occupied, counted, pct = 90) => Number(counted) >= STUCK_READINGS
  && Number(occupied) * 100 > Number(pct) * Number(counted);
export const stuckRule = (pct = 90) => `in doubt when more than ${pct} in 100 of at least ${STUCK_READINGS} readings say a passenger is aboard`;
export const stuckReason = (occupied, counted, whose) => `${whose} said a passenger was aboard on ${occupied} of ${counted} readings. `
  + 'No car carries a passenger that often, so the sensor is probably stuck and its journeys are in doubt.';

/* The device behind a journey's record. FMS's live count and the count on an
   FMS journey are one seat sensor; CABMAN's pad is another. */
export const SENSOR_OF = Object.freeze({ cabman: 'cabman', fms_live: 'fms', fms_trip: 'fms' });

/* The sensors in doubt between two moments: [{plate, sensor, occupied, counted}]. */
export const stuckSensors = (q, { from, to, plates = null, pct = 90 }) => q(
  `SELECT * FROM (
     SELECT t.plate, t.source AS sensor,
            count(*) FILTER (WHERE CASE WHEN t.source = 'cabman' THEN t.seat_occupied ELSE t.seat_count >= 1 END)::int AS occupied,
            count(*)::int AS counted
       FROM telemetry_snapshot t
      WHERE t.captured_at BETWEEN $1::timestamptz AND $2::timestamptz AND ($3::text[] IS NULL OR t.plate = ANY($3))
        AND ((t.source = 'cabman' AND t.seat_occupied IS NOT NULL) OR (t.source = 'fms' AND t.seat_count IS NOT NULL))
      GROUP BY 1, 2) s
    WHERE s.counted >= ${STUCK_READINGS} AND s.occupied * 100.0 > $4::numeric * s.counted`, [from, to, plates, pct]);

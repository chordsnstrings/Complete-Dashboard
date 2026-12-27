/* A CAR THAT LEFT US IS NOT A CAR STANDING STILL.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; sql/schema_v167.sql car_end.

   WHAT WAS WRONG. The day a car was sold stopped its costs and its papers, and
   nothing else: the list of cars not working, the cars the morning email calls
   idle, "return N idle cars to service" and the cars a day's target is shared
   over all went on counting it, for ever or for a week. A car sold in November
   was the longest idle car of the fleet in January.

   One rule, asked by every list of cars that could be used (api/garage_sql.js,
   src/report_findings.js, src/insights.js, src/car_day_state.js,
   api/off_road.js, and leftPlates in src/car_file.js for a page that already
   has its rows). It has a file of its own, with no import, because both
   garage_sql.js and car_file.js need it and each of those reads the other. */
/** A plate whose car had left us by a day: sold, given back or written off on
    it or before. "Cars available" of a day leaves it out; a list of an earlier
    day still holds it. The day it left counts as gone here: it cannot be given
    to a driver that evening. (Its costs run to the end of that day: carsInMonthsSql.)
    A plate that stayed with us and went on another car is that car's. */
export const leftBy = (plate, day) => `EXISTS (SELECT 1 FROM (SELECT y.car_id FROM car_plate y WHERE y.plate = ${plate} AND y.undone_at IS NULL AND (y.from_day IS NULL OR y.from_day <= ${day})
         ORDER BY y.from_day DESC NULLS LAST, y.id DESC LIMIT 1) lpx JOIN car_end lx ON lx.car_id = lpx.car_id AND lx.undone_at IS NULL AND lx.on_day <= ${day})`;

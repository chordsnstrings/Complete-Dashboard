/* WHAT THE APP CANNOT SETTLE ABOUT A CAR'S PLATE OR ITS VIN, IN WORDS.
   ─────────────────────────────────────────────────────────────────────────
   syncCars (src/car_file.js) never guesses: a plate reported on two cars, one
   car on two plates in the same days, a VIN that differs from the one a person
   typed. It returned those as `questions`, and its three callers wrote the
   counts to a log or dropped them, so the car stood unfiled and nobody was
   asked (review, 2026-12-28). Add a car prints them and the To do page counts
   them, each with the form that settles it.

   READ, NEVER KEPT. A stored list would still ask after the answer was given,
   until the next hourly pass. What syncCars could file it has filed, so what is
   left is the plates of a car of ours that no car_plate row names, and the cars
   added by hand that lookAt (src/car_join.js) hands to a person.
   test/add_car.test.mjs holds the two readings against each other. */
import { garageCarsSql } from '../api/garage_sql.js';
import { typedRows, lookAt, word } from './car_join.js';
import { dubaiIso } from './util.js';

const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const list = (l) => l.join(l.length > 2 ? ', ' : ' and ').replace(/, ([^,]*)$/, l.length > 2 ? ' and $1' : ', $1');

/** [{ kind, plate, car_id, added_id, fleet_id, text, settle }]. `settle` is the
    form: 'vin' (type the VIN from the card) or 'plate' (record the plate it has
    now, `settle_plate` the car's own plate). A reader narrowed to one fleet is
    shown the questions about the cars of that fleet. */
export async function carQuestions(q, { fleet = null, today = dubaiIso() } = {}) {
  const out = []; const asked = new Set();
  const typed = await typedRows(q);
  for (const r of typed) {
    const l = lookAt(r); if (l?.do !== 'ask') continue; asked.add(r.car_id);
    const mine = { kind: l.kind, plate: r.plate, car_id: r.car_id, added_id: r.id, fleet_id: r.fleet_id };
    if (l.kind === 'typed_plate_differs') { out.push({ ...mine, settle: 'plate', settle_plate: r.plate, text: `${r.plate} was added by hand, and its VIN is reported on ${list(l.reported.map((x) => `${x.plate} by ${word(x.by)}`))}. Record the plate it has now.` }); continue; }
    const says = list([...new Set(l.reported.map((x) => `${word(x.by)} reports VIN ${x.vin}`))]);
    out.push(r.joined ? { ...mine, settle: 'plate', settle_plate: r.plate, also: 'vin', text: `${says} on ${r.plate}. Our car on that plate has VIN ${r.vin}, and it was reported so before. If it has a new plate now, record that.` }
      : { ...mine, settle: 'vin', text: `${r.plate} was added with VIN ${r.vin}, and ${says} on it. Look at the registration card and type the VIN again.` });
  }
  const loose = await q(`SELECT f.plate, f.vin, f.fleet_id, k.id::int AS car_id, o.car_id::int AS other_car_id, o.vin AS other_vin, o.fleet_id AS other_fleet, m.plate AS plate_now, ${ymd('m.from_day')} AS since,
        coalesce((SELECT ${ymd(`(min(t.requested_at) AT TIME ZONE 'Asia/Dubai')::date`)} FROM trip t WHERE t.plate = f.plate), $1) AS first
      FROM (${garageCarsSql}) f JOIN car k ON k.vin = f.vin
      LEFT JOIN LATERAL (SELECT p.car_id, ok.vin, coalesce(p.fleet_id, ok.fleet_id) AS fleet_id FROM car_plate p JOIN car ok ON ok.id = p.car_id
           WHERE p.plate = f.plate AND p.car_id <> k.id AND p.undone_at IS NULL AND p.to_day IS NULL AND NOT EXISTS (SELECT 1 FROM car_end e WHERE e.car_id = p.car_id AND e.undone_at IS NULL) LIMIT 1) o ON true
      LEFT JOIN LATERAL (SELECT p.plate, p.from_day FROM car_plate p WHERE p.car_id = k.id AND p.undone_at IS NULL AND p.to_day IS NULL ORDER BY p.id DESC LIMIT 1) m ON true
     WHERE f.vin <> '' AND NOT EXISTS (SELECT 1 FROM car_plate p WHERE p.car_id = k.id AND p.plate = f.plate AND (p.undone_at IS NULL OR NOT EXISTS (SELECT 1 FROM car_added a WHERE a.car_plate_id = p.id AND a.undone_at IS NOT NULL)))
     ORDER BY f.plate`, [today]);
  for (const r of loose) {
    if (asked.has(r.car_id)) continue;
    if (r.other_car_id) out.push({ kind: 'plate_on_two', plate: r.plate, car_id: r.car_id, other_car_id: r.other_car_id, fleet_id: r.other_fleet || r.fleet_id, settle: 'plate', settle_plate: r.plate, text: `${r.plate} is on our car with VIN ${r.other_vin}, and it is reported on another car of ours, VIN ${r.vin}. If the first car has a new plate, record that; if it left us, say so on its own page.` });
    else if (r.since && r.first <= r.since) out.push({ kind: 'two_plates_at_once', plate: r.plate, car_id: r.car_id, fleet_id: r.fleet_id, settle: 'plate', settle_plate: r.plate_now, text: `One car, VIN ${r.vin}, is on ${r.plate_now} since ${r.since} and is reported on ${r.plate} in the same days. Record the plate it has now and its first day.` });
  }
  return fleet ? out.filter((x) => x.fleet_id === fleet) : out;
}

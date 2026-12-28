/* A CAR THAT IS OURS BEFORE ANY PLATFORM KNOWS IT.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars; sql/schema_v187.sql car_added.

   WHAT WAS WRONG. The car list came from what Uber and Yango report, and from
   nothing else. A car bought on Monday could take no paper, price, lease,
   handover, garage visit or fine until a platform listed it, which can be
   weeks: every form answered "not on our car list".

   WHERE A TYPED CAR GOES. Into the tables every reader already asks, so no
   reader had to learn a new one: `vehicle` (plate, fleet, make, model, year,
   color, VIN), `vehicle_profile` under the platform 'typed' (some lists read
   only that), `car` and its first `car_plate`. car_added keeps what was typed
   and by whom, and is how the car can be taken back. When a platform reports
   it, src/car_join.js makes the two one.

   THREE THINGS IT REFUSES, each with where to go instead: a plate that is on a
   car of ours, a VIN that is on a car of ours, and a VIN that is not one. A
   plate may come off a car that left us; the first day must then be after it.

   One function, used by the form, by the list of new cars from a spreadsheet
   (api/fleet_add_routes.js) and by the spreadsheet of all cars
   (api/car_routes.js), so a car is checked the same way however it arrives. */
import { normPlate } from '../src/config.js';
import { dubaiIso } from '../src/util.js';
import { readCars } from '../src/car_file.js';
import { TYPED, hangsOn, leaveRecords, typedRows, lookAt, word as platform } from '../src/car_join.js';
import { no, missing, clash, text, reason, day, id, blank, addDays } from './cost_routes.js';

export const FIRST_YEAR = 1990;
/* 17 letters and digits, never I, O or Q: every road car made since 1981. A
   space or a dash in it is how it was copied. */
export const vinOf = (v) => String(v ?? '').toUpperCase().replace(/[\s-]/g, '');
const VIN_OK = /^[A-HJ-NPR-Z0-9]{17}$/;
export function vinCheck(v) {
  const s = vinOf(v);
  if (!s) no('Type the VIN. It is on the registration card and has 17 letters and digits.');
  if (s.length !== 17) no(`A VIN has 17 letters and digits. This one has ${s.length}.`);
  if (/[IOQ]/.test(s)) no(`A VIN never has the letter ${/[IOQ]/.exec(s)[0]}. Look again: it is most likely ${/I/.test(s) ? 'the number 1' : 'the number 0'}.`);
  if (!VIN_OK.test(s)) no('A VIN is letters and digits only.');
  return s;
}
const word = (v, what, max = 60) => { const t = text(v, what, max); if (!t) no(`Type ${what.toLowerCase()}.`); return t; };
const nameOf = (c) => [c.year, c.make, c.model].filter(Boolean).join(' ');

/** Add one car. `tq` runs inside the caller's transaction, after syncCars. */
export async function addCar(tq, b, by, { fleet = null, sheet = null } = {}) {
  const today = dubaiIso(); const plate = normPlate(String(b.plate || ''));
  if (!plate) no('Type the plate.'); if (!/^[A-Z0-9]{2,12}$/.test(plate)) no('A plate is letters and digits, like A12345.');
  const vin = vinCheck(b.vin); const make = word(b.make, 'The make'); const model = word(b.model, 'The model');
  const year = Number(String(b.year ?? '').trim()); if (blank(b.year)) no('Type the year of the car.');
  if (!Number.isInteger(year) || year < FIRST_YEAR || year > Number(today.slice(0, 4)) + 1) no(`The year must be between ${FIRST_YEAR} and ${Number(today.slice(0, 4)) + 1}.`);
  const color = text(b.color, 'The color', 40);
  /* A reader narrowed to one fleet adds to that fleet and to no other. */
  const said = blank(b.fleet_id) ? fleet : String(b.fleet_id).trim();
  if (!said) no('Choose the fleet.');
  const [f] = await tq(`SELECT id, name FROM fleet WHERE lower(id) = lower($1) OR lower(name) = lower($1) OR lower(split_part(name, ' ', 1)) = lower($1) LIMIT 1`, [said]);
  if (!f || (fleet && f.id !== fleet)) no(`${said} is not ${fleet ? 'your fleet' : 'one of our fleets'}.`);
  const first = day(b.first_day, 'The first day it is ours'); if (first > today) no('The first day it is ours is in the future. Add the car on that day.');
  const note = text(b.note, 'The note', 300);

  const { cars, carNamed } = await readCars(tq); const twin = cars.find((c) => c.vin === vin); const on = carNamed(plate);
  if (twin) {
    if (twin.end) clash(`That VIN is a car that left us on ${twin.end.on}, ${twin.plate}. If it came back, take back how it left on its own page.`, { plate: twin.plate });
    clash(twin.plate === plate ? `${plate} is already on our car list: ${nameOf(twin) || 'no make is known'}.` : `That VIN is already on our car list, as ${twin.plate}. If the car has a new plate, use the form for a new plate.`, { plate: twin.plate });
  }
  let before = null;
  if (on) {
    const cur = on.plates.find((p) => p.plate === plate && !p.to) || null;
    if (!on.end && (cur || on.plate === plate)) clash(`${plate} is already on our car list: ${nameOf(on) || 'no make is known'}. A plate is on one car at a time.`, { plate });
    if (on.end && first <= on.end.on) no(`${plate} was on a car that left us on ${on.end.on}. The first day of this one must be after that.`);
    /* The plate moves off the car that left: its last day is written once. */
    if (cur?.id) await tq(`UPDATE car_plate SET to_day = greatest(coalesce(from_day, $2::date), $2::date) WHERE id = $1 AND to_day IS NULL`, [cur.id, on.end.on < addDays(first, -1) ? on.end.on : addDays(first, -1)]);
    before = on.vin;
  }
  const [had] = await tq(`SELECT to_char(max(to_day), 'YYYY-MM-DD') AS d FROM car_plate WHERE plate = $1 AND undone_at IS NULL`, [plate]);
  if (had?.d && first <= had.d) no(`${plate} was on another car of ours until ${had.d}. The first day of this one must be after that.`);

  const [was] = await tq(`SELECT fleet_id, make, model, year, color, vin FROM vehicle WHERE plate = $1`, [plate]);
  const [k] = await tq(`INSERT INTO car (vin, fleet_id, make, model, year, added_by) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (vin) DO UPDATE SET fleet_id = EXCLUDED.fleet_id, make = EXCLUDED.make, model = EXCLUDED.model, year = EXCLUDED.year RETURNING id::int AS id`, [vin, f.id, make, model, year, by]);
  const [p] = await tq(`INSERT INTO car_plate (car_id, plate, fleet_id, from_day, source, why, entered_by) VALUES ($1,$2,$3,$4::date,'typed',$5,$6) RETURNING id::int AS id`, [k.id, plate, f.id, first, sheet || 'Added by hand.', by]);
  const [a] = await tq(`INSERT INTO car_added (car_id, car_plate_id, fleet_id, plate, vin, make, model, year, color, first_day, note, was, vin_before, sheet_name, entered_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,$11,$12::jsonb,$13,$14,$15) RETURNING id::int AS id`, [k.id, p.id, f.id, plate, vin, make, model, year, color, first, note, was ? JSON.stringify(was) : null, before, sheet, by]);
  await tq(`INSERT INTO vehicle (plate, fleet_id, make, model, year, color, vin) VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (plate) DO UPDATE SET fleet_id = EXCLUDED.fleet_id, make = EXCLUDED.make, model = EXCLUDED.model, year = EXCLUDED.year, color = coalesce(EXCLUDED.color, vehicle.color), vin = EXCLUDED.vin, updated_at = now()`, [plate, f.id, make, model, year, color, vin]);
  await tq(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, colour, vin) VALUES ('${TYPED}', $1, $2, $3, $4, $5, $6, $7, $8)`, [`car:${a.id}`, plate, f.id, make, model, year, color, vin]);
  const [rode] = await tq(`SELECT count(*)::int AS n, to_char((min(requested_at) AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS d FROM trip WHERE plate = $1 AND platform <> 'fms' AND requested_at < ($2::date::timestamp AT TIME ZONE 'Asia/Dubai')`, [plate, first]);
  const checks = [{ ok: true, text: `No car of ours has this VIN${before ? '' : ' or this plate'}.` },
    ...(before ? [{ ok: false, text: `${plate} was on a car that left us on ${on.end.on}. From ${first} it is this car\u2019s.` }] : []),
    ...(rode?.n ? [{ ok: false, text: `${rode.n} ${rode.n === 1 ? 'booking is' : 'bookings are'} already on ${plate} before ${first}, the first on ${rode.d}. If they are this car\u2019s, type an earlier first day.` }] : [])];
  return { id: a.id, car_id: k.id, plate, vin, name: `${year} ${make} ${model}`, fleet_id: f.id, fleet_name: f.name, first_day: first, checks,
    sentence: `${plate}, ${year} ${make} ${model}, is on our car list from ${first}, in ${f.name}. It can now take papers, a price or a lease, a handover, a garage visit and a fine.` };
}

/** Take it back: only while nothing hangs on it. */
export async function takeBackCar(tq, b, by, { fleet = null } = {}) {
  const [a] = await tq(`SELECT id::int AS id, car_id::int AS car_id, car_plate_id::int AS car_plate_id, plate, vin, was, fleet_id, to_char(first_day, 'YYYY-MM-DD') AS first_day, joined_at, joined_how, undone_at, undone_by FROM car_added WHERE id = $1::bigint AND ($2::text IS NULL OR fleet_id = $2) FOR UPDATE`, [id(b.id, 'That car'), fleet]);
  if (!a) missing('There is no such car.'); if (a.undone_at) clash(`It was already taken back by ${a.undone_by}.`);
  if (a.joined_at) clash(`${a.joined_how} So the car is real and stays on our list. If it left us, record that on its own page.`);
  const plates = await tq(`SELECT plate, id::int AS id FROM car_plate WHERE car_id = $1 AND undone_at IS NULL ORDER BY id`, [a.car_id]);
  if (plates.some((p) => p.id !== a.car_plate_id)) clash(`${a.plate} has another plate recorded since. Take that back first.`);
  const held = await hangsOn(tq, { carId: a.car_id, plate: a.plate, since: a.first_day });
  if (held.length) clash(`${a.plate} cannot be taken back while something is recorded on it: ${held.join(', ')}. Take those back first, or record on its own page that it left us.`, { hangs: held });
  const why = reason(b.why, 'Say why it is taken back. It is kept with your name.');
  await tq(`UPDATE car_added SET undone_by = $2, undone_at = clock_timestamp(), undone_why = $3 WHERE id = $1`, [a.id, by, why]);
  await tq(`UPDATE car_plate SET undone_by = $2, undone_at = clock_timestamp(), undone_why = $3 WHERE id = $1 AND undone_at IS NULL`, [a.car_plate_id, by, why]);
  await leaveRecords(tq, a);
  return { id: a.id, plate: a.plate, sentence: `${a.plate} is taken off our car list: ${why}. What was typed is kept with your name, and the plate and VIN can be used again.` };
}

/** A platform reports another VIN on the plate of a car added by hand. Only a
    person can say which one is right, from the card, and why. Their VIN: the
    car's is put right. Ours: theirs is set aside and not asked about again. */
export async function settleVin(tq, b, by, { fleet = null } = {}) {
  const [a] = await tq(`SELECT id::int AS id, plate, undone_at, undone_by FROM car_added WHERE id = $1::bigint AND ($2::text IS NULL OR fleet_id = $2) FOR UPDATE`, [id(b.id, 'That car'), fleet]);
  if (!a) missing('There is no such car.'); if (a.undone_at) clash(`It was already taken back by ${a.undone_by}.`);
  const r = (await typedRows(tq)).find((x) => x.id === a.id); const l = lookAt(r);
  if (l?.kind !== 'typed_vin_differs') clash(`Nobody reports another VIN on ${a.plate} any more. Open the page again.`);
  const theirs = [...new Set(l.reported.map((x) => x.vin))]; const who = platform(l.reported[0].by); const vin = vinCheck(b.vin);
  const why = reason(b.why, 'Say how you know, in a few words. It is kept with your name.');
  if (vin === r.vin) {
    await tq(`UPDATE car_added SET vin_not = vin_not || $2::text[], vin_not_by = $3, vin_not_at = clock_timestamp(), vin_not_why = $4 WHERE id = $1`, [a.id, theirs, by, why]);
    return { id: a.id, plate: a.plate, vin, sentence: `${a.plate} keeps VIN ${vin}. ${theirs.join(' and ')} is set aside with your name. Ask ${who} to correct its record.` };
  }
  if (!theirs.includes(vin)) no(`That is not the VIN we hold (${r.vin}) and not the one reported (${theirs.join(', ')}). Look at the card again.`);
  if (r.joined) clash(`A platform reported ${a.plate} with VIN ${r.vin} before, so that VIN is this car\u2019s. If the car has a new plate, record the new plate.`);
  const twin = (await readCars(tq)).cars.find((c) => c.vin === vin);
  if (twin) clash(`That VIN is already on our car list, as ${twin.plate || 'a car without a plate'}. So ${a.plate} is that car: record its new plate there and take this one back.`);
  await tq(`UPDATE car SET vin = $2 WHERE id = $1`, [r.car_id, vin]);
  await tq(`UPDATE vehicle SET vin = $2 WHERE plate = $1`, [a.plate, vin]);
  await tq(`UPDATE vehicle_profile SET vin = $2 WHERE platform = '${TYPED}' AND vehicle_ext_id = $1`, [`car:${a.id}`, vin]);
  await tq(`UPDATE car_added SET joined_at = clock_timestamp(), joined_how = $2 WHERE id = $1`, [a.id, `${who} reports this plate with VIN ${vin}, and ${by} read the same on the card: ${why}. ${r.vin} was typed.`]);
  return { id: a.id, plate: a.plate, vin, sentence: `The VIN of ${a.plate} is ${vin}. ${r.vin} was typed by mistake, and is kept with what was typed.` };
}

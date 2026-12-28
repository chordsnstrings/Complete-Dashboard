/* ONE CAR IS ONE CAR, WHATEVER PLATE IT CARRIES.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; sql/schema_v167.sql.

   WHAT WAS WRONG. Every page asked for a car by its plate, and `vehicle` keeps
   one row a plate. A car that got a new plate became a new car: its history,
   its costs and its papers stayed behind on a plate nobody drives.

   WHAT THIS DOES. syncCars() keeps `car` (one row a VIN) and `car_plate` (its
   plates, with days) in step with the vehicle records. It runs in the worker
   each hour and before every write of the car file, so a form never meets a
   car it does not know. readCars() is the read every page uses: the cars, the
   plates each one carried, and carOn(plate, day), which car a plate was on
   that day.

   WHERE A CAR COMES FROM. garageCarsSql: a plate WITH a VIN on the vehicle
   records, the rule every car count in the product uses (FIXLIST V2, V7). A
   plate with no VIN never becomes a car: 132 of those were never ours.

   WHEN THE SAME VIN APPEARS ON A SECOND PLATE, the car changed plate. The new
   one starts on the day of its first booking (today when it has none), and the
   old one ends the day before. That is what the bookings say; a person who
   knows the real day types it on the car file, and a typed row is never
   touched here. What cannot be settled is returned in `questions`, never
   guessed: a plate that was on one car and is now recorded on another's VIN.

   A READ NEVER WAITS FOR THE WORKER. Until the first sync a car is on no
   `car` row; readCars takes it from the vehicle records, with its plate since
   ever, exactly as every page had it before this file. */
import { garageCarsSql } from '../api/garage_sql.js';
import { leftBy } from './car_left.js';
import { joinTyped, giveUpPlate } from './car_join.js';
import { dubaiIso } from './util.js';

const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;

/** The car a plate was on that day, as SQL: carOn (readCars, below) for a query.
    A plate only one car ever carried is that car's on every day. */
export const carOnSql = (plate, day) => `(SELECT z.car_id FROM car_plate z WHERE z.plate = ${plate} AND z.undone_at IS NULL
       AND (((z.from_day IS NULL OR z.from_day <= ${day}) AND (z.to_day IS NULL OR z.to_day >= ${day}))
         OR NOT EXISTS (SELECT 1 FROM car_plate w WHERE w.plate = z.plate AND w.undone_at IS NULL AND w.car_id <> z.car_id))
      ORDER BY coalesce((z.from_day IS NULL OR z.from_day <= ${day}) AND (z.to_day IS NULL OR z.to_day >= ${day}), false) DESC, z.id DESC LIMIT 1)`;

/** Our cars in each month asked about, ONE ROW A CAR, with the days of the
    month it was ours: { month, car_id, plate, fleet_id, a, b }. $1..$3 are the
    months, their first days and their last days; $4 is a fleet or null. Not
    ours: after it was sold, given back or written off, and before the first
    day it is recorded as held.

    ONE ROW A CAR, NOT A PLATE. It asked about plates, and that went wrong four
    ways (review, 2026-12-25; test/car_file_moves.test.mjs):
      · a car whose plate changed in November was asked for twice in October,
        "4 of 4 cars" for a fleet of three, and one of the two could never be
        answered, so October could never be closed;
      · a new plate typed before the vehicle records knew it was in no list, so
        nothing was missing on that car and its statement showed AED 0.00;
      · a plate that moved to another car took the first car's insurance with
        it, and the second car's line said "complete" at nought;
      · a car sold on the 10th was asked for insurance until the 30th.
    `plate` is the one it carried at the end of the month. */
export const carsInMonthsSql = `SELECT mx.month, kx.id AS car_id, px.plate, coalesce(px.fleet_id, kx.fleet_id) AS fleet_id, greatest(mx.a, own.first) AS a, least(mx.b, gone.day) AS b
     FROM unnest($1::date[], $2::date[], $3::date[]) AS mx(month, a, b) CROSS JOIN car kx
     JOIN LATERAL (SELECT y.plate, y.fleet_id FROM car_plate y WHERE y.car_id = kx.id AND y.undone_at IS NULL
          ORDER BY (y.from_day IS NULL OR y.from_day <= mx.month + interval '1 month - 1 day') DESC, CASE WHEN y.from_day <= mx.month + interval '1 month - 1 day' THEN y.from_day END DESC NULLS LAST, y.from_day LIMIT 1) px ON true
     /* A car added by hand is ours from the day that was typed, so no month
        before it asks for a bill of it. */
     LEFT JOIN LATERAL (SELECT coalesce((SELECT min(h.from_day) FROM car_holding h WHERE h.car_id = kx.id AND h.undone_at IS NULL),
          (SELECT min(ad.first_day) FROM car_added ad WHERE ad.car_id = kx.id AND ad.undone_at IS NULL)) AS first) own ON true
     LEFT JOIN LATERAL (SELECT least((SELECT min(e.on_day) FROM car_end e WHERE e.car_id = kx.id AND e.undone_at IS NULL),
          (SELECT max((ev.at AT TIME ZONE 'Asia/Dubai')::date) FROM garage_visit v JOIN garage_visit_event ev ON ev.visit_id = v.id AND ev.field = 'state' AND ev.now_is = 'written_off'
            WHERE v.state = 'written_off' AND v.voided_at IS NULL AND v.plate IN (SELECT cp.plate FROM car_plate cp WHERE cp.car_id = kx.id AND cp.undone_at IS NULL))) AS day) gone ON true
    WHERE ($4::text IS NULL OR coalesce(px.fleet_id, kx.fleet_id) = $4) AND greatest(mx.a, own.first) <= least(mx.b, gone.day)
    UNION ALL
    /* A car the hourly list has not filed yet: its plate is all there is. */
    SELECT mx.month, NULL::bigint, gx.plate, gx.fleet_id, mx.a, mx.b FROM unnest($1::date[], $2::date[], $3::date[]) AS mx(month, a, b)
     CROSS JOIN (SELECT DISTINCT ON (g.vin) g.* FROM (${garageCarsSql}) g WHERE g.vin <> '' AND NOT EXISTS (SELECT 1 FROM car k0 WHERE k0.vin = g.vin) ORDER BY g.vin, g.plate) gx
    WHERE ($4::text IS NULL OR gx.fleet_id = $4)
      AND NOT EXISTS (SELECT 1 FROM garage_visit v WHERE v.plate = gx.plate AND v.state = 'written_off' AND v.voided_at IS NULL
           AND (SELECT max((ev.at AT TIME ZONE 'Asia/Dubai')::date) FROM garage_visit_event ev WHERE ev.visit_id = v.id AND ev.field = 'state' AND ev.now_is = 'written_off') < mx.month)`;

/** Every plate a bill may be written on: the vehicle records' cars, and the
    plates a person typed on the car file that the records do not know yet. A
    car whose new plate was typed the day it was fitted had its lease payment
    refused as "not on our car list" until a platform sent that plate. */
export { garagePlatesSql as carListSql } from '../api/garage_sql.js';

/** The same as a list: plate → { kind, on }, for a page that already has its rows. */
export async function leftPlates(q, day) {
  const rows = await q(`SELECT p.plate, e.kind, ${ymd('e.on_day')} AS on FROM car_end e JOIN car_plate p ON p.car_id = e.car_id AND p.undone_at IS NULL
      WHERE e.undone_at IS NULL AND e.on_day <= $1::date AND ${leftBy('p.plate', '$1::date')} ORDER BY p.from_day NULLS FIRST, p.id`, [day]);
  return new Map(rows.map((r) => [r.plate, { kind: r.kind, on: r.on }]));
}

/** Bring `car` and `car_plate` in step with the vehicle records. `tq` runs
    inside the caller's transaction. Returns { added, plates, questions }. */
export async function syncCars(tq, { today = dubaiIso() } = {}) {
  await tq(`SELECT pg_advisory_xact_lock(hashtext('car_file'))`);
  /* A car a person added that a platform reports by now: one car, before the
     vehicle records are read (src/car_join.js). */
  const questions = []; const joined = await joinTyped(tq, { questions });
  const feed = await tq(`SELECT * FROM (${garageCarsSql}) c ORDER BY plate`);
  const added = await tq(`INSERT INTO car (vin, fleet_id, make, model, year)
      SELECT DISTINCT ON (vin) vin, fleet_id, make, model, year FROM (${garageCarsSql}) c WHERE vin <> '' ORDER BY vin, plate
      ON CONFLICT (vin) DO NOTHING RETURNING id`);
  const cars = new Map((await tq(`SELECT id::int AS id, vin, fleet_id FROM car`)).map((c) => [c.vin, c]));
  /* The plate of a car that was added by hand and taken back is no answer: the
     same car reported by a platform later is a car of ours like any other. */
  const rows = await tq(`SELECT id::int AS id, car_id::int AS car_id, plate, ${ymd('from_day')} AS from_day, ${ymd('to_day')} AS to_day, source, (undone_at IS NOT NULL) AS undone FROM car_plate p
      WHERE undone_at IS NULL OR NOT EXISTS (SELECT 1 FROM car_added a WHERE a.car_plate_id = p.id AND a.undone_at IS NOT NULL) ORDER BY id`);
  const byCar = new Map();
  for (const f of feed) { const c = cars.get(f.vin); if (c) byCar.set(c.id, [...(byCar.get(c.id) || []), f]); }
  let plates = 0;
  /* The first booking of a plate, asked only where a car has more than one. */
  const firstRide = async (plate) => (await tq(`SELECT ${ymd(`(min(t.requested_at) AT TIME ZONE 'Asia/Dubai')::date`)} AS d FROM trip t WHERE t.plate = $1`, [plate]))[0]?.d || null;
  for (const [carId, list] of byCar) {
    /* A row a person took back is an answer: it is not put back here. */
    const known = new Set(rows.filter((r) => r.car_id === carId).map((r) => r.plate));
    const fresh = list.filter((f) => !known.has(f.plate));
    if (!fresh.length) continue;
    const dated = [];
    for (const f of fresh) dated.push({ ...f, first: list.length > 1 || known.size ? await firstRide(f.plate) : null });
    dated.sort((a, b) => String(a.first || '9999').localeCompare(String(b.first || '9999')) || (a.plate < b.plate ? -1 : 1));
    for (const f of dated) {
      const mine = rows.filter((r) => r.car_id === carId && !r.undone);
      const on = () => rows.find((r) => r.plate === f.plate && r.car_id !== carId && !r.undone && !r.to_day);
      /* A car that left us holds no plate: its last day on it is the day it left
         (review, 2026-12-28). It was asked about for ever, and no form ends the
         plate of a car that is gone. */
      if (on()) for (const g of await giveUpPlate(tq, f.plate, carId)) rows.find((r) => r.id === g.id).to_day = g.to_day;
      const elsewhere = on();
      if (elsewhere) { questions.push({ kind: 'plate_on_two', plate: f.plate, car_id: carId, other_car_id: elsewhere.car_id }); continue; }
      const past = rows.filter((r) => r.plate === f.plate && r.car_id !== carId && !r.undone);
      const open = mine.find((r) => !r.to_day);
      let from = mine.length || past.length ? f.first || today : null;
      for (const p of past) if (p.to_day && (!from || from <= p.to_day)) from = plus(p.to_day, 1);
      if (open) {
        /* The old plate began on or after the new one's first ride: the days
           cannot be told apart, so a person says. */
        if (open.from_day && from <= open.from_day) { questions.push({ kind: 'two_plates_at_once', plate: f.plate, car_id: carId, other_plate: open.plate }); continue; }
        open.to_day = plus(from, -1);
        await tq(`UPDATE car_plate SET to_day = $2::date WHERE id = $1`, [open.id, open.to_day]);
      } else if (mine.length) {
        const last = mine.map((r) => r.to_day).sort().at(-1);
        if (!from || from <= last) from = plus(last, 1);
      }
      const [n] = await tq(`INSERT INTO car_plate (car_id, plate, fleet_id, from_day, why) VALUES ($1, $2, $3, $4::date, $5) RETURNING id::int AS id`,
        [carId, f.plate, f.fleet_id, from, open ? `The same car appeared on this plate; its first booking on it was ${f.first || 'not yet made'}.` : null]);
      rows.push({ id: n.id, car_id: carId, plate: f.plate, from_day: from, to_day: null, source: 'feed', undone: false });
      plates += 1;
    }
  }
  return { added: added.length, plates, joined, questions };
}

/** Every car, with its plates and its end, and which car a plate was on.
    `all`: the cars that left us too (a report of a past month needs them). */
export async function readCars(q, { fleet = null } = {}) {
  const [feed, cars, plates, ends] = await Promise.all([
    q(`SELECT * FROM (${garageCarsSql}) c WHERE vin <> '' ORDER BY plate`),
    q(`SELECT id::int AS id, vin, fleet_id, make, model, year FROM car`),
    q(`SELECT id::int AS id, car_id::int AS car_id, plate, fleet_id, ${ymd('from_day')} AS from, ${ymd('to_day')} AS to, source, why, entered_by FROM car_plate WHERE undone_at IS NULL ORDER BY car_id, from_day NULLS FIRST, id`),
    q(`SELECT id::int AS id, car_id::int AS car_id, kind, ${ymd('on_day')} AS on, price::float AS price, to_whom, why, entered_by, receipt_sha, no_proof_why, (needs_second AND approved_at IS NULL) AS waiting, second_why, approved_by,
             corrects_id::int AS corrects_id, ${ymd(`(entered_at AT TIME ZONE 'Asia/Dubai')`)} AS entered_on, (extract(epoch FROM entered_at) * 1000)::float8 AS entered FROM car_end WHERE undone_at IS NULL`),
  ]);
  const byVin = new Map();
  for (const c of cars) byVin.set(c.vin, { ...c, plates: [], end: null });
  const byId = new Map([...byVin.values()].map((c) => [c.id, c]));
  for (const p of plates) byId.get(p.car_id)?.plates.push({ id: p.id, plate: p.plate, from: p.from, to: p.to, source: p.source, why: p.why, by: p.entered_by, fleet_id: p.fleet_id });
  for (const e of ends) { const c = byId.get(e.car_id); if (c) c.end = { id: e.id, kind: e.kind, on: e.on, price: e.price, to_whom: e.to_whom, why: e.why, by: e.entered_by, receipt_sha: e.receipt_sha,
    no_proof_why: e.no_proof_why, waiting: e.waiting, second_why: e.waiting ? e.second_why : null, approved_by: e.approved_by, corrects_id: e.corrects_id, entered_on: e.entered_on, entered: e.entered }; }
  for (const f of feed) {
    let c = byVin.get(f.vin);
    if (!c) { c = { id: null, vin: f.vin, fleet_id: f.fleet_id, make: f.make, model: f.model, year: f.year, plates: [], end: null }; byVin.set(f.vin, c); }
    /* The vehicle records say what the car is; the car file says whose. */
    c.make = f.make ?? c.make; c.model = f.model ?? c.model; c.year = f.year ?? c.year;
    if (!c.plates.length || (c.id == null && !c.plates.some((p) => p.plate === f.plate))) c.plates.push({ id: null, plate: f.plate, from: null, to: null, source: 'feed', why: null, by: null, fleet_id: f.fleet_id });
  }
  const list = [...byVin.values()].filter((c) => c.plates.length);
  for (const c of list) {
    const now = c.plates.find((p) => !p.to) || c.plates.at(-1);
    c.plate = now.plate; c.fleet_id = now.fleet_id || c.fleet_id;
    c.name = [c.year, c.make, c.model].filter(Boolean).join(' ') || null;
  }
  const on = new Map();
  for (const c of list) for (const p of c.plates) on.set(p.plate, [...(on.get(p.plate) || []), { c, p }]);
  /** The car a plate was on that day. A day outside every window of a plate
      only one car ever carried is still that car's: the window is when we
      learnt of it, not proof it was somebody else's. */
  const carOn = (plate, day) => {
    const l = on.get(plate); if (!l) return null;
    const hit = l.find(({ p }) => (!p.from || p.from <= day) && (!p.to || p.to >= day));
    if (hit) return hit.c;
    const owners = new Set(l.map((x) => x.c));
    return owners.size === 1 ? l[0].c : null;
  };
  /** The car a person means by a plate: the one on it now, or the last one. */
  const carNamed = (plate) => { const l = on.get(plate); if (!l) return null; return (l.find(({ p }) => !p.to) || [...l].sort((a, b) => String(a.p.to).localeCompare(String(b.p.to))).at(-1)).c; };
  return { cars: list.filter((c) => !fleet || c.fleet_id === fleet).sort((a, b) => (a.plate < b.plate ? -1 : 1)), carOn, carNamed };
}

/** The plate a car carried on a day: what a bill for those days is written on.
    Before its first plate and after its last, the nearest one. */
export const plateOn = (c, day) => (c.plates.find((p) => (!p.from || p.from <= day) && (!p.to || p.to >= day)) || (c.plates[0]?.from > day ? c.plates[0] : null) || { plate: c.plate }).plate;

/** The worker's hour: one transaction, and what it could not settle logged. */
export async function carFileTick(tx, log = null) {
  const r = await tx((tq) => syncCars(tq));
  if (log && (r.added || r.plates || r.joined || r.questions.length)) log.info('car_file', 'cars and plates brought up to date', { added: r.added, plates: r.plates, joined: r.joined, questions: r.questions.length });
  return r;
}

/** Two person records are one: the handovers and the licence exceptions follow
    (sql/schema_v167.sql, v168). A handover between the two was a car given to
    the man who had it, so it is taken back and says why. `gone`: the ids that
    go away. */
export async function followCarFold(q, keep, gone) {
  await q(`UPDATE car_handover SET undone_by = 'the app', undone_at = clock_timestamp(), undone_why = 'Both drivers are one person, so the car did not change hands.'
      WHERE undone_at IS NULL AND from_person = ANY($1::bigint[]) AND to_person = ANY($1::bigint[])`, [[keep, ...gone]]);
  await q(`UPDATE car_handover SET from_person = $1 WHERE from_person = ANY($2::bigint[])`, [keep, gone]);
  await q(`UPDATE car_handover SET to_person = $1 WHERE to_person = ANY($2::bigint[])`, [keep, gone]);
  await q(`UPDATE paper_exception SET person_id = $1 WHERE person_id = ANY($2::bigint[])`, [keep, gone]);
}

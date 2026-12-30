/* WHAT THE APP KNOWS OF ONE CAR AT ONE MINUTE: who had it, where it stands, its
   kilometers and a Tesla's battery, each with where it was read.
   ─────────────────────────────────────────────────────────────────────────
   FIX-STATUS OPSDAY, 2026-12-30. "Who has this car?" was two pages and a call: the
   car's own page for the last booking, the live list for the place. A handover
   was typed from nothing beside a car whose last driver, kilometers and battery
   were all on record, and an accident asked for a driver the bookings name.
   One answer for the three: the search box, the handover form (now) and the
   accident form (at the minute it happened).

   WHO is never worked out a second time here. At a past minute it is the answer
   a fine gets (src/toll_match.js whoHadCar): the handover, the booking that was
   running, the same driver before and after. Now, with nothing after now to look
   at, it is the open handover, else the driver of the last booking, and which of
   the two is said. The last booking says who had the car then, so it is likely
   and never sure.

   A FIGURE IS GIVEN WITH ITS SOURCE AND ITS AGE, or it is not given. The
   kilometers are the CABMAN tracker's counter within a day of the minute asked
   for, else the last number a person typed and what was driven since, marked
   "about". A form fills in what is not marked "about"; the rest it says beside
   the box and leaves to be read off the car. */
import { normPlate } from '../src/config.js';
import { whoHadCar } from '../src/toll_match.js';
import { garagePlatesSql, garageOdometerSql } from './garage_sql.js';
import { NEWEST_POSITION } from './telemetry_sql.js';
import { placeAtArea } from './place_sql.js';
import { drivenSince } from './upkeep_service.js';
import { dubaiIso } from '../src/util.js';
import { CURRENT_CTE, LEFT_US } from '../src/driver_category.js';

const dubaiStamp = (t) => { const d = new Date(new Date(t).getTime() + 4 * 36e5).toISOString(); return `${d.slice(0, 10)} ${d.slice(11, 16)}`; };

const clock = (c) => `to_char(${c} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI')`;
const PLATFORM = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'hotel' };
const SURE = { strong: 'sure', suggested: 'likely', choose: 'more than one is possible', nobody: 'not known' };
/* The VIN joins a Tesla to its plate here and is never sent. */
const PLATE_VIN = `SELECT upper(btrim(c.vin)) AS vin FROM (${garagePlatesSql}) c WHERE c.plate = $1 AND c.vin IS NOT NULL`;

/** The car by any of its plates, in the fleets the reader has. */
export async function carByPlate(q, raw, fleet = null) {
  const plate = normPlate(String(raw || '')); if (!plate) return null;
  const [c] = await q(`SELECT plate, fleet_id, make, model FROM (${garagePlatesSql}) c WHERE plate = $1 AND ($2::text IS NULL OR fleet_id = $2)`, [plate, fleet]);
  return c || null;
}

/* At a minute, or now. A handover stands until the next one, in the past as much
   as today: src/toll_match.js reads handovers from a view `car_held` that no
   schema has made (found 2026-12-30), so a car signed for on Monday and hit on
   Tuesday had "nobody had a booking on this car that day". The handover is asked
   here first; where a booking after it says otherwise the bookings answer. */
async function lastTold(q, plate, at = null) {
  const [h] = await q(`SELECT h.to_person::int AS person_id, d.full_name AS name, ${clock('h.at')} AS since FROM car_handover h LEFT JOIN driver d ON d.id = h.to_person
      WHERE h.plate = $1 AND h.undone_at IS NULL AND h.at <= coalesce($2::timestamptz, now()) ORDER BY h.at DESC, h.id DESC LIMIT 1`, [plate, at]);
  const [b] = await q(`SELECT t.platform, coalesce(d.full_name, t.driver_name) AS name, p.driver_id::int AS person_id, ${clock('t.requested_at')} AS since, ${clock('coalesce(t.ended_at, t.requested_at + make_interval(secs => t.duration_s))')} AS until
      FROM trip t LEFT JOIN driver_platform_id p ON p.platform = t.platform AND p.external_id = t.driver_ext_id AND p.detached_at IS NULL LEFT JOIN driver d ON d.id = p.driver_id
     WHERE t.plate = $1 AND t.platform <> 'fms' AND (coalesce(btrim(t.driver_ext_id), '') <> '' OR coalesce(btrim(t.driver_name), '') <> '') AND t.requested_at <= coalesce($2::timestamptz, now())
     ORDER BY t.requested_at DESC LIMIT 1`, [plate, at]);
  const from = b ? { ...b, how: `the last booking, ${PLATFORM[b.platform] || b.platform}` } : null;
  /* A later booking by another driver says somebody forgot to write a handover,
     and the page says both. */
  const but = h ? { but: `The last handover, ${h.since}, says ${h.person_id == null ? 'the office' : h.name}. A booking after it names another driver.` } : {};
  /* Two unknowns are not one driver: a booking by an account nobody has joined
     to a driver, after the car was given back, read "the office has it". */
  if (h && (!from || from.since <= h.since || (from.person_id != null && from.person_id === h.person_id))) {
    if (h.person_id == null) return { strength: 'strong', person_id: null, name: null, office: true, since: h.since, how: 'given back to the office at the last handover', candidates: [] };
    return { strength: 'strong', person_id: h.person_id, name: h.name, office: false, since: h.since, how: 'signed for it at the last handover', candidates: [] };
  }
  if (at) return { none: true, ...but };
  if (from) return { strength: 'suggested', person_id: from.person_id, name: from.name, office: false, since: from.since, until: from.until, how: from.how, candidates: [], ...but };
  return { strength: 'nobody', person_id: null, name: null, office: false, since: null, how: 'no handover and no booking names a driver', candidates: [] };
}

async function whoAt(q, plate, at) {
  const told = await lastTold(q, plate, at); if (!told.none) return told;
  const w = await whoHadCar(q, { plate, at });
  return { ...(told.but ? { but: told.but } : {}), strength: w.strength, person_id: w.person_id == null ? null : Number(w.person_id), name: w.name, office: false, since: null, how: w.how,
    candidates: (w.candidates || []).filter((c) => c.person_id != null).map((c) => ({ person_id: Number(c.person_id), name: c.name, bookings: c.bookings, first: c.first, last: c.last })) };
}

/* The tracker's counter within a day before the minute (CABMAN's alone: what FMS
   counts is not documented, api/garage_sql.js), else what a person last typed. */
async function kilometers(q, plate, at, today) {
  const seen = at || new Date().toISOString();
  const [c] = await q(garageOdometerSql, [plate, seen]);
  /* With its own minute: a form that fills this in says how old it is. */
  if (c?.km) return { km: Math.round(Number(c.km)), about: false, from: 'the CABMAN tracker', source: 'cabman', at: dubaiStamp(c.at), age_min: Math.max(0, Math.round((Date.parse(seen) - new Date(c.at).getTime()) / 6e4)) };
  if (at) return null;
  const [k] = await q(`SELECT km::float AS km, to_char(day, 'YYYY-MM-DD') AS day, how FROM (
        SELECT km, on_day AS day, CASE WHEN source IS NULL THEN 'the monthly reading' ELSE 'the monthly reading, from its tracker' END AS how, id FROM car_km WHERE plate = $1 AND undone_at IS NULL
        UNION ALL SELECT km, (at AT TIME ZONE 'Asia/Dubai')::date, 'the last handover', id FROM car_handover WHERE plate = $1 AND km > 0 AND undone_at IS NULL
        UNION ALL SELECT coalesce(km_out, km_in), (coalesce(back_at, in_at) AT TIME ZONE 'Asia/Dubai')::date, 'the last garage visit', id FROM garage_visit WHERE plate = $1 AND voided_at IS NULL AND NOT history_undated AND coalesce(km_out, km_in) > 0 AND coalesce(back_at, in_at) IS NOT NULL
          AND CASE WHEN km_out IS NOT NULL THEN km_out_from ELSE km_in_from END = 'typed') x ORDER BY day DESC, id DESC LIMIT 1`, [plate]);
  if (!k) return null;
  const next = new Date(Date.parse(`${k.day}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
  const more = (await drivenSince(q, [{ key: 'x', plate, a: next, z: today }])).get('x');
  return { km: Math.round(k.km + (more?.km || 0)), about: k.day < today, from: k.how, at: k.day, read: k.km };
}

export async function carKnown(q, { plate, fleet = null, at = null }) {
  const car = await carByPlate(q, plate, fleet); if (!car) return null; const today = dubaiIso();
  const [who, place, battery, km] = await Promise.all([
    at ? whoAt(q, car.plate, at) : lastTold(q, car.plate),
    at ? [] : q(`SELECT t.source, ${clock('t.captured_at')} AS at, round(extract(epoch FROM now() - t.captured_at) / 60)::int AS age_min, ${placeAtArea('t.lat', 't.lng')} AS place, t.lat::float AS lat, t.lng::float AS lng
        FROM ${NEWEST_POSITION('$1')} t`, [car.plate]),
    at ? [] : q(`SELECT x.battery_level::float AS level, ${clock('x.read_at')} AS at, round(extract(epoch FROM now() - x.read_at) / 60)::int AS age_min FROM tesla_reading x WHERE upper(btrim(x.vin)) IN (${PLATE_VIN}) AND x.battery_level IS NOT NULL ORDER BY x.read_at DESC LIMIT 1`, [car.plate]),
    kilometers(q, car.plate, at, today),
  ]);
  const p = place[0] || null; const b = battery[0] || null;
  /* "Has it" is not said of somebody who works here no more. */
  if (!at && who.person_id != null) { const [l] = await q(`WITH t AS (SELECT $1::date AS today), ${CURRENT_CTE} SELECT ${LEFT_US} AS yes FROM cur LEFT JOIN canc ON canc.person_id = cur.person_id WHERE cur.person_id = $2::bigint`, [today, who.person_id]); if (l?.yes) who.left_us = true; }
  return { plate: car.plate, fleet_id: car.fleet_id, car: [car.make, car.model].filter(Boolean).join(' ') || null, at: at || null,
    who: { ...who, sure: SURE[who.strength] },
    place: p ? { name: p.place?.area || null, lat: p.lat, lng: p.lng, at: p.at, age_min: p.age_min, from: p.source === 'cabman' ? 'CABMAN' : p.source === 'fms' ? 'FMS' : p.source } : null,
    km, battery: b ? { level: Math.round(b.level), at: b.at, age_min: b.age_min, from: 'the car itself (Tesla)' } : null };
}

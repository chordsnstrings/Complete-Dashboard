/* HANDING A CAR OVER: who gave which car to whom, when, and in what state.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; docs/COMPANY-SYSTEM-PLAN.md 2.2 (V11, V12) and
   4.3; sql/schema_v168.sql; mockup new-handover, 2026-12-25.

   WHY. Every fine, toll and unauthorized trip asks one thing first: who had the
   car at that minute. Until now the only witness was the bookings, and a car
   that changed hands between two of them had two possible drivers. A handover
   says it outright, so attributionJoin (api/unauthorized_sql.js) puts it above
   every booking rule. Nothing here works that answer out a second time.

   WHAT IS WRITTEN IS WHAT WAS SEEN: the moment, the two people, the kilometres,
   the battery, pictures and marks. A mark is NEW when nobody wrote it down
   before; who bears a new one is decided later by a named person, and what it
   costs comes from the repair's own bill, never from here.

   SIGNATURES are pictures in the store the cash hand-ins use. A handover
   without both is saved with the reason, and the page says it is not signed. */
import { no, missing, clash, text, reason, id, blank } from './cost_routes.js';
import { attributionJoin, ATTRIBUTION_COLS } from './unauthorized_sql.js';
import { occCountsOnce } from './occupancy_sql.js';
import { dubaiIso } from '../src/util.js';
import { COMPLETED_SQL } from './income_sql.js';

const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const local = (c) => `(${c} AT TIME ZONE 'Asia/Dubai')`;
export const SIDES = Object.freeze([['front', 'Front'], ['back', 'Back'], ['left', 'Left side'], ['right', 'Right side'], ['inside', 'Inside']]);
export const BEARS = Object.freeze({ company: 'The company', driver: 'The driver', insurer: 'The insurance company' });
const OFFICE = 'the office';

/** Handovers, newest first, as every page reads them. One car's are asked for by
    the CAR: a plate that moved carries two cars' handovers, and by plate the
    second car's page showed the first one's (review, 2026-12-25). */
export async function handoversOf(q, { cars = null, fleet = null, from = null, to = null, hid = null, limit = 200, taken = false } = {}) {
  const rows = await q(`SELECT h.id::int AS id, h.car_id::int AS car_id, h.plate, h.fleet_id, h.at, ${ymd(local('h.at'))} AS day, to_char(${local('h.at')}, 'HH24:MI') AS time, h.from_person::int AS from_person, f.full_name AS from_name, h.to_person::int AS to_person, t.full_name AS to_name,
        h.place, h.km::float AS km, h.km_from, h.battery, h.photos, h.from_signed, h.to_signed, h.unsigned_why, h.note, h.entered_by, ${ymd(local('h.entered_at'))} AS entered_on, h.undone_by, h.undone_why, ${ymd(local('h.undone_at'))} AS undone_on,
        (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'spot', m.spot, 'what', m.what, 'is_new', m.is_new, 'photo_sha', m.photo_sha, 'bears', m.bears, 'decided_by', m.decided_by, 'decided_on', ${ymd(local('m.decided_at'))}, 'decision_why', m.decision_why) ORDER BY m.id), '[]'::jsonb) FROM car_handover_mark m WHERE m.handover_id = h.id) AS marks
      FROM car_handover h LEFT JOIN driver f ON f.id = h.from_person LEFT JOIN driver t ON t.id = h.to_person
     WHERE ($1::bigint[] IS NULL OR h.car_id = ANY($1)) AND ($2::text IS NULL OR h.fleet_id = $2) AND ($3::date IS NULL OR ${local('h.at')}::date >= $3) AND ($4::date IS NULL OR ${local('h.at')}::date <= $4) AND ($5::bigint IS NULL OR h.id = $5)
       AND ($6 OR h.undone_at IS NULL) ORDER BY h.at DESC, h.id DESC LIMIT ${Number(limit)}`, [cars, fleet, from, to, hid, taken || hid != null]);
  return rows.map((r) => {
    const a = r.from_person ? r.from_name || `driver ${r.from_person}` : OFFICE; const b = r.to_person ? r.to_name || `driver ${r.to_person}` : OFFICE;
    const news = r.marks.filter((m) => m.is_new);
    return { ...r, from_name: a, to_name: b, signed: !!(r.from_signed || !r.from_person) && !!(r.to_signed || !r.to_person), new_marks: news.length, undecided: news.filter((m) => !m.bears).length,
      sentence: `${a === OFFICE ? 'The office' : a} to ${b}` };
  });
}

export function handoverRoutes(app, { q, hands, carFor, start, fleetOf }) {
  const { read, write, proof } = hands;
  const personOf = async (tq, v, what) => {
    if (blank(v)) return null;
    const [p] = await tq(`SELECT id::int AS id, full_name AS name FROM driver WHERE id = $1::bigint`, [id(v, what)]);
    if (!p) missing(`${what} is not on our records.`);
    return { id: p.id, name: p.name || `driver ${p.id}` };
  };
  const picture = async (tq, sha, dry) => (blank(sha) ? null : (await proof(tq, { needs_proof: false, label: 'A handover' }, { receipt_sha: sha }, dry)).sha);

  /* Who took bookings on the car after the handover, before the next one: a
     handover says the car is with one driver, and a booking by another says
     something is wrong. Said, never settled here. */
  const otherBookings = (tq, h) => tq(`WITH nx AS (SELECT min(at) AS at FROM car_handover WHERE car_id = $5 AND undone_at IS NULL AND at > $2::timestamptz AND id <> $4)
      SELECT coalesce(d.full_name, max(t.driver_name), 'a driver not named') AS name, p.driver_id::int AS person_id, count(*)::int AS bookings, ${ymd(local('min(t.requested_at)'))} AS day, to_char(${local('min(t.requested_at)')}, 'HH24:MI') AS time
        FROM trip t LEFT JOIN driver_platform_id p ON p.platform = t.platform AND p.external_id = t.driver_ext_id AND p.detached_at IS NULL LEFT JOIN driver d ON d.id = p.driver_id
       WHERE t.plate = $1 AND ${COMPLETED_SQL('t.status')} AND t.platform <> 'fms' AND t.requested_at > $2::timestamptz AND t.requested_at < coalesce((SELECT at FROM nx), $2::timestamptz + interval '36 hours') AND t.requested_at < $2::timestamptz + interval '36 hours'
         AND p.driver_id IS DISTINCT FROM $3::bigint GROUP BY p.driver_id, d.full_name, CASE WHEN p.driver_id IS NULL THEN t.driver_ext_id END ORDER BY 3 DESC`, [h.plate, h.at, h.to_person, h.id ?? 0, h.car_id]);

  /* A HANDOVER TYPED LATE CHANGES WHO IS NAMED ON DAYS ALREADY READ. The answer
     is worked out live, so a handover written today for last month names its
     man on every journey after it, and the form said only what happens "from"
     that minute (review, 2026-12-25). Both answers are asked for, before and
     after the row goes in, and the difference is said before anybody saves. A
     case already opened keeps the name it opened with (src/unbooked_cases.js). */
  const namedSince = (tq, plate, at) => tq(`SELECT to_char(${local('o.started_at')}, 'YYYY-MM-DD HH24:MI') AS at, attribution_responsible AS who FROM (SELECT o.started_at, ${ATTRIBUTION_COLS} FROM occupancy_segment o ${attributionJoin('o')}
      WHERE o.plate = $1 AND o.verdict = 'unauthorized' AND o.started_at >= $2::timestamptz AND ${occCountsOnce('o')}) o ORDER BY 1`, [plate, at]);

  app.get('/api/cars/handovers', read(async (req) => {
    const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
    const rows = await handoversOf(q, { fleet: fleetOf(req), from: day(req.query.from), to: day(req.query.to) });
    const [n] = await q(`SELECT count(*)::int AS n, ${ymd(local('min(at)'))} AS first FROM car_handover WHERE undone_at IS NULL AND ($1::text IS NULL OR fleet_id = $1)`, [fleetOf(req)]);
    return { rows, ever: n.n, first: n.first };
  }));
  app.get('/api/cars/handover', read(async (req) => {
    const [h] = await handoversOf(q, { hid: id(req.query.id, 'That handover'), fleet: fleetOf(req) }); if (!h) missing('There is no such handover.');
    const all = await handoversOf(q, { cars: [h.car_id], limit: 500 }); const at = new Date(h.at).getTime();
    const later = all.filter((x) => new Date(x.at).getTime() > at).at(-1) || null; const before = all.find((x) => new Date(x.at).getTime() < at) || null;
    return { ...h, sides: SIDES.map(([key, label]) => ({ key, label, sha: h.photos?.[key] || null })), bears: Object.entries(BEARS).map(([code, label]) => ({ code, label })), later: later && { id: later.id, day: later.day, time: later.time, sentence: later.sentence }, before: before && { id: before.id, day: before.day, time: before.time, sentence: before.sentence, km: before.km },
      driven: before?.km != null && h.km != null && h.km >= before.km ? Math.round(h.km - before.km) : null, other_bookings: h.undone_by ? [] : await otherBookings(q, h) };
  }));

  app.post('/api/cars/handover', write(async (tq, b, by, { dry, fleet }) => {
    await start(tq);
    const c = await carFor(tq, b.plate, fleet);
    const on = String(b.day || '').trim(); const hm = String(b.time || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(`${on}T00:00:00Z`))) no('Type the date of the handover.');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hm)) no('Type the time of the handover, like 14:05.');
    const at = new Date(`${on}T${hm}:00+04:00`);
    if (at.getTime() > Date.now() + 60e3) no('The handover is in the future.');
    const plate = (c.plates.find((p) => (!p.from || p.from <= on) && (!p.to || p.to >= on)) || { plate: c.plate }).plate;
    const from = await personOf(tq, b.from_person, 'The driver who gives it'); const to = await personOf(tq, b.to_person, 'The driver who takes it');
    if (!from && !to) no('Choose the driver who gives the car, the driver who takes it, or both. Leave one empty for the office.');
    if (from && to && from.id === to.id) no('The car is given and taken by the same driver. Check the two names.');
    const km = blank(b.km) ? null : Number(String(b.km).replace(/,/g, '')); if (km != null && !(km >= 0 && km <= 2000000)) no('The km must be a number, as the car shows them.');
    /* Filled in by the app from this tracker and changed by nobody: it is the
       tracker's word, and is never held against the tracker as a person's (api/km_trackers.js). */
    const kmFrom = km != null && ['cabman', 'fms'].includes(b.km_from) ? b.km_from : null;
    const battery = blank(b.battery) ? null : Number(b.battery); if (battery != null && !(Number.isInteger(battery) && battery >= 0 && battery <= 100)) no('The battery is a whole number from 0 to 100.');
    const all = await handoversOf(tq, { cars: [c.id], limit: 500 });
    const twin = all.find((x) => new Date(x.at).getTime() === at.getTime()); if (twin) clash(`A handover of ${c.plate} at that minute is already recorded: ${twin.sentence}.`, { duplicate_of: twin.id });
    const before = all.find((x) => new Date(x.at) < at) || null; const after = all.filter((x) => new Date(x.at) > at).at(-1) || null;
    const fs = await picture(tq, b.from_signed, dry); const ts = await picture(tq, b.to_signed, dry);
    const short = [from && !fs ? from.name : null, to && !ts ? to.name : null].filter(Boolean);
    const why = short.length ? reason(b.unsigned_why, `${short.join(' and ')} did not sign. Say why, in a few words.`) : null;
    const photos = {}; for (const [k, label] of SIDES) { const sha = await picture(tq, b.photos?.[k], dry); if (sha) { if (Object.values(photos).includes(sha)) no(`The picture under ${label} is the same as another one. Take it again.`); photos[k] = sha; } }
    const marks = (Array.isArray(b.marks) ? b.marks : []).filter((m) => m && (!blank(m.spot) || !blank(m.what)));
    if (marks.length > 40) no('That is more than 40 marks. Write the main ones.');
    const late = on < dubaiIso(); const was = late ? await namedSince(tq, plate, at.toISOString()) : [];
    const [row] = await tq(`INSERT INTO car_handover (car_id, plate, fleet_id, at, from_person, to_person, place, km, battery, photos, from_signed, to_signed, unsigned_why, note, entered_by, km_from) VALUES ($1,$2,$3,$4::timestamptz,$5,$6,$7,$8::numeric,$9,$10::jsonb,$11,$12,$13,$14,$15,$16) RETURNING id::int AS id`,
      [c.id, plate, c.fleet_id, at.toISOString(), from?.id ?? null, to?.id ?? null, text(b.place, 'The place', 120), km, battery, JSON.stringify(photos), fs, ts, why, text(b.note, 'The note'), by, kmFrom]);
    let fresh = 0;
    for (const m of marks) {
      const spot = text(m.spot, 'Where the mark is', 80); const what = text(m.what, 'What the mark is', 200); if (!spot || !what) no('Say where each mark is and what it is.');
      if (m.is_new) fresh += 1;
      await tq(`INSERT INTO car_handover_mark (handover_id, fleet_id, spot, what, is_new, photo_sha) VALUES ($1,$2,$3,$4,$5,$6)`, [row.id, c.fleet_id, spot, what, m.is_new === true, await picture(tq, m.photo_sha, dry)]);
    }
    const other = await otherBookings(tq, { plate, car_id: c.id, at: at.toISOString(), to_person: to?.id ?? null, id: row.id });
    const now = late ? await namedSince(tq, plate, at.toISOString()) : []; const moved = now.filter((x, i) => was[i]?.who !== x.who);
    const checks = [
      ...(moved.length ? [{ ok: false, text: `It is written down late. ${moved.length} ${moved.length === 1 ? 'trip' : 'trips'} with no booking since then ${moved.length === 1 ? 'is' : 'are'} put to ${to ? to.name : 'nobody'} now, and not to who the bookings named. A case already opened keeps the name it has.` }] : []),
      ...(before ? [before.to_person === (from?.id ?? null) ? { ok: true, text: `The last handover gave it to ${before.to_name}, on ${before.day} at ${before.time}.` } : { ok: false, text: `The last handover gave it to ${before.to_name}, on ${before.day} at ${before.time}, and this one says it comes from ${from?.name || OFFICE}.` }] : [{ ok: true, text: 'It is the first handover recorded for this car.' }]),
      ...(after ? [{ ok: false, text: `A later handover is already recorded, on ${after.day} at ${after.time}: ${after.sentence}. This one counts up to that moment.` }] : []),
      ...(before?.km != null && km != null ? [km >= before.km ? { ok: true, text: `${Math.round(km - before.km).toLocaleString('en-US')} km since the last handover.` } : { ok: false, text: `The car showed ${before.km.toLocaleString('en-US')} km at the last handover, more than now. Check the number.` }] : []),
      ...(other.length ? [{ ok: false, text: `${other[0].name} took ${other[0].bookings} ${other[0].bookings === 1 ? 'booking' : 'bookings'} on this car after that moment, from ${other[0].day} ${other[0].time}. Check the time or the name.` }] : [{ ok: true, text: 'No other driver took a booking on it after that moment.' }]),
      ...(why ? [{ ok: false, text: `Not signed by ${short.join(' and ')}: ${why}` }] : [{ ok: true, text: 'Everybody signed.' }]),
      ...(Object.keys(photos).length ? [] : [{ ok: false, text: 'There is no picture of the car.' }]),
      ...(fresh ? [{ ok: false, text: `${fresh} new ${fresh === 1 ? 'mark' : 'marks'}. Who bears ${fresh === 1 ? 'it' : 'them'} is decided on the handover\u2019s page.` }] : [])];
    return { id: dry ? null : row.id, plate, checks, sentence: `${from ? from.name : 'The office'} to ${to ? to.name : OFFICE}: car ${plate}, ${on} at ${hm}.`,
      from_now: [to ? `From ${hm} on ${on}, a trip with no booking on ${plate} is asked of ${to.name} first.` : `From ${hm} on ${on} the car is with the office: a trip with no booking has no driver to ask.`, 'What was already decided for the days before does not change.'] };
  }));

  app.post('/api/cars/handover/decide', write(async (tq, b, by, { fleet }) => {
    await start(tq);
    const [m] = await tq(`SELECT m.id, m.is_new, m.bears, m.spot, m.what, h.entered_by, h.undone_at FROM car_handover_mark m JOIN car_handover h ON h.id = m.handover_id WHERE m.id = $1::bigint AND ($2::text IS NULL OR m.fleet_id = $2) FOR UPDATE OF m`, [id(b.id, 'That mark'), fleet]);
    if (!m || m.undone_at) missing('There is no such mark.'); if (!m.is_new) no('That mark was there before, so nobody pays for it now.'); if (m.bears) clash('Somebody already decided that.');
    const who = String(b.bears || ''); if (!BEARS[who]) no('Say who bears it: the company, the driver or the insurance company.');
    const why = reason(b.why);
    await tq(`UPDATE car_handover_mark SET bears = $2, decided_by = $3, decided_at = now(), decision_why = $4 WHERE id = $1`, [m.id, who, by, why]);
    return { sentence: `${m.spot}, ${m.what}: ${BEARS[who].toLowerCase()} bears it. What it costs comes from the repair\u2019s own bill${who === 'driver' ? ', where a second person decides that the driver pays it' : ''}.` };
  }));
}

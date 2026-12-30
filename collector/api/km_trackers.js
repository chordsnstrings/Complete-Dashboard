/* A TRACKER'S COUNTER HELD AGAINST THE DASHBOARD, AND WHAT MAY BE ACCEPTED.
   ─────────────────────────────────────────────────────────────────────────
   FIX-STATUS OPSDAY, 2026-12-30; sql/schema_v198.sql; the page is Service due,
   Kilometers. 139 cars are read and typed every month. Measured on production
   that day: 50 cars carry a CABMAN counter and 85 an FMS one, 33 and 67 of them
   had counted within a day, and NOT ONE car had a reading a person typed. So
   nothing could yet say whether either counter is what the dashboard shows.

   WHY NOT SIMPLY TAKE THEM. A counter starts at what somebody set it to when the
   box was fitted and adds what the box measured. Where the two trackers sat in
   the same car they disagreed by thousands (api/upkeep_service.js), and what FMS
   counts is documented nowhere. A service rule subtracts two readings: a counter
   that is 3,000 km off makes a car late, or hides that it is.

   FIRST COMPARE, THEN ACCEPT.
   · Each car a person read is held against the counter of that same time. A
     reading typed on a day was taken at some minute of it, so the counter may
     stand anywhere between the last count before that day and the first one after
     the reading was typed. A reading inside that stretch, or within 50 km of
     it, agrees. A handover and a garage visit carry their minute.
   · A difference that driving can explain, because the tracker was silent on one
     side, proves nothing and is not counted.
   · Once ten different cars agree, and no more than one in ten of those compared
     disagrees, that source's counters are offered. One tracker fitted wrong does
     not shut out eighty right ones; that car itself is never offered.
   · A reading accepted from a tracker, a number the app filled into a handover and
     a counter written on a garage visit are the tracker's own words and are never
     part of the comparison: it would agree with itself.

   WHAT IS OFFERED: a car not read this month whose counter is under a day old, is
   not below its last reading, is no further on than a car can drive, and did not
   jump in the week before. Everything else is typed as always, and says why. */
import { readCars } from '../src/car_file.js';
import { readings, daysFrom } from './upkeep_service.js';

export const NEED = 10; export const WITHIN = 50; export const FRESH_H = 24;
/* More than a car in two shifts drives in a day (api/upkeep_routes.js). */
export const A_DAY = 800;
/* A day on which the counter ran further than this says too little about one minute of it. */
const WIDE = 400;
/* A person's reading older than this is not held against a counter: telemetry is
   thinned to the first and the last count of a day (src/data_retention.js). */
const BACK_DAYS = 62;
export const TRACKERS = Object.freeze({ cabman: 'CABMAN', fms: 'FMS' });
const HUMAN = new Set(['typed', 'garage', 'handover']);
const DAY = 864e5; const km0 = (n) => `${Math.round(Number(n)).toLocaleString('en-US')} km`;
const num = (v) => (v == null ? null : Number(v));

/** One reading against the counts around it. `lo` the last count before the time
    it may have been taken, `hi` the first one after it, `first` and `last` the
    counts within it. Pure, so a test can hold it to numbers.
    { verdict: 'agree' | 'differ' | 'unclear' | null, apart, counted } */
export function heldAgainst(km, { lo = null, hi = null, first = null, last = null }) {
  const L = lo ?? first ?? hi; const H = hi ?? last ?? lo; if (L == null || H == null) return { verdict: null, apart: null, counted: null };
  if (H < L) return { verdict: 'unclear', apart: null, counted: L };
  if (km >= L - WITHIN && km <= H + WITHIN) return { verdict: H - L > WIDE ? 'unclear' : 'agree', apart: Math.round(Math.max(0, L - km, km - H)), counted: Math.round(km < L ? L : km > H ? H : km) };
  /* Below the lowest count, or above the highest. With nothing counted on that
     side the car may have driven the difference before the tracker spoke. */
  const below = km < L; const apart = Math.round(below ? L - km : km - H); const sure = below ? lo != null : hi != null;
  return { verdict: sure || apart > A_DAY ? 'differ' : 'unclear', apart, counted: Math.round(below ? L : H) };
}

/* Four counts a reading, each one step in the index telemetry_snapshot has on
   (source, plate, captured_at). */
const near = (where, dir) => `(SELECT t.odometer::float AS km FROM telemetry_snapshot t WHERE t.plate = a.plate AND t.source = a.source AND t.odometer > 0 AND t.odometer < 2000000 AND ${where} ORDER BY t.captured_at ${dir} LIMIT 1)`;
const AROUND_SQL = `SELECT a.key, ${near(`t.captured_at <= a.f AND t.captured_at > a.f - interval '24 hours'`, 'DESC')} AS lo, ${near(`t.captured_at >= a.z AND t.captured_at < a.z + interval '24 hours'`, 'ASC')} AS hi,
    ${near('t.captured_at > a.f AND t.captured_at < a.z', 'ASC')} AS first, ${near('t.captured_at > a.f AND t.captured_at < a.z', 'DESC')} AS last
  FROM unnest($1::text[], $2::text[], $3::text[], $4::timestamptz[], $5::timestamptz[]) AS a(key, plate, source, f, z)`;
/* The newest count of each car, and the one a week before it. The time travels to
   the microsecond: it names the row again when the reading is accepted. */
const NEWEST_SQL = `SELECT a.plate, a.source, k.km, k.at, to_char(k.captured_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS day, to_char(k.captured_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS said_at, round(extract(epoch FROM now() - k.captured_at) / 60)::int AS age_min, w.km AS week_km, extract(epoch FROM k.captured_at - w.captured_at)::float / 86400 AS week_days
  FROM unnest($1::text[], $2::text[]) AS a(plate, source)
  JOIN LATERAL (SELECT t.odometer::float AS km, t.captured_at, to_char(t.captured_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at FROM telemetry_snapshot t WHERE t.plate = a.plate AND t.source = a.source AND t.odometer > 0 AND t.odometer < 2000000 AND t.captured_at <= now() AND t.captured_at > now() - interval '40 days' ORDER BY t.captured_at DESC LIMIT 1) k ON true
  LEFT JOIN LATERAL (SELECT t.odometer::float AS km, t.captured_at FROM telemetry_snapshot t WHERE t.plate = a.plate AND t.source = a.source AND t.odometer > 0 AND t.odometer < 2000000 AND t.captured_at <= k.captured_at - interval '6 days' AND t.captured_at > k.captured_at - interval '14 days' ORDER BY t.captured_at DESC LIMIT 1) w ON true`;

/** The stretch of time in which a person can have read the number. */
const windowOf = (r) => {
  if (r.at) { const t = new Date(r.at).getTime(); return [t, t]; }
  const a = Date.parse(`${r.day}T00:00:00+04:00`); const end = a + DAY; const typed = r.entered_at ? new Date(r.entered_at).getTime() : end;
  return [a, typed > a && typed < end ? typed : end];
};

/** Everything the page shows and the save checks: each tracker's comparison, the
    cars whose counter may be accepted now, and why the others are typed. */
export async function trackerState(q, { today, fleet = null }) {
  const [{ cars, carOn, carNamed }, all] = await Promise.all([readCars(q), readings(q)]);
  const mine = cars.filter((c) => !c.end); const month = today.slice(0, 7); const codes = Object.keys(TRACKERS); const by = new Map(mine.map((c) => [c, []]));
  for (const r of all) { if (r.how === 'tracker' || r.day > today) continue; const c = (r.car_id != null ? mine.find((x) => x.id === r.car_id) : null) || carOn(r.plate, r.day) || carNamed(r.plate); by.get(c)?.push(r); }

  /* ── the comparison: the newest reading of each car that can be held ── */
  const since = new Date(Date.parse(`${today}T12:00:00Z`) - BACK_DAYS * DAY).toISOString().slice(0, 10); const asked = []; const ask = [[], [], [], [], []];
  for (const [c, l] of by) for (const [i, r] of l.filter((x) => HUMAN.has(x.how) && x.day >= since).slice(0, 4).entries()) for (const s of codes) { const [f, z] = windowOf(r); const key = `${asked.length}`; asked.push({ c, r, s, i }); [key, r.plate, s, new Date(f).toISOString(), new Date(z).toISOString()].forEach((v, k) => ask[k].push(v)); }
  const around = new Map(asked.length ? (await q(AROUND_SQL, ask)).map((r) => [r.key, r]) : []); const held = Object.fromEntries(codes.map((s) => [s, new Map()]));
  asked.forEach((x, k) => { const a = around.get(`${k}`); const v = heldAgainst(x.r.km, { lo: num(a?.lo), hi: num(a?.hi), first: num(a?.first), last: num(a?.last) }); if (!v.verdict) return; const had = held[x.s].get(x.c); if (!had || (had.verdict === 'unclear' && v.verdict !== 'unclear')) held[x.s].set(x.c, { ...v, plate: x.c.plate, name: x.c.name, fleet_id: x.c.fleet_id, day: x.r.day, how: x.r.how, km: x.r.km }); });

  /* ── the counters as they stand ── */
  const plates = mine.flatMap((c) => codes.map((s) => [c.plate, s])); const newest = new Map((await q(NEWEST_SQL, [plates.map((x) => x[0]), plates.map((x) => x[1])])).map((r) => [`${r.plate}|${r.source}`, r]));
  const freshOf = (c, s) => { const n = newest.get(`${c.plate}|${s}`); return n && n.age_min <= FRESH_H * 60 ? n : null; };
  const sources = codes.map((s) => {
    const l = [...held[s].values()]; const n = (v) => l.filter((x) => x.verdict === v).length; const agree = n('agree'); const differ = n('differ'); const compared = agree + differ; const open = agree >= NEED && differ * 10 <= compared;
    const of = mine.filter((c) => !fleet || c.fleet_id === fleet); const show = (v) => l.filter((x) => x.verdict === v && (!fleet || x.fleet_id === fleet)).sort((a, b) => (b.apart || 0) - (a.apart || 0) || a.plate.localeCompare(b.plate));
    return { source: s, label: TRACKERS[s], cars: of.filter((c) => newest.has(`${c.plate}|${s}`)).length, fresh: of.filter((c) => freshOf(c, s)).length, compared, agree, differ, unclear: n('unclear'), open, differing: show('differ'), agreeing: show('agree'),
      to_compare: of.filter((c) => freshOf(c, s) && !['agree', 'differ'].includes(held[s].get(c)?.verdict)).map((c) => c.plate) };
  });

  /* ── what may be accepted, car by car ── */
  const isOpen = Object.fromEntries(sources.map((s) => [s.source, s.open])); const ready = []; const left = [];
  for (const [c, l] of by) {
    if (fleet && c.fleet_id !== fleet) continue; const last = l[0] || null; if (last && last.day.slice(0, 7) === month) continue;
    const have = codes.map((s) => newest.get(`${c.plate}|${s}`)).filter((n) => n && isOpen[n.source]).sort((a, b) => a.age_min - b.age_min); const say = (why) => left.push({ plate: c.plate, name: c.name, why });
    if (!have.length) { if (codes.some((s) => newest.has(`${c.plate}|${s}`))) say(`${codes.filter((s) => newest.has(`${c.plate}|${s}`)).map((s) => TRACKERS[s]).join(' and ')} is not compared yet`); else say('no tracker counts its kilometers'); continue; }
    const n = have.find((x) => held[x.source].get(c)?.verdict !== 'differ'); if (!n) { say(`its ${TRACKERS[have[0].source]} counter does not agree with its dashboard`); continue; }
    const why = whyNotCounter({ n, last, other: held[n.source].get(c)?.verdict === 'agree' ? null : codes.filter((s) => s !== n.source).map((s) => freshOf(c, s)).find(Boolean) }); if (why) { say(why); continue; }
    ready.push({ plate: c.plate, name: c.name, source: n.source, tracker: TRACKERS[n.source], km: Math.round(n.km), at: n.at, said_at: n.said_at, day: n.day, age_min: n.age_min, was: last?.km ?? null, was_day: last?.day ?? null, driven: last ? Math.round(n.km - last.km) : null });
  }
  const byPlate = (a, b) => a.plate.localeCompare(b.plate); ready.sort(byPlate); left.sort(byPlate);
  return { today, need: NEED, within_km: WITHIN, fresh_h: FRESH_H, sources, ready, left };
}

/** Why this count is typed and not taken, or null. */
export function whyNotCounter({ n, last, other = null }) {
  if (n.age_min > FRESH_H * 60) return `its tracker last counted on ${n.day}`;
  if (last && n.km < last.km) return `its counter, ${km0(n.km)}, is below the last reading, ${km0(last.km)} on ${last.day}`;
  if (last && n.km - last.km > A_DAY * (Math.max(0, daysFrom(last.day, n.day)) + 1)) return `its counter is ${km0(n.km - last.km)} above the last reading, on ${last.day}. No car drives that much in that time`;
  if (!last && n.km > 700000) return `its counter, ${km0(n.km)}, is very high and nobody has read this car`;
  if (n.week_km != null && (n.km < n.week_km - WITHIN || n.km - n.week_km > A_DAY * (n.week_days + 1))) return 'its counter jumped in the last days';
  if (other && Math.abs(other.km - n.km) > WITHIN * 2) return `its two trackers count differently, ${km0(n.km)} and ${km0(other.km)}`;
  return null;
}

/* FLEET RIGHT NOW: WHAT A CAR'S ROW MEANS, AND EVERY COUNT MADE FROM IT.
   ─────────────────────────────────────────────────────────────────────────
   The list, the map and the phone read this one file, so they cannot disagree.
   Until 2026-12-25 they did: the UI audit found 26 cars moving in the headline
   and 27 in the tile under it (above 5 km/h against above 3), 59 stale cars on
   one page and 37 on the other, and five numbers for "silent" with no table
   that joins them. And 46 cars "with no satellite lock", of which one had none:
   the other 45 rows were Uber's driver status, which never carries a position.

   A car has up to three facts, each with its own age (api/server.js /api/live):
     position         the last place its tracker put it
     tracker          the last thing the tracker said, with or without a lock
     platform_status  the last status Uber gave the driver in it
   The state below is about the TRACKER. An Uber status is not a position, so
   it never makes a silent tracker look alive.

   Pure: no page, no fetch, no clock but the ages the server sent. */
export const FRESH_MIN = 30;
export const DAY_MIN = 1440;
export const MOVING_KMH = 3;

/* The six states, in the order an operator looks for them. Each car is in
   exactly one, so the counts add up to the cars. */
export const STATES = [
  { id: 'trip', label: 'Passenger on board', what: 'the seat sensor reads a passenger' },
  { id: 'moving', label: 'Moving', what: `above ${MOVING_KMH} km/h, no passenger read` },
  { id: 'standing', label: 'Standing', what: `${MOVING_KMH} km/h or less, no passenger read` },
  { id: 'stale', label: 'Tracker late', what: `the tracker last reported ${FRESH_MIN} minutes to 24 hours ago` },
  { id: 'silent', label: 'Tracker silent over 24 h', what: 'the tracker has reported nothing for a day or more' },
  { id: 'none', label: 'No tracker', what: 'only Uber reports this car, and Uber sends no position' },
];
const RANK = Object.fromEntries(STATES.map((s, i) => [s.id, i]));
export const stateLabel = (id) => STATES.find((s) => s.id === id)?.label || id;

/* Uber's own words for a driver, in ours. A status Uber has not used before is
   shown as it came, never guessed. */
export const UBER_STATUS = { ONTRIP: 'On a trip', ONLINE: 'Online, waiting', OFFLINE: 'Offline' };
export const uberStatus = (s) => (s == null || s === '' ? null
  : UBER_STATUS[String(s).toUpperCase().replace(/[^A-Z]/g, '')] || String(s));

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
/** A real place: 0,0 is a tracker with no satellite lock, not a car at sea. */
export const isPlace = (p) => !!p && num(p.lat) != null && num(p.lng) != null
  && !(Math.abs(p.lat) < 1 && Math.abs(p.lng) < 1);

/** "4 min", "3 h", "12 days": the size of an age, read at a glance. */
export function ageText(min) {
  const m = num(min);
  if (m == null) return null;
  if (m < 1) return 'under 1 min';
  if (m < 120) return `${Math.round(m)} min`;
  if (m < 2880) return `${Math.round(m / 60)} h`;
  return `${Math.round(m / DAY_MIN).toLocaleString('en-US')} days`;
}

/** One car, from one row of /api/live. */
export function carOf(r) {
  /* An answer from before 2026-12-25 carries the newest row only. It is read
     for what it can say and no more: an Uber row there says nothing about the
     tracker. */
  const old = !('tracker' in r);
  const t = old ? (r.source && r.source !== 'uber' ? { source: r.source, status: r.status, at: r.captured_at, age_min: r.fix_age_min,
    checked_min: r.poll_age_min, lock: isPlace(r), speed: r.speed, odometer: r.odometer, ac_on: r.ac_on,
    seat_occupied: r.seat_occupied, seat_count: r.seat_count } : null) : r.tracker;
  const p = old ? (t && isPlace(r) ? { source: r.source, lat: r.lat, lng: r.lng, at: r.captured_at, age_min: r.fix_age_min, speed: r.speed, place: r.place } : null) : r.position;
  const u = old ? (r.source === 'uber' ? { source: 'uber', status: r.status, at: r.captured_at, age_min: r.fix_age_min } : null) : r.platform_status;
  const age = num(t?.age_min);
  const fresh = age != null && age < FRESH_MIN;
  const speed = num(t?.speed);
  const seat = t && t.seat_occupied != null ? !!t.seat_occupied : null;
  const moving = fresh && speed != null && speed > MOVING_KMH;
  const state = !t ? 'none' : age != null && age >= DAY_MIN ? 'silent' : !fresh ? 'stale'
    : seat === true ? 'trip' : moving ? 'moving' : 'standing';
  const uFresh = num(u?.age_min) != null && u.age_min < FRESH_MIN;
  return {
    plate: r.plate, fleet: r.fleet_id || null, driver: r.current_driver || null, driverId: r.current_driver_id || null, person: r.current_person_id ?? null, driverDay: r.driver_as_of || null,
    tracker: t || null, uber: u || null, source: t?.source || null, state, fresh, moving, seat, speed, age,
    seatCount: num(t?.seat_count), odometer: num(t?.odometer) || null, ac: t?.ac_on ?? null, checked: num(t?.checked_min),
    uberWord: uberStatus(u?.status), uberFresh: uFresh, uberAge: num(u?.age_min),
    position: isPlace(p) ? { ...p, lat: Number(p.lat), lng: Number(p.lng), age: num(p.age_min) } : null,
    /* Withheld is not missing: a role without locations gets the row with the
       coordinates emptied. */
    placeWithheld: !!p && p.lat == null, noLock: !!t && t.lock === false,
    fuel: num(r.fuel_level),
  };
}
export const carsOf = (rows) => (rows || []).map(carOf);

/** Why this car is not on the map, in one clause; null when it is. */
export function noPlaceWhy(c) {
  if (c.position) return null;
  if (c.placeWithheld) return 'Your role is not shown where cars are';
  if (!c.tracker) return 'Uber status only, no position from a tracker';
  return c.noLock ? 'The tracker has no satellite lock' : 'The tracker sent no position';
}

/** The PLACE is old, whatever the tracker last said. The state above is the age of
    the tracker's report; a car whose tracker answers without a satellite lock
    keeps its last place, and the map drew one 90 minutes old as a current mark
    under a key that says hollow is old (2026-12-26). */
export const oldPlace = (c) => !!c.position && (c.position.age != null ? c.position.age >= FRESH_MIN : !c.fresh);

/** Every count the page prints, from one pass. `cars` is the base of each. */
export function countsOf(cars) {
  const n = (f) => cars.filter(f).length;
  const seats = cars.filter((c) => c.fresh && c.seat != null);
  const withTracker = cars.filter((c) => c.tracker);
  const u = cars.filter((c) => c.uberFresh);
  const k = {
    cars: cars.length, tracked: withTracker.length, noTracker: cars.length - withTracker.length,
    reporting: n((c) => c.fresh), stale: n((c) => c.state === 'stale'), silent: n((c) => c.state === 'silent'),
    oldPlace: n(oldPlace), dayOldPlace: n((c) => oldPlace(c) && c.position.age >= DAY_MIN),
    behind: n((c) => c.state === 'stale' || c.state === 'silent'),
    moving: n((c) => c.moving), passenger: n((c) => c.state === 'trip'), seats: seats.length,
    onMap: n((c) => c.position), noLock: n((c) => c.noLock), noPlace: n((c) => !c.position),
    /* Why each car without a place has none; the four add up to noPlace. */
    why: { hidden: n((c) => !c.position && c.placeWithheld), uber: n((c) => !c.position && !c.placeWithheld && !c.tracker),
      lock: n((c) => !c.position && !c.placeWithheld && c.tracker && c.noLock), other: n((c) => !c.position && !c.placeWithheld && c.tracker && !c.noLock) },
    longest: withTracker.reduce((m, c) => (c.state === 'silent' && c.age > (m?.age ?? 0) ? c : m), null),
    states: STATES.map((s) => ({ ...s, n: n((c) => c.state === s.id) })),
    uber: { listed: n((c) => c.uber), fresh: u.length,
      by: ['On a trip', 'Online, waiting', 'Offline'].map((w) => ({ label: w, n: u.filter((c) => c.uberWord === w).length }))
        .concat([...new Set(u.map((c) => c.uberWord))].filter((w) => w && !Object.values(UBER_STATUS).includes(w)).map((w) => ({ label: w, n: u.filter((c) => c.uberWord === w).length }))),
      old: n((c) => c.uber && !c.uberFresh) },
  };
  /* The sentence travels with its counts: the line above the page
     (answers.js, which the first screen loads) reads it from here and does not
     load this file to make it again. */
  k.say = lede(k);
  return k;
}

/** Why no tracker count can be given, or null when one can. With no car, or with
    Uber's driver status alone, "0 silent: every tracker reported in the last
    day" was said of no tracker at all. */
export const untracked = (k) => (k.tracked ? null : k.cars ? 'no car here has a tracker' : 'no feed reports any car');

/** One row a feed, and their total: how old what it says is. */
export function byFeed(cars) {
  const row = (label, source, list) => ({ label, source, now: list.filter((c) => c.fresh).length, late: list.filter((c) => c.state === 'stale').length,
    silent: list.filter((c) => c.state === 'silent').length, none: list.filter((c) => c.state === 'none').length, total: list.length });
  const srcs = [...new Set(cars.map((c) => c.source).filter(Boolean))].sort();
  const out = srcs.map((s) => row(s, s, cars.filter((c) => c.source === s)));
  const rest = cars.filter((c) => !c.source);
  if (rest.length) out.push(row('uber', 'uber', rest));
  return { rows: out, total: row('total', null, cars) };
}

/** The tracker feeds no car has reported on for a day: the connection, not the
    cars, is the first thing to look at. `checked` is how long ago the feed was
    last read, so the page can say which side is silent. */
export function feedsDown(cars) {
  return [...new Set(cars.map((c) => c.source).filter(Boolean))].sort().map((source) => {
    const of = cars.filter((c) => c.source === source);
    if (!of.every((c) => c.state === 'silent')) return null;
    const newest = of.reduce((a, c) => (c.age < a.age ? c : a), of[0]);
    const checks = of.map((c) => c.checked).filter((x) => x != null);
    return { source, n: of.length, age: newest.age, ageSaid: ageText(newest.age), at: newest.tracker?.at || null, checked: checks.length ? Math.min(...checks) : null };
  }).filter(Boolean);
}
/** What to do about a silent feed, from which side stopped: ours or theirs. */
export const downWhy = (f) => (f.checked != null && f.checked < 120
  ? 'The feed still answers when we read it, and answers with old positions.'
  : `The feed itself was last read ${f.checked == null ? 'at a time nobody recorded' : `${ageText(f.checked)} ago`}: check the connection, not the cars.`);

/** On a trip first, then moving, standing, late, silent; the newest first in each. */
export const byState = (a, b) => rankOf(a) - rankOf(b) || (a.age ?? Infinity) - (b.age ?? Infinity) || String(a.plate).localeCompare(String(b.plate));
/* Uber's "On a trip" leads too: a car with no seat sensor on a paid trip is
   as busy as one whose sensor reads a passenger. */
export const rankOf = (c) => (c.uberFresh && c.uberWord === 'On a trip' ? 0 : RANK[c.state]);

/** The first sentence of the page. */
export function lede(k) {
  if (!k.cars) return 'No feed reports any car right now.';
  const now = `${k.reporting} of ${k.cars} cars reported in the last ${FRESH_MIN} minutes`;
  if (!k.reporting) return `${now}.`;
  const seat = k.seats ? `, and ${k.passenger} of the ${k.seats} with a seat sensor ${k.passenger === 1 ? 'has' : 'have'} a passenger` : '';
  return `${now}: ${k.moving} ${k.moving === 1 ? 'is' : 'are'} moving${seat}.`;
}

/** What the tracker list set aside, or that it could not say; null when nothing
    is (api/fleet_roster.js: `why` is the reason without a count). */
export function asideSay(r) {
  if (!r || (r.known && !r.n)) return null;
  if (!r.n) return r.reason || null;
  const why = r.why || 'the tracker has stopped listing them';
  return `${Number(r.n).toLocaleString('en-US')} retired ${Number(r.n) === 1 ? 'plate' : 'plates'} hidden: ${why}.`;
}

/* ── the map: which marks fall outside the first view ──────────────────────
   One car in Sohar or Abu Dhabi stretched the first view over the whole coast
   and put a hundred cars in Dubai on one another. The first view fits the
   middle 95% of the cars, by distance from the median place; the page says how
   many are outside it and offers all of them. */
export function framed(points, share = 0.95) {
  const pts = (points || []).filter((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (pts.length < 10) return { inside: pts, outside: 0 };
  const mid = (i) => { const v = pts.map((p) => p[i]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
  const la = mid(0), lo = mid(1);
  const d = (p) => Math.hypot(p[0] - la, (p[1] - lo) * Math.cos((la * Math.PI) / 180));
  const by = [...pts].sort((a, b) => d(a) - d(b));
  const cut = by.slice(0, Math.ceil(pts.length * share));
  /* Only when leaving them out buys something: cars just past the edge stay. */
  const edge = d(cut[cut.length - 1]) * 1.5;
  const inside = by.filter((p) => d(p) <= edge);
  return { inside, outside: pts.length - inside.length };
}

/* ── one car's day ─────────────────────────────────────────────────────────
   What the car was doing at each report, from `job` (api/server.js
   /api/map/journey). An older answer, or a role that is not shown bookings,
   carries the seat reading alone, and is drawn from that. */
export const JOBS = [
  { id: 'booking', label: 'Passenger on a booking' },
  { id: 'no_booking', label: 'Passenger with no booking' },
  { id: 'undecided', label: 'Passenger, not judged' },
  { id: 'to_pickup', label: 'On the way to a rider' },
  { id: 'empty', label: 'Empty' },
  { id: 'booking_unread', label: 'On a booking, no seat reading' },
  { id: 'unread', label: 'No seat reading' },
];
export const jobOf = (p) => p?.job || (p?.occupied === true ? 'undecided' : p?.occupied === false ? 'empty' : 'unread');
export const jobLabel = (id) => JOBS.find((j) => j.id === id)?.label || id;

/** The minutes each job covers, between reports no more than `gap` apart. */
export function jobMinutes(segments, gap = 20) {
  const out = Object.fromEntries(JOBS.map((j) => [j.id, 0]));
  for (const s of segments || []) {
    for (let i = 1; i < s.points.length; i++) {
      const min = (Date.parse(s.points[i].t) - Date.parse(s.points[i - 1].t)) / 6e4;
      if (min > 0 && min <= gap) out[jobOf(s.points[i - 1])] += min;
    }
  }
  return out;
}

/* UNAUTHORIZED TRIPS THAT BECOME MONEY: the words and the rules, once.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md section 5A is the specification. The worker that
   opens cases (src/unbooked_cases.js), the server that records decisions and
   money (api/unbooked_routes.js), the three pages and the practice server all
   read this file, so a reason, a limit or a label cannot differ between them.
   Nothing here touches a database or a page.

   EVERY LIMIT IS A RULE WITH A DAY IT STARTS, never a number in the program.
   The figures below are the plan's own suggestions; a change is a dated row in
   unbooked_rule (sql/schema_v161.sql), and a page that uses one says so. */

/* The path of a case, as the pages draw it. */
export const PATH = Object.freeze([
  { code: 'found', label: 'Found' },
  { code: 'reviewed', label: 'Reviewed' },
  { code: 'asked', label: 'Driver asked' },
  { code: 'answered', label: 'His answer' },
  { code: 'confirmed', label: 'Amount agreed' },
  { code: 'received', label: 'Money received' },
]);
export const STATUS_LABEL = Object.freeze({
  found: 'To review',
  reviewed: 'Reviewed, driver not asked yet',
  asked: 'Waiting for the driver',
  answered: 'Answered, to decide',
  confirmed: 'Amount agreed',
  refused: 'Not a paid trip',
  explained: 'A booking was found',
});
/* Nobody has decided yet. */
export const OPEN_STATUSES = Object.freeze(['found', 'reviewed', 'asked', 'answered']);

export const GRADE = Object.freeze({
  strong: { label: 'Strong', says: 'Every test passed. The driver may be asked at once.' },
  possible: { label: 'Possible', says: 'One test failed. A person looks before the driver is asked.' },
  weak: { label: 'Weak', says: 'Counted, but nobody is asked about it.' },
});

/* Why it was not a paid trip. The closed list of section 5A.4. */
export const REFUSED = Object.freeze([
  { code: 'late_booking', label: 'A booking was entered late' },
  { code: 'company', label: 'The car was moved for the company' },
  { code: 'garage', label: 'Garage or charging' },
  { code: 'private_ok', label: 'Private use that is allowed' },
  { code: 'family', label: 'Colleague or family, no payment' },
  { code: 'wrong_driver', label: 'Not me: the wrong driver' },
  { code: 'sensor_fault', label: 'Tracker or seat sensor fault' },
  { code: 'other', label: 'Other' },
]);
export const ANSWERS = Object.freeze([
  { code: 'paid', label: 'A passenger paid him' },
  { code: 'not_paid', label: 'It was not a paid trip' },
  { code: 'not_me', label: 'Not me: another driver had the car' },
]);
/* How the money comes. `proof` is what section 5A.6 asks for with each. */
export const WAYS = Object.freeze([
  { code: 'cash', label: 'Cash handed in', proof: 'photo', settles: 'cash' },
  { code: 'bank', label: 'Bank or card', proof: 'bank', settles: 'bank' },
  { code: 'passenger', label: 'Paid by the passenger to the company', proof: 'bank', settles: 'third_party' },
  { code: 'from_pay', label: 'From his pay, with his agreement', proof: 'none', settles: 'netted_against_pay' },
]);
export const PLACE_KINDS = Object.freeze([
  { code: 'yard', label: 'Company yard' },
  { code: 'garage', label: 'Garage' },
  { code: 'charging', label: 'Charging site' },
  { code: 'housing', label: 'Staff housing' },
  { code: 'other', label: 'Other known place' },
]);
const label = (list) => Object.freeze(Object.fromEntries(list.map((x) => [x.code, x.label])));
export const REFUSED_LABEL = label(REFUSED);
export const ANSWER_LABEL = label(ANSWERS);
export const WAY_LABEL = label(WAYS);
export const PLACE_LABEL = label(PLACE_KINDS);

/* How the driver came to be named, in the words the pages use everywhere. */
export const NAMED_BY = Object.freeze({
  handover: 'The car was handed to him, and to nobody else before it',
  bracketed: 'His booked trips are just before and just after it on this car',
  last_trip: 'He had the last Uber trip on this car before it',
  sole_custodian: 'He was the only driver on this car that day',
  ambiguous: 'Several drivers are possible',
  unknown: 'No driver is on record for this car that day',
});

/* Why a journey was set aside. */
export const WEAK = Object.freeze({
  short: 'Too short',
  near_booking: 'Close to a booking in time',
  known_place: 'Starts or ends at a known place',
  clock: 'The tracker’s clock is wrong',
  several_drivers: 'Several drivers are possible',
  two_trackers: 'Seen only by CABMAN on a car with two trackers',
  sensor_fault: 'The seat sensor on this car is in doubt',
  several_tests: 'More than one test failed',
});
/* The tests a journey failed that leave it "possible". */
export const TESTS = Object.freeze({
  no_seat: 'No seat sensor saw a passenger. FMS writes at least one passenger on every journey, so its count proves nothing',
  day_only: 'The driver is known only from who had the car that day',
  no_driver: 'No driver is on record for this car that day',
  other_driver: 'Another driver had a booking on this car later that day, so the car may have changed hands before this trip',
  not_collected: 'A platform this car works on had not sent its bookings for that day',
});

/* ── the rules ────────────────────────────────────────────────────────────
   `says` completes the sentence the pages print. */
export const RULES = Object.freeze([
  { code: 'start_day', kind: 'day', value: '2027-01-01', label: 'Cases open for journeys from',
    says: 'Nothing before this day is ever put to a driver.' },
  { code: 'min_km', kind: 'number', value: '4', min: 1, max: 100, unit: 'km', label: 'Shortest journey that opens a case',
    says: 'A shorter journey is counted and set aside.' },
  { code: 'near_min', kind: 'number', value: '30', min: 0, max: 240, unit: 'minutes', label: 'Closest a booking may be',
    says: 'A journey nearer to a booking than this is counted and set aside.' },
  { code: 'review_days', kind: 'number', value: '1', min: 1, max: 30, unit: 'days', label: 'To review a case', says: 'Counted from the day it opened.' },
  { code: 'answer_days', kind: 'number', value: '2', min: 1, max: 30, unit: 'days', label: 'For the driver to answer', says: 'Counted from the day he was asked.' },
  { code: 'decide_days', kind: 'number', value: '5', min: 1, max: 60, unit: 'days', label: 'To agree an amount or close the case', says: 'Counted from the day it opened.' },
  { code: 'like_it', kind: 'number', value: '10', min: 3, max: 200, unit: 'bookings', label: 'Bookings needed for an estimate from trips like it',
    says: 'With fewer, the estimate uses the next best thing and says so.' },
  { code: 'false_alarm_pct', kind: 'number', value: '33', min: 1, max: 100, unit: '%', label: 'False alarms allowed',
    says: 'Above this the rules are too strict on drivers and must be changed.' },
  { code: 'second_person_aed', kind: 'number', value: '500', min: 0, max: 100000, unit: 'AED', label: 'Second person above',
    says: 'Above this amount, the person who records the money is not the person who agreed it.' },
  { code: 'seat_faults', kind: 'number', value: '3', min: 1, max: 20, unit: 'answers', label: '“Seat sensor fault” answers before a car is stopped',
    says: 'The car then opens no more cases until its sensor has been checked.' },
  { code: 'stuck_pct', kind: 'number', value: '90', min: 50, max: 99, unit: '%', label: 'Readings that may say “passenger” before a sensor is in doubt',
    says: 'Counted over seven days. No car carries a passenger that often, so its journeys open no case.' },
  { code: 'repeat_days', kind: 'number', value: '90', min: 7, max: 365, unit: 'days', label: 'Days looked back for repeats', says: 'Agreed cases only.' },
  { code: 'share_found', kind: 'switch', value: 'on', label: 'A driver earns his share on a recovered trip the company found first',
    says: 'He earns it either way while this is on.' },
  { code: 'ask_by_text', kind: 'switch', value: 'off', label: 'Ask the driver by text message',
    says: 'While this is off, the supervisor asks him and nothing is sent from a case.' },
]);
export const RULE = Object.freeze(Object.fromEntries(RULES.map((r) => [r.code, r])));

/* The rules in force on a day: the newest row that has started, or the plan's
   own figure. `rows` are unbooked_rule rows. Numbers come back as numbers. */
export function rulesOn(rows, day) {
  const best = {};
  for (const r of rows || []) {
    const from = String(r.from_day).slice(0, 10);
    if (!RULE[r.code] || from > day) continue;
    const b = best[r.code];
    if (!b || from > b.from || (from === b.from && Number(r.id) > b.id)) best[r.code] = { from, id: Number(r.id), value: r.value };
  }
  return Object.fromEntries(RULES.map((r) => {
    const v = best[r.code]?.value ?? r.value;
    return [r.code, r.kind === 'number' ? Number(v) : v];
  }));
}
/* A value somebody typed, or a sentence saying what is wrong with it. */
export function checkRule(code, value) {
  const r = RULE[code];
  if (!r) return { error: 'That is not one of the rules.' };
  const s = String(value ?? '').trim();
  if (r.kind === 'switch') return ['on', 'off'].includes(s) ? { value: s } : { error: 'Choose on or off.' };
  if (r.kind === 'day') {
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;
    return ok ? { value: s } : { error: 'Enter a real date.' };
  }
  const n = Number(s.replace(/,/g, ''));
  if (s === '' || !Number.isFinite(n) || n < r.min || n > r.max) return { error: `${r.label}: enter ${r.min} to ${r.max.toLocaleString('en-US')} ${r.unit}.` };
  return { value: String(n) };
}

/* ── how strong the evidence is ───────────────────────────────────────────
   Section 5A.2. One pure function, so the page that explains a grade and the
   worker that gives it cannot disagree.

   A WEAK REASON ENDS IT: a journey that is short, near a booking, at a known
   place, on a wrong clock, with several possible drivers, or seen only by
   CABMAN on a car that carries both trackers (a CABMAN reading there may be
   filed under the wrong plate) is counted and nobody is asked. Otherwise the
   four tests below decide: none failed is strong, one is possible, and two or
   more is weak — two doubts are not a reason to ask a person anything. */
export function gradeJourney(j, rules) {
  const weak = [];
  if (!(Number(j.distance_km) >= rules.min_km)) weak.push('short');
  if (j.nearest_gap_min != null && Math.abs(Number(j.nearest_gap_min)) < rules.near_min) weak.push('near_booking');
  if (j.known_start || j.known_end) weak.push('known_place');
  if (j.clock_skew_min != null) weak.push('clock');
  if (j.tier === 'ambiguous' || j.other_between) weak.push('several_drivers');
  if (j.cabman_only && j.two_trackers) weak.push('two_trackers');
  if (j.sensor_held) weak.push('sensor_fault');
  const failed = [];
  if (!j.seat_seen) failed.push('no_seat');
  if (j.tier === 'sole_custodian') failed.push('day_only');
  if (j.tier === 'unknown') failed.push('no_driver');
  if (j.other_after) failed.push('other_driver');
  if (j.not_collected) failed.push('not_collected');
  if (!weak.length && failed.length > 1) weak.push('several_tests');
  return { grade: weak.length ? 'weak' : failed.length ? 'possible' : 'strong', weak, failed };
}

/* ── the estimate, in words ─────────────────────────────────────────────── */
export const EST_BASIS = Object.freeze({
  same_trip: (n) => `the middle fares of ${n} of our own bookings like it: the same two areas, the same part of the day`,
  same_distance: (n) => `the middle fares of ${n} of our own bookings of about the same distance. Too few run between these two areas`,
  per_km: (n) => `our own fares for each km, over ${n} bookings. Too few are like this trip`,
});

/* What is still to come on a confirmed case, to the fils. */
const cents = (v) => Math.round(Number(v || 0) * 100);
export function moneyOf(agreed, rows) {
  const sum = (kind) => (rows || []).filter((r) => r.kind === kind).reduce((a, r) => a + cents(r.amount), 0);
  const got = sum('received'); const off = sum('written_off');
  return { agreed: agreed == null ? null : cents(agreed) / 100, received: got / 100, written_off: off / 100,
    still: agreed == null ? null : (cents(agreed) - got - off) / 100 };
}
/* Where a case stands on the path: the last step done. */
export function stepOf(c, still = null) {
  if (c.status === 'confirmed') return still != null && still <= 0 ? 'received' : 'confirmed';
  if (c.status === 'refused' || c.status === 'explained') return 'answered';
  return c.status;
}

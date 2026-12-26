/* UNAUTHORIZED TRIPS IN PLAIN WORDS, once for every page that shows one.
   ─────────────────────────────────────────────────────────────────────────
   The audit of 2026-12-24 found the summary page, the full list, the driver
   page and the phone each printing the matcher's own codes: "segments",
   "partial", "unverifiable", "sensor_suspect", "bracketed", "rung". And it
   found one reason given that was not the true one: the summary said a
   platform could not be read for 115 journeys whose recorded reason was that
   they run past the end of the tracker data.

   So the words live here, beside the rule that picks the reason. "Not judged"
   has FIVE recorded reasons (src/reconcile.js judgeSegment), and no page may
   print one of them for all: reasonOf() reads what the matcher wrote for that
   journey. A sentence it does not know is shown as it was written. */
import { TIER_LABEL, TIER_STRENGTH, countOf, fmt, plural, sourceLabel, segSourceLabel } from './ui.js';

/* How a journey was classified: the short label, and what it means. */
export const VERDICT = Object.freeze({
  authorized: { label: 'Matched to a booking', means: 'A completed booking on one of our platforms covers the journey.' },
  stationary: { label: 'Seat occupied, car not travelling', means: 'Too short, too slow or too near to be a trip.' },
  partial: { label: 'Not judged: gap in tracker data', means: 'The tracker went quiet during the journey, so part of it was not seen.' },
  unverifiable: { label: 'Not judged', means: 'Something needed to judge it was missing. The reason is given for each one.' },
  pending: { label: 'Too recent to judge', means: 'It ended so recently that its booking may still arrive.' },
  sensor_suspect: { label: 'Seat sensor fault', means: 'The seat reading is not physically plausible, so it is not evidence.' },
  unauthorized: { label: 'Unauthorized', means: 'The car carried a passenger, covered real distance, and no platform has a booking for it.' },
});
export const VERDICT_ORDER = ['unauthorized', 'authorized', 'stationary', 'partial', 'unverifiable', 'pending', 'sensor_suspect'];
export const verdictLabel = (v) => VERDICT[v]?.label || (v ? String(v).replace(/_/g, ' ') : 'Not judged yet');

/* The matcher's own sentence, as the group a reader can count. Each pattern is
   one sentence written by src/reconcile.js, kept in the order it writes them. */
const REASONS = [
  [/^matched (\w+) trip/, () => 'A booking covers it'],
  [/runs past the edge/, () => 'The journey runs past the end of the tracker data'],
  [/clock is .* behind/, () => 'The tracker’s clock was wrong'],
  [/no bookings collected from/, () => 'Bookings from one platform had not arrived'],
  [/has ever been collected/, () => 'We do not read one of this fleet’s platform accounts'],
  [/no end time/, () => 'FMS sent no end time'],
  [/no usable distance/, () => 'FMS sent no usable distance'],
  [/journey ended within/, () => 'Its booking may still arrive'],
  [/no completed booking overlaps/, () => 'No booking at that time. The car had others that day'],
  [/no booking of any kind/, () => 'The car had no booking near it'],
];
export function reasonOf(verdict, said) {
  const s = String(said || '');
  for (const [re, words] of REASONS) if (re.test(s)) return words();
  if (['stationary', 'partial', 'sensor_suspect'].includes(verdict)) return VERDICT[verdict].means.replace(/\.$/, '');
  return s && s !== '(no reason recorded)' ? s.replace(/<[^>]*>|\bN min\b/g, '').replace(/\s+/g, ' ').trim() : 'No reason was recorded';
}
/* The reasons of a verdict, each once, with its count, largest first. */
export function reasonCounts(rows, { verdict = 'verdict', reason = 'reason', n = 'n' } = {}) {
  const by = new Map();
  for (const r of rows || []) { const k = `${r[verdict]}|${reasonOf(r[verdict], r[reason])}`; by.set(k, (by.get(k) || 0) + Number(r[n] || 0)); }
  return [...by].map(([k, c]) => { const [v, ...why] = k.split('|'); return { verdict: v, why: why.join('|'), n: c }; }).sort((a, b) => b.n - a.n);
}

/* Why this one journey was classified as it was. For an unauthorized trip the
   reader wants the nearest booking the matcher found, not the same sentence
   nine hundred times: "Nearest booking: Yango, 57 minutes away". */
export function whyLine(r) {
  if (r.verdict === 'authorized' && r.matched_platform) return `Booked on ${sourceLabel(r.matched_platform)}`;
  if (r.verdict === 'unauthorized' && r.nearest_gap_min != null) {
    return `Nearest booking: ${r.nearest_platform ? `${sourceLabel(r.nearest_platform)}, ` : ''}${ago(r.nearest_gap_min)} away`;
  }
  return r.verdict_reason || VERDICT[r.verdict]?.means ? reasonOf(r.verdict, r.verdict_reason) : 'No reason was recorded';
}

/* WHICH SENSORS SAW IT. The FMS live count and the FMS trip count are two
   records of ONE device, so a ride in both was seen by one sensor and written
   twice; CABMAN's seat pad is the second device. Only CABMAN with FMS may say
   "2 sensors": two witnesses are worth more than one witness writing twice. */
export function seenBy(r) {
  const s = Array.isArray(r.seen_by) && r.seen_by.length ? r.seen_by : [r.source || 'cabman'];
  const fms = s.filter((x) => String(x).startsWith('fms')).length;
  if (s.includes('cabman') && fms) return { sensors: 2, text: 'Seen by 2 sensors', of: 'CABMAN and FMS' };
  if (fms > 1) return { sensors: 1, text: 'FMS, 2 records', of: 'the live seat count and the trip record of one FMS device' };
  return { sensors: 1, text: segSourceLabel(r), of: null };
}

/* THE CARS WHOSE SEAT SENSOR CANNOT BE BELIEVED, from /api/sensor-health: the
   sensor says "passenger" on more than the set share of its readings. A ride
   is in doubt when every sensor that saw it is such a sensor; one good witness
   is enough to keep it out of doubt. It is marked, never taken off the list. */
const deviceOf = (source) => (String(source || 'cabman').startsWith('fms') ? 'fms' : 'cabman');
export const stuckCars = (sensors) => new Set((sensors?.rows || (Array.isArray(sensors) ? sensors : []))
  .filter((r) => r.state === 'always reads a passenger').map((r) => `${r.plate}|${deviceOf(r.source)}`));
export const inDoubt = (r, stuck) => stuck.size > 0
  && (Array.isArray(r.seen_by) && r.seen_by.length ? r.seen_by : [r.source]).every((s) => stuck.has(`${r.plate}|${deviceOf(s)}`));

/* "uber, yango, bolt" as the matcher wrote it, in the names a reader knows. */
export const platformsOf = (said) => String(said || '').split(',').map((x) => x.trim()).filter(Boolean).map(sourceLabel).join(', ');

/* What each attribution level claims. The order is the strength. */
export const LEVELS = ['handover', 'bracketed', 'last_trip', 'sole_custodian', 'ambiguous', 'unknown'];
export const LEVEL_MEANS = Object.freeze({
  handover: 'A handover of the car to this driver is written down before the journey, and none after it until the journey ended.',
  bracketed: 'The driver’s own Uber trips on that car end just before the journey and start just after it.',
  last_trip: 'Whoever finished the last Uber trip on the car before the journey. This is the fleet’s rule, not a measurement.',
  sole_custodian: 'The only driver with bookings on that car that day. He had the car; nothing shows that he was driving.',
  ambiguous: 'Two or more drivers had the car that day, and nothing tells them apart.',
  unknown: 'No booking names a driver for that car that day.',
});
/* Which levels name one person. */
export const ONE_NAME = ['handover', 'bracketed', 'last_trip', 'sole_custodian'];

/* What the journeys were worth, or the true reason there is no figure. A
   reader without the right to money gets no figure AND no reason from the
   server, and that is what the page then says. */
export function lostRevenue(value, withheld) {
  if (value?.forgone_aed != null) return { aed: Number(value.forgone_aed), basis: value.basis || '' };
  return { aed: null, basis: value?.basis || (withheld ? 'not shown to your role'
    : 'no booking in this period carries both a fare and a distance, so there is no rate to value it at') };
}
/* The journeys judged while a booking platform could not be read: the same
   sentence on the summary and on the full list, from the same count. */
export const blindLine = (n) => (Number(n)
  ? `${countOf(Number(n), 'of these journeys', 'of these journeys')} ${plural(Number(n), 'was', 'were')} judged while a booking platform could not be read, so a booking may exist that we did not see.`
  : 'None of these was judged while a booking platform could not be read.');

/* How sure the driver is, in one line: what the name rests on, and its
   strength in a word. Always an inference: nobody booked the journey. */
export const levelLine = (t) => `${TIER_LABEL[t] || TIER_LABEL.unknown}${TIER_STRENGTH[t] ? ` (${TIER_STRENGTH[t].toLowerCase()})` : ''}`;
const ago = (min) => { const m = Math.abs(Math.round(Number(min))); return m < 90 ? countOf(m, 'minute') : m < 2880 ? countOf(Math.round(m / 60), 'hour') : countOf(Math.round(m / 1440), 'day'); };
/* The evidence for one journey in a short line, from the measured minutes and
   never from the long sentence the server keeps for the evidence page. */
export function evidenceLine(r) {
  const t = r.attribution_tier; const gap = r.attribution_last_trip_gap_min ?? r.attribution_last_uber_driver?.gap_min;
  const last = gap == null ? null : `last Uber trip on the car ${ago(gap)} earlier`;
  if (t === 'handover') return r.attribution_candidate_count === 0 ? 'The car was back at the office' : 'The car was handed to him before the journey';
  if (t === 'bracketed') return r.bracket_before_min != null && r.bracket_after_min != null ? `Own trips ${ago(r.bracket_before_min)} before and ${ago(r.bracket_after_min)} after` : 'Own trips just before and just after';
  if (t === 'last_trip') return last ? last[0].toUpperCase() + last.slice(1) : 'Last Uber trip on the car';
  if (t === 'sole_custodian') return `Only driver of the car that day${last ? `, ${last}` : ''}`;
  if (t === 'ambiguous') { const n = (r.attribution_candidates || []).length; return `${n ? fmt(n) : 'Several'} drivers had the car that day${last ? `, ${last}` : ''}`; }
  return 'No driver on record for the car that day';
}
/* A place a person can read: the area, never a bare pair of numbers or a road
   with no name. The numbers stay in the title for whoever needs them. */
export const placeText = (p) => { const a = p?.area ?? (typeof p === 'string' ? p : null); return a && !/unnamed road|^\s*-?\d+(\.\d+)?\s*,\s*-?\d+/i.test(a) ? String(a).replace(/\s*\?\s*$/, '') : null; };

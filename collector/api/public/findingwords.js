/* An automated finding, said in words. One set of them, for #analyst, its
   answer line (answers.js) and the phone (m/screens.js).
   ──────────────────────────────────────────────────────────────────────────
   The page printed the model's own sentence beside the database's codes:
   "FMS platform trips have lower average trip distance", "on_account",
   "p < 0.001 two-sided", "+452.9% of baseline" (the audit, Analyst 2, 4, 5).
   Each finding is a group of bookings, a measure and a direction, so the
   sentence is made from those three here, and the model's own wording stays in
   the finding's details. */
import { countOf, fmt, money, sourceLabel, tierLabel } from './ui.js';
import { dubaiDay } from './tz.js';

const NIGHTS = 30;
const DAY = 864e5;
/* The page and the phone ask for the same thing: every distinct finding of
   the last 30 nights. The platform, fleet and date controls do not apply (each
   check covers the whole fleet over its own 30 days), so none is sent. */
export const findingsWindow = (now = new Date()) => ({ from: dubaiDay(new Date(now.getTime() - (NIGHTS - 1) * DAY)), to: dubaiDay(now) });

/* `daypart` as sql/schema_v62.sql cuts the Dubai day. */
export const PART = { night: '00:00 to 05:00', morning: '05:00 to 10:00', midday: '10:00 to 15:00', evening: '15:00 to 20:00', late: '20:00 to 24:00' };
const PAID = { cash: 'Bookings paid in cash', card: 'Bookings paid by card', wallet: 'Bookings paid in an app or wallet',
  on_account: 'Bookings billed to an account', salary: 'Bookings posted for salary', off_platform: 'Bookings paid outside the Uber app',
  complimentary: 'Complimentary bookings', adjustment: 'Uber adjustments (split fares and credits)' };
const FLEET = { ecosine: 'Ecosine', egari: 'Egari' };

/* Who the finding is about, as the subject of a sentence. */
export function groupOf(f) {
  const s = String(f.segment ?? '').trim();
  /* A role that is not shown which group (api/access/manifest.json). */
  if (!s) return 'One group of bookings';
  switch (f.dimension) {
    case 'platform': return s === 'fms' ? 'GPS tracker journeys' : `${sourceLabel(s)} bookings`;
    case 'fleet': return `${FLEET[s] || s} bookings`;
    case 'settlement': return PAID[s] || `Bookings paid by ${s.replace(/_/g, ' ')}`;
    case 'tier': return `${/uber/i.test(s) ? '' : 'Uber '}${tierLabel(s)} bookings`;
    case 'daypart': return PART[s] ? `Bookings from ${PART[s]}` : `Bookings in the ${s}`;
    case 'weekday': return `Bookings on ${s}s`;
    case 'hour': return `Bookings at ${s.padStart(2, '0')}:00`;
    case 'property': return `Bookings for ${s}`;
    case 'zone': return `Bookings picked up in ${s}`;
    case 'booking_type': return `Bookings of type ${s.replace(/_/g, ' ')}`;
    case 'vehicle': return `Bookings in car ${s}`;
    case 'driver': return `Bookings driven by ${s}`;
    default: return s ? `Bookings: ${s}` : 'Bookings';
  }
}

/* The measures. `good` is the direction that is good for the fleet; null where
   neither is (a longer trip is not better work, only longer). */
export const MEASURE = {
  completion_pct: { name: 'Completion Rate', good: 'higher', higher: 'are completed more often', lower: 'are completed less often' },
  cancel_pct: { name: 'Cancellation Rate', good: 'lower', higher: 'are cancelled more often', lower: 'are cancelled less often' },
  avg_fare: { name: 'Revenue per Trip', good: 'higher', higher: 'bring more Revenue per Trip', lower: 'bring less Revenue per Trip' },
  avg_deadhead_km: { name: 'Unpaid drive to the pickup', good: 'lower', higher: 'need a longer unpaid drive to the pickup', lower: 'need a shorter unpaid drive to the pickup' },
  avg_km: { name: 'Trip distance', good: null, higher: 'are longer trips', lower: 'are shorter trips' },
  avg_minutes: { name: 'Trip duration', good: null, higher: 'take longer', lower: 'take less time' },
  cash_pct: { name: 'Share paid in cash', good: null, higher: 'are paid in cash more often', lower: 'are paid in cash less often' },
  premium_pct: { name: 'Share on a premium Uber type', good: null, higher: 'are on a premium Uber type more often', lower: 'are on a premium Uber type less often' },
  scheduled_pct: { name: 'Share booked in advance', good: null, higher: 'are booked in advance more often', lower: 'are booked in advance less often' },
};
export const findingSentence = (f) => `${groupOf(f)} ${MEASURE[f.metric]?.[f.direction] || `are ${f.direction} on ${f.metric_label || 'a measure'}`}`;

/* 'problem' | 'strength' | 'other': by the measure and the way it points. */
export function sideOf(f) {
  const good = MEASURE[f.metric]?.good;
  return !good ? 'other' : good === f.direction ? 'strength' : 'problem';
}

export const NOT_COMPARABLE = {
  tracker_segment: 'GPS tracker journeys are not bookings, so they are not set beside them.',
  adjustment_segment: 'An Uber adjustment is a split fare or a credit, not a booking with a fare of its own.',
  tracker_in_rest: 'The rest of the fleet held GPS tracker journeys as well as bookings. New checks compare bookings only.',
};

/* A value, and a difference, in the measure's own unit. A gap between two
   rates is in points: "+452.9%" for 51.1% against 9.2% read as a fourfold
   cancellation rate. */
export const inUnit = (f, v) => (v == null || v === '' ? null
  : f.unit === 'AED' ? money(v) : f.unit === '%' ? `${fmt(v, 1)}%` : `${fmt(v, 1)}${f.unit ? ` ${f.unit}` : ''}`);
export function gapOf(f) {
  if (f.effect == null) return null;
  const v = Number(f.effect), sign = v < 0 ? '\u2212' : '+', a = Math.abs(v);
  return f.unit === 'AED' ? `${sign}${money(a)}` : f.unit === '%' ? `${sign}${fmt(a, 1)} points` : `${sign}${fmt(a, 1)}${f.unit ? ` ${f.unit}` : ''}`;
}

/* The bookings the gap stands for: what a cancellation (or completion) rate
   equal to the rest of the fleet's would have kept. Only for a problem. */
export function bookingsLost(f) {
  if (sideOf(f) !== 'problem' || !['cancel_pct', 'completion_pct'].includes(f.metric)) return null;
  return f.effect == null || f.segment_n == null ? null : Math.round((Math.abs(Number(f.effect)) / 100) * Number(f.segment_n));
}

/* Could this be chance? In words; the exact number stays in the details. */
export function chanceOf(p) {
  if (p == null) return 'No test applies to this comparison';
  const v = Number(p);
  if (v < 0.001) return 'Very unlikely: less than 1 in 1,000';
  if (v < 0.05) return `Unlikely: about 1 in ${fmt(Math.round(1 / v))}`;
  return `It could be: ${fmt(Math.round(v * 100))} times in 100`;
}

/* The counts, by distinct finding, whichever server answered. */
export const countsOf = (d) => d?.distinct || null;
export const foundLine = (d) => {
  const n = countsOf(d);
  if (!n) return null;
  return `${countOf(n.confirmed, 'finding')} ${n.confirmed === 1 ? 'is' : 'are'} confirmed by the data.`;
};

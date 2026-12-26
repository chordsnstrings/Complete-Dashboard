/* The car type a booking asked for, in one set of names.
   ───────────────────────────────────────────────────────────────────────
   Four channels spell their types four ways and the screens printed the
   spelling: "Uber · Electric" beside "Yango · comfort", "Hotel · hourly" and
   "Bolt · Bolt" (the audit of 2026-12-25, Platforms 9). A type is now one
   name with a capital, the same on every screen that uses this file.

   Two kinds of thing arrive under the one heading, and both keep their
   meaning. Uber, Bolt and Yango file the class of car. The hotel channel files
   how the car was booked (a drop-off, a pick-up and drop-off, by the hour),
   which is not a class of car, so the hotel's names say that. "Bolt · Bolt" is
   Bolt's ordinary class, which Bolt itself calls only by its own name. */
import { sourceLabel, tierLabel } from './ui.js';

const HOTEL = { drop_off: 'Drop-off', pick_and_drop: 'Pick-up and drop-off', hourly: 'By the hour', pick_up: 'Pick-up' };

/* `raw` as the channel filed it → the name a reader sees. */
export function carType(platform, raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '\u2014';
  const p = String(platform || '').toLowerCase();
  if (HOTEL[s.toLowerCase()]) return HOTEL[s.toLowerCase()];
  if (p === 'bolt' && s.toLowerCase() === 'bolt') return 'Standard';
  const w = tierLabel(s);
  return /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w;
}

/* /api/mix?by=product answers "uber: Electric": the channel and the type. */
export function carTypeOf(label) {
  const [plat, ...rest] = String(label || '').split(/:\s*/);
  if (!rest.length) return { platform: null, type: carType(null, plat), name: carType(null, plat) };
  const type = carType(plat, rest.join(': '));
  return { platform: plat, type, name: `${sourceLabel(plat)} \u00b7 ${type}` };
}

/* DRIVING SAFETY: what the counts mean, worked out once for the page, its
   answer line and the phone.
   ─────────────────────────────────────────────────────────────────────────
   A RATE HERE IS ONE THING: driving alerts per 100 booked km, on the days the
   alert feed covered, in the cars it watched. The server works out each one
   (api/alert_coverage_sql.js); nothing in the browser divides counts of its
   own. Until 2026-12-25 the fleet's rate divided by every booked km, 63,080 of
   them in 36 cars that cannot raise an alert, so the fleet stood at 47.9
   beside a median driver of 64.8 and the page did not say why. On one base the
   fleet is 61.2.

   A tracker losing power is a fault in the box. It is counted, never inside
   anybody's driving alerts. */
const N = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const FAULT = /power|battery|tamper|disconnect|gps/i;
export const isFault = (r) => (typeof r.device === 'boolean' ? r.device : FAULT.test(r.alert_type || ''));
export const NOBODY = '(unattributed)';

/* The provider's words, in ours. A type it has not sent before keeps its name. */
const TYPES = { 'sharp turn': 'Sharp turn', 'harsh brake': 'Harsh brake', 'harsh braking': 'Harsh brake', 'harsh acceleration': 'Harsh acceleration', overspeed: 'Speeding', 'main power lost': 'Main power lost' };
export const typeLabel = (t) => TYPES[String(t || '').trim().toLowerCase()] || String(t || 'No type');

/* The same types inside a sentence, where "sharp turn is 70%" is not English. */
const SAID = { 'Sharp turn': ['sharp turns', 'make'], 'Harsh brake': ['harsh braking', 'makes'], 'Harsh acceleration': ['harsh acceleration', 'makes'], Speeding: ['speeding', 'makes'] };
export const typeSaid = (t) => (SAID[t] || [t, 'makes'])[0];
export const typeMakes = (t) => `${typeSaid(t)} ${(SAID[t] || [t, 'makes'])[1]} up`;

/** The kilometres a driver's rate was divided by, not the window's. */
export const rateKm = (r) => N(r.alert_km ?? r.booked_km) ?? 0;

export function safetyOf({ byType = [], byVeh = {}, byDrv = {}, fleet = {}, limits = null } = {}) {
  const floor = N(limits?.rate_floor_km) ?? 200, coachAt = N(limits?.coach_above) ?? 100;
  const list = (x) => (Array.isArray(x?.rows) ? x.rows : Array.isArray(x) ? x : []);
  const vRows = list(byVeh), dRows = list(byDrv);
  const kinds = list(byType).map((r) => ({ type: typeLabel(r.alert_type), n: N(r.n) ?? 0, fault: isFault(r) })).sort((a, b) => b.n - a.n);
  const driving = kinds.filter((r) => !r.fault), faults = kinds.filter((r) => r.fault);
  const drivingN = driving.reduce((s, r) => s + r.n, 0), faultN = faults.reduce((s, r) => s + r.n, 0);
  const people = dRows.filter((r) => r.driver_name !== NOBODY).map((r) => ({ ...r, km: rateKm(r), rate: N(r.per_100km), n: N(r.driving_alerts ?? r.alerts) ?? 0, faults: N(r.device_alerts) ?? 0 }));
  const nobody = dRows.find((r) => r.driver_name === NOBODY) || null;
  const rated = people.filter((r) => r.rate != null && r.km >= floor).sort((a, b) => b.rate - a.rate);
  const s = rated.map((r) => r.rate).sort((a, b) => a - b);
  const median = !s.length ? null : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  const top = driving[0] || null; const km = N(fleet.alert_km);
  return { floor, coachAt, kinds, driving, faults, drivingN, faultN, people, rated, median,
    /* Two reasons, counted apart: too few km, and a tracker that sent nothing
       but its own faults. "2 more have under 200 km" was said of a driver with
       450 of them. */
    unrated: people.length - rated.length, short: people.filter((r) => r.km < floor).length, faultOnly: people.filter((r) => r.km >= floor && r.rate == null).length, coach: rated.filter((r) => r.rate > coachAt), worst: rated[0] || null,
    nobody, nobodyN: N(nobody?.driving_alerts) ?? N(byDrv.totals?.unattributed) ?? 0,
    drivers: N(byDrv.totals?.drivers) ?? people.length, cars: N(byVeh.totals?.vehicles) ?? vRows.length, vRows,
    top, topShare: top && drivingN ? (top.n / drivingN) * 100 : null,
    /* One type that is most of everything points at the box's own threshold
       before it points at the driving. Not of a handful: one alert on one day is
       100% of everything and says nothing about a threshold. */
    caution: top && drivingN >= 20 && top.n / drivingN > 0.5 ? top.type : null,
    /* The two phrases the line above the page needs, so that line's file does
       not load this one on every page's first screen. */
    topMakes: top ? typeMakes(top.type) : null, topSaid: top ? typeSaid(top.type) : null,
    rate: N(fleet.alerts_per_100km), rateWhy: fleet.alerts_per_100km_absent || null, km,
    perType: (x) => (km ? (x * 100) / km : null),
    /* "118 of 61 tracked cars" would be two lists: a car retired since the
       alert is in the first and not the second. Then the count stands alone. */
    tracked: N(fleet.tracked_vehicles) >= (N(byVeh.totals?.vehicles) ?? vRows.length) ? N(fleet.tracked_vehicles) : null, roster: fleet.fleet_roster || null, watched: N(fleet.alert_cars_watched), dark: N(fleet.alert_cars_unwatched), darkKm: N(fleet.alert_km_unwatched) };
}
/** "3.8 times the fleet rate": one phrase in place of an arrow, a gap and a word. */
export const timesFleet = (rate, fleet) => (rate == null || !fleet ? null : `${(rate / fleet).toFixed(1)} times the fleet rate`);

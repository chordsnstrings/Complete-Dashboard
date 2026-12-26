/* THE CAR AND DRIVER LEDGERS ON NET REVENUE.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md stage 2; docs/REVAMP-PLAN.md, last section.

   /api/economics/assets, /api/economics/drivers and /api/vehicles/directory
   each worked out "money" for a car or a person on their own basis: Uber's
   weekly payout or statement (after its fee) beside Bolt's, Yango's and the
   hotel's fares (before theirs). They now answer the same rows
   with the money taken from the one split (api/net_split.js), so a car here,
   a car on Vehicles and the fleet on the Income Statement are parts of one
   figure. Everything that is not money (days moved, documents, alerts, online
   hours, who holds it) is untouched.

   What changes beside the numerator, and why:
     days_earning   a day with a fare on it. It was any day with a booking, so
                    a day of cancelled bookings divided the money too, under a
                    label reading "days a car actually earned".
     band           from the fare as well: a car or a person with a paid trip is
                    earning. "Drove, no money" is now somebody who COMPLETED a
                    trip with no fare on it; a person whose every booking was
                    cancelled did not drive.
     money_unstated gone: it was a Yango payout row of nought beside real
                    fares (CAL-K4), and Net Revenue reads the fares.

   Pure. The mixed-basis columns (fares, payouts, statement_net, ...) are left
   out of a net answer rather than carried beside it under the same names, and
   so is `coverage`: it says where payout statements begin, and Net Revenue
   reads the fare on the trip. `no_fare_trips` is what this basis cannot see. */
import { splitRow, notPlaced, placedByPlatform, aedOf, netOf } from './net_split.js';

const round = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10 ** d) / 10 ** d);
const rate = (a, b, d = 2) => (a == null || !(Number(b) > 0) ? null : round(Number(a) / Number(b), d));
const sum = (xs, f) => round(xs.reduce((a, x) => a + (Number(f(x)) || 0), 0));
const NO_FARE_CAR = 'no paid trip on this car in these dates';
const NO_FARE_DRIVER = 'no paid trip by this person in these dates';
const MIXED = ['fares', 'payouts', 'fares_uber_fee', 'statement_net', 'attributed', 'money_platforms', 'any_even_split', 'money_basis',
  'open_week_from_trips', 'set_aside_fares', 'set_aside_fare_bookings', 'attributed_payouts', 'reported_fares', 'payout_days', 'aed_per_booking', 'aed_per_hour_online'];
const without = (o, keys) => { const x = { ...o }; for (const k of keys) delete x[k]; return x; };

/** The money of one row of the split, under the ledgers' own names. */
const moneyOf = (r, by, none) => {
  if (!r) return { money: null, money_absent_reason: none, gross_revenue: null, platform_commission: null, tips: null, tolls: null, trips: 0, no_fare_trips: 0, days_earning: 0 };
  const s = splitRow(r, { by });
  const paid = r.gross > 0 || netOf(r) !== 0 || r.absent;
  return { money: paid ? s.net_revenue : null, money_absent_reason: s.net_revenue_absent_reason || (paid ? null : none),
    gross_revenue: s.gross_revenue, platform_commission: s.platform_commission, tips: s.tips, tolls: s.tolls, trips: s.trips, no_fare_trips: s.no_fare_trips, days_earning: s.days_earning };
};
/** Totals every net answer carries: what is on the rows, what is on none, and the fleet.
    While one platform's commission is not measured there is no total: adding
    the rows that could be measured answered "AED 0.00 attributed to cars" and
    "AED 0.00 per trip" over 1,433 trips. The platforms that were measured are
    in `by_platform`, each with its own figure. */
const totalsOf = (s, side) => ({
  money: s.fleet.fils == null ? null : aedOf(side.rows.reduce((a, r) => a + (r.absent ? 0 : netOf(r)), 0)),
  ...(s.fleet.fils == null ? { money_absent_reason: s.fleet.absent_reason } : {}),
  gross_revenue: aedOf(side.rows.reduce((a, r) => a + r.gross, 0)),
  fleet_net_revenue: aedOf(s.fleet.fils), fleet_net_revenue_absent_reason: s.fleet.absent_reason,
  /* Completed trips with no fare on them, on a row or not: they are in the
     trip counts and no money of theirs is anywhere. */
  no_fare_trips: side.rows.reduce((a, r) => a + r.no_fare, 0) + side.not_placed.no_fare,
  not_placed: notPlaced(side, s.fleet.absent_reason) });

/** /api/economics/assets, on Net Revenue. */
export function assetsOnNet(answer, s) {
  const by = new Map(s.cars.rows.map((r) => [r.key, r]));
  const seen = new Set();
  const one = (base, r) => {
    const m = moneyOf(r, 'car', NO_FARE_CAR);
    const km = r ? Math.round(r.km) || null : base.km ?? null;
    const paid = r && r.gross > 0;
    return { ...base, ...m, km,
      aed_per_earning_day: rate(m.money, m.days_earning), aed_per_km: rate(m.money, km), aed_per_trip: rate(m.money, m.trips),
      /* Its idle days at its own daily rate; none for a car that never earned. */
      forgone_at_own_rate: paid && m.days_earning && m.money != null ? round((m.money / m.days_earning) * (base.idle_days || 0)) : null,
      band: paid ? 'earning' : (base.days_moved > 0 || (r?.trips || 0) > 0) ? 'moved_unpaid' : 'still' };
  };
  const rows = answer.rows.map((x) => { seen.add(x.plate); return one(without(x, MIXED), by.get(x.plate)); });
  /* A car registered to the other fleet that took this fleet's bookings: under
     a fleet filter the register leaves it out, and its money is in the total,
     so it is a row and says what it is. */
  const blank = Object.fromEntries(Object.keys(rows[0] || {}).map((k) => [k, null]));
  for (const r of s.cars.rows) {
    if (seen.has(r.key)) continue;
    rows.push({ ...one({ ...blank, plate: r.key, bookings: r.bookings, telematics_journeys: 0, days_moved: r.days.size, idle_days: Math.max(0, (answer.window_days || 0) - r.days.size), in_service: false,
      alerts: 0, device_alerts: 0, drivers: r.accts.size }, r), not_on_this_fleet: true });
  }
  rows.sort((a, b) => (b.money ?? -Infinity) - (a.money ?? -Infinity) || String(a.plate).localeCompare(String(b.plate)));
  const n = (f) => rows.filter(f).length;
  /* THE CARS IN SERVICE, COUNTED APART. The rows are every plate that ever had
     a booking, a tracker position or a document, so "Active Cars 6 of 8" and
     "Idle Car-Days" counted plates given up years ago (138 of 273 on
     production took no work in twelve months), beside a Cars page that says 7
     in service. In service is Cars' own rule: the plate has a VIN. The money
     and its rates stay over every row, so nothing earned is left out; a plate
     with no VIN that earned is counted in `others_earning`. */
  const own = rows.filter((r) => r.in_service === true), of = (b) => own.filter((r) => r.band === b).length;
  const in_service = { vehicles: own.length, earning: of('earning'), moved_unpaid: of('moved_unpaid'), still: of('still'),
    others: rows.length - own.length, others_earning: n((r) => r.in_service !== true && r.band === 'earning'),
    idle_vehicle_days: own.reduce((a, r) => a + (r.idle_days || 0), 0),
    idle_days_unpriced: own.reduce((a, r) => a + (r.forgone_at_own_rate == null ? r.idle_days || 0 : 0), 0) };
  const t = totalsOf(s, s.cars);
  const days = rows.reduce((a, r) => a + (r.days_earning || 0), 0), trips = rows.reduce((a, r) => a + (r.trips || 0), 0), km = sum(rows, (r) => r.km);
  const cars = new Map();
  for (const r of s.cars.rows) for (const k of r.platforms.keys()) cars.set(k, (cars.get(k) || 0) + 1);
  return { ...without(answer, ['coverage']), basis: 'net_revenue', rows,
    by_platform: placedByPlatform(s, s.cars).map((p) => ({ ...p, money: p.net_revenue, vehicles: cars.get(p.platform) || 0, aed_per_km: rate(p.net_revenue, p.km) })),
    totals: { ...without(answer.totals, [...MIXED, 'unplaced_payouts', 'unplaced_pct', 'unplaced_note']), ...t, vehicles: rows.length, in_service,
      earning: n((r) => r.band === 'earning'), moved_unpaid: n((r) => r.band === 'moved_unpaid'), still: n((r) => r.band === 'still'),
      idle_but_documented: n((r) => r.band !== 'earning' && r.doc_days_left != null && r.doc_days_left >= 0),
      km, trips, bookings: rows.reduce((a, r) => a + (r.bookings || 0), 0), earning_vehicle_days: days,
      idle_vehicle_days: rows.reduce((a, r) => a + (r.idle_days || 0), 0),
      /* The idle days of the cars that have a rate: what the forgone figure is over. */
      idle_days_priced: rows.reduce((a, r) => a + (r.forgone_at_own_rate != null ? r.idle_days || 0 : 0), 0),
      aed_per_earning_day: rate(t.money, days), aed_per_km: rate(t.money, km), aed_per_trip: rate(t.money, trips),
      forgone_at_own_rate: sum(rows, (r) => r.forgone_at_own_rate) || null } };
}

/** /api/economics/drivers, on Net Revenue. */
export function driversOnNet(answer, s) {
  const by = new Map(s.drivers.rows.map((r) => [r.key, r]));
  const seen = new Set();
  const one = (base, r) => {
    const m = moneyOf(r, 'driver', NO_FARE_DRIVER);
    const km = r ? Math.round(r.km) || null : base.km ?? null;
    return { ...base, ...m, km, days_worked: base.days_worked ?? m.days_earning,
      aed_per_day_worked: rate(m.money, base.days_worked ?? m.days_earning), aed_per_km: rate(m.money, km), aed_per_trip: rate(m.money, m.trips),
      aed_per_measured_hour: rate(m.money, base.measured_hours_online),
      band: r && r.gross > 0 ? 'earning' : (base.completed || 0) > 0 || (r?.trips || 0) > 0 ? 'drove_unpaid' : 'idle' };
  };
  const rows = answer.rows.map((x) => { seen.add(x.key); return one(without(x, MIXED), by.get(x.key)); });
  const blank = Object.fromEntries(Object.keys(rows[0] || {}).map((k) => [k, null]));
  for (const r of s.drivers.rows) {
    if (seen.has(r.key)) continue;
    const d = splitRow(r, { by: 'driver' });
    rows.push(one({ ...blank, key: r.key, driver_ext_id: d.driver_ext_id, driver_name: d.driver_name || d.driver_ext_id, ids: d.ids, accounts: d.ids.length,
      platforms: d.platforms.map((p) => p.platform).sort(), bookings: r.bookings, completed: r.trips, days_worked: d.days, vehicles: r.plates.size, plates: [],
      alerts: 0, device_alerts: 0, bookings_per_day: rate(r.bookings, d.days, 1), availability_days: 0 }, r));
  }
  rows.sort((a, b) => (b.money ?? -Infinity) - (a.money ?? -Infinity) || String(a.driver_name).localeCompare(String(b.driver_name)));
  const n = (f) => rows.filter(f).length;
  const t = totalsOf(s, s.drivers);
  const days = rows.reduce((a, r) => a + (r.days_worked || 0), 0), trips = rows.reduce((a, r) => a + (r.trips || 0), 0), km = sum(rows, (r) => r.km);
  const timed = rows.filter((r) => r.measured_hours_online > 0);
  /* A driver with a fare and no measured Net Revenue leaves the hourly rate
     without its numerator, as it does every other total. */
  const hours = sum(timed, (r) => r.measured_hours_online), timedMoney = timed.some((r) => r.money == null && r.gross_revenue > 0) ? null : sum(timed, (r) => r.money);
  return { ...without(answer, ['coverage']), basis: 'net_revenue', rows, by_platform: placedByPlatform(s, s.drivers),
    totals: { ...without(answer.totals, [...MIXED, 'money_unstated', 'open_week_why', 'cash']), ...t, people: rows.length,
      earning: n((r) => r.band === 'earning'), drove_unpaid: n((r) => r.band === 'drove_unpaid'), idle: n((r) => r.band === 'idle'),
      bookings: rows.reduce((a, r) => a + (r.bookings || 0), 0), trips, km, worked_days: days,
      aed_per_day_worked: rate(t.money, days), aed_per_km: rate(t.money, km), aed_per_trip: rate(t.money, trips),
      measured_money: timed.length ? timedMoney : null, aed_per_measured_hour: timed.length ? rate(timedMoney, hours) : null } };
}

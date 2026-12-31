/* THE DRIVER AT A GLANCE — the tiles every team reads (2026-12-28).
   ─────────────────────────────────────────────────────────────────────
   The operator, under a picture of the Earnings tab with four tiles and half a
   row of nothing: "this should have more modals that will give required data to
   everyone at one glance", and then "remember terminology should be all
   consistent everywhere".

   api/public/driver_glance.js turns the answers a driver's page already reads
   into tiles, once, for the computer and the phone. Held here without a page:
   the names, the arithmetic, and what is said when an answer is missing, was
   refused, or never could be measured. The page itself, over the real routes
   and by hand, is test/driver_tabs_agree.test.mjs section 6.

   REVERSIONS (each run 2026-12-28, failed as named, then put back):
     driver_glance.js, a label typed instead of T./OPS.        → no tile types a name
     chargingOf(), `cost: null` read as nought                 → a charge with no amount
     carTiles(), `quiet()` always false                        → a refused read
     moneyTiles(), `worked` out of the Still owed test         → a driver without a booking */
import { readFileSync } from 'node:fs';
import { chargingOf, moneyTiles, targetTile, workTiles, carTiles, peopleTiles } from '../api/public/driver_glance.js';
import { T, OPS, DEF, OPS_DEF, RETIRED } from '../api/public/terms.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${JSON.stringify(x)?.slice(0, 500)}`)); };
const by = (tiles) => Object.fromEntries(tiles.filter(Boolean).map((t) => [t.label, t]));

console.log('\nthe names');
{
  const src = readFileSync(new URL('../api/public/driver_glance.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const typed = [...src.matchAll(/label: '([^']+)'/g)].map((m) => m[1]);
  const known = new Set([...Object.values(T), ...Object.values(OPS), ...RETIRED]);
  check('no tile types a name that terms.js has', !typed.some((l) => known.has(l) || [...known].some((k) => k.toLowerCase() === l.toLowerCase())), typed);
  check('every operations name has its one-line meaning', Object.values(OPS).every((n) => OPS_DEF[n]) && DEF[T.MONTH_TARGET], Object.values(OPS).filter((n) => !OPS_DEF[n]));
}

const fig = (label, key, v, o = {}) => ({ label, key, v, text: `AED ${v}`, note: 'by platform', na: null, ...o });
const D = (o = {}) => ({ worked: true, bookingsN: 25,
  k: { outcome_n: 25, completed: 24, trips_per_day: 1.04, completion_pct: 96, not_completed: 1, days_worked: 24, hours_online: 69, hours_on_job: 12, hours_days: 23, utilisation_pct: 17.4, avg_fare: 97.5, priced_trips: 24, priced_km: 240, priced_measured_revenue: 2340, priced_measured_trips: 24 },
  M: { figs: { gross: fig(T.GROSS_REVENUE, 'gross', 2340), commission: fig(T.PLATFORM_COMMISSION, 'commission', -585), net: fig(T.NET_REVENUE, 'net', 1900), tips: fig(T.TIPS, 'tips', 50), tolls: fig(T.TOLLS, 'tolls', 20), cash: fig(T.CASH_DRIVER, 'cash', 300) } },
  S: { days: [{ cash_trips: 2 }, { cash_trips: 1 }], places: { driver: { collected: 300 }, owed_platforms: { value: 120, lands: [{ platform: 'uber', on: '2026-12-28', amount: 100 }] }, owed_hotels: { value: 30 } } }, ...o });
const PD = { why: null, history_read: true, in_dates: { charges: 2, kwh: 32, cost: 50.4, cost_unknown: 0 } };

console.log('\nthe money');
{
  const m = by(moneyTiles(D(), { to: '#money', pd: PD }));
  check('the commission is said as a share of Gross Revenue', m[T.PLATFORM_COMMISSION].sub === '25% of Gross Revenue' || m[T.PLATFORM_COMMISSION].sub === '25.0% of Gross Revenue', m[T.PLATFORM_COMMISSION]);
  check('Net Revenue after charging cost is the one less the other, to the fils', m[T.AFTER_CHARGING].value === 'AED 1,849.60', m[T.AFTER_CHARGING]);
  check('Still owed adds the platforms and the hotels, and says what comes next and when', m[T.STILL_OWED].value === 'AED 150.00' && /AED 100\.00 from Uber due 28 Dec/.test(m[T.STILL_OWED].sub), m[T.STILL_OWED]);
  check('cash fares counts the cash trips', m[T.CASH_FARES].value === 'AED 300.00' && /^3 completed cash trips/.test(m[T.CASH_FARES].sub), m[T.CASH_FARES]);
  const least = by(moneyTiles(D(), { pd: { ...PD, in_dates: { ...PD.in_dates, cost_unknown: 1 } } }));
  check('a charge with no amount makes the cost "at least" and what is left "at most"', /^at least /.test(least[T.CHARGING_COST].value) && /^at most /.test(least[T.AFTER_CHARGING].value), least[T.CHARGING_COST]);
  check('no amount on any charge is not AED 0', chargingOf({ ...PD, in_dates: { charges: 2, kwh: 32, cost: null, cost_unknown: 2 } }).value === undefined && /no amount on any of the 2 charges/.test(chargingOf({ ...PD, in_dates: { charges: 2, cost: null } }).na));
  check('no wallet, a failed read and an account on no person are three reasons', new Set([chargingOf({ why: 'No PowerDrive charging wallet is linked to this driver.' }).na, chargingOf({ _err: new Error('x') }).na, chargingOf(null).na]).size === 3);
}
{
  const m = by(moneyTiles(D({ worked: false, k: {}, S: { days: [], places: { driver: { collected: 0 }, owed_platforms: { value: 0, lands: [] }, owed_hotels: { value: 0 } } } }), { pd: PD }));
  check('a driver without a booking is not told every platform has paid', m[T.STILL_OWED].na === 'no booking in these dates' && m[T.CASH_FARES].na === 'no booking in these dates', [m[T.STILL_OWED], m[T.CASH_FARES]]);
}
/* This year's date: a day of another year is written with its year. */
check('the target says the share, the two amounts and the day', targetTile({ so_far: { target: 5000, gross: 4000, pct: 80, through: `${new Date().getFullYear()}-12-27` } }).value === '80%' && /to 27 Dec$/.test(targetTile({ so_far: { target: 5000, gross: 4000, pct: 80, through: `${new Date().getFullYear()}-12-27` } }).sub));
check('…and nothing at all to a role that is not told what drivers earn', targetTile({ _err: { name: 'WithheldError' } }) === null && targetTile({ so_far: null, why_not: null }) === null);

console.log('\nthe work');
{
  const w = by(workTiles(D(), { days: { from: '2026-12-01', to: '2026-12-24' } }));
  check('of 24 days asked for', w[OPS.DAYS_WORKED].sub === 'of 24 days', w[OPS.DAYS_WORKED]);
  check('one hero, Trips Completed, of the bookings', w[OPS.TRIPS_COMPLETED].hero && /^of 25 bookings/.test(w[OPS.TRIPS_COMPLETED].sub), w[OPS.TRIPS_COMPLETED]);
  const far = by(workTiles(D(), { days: { from: '2026-12-01', to: '2099-12-31' } }));
  check('days that have not begun are not counted against the driver', !/of 2\d{4} days/.test(far[OPS.DAYS_WORKED].sub), far[OPS.DAYS_WORKED]);
  const w2 = by(workTiles(D({ k: { days_worked: 3, hours_online_absent: 'the hotel platform does not say' }, bookingsN: 4 })));
  check('no ending and no hours: the reasons, not nought', w2[OPS.TRIPS_COMPLETED].na && w2[OPS.ONLINE_HOURS].na === 'the hotel platform does not say' && w2[OPS.UTILIZATION].na, w2);
}

console.log('\nthe car, the papers and the people');
const prof = { person_id: 1, vehicles: [{ plate: 'T1', last_day: '2026-12-01' }, { plate: 'T2', last_day: '2026-12-20' }], standing: [{ platform: 'uber', can_earn: true }, { platform: 'bolt', can_earn: false }, { platform: 'yango', state: null }], banned_on: [] };
{
  const c = by(carTiles({ prof, k: {}, live: null, quality: { alerts: [], alerts_per_100km_absent: 'not measured — no tracker' }, unauthorized: { attributed: { total: 2, by_tier: { bracketed: 1 } }, coverage: { days_with_data: 5, days_in_window: 24, plates_held: 2 } },
    fines: { rows: [{ state: 'open' }, { state: 'withdrawn' }], totals: { open: 1, open_amount: 400, late: 1 } }, accidents: { totals: { accidents: 1, this_year: 1, claims_open: 0 } } }));
  check('no live status: the car last held, and the newest one', c.Car.value === 'T2' && /^last held/.test(c.Car.sub), c.Car);
  check('unauthorized trips say how many are proven and how many days were watched', c[OPS.UNAUTHORIZED].value === '2' && /1 proven by trip times · 5 of 24 days watched/.test(c[OPS.UNAUTHORIZED].sub), c[OPS.UNAUTHORIZED]);
  check('a fine that was withdrawn is not counted; one past its day is said', c.Fines.value === '1' && /1 not decided, AED 400\.00 · 1 past the day to pay/.test(c.Fines.sub), c.Fines);
  const none = by(carTiles({ prof, k: {}, live: null, quality: { _err: { name: 'WithheldError' } }, unauthorized: { _err: { status: 403 } }, fines: null, accidents: { _err: { status: 500 } } }));
  check('a refused read leaves no tile and no complaint', !(OPS.ALERT_RATE in none) && !(OPS.UNAUTHORIZED in none) && !('Fines' in none), Object.keys(none));
  const broke = by(carTiles({ prof, k: {}, live: null, quality: { _err: new Error('timeout') }, unauthorized: { _err: new Error('timeout') } }));
  check('…while one that failed says so', broke[OPS.ALERT_RATE].na && broke[OPS.UNAUTHORIZED].na, broke);
  const dark = by(carTiles({ prof, k: {}, live: null, quality: null, unauthorized: { attributed: { total: 0 }, coverage: { days_with_data: 0, plates_held: 1 } } }));
  check('no day watched is not nought unauthorized trips', dark[OPS.UNAUTHORIZED].value === undefined && /no seat sensor watched/.test(dark[OPS.UNAUTHORIZED].na), dark[OPS.UNAUTHORIZED]);
}
{
  const p = by(peopleTiles({ prof, category: { current: { category: 'company', subcategory: 'commissioned' }, tier: { tier: 'A' } }, papers: { today: '2026-12-28', documents: { visa: { expires: '2027-02-01' }, licence: { expires: '2026-12-01' }, passport: null } },
    notes: { counts: { all: 3, written_warning: 1, final_warning: 1, praise: 1, talk: 0 } }, complaints: { counts: { ever: 4, open: 1 } }, pay: { shown: false, why: 'x' } }));
  check('can take work: where, and where not; a platform that does not say is in neither', p['Can take work'].value === 'Uber' && p['Can take work'].sub === 'not on Bolt', p['Can take work']);
  check('the paper that ends first, that it has ended, and how many have no date', /1 Dec 2026/.test(p['Next paper to end'].value) && p['Next paper to end'].sub === 'Driving licence, it has ended · 1 paper with no date', p['Next paper to end']);
  check('warnings are the warnings, not every note', p.Warnings.value === '2', p.Warnings);
  check('the category in the words of the Driver category page, with the tier', /^Company · /.test(p['Driver category'].value) && p['Driver category'].sub === 'Tier A', p['Driver category']);
  check('complaints: all of them, and how many are open', p.Complaints.value === '4' && p.Complaints.sub === '1 not closed', p.Complaints);
  check('pay is closed until everybody signs in, and that is the reason given', /once signing in is required/.test(p[T.DRIVER_PAY].na), p[T.DRIVER_PAY]);
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

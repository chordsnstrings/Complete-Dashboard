/* The parts of a driver's money the API returns, and the two sentences the
   pages build from them.
   ───────────────────────────────────────────────────────────────────────
   This was driver_money_tiles.test.mjs. The four tiles it held (Net earnings,
   Cash in hand, Bank collection, Fares) left every page when the tabs moved to
   the money statement (Stage 5, 2026-12-25), and their module went with them on
   2026-12-26. What is kept is what a live page still depends on: the distance
   caption, the length of a window, and that /api/driver/kpis returns each part
   beside how many days it covers. */
import { avgKmSub } from '../api/public/ui.js';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

/* The payload /api/driver/kpis returns for that person on 2026-09-06, with the
   decomposition the endpoint now carries. */
const SEP6 = {
  trips: 10, bookings: 10, days_worked: 1, km: 100, avg_km: 16.7,
  trips_with_distance: 6, revenue: 415.23, priced_trips: 7, avg_fare: 59.32,
  completion_pct: 60.0, completed: 6, not_completed: 4, outcome_n: 10,
  reported_earnings: 311.52, cash_earnings: 4.00,
  accounted: 311.52, accounted_fares: null, accounted_payouts: 311.52,
  accounted_platforms: ['uber', 'yango'], accounted_bookings: 8,
  day_money: 448.44, day_stmt_net: 448.44, day_cash: 75.58,
  day_money_period_days: 7, window_days: 1, day_money_source: 'statement',
};

console.log('\nDistance: the caption names the denominator it used');
{
  const sub = avgKmSub(SEP6);
  check('the phone no longer says "16.7 km a booking" over 10 bookings',
    !/^16\.7 km a booking$/.test(sub), sub);
  check('…the measured denominator is named', /6/.test(sub), sub);
  const src = readFileSync('api/public/m/screens.js', 'utf8');
  check('and neither mobile tile hand-rolls the sentence any more',
    !/km a booking`/.test(src),
    'ui.js exports avgKmSub for exactly this, and its comment says the phone was ported without it');
  check('both of them call the shared helper',
    (src.match(/sub: avgKmSub\(k\)/g) || []).length === 2,
    'the driver profile and the vehicle profile');
}

console.log('\nthe window is as long as the window');
{
  const routes = readFileSync('api/driver_routes.js', 'utf8');
  /* win() widens the upper bound to 23:59:59.999, so differencing the two
     bounds and adding the inclusive +1 counted every window one day too long.
     Returning window_days is what made it visible: a single-day request
     answered 2. It had been the base coverage() divides a payout by whenever a
     channel has payouts and no bookings, so those channels under-reported. */
  check('both bounds are truncated to their date before being differenced',
    /isoDay\(p\[1\]\)/.test(routes) && /isoDay\(p\[0\]\)/.test(routes),
    'differencing a widened 23:59:59.999 bound against a bare date is 0.99999 of a day');
  /* Through isoDay, not String().slice(0, 10) — test/driver_day_keys.test.mjs
     bans that shape in this module because a pg DATE through String() reads
     "Tue Oct 01 2026 …", and it caught this fix on its first full run. */
  check('…through isoDay, which handles a Date as well as a string',
    !/const dayOf = \(v\) => String\(v\)\.slice/.test(routes));
  check('…and the off-by-one is written down where it was made',
    /every\s+window one day too long/.test(routes));

  /* The arithmetic itself, so a future edit cannot quietly reintroduce it. */
  const { isoDay } = await import('../src/sources/ledger.js');
  const days = (a, b) => Math.round(
    (Date.parse(`${isoDay(b)}T00:00:00Z`) - Date.parse(`${isoDay(a)}T00:00:00Z`)) / 86400000) + 1;
  check('one day is one day', days('2026-09-06', '2026-09-06 23:59:59.999') === 1,
    String(days('2026-09-06', '2026-09-06 23:59:59.999')));
  check('a week is seven', days('2026-09-01', '2026-09-07 23:59:59.999') === 7);
  check('and a month is thirty-one, not thirty-two',
    days('2026-08-08', '2026-09-07 23:59:59.999') === 31);
}


console.log('\nthe server returns the parts, so the cards are not inventing them');
{
  const routes = readFileSync('api/driver_routes.js', 'utf8');
  check('/api/driver/kpis reads the statement side off driver_day',
    /round\(sum\(stmt_net\)::numeric, 2\)\s+AS day_stmt_net/.test(routes));
  check('…the cash the driver kept',
    /round\(sum\(stmt_cash\)::numeric, 2\)\s+AS day_cash/.test(routes));
  check('…and how many days each part covers',
    /count\(\*\) FILTER \(WHERE stmt_cash IS NOT NULL\)::int\s+AS day_cash_days/.test(routes),
    'a part measured over fewer days than the total cannot be subtracted from it in silence');
  check('the parts come from driver_day, not from the statement table directly',
    /statements key on the NAME fold/.test(routes),
    'driver_statement_day carries a null driver_ext_id on most rows');
  check('/api/driver/daily returns the same parts, so the table and the tile agree',
    /k\.stmt_gross, k\.stmt_fees, k\.stmt_net, k\.cash, k\.payout, k\.payout_cash/.test(routes));
  /* AND THE TRIP FEED'S OWN CASH SIGNAL, without which the cash card shows a
     dash denying cash the feed has marked. Same predicate as #settlement, so
     both surfaces count the same rides. */
  check('…and the bookings the trip feed says were paid in cash',
    /FROM trip_ext WHERE \$\{TW\} AND driver_holds_cash/.test(routes)
      && /cash_bookings: cashTrips\?\.cash_bookings/.test(routes),
    'a statement-only cash card dashes for 14 people the feed proves held cash');
  check('…with what those rides were priced at, and on which channels',
    /cash_booking_value: num\(cashTrips\?\.cash_booking_value\)/.test(routes)
      && /cash_booking_platforms/.test(routes));
  /* The measurement that started all of this. */
  check('the residual that could not be explained is written down',
    /145\.80/.test(routes) && /the one term nobody could read|was the one term/.test(routes));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

/* BOLT: A QUOTED PRICE ON A BOOKING THAT NEVER RAN IS NOT A FARE (FIX-STATUS BQP)
   ─────────────────────────────────────────────────────────────────────────
   From September 2026 Bolt's portal writes the price QUOTED to the rider on a
   booking the rider cancelled, and every figure that sums trip.price counted
   it — 778 bookings, AED 44,966 by 17 Dec 2026; in November AED 13,132.80 on
   AED 29,188.50 of real Bolt fares. The portal's own `fare_finalised` says
   which prices are money (set on every finished ride, and on a ride that did
   not run exactly when a cancellation or no-show fee was charged).

     · portalRow keeps a price only for a finished ride or a finalised fee; a
       quote stays in raw.price;
     · sql/schema_v135.sql clears the quotes already stored — only portal
       rows, only rides that did not finish, only where nothing was finalised
       — and a second run changes nothing;
     · after it, has_fare and every sum(price) count the fees and not the
       quotes, Uber's cancellation fees are untouched, and the earnings
       breakdown lists the quote as left out.
   Synthetic data only. */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { applySchema } from './schema.mjs';
import { portalRow } from '../src/sources/bolt.js';
import { orderFacts } from '../src/sources/bolt_orders.js';
import { fiOrder } from './bolt_fi_fixtures.mjs';
import { withDbLock, BOOT_LOCK_WAIT } from '../src/rollup.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const C = { fleet: 'egari', companyId: 1, userId: 1 };
const T0 = 1793000000;                         // 2026-10-26, unix seconds
const order = (status, price, ff, fee = 0) => ({ status, price, fare_finalised: ff, cancellation_fee: fee,
  created: T0, driver: { id: 7, name: 'Test Quote' }, car_reg_number: 'B1', route: [], arrived_to_destinations: [] });

console.log('\nportalRow: a price is money only once Bolt finalised a fare');
const ran = portalRow(order('finished', 60, T0 + 900), C);
const quote = portalRow(order('client_cancelled', 55, 0), C);
const fee = portalRow(order('client_cancelled', 15.6, T0 + 120, 15.6), C);
const noShow = portalRow(order('client_did_not_show', 15.6, T0 + 300, 15.6), C);
const noShowQuote = portalRow(order('client_did_not_show', 40, 0), C);
const backup = portalRow(order('optional_ride_driver_did_not_respond', 27, 0), C);
check('a finished ride keeps its fare', ran.price === 60);
check('a booking the rider cancelled with nothing finalised has NO price \u2014 the 55 was a quote', quote.price === null, String(quote.price));
check('…and the quote is not lost: it stays in raw.price', quote.raw?.price === 55);
check('a cancellation fee Bolt finalised is kept', fee.price === 15.6);
check('a no-show fee Bolt finalised is kept', noShow.price === 15.6);
check('a no-show with nothing finalised is a quote too', noShowQuote.price === null);
check('any other status with a price and nothing finalised is a quote', backup.price === null);

console.log('\nsql/schema_v135.sql: the quotes already stored are cleared, nothing else');
const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
await applySchema(db);
let seq = 0;
const put = (platform, status, price, raw, day = '2026-11-05') => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, status, price, currency, raw)
   VALUES ($1, $2, 'egari', 'B1', 'd-quote', 'Test Quote', $3::timestamptz, $4, $5, 'AED', $6::jsonb)`,
  [platform, `q${++seq}`, `${day}T10:00:00+04:00`, status, price, raw == null ? null : JSON.stringify(raw)]);
await put('bolt', 'finished', 60, { price: 60, fare_finalised: T0 + 900 });                     // q1 kept
await put('bolt', 'client_cancelled', 55, { price: 55, fare_finalised: 0 });                    // q2 CLEARED
await put('bolt', 'client_cancelled', 15.6, { price: 15.6, fare_finalised: T0 + 120, cancellation_fee: 15.6 }); // q3 kept
await put('bolt', 'client_did_not_show', 15.6, { price: 15.6, fare_finalised: T0 + 300 });     // q4 kept
await put('bolt', 'optional_ride_driver_rejected', 27, { price: 27, fare_finalised: '0' });     // q5 CLEARED
await put('bolt', 'client_cancelled', 44, { fleet_integration: { kind: 'test' } });             // q6 kept: not a portal row
await put('bolt', 'Finished', 70, { price: 70, fare_finalised: 0 });                            // q7 kept: a finished ride
await put('uber', 'rider_cancelled', 17.5, { uber_payments: {} });                              // q8 kept: Uber's fee
await put('yango', 'cancelled', 3, null);                                                       // q9 kept
const MIG = readFileSync('sql/schema_v135.sql', 'utf8');
/* The migration ran once already, inside applySchema, on an empty table —
   run it now over the rows, as production's boot does over its own. */
await db.exec(MIG);
const after = Object.fromEntries((await q(`SELECT external_id, price::float AS price, raw->>'price' AS quote FROM trip ORDER BY external_id`))
  .map((r) => [r.external_id, r]));
check('the rider-cancelled quote is cleared', after.q2.price === null, JSON.stringify(after.q2));
check('…and kept in raw', after.q2.quote === '55');
check('a backup-offer status with a quote and nothing finalised is cleared', after.q5.price === null, JSON.stringify(after.q5));
check('a finished ride, a finalised cancellation fee and a no-show fee are kept',
  after.q1.price === 60 && after.q3.price === 15.6 && after.q4.price === 15.6, JSON.stringify([after.q1, after.q3, after.q4]));
check('the migration leaves a Bolt row the portal never served (no fare_finalised) to its own feed', after.q6.price === 44);
check('a finished ride is never touched, whatever its fare_finalised says', after.q7.price === 70);
check('Uber\u2019s and Yango\u2019s cancellation fees are not touched', after.q8.price === 17.5 && after.q9.price === 3);
const before2 = JSON.stringify(await q('SELECT external_id, price FROM trip ORDER BY external_id'));
await db.exec(MIG);
check('a second run changes nothing', JSON.stringify(await q('SELECT external_id, price FROM trip ORDER BY external_id')) === before2);
check('the migration is registered, so production runs it', readFileSync('src/schema_files.js', 'utf8').includes("'schema_v135.sql'"));

console.log('\nwhat the figures read afterwards');
const [f] = await q(`SELECT round(sum(price) FILTER (WHERE has_fare AND platform = 'bolt')::numeric, 2)::float AS bolt_fares,
                            count(*) FILTER (WHERE has_fare AND platform = 'bolt')::int AS bolt_priced,
                            round(sum(price) FILTER (WHERE NOT is_complimentary AND platform = 'bolt')::numeric, 2)::float AS bolt_revenue
                       FROM trip_ext`);
/* q1 60 + q3 15.6 + q4 15.6 + q6 44 + q7 70 = 205.2 — the fees, not the 55 or the 27. */
check('has_fare counts the fares and the fees, not the quotes (205.20)', f.bolt_fares === 205.2 && f.bolt_priced === 5, JSON.stringify(f));
check('a sum(price) that never asks has_fare reads the same \u2014 the fix is in the data, not in one of ninety queries',
  f.bolt_revenue === 205.2, JSON.stringify(f));

console.log('\nthe fleet-integration feed cannot put a price back (the review of 2026-12-17)');
/* A price this feed fills is protected from the portal's NULL for good
   (keepFiFills), so it must never price a booking that did not run. */
const fiCancelled = orderFacts(fiOrder(3, { order_status: 'client_cancelled', order_price: { ride_price: 55, commission: null, net_earnings: null } }));
const fiFinished = orderFacts(fiOrder(4, { order_status: 'finished', order_price: { ride_price: 60, commission: 15, net_earnings: 45 } }));
check('an order that did not run gives no price, whatever ride_price says', fiCancelled && fiCancelled.price === null, JSON.stringify(fiCancelled?.price));
check('…an order that ran keeps its ride_price', fiFinished && fiFinished.price === 60, JSON.stringify(fiFinished?.price));
check('…and the order\u2019s own figures are still recorded as Bolt sent them', fiCancelled?.money?.ride_price === 55);

console.log('\nthe deploy\u2019s full rollup is not dropped (the review of 2026-12-17)');
/* The migration changes trip.price; only a FULL pass carries that into
   driver_day for months older than 14 days, and a tier month past its 5th
   computed before it would be final with the quotes in it. The boot pass
   waits for the lock (bounded) instead of skipping. */
const fakeDb = (lockFree) => {
  const log = [];
  return { log, connect: async () => ({
    query: async (sql) => {
      log.push(sql.replace(/\s+/g, ' ').trim());
      if (/pg_try_advisory_lock/.test(sql)) return { rows: [{ got: lockFree }] };
      if (/SELECT pg_advisory_lock/.test(sql) && !lockFree) throw new Error('canceling statement due to lock timeout');
      return { rows: [] };
    },
    release: () => {},
  }) };
};
const busyTry = fakeDb(false); let ranTry = false;
await withDbLock(busyTry, async () => { ranTry = true; });
check('a pass that does not wait still skips when the lock is held', !ranTry && busyTry.log.some((l) => /pg_try_advisory_lock/.test(l)));
const freeWait = fakeDb(true); let ranWait = false;
await withDbLock(freeWait, async () => { ranWait = true; }, { wait: BOOT_LOCK_WAIT });
check('a waiting pass takes the lock with a bound, runs, unlocks and resets the bound',
  ranWait && freeWait.log.includes(`SET lock_timeout = '${BOOT_LOCK_WAIT}'`) && freeWait.log.some((l) => /^SELECT pg_advisory_lock\(/.test(l))
  && freeWait.log.some((l) => /pg_advisory_unlock/.test(l)) && freeWait.log.includes('RESET lock_timeout'), JSON.stringify(freeWait.log));
const busyWait = fakeDb(false); let ranBusy = false;
const r = await withDbLock(busyWait, async () => { ranBusy = true; }, { wait: BOOT_LOCK_WAIT });
check('…and when the bound runs out it is skipped, the bound reset, nothing run', r === null && !ranBusy && busyWait.log.includes('RESET lock_timeout'));
const INDEX = readFileSync('src/index.js', 'utf8');
check('the pass at boot is the one that waits', /refreshRollups\(\{ waitForLock: true \}\)\.catch\(\(e\) => log\.error\('scheduler', 'rollup at boot'/.test(INDEX));
check('…and only that one: the safety net and the nightly pass still skip',
  /refreshRollups\(\{ days: 14 \}\)/.test(INDEX) && /'40 22 \* \* \*', \(\) => refreshRollups\(\)/.test(INDEX));

await db.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

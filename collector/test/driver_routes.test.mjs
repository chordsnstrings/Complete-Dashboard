/* Per-driver detail API, end to end: a real express app, a real Postgres, real
   HTTP. The awkward part these endpoints exist to handle is that one person is
   several records — an Uber UUID, a Yango id, a name spelled two ways — so the
   fixture below deliberately contains that mess and the assertions check that
   the page adds up to one human rather than three. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import express from 'express';
import { readFileSync } from 'node:fs';
import { driverRoutes } from '../api/driver_routes.js';
import { refreshPayouts, refreshStatements } from '../src/rollup.js';

const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

await applySchema(db);

/* ── fixture ──────────────────────────────────────────────────────────────
   Amina drives on Uber as `u-amina` and on Yango as `y-amina`, and Yango
   spells her name with the surname doubled. Bilal is a separate person with a
   similar workload, present so percentile ranks have something to rank against. */
const UBER = 'u-amina', YANGO = 'y-amina', OTHER = 'u-bilal';

const trip = (platform, ext, drv, name, plate, dayISO, hour, opts = {}) => q(
  `INSERT INTO trip (platform,external_id,fleet_id,plate,driver_ext_id,driver_name,requested_at,ended_at,
                     distance_km,duration_s,status,product,payment_type,price,
                     pickup_lat,pickup_lng,pickup_addr,dropoff_lat,dropoff_lng)
   VALUES ($1,$2,'ecosine',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
  [platform, ext, plate, drv, name,
   `${dayISO}T${String(hour).padStart(2, '0')}:00:00+04:00`,
   `${dayISO}T${String(hour).padStart(2, '0')}:24:00+04:00`,
   opts.km ?? 9, opts.dur ?? 1440, opts.status ?? 'completed',
   opts.product ?? 'UberX', opts.pay ?? 'card', opts.price ?? 38,
   opts.lat ?? 25.204, opts.lng ?? 55.271, /* The real shape a provider returns: "<building or street> - <community> -
      <city> - <country>". The community is the SECOND segment, which is why
      every page in this product keys an area on it. This fixture used to carry
      a two-part string with the area first, which is the one shape that made
      split_part(addr, ' - ', 1) look right — on the live fleet it produced one
      row per building: "12 Cluster E", "9 Marasi Dr", trailing " &" fragments
      and all. */
   opts.addr ?? 'Marina Walk - Dubai Marina - Dubai - UAE',
   opts.dlat ?? 25.118, opts.dlng ?? 55.200]);

// Amina, Uber: 8 trips/day across 2026-08-10..14, starting at 07:00
let n = 0;
for (const day of ['2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13', '2026-08-14'])
  for (let i = 0; i < 8; i++)
    await trip('uber', `u${n++}`, UBER, 'Amina Rashid', 'L46174', day, 7 + i,
      { km: 6 + i, price: 25 + i * 4 });
// …one cancelled, and one long airport run so the distance buckets have spread
await trip('uber', 'u-cx', UBER, 'Amina Rashid', 'L46174', '2026-08-12', 16, { status: 'rider_cancelled', km: 0, price: 0 });
await trip('uber', 'u-air', UBER, 'Amina Rashid', 'L46174', '2026-08-13', 17,
  { km: 42, price: 160, addr: 'Terminal 3 - Dubai International Airport - Dubai - UAE', lat: 25.253, lng: 55.365 });
// Amina, Yango: same person, doubled surname, different vehicle
for (let i = 0; i < 5; i++)
  await trip('yango', `y${i}`, YANGO, 'Amina Rashid Rashid', 'L36397', '2026-08-15', 18 + (i % 5),
    { km: 12, price: 55, product: 'Comfort', pay: 'cash' });
// Bilal: the peer
for (let i = 0; i < 12; i++)
  await trip('uber', `o${i}`, OTHER, 'Bilal Noor', 'L41435', '2026-08-11', 8 + (i % 10), { km: 5, price: 20 });

await q(`INSERT INTO driver_compliance (platform,driver_ext_id,fleet_id,full_name,phone,licence_no,licence_expires,state)
         VALUES ('yango',$1,'ecosine','Amina Rashid Rashid','+9715000','DL-77','2026-11-30','active')`, [YANGO]);

/* SEEDED HERE, NOT BESIDE ITS ASSERTIONS, because api/identity_links.js caches
   the link table for 30 seconds (TTL_MS) and this suite makes many requests
   before reaching the fold test. A link written later is invisible to every
   request inside that window, and the assertion would fail for a reason that
   has nothing to do with what it is testing. See "the account fold closes"
   below for what these three ids are and why they are REAL register ids. */
const HOTEL = '67483c64055e070d7910012f';   // register: keep  (hotel)
const UBERX = 'ba5e864f-6035-469c-97a1-db3e4a087385'; // register: merge (uber)
const BOLTX = 'b-chain';                    // link table only, -> HOTEL

/* ONE driver_compliance row, for the LINK-ALIAS account only.
   ─────────────────────────────────────────────────────────────────────────
   It has to exist because resolve() builds a profile from a name it finds in
   trip / driver_compliance / driver_performance, and a link-only id has none,
   so it answers 404 and cannot be used as a door. And it has to be THIS id,
   because the broken direction is entering from the alias side: the old code
   ran mergedIds over the seeds and THEN linkedIds over the result, so seeded
   on bolt it returned [bolt] from the register, added hotel from the link, and
   never offered hotel back to the register — uber was unreachable. Seeded on
   uber it worked, which is why a fixture that only tests that door proves
   nothing (measured: the revert passes).

   HOTEL and UBERX deliberately get NO compliance row, so the name search
   cannot join them and the closure is the only thing that can. This adds
   exactly one person to the directory; the count below moves 2 -> 3. */
await q(`INSERT INTO driver_compliance (platform, driver_ext_id, full_name, state)
         VALUES ('bolt',$1,'Chain Alias Person','active')`, [BOLTX]);
/* The link that chains: bolt folds INTO hotel, and the register then pairs
   hotel with uber. Two hops from bolt to uber. */
await q(`INSERT INTO driver_identity_link
           (alias_ext_id, alias_platform, alias_name, canonical_ext_id,
            canonical_platform, canonical_name, canonical_key, basis, evidence)
         VALUES ($1,'bolt','Mohammed Alsous',$2,'hotel','MOHAMMED A A ALSOOS',
                 'mohammed alsoos','shared_phone','synthetic fixture for the fold closure')
         ON CONFLICT DO NOTHING`, [BOLTX, HOTEL]);


await q(`INSERT INTO driver_performance (platform,fleet_id,driver_ext_id,driver_name,plate,period_start,period_end,
           trips,hours_online,hours_on_trip,acceptance_rate,cancellation_rate,earnings,cash_earnings,rating)
         VALUES ('uber','ecosine',$1,'Amina Rashid','L46174','2026-08-13','2026-08-13',8,9.5,6.4,0.91,0.04,410,0,4.87)`,
  [UBER]);
await q(`INSERT INTO driver_earnings_component (platform,driver_ext_id,period_start,period_end,category,parent,amount,driver_name)
         VALUES ('uber',$1,'2026-08-10','2026-08-16','net_fare','earnings',1200,'Amina Rashid'),
                ('uber',$1,'2026-08-10','2026-08-16','tip','earnings',96,'Amina Rashid'),
                ('uber',$1,'2026-08-10','2026-08-16','your_earnings',NULL,1200,'Amina Rashid')`, [UBER]);
/* A FILED week carries Uber's own root (your_earnings), as every closed week on
   production does (2026-12-17, CAL-M1b): a period priced from REST net_fare
   alone is root_priced = false — the running week's tail, unpaid since the
   last daily payout — which every statement reader now leaves out. The root
   equals the net line here, so no figure below moves. */
/* The payout and statement tables are collector-filled (src/rollup.js); the
   fixture plays the collector. /api/driver/earnings reads the derived
   statement days rather than the raw components, because Uber answers this
   fleet on two surfaces whose report windows overlap and summing them counts
   the same day twice. */
await refreshPayouts(db);
await refreshStatements(db);

// custody + alerts so the quality tab has vehicle-linked events to attribute
// Two custody rows for L46174 on the 13th — one per platform. Alert and
// telemetry joins must not multiply by that row count.
await q(`INSERT INTO vehicle_driver_day (plate,day,driver_ext_id,platform,driver_name,trips,km,revenue,is_primary)
         VALUES ('L46174','2026-08-13',$1,'uber','Amina Rashid',9,120,400,true),
                ('L46174','2026-08-13',$2,'yango','Amina Rashid Rashid',1,10,45,false),
                ('L36397','2026-08-15',$2,'yango','Amina Rashid Rashid',5,60,275,true)`, [UBER, YANGO]);
await q(`INSERT INTO alert (platform,external_id,plate,alert_type,occurred_at)
         VALUES ('fms','a1','L46174','Harsh Braking','2026-08-13T09:00:00+04:00'),
                ('fms','a2','L46174','Overspeed','2026-08-13T10:00:00+04:00'),
                ('fms','a3','L41435','Overspeed','2026-08-13T10:00:00+04:00')`);
await q(`INSERT INTO telemetry_snapshot (source,plate,captured_at,lat,lng,speed)
         VALUES ('cabman','L46174','2026-08-13T12:00:00+04:00',25.10,55.18,0),
                ('cabman','L46174','2026-08-13T12:05:00+04:00',25.10,55.18,0),
                ('cabman','L46174','2026-08-13T12:10:00+04:00',25.10,55.18,1)`);

/* ── app under test ─────────────────────────────────────────────────────── */
const app = express();
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(500).json({ error: String(e) }));
const endOfDay = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d} 23:59:59.999` : d);
driverRoutes(app, { q, wrap, endOfDay });
const server = app.listen(0);
const port = server.address().port;
const W = 'from=2026-08-01&to=2026-08-31';
const get = async (p) => {
  const r = await fetch(`http://127.0.0.1:${port}${p}`);
  return { status: r.status, body: await r.json() };
};

/* ── identity resolution ────────────────────────────────────────────────── */
const prof = await get(`/api/driver/profile?id=${UBER}&${W}`);
check('profile resolves', prof.status === 200, JSON.stringify(prof.body).slice(0, 120));
check('the two platform ids fold into one person', prof.body.ids?.length === 2, String(prof.body.ids));
check('display name prefers the fuller spelling', prof.body.name === 'Amina Rashid Rashid', prof.body.name);
check('both platforms listed', ['uber', 'yango'].every((p) => prof.body.platforms.includes(p)), String(prof.body.platforms));
check('trip span covers both accounts', prof.body.span.trips === 47, String(prof.body.span?.trips));
check('vehicles from custody', prof.body.vehicles.length === 2, String(prof.body.vehicles.length));
/* Pinned to the row, not to its licence number. This read
   `compliance[0]?.licence_no === 'DL-77'`, and DL-77 stopped leaving the route
   the day /api/driver/profile began withholding identity documents from a
   caller with no token — see test/driver_identity.test.mjs. The property is
   that the yango compliance record is ATTACHED to the folded person; the
   number was only how the row was recognised. Phone and expiry both survive
   redaction, so either identifies it, and the withholding is asserted too so
   the row cannot pass this check by being empty. */
const comp = prof.body.compliance?.[0];
check('compliance record attached',
  comp?.platform === 'yango' && String(comp.licence_expires).slice(0, 10) === '2026-11-30'
  && comp.phone === '+9715000',
  JSON.stringify(comp));
check('…with the licence number withheld from an unauthenticated caller',
  !('licence_no' in (comp || {}))
  && (prof.body.identity_withheld || []).includes('licence_no'),
  JSON.stringify(prof.body.identity_withheld));
check('accounts break down per platform', prof.body.accounts.length === 2, String(prof.body.accounts.length));

const other = await get(`/api/driver/profile?id=${OTHER}&${W}`);
check('a different person is NOT merged in', other.body.ids?.length === 1 && other.body.name === 'Bilal Noor', other.body.name);
check('unknown id 404s', (await get('/api/driver/profile?id=nope')).status === 404);

/* ── kpis and shift shape ───────────────────────────────────────────────── */
const k = (await get(`/api/driver/kpis?id=${UBER}&${W}`)).body;
check('kpi trips match', k.trips === 47, String(k.trips));
check('days worked counted in Dubai time', k.days_worked === 6, String(k.days_worked));
// five Uber days start at 07:00 and the Yango day at 18:00 → median 7, not the 9.8 mean
check('typical start is the median first-trip hour, not the mean', Math.round(k.median_start_h) === 7, String(k.median_start_h));
check('trips per day derived', k.trips_per_day > 0);
check('platform hours carried through', +k.hours_online === 9.5, String(k.hours_online));
check('utilisation = on-trip / online', k.utilisation_pct === 67.4, String(k.utilisation_pct));
check('cancellation percentage counted', +k.cancel_pct > 0, String(k.cancel_pct));

/* ── daily spine ────────────────────────────────────────────────────────── */
const daily = (await get(`/api/driver/daily?id=${UBER}&${W}`)).body;
check('one row per working day', daily.length === 6, String(daily.length));
const d13 = daily.find((r) => r.day.startsWith('2026-08-13'));
check('the airport day carries the long trip', +d13.km > 80, String(d13?.km));
check('first hour recorded for the day', Math.round(d13.first_hour) === 7, String(d13?.first_hour));
check('platform hours joined onto the day', +d13.hours_online === 9.5, String(d13?.hours_online));
check('plates listed per day', d13.plates === 'L46174', d13?.plates);

/* ── heatmap ────────────────────────────────────────────────────────────── */
const hm = (await get(`/api/driver/heatmap?id=${UBER}&${W}`)).body;
check('heatmap has weekday/hour cells', hm.length > 5 && hm[0].dow != null && hm[0].h != null);
check('heatmap hours are Dubai local', hm.every((c) => c.h >= 0 && c.h <= 23));

/* ── standing vs fleet ──────────────────────────────────────────────────── */
const st = (await get(`/api/driver/standing?id=${UBER}&${W}`)).body;
check('peer population folds ids to people', st.n_peers === 2, String(st.n_peers));
const trips = st.metrics.find((m) => m.key === 'trips');
check('own trips counted across both platforms', trips.value === 47, String(trips?.value));
check('higher trips → higher percentile', trips.percentile === 100, String(trips?.percentile));
const cancel = st.metrics.find((m) => m.key === 'cancel');
check('cancellation is inverted (lower is better)', cancel.percentile < 100, String(cancel?.percentile));

/* ── territory ──────────────────────────────────────────────────────────── */
const terr = (await get(`/api/driver/territory?id=${UBER}&${W}`)).body;
check('pickup clusters returned', terr.pickups.length >= 2, String(terr.pickups.length));
check('busiest pickup first', terr.pickups[0].n >= terr.pickups[terr.pickups.length - 1].n);
check('named areas are the community, not the building number',
  terr.areas.some((a) => a.area === 'Dubai Marina')
  && terr.areas.some((a) => a.area === 'Dubai International Airport'),
  JSON.stringify(terr.areas.slice(0, 3)));
/* One cluster on a map beside a table of pickups across 25 areas is not a
   contradiction — most channels report no coordinate at all — but the page
   could not say so, and its "no positioned trips" note fired only at zero. */
check('the map says how much of the work it could place',
  terr.coverage.bookings > 0 && terr.coverage.positioned <= terr.coverage.bookings
  && terr.coverage.positioned_pct != null,
  JSON.stringify(terr.coverage));
/* Waiting spots are the movement rollup's (2026-11-24): minutes in the
   driver's own hours, keyed by person. This fixture's driver is on no
   person, so there are none — and the answer says why rather than drawing
   the car's whole day from its stationary fixes, as it used to
   (test/movement_rollup.test.mjs carries the built case). */
check('waiting spots are not counted from the car\'s stationary fixes any more', terr.idle.length === 0, JSON.stringify(terr.idle));
check('…and an account on no person is told why it has none', /on no person/.test(terr.idle_absent || ''), String(terr.idle_absent));

/* ── mix ────────────────────────────────────────────────────────────────── */
const mix = (await get(`/api/driver/mix?id=${UBER}&${W}`)).body;
check('distance buckets ordered short→long', mix.distance[0].label === '0–3 km' || mix.distance[0].label === '3–7 km', mix.distance[0]?.label);
check('the 42km airport run lands in 30–60 km', mix.distance.some((b) => b.label === '30–60 km' && b.n === 1));
check('product mix spans both platforms', mix.product.length === 2, String(mix.product.length));
check('payment mix includes cash from Yango', mix.payment.some((p) => p.label === 'cash'));

/* ── earnings ───────────────────────────────────────────────────────────── */
const e = (await get(`/api/driver/earnings?id=${UBER}&${W}`)).body;
/* Three since the week carries Uber's root (CAL-M1b): your_earnings, net_fare, tip. */
check('earnings components returned', e.components.length === 3, String(e.components.length));
check('tip rate computed against fare', e.tip_pct === 8, String(e.tip_pct));
check('platform periods listed', e.periods.length === 1);

/* ── quality ────────────────────────────────────────────────────────────── */
const qy = (await get(`/api/driver/quality?id=${UBER}&${W}`)).body;
check('cancellations broken out', qy.cancels.some((c) => c.status === 'rider_cancelled'));
// L46174 has two alerts on the 13th and two custody rows for that day; L41435's
// alert belongs to someone else. Two events, counted once each.
check('only alerts for vehicles they held that day', qy.alerts.reduce((a, r) => a + r.n, 0) === 2, JSON.stringify(qy.alerts));
check('harsh events normalised per 100km', qy.alerts_per_100km > 0, String(qy.alerts_per_100km));

/* ── raw records ────────────────────────────────────────────────────────── */
/* Paged, not capped. A bare array could not say whether ten rows were all of
   them or the first ten of two hundred, and the Trips tab printed "the server
   sent the 500 newest" — true, and unusable, because 500 of how many? */
const page = (await get(`/api/driver/trips?id=${UBER}&${W}&limit=10`)).body;
const tr = page.rows;
check('trip list honours the limit', tr.length === 10, String(tr.length));
check('and reports how many there actually are, so the page can say "10 of N"',
  page.total > tr.length, JSON.stringify({ total: page.total, shown: page.shown }));
check('and says so as a flag, not only by arithmetic a renderer could invert',
  page.truncated === true);
check('trips come back newest first', new Date(tr[0].requested_at) >= new Date(tr[1].requested_at));
/* The offset is what turns the cap into a page. Without it the reader is told
   what they cannot see and given no way to see it. */
const p2 = (await get(`/api/driver/trips?id=${UBER}&${W}&limit=10&offset=10`)).body;
check('an offset returns the NEXT page rather than the same one',
  p2.rows.length && p2.rows[0].external_id !== tr[0].external_id,
  JSON.stringify([tr[0]?.external_id, p2.rows[0]?.external_id]));
check('and the total does not move between pages',
  p2.total === page.total, JSON.stringify([page.total, p2.total]));
check('the last page reports itself as the last one',
  ((await get(`/api/driver/trips?id=${UBER}&${W}&limit=1000`)).body).truncated === false);
const cust = (await get(`/api/driver/custody?id=${UBER}&${W}`)).body;
// Three rows for two vehicles: L46174 twice on the 13th (uber + yango), L36397 once.
check('custody lists every platform row', cust.rows.length === 3, String(cust.rows.length));
check('custody covers both vehicles', new Set(cust.rows.map((c) => c.plate)).size === 2,
  [...new Set(cust.rows.map((c) => c.plate))].join(','));
// 60 of 256 rows reached the Activity tab with nothing saying so.
check('and says how many there are, so a 400-row cap cannot read as the record',
  cust.total === 3 && cust.truncated === false, JSON.stringify([cust.total, cust.truncated]));

/* ── directory ──────────────────────────────────────────────────────────── */
const dir = (await get(`/api/drivers/directory?${W}`)).body;
/* 3, not 2: the fold fixture above adds one compliance-only person (the
   link-alias account that the closure test needs as a door). */
check('directory lists people, not accounts', dir.length === 3, String(dir.length));
const amina = dir.find((r) => /Amina/.test(r.driver_name));
check('directory folds cross-platform trips', amina.trips === 47, String(amina?.trips));
check('directory carries every id for the person', amina.ids.length === 2, String(amina?.ids?.length));
check('directory sorted by trips', dir[0].trips >= dir[1].trips);
check('licence state surfaced in the directory', amina.state === 'active' || amina.licence_expires != null);

/* ── the directory must not hide the people worth finding ────────────────
   It was built FROM the trip table, so a driver who took nothing in the window
   had no row at all — under a panel headed "All drivers". Sixty-four of the
   people missing that way had an expired licence, which is precisely who an
   operator opens this page to find. */
{
  await q(`INSERT INTO driver_compliance (platform, driver_ext_id, full_name, licence_no,
             licence_expires, state)
           VALUES ('hotel','ghost-1','Never Drove Here','AE777','2026-01-01','active')`);
  const all = (await get(`/api/drivers/directory?${W}`)).body;
  const ghost = all.find((r) => r.driver_name === 'Never Drove Here');
  check('a driver with no trip in the window still has a row', !!ghost,
    all.map((r) => r.driver_name).join(' | '));
  check('and is marked as not active in it rather than shown as a zero',
    ghost.active_in_window === false && ghost.trips === 0);
  check('their expired licence is still visible', ghost.licence_expires != null);
  check('"no trip this window" and "never driven" are different facts',
    ghost.ever_driven === false && amina.ever_driven === true,
    `${ghost.ever_driven} / ${amina.ever_driven}`);
}

/* ── a folded person carries their own numbers, not one account's ──────── */
{
  const dir2 = (await get(`/api/drivers/directory?${W}`)).body;
  const a = dir2.find((r) => /Amina/.test(r.driver_name));
  check('completion is recomputed over the whole person, not copied from one account',
    a.completion_pct === (a.bookable ? Math.round((a.completed / a.bookable) * 100) : null),
    `${a.completed}/${a.bookable} -> ${a.completion_pct}`);
  check('the counts behind it are carried through the fold',
    a.completed <= a.bookable && a.bookable > 0, `${a.completed}/${a.bookable}`);
  // Days worked on one platform and not another must not be discarded.
  check('days are the union across a person\'s accounts, not the max of them',
    a.days >= Math.max(...dir2.filter((r) => r.ids.length === 1).map((r) => r.days), 0)
    || a.ids.length === 1, String(a.days));
}

/* ── the window is Dubai days, like every other endpoint ───────────────── */
{
  // A trip at 01:00 Dubai on the 15th is 21:00 UTC on the 14th. Bound as a raw
  // timestamptz it falls outside a window that starts on the 15th.
  await q(
    `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name,
       requested_at, status, distance_km)
     VALUES ('uber','tz-1','ecosine','L1',$1,
             (SELECT max(driver_name) FROM trip WHERE driver_ext_id = $1),
             '2026-08-15T01:00:00+04:00','completed',9)`,
    [UBER]);
  const narrowDir = (await get('/api/drivers/directory?from=2026-08-15&to=2026-08-15')).body;
  const a = narrowDir.find((r) => /Amina/.test(r.driver_name));
  check('a 01:00 Dubai trip is inside a window that starts that day',
    !!a && a.trips > 0, JSON.stringify(narrowDir.map((r) => [r.driver_name, r.trips])));
}

/* ── window filtering actually filters ──────────────────────────────────── */
const narrow = (await get(`/api/driver/kpis?id=${UBER}&from=2026-08-15&to=2026-08-15`)).body;

/* Six, and it used to be five.
   ─────────────────────────────────────────────────────────────────────────
   The block above inserts a trip at 01:00 Dubai on the 15th to prove the
   directory counts it. /api/driver/kpis did NOT: its window predicate bound
   requested_at as a raw timestamp in a UTC session, so a one-day window over
   the 15th began at 04:00 Dubai and the 01:00 trip fell outside it. Two panels
   on one screen, over one window, disagreeing about how many trips a person
   took — which is what this expectation of 5 recorded.

   Both bound the Dubai calendar day now. The trip is in the window because it
   happened in the window. */
check('a one-day window returns only that day', narrow.trips === 6, String(narrow.trips));
check('…and the 01:00 Dubai trip is in it, as it is in the directory',
  narrow.trips === (await get('/api/driver/kpis?id=' + UBER + '&day=2026-08-15')).body.trips,
  'a `day` and a one-day from/to must be the same window');
check('date-only `to` includes the whole day', narrow.days_worked === 1, String(narrow.days_worked));

/* ── a utilisation of 437% ────────────────────────────────────────────────
   The ratio is on-job hours over online hours, and the two came from
   different day sets: on_job_h lands on every day carrying on-job minutes,
   online_h only on days carrying online minutes, and both were summed
   unfiltered before dividing. Production showed one driver at 483 online
   hours against 2,112.5 on-job — 437.4% — which is not a busy driver but two
   questions answered as one.

   Seeded here as the exact shape that produces it: a day with on-job minutes
   and no online minutes at all. */
{
  await q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, trips, completed, cancelled,
             km, online_min, idle_online_min, on_job_min)
           VALUES ($1, '2026-08-20', 'ecosine', 4, 4, 0, 40, 600, 200, 400),
                  ($1, '2026-08-21', 'ecosine', 4, 4, 0, 40, NULL, NULL, 900)`, [UBER]);
  const u = (await get(`/api/driver/kpis?id=${UBER}&from=2026-08-20&to=2026-08-21`)).body;
  check('a day with on-job minutes and no online minutes cannot push utilisation over 100',
    u.utilisation_pct == null || u.utilisation_pct <= 100,
    `${u.utilisation_pct}% — ${u.hours_on_job}h on job over ${u.hours_online}h online`);
  /* The ratio's halves must describe the same days: 400 minutes of on-job on
     the one day that also reports online minutes. */
  check('…because the ratio is taken over the days that carry both',
    Math.abs(Number(u.hours_on_job) - 400 / 60) < 0.05,
    `hours_on_job ${u.hours_on_job}, expected ${(400 / 60).toFixed(2)}`);
  /* And the work on the other day is not thrown away — it is returned under a
     name that says what it is, so no panel has to choose between a wrong
     ratio and a missing total. */
  check('the whole window’s on-job hours are still reported, separately',
    Math.abs(Number(u.hours_on_job_all_days) - 1300 / 60) < 0.05,
    `hours_on_job_all_days ${u.hours_on_job_all_days}, expected ${(1300 / 60).toFixed(2)}`);
  check('…with its own day count, so the two totals can never be read as one',
    u.hours_on_job_days === 2, String(u.hours_on_job_days));
}

/* ── payout coverage is measured against the days worked, not the calendar ──
   /api/driver/kpis built its per-channel rows from a SELECT that never asked
   for booking_days — the identical omission /api/vehicle/kpis carried, and
   coverage() in api/income_sql.js reads booking_days > 0 ? booking_days :
   windowDays, so a missing column silently divides the payout's day count by
   the length of the CALENDAR window. A person who worked seven days of a
   fortnight and holds a statement covering all seven read 50% instead of
   100%, dropped out of the payout branch, and had their income reported as
   the platform's GROSS fares — money that is gross of a commission measured
   at exactly 25% on every priced Uber row and that nobody ever received.
   Swept across the vehicle ledger the same defect put AED 64,548.64 of excess
   on 45 of 98 plates for 2026-08; the driver ledger divides the same payouts
   the same wrong way.

   Its own database and its own person, because the fixture above is wired
   into a dozen assertions about identity folding and percentile peers and an
   extra driver would move all of them. Zayn works the first seven days of a
   fourteen-day window and is paid for exactly those seven, so the two
   denominators are 7 and 14 and the verdict differs between them. His trips
   carry a fare as well, which is what makes the wrong denominator expensive
   rather than merely mislabelled: AED 1,400 of gross fares stand beside the
   AED 3,500 that actually arrived. */
console.log('\npayout coverage is measured over the days the channel worked');
{
  const mix = new PGlite();
  await applySchema(mix);
  const mq = (t, pr = []) => mix.query(t, pr).then((r) => r.rows);
  for (let d = 1; d <= 7; d++) {
    for (const h of [9, 15]) {
      await mq(
        `INSERT INTO trip (platform,external_id,fleet_id,plate,driver_ext_id,driver_name,
           requested_at,ended_at,distance_km,status,price)
         VALUES ('uber',$1,'ecosine','M200','p-zayn','Zayn Malik',$2,$3,12,'completed',100)`,
        [`z${d}-${h}`,
          `2026-08-0${d}T${h}:00:00+04:00`, `2026-08-0${d}T${h}:40:00+04:00`]);
    }
  }
  await mq(`INSERT INTO driver_performance (platform,fleet_id,driver_ext_id,driver_name,plate,
              period_start,period_end,trips,distance_km,earnings,cash_earnings)
            VALUES ('uber','ecosine','p-zayn','Zayn Malik','M200',
                    '2026-08-01','2026-08-07',14,168,3500,0)`);
  await refreshPayouts(mix);

  const mixApp = express();
  driverRoutes(mixApp, { q: mq, wrap, endOfDay });
  const mixServer = mixApp.listen(0);
  const mixPort = mixServer.address().port;
  const z = await (await fetch(`http://127.0.0.1:${mixPort}`
    + '/api/driver/kpis?id=p-zayn&from=2026-08-01&to=2026-08-14')).json();

  /* The fixture has to be the shape the defect needs or the checks under it
     pass for the wrong reason: seven worked days inside a fourteen-day window,
     a statement over those same seven, and fares on every booking. */
  check('the fixture really does work half the window and get paid for all of it',
    z.days_worked === 7 && z.trips === 14 && Number(z.priced_trips) === 14,
    JSON.stringify([z.days_worked, z.trips, z.priced_trips]));
  /* The payout is the money. A fare on a commission channel is the gross the
     rider paid; this person's channel was paid for every day they worked, so
     there is no coverage shortfall to report and nothing to fall back to. */
  check('a payout covering every day worked is the basis, so the income is the net payout',
    Number(z.accounted) === Number(z.accounted_payouts) && z.accounted_fares == null,
    JSON.stringify([z.accounted, z.accounted_fares, z.accounted_payouts]));
  /* And the same verdict from the other side: none of it may be filed as
     money that has not been collected. Against the 14-day calendar this read
     50% and all fourteen bookings were reported as uncollected. */
  check('and none of it is reported as money still to be collected',
    z.undercovered_bookings === 0 && z.undercovered_payouts == null,
    JSON.stringify([z.undercovered_bookings, z.undercovered_payouts,
      z.undercovered_platforms]));

  mixServer.close(); await mix.close();
}

/* ── THE FOLD MUST NOT DEPEND ON WHICH ACCOUNT YOU ENTER BY ────────────────
   resolve() ran mergedIds over the seeds and THEN linkedIds over the result,
   one pass of each. An id the LINK table introduces was therefore never
   offered back to the REGISTER, so a person whose two sources chain — link
   reaches an id, and the register pairs THAT id with a third — was only whole
   from one direction.

   Measured on production 2026-09-22, person 249 (Mohammed A A Alsoos): the
   register pairs hotel 67483c64…012f with uber ba5e864f…, and the link table
   holds {hotel, bolt} separately. Entered on bolt — the canonical account,
   which is exactly what `?person=` uses — mergedIds(bolt) returns [bolt],
   linkedIds adds hotel, and hotel is the id the register pairs with uber. It
   arrived one step after the register pass had ended. So ?id=<uber> returned
   four accounts and ?person=249 returned two, with 198.4 online hours and 140
   trips missing from that person's own page.

   REAL REGISTER IDS, deliberately. docs/COVERAGE.md records the trap: "A
   FIXTURE MUST USE A REAL REGISTER ID TO REPRODUCE IT" — invented ids are not
   in api/identity_map.js, mergedIds returns them unchanged, and the chain this
   is about never forms. */
console.log('\nthe account fold closes, whichever door it is entered by');
{
  const HOTEL = '67483c64055e070d7910012f';
  const UBERX = 'ba5e864f-6035-469c-97a1-db3e4a087385';
  const BOLTX = 'b-chain';
  const seen = {};
  /* Only the two doors that HAVE a record. `b-chain` exists in the link table
     and nowhere else, and resolve() builds a profile from a name it finds in
     trip / driver_compliance / driver_performance — a link-only id has none,
     so it answers 404. That is pre-existing and correct; it is not what this
     block is about. */
  for (const [door, ext] of [['bolt', BOLTX], ['hotel', HOTEL], ['uber', UBERX]]) {
    const r = await get(`/api/driver/profile?id=${encodeURIComponent(ext)}`);
    seen[door] = ((r.body && r.body.ids) || []).slice().sort();
  }
  /* THE TWO-HOP CHAIN, which is the whole defect: uber pairs with hotel in the
     REGISTER, and hotel pairs with bolt in the LINK table. One pass of each,
     register first, never offered hotel back to the link table when entered
     from uber — nor bolt back to the register when entered from hotel. */
  /* THE DIRECTION THAT WAS BROKEN. Seeded on the link alias, the register
     partner is two hops away — link to hotel, register to uber — and one pass
     of each never made the second hop. */
  check('entering by the LINK ALIAS reaches the register partner, two hops away',
    seen.bolt.includes(UBERX), JSON.stringify(seen.bolt));
  check('entering by the link canonical reaches the register partner',
    seen.hotel.includes(UBERX), JSON.stringify(seen.hotel));
  check('all three doors return the SAME account set',
    JSON.stringify(seen.bolt) === JSON.stringify(seen.hotel)
    && JSON.stringify(seen.hotel) === JSON.stringify(seen.uber), JSON.stringify(seen));
  /* "All three" until 2026-10-08, when the operator's review gave the real
     person behind HOTEL two more register accounts (his Bolt 6628504 and
     Yango 518aacd8…, FROM_REVIEW). The property is the same one: the closure
     returns EVERY account — the register's whole set for him plus the link's
     one — and not the two a single pass reaches. */
  const { mergedIds } = await import('../api/identity_map.js');
  const every = [...new Set([...mergedIds(HOTEL), BOLTX])].sort();
  check('…and that set is every account — the register\'s and the link\'s — not two',
    JSON.stringify(seen.bolt) === JSON.stringify(every) && every.length === 5,
    JSON.stringify(seen.bolt));
}


/* ── Cash collected is cash taken (2026-10-20, docs/FIXLIST DR3) ───────────
   The Earnings tab's Cash collected tile read the fare of every cash-PAID
   booking, cancelled ones included; "Excel ⤓ this driver" reads trip_cash —
   completed cash trips at Uber's own cash-collected figure, the fare
   otherwise. /api/driver/kpis now sends trip_cash's count and total, and the
   tile reads them first. One completed Uber cash trip whose fare is 40 and
   whose cash collected (fare plus a toll the rider paid in cash) is 45, and
   one cancelled cash booking priced 15.
   REVERSION (run 2026-10-20): read the tile's figure from trip_ext's cash
   bookings again (FROM trip_ext … AND driver_holds_cash, sum(price)) — "one
   completed cash trip" and "at Uber's figure" fail with 2 and 55. */
{
  await trip('uber', 'cash-ok', 'u-cashy', 'Cash Driver', 'L10001', '2026-08-20', 10, { pay: 'cash', price: 40 });
  await q(`UPDATE trip SET raw = '{"uber_payments":{"cash_collected":-45}}'::jsonb WHERE external_id = 'cash-ok'`);
  await trip('uber', 'cash-cx', 'u-cashy', 'Cash Driver', 'L10001', '2026-08-20', 12, { pay: 'cash', price: 15, status: 'rider_cancelled' });
  const ck = (await get('/api/driver/kpis?id=u-cashy&from=2026-08-20&to=2026-08-20')).body;
  check('Cash collected: one completed cash trip, the cancelled cash booking not counted', ck.cash_trips === 1 && ck.cash_bookings === 2, JSON.stringify(ck));
  check('…at Uber\u2019s own cash-collected figure, not the fare', Number(ck.cash_taken) === 45, String(ck.cash_taken));
  /* Since WTM1b (2026-12-24) the Earnings tab's cash tile is "Cash collected
     by the driver", the money statement's places.driver.collected
     (api/public/earnglance.js) — which the route sums from the same trip_cash
     view (api/where_money_routes.js), so the tile still reads cash TAKEN, the
     Excel's figure, and never the cash bookings' fares. REVERSION: read the
     tile from k.cash_booking_value, or the route from trip_ext's cash
     bookings, and one of the two checks fails. */
  const glanceSrc = readFileSync('api/public/earnglance.js', 'utf8');
  const routeSrc = readFileSync('api/where_money_routes.js', 'utf8');
  const stmt = routeSrc.slice(routeSrc.indexOf("app.get('/api/driver/money-statement'"));
  /* Since Stage 5 it is one line, "Cash held by driver", places.driver.value:
     what was collected less what was handed in or paid by card. */
  check('the driver\u2019s cash is the statement\u2019s place, not any older figure',
    /const D = S\.places\.driver;/.test(glanceSrc) && /const v = N\(D\.value\);/.test(glanceSrc)
    && !/cash_booking_value|cash_earnings/.test(glanceSrc.replace(/\/\*[\s\S]*?\*\//g, '')));
  check('…which the money statement sums from trip_cash, cash taken', /sum\(cash_amount\) AS cash, count\(\*\)::int AS trips\s+FROM trip_cash/.test(stmt));
}

server.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

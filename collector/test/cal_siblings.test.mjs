/* SIBLINGS THE INDEPENDENT REVIEWERS FOUND AND LEFT (FIX-STATUS SIB1..SIB8,
   2026-12-17). Each is a calculation, or a stated reason, that was not true:

     SIB1  the driver page's heatmap, mix, standing and territory — and the
           partner-concentration finding — summed or averaged trip.price over
           complimentary rides, after CAL-R8 took them out of /api/mix
     SIB2  a whole Uber week's Left over was explained as "tips, Salik and
           Uber's adjustments" whatever its sign; tips and Salik only add
     SIB3  #optimise's footer said every figure is over the channels chosen,
           while its online-hour figures are the availability feed's channel
     SIB4  the custody rebuild upserted and never swept, so a key
           custody_live stopped producing kept its last row
     SIB5  /api/supply/balance (and /api/slot) counted an occurrence of every
           weekday-hour of today, including the hours still to come
     SIB6  payout_days counted days with a payout ROW, including Yango
           summaries that carry no money (CAL-M2's rule, PAYOUT_MONEY_DAY)
     SIB7  /api/revenue components_span.days was first→last, so a week
           missing from the middle counted as covered
     SIB8  the driver kpis' "unstated bookings" floor read driver_day on the
           booking's own account, where the statement may not be (CAL-M3)

   A real schema (PGlite) and the real routes; synthetic people, accounts and
   plates only. Each check was run against the code with its fix reverted and
   seen to fail — the reversions are recorded beside the checks. */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { dubaiIso } from '../src/util.js';
import { HAS_FARE_SQL } from '../api/income_sql.js';
import { wholeWeekWhy } from '../api/earnings_breakdown_routes.js';
import { rebuildCustody } from '../src/custody.js';
import { pool } from '../src/db.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = JSON.stringify;
const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine'), ('egari', 'Egari') ON CONFLICT DO NOTHING`);

let tn = 0;
const trip = (o) => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at,
                     distance_km, status, price, payment_type, pickup_addr, pickup_lat, pickup_lng, partner_name, raw)
   VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $7::timestamptz + interval '20 minutes',
           $8, 'completed', $9, $10, $11, $12, $13, $14, '{}'::jsonb)`,
  [o.platform || 'hotel', `sib${++tn}`, o.fleet || 'egari', o.plate || 'L91001', o.drv, o.name || 'Test Sibling',
    o.at, o.km ?? 5, o.price ?? null, o.pay ?? null, o.addr ?? null, o.lat ?? null, o.lng ?? null, o.partner ?? null]);

/* ══ SIB1 fixtures ═════════════════════════════════════════════════════════
   One hotel driver, six bookings on Tue 10 Nov: four charged (100, 50, 30,
   20 = 200) and two complimentary (80, 70 = 150) — 350 by sum(price), 200 by
   has_fare. All 5 km, all picked up at one spot in Dubai Marina, all for one
   property; a second property has one charged booking of 50. */
const MARINA = { addr: 'Shop 1 - Dubai Marina - Dubai - UAE', lat: 25.08, lng: 55.14 };
for (const [i, price, pay] of [[0, 100, 'card'], [1, 50, 'cash'], [2, 30, 'card'], [3, 20, 'card'],
  [4, 80, 'foc-complimentary'], [5, 70, 'FOC']]) {
  await trip({ drv: 'h-sib1', at: `2026-11-10T${String(10 + i).padStart(2, '0')}:00:00+04:00`, price, pay,
    partner: 'Test Property A', ...MARINA });
}
await trip({ drv: 'h-sib1b', name: 'Test Sibling Other', at: '2026-11-11T10:00:00+04:00', price: 50, pay: 'card',
  partner: 'Test Property B' });
/* Every payment spelling the rule has to agree on, outside every window. */
for (const pay of ['cash', 'Card', 'FOC', 'foc-complimentary', ' complimentary', 'COMPLIMENTARY', 'room-charge', null]) {
  await trip({ drv: 'h-sib1x', at: '2026-01-05T10:00:00+04:00', price: 10, pay });
}
await trip({ drv: 'h-sib1x', at: '2026-01-05T11:00:00+04:00', price: null, pay: 'card' });

/* ══ SIB2 fixtures: three whole Uber weeks, one of each sign ═══════════════ */
await q(`INSERT INTO driver (id, full_name) VALUES (50, 'Test Week Person'), (60, 'Test Yango Person'),
                                                  (80, 'Test Two Accounts')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES
  ('uber', 'su-1', 50, 'human:test'), ('yango', 'sy-1', 60, 'human:test'),
  ('uber', 'su8-a', 80, 'human:test'), ('uber', 'su8-b', 80, 'human:test')`);
const stmt = async (ext, day, { net, cash, tips = null, salik = null }) => {
  await q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed, money, money_source,
                                  stmt_net, stmt_cash, stmt_tips, stmt_salik)
           VALUES ($1, $2::date, 'egari', '{uber}', 3, 3, $3, 'statement', $3, $4, $5, $6)`, [ext, day, net, cash, tips, salik]);
  await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, net, cash, tips, salik, source, period_days)
           VALUES ('uber', 'egari', 'Test Week Person', $1, $2::date, $3, $4, $5, $6, 'uber_rest', 7)`, [ext, day, net, cash, tips, salik]);
};
const payday = (ext, day, v) => q(
  `INSERT INTO driver_payout_day (platform, driver_ext_id, day, period_start, period_end, period_days, period_earnings, earnings, fleet_id)
   VALUES ('uber', $1, $2::date, $2::date, $2::date, 1, $3, $3, 'egari')`, [ext, day, v]);
const D = (n) => `2026-11-${String(n).padStart(2, '0')}`;
for (let d = 2; d <= 8; d++) {            // net 700, cash 70: owed 630; paid 7 × 92 = 644 → +14
  await stmt('su-1', D(d), { net: 100, cash: 10, tips: d === 4 ? 2 : null, salik: d === 5 ? 4.2 : null });
  await payday('su-1', D(d), 92);
}
for (let d = 9; d <= 15; d++) {           // net 700, cash 70: owed 630; paid 7 × 80 = 560 → −70, tips 5 beside it
  await stmt('su-1', D(d), { net: 100, cash: 10, tips: d === 10 ? 5 : null });
  await payday('su-1', D(d), 80);
}
for (let d = 16; d <= 22; d++) {          // net 350, cash 420: the driver owes Uber 70; paid 0
  await stmt('su-1', D(d), { net: 50, cash: 60 });
}
await payday('su-1', D(16), 0);
/* The page is addressed by a person who drove: one Uber booking of his. */
await trip({ platform: 'uber', drv: 'su-1', name: 'Test Week Person', plate: 'L91002', at: '2026-11-03T10:00:00+04:00', price: null });

/* ══ SIB5 fixtures: a window that ends TODAY ═══════════════════════════════
   One Uber driver online 23:00–23:30 Dubai seven days ago, and online from
   00:00 today. Today's weekday is the weekday of seven days ago, so its 23:00
   has happened once unless it is already 23:00 now; its 00:00 twice. */
const dDay = (n) => dubaiIso(new Date(Date.now() + n * 864e5));
const ev = (at, status) => q(
  `INSERT INTO driver_timeline_event (platform, fleet_id, driver_ext_id, at, kind, status, state)
   VALUES ('uber', 'ecosine', 'u-sib5', $1::timestamptz, 'status', $2, '')`, [at, status]);
await ev(`${dDay(-7)}T23:00:00+04:00`, 'ONLINE');
await ev(`${dDay(-7)}T23:30:00+04:00`, 'OFFLINE');
await ev(`${dDay(0)}T00:00:00+04:00`, 'ONLINE');
await ev(`${dDay(0)}T00:20:00+04:00`, 'OFFLINE');
const [{ h: nowHour }] = await q(`SELECT extract(hour FROM now() AT TIME ZONE 'Asia/Dubai')::int AS h`);
const [{ dow: todayDow }] = await q(`SELECT extract(dow FROM $1::date)::int AS dow`, [dDay(0)]);

/* ══ SIB6 fixtures: a Yango account, one day with money and two without ═══ */
await q(`INSERT INTO driver_payout_day (platform, driver_ext_id, driver_name, day, period_start, period_end, period_days, earnings, cash_earnings, fleet_id)
         VALUES ('yango', 'sy-1', 'Test Yango Person', '2026-11-03', '2026-11-03', '2026-11-03', 1, 120, NULL, 'egari'),
                ('yango', 'sy-1', 'Test Yango Person', '2026-11-04', '2026-11-04', '2026-11-04', 1, NULL, NULL, 'egari'),
                ('yango', 'sy-1', 'Test Yango Person', '2026-11-05', '2026-11-05', '2026-11-05', 1, NULL, NULL, 'egari')`);
for (const d of ['03', '04', '05']) {
  await trip({ platform: 'yango', drv: 'sy-1', name: 'Test Yango Person', plate: 'L91006', at: `2026-11-${d}T09:00:00+04:00`, price: 40, pay: 'card' });
}

/* ══ SIB7 fixtures: two report weeks of four, the middle two missing ═══════ */
for (const [ps, pe] of [['2026-11-02', '2026-11-08'], ['2026-11-23', '2026-11-29']]) {
  await q(`INSERT INTO driver_earnings_component (platform, driver_ext_id, period_start, period_end, category, parent, amount, fleet_id)
           VALUES ('uber', 'su-1', $1::date, $2::date, 'fare', 'earnings', 500, 'egari')`, [ps, pe]);
}

/* ══ SIB8 fixtures: one person, two Uber accounts, one day ════════════════
   The booking is on su8-b and carries no fare (Uber's export has none); the
   day's statement is filed on su8-a, which is also driver_day's owner row. */
await trip({ platform: 'uber', drv: 'su8-b', name: 'Test Two Accounts', plate: 'L91008', at: '2026-11-18T10:00:00+04:00', price: null });
await trip({ platform: 'uber', drv: 'su8-a', name: 'Test Two Accounts', plate: 'L91008', at: '2026-11-18T09:00:00+04:00', price: null });
await q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed, money, money_source, stmt_net)
         VALUES ('su8-a', '2026-11-18', 'egari', '{uber}', 2, 2, 90, 'statement', 90)`);
await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, net, source, period_days)
         VALUES ('uber', 'egari', 'Test Two Accounts', 'su8-a', '2026-11-18', 90, 'uber_rest', 7)`);

const api = await mountAll(db);
const get = async (path) => (await api.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
const NOV = 'from=2026-11-01&to=2026-11-30';

/* ══ SIB1 ══════════════════════════════════════════════════════════════════ */
console.log('\nSIB1  a complimentary ride is not revenue on the driver page either');
{
  const rows = await q(`SELECT external_id, payment_type, has_fare, ${HAS_FARE_SQL()} AS mine FROM trip_norm WHERE driver_ext_id = 'h-sib1x'`);
  const off = rows.filter((r) => r.has_fare !== r.mine);
  check(`HAS_FARE_SQL agrees with trip_norm.has_fare on all ${rows.length} spellings`, rows.length === 9 && off.length === 0, j(off));
}
const heat = await get(`/api/driver/heatmap?id=h-sib1&${NOV}`);
const heatRev = (heat || []).reduce((a, r) => a + Number(r.revenue || 0), 0);
check('heatmap: revenue over the six bookings is the four charged, 200 — not 350',
  heatRev === 200 && (heat || []).reduce((a, r) => a + r.trips, 0) === 6, j(heat));
/* REVERSION (run 2026-12-17): heatmap back on round(sum(price)) -> 350. */
const mix = await get(`/api/driver/mix?id=h-sib1&${NOV}`);
const b37 = (mix.distance || []).find((r) => r.label === '3–7 km');
check('mix: the 3–7 km bucket is 6 trips, revenue 200 and average fare 50',
  b37?.n === 6 && Number(b37.revenue) === 200 && Number(b37.avg_fare) === 50, j(b37));
const foc = (mix.payment || []).find((r) => r.label === 'foc-complimentary');
const hotel = (mix.platform || []).find((r) => r.label === 'hotel');
check('mix: the complimentary payment row carries no revenue, and the channel row 200',
  foc?.n === 1 && foc.revenue == null && Number(hotel?.revenue) === 200, j([foc, hotel]));
/* REVERSION (run 2026-12-17): mix back on sum(price)/avg(price) -> 350, 58.33,
   foc-complimentary 80, hotel 350. */
const terr = await get(`/api/driver/territory?id=h-sib1&${NOV}`);
const spot = (terr.pickups || [])[0];
const area = (terr.areas || []).find((a) => a.area === 'Dubai Marina');
check('territory: the pickup spot and its area average the charged fares, 50 — not 58.33',
  Number(spot?.avg_fare) === 50 && Number(area?.avg_fare) === 50, j([spot, area]));
/* REVERSION (run 2026-12-17): avg(price) unfiltered on pickups and in placedAt -> 58.33 both. */
const st = await get(`/api/driver/standing?id=h-sib1&${NOV}`);
const rev = (st.metrics || []).find((m) => m.key === 'revenue');
check('standing: "Revenue booked" ranks the 200 charged, not 350', Number(rev?.value) === 200, j(rev));
/* REVERSION (run 2026-12-17): standing back on sum(price) -> 350. */
{
  /* The partner-concentration finding: its impact_aed is the top property's
     revenue. src/insights.js reads the pool; pointed at this database. */
  pool.query = (t, p) => db.query(t, p);
  const { computeInsights } = await import('../src/insights.js');
  await computeInsights({ from: '2026-11-01', to: '2026-11-30' });
  const [pc] = await q(`SELECT entity_id, impact_aed FROM insight WHERE code = 'partner_concentration'`);
  check('partner concentration: the top property\'s impact is what it was charged, 200 — not 350',
    pc?.entity_id === 'Test Property A' && Number(pc.impact_aed) === 200, j(pc));
  /* REVERSION (run 2026-12-17): partnerMix back on sum(price) -> 350. */
}

/* ══ SIB2 ══════════════════════════════════════════════════════════════════ */
console.log('\nSIB2  a whole Uber week\'s Left over is explained by its sign');
const mb = await get('/api/driver/money-breakdown?person=50&from=2026-11-02&to=2026-11-22');
const [w1, w2, w3] = mb.uber?.weeks || [];
check('three whole weeks', [w1, w2, w3].every((w) => w?.whole) && w1.week_start === '2026-11-02' && w3.week_start === '2026-11-16',
  j(mb).slice(0, 600));
check('paid more than net less cash (+14): the tips, Salik and adjustments, with their amounts',
  w1?.residual === 14 && /also carries tips \(AED 2\.00\), Salik \(AED 4\.20\)/.test(w1.why || ''), j(w1));
check('paid LESS (−70): said as a shortfall, and tips are not offered as its cause',
  w2?.residual === -70 && /Uber paid AED 70\.00 less/.test(w2.why || '') && /do not explain it/.test(w2.why || '')
  && !/also carries/.test(w2.why || ''), j(w2));
/* Review of SIB2: on production the week after a short one is paid on
   average AED 75 more above net less cash than other weeks, so a shortfall
   may be pay dated into the next week; the sentence may not assert that
   money was taken off. */
check('…and it does not assert a deduction the data cannot show',
  /whether it was taken off or paid in a later week/.test(w2?.why || '') && !/says what was taken off/.test(w2?.why || ''), j(w2?.why));
/* REVERSION (review, 2026-12-17): "says what was taken off" restored -> fails. */
check('cash above net: the driver owed Uber the 70, and the Left over beside it is not called tips',
  w3?.owed_after_cash === -70 && w3.residual === 70 && /owed Uber AED 70\.00/.test(w3.why || '') && !/also carries/.test(w3.why || '')
  && /payout rows come to AED 70\.00 more than the net less the cash kept/.test(w3.why || '') && !/paid into the bank/.test(w3.why || ''), j(w3));
/* REVERSION (run 2026-12-17): the route's why back on the one sentence ->
   the second and third checks fail (both read "the payout carries tips …"). */
check('a week with no tips names Salik alone, and never a nought',
  /^the payout also carries Salik \(AED 4\.20\) and Uber's own adjustments/.test(wholeWeekWhy({ net: 700, cash: 70, kept: 630, residual: 9, tips: 0, salik: 4.2 })));
/* REVERSION (run 2026-12-26): the filter on r2(v) out -> "tips (AED 0.00)", fails. */
check('within AED 1 either way is agreement, not tips',
  /matches .* to within AED 1/.test(wholeWeekWhy({ net: 700, cash: 70, kept: 630, residual: -0.4, tips: 3 })));
/* Cash above net, the way Uber actually files it (review of SIB2): the debt
   arrives as NEGATIVE daily payouts. Production week of 2026-11-23: net
   42.81, cash 67.08 (owed 24.27), payouts −24.98, Left over −0.71; week of
   2026-09-14: net 274.52, cash 319.24 (owed 44.72), payouts −49.31, Left
   over −4.59. Nothing was paid into the bank in either, so the sentence may
   not say what was paid "is set against that debt": it states the debt, then
   explains the Left over by its own sign. */
{
  const settled = wholeWeekWhy({ net: 42.81, cash: 67.08, kept: -24.27, residual: -0.71 });
  check('cash above net, debt taken back by negative payouts: the debt, then agreement — not money paid into the bank',
    /owed Uber AED 24\.27/.test(settled) && /matches .* to within AED 1/.test(settled) && !/paid into the bank/.test(settled), settled);
  const over = wholeWeekWhy({ net: 274.52, cash: 319.24, kept: -44.72, residual: -4.59 });
  check('…and where Uber took more than the debt, the shortfall is said beside it',
    /owed Uber AED 44\.72/.test(over) && /Uber paid AED 4\.59 less/.test(over) && !/paid into the bank/.test(over), over);
  /* REVERSION (review, 2026-12-17): the first version's terminal sentence
     for cash above net ("what Uber paid into the bank is set against that
     debt here") -> both checks fail. */
}
{
  const src = readFileSync(new URL('../api/public/earnwhere.js', import.meta.url), 'utf8');
  check('the Uber caption no longer says every whole week is net less cash plus tips',
    !/net less cash is what Uber '\s*\+\s*'pays, plus the tips/.test(src) && /less means the row says why/.test(src));
}

/* ══ SIB3 ══════════════════════════════════════════════════════════════════ */
console.log('\nSIB3  #optimise\'s footer is true of the figures above it');
const sliceFn = (file, name) => {
  const src = readFileSync(new URL(`../api/public/${file}`, import.meta.url), 'utf8');
  const at = src.indexOf(`function ${name}(`);
  const end = src.indexOf('\n}\n', at);
  return at < 0 ? '() => ""' : src.slice(at, end + 2);
};
const stubs = {
  fmt: (v) => String(v), countOf: (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`,
  sourceLabel: (s) => ({ uber: 'Uber', bolt: 'Bolt' }[s] || s), dayStr: (d) => d,
};
const live = (file, name) => new Function('ctx', `with (ctx) { return (${sliceFn(file, name)}); }`)(
  new Proxy(stubs, { has: (t, k) => !(k in globalThis) || k in t, get: (t, k) => (k in t ? t[k] : () => '') }));
{
  const foot = live('optimise.js', 'optimiseFoot');
  const opt = { areas_seen: 3, slots_seen: 40 };
  const none = foot(opt, { job_platforms: ['uber'], measured: { narrower_than_window: false, days: 30 } }, null);
  check('no chip: the online-hour figures are named as Uber\'s alone',
    /except what is measured against drivers’ online hours/.test(none) && /over Uber alone/.test(none), none);
  /* REVERSION (run 2026-12-17): the old footer string back -> fails. */
  const narrow = foot(opt, { job_platforms: ['uber'], measured: { narrower_than_window: true, days: 31 } }, '');
  check('…and over the days the feed covers when that is less than the window', /over the 31 days that feed covers/.test(narrow), narrow);
  const uber = foot(opt, { job_platforms: ['uber'], measured: null }, 'uber');
  const bolt = foot(opt, { job_platforms: [], measured: null }, 'bolt');
  check('under the feed\'s own chip, or a chip with no feed, there is no exception to state',
    !/except/.test(uber) && !/except/.test(bolt) && /3 areas were read, in 40 pairs of an area and an hour/.test(uber), j([uber, bolt]));
}

/* ══ SIB4 ══════════════════════════════════════════════════════════════════ */
console.log('\nSIB4  the custody rebuild sweeps what custody_live no longer produces');
{
  await trip({ platform: 'bolt', fleet: 'ecosine', drv: 'b-sib4', name: 'Test Custody', plate: 'L91004', at: '2026-10-07T10:00:00+04:00', price: 20, pay: 'card' });
  await trip({ platform: 'bolt', fleet: 'ecosine', drv: 'b-sib4', name: 'Test Custody', plate: 'L91004', at: '2026-10-08T10:00:00+04:00', price: 20, pay: 'card' });
  await rebuildCustody({ from: '2026-10-07', to: '2026-10-08', db });
  const before = await q(`SELECT day::text FROM vehicle_driver_day WHERE plate = 'L91004' ORDER BY day`);
  /* The portal's own row supersedes the stand-in: src/sources/bolt_orders.js deletes it. */
  await q(`DELETE FROM trip WHERE platform = 'bolt' AND plate = 'L91004' AND requested_at::date = '2026-10-08'`);
  /* A row outside the window rebuilt is not this pass's to judge. */
  await q(`INSERT INTO vehicle_driver_day (plate, day, driver_ext_id, platform, driver_name, fleet_id, trips, is_primary)
           VALUES ('L91004', '2026-10-01', 'b-sib4', 'bolt', 'Test Custody', 'ecosine', 1, true)`);
  await rebuildCustody({ from: '2026-10-07', to: '2026-10-08', db });
  const after = await q(`SELECT day::text, computed_at IS NOT NULL AS stamped FROM vehicle_driver_day WHERE plate = 'L91004' ORDER BY day`);
  check('both days built at first', j(before.map((r) => r.day)) === '["2026-10-07","2026-10-08"]', j(before));
  check('the superseded day is gone; the day it still produces stays, stamped',
    after.some((r) => r.day === '2026-10-07' && r.stamped) && !after.some((r) => r.day === '2026-10-08'), j(after));
  /* REVERSION (run 2026-12-17): the DELETE after the upsert removed -> the
     2026-10-08 row is still there with its trip. */
  check('…and a row outside the rebuilt window is left alone', after.some((r) => r.day === '2026-10-01'), j(after));
}

/* ══ SIB5 ══════════════════════════════════════════════════════════════════ */
console.log('\nSIB5  an hour of today still to come is not an occurrence');
{
  const bal = await get(`/api/supply/balance?from=${dDay(-7)}&to=${dDay(0)}`);
  const c23 = (bal.cells || []).find((c) => c.dow === todayDow && c.h === 23);
  const c00 = (bal.cells || []).find((c) => c.dow === todayDow && c.h === 0);
  const want23 = nowHour >= 23 ? 2 : 1;
  check(`balance: ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][todayDow]} 23:00 has happened ${want23} time(s) in this window (now ${nowHour}:xx Dubai)`,
    c23?.occurrences === want23 && c23.online_h === Math.round((0.5 / want23) * 100) / 100, j(c23));
  /* REVERSION (run 2026-12-17): the series back on one row per DAY, by
     weekday -> occurrences 2, online_h 0.25 (when now is before 23:00). */
  check('…while its 00:00, which today has reached, has happened twice', c00?.occurrences === 2, j(c00));
  const slot23 = await get(`/api/slot?dow=${todayDow}&hour=23&from=${dDay(-7)}&to=${dDay(0)}`);
  const slot00 = await get(`/api/slot?dow=${todayDow}&hour=0&from=${dDay(-7)}&to=${dDay(0)}`);
  const pd = (s) => s?.headline?.possible_days;
  check(`/api/slot counts the same way: 23:00 ${want23}, 00:00 2`, pd(slot23) === want23 && pd(slot00) === 2,
    j([pd(slot23), pd(slot00)]));
  /* REVERSION (run 2026-12-17): /api/slot back on generate_series by day ->
     23:00 reads 2 (when now is before 23:00). */

  /* The same, whatever the clock says: a window that runs to TOMORROW, with a
     status event stamped tomorrow so the feed's reach (`bounded`) runs there
     too. The weekday of six days ago comes round again tomorrow, none of whose
     hours has happened, so its 10:00 has happened once. */
  const ev2 = (at, status) => q(
    `INSERT INTO driver_timeline_event (platform, fleet_id, driver_ext_id, at, kind, status, state)
     VALUES ('uber', 'ecosine', 'u-sib5b', $1::timestamptz, 'status', $2, '')`, [at, status]);
  await ev2(`${dDay(-6)}T10:00:00+04:00`, 'ONLINE');
  await ev2(`${dDay(-6)}T10:30:00+04:00`, 'OFFLINE');
  await ev2(`${dDay(1)}T09:00:00+04:00`, 'OFFLINE');
  const [{ dow: dow6 }] = await q(`SELECT extract(dow FROM $1::date)::int AS dow`, [dDay(-6)]);
  const bal2 = await get(`/api/supply/balance?from=${dDay(-6)}&to=${dDay(1)}`);
  const c10 = (bal2.cells || []).find((c) => c.dow === dow6 && c.h === 10);
  check('balance, any time of day: a weekday-hour whose second turn is tomorrow has happened once',
    bal2.measured?.to === dDay(1) && c10?.occurrences === 1 && c10.online_h === 0.5, j([bal2.measured, c10]));
  /* REVERSION (run 2026-12-17, 23:xx Dubai): the series back on one row per
     DAY, by weekday -> occurrences 2, online_h 0.25. */
  const slot10 = await get(`/api/slot?dow=${dow6}&hour=10&from=${dDay(-6)}&to=${dDay(1)}`);
  check('/api/slot, any time of day: the same hour has happened once', pd(slot10) === 1, j(pd(slot10)));
  /* REVERSION (run 2026-12-17, 23:xx Dubai): /api/slot back on
     generate_series by day -> 2. */
  /* Review of SIB5: with possible_days counting only the turns that have
     happened, "of the 1 Thursday in this window" would miscount a window
     that holds 2; the route says how many are still to come and the page
     words its tiles by it. */
  check('/api/slot names the turn still to come, so the page does not miscount the window\'s weekdays',
    slot10?.headline?.days_to_come === 1 && slot23?.headline?.days_to_come === (nowHour >= 23 ? 0 : 1)
    && /that have reached \$\{hourStr\(hour\)\} \(\$\{fmt\(toCome\)\} still to come\)/
      .test(readFileSync(new URL('../api/public/slot.js', import.meta.url), 'utf8')),
    j([slot10?.headline?.days_to_come, slot23?.headline?.days_to_come]));
  /* REVERSION (review, 2026-12-17): days_to_come removed from the route
     -> undefined, and the check fails. */
}

/* ══ SIB6 ══════════════════════════════════════════════════════════════════ */
console.log('\nSIB6  a payout day is a day whose row carries money');
{
  const W = 'from=2026-11-01&to=2026-11-30&platform=yango';
  const perf = await get(`/api/drivers/performance?${W}`);
  check('/api/drivers/performance: "N paid days" is 1, not the 3 days Yango filed a row',
    perf.totals?.payout_days === 1, j(perf.totals));
  const lb = await get(`/api/drivers/leaderboard?${W}`);
  const lbRow = (lb.rows || lb || []).find((r) => /Test Yango Person/.test(r.driver_name || r.name || ''));
  check('/api/drivers/leaderboard: 1 paid day', lbRow?.payout_days === 1, j(lbRow));
  const dir = await get(`/api/drivers/directory?${W}`);
  const dirRow = (dir.rows || dir.drivers || dir || []).find?.((r) => /Test Yango Person/.test(r.driver_name || r.name || ''));
  check('/api/drivers/directory: 1 paid day', dirRow?.payout_days === 1, j(dirRow));
  const co = await get('/api/cohort/drivers?ids=sy-1&from=2026-11-01&to=2026-11-30');
  const coPay = (co.rows || [])[0]?.pay?.[0];
  check('/api/cohort/drivers: 1 paid day', coPay?.payout_days === 1, j(coPay));
  const pf = await get('/api/performer?id=sy-1&week=2026-11-02');
  const pfPay = (pf.payouts || [])[0];
  check('/api/performer: 1 paid day', pfPay?.payout_days === 1, j(pfPay));
  /* REVERSION (run 2026-12-17): each count back on count(DISTINCT day) -> 3
     at each of the five sites. */
}

/* ══ SIB7 ══════════════════════════════════════════════════════════════════ */
console.log('\nSIB7  the payout tree covers the days its weeks cover');
{
  const R = await get('/api/revenue?from=2026-11-02&to=2026-11-29');
  const sp = R.components_span || {};
  check('two weeks of four: 14 days covered over a 28-day span, and not the whole window',
    sp.from === '2026-11-02' && sp.to === '2026-11-29' && sp.days === 14 && sp.span_days === 28 && sp.gap_days === 14
    && sp.whole_window === false, j(sp));
  /* REVERSION (run 2026-12-17): days back on first→last -> days 28,
     whole_window true, and the page prints no note at all. */
  const note = live('revenue.js', 'treeSpanNote')({ components_span: sp, window: R.window });
  check('…and the page names the missing days, without blaming an edge it does not cut',
    /14 of its 28 days/.test(note) && /holds no statement week for 14 of the days between/.test(note)
    && !/runs across either edge/.test(note), note);
  /* Review of SIB7: the note may say what is held, not that Uber did not
     file it — a week the collector did not reach is missing the same way. */
  check('…and does not blame Uber for a week it cannot tell was unfiled or uncollected',
    !/is filed/.test(note) && !/either\./.test(note), note);
  /* REVERSION (review, 2026-12-17): the first version's "No statement week
     is filed for … so they are not in this breakdown either." -> fails. */
}

/* ══ SIB8 ══════════════════════════════════════════════════════════════════ */
console.log('\nSIB8  a booking on a second Uber account is covered by the statement on the first');
{
  const k = await get('/api/driver/kpis?person=80&from=2026-11-18&to=2026-11-18');
  check('no unstated booking: Uber filed for the day on one of the person\'s Uber accounts',
    k.unpriced_unstated === 0 && k.unpriced_unstated_uber === 0, j([k.unpriced_unstated, k.unpriced_unstated_uber]));
  /* REVERSION (run 2026-12-17): the EXISTS back on driver_day on the booking's
     own account -> 1 (the su8-b booking). */
}

api.server?.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

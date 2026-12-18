/* ── one booking, as an address ────────────────────────────────────────────
   The driver and vehicle pages both end in a table of trip records and every
   row was a dead end. A trip carries roughly twice what that table shows —
   coordinates, seat count, the fleet it was booked under, the provider's own
   record — and none of it was reachable.

   The awkward part is the money, and it is why this endpoint returns context
   rather than a row. Uber's export has no fare column at all and its money
   arrives weekly as a payout for a DAY; the hotel channel prices every
   booking. Both fleets run both kinds. So the page has to carry the day's
   payout beside the trip's fare and be explicit that only one of them is a
   measurement of this trip — which means the endpoint has to say which. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import express from 'express';
import { readFileSync } from 'node:fs';
import { tripRoutes } from '../api/trip_routes.js';

const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

await applySchema(db);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine'),('egari','Egari')
         ON CONFLICT DO NOTHING`);
await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, color)
         VALUES ('L100','ecosine','BYD','Han EV',2025,'White')`);

/* An Uber booking: no price, because the export has none. */
await q(
  `INSERT INTO trip (platform,external_id,fleet_id,plate,driver_ext_id,driver_name,
     requested_at,ended_at,pickup_addr,pickup_lat,pickup_lng,dropoff_addr,dropoff_lat,dropoff_lng,
     distance_km,duration_s,status,product,payment_type,seat_count,price,currency,raw)
   VALUES ('uber','u-1','ecosine','L100','d-1','Ali Khan',
     '2026-08-20T06:00:00+04','2026-08-20T06:40:00+04','Al Garhoud',25.24,55.35,'DXB T3',25.25,55.36,
     18.2,2400,'completed','Comfort','offline',4,NULL,'AED','{"tier":"comfort"}')`);
/* A hotel booking the same day, same driver — this one carries a fare. */
await q(
  `INSERT INTO trip (platform,external_id,fleet_id,plate,driver_ext_id,driver_name,
     requested_at,ended_at,distance_km,status,price,currency)
   VALUES ('hotel','h-9','ecosine','L100','d-1','Ali Khan',
     '2026-08-20T09:00:00+04','2026-08-20T09:30:00+04',12.0,'completed',88.50,'AED')`);
/* A Yango booking the same day, for the SAME PERSON under a different
   platform id — which is the shape the day statement used to leak through.
   driver_statement_day's identity is the name, so a per-driver-day fold that
   does not also name the platform answers a Yango trip with whatever book that
   name appears in, and on this fleet that is Uber's. */
await q(
  `INSERT INTO trip (platform,external_id,fleet_id,plate,driver_ext_id,driver_name,
     requested_at,ended_at,distance_km,status,price,currency)
   VALUES ('yango','y-3','ecosine','L100','y-1','Ali Khan',
     '2026-08-20T13:00:00+04','2026-08-20T13:20:00+04',6.0,'complete',48.00,'AED')`);
/* And an Egari booking, so the fleet is not assumed. */
await q(
  `INSERT INTO trip (platform,external_id,fleet_id,plate,driver_ext_id,requested_at,status)
   VALUES ('uber','e-7','egari','L200','d-9','2026-08-20T11:00:00+04','completed')`);

await q(`INSERT INTO vehicle_driver_day (plate,day,driver_ext_id,platform,driver_name,fleet_id,trips,km,is_primary)
         VALUES ('L100','2026-08-20','d-1','uber','Ali Khan','ecosine',2,30.2,true)`);
await q(`INSERT INTO telemetry_snapshot (plate,captured_at,lat,lng,speed,status,seat_occupied,ignition,source)
         VALUES ('L100','2026-08-20T06:10:00+04',25.24,55.35,42,'moving',true,true,'fms'),
                ('L100','2026-08-20T06:30:00+04',25.25,55.36,18,'moving',true,true,'fms'),
                ('L100','2026-08-21T06:30:00+04',25.25,55.36,18,'moving',true,true,'fms')`);
await q(`INSERT INTO occupancy_segment (plate,started_at,ended_at,fleet_id,duration_min,distance_km,
           verdict,matched_platform,matched_trip_id,verdict_reason)
         VALUES ('L100','2026-08-20T06:02:00+04','2026-08-20T06:38:00+04','ecosine',36,18.0,
           'authorized','uber','u-1','matched uber trip u-1')`);
await q(`INSERT INTO driver_performance (platform,fleet_id,driver_ext_id,driver_name,
           period_start,period_end,earnings,trips,ingested_at)
         VALUES ('uber','ecosine','d-1','Ali Khan','2026-08-20','2026-08-20',412.75,9, now())`);
/* The day's statement, which is a DIFFERENT surface from the payout: Uber's
   performance feed reports no cash, and the components do. The trip page reads
   both, so the fixture fills both. */
await q(`INSERT INTO driver_earnings_component (platform,fleet_id,driver_ext_id,driver_name,
           period_start,period_end,category,parent,amount,currency)
         VALUES ('uber','ecosine','d-1','Ali Khan','2026-08-20','2026-08-20','your_earnings',NULL,300,'AED'),
                ('uber','ecosine','d-1','Ali Khan','2026-08-20','2026-08-20','tip','your_earnings',20,'AED'),
                ('uber','ecosine','d-1','Ali Khan','2026-08-20','2026-08-20','taxes_earnings','your_earnings',-5,'AED'),
                ('uber','ecosine','d-1','Ali Khan','2026-08-20','2026-08-20','toll','refunds',12.5,'AED'),
                ('uber','ecosine','d-1','Ali Khan','2026-08-20','2026-08-20','cash_collected','payouts',-140,'AED')`);
/* A WEEK, not a day — and one with no tip and no toll line in it.
   ─────────────────────────────────────────────────────────────────────────
   Two of this file's claims rest on this fixture. src/rollup.js spreads a
   report evenly across the days it covers, so these seven days each carry
   700/7 = 100 of net and period_days 7; Uber files this fleet weekly
   (/api/money/sources: uber_components max_period_days 7 on both fleets), so
   this is the ORDINARY Uber row and the single-day one above is the rarity.
   And the period carries no `tip` and no `toll` component at all, which makes
   tips and salik null rather than zero on every one of the seven — the shape
   /api/trip returned on all three Uber bookings sampled from production
   2026-02-15, each with a net and a null salik. */
await q(`INSERT INTO driver_earnings_component (platform,fleet_id,driver_ext_id,driver_name,
           period_start,period_end,category,parent,amount,currency)
         VALUES ('uber','ecosine','d-2','Bilal Noor','2026-08-18','2026-08-24','net_fare',NULL,700,'AED'),
                ('uber','ecosine','d-2','Bilal Noor','2026-08-18','2026-08-24','your_earnings',NULL,700,'AED')`);
/* A FILED week carries Uber's own root (your_earnings), as every closed week on
   production does (2026-12-17, CAL-M1b): a period priced from REST net_fare
   alone is root_priced = false — the running week's tail, unpaid since the
   last daily payout — which every statement reader now leaves out. The root
   equals the net line here, so no figure below moves. */
/* Trips either side of the collected span, and one inside it. The span these
   fixtures build is 2026-08-18 → 2026-08-24: everything before it is a date
   our walk has not reached, everything after is a report not yet collected,
   and a driver-day inside it with nothing filed is the only one of the three
   that is the channel having filed nothing. */
await q(
  `INSERT INTO trip (platform,external_id,fleet_id,plate,driver_ext_id,driver_name,
     requested_at,ended_at,distance_km,status)
   VALUES ('uber','u-week','ecosine','L100','d-2','Bilal Noor',
     '2026-08-21T08:00:00+04','2026-08-21T08:30:00+04',9.0,'completed'),
          ('uber','u-old','ecosine','L100','d-1','Ali Khan',
     '2026-08-01T08:00:00+04','2026-08-01T08:30:00+04',9.0,'completed'),
          ('uber','u-new','ecosine','L100','d-1','Ali Khan',
     '2026-09-01T08:00:00+04','2026-09-01T08:30:00+04',9.0,'completed')`);
/* A telematics journey: the tracker saw the vehicle move and no channel sold
   it, so it names no driver at all. 1,944 of these in the last three days on
   production, every one with driver_name and driver_ext_id null. */
await q(
  `INSERT INTO trip (platform,external_id,fleet_id,plate,requested_at,ended_at,distance_km,status)
   VALUES ('fms','L100|2026-08-20T10:00:00+04:00','ecosine','L100',
     '2026-08-20T10:00:00+04','2026-08-20T10:20:00+04',4.0,'completed')`);
const { refreshPayouts, refreshStatements } = await import('../src/rollup.js');
await refreshPayouts(db);
await refreshStatements(db);
/* A statement the OTHER channel filed for the same person on the same day.
   Written after the rebuild because refreshStatements owns the 'uber_rest'
   slice and deletes it whole; every other source is left alone (see
   src/rollup.js:748). Its figures are deliberately nothing like the Uber row's
   above, so a test that reads the wrong one cannot pass by coincidence. */
await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, day,
           net, tips, salik, cash, source, pseudo)
         VALUES ('yango','ecosine','Ali Khan','2026-08-20',66,0,0,4,'yango_park',false)`);
/* And the operator's imported ledger, on a channel that files nothing of its
   own. /api/money/sources reports statement_import rows on platform 'hotel'
   (3,233 of them) as well as 'uber' — so "the hotel channel files no day
   statement" is false as stated, and the route has to hand the page the
   ledger's span so the page can say the true version: this channel files none
   of its OWN, and the import that does carry figures for it is not what these
   four rows read. */
await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, day,
           net, source, pseudo)
         VALUES ('hotel','ecosine','Ali Khan','2026-08-20',120,'ledger',false)`);

const app = express();
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(500).json({ error: String(e) }));
tripRoutes(app, { q, wrap });
const server = app.listen(0);
const port = server.address().port;
const get = async (p) => { const r = await fetch(`http://127.0.0.1:${port}${p}`); return { status: r.status, body: await r.json() }; };

console.log('\na trip is addressed by the provider own id');

check('platform and id are both required',
  (await get('/api/trip?platform=uber')).status === 400
  && (await get('/api/trip?id=u-1')).status === 400);
check('an id nothing matches is a 404, not an empty page',
  (await get('/api/trip?platform=uber&id=nope')).status === 404);
/* The same external id can exist on two platforms; the key is the pair. */
check('the platform is part of the key, not a filter',
  (await get('/api/trip?platform=hotel&id=u-1')).status === 404);

const r = (await get('/api/trip?platform=uber&id=u-1')).body;

console.log('\nit carries the columns the table could not show');

check('the coordinates the row has and the table never drew',
  Number(r.trip.pickup_lat) === 25.24 && Number(r.trip.dropoff_lng) === 55.36);
check('the seat count', Number(r.trip.seat_count) === 4);
check('the fleet it was booked under', r.trip.fleet_id === 'ecosine');
check('the provider own record', r.trip.raw && r.trip.raw.tier === 'comfort');
check('and the vehicle it names, resolved',
  r.vehicle?.make === 'BYD' && r.vehicle?.colour === 'White');

console.log('\nand the context a row cannot have');

check('who held the car that day',
  r.custody.length === 1 && r.custody[0].driver_name === 'Ali Khan');
check('what the trackers saw while it ran — and only while it ran',
  r.telemetry.length === 2, `${r.telemetry.length} fixes`);
check('whether the occupancy analysis matched it',
  r.segments.length === 1 && r.segments[0].matched_trip_id === 'u-1');
check('the rest of that driver day, both channels',
  r.same_day.length === 2 && r.same_day.map((x) => x.platform).sort().join() === 'hotel,uber');

console.log('\nthe money says which figure measures THIS trip');

check('an Uber booking reports no fare, because the export has none',
  r.trip.price === null && r.notes.fare_reported === false);
check('and the page is told this channel does not price trips at all',
  r.notes.platform_prices_trips === false);
/* The payout is for the DAY. Printed next to a trip without that said, it
   reads as what the trip earned — which for a nine-trip day is nine times
   what it was. */
check('the day payout is returned, with the period it was measured over',
  Number(r.payout_day.earnings) === 412.75 && Number(r.payout_day.period_days) === 1,
  JSON.stringify(r.payout_day));

/* The payout is what reached the bank. The statement is what the day was made
   of — and it is the only surface that reports cash, which is why the page
   reads both rather than printing a dash where thousands of dirhams sit. */
check('the day statement comes back beside the payout',
  r.statement_day != null && Number(r.statement_day.net) === 285
  && Number(r.statement_day.tips) === 20 && Number(r.statement_day.salik) === 12.5,
  JSON.stringify(r.statement_day));
check('cash is reported positive, from the surface that carries it',
  Number(r.statement_day.cash) === 140 && r.payout_day.cash_earnings === null,
  JSON.stringify({ s: r.statement_day?.cash, p: r.payout_day?.cash_earnings }));
/* The route has always returned this and nothing read it, so the page printed
   four money rows captioned "what the channel says" and named no surface.
   Asserted as PRESENT and matching the writer in src/rollup.js, not as a
   spelling: what matters is that the response says which surface filed the
   figure. */
check('the day statement names the surface that filed it',
  typeof r.statement_day.source === 'string' && r.statement_day.source.length > 0,
  JSON.stringify(r.statement_day?.source));

/* ── the statement belongs to the trip's OWN channel ──────────────────────
   Measured on production 2026-09-05: /api/trip?platform=yango&id=b42d9ecc…
   answered statement_day {"net":"342.05",…,"source":"uber_rest"} on a Yango
   day its own same_day table totals at AED 66.00 — a 5.2x overstatement of
   Yango, printed as "what the channel says the day's trips earned". The same
   leak reached Bolt and the hotel channel, neither of which publishes a
   commission or a payout at all.

   These pin the PLATFORM RELATIONSHIP and not the amounts: whatever the
   fixture's figures happen to be, a trip's day statement must have been filed
   on that trip's own channel, and a channel that filed nothing must come back
   absent rather than carrying somebody else's book. */
const y = (await get('/api/trip?platform=yango&id=y-3')).body;
check('a Yango trip is answered with the Yango statement, not the Uber one',
  y.statement_day != null && y.statement_day.source === 'yango_park',
  JSON.stringify(y.statement_day));
check('and none of the Uber row it used to be answered with reaches it',
  y.statement_day.source !== 'uber_rest'
  && Number(y.statement_day.net) !== Number(r.statement_day.net)
  && Number(y.statement_day.cash) !== Number(r.statement_day.cash),
  JSON.stringify({ yango: y.statement_day, uber: r.statement_day }));
check('the Uber trip keeps the statement it always had',
  r.statement_day.source === 'uber_rest' && Number(r.statement_day.net) === 285,
  JSON.stringify(r.statement_day));

const h = (await get('/api/trip?platform=hotel&id=h-9')).body;
check('a channel that prices its trips reports the fare on the trip',
  Number(h.trip.price) === 88.5 && h.notes.fare_reported === true
  && h.notes.platform_prices_trips === true);
/* Same driver, same day, and an Uber statement sitting right there — which is
   exactly what this booking used to be answered with. A channel that files no
   day statement gets absence, not another channel's figures. */
check('a channel that files no day statement gets none of another channel’s',
  h.statement_day === null, JSON.stringify(h.statement_day));

const e = (await get('/api/trip?platform=uber&id=e-7')).body;
check('a trip on the other fleet resolves too, and names its own fleet',
  e.trip.fleet_id === 'egari');
/* A plate nobody tracked and a day nobody held is a real trip, not an error. */
check('missing context is empty rather than fatal',
  e.custody.length === 0 && e.telemetry.length === 0 && e.payout_day === null);
/* Null, not a row of zeroes: a day no statement reaches and a day the driver
   earned nothing on look identical at 0, and only one of them is a gap. */
check('a day no statement covers is null rather than zeroed',
  e.statement_day === null, JSON.stringify(e.statement_day));

/* ── an absent figure, and WHICH of the five reasons it is ────────────────
   The first version of this fix made the four "that day" figures go absent on
   every channel but the trip's own, and then printed one sentence for it:
   "<channel> filed no statement covering <day> … this driver may well have a
   statement elsewhere". That is a claim about the PROVIDER, and on production
   2026-09-05 it was false on the larger half of the fleet's history — the
   non-ledger statement slice is rebuilt from the earnings components, and
   /api/money/sources reports those starting 2026-02-09 while /api/trips/list
   counts 175,105 Uber bookings before that date. Uber filed; we had not
   walked back. It was also incoherent on the 1,944 telematics journeys of the
   last three days, which name no driver and come from a tracker that files no
   earnings at all.

   These pin the STATE the route reports, not the sentence the page writes
   from it: which of the five causes a null statement_day has, and the span
   that decides three of them. A rewording is free; losing the distinction is
   the regression. */
console.log('\nan absent statement says which of five reasons it is');

const win = r.statement_window || {};
check('the span of statements collected for the channel comes back',
  win.channel?.first_day === '2026-08-18' && win.channel?.last_day === '2026-08-24',
  JSON.stringify(win.channel));
check('a day a statement covers reports no absence at all',
  r.statement_absent === null, JSON.stringify(r.statement_absent));

const older = (await get('/api/trip?platform=uber&id=u-old')).body;
check('a day BEFORE the collected span is our gap, not the channel filing nothing',
  older.statement_day === null && older.statement_absent === 'before_channel_window',
  JSON.stringify(older.statement_absent));
const newer = (await get('/api/trip?platform=uber&id=u-new')).body;
check('a day AFTER it is a report not collected yet, and says so separately',
  newer.statement_day === null && newer.statement_absent === 'after_channel_window',
  JSON.stringify(newer.statement_absent));
/* d-9 drove on 2026-08-20, inside the span, and no component names them. This
   is the ONLY one of the five that is the channel having filed nothing. */
check('a driver-day inside the span with nothing filed is the channel’s silence',
  e.statement_day === null && e.statement_absent === 'in_channel_window',
  JSON.stringify(e.statement_absent));

const fms = (await get(`/api/trip?platform=fms&id=${encodeURIComponent('L100|2026-08-20T10:00:00+04:00')}`)).body;
check('a record naming no driver was never asked about, and the route says so',
  fms.statement_absent === 'no_driver_named', JSON.stringify(fms.statement_absent));
check('and it is not reported as a tracker feed having failed to file',
  fms.statement_absent !== 'in_channel_window' && fms.statement_absent !== 'channel_files_none'
  && fms.statement_window?.channel === null,
  JSON.stringify(fms.statement_window));

check('a channel that files none of its own says that, not that the day is uncovered',
  h.statement_absent === 'channel_files_none' && h.statement_window?.channel === null,
  JSON.stringify(h.statement_absent));
/* And the import that DOES carry figures for that channel is named, so the
   page cannot leave a reader concluding no figure exists anywhere. */
check('and the operator’s ledger span for it comes back beside the absence',
  h.statement_window?.ledger?.first_day === '2026-08-20',
  JSON.stringify(h.statement_window?.ledger));

console.log('\nand at what grain the figures it does show were measured');

/* sql/schema_v44.sql: seven consecutive rows carrying a seventh of one number
   each are indistinguishable from seven measured days unless the divisor
   travels with them. uber_components reports max_period_days 7 on both fleets
   on production, so the spread week is the ordinary Uber row. */
const wk = (await get('/api/trip?platform=uber&id=u-week')).body;
check('a week spread across its days carries the divisor that spread it',
  Number(wk.statement_day.period_days) === 7 && Number(wk.statement_day.net) === 100,
  JSON.stringify(wk.statement_day));
check('and a day the channel filed as a day is marked as one',
  Number(r.statement_day.period_days) === 1, JSON.stringify(r.statement_day?.period_days));
check('a row whose report window was never recorded says null, not 1',
  y.statement_day.period_days === null, JSON.stringify(y.statement_day?.period_days));

/* A statement can carry a net and no toll line at all — measured on three
   Uber bookings from 2026-02-15, salik null on all three and tips null on
   one. Number(null) is 0, so the page used to print "no toll was reimbursed
   that day" beside the em dash of a figure nobody measured. */
check('a term the statement did not carry stays null and never becomes a zero',
  wk.statement_day.tips === null && wk.statement_day.salik === null
  && Number(wk.statement_day.net) === 100,
  JSON.stringify(wk.statement_day));

/* ── and the page says whose book it is showing ───────────────────────────
   The route can only make the figure right; the page is where a reader is
   told what it is. Two things had to change there and both are easy to lose
   to a later edit, so they are pinned here the way
   test/trip_raw_redaction.test.mjs pins its caption — on the page source,
   because nothing in this repo mounts a DOM.

   Pinned as PROPERTIES, not sentences: that the day rows' absent case names
   the channel rather than saying "the statement" of nobody in particular, and
   that `statement_day.source` — returned by this route since the day statement
   was added and read by nothing — reaches the page. The wording of either may
   be rewritten freely; a rewrite that drops the channel or the surface is the
   regression. */
const page = readFileSync('api/public/trip.js', 'utf8');
const money = page.slice(page.indexOf('── the money'), page.indexOf('── the driver'));
/* REPINNED. This used to test for the literal "no ${sourceLabel(t.platform)}
   statement covers this day", which is one sentence over five different
   causes — and it passed while the page said that a GPS tracker had filed no
   earnings statement and that Uber had filed nothing for 175,105 bookings it
   did file for. The property is not the sentence: it is that the page reads
   the route's reason and writes a different one for each, and that where the
   channel is the reason the channel is named. */
check('the page writes a different absence for each reason the route names',
  /statement_absent/.test(money)
  && ['no_driver_named', 'no_day_on_record', 'channel_files_none',
    'before_channel_window', 'after_channel_window', 'in_channel_window']
    .every((c) => money.includes(c)),
  'the page has gone back to one sentence over every cause');
check('and it still names the channel where the channel is the reason',
  /sourceLabel\(t\.platform\)/.test(money) && /statement_window/.test(money),
  'the absent basis no longer names the channel or the span it is outside of');
/* The grain, on the page as well as the wire: a caption that says "a figure
   for the whole day" over a seventh of a week contradicts the note printed
   directly beneath it, which has said "a week's average spread across it"
   since it was written. */
/* Pinned to the CAPTION, not to the word. `/period_days/.test(money)` passed on
   the unmodified pre-fix page, because trip.js already mentioned period_days in
   a different branch — so the assertion was true before the fix and could never
   have failed for the reason it was written for. What it exists to check is
   that the sentence about the four figures BRANCHES on the divisor: a period of
   one day may be called a measured day, a period of seven may not. */
const grainSentence = money.slice(money.indexOf('const pDays ='),
  money.indexOf('mp.body.append', money.indexOf('const pDays =')));
check('the caption reads the divisor rather than asserting a measured day',
  /sd\.period_days/.test(grainSentence)
  && /pDays === 1/.test(grainSentence) && /pDays > 1/.test(grainSentence),
  'the page must branch on the period length, not merely mention it');
/* And the third state, which is the one a bare "=== 1 else spread" would get
   wrong: a row written before sql/schema_v44.sql added the column has no
   period_days at all, and neither "measured on this day" nor "spread from a
   week" is known to be true of it. */
check('…and says so plainly where the divisor was never recorded',
  /not recorded/.test(grainSentence));
/* And the three statement terms tell a line the statement did not carry from
   one it filed as zero — the null guard has to come BEFORE the truthiness
   test, which is what Number(null) === 0 defeated. */
for (const [term, label, from, to] of [
  ['tips', 'a tip line', "what: 'Tips that day'", "what: 'Salik"],
  ['salik', 'a toll line', "what: 'Salik reimbursed", "what: 'Cash the driver"]]) {
  const cell = money.slice(money.indexOf(from), money.indexOf(to, money.indexOf(from) + 1));
  check(`${label} the statement never carried is not printed as a measured zero`,
    cell.includes(`sd.${term} == null`)
    && cell.indexOf(`sd.${term} == null`) < cell.indexOf(`Number(sd.${term})`),
    `the ${term} basis still reads Number(null) as 0`);
}
check('and it prints which surface filed the figures it does show',
  /sd\.source/.test(money) && /el\('p', 'cap'/.test(money),
  'statement_day.source is unread on the page again');
/* The operator asked for the errors fixed, not a redesign: the source line
   lives in the caption idiom the page already uses, inside the money panel. */
check('in the existing caption style, not a new panel',
  (money.match(/panel\(/g) || []).length === 1);

console.log(`\n${pass} passed, ${fail} failed`);
server.close();
process.exit(fail ? 1 : 0);

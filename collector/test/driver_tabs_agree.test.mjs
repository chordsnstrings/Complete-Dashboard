/* ONE DRIVER, ONE SET OF FIGURES: EVERY TAB OF HIS PAGE, THE FLEET PAGES AND
   HIS PAY SAY THE SAME NUMBER FOR THE SAME DATES.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md stage 5. The audit found his page giving two answers to
   one question: Overview "Net earnings" was the stored day record, Earnings
   and Money another sum; "Cash on hand" was three figures on three tabs; Days
   worked in "Against the fleet" came from his busiest account only and the
   hours of Activity from the last 28 drawn days.

   The page's own files over the REAL routes on a made-up fleet, in a browser:
   what is printed is compared, not what a function returns. A driver with two
   accounts (Uber and Bolt), cash and card fares, a cancelled booking, a tip, a
   toll, VAT on the commission, and hours online. By hand, 1 to 24 December:
     Uber    23 trips of 100.00 on 23 days, commission 25.00 each and 1.25 of
             VAT, a tip of 5.00 and a toll of 4.00 each, one more cancelled
     Bolt    1 trip of 40.00 on the 24th, a day without an Uber trip:
             commission 10.00 with 1.27 of VAT, a tip of 2.50, a toll of 4.00
     so 25 bookings, 24 completed (96%), on 24 days; Gross Revenue 2,340.00,
     Net Revenue 2,340.00 - 575.00 - 28.75 - 11.27 + 117.50 + 96.00 = 1,938.48

   REVERSIONS (each run 2026-12-25, failed as named, then put back):
     where_money_routes.js, `split` null in assembleDriver    → Net Revenue by
       hand, on every tab, the fleet's split and his pay; the commission (his
       share of the VAT is off it again)
     driver_routes.js, standing: the days of the busiest account → 24 days worked
     driver_routes.js, daily: last_end_hour from the request   → a day runs to
       the last drop-off
     driver.js, `k.rating == null` out of ratingTrend          → 0.00 for a driver
       nobody has rated
     drivermoney.js, inDates() lower-casing the whole label    → the capitals */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { launchChromium } from './browser.mjs';
import { checker } from './unbooked_kit.mjs';
import { app } from '../mockapi.mjs';
import { makeNetSplit } from '../api/net_split.js';
import { W, F } from '../src/pay/facts.js';
import { writeEstimate } from '../src/pay/estimate.js';
import { refreshDriverDays, refreshOnlineHours } from '../src/rollup.js';

process.env.PAY_BY_DRIVER = 'practice';
const { check, done } = checker();
const pg = new PGlite(); await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);

/* ── the made-up fleet ─────────────────────────────────────────────── */
await q(`INSERT INTO driver (id, full_name) VALUES (1,'Test Driver One'),(2,'Test Driver Two')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'),('bolt','B-1',1,'human'),('uber','U-2',2,'human')`);
await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) VALUES (1,'company','commissioned','2026-01-01','t'),(2,'company','commissioned','2026-01-01','t')`);
let n = 0;
const trip = (pf, fleet, acct, name, plate, at, price, { fee = null, status = 'completed', pay = 'card' } = {}) => q(
  `INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km, raw)
   VALUES ($1,$2,$3,$4,$5,$6,$7::timestamptz,$7::timestamptz + interval '30 minutes',$8,$9,$10,'AED',10,$11)`,
  [pf, fleet, `t${++n}`, acct, name, plate, at, status, price, pay, JSON.stringify(fee == null ? {} : { uber_payments: { service_fee: fee } })]).then(() => `t${n}`);
for (let d = 1; d <= 24; d += 1) {
  const day = `2026-12-${String(d).padStart(2, '0')}`;
  if (d < 24) await trip('uber', 'ecosine', 'U-1', 'Test Driver One', 'T11111', `${day}T06:00:00Z`, 100, { fee: -25, pay: d % 6 === 0 ? 'cash' : 'card' });
  await trip('uber', 'ecosine', 'U-2', 'Test Driver Two', 'T22222', `${day}T07:00:00Z`, 80, { fee: -20 });
  await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES
    ('uber','ecosine',$1,'statement',0,0,0,0,5,-2.25,4)`, [day]);
  if (d === 24) continue;
  await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, tips, salik, source) VALUES ('uber','ecosine','Test Driver One','U-1',$1,5,4,'statement')`, [day]);
  await q(`INSERT INTO driver_payout_day (platform, fleet_id, driver_ext_id, day, earnings, period_start, period_end) VALUES ('uber','ecosine','U-1',$1,82.75,$1,$1)`, [day]);
  for (const [t, s] of [['05', 'ONLINE'], ['08', 'OFFLINE']]) await q(`INSERT INTO driver_timeline_event (platform, fleet_id, driver_ext_id, kind, status, at) VALUES ('uber','ecosine','U-1','status',$2,$1::timestamptz)`, [`${day}T${t}:00:00Z`, s]);
}
await trip('uber', 'ecosine', 'U-1', 'Test Driver One', 'T11111', '2026-12-09T10:00:00Z', null, { status: 'rider_cancelled' });
const b1 = await trip('bolt', 'egari', 'B-1', 'Test Driver One', 'T44444', '2026-12-24T10:00:00Z', 40);
await q(`INSERT INTO bolt_fi_order (fleet_id, order_reference, created_at, status, ride_price, commission, net_earnings, disposition, trip_external_id, raw)
  VALUES ('egari','o1','2026-12-24T10:00:00Z','finished',40,10,28.73,'enriched',$1,'{"order_price":{"tip":2.5,"toll_fee":4}}')`, [b1]);
await q(`UPDATE trip SET raw = '{"fleet_integration":{"kind":"enriched"}}'::jsonb WHERE external_id = $1`, [b1]);
await refreshDriverDays(pg); await refreshOnlineHours(pg);
await writeEstimate({ q, netSplit: makeNetSplit({ q, F, W }), month: '2026-12-01', today: '2026-12-25' });
/* What the other teams record about him (section 6): two charges inside the
   dates and one after them, a fine on him and one on the other driver, one
   accident, one written warning, one complaint still open. */
await q(`INSERT INTO charging_user (yc_user_id, name, balance) VALUES ('y1','Test Driver One',12)`);
await q(`INSERT INTO charging_link (yc_user_id, person_id, tier) VALUES ('y1',1,'confirmed')`);
for (const [id, at, kwh, cost] of [['c1', '2026-12-03T09:00:00Z', 20, 31.5], ['c2', '2026-12-24T19:30:00Z', 12, 18.9], ['c3', '2026-12-24T21:00:00Z', 9, 14]]) await q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_incl_vat) VALUES ($1,'y1',$2,$3,$4)`, [id, at, kwh, cost]);
for (const [no, person] of [['F-1', 1], ['F-2', 2]]) await q(`INSERT INTO fine_notice (authority, number, fleet_id, plate, at, reason, amount, person_id, step, strength, how, entered_by, no_proof_why) VALUES ('Test Police',$1,'ecosine','T11111','2026-12-10 10:00+04','Made up',400,$2,1,'strong','made up','ahsan','made up')`, [no, person]);
for (const person of [1, 2, 2]) await q(`INSERT INTO accident (fleet_id, plate, happened_at, person_id, fault, recorded_by) VALUES ('ecosine','T11111','2026-12-11 10:00+04',$1,'undecided','ahsan')`, [person]);
await q(`INSERT INTO driver_note (person_id, kind, on_day, what, entered_by) VALUES (1,'written_warning','2026-12-12','Made up','ahsan'),(1,'praise','2026-12-13','Made up','ahsan')`);

/* ── the pages ─────────────────────────────────────────────────────── */
const real = await mountAll(pg); const get = async (p) => (await real.get(p)).body;
const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium(); const threw = [], broke = [];
const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
const page = await ctx.newPage(); page.on('pageerror', (e) => threw.push(e.message));
await page.route('**/api/**', async (r) => {
  const u = new URL(r.request().url()); const x = await fetch(`http://127.0.0.1:${real.port}${u.pathname}${u.search}`);
  if (x.status >= 500) broke.push(`${x.status} ${u.pathname} ${(await x.clone().text()).slice(0, 200)}`);
  await r.fulfill({ status: x.status, contentType: x.headers.get('content-type') || 'application/json', body: await x.text() });
});
const WIN = 'from=2026-12-01&to=2026-12-24';
const open = async (hash, ui = '') => {
  await page.goto('about:blank'); await page.goto(`${base}/${ui}#${hash}`, { waitUntil: 'load' }); const host = ui ? '#m' : '#view';
  await page.waitForFunction((h) => (document.querySelector(h)?.innerText || '').length > 200 && !document.querySelector(`${h} .skel, ${h} .loading`), host, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1200);
  return page.evaluate((h) => { const v = document.querySelector(h); const t = (e) => e.innerText.replace(/\s+/g, ' ').trim();
    return { text: v.innerText, tiles: [...v.querySelectorAll('.kpi')].map((k) => ({ l: t(k.querySelector('.l') || k.firstElementChild), t: t(k) })),
      lines: [...v.querySelectorAll('table.stmt tr')].map((r) => ({ l: t(r.querySelector('th')), v: t(r.querySelector('td')) })),
      tables: [...v.querySelectorAll('table:not(.stmt)')].map((x) => ({ head: [...x.querySelectorAll('thead th')].map(t), rows: [...x.querySelectorAll('tbody tr')].map((r) => [...r.children].map(t)), foot: [...x.querySelectorAll('tfoot tr')].map((r) => [...r.children].map(t)) })) }; }, host);
};
const num = (s) => { const m = String(s ?? '').replace(/\u2212|−/g, '-').match(/-?(?:AED\s*)?-?[\d,]+(?:\.\d+)?/); return m ? Number(m[0].replace(/AED|\s|,/g, '')) : null; };
const same = (...xs) => xs.every((x) => x != null && Math.round(x * 100) === Math.round(xs[0] * 100));

const tile = (T, re) => { const k = T.tiles.find((x) => re.test(x.l)); return k ? num(k.t.slice(k.l.length)) : null; };
const tileText = (T, re) => T.tiles.find((x) => re.test(x.l))?.t || '';
const line = (T, re) => num(T.lines.find((x) => re.test(x.l))?.v);
const T = {}; for (const t of ['overview', 'activity', 'territory', 'earnings', 'quality', 'money', 'pay', 'trips', 'record']) T[t] = await open(`driver/p1/${t}?${WIN}${t === 'pay' ? '&month=2026-12-01' : ''}`);   // pay is a whole month, this one unless another is asked for
if (process.env.SHOW) for (const [k, x] of Object.entries(T)) if (process.env.SHOW === '1' || process.env.SHOW === k) console.log(`\n=== ${k}\n${x.text.replace(/\n+/g, ' | ').slice(0, 6000)}`);
const W0 = `${WIN}&_=1`;
const st = await get(`/api/driver/money-statement?person=1&${W0}`), k = await get(`/api/driver/kpis?id=U-1&${W0}`), pay = await get('/api/pay/driver?person=1&month=2026-12-01');
const row = (await get(`/api/money/split/drivers?${W0}`)).rows.find((r) => r.person_id === 1), eco = (await get(`/api/economics/drivers?${W0}`)).rows.find((r) => r.ids.includes('U-1'));

console.log('\n1. nothing breaks, and the figures are the ones worked out by hand');
check('nine tabs open over the real routes; nothing throws, nothing answers with an error', !threw.length && !broke.length, [threw, broke]);
{
  const junk = Object.entries(T).map(([n, x]) => [n, (x.text.match(/\bNaN\b|undefined|\bnull\b|Invalid Date|\[object|Infinity|\b20\d\d-\d\d-\d\d\b|this window|x-admin-token/) || [])[0]]).filter(([, x]) => x);
  check('no tab shows a word of the code or a date in digits', !junk.length, junk);
}
const NET = 1938.48, GROSS = 2340, FEE = -615.02;
check('Net Revenue by hand: 1,938.48', same(st.earned, NET), st.earned);

console.log('\n2. money: every tab, the fleet pages and his pay');
const hero = (x) => num((x.text.match(/AED [\d,]+\.\d\d(?=\s+Net Revenue)/) || [])[0]);
check('Net Revenue: Overview, Earnings, its statement, Money and its statement', same(NET, hero(T.overview), hero(T.earnings), line(T.earnings, /^Net Revenue$/), tile(T.money, /^Net Revenue/), line(T.money, /^Net Revenue$/)),
  [hero(T.overview), hero(T.earnings), line(T.earnings, /^Net Revenue$/), tile(T.money, /^Net Revenue/), line(T.money, /^Net Revenue$/)]);
check('…the fleet’s split, the drivers’ ledger and his pay for the month, before tips and tolls come off the base', same(NET, row.net_revenue, eco.money, line(T.pay, /^Net Revenue$/)), [row.net_revenue, eco.money, line(T.pay, /^Net Revenue$/)]);
check('Gross Revenue: Overview, Earnings, Activity’s total, Trips, Money, the tiles’ own answer and the fleet’s', same(GROSS, tile(T.overview, /^Gross Revenue/), line(T.earnings, /^Gross Revenue$/), tile(T.trips, /^Gross Revenue/), line(T.money, /^Gross Revenue$/), k.revenue, row.gross_revenue),
  [tile(T.overview, /^Gross Revenue/), line(T.earnings, /^Gross Revenue$/), tile(T.trips, /^Gross Revenue/), line(T.money, /^Gross Revenue$/), k.revenue, row.gross_revenue]);
check('Platform Commission: Overview, Earnings, Money and the fleet’s', same(FEE, tile(T.overview, /^Platform Commission/), line(T.earnings, /Platform Commission$/), line(T.money, /Platform Commission$/), row.platform_commission),
  [tile(T.overview, /^Platform Commission/), line(T.earnings, /Platform Commission$/), line(T.money, /Platform Commission$/), row.platform_commission]);
check('Tips and tolls: Earnings, Money, the fleet’s and what his pay takes off', same(117.5, line(T.earnings, /Tips$/), line(T.money, /Tips$/), row.tips, -line(T.pay, /^Less tips/)) && same(96, line(T.earnings, /Tolls/), line(T.money, /Tolls/), row.tolls, -line(T.pay, /^Less toll refunds/)),
  [line(T.earnings, /Tips$/), line(T.pay, /^Less tips/), line(T.pay, /^Less toll refunds/)]);
check('Cash held: Overview, Earnings and Money', same(300, tile(T.overview, /^Cash held/), line(T.earnings, /^Cash held/), line(T.money, /^Cash held/)), [tile(T.overview, /^Cash held/), line(T.earnings, /^Cash held/), line(T.money, /^Cash held/)]);
check('Revenue per Trip and per km: Overview and Earnings', same(97.5, tile(T.overview, /^Revenue per Trip/), tile(T.earnings, /^Revenue per Trip/)) && same(tile(T.overview, /^Revenue per km/), tile(T.earnings, /^Revenue per km/)), T.earnings.tiles);

console.log('\n3. trips, days and hours');
const trips = [T.overview, T.activity, T.earnings, T.trips].map((x) => tile(x, /^Trips Completed/));
check('24 of 25 bookings on Overview, Activity, Earnings, Trips and the fleet’s', same(24, ...trips, row.trips, eco.completed) && ['overview', 'activity', 'earnings', 'trips'].every((n) => /of 25 bookings/.test(tileText(T[n], /^Trips Completed/))) && row.bookings === 25, [trips, row.trips, eco.completed, row.bookings]);
check('…and his pay counts the same 24 trips on 24 days', /24 trips on 24 days/.test(T.pay.text), T.pay.text.slice(1200, 1800));
const cmp = (re) => { const r = T.overview.tables.flatMap((x) => x.rows).find((x) => re.test(x[0])); return num(r?.[1]); };
check('Completion Rate 96%: Overview, Quality and the row beside the fleet', same(96, tile(T.overview, /^Completion Rate/), tile(T.quality, /^Completion Rate/), cmp(/^Completion Rate/)), [tile(T.overview, /^Completion Rate/), tile(T.quality, /^Completion Rate/), cmp(/^Completion Rate/)]);
check('Cancellation Rate 4%: Quality and the row beside the fleet', same(4, tile(T.quality, /^Cancellation Rate/), cmp(/^Cancellation Rate/)), cmp(/^Cancellation Rate/));
check('24 days worked: Activity and the row beside the fleet, over both accounts', same(24, tile(T.activity, /^Days worked/), cmp(/^Days worked/), row.days), [tile(T.activity, /^Days worked/), cmp(/^Days worked/), row.days]);
check('…and so are the bookings, the km and the fares of that table', same(25, cmp(/^Bookings$/)) && same(250, cmp(/^Distance/), tile(T.trips, /^Distance/)) && same(GROSS, cmp(/^Gross Revenue/)), [cmp(/^Bookings$/), cmp(/^Distance/), cmp(/^Gross/)]);
check('Online Hours 69: Overview and Activity; Utilization too', same(69, tile(T.overview, /^Online Hours/), tile(T.activity, /^Online Hours/)) && same(tile(T.overview, /^Utilization/), tile(T.activity, /^Utilization/)), T.activity.tiles);
check('Hours on a trip: Activity and Territory', same(12.5, tile(T.activity, /^Hours on a trip/), tile(T.territory, /^Hours on a trip/)), [tile(T.activity, /^Hours on a trip/), tile(T.territory, /^Hours on a trip/)]);
{
  const t = T.activity.tables.find((x) => x.foot.length), at = (re) => t.head.findIndex((h) => re.test(h)), f = t?.foot[0] || [];
  check('Activity’s day table adds up to its own tiles: trips, km, Gross Revenue, hours', !!t && same(24, num(f[at(/^Trips Completed/)])) && same(250, num(f[at(/^Distance/)])) && same(GROSS, num(f[at(/^Gross/)])) && same(69, num(f[at(/^Online/)])) && same(12.5, num(f[at(/^Hours on a trip/)])), [t?.head, f]);
  const day = t.rows.find((r) => /^9 Dec/.test(r[0]));
  check('…and a day runs to the last drop-off, as the strip below it draws it', /10:00\u201314:30 4\.5 h/.test(day[at(/First/)]) && /9 Dec( 2026)?\s+10:00\u201314:30/.test(T.activity.text), [day, T.activity.text.match(/9 Dec\s+10:00.{0,40}/)]);
}
check('Record’s weeks add up to the same trips and the same Gross Revenue: every trip of his is in them', (() => { const f = T.record.tables.find((x) => x.foot.length)?.foot[0] || []; return f.some((c) => num(c) === 24) && f.some((c) => same(num(c), GROSS)); })(), T.record.tables.map((x) => x.foot));

console.log('\n4. what nobody measured is not a figure');
check('a driver nobody has rated has no rating, not 0.00', !/0\.00/.test(tileText(T.quality, /rating/i)) && /Rider rating\s+Not measured\s+No platform has sent a rating/.test(T.quality.text) && !/Rider rating\s+0\.00/.test(T.overview.text), T.quality.text.slice(700, 1500));
check('the dates keep their capitals inside a sentence', /No pickup can be placed from 1 Dec 2026 to 24 Dec 2026/.test(T.territory.text), T.territory.text.slice(700, 1100));
check('the first and the last of the drivers compared are said in words, never "More than 100%"', /Most of 2/.test(T.overview.text) && /Lowest of 2/.test(T.overview.text) && !/ (100|0)%$/m.test(T.overview.text), T.overview.text.match(/Compared with the fleet[\s\S]{0,900}/)?.[0]);
check('the advances beside the Net Revenue do not say it is before tips: it is the same figure', !/before tips, tolls/.test(T.money.text) && /Net Revenue, last 90 days\s+AED 1,938\.48/.test(T.money.text), T.money.text.match(/Net Revenue, last 90[^\n]*/)?.[0]);

console.log('\n5. the pages beside his');
{
  const P = await open('driver-pay/1?month=2026-12-01');
  const lines = (x) => x.lines.map((l) => `${l.l}=${l.v}`).join('|');
  check('his page on Driver pay and his Pay tab are one sum, line by line', lines(P).length > 100 && lines(P) === lines(T.pay), [lines(P), lines(T.pay)]);
  check('the sum is the engine’s', same(pay.result.pay, line(T.pay, /^Driver pay$/)), [pay.result.pay, line(T.pay, /^Driver pay$/)]);
  const D = await open(`drivers?${WIN}`); const r = D.tables.flatMap((x) => x.rows.map((c) => ({ head: x.head, c }))).find((x) => x.c.some((c) => /Test Driver One/.test(c)));
  const cell = (re) => num(r?.c[r.head.findIndex((h) => re.test(h))]);
  check('the Drivers page prints the same Net Revenue, Gross Revenue and trips for him', same(NET, cell(/^Net Revenue \(AED\)|^Net Revenue$/)) && same(GROSS, cell(/^Gross Revenue/)) && same(24, cell(/^Trips Completed/i)), r);
}
{
  await page.setViewportSize({ width: 390, height: 844 });
  const M = {}; for (const t of ['overview', 'earnings', 'money', 'pay']) M[t] = await open(`driver/p1/${t}?${WIN}${t === 'pay' ? '&month=2026-12-01' : ''}`, '?ui=phone');
  check('the phone shows the same Net Revenue and the same pay', Object.values(M).every((x) => /1,938\.48/.test(x.text)) && M.pay.text.includes(pay.result.pay.toFixed(2)) && !threw.length && !broke.length, [Object.fromEntries(Object.entries(M).map(([n, x]) => [n, x.text.slice(0, 300)])), threw, broke]);
}

console.log('\n6. at a glance: every team\u2019s figures at the top of the page, on the computer and on the phone');
{
  /* The operator, 2026-12-28: "this should have more modals that will give
     required data to everyone at one glance", under the Earnings tab with four
     tiles and half a row of nothing. */
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto(`${base}/?ui=desktop`);   // the phone part above chose the phone
  const groups = (sel, tileSel, head) => page.evaluate(([s, t, h]) => [...document.querySelectorAll(s)].map((g) => ({ name: (h ? g.querySelector(h) : g.previousElementSibling)?.innerText.trim(),
    cols: getComputedStyle(h ? g.querySelector('.kpis') : g).gridTemplateColumns.split(' ').length, tiles: [...g.querySelectorAll(t)].map((k) => ({ l: k.querySelector('.l').textContent.trim(), v: k.querySelector('.n').textContent.trim(), to: k.getAttribute('href') })) })), [sel, tileSel, head]);
  const see = async (hash, phone = false) => { const x = await open(hash, phone ? '?ui=phone' : ''); await page.waitForFunction(() => !document.querySelector('.gl-wait') && ![...document.querySelectorAll('.m-cap')].some((p) => p.textContent === 'Reading.'), null, { timeout: 15000 }).catch(() => {});
    return { text: x.text, g: phone ? await groups('#m .m-stats', '.m-stat', null) : await groups('#view .gl-group', '.kpi', '.gl-h') }; };
  const O = await see(`driver/p1?${WIN}`), E = await see(`driver/p1/earnings?${WIN}`);
  const v = (X, l) => X.g.flatMap((g) => g.tiles).find((t) => t.l === l)?.v;
  check('Overview: four groups, in the order a reader needs them', O.g.map((g) => g.name).join('|') === 'Work|Money|Car and safety|Papers and people', O.g.map((g) => g.name));
  check('Earnings: the same Work and Money, the same tiles in the same order', E.g.map((g) => g.name).join('|') === 'Work|Money' && E.g.every((g, i) => g.tiles.filter((t) => t.l !== 'Month target').map((t) => `${t.l}=${t.v}`).join('|') === O.g[i].tiles.filter((t) => t.l !== 'Month target').map((t) => `${t.l}=${t.v}`).join('|')), [E.g, O.g.slice(0, 2)]);
  check('charging by hand: 31.50 and 18.90, and not the charge of 01:00 the day after', v(O, 'Charging cost') === 'at least AED 50.40', v(O, 'Charging cost'));
  check('Net Revenue after charging cost is the one less the other', v(O, 'Net Revenue after charging cost') === 'at most AED 1,888.08', v(O, 'Net Revenue after charging cost'));
  check('Cash fares by hand: three trips of 100', v(O, 'Cash fares') === 'AED 300.00', v(O, 'Cash fares'));
  check('his fines and accidents only, not the other driver\u2019s', v(O, 'Fines') === '1' && v(O, 'Accidents') === '1', [v(O, 'Fines'), v(O, 'Accidents')]);
  check('one warning; the praise is a note and no warning', v(O, 'Warnings') === '1' && /in 12 months, of 2 notes/.test(O.text), v(O, 'Warnings'));
  check('the days worked are said of the days asked for', v(O, 'Days worked') === '24' && /of 24 days/.test(O.text), v(O, 'Days worked'));
  check('no tile says a word twice, and none is a dash or empty', O.g.flatMap((g) => g.tiles).every((t, i, a) => a.findIndex((x) => x.l === t.l) === i && !/^(\u2014|-|)$/.test(t.v)), O.g.flatMap((g) => g.tiles).map((t) => `${t.l}=${t.v}`));
  check('what is not measured is at the foot with its reason, not a tile', /Rider rating[^\n]*\s+Not measured\s+No platform has sent a rating/.test(O.text) && v(O, 'Rider rating') === undefined);
  check('no row is left half empty: the columns leave at most one hole', O.g.every((g) => { const cells = g.tiles.length + (g.name === 'Work' && g.tiles[0].l === 'Trips Completed' ? 1 : 0); return (g.cols - (cells % g.cols)) % g.cols <= 2; }), O.g.map((g) => [g.name, g.tiles.length, g.cols]));
  const doors = Object.fromEntries(O.g.flatMap((g) => g.tiles).map((t) => [t.l, t.to]));
  check('a tile opens the page behind it', /#driver\/p1\/money/.test(doors['Cash held by driver'] || doors['Cash fares']) && /#fine/.test(doors.Fines) && /#accidents/.test(doors.Accidents) && /#driver\/p1\/quality/.test(doors['Completion Rate']), doors);
  const P = await (async () => { await page.setViewportSize({ width: 390, height: 844 }); return see(`driver/p1?${WIN}`, true); })();
  const all = O.g.flatMap((g) => g.tiles).filter((t) => v(P, t.l) !== undefined);
  check('the phone shows the same groups, and every figure on both reads the same', ['Money', 'Work', 'Car and safety', 'Papers and people'].every((n) => P.g.some((g) => (g.name || '').toLowerCase().includes(n.toLowerCase())))
    && all.length >= 15 && all.every((t) => v(P, t.l) === t.v), [P.g.map((g) => g.name), all.filter((t) => v(P, t.l) !== t.v).map((t) => [t.l, t.v, v(P, t.l)])]);
  check('and nothing throws or answers with an error', !threw.length && !broke.length, [threw, broke]);
}
await browser.close(); srv.close(); real.server.close(); real.server.closeAllConnections?.();
done();

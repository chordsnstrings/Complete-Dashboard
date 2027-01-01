/* THE UNAUTHORIZED PAGES OVER THE REAL API, WITH NOTHING IN THE DATABASE AND
   WITH FOUR TRIPS WORKED OUT BY HAND.
   ─────────────────────────────────────────────────────────────────────
   The other browser tests of these pages read made-up answers, which always
   have rows. The review of 2026-12-25 opened the pages on the real routes:
   - Money recovered drew a month before the start day as a column of zeros:
     "December 2026. Journeys with no booking 0. Still open 0", which is what
     it would have said on the day it went live, beside an Unauthorized page
     counting the same journeys by the hundred. "Cars we could watch" said
     "0.0 journeys with no booking for every 100 days", and once cases existed
     the rate set the trips of the whole month over the few days on which
     seat readings had been counted;
   - it called a car "watched by nobody" when its last booking was older than
     the first reading anybody counted;
   - Vehicle feeds said "every car sent something in 24 hours" and "every car
     in service is on this list" about no car at all;
   - Unauthorized trips and the full list said "0 of 0", "0 faults" and "no
     distance was measured on these journeys" about a period with no journeys,
     and averaged one day ("Last 1 day", "24 Dec – 24 Dec");
   - with Bolt chosen, the line at the top said "(Bolt only)" above the whole
     fleet's count: a trip with no booking belongs to no platform.

   BY HAND. Two cars, one in each fleet, two trips each of 18 km: Ecosine three
   days ago and yesterday, Egari two days ago and yesterday. Readings are
   counted for one car, yesterday and today: 2 trips over 2 car-days = 100.

   A driver's tab said "had no car in this period" above a list of his journeys.
   The phone said "0 unauthorized trips", in green, over a period no seat
   sensor had watched.

   REVERSIONS TRIED (2026-12-25), each fails: noneSorted() returning false (1);
   the rate over all car-days and all trips again (3); the bookings read from
   the first of the month (1); feeds.js without its no-car branch (1);
   "Seat sensor faults" as 0 (1); the days sentence for zero days taken out
   (2); the one-day tile taken out (1); "0 of 0" on the full list (1); the
   platform back in the basis line (2); the phone's "0 unauthorized trips" (1);
   the linked cars taken out of `plates` in unauthorized_routes.js (1). */
import './clock_midmonth.mjs';
import { mountAll } from './mount.mjs';
import { launchChromium } from './browser.mjs';
import { kit, checker } from './unbooked_kit.mjs';
import { app } from '../mockapi.mjs';
import { unbookedCasesRun } from '../src/unbooked_cases.js';

const { check, done } = checker();
const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
let apiPort = 0; const threw = []; const broke = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
const page = await ctx.newPage();
page.on('pageerror', (e) => threw.push(e.message));
/* The page's own files come from the practice server, every answer from the real routes. */
await page.route('**/api/**', async (r) => {
  const u = new URL(r.request().url());
  const x = await fetch(`http://127.0.0.1:${apiPort}${u.pathname}${u.search}`, r.request().method() === 'GET' ? {}
    : { method: r.request().method(), headers: { 'content-type': 'application/json' }, body: r.request().postData() });
  if (x.status >= 500) broke.push(`${x.status} ${u.pathname}`);
  await r.fulfill({ status: x.status, contentType: x.headers.get('content-type') || 'application/json', body: await x.text() });
});
const VIEWS = ['unauthorized', 'segments', 'to-review', 'to-review/agreed', 'to-review/closed', 'to-review/setup', 'money-recovered', 'recovered-trip', 'feeds'];
const read = async (hash, ui = '') => {
  await page.goto('about:blank');
  await page.goto(`${base}/${ui}#${hash}`, { waitUntil: 'load' });
  const host = ui ? '#m' : '#view';
  await page.waitForFunction(([h, n]) => (document.querySelector(h)?.innerText || '').length > n, [host, ui ? 160 : 60], { timeout: 20000 }).catch(async (e) => { if (process.env.SHOW) console.log(await page.evaluate(() => [location.href, document.body.innerText.slice(0, 900), document.querySelector('main')?.id, [...document.body.children].map((x) => `${x.tagName}#${x.id}.${x.className}`)])); throw e; });
  await page.waitForFunction(() => !document.querySelector('#view .skel, #view .loading, #m .loading'), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(900);
  const t = await page.$eval(host, (e) => e.innerText);
  ans[hash] = await page.evaluate(() => document.body.innerText.match(/Basis: every journey a seat sensor[^\n]*/)?.[0] || '');
  if (process.env.SHOW) console.log(`\n=== ${hash}\n${t.replace(/\n+/g, ' | ').slice(0, +process.env.SHOW)}`);
  return t;
};
const ans = {};
const JUNK = /\bNaN\b|undefined|\bnull\b|Invalid Date|\[object|Infinity|\b20\d\d-\d\d-\d\d\b/;

console.log('\nNothing in the database');
{
  const k = await kit(); const s = await mountAll(k.pg); apiPort = s.port;
  const T = {};
  for (const v of VIEWS) T[v] = await read(v);
  check('nine pages open, nothing throws, nothing answers with an error', !threw.length && !broke.length, [threw, broke]);
  const junk = VIEWS.map((v) => [v, (T[v].match(JUNK) || [])[0]]).filter(([, x]) => x);
  check('no page shows a word of the code or a date in digits', !junk.length, junk);
  const u = T.unauthorized;
  check('Unauthorized: nothing recorded is absent, with that reason, and no fault is counted',
    /Distance with passenger, no booking\s+no seat sensor recorded a journey in this period/i.test(u) && /Seat sensor faults\s+no seat reading was on record/i.test(u) && !/0 sensors|on 0 of the|these journeys/.test(u), u.slice(0, 900));
  check('…the days are said in one sentence', /No seat sensor recorded a journey on any day of this period, so nothing in its \d+ days? could be judged\./.test(u), u.slice(600, 1600));
  const g = T.segments;
  check('The full list: no zero, no "0 of 0", no table of five zeros',
    /Unauthorized trips\s+no seat sensor recorded a journey/i.test(g) && !/of 0 journeys|0 records of these|these journeys|Every level/.test(g), (g.match(/.{60}(of 0 journeys|0 records of these|these journeys|Every level).{60}/s) || [g.slice(0, 900)])[0]);
  /* REVERSION: the reason back to 'No car has an unauthorized trip in this period' -> both fail. */
  check('…and no page says that no car has one, when nobody could have seen it', [u, g].every((x) => !/No car has an unauthorized trip/.test(x) && /No journey was examined in this period, so no car can be named/.test(x)),
    [u, g].map((x) => (x.match(/No (car has|journey was).{60}/g) || []).join(' ; ')));
  const f = T.feeds;
  check('Vehicle feeds: no car to look at is not "every car sent something", nor "every car is on this list"',
    !/every car sent|Every car in service|\n\. /i.test(f) && /marks no car as active, so there is no car to look at/.test(f), f.slice(0, 900));
  const m = await read('money-recovered/2026-12');   // cases start on 1 January 2027
  check('Money recovered: a month before the start day is not a column of zeros, and points at the page that counts them',
    /were not sorted into cases, because no case opens for a trip before/.test(m) && /counted on Unauthorized trips/.test(m) && !/Journeys with no booking/.test(m) && !/Still open/.test(m), m.slice(0, 900));
  /* The phone's own shell, on the same nothing. */
  await page.setViewportSize({ width: 390, height: 844 }); const P = {};
  for (const v of ['unauthorized', 'to-review', 'money-recovered', 'recovered-trip']) P[v] = await read(v, '?ui=phone');
  check('the phone: four screens open, and no journey recorded is not a clean record', !threw.length && !broke.length && !Object.values(P).some((x) => JUNK.test(x)) && /No seat sensor|no seat sensor/.test(P.unauthorized) && !/\b0 unauthorized trips/.test(P.unauthorized), [threw, broke, P.unauthorized.slice(0, 600)]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => localStorage.clear());
  s.server.close(); s.server.closeAllConnections?.();
}

console.log('\nTwo fleets, worked out by hand');
{
  const k = await kit(); const { q, at, day, today } = k;
  await k.driver('Test Driver One', 'acc-1'); await k.driver('Test Driver Two', 'acc-2');
  await k.collected('uber', 'ecosine'); await k.collected('uber', 'egari');
  const D = { T70001: ['acc-1', 'Test Driver One', 'ecosine'], T70002: ['acc-2', 'Test Driver Two', 'egari'] };
  const around = async (plate, ago) => { const [account, name, fleet] = D[plate];
    await k.booking(plate, at(ago, '09:30'), at(ago, '10:30'), { account, name, fleet, price: 50 }); await k.booking(plate, at(ago, '14:30'), at(ago, '15:00'), { account, name, fleet, price: 50 });
    await k.journey(plate, at(ago, '12:00'), at(ago, '12:40'), { gap: 90, nearest: 'uber', fleet }); };
  const pass = () => unbookedCasesRun({ q, from: at(20, '00:00'), to: new Date().toISOString() });
  await around('T70001', 3); await around('T70001', 1); await around('T70002', 1); await around('T70002', 2);
  /* Readings are counted from yesterday; T70003's only booking is older. */
  await k.booking('T70003', at(6, '09:00'), at(6, '09:30'), { fleet: 'ecosine', price: 50 });
  await q(`INSERT INTO unbooked_watch (day, plate, fleet_id, sources, readings) VALUES ($1,'T70001','ecosine',ARRAY['fms_live'],50), ($2,'T70001','ecosine',ARRAY['fms_live'],50)`, [day(1), today]);
  const month = async (qs = '') => (await fetch(`http://127.0.0.1:${apiPort}/api/unbooked/month?month=${day(1).slice(0, 7)}${qs}`)).json();

  /* The start day is after every trip, as it is on the day this goes live. */
  await k.rule('start_day', day(-7)); await pass();
  let s = await mountAll(k.pg); apiPort = s.port;
  const early = await month();
  check('readings counted before the start day give no rate: 0.0 for every 100 days was never measured', early.journeys.found === 0 && early.watched.cars === 1 && early.watched.per_100_car_days === null, early.watched);
  const eT = await read(`money-recovered/${day(1).slice(0, 7)}`);
  check('…and the page gives the cars without the rate', /1 car sent a seat reading/.test(eT) && !/for every 100 days/.test(eT), eT.slice(-900));
  s.server.close(); s.server.closeAllConnections?.();

  await q(`DELETE FROM unbooked_rule`); await k.rule('start_day', day(40)); await pass();
  s = await mountAll(k.pg); apiPort = s.port;
  const M = await month(); const inMonth = [3, 1, 1, 2].filter((x) => day(x).slice(0, 7) === day(1).slice(0, 7)).length;
  check('every trip of the month is sorted; the rate is the two trips of the watched days, over those days', M.journeys.found === inMonth && M.watched.per_100_car_days === (day(1).slice(0, 7) === today.slice(0, 7) ? 100 : 200), [M.journeys, M.watched]);
  check('a car whose last booking is older than the first counted reading is not called unwatched', !M.watched.not_watched.some((x) => x.plate === 'T70003') && M.watched.not_watched.some((x) => x.plate === 'T70002'), M.watched.not_watched);
  const T = {}; threw.length = 0; broke.length = 0;
  for (const v of [...VIEWS, 'to-review/1', 'driver/p1/unauthorized', 'unauthorized?platform=bolt', 'unauthorized?fleet=egari', `unauthorized?from=${day(1)}&to=${day(1)}`]) T[v] = await read(v);
  check('the platform filter is not claimed: the count is the fleet’s, and the page says so',
    /4 journeys carried/.test(T['unauthorized?platform=bolt']) && /\(both fleets\)/.test(ans['unauthorized?platform=bolt']) && /The Bolt filter does not change this page/.test(ans['unauthorized?platform=bolt']) && !/Bolt only/.test(ans['unauthorized?platform=bolt']), ans['unauthorized?platform=bolt']);
  const p1 = T['driver/p1/unauthorized'];
  check('the driver’s own tab: his two journeys are counted, never "had no car" above a list of them', /Journeys linked to this driver\s+2\s/.test(p1) && /36 km/.test(p1) && !/had no car in this period/.test(p1), p1.slice(700, 1600));
  check('one fleet: its two trips and its own 36 km', /2 journeys carried/.test(T['unauthorized?fleet=egari']) && /36 km/.test(T['unauthorized?fleet=egari']) && /\(Egari only\)/.test(ans['unauthorized?fleet=egari']), T['unauthorized?fleet=egari'].slice(0, 700));
  const one = T[`unauthorized?from=${day(1)}&to=${day(1)}`];
  check('one day: no average, and one date once', /Last day with data\s+2\s/i.test(one) && !/\d a day\b/.test(one), one.slice(0, 900));
  const junk2 = Object.keys(T).map((v) => [v, (T[v].match(JUNK) || [])[0]]).filter(([, x]) => x);
  check('no page shows a word of the code or a date in digits', !junk2.length, junk2);
  check('fourteen pages open with four trips, nothing throws', !threw.length && !broke.length, [threw, broke]);
  s.server.close(); s.server.closeAllConnections?.();
}
await browser.close(); srv.close();
done();

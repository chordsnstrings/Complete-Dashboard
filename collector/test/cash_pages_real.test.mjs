/* THE CASH AND RECORD PAGES OVER THE REAL API, WITH NOTHING IN THE DATABASE
   AND WITH A SMALL ONE WHOSE ANSWERS ARE WORKED OUT BY HAND.
   ─────────────────────────────────────────────────────────────────────
   Every other browser test of these pages reads mock answers, and a mock
   answer always has rows and always agrees with itself. The review of
   2026-12-25 opened the pages on the real routes and found what that hides:
   - Monthly payroll threw on a month with nobody in it ("Cannot set
     properties of null"), so the page could not be opened at all;
   - it said a driver "had no trip in this month" beside his trip of the day
     before, because the platform had sent no commission for him;
   - How riders paid said "AED 1,005.00 is still to be collected … of
     AED 515.00 in fares";
   - "Every driver listed is paid" and "Every driver on record is listed" were
     said over an empty list;
   - dates came out as 2026-12-22.

   THE FIGURES, BY HAND. One: 120 in cash five days ago, counted at 300 three
   days ago, 80 in cash yesterday, 150 handed in today = 230. Two: 60 in cash
   and 500 advanced = 560. Three: a hotel ride paid 55 in cash = 55. Held 845.
   Hotels owe 200 (95 days old) + 90, a salary owes 70 = 360.

   REVERSIONS TRIED (2026-12-25), each fails: the empty-list line taken out of
   salary.js drawRows (2 fail); whyNot(...) in salary.js put back to "had no
   trip" (1); the settlement meta put back to "of … in fares" (1); DMY taken
   out of cash_held.js (1); the empty wording in advances.js put back (1);
   heldFromDay() returning the window's own first day (2); onlyWords()
   returning nothing (1). */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';
import { refreshDriverDays } from '../src/rollup.js';
import { refreshCashFareDay } from '../src/history_rollup.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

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
  const x = await fetch(`http://127.0.0.1:${apiPort}${u.pathname}${u.search}`);
  if (x.status >= 500) broke.push(`${x.status} ${u.pathname}`);
  await r.fulfill({ status: x.status, contentType: x.headers.get('content-type') || 'application/json', body: await x.text() });
});
const VIEWS = ['settlement', 'settlement/cash', 'settlement/receivables', 'corporate', 'deposits', 'advances', 'advance', 'salary', 'opening', 'policy', 'import-sheet', 'hotel-payment'];
const read = async (hash) => {
  await page.goto('about:blank');
  await page.goto(`${base}/#${hash}`, { waitUntil: 'networkidle' });
  /* An empty Where the money is says one sentence of 47 letters; its tabs stand above
     #view since the menu moved (2026-12-29), so they no longer make it longer. */
  await page.waitForFunction(() => !document.querySelector('#view .skel') && (document.querySelector('#view')?.innerText || '').length > 30, null, { timeout: 20000 });
  await page.waitForTimeout(500);
  return page.$eval('#view', (e) => e.innerText);
};
const readAll = async () => { const t = {}; for (const v of VIEWS) t[v] = await read(v); return t; };

console.log('\nnothing in the database');
{
  const db = new PGlite(); await applySchema(db);
  const m = await mountAll(db); apiPort = m.port;
  const t = await readAll();
  const bad = VIEWS.filter((v) => /could not load this view/i.test(t[v]));
  check('every page opens', !bad.length && !threw.length && !broke.length, JSON.stringify([bad, threw, broke]));
  check('Monthly payroll says nobody drove, and still lets a driver be added',
    /No driver had a trip or a salary in/.test(t.salary) && /add a driver who is not listed/i.test(t.salary), t.salary.slice(0, 400));
  const claims = VIEWS.filter((v) => /Every driver (listed|on record) (is|has|can)|Every driver has an opening count/.test(t[v]));
  check('nothing is claimed about "every driver" when there is none', !claims.length, claims.join());
  m.server.close(); await db.close();
}

console.log('\nthree drivers, worked out by hand');
{
  const db = new PGlite(); await applySchema(db);
  const q = (s, p = []) => db.query(s, p).then((r) => r.rows);
  const [{ d: today }] = await q(`SELECT to_char((now() AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS d`);
  const back = (n) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
  let n = 0;
  const person = async (name, platform, ext) => {
    const [d] = await q('INSERT INTO driver (full_name) VALUES ($1) RETURNING id', [name]);
    await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, display_name, basis) VALUES ($4, $1, $2, $3, 'human')`, [ext, d.id, name, platform]);
    return Number(d.id);
  };
  const trip = (platform, ext, name, day, price, pay, hotel = null) => q(`INSERT INTO trip
      (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, distance_km, status, payment_type, price, partner_name, partner_id)
    VALUES ($1, $2, 'ecosine', 'T1', $3, $4, $5::timestamptz, 10, $6, $7, $8, $9, $10)`,
  [platform, `x${n++}`, ext, name, `${day}T10:00:00+04:00`, platform === 'hotel' ? 'Completed' : 'finished', pay, price, hotel, hotel && 'p1']);
  const entry = (id, name, type, dir, book, amount, on) => q(`INSERT INTO driver_ledger
      (person_id, person_name, resolved_from, type_code, direction, book, amount, effective_on, entered_by, note)
    VALUES ($1, $2, 'person_id', $3, $4, $5, $6, $7::date, 'ahsan', 'test')`, [id, name, type, dir, book, amount * dir, on]);
  const one = await person('Test Driver One', 'bolt', 'b1'); const two = await person('Test Driver Two', 'bolt', 'b2');
  await person('Test Driver Three', 'hotel', 'h3');
  await trip('bolt', 'b1', 'Test Driver One', back(5), 120, 'cash'); await trip('bolt', 'b1', 'Test Driver One', back(1), 80, 'cash');
  await trip('bolt', 'b2', 'Test Driver Two', back(2), 60, 'cash');
  /* Not cash; it puts him on the road in this month whatever day this runs. */
  await trip('bolt', 'b1', 'Test Driver One', today, 40, 'app_payment');
  await trip('hotel', 'h3', 'Test Driver Three', back(95), 200, 'room-charge');
  await trip('hotel', 'h3', 'Test Driver Three', back(3), 90, 'room-charge', 'Test Hotel');
  await trip('hotel', 'h3', 'Test Driver Three', back(3), 70, 'posted-for-salary');
  await trip('hotel', 'h3', 'Test Driver Three', back(2), 55, 'cash');
  await entry(one, 'Test Driver One', 'cash_opening', 1, 'cash', 300, back(3));
  await entry(one, 'Test Driver One', 'cash_deposit', -1, 'cash', 150, today);
  await entry(two, 'Test Driver Two', 'cash_advance', 1, 'advance', 500, back(1));
  await refreshDriverDays({ query: (s, p) => db.query(s, p), connect: async () => ({ query: (s, p) => db.query(s, p), release() {} }) });
  await refreshCashFareDay({ query: (s, p) => db.query(s, p), connect: async () => ({ query: (s, p) => db.query(s, p), release() {} }) });
  const m = await mountAll(db); apiPort = m.port; threw.length = 0; broke.length = 0;
  /* Thirty days, so the answer does not depend on the day of the month this runs. */
  const span = `?from=${back(29)}&to=${today}`;
  const t = {}; for (const v of VIEWS) t[v] = await read(`${v}${/settlement|corporate/.test(v) ? span : ''}`);
  t.where = await read(`where${span}`);
  check('nothing broke', !threw.length && !broke.length, JSON.stringify([threw, broke]));
  const held = ['settlement', 'settlement/cash', 'deposits', 'advances', 'opening', 'where'].filter((v) => !t[v].includes('AED 845.00'));
  check('cash held is AED 845.00 on every page that shows it', !held.length, held.join());
  const owed = ['settlement/receivables', 'corporate', 'hotel-payment'].filter((v) => !t[v].includes('AED 360.00') && !(t[v].includes('AED 290.00') && t[v].includes('AED 70.00')));
  check('what hotels and staff owe is AED 360.00 on every page that shows it', !owed.length, owed.join());
  check('and the ages add up: 160 under a month old, 200 over 90 days', /Total\s+AED 160\.00\s+AED 0\.00\s+AED 0\.00\s+AED 200\.00\s+AED 360\.00/.test(t['settlement/receivables']), t['settlement/receivables'].slice(0, 900));
  check('what is still to be collected is its two parts, not a share of the fares',
    /AED 1,005\.00 is still to be collected/.test(t.settlement) && /AED 845\.00 in cash, AED 160\.00 billed/.test(t.settlement) && !/of AED [\d,.]+ in fares/.test(t.settlement), t.settlement.slice(0, 300));
  const pay = await read(`salary`); const early = back(2).slice(0, 7) !== today.slice(0, 7);
  check('a driver who drove is not said to have had no trip: the reason is the commission',
    /1 driver: no Bolt order was received[^.]*what Bolt kept cannot be measured/.test(pay) || (!early && /what Bolt kept cannot be measured/.test(pay)), pay.slice(-600));
  /* The other two drove two and three days ago: on the 1st and the 2nd that was last month. */
  check('\u2026and "no trip in this month" is said of nobody who has one', early ? /2 drivers: no completed trip in this month/.test(pay) : !/no (completed )?trip in this month/.test(pay), pay.slice(-600));
  /* Cash held is a position on a day. Choosing "Today" moved it to nothing on
     two pages while Cash hand-in still said 845, for the same evening. */
  const day = `?from=${today}&to=${today}`;
  const oneDay = {}; for (const v of ['settlement', 'settlement/cash', 'where']) oneDay[v] = await read(`${v}${day}`);
  check('with only today chosen the same pages still say AED 845.00 is held today',
    Object.values(oneDay).every((x) => x.includes('AED 845.00')), JSON.stringify(Object.entries(oneDay).map(([k, x]) => [k, x.slice(0, 260)])));
  const his = await (await fetch(`http://127.0.0.1:${m.port}/api/driver/money-statement?person=${two}&from=${today}&to=${today}`)).json();
  check('and the driver\u2019s own page holds the same AED 560.00 for him', his.places?.driver?.value === 560 && his.places.driver.carried === 560, JSON.stringify(his.places?.driver || his));
  /* One platform chosen is one platform's balance, and the headline says so. */
  const bolt = {}; for (const v of ['settlement/cash', 'settlement/receivables', 'corporate']) bolt[v] = await read(`${v}${span}&platform=bolt`);
  check('filtered to Bolt: "nobody owes for a ride on Bolt", never "nobody owes the fleet", and the cash is said to be Bolt\u2019s',
    /Nobody owes for a ride on Bolt/.test(bolt['settlement/receivables']) && !/owes the fleet/.test(bolt['settlement/receivables'])
    && /in cash from rides on Bolt/.test(bolt['settlement/cash']) && !/No driver has an opening count/.test(bolt['settlement/cash'])
    && /No hotel or company booking on Bolt in these dates/.test(bolt.corporate), JSON.stringify(Object.values(bolt).map((x) => x.slice(0, 300))));
  const iso = VIEWS.filter((v) => v !== 'import-sheet' && /\b20\d\d-\d\d-\d\d\b/.test(t[v]));
  check('no page prints a date as 2026-12-22', !iso.length, iso.map((v) => `${v}: ${t[v].match(/.{0,40}20\d\d-\d\d-\d\d.{0,20}/)?.[0]}`).join(' | '));
  m.server.close(); await db.close();
}
await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

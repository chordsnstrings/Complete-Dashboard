/* The trip list — the record, browsable.
   ─────────────────────────────────────────────────────────────────────────
   Every number this product shows is an aggregate of one table, and until now
   that table could not be read. An operator asking "what happened on that
   job" had a driver page, a vehicle page, and a CSV. Twelve thousand
   bookings, and no list of them.

   The failure modes guarded here are the ones list endpoints always have:
   `total` quietly reporting the page size instead of the window — which turns
   "12,641 trips" into "100 trips" and nobody notices, because a hundred rows
   are on screen; a second page that repeats the first; a search that matches
   nothing because the term was compared case-sensitively; and telematics
   journeys counted as bookings, which doubles the fleet.

   Both halves are checked — the route, and then the real page rendered
   against the real route — because the join is where this product's worst
   bugs have lived.

   Every date here is relative to the day the suite runs. Fixed dates would
   make the browser half of this file pass only while "today" happened to sit
   inside the seeded month; the front end has no way to be told a window other
   than the one a reader could pick, so the data is placed where a reader's
   own picks will find it.

   Rebuilt 2026-12-25 with the page (the audit, trips 0 to 11). Taken out to
   prove the new checks, one at a time and put back:
     · `revenue`/`km` without the search in their WHERE (sum over the window)
       → "the total is the search's" fails;
     · unpriced_complimentary returned as 0 → "a free ride is not a fare on its
       way" and the page's own count fail;
     · unpriced_cancelled back to "anything but completed" → "a trip still
       under way is not a cancellation" fails;
     · LINE_OF without 'braintree' → the payment table's rows fail;
     · the unlabelled bookings left out of payLines → "the payment table is
       every booking" fails. */
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { applySchema } from './schema.mjs';
import { readFileSync } from 'node:fs';
import { mountAll } from './mount.mjs';
import { launchChromium } from './browser.mjs';

const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
await applySchema(db);

/* A Dubai calendar day, n days back. The product stores and groups on Dubai
   days, so a fixture that counts in UTC days seeds rows either side of a
   boundary the assertions do not know about. */
const DAY = (n) => new Intl.DateTimeFormat('en-CA',
  { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' })
  .format(new Date(Date.now() - n * 864e5));

let n = 0;
const trip = (o) => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name,
     requested_at, ended_at, pickup_addr, dropoff_addr, distance_km, status, price, currency, raw)
   VALUES ($1,$2,$3,$4,$5,$6,$7::timestamptz,$7::timestamptz + interval '20 min',
           $8,$9,$10,$11,$12,'AED','{}'::jsonb)`,
  [o.platform, `x${++n}`, o.fleet || 'ecosine', o.plate, o.drv, o.name,
    o.at, o.from, o.to, o.km ?? 10, o.status || 'completed', o.price ?? null]);

/* ── the counted fixture, far enough back that nothing a reader can pick
      overlaps it: ten days, four Uber bookings each (one a cancellation),
      one hotel booking each, one FMS journey each. 50 bookings, 10 journeys. */
const OLD_FROM = DAY(209), OLD_TO = DAY(200);
for (let d = 0; d < 10; d++) {
  const day = DAY(209 - d);
  for (let i = 0; i < 4; i++) {
    await trip({ platform: 'uber', plate: `L${i}`, drv: `u${i}`, name: `Driver ${i}`,
      at: `${day}T0${i + 5}:00:00+04`, from: 'X - Deira - Dubai - UAE', to: 'Y - Al Barsha - Dubai - UAE',
      status: i === 3 ? 'rider_cancelled' : 'completed' });
  }
  await trip({ platform: 'hotel', fleet: 'egari', plate: 'L0', drv: 'h1', name: 'Hotel Hand',
    at: `${day}T12:00:00+04`, from: 'Q - Al Garhoud - Dubai - UAE', to: 'Z - Dubai Marina - Dubai - UAE',
    price: 150 });
  await trip({ platform: 'fms', plate: `L${d % 4}`, drv: `u${d % 4}`, name: `Driver ${d % 4}`,
    at: `${day}T20:00:00+04`, from: 'X - Deira - Dubai - UAE', to: 'Y - Al Barsha - Dubai - UAE' });
}
/* One booking outside that window, so "does the window apply" is answerable. */
await trip({ platform: 'uber', plate: 'LZZ', drv: 'uz', name: 'Out Of Window',
  at: `${DAY(250)}T09:00:00+04`, from: 'X - Deira - Dubai - UAE', to: 'Y - Al Barsha - Dubai - UAE' });

/* ── the browsable fixture: more bookings than fit on a page, inside the last
      week, so the range control's own choices reach them. Mixed channels,
      because a list that only ever sees one channel cannot show the bug where
      it silently shows one channel. */
for (let i = 0; i < 130; i++) {
  const hotel = i % 10 === 0;
  await trip({
    platform: hotel ? 'hotel' : 'uber', fleet: hotel ? 'egari' : 'ecosine',
    plate: `M${i % 7}`, drv: `m${i % 7}`, name: `Recent Driver ${i % 7}`,
    at: `${DAY(i % 6)}T${String(i % 24).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00+04`,
    from: 'R - Business Bay - Dubai - UAE', to: 'S - Al Quoz - Dubai - UAE',
    price: hotel ? 150 : null, status: i % 25 === 0 ? 'rider_cancelled' : 'completed',
  });
}
for (let i = 0; i < 12; i++) {
  await trip({ platform: 'fms', plate: `M${i % 7}`, drv: `m${i % 7}`, name: `Recent Driver ${i % 7}`,
    at: `${DAY(i % 6)}T23:0${i % 6}:00+04`, from: 'R - Business Bay - Dubai - UAE', to: 'S - Al Quoz - Dubai - UAE' });
}

const { get } = await mountAll(db, { serverRoutes: true });
const WIN = `from=${OLD_FROM}&to=${OLD_TO}`;
const list = async (extra = '') => (await get(`/api/trips/list?${WIN}${extra}`)).body;

console.log('\n/api/trips/list');
const base = await list();
check('answers rows', Array.isArray(base.rows) && base.rows.length > 0, JSON.stringify(base).slice(0, 120));
check('counts bookings, not journeys', base.total === 50, `total ${base.total}`);
check('shown is the page, total is the window', base.shown === base.rows.length && base.total >= base.shown,
  `${base.shown}/${base.total}`);
check('the window applies — the older booking is not in it',
  !base.rows.some((r) => String(r.plate) === 'LZZ'));
check('and neither is this week', !base.rows.some((r) => String(r.plate).startsWith('M')));
check('newest first', base.rows.every((r, i) => i === 0
  || new Date(base.rows[i - 1].requested_at) >= new Date(r.requested_at)));
check('carries the channel on the row', base.rows.every((r) => !!r.platform));
check('carries the fleet on the row', base.rows.every((r) => !!r.fleet_id));
check('says how many of THIS page carry a fare', base.priced === base.rows.filter((r) => r.has_fare).length,
  `priced ${base.priced}`);
check('explains an empty fare in a reader\u2019s words, one line each', Array.isArray(base.notes) && base.notes.length === 3
  && base.notes.every((x) => x.length < 120 && !/_|has_fare|column/.test(x)), JSON.stringify(base.notes));
check('…and does not call the wait a week: the payments are read every hour', /hours after the trip/.test(base.notes[0]) && !/weekly/i.test(base.notes.join(' ')));
check('echoes the window it answered for',
  base.window?.from === OLD_FROM && base.window?.to === OLD_TO, JSON.stringify(base.window));

console.log('\nkind');
const tele = await list('&kind=telematics');
check('telematics is its own population', tele.total === 10, `total ${tele.total}`);
check('telematics rows are not bookings', tele.rows.every((r) => r.is_booking === false));
const both = await list('&kind=all');
check('both = bookings + journeys', both.total === base.total + tele.total, `total ${both.total}`);

console.log('\npaging');
const p1 = await list('&limit=20&offset=0');
const p2 = await list('&limit=20&offset=20');
const p3 = await list('&limit=20&offset=40');
check('a page is the size asked for', p1.shown === 20, `shown ${p1.shown}`);
check('total does not shrink to the page', p1.total === 50 && p2.total === 50, `${p1.total}/${p2.total}`);
check('page two is not page one',
  new Set([...p1.rows, ...p2.rows].map((r) => r.external_id)).size === 40);
check('truncated while there is more', p1.truncated === true && p2.truncated === true);
check('not truncated at the end', p3.truncated === false && p3.shown === 10, `${p3.shown}`);
check('offset is echoed', p2.offset === 20);
check('limit is clamped, not trusted', (await list('&limit=99999')).limit === 500);
check('a zero limit does not empty the page', (await list('&limit=0')).limit === 100);
check('a negative offset reads as the start', (await list('&offset=-5')).offset === 0);

console.log('\nsearch');
const byPlate = await list('&q=L0');
check('search by plate narrows', byPlate.total < base.total && byPlate.total > 0, `total ${byPlate.total}`);
check('search by plate matches the plate', byPlate.rows.every((r) => /L0/i.test(r.plate || '')));
const byName = await list('&q=hotel hand');
check('search by driver name is case-insensitive', byName.total === 10, `total ${byName.total}`);
const byPlace = await list('&q=garhoud');
check('search by place matches an address', byPlace.total === 10, `total ${byPlace.total}`);
/* The access gate's `_fmsearch` (api/access/middleware.js) names the classes
   whose columns a role's search may match. Finance holds names and plates but
   not places, so its search for a place must find nothing — the rows would
   otherwise answer "which trips went there" with the addresses nulled.
   REVERSION: drop the may('LOC') guard in the handler — this finds 10. */
check('a search held to names and plates does not match a place',
  (await list('&q=garhoud&_fmsearch=ID,VEH')).total === 0);
check('…while a name still matches under it', (await list('&q=hotel hand&_fmsearch=ID,VEH')).total === 10);
check('…and a search held to nothing still matches the trip id, the row itself',
  (await list('&q=x1&_fmsearch=none')).total > 0);
check('a search that matches nothing says so, and does not fall back to everything',
  (await list('&q=zzzznothing')).total === 0);
/* 40 Uber bookings run Deira → Al Barsha; the ten FMS journeys run the same
   road and must not be counted, and neither must the one outside the window. */
check('search still respects the window and the kind',
  (await list('&q=deira')).total === 40, String((await list('&q=deira')).total));

/* The total under the table is the total of what was searched for, over every
   page of it. Ten hotel rides at AED 150 in the counted window, 10 km each. */
check('the total is the search\u2019s own: the money and the distance of everything it matches', byName.revenue === 1500 && byName.km === 100
  && byName.completed === 10, JSON.stringify([byName.revenue, byName.km, byName.completed]));
check('\u2026and not of the page it returned', (await list('&q=hotel hand&limit=2')).revenue === 1500);
check('a search with no fare in it has no total, which is not AED 0', (await list('&q=u1&limit=2')).revenue === null || (await list('&q=L1')).revenue === null,
  String((await list('&q=L1')).revenue));

console.log('\noutcome and channel');
check('completed excludes the cancellations', (await list('&outcome=completed')).total === 40,
  String((await list('&outcome=completed')).total));
check('not completed is the cancellations', (await list('&outcome=not_completed')).total === 10,
  String((await list('&outcome=not_completed')).total));
check('an outcome nobody offers is ignored, not injected',
  (await list("&outcome=' OR 1=1--")).total === 50);
check('the channel chip applies', (await list('&platform=hotel')).total === 10);
check('the fleet chip applies', (await list('&fleet=egari')).total === 10);

/* ── the page, against the same routes ───────────────────────────────── */
console.log('\nthe page');
const shell = express();
shell.use(express.static('api/public'));
shell.use('/api', (req, res) => get(`/api${req.url}`)
  .then((r) => res.status(r.status).json(r.body))
  .catch((e) => res.status(500).json({ error: String(e) })));
const server = shell.listen(0);
const url = `http://127.0.0.1:${server.address().port}`;

/* The window the browser will be asked for, and the answer the route gives
   for it — so the assertions compare the page against the API rather than
   against a number written down twice. */
const api = (await get('/api/trips/list?days=7&limit=100&offset=0')).body;
const api2 = (await get(`/api/trips/list?days=7&limit=100&offset=100`)).body;

const browser = await launchChromium();
const page = await browser.newPage({ viewport: { width: 1500, height: 1400 } });
const errs = [];
page.on('pageerror', (e) => errs.push(String(e.message)));
/* The Classic screen was removed (2026-12-25). This file used to open
   ?skin=classic and read the search's and the page's counts off three tiles
   (Trips in this window · On this page · Carrying a fare). Arkiv keeps the
   WINDOW's figures in 00 (the hero is Carrying a fare) and says what the
   search and the page hold in one line beside the table, .trips-count:
   "In this window: N — … · on this page rows 1–100 · P carrying a fare"
   (api/public/trips.js draw). The checks below read that line; each still
   asserts the same fact against the same route answer. */
await page.goto(`${url}/?ui=desktop#trips?days=7`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#view table tbody tr', { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(1500);

const fmtNum = (v) => Number(v).toLocaleString('en-US');
const read = () => page.evaluate(() => ({
  tiles: [...document.querySelectorAll('#view .kpi')].map((k) => k.innerText.replace(/\n/g, ' | ')),
  hero: document.querySelector('#view .cband .kpi.is-hero')?.innerText.replace(/\n/g, ' | ') || '',
  foot: document.querySelector('#view [data-panel="trips-list"] tfoot')?.innerText.replace(/\s+/g, ' ') || '',
  count: document.querySelector('#view .trips-count')?.textContent || '',
  rows: document.querySelectorAll('#view [data-panel="trips-list"] tbody tr').length,
  channels: [...new Set([...document.querySelectorAll('#view [data-panel="trips-list"] tbody tr')]
    .map((r) => (r.children[1]?.innerText || '').split('·')[0].trim()))],
  text: document.querySelector('#view').innerText,
}));
const v = await read();
check('the page rendered without throwing', errs.length === 0, errs.join(' | '));
check('the route has more than one page to give', api.truncated === true && api.total > 100, `total ${api.total}`);
check('the page drew a row per trip on the page', v.rows === api.shown, `${v.rows} vs ${api.shown}`);
check('the count shows the WINDOW total, not the page',
  v.count.startsWith(`In these dates: ${fmtNum(api.total)} bookings`), `${v.count} — api total ${api.total}`);
check('the same line says what the page holds, and which rows',
  v.count.includes(`Rows 1\u2013${fmtNum(api.shown)} are on this page`), v.count);
check('the channel is on the row, not only in a chip above', v.channels.length > 1, v.channels.join(','));
check('a fare shows where the channel publishes one', /AED\s*150/.test(v.text));
check('and where it does not, the row says what it is waiting for', /awaiting Uber/.test(v.text) && /no charge/.test(v.text));
check('no provider code is on the screen: rider_cancelled is \u201cCancelled by rider\u201d', /Cancelled by rider/.test(v.text) && !/rider_cancelled|unpriced_|fare_derived|has_fare|duration_s/.test(v.text));
check('the page leads with the bookings, not with a count of fares', /^bookings$/i.test(v.hero.split(' | ')[0]) && v.hero.split(' | ')[1] === fmtNum(api.total), v.hero);
check('the page agrees with the route about how many carry a fare', v.tiles.some((x) => x.startsWith(`Bookings with a fare | ${fmtNum(api.priced)} |`)), v.tiles.join(' // '));
check('the last row is the total of these dates: bookings, completed, km, Gross Revenue', v.foot.includes(`${fmtNum(api.total)} bookings`)
  && v.foot.includes(`${fmtNum(api.completed)} completed`) && v.foot.includes(fmtNum(Math.round(api.km))) && v.foot.includes(`AED ${fmtNum(api.revenue)}`), `${v.foot} — api ${api.revenue}`);
check('the CSV of the same rows is offered', /Download every booking/i.test(v.text));

/* Search, driven through the real box. */
/* A term that matches SOME of the window. Matching none would let every
   assertion below pass on an empty table. */
await page.fill('#view input[type=search]', 'm3');
await page.waitForTimeout(900);
const searched = (await get('/api/trips/list?days=7&q=m3&limit=100')).body;
const s = await read();
check('the search term matches part of the window, not none of it and not all',
  searched.total > 0 && searched.total < api.total, `${searched.total} of ${api.total}`);
check('typing in the box filters the table', s.rows === searched.shown && s.rows < v.rows,
  `${s.rows} vs ${searched.shown}`);
check('and the count follows the search', s.count.includes(`: ${fmtNum(searched.total)} booking`), s.count);
check('and says it is a search, not the window', /^Matching this search: /.test(s.count), s.count);
check('and the total row is the search\u2019s', /This search/.test(s.foot) && s.foot.includes(`${fmtNum(searched.total)} booking`)
  && s.foot.includes(`${fmtNum(searched.completed)} completed`), s.foot);

await page.fill('#view input[type=search]', '');
await page.waitForTimeout(900);

/* Paging, driven through the real buttons. */
const first = await page.evaluate(() => document.querySelector('#view [data-panel="trips-list"] tbody tr')?.innerText || '');
await page.evaluate(() => [...document.querySelectorAll('#view button')]
  .find((b) => b.textContent.trim() === 'Older')?.click());
await page.waitForTimeout(1200);
const o = await read();
const firstAfter = await page.evaluate(() => document.querySelector('#view [data-panel="trips-list"] tbody tr')?.innerText || '');
check('Older moves to different rows', firstAfter !== first && firstAfter.length > 0, firstAfter.slice(0, 40));
check('the second page is what the route says it is', o.rows === api2.shown, `${o.rows} vs ${api2.shown}`);
check('and says which rows they are', /Rows 101\u2013/.test(o.count), o.count);
check('and the total is still the window, not what is left',
  o.count.startsWith(`In these dates: ${fmtNum(api.total)} bookings`), o.count);
/* The whole row opens the booking, and the outcome word is a link for a
   keyboard. The time still opens the car's replay of that day. */
const doors = await page.evaluate(() => { const tr = document.querySelector('#view [data-panel="trips-list"] tbody tr');
  return { trip: tr.querySelectorAll('a[href^="#trip/"]').length, click: tr.hasAttribute('data-click') }; });
check('a row is a door to its booking, by click and by keyboard', doors.trip === 1 && doors.click, JSON.stringify(doors));
await page.evaluate(() => [...document.querySelectorAll('#view button')]
  .find((b) => b.textContent.trim() === 'Newer')?.click());
await page.waitForTimeout(1200);
const backAgain = await page.evaluate(() => document.querySelector('#view [data-panel="trips-list"] tbody tr')?.innerText || '');
check('Newer comes back to where it started', backAgain === first, backAgain.slice(0, 40));

/* Telematics is a different population and the page must say so rather than
   quietly adding twelve thousand journeys to the booking count. */
await page.selectOption('#view select', { label: 'Tracker journeys (GPS, not bookings)' }).catch(() => {});
await page.waitForTimeout(1000);
const t = await read();
const apiT = (await get('/api/trips/list?days=7&kind=telematics&limit=100')).body;
check('the kind selector changes the population', t.count.startsWith(`In these dates: ${fmtNum(apiT.total)} tracker journey`),
  `${t.count} — api ${apiT.total}`);
check('and the page names it, so a journey is never read as a booking',
  /tracker journeys/.test(t.count) && /GPS, not bookings/.test(t.text), t.count);

/* ── and on the phone, which is where the question gets asked ─────────── */
/* "What happened on that job" is asked standing next to the car. The desktop's
   nine-column table does not survive 390px, so the phone renders the same list
   as cards — and the number at the top of it has to be the same number. */
console.log('\nthe phone');
const ph = await browser.newPage({
  viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 '
    + '(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
});
const phErrs = [];
ph.on('pageerror', (e) => phErrs.push(String(e.message)));
await ph.goto(`${url}/#trips?days=7`, { waitUntil: 'domcontentloaded' });
await ph.waitForSelector('.m-row', { timeout: 20000 }).catch(() => {});
await ph.waitForTimeout(1200);
const m = await ph.evaluate(() => ({
  text: document.body.innerText,
  cards: document.querySelectorAll('.m-row').length,
  /* Each card's own words. textContent, not innerText: Arkiv sets the card's
     date-and-channel line in mono capitals (arkiv-m.css .m-row .v span), and
     innerText reports the transformed "HOTEL". */
  cardText: [...document.querySelectorAll('.m-row')].map((r) => r.textContent),
  wide: document.documentElement.scrollWidth > window.innerWidth + 1,
}));
check('the phone screen rendered without throwing', phErrs.length === 0, phErrs.join(' | '));
check('it drew a card per trip', m.cards >= 40, String(m.cards));
check('and leads with the same total the desktop does',
  m.text.includes(fmtNum(api.total)), `looking for ${api.total}`);
/* The two shells have to mean the same thing by the same address.
   ─────────────────────────────────────────────────────────────────────────
   The phone router read view/param/sub out of the hash and stopped, so every
   window and channel filter a link carried was dropped. Measured on one
   build, one browser, the same URL #trips?days=7:
     desktop  /api/trips/list?from=2026-08-26&to=2026-09-01&limit=100
     phone    /api/trips/list?period=month&limit=40
   A seven-day link opened on a phone showed the month, silently. */
check('the phone honours the window in the address, as the desktop does',
  /applyWindow\(parseHash\(\)\)/.test(readFileSync('api/public/m/app.js', 'utf8')),
  'the address is the authority on every shell, not just the desktop one');
check('and both shells apply it through the same function',
  /export function applyWindow/.test(readFileSync('api/public/data.js', 'utf8'))
  && /applyWindow\(r\);/.test(readFileSync('api/public/app.js', 'utf8')),
  'two copies of a precedence rule are two rules that will drift');
check('a phone filter pick goes through the address, not straight into state',
  /setFilter\(\{/.test(readFileSync('api/public/m/app.js', 'utf8')),
  'render() reads the hash now, so a pick written only to state is overwritten by its own re-render');
check('nothing pushes the phone sideways', !m.wide);
/* Read off the cards themselves (integration, 2026-11-12). The check read the
   whole page's innerText for "Uber" and "Hotel", so it passed on any mixed-case
   mention — the controls sentence, which MOB moved off the top of the deck —
   and failed once only the cards' capitalised line was left, while every card
   still carried its channel. Now: every card names one, and both channels of
   the mock's week appear. */
check('the channel is on every card, not in a filter above',
  m.cardText.length > 0 && m.cardText.every((t) => /\b(Uber|Hotel|Bolt|Yango|Careem)\b/i.test(t))
    && m.cardText.some((t) => /Uber/i.test(t)) && m.cardText.some((t) => /Hotel/i.test(t)),
  m.cardText.filter((t) => !/\b(Uber|Hotel|Bolt|Yango|Careem)\b/i.test(t)).slice(0, 2).join(' | '));
check('a cancelled trip says so on the card', /cancelled/i.test(m.text));
await ph.fill('.m-search input', 'm3');
await ph.waitForTimeout(900);
const ms = await ph.evaluate(() => ({ text: document.body.innerText, cards: document.querySelectorAll('.m-row').length }));
check('the phone search narrows the list', ms.cards < m.cards && ms.cards > 0, `${ms.cards} vs ${m.cards}`);
check('and says what it is showing', /matching/i.test(ms.text), ms.text.slice(0, 120));

/* ── three reasons a fare cell is empty, and the one that was a lie ─────────
   This endpoint divided unpriced bookings into exactly two buckets and named
   a cause for each in prose it serves to the reader: "A cancelled ride that
   charged nothing has no fare and never will."

   Measured on production 2026-09-08, that sentence was being served over 8
   rides in the trailing thirty days and 27 more in May 2026 whose stored
   uber_payments blob shows real earnings and a real service fee — AED 15.00
   to AED 90.00 the provider says the rider WAS charged. They arrive as rows
   described "adjust", the fare column is not populated on those, and the walk
   wrote the resulting null over the price. A blank cell is a gap a reader can
   chase; a confident wrong reason is not.

   Two properties are held here: the third bucket exists and is counted, and
   every count on the response describes the WINDOW rather than the page it
   happens to have returned. */
{
  const charged = async (o) => q(
    `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name,
       requested_at, ended_at, pickup_addr, dropoff_addr, distance_km, status, price, currency, raw)
     VALUES ('uber',$1,'ecosine','L9','u9','Fee Driver',$2::timestamptz,
             $2::timestamptz + interval '3 min','X - Deira - Dubai - UAE',
             'Y - Al Barsha - Dubai - UAE', 1, 'rider_cancelled', $3, 'AED', $4::jsonb)`,
    [o.id, o.at, o.price ?? null, JSON.stringify(o.raw)]);
  /* A day of its own, clear of every other fixture in this file, so the
     counts below are exactly the four rows seeded here. */
  const day = DAY(300);
  /* Billed: the provider's own payments row shows money against it. */
  await charged({ id: 'fee-1', at: `${day}T08:00:00+04`,
    raw: { uber_payments: { fare: null, earnings: 11.06, service_fee: -3.75, adjustment: 11.06 } } });
  await charged({ id: 'fee-2', at: `${day}T08:10:00+04`,
    raw: { uber_payments: { fare: null, earnings: 13.27, service_fee: -4.50, adjustment: 13.27 } } });
  /* Repaired by the fix, and saying so: a derived fare, flagged. */
  await charged({ id: 'fee-3', at: `${day}T08:20:00+04`, price: 15,
    raw: { uber_payments: { fare: 15, earnings: 11.06, service_fee: -3.75, fare_derived: true } } });
  /* And a cancellation that genuinely charged nothing — no payments row at
     all. This one, and only this one, may be called free. */
  await charged({ id: 'free-1', at: `${day}T08:30:00+04`, raw: {} });

  const w = `from=${day}&to=${day}`;
  const all = (await get(`/api/trips/list?${w}&limit=500`)).body;
  check('a cancellation the provider billed is not counted as one that charged nothing',
    all.unpriced_but_charged === 2, JSON.stringify({
      charged: all.unpriced_but_charged, free: all.unpriced_cancelled }));
  check('…and the one with no payments record at all still is',
    all.unpriced_cancelled === 1, String(all.unpriced_cancelled));
  check('a derived fare is counted as priced and flagged as derived',
    all.derived_fares === 1 && all.priced === 1, JSON.stringify(
      { derived: all.derived_fares, priced: all.priced }));
  check('the row carries the flag too, so a reader can tell',
    all.rows.find((r) => r.external_id === 'fee-3')?.fare_derived === true
    && all.rows.find((r) => r.external_id === 'fee-1')?.charged_off_trip === true
    && all.rows.find((r) => r.external_id === 'free-1')?.charged_off_trip === false);
  check('the note no longer promises that an unpriced cancellation charged nothing',
    !/never will/.test(all.notes.join(' ')) && /was charged a cancellation fee/.test(all.notes.join(' ')), all.notes.join(' '));

  /* A FREE RIDE IS NOT A FARE ON ITS WAY, AND A TRIP UNDER WAY IS NOT A
     CANCELLATION. On production on 2026-12-25 "Completed, fare not filed yet"
     was 7, and 6 of them were complimentary hotel rides that will never have
     a fare. */
  const odd = DAY(320);
  await trip({ platform: 'hotel', plate: 'L9', drv: 'h9', name: 'Free Ride', at: `${odd}T08:00:00+04`, from: 'A - Deira', to: 'B - Deira' });
  await q(`UPDATE trip SET payment_type = 'foc-complimentary' WHERE driver_name = 'Free Ride'`);
  await trip({ platform: 'uber', plate: 'L9', drv: 'u9', name: 'Waiting Ride', at: `${odd}T09:00:00+04`, from: 'A - Deira', to: 'B - Deira' });
  await q(`UPDATE trip SET payment_type = 'braintree' WHERE driver_name = 'Waiting Ride'`);
  await trip({ platform: 'hotel', plate: 'L9', drv: 'h9', name: 'Open Ride', at: `${odd}T10:00:00+04`, from: 'A - Deira', to: 'B - Deira', status: 'started' });
  await trip({ platform: 'uber', plate: 'L9', drv: 'u9', name: 'Gone Ride', at: `${odd}T11:00:00+04`, from: 'A - Deira', to: 'B - Deira', status: 'rider_cancelled' });
  await trip({ platform: 'uber', plate: 'L9', drv: 'u9', name: 'Paid Ride', at: `${odd}T12:00:00+04`, from: 'A - Deira', to: 'B - Deira', price: 40 });
  await q(`UPDATE trip SET payment_type = 'cash' WHERE driver_name = 'Paid Ride'`);
  const o9 = (await get(`/api/trips/list?from=${odd}&to=${odd}`)).body;
  check('a free ride is not a fare on its way', o9.unpriced_completed === 2 && o9.unpriced_complimentary === 1, JSON.stringify([o9.unpriced_completed, o9.unpriced_complimentary]));
  check('a trip still under way is not a cancellation', o9.unpriced_cancelled === 1 && o9.unpriced_open === 1, JSON.stringify([o9.unpriced_cancelled, o9.unpriced_open]));
  check('the parts of the fare status add up to the bookings', o9.priced + o9.unpriced_cancelled + o9.unpriced_but_charged + o9.unpriced_completed + o9.unpriced_open === o9.total, JSON.stringify(o9));

  /* The payment table: every booking on one line, and the money ties. */
  const md = (await get(`/api/mix/detail?by=payment&from=${odd}&to=${odd}`)).body;
  const { payLines, paidBy, outcomeWord } = await import('../api/public/bookingwords.js');
  const pl = payLines(md);
  check('the payment table is every booking, the ones with no payment type included', pl.total.n === o9.total && pl.rows.find((r) => r.key === 'none')?.n === 2,
    JSON.stringify(pl.rows.map((r) => [r.key, r.n])));
  check('\u2026and its money is the list\u2019s own Gross Revenue', pl.total.revenue === o9.revenue && o9.revenue === 40, `${pl.total.revenue} ${o9.revenue}`);
  check('a card in the app is owed by the platform, cash is with the driver', /Accounts Receivable: Platforms/.test(pl.rows.find((r) => r.key === 'card')?.where || '')
    && /Cash held by Drivers/.test(pl.rows.find((r) => r.key === 'cash')?.where || ''), JSON.stringify(pl.rows));
  check('what Uber does not explain is not explained here', /To be confirmed/.test(payLines({ groups: [{ label: 'offline', n: 1 }] }).rows[0].where)
    && payLines({ groups: [{ label: 'zz_new', n: 1 }] }).rows[0].key === 'other');
  /* Every code production held between April 2025 and December 2026. */
  const STATUS = ['completed', 'rider_cancelled', 'finished', 'client_cancelled', 'driver_did_not_respond', 'driver_cancelled', 'driver_rejected', 'complete',
    'driver_cancelled_after_accept', 'optional_ride_driver_did_not_respond', 'cancelled', 'optional_ride_driver_rejected', 'client_did_not_show', 'fare_split',
    'offer_rejected', 'driver_booking', 'started', 'payment_booking_failed', 'delivery_failed', 'driving_with_client'];
  const PAY = ['braintree', 'apple_pay', 'offline', 'cash', 'in_app', 'derivative', 'paypal', 'zaakpay', 'digital', 'google_pay', 'pos-driver', 'cashless', 'cash-driver',
    'room-charge', 'kcp_pg', 'posted-for-salary', 'hotel-charge', 'cash-supervisor', 'pos-supervisor', 'business', 'foc-complimentary', 'alipay2', 'default', 'stored_value', 'upi'];
  check('no code of either kind reaches the reader with an underscore or a hyphen in it',
    STATUS.every((s) => !/_/.test(outcomeWord(s))) && PAY.every((c) => !/_|kcp|braintree|zaakpay|foc-|pos-/i.test(paidBy('uber', c))),
    JSON.stringify([STATUS.map((s) => outcomeWord(s)), PAY.map((c) => paidBy('uber', c))]));

  /* THE COUNTS ARE THE WINDOW'S, NOT THE PAGE'S. `total` was a count(*) over
     the window while every figure beside it was a filter over the LIMIT/OFFSET
     page, under the same names on the same response — 5.75x out at the default
     limit on a 675-booking day. */
  const page = (await get(`/api/trips/list?${w}&limit=1`)).body;
  check('every count describes the window even when one row is returned',
    page.total === all.total && page.priced === all.priced
    && page.completed === all.completed
    && page.unpriced_cancelled === all.unpriced_cancelled
    && page.unpriced_but_charged === all.unpriced_but_charged
    && page.shown === 1,
    JSON.stringify({ shown: page.shown, total: page.total, priced: page.priced,
      charged: page.unpriced_but_charged }));
}

/* The figure and its caption must describe the SAME population. `priced` moved
   from the page to the window when the summary was fixed, and this caption did
   not move with it: caught on the production mirror rendering "5,156" above
   "of the 100 rows on this page". */
{
  const src = readFileSync('api/public/trips.js', 'utf8');
  const tile = (src.match(/label: 'Bookings with a fare'[^\n]*/) || [''])[0];
  check('the fare tile is captioned with the population it actually counts',
    /d\.priced/.test(tile) && /d\.total/.test(tile) && !/d\.shown/.test(tile), tile.slice(0, 160));
}

await browser.close();
server.close();
/* ── one person, one name (audit 2026-12-25, cross-cutting 7) ───────────────
   Each channel files its own spelling of a driver, so one person was two names
   down this list and a third on their own page. The names here come out of the
   register at run time and are never printed.
   REVERSION: drop the `canonicalName` loop in /api/trips/list and the first
   two fail; drop `named` from the search and the third does. */
{
  const { MERGES, canonicalName } = await import('../api/identity_map.js');
  const idOf = (m) => m.merge?.ids?.[0] || m.merge?.id;
  const m = MERGES.find((x) => idOf(x) && x.merge.name && canonicalName(x.keep.id) === x.keep.name
    && !x.merge.name.toLowerCase().includes(x.keep.name.toLowerCase()) && !x.keep.name.toLowerCase().includes(x.merge.name.toLowerCase()));
  const day = DAY(340);
  await trip({ platform: 'uber', plate: 'L1', drv: m.keep.id, name: m.keep.name, at: `${day}T10:00:00+04` });
  await trip({ platform: 'bolt', plate: 'L1', drv: idOf(m), name: m.merge.name, at: `${day}T12:00:00+04` });
  await trip({ platform: 'bolt', plate: 'L2', drv: 'nobody-1', name: 'Test Driver One', at: `${day}T13:00:00+04` });
  const at = `/api/trips/list?from=${day}&to=${day}`;
  const { rows } = (await get(at)).body;
  const pair = rows.filter((r) => r.plate === 'L1');
  check('two channels\u2019 spellings of one person are shown as one name', pair.length === 2 && pair.every((r) => r.driver_name === m.keep.name));
  check('\u2026and what the channel filed is kept where it differs, and only there', pair.find((r) => r.platform === 'bolt')?.filed_name === m.merge.name
    && rows.filter((r) => r.filed_name).length === 1 && rows.some((r) => r.driver_name === 'Test Driver One'));
  const hit = (await get(`${at}&q=${encodeURIComponent(m.keep.name)}`)).body;
  check('\u2026and a search for the name on the screen finds the bookings filed under the other', hit.total === 2 && hit.rows.length === 2, String(hit.total));
  const no = (await get(`${at}&q=zz-nobody`)).body;
  check('\u2026and a search that names nobody finds nothing', no.total === 0, String(no.total));
}

await db.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

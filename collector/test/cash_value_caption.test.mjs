/* CASH TRIPS THAT CARRY NO AMOUNT ARE COUNTED, AND THE REASON IS THE TRUE ONE.
   ─────────────────────────────────────────────────────────────────────────
   Uber sends no fare on a cash trip: the amount arrives later, on Uber's
   payments report. The cash page once had a "Value known" column that read a
   dash for 41 of 46 drivers with no word about why. Since 2026-12-25 the page
   shows what each driver still holds instead, and a cash trip with no amount
   is NOT in that figure, so it must say three things: how many such trips, on
   which platform and why, and beside each driver how many of his are among
   them. All of it comes from the rows: a sentence that hard-coded "Uber sends
   no fare" would be wrong the day it starts to, or the day another stops.

   Rendered through the real view against a seeded database, because the
   sentence is composed in the browser and a JSON assertion cannot see it.

   REVERSIONS TRIED (2026-12-25): the per-driver "N without an amount" dropped
   from settlement.js, 1 fails; `no_amount_by` dropped from the note, 1 fails. */
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { launchChromium, openNotes } from './browser.mjs';

const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
await applySchema(db);

/* Three drivers taking cash. Two are on the channel that publishes no fare,
   one is on the channel that does — the production shape, in miniature. */
let n = 0;
const cashTrip = (platform, drv, name, day, price) => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name,
     requested_at, ended_at, distance_km, status, payment_type, price)
   VALUES ($1, $2, 'ecosine', 'L100', $3, $4, $5::timestamptz, $5::timestamptz + interval '15 min',
           8, 'completed', 'cash', $6)`,
  [platform, `c${++n}`, drv, name, `${day}T09:00:00+04`, price]);

const DAYS = ['2026-08-10', '2026-08-11', '2026-08-12'];
for (const day of DAYS) {
  await cashTrip('uber', 'u-1', 'Amina Rashid', day, null);
  await cashTrip('uber', 'u-2', 'Bilal Noor', day, null);
  await cashTrip('hotel', 'h-1', 'Chandra Rao', day, 90);
}
/* The payout side does report what one of the silent-channel drivers took, so
   the sentence can say the money is visible from the other direction. */
await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day,
           net, tips, salik, cash, source, pseudo)
         VALUES ('uber', 'ecosine', 'Amina Rashid', 'u-1', '2026-08-11', 300, 0, 0, 260, 'uber_rest', false)`);

/* Each account belongs to a person: cash is held by a person, and what no
   account's person can be found for is said apart ("on no driver's name"). */
for (const [platform, ext, name] of [['uber', 'u-1', 'Amina Rashid'], ['uber', 'u-2', 'Bilal Noor'], ['hotel', 'h-1', 'Chandra Rao']]) {
  const [d] = await q(`INSERT INTO driver (full_name) VALUES ($1) RETURNING id`, [name]);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, display_name, basis) VALUES ($1, $2, $3, $4, 'human')`, [platform, ext, d.id, name]);
}
const { get } = await mountAll(db, { serverRoutes: true });
const shell = express();
shell.use(express.static('api/public'));
shell.use('/api', (req, res) => get(`/api${req.url}`)
  .then((x) => res.status(x.status).json(x.body))
  .catch((e) => res.status(500).json({ error: String(e) })));
const server = shell.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await launchChromium();
const page = await browser.newPage({ viewport: { width: 1500, height: 1200 } });

/* The front end holds a stale-while-revalidate copy of every GET (data.js),
   which is right for a reader and wrong for a fixture that changes underneath
   the page: without clearing it the second render answers from the first. */
const read = async () => {
  await page.goto(`${base}/?ui=desktop`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch { /* private mode */ } });
  await page.goto(`${base}/?ui=desktop#settlement/cash?from=2026-08-01&to=2026-08-31`,
    { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-panel="cash-holders"] tbody tr', { timeout: 20000 });
  await page.waitForTimeout(500);
  await openNotes(page);
  return page.evaluate(() => {
    const at = (n) => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
    const t = document.querySelector('[data-panel="cash-holders"] table');
    const heads = [...t.querySelectorAll('thead th')].map((h) => at(h).replace(/[↑↓]/g, '').trim());
    const trips = heads.indexOf('Cash trips');
    return {
      trips: Object.fromEntries([...t.querySelectorAll('tbody tr')].map((r) => [at(r.cells[0]), at(r.cells[trips])])),
      band: at(document.querySelector('.absband')), text: at(document.querySelector('#view')),
    };
  });
};

console.log('\na cash trip with no amount says how many, and why');
const r = await read();
const whose = (name) => Object.entries(r.trips).find(([k]) => k.startsWith(name))?.[1];
check('the drivers with cash trips are all listed, the ones whose trips carry no amount too',
  Object.keys(r.trips).length === 3, JSON.stringify(r.trips));
check('…each of those two says 3 of his trips have no amount, and the third says nothing of the kind',
  ['Amina Rashid', 'Bilal Noor'].every((n) => /3 without an amount/.test(whose(n) || '')) && !/without/.test(whose('Chandra Rao') || ''), JSON.stringify(r.trips));
check('the page counts them for the fleet', /Cash trips with no amount ?6/.test(r.band), r.band.slice(0, 400));
check('…names the platform that sends no amount, and why', /Uber/.test(r.band) && /payments report/.test(r.band), r.band.slice(0, 400));
check('…and does not name the one that does', !/hotel/i.test(r.band.slice(r.band.indexOf('Cash trips with no amount'), r.band.indexOf('Cash trips with no amount') + 220)), r.band.slice(0, 400));
/* The other side of the same money: what the platform itself says he took. */
check('the platform’s own figure for one of them is on the page, in its own column', /Platform’s own figure/.test(r.text) && /AED 260\.00/.test(r.text), r.text.slice(0, 600));

console.log('\nand when every trip carries an amount, none is counted as missing');
await q(`UPDATE trip SET price = 75 WHERE price IS NULL`);
const r2 = await read();
check('no driver has a trip without an amount', !Object.values(r2.trips).some((v) => /without/.test(v)), JSON.stringify(r2.trips));
check('…and the fleet’s count is 0', /Cash trips with no amount ?0/.test(r2.band), r2.band.slice(0, 300));

await browser.close();
server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

/* THE SECOND READING OF THE DRIVER AND TRACKER PAGES (2026-12-26): figures that
   did not agree with the words beside them.

   PROVED by taking each change out, one at a time (2026-12-26). In the suites that
   already owned the pages: markOf() back on the state alone fails "every place 30
   minutes old or more is hollow" in rightnow_page:
     - the "Of it, cash fares" line of driverledger.js: "the printed sum is the
       printed figure" fails (the mock holds AED 500 of advanced cash);
     - the "Stopped on a trip" column of driverplaces.js: "the parts add up" fails;
     - the two verdicts added to feeds.js: "the groups add up to the cars" fails;
     - evenTop() answering its input: "half of the scale" fails;
     - 'trip length' out of metric_unit.js: "a trip length is in km" fails. */
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';
import { unitFor } from '../api/public/metric_unit.js';
import { evenTop } from '../api/public/retention.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  \u2713 ${n}`)) : (fail++, console.log(`  \u2717 ${n} ${x}`)); };

check('a trip length is in km', unitFor({ label: 'Average trip length' }) === 'km' && unitFor({ label: 'Distance driven' }) === 'km' && unitFor({ label: 'Bookings' }) === '');
check('half of the scale is a whole number of people, and no bar is over the top', [1, 2, 3, 7, 11, 41, 73, 99, 250].every((n) => evenTop(n) >= n && Number.isInteger(evenTop(n) / 2)), String(evenTop(41)));

const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const errs = [];
const open = async (hash, sel) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(`${base}/${hash}`); await p.waitForSelector(sel, { timeout: 25000 }); await p.waitForTimeout(400); return p; };
const num = (t) => Number(String(t).replace(/[^\d.-]/g, ''));

{
  const p = await open('#driver/drv-0/money', 'text=/Exposure = /');
  const t = await p.evaluate(() => document.querySelector('#view').innerText.replace(/\s+/g, ' '));
  const val = (re) => { const m = t.match(re); return m ? num(m[1]) : null; };
  const owed = val(/Net owed (?:AED )?([\d,.]+)/), fares = val(/Of it, cash fares.*?AED ([\d,.]+)/), net = val(/Net Revenue, last 90 days.*?AED ([\d,.]+)/);
  const pctSaid = [...t.matchAll(/([\d.]+)%/g)].map((m) => +m[1]);
  check('the printed sum is the printed figure: (Net owed + cash fares held) over Net Revenue', fares != null && net > 0 && pctSaid.includes(Math.round(((owed || 0) + fares) / net * 1000) / 10), JSON.stringify([owed, fares, net, pctSaid]));
}
{
  const p = await open('#driver/drv-0/territory', 'th:has-text("Parked off-duty")');
  const r = await p.evaluate(() => { const tb = [...document.querySelectorAll('#view table')].find((t) => [...t.querySelectorAll('thead th')].some((h) => /^Parked off-duty/.test(h.textContent)));
    const heads = [...tb.querySelectorAll('thead th')].map((x) => x.textContent.replace(/[\u25b2\u25bc\u2191\u2193\s]+$/, '').trim());
    return { heads, rows: [...tb.querySelectorAll('tbody tr, tfoot tr')].map((x) => [...x.cells].map((c) => c.textContent.trim())) }; });
  const min = (s) => (/(\d+) ?h/.test(s) ? +s.match(/(\d+) ?h/)[1] * 60 : 0) + (/(\d+) ?min/.test(s) ? +s.match(/(\d+) ?min/)[1] : 0);
  const at = (h) => r.heads.indexOf(h);
  check('where they park: waiting, stopped on a trip and off duty add up to the time, in every row and in the total', r.rows.length > 1 && at('Stopped on a trip') > 0
    && r.rows.every((x) => min(x[at('Time')]) > 0 && min(x[at('Waiting for a trip')]) + min(x[at('Stopped on a trip')]) + min(x[at('Parked off-duty')]) === min(x[at('Time')])), JSON.stringify(r));
}
{
  const p = await open('#feeds', '[data-panel="feeds-cabman"] table');
  const t = await p.evaluate(() => document.querySelector('[data-panel="feeds-cabman"]').innerText.replace(/\s+/g, ' '));
  const m = t.match(/(\d+) cars on CABMAN\u2019s list: ([^.]*)\./);
  check('the groups add up to the cars on CABMAN\u2019s list', m && m[2].split(', ').reduce((a, x) => a + parseInt(x, 10), 0) === +m[1], t.slice(0, 300));
}
check('nothing thrown', errs.length === 0, errs.join(' | '));
await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

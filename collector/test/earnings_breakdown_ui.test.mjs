/* WHERE THE MONEY WENT in the browser (FIX-STATUS EBD) — the driver page's
   Earnings tab against mockapi.mjs, in both skins.
     · the panel draws the per-platform account: the corrected total on its
       face (not folded under ⓘ in Arkiv — the focus pass folds prose), the
       Uber week table with a cut week said as such, Bolt's commission and
       what Bolt owes the fleet, and the bookings that never ran;
     · the tiles keep their FIGURES and lead their sub-lines with what they
       cover: Net earnings names Bolt at its trip prices, Bank collection
       names Uber's payouts only, Cash in hand splits by platform;
     · a server without the route (404) removes the panel and leaves the
       tiles as they were; any other failure is said in the panel, in words,
       and never holds the rest of the tab.
   Synthetic data only. SHOTS=<dir> writes screenshots there. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const SHOTS = process.env.SHOTS || null;
const flat = (s) => String(s || '').replace(/\s+/g, ' ');

const browser = await launchChromium();
async function open({ skin = 'classic', breakdown = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  if (breakdown) await page.route('**/api/driver/money-breakdown*', (r) => r.fulfill(breakdown));
  await page.goto(`${base}/?ui=desktop&skin=${skin}#driver/drv-0/earnings`, { waitUntil: 'load' });
  await page.waitForSelector('text=Net earnings', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(900);
  const where = page.locator('[data-panel="earn-where"]');
  const out = {
    errs,
    present: await where.count(),
    where: flat(await where.innerText().catch(() => '')),
    ledeShown: await where.locator('p.where-lede').isVisible().catch(() => false),
    /* textContent, not innerText: Arkiv folds a plain note under ⓘ, where it
       is in the page but not drawn. */
    quote: await where.locator('text=/never ran carried a price quoted/').count(),
    quoteText: flat(await where.locator('text=/never ran carried a price quoted/').first().textContent().catch(() => '')),
    body: flat(await page.locator('body').innerText()),
  };
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/earn-where-${skin}${breakdown ? `-${breakdown.status}` : ''}.png`, fullPage: true });
  await ctx.close();
  return out;
}

for (const skin of ['classic', 'arkiv']) {
  console.log(`${skin}:`);
  const v = await open({ skin });
  check('the tab draws without a page error', v.errs.length === 0, v.errs.join(' | '));
  check('the panel is drawn', v.present === 1);
  check('…its lede gives the corrected total on the face, beside the tile and why they differ', v.ledeShown
    && /work earned AED 9,034\.43/.test(v.where) && /Net earnings tile reads AED 9,334\.25, AED 299\.82 more/.test(v.where), v.where.slice(0, 400));
  check('…Uber week by week: the cut week says so; a whole week shows its bank payout', /1 of 7 days/.test(v.where)
    && /none dated here/.test(v.where) && /1,845\.08/.test(v.where), v.where.slice(0, 600));
  check('…Bolt from its own orders: commission, the cash rides kept, and what Bolt owes the fleet',
    /275\.73/.test(v.where) && /the driver kept the whole fare/.test(v.where) && /Bolt owes the fleet/.test(v.where) && /384\.78/.test(v.where), v.where.slice(0, 900));
  check('…the bookings that never ran are named with their quote, as counted nowhere', v.quote === 1
    && /9 Bolt bookings that never ran carried a price quoted to the rider, AED 623\.00 in all\. Bolt charged nothing on them/.test(v.quoteText), v.quoteText);
  check('…no gendered wording about the driver', !/\b(his|he|him)\b/i.test(v.where), (v.where.match(/.{30}\b(his|he|him)\b.{30}/i) || [''])[0]);
  check('the Net earnings tile leads with what it adds: Uber after its fee + Bolt at its trip prices',
    /Uber after its fee \+ Bolt at its trip prices, before its commission/.test(v.body), '');
  check('…and no tile claims to include a quote any more', !/quoted on|never ran included/.test(v.body));
  check('the Bank collection tile says it is Uber\u2019s payouts only, and how Bolt pays', /Uber\u2019s payouts only/.test(v.body) && /Bolt pays the fleet weekly in one sum/.test(v.body), '');
}

console.log('Bolt from trip prices (its order feed did not answer):');
/* The review of 2026-12-17: the API adds the fees Bolt charged into Bolt's
   figure here, and the panel must say so — not show the rides alone beside a
   lede that carries the sum. */
const fallback = { from: '2026-11-01', to: '2026-11-30', person_id: 402, uber: null, hotel: null, cash_trips: [],
  bolt: { source: 'trip_prices', rides: 2, price: 200, commission: null, commission_pct: null, net: null,
    fees: { n: 1, commission: null, net: null, charged: 15.6 }, earned: 215.6, cash: null, in_app: null, owed_to_fleet: null,
    quoted_not_run: { bookings: 0, amount: null, counted: false },
    why: 'some completed Bolt rides are not in Bolt\u2019s order feed, so Bolt is the completed rides\u2019 prices and the fees Bolt charged, before a commission Bolt did not report' },
  total: { earned: 215.6, parts: [{ platform: 'bolt', earned: 215.6, basis: 'before Bolt\u2019s commission (not reported)' }],
    tile_net_earnings: 215.6, difference: 0, why_different: 'Both take Bolt at its trip prices, before a commission Bolt did not report, so Bolt is not the difference.', accounts_beyond_tile: 0 } };
const fb = await open({ breakdown: { status: 200, json: fallback } });
check('the rides AND the fee Bolt charged are named, with the sum the lede gives', fb.present === 1
  && /2 finished rides at AED 200\.00 and 1 cancellation or no-show fee Bolt charged, AED 15\.60 \u2014 AED 215\.60 in all/.test(fb.where)
  && /work earned AED 215\.60/.test(fb.where) && fb.errs.length === 0, fb.where.slice(0, 500));

console.log('failures:');
const gone = await open({ breakdown: { status: 404, json: { error: 'not found' } } });
check('a server without the route (404): no panel, no page error', gone.present === 0 && gone.errs.length === 0, gone.errs.join(' | '));
check('…and the tiles are left as they were', !/Uber\u2019s payouts only/.test(gone.body) && !/Bolt at its trip prices/.test(gone.body) && /Net earnings/.test(gone.body));
const bad = await open({ breakdown: { status: 500, json: { error: 'boom' } } });
check('any other failure is said in the panel, in words, and the tab still draws', bad.present === 1
  && /Where the money went could not be read/.test(bad.where) && /Net earnings/.test(bad.body) && bad.errs.length === 0, bad.where);

await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

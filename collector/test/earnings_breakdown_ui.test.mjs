/* WHERE THE MONEY WENT in the browser (FIX-STATUS EBD) — the driver page's
   Earnings tab against mockapi.mjs, on the Arkiv page. (It ran in both
   skins until the Classic screen was removed on 2026-12-25; the "classic"
   pass is gone, and so is ?skin= on every page this file opens.)
     · the panel draws the platforms' own statements and NO total of its own:
       until Stage 5 (2026-12-25) it opened with "The driver's work earned AED
       ..." beside the tab's Net Revenue and not equal to it (the UI audit,
       driver-earnings 3). REVERSION: print b.total.earned in earnwhere.js
       again and "no second total" fails in every case below;
     · the Uber week table with a cut week said as such, Bolt's commission and
       what Bolt owes the fleet, and the bookings that never ran;
     · the tiles above are the money statement's (drivermoney.js,
       test/driver_tabs_agree.test.mjs), and nothing relabels a tile;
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

/* The panel's total never comes back, whatever the answer holds. */
/* The tab's own money: Net Revenue in the first line and in the statement. */
const moneyDrawn = (v) => /Net Revenue\s*:?\s*AED [\d,]+\.\d\d/i.test(v.body) && /Gross Revenue[^A]{0,40}AED [\d,]+\.\d\d/i.test(v.body) && /Revenue per Trip/.test(v.tiles);
const noTotal = (v) => !/work earned|Net earnings|9,034\.43/i.test(v.whereAll);
const browser = await launchChromium();
async function open({ breakdown = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  if (breakdown) await page.route('**/api/driver/money-breakdown*', (r) => r.fulfill(breakdown));
  await page.goto(`${base}/?ui=desktop#driver/drv-0/earnings`, { waitUntil: 'load' });
  await page.waitForSelector('text=Net Revenue', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(900);
  /* A panel that is not there is an answer, not something to wait 30 s for. */
  page.setDefaultTimeout(2500);
  const where = page.locator('[data-panel="earn-where"]');
  const out = {
    errs,
    present: await where.count(),
    where: flat(await where.innerText().catch(() => '')),
    /* The panel's notes as well as what is drawn. The cases below that use
       this were written against the Classic panel, which printed its
       captions; Arkiv folds a plain note under ⓘ (in the page, not drawn),
       so a caption is read here, and what is ON THE FACE is still `where`. */
    whereAll: flat(await where.textContent().catch(() => '')),
    /* textContent, not innerText: Arkiv folds a plain note under ⓘ, where it
       is in the page but not drawn. */
    quote: await where.locator('text=/never ran carried a price quoted/').count(),
    quoteText: flat(await where.locator('text=/never ran carried a price quoted/').first().textContent().catch(() => '')),
    body: flat(await page.locator('body').innerText()),
    /* textContent, not innerText: the labels are uppercased by CSS. */
    tiles: flat(await page.evaluate(() => [...document.querySelectorAll('#view .kpis > .kpi')]
      .map((k) => `${k.querySelector('.l')?.textContent || ''} ${k.querySelector('.n')?.textContent || ''}`).join(' | '))),
  };
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/earn-where${breakdown ? `-${breakdown.status}` : ''}.png`, fullPage: true });
  await ctx.close();
  return out;
}

{
  console.log('arkiv:');
  const v = await open();
  check('the tab draws without a page error', v.errs.length === 0, v.errs.join(' | '));
  check('the panel is drawn', v.present === 1);
  check('…and no second total of the driver\u2019s work beside Net Revenue', noTotal(v) && /not the same total/.test(v.whereAll), v.where.slice(0, 400));
  check('…Uber week by week: the cut week says so; a whole week shows its bank payout', /1 of 7 days/.test(v.where)
    && /none dated here/.test(v.where) && /1,845\.08/.test(v.where), v.where.slice(0, 600));
  check('…Bolt from its own orders: commission, the cash rides kept, and what Bolt owes the fleet',
    /275\.73/.test(v.where) && /Kept by the driver on \d+ cash rides?/i.test(v.where) && /the whole fare and the booking fee/.test(v.where) && /Bolt owes the fleet/i.test(v.where) && /384\.78/.test(v.where), v.where.slice(0, 900));
  check('…the bookings that never ran are named with their quote, as counted nowhere', v.quote === 1
    && /9 Bolt bookings that never ran carried a price quoted to the rider, AED 623\.00 in all\. Bolt charged nothing on them/.test(v.quoteText), v.quoteText);
  check('…no gendered wording about the driver', !/\b(his|he|him)\b/i.test(v.where), (v.where.match(/.{30}\b(his|he|him)\b.{30}/i) || [''])[0]);
  /* WTM1b: the tiles it led are gone, so no tile carries its lead. REVERSION:
     put relabelEarnTiles back on EARN_TILES with a Net earnings tile and the
     lead returns. */
  check('no tile on the tab is relabelled by this panel any more (the tiles it led have left)',
    !/by platform it is AED/.test(v.body) && !/payouts only, dated in this window/.test(v.body) && !/Net earnings\s*AED/.test(v.tiles), v.tiles.slice(0, 300));
  check('…and no tile claims to include a quote any more', !/quoted on|never ran included/.test(v.body));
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
check('the rides AND the fee Bolt charged are named, with their sum', fb.present === 1
  && /2 finished rides at AED 200\.00 and 1 cancellation or no-show fee Bolt charged, AED 15\.60: AED 215\.60 in all/.test(fb.where)
  && /before a commission Bolt did not report/.test(fb.where) && noTotal(fb) && fb.errs.length === 0, fb.where.slice(0, 500));

console.log('the running week, a 7-day payout report and a Yango part (CAL-M4, CAL-M7):');
/* The shapes the calculation audit of 2026-12-17 found printed wrong: the
   running week has a net and no gross, so the caption read "riders paid AED
   0.00, Uber kept AED 0.00"; a week paid by one 7-day report read as not
   arrived; and a Yango driver's Yango money was in no part at all. */
const wk = (week_start, week_end, x) => ({ week_start, week_end, whole: true, days_in: 7, gross: null, fees: null, net: null, cash: null,
  tips: null, salik: null, paid: null, paid_days: 0, paid_basis: null, itemised: true, owed_after_cash: null, residual: null, why: '', ...x });
const mixed = { from: '2026-11-30', to: '2026-12-17', person_id: 403, bolt: null, hotel: null, cash_trips: [],
  uber: { weeks: [
    wk('2026-11-30', '2026-12-06', { gross: 2000, fees: 500, net: 1500, cash: 100, paid: 0, paid_basis: 'weekly', owed_after_cash: 1400, residual: -1400,
      why: 'Uber reported this week\u2019s pay as one 7-day figure, not day by day; the payout carries tips (0), Salik (0) and Uber\u2019s own adjustments, which the statement\u2019s net leaves out' }),
    wk('2026-12-07', '2026-12-13', { gross: 1000, fees: 250, net: 750, cash: 50, owed_after_cash: 700,
      why: 'no payout for this week has arrived \u2014 neither a daily nor a 7-day report' }),
    wk('2026-12-14', '2026-12-20', { whole: false, days_in: 4, net: 87.44, cash: 10, itemised: false, owed_after_cash: 77.44,
      why: 'only 4 of this week\u2019s 7 days are in these dates: the statement\u2019s share of it is here, its payout rows are dated outside these dates, with the rest of the week' }),
  ], gross: 3000, fees: 750, net: 2337.44, cash: 160, tips: null, salik: null, paid: 0, fee_pct: 25,
  unitemised_weeks: [{ week_start: '2026-12-14', week_end: '2026-12-20', net: 87.44 }], whole_weeks: 2, cut_weeks: 1 },
  yango: { rides: 2, fares: 100, fees_n: 1, fees: 5, earned: 105 },
  total: { earned: 2442.44, parts: [{ platform: 'uber', earned: 2337.44, basis: 'after Uber\u2019s fee (its statements)' },
    { platform: 'yango', earned: 105, basis: 'the bookings\u2019 prices, before Yango\u2019s commission (as the tile adds them)' }],
  tile_net_earnings: 2442.44, difference: 0, why_different: '', accounts_beyond_tile: 0 } };
const mx = await open({ breakdown: { status: 200, json: mixed } });
check('the last line adds Gross Revenue and commission over the weeks Uber itemised, and the week it did not is named',
  /Total\s*AED 3,000\.00\s*\u2212AED 750\.00/.test(mx.whereAll) && /Uber has filed only the driver\u2019s net so far for the week of 14 Dec \u2013 20 Dec/.test(mx.whereAll)
  && !/AED 0\.00\s*\u2212?AED 0\.00/.test(mx.whereAll), mx.whereAll.slice(0, 1200));
check('…a week paid by one 7-day report shows that report; a whole week with none says none was filed; the cut week keeps "none dated here"',
  /one 7-day report/.test(mx.where) && /none filed/.test(mx.where) && /none dated here/.test(mx.where), mx.where.slice(0, 1200));
/* Yango files no statement by driver, so it has no part here. Its fares and the
   fee it charged are its line of the income statement by platform. */
check('…Yango has no statement of its own here, and no total stands in for one', !/Yango/.test(mx.whereAll) && noTotal(mx) && mx.errs.length === 0, mx.whereAll.slice(0, 1500));
const runOnly = { ...mixed, uber: { ...mixed.uber, weeks: [mixed.uber.weeks[2]], gross: null, fees: null, fee_pct: null, net: 87.44, cash: 10, paid: null,
  whole_weeks: 0, cut_weeks: 1 }, yango: null,
total: { ...mixed.total, earned: 87.44, parts: [{ ...mixed.total.parts[0], earned: 87.44 }], tile_net_earnings: 87.44 } };
const ro = await open({ breakdown: { status: 200, json: runOnly } });
check('a window holding only the running week: its fares and commission are absent, never AED 0.00, and the reason is said',
  /4 of 7 days\s*\u2014\s*\u2014\s*AED 87\.44/.test(ro.whereAll) && /its fares and its commission come later/.test(ro.whereAll)
  && /none dated here/.test(ro.whereAll) && noTotal(ro), ro.whereAll.slice(0, 900));

/* EBD-OPEN (2026-12-18): the days no filed Uber statement covers are taken
   from the trips; the panel says so with the three figures. */
const withOpen = { ...runOnly, uber: { ...runOnly.uber, weeks: [{ ...runOnly.uber.weeks[0], open: true }],
  unfiled: { days: 3, trips: 9, fares: 710, fees: -177.5, valued: 532.5, unreported: 0 } },
total: { ...runOnly.total, earned: 619.94, parts: [{ platform: 'uber', earned: 619.94,
  basis: 'after Uber\u2019s fee: its statements, and 3 days no filed Uber statement covers from the trips, each fare less Uber\u2019s own fee on it from its payments report' }],
tile_net_earnings: 619.94 } };
const wo = await open({ breakdown: { status: 200, json: withOpen } });
check('days no filed Uber statement covers: their fares, the commission on the trips themselves and what is left, and the running week files later',
  /3 days with no statement yet: AED 710\.00 of fares, less AED 177\.50 of commission on the trips themselves, AED 532\.50\. The running week\u2019s statement is filed when the week closes\./.test(wo.where)
  && noTotal(wo) && wo.errs.length === 0, wo.where.slice(0, 1600));

console.log('Hours online, absent: the server\u2019s reason (CAL-T8):');
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const why = 'Yango reported this driver\u2019s hours by the week only \u2014 250.4 h over 3 weekly reports touching these days \u2014 and this tile counts daily figures';
  await page.route('**/api/driver/kpis*', async (r) => {
    const resp = await r.fetch();
    const body = await resp.json();
    await r.fulfill({ response: resp, json: { ...body, hours_online: null, hours_online_absent: why } });
  });
  await page.goto(`${base}/?ui=desktop#driver/drv-0`, { waitUntil: 'load' });
  await page.waitForSelector('text=Hours online', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(900);
  const body = flat(await page.locator('body').innerText());
  check('the tile prints the reason the server measured, not "no channel this driver works publishes availability"',
    body.includes('Yango reported this driver\u2019s hours by the week only') && !/no channel this driver works publishes availability/.test(body)
    && errs.length === 0, `${(body.match(/Hours online.{0,200}/) || [''])[0]} ${errs.join(' | ')}`);
  await ctx.close();
}

console.log('failures:');
const gone = await open({ breakdown: { status: 404, json: { error: 'not found' } } });
check('a server without the route (404): no panel, no page error', gone.present === 0 && gone.errs.length === 0, gone.errs.join(' | '));
check('…and the tiles are left as they were: the money statement\u2019s, Net Revenue among them', !/Uber\u2019s payouts only/.test(gone.body) && !/Bolt at its trip prices/.test(gone.body)
  && moneyDrawn(gone), gone.body.slice(0, 900));
const bad = await open({ breakdown: { status: 500, json: { error: 'boom' } } });
check('any other failure is said in the panel, in words, and the tab still draws', bad.present === 1
  && /could not be read/.test(bad.where) && moneyDrawn(bad) && bad.errs.length === 0, bad.where);

await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

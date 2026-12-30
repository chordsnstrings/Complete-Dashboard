/* EVERY FORM IS UNDER RECORD, ONE PER ACT, AND A REPORT HOLDS NONE.
   ══════════════════════════════════════════════════════════════════════════
   The audit of 2026-12-24 found the same hand-in recorded by two forms, the
   advance form among the reports, and hotel payments recorded on a page that
   is a report. Since 2026-12-25 each act has one form under Record, and each
   report links to it.

   It also holds the three Record pages nothing else opens in a browser:
   - Opening cash balances: a blank box is "not counted" and is never sent; a
     typed 0 is a count of nothing and is sent as 0;
   - Hotel payment: the total of the unpaid rides is what is saved when no
     amount is typed, and nothing is saved before a preview;
   - Import a sheet: says what the sheet needs before one is chosen, offers a
     template it can read itself, and saves an identical row a second time only
     when somebody says it is a separate amount.

   REVERSIONS TRIED (2026-12-25): a .depform put on the receivables tab, 1
   fails; `{ zero: true }` dropped in opening.js, 1 fails; the amount fallback
   `?? out.total` dropped in hotelpayment.js, 1 fails; `allow_duplicate`
   dropped from the import's save, 2 fail; `kindOf(...)?.code` dropped so the
   template's own words reach the server, 1 fails. */
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const srv = app.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
/* No service worker: once it is installed it fetches the answers itself, and the
   ones put in their place by page.route() below are never seen. Whether it was in
   time depended on how long the pages before took (2026-12-30). */
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
const page = await ctx.newPage();
const threw = []; page.on('pageerror', (e) => threw.push(e.message));
/* A fresh document every time: the pages keep who is recording in memory. */
const open = async (hash, wait) => {
  await page.goto('about:blank');
  await page.goto(`${base}/#${hash}`, { waitUntil: 'networkidle' });
  await page.waitForSelector(wait, { timeout: 20000, state: 'attached' });
  await page.waitForTimeout(300);
};
const text = (sel) => page.$eval(sel, (e) => e.innerText);
const aed = (v) => `AED ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

console.log('\nreports hold no form, Record pages hold one');
{
  const forms = () => page.evaluate(() => document.querySelectorAll('#view .depform').length);
  const links = () => page.evaluate(() => [...document.querySelectorAll('#view a[href^="#"]')].map((a) => a.getAttribute('href').split(/[?/]/)[0]));
  for (const [view, form] of [['settlement', null], ['settlement/cash', '#deposits'], ['settlement/receivables', '#hotel-payment'], ['corporate', '#hotel-payment'], ['advances', '#advance']]) {
    await open(view, '#view .panel table');
    const n = await forms(); const to = await links();
    check(`#${view} has no form on it${form ? ` and links to ${form}` : ''}`, n === 0 && (!form || to.includes(form)), JSON.stringify([n, [...new Set(to)]]));
  }
  for (const view of ['deposits', 'advance', 'hotel-payment', 'salary', 'opening', 'policy', 'import-sheet']) {
    await open(view, '#view .depform');
    /* Cash hand-in also asks who ACCEPTS what Operations took (cashtaken.js): it records nothing new. */
    const here = await page.evaluate(() => [...document.querySelectorAll('#view .depform')].filter((f) => f.querySelector('.depchips') && !f.closest('[data-panel="cash-taken-waits"]')).length);
    check(`#${view} has one form that asks who is recording`, here === 1, String(here));
  }
}

console.log('\nwhy a driver has no exposure');
{
  /* Two drivers cannot be compared and for two reasons. Advances and Advance
     limit both said "no Net Revenue in the last 90 days" / "no finished trip"
     for everybody (review of 2026-12-25). REVERSION RUN: that sentence put
     back on either page, 1 fails for each. */
  const yango = 'Yango has not sent its commission for these dates';
  await page.route('**/api/ledger/advance-book', async (route) => {
    const d = await (await route.fetch()).json();
    d.rows = d.rows.map((r, i) => (i === 0 ? { ...r, exposure_pct: null, exposure_absent_reason: yango, status: 'unknown' } : r));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(d) });
  });
  for (const view of ['advances', 'policy']) {
    await open(view, '#view .panel table');
    const said = await text('#view');
    check(`#${view} gives each driver’s own reason`, said.includes(`1 driver: ${yango}.`) && said.includes('1 driver: no completed trip in these dates.'), said.slice(-900));
  }
  await page.unroute('**/api/ledger/advance-book');
}

console.log('\nOpening cash balances');
{
  await open('opening', '.opencell');
  const sent = [];
  await page.route('**/api/ledger/entry', async (route) => { sent.push(JSON.parse(route.request().postData())); await route.continue(); });
  check('an empty box says "not counted"', await page.$eval('.opencell', (e) => e.placeholder === 'not counted' && e.value === ''));
  await page.click('[data-panel="opening"] .depchip');
  const preview = () => page.click('[data-panel="opening"] .depactions .btn');
  await preview();
  check('with nothing typed, nothing is sent and it says so', sent.length === 0 && /No counts have been entered/.test(await text('[data-panel="opening"] .depverdict')));
  await page.fill('.opencell', '0');
  await preview();
  await page.waitForSelector('[data-panel="opening"] .depsentence', { timeout: 8000 }).catch(() => null);
  const said = await text('[data-panel="opening"] .depverdict');
  check('a typed 0 is a count of nothing: one row sent, amount 0, and the preview says it was counted at AED 0.00',
    sent.length === 1 && sent[0].amount === 0 && sent[0].type_code === 'cash_opening' && !sent[0].commit && /1 driver counted at AED 0\.00/.test(said), JSON.stringify([sent, said]));
  await page.unroute('**/api/ledger/entry');
  const glance = await text('.cband');
  check('the lifetime figure is called an upper limit and says since when', /Upper limit of cash held \(all dates\)/.test(glance) && /Cash fares on record since/.test(glance), glance.slice(0, 400));
}

console.log('\nHotel payment');
{
  await open('hotel-payment', '[data-panel="hotel-payment"] .depform');
  const sent = [];
  await page.route('**/api/money/hotel-payment', async (route) => {
    const b = JSON.parse(route.request().postData()); sent.push(b);
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, total: 412.5, sentence: b.dry_run ? 'Would mark 3 bookings as paid: AED 412.50.' : 'Recorded AED 412.50 for 3 bookings.' }) });
  });
  const F = '[data-panel="hotel-payment"]';
  check('the save starts disabled', await page.$eval(`${F} .primary`, (b) => b.disabled));
  await page.click(`${F} .depactions .btn`);
  check('it asks who is recording and which rides were paid for', /Say who is recording this\. Choose the first ride date/.test(await text(`${F} .depverdict`)) && sent.length === 0, await text(`${F} .depverdict`));
  const days = await page.$$(`${F} input[type=date]`);
  await days[0].fill('2026-11-01'); await days[1].fill('2026-11-30');
  await page.evaluate((f) => { const c = [...document.querySelectorAll(`${f} .depfield`)].find((x) => /Recorded by/.test(x.textContent)); c.querySelector('.depchip').click(); }, F);
  await page.click(`${F} .depactions .btn`);
  await page.waitForSelector(`${F} .depsentence`, { timeout: 8000 });
  check('a preview is a dry run and says nothing is saved', sent.length === 1 && sent[0].dry_run === true && /Nothing is saved yet/.test(await text(`${F} .depverdict`)));
  await page.click(`${F} .primary`);
  await page.waitForTimeout(500);
  check('with no amount typed, the total the preview showed is what is saved', sent.at(-1).dry_run === false && sent.at(-1).amount === 412.5, JSON.stringify(sent.at(-1)));
  await page.unroute('**/api/money/hotel-payment');
  const r = await (await fetch(`${base}/api/settlement/receivables`)).json();
  check('the page leads with what is owed today, the same figure as Hotels owed', (await text('.cband')).includes(aed(r.total)));
}

console.log('\nImport a sheet');
{
  await open('import-sheet', '[data-panel="import-guide"] table');
  const guide = await text('[data-panel="import-guide"]');
  check('what the sheet needs is said before one is chosen, in the words the pages use',
    ['Name', 'Kind', 'Amount', 'Date', 'Opening balance owed', 'Opening cash held', 'Salik owed', 'Salary'].every((w) => guide.includes(w)) && !/opening_balance|cash_opening/.test(guide), guide.slice(0, 300));
  check('the imports made so far are listed, with who made each', /Ahsan/.test(await text('[data-panel="import-history"]')));
  /* The template is read by the page itself: a template whose own words the
     server refuses is worse than none. */
  const csv = decodeURIComponent((await page.$eval('.import-template', (a) => a.href)).split(',').slice(1).join(','));
  check('the template has the four columns it asks for and made-up drivers', /^Name,Kind,Amount,Date,Note/.test(csv) && /Test Driver One/.test(csv), csv.slice(0, 80));
  const asked = page.waitForRequest((r) => r.url().endsWith('/api/ledger/import/preview'));
  await page.setInputFiles('[data-panel="import"] input[type=file]', { name: 'sheet.csv', mimeType: 'text/csv',
    buffer: Buffer.from(csv.replace('Test Driver One', 'Tariq Afzal Said Afzal').replace('Test Driver Two', 'Rashid Malik Iqbal')) });
  const rows = JSON.parse((await asked).postData()).rows;
  check('the template’s own words become the kinds the server takes', JSON.stringify(rows.map((r) => r.type_code)) === JSON.stringify(['opening_balance', 'cash_opening']), JSON.stringify(rows));
  await page.waitForSelector('[data-panel="import-review"] .pickcell select', { timeout: 8000 });
  await page.click('[data-panel="import"] .depchip');
  const button = await text('[data-panel="import"] .primary');
  check('the button says how many rows of how many, and the amount', /save 2 of 2 rows: AED 1,500\.00/i.test(button), button);
  const sent = [];
  await page.route('**/api/ledger/import/commit', async (route) => {
    const b = JSON.parse(route.request().postData()); sent.push(b);
    if (b.allow_duplicate) { await route.continue(); return; }
    await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ ok: false, duplicate: true, refused: ['Row 1 is already recorded.'] }) });
  });
  await page.click('[data-panel="import"] .primary');
  await page.waitForSelector('.import-no .depcheck', { timeout: 8000 });
  check('a sheet already recorded is refused, and says nothing was saved', /already recorded\. Nothing was saved/.test(await text('.import-no')));
  await page.click('.import-no .depcheck input');
  await page.click('[data-panel="import"] .primary');
  await page.waitForFunction(() => /2 rows saved/.test(document.querySelector('[data-panel="import-review"]').innerText), null, { timeout: 8000 }).catch(() => {});
  const after = await page.evaluate(() => ({ t: document.querySelector('[data-panel="import-review"]').innerText, to: [...document.querySelectorAll('[data-panel="import-review"] a')].map((a) => a.getAttribute('href').split('?')[0]) }));
  check('it is saved again only when somebody says the amounts are separate', sent.length === 2 && !sent[0].allow_duplicate && sent[1].allow_duplicate === true && /2 rows saved/.test(after.t), JSON.stringify([sent.length, after]));
  check('and then says where the rows are', after.to.includes('#advances') && after.to.includes('#opening'), JSON.stringify(after.to));
}
check('nothing threw on any of these pages', threw.length === 0, threw.join(' | '));

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

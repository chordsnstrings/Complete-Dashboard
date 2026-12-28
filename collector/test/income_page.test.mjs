/* FINANCE › INCOME STATEMENT — the page, in a browser, against the mock
   (REV1, docs/REVAMP-PLAN.md; api/public/income.js).
   The arithmetic is test/where_money.test.mjs ("the income statement"); this
   file asserts what a reader SEES:
   1. Finance opens on it, and it reads as a statement: Gross Revenue → less
      Platform Commission → plus Tips, Tolls (Salik), Refunds & Adjustments →
      Net Revenue, a column per platform and a total;
   2. Net Revenue is the hero, at the figure the API returned, and it is Where
      the money is's figure for the same dates;
   3. below it, Cost of Revenue line by line — charging "at most" with its
      note, driver pay and Salik paid absent with their reasons — and Gross
      Profit absent with the true reason, never Net Revenue passed off as it;
   4. no retired money label anywhere on the page;
   5. the classic skin, and a phone-width page that does not overflow. */
import { chromium } from 'playwright';
import { app } from '../mockapi.mjs';
import { RETIRED } from '../api/public/terms.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const srv = app.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const W = 'from=2026-12-01&to=2026-12-23';
const aed = (v) => Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

console.log('\nthe page under Arkiv');
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/?ui=desktop#income?${W}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="income-statement"] table', { timeout: 20000 });
  const d = await page.evaluate(async (w) => (await fetch(`/api/finance/income-statement?${w}`)).json(), W);
  const where = await page.evaluate(async (w) => (await fetch(`/api/money/where?${w}`)).json(), W);
  const txt = await page.evaluate(() => document.querySelector('#view').innerText);
  check('Finance opens on the Income Statement', await page.evaluate(() =>
    [...document.querySelectorAll('a')].some((a) => /#income/.test(a.getAttribute('href') || '') && /finance/i.test(a.textContent))), '');
  check('Net Revenue is the hero, at the API’s figure', txt.includes(aed(d.net_revenue)) && /Net Revenue/.test(txt), String(d.net_revenue));
  check('…and it is Where the money is’s figure for the same dates', Math.abs(d.net_revenue - where.top.earned) < 0.005, `${d.net_revenue} vs ${where.top.earned}`);
  /* The table, not the panel: its title names both ends of the statement. */
  const stmt = await page.$eval('[data-panel="income-statement"] table', (e) => e.innerText);
  check('the statement runs Gross Revenue → Platform Commission → Tips → Tolls (Salik) → Net Revenue, in that order',
    ['Gross Revenue', 'Less Platform Commission', 'Plus Tips', 'Plus Tolls (Salik)', 'Net Revenue'].map((l) => stmt.indexOf(l)).every((i, k, a) => i >= 0 && (k === 0 || i > a[k - 1])),
    stmt.slice(0, 400));
  const heads = await page.$$eval('[data-panel="income-statement"] th', (ths) => ths.map((t) => t.textContent.trim().toLowerCase()));
  check('a column per platform and a total', d.by_platform.every((b) => heads.includes(b.platform)) && heads.includes('total, aed'), JSON.stringify(heads));
  const cost = await page.$eval('[data-panel="income-cost"]', (e) => e.innerText);
  check('charging is a cost, "at most", with what it holds', /Less Charging cost/.test(cost) && /at most/i.test(cost) && /not split by who paid/.test(cost), cost.slice(0, 400));
  /* RD1 (2026-12-25): charging includes VAT, the VAT named as paid to the
     government — and the figure is the one the Charging page prints, which
     has always been VAT included. */
  check('charging is the VAT-inclusive cost, with the VAT part named as paid to the government',
    /19,341\.58/.test(cost) && /including VAT/.test(cost) && /AED 921\.03 VAT, paid to the government/.test(cost), cost.slice(0, 500));
  check('driver pay and Salik paid are absent with their reasons', /no salary has ever been recorded/.test(cost) && /not recorded in FleetMirror/.test(cost));
  check('Gross Profit is absent with the true reason — never Net Revenue passed off as it',
    /Gross Profit/.test(cost) && /driver pay and the Salik the fleet pays are not measured/.test(cost), cost.slice(-400));
  check('the measured subtotal is named for what it is: Net Revenue after charging cost', /Net Revenue and recovered trips, after charging cost/.test(cost));
  /* REVERSION: put "Earned" back on the hero and this fails. */
  const retired = RETIRED.filter((l) => new RegExp(`\\b${l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(txt));
  check('no retired money label on the page', retired.length === 0, JSON.stringify(retired));
  check('links on to Where the money is for where the Net Revenue sits', /Where the money is →/.test(txt));
  check('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

console.log('\nthe classic skin, and a phone');
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/?skin=classic#income?${W}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="income-statement"] table', { timeout: 20000 });
  const bare = await page.$$eval('.kpi .n', (ns) => ns.filter((n) => n.textContent.trim() === '—').length);
  const subs = await page.$$eval('.kpi', (ks) => ks.filter((k) => k.querySelector('.n')?.textContent.trim() === '—').map((k) => k.innerText));
  check('classic: an absent figure carries its reason under it', subs.every((t) => t.split('\n').length > 2), JSON.stringify(subs).slice(0, 300));
  check('classic renders the statement', bare >= 0 && !!(await page.$('[data-panel="income-cost"] table')));
  await ctx.close();
  const ph = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pp = await ph.newPage();
  await pp.goto(`${base}/?ui=desktop#income?${W}`, { waitUntil: 'networkidle' });
  await pp.waitForSelector('[data-panel="income-statement"]', { timeout: 20000 });
  const over = await pp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('390 px: the page does not scroll sideways (the tables scroll in their box)', over <= 1, String(over));
  /* REVERSION (2026-12-25): the three-column table put back in income.js fails
     this at 96 px: a reason of 30 words ran down a column two words wide. */
  const thin = await pp.$$eval('[data-panel="income-cost"] tr td:last-child', (t) => Math.min(...t.filter((x) => x.innerText.trim().length > 40).map((x) => x.getBoundingClientRect().width)));
  check('390 px: the reason under a cost has the width of the page, not of a column', thin > 250, String(thin));
  await ph.close();
}

/* WITH AN INVESTOR DRIVER (docs/MASTER-PLAN.md stage 2). The total of every
   driver stays beside the company's, the fee is a line of its own, and the
   subtotal that holds the fee is named for it: it used to say "Net Revenue
   after charging cost" over a sum with the fee in it.
   PROVED BY REVERTING, 2026-12-25: with the subtotal always named
   T.AFTER_CHARGING the last check fails. */
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  let real = null;
  await page.route('**/api/finance/income-statement*', async (r) => {
    const res = await r.fetch(); const d = await res.json();
    if (r.request().url().includes(W.split('&')[0])) real = d.net_revenue;
    const net = d.net_revenue - 9000;
    return r.fulfill({ response: res, json: { ...d, net_revenue: net, after_charging: d.after_charging && { ...d.after_charging, value: d.after_charging.value - 6000 },
      investors: { people: 1, net_revenue_all_drivers: d.net_revenue, net_revenue: 9000, by_platform: [{ platform: 'uber', net_revenue: 9000 }], fees: { value: 3000, note: 'one driver, 30 days' } } } });
  });
  await page.goto(`${base}/?ui=desktop#income?${W}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="income-cost"] table', { timeout: 20000 });
  const rows = (k) => page.$$eval(`[data-panel="${k}"] tbody tr`, (r) => r.map((x) => [...x.cells].map((c) => c.innerText.trim())));
  const s1 = Object.fromEntries((await rows('income-statement')).map((r) => [r[0], r.at(-1)]));
  check('an investor: the total of every driver, what investors keep, the company\u2019s Net Revenue and the fee are four lines',
    s1['Net Revenue, all drivers'] === `AED ${aed(real)}` && s1['Less Investor drivers\u2019 revenue'] === '\u2212AED 9,000.00' && s1['Net Revenue'] === `AED ${aed(real - 9000)}` && s1['Plus Investor fees'] === 'AED 3,000.00', JSON.stringify(s1));
  const s2 = (await rows('income-cost')).map((r) => r[0]);
  check('\u2026and the subtotal that holds the fee says so', s2.includes('Net Revenue, investor fees and recovered trips, after charging cost') && !s2.includes('Net Revenue after charging cost'), JSON.stringify(s2));
  await ctx.close();
}

/* A MONTH THAT IS CLOSED ON AN ESTIMATE (RUN: a day Uber
   has not filed). Every Gross Profit and Operating Profit on the page says so:
   on the practice copy the tile and the lower table did, and the panel between
   them printed the figure as if it were final.
   PROVED BY REVERTING, 2026-12-28: with the panel's own `at least` put back in
   place of `sure`, this check fails. */
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const page = await ctx.newPage(); const WHY = 'an estimate: 1 day is not on Uber\u2019s statement';
  await page.route('**/api/finance/income-statement*', async (r) => { const res = await r.fetch(); const d = await res.json(); const e = { value: 100000, estimate: true, estimate_reason: WHY, at_least: false };
    return r.fulfill({ response: res, json: { ...d, gross_profit: e, operating_profit: { ...e, value: 50000 } } }); });
  await page.goto(`${base}/?ui=desktop#income?${W}`, { waitUntil: 'networkidle' }); await page.waitForSelector('[data-panel="income-cost"] table', { timeout: 20000 });
  const said = await page.$$eval('#view *', (l) => l.filter((x) => !x.children.length || x.tagName === 'TD').map((x) => x.innerText?.trim()).filter((t) => /AED (100,000|50,000)\.00/.test(t || '')));
  check('a profit on an estimate is marked in every place it stands', said.length >= 3 && said.every((t) => /^estimate /.test(t)), JSON.stringify(said));
  check('\u2026and the panel of the costs gives the reason', (await page.$eval('[data-panel="income-cost"]', (e) => e.innerText)).includes('It is an estimate: 1 day'));
  await ctx.close();
}

/* THE SAME MONTH ON PROFIT PER CAR AND PROFIT PER DRIVER. Seen on the practice
   copy, 2026-12-28: the car page's sentence was there and folded away behind
   "1 note", the drivers' last row printed the figure as final, and both left out
   the "at least" the Income Statement puts before it.
   PROVED BY REVERTING, 2026-12-28, one at a time: without data-fx keep the first
   check fails; without bound() in the car page's statement the second; without
   bound() in the drivers' last row the third. */
{
  /* The whole sentence the server sends: the layout keeps a short one anyway. */
  const WHY = 'an estimate: 1 day is not on Uber\u2019s statement, so it is counted from the trips less Uber\u2019s own fee, without tips, refunds and tax'; const e = { value: 100000, estimate: true, estimate_reason: WHY, at_least: true };
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' }); const page = await ctx.newPage();
  await page.route('**/api/cars/profit*', async (r) => { const res = await r.fetch(); const d = await res.json(); return r.fulfill({ response: res, json: { ...d, income: { ...d.income, gross_profit: e } } }); });
  await page.route('**/api/pay/profit*', async (r) => { const res = await r.fetch(); const d = await res.json(); return r.fulfill({ response: res, json: { ...d, gross_profit: e } }); });
  await page.goto(`${base}/?ui=desktop#profit-car?${W}`, { waitUntil: 'networkidle' }); await page.waitForSelector('[data-panel="pc-join"] table, [data-panel="pc-join"] .stmt, [data-panel="pc-join"]', { timeout: 20000 }); await page.waitForTimeout(900);
  const car = (await page.locator('#view').innerText()).replace(/\s+/g, ' ');
  check('profit per car: the reader sees that Net Revenue holds an estimated day', car.includes(`The cars\u2019 Net Revenue is ${WHY}`), car.slice(0, 400));
  check('\u2026and its Gross Profit says what the Income Statement says', /estimate at least AED 100,000\.00/.test(car), car.match(/Gross Profit.{0,60}/g)?.slice(-2));
  await page.goto(`${base}/?ui=desktop#profit-driver`, { waitUntil: 'networkidle' }); await page.waitForFunction(() => /The Income Statement/.test(document.querySelector('#view table')?.innerText || ''), null, { timeout: 60000 }).catch(() => {}); await page.waitForTimeout(500);
  const drv = (await page.locator('#view').innerText()).match(/[^\n\t]*AED 100,000\.00/g) || [];
  check('profit per driver: the tile and the last row both say it', drv.length >= 2 && drv.every((x) => x.startsWith('estimate at least AED')), JSON.stringify(drv));
  await ctx.close();
}

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

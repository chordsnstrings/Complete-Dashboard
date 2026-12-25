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
  check('the measured subtotal is named for what it is: Net Revenue after charging cost', /Net Revenue after charging cost/.test(cost));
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

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

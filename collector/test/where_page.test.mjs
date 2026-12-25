/* FINANCE › WHERE THE MONEY IS — the page, in a browser, against the mock.
   ─────────────────────────────────────────────────────────────────────
   docs/WHERE-THE-MONEY-PLAN.md; api/public/where.js. The arithmetic is
   test/where_money.test.mjs; this file asserts what operations SEE:
   1. the six places as tiles and as a statement that adds up to Net Revenue,
      drawn from the very answer the page read;
   2. a place not measured prints its reason, never a bare dash, and no figure
      claims a bank check (the app reads no bank statement);
   3. the cash list, oldest first, ten rows, a total for everybody, and
      "Received" as a link to Cash hand-in carrying the driver and the amount;
   4. every cause of the Unreconciled Difference in a table that adds up;
   5. NO FORM on the page: hand-ins and hotel payments are recorded under
      Record (MASTER-PLAN Stage 3);
   6. both themes, and a phone-width page that does not overflow sideways.

   REWRITTEN 2026-12-25 with the page. TAKEN OUT, AND WATCHED FAIL:
     · the 'Rounding' row in where.js: check "the causes add up to the total
       to the fils" fails on the fixture that leaves 0.01;
     · `people.slice(0, SHOWN)` → `people`: "ten rows" fails;
     · nameCase() taken off the driver cell: "a name filed in capitals" fails;
     · the Bank statement line in finlines.js cashLines: "says it reads no
       bank statement" fails. */
import { chromium } from 'playwright';
import { app } from '../mockapi.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const srv = app.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const W = 'from=2026-12-01&to=2026-12-23';

const aed = (n) => `${Number(n) < 0 ? '−' : ''}AED ${Math.abs(Number(n)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (t) => Number(String(t).replace('−', '-').replace(/[^\d.-]/g, ''));
console.log('\nthe page');
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/?ui=desktop#where?${W}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="where-collect"] table', { timeout: 20000 });
  const d = await page.evaluate(async (w) => (await fetch(`/api/money/where?${w}`)).json(), W);
  const P = Object.fromEntries(d.places.map((p) => [p.key, p]));
  const txt = await page.evaluate(() => document.querySelector('#view').innerText);
  const tiles = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view .kpis.glance > .kpi')]
    .map((k) => [k.querySelector('.l').textContent.trim(), k.innerText.replace(/\s+/g, ' ')])));
  check('the six places are tiles, by the names every page uses', ['Settlements for these trips', 'Cash on Hand (office)', 'Cash held by Drivers',
    'Accounts Receivable: Platforms', 'Accounts Receivable: Hotels & Corporate', 'Unreconciled Difference'].every((l) => tiles[l]), JSON.stringify(Object.keys(tiles)));
  check('Net Revenue is the hero, at the figure the API returned', (tiles['Net Revenue'] || '').includes(aed(d.top.earned)), tiles['Net Revenue']);
  check('the office’s cash is AT LEAST while no hand-in is recorded, and the drivers’ AT MOST',
    /at least AED/.test(tiles['Cash on Hand (office)']) && /at most AED/.test(tiles['Cash held by Drivers']));
  const stmt = await page.evaluate(() => [...document.querySelectorAll('[data-panel="where-places"] table.stmt tr')].map((r) => ({ cls: r.className, c: [...r.children].map((x) => x.textContent.trim()) })));
  const line = (l) => stmt.find((r) => r.c[0] === l)?.c || [];
  check('the cash position holds each place at its figure', d.places.every((p) => line(p.label)[1]?.endsWith(aed(p.value))), JSON.stringify(stmt.map((r) => r.c.slice(0, 2))));
  check('…and they add up to its last line, Net Revenue', Math.abs(d.places.reduce((a, p) => a + (+p.value || 0), 0) - num(line('Net Revenue')[1])) < 0.05
    && line('Net Revenue')[1] === aed(d.top.earned), line('Net Revenue').join('|'));
  check('it says it reads no bank statement, and claims none', /not read by FleetMirror/.test(line('Bank statement')[2] || '')
    && !/in the bank|reached the bank|paid into the bank/i.test(txt), line('Bank statement').join('|'));
  check('the first line answers the question: settled, cash, still owed', /is settled, about AED [\d,.]+ is cash, and AED [\d,.]+ is still owed/.test(txt), txt.slice(0, 200));

  const owed = await page.$$eval('[data-panel="where-owed"] tbody tr', (trs) => trs.map((t) => t.lastElementChild.textContent));
  const owedFoot = await page.$eval('[data-panel="where-owed"] tfoot tr:last-child', (t) => t.lastElementChild.textContent);
  check('what is owed, by date and by who, adds up to both receivable tiles', Math.abs(owed.reduce((a, t) => a + num(t), 0) - num(owedFoot)) < 0.01
    && Math.abs(num(owedFoot) - (P.owed_platforms.value + P.owed_hotels.value)) < 0.02, `${owedFoot} ${owed}`);

  const causes = await page.evaluate(() => { const t = document.querySelector('[data-panel="where-unexplained"] table');
    return { rows: [...t.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent.trim())), foot: [...t.querySelectorAll('tfoot tr:last-child > *')].map((c) => c.textContent.trim()) }; });
  check('every cause of the difference is a row, with what to do', causes.rows.length >= P.unexplained.reasons.length && causes.rows.every((r) => r[2] && r[2].length), JSON.stringify(causes));
  check('…and the causes add up to the total to the fils', Math.abs(causes.rows.reduce((a, r) => a + num(r[1]), 0) - num(causes.foot[1])) < 0.001
    && num(causes.foot[1]) === P.unexplained.value, JSON.stringify([causes.foot, P.unexplained.value]));

  const heads = await page.$$eval('[data-panel="where-top"] th', (ths) => ths.map((t) => t.textContent.trim().toLowerCase()));
  check('tips, tolls and refunds are three columns, not one (the operator, 2026-12-24)',
    ['tips', 'tolls (salik)', 'refunds & adjustments'].every((h) => heads.includes(h)) && !heads.includes('tips and refunds'), JSON.stringify(heads));
  const topFoot = await page.$$eval('[data-panel="where-top"] tfoot tr:last-child > *', (c) => c.map((x) => x.textContent.trim()));
  check('…with a total row at Gross and Net Revenue', topFoot.includes(aed(d.top.riders_paid)) && topFoot.includes(aed(d.top.earned)), JSON.stringify(topFoot));
  check('the page goes on to Gross Profit, with its reason while it is not measured', /Gross Profit/.test(await page.$eval('[data-panel="where-profit"]', (e) => e.innerText)));
  check('the daily check lists every flag the API raised, under Needs attention (Phase 3)',
    /Needs attention/.test(txt) && (d.flags || []).every((f) => txt.includes(f.text)), JSON.stringify(d.flags));
  const settled = await page.$eval('[data-panel="where-settled"]', (e) => e.innerText);
  check('settlements for these trips stand beside settlements received in these dates, with the difference explained',
    /Settlements for these trips/.test(settled) && /Settlements received in these dates/.test(settled) && /The difference is timing/.test(settled), settled.slice(0, 300));

  const rows = await page.$$eval('[data-panel="where-collect"] tbody tr', (trs) => trs.map((t) => t.innerText));
  check('the cash list is one row per driver, up to ten', rows.length === Math.min(10, d.collect.people.length), `${rows.length} vs ${d.collect.people.length}`);
  const cashFoot = await page.$eval('[data-panel="where-collect"] tfoot tr:last-child', (t) => t.innerText);
  check('…with a total for everybody', cashFoot.includes(aed(d.collect.people.reduce((a, r) => a + r.with_driver, 0))) && new RegExp(`All ${d.collect.people.length} drivers`).test(cashFoot), cashFoot);
  const first = d.collect.people[0];
  check('Received is a link to Cash hand-in for that driver and the amount they hold',
    (await page.$eval('[data-panel="where-collect"] .where-recv', (a) => a.getAttribute('href'))).startsWith(`#deposits/${first.person_id}/${Number(first.with_driver).toFixed(2)}`));
  check('NO FORM is on the page: every form is under Record', await page.evaluate(() => !document.querySelector('#view form, #view input:not([type=search]), #view textarea, #view .depform')));
  check('…and a hotel payment is one click away', !!(await page.$('[data-panel="where-owed"] a[href^="#hotel-payment"]')));
  check('no dash on a tile without its reason', await page.evaluate(() => [...document.querySelectorAll('#view .kpis.glance .n')].every((n) => n.textContent.trim() !== '—')));
  check('nothing on the page threw', errors.length === 0, errors.join(' | '));

  /* Dates with no fare read "Of AED 0.00 Net Revenue, — is settled", and dates
     before the card payments are read said "— is settled" beside real money.
     REVERSION (2026-12-25): the old one-line claim put back in where.js fails
     both of these. */
  const first1 = async (change) => {
    await page.route('**/api/money/where?*', async (r) => { const j = JSON.parse(JSON.stringify(d)); change(j); await r.fulfill({ json: j }); });
    await page.goto('about:blank'); await page.goto(`${base}/?ui=desktop#where?from=2024-01-01&to=2024-01-31`, { waitUntil: 'networkidle' }); await page.waitForSelector('#view .kpis.glance .kpi');
    await page.unroute('**/api/money/where?*');
    return page.evaluate(() => document.querySelector('#view').innerText.slice(0, 260));
  };
  const nobank = await first1((j) => { const b = j.places.find((p) => p.key === 'bank'); b.value = null; b.absent_reason = 'made up for this test'; });
  check('a settled part nobody measured is said in words, not as a dash', /what is settled is not measured, /.test(nobank) && !/— is settled/.test(nobank), nobank);
  const empty = await first1((j) => { j.top.earned = 0; j.top.riders_paid = 0; for (const p of j.places) p.value = 0; });
  check('dates with no fare say so', /No fare is recorded for these dates/.test(empty) && !/AED 0\.00 Net Revenue/.test(empty), empty);
  await page.goto('about:blank'); await page.goto(`${base}/?ui=desktop#where?${W}`, { waitUntil: 'networkidle' }); await page.waitForSelector('[data-panel="where-owed"] a[href^="#hotel-payment"]');
  await page.click('[data-panel="where-owed"] a[href^="#hotel-payment"]');
  await page.waitForFunction(() => /^#hotel-payment/.test(location.hash) && document.querySelector('#view form, #view input'), null, { timeout: 15000 });
  await page.waitForFunction(() => /Payments recorded/.test(document.querySelector('#view .kpis')?.innerText || ''), null, { timeout: 15000 });
  const hp = await page.evaluate(() => document.querySelector('#view').innerText.replace(/\s+/g, ' '));
  /* The practice answer carries no split. REVERSION (2026-12-25): `|| 0` alone
     put back in hotelpayment.js reads "AED 0.00 nothing owed" and fails. */
  const split = await page.evaluate(async () => { const j = await (await fetch('/api/settlement/receivables')).json(); return Array.isArray(j.groups); });
  check('it never says nothing is owed beside an amount that is', split || !/nothing owed/.test(hp), hp.slice(0, 300));
  check('the hotel payment form opens there', /hotel/i.test(hp) && errors.length === 0, `${hp.slice(0, 200)} ${errors.join(' | ')}`);
  await ctx.close();
}

console.log('\nmany drivers, a fils left over, and a place not measured');
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'dark' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/api/money/where*', async (route) => {
    const r = await route.fetch(); const d = await r.json();
    d.collect.people = Array.from({ length: 34 }, (_, i) => ({ ...d.collect.people[0], person_id: String(9101 + i), name: ['TEST DRIVER ONE', 'test o’driver two', 'Test McDriver Three'][i] || `Test Driver ${i + 1}` }));
    const ux = d.places.find((p) => p.key === 'unexplained'); ux.value = Math.round((ux.value + 0.01) * 100) / 100;
    const hot = d.places.find((p) => p.key === 'owed_hotels'); hot.value = null; hot.parts = []; hot.absent_reason = 'the hotel feed was not read for these dates';
    await route.fulfill({ response: r, json: d });
  });
  await page.goto(`${base}/?ui=desktop#where?${W}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="where-collect"] table', { timeout: 20000 });
  const rows = await page.$$eval('[data-panel="where-collect"] tbody tr', (t) => t.length);
  const words = await page.$eval('[data-panel="where-collect"]', (e) => e.innerText);
  check('ten rows of thirty-four, all of them in the total, and a link to the rest', rows === 10 && /All 34 drivers/.test(words)
    && !!(await page.$('[data-panel="where-collect"] a[href^="#settlement/cash"]')), `${rows} ${words.slice(-200)}`);
  check('a name filed in capitals or small letters is shown in title case; a mixed one is left as filed',
    ['Test Driver One', 'Test O’Driver Two', 'Test McDriver Three'].every((n) => words.includes(n)), words.slice(0, 300));
  const t = await page.evaluate(() => { const x = document.querySelector('[data-panel="where-unexplained"] table');
    return { r: [...x.querySelectorAll('tbody tr')].map((r) => r.children[1].textContent), f: x.querySelector('tfoot tr:last-child').children[1].textContent, all: x.innerText }; });
  check('a fils the causes leave is a Rounding line, so they still add up', /Rounding/.test(t.all) && Math.abs(t.r.reduce((a, v) => a + num(v), 0) - num(t.f)) < 0.001, JSON.stringify(t));
  const tile = await page.evaluate(() => [...document.querySelectorAll('#view .kpi')].find((k) => /Hotels & Corporate/.test(k.textContent))?.innerText || '');
  check('a place not measured says why, and is never AED 0.00', /hotel feed was not read/.test(await page.$eval('#view', (e) => e.innerText)) && !/0\.00/.test(tile), tile);
  check('nothing threw', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

console.log('\nat phone width');
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/?ui=desktop#where?${W}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="where-collect"] table', { timeout: 20000 });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('the page does not scroll sideways (wide tables scroll in their own box)', over <= 1, `${over}px`);
  await ctx.close();
}

await browser.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

/* ADVANCES, THE FORM FOR THEM, AND THE MONTHLY PAYROLL (rebuilt 2026-12-25).
   ══════════════════════════════════════════════════════════════════════════
   Finance › Advances is a report: what each driver owes, his cash, his Net
   Revenue over 90 days and how the two compare, with a total. It led with
   AED 4,073,079.44 of cash fares, carried a form, and had no repayments, no
   net owed and no total. Record › Advance or deduction is the form. Record ›
   Monthly payroll lists who is paid or driving, with last month's salary, a
   live total and one box a driver.

   What must stay true on all three:
   - the exposure is the server's figure, never worked out in the browser: two
     sums of one ratio is how two pages come to name different people;
   - a salary is recorded, never calculated: the share of Net Revenue beside it
     is read from /api/ledger/payroll;
   - a figure that cannot be measured is a dash with its reason;
   - the receipt column has three states: held, removed after its year, and a
     kind that never has one.

   REVERSIONS TRIED (2026-12-25): the foot of the advances table taken out, 1
   fails; the form put back on the Advances page, 1 fails; `total()` in
   salary.js left out of oninput, 1 fails; the duplicate box in entry_form.js
   taken out, 2 fail; the category filter's row hiding taken out, 1 fails. */
import { chromium, devices } from 'playwright';
import { readFileSync } from 'node:fs';
import { app } from '../mockapi.mjs';
import { openNotes } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const srv = app.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });

/* ══ 1. THE SERVER'S FIGURES, READ AND NOT WORKED OUT ════════════════════ */
console.log('\nno pay and no exposure is worked out in the browser');
{
  const code = (f) => readFileSync(new URL(`../api/public/${f}`, import.meta.url), 'utf8');
  const bare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');
  /* The share is `salary_pct`, the server's. What must not appear is a rate, a
     multiplication by a fraction, or a division by a driver's Net Revenue. */
  check('the payroll page holds no rate, no multiplier and no division by Net Revenue',
    !/\brate\b|\bpercent|\*\s*0\.\d|\/\s*[\w.]*net_revenue/.test(bare(code('salary.js'))));
  check('and it says in the file that it records rather than derives', /RECORDED, NEVER CALCULATED/.test(code('salary.js')));
  const adv = code('advances.js');
  check('the advances page reads the exposure and never assigns one', !/exposure_pct\s*=[^=]/.test(adv) && /exposure_pct/.test(adv));
  check('nor does it divide by what a driver earned', !/\/\s*[\w.]*(earned|net_revenue)/.test(bare(adv)));
}

/* ══ 2. THE ADVANCES REPORT ══════════════════════════════════════════════ */
const book = await (await fetch(`${base}/api/ledger/advance-book`)).json();
const aed = (v) => `AED ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
console.log('\nthe advances report');
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(`${base}/#advances`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="advance-register"] table', { timeout: 15000 });
  await page.waitForTimeout(400);
  await openNotes(page);
  const body = await page.evaluate(() => document.querySelector('#view').innerText);
  check('the first line says what drivers owe, in dirhams', body.includes(`Drivers owe the fleet ${aed(book.summary.net_owed)}`), body.slice(0, 200));
  check('the limit is stated with the date it started and who set it', /30%/.test(body) && /since 1 Jun 2026, recorded by Management/.test(body), body.slice(0, 600));
  check('the exposure formula is on the page', /Exposure = \(Net owed \+ cash fares held\) ÷ Net Revenue/.test(body));
  const t = await page.evaluate(() => {
    const p = document.querySelector('[data-panel="advances"]');
    const at = (cells) => [...cells].map((c) => c.textContent.trim());
    return { heads: at(p.querySelectorAll('thead th')).map((h) => h.replace(/[↑↓]/g, '').trim()), rows: [...p.querySelectorAll('tbody tr')].map((r) => at(r.children)),
      foot: at(p.querySelectorAll('tfoot tr > *')), forms: document.querySelectorAll('#view .depform').length,
      to: [...p.querySelectorAll('a')].map((x) => x.getAttribute('href')).filter((h) => /#advance\b/.test(h)) };
  });
  check('repayments and net owed have columns of their own', ['Advances', 'Deductions', 'Repayments', 'Net owed', 'Cash held by driver', 'Exposure', 'Status'].every((h) => t.heads.includes(h)), t.heads.join('|'));
  check('every driver on the book is a row', t.rows.length === book.rows.length, `${t.rows.length} of ${book.rows.length}`);
  const net = t.heads.indexOf('Net owed');
  check('the total row is there and is the server’s net owed', t.foot[net] === aed(book.summary.net_owed), JSON.stringify(t.foot));
  check('who owes most is first', t.rows[0][net] === aed(Math.max(...book.rows.map((r) => r.net_owed ?? 0))), JSON.stringify(t.rows[0]));
  const none = book.rows.find((r) => r.exposure_pct == null);
  const row = t.rows.find((r) => r[0].startsWith(none.name));
  check('a driver with no Net Revenue has a dash for exposure and the reason as his status',
    row[t.heads.indexOf('Exposure')] === '—' && /^Not known: /.test(row[t.heads.indexOf('Status')]), JSON.stringify(row));
  check('the report has no form on it, only a link to the form', t.forms === 0 && t.to.length >= 1, JSON.stringify([t.forms, t.to]));

  /* Three proof states in one column. */
  const proofs = await page.$$eval('[data-panel="advance-register"] tbody tr', (rows) => rows.map((r) => {
    const c = r.querySelector('td[data-label="Receipt"]') || [...r.querySelectorAll('td')][4];
    return { link: !!c?.querySelector('a'), title: c?.querySelector('.dash')?.getAttribute('title') || null };
  }));
  check('a held receipt is a link to the photograph', proofs.some((p) => p.link), JSON.stringify(proofs));
  check('an expired one says it was held and has since gone', proofs.some((p) => /passed its twelve-month retention/.test(p.title || '')), JSON.stringify(proofs));
  check('and a kind that never has one says THAT instead', proofs.some((p) => /records a decision or a period figure/.test(p.title || '')), JSON.stringify(proofs));

  /* Every name opens the person, by the person and not by one account. */
  const links = await page.$$eval('[data-panel="advances"] tbody tr td:first-child a.ent', (as) => as.map((a) => a.getAttribute('href')));
  check('every driver links to his own Money tab, by person', links.length === book.rows.length && links.every((h) => /^#driver\/p\d+\/money/.test(h)), JSON.stringify(links));
  const doc = await page.evaluate(() => document.documentElement.scrollWidth);
  check('the page does not slide sideways', doc <= 1280, String(doc));
  await ctx.close();
}

/* ══ 3. THE FORM FOR THEM, UNDER RECORD ══════════════════════════════════ */
console.log('\nRecord › Advance or deduction');
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(`${base}/#advance`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.depform .depkinds', { timeout: 15000 });
  const groups = await page.$$eval('.depkinds .depgrp', (gs) => gs.map((g) => g.textContent.trim()));
  check('the kinds that add to a debt and those that reduce it are two groups', /^Adds to/.test(groups[0]) && /^Reduces/.test(groups[1]), JSON.stringify(groups));
  /* THE SERVER SAYS IT LOOKS LIKE ONE ALREADY RECORDED: the form shows which
     one, and saves only when the box is ticked. The first answer is played
     here, so what is under test is what the form does with it. */
  const sent = [];
  await page.route('**/api/ledger/entry', async (route) => {
    const b = JSON.parse(route.request().postData()); sent.push(b);
    const dup = { ok: false, refused: ['The same amount is already recorded for this driver on this day.'], duplicate: { id: 7, entered_by: 'Test Recorder', at: '2026-12-24T08:00:00Z', amount: 250, on: '2026-12-24' } };
    await route.fulfill({ status: b.allow_duplicate ? 200 : 409, contentType: 'application/json', body: JSON.stringify(b.allow_duplicate ? { ok: true, sentence: 'Recorded as a second entry.' } : dup) });
  });
  await page.goto(`${base}/#advance/p1/250`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.depform .depamount', { timeout: 15000 });
  await page.waitForTimeout(500);
  const preset = await page.evaluate(() => ({ amount: document.querySelector('.depamount').value, driver: [...document.querySelectorAll('.depform input')].map((i) => i.value).join('|') }));
  check('an address with a driver and an amount fills both', preset.amount === '250.00' && /Tariq/.test(preset.driver), JSON.stringify(preset));
  await page.click('.depform .depchip');
  const kind = await page.$('.depkinds .depchip, .depkinds button');
  if (kind) await kind.click();
  /* A photograph is asked for by some kinds; one is given so the form sends. */
  const file = await page.$('.depform input[type=file]');
  if (file) await file.setInputFiles({ name: 'slip.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
  const noteBox = await page.$$('.depform input[type=text]');
  await noteBox[noteBox.length - 1].fill('test entry');
  await page.waitForTimeout(400);
  await page.click('.depactions .btn');
  await page.waitForTimeout(600);
  const seen = await page.evaluate(() => ({ text: document.querySelector('.depverdict').textContent, box: !!document.querySelector('.depcheck input[type=checkbox]'), save: document.querySelector('.depactions .primary').disabled }));
  check('a likely duplicate is said, with who recorded the first one, and Save stays off', /Test Recorder/.test(seen.text) && seen.box && seen.save, JSON.stringify([seen, sent.length]));
  if (seen.box) { await page.click('.depcheck input[type=checkbox]'); await page.waitForTimeout(200); await page.click('.depactions .btn'); await page.waitForTimeout(600); }
  check('ticking the box sends it as a second entry on purpose', sent.at(-1)?.allow_duplicate === true && !(await page.$eval('.depactions .primary', (e) => e.disabled)), JSON.stringify(sent.at(-1)));
  await ctx.close();
}

/* ══ 4. THE MONTHLY PAYROLL ══════════════════════════════════════════════ */
console.log('\nthe monthly payroll');
{
  const pay = await (await fetch(`${base}/api/ledger/payroll`)).json();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(`${base}/#salary`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.salcell', { timeout: 15000 });
  const open = pay.rows.filter((r) => r.salary == null).length;
  let cells = await page.$$('.salcell');
  check('a driver not yet paid has a box; one already paid is locked with his amount', cells.length === open && open < pay.rows.length
    && (await page.$$('[data-panel="salary-grid"] tbody .pill.ok')).length === pay.rows.length - open, `${cells.length} of ${pay.rows.length}`);
  check('an empty box says "not entered", never 0.00', await page.$eval('.salcell', (e) => e.placeholder === 'not entered' && e.value === ''));
  const h = await page.$eval('.salcell', (e) => Math.round(e.getBoundingClientRect().height));
  check('and each is a touch target', h >= 44, String(h));
  const verdictOf = () => page.$eval('[data-panel="salary"] .depverdict', (e) => e.textContent);
  check('the save starts disabled', await page.$eval('[data-panel="salary"] .primary', (e) => e.disabled));
  await page.click('[data-panel="salary"] .depactions .btn');
  await page.waitForSelector('[data-panel="salary"] .depverdict .note', { timeout: 5000 });
  check('previewing with nobody named asks who is recording first', /Say who is recording this/.test(await verdictOf()));
  await page.click('[data-panel="salary"] .depchip');
  await page.click('[data-panel="salary"] .depactions .btn');
  await page.waitForSelector('[data-panel="salary"] .depverdict .note', { timeout: 5000 });
  check('and with nobody paid, says no amounts were entered', /No amounts have been entered/.test(await verdictOf()));
  await cells[0].fill('3500'); await cells[1].fill('4200');
  check('the total in the foot moves as amounts are typed',
    (await page.$eval('.pay-total', (e) => e.textContent)) === aed((pay.summary.total || 0) + 7700), await page.$eval('.pay-total', (e) => e.textContent));
  await page.click('[data-panel="salary"] .depactions .btn');
  await page.waitForSelector('[data-panel="salary"] .depsentence', { timeout: 8000 });
  const said = await verdictOf();
  check('a previewed month says how many salaries and the total', /2 of 2 salaries can be saved for \w+ \d{4}: AED 7,700\.00/.test(said), said);
  check('and says plainly that nothing is saved', /Nothing is saved yet/.test(said), said);
  check('only then is the save enabled', !(await page.$eval('[data-panel="salary"] .primary', (e) => e.disabled)));

  /* The filter hides rows; it does not drop what was typed in them. */
  const cats = await page.$$eval('.pay-cat option', (o) => o.map((x) => x.value));
  await page.selectOption('.pay-cat', cats[1]);
  const seen = await page.$$eval('[data-panel="salary-grid"] tbody tr', (r) => [r.filter((x) => !x.hidden).length, r.length]);
  check('the category filter leaves only that category', seen[0] > 0 && seen[0] < seen[1], JSON.stringify([cats, seen]));
  await page.selectOption('.pay-cat', '');
  check('and what was typed is still there afterwards', (await page.$$eval('.salcell', (c) => c.map((x) => x.value).filter(Boolean).join('|'))) === '3500|4200');

  const top = await page.$eval('.cband', (e) => e.textContent);
  check('last month’s payroll and the share of Net Revenue are on the page', top.includes(aed(pay.summary.last_total)) && top.includes(`${pay.summary.salary_pct.toFixed(1)}%`), `${pay.summary.last_total} ${pay.summary.salary_pct} ${top}`);
  await ctx.close();
}

/* ══ 5. THE PAGES ON A PHONE ════════════════════════════════════════════ */
console.log('\nthe pages on a real phone');
for (const view of ['advances', 'advance', 'salary']) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  await page.goto(`${base}/#${view}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const doc = await page.evaluate(() => document.documentElement.scrollWidth);
  check(`#${view} does not slide sideways on a phone`, doc <= 390, String(doc));
  const body = await page.evaluate(() => document.body.innerText);
  /* These are desktop tabs reached through the phone shell's fallback,
     which renders the REAL module rather than a stub — so they must not be
     empty, and must not be the "bigger screen" card either. */
  check(`#${view} renders something a person can read`, body.trim().length > 60,
    body.slice(0, 80));
  await ctx.close();
}

await browser.close();
srv.close();
console.log(`\n${fail ? '✗' : '✓'} ledger_ui: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

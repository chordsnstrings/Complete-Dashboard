/* THE ADVANCE LIMIT, ON SCREEN (rebuilt 2026-12-25; it was "the lending line").
   ══════════════════════════════════════════════════════════════════════════
   The operator asked for a figure management can change, "not hardcoded, kept
   as a variable in settings". A settings field holding one number would be a
   worse version of hardcoding it: the figure would be current and the reasons
   would be nowhere.

   So what this page owes a reader is the SEQUENCE. The question somebody
   actually arrives with is "why was this driver told he was over the limit in
   March", and the answer is March's row, which only exists if nothing is ever
   edited and the page shows it.

   THREE STANDINGS, NOT TWO. A row can be in force, replaced, or saved ahead of
   its start date. "The newest row" and "the row in force" are different the
   moment a planned change is recorded, which is the normal way one is.

   AND THE CONSEQUENCE COMES BEFORE THE CHANGE. The preview is the real save
   rolled back on the server, and it names who would be over the new limit.

   What the rebuild added and this file now holds: the formula and an example
   that follows what is typed, "Approved by" apart from "Recorded by", and the
   table of the drivers a new limit would put over it.

   REVERSIONS TRIED (2026-12-25): the "starts later" standing dropped, 1 fails;
   the table of drivers over the new limit dropped, 1 fails; the example no
   longer redrawn as the limit is typed, 1 fails; a figure put in the limit box
   as a placeholder, 1 fails. */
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
/* reducedMotion: the headline numbers count up over 620ms, and an assertion
   made in the middle of it reads a figure the server never sent. */
const desk = { viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' };
const FORM = '[data-panel="policy-form"]';

/* ══ THE PAGE ════════════════════════════════════════════════════════════ */
{
  const ctx = await browser.newContext(desk);
  const page = await ctx.newPage();
  await page.goto(`${base}/#policy`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="policy-history"] table', { timeout: 15000 });
  await page.waitForTimeout(300);
  await openNotes(page);
  const body = await page.evaluate(() => document.querySelector('#view').innerText);

  /* SCOPED TO THE HEADLINE BAND, not to the document: the 20% saved ahead of
     its date belongs in the history table and must not reach the headline. */
  const headline = await page.$eval('.cband', (e) => e.innerText);
  check('the limit in force is the headline, and it is the one in force', /\b30%/.test(headline) && !/\b20%/.test(headline), headline.slice(0, 300));
  check('with the date it started and who set it', /Since 1 Jun 2026, recorded by Management/.test(headline), headline.slice(0, 300));
  check('and how many times it has changed', /Limit changes recorded\s*3\b/.test(headline), headline.slice(0, 600));
  check('and the reason it was changed, which is the whole point of storing it', /Reason given: .*tightened after the June review/.test(body), body.slice(0, 500));
  check('the page says nothing is blocked: a person still decides', /Nothing is blocked/.test(body));

  /* THREE STANDINGS. */
  const standings = await page.$$eval('[data-panel="policy-history"] tbody tr',
    (rows) => rows.map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent.trim())));
  const has = (re) => standings.some((r) => r.some((c) => re.test(c)));
  check('every limit this fleet has had is listed, not only the current one', standings.length === 3, JSON.stringify(standings));
  check('the one in force is marked as such', has(/in force/), JSON.stringify(standings));
  check('a limit saved ahead of its start date says STARTS LATER, not "in force"', has(/starts later/), JSON.stringify(standings));
  check('and a replaced one says so rather than simply looking old', has(/replaced/), JSON.stringify(standings));
  check('the future-dated row is NOT the one marked in force',
    !standings.find((r) => r.some((c) => /2099/.test(c)))?.some((c) => /in force/.test(c)), JSON.stringify(standings));
  /* BOTH DATES. Showing only one makes an honest backdate look like a
     falsified one. */
  const heads = await page.$$eval('[data-panel="policy-history"] thead th', (h) => h.map((x) => x.textContent.trim()));
  check('the day it applies from and the day it was typed are both columns', heads.includes('Effective from') && heads.includes('Recorded on'), heads.join('|'));
  const needs = await page.$$eval('[data-panel="policy-needs"] tbody tr', (r) => r.map((x) => x.textContent));
  check('what the limit needs to work is a list with where each stands', needs.some((t) => /opening cash count.*of \d+ drivers/i.test(t)), JSON.stringify(needs));

  /* ══ THE FORM ══════════════════════════════════════════════════════════ */
  check('the save starts disabled: nothing is set before it has been previewed', await page.$eval(`${FORM} .btn.primary`, (b) => b.disabled));
  check('the formula is beside the box, with an example in dirhams',
    /Exposure = \(Net owed \+ cash fares held\) ÷ Net Revenue/.test(body) && /Example: 20% of AED 10,000\.00 Net Revenue = at most AED 2,000\.00/.test(body));
  const inputs = await page.$$(`${FORM} :is(input:not(.tl-i),select,textarea).depinput`);
  await inputs[0].fill('15');
  const eg = await page.$eval('.pol-eg', (e) => e.textContent);
  check('the example follows the limit being typed', /15% of AED 10,000\.00 Net Revenue = at most AED 1,500\.00/.test(eg), eg);
  await inputs[1].fill('2026-10-01');
  await inputs[2].fill('Test Manager');
  await inputs[3].fill('tightening ahead of Q4');
  const preview = () => page.click(`${FORM} .btn:not(.primary)`);
  const verdictOf = () => page.$eval(`${FORM} .depverdict`, (e) => e.innerText);
  await preview();
  await page.waitForSelector(`${FORM} .depverdict .note`, { timeout: 15000 });
  check('it asks who is recording it', /Say who is recording this/.test(await verdictOf()));
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/ledger/policy') && r.method() === 'POST');
  await page.click(`${FORM} .depchip`);
  await preview();
  const asked = JSON.parse((await sent).postData());
  check('who approved it goes with the reason, and who recorded it is a name of its own',
    asked.dry_run === true && /approved by Test Manager/.test(asked.note) && !!asked.set_by && asked.set_by !== 'Test Manager', JSON.stringify(asked));
  await page.waitForSelector(`${FORM} .depsentence`, { timeout: 15000 });
  const verdict = await verdictOf();
  check('previewing says what WOULD happen, with the limit it replaces', /15%/.test(verdict) && /30%/.test(verdict), verdict);
  const book = await (await fetch(`${base}/api/ledger/advance-book`)).json();
  const over = book.rows.filter((r) => r.exposure_pct != null && r.exposure_pct > 15).map((r) => r.name).sort();
  const named = (await page.$$eval(`${FORM} .depverdict tbody tr td:first-child`, (t) => t.map((x) => x.textContent.trim()))).sort();
  check(`and names the ${over.length} drivers the new limit would put over it`,
    over.length > 0 && JSON.stringify(named) === JSON.stringify(over), JSON.stringify([named, over]));
  check('and how many it cannot judge at all, with the reason', /1 driver cannot be checked: he has no Net Revenue in the last 90 days/.test(verdict), verdict);
  check('nothing is saved by a preview, and the page says so', /Nothing is saved yet/.test(verdict), verdict);
  check('only then is the save enabled', !(await page.$eval(`${FORM} .btn.primary`, (b) => b.disabled)));

  const doc = await page.evaluate(() => document.documentElement.scrollWidth);
  check('the page does not slide sideways', doc <= 1280, String(doc));
  await ctx.close();
}

/* ══ AND THE PAGE NEVER INVENTS A LIMIT ══════════════════════════════════ */
{
  /* A FIGURE THE PRODUCT INVENTED IS ONE NOBODY CAN BE HELD TO. The first
     version of this page put 35 on the field as a placeholder, which on a
     fleet that has never stored a limit renders a greyed 35 where the limit in
     force belongs. */
  const code = readFileSync(new URL('../api/public/policy.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  check('no limit is offered as a placeholder or a fallback',
    !/placeholder\s*=\s*'\d/.test(code) && !/inputOf\('text', '\d/.test(code) && !/inputOf\('text', '', '\d/.test(code) && !/pct\s*(\|\||\?\?)\s*\d/.test(code), 'a figure is filled in for the reader');
  check('and the only limit it can show comes from the server', /d\.current/.test(code) && /pctOf\(cur\.pct\)/.test(code), 'nothing reads the served figure');
  /* Management's 35% was described and never saved, so it may be printed only
     as what it is. */
  const adv = readFileSync(new URL('../api/public/advances.js', import.meta.url), 'utf8');
  check('the 35% management described is printed only as proposed and not saved',
    /PROPOSED = 'Proposed: 35% \(not saved\)'/.test(adv) && /PROPOSED/.test(code));
  const ctx = await browser.newContext(desk);
  const page = await ctx.newPage();
  await page.route('**/api/ledger/policy', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ current: null, history: [], absent_reason: 'no limit recorded' }) }));
  await page.goto(`${base}/#policy`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.cband', { timeout: 15000 });
  await page.waitForTimeout(400);
  const t = await page.$eval('.cband', (e) => e.innerText);
  check('with nothing saved it says no limit is set, and prints no limit but the proposed one, as proposed',
    /No advance limit is set/.test(t) && /Proposed: 35% \(not saved\)/.test(t) && !/\b30%/.test(t), t.slice(0, 400));
  await ctx.close();
}

/* ══ ON A PHONE ══════════════════════════════════════════════════════════ */
{
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  await page.goto(`${base}/#policy`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const doc = await page.evaluate(() => document.documentElement.scrollWidth);
  const vw = await page.evaluate(() => window.innerWidth);
  check('#policy does not slide sideways on a phone', doc <= vw + 1, `${doc} vs ${vw}`);
  const text = await page.evaluate(() => document.body.innerText);
  check('#policy renders something a person can read on a phone', text.trim().length > 60, text.slice(0, 120));
  await ctx.close();
}

await browser.close();
srv.close();
console.log(`\n${fail ? '✗' : '✓'} policy_ui: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

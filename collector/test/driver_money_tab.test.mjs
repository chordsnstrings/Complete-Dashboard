/* THE MONEY TAB INSIDE A DRIVER'S PROFILE.
   ══════════════════════════════════════════════════════════════════════════
   The operator's sixth requirement, in their words: "All advance repayment
   will be logged into the system in the drivers page preferrably in a new tab
   within the driver profile page - for repayment amount or any disbursement
   they HAVE to upload an image."

   Three claims this tab must not make, each of which it is easy to make.

   1. AN EMPTY TABLE WHERE THERE IS NO RECORD. Most drivers have no ledger
      record and will until somebody records something. A blank table reads as
      a failure and AED 0.00 is a claim — a driver with nothing recorded has
      had no advance this system knows of, which is not the same as one whose
      advances have all been repaid, and somebody can be refused an advance
      over the difference.

   2. SOMEBODY ELSE'S MONEY. Both read routes filter with `$3::bigint IS NULL
      OR person_id = $3`, which treats a null person as NO FILTER. An account
      that resolves to nobody therefore falls through to the WHOLE FLEET —
      every entry in the ledger, summed, under one driver's name on their own
      page. It is the single most dangerous shape on this page and is asserted
      directly.

   3. THAT THE FIGURES ARE WINDOWED. A balance is a POSITION. The shell's
      empty-window banner says "every figure below is measured over those
      dates", which is true on seven tabs and false on this one — a reader who
      believes it concludes the driver owes nothing because they did not work
      in September. driver.js already carries this defect's twin for the Record
      tab, written up at length; this is the assertion that keeps the third
      case honest.

   AND OPENING THIS PAGE MUST NEVER CREATE A LEDGER RECORD. api/ledger_person.js
   mints a person when it cannot find one, which is right at write time and
   catastrophic here: a fleet browsed end to end would mint four hundred people
   who have never had a dirham recorded against them, and every figure on every
   money page would then be counted over a population that looking created. */
import { chromium, devices } from 'playwright';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { app } from '../mockapi.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

/* ══ 1. THE ROUTE: READ-ONLY RESOLUTION, AND NO FALL-THROUGH ═════════════ */
console.log('\nresolving a driver page to a person');
{
  const db = new PGlite();
  await applySchema(db);
  const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
  const { get } = await mountAll(db);

  await q(`INSERT INTO driver (id, full_name) VALUES (1,'Recorded Person'), (2,'Somebody Else')`);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis)
           VALUES ('uber','U-KNOWN',1,'human'), ('uber','U-OTHER',2,'human')`);
  const add = (pid, name, type, dir, book, amt) => q(
    `INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction,
       book, amount, effective_on, entered_by, note)
     VALUES ($1,$2,'human:ahsan',$3,$4,$5,$6,'2026-09-10','ahsan','n')`,
    [pid, name, type, dir, book, amt]);
  await add(1, 'Recorded Person', 'cash_advance', 1, 'advance', 5000);
  await add(2, 'Somebody Else', 'cash_advance', 1, 'advance', 9999);

  const known = (await get('/api/ledger/entries?ext_id=U-KNOWN&platform=uber')).body;
  check('an account maps to its person and to their entries only',
    known.entries.length === 1 && Number(known.entries[0].amount) === 5000,
    JSON.stringify(known.entries.map((e) => e.amount)));
  check('and says which account resolved it, not merely that something did',
    /^account:uber:U-KNOWN$/.test(known.resolved_from || ''), known.resolved_from);

  /* THE ASSERTION THIS FILE EXISTS FOR. */
  const nobody = (await get('/api/ledger/entries?ext_id=U-NOBODY&platform=uber')).body;
  check('an account nobody has recorded against returns NOTHING, not everything',
    nobody.entries.length === 0, `${nobody.entries.length} entries: `
      + JSON.stringify(nobody.entries.map((e) => e.person_name)));
  check('and its totals are null rather than the fleet\'s',
    nobody.totals.advance === null && nobody.totals.rows === 0, JSON.stringify(nobody.totals));
  check('with a reason that distinguishes "no record" from "could not read"',
    /A record is created by the first entry/.test(nobody.absent_reason || ''),
    nobody.absent_reason);

  const exNobody = (await get('/api/ledger/exposure?ext_id=U-NOBODY')).body;
  check('exposure does the same rather than answering for the whole fleet',
    exNobody.people.length === 0 && exNobody.summary.people === 0,
    JSON.stringify(exNobody.summary));
  const exKnown = (await get('/api/ledger/exposure?ext_id=U-KNOWN')).body;
  check('and answers for exactly one person when the account resolves',
    exKnown.people.length === 1 && exKnown.people[0].name === 'Recorded Person',
    JSON.stringify(exKnown.people.map((p) => p.name)));

  /* READING NEVER WRITES. */
  const before = (await q(`SELECT count(*)::int n FROM driver`))[0].n;
  await get('/api/ledger/exposure?ext_id=U-NEVER-SEEN&platform=bolt');
  await get('/api/ledger/entries?ext_id=U-NEVER-SEEN&platform=bolt');
  check('opening the page of a driver with no record MINTS NOBODY',
    (await q(`SELECT count(*)::int n FROM driver`))[0].n === before,
    `${(await q(`SELECT count(*)::int n FROM driver`))[0].n} vs ${before}`);
  check('and maps no account either',
    (await q(`SELECT count(*)::int n FROM driver_platform_id
               WHERE external_id='U-NEVER-SEEN'`))[0].n === 0);
}

/* ══ 2. THE TAB ══════════════════════════════════════════════════════════ */
const srv = app.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });

console.log('\nwhere their money is (a driver placed on a person)');
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  /* The Classic screen was removed (2026-12-25): this file used to open
     ?skin=classic and read the tab's notes with innerText. Every browser now
     draws Arkiv, which folds a panel's explanatory notes (data-fx="fold")
     behind its "ⓘ notes" toggle and sets headings in capitals. Folded is not
     absent, so the checks on those notes and headings read textContent; the
     words they look for are the ones they always looked for. */
  await page.goto(`${base}/#driver/drv-0/money`, { waitUntil: 'networkidle' });
  /* THE CASH POSITION, first (rebuilt in Stage 5, 2026-12-25). It was six
     tiles, a check line that repeated them, and one table that mixed income
     lines with cash lines (the UI audit, driver-money 1 to 5). Now: where the
     Net Revenue is, as a list that adds up to it; how the cash held is made
     up; the income statement; each with its own total. */
  await page.waitForSelector('[data-panel="driver-money-statement"] table', { timeout: 20000 });
  const panelText = (k) => page.$eval(`[data-panel="${k}"]`, (e) => e.innerText);
  const whereTxt = await panelText('driver-money-where');
  const heldTxt = await panelText('driver-money-held');
  const stmtTxt = await panelText('driver-money-statement');
  const daysTxt = await panelText('driver-money-days');
  /* Read against the very answer the page drew from, so each check is the
     arithmetic and not a copy of the page. */
  const ms = await page.evaluate(async () => (await fetch('/api/driver/money-statement?person=401&period=month')).json());
  const aed = (v) => `${v < 0 ? '\u2212' : ''}AED ${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const has = (txt, label, v) => new RegExp(`(^|\\n)${label.replace(/[()]/g, '\\$&')}\\s+(at most |at least )?${aed(v).replace('.', '\\.')}`).test(txt);
  const pl = ms.places;
  check('the cash position leads the tab, before advances and exposure',
    await page.evaluate(() => {
      const ks = [...document.querySelectorAll('[data-panel]')].map((e) => e.dataset.panel);
      return ks.indexOf('driver-money-where') > -1 && ks.indexOf('driver-money-where') < ks.indexOf('driver-money');
    }));
  check('the first line of the tab is the cash this driver holds, under its one name',
    new RegExp(`${aed(pl.driver.value).replace('.', '\\.')}\\s+Cash held by driver`).test(await page.$eval('#view .vdct', (e) => e.innerText)), await page.$eval('#view .vdct', (e) => e.innerText));
  check('every place is a line, in the words the finance pages use', has(whereTxt, 'Settlements for these trips', pl.bank.value) && has(whereTxt, 'Cash on Hand (office)', pl.office.value)
    && has(whereTxt, 'Cash held by driver', pl.driver.value) && has(whereTxt, 'Accounts Receivable: Platforms', pl.owed_platforms.value)
    && has(whereTxt, 'Accounts Receivable: Hotels & Corporate', pl.owed_hotels.value || 0) && has(whereTxt, 'Unreconciled Difference', pl.unexplained.value), whereTxt.slice(0, 700));
  check('and the total is Net Revenue', has(whereTxt, 'Net Revenue', ms.earned), whereTxt.slice(-300));
  check('the retired names are gone: With the driver, Owed by platforms, Unexplained, still with the driver',
    !/With the driver|Owed by|Unexplained|still with the driver/.test(whereTxt + heldTxt + stmtTxt + daysTxt));
  check('the statement gives tips and tolls a line each (the operator, 2026-12-24)', /Plus Tips/.test(stmtTxt) && /Plus Tolls \(Salik\)/.test(stmtTxt)
    && !/Plus tips and tolls/i.test(stmtTxt), stmtTxt.slice(0, 400));
  check('the income statement runs from Gross Revenue to Net Revenue and holds no cash line', /Gross Revenue/.test(stmtTxt) && has(stmtTxt, 'Net Revenue', ms.earned)
    && !/Settlements|Cash/.test(stmtTxt), stmtTxt.slice(0, 400));
  /* THE OPERATOR'S CASH-TAKEN RULE (2026-09-22): collected + cash advanced −
     paid by card − handed in = held by the driver, each term on screen. */
  check('the cash held is shown as its parts, each a line',
    has(heldTxt, 'Cash fares', pl.driver.collected) && has(heldTxt, 'Plus cash advanced', pl.driver.advanced) && has(heldTxt, 'Less paid by card', -pl.bank.parts.card_on_cash)
    && has(heldTxt, 'Less handed in', -pl.office.handed_in) && has(heldTxt, 'Cash held by driver', pl.driver.value), heldTxt.slice(0, 600));
  const comp = (pl.driver.collected || 0) + (pl.driver.advanced || 0) - (pl.bank.parts.card_on_cash || 0) - (pl.office.handed_in || 0);
  check('and they compose: collected + advanced − card − handed in = held',
    Math.abs(comp - pl.driver.value) < 0.005, `${comp} vs ${pl.driver.value}`);
  check('cash day by day carries the advance on its day, and a total', /Cash advanced/.test(daysTxt) && /\nTotal, all \d+ days?\s/.test(daysTxt), daysTxt.slice(-200));
  /* A LINK, NOT A FORM FILLED IN WITH THE WHOLE BALANCE: one quick press on
     the old form recorded the maximum as handed in (driver-money 5).
     REVERSION: put the amount back in the address and the second check fails. */
  const rec = await page.$eval('#view .vdct a[href^="#deposits/"], #view a[href^="#deposits/"]', (e) => ({ href: e.getAttribute('href'), said: e.parentElement.innerText }));
  check('Record a hand-in opens the one hand-in form, on this driver', /^#deposits\/p401$/.test(rec.href), rec.href);
  check('\u2026with the amount left empty, and the most it can be said beside it', new RegExp(`up to ${aed(pl.driver.value).replace('.', '\\.')}`).test(rec.said), rec.said);
  check('cash, day by day, says what it is counted from',
    /Counted from .*no opening count/.test(await page.$eval('[data-panel="driver-money-days"]', (e) => e.textContent)));

  await ctx.close();
}

console.log('\na driver who has a record');
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/#driver/U-TARIQ/money`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="driver-money-register"] table', { timeout: 20000 });
  const body = await page.evaluate(() => document.body.innerText);

  check('the tab is reachable as its own address, not a modal',
    /#driver\/U-TARIQ\/money$/.test(page.url()), page.url());
  /* SCOPED TO THE DRIVER'S OWN TAB BAR. `.tabs a.on` also matches the shell's
     main rail, whose active item is "Drivers" — an assertion that reads the
     first match in the document is asserting about the wrong control. */
  const tabs = await page.$$eval('.tabs a', (as) => as.map(
    (a) => ({ t: a.textContent.trim(), on: a.classList.contains('on'), h: a.getAttribute('href') })));
  const money = tabs.find((t) => /#driver\/U-TARIQ\/money(\?|$)/.test(t.h || ''));
  check('Money is in the driver\'s tab bar and marked as the one open',
    money && money.on && /Money/.test(money.t), JSON.stringify(tabs.map((t) => t.t)));
  check('and it is a real route, so it can be linked and reloaded',
    /#driver\/U-TARIQ\/money/.test(money?.h || ''), money?.h);
  /* THE WINDOW GOVERNS THE REGISTER AND NOT THE BALANCES, and the page has to
     be readable on that point or the two halves look like a contradiction:
     an empty list under a tile reading AED 3,500. */
  check('the register says it is over the dates chosen',
    /In these dates/.test(await page.$eval('[data-panel="driver-money-register"]', (e) => e.textContent)));

  /* An account not placed on a person has no money statement — a statement
     is over every account a person holds — and the panel says so rather than
     drawing an empty one (docs/WHERE-THE-MONEY-PLAN.md). */
  check('an unplaced account: the cash position says why there is none',
    /not placed on a person yet/.test(await page.$eval('[data-panel="driver-money-where"]', (e) => e.innerText)));

  check('the retired window panel is gone, so two flows of one window cannot disagree on one tab',
    !(await page.$('[data-panel="driver-money-window"]')));
  /* ADVANCES AND EXPOSURE are this driver's row of the advance book (review
     of 2026-12-25), so the two pages cannot give one driver two exposures. */
  const stand = await page.$eval('[data-panel="driver-money"]', (e) => e.innerText);
  check('what they owe is built up: advances, deductions, repaid, then Net owed',
    /Advances\s+AED [\d,.]+[\s\S]*Deductions\s+AED [\d,.]+[\s\S]*Net owed\s+AED [\d,.]+/.test(stand), stand.slice(0, 400));
  check('the cash held says from when it is counted', /Cash held by driver\s+(at most )?AED [\d,.]+\s+(since the count on|cash since|over the last 30 days)/.test(stand), stand.slice(0, 500));
  check('the exposure stands against the limit, with the way it is worked out', /Exposure\s+[\d.]+%/.test(stand) && /Exposure = \(Net owed \+ cash fares held\) ÷ Net Revenue/.test(stand), stand.slice(0, 600));
  check('and Net Revenue says which days it covers', /Net Revenue, last 90 days/.test(stand), stand.slice(0, 400));

  /* ONE PERSON'S ENTRIES, NOT THE FLEET'S. */
  const names = await page.$$eval('[data-panel="driver-money-register"] tbody tr',
    (rows) => rows.map((r) => r.textContent));
  /* THE CLAIM IS "NOBODY ELSE'S", NOT "EXACTLY TWO". The first version
     asserted a row count, which is a fact about the fixture rather than about
     the page — adding a charging advance to the mock turned it red while the
     page was still perfectly correct. What must hold is that no row belongs to
     another person, and that every row belongs to this one. */
  check('the register carries only this driver\'s entries, and nobody else\'s',
    names.length > 0 && !names.some((t) => /Selim|Siyad|Nadia|Rashid/.test(t)),
    `${names.length}: ${JSON.stringify(names.map((t) => t.slice(0, 40)))}`);
  /* 2026-12-25: the app writes a day one way. PROVED BY REVERTING: with the
     raw date back in the When column this fails. */
  check('each entry\u2019s day is written as the rest of the app writes a day',
    names.every((t) => /\d{1,2} [A-Z][a-z]{2} 20\d\d/.test(t) && !/20\d\d-\d\d-\d\d/.test(t)), JSON.stringify(names.map((t) => t.slice(0, 30))));
  check('and every one of them is an entry, not an empty row',
    names.every((t) => /AED/.test(t)), JSON.stringify(names.map((t) => t.slice(0, 30))));
  /* Changed deliberately on 2026-09-23: deposit_core's aed() is now money(),
     which puts the true minus BEFORE the currency ("−AED 1,000.00") where the
     old formatter put an ASCII hyphen after it ("AED -1,000.00"). */
  check('a repayment reads as money coming back, by its sign',
    /\u2212AED 1,000\.00/.test(names.join(' ')), names.join(' ').slice(0, 200));

  /* THREE PROOF STATES. */
  /* BY HEADER, NOT BY INDEX. This read `td[3]` and broke silently the moment
     the register grew a Fare and a Cash-in column in front of it — returning
     six perfectly valid cells that simply were not the proof column, and
     failing with a message that looked like a receipt bug. A column position
     is not a stable identifier for a table this page is still growing. */
  const proof = await page.$$eval('[data-panel="driver-money-register"] table',
    (tbls) => {
      const tbl = tbls[0];
      const heads = [...tbl.querySelectorAll('thead th')].map((h) => h.textContent.trim());
      const i = heads.findIndex((h) => /proof/i.test(h));
      return [...tbl.querySelectorAll('tbody tr')].map((r) => {
        const c = [...r.querySelectorAll('td')][i];
        return { link: !!c?.querySelector('a'),
          title: c?.querySelector('.dash')?.getAttribute('title') || null };
      });
    });
  check('a held receipt is a link to the photograph', proof.some((p) => p.link),
    JSON.stringify(proof));
  /* AND THE CORRECTED WORDING. "Removed" was never true — nothing in this
     system deletes a receipt — so an expired one now says it was held until a
     date and is no longer served, and a digest with no bytes says it was never
     saved. See docs/COVERAGE.md. */
  check('and an expired one says it was held until a date and is no longer served',
    proof.some((p) => /held until .* no longer serves it/s.test(p.title || '')),
    JSON.stringify(proof.map((p) => p.title)));
  const view = await page.evaluate(() => document.getElementById('view').textContent);
  check('the page says entries are never edited, and what a correction is instead',
    /An entry is never edited\. A wrong one is corrected by a second entry that names it/.test(view), view.slice(-400));

  const doc = await page.evaluate(() => document.documentElement.scrollWidth);
  check('the page does not slide sideways', doc <= 1280, String(doc));
  await ctx.close();
}

console.log('\nan empty statement is not measured, never AED 0.00 (WTM1b finding)');
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.route('**/api/driver/money-statement*', async (r) => {
    const res = await r.fetch();
    const b = await res.json();
    b.by_platform = []; b.earned = 0; b.days = []; b.cash_advanced = null;
    for (const k of Object.keys(b.places || {})) if (b.places[k] && 'value' in b.places[k]) b.places[k].value = 0;
    if (b.places?.office) b.places.office.handed_in = 0;
    return r.fulfill({ response: res, json: b });
  });
  await page.goto(`${base}/#driver/drv-0/money`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="driver-money-where"] .note, [data-panel="driver-money-where"] table', { timeout: 20000 });
  const w = await page.$eval('[data-panel="driver-money-where"]', (e) => e.innerText);
  check('the cash position says it is not measured, with the reason', /Nothing to place: ./.test(w), w.slice(0, 300));
  check('…and prints no Net Revenue of AED 0.00', !/(Earned|Net Revenue)\s+AED\s*0\.00/i.test(await page.$eval('#view', (e) => e.innerText)) && !(await page.$('[data-panel="driver-money-statement"]')), w.slice(0, 300));
  await ctx.close();
}

/* A WRONG ENTRY IS CORRECTED BY A SECOND ONE (docs/MASTER-PLAN.md stage 2,
   api/public/correct_entry.js; the sums are in test/ledger_correction.test.mjs).
   PROVED BY REVERTING, 2026-12-25: with the "Wrong?" column taken out of the
   register no entry can be opened and the section stops; with `commit: true` sent by the Check button
   the "writes nothing" check fails; with correctionMark answering nothing the
   last one fails. */
console.log('\na wrong entry is corrected by a second entry');
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const sent = [];
  page.on('request', (q) => { if (q.method() === 'POST' && q.url().includes('/api/ledger/entry')) sent.push(JSON.parse(q.postData())); });
  let done = false;
  await page.route('**/api/driver/register*', async (r) => {
    const res = await r.fetch(); const b = await res.json();
    if (done) for (const l of b.lines || []) if (l.entry_id === 9001) l.corrected_by = 92;
    return r.fulfill({ response: res, json: b });
  });
  await page.goto(`${base}/#driver/U-TARIQ/money`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-correct]', { timeout: 20000 });
  const rows = () => page.$$eval('[data-panel="driver-money-register"] tbody tr', (r) => r.map((x) => ({ t: x.innerText.replace(/\s+/g, ' '), id: x.querySelector('[data-correct]')?.dataset.correct || null })));
  const before = await rows();
  check('the three recorded entries can be corrected, and no trip or fee can', JSON.stringify(before.filter((x) => x.id).map((x) => x.id)) === '["9001","9002","9003"]' && before.length > 3, JSON.stringify(before));
  await page.click('[data-correct="9001"]');
  const form = page.locator('#correct-entry');
  check('the form names the entry and asks for no amount and no date', /Entry 9001: Cash handed in of AED 150\.00/.test(await form.innerText()) && (await form.locator('input').count()) === 1);
  const btn = (t) => form.locator('button', { hasText: t });
  await btn('Check it').click();
  check('it does not go on without a name, and sends nothing', /Say who is recording this/.test(await form.innerText()) && sent.length === 0);
  await form.locator('.depchip').first().click();
  await form.locator('input').fill('Entered twice');
  await btn('Check it').click();
  await form.locator('.depsentence').waitFor({ timeout: 10000 });
  check('Check says what would happen and writes nothing', sent.length === 1 && sent[0].reverses_id === 9001 && sent[0].dry_run !== false && sent[0].note === 'Entered twice'
    && /Nothing has been recorded yet/.test(await form.innerText()), JSON.stringify(sent));
  done = true;
  await btn('Record the correction').click();
  await page.waitForFunction(() => /corrected by entry 92/.test(document.getElementById('view').textContent), null, { timeout: 20000 }).catch(() => {});
  const after = await rows();
  check('Record writes it, and the wrong entry stays in the list, marked and no longer correctable', sent.length === 2 && sent[1].dry_run === false && sent[1].reverses_id === 9001
    && after.length === before.length && after.some((x) => /corrected by entry 92/i.test(x.t) && !x.id) && !after.some((x) => x.id === '9001'), JSON.stringify([sent[1], after]));
  await ctx.close();
}

console.log('\na driver on a person, with nothing recorded, who still holds cash');
{
  /* The cash position said AED 3,265 and the panel under it said only "nothing
     has ever been recorded" (review of 2026-12-25). REVERSION: return early in
     advances() whenever net_owed is null, and this fails. */
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/#driver/drv-0/money`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="driver-money"] table, [data-panel="driver-money"] .note', { timeout: 20000 });
  const [w, s] = await page.evaluate(() => ['driver-money-where', 'driver-money'].map((k) => document.querySelector(`[data-panel="${k}"]`).innerText));
  const held = /Cash held by driver\s+(AED [\d,.]+)/i.exec(w)?.[1];
  check('Advances and exposure prints the same cash as the cash position, and that nothing is recorded as owed',
    Boolean(held) && new RegExp(`Cash held by driver\\s+(at most )?${held}`, 'i').test(s) && /no advance or deduction is recorded/i.test(s), `${held} | ${s.slice(0, 400)}`);
  await ctx.close();
}

console.log('\na driver who has no record — which is most of them');
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/#driver/U-NOBODY/money`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="driver-money"] .note', { timeout: 20000 });
  /* textContent: the "not a balance of zero" note is folded behind the
     panel's note toggle on the Arkiv page (see the top of this section). */
  const body = await page.evaluate(() => document.getElementById('view').textContent);

  check('the page says nothing can have been recorded, and that this is not a balance of zero',
    /No advance or deduction can be recorded here yet: this account is not placed on a person\. That is not a balance of zero/.test(body), body.slice(0, 900));
  check('no figure is printed for them at all',
    !(await page.$('[data-panel="driver-money"] table, [data-panel="driver-money"] .kpis')), 'figures were drawn for a driver with no record');

  /* AND THE STATEMENT STILL RENDERS. This is the case the whole panel exists
     for and it had no test, which is how it shipped broken: the page took an
     early `return` on an empty LEDGER, and a statement is mostly TRIPS.
     Measured on production 2026-09-22 — person 202 has zero ledger rows and
     241 statement lines (134 trips, 107 commissions, AED 11,461.61 of fares)
     and the page showed them none of it, saying "Nothing was recorded against
     this driver", which is true of the ledger and false of the page. Every
     browser test passed, because this fixture gated the register on having a
     ledger record, exactly as the page did. Both are fixed. */
  await page.waitForSelector('[data-panel="driver-money-register"] table', { timeout: 20000 })
    .catch(() => null);
  const stTable = await page.$('[data-panel="driver-money-register"] table');
  check('a driver with NO ledger record still gets their statement',
    !!stTable, 'the statement was swallowed by the empty-ledger branch');
  const stRows = stTable
    ? await page.$$eval('[data-panel="driver-money-register"] tbody tr', (r) => r.length) : 0;
  check('with their trips in it, not an empty table', stRows > 0, `${stRows} rows`);
  check('and the panel says nobody recorded an entry',
    /Nobody recorded an entry for this driver in these dates/.test(
      await page.$eval('[data-panel="driver-money-register"]', (e) => e.textContent)),
    (await page.$eval('[data-panel="driver-money-register"]', (e) => e.textContent)).slice(0, 200));
  check('both running balances read absent, never zero',
    !/AED 0\.00/.test(await page.$eval('[data-panel="driver-money-register"]',
      (e) => e.innerText)),
    'a balance printed as AED 0.00 for a driver whose position nobody has counted');
  /* THIS ASSERTION USED TO READ "no register table is drawn to look like an
     empty one", and it was right while the panel listed only ledger entries:
     an empty table then meant nothing to show. It is wrong now. The panel is a
     STATEMENT, its rows are mostly trips, and a driver with no ledger record
     has plenty to show — so the table must be drawn, and what must NOT be
     drawn is a ledger figure for somebody who has no ledger. */
  const regTxt = await page.$eval('[data-panel="driver-money-register"]', (e) => e.innerText);
  check('and no ledger BOOK total is printed for a driver with no ledger',
    !/Advances AED|Deductions AED|Pay AED/.test(regTxt), regTxt.slice(0, 220));
  await ctx.close();
}

/* ══ 3. THE BANNER MUST NOT CALL A POSITION A MEASUREMENT ════════════════ */
console.log('\nthe empty-window banner');
{
  const src = readFileSync(new URL('../api/public/driver.js', import.meta.url), 'utf8');
  check('the Money tab gets its own closing sentence: its balances are not a figure over these dates',
    /money: 'The balances below are as of today and stand whatever dates are chosen\.'/.test(src), 'no money line in EMPTY_WINDOW_TAIL');
}

await browser.close();
srv.close();
console.log(`\n${fail ? '✗' : '✓'} driver_money_tab: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

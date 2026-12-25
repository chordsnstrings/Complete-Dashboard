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
  /* WHERE THEIR MONEY IS (docs/WHERE-THE-MONEY-PLAN.md, Phase 1): the money
     statement leads the tab — earned, and where every dirham of it is now,
     with the check line that adds the places back up to it. */
  await page.waitForSelector('[data-panel="driver-money-statement"] table', { timeout: 20000 });
  const whereTxt = await page.$eval('[data-panel="driver-money-where"]', (e) => e.innerText);
  check('the money statement leads the tab, before what they owe',
    await page.evaluate(() => {
      const ks = [...document.querySelectorAll('[data-panel]')].map((e) => e.dataset.panel);
      return ks.indexOf('driver-money-where') > -1 && ks.indexOf('driver-money-where') < ks.indexOf('driver-money');
    }));
  check('it says what was earned and that this is where all of it is now', /Net Revenue AED [\d,.]+ over .*where all of it is now/.test(whereTxt), whereTxt.slice(0, 200));
  check('the six places are tiles', ['Settled', 'Cash on Hand \\(office\\)', 'With the driver', 'Owed by platforms', 'Owed by hotels', 'Unexplained']
    .every((l) => new RegExp(l, 'i').test(whereTxt)), whereTxt.slice(0, 400));
  /* This driver has a hand-in recorded and an Emirates ID, so With the
     driver is EXACT; the AT MOST case (no hand-in ever) is the arithmetic's,
     test/where_money.test.mjs §3. */
  check('With the driver is a plain figure once a hand-in is recorded and card is known',
    /With the driver\s+AED [\d,.]+/i.test(whereTxt) && !/With the driver\s+at most/i.test(whereTxt), whereTxt.slice(0, 400));
  check('and the check line adds them back up to what was earned', /Check: settled .* = AED [\d,.]+ Net Revenue/.test(whereTxt));
  const stmtTxt = await page.$eval('[data-panel="driver-money-statement"]', (e) => e.innerText);
  check('the statement gives tips and tolls a line each (the operator, 2026-12-24)', /Plus Tips/.test(stmtTxt) && /Plus Tolls \(Salik\)/.test(stmtTxt)
    && !/Plus tips and tolls/i.test(stmtTxt), stmtTxt.slice(0, 400));
  check('the statement runs from riders paid to where it is now', /Gross Revenue/.test(stmtTxt) && /Net Revenue/.test(stmtTxt)
    && /still with the driver/.test(stmtTxt) && /Owed by the platform/.test(stmtTxt), stmtTxt.slice(0, 300));
  /* THE OPERATOR'S CASH-TAKEN RULE, now the statement's (it lived in the
     retired Over panel): collected + cash advanced − paid by card − handed
     in = still with the driver, each term on screen. Read against the very
     answer the page drew from, so the check is the arithmetic, not a copy. */
  const ms = await page.evaluate(async () => (await fetch('/api/driver/money-statement?person=401&period=month')).json());
  check('the cash-taken terms are each a line of the statement',
    /plus cash advanced to them/.test(stmtTxt) && /paid by card on the card machine/.test(stmtTxt)
    && /handed in at the office/.test(stmtTxt) && /still with the driver/.test(stmtTxt), stmtTxt.slice(0, 600));
  const comp = (ms.places.driver.collected || 0) + (ms.places.driver.advanced || 0)
    - (ms.places.bank.parts.card_on_cash || 0) - (ms.places.office.handed_in || 0);
  check('and they compose: collected + advanced − card − handed in = with the driver',
    Math.abs(comp - ms.places.driver.value) < 0.005, `${comp} vs ${ms.places.driver.value}`);
  check('the income for the dates chosen is on screen as Earned', new RegExp(`Net Revenue AED ${ms.earned.toLocaleString('en-US', { minimumFractionDigits: 2 })}`).test(whereTxt),
    whereTxt.slice(0, 160));
  check('cash day by day carries the advance on its day', /Advanced/i.test(await page.$eval('[data-panel="driver-money-days"]', (e) => e.innerText)));
  /* PHASE 2: the hand-in is recorded from the tab, on the one form the
     product has, already on this driver and on what they hold. */
  await page.waitForSelector('[data-panel="driver-money-handin"] .depform', { timeout: 10000 });
  const hamt = await page.$eval('[data-panel="driver-money-handin"] .depamount', (e) => e.value);
  check('Record a hand-in opens on what the driver holds', hamt === Number(ms.places.driver.value).toFixed(2), `${hamt} vs ${ms.places.driver.value}`);
  check('…on this driver, not an empty picker',
    (await page.$eval('[data-panel="driver-money-handin"] input[type="search"]', (e) => e.value)).length > 0);
  check('cash, day by day, says what it is counted from',
    /Counted from .*no starting count/.test(await page.$eval('[data-panel="driver-money-days"]', (e) => e.textContent)));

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
  check('the register heading names the window it is over (renamed Entries: "statement" is the money statement now)',
    /Entries for /.test(await page.$eval('[data-panel="driver-money-register"]',
      (e) => e.textContent)),
    (await page.$eval('[data-panel="driver-money-register"]', (e) => e.textContent)).slice(0, 80));

  /* An account not placed on a person has no money statement — a statement
     is over every account a person holds — and the panel says so rather than
     drawing an empty one (docs/WHERE-THE-MONEY-PLAN.md). */
  check('an unplaced account: Where their money is says why there is no statement',
    /not placed on a person yet/.test(await page.$eval('[data-panel="driver-money-where"]', (e) => e.innerText)));

  /* THE TWO CASH TILES. This was one tile, "Cash in hand", reading an em dash
     for every driver — correct, since no opening has been stated anywhere on
     production — while the statement below it showed AED 18,636.69 taken. Two
     questions were wearing one label. The operator drew the line: "I'm not
     talking about cash deposit. I'm talking about cash trip which is with the
     driver." */
  const tiles = await page.$$eval('[data-panel="driver-money"] .kpi',
    (ks) => ks.map((k) => k.innerText.replace(/\n/g, ' ')));
  /* THE "OVER <WINDOW>" PANEL WAS RETIRED on 2026-12-24 (WTM2a,
     docs/WHERE-THE-MONEY-PLAN.md Phase 2). The two operator requests it was
     built for are now carried by the money statement at the top of the tab,
     and asserted there, on a driver placed on a person (above): "this should
     show the amount that has come in for the date range selected as well,
     income" is Earned over the window; "cash taken should be cash trip amount
     + cash advance − cash deposited for the duration" is With the driver.
     What stays here is the positions row, which never carried a flow. */
  check('the positions row carries no lifetime cash figure',
    !tiles.some((t) => /Cash taken/i.test(t)), JSON.stringify(tiles.map((t) => t.slice(0, 26))));
  check('and still names the CASH HELD, which is a position',
    tiles.some((t) => /Cash held/i.test(t)), JSON.stringify(tiles.map((t) => t.slice(0, 26))));
  check('and says from when it is counted',
    /since he was counted on|from the last 30 days: he has no opening count/.test(tiles.find((t) => /Cash held/i.test(t)) || ''), tiles.find((t) => /Cash held/i.test(t)));
  check('the retired window panel is gone, so two flows of one window cannot disagree on one tab',
    !(await page.$('[data-panel="driver-money-window"]')));

  const stand = await page.$eval('[data-panel="driver-money"]', (e) => e.innerText);
  /* The review of 2026-12-25: these tiles are his row of the advance book, so
     the two pages cannot give one driver two exposures or two cash figures. */
  check('what they owe is the headline', /^[^\n]*\n+NET OWED/i.test(stand), stand.slice(0, 200));
  check('with the advances and the deductions in it named beside it', /advances AED [\d,.]+, deductions AED/i.test(stand), stand.slice(0, 300));
  check('and where they stand against the limit, with the way it is worked out', /EXPOSURE/i.test(stand) && /Exposure = \(Net owed \+ Cash held\) ÷ Net Revenue/.test(stand));
  check('and Net Revenue says which days it covers', /NET REVENUE, 90 DAYS/i.test(stand), stand.slice(0, 400));
  check('the cash is shown as its PARTS, not as a total to be trusted', /Cash held is .*of cash fares/.test(stand), stand.slice(0, 900));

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
  await page.waitForSelector('[data-panel="driver-money-where"] .note, [data-panel="driver-money-where"] .kpi', { timeout: 20000 });
  const w = await page.$eval('[data-panel="driver-money-where"]', (e) => e.innerText);
  check('Where their money is says not measured, with the reason', /is not measured: /.test(w), w.slice(0, 300));
  check('…and prints no Earned AED 0.00', !/(Earned|Net Revenue)\s+AED\s*0\.00/i.test(w) && !(await page.$('[data-panel="driver-money-statement"]')), w.slice(0, 300));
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
  /* Where their money is said AED 3,265 with the driver and Where they stand
     said only "nothing has ever been recorded" (review of 2026-12-25).
     REVERSION RUN: `if (book0?.rows?.[0]) stand(book0); else` taken out, 1 fails. */
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/#driver/drv-0/money`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-panel="driver-money"] .kpi, [data-panel="driver-money"] .note', { timeout: 20000 });
  const [w, s] = await page.evaluate(() => ['driver-money-where', 'driver-money'].map((k) => document.querySelector(`[data-panel="${k}"]`).innerText));
  const held = /With the driver\s+(AED [\d,.]+)/i.exec(w)?.[1];
  check('Where they stand prints the same cash as Where their money is, and that nothing is recorded as owed',
    Boolean(held) && new RegExp(`Cash held\\s+(at most )?${held}`, 'i').test(s) && /No advance or deduction is recorded for him/.test(s), `${held} | ${s.slice(0, 400)}`);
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

  check('the page says nothing has been recorded, in plain English',
    /nothing has ever been recorded against this driver/i.test(body), body.slice(0, 600));
  check('and says explicitly that this is not a balance of zero',
    /not a balance of zero/.test(body), body.slice(0, 900));
  check('naming the difference it makes — repaid is not the same as never lent',
    /all been repaid/.test(body), body.slice(0, 900));
  check('no figure is printed for them at all',
    !(await page.$('[data-panel="driver-money"] .kpis')),
    'a KPI row was rendered for a driver with no record');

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
  check('and the panel says the register carries work and no recorded money',
    /carries their work and no recorded money/.test(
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
  check('the Money tab gets its own closing sentence, not the windowed one',
    /tab === 'money'/.test(src), 'no money branch in emptyWindowNote');
  check('and that sentence says a balance is a position rather than a span',
    /What somebody owes is \s*'?\s*\+?\s*'?a POSITION/.test(src.replace(/\s+/g, ' '))
    || /a POSITION and not a figure over a span/.test(src.replace(/'\s*\+\s*'/g, '').replace(/\s+/g, ' ')),
    'the money branch does not say a balance is a position');
  /* IT GOVERNS TWO THINGS NOW, not one. The windowed panel joined the
     register when "Cash taken" moved into it, and a banner that still said
     "only the register" would be telling a reader that the Income and Cash
     taken tiles they can see changing are not governed by the dates that
     changed them. */
  check('while still crediting the window with what it does govern',
    /Where their money is, the statement, cash day by day, the windowed panel and the register of entries below are measured over those dates/
      .test(src.replace(/'\s*\+\s*'/g, '').replace(/\s+/g, ' ')), 'the money branch does not '
      + 'name both windowed surfaces');
  check('and still says which half the window does NOT move',
    /the tiles under "Where they stand" are not/
      .test(src.replace(/'\s*\+\s*'/g, '').replace(/\s+/g, ' ')));
  /* The specific wrong reading it exists to prevent, named. */
  check('naming what a reader would otherwise conclude',
    /an advance taken in June is still/.test(src));
}

await browser.close();
srv.close();
console.log(`\n${fail ? '✗' : '✓'} driver_money_tab: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

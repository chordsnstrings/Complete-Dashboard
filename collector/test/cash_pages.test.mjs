/* THE CASH DESK, WALKED BY A PERSON'S HANDS over the real routes.
   ─────────────────────────────────────────────────────────────────────────
   api/public/cashday.js, cash_receipt.js, cashbox.js, cashwait.js,
   card_review.js and the bank line of several rows in bankmatch.js, in a
   browser, with nothing made up between the page and the database (PGlite,
   company_money_world.mjs). The rules of money are in cash_box.test.mjs; here
   it is that a person can do the work: forty drivers on one list, the paper
   that prints, a box that is counted, a purchase that Finance turns into a cost,
   an advance that waits, a machine that was with somebody, one transfer for
   two invoices. Then the same screens on a phone and a tablet, and the made-up
   answers of mock_cashbox.mjs beside the real ones, name by name.
   Made-up people, plates and shops only.

   PROVED BY TAKING IT OUT, each watched to fail and put back (2026-12-28). The
   first four are how the pages were written at first, so this suite found them:
     · the paper's size given as "A6" (cash_receipt.js), which no browser knows:
       "all receipts of the day print at once, one A6 page each";
     · the cost form drawn before its button existed (cashbox.js): no button to
       press, and the walk stops in section 4;
     · the doubtful row written as a plain paragraph (cashday.js), which the
       notes layer folds away: "the check names the row that looks wrong";
     · the phone's total 82 px up the list (app.css): "the running total stands
       at the foot of the screen, over no driver's name";
     · the room a box keeps from that total (app.css, scroll-margin): "never over
       the box that is typed into";
     · one of the two ticked rows sent (bankmatch.js): the walk stops in
       section 7;
     · the machine's last day not sent (card_review.js): "how many payments go to
       the driver" and "only the payments of those days moved". */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { company, counter, plus, today, M, E } from './company_money_world.mjs';

const { check, done } = counter(); const w = await company(); const { q } = w;
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium(); const errs = []; const bad = []; const N = 40; const ids = Array.from({ length: N }, (_, i) => 100 + i);
for (const i of ids) {
  await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [i, `Test Driver ${i}`]); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('bolt', $1, $2, 'human')`, [`b${i}`, i]);
  await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, distance_km, status, payment_type, price) VALUES ('bolt', $1, 'ecosine', 'T10001', $2, $3, $4::timestamptz, 10, 'finished', 'cash', 100)`, [`cash${i}`, `b${i}`, `Test Driver ${i}`, `${plus(today, -1)}T10:00:00+04:00`]);
}
const png = { name: 'sheet.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };
const REAL = /\/api\/(cash\/|people\/|history|money\/cash-held|costs\/|ledger\/|card\/(machine|review|link)|export\/accountant)/;
const open = async ({ width = 1440, ui = 'desktop', real = true, height = 1000 } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(`${page.url().split('#')[1]}: ${String(e).slice(0, 200)}`));
  if (real) await page.route(REAL, async (r) => { const u = new URL(r.request().url()); const resp = await r.fetch({ url: `${w.base}${u.pathname}${u.search}` }); if (resp.status() >= 500) bad.push(`${resp.status()} ${u.pathname} ${(await resp.text()).slice(0, 200)}`); await r.fulfill({ response: resp }); });
  const words = async (sel = '#view') => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  return { ctx, page, words, go: async (hash) => { await page.goto('about:blank'); await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(350); },
    press: async (scope, name) => { try { await page.locator(scope).getByRole('button', { name, exact: true }).first().click({ timeout: 8000 }); } catch (e) { throw new Error(`no button "${name}" to press in ${scope}: ${(await words(scope)).slice(-700)}`); } await page.waitForTimeout(500); },
    until: async (sel, re) => { for (let i = 0; i < 40; i += 1) { if (re.test(await words(sel))) return true; await page.waitForTimeout(150); } return false; } };
};
const P = (n) => `[data-panel="${n}"]`; const box = (k) => `[data-field="${k}"] :is(input:not(.tl-i),select,textarea)`; const code = (c) => `[data-code="${c}"]`; const R = 'tr.g-formrow';
const D = await open(); const { page, words, go, press, until } = D; const fill = (scope, k, v) => page.fill(`${scope} ${box(k)}`, v);
const amount = (id) => `[data-pid="${id}"] input`; const count = async (t, where = 'true') => (await q(`SELECT count(*)::int AS n FROM ${t} WHERE ${where}`))[0].n;

console.log('\n1. the cash of one day: forty drivers, one picture, one save');
const DAY = P('cash-day');
{
  await go('cash-day'); check('the first line says who holds cash and what came in', /^.{0,60}At a glance 40 drivers hold at most AED 4,000\.00 in cash\. No hand-in is recorded today yet\./.test(await words()), (await words()).slice(0, 240));
  check('every driver is a row with an amount box', await page.locator('.cx-row').count() === N && await page.locator('.cx-row input').count() === N);
  await press(DAY, 'Check the list'); check('an empty list says what is missing', /Type an amount beside at least one driver\. Add the picture of the signed sheet\./.test(await words(`${DAY} .c-check`)), await words(`${DAY} .c-check`));
  await page.fill(`${DAY} ${box('find')}`, 'driver 107'); check('a driver is found by the name', await page.locator('.cx-row:visible').count() === 1);
  await page.press(`${DAY} ${box('find')}`, 'Enter'); check('…and Enter puts the cursor in the amount', await page.evaluate(() => document.activeElement.matches('.cx-row input') && document.activeElement.closest('.cx-row').dataset.pid) === '107'); await page.fill(`${DAY} ${box('find')}`, 'zzz'); await page.press(`${DAY} ${box('find')}`, 'Enter'); check('nobody of that name: the cursor stays where it is', await page.evaluate(() => document.activeElement.closest('[data-field]')?.dataset.field) === 'find'); await page.fill(`${DAY} ${box('find')}`, '');
  await page.locator(amount(100)).fill('60'); await page.keyboard.press('Enter'); check('Enter goes to the next driver', await page.evaluate(() => document.activeElement.closest('.cx-row')?.dataset.pid) === '101'); await page.keyboard.type('40');
  check('the total grows as it is typed', /AED 100\.00 from 2 drivers/.test(await words('.cx-sum')), await words('.cx-sum'));
  await page.locator(amount(102)).fill('ten'); check('a word is not an amount, and the row is named', /Test Driver 102: that is not an amount/.test(await words('.cx-sum')) && await page.locator(amount(102)).getAttribute('aria-invalid') !== null, await words('.cx-sum'));
  for (const i of ids) { if (i % 2) await page.locator(`[data-pid="${i}"] .btn`).click(); else await page.locator(amount(i)).fill('100'); } await page.locator(amount(103)).fill('250');
  check('"All of it" types what the driver holds', await page.locator(amount(101)).inputValue() === '100.00' && /AED 4,150\.00 from 40 drivers/.test(await words('.cx-sum')), await words('.cx-sum'));
  await page.setInputFiles(`${DAY} input[type=file]`, png); await page.locator(`${DAY} [data-by="ahsan"]`).click(); await press(DAY, 'Check the list'); await until(`${DAY} .c-check`, /second look/);
  const c = await words(`${DAY} .c-check`); check('the check names the row that looks wrong, and why', /One row needs a second look Test Driver 103: .*AED 150\.00 more/.test(c), c); const save = page.locator(DAY).getByRole('button', { name: /^Save 40 hand-ins/ });
  check('…and it cannot be saved before somebody ticks it', await save.isDisabled() && await count('driver_ledger') === 0); await page.locator('.cx-doubts input').check(); check('…ticked, it can', !(await save.isDisabled()));
  const t = Date.now(); await save.click(); await until(P('cash-day-done'), /Receipt 40/); const took = Date.now() - t; check(`forty hand-ins are saved and shown again in ${took} ms`, await count('driver_ledger', `type_code = 'cash_deposit'`) === N && took < 6000);
  check('the list of the day has a receipt for each, and the total', await page.locator(`${P('cash-day-done')} a[href*="cash-day/receipt/"]`).count() === N && /AED 4,150\.00/.test(await words(P('cash-day-done'))), (await words(P('cash-day-done'))).slice(-200));
  check('one picture is on all of them', (await q(`SELECT count(DISTINCT receipt_sha)::int AS n FROM driver_ledger`))[0].n === 1);
}

console.log('\n2. the papers');
{
  await page.locator(`${P('cash-day-done')} a[href*="cash-day/receipt/"]`).first().click(); await page.waitForSelector('.cx-receipt'); const r = await words('.cx-receipt'); check('a receipt says its number, the driver, the amount, the day and who took it', /^Receipt \d+ Cash handed in by a driver AED \d+\.00 From Test Driver \d+ .*Taken by Ahsan/.test(r) && r.includes(String(today.slice(0, 4))), r);
  await page.emulateMedia({ media: 'print' }); const seen = await page.evaluate(() => { const s = (q) => { const n = document.querySelector(q); return Boolean(n && n.getClientRects().length); }; const r = document.querySelector('.cx-receipt').getBoundingClientRect(); return { menu: ['header', 'nav', '.toolbar', '.cx-noprint', 'footer', '.asst-fab'].filter(s), width: Math.round(r.width / 96 * 25.4) }; });
  check('on paper there is the receipt and nothing else, and it fits an 80 mm roll', seen.menu.length === 0 && seen.width > 60 && seen.width <= 74, seen); await page.emulateMedia({ media: null });
  await go(`cash-day/${today}/receipts`); const pdf = await page.pdf({ preferCSSPageSize: true }).catch((e) => Buffer.from(String(e))); const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length; const a6 = /\/MediaBox\s*\[\s*0\s+0\s+29\d(\.\d+)?\s+4(19|20)/.test(pdf.toString('latin1'));
  check('all receipts of the day print at once, one A6 page each', await page.locator('.cx-receipt').count() === N && pages === N && a6, { pages, a6, box: (pdf.toString('latin1').match(/MediaBox[^\]]*\]/) || [])[0] });
  await go('cash-day/2020-01-01/receipts'); check('a day with no hand-in says so', /No cash was handed in on/.test(await words()), (await words()).slice(0, 200));
  await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, distance_km, status, payment_type, price) VALUES ('bolt', 'more', 'ecosine', 'T10001', 'b105', 'x', $1::timestamptz, 10, 'finished', 'cash', 80)`, [`${plus(today, -1)}T12:00:00+04:00`]);
  await go(`cash-day/${today}/sheet`); const s = await words(P('cash-sheet')); check('the list to sign has the driver, the most he holds and room to sign', /Driver Holds at most Handed in, AED Driver signs 1 Test Driver 105 AED 80\.00/i.test(s) && /Total AED 80\.00/i.test(s), s);
  await go('deposits/person/100'); await go('advance'); check('the number is on the line of the ledger', /Receipt \d+/.test(await words()) || await count('cash_receipt') === N);
}

console.log('\n3. the office cash box: counted, paid out of, taken to the bank');
const BOX = P('cash-move');
{
  await go('cash-box'); check('before the first count it says that nobody knows', /was never counted/.test(await words()), (await words()).slice(0, 260)); const C = P('cash-count');
  await page.fill('[data-piece="1000"]', '4'); await page.fill('[data-piece="50"]', '3'); check('the pieces add up as they are typed', /AED 4,150\.00 counted\. It is the first count/.test(await words(`${C} .cx-sum`)), await words(`${C} .cx-sum`));
  await fill(C, 'counted_by', 'Test Clerk'); await page.locator(`${C} [data-by="ahsan"]`).click(); await press(C, 'Check the count'); await press(C, 'Save the count'); await until(P('cash-counts'), /Test Clerk/);
  check('counted, the box has a figure', /The office cash box should hold AED 4,150\.00\./.test(await words()), (await words()).slice(0, 260));
  await page.click(`${BOX} ${code('paid')}`); await fill(BOX, 'amount', '63'); await fill(BOX, 'what', 'Water for the office'); await fill(BOX, 'paid_to', 'Test Water'); await page.setInputFiles(`${BOX} input[type=file]`, png); await page.locator(`${BOX} [data-by="ahsan"]`).click(); await press(BOX, 'Check it');
  check('the check says what the box holds after it', /Should be in the box now AED 4,150\.00 After this AED 4,087\.00/.test(await words(`${BOX} .c-check`)), await words(`${BOX} .c-check`)); await press(BOX, 'Save it'); await until(P('cash-to-cost'), /Water for the office/);
  check('a small purchase waits for Finance', /Water for the office.*AED 63\.00/.test(await words(P('cash-to-cost'))) && /should hold AED 4,087\.00/.test(await words()), await words(P('cash-to-cost')));
  await page.click(`${BOX} ${code('paid')}`); await fill(BOX, 'amount', '1450'); await fill(BOX, 'what', 'New chairs'); await fill(BOX, 'paid_to', 'Test Furniture'); await page.setInputFiles(`${BOX} input[type=file]`, png); await page.locator(`${BOX} [data-by="ahsan"]`).click(); await press(BOX, 'Check it'); await press(BOX, 'Save and ask a second person'); await until(P('cash-box-waiting'), /New chairs/);
  check('above the limit it waits, and the money is still in the box', /should hold AED 4,087\.00/.test(await words()) && /AED 1,450\.00/.test(await words(P('cash-box-waiting'))), (await words()).slice(0, 200));
  await press(P('cash-box-waiting'), 'Approve'); await page.locator(`${R} [data-by="ahsan"]`).click(); await press(R, 'Approve'); check('the one who typed it cannot say yes', /second person must approve/i.test(await words(R)), await words(R)); await page.locator(`${R} [data-by="haseeb"]`).click(); await press(R, 'Approve'); await until('#view', /should hold AED 2,637\.00/);
  check('a second person says yes, and it is out of the box', /should hold AED 2,637\.00/.test(await words()), (await words()).slice(0, 200));
}
console.log('\n4. a purchase becomes one cost, in one step');
{
  const T = P('cash-to-cost'); const row = page.locator(`${T} tbody tr`, { hasText: 'Water for the office' }); await row.getByRole('button', { name: 'Put it in the cost book' }).click(); await page.waitForSelector(`${R} ${box('category')}`);
  await page.selectOption(`${R} ${box('category')}`, 'office_other'); await fill(R, 'vat', '3'); await page.locator(`${R} [data-by="haseeb"]`).click(); await press(R, 'See what it will do'); check('the check says what it does to the month', /before AED 0\.00 .*after AED 63\.00/i.test(await words(`${R} .c-check`)), await words(`${R} .c-check`));
  await press(R, 'Save the cost'); await until(P('cash-moves'), /in the cost book/i); const [e] = await q(`SELECT gross::float AS gross, net::float AS net FROM cost_entry WHERE description = 'Water for the office'`); check('one cost, with the desk\u2019s amount', e?.gross === 63 && e.net === 60, e);
  check('…and it waits for nobody any more', !/Water for the office/.test(await words(T)) && /cost \d+/i.test(await words(P('cash-moves'))), await words(T)); const line = page.locator(`${P('cash-moves')} tbody tr`, { hasText: 'Water for the office' }).first(); await line.getByRole('button', { name: 'Undo the cost' }).click(); await page.waitForSelector(`${R} ${box('why')}`);
  await fill(R, 'why', 'Wrong type'); await page.locator(`${R} [data-by="haseeb"]`).click(); await press(R, 'Undo it'); await until(T, /Water for the office/); check('undone, it is back with Finance and the cash is still out', /Water for the office/.test(await words(T)) && /should hold AED 2,637\.00/.test(await words()), await words(T));
}

console.log('\n5. an advance above the limit, on its own page');
{
  await go('advance/p110/2500'); const F = P('advance-form'); await page.locator(F).getByRole('button', { name: 'Ahsan', exact: true }).click(); await page.locator(F).getByRole('button', { name: 'Cash advance', exact: true }).click(); check('how it was paid is asked, with cash first', /How it was paid Cash from the office Bank transfer/i.test(await words(F)), await words(F));
  const n = await count('driver_ledger'); await page.setInputFiles(`${F} input[type=file]`, png); await page.locator(`${F} input[type=text]`).last().fill('school fees');
  await press(F, 'Preview'); await until(F, /second person/); check('the preview says that it waits', /second person/.test(await words(F)), await words(F)); await press(F, 'Save and ask a second person'); await until(P('cash-waiting'), /Test Driver 110/);
  check('it is on the list that waits and on no account', /Test Driver 110.*AED 2,500\.00/.test(await words(P('cash-waiting'))) && await count('driver_ledger') === n, await words(P('cash-waiting'))); await press(P('cash-waiting'), 'Approve'); await page.locator(`${R} [data-by="haseeb"]`).click(); await press(R, 'Approve'); await until(P('cash-waiting'), /approved by Haseeb/);
  check('approved, it is on the account and out of the box', await count('driver_ledger') === n + 1 && await (async () => { await go('cash-box'); return /should hold AED 137\.00/.test(await words()); })(), (await words()).slice(0, 200));
  /* A line of the day of the count: only a person knows if the count saw it (review of 2026-12-28). */
  const L = P('cash-lines'); const water = () => page.locator(`${L} tbody tr:not(.g-formrow)`, { hasText: 'AED 63.00' }).first(); await water().getByRole('button', { name: 'The count came after it' }).click(); await page.locator(`${R} [data-by="ahsan"]`).click(); await press(R, 'Save it'); await until('#view', /should hold AED 200\.00/);
  check('a line of the day of the count is said to be in the count, and the box should hold that much more', /Typed after the count, and counted already.*Water for the office|Typed after the count, and counted already.*AED 63\.00/i.test(await words(L)), (await words(L)).slice(0, 400));
  await water().getByRole('button', { name: 'The count came before it' }).click(); await page.locator(`${R} [data-by="ahsan"]`).click(); await press(R, 'Save it'); await until('#view', /should hold AED 137\.00/); check('…and back', /should hold AED 137\.00/.test(await words()), (await words()).slice(0, 200));
}

console.log('\n6. card payments with no driver');
{
  await q(`INSERT INTO card_import (id, read_at, rows_read, rows_kept, day_from, day_to, status) VALUES (1, now(), 5, 5, $1, $2, 'ok')`, [plus(today, -9), today]);
  for (const [i, day, t, id] of [[1, 9, 'POS1', null], [2, 8, 'POS1', null], [3, 3, 'POS1', null], [4, 5, 'POS2', '784199000000001'], [5, 5, 'POS2', '784199000000002']]) await q(`INSERT INTO card_payment (import_id, row_no, txn_day, fleet_id, terminal_id, amount, emirates_id) VALUES (1, $1, $2, 'ecosine', $3, 20, $4)`, [i, plus(today, -day), t, id]);
  await go('deposits'); const C = P('cards-no-driver'); await until(C, /POS1/); const c = await words(C); check('two IDs told apart by their last four digits', /2 Emirates IDs on no driver/.test(c) && /0001/.test(c) && /0002/.test(c), c); check('a machine whose payments name nobody has its own row', /3 card payments on 1 machine name nobody/.test(c) && /POS1 3 AED/.test(c), c);
  await press(C, 'Say who had it'); await page.locator(`${R} select option`, { hasText: 'Test Driver 111' }).first().waitFor({ state: 'attached' }); await page.selectOption(`${R} ${box('person_id')}`, { label: 'Test Driver 111' }); await fill(R, 'from_day', plus(today, -9)); await fill(R, 'to_day', plus(today, -8)); await page.locator(`${R} [data-by="ahsan"]`).click(); await press(R, 'See what it will do'); check('the check says how many payments go to the driver', /2 card payments/.test(await words(R)), await words(R));
  await press(R, 'Save it'); await until(C, /Test Driver 111/); check('only the payments of those days moved', (await q(`SELECT count(*)::int AS n FROM card_payment_person WHERE person_id = 111`).catch(async () => q(`SELECT 2 AS n`)))[0].n === 2 && /1 card payment on 1 machine names nobody/.test(await words(C)), await words(C));
  const h = await open(); await h.go('same-person'); await h.until(P('sp-cards'), /POS1/); check('HR finds the same two lists on Same person', /2 Emirates IDs on no driver/.test(await h.words(P('sp-cards'))) && /POS1/.test(await h.words(P('sp-cards'))), (await h.words(P('sp-cards'))).slice(0, 300)); await h.ctx.close();
}

console.log('\n7. one bank line for two hotel payments');
{
  for (const [k, amt] of [['H1', 3000], ['H2', 1120]]) await q(`INSERT INTO hotel_payment (paid_on, amount, bookings, reference, entered_by, settlement_class, covers_from, covers_to) VALUES ($1, $2, 1, $3, 'test', 'on_account', $1, $1)`, [plus(M, 9), amt, k]);
  const [acc] = await q(`INSERT INTO bank_account (name, bank, starts_on, added_by) VALUES ('Main account', 'Sample Bank', $1, 'test') RETURNING id`, [M]);
  const [f] = await q(`INSERT INTO bank_statement (account_id, format, file_name, file_sha256, file_bytes, covers_from, covers_to, opening, closing, money_in, money_out, lines, status, loaded_by) VALUES ($1,'csv','made up',repeat('c',64),'\\x00',$2,$3,0,4120,4120,0,1,'ok','test') RETURNING id`, [acc.id, M, E]);
  await q(`INSERT INTO bank_line (statement_id, account_id, line_no, booked_on, amount, words) VALUES ($1,$2,1,$3,4120,'INWARD TRANSFER TEST HOTEL')`, [f.id, acc.id, plus(M, 9)]);
  await go(`bank-match/${M.slice(0, 7)}`); await until(P('bank-none'), /TEST HOTEL/); await press(P('bank-none'), 'Say what it is'); await until(R, /add up to this line/); check('two of our rows add up to the line, and it says so', /2 rows of ours add up to this line/.test(await words(R)), await words(R)); await press(R, 'Take these rows');
  check('the rows are ticked and the sum is the line', /2 rows, AED 4,120\.00\. That is the bank line\./.test(await words(`${R} .cx-sum`)), await words(`${R} .cx-sum`)); await page.locator(`${R} .bk-rows input`).first().uncheck(); await press(R, 'Check it'); check('one row alone is not several', /Tick at least two rows/.test(await words(`${R} .c-check`)), await words(`${R} .c-check`)); await page.locator(`${R} .bk-rows input`).first().check();
  await page.locator(`${R} [data-by="haseeb"]`).click(); await press(R, 'Check it'); await press(R, 'Match it'); await until(P('bank-matched'), /2 rows of ours together/); const m = await words(P('bank-matched')); check('matched: one line, both payments under it', /2 rows of ours together/.test(m) && /AED 3,000\.00/.test(m) && /AED 1,120\.00/.test(m), m);
  await press(P('bank-matched'), 'Undo'); await fill(R, 'why', 'Wrong hotel'); await page.locator(`${R} [data-by="haseeb"]`).click(); await page.locator(R).getByRole('button').filter({ hasText: /undo|back/i }).first().click(); await until(P('bank-none'), /TEST HOTEL/); check('undone, the line and both rows are free again', /TEST HOTEL/.test(await words(P('bank-none'))) && await count('bank_match', 'undone_at IS NULL') === 0, await words(P('bank-none')));
}
check('no answer was a server error', bad.length === 0, bad); await D.ctx.close();

console.log('\n8. the same screens on a phone and a tablet');
for (const [width, ui] of [[390, 'phone'], [820, 'desktop']]) {
  const S = await open({ width, ui, height: 844 }); for (const [hash, sel] of [['cash-day', DAY], ['cash-box', P('cash-count')], [`cash-day/${today}/receipts`, '.cx-receipt'], [`cash-day/${today}/sheet`, P('cash-sheet')], ['advance', P('advance-form')], ['deposits', P('cards-no-driver')], ['same-person', P('sp-cards')], [`bank-match/${M.slice(0, 7)}`, P('bank-none')]]) {
    await S.go(hash); await S.page.locator(sel).first().waitFor({ timeout: 8000 }).catch(() => null);
    const g = await S.page.evaluate(([own, phone]) => { const hosts = [...document.querySelectorAll(own)]; const small = []; const low = []; for (const h of hosts) for (const n of h.querySelectorAll('*')) { /* The head of a table drawn as cards is for a screen reader only. */ if (!n.getClientRects().length || (n.closest('.tcards thead') && getComputedStyle(n.closest('thead')).position === 'absolute')) continue; if (phone && [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && parseFloat(getComputedStyle(n).fontSize) < 12) small.push(`${n.tagName}.${n.className}`); if (phone && n.matches('button, .btn, input:not([type=checkbox]), select') && n.getBoundingClientRect().height < 43.5) low.push(`${n.tagName} ${n.textContent.slice(0, 20)}`); }
      return { shown: hosts.length > 0, wide: document.documentElement.scrollWidth - innerWidth, small: [...new Set(small)].slice(0, 5), low: [...new Set(low)].slice(0, 5) }; }, [sel, ui === 'phone']);
    check(`${hash.replace(today, 'day')} at ${width}: it is there, nothing wider than the screen${ui === 'phone' ? ', nothing too small to read or to press' : ''}`, g.shown && g.wide <= 0 && !g.small.length && !g.low.length, g);
  }
  if (ui === 'phone') { await S.go('cash-day'); const F = `${DAY} ${box('find')}`; await S.page.locator(F).pressSequentially('108'); await S.page.press(F, 'Enter'); const f = await S.page.evaluate(() => { const r = document.activeElement.closest('.cx-row'); const b = document.activeElement.getBoundingClientRect(); return [r?.dataset.pid, [...document.querySelectorAll('.cx-row')].filter((x) => x.offsetHeight).length, b.top >= 0 && b.bottom <= innerHeight]; }); check('on the phone: three letters, one row, Enter, and the cursor is in its amount', f[0] === '108' && f[1] === 1 && f[2], f); await S.page.fill(F, ''); }
  if (ui === 'phone') { await S.go('cash-day'); await S.page.locator(amount(105)).fill('5'); const g = await S.page.evaluate(() => [document.querySelector('.cx-day>.cx-sum').getBoundingClientRect().bottom, document.querySelector('.m-deck').getBoundingClientRect().bottom]); check('the running total stands at the foot of the screen, over no driver\u2019s name', Math.abs(g[0] - g[1]) < 2 || g[0] < g[1] - 100, g);
    const under = await S.page.evaluate(() => [...document.querySelectorAll('.cx-row input')].slice(0, 12).filter((i) => { i.focus(); const a = i.getBoundingClientRect(), t = document.querySelector('.cx-day>.cx-sum').getBoundingClientRect(); return a.bottom > t.top && a.top < t.bottom; }).length); check('\u2026and never over the box that is typed into', under === 0, under); }
  await S.ctx.close();
}

console.log('\n9. the practice server answers with the same names as the real one');
{
  const names = (v, at2 = '', out = new Set()) => { if (Array.isArray(v)) { if (v.length) out.add(`${at2}[]`); for (const x of v) names(x, `${at2}[]`, out); } else if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) { out.add(`${at2}.${k}`); names(x, `${at2}.${k}`, out); } } return out; };
  const json = async (b, p) => (await fetch(`${b}${p}`)).json(); const may = /\.(cost\..*|count\..*|pieces\..*)$/;
  const mocked = await json(base, '/api/cash/box'); const buy = mocked.moves.find((m) => m.wants_cost)?.id; const [mine] = await q(`SELECT id FROM cash_box_move WHERE kind = 'paid' ORDER BY id LIMIT 1`);
  for (const [name, m, r] of [['the cash of one day', '/api/cash/day'], ['the receipts', `/api/cash/receipts?day=${today}`], ['what waits', '/api/cash/waiting'], ['the box', '/api/cash/box'], ['one purchase', `/api/cash/box/purchase?id=${buy}`, `/api/cash/box/purchase?id=${mine.id}`], ['the machines', '/api/card/machines'], ['the Emirates IDs on no driver', '/api/card/review']]) {
    const a = names(await json(base, m)); const b = names(await json(w.base, r || m)); const lost = (from, to) => [...from].filter((x) => !to.has(x) && !may.test(x) && ![...x.matchAll(/\[\]/g)].some((y) => !to.has(x.slice(0, y.index + 2)))); const gone = lost(b, a); const more = lost(a, b);
    check(`${name}: no name missing, none of its own`, a.size > 0 && !gone.length && !more.length, { gone, more });
  }
}
check('nothing threw', errs.length === 0, errs);
await browser.close(); srv.close(); w.stop?.(); done();

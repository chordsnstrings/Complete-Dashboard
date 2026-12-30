/* THE COST BOOK'S PAGES in the browser (recordcost.js, monthlytotals.js,
   salikstatement.js, missing.js, cost_ui.js, and the lines below Gross Profit
   on income.js; docs/MASTER-PLAN.md Stage 3), against mockapi.mjs and its
   made-up cost book (mock_costs.mjs). The money rules themselves are proved on
   a real database in cost_book.test.mjs and salik_statement.test.mjs. Here:
     · no Save button exists until the server said what saving does, and a box
       changed afterwards takes the button away again;
     · a likely second bill is asked about, not refused; a cost above the limit
       waits, and the person who entered it cannot approve it;
     · the two totals bring Gross Profit onto the Income Statement for a whole
       month once a second person approved them, and never before;
     · a Salik file is read by confirmed columns, and refused when its lines do
       not come to the typed total;
     · a gap closes by an entry or a reason, a month with gaps cannot be
       closed, a closed month offers the next one, reopening asks why;
     · a role that may not record is offered no form and no button;
     · nothing is wider than a 390 px phone, in both builds.

   PROVED BY TAKING THE CHANGE OUT (2026-12-25), each seen failing here:
   cost_ui.js clearing the check on a changed box; its duplicate button; the
   canDo() gates of recordcost.js; and the whole-month line of income.js.
   SHOTS=<dir> writes screenshots there. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium, pressed } from './browser.mjs';
import { dubaiDay } from '../api/public/tz.js';
import { monthOf, monthEnd, monthName } from '../api/period_lock.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`; const SHOTS = process.env.SHOTS || null;
const THIS = monthOf(dubaiDay()); const M = monthOf(new Date(Date.parse(`${THIS}T12:00:00Z`) - 864e5).toISOString().slice(0, 10)); const LAST = monthEnd(M);
const api = async (p) => (await fetch(base + p)).json();
const browser = await launchChromium(); const errs = [];
const CLASSES = ['ID', 'CT', 'EARN', 'COND', 'ACCUSE', 'REV', 'BK', 'LOC', 'VEH', 'SYS', 'HR', 'CASH', 'GAR', 'COST', 'PAY'];
const meAs = (caps) => { const lv = Object.fromEntries(CLASSES.map((c) => [c, 'F'])); return { mode: 'open', fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], now: new Date().toISOString(), signedIn: true, kind: 'user',
  user: { id: 41, email: 'test.auditor@example.test', name: 'Test Auditor', prefs: {}, totp: false }, restricted: null, mfaRequired: false, owner: false, preview: null, roles: ['AUD'], grants: [], teams: [],
  access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps, capsAny: caps, scope: ['ecosine', 'egari'], allScope: true, preview: null }, stepupFresh: true }; };
async function open(hash, { me = null, w = 1440, ui = 'desktop' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 1000 }, ...(ui === 'phone' ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(`${hash}: ${String(e).slice(0, 200)}`));
  if (me) await page.route('**/api/auth/me*', (r) => r.fulfill({ json: me }));
  await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForSelector('[data-panel]', { timeout: 20000 }); await page.waitForTimeout(400);
  return { page, close: () => ctx.close() };
}
const P = (k) => `[data-panel="${k}"]`; const box = (k) => `[data-field="${k}"] :is(input:not(.tl-i),select,textarea)`;
const words = async (page, sel) => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
const settle = (page) => page.waitForTimeout(700);
const press = async (page, scope, name) => { await pressed(page.locator(scope).getByRole('button', { name, exact: true }).first()); await settle(page); };
const has = (page, scope, name) => page.locator(scope).getByRole('button', { name, exact: true }).first().isVisible().catch(() => false);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
/* A made-up statement: three crossings and one top-up that is not one. */
const CSV = (amount) => ['Transaction Date,Transaction Time,Toll Gate,Plate,Amount(AED),Transaction Type',
  `${M.slice(0, 8)}14,08:01:00,Gate A,X10001,${amount},Trip`, `${M.slice(0, 8)}15,09:30:00,Gate B,X10002,4.00,Trip`, `${M.slice(0, 8)}16,21:10:00,Gate A,X10001,6.00,Trip`].join('\n');

console.log('a cost, one at a time');
{
  const { page, close } = await open('record-cost'); const F = P('record-cost');
  const top = await words(page, '#view');
  check('the limit is a figure, and what waits is counted', /AED 1,000\.00/.test(top) && !/no limit is set/.test(top) && /Waiting for a second person 2 /.test(top), top.slice(0, 400));
  check('work the garage records is sent to the garage', /garage visit/.test(await words(page, F)) && await page.locator(`${F} a[href*="garage"]`).count() > 0);
  check('no tyres in the list of types, and rent is', await page.evaluate(() => { const o = [...document.querySelectorAll('[data-field="category"] option')].map((x) => x.textContent); return o.includes('Office rent') && !o.includes('Tyres') && !o.includes('Charging'); }));
  check('there is no Save button before the check', !(await has(page, F, 'Save the cost')));
  await press(page, F, 'See what it will do');
  const miss = await words(page, `${F} .c-check`); check('an empty form says every box it needs', /Choose the type of cost/.test(miss) && /Type the amount/.test(miss) && /Say who is recording this/.test(miss), miss);
  await page.selectOption(box('category'), 'traffic_fine'); await page.fill(box('net'), '600');
  check('a kind with no VAT asks for none', !(await page.locator(box('vat')).isVisible()));
  await page.fill(box('plate'), 'X10005'); await page.fill(box('bill_date'), `${M.slice(0, 8)}10`); await page.fill(box('description'), 'Parking on a yellow line'); await page.fill(box('no-proof'), 'Seen on the police site');
  await page.locator(F).getByRole('button', { name: 'Somebody pays a part', exact: true }).click(); await settle(page);
  check('who had the car is suggested, from its bookings', /Only one driver took bookings/.test(await words(page, F)) && await page.inputValue(box('part-person')) === '1', await page.inputValue(box('part-person')));
  await page.fill(box('part-driver'), '600'); await page.fill(box('part-why'), 'He parked there');
  await page.locator(F).getByRole('button', { name: 'Haseeb', exact: true }).click(); await press(page, F, 'See what it will do');
  const ask = await words(page, `${F} .c-check`); check('the same amount for the same car that day is asked about, naming the other one', /already recorded once: Traffic fine, entered by Ahsan/.test(ask) && await has(page, F, 'Yes, it is a second bill'), ask);
  await press(page, F, 'Yes, it is a second bill');
  const seen = await words(page, `${F} .c-check`); check('the check says what saving will do, before and after', /What saving this will do/.test(seen) && /before AED 600\.00/.test(seen) && /after AED 1,200\.00/.test(seen) && /You said it is a real one/.test(seen), seen);
  await shot(page, 'cost-checked');
  check('nothing was saved by looking', (await api(`/api/costs/entries?month=${M}`)).entries.filter((e) => e.category === 'traffic_fine').length === 1);
  check('now there is a Save button', await has(page, F, 'Save the cost'));
  await page.fill(box('net'), '640');
  check('a changed amount takes it away', !(await has(page, F, 'Save the cost')) && await words(page, `${F} .c-check`) === '');
  await page.fill(box('part-driver'), '640'); await press(page, F, 'See what it will do'); await press(page, F, 'Save the cost');
  const after = await words(page, '#view'); check('saved: the page says it, in the server\u2019s words', /AED 640\.00 with VAT for X10005/.test(after), after.slice(0, 500));
  check('and one more part waits for a decision', (await api(`/api/costs/missing?month=${M}`)).to_decide.length === 2);
  await close();
}
{
  const { page, close } = await open(`record-cost?month=${M}`); const W = P('cost-waiting'); const R = 'tr.g-formrow';
  const row = page.locator(`${W} tr`, { hasText: 'Car insurance' });
  await row.getByRole('button', { name: 'Approve', exact: true }).click(); await page.locator(R).getByRole('button', { name: 'Haseeb', exact: true }).click(); await press(page, R, 'Approve');
  check('the person who entered it cannot approve it', /somebody else must approve it/.test(await words(page, R)), await words(page, R));
  await page.locator(R).getByRole('button', { name: 'Ahsan', exact: true }).click(); await press(page, R, 'Approve');
  check('another person can, and it leaves the waiting list', !/Car insurance/.test(await words(page, W)) && /Car insurance is approved/.test(await words(page, '#view')), await words(page, W));
  const L = P('cost-list'); await page.locator(`${L} tr`, { hasText: 'Office rent' }).getByRole('button', { name: 'Undo', exact: true }).click(); await press(page, R, 'Undo it');
  check('undoing asks why', /Say why, in a few words/.test(await words(page, R)));
  await page.fill(`${R} ${box('why')}`, 'Paid twice'); await page.locator(R).getByRole('button', { name: 'Ahsan', exact: true }).click(); await press(page, R, 'Undo it');
  const list = await words(page, L); check('both lines stay, with the reason', /undone/.test(list) && /−AED 9,450\.00/.test(list) && /Paid twice/.test(list), list.slice(0, 600));
  await shot(page, 'cost-list'); await close();
}

console.log('the two totals, and Gross Profit');
{
  const inc = `income?from=${M}&to=${LAST}`;
  const before = await open(inc); const c0 = await words(before.page, P('income-cost'));
  check('before: no Gross Profit, and the way to what is missing', /Gross Profit — /.test(c0) && await before.page.locator(`${P('income-cost')} a[href*="missing?month=${M}"]`).count() === 1, c0.slice(-400));
  check('a whole month is not told it is not one', !/not whole months/.test(c0)); await before.close();
  const { page, close } = await open(`monthly-totals?month=${M}`); const F = P('monthly-totals');
  check('Egari\u2019s pay is in and waits, so it has no box', /Egari: AED 81,200\.00 is in for 41 people, by Haseeb\. It waits for a second person/.test(await words(page, F)) && await page.locator(box('pay-egari')).count() === 0, await words(page, F));
  await page.fill(box('pay-ecosine'), '163,400'); await page.fill(box('salik-ecosine'), '900'); await page.fill(box('salik-egari'), '800'); await page.fill(box('no-proof'), 'The statement is on paper'); await page.locator(F).getByRole('button', { name: 'Haseeb', exact: true }).click(); await press(page, F, 'See what it will do');
  check('how many people is asked for', /Ecosine: type how many people the pay covers/.test(await words(page, `${F} .c-check`)));
  await page.fill(box('people-ecosine'), '82'); await press(page, F, 'See what it will do'); const seen = await words(page, `${F} .c-check`);
  check('the check shows the three lines after, and who must approve', /Cost of Revenue, .* after/.test(seen) && /Salik paid −AED 1,700\.00|Salik paid AED 1,700\.00/.test(seen) && /Driver pay always needs a second person/.test(seen), seen);
  await shot(page, 'totals-checked'); await press(page, F, 'Save and send for approval');
  const mid = await open(inc); check('entered is not approved: still no Gross Profit', /Gross Profit — /.test(await words(mid.page, P('income-cost')))); await mid.close();
  const L = P('monthly-list');
  for (let i = 0; i < 2; i += 1) { await page.locator(L).getByRole('button', { name: 'Approve', exact: true }).first().click(); await page.locator('tr.g-formrow').getByRole('button', { name: 'Ahsan', exact: true }).click(); await press(page, 'tr.g-formrow', 'Approve'); }
  check('approved: nothing is missing for Gross Profit', /Nothing\./.test(await words(page, P('monthly-needs'))), await words(page, P('monthly-needs'))); await close();
  const done = await open(inc); const c1 = await words(done.page, P('income-cost')); const o1 = await words(done.page, P('income-operating'));
  check('Gross Profit is a figure, with its margin, and "at least" because charging is at most', /Gross Profit at least AED [\d,]+\.\d\d Gross Margin/.test(c1), c1.slice(-300));
  check('Operating Profit still waits, and says so line by line', /Operating Profit — /.test(o1) && /Less Card and bank fees at least −AED 1,204\.35/.test(o1) && /Incomplete, \d missing/.test(o1), o1);
  await shot(done.page, 'income'); await done.close();
  const part = await open(`income?from=${M}&to=${M.slice(0, 8)}15`); check('dates that are not whole months say so, and offer the month', /not whole months/.test(await words(part.page, P('income-cost'))) && await part.page.locator(`${P('income-cost')} a[href*="to=${LAST}"]`).count() === 1, await words(part.page, P('income-cost'))); await part.close();
}

console.log('a Salik statement');
{
  const { page, close } = await open('salik-statement'); const F = P('salik-load');
  check('Salik’s own files go in one box, and any other file under it', /The files/i.test(await words(page, F)) && /Another kind of file/.test(await words(page, F)), await words(page, F));
  await page.locator(`${F} details.f-other > summary`).click();
  await page.locator(F).getByRole('button', { name: 'Haseeb', exact: true }).click();
  await page.setInputFiles(box('file'), { name: 'test-statement.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV('4.00')) }); await settle(page);
  check('the file\u2019s own lines are shown, with a column chosen for each', /Gate B/.test(await words(page, F)) && await page.inputValue(box('col-amount')) === '4' && await page.inputValue(box('col-gate')) === '2', await words(page, F));
  await press(page, F, 'Read the file'); check('what it holds, before any total', /Crossings 3/.test(await words(page, F)) && /They come to AED 14\.00/.test(await words(page, F)), await words(page, F));
  await page.fill(box('stated_total'), '15'); await page.fill(box('account'), 'TEST-1'); await page.selectOption(box('fleet_id'), 'ecosine'); await page.fill(box('covers_to'), LAST); await press(page, F, 'See what it will do');
  const bad = await words(page, `${F} .c-check`); check('a total that is not the lines\u2019 total is refused, with both', /come to AED 14\.00 and the statement says AED 15\.00/.test(bad) && !(await has(page, F, 'Save the statement')), bad);
  await page.fill(box('stated_total'), '14'); await press(page, F, 'See what it will do'); check('the right one can be saved', /3 crossings for Ecosine/.test(await words(page, `${F} .c-check`))); await shot(page, 'salik-checked'); await press(page, F, 'Save the statement');
  check('it is in the list', /test-statement\.csv/.test(await words(page, P('salik-list'))));
  await page.locator(`${F} details.f-other > summary`).click(); await page.locator(P('salik-load')).getByRole('button', { name: 'Haseeb', exact: true }).click(); await page.setInputFiles(box('file'), { name: 'again.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV('4.00')) }); await settle(page);
  check('the same bytes under another name are refused', /This same file was loaded before/.test(await words(page, P('salik-load'))), await words(page, P('salik-load'))); await close();
}

console.log('what is missing, and closing the month');
{
  const { page, close } = await open(`missing?month=${M}`); let d = await api(`/api/costs/missing?month=${M}`); const O = P('missing-operating');
  check('the sentence is about the month', new RegExp(`${monthName(M)}\u2019s Gross Profit has everything it needs`).test(await words(page, '#view')), (await words(page, '#view')).slice(0, 400));
  check('every gap is a row, with whose job it is', await page.locator(`${O} tbody tr`).count() === d.operating.length && d.operating.length > 0);
  check('Record it opens the form on that kind and that month', await page.locator(`${O} a[href*="record-cost?type=office_staff&month=${M}"]`).count() === 1, await page.locator(`${O} a.g-act`).first().getAttribute('href'));
  /* A gap about how a car is held is closed on Record > Car file, on that car
     (Stage 7). REVERSION (run): without missing.js's record-car lines the
     button carries the month and no plate, and this fails. */
  check('how a car is held: Record it opens that car\'s own form', await page.locator(`${O} a[href*="record-car?plate=X10003&do=holding"]`).count() === 1, await page.locator(`${O} a[href*="record-car"]`).first().getAttribute('href').catch(() => 'none'));
  check('no Close button while something is missing, and it says how much', !(await has(page, P('missing-close'), `Close ${monthName(M)}`)) && new RegExp(`${d.operating.length} things are still missing`).test(await words(page, P('missing-close'))), await words(page, P('missing-close')));
  /* One person used to close the month here. It is closed on Month close now,
     by two (Stage 9), and this page says where it stands and leads there. */
  check('it says how much is missing, and leads to Month close', new RegExp(`${d.operating.length} things are still missing`).test(await words(page, P('missing-close'))) && !(await has(page, P('missing-close'), `Close ${monthName(M)}`)) && await page.locator(`${P('missing-close')} a[href*="month-close"]`).count() === 1, await words(page, P('missing-close')));
  await shot(page, 'missing');
  for (let k = 0; k < 12 && d.operating.length; k += 1) {
    await page.locator(O).getByRole('button', { name: 'Set aside', exact: true }).first().click(); const R = 'tr.g-formrow';
    if (!k) { await press(page, R, 'Set it aside'); check('setting aside asks why and who', /Say why, in a few words\. Say who/.test(await words(page, R)), await words(page, R)); }
    await page.fill(`${R} ${box('why')}`, 'Not this month'); await page.locator(R).getByRole('button', { name: 'Ahsan', exact: true }).click(); await press(page, R, 'Set it aside'); d = await api(`/api/costs/missing?month=${M}`);
  }
  check('set aside: each is kept with its reason and the name', /“Not this month”, Ahsan on/.test(await words(page, P('missing-aside'))) && !d.operating.length, JSON.stringify(d.operating.map((o) => o.text)));
  const post = (path, body, by) => fetch(`${base}/api/costs/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, dry_run: false, ...body }) }).then((r) => r.json()); const mc = await open(`month-close/${M.slice(0, 7)}`);
  for (const c of (await api(`/api/costs/month?month=${M}`)).checks.filter((x) => x.state === 'open' && x.may_leave)) await post('month/leave', { month: M, check: c.key, who: 'Test Person', why: 'made up' }, 'ahsan');
  /* A sale whose price waits keeps the month open: it is part of the profit. */
  const sw = await api(`/api/cars/sales?from=${M}&to=${LAST}`); const cr = (await api(`/api/costs/month?month=${M}`)).checks.find((x) => x.key === 'cars'); check('a car sale that waits keeps the month open', sw.waiting.length === 1 && cr.state === 'open' && /waits for a second person/.test(cr.says), cr);
  await fetch(`${base}/api/cars/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'hossam', dry_run: false, end_id: sw.waiting[0].id }) });
  await mc.page.reload({ waitUntil: 'networkidle' }); await mc.page.waitForSelector(P('close-do')); await mc.page.waitForTimeout(400); const D = P('close-do'); await press(mc.page, D, `${monthName(M)} is ready to close`); await press(mc.page, D, 'Ahsan'); await press(mc.page, D, 'Yes, ask for it'); await press(mc.page, D, `Close ${monthName(M)}`); await press(mc.page, D, 'Hossam'); await press(mc.page, D, 'Yes, close it');
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector(P('missing-close')); await page.waitForTimeout(400);
  check('closed, and the page says by whom', /closed: Hossam closed it on/.test(await words(page, P('missing-close'))), await words(page, P('missing-close')));
  const op = await open(`income?from=${M}&to=${LAST}`); check('and Operating Profit is a figure', /Operating Profit (?:at least )?AED [\d,]+\.\d\d .*Operating Margin .*EBITDA (?:at least )?AED [\d,]+\.\d\d/.test(await words(op.page, P('income-operating'))), await words(op.page, P('income-operating'))); await op.close();
  const c = await open('record-cost'); const F = P('record-cost'); await c.page.selectOption(box('category'), 'office_other'); await c.page.fill(box('bill_date'), LAST); await c.page.fill(box('net'), '50'); await c.page.fill(box('vat'), '0'); await c.page.fill(box('description'), 'Printer paper'); await c.page.fill(box('no-proof'), 'Lost'); await c.page.locator(F).getByRole('button', { name: 'Ahsan', exact: true }).click(); await press(c.page, F, 'See what it will do');
  check('a bill for a closed month is offered the next one', /is closed\./.test(await words(c.page, `${F} .c-check`)) && await has(c.page, F, `Put it into ${monthName(THIS)}`), await words(c.page, `${F} .c-check`)); await press(c.page, F, `Put it into ${monthName(THIS)}`);
  check('and is marked as belonging to the closed one', new RegExp(`marked as belonging to ${monthName(M)}`).test(await words(c.page, `${F} .c-check`))); await c.close();
  await press(mc.page, D, `Reopen ${monthName(M)}`); await press(mc.page, D, 'Reopen it'); check('reopening asks why', /Say why, in a few words/.test(await words(mc.page, D)));
  await mc.page.fill(`${D} ${box('why')}`, 'A late bill'); await mc.page.locator(D).getByRole('button', { name: 'Hossam', exact: true }).click(); await press(mc.page, D, 'Reopen it'); const h = await words(mc.page, P('close-history'));
  check('reopened, with both events kept', /Reopened: Hossam/.test(h) && /A late bill/.test(h) && /Closed: Hossam/.test(h), h); await mc.close(); await close();
}

console.log('who may do what, and how wide it is');
{
  for (const [r, form] of [['record-cost', 'record-cost'], ['monthly-totals', null], ['salik-statement', 'salik-load'], ['missing', null]]) {
    const { page, close } = await open(r, { me: meAs(['export']) }); const n = await page.locator('#view').getByRole('button', { name: /^(Approve|Undo|Set aside|Turn down|Change|Take it out|See what it will do|The driver pays|Put it back)$/ }).count();
    check(`${r}: a reader sees the page and no button that writes`, n === 0 && (!form || await page.locator(P(form)).count() === 0) && (await words(page, '#view')).length > 200, `${n} buttons`); await close();
  }
  for (const ui of ['desktop', 'phone']) for (const r of ['record-cost', 'monthly-totals', 'salik-statement', 'missing']) {
    const { page, close } = await open(r, { w: 390, ui }); const o = await page.evaluate(() => { const v = document.querySelector('#view') || document.body; const wide = [...v.querySelectorAll('*')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 1 && !e.closest('.c-wide') && !e.closest('[style*="overflow"]'); });
      const small = [...v.querySelectorAll('.g-act,.depchip,.depactions .btn')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43.5); return { over: document.documentElement.scrollWidth - innerWidth, wide: wide.slice(0, 3).map((e) => e.className || e.tagName), small: small.map((e) => e.textContent).slice(0, 3) }; });
    check(`${r}, ${ui} at 390 px: nothing is wider than the page, every button a thumb high`, o.over <= 1 && !o.small.length, JSON.stringify(o)); await shot(page, `${r}-${ui}-390`); await close();
  }
}
check('nothing threw on any page', errs.length === 0, errs.join(' | '));
await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

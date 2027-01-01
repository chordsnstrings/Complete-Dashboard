/* COMPANY MONEY ON THE PAGES, against the REAL routes (suppliers.js,
   bankmatch.js, monthclose.js, the end of income.js; docs/MASTER-PLAN.md
   Stage 9). The money rules are proved in company_money.test.mjs and
   bank_match.test.mjs; here one month is walked in the browser with nothing
   made up between the page and the database: a bill is typed under its monthly
   line, paid, approved by a second person; a statement is loaded by confirmed
   columns; suggestions are confirmed, a line is named, a match undone;
   Settlements received says which ones the bank has; the checks are left or
   met; one person asks and another closes; Operating Profit appears, and the
   accountant's file is there. Last, the made-up answers of mock_company.mjs
   are set beside the real ones, name by name, so that the screens
   company_pages.test.mjs draws are the screens production draws.

   PROVED BY TAKING IT OUT (2026-12-25), each put back after:
     · `parts` left out of suppliers.js's payment: "the check says what stays
       owed", and the walk stops there;
     · `map` left out of bankmatch.js's second step: "with the right one it
       shows that it adds up", and the walk stops there;
     · the month sent under another name by monthclose.js: the walk stops at the
       first check that is left for a named person;
     · `holes` taken out of mock_company.mjs's answer: "the bank: no name
       missing". */
import { app as mock } from '../mockapi.mjs';
import { launchChromium, pressed } from './browser.mjs';
import { company, counter, plus, M, E } from './company_money_world.mjs';
import { monthName } from '../api/period_lock.js';

const { check, done } = counter(); const w = await company(); const { q } = w;
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium(); const errs = []; const bad = [];
const day = (n) => plus(M, n - 1); const P = (n) => `[data-panel="${n}"]`; const box = (n) => `[data-field="${n}"] :is(input:not(.tl-i),select,textarea)`; const R = 'tr.g-formrow';

/* ── the pages against the real routes ─────────────────────────────────── */
await w.settle();
/* The month's line says "rent": undo what settle() set aside for it. */
const NP = { no_proof_why: 'made up' };
const landlord = await w.save('entry', { category: 'office_rent', belongs_to: 'office', bill_date: day(1), service_from: day(1), service_to: day(1), net: '1', vat: '0', description: 'made up', supplier: { name: 'Landlord Test', kind: 'landlord' }, invoice_number: 'T-0', ...NP });
await w.save('payment', { payee: `s${(await q('SELECT id FROM supplier'))[0].id}`, paid_on: day(1), amount: '1', way: 'cash', parts: [{ bill: `c${landlord.body.id}`, amount: '1' }] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage();
page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
await page.route(/\/api\/(costs\/|export\/accountant|finance\/(income-statement|payouts))/, async (r) => { const u = new URL(r.request().url()); const resp = await r.fetch({ url: `${w.base}${u.pathname}${u.search}` }); if (resp.status() >= 500) bad.push(`${u.pathname} ${resp.status()} ${(await resp.text()).slice(0, 200)}`); await r.fulfill({ response: resp }); });
const go = async (hash) => { await page.goto('about:blank'); await page.goto(`${base}/?ui=desktop#${hash}`, { waitUntil: 'networkidle' }); await page.waitForSelector('[data-panel]', { timeout: 20000 }); await page.waitForTimeout(400); };
const words = async (sel = '#view', p = page) => ((await p.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
const press = async (scope, name) => { await pressed(page.locator(scope).getByRole('button', { name, exact: true }).first()); await page.waitForTimeout(700); };
const until = async (sel, re) => { for (let i = 0; i < 20; i += 1) { if (re.test(await words(sel))) return true; await page.waitForTimeout(150); } return false; };

console.log('\n1. a monthly line, its bill and the payment');
{
  await go('suppliers'); check('nothing is owed, and it says so', /Every supplier bill recorded here is paid/.test(await words()), (await words()).slice(0, 300));
  await press(P('overheads'), 'Add a monthly line'); const F = P('overheads'); await press(F, 'Check it'); check('an empty line says what it needs', /Choose the type\. Give it a name\./.test(await words(`${F} .c-check`)), await words(`${F} .c-check`));
  await page.selectOption(box('line-type'), 'office_software'); await page.fill(box('line-name'), 'Dispatch software'); await page.selectOption(box('line-supplier'), { label: 'Landlord Test' }); await page.fill(box('line-amount'), '1260'); await page.fill(box('line-from'), M.slice(0, 7)); await press(F, 'Ahsan'); await press(F, 'Check it'); await press(F, 'Add the line');
  check('the line is kept, once', (await q('SELECT label FROM overhead')).length === 1, await words(F));
  await go(`missing?month=${M}`); check('What is missing asks for it by its name', /Dispatch software/.test(await words(P('missing-operating'))), await words(P('missing-operating')));
  await go(`suppliers?month=${M}`); check('the month\u2019s list says it is not in', /Dispatch software.*not in/i.test(await words(P('overheads'))), await words(P('overheads')));
  await page.locator(P('overheads')).getByRole('link', { name: 'Record it', exact: true }).click(); await page.waitForSelector(box('category')); await page.waitForTimeout(600); const C = P('record-cost');
  check('Record it opens the form on that kind and that supplier', await page.inputValue(box('category')) === 'office_software' && /Landlord Test/.test(await page.locator(box('supplier')).first().evaluate((e) => (e.selectedOptions ? e.selectedOptions[0]?.textContent : e.value)).catch(() => '')), await words(C));
  await page.fill(box('bill_date'), day(4)); await page.fill(box('due_on'), day(19)); await page.fill(box('net'), '1200'); await page.fill(box('vat'), '60'); await page.fill(box('invoice_number'), 'SW-1'); if (!(await page.locator(box('description')).inputValue())) await page.fill(box('description'), 'made up'); await page.fill(box('no-proof'), 'made up'); await press(C, 'Ahsan'); await press(C, 'See what it will do'); await press(C, 'Save and send for approval');
  const [e] = await q(`SELECT id, gross::float AS gross, service_from::text AS a FROM cost_entry WHERE category = 'office_software'`); check('the bill is in, for that month', e?.gross === 1260 && e.a.startsWith(M.slice(0, 7)), await words(C));
  await go('suppliers'); check('a bill that waits is listed and counts in no total', /Waits for a second person/.test(await words(P('supplier-bills'))) && /Every supplier bill that counts is paid\. 1 bill of AED 1,260\.00 waits for a second person and is not in that/.test(await words()), await words(P('supplier-bills')));
  await w.save('approve', { id: Number(e.id), answer: 'approve' }, 'haseeb');
  await go('suppliers'); const late = await words(); check('approved, it is owed, and it is late', /The company owes suppliers AED 1,260\.00\. AED 1,260\.00 of it is late\./.test(late) && /days late/i.test(late), late.slice(0, 500));
  await press(P('supplier-bills'), 'Record a payment'); check('the form opens on that bill, filled with what is left', await page.inputValue(`${R} ${box('amount')}`) === '1260.00', await words(R));
  await page.fill(`${R} [data-field^="part-"] input`, '1200'); check('the amount follows the bills', await page.inputValue(`${R} ${box('amount')}`) === '1200.00');
  await page.fill(`${R} ${box('paid_on')}`, day(20)); await page.fill(`${R} ${box('no-proof')}`, 'made up'); check('no Save before the check: nobody has said who records it', await page.locator(R).getByRole('button', { name: /^Save/ }).count() === 0); await press(R, 'Ahsan');
  await press(R, 'See what it will do'); check('the check says what stays owed', /after it AED 60\.00/.test(await words(`${R} .c-check`)), await words(`${R} .c-check`)); await press(R, 'Save and send for approval');
  const parts = await q('SELECT t.amount::float AS amount, t.entry_id::int AS e FROM supplier_payment_part t WHERE t.amount > 1'); check('the payment is on its bill', parts.length === 1 && parts[0].amount === 1200 && parts[0].e === Number(e.id), parts);
  check('until a second person approves it the whole bill is owed', /The company owes suppliers AED 1,260\.00/.test(await words()) && /AED 1,200\.00 waits for a second person/.test(await words(P('supplier-bills'))), await words(P('supplier-bills')));
  await press(P('supplier-payments'), 'Approve'); await press(R, 'Ahsan'); await press(R, 'Approve'); check('the person who entered it is told no', /somebody else|another person|second person/i.test(await words(R)), await words(R)); await press(R, 'Haseeb'); await press(R, 'Approve');
  check('approved by another, what is left is owed', /The company owes suppliers AED 60\.00/.test(await words()) && /AED 1,200\.00 of AED 1,260\.00 is paid/.test(await words(P('supplier-bills'))), (await words()).slice(0, 300));
  await w.save('entry', { category: 'office_other', belongs_to: 'office', bill_date: day(8), service_from: day(8), service_to: day(8), net: '70', vat: '0', description: 'Water, made up', ...NP }); await w.save('overhead', { category: 'office_other', label: 'Office water', supplier_id: (await q('SELECT id FROM supplier'))[0].id, starts_on: M });
  await go(`suppliers?month=${M}`); const O = P('overheads'); await press(O, 'It is already in'); await page.waitForSelector(`${R} ${box('tie-entry')}`); check('a bill from nobody in particular does not answer a supplier\u2019s line, and is offered for it', /AED 70\.00, Water, made up/.test(await words(R)), await words(R)); await press(R, 'Ahsan'); await press(R, 'It is this one'); await page.waitForTimeout(400);
  check('…once chosen it answers the line, and can be taken off it', /2 of 2 in/i.test(await words(O)) && await page.locator(O).getByRole('button', { name: 'Not this bill' }).count() === 2, await words(O));
  await page.locator(P('supplier-bills')).getByRole('link', { name: 'Landlord Test' }).first().click(); await page.waitForSelector(P('account-lines')); await page.waitForTimeout(400); const a = await words(P('account-lines'));
  check('the supplier\u2019s account runs to the same sum', /The company owes Landlord Test AED 60\.00/.test(await words()) && /AED 1,261\.00 AED 1,201\.00 AED 60\.00/.test(a), a);
}

console.log('\n2. the bank');
await q(`INSERT INTO platform_payout (platform, fleet_id, payout_ext_id, paid_on, amount, currency, source) VALUES ('uber','ecosine','P1',$1,500,'AED','made up'), ('uber','egari','P2',$2,300,'AED','made up')`, [day(6), day(13)]).catch(async (x) => { throw new Error(`the settlement did not go in: ${x.message}`); });
{
  await go('bank-match'); const first = await words(); check('before any file it says that no real bank file has been read', /No bank statement is loaded yet/.test(first) && /has not read a real bank file yet/.test(first), first.slice(0, 400));
  await press(P('bank-accounts'), 'Add a bank account'); const A = P('bank-accounts'); await page.fill(box('acc-name'), 'Main account'); await page.fill(box('acc-bank'), 'Bank Test'); await page.fill(box('acc-from'), M.slice(0, 7)); await press(A, 'Ahsan'); await press(A, 'Check it'); await press(A, 'Add the account'); check('the account is on the list', (await q('SELECT 1 FROM bank_account')).length === 1, await words(A));
  const csv = ['Date,Description,Debit,Credit,Balance', `${day(6)},UBER BV,,500.00,1500.00`, `${day(20)},LANDLORD TEST,1200.00,,300.00`, `${day(21)},CASH BRANCH,,50.00,350.00`].join('\n'); const Lo = P('bank-load');
  await press(Lo, 'Ahsan'); await page.setInputFiles(box('file'), { name: 'made-up.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) }); await until(Lo, /Which column is which/); const cols = await words(Lo);
  check('its first lines and a guess of its columns are shown', /Which column is which/.test(cols) && /LANDLORD TEST/.test(cols) && await page.inputValue(box('col-in')) === '3' && await page.inputValue(box('col-out')) === '2', cols);
  await page.fill(box('opening'), '900'); await page.fill(box('closing'), '350'); await page.fill(box('covers_from'), M); await page.fill(box('covers_to'), E); await press(Lo, 'Read the file'); check('with a wrong opening balance it is refused, and there is no Load button', /does not add up|come to/.test(await words(Lo)) && await page.locator(Lo).getByRole('button', { name: 'Load the statement' }).count() === 0, await words(Lo));
  await page.fill(box('opening'), '1000'); await press(Lo, 'Read the file'); check('with the right one it shows that it adds up', /Does the statement add up\?/.test(await words(Lo)) && /Money out −AED 1,200\.00/.test(await words(Lo)), await words(Lo)); await press(Lo, 'Load the statement'); await until('#view', /0 of 3 bank lines are matched/);
  const [s] = await q(`SELECT status, lines, column_map FROM bank_statement`); check('loaded by the columns a person confirmed', s?.status === 'ok' && s.lines === 3 && s.column_map.in === 3, s);
  const b = await words(); check('two lines have a suggestion and one has none', /0 of 3 bank lines are matched/.test(b) && /Uber settlement, Ecosine/.test(await words(P('bank-suggested'))) && /Payment to Landlord Test/.test(await words(P('bank-suggested'))) && /CASH BRANCH/.test(await words(P('bank-none'))), b.slice(0, 600));
  await go(`payouts/${M.slice(0, 7)}`); check('a suggestion is not the bank having it', /Settlements the bank has 0 of 2/i.test(await words()) && !/has it/i.test(await words()), (await words()).slice(0, 300));
  await go(`bank-match/${M.slice(0, 7)}`); await press(P('bank-suggested'), 'Confirm the 2 suggestions'); await press(P('bank-suggested'), 'Haseeb'); await press(P('bank-suggested'), 'Yes, they are right'); check('confirmed together, both are kept as confirmed suggestions', (await q(`SELECT kind, how FROM bank_match WHERE undone_at IS NULL ORDER BY kind`)).map((m) => `${m.kind}:${m.how}`).join() === 'payout:suggested,supplier:suggested', await words(P('bank-suggested')));
  await press(P('bank-none'), 'Say what it is'); await page.waitForSelector(`${R} ${box('match-to')}`); await page.selectOption(`${R} ${box('match-to')}`, 'cash'); await press(R, 'Haseeb'); await press(R, 'Check it'); check('a named line asks why', /Say why/.test(await words(R)), await words(R)); await page.fill(`${R} ${box('match-why')}`, 'The branch slip'); await press(R, 'Check it'); await press(R, 'Match it');
  check('every line is matched', new RegExp(`Every one of the 3 bank lines of ${monthName(M)} is matched`).test(await words()) && /Put into the bank AED 50\.00/.test(await words(P('bank-cash'))), (await words()).slice(0, 300));
  await go(`payouts/${M.slice(0, 7)}`); const pay = await words(); check('Settlements received says it for the matched one only', /Settlements the bank has 1 of 2/i.test(pay) && /has it/i.test(pay) && /not matched yet/i.test(pay), pay.slice(0, 1500));
  await go(`bank-match/${M.slice(0, 7)}`); await page.locator(P('bank-matched')).getByRole('button', { name: 'Undo', exact: true }).last().click(); await page.waitForTimeout(300); await page.fill(`${R} ${box('why')}`, 'It was a refund'); await press(R, 'Ahsan'); await press(R, 'Undo the match');
  check('undone, the line is back and the old match is still told', /1 line has no match/.test(await words()) && /Ahsan undid it on .*: It was a refund/.test(await words(P('bank-matched'))), await words(P('bank-matched')));
}

console.log('\n3. the month');
{
  await go(`month-close/${M.slice(0, 7)}`); const m = await words(); check('the checks are listed with what is not done', /checks are met\./.test(m) && /1 of 3 lines is not matched yet/.test(await words(P('close-checks'))) && /No bank|Every working car/.test(m), m.slice(0, 500));
  check('no button closes it while a check is open', await page.locator(P('close-do')).getByRole('button', { name: `${monthName(M)} is ready to close` }).count() === 0);
  for (let i = 0; i < 8 && await page.locator(P('close-checks')).getByRole('button', { name: 'Leave it open', exact: true }).count(); i += 1) { await press(P('close-checks'), 'Leave it open'); if (!i) { await press(R, 'Leave it open'); check('leaving a check asks why and who', /Say why/.test(await words(R)), await words(R)); } await page.fill(`${R} ${box('left-who')}`, 'Test Person'); await page.fill(`${R} ${box('why')}`, 'made up'); await press(R, 'Ahsan'); await press(R, 'Leave it open'); }
  check('each is left for a named person, with the reason', /Left for Test Person: made up \(Ahsan/.test(await words(P('close-checks'))) && /9 of 12 checks are met and 3 are left open with a reason/.test(await words()), (await words()).slice(0, 400));
  await press(P('close-do'), `${monthName(M)} is ready to close`); await press(P('close-do'), 'Ahsan'); await press(P('close-do'), 'Yes, ask for it'); check('one person asks', (await q(`SELECT asked_by FROM period_close_ask WHERE ended_as IS NULL`))[0]?.asked_by === 'ahsan' && /Ahsan asked for it to be closed/.test(await words()), await words(P('close-do')));
  await press(P('close-do'), `Close ${monthName(M)}`); await press(P('close-do'), 'Ahsan'); await press(P('close-do'), 'Yes, close it'); check('…who cannot close it', /A second person must close it/.test(await words(P('close-do'))) && (await q(`SELECT 1 FROM period_lock_event`)).length === 0, await words(P('close-do')));
  await press(P('close-do'), 'Haseeb'); await press(P('close-do'), 'Yes, close it'); const z = await words(); check('another person closes it, and nothing has moved', new RegExp(`${monthName(M)} is closed\\. Nothing in it has moved since`).test(z) && (await q(`SELECT by_whom FROM period_lock_event`))[0]?.by_whom === 'haseeb', z.slice(0, 400));
  await q(`UPDATE platform_account_day SET closing_balance = 760, refunds_expenses = 10 WHERE fleet_id = 'ecosine' AND day = $1`, [M]);
  await go(`month-close/${M.slice(0, 7)}`); const moved = await words(P('close-changes')); check('a day the platform corrects later is listed: when it closed, today, the difference', /Net Revenue/.test(moved) && /Operating Profit/.test(moved) && /AED 10\.00/.test(moved), moved);
  const file = await page.evaluate(async (u) => { const r = await fetch(u); return { s: r.status, t: r.headers.get('content-type'), n: (await r.arrayBuffer()).byteLength }; }, await page.locator(`${P('close-packs')} a[href*="accountant.xlsx"]`).first().getAttribute('href')); check('the accountant\u2019s file is there', file.s === 200 && /spreadsheet/.test(file.t) && file.n > 3000, file);
  await page.locator(`${P('close-packs')} table`).waitFor(); const pk = await words(P('close-packs')); check('the two files: every sheet with its page, and nothing apart', /costs add up to the Income Statement/.test(pk) && !/ apart/.test(pk) && /Costs Counted in the month AED [\d,.]+ Income Statement THE SAME/i.test(pk) && /Hotels Owed on \d+ \w+( \d{4})? \u2014 Hotels owed \u2014 Nothing is recorded/.test(pk) && /Cars Value lost in the month \u2014 Profit per car \u2014 Not known/.test(pk), pk);
  await go(`income?from=${M}&to=${E}`); const inc = await words(P('income-operating')); const cl = await words(P('income-closed')); check('Operating Profit is on the Income Statement, after Gross Profit and the costs', /Gross Profit .*Less Office costs .*Operating Profit (at least )?−?AED [\d,]+\.\d\d/.test(inc), inc); check('EBITDA is a figure beside it, and says what it is', /EBITDA (at least )?−?AED [\d,]+\.\d\d/.test(inc) && /lose in value/.test(inc), inc);
  check('the month as it was closed is beside today\u2019s', /is closed/.test(cl) && /Operating Profit −?AED [\d,.]+ today −?AED/.test(cl), cl);
  await go(`month-close/${M.slice(0, 7)}`); await press(P('close-do'), `Reopen ${monthName(M)}`); await page.fill(`${P('close-do')} ${box('why')}`, 'A late bill'); await press(P('close-do'), 'Hossam'); await press(P('close-do'), 'Reopen it'); const h = await words(P('close-history')); check('reopened with a reason, and the whole story is kept', /Reopened: Hossam.*A late bill/.test(h) && /Closed: Haseeb/.test(h) && /Asked for it to be closed: Ahsan/.test(h), h);
}
check('no answer was a server error', bad.length === 0, bad); await ctx.close();

console.log('\n4. the practice server answers with the same names as the real one');
{
  const names = (v, at = '', out = new Set()) => { if (Array.isArray(v)) { if (v.length) out.add(`${at}[]`); for (const x of v) names(x, `${at}[]`, out); } else if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) { out.add(`${at}.${k}`); names(x, `${at}.${k}`, out); } } return out; };
  const json = async (b, p) => (await fetch(`${b}${p}`)).json(); const sup = (await q(`SELECT id FROM supplier LIMIT 1`))[0].id; const mine = (await json(base, '/api/costs/suppliers')).payees[0].payee; const open = (await json(w.base, `/api/costs/bank?month=${M}`)).none[0].id;
  /* What only one kind of row carries is a name the other side may lack. */
  const may = /\.(gone|platform|fleet_id|left\b.*|suggestion.*|could_be.*|bank\..*|payment|bill|balance|warnings|note|types.*|receipt.*|checks\[\]\.left.*|says.*|kind|changes.*|set_aside.*|undone.*|holes\[\].*|missing\[\]\.(why|car_ids|plates).*|no_car\..*|order_known|others\[\].*|closed\..*)$/;
  for (const [name, m, r] of [['suppliers', '/api/costs/suppliers', '/api/costs/suppliers'], ['one supplier', `/api/costs/supplier?payee=${mine}`, `/api/costs/supplier?payee=s${sup}`], ['the cost types', '/api/costs/types', '/api/costs/types'], ['vehicle costs', `/api/costs/vehicle?from=${plus(M, -40)}&to=${E}`, `/api/costs/vehicle?from=${plus(M, -40)}&to=${E}`], ['the monthly lines', `/api/costs/overheads?month=${M}`, `/api/costs/overheads?month=${M}`], ['the bank', `/api/costs/bank?month=${M}`, `/api/costs/bank?month=${M}`], ['one bank line', '/api/costs/bank/line', `/api/costs/bank/line?id=${open}`], ['the month', `/api/costs/month?month=${M}`, `/api/costs/month?month=${M}`], ['the monthly files', `/api/costs/month/packs?month=${M}`, `/api/costs/month/packs?month=${M}`]]) {
    const a = names(await json(base, m)); const b = names(await json(w.base, r)); /* A list that is empty on one side says nothing about its rows. */
    const lost = (from, to) => [...from].filter((x) => !to.has(x) && !may.test(x) && ![...x.matchAll(/\[\]/g)].some((y) => !to.has(x.slice(0, y.index + 2)))); const gone = lost(b, a); const more = lost(a, b);
    check(`${name}: no name missing, none of its own`, !gone.length && !more.length, { gone, more });
  }
}

check('nothing threw', errs.length === 0, errs);
await browser.close(); srv.close(); w.stop?.(); done();

/* CONTRACTS, LEAVE DAYS, END OF SERVICE AND THE SALARY BANK FILE in the browser
   (contracts.js, leave.js, endofservice.js, bankfile.js; docs/MASTER-PLAN.md
   Stage 10), against mockapi.mjs, whose answers are the REAL routes over a
   made-up fleet (mock_pay.mjs). The sums, the check digits and the money rules
   are proved without a browser in leave_service and bank_file. Here:
     · a driver with something missing is named with what is missing, on every
       page, and has no zero;
     · whoever typed a fact, a month or a payment is not the one who approves it;
     · a number of his is typed once and never comes back to the page;
     · no bank file is offered while one driver would be left out of it, and a
       second file asks why;
     · with pay by driver closed, no page names a driver.

   PROVED BY TAKING THE CHANGE OUT (2026-12-26), each seen failing here:
   endofservice.js, lacks() saying nothing          → "missing" with no word of what
   endofservice.js, the first month's own sentence  → AED 93,968.63 shown as nothing
   leave.js, the open question off the rule         → "not decided" and no question
   leave.js, what is missing under the number       → 17 px too wide at 390
   bankfile.js, the file offered with the stops     → a button that can only refuse
   bankfile.js, the year of the guide               → a layout nobody knows is old
   payrun.js, the panel on a run nobody approved    → a bank file before approval
   pay_gate.js made to answer shown                 → names on six pages
   endofservice.js, the days rounded to a whole one → 13 days beside the money of 12.64 (2026-12-27)
   and these four taken out together (2026-12-27), each failing its own check:
   endofservice.js, no Undo on a month of nothing; endofservice.js, the leave paid
   to those who left not named; payrun.js, "Paid" alone on a man the bank sent
   back; bankfile.js, the same man only "Not paid".
   SHOTS=<dir> writes screenshots there. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { dubaiDay } from '../api/public/tz.js';
import { monthOf, monthName } from '../api/period_lock.js';
import { ibanProblem } from '../src/pay/iban.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${String(x).slice(0, 700)}`)); };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`; const SHOTS = process.env.SHOTS || null;
const THIS = monthOf(dubaiDay()); const M = monthOf(new Date(Date.parse(`${THIS}T12:00:00Z`) - 864e5).toISOString().slice(0, 10));
const api = async (p) => (await fetch(base + p)).json();
const send = async (p, b, by = 'ahsan') => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, dry_run: false, ...b }) })).json();
const aed = (v) => `AED ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/* Made up: bank 999 does not exist, and the check digits are right. */
const iban = (n) => { const b = `999${String(n).padStart(16, '0')}`; for (let k = 2; k < 99; k += 1) { const v = `AE${String(k).padStart(2, '0')}${b}`; if (!ibanProblem(v)) return v; } return null; };
const PAGES = ['contracts', 'leave', 'leave/days', 'end-of-service', 'end-of-service/left', 'end-of-service/rules', 'pay-run'];
await api('/api/pay/rules');
const browser = await launchChromium(); const errs = [];
async function open(hash, { w = 1440, ui = 'desktop' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 1000 }, ...(ui === 'phone' ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(`${hash}: ${String(e).slice(0, 200)}`));
  await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'networkidle' }); await settle(page);
  return { page, close: () => ctx.close() };
}
const P = (k) => `[data-panel="${k}"]`; const box = (k) => `[data-field="${k}"] :is(input,select,textarea)`; const R = 'tr.g-formrow';
const words = async (page, sel = '#view') => ((await page.locator(sel).first().innerText({ timeout: 2000 }).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
const settle = (page) => page.waitForLoadState('networkidle').then(() => page.waitForTimeout(450)).then(() => page.waitForFunction(() => !/Loading…/.test(document.querySelector('#view')?.innerText || document.body.innerText), null, { timeout: 5000 }).catch(() => {}));
const press = async (page, scope, name) => { await page.locator(scope).getByRole('button', { name, exact: true }).first().click(); await settle(page); };
const has = (page, scope, name) => page.locator(scope).getByRole('button', { name, exact: true }).first().isVisible().catch(() => false);
const who = (page, scope, name) => page.locator(scope).getByRole('button', { name, exact: true }).first().click();
const row = (page, scope, text) => page.locator(`${scope} tr`, { hasText: text }).first();
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

console.log('Contracts: typed once, approved by another person, and never shown again');
const lackOf = (d) => d.people.filter((p) => !p.left && p.missing.includes('worker_no'));
{
  const d = await api('/api/pay/contracts'); const { page, close } = await open('contracts'); const n = d.people.filter((p) => !p.left); const lack = n.filter((p) => p.missing.length); const L = P('contracts-list');
  check('the first line says for how many something is missing', (await words(page)).includes(`Something is missing for ${lack.length} of ${n.length} drivers.`), (await words(page)).slice(0, 400));
  const one = lackOf(d)[0]; check('and the list says what, for each of them', (await words(page, `${L} tr:has-text("${one.name}")`)).includes(one.missing_words), one);
  await row(page, L, one.name).getByRole('link', { name: 'Type it', exact: true }).click(); await settle(page); const F = P('contracts-form');
  check('Type it opens the form with him in it', (await page.locator(`${F} [data-field="person"] option:checked`).innerText()).includes(one.name));
  await page.selectOption(box('kind'), 'worker_no'); await page.fill(box('number'), '99000000000177'); await page.fill(box('note'), 'His labor card'); await who(page, F, 'Haseeb'); await press(page, F, 'Check it'); await shot(page, 'contract-checked');
  check('the check shows the last four and not the number', /0177/.test(await words(page, `${F} .c-check`)) && !/99000000000177/.test(await words(page, `${F} .c-check`)), await words(page, F));
  await press(page, F, 'Send it for approval'); const W = P('contracts-wait'); const all = async () => (await page.content()) + JSON.stringify(await api(`/api/pay/contracts?person=${one.person_id}`));
  check('sent: it waits, and the whole number is nowhere on the page or in the answer', (await words(page, W)).includes('0177') && !(await all()).includes('99000000000177'), await words(page, W));
  await row(page, W, one.name).getByRole('button', { name: 'Approve', exact: true }).click(); await settle(page); await who(page, R, 'Haseeb'); await press(page, R, 'Approve');
  check('whoever typed it cannot approve it', /somebody else|another person|second person/i.test(await words(page, R)), await words(page, R));
  await who(page, R, 'Ahsan'); await press(page, R, 'Approve');
  check('another person can, and it counts', (await api('/api/pay/contracts')).people.find((p) => p.person_id === one.person_id).worker_no === '0177');
  await page.selectOption(box('kind'), 'bank_account'); await page.fill(box('number'), 'AE12 9990 0000 0000 0000 123'); await page.fill(box('route_code'), '899910101'); await page.fill(box('note'), 'The letter of his bank'); await who(page, F, 'Haseeb'); await press(page, F, 'Check it');
  check('an account that fails its check digits is refused, in words', /check digits/.test(await words(page, F)) && !(await has(page, F, 'Send it for approval')), await words(page, F)); await shot(page, 'contract-iban');
  await close();
}

console.log('Leave: the days earned, taken and left');
{
  const d = await api('/api/pay/leave/days'); const { page, close } = await open('leave'); await page.locator('#view').getByRole('link', { name: 'Days earned and left', exact: true }).or(page.locator('#view').getByRole('button', { name: 'Days earned and left', exact: true })).first().click(); await settle(page); const L = P('leave-days');
  check('the first line is the days left, and for how many', (await words(page)).includes(`${d.totals.known} drivers have`), (await words(page)).slice(0, 300));
  const lack = d.rows.find((r) => r.left == null); const t = await words(page, `${L} tr:has-text("${lack.name}")`);
  check('who has something missing is named with it, and has no zero', t.includes(`missing: ${lack.missing_words}`) && !/\b0\b/.test(t.replace(lack.name, '').replace(/joined [\d\w ]+/, '')), t);
  check('what a day of leave pays is an open question, written beside the rule', /What is the full wage of a driver paid by share\?/.test(await words(page, P('leave-rule'))) && /To be confirmed by the company’s adviser/.test(await words(page, P('leave-rule'))), await words(page, P('leave-rule')));
  await close();
}

console.log('End of service: a month of it is a cost, as one total');
{
  const d = await api('/api/pay/service'); const { page, close } = await open('end-of-service'); const F = P('service-month');
  check('the first line: what would be owed today, and to how many', (await words(page)).includes(`If everybody left today, ${aed(d.totals.owed)} of end of service would be owed to ${d.totals.known - d.totals.under} drivers.`), (await words(page)).slice(0, 300));
  const lack = d.people.find((p) => p.amount == null); const t = await words(page, `${P('service-people')} tr:has-text("${lack.name}")`);
  check('who has no joining date or basic wage is missing, never nought', t.includes(`missing: ${lack.missing_words}`) && !/AED/.test(t), t);
  check('the total is the drivers in it, to the fils', Math.abs(d.people.reduce((a, p) => a + (p.amount || 0), 0) - d.totals.owed) < 0.005 && (await words(page, `${P('service-people')} tfoot`)).includes(aed(d.totals.owed)));
  await page.selectOption(box('month'), M).catch(() => {}); await who(page, F, 'Haseeb'); await press(page, F, 'See what it costs'); const seen = await words(page, `${F} .c-check`); await shot(page, 'service-checked');
  check('the check says the cost, what was there before it, and who is not in it', /The month’s cost/i.test(seen) && /Had built up before it AED [1-9]/.test(seen) && seen.includes(lack.name), seen);
  check('and saves nothing', (await api('/api/pay/service')).months.length === 0);
  await press(page, F, 'Record it'); const a = await api('/api/pay/service'); const m = a.months[0]; const T = P('service-months');
  check('recorded, and it waits for a second person', a.months.length === 1 && !m.counted && /Waits for a second person/.test(await words(page, T)), await words(page, T));
  check('the cost is what the month added, to the fils: what was there before it is in no month', m.found > 0 && Math.abs(m.closing - m.opening - m.found - m.cost + m.settled) < 0.005, JSON.stringify(m));
  await row(page, T, monthName(M)).getByRole('button', { name: 'Approve', exact: true }).click(); await settle(page); await who(page, R, 'Haseeb'); await press(page, R, 'Approve');
  check('whoever recorded it cannot approve it', /somebody else|another person|second person|other than the person/i.test(await words(page, R)), await words(page, R)); await who(page, R, 'Hossam'); await press(page, R, 'Approve');
  check('approved, it is in the Income Statement', /In the Income Statement/.test(await words(page, T)), await words(page, T)); await shot(page, 'service-approved');
  check('the month still running cannot be recorded, and the page says from when', !(await has(page, F, 'See what it costs')) && (await words(page, F)).length > 40, await words(page, F));
  await close();
}

console.log('A month with a leaver in it, and a month that came to nothing');
{
  /* The two states the made-up fleet does not reach, in the shape the routes
     answer them (proved in stage10_review). */
  const { page, close } = await open('end-of-service'); const F = P('service-month'); const T = P('service-months');
  await page.route(/\/api\/pay\/service(\?|$)/, async (r) => { const x = await (await r.fetch()).json(); x.next = { ...x.next, why_not: null }; x.months = x.months.map((m, i) => (i ? m : { ...m, cost: 0, cost_entry_id: null, counted: true })); await r.fulfill({ json: x }); });
  await page.reload({ waitUntil: 'networkidle' }); await settle(page); check('a month that came to nothing can be undone', await has(page, T, 'Undo'), await words(page, T));
  await page.route(/\/api\/pay\/service\/month/, (r) => r.fulfill({ json: { ok: true, dry_run: true, id: null, sentence: 'Made up.', people: 2, without: 0, opening: 1000, found: 0, settled: 700, closing: 800, cost: 500, leave_paid: 200, lacks: [], checks: [] } }));
  await who(page, F, 'Haseeb'); await press(page, F, 'See what it costs'); const seen = await words(page, `${F} .c-check`); await shot(page, 'service-with-leaver');
  check('the leave paid to those who left is named, and the parts come to the month\u2019s cost', /Built up in this month AED 300\.00/.test(seen) && /Leave not used, paid to those who left AED 200\.00/.test(seen) && /The month\u2019s cost AED 500\.00/.test(seen), seen); await close();
}

console.log('Who left: what is owed, and what he was paid');
{
  const g = (await api('/api/pay/service')).leavers[0]; const { page, close } = await open('end-of-service/left'); const L = P('service-left');
  check('he is owed his service and the leave he did not use', (await words(page, L)).includes(aed(g.total)) && Math.abs(g.service_amount + g.leave_amount - g.total) < 0.005, await words(page, L));
  /* "13 days" stood beside the money of 12.64 of them. */
  check('the days are the ones the money was worked out on', g.leave_days % 1 !== 0 && (await words(page, L)).includes(`${g.leave_days} days`), [g.leave_days, await words(page, L)]);
  await row(page, L, g.name).getByRole('button', { name: 'Record what he was paid', exact: true }).click(); await settle(page); await page.fill(box('paid'), String(g.total - 100)); await page.fill(box('ref'), 'TT-0002'); await who(page, R, 'Haseeb'); await press(page, R, 'See what it records');
  check('less than he is owed needs a reason first', !(await has(page, R, 'Send it for approval')), await words(page, R)); await shot(page, 'left-less');
  await page.fill(box('taken_off'), '100'); await page.fill(box('taken_off_why'), 'An advance'); await press(page, R, 'See what it records'); await press(page, R, 'Send it for approval'); const Q = P('service-paid');
  check('what was taken off for what he owed stands beside it', /−AED 100\.00 An advance/.test(await words(page, Q)) && /Waits for a second person/.test(await words(page, Q)), await words(page, Q));
  await row(page, Q, g.name).getByRole('button', { name: 'Approve', exact: true }).click(); await settle(page); await who(page, R, 'Ahsan'); await press(page, R, 'Approve');
  /* Driver 41 left too, with nothing on file (mock_leavers.mjs, 2026-12-28): he
     stays on the page with the reason, so "everybody" is read without him. */
  const now = (await api('/api/pay/service')).leavers; const other = now.filter((x) => !x.payment);
  check('approved by another person: it counts, and only the driver with nothing on file is still open', /Counts/.test(await words(page, Q)) && now.find((x) => x.name === g.name)?.payment != null && other.length === 1 && other[0].total == null && /1 driver left, and what is owed cannot be worked out yet/.test(await words(page)) && /something is not on file/.test(await words(page)), [other.map((x) => [x.name, x.total]), await words(page)]); await shot(page, 'left-paid');
  await close();
  /* The service worker is kept out: a request it answers never reaches a route. */
  const paid = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' })).newPage();
  await paid.route('**/api/pay/service*', async (r) => { const res = await r.fetch(); const j = await res.json(); return r.fulfill({ response: res, json: { ...j, leavers: j.leavers.filter((x) => x.payment) } }); });
  await paid.goto(`${base}/?ui=desktop#end-of-service/left`, { waitUntil: 'networkidle' }); await settle(paid);
  check('and with every payment recorded, nobody is owed', /Everybody who left has his payment recorded/.test(await words(paid)), await words(paid)); await paid.context().close();
}

console.log('The rules: dated, with where each was read, and confirmed by a person');
{
  const { page, close } = await open('end-of-service/rules'); const T = P('service-rules'); const t = await words(page, T);
  check('each number has its article and the day it was read', /21 days of basic wage Federal Decree-Law 33 of 2021, Article 51/.test(t) && /read \d+ \w+/.test(t), t.slice(0, 900));
  check('the text it was read from is one click away', (await page.locator(`${T} a[href^="https://www.mohre.gov.ae/"]`).count()) >= 10);
  check('until he confirms them they are to be confirmed', /These rules are to be confirmed by the company’s adviser/.test(await words(page)));
  await press(page, T, 'The adviser confirmed them'); await page.fill(box('adviser'), 'Test Adviser'); await page.fill(box('note'), 'His letter, in the office'); await who(page, T, 'Haseeb'); await press(page, T, 'Check it'); await press(page, T, 'Record it');
  check('confirmed: his name and the day are on the page', /Test Adviser|The company’s adviser confirmed these rules/.test(await words(page)), (await words(page)).slice(0, 300));
  await press(page, T, 'Change a number'); await page.selectOption(box('code'), 'pay_within_days'); await page.fill(box('value'), '10'); await page.fill(box('effective_from'), dubaiDay()); await page.fill(box('source'), 'The company’s own rule'); await who(page, T, 'Haseeb'); await press(page, T, 'Check it'); await press(page, T, 'Send it for approval');
  const W = P('service-rules-wait'); check('a new number waits for a second person', /The company’s own rule/.test(await words(page, W)), await words(page, W));
  await who(page, `${W} table`, 'Approve'); await settle(page); await who(page, R, 'Ahsan'); await press(page, R, 'Approve');
  check('in force, and the adviser has not confirmed THAT one', /The company’s own rule/.test(await words(page, T)) && /These rules are to be confirmed/.test(await words(page)), (await words(page)).slice(0, 300)); await shot(page, 'rules-changed');
  await close();
}

console.log('The salary bank file: all or nobody');
{
  await send('/api/pay/run/prepare', { month: M }); let run = (await api(`/api/pay/run?month=${M}`)).runs.at(-1);
  { const { page, close } = await open(`pay-run?month=${M}`); check('there is none before the run is approved', (await page.locator(P('run-bank')).count()) === 0); await close(); }
  for (const p of run.people.filter((x) => x.state === 'stopped')) await send('/api/pay/run/decide', { id: p.id, take: '10', why: 'Agreed with him' }, 'hossam');
  const ok = await send('/api/pay/run/approve', { id: run.id }, 'haseeb'); check('a run is approved', ok.ok !== false && !ok.error, JSON.stringify(ok)); run = (await api(`/api/pay/run?month=${M}`)).runs.find((x) => x.id === run.id); const b0 = await api(`/api/pay/bank-file?run=${run.id}`);
  const { page, close } = await open(`pay-run?month=${M}`); const B = P('run-bank'); let t = await words(page, B);
  check('the guide it was built from is from 2016, and the page says so', /That guide is from 2016/.test(t), t.slice(0, 300));
  check('whoever stops it is named with the reason, and no file is offered', b0.stops.length > 0 && b0.stops.every((x) => t.includes(x.name) && x.wrong.every((w) => t.includes(w))) && !(await has(page, B, 'Make the file')), JSON.stringify(b0.stops)); await shot(page, 'bank-stopped');
  let k = 0; for (const s of b0.stops) { const p = b0.people.find((x) => x.run_person_id === s.run_person_id); k += 1; for (const f of [{ kind: 'worker_no', number: String(99000000001000 + k) }, { kind: 'bank_account', number: iban(4000 + k), route_code: '899910101' }]) { const o = await send('/api/pay/contract', { person_id: p.person_id, note: 'Made up for the test', ...f }); const w = (await api('/api/pay/contracts')).waiting.find((x) => x.person_id === p.person_id && x.kind === f.kind) || o; await send('/api/pay/contract/answer', { id: w.id, answer: 'approve' }, 'haseeb'); } }
  await page.reload({ waitUntil: 'networkidle' }); await settle(page); t = await words(page, B);
  check('with everybody\u2019s papers in, the file is the whole run', t.includes(`In the next file ${aed(run.totals.transfer)}`) && await has(page, B, 'Make the file'), t.slice(0, 500));
  await press(page, B, 'Make the file'); await who(page, B, 'Haseeb'); await press(page, B, 'See what it holds'); await shot(page, 'bank-checked'); check('nothing is made by looking', (await api(`/api/pay/bank-file?run=${run.id}`)).files.length === 0);
  await press(page, B, 'Make it'); let d = await api(`/api/pay/bank-file?run=${run.id}`); const f1 = d.files[0]; t = await words(page, `${B} [data-file="1"]`);
  check('made: how many, how much, who and when', t.includes(`File 1: ${f1.people} drivers, ${aed(run.totals.transfer)}`) && /Made by Haseeb on .* at \d\d:\d\d/.test(t), t);
  const res = await fetch(base + await page.locator(`${B} [data-file="1"] a[download]`).getAttribute('href')); const text = await res.text(); const lines = text.trim().split(/\r?\n/);
  check('what is downloaded: a line for each driver and one for the company', lines.length === f1.people + 1 && lines.slice(0, -1).every((l) => l.startsWith('EDR,')) && lines.at(-1).startsWith('SCR,'), lines.at(-1));
  check('no whole account and no whole worker number is on the page or in the answer', (() => { const all = JSON.stringify(d); return !/AE\d{21}/.test(all) && !/9900000000\d{4}/.test(all); })() && !/AE\d{21}/.test(await page.content())); await shot(page, 'bank-made');
  const bad = f1.lines[0]; const X = `${B} [data-file="1"]`; await press(page, X, 'Type or load the bank\u2019s answer'); await page.selectOption(box('how'), 'one'); await page.selectOption(box('line'), String(bad.id)); await page.fill(box('why'), 'The account is closed'); await who(page, X, 'Haseeb'); await press(page, X, 'See what it records'); await press(page, X, 'Record it');
  check('one rejected: his name, what the bank said and what is not paid', (await words(page, X)).includes('The account is closed') && (await words(page, X)).includes(aed(bad.amount)), await words(page, X));
  await press(page, X, 'Type or load the bank\u2019s answer'); await page.selectOption(box('how'), 'all'); await who(page, X, 'Haseeb'); await press(page, X, 'See what it records'); await press(page, X, 'Record it'); t = await words(page, X); await shot(page, 'bank-answered');
  check('"everybody" is everybody who has no answer yet: the rejected one stays rejected', new RegExp(`accepted ${f1.people - 1} drivers and rejected 1 driver`).test(t), t);
  await press(page, B, 'Make another file'); await who(page, B, 'Haseeb'); await press(page, B, 'See what it holds'); check('a second file asks why', /Say why another file is needed/.test(await words(page, B)), await words(page, B));
  await page.fill(`${B} ${box('why')}`, 'His new account'); await press(page, B, 'See what it holds'); await press(page, B, 'Make it'); d = await api(`/api/pay/bank-file?run=${run.id}`); t = await words(page, `${B} [data-file="2"]`);
  check('and holds the one the bank rejected, with the reason', d.files.length === 2 && d.files[1].lines.length === 1 && d.files[1].lines[0].name === bad.name && /Reason: His new account/.test(t), t); await shot(page, 'bank-second');
  /* The run is recorded as paid, and then the bank sends him back. The run said
     only "Paid" and the file only "Not paid" (the review of 2026-12-27). */
  const day = dubaiDay(); const paid = await send('/api/pay/run/paid', { run_id: run.id, all: true, paid_on: day, ref: 'TT-0009' }); const back = await send('/api/pay/bank-file/answers', { file_id: d.files[1].id, answered_on: day, rows: [{ id: d.files[1].lines[0].id, answer: 'rejected', why: 'The name differs' }] });
  await page.reload({ waitUntil: 'networkidle' }); await settle(page); const at2 = await words(page, `${B} [data-file="2"]`); const his = await words(page, `tr:has-text("the bank rejected it: The name differs")`); await shot(page, 'bank-back-after-paid');
  check('paid, and then sent back: the file box says he is recorded as paid', paid.ok && back.ok && /recorded as paid on .*: undo his line/.test(at2), [JSON.stringify(paid), JSON.stringify(back), at2].join(' '));
  const at1 = await words(page, `${B} [data-file="1"]`); check('one instruction, and only where he was last: not in file 1, and no other file is asked for', !/undo|another file for them/i.test(at1) && !/another file for them/.test(at2) && /can be in no other file/.test(at2), [at1, at2].join(' // '));
  check('and his line in the run says what the bank said and what to do', his.includes(bad.name) && his.includes('If the money came back, undo his line and he comes in the next run'), his || await words(page));
  await close();
}

console.log('the switch closed: the reason, and nobody\u2019s name');
{
  const names = (await api('/api/pay/drivers')).people.map((x) => x.name); process.env.PAY_BY_DRIVER = 'closed'; const { page, close } = await open('today');
  for (const h of PAGES.filter((x) => !/rules/.test(x))) { await page.goto(`${base}/#${h}`); await settle(page); const t = await words(page); const seen = names.filter((n) => t.includes(n)); check(`${h}: no driver is named, and the page says why`, seen.length === 0 && /not shown yet|signing in is not required/.test(t), `${seen.join(', ')} | ${t.slice(0, 300)}`); if (h === 'end-of-service') await shot(page, 'closed-service'); }
  await page.goto(`${base}/#end-of-service/rules`); await settle(page); check('the rules of the law name nobody, and stay', /Article 51/.test(await words(page)) && !names.some((n) => page.url().includes(n)));
  const c = await fetch(`${base}/api/pay/bank-file/text?id=1`); check('and the file itself is closed too', !/EDR/.test(await c.text())); await close(); process.env.PAY_BY_DRIVER = 'practice';
}

console.log('nothing is wider than its screen');
for (const [w, ui] of [[390, 'phone'], [390, 'desktop'], [820, 'desktop']]) {
  const wide = []; const { page, close } = await open('today', { w, ui });
  for (const h0 of PAGES) { const h = h0 === 'pay-run' ? `${h0}?month=${M}` : h0; await page.goto(`${base}/?ui=${ui}#${h}`); await settle(page);
    const o = await page.evaluate(() => { const v = document.querySelector('#view') || document.body; /* a table may scroll in its own box, never on a phone */ const boxed = (e) => { for (let x = e.parentElement; x && x !== v; x = x.parentElement) if (/auto|scroll/.test(getComputedStyle(x).overflowX)) return innerWidth > 390; return false; }; const cut = [...v.querySelectorAll('td,.stmt *,.depnote')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !boxed(e); }).length; return { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, cut }; });
    if (o.over > 0 || o.cut) wide.push(`${h} ${o.over}px ${o.cut} cut`); if (!(await page.locator('[data-panel]').count())) wide.push(`${h} is empty`); if (w === 390) await shot(page, `${ui}-${h0.replace(/\W+/g, '_')}`); }
  await close(); check(`${ui} at ${w} px`, wide.length === 0, wide.join('; '));
}
check('nothing threw in the console', errs.length === 0, errs.join(' | '));
await browser.close(); srv.close();
console.log(`\n${fail ? '✗' : '✓'} stage10_pages: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

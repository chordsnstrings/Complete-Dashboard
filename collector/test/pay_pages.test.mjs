/* THE PAY PAGES in the browser: Pay rules, Driver pay, Pay run, Leave, Salik,
   Fine and Profit per driver (payrules.js, driverpay.js, payrun.js, leave.js,
   salik.js, fine.js, profitdriver.js, pay_ui.js; docs/MASTER-PLAN.md Stage 5),
   against mockapi.mjs, whose pay answers are the REAL routes over a made-up
   fleet (mock_pay.mjs). The sums and the money rules are proved without a
   browser in pay_engine, pay_facts and pay_run. Here:
     · each page answers its question in its first line, and a line that is not
       in yet says why instead of showing nought;
     · nothing is saved before the page said what saving does; the person who
       prepared a rule, a run or a fine is not the one who approves it;
     · with pay by driver not shown, no page names a driver beside his pay;
     · nothing is wider than 390 px, in both builds, nor than 820.

   PROVED BY TAKING THE CHANGE OUT (2026-12-25), each seen failing here:
   cost_ui.js, the sentence of the check kept open     → folded behind a note
   fine.js, the found driver added to the list         → back to "Choose"
   payrun.js, the "Not in this run" panel              → who was left out unseen
   driverpay.js, the reason on a line not in yet       → a bare dash
   pay_ui.js dayOf(), read as another time zone        → tomorrow's date
   pay_gate.js made to answer shown                    → names on ten pages
   payrules.js, the plans as a statement of amounts    → 5 px wide at 390
   payrun.js, `d.trial ? 0 :` out of the approval      → a button the server refuses
   payrun.js, the line "Plus taken before"             → a sum that does not add up
   driverpay.js, `ends` set to true                    → a month end from one day
   payrun.js, `|| stop.length ? 0` out of the approval → a button the server refuses
   salik.js, the three tiles with no statement loaded  → "0 are doubtful"
   pay_routes.js, an investor's whole month in a part  → AED 677 on nobody
   SHOTS=<dir> writes screenshots there. */
import './month_under_way.mjs';
import { app as mock } from '../mockapi.mjs';
import { launchChromium, pressed } from './browser.mjs';
import { dubaiDay } from '../api/public/tz.js';
import { monthOf, monthName } from '../api/period_lock.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${String(x).slice(0, 700)}`)); };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`; const SHOTS = process.env.SHOTS || null;
const THIS = monthOf(dubaiDay()); const M = monthOf(new Date(Date.parse(`${THIS}T12:00:00Z`) - 864e5).toISOString().slice(0, 10));
const api = async (p) => (await fetch(base + p)).json();
const aed = (v) => `AED ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const PAGES = ['driver-pay', 'pay-run', 'pay-rules', 'pay-rules/change', 'pay-rules/people', 'leave', 'salik', 'salik/doubtful', 'fine', 'profit-driver', 'month-close'];
await api('/api/pay/rules');                                   // the made-up fleet is built on the first question
const browser = await launchChromium(); const errs = [];
async function open(hash, { w = 1440, ui = 'desktop' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 1000 }, serviceWorkers: 'block', ...(ui === 'phone' ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(`${hash}: ${String(e).slice(0, 200)}`));
  await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForSelector('[data-panel], .kpi', { timeout: 4000 }).catch(() => {}); await page.waitForTimeout(400);
  return { page, close: () => ctx.close() };
}
const P = (k) => `[data-panel="${k}"]`; const box = (k) => `[data-field="${k}"] :is(input:not(.tl-i),select,textarea)`; const R = 'tr.g-formrow';
const words = async (page, sel = '#view') => ((await page.locator(sel).first().innerText({ timeout: 2000 }).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
const settle = (page) => page.waitForLoadState('networkidle').then(() => page.waitForTimeout(500))
  .then(() => page.waitForFunction(() => !/Loading\u2026/.test(document.querySelector('#view')?.innerText || document.body.innerText), null, { timeout: 5000 }).catch(() => {}));
const press = async (page, scope, name) => { await pressed(page.locator(scope).getByRole('button', { name, exact: true }).first()); await settle(page); };
const has = (page, scope, name) => page.locator(scope).getByRole('button', { name, exact: true }).first().isVisible().catch(() => false);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

console.log('Driver pay');
{
  const d = await api('/api/pay/drivers'); const { page, close } = await open('driver-pay'); const top = await words(page);
  check('the first line answers it: what the month has earned so far', top.includes(`If ${d.month_name.split(' ')[0]} ended today, driver pay would be ${aed(d.company.so_far ?? d.total?.so_far ?? 0)}`) || /ended today, driver pay would be AED [\d,]+\.\d\d/.test(top), top.slice(0, 300));
  check('a plan that is not paid by the company says so, and is not a nought', /Investor plan 2 not paid by the company/.test(await words(page, P('pay-plans'))), await words(page, P('pay-plans')));
  check('a hotel driver without a salary is missing, never a nought', /not typed yet/.test(await words(page, P('pay-hotel'))) && !/AED 0\.00/.test(await words(page, P('pay-hotel'))));
  check('the day it was worked out is the Dubai day', (await words(page, P('pay-plans'))).includes(`As of ${Number(d.worked_at.slice(8, 10))} `), await words(page, P('pay-plans')));
  const one = d.people.find((x) => x.plan === 'company' && x.pay != null && x.next);
  await page.locator(`${P('pay-company')} a`, { hasText: one.name }).first().click(); await settle(page);
  check('a driver opens his own sum, under his own name', (await words(page, '#viewTitle')) === one.name, await words(page, '#viewTitle'));
  const sum = await words(page, P('pay-sum'));
  check('every line of the sum is there, and a line not in yet says why', /Net Revenue AED/.test(sum) && /Less charging/.test(sum) && /Base AED/.test(sum) && /Less tolls not refunded — Not in yet\. The Salik statement/.test(sum), sum);
  check('where the base can end: the picture says it in words too', /So far AED .* Likely to end between AED/.test(await page.locator(`${P('pay-range')} svg`).getAttribute('aria-label')));
  check('the next step: what is missing, how many trips, what it is worth', /To reach \d+% AED/.test(await words(page, P('pay-next'))) && /trips? like his usual ones/.test(await words(page, P('pay-next'))) && /What reaching it is worth AED/.test(await words(page, P('pay-next'))), await words(page, P('pay-next')));
  /* In the first hours of a Dubai day nothing of it has been earned yet, and the
     page says so: this failed every night from midnight (found 2026-12-26). */
  const ch = (await api(`/api/pay/driver?person=${one.person_id}`)).result.changed; const said = await words(page, P('pay-changed'));
  check('and what changed since the last sum, or that nothing has', ch.lines.length ? /then, AED .* now/.test(said) : /Nothing changed\./.test(said), said);
  await close();
}

console.log('Pay rules: a change is prepared by one person and approved by another');
{
  const { page, close } = await open('pay-rules/change'); const F = P('pay-propose');
  await page.fill(box('kwh'), '1.35'); await page.fill(box('what_changed'), 'The wallet price went up');
  await page.locator(F).getByRole('button', { name: 'Haseeb', exact: true }).click(); await press(page, F, 'See what it will do'); await shot(page, 'rules-checked');
  const seen = await words(page, `${F} .c-check`);
  check('the check says what it does to a finished month before it is saved', /1\.35/.test(seen) && /AED [\d,]+\.\d\d/.test(seen), seen);
  check('nothing is saved by looking', (await api('/api/pay/rules')).waiting === 0 || (await api('/api/pay/rules')).versions.every((v) => !/wallet price/.test(v.why || '')));
  await press(page, F, 'Send it for approval'); const V = P('pay-versions');
  check('sent: it waits, and says for whom', /The wallet price went up/.test(await words(page, V)) && /Waits for a second person/.test(await words(page, V)), await words(page, V));
  const row = page.locator(`${V} tr`, { hasText: 'The wallet price went up' });
  await row.getByRole('button', { name: 'Approve', exact: true }).click(); await settle(page); await page.locator(R).getByRole('button', { name: 'Haseeb', exact: true }).click(); await press(page, R, 'Approve');
  check('the person who prepared it cannot approve it', /somebody else|another person|second person/i.test(await words(page, R)), await words(page, R)); await shot(page, 'rules-same-person');
  await page.locator(R).getByRole('button', { name: 'Ahsan', exact: true }).click(); await press(page, R, 'Approve');
  check('another person can, and it is in force from its month', /Ahsan/.test(await words(page, V)) && !/Waits for a second person/.test(await words(page, V)), await words(page, V));
  await close();
}

console.log('Pay run: worked out, decided, approved, paid, undone');
{
  const { page, close } = await open(`pay-run?month=${M}`); const F = P('run-prepare');
  check('no run yet: the page says so and offers one', (await words(page)).includes(`The pay run for ${monthName(M)} has not been worked out`));
  await page.locator(F).getByRole('button', { name: 'Haseeb', exact: true }).click(); await press(page, F, 'See what it will hold'); await shot(page, 'run-checked');
  check('the check says how many are ready and why the rest wait', /ready.*wait/.test(await words(page, `${F} .c-check`)) && await page.locator(`${F} .c-checks li`).count() >= 3, await words(page, `${F} .c-check`));
  await press(page, F, 'Work it out'); await shot(page, 'run-waiting');
  let d = await api(`/api/pay/run?month=${M}`); const by = (s) => d.runs[0].people.filter((x) => x.state === s);
  const W = P('run-waiting'); const stop = by('stopped')[0];
  check('a run, with who waits and who is stopped, each with its reason', (await words(page, W)).includes(stop.name) && by('waiting').every((x) => x.waits.length) && /The limit is 50%/.test(await words(page, W)), await words(page, W));
  check('the total does not hold them', (await words(page, P('run-total'))).includes(`To transfer ${aed(by('ready').reduce((a, x) => a + x.transfer, 0))}`), await words(page, P('run-total')));
  check('nobody is offered the approval while a limit stops somebody, and it says so', !(await has(page, P('run-steps'), 'Approve the ready ones')) && /stopped by a limit first/.test(await words(page, P('run-steps'))) && !/They hold nobody/.test(await words(page, W)), await words(page, P('run-steps')));
  await press(page, W, 'Decide'); await page.fill(box('take'), '5000'); await page.fill(box('why'), 'As agreed with him'); await page.locator(R).getByRole('button', { name: 'Hossam', exact: true }).click(); await press(page, R, 'See what he would get');
  check('more than there is, or over the limit, is asked about first', !(await has(page, R, 'Save the decision')), await words(page, R)); await shot(page, 'run-over');
  await page.fill(box('take'), '500'); await press(page, R, 'See what he would get'); const dec = await words(page, `${R} .c-check`); await press(page, R, 'Save the decision');
  d = await api(`/api/pay/run?month=${M}`); check('a named person decides, and he is ready with what stays owed', /500/.test(dec) && d.runs[0].people.find((x) => x.name === stop.name).state === 'ready', dec);
  /* One who waits for Uber alone (mock_pay.mjs leaves one trip without a fare). */
  const kn = d.runs[0].people.find((x) => x.may_be_known); const kr = page.locator(`${W} tr`, { hasText: kn.name }).first(); check('only who waits for Uber alone can be paid on what is known', (await page.locator(W).getByRole('button', { name: 'Pay on what is known', exact: true }).count()) === d.runs[0].people.filter((x) => x.may_be_known).length && kn.waits.every((x) => x.code === 'no_fare'), kn.waits);
  await kr.getByRole('button', { name: 'Pay on what is known', exact: true }).click(); await settle(page); await page.fill(`${R} ${box('known-why')}`, 'Uber never priced it'); await page.locator(R).getByRole('button', { name: 'Hossam', exact: true }).click(); await press(page, R, 'See what it does');
  const kw = await words(page, `${R} .c-check`); check('the check says what is paid now and what follows', /with Uber\u2019s own fee as the estimate/.test(kw) && kw.includes(aed(kn.transfer)) && /line of its own in the next run/.test(kw), kw); await shot(page, 'run-known');
  await press(page, R, 'Pay on what is known'); d = await api(`/api/pay/run?month=${M}`); check('that driver is ready, and it is said beside them', d.runs[0].people.find((x) => x.name === kn.name).state === 'ready' && /Paid on what is known\. The rest follows/.test(await words(page, P('run-people'))), await words(page, P('run-people')));
  const S = P('run-steps'); await press(page, S, 'Approve the ready ones'); await page.locator(S).getByRole('button', { name: 'Haseeb', exact: true }).click(); await press(page, S, 'See what approving writes');
  check('the person who worked it out cannot approve it', /somebody else|another person|second person/i.test(await words(page, `${S} .c-check`)) && !(await has(page, S, 'Approve')), await words(page, S));
  await page.locator(S).getByRole('button', { name: 'Ahsan', exact: true }).click(); await press(page, S, 'See what approving writes'); await shot(page, 'run-approving');
  await press(page, S, 'Approve'); d = await api(`/api/pay/run?month=${M}`); const n = by('approved').length;
  check('approved: the first line says how many and how much', (await words(page)).includes(`Approved: ${n} drivers, ${aed(d.runs[0].totals.transfer)} to transfer`), (await words(page)).slice(0, 400)); await shot(page, 'run-approved');
  check('after the approval, who was paid on what was known waits for Uber on a list', (await words(page, P('run-known'))).includes(kn.name) && /Waits for Uber/.test(await words(page, P('run-known'))), await words(page, P('run-known')));
  const L = P('run-people'); const first = by('approved').find((x) => x.name !== kn.name); const tr = () => page.locator(`${L} tr`, { hasText: first.name }).first();
  await tr().getByRole('button', { name: 'Record his payment', exact: true }).click(); await settle(page);
  await page.fill(box('amount'), String(first.transfer + 50)); await page.fill(box('ref'), 'TT-0001'); await page.locator(R).getByRole('button', { name: 'Haseeb', exact: true }).click(); await press(page, R, 'See what it records');
  check('a payment that is not what the run said needs a reason', !(await has(page, R, 'Record it')) && /why/i.test(await words(page, `${R} .c-check`)), await words(page, R));
  await page.fill(box('why'), 'Rounded up at the bank'); await press(page, R, 'See what it records'); await press(page, R, 'Record it'); await shot(page, 'run-paid-one');
  check('and the difference stands beside it', /AED 50\.00 over: Rounded up at the bank/.test(await words(page, L)), await words(page, L));
  await tr().getByRole('button', { name: 'Undo', exact: true }).click(); await settle(page); await page.fill(`${R} ${box('why')}`, 'Paid to the wrong account'); await page.locator(R).getByRole('button', { name: 'Ahsan', exact: true }).click(); await press(page, R, 'Undo it');
  d = await api(`/api/pay/run?month=${M}`); check('undone by a second line, and he can be in the next run', d.runs[0].people.find((x) => x.name === first.name).state === 'undone' && await page.locator(F).count() === 1 && (await words(page, P('run-out'))).includes('Paid to the wrong account') && (await words(page, P('run-out'))).includes('No category is set'), await words(page, R)); await shot(page, 'run-undone');
  await close();
}

console.log('Nothing is due, on Month close');
{
  const { page, close } = await open(`month-close/${M.slice(0, 7)}`); await settle(page); const U = P('close-unpaid'); const d = await api(`/api/pay/nothing-due?month=${M}`); const two = d.people.filter((x) => x.person_id).slice(0, 2);
  check('the drivers with no pay recorded are named, with their trips', d.people.length > 1 && (await words(page, U)).includes(two[0].name) && (await words(page, U)).includes(`${d.people.length} drivers who completed a booking`), await words(page, U));
  for (const x of two) await page.locator(`${U} [data-pick="${x.person_id}"]`).check(); check('two are chosen for one reason', (await words(page, U)).includes('Nothing is due to 2 drivers'), await words(page, U));
  await page.fill(`${U} ${box('nil-why')}`, 'Paid by the other company'); await page.locator(U).getByRole('button', { name: 'Haseeb', exact: true }).click(); await press(page, U, 'See what it does'); await shot(page, 'nothing-due');
  check('nothing is saved before the check is read', /Nothing is due to 2 drivers/.test(await words(page, `${U} .c-check`)) && !(await api(`/api/pay/nothing-due?month=${M}`)).said.length, await words(page, `${U} .c-check`));
  await press(page, U, 'Nothing is due'); check('said, by whom and why, and off the list', (await api(`/api/pay/nothing-due?month=${M}`)).said.length === 2 && /Paid by the other company/.test(await words(page, U)), await words(page, U));
  await page.locator(U).getByRole('button', { name: 'Take it back', exact: true }).first().click(); await settle(page); await page.fill(`${R} ${box('why')}`, 'They are owed two days'); await page.locator(R).getByRole('button', { name: 'Haseeb', exact: true }).click(); await press(page, R, 'Take it back');
  check('taken back with a reason', (await api(`/api/pay/nothing-due?month=${M}`)).said.length === 1); await close();
}

console.log('A trial month, and money given back');
{
  /* The practice month is paid, so the answer is changed on its way: the server's
     own side of both is in pay_by_hand and pay_run. */
  const TRIAL = `${monthName(M)} is a trial month: it is worked out, and nothing of it is approved or paid from here. The first month paid by the rules is January 2027.`;
  const { page, close } = await open('today'); let change = (d) => d;
  await page.route('**/api/pay/run?*', async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: change(await a.json()) }); });
  const at = async (f) => { change = f; await page.goto(`${base}/#today`); await settle(page); await page.goto(`${base}/#pay-run?month=${M}`); await settle(page); return words(page); };
  const wait = (d) => { const r = d.runs[0]; r.state = 'waiting'; r.approved_by = null; r.approved_at = null; r.paid = { drivers: 0, amount: 0, difference: 0, differ: 0 }; for (const x of r.people) if (['approved', 'paid'].includes(x.state)) Object.assign(x, { state: 'ready', paid_on: null, paid_amount: null }); d.runs = [r]; return d; };
  const offered = await at(wait); check('a month that is paid offers the approval', await has(page, P('run-steps'), 'Approve the ready ones') && !/trial/.test(offered), offered.slice(0, 300));
  const t = await at((d) => ({ ...wait(d), trial: TRIAL })); await shot(page, 'run-trial');
  check('a trial month says so in its first lines, and nobody is offered to approve it', t.includes('is a trial month') && /to transfer if it were paid/.test(t) && /Not approved and not paid this is a trial month/.test(t) && !(await has(page, P('run-steps'), 'Approve the ready ones')) && await has(page, P('run-steps'), 'Put it aside'), t.slice(0, 600));
  const g = await at((d) => { const r = wait(d).runs[0]; const x = r.people.find((y) => y.state === 'ready'); x.given_back = 300; x.transfer += 300; r.totals.given_back = 300; r.totals.transfer += 300; return d; });
  check('what an earlier run took and was undone is a line of its own, in the sum and in the table', /Plus taken before and undone since AED 300\.00/.test(await words(page, P('run-total'))) && /Given back/i.test(await words(page, P('run-people'))) && /AED 300\.00 of it is given back/.test(g), g.slice(0, 500));
  await page.route('**/api/pay/drivers*', async (r) => { const a = await r.fetch(); const d = await a.json(); for (const x of d.people) x.range = null; await r.fulfill({ response: a, json: d }); });
  await page.goto(`${base}/#today`); await settle(page); await page.goto(`${base}/#driver-pay`); await settle(page); const dp = await words(page);
  check('with nobody to draw a range for, no month end is named', /Where the month will end is not known yet: too few days to go by/.test(dp) && !/By month end it is likely/.test(dp) && /nothing to go by/.test(await words(page, P('pay-plans'))), dp.slice(0, 500));
  await page.route('**/api/pay/profit*', async (r) => { const a = await r.fetch(); const d = await a.json(); await r.fulfill({ response: a, json: { ...d, rows: [] } }); });
  await page.goto(`${base}/#profit-driver`); await settle(page); const pn = await words(page); check('and with nobody on the list, no line is called in', /Nobody has a trip or a cost/.test(pn) && !/every line is in\b/.test(pn), pn.slice(0, 500));
  const z = await at((d) => { const x = d.runs[0].people.find((y) => y.state === 'approved'); Object.assign(x, { state: 'paid', transfer: 0, paid_on: null, paid_amount: null }); return d; });
  check('nothing to transfer is not called paid', /Approved, nothing to transfer/.test(z), await words(page, P('run-people')));
  await close();
}

console.log('Profit per driver, now that a run is approved');
{
  const d = await api(`/api/pay/profit?month=${M}`); const { page, close } = await open(`profit-driver?month=${M}`); await page.locator(`${P('profit-drivers')} .foldbtn`).click(); /* fifteen first, since 2026-12-26 */ const T = await words(page, P('profit-drivers'));
  const full = d.rows.filter((r) => r.profit != null); const gap = d.rows.filter((r) => r.profit == null);
  check('drivers with every line have a figure, the others a reason in words', full.length > 0 && T.includes(aed(full[0].profit)) && gap.length > 0 && T.toLowerCase().includes(gap[0].missing[0].toLowerCase()), T.slice(0, 500));
  const now = await api(`/api/pay/profit?month=${THIS}`); const inv = now.rows.find((r) => r.investor && r.net_revenue != null); const day = Number(dubaiDay().slice(8)); const long = new Date(Date.UTC(Number(THIS.slice(0, 4)), Number(THIS.slice(5, 7)), 0)).getUTCDate();
  check('in a month that is not over an investor owes by its days, as on the Income Statement', Math.abs(inv.net_revenue - 3500 * day / long) < 0.02 && Math.abs(now.not_placed.net_revenue) < 0.02, JSON.stringify([inv.net_revenue, now.not_placed]));
  const part = (k) => d.rows.reduce((a, r) => a + (r[k] || 0), 0) + (d.not_placed[k] || 0);
  check('the drivers and what is on nobody come to the Income Statement, line for line', ['net_revenue', 'charging', 'driver_pay', 'salik_borne'].every((k) => Math.abs(part(k) - d.statement[k]) < 0.02 && T.includes(aed(k === 'net_revenue' ? d.statement[k] : -d.statement[k]).replace('AED -', '\u2212AED '))), JSON.stringify([['net_revenue', 'charging', 'driver_pay', 'salik_borne'].map((k) => [k, part(k), d.statement[k]]), T.slice(-300)])); await shot(page, 'profit'); await close();
}

console.log('Salik, crossing by crossing');
{
  const d = await api(`/api/salik?month=${M}`); const { page, close } = await open(`salik?month=${M}`); const sum = await words(page, P('salik-sum'));
  check('cost less refund is what drivers owe and what the company bears, on the page', sum.includes(`Not refunded ${aed(d.cost - d.refunded)}`) && Math.abs(d.cost - d.refunded - d.charged - d.left) < 0.005, sum);
  check('the ladder adds up to the statement: no crossing is in two rows', d.found.reduce((a, x) => a + x.crossings, 0) + d.doubtful.crossings === d.crossings && Math.abs(d.found.reduce((a, x) => a + x.amount, 0) + d.doubtful.amount - d.cost) < 0.005, JSON.stringify([d.found, d.doubtful, d.crossings]));
  const U = P('salik-uber'); const wk = await words(page, U); const shown = await page.locator(`${U} tbody tr`).count();
  check('what Uber\u2019s report was read for, week by week, with its total', shown === d.uber_weeks.length && shown > 4 && wk.includes(aed(d.uber_weeks.reduce((a, w) => a + w.amount, 0))) && d.uber_weeks.filter((w) => w.amount).every((w) => wk.includes(aed(w.amount))), wk.slice(0, 500));
  await page.route('**/api/salik?*', async (x) => { const r = await x.fetch(); const j = await r.json(); return x.fulfill({ response: r, json: { ...j, uber_weeks: [] } }); }); await page.reload(); await settle(page);
  check('\u2026and none read yet is said, with no zero', /has not been read for a week of .* yet/.test(await words(page, U)) && !/AED/.test(await words(page, U)), await words(page, U)); await page.unroute('**/api/salik?*');
  /* Uber's report of a week not in yet (the answer itself: pay_run section 4). */
  await page.route('**/api/salik?*', async (x) => { const r = await x.fetch(); const j = await r.json(); return x.fulfill({ response: r, json: { ...j, complete: false, waits_for: 'refunds', absent_reason: 'What Uber paid back of the tolls in the week of 7 December is not in yet, so what the drivers owe is not known.', refunded: null, charged: null, left: null, kept_over: null, reasons: [] } }); });
  await page.reload(); await settle(page); await page.locator(U).evaluate((e) => e.remove()); /* a week read with no refund is a true zero */ const late = await words(page); await shot(page, 'salik-late'); check('while Uber\u2019s report is missing: the cost, the week, and no figure of who owes', /What the platforms paid back is not all in yet/.test(late) && /in the week of 7 December is not in yet/.test(late) && (late.match(/waits for Uber.s report/g) || []).length === 3 && !/null|undefined|NaN|AED 0\.00/.test(late) && !/Load a Salik statement\. Until the whole month/.test(late) && /Shown once Uber.s report of the whole month is in/.test(late), late.slice(0, 700));
  await page.unroute('**/api/salik?*'); await page.reload(); await settle(page);
  const inv = d.by_driver.find((x) => x.plan === 'investor'); const whole = await words(page); check('an investor owes his own tolls: a row of what is left, and it says the app does not collect them', d.reasons.some((r) => r.key === 'investor' && r.amount > 0) && Math.abs(d.reasons.reduce((a, r) => a + r.amount, 0) - d.left) < 0.005 && /not collected yet/.test(whole), whole.slice(0, 900));
  await page.goto(`${base}/#salik/${inv.person_id}?month=${M}`); await settle(page); check('\u2026and so does his own page', /He is an investor and pays his own tolls: AED [\d,.]+, less AED [\d,.]+ the platforms refunded\. The app does not collect this from him yet/.test(await words(page)), (await words(page)).slice(0, 500)); await page.goto(`${base}/#salik?month=${M}`); await settle(page);
  await page.locator(P('salik-found')).getByRole('link', { name: 'Decide them', exact: true }).click(); await settle(page); const D = P('salik-decide');
  const c0 = (await api(`/api/salik/doubtful?month=${M}`)).counts.ask;
  await page.locator(`${D} .pay-tick input`).nth(0).check(); await page.locator(`${D} .pay-tick input`).nth(1).check();
  check('what is chosen is counted, with its money', /2 crossings/.test(await words(page, D)) && /AED 8\.00/.test(await words(page, D)), (await words(page, D)).slice(0, 300));
  await page.locator(D).getByRole('button', { name: 'The company\u2019s', exact: true }).click(); await page.fill(`${D} ${box('why')}`, 'The car was at the garage'); await page.locator(D).getByRole('button', { name: 'Haseeb', exact: true }).click();
  await press(page, D, 'See what it will do'); await shot(page, 'salik-checked'); await press(page, D, 'Save the decision');
  const c1 = (await api(`/api/salik/doubtful?month=${M}`)).counts; check('decided by a named person, and off the list', c1.ask === c0 - 2 && c1.decided >= 2 && /The car was at the garage/.test(await words(page)), JSON.stringify([c0, c1]));
  await page.goto(`${base}/#salik/doubtful?month=${THIS}`); await settle(page); const none = await words(page);
  check('no statement: nothing is counted as doubtful, and it is said why', /No Salik statement for .* is loaded/.test(none) && await page.locator('[data-tile="sd-ask"], .kpi').count() === 0 && !/AED 0\.00/.test(none), none.slice(0, 300));
  await page.goto(`${base}/#salik/2?month=${THIS}`); await settle(page); check('and one driver\u2019s page says which of the two it is', /No Salik statement for .* is loaded, so his crossings are not known/.test(await words(page)) && !/No crossing in/.test(await words(page)), (await words(page)).slice(0, 300));
  const one = d.by_driver.find((x) => x.pays); await page.goto(`${base}/#salik/${one.person_id}?month=${M}`); await settle(page); await shot(page, 'salik-one');
  check('one driver: every crossing, the car and how we know', (await words(page, '#viewTitle')) === one.name && /booking was running, \d\d:\d\d to \d\d:\d\d/.test(await words(page, P('salik-crossings'))), (await words(page, P('salik-crossings'))).slice(0, 300));
  await close();
}

console.log('a fine: who had the car, and who pays');
{
  const list = await api('/api/fines'); const f0 = list.rows[0]; const { page, close } = await open('fine'); const F = P('fine-form');
  await page.fill(box('number'), 'DP-2002'); await page.fill(box('plate'), f0.plate); await page.fill(box('amount'), '300'); await page.fill(box('day'), f0.at.slice(0, 10)); await page.fill(box('time'), f0.at.slice(11, 16)); await page.locator(box('time')).blur(); await settle(page); await page.waitForTimeout(600);
  const who = await words(page, F); check('the car and the minute find the driver, with what it rests on', who.includes(`The driver ${f0.name} The app is sure`) && /How we know The same driver before and after|How we know A booking was running/.test(who), who.slice(0, 700));
  check('and he is filled in, for a person to agree', await page.locator(`${F} select option:checked`).allInnerTexts().then((x) => x.some((t) => t.includes(f0.name)))); await shot(page, 'fine-who');
  await page.fill(box('reason'), 'Speeding'); await page.locator(`${F} input[type=file]`).setInputFiles({ name: 'notice.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }); await page.locator(F).getByRole('button', { name: 'Haseeb', exact: true }).click(); await press(page, F, 'See what it will do'); await press(page, F, 'Save the fine');
  const L = P('fine-list'); check('saved: it waits for a person to say who pays', /DP-2002/.test(await words(page, L)) && (await api('/api/fines')).rows.find((x) => x.number === 'DP-2002')?.state === 'open', await words(page, L));
  await page.locator(`${L} tr`, { hasText: 'DP-2002' }).getByRole('button', { name: 'The driver pays', exact: true }).click(); await settle(page);
  await page.fill(`${R} ${box('why')}`, 'He was driving and agrees'); await page.locator(R).getByRole('button', { name: 'Haseeb', exact: true }).click(); await press(page, R, 'See what it will do'); await shot(page, 'fine-decide');
  check('the person who typed it cannot decide it', /Someone other than the person who recorded the fine/.test(await words(page, `${R} .c-check`)), await words(page, R));
  await page.locator(R).getByRole('button', { name: 'Ahsan', exact: true }).click(); await press(page, R, 'See what it will do'); await press(page, R, 'Save the decision');
  check('decided: one charge to one driver', (await api('/api/fines')).rows.find((x) => x.number === 'DP-2002')?.state === 'driver pays', await words(page, L)); await shot(page, 'fine-decided');
  await close();
}

console.log('leave: recorded, and undone, never edited');
{
  const { page, close } = await open('leave'); const F = P('leave-form'); const L = P('leave-list'); const before = await page.locator(`${L} tbody tr`).count();
  await press(page, F, 'See what it will do'); check('an empty form says what it needs', /Choose/.test(await words(page, `${F} .c-check`)), await words(page, F));
  await page.selectOption(box('person'), { index: 3 }); await page.locator(F).getByRole('button', { name: 'Annual leave', exact: true }).click(); await page.locator(F).getByRole('button', { name: 'Hossam', exact: true }).click(); await press(page, F, 'See what it will do'); await press(page, F, 'Save it');
  check('one more line, with its days and who typed it', await page.locator(`${L} tbody tr`).count() === before + 1, await words(page, L));
  await page.locator(`${L} tr`, { hasText: 'Hossam' }).first().getByRole('button', { name: 'Undo', exact: true }).click(); await settle(page); await page.fill(`${R} ${box('why')}`, 'Wrong driver'); await press(page, R, 'Undo it');
  check('undone with a reason', await page.locator(`${L} tbody tr`).count() <= before + 1 && !(await page.locator(`${L} tr`, { hasText: 'Hossam' }).getByRole('button', { name: 'Undo', exact: true }).count()), await words(page, L)); await shot(page, 'leave-undone');
  await close();
}

/* The Pay tab of the driver's page is the page of one driver, inside his page
   (test/driver_tabs_agree.test.mjs holds the two to one set of figures over the
   real routes). REVERSIONS: hand the tab's own renderer a second sum and "the
   same pay" fails; give a driver with no plan the investor's tile again and
   "owes nothing" fails; print the pay under a closed switch and the last check
   of the closed section fails. */
console.log('the Pay tab of the driver\u2019s page');
{
  const paid = (await api('/api/pay/drivers')).people.find((x) => x.plan === 'company' && x.person_id > 400); const { page, close } = await open(`driver/p${paid.person_id}/pay`); await settle(page);
  const t = await words(page);
  check('the first line answers what he would get, for the month it names', new RegExp(`would get about ${aed(paid.pay).replace('.', '\\.')}`).test(t) || t.includes(aed(paid.pay)), `${aed(paid.pay)} | ${t.slice(500, 1500)}`);
  check('it says the month is a whole one, whatever dates are chosen', /Pay is worked out for a whole month/.test(t));
  check('the tab is one of the driver\u2019s own', await page.locator('.tabs a.on[href*="/pay"]').count() === 1);
  await shot(page, 'driver-tab-pay');
  const none = (await api('/api/pay/drivers')).people.find((x) => x.plan === 'none').person_id; await page.goto(`${base}/#driver/p${none}/pay`); await settle(page); const u = await words(page);
  check('a driver with no plan: Driver pay is absent with the reason, and he owes nothing', /Driver pay no category is set, so no pay plan applies/.test(u) && !/owes a month/i.test(u), u.slice(600, 1600));
  await shot(page, 'driver-tab-pay-no-plan'); await close();
}

console.log('the switch closed: the rules, the reason, and nobody\u2019s name');
{
  const names = (await api('/api/pay/drivers')).people.map((x) => x.name); process.env.PAY_BY_DRIVER = 'closed';
  const { page, close } = await open('today'); const at = async (h) => { await page.goto(`${base}/#${h}`); await settle(page); return words(page); };
  for (const h of ['driver-pay', 'driver-pay/2', 'pay-run', 'leave', 'profit-driver', 'pay-rules', 'pay-rules/people', 'salik', 'salik/2']) {
    const t = await at(h); const seen = names.filter((n) => t.includes(n));
    check(`${h}: no driver is named, and the page says why`, seen.length === 0 && /not shown yet|signing in is not required/.test(t), `${seen.join(', ')} | ${t.slice(0, 300)}`);
    if (h === 'driver-pay') { check('it says what opens it, and shows the steps of the plan', /Owner turns it on/.test(t) && /20%/.test(t) && /35%/.test(t), t.slice(0, 600)); await shot(page, 'closed-driver-pay'); }
    if (h === 'salik') { check('the company\u2019s own Salik totals stay', /AED [\d,]+\.\d\d/.test(await words(page, P('salik-sum')))); await shot(page, 'closed-salik'); }
  }
  const tab = await at('driver/p401/pay'); check('the Pay tab under a closed switch: the reason and the way to the rules, and no amount of his', /Pay by driver is built and not shown yet/.test(tab) && /Pay rules, open to everybody/.test(tab)
    && !/AED [\d,]+/.test(tab.slice(tab.indexOf('Pay by driver is built'))), tab.slice(tab.indexOf('Pay by driver is built'), 900));
  const t = await at('salik/doubtful'); check('crossings to decide stay, as they say who may have driven and nothing about pay', await page.locator(P('salik-decide')).count() === 1 && !/base|share|Driver pay/.test(t), t.slice(0, 300));
  await close(); process.env.PAY_BY_DRIVER = 'practice';
}

console.log('nothing is wider than its screen');
const one = (await api('/api/pay/drivers')).people.find((x) => x.plan === 'company' && x.next).person_id;
for (const [w, ui] of [[390, 'phone'], [390, 'desktop'], [820, 'desktop']]) {
  const wide = []; const { page, close } = await open('today', { w, ui });
  for (const h0 of [...PAGES, `driver-pay/${one}`, `salik/${one}`]) { const h = /pay-run|profit/.test(h0) ? `${h0}?month=${M}` : h0; await page.goto(`${base}/?ui=${ui}#${h}`); await settle(page);
    const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if (o > 0) wide.push(`${h} ${o}px`); if (!(await page.locator('[data-panel]').count())) wide.push(`${h} is empty`); if (w === 390) await shot(page, `${ui}-${h0.replace(/\W+/g, '_')}`); }
  await close(); check(`${ui} at ${w} px`, wide.length === 0, wide.join('; '));
}
check('nothing threw in the console', errs.length === 0, errs.join(' | '));
await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

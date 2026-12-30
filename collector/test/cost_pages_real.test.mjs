/* THE COST BOOK'S PAGES against the REAL routes (api/cost_routes.js,
   api/where_money_routes.js) over the real schema, driven in the browser.
   test/cost_pages.test.mjs uses the made-up cost book (mock_costs.mjs); a mock
   that drifted from the server would let a form pass there and be refused
   beside a real bill, so the whole month is walked here with nothing between:
   the two totals are typed, a second person approves them, Gross Profit
   appears; a Salik file replaces a typed total; a fine is split, the driver's
   part is decided and lands on his account; every gap is answered and the month
   is closed; and what the database holds is what the pages said.
   Made-up cars and people only. The frame round the page is mockapi.mjs's.

   PROVED BY TAKING THE CHANGE OUT (2026-12-25), each seen failing here: the
   shares left out of recordcost.js's body; `covers_to` sent under another name
   by salikstatement.js; and the server naming the approve page 'cost-book'
   again, which the menu does not have. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { app as mock } from '../mockapi.mjs';
import { launchChromium, pressed } from './browser.mjs';
import { closeMonth } from './close_month.mjs';
import { dubaiDay } from '../api/public/tz.js';
import { monthOf, monthEnd, monthName } from '../api/period_lock.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const today = dubaiDay(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const M = monthOf(plus(monthOf(today), -1)); const E = monthEnd(M); const at = (d) => `${d}T10:00:00+04`;
await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10001','ecosine','Make','Model',2023,'MADEUPVIN1'), ('T10002','egari','Make','Model',2023,'MADEUPVIN2')`);
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'), ('uber','U-2',2,'human')`);
let k = 0;
for (const [fleet, who, plate, d] of [['ecosine', 'U-1', 'T10001', M], ['egari', 'U-2', 'T10002', plus(M, 1)]]) {
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, raw)
     VALUES ('uber',$1,$2,$3,'Test Driver',$4,$5,$5,'completed',1000,'card','AED',$6::jsonb)`, [fleet, `x${k += 1}`, who, plate, at(d), JSON.stringify({ uber_payments: { service_fee: -250 } })]);
  await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES ('uber',$1,$2,'statement',0,750,0,0,0,0,0)`, [fleet, d]);
}
for (let d = M; d <= E; d = plus(d, 1)) await q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_excl_vat, cost_incl_vat) VALUES ($1,'y1',$2,10,1,1.05)`, [`c${d}`, at(d)]);
await q(`INSERT INTO source_state (source, fleet_id, key, value) VALUES ('yocharge','-','sessions_through',$1)`, [JSON.stringify(today)]);

const real = await mountAll(pg); const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium(); const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage();
const errs = []; const bad = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
await page.route(/\/api\/(costs\/|finance\/income-statement|ledger\/(people|receipt))/, async (r) => { const u = new URL(r.request().url()); const resp = await r.fetch({ url: `http://127.0.0.1:${real.port}${u.pathname}${u.search}` }); if (resp.status() >= 500) bad.push(`${u.pathname} ${resp.status()} ${(await resp.text()).slice(0, 200)}`); return r.fulfill({ response: resp }); });
const go = async (hash) => { await page.goto('about:blank'); await page.goto(`${base}/?ui=desktop#${hash}`, { waitUntil: 'networkidle' }); await page.waitForSelector('[data-panel]', { timeout: 20000 }); await page.waitForTimeout(400); };
const P = (n) => `[data-panel="${n}"]`; const box = (n) => `[data-field="${n}"] :is(input:not(.tl-i),select,textarea)`; const R = 'tr.g-formrow';
const words = async (sel = '#view') => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
const press = async (scope, name) => { await pressed(page.locator(scope).getByRole('button', { name, exact: true }).first()); await page.waitForTimeout(700); };
const inc = `income?from=${M}&to=${E}`;

console.log('what is missing, before anything is typed');
/* The made-up cost book listed driver pay; the server did not, and this page
   said "everything it needs" beside a pay that was never recorded. REVERSION
   (2026-12-25): `missing` out of the last line of payLine(), and
   `&& !d.finished` out of missing.js, each fail their own check. */
await q(`UPDATE source_state SET value = $1 WHERE source = 'yocharge'`, [JSON.stringify(plus(E, -1))]); await q(`DELETE FROM charging_session WHERE id = ANY($1)`, [[`c${E}`, `c${plus(E, -1)}`]]);
await go(`missing?month=${M}`); { const g = await words(P('missing-gross'));
  check('driver pay is on the list, once a fleet', (g.match(/Driver pay, /g) || []).length === 2, g);
  check('charging not read yet in a finished month waits for PowerDrive, not for the days to be over', /not read yet/.test(g) && /when PowerDrive sends it/.test(g) && !/when the days are over/.test(g), g); }
await q(`UPDATE source_state SET value = $1 WHERE source = 'yocharge'`, [JSON.stringify(today)]);
for (const d of [plus(E, -1), E]) await q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_excl_vat, cost_incl_vat) VALUES ($1,'y1',$2,10,1,1.05)`, [`c${d}`, at(d)]);

console.log('the two totals');
await go(inc); check('before: no Gross Profit', /Gross Profit — /.test(await words(P('income-cost'))), await words(P('income-cost')));
await go('monthly-totals'); const F = P('monthly-totals');
await page.fill(box('pay-ecosine'), '300'); await page.fill(box('people-ecosine'), '1'); await page.fill(box('pay-egari'), '200'); await page.fill(box('people-egari'), '1'); await page.fill(box('salik-ecosine'), '80'); await page.fill(box('salik-egari'), '20'); await page.fill(box('no-proof'), 'Made up for a test');
await press(F, 'Ahsan'); await press(F, 'See what it will do'); check('the check: pay waits, and Salik counts at once', /Counts once a second person approves it/.test(await words(F)) && /Counts at once/.test(await words(F)) && (await q('SELECT 1 FROM cost_entry')).length === 0, await words(`${F} .c-check`));
await press(F, 'Save and send for approval'); check('four entries, and none approved', (await q('SELECT 1 FROM cost_entry WHERE approved_by IS NULL')).length === 4, await words());
for (let i = 0; i < 2; i += 1) { await press(P('monthly-list'), 'Approve'); await press(R, 'Haseeb'); await press(R, 'Approve'); }
await go(inc); const days = Number(E.slice(8)); const money = (v) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
check('Gross Profit is Net Revenue less the three, to the fils', (await words(P('income-cost'))).includes(`Gross Profit at least AED ${money(1500 - 1.05 * days - 600)}`), await words(P('income-cost')));

console.log('a Salik file in place of a typed total');
await go('salik-statement'); const S = P('salik-load'); await page.locator(`${S} details.f-other > summary`).click(); await press(S, 'Ahsan');
const csv = ['Date,Time,Gate,Plate,Amount', `${M.slice(0, 8)}14,08:01:00,Gate A,T10002,8.00`, `${M.slice(0, 8)}15,09:30:00,Gate B,T10002,17.00`].join('\n');
await page.setInputFiles(box('file'), { name: 'made-up.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) }); await page.waitForTimeout(800); await press(S, 'Read the file');
await page.fill(box('stated_total'), '25'); await page.fill(box('account'), 'TEST-1'); await page.selectOption(box('fleet_id'), 'egari');
check('the days it covers start as the whole month', await page.inputValue(box('covers_from')) === M && await page.inputValue(box('covers_to')) === E, await words(S));
await press(S, 'See what it will do'); check('it says which typed total it replaces', /It replaces the AED 20\.00 typed for/.test(await words(`${S} .c-check`)), await words(`${S} .c-check`)); await press(S, 'Save the statement');
check('its crossings are kept, with no driver named', (await q('SELECT 1 FROM toll_crossing WHERE live')).length === 2);
await go(inc); check('Salik paid is the typed 80 and the statement\u2019s 25', /Less Salik paid −AED 105\.00/.test(await words(P('income-cost'))), await words(P('income-cost')));

console.log('a fine, and who pays it');
await go('record-cost?type=traffic_fine'); const C = P('record-cost'); await page.waitForTimeout(300);
check('the kind asked for in the address is chosen', await page.inputValue(box('category')) === 'traffic_fine');
await page.fill(box('bill_date'), M); await page.fill(box('net'), '600'); await page.fill(box('plate'), 'T10001'); await page.fill(box('description'), 'Speeding, made up'); await page.fill(box('no-proof'), 'Made up for a test'); await press(C, 'Somebody pays a part');
check('the only driver with bookings on it is suggested', await page.inputValue(box('part-person')) === '1', await words(C));
await page.fill(box('part-company'), '200'); await page.fill(box('part-driver'), '400'); await page.fill(box('part-why'), 'He was driving'); await press(C, 'Ahsan'); await press(C, 'See what it will do');
check('without a picture it says he cannot be charged', /only with a picture of the bill/.test(await words(`${C} .c-check`)), await words(`${C} .c-check`));
await page.setInputFiles(box('proof'), { name: 'bill.png', mimeType: 'image/png', buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } }) }); await page.waitForTimeout(500); await press(C, 'See what it will do');
check('the check shows both parts', /The company AED 200\.00 Test Driver One AED 400\.00/.test(await words(`${C} .c-check`)), await words(`${C} .c-check`)); await press(C, 'Save the cost');
check('nothing is on his account yet', (await q('SELECT 1 FROM driver_ledger')).length === 0);
await go(`missing?month=${M}`); await press(P('missing-decide'), 'The driver pays'); await page.fill(`${R} ${box('why')}`, 'He agreed'); await press(R, 'Haseeb'); await press(R, 'Charge the driver');
const led = await q('SELECT amount::float AS amount, person_id::int AS p, type_code FROM driver_ledger'); check('one line on his account, for his part', led.length === 1 && Math.abs(led[0].amount) === 400 && led[0].p === 1 && led[0].type_code === 'traffic_fine', [led, await words(P('missing-decide'))]);

console.log('the month');
{
  const M1 = P('missing-operating'); await page.fill('body', '').catch(() => {});
  await go(`record-cost`); await page.selectOption(box('category'), 'office_rent'); await page.fill(box('bill_date'), M); await page.fill(box('service_from'), M); await page.fill(box('service_to'), E); await page.fill(box('net'), '2000'); await page.fill(box('vat'), '100'); await page.fill(box('description'), 'Office rent'); await page.fill(box('no-proof'), 'Made up for a test'); await press(C, 'Ahsan'); await press(C, 'See what it will do'); await press(C, 'Save and send for approval');
  await go(`missing?month=${M}`); const to = await page.locator(M1).getByRole('link', { name: 'Approve it' }).first().getAttribute('href'); await go(to.slice(1));
  await press(P('cost-waiting'), 'Approve'); await press(R, 'Haseeb'); await press(R, 'Approve'); check('Approve it leads to the page that approves', (await q(`SELECT 1 FROM cost_entry WHERE category = 'office_rent' AND approved_by = 'haseeb'`)).length === 1, `${to} ${await words()}`);
  await go(`missing?month=${M}`);
  for (let i = 0; i < 10 && await page.locator(M1).getByRole('button', { name: 'Set aside', exact: true }).count(); i += 1) { await press(M1, 'Set aside'); await page.fill(`${R} ${box('why')}`, 'Made up for a test'); await press(R, 'Hossam'); await press(R, 'Set it aside'); }
  check('nothing is missing, and it leads to Month close', /Nothing is missing here\. Two people close the month, on Month close/.test(await words(P('missing-close'))), await words(M1));
  /* Month close wants two people and a reason for every check that is not a
     cost (company_pages_real.test.mjs walks its page): here it is only closed. */
  const post = (path, body, by) => fetch(`http://127.0.0.1:${real.port}/api/costs/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const shut = await closeMonth(post, (path) => fetch(`http://127.0.0.1:${real.port}${path}`).then((r) => r.json()), M, { asker: 'haseeb', closer: 'hossam' }); check('and it closes', shut.status === 200, JSON.stringify(shut.body)); await go(`missing?month=${M}`); check('the page says who closed it', /Hossam closed it on/.test(await words(P('missing-close'))), await words(P('missing-close')));
  check('closed in the database, by that name', (await q(`SELECT by_whom FROM period_lock_event WHERE action = 'closed'`))[0]?.by_whom === 'hossam');
  await go(inc); const o = await words(P('income-operating')); const op = 1500 - 1.05 * days - 500 - 105 - 200 - 2100;
  check('Operating Profit is there, with only the company\u2019s part of the fine', o.includes(`Less Vehicle costs −AED 200.00`) && o.includes(`Operating Profit at least ${op < 0 ? '−' : ''}AED ${money(Math.abs(op))}`), o);
}
check('no answer was a server error', bad.length === 0, bad.join(' | ')); check('nothing threw', errs.length === 0, errs.join(' | '));
await browser.close(); srv.close(); await real.close?.();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

/* THE CAR FILE'S PAGES against the REAL routes (api/car_routes.js,
   api/car_handover.js, api/car_statement.js, api/papers.js) over the real
   schema, driven in the browser: Record > Car file, Papers due, Handover,
   Profit per car. docs/MASTER-PLAN.md Stage 7.
   ─────────────────────────────────────────────────────────────────────────
   A form that passes on a made-up answer can still be refused beside a real
   car, so nothing stands between the page and the server here but the frame
   round the page (mockapi.mjs). What each page said is compared with what the
   database then holds. The arithmetic is test/car_file.test.mjs, papers_due and
   car_handover. Made-up cars, people and plates only. SHOTS=<dir> writes
   screenshots there.

   REVERSIONS, each run 2026-12-25 and seen failing as named, then put back:
     car_ui.js holdingForm, `needs_second` out of the button's words → "above
       the limit the button says it is sent for approval";
     papersdue.js, `&& !p.excused` out of `expired` → "set aside, he leaves the
       count";
     handover.js, `unsigned_why` out of the body → the server asks for it
       again and "the check says what changes from then" fails;
     handover.js, the code words left in the error → "a handover that is not
       there says so in words";
     recordcar.js, `order` out of the sheet's map → a month-first list is read
       as day first: "with the date read the way it was confirmed";
     profitcar.js, the not-placed column out → "a cost on no car is a line";
     profitcar.js, the count out of the reason under a gap → "the reason shown
       says how many it holds for";
     profitcar.js, `.month` out of the first line → "the first line names the
       month it is about". */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { app as mock } from '../mockapi.mjs';
import { launchChromium, pressed } from './browser.mjs';
import { dubaiDay } from '../api/public/tz.js';
import { monthOf, monthEnd, monthName } from '../api/period_lock.js';
import { syncCars } from '../src/car_file.js';
import { refreshLifetime } from '../src/rollup.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 900)}`)); };
const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const today = dubaiDay(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const M = monthOf(plus(monthOf(today), -1)); const E = monthEnd(M); const at = (d, hm = '10:00') => `${d}T${hm}:00+04`; const Y0 = `${Number(M.slice(0, 4)) - 1}${M.slice(4)}`;
await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10001','ecosine','Make','Model',2023,'MADEUPVIN1'), ('T10002','egari','Make','Model',2023,'MADEUPVIN2'), ('T10003','ecosine','Make','Model',2024,'MADEUPVIN3')`);
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'), ('uber','U-2',2,'human')`);
await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, licence_expires, updated_at) VALUES ('uber','U-1','ecosine','Test Driver One',$1,now()), ('uber','U-2','egari','Test Driver Two',$2,now())`, [plus(today, -30), plus(today, -12)]);
let k = 0;
for (const [fleet, who, name, plate, d, price] of [['ecosine', 'U-1', 'Test Driver One', 'T10001', M, 1000], ['egari', 'U-2', 'Test Driver Two', 'T10002', plus(M, 1), 1000], ['ecosine', 'U-1', 'Test Driver One', 'T10001', plus(today, -2), 60]]) {
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, raw) VALUES ('uber',$1,$2,$3,$4,$5,$6,$6,'completed',$7,'card','AED',$8::jsonb)`, [fleet, `x${k += 1}`, who, name, plate, at(d), price, JSON.stringify({ uber_payments: { service_fee: -price / 4 } })]);
  await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES ('uber',$1,$2,'statement',0,0,0,0,0,0,0) ON CONFLICT DO NOTHING`, [fleet, d]);
}
for (let d = M; d <= E; d = plus(d, 1)) await q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_excl_vat, cost_incl_vat, plate) VALUES ($1,'y1',$2,10,1,1,$3)`, [`c${d}`, at(d), d === M ? null : 'T10001']);
await q(`INSERT INTO source_state (source, fleet_id, key, value) VALUES ('yocharge','-','sessions_through',$1)`, [JSON.stringify(today)]);
await q(`INSERT INTO vehicle_document (platform, vehicle_ext_id, doc_type, plate, fleet_id, status, expires_at) VALUES ('uber','v1','Vehicle Registration Form','T10001','ecosine','EXPIRED',NULL), ('uber','v2','Vehicle Registration Form','T10002','egari','ACTIVE',$1::date::timestamp AT TIME ZONE 'Asia/Dubai')`, [plus(today, 20)]);
await syncCars(q); await refreshLifetime({ query: (t, p) => pg.query(t, p) });

const real = await mountAll(pg); const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium(); const errs = []; const bad = []; const SHOTS = process.env.SHOTS || null;
const CLASSES = ['ID', 'CT', 'EARN', 'COND', 'ACCUSE', 'REV', 'BK', 'LOC', 'VEH', 'SYS', 'HR', 'CASH', 'GAR', 'COST', 'PAY'];
const meAs = (caps) => { const lv = Object.fromEntries(CLASSES.map((c) => [c, 'F'])); return { mode: 'open', fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], now: new Date().toISOString(), signedIn: true, kind: 'user', user: { id: 41, email: 'test.auditor@example.test', name: 'Test Auditor', prefs: {}, totp: false }, restricted: null, mfaRequired: false, owner: false, preview: null, roles: ['AUD'], grants: [], teams: [],
  access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps, capsAny: caps, scope: ['ecosine', 'egari'], allScope: true, preview: null }, stepupFresh: true }; };
async function open({ w = 1440, ui = 'desktop', me = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block', ...(ui === 'phone' ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage(); page.setDefaultTimeout(6000); page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  if (me) await page.route('**/api/auth/me*', (r) => r.fulfill({ json: me }));
  await page.route(/\/api\/(cars\/|costs\/|export\/car|finance\/income-statement|compliance\/drivers|ledger\/(people|receipt)|people\/names|picture\/)/, async (r) => { const u = new URL(r.request().url()); const resp = await r.fetch({ url: `http://127.0.0.1:${real.port}${u.pathname}${u.search}` }); if (resp.status() >= 500) bad.push(`${u.pathname} ${resp.status()} ${(await resp.text()).slice(0, 200)}`); return r.fulfill({ response: resp }); });
  const go = async (hash) => { await page.goto('about:blank'); await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForSelector('#view [data-panel], #view .callout, #view .note, #view .verdict, .pbody', { timeout: 20000 }); await page.waitForTimeout(400); };
  const words = async (sel = '#view') => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const press = async (scope, name) => { await pressed(page.locator(scope).getByRole('button', { name, exact: true }).first()); await page.waitForTimeout(650); };
  const has = (scope, name) => page.locator(scope).getByRole('button', { name, exact: true }).first().isVisible().catch(() => false);
  return { page, go, words, press, has, close: () => ctx.close() };
}
const P = (n) => `[data-panel="${n}"]`; const box = (n) => `[data-field="${n}"] :is(input:not(.tl-i),select,textarea)`; const R = 'tr.g-formrow';
const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); };
const D = await open(); const { page, go, words, press, has } = D;

console.log('how a car is held');
{
  const F = P('record-car');
  await go('record-car'); check('the first line counts the cars with no file', /0 of 3 cars have their ownership recorded/.test(await words()) && /3 cars still need it/.test(await words()), (await words()).slice(0, 500));
  await go('record-car?plate=T10001&do=holding'); check('the address opens the form on that car', await page.inputValue(`${F} ${box('plate')}`) === 'T10001', await words(F));
  await page.locator(F).getByRole('button', { name: 'Owned', exact: true }).click(); await page.fill(box('from_day'), Y0); await page.fill(box('owner'), 'Test Company LLC'); await page.fill(box('price'), '120000'); await page.fill(box('life_years'), '4'); await page.fill(box('resale'), '60000');
  await page.fill(box('no-proof'), 'Made up for a test'); await press(F, 'Ahsan'); await press(F, 'See what it will do');
  check('a check saves nothing and says what the car loses', (await q('SELECT 1 FROM car_holding')).length === 0 && /What saving this will do/.test(await words(F)), await words(F));
  check('above the limit the button says it is sent for approval', await has(F, 'Save and send for approval') && !(await has(F, 'Save it')), await words(F));
  await page.fill(box('price'), '118000'); await page.waitForTimeout(200); check('a changed box takes the button away', !(await has(F, 'Save and send for approval'))); await page.fill(box('price'), '120000');
  await shot(page, 'record-car-form'); await press(F, 'See what it will do'); await press(F, 'Save and send for approval');
  const [h] = await q('SELECT held_as, price::float AS price, entered_by, approved_by FROM car_holding'); check('saved as typed, by that name, and waiting', h?.held_as === 'owned' && h.price === 120000 && h.entered_by === 'ahsan' && h.approved_by === null, h);
  const W = P('record-car-waiting'); await press(W, 'Approve'); await press(R, 'Ahsan'); await press(R, 'Approve'); check('the person who typed it cannot approve it', (await q('SELECT 1 FROM car_holding WHERE approved_by IS NOT NULL')).length === 0 && (await words(R)).length > 0, await words(R));
  await press(R, 'Haseeb'); await press(R, 'Approve'); check('a second person can', (await q(`SELECT 1 FROM car_holding WHERE approved_by = 'haseeb'`)).length === 1, await words());
}
console.log('a lease, and its payments');
{
  const F = P('record-car'); await go('record-car?plate=T10002&do=holding'); await page.locator(F).getByRole('button', { name: /leased/i }).first().click(); await page.fill(box('from_day'), M); await page.fill(box('no-proof'), 'Made up for a test'); await press(F, 'Ahsan'); await press(F, 'See what it will do'); await press(F, 'Save it');
  check('a leased car with no contract says so, and Record opens the contract', /its lease contract is not recorded/.test(await words(P('record-car-list'))) && await page.locator(`${P('record-car-list')} a[href*="plate=T10002&do=contract"]`).count() === 1, await words(P('record-car-list')));
  await go('record-car?plate=T10002&do=contract'); await page.locator(F).getByRole('button', { name: 'A lease', exact: true }).click(); await page.selectOption(box('supplier'), 'new'); await page.fill(box('supplier-name'), 'Test Leasing LLC'); await page.fill(box('number'), 'L-1'); await page.fill(box('signed_on'), M); await page.fill(box('total'), '30000'); await page.fill(box('first_due'), M); await page.fill(box('count'), '12'); await page.fill(box('monthly'), '2400'); await page.fill(box('no-proof'), 'Made up for a test'); await press(F, 'Ahsan'); await press(F, 'Add up the payments');
  check('payments that do not come to the contract are refused, by how much', /1,200\.00/.test(await words(F)) && !(await has(F, 'Save the contract')) && (await q('SELECT 1 FROM car_contract')).length === 0, await words(F));
  await page.fill(box('last_payment'), '3600'); await press(F, 'Add up the payments'); check('with the last one right they add up, and are listed', /The contract/.test(await words(F)) && /30,000\.00/.test(await words(F)) && await has(F, 'Save the contract'), await words(F)); await shot(page, 'record-car-contract');
  await press(F, 'Save the contract'); const [c] = await q(`SELECT count(*)::int AS n, sum(amount)::float AS s FROM car_instalment`); check('twelve payments, coming to the contract', c.n === 12 && c.s === 30000, c);
}
console.log('one spreadsheet of all cars');
{
  const F = P('car-sheet'); const load = async (csv, name) => { await go('record-car/sheet'); await page.setInputFiles(`${F} ${box('file')}`, { name, mimeType: 'text/csv', buffer: Buffer.from(csv) }); await page.waitForTimeout(900); };
  await load(['Car,Our hold,Since,Paid (no VAT),Registration ends', `T10003,owned,03/04/${Y0.slice(0, 4)},90000,05/06/${Number(today.slice(0, 4)) + 1}`, 'T99999,owned,03/04/2025,1000,', 'T10001,borrowed,03/04/2025,,'].join('\n'), 'cars.csv');
  check('every column is asked about, the plate is found under "Car", and the title is not a row', await page.locator(`${F} [data-field^="col-"]`).count() >= 8 && await page.inputValue(box('col-plate')) === '0' && /3 rows read/.test(await words(F)), await words(F));
  check('a date the file cannot settle is asked about', await page.locator(box('order')).count() === 1);
  await page.selectOption(box('col-held_as'), '1'); await page.selectOption(box('col-from_day'), '2'); await page.selectOption(box('col-price'), '3'); await page.selectOption(box('col-registration_to'), '4').catch(() => {});
  await page.selectOption(box('order'), 'mdy'); await press(F, 'Ahsan'); await press(F, 'See what every row will do'); const w = await words(F);
  check('the rows refused are named with why', /Rows we refuse/.test(w) && /T99999/.test(w) && (await q('SELECT 1 FROM car_sheet')).length === 0, w.slice(-900)); await shot(page, 'record-car-sheet');
  if (await has(F, 'Save the list')) await press(F, 'Save the list'); const [h] = await q(`SELECT to_char(h.from_day, 'YYYY-MM-DD') AS d, h.sheet_id FROM car_holding h JOIN car_plate p ON p.car_id = h.car_id AND p.plate = 'T10003' WHERE h.undone_at IS NULL`);
  check('the good row is saved, with the date read the way it was confirmed', h?.d === `${Y0.slice(0, 4)}-03-04` && h.sheet_id != null, [h, await words(F)]);
}
console.log('papers due');
{
  await go('compliance'); const n = async (key) => Number(await page.$eval(`[data-kpi="${key}"] .n`, (e) => e.textContent.trim()).catch(() => NaN));
  check('one car may not work, and one driver drove with an expired licence', await n('papers-cars') === 1 && await n('papers-drove') === 1 && await n('papers-idle') === 1, await words());
  check('a registration with no date is named, with who drove it', /T10001/.test(await words(P('papers-past'))) && /Uber gives no date/.test(await words(P('papers-past'))) && /Test Driver One/.test(await words(P('papers-past'))), await words(P('papers-past'))); await shot(page, 'papers-due');
  await press(P('papers-drivers'), 'Set aside'); await page.fill(`${R} ${box('until_day')}`, plus(today, 10)); await press(R, 'Haseeb'); await press(R, 'See what it will do'); check('an exception asks why', /Say why, in a few words/.test(await words(R)), await words(R));
  await page.fill(`${R} ${box('why')}`, 'New card is on its way'); await press(R, 'See what it will do'); await press(R, 'Set it aside');
  check('set aside, he leaves the count', await n('papers-drove') + await n('papers-idle') === 1 && /New card is on its way/.test(await words(P('papers-aside'))), await words());
  await press(P('papers-past'), 'Record a renewal'); await page.fill(`${R} ${box('valid_to')}`, plus(today, 300)); await page.fill(`${R} ${box('no-proof')}`, 'Made up for a test'); await press(R, 'Ahsan'); await press(R, 'See what it will do'); await press(R, 'Save the paper');
  check('a renewal typed here lets the car work', await n('papers-cars') === 0 && (await q(`SELECT 1 FROM car_paper WHERE kind = 'registration' AND undone_at IS NULL`)).length === 1 + ((await q(`SELECT 1 FROM car_paper p JOIN car_plate c ON c.car_id = p.car_id AND c.plate = 'T10003'`)).length), await words());
}
console.log('a handover');
{
  await go('handover/new?plate=T10001'); const F = P('handover-new'); check('the car asked for is chosen', await page.inputValue(box('plate')) === 'T10001');
  await page.waitForTimeout(400); await page.fill(box('when'), `${plus(today, -1)}T14:05`); await page.locator(box('from')).first().selectOption('1').catch(() => {}); await page.locator(box('to')).first().selectOption('2').catch(() => {});
  await page.fill(box('place'), 'The office'); await page.fill(box('km'), '42,000'); await page.fill(box('battery'), '62'); await press(F, 'Add a mark'); await page.fill(box('spot'), 'Front bumper'); await page.fill(box('what'), 'Scratch, 10 cm'); await press(F, 'New');
  await page.setInputFiles(box('photo-front'), { name: 'front.png', mimeType: 'image/png', buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } }) }); await page.waitForTimeout(600);
  await press(F, 'Ahsan'); await press(F, 'Check it'); check('nobody signed: it asks for a signature or a reason', /has not signed/.test(await words(F)) && !(await has(F, 'Save the handover')), await words(F));
  await page.fill(box('unsigned'), 'Made up for a test'); await press(F, 'Check it'); check('the check says what changes from then', /What changes/.test(await words(F)) && /Test Driver Two/.test(await words(F)), await words(F)); await shot(page, 'handover-form');
  await press(F, 'Save the handover'); await page.waitForTimeout(700); const [h] = await q('SELECT id, km, battery, unsigned_why FROM car_handover'); check('saved, and the page of that handover opens', !!h && Number(h.km) === 42000 && (await page.evaluate(() => location.hash)).startsWith(`#handover/${h.id}`) && /Front bumper/.test(await words()), [h, await words()]); await shot(page, 'handover-one');
  check('its picture is in the one store of proofs', (await q('SELECT 1 FROM car_handover WHERE photos::text LIKE \'%front%\'')).length === 1);
  await press(P('handover-marks'), 'Decide').catch(() => {}); if (await page.locator(R).count()) { await page.locator(R).getByRole('button', { name: /driver/i }).first().click(); await page.fill(`${R} ${box('why')}`, 'He said so'); await press(R, 'Haseeb'); await press(R, 'See what it means'); await press(R, 'Save the decision'); }
  check('who bears the new mark is written, with a name', (await q(`SELECT 1 FROM car_handover_mark WHERE decided_by = 'haseeb'`)).length === 1, await words(P('handover-marks')));
  await go('handover/99999'); check('a handover that is not there says so in words, with a way on', /There is no such handover\. All handovers/.test(await words()) && !/404|not_found/.test(await words()), await words());
  await go(`handover?from=${plus(today, -7)}&to=${today}`); check('and the list holds it', /T10001/.test(await words(P('handover-list'))) && /Test Driver Two/.test(await words(P('handover-list'))), await words(P('handover-list')));
}
console.log('profit per car');
{
  await go(`profit-car?from=${M}&to=${E}`); const w = await words(); const p = await (await fetch(`http://127.0.0.1:${real.port}/api/cars/profit?from=${M}&to=${E}`)).json();
  /* Seen on a screenshot, not by a check: "undefined [obj: no car shows a
     profit yet", because a month in this answer is a row and not a name. */
  check('the first line names the month it is about', w.includes(`${monthName(M)}: no car shows a profit yet`), w.slice(0, 700));
  check('a line nobody recorded is a dash on the cars too, never AED 0.00', p.columns.find((c) => c.key === 'insurance').cars === null && !/Insurance AED 0\.00/.test(await words(P('pc-adds'))), await words(P('pc-adds')));
  const gap = new Map(); for (const c of p.cars) for (const l of c.lines) if (!['gross_profit', 'profit', 'net'].includes(l.key) && (l.value == null || l.state === 'incomplete')) { const m = gap.get(l.label) || new Map(); const r = l.absent_reason || l.state_text; m.set(r, (m.get(r) || 0) + 1); gap.set(l.label, m); }
  const mixed = [...gap.values()].filter((m) => m.size > 1).map((m) => [...m].sort((x, y) => y[1] - x[1])[0]); const flat = w.replace(/\s+/g, ' ').toLowerCase();
  check('where the cars miss a line for different reasons, the reason shown says how many it holds for', mixed.length > 0 && mixed.every(([r, n]) => flat.includes(`${n} ${n === 1 ? 'car' : 'cars'}: ${r.slice(0, 20).toLowerCase()}`)), [mixed, flat.slice(flat.indexOf('what is still missing'), flat.indexOf('what is still missing') + 700)]);
  check('every car has its row', p.cars.every((c) => (w.includes(c.plate))), w.slice(0, 900)); await shot(page, 'profit-car');
  const adds = await words(P('pc-adds')); const ch = p.columns.find((c) => c.key === 'charging'); check('a cost on no car is a line, and the three add up to the company', Math.abs(ch.cars + ch.other_plates + ch.not_placed - ch.company) < 0.005 && ch.not_placed === -1 && /NOT PLACED ON ANY CAR/i.test(adds) && adds.includes(`Charging cost −AED ${-ch.cars}.00 −AED 1.00 −AED ${-ch.company}.00`) && ch.company === -Number(E.slice(8)), adds);
  check('no car shows a profit while driver pay is not worked out car by car', p.cars.every((c) => c.lines.find((l) => l.key === 'profit').value === null) && /driver/i.test(w), w.slice(0, 600));
}
console.log('who may do what, and how wide it is');
{
  const V = await open({ me: meAs([]) }); await V.go('record-car'); check('a reader is offered no form', !(await V.page.locator(`${P('record-car')} ${box('plate')}`).count()) && /not write to it/.test(await V.words()), (await V.words()).slice(0, 400));
  await V.go('record-car/sheet'); check('and no file box', !(await V.page.locator(box('file')).count())); await V.go('handover/new'); check('and no handover', /not record one/.test(await V.words())); await V.go('compliance'); check('and no button on Papers due', !(await V.page.locator('[data-panel^="papers-"] button[data-do="renew"], [data-panel^="papers-"] button[data-do="aside"]').count())); await V.close();
  for (const ui of ['desktop', 'phone']) { const N = await open({ w: 390, ui }); for (const h of ['compliance', 'record-car', 'record-car/sheet', 'handover', 'handover/new', `profit-car?from=${M}&to=${E}`]) { await N.go(h); const over = await N.page.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(`${h.split('?')[0]} at 390, ${ui}: nothing is wider than the screen`, over <= 0, String(over)); if (SHOTS) await shot(N.page, `${h.split('?')[0].replace('/', '-')}-390-${ui}`); } await N.close(); }
}
check('no answer was a server error', bad.length === 0, bad.join(' | ')); check('nothing threw', errs.length === 0, errs.join(' | '));
await browser.close(); srv.close(); await real.close?.();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

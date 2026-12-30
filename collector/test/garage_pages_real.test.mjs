/* OFF THE ROAD and A GARAGE VISIT against the REAL routes (api/garage_routes.js)
   over the real schema, driven in the browser. test/garage_pages_ui.test.mjs
   uses the made-up garage (mock_garage.mjs); a mock that has drifted from the
   server lets a form pass there and be refused beside a real car, so the main
   path is walked here with nothing in between: a question opens a visit, a
   line and an invoice are entered, the car goes back, and what the database
   holds is what the page said. Made-up cars only.

   Everything outside /api/garage and /api/driver-category still comes from
   mockapi.mjs: the frame around the page is not what is being tested. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { today, addDays } from '../api/public/garage_ui.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };

const pg = new PGlite(); await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const at = (ago, hm = '10:00') => new Date(`${addDays(today(), -ago)}T${hm}:00+04:00`).toISOString();
for (const p of ['T20001', 'T20002', 'T20003']) await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ($1,'ecosine','Make','Model',2023,$2)`, [p, `MADEUPVIN00${p}`]);
const [{ id: drv }] = await q(`INSERT INTO driver (full_name) VALUES ('Driver One') RETURNING id`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id) VALUES ('uber','u1',$1)`, [drv]);
const trip = (id, plate, when) => q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, status, distance_km) VALUES ('uber',$1,'ecosine',$2,'u1','Driver One',$3,'completed',9)`, [id, plate, when]);
await trip('a', 'T20001', at(1)); await trip('b', 'T20002', at(4)); await trip('c', 'T20003', at(60));
await q(`INSERT INTO tesla_vehicle (vin, state, in_service, in_service_since, listed) VALUES ('MADEUPVIN00T20002','asleep',true,$1,true)`, [at(3)]);
await q(`INSERT INTO tesla_reading (vin, read_at, battery_level) VALUES ('MADEUPVIN00T20002',$1,12)`, [new Date(Date.now() - 3 * 36e5).toISOString()]);

const real = await mountAll(pg); const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const post = async (p, b) => (await fetch(`http://127.0.0.1:${real.port}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', ...b }) })).json();
const g = await post('/api/garage/garage', { name: 'Garage A', kind: 'mechanical' });
const old = await post('/api/garage/visit', { plate: 'T20002', kind: 'maintenance', work_type: 'brakes', garage_id: g.id, in_at: at(41), back_at: at(40) });
await post('/api/garage/line', { visit_id: old.id, work_type: 'brakes', description: 'Pads', parts: 100, labour: 50, vat: 7.5, warranty_months: 3 });

const browser = await launchChromium();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage();
const errs = []; const bad = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
await page.route(/\/api\/(garage\/|driver-category(\?|$))/, async (r) => {
  const u = new URL(r.request().url()); const resp = await r.fetch({ url: `http://127.0.0.1:${real.port}${u.pathname}${u.search}` });
  if (resp.status() >= 400) bad.push(`${r.request().method()} ${u.pathname} ${resp.status()} ${(await resp.text()).slice(0, 160)}`);
  return r.fulfill({ response: resp });
});
const go = async (hash) => { await page.goto(`${base}/?ui=desktop#${hash}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(500); };
const words = async (sel = '#view') => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
const settle = () => page.waitForTimeout(700); const box = (k) => `[data-field="${k}"] :is(input:not(.tl-i),select,textarea)`;
const save = async (scope) => { await page.click(`${scope} .depactions .btn.primary`); await settle(); };

await go('off-road'); let t = await words();
check('the sentence, from the real board', /2 of 3 cars are not working\. 2 have no reason\./.test(t), t.slice(0, 200));
check('the board’s battery reads as a level with its age', /12%, low read 3 hours ago/.test(t), t.match(/T20002 Make.{160}/)?.[0]);
check('a car with no recent booking says since when', /last booking/.test(t));
await page.click('.g-ask[data-kind="tesla_in_service"] a.btn.primary'); await settle();
check('Tesla’s question fills the form in', await page.inputValue(box('plate')) === 'T20002' && /Filled in from Tesla/.test(await words()));
await page.selectOption(box('work_type'), 'brakes'); await settle();
check('the same work 40 days ago is warned of, with its real warranty', /same work was done 40 days before, at Garage A\. Its warranty has \d+ days left/.test(await words('.g-known')), await words('.g-known'));
await page.selectOption(box('garage_id'), { label: 'Garage A' }); await page.click('[data-by="hossam"]'); await save('#view');
const id = Number(page.url().match(/garage-visit\/(\d+)/)?.[1]); t = await words();
check('the visit opens in repair', id > 0 && /● In repair/.test(await words('.g-steps')) && /At Garage A since/.test(t), t.slice(0, 300) + bad.join());
check('the server’s own repeat is on it', /same work was done \d+ days before, at Garage A/.test(await words('[data-warn="repeat"]')));
const [ans] = await q(`SELECT answer, visit_id FROM garage_suggestion_answer WHERE key LIKE 'tesla_in_service:T20002:%'`); check('the question is answered by this visit', ans?.answer === 'done' && Number(ans.visit_id) === id, ans);

await page.click('[data-open="line"]'); await page.fill(box('description'), 'Brake discs'); await page.fill(box('parts'), '99.99'); await page.fill(box('labour'), '20'); await save('.g-under');
await page.click('[data-open="invoice"]'); await page.fill(box('number'), 'T-77'); await page.fill(box('total_incl'), '130'); await save('.g-under');
await page.click('[data-open="line"]'); await page.fill(box('description'), 'Done free'); await page.fill(box('labour'), '0'); await page.selectOption(box('invoice_id'), { label: 'T-77' }); await save('.g-under');
const lines = await q(`SELECT description, parts::text, labour::text, vat::text, invoice_id FROM garage_line WHERE visit_id = $1 ORDER BY id`, [id]);
check('the database holds the fils that were typed, and 5% VAT', lines[0]?.parts === '99.99' && lines[0].labour === '20.00' && lines[0].vat === '6.00' && lines.length === 2, lines);
t = await words(); check('the cost on the page is their sum', /Cost with VAT AED 125\.99/.test(t), t.match(/Cost with VAT.{40}/)?.[0]);
check('the invoice’s difference is said', /AED 130\.00 more than the lines/.test(await words('[data-invoice="T-77"]')), await words('[data-invoice="T-77"]'));

await page.click('[data-open="due"]'); await page.fill(box('expected_back'), addDays(today(), 3)); await page.fill(box('note'), 'Waiting for a part'); await save('.g-next-under');
await page.click('[data-open="edit"]'); await page.waitForTimeout(500); await page.selectOption(box('who_pays'), 'company'); await save('#view .g-under:not(:empty)');
await page.click('[data-open="file"]'); await page.click('.g-under [data-code="job_card"], .g-under [data-code="other"]'); await page.setInputFiles('.depfile', { name: 'paper.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 made up') }); await settle(); await save('.g-under');
t = await words(); check('the changes are in words', /Who pays: nothing → /.test(t) && /Note Waiting for a part/.test(t) && /Expected back: \d+ \w+/.test(t), t.slice(-600)); check('the paper is kept', /paper\.pdf/.test(await words('.g-files')));
await page.click('[data-open="step-ready"]'); await settle(); await page.click('[data-open="step-back"]'); await page.fill(box('km_out'), '41260'); await save('.g-next-under');
const [v] = await q(`SELECT state, back_at IS NOT NULL AS back, km_out::text FROM garage_visit WHERE id = $1`, [id]);
check('back on the road, in the database and on the page', v.state === 'back' && v.back && Number(v.km_out) === 41260 && /Back on the road since/.test(await words()), v);
await page.click('[data-open="void"]'); await page.fill(box('reason'), 'Test visit'); await save('#view .g-under:not(:empty)');
check('a cancelled visit stays readable, with its reason', /This visit was cancelled on .*Test visit/.test(await words()), (await words()).slice(0, 200));

await go('garage-visit/new/T20003'); await page.click('[data-code="accident"]'); await page.selectOption(box('work_type'), 'body'); await page.click('[data-code="undecided"]');
const names = await page.locator('#g-drivers option').count(); if (names) await page.fill(box('driver_id'), 'Driver One'); await save('#view');
const [a] = await q(`SELECT kind, state, fault, driver_id FROM garage_visit WHERE plate = 'T20003'`); check('an accident is opened waiting, with its fault and driver', a?.kind === 'accident' && a.state === 'waiting' && a.fault === 'undecided' && (!names || Number(a.driver_id) === Number(drv)), a || bad.join());
check('the driver list was there to choose from', names > 0);
await go('garage-visit/new/T20003'); check('a second visit is warned of before it is refused', /already has an open visit/.test(await words('.g-known')));
await page.selectOption(box('work_type'), 'body'); await save('#view'); check('and the server’s refusal is read out', /T20003 already has visit \d+ open/.test(await words('.depverdict')), await words('.depverdict'));
check('the server refused nothing else', bad.length === 1, bad.join(' | ')); check('nothing was thrown', !errs.length, errs.join(' | '));
await browser.close(); srv.close(); await real.close?.();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

/* "FROM THE TRACKERS" ON SERVICE DUE, AS A PERSON USES IT.
   ─────────────────────────────────────────────────────────────────────────
   OPS (docs/FIX-STATUS.md), 2026-12-30; api/public/servicedue.js over the real
   routes (test/km_trackers.test.mjs holds the rules). Made-up cars.
   REVERSIONS: see the end of the file. */
import { rig, box } from './upkeep_rig.mjs';
import { today } from '../api/public/garage_ui.js';
const R = await rig(/\/api\/(upkeep\/|garage\/|fleet\/cars)/); const { check, q, open, end } = R;
const plate = (i) => `T${30000 + i}`; const N = 16; const ago = (h) => new Date(Date.now() - h * 36e5).toISOString();
for (let i = 1; i <= N; i += 1) { await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', $1, $2, 'ecosine', 'Make', 'Model', 2024, $3)`, [`v${i}`, plate(i), `MADEUPVN${i}`]); if (i < N) await q(`INSERT INTO telemetry_snapshot (source, plate, fleet_id, captured_at, polled_at, odometer) VALUES ('fms', $1, 'ecosine', $2, now(), $3), ('fms', $1, 'ecosine', $4, now(), $5)`, [plate(i), ago(3), 50000 + i * 100, ago(0.1), 50010 + i * 100]); }
const T = '[data-panel="km-trackers"]'; const K = '[data-panel="km-form"]';

console.log('\n1. before ten are compared');
const P = await open(); const { page } = P; await P.go('service-due/km'); await page.waitForSelector(T); let t = await P.words(T);
check('it says none of the ten is compared, and on how many cars the tracker counted', /FMS 0 of 10 cars compared\. It counted on 15 cars in the last day/.test(t), t); check('a tracker no car has is not there', !/CABMAN/.test(t), t); check('it asks for ten first, and offers nothing to accept', /type ten cars of each tracker first/.test(t) && !/Accept/.test(t), t);
await page.locator(`${T} [data-do="compare"]`).click(); await page.waitForTimeout(400); check('one press lists the cars to type first, and not the one with no counter', await page.inputValue(box('which')) === 'compare' && await page.locator(`${K} [data-km]`).count() === 15 && await page.locator(`${K} [data-km="${plate(N)}"]`).count() === 0, await P.words(K));
for (let i = 1; i <= 9; i += 1) await page.fill(`[data-km="${plate(i)}"]`, String(50005 + i * 100)); await page.fill(`[data-km="${plate(10)}"]`, '53,900'); await P.by('ahsan'); await page.waitForTimeout(500); { const b = page.locator(`${K} button:has-text("Check them")`); if (await b.isVisible().catch(() => false)) await b.click(); } await page.waitForTimeout(800); await page.locator(`${K} button:has-text("Save 10 cars")`).click(); await page.waitForTimeout(1500);
t = await P.words(T); check('ten typed, one of them another number: nine agree and it says which does not, and by how much', /10 of 10 cars compared: 9 agree within 50 km, 1 does not\. Ten that agree are needed\./.test(t) && new RegExp(`${plate(10)}: a person read 53,900 km on .+, the tracker counted 51,010 km\\. 2,890 km apart\\.`).test(t) && !/Accept/.test(t), t);

console.log('\n2. ten agree: the rest is one press');
await R.post('/api/upkeep/km', { rows: [{ plate: plate(11), km: '51105', on_day: today() }] }); await P.go('service-due'); await P.go('service-due/km'); await page.waitForSelector(`${T} [data-take]`); t = await P.words(T);
check('the cars are listed with the counter and how old it is, each ticked', /11 cars compared: 10 agree within 50 km, 1 does not\. Its counters can be accepted below\./.test(t) && await page.locator(`${T} [data-take]:checked`).count() === 4 && /51,210 km\s*FMS, \d+ min ago/.test(t), t); check('the car with no counter stays to be typed, with why', new RegExp(`1 car to type as before.*${plate(N)}.*No tracker counts`, 'i').test(t), t);
await page.locator(`${T} [data-take="${plate(13)}"]`).uncheck(); await page.waitForTimeout(200); await page.locator(`${T} [data-by="ahsan"][aria-pressed="true"]`).count() || await page.locator(`${T} [data-by="ahsan"]`).click(); await page.waitForTimeout(400); { const b = page.locator(`${T} button:has-text("Check them")`); if (await b.isVisible().catch(() => false)) await b.click(); } await page.waitForTimeout(800);
check('checked, and nothing kept yet', await page.locator(`${T} button:has-text("Accept 3 readings from the trackers")`).isVisible() && (await q('SELECT 1 FROM car_km WHERE source IS NOT NULL')).length === 0, await P.words(T)); await page.locator(`${T} button:has-text("Accept 3 readings from the trackers")`).click(); await page.waitForTimeout(1500);
const kept = await q('SELECT plate, km::float AS km, source, entered_by FROM car_km WHERE source IS NOT NULL ORDER BY plate'); check('three are kept, from the tracker, with the person\u2019s name, and the one taken out is not', kept.map((r) => r.plate).join() === [12, 14, 15].map(plate).join() && kept.every((r) => r.source === 'fms' && r.entered_by === 'ahsan') && kept[0].km === 51210, kept);
await page.selectOption(box('which'), 'all'); await page.waitForTimeout(300); check('the list says later where the number came from', new RegExp(`${plate(12)}.{0,60}51,210 km from its FMS tracker, accepted by Ahsan on`).test(await P.words(K)), (await P.words(K)).slice(0, 1500)); check('and it can be taken back', await page.locator(`[data-do="undo"][data-plate="${plate(12)}"]`).count() === 1);
check('nothing was thrown', P.errs.length === 0, P.errs); await P.close();

console.log('\n3. who may, and the phone');
{ const V = await open({ role: 'ANL' }); await V.go('service-due/km'); await V.page.waitForTimeout(500); t = await V.words(T); check('a reader sees the comparison and no press', !t || (!/Accept/.test(t) && await V.page.locator(`${T} button[data-do="compare"], ${T} [data-take]`).count() === 0), t); await V.close(); }
for (const [width, dark] of [[360, false], [390, true]]) { const M = await open({ width, phone: true, dark }); const at = `${width}${dark ? ' dark' : ''}`; await M.go('service-due/km'); await M.page.waitForTimeout(900); check(`${at}: the comparison and the cars are there`, /11 cars compared/.test(await M.words('.m-deck')) && await M.page.locator('[data-take]').count() === 1, (await M.words('.m-deck')).slice(0, 900)); const f = await M.faults(); check(`${at}: nothing too wide, too small or too low`, f.length === 0, f); check(`${at}: nothing was thrown`, M.errs.length === 0, M.errs); if (process.env.SHOTS) await M.page.screenshot({ path: `${process.env.SHOTS}/km-open-${width}.png`, fullPage: true }); await M.close(); }
if (process.env.SHOTS) { const S = await open({ width: 1280 }); await S.go('service-due/km'); await S.page.waitForTimeout(700); await S.page.screenshot({ path: `${process.env.SHOTS}/km-open-desk.png`, fullPage: true }); }
await end();
/* REVERSIONS, each run 2026-12-30 with this file and put back:
     · servicedue.js, the list not cut to the cars to compare   section 1
     · … the car taken out of the ticks sent all the same       section 2: "Accept 3" is 4
     · … HOW without "accepted by"                              section 2: where the number came from */

/* SERVICE DUE, AS A PERSON USES IT.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), audit C9, 2026-12-28; api/public/servicedue.js and
   garagevisit.js over the real routes (test/service_due.test.mjs holds the
   arithmetic).

   Taken out one at a time and watched to fail:
     · no_rule in the first line                    section 1: cars without a rule look fine
     · { w: x.work_type } on "Book it"              section 3: the work is not filled in
     · asked_.get('w') in garagevisit.js            section 3: the same
     · `why` in the rows sent from the km table     section 2: the odd number never saves
     · canDo('garage.assign') before the rule form  section 4: the technician is offered it */
import './month_under_way.mjs';
import { rig, box, chip } from './upkeep_rig.mjs';
import { today, addDays } from '../api/public/garage_ui.js';
const R = await rig(/\/api\/(upkeep\/|garage\/|fleet\/cars)/); const { check, q, get, open, end } = R;
for (let i = 1; i <= 3; i += 1) await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', $1, $2, 'ecosine', 'Make', $3, 2024, $4)`, [`v${i}`, `T0000${i}`, i === 3 ? 'Other' : 'Model', `MADEUPVN${i}`]);
await R.post('/api/garage/garage', { name: 'Garage A', kind: 'general' });
const setDay = (page, sel, v) => page.evaluate(([s, d]) => { const i = document.querySelector(s); i.value = d; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]);

console.log('\n1. how often');
const P = await open(); await P.go('service-due'); let t = await P.words(); check('with no rule it says so, and shows no zero', /Nobody has said yet how often a car needs its service/.test(t) && /no rule is set/.test(t), t.slice(0, 500));
const U = '[data-panel="due-rule"]'; const rule = async (model) => { await P.go('service-due/rules'); if (model) await P.page.selectOption(box('model'), { label: model }); await P.page.selectOption(box('work_type'), 'service'); await P.page.fill(box('every_km'), '10,000'); await P.page.fill(box('every_months'), '12'); await P.page.fill(`${U} [data-field="why"] input`, 'The service book'); await P.by('hossam'); await P.page.locator(`${U} button:has-text("See what it will find")`).click(); await P.page.waitForTimeout(500); await P.page.locator(`${U} button:has-text("Save the rule")`).click(); await P.page.waitForTimeout(900); };
await rule('Make Other (1)');
t = await P.words(); check('a car no rule holds for is not called fine', /For 2 cars no rule is set, so nothing can be due/.test(t), t.slice(0, 400)); await P.page.locator('[data-do="stop"]').click(); await P.page.fill('.g-formrow input:not([type=hidden])', 'It is for all'); await P.page.locator('.g-formrow [data-by="hossam"]').click(); await P.page.locator('.g-formrow button:has-text("Take it off")').click(); await P.page.waitForTimeout(900); await rule(null);
t = await P.words('[data-panel="due-rules"]'); check('the rule stands in words', /All cars Every 10,000 km or every 12 months whichever comes first/.test(t), t);

console.log('\n2. the kilometers');
await P.go('service-due/km'); const K = '[data-panel="km-form"]'; t = await P.words(K); check('a car nobody read says so', /T00001 .*Not known Nobody has read this car yet/.test(t), t.slice(0, 500));
await setDay(P.page, box('on_day'), addDays(today(), -1)); await P.page.fill('[data-km="T00001"]', '60000'); await P.page.fill('[data-km="T00002"]', '15000'); await P.by('ahsan'); await P.page.locator(`${K} button:has-text("Check them")`).click(); await P.page.waitForTimeout(500); await P.page.locator(`${K} button:has-text("Save 2 cars")`).click(); await P.page.waitForTimeout(900);
check('two are kept, one is left to read', /Not read this month \(1\)/.test(await P.words(K)) && (await get('/api/upkeep/service')).body.cars.find((c) => c.plate === 'T00001').km.read === 60000, (await P.words(K)).slice(0, 400));
await P.page.selectOption(box('which'), 'all'); await setDay(P.page, box('on_day'), today()); await P.page.fill('[data-km="T00001"]', '6100'); await P.by('ahsan').catch(() => {}); if (!(await P.page.locator(`${K} [data-by="ahsan"][aria-pressed="true"], ${K} [data-by="ahsan"].on`).count())) await P.page.locator(`${K} [data-by="ahsan"]`).click(); await P.page.locator(`${K} button:has-text("Check them")`).click(); await P.page.waitForTimeout(600);
check('a number lower than before asks why, beside the car', (await P.page.locator('[data-why="T00001"]').count()) === 1, await P.words(K)); await P.page.fill('[data-why="T00001"]', 'The counter was replaced').catch(() => {}); await P.page.locator(`${K} button:has-text("Check them")`).click(); await P.page.waitForTimeout(600); await P.page.locator(`${K} button:has-text("Save 1 car")`).click({ timeout: 4000 }).catch(() => {}); await P.page.waitForTimeout(900);
check('with the reason it is kept', (await get('/api/upkeep/service')).body.cars.find((c) => c.plate === 'T00001').km.read === 6100, await P.words(K));
await P.page.selectOption(box('which'), 'all'); await P.page.locator('[data-do="undo"][data-plate="T00001"]').click(); await P.page.fill('.g-formrow input:not([type=hidden])', 'Typed for the wrong car'); await P.page.locator('.g-formrow [data-by="ahsan"]').click(); await P.page.locator('.g-formrow button:has-text("Take it back")').click(); await P.page.waitForTimeout(900);
check('taken back, the one before it stands', (await get('/api/upkeep/service')).body.cars.find((c) => c.plate === 'T00001').km.read === 60000);

console.log('\n3. due, booked, and done');
await P.go('service-due'); t = await P.words(); check('a car nobody knows the last service of is asked about', /Nobody has said when it was last done/.test(t), t.slice(0, 900));
await P.page.locator('[data-panel="due-unknown"] [data-do="done"][data-key="T00001|service"]').click(); await setDay(P.page, '.g-formrow [data-field="on_day"] input', addDays(today(), -200)); await P.page.fill('.g-formrow [data-field="km"] input', '48000'); await P.page.fill('.g-formrow [data-field="why"] input', 'The sticker on the door'); await P.page.locator('.g-formrow [data-by="ahsan"]').click(); await P.page.locator('.g-formrow button:has-text("See what it will do")').click(); await P.page.waitForTimeout(500); await P.page.locator('.g-formrow button:has-text("Save the day")').click(); await P.page.waitForTimeout(900);
t = await P.words('[data-panel="due-list"]'); check('late, by how much, and due at what', /T00001 .*2,000 km late due at 58,000 km/.test(t) && /at 48,000 km/.test(t), t); check('the first line counts the cars', /1 car is late for work it needs\./.test(await P.words()), (await P.words()).slice(0, 200));
await P.page.locator('[data-panel="due-list"] button:has-text("Take that day back")').click(); await P.page.fill('.g-formrow input:not([type=hidden])', 'Read from another car'); await P.page.locator('.g-formrow [data-by="ahsan"]').click(); await P.page.locator('.g-formrow button:has-text("Take it back")').click(); await P.page.waitForTimeout(900); check('a wrong day is taken back, and it is asked again', !(await get('/api/upkeep/service')).body.due.find((x) => x.plate === 'T00001').last && /T00001/.test(await P.words('[data-panel="due-unknown"]')), await P.words());
await R.post('/api/upkeep/done', { plate: 'T00001', work_type: 'service', on_day: addDays(today(), -200), km: '48000', why: 'The sticker on the door' }); await P.go('service-due'); await P.page.reload({ waitUntil: 'networkidle' }); await P.page.waitForTimeout(400); await P.page.locator('[data-panel="due-list"] a:has-text("Book it")').click(); await P.page.waitForTimeout(1200); check('the visit opens with the car and the work filled in', (await P.page.inputValue(box('plate')).catch(() => '')) === 'T00001' && ((await P.page.locator(`${chip('work_type', 'service')}[aria-pressed="true"], ${chip('work_type', 'service')}[aria-checked="true"], ${chip('work_type', 'service')}.on`).count()) > 0 || (await P.page.inputValue(box('work_type')).catch(() => '')) === 'service'), await P.words());
check('nothing was thrown', P.errs.length === 0, P.errs);
const v = (await R.post('/api/garage/visit', { plate: 'T00001', kind: 'maintenance', work_type: 'service', reason: 'service', state: 'repair', garage_id: (await q('SELECT id FROM garage'))[0].id })).body.id; await P.go('service-due'); t = await P.words('[data-panel="due-list"]'); check('while it is there the page says so and opens the visit', /In a garage for it now/.test(t) && (await P.page.locator(`a[href*="garage-visit/${v}"]`).count()) > 0, t);
/* What the bookings know is the least a car drove (review, 2026-12-28). Taken out
   of dueText(): both checks fail. */
await R.post('/api/upkeep/done', { plate: 'T00002', work_type: 'service', on_day: addDays(today(), -200), km: '4000', why: 'The sticker' });
const ride = (n, km) => q(`INSERT INTO vehicle_driver_day (plate, day, driver_ext_id, platform, trips, km) VALUES ('T00002', $1::date, 'd1', 'uber', 3, $2)`, [addDays(today(), -n), km]);
await ride(0, 150); await P.go('service-due'); await P.page.reload({ waitUntil: 'networkidle' }); await P.page.waitForTimeout(400); t = await P.words('[data-panel="due-list"]'); check('driven at least so much is at least so late', /T00002 .*at least 1,150 km late/.test(t), t);
await R.post('/api/upkeep/done', { plate: 'T00002', work_type: 'service', on_day: addDays(today(), -100), km: '5500', why: 'The book' }); await P.page.reload({ waitUntil: 'networkidle' }); await P.page.waitForTimeout(400); t = await P.words('[data-panel="due-list"]'); check('and at most so much is left', /T00002 .*at most 350 km left/.test(t), t);
check('nothing is wide or small', (await P.faults()).length === 0, await P.faults()); await P.close();

console.log('\n4. who may do what');
const T = await open({ role: 'TEC' }); await T.go('service-due/km'); check('the technician reads the cars', (await T.page.locator('[data-km]').count()) > 0); await T.go('service-due/rules'); check('and sets no rule', (await T.page.locator('[data-panel="due-rule"]').count()) === 0 && /Every 10,000 km/.test(await T.words()), await T.words()); await T.close();
const O = await open({ role: 'OPS' }); await O.go('service-due/rules'); check('Operations sets one', (await O.page.locator('[data-panel="due-rule"]').count()) === 1); await O.close();
const D = await open({ role: 'DSP' }); await D.go('service-due'); check('Dispatch sees what is due and books nothing', /T00001/.test(await D.words()) && (await D.page.locator('a:has-text("Book it"), [data-do="done"]').count()) === 0, await D.words()); await D.go('service-due/km'); check('nor types kilometers', (await D.page.locator('[data-km]').count()) === 0 && D.errs.length === 0, D.errs); await D.close();

console.log('\n5. on a phone, light and dark');
for (const dark of [false, true]) for (const tab of ['', '/km', '/rules']) { const M = await open({ phone: true, width: 390, dark }); await M.go(`service-due${tab}`); check(`service-due${tab}${dark ? ', dark' : ''} fits`, (await M.faults()).length === 0 && M.errs.length === 0, [await M.faults(), M.errs]); await M.close(); }
await end();

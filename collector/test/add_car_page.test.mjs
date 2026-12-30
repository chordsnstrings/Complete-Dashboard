/* A NEW CAR ON THE LIST, AS A PERSON ADDS IT.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), audit C1 and C4, 2026-12-28; api/public/addcar.js and
   sheetload.js over the real routes (test/add_car.test.mjs holds the rules).

   Taken out one at a time and watched to fail:
     · stillNeeds() in addcar.js                    section 1: nothing is asked for
     · mayPaper() before the plate form             section 3: Dispatch is offered it
     · the null for a price nobody may type there   section 3: a link that refuses
     · questions() in addcar.js                     section 4: nobody is asked about a VIN */
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rig, box } from './upkeep_rig.mjs';
import { today } from '../api/public/garage_ui.js';
const R = await rig(/\/api\/(fleet\/cars|cars?\/)/); const { check, q, get, open, end } = R;
await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', 'v1', 'T00001', 'ecosine', 'Make', 'Model', 2024, 'MADEUPVN000000001')`); await q(`SELECT car_sync()`).catch(() => {});
const dir = mkdtempSync(join(tmpdir(), 'cars-')); const csv = join(dir, 'new.csv');
writeFileSync(csv, ['Plate,VIN,Make,Model,Model year,Color,Fleet,First day with us', 'T00101,MADEUPVN000000101,Make,Model,2026,White,Ecosine Transports LLC,2026-12-01', 'T00102,MADEUPVN000000102,Make,Model,2026,White,Egari Luxury,2026-12-01', 'T00103,,Make,Model,2026,White,Egari Luxury,2026-12-01', 'T00001,MADEUPVN000000001,Make,Model,2024,White,Ecosine Transports LLC,2026-12-01'].join('\n'));
const setDay = (page, sel, v) => page.evaluate(([s, d]) => { const i = document.querySelector(s); i.value = d; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]);
const fill = async (P, v) => { for (const k of ['plate', 'vin', 'make', 'model', 'year']) await P.page.fill(box(k), v[k]); await P.page.selectOption(box('fleet_id'), v.fleet); await setDay(P.page, box('first_day'), today()); };

console.log('\n1. one car');
const P = await open(); const F = '[data-panel="add-car"]'; const see = (s) => P.page.locator(`${s} button:has-text("See what it will do")`);
await P.go('add-car'); let t = await P.words(); check('the first line answers the page', /1 car on the list\. None of them was added by hand\./.test(t), t.slice(0, 300));
await P.by('ahsan'); await see(F).click(); await P.page.waitForTimeout(200); check('what is missing is said together', /Type the plate\./.test(await P.words(F)) && /Choose the fleet\./.test(await P.words(F)), await P.words(F));
await fill(P, { plate: 'T00001', vin: 'MADEUPVN000000009', make: 'Make', model: 'Model', year: '2026', fleet: 'ecosine' }); await see(F).click(); await P.page.waitForTimeout(500); t = await P.words(F); check('a plate of a car we have is refused, and says which car', /T00001 is already on our car list: 2024 Make Model/.test(t) && (await P.page.locator(`${F} button:has-text("Add the car"):visible`).count()) === 0, t.slice(-500));
await fill(P, { plate: 'T00100', vin: 'MADEUPVN000000100', make: 'Make', model: 'Model', year: '2026', fleet: 'ecosine' }); await see(F).click(); await P.page.waitForTimeout(500); await P.page.locator(`${F} button:has-text("Add the car")`).click(); await P.page.waitForTimeout(900);
t = await P.words('[data-panel="added-cars"]'); check('it is on the list, with what it still needs', /T00100/.test(t) && /Registration, Insurance, Price or lease, First handover/.test(t) && /No platform has reported it yet/.test(t), t);
check('and it is counted once', (await get('/api/fleet/cars')).body.ours === 2);
await P.page.locator('[data-do="back"]').click(); await P.page.fill('.g-formrow input:not([type=hidden])', 'Typed by mistake'); await P.page.locator('.g-formrow [data-by="ahsan"]').click(); await P.page.locator('.g-formrow button:has-text("Take it back")').click(); await P.page.waitForTimeout(900);
t = await P.words('[data-panel="added-cars"]'); check('taken back, it stays on the list with the reason', /Taken back by Ahsan Typed by mistake/.test(t) && (await get('/api/fleet/cars')).body.ours === 1, t);

console.log('\n2. many cars from a file');
const S = '[data-panel="add-cars"]'; await P.go('add-car/sheet'); await P.page.setInputFiles(box('file'), csv); await P.page.waitForSelector('[data-field="col-plate"]'); await P.by('ahsan'); await P.page.locator(`${S} button:has-text("See what every row will do")`).click(); await P.page.waitForTimeout(700);
t = await P.words(S); check('two go in; the row without a VIN is refused, and says why', /T00101/.test(t) && /T00102/.test(t) && /T00103.{0,80}VIN/.test(t), t.slice(-900)); const add = P.page.locator(`${S} button:has-text("Add 2 cars")`); check('the button says how many', (await add.count()) === 1); await add.click(); await P.page.waitForTimeout(900);
check('they are on the list of cars', (await get('/api/fleet/cars')).body.ours === 3, (await get('/api/fleet/cars')).body.ours); await P.page.locator(`${S} button:has-text("Back to the list of cars")`).click(); await P.page.waitForTimeout(700); check('and on this page', /T00101/.test(await P.words('[data-panel="added-cars"]')));
check('nothing was thrown', P.errs.length === 0, P.errs); check('nothing is wide or small', (await P.faults()).length === 0, await P.faults()); await P.close();

console.log('\n3. who may do what');
const O = await open({ role: 'OPS' }); await O.go('add-car'); check('Operations adds a car', (await O.page.locator(box('plate')).count()) === 1); t = await O.words('[data-panel="added-cars"]'); check('the price is said and not linked: it is not theirs to type', /Price or lease/.test(t) && (await O.page.locator('[data-panel="added-cars"] a:has-text("Price or lease")').count()) === 0, t);
await O.go('add-car/plate'); check('and records a new plate', (await O.page.locator('[data-panel="new-plate"] :is(input:not(.tl-i),select)').count()) > 1 && !/cannot record/.test(await O.words('[data-panel="new-plate"]')), await O.words()); check('nothing thrown for Operations', O.errs.length === 0, O.errs); await O.close();
const F2 = await open({ role: 'FIN' }); await F2.go('add-car'); check('Finance gets the link to the price', (await F2.page.locator('[data-panel="added-cars"] a:has-text("Price or lease")').count()) === 2, await F2.words('[data-panel="added-cars"]')); await F2.close();
const D = await open({ role: 'DSP' }); await D.go('add-car'); t = await D.words(); check('Dispatch reads the list and adds nothing', /T00101/.test(t) && /cannot|not add a car/.test(t) && (await D.page.locator(box('plate')).count()) === 0, t.slice(0, 600)); await D.go('add-car/plate'); check('nor records a plate', /Your role cannot record a new plate/.test(await D.words()), await D.words()); await D.close();

console.log('\n4. a question only a person can answer');
await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', 'v101', 'T00101', 'ecosine', 'Make', 'Model', 2026, 'MADEUPVN000000109')`);
const Q = '[data-panel="car-questions"]'; const W = await open(); await W.go('add-car'); t = await W.words(Q); check('it stands above the form, with both VINs', /One question about a car/.test(t) && /T00101 was added with VIN MADEUPVN000000101, and Uber reports VIN MADEUPVN000000109 on it/.test(t), t);
await W.page.locator(`${Q} button:has-text("Type the VIN again")`).click(); await W.page.fill(`${Q} [data-field="vin"] input`, 'MADEUPVN000000109'); await W.page.fill(`${Q} [data-field="why"] input`, 'read on the card'); await W.by('ahsan'); check('the form is not wide or small', (await W.faults()).length === 0, await W.faults());
await W.page.locator(`${Q} button:has-text("Save the VIN")`).click(); await W.page.waitForTimeout(900); check('answered: the car has the VIN from the card, and the question is gone', (await q(`SELECT k.vin FROM car_added a JOIN car k ON k.id = a.car_id WHERE a.plate = 'T00101'`))[0].vin === 'MADEUPVN000000109' && (await W.page.locator(Q).count()) === 0, await W.words());
await q(`UPDATE vehicle_profile SET vin = 'MADEUPVN000000108' WHERE vehicle_ext_id = 'v101'`); await W.go('add-car/sheet'); await W.go('add-car'); t = await W.words(Q); check('a plate that comes back on another car asks for the new plate, with that car chosen', /If it has a new plate now, record that/.test(t) && /plate=T00101/.test(await W.page.locator(`${Q} a`).getAttribute('href')), t); check('nothing thrown', W.errs.length === 0, W.errs); await W.close();
const M4 = await open({ phone: true, width: 390, dark: true }); await M4.go('add-car'); check('the question fits a phone', (await M4.words(Q)).length > 40 && (await M4.faults()).length === 0, await M4.faults()); await M4.close(); await q(`DELETE FROM vehicle_profile WHERE vehicle_ext_id = 'v101'`);

console.log('\n5. on a phone, light and dark');
for (const dark of [false, true]) for (const tab of ['', '/sheet', '/plate']) { const M = await open({ phone: true, width: 390, dark }); await M.go(`add-car${tab}`); check(`add-car${tab}${dark ? ', dark' : ''} fits`, (await M.faults()).length === 0 && M.errs.length === 0, [await M.faults(), M.errs]); await M.close(); }
await end();

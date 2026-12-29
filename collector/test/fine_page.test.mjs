/* A LIST OF FINES, AND A SAVED FINE PUT RIGHT, AS A PERSON DOES IT.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), audit C12, 2026-12-28; api/public/fine.js and
   sheetload.js over the real routes (test/fines_file.test.mjs holds the rules).

   Taken out one at a time and watched to fail:
     · `drivers: ctx.chosen` in fine.js          section 1: the chosen name is lost
     · ev.stopPropagation() there                section 1: choosing clears the check
     · fine: { OPS: 'VEH' } in access.js         section 3: Operations is turned away
     · mayCharge() before the ticks              section 3: Operations is offered them */
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rig, box, PNG } from './upkeep_rig.mjs';
import { today, addDays } from '../api/public/garage_ui.js';
const R = await rig(/\/api\/(fines|fleet\/cars|picture\/car|costs\/people)/); const { check, q, get, post, open, end } = R;
for (const [i, p] of ['T00001', 'T00002'].entries()) await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', $1, $2, 'ecosine', 'Make', 'Model', 2024, $3)`, [`v${i}`, p, `MADEUPVN${i}`]);
const ids = []; for (const n of ['One', 'Two']) { const [d] = await q(`INSERT INTO driver (full_name) VALUES ($1) RETURNING id::int AS id`, [`Test Driver ${n}`]); ids.push(d.id); await q(`INSERT INTO driver_platform_id (driver_id, platform, external_id) VALUES ($1, 'uber', $2)`, [d.id, `drv${n}`]); }
const D = addDays(today(), -10); const dmy = D.split('-').reverse().join('/');
for (const [n, p, d, a, z] of [['a', 'T00001', 'One', '10:00', '10:40'], ['b', 'T00002', 'Two', '09:00', '09:30'], ['c', 'T00002', 'One', '18:00', '18:30']]) await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at, status) VALUES ('uber', $1, 'ecosine', $2, $3, $4, $5, $6, 'completed')`, [n, p, `drv${d}`, `Test Driver ${d}`, `${D}T${a}:00+04:00`, `${D}T${z}:00+04:00`]);
const dir = mkdtempSync(join(tmpdir(), 'fines-')); const csv = join(dir, 'fines.csv'); const png = join(dir, 'list.png'); writeFileSync(png, PNG);
writeFileSync(csv, ['Ticket Number,Ticket Date,Ticket Time,Plate Code,Plate Number,Ticket Fee,Ticket Violation', `D-1,${dmy},10:20,T,00001,600,Speeding`, `D-2,${dmy},13:00,T,00002,200,Parking`, `D-3,${dmy},13:30,T,00002,300,Lane`, `D-4,${dmy},13:00,,99999,200,Parking`].join('\n'));

console.log('\n1. a list from a file');
const P = await open(); const L = '[data-panel="fine-sheet"]';
await P.go('fine'); check('the list is one tab away', (await P.page.locator('a[href="#fine/sheet"], [data-tab="sheet"], .tabs a:has-text("Fine and Salik files")').count()) > 0);
await P.go('fine/sheet'); check('the files as they are downloaded go in one box, any other list under it', /The files/i.test(await P.words(L)) && /Another kind of file/.test(await P.words(L)), await P.words(L)); await P.page.locator(`${L} details.f-other > summary`).click();
await P.page.setInputFiles(box('file'), csv); await P.page.waitForSelector(`${L} ${'[data-field="col-number"]'}`);
check('the columns are matched by their titles', (await P.page.inputValue(box('col-number'))) === '0' && (await P.page.inputValue(box('col-plate_code'))) === '3' && (await P.page.inputValue(box('col-amount'))) === '5');
await P.by('ahsan'); const see = P.page.locator(`${L} button:has-text("See what every row will do")`); await see.click(); await P.page.waitForTimeout(300);
check('without a picture or a reason it stops, in words', /Add one picture or PDF of the list, or say why there is none/.test(await P.words(L)));
await P.page.setInputFiles(box('proof'), png); await see.click(); await P.page.waitForSelector(`${L} select[data-row]`, { timeout: 8000 }).catch(() => {});
let t = await P.words(L); check('each row says who had the car, and what was left out', /Test Driver One/.test(t) && /D-4/.test(t) && /not on our car list/.test(t), t.slice(-900));
check('the rows with nobody stand first', (await P.page.locator(`${L} tr:has(select[data-row]) b`).allInnerTexts()).join() === 'D-2,D-3', await P.page.locator(`${L} tr:has(select[data-row]) b`).allInnerTexts());
await P.page.waitForFunction((s) => document.querySelectorAll(`${s} select[data-row] option`).length > 4, L); check('the people near that time are offered first', /near that time/.test(await P.page.locator(`${L} select[data-row]`).first().locator('option').nth(1).innerText()));
await P.page.locator(`${L} select[data-row]`).first().selectOption(String(ids[1])); await P.page.locator(`${L} input[data-f="why"]:visible`).fill('The office log says so');
const save = P.page.locator(`${L} button:has-text("Record 3 fines")`); check('choosing a driver keeps what was read', (await save.count()) === 1, await P.words(L)); await save.click().catch(() => {}); await P.page.waitForTimeout(900);
const rows = (await get('/api/fines')).body.rows; const of = (n) => rows.find((r) => r.number === n);
check('three are recorded with one picture, the chosen driver with its reason', rows.length === 3 && of('D-2').name === 'Test Driver Two' && of('D-2').person_why === 'The office log says so' && of('D-1').name === 'Test Driver One' && !of('D-3').person_id && new Set(rows.map((r) => r.picture)).size === 1, rows);
check('it says so, and the way back is there', /3 fines/.test(await P.words(L)) && (await P.page.locator(`${L} button:has-text("Back to the fines")`).count()) === 1, await P.words(L));

console.log('\n2. a saved fine put right, and many decided together');
await P.go('fine'); const E = '[data-panel="fine-list"]'; t = await P.words(); check('the first line says how many have no driver', /3 fines wait for somebody to decide who pays: AED 1,100.00\. 1 of them has no driver yet\./.test(t), t.slice(0, 400));
check('the one without a driver stands first', /^D-3/.test((await P.page.locator(`${E} tbody tr`).first().locator('b').first().innerText())), await P.page.locator(`${E} tbody tr`).first().innerText());
await P.page.locator(`${E} button:has-text("Name the driver")`).first().click(); await P.page.waitForFunction((s) => document.querySelectorAll(`${s} [data-field="person"] option`).length > 1, E);
await P.page.selectOption(`${E} [data-field="person"] select`, String(ids[0])); await P.page.fill(`${E} [data-field="why"] input`, 'The driver says so'); await P.by('haseeb'); await P.page.locator(`${E} button:has-text("See what it will do")`).last().click(); await P.page.waitForTimeout(400); await P.page.locator(`${E} button:has-text("Save the driver")`).click(); await P.page.waitForTimeout(900);
t = await P.words(E); check('the driver is on it, with who said so and why', /Haseeb said so on .*: The driver says so/.test(t) && !/Name the driver/.test(t), t.slice(0, 900));
await P.page.locator(`${E} button:has-text("Tick every fine that waits")`).click(); check('what is ticked is said, with the sum', /3 fines ticked, AED 1,100.00/.test(await P.words('.f-many')));
await P.page.click('.f-many [data-field="many-decision"] [data-code="driver"]'); await P.page.fill('.f-many [data-field="many-why"] input', 'They were driving'); await P.page.locator('.f-many [data-by="haseeb"]').click(); await P.page.locator('.f-many button:has-text("See what it will do")').click(); await P.page.waitForTimeout(600);
t = await P.words('.f-many'); check('the one this person named is left, with the reason', /2 fines, AED 800.00, would be decided/.test(t) && /D-3/.test(t) && /Left as they are/.test(t), t);
await P.page.locator('.f-many button:has-text("Decide 2 fines")').click(); await P.page.waitForTimeout(900); const after = (await get('/api/fines')).body; check('two are decided, one waits', after.rows.filter((r) => r.state === 'driver pays').length === 2 && after.totals.open === 1, after.totals);
check('one waiting fine needs no ticks', (await P.page.locator('.f-many').count()) === 0 && (await P.page.locator('[data-tick]').count()) === 0);
check('nothing was thrown', P.errs.length === 0, P.errs); check('nothing is wide or small', (await P.faults()).length === 0, await P.faults()); await P.close();
await post('/api/fines', { authority: 'RTA', number: 'R-1', plate: 'T00001', day: D, time: '10:10', amount: 100, reason: 'Parking', no_proof_why: 'seen on the site' }); await post('/api/fines', { authority: 'RTA', number: 'R-2', plate: 'T00002', day: D, time: '13:10', amount: 100, reason: 'Parking', no_proof_why: 'seen on the site' });
const Q = await open(); await Q.go('fine'); await Q.page.locator(`${E} button:has-text("Add a picture")`).first().click(); await Q.page.setInputFiles(`${E} [data-field="proof"] input`, png); await Q.by('ahsan').catch(() => {}); await Q.page.locator(`${E} [data-by="ahsan"]`).last().click().catch(() => {}); await Q.page.locator(`${E} button:has-text("Check it")`).click(); await Q.page.waitForTimeout(500); await Q.page.locator(`${E} button:has-text("Keep the picture")`).click(); await Q.page.waitForTimeout(800);
check('a picture is added to a saved fine', (await get('/api/fines')).body.totals.no_picture === 1, await Q.words(E)); await Q.close();

console.log('\n3. who sees what');
const O = await open({ role: 'OPS' }); await O.go('fine'); t = await O.words(); check('Operations records a fine and sees who had the car', /Record a fine/.test(t) && /Test Driver One/.test(t) && /Name the driver|Another driver/.test(t), t.slice(0, 700));
check('the money decision is not offered to Operations', (await O.page.locator('[data-tick], .f-many, button:has-text("The driver pays"), button:has-text("The company pays")').count()) === 0); check('nothing thrown for Operations', O.errs.length === 0, O.errs); await O.close();
const A = await open({ role: 'AUD' }); await A.go('fine'); t = await A.words(); check('the auditor reads and records nothing', /Recording one needs another permission/.test(t) && (await A.page.locator(`${E} tbody button`).count()) === 0, t.slice(0, 500)); await A.close();

console.log('\n4. on a phone, light and dark');
for (const dark of [false, true]) { const M = await open({ phone: true, width: 390, dark }); await M.go('fine'); check(`the list fits${dark ? ', dark' : ''}`, (await M.faults()).length === 0, await M.faults()); await M.go('fine/sheet'); await M.page.locator(`${L} details.f-other > summary`).click(); await M.page.setInputFiles(box('file'), csv); await M.page.waitForSelector('[data-field="col-number"]'); await M.page.setInputFiles(box('proof'), png); await M.by('ahsan'); await M.page.locator(`${L} button:has-text("See what every row will do")`).click(); await M.page.waitForTimeout(900); check(`so does what the file will do${dark ? ', dark' : ''}`, (await M.faults()).length === 0 && M.errs.length === 0, [await M.faults(), M.errs]); await M.close(); }
await end();

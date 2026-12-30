/* A GARAGE BILL THAT WAITS, AND MANY CARS WITH ONE REASON, AS A PERSON SEES THEM.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), audit C8 and C14, 2026-12-28; garagevisit.js,
   recordcost.js, offroad.js over the real routes (test/garage_second.test.mjs
   holds the arithmetic).

   Taken out one at a time and watched to fail:
     · the note of what waits in garagevisit.js        section 1
     · book.garage in recordcost.js                    section 2
     · the expected day of an out-of-service car       section 3 */
import { rig, box, chip } from './upkeep_rig.mjs';
import { today, addDays } from '../api/public/garage_ui.js';
const R = await rig(/\/api\/(garage\/|costs\/|export\/off-road)/); const { check, q, post, open, end } = R;
for (let i = 1; i <= 5; i += 1) await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ($1, 'ecosine', 'Make', 'Model', 2024, $2)`, [`T0000${i}`, `MADEUPVN${i}`]);
const garage = (await post('/api/garage/garage', { name: 'Garage A', kind: 'general' })).body.id;
const v = (await post('/api/garage/visit', { plate: 'T00001', kind: 'maintenance', work_type: 'brakes', reason: 'noise', state: 'repair', garage_id: garage })).body.id;

console.log('\n1. the visit says what waits');
const P = await open(); await P.go(`garage-visit/${v}`);
await P.page.locator('[data-panel="garage-lines"] button:has-text("Add a work line")').click();
await P.page.fill(box('description'), 'Gearbox'); await P.page.fill(box('parts'), '6000'); await P.by('ahsan'); await P.page.locator('[data-panel="garage-lines"] button:has-text("Save the line")').click(); await P.page.waitForTimeout(700);
let t = await P.words(); check('the sum that waits, in words, and out of the cost', /AED 6,300.* waits for a second person\. It is not in the car’s cost until then/.test(t), t.slice(0, 700));
check('the big figure does not say the cost is nothing', /Cost with VAT .{0,20}AED 6,300.* waits for a second person/i.test(t) || /waits for a second person/.test(await P.words('.glance')), await P.words('.glance'));
await P.go('garage/visits'); t = await P.words(); check('so does the list of visits', /AED 6,300.* waits for a second person/.test(t), t.slice(0, 500));
await P.go('garage/costs'); t = await P.words(); check('and the garage costs', /Waits for a second person/i.test(t), t.slice(0, 500));

console.log('\n2. approved where every other cost is approved');
await P.go('record-cost'); t = await P.words('[data-panel="cost-waiting"]'); check('it stands in the waiting list', /Garage A noise/.test(t) && /T00001/.test(t) && /AED 6,300/.test(t) && /entered by Ahsan/.test(t), t);
await P.page.locator('[data-part="garage-bills"] [data-do="approve"]').click(); await P.by('ahsan'); await P.page.locator('.g-formrow button:has-text("Approve")').click(); await P.page.waitForTimeout(500);
check('not by the one who typed it, said there', /you typed it/.test(await P.words('.g-formrow')), await P.words('.g-formrow'));
await P.by('hossam'); await P.page.locator('.g-formrow button:has-text("Approve")').click(); await P.page.waitForTimeout(900);
t = await P.words(); check('approved by another, and nothing waits', /Approved: the garage bill of AED 6,300/.test(t) && /Nothing waits/.test(await P.words('[data-panel="cost-waiting"]')), t.slice(0, 600));
await P.go(`garage-visit/${v}`); t = await P.words(); check('the visit has its cost', !/waits for a second person/.test(t) && /AED 6,300/.test(await P.words('.glance')), t.slice(0, 400));

console.log('\n3. many cars, one reason, one day');
await P.go('garage/off-road'); await P.page.waitForTimeout(200); if (!(await P.page.locator('[data-panel="off-road-many"]').count())) await P.go('off-road');
await P.page.locator('[data-do="many"]').click(); const boxes = P.page.locator('.g-carticks input'); check('the cars in a garage are not offered', (await P.words('.g-carticks')).includes('T00002') && !(await P.words('.g-carticks')).includes('T00001'), await P.words('.g-carticks'));
await P.page.locator('[data-tick]').click(); check('all shown are ticked at once', (await boxes.count()) === 4 && /4 cars ticked/.test(await P.words('[data-panel="off-road-many"]')));
await P.page.fill('.g-under input[type=search]', 'T00005'); await P.page.locator('.g-carticks input').first().uncheck(); await P.page.fill('.g-under input[type=search]', '');
check('a tick is kept while the list is narrowed', /3 cars ticked/.test(await P.words('[data-panel="off-road-many"]')));
await P.page.click(chip('reason', 'no_driver')); await P.page.evaluate(([s, d]) => { const i = document.querySelector(s); i.value = d; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }, [box('expected_back'), addDays(today(), 6)]);
await P.by('ahsan'); await P.page.locator('button:has-text("Save for the ticked cars")').click(); await P.page.waitForTimeout(900);
t = await P.words(); check('said once, and the list shows the reason and the day', /3 cars out of service: No driver\./.test(t) && (t.match(/No driver/g) || []).length >= 3 && (await q(`SELECT 1 FROM car_out_of_service WHERE expected_back = $1`, [addDays(today(), 6)])).length === 3, t.slice(0, 1200));
check('the list can be taken away', (await P.page.locator('a[href="/api/export/off-road.xlsx"]').count()) === 1);
check('nothing was thrown', P.errs.length === 0, P.errs); check('nothing is wide or small', (await P.faults()).length === 0, await P.faults());
await P.close();

console.log('\n4. on a phone, and for who may not record');
const M = await open({ phone: true, width: 390 }); await M.go('off-road'); const many = M.page.locator('[data-do="many"]'); check('the page opens on a phone', (await many.count()) === 1); await many.first().click().catch(() => {}); check('the form fits', (await M.faults()).length === 0, await M.faults()); await M.close();
/* The Dispatcher says why cars stand since 2026-12-30 ("All, texts included"); until then this line named the Dispatcher as who may only look. */
for (const [role, name, form] of [['DSP', 'the Dispatcher, who says why cars stand, gets the form and the file', 1], ['MGT', 'who may only look gets the file and no form', 0]]) {
  const D = await open({ role }); await D.go('off-road'); check(name, (await D.page.locator('[data-do="many"]').count()) === form && (await D.page.locator('a[href="/api/export/off-road.xlsx"]').count()) === 1, await D.words('[data-panel="off-road-many"]')); check(`nothing was thrown for ${role}`, D.errs.length === 0, D.errs); await D.close();
}
await end();

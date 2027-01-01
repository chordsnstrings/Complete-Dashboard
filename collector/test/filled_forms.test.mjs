/* A HANDOVER THAT FILLS ITSELF, AND AN ACCIDENT THAT PROPOSES THE DRIVER.
   ─────────────────────────────────────────────────────────────────────────
   OPS (docs/FIX-STATUS.md), 2026-12-30; api/public/filled.js, handover.js,
   accidents.js over the real routes. Made-up cars and drivers.
   REVERSIONS: see the end of the file. */
import { rig, box } from './upkeep_rig.mjs';
const R = await rig(/\/api\/(cars\/|garage\/(visit|garages|people|car)|accidents|people\/names|ledger\/people|costs)/); const { check, q, open, end } = R;
const dubai = (ms) => new Date(ms + 4 * 36e5).toISOString(); const now = Date.now(); const D = 864e5; const H = 36e5; const local = (ms) => dubai(ms).slice(0, 16);
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two'), (3, 'Test Driver Three')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'), ('uber','U-2',2,'human'), ('uber','U-3',3,'human')`);
const car = (p, make, model) => q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', $1, $1, 'ecosine', $2, $3, 2024, $4)`, [p, make, model, `MADEUPVN${p}`]);
await car('T20001', 'Tesla', 'Model Y'); await car('T20002', 'Make', 'Model'); await car('T20003', 'Make', 'Model'); await car('T20004', 'Make', 'Model');
const count = (p, source, at, km) => q(`INSERT INTO telemetry_snapshot (source, plate, fleet_id, captured_at, polled_at, odometer) VALUES ($1,$2,'ecosine',$3,now(),$4)`, [source, p, new Date(at).toISOString(), km]);
let k = 0; const trip = (plate, ext, name, from, to) => q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency) VALUES ('uber','ecosine',$1,$2,$3,$4,$5,$6,'completed',50,'card','AED')`, [`x${k += 1}`, ext, name, plate, new Date(from).toISOString(), new Date(to).toISOString()]);
/* T20001: signed for by One three days ago, its CABMAN counter four minutes old and
   one of two days ago. T20002: bookings of Two alone, read by hand two weeks ago.
   T20003: nothing at all. T20004: bookings of two drivers on one day. */
const hand = await R.post('/api/cars/handover', { plate: 'T20001', day: dubai(now - 3 * D).slice(0, 10), time: '09:05', from_person: 3, to_person: 1, unsigned_why: 'Made up for a test', km: '41000' }); check('the made-up handover is on record', hand.status === 200, hand.body);
await count('T20001', 'cabman', now - 4 * 6e4, 42345); await count('T20001', 'cabman', now - 2 * D, 41900); await count('T20004', 'cabman', now - 6 * 6e4, 77000);
const day2 = Date.parse(`${dubai(now - 5 * D).slice(0, 10)}T10:00:00+04:00`); await trip('T20002', 'U-2', 'Test Driver Two', day2, day2 + 40 * 6e4); await trip('T20002', 'U-2', 'Test Driver Two', day2 + 5 * H, day2 + 5.5 * H);
await q(`INSERT INTO car_km (plate, fleet_id, on_day, km, entered_by) VALUES ('T20002', 'ecosine', $1::date, 30000, 'ahsan')`, [dubai(now - 14 * D).slice(0, 10)]);
await trip('T20004', 'U-1', 'Test Driver One', day2, day2 + 30 * 6e4); await trip('T20004', 'U-3', 'Test Driver Three', day2 + 8 * H, day2 + 9 * H);
const known = async (p, at) => (await R.get(`/api/cars/known?plate=${p}${at ? `&at=${encodeURIComponent(at)}` : ''}`)).body;

const F = '[data-panel="handover-new"]'; const says = (page, key) => page.locator(`:is(#view,.m-deck) [data-field="${key}"] .fl-say:visible`).allInnerTexts().then((x) => x.join(' ').replace(/\s+/g, ' ').trim());
const val = (page, key) => page.locator(`:is(#view,.m-deck) [data-field="${key}"] :is(input:not(.tl-i), select, textarea)`).first().inputValue(); const pick = async (page, key, v) => { await page.locator(`:is(#view,.m-deck) [data-field="${key}"] select`).first().selectOption(v); await page.waitForTimeout(700); };
const setWhen = async (page, key, v) => { await page.fill(`:is(#view,.m-deck) [data-field="${key}"] input[type="datetime-local"]`, v); await page.locator(`:is(#view,.m-deck) [data-field="${key}"] input[type="datetime-local"]`).dispatchEvent('change'); await page.waitForTimeout(700); };

console.log('\n1. choosing the car fills the handover');
const P = await open(); const { page } = P; { const go = P.go; P.go = async (h) => { await page.goto('about:blank'); await go(h); }; } await P.go('handover/new'); await page.waitForTimeout(500); check('before a car is chosen nothing is filled and nothing is said', await page.locator('.fl-say:visible').count() === 0);
await pick(page, 'plate', 'T20001'); let t = await says(page, 'from'); check('who had it last is filled in, and from which handover', await val(page, 'from') === '1' && /^Filled in from the handover of \w+ \d+ \w+ at 09:05\.$|^Filled in from the handover of \d+ \w+( \d{4})? at 09:05\.$/.test(t), [await val(page, 'from'), t]);
t = await says(page, 'km'); check('its kilometers too, with the tracker and how old the count is', /^42,?345$/.test(await val(page, 'km')) && /Filled in from the CABMAN tracker, [45] min ago\./.test(t), [await val(page, 'km'), t]);
t = await says(page, 'battery'); check('a Tesla whose battery nobody read: the box is empty and says why', await val(page, 'battery') === '' && /has sent no battery reading/.test(t), t);
{ const km = page.locator('[data-field="km"] input').first(); await km.dispatchEvent('change'); await page.waitForTimeout(100); check('touched and left as it was: still the tracker\u2019s number, and the line stays', /^42,?345$/.test(await val(page, 'km')) && /CABMAN/.test(await says(page, 'km')), [await val(page, 'km'), await says(page, 'km')]);
  await pick(page, 'plate', 'T20004'); check('so another car brings its own number', /^77,?000$/.test(await val(page, 'km')), [await val(page, 'km'), await says(page, 'km')]); await pick(page, 'plate', 'T20001'); }
await page.fill(box('km').replace(' :is(input,select,textarea)', ' input'), '42350'); await page.waitForTimeout(100); check('a person changes the number: it is theirs, and the line goes', await page.locator('[data-field="km"] .fl-say:visible').count() === 0);
await pick(page, 'plate', 'T20004'); check('another car, whose count is known, does not write over what a person typed', await val(page, 'km') === '42350' && await page.locator('[data-field="km"] .fl-say:visible').count() === 0, await val(page, 'km')); await pick(page, 'plate', 'T20002'); check('but the driver of the first car goes out with it', await val(page, 'from') !== '1', await val(page, 'from'));
t = await says(page, 'from'); const w2 = (await known('T20002')).who; check('a driver the app is not sure of is marked as likely', w2.strength === 'suggested' ? (await val(page, 'from') === '2' && /^Likely, not sure\. Filled in/.test(t)) : (await val(page, 'from') === '' && t.length > 10), [w2, t]);
await P.go('handover/new?plate=T20002'); await page.waitForTimeout(900); t = await says(page, 'km'); check('kilometers that would have to be worked out are said, not filled in', await val(page, 'km') === '' && /^About 30,\d\d\d km by now: 30,000 km at the monthly reading on .+Read the dashboard\.$/.test(t), t);
await P.go('handover/new?plate=T20003'); await page.waitForTimeout(900); check('a car nobody knows anything of: empty boxes, each with its reason', await val(page, 'from') === '' && await val(page, 'km') === '' && /Nobody has read|nobody has read/.test(await says(page, 'km')) && (await says(page, 'from')).length > 10, [await says(page, 'from'), await says(page, 'km')]); check('and nothing about a battery it does not have', await says(page, 'battery') === '');
const reading = (min, level) => q(`INSERT INTO tesla_reading (vin, read_at, battery_level) VALUES ('MADEUPVNT20001', now() - make_interval(mins => $1), $2)`, [min, level]);
await reading(130, 55); await P.go('handover/new?plate=T20001'); await page.waitForTimeout(900); check('a battery read two hours ago is said, not filled in', await val(page, 'battery') === '' && /The car said 55% 2(\.\d)? h.* ago\. Read it on the screen/.test(await says(page, 'battery')), await says(page, 'battery'));
await reading(9, 61); await P.go('handover/new?plate=T20001'); await page.waitForTimeout(900); check('one of nine minutes ago is filled in, from the car itself', await val(page, 'battery') === '61' && /Filled in from the car itself, (9|10) min ago\./.test(await says(page, 'battery')), [await val(page, 'battery'), await says(page, 'battery')]);
await P.go('handover/new?plate=T20001&from=3'); await page.waitForTimeout(900); check('a giver the address names stays', await val(page, 'from') === '3' && await says(page, 'from') === '', [await val(page, 'from'), await says(page, 'from')]);

console.log('\n2. a handover written down later asks for its own minute');
await P.go('handover/new?plate=T20001'); await page.waitForTimeout(900); const then = local(now - 4 * D); await setWhen(page, 'when', then); const w4 = (await known('T20001', then)).who;
check('before that handover it was not with One, and the form says what is known of that minute', w4.person_id !== 1 && await val(page, 'from') !== '1', [w4, await val(page, 'from')]);
check('no count from before that minute: the number of today is taken out again', await val(page, 'km') === '' && /at that minute/.test(await says(page, 'km')), [await val(page, 'km'), await says(page, 'km')]);
await setWhen(page, 'when', local(now - 2 * D + H)); check('an hour after a count that day, that count is filled in, with its time', /^41,?900$/.test(await val(page, 'km')) && await val(page, 'from') === '1' && /CABMAN tracker, at \d\d:\d\d on/.test(await says(page, 'km')), [(await known('T20001', local(now - 2 * D + H))).who, await val(page, 'from'), await says(page, 'from'), await val(page, 'km'), await says(page, 'km')]);

console.log('\n3. saved: whose number it was');
const me = async (X) => { const b = X.page.locator(':is(#view,.m-deck) [data-by="ahsan"]:visible').first(); if (await b.count() && await b.getAttribute('aria-pressed') !== 'true') await b.click(); };
const save = async (to) => { await pick(page, 'to', to); await page.fill('[data-field="unsigned"] :is(input,textarea)', 'Made up for a test'); await me(P); await page.waitForTimeout(400); const go = page.locator(`${F} button:has-text("Check it")`); if (await go.isVisible().catch(() => false)) await go.click(); await page.waitForTimeout(900); await page.locator(`${F} button:has-text("Save the handover")`).click({ timeout: 6000 }).catch(async () => { check('the handover can be saved', false, (await P.words(F)).slice(-700)); }); await page.waitForTimeout(1200); };
await P.go('handover/new?plate=T20001'); await page.waitForTimeout(900); await setWhen(page, 'when', local(Date.now() - 5 * 6e4)); await save('2'); let [h] = await q('SELECT km::float AS km, km_from, from_person, to_person FROM car_handover ORDER BY id DESC LIMIT 1'); check('the count nobody changed is kept as the tracker\u2019s', h.km === 42345 && h.km_from === 'cabman' && Number(h.from_person) === 1 && Number(h.to_person) === 2, h);
check('and the page of the handover says so', /counted by its CABMAN tracker, not read on the dashboard/.test(await P.words()), (await P.words()).slice(0, 600));
await P.go('handover/new?plate=T20001'); await page.waitForTimeout(900); check('the next handover is given by the one who took it', await val(page, 'from') === '2', [await val(page, 'from'), await says(page, 'from')]);
await page.fill('[data-field="km"] input', '42351'); await save('3');
[h] = await q('SELECT km::float AS km, km_from FROM car_handover ORDER BY id DESC LIMIT 1'); check('a number a person typed is a person\u2019s', h.km === 42351 && h.km_from === null, h); check('nothing was thrown', P.errs.length === 0, P.errs);

console.log('\n4. an accident: who had the car at that minute');
const A = await open(); const pa = A.page; { const go = A.go; A.go = async (h) => { await pa.goto('about:blank'); await go(h); }; } const type = async (key, v) => { await pa.fill(`[data-field="${key}"] input`, v); await pa.locator(`[data-field="${key}"] input`).dispatchEvent('change'); await pa.waitForTimeout(800); };
await A.go('accident/new'); await pa.waitForTimeout(500); check('no car yet: nothing proposed', await val(pa, 'driver_id') === ''); const at2 = day2 + 7 * H;
await type('plate', 'T20001'); t = await says(pa, 'driver_id'); check('signed for: the driver is filled in, with the handover it comes from', await val(pa, 'driver_id') === 'Test Driver Three' && /Filled in from the handover of/.test(t) && await pa.locator('[data-do="agree"]').count() === 0, [await val(pa, 'driver_id'), t]);
await type('plate', 'T20002'); await setWhen(pa, 'happened_at', local(at2)); const wa = (await known('T20002', local(at2))).who; t = await says(pa, 'driver_id'); check('after the last booking of the only driver that day: they are proposed as likely, with why', wa.strength === 'suggested' && await val(pa, 'driver_id') === 'Test Driver Two' && /^Likely, not sure\. Filled in/.test(t), [wa, t]);
const fill = async () => { await pa.locator('[data-field="place"] input').first().fill('Test Road').catch(() => {}); await pa.locator('[data-field="fault"] [data-code]').last().click(); await me(A); }; await fill(); const Go = pa.locator('button:has-text("Record the accident")'); await Go.click(); await pa.waitForTimeout(700);
check('a likely driver is not recorded before somebody agrees', (await q('SELECT 1 FROM accident')).length === 0 && /press “Yes, it was them”, or choose another/.test(await A.words()), (await A.words()).slice(-500));
await pa.locator('[data-do="agree"]').click({ timeout: 6000 }).catch(() => {}); await Go.click(); await pa.waitForTimeout(1200); const [a] = await q('SELECT plate, person_id FROM accident ORDER BY id DESC LIMIT 1'); check('agreed to, it is recorded with that driver', a?.plate === 'T20002' && Number(a.person_id) === 2, [a, (await A.words()).slice(0, 400)]);
await A.go('accident/new/T20004'); await pa.waitForTimeout(500); await setWhen(pa, 'happened_at', local(day2 + 4 * H)); t = await says(pa, 'driver_id'); const w3 = (await known('T20004', local(day2 + 4 * H))).who; check('two drivers that day: none is chosen, and the reason is given', w3.person_id == null && await val(pa, 'driver_id') === '' && /Choose who was driving, or say that nobody was\./.test(t), [w3, t]);
await pa.fill('[data-field="driver_id"] input', 'Test Driver Two'); await setWhen(pa, 'happened_at', local(day2 + 20 * 6e4)); check('a driver a person chose is never written over', await val(pa, 'driver_id') === 'Test Driver Two' && (await known('T20004', local(day2 + 20 * 6e4))).who.person_id === 1, await val(pa, 'driver_id'));
await A.go('accident/new/T20001'); await pa.waitForTimeout(900); const had = await val(pa, 'driver_id'); await pa.fill('[data-field="no_driver_why"] input', 'It was parked'); await pa.waitForTimeout(200); check('nobody was driving: the name the app put there goes out again', had !== '' && await val(pa, 'driver_id') === '' && await says(pa, 'driver_id') === '', [had, await val(pa, 'driver_id'), await says(pa, 'driver_id')]); check('nothing was thrown', A.errs.length === 0, A.errs);

console.log('\n5. on the phone');
for (const [width, dark] of [[360, false], [390, true]]) { const M = await open({ width, phone: true, dark }); const at = `${width}${dark ? ' dark' : ''}`;
  await M.go('handover/new?plate=T20001'); await M.page.waitForTimeout(1000); check(`${at}: the handover fills itself and fits`, await val(M.page, 'from') === '3' && /Filled in from/.test(await says(M.page, 'km')), [await val(M.page, 'from'), await says(M.page, 'km')]); let f = await M.faults(); check(`${at}: nothing too wide, too small or too low`, f.length === 0, f);
  await M.go('accident/new/T20002'); await M.page.waitForTimeout(600); await setWhen(M.page, 'happened_at', local(at2)); check(`${at}: the accident proposes and asks`, await M.page.locator('[data-do="agree"]').count() === 1, await says(M.page, 'driver_id')); f = await M.faults(); check(`${at}: nothing too wide, too small or too low`, f.length === 0, f); check(`${at}: nothing was thrown`, M.errs.length === 0, M.errs); await M.close(); }
await end();
/* REVERSIONS, each run 2026-12-30 with this file and put back:
     · filled.js put(), `if (typed) return false` off           sections 1 and 4: a typed number, a named giver and a chosen driver are written over
     · filled.js say(), the app's own value left in the box     sections 2 and 4: the number of today stays on a handover of four days ago (4)
     · filled.js used(), the line kept after a change           section 1 (2)
     · handover.js, the minute never asked                      section 2 (3)
     · accidents.js, unsure() out of what is still missing      section 4: a likely driver is recorded with nobody agreeing
     · accidents.js, "nobody was driving" not clearing the name section 4
     · car_known.js, the handover not asked at a past minute    section 2: signed for, and "nobody had a booking"
     · car_handover.js, km_from never kept                      section 3 (2) */

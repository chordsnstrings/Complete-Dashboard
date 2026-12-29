/* THE SALIK AND FINE FILES IN ONE BOX, AND ONE YES FOR THE FINES.
   ─────────────────────────────────────────────────────────────────────────
   2026-12-29. api/public/dropfiles.js on Fine and on Salik statement, and
   Approve by the rule in fine.js, over the real routes (the rules themselves:
   test/salik_fine_files.test.mjs). Every file is made up (test/xls_write.mjs).

   Taken out one at a time and watched to fail:
     · the second address in send()         section 1: a fine file is "not taken"
     · `after` in dropfiles.js              section 1: "No fine waits" over three
     · the shared name in whoField           section 2: Ahsan shown, Haseeb sent
     · alone() in says()                    section 1: two files claim the same lines
     · the cap on the yes in fine.js        section 3: Operations is offered it
     · s.lost in dropfiles.js               section 5: a fine left out without a name
     · reading.first ? in dropfiles.js      section 5: the box stops for good
     · f.addEventListener('drop') as host   section 5: the kept box takes nothing */
import { rig, box } from './upkeep_rig.mjs';
import { salikXls, finesXls, zipOf } from './xls_write.mjs';
import { today, addDays } from '../api/public/garage_ui.js';
const R = await rig(/\/api\/(fines|fleet\/cars|picture\/car|costs\/(people|salik|form|entries|missing))/); const { check, q, get, post, open, end } = R;
for (const [i, [p, f]] of [['T10001', 'ecosine'], ['T10002', 'ecosine'], ['V20001', 'egari']].entries()) await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', $1, $2, $3, 'Make', 'Model', 2024, $4)`, [`v${i}`, p, f, `MADEUPVN${i}`]);
for (const n of ['One', 'Two']) { const [d] = await q(`INSERT INTO driver (full_name) VALUES ($1) RETURNING id::int AS id`, [`Test Driver ${n}`]); await q(`INSERT INTO driver_platform_id (driver_id, platform, external_id) VALUES ($1, 'uber', $2)`, [d.id, `drv${n}`]); }
const M = `${addDays(`${today().slice(0, 7)}-01`, -20).slice(0, 7)}-01`; const day = (n) => addDays(M, n - 1); const T1 = ['T', '10001']; const T2 = ['T', '10002'];
for (const [n, p, d, k] of [['a', 'T10001', 'One', 2], ['b', 'T10002', 'Two', 2], ['c', 'T10001', 'One', 5]]) await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at, status) VALUES ('uber', $1, 'ecosine', $2, $3, $4, $5, $6, 'completed')`, [n, p, `drv${d}`, `Test Driver ${d}`, `${day(k)}T08:00:00+04:00`, `${day(k)}T20:00:00+04:00`]);

const line = (txn, n, time, plate, amount = 4) => ({ txn, day: day(n), time, plate, amount });
const a = [line(1, 1, '23:10:00', T1), line(2, 2, '09:00:00', T1, 6), line(3, 2, '23:20:00', T2, 6)]; const b = [...a, line(4, 5, '10:00:00', T1), line(5, 5, '23:30:00', T1)];
const f1 = { number: '7001', day: day(2), time: '10:20', plate: T1, fee: 620 }; const f2 = { number: '7002', day: day(2), time: '11:00', plate: T2, fee: 500, what: 'نص / 2-14 Shading or tinting the taxi or limousine vehicle.' }; const f3 = { number: '7003', day: day(5), time: '12:00', plate: T1, fee: 300 };
/* Newest first, and names that say nothing or the wrong thing. */
const zip = zipOf({ 'x/later.xls': { bytes: salikXls({ account: '90000001', from: day(1), to: day(6), lines: b }), taken: `${day(6)}T09:00:00` }, 'x/egari.xls': { bytes: salikXls({ account: '90000001', from: day(1), to: day(3), lines: a }), taken: `${day(3)}T09:00:00` },
  'x/2.xls': { bytes: finesXls({ file_no: '80000001', lines: [f2, f3] }), taken: `${day(8)}T09:00:00` }, 'x/1.xls': { bytes: finesXls({ file_no: '80000001', lines: [f1, f2] }), taken: `${day(4)}T09:00:00` }, 'x/readme.txt': { bytes: Buffer.from('nothing') } });
const F = '[data-panel="fine-sheet"]'; const put = (P, name, buffer) => P.page.setInputFiles(box('files'), { name, mimeType: 'application/octet-stream', buffer }); const settled = (P, sel, re) => P.page.waitForFunction(([s, x]) => new RegExp(x).test(document.querySelector(s)?.innerText || ''), [sel, re], { timeout: 15000 }).catch(() => {});

console.log('\n1. a .zip of four files, two companies’ worth of names that say nothing');
const P = await open(); await P.go('fine/sheet'); await put(P, 'all.zip', zip); await settled(P, F, 'Save 4 files'); let t = await P.words(F);
check('four files are known by their content, with company, days and what they hold', (t.match(/Ecosine Transports LLC/g) || []).length >= 4 && /5 crossings, AED 24\.00/.test(t) && /3 crossings, AED 16\.00/.test(t) && /2 fines, AED 1,120\.00/.test(t), t);
check('files of one month do not each claim what is new', !/5 crossings new/.test(t) && !/2 new fines/.test(t), t); check('nothing is kept yet', (await q('SELECT 1 FROM statement_import')).length === 0 && (await q('SELECT 1 FROM fine_sheet')).length === 0);
await P.page.locator(`${F} button:has-text("Save 4 files")`).click(); check('it asks who is recording', /Say who is recording this/.test(await P.words(F))); await P.by('ahsan'); await P.page.locator(`${F} button:has-text("Save 4 files")`).click(); await settled(P, F, '4 files saved'); t = await P.words(F);
check('saved oldest first: every line once', /4 files saved\. 5 new crossings, AED 24\.00\. 3 new fines, AED 1,420\.00\./.test(t) && (await q('SELECT 1 FROM toll_crossing WHERE live')).length === 5, t);
t = await P.words(); check('the headline, the approval and the list hold them at once, with the files still there', /3 fines wait for somebody to decide who pays/.test(t) && !/No fine waits/.test(t) && /Approve by the rule/i.test(t) && /later\.xls/.test(t) && /7003/.test(t), t.slice(0, 700));
await put(P, 'all.zip', zip); await settled(P, F, 'Clear the list'); await P.page.waitForTimeout(300); t = await P.words(F); check('the same again: nothing new, and said so', (t.match(/Nothing new/g) || []).length >= 4, t);
await put(P, 'notes.pdf', Buffer.from('%PDF')); await settled(P, F, 'not an Excel'); check('a file of another kind is named and left', /not an Excel file/.test(await P.words(F)), await P.words(F));
await put(P, 'list.csv', Buffer.from('Date,Amount\n1,2\n')); await settled(P, F, 'does not know'); check('one the app does not know is sent below', /does not know this kind of file/.test(await P.words(F)), await P.words(F));
await put(P, 'z.xls', salikXls({ account: '90000009', from: day(1), to: day(1), lines: [line(90, 1, '23:00:00', ['Z', '99999'])] })); await settled(P, F, 'Which company'); check('a file with no car of ours asks which company', /Which company is it for/i.test(await P.words(F)), await P.words(F));
await P.page.selectOption(box('fleet_id'), 'egari'); await settled(P, F, 'Save 1 file'); check('…and then can be saved, the strange car named', /Z99999/.test(await P.words(F)) && /Egari/.test(await P.words(F)), await P.words(F));
check('nothing was thrown', P.errs.length === 0, P.errs);

console.log('\n2. one yes from a second person');
await P.go('fine'); const Y = '[data-panel="fine-rule"]'; t = await P.words(Y); check('what the rule says, before anything is pressed', /Drivers pay AED 920\.00/i.test(t) && /The company pays AED 500\.00/i.test(t) && /tinting/.test(t), t);
t = await P.words('[data-panel="fine-list"]'); check('each fine says what the rule says, and which are paid', /By the rule the driver pays/.test(t) && /By the rule the company pays \(tinting\)/.test(t) && /paid: off the list by/.test(t), t.slice(0, 900));
check('what waits comes before the form for one more fine', await P.page.evaluate(() => { const k = [...document.querySelectorAll('[data-panel]')].map((x) => x.dataset.panel); return k.indexOf('fine-rule') < k.indexOf('fine-form'); }));
/* One person at the keyboard: pressed on the other form, it is the name here too. */
await P.page.locator('[data-panel="fine-form"] [data-by="haseeb"]').click(); check('the name pressed on one form is the name on the approval', await P.page.locator(`${Y} [data-by].on`).evaluateAll((l) => l.map((x) => x.dataset.by).join()) === 'haseeb' && /Approved by/i.test(await P.words(Y)));
await P.page.locator(`${Y} button:has-text("See what it will do")`).click(); await settled(P, Y, 'Approve 3 fines'); await P.page.locator('[data-panel="fine-form"] [data-by="ahsan"]').click(); check('another name takes the check away', (await P.page.locator(`${Y} button:has-text("Approve 3 fines"):visible`).count()) === 0); await P.by('haseeb');
await P.page.locator(`${Y} button:has-text("See what it will do")`).click(); await settled(P, Y, 'Approve 3 fines'); await P.page.locator(`${Y} button:has-text("Approve 3 fines")`).click(); await P.page.waitForTimeout(900);
const rows = (await get('/api/fines')).body.rows; check('drivers are charged the whole fee, the company the tinting', rows.filter((r) => r.state === 'driver pays').map((r) => r.amount).sort().join() === '300,620' && rows.find((r) => r.number === '7002').state === 'company pays', rows.map((r) => [r.number, r.state]));
check('the panel is gone once nothing waits', (await P.page.locator(Y).count()) === 0); check('nothing is wide or small', (await P.faults()).length === 0 && P.errs.length === 0, [await P.faults(), P.errs]); await P.close();

console.log('\n3. Operations is given the box; the Salik page takes them too');
/* The rig's server has nobody signed in, so what the server lets Operations do is
   tried in roles_server; here: what its page shows. */
const O = await open({ role: 'OPS' }); await O.go('fine/sheet'); check('Operations is shown the box, and is not offered the yes', (await O.page.locator(box('files')).count()) === 1 && (await O.page.locator(Y).count()) === 0, await O.words(F)); check('nothing thrown there either', O.errs.length === 0, O.errs); await O.close();
const S = await open(); await S.go('salik-statement'); const L = '[data-panel="salik-load"]'; await put(S, 'eg.xls', salikXls({ account: '90000002', from: day(1), to: day(1), lines: [line(50, 1, '23:00:00', ['V', '20001'])] })); await settled(S, L, 'Save 1 file'); t = await S.words(L);
check('one file by itself says what is new and what was checked', /1 crossing new, AED 4\.00/.test(t) && /add up to the total printed on it|adds? up/.test(t), t); await S.by('ahsan'); await S.page.locator(`${L} button:has-text("Save 1 file")`).click(); await settled(S, L, '1 file saved'); await S.page.waitForTimeout(300);
check('it is on the list', /eg\.xls/.test(await S.words('[data-panel="salik-list"]')), await S.words('[data-panel="salik-list"]')); check('nothing thrown there', S.errs.length === 0, S.errs); await S.close();

console.log('\n5. a fine that cannot go in, a list with none on it, and the box after a save');
const G = await open(); await G.go('fine/sheet'); const strange = { number: '7201', day: day(7), time: '10:20', plate: ['T', '10009'], fee: 220 };
await put(G, 'one.xls', finesXls({ file_no: '80000001', lines: [f2, f3, strange] })); await settled(G, F, 'Save 1 file'); t = await G.words(F); check('the fine that will not go in is named: its number, car, amount and why', /Fine 7201, T10009, AED 220\.00: T10009 is not on our car list/.test(t), t);
await G.by('ahsan'); await G.page.locator(`${F} button:has-text("Save 1 file")`).click(); await settled(G, F, '1 file saved'); await G.page.waitForTimeout(400); check('and again beside the saved file', /Fine 7201, T10009, AED 220\.00/.test(await G.words(F)), await G.words(F));
const dropped = finesXls({ file_no: '80000001', lines: [] }); await G.page.evaluate(([sel, b64]) => { const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'empty.xls', { lastModified: Date.now() })); document.querySelector(`${sel} .depfile`).closest('.depform').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, [F, dropped.toString('base64')]);
await settled(G, F, 'empty'); await settled(G, F, 'Save 1 file'); t = await G.words(F); check('the box that stayed takes the next file dropped on it, and a list with no fine says so', /empty\.xls/.test(t) && !/one\.xls/.test(t) && /no fine on it/.test(t) && /0 fines/.test(t), t);
await put(G, 'one.xls', finesXls({ file_no: '80000001', lines: [f2, f3, strange] })); await settled(G, F, '7201'); check('and it still works after it', /7201/.test(await G.words(F)) && G.errs.length === 0, [await G.words(F), G.errs]); await G.close();

console.log('\n4. on a phone, light and dark');
for (const dark of [false, true]) { const m = await open({ phone: true, width: 390, dark }); await m.go('fine/sheet'); await put(m, 'all.zip', zip); await settled(m, F, 'Clear the list'); await m.page.waitForTimeout(300); check(`the files fit${dark ? ', dark' : ''}`, (await m.faults()).length === 0 && m.errs.length === 0, [await m.faults(), m.errs]); await m.close(); }
await end();

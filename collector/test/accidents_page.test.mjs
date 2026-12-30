/* THE ACCIDENT PAGES, WALKED BY A PERSON'S HANDS over the real routes.
   ─────────────────────────────────────────────────────────────────────────
   api/public/accidents.js, garagevisit.js and api/accident_routes.js together,
   in a browser: an accident is recorded at the road, its report is added, the
   claim is opened, agreed and paid, a driver's part is asked by one person and
   decided by another, and a garage visit is opened from it. Then the same page
   as somebody who may not see amounts, and at a phone's width.
   Made-up cars, people, garages and insurers only.

   REVERSIONS (each run 2026-12-25, failed as named, then put back; 30 passed
   with everything in place):
     accidents.js, the rule drawn as a plain line → the notes layer folds it:
       29 passed, 1 failed;
     garagevisit.js, the accident's boxes left in the form → 29 passed, 1 failed;
     garagevisit.js, accident_id not sent → the server refuses the visit and the
       suite stops at section 3;
     accidents.js, the money panels drawn for every role → 29 passed, 1 failed;
     accident_model.js, no bill counted as 0 → test/accidents.test.mjs, 72
       passed, 1 failed;
     accidents.js, noBill() saying "no repair bill yet" of every accident → the
       three checks of section 6b fail. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { shapeBody } from '../api/access/shape.js';
import { lookupEntry } from '../api/access/manifest.js';
import { ROLES } from '../api/public/access_model.js';
import { today, addDays } from '../api/public/garage_ui.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  \u2713 ${n}`)) : (fail++, console.log(`  \u2717 ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows);
await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('X10002','ecosine','Make','Model',2023,'MADEUPVIN2'), ('X10003','ecosine','Make','Model',2023,'MADEUPVIN3')`);
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One')`); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human')`);
await q(`INSERT INTO garage (id, name, kind, created_by) VALUES (1, 'Made Up Body Shop', 'body', 'ahsan')`);
const real = await mountAll(pg, {}); const api = `http://127.0.0.1:${real.port}`;
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const pdf = Buffer.from('%PDF-1.4 made up report');

const browser = await launchChromium();
const open = async ({ role = null, width = 1440 } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null;
  if (r) await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Test Person', email: 'test@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'optional', theme: null,
    fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: null } } }));
  await page.route(/\/api\/(accidents|garage\/(visit|garages|people|car)|costs|ledger\/receipt|driver-category)/, async (x) => {
    const u = new URL(x.request().url()); const resp = await x.fetch({ url: `${api}${u.pathname}${u.search}` });
    if (!r || x.request().method() !== 'GET') return x.fulfill({ response: resp });
    return x.fulfill({ response: resp, json: shapeBody(await resp.json(), lookupEntry('GET', u.pathname), lv).body });
  });
  const words = async (sel = '#view') => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  return { page, errs, words, go: async (hash) => { await page.goto(`${base}/?ui=desktop#${hash}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(400); }, close: () => ctx.close() };
};
const box = (k) => `.g-form [data-field="${k}"] :is(input:not(.tl-i),select,textarea)`;
const chip = (k, code) => `.g-form [data-field="${k}"] [data-code="${code}"]`;
const P = await open(); const { page, words, go } = P;
const by = (who) => page.locator(`.g-form [data-by="${who}"]`).first().click();
const press = async (name) => { await page.getByRole('button', { name, exact: true }).first().click(); await page.waitForTimeout(700); };
const says = () => words('.g-form .depverdict, .g-form .c-check');

console.log('\u00a71 recorded at the road');
await go('accidents');
check('with none on record it says so, and why that is not proof there was none', /No claim is open/.test(await words()) && /nothing else reports one/.test(await words()), (await words()).slice(0, 400));
await go('accident/new/X10002');
await press('Record the accident');
check('it asks for what is missing, in words', /Say what the report shows/.test(await says()) && /Say who is recording this/.test(await says()), await says());
await page.fill(box('happened_at'), `${addDays(today(), -12)}T08:30`); await page.fill(box('place'), 'A made up road'); await page.fill(box('driver_id'), 'Test Driver One');
await page.click(chip('fault', 'at_fault')); await by('ahsan'); await press('Record the accident'); await page.waitForTimeout(500);
const id = Number((page.url().match(/#accident\/(\d+)/) || [])[1]);
check('it opens the accident it saved', id > 0, page.url());
check('the first line says the report and the claim', /The report is red: our driver was at fault\. No claim is made\./.test(await words()), (await words()).slice(0, 300));
check('what is missing is listed: the number, the visit, the question of his part', (await page.locator('[data-code]').evaluateAll((n) => n.map((x) => x.dataset.code))).join().includes('report,visit,ask'), await words('[data-panel="accident-todo"], .c-checks'));
check('no bill entered is said, never AED 0.00', /No repair bill is entered yet/.test(await words()) && !/AED 0\.00/.test(await words()));

console.log('\u00a72 the report');
await press('Correct the details'); await page.fill(box('police_report'), 'P-77'); await by('ahsan'); await press('Save the changes');
check('the number is on it', /number P-77, no picture yet/.test(await words()), (await words()).slice(0, 700));
await press('Add a photo or PDF'); await page.click(chip('kind', 'police_report')); await page.setInputFiles(box('file'), { name: 'report.pdf', mimeType: 'application/pdf', buffer: pdf }); await by('ahsan'); await page.waitForTimeout(200); await press('Add the file');
check('the paper is on file and is a file, not a broken picture', /number P-77, on file/.test(await words()) && await page.locator('.g-file .g-pdf').count() === 1);

console.log('\u00a73 the repair, opened from the accident');
await page.getByRole('link', { name: 'Send the car to a garage' }).click(); await page.waitForTimeout(900);
check('the garage form does not ask again who drove or whose fault', await page.locator('[data-field="fault"], [data-field="driver_id"], [data-field="police_report"]').count() === 0 && /taken from it/.test(await words()), (await words()).slice(0, 400));
await page.selectOption(box('work_type'), 'body'); await page.selectOption(box('garage_id'), '1'); await by('ahsan'); await press('Open the visit'); await page.waitForTimeout(500);
const visit = Number((page.url().match(/#garage-visit\/(\d+)/) || [])[1]);
const v = (await q('SELECT accident_id::int AS a, driver_id::int AS d, fault, police_report AS p FROM garage_visit WHERE id = $1', [visit]))[0];
check('the visit carries the accident, its driver, fault and report', v?.a === id && v.d === 1 && v.fault === 'at_fault' && v.p === 'P-77', v);
check('and the visit\u2019s page leads back to it', await page.locator(`a[href="#accident/${id}"]`).count() >= 1);
await fetch(`${api}/api/garage/line`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', visit_id: visit, work_type: 'body', description: 'Door', parts: 2000, labour: 1000, vat: 150 }) });
/* A bill above the limit waits for a second person (api/garage_second.js), and the accident says so. */
await go(`accident/${id}`); check('the repair that waits is said, with its sum, and is not counted yet', /AED 3,150\.00 waits for a second person/.test(await words()), (await words()).slice(0, 900));
for (const g of await q('SELECT id::int AS id FROM garage_second WHERE approved_at IS NULL AND refused_at IS NULL AND dropped_at IS NULL')) await fetch(`${api}/api/costs/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ garage_second_id: g.id, answer: 'approve', by: 'hossam', dry_run: false }) });

console.log('\u00a74 the claim, agreed and paid');
await go(`accident/${id}`); await press('Open a claim');
check('our own insurer is the one offered when our driver was at fault', await page.locator(chip('whose', 'ours')).getAttribute('aria-pressed') === 'true');
await page.fill(box('insurer'), 'Insurer A'); await page.fill(box('asked'), '3,000'); await by('ahsan'); await press('Open the claim');
check('asked is not owed', /AED 3,000\.00 was asked for and nothing is agreed yet/.test(await words()) && /nothing is agreed, so nothing is owed/.test(await words()) && await page.getByRole('button', { name: 'Record insurer money' }).count() === 0, (await words()).slice(0, 400));
await press('Change the claim'); await page.fill(box('agreed'), '2500'); await by('ahsan'); await press('Save the claim');
check('agreed is owed', /The insurer still owes AED 2,500\.00/.test(await words()));
await press('Record insurer money'); await page.fill(box('amount'), '1500'); await page.fill(box('reference'), 'TT-1'); await page.setInputFiles(box('proof'), { name: 'p.png', mimeType: 'image/png', buffer: png }); await page.waitForTimeout(400); await by('ahsan');
await press('See what it will do');
const before = (await q('SELECT count(*)::int AS n FROM cost_entry'))[0].n;
check('it says what will happen before anything is saved', before === 0 && /lowers the cost of car X10002/.test(await says()) && await page.getByRole('button', { name: 'Save and send for approval' }).count() === 1, await says());
await press('Save and send for approval');
check('above the limit it waits, and is taken off nothing yet', /and AED 1,500\.00 waits for a second person/.test(await words()) && /The insurer still owes AED 2,500\.00/.test(await words()), (await words()).slice(0, 900));
await press('Approve'); await page.fill(box('why'), 'Seen on the bank'); await by('haseeb'); await press('Approve it');
const e = (await q('SELECT gross::float AS g, plate, category FROM cost_entry'));
check('one cost below zero on that car, once', e.length === 1 && e[0].g === -1500 && e[0].plate === 'X10002' && e[0].category === 'insurance_received', e);
check('who bears it adds up on the page', /AED 3,150\.00.*\u2212AED 1,500\.00.*AED 1,650\.00/.test(await words('.stmt')), await words('.stmt'));

console.log('\u00a75 the driver\u2019s part');
await press('Ask that the driver pays a part'); await page.fill(box('amount'), '200'); await page.fill(box('why'), 'Reversed without looking'); await by('ahsan'); await press('Send the question');
check('a question is not a charge', /Nothing is on his account until another person decides/.test(await words()) && (await q('SELECT count(*)::int AS n FROM driver_ledger'))[0].n === 0, (await words()).slice(-900));
await press('Decide it'); await page.click(chip('decision', 'charge')); await page.fill(box('why'), 'He signed for it'); await by('ahsan'); await press('See what it will do');
check('without what he signed it is not even sent', /Add a picture of what he signed/.test(await says()), await says());
await page.setInputFiles(box('proof'), { name: 's.png', mimeType: 'image/png', buffer: png }); await page.waitForTimeout(400); await press('See what it will do');
check('the person who asked may not decide', /Someone other than the person who asked/.test(await says()), await says());
await by('haseeb'); await press('See what it will do'); await press('Save the decision');
check('another person decides: his account and the car, together', (await q('SELECT count(*)::int AS n FROM driver_ledger'))[0].n === 1 && /AED 1,450\.00/.test(await words('.stmt')), await words('.stmt'));

console.log('\u00a76 the list');
await go('accidents');
check('the first line answers the page', /1 claim is open\. Insurers owe the company AED 1,000\.00\./.test(await words()), (await words()).slice(0, 300));
check('the rule is on the page, not behind a note', await page.getByText('It is not taken off a cost before that.').isVisible());
check('no error in the page', P.errs.length === 0, P.errs); await P.close();

console.log('\u00a76b why there is no cost of ours');
/* "No repair bill yet" is not the reason for a car written off, nor for a
   repair somebody else paid straight to the garage. */
await q(`INSERT INTO accident (id, fleet_id, plate, happened_at, fault, recorded_by) VALUES (901,'ecosine','X10003',now() - interval '9 days','not_at_fault','ahsan'), (902,'ecosine','X10003',now() - interval '30 days','not_at_fault','ahsan')`);
await q(`INSERT INTO garage_visit (id, plate, kind, work_type, reason, in_at, state, back_at, garage_id, fault, who_pays, accident_id, opened_by) VALUES
  (901,'X10003','accident','body','Made up',now() - interval '8 days','written_off',NULL,1,'not_at_fault','company',901,'ahsan'), (902,'X10003','accident','body','Made up',now() - interval '29 days','back',now() - interval '25 days',1,'not_at_fault','insurer',902,'ahsan')`);
await q(`INSERT INTO garage_line (visit_id, work_type, description, parts, labour, vat, added_by) VALUES (902,'body','Made up',500,300,40,'ahsan')`);
{
  const W = await open(); await W.go('accident/901'); const w = await W.words();
  check('a car written off waits for no repair bill, and the page says what is missing instead', /written off, so no repair bill/.test(w) && /What the car was worth is not counted here/.test(w) && !/no repair bill yet/i.test(w), w.slice(0, 900));
  await W.go('accident/902'); const o = await W.words();
  check('a repair the insurer paid to the garage is not one whose bill is missing', /somebody else paid the repair/.test(o) && /AED 840\.00 of repair is paid by somebody else/.test(o) && !/no repair bill yet/i.test(o), o.slice(0, 900));
  await W.go('accidents'); const l = await W.words('[data-panel="accidents-all"]'); check('and the list says the same two reasons', /written off, so no repair bill/.test(l) && /somebody else paid the repair/.test(l), l);
  await W.close();
}
await q('DELETE FROM garage_line WHERE visit_id = 902'); await q('DELETE FROM garage_visit WHERE id IN (901, 902)'); await q('DELETE FROM accident WHERE id IN (901, 902)');

{
  const W = await open(); await W.page.route(/\/api\/accidents(\?|$)/, (x) => x.fulfill({ json: { day: today(), rows: [], quiet_days: 14, visits_without: [], totals: { accidents: 0, this_year: 0, undecided: 0, claims_open: 0, owed: 0, asked_open: 0, claims_asked: 0, received_year: 0, waiting: 0, to_decide: 0 } } }));
  await W.go('accidents'); const w = await W.words();
  check('with no accident at all it does not say every claim has an answer', /none is on record/.test(w) && !/every one has an answer|every report decided/.test(w) && W.errs.length === 0, [w.slice(0, 600), W.errs]); await W.close();
}

console.log('\u00a77 a reader who may not see amounts');
const NO_GAR = ROLES.find((r) => r.levels.GAR !== 'F' && r.levels.VEH === 'F' && r.levels.ID === 'F'); const NO_ID = ROLES.find((r) => r.levels.ID !== 'F' && r.levels.VEH === 'F');
for (const [role, without, seen] of [[NO_GAR, /AED \d/, /not shown|do not include|does not include/i], [NO_ID, /Test Driver One/, /not shown to your role/]].filter(([r]) => r)) {
  const R = await open({ role: role.code }); await R.go(`accident/${id}`); const w = await R.words();
  check(`${role.code}: nothing withheld is drawn, and the page says so`, !without.test(w) && seen.test(w) && R.errs.length === 0, [w.slice(0, 500), R.errs]); await R.close();
}
{ const D = await open({ role: 'DSP' }); await D.go('accidents'); const link = await D.page.locator('a.btn.primary', { hasText: 'Record an accident' }).count(); await D.go('accident/new'); const w = await D.words();
  check('the Dispatcher records an accident: the driver on the road calls the desk', link === 1 && !/can read accidents but not record/.test(w) && D.errs.length === 0, [link, w.slice(0, 300), D.errs]); await D.close(); }
console.log('\u00a78 at a phone\u2019s width');
const M = await open({ width: 390 });
for (const h of ['accidents', `accident/${id}`, 'accident/new']) { await M.go(h); check(`#${h.replace(/\d+/, 'id')} fits 390 px`, await M.page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0); }
await M.page.goto(`${base}/?ui=phone#accidents`, { waitUntil: 'networkidle' }); await M.page.waitForTimeout(700);
check('and the phone build opens it by its own name', /1 claim is open/.test(await M.words('body')) && M.errs.length === 0, [(await M.words('body')).slice(0, 200), M.errs]);
await M.close();
await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

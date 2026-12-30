/* ADD DRIVERS, CONTRACTS AND THE JOIN, WALKED BY A PERSON'S HANDS.
   ─────────────────────────────────────────────────────────────────────────
   api/public/driversheet.js, driver_record_ui.js, contracts.js and sameperson.js in a
   browser, over the real routes and the made-up company of the practice server
   (mock_people.mjs, mock_pay.mjs): one sheet is filled, checked, sent by one
   person and approved by another; a driver is added on the day of hiring; a
   mobile, a fleet and a wrong account are put right; two records are joined;
   and many contract lines are approved at once. Then the same pages as the
   roles that open them, and at a phone's width. Made-up people only.

   REVERSIONS (each run 2026-12-28, failed as named, then put back):
     contracts.js, half days of leave rounded → "Contracts shows the same facts";
       its line about the waiting sheet out → "Contracts says a sheet waits";
       every line sent in place of the ticked ones → "all ticked lines…";
     people_sheet.js, the mobile as stored → "what changes is said…"; the word on
       another bank's code not kept → "the second person reads every row";
     cost_ui.js, the way to the other record out → "…with the way to that record";
     driver_record_ui.js, the question out → "a mobile another driver uses…";
     driversheet.js, a mobile taken for granted → the Technician's page fails to
       draw; the waiting accounts not listed → "it is listed for the second person";
     driversheet.js or driver_record_ui.js, the answer to hr_name out → no button
       answers it and the suite stops there;
     sameperson.js, the two records not named → "each pair says it is two records";
     approvals.js, dry_run not said → "the Owner's Commit this…". */
import { writeFileSync } from 'node:fs';
process.env.PAY_BY_DRIVER = 'practice';
const { app: mock } = await import('../mockapi.mjs');
const { launchChromium, pressed } = await import('./browser.mjs');
const { shapeBody } = await import('../api/access/shape.js');
const { lookupEntry } = await import('../api/access/manifest.js');
const { ROLES } = await import('../api/public/access_model.js');
const { ibanProblem } = await import('../src/pay/iban.js');
const { today, addDays } = await import('../api/public/garage_ui.js');

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  \u2713 ${n}`)) : (fail++, console.log(`  \u2717 ${n} ${typeof x === 'string' ? x.slice(0, 900) : JSON.stringify(x)}`)); };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const get = (p) => fetch(`${base}${p}`).then((r) => r.json());
const iban = (n) => { const b = `997${String(n).padStart(16, '0')}`; for (let k = 2; k < 99; k += 1) { const v = `AE${String(k).padStart(2, '0')}${b}`; if (!ibanProblem(v)) return v; } return null; };
const T = today(); const names = (await get('/api/people/names')).people; const nameOf = (id) => names.find((p) => p.person_id === id).name;

/* The made-up company is built at the first question, about ten seconds. */
await get('/api/people/sheet');
const browser = await launchChromium();
const open = async ({ role = null, width = 1440, dark = false } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light' }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null;
  if (r) {
    await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Test Person', email: 'test@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'optional', theme: null,
      fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: null } } }));
    await page.route(/\/api\/people\/(added|one)|\/api\/person\/merge/, async (x) => { const resp = await x.fetch(); if (x.request().method() !== 'GET') return x.fulfill({ response: resp }); const u = new URL(x.request().url()); return x.fulfill({ response: resp, json: shapeBody(await resp.json(), lookupEntry('GET', u.pathname), lv).body }); });
  }
  const words = async (sel = '#view') => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  return { page, errs, words, go: async (hash) => { await page.goto(`${base}/?ui=${width < 500 ? 'phone' : 'desktop'}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(400); },
    shot: async (n) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${n}.png`, fullPage: true }); }, close: () => ctx.close() };
};
const P = await open(); const { page, words, go, shot } = P; page.setDefaultTimeout(9000);
const F = (scope, k) => page.locator(`${scope} [data-field="${k}"] :is(input:not(.tl-i),select,textarea)`).first();
const day = (scope, k, v) => F(scope, k).evaluate((n, x) => { n.value = x; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const by = (scope, who) => page.locator(`${scope} [data-by="${who}"]`).first().click();
const press = async (scope, label) => { await pressed(page.locator(`${scope} button`, { hasText: label }).first()); await page.waitForTimeout(150); };
/* The answer to a check or a save: wait for the words, not for a time. */
const until = async (sel, re, ms = 9000) => { const t = Date.now(); let w = ''; while (Date.now() - t < ms) { w = await words(sel); if (re.test(w)) return w; await page.waitForTimeout(100); } return w; };

console.log('\n1. every driver from one spreadsheet');
await go('driver-sheet'); let w = await words();
check('the first line answers how many lack something', /Something is missing on file for \d+ of \d+ drivers\./.test(w), w.slice(0, 300));
const D0 = await get('/api/people/sheet'); check('and it is the server\u2019s count', w.includes(`for ${D0.people.missing} of ${D0.people.all} drivers`), D0.people);
const xl = await fetch(`${base}${await page.locator('[data-panel="ds-load"] a.btn').getAttribute('href')}`); check('the download is an Excel file', xl.status === 200 && /spreadsheetml/.test(xl.headers.get('content-type') || ''), xl.headers.get('content-type'));
const co = (await get('/api/pay/contracts')).people.filter((d) => d.person_id > 100 && d.person_id < 400); const lack = co.filter((d) => d.missing.includes('worker_no')).slice(0, 2); const full = co.find((d) => !d.missing.length && !d.left);
const one = lack[0]; const csv = [['Driver number', 'Name', 'Mobile', 'Fleet', 'Category', 'Joining date', 'Basic wage a month (AED)', 'Worker number', 'IBAN', 'Bank code', 'Leave days left', 'Unpaid days before', 'Starts on'],
  [one.person_id, one.name, '0509990001', 'Ecosine', '', '2024-05-01', 1650, '12345678901234', iban(1), '998123456', 9.5, 2, ''],
  [lack[1].person_id, lack[1].name, '', '', '', '', '', '12345678901235', 'AE000000000000000000001', '997123456', '', '', ''],
  ['', 'Test Driver New', '0509990002', 'Egari', 'Fixed Salary Driver', addDays(T, 3), 4100, '', '', '', '', '', ''],
  [full.person_id, full.name, '', '', '', '', '', '', '', '', '', '', '']].map((r) => r.join(',')).join('\n');
const file = `${process.env.TMPDIR || '/tmp'}/people-sheet-${process.pid}.csv`; writeFileSync(file, csv);
await F('[data-panel="ds-load"]', 'file').setInputFiles(file); w = await until('[data-panel="ds-load"]', /Which column is which/);
check('the columns are matched and shown before anything is read', /4 rows read, the titles are on row 1/.test(w) && /The first rows of the file/.test(w), w);
check('each column has its own answer', await F('[data-panel="ds-load"]', 'col-iban').evaluate((n) => n.selectedOptions[0].textContent) === 'IBAN' && await F('[data-panel="ds-load"]', 'col-leave_left').evaluate((n) => n.selectedOptions[0].textContent) === 'Leave days left');
await by('[data-panel="ds-load"]', 'ahsan'); await press('[data-panel="ds-load"]', 'See what every row will do'); w = await until('[data-panel="ds-load"]', /Rows that go in/);
check('a wrong IBAN is refused, in words', /Rows we refuse/.test(w) && /Refused:.*IBAN/i.test(w), w);
check('what changes is said with what it was', /Mobile: 050 999 0001/.test(w) && /Joining date: 1 May 2024/.test(w) && /was /.test(w), w);
check('a driver not here yet is marked new', /Test Driver New row 4, new here/.test(w), w);
check('nothing is saved by a check', (await get('/api/people/sheet')).sheets.length === 0); await shot('sheet-check');
await press('[data-panel="ds-load"]', 'Send 2 drivers for approval'); w = await until('#view', /waits for a second person\./);
check('the page says it waits, and for how many', /A sheet with 2 drivers waits for a second person/.test(w), w.slice(0, 400));
check('the second person reads every row', /Mobile: 050 999 0001/.test(await words('[data-panel="ds-sheet"]')) && /of another bank than the IBAN/.test(await words('[data-panel="ds-sheet"]')) && /Rows refused when it was loaded/.test(await words('[data-panel="ds-sheet"]')), await words('[data-panel="ds-sheet"]'));
check('a whole account number is nowhere on the page', !(await page.content()).includes(iban(1)) && !(await page.content()).includes('12345678901234')); await shot('sheet-waits');
await go('contracts'); check('Contracts says a sheet waits, and where', /A driver sheet with 2 drivers waits for a second person/.test(await until('#view', /What is on file/)) && await page.locator('#view a[href*="driver-sheet"]', { hasText: 'Open the sheet' }).count() === 1, (await words()).slice(0, 700));
await go('driver-sheet'); const answer = async (who) => { await press('[data-panel="ds-sheet"]', 'Approve the whole sheet'); await by('[data-panel="ds-sheet"] .depform', who); await press('[data-panel="ds-sheet"] .depform', 'Approve all of it'); };
await answer('ahsan'); w = await until('[data-panel="ds-sheet"] .depform', /second person|loaded|yourself|own/i); check('whoever loaded it cannot approve it', (await get('/api/people/sheet')).sheets[0].state === 'waiting', w);
await go('driver-sheet'); await answer('haseeb'); w = await until('#view', /Something is missing|Everything is on file/); check('a second person approves all of it at once', (await get('/api/people/sheet')).sheets[0].state === 'agreed', w.slice(0, 300));
await go('contracts'); const row = page.locator('[data-panel="contracts"] tr, [data-panel="contracts-list"] tr, #view tr', { hasText: one.name }).last(); w = ((await row.innerText()) || '').replace(/\s+/g, ' ');
check('Contracts shows the same facts', /1 May 2024/.test(w) && /1,650\.00/.test(w) && /9\.5 days/.test(w) && /ends in 1234/.test(w), w);

console.log('\n2. one new driver');
await go('driver-sheet/add'); w = await words(); check('the driver of the sheet is there, without an account', /1 driver added here has no platform account yet/.test(w) && /Test Driver New/.test(w) && /None yet/.test(w), w.slice(0, 600));
const A = '[data-panel="da-form"]'; const fill = async (o) => { for (const [k, v] of Object.entries(o)) if (k === 'joined') await day(A, k, v); else if (['fleet', 'category'].includes(k)) await F(A, k).selectOption(v); else await F(A, k).fill(v); };
await press(A, 'Check it'); check('an empty form says what is missing', /Type the name/.test(await words(A)) && /Choose the fleet/.test(await words(A)), await words(A));
await fill({ name: 'Test Driver Day One', phone: '0509990002', fleet: 'ecosine', joined: T, category: 'new' }); await by(A, 'ahsan'); await press(A, 'Check it'); w = await until(A, /Open the record of/);
check('a mobile that is another driver\u2019s is refused, with the way to that record', /Open the record of Test Driver New/.test(w), w);
await fill({ name: 'Test Driver New', phone: '0509990003' }); await press(A, 'Check it'); w = await until(A, /another person with the same name/); check('a name already here is asked about', /It is another person with the same name/.test(w), w);
/* HR's own list has the mobile for another name (review, 2026-12-28): the question
   of the server is asked once, and the yes goes back with the next check. */
const hrAsks = async (path, scope, go2) => { const sent = []; const want = 'That mobile is on HR\u2019s list for Test Driver Listed.'; const hold = (x) => { const b = x.request().postDataJSON(); sent.push(Boolean(b.hr_ok)); return b.hr_ok ? x.continue() : x.fulfill({ status: 409, json: { ok: false, error: 'conflict', detail: want, hr_name: true } }); };
  await page.route(`**${path}*`, hold); await go2(); const seen = await until(scope, /on HR\u2019s list for/); await press(scope, 'Yes, it is this driver\u2019s number'); await page.waitForTimeout(600); await page.unroute(`**${path}*`, hold); return { seen, sent }; };
await fill({ name: 'Test Driver Day One' }); let h = await hrAsks('/api/people/driver', A, () => press(A, 'Check it')); check('a mobile HR lists for another name is asked about, and yes goes back with it', /Test Driver Listed/.test(h.seen) && h.sent.join() === 'false,true', h);
await page.locator(`${A} button`, { hasText: 'Add the driver' }).waitFor(); w = await words(A); check('the check says what the save makes', /Test Driver Day One/.test(w), w); await shot('add-check');
await press(A, 'Add the driver'); w = await until('#view', /2 drivers added here have no platform account yet/); check('the driver is on the list at once', /Test Driver Day One/.test(await words('[data-panel="da-list"]')), w.slice(0, 500)); await shot('add-list');

console.log('\n3. one driver: the mobile, the fleet, the accounts');
await go('driver-sheet/one'); w = await words(); check('without a driver chosen, the page names those no text can reach', /\d+ drivers? ha(s|ve) no mobile/.test(w) && await page.locator('[data-panel="do-mute"] a.btn').count() === (await get('/api/people/added')).no_mobile.length, w.slice(0, 500));
await go('driver-sheet/one/402'); await press('[data-panel="do-phone"]', 'Set the mobile'); const M = '[data-panel="do-phone"] .depform'; await F(M, 'phone').fill('0500000012'); await F(M, 'note').fill('A call with the driver'); await by(M, 'ahsan'); await press(M, 'Check it');
w = await until(M, /number now/); check('a mobile another driver uses is asked about', /Yes, it is this driver\u2019s number now/.test(w), w);
await F(M, 'phone').fill('0509990004'); h = await hrAsks('/api/people/phone', M, () => press(M, 'Check it')); check('and so on the mobile form', h.sent.join() === 'false,true', h); await page.locator(`${M} button`, { hasText: 'Use this mobile' }).waitFor(); await press(M, 'Use this mobile'); w = await until('#view', /mobile set by HR|050 999 0004/);
check('the mobile HR set is the one in use', /050 999 0004/.test(await words('.glance, .strip, #view')) && /In use/.test(await words('[data-panel="do-phone"]')), w.slice(0, 500));
await press('[data-panel="do-fleet"]', 'Set the fleet'); const G = '[data-panel="do-fleet"] .depform'; await F(G, 'fleet').selectOption('ecosine'); await day(G, 'from_day', T); await F(G, 'note').fill('The contract'); await by(G, 'ahsan'); await press(G, 'Check it'); await page.locator(`${G} button`, { hasText: 'Save the fleet' }).waitFor(); await press(G, 'Save the fleet');
w = await until('[data-panel="do-fleet"]', /In force/); check('the fleet has its day and stands', /Ecosine/.test(w) && /In force/.test(w), w); await shot('one');
await go('contracts'); w = ((await page.locator('#view tr', { hasText: nameOf(402) }).last().innerText()) || '').replace(/\s+/g, ' '); check('and Contracts uses it', /Ecosine/.test(w), w);
await go('driver-sheet/one/402'); const S = '[data-panel="do-accounts"] .depform'; await press('[data-panel="do-accounts"]', 'This account is not theirs'); await F(S, 'why').fill('Another photo on the account'); await by(S, 'ahsan'); await press(S, 'See what moves'); await page.locator(`${S} button`, { hasText: 'Ask a second person' }).waitFor();
w = await words(S); check('what moves is said before the save', /trip/i.test(w), w); await shot('split-check'); await press(S, 'Ask a second person'); w = await until('#view', /Waits for a second person/); check('nothing moves yet', /waits for a second person/.test(await words('[data-panel="do-accounts"]')), await words('[data-panel="do-accounts"]'));
await go('driver-sheet/add'); check('it is listed for the second person without choosing a driver', /Accounts on the wrong driver/.test(await words()) && /Another photo on the account/.test(await words('[data-panel="ds-splits"]')));
await press('[data-panel="ds-splits"]', 'Agree'); const Y = '[data-panel="ds-splits"] .depform'; await by(Y, 'haseeb'); await press(Y, 'See what moves'); await page.locator(`${Y} button`, { hasText: /^Agree$/ }).waitFor(); await press(Y, 'Agree'); await page.waitForTimeout(900);
const after = await get('/api/people/one?person=402'); check('a second person agrees and the account is off', after.accounts.length === 0 && after.splits[0].state === 'agreed', after);

console.log('\n4. two records that are one driver');
await go('same-person'); check('each pair says it is two records', /driver number 401 and driver number 405/.test(await words()));
await press('.sp-records', 'Join these records'); const J = '.sp-records .depform'; w = await until(J, /Which record stays/); check('both records are shown with what they hold', /driver number 401/.test(w) && /driver number 405/.test(w) && /Lines on the driver\u2019s account/.test(w), w);
await F(J, 'why').fill('One Emirates ID on both'); await by(J, 'ahsan'); await press(J, 'See what moves'); await page.locator(`${J} button`, { hasText: 'Join them' }).waitFor(); w = await words(J); check('what moves is said, and that no button undoes it', /goes into/.test(w) && /not undone by a button/.test(w), w); await shot('join');
const joined = page.waitForResponse((r) => /person\/merge/.test(r.url()) && r.request().method() === 'POST'); await press(J, 'Join them'); const jr = await (await joined).json(); check('the two are one', jr.ok === true && jr.dry_run !== true, jr);
check('and only one is left', !!(await get('/api/person/merge?keep=401&drop=405')).refused);

console.log('\n5. many contract lines at once');
const put = (b) => fetch(`${base}/api/pay/contract`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', note: 'The contract', dry_run: false, ...b }) }).then((r) => r.json());
const two = co.filter((d) => d.joined && d.basic_wage != null && !d.left && !d.hotel && d.person_id !== one.person_id).slice(0, 3); for (const d of two) { const r = await put({ person_id: d.person_id, kind: 'basic_wage', amount: 2222, from_day: T }); if (r.error) console.log('   ', r.error); }
await go('contracts'); const W = '[data-panel="contracts-wait"]'; const before = (await get('/api/pay/contracts')).waiting.length; check('there are lines to tick', before >= 4, String(before));
await press(W, `Tick all ${before}`); check('the count is said', new RegExp(`${before} lines of \\d+ drivers ticked`).test(await words(W)), (await words(W)).slice(0, 300));
await page.locator(`${W} input[data-tick]`).first().click(); check('one may be left out', new RegExp(`${before - 1} lines`).test(await words(W)), (await words(W)).slice(0, 300)); await shot('contracts-many');
await press(W, 'Approve the ticked'); await by(`${W} .depform`, 'haseeb'); await press(`${W} .depform`, 'Approve them'); await until('#view', /Contracts/); await page.waitForTimeout(700);
check('all ticked lines are approved by one answer', (await get('/api/pay/contracts')).waiting.length === 1, String((await get('/api/pay/contracts')).waiting.length));
check('nothing threw', !P.errs.length, P.errs); await P.close();

console.log('\n6. as each role');
for (const [role, view, has, not] of [
  ['HRO', 'driver-sheet', /Fill the driver sheet/, /Approve the whole sheet/], ['HRO', 'driver-sheet/add', /Check it/, /Recorded by/i], ['HRO', 'driver-sheet/one/403', /Join with another record/, null],
  ['FIN', 'driver-sheet', /HR fills the sheet and loads it here/, /The filled file/i], ['OPS', 'driver-sheet/add', /Check it/, null], ['OPS', 'driver-sheet/one/403', /Set the mobile/, /Join with another record|This account is not theirs/], ['TEC', 'driver-sheet/one/408', /Mobile in use not shown to your role/, /Set the mobile|050 000/]]) {
  const R = await open({ role }); await R.go(view); const t = await R.words(); check(`${role} on ${view}`, has.test(t) && !(not && not.test(t)) && !R.errs.length, `${R.errs.join()} ${t.slice(0, 700)}`); await R.close();
}
/* A join sent by HR waits under Approvals. The page there sent the proposal
   without saying it was not a check, and the server read it as one. */
{ const R = await open({ role: 'OWN' }); let sent = null;
  await R.page.route('**/api/access/proposals*', (x) => x.fulfill({ json: { proposals: [{ id: 5, kind: 'POST /api/person/merge', view: 'merge', status: 'open', summary: 'Fold person 2 into person 1', payload: { keep: 1, drop: 2, why: 'One Emirates ID on both', dry_run: false }, prepared_name: 'Test Person Two', prepared_at: new Date().toISOString(), mine: false, canCommit: true }] } }));
  await R.page.route('**/api/person/merge*', (x) => { sent = x.request().postDataJSON(); return x.fulfill({ json: { ok: true, dry_run: false } }); });
  await R.go('approvals'); await R.page.locator('.ap-commit').first().click({ timeout: 9000 }).catch(() => null); await R.page.waitForTimeout(300); check('the Owner\u2019s "Commit this" is sent as a commit, not as a check', sent?.proposal === 5 && sent?.dry_run === false, sent || (await R.words()).slice(0, 300)); await R.close(); }

console.log('\n7. at a phone\u2019s width');
const N = await open({ width: 390 }); N.page.setDefaultTimeout(9000);
for (const view of ['driver-sheet', 'driver-sheet/add', 'driver-sheet/one', 'driver-sheet/one/403', 'contracts', 'same-person']) {
  await N.go(view); const m = await N.page.evaluate(() => { const v = document.querySelector('#view') || document.body; const vis = (e) => e.offsetParent && e.getBoundingClientRect().height; return { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, wide: [...v.querySelectorAll('*')].filter((e) => vis(e) && e.getBoundingClientRect().right > 391 && !e.closest('.tscroll')).slice(0, 3).map((e) => e.className || e.tagName),
    small: [...v.querySelectorAll('[data-panel^="d"] button, [data-panel^="d"] select, [data-panel^="d"] a.btn, .sp-records button, .ct-many button')].filter((e) => vis(e) && e.getBoundingClientRect().height < 43.5).map((e) => `${e.textContent.slice(0, 20)} ${Math.round(e.getBoundingClientRect().height)}`).slice(0, 4), tiny: [...v.querySelectorAll('*')].filter((e) => vis(e) && !e.children.length && e.textContent.trim() && parseFloat(getComputedStyle(e).fontSize) < 12).slice(0, 3).map((e) => e.textContent.slice(0, 20)) }; });
  check(`${view} fits`, m.over <= 0 && !m.wide.length && !m.small.length && !m.tiny.length, m);
}
check('nothing threw on the phone', !N.errs.length, N.errs); await N.close();

await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

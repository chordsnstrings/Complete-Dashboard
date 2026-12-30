/* UNAUTHORIZED TRIPS ANSWERED FROM THE LIST: the page in a real browser over the
   real routes and a real database (PGlite), with made-up trips.
   ─────────────────────────────────────────────────────────────────────────
   OPS (docs/FIX-STATUS.md), 2026-12-30. One trip took 17 presses and 7 changes
   of page on the version before (walked with this same fleet: open it, back for
   the driver, the driver for the number, ring, back, open it, two presses to say
   that the driver was asked, three for the answer, amount, two for the way,
   agree, back, open the next); 15 and 5 for somebody who rang before reading it.
   It now takes 4 presses and no change of page, and §2 counts them.
   REVERSIONS: see the end of the file. */
import { mountAll } from './mount.mjs';
import { launchChromium } from './browser.mjs';
import { kit, checker } from './unbooked_kit.mjs';
import { app } from '../mockapi.mjs';
import { unbookedCasesRun } from '../src/unbooked_cases.js';
import { ANSWERS, REFUSED } from '../api/public/unbooked_model.js';
import { ROLES, ROLE } from '../api/public/access_model.js';
import { lookupEntry } from '../api/access/manifest.js';
import { shapeBody } from '../api/access/shape.js';

const { check, done } = checker();
const k = await kit(); const { q, at, day } = k;
const D = []; for (let i = 1; i <= 9; i += 1) { D.push(await k.driver(`Test Driver ${i}`, `acc-${i}`)); await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone) VALUES ('uber', $1, 'ecosine', $2, $3)`, [`acc-${i}`, `Test Driver ${i}`, `+97150000000${i}`]); }
await k.collected('uber'); await k.cell(25.1, 55.2, 'Area One'); await k.cell(25.2, 55.3, 'Area Two'); await k.rule('start_day', day(20));
/* Nine strong trips, one driver and one car each, the oldest first; then one no
   seat sensor saw, and one on a car nobody is on record for. */
const car = (i) => `T4000${i}`;
for (let i = 1; i <= 9; i += 1) { const o = { account: `acc-${i}`, name: `Test Driver ${i}` };
  await k.booking(car(i), at(4, '08:00'), at(4, '08:30'), o); await k.booking(car(i), at(4, '12:00'), at(4, '12:30'), o); await k.journey(car(i), at(4, `09:${10 + i}`), at(4, `09:${45 + i}`), { gap: 55, nearest: 'uber' }); }
await k.booking('T50001', at(4, '08:00'), at(4, '08:30'), { account: 'acc-1', name: 'Test Driver 1' }); await k.booking('T50001', at(4, '12:00'), at(4, '12:30'), { account: 'acc-1', name: 'Test Driver 1' }); await k.journey('T50001', at(4, '10:00'), at(4, '10:30'), { gap: 90, nearest: 'uber', source: 'fms_trip' });
await k.journey('T50002', at(4, '10:00'), at(4, '10:30'), {});
for (let i = 0; i < 12; i += 1) await k.booking('T39999', at(20, '20:00'), at(20, '20:40'), { km: 18, price: 40 + i * 5 });
await unbookedCasesRun({ q, from: at(6, '00:00'), to: new Date().toISOString() });
const ID = Object.fromEntries((await q('SELECT id::int AS id, plate FROM unbooked_case')).map((r) => [r.plate, r.id]));
const s = await mountAll(k.pg); const real = `http://127.0.0.1:${s.port}`;
const row = async (p) => (await q('SELECT * FROM unbooked_case WHERE plate = $1', [p]))[0];
const what = async (p) => (await q('SELECT what FROM unbooked_case_event WHERE case_id = $1 ORDER BY id', [ID[p]])).map((e) => e.what).join();
const post = async (body) => { const r = await fetch(`${real}/api/unbooked/case/step`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };

const srv = app.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const open = async (hash, { role = null, width = 1280, height = 900, ui = 'desktop', theme = 'light', until = '.ub-row.on .ub-dec' } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: theme }); const page = await ctx.newPage(); const errs = []; const sent = []; const v = { page, ctx, errs, sent, fail: null };
  page.on('pageerror', (e) => errs.push(e.message)); const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null;
  /* The page's own files come from the practice server, every answer from the real routes. */
  await page.route('**/api/**', async (x) => { const u = new URL(x.request().url()); const get = x.request().method() === 'GET';
    if (r && u.pathname === '/api/auth/me') return x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Practice Person', email: 'practice@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'optional', fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: null } } });
    if (!get) { const b = x.request().postDataJSON(); if (u.pathname.startsWith('/api/unbooked')) sent.push(b); const f = v.fail?.(b, u.pathname); if (f === 'lost') return x.abort(); if (f) return x.fulfill({ status: f.status, json: f.json }); }
    const y = await fetch(`${real}${u.pathname}${u.search}`, get ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: x.request().postData() });
    return x.fulfill({ status: y.status, contentType: y.headers.get('content-type') || 'application/json', body: await y.text() }); });
  /* Every press a person makes, whatever it lands on. */
  await page.addInitScript(() => { window.presses = 0; addEventListener('pointerdown', () => { window.presses += 1; }, true); });
  await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'load' }); await page.waitForSelector(until, { timeout: 20000 }); await page.waitForTimeout(500);
  v.on = () => page.$eval('.ub-row.on', (e) => Number(e.dataset.case)).catch(() => null);
  v.words = async (sel) => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  v.press = async (sel) => { await page.locator(sel).first().click({ timeout: 6000 }); await page.waitForTimeout(150); };
  v.opens = (id) => page.waitForFunction((n) => document.querySelector('.ub-row.on')?.dataset.case === String(n) && document.querySelector('.ub-row.on .ub-dec'), id, { timeout: 8000 }).then(() => page.waitForTimeout(150)).then(() => true, () => false);
  v.has = async (sel) => (await page.locator(sel).count()) > 0; v.row = (p) => `.ub-row[data-case="${ID[p]}"]`;
  return v;
};
const ON = '.ub-row.on';

console.log('\n1. the row holds what the case page holds');
let v = await open('to-review');
check('every trip to review is a row, the strong ones first and the oldest of them open', await v.page.locator('.ub-row').count() === 11 && await v.on() === ID.T40001, await v.on());
const inRow = await v.page.$eval(ON, (e) => [...e.querySelectorAll('.ub-trip dl > div')].map((x) => [x.querySelector('dt').innerText, x.querySelector('dd').firstChild.textContent])); const head = await v.words(`${ON} .ub-trip`);
check('when, from where to where, how far and how long, which sensor, the nearest booking, how strong and what it usually pays',
  /09:11 to 09:46 Area One to Area Two/.test(head) && /Distance 18 km in 35 minutes/.test(head) && /Which sensor FMS live seat count/.test(head) && /Nearest booking 55 minutes away, on Uber/.test(head) && /Evidence Strong/.test(head) && /Usually pays est\. AED/.test(head), head);
check('why this driver is named, in minutes, is under the open one before the decision', /Why Test Driver 1 is named His booking before it ended \d+ minutes earlier/.test(await v.words(`${ON} .ub-pane`)), await v.words(`${ON} .ub-pane`));
check('the answers are the ones the server knows, and no others', (await v.page.$$eval(`${ON} [data-answer]`, (b) => b.map((x) => [x.dataset.answer, x.textContent]))).join('|') === ANSWERS.map((a) => [a.code, a.label]).join('|'));
check('Call is on every row that names a driver, and dials that driver', await v.page.locator('.ub-row .rc-call').count() === 10 && await v.page.locator(`${v.row('T40003')} .rc-call`).getAttribute('href') === 'tel:+971500000003');
check('no text about a trip can go from here, and no WhatsApp', !(await v.has('.ub-row .rc-msg')) && !/whatsapp|wa\.me|by text|send him the text/i.test(await v.page.locator('.ub-work').innerHTML()));
check('one failed test: which one is on the row, and somebody looks before the answers are there', /Possible No seat sensor saw a passenger/.test(await v.words(v.row('T50001'))) && !(await v.has(`${v.row('T50001')} [data-answer]`)) && await v.has(`${v.row('T50001')} [data-act="look"]`), await v.words(v.row('T50001')));
check('nobody on record: nobody can have answered, so a name comes first', !(await v.has(`${v.row('T50002')} [data-answer]`)) && /Nobody on record/.test(await v.words(v.row('T50002'))) && /Name the driver/.test(await v.words(v.row('T50002'))));
await v.page.selectOption('.ub-order select', 'car'); check('the list can be put in another order', (await v.page.$$eval('.ub-row', (r) => r.map((x) => Number(x.dataset.case)))).join() === Object.keys(ID).sort().map((p) => ID[p]).join()); await v.page.selectOption('.ub-order select', 'strong');
{ const w = await open(`to-review/${ID.T40001}`, { until: '[data-panel="ub-saw"] dl' }); const page = await w.page.$eval('[data-panel="ub-saw"]', (e) => Object.fromEntries([...e.querySelectorAll('dl > div')].map((x) => [x.querySelector('dt').innerText, x.querySelector('dd').firstChild.textContent])));
  check('the row and the page of the trip say the same thing in the same words', inRow.length === 5 && inRow.every(([a, b]) => (page[a] ?? page['What such a trip usually pays']) === b), [inRow, page]); await w.ctx.close(); }

console.log('\n2. a paid trip: call, the answer, the decision, the next one');
await v.press(`${ON} [data-answer="paid"]`); check('no name pressed: nothing is sent, and the row asks for it', !v.sent.length && /Press your name, and it is written down/.test(await v.words(ON)), v.sent);
await v.press(`${ON} [data-by="ahsan"]`); await v.page.waitForSelector(`${ON} [data-form="agree"]`, { timeout: 8000 }).catch(() => {});
check('the name sends what was pressed: asked, then answered, two steps one after the other', v.sent.map((b) => `${b.step} ${b.how || b.answer} ${b.by}`).join() === 'ask person ahsan,answer paid ahsan' && await what('T40001') === 'opened,asked,answered', v.sent);
check('the answer opens the amount, empty, with the cursor in it', await v.page.evaluate(() => document.activeElement.matches('.ub-row.on [data-form="agree"] input') && document.activeElement.value === '') && await v.page.getAttribute(`${ON} [data-answer="paid"]`, 'aria-pressed') === 'true');
await v.press(`${ON} [data-form="agree"] .btn.primary`); check('no amount and no way: nothing is agreed', v.sent.length === 2 && /Write the amount in AED\. Choose how he will pay it/.test(await v.words(ON)));
await v.page.keyboard.type('x'); await v.page.fill(`${ON} [data-form="agree"] input`, '62.50'); await v.press(`${ON} [data-code="cash"]`); await v.press(`${ON} [data-form="agree"] .btn.primary`);
check('decided: the next trip opens by itself', await v.opens(ID.T40002), await v.on());
const spot = await v.page.evaluate(() => { const e = document.querySelector('.ub-row.on'); const b = e.getBoundingClientRect(); return { focus: document.activeElement === e, top: Math.round(b.top), h: innerHeight }; });
check('and it is in view with the focus on it', spot.focus && spot.top >= 40 && spot.top < spot.h / 2, spot);
let r = await row('T40001'); check('what was agreed is what was typed, by the name that was pressed', Number(r.agreed_aed) === 62.5 && r.agreed_way === 'cash' && r.decided_by === 'ahsan' && r.status === 'confirmed', r);
let t = await v.words(v.row('T40001')); check('the row is closed and says what was decided', /AED 62\.50 agreed, cash handed in/.test(t) && /It counts when the money arrives, not before/.test(t) && !(await v.has(`${v.row('T40001')} [data-answer]`)), t);
check('who decided it is not offered to take it back, and is told who can', /Somebody else can open it again/.test(t) && !(await v.has(`${v.row('T40001')} [data-act="reopen"]`)) && (await post({ case_id: ID.T40001, step: 'reopen', note: 'my mistake', by: 'ahsan' })).status === 409, t);
check('the first line and the tiles count again', /10 trips are waiting/.test(await v.words('.vdct-claim')) && /To review 10/.test(await v.words('.show-b, .tabs')), [await v.words('.vdct-claim'), await v.words('.show-b, .tabs')]);
/* THE COUNT, with the name already pressed once this morning. */
const url = v.page.url(); const p0 = await v.page.evaluate(() => { document.querySelectorAll('a[href^="tel:"]').forEach((a) => a.addEventListener('click', (e) => e.preventDefault())); return window.presses; });
await v.press(`${ON} .rc-call`); await v.press(`${ON} [data-answer="paid"]`); await v.page.waitForSelector(`${ON} [data-form="agree"]`); await v.page.keyboard.type('70'); await v.press(`${ON} [data-code="bank"]`); await v.press(`${ON} [data-form="agree"] .btn.primary`); await v.opens(ID.T40003);
const n = (await v.page.evaluate(() => window.presses)) - p0; check('from the call to the next trip: 4 presses and no other page (17 and 7 before)', n === 4 && v.page.url() === url && await v.on() === ID.T40003 && Number((await row('T40002')).agreed_aed) === 70, [n, v.page.url()]);

console.log('\n3. not a paid trip');
await v.press(`${ON} [data-answer="not_paid"]`); await v.page.waitForSelector(`${ON} .ub-dec [data-field="why"]`);
check('the reasons are buttons, the closed list and nothing else', (await v.page.$$eval(`${ON} .ub-dec [data-field="why"] [data-code]`, (b) => b.map((x) => x.dataset.code))).join() === REFUSED.map((x) => x.code).join() && !(await v.has(`${ON} [data-form="agree"]`)) && await v.has(`${ON} [data-act="agree"]`));
const close = `${ON} .ub-dec .depactions .btn.primary`; let was = v.sent.length; await v.press(close); check('no reason: it is not closed', v.sent.length === was && /Choose what it was/.test(await v.words(ON)));
await v.press(`${ON} .ub-dec [data-code="other"]`); await v.press(close); check('"Other" needs its words', v.sent.length === was && /Say what it was/.test(await v.words(ON)) && (await row('T40003')).status === 'answered');
await v.press(`${ON} .ub-dec [data-code="company"]`); await v.press(close); await v.opens(ID.T40004);
r = await row('T40003'); check('closed with its reason, and the next one opens', r.status === 'refused' && r.refused_why === 'company' && await v.on() === ID.T40004 && /The car was moved for the company/.test(await v.words(v.row('T40003'))), r);

console.log('\n4. "not me", and the wrong button');
await v.press(`${ON} [data-answer="not_me"]`); await v.page.waitForSelector(`${ON} .ub-dec [data-field="person"]`);
check('"not me" stops the money: a name or a reason, and no amount', (await row('T40004')).blocked === true && !(await v.has(`${ON} [data-form="agree"]`)) && !(await v.has(`${ON} [data-act="agree"]`)) && /Nothing more happens until a person names who was driving/.test(await v.words(ON)), await v.words(ON));
await v.page.waitForSelector('#ub-people option', { state: 'attached' }); was = v.sent.length; await v.page.fill(`${ON} [data-field="person"] input`, 'Test Driver 9'); await v.press(close); check('a name needs how it is known', v.sent.length === was && /Write why, in a few words/.test(await v.words(ON)));
await v.page.fill(`${ON} [data-field="note"] textarea`, 'It is in the handover book'); await v.press(close); await v.page.waitForSelector(`${ON} [data-answer]`, { timeout: 8000 });
r = await row('T40004'); check('named: the same row now rings the new driver, who has not been asked', r.person_name === 'Test Driver 9' && r.status === 'reviewed' && await v.on() === ID.T40004 && await v.page.getAttribute(`${ON} .rc-call`, 'href') === 'tel:+971500000009' && /A person named this driver/.test(await v.words(ON)) && await v.has(`${ON} [data-act="asked"]`), [r.person_name, r.status]);
await v.press(`${ON} [data-answer="not_paid"]`); await v.page.waitForSelector(`${ON} .ub-dec [data-field="why"]`); await v.press(`${ON} [data-answer="paid"]`); await v.page.waitForSelector(`${ON} [data-form="agree"]`);
r = await row('T40004'); check('the wrong answer is put right by pressing the right one, before the decision', r.answer === 'paid' && r.status === 'answered' && (await what('T40004')).endsWith('named,asked,answered,answered'), await what('T40004'));
await v.page.fill(`${ON} [data-form="agree"] input`, '640'); check('above AED 500 the second person is said before it is agreed', /Above AED 500\.00, somebody else must record the money/.test(await v.words(ON)));
await v.press(`${ON} [data-code="cash"]`); await v.press(`${ON} [data-form="agree"] .btn.primary`); await v.opens(ID.T40005); t = await v.words(v.row('T40004')); check('and after it', /AED 640\.00 agreed/.test(t) && /somebody else must record the money/.test(t), t);

console.log('\n5. asked, and no answer yet');
await v.press(`${ON} [data-act="asked"]`); await v.opens(ID.T40006); r = await row('T40005');
check('written down as asked by a person, and the next one opens', r.status === 'asked' && r.asked_how === 'person' && await v.on() === ID.T40006 && /Waiting for the driver/.test(await v.words(v.row('T40005'))), await v.words(v.row('T40005')));

console.log('\n6. the second step fails');
v.fail = (b) => (b.step === 'answer' ? { status: 409, json: { ok: false, error: 'conflict', detail: 'A made-up refusal.' } } : null); was = v.sent.length;
await v.press(`${ON} [data-answer="paid"]`); await v.page.waitForSelector(`${ON} .note.err`); t = await v.words(ON);
check('it says what was saved and what was not, and stays on the trip', /Saved: that the driver was asked\. Not saved: the answer\. A made-up refusal/.test(t) && (await row('T40006')).status === 'asked' && await v.on() === ID.T40006 && !(await v.has(`${ON} [data-form="agree"]`)), t);
v.fail = (b) => (b.step === 'answer' ? 'lost' : null); await v.press(`${ON} [data-answer="paid"]`); await v.page.waitForFunction(() => /connection dropped/.test(document.querySelector('.ub-row.on')?.innerText || ''), null, { timeout: 8000 }).catch(() => {}); t = await v.words(ON);
check('no answer from the server is not called "not saved"', /The connection dropped before the answer came/.test(t) && !/Not saved/.test(t), t);
v.fail = null; await v.press(`${ON} [data-answer="paid"]`); await v.page.waitForSelector(`${ON} [data-form="agree"]`); check('pressed again, only the answer is sent: the driver is asked once', v.sent.slice(was).map((b) => b.step).join() === 'ask,answer,answer,answer' && await what('T40006') === 'opened,asked,answered', await what('T40006'));

console.log('\n7. somebody, or a booking, was there first');
await k.booking('T40006', at(4, '09:10'), at(4, '09:55'), { account: 'acc-6', name: 'Test Driver 6', price: 55 });
await v.press(`${ON} [data-act="open"]`); await v.press(`${v.row('T40006')} [data-act="open"]`); await v.page.waitForSelector(`${ON} .g-warn`, { timeout: 8000 }).catch(() => {});
check('a booking that covers the trip by now is said before the decision', /A booking on Uber now covers this trip/.test(await v.words(`${ON} .ub-pane`)), await v.words(`${ON} .ub-pane`));
await v.page.fill(`${ON} [data-form="agree"] input`, '55'); await v.press(`${ON} [data-code="cash"]`); await v.press(`${ON} [data-form="agree"] .btn.primary`); await v.page.waitForSelector(`${ON} .note.err`); check('and the server refuses to count it twice, in its own words, on the row', /its fare is already in our figures/.test(await v.words(`${ON} .ub-dec`)) && (await row('T40006')).status === 'answered');
await post({ case_id: ID.T40007, step: 'refuse', why: 'garage', by: 'haseeb' });
await v.press(`${ON} [data-act="refuse"]`); await v.press(`${ON} .g-under [data-code="late_booking"]`); await v.press(`${ON} .g-under .btn.primary`); check('a trip a colleague closed in the meantime is passed over', await v.opens(ID.T40008), await v.on());
t = await v.words(v.row('T40007')); check('it says so, with what it was', /closed before you came to it/.test(t) && /Garage or charging/.test(t), t);
check('and somebody else may open it again: a reason is asked for', await v.has(`${v.row('T40007')} [data-act="reopen"]`)); await v.press(`${v.row('T40007')} [data-act="reopen"]`); await v.press(`${v.row('T40007')} .g-under .btn.primary`); check('no reason, no opening', (await row('T40007')).status === 'refused' && /Write why/.test(await v.words(v.row('T40007'))));
await v.page.fill(`${v.row('T40007')} textarea`, 'The garage did not have it that day'); await v.press(`${v.row('T40007')} .g-under .btn.primary`); check('opened again, it is the one open row to work on', await v.opens(ID.T40007) && await v.page.locator(ON).count() === 1 && (await row('T40007')).status === 'reviewed', await v.on());

console.log('\n8. looked at first, and nobody on record');
await v.press(`${v.row('T50001')} [data-act="look"]`); await v.page.waitForSelector(`${v.row('T50001')} [data-answer]`, { timeout: 8000 }); check('looked at with a press of its own; then the answers are there', await what('T50001') === 'opened,reviewed' && await v.on() === ID.T50001, await what('T50001'));
await v.press(`${v.row('T50002')} [data-act="open"]`); await v.opens(ID.T50002); check('nobody on record: name the driver or close it, no amount and no answer', await v.has(`${ON} [data-field="person"]`) && await v.has(`${ON} [data-act="refuse"]`) && !(await v.has(`${ON} [data-answer]`)) && !(await v.has(`${ON} [data-form="agree"]`)));
check('a trip can always be opened in full', await v.page.getAttribute(`${ON} .ub-links a`, 'href') === `#to-review/${ID.T50002}`);
/* focus.js cuts a long line of a list to one line, once enough of them are on the
   page to pay for it; a decision is not a caption. */
await v.page.waitForTimeout(500); const cut = await v.page.$$eval('.ub-row', (l) => l.flatMap((e) => [e, ...e.querySelectorAll('*')]).filter((x) => x.dataset.fx && x.dataset.fx !== 'keep').map((x) => `${x.className} ${x.dataset.fx}`));
check('nothing on a row, open or closed, is folded away or cut', await v.page.locator('.ub-shut').count() >= 5 && !cut.length, cut);
check('nothing threw', !v.errs.length, v.errs); await v.ctx.close();

console.log('\n9. the other two lists, and the last one');
v = await open('to-review/waiting'); check('waiting for the driver: the answers are on the row', await v.on() === ID.T40005 && await v.page.locator(`${ON} [data-answer]`).count() === 3 && !(await v.has(`${ON} [data-act="asked"]`)));
await v.press(`${ON} [data-by="hossam"]`); await v.press(`${ON} [data-answer="not_paid"]`); await v.page.waitForSelector(`${ON} [data-field="why"]`); await v.press(`${ON} [data-code="family"]`); await v.press(close); await v.page.waitForSelector('.ub-end .note'); check('the last one says so, and where trips still wait', /That was the last trip in this list/.test(await v.words('.ub-end')) && /To review 5/.test(await v.words('.ub-end')), await v.words('.ub-end')); await v.ctx.close();
await q(`UPDATE unbooked_case SET choose_one = true, booking_platform = 'uber', booking_id = 'bk-1' WHERE plate = 'T40001'`);
v = await open('to-review/decide'); check('an agreed trip a booking was found for: which one is right, with how it is known', await v.on() === ID.T40001 && await v.has(`${ON} [data-act="keep-booking"]`) && await v.has(`${ON} [data-act="keep-trip"]`), await v.words(ON)); await v.press(`${ON} [data-act="keep-trip"]`); await v.press(`${ON} .g-under [data-by="hossam"]`); await v.press(`${ON} .g-under .btn.primary`); check('not without a reason', /Write why/.test(await v.words(ON)));
await v.page.fill(`${ON} .g-under textarea`, 'The booking was an hour later'); await v.press(`${ON} .g-under .btn.primary`); await v.page.waitForSelector('.ub-end .note'); check('chosen, and closed on the list', (await row('T40001')).choose_one === false && /AED 62\.50 agreed/.test(await v.words(v.row('T40001'))), await v.words(v.row('T40001'))); await v.ctx.close();

console.log('\n10. who may');
const may = ROLES.filter((x) => x.levels.COND && x.levels.COND !== 'A' && !x.device).map((x) => x.code);
for (const code of ['OPS', 'SAF']) { v = await open('to-review', { role: code }); check(`${code}: works down the list, under their own name`, await v.has(`${ON} [data-answer], ${ON} [data-act="look"]`) && !(await v.has('.ub-row [data-by]')) && await v.has('.ub-row .rc-call')); await v.ctx.close(); }
for (const code of may.filter((c) => !ROLE[c].caps.includes('finding.own'))) { v = await open('to-review', { role: code, until: '[data-panel="ub-list"] table' }); check(`${code}: the list as it was, and nothing to press`, !(await v.has('.ub-row')) && !(await v.has('[data-answer]')) && await v.page.locator('[data-panel="ub-list"] tbody tr').count() === 5); await v.ctx.close(); }
const list = await (await fetch(`${real}/api/unbooked/cases`)).json(); const E = lookupEntry('GET', '/api/unbooked/cases');
check('the row carries the nearest booking and the failed test', list.rows.some((x) => x.nearest?.platform === 'uber' && x.nearest.minutes === 55) && list.rows.some((x) => x.failed.includes('no_seat')), list.rows[0]);
const bare = shapeBody(structuredClone(list), E, { COND: 'F', VEH: 'F' }).body; check('without bookings, conduct or names the row says none of them', bare.rows.every((x) => !x.nearest && !x.driver && !x.driver_id) && !JSON.stringify(bare).includes('Test Driver'), bare.rows[0]);
check('the decision asks for the same right as before', lookupEntry('POST', '/api/unbooked/case/step').cap === 'finding.own' && !lookupEntry('POST', '/api/unbooked/case/step').capAny);

console.log('\n11. narrow, dark, phone');
for (const [w, ui, theme] of [[360, 'desktop', 'light'], [360, 'phone', 'dark'], [390, 'phone', 'light'], [820, 'desktop', 'dark'], [1440, 'desktop', 'dark']]) {
  v = await open('to-review', { width: w, ui, theme, height: 800 }); const bad = [];
  const look = async (when) => { const x = await v.page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, wide: [...document.querySelectorAll('.ub-row *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length,
    small: [...document.querySelectorAll('.ub-row :is(button, a.rc-call, input, .ub-links a)')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 43.5).map((e) => e.textContent.trim().slice(0, 20)) })); if (x.over > 1 || x.wide || (w < 500 && x.small.length)) bad.push([when, x]); };
  await look('open'); await v.press(`${ON} .rc-call`); await v.page.waitForTimeout(200); await look('call'); await v.page.evaluate(() => document.querySelector('.ub-row.on [data-act="refuse"]')?.click()); await v.page.waitForTimeout(200); await look('close');
  const ink = await v.page.evaluate(() => { const c = (x) => x.match(/[\d.]+/g).slice(0, 3).map((n) => { const u = n / 255; return u <= 0.03928 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; }).reduce((a, u, i) => a + u * [0.2126, 0.7152, 0.0722][i], 0);
    const under = (e) => { for (let p = e; p; p = p.parentElement) { const g = getComputedStyle(p).backgroundColor; if (!/, 0\)|transparent/.test(g)) return g; } return 'rgb(255, 255, 255)'; };
    return [...document.querySelectorAll('.ub-row.on :is(dt, dd, .dim, .btn, .cap)')].filter((e) => e.offsetParent && e.innerText?.trim()).map((e) => { const a = c(getComputedStyle(e).color); const b = c(under(e)); return [(Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), e.innerText.slice(0, 20)]; }).filter(([x]) => x < 4.5); });
  check(`${w} px, ${ui}, ${theme}: nothing runs off the side, a finger can press it, and it can be read`, !bad.length && !ink.length && !v.errs.length, [bad, ink.slice(0, 4), v.errs]); await v.ctx.close();
}

/* The phone has a bar over the page and one under it: the next trip must open between them. */
v = await open('to-review', { width: 360, height: 740, ui: 'phone' }); await v.press(`${ON} .ub-by [data-by="ahsan"]`); const from = await v.on();
await v.press(`${ON} [data-answer="paid"]`); await v.page.waitForSelector(`${ON} [data-form="agree"]`); await v.page.waitForTimeout(300);
const box = await v.page.evaluate(() => { const e = document.activeElement; const b = e.getBoundingClientRect(); return { tag: e.tagName, y: Math.round(b.top), h: innerHeight, seen: document.elementFromPoint(b.left + 20, b.bottom - 4) === e }; });
check('on the phone the amount box with the cursor in it is not under the bar at the foot', box.tag === 'INPUT' && box.seen, box);
await v.press(`${ON} [data-act="refuse"]`); await v.press(`${ON} .g-under [data-code="garage"]`); await v.press(`${ON} .g-under .btn.primary`);
await v.page.waitForFunction((n) => { const e = document.querySelector('.ub-row.on'); return e && e.dataset.case !== String(n) && e.querySelector('.ub-dec'); }, from, { timeout: 8000 }).catch(() => {}); await v.page.waitForTimeout(300);
const seat = await v.page.evaluate(() => { const e = document.querySelector('.ub-row.on'); const b = e.querySelector('.ub-when').getBoundingClientRect(); const top = document.elementFromPoint(b.left + 4, b.top + b.height / 2); return { focus: document.activeElement === e, y: Math.round(b.top), seen: Boolean(top && e.contains(top)) }; });
check('on the phone the next trip opens in view too, with nothing lying over it', await v.on() !== from && seat.focus && seat.seen && seat.y < 370, seat); await v.ctx.close();

check('through all of this no text was asked for, and none is waiting to go', (await q('SELECT count(*)::int AS n FROM sms_outbox'))[0].n === 0 && (await q(`SELECT count(*)::int AS n FROM unbooked_case WHERE asked_how = 'text'`))[0].n === 0);
await browser.close(); srv.close(); s.server.close(); s.server.closeAllConnections?.();
done();

/* REVERSIONS TRIED, 2026-12-30, each on a copy, one at a time; all of them turn
   this file red (the check that fails first is named):
     1  the nearest booking left off the row                     §1 the evidence
     2  Call left off the row                                    §1 Call
     3  Message drawn beside Call                                §1 no text
     4  a possible case answered without a look                  §1 one failed test
     5  the answer sent without "asked"                          §2 two steps
     6  the press lost when no name was pressed                  §2 the name sends it
     7  the next trip does not open                              §2 the next opens
     8  the next trip opens without focus or scroll              §2 in view, §11 phone
     9  opening again offered to who decided                     §2 not offered
    10  the first line and the tiles not painted again           §2 count again
    11  "Other" closed without its words                         §3
    12  a failure does not say what was saved                    §6
    13  a lost answer called "not saved"                         §6
    14  a trip closed by a colleague not noticed                 §7 passed over
    15  the pressed row left open beside the next                §7 one open row
    16  a line of a row may be cut by focus.js                   §8 (the first form of
        this check looked after one closed row and passed without the fix)
    17  everybody gets the working list                          §10 the page never
        draws the table, so the run stops there
    18  the case row without nearest and failed (server)         §1 the evidence
    19  nearest left out of the access list                      §10 without bookings
    20  the narrow rules of the row removed                      §11 stops at 360 px:
        the names lie over Call and it cannot be pressed
    21  the amount box focused but not scrolled to               §11 the amount box */

/* THE SHIFT PLAN, SEND A TEXT, COMPLAINTS: the pages by a person's hands, on the
   practice server, whose answers for these three are the real routes over a
   made-up fleet (mock_shift.mjs).
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. Planned for tomorrow and read for yesterday
   by day, so the suite says the same at any hour of the clock.
   REVERSIONS (each run 2026-12-28, failed as named, then put back; 42 passed
   with everything in place):
     shift_routes.js, the questions asked only at the save → the check shows no
       question and the suite stops in section 2 (this is how it was found);
     shiftplan.js, the handover opened without the names → 1 failed;
     app.css, the last print rules out → 1 failed;
     complaints.js, the withheld phone not said → 1 failed; the write buttons
       for everybody → 1 failed;
     sendtext.js, my own text offers me the yes → 1 failed. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium, pressed } from './browser.mjs';
import { shapeBody } from '../api/access/shape.js';
import { lookupEntry } from '../api/access/manifest.js';
import { ROLES } from '../api/public/access_model.js';
import { today, addDays } from '../api/public/garage_ui.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 900)}`); } };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const start = await (await fetch(`${base}/api/shift/day`)).json(); // builds the made-up fleet once, before the first page asks
const browser = await launchChromium();
const open = async ({ role = null, width = 1440, unsigned = false, ui = 'desktop' } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: true }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null;
  if (r) await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Practice Person', email: 'practice@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'optional', theme: null,
    fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: null } } }));
  await page.route(/\/api\/(shift|texts|desk)/, async (x) => { const q = x.request(); const u = new URL(q.url()); if (unsigned) return x.continue({ headers: { ...q.headers(), 'x-practice-unsigned': '1' } }); if (!r || q.method() !== 'GET') return x.continue(); const resp = await x.fetch(); return x.fulfill({ response: resp, json: shapeBody(await resp.json(), lookupEntry('GET', u.pathname), lv).body }); });
  const V = ui === 'phone' ? '.m-deck.push' : '#view'; const words = async (sel = V) => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  return { page, errs, words, V, go: async (hash) => { await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(500); }, close: () => ctx.close() };
};
const panelOf = (k) => `[data-panel="${k}"]`; const box = (k) => `[data-field="${k}"] :is(input:not(.tl-i),select,textarea)`;
const press = async (page, name, within = '#view', w = 700) => { await pressed(page.locator(within).first().getByRole('button', { name, exact: true }).locator('visible=true').first()); await page.waitForTimeout(w); };
const T = addDays(today(), 1); const Y = addDays(today(), -1);

console.log('\n1. Operations fills tomorrow');
const O = await open({ role: 'OPS' }); const { page, words, go } = O; await go(`shift-plan/${T}`);
check('the first line says nobody is planned and how many cars can go out', /Tomorrow, .*: nobody is planned yet\. 12 cars can go out\./.test(await words()), await words());
check('the shift times say that nobody confirmed them', /Shift times: Day 06:00 to 18:00, Night 18:00 to 06:00\..*nobody has confirmed them/.test(await words()));
await press(page, 'See who goes where', panelOf('shift-fill'), 1200); let t = await words(panelOf('shift-fill'));
check('the proposal is shown before anything is saved, with who is left out and why', /11 drivers on .* from who had each car last\. 1 row left out/.test(t) && /licence that ran out/.test(t) && /nobody is planned yet/.test(await words('.vdct')), t);
await press(page, 'Put 11 drivers on the plan', panelOf('shift-fill'), 1300); t = await words();
check('saved, the first line counts them', /11 drivers on 8 cars\. 4 cars have nobody/.test(t) && /11 drivers put on/.test(t), t.slice(0, 500));

console.log('\n2. one row');
const rowOf = (plate) => page.locator(`${panelOf('shift-cars')} tbody tr`).filter({ hasText: plate }).first(); const under = `${panelOf('shift-cars')} .g-formrow`;
const put = async (plate, driver) => { await rowOf(plate).getByRole('button', { name: 'Put a driver' }).first().click(); await page.locator(`${under} ${box('driver')}`).selectOption({ label: await page.locator(`${under} ${box('driver')} option`).filter({ hasText: driver }).first().innerText() }); await press(page, 'Check it', under, 900); };
await put('X10021', 'Driver 9'); check('a driver who has a car already is refused, with the car named', /Driver 9 is on L36397 for the same shift\. Take that one back first\./.test(await words(under)), await words(under));
await rowOf('X10022').getByRole('button', { name: 'Put a driver' }).first().click(); await put('X10021', 'Driver 15'); t = await words(under);
check('a licence that ran out is asked about', /Driver 15 has a licence that ran out/.test(t) && /Yes, that is right/.test(t), t);
await press(page, 'Yes, that is right', under, 900); await press(page, 'Save', under, 1200); t = await rowOf('X10021').innerText();
check('answered yes, it is on the plan with the question kept beside it', /Driver 15/.test(t) && /Asked and agreed: Driver 15 has a licence that ran out/.test(t), t);
await rowOf('X10021').getByRole('button', { name: 'Change' }).click(); await page.locator(`${under} [data-code="off"]`).click(); await page.locator(`${under} ${box('why')}`).fill('Made up'); await press(page, 'Take it off', under, 1200);
check('taken off with a reason, the car has nobody again', !/Driver 15/.test(await rowOf('X10021').innerText()) && /Taken off X10021/.test(await words('.sp-says')));
await page.locator('details', { hasText: 'Every change to this day' }).locator('summary').click(); await page.waitForTimeout(700); t = await words('details:has-text("Every change to this day")');
check('the history keeps both, with who and why', /Driver 15/.test(t) && /practice@example\.test: Made up/.test(t), t.slice(0, 700));
const [file] = await Promise.all([page.waitForEvent('download'), press(page, 'Excel of this day')]); check('the day is an Excel file', file.suggestedFilename() === `shift-plan-${T}.xlsx`, file.suggestedFilename());
await page.emulateMedia({ media: 'print' }); const paper = await page.evaluate(() => { const see = (s) => [...document.querySelectorAll(s)].some((e) => e.offsetHeight > 0); return { plan: see('[data-panel="shift-cars"]'), form: see('[data-panel="shift-fill"]'), bar: see('.topbar') || see('.sp-bar'), buttons: see('[data-panel="shift-cars"] button'), nobody: see('.sp-only') }; }); await page.emulateMedia({ media: 'screen' });
check('on paper there is the plan and nothing to press', paper.plan && !paper.form && !paper.bar && !paper.buttons && paper.nobody, paper);

console.log('\n3. a free car and a driver with no car, put together');
await go('shift-plan'); const two = panelOf('shift-together'); await page.locator(`${two} .sp-two tr`, { hasText: 'X10023' }).getByRole('button', { name: 'Choose' }).click(); await page.locator(`${two} .sp-two tr`, { hasText: 'Driver 17' }).getByRole('button', { name: 'Choose' }).click();
check('both are named above the form', /Driver 17 on X10023/.test(await words(two))); await page.locator(`${two} [data-field="shift"] [data-code="day"]`).click(); await press(page, 'Check it', two, 900); await press(page, 'Save and open the handover', two, 1800);
check('one press later the handover is open with the car and the driver in it', /#handover\/new\?/.test(page.url()) && new URLSearchParams(page.url().split('?').pop()).get('plate') === 'X10023' && new URLSearchParams(page.url().split('?').pop()).get('to') === String(start.no_car.find((p) => p.name === 'Driver 17').person_id), page.url());

console.log('\n4. yesterday, a week, the settings');
await go(`shift-plan/${Y}`); t = await words();
check('a finished day shows who came and who took another car', /came to the car they were planned on/.test(t) && /Came 4 bookings on it, the first at 07:15\./.test(t) && /Another car 4 bookings on L94178, not on this car\./.test(t), t.slice(0, 900));
check('a driver nobody planned is named, and nothing can be changed any more', /Not planned Driver 11, 4 bookings/.test(t) && !(await page.locator(`${panelOf('shift-cars')} button`, { hasText: /Put a driver|Change/ }).count()));
await go('shift-plan/week'); t = await words(); check('the week lists seven days and the cars with a driver', (await page.locator(`${panelOf('shift-week-days')} tbody tr`).count()) === 7 && /Driver 9/.test(await words(panelOf('shift-week-cars'))), t.slice(0, 400));
await go('shift-plan/settings'); await page.locator(`${panelOf('usual-cars')} ${box('usual_day')}`).fill(T); await press(page, 'Check it', panelOf('usual-cars'), 900); t = await words(panelOf('usual-cars')); await press(page, 'Save', panelOf('usual-cars'), 1200);
check('the usual cars are taken from a planned day, and it says who had another', /drivers now have a usual car/.test(t) && /11 drivers have a usual car/.test(await words('.vdct')), [t.slice(-300), await words('.vdct')]);
check('nothing was thrown', O.errs.length === 0, O.errs);

/* Since 2026-12-30 the Dispatcher plans too; Safety is who only reads it. */
console.log('\n5. Safety reads the plan');
const D = await open({ role: 'SAF' }); await D.go(`shift-plan/${T}`); t = await D.words();
check('the whole plan and nothing to press on it', /11 drivers on 8 cars/.test(t) && /Your role reads the plan/.test(t) && !(await D.page.locator('#view button', { hasText: /Put a driver|Change|Choose|See who goes where/ }).count()), t.slice(0, 300));

console.log('\n6. a text');
await go('send-text'); const W = panelOf('text-write'); await page.locator(`${W} ${box('words')}`).fill('سلام'); check('the length says why a part is shorter', /4 letters, one text\. Room for 66 more\. .* 70 letters/.test(await words(W)), await words(W));
await page.locator(`${W} ${box('words')}`).fill('The gate is closed today.'); await page.locator(`${W} [data-code="one"]`).click(); await page.waitForTimeout(500);
await page.locator(`${W} [data-code="planned"]`).click(); await press(page, 'Check who gets it', W, 1200); t = await words(W);
check('everybody planned tomorrow: who gets it, who has no number and why, and no price made up', /10 drivers of 11 get it, in 1 part: 10 texts on the bill/.test(t) && /No text for 1 driver/.test(t) && /The price is not known before sending/.test(t), t);
await press(page, 'Send it to 10 drivers', W, 1300); t = await words(); check('sent, it is first in the list with who wrote it', /The text to 10 drivers is on its way/.test(t) && /practice@example\.test/.test(await words(`${panelOf('text-list')} tbody tr`)) && /10 on the way, .*1 not sent|10 on the way.*1 not sent/.test(await words(`${panelOf('text-list')} tbody tr`)), await words(`${panelOf('text-list')} tbody tr`));
await press(page, 'Yes, send it', panelOf('text-waiting'), 1300); check('the text of another person to more than 20 goes with a second yes', /Approved: the text goes to/.test(await words()) && !(await page.locator(panelOf('text-waiting')).count()), (await words()).slice(0, 500));
await page.locator(`${panelOf('text-write')} [data-code="fleet"]`).click(); await page.locator(`${panelOf('text-write')} [data-field="fleet"] [data-code="all"]`).click(); await page.locator(`${panelOf('text-write')} ${box('words')}`).fill('A made up text for all.'); await press(page, 'Check who gets it', W, 1200); await press(page, 'Send it to a second person', W, 1300);
check('my own text to more than 20 waits, and I cannot say yes to it', /waits for a second person/.test(await words()) && /You wrote it, so another person has to say yes/.test(await words(panelOf('text-waiting'))) && !(await page.locator(`${panelOf('text-waiting')} button`, { hasText: 'Yes, send it' }).count()));
const U = await open({ unsigned: true }); await U.go('send-text'); await U.page.locator(`${W} [data-code="planned"]`).click(); await U.page.locator(`${W} ${box('words')}`).fill('Made up by a visitor.'); await U.page.locator(`${W} .depchip[data-by]`).first().click(); await press(U.page, 'Check who gets it', W, 1200); t = await U.words(W); await press(U.page, 'Send it to 10 drivers', W, 900);
check('a visitor who is not signed in may check, is told, and is refused at the save', /Sign in to send it/.test(t) && /Sign in to send a text/.test(await U.words(W)), t);
await go('messages/person'); check('the SMS log has them on a tab of their own', /The gate is closed today\.|Written by a person/.test(await words()), (await words()).slice(0, 300));

console.log('\n7. a complaint');
await D.go('complaints'); t = await D.words(); check('the late one stands first', /3 cases are open, and 1 is late/.test(t) && /1 day late/.test(await D.words(`${panelOf('complaint-list')} tbody tr`)), t.slice(0, 500));
await D.go('complaints/1'); t = await D.words(); check('the Dispatcher is told that a passenger’s phone is on record and who can read it', /on record, not shown to your role/.test(t) && !/0500000099/.test(t), t.slice(0, 700));
await D.go('complaints/new'); const N = panelOf('complaint-new'); await D.page.locator(`${N} [data-code="driving"]`).click(); await D.page.locator(`${N} [data-field="reported_by"] [data-code="hotel"]`).click(); await D.page.locator(`${N} [data-field="channel"] [data-code="email"]`).click(); await D.page.locator(`${N} ${box('words')}`).fill('Drove too close to the car in front.');
await D.page.locator(`${N} ${box('plate')}`).fill('l12615'); await D.page.locator(`${N} ${box('happened_at')}`).fill(`${Y}T09:30`); await press(D.page, 'Look for the trip', N, 900); t = await D.words(`${N} .dk-found`);
check('the bookings around that time are offered, the nearest first, with how far off', /^Mohammed.*?, L12615 Uber, .* 09:40 to 10:15, 10 minutes off/.test(t) || /, L12615 Uber, .* 09:40 to 10:15, 10 minutes off/.test(t.slice(0, 120)), t);
await press(D.page, 'This one', N, 400); await press(D.page, 'Check it', N, 600); check('nobody to follow it: it is asked for before anything is sent', /Say who follows it up/.test(await D.words(N)));
await D.page.locator(`${N} ${box('follow_by')}`).fill('Haseeb'); await press(D.page, 'Check it', N, 900); t = await D.words(N);
check('the same car and the same kind a day earlier: is it the same case, with a way to say no', /same_case|already/i.test(t) && await D.page.locator(`${N} button`, { hasText: 'It is another one, record it' }).count() === 1, t.slice(-400));
await press(D.page, 'It is another one, record it', N, 900); t = await D.words(N); await press(D.page, 'Save it', N, 1500); const id = D.page.url().split('/').pop();
check('saved, its own page opens with the driver of that booking', /Driving, L12615, /.test(t) && /^\d+$/.test(id) && /Haseeb follows it, until/.test(await D.words()) && /by the booking/.test(await D.words()), [t.slice(-300), D.page.url()]);
await press(D.page, 'Close it', panelOf('complaint-do'), 400); await D.page.locator('[data-code="refunded"]').click(); await D.page.locator(box('refund')).fill('45'); await press(D.page, 'Check it', '.g-under', 900); await press(D.page, 'Close it', '.g-under', 1300); t = await D.words();
check('closed with money given back: said, not booked', /Closed by .*money given back, AED 45\.00 said, not booked here/.test(t), t.slice(0, 500));
await go('vehicle/L12615/safety'); await page.waitForTimeout(800); check('the car’s page counts its cases', /2 cases about this car, 1 open/.test(await words(panelOf('complaints-here'))), await words(panelOf('complaints-here')));
const R = await open({ role: 'TEC' }); await R.go('complaints'); check('a role that may not write says so and shows no button', /Your role reads this list/.test(await R.words()) && !/Record a complaint or a lost item/.test(await R.words()));

console.log('\n8. on a phone');
const M = await open({ role: 'OPS', width: 390, ui: 'phone' }); for (const h of [`shift-plan/${T}`, 'shift-plan/settings', 'send-text', 'complaints', 'complaints/new', 'complaints/1']) { await M.page.goto('about:blank'); await M.go(h); await M.page.waitForSelector(M.V, { timeout: 8000 }).catch(() => {}); const bad = await M.page.evaluate((v) => { const root = document.querySelector(v); if (!root) return ['no page']; const out = []; if (document.documentElement.scrollWidth > innerWidth) out.push(`page ${document.documentElement.scrollWidth}`); for (const e of root.querySelectorAll('button,input,select,textarea,summary')) { const b = e.getBoundingClientRect(); if (b.width && b.height && b.height < 43.5) out.push(`${e.tagName} ${e.textContent.slice(0, 20)} ${Math.round(b.height)}`); } for (const e of root.querySelectorAll('*')) { const b = e.getBoundingClientRect(); if (b.width && b.right > innerWidth + 1 && !e.closest('.tscroll')) out.push(`${e.tagName}.${e.className} to ${Math.round(b.right)}`); if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && b.width && parseFloat(getComputedStyle(e).fontSize) < 12) out.push(`small ${e.tagName}.${e.className}`); } return out.slice(0, 5); }, M.V); check(`#${h.replace(T, 'tomorrow')} fits, and everything can be pressed with a thumb`, bad.length === 0 && (await M.words()).length > 200, bad); }
check('nothing was thrown by any of them', [D, U, R, M].every((p) => p.errs.length === 0), [D, U, R, M].map((p) => p.errs));

await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

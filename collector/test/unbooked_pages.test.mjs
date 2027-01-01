/* TO REVIEW, RECOVERED TRIP AND MONEY RECOVERED, in a real browser against the
   made-up cases of mock_unbooked.mjs (docs/COMPANY-SYSTEM-PLAN.md section 5A).
   ─────────────────────────────────────────────────────────────────────────
     §1  the list: how many wait and how long, strong cases first, each tab
         (working down it is test/review_list.test.mjs, over the real routes);
     §2  one case: the estimate is beside the form and never in it, "not me"
         stops everything but naming somebody or closing, and the whole path
         walked: looked at, asked, answered, agreed;
     §3  the money: nothing is saved before it is checked, a change makes the
         check void, a part leaves the rest open, a second one is asked about;
     §4  the month adds up on the page, a trip that also has a booking is in no
         total, what arrived is the Income Statement's own line, a sensor that
         stopped and the cars nobody watches are named;
     §5  what a role may not see or do is not drawn;
     §6  390px, dark, and the phone's shell hold every page.

   TAKEN OUT, AND THIS FAILS (each tried, then put back):
     to_review.js agreeForm(), the box filled with est_low → "the box is empty";
     to_review.js decisionPanel(), the c.blocked branch → "only naming ... or
       closing";
     recovered.js stale() not disabling Save → "a change makes the check void";
     recovered.js check.onclick sending dry_run false → "the check saves
       nothing";
     app.css, the .depactions .btn:disabled rule out → "a Save that cannot be
       pressed looks like it";
     app.css, the .tcards tfoot rule out → "the total under cards is as wide";
     to_review.js reviewLine(), the choose_one sentence out → "a trip that waits
       for a choice is named in the first line";
     mock_unbooked.mjs, `!x.c.choose_one` out of conf → "in no total here" (the
       real one is held by test/unbooked_routes.test.mjs, section 10). */
import './month_under_way.mjs';
import { launchChromium } from './browser.mjs';
import { app } from '../mockapi.mjs';
import { reviewLine, stepsOf, whyNamed, sensorWords } from '../api/public/to_review.js';
import { monthLine, lookLines } from '../api/public/recovered.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x.slice(0, 400) : JSON.stringify(x)?.slice(0, 400)}`)); };

console.log('\n§0 the sentences');
check('before the start day the page says when cases begin', /No case opens for a trip before 1 January 2027/.test(reviewLine({ started: false, start_day: '2027-01-01', counts: {} })));
check('nothing waiting is said plainly', reviewLine({ started: true, counts: { open: 0 } }) === 'No trip is waiting for a decision.');
check('an agreed trip that is also on a booking is in the first line, as it is under To decide',
  reviewLine({ started: true, counts: { open: 9, oldest_days: 6, choose_one: 1 } }) === '9 trips are waiting. The oldest has waited 6 days. 1 agreed trip is also on a booking: choose one.'
  && reviewLine({ started: true, counts: { open: 0, choose_one: 2 } }) === '2 agreed trips are also on a booking: choose one.');
check('one trip is one trip', reviewLine({ started: true, counts: { open: 1, oldest_days: 0.4 } }) === '1 trip is waiting. The oldest has waited less than a day.');
check('a month before the start says so', /before 1 January 2027, so December has none/.test(monthLine({ month: '2026-12', before_start: true, start_day: '2027-01-01', money: {}, journeys: {} })));
check('a month with nothing agreed never says AED 0.00', !/AED/.test(monthLine({ month: '2027-01', money: { agreed: 0 }, journeys: { found: 3, open: 2 } })));
check('hours nobody measured are said, not divided', /hours online are not known/.test(lookLines({ drivers: [{ driver: 'Driver 1', trips: 2, per_100_hours: null }] })[0]));
check('a name rests on its own minutes', whyNamed({ evidence: { driver: { tier: 'last_trip', last_trip_min: 131 } } }) === 'He had the last Uber trip on this car. It ended 2 hours before this one');
/* The rule reaches back three weeks. Before the review of 2026-12-25 the page
   said "31,000 minutes", and "booking" where only Uber's trips are read. */
check('a gap of days is said in days, never in thousands of minutes', whyNamed({ evidence: { driver: { tier: 'last_trip', last_trip_min: 7200 } } }) === 'He had the last Uber trip on this car. It ended 5 days before this one');
check('one that a person gave is not claimed for the app', /A person named him/.test(whyNamed({ person_how: 'person', evidence: { driver: { tier: 'bracketed', before_min: 1, after_min: 1 } } })));
check('the sensors are named once each', sensorWords({ sources: ['fms_live', 'fms_live', 'fms_trip'] }).split(' and ').length === 2);
check('a closed case has no next step', stepsOf({ status: 'refused', step: 'answered', opened_at: '2027-01-05T10:00:00Z' }).every((s) => !s.now));

const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const at = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const role = (caps, levels) => ({ signedIn: true, kind: 'user', user: { id: 7, name: 'Test Person', email: 'test@example.test', prefs: {} }, roles: ['OPS'], grants: [], teams: [], stepupFresh: true, mode: 'enforce',
  fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels, levelsAny: levels, byFleet: { ecosine: levels, egari: levels }, caps, capsAny: caps, scope: ['ecosine', 'egari'] } });
const api = async (p) => (await fetch(`${at}${p}`)).json();
const settle = async (page) => { await page.waitForFunction(() => !document.querySelector('#view .loading, #view .skeleton, #deck .loading, #deck .skeleton'), null, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(250); };
const open = async (hash, { me = null, width = 1440, theme = 'light', ui = 'desktop', until = '#view .panel', patch = null } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: theme });
  const page = await ctx.newPage(); const errs = []; const sent = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  page.on('request', (r) => { if (r.method() === 'POST' && /\/api\/unbooked\//.test(r.url())) sent.push({ path: new URL(r.url()).pathname, body: r.postDataJSON() }); });
  if (me) await page.route('**/api/auth/me*', (r) => r.fulfill({ json: me }));
  if (patch) await page.route('**/api/unbooked/**', async (r) => { if (r.request().method() !== 'GET') return r.continue(); const x = await r.fetch(); const j = await x.json(); patch(j); return r.fulfill({ json: j }); });
  await page.goto(`${at}/?ui=${ui}#${hash}`, { waitUntil: 'load' }); await page.waitForSelector(until, { timeout: 20000 }); await settle(page);
  return { page, ctx, errs, sent, text: async (s = '#view') => (await page.$eval(s, (v) => v.innerText)).replace(/\s+/g, ' '), go: async (h) => { await page.goto(`${at}/?ui=${ui}#${h}`); await settle(page); } };
};
const aed = (n) => `AED ${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const press = async (v, sel) => { await v.page.click(sel); await v.page.waitForTimeout(350); await settle(v.page); };

console.log('\n§1 the list');
const list = await api('/api/unbooked/cases?show=review'); const c0 = list.counts;
let v = await open('to-review'); let t = await v.text();
check('the first line says how many wait and how long', t.includes(`${c0.open} trips are waiting. The oldest has waited ${c0.oldest_days} days.`), t.slice(0, 200));
check('the menu has its three pages under Unauthorized trips', await v.page.$$eval('a[href^="#to-review"], a[href^="#money-recovered"]', (a) => a.length) >= 2);
const grades = await v.page.$$eval('[data-panel="ub-list"] .ub-row', (r) => r.map((x) => (/Strong/.test(x.innerText) ? 0 : 1)));
check('strong cases come first', grades.length === c0.review && grades.join('') === [...grades].sort().join(''), grades);
check('a case with no driver on record says so', /Nobody on record/.test(t)); check('an estimate is always "est."', (t.match(/est\. AED/g) || []).length === (t.match(/AED [\d.,]+ to AED/g) || []).length);
check('a car whose sensor is in doubt leads to the garage form', (await v.page.$eval('[data-panel="ub-holds"] a.btn', (a) => a.getAttribute('href'))).startsWith('#garage-visit/new/'));
for (const [tab, words] of [['waiting', 'WHAT THE DRIVER SAID'], ['decide', 'Decide'], ['agreed', 'Take the money'], ['closed', 'A booking was found on Bolt']]) { await v.go(`to-review/${tab}`); check(`the list "${tab}" opens on its own address`, (await v.text()).includes(words)); }
check('nothing threw', !v.errs.length, v.errs); await v.ctx.close();

console.log('\n§2 one case');
v = await open('to-review/408', { until: '[data-form="agree"]' }); t = await v.text();
const k = await api('/api/unbooked/case?id=408');
check('what the app saw: when, where, distance, sensor, nearest booking, why he is named', /When/.test(t) && t.includes(k.from) && /minutes away, on/.test(t) && /His booking before it ended/.test(t));
check('the estimate is beside the form with what it rests on', t.includes(`est. ${aed(k.est_low)} to ${aed(k.est_high)}`) && /of our own bookings/.test(t) && /Never charged by itself/.test(t));
const amount = '[data-field="amount"] input'; const has = async (s) => (await v.page.$(s)) !== null;
check('the box is empty: an estimate never fills an amount', (await v.page.$eval(`[data-form="agree"] ${amount}`, (i) => i.value).catch(() => v.page.$eval('[data-form="agree"] input', (i) => i.value))) === '');
await v.go('to-review/409'); t = await v.text();
check('"not me" is said, and why nothing moves', /The driver said it was not him/.test(t));
check('only naming somebody or closing is offered', (await v.page.$$eval('[data-panel="ub-decide"] button[data-act]', (b) => b.map((x) => x.dataset.act).join())) === 'name,refuse' && !(await has('[data-form="agree"]')));
await v.go('to-review/403'); check('a possible case is looked at before anybody is asked', (await v.page.$$eval('[data-panel="ub-decide"] button[data-act]', (b) => b.map((x) => x.dataset.act)))[0] === 'look');
await press(v, '[data-act="look"]'); await press(v, '[data-panel="ub-decide"] [data-by="hossam"]'); await press(v, '[data-panel="ub-decide"] .g-under .btn.primary');
check('looked at: the step is posted, and the next one is to ask', v.sent.at(-1)?.body.step === 'look' && v.sent.at(-1).body.by === 'hossam' && await has('[data-act="ask"]'), v.sent.at(-1));
check('it says nothing is sent to the driver', /The app sends him nothing from this page/.test(await v.text()));
await press(v, '[data-act="ask"]'); await press(v, '[data-panel="ub-decide"] .g-under .btn.primary'); check('asked by a person, never by text', v.sent.at(-1).body.how === 'person', v.sent.at(-1));
await press(v, '[data-act="answer"]'); await press(v, '[data-panel="ub-decide"] .g-under .btn.primary'); check('an answer must be chosen', /Choose what he said/.test(await v.text()));
await press(v, '[data-code="paid"]'); await press(v, '[data-panel="ub-decide"] .g-under .btn.primary'); check('his answer opens the amount', await has('[data-form="agree"]'), v.sent.at(-1));
const agreeBox = '[data-form="agree"] input[inputmode="decimal"]';
await press(v, '[data-form="agree"] .btn.primary'); check('no amount, nothing is sent', v.sent.at(-1).body.step === 'answer' && /Write the amount in AED/.test(await v.text()));
await v.page.fill(agreeBox, '62.5'); await press(v, '[data-form="agree"] [data-code="cash"]'); check('the button says the amount', /Agree AED 62\.50/.test(await v.page.$eval('[data-form="agree"] .btn.primary', (b) => b.textContent)));
await press(v, '[data-form="agree"] .btn.primary'); t = await v.text();
check('agreed: the money is still to come, and is not called received', /AED 62\.50 is agreed\. None of it has come/.test(t) && (await api('/api/unbooked/case?id=403')).agreed === 62.5, t.slice(0, 300));
check('every step is in the history with its person', (await v.page.$$eval('[data-panel="ub-history"] .g-ask', (r) => r.length)) === 5);
await v.go('to-review/418'); check('an agreed trip that also has a booking asks which is right', /Which one is right/.test(await v.text()) && await has('[data-act="keep-booking"]') && await has('[data-act="keep-trip"]') && !(await has('a[href^="#recovered-trip"].btn.primary')));
await v.go('to-review/99999'); check('a case that does not exist says so', /no case|not found|No such/i.test(await v.text()), await v.text());
await v.go('to-review/setup'); t = await v.text(); check('every rule says whether anybody has set it', /assumed, nobody has set it/.test(t) && /13 rules are still the plan’s own figure/.test(t)); check('asking by text is off', /Ask the driver by text message[^|]*?Off/.test(t));
check('nothing threw', !v.errs.length, v.errs); await v.ctx.close();

console.log('\n§3 the money');
v = await open('recovered-trip/411', { until: '[data-panel="rt-form"]' }); t = await v.text();
check('the form opens on the case in its address, with what is still to come', /still has to hand in AED 55\.00 for the trip of/.test(t) && (await v.page.$eval('[data-panel="rt-form"] input[inputmode="decimal"]', (i) => i.value)) === '55.00', t.slice(0, 200));
const btns = '[data-panel="rt-form"] .depactions .btn'; const state = async () => v.page.$eval(`${btns}.primary`, (b) => b.disabled);
check('Save is off until it is checked', await state());
check('a Save that cannot be pressed looks like it, beside the word every form uses', await v.page.$eval(`${btns}.primary`, (b) => Number(getComputedStyle(b).opacity) < 0.6) && (await v.page.$eval(`${btns}:not(.primary)`, (b) => b.textContent)) === 'Preview');
await press(v, `${btns}:not(.primary)`); check('a cash receipt needs its photo and a name', /Add a photo of the receipt/.test(await v.text()) && /Say who/.test(await v.text()) && !v.sent.length);
await v.page.selectOption('[data-panel="rt-form"] select >> nth=1', 'from_pay'); await press(v, '[data-panel="rt-form"] [data-by="ahsan"]'); await press(v, `${btns}:not(.primary)`); check('from his pay needs his agreement', /Say that he has agreed/.test(await v.text()) && !v.sent.length);
await press(v, '[data-panel="rt-form"] [data-code="yes"]'); await v.page.fill('[data-panel="rt-form"] input[inputmode="decimal"]', '30'); const before = await api('/api/unbooked/case?id=411'); await press(v, `${btns}:not(.primary)`); t = await v.text();
check('the check saves nothing', v.sent.at(-1)?.body.dry_run === true && (await api('/api/unbooked/case?id=411')).received === before.received, v.sent.at(-1));
check('it says what saving will do: the line, his base, and no change to his cash', /What saving this will do/.test(t) && /This trip \+AED 30\.00/.test(t) && /Cash he holds from booked fares No change/.test(t) && /Still to come on this trip AED 25\.00/.test(t), t.slice(0, 900));
check('then Save is on, with the amount', !(await state()) && /Save AED 30\.00/.test(await v.page.$eval(`${btns}.primary`, (b) => b.textContent)));
await v.page.fill('[data-panel="rt-form"] input[inputmode="decimal"]', '31'); check('a change makes the check void', await state());
await v.page.fill('[data-panel="rt-form"] input[inputmode="decimal"]', '30'); await press(v, `${btns}:not(.primary)`); await press(v, `${btns}.primary`); const after = await api('/api/unbooked/case?id=411');
check('saved: a part is received and the rest stays open', after.received === before.received + 30 && after.still === before.still - 30, after.still);
check('nothing threw', !v.errs.length, v.errs); await v.ctx.close();

console.log('\n§4 the month');
v = await open('money-recovered', { until: '[data-panel="mr-watched"]' }); t = await v.text(); const m = await api('/api/unbooked/month');
const lines = await v.page.$$eval('[data-panel="mr-where"] .stmt tr', (r) => r.map((x) => Number((x.children[1]?.innerText || '').replace('−', '-').replace(/[^\d.-]/g, ''))));
/* Set aside and matched-to-a-booking are two lines since 2026-12-26. */
check('found, less set aside, less matched, is the cases opened', lines[0] + lines[1] + lines[2] === lines[3] && lines[1] === -m.journeys.set_aside, lines); check('and the cases, less every ending, are those still open', lines[3] + lines[4] + lines[5] + lines[6] === lines[7] && lines[7] === m.journeys.open, lines);
check('the first line is received of agreed', t.includes(`${aed(m.money.received)} recovered of ${aed(m.money.agreed)} agreed`), t.slice(0, 200));
const all = (await api('/api/unbooked/cases?show=agreed')).rows; const free = all.filter((x) => !x.choose_one && x.started_at.slice(0, 7) === m.month);
check('a trip that also has a booking is in no total here', m.money.agreed === free.reduce((a, x) => a + x.agreed, 0) && m.money.waiting_for_a_choice.trips === 1, m.money); check('and the page says it is left out', /left out until somebody chooses/.test(t));
const inc = await api(`/api/finance/income-statement?from=${m.from}&to=${m.to}`); check('what arrived is the Income Statement’s own line', inc.recovered_trips.value === m.arrived.amount && t.includes(aed(m.arrived.amount)), [inc.recovered_trips, m.arrived]);
check('the table by driver adds to the total', Math.round(m.by_driver.reduce((a, r) => a + r.agreed, 0) * 100) === Math.round(m.money.agreed * 100));
check('CABMAN’s last day is said, not a zero', /CABMAN DT 22 !? ?\d+ \w+, nothing since/.test(t), t.slice(t.indexOf('Cars we'), t.indexOf('Cars we') + 400)); check('per 100 car days, and the cars nobody watches by plate', /for every 100 days a car was watched/.test(t) && /Nobody watches them/.test(t) && t.includes(m.watched.not_watched[0].plate));
await v.go('money-recovered/2025-01'); check('a month with nothing says so and shows no AED 0.00', !/AED 0\.00/.test(await v.text('#view .glance')));
await v.go('income'); t = await v.text(); check('the Income Statement carries it as its own line', /Recovered trips/.test(t), t.slice(0, 200));
check('nothing threw', !v.errs.length, v.errs); await v.ctx.close();

console.log('\n§5 roles');
const F = { VEH: 'F', ID: 'F', COND: 'F', ACCUSE: 'F', LOC: 'F', REV: 'F', CASH: 'F', SYS: 'F' };
v = await open('to-review/402', { me: role([], { ...F }), until: '[data-panel="ub-saw"]' }); check('a reader is offered no decision', !(await v.page.$('[data-act]')) && /A supervisor decides it/.test(await v.text())); await v.ctx.close();
v = await open('recovered-trip', { me: role([], { ...F }), until: '[data-panel="rt-list"]' }); check('nor the money form', !(await v.page.$('[data-panel="rt-form"]')) && /The cash desk or Finance records the money/.test(await v.text())); await v.ctx.close();
v = await open('to-review', { me: role(['finding.own'], { ...F, ACCUSE: '' }), patch: (j) => (j.rows || []).forEach((r) => { r.driver = null; r.driver_id = null; r.named_by = null; }), until: '[data-panel="ub-list"] .ub-row' }); t = await v.text(); check('a name withheld is "not shown to your role", never "nobody"', /not shown to your role/.test(t) && !/Nobody on record/.test(t)); await v.ctx.close();

console.log('\n§6 narrow, dark, phone');
for (const [w, ui, theme] of [[390, 'desktop', 'light'], [820, 'desktop', 'dark'], [390, 'phone', 'dark'], [360, 'phone', 'light']]) {
  v = await open('to-review', { width: w, ui, theme, until: ui === 'phone' ? '[data-panel="ub-list"]' : '#view .panel' }); const bad = [];
  for (const h of ['to-review', 'to-review/408', 'to-review/411', 'to-review/setup', 'recovered-trip', 'money-recovered']) { await v.go(h); const over = await v.page.evaluate(() => document.documentElement.scrollWidth - innerWidth); const n = await v.page.$$eval('.panel', (p) => p.length); if (over > 1 || !n) bad.push([h, over, n]); }
  check(`${w}px, ${ui}, ${theme}: every page is drawn and nothing runs off the side`, !bad.length && !v.errs.length, [bad, v.errs]); await v.ctx.close();
}
v = await open('recovered-trip', { width: 390, until: '[data-panel="rt-list"] tfoot' });
{ const w2 = await v.page.$eval('[data-panel="rt-list"] table', (x) => [x.querySelector('tbody tr').getBoundingClientRect().width, x.querySelector('tfoot tr').getBoundingClientRect().width].map(Math.round)); check('the total under cards is as wide as the cards', Math.abs(w2[0] - w2[1]) < 3, w2); } await v.ctx.close();
v = await open('more', { width: 390, ui: 'phone', until: 'a[href^="#to-review"]' }); check('the phone’s More lists the three', (await v.page.$$('a[href^="#recovered-trip"], a[href^="#money-recovered"]')).length === 2); await v.ctx.close();

await browser.close(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

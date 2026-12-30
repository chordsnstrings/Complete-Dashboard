/* CALL FROM THE ROW, A LIST ONE CAN TYPE IN, AND A FORM THAT CHECKS ITSELF: the
   three shared pieces of the operations steps, in a real browser on the practice
   server (mock_reach.mjs: the real routes over made-up drivers).
   ─────────────────────────────────────────────────────────────────────────
   OPS (docs/FIX-STATUS.md), 2026-12-30.
   REVERSIONS: see the end of the file. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { ROLES } from '../api/public/access_model.js';
import { matches } from '../api/public/typelist.js';
import { carAnswer } from '../api/public/finder.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x) ?? '').slice(0, 900)}`); } };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
await Promise.all(['/api/texts', '/api/calls'].map((x) => fetch(base + x))); // the made-up fleets are built once, before a page waits for them
const contacts = await (await fetch(`${base}/api/contacts`)).json(); const [one, two] = contacts.people.filter((p) => p.phone); const none = contacts.people.find((p) => !p.phone);
const browser = await launchChromium();
/* A page of our own on the app's own origin and sheets: the pieces are tested by
   themselves, and each page that uses them has its own suite. */
const open = async ({ role = null, width = 1280, ui = 'desktop', html = '' } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage(); const errs = []; const asked = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) asked.push([r.method(), u.pathname, r.postDataJSON?.() || null]); });
  const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null;
  if (r) await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Practice Person', email: 'practice@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'optional', fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: null } } }));
  await page.goto(`${base}/?ui=${ui}#feeds`, { waitUntil: 'networkidle' });
  await page.evaluate(async (h) => { (await import('/reach.js')).reach({ person: 1 }); /* the element is made known by the first row that asks */ const d = document.createElement('div'); d.id = 'bench'; d.style.cssText = 'position:fixed;inset:0;overflow:auto;background:var(--paper);padding:16px;z-index:9999'; document.body.append(d); d.innerHTML = h; window.pressed = 0; }, html);
  await page.waitForTimeout(500); const words = async (sel = '#bench') => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  return { page, errs, asked, words };
};
const tag = (p, extra = '') => `<reach-call person="${p.person_id}" name="Test Name ${p.person_id}" about="late"${extra}></reach-call>`;
const table = (...t) => `<table class="tbl"><tbody>${t.map((x, i) => `<tr onclick="window.pressed++"><td>Row ${i + 1}</td><td>${x}</td></tr>`).join('')}</tbody></table>`;

console.log('\n1. the button');
const O = await open({ html: table(tag(one), tag(two), tag(none), `<reach-call account="${one.accounts[0]}" name="By account" about="late"></reach-call>`) }); const row = (i) => `#bench tr:not(.g-formrow):nth-of-type(${i})`;
check('Call dials the driver\u2019s number, with the plus', await O.page.locator('#bench .rc-call').first().getAttribute('href') === `tel:${one.phone}` && one.phone.startsWith('+971'), await O.words());
check('a row that knows only the account finds the same driver', await O.page.locator('#bench tr:nth-child(4) .rc-call').getAttribute('href') === `tel:${one.phone}`);
check('no number: said, and no button', /no phone on file/.test(await O.words('#bench tr:nth-child(3)')) && await O.page.locator('#bench tr:nth-child(3) .rc-call').count() === 0);
check('the numbers and the calls are asked for once for the page', O.asked.filter((x) => x[1] === '/api/contacts').length === 1 && O.asked.filter((x) => x[1] === '/api/calls').length === 1, O.asked.map((x) => x[1]).join());
check('whom somebody rang already is on the row: the time, who and what', /\d\d:\d\d Haseeb: No answer/.test(await O.words('#bench tr:nth-child(2)')), await O.words('#bench tr:nth-child(2)'));
check('no WhatsApp anywhere (the operator, 2026-12-30)', !/whatsapp|wa\.me/i.test(await O.page.locator('#bench').innerHTML()));

console.log('\n2. what came of it');
await O.page.evaluate(() => document.addEventListener('click', (e) => { if (e.target.closest('a[href^="tel:"]')) e.preventDefault(); }, true));
await O.page.locator('#bench .rc-call').first().click(); await O.page.waitForTimeout(200); let t = await O.words('#bench .rc-row');
check('pressing Call opens the four answers under the row, with the number to read', ['Coming', 'No answer', 'Sick', 'Day off'].every((x) => t.includes(x)) && t.includes(one.phone), t);
check('the row\u2019s own press is not pressed with it', await O.page.evaluate(() => window.pressed) === 0);
await O.page.locator('#bench .rc-row').getByRole('button', { name: 'Coming', exact: true }).click(); await O.page.waitForTimeout(200);
check('nobody has said who is calling: the name is asked, nothing is sent', /Press your name/.test(await O.words('#bench .rc-row')) && !O.asked.some((x) => x[0] === 'POST'));
await O.page.locator('#bench .rc-row [data-by]').first().click(); await O.page.waitForTimeout(600); t = await O.words('#bench tr:nth-child(1)');
check('the name pressed: written down, closed, and on the row', /Ahsan: Coming/.test(t) && await O.page.locator('#bench .rc-row').count() === 0 && O.asked.filter((x) => x[0] === 'POST').length === 1, t);
await O.page.locator('#bench tr:nth-child(2) .rc-call').click(); await O.page.locator('#bench .rc-row').getByRole('button', { name: 'Sick', exact: true }).click(); await O.page.waitForTimeout(600);
check('the next driver is one press: the name is remembered', /Ahsan: Sick/.test(await O.words('#bench tr:nth-child(2)')), await O.words('#bench tr:nth-child(2)'));
await O.page.locator('#bench tr:nth-child(2) .rc-told').click(); await O.page.waitForTimeout(150); check('every call of today is under it, each can be taken back', await O.page.locator('#bench .rc-list li').count() === 2);
await O.page.locator('#bench .rc-list li').first().getByRole('button', { name: 'Take back' }).click(); await O.page.locator('#bench .rc-list input').fill('Pressed the wrong name'); await O.page.getByRole('button', { name: 'Take it back' }).click(); await O.page.waitForTimeout(600);
check('taken back: the call before it is the last one again', /Haseeb: No answer/.test(await O.words('#bench tr:nth-child(2)')), await O.words('#bench tr:nth-child(2)'));

console.log('\n3. one ready text'); let signed = false;
await O.page.route('**/api/texts/send', async (x) => { const r = await x.fetch(); return x.fulfill({ response: r, json: { ...(await r.json()), can_send: signed } }); });
await O.page.locator('#bench .rc-msg').first().click(); await O.page.waitForTimeout(200); t = await O.words('#bench .rc-row'); check('the text for this page is the first one', /^A text to Test Name \d+ Ready texts Come online/i.test(t), t);
const posts = () => O.asked.filter((x) => x[1] === '/api/texts/send'); await O.page.locator('#bench .rc-row .depchip', { hasText: 'Call the office' }).click(); await O.page.waitForTimeout(1300);
check('one press on a ready text, and it is checked by itself, never sent', posts().length === 1 && posts()[0][2].dry_run === true && posts()[0][2].to === 'one' && posts()[0][2].person_id === one.person_id, posts());
t = await O.words('#bench .rc-row'); check('not signed in: no button to send, and why', /sign in/i.test(t) && await O.page.locator('#bench .rc-row').getByRole('button', { name: /^Send it/ }).count() === 0, t);
signed = true; await O.page.locator('#bench .rc-row .depchip', { hasText: 'Hand in cash' }).click(); await O.page.waitForTimeout(1300); check('signed in: when it goes, and one press to send it to this driver', /It goes|The app sends|tomorrow|minutes/i.test(await O.words('#bench .rc-row')) && await O.page.locator('#bench .rc-row').getByRole('button', { name: `Send it to Test Name ${one.person_id}` }).isVisible(), await O.words('#bench .rc-row'));

console.log('\n4. who sees it');
const C = await open({ role: 'CLK', html: tag(one) }); check('a role that sees no phone numbers sees no button and asks for none', await C.words() === '' && !C.asked.some((x) => x[1] === '/api/contacts'), await C.words());
const D = await open({ role: 'DSP', html: tag(one) }); check('the Dispatcher calls and texts', await D.page.locator('#bench .rc-call').count() === 1 && await D.page.locator('#bench .rc-msg').count() === 1);
const M = await open({ ui: 'phone', width: 390, html: tag(one) }); const bx = await M.page.locator('#bench .rc-call').boundingBox(); check('on a phone the button is 44 px high', bx?.height >= 44, bx);

console.log('\n5. a list one can type in');
const L = await open({ html: '<div class="depform g-form" id="f"></div>' });
await L.page.evaluate(async () => { const { personField, checkLine } = await import('/cost_ui.js'); const { select, whoField } = await import('/garage_ui.js'); const f = document.getElementById('f'); window.said = [];
  const p = personField(f, 'Which driver', { key: 'who' }); await p.fill(); const s = select(f, 'Shift', [{ code: 'a', label: 'Morning' }, { code: 'b', label: 'Night' }], { key: 'shift' }); window.p = p; window.s = s; p.addEventListener('change', () => window.said.push(p.value));
  window.bad = false; window.slow = 0; window.asks = []; whoField(f); checkLine(f, { missing: () => (p.value ? [] : ['Choose the driver.']), save: 'Save', ask: async (m) => { const v = p.value; window.asks.push([m.dry_run, v]); await new Promise((r) => setTimeout(r, window.slow)); return { ok: true, sentence: `For ${v}` }; }, show: (b, o) => { b.append(o.sentence); if (window.bad) { const n = document.createElement('div'); n.className = 'note warn'; n.textContent = 'Look: that car stands elsewhere.'; b.append(n); } }, done: () => { window.saved = true; } }); });
const box = L.page.getByRole('combobox', { name: 'Which driver' }); check('the box to type in carries the label; the list is out of the Tab order', await box.count() === 1 && await L.page.locator('#f select').first().getAttribute('tabindex') === '-1');
await box.fill('sel'); check('three letters of any word of the name', /Selim/.test(await L.words('#f .tl-l')) && await L.page.locator('#f .tl-l [role=option]').count() <= 7, await L.words('#f .tl-l'));
await box.press('Enter'); check('Enter takes the first: the form hears one choice', await L.page.evaluate(() => window.said.length === 1 && window.p.value === '2') && /Selim/.test(await box.inputValue()), await L.page.evaluate(() => [window.said, window.p.value]));
await box.fill('zzzz'); check('nobody of that name: said', /Nothing here has that name/.test(await L.words('#f .tl-l'))); await box.press('Escape'); check('Escape: what was chosen stays', /Selim/.test(await box.inputValue()) && await L.page.evaluate(() => window.p.value) === '2');
await box.fill('Tar'); await L.page.locator('#f select').nth(1).focus(); check('left with half a name: back to what was chosen, nobody saves half a name', /Selim/.test(await box.inputValue()) && await L.page.evaluate(() => window.p.value) === '2');
await L.page.locator('#f select').first().selectOption('1', { force: true }); check('chosen in the list by a program or a test: the box says the same', /Tariq/.test(await box.inputValue())); await L.page.evaluate(() => { window.p.value = '2'; }); check('and when the page sets it', /Selim/.test(await box.inputValue()));
await box.focus(); await L.page.locator('#f select').first().selectOption('1', { force: true }); await L.page.locator('#f select').nth(1).focus(); check('chosen in the list while the box has the cursor: kept when the cursor leaves', await L.page.evaluate(() => window.p.value) === '1' && /Tariq/.test(await box.inputValue()), await box.inputValue()); await box.fill(''); await L.page.locator('#f select').nth(1).focus(); check('emptied by hand: nobody is chosen', await L.page.evaluate(() => window.p.value) === '');
await box.fill('Ta'); await box.fill(''); await L.page.locator('#f select').first().selectOption('1', { force: true }); await L.page.locator('#f select').nth(1).focus(); check('typed, emptied, then chosen from outside: the choice stands', await L.page.evaluate(() => window.p.value) === '1' && /Tariq/.test(await box.inputValue()), await box.inputValue()); await L.page.evaluate(() => { window.p.value = '2'; });
check('a short list stays a list', await L.page.locator('#f .tl').count() === 1);
const many = [{ label: 'T10001 Ali Hassan' }, { label: 'T10002 Hassan Ali' }, { label: 'Moh\u00e1med Al-Farsi' }]; check('the match: every word begins a word, or the figures are a part of a plate', matches(many, 'has al').length === 2 && matches(many, '0002')[0] === many[1] && matches(many, 'moham far')[0] === many[2] && matches(many, 'assan').length === 0, many);

console.log('\n6. a form that checks itself');
const asks = () => L.page.evaluate(() => window.asks); const btn = (n) => L.page.locator('#f').getByRole('button', { name: n, exact: true }); await L.page.evaluate(() => { window.asks.length = 0; }); await L.page.waitForTimeout(900); check('nobody named: nothing is checked', (await asks()).length === 0);
await L.page.locator('#f [data-by]').first().click(); await L.page.waitForTimeout(950); check('the form is full: checked once by itself, and the button to press is Save', JSON.stringify(await asks()) === '[[true,"2"]]' && await btn('Save').isVisible() && await btn('Check it').count() === 0, await asks());
await L.page.evaluate(() => { window.slow = 900; }); await box.fill('Tar'); await box.press('Enter'); check('a change: Save is gone until the new check is in', !(await btn('Save').isVisible())); await L.page.waitForTimeout(800); await box.fill('Sel'); await box.press('Enter'); await L.page.waitForTimeout(700); check('the answer to the older form is dropped', !/For 1/.test(await L.words('#f')) && !(await btn('Save').isVisible()), await L.words('#f')); await L.page.waitForTimeout(1300); check('the answer to what the form holds now is the one shown', /For 2/.test(await L.words('#f')) && await btn('Save').isVisible());
await L.page.evaluate(() => { window.slow = 0; window.bad = true; }); await box.fill('Tar'); await box.press('Enter'); await L.page.waitForTimeout(950); check('a warning: Save stays closed until it is read', /that car stands elsewhere/.test(await L.words('#f')) && !(await btn('Save').isVisible()) && await btn('I have read it').isVisible());
await btn('I have read it').click(); check('read: Save opens, nothing was saved by that press', await btn('Save').isVisible() && !(await L.page.evaluate(() => window.saved))); await btn('Save').click(); await L.page.waitForTimeout(200); check('Save saves', await L.page.evaluate(() => window.saved === true) && (await asks()).at(-1)[0] === false);
await L.page.evaluate(async () => { const { checkLine } = await import('/cost_ui.js'); const { area, whoField } = await import('/garage_ui.js'); const g = document.createElement('div'); g.className = 'depform g-form'; g.id = 'g2'; document.getElementById('f').after(g); window.sent = []; const w = area(g, 'Words'); whoField(g);
  checkLine(g, { missing: () => (w.value ? [] : ['Say it.']), save: 'Keep it', ask: async (m) => { window.sent.push(m.dry_run); return { ok: true }; }, show: () => {}, done: () => {} }); });
await L.page.locator('#g2 textarea').fill('typed last'); await L.page.waitForTimeout(1000); await L.page.locator('#g2').getByRole('button', { name: 'Keep it' }).click(); await L.page.waitForTimeout(900); check('typing was the last thing done: the first press on Save saves', (await L.page.evaluate(() => window.sent)).join() === 'true,false', await L.page.evaluate(() => window.sent));
console.log('\n7. who has this car?');
const G = await open(); const plate = (await (await fetch(`${base}/api/cars/form`)).json()).cars.map((c) => c.plate); const k = []; for (const x of plate) { const r = await fetch(`${base}/api/cars/known?plate=${x}`); if (r.ok) k.push(await r.json()); }
const had = k.find((x) => x.who.strength === 'strong') || k.find((x) => x.who.person_id); await G.page.evaluate(() => { document.getElementById('bench').remove(); }); await G.page.keyboard.press('Control+k'); await G.page.waitForSelector('.finder input'); await G.page.locator('.finder input').fill(had.plate); await G.page.waitForTimeout(1200);
t = await G.words('.finder'); check('one plate typed: who has it, where it stands and the call, in the box', t.includes(had.who.name) && /has it|most likely/.test(t) && /on the map|Seen at/.test(t) && t.includes(`Call ${had.who.name}`) && await G.page.locator('.finder a[href^="tel:+971"]').count() === 1, t);
const nd = await open({ role: 'CLK' }); await nd.page.evaluate(() => { document.getElementById('bench').remove(); }); await nd.page.keyboard.press('Control+k'); await nd.page.waitForSelector('.finder input'); await nd.page.locator('.finder input').fill('tar'); await nd.page.waitForTimeout(900); check('no call line for a role that sees no phone number', await nd.page.locator('.finder a[href^="tel:"]').count() === 0 && !nd.asked.some((x) => x[1] === '/api/contacts'));
check('a car nobody drove: said, no name made up', carAnswer({ plate: 'T1', who: { strength: 'nobody', person_id: null, how: 'No booking in 45 days.' }, place: null }).map((x) => x[2]).join() === 'Nobody has it, as far as we know');

{ const who = (o) => carAnswer({ plate: 'T1', who: { strength: 'strong', person_id: 5, name: 'Test Driver Five', how: 'signed for it', since: '2026-12-02 08:10', ...o }, place: null })[0].slice(2);
  check('who has it, since when and at what time', who({}).join('|') === 'Test Driver Five has it|signed for it, 2 Dec at 08:10' || /^Test Driver Five has it\|signed for it, .*2 Dec.* at 08:10$/.test(who({}).join('|')), who({}));
  check('a driver who has left us does not \u201chave it\u201d', who({ left_us: true })[0] === 'Test Driver Five had it last, and has left us', who({ left_us: true }));
  check('given back and not taken since: the office has it', who({ person_id: null, name: null, office: true })[0] === 'The office has it');
  const loose = carAnswer({ plate: 'T1', who: { strength: 'suggested', person_id: null, name: 'Not Joined Yet', how: 'last booking', since: null }, place: null }); check('a name on a booking that is on no driver record: said, likely, and no driver page to open', loose[0][2] === 'Not Joined Yet, most likely' && !/driver/.test(loose[0][0]), loose[0]); }
{ /* THE SEARCH BOX OVER A HALF-WRITTEN FORM. Two asks of one car give two answers and the page draws itself again when an answer it is drawn from has changed. */
  const F = await open(); await F.page.goto('about:blank'); await F.page.goto(`${base}/?ui=desktop#handover/new?plate=${plate[0]}`, { waitUntil: 'networkidle' }); await F.page.waitForTimeout(700); const w = F.page.locator('[data-field="unsigned"] :is(input,textarea)');
  const again = () => F.page.evaluate(() => window.dispatchEvent(new CustomEvent('data:refreshed', { detail: { path: '/api/cars/known?plate=x' } })));
  const mark = () => F.page.evaluate(() => { document.querySelector('[data-panel="handover-new"]').dataset.old = '1'; }); const isOld = () => F.page.evaluate(() => document.querySelector('[data-panel="handover-new"]')?.dataset.old === '1');
  await mark(); await w.fill('Made up: no pen in the car'); await again(); await F.page.waitForTimeout(1800); check('something is typed in the form: a page that refreshes itself waits, and the words stay', await isOld() && await w.inputValue() === 'Made up: no pen in the car', await w.inputValue().catch(() => 'gone'));
  await w.fill(''); await F.page.waitForTimeout(4200); check('emptied again: it is drawn new after all', !(await isOld())); check('nothing was thrown there', F.errs.length === 0, F.errs);
  const asked = []; F.page.on('request', async (r) => { if (/cars\/known/.test(r.url())) asked.push((await r.allHeaders())['cache-control'] || ''); }); await F.page.evaluate(() => { document.activeElement?.blur(); }); await F.page.keyboard.press('Control+k'); await F.page.waitForSelector('.finder input'); await F.page.locator('.finder input').fill(had.plate); await F.page.waitForTimeout(1200); check('the box asks for the car fresh, so its answer never redraws the page behind it', asked.length === 1 && /no-cache|no-store/.test(asked[0]), asked); }

check('nothing was thrown on any page', [O, C, D, M, L, G, nd].every((x) => x.errs.length === 0), [O, C, D, M, L, G, nd].flatMap((x) => x.errs));

console.log('\n6. the pages that have the button');
{ /* The made-up drivers of these pages have no number, so each page is answered with
     one made up from its own rows: what is tested is that the row asks for ITS driver. */
  const low = (await (await fetch(`${base}/api/lowperf`)).json()).rows; const plate = (await (await fetch(`${base}/api/cars/form`)).json()).cars[0].plate; const last = (await (await fetch(`${base}/api/vehicle/profile?plate=${plate}`)).json()).current_driver; const plan = await (await fetch(`${base}/api/shift/day`)).json();
  const numbers = new Map([...low.map((r) => r.driver_ext_id), last.driver_ext_id].map((a, i) => [a, `+97150${String(2000001 + i)}`])); const people = plan.no_car.map((p, i) => ({ person_id: p.id ?? p.person_id, phone: `+97155${String(3000001 + i)}`, doubt: null, accounts: [] }));
  const book = { people, loose: [...numbers].map(([account, phone]) => ({ account, phone })) };
  const at = async (hash, ui, role = null) => { const ctx = await browser.newContext({ viewport: { width: ui === 'phone' ? 390 : 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message)); await page.route('**/api/contacts*', (x) => x.fulfill({ json: book }));
    if (role) { const r = ROLES.find((x) => x.code === role); await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Practice Person', email: 'practice@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'optional', fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], levels: { ...r.levels }, caps: [...(r.caps || [])] } })); }
    await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(900); const calls = await page.locator('.rc-call').evaluateAll((l) => l.map((a) => ({ to: a.getAttribute('href'), name: a.closest('reach-call').getAttribute('name'), row: (a.closest('tr, .m-under, .idfacts')?.textContent || '').replace(/\s+/g, ' ') }))); const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); await ctx.close(); return { calls, errs, wide }; };
  const views = [['Below target', 'low-performers', (c) => c.length === low.length && low.every((r) => c.some((x) => x.to === `tel:${numbers.get(r.driver_ext_id)}` && x.row.includes(r.name)))],
    ['a car’s page', `vehicle/${plate}`, (c) => c.length === 1 && c[0].to === `tel:${numbers.get(last.driver_ext_id)}` && c[0].row.includes(last.driver_name)],
    ['the shift plan', 'shift-plan', (c) => c.length >= 8 && c.every((x) => { const p = plan.no_car.find((d) => `tel:${people.find((y) => y.person_id === (d.id ?? d.person_id))?.phone}` === x.to); return p && x.row.includes(p.name); })]];
  const got = await Promise.all(['desktop', 'phone'].flatMap((ui) => views.map(async ([label, hash, ok]) => ({ label, ui, ok, ...(await at(hash, ui)) }))));
  for (const g of got) check(`${g.label}, ${g.ui}: each row dials its own driver, nothing thrown, nothing wider than the screen`, g.ok(g.calls) && !g.errs.length && g.wide <= 0, [g.calls.slice(0, 3), g.calls.length, g.errs, g.wide]);
  const clk = await at('shift-plan', 'desktop', 'CLK'); check('a role without phone numbers sees the plan with no button', clk.calls.length === 0 && !clk.errs.length, clk); }

await browser.close(); srv.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
/* REVERSIONS, each tried on 2026-12-30:
   · lowperf.js, shiftplan.js, vehicle.js or m/screens.js without reach(): that page's line of section 6 fails.
   · reach.js mayRing without the class CT: "a role that sees no phone numbers" fails.
   · cost_ui.js checkLine without `mine !== turn`: "the answer to the older form is dropped" fails.
   · cost_ui.js checkLine clearing on every `change`: "the first press on Save saves" fails.
   · cost_ui.js checkLine opening Save on a quiet check with a warning: "Save stays closed" fails.
   · typelist.js with `typing` left standing after a choice: "typed, emptied, then chosen from outside" fails.
   · typelist.js without the blur rule: "left with half a name" fails. */

/* CALL A DRIVER AND LOCK, FIND OR COOL THEIR TESLA FROM THE LIVE LIST.
   ─────────────────────────────────────────────────────────────────────────
   OPS (docs/FIX-STATUS.md), 2026-12-30; api/public/rightnow.js, tesla_quick.js,
   app.js (redraw), m/screens.js live(). The practice server only: made-up cars
   and drivers, and a made-up Tesla that no command leaves this machine for. The
   page's own minute is made three seconds long here (addInitScript), so that a
   refresh happens under an open form while the test looks.
   REVERSIONS: see the end of the file. */
import { app as mock } from '../mockapi.mjs';
import { setMockControl } from '../mock_tesla.mjs';
import { launchChromium } from './browser.mjs';
import { ROLES } from '../api/public/access_model.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x) ?? '').slice(0, 700)}`); } };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`; const get = async (p) => (await fetch(base + p)).json();
const WHY = 'Our key is not on this car.'; const browser = await launchChromium();
async function open({ role = null, width = 1440, phone = false, dark = false, minute = null, noKey = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light', isMobile: phone, hasTouch: phone });
  const page = await ctx.newPage(); page.setDefaultTimeout(9000); const errs = []; const sent = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('request', (r) => { if (r.method() === 'POST' && /tesla|calls|texts/.test(r.url())) sent.push([new URL(r.url()).pathname, r.postDataJSON()]); });
  if (minute) await page.addInitScript((ms) => { const every = window.setInterval; window.setInterval = (f, t, ...a) => every(f, t === 60000 ? ms : t, ...a); }, minute);
  if (noKey) await page.route('**/api/tesla/control*', async (x) => { const resp = await x.fetch(); const c = await resp.json(); Object.assign(c.cars.find((k) => k.plate === noKey), { can: false, code: 'no_key', why: WHY }); return x.fulfill({ response: resp, json: c }); });
  const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null;
  if (r) await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Test Person', email: 'test@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'optional', theme: null,
    fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: null } } }));
  const go = async () => { await page.goto(`${base}/?ui=${phone ? 'phone' : 'desktop'}#live`, { waitUntil: 'networkidle' }); await page.waitForSelector(phone ? '.lv-car' : '[data-panel="live-cars"] tbody tr'); await page.waitForTimeout(500); };
  const words = async (sel) => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  return { page, errs, sent, go, words, close: () => ctx.close() };
}
const live = await get('/api/live'); const ctl = await get('/api/tesla/control'); const L = '[data-panel="live-cars"]';
const mine = ctl.cars.filter((c) => live.some((r) => r.plate === c.plate)); const teslas = mine.filter((c) => c.can);
const rowOf = (plate) => `${L} tr:has(td:first-child:has-text("${plate}"))`; const quick = (plate) => `tesla-quick[plate="${plate}"]`;
check('the practice list holds two Teslas that take a command', teslas.length > 1 && mine.length < live.length, mine.map((c) => [c.plate, c.can]));

console.log('\n1. Call, on every car with a driver');
{
  const P = await open({ minute: 3000 }); await P.go(); const { page } = P; const withDriver = live.filter((r) => r.current_driver_name || r.current_driver).length;
  const calls = await page.locator(`${L} reach-call`).count(); const rows = await page.locator(`${L} tbody tr`).count(); check('each row with a driver has the Call element, about this list', calls > 0 && calls <= rows && (await page.locator(`${L} reach-call:not([about="live"])`).count()) === 0, [calls, rows, withDriver]);
  const a = page.locator(`${L} a.rc-call`).first(); check('the button dials', /^tel:\+?\d+$/.test(await a.getAttribute('href')), await a.getAttribute('href'));
  const drawn = await P.words('.sechd-note'); await page.evaluate((s) => { document.querySelector(s).addEventListener('click', (e) => e.preventDefault()); document.querySelector(s).click(); }, `${L} a.rc-call`);
  const field = page.locator(`${L} .rc-row [data-field="call_words"] input`); await field.waitFor(); await field.fill('Made up: the gate is shut'); let asked = 0; page.on('request', (r) => { if (/\/api\/live(\?|$)/.test(r.url())) asked += 1; });
  await page.waitForTimeout(7500); check('two refreshes later the form is still open, with what was typed', await field.inputValue().catch(() => null) === 'Made up: the gate is shut' && asked === 0, [await field.inputValue().catch(() => 'gone'), asked]);
  check('and the list says how old it is and why', /Refreshes again when you close the form/.test(await P.words('.sechd-note')) && (await P.words('.sechd-note')).startsWith(drawn.slice(0, 5)), await P.words('.sechd-note'));
  await page.locator(`${L} .rc-row [data-by]`).first().click(); await page.locator(`${L} .rc-row [data-result]`).first().click(); await page.waitForTimeout(800);
  const c = P.sent.find((x) => x[0] === '/api/calls'); check('the call is written down as one about this list, on the driver', c?.[1].about === 'live' && c[1].person_id > 0 && c[1].words === 'Made up: the gate is shut', c); check('and shown on the row', /./.test(await P.words(`${L} .rc-told`)), await P.words(L));
  await page.waitForTimeout(6000); check('with the form shut the list refreshes again by itself', asked > 0 && !/when you close/.test(await P.words('.sechd-note')), [asked, await P.words('.sechd-note')]); check('nothing was thrown', P.errs.length === 0, P.errs); await P.close();
}

console.log('\n2. Lock, Find and Cool on a Tesla');
const T0 = teslas.at(-1).plate;
{
  const P = await open({ role: 'OWN', minute: 3000, noKey: teslas[0].plate }); await P.go(); const { page } = P;
  check('three presses on it, and neither unlocking nor starting', (await page.locator(`${quick(T0)} .tq-do`).allInnerTexts()).map((x) => x.trim()).join() === 'Lock,Find,Cool' && await page.locator(`${L} :is([data-act="unlock"], [data-act="start"])`).count() === 0, await P.words(quick(T0)));
  check('a car that is no Tesla has none', await page.locator(`${L} tesla-quick`).count() === mine.length, [await page.locator(`${L} tesla-quick`).count(), mine.length]);
  const no = teslas[0]; check('a Tesla that takes no command says why, and has no button', (await P.words(quick(no.plate))).includes(WHY) && await page.locator(`${quick(no.plate)} .tq-do`).count() === 0, await P.words(quick(no.plate)));
  await page.locator(`${quick(T0)} [data-act="lock"]`).click(); await page.waitForTimeout(400); check('the press goes through the one control route, for this car alone', P.sent.length === 1 && P.sent[0][0] === '/api/tesla/commands' && P.sent[0][1].action === 'lock' && P.sent[0][1].plates.join() === T0 && P.sent[0][1].wake === true, P.sent);
  await page.waitForFunction(() => /Close/.test(document.querySelector('.tq-pane')?.innerText || '')); check('and what came of it is said under the row', (await P.words('.tq-pane')).startsWith(`${T0}:`) && /US\$0\.0/.test(await P.words('.tq-pane')), await P.words('.tq-pane'));
  await page.waitForTimeout(6500); check('the answer is still there after two refreshes', await page.locator('.tq-pane').count() === 1); await page.locator('.tq-pane [data-do="close"]').click();
  await page.locator(`${quick(T0)} [data-act="flash"]`).click(); await page.waitForSelector('.tq-pane [data-act="horn"]'); check('Find flashes the lights', P.sent.at(-1)[1].action === 'flash'); const n = P.sent.length;
  await page.locator('.tq-pane [data-act="horn"]').click(); check('the horn is loud, so it asks first and nothing is sent yet', P.sent.length === n && await page.locator('.tq-pane [data-go="horn"]').count() === 1, await P.words('.tq-pane'));
  await page.locator('.tq-pane [data-go="horn"]').click(); await page.waitForTimeout(400); check('agreed to, it is sent, and says that it was agreed to', P.sent.at(-1)[1].action === 'horn' && P.sent.at(-1)[1].agreed === true, P.sent.at(-1)); check('nothing was thrown', P.errs.length === 0, P.errs); await P.close();
}
{
  const once = async (X, label, want) => check(label, want.test(await X.words('.tq-all')) && await X.page.locator('.tq-all').count() === 1 && await X.page.locator(`tesla-quick, .tq-do`).count() === 0 && !/\bTesla\b/.test(await X.words(`${L} thead`)), [await X.words('.tq-all'), await X.page.locator('tesla-quick').count(), await X.words(`${L} thead`)]);
  const P = await open(); await P.go(); await once(P, 'nobody signed in: said once above the list, with no column and no button that cannot be used', /^Sign in to lock, find or cool a Tesla\.$/);
  await P.page.locator('.tq-all button').click(); await P.page.waitForTimeout(500); check('Sign in opens the sign-in page', /sign/i.test(P.page.url()), P.page.url()); await P.close();
  setMockControl({ on: false }); const O = await open({ role: 'OWN' }); await O.go(); await once(O, 'control switched off: the same, once', /Control is turned off/); await O.close();
  const M = await open({ role: 'OWN', width: 390, phone: true }); await M.go(); check('and on the phone', /Control is turned off/.test(await M.words('.tq-all')) && await M.page.locator('.tq-all').count() === 1 && await M.page.locator('tesla-quick').count() === 0, await M.words('.tq-all')); await M.close(); setMockControl({ on: true });
  const role = ROLES.find((r) => ![...r.caps].includes('tesla.control') && r.levels.LOC && r.levels.VEH)?.code; const V = await open({ role }); await V.go().catch(() => {}); check(`a role that may not control a Tesla (${role}) sees none of it`, await V.page.locator('tesla-quick, .tq-all').count() === 0 && !/Sign in to lock/.test(await V.words('#view')), await V.words(L)); await V.close();
}

console.log('\n3. on the phone');
for (const [width, dark] of [[360, false], [390, true]]) {
  const P = await open({ role: 'OWN', width, phone: true, dark }); await P.go(); const { page } = P; const at = `${width}${dark ? ' dark' : ''}`;
  check(`${at}: nothing is wider than the screen`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), await page.evaluate(() => document.documentElement.scrollWidth));
  const low = await page.$$eval('.lv-car :is(button, a.rc-call)', (x) => x.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5).map((e) => `${e.textContent.trim()} ${Math.round(e.getBoundingClientRect().height)}`)); check(`${at}: every button is high enough for a thumb`, low.length === 0, low.slice(0, 6));
  const before = page.url(); await page.locator(`${quick(T0)} [data-act="cool_on"]`).click(); await page.waitForTimeout(500); check(`${at}: Cool is sent, and does not open the car`, page.url() === before && P.sent.at(-1)?.[1].action === 'cool_on', [page.url(), P.sent]);
  await page.waitForFunction(() => /Close/.test(document.querySelector('.tq-pane')?.innerText || '')); check(`${at}: the answer stands under that car and fits`, await page.evaluate(() => { const b = document.querySelector('.tq-pane').getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth + 1; }));
  check(`${at}: Call is beside the driver`, await page.locator('.lv-who a.rc-call').count() > 0); check(`${at}: nothing was thrown`, P.errs.length === 0, P.errs); await P.close();
}
console.log(`\n${pass} passed, ${fail} failed`); await browser.close(); srv.close(); process.exit(fail ? 1 : 0);
/* REVERSIONS, each run 2026-12-30 with this file (or the one named) and put back:
     · app.js redraw(), `if (formOpen())` off                  section 1: the open form is gone after a refresh, and nothing says why (2)
     · data.js BUSY without `[data-hold]`                       section 2 stops: the answer of a Tesla is gone before it is read
     · rightnow.js, `page:held` not listened to                 section 1: the list does not say how old it is
     · tesla_quick.js stoppedForAll(), the signed-in line off   section 2: buttons that cannot be used
     · … the switched-off line off                              section 2: the same while control is off
     · … maySend() always true                                  section 2: a role without the right sees them
     · … the horn sent without its question                     section 2: "asks first"
     · m/screens.js, the buttons put inside the row's own link  section 3: Cool opens the car
     · server.js, `detached_at IS NULL` out of /api/live        right_now_api.test.mjs: the person of an account taken apart */

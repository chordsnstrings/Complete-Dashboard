/* BLOCK UBER CASH TRIPS, by a person's hands: the page and its to-do line on the
   practice server, whose answers here are the real routes over made-up drivers
   (mock_cash_stop.mjs).
   ─────────────────────────────────────────────────────────────────────────
   CASHSTOP (docs/FIX-STATUS.md), 2026-12-29.
   REVERSIONS: see the end of the file. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { shapeBody } from '../api/access/shape.js';
import { lookupEntry } from '../api/access/manifest.js';
import { ROLES } from '../api/public/access_model.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 900)}`); } };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const first = await (await fetch(`${base}/api/cash-stop`)).json(); // builds the made-up fleet once, before the first page asks
const browser = await launchChromium();
const open = async ({ role = null, width = 1440, ui = 'desktop' } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null;
  if (r) await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Practice Person', email: 'practice@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'optional', theme: null,
    fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: null } } }));
  if (r) await page.route(/\/api\/cash-stop/, async (x) => { if (x.request().method() !== 'GET') return x.continue(); const resp = await x.fetch(); return x.fulfill({ response: resp, json: shapeBody(await resp.json(), lookupEntry('GET', '/api/cash-stop'), lv).body }); });
  const V = ui === 'phone' ? '.m-deck.push' : '#view'; const words = async (sel = V) => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  return { page, errs, words, V, go: async (hash) => { await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(400); } };
};
const P = (k) => `[data-panel="${k}"]`;
const press = async (page, name, within, w = 700) => { await page.locator(within).first().getByRole('button', { name, exact: true }).locator('visible=true').first().click(); await page.waitForTimeout(w); };
const rowsIn = (page, k) => page.locator(`${P(k)} tbody tr:not(.g-formrow)`).count();

console.log('\n1. what the page says');
const O = await open({ role: 'OPS' }); await O.go('cash-stop'); let t = await O.words();
check('the first line counts who can still take Uber cash', /5 drivers hold more than AED 1,000 in cash and can still take Uber cash trips\./.test(t), t.slice(0, 300));
check('the four lists, each with its drivers', await rowsIn(O.page, 'cs-block-list') === 5 && await rowsIn(O.page, 'cs-look-list') === 1 && await rowsIn(O.page, 'cs-allow-list') === 1 && await rowsIn(O.page, 'cs-waits-list') === 1 && first.rows.length === 8);
check('it says that the block is set in Uber and why', /block cash trips\. Then press Blocked here\. The app cannot do it itself: Uber has not given us that access\./.test(t), t.slice(0, 900));
check('Operations reads no amount, and is told who does', /not shown to your role\. Finance and the cash desk see it/.test(t) && !/AED [\d,]+\.\d\d/.test(t) && /more than AED 1,000/.test(await O.words(P('cs-block-list'))), t.match(/AED [\d,]+\.\d\d/)?.[0]);
check('the other platform a driver takes cash on is named', /also takes cash on Bolt/.test(await O.words(P('cs-block-list'))));
check('no button to record cash for a role that may not', !/Cash received/.test(t));

console.log('\n2. one driver, then many');
const name = (await O.page.locator(`${P('cs-block-list')} tbody tr`).first().locator('a').first().innerText()).trim();
await press(O.page, 'Blocked in Uber', `${P('cs-block-list')} tbody tr`); t = await O.words();
check('one press beside the name: said, and the driver waits for the cash', t.includes(`Uber cash is marked as blocked for ${name}.`) && (await O.words(P('cs-waits-list'))).includes(name) && await rowsIn(O.page, 'cs-block-list') === 4, t.slice(0, 600));
const bar = `${P('cs-block-list')} .cs-bar`; check('nothing is ticked: the button for many does nothing', await O.page.locator(`${bar} button.primary`).isDisabled());
await O.page.locator(`${P('cs-block-list')} [data-tick]`).nth(1).check(); check('the button counts what is ticked', (await O.words(bar)).includes('Blocked in Uber: 1 driver'), await O.words(bar));
await press(O.page, 'Tick all 4', bar, 200); await press(O.page, 'Blocked in Uber: 4 drivers', bar); t = await O.words();
check('all of them with one press, and the first line moves on', /marked as blocked for 4 drivers/.test(t) && await rowsIn(O.page, 'cs-block-list') === 0 && /1 driver took cash on Uber after the block/.test(t), t.slice(0, 500));

console.log('\n3. look again, allow, by mistake');
await press(O.page, 'Checked: the block is on', P('cs-look-list')); check('looked at: it waits for the cash', await rowsIn(O.page, 'cs-look-list') === 0 && /looked at again/.test(await O.words(P('cs-waits-list'))), await O.words());
check('waiting for the cash: allowing it all the same can be said too', await O.page.locator(P('cs-waits-list')).getByRole('button', { name: 'Allowed again' }).count() >= 1);
await press(O.page, 'Allowed again', P('cs-allow-list')); t = await O.words(); check('allowed again: gone from the lists, kept under what is over', await rowsIn(O.page, 'cs-allow-list') === 0 && await rowsIn(O.page, 'cs-over-list') === 2 && /Nothing to do in Uber: nobody else holds more than AED 1,000 in cash\./.test(t), t.slice(0, 500));
await press(O.page, 'Marked by mistake', P('cs-waits-list'), 300); const form = `${P('cs-waits-list')} .g-formrow`; await press(O.page, 'Take it back', form, 300); check('a mistake asks why', /Say why, in a few words/.test(await O.words(form)), await O.words(form));
await O.page.locator(`${form} [data-field="why"] input`).fill('The other driver of that name'); await press(O.page, 'Take it back', form); t = await O.words();
check('taken back: the driver is to be blocked again, and the reason is kept', /is taken back: Uber cash is not blocked for them/.test(t) && await rowsIn(O.page, 'cs-block-list') === 1 && /The other driver of that name/.test(await O.words(P('cs-over-list'))), t.slice(0, 500));

console.log('\n4. a long list: ticked, sorted, folded');
const S = await open(); const sent = []; const long = { ...first, rows: Array.from({ length: 30 }, (_, i) => ({ person_id: 500 + i, name: `Long List ${String((i * 7) % 30).padStart(2, '0')}`, fleet_id: 'egari', other: i ? null : { fleet_id: 'ecosine', last: first.today }, held: 1100 + i, since: first.today, last_cash_day: first.today, also: [], last_hand_in: null, state: 'block', after: null, stop: null })) };
await S.page.route(/\/api\/cash-stop/, async (x) => { if (x.request().method() === 'GET') return x.fulfill({ json: long }); sent.push(x.request().postDataJSON()); return x.fulfill({ status: 409, json: { ok: false, error: 'conflict', detail: 'Somebody else said just now that Uber cash is blocked for this driver.' } }); });
await S.go('cash-stop'); const LB = P('cs-block-list'); const visible = () => S.page.locator(`${LB} tbody tr:not([hidden])`).count(); const ticked = () => S.page.locator(`${LB} [data-tick]:checked`).evaluateAll((l) => l.map((c) => c.dataset.tick).sort().join());
check('the other fleet where they took Uber cash is named too', /Egari and Ecosine, last on /.test(await S.words(`${LB} tbody tr`)), await S.words(`${LB} tbody tr`));
check('30 drivers: 25 are shown, the rest one press away', await visible() === 25, await visible());
await S.page.locator(`${LB} [data-tick="500"]`).check(); await S.page.locator(`${LB} [data-tick="503"]`).check(); await S.page.locator(`${LB} thead button[data-sk="name"]`).click(); await S.page.waitForTimeout(200);
check('sorted: the ticks are where they were, by driver', await ticked() === '500,503' && /Blocked in Uber: 2 drivers/.test(await S.words(`${LB} .cs-bar`)), await ticked());
check('sorted: still 25, and the button opens the rest', await visible() === 25 && await S.page.locator(`${LB} .foldbtn`).click().then(visible) === 30, await visible());
await S.page.locator(`${LB} thead button[data-sk="tick"]`).count().then((c) => check('the ticks themselves are nothing to sort by', c === 0));
await S.page.locator('.cs-who').getByRole('button', { name: 'Haseeb' }).click(); await S.page.locator(`${LB} [data-tick="503"]`).uncheck(); await S.page.locator(`${LB} .cs-bar button.primary`).click(); await S.page.waitForTimeout(400);
check('what is sent is what is ticked, and a refusal is said', sent.length === 1 && sent[0].person_ids.join() === '500' && /Somebody else said just now/.test(await S.words(LB)) && await ticked() === '500', [sent, await ticked()]);

console.log('\n5. other readers');
const C = await open({ role: 'CLK' }); await C.go('cash-stop'); t = await C.words();
check('the cash desk sees the amount and records the cash, and blocks nobody', /AED [\d,]+\.\d\d/.test(await C.words(P('cs-block-list'))) && /Your role reads this list/.test(t) && !(await C.page.locator('#view button', { hasText: /^Blocked in Uber|Tick all|Marked by mistake/ }).count()), t.slice(0, 500));
await C.page.locator(P('cs-waits-list')).getByRole('link', { name: 'Cash received' }).first().click(); await C.page.waitForTimeout(500); check('“Cash received” opens the hand-in with the driver and the amount', /#deposits\/p\d+\/[\d.]+/.test(C.page.url()), C.page.url());
const U = await open(); await U.go('cash-stop'); await press(U.page, 'Blocked in Uber', `${P('cs-block-list')} tbody tr`, 400); check('nobody signed in: it asks who is doing this, and saves nothing', /Say first who is doing this/.test(await U.words(P('cs-block-list'))) && await rowsIn(U.page, 'cs-block-list') === 1);
await press(U.page, 'Haseeb', '.cs-who', 200); await press(U.page, 'Blocked in Uber', `${P('cs-block-list')} tbody tr`); check('with a name it is saved', /Uber cash is marked as blocked for/.test(await U.words()));

console.log('\n6. on a phone');
const M = await open({ role: 'OPS', width: 390, ui: 'phone' }); await M.go('cash-stop'); await M.page.waitForSelector(M.V, { timeout: 8000 }).catch(() => {}); t = await M.words();
const small = await M.page.evaluate((v) => { const out = []; if (document.documentElement.scrollWidth > innerWidth) out.push(`page ${document.documentElement.scrollWidth}`); for (const e of document.querySelectorAll(`${v} :is(button,input,select)`)) { const b = (e.closest('label') || e).getBoundingClientRect(); if (b.width && b.height && b.height < 40) out.push(`${e.innerText || e.type} ${Math.round(b.height)}`); } return out; }, M.V);
check('it fits, and every button is big enough for a thumb', /Blocked, waiting for the cash/.test(t) && !small.length, small.length ? small : t.slice(0, 300));
check('nothing was thrown by any of them', [O, C, U, M, S].every((p) => p.errs.length === 0), [O, C, U, M, S].map((p) => p.errs));

await browser.close(); srv.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

/* ── REVERSIONS, each run against a copy of the tree on 2026-12-29 ─────────────
    1. the buttons drawn for every role                    → section 5, the cash desk blocks nobody
    2. nobody asked who is doing it                        → section 5, nobody signed in
    3. the amount that is not shown left without a word    → section 1
    4. the ticks not drawn again after a sort (three drivers were saved as blocked
       with one box ticked on the screen)                  → section 4
    5. the Tick column with a sort of its own              → section 4
    6. foldRows (ui.js) keeping the rows of before a sort  → section 4, still 25
    7. no "Allowed again" while the cash is waited for     → section 3 */

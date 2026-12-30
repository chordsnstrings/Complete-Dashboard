/* CASH OPERATIONS TAKES, ACCEPTED BY ACCOUNTS, by the hands of the people who do
   it: the Operations manager on their own page and on a driver's row, the cash desk
   on Cash hand-in, on a desk and on a phone. The answers are the real routes over a
   database in memory (test/mount.mjs), cut for each role as the server cuts them.
   ─────────────────────────────────────────────────────────────────────────
   OPS (docs/FIX-STATUS.md), 2026-12-30. The rules of money are in
   test/cash_taken.test.mjs; here it is that a person can do the work and that no
   page says more, or less, than it should. Made-up drivers only.
   REVERSIONS: see the end of the file. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { app as mock } from '../mockapi.mjs';
import { launchChromium, pressed } from './browser.mjs';
import { shapeBody } from '../api/access/shape.js';
import { lookupEntry } from '../api/access/manifest.js';
import { ROLES } from '../api/public/access_model.js';
import { dubaiIso } from '../src/util.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x))?.slice(0, 900)}`); } };
const today = dubaiIso(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const db = new PGlite(); await applySchema(db); const q = async (t, v = []) => (await db.query(t, v)).rows;
const { port, server } = await mountAll(db, { pre: (app) => app.use((req, _res, next) => { const e = req.get('x-test-user'); if (e) req.fm = { kind: 'user', user: { id: 1, email: e } }; next(); }) });
const NAMES = ['Aldo Testman', 'Berta Testman', 'Carlo Testman', 'Dina Testman', 'Emil Testman', 'Farah Testman', 'Gina Testman', 'Hugo Testman', 'Ines Testman', 'Jonas Testman'];
for (const [k, name] of NAMES.entries()) {
  const id = k + 1; await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [id, name]); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', $1, $2, 'human')`, [`u-${id}`, id]);
  await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, fleet_id) VALUES ('uber', $1, 'ecosine')`, [`u-${id}`]);
  await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, distance_km, status, payment_type, price) VALUES ('uber', $1, 'ecosine', 'T00001', $2, $3, $4, 10, 'completed', 'cash', $5)`, [`T-${id}`, `u-${id}`, name, `${plus(today, -2)}T10:00:00+04:00`, [1400, 1200, 300, 250, 200, 150, 140, 130, 120, 110][k]]);
}
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`; const browser = await launchChromium(); const errs = []; const bad = [];
/* /api/history too: the practice server dates its answer anew each time, and a page read twice then draws itself again for ever. */
const REAL = /\/api\/(cash\/|history|cash-stop|picture\/cash|people\/|money\/cash-held|money\/where|ledger\/|driver\/money-statement|settlement\/cash|leavers)/;
const mailOf = (role) => `${role.toLowerCase()}@example.test`;
const open = async ({ role = null, as = null, width = 1440, ui = 'desktop' } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: ui === 'phone' ? 800 : 1000 }, ...(ui === 'phone' ? { isMobile: true, hasTouch: true } : {}), reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(`${role} ${page.url().split('#')[1]}: ${e.message}`));
  const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null; const mail = role ? as || mailOf(role) : null;
  if (r) await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Practice Person', email: mail, prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'optional', theme: null, fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], stepupFresh: true, access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: null } } }));
  await page.route(REAL, async (x) => { const u = new URL(x.request().url()); const resp = await x.fetch({ url: `http://127.0.0.1:${port}${u.pathname}${u.search}`, headers: { ...x.request().headers(), ...(mail ? { 'x-test-user': mail } : {}) } }); if (resp.status() >= 500) bad.push(`${resp.status()} ${u.pathname} ${(await resp.text()).slice(0, 200)}`);
    const e = r && x.request().method() === 'GET' && resp.ok() && /json/.test(resp.headers()['content-type'] || '') ? lookupEntry('GET', u.pathname) : null; return e ? x.fulfill({ response: resp, json: shapeBody(await resp.json(), e, lv).body }) : x.fulfill({ response: resp }); });
  const V = ui === 'phone' ? '.m-deck.push' : '#view'; const words = async (sel = V) => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const until = async (sel, re) => { for (let i = 0; i < 50; i += 1) { if (re.test(await words(sel))) return true; await page.waitForTimeout(120); } return false; };
  const press = async (scope, name) => { await page.locator(scope).getByRole('button', { name, exact: true }).locator('visible=true').first().click({ timeout: 8000 }); await page.waitForTimeout(300); };
  return { page, words, until, press, V, close: () => ctx.close(), go: async (hash) => { await page.goto('about:blank'); await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(400); } };
};
const P = (k) => `[data-panel="${k}"]`; const box = (k) => `[data-field="${k}"] :is(input:not(.tl-i),select,textarea)`;
const png = { name: 'paper.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };
const entries = async (id) => (await q(`SELECT count(*)::int AS n FROM driver_ledger WHERE person_id = $1`, [id]))[0].n; const FORM = P('cash-taken'); const LIST = P('cash-taken-list'); const WAIT = P('cash-taken-waits');
const small = (S, sel) => S.page.evaluate((s) => { const out = []; if (document.documentElement.scrollWidth > innerWidth) out.push(`page ${document.documentElement.scrollWidth}`); for (const h of document.querySelectorAll(s)) for (const e of h.querySelectorAll('*')) { if (!e.getClientRects().length || (e.closest('.tcards thead') && getComputedStyle(e.closest('thead')).position === 'absolute')) continue; const b = e.getBoundingClientRect(); if (b.right > innerWidth + 1) out.push(`wide ${e.tagName}.${e.className}`); if (e.matches('button,.btn,select,input:not([type=checkbox]):not([type=file])') && b.height < 43) out.push(`low ${e.textContent.trim().slice(0, 20) || e.tagName} ${Math.round(b.height)}`); } return [...new Set(out)].slice(0, 6); }, sel);

console.log('\n1. Operations takes cash on their own page');
const O = await open({ role: 'OPS' }); await O.go('cash-taken'); let t = await O.words();
check('nothing taken yet is said, and the form is there', /Nothing waits for Accounts\./.test(t) && /You have taken no cash in the last 30 days/.test(t) && await O.page.locator(`${FORM} ${box('amount')}`).count() === 1, t.slice(0, 400));
await O.press(FORM, 'Check it'); check('what is missing is said', /Choose the driver\. Type the amount, with at most two decimals\. Add the picture, or say why there is none\./.test(await O.words(FORM)), await O.words(FORM));
const pick = O.page.locator(`${FORM} [data-field="person_id"] .tl-i`); await pick.click(); await pick.fill('ber'); await O.page.waitForTimeout(200); await pick.press('Enter'); await O.page.fill(`${FORM} ${box('amount')}`, '500.5'); await O.page.keyboard.press('Tab'); await O.page.setInputFiles(`${FORM} ${box('proof')}`, png);
check('three letters choose the driver; with the picture it checks itself and Save says how much and from whom', await O.until(FORM, /Save AED 500\.50 from Berta Testman/) && /AED 500\.50 taken from Berta Testman on .* waits for Accounts\. It counts for the driver when Accounts accepts it\./.test(await O.words(FORM)), await O.words(FORM));
check('nothing is kept before Save', (await q(`SELECT count(*)::int AS n FROM ledger_ask`))[0].n === 0); await O.press(FORM, 'Save AED 500.50 from Berta Testman'); await O.until(LIST, /AED 500\.50/); t = await O.words();
check('one press: said, and on their list with its state', /AED 500\.50 from 1 driver waits for Accounts\./.test(t) && /Berta Testman/.test(await O.words(LIST)) && /Waits for Accounts/.test(await O.words(LIST)), t.slice(-500));
check('no balance of the driver anywhere', !/1,200|holds at most|699\.50/.test(t), t.match(/.{40}(1,200|holds at most|699\.50).{40}/)?.[0]);
const pic = await O.page.locator(`${LIST} a`, { hasText: 'Open' }).getAttribute('href'); check('their picture opens through their own door', /^\/api\/picture\/cash\/[0-9a-f]{64}$/.test(pic), pic);
await O.go('cash-taken/p5'); check('opened from a link the driver is chosen already', await O.page.locator(`${FORM} ${box('person_id')}`).inputValue() === '5');

console.log('\n2. and beside a driver who holds too much');
await O.go('cash-stop'); const ROW = `${P('cs-block-list')} tbody tr:has-text("Aldo Testman")`; await O.page.locator(ROW).getByRole('button', { name: 'Cash taken' }).click(); const UNDER = `${P('cs-block-list')} .g-formrow`;
check('the form opens under the row and does not ask for the driver again', /Cash taken from Aldo Testman/.test(await O.words(UNDER)) && await O.page.locator(`${UNDER} [data-field="person_id"]`).count() === 0, await O.words(UNDER));
await O.page.fill(`${UNDER} ${box('amount')}`, '600'); await O.page.fill(`${UNDER} ${box('no-proof')}`, 'No paper was at hand'); await O.until(UNDER, /Save AED 600\.00 from Aldo Testman/); await O.press(UNDER, 'Save AED 600.00 from Aldo Testman'); await O.until(ROW, /taken by Operations/);
check('the driver is still to be blocked, and the row says that cash was taken, without an amount for Operations', /Cash taken by Operations, waits for Accounts/.test(await O.words(ROW)) && /Blocked in Uber/.test(await O.words(ROW)) && !/AED 600/.test(await O.words(ROW)), await O.words(ROW));

console.log('\n3. Accounts accepts, on Cash hand-in');
const F = await open({ role: 'CLK' }); await F.go('deposits'); t = await F.words(WAIT);
check('the panel is there, with who took it, when and the proof', /Cash taken by Operations, waits for you/.test(t) && /ops@example\.test/.test(t) && /No paper was at hand/.test(t) && /AED 600\.00/.test(t) && /AED 500\.50/.test(t), t);
check('it stands above the form that records', await F.page.evaluate(() => Boolean(document.querySelector('[data-panel="cash-taken-waits"]').compareDocumentPosition(document.querySelector('[data-panel="deposits"]')) & 4)));
const HELD = (name) => `${P('deposit-list')} tbody tr:has-text("${name}")`; check('beside what the driver holds it is said, and the figure is the same', /AED 1,400\.00 AED 600\.00 taken by Operations, waits for Accounts/.test(await F.words(HELD('Aldo'))), await F.words(HELD('Aldo')));
await F.press(WAIT, 'Tick all 2'); check('the total stands on the button', await F.page.locator(WAIT).getByRole('button', { name: 'Accept 2 hand-ins, AED 1,100.50' }).count() === 1, await F.words(WAIT));
await F.page.locator(`${WAIT} [data-tick]`).nth(0).uncheck(); check('…of what is ticked', /Accept AED (600\.00|500\.50)/.test(await F.words(`${WAIT} .cs-bar`)), await F.words(`${WAIT} .cs-bar`)); await F.press(WAIT, 'Tick all 2');
await F.press(WAIT, 'Accept 2 hand-ins, AED 1,100.50'); await F.until(WAIT, /Nothing waits now/); t = await F.words(WAIT);
check('one press accepts them, with a receipt for each', await entries(1) === 1 && await entries(2) === 1 && (await F.page.locator(`${WAIT} a[href*="cash-day/receipt/"]`).count()) === 2 && /AED 1,100\.50/.test(t), t);
await F.until(HELD('Aldo'), /AED 800\.00/); check('and the list under it counts again', /AED 800\.00/.test(await F.words(HELD('Aldo'))) && !/taken by Operations/.test(await F.words(HELD('Aldo'))) && /AED 699\.50/.test(await F.words(HELD('Berta'))), await F.words(HELD('Aldo')));
await F.page.waitForTimeout(1200); check('…and what was accepted, with its receipts, is still there a second later', (await F.page.locator(`${WAIT} a[href*="cash-day/receipt/"]`).count()) === 2);
check('nobody was asked for a name: the person is signed in', await F.page.locator(`${WAIT} [data-by]`).count() === 0);

console.log('\n4. sent back, and recorded again');
const take = async (person_id, amount, user = 'ops@example.test') => (await (await fetch(`http://127.0.0.1:${port}/api/cash/taken`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': user }, body: JSON.stringify({ person_id, amount, no_proof_why: 'made up', dry_run: false }) })).json()).id;
await take(3, 300); await take(4, 400); await F.go('deposits'); const W3 = `${WAIT} tbody tr:has-text("Carlo")`; await F.page.locator(W3).getByRole('button', { name: 'Send back' }).click(); const U3 = `${WAIT} .g-formrow`; await F.press(U3, 'Send it back'); check('a reason is asked for', /Say why, in a few words/.test(await F.words(U3)));
await F.page.fill(`${U3} ${box('why')}`, 'Only 280 in the envelope'); await F.press(U3, 'Send it back'); await F.until(WAIT, /Sent back to/); check('sent back: said, and it waits no more', /Sent back to ops@example\.test: AED 300\.00 of Carlo Testman/.test(await F.words(WAIT)) && await F.page.locator(W3).count() === 0 && await entries(3) === 0, await F.words(WAIT));
await F.press(WAIT, 'Accept'); await F.until(WAIT, /look/); t = await F.words(WAIT); check('more than the driver holds: asked first, and nothing is accepted', /AED 150\.00 more than the AED 250\.00 this driver holds at most/.test(t) && await entries(4) === 0 && await F.page.locator(`${WAIT} .ct-says`).getByRole('button', { name: 'Accept AED 400.00' }).isDisabled(), t);
await F.page.locator(`${WAIT} .cx-doubts input`).check(); await F.page.locator(`${WAIT} .ct-says`).getByRole('button', { name: 'Accept AED 400.00' }).click(); await F.until(WAIT, /Nothing waits now/); check('…and accepted when it is ticked as right', await entries(4) === 1);
await O.go('cash-taken'); t = await O.words(); check('Operations reads first that it came back, and why', /Accounts sent back 1 hand-in\. Read why, and record it again\./.test(t) && /Only 280 in the envelope/.test(await O.words(`${LIST} tbody tr`)), t.slice(0, 300));
await O.press(LIST, 'Record it again'); await O.page.waitForTimeout(300); check('“Record it again” fills the form with that driver and the cursor in the amount', await O.page.locator(`${FORM} ${box('person_id')}`).inputValue() === '3' && await O.page.locator(`${FORM} ${box('amount')}`).inputValue() === '300.00' && await O.page.evaluate(() => document.activeElement?.closest('[data-field]')?.dataset.field) === 'amount');
await O.page.fill(`${FORM} ${box('amount')}`, '280'); await O.page.fill(`${FORM} ${box('no-proof')}`, 'As before'); await O.until(FORM, /Save AED 280\.00 from Carlo/); await O.press(FORM, 'Save AED 280.00 from Carlo Testman'); await O.until(LIST, /AED 280\.00/); check('recorded again: nothing is left to do', /AED 280\.00 from 1 driver waits for Accounts/.test(await O.words()), (await O.words()).slice(0, 300));
await O.page.locator(`${LIST} tbody tr:has-text("AED 280.00")`).getByRole('button', { name: 'Take it back' }).click(); await O.page.fill(`${LIST} .g-formrow ${box('why')}`, 'Another driver'); await O.press(`${LIST} .g-formrow`, 'Take it back'); await O.until(LIST, /Another driver/); check('they can take back what is open, with a reason', /Taken back/.test(await O.words(LIST)) && await O.page.locator(LIST).getByRole('button', { name: 'Take it back' }).count() === 0, await O.words(LIST));

console.log('\n5. who may, and nobody signed in');
await take(6, 60, 'own@example.test'); const W = await open({ role: 'OWN' }); await W.go('deposits'); t = await W.words(WAIT); check('who took it is offered no Accept', /you took it, so somebody else accepts it/.test(t) && await W.page.locator(WAIT).getByRole('button', { name: /^Accept/ }).count() === 0, t); await W.close();
const M = await open({ role: 'MGT' }); await M.go('deposits'); t = await M.words(WAIT); check('management reads that it waits for Accounts, without a button', /Cash taken by Operations, waits for Accounts/.test(t) && await M.page.locator(`${WAIT} button.g-act`).count() === 0, t); await M.close();
await F.go('cash-taken'); check('the cash desk is not given the page of Operations', !(await F.page.locator(FORM).count()) && /Operations manager/.test(await F.page.locator('body').innerText()), (await F.words()).slice(0, 300)); await F.close();
const N = await open(); await N.go('deposits'); await N.press(WAIT, 'Accept'); check('nobody signed in: it asks who accepts, and accepts nothing', /Say first who accepts it/.test(await N.words(WAIT)) && await entries(6) === 0, await N.words(WAIT));
await take(7, 70, ''); /* no account: by nobody */ await fetch(`http://127.0.0.1:${port}/api/cash/taken`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person_id: 7, amount: 70, by: 'ahsan', no_proof_why: 'made up', dry_run: false }) });
await N.go('deposits'); const W7 = `${WAIT} tbody tr:has-text("Gina")`; await N.press(WAIT, 'Ahsan'); await N.page.locator(W7).getByRole('button', { name: 'Accept' }).click(); await N.until(WAIT, /You took/); check('by the name of who took it: refused in words', /You took the AED 70\.00 of Gina Testman yourself, so somebody else must accept it/.test(await N.words(WAIT)) && await entries(7) === 0, await N.words(WAIT));
await N.press(WAIT, 'Haseeb'); await N.page.locator(W7).getByRole('button', { name: 'Accept' }).click(); for (let i = 0; i < 30 && !(await entries(7)); i += 1) await N.page.waitForTimeout(150); check('with another name it is accepted', await entries(7) === 1);
await N.go('cash-taken'); check('nobody signed in: everybody’s are listed, with who took them', /What Operations took/.test(await N.words()) && /by Ahsan/.test(await N.words(LIST)), (await N.words(LIST)).slice(0, 300));

console.log('\n6. typed at the desk all the same, and what other pages say');
await take(8, 80); await N.go('deposits/p8/80'); const E = P('deposits'); await N.page.locator(E).locator('[data-by="haseeb"], .depchip', { hasText: 'Haseeb' }).first().click(); await N.page.locator(`${E} input[type=file]`).setInputFiles(png); await N.page.locator(`${E} input[placeholder="What it was for"]`).fill('In the evening'); await N.press(E, 'Preview'); await N.until(E, /waits for Accounts\. If/);
check('the single form says that it waits above, and does not say that it is saved', /Hugo Testman: AED 80\.00 taken by .*waits for Accounts\. If this is that cash, accept it at the top of Cash hand-in/.test(await N.words(E)) && !/already has this entry/.test(await N.words(E)), await N.words(E));
await N.go('cash-day'); check('Cash of one day says it on the driver’s row', /AED 80\.00 taken by Operations, waits for Accounts/.test(await N.words('.cx-row[data-pid="8"]')), await N.words('.cx-row[data-pid="8"]'));
await N.go('where'); check('Where the money is says it', /AED 80\.00 taken by Operations, waits for Accounts/.test(await N.words()), (await N.words()).slice(0, 200));
await N.go('settlement/cash'); check('Cash held by drivers says it', /AED 80\.00 taken by Operations, waits for Accounts/.test(await N.words()), (await N.words()).slice(0, 200));

console.log('\n7. on a phone');
await take(9, '90.25'); await take(10, 100); const A = await open({ role: 'FIN', ui: 'phone', width: 360 }); await A.go('deposits'); await A.until(A.V, /waits for you/); t = await A.words();
check('Accounts: the panel is the first thing on the screen', /^Cash taken by Operations, waits for you/.test(t), t.slice(0, 200)); check('it fits 360 px and every button is big enough for a thumb', !(await small(A, '.ct-phone')).length, await small(A, '.ct-phone'));
check('the list to collect from says it too', /AED 90\.25 taken by Operations, waits for Accounts/.test(await A.words('.m-collectcard')), await A.words('.m-collectcard'));
if (process.env.SHOTS) await A.page.screenshot({ path: `${process.env.SHOTS}/c_phone_accounts.png` });
await A.press('.ct-phone', 'Tick all 4'); const go = await A.page.locator('.ct-phone .cs-bar .primary').innerText(); check('several at once there too', /Accept 4 hand-ins, AED 330\.25/i.test(go), go); await A.page.locator('.ct-phone .cs-bar .primary').click(); await A.until('.ct-phone', /Nothing waits now/); check('…with one press', await entries(9) === 1 && await entries(10) === 1 && await entries(8) === 1, await A.words('.ct-phone')); await A.close();
const H = await open({ role: 'OPS', ui: 'phone', width: 360 }); await H.go('cash-taken'); await H.until(H.V, /Take cash from a driver/); check('Operations: the form is in the phone’s own frame, and fits', /Take cash from a driver/.test(await H.words()) && !(await small(H, H.V)).length, await small(H, H.V)); if (process.env.SHOTS) await H.page.screenshot({ path: `${process.env.SHOTS}/c_phone_ops.png` });
await H.page.fill(`${FORM} ${box('amount')}`, '15'); const hp = H.page.locator(`${FORM} [data-field="person_id"] .tl-i`); await hp.click(); await hp.fill('jon'); await H.page.waitForTimeout(200); await H.page.locator('.tl-l [data-k]', { hasText: 'Jonas' }).first().click(); await H.page.fill(`${FORM} ${box('no-proof')}`, 'made up'); await H.until(FORM, /Save AED 15\.00/i); await H.page.locator(FORM).getByRole('button', { name: /^Save AED 15\.00 from Jonas/i }).click(); await H.until(LIST, /AED 15\.00/); check('and a hand-in is recorded with a thumb', /AED 15\.00/.test(await H.words(LIST)), await H.words(LIST));
await H.go('cash-stop'); await H.until(H.V, /Block in Uber/); await H.close(); await O.close(); await N.close();
check('no page threw and no answer was a server error', !errs.length && !bad.length, [errs, bad]);

await browser.close(); srv.close(); server?.close?.(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

/* REVERSIONS, each run on 2026-12-30, each failed as named, then put back:
     deposits.js, draw() after a save reading this browser's copy first → "still
       there a second later": the page began again and the receipts were gone;
     cashtaken.js, `mine` always false → "who took it is offered no Accept";
     deposits.js, takenHtml() off the row → "beside what the driver holds";
     entry_form.js, `duplicate.waits` → "the single form says that it waits above".
   Taken out and nothing failed: the phone's own rules already give every button
   here 44 px, so .ct-phone only hides an empty panel. */

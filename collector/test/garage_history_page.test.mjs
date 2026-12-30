/* GARAGE › OLD RECORDS, WALKED BY A PERSON'S HANDS over the real routes.
   ─────────────────────────────────────────────────────────────────────────
   api/public/garagehistory.js and api/garage_history_routes.js together, in a
   browser: a file is chosen, its columns confirmed, the payment and the revised
   copy named, a wrong total refused, the right one loaded; the log follows,
   with the two rows that are one job ticked; and the load is undone. Made-up
   sheets only (garage_history_sheets.mjs).

   REVERSIONS (each run 2026-12-25, failed as named, then put back; 19 passed
   with everything in place):
     garagehistory.js, the ticked rows not sent → the count stays at seven, two
       failed, and the suite stops at section 3;
     garagehistory.js, the undated day not asked → 18 passed, 1 failed;
     garage_bits.js, the "old record" mark out → 18 passed, 1 failed;
     garagehistory.js, the form drawn for every role → 18 passed, 1 failed. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { DOCS, LINES, LOG, book, csv } from './garage_history_sheets.mjs';
import { ROLES } from '../api/public/access_model.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  \u2713 ${n}`)) : (fail++, console.log(`  \u2717 ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows);
await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10001','ecosine','Make','Model',2023,'MADEUPVIN1'), ('T10002','egari','Make','Model',2023,'MADEUPVIN2')`);
const real = await mountAll(pg, {}); const api = `http://127.0.0.1:${real.port}`;
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium();
const open = async ({ width = 1440, role = null } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null;
  if (r) await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Test Person', email: 'test@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'enforce',
    fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: null } } }));
  await page.route(/\/api\/garage\/(history|visits|visit|costs|garages|repeats)/, async (x) => { const u = new URL(x.request().url()); await x.fulfill({ response: await x.fetch({ url: `${api}${u.pathname}${u.search}` }) }); });
  const words = async (sel = '#view') => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  return { page, errs, words, go: async (h) => { await page.goto(`${base}/?ui=desktop#${h}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(400); }, close: () => ctx.close() };
};
const P = await open(); const { page, words, go } = P;
const box = (k) => `.g-form [data-field="${k}"] :is(input:not(.tl-i),select,textarea)`;
const press = async (name) => { await page.getByRole('button', { name, exact: true }).first().click(); await page.waitForTimeout(800); };
const send = async (name, buffer) => { await page.setInputFiles(box('file'), { name, mimeType: 'application/octet-stream', buffer }); await page.waitForTimeout(800); };

console.log('\u00a71 nothing loaded, and the file');
await go('garage/history');
check('before a load it says what is missing from every total', /past is not loaded yet, so its costs .* are missing/.test(await words()), (await words()).slice(0, 500));
await page.locator('.g-form [data-by="ahsan"]').first().click();
await send('made-up-audit.xlsx', await book([['Summary', [['Audit', 'made up']]], ['Documents', DOCS], ['Lines', LINES]]));
await page.selectOption(box('sheet'), 'Documents'); await page.waitForTimeout(800);
check('the file\u2019s own first lines stand beside the guess at its columns', /R0001/.test(await words('.g-form')) && await page.locator(box('col-total')).inputValue() === '6' && await page.locator(box('col-plate')).inputValue() === '4');
await page.fill(box('payments'), 'R0004'); await page.fill(box('replaced'), 'R0005 > R0006'); await page.selectOption(box('lines-sheet'), 'Lines'); await page.waitForTimeout(700);
await press('Read the file');
const read = await words('.g-form .stmt');
check('what it comes to, and each rule\u2019s part of what was left out', /Documents in the file 11/.test(read) && /undated copy of a dated invoice \u22121/.test(read) && /Invoices 7/.test(read) && /AED 2,286\.03/.test(read), read);

console.log('\u00a72 the count and the total decide');
await page.fill(box('stated_count'), '7'); await page.fill(box('stated_total'), '2300'); await press('See what it will do');
check('an invoice with no date asks for its day first', /Choose the day/.test(await words('.g-form .c-check')), await words('.g-form .c-check'));
await page.fill(box('undated_day'), '2026-02-01'); await press('See what it will do');
check('a wrong total is refused and says how far apart', /AED 13\.97 apart/.test(await words('.g-form .c-check')) && !(await page.getByRole('button', { name: 'Load the invoices' }).isVisible().catch(() => false)), await words('.g-form .c-check'));
await page.fill(box('stated_total'), '2,286.03'); await press('See what it will do');
check('the right one says what it will do before it does it', /7 invoices become 6 garage visits/.test(await words('.g-form .c-check')) && (await q('SELECT count(*)::int AS n FROM garage_visit'))[0].n === 0, await words('.g-form .c-check'));
await press('Load the invoices'); await page.waitForTimeout(600);
check('then it is loaded, and the page says so', /7 old invoices, AED 2,286\.03/.test(await words()) && (await q('SELECT count(*)::int AS n FROM garage_visit'))[0].n === 6, (await words()).slice(0, 500));
await go('garage/visits/history');
check('each visit is marked as an old record wherever it is listed', (await page.locator('#view tbody .th-soft', { hasText: 'old record' }).count()) === 6, (await words()).slice(0, 700));
check('a car no invoice names is not a link to a car', /no car named/.test(await words()) && !(await page.locator('#view a[href*="NO%20CAR"]').count()));

console.log('\u00a73 the log');
await go('garage/history'); await page.locator('.g-form [data-by="ahsan"]').first().click();
await send('log.csv', csv(LOG)); await press('Read the file');
check('the two pairs that look like one job are asked about, not decided', (await page.locator('.g-ticks input').count()) === 2 && /Jobs 7/.test(await words('.g-form .stmt')), await words('.g-form'));
await page.locator('.g-ticks input').first().check(); await page.waitForTimeout(900);
check('ticking one takes it out of the count', /Jobs 6/.test(await words('.g-form .stmt')) && await page.locator('.g-ticks input').first().isChecked(), await words('.g-form .stmt'));
await page.fill(box('stated_count'), '6'); await page.fill(box('stated_total'), '1235'); await page.fill(box('undated_day'), '2025-10-31'); await press('See what it will do');
check('it says no cost changes', /no cost changes/.test(await words('.g-form .c-check')), await words('.g-form .c-check'));
await press('Load the log'); await page.waitForTimeout(600);
check('both are in, and there is nothing left to load', /7 old invoices.*6 jobs from the team/.test(await words()) && !(await page.locator(box('file')).count()), (await words()).slice(0, 500));
const [{ id }] = await q(`SELECT id FROM garage_visit WHERE import_ref LIKE 'R0001%'`); await go(`garage-visit/${id}`);
check('an old visit says where it comes from, and what the log says beside its bill', /An old record, loaded from the old invoices/.test(await words()) && /AED 105\.00 approved/.test(await words()) && /Not counted as a cost/.test(await words()), (await words()).slice(0, 900));

console.log('\u00a74 taken back');
await go('garage/history'); await page.locator('button[data-undo]').first().click(); await page.waitForTimeout(300);
await page.locator('.g-formrow [data-by="ahsan"]').first().click(); await page.locator('.g-formrow input').first().fill('Wrong tab'); await press('Undo the whole load'); await page.waitForTimeout(500);
check('a load is undone whole, with its reason on the page', /Undone/.test(await words()) && /Wrong tab/.test(await words()) && (await q('SELECT count(*)::int AS n FROM garage_visit WHERE voided_at IS NULL'))[0].n === 6, (await words()).slice(0, 600));
check('nothing was thrown', P.errs.length === 0, P.errs); await P.close();

console.log('\u00a75 who may, and a phone');
const F = await open({ role: 'FIN' }); await F.go('garage/history');
check('a role that reads the costs and may not enter them sees the loads and no form', /old invoices/.test(await F.words()) && !(await F.page.locator('.g-form, [data-undo]').count()), (await F.words()).slice(0, 400)); await F.close();
const D = await open({ role: 'DSP' }); await D.go('garage/history');
check('a role without garage costs is told why it sees none', !/2,286/.test(await D.words()) && !(await D.page.locator('.g-form').count()) && /cost/i.test(await D.words()), (await D.words()).slice(0, 400)); await D.close();
const S = await open({ width: 390 }); await S.go('garage/history');
check('at a phone\u2019s width nothing runs off the side', await S.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && S.errs.length === 0); await S.close();
await browser.close(); srv.close(); await real.close?.(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

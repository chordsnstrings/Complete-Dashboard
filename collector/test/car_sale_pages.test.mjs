/* A CAR IS SOLD, IN THE BROWSER, against the REAL routes (api/car_routes.js,
   api/car_sales.js, api/cost_statement.js) over the real schema: Record > Car
   file, Cars sold, the Income Statement, What is missing and the car's own
   page. docs/MASTER-PLAN.md Stage 10. The arithmetic is test/car_sales.test.mjs.
   Only the frame round the page is the made-up one of mockapi.mjs, and section
   6 sets that one's shape beside the real answer's. Made-up cars only.

   TAKEN OUT, TO SEE THIS FAIL (2026-12-25), each put back after:
     car_ui.js endForm, the words of sync()         → "it asks who bought it";
     car_ui.js endForm, `corrects` not sent        → the save is refused and the
       suite stops at section 5;
     recordcar.js, the sales out of the waiting list → "it waits on Record";
     income.js, `car_sales` out of OPS and the sign → "the line has its name";
     carssold.js, the join panel's own total        → "the total is the line";
     missing.js, 'sale_waits' out of recordHref     → "Approve it leads there";
     carssold.js, no line for an early bill (2026-12-27) → "a line of its own". */
import { app as mock } from '../mockapi.mjs';
import { launchChromium, pressed } from './browser.mjs';
import { company, counter, M, E, plus, today } from './company_money_world.mjs';
import { monthName } from '../api/period_lock.js';

const { check, done } = counter(); const w = await company(); const { q } = w;
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium(); const errs = []; const bad = [];
const CLASSES = ['ID', 'CT', 'EARN', 'COND', 'ACCUSE', 'REV', 'BK', 'LOC', 'VEH', 'SYS', 'HR', 'CASH', 'GAR', 'COST', 'PAY']; const lv = Object.fromEntries(CLASSES.map((c) => [c, 'F']));
const reader = { mode: 'open', fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], now: new Date().toISOString(), signedIn: true, user: { id: 41, email: 'test.auditor@example.test', name: 'Test Auditor', prefs: {}, totp: false }, restricted: null, mfaRequired: false, owner: false, preview: null, roles: ['AUD'], grants: [], teams: [], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [], capsAny: [], scope: ['ecosine', 'egari'], allScope: true, preview: null }, stepupFresh: true };
async function open({ wide = 1440, ui = 'desktop', theme = 'light', me = null, real = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: wide, height: 1000 }, colorScheme: theme, reducedMotion: 'reduce', serviceWorkers: 'block', ...(ui === 'phone' ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage(); page.setDefaultTimeout(6000); page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  /* The made-up car answers are different on every read, so the page would draw
     itself again and again and close an open form (app.js data:refreshed). */
  await page.addInitScript(() => window.addEventListener('data:refreshed', (e) => { if (/^#vehicle/.test(location.hash)) e.stopImmediatePropagation(); }, true));
  if (me) await page.route('**/api/auth/me*', (r) => r.fulfill({ json: me }));
  if (real) await page.route(/\/api\/(cars\/|costs\/|finance\/income-statement)/, async (r) => { const u = new URL(r.request().url()); const resp = await r.fetch({ url: `${w.base}${u.pathname}${u.search}` }); if (resp.status() >= 500) bad.push(`${u.pathname} ${resp.status()} ${(await resp.text()).slice(0, 200)}`); return r.fulfill({ response: resp }); });
  const go = async (hash) => { await page.goto('about:blank'); await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'load' }); await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}); await page.waitForSelector('#view [data-panel], #view .note, .pbody', { timeout: 20000 }); await page.waitForTimeout(400); };
  const words = async (sel = '#view') => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const press = async (scope, name) => { await pressed(page.locator(scope).getByRole('button', { name, exact: true }).first()); await page.waitForTimeout(650); };
  return { page, go, words, press, close: () => ctx.close() };
}
const P = (n) => `[data-panel="${n}"]`; const box = (n) => `[data-field="${n}"] :is(input:not(.tl-i),select,textarea)`; const FORM = 'tr.g-formrow'; const W = `from=${M}&to=${E}`;
const money = (n) => `AED ${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; const signed = (n) => `${n < 0 ? '\u2212' : n > 0 ? '+' : ''}${money(n)}`;
const same = (text, want) => text.replace(/[\u2212-]/g, '-').includes(want.replace(/[\u2212-]/g, '-'));
await w.settle();
const send = (path, b, by = 'ahsan') => fetch(`${w.base}/api/cars/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, no_proof_why: 'made up', dry_run: false, ...b }) }).then((r) => r.json());
const h = await send('holding', { plate: 'T10001', held_as: 'owned', from_day: plus(M, -400), price: '100000', life_years: '5', resale: '30000' }); await send('approve', { id: h.id }, 'haseeb');
const D = await open(); const { page, go, words, press } = D;

console.log('1. nothing sold');
{
  await go(`cars-sold?${W}`); const t = await words(); check('the page says so, and shows no figure of nought', t.includes(`${monthName(M)}: no car was sold.`) && /No sale has been recorded yet/.test(t) && !/AED 0/.test(t), t.slice(0, 500));
  await go(`income?${W}`); check('and the Income Statement has no such line', !/cars sold/i.test(await words(P('income-operating'))), await words(P('income-operating')));
}
console.log('2. recording a sale');
let sold;
{
  const F = P('record-car'); await go('record-car?plate=T10001&do=end'); await press(F, 'Sold'); check('it asks who bought it', /Who bought it/i.test(await words(`${F} [data-field="to_whom"]`)), await words(`${F} [data-field="to_whom"]`));
  await page.fill(`${F} ${box('on_day')}`, plus(M, 9)); await page.fill(`${F} ${box('price')}`, '60000'); await page.fill(`${F} ${box('no-proof')}`, 'Made up for a test'); await press(F, 'Ahsan'); await press(F, 'See what it will do');
  check('with no buyer it asks for one, and nothing is saved', /Type who bought it/.test(await words(F)) && (await q('SELECT 1 FROM car_end')).length === 0, (await words(F)).slice(-400));
  await page.fill(`${F} ${box('to_whom')}`, 'Test Buyer'); await press(F, 'See what it will do'); const t = await words(F); check('the check shows the price, the worth in the books, the loss and its month', /Sold on|sold on/.test(t) && t.includes('AED 60,000.00') && /Worth in our books on/.test(t) && /Loss on the sale/.test(t) && t.includes(`It counts in ${monthName(M)}.`), t.slice(-900));
  check('it says a second person approves the price', /when a second person approves the price/.test(t)); await press(F, 'Save it'); [sold] = await q('SELECT id::int AS id, price::float AS price, to_whom, needs_second, approved_by FROM car_end WHERE undone_at IS NULL');
  check('saved as typed, and waiting', sold?.price === 60000 && sold.to_whom === 'Test Buyer' && sold.needs_second && !sold.approved_by, sold);
}
console.log('3. until a second person says yes');
{
  await go(`cars-sold?${W}`); const t = await words(); check('Cars sold names the sale, with no gain or loss yet and why', /1 sale waits for a second person: T10001 for AED 60,000\.00/.test(t) && /not yet The price T10001 was sold for waits for a second person/.test(t), t.slice(0, 1200));
  await w.save('entry', { category: 'car_sale_cost', bill_date: plus(M, 9), service_from: plus(M, 9), service_to: plus(M, 9), net: '100', vat: '0', belongs_to: 'car', plate: 'T10001', description: 'Auction fee', supplier: { name: 'Test Auction', kind: 'other' }, no_proof_why: 'made up' }); await go(`cars-sold?${W}`); const j = await words(P('cs-join'));
  check('a bill for selling it has a line of its own until then, so the lines add up', same(j, `Less the cost of selling 1 car with no gain or loss yet ${signed(-100)} T10001`) && same(j, `Gain or loss on cars sold ${signed(-100)}`), j);
  await go(`missing?month=${M.slice(0, 7)}`); const a = page.locator('#view a', { hasText: 'Approve it' }).first(); check('on What is missing, Approve it leads there', await a.getAttribute('href').catch(() => null) === '#record-car', await a.getAttribute('href').catch(() => null));
  await go('record-car'); const Q = P('record-car-waiting'); check('it waits on Record, with the price and the buyer', /Sale of T10001/.test(await words(Q)) && /AED 60,000\.00, to Test Buyer/.test(await words(Q)), await words(Q));
  await press(Q, 'Approve'); await press(FORM, 'Ahsan'); await press(FORM, 'Approve'); check('not by the person who typed it', (await q('SELECT 1 FROM car_end WHERE approved_by IS NOT NULL')).length === 0 && /second person/i.test(await words(FORM)), await words(FORM));
  await press(FORM, 'Haseeb'); await press(FORM, 'Approve'); check('by another person', (await q(`SELECT 1 FROM car_end WHERE approved_by = 'haseeb'`)).length === 1);
}
console.log('4. one figure on every page');
{
  const inc = await w.statement(); const line = inc.operating_costs.lines.find((l) => l.key === 'car_sales'); await go(`cars-sold?${W}`); const t = await words();
  check('the first line and the first tile say the loss', t.includes(`${monthName(M)}: 1 car was sold, and lost ${money(line.value)} against the books.`) && same(await words('[data-key="cs-line"], #view .ktile, #view .glance'), signed(line.value)) , t.slice(0, 500));
  check('the total is the line of the Income Statement', same(await words(P('cs-join')), `Gain or loss on cars sold ${signed(line.value)}`), await words(P('cs-join')));
  await go(`income?${W}`); const o = await words(P('income-operating')); check('the line has its name there, its sign and no "Less" before it', same(o, `Gain or loss on cars sold ${signed(line.value)}`) && !/Less Gain/.test(o), o);
  check('after the office costs and before Operating Profit', o.indexOf('Less Office costs') < o.indexOf('Gain or loss on cars sold') && o.indexOf('Gain or loss on cars sold') < o.lastIndexOf('Operating Profit'), o);
  check('it leads to Cars sold, and no longer says that lost value is left out', await page.locator('#view a[href^="#cars-sold"]').count() > 0 && !/what the cars lose in value; and/.test(o));
  await go('vehicle/T10001'); await page.locator(P('veh-owner')).waitFor({ timeout: 15000 }).catch(() => {}); const v = await words(P('veh-owner')); check('the car\u2019s own page says who has it, for how much, and what it was worth', /Sold on .* to Test Buyer for AED 60,000\.00\. It was worth AED/.test(v), v.slice(0, 500));
}
console.log('5. corrected, and taken back');
{
  const O = P('veh-owner'); await press(O, 'Correct how it left'); check('the form opens with what was typed', await page.inputValue(`${O} ${box('price')}`) === '60000' && await page.inputValue(`${O} ${box('to_whom')}`) === 'Test Buyer', await words(O));
  await page.fill(`${O} ${box('price')}`, '66000'); await press(O, 'Ahsan'); await press(O, 'See what it will do'); check('it asks what was wrong', /Say what was wrong/.test(await words(O)), (await words(O)).slice(-300)); await page.fill(`${O} ${box('fix_why')}`, 'two digits were swapped'); await press(O, 'See what it will do'); await press(O, 'Save it'); await page.waitForTimeout(500);
  const rows = await q('SELECT id::int AS id, price::float AS price, undone_by, corrects_id::int AS corrects FROM car_end ORDER BY id'); check('the correction is saved beside the first one', rows.length === 2 && rows[0].undone_by === 'ahsan' && rows[1].price === 66000 && rows[1].corrects === rows[0].id, rows);
  await go(`cars-sold?${W}`); const b = await words(P('cs-back')); check('the first one stays on the page, with who and why', /T10001 Sold on .* for AED 60,000\.00 to Test Buyer Ahsan CORRECTED Ahsan, .* two digits were swapped/i.test(b), b);
  check('a report holds no form', await page.locator('#view :is(input:not(.tl-i),select,textarea)').count() === 0);
  await go('vehicle/T10001'); await page.locator(O).waitFor({ timeout: 15000 }).catch(() => {}); await press(O, 'It did not leave us'); await page.locator(`${O} ${box('why')}`).fill('typed on the wrong car'); await press(O, 'Ahsan'); await press(O, 'Take it back'); await page.waitForTimeout(500);
  check('and it can be taken back whole', (await q('SELECT 1 FROM car_end WHERE undone_at IS NULL')).length === 0 && (await q('SELECT 1 FROM car_end')).length === 2, await words(O));
}
await D.close();

console.log('6. the made-up answer has the real shape');
{
  const shape = (v, path = '', out = new Set()) => { if (Array.isArray(v)) v.forEach((x) => shape(x, `${path}[]`, out)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(`${path}.${k}`); shape(x, `${path}.${k}`, out); } return out; };
  const s = await send('end', { plate: 'T10001', kind: 'sold', on_day: plus(M, 9), price: '60000', to_whom: 'Test Buyer' }); await send('end', { plate: 'T10002', kind: 'written_off', on_day: plus(M, 9), why: 'made up' }); void s;
  const real = shape(await (await fetch(`${w.base}/api/cars/sales?${W}`)).json()); const made = shape(await (await fetch(`${base}/api/cars/sales?${W}`)).json()); const gone = [...real].filter((k) => !made.has(k)); const more = [...made].filter((k) => !real.has(k));
  check('no key is missing from it and none is invented', !gone.length && !more.length, { gone, more });
  const inc = (await (await fetch(`${base}/api/finance/income-statement?${W}`)).json()).operating_costs.lines.find((l) => l.key === 'car_sales'); const cs = await (await fetch(`${base}/api/cars/sales?${W}`)).json(); check('and its two pages give one figure', inc.value === cs.line.value && Math.abs(cs.sales.reduce((a, x) => a + (x.gain || 0), 0) - cs.line.value) < 0.005, [inc.value, cs.line.value]);
}
console.log('7. a reader, and every width');
{
  const N = await open({ me: reader, real: false }); await N.go(`cars-sold?${W}`); check('somebody who may not record is offered nothing to write', await N.page.locator('#view').getByRole('button', { name: /Correct|Approve|Take/ }).count() === 0 && !/Open the list to approve/.test(await N.words()) && (await N.words()).length > 400); await N.close();
  for (const [wide, ui, theme] of [[1500, 'desktop', 'dark'], [820, 'desktop', 'light'], [390, 'desktop', 'light'], [390, 'phone', 'dark']]) { const X = await open({ wide, ui, theme, real: false }); await X.go(`cars-sold?${W}`);
    const o = await X.page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, tiny: [...document.querySelectorAll('#view *, .pbody *')].filter((x) => x.children.length === 0 && x.textContent.trim() && x.offsetParent && parseFloat(getComputedStyle(x).fontSize) < 12).length, small: [...document.querySelectorAll('#view .btn, .pbody .btn')].filter((x) => x.offsetParent && x.offsetHeight < 44).length }));
    check(`${wide} px, ${ui}, ${theme}: nothing is wider than the screen${ui === 'phone' ? ', no text is under 12 px and no button under 44' : ''}`, o.over <= 0 && (ui !== 'phone' || (!o.tiny && !o.small)), o); await X.close(); }
}
check('nothing threw in the console, and no route failed', errs.length === 0 && bad.length === 0, [errs.slice(0, 3), bad.slice(0, 3)]); void today;
await browser.close(); srv.close(); await w.stop(); done();

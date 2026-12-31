/* LEAVING DRIVERS IN THE BROWSER, walked by a person's hands: the list, the
   steps of one driver, and the last money from the first look to the bank
   (api/public/leavers.js; findings P22, P23).
   ─────────────────────────────────────────────────────────────────────────
   Against mockapi.mjs, whose answers are the REAL routes over a made-up company
   (mock_pay.mjs, mock_leavers.mjs). The sums and the account are proved without
   a browser in test/leavers.test.mjs.

   PROVED BY TAKING THE CHANGE OUT (2026-12-28), each seen failing here:
     leavers.js, `sees` without what the app sees → sections 2 and 4, 2 failed
     leavers.js, `lines()` showing x.owed for x.net → "the figure on the page"
     leavers.js, `=== undefined` for `== null`      → section 4b
   SHOTS=<dir> writes screenshots there. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium, pressed } from './browser.mjs';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x) || '').slice(0, 600)}`); } };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`; const SHOTS = process.env.SHOTS || null;
const api = async (p) => (await fetch(base + p)).json();
const aed = (v) => `AED ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
await api('/api/leavers');
const browser = await launchChromium(); const errs = []; const waiting = new Map();
async function open(hash, { w = 1440, ui = 'desktop', dark = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 1000 }, serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light', ...(ui === 'phone' ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage(); const asked = new Set(); waiting.set(page, asked);
  page.on('request', (r) => asked.add(r)); for (const e of ['requestfinished', 'requestfailed']) page.on(e, (r) => asked.delete(r));
  page.on('pageerror', (e) => errs.push(`${hash}: ${String(e).slice(0, 200)}`));
  if (dark) await page.addInitScript(() => { try { localStorage.setItem('theme', 'dark'); } catch { /* none */ } });
  await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForSelector('[data-panel]', { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(400);
  return { page, close: () => ctx.close() };
}
const P = (k) => `[data-panel="${k}"]`; const box = (k) => `[data-field="${k}"] :is(input:not(.tl-i),select,textarea)`;
const words = async (page, sel = '#view') => ((await page.locator(sel).first().innerText({ timeout: 2000 }).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
/* Until every answer asked for has come and been drawn. waitForLoadState('networkidle')
   is a page's FIRST load only: after a press it answers at once, and what was left was
   half a second, too short once in a full run (2026-12-31, "approved: the payment is
   next"). Proved with every answer to a press made 0.9 s late: the old wait fails. */
const settle = async (page) => {
  let still = 0; for (let i = 0; i < 300 && still < 4; i += 1) { await page.waitForTimeout(100); still = waiting.get(page)?.size ? 0 : still + 1; }
  await page.waitForTimeout(100);
};
const press = async (page, scope, name) => { await pressed(page.locator(scope).getByRole('button', { name, exact: true }).first()); await settle(page); };
const by = (page, scope, who) => page.locator(`${scope} [data-by="${who}"]`).first().click();
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

console.log('1. the list');
{
  const d = await api('/api/leavers'); const { page, close } = await open('leavers'); const t = await words(page); const openOnes = d.rows.filter((r) => r.state === 'open');
  check('the first line says how much is open and for how many', new RegExp(`${openOnes.reduce((a, r) => a + r.open, 0)} steps are open for ${openOnes.length} driver who left`).test(t), t.slice(0, 300));
  check('who has to act is on the row', /Operations, HR, Cash desk, Finance/.test(await words(page, P('leavers-open'))), await words(page, P('leavers-open')));
  check('one who leaves next week and one nobody started are apart', /Driver 42/.test(await words(page, P('leavers-soon'))) && /Driver 41/.test(await words(page, P('leavers-new'))));
  check('no money on this page', !/AED/.test(t)); await shot(page, 'leavers-1440');
  check('starting one that Category does not mark asks for a sign-in, and says so', /Sign in to do this/.test(await words(page, P('leavers-start'))));
  await press(page, P('leavers-new'), 'Start the steps'); const F = `${P('leavers-new')} .g-formrow`; await by(page, F, 'ahsan'); await press(page, F, 'Start the steps');
  check('the steps start from the list, and the page says so', /Driver 41 leaves on/.test(await words(page)) && /Driver 41/.test(await words(page, P('leavers-open'))), (await words(page)).slice(0, 400)); await close();
}
console.log('2. the steps of one driver');
const { page, close } = await open('leavers/190');
{
  const t = await words(page); check('the first line says when and how many steps are open', /Driver 40 left on .*: \d of 7 steps are open/.test(t), t.slice(0, 200));
  const s = await words(page, P('leaver-steps'));
  check('what the app sees stands beside each step', /X19999 was given to this driver/.test(s) && /Uber still lists it as active/.test(s) && /Bolt lists it as inactive/.test(s), s);
  const row = page.locator(`${P('leaver-steps')} tr`, { hasText: 'The Uber account is closed' }).first(); await row.getByRole('button', { name: 'It is done' }).click(); const F = `${P('leaver-steps')} .g-formrow`;
  await press(page, F, 'Check it'); check('nobody chosen: it asks who', /Say who is recording this/.test(await words(page, F)));
  await by(page, F, 'ahsan'); await press(page, F, 'Check it'); check('the check says the app still sees the account', /still sees something/.test(await words(page, F)), await words(page, F));
  await press(page, F, 'It is done'); check('done, with who and when', /Done .*Ahsan/.test(await words(page, P('leaver-steps'))), await words(page, P('leaver-steps')));
  const papers = page.locator(`${P('leaver-steps')} tr`, { hasText: 'Papers and company things' }).first(); await papers.getByRole('button', { name: 'Open again' }).click(); await press(page, F, 'Open it again');
  check('opening a step again wants the reason', /Say why/.test(await words(page, F)), await words(page, F)); await press(page, F, 'Cancel');
}
console.log('3. the last money, prepared');
const M = P('leaver-money');
{
  const d = await api('/api/leavers/money?person=190'); const t = await words(page, M);
  check('each line is there with where it comes from', ['Pay for', 'End of service', 'Leave not taken', 'Traffic fine', 'Advance not paid back'].every((w) => t.includes(w)), t);
  const need = d.now.blocks.filter((x) => x.key === 'pay');
  if (need.length) check('while something is missing there is no figure, and the page says who can clear it', /Not worked out yet/.test(t) && /What is missing/.test(t), t);
  for (const k of need) { const m = k.month.slice(0, 7); await page.fill(`${M} ${box(`pay-${m}`)}`, '1500'); await page.fill(`${M} ${box(`why-${m}`)}`, 'Agreed with the owner'); }
  await by(page, M, 'ahsan'); await press(page, M, 'See the last money'); const c = await words(page, `${M} .c-check`);
  check('the figure on the page is the sum of its lines, in words before it is saved', /is to be paid to Driver 40/.test(c) && /To be paid to the driver AED/.test(c), c); await shot(page, 'leavers-money-check');
  await press(page, M, 'Send it for approval'); const n = (await api('/api/leavers/money?person=190')).current;
  check('it waits for a second person', n.state === 'waiting' && /Waits for a second person/.test(await words(page, M)), await words(page, M));
  check('the figure on the page is the one that was kept', (await words(page, M)).includes(aed(n.transfer)), [n.transfer]);
}
console.log('4. approved, paid, taken back');
{
  await press(page, M, 'Approve'); await by(page, M, 'ahsan'); await page.locator(`${M} .g-form`).getByRole('button', { name: 'Approve', exact: true }).click(); await settle(page);
  check('who prepared it is told that a second person approves', /A second person must approve it/.test(await words(page, M)), await words(page, M));
  await by(page, M, 'haseeb'); await page.locator(`${M} .g-form`).getByRole('button', { name: 'Approve', exact: true }).click(); await settle(page);
  check('approved: the payment is next', /Approved, and the payment is not recorded yet/.test(await words(page, M)), await words(page, M));
  await press(page, M, 'Record the payment'); await page.fill(`${M} ${box('ref')}`, 'MADE-UP-7'); await by(page, M, 'ahsan'); await press(page, M, 'Check it'); await page.locator(`${M} .g-form`).getByRole('button', { name: 'Record the payment', exact: true }).click(); await settle(page);
  check('paid, with the reference, and both money steps closed', /reference MADE-UP-7/.test(await words(page, M)) && /In the last money/.test(await words(page, P('leaver-steps'))), await words(page, P('leaver-steps'))); await shot(page, 'leavers-paid');
  await press(page, M, 'Take it back'); await page.fill(`${M} ${box('why')}`, 'The wrong amount'); await by(page, M, 'haseeb'); await page.locator(`${M} .g-form`).getByRole('button', { name: 'Take it back', exact: true }).click(); await settle(page);
  await page.locator(M).getByRole('button', { name: 'See the last money' }).waitFor({ timeout: 8000 }).catch(() => {});
  check('taken back: it can be prepared again, and the old one stays readable', /Before/.test(await words(page, M)) && /Taken back by Haseeb/.test(await words(page, M)) && await page.locator(M).getByRole('button', { name: 'See the last money' }).isVisible(), await words(page, M)); await close();
}
console.log('4b. a role that does not see driver cash');
{
  /* The server empties the two figures for HR (api/access/manifest.json), and the
     page read empty as nothing: "No cash of rides is held" over AED 300.00 that
     was (walked as HR on the practice server, 2026-12-28). */
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' }); const p = await ctx.newPage();
  await p.route('**/api/leavers/one*', async (r) => { const res = await r.fetch(); return r.fulfill({ response: res, json: { ...(await res.json()), cash_held: null, cash_since: null } }); });
  await p.goto(`${base}/?ui=desktop#leavers/190`, { waitUntil: 'networkidle' }); await p.waitForSelector(P('leaver-steps')); const t = await words(p, P('leaver-steps'));
  check('hidden cash is said to be hidden, never that there is none', /cash held is not shown to your role/.test(t) && !/No cash of rides is held/.test(t), t); await ctx.close();
}
/* Labels, column heads and row buttons are the whole app's own style, a little
   under 12 px on a desktop and never on a phone; text is measured there. */
console.log('5. sizes');
for (const [w, ui, dark] of [[1500, 'desktop', false], [820, 'desktop', true], [390, 'desktop', false], [390, 'phone', false], [390, 'phone', true]]) for (const h of ['leavers', 'leavers/190']) {
  const o = await open(h, { w, ui, dark }); await shot(o.page, `${h.replace('/', '-')}-${w}-${ui}${dark ? '-dark' : ''}`);
  const m = await o.page.evaluate((phone) => { const seen = (n) => n.offsetParent !== null; const own = (n) => [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()); const v = document.querySelector('#view') || document.body; return { over: document.documentElement.scrollWidth - innerWidth, small: [...v.querySelectorAll('*')].filter((n) => seen(n) && own(n) && phone && parseFloat(getComputedStyle(n).fontSize) < 12).slice(0, 3).map((n) => n.outerHTML.slice(0, 90)), low: [...v.querySelectorAll('button,input,select,a.btn')].filter((n) => seen(n) && n.getBoundingClientRect().height < 43.5).slice(0, 3).map((n) => n.outerHTML.slice(0, 90)) }; }, ui === 'phone');
  check(`${h} at ${w} ${ui}${dark ? ', dark' : ''}: fits${ui === 'phone' ? ', nothing under 12 px, every control 44 px' : ''}`, m.over <= 0 && !m.small.length && (ui !== 'phone' || !m.low.length), m); await o.close();
}
check('nothing was thrown', !errs.length, errs.join(' | '));
await browser.close(); srv.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

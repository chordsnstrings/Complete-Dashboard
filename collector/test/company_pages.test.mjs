/* COMPANY MONEY ON THE PAGES, against the made-up answers of mock_company.mjs
   (company_pages_real.test.mjs walks a month against the real routes and sets
   the two beside each other). Here: what each page says first, what a reader
   who may write nothing is offered, and that nothing is wider than a 390 px
   phone, in both builds.

   PROVED BY TAKING IT OUT (2026-12-25), each put back after:
     · mayMatch() answering yes to everybody: "bank-match: a reader sees…";
     · the late line left out of stateHtml(): "a late bill says how late";
     · the cash box's line left out of mock_company.mjs's checks: "the office
       cash is a check like the others", and both counts of 12 (2026-12-28,
       when the app got a count of the office cash and `not_checked` fell empty);
     · section 3 is the review of the same day: against bankmatch.js, payouts.js
       and monthclose.js as they were, every check in it fails;
     · section 4 (2026-12-26): `apart` not said in drawPacks() of monthclose.js:
       "two totals that differ are said first"; `on_page` left out of the last
       column: "the page's own figure of today". */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { counter, M, E } from './company_money_world.mjs';
import { monthName } from '../api/period_lock.js';

const { check, done } = counter(); const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await launchChromium(); const errs = []; const P = (n) => `[data-panel="${n}"]`;
const words = async (sel, p) => ((await p.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
const CLASSES = ['ID', 'CT', 'EARN', 'COND', 'ACCUSE', 'REV', 'BK', 'LOC', 'VEH', 'SYS', 'HR', 'CASH', 'GAR', 'COST', 'PAY']; const lv = Object.fromEntries(CLASSES.map((c) => [c, 'F'])); const caps = ['export'];
const me = { mode: 'open', fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], now: new Date().toISOString(), signedIn: true, user: { id: 41, email: 'test.auditor@example.test', name: 'Test Auditor', prefs: {}, totp: false }, restricted: null, mfaRequired: false, owner: false, preview: null, roles: ['AUD'], grants: [], teams: [], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps, capsAny: caps, scope: ['ecosine', 'egari'], allScope: true, preview: null }, stepupFresh: true };
const open = async (hash, { who = null, ui = 'desktop', wide = 1440 } = {}) => { const c = await browser.newContext({ viewport: { width: wide, height: 1000 }, serviceWorkers: 'block', ...(ui === 'phone' ? { isMobile: true, hasTouch: true } : {}) }); const p = await c.newPage(); p.on('pageerror', (e) => errs.push(`${hash}: ${String(e).slice(0, 200)}`)); if (who) await p.route('**/api/auth/me*', (r) => r.fulfill({ json: who })); await p.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-panel]', { timeout: 20000 }); await p.waitForTimeout(400); return { p, shut: () => c.close() }; };

console.log('\n1. what each page says');
{
  const { p, shut } = await open('suppliers'); const s = await words('#view', p); check('the first line is what is owed and what is late', /The company owes suppliers AED [\d,.]+\. AED [\d,.]+ of it is late\./.test(s), s.slice(0, 300)); const b = await words(P('supplier-bills'), p); check('a late bill says how late, and what is already paid', /\d+ days late AED 4,450\.00 of AED 9,450\.00 is paid/i.test(b), b);
  check('a bill whose payment waits is not offered another', await p.locator(`${P('supplier-bills')} tbody tr`, { hasText: 'INV-204' }).getByRole('button', { name: 'Record a payment' }).count() === 0, b); await shut();
  const k = await open('bank-match'); const t = await words('#view', k.p); check('the bank page counts what is matched, suggested and unknown', /4 of 12 bank lines are matched for .*5 lines have no match/.test(t) && /Closing balance AED 619,543\.70 as the bank printed it/.test(t), t.slice(0, 600)); check('a suggestion is not counted as matched, and says so', /Nothing is matched until you confirm it/.test(t)); await k.shut();
  const m = await open('month-close'); const c = await words('#view', m.p); check('the month page says how many checks are met', new RegExp(`\\d+ of 12 checks are met\\. ${monthName(M)} can close when the last \\d are`).test(c), c.slice(0, 300)); check('the office cash is a check like the others: who has to do it, and what stands', /Office cash counted The box was last counted before \d+ \w+( \d{4})?, the last day of the month\. NOT DONE Cash desk/i.test(c) && !/The app keeps no count/.test(c), c.slice(c.indexOf('Office cash'), c.indexOf('Office cash') + 200)); check('a missing cost cannot be left open; another check can', await m.p.locator(`${P('close-checks')} tbody tr`, { hasText: 'Driver pay is all in' }).getByRole('button', { name: 'Leave it open' }).count() === 0 && await m.p.locator(`${P('close-checks')} tbody tr`, { hasText: 'Bank matched' }).getByRole('button', { name: 'Leave it open' }).count() === 1, c); await m.shut();
}

console.log('\n2. who may do what, and how wide it is');
const WRITES = /^(Record a payment|Record it|Move the day|Set the day|Approve|Turn down|Undo|Usual days|Add a monthly line|Set aside|It ends|Type a supplier.s statement|Confirm.*|Say what it is|It is something else|Take it out|Add a bank account|It was closed|Leave it open|.* is ready to close|Close .*|Reopen .*)$/;
for (const r of ['suppliers', 'suppliers/s2', 'bank-match', 'month-close']) { const { p, shut } = await open(r, { who: me }); const n = await p.locator('#view').getByRole('button', { name: WRITES }).allInnerTexts(); check(`${r}: a reader sees the page and no button that writes`, n.length === 0 && (await words('#view', p)).length > 200, n); await shut(); }
for (const ui of ['desktop', 'phone']) for (const r of ['suppliers', 'suppliers/s2', 'bank-match', 'month-close', ...(ui === 'desktop' ? [`income?from=${M}&to=${E}`] : [])]) { const { p, shut } = await open(r, { ui, wide: 390 }); const o = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('.g-act,.depchip,.depactions .btn')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43.5).map((b) => b.textContent.slice(0, 30)) })); check(`${r}, ${ui} at 390 px: nothing wider than the page, every button a thumb high`, o.over <= 1 && !o.small.length, o); await shut(); }

console.log('\n3. what the review found (2026-12-25)');
{
  const later = `${E.slice(0, 7)}`; const thisMonth = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 7);
  const b = await open(`bank-match/${thisMonth}`); const cash = await words(P('bank-cash'), b.p); check('a month with no statement shows no AED 0.00 put into the bank', /Put into the bank \u2014 no bank statement is loaded for/.test(cash), cash); await b.shut();
  const n = await open(`bank-match/${later}`); const plat = await words(P('bank-platforms'), n.p); check('a settlement with no matched line is \u201cnot matched yet\u201d, not \u201cnot found\u201d', /Not matched yet/i.test(plat) && !/not found/i.test(plat), plat);
  await n.p.locator(`${P('bank-none')} tr`, { hasText: 'MONTHLY ACCOUNT FEE' }).getByRole('button', { name: 'Say what it is' }).click(); await n.p.locator('tr.g-formrow .depform').waitFor(); await n.p.waitForTimeout(400); const f = await words('tr.g-formrow', n.p); check('a charge recorded with a supplier: the page says which way to go', /A cost recorded with a supplier is paid on Suppliers/.test(f), f); await n.shut();
  const one = await open('suppliers/s1'); const ow = await words('#view', one.p); check('a supplier with only a bill that waits: nothing is owed, and the bill is said', /owes Insurer A nothing\. 1 bill of AED 4,200\.00 waits for a second person and is not in that/.test(ow) && !/Nothing is recorded for this supplier/.test(ow), ow.slice(0, 500)); await one.shut();
  const list = await open('suppliers'); const says = await words(P('supplier-says'), list.p); const paid = await words(P('supplier-payments'), list.p); check('a supplier who says more than we have: a payment of ours can be the reason as well as a bill of his', /AED 4,450\.00 A bill of theirs is not here, or a payment of ours is not on their statement/.test(says), says);
  check('the total under payments of which one waits says that it is only what is paid', /only what is paid/.test(paid), paid); await list.shut();
  const gone = await open('suppliers'); await gone.p.evaluate(() => { location.hash = 'suppliers/s999'; }); await gone.p.locator('#view', { hasText: 'No supplier has this number' }).waitFor({ timeout: 8000 }).catch(() => {}); const g = await words('#view', gone.p); check('a supplier nobody has: it says so, with the way back', /No supplier has this number/.test(g) && /Every supplier/.test(g) && !/404/.test(g), g.slice(0, 300)); await gone.shut();
  /* The month page for answers the made-up company does not give. */
  const page = async (over) => { const real = await (await fetch(`${base}/api/costs/month?month=${M}`)).json(); const c = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' }); const p = await c.newPage(); p.on('pageerror', (e) => errs.push(`month: ${String(e).slice(0, 200)}`));
    await p.route('**/api/costs/month?*', (r) => r.fulfill({ json: { ...real, ...over(real) } })); await p.goto(`${base}/#month-close/${M.slice(0, 7)}`); await p.locator(P('close-history')).waitFor(); const t = await words('#view', p); await c.close(); return t; };
  const bare = await page((d) => ({ closed: { by: 'ahsan', asked_by: null, at: `${E}`, kept: false }, frozen: false, changes: [], late: { bills: 0, amount: 0 }, close_why: `${d.month_name} is closed.`, can_ask: false, can_close: false }));
  check('a month closed with no figures kept does not say that nothing has moved', /No figures were kept when it closed, so what has moved since cannot be said/.test(bare) && !/Nothing in it has moved|every line is the same|As they stood on the day it closed|It can still change/.test(bare), bare.slice(0, 900));
  const left = await page((d) => ({ checks: d.checks.map((c, i) => ({ ...c, state: i < 2 ? 'left' : 'done', left: i < 2 ? { id: i, who: 'Test Person', why: 'made up', set_by: 'ahsan', set_on: E } : null })), met: 9, left_open: 2, can_ask: true, close_why: '9 of 12 checks are met and 2 are left open with a reason. One person asks for it to be closed, and another closes it.' }));
  check('checks that are left open are not called met', /9 of 12 checks are met and 2 are left open with a reason\. \w+ \d{4} can be closed/.test(left) && !/Every check is met/.test(left) && /Checks met 9 of 12 2 left open with a reason/i.test(left), left.slice(0, 600));
}

console.log('\n4. the files for the accountant and the tax adviser (MASTER-PLAN Stage 10)');
{
  const p0 = P('close-packs'); const ready = (p) => p.locator(`${p0} table`).waitFor();
  const a = await open(`month-close/${M.slice(0, 7)}`); await ready(a.p); const t = await words(p0, a.p); const links = await a.p.locator(`${p0} a[download]`).evaluateAll((l) => l.map((x) => x.getAttribute('href')));
  check('one file for each, both of this month', links.length === 2 && links[0] === `/api/export/accountant.xlsx?month=${M}` && links[1] === `/api/export/accountant.xlsx?month=${M}&for=tax`, links);
  check('the app says that it sends them to nobody', /The app sends them to nobody/.test(t), t.slice(0, 300));
  check('what is not complete is said above the sheets', t.indexOf('What is not complete in them') > 0 && t.indexOf('What is not complete in them') < t.indexOf('Every sheet and its page') && /Gross Profit: Not measured: driver pay/.test(t) && !/The app keeps no count/.test(t), t);
  check('each sheet has its page beside it', /Costs Counted in the month AED [\d,.]+ Income Statement THE SAME/i.test(t) && /Bank Lines with no match 8 of 12 Bank match/.test(t) && /only in the tax adviser\u2019s/.test(t), t);
  const files = []; for (const u of links) { const r = await fetch(`${base}${u}`); files.push([r.status, r.headers.get('content-disposition')]); } check('both can be saved', files.every(([s]) => s === 200) && /accountant-/.test(files[0][1]) && /tax-adviser-/.test(files[1][1]), files);
  await a.p.locator(`${p0} table a`, { hasText: 'Bank match' }).click(); await a.p.waitForTimeout(300); check('its page opens at the month', /#bank-match\/\d{4}-\d\d/.test(a.p.url()) && a.p.url().includes(M.slice(0, 7)), a.p.url()); await a.shut();
  const real = await (await fetch(`${base}/api/costs/month/packs?month=${M}`)).json(); const c = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' }); const p = await c.newPage(); p.on('pageerror', (e) => errs.push(`packs: ${String(e).slice(0, 200)}`));
  await p.route('**/api/costs/month/packs?*', (r) => r.fulfill({ json: { ...real, apart: ['Costs'], sheets: real.sheets.map((s) => (s.key === 'costs' ? { ...s, apart: -12.5 } : s.key === 'suppliers' ? { ...s, total: 8170, on_page: 9000 } : s)) } })); await p.goto(`${base}/#month-close/${M.slice(0, 7)}`); await ready(p); const x = await words(p0, p);
  check('two totals that differ are said first, and on their row', x.indexOf('The totals do not agree: Costs. Do not send the file') > 0 && x.indexOf('The totals do not agree') < x.indexOf('What is not complete in them') && /AED 12\.50 apart/i.test(x), x.slice(0, 700)); check('the page\u2019s own figure of today is beside the month\u2019s', /The page shows today: AED 9,000\.00/.test(x), x); await c.close();
}
check('nothing threw', errs.length === 0, errs);
await browser.close(); srv.close(); done();

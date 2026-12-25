/* COMPANY MONEY ON THE PAGES, against the made-up answers of mock_company.mjs
   (company_pages_real.test.mjs walks a month against the real routes and sets
   the two beside each other). Here: what each page says first, what a reader
   who may write nothing is offered, and that nothing is wider than a 390 px
   phone, in both builds.

   PROVED BY TAKING IT OUT (2026-12-25), each put back after:
     · mayMatch() answering yes to everybody: "bank-match: a reader sees…";
     · the late line left out of stateHtml(): "a late bill says how late";
     · the `not_checked` lines left out of monthclose.js: "what the app cannot
       check is said". */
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
  const m = await open('month-close'); const c = await words('#view', m.p); check('the month page says how many checks are met', new RegExp(`\\d+ of 11 checks are met\\. ${monthName(M)} can close when the last \\d are`).test(c), c.slice(0, 300)); check('what the app cannot check is said, and not counted', /Office cash counted, Cash desk: The app keeps no count/.test(c)); check('a missing cost cannot be left open; another check can', await m.p.locator(`${P('close-checks')} tbody tr`, { hasText: 'Driver pay is all in' }).getByRole('button', { name: 'Leave it open' }).count() === 0 && await m.p.locator(`${P('close-checks')} tbody tr`, { hasText: 'Bank matched' }).getByRole('button', { name: 'Leave it open' }).count() === 1, c); await m.shut();
}

console.log('\n2. who may do what, and how wide it is');
const WRITES = /^(Record a payment|Record it|Move the day|Set the day|Approve|Turn down|Undo|Usual days|Add a monthly line|Set aside|It ends|Type a supplier.s statement|Confirm.*|Say what it is|It is something else|Take it out|Add a bank account|It was closed|Leave it open|.* is ready to close|Close .*|Reopen .*)$/;
for (const r of ['suppliers', 'suppliers/s2', 'bank-match', 'month-close']) { const { p, shut } = await open(r, { who: me }); const n = await p.locator('#view').getByRole('button', { name: WRITES }).allInnerTexts(); check(`${r}: a reader sees the page and no button that writes`, n.length === 0 && (await words('#view', p)).length > 200, n); await shut(); }
for (const ui of ['desktop', 'phone']) for (const r of ['suppliers', 'suppliers/s2', 'bank-match', 'month-close', ...(ui === 'desktop' ? [`income?from=${M}&to=${E}`] : [])]) { const { p, shut } = await open(r, { ui, wide: 390 }); const o = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('.g-act,.depchip,.depactions .btn')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43.5).map((b) => b.textContent.slice(0, 30)) })); check(`${r}, ${ui} at 390 px: nothing wider than the page, every button a thumb high`, o.over <= 1 && !o.small.length, o); await shut(); }
check('nothing threw', errs.length === 0, errs);
await browser.close(); srv.close(); done();

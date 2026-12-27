/* CHARGING: what charging cost, whose cost it is, and what the page refuses to
   claim (api/public/charging.js).
   ══════════════════════════════════════════════════════════════════════════
   Rewritten 2026-12-25 with the page (UI audit of 2026-12-24, charging 1–12).
   The old file pinned a page that led with a hand-typed register, held a form
   and a matching queue, and explained Tesla's sign-in to whoever read it. What
   it protected and still holds here: the advances are never said to be checked
   against a meter; a repayment is never shown as an offset; the idle hours are
   never evidence of charging; no total is the page's own sum of a short list;
   an unread source is a reason, never AED 0.

   REVERTED, AND SEEN TO FAIL (run 2026-12-25):
     · perUnit() without `|| unknown`: "a price of a kWh is refused…" (3 checks);
     · the statement line "Paid by the company" given the drivers' figure
       instead of a dash: "who paid is not split…";
     · walletSides() adding both signs: "credit and debt are two amounts";
     · the entry form drawn again: "no form on the report";
     · the empty register's sentence replaced by a tile of aed(0): "a register
       with no row is no record…". */
import { chromium, devices } from 'playwright';
import { readFileSync } from 'node:fs';
import { app } from '../mockapi.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const srv = app.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const aed = (v) => `${v < 0 ? '\u2212' : ''}AED ${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/* reducedMotion: the headline numbers count up over 620 ms, and a check made
   mid-animation reads a smaller figure than the API sent. */
const open = async (over = {}, opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block', ...opts });
  const page = await ctx.newPage();
  const errs = [], seen = {}; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  page.on('response', async (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/charging/') || u.pathname === '/api/ledger/entries') seen[u.pathname + (u.searchParams.get('from') === u.searchParams.get('to') && u.searchParams.get('from') ? '#day' : '')] = await r.json().catch(() => null); });
  for (const [path, f] of Object.entries(over)) {
    await page.route((u) => new URL(u).pathname === path, async (route) => {
      const real = await (await route.fetch()).json();
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(f(real)) });
    });
  }
  await page.goto(`${base}/#charging`, { waitUntil: 'load' });
  await page.waitForSelector('.absband', { timeout: 30000 });
  await page.waitForTimeout(500);
  /* textContent: focus.js folds a long caption under "notes", one click away. */
  const t = (sel) => page.$eval(sel, (e) => e.textContent.replace(/\s+/g, ' ')).catch(() => '');
  return { ctx, page, errs, seen, t, panel: (k) => t(`[data-panel="${k}"]`) };
};

console.log('\nwhat it leads with');
const P = await open();
const s = P.seen['/api/charging/sessions'], cd = P.seen['/api/charging/car-days'], w = P.seen['/api/charging/wallets'], reg = P.seen['/api/ledger/entries'];
{
  const band = await P.t('.cband');
  const kwh = aed(Math.round(s.totals.cost / s.totals.kwh * 100) / 100);
  check('the first line answers it: the cost, the energy, the price of a kWh', band.includes(`Charging cost ${aed(s.totals.cost)} for ${s.totals.kwh.toLocaleString('en-US')} kWh, ${kwh} a kWh`), band.slice(0, 300));
  check('the sessions with no energy are named for what they are, and left out', band.includes(`${s.totals.no_energy} sessions with 0 kWh (failed or cancelled), excluded`), band.slice(0, 500));
  check('cars that worked with no session, of all that worked', band.includes(`${cd.totals.cars_worked_never_charged} of ${cd.totals.cars_worked}`));
}

console.log('\nwhose cost it is');
{
  const c = await P.panel('charging-cost');
  check('who paid is not split: a dash and the reason on both lines, never an amount',
    /Paid by the company\s*—\s*not split: a session names the customer, not the wallet that paid/.test(c)
    && /Paid by drivers from their own wallets\s*—\s*not split/.test(c), c);
  check('…and what the Income Statement counts is this amount, "at most"', c.includes(`at most ${aed(s.totals.cost)}`));
  const on = w.rows.filter((r) => r.using_fleet_wallet).map((r) => String(r.person_id));
  const mine = s.drivers.filter((d) => on.includes(String(d.person_id))).reduce((a, d) => a + d.cost, 0);
  check('what drivers now on the company account charged is given as a guide, and said not to be the split',
    on.length === 1 && c.includes(aed(mine)) && /a guide, not the split/.test(c), c.slice(-400));
}

console.log('\nby car, and every car day by day');
{
  const rows = await P.page.$$eval('[data-panel="charging-cars"] tbody tr', (trs) => trs.map((tr) => tr.innerText.replace(/\s+/g, ' ')));
  const foot = await P.page.$$eval('[data-panel="charging-cars"] tfoot tr', (trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((d) => d.textContent.trim())));
  check('a row a car, most sessions first, each with its price of a kWh and how it was linked',
    rows.length === s.vehicles.length && rows[0].startsWith(s.vehicles[0].plate) && rows.every((r) => /AED 1\.2\d/.test(r)) && rows.some((r) => /the only car driven within 12 hours: 19 · the nearest booking: 3/.test(r)), JSON.stringify(rows));
  const n = (x) => Number(String(x).replace(/[^\d.]/g, ''));
  check('the foot adds up: the cars, the sessions linked to none, and every session',
    foot.length === 3 && n(foot[0][1]) + n(foot[1][1]) === n(foot[2][1]) && n(foot[2][1]) === s.totals.charges
    && Math.abs(n(foot[0][3]) + n(foot[1][3]) - n(foot[2][3])) < 0.011 && n(foot[2][3]) === s.totals.cost, JSON.stringify(foot));
  const g = await P.panel('charging-car-days');
  check('a car-day has its cost: linked cost over car-days', g.includes(`Cost per car-day charged ${aed(Math.round(cd.totals.cost / cd.totals.car_days * 100) / 100)}`), g.slice(0, 300));
}

console.log('\nthe wallets');
{
  const t = await P.panel('charging-wallets');
  const credit = w.rows.filter((r) => r.balance > 0).reduce((a, r) => a + r.balance, 0), owed = -w.rows.filter((r) => r.balance < 0).reduce((a, r) => a + r.balance, 0);
  check('credit and debt are two amounts', t.includes(`Prepaid credit on wallets ${aed(credit)}`) && t.includes(`Owed to PowerDrive ${aed(owed)}`), t.slice(0, 400));
  const rows = await P.page.$$eval('[data-panel="charging-wallets"] tbody tr', (trs) => trs.map((tr) => tr.innerText.replace(/\s+/g, ' ')));
  check('a row a wallet, the lowest balance first, and the company-account driver shows what is left of the limit',
    rows.length === 5 && /−AED 36\.75 owed/.test(rows[0]) && rows.some((r) => /AED 912\.30 left of the limit/.test(r)), JSON.stringify(rows));
  check('each name opens the person', (await P.page.$$eval('[data-panel="charging-wallets"] tbody a.ent', (a) => a.map((x) => x.getAttribute('href')))).every((h) => /^#driver\/p\d+/.test(h || '')));
  check('the matches waiting are a count and a link, not a queue', (await P.page.$$('[data-panel="charging-wallets"] a[href^="#same-person"]')).length === 1
    && !(await P.page.$('[data-panel="charging-review"]')) && !P.seen['/api/charging/review']);
}

console.log('\nthe charging paid for a driver by hand');
{
  const t = await P.panel('charging-advances');
  check('the total is the register\'s, over the dates it answered', t.includes(aed(reg.totals.advance)) && /all time, typed by hand/.test(t), t.slice(0, 300));
  const who = await P.page.$$eval('[data-part="people"] tbody tr', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ')));
  check('each driver once, largest first, and a name opens the person', who.length === 2 && /240/.test(who[0]) && /180/.test(who[1])
    && (await P.page.$$('[data-part="people"] tbody a.ent')).length >= 1, JSON.stringify(who));
  const proofs = await P.page.$$eval('[data-part="entries"] tbody tr', (rows) => rows.map((r) => { const c = r.querySelectorAll('td')[3]; return [!!c.querySelector('a'), c.querySelector('.dash')?.title || '']; }));
  check('a held photo is a link, and one past its retention says it was held and has since gone',
    proofs.length === 2 && proofs.some((p) => p[0]) && proofs.some((p) => /passed its twelve-month retention/.test(p[1])), JSON.stringify(proofs));
  check('no form on the report: a link to where an advance is recorded', !(await P.page.$('#view .depform, #view form')) && (await P.page.$$('[data-panel="charging-advances"] a[href^="#advance"]')).length >= 1);
  check('…and nothing here speaks of a repayment as an offset', !/repaid|offset/i.test(t));
}

console.log('\nwhat it refuses to claim');
{
  const a = await P.t('.absband'), all = await P.t('#view');
  check('the advances are typed, the sessions are read, and nobody has matched the two', /typed by hand\. PowerDrive sessions are read automatically\. Matching the two is not built/.test(a), a);
  check('"every figure above was typed by a person" is gone: it was false', !/typed by a person/.test(all));
  check('no address, script, status code or token on the page', !/\/api\/\d|\.mjs|HTML 403|OAuth|egress|spend limit|access token/i.test(all));
  check('Tesla Superchargers are said to be on the car\'s page and not in this cost', /Tesla Superchargers are read from Tesla each night and are on each car’s page, under Garage/.test(a), a);
  check('idle hours at a charging site are not a charge', /They do not say it charged/.test(a) && (await P.page.$$('.absband a[href^="#supply"]')).length === 1);
  check('the page does not slide sideways, and threw nothing', await P.page.evaluate(() => document.documentElement.scrollWidth) <= 1440 && !P.errs.length, JSON.stringify(P.errs));
}
await P.ctx.close();

console.log('\nwhen a session states no amount');
{
  const X = await open({ '/api/charging/sessions': (d) => ({ ...d, totals: { ...d.totals, cost_unknown: 4 } }) });
  const band = await X.t('.cband'), cars = await X.panel('charging-cars');
  check('a price of a kWh is refused when some sessions have no amount, with why', /Cost per kWh\s*4 sessions state no amount, so the cost and the energy are not of the same sessions/.test(band) && !/AED 1\.26/.test(band), band.slice(0, 600));
  check('…the total says how many are missing from it', /4 more state no amount/.test(band));
  check('…and no car is given a price either', !/AED 1\.26/.test(cars) && /4 sessions state no amount/.test(cars), cars.slice(-300));
  await X.ctx.close();
}

console.log('\nnothing read, nothing recorded');
{
  const why = 'PowerDrive has not been read yet — the charging collector runs every six hours once its key and client id are set (Settings → Charging).';
  const un = () => ({ why, customers: 0 });
  const X = await open({ '/api/charging/sessions': un, '/api/charging/car-days': un, '/api/charging/wallets': un,
    '/api/ledger/entries': (d) => ({ ...d, entries: [], by_person: [], totals: { rows: 0, verification_rows: 0, advance: null, cash: null } }) });
  const parts = await Promise.all(['charging-cost', 'charging-cars', 'charging-car-days', 'charging-wallets', 'charging-yesterday'].map(X.panel));
  check('PowerDrive unread: every panel gives the reason and no amount', [await X.t('.cband'), ...parts].every((t) => t.includes('has not been read yet') && !/AED \d/.test(t)), JSON.stringify(parts.map((t) => t.slice(0, 90))));
  const t = await X.panel('charging-advances');
  check('a register with no row is no record, never AED 0.00', /No charging advance is recorded, all time\. They are typed by hand, so this means no record, not zero\./.test(t) && !/AED 0\.00/.test(t), t);
  check('…and nothing threw', !X.errs.length, JSON.stringify(X.errs));
  await X.ctx.close();
}

console.log('\nhow it gets its numbers');
{
  const code = readFileSync(new URL('../api/public/charging.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  check('the type filter is the ROUTE\'s, not a filter over a 200-row list', /type_code: 'charging_advance'/.test(code) && !/\.filter\([^)]*type_code/.test(code));
  check('the dates come from the shell, not a second reading of the address', /qAll\(/.test(code) && !/location\.hash/.test(code));
}

/* The pure parts, without a browser. */
{
  globalThis.window ??= globalThis; globalThis.document ??= { createElement: () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, append() {}, setAttribute() {}, addEventListener() {} }), addEventListener() {}, documentElement: { dataset: {}, style: {}, classList: { add() {}, contains: () => false } }, querySelector: () => null, querySelectorAll: () => [], body: { classList: { contains: () => false } } };
  globalThis.location ??= { hash: '', search: '', href: 'http://localhost/' }; globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} }); globalThis.addEventListener ??= () => {};
  const m = await import('../api/public/charging.js').catch((e) => ({ _err: e }));
  if (m._err) check('the page module loads on its own', false, String(m._err));
  else {
    check('perUnit: cost over units, and null where any amount is missing, nothing was used or nothing was paid',
      m.perUnit(126, 100, 0) === 1.26 && m.perUnit(126, 100, 1) === null && m.perUnit(126, 0, 0) === null && m.perUnit(null, 100, 0) === null);
    const side = m.walletSides([{ balance: 10.5 }, { balance: -4.25 }, { balance: 0 }, { balance: null }, { balance: -1 }]);
    check('walletSides: credit and debt apart, a wallet with no balance in neither', JSON.stringify(side) === JSON.stringify({ credit: 10.5, credit_n: 1, owed: 5.25, owed_n: 2 }), JSON.stringify(side));
  }
}

console.log('\non a phone');
{
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await pg.goto(`${base}/#charging`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await pg.waitForTimeout(6000);
  const doc = await pg.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  const txt = await pg.evaluate(() => document.body.innerText);
  check('it does not slide sideways on a phone', doc[0] <= doc[1] + 1, String(doc));
  check('the phone draws its own Charging screen, not the fallback', !/Built for a bigger screen/.test(txt) && /Charging cost yesterday|No charge and no booking|Nothing read yet today/.test(txt), txt.slice(0, 300));
  check('under the product\'s name for the page, not the router\'s word for it', /Charging/.test(txt) && !/^\s*charging\s*$/m.test(txt));
  check('with nothing thrown', !errs.length, JSON.stringify(errs));
  await ctx.close();
}

await browser.close();
srv.close();
console.log(`\n${fail ? '✗' : '✓'} charging_page: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

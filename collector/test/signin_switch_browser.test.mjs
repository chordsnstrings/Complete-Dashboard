/* THE MOMENT SIGNING IN BECOMES REQUIRED, AND WHAT A BROWSER KEEPS, IN CHROMIUM.
   ═════════════════════════════════════════════════════════════════════════
   Before the switch the app is open to everybody, so on that day every open page
   is a visitor's and every browser holds figures read by nobody in particular.
   Measured on 2026-12-28: an open list stayed on the screen until it was pressed,
   a half-typed form was thrown away by the first background read, everybody was
   told "your session ended" who never had one, and what the browser had kept was
   still painted, with no signal, for a visitor who was no longer let in. Two
   people of one role at one computer shared one offline copy.

   REAL SERVER, REAL WORKER, MADE-UP COMPANY (signin_company.mjs). "The server is
   gone" is the server cutting every connection, which is what no signal is to a
   page. A minute's wait is the browser's own clock moved on.

   TAKEN OUT, AND SEEN TO FAIL (2026-12-28), each alone:
     · access.js watchDoor() not called, or typedHere() → false: the line over the
       half-typed cash form never comes, and the run ends there;
     · access.js partitionStorage without its first line: "nothing kept is left…";
     · middleware.js scopeOf without the person: "the second accountant…";
     · access.js forgetIfExpired() emptied: "…once their session could not live";
     · access.js asLastKnown() emptied: "…under their own name";
     · access.js mayDraw() without the kept check: "…with no connection it says
       that, and shows no name";
     · access.js fileLinks() not called, middleware.js redirect kept: "a file to
       save, pressed after the session ended…". */
import { launchChromium } from './browser.mjs';
import { bootCompany, signedInAs, PW } from './signin_company.mjs';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { if (ok) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${extra}`); } };
const C = await bootCompany();
const { base, people, db, wire } = C;
const browser = await launchChromium();
const thrown = [];
const SHOTS = process.env.SIGNIN_SHOTS;
const picture = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };
let ip = 20;
async function windowOf(role, { phone = false, sw = 'block', clock = false, dark = false } = {}) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1500, height: 950 }, serviceWorkers: sw, colorScheme: dark ? 'dark' : 'light', acceptDownloads: true });
  if (role) await signInto(ctx, role);
  const p = await ctx.newPage(); p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => thrown.push(`${role} ${String(e).slice(0, 200)}`));
  if (clock) await p.clock.install();
  p.at = (hash) => `${base}/${phone ? '?ui=phone' : ''}#${hash}`;
  return p;
}
async function signInto(ctx, role) {
  const A = await signedInAs(base, people[role].email, `10.0.3.${ip++}`);
  await ctx.addCookies(Object.entries(A.jar).map(([name, value]) => ({ name, value, url: base })));
}
/* What this browser holds: the page's store, and the worker's copies. */
const held = (p) => p.evaluate(async () => {
  const mine = Object.keys(localStorage).filter((k) => k.startsWith('fleet.swr.v')).length;
  let copies = []; const scopes = new Set();
  for (const k of (await caches.keys()).filter((n) => /-data/.test(n))) {
    const c = await caches.open(k);
    for (const r of await c.keys()) { const u = new URL(r.url).pathname; if (u.startsWith('/__')) continue; copies.push(u); scopes.add((await c.match(r, { ignoreVary: true })).headers.get('x-fm-scope')); }
  }
  return { mine, copies: copies.length, scopes: [...scopes] };
});
/* The month the made-up fleet drove in. */
const AUGUST = 'drivers?from=2026-08-01&to=2026-08-31';
const shown = (p) => p.evaluate(() => document.body.innerText);

console.log('\n1 · the switch, under pages visitors had open');
for (const phone of [false, true]) {
  const on = phone ? 'the phone' : 'the computer';
  await C.mode('open');
  const cash = await windowOf(null, { phone, clock: true });
  await cash.goto(cash.at('deposits')); await cash.waitForSelector(phone ? '.m-amount' : '.depamount');
  await cash.locator(phone ? '.m-amount' : '.depamount').fill('88.75');
  const cost = await windowOf(null, { phone, clock: true });
  await cost.goto(cost.at('record-cost')); await cost.waitForSelector('.g-form input[type=text]:visible');
  const text = cost.locator('.g-form input[type=text]:visible').first(); await text.fill('made-up supplier');
  const list = await windowOf(null, { phone, clock: true });
  await list.goto(list.at(AUGUST)); await list.waitForFunction(() => /Tariq Afzal/.test(document.body.innerText));
  await C.mode('enforced');
  await Promise.all([cash, cost, list].map((p) => p.clock.runFor(61_000)));

  await cash.waitForSelector('.access-bar');
  check(`a half-typed cash form on ${on} stays, and the page says what happened`, /FleetMirror now asks everyone to sign in/.test(await cash.textContent('.access-bar'))
    && await cash.locator(phone ? '.m-amount' : '.depamount').inputValue() === '88.75' && !/ended/.test(await cash.textContent('.access-bar')));
  const bar = await cash.evaluate(() => { const b = document.querySelector('.access-bar'); const r = b.getBoundingClientRect(); return { w: r.width, out: document.documentElement.scrollWidth > innerWidth, h: b.querySelector('button').getBoundingClientRect().height, size: parseFloat(getComputedStyle(b).fontSize) }; });
  check('…in a line that fits, with a button a thumb can press', !bar.out && bar.h >= 40 && bar.size >= 12, JSON.stringify(bar));
  await picture(cash, `switch-cash-${phone ? 390 : 1500}`);
  await cost.waitForSelector('.access-bar');
  check(`a half-typed cost form on ${on} stays too`, await text.inputValue() === 'made-up supplier' && /now asks everyone/.test(await cost.textContent('.access-bar')));
  await picture(cost, `switch-cost-${phone ? 390 : 1500}`);
  await list.waitForURL(/\/signin\?/);
  const u = new URL(list.url()).searchParams;
  check(`a list left open on ${on} leads to the sign-in page`, u.get('why') === 'required' && u.get('back').includes('#drivers'), list.url());
  await list.waitForFunction(() => /now asks everyone to sign in/i.test(document.body.innerText));
  check('…which says why, and does not say that a session ended', !/session ended/i.test(await shown(list)));
  await picture(list, `switch-list-${phone ? 390 : 1500}`);

  /* …and the form goes on, for the person who signs in on it. */
  await cash.locator('.access-bar button').click(); await cash.waitForSelector('.access-signin');
  await picture(cash, `switch-box-${phone ? 390 : 1500}`);
  await cash.fill('#ac-who', people.CLK.email); await cash.fill('#ac-pw', PW); await cash.click('.access-signin .ac-go');
  await cash.waitForSelector('.access-signin', { state: 'detached' });
  check('…signing in on it leaves the form as it was, and the line goes', await cash.locator('.access-bar').count() === 0 && await cash.locator(phone ? '.m-amount' : '.depamount').inputValue() === '88.75');
  for (const p of [cash, cost, list]) await p.context().close();
}

console.log('\n2 · what was kept while the app was open to everybody');
for (const phone of [false, true]) {
  await C.mode('open');
  const v = await windowOf(null, { phone, sw: 'allow' });
  await v.goto(v.at(AUGUST)); await v.waitForFunction(() => /Tariq Afzal/.test(document.body.innerText));
  await v.waitForFunction(() => navigator.serviceWorker.controller || navigator.serviceWorker.ready);
  await v.waitForTimeout(300); await v.reload(); await v.waitForFunction(() => /Tariq Afzal/.test(document.body.innerText)); await v.waitForTimeout(600);
  const before = await held(v);
  check(`a visitor's figures are kept on ${phone ? 'the phone' : 'the computer'} while signing in is optional, as before`, before.mine > 0 || before.copies > 0, JSON.stringify(before));
  await C.mode('enforced');
  await v.goto('about:blank'); await v.goto(v.at(AUGUST)); await v.waitForURL(/\/signin\?/); await v.waitForTimeout(500);
  const after = await held(v);
  check('…and nothing kept is left the moment the app learns that signing in is required', after.mine === 0 && after.copies === 0, JSON.stringify(after));
  wire.cut = true;
  await v.goto(v.at(AUGUST)).catch(() => {}); await v.waitForTimeout(1500);
  check('…with no connection it says that, and shows no name', /cannot be reached/i.test(await shown(v)) && !/Tariq Afzal/.test(await shown(v)), (await shown(v)).slice(0, 200));
  await picture(v, `away-${phone ? 390 : 1500}`);
  wire.cut = false;
  await v.context().close();
}

console.log('\n3 · one computer, two accountants');
{
  await db.query(`INSERT INTO access_user (email, email_norm, name, status, password_hash, password_changed_at, last_login_at) SELECT 'fin2@example.test','fin2@example.test','Made-up Second',status,password_hash,now(), now() FROM access_user WHERE email=$1`, [people.FIN.email]);
  await db.query("INSERT INTO access_grant (user_id, role_code, reason) SELECT id, 'FIN','office staff' FROM access_user WHERE email='fin2@example.test'");
  people.FIN2 = { email: 'fin2@example.test' };
  /* A page of figures: a page of cash or of pay is never kept at all
     (middleware.js NO_STORE). */
  const MONTH = 'platforms?from=2026-08-01&to=2026-08-31'; const OURS = /of bookings and AED/;
  const p = await windowOf('FIN', { sw: 'allow' });
  await p.goto(p.at(MONTH)); await p.waitForFunction(() => /of bookings and AED/.test(document.body.innerText));
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(300);
  await p.reload(); await p.waitForFunction(() => /of bookings and AED/.test(document.body.innerText)); await p.waitForTimeout(800);
  const first = await held(p);
  check('the first accountant’s figures are kept for them, under their own mark', first.copies > 0 && first.scopes.length === 1 && /^u\d+\./.test(first.scopes[0]), JSON.stringify(first));
  wire.cut = true;
  await p.reload().catch(() => {}); await p.waitForTimeout(1500);
  await picture(p, 'offline-own-1500');
  check('with no connection they still see their own kept figures, under their own name', OURS.test(await shown(p)) && /Made-up Accountant/.test(await shown(p)), (await shown(p)).slice(0, 300));
  wire.cut = false;
  await signInto(p.context(), 'FIN2');
  await p.goto('about:blank'); await p.goto(p.at(MONTH)); await p.waitForFunction(() => /of bookings and AED/.test(document.body.innerText)); await p.waitForTimeout(800);
  const second = await held(p);
  check('the second accountant, of the same role, finds nothing of the first’s', second.scopes.length <= 1 && second.scopes[0] !== first.scopes[0], JSON.stringify(second));
  /* …until the session could not be alive any longer. */
  wire.cut = true;
  await p.evaluate(() => localStorage.setItem('fleet.swr.until', String(Date.now() - 1000)));
  await p.reload().catch(() => {}); await p.waitForTimeout(1500);
  const late = await shown(p);
  check('…and nobody’s are shown once their session could not live any longer', !OURS.test(late) && /cannot be reached/i.test(late), late.slice(0, 200));
  wire.cut = false;
  await p.context().close();
}

console.log('\n4 · a file, pressed after the session ended');
{
  const p = await windowOf('FIN');
  await p.goto(p.at(AUGUST)); await p.waitForFunction(() => /Tariq Afzal/.test(document.body.innerText));
  await p.waitForLoadState('networkidle');
  await p.evaluate(() => { document.body.insertAdjacentHTML('afterbegin', '<p><a id="save" href="/api/export/trips.csv" download>file</a> <a id="tab" href="/api/ledger/receipt/ab12" target="_blank">photo</a></p>'); });
  await C.endSession('FIN');
  const [tab] = await Promise.all([p.context().waitForEvent('page'), p.click('#tab')]);
  await tab.waitForURL(/\/signin\?/);
  check('a picture that opens in a new tab opens the sign-in page there, never computer text', new URL(tab.url()).searchParams.get('why') === 'expired' && !/"error"/.test(await shown(tab)), tab.url());
  await tab.fill('input[autocomplete="username"], input[type=email]', people.FIN.email); await tab.fill('input[type=password]', PW); await tab.keyboard.press('Enter');
  await tab.waitForURL(/\/api\/ledger\/receipt\/ab12/);
  check('…and after it the picture’s own address, which answers in a sentence', !/"error"/.test(await shown(tab)) && /[a-z] [a-z]/.test(await shown(tab)), (await shown(tab)).slice(0, 200));
  await tab.close();
  await C.endSession('FIN');
  await p.click('#save'); await p.waitForSelector('.access-signin');
  check('a file to save, pressed after the session ended, asks on the page', p.url().includes('#drivers'));
  await p.fill('#ac-pw', PW);
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('.access-signin .ac-go')]);
  check('…and is saved after the sign-in', /\.csv$/.test(d.suggestedFilename()), d.suggestedFilename());
  await p.context().close();
}
check('nothing was thrown on any page', !thrown.length, thrown.join(' | '));
await browser.close(); await C.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

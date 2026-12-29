/* SIGN-IN, FROM THE PAGE'S SIDE, IN CHROMIUM: THE BOXES THAT ASK.
   ═════════════════════════════════════════════════════════════════════════
   Measured on 2026-12-28 with every role on a practice copy. A clerk's session
   that ended under a half-typed cash entry sent them to the sign-in page and the
   entry was gone; the HR list import and saving a login ended in the word
   "stepup", so the two people whose job they are could not do them; a form with a
   fetch of its own printed "signin". access.js now answers both questions under
   fetch() itself. This file does what those people did, on the computer and on
   the phone, against the real gate.

   REAL SERVER, MADE-UP COMPANY (signin_company.mjs). Nothing here can send.

   TAKEN OUT, AND SEEN TO FAIL (2026-12-28), each alone, all in access.js unless
   another file is named:
     · the `error === 'stepup'` branch of send(): "the HR list asks the HR
       officer to confirm" (its box never opens, and the run ends there);
     · `h.set('x-fm-csrf', csrf())` in go() only when it is not there: "…each goes
       on after it" (the header of the ended session goes again);
     · signedOut() leaving the page for a change too: "a box opens on the page";
     · adopt() without the other person: "somebody else signing in";
     · askingIn / confirming not shared: "three requests at once open one box";
     · typedHere() → false: "a background read … keeps the page";
     · whyOut() back to 'expired': "…never had a session";
     · settings.js adminPanel without its first lines: "Settings asks a signed-in
       person for no token";
     · data.js api() without `status` on its error: "there is no such thing". */
import { launchChromium } from './browser.mjs';
import { bootCompany, signedInAs, PW, svc } from './signin_company.mjs';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { if (ok) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${extra}`); } };
const C = await bootCompany();
const { base, people, db } = C;
const browser = await launchChromium();
const thrown = [];
let ip = 20;
/* A window of the person's own, already signed in (or nobody's). */
async function windowOf(role, { phone = false, sw = 'block', dark = false } = {}) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1500, height: 950 }, serviceWorkers: sw, colorScheme: dark ? 'dark' : 'light' });
  if (role) { const A = await signedInAs(base, people[role].email, `10.0.2.${ip++}`); await ctx.addCookies(Object.entries(A.jar).map(([name, value]) => ({ name, value, url: base }))); }
  const p = await ctx.newPage(); p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => thrown.push(`${role} ${String(e).slice(0, 200)}`));
  p.sent = [];
  p.on('request', (r) => { if (r.url().includes('/api/') && !['GET', 'HEAD'].includes(r.method())) p.sent.push({ m: r.method(), at: r.url().replace(base, '').split('?')[0], body: r.postData(), key: r.headers()['x-request-key'] }); });
  p.go = async (hash, wait) => { await p.goto(`${base}/${phone ? '?ui=phone' : ''}#${hash}`); await p.waitForSelector(wait, { timeout: 20000 }); };
  return p;
}
const to = (p, at) => p.sent.filter((r) => r.at === at);
const signInBox = '.access-signin'; const confirmBox = '.access-dialog:not(.access-signin)';
async function signInThere(p, email = null) {
  await p.waitForSelector(signInBox);
  if (email) await p.fill('#ac-who', email);
  await p.fill('#ac-pw', PW); await p.click(`${signInBox} .ac-go`);
}
/* A picture, for the form that will not go without one: a corner of the page. */
const count = async () => (await db.query("SELECT count(*)::int n FROM driver_ledger")).rows[0].n;
const fillCash = async (p, phone, amount) => {
  const f = p.locator(phone ? '.m-form' : '.depform').first();
  await f.locator('input[type=search]').fill('Tariq Afzal'); if (phone) await f.locator('.m-pick').first().click(); else await f.locator('input[type=search]').press('Tab');
  await f.locator(phone ? '.m-amount' : '.depamount').fill(String(amount));
  await f.locator('input[type=text]').last().fill('hand-in at the office');
  await f.locator('input[type=file]').first().setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: await p.screenshot({ clip: { x: 0, y: 0, width: 60, height: 60 } }) });
  await p.waitForFunction(() => /[0-9] ?KB|ready|attached/i.test([...document.querySelectorAll('.depform, .m-form')][0].textContent), null, { timeout: 3000 }).catch(() => {});
  return f;
};

for (const phone of [false, true]) {
  const on = phone ? 'the phone' : 'the computer';
  const aed = phone ? 64.25 : 120.5;                 // a second hand-in of one amount on one day is asked about
  console.log(`\n${phone ? 2 : 1} · the session ends under a half-typed hand-in, on ${on}`);
  const p = await windowOf('CLK', { phone });
  await p.go('deposits', phone ? '.m-form' : '.depform');
  const f = await fillCash(p, phone, aed);
  const before = await count();
  await C.mode('enforced');
  await C.endSession('CLK');
  await f.getByRole('button', { name: 'Preview' }).click();
  await p.waitForSelector(signInBox);
  check('a box opens on the page, and the page stays', p.url().endsWith('#deposits') && Number(await f.locator(phone ? '.m-amount' : '.depamount').inputValue()) === aed);
  check('…it says who the page belongs to, and that they are signed out', /You are signed out/.test(await p.textContent(signInBox)) && /Made-up Cashier/.test(await p.textContent(signInBox)));
  if (phone) {
    const small = await p.evaluate((s) => [...document.querySelectorAll(`${s} button, ${s} input, ${s} a`)].filter((e) => e.offsetParent && (e.tagName === 'A' ? 0 : e.getBoundingClientRect().height < 44)).map((e) => e.textContent || e.id), signInBox);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    check('…it fits the phone, with nothing under 44 px', !small.length && !wide, small.join());
  }
  await p.fill('#ac-pw', 'not this one at all'); await p.click(`${signInBox} .ac-go`);
  await p.waitForFunction((s) => document.querySelector(`${s} .ac-msg`).textContent, signInBox);
  check('…a wrong password is said without saying whether the account exists', /do not match an account/.test(await p.textContent(`${signInBox} .ac-msg`)));
  await p.locator(signInBox).getByRole('button', { name: 'Cancel' }).click();
  await p.waitForFunction(() => /Not sent/.test(document.querySelector('#view, main, body').textContent));
  check('Cancel: nothing was sent, it says so, and the form is as it was typed', await count() === before
    && Number(await f.locator(phone ? '.m-amount' : '.depamount').inputValue()) === aed && (phone ? /Tariq Afzal/.test(await f.locator('.m-picked').textContent()) : await f.locator('input[type=search]').inputValue() === 'Tariq Afzal'));
  check('…a line at the top offers the sign-in again', await p.locator('.access-bar').count() === 1);
  await p.locator('.access-bar button').click();
  await signInThere(p); await p.waitForSelector(signInBox, { state: 'detached' });
  check('signing in from that line takes it away', await p.locator('.access-bar').count() === 0);
  await C.endSession('CLK');
  p.sent.length = 0;
  await f.getByRole('button', { name: 'Preview' }).click();
  await signInThere(p);
  /* Not the menu's: its section "Record" is on every page. */
  await p.waitForFunction(() => { const b = [...document.querySelectorAll('button')].find((x) => /^(Save|Yes, save|Save hand-in|Record)/.test(x.textContent.trim()) && !x.closest('#rail') && x.offsetParent && !x.disabled); return Boolean(b); });
  const pics = to(p, '/api/ledger/receipt');
  check('the picture goes again by itself, once, under the same key, and the page goes on', pics.length === 2 && pics[0].key && pics[0].key === pics[1].key && to(p, '/api/ledger/entry').length === 1, JSON.stringify(p.sent));
  await C.endSession('CLK'); p.sent.length = 0;
  await f.getByRole('button', { name: /^(Save|Yes, save|Save hand-in|Record)/ }).last().click();
  await signInThere(p);
  await p.waitForFunction(() => document.querySelectorAll('.access-signin').length === 0); await p.waitForTimeout(700);
  const tries = to(p, '/api/ledger/entry');
  check('the same entry goes again by itself, once, as it was', tries.length === 2 && tries[0].body === tries[1].body && tries[0].key && tries[0].key === tries[1].key, JSON.stringify(tries));
  check('…and it is saved once, in the name of the person who signed in', await count() === before + 1
    && (await db.query('SELECT entered_by FROM driver_ledger ORDER BY id DESC LIMIT 1')).rows[0].entered_by === people.CLK.email, String(await count()));
  await p.context().close();
}

console.log('\n3 · somebody else signs in, and several requests at once');
{
  const p = await windowOf('CLK');
  await p.go('deposits', '.depform');
  const f = await fillCash(p, false, 77);
  const before = await count();
  await C.endSession('CLK'); p.sent.length = 0;
  await f.getByRole('button', { name: 'Preview' }).click();
  await signInThere(p, people.FIN.email);
  await p.waitForSelector('.access-bar');
  const said = await p.textContent('body');
  check('somebody else signing in is told whose page it is, and nothing is sent', /Made-up Accountant is signed in now\. This page was opened by Made-up Cashier/.test(said) && p.sent.filter((x) => /ledger/.test(x.at)).length === 1 && await count() === before, JSON.stringify(p.sent));
  check('…and the form still holds what was typed', Number(await f.locator('.depamount').inputValue()) === 77);
  await p.locator('.access-bar').getByRole('button', { name: 'Reload the page' }).click();
  await p.waitForFunction(() => /Made-up Accountant/.test(document.querySelector('.depform')?.textContent || document.body.textContent) && !document.querySelector('.access-bar'));
  check('…"Reload the page" draws it for them', true);

  await p.waitForSelector('.depform'); await fillCash(p, false, 5);
  await C.endSession('FIN');
  p.sent.length = 0;
  const done = p.evaluate(() => Promise.all([1, 2, 3].map((n) => fetch('/api/ledger/entry', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fm-csrf': decodeURIComponent(/fm_csrf=([^;]+)/.exec(document.cookie)?.[1] || '') }, body: JSON.stringify({ n, dry_run: true }) }).then((r) => r.status))));
  await p.waitForSelector(signInBox); await p.waitForTimeout(400);
  check('three requests at once open one box', await p.locator('dialog').count() === 1);
  await signInThere(p); const st = await done;
  check('…and each goes on after it', st.every((s) => s !== 401 && s !== 403) && to(p, '/api/ledger/entry').length === 6, `${st} ${to(p, '/api/ledger/entry').length}`);
  await p.context().close();
}

console.log('\n4 · a background read, with something typed and with nothing');
{
  const p = await windowOf('CLK');
  await p.go('deposits', '.depform');
  await fillCash(p, false, 42);
  await C.endSession('CLK');
  await p.evaluate(() => { import('/data.js').then((m) => m.api('/api/ledger/recorders')).catch((e) => { window.said = e.message; }); });
  await p.waitForSelector('.access-bar');
  check('a background read, with something typed, keeps the page and says it at the top', p.url().endsWith('#deposits') && /You are signed out\. Sign in to go on/.test(await p.textContent('.access-bar')) && Number(await p.locator('.depamount').inputValue()) === 42);
  await p.context().close();

  const q = await windowOf('FIN');
  await q.go('drivers', 'table');
  await C.endSession('FIN');
  await q.locator('#dq').fill('Tariq');
  await q.evaluate(() => { location.hash = '#payouts'; });
  await q.waitForURL(/\/signin\?/);
  const u = new URL(q.url()).searchParams;
  check('with nothing typed (a search box is not typing) it goes to the sign-in page, and says the session ended', u.get('why') === 'expired', q.url());
  await q.waitForSelector('input[type=password]');
  await q.locator('input[autocomplete="username"], input[type=email]').first().fill(people.FIN.email); await q.locator('input[type=password]').first().fill(PW);
  await q.keyboard.press('Enter');
  await q.waitForURL(/#payouts$/);
  check('…and comes back to the same place', true);
  await q.context().close();
}

console.log('\n5 · "Confirm it is you" for the people whose job it is');
{
  const p = await windowOf('HRO');
  await p.go('hr-roster', 'input[type=file]');
  await C.longAgo(); p.sent.length = 0;
  const file = Buffer.from('PK made-up, not a workbook, but the same bytes twice');
  await p.locator('input[type=file]').first().setInputFiles({ name: 'export of 2026-12-20.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: file });
  await p.getByRole('button', { name: /^Preview/ }).click();
  await p.waitForSelector(confirmBox);
  check('the HR list asks the HR officer to confirm, in a box', /Confirm it is you/.test(await p.textContent(confirmBox)));
  await p.locator(confirmBox).getByRole('button', { name: 'Cancel' }).click();
  await p.waitForFunction(() => /you did not confirm it is you/i.test(document.querySelector('#view').textContent));
  check('…Cancel sends nothing, and says why', to(p, '/api/hr-roster/preview').length === 1);
  await p.getByRole('button', { name: /^Preview/ }).click();
  await p.fill('#ac-stepup', PW); await p.locator(confirmBox).getByRole('button', { name: 'Confirm' }).click();
  await p.waitForFunction(() => /cannot be imported|This file/.test(document.querySelector('#view').textContent));
  const t = to(p, '/api/hr-roster/preview');
  check('…and after the password the same file goes again and is read', t.length === 3 && t[1].body === t[2].body, `${t.length}`);
  check('…the answer is the server’s sentence, never a code word', !/\b(stepup|signin|unauthorized|admin token)\b/.test(await p.textContent('#view')));
  await p.route('**/api/hr-roster/preview*', (r) => r.abort());
  await p.getByRole('button', { name: /^Preview/ }).click();
  await p.waitForFunction(() => /The connection dropped/.test(document.querySelector('#view').textContent));
  check('…and with the connection gone it says that, and says nothing about the file', !/Failed to fetch|cannot be imported/.test(await p.textContent('#view')));
  await p.context().close();

  const s = await windowOf('CON');
  await s.go('settings', '#saveAll');
  check('Settings asks a signed-in person for no token', !/admin token/i.test(await s.textContent('body')) && await s.locator('#admin-access, #adminTok').count() === 0);
  check('…and offers only the buttons their role may press', await s.locator('#runTesla').isVisible() && await s.locator('#runInc').isVisible() && !await s.locator('#runAnalyst').isVisible());
  await C.longAgo(); s.sent.length = 0;
  await s.locator('input[data-k]').first().evaluate((i) => { for (let d = i.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; });
  await s.locator('input[data-k]').first().fill('made-up-client-id');
  await s.click('#saveAll');
  await s.waitForSelector(confirmBox); await s.fill('#ac-stepup', PW); await s.keyboard.press('Enter');
  await s.waitForFunction(() => /saved 1 setting/.test(document.body.textContent), null, { timeout: 8000 }).catch(() => {});
  const w = to(s, '/api/settings');
  check('a login is saved after the box, by one press', w.length === 2 && w[0].body === w[1].body && w[0].key === w[1].key, JSON.stringify(w));
  await s.waitForSelector('#runInc'); await s.click('#runInc');
  await s.waitForFunction(() => /queued|waiting to run/i.test(document.querySelector('#setNote').textContent));
  check('"Collect latest now" works, and answers in words', /Latest days queued|already waiting/.test(await s.textContent('#setNote')), await s.textContent('#setNote'));
  await s.getByRole('button', { name: 'Make a Tesla sign-in link' }).click();
  await s.waitForFunction(() => /client ID is not saved/.test(document.body.textContent));
  check('…and the Tesla link says what is missing', true);
  await s.context().close();
}

console.log('\n5b · the box for an Owner with a second step, and for a passkey');
{
  const send = (p) => p.evaluate(() => { window.st = null; fetch('/api/ledger/entry', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"dry_run":true}' }).then((r) => { window.st = r.status; }); });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addCookies(Object.entries(C.owner.jar).map(([name, value]) => ({ name, value, url: base })));
  const o = await ctx.newPage(); o.setDefaultTimeout(12000); o.on('pageerror', (e) => thrown.push(`OWN ${String(e).slice(0, 200)}`));
  await o.goto(`${base}/#deposits`); await o.waitForSelector('.depform');
  await C.endSession('OWN'); await send(o); await signInThere(o);
  await o.waitForSelector('#ac-code');
  check('after the password the box asks for the code', /six digits from your authenticator app/.test(await o.textContent(signInBox)));
  await o.fill('#ac-code', '000000'); await o.click(`${signInBox} .ac-go`);
  await o.waitForFunction(() => document.querySelector('.ac-msg')?.textContent.length > 5);
  check('…a wrong code is said, and the box stays', /code/i.test(await o.textContent(`${signInBox} .ac-msg`)) && await o.locator('#ac-code').count() === 1, await o.textContent(`${signInBox} .ac-msg`));
  await o.fill('#ac-code', C.ownerCode()); await o.click(`${signInBox} .ac-go`);
  await o.waitForFunction(() => window.st);
  check('…and with the right one the change goes again', ![401, 403].includes(await o.evaluate(() => window.st)) && !await o.locator('dialog').count(), String(await o.evaluate(() => window.st)));
  await ctx.close();

  /* A passkey needs a name for its site, not a number: the same server as localhost. */
  const at = base.replace('127.0.0.1', 'localhost'); process.env.PUBLIC_URL = at; await svc.setConfig(db, 'passkeys', 'on'); svc.bumpAccess();
  const A = await signedInAs(base, people.CLK.email, '10.0.2.90');
  const c2 = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  await c2.addCookies(Object.entries(A.jar).map(([name, value]) => ({ name, value, url: at })));
  const k = await c2.newPage(); k.setDefaultTimeout(12000);
  const cdp = await c2.newCDPSession(k); await cdp.send('WebAuthn.enable', { enableUI: false });
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await k.goto(`${at}/#deposits`); await k.waitForSelector('.depform');
  await k.evaluate(() => { Promise.all([import('/signin_methods.js'), import('/access.js')]).then(([m, a]) => m.registerPasskey(a.post, { name: 'made-up' })).then(() => { window.kept = 'yes'; }, (e) => { window.kept = e.message; }); });
  await k.waitForSelector(confirmBox); await k.fill('#ac-stepup', PW); await k.keyboard.press('Enter');
  await k.waitForFunction(() => window.kept);
  check('adding a passkey asks to confirm, and goes on after it', await k.evaluate(() => window.kept) === 'yes', await k.evaluate(() => window.kept));
  await C.endSession('CLK'); await send(k); await k.waitForSelector(signInBox);
  await k.getByRole('button', { name: 'Use a passkey' }).click();
  await k.waitForFunction(() => window.st);
  check('a passkey signs in from the box, and the change goes again', ![401, 403].includes(await k.evaluate(() => window.st)) && !await k.locator('dialog').count(), String(await k.evaluate(() => window.st)));
  delete process.env.PUBLIC_URL;
  await c2.close();
}

console.log('\n6 · THE WALK: the page can ask, for every address the server may ask on');
{
  const { STEPUP_CAPS } = await import('../api/access/middleware.js');
  const { allEntries } = await import('../api/access/manifest.js');
  const caps = (e) => [e.cap, ...(e.capAny || []), ...(e.fourEyes ? [e.fourEyes.commit, e.fourEyes.propose] : []), ...(e.capBy ? [...Object.values(e.capBy.map), e.capBy.default] : [])];
  const list = [...allEntries().filter((e) => e.stepup || caps(e).some((c) => STEPUP_CAPS.has(c))).map((e) => [e.method, e.path]),
    ['POST', '/api/ledger/entry'], ['POST', '/api/money/hotel-payment'], ['POST', '/api/access/users'], ['POST', '/api/access/users/1'], ['POST', '/api/access/grants'], ['POST', '/api/access/config'],
    ['POST', '/api/access/reviews/1/attest'], ['POST', '/api/auth/phone'], ['POST', '/api/auth/totp/disable'], ['POST', '/api/auth/passkey/register/options']];
  for (const phone of [false, true]) {
    const p = await windowOf('CON', { phone });
    await p.go('account', '#view:visible, main:visible, #mview:visible, h1:visible');
    /* The server's two answers, one after the other: this half is about the page. */
    const asked = new Set();
    await p.route('**/api/**', (r) => {
      const u = new URL(r.request().url()).pathname; const h = r.request().headers()['x-walk'];
      if (u === '/api/auth/stepup') return r.fulfill({ json: { ok: true } });
      if (!h) return r.continue();
      if (asked.has(h)) return r.fulfill({ json: { ok: true, body: r.request().postData() } });
      asked.add(h); return r.fulfill({ status: 403, json: { error: 'stepup', detail: 'Confirm it is you to continue.' } });
    });
    const wrong = [];
    for (const [m, path] of list) {
      const at = path.replace(/:\w+/g, '1');
      const going = p.evaluate(([m2, a]) => fetch(a, { method: m2, headers: { 'content-type': 'application/json', 'x-walk': `${m2}${a}` }, ...(m2 === 'GET' ? {} : { body: JSON.stringify({ said: a }) }) }).then(async (r) => [r.status, await r.text()]), [m, at]);
      const box = await p.waitForSelector(confirmBox, { timeout: 4000 }).catch(() => null);
      if (!box) { wrong.push(`${m} ${at}: no box`); await going; continue; }
      await p.fill('#ac-stepup', 'x'); await p.keyboard.press('Enter');
      const [st, text] = await going;
      if (st !== 200 || (m !== 'GET' && !text.includes(at))) wrong.push(`${m} ${at}: ${st}`);
    }
    check(`${list.length} addresses asked and sent again, on ${phone ? 'the phone' : 'the computer'}`, !wrong.length, wrong.join(' | '));
    await p.context().close();
  }
}

console.log('\n7 · while signing in is optional, a visitor meets what they always met');
{
  await C.mode('open');
  const v = await windowOf(null);
  await v.go('settings', '#saveAll');
  check('Settings still shows a visitor the token', /admin token/i.test(await v.textContent('body')));
  const none = await v.evaluate(async () => { try { await (await import('/data.js')).api('/api/driver/profile?id=nobody-has-this'); return null; } catch (e) { return { status: e.status, words: e.message }; } });
  check('a page can tell "there is no such thing" from a failed read, and the words carry no number', none?.status === 404 && none.words === 'driver not found', JSON.stringify(none));
  await v.go('deposits', '.depform');
  await v.evaluate(() => { fetch('/api/auth/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => { window.st = r.status; }); });
  await v.waitForFunction(() => window.st);
  check('…and no box opens on them', await v.locator('dialog').count() === 0 && !v.url().includes('/signin'), String(await v.evaluate(() => window.st)));
  check('a visitor who never had a session is not told that it ended', await v.evaluate(async () => (await import('/access.js')).whyOut('enforced')) === 'required');
  await v.context().close();
}
check('nothing was thrown on any page', !thrown.length, thrown.join(' | '));
await browser.close(); await C.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

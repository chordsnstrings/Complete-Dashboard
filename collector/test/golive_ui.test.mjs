/* THE PAGES OF GOING LIVE, as an Owner, an Access admin and a visitor use them.
   ═════════════════════════════════════════════════════════════════════════
   A real browser on the real access layer and a database built from every schema
   file (test/golive_world.mjs; the rest of the product is the practice server).
   Nothing can leave: the e-mails and texts are two arrays, and this suite reads
   them to see what a press of a button really sent. Rules: test/golive.test.mjs.

   One day, in order: a list is pasted, a wrong word asked about, the good lines
   invited and sent; the Approvals are done with one press; the readiness page is
   worked to "Everything" that an Owner can do; a day is chosen; a visitor on the
   desktop and the phone reads it and asks for an account; the switch is pressed;
   the page then says who got in, and one press makes it optional again.

   REVERSIONS, each run on 2026-12-28 and each failing as named:
     A  golive_invite.js: save without the words answered (drop the `words` box)
          → "a word that is no role is asked about, with a proposal"
     A2 golive_invite.js asked(): drop fleetSaid → "a fleet nobody knows never turns into every fleet"
     B  app.js accountBox(): drop the noticeBand import → "every page says it"
     C  golive_send.js: say "Sent" for a refused address → "what did not leave is said"
     D  access.css: drop the rule for html:has(body.gl-printing) → "no slip is cut off on the phone"
     E  golive.js switchPanel: post without the confirmation → "one press asks first"
     G  access.js closedBlock(): drop `later` → "somebody whose role starts later reads which and when"
     F  accessadmin.js grantFields: always say "starts at once" → "the Access admin reads who it waits for" */
import { world } from './golive_world.mjs';
import { launchChromium } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x) => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x === undefined ? '' : JSON.stringify(x).slice(0, 600)}`)); };
const W = await world({ pages: true });
const { db, svc } = W;
await W.person('owner1@example.test', 'Test Owner One', ['OWN'], { twostep: true, seen: true });
await W.person('access@example.test', 'Test Access', ['ACC'], { twostep: true, seen: true });
await W.person('person1@example.test', 'Test Cashier', ['CLK'], { seen: true });
const owner = await W.signIn('owner1@example.test'); const acc = await W.signIn('access@example.test');

const browser = await launchChromium();
const open = async (who, path, { width = 1500, ui = '', theme = 'light' } = {}) => {
  /* The phone build loads itself a second time on the first visit of a browser, when its worker takes over
     (m/app.js controllerchange), and an open box goes with it. That is not what is tested here. */
  const c = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme, serviceWorkers: 'block' });
  if (who) await c.addCookies(Object.entries(who.jar).map(([name, value]) => ({ name, value: decodeURIComponent(value), domain: '127.0.0.1', path: '/' })));
  const p = await c.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e)));
  await p.addInitScript(() => { window.print = () => { window.__printed = document.body.className; }; });
  await p.goto(path.startsWith('/') ? `${W.base}${path}` : `${W.base}/${ui ? `?ui=${ui}` : ''}#${path}`, { waitUntil: 'domcontentloaded' });
  p.at = (n) => p.locator(`[data-acx="${n}"]`).first();
  p.see = (n, ms = 9000) => p.at(n).waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);
  p.says = async (re, ms = 9000) => { const end = Date.now() + ms; let t = ''; while (Date.now() < end) { t = await p.evaluate(() => document.body.innerText).catch(() => ''); if (re.test(t)) return true; await p.waitForTimeout(80); } p.last = t; return false; };
  p.fits = () => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  return p;
};

try {
  console.log('1. invite many people from one list');
  let p = await open(owner, 'access/invite');
  await p.see('paste');
  await p.at('paste').fill(['Full name\tE-mail address\tMobile\tJob\tFleet', 'Test Ten\tperson10@example.test\t050 000 0010\tcashier\t', 'Test Eleven\t\t0500000011\tDispatcher\tEgari', 'Test Twelve\tnot an address\t\tDispatcher\t', 'Test Thirteen\tperson13@example.test\t\tdispatcher\t', 'Test Fourteen\tperson14@example.test\t\tdispatcher\tMars'].join('\n'));
  await p.at('read').click();
  check('the columns are proposed from their titles', await p.see('columns') && await p.locator('[data-acx="columns"] select').evaluateAll((s) => s.map((x) => x.selectedOptions[0].textContent)).then((x) => x.join('|') === 'Full name|E-mail address|Mobile|Job|Fleet'), await p.locator('[data-acx="columns"] select').evaluateAll((s) => s.map((x) => x.selectedOptions[0].textContent)));
  const before = (await svc.listUsers(db)).length;
  await p.at('check').click(); await p.see('checked');
  check('a word that is no role is asked about, with a proposal', await p.see('words', 3000) && await p.locator('[data-acx="words"] select').first().evaluate((s) => s.selectedOptions[0].textContent) === 'Cash desk');
  if (await p.at('words-yes').count()) await p.at('words-yes').click();
  check('the wrong line says what is wrong, in words', await p.says(/"not an address" is not a real e-mail address/), p.last?.slice(-900));
  check('a line that lacks only the reason says so, and is not marked wrong', await p.says(/waits for the reason above/) && await p.locator('.gl-line.bad').count() === 2);
  check('a fleet nobody knows never turns into every fleet after the next check', await p.says(/We do not know the fleet "Mars"/, 2000), p.last?.slice(-900));
  check('the check wrote nothing', (await svc.listUsers(db)).length === before);
  await p.at('many-reason').fill('Takes the cash'); await p.at('many-reason').press('Tab');
  await p.says(/Invite these 3 people/);
  check('the page counts them before the button', await p.says(/3 of 5 are ready/), p.last?.slice(-700));
  await p.at('many-save').click();
  check('one save makes them all', await p.see('many-done') && (await svc.listUsers(db)).length === before + 3, (await svc.listUsers(db)).length);
  W.mails.length = 0; W.texts.length = 0;
  const label = await p.at('send-go').textContent();
  check('the count of e-mails and texts stands on the button', /^Send 2 e-mails and 2 texts$/.test(label), label);
  await p.at('send-go').click(); await p.see('send-result');
  check('they left: one link per person, to the person', await p.says(/3 people have a link on its way\./, 9000) && W.mails.length === 2 && W.texts.length === 2, [W.mails.length, W.texts.length, p.last?.slice(-700)]);
  check('nothing thrown', !p.errs.length, p.errs); await p.context().close();

  console.log('\n2. the Access admin prepares, an Owner approves all of these');
  p = await open(acc, 'access', { width: 390, ui: 'phone' });
  await p.see('invite-name');
  await p.at('invite-name').fill('Test Finance'); await p.at('invite-email').fill('person20@example.test');
  const role = p.locator('select', { has: p.locator('option', { hasText: 'Finance manager' }) }).last();
  await role.selectOption({ label: 'Finance manager' });
  const starts = await p.at('starts').textContent();
  check('the Access admin reads who it waits for, before the button', /waits? .*Test Owner One/i.test(starts), starts);
  await p.at('invite-reason').fill('Does the pay'); W.mails.length = 0;
  if (!(await p.at('invite-by-email').isChecked())) await p.at('invite-by-email').check();
  await p.at('invite-send').click();
  check('the link goes to the person and is not shown to the Access admin', await p.says(/Sent|sent/) && !(await p.evaluate(() => document.body.innerHTML)).includes('?t=') && W.mails.some((m) => String(m.to).includes('person20')), W.mails.map((m) => m.to));
  check('it fits a phone', await p.fits()); await p.context().close();
  await acc.post('/api/access/users', { name: 'Test Papers', email: 'person21@example.test', grants: [{ role: 'HRO' }], reason: 'keeps the papers' });
  p = await open(owner, 'access/approvals');
  await p.see('approve-all'); await p.at('approve-all').click();
  check('the list can be unticked', await p.locator('[data-acx="approve-box"] input').count() === 2);
  await p.locator('[data-acx="approve-box"] input').first().uncheck();
  check('the button counts what is left', /Approve this one|Approve these 1|Approve 1/.test(await p.at('approve-yes').textContent()), await p.at('approve-yes').textContent());
  await p.locator('[data-acx="approve-box"] input').first().check(); await p.at('approve-yes').click();
  await p.says(/Nothing waits|No sensitive|nothing is waiting/i, 4000);
  check('one press approves them', Number((await db.query(`SELECT count(*)::int AS n FROM access_grant WHERE status = 'pending'`)).rows[0].n) === 0); await p.context().close();

  console.log('\n3. ready to switch on');
  p = await open(owner, 'access/ready');
  check('the first line says where things stand', await p.says(/Sign-in cannot be required yet\. /));
  check('the switch is not offered, with the true reason', await p.see('print-code') && await p.at('switch').count() === 0 && await p.says(/Not possible yet\. /));
  await p.at('print-code').click();
  check('the emergency code is shown once, to print', await p.says(/TEST-ONLY-0000-CODE/));
  await p.goto(`${W.base}/#access/people`); await p.goto(`${W.base}/#access/ready`); await p.says(/You can require sign-in/);
  check('the code is not shown a second time, and the row is done', !(await p.evaluate(() => document.body.innerText)).includes('TEST-ONLY') && await p.locator('[data-row="second"][data-state="done"], [data-row="spare"][data-state="done"]').count() === 1, await p.locator('[data-row]').evaluateAll((x) => x.map((n) => `${n.dataset.row}:${n.dataset.state}`)));
  W.mails.length = 0; await p.at('test-email').click();
  await p.says(/works, tested/, 6000);
  check('"Send me a test" sends one e-mail to the Owner', W.mails.length === 1 && String(W.mails[0].to).includes('owner1@example.test'), W.mails);
  await p.at('screens-none').click();
  check('"We have none" makes the screens row not needed', await p.locator('[data-row="screens"][data-state="skip"]').waitFor({ timeout: 6000 }).then(() => true, () => false));
  await p.at('send-new').click(); W.say.mail = 422; await p.at('send-go').click();
  check('what did not leave is said', await p.says(/did not leave|not sent|could not be sent/i), p.last?.slice(-900)); W.say.mail = 200;
  check('nothing thrown', !p.errs.length, p.errs); await p.context().close();

  console.log('\n4. paper');
  p = await open(owner, 'access/ready', { width: 390, ui: 'phone', theme: 'dark' });
  await p.see('send-new'); await p.at('send-new').click(); await p.at('send-print').click(); await p.see('print');
  const slips = await p.locator('.gl-slip').count(); await p.at('print').click();
  await p.emulateMedia({ media: 'print' });
  const paper = await p.evaluate(() => ({ cls: window.__printed, over: getComputedStyle(document.body).overflowY, h: document.body.getBoundingClientRect().height, need: document.querySelector('.gl-paper').getBoundingClientRect().height, app: [...document.body.children].filter((n) => !n.matches('.gl-paper') && n.getBoundingClientRect().height > 0).length }));
  check('only the slips are printed', paper.cls === 'gl-printing' || /gl-printing/.test(paper.cls), paper); check('and nothing of the app with them', paper.app === 0, paper);
  check('no slip is cut off on the phone', slips >= 5 && paper.over === 'visible' && paper.h >= paper.need, [slips, paper]); await p.context().close();

  console.log('\n5. the day, and what a visitor reads');
  p = await open(owner, 'access/ready'); await p.see('day-save');
  check('the day proposed is not near the end of a month and not within a week', !(await p.at('day-warnings').textContent()).trim(), await p.at('day-warnings').textContent());
  await p.at('message').fill('Test message: from the new day everybody signs in.'); await p.at('day-save').click();
  check('the page says the day', await p.says(/Sign-in will be required from /)); await p.context().close();
  for (const [ui, width] of [['', 1500], ['phone', 390]]) {
    const v = await open(null, ui ? 'today' : 'overview', { width, ui });
    check(`${ui || 'desktop'}: every page says it to somebody not signed in`, await v.says(/Test message: from the new day everybody signs in\./), v.last?.slice(0, 300));
    await v.locator('.gl-band button', { hasText: 'I have no account' }).click();
    await v.locator('.gl-band input').nth(0).fill(`Test Visitor ${width}`); await v.locator('.gl-band input').nth(1).fill(ui ? 'person1@example.test' : 'nobody@example.test');
    await v.locator('.gl-band form button').last().click();
    check(`${ui || 'desktop'}: the answer is the same for an address with an account and one without`, await v.says(/Thank you\. The Owners have your request and will send you a link\./));
    check(`${ui || 'desktop'}: nothing is wider than the screen`, await v.fits()); check(`${ui || 'desktop'}: nothing thrown`, !v.errs.length, v.errs); await v.context().close();
  }
  p = await open(owner, 'overview'); await p.waitForTimeout(1500);
  check('somebody signed in does not read it', await p.locator('.gl-band').count() === 0); await p.context().close();
  p = await open(owner, 'access/ready');
  check('the Owner sees who asked', await p.says(/2 people ask for an account/) && await p.says(/Test Visitor 1500/));
  await p.locator('[data-acx="ask-yes"]').last().click();
  check('"Invite them" fills the form', await p.see('invite-name') && /Test Visitor/.test(await p.at('invite-name').inputValue()), await p.at('invite-name').inputValue().catch(() => null)); await p.context().close();

  console.log('\n6. the guide');
  p = await open(null, '/guide', { width: 390 });
  check('the guide needs no account, fits a phone and names nobody', await p.says(/How to sign in/) && await p.fits() && !/Test Owner|Test Cashier/.test(await p.evaluate(() => document.body.innerText)));
  await owner.post('/api/access/guide', { call: 'Call the office, 04 000 0000' }); await p.reload();
  check('the line an Owner types stands under Help', await p.says(/Call the office, 04 000 0000/)); await p.context().close();

  console.log('\n7. the switch, and going back');
  p = await open(owner, 'access/ready'); await p.see('switch'); await p.at('switch').click();
  const mode = async () => (await db.query(`SELECT value FROM access_config WHERE key = 'mode'`)).rows[0]?.value ?? 'open';
  check('one press asks first: who cannot get in yet, and how to go back', await p.see('switch-confirm', 4000) && await p.says(/Cannot get in yet: .*Test Ten/) && await p.says(/To go back: /) && await mode() === 'open', await mode());
  if (await p.at('switch-yes').count()) await p.at('switch-yes').click();
  check('then everybody is asked', await p.says(/Sign-in is required since /) && await mode() === 'enforced', await mode());
  check('the Owner who pressed it counts as in, without signing in again', await p.says(/Got in since the switch: [1-9]\d* of /), p.last?.slice(0, 500));
  await W.person('person30@example.test', 'Test Later', [{ role: 'CLK' }], { seen: true });
  await db.query(`UPDATE access_grant SET effective_at = now() + interval '20 hours' WHERE user_id = (SELECT id FROM access_user WHERE email_norm = 'person30@example.test')`);
  const late = await open(await W.signIn('person30@example.test'), 'drivers');
  check('somebody whose role starts later reads which and when, and is not told to ask for it', await late.says(/Your Cash desk role starts (today|tomorrow) at \d\d:\d\d\./) && await late.locator('.ac-ask').count() === 0, late.last?.slice(-500));
  await late.goto(`${W.base}/#account`); check('and on Your account', await late.says(/YOUR ROLES|Your roles/) && await late.says(/Cash desk\. It starts by itself on /) && !/You hold no role/.test(late.last || ''), late.last?.slice(-400)); await late.context().close();
  const v = await open(null, 'overview'); check('a visitor now meets the sign-in page', await v.waitForURL(/\/signin/, { timeout: 9000 }).then(() => true, () => false), v.url()); await v.context().close();
  await p.goto(`${W.base}/#access/people`); check('the same card stands on People for an Owner', await p.says(/Got in since the switch: /));
  await p.goto(`${W.base}/#access/ready`); await p.see('switch-back'); await p.at('switch-back').click();
  check('one press makes it optional again', await p.says(/Sign-in is optional again/) && await mode() === 'open', await mode());
  check('nothing thrown', !p.errs.length, p.errs); await p.context().close();
  check('the server threw nothing', !W.errors.length, W.errors);
} catch (e) { fail++; console.log(`  ✗ the suite stopped: ${String(e.stack || e).slice(0, 1500)}`); } finally { await browser.close(); await W.close(); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

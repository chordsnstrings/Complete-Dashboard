/* ACCESS, EVERY DAY, ON THE SCREEN: a real browser on the real routes.
   ─────────────────────────────────────────────────────────────────────────
   What the operator's own look at the pages found on 2026-12-28, each as the
   person meets it (docs/ULM-DESIGN.md §17): somebody with no role landed on a
   page of zeros; the preview of a role had no way back on the phone; "Ask for
   access" led away from the page it was about; the audit log printed codes; the
   settings page mixed sign-in with targets and texts; sentences stood cut in
   half; the word "null" stood under single sign-on. The rules themselves are
   proved in test/access_everyday.test.mjs. Made-up people; nothing is sent.

   REVERSIONS, each made and run on 2026-12-28, each failing as named:
     m/app.js, app.js: send a person with no page to "more" or to Drivers →
       "phone" and "desktop: they land on Your account".
     access.js roleNames: drop the previewed role's name → "the band names the role".
     access.js askForm: send one kind of data only → "every hidden kind".
     accessadmin.js joined(): always "added" → "adding somebody says they wait".
     accessadmin.js: no joinsPanel under Approvals → "the other Owner finds it".
     accessadmin.js auditTab: print the action → "who did what is a sentence".
     signin_methods_admin.js: draw the fields of single sign-on when it is not
       set up → "has nothing to fill in".
     focus.js: drop .acx-page from the keep list → "nothing cut" on six tabs. */
import { launchChromium } from './browser.mjs';
import { harness } from './access_harness.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`.slice(0, 700))); };

process.env.CASH_REPORT_RECIPIENTS = 'desk@example.test';
const H = await harness({ front: true });
const { base, person, visitor, svc, db } = H;
const own = await person('owner', 'OWN', { name: 'First Owner' });
const own2 = await person('owner2', 'OWN', { name: 'Second Owner' });
const none = await person('nobody', null, { name: 'New Person' });
const dsp = await person('dispatch', 'DSP', { name: 'Night Dispatcher' });
const clerk = await person('clerk', 'CLK', { name: 'Cash Clerk' });

const br = await launchChromium();
const errors = [];
async function open(p, hash = '', { w = 1440, ui = null } = {}) {
  const ctx = await br.newContext({ viewport: { width: w, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  if (p) { if (!p.jar.fm_csrf) await p.get('/api/auth/me'); await ctx.addCookies(Object.entries(p.jar).filter(([, v]) => v).map(([name, value]) => ({ name, value, url: base }))); }
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${hash}: ${e.message}`));
  await page.goto(`${base}/${ui ? `?ui=${ui}` : ''}${hash ? `#${hash}` : ''}`, { waitUntil: 'domcontentloaded' });
  return page;
}
const text = async (page, sel = '.acx-page') => (await page.locator(sel).first().innerText({ timeout: 15000 }).catch(() => '')).replace(/\s+/g, ' ');
const until = (page, re, sel = 'body') => page.waitForFunction(([s, sel2]) => new RegExp(s, 'i').test(document.querySelector(sel2)?.innerText || ''), [re, sel], { timeout: 15000 }).then(() => true, () => false);
const go = async (page, hash) => { await page.evaluate((x) => { location.hash = x; }, hash); await page.waitForSelector(`[data-acx-tab="${hash.split('/')[1]}"]`, { timeout: 15000 }); await page.waitForLoadState('networkidle').catch(() => {}); };
const done = (page) => page.context().close();

try {
  console.log('\n1. somebody who can open no page yet');
  for (const [name, o] of [['desktop', {}], ['phone', { w: 390, ui: 'phone' }]]) {
    const p = await open(none, '', o);
    await until(p, 'No page is open to you yet');
    const t = await text(p);
    check(`${name}: they land on Your account and read why, and who the Owners are`, /#account/.test(p.url()) && /Nobody has given you a role yet/.test(t) && /First Owner and Second Owner/.test(t), [p.url(), t.slice(0, 300)]);
    await done(p);
  }

  console.log('\n2. previewing a role');
  const made = await own.post('/api/access/roles', { name: 'Night desk', based_on: 'DSP', levels: { ID: 'F', BK: 'F', VEH: 'F' }, caps: [], description: 'Sees trips' });
  const code = made.json.code;
  for (const [name, o] of [['desktop', {}], ['phone', { w: 390, ui: 'phone' }]]) {
    const p = await open(own, 'account', o);
    await p.locator('[data-acx="preview-role"]').selectOption(code);
    await p.locator('[data-acx="preview-fleet"]').selectOption('egari');
    await Promise.all([p.waitForEvent('load'), p.locator('[data-acx="start-preview"]').click()]);
    await p.waitForSelector('#previewBand', { timeout: 15000 });
    const band = await text(p, '#previewBand');
    check(`${name}: the band names the role and the fleet and says that nothing can be saved`, /Night desk/.test(band) && /Egari/.test(band) && !/C_/.test(band) && /read|save|change/i.test(band), band);
    check(`${name}: it opens a page of that role, not the account`, !/#(account|access)/.test(p.url()) && (await p.locator('.access-closed').count()) === 0, p.url());
    check(`${name}: nothing on it says both fleets, for a role in one`, await until(p, 'Egari only') && !/both fleets/i.test(await text(p, 'body')), (await text(p, 'body')).slice(0, 300));
    await Promise.all([p.waitForEvent('load'), p.locator('#previewBand button').click()]);
    check(`${name}: End brings the Owner back`, !(await own.get('/api/auth/me')).json.preview);
    await done(p);
  }

  console.log('\n3. asking for access, on the page it is about');
  {
    const p = await open(dsp, 'drivers');
    const ask = p.locator('.access-withheld button').first();
    await ask.waitFor({ timeout: 20000 });
    await ask.click();
    const box = p.locator('.access-withheld textarea');
    check('the box opens under the notice, on the same page', (await box.count()) === 1 && /#drivers/.test(p.url()), p.url());
    await box.fill('month end');
    await p.locator('.access-withheld').getByRole('button', { name: 'Send request' }).click();
    await p.waitForTimeout(800);
    const r = (await own.get('/api/access/overview')).json.requests.find((x) => x.user_id === dsp.id);
    check('…and carries the page and every hidden kind of figure', r?.view === 'drivers' && r.classes?.includes('CASH') && r.classes.includes('REV') && r.reason === 'month end', r);
    await done(p);
  }

  console.log('\n4. a team that gives a sensitive role');
  const p = await open(own, 'access/teams');
  await p.waitForSelector('[data-acx="team-what"]', { timeout: 20000 });
  check('the page says what a team is for and that none is needed to start', /same job/.test(await text(p, '[data-acx="team-what"]')) && /need no team to start/.test(await text(p, '[data-acx="team-what"]')));
  const team = (await own.post('/api/access/teams', { name: 'Accounts' })).json.team.id;
  await own.post('/api/access/grants', { teamId: team, role: 'FIN', fleets: null, reason: 'month end' });
  const g = (await own2.get('/api/access/overview')).json.grants.find((x) => x.team_id === team);
  await own2.post(`/api/access/grants/${g.id}/approve`, {});
  await p.reload(); await p.waitForSelector('[data-acx="member-pick"]', { timeout: 20000 });
  await p.locator('[data-acx="member-pick"]').selectOption(String(clerk.id));
  await p.locator('[data-acx="member-add"]').click();
  await until(p, 'is not in Accounts yet');
  check('adding somebody says they wait for the other Owner, and does not call them a member', /Cash Clerk is not in Accounts yet/.test(await text(p, '[data-acx="flash"]')) && /Members \(0\)/.test(await text(p)), await text(p, '[data-acx="flash"]'));
  check('the one who asked is offered no Approve', (await p.locator('[data-acx="join-yes"]').count()) === 0 && (await p.locator('[data-acx="join-no"]').count()) === 1);
  const p2 = await open(own2, 'access/approvals');
  await p2.locator('[data-acx="join-yes"]').waitFor({ timeout: 20000 });
  check('the other Owner finds it under Approvals, with a count on the tab', /Approvals · 1/.test(await text(p2)) && /Cash Clerk, into Accounts/.test(await text(p2, '[data-panel="acx-joins"]')), await text(p2, '[data-panel="acx-joins"]'));
  await p2.locator('[data-acx="join-yes"]').click();
  await until(p2, 'is in Accounts now');
  check('…and one press puts the person in', (await own.get('/api/access/overview')).json.teams.find((t) => t.id === team).members.includes(clerk.id));
  await done(p2);

  console.log('\n5. the audit log, in sentences');
  await own.post('/api/access/config', { cash_stepup_aed: 1500 });
  await go(p, 'access/audit');
  await p.waitForSelector('[data-action]', { timeout: 15000 });
  const log = await text(p, '[data-panel="acx-audit"]');
  check('who did what is a sentence', /Second Owner Added Cash Clerk to Accounts/.test(log) || /Second Owner (Let|Approved|Put)[^.]*Cash Clerk/.test(log), log.slice(0, 500));
  check('a changed setting says what it was and what it is now', /10,000 before, now 1,500/.test(log), log.slice(0, 700));
  check('no action code, no number in place of a name', !/\b(auth|access|act|read|report)[.:][a-z_]/.test(log) && !/#\d/.test(log), log.slice(0, 700));
  await p.locator('[data-acx="chain-check"]').click();
  check('“Has anybody changed this log?” is answered', await until(p, 'No\\. All \\d+ entries are as they were written', '[data-acx="chain"]'));

  console.log('\n6. settings, each thing under its own heading');
  await go(p, 'access/settings');
  await until(p, 'Low-trips e-mail'); await until(p, 'Single sign-on');
  const heads = await p.locator('.acx-group').allInnerTexts();
  check('five headings, sign-in first', heads.join('|') === 'Sign-in rules|Targets|Texts to drivers|E-mails|Outside the company', heads.join('|'));
  const under = await p.evaluate(() => { const o = {}; let at = null; for (const n of document.querySelector('.acx-tab').children) { if (n.matches('.acx-group')) { at = n.innerText; o[at] = ''; } else if (at) o[at] += `${n.innerText}\n`; } return o; });
  check('sign-in rules hold no target, no text and no e-mail list', !/target|trips a day|receipt|daily report/i.test(under['Sign-in rules']) && /two-step/i.test(under['Sign-in rules']), under['Sign-in rules']);
  check('single sign-on is “Not set up” and has nothing to fill in', /Single sign-on NOT SET UP/i.test(under['Sign-in rules'].replace(/\s+/g, ' ')) && (await p.locator('[data-acx="sso"], [data-acx="sso-domains"]').count()) === 0);
  const list = p.locator('[data-list="low_trips"]');
  await list.locator('[data-acx="list-low_trips-email"]').fill('ops@example.test');
  await list.locator('[data-acx="list-low_trips-add"]').click();
  await until(p, 'ops@example.test', '[data-list="low_trips"]');
  check('an Owner adds an address to a list', /ops@example\.test/.test(await text(p, '[data-list="low_trips"]')) && (await own.get('/api/access/report')).json.lists.find((l) => l.key === 'low_trips').members.length === 1);
  check('…and an address from the hosting settings is there from the start', /desk@example\.test on the list from the start/.test(await text(p, '[data-list="cash"]')), await text(p, '[data-list="cash"]'));
  await p.locator('[data-acx="list-low_trips-remove"]').click();
  await until(p, 'Nobody gets it', '[data-list="low_trips"]');
  check('…and takes it off', (await own.get('/api/access/report')).json.lists.find((l) => l.key === 'low_trips').members.length === 0);
  check('the public list says what it shows and to whom', /Anybody who has the address can read each driver’s name, photo, fleet, earnings and rank/.test(under['Outside the company']));
  await p.locator('[data-acx="public_drivers"]').selectOption('off');
  await p.locator('[data-acx="save-public_drivers"]').click();
  await until(p, 'The public list is off');
  check('…and an Owner switches it off', (await svc.getConfig(db, { fresh: true })).public_drivers === 'off');

  console.log('\n7. wall screens and checking tools');
  await go(p, 'access/screens');
  await p.locator('[data-acx="tool-name"]').fill('Weekly page check');
  const max = await p.locator('[data-acx="tool-until"]').getAttribute('max');
  check('the last day is within 90 days', Math.round((new Date(max) - Date.now()) / 864e5) <= 90, max);
  await p.locator('[data-acx="tool-create"]').click();
  await p.locator('[data-acx="tool"]').waitFor({ timeout: 15000 });
  const key = await p.locator('[data-acx="tool"]').inputValue();
  check('the key is shown once, as a key and not as a link', /^fmd_/.test(key) && (await visitor('/api/ledger/policy', { headers: { authorization: `Bearer ${key}` } })).status === 200, key.slice(0, 8));
  check('it stands apart from the wall screens', /Weekly page check/.test(await text(p, '[data-panel="acx-tools"]')) && !/Weekly page check/.test(await text(p, '[data-panel="acx-screens"]')));
  await p.locator('[data-panel="acx-tools"] button[data-off]').click();
  await p.locator('[data-panel="acx-tools"] button[data-off]').click();
  await until(p, 'switched off', '[data-panel="acx-tools"]');
  check('two presses switch it off, and the key is dead', (await visitor('/api/ledger/policy', { headers: { authorization: `Bearer ${key}` } })).status === 401);

  console.log('\n8. the words, on every screen');
  const BAD = /\b(null|undefined|NaN|ULM|GLM|[Ff]our-eyes|[Aa]ttests?|break-glass)\b|\[object|§|\b[A-Z]{2,}_[A-Z]{2,}|\bperson #|docs\//;
  const cut = () => [...document.querySelectorAll('.acx-page [data-fx="fold"], .acx-page [data-fx="lead"]')].map((n) => n.textContent.trim().slice(0, 60));
  for (const tab of ['people', 'teams', 'roles', 'requests', 'approvals', 'reviews', 'screens', 'audit', 'settings']) {
    await go(p, `access/${tab}`);
    await p.waitForTimeout(500);
    const t = await text(p);
    check(`${tab}: no code word, nothing cut`, t.length > 200 && !BAD.test(t) && (await p.evaluate(cut)).length === 0, [BAD.exec(t)?.[0], t.slice(Math.max(0, (BAD.exec(t)?.index || 0) - 60), (BAD.exec(t)?.index || 0) + 60), await p.evaluate(cut)]);
  }
  await p.evaluate(() => { location.hash = 'account'; });
  await until(p, 'Where you are signed in');
  const a = await text(p);
  check('your account: no code word, nothing cut', !BAD.test(a) && (await p.evaluate(cut)).length === 0, [BAD.exec(a)?.[0], await p.evaluate(cut)]);
  await done(p);
  const ph = await open(own, 'access/settings', { w: 390, ui: 'phone' });
  await until(ph, 'Low-trips e-mail');
  const small = await ph.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth,
    low: [...document.querySelectorAll('.acx-page button, .acx-page select, .acx-page input:not([type=checkbox]):not([type=radio])')].filter((n) => { const r = n.getBoundingClientRect(); return r.height && r.height < 44; }).map((n) => n.outerHTML.slice(0, 90)) }));
  check('on a phone nothing is wider than the screen and every control can be pressed', small.over <= 0 && small.low.length === 0, small);
  await done(ph);
  check('no script error on any screen', errors.length === 0, errors.join(' | '));
} catch (e) { check('the suite ran to its end', false, String(e.stack || e).slice(0, 600)); }
finally { await br.close(); H.server.close(); await H.pg.close?.(); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

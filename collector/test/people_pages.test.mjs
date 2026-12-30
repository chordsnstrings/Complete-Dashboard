/* RENEWED PAPERS, LEAVE ASKED FOR, NOTES AND OFFICE STAFF, walked by hand.
   ─────────────────────────────────────────────────────────────────────────
   api/public/people_ui.js, drivernotes.js, officestaff.js, the Requests tab of
   leave.js, the "Renewed" buttons of papersdue.js and hrroster.js, the panels of
   driver.js, the Away column of roster.js and "My leave" on the driver's own page
   (me/me.js), in a browser over the practice server: its fixed answers and, for
   what is saved here, the real routes of api/hr_routes.js. Made-up people only.

   Taken out 2026-12-28, each watched to fail: Papers due drawn again from this
   browser's own copy after a save (the sentence that says what was saved is
   wiped, section 1); "not shown to your role" on the dates of papers (Management
   was told "none recorded", section 4); the Away column of the Drivers page
   (Operations and the Dispatcher, section 4, two checks); the rule that only
   Management and the Owner answer a request (section 4). */
import { app as mock } from '../mockapi.mjs';
import { launchChromium, pressed } from './browser.mjs';
import { shapeBody } from '../api/access/shape.js';
import { lookupEntry } from '../api/access/manifest.js';
import { ROLES } from '../api/public/access_model.js';
import { today, addDays } from '../api/public/garage_ui.js';
import { dayY } from '../api/public/car_ui.js';
import { phoneOf, CODE } from '../mock_me.mjs';
import { WORDS } from '../api/public/driver_words.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  \u2713 ${n}`)) : (fail++, console.log(`  \u2717 ${n} ${(typeof x === 'string' ? x : JSON.stringify(x) || '').slice(0, 900)}`)); };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`; const SHOTS = process.env.SHOTS || null;
const api = async (p) => (await fetch(base + p)).json(); const T = today(); const far = addDays(T, 700);
await api('/api/hr/staff');
const browser = await launchChromium(); const errs = [];
const open = async ({ role = null, width = 1440, theme = 'light', ui = 'desktop' } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 1000 }, colorScheme: theme, reducedMotion: 'reduce', serviceWorkers: 'block' }); const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(e.message));
  const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null;
  if (r) {
    await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Test Person', email: 'test@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'optional', theme: null,
      fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: null } } }));
    /* The answer as the real server cuts it for that role. */
    await page.route(/\/api\/(?!auth\/me)/, async (x) => { const u = new URL(x.request().url()); const e = lookupEntry('GET', u.pathname); if (x.request().method() !== 'GET' || !e) return x.fallback();
      const resp = await x.fetch(); let j; try { j = await resp.json(); } catch { return x.fulfill({ response: resp }); } return x.fulfill({ response: resp, json: shapeBody(j, e, lv).body }); });
  }
  page.setDefaultTimeout(8000);
  const words = async (sel = '#view') => ((await page.locator(sel).first().innerText({ timeout: 700 }).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  return { page, words, go: async (hash, sel = null) => { await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'networkidle' }); if (sel) await page.waitForSelector(sel, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(250); }, close: () => ctx.close() };
};
const box = (k, at = '.g-form') => `${at} [data-field="${k}"] :is(input:not(.tl-i),select,textarea)`;
const P = await open(); const { page, words, go } = P;
const by = (who, at = '.g-form') => page.locator(`${at} [data-by="${who}"]`).first().click();
const chip = (k, code, at = '.g-form') => page.locator(`${at} [data-field="${k}"] [data-code="${code}"]`).first().click();
const press = async (name, at = '#view') => { await pressed(page.locator(at).getByRole('button', { name, exact: true }).first()); await page.waitForTimeout(600); };
const shot = async (n, p = page) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); };
/* Waits until a part of the page says something, and gives back what it says. */
const till = async (sel, re, p = P) => { for (let i = 0; i < 40; i += 1) { if (re.test(await p.words(sel))) break; await p.page.waitForTimeout(200); } return p.words(sel); };
/* The green line a save leaves behind. */
const said = async (re) => { const n = page.locator('#view .note.ok', { hasText: re }).first(); await n.waitFor({ timeout: 6000 }).catch(() => {}); return ((await n.innerText({ timeout: 500 }).catch(() => '')) || '').replace(/\s+/g, ' '); };
const noPicture = (at = '.g-form') => page.fill(box('no-proof', at), 'Seen on the original');
const reason = (at, t) => page.fill(box('why', `${at} .g-form`), t);
const row = (panel, text) => page.locator(`[data-panel="${panel}"] tbody tr`, { hasText: text }).first();

console.log('\u00a71 a renewed licence, typed where it stands as expired');
await go('compliance', 'button[data-do="renewed"]');
const late = await words('[data-panel="papers-drivers"]'); const who = (await api('/api/compliance/drivers')).people.find((p) => p.licence_status === 'expired');
check('the driver stands under "expired", with whose date it is', late.includes(who.name) && /HR\u2019s date/.test(late), late);
await page.locator(`button[data-do="renewed"][data-person="${who.person_id}"]`).first().click(); await page.waitForTimeout(300);
check('the paper is chosen already', await page.inputValue(box('kind')) === 'licence');
await press('See what it will do', '.g-form'); const miss = await words('.g-form .c-check');
check('it asks for the day, for a picture or a reason, and for a name', /Type the new last day/.test(miss) && /Add a picture of the paper, or say why/.test(miss) && /Say who is recording this/.test(miss), miss);
await page.fill(box('expires'), far); await page.fill(box('number'), 'MADE-UP-55'); await noPicture(); await by('ahsan'); await shot('papers-form');
await press('See what it will do', '.g-form'); const says = await words('.g-form .c-check');
check('before saving it says what will count, and that HR\u2019s list has another date', says.includes(dayY(far)) && /HR/.test(says), says);
check('nothing is written by the check', !(await api(`/api/hr/papers?person=${who.person_id}`)).rows.length);
await press('Save the paper', '.g-form'); const after = await said(/valid until/);
check('saved: they are no longer among the expired', !(await words('[data-panel="papers-drivers"]')).includes(who.name), await words('[data-panel="papers-drivers"]'));
check('and the page says what was saved', after.includes(dayY(far)), after); await shot('papers-after');
const all = await words('[data-panel="compliance-people"]'); check('the list of everybody says whose date it is, and what it was before', /Typed here by Ahsan on \d+ \w{3} before: /.test(all), all.slice(0, 700));

console.log('\u00a72 the same paper on the driver\u2019s page and on HR documents');
await go('driver/drv-0', '[data-panel="driver-papers"] table'); check('HR\u2019s date, until a later one is typed', /Emirates ID Due in 20 days .* HR\u2019s list/.test(await words('[data-panel="driver-papers"]')), await words('[data-panel="driver-papers"]'));
await row('driver-papers', 'Emirates ID').getByRole('button', { name: 'Renewed', exact: true }).click(); await page.waitForTimeout(200); check('the paper of the row is chosen', await page.inputValue(box('kind')) === 'emirates_id'); await page.fill(box('expires'), addDays(T, 365)); await noPicture(); await by('ahsan');
await press('See what it will do', '.g-form'); await press('Save the paper', '.g-form'); const dp = await till('[data-panel="driver-papers"]', /typed here/); const ok2 = await said(/valid until/);
check('the driver page: the new day, who typed it, the date before, and what was saved', dp.includes(dayY(addDays(T, 365))) && /typed here by Ahsan on .* before: /.test(dp) && /Emirates ID/.test(ok2), [dp, ok2]);
await row('driver-papers', 'Emirates ID').getByRole('button', { name: 'Take back', exact: true }).click(); await page.waitForTimeout(200); await reason('[data-panel="driver-papers"]', 'Typed for the wrong driver'); await by('haseeb'); await press('Take it back', '.g-form'); const back = await till('[data-panel="driver-papers"]', /Emirates ID Due in 20 days/);
check('taken back with a reason, HR\u2019s date counts again', /Emirates ID Due in 20 days .* HR\u2019s list/.test(back), back);
await row('driver-papers', 'Driving licence').getByRole('button', { name: 'Renewed', exact: true }).click(); await page.waitForTimeout(200); await page.fill(box('expires'), far); await noPicture(); await by('ahsan'); await press('See what it will do', '.g-form'); await press('Save the paper', '.g-form'); await till('[data-panel="driver-papers"]', /typed here/);
check('the card at the top follows', /typed here/.test(await till('.idcard', /typed here/)), await words('.idcard'));
await go('hr-roster', '[data-hr="roster-table"] table'); const hr = await words('[data-hr="roster-table"]');
check('HR documents counts the new date, and says what it was before', /typed here by Ahsan on \d+ \w{3} \u00b7 before: /.test(hr), hr.slice(0, 900));
const lone = (await api('/api/hr-roster')).people.find((p) => p.on_list && p.person_id == null);
await page.locator(`button[data-do="renewed"][data-emp="${lone.employee_id}"]`).click(); await page.waitForTimeout(200); await page.selectOption(box('kind'), 'visa'); check('a visa carries no number here', !(await page.locator(box('number')).isVisible()));
await page.fill(box('expires'), far); await noPicture(); await by('ahsan'); await press('See what it will do', '.g-form'); await press('Save the paper', '.g-form'); await said(/valid until/);
check('a driver only HR knows can have one too', (await words('[data-hr="roster-table"]')).includes('typed here') && new RegExp(`${lone.name}.*Valid to`).test(await words('[data-hr="roster-table"]')) && (await api('/api/hr/papers')).rows.some((r) => r.employee_id === lone.employee_id && r.kind === 'visa'), await words('[data-hr="roster-table"]'));

console.log('\u00a73 leave: asked by one, answered by another');
await go('leave', '[data-panel="leave-form"]'); const before = await words();
check('the first tab says how many requests wait', /2 requests for leave wait for an answer/.test(before), before.slice(0, 700));
await page.getByRole('link', { name: 'Open them' }).click(); await page.waitForSelector('[data-panel="leave-waiting"] table'); check('and leads to them', /2 requests wait for an answer/.test(await words()));
const pick = await page.$$eval(`[data-panel="leave-ask"] ${'[data-field="person"] select'} option`, (o) => o.filter((x) => x.value).map((x) => ({ v: x.value, t: x.textContent }))); const one = pick[2]; const F = addDays(T, 40); const L = addDays(T, 44);
const ask = '[data-panel="leave-ask"] .g-form';
await page.selectOption(box('person', ask), one.v); await chip('kind', 'annual_leave', ask); await page.fill(box('from', ask), F); await page.fill(box('to', ask), L); await by('ahsan', ask); await press('Check it', ask); const chk = await words(`${ask} .c-check`);
check('the check says how many days, how many are left and how many are away already', /5 days/.test(chk) && /left/.test(chk) && /away/.test(chk), chk); await shot('leave-ask');
await press('Send it for an answer', ask); await page.waitForTimeout(500); const w1 = await words('[data-panel="leave-waiting"]'); check('it waits, with who asked', w1.includes(one.t.trim()) && /Ahsan/.test(w1), w1);
await go('leave', '[data-panel="leave-form"]'); check('nobody is away because of a wish', !(await api(`/api/pay/leave?month=${F.slice(0, 7)}-01`)).rows.some((r) => String(r.person_id) === one.v && r.from_day === F));
await go('leave/requests', '[data-panel="leave-waiting"] table');
const answer = async (what, name) => { await row('leave-waiting', one.t.trim()).getByRole('button', { name: what, exact: true }).click(); await page.waitForTimeout(200); await by(name, '[data-panel="leave-waiting"] .g-form'); };
await answer('Approve', 'ahsan'); await press('Check it', '[data-panel="leave-waiting"] .g-form'); check('who asked cannot approve it', /asked for it|second person|somebody else/i.test(await words('[data-panel="leave-waiting"] .g-form .c-check')), await words('[data-panel="leave-waiting"] .g-form .c-check'));
await press('Cancel', '[data-panel="leave-waiting"] .g-form'); await answer('Approve', 'haseeb'); await press('Check it', '[data-panel="leave-waiting"] .g-form'); await shot('leave-approve'); await press('Approve it', '[data-panel="leave-waiting"] .g-form'); await page.waitForTimeout(500);
check('approved by a second person, with the name', !(await words('[data-panel="leave-waiting"]')).includes(one.t.trim()) && /approved by Haseeb/.test(await words('[data-panel="leave-answered"]')), await words('[data-panel="leave-answered"]'));
check('now it is leave', (await api(`/api/pay/leave?month=${F.slice(0, 7)}-01`)).rows.some((r) => String(r.person_id) === one.v && r.from_day === F));
await row('leave-answered', one.t.trim()).getByRole('button', { name: 'Take back', exact: true }).click(); await page.waitForTimeout(200); await reason('[data-panel="leave-answered"]', 'The trip was put off'); await by('ahsan', '[data-panel="leave-answered"] .g-form'); await press('Take it back', '[data-panel="leave-answered"] .g-form'); await page.waitForTimeout(500);
check('taken back: the days are working days again', !(await api(`/api/pay/leave?month=${F.slice(0, 7)}-01`)).rows.some((r) => String(r.person_id) === one.v && r.from_day === F && !r.undone_by) && /The trip was put off/.test(await words('[data-panel="leave-answered"]')), await words('[data-panel="leave-answered"]'));
await page.fill(box('most', '[data-panel="leave-limit"] .g-form'), '0'); await page.fill(box('why', '[data-panel="leave-limit"] .g-form'), 'A made up number'); await by('haseeb', '[data-panel="leave-limit"] .g-form'); await press('Check it', '[data-panel="leave-limit"] .g-form'); await press('Set it', '[data-panel="leave-limit"] .g-form'); await page.waitForTimeout(500);
check('the number that brings a warning is set by a person', /set by Haseeb/i.test(await words()), (await words()).slice(0, 500));
await chip('whose', 'staff', ask); check('leave for the office is asked for in the same place', await page.locator(box('staff', ask)).isVisible() && !(await page.locator(box('person', ask)).isVisible()));

console.log('\u00a74 who sees what');
{
  const H = await open({ role: 'HRO' }); await H.go('leave/requests', '[data-panel="leave-waiting"]'); const t = await H.words();
  check('HR opens Leave, asks and takes back, and is told who answers', /Management or the Owner answers/.test(t) && /Ask for leave/.test(t) && await H.page.getByRole('button', { name: 'Approve', exact: true }).count() === 0, t.slice(0, 500)); await H.go('leave', '[data-panel="leave-form"]'); check('and enters leave that is agreed, as before', /Record leave or absence/.test(await H.words())); await H.close();
  const M = await open({ role: 'MGT' }); await M.go('leave/requests', '[data-panel="leave-waiting"]'); check('Management has Approve and Refuse', await M.page.getByRole('button', { name: 'Approve', exact: true }).count() > 0 && await M.page.getByRole('button', { name: 'Refuse', exact: true }).count() > 0);
  await M.go('office-staff', '[data-panel="staff-list"]'); const ms = await M.words(); check('Management reads the office staff, not the dates of papers, and changes nothing', /work in the office\. The dates of their papers are not shown to your role/.test(ms) && !/none recorded.*none recorded/.test(ms.split('Who works')[0]) && !/Add somebody/.test(ms) && await M.page.locator('button[data-do="renewed"]').count() === 0, ms.slice(0, 400));
  /* It did not open at all: the papers of each platform come as empty lines. */
  await M.go('driver/drv-0', '[data-panel="driver-notes"]'); check('Management opens a driver, with the notes and without the dates of papers', await M.page.locator('[data-panel="driver-papers"]').count() === 0 && /Can take work on/.test(await M.words()), (await M.words()).slice(0, 300)); await M.close();
  const O = await open({ role: 'OPS' }); await O.go('roster', '[data-panel="roster-table"] table'); const rt = await O.words('[data-panel="roster-table"]'); check('Operations sees until when a driver is away, never why', /Away/.test(rt) && /until \d+ \w{3} \d{4}/.test(rt) && !/annual|sick|unpaid|leave/i.test(rt), rt.slice(0, 600));
  await O.go('driver-notes', '[data-panel="note-list"]'); check('Operations writes notes about drivers', /Write a note/.test(await O.words()) && /Written warning/.test(await O.words()), (await O.words()).slice(0, 400));
  await O.go('driver/drv-0', '[data-panel="driver-notes"]'); check('and has them on the driver page, without the papers of HR', await O.page.locator('[data-panel="driver-notes"]').count() === 1 && await O.page.locator('[data-panel="driver-papers"]').count() === 0);
  await O.go('compliance', '[data-panel="papers-drivers"]'); check('Operations cannot type a renewed paper', await O.page.locator('button[data-do="renewed"]').count() === 0); await O.close();
  const D = await open({ role: 'DSP' }); await D.go('roster', '[data-panel="roster-table"] table'); check('the Dispatcher sees the days too', /until \d+ \w{3} \d{4}/.test(await D.words('[data-panel="roster-table"]'))); await D.close();
}

console.log('\u00a75 a warning about a driver');
await go(`driver-notes?person=${one.v}&cause=accident&ref=3`, '.g-form'); await page.waitForTimeout(500); check('opened from an accident, the form knows the driver and the cause', await page.inputValue(box('ref')) === '3' && await page.inputValue(box('cause')) === 'accident' && await page.inputValue(box('person')) === one.v, await words('.g-form'));
await press('Check it', '.g-form').catch(() => {}); const nm = await words('.g-form .c-check'); check('it asks what is missing in words', /Say what it is: a talk, a warning or praise/.test(nm) && /Say what happened/.test(nm), nm);
await chip('kind', 'written_warning'); await page.fill(box('what'), 'Left the car with an empty battery, twice.'); await by('haseeb'); await shot('note-form'); await press('Check it', '.g-form'); await shot('note-check');
await page.locator('.g-form .depactions .btn.primary:visible').click(); await page.waitForTimeout(900); const nl = await words('[data-panel="note-list"]');
check('it is on the list, with what caused it and who wrote it', /empty battery/.test(nl) && /Accident 3/.test(nl) && /Haseeb/.test(nl), nl);
check('the link opens the accident', (await page.locator('[data-panel="note-list"] a', { hasText: 'Accident 3' }).first().getAttribute('href')).startsWith('#accident/3'));
await row('note-list', 'empty battery').getByRole('button', { name: 'Take back', exact: true }).click(); await page.waitForTimeout(200); await reason('[data-panel="note-list"]', 'It was another driver'); await by('ahsan', '[data-panel="note-list"] .g-form'); await press('Take it back', '[data-panel="note-list"] .g-form'); await page.waitForTimeout(700);
check('taken back, it stays on the list with the reason', /It was another driver/.test(await words('[data-panel="note-list"]')), await words('[data-panel="note-list"]'));

console.log('\u00a76 the people of the office');
await go('office-staff', '[data-panel="staff-new"]'); check('the first line answers how many, and which paper is late', /^At a glance 3 people work in the office\. 1 paper is past the last day\./.test(await words()), (await words()).slice(0, 200));
const nf = '[data-panel="staff-new"] .g-form'; await page.fill(box('name', nf), 'Office Person One'); await page.fill(box('job', nf), 'Cleaner'); await page.fill(box('joined', nf), addDays(T, -10)); await by('ahsan', nf); await press('Check it', nf);
check('the same name is asked about, not refused', await page.locator(nf).getByRole('button', { name: 'Yes, another person', exact: true }).count() === 1, await words(`${nf} .c-check`));
await page.fill(box('name', nf), 'Office Person Four'); await press('Check it', nf); await press('Add them', nf); await page.waitForTimeout(600); check('added', /^At a glance 4 people work/.test(await words()), (await words()).slice(0, 200));
await page.getByRole('link', { name: 'Office Person Four' }).click(); await page.waitForSelector('[data-panel="staff-papers"] table'); await row('staff-papers', 'Visa').getByRole('button', { name: 'Add the date', exact: true }).click(); await page.waitForTimeout(200);
const sp = '[data-panel="staff-papers"] .g-form'; await page.fill(box('expires', sp), addDays(T, 30)); await noPicture(); await by('ahsan', sp); await press('See what it will do', sp); await press('Save the paper', sp); await page.waitForTimeout(600);
check('a paper of theirs, with the same form', /Due in 30 days/.test(await words('[data-panel="staff-papers"]')), await words('[data-panel="staff-papers"]'));
const sl = '[data-panel="staff-leave"] .g-form'; await chip('kind', 'sick', sl); await by('ahsan', sl); await press('Check it', sl); await press('Save it', sl); await page.waitForTimeout(600); const lv = await words('[data-panel="staff-leave"]'); check('a sick day, at once', /Sick/.test(lv) && /1 day/.test(lv), lv); await shot('staff-one');
await press('Change this'); const so = '[data-panel="staff-one"] .g-form'; await page.fill(box('last_day', so), T); await page.fill(box('why', so), 'Went back home'); await by('ahsan', so); await press('Check it', so); await press('Save the change', so); await page.waitForTimeout(600); check('a last day, and what was on record before stays', /What was on record before/.test(await words()) || /Last day/.test(await words('[data-panel="staff-one"]')), (await words()).slice(0, 500));
const drivers = (await api('/api/roster')).totals.people; check('and no count of drivers knows them', !JSON.stringify(await api('/api/roster')).includes('Office Person') && drivers > 0);

console.log('\u00a77 the driver asks on their own page');
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); const m = await ctx.newPage(); m.on('pageerror', (e) => errs.push(e.message)); const t = async (s = '#page') => (await m.locator(s).first().innerText()).replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim(); const btn = (n) => m.locator('#f').getByRole('button', { name: n, exact: true });
  await m.goto(`${base}/me/`); await m.fill('#number', phoneOf(3)); await btn('Send me a code').click(); await m.waitForSelector('#code'); await m.fill('#code', CODE); await btn('Sign in').click(); await m.waitForSelector('.menu');
  await m.getByRole('link', { name: 'My leave' }).click(); await m.waitForSelector('#from'); check('the page says it is a wish until the office answers', /Until it says yes, you are expected at work/.test(await t())); await btn('Send').click(); await m.waitForFunction(() => document.querySelector('#e').textContent); check('it asks for the kind', await t('#e') === WORDS.en.e_leave_kind, await t('#e'));
  await m.getByLabel('Annual leave').check(); await m.fill('#from', addDays(T, 60)); await m.fill('#to', addDays(T, 64)); await m.fill('#note', 'My sister marries.'); await btn('Send').click(); await m.waitForSelector('[role="status"]'); const s = await t(); check('sent, and it waits', s.includes(WORDS.en.lv_sent) && /waits for an answer/.test(s) && /My sister marries/.test(s), s.slice(0, 500));
  if (SHOTS) await m.screenshot({ path: `${SHOTS}/me-leave.png`, fullPage: true });
  const mine = (await api('/api/pay/leave/requests')).rows.find((r) => r.from_day === addDays(T, 60)); check('the office has it, asked by the driver', mine?.asked_from === 'driver' && mine.state === 'waiting', mine);
  await fetch(`${base}/api/pay/leave/answer`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: mine.id, answer: 'refuse', why: 'That week is full. Ask for another one.', by: 'haseeb', dry_run: false }) });
  await m.reload(); await m.waitForSelector('#from'); const r = await t(); check('the answer stands on the page, with who and why', r.includes(WORDS.en.lv_refused) && /Haseeb answered on/.test(r) && /That week is full/.test(r), r.slice(0, 900));
  check('nothing wider than the phone, every control tall enough', await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#page button, #page input:not([type=radio]), #page textarea, #page .pick')].every((e) => e.getBoundingClientRect().height >= 44))); await ctx.close();
}

console.log('\u00a78 at a phone\u2019s width and in the dark');
for (const [hash, sel] of [['driver-notes', '[data-panel="note-list"]'], ['office-staff', '[data-panel="staff-list"]'], ['office-staff/2', '[data-panel="staff-papers"]'], ['leave/requests', '[data-panel="leave-waiting"]']]) for (const ui of ['desktop', 'phone']) {
  const N = await open({ width: 390, theme: 'dark', ui }); await N.go(hash, sel); await shot(`${hash.replace('/', '-')}-390-${ui}-dark`, N.page);
  const m = await N.page.evaluate((at) => { const v = document.querySelector(at)?.closest('#view, main, body') || document.body; return { there: Boolean(document.querySelector(at)), over: document.documentElement.scrollWidth - innerWidth, short: [...v.querySelectorAll('.btn.g-act, .depfield input:not([type=file]):not([type=radio]), .depfield select, .depactions .btn, .depchip')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 43.5).map((e) => `${e.className}|${e.textContent.slice(0, 20)}`) }; }, sel);
  check(`#${hash}, ${ui}: nothing wider than the screen, every control tall enough`, m.there && m.over <= 0 && !m.short.length, m); await N.close();
}
/* Papers due did not open on a phone for anybody: the phone passes null where the page expected nothing (2026-12-28). */
{ const N = await open({ width: 390, ui: 'phone' }); await N.go('compliance', '#view .panel, .m-page .panel, [data-panel]').catch(() => {}); const t = await N.page.innerText('body');
  check('Papers due opens on a phone', !/Could not load/.test(t) && /licen[cs]e|registration/i.test(t), t.slice(0, 200)); await N.close(); }
check('nothing thrown on any page', !errs.length, errs);
await browser.close(); srv.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

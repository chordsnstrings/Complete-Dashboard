/* THE DRIVERS' OWN PAGE AND THE OFFICE'S QUEUE, in the browser.
   ─────────────────────────────────────────────────────────────────────────
   api/public/me/ and api/public/driverquestions.js (docs/MASTER-PLAN.md Stage 6),
   against mockapi.mjs, whose answers here are the REAL routes over a made-up
   fleet, with a sender that keeps each text and sends nothing (mock_me.mjs).
   The sums, the sign-in rules and who may read what are proved without a
   browser in driver_page, driver_door and driver_page_pg. Here:
     · a driver signs in, reads his pay and says that a line is wrong; the
       office answers; he reads the answer;
     · the page asks /api/me/* and nothing else, and the app's own service
       worker keeps nothing of it;
     · every page of it fits 390, 820 and 1500 px, light and dark, left to right
       and right to left, with nothing too small to read or to press;
     · Arabic is offered after a named person confirmed it, with the same figures.

   PROVED BY TAKING THE CHANGE OUT (2026-12-25), each seen failing here:
   sw.js, the early return for the drivers' page  → /me/ and its files in the cache
   me.js, a question to an address of the staff's → named with its address
   me.js, "tolls are not in yet" beside the total → unsaid
   And 2026-12-26, me.js and me_routes.js put back together to what they were
   before "a sentence is true for the man who reads it" → its seven checks failed.
   And 2026-12-29, me.js, one reason for tolls that are not known → Uber's report is
   what is missing (twice: on My pay and on Tolls).
   Not proved: me.js `busy` taken out still sends one question from two presses.
   SHOTS=<dir> writes screenshots there. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium, pressed } from './browser.mjs';
import { WORDS } from '../api/public/driver_words.js';
import { dubaiDay } from '../api/public/tz.js';
import { phoneOf, CODE } from '../mock_me.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x) || '').slice(0, 600)}`)); };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`; const SHOTS = process.env.SHOTS || null;
const api = async (p) => (await fetch(base + p)).json(); const post = (p, b, by = 'ahsan') => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, dry_run: false, ...b }) }).then((r) => r.json());
const { people } = await api('/api/pay/drivers'); const listed = (await api('/api/driver-page/people')).people;
const browser = await launchChromium(); const errs = []; const asked = [];
const text = async (page, sel = '#page') => (await page.locator(sel).first().innerText()).replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const fresh = async ({ w = 390, theme = 'light' } = {}) => { const ctx = await browser.newContext({ viewport: { width: w, height: 844 }, colorScheme: theme, isMobile: w < 500, hasTouch: w < 500 }); const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(String(e).slice(0, 200))); page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && new URL(page.url()).pathname.startsWith('/me')) asked.push(u.pathname); }); return { ctx, page }; };
const form = (page, n) => page.locator('#f').getByRole('button', { name: n, exact: true });
const signIn = async (page, i, W = WORDS.en) => { await page.goto(`${base}/me/`); await page.fill('#number', phoneOf(i)); await form(page, W.send_code).click(); await page.waitForSelector('#code'); await page.fill('#code', CODE); await form(page, W.signin).click(); await page.waitForSelector('.menu'); };
const to = async (page, h) => { const was = await page.locator('#page').innerHTML(); await page.evaluate((x) => { location.hash = x; }, h); await page.waitForFunction((x) => { const p = document.querySelector('#page'); return !p.hasAttribute('aria-busy') && p.innerHTML !== x; }, was, { timeout: 8000 }).catch(() => {}); };
const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); };
const PAGES = ['how', 'trips', 'charging', 'tolls', 'account', 'fines', 'payslips', 'papers', 'questions'];
const aed = (v) => `${v < 0 ? '\u2212' : ''}AED ${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

console.log('signing in');
const A = await fresh(); const p = A.page; const me = people.find((x) => x.person_id === listed.find((l) => l.number?.endsWith('04')).person_id);
{
  await p.goto(`${base}/me/`); await p.waitForSelector('#number'); await p.fill('#number', '12'); await form(p, 'Send me a code').click(); await p.waitForFunction(() => document.querySelector('#e').textContent);
  check('a number that cannot be one is said so, and stays typed', (await text(p, '#e')) === WORDS.en.e_number && (await p.inputValue('#number')) === '12');
  await p.fill('#number', phoneOf(3)); await form(p, 'Send me a code').click(); await p.waitForSelector('#code'); check('what comes next does not say whether the number is known', (await text(p)).includes(WORDS.en.code_sent));
  await p.fill('#code', '000000'); await form(p, 'Sign in').click(); await p.waitForFunction(() => document.querySelector('#e').textContent); check('a wrong code is said in plain words', (await text(p, '#e')) === WORDS.en.e_wrong); await shot(p, 'me-code');
  await p.fill('#code', CODE); await form(p, 'Sign in').click(); await p.waitForSelector('.menu'); check('and the right one opens his page', (await text(p)).includes(me.name), me.name);
}

console.log('his pay');
{
  const r = (await api(`/api/pay/driver?person=${me.person_id}`)).result; const t = await text(p);
  check('the first figure is the staff page\u2019s Driver pay', (await text(p, '[data-pay]')) === aed(r.pay), [await text(p, '[data-pay]'), r.pay]);
  check('his share now, the next step, and the range to the end of the month', t.includes(`Your share now ${r.pct}%`) && new RegExp(`reach(es)? ${r.next.pct}%`).test(t) && t.includes(`${aed(r.range.low.pay)} to ${aed(r.range.high.pay)}`), t);
  check('what a late charge can change', r.safety ? t.includes(`One more usual charge takes ${aed(r.safety.usual_charge)} off your base`) : !/One more usual charge/.test(t), t);   // on a month's first day no charge is usual yet
  check('the estimate says when, that it can go down, and that it is no promise', /This is an estimate, worked out on \d+ \w{3} \d{4} at \d\d:\d\d/.test(t) && /can go down as well as up/.test(t) && /not a promise of pay/.test(t), t.slice(-900));
  check('tolls that are not known yet are said to be missing from what is left', r.tolls.known || t.includes(WORDS.en.w_no_tolls), t); await shot(p, 'me-pay');
  await to(p, '#/how'); const h = await text(p); const lines = r.lines.filter((l) => l.state !== 'missing' && l.amount != null); const says = (v) => `${v < 0 ? '\u2212' : ''}${aed(Math.abs(v)).slice(4)}`;
  check(`all ${lines.length} lines that are known, to the fils`, lines.every((l) => h.includes(says(l.amount))), lines.filter((l) => !h.includes(says(l.amount))));
  check('a line that is not known is said in words, never as a zero', r.lines.length > lines.length && (h.match(/not known yet/g) || []).length === r.lines.length - lines.length, h); check('"This is wrong" beside every line', (await p.locator('.row').count()) === (await p.locator('.row [data-wrong]').count()), await p.locator('.row').count()); await shot(p, 'me-how');
}

console.log('this is wrong, and the answer');
{
  await p.locator('.row', { hasText: 'Less charging' }).locator('[data-wrong]').click(); await p.waitForSelector('#note'); check('the form names the line', (await text(p, 'h1')) === 'My pay: Less charging', await text(p, 'h1'));
  await form(p, 'Send').click(); const e1 = await text(p, '#e'); await p.getByLabel('It is not mine').check(); await form(p, 'Send').click(); const e2 = await text(p, '#e'); check('it asks for the reason, then for a few words', e1 === WORDS.en.e_reason && e2 === WORDS.en.e_note, [e1, e2]); await shot(p, 'me-wrong');
  await p.fill('#note', 'I was on leave that day.'); let posts = 0; p.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/questions')) posts += 1; }); await p.evaluate(() => { const b = document.querySelector('#f .btn'); b.click(); b.click(); }); await p.waitForSelector('.box');
  check('pressed twice, it goes once, and says who answers by when', posts === 1 && /^Sent\. Ahsan answers by \d+ \w{3} \d{4}\./.test(await text(p, '.box')), [posts, await text(p, '.box')]);
  await to(p, '#/how'); check('the line says it is being checked', /being checked/.test(await text(p, '.row:has-text("Less charging")')) && !(await p.locator('.row', { hasText: 'Less charging' }).locator('[data-wrong]').count()));

  const S = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); const s = await S.newPage(); s.on('pageerror', (e) => errs.push(`staff: ${String(e).slice(0, 200)}`)); await s.goto(`${base}/?ui=desktop#driver-questions`); await s.waitForSelector('[data-panel="dq-open"] tbody tr'); const mine = s.locator('[data-panel="dq-open"] tbody tr', { hasText: 'I was on leave that day.' });
  const rt = (await mine.innerText()).replace(/\s+/g, ' '); check('the office has it, with his name, the line and the figure he saw', rt.includes(me.name) && rt.includes('Less charging') && /he saw (\u2212AED|AED 0\.00)/.test(rt) && rt.includes('Ahsan'), rt); await shot(s, 'staff-questions');
  await mine.getByRole('button', { name: 'Answer', exact: true }).click(); const F = s.locator('tr.g-formrow'); await F.getByRole('button', { name: 'He is right, and it will be corrected' }).click(); await F.locator('textarea').fill('You are right. One charge was not yours.'); await F.getByRole('button', { name: 'Haseeb', exact: true }).click(); await pressed(F.getByRole('button', { name: 'See what it will do' })); await F.getByText('Nothing is corrected by this answer').waitFor();
  check('before it is sent, the form says that no figure changes by it', await F.getByRole('button', { name: 'Send the answer' }).isVisible()); await shot(s, 'staff-answer'); await F.getByRole('button', { name: 'Send the answer' }).click(); await s.locator('[data-panel="dq-done"]', { hasText: 'One charge was not yours.' }).waitFor(); check('it moves to Answered', !(await s.locator('[data-panel="dq-open"]', { hasText: 'I was on leave that day.' }).count()));

  /* The line itself, undone from the question (RUN, finding P19). */
  const O = '[data-panel="dq-open"] tbody tr'; const dmg = s.locator(O, { hasText: 'Damage / excess' }).first(); const dt = (await dmg.innerText()).replace(/\s+/g, ' '); check('a question about a line of the account names the entry', /Entry \d+ on their account: AED [\d,]+\.\d\d/.test(dt), dt);
  await dmg.getByRole('button', { name: 'Undo this line' }).click(); const U = s.locator('tr.g-formrow'); await U.locator('[data-field="why"] input').fill('Half was agreed'); await U.getByRole('button', { name: 'Haseeb', exact: true }).click(); await pressed(U.getByRole('button', { name: 'See what it will do' })); await U.getByRole('button', { name: 'Undo this line' }).waitFor(); check('checked first: which entry, how much and what the account moves to', /is correcting entry \d+: damage/.test(await U.innerText()), await U.innerText()); await shot(s, 'staff-undo');
  await U.getByRole('button', { name: 'Undo this line' }).click(); await s.locator(O, { hasText: 'corrected' }).first().waitFor({ timeout: 8000 }).catch(() => {}); const after = (await s.locator(O, { hasText: 'Damage / excess' }).first().innerText()).replace(/\s+/g, ' '); check('the question is marked corrected, by whom and by which entry', /corrected by Haseeb, \d+ \w{3}: entry \d+ is undone by entry \d+/i.test(after) && !/Undo this line/.test(after), after); await shot(s, 'staff-corrected'); await S.close();

  await p.reload(); await to(p, '#/'); await p.waitForSelector('.menu'); check('his page says there is an answer', /New answers: 1/.test(await text(p, '.menu'))); await to(p, '#/questions'); const a = await text(p); check('and he reads it, with the name of who gave it', a.includes('You are right. It will be corrected.') && a.includes('One charge was not yours.') && /Haseeb answered on/.test(a), a); await shot(p, 'me-questions');
}

console.log('a payslip');
{
  const last = (await api('/api/pay/drivers')).months.find((m) => m.month < `${dubaiDay().slice(0, 7)}-01`).month; const run = await post('/api/pay/run/prepare', { month: last });
  /* Before the run is approved his own page has the estimate, up to the last day
     of the month; after it, one figure: the payslip's. */
  const pick = () => p.selectOption('#month', last).then(() => p.waitForFunction(() => !document.querySelector('#page').hasAttribute('aria-busy')));
  const end = new Date(Date.parse(`${dubaiDay().slice(0, 7)}-01`) - 864e5).toISOString().slice(0, 10); /* The whole date: on the 30th, "Up to 30 Nov" was taken for today's. */ const words = (d) => `${Number(d.slice(8))} ${new Date(`${d}T12:00:00Z`).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} ${d.slice(0, 4)}`; const endWords = words(end);
  await to(p, '#/'); await pick(); const past = await text(p); check('the pay of a finished month is up to its last day, not up to today', past.includes(`Up to ${endWords}`) && !past.includes(`Up to ${words(dubaiDay())}`) && /estimate/.test(past), past.slice(0, 400));
  const all = async () => (await api(`/api/pay/run?month=${last}`)).runs.find((r) => r.id === run.id).people; for (const x of (await all()).filter((r) => r.state === 'stopped')) await post('/api/pay/run/decide', { id: x.id, leave_out: true, why: 'Later' }); await post('/api/pay/run/approve', { id: run.id }, 'haseeb'); const got = (await all()).find((x) => x.person_id === me.person_id);
  await to(p, '#/payslips'); await p.locator('.menu a').first().click(); await p.waitForSelector('#print'); const t = await text(p); check('the approved month, line by line as the pay run has it', got.state === 'approved' && [got.base, got.share, got.pay, got.transfer].every((v) => t.includes(aed(v).slice(4))) && /Final, approved on/.test(t) && /Not paid yet/.test(t), [got, t]); await shot(p, 'me-payslip');
  await to(p, '#/'); await pick(); const fin = await text(p); check('My pay of that month is the payslip, to the fils, and no estimate stands beside it', fin.includes(aed(got.pay).slice(4)) && fin.includes(aed(got.transfer).slice(4)) && /Final, approved on/.test(fin) && /Not paid yet/.test(fin) && !/estimate/.test(fin), fin.slice(0, 500));
  check('and it opens it', new RegExp('^#/payslips/').test(await p.locator('a.btn.main').getAttribute('href'))); await to(p, '#/payslips'); await p.locator('.menu a').first().click(); await p.waitForSelector('#print');
  await p.emulateMedia({ media: 'print' }); check('on paper: the payslip without the buttons', !(await p.locator('#print').isVisible()) && (await p.locator('h1').isVisible())); await p.emulateMedia({ media: 'screen' });
  await to(p, '#/'); await p.selectOption('#month', `${dubaiDay().slice(0, 7)}-01`); await p.waitForFunction(() => !document.querySelector('#page').hasAttribute('aria-busy'));
}

console.log('a sentence is true for the man who reads it');
{
  /* The last finished month: its Salik statement is loaded, and the pass that
     worked it out ran today. */
  const now = `${dubaiDay().slice(0, 7)}-01`; const last = (await api('/api/pay/drivers')).months.find((m) => m.month < now).month; const pick = (page) => page.selectOption('#month', last).then(() => page.waitForFunction(() => !document.querySelector('#page').hasAttribute('aria-busy')));
  const F = await fresh(); await signIn(F.page, 0); await to(F.page, '#/account'); const acc = await text(F.page); await to(F.page, '#/fines'); const f = await text(F.page);
  check('a fine typed on his account is not denied on the page of his fines', /Traffic fine/.test(acc) && !f.includes(WORDS.en.fines_none) && /without their notice here: 1\. Advances and deductions/.test(f), f);
  await to(F.page, '#/'); await pick(F.page); await to(F.page, '#/tolls'); const tl = await text(F.page); check('the toll figures of a month that is not closed are called an estimate', /estimate/.test(tl) && /not a promise of pay/.test(tl) && /The difference, which comes off your pay/.test(tl), tl.slice(-500));
  /* What is missing is Uber's report, not the statement his crossings are on. */
  let seen = 0; await F.page.route('**/api/me/**', async (x) => { const r = await x.fetch(); let j = null; try { j = await r.json(); } catch { return x.fulfill({ response: r }); } const late = (o) => { if (!o || typeof o !== 'object') return; if (o.tolls && 'waits_for' in o.tolls) { seen += 1; Object.assign(o.tolls, { known: false, waits_for: 'refunds', charged: null }); } for (const v of Object.values(o)) if (v && typeof v === 'object') late(v); }; late(j); return x.fulfill({ response: r, json: j }); });
  await to(F.page, '#/'); await F.page.reload(); await F.page.waitForSelector('.menu'); await pick(F.page); const home = await text(F.page); await to(F.page, '#/tolls'); await pick(F.page); const nb = await text(F.page);
  check('Uber\u2019s report is what is missing: both his pages say so, and neither says the statement is', seen > 0 && home.includes(WORDS.en.w_no_refunds) && !home.includes(WORDS.en.w_no_tolls) && nb.includes(WORDS.en.toll_not_back) && !nb.includes(WORDS.en.toll_not_in) && !/The difference, which comes off your pay/.test(nb), [seen, home.slice(-400), nb.slice(0, 400)]); await F.ctx.close();

  const N = await fresh(); await signIn(N.page, 9); const none = await text(N.page); check('no pay plan: nothing is worked out, and nothing is called an estimate', (none.includes(WORDS.en.w_no_plan) || none.includes(WORDS.en.nothing_yet)) && !/estimate/.test(none), none.slice(0, 500));
  await to(N.page, '#/how'); const nh = await text(N.page); check('nor on how it is worked out', (nh.includes(WORDS.en.w_no_plan) || nh.includes(WORDS.en.nothing_yet)) && !/estimate/.test(nh), nh);
  await to(N.page, '#/tolls'); await pick(N.page); const nt = await text(N.page); check('his crossings are listed, and the statement they are on is not called missing', /AED 4\.00/.test(nt) && !nt.includes(WORDS.en.toll_not_in) && nt.includes(WORDS.en.toll_no_pay), nt.slice(0, 300)); await N.ctx.close();

  const H = await fresh(); await signIn(H.page, 6); const ho = await text(H.page); check('the company pays his tolls, so they are not among what comes off', /Your basic salary/.test(ho) && !/Tolls not refunded/.test(ho) && ho.includes(WORDS.en.after_note_hotel), ho); await H.ctx.close();
}

console.log('it fits, and can be read and pressed');
const small = () => { const out = []; const wide = document.documentElement.scrollWidth - document.documentElement.clientWidth; if (wide > 0) out.push(`${wide}px too wide`);
  for (const e of document.querySelectorAll('#page *')) { const r = e.getBoundingClientRect(); if (!r.height) continue; if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12) out.push(`small text: ${e.textContent.slice(0, 30)}`); if (e.matches('a, button, select, textarea, .pick, input:not([type=radio])') && r.height < 44) out.push(`${Math.round(r.height)}px high: ${e.textContent.slice(0, 30)}`); } return out; };
const fits = async (page, name) => { const bad = []; for (const h of ['', ...PAGES]) { await to(page, `#/${h}`); const o = await page.evaluate(small); if (o.length) bad.push(`${h || 'pay'}: ${o.slice(0, 3)}`); if (!(await page.locator('h1').count()) || /\{\w+\}|undefined|NaN|null/.test(await text(page))) bad.push(`${h}: broken text`); await shot(page, `${name.replace(/\W+/g, '-')}-${h || 'pay'}`); } check(name, !bad.length, bad.join(' | ')); };
for (const [w, theme, i] of [[390, 'light', 4], [390, 'dark', 6], [820, 'dark', 5], [1500, 'light', 9]]) { const { ctx, page } = await fresh({ w, theme }); await signIn(page, i); await fits(page, `${w} px, ${theme}, ${people.find((x) => x.person_id === listed.find((l) => l.number?.endsWith(String(i + 1).padStart(2, '0')))?.person_id)?.plan || 'no plan'} driver`); await ctx.close(); }

console.log('another language');
{
  check('Arabic and Urdu are not offered while nobody has read them', !(await p.locator('.langs').count())); await to(p, '#/'); const en = (await text(p, '[data-pay]'));
  const S = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); const s = await S.newPage(); await s.goto(`${base}/?ui=desktop#driver-questions/languages`); const L = s.locator('[data-panel="dl-ar"]'); await L.waitFor(); await L.getByRole('button', { name: 'Yes, all of them, and they are right' }).click(); await L.getByRole('button', { name: 'Ahsan', exact: true }).click(); await pressed(L.getByRole('button', { name: 'See what it will do' })); check('it is not shown without the name of the person who read it', /Type the name of the person who read it/.test(await L.innerText()));
  await L.locator('input').first().fill('Test Reader'); await pressed(L.getByRole('button', { name: 'See what it will do' })); await L.getByRole('button', { name: 'Show Arabic to drivers' }).click(); await s.locator('[data-panel="dl-ar"]', { hasText: 'Hide Arabic from drivers' }).waitFor(); await shot(s, 'staff-languages'); await S.close();
  await p.reload(); await p.waitForSelector('.langs'); check('confirmed: Arabic is offered and Urdu is not', (await p.locator('.langs button').allInnerTexts()).join() === 'English,العربية'); await p.locator('.langs button').nth(1).click(); await p.waitForFunction(() => document.documentElement.dir === 'rtl' && document.querySelector('.menu')); check('the page runs right to left, with the same figure', (await text(p, '[data-pay]')) === en && (await p.evaluate(() => document.documentElement.lang)) === 'ar'); await fits(p, '390 px, Arabic');
  const mixed = await p.evaluate(() => document.querySelector('#page').innerText); check('no English sentence is left on it', !/[a-z]{4,} [a-z]{3,}/i.test(mixed.replace(/\u201c[^\u201d]*\u201d/g, '').replace(/You are right\. One charge was not yours\.|I was on leave that day\./g, '')), mixed.match(/.{0,30}[a-z]{4,} [a-z]{3,}.{0,30}/i)?.[0]);
}

console.log('nothing left behind');
{
  check(`every one of the ${asked.length} questions of the page went to /api/me/`, asked.length > 60 && asked.every((u) => u.startsWith('/api/me/')), [...new Set(asked.filter((u) => !u.startsWith('/api/me/')))]);
  await to(p, '#/'); await p.locator('#out').click(); await p.waitForSelector('#number'); await p.goBack().catch(() => {}); await p.waitForTimeout(400); check('signed out: nothing of his is on the page, nor one step back', !(await text(p)).includes(me.name) && (await A.ctx.cookies()).every((c) => c.name !== 'fm_driver' || !c.value)); check('the browser keeps the language and nothing else', JSON.stringify(await p.evaluate(() => Object.keys(localStorage))) === '["fm_driver_lang"]');
  const { ctx, page } = await fresh(); await page.goto(`${base}/?ui=phone#today`); /* The dashboard loads itself once more when its worker takes over. */
  const on = await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 15000 }).then(() => true).catch(() => false); await page.waitForLoadState('networkidle'); await page.goto(`${base}/me/`).catch(() => page.goto(`${base}/me/`)); const held = await page.evaluate(() => !!navigator.serviceWorker.controller); await signIn(page, 11); await to(page, '#/how');
  const kept = await page.evaluate(async () => { const out = []; for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) { const u = new URL(r.url).pathname; if (/^\/(api\/)?me(\/|$)/.test(u)) out.push(u); } return out; }); check('on a phone that also has the dashboard, its worker keeps nothing of his', on && held && kept.length === 0, [on, held, kept]); await ctx.close();
  process.env.PAY_BY_DRIVER = 'closed'; const r = await fetch(`${base}/me/`); const c = await fresh(); await c.page.goto(`${base}/?ui=desktop#driver-questions`); await c.page.waitForSelector('[data-panel]'); const t = await text(c.page, '#view'); check('closed: the page is not there, and the office\u2019s names nobody and says why', r.status === 404 && /not shown yet/.test(t) && !people.some((x) => t.includes(x.name)), t.slice(0, 300)); await shot(c.page, 'staff-closed'); process.env.PAY_BY_DRIVER = 'practice';
}
check('nothing threw', errs.length === 0, errs.join(' | '));
await browser.close(); srv.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

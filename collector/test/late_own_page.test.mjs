/* LATE STARTS OPENS ON WHO TO RING: the page and the phone screen in a real
   browser on the practice server (mock_late.mjs: the real reading over eight
   made-up drivers, one for every state; its clock never reads earlier than 10:00).
   ─────────────────────────────────────────────────────────────────────────
   OPS (docs/FIX-STATUS.md), 2026-12-30.
   REVERSIONS: see the end of the file. */
import { app as mock } from '../mockapi.mjs';
import { launchChromium } from './browser.mjs';
import { ROLES } from '../api/public/access_model.js';
import { lateClaim, lastKnown, ownStart } from '../api/public/lateown.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x) ?? '').slice(0, 900)}`); } };
const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
await Promise.all(['/api/calls', '/api/texts'].map((x) => fetch(base + x))); // the made-up fleet is built once, before a page waits for it
const day = new Date(Date.now() + 144e5).toISOString().slice(0, 10); const own = async () => (await (await fetch(`${base}/api/online-time?day=${day}&only=own`)).json()).own;
const browser = await launchChromium();
const open = async ({ ui = 'desktop', width = 1280, hash = 'online-time', role = null, scheme = 'light', answer = null } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: scheme }); const page = await ctx.newPage(); const errs = []; const asked = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('request', (x) => { const u = new URL(x.url()); if (u.pathname.startsWith('/api/')) asked.push(`${x.method()} ${u.pathname}${u.search}`); });
  await page.addInitScript(() => document.addEventListener('click', (e) => { if (e.target.closest('a[href^="tel:"]')) e.preventDefault(); }, true));
  const r = ROLES.find((x) => x.code === role); const lv = r ? { ...r.levels } : null;
  if (r) await page.route('**/api/auth/me*', (x) => x.fulfill({ json: { signedIn: true, kind: 'user', user: { id: 7, name: 'Practice Person', email: 'practice@example.test', prefs: {} }, roles: [role], grants: [{ role, fleet: null }], phase: 'optional', fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }], access: { levels: lv, levelsAny: lv, byFleet: { ecosine: lv, egari: lv }, caps: [...r.caps], capsAny: [...r.caps], scope: null } } }));
  if (answer) await page.route('**/api/online-time?*', (x) => x.fulfill({ json: { day, own: answer } }));
  await page.goto(`${base}/?ui=${ui}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForSelector('.lo, .lo-rest, .panel, .m-card', { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(500);
  const words = async (sel) => ((await page.locator(sel).first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const part = (k) => page.locator(`.lo-part[data-part=${k}]`); const names = (k) => part(k).locator('.lo-who > b').allInnerTexts();
  return { page, errs, asked, words, part, names, root: ui === 'phone' ? '.m-deck' : '#view' };
};
const wide = (page) => page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('.lo-row, .lo-note, .lo-h')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className)]);

console.log('1. the words');
check('a planned and a usual start, and one that varies', ownStart('06:00', 'plan') === 'planned 06:00' && ownStart('05:40', 'usual') === 'usually 05:40' && ownStart('05:40', 'usual', true) === 'usually 05:40, but it varies');
const T = new Date(`${day}T10:00:00+04:00`); const ago = (h) => new Date(T.getTime() - h * 36e5).toISOString();
check('what was last known: the later of the two, with the day in words', lastKnown({ last_online_at: ago(13), last_booking_at: ago(20) }, T) === 'last online yesterday at 21:00' && lastKnown({ last_online_at: null, last_booking_at: ago(5) }, T) === 'last booking today at 05:00' && lastKnown({}, T) === 'not online in the last 14 days', lastKnown({ last_online_at: ago(13), last_booking_at: ago(20) }, T));
const say = (o) => lateClaim({ grace_min: 30, known: 9, count: 0, to_call: 0, to_come: 0, waiting: 0, ...o });
check('one, many, all rung, nobody, and nobody can be judged', say({ count: 1, to_call: 1 }).claim === '1 driver is late and not seen' && /^None rung yet/.test(say({ count: 3, to_call: 3 }).sub) && /^All of them were rung/.test(say({ count: 3 }).sub) && say({}).claim === 'Nobody is late and not seen' && say({ known: 0 }).claim === 'No driver\u2019s start time is known today');
check('while drivers wait for the feed, an empty list does not say that nobody is late', say({ waiting: 4 }).claim === '4 drivers past their start cannot be judged yet' && say({ waiting: 4 }).tone === null && say({}).claim === 'Nobody is late and not seen' && say({}).tone === 'good', say({ waiting: 4 }));

const first = await own();
for (const [ui, width] of [['desktop', 1280], ['phone', 390]]) {
  console.log(`\n2. ${ui}: whom to ring is the first thing`);
  const O = await open({ ui, width }); const d = await own(); const text = await O.words(O.root);
  check('the first line is the number, and it is the number My shift shows', text.includes(`${d.count} drivers are late and not seen`) && text.indexOf('late and not seen') < 400, text.slice(0, 300));
  if (ui === 'desktop') check('the page has its name, and says what it is now', (await O.words('#viewTitle')) === 'Late starts' && /past their own start time/.test(await O.words('#viewSub')), [await O.words('#viewTitle'), await O.words('#viewSub')]);
  check('nobody rung yet comes first, the longest late on top', JSON.stringify(await O.names('todo')) === JSON.stringify(d.rows.filter((r) => !r.called).map((r) => r.name)), await O.names('todo'));
  const top = await O.words('.lo-part[data-part=todo] .lo-row'); check('a row says the start and where it is from, how late, and what was last known', /(usually|planned) \d\d:\d\d/.test(top) && /\d+ h( \d+ min)? late/.test(top) && /last online yesterday at 21:05/.test(top), top);
  check('every row has Call', await O.page.locator('.lo-row').count() === await O.page.locator('.lo-row .rc-call').count());
  check('the shift plan is named as planned, and a habit nobody keeps to as one', /planned 06:00/.test(text) && /usually 07:30, but it varies/.test(text), text);
  check('who said they are not coming is apart, and not in the number', (await O.names('off')).length === d.not_coming.length && /Not coming today/.test(text) && /Day off/.test(await O.words('.lo-part[data-part=off]')));
  check('how many have no start time known, why, and the way to the shift plan', /1 driver with no start time known, so never called late: 1 with fewer than 5 days/.test(text) && await O.page.locator('.lo-none a[href*="shift-plan"]').count() === 1, text.slice(-600));
  check('one light question to the server, not the whole day', O.asked.filter((x) => x.includes('/api/online-time')).every((x) => x.includes('only=own')) && O.asked.filter((x) => x.includes('/api/online-time')).length === 1, O.asked.filter((x) => x.includes('online')));
  check('nothing is thrown, and nothing is wider than the screen', !O.errs.length && (await wide(O.page))[0] <= 0 && (await wide(O.page)).length === 1, [O.errs, await wide(O.page)]);

  console.log(`\n3. ${ui}: a call moves the row`);
  const [who] = await O.names('todo'); const n = (await O.names('todo')).length; const li = O.page.locator('.lo-row', { hasText: who });
  await li.locator('.rc-call').click(); await O.page.waitForTimeout(250); await li.getByRole('button', { name: ui === 'phone' ? 'No answer' : 'Coming', exact: true }).click(); await O.page.waitForTimeout(200);
  if (await li.locator('[data-by]').count()) await li.locator('[data-by]').first().click(); await O.page.waitForTimeout(700);
  const rung = await O.names('rung'); check('under those rung already, at once and without a new reading of the list', rung.includes(who) && (await O.names('todo')).length === n - 1 && O.asked.filter((x) => x.includes('/api/online-time')).length === 1, [who, rung]);
  check('the answer and who wrote it are on the row', new RegExp(`Ahsan: ${ui === 'phone' ? 'No answer' : 'Coming'}`).test(await li.innerText()), await li.innerText());
  check('the number stays, and one fewer waits for a call', new RegExp(`${d.count} drivers are late and not seen`).test(await O.words(O.root)) && new RegExp(d.to_call === 1 ? 'All of them were rung' : `${d.to_call - 1} not rung yet`).test(await O.words(O.root)), (await O.words(O.root)).slice(0, 300));
  const after = await own(); check('the next person who opens it sees the same', after.count === d.count && after.rows.find((r) => r.name === who).called?.by === 'ahsan', after.rows.map((r) => r.called));
  if (ui === 'desktop') { /* pressed the wrong one: taken back, and the row is with those nobody rang again, now and not in two minutes */
    await li.locator('.rc-call').click(); await li.getByRole('button', { name: 'Take back', exact: true }).first().click(); await li.locator('.depform textarea, .depform input[type=text]').last().fill('Pressed on the wrong driver');
    if (await li.locator('.depform [data-by]').count()) await li.locator('.depform [data-by]').first().click(); await li.getByRole('button', { name: 'Take it back' }).click(); await O.page.waitForFunction((w) => [...document.querySelectorAll('.lo-part[data-part=todo] .lo-row')].some((x) => x.textContent.includes(w)), who, { timeout: 5000 }).catch(() => {});
    check('a call taken back: not rung yet, at once', (await O.names('todo')).includes(who) && !(await O.names('rung')).includes(who), [await O.names('todo'), await O.names('rung')]); }
  if (ui === 'phone') { check('what is pressed is 44 px', (await O.page.evaluate(() => [...document.querySelectorAll('.m-seg button, .lo-row a, .lo-row button, .lo-note a')].filter((e) => e.offsetWidth && e.getBoundingClientRect().height < 43.5).map((e) => `${e.textContent}|${Math.round(e.getBoundingClientRect().height)}`))).length === 0, await O.page.evaluate(() => [...document.querySelectorAll('.m-seg button, .lo-row a, .lo-row button, .lo-note a')].filter((e) => e.offsetWidth && e.getBoundingClientRect().height < 43.5).map((e) => `${e.textContent}|${Math.round(e.getBoundingClientRect().height)}`))); }

  console.log(`\n4. ${ui}: everybody, one press away`);
  if (ui === 'phone') await O.page.locator('.m-seg button[data-id="one-time"]').click(); else await O.page.locator('#view .tabs a', { hasText: 'Everybody' }).click(); await O.page.waitForTimeout(1500); const all = await O.words(O.root);
  check('the one time a reader sets, and every driver', /Started on time/.test(all) && await O.page.locator(`${O.root} input[type=time]`).count() === 1, all.slice(0, 400));
  if (ui === 'phone') { await O.page.locator('.m-seg button[data-id="all"]').click(); await O.page.waitForTimeout(200); }
  check('and the Excel file', await O.page.locator(O.root).getByRole('button', { name: /Excel/ }).count() === 1);
  check('with each driver\u2019s own start beside it', /usually 05:40/.test(await O.words(O.root)) && /planned 06:00/.test(await O.words(O.root))); check('and nowhere that no start time of a driver is recorded', !/are not recorded|No rota is kept/.test(await O.page.locator(O.root).innerHTML()));
  check('nothing thrown', !O.errs.length, O.errs); await O.page.context().close();
}

console.log('\n5. a sick driver leaves the count');
{ const O = await open(); const d = await own(); const who = (await O.names('todo'))[0] || (await O.names('rung'))[0]; const li = O.page.locator('.lo-row', { hasText: who }); await li.locator('.rc-call').click(); await O.page.waitForTimeout(250); await li.getByRole('button', { name: 'Sick', exact: true }).click(); await O.page.waitForTimeout(200); if (await li.locator('[data-by]').count()) await li.locator('[data-by]').first().click(); await O.page.waitForTimeout(700);
  check('apart, and one fewer in the line at the top', (await O.names('off')).includes(who) && (await O.words('.vdct')).startsWith(`${d.count - 1} driver`), await O.words('.vdct')); await O.page.context().close(); }

console.log('\n6. fits, in light and dark'); const far = { ...first, waiting: 12, rows: first.rows.map((r) => ({ ...r, name: `${r.name} Bin Abdulrahman Al Practice`, varies: true })) };
for (const [ui, width, scheme] of [['desktop', 1280, 'dark'], ['desktop', 768, 'light'], ['desktop', 360, 'light'], ['phone', 360, 'light'], ['phone', 360, 'dark']]) {
  const O = await open({ ui, width, scheme, answer: far }); if (width === 360) { await O.page.locator('.lo-row .rc-call').first().click(); await O.page.waitForTimeout(300); }
  const w = await wide(O.page); const faint = await O.page.evaluate(() => { const lum = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; }; const back = (e) => { for (let n = e; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (!/, 0\)$|transparent/.test(c)) return c; } return 'rgb(255,255,255)'; };
    return [...document.querySelectorAll('.lo-who, .lo-start, .lo-what b, .lo-what span, .lo-sub, .lo-note')].filter((e) => { const a = lum(getComputedStyle(e).color); const b = lum(back(e)); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) < 4.5; }).map((e) => e.className || e.tagName); });
  check(`${ui} at ${width}, ${scheme}: nothing wider, and every line can be read`, w[0] <= 0 && w.length === 1 && !faint.length && !O.errs.length, [w, faint, O.errs]); if (width === 1280) check('drivers the feed has not reached are said not to be judged', /12 drivers past their start cannot be judged yet/.test(await O.words('#view'))); await O.page.context().close();
}

console.log('\n7. left open through a shift');
{ const O = await open(); await O.page.context().close(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); const page = await ctx.newPage(); let asked = 0;
  await page.addInitScript(() => { const every = window.setInterval; window.setInterval = (f, ms, ...x) => every(f, ms === 120000 ? 600 : ms, ...x); }); page.on('request', (x) => { if (x.url().includes('only=own')) asked += 1; });
  await page.goto(`${base}/?ui=desktop#online-time`, { waitUntil: 'load' }); await page.waitForSelector('.lo-row'); await page.waitForTimeout(1600); const before = asked; check('the list is read again by itself', before >= 2, before);
  await page.locator('.lo-row .rc-call').first().click(); await page.waitForTimeout(300); const typing = asked; await page.waitForTimeout(1500); check('but not under somebody writing down a call', asked === typing && await page.locator('.rc-pane').count() === 1, [typing, asked]);
  await page.evaluate(() => { location.hash = 'online-hours'; }); await page.waitForTimeout(1200); const gone = asked; await page.waitForTimeout(1500); check('and no more once the page is left', asked === gone, [gone, asked]); await ctx.close(); }

console.log('\n8. who sees it');
{ const D = await open({ role: 'DSP' }); check('the Dispatcher, whose first page it is, has the list and Call', (await D.names('todo')).length + (await D.names('rung')).length > 0 && await D.page.locator('.lo-row .rc-call').count() > 0, await D.words('#view')); await D.page.context().close();
  const C = await open({ role: 'HRO', answer: { ...first, rows: null, not_coming: null } }); const t = await C.words('#view'); check('a role without bookings is told so, not that nobody is late', /not shown to your role/.test(t) && !/Nobody is late/.test(t), t.slice(0, 500)); await C.page.context().close(); }
{ const F = await open({ answer: { ...first, count: 0, to_call: 0, rows: [], not_coming: [] } }); const t = await F.words('#view'); check('nobody late: said, with who is still to come', /Nobody is late and not seen/.test(t) && /1 driver still to start today/.test(t), t.slice(0, 400)); await F.page.context().close(); }

await browser.close(); srv.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
/* REVERSIONS, each tried on 2026-12-30:
   · api/public/lateown.js: the row not moved after a call: three fail in sections 3 and 5.
   · the rows drawn in another order than the server's: "nobody rung yet comes first" fails.
   · api/public/onlinetime.js opening on everybody again: section 2 fails, "the first line is the number" first.
   · "Nobody is late" to a role that is not shown the list: "a role without bookings" fails.
   · app.css without the 44 px of the links: "what is pressed is 44 px" fails.
   · keepLate without the look at an open form: "but not under somebody writing" fails. */

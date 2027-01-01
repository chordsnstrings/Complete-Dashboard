/* A TARGET FOR ONE DRIVER (api/own_target.js, api/own_target_routes.js,
   api/public/driver_target.js; docs/RUN-PLAN.md, finding P16).
   Made-up drivers. Two drive every day of the first six days of October 2026
   and a day's plan is shared between them; one of them is given a target.
   1. The figure: the amount, spread over the month as the fleet's is, in place
      of that driver's share, on the Month target page and on Below target alike.
      The other driver's target does not move. A month before it starts, and a
      month after it is handed back, ask what the app works out.
   2. The routes: a reason, not older than last month, one per month, taken back
      and never deleted; only who keeps the watch lists.
   3. The pages, against the practice server.
   Run on 2026-12-28 with the change taken out: withOwn returning the shares as
   they came, 4 of section 1 fail; `undone_at IS NULL` out of loadOwnTargets,
   "taken back" and two more fail; the month check out of ownIn, section 1 fails. */
import './month_under_way.mjs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { monthView } from '../api/target_month.js';
import { lowperfView } from '../api/lowperf.js';
import { saveTarget, addDays } from '../api/revenue_target.js';
import { app as mock } from '../mockapi.mjs';
import { launchChromium, pressed } from './browser.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  \u2713 ${n}`)) : (fail++, console.log(`  \u2717 ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const near = (a, b) => a != null && b != null && Math.abs(a - b) < 0.02;

const db = new PGlite(); await applySchema(db); const q = (s, p = []) => db.query(s, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine'),('egari','Egari') ON CONFLICT DO NOTHING`);
let n = 0;
const trip = (id, name, day, hour, price) => q(`INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, payment_type, price, currency, raw)
  VALUES ('uber', $1, 'ecosine', $2, $3, $4, $5::timestamptz, $5::timestamptz + interval '20 minutes', 'completed', 'card', $6, 'AED', '{}'::jsonb)`, [`t${++n}`, id, name, `T0000${id.slice(-1)}`, `${day}T0${hour}:00:00Z`, price]);
for (let d = '2026-09-20'; d <= '2026-10-31'; d = addDays(d, 1)) for (const [id, name] of [['u-1', 'Test Driver One'], ['u-2', 'Test Driver Two']]) { await trip(id, name, d, 5, 30); await trip(id, name, d, 7, 30); }
for (const [i, name] of [[1, 'Test Driver One'], [2, 'Test Driver Two']]) { await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [i, name]); await q(`INSERT INTO driver_platform_id (driver_id, platform, external_id) VALUES ($1, 'uber', $2)`, [i, `u-${i}`]); }
await saveTarget(q, { month: '2026-10', gross: 6200, now: new Date('2026-10-01T10:00:00+04:00'), by: 7, byLabel: 'owner@example.test' });
const T = '2026-11-01'; const view = async (today = T, month = '2026-10') => { const v = await monthView(q, { today, month }); return { v, one: v.drivers.rows.find((r) => r.driver_ext_id === 'u-1'), two: v.drivers.rows.find((r) => r.driver_ext_id === 'u-2') }; };
const below = async (from, to, today = T) => { const v = await lowperfView(q, { from, to, today }); return { one: v.rows.find((r) => r.driver_ext_id === 'u-1'), two: v.rows.find((r) => r.driver_ext_id === 'u-2') }; };
const put = (from, amount, why = 'made up') => q(`INSERT INTO driver_target (person_id, from_month, amount, why, set_by) VALUES (1, $1, $2, $3, 'ahsan') RETURNING id::int AS id`, [from, amount, why]).then((r) => r[0].id);

console.log('1. the figure');
{
  const b = await view(); check('the whole month counts, and both are asked the same', b.v.drivers.counted_days === 31 && near(b.one.gross_target, b.two.gross_target) && b.one.own_target === null && b.v.drivers.totals.own_targets === 0, b.v.drivers.totals);
  const id = await put('2026-10-01', 1240, 'Works part time'); const a = await view();
  check('a whole month asks the whole amount', near(a.one.gross_target, 1240), a.one);
  check('nobody else is asked more or less', a.two.gross_target === b.two.gross_target && a.two.own_target === null);
  check('the row says that it was set, for how much, since when, why and by whom', a.one.own_target.amount === 1240 && a.one.own_target.from === '2026-10' && a.one.own_target.why === 'Works part time' && a.one.own_target.by === 'ahsan' && a.v.drivers.totals.own_targets === 1, a.one);
  const w0 = await below('2026-10-01', '2026-10-06'); check('Below target asks the same for the same days: six thirty-firsts', !w0.one || near(w0.one.gross_target, 240), w0.one);
  await q(`UPDATE driver_target SET undone_by = 'ahsan', undone_at = now(), undone_why = 'a slip' WHERE id = $1`, [id]);
  check('taken back, the driver is asked what the app works out', near((await view()).one.gross_target, b.one.gross_target));
  const big = await put('2026-10-01', 6200); const w = await below('2026-10-01', '2026-10-06');
  check('a driver on target for their share can be below a target of their own, and Below target lists them with it', near(w.one.gross_target, 1200) && w.one.gross === 360 && w.one.own_target.amount === 6200 && near(w.one.per_day_target, 200), w.one);
  await q(`UPDATE driver_target SET undone_by = 'ahsan', undone_at = now(), undone_why = 'a slip' WHERE id = $1`, [big]);
  await put('2026-11-01', 9000); check('the month before it starts asks what the app works out', near((await view()).one.gross_target, b.one.gross_target) && (await view()).one.own_target === null);
  await q(`UPDATE driver_target SET undone_by = 'ahsan', undone_at = now(), undone_why = 'a slip' WHERE undone_at IS NULL`);
  await put('2026-09-01', 9300); check('it stands until the next one', near((await view()).one.gross_target, 9300));
  await put('2026-10-01', null, 'back to full time'); check('handed back, the app\u2019s is asked again', near((await view()).one.gross_target, b.one.gross_target) && (await view()).one.own_target === null);
  let kept = ''; try { await q('DELETE FROM driver_target'); } catch (e) { kept = String(e.message); } check('nothing is deleted', kept !== '', kept);
}

console.log('\n2. the routes');
let as = null; const m = await mountAll(db, { pre: (app) => app.use((req, _r, next) => { if (as) req.fm = as; next(); }) });
const post = async (path, body) => { const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', ...body }) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10); const M = today.slice(0, 7); const back = (k) => { let d = `${M}-01`; for (let i = 0; i < k; i++) d = `${addDays(d, -1).slice(0, 7)}-01`; return d.slice(0, 7); };
{
  const P = '/api/target/driver'; const body = { person_id: 2, from_month: M, amount: '7,500', why: 'New driver' };
  check('it wants a reason, an amount above nothing and a month', (await post(P, { ...body, why: '' })).status === 400 && (await post(P, { ...body, amount: 0 })).status === 400 && (await post(P, { ...body, from_month: 'soon' })).status === 400);
  const old = await post(P, { ...body, from_month: back(2) }); check('an older month than the last keeps the target it was judged on', old.status === 400 && /at the earliest/.test(old.body.detail), old.body);
  check('nothing to hand back: refused', (await post(P, { ...body, amount: null })).status === 409);
  const c = await post(P, body); const no = (await q('SELECT count(*)::int AS n FROM driver_target WHERE person_id = 2'))[0].n;
  check('checked first: the sentence says who, how much and from when, and nothing is saved', c.status === 200 && /Test Driver Two is asked AED 7,500\.00 of Gross Revenue a month/.test(c.body.sentence) && no === 0, c.body);
  const s = await post(P, { ...body, dry_run: false }); check('saved', s.status === 200, s.body); check('a second one from the same month is refused', (await post(P, { ...body, amount: 100, dry_run: false })).status === 409);
  const g = (await m.get(`${P}?person=2&_=1`)).body; check('the driver\u2019s page reads what stands, and why no figure is there yet', g.now.amount === 7500 && g.list.length === 1 && (g.so_far != null || g.why_not.length > 10), g);
  check('nobody we know: 404', (await m.get(`${P}?person=99&_=1`)).status === 404);
  const u = await post(`${P}/undo`, { id: g.now.id, why: 'wrong driver', dry_run: false }); check('taken back, it stays on the list', u.status === 200 && /what the app works out/.test(u.body.sentence) && (await m.get(`${P}?person=2&_=2`)).body.list[0].undone_by === 'ahsan', u.body);
  check('…and is not taken back twice', (await post(`${P}/undo`, { id: g.now.id, why: 'wrong driver', dry_run: false })).status === 409);
  const { manifest } = await import('../api/access/manifest.js').catch(() => ({})); const list = manifest || JSON.parse((await import('node:fs')).readFileSync(new URL('../api/access/manifest.json', import.meta.url)));
  check('only who keeps the watch lists sets one', list.filter((r) => r.path.startsWith(P) && r.method === 'POST').every((r) => r.cap === 'watchlist.edit'));
}

console.log('\n3. the pages');
{
  const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`; const browser = await launchChromium(); const errs = [];
  const open = async (hash, w = 1440, phone = false) => { const ctx = await browser.newContext({ viewport: { width: w, height: 1000 }, serviceWorkers: 'block' }); const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(String(e).slice(0, 200))); await page.goto(`${base}/?ui=${phone ? 'phone' : 'desktop'}#${hash}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(900); return { page, close: () => ctx.close() }; };
  const words = async (page, sel) => ((await page.locator(sel).first().innerText({ timeout: 4000 }).catch(() => '')) || '').replace(/\s+/g, ' ').trim(); const P = '[data-panel="driver-target"]';
  const mt = await open('month-target'); const all = await words(mt.page, '#view'); check('Month target says whose target was set', /with a target of their own/.test(all), all.slice(0, 600)); await mt.close();
  const lp = await open('low-performers'); check('Below target says it on the row', /set for this driver/.test(await words(lp.page, '#view'))); await lp.close();
  const lpm = await open('low-performers', 390, true); check('and on the phone\u2019s own list', /of target set for this driver/.test(await words(lpm.page, 'body')), (await words(lpm.page, 'body')).slice(0, 300)); await lpm.close();
  const { page, close } = await open('driver/p402'); const t = await words(page, P);
  check('the driver\u2019s page says what is asked, what was earned, and who worked it out', /AED [\d,.]+ of AED [\d,.]+ from the start of/.test(t) && /Worked out by the app|Set for this driver/.test(t), t);
  const press = async (name) => { await pressed(page.locator(P).getByRole('button', { name, exact: true }).first()); await page.waitForTimeout(700); };
  await press(/Set for this driver/.test(t) ? 'Change the target' : 'Set a target'); await page.fill(`${P} [data-field="tg-aed"] input`, '8000'); await page.fill(`${P} [data-field="tg-why"] input`, 'Back from leave');
  await page.locator(P).getByText('Haseeb', { exact: true }).first().click(); await press('See what it does'); check('checked first, in a sentence', /is asked AED 8,?000\.00/.test(await words(page, P)), await words(page, P));
  await press('Set the target'); const s = await words(page, P); check('saved: it stands on the page, with the reason', /Set for this driver: AED 8,000\.00 a month/.test(s) && /Back from leave/.test(s), s);
  if (process.env.SHOTS) await page.locator(P).screenshot({ path: `${process.env.SHOTS}/own-target.png` });
  await press('Take it back'); await page.locator(`${P} .g-formrow`).getByText('Haseeb', { exact: true }).first().click().catch(() => {}); await page.fill(`${P} [data-field="why"] input`, 'Wrong driver'); await page.locator(`${P} .g-formrow`).getByRole('button', { name: 'Take it back', exact: true }).click(); await page.waitForTimeout(900);
  check('taken back: the reason stays on the list', /took it back: Wrong driver/.test(await words(page, P)), await words(page, P)); await close();
  /* The 1st of a month: no day has settled, and the reason is a long sentence. It was folded behind "1 note", so the panel
     said who works the target out and not that there is none yet (2027-01-01). Seen failing with a plain paragraph in its place. */
  { const why = 'Nothing of January 2027 has finished yet \u2014 the first day is judged the morning after it.'; const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' }); const first = await ctx.newPage();
    await first.route(/\/api\/target\/driver\?/, async (r) => { const d = await (await r.fetch()).json(); await r.fulfill({ json: { ...d, so_far: null, why_not: why } }); });
    await first.goto(`${base}/#driver/p402`, { waitUntil: 'networkidle' }); await first.waitForTimeout(900); const f = await words(first, P);
    check('on a month\u2019s first day it says why there is no figure yet, in sight', f.includes(why), f); await ctx.close(); }
  for (const w of [390, 820]) { const x = await open('driver/p402', w); const wide = await x.page.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(`nothing is wider than the screen at ${w} px`, wide <= 0, wide); await x.close(); }
  check('no page error', !errs.length, errs.join(' | ')); await browser.close();
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

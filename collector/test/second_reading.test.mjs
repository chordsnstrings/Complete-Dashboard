/* What the second reading of every screen found wrong in the shared files, the
   phone and the Today screens (2026-12-26).
   ═══════════════════════════════════════════════════════════════════════════
   One check for each figure or rule that changed; a change of words is held by
   the suite of its own page. Every check was watched to fail with its change
   taken out, that day; what was taken out stands beside it.

   Synthetic data only: the mock, and fixtures built here. */
import { harness } from './arkiv_pages.mjs';
import { answerFor } from '../api/public/answers.js';
import { beforeStart } from '../api/public/onlinetime.js';
import { pathChart } from '../api/public/targetmonth.js';
import { todayTiles } from '../api/public/targetpage.js';

const { check, start, open, done } = harness('The second reading of every screen');

/* Before the start time nobody can be late. REVERSION: drop the clock from
   beforeStart -> the second check fails; drop the day -> the third. */
const D = { expected_start: '06:00', day: '2026-12-27', totals: { late: 0 } };
check('at 01:11 with a start of 06:00 nobody can be late yet', beforeStart(D, new Date('2026-12-26T21:11:00Z')) === true);
check('…at 06:30 they can', beforeStart(D, new Date('2026-12-27T02:30:00Z')) === false);
check('…and a day that is over is judged at any hour', beforeStart({ ...D, day: '2026-12-26' }, new Date('2026-12-26T21:11:00Z')) === false);

/* "▼ 0 trips behind the pace". REVERSION: the tile's old line -> fails. */
{
  const sub = (ahead) => todayTiles({ clock: '10:00', revenue: { absent: 'x' }, trips: { done: 5, target: 50, ahead, need_by_now: 5 } }, null).find((t) => t.key === 'tp-trips').sub;
  check('a difference that rounds to no trip is "on the pace", with no mark', sub(-0.3) === 'on the pace' && sub(0.4) === 'on the pace', sub(-0.3));
  check('…one trip is still behind it', sub(-1) === '▼ 1 trip behind the pace', sub(-1));
}

/* The line marked "today" stood over yesterday's number. REVERSION: the old tx
   (the start of the day) -> fails. */
{
  const days = Array.from({ length: 5 }, (_, i) => ({ day: `2026-12-0${i + 1}`, n: i + 1, state: i < 2 ? 'past' : i === 2 ? 'today' : 'future',
    plan_to_date: 100 * (i + 1), earned_to_date: i < 2 ? 100 * (i + 1) : null, at_avg: i >= 2 ? 100 * (i + 1) : null, at_recent: null }));
  const svg = pathChart({ trajectory: { series: days, target: 500, avg: {}, recent: {} }, summary: {}, days }) || '';
  const at = Number(/class="mp-today" x1="([\d.]+)"/.exec(svg)?.[1]);
  const plan = (/class="mp-plan" points="([^"]+)"/.exec(svg)?.[1] || '').split(' ').map((p) => Number(p.split(',')[0]));
  check('the today line stands over today\u2019s own point', at > 0 && plan[3] === at, `${at} in ${plan.join(' ')}`);
}

/* #revenue: 4,746 eligible bookings with no fare were in the table and not in
   Act on. REVERSION: the `gaps` act taken out of answers.js -> fails. */
{
  const ctx = { href: (v) => `#${v}`, win: 'This month', fleet: '', platform: '' };
  const say = (platforms) => answerFor('revenue', { totals: { bookings: 20 }, sums: { net: 5 }, where: {}, platforms,
    income: { by_platform: [{ platform: 'uber', net_revenue: 5 }] } }, ctx);
  const p = (platform, basis, could, priced) => ({ platform, basis, bookings: could, fares: 1, chargeable_bookings: could, priced_bookings: priced });
  const acts = say([p('uber', 'partial_fares', 10, 4), p('bolt', 'partial_fares', 5, 3), p('yango', 'fares', 9, 2)]).acts;
  check('#revenue names the platforms whose money is not all collected, with the table\u2019s own count',
    acts.some((a) => a.to === 'rev-fares' && a.text === 'Uber and Bolt: 8 bookings that should carry a fare have none. See which'), JSON.stringify(acts));
}

await start();
const text = (page, sel) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);

/* A whole tracker feed was silent and the panel said every car had reported.
   REVERSION: the tracker_feed_dark branch taken out of insights.js -> fails. */
{
  const only = (code) => ({ '/api/insights': (_q, real) => ({ ...real, insights: real.insights.filter((r) => r.code !== 'stale_tracker') }),
    '/api/insights/summary': (_q, real) => ({ ...real, by_code: real.by_code.filter((r) => !['stale_tracker', 'tracker_feed_dark'].includes(r.code) || r.code === code) }) });
  for (const [code, want] of [['tracker_feed_dark', /^A whole tracker feed is silent, so its cars are not listed/], ['stale_tracker', /car.* silent tracker; the hours were not recorded/], ['none', /^Every tracked car has reported/]]) {
    const { ctx, page } = await open('arkiv', 'insights', { fixtures: { ...only(code), ...(code === 'stale_tracker' ? { '/api/insights/summary': (_q, real) => ({ ...real, by_code: [{ code, category: 'data', n: 2, priced: 0, impact: null, channels: [] }] }) } : {}) } });
    const t = await text(page, '[data-panel="ins-dark"] .pbody');
    check(`#insights, silent trackers with ${code} open: ${want.source.slice(0, 34)}`, want.test(t.replace(/^nothing to show\s*/i, '')), t);
    await ctx.close();
  }
}

/* The rows of "Bookings by platform" came to less than the total under them.
   REVERSION: rows from byPlat alone -> fails. */
{
  const { ctx, page } = await open('arkiv', 'overview', { fixtures: { '/api/mix': (q, real) => (q.by === 'platform' ? real.filter((r) => r.label !== 'bolt') : real) } });
  const r = await page.evaluate(() => { const n = (s) => Number(String(s).replace(/[^\d.-]/g, '')) || 0; const p = document.querySelector('[data-panel="ov-channel"]');
    const col = (tr) => n([...tr.children][3].textContent); return { rows: [...p.querySelectorAll('tbody tr')].map((x) => [x.children[0].textContent, x.children[1].textContent, col(x)]), all: col(p.querySelector('tfoot tr')) }; });
  check('#overview: a platform with money and no booking has a row, and the rows add up to the total',
    r.rows.some((x) => /Bolt/.test(x[0]) && x[1] === '0') && Math.abs(r.rows.reduce((a, x) => a + x[2], 0) - r.all) < 0.02, JSON.stringify(r));
  await ctx.close();
}

/* WITH BOTH TRACKERS SILENT the bar read "car positions and seat sensors and
   car positions and tracker trips"; and the two halves of Where the money is,
   read minutes apart, showed two Net Revenues and no word about it (production,
   2026-12-27). REVERSION: the feeds' lists joined as they stand -> the first
   fails; where.js without .where-apart -> the second. */
{
  const row = (provider) => ({ provider, fleet_id: '*', credential: 'SYNTHETIC', detail: 'a synthetic reason', surface: 'synthetic', last_ok_at: null, saved_at: null, superseded: false, still_collecting: true, checked_at: new Date().toISOString(), last_ok_age_h: 40, run_age_h: 0, state: 'expired', severity: 'stopped' });
  const { ctx, page } = await open('arkiv', 'where', { fixtures: { '/api/auth': { observed: true, stopped: 2, at_risk: 0, degraded: 0, pending: 0, rows: [row('cabman'), row('fms')] },
    '/api/finance/income-statement': (q, real) => ({ ...real, net_revenue: Math.round((real.net_revenue - 12.34) * 100) / 100 }) } });
  const t = await text(page, '#authBanner .ab-head'); const apart = await text(page, '.where-apart');
  check('the banner names each missing thing once', /Out of date: car positions, seat sensors and tracker trips\./.test(t), t);
  check('two parts of a page read at different minutes say so, with the difference', /Net Revenue is AED 12\.34 less here/.test(apart), apart);
  await ctx.close();
}

/* At 01:09 "no data since 05:39". REVERSION: the clock time alone -> fails. */
{
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  const { ctx, page } = await open('arkiv', 'drivers', { fixtures: { '/api/auth': { observed: true, stopped: 1, at_risk: 0, degraded: 0, pending: 0, rows: [{ provider: 'uber', fleet_id: 'egari', credential: 'SYNTH_COOKIE', state: 'expired', severity: 'stopped',
    detail: 'a synthetic reason', surface: 'synthetic', last_ok_at: null, saved_at: null, superseded: false, still_collecting: true, checked_at: new Date().toISOString(), last_ok_age_h: Math.min(h + 1, 24), run_age_h: 9, stall_limit_h: 6 }] } } });
  const t = await text(page, '#authBanner .ab-head');
  check('the banner says "yesterday" for a time of yesterday', h === 23 ? /no data since \d{1,2} [A-Z]/.test(t) : /no data since \d\d:\d\d yesterday\./.test(t), t);
  await ctx.close();
}

/* A table drawn as cards has nothing to scroll. REVERSION: the early return in
   scrollCue's name() taken out -> the hint is back and this fails. */
{
  const { ctx, page } = await open('arkiv', 'to-review', { width: 390 });
  /* Built through the real tableFrom, with a value too long for the card: the
     state the phone's list of fines was in. */
  const r = await page.evaluate(async () => {
    const ui = await import('/ui.js'); const host = document.createElement('div'); host.style.width = '320px'; document.querySelector('#view').append(host);
    host.append(ui.tableFrom([{ a: 'x', b: `<span style="white-space:nowrap">${'long '.repeat(60)}</span>`, c: 'y' }], ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => ({ label: `A longer heading ${k}`, key: k, render: (x) => x[k] })), { cards: true }));
    await new Promise((ok) => setTimeout(ok, 400));
    const w = host.querySelector('.tscroll');
    return { cards: document.querySelectorAll('.tcards thead').length, wide: w.scrollWidth - w.clientWidth, cues: [...document.querySelectorAll('.tcards .tcue')].map((x) => x.textContent) }; });
  check('at 390 px no table drawn as cards asks to be scrolled sideways', r.cards > 0 && r.wide > 2 && !r.cues.length, JSON.stringify(r));
  await ctx.close();
}

/* The pages of a line fit the window: Record's fifteen stood in one row and the
   last one was off the edge with no sign. The longest line is Month close's six.
   REVERSION: put the whole of Finance on one line in menu.js LINES -> fails. */
{
  const { ctx, page } = await open('arkiv', 'month-close', { width: 1024 });
  const r = await page.evaluate(() => { const l = [...document.querySelectorAll('.sectabs a')]; const b = l[l.length - 1]?.getBoundingClientRect(); return { last: l[l.length - 1]?.textContent, right: b?.right, w: innerWidth }; });
  check('Month close: Audit trail, the last of its line, is on the screen at 1024 px', r.last === 'Audit trail' && r.right <= r.w, JSON.stringify(r));
  /* The chat button stood over the right-hand figures. REVERSION: the gutter in
     agentchat.css taken out -> fails. */
  const g = await page.evaluate(() => { const f = document.querySelector('.asst-fab:not([hidden])')?.getBoundingClientRect(); const v = document.querySelector('#view'); const vb = v.getBoundingClientRect(); return { fab: f?.left, edge: vb.right - parseFloat(getComputedStyle(v).paddingRight) }; });
  check('the chat button stands beside the page, not over it', g.fab == null || g.edge <= g.fab, JSON.stringify(g));
  await ctx.close();
}

/* The two days in the product's own words. REVERSION: append the bare input. */
{
  const { ctx, page } = await open('arkiv', 'compare');
  const t = await page.evaluate(() => [...document.querySelectorAll('.pick .datefield-t')].map((x) => x.textContent));
  check('#compare: the two days read as days, over the browser\u2019s picker', t.length === 2 && t.every((x) => /^[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2} \d{4}$/.test(x)), JSON.stringify(t));
  await ctx.close();
}

/* Every form's date box says its day in words, and goes on saying the right
   one when the page writes it: "Counted on" fills every row, and a field that
   is set by the program fires no event. REVERSIONS: the bare input put back in
   record_parts.js field() -> the first fails; the watched value taken out of
   ui.js dayField() -> the second fails. */
{
  const { ctx, page } = await open('arkiv', 'opening');
  await page.locator('.opendate').first().waitFor({ state: 'attached' });
  const bare = await page.evaluate(() => [...document.querySelectorAll('#view input[type=date]')].filter((i) => !i.closest('.datefield')).length);
  check('Opening cash balances: no date box in the browser\u2019s own format', bare === 0 && (await page.locator('#view .datefield').count()) > 1, bare);
  await page.locator('#view .depform input[type=date]').first().fill('2026-12-03');
  const rows = await page.evaluate(() => [...document.querySelectorAll('.opendate')].filter((i) => i.tagName === 'INPUT').map((i) => `${i.value} ${i.closest('.datefield').querySelector('.datefield-t').textContent}`));
  check('\u2026and a row filled by the page names the day it will send', rows.length > 0 && rows.every((x) => x === '2026-12-03 Thu 3 Dec 2026'), JSON.stringify(rows.slice(0, 3)));
  await ctx.close();
}
await done();

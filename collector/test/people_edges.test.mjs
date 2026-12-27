/* The five side-stage people pages at the edges: nothing to count, one
   platform, one booking, one reader's bad address.
   ═══════════════════════════════════════════════════════════════════════════
   Found by the independent review of 2026-12-25, reading each page as somebody
   who had never seen it, over answers the practice data does not hold:

     #cancellations with Yango alone chosen said "Driver cancellation rate
       0.0%" and "Drivers cancelled 0" over six cancellations Yango names
       nobody for, and "every platform said who" over no cancellation at all;
     #roster with nobody listed said "0 of the 0 drivers on the books took a
       booking", and "no platform has sent its list yet" of a platform chosen
       in the bar that lists nobody;
     #retention said "The 152 drivers who left stayed 9 months", which is
       their median, and sent a platform left in the address to an answer it
       heads "on any platform";
     #hr-roster kept four headings over a failed read;
     #messages gave the SMS cost's reason as "the provider reports a charge for
       each text" over days in which no text was sent;
     and across the five, reasons of more than 15 words, which focus.js cuts to
       one line, so the half that said why was not on the screen.

   Proved by taking each change out (copies/sc, 2026-12-25): the page's own
   check below fails and only that one. Made-up people only. */
import { harness, shape } from './arkiv_pages.mjs';
import { answerFor } from '../api/public/answers.js';
import { CLASSES } from '../api/public/access_model.js';

const { check, start, open, done } = harness('People pages at the edges');
await start();
const text = (page, sel = '#view') => page.evaluate((s) => document.querySelector(s)?.innerText.replace(/\s+/g, ' ') || '', sel);

/* ── one definition of the all-unattributed page, in the route's own shape ── */
const G = (o) => ({ drivers: 0, bookings: 0, with_outcome: 0, completed: 0, accepted: 0, cancelled: 0, dropped: 0, rate_pct: null, cancel_pct: null, ...o });
const NONE = { drivers: 0, cancelled: 0, by_driver: 0, dropped: 0, declined: 0, by_rider: 0, unattributed: 0 };
const yangoOnly = (q, d) => {
  const r = { ...d.rows[0], driver_name: 'Test Driver One', platforms: ['yango'], unattributed_platforms: ['yango'], on_offer_channel: false, bookings: 40,
    with_outcome: 40, completed: 34, accepted: 40, cancelled: 6, by_driver: 0, dropped: 0, declined: 0, by_rider: 0, unattributed: 6, driver_after_accept: 0, driver_cancelled_uber: 0 };
  const g = G({ drivers: 3, bookings: 90, with_outcome: 90, completed: 84, accepted: 90, cancelled: 6, cancel_pct: 6.7 });
  return { ...d, platform: 'yango', rows: [r], all: g, off_offer_channel: g, on_offer_channel: G(), totals: { ...NONE, drivers: 1, cancelled: 6, unattributed: 6 } };
};
const nothingCancelled = (q, d) => {
  const g = G({ drivers: 9, bookings: 12, with_outcome: 12, completed: 12, accepted: 12, rate_pct: 0, cancel_pct: 0 });
  return { ...d, rows: [], all: g, off_offer_channel: g, on_offer_channel: G(), totals: NONE };
};
const noBooking = (q, d) => ({ ...d, rows: [], all: G(), off_offer_channel: G(), on_offer_channel: G(), totals: NONE });

console.log('\n#cancellations');
{
  const { ctx, page } = await open('arkiv', 'cancellations?platform=yango', { fixtures: { '/api/cancellations': yangoOnly } });
  const s = await shape(page), t = await text(page);
  check('Yango alone: the rate, the rider count and the driver count are absent, each because Yango does not say who',
    ['Driver cancellation rate', 'Rider cancelled', 'Driver cancelled after accepting'].every((k) => /Yango does not say who cancelled/.test(s.na[k] || '')), JSON.stringify(s.na));
  check('…and no 0% and no "cancelled none themselves" anywhere on the page', !/(?<![\d.])0(\.0)?%/.test(t) && !/none themselves/.test(t), (t.match(/.{40}(?<![\d.])0(\.0)?%.{20}/) || [''])[0]);
  check('…offers are absent too: no Bolt booking, so nothing was offered', /No Bolt booking/.test(s.na['Offers declined or missed (Bolt only)'] || ''), JSON.stringify(s.na));
  const cells = await page.evaluate(() => [...document.querySelectorAll('[data-panel="canc-drivers"] tbody tr')][0]?.innerText || '');
  check('…the driver\'s own row says not reported, not 0', (cells.match(/not reported/g) || []).length === 3, cells);
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'cancellations', { fixtures: { '/api/cancellations': nothingCancelled } });
  const t = await text(page);
  check('nothing cancelled: the page says so, and claims nothing about who says who', /No booking was cancelled in these dates/.test(t) && !/every platform/i.test(t), t.slice(0, 700));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'cancellations', { fixtures: { '/api/cancellations': noBooking } });
  const s = await shape(page), t = await text(page);
  check('no booking at all: one sentence, and no tile of 0', s.glance === 0 && /No booking is on record for these dates/.test(t), JSON.stringify(s.values));
  await ctx.close();
}
{
  const run = (d) => answerFor('cancellations', { d }, { win: 'This month', href: (...a) => `#${a.join('/')}`, now: new Date('2026-12-25T08:00:00Z') });
  const one = run({ totals: { ...NONE, cancelled: 1, by_rider: 1 }, all: G({ bookings: 3, with_outcome: 3, accepted: 3, cancelled: 1, cancel_pct: 33.3, rate_pct: 0 }), rows: [] });
  check('one cancellation reads as one', /^1 of 3 bookings \(33\.3%\) was cancelled/.test(one.text || '') && /The rider cancelled it\. No driver cancelled after accepting\.$/.test(one.text), JSON.stringify(one));
  const mixed = run({ totals: { ...NONE, cancelled: 5, by_rider: 3, unattributed: 2 }, all: G({ bookings: 90, with_outcome: 90, accepted: 90, cancelled: 5, cancel_pct: 5.6, rate_pct: 0 }), rows: [] });
  check('"no driver cancelled" is kept to the platforms that say who, when some do not', /No driver cancelled after accepting on the platforms that say who\.$/.test(mixed.text || ''), JSON.stringify(mixed));
}

console.log('\n#roster');
{
  const nobody = (q, d) => ({ ...d, people: [], totals: Object.fromEntries(Object.keys(d.totals).map((k) => [k, 0])) });
  const a = await open('arkiv', 'roster?platform=yango', { fixtures: { '/api/roster': nobody } });
  const t = await text(a.page), s = await shape(a.page);
  check('nobody listed on the platform chosen: that, and not that no platform has sent a list', /Nobody is on a platform’s list of drivers for the platform/.test(t) && !/No platform has sent/.test(t), t);
  check('…and no "0 of the 0", no tile of 0', !/0 of the 0/.test(t) && s.glance === 0, t);
  await a.ctx.close();
  const b = await open('arkiv', 'roster', { fixtures: { '/api/roster': nobody } });
  check('nobody listed anywhere: no list has come yet', /No platform has sent its list of drivers yet/.test(await text(b.page)), await text(b.page));
  await b.ctx.close();
}

console.log('\n#retention');
{
  const { ctx, page, answers } = await open('arkiv', 'retention?platform=bolt');
  const asked = answers.filter((a) => a.path === '/api/retention');
  check('the page has no platform control and says "on any platform", so it asks for every platform', asked.length > 0 && asked.every((a) => !a.query.platform && !a.query.fleet), JSON.stringify(asked.map((a) => a.query)));
  const s = await shape(page), t = await text(page), d = asked[0].body.tenure || {};
  check('the median is never said as what every leaver did', !/who left stayed/.test(t)
    && (d.leavers == null || (s.subs['Median tenure of leavers'] || '').startsWith(`${d.leavers} who left`)), JSON.stringify(s.subs));
  await ctx.close();
}

console.log('\n#hr-roster');
{
  const c2 = await open('arkiv', 'cancellations'); // a warm page, so the failing route is the only thing new
  await c2.page.route((u) => new URL(u).pathname === '/api/hr-roster', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"made-up failure"}' }));
  await c2.page.evaluate(() => { location.hash = '#hr-roster'; });
  await c2.page.waitForFunction(() => /could not be read/.test(document.querySelector('#view')?.innerText || ''), null, { timeout: 15000 }).catch(() => {});
  const heads = (await shape(c2.page)).heads, t = await text(c2.page);
  check('a failed read says so and leaves no heading over nothing', /could not be read/.test(t) && !heads.some((h) => /At a glance|soonest expiry|Upload history|expiry status/.test(h)), JSON.stringify(heads));
  check('…while the upload form stays: a new export can still be filed', heads.some((h) => /Upload a new HR export/.test(h)), JSON.stringify(heads));
  await c2.ctx.close();
}

console.log('\n#messages, read by a made-up signed-in owner');
const ALL = Object.fromEntries(CLASSES.map((c) => [c.code, 'F']));
const ME = { signedIn: true, kind: 'user', mode: 'open', loaded: true, user: { id: 1, email: 'owner@example.test', name: 'Test Owner' }, owner: true, preview: null, restricted: null,
  roles: ['OWN'], fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }],
  access: { levels: ALL, levelsAny: ALL, caps: [], capsAny: [], byFleet: {}, scope: ['ecosine', 'egari'], allFleets: ['ecosine', 'egari'] } };
{
  const Z = { sent: 0, delivered: 0, no_report: 0, held: 0, queued: 0, failed: 0, interrupted: 0, cost: 0 };
  const { ctx, page } = await open('arkiv', 'messages', { fixtures: { '/api/auth/me': ME,
    '/api/sms/log': (q, d) => ({ ...d, rows: [], total: 0, counts: Z, by_kind: [], held_by: [], runs: [] }) } });
  const s = await shape(page), cost = s.abs.find((a) => /SMS cost/.test(a.label)) || {};
  check('no text sent: the cost is absent because nothing was sent, not because of a missing currency', /Nothing sent/.test(await text(page, '#view .absband')) && !/currency|charge/.test(cost.why || 'charge'), JSON.stringify(cost));
  await ctx.close();
}

{
  const { ctx, page } = await open('arkiv', 'messages', { fixtures: { '/api/auth/me': ME } });
  const gaps = await page.evaluate(() => { const b = [...document.querySelectorAll('#view .panel, #view .cband')].filter((x) => x.offsetParent).map((x) => x.getBoundingClientRect()).sort((a, c) => a.top - c.top);
    return b.slice(1).map((x, i) => Math.round(x.top - b[i].bottom)); });
  check('the panels of the SMS log stand apart: no heading on the line above it', gaps.length > 2 && gaps.every((g) => g >= 8), JSON.stringify(gaps));
  await ctx.close();
}

/* THE HALF OF A SENTENCE NOBODY SEES. focus.js cuts a reason over 15 words to
   one line behind "more". A reason that is cut is a reason not given, so on
   these five pages they fit. Lists built from the data (which cars, which HR
   ids) may run longer: the first words of those are the fact itself. */
console.log('\nreasons a reader sees whole');
for (const r of ['cancellations', 'roster', 'roster/idle', 'retention', 'hr-roster', 'messages']) {
  const { ctx, page } = await open('arkiv', r, { width: 1440, fixtures: { '/api/auth/me': ME } });
  const long = await page.evaluate(() => {
    const words = (x) => x.trim().split(/\s+/).length;
    const why = [...document.querySelectorAll('#view .absband .absb-cell')].filter((c) => c.querySelectorAll('.absb-why').length === 1)
      .map((c) => ({ l: c.querySelector('.absb-lab')?.textContent || '', w: c.querySelector('.absb-why').textContent }))
      .filter((x) => !/not matched|still has a car|HR filed/.test(x.w)).map((x) => `${x.l}: ${x.w}`).filter((x) => words(x.slice(x.indexOf(':') + 1)) > 15);
    const subs = [...document.querySelectorAll('#view .panel > .sub, #view .panel > p.psub, #view .panel > h3 + p')].map((x) => x.textContent).filter((x) => words(x) > 15);
    return [...why, ...subs];
  });
  check(`#${r}: every reason and every line under a heading fits in 15 words`, long.length === 0, long.join(' || '));
  await ctx.close();
}
await done();

/* The page phase, section "Work" — each page under the contract.
   ═══════════════════════════════════════════════════════════════════════════
   docs/UI-REDESIGN-PLAN.md §4 (Work), the operator's rulings (§1) and the
   house principle. For every converted page: the contract's shape under the
   skin, its figures against the answers the page itself received, its
   absences with their true reasons.
   It also held the old skin still building the old page (byte for byte was
   test/arkiv_classic_frozen.test.mjs's job). The Classic screen was removed
   on 2026-12-25 (the operator: "Remove classic screen"): index.html stamps
   Arkiv for everyone and no longer reads ?skin, so each page's "old skin:"
   block asserted a page no reader can reach. They are deleted where they
   stood; the one that was about the words rather than the skin (#optimise's
   upside, CAL-T3) now reads the Arkiv page.
   ONLY=<page> narrows a run.

   Synthetic data only: the mock, and fixtures built here. */
import { harness, shape } from './arkiv_pages.mjs';
import { monthYear as monthName } from '../api/public/tz.js';

const { check, start, open, done } = harness('Arkiv page phase — Work');
await start();
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !ONLY || ONLY.includes(k);

const aed = (n) => `${Number(n) < 0 ? '−' : ''}AED ${Math.abs(Number(n)).toLocaleString('en-US',
  { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const txtOf = (page, sel) => page.evaluate((s) => {
  const n = document.querySelector(s);
  return n ? n.textContent.replace(/\s+/g, ' ').trim() : '';
}, sel);
const toned = (page) => page.evaluate(() => [...document.querySelectorAll('#view .kpis.glance > .kpi')]
  .filter((t) => /\bt-(good|warn|critical|serious|bad)\b/.test(t.className)).map((t) => t.className));
const fills = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(`${s} svg [data-rise]`)]
  .map((m) => ({ f: m.getAttribute('fill') || '', h: m.getBBox().height })), sel);
const hatched = (f) => /^url\(/.test(f);
const bars = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(`${s} .hb`)]
  .map((h) => [h.querySelector('.k')?.textContent.trim(), h.querySelector('.v')?.textContent.trim()]), sel);
const dubai = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: +p.hour % 24 };
};

/* ══ #demand ══════════════════════════════════════════════════════════════ */
if (want('demand')) {
  console.log('\n#demand');
  /* The approved mockup's order (2026-12-25): the answer, when, then the days. */
  const HEADS = ['At a glance', 'Bookings by weekday and hour', 'Bookings by hour, on an average day', 'Bookings by day', 'Day by day',
    'Bookings by weekday, on an average day', 'A weekday against a weekend day', 'Weather and calendar', '† What this page does not know'];
  /* "old skin: the old page — no 00 band, the hourly curve…"
     — deleted: the Classic screen was removed (2026-12-25), and
     ?skin=classic draws the Arkiv page checked below. */
  {
    const { ctx, page, answer } = await open('arkiv', 'demand');
    const s = await shape(page);
    const D = answer('/api/trips/daily'), G = answer('/api/trips/heatmap');
    check('the section order is the plan\'s', JSON.stringify(s.heads) === JSON.stringify(HEADS), JSON.stringify(s.heads));
    const claim = await txtOf(page, '#view .cband .vdct-claim');
    check('the first line answers the page, and no second figure stands beside it', s.vdctIn00 && /^Bookings peak at \d\d:00( and on \w+days)?\.$/.test(claim)
      && await page.evaluate(() => !document.querySelector('#view .cband .vdct-fig')), claim);
    /* 02 and the hero agree: the hero is the tallest SOLID column. */
    const day = await fills(page, '[data-panel="demand-day"]');
    const hrs = await page.evaluate(() => [...document.querySelectorAll('[data-panel="demand-day"] svg text.axis')].length);
    const solid = day.map((b, i) => ({ ...b, i })).filter((b) => !hatched(b.f));
    const top = solid.reduce((a, b) => (b.h > a.h ? b : a), solid[0]);
    check('02 draws the day as 24 columns and hatches at most the hour in progress',
      day.length === 24 && day.filter((b) => hatched(b.f)).length <= 1 && hrs > 0, JSON.stringify(day.map((b) => b.f.slice(0, 6))));
    check('…and the hero, the busiest hour, is its tallest solid column', s.hero === 'Busiest hour'
      && s.values['Busiest hour'] === `${String(top.i).padStart(2, '0')}:00`, `${s.values['Busiest hour']} vs ${top.i}`);
    /* 03 per occurrence, recomputed from the two answers the page read. */
    const now = dubai();
    const dow = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).getUTCDay();
    const occ = Array(7).fill(0);
    D.filter((r) => String(r.d).slice(0, 10) !== now.day && !r.uncollected && !(+r.of_days > 1)).forEach((r) => { occ[dow(r.d)] += 1; });
    const runsInto = D.some((r) => String(r.d).slice(0, 10) === now.day);
    const tDow = runsInto ? dow(now.day) : null;
    const rate = (w) => (occ[w] ? G.filter((c) => +c.dow === w).reduce((a, c) => {
      const days = occ[w] + (tDow === w && +c.h < now.hour ? 1 : 0);
      return a + (days ? (+c.trips || 0) / days : 0);
    }, 0) : null);
    const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const want3 = NAMES.map((n, w) => [n, rate(w), occ[w]]).filter((x) => x[1] != null).sort((a, b) => b[1] - a[1]);
    const got3 = await bars(page, '[data-panel="demand-week"]');
    check('03: every weekday per occurrence — its heatmap row over its own count of collected whole days',
      got3.length === want3.length && got3.every(([k, v], i) => k === `${want3[i][0]} · ${want3[i][2]} ${want3[i][2] === 1 ? 'day' : 'days'}`
        && v === Math.round(want3[i][1]).toLocaleString('en-US')), JSON.stringify([got3, want3.map((x) => [x[0], Math.round(x[1]), x[2]])]));
    check('…and the busiest weekday tile is the top of it', s.values['Busiest weekday'] === want3[0][0], s.values['Busiest weekday']);
    const two = await page.evaluate(() => [...document.querySelectorAll('[data-panel="demand-weekend"] svg')].length);
    check('04: a weekday and a weekend day, side by side', two === 2 && /Monday to Friday/.test(await txtOf(page, '[data-panel="demand-weekend"]')), String(two));
    check('unserved requests are ABSENT with the reason', /no feed reports a request that no car took/.test(s.na['Unserved requests'] || ''), JSON.stringify(s.na));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const temp = await page.evaluate(() => {
      const t = document.querySelector('[data-panel="demand-days"] table');
      if (!t) return null;
      const i = [...t.querySelectorAll('thead th')].findIndex((th) => /Max temp/.test(th.textContent));
      return i < 0 ? null : [...t.querySelectorAll('tbody tr')].filter((tr) => tr.children[i]?.querySelector('.pill')).length;
    });
    check('the weather table\'s Max temp is a plain figure, not a toned pill (a hot day is not worse)', temp === 0, String(temp));
    const cells = new Set(G.filter((c) => +c.trips > 0).map((c) => `${c.dow}:${c.h}`)).size;
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† hours with no booking are counted from the heatmap answer', ab['Hours of the week with no booking']?.fig === `${168 - cells} of 168`, JSON.stringify(ab['Hours of the week with no booking']));
    const slots = await page.evaluate(() => [...document.querySelectorAll('[data-panel="demand-heat"] details a')].map((a) => a.getAttribute('href')));
    check('the busiest hours are links a keyboard can reach', slots.length === 10 && slots.every((x) => /^#slot\/\d\/\d+/.test(x)), JSON.stringify(slots.slice(0, 2)));
    /* The table's two foot rows, recomputed from the answer. */
    const foot = await page.evaluate(() => [...document.querySelectorAll('[data-panel="demand-days"] tfoot tr')].map((r) => [...r.children].map((c) => c.textContent.trim())));
    const whole = D.filter((r) => String(r.d).slice(0, 10) !== now.day && !r.uncollected), all = (k, l = D) => l.reduce((a, r) => a + (+r[k] || 0), 0);
    check('the day table ends with an average day (today and uncollected days out) and a total of every day',
      foot.length === 2 && foot[0][0] === `Average of ${whole.length} whole days` && foot[0][1] === Math.round(all('trips', whole) / whole.length).toLocaleString('en-US')
        && foot[1][0] === `All ${D.length} days` && foot[1][1] === all('trips').toLocaleString('en-US') && foot[1].includes(aed(all('revenue')))
        && foot[1].includes(aed(all('revenue') / all('priced_trips'))), JSON.stringify(foot));
    const gone = await page.evaluate(() => [...document.querySelectorAll('[data-panel="demand-days"] tbody tr')].filter((r) => /not collected/.test(r.textContent))
      .map((r) => [...r.children].slice(1, 8).map((c) => c.textContent.trim())));
    check('a day nobody collected prints dashes, never noughts', gone.length === D.filter((r) => r.uncollected).length && gone.length > 0 && gone.every((r) => r.every((x) => x === '—')), JSON.stringify(gone[0]));
    await ctx.close();
  }
  {
    /* A day one source was silent on still put the others' bookings in the
       heatmap row, so it stays in that weekday's count of days. */
    let marked = null;
    const silent = (_q, real) => real.map((r, i) => {
      if (marked == null && i > 0 && !r.uncollected && String(r.d).slice(0, 10) !== dubai().day) { marked = r.d; return { ...r, sources_silent: 1 }; }
      return r;
    });
    const { ctx, page, answer } = await open('arkiv', 'demand', { fixtures: { '/api/trips/daily': silent } });
    const D = answer('/api/trips/daily');
    const w = new Date(`${String(marked).slice(0, 10)}T12:00:00Z`).getUTCDay();
    const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const n = D.filter((r) => new Date(`${String(r.d).slice(0, 10)}T12:00:00Z`).getUTCDay() === w && !r.uncollected
      && String(r.d).slice(0, 10) !== dubai().day).length;
    const got = (await bars(page, '[data-panel="demand-week"]')).find(([k]) => k.startsWith(`${NAMES[w]} ·`));
    check('a day one source was silent on stays in its weekday\'s count of days (its other bookings are in the row)',
      got && got[0] === `${NAMES[w]} · ${n} ${n === 1 ? 'day' : 'days'}`, JSON.stringify([got, n, marked]));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'demand', { width: 390 });
    check('at 390 nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #trips ═══════════════════════════════════════════════════════════════ */
if (want('trips')) {
  console.log('\n#trips');
  /* "old skin: the old page — its three tiles, its nine columns…"
     — deleted: the Classic screen was removed (2026-12-25), and
     ?skin=classic draws the Arkiv page checked below. */
  {
    const { ctx, page, answer } = await open('arkiv', 'trips');
    const s = await shape(page);
    const L = answer('/api/trips/list'), K = answer('/api/kpis');
    const f0 = (v) => (+v).toLocaleString('en-US');
    /* Rewritten 2026-12-25 with the page (the audit, trips 0 to 11): it leads
       with the bookings and the money, not with a count of fares. Proved by
       taking the Bolt offers out of trips.js cancelledBy: the parts fail. */
    check('00 leads, the table directly under it (the plan\'s departure: operators come to find a job), then who ended them, the fares, the money, the days and †',
      JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Bookings, newest first', 'Cancellations, by who ended the booking', 'Fare status',
        'Gross Revenue by payment method, and where that money sits', 'Bookings by day', 'Cancellation Rate % by day', '† What this page does not know']), JSON.stringify(s.heads));
    check('Bookings is the hero, and it, Trips Completed, the rate and the money are /api/kpis\'s', s.hero === 'Bookings' && s.values.Bookings === f0(K.trips)
      && s.values['Trips Completed'] === f0(K.completed_trips) && s.values['Cancellation Rate'] === `${(+K.cancel_pct).toFixed(1)}%`
      && s.values['Gross Revenue'] === aed(K.revenue) && s.values['Revenue per Trip'] === aed(K.avg_fare), JSON.stringify(s.values));
    check('drivers and cars are two figures, each with what "active" means', s.values['Active Drivers'] === f0(K.drivers) && s.values['Active Cars'] === f0(K.vehicles)
      && /in these dates/.test(s.subs['Active Drivers']), JSON.stringify(s.subs));
    check('the count of fares is still here, from the list\'s own answer', s.values['Bookings with a fare'] === f0(L.priced), s.values['Bookings with a fare']);
    /* "no channel sends it" was not so: Bolt's order feed files it (review, 2026-12-25). */
    check('how long a ride took is ABSENT with the true reason', /only Bolt files it/.test(s.na['Ride duration'] || ''), JSON.stringify(s.na));
    const t = await page.evaluate(() => { const rows = (k) => [...document.querySelectorAll(`[data-panel="${k}"] tbody tr`)].map((r) => [...r.cells].map((c) => c.innerText.trim()));
      return { th: [...document.querySelectorAll('[data-panel="trips-list"] thead th')].map((x) => x.textContent.trim()),
        links: [...document.querySelectorAll('[data-panel="trips-list"] tbody a[href^="#trip/"]')].length,
        toned: document.querySelectorAll('[data-panel="trips-list"] .tag.ok, [data-panel="trips-list"] .tag.bad').length,
        ended: rows('trips-ended'), endedTotal: document.querySelector('[data-panel="trips-ended"] tfoot')?.innerText.replace(/\s+/g, ' ') || '',
        fare: rows('trips-price') }; });
    const bookable = L.rows.filter((r) => r.external_id && r.is_booking !== false).length;
    check('every column kept, the fleet in its own, and the booking page behind every booking row',
      ['When', 'Channel', 'Fleet', 'Driver', 'Car', 'From', 'To', 'Distance (km)', 'Outcome', 'Fare', 'Car type', 'Paid by'].every((h) => t.th.includes(h))
      && t.links === bookable, JSON.stringify(t.th));
    check('outcome tags lose their green/red fills', t.toned === 0, String(t.toned));
    const n = (x) => Number(String(x).replace(/,/g, ''));
    check('the ways a booking was cancelled add up to the total beside them, Bolt\'s untaken offers included',
      t.ended.reduce((a, r) => a + n(r[1]), 0) === +K.cancelled_trips && t.ended.some((r) => /Offer not taken/.test(r[0]) && n(r[1]) === +K.declined_offers)
      && t.endedTotal.includes(f0(K.cancelled_trips)), JSON.stringify([t.ended, t.endedTotal]));
    check('the fare status adds up to the bookings, and a part of a part is indented and left out of the sum',
      t.fare.filter((r) => !/^of which/.test(r[0])).reduce((a, r) => a + n(r[1]), 0) === +L.total && t.fare.some((r) => /^of which taken from the driver statement/.test(r[0]) && r[2] === ''), JSON.stringify(t.fare));
    const ab = s.abs.find((a) => a.label === 'Ride duration');
    check('† ride time says why it is missing, with no database word in it', ab?.none && /^Only Bolt files it/.test(ab.why) && !/duration_s/.test(ab.why), JSON.stringify(ab));
    /* The search still narrows the table and says so beside it. */
    await page.fill('[data-panel="trips-list"] input[type=search]', 'zzzz-no-such-thing');
    await page.waitForTimeout(1500);
    const after = await txtOf(page, '[data-panel="trips-list"] .trips-count');
    check('the search still narrows the list, and the count beside the table says "matching this search"', /^Matching this search: 0/.test(after), after);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'trips', { width: 390 });
    check('at 390 nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #supply ══════════════════════════════════════════════════════════════ */
if (want('supply')) {
  console.log('\n#supply');
  /* One cell sold nothing with real supply behind it; others are missing. */
  const zero = (_q, real) => ({ ...real, cells: real.cells.map((c, i) => (i === 0 ? { ...c, jobs: 0, on_job_h: 0, jobs_per_online_h: 0, online_h: Math.max(2, +c.online_h || 0) } : c)) });
  const gridStyle = (page) => page.evaluate(() => {
    const cs = (sel, pseudo) => { const n = document.querySelector(sel); return n ? getComputedStyle(n, pseudo || null) : null; };
    const b0 = cs('.sup-c.b0'), after = cs('.sup-c.b0', '::after'), none = cs('.sup-c.none');
    return { b0: b0 ? [b0.backgroundColor, b0.opacity] : null, glyph: after ? after.content : null,
      none: none ? [none.backgroundImage, none.boxShadow] : null };
  });
  /* "old skin: sold nothing is still the critical fill…" — deleted: the
     Classic screen was removed (2026-12-25), and ?skin=classic draws the
     Arkiv page checked below. */
  {
    const { ctx, page } = await open('arkiv', 'supply', { fixtures: { '/api/supply/balance': zero } });
    const g = await gridStyle(page);
    check('S8: under the skin "sold nothing" is the lowest step at full opacity with a ▾ glyph (a measured nought)',
      g.b0 && g.b0[1] === '1' && /▾/.test(g.glyph || ''), JSON.stringify(g));
    check('S8: …and "no availability collected" is an outline, not a hatch (an absence, not a projection)',
      g.none && g.none[0] === 'none' && /inset/.test(g.none[1] || ''), JSON.stringify(g));
    await ctx.close();
  }
}

if (want('supply')) {
  {
    const { ctx, page, answer } = await open('arkiv', 'supply');
    const s = await shape(page);
    const B = answer('/api/supply/balance'), A = answer('/api/supply/areas');
    const t = B.totals;
    /* The side stage's page (2026-12-25), from the audit's mockup. REVERSION
       (run that day, with supply.js of baff321 back): seven of these fail and
       the run stops at the areas table, which that page does not name; the two
       hour-of-day charts hold on both pages. */
    check('#supply: 00, bookings per online hour, the two hour-of-day charts, the areas, how it is measured, †',
      JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Bookings per Online Hour, by weekday and hour',
        'Online Hours and Hours on a trip, by hour of day', 'Bookings per 100 online hours, by hour of day', 'Where drivers wait after a drop-off',
        'How this is measured', '† What this page does not know']), JSON.stringify(s.heads));
    const line = await page.evaluate(() => document.querySelector('#pageAnswer .ans-line')?.textContent || '');
    const util = (100 * t.on_job_h) / t.online_h;
    check('the answer line is the one headline: it names Uber and leads on the share of online time on a trip, and no statement repeats it under 00',
      /drivers online on Uber were on a trip for/.test(line) && line.includes(`${util.toFixed(1)}%`) && !s.vdctIn00, line);
    check('Utilization leads, then Idle Time and Bookings per Online Hour — the balance answer\'s totals',
      s.hero === 'Utilization' && s.values.Utilization === `${util.toFixed(1)}%` && s.values['Idle Time'] === `${(+t.idle_h).toLocaleString('en-US')} h`
      && s.values['Bookings per Online Hour'] === (+t.jobs_per_online_h).toFixed(2) && s.subs.Utilization.includes(`${(+t.online_h).toLocaleString('en-US')} h online`), JSON.stringify([s.values, s.subs]));
    check('the cost of idle time is ABSENT with the true reason', /no wage, fuel or charging cost/.test(s.na['Cost of idle time'] || ''), JSON.stringify(s.na));
    const h1 = (v) => `${(+v).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`;
    const waited = A.areas.reduce((a, r) => a + (+r.waiting_h || 0), 0);
    check('the driver wait has its own name (the car\'s wait is another figure) and sums the area answer', s.values['Driver wait between trips'] === h1(waited)
      && /Where cars wait/.test(await page.evaluate(() => [...document.querySelectorAll('#view a')].map((a) => a.textContent).join('|'))), s.values['Driver wait between trips']);
    const wk = await fills(page, '[data-panel="supply-week"]'), buy = await fills(page, '[data-panel="supply-buys"]');
    check('02 and 03 are drawn hour by hour from the same per-occurrence cells', wk.length > 0 && wk.length <= 24 && buy.length > 0 && buy.length <= 24, `${wk.length} ${buy.length}`);
    const lg = await txtOf(page, '.sup-lgnd');
    check('the grid\'s bands are round figures, the same in every window', /under 0\.5.*0\.5 to 0\.75.*0\.75 to 1.*1 or more/.test(lg), lg);
    const wrong = await page.evaluate((cells) => {
      const want = (r) => (r === 0 ? 'b0' : r < 0.5 ? 'b1' : r < 0.75 ? 'b2' : r < 1 ? 'b3' : 'b5');
      return cells.filter((c) => c.online_h >= 1 && !document.querySelector(`.sup-c[data-slot="${c.dow}/${c.h}"]`)?.classList.contains(want(c.jobs_per_online_h || 0))).length;
    }, B.cells);
    check('…and every cell wears the band its rate falls in', wrong === 0, String(wrong));
    const un = A.areas.find((r) => /unrecorded/i.test(r.area));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const tab = await page.evaluate(() => { const t0 = document.querySelector('[data-panel="supply-areas"] table');
      return { body: [...t0.tBodies[0].rows].map((r) => r.cells[0].textContent.trim()), foot: [...t0.tFoot.rows].map((r) => [...r.cells].map((c) => c.textContent.trim())) }; });
    check('the unnamed area is not a place: it stands under the named ones, above the total, which counts it', un
      ? !tab.body.some((x) => /unrecorded|not recorded/i.test(x)) && tab.foot[0][0] === 'Area not recorded' && tab.foot[0][4] === h1(un.waiting_h)
        && /^All \d+ areas? and the unnamed$/.test(tab.foot[1][0]) && tab.foot[1][4] === h1(waited) : tab.foot.length === 1, JSON.stringify(tab));
    check('† …and is named in the band', un ? ab['Waits with no area']?.fig === h1(un.waiting_h) : true, JSON.stringify(ab['Waits with no area']));
    const txt = await txtOf(page, '#view');
    check('none of the retired words is on the page', !/sell the drivers|you are paying for|per occurrence|\(unrecorded\)|dispatched|jobs? per online hour|Optimise/i.test(txt),
      (txt.match(/.{20}(sell the drivers|you are paying for|per occurrence|\(unrecorded\)|dispatched|jobs? per online hour|Optimise).{20}/i) || [])[0]);
    await page.evaluate(() => document.querySelector('.sup-c[data-slot="2/19"]').click());
    await page.waitForTimeout(300);
    check('a cell opens its hour', /^#slot\/2\/19/.test(await page.evaluate(() => location.hash)));
    await ctx.close();
  }
  {
    /* No availability for this selection (a Bolt chip): every tile built on
       online hours is ABSENT, with the reason the page already gives. */
    const off = (_q, real) => ({ ...real, covered: false, uncovered: { reason: 'no-feed', platforms: ['uber'] },
      totals: { online_h: null, on_job_h: null, idle_h: null, jobs: null, idle_pct: null, jobs_per_online_h: null }, cells: [] });
    const { ctx, page } = await open('arkiv', 'supply', { fixtures: { '/api/supply/balance': off } });
    const s = await shape(page);
    check('no online time collected: Utilization, Idle Time and the rate are ABSENT, never nought, and the reason stands above them',
      ['Utilization', 'Idle Time', 'Bookings per Online Hour'].every((k) => /no online time was collected/.test(s.na[k] || '')) && !s.bare.length
      && /The availability feed carries Uber and nothing else/.test(await txtOf(page, '#view .cband .note')), JSON.stringify(s.na));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'supply', { width: 390 });
    check('#supply at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #platforms (share, tiers, funnel) ════════════════════════════════════ */
if (want('platforms')) {
  console.log('\n#platforms');
  /* "old skin: <tab> has no 00 band", for the three tabs — deleted: the Classic screen was removed (2026-12-25), and
     ?skin=classic draws the Arkiv page checked below. */
  /* The page was rebuilt on 2026-12-25 (api/public/platforms.js, the audit's
     13 issues); its own suite is test/platforms_page.test.mjs, with every
     figure. What stays here is the contract every page of this file is held
     to: the heads in order, the first line inside 00, no tone on a tile, no
     bare dash, each figure against the answer the page itself received. */
  {
    const { ctx, page, answer } = await open('arkiv', 'platforms');
    const s = await shape(page);
    const M = answer('/api/mix', (q) => q.by === 'platform');
    const total = M.reduce((a, r) => a + (+r.n || 0), 0), lead = [...M].sort((a, b) => b.n - a.n)[0];
    check('share: 00, the channels in one table, the bar, completion and outcomes, km and fleets, what is held, †',
      JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Channels side by side', 'Share of bookings', 'Completion Rate by channel',
        'How each channel’s bookings ended', 'Average trip distance by channel', 'Bookings by fleet', 'Data held per channel', '† What this page does not know']), JSON.stringify(s.heads));
    const hero = `${((lead.n / total) * 100).toFixed(1)}%`;
    check('…the leading channel\'s share leads, from the mix answer', s.values[s.hero] === hero && s.subs[s.hero].includes(total.toLocaleString('en-US')), JSON.stringify([s.hero, s.values, s.subs]));
    const ctl = await page.evaluate(() => [...document.querySelectorAll('[data-panel="plat-share"] button, [data-panel="plat-share"] [role="button"]')].length);
    check('the dominance bar is still the channel filter — its segments are buttons', ctl > 0, String(ctl));
    const fleet = await page.evaluate(() => !!document.querySelector('[data-panel="plat-fleet"] svg.donut'));
    check('the fleets are a two-part bar, not a ring', !fleet);
    check('† three cells, the tracker among them, as journeys and not as a channel', s.abs.length === 3 && s.abs.some((a) => a.label === 'Tracker journeys (not bookings)'), JSON.stringify(s.abs.map((a) => a.label)));
    check('no tile wears a tone', (await toned(page)).length === 0);
    await ctx.close();
  }
  {
    const { ctx, page, answer } = await open('arkiv', 'platforms/tiers');
    const s = await shape(page);
    const P = answer('/api/mix', (q) => q.by === 'product');
    check('car types: five tiles as a band, premium trips the hero', s.hero === 'Premium trips' && s.glance === 5, JSON.stringify(s.labels));
    const asked = await page.evaluate(() => document.querySelectorAll('[data-panel="tiers-asked"] tbody tr').length);
    check('01: one row per car type the riders asked for, from the product mix', asked === P.filter((r) => +r.n > 0).length, `${asked}`);
    /* The bars name the job token --mk-fill (the lead's ruling, main 9a96fe8:
       default bars are asked for by job); under Arkiv it resolves to ink. So
       compare the PAINTED colour to ink's, not the token's spelling. */
    const ink = await page.evaluate(() => { const p = document.querySelector('[data-panel="tiers-spread"]');
      const probe = document.createElement('i'); probe.style.color = 'var(--ink)'; document.body.append(probe);
      const want = getComputedStyle(probe).color; probe.remove();
      return { want, got: p ? [...p.querySelectorAll('.hb .fill')].map((f) => getComputedStyle(f).backgroundColor) : null }; });
    check('the spread bars are ink — a spread within a model is not a channel colour', ink.got && ink.got.every((b) => b === ink.want), JSON.stringify(ink));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'platforms/funnel');
    const s = await shape(page);
    check('offers: the five tiles as a band, untoned, none a bare dash', s.glance === 5 && (await toned(page)).length === 0 && !s.bare.length, JSON.stringify(s.labels));
    const rows = await page.evaluate(() => [...document.querySelectorAll('[data-panel="funnel-channels"] tbody tr')].map((r) => r.cells[0].textContent.trim()));
    check('01: a row per channel of the fleet, whether or not it files an offer', JSON.stringify(rows) === JSON.stringify(['Uber', 'Bolt', 'Hotel', 'Yango']), JSON.stringify(rows));
    await ctx.close();
  }
  for (const tab of ['platforms', 'platforms/tiers', 'platforms/funnel']) {
    const { ctx, page } = await open('arkiv', tab, { width: 390 });
    check(`${tab} at 390: nothing scrolls sideways`, (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #corridors ═══════════════════════════════════════════════════════════ */
if (want('corridors')) {
  console.log('\n#corridors');
  /* "old skin: no 00 band"
     — deleted: the Classic screen was removed (2026-12-25), and
     ?skin=classic draws the Arkiv page checked below. */
  {
    const { ctx, page, answer } = await open('arkiv', 'corridors');
    const s = await shape(page);
    const C = answer('/api/geo/corridors'), t = C.totals;
    /* The side stage's page (2026-12-25). REVERSION (run that day, with
       corridors.js of baff321 back): the first four fail and the run stops at
       the table, which that page keeps in a panel with no name. */
    check('the page\'s order: 00, the routes, where bookings start, morning/evening, length against fare, same area, †',
      JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Top routes', 'Where bookings start', 'Morning and evening pickups, by area',
        'Route length against Revenue per Trip', 'Starts and ends in the same area', '† What this page does not know']), JSON.stringify(s.heads));
    const N = (v) => (+v).toLocaleString('en-US');
    const named = C.corridors.filter((r) => r.from_area !== '(unrecorded)' && r.to_area !== '(unrecorded)');
    const areas = C.origins.filter((o) => o.area !== '(unrecorded)');
    const between = named.filter((r) => r.from_area !== r.to_area).sort((a, b) => b.trips - a.trips)[0];
    const P = (n) => `${((n / t.pickups_named) * 100).toFixed(1)}%`;
    const claim = await txtOf(page, '#view .cband .vdct-claim');
    check('the first line names the busiest pickup area and the busiest route between two', s.vdctIn00
      && claim.startsWith(`${areas[0].area} is the busiest pickup area, with ${N(areas[0].trips)} pickups (${P(areas[0].trips)})`)
      && claim.includes(`${between.from_area} → ${between.to_area} is the busiest route between two areas, with ${N(between.trips)} bookings`), claim);
    check('one base: the hero is the pickups with a known area, and every share is of it', s.hero === 'Pickups with a known area' && s.values[s.hero] === N(t.pickups_named)
      && s.values['Top 5 pickup areas'] === P(areas.slice(0, 5).reduce((a, o) => a + o.trips, 0)), JSON.stringify(s.values));
    check('Start and end in one area is the server\'s count over the window, with its share and its distance', s.values['Start and end in one area'] === N(t.same_area)
      && s.subs['Start and end in one area'].startsWith(P(t.same_area)) && /km on average/.test(s.subs['Start and end in one area']), JSON.stringify(s.subs));
    const table = () => page.evaluate(() => { const T = document.querySelector('[data-panel="corr-table"] table'); const x = (n) => (n.innerText || '').replace(/\s+/g, ' ').trim();
      return { heads: [...T.querySelectorAll('thead th')].map((h) => x(h).replace(/ ?[↑↓]$/, '')), rows: [...T.querySelectorAll('tbody tr')].map((r) => [...r.cells].map(x)) }; });
    let T0 = await table();
    check('the routes carry their Gross Revenue, Revenue per Trip and Revenue per km', JSON.stringify(T0.heads) === JSON.stringify(['From', 'To', 'Bookings', 'Average trip distance (km)',
      'Gross Revenue', 'Revenue per Trip', 'Revenue per km', 'With a fare', 'Request to drop-off (includes waiting)', 'Platforms']), JSON.stringify(T0.heads));
    const g0 = C.corridors.filter((r) => r.gross != null).sort((a, b) => b.gross - a.gross)[0];
    await page.evaluate(() => { const h = [...document.querySelectorAll('[data-panel="corr-table"] thead th')].find((x) => /Gross Revenue/.test(x.textContent)); (h.querySelector('button') || h).click(); });
    await page.waitForTimeout(150);
    T0 = await table();
    check('…and sort by it, largest first', T0.rows[0][4].startsWith(`AED ${(+g0.gross).toLocaleString('en-US', { minimumFractionDigits: 2 })}`), JSON.stringify(T0.rows[0]));
    const wave = await page.evaluate(() => [...document.querySelectorAll('[data-panel="corr-wave"] tbody tr')].map((r) => [...r.cells].map((c) => c.innerText.trim())));
    const a0 = areas[0], rate = (n, pair) => n / (pair[1] - pair[0] + 1) / C.wave.days;
    check('morning and evening are pickups an hour, so a longer evening does not win by its length', wave[0][0] === a0.area
      && wave[0][2] === rate(a0.morning, C.wave.morning).toFixed(2) && wave[0][3] === rate(a0.evening, C.wave.evening).toFixed(2), JSON.stringify([wave[0], a0, C.wave]));
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('#view .hbars .hb .k')].filter((k) => /unrecorded|not recorded/i.test(k.textContent)).length);
    check('an unnamed area is never drawn as a place (AUDIT #47)', unnamed === 0, String(unnamed));
    const dots = await page.evaluate(() => ({ dots: document.querySelectorAll('[data-panel="corr-scatter"] svg .sc-dot').length,
      tags: [...document.querySelectorAll('[data-panel="corr-scatter"] svg .sc-tag')].map((x) => x.textContent), ref: document.querySelectorAll('[data-panel="corr-scatter"] svg .sc-ref').length }));
    const priced = named.filter((r) => +r.priced > 0 && r.avg_km != null && r.avg_fare != null).length;
    check('one dot per named route with a fare, five of them numbered, and the line is the average Revenue per km', dots.dots === priced && dots.ref === 1
      && JSON.stringify(dots.tags) === '["1","2","3","4","5"]' && (await txtOf(page, '[data-panel="corr-scatter"]')).includes(`AED ${(+t.revenue_per_km).toFixed(2)} per km`), JSON.stringify(dots));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† the pickups with no area recorded', ab['Pickups with no area recorded']?.fig === N(t.pickups_all - t.pickups_named), JSON.stringify(s.abs));
    const txt = await txtOf(page, '#view');
    check('no "corridor", no "the server sent", no "(unrecorded)", no "Priced"', !/corridor|the server|unrecorded|\bpriced\b/i.test(txt), (txt.match(/.{20}(corridor|the server|unrecorded|\bpriced\b).{20}/i) || [])[0]);
    check('no tile wears a tone', (await toned(page)).length === 0);
    await ctx.close();
  }
  {
    /* The busiest route has an unnamed end: it is not drawn as a place. */
    const unnamed = (_q, real) => ({ ...real, corridors: [{ from_area: '(unrecorded)', to_area: 'Al Garhoud', trips: 99999, avg_km: '5', priced: 10, avg_fare: '40', platforms: ['uber'] },
      { from_area: 'Al Garhoud', to_area: '(unrecorded)', trips: 88888, avg_km: '5', priced: 10, avg_fare: '40', platforms: ['uber'] }, ...real.corridors] });
    const { ctx, page } = await open('arkiv', 'corridors', { fixtures: { '/api/geo/corridors': unnamed } });
    const said = await txtOf(page, '#view .cband');
    const cells = await page.evaluate(() => [...document.querySelectorAll('[data-panel="corr-table"] tbody tr')].slice(0, 2).map((r) => [r.cells[0].innerText.trim(), r.cells[1].innerText.trim()]));
    check('a route with an unnamed end is not the busiest route and not a dot (AUDIT #47)',
      !/not recorded|99,999|88,888/i.test(said) && !/not recorded/i.test(await txtOf(page, '[data-panel="corr-scatter"]')), said.slice(0, 200));
    check('…and in the table it says "Area not recorded"', JSON.stringify(cells) === JSON.stringify([['Area not recorded', 'Al Garhoud'], ['Al Garhoud', 'Area not recorded']]), JSON.stringify(cells));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'corridors', { width: 390 });
    check('#corridors at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #causes ══════════════════════════════════════════════════════════════ */
if (want('causes')) {
  console.log('\n#causes');
  /* "old skin: no 00 band, no fold, FMS cards still say trips"
     — deleted: the Classic screen was removed (2026-12-25), and
     ?skin=classic draws the Arkiv page checked below. */
  {
    const { ctx, page, answer } = await open('arkiv', 'causes');
    const s = await shape(page);
    const T = answer('/api/trend/monthly'), B = answer('/api/breaks');
    /* The approved order (the audit, Causes 1 to 10): the answer, one table of
       changes, the months drawn, then and now, the events, the channels shut. */
    check('the order: 00, the changes, the months, drivers | per driver, then and now, coming up, what was on, the channels, †',
      JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Sharp monthly changes, and what moved', 'Bookings per month', 'Drivers working', 'Bookings per driver',
        'Then and now: fewer drivers, or less work each?', 'Coming up in Dubai', 'What was on in Dubai', 'The same changes, one channel at a time', '† What this page does not know']), JSON.stringify(s.heads));
    const breaks = T.breaks || [];
    const rowsOf = () => page.evaluate(() => [...document.querySelectorAll('[data-panel="causes-breaks"] tbody tr')].map((r) => [...r.cells].map((c) => c.textContent.replace(/\s+/g, ' ').trim())));
    const R = await rowsOf();
    check('one row a change, newest first', R.length === breaks.length && R[0]?.[0].includes(monthName(breaks[breaks.length - 1].to)), `${R.length} vs ${breaks.length}: ${R[0]?.[0]}`);
    const int = (x) => Number(String(x).replace(/\u2212/g, '-').replace(/ .*$/, '').replace(/[^\d.-]/g, ''));
    const drawn = R.map((r, i) => ({ r, b: breaks[breaks.length - 1 - i] }));
    const real = drawn.filter(({ b }) => !b.boundary_artifact && b.comparable !== 'no' && b.drivers_from && b.drivers_to);
    check('the part from drivers is ΔD × the old bookings per driver, and the two parts add up', real.length > 0 && real.every(({ r, b }) => {
      const head = Math.round((b.drivers_to - b.drivers_from) * (b.trips_from / b.drivers_from));
      return int(r[2]) === head && Math.abs(int(r[2]) + int(r[3]) - (b.trips_to - b.trips_from)) <= 1; }), JSON.stringify(real.map((x) => x.r.slice(0, 4))));
    const data = drawn.filter(({ b }) => b.boundary_artifact || b.comparable === 'no');
    check('a change that is only about the data is not split, and says why', data.every(({ r }) => r[2] === '\u2014' && r[3] === '\u2014' && /Not a business change: /.test(r[6])), JSON.stringify(data.map((x) => x.r)));
    /* The headline: the last whole month against the same month a year before,
       and the largest change by BOOKINGS among the fair ones. */
    const fair = breaks.filter((b) => !b.boundary_artifact && b.comparable !== 'no');
    const top = fair.reduce((x, b) => (!x || Math.abs(b.trips_to - b.trips_from) > Math.abs(x.trips_to - x.trips_from) ? b : x), null);
    const pct = (v) => (v < 0 ? `\u2212${Math.abs(v)}%` : v > 0 ? `+${v}%` : '0%');
    check('the largest change is the one of most bookings on the same channels', s.values['Largest change, same channels'] === pct(top.change_pct), `${s.values['Largest change, same channels']} vs ${top.change_pct}`);
    /* The practice record starts inside August 2025, so its last whole month
       has nothing fair a year earlier: absent, and the reason is that one. */
    const y = T.year_ago, V = await txtOf(page, '#view .cband .vdct');
    check('a year earlier the record holds only in part: absent with that reason, and the largest change leads', !!y && y.ratio == null
      && /holds only \d+ of its \d+ days/.test(s.na[`${monthName(y.m)} against ${monthName(y.ly_m)}`] || '') && V.startsWith(`The largest change was `), `${JSON.stringify(s.na)} ${V.slice(0, 160)}`);
    check('the cause of a change is absent, with the reason', !!s.na['Cause of a change'], JSON.stringify(s.na));
    const folds = await page.evaluate(() => [...document.querySelectorAll('[data-panel="causes-channels"] details')].map((d) => [d.open, d.querySelector('summary').textContent, d.querySelectorAll('tbody tr').length]));
    const nB = (p) => (Array.isArray(B) ? B : []).filter(p).length;
    check('every change on one channel is kept, shut; the tracker\'s are journeys', folds.every((f) => f[0] === false)
      && folds.reduce((n, f) => n + f[2], 0) === nB(() => true) && (!nB((b) => b.platform === 'fms') || /GPS tracker journeys/.test(folds.map((f) => f[1]).join())), JSON.stringify(folds));
    /* The event's own summary is outside this: it is the event's text. */
    const words = await page.evaluate(() => { const v = document.querySelector('#view').cloneNode(true); v.querySelector('[data-panel="causes-events"]')?.remove(); return v.textContent; });
    check('no "supply" or "demand" for a figure that measures neither, and no advice', !/\bsupply\b|\bdemand\b|attributable|headcount|What this implies|Recruitment/i.test(words), (words.match(/.{30}(\bsupply\b|\bdemand\b|attributable|headcount|What this implies|Recruitment).{30}/i) || [''])[0]);
    check('no tile wears a tone', (await toned(page)).length === 0);
    await ctx.close();
  }
  /* The year-on-year first line, and a channel's data start. Taken out of
     causes.js one at a time: the `comparable === 'no'` line of notBusiness →
     1 of these fails; `like_ratio` sentence → 1; the biggest by percent
     instead of by bookings → 1; eventsAt without the both-months test → 1. */
  {
    const M = (m, trips, drivers, more = {}) => ({ m, trips, drivers, drivers_known: true, earning_vehicles: drivers, no_data: false, partial_month: false, booking_platforms: ['uber'], ...more });
    const Brk = (from, to, a, b, da, db, more = {}) => ({ from, to, change_pct: Math.round((b / a - 1) * 100), trips_from: a, trips_to: b, drivers_from: da, drivers_to: db,
      boundary_artifact: false, partial_side: null, comparable: 'yes', started: [], stopped: [], city: [], ...more });
    const trend = { source: 'rollup', gaps: [], months: [M('2025-03', 2000, 100), M('2025-04', 24000, 110), M('2025-10', 12000, 100), M('2025-11', 40000, 160), M('2026-02', 30000, 130), M('2026-03', 7000, 100), M('2026-11', 27000, 120)],
      breaks: [Brk('2025-03', '2025-04', 2000, 24000, 100, 110, { comparable: 'no', started: [{ platform: 'uber', trips: 21000, first: true }] }),
        Brk('2025-10', '2025-11', 12000, 26000, 100, 104), Brk('2026-02', '2026-03', 30000, 7000, 130, 100)],
      year_ago: { m: '2026-11', ly_m: '2025-11', trips: 27000, ly_trips: 40000, drivers: 120, ly_drivers: 160, ratio: 0.675, like_ratio: 0.65, comparable: 'partly', new_channels: [{ platform: 'hotel', trips: 1000 }] } };
    const events = [
      { source: 'web', title: 'Test all-year fair', category: 'festival', starts_on: '2026-01-01', ends_on: '2026-06-30', expected_effect: 'demand_up' },
      { source: 'web', title: 'Test March race', category: 'sports', starts_on: '2026-03-20', ends_on: '2026-03-21', expected_effect: 'demand_up', url: 'https://example.com/race' }];
    const { ctx, page } = await open('arkiv', 'causes', { fixtures: { '/api/trend/monthly': trend, '/api/events': events } });
    const s = await shape(page), V = await txtOf(page, '#view .cband .vdct');
    check('the first line is the last whole month against a year earlier', V.startsWith('Bookings in Nov 2026 were 32% below Nov 2025.') && /27,000 against 40,000\./.test(V), V);
    check('…and what it is without the channel only one of them has', /Without the Hotel channel, held in only one of the two months, it was 35% below\./.test(V), V);
    check('the largest change is a fall of 23,000 bookings, not a rise of 117% nor the start of a channel', s.values['Largest change, same channels'] === '\u221277%', JSON.stringify(s.values));
    const rows = await page.evaluate(() => [...document.querySelectorAll('[data-panel="causes-breaks"] tbody tr')].map((r) => r.textContent.replace(/\s+/g, ' ')));
    check('the month a channel\'s data starts is named as that', /Not a business change: Uber\u2019s data starts in Apr 2025\./.test(rows[2] || ''), rows[2]);
    check('an event on in both months from end to end is not offered beside the change; one inside it is, with its source', /Test March race, 20 Mar 2026|Test March race, 20 Mar/.test(rows[0] || '') && !/all-year/.test(rows[0] || '')
      && await page.evaluate(() => !!document.querySelector('[data-panel="causes-breaks"] a[href="https://example.com/race"][rel~="noopener"]')), rows[0]);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'causes', { width: 390 });
    check('#causes at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #forecast ════════════════════════════════════════════════════════════ */
if (want('forecast')) {
  console.log('\n#forecast');
  /* "old skin: no 00 band"
     — deleted: the Classic screen was removed (2026-12-25), and
     ?skin=classic draws the Arkiv page checked below. */
  {
    const { ctx, page, answer } = await open('arkiv', 'forecast');
    const s = await shape(page);
    const F = answer('/api/forecast');
    /* The side stage's page (2026-12-25): ONE planning figure, the trend
       method's, on this page, in its day-by-day plan and on Driver cover.
       REVERSION (run that day, with forecast.js of baff321 back): nine of the
       thirteen checks fail. */
    const N = (v) => (+v).toLocaleString('en-US');
    const next = F.forecast[0], ip = F.in_progress;
    const sNext = F.seasonal?.ok ? F.seasonal.forecast.find((r) => r.m === next.m && r.point != null) : null;
    const MON = (m) => `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
    check('the hero is the planning figure: the trend method\'s, with its own range', s.hero === `${MON(next.m)}, trend method`
      && s.values[s.hero] === N(next.point) && s.subs[s.hero] === `range ${N(next.low)} to ${N(next.high)}`, JSON.stringify([s.hero, s.values[s.hero], s.subs[s.hero]]));
    const claim = await txtOf(page, '#view .cband .vdct-claim');
    check('…the first line names the same figure and its range', claim.includes(N(next.point)) && claim.includes(N(next.low)) && claim.includes(N(next.high)), claim);
    check('…the other method stands beside it as a cross-check, with ITS range (or absent, never a merged range)', sNext
      ? s.values[`${MON(next.m)}, same month last year`] === N(sNext.point) && s.subs[`${MON(next.m)}, same month last year`] === `range ${N(sNext.low)} to ${N(sNext.high)}`
      : !!s.na[`${MON(next.m)}, same month last year`], JSON.stringify([s.values, s.na]));
    if (ip) check('the month so far is the count of whole days, and what it is on track for is said under it', s.values[`${MON(ip.m)} so far`] === N(ip.trips_so_far)
      && s.subs[`${MON(ip.m)} so far`].includes(`on track for ${N(ip.projected)}`), JSON.stringify([s.values, s.subs]));
    const days = await page.evaluate(() => { const f = document.querySelector('[data-panel="fc-days"] tfoot tr'); return f ? [...f.cells].map((c) => c.textContent.trim()) : null; });
    check('the day-by-day plan adds up to the planning figure (each day is rounded)', !F.daily?.length || (days && Math.abs(+days[3].replace(/,/g, '') - next.point) <= F.daily.length / 2 + 1), JSON.stringify([days, next.point]));
    const cover = await page.evaluate(() => fetch('/api/forecast?horizon=3').then((r) => r.json()).catch(() => null));
    check('…and the first month of a three-month forecast (what Driver cover asks for) is the same one', !cover?.ok || cover.forecast[0].point === next.point);
    check('the order: 00, the next months, how accurate, by month, day by day, the month so far, a year earlier, visitors, the calendar, †',
      /^The next /.test(s.heads[1]) && (F.model_scores ? s.heads[2] === 'How accurate each method has been' : true)
      && s.heads.includes('Bookings by month, observed and forecast') && s.heads[s.heads.length - 1] === '† What this page does not know', JSON.stringify(s.heads));
    const year = await page.evaluate(() => [...document.querySelectorAll('[data-panel="fc-year"] svg > rect[data-rise], [data-panel="fc-year"] svg > path[data-rise]')].map((b) => b.getAttribute('fill') || ''));
    const three = F.forecast.filter((r) => r.kind === 'forecast').length;
    check('the chart draws the forecast months only, hatched — not the months the line is merely carried on to', year.filter((f) => /^url\(#/.test(f)).length === three, JSON.stringify([year.length, three]));
    const txt = await txtOf(page, '#view');
    check('no month reads as a date ("Jan 27"), and no statistics notation is on the page', !/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) 2\d\b(?!\d)/.test(txt)
      && !/r²|regressor|least squares|prediction interval|degrees of freedom|regime|post-break|out-of-sample|extrapolat|GLM|ModelArk/i.test(txt),
    (txt.match(/.{20}(r²|regressor|least squares|prediction interval|regime|post-break|out-of-sample|extrapolat|GLM|\b[A-Z][a-z][a-z] 2\d\b(?!\d)).{20}/i) || [])[0]);
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    check('† Gross Revenue is not forecast, in one line with the true reason', s.abs.some((a) => a.label === 'Gross Revenue' && a.none), JSON.stringify(s.abs.map((a) => a.label)));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'forecast', { width: 390 });
    check('#forecast at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #optimise ════════════════════════════════════════════════════════════ */
if (want('optimise')) {
  console.log('\n#optimise');
  /* "old skin: no 00 band; the charger note is still a warning box"
     — deleted: the Classic screen was removed (2026-12-25), and
     ?skin=classic draws the Arkiv page checked below. */
  {
    const { ctx, page, answer } = await open('arkiv', 'optimise');
    const s = await shape(page);
    const O = answer('/api/optimise');
    /* The side stage's page (2026-12-25), from the audit's mockup. REVERSION
       (run that day, with optimise.js of baff321 back): 14 fail; the table of
       spare cars, the scatter's dots and the tones hold on both pages. */
    const N = (v, d = 0) => (+v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    check('00, the longest waits, free cars against bookings, the moves, the two tables they come from, the hours, †',
      JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Longest waits, by area and hour', 'Free cars against bookings, by area', 'Suggested moves',
        'Bookings with no car just freed nearby', 'Free cars with no booking', 'Drop-offs by weekday and hour', 'How often cars wait, and how long',
        '† What this page does not know']), JSON.stringify(s.heads));
    check('the median wait leads and is labelled as one; the hours beside it say they are the car\'s', s.hero === 'Median wait between trips'
      && s.values['Median wait between trips'] === `${O.median_wait_overall} min` && s.values['Car wait between trips'] === `${N(O.idle_h_between_jobs)} h`, JSON.stringify(s.values));
    const claim = await txtOf(page, '#view .cband .vdct-claim');
    check('the first line is the median wait, and says nothing of hours "paid for" (no feed prices an online hour)',
      claim.includes(`${O.median_wait_overall} minutes`) && !/pays? for/.test(await txtOf(page, '#view')), claim);
    check('bookings with no car just freed is the answer\'s share, over the bookings with a known area', s.values['Bookings with no car just freed nearby'] === `${O.empty_arrival_pct}%`
      && s.subs['Bookings with no car just freed nearby'] === `${N(O.empty_arrivals)} of ${N(O.placed_bookings)} with a known area`,
      JSON.stringify([s.values['Bookings with no car just freed nearby'], s.subs['Bookings with no car just freed nearby']]));
    const real = answer('/api/supply/balance').cells.filter((c) => c.online_h >= 3 && c.jobs_per_online_h != null).sort((a, b) => a.jobs_per_online_h - b.jobs_per_online_h);
    const D3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const at = (r) => `${D3[r.dow]} ${String(r.h).padStart(2, '0')}:00`;
    check('the best and the weakest hour are the ones Online time names (one floor, hourrates.js)',
      s.values['Best hour'] === at(real[real.length - 1]) && s.values['Weakest hour with drivers online'] === at(real[0]), JSON.stringify([s.values, at(real[0])]));
    check('the heat map is on Online time and not drawn here a second time; the page links to it',
      !!(await page.$('#view .cband a[href^="#supply"]')) && !s.heads.some((h) => /online hour|be online/i.test(h)));
    const rowsOf = (key) => page.evaluate((k) => [...document.querySelectorAll(`[data-panel="${k}"] tbody tr`)].map((r) => [...r.cells].map((c) => c.textContent.replace(/\s+/g, ' ').trim())), key);
    const surRows = (await rowsOf('opt-surplus')).length;
    check('the surplus the endpoint sent is a table, one row each', surRows === (O.surplus || []).length, `${surRows} vs ${(O.surplus || []).length}`);
    const pile = await rowsOf('opt-pile');
    const net = {}; O.slots.forEach((r) => { net[r.area] = (net[r.area] || 0) + r.pickups - r.arrivals; });
    check('free cars against bookings: two labelled columns, one filled per row, and the reading in words', pile.length > 0 && pile.length <= 14
      && pile.every((r) => (net[r[0]] > 0 ? r[3] === N(net[r[0]]) && r[4] === '' && /^short of cars/.test(r[5]) : r[3] === '' && r[4] === N(-net[r[0]]) && /^cars to spare/.test(r[5]))), JSON.stringify(pile.slice(0, 3)));
    check('…and the airport and Al Garhoud are marked, in their own rows, as partly one place',
      /partly the same place as Dubai Int'l Airport/.test(pile.find((r) => r[0] === 'Al Garhoud')?.[5] || '') && /partly the same place as Al Garhoud/.test(pile.find((r) => r[0] === "Dubai Int'l Airport")?.[5] || ''), JSON.stringify(pile));
    const mv = await rowsOf('opt-moves');
    const slot = (area, w) => O.slots.find((r) => r.area === area && at(r) === w);
    check('every suggested move is one hour\'s shortage and the same hour\'s spare cars, and never between two names of one place', mv.length > 0 && mv.length <= 6 && mv.every((r) => {
      const from = slot(r[1], r[0]), to = slot(r[3], r[0]);
      return from?.gap < 0 && to?.gap > 0 && +r[5] >= 1 && +r[5] <= Math.min(-from.gap / from.occurrences, to.gap / to.occurrences)
        && !(['Al Garhoud', "Dubai Int'l Airport"].includes(r[1]) && ['Al Garhoud', "Dubai Int'l Airport"].includes(r[3])); }), JSON.stringify(mv));
    const heads = await page.evaluate(() => [...document.querySelectorAll('[data-panel="opt-short"] thead th')].map((t) => t.textContent.trim()));
    check('Revenue per Trip has its own column, and how many bookings carry a fare is beside it', heads.includes('Revenue per Trip') && heads.includes('With a fare'), JSON.stringify(heads));
    const tags = await page.evaluate(() => [...document.querySelectorAll('[data-panel="opt-waits"] .tag')].map((t) => t.textContent));
    check('the charger badge says what it means', tags.length > 0 && tags.every((t) => t === 'near a charger'), JSON.stringify(tags));
    const dots = await page.evaluate(() => document.querySelectorAll('[data-panel="opt-scatter"] svg circle').length);
    check('the scatter has a dot per area and hour sent', dots === (O.waits || []).filter((r) => r.handovers != null && r.median_wait_min != null).length, String(dots));
    /* CAL-T3 review (2026-12-17): the gain's denominator is the feed's own
       channel's bookings, and the sentence says which. */
    const upTxt = await txtOf(page, '#view');
    check('the gain names whose bookings it is counted on', /on the [\d,]+ Uber bookings counted against online time/.test(upTxt),
      (upTxt.match(/on the [^)]{0,60}online time/) || ['(no sentence)'])[0]);
    check('no internal words are left', !/handover|place-hour|placeable|real supply|gap to itself|endpoint|not sent|a floor\b/i.test(upTxt),
      (upTxt.match(/.{20}(handover|place-hour|placeable|real supply|gap to itself|endpoint|not sent|a floor\b).{20}/i) || [])[0]);
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† the shorter waits are counted as not listed', ab['Shorter waits']?.fig === `${N(Math.max(0, (O.totals?.waits || 0) - (O.waits || []).length))} not listed`, JSON.stringify(ab['Shorter waits']));
    check('no tile wears a tone', (await toned(page)).length === 0);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'optimise', { width: 390 });
    check('#optimise at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #capacity ════════════════════════════════════════════════════════════ */
if (want('capacity')) {
  console.log('\n#capacity');
  /* "old skin: no 00 band"
     — deleted: the Classic screen was removed (2026-12-25), and
     ?skin=classic draws the Arkiv page checked below. */
  {
    const { ctx, page, answer } = await open('arkiv', 'capacity');
    const s = await shape(page);
    const C = answer('/api/capacity');
    /* The side stage's page (2026-12-25). REVERSION (run that day, with
       capacity.js of baff321 back): seven of these fail, and the switch at the
       end is not on that page at all. */
    const N = (v) => (+v).toLocaleString('en-US');
    const isShort = (c) => c.driver_gap != null && c.driver_gap >= 0.5 && !c.thin;
    const shortC = C.cells.filter(isShort), gaps = shortC.reduce((a, c) => a + +c.driver_gap, 0);
    check('00, one table of the hours, the week, by hour and by weekday, †', JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Hours to add drivers',
      'Drivers needed, every hour of the week', 'Drivers working now and drivers needed, by hour of day', 'Driver-hours to add, by weekday', '† What this page does not know']), JSON.stringify(s.heads));
    const claim = await txtOf(page, '#view .cband .vdct-claim');
    check('the first line names the month in full, the figure it rests on, and how many of the 168 hours are short', s.vdctIn00
      && claim.includes(`${N(C.target_bookings)} bookings, ${N(shortC.length)} of the 168 hours`) && /[A-Z][a-z]{2} 20\d\d brings/.test(claim), claim);
    check('the hero is the driver-hours to add, in people too, with the hours each stated', s.hero === 'Extra driver-hours needed a week' && s.values[s.hero] === `${N(Math.ceil(gaps))} h`
      && s.subs[s.hero] === `the hours of ${N(Math.ceil(gaps / C.week.hours_per_driver))} drivers (${(+C.week.hours_per_driver).toLocaleString('en-US')} h each)`, JSON.stringify([s.values[s.hero], s.subs[s.hero]]));
    check('the hours short are said out of 168', s.values['Hours short of drivers'] === `${N(shortC.length)} of 168`, JSON.stringify(s.values));
    const seen = await page.evaluate(() => { const v = (x) => { const e = document.querySelector(x); return e ? getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0 : false; };
      return { why: v('.cap-why'), rec: v('.vdct-rec'), sw: document.querySelectorAll('.cband [data-plan]').length }; });
    check('why the week reads short, what to do, and the three figures of the forecast are on the first screen, not behind a note', seen.rec && seen.sw === 3
      && (seen.why || Math.abs(C.target_bookings / ((C.observed_bookings / C.window_days) * 30) - 1) < 0.05), JSON.stringify(seen));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† the rota is ABSENT with the true reason, and the hours with too little history are counted there', ab['Scheduled drivers (rota)']?.none
      && ab['Hours with too little history']?.fig === N(C.cells.filter((c) => c.thin).length), JSON.stringify(s.abs));
    const wk = await fills(page, '[data-panel="cap-week"]');
    check('the weekday columns are all hatched — every one a projection', wk.length === 7 && wk.every((b) => hatched(b.f)), JSON.stringify(wk.map((b) => b.f.slice(0, 6))));
    /* The columns are the first tile's driver-hours, split by weekday. */
    const byD = [0, 1, 2, 3, 4, 5, 6].map((d) => shortC.filter((c) => +c.dow === d).reduce((a, c) => a + +c.driver_gap, 0));
    const top = Math.max(...byD), hTop = Math.max(...wk.map((b) => b.h));
    check('…one column per weekday, in the proportion of the short hours on that day', wk.length === 7
      && wk.every((b, i) => Math.abs(b.h / hTop - byD[i] / top) < 0.05), JSON.stringify({ byD: byD.map((x) => +x.toFixed(1)), h: wk.map((b) => Math.round(b.h)) }));
    const txt = await txtOf(page, '#view');
    check('no month reads as a date, and none of the retired words is left', !/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) 2\d\b(?!\d)/.test(txt) && !/each time it comes round|Rota gaps|Each doing|occurrence|people to spare|at the rate their own/i.test(txt),
      (txt.match(/.{20}(each time it comes round|Rota gaps|Each doing|occurrence|people to spare).{20}/i) || [])[0]);
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    /* The low end is the same answer scaled: nothing is asked again. */
    const asked = []; page.on('request', (q) => { if (/\/api\/capacity/.test(q.url())) asked.push(q.url()); });
    await page.click('[data-plan="low"]');
    const lowShort = C.cells.filter((c) => !c.thin && c.drivers_needed != null && +(+(c.drivers_needed * C.target_low / C.target_bookings).toFixed(1) - c.drivers_per_occurrence).toFixed(1) >= 0.5).length;
    const lowTile = await page.evaluate(() => [...document.querySelectorAll('.cband .kpi')].map((k) => k.textContent.replace(/\s+/g, ' ')).find((x) => /Hours short of drivers/.test(x)) || '');
    check('at the low end the hours are counted again on the low figure, and nothing is fetched', lowTile.includes(`${N(lowShort)} of 168`) && !asked.length, JSON.stringify([lowTile, lowShort, asked]));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'capacity', { width: 390 });
    check('#capacity at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #day ═════════════════════════════════════════════════════════════════ */
if (want('day')) {
  console.log('\n#day');
  /* "old skin: no 00 band, the channel and tier rings"
     — deleted: the Classic screen was removed (2026-12-25), and
     ?skin=classic draws the Arkiv page checked below. */
  {
    const { ctx, page, answer } = await open('arkiv', 'day/2026-08-14');
    const s = await shape(page);
    const D = answer('/api/day');
    check('bookings is the hero with the day\'s own count, its fortnight change a delta', s.hero === 'Bookings' && s.values.Bookings === (+D.headline.bookings).toLocaleString('en-US')
      && (D.versus_neighbours.delta_pct == null || /fortnight median/.test(await txtOf(page, '#view .kpis.glance .is-hero .t-d'))), JSON.stringify(s.values));
    check('no ring: the channels a 100% bar, the tiers ranked bars', s.rings === 0, String(s.rings));
    const nav = await page.evaluate(() => [...document.querySelectorAll('#view .daynav a')].map((a) => a.getAttribute('href')));
    check('previous / next day navigation kept', nav.length === 2 && nav.every((h) => /^#day\//.test(h)), JSON.stringify(nav));
    const bad = (D.coverage || []).filter((r) => { const m = Number(r.median_rows) || 0;
      return !r.inside_span || (r.rows === 0 && m > 0) || (m > 0 && r.rows < m * 0.3) || (m > 0 && r.rows > m * 3); });
    check('† is built from the collection verdicts: one cell per source that was not normal', bad.length
      ? s.abs.length === Math.min(4, bad.length) : s.abs.length === 1 && s.abs[0].fig === 'Normal', JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'day/2026-08-14', { width: 390 });
    check('#day at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #slot ════════════════════════════════════════════════════════════════ */
if (want('slot')) {
  console.log('\n#slot');
  /* "old skin: no 00 band; the week still compared on raw counts"
     — deleted: the Classic screen was removed (2026-12-25), and
     ?skin=classic draws the Arkiv page checked below. */
  {
    const { ctx, page, answer } = await open('arkiv', 'slot/2/19');
    const s = await shape(page);
    const S = answer('/api/slot');
    check('the tiles as a 00 band, bookings in this hour the hero', s.hero === 'Bookings in this hour' && s.values['Bookings in this hour'] === (+S.headline.trips).toLocaleString('en-US'), JSON.stringify(s.values));
    const peers = await page.evaluate(() => { const p = [...document.querySelectorAll('#view .panel')].find((x) => /across the week/.test(x.querySelector('h3')?.textContent || ''));
      return p ? [...p.querySelectorAll('.hb')].map((h) => [h.querySelector('.k')?.textContent.trim(), h.querySelector('.v')?.textContent.trim()]) : []; });
    const want = S.peers.filter((r) => r.days).map((r) => (r.trips / r.days).toFixed(1).replace(/\.0$/, ''));
    check('the hour across the week is PER OCCURRENCE — trips over that weekday\'s days (the plan\'s fix)', peers.length === want.length
      && peers.every(([, v], i) => v === want[i]), JSON.stringify([peers, want]));
    const conc = await txtOf(page, '#view');
    const top = [...S.drivers].sort((a, b) => b.trips - a.trips)[0];
    check('the drivers table stays, and says who holds the most of the hour', !top || conc.includes(`The busiest person holds ${(+top.trips).toLocaleString('en-US')} of the hour`), '');
    check('no ring: channel and settlement as ranked bars, the outcome a three-part bar above its table', s.rings === 0
      && !!(await page.$('#view .panel table')), String(s.rings));
    const noAddr = await page.evaluate(() => [...document.querySelectorAll('#view .hb .k')].filter((k) => /no address/i.test(k.textContent)).length);
    check('"(no address)" is not drawn as a place', noAddr === 0, String(noAddr));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'slot/2/19', { width: 390 });
    check('#slot at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #trip ════════════════════════════════════════════════════════════════ */
if (want('trip')) {
  console.log('\n#trip');
  /* "old skin: no 00 band"
     — deleted: the Classic screen was removed (2026-12-25), and
     ?skin=classic draws the Arkiv page checked below. */
  {
    const { ctx, page, answer } = await open('arkiv', 'trip/hotel/h-mock-1');
    const s = await shape(page);
    const T = answer('/api/trip');
    const t = T.trip, tm = T.trip_money;
    check('the fare is the hero with its tier and payment route', s.hero === 'Fare' && s.values.Fare === aed(t.price) && /on account/.test(s.subs.Fare), JSON.stringify([s.values.Fare, s.subs.Fare]));
    check('the driver\'s earnings from the payments report', s.values['The driver earned'] === aed(tm.earnings), s.values['The driver earned']);
    const fx = T.telemetry.filter((f) => f.seat_occupied != null);
    check('the rider in the car is the seat sensor\'s reading', s.values['Rider in the car'] === `${fx.filter((f) => f.seat_occupied).length} of ${fx.length}`, s.values['Rider in the car']);
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const resid = +(tm.fare + (tm.service_fee || 0) - tm.earnings).toFixed(2);
    check('† the residual between fare and earnings is computed, not asserted', ab['Why the fare and the earnings do not meet']?.fig === aed(resid), JSON.stringify(ab['Why the fare and the earnings do not meet']));
    check('the money table is kept', (await txtOf(page, '#view')).includes('What this trip earned'));
    await ctx.close();
  }
  {
    /* The production shape, synthetic values: FMS sends a seat COUNT and a
       null seat_occupied, and a speed only while moving; a second feed
       (CABMAN) whose fixes are all stationary. Both first-draft defects were
       found on this shape and neither shows on the mock's own two fixes. */
    const fx = (t, src, speed, extra) => ({ captured_at: `2026-08-14T${t}:00.000Z`, lat: 25.2, lng: 55.3, speed,
      status: speed == null ? 'Idle' : 'Moving', ignition: true, source: src, seat_occupied: null, ...extra });
    const tele = [fx('04:30', 'fms', null, { seat_count: 0 }), fx('04:36', 'fms', 62, { seat_count: 1 }),
      fx('04:42', 'fms', 88, { seat_count: 1 }), fx('04:48', 'fms', null, { seat_count: null }),
      fx('04:33', 'cabman', null, { seat_occupied: true }), fx('04:39', 'cabman', null, { seat_occupied: false }),
      /* Uber's driver-status rows, as production returns them among the
         fixes: a status, no position, no speed, no seat. */
      { captured_at: '2026-08-14T04:50:00.000Z', lat: null, lng: null, speed: null, status: 'ONLINE', seat_occupied: null,
        seat_count: null, ignition: null, source: 'uber' }];
    /* And no trip_money, as on every non-Uber booking in production. */
    const { ctx, page } = await open('arkiv', 'trip/hotel/h-mock-1', { fixtures: { '/api/trip': (q, real) => ({ ...real, telemetry: tele, trip_money: null }) } });
    const s = await shape(page);
    check('an FMS fix\'s seat COUNT is its seat reading (1 or more occupied), as the fixes table reads it',
      s.values['Rider in the car'] === '3 of 5', s.values['Rider in the car']);
    const sp = await page.evaluate(() => { const p = document.querySelector('[data-panel="trip-speed"]');
      return { charts: p.querySelectorAll('svg').length, text: p.textContent, feeds: [...p.querySelectorAll('p.cap > b')].map((b) => b.textContent) }; });
    check('one speed chart per feed that moved — the all-stationary feed says so in a sentence', sp.charts === 1
      && /CABMAN — 2 fixes, none carrying a speed: this tracker reports one only while the car moves/.test(sp.text)
      && /Uber — 1 fix, none carrying a speed: this feed sends a status, not a speed/.test(sp.text), JSON.stringify([sp.charts, sp.text.slice(-260)]));
    check('a hotel booking\'s earnings are ABSENT for the true reason — the channel reports a price and no breakdown; there is no payments report to lack a row',
      /Hotel reports a price and no breakdown/.test(s.na['The driver earned'] || '') && !/payments report/.test(s.na['The driver earned'] || ''),
      s.na['The driver earned']);
    check('each feed is named as the fixes table\'s Feed column names it, never "provider not recorded"', sp.feeds.some((f) => /^FMS/.test(f))
      && sp.feeds.includes('CABMAN') && sp.feeds.includes('Uber') && !/provider not recorded/.test(sp.text), JSON.stringify(sp.feeds));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'trip/uber/u-mock-1');
    const s = await shape(page);
    check('an Uber booking\'s fare is ABSENT with the channel\'s reason, never a dash — the reason alone, the tier and payment its sub',
      /^(Uber prices no trip — see the day’s payout below|no fare on this booking)$/.test(s.na.Fare || ''), JSON.stringify([s.na.Fare, s.subs.Fare]));
    check('…and no tile prints a bare dash', !s.bare.length, JSON.stringify(s.bare));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'trip/hotel/h-mock-1', { width: 390 });
    check('#trip at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

await done();

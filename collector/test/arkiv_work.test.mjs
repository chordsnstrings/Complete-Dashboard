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
      ['When', 'Channel', 'Fleet', 'Driver', 'Car', 'From', 'To', 'Km', 'Outcome', 'Fare (gross)', 'Car type', 'Paid by'].every((h) => t.th.includes(h))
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
    check('#supply: 00, the rate grid, a typical week, what an hour buys, the area table, †',
      JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Which hours sell the drivers you are paying for', 'A typical week, hour by hour',
        'What an online hour actually buys', 'Where the waiting happens', '† What this page does not know']), JSON.stringify(s.heads));
    const vfig = await txtOf(page, '#view .cband .vdct-fig > b');
    check('the verdict is 00\'s statement; its figure, jobs per online hour, is not a tile (ruling 7)',
      s.vdctIn00 && !Object.values(s.values).includes(vfig) && !s.labels.some((l) => /jobs per online hour/i.test(l)), `${vfig} ${JSON.stringify(s.values)}`);
    check('idle hours lead, then online hours with the part on a job — the balance answer\'s totals',
      s.hero === 'Idle hours' && s.values['Idle hours'] === `${(+t.idle_h).toLocaleString('en-US')} h`
      && s.values['Online hours'] === `${(+t.online_h).toLocaleString('en-US')} h` && s.subs['Online hours'].includes(`${(+t.on_job_h).toLocaleString('en-US')} h`), JSON.stringify(s.values));
    const waited = A.areas.reduce((a, r) => a + (+r.waiting_h || 0), 0);
    check('waiting between jobs sums the area answer', s.values['Waiting between jobs'] === `${waited.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`, s.values['Waiting between jobs']);
    const wk = await fills(page, '[data-panel="supply-week"]'), buy = await fills(page, '[data-panel="supply-buys"]');
    check('02 and 03 are drawn hour by hour from the same per-occurrence cells', wk.length > 0 && wk.length <= 24 && buy.length > 0 && buy.length <= 24, `${wk.length} ${buy.length}`);
    const un = A.areas.find((r) => /unrecorded/i.test(r.area));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† the unnamed area\'s waiting stays in the table and is named in the band', un ? ab['Waits in an unnamed area']?.fig === `${(+un.waiting_h).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h` : true,
      JSON.stringify(ab['Waits in an unnamed area']));
    check('the area table keeps its sort and its fold', /Show the other/.test(await txtOf(page, '#view')) || A.areas.length <= 12);
    await ctx.close();
  }
  {
    /* No availability for this selection (a Bolt chip): every tile built on
       online hours is ABSENT, with the reason the page already gives. */
    const off = (_q, real) => ({ ...real, covered: false, uncovered: { reason: 'no-feed', platforms: ['uber'] },
      totals: { online_h: null, on_job_h: null, idle_h: null, jobs: null, idle_pct: null, jobs_per_online_h: null }, cells: [] });
    const { ctx, page } = await open('arkiv', 'supply', { fixtures: { '/api/supply/balance': off } });
    const s = await shape(page);
    check('no availability collected: idle and online hours are ABSENT, never nought', /no availability was collected/.test(s.na['Idle hours'] || '')
      && /no availability was collected/.test(s.na['Online hours'] || '') && !s.bare.length, JSON.stringify(s.na));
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
      JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Channels side by side', 'Share of bookings', 'Completion rate by channel',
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
    check('the plan\'s order: 00, busiest routes, where work starts, km against fare, morning/evening, same area, the table, †',
      JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'The busiest routes between two areas', 'Where jobs start',
        'How far a route runs, and what it earns', 'Morning areas and evening areas', 'Work that never leaves the area', 'Common routes',
        '† What this page does not know']), JSON.stringify(s.heads));
    const vfig = await txtOf(page, '#view .cband .vdct-fig > b');
    check('the verdict is 00\'s statement and no tile repeats its figure', s.vdctIn00 && !Object.values(s.values).includes(vfig), `${vfig} ${JSON.stringify(s.values)}`);
    const named = C.corridors.filter((r) => r.from_area !== '(unrecorded)' && r.to_area !== '(unrecorded)');
    const same = named.filter((r) => r.from_area === r.to_area);
    const sent = C.corridors.reduce((a, r) => a + (+r.trips || 0), 0);
    check('Never leaves the area counts the same-area routes the server sent', s.values['Never leaves the area'] === same.reduce((a, r) => a + r.trips, 0).toLocaleString('en-US')
      && s.subs['Never leaves the area'].includes(`routes the server sent`) && sent > 0, `${s.values['Never leaves the area']} ${s.subs['Never leaves the area']}`);
    const r01 = await bars(page, '[data-panel="corr-routes"]');
    const between = named.filter((r) => r.from_area !== r.to_area).sort((a, b) => b.trips - a.trips).slice(0, 12);
    check('01: the busiest routes between two different named areas, top twelve', JSON.stringify(r01.map(([k]) => k))
      === JSON.stringify(between.map((r) => `${r.from_area} → ${r.to_area}`)), JSON.stringify([r01.slice(0, 3), between.slice(0, 3).map((r) => r.from_area)]));
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('#view .hbars .hb .k')].filter((k) => /unrecorded/.test(k.textContent)).length);
    check('"(unrecorded)" is never drawn as a place (AUDIT #47)', unnamed === 0, String(unnamed));
    const dots = await page.evaluate(() => document.querySelectorAll('[data-panel="corr-scatter"] svg circle').length);
    const priced = named.filter((r) => +r.priced > 0 && r.avg_km != null && r.avg_fare != null).length;
    check('03: one dot per named route with a priced trip', priced ? dots === priced : dots === 0, `${dots} vs ${priced}`);
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† routes not drawn is the pairs in the window less the routes sent', ab['Routes not drawn']?.fig === String(Math.max(0, (t.corridors_all ?? C.corridors.length) - C.corridors.length)),
      JSON.stringify(ab['Routes not drawn']));
    check('no tile wears a tone', (await toned(page)).length === 0);
    await ctx.close();
  }
  {
    /* The busiest route has an unnamed end: it is not drawn as a place. */
    const unnamed = (_q, real) => ({ ...real, corridors: [{ from_area: '(unrecorded)', to_area: 'Al Garhoud', trips: 99999, avg_km: '5', priced: 10, avg_fare: '40', platforms: ['uber'] },
      { from_area: 'Al Garhoud', to_area: '(unrecorded)', trips: 88888, avg_km: '5', priced: 10, avg_fare: '40', platforms: ['uber'] }, ...real.corridors] });
    const { ctx, page } = await open('arkiv', 'corridors', { fixtures: { '/api/geo/corridors': unnamed } });
    const r01 = await bars(page, '[data-panel="corr-routes"]');
    const dots = await page.evaluate(() => [...document.querySelectorAll('[data-panel="corr-scatter"] svg circle')].length);
    check('a route with an unnamed end is in no chart — not the busiest bar, not a dot (AUDIT #47)',
      !r01.some(([k]) => /unrecorded/.test(k)) && !(await txtOf(page, '[data-panel="corr-scatter"]')).includes('unrecorded'), JSON.stringify([r01.slice(0, 2), dots]));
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
    const next = F.forecast[0];
    const sNext = F.seasonal?.ok ? F.seasonal.forecast.find((r) => r.m === next.m && r.point != null) : null;
    const pts = [next.point, sNext?.point].filter((x) => x != null);
    const lo = Math.min(...pts), hi = Math.max(...pts);
    const want = lo !== hi ? `${lo.toLocaleString('en-US')} – ${hi.toLocaleString('en-US')}` : `${next.low.toLocaleString('en-US')} – ${next.high.toLocaleString('en-US')}`;
    check('the hero is a RANGE for next month — both methods low to high, or the one method\'s interval — not a point',
      /^The range for /.test(s.hero) && s.values[s.hero] === want && !s.labels.some((l) => /^Bookings in /.test(l)), `${s.values[s.hero]} vs ${want}`);
    check('the plan\'s order: the range chart, the month so far, by month, both methods, the backtest, year-ago, visitors, day by day, the calendar',
      s.heads[1] === 'The year ahead, and how wide the guess gets' && /so far, against what was forecast$/.test(s.heads[2])
      && /^Bookings by month/.test(s.heads[3]) && /^What is in the calendar/.test(s.heads[s.heads.length - 2]), JSON.stringify(s.heads));
    const year = await fills(page, '[data-panel="fc-year"]');
    const nFc = F.forecast.filter((r) => r.point != null).length;
    check('01: every forecast month hatched — each one is a projection', year.filter((b) => hatched(b.f)).length >= nFc, `${year.filter((b) => hatched(b.f)).length} of ${year.length}, ${nFc} forecast`);
    check('months fitted is the fit\'s n over the observed months', s.values['Months fitted'] === `${F.n} of ${F.observed.filter((m) => !m.no_data).length}`, s.values['Months fitted']);
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    check('† money is not forecast, in the endpoint\'s own words', s.abs.some((a) => a.label === 'Money' && a.none), JSON.stringify(s.abs.map((a) => a.label)));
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
    check('the plan\'s order: 00, the rate heatmap, the waiting table, pile-up, drop-offs, the no-car table, the surplus, the scatter, †',
      JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Best hours to be online', 'Where the waiting happens', 'Where cars pile up, and run out',
        'When a car comes free', 'Jobs that started where no car was waiting', 'Where cars arrive and no job starts', 'Is the waiting where the work is',
        '† What this page does not know']), JSON.stringify(s.heads));
    check('idle between jobs leads; the median wait is the verdict\'s figure and not a tile (ruling 7)', s.hero === 'Idle, between jobs'
      && s.values['Idle, between jobs'] === `${(+O.idle_h_between_jobs).toLocaleString('en-US')} h` && !('Median wait' in s.values), JSON.stringify(s.values));
    check('bookings where no car waited is the answer\'s share, called a floor', s.values['Bookings where no car waited'] === `${O.empty_arrival_pct}%` && /a floor/.test(s.subs['Bookings where no car waited']),
      JSON.stringify([s.values['Bookings where no car waited'], s.subs['Bookings where no car waited']]));
    const surRows = await page.evaluate(() => document.querySelectorAll('[data-panel="opt-surplus"] tbody tr').length);
    check('the surplus the endpoint sent and nothing drew is a table now, one row each', surRows === (O.surplus || []).length, `${surRows} vs ${(O.surplus || []).length}`);
    const pile = await bars(page, '[data-panel="opt-pile"]');
    check('pile-up and run-out: at most fourteen areas, "(unrecorded)" never a place', pile.length <= 14 && pile.length > 0 && !pile.some(([k]) => /unrecorded/.test(k)), JSON.stringify(pile.slice(0, 3)));
    const dots = await page.evaluate(() => document.querySelectorAll('[data-panel="opt-scatter"] svg circle').length);
    check('the scatter has a dot per worst place-hour sent', dots === (O.waits || []).filter((r) => r.handovers != null && r.median_wait_min != null).length, String(dots));
    const warn = await page.evaluate(() => [...document.querySelectorAll('#view .note.warn')].some((n) => /charging stations/.test(n.textContent)));
    check('the charger note is a caption now — a basis, not a defect', !warn);
    /* CAL-T3 review (2026-12-17): the upside's denominator is the feed's own
       channel's bookings, and the sentence says which. REVERSION: the
       job_platforms clause removed from optimise.js -> "…on the N this view
       covers", no channel, and this fails. (Read off the old skin until the
       Classic screen was removed, 2026-12-25; the sentence is the same
       module's, so it is read here.) */
    const upTxt = await page.evaluate(() => document.querySelector('#view').textContent);
    check('the upside names whose bookings it is counted on', /on the [\d,]+ Uber bookings this view covers/.test(upTxt),
      (upTxt.match(/on the [^)]{0,40}this view covers/) || ['(no upside sentence)'])[0]);
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† slots not sent are the waits the endpoint held back', ab['Slots not sent']?.fig === String(Math.max(0, (O.totals?.waits || 0) - (O.waits || []).length)), JSON.stringify(ab['Slots not sent']));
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
    check('00, the heatmap first, then the hours and the weekdays, the tables, †', s.heads[1] === 'Every hour of the week'
      && s.heads.includes('Drivers the hour has run, and the drivers still to find') && s.heads[s.heads.length - 1] === '† What this page does not know', JSON.stringify(s.heads));
    const claim = await txtOf(page, '#view .cband .vdct');
    check('the verdict (its wording, which capacity_headline asserts) is 00\'s statement', s.vdctIn00 && /\d+ hours? of the week (is|are) short of people|covered for the forecast/.test(claim), claim.slice(0, 120));
    check('hours short is the hero, said out of 168', s.hero === 'Hours needing more people' && s.values['Hours needing more people'] === (+C.totals.cells_short).toLocaleString('en-US')
      && /of 168/.test(s.subs['Hours needing more people']), JSON.stringify([s.values['Hours needing more people'], s.subs['Hours needing more people']]));
    check('the rota is ABSENT with the true reason', /no roster is in any feed/.test(s.na['The rota'] || ''), JSON.stringify(s.na));
    const wk = await fills(page, '[data-panel="cap-week"]');
    check('the weekday columns are all hatched — every one a projection', wk.length === 7 && wk.every((b) => hatched(b.f)), JSON.stringify(wk.map((b) => b.f.slice(0, 6))));
    /* The columns are the verdict's driver-hours, split by weekday: the same
       short hours (driver_gap ≥ 0.5, not thin), so their heights are in the
       proportion those sums are, and together they are the verdict's figure. */
    const short = (c) => c.driver_gap != null && c.driver_gap >= 0.5 && !c.thin;
    const byD = [0, 1, 2, 3, 4, 5, 6].map((d) => C.cells.filter((c) => +c.dow === d && short(c)).reduce((a, c) => a + +c.driver_gap, 0));
    const vfig = await txtOf(page, '#view .cband .vdct-fig > b');
    const top = Math.max(...byD), hTop = Math.max(...wk.map((b) => b.h));
    check('…one column per weekday, each the verdict\'s short hours on that day, adding to its figure',
      wk.length === 7 && String(Math.ceil(byD.reduce((a, b) => a + b, 0))) === vfig.replace(/,/g, '')
      && wk.every((b, i) => Math.abs(b.h / hTop - byD[i] / top) < 0.05), JSON.stringify({ vfig, byD: byD.map((x) => +x.toFixed(1)), h: wk.map((b) => Math.round(b.h)) }));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    await ctx.close();
  }
  {
    /* Hours short by less than half a driver are not "short" (isShort), so
       the weekday columns leave them out, as the verdict does. */
    const small = (_q, real) => ({ ...real, cells: real.cells.map((c) => (c.driver_gap != null && c.driver_gap < 0.5 ? { ...c, driver_gap: 0.3, thin: false } : c)) });
    const { ctx, page, answer } = await open('arkiv', 'capacity', { fixtures: { '/api/capacity': small } });
    const C = answer('/api/capacity');
    const wk = await fills(page, '[data-panel="cap-week"]');
    const short = (c) => c.driver_gap != null && c.driver_gap >= 0.5 && !c.thin;
    const byD = [0, 1, 2, 3, 4, 5, 6].map((d) => C.cells.filter((c) => +c.dow === d && short(c)).reduce((a, c) => a + +c.driver_gap, 0));
    const top = Math.max(...byD), hTop = Math.max(...wk.map((b) => b.h));
    check('hours short by under half a driver stay out of the weekday columns, as they stay out of the verdict',
      wk.every((b, i) => Math.abs(b.h / hTop - byD[i] / top) < 0.05), JSON.stringify({ byD: byD.map((x) => +x.toFixed(1)), h: wk.map((b) => Math.round(b.h)) }));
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
    check('the tiles as a 00 band, trips in this slot the hero', s.hero === 'Trips in this slot' && s.values['Trips in this slot'] === (+S.headline.trips).toLocaleString('en-US'), JSON.stringify(s.values));
    const peers = await page.evaluate(() => { const p = [...document.querySelectorAll('#view .panel')].find((x) => /across the week/.test(x.querySelector('h3')?.textContent || ''));
      return p ? [...p.querySelectorAll('.hb')].map((h) => [h.querySelector('.k')?.textContent.trim(), h.querySelector('.v')?.textContent.trim()]) : []; });
    const want = S.peers.filter((r) => r.days).map((r) => (r.trips / r.days).toFixed(1).replace(/\.0$/, ''));
    check('the hour across the week is PER OCCURRENCE — trips over that weekday\'s days (the plan\'s fix)', peers.length === want.length
      && peers.every(([, v], i) => v === want[i]), JSON.stringify([peers, want]));
    const conc = await txtOf(page, '#view');
    const top = [...S.drivers].sort((a, b) => b.trips - a.trips)[0];
    check('the drivers table stays, and says who holds the most of the slot', !top || conc.includes(`The busiest person holds ${(+top.trips).toLocaleString('en-US')} of the slot`), '');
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
      && /CABMAN — 2 fixes, none carrying a speed: this tracker reports one only while the vehicle moves/.test(sp.text)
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

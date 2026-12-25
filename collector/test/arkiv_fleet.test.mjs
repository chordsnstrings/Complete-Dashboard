/* The page phase, section "Fleet and Sources" — each page under the contract.
   ═══════════════════════════════════════════════════════════════════════════
   docs/UI-REDESIGN-PLAN.md §4 (Fleet and Sources), the operator's rulings
   (§1) and the house principle. For every converted page: the contract's
   shape under the skin, its figures against the answers the page itself
   received, and its absences with their true reasons. ONLY=<page> narrows a
   run. (The checks that the old skin still built the old page went with the
   Classic screen, removed 2026-12-25, and test/arkiv_classic_frozen.test.mjs
   with them.)

   Synthetic data only: the mock, and fixtures built here. */
import { harness, shape } from './arkiv_pages.mjs';

const { check, start, open, done } = harness('Arkiv page phase — Fleet and Sources');
await start();
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !ONLY || ONLY.includes(k);

const txtOf = (page, sel) => page.evaluate((s) => {
  const n = document.querySelector(s);
  return n ? n.textContent.replace(/\s+/g, ' ').trim() : '';
}, sel);
const toned = (page) => page.evaluate(() => [...document.querySelectorAll('#view .kpis.glance > .kpi')]
  .filter((t) => /\bt-(good|warn|critical|serious|bad)\b/.test(t.className)).map((t) => t.className));
const vfig = (page) => txtOf(page, '#view .cband .vdct-fig > b');
const n = (v) => (+v || 0).toLocaleString('en-US');
const aedOf = (v) => `${Number(v) < 0 ? '−' : ''}AED ${Math.abs(Number(v)).toLocaleString('en-US',
  { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const bars = (page, key) => page.evaluate((k) => [...document.querySelectorAll(`[data-panel="${k}"] .hb`)].map((h) => ({
  k: h.querySelector('.k')?.textContent.trim(), v: h.querySelector('.v')?.textContent.trim(), fill: h.querySelector('.fill')?.getAttribute('style') || '' })), key);

/* ══ #vehicles ════════════════════════════════════════════════════════════ */
if (want('vehicles')) {
  console.log('\n#vehicles');
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  /* REWRITTEN 2026-12-25 with the page (vehicles.js). What it proves: one
     fleet size, one money (each car's share of the fleet's Net Revenue, and
     the parts add up to the fleet's), one rule for a silent tracker, a total
     under each table that is the sum of its rows, and the plates that are not
     cars in a panel of their own.
     PROVED BY REVERTING: with the tile summing the directory's old `payout`
     the money check fails; with carsOnly `cars = rows` the fleet size, the
     total row and the statement fail; with the km beside the bookings in one
     cell the one-value check fails. (The 24-hour rule for a silent tracker is
     proved in test/cohorts.test.mjs: no car of the mock tells the two apart.) */
  {
    const { ctx, page, answer } = await open('arkiv', 'vehicles');
    const s = await shape(page);
    const D = answer('/api/vehicles/directory') || [];
    const S = answer('/api/money/split/cars');
    const cars = D.filter((r) => r.vin); const inCars = new Set(cars.map((r) => r.plate));
    const net = S.rows.filter((r) => inCars.has(r.plate));
    const f2 = (v) => Math.round(v * 100) / 100;
    const tot = (rows, k) => f2(rows.reduce((a, r) => a + (+r[k] || 0), 0));
    const km = net.filter((r) => +r.net_revenue).reduce((a, r) => a + (+r.km || 0), 0);
    check('00: the fleet is the cars with a VIN, once', s.values['Cars in service'] === n(cars.length), JSON.stringify([s.values, cars.length]));
    check('the money tile is Net Revenue of those cars, from the split', s.values['Net Revenue'] === aedOf(tot(net, 'net_revenue')), JSON.stringify([s.values['Net Revenue'], tot(net, 'net_revenue')]));
    check('…and per booked km is that money over those cars’ own km', s.values['Net Revenue per booked km'] === aedOf(tot(net, 'net_revenue') / km), JSON.stringify([s.values['Net Revenue per booked km'], km]));
    const silent = cars.filter((r) => r.last_fix && r.fix_age_min >= 1440).length;
    check('Tracker silent over 24 h: Live fleet’s rule, with the rest of the late ones named', s.values['Tracker silent over 24 h'] === n(silent) && silent > 0
      && new RegExp(`${n(cars.filter((r) => r.last_fix && r.stale && !(r.fix_age_min >= 1440)).length)} more late today`).test(await txtOf(page, '#view .cband')), JSON.stringify([s.values['Tracker silent over 24 h'], silent, cars.map((r) => [r.stale, r.fix_age_min])]));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length, JSON.stringify(s.bare));
    const st = await page.evaluate(() => [...document.querySelectorAll('[data-panel="veh-money"] .stmt > *, [data-panel="veh-money"] .stmt tr')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
    const lineOf = (re) => { const t = st.find((x) => re.test(x)) || ''; const m = /([−-]?)AED ([\d,]+\.\d\d)/.exec(t); return m ? (m[1] ? -1 : 1) * Number(m[2].replace(/,/g, '')) : null; };
    const parts = [/^Net Revenue of the cars in service/, /^On plates with no VIN/, /^Revenue not linked to a car/].map(lineOf);
    const all = st.map((t) => /^Net Revenue ?AED ([\d,]+\.\d\d)/.exec(t)?.[1]).find(Boolean);
    check('the statement: the cars, the plates with no VIN and what is on no car add up to the fleet’s Net Revenue, to the fils',
      parts.every((v) => v != null) && f2(parts.reduce((a, v) => a + v, 0)) === f2(S.fleet.net_revenue) && all === f2(S.fleet.net_revenue).toLocaleString('en-US', { minimumFractionDigits: 2 }), JSON.stringify([parts, all, S.fleet.net_revenue]));
    /* The line's own note: Gross Revenue less commission plus tips and tolls is
       the line. Proved by adding vat_on_commission to the commission again. */
    const said = [...(st.filter((x) => /^Net Revenue of the cars in service/.test(x)).sort((x, y) => x.length - y.length)[0] || '').matchAll(/AED ([\d,]+\.\d\d)/g)].map((m) => Number(m[1].replace(/,/g, '')));
    check('…the first line says its parts, and they add up to it to the fils', said.length === 4 && f2(said[1] - said[2] + said[3]) === said[0]
      && tot(net, 'vat_on_commission') !== 0, JSON.stringify([said, tot(net, 'vat_on_commission')]));
    check('…a cost with no record is a dash with its reason, and Gross Profit is not shown while one is missing',
      st.some((t) => /^Less driver pay ?—.{10,}/.test(t)) && st.some((t) => /^Gross Profit of the cars ?—.*not shown until every cost/.test(t)), JSON.stringify(st.slice(-6)));
    const table = () => page.evaluate(() => { const t = document.querySelector('[data-panel="veh-list"] table');
      return { heads: [...t.querySelectorAll('thead th')].map((h) => h.textContent.replace(/[↑↓]/g, '').trim()),
        rows: [...t.querySelectorAll('tbody tr')].map((r) => [...r.cells].map((c) => c.textContent.replace(/\s+/g, ' ').trim())),
        foot: [...(t.querySelector('tfoot tr')?.cells || [])].map((c) => c.textContent.replace(/\s+/g, ' ').trim()) }; });
    const colSum = (t, h) => { const i = t.heads.indexOf(h); return [f2(t.rows.reduce((a, r) => a + (Number(r[i].replace(/[,−%]/g, (c) => (c === '−' ? '-' : ''))) || 0), 0)), Number((t.foot[i] || '').replace(/,/g, ''))]; };
    const rev = await table();
    check('Every car in service: a row per car, and the total row is the sum of the rows', rev.rows.length === cars.length
      && ['Trips', 'Booked km', 'Net Revenue (AED)', 'Gross Revenue (AED)', 'Charging cost (AED)'].every((h) => { const [a, b] = colSum(rev, h); return Number.isFinite(b) && Math.abs(a - b) < (h === 'Booked km' ? rev.rows.length : 0.005); }),
      JSON.stringify([rev.heads, rev.foot]));
    check('…and its total is the tile’s figure', `AED ${rev.foot[rev.heads.indexOf('Net Revenue (AED)')]}` === s.values['Net Revenue'], JSON.stringify(rev.foot));
    await page.click('[data-panel="veh-list"] .chip[data-v="use"]'); const use = await table();
    await page.click('[data-panel="veh-list"] .chip[data-v="compliance"]'); const comp = await table();
    check('three views of at most ten columns, in the place of one table of twenty', [rev, use, comp].every((t) => t.heads.length <= 10 && t.rows.length === cars.length)
      && use.heads.includes('Days in use') && use.heads.includes('Tracked km') && comp.heads.includes('Safety alerts per 100 km') && comp.heads.includes('VIN'), JSON.stringify([use.heads, comp.heads]));
    check('one value in a cell: no cell in the Use view holds two numbers', use.rows.every((r) => r.slice(1).every((c) => /^(—|-?[\d,.]+%?)$/.test(c))), JSON.stringify(use.rows[0]));
    const chosen = await page.evaluate(() => [...document.querySelectorAll('[data-panel="veh-list"] .chip')].map((b) => [b.textContent, b.getAttribute('aria-pressed')]));
    check('the view that is open is marked for a screen reader, not by colour alone', JSON.stringify(chosen) === JSON.stringify([['Revenue', 'false'], ['Use', 'false'], ['Compliance', 'true']]), JSON.stringify(chosen));
    const H = s.heads;
    check('order: 00, money and documents, per km, the table, idle time, the night, use, products, clean-up, †',
      JSON.stringify(H.slice(1)) === JSON.stringify(['Revenue and running cost of the cars', 'Documents due', 'Booked km against Net Revenue', 'Net Revenue per booked km: the twelve lowest cars', 'Every car in service',
        'Idle time between drivers', 'Where cars spent the night', 'Bookings per car', 'Booked against tracked distance', 'Trips by Uber product, per car', 'Register clean-up', H.at(-1)]) && /^† /.test(H.at(-1)), JSON.stringify(H));
    const due = await page.evaluate(() => [...document.querySelectorAll('[data-panel="veh-docs"] tbody tr')].map((r) => [...r.cells].map((c) => c.textContent.replace(/\s+/g, ' ').trim())));
    check('Documents due names the car, the document and the date, for as many cars as the tile counts',
      n(new Set(due.map((r) => r[0])).size) === s.values['Documents due'] && due.every((r) => r[1] && /\d{4}/.test(r[2]) && /expired|day/i.test(r[3])), JSON.stringify(due));
    const dots = await page.evaluate(() => [document.querySelectorAll('[data-panel="veh-scatter"] svg').length, document.querySelectorAll('[data-panel="veh-scatter"] svg circle.sc-dot').length, !!document.querySelector('[data-panel="veh-scatter"] svg .sc-ref')]);
    check('one chart of booked km against Net Revenue, a dot per car, with the fleet’s own line', dots[0] === 1 && dots[1] === net.filter((r) => +r.net_revenue && +r.km > 0).length && dots[2], JSON.stringify(dots));
    const per = await bars(page, 'veh-perkm');
    const want = net.filter((r) => +r.net_revenue && +r.km >= 100).map((r) => f2(+r.net_revenue / +r.km)).sort((a, b) => a - b).slice(0, 12);
    check('per booked km: the lowest twelve over 100 km, ascending, in the job token', per.length === want.length && want.length > 0
      && per.every((b, i) => b.v === aedOf(want[i]) && /--mk-fill/.test(b.fill)), JSON.stringify([per.slice(0, 3), want.slice(0, 3)]));
    const bt = await page.evaluate(() => ({ dots: document.querySelectorAll('[data-panel="veh-booked"] svg circle.sc-dot').length, ref: !!document.querySelector('[data-panel="veh-booked"] svg .sc-ref') }));
    check('booked against tracked: a dot per car with both, and the line where they agree', bt.ref && bt.dots === cars.filter((r) => +r.km > 0 && +r.telematics_km > 0).length, JSON.stringify(bt));
    const ho = await page.evaluate(() => [...document.querySelectorAll('[data-panel="veh-handover"] thead th')].map((h) => h.textContent.trim()));
    check('idle time: the longest gap and when it started are two columns', ho.includes('Longest gap (h)') && ho.includes('Longest gap started'), JSON.stringify(ho));
    const cl = await txtOf(page, '[data-panel="veh-register"]');
    check('Register clean-up lists the plates that are no car, by name, and says what to do', D.filter((r) => !r.vin).every((r) => cl.includes(r.plate))
      && new RegExp(`${D.length} plates on the register: ${cars.length} cars in service, ${D.length - cars.length} not counted`).test(cl) && /Add the VIN on a platform/.test(cl), cl.slice(0, 400));
    const words = await txtOf(page, '#view');
    check('no retired word is left on the page', !/payout|Set aside|gone quiet|no money|tier\b|Moved, no/i.test(words), (/.{30}(payout|Set aside|gone quiet|no money|tier\b|Moved, no).{30}/i.exec(words) || [''])[0]);
    await ctx.close();
  }
  {
    /* The split does not answer (made up): every money figure is absent with
       that reason, and nothing falls back to another basis. */
    const { ctx, page } = await open('arkiv', 'vehicles', { fixtures: { '/api/money/split/cars': () => ({ fleet: { net_revenue: null }, not_placed: { parts: [] }, rows: [] }) } });
    const s = await shape(page);
    const cell = await page.evaluate(() => { const t = document.querySelector('[data-panel="veh-list"] table'); const i = [...t.querySelectorAll('thead th')].findIndex((h) => /^Net Revenue/.test(h.textContent));
      return [...t.querySelectorAll('tbody tr')].map((r) => [r.cells[i].textContent.trim(), r.cells[i].querySelector('[title]')?.title || '']); });
    check('a car with no revenue is a dash with why, never AED 0.00', cell.length > 0 && cell.every(([v, w]) => v === '—' && w === 'no paid trip on this car in these dates'), JSON.stringify(cell.slice(0, 2)));
    check('…and per booked km is absent with its reason', s.values['Net Revenue per booked km'] == null || !/AED/.test(s.values['Net Revenue per booked km']), JSON.stringify(s.values));
    await ctx.close();
  }
  {
    /* A car with neither a booking nor a journey (made up): the tile counts it
       and the † band carries the same count, of the cars in service. */
    const still = (q, real) => (real || []).map((r, i) => (i === 1 ? { ...r, trips: 0, telematics_journeys: 0, cab_days_moved: 0 } : r));
    const { ctx, page, answer } = await open('arkiv', 'vehicles', { fixtures: { '/api/vehicles/directory': still } });
    const s = await shape(page);
    const cars = (answer('/api/vehicles/directory') || []).filter((r) => r.vin);
    const k = cars.filter((r) => !r.trips && !r.telematics_journeys && !r.cab_days_moved).length;
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('a car that never moved: the tile and the † cell carry the same count', k > 0 && s.values['Never moved'] === n(k)
      && ab['Cars that never moved']?.fig === `${n(k)} of ${n(cars.length)}`, JSON.stringify([k, s.values['Never moved'], ab['Cars that never moved']]));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'vehicles', { width: 390 });
    check('#vehicles at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #vehicle/overview ════════════════════════════════════════════════════ */
/* REWRITTEN 2026-12-25 with the page (MASTER-PLAN Stage 7; audit of the day,
   vehicle 1 to 12). What it proves: the car's money is its own statement, from
   Gross Revenue to Car Profit, and the band repeats it; a Car Profit is never
   shown while a line is missing; how it is held, its papers and its history are
   on the page; and every block the page had is still there.
   PROVED BY REVERTING (run 2026-12-25): with the hero put back to k.accounted
   the first money check fails; with utilAbsent's long sentence back the
   Utilization check fails; with silenceBanner's one-day rule taken out the
   banner checks fail; with carType left out of vovChannels the plain-names
   check fails. */
if (want('vehicle-overview')) {
  console.log('\n#vehicle/overview');
  const H = 'vehicle/L45235';
  {
    const { ctx, page, answer } = await open('arkiv', H);
    const s = await shape(page);
    const k = answer('/api/vehicle/kpis') || {};
    const F = answer('/api/kpis') || {};
    const st = answer('/api/cars/statement'); const f = answer('/api/cars/file'); const tg = answer('/api/target/car');
    const line = (key) => st.car.lines.find((l) => l.key === key);
    const rows = await page.evaluate(() => [...document.querySelectorAll('#view .cband .kpis.glance')]
      .map((g) => [...g.querySelectorAll(':scope > .kpi .l')].map((l) => l.textContent.trim())));
    check('00 in two rows of five: money and what it did, then papers, target, idle days, completion, utilization', JSON.stringify(rows) === JSON.stringify([
      ['Car Profit', 'Bookings', 'Distance', 'Revenue per km', 'Harsh events per 100 km'], ['Next paper due', 'Target attainment, last 7 days', 'Idle days', 'Completion', 'Utilization']]), JSON.stringify(rows));
    check('the hero is the statement\'s own Car Profit, exact', s.hero === 'Car Profit' && s.values['Car Profit'] === aedOf(line('profit').value)
      && (await page.evaluate(() => document.querySelectorAll('#view .cband .kpi.is-hero').length)) === 1, JSON.stringify([s.values['Car Profit'], line('profit').value]));
    check('Bookings and Distance are the endpoint\'s', s.values.Bookings === n(k.trips) && s.values.Distance === `${n(k.km)} km`, JSON.stringify([s.values.Bookings, s.values.Distance, k.trips, k.km]));
    const d = await txtOf(page, '#view .cband .kpi:nth-child(4) .t-d');
    check('Revenue per km, set against the fleet\'s own rate as a worded gap', s.values['Revenue per km'] === aedOf(k.revenue_per_km)
      && (F.revenue_per_km == null || d.includes(`against the fleet's ${aedOf(F.revenue_per_km)}`)), JSON.stringify([s.values['Revenue per km'], d, F.revenue_per_km]));
    check('Target attainment is the Target page\'s own share', s.values['Target attainment, last 7 days'] === `${(+tg.totals.pct).toFixed(1)}%`, JSON.stringify([s.values['Target attainment, last 7 days'], tg.totals.pct]));
    const idle = await page.evaluate(() => [...document.querySelectorAll('#view .cband .kpi')].find((x) => x.querySelector('.l')?.textContent.trim() === 'Idle days')?.textContent || '');
    const seen = (answer('/api/vehicle/daily') || []).filter((x) => +x.fixes > 0).length;
    check('Idle days say how many days the tracker reported', idle.includes(`on the ${seen} days the tracker reported`), idle.slice(0, 160));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const want = ['At a glance', 'What this car made', 'Ownership and finance', 'Papers', 'History', 'Use and targets', 'Gross Revenue by day', 'Drivers of this car', 'Bookings by day', 'What the tracker saw',
      'By platform', 'How riders paid', 'Journeys vs bookings', 'When it works', 'Harsh driving, by kind', 'Harsh driving, by driver'];
    check('order: glance, statement, ownership, papers, history, then its use and every block the page had',
      JSON.stringify(s.heads.slice(0, want.length)) === JSON.stringify(want) && /^† /.test(s.heads.at(-1)), JSON.stringify(s.heads));

    const table = await page.evaluate(() => [...document.querySelectorAll('[data-panel="veh-statement"] table tr')].map((tr) => [...tr.children].slice(0, 2).map((c) => c.textContent.trim())));
    const by = Object.fromEntries(table);
    const r = st.car.revenue;
    check('the statement opens with Gross Revenue and Platform Commission, down to Net Revenue', by['Gross Revenue'] === aedOf(r.gross) && by['Platform Commission'] === aedOf(r.fee) && by['Net Revenue'] === aedOf(line('net').value), JSON.stringify(table.slice(0, 7)));
    const money = (t) => { const m = /^([−-]?)AED ([\d,.]+)$/.exec(t || ''); return m ? (m[1] ? -1 : 1) * Math.round(+m[2].replace(/,/g, '') * 100) : null; };
    const upTo = (label) => table.findIndex((x) => x[0] === label);
    const adds = (a, z) => table.slice(a, z).reduce((x, y) => x + money(y[1]), 0);
    check('…and its printed lines add up: to Net Revenue, to Car Gross Profit, to Car Profit', adds(0, upTo('Net Revenue')) === money(by['Net Revenue'])
      && adds(upTo('Net Revenue'), upTo('Car Gross Profit')) === money(by['Car Gross Profit']) && adds(upTo('Car Gross Profit'), upTo('Car Profit')) === money(by['Car Profit']), JSON.stringify(table));
    const papers = await page.evaluate(() => [...document.querySelectorAll('[data-panel="veh-papers"] tbody tr')].map((tr) => tr.textContent.replace(/\s+/g, ' ').trim()));
    check('the three papers a car needs are named, one nobody recorded says so', papers.length >= 3 && ['Registration', 'Insurance', 'RTA permit'].every((x) => papers.some((y) => y.startsWith(x)))
      && Object.values(f.papers.papers).every((x) => x.state !== 'none' || papers.some((y) => y.startsWith(x.label) && /not recorded in FleetMirror/.test(y))), JSON.stringify(papers));
    const hist = await page.evaluate(() => document.querySelectorAll('[data-panel="veh-history"] tbody tr').length);
    check('one history, and the whole file to download', hist === Math.min(8, f.history.length) && /car-file\.xlsx\?plate=L45235/.test(await page.evaluate(() => document.querySelector('[data-panel="veh-history"] a.btn')?.getAttribute('href') || '')), String(hist));
    const grossTxt = await txtOf(page, '[data-panel="veh-earned"]');
    const sum2 = Math.round(st.car.by_day.reduce((a, x) => a + x.gross * 100, 0)) / 100;
    check('Gross Revenue by day is the statement\'s days, and its caption is their sum', grossTxt.includes(`${aedOf(sum2)} Gross Revenue`), grossTxt.slice(-260));

    const dd = answer('/api/vehicle/drivers-detail') || { totals: [] };
    const who = await bars(page, 'veh-who');
    check('drivers of this car: a bar per driver (eight at most), with the total in words', who.length === Math.min(8, dd.totals.length) && who.every((b) => /--mk-fill/.test(b.fill))
      && (await txtOf(page, '[data-panel="veh-who"]')).includes(`${n(dd.totals.reduce((a, t) => a + (+t.trips || 0), 0))} bookings`), JSON.stringify(who.slice(0, 2)));
    const mix = answer('/api/vehicle/mix') || {};
    const ch = await bars(page, 'veh-chan');
    const booked = (mix.platform || []).filter((x) => +x.bookings > 0);
    check('by platform: bookings on each platform with a booking, in the platform\'s own color', ch.length === booked.length
      && ch.every((b) => /--c-/.test(b.fill)), JSON.stringify(ch));
    const mv = answer('/api/vehicle/movement') || {};
    const vb = await bars(page, 'veh-verdicts');
    const vt = await txtOf(page, '[data-panel="veh-verdicts"]');
    check('journeys vs bookings: a bar per outcome in plain words, with a total', vb.length === (mv.by_verdict || []).length && vb.some((b) => b.k === 'Matched to a booking') && !vb.some((b) => /^(authorized|stationary|partial|unverifiable|sensor suspect)$/.test(b.k))
      && vt.includes(`${n(mv.by_verdict.reduce((a, x) => a + (+x.n || 0), 0))} journeys`), JSON.stringify([vb.map((b) => b.k), vt.slice(-260)]));
    check('…and the two records of journeys are told apart in one line', /FMS files journeys of its own/.test(vt) && /separate records/.test(vt), vt.slice(-260));
    const sf = answer('/api/vehicle/safety') || {};
    const kinds = await bars(page, 'veh-kinds');
    check('harsh driving by kind: driving kinds in the alert feed\'s identity, the tracker\'s own faults in ink', kinds.length === (sf.by_type || []).length
      && kinds.every((b) => (/tracker fault/.test(b.k) ? /--ink/.test(b.fill) : /--c-fms|--mk-fill/.test(b.fill))), JSON.stringify(kinds.slice(0, 3)));
    const pp = await bars(page, 'veh-persons');
    const rated = (sf.by_driver || []).filter((x) => x.per_100km != null && x.driver_ext_id && +(x.booked_km ?? x.km) >= 200)
      .sort((x, y) => +y.per_100km - +x.per_100km);
    check('harsh driving by driver: rated over 200 booked km, worst first', pp.length === rated.length && pp.every((b, i) => b.k === rated[i].driver_name), JSON.stringify([pp.map((b) => b.k), rated.map((x) => x.driver_name)]));
    const hrs = await page.evaluate(() => !!document.querySelector('[data-panel="veh-hours"] svg'));
    check('when it works: the hours the tab already fetched, drawn', hrs || !(mix.hours || []).length);
    const chg = await txtOf(page, '[data-panel="veh-charging"]'); const pd = answer('/api/charging/vehicle');
    check('charging: how a charge was matched is a line, not a headline tile', chg.includes(`Matched to this car: by the nearest booking ${n(pd.basis.nearest_trip)}`) && !/By its own plate/.test(chg), chg.slice(0, 400));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† how many people the drivers are, through the register', !k.drivers || ab['Whether its drivers are that many people']?.fig === `${n(k.drivers)} counted`, JSON.stringify(s.abs));
    const left = await page.evaluate(() => document.querySelector('#view').innerText);
    check('no retired money name is left on the page', !/Net earnings|Attributed pay|Measured fares|Fare per priced km/.test(left), (left.match(/Net earnings|Attributed pay|Measured fares|Fare per priced km/) || []).join());
    await ctx.close();
  }
  {
    /* A car whose statement is not whole (synthetic): no Car Profit anywhere,
       Net Revenue leads, each missing line says why, and what is known so far
       is named as not the profit. And no tracker report on hours. */
    const part = (q, real) => ({ ...real, car: { ...real.car, lines: real.car.lines.map((l) => (['driver_pay', 'gross_profit', 'insurance', 'profit'].includes(l.key)
      ? { ...l, value: null, state: 'absent', absent_reason: l.key === 'insurance' ? 'insurance for December 2026 is not in the cost book' : 'not worked out yet' } : l)),
    so_far: { value: 4000, less: ['Charging', 'Salik'], missing: ['Its share of driver pay', 'Insurance'] } } });
    const noFeed = (q, real) => ({ ...real, utilisation: null, hours_online: null, hours_on_trip: null, earnings_per_hour: null, trips_per_online_hour: null, utilisation_feed: false });
    const cut = (q, real) => ({ ...real, by_verdict: [...(real?.by_verdict || []).filter((r) => r.verdict !== 'partial'), { verdict: 'partial', n: 2, km: 5, minutes: 30 }] });
    /* The tracker's journeys in the mix, as production sends them, and the
       hotel's own codes. */
    const codes = (q, real) => ({ ...real,
      product: [{ label: 'drop_off', n: 30, bookings: 30, revenue: 900 }, { label: 'pick_and_drop', n: 5, bookings: 5, revenue: 300 }, { label: 'unknown', n: 263, bookings: 0, revenue: null }],
      payment: [{ label: 'pos-driver', n: 20, bookings: 20, revenue: 700 }, { label: 'room-charge', n: 10, bookings: 10, revenue: 500 }, { label: 'foc-complimentary', n: 5, bookings: 5, revenue: null }, { label: 'unknown', n: 263, bookings: 0, revenue: null }],
      platform: [...real.platform, { label: 'fms', n: 263, bookings: 0, revenue: null }] });
    const short = (q, real) => ({ ...real, by_driver: [...(real.by_driver || []), { driver_name: 'Short Distance Driver', driver_ext_id: 'drv-short', n: 3, per_100km: 287.7, booked_km: 57 }] });
    const quiet = (q, real) => ({ ...real, telemetry: { ...real.telemetry, stale: true, tracker_state: 'quiet', last_fix: new Date(Date.now() - 13.2 * 864e5).toISOString() } });
    const { ctx, page, answer } = await open('arkiv', H, { fixtures: { '/api/cars/statement': part, '/api/vehicle/kpis': noFeed, '/api/vehicle/movement': cut, '/api/vehicle/mix': codes, '/api/vehicle/safety': short, '/api/vehicle/profile': quiet } });
    const s = await shape(page);
    const net = answer('/api/cars/statement').car.lines.find((l) => l.key === 'net').value;
    check('a line missing: Net Revenue leads and no Car Profit is printed', s.hero === 'Net Revenue' && s.values['Net Revenue'] === aedOf(net) && !('Car Profit' in s.values), JSON.stringify([s.hero, s.values]));
    const stt = await txtOf(page, '[data-panel="veh-statement"]');
    check('…the missing lines say why, and what is left so far is not called a profit', /Insurance for December 2026 is not in the cost book/.test(stt) && stt.includes(`So far ${aedOf(4000)}`) && /That is not its profit/.test(stt), stt.slice(-420));
    check('Utilization absent in one short reason: no source reports a car\'s online hours', s.na.Utilization === 'no source reports a car’s online hours', JSON.stringify(s.na));
    const banner = await page.evaluate(() => document.querySelector('#view .note.err, #view .note')?.textContent || '');
    check('thirteen days of tracker silence is a banner on top, and says what stops', /^No tracker signal since /.test(banner) && /\(13 days\)/.test(banner) && /bookings and money do not/.test(banner), banner);
    const chanTxt = await txtOf(page, '[data-panel="veh-chan"]'); const paidTxt = await txtOf(page, '[data-panel="veh-paid"]');
    const ch = await bars(page, 'veh-chan');
    check('the tracker\'s 263 journeys are named in words, never a platform, a kind or a payment', !/\bunknown\b|263/i.test(paidTxt) && /263 journeys the tracker filed are not bookings/.test(chanTxt) && !ch.some((b) => /FMS/i.test(b.k)), JSON.stringify([ch.map((b) => b.k), chanTxt.slice(0, 200)]));
    check('the hotel\'s codes are plain names, with the money beside the share', /Drop-off/.test(chanTxt) && /Pick-up and drop-off/.test(chanTxt) && /Card machine/.test(paidTxt) && /Charged to the room/.test(paidTxt) && /Complimentary/.test(paidTxt)
      && !/drop_off|pick_and_drop|pos-driver|room-charge|foc-/.test(chanTxt + paidTxt) && paidTxt.includes(aedOf(700)), paidTxt.slice(0, 300));
    const pp = await bars(page, 'veh-persons'); const ppTxt = await txtOf(page, '[data-panel="veh-persons"]');
    check('a rate over 57 km is never drawn; the people under the floor are counted in words', !pp.some((b) => b.k === 'Short Distance Driver')
      && /under 200 booked km on this car (is|are) not rated/.test(ppTxt), JSON.stringify([pp.map((b) => b.k), ppTxt.slice(-120)]));
    const all = answer('/api/vehicle/movement').by_verdict.reduce((a, r) => a + (+r.n || 0), 0);
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('† journeys the tracker lost: the count of every journey', ab['Journeys cut by a gap in the tracker']?.fig === `2 of ${n(all)}`, JSON.stringify(ab['Journeys cut by a gap in the tracker']));
    await ctx.close();
  }
  {
    /* A plate our car list never had: the page still opens, and each block says
       there is no file instead of an error. */
    const { ctx, page } = await open('arkiv', 'vehicle/T90909');
    const t = await txtOf(page, '#view');
    check('a plate not on our list of cars: no file, said plainly, no error', /not on our list of cars, so it has no statement/i.test(t) && /not on our list of cars, so it has no file/i.test(t) && !/404|not_found/.test(t), t.slice(0, 200));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', H, { width: 390 });
    check('#vehicle/overview at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #vehicle/drivers ═════════════════════════════════════════════════════ */
if (want('vehicle-drivers')) {
  console.log('\n#vehicle/drivers');
  const H = 'vehicle/L45235/drivers';
  const cells = (page) => page.evaluate(() => [...document.querySelectorAll('#view .panel')].map((p) => {
    const hs = [...p.querySelectorAll('thead th')].map((h) => h.textContent.replace(/[↑↓]/g, '').trim());
    const rows = [...p.querySelectorAll('tbody tr')];
    const col = (name) => { const i = hs.findIndex((h) => h.startsWith(name)); return i < 0 ? [] : rows.map((tr) => tr.children[i]); };
    return { h: p.querySelector('h3')?.textContent || '', heads: hs, n: rows.length,
      plat: col('Platform').map((c) => ({ chip: !!c?.querySelector('.pchip .sw, .pchip [class*="sw"]'), txt: c?.textContent.trim(), coloured: !!c?.querySelector('[style*="color"]') })),
      acc: col('Accounts').map((c) => ({ chip: !!c?.querySelector('.pchip'), txt: c?.textContent.trim() })),
      trips: col('Bookings').map((c) => c?.textContent.trim()), drv: col('Driver').map((c) => c?.querySelector('a')?.getAttribute('href') || '') };
  }));
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', H);
    const dd = answer('/api/vehicle/drivers-detail');
    const c = await cells(page);
    const tot = c.find((p) => p.h === 'Drivers of this car');
    const days = c.find((p) => p.h === 'Who had it, day by day');
    check('both custody tables kept, every column', JSON.stringify(tot?.heads) === JSON.stringify(['Driver', 'Accounts', 'Days', 'Days as main driver', 'Bookings', 'Km', 'Fares', 'From and to'])
      && JSON.stringify(days?.heads) === JSON.stringify(['Day', 'Driver', 'Platform', 'Bookings', 'Km', 'First', 'Last', 'Main driver that day']), JSON.stringify([tot?.heads, days?.heads]));
    check('every person and (up to 120) every day, a row each', tot.n === dd.totals.length && days.n === Math.min(120, dd.days.length), JSON.stringify([tot.n, dd.totals.length, days.n, dd.days.length]));
    const tr = tot.trips.map((x) => +x.replace(/,/g, ''));
    check('trips descending by default, every name a driver link', tr.every((v, i) => !i || tr[i - 1] >= v) && tot.drv.every((h) => /#driver\//.test(h)), JSON.stringify([tr, tot.drv.slice(0, 2)]));
    check('a platform is a channel swatch beside an ink label, never coloured text', days.plat.length > 0 && days.plat.every((x) => x.chip && !x.coloured), JSON.stringify(days.plat.slice(0, 2)));
    check('the accounts column names its platforms the same way', tot.acc.every((x) => x.chip || x.txt === '1'), JSON.stringify(tot.acc.slice(0, 2)));
    const s = await shape(page);
    check('the colophon names the window and the people', /driver/.test(s.colophon), s.colophon);
    const rule = await page.evaluate(() => [[...document.querySelectorAll('#view th')].find((h) => /Main driver that day/.test(h.textContent))?.title || '', document.querySelector('#view').textContent]);
    check('the main driver\'s rule is in the header\'s hover and in words below', /most bookings in this car that day/.test(rule[0]) && /the driver with the most bookings in this car that day/.test(rule[1]), rule[0]);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', H, { width: 390 });
    check('#vehicle/drivers at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #vehicle/movement ════════════════════════════════════════════════════ */
if (want('vehicle-movement')) {
  console.log('\n#vehicle/movement');
  const H = 'vehicle/L45235/movement';
  const look = (page) => page.evaluate(() => {
    const P = (h) => [...document.querySelectorAll('#view .panel')].find((p) => (p.querySelector('h3')?.textContent || '').startsWith(h));
    const verd = P('Journeys vs bookings');
    const seg = P('Movement periods');
    const hs = seg ? [...seg.querySelectorAll('thead th')].map((h) => h.textContent.replace(/[↑↓]/g, '').trim()) : [];
    const vi = hs.indexOf('Matched to');
    const vcells = seg ? [...seg.querySelectorAll('tbody tr')].map((tr) => tr.children[vi]).filter(Boolean) : [];
    return {
      heads: [...document.querySelectorAll('#view .panel h3')].map((h) => h.textContent.trim()),
      map: !!document.querySelector('#view .leaflet-container, #view [data-map], #view .map'),
      picker: !!document.querySelector('#view select'),
      fills: verd ? [...verd.querySelectorAll('.hb .fill')].map((f) => f.getAttribute('style') || '') : [],
      verdicts: vcells.map((c) => ({ t: c.textContent.trim(), toned: !!c.querySelector('.pill.ok, .pill.warn, .pill.bad'), neg: /--sem-neg/.test(c.innerHTML) })),
      tonedAnywhere: [...document.querySelectorAll('#view tbody .pill.ok, #view tbody .pill.warn, #view tbody .pill.bad, #view tbody .tag.ok, #view tbody .tag.warn')].length,
      dayTiles: [...document.querySelectorAll('#view .kpis > .kpi')].map((k) => ({ l: k.querySelector('.l')?.textContent.trim(), na: k.querySelector('.t-na')?.textContent.trim() || null,
        v: k.querySelector('.n')?.textContent.trim(), toned: /\bt-(good|warn|critical|bad)\b/.test(k.className) })),
    };
  });
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', H);
    const r = await look(page);
    const mv = answer('/api/vehicle/movement');
    check('the whole tab kept: map, day picker, the verdict bars and all three tables', r.map && r.picker
      && ['Where it went', 'Journeys vs bookings (all the dates above)', 'Where it parks (whole window)', 'Movement periods (whole window)', 'Most recent fixes'].every((h) => r.heads.includes(h)), JSON.stringify(r.heads));
    check('verdict bars in the job token — a verdict is not a channel', r.fills.length === (mv.by_verdict || []).length && r.fills.every((f) => /--mk-fill/.test(f)), JSON.stringify(r.fills.slice(0, 2)));
    check('a verdict is an outline chip; only "unauthorized" keeps the negative colour, as text', r.verdicts.length > 0 && r.verdicts.every((v) => !v.toned && (v.t === 'Unauthorized') === v.neg), JSON.stringify(r.verdicts.slice(0, 4)));
    check('no toned chip in any table on the tab', r.tonedAnywhere === 0, String(r.tonedAnywhere));
    check('the four day tiles, untoned', r.dayTiles.length === 4 && r.dayTiles.every((t) => !t.toned), JSON.stringify(r.dayTiles));
    await ctx.close();
  }
  {
    /* A day no fix carried a seat reading on, with no custody record
       (synthetic): both tiles absent with the true reason, never a dash. */
    const blind = (q, real) => ({ ...real, occupancy_reported: false, occupied_km: null, driver: null, driver_id: null, driver_trips: null });
    const { ctx, page } = await open('arkiv', H, { fixtures: { '/api/map/journey': blind } });
    const r = await look(page);
    const t = Object.fromEntries(r.dayTiles.map((x) => [x.l, x]));
    check('with passenger: absent — no fix that day carried a seat reading', /no fix this day carried a seat reading/.test(t['With passenger']?.na || ''), JSON.stringify(t['With passenger']));
    check('driver: absent — no custody record names anybody that day', /no custody record names who held the car that day/.test(t.Driver?.na || ''), JSON.stringify(t.Driver));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', H, { width: 390 });
    check('#vehicle/movement at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #vehicle/earnings ════════════════════════════════════════════════════ */
/* The tab was merged into the Overview (audit of 2026-12-25, vehicle 1). Its
   old address opens the Overview with "The money in detail" open, and every
   tile, table and chart it had is in there. */
if (want('vehicle-earnings')) {
  console.log('\n#vehicle/earnings');
  const H = 'vehicle/L45235/earnings';
  const inside = (page) => page.evaluate(() => { const f = document.querySelector('[data-panel="veh-money"]'); const g = (sel) => [...(f?.querySelectorAll(sel) || [])];
    return { open: !!f?.open, tab: document.querySelector('#view .tabs .on, #view [role="tab"][aria-selected="true"]')?.textContent.trim() || '', heads: g('h3').map((h) => h.textContent.trim()),
      tiles: Object.fromEntries(g('.kpi').map((k) => [k.querySelector('.l')?.textContent.trim(), [k.querySelector('.n')?.textContent.trim() || null, k.querySelector('.t-na')?.textContent.trim() || null]])),
      toned: g('.kpi').filter((k) => /\bt-(good|warn|critical|bad)\b/.test(k.className)).length, chips: g('tbody .pchip .sw').length, pills: g('tbody .pill').map((p) => p.className),
      charts: g('[data-panel="veh-money-day"] svg').filter((x) => x.querySelector('path, rect')).map((x) => /--mk-fill/.test(x.outerHTML)), text: f?.textContent || '' }; });
  {
    const { ctx, page, answer } = await open('arkiv', H);
    const r = await inside(page);
    const e = answer('/api/vehicle/earnings');
    check('the old address opens the Overview with the money in detail open', r.open && /What this car made/.test(await txtOf(page, '#view')), JSON.stringify([r.open, r.tab]));
    check('its four figures are kept, exact', r.tiles['Share of driver payouts']?.[0] === aedOf(e.totals.attributed)
      && r.tiles.Fares?.[0] === aedOf(e.totals.fares) && r.tiles['Drivers paid']?.[0] === n(e.attributed.length) && 'Bookings with a fare' in r.tiles, JSON.stringify(r.tiles));
    check('no tile wears a tone; a platform is a swatch and an ink label; the split chip carries no tone', r.toned === 0 && r.chips === e.by_platform.length + e.attributed.length
      && r.pills.every((p) => !/\b(ok|warn|bad)\b/.test(p)), JSON.stringify([r.toned, r.chips, r.pills]));
    check('both day series in the job token, still two charts', r.charts.length >= 2 && r.charts.every(Boolean), JSON.stringify(r.charts));
    check('both tables and the payout-period words kept', r.heads.includes('Fares and payouts, by platform') && r.heads.includes('Share of driver payouts, by driver') && /payout period/.test(r.text), JSON.stringify(r.heads));
    await ctx.close();
  }
  {
    /* Nothing to attribute and nothing priced (synthetic): "AED 0.00" is not
       a measurement — both tiles absent with the reason. */
    const none = (q, real) => ({ ...real, attributed: [], totals: { ...real.totals, attributed: 0, fares: 0, priced_bookings: 0, fare_coverage_pct: null } });
    const { ctx, page } = await open('arkiv', H, { fixtures: { '/api/vehicle/earnings': none } });
    const r = await inside(page);
    check('share of payouts absent: no payout overlaps this car, never AED 0.00', /no driver payout overlaps this car/.test(r.tiles['Share of driver payouts']?.[1] || ''), JSON.stringify(r.tiles));
    check('fares absent: none of its bookings reports a fare', /none of its [\d,]+ bookings? reports a fare/.test(r.tiles.Fares?.[1] || ''), JSON.stringify(r.tiles));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', H, { width: 390 });
    check('#vehicle/earnings at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #vehicle/safety ══════════════════════════════════════════════════════ */
if (want('vehicle-safety')) {
  console.log('\n#vehicle/safety');
  const H = 'vehicle/L45235/safety';
  const panelFills = (page, h) => page.evaluate((hh) => {
    const p = [...document.querySelectorAll('#view .panel')].find((x) => x.querySelector('h3')?.textContent === hh);
    return p ? { bars: [...p.querySelectorAll('.hb')].map((b) => ({ k: b.querySelector('.k')?.textContent.trim(), fill: b.querySelector('.fill')?.getAttribute('style') || '' })),
      svg: p.querySelector('svg')?.outerHTML.match(/var\(--[a-z0-9-]+\)/g) || [] } : null;
  }, h);
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', H);
    const s = await shape(page);
    const k = answer('/api/vehicle/kpis');
    const F = answer('/api/kpis');
    const sf = answer('/api/vehicle/safety');
    check('00: the tiles as the band, the per-100-km rate the hero', s.hero === 'Per 100 km' && Math.abs(parseFloat(s.values['Per 100 km']) - Number(k.alerts_per_100km)) < 0.05,
      JSON.stringify([s.values, k.alerts_per_100km]));
    const d = await txtOf(page, '#view .cband .kpi.is-hero .t-d');
    const gap = Number(k.alerts_per_100km) - Number(F.alerts_per_100km);
    const worse = await page.evaluate(() => { const x = document.querySelector('#view .cband .kpi.is-hero .dlt'); return x ? x.className : ''; });
    /* fmt() drops a trailing ".0" (52.0 prints "52"), so the figure is read
       back as a number — the arkiv_people month check's lesson (P38b). */
    const fx = (d.match(/against the fleet's ([\d,]+(?:\.\d+)?)/) || [])[1];
    check('set against the fleet\'s rate, up is worse', fx != null && Math.abs(Number(fx.replace(/,/g, '')) - Number(F.alerts_per_100km)) < 0.05
      && (gap > 0 ? /neg|bad|worse/.test(worse + d) : /pos|good|better/.test(worse + d)), JSON.stringify([d, worse, gap]));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const kinds = await panelFills(page, 'Event types');
    check('event bars: driving kinds in the FMS/InfoTrack identity, the tracker\'s own faults in ink', kinds.bars.length === sf.by_type.length
      && kinds.bars.every((b) => (/tracker fault/.test(b.k) ? /--ink/.test(b.fill) : /--c-fms/.test(b.fill))), JSON.stringify(kinds.bars));
    const days = await panelFills(page, 'Events by day');
    check('events by day in the same identity', days && days.svg.includes('var(--c-fms)'), JSON.stringify(days?.svg.slice(0, 4)));
    check('both tables kept, and the colophon counts the alerts', s.heads.includes('Which driver was holding it') && s.heads.includes('Recent events') && /alerts/.test(s.colophon), JSON.stringify([s.heads, s.colophon]));
    await ctx.close();
  }
  {
    /* No distance for the feed's days (synthetic): the rate absent with the
       endpoint's own reason, never "—". */
    const blind = (q, real) => ({ ...real, alerts_per_100km: null, alerts_per_100km_absent: 'no booked distance on the days the alert feed covered' });
    const { ctx, page } = await open('arkiv', H, { fixtures: { '/api/vehicle/kpis': blind } });
    const s = await shape(page);
    check('the rate absent with the endpoint\'s reason', s.na['Per 100 km'] === 'no booked distance on the days the alert feed covered', JSON.stringify(s.na));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', H, { width: 390 });
    check('#vehicle/safety at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #vehicle/compliance ══════════════════════════════════════════════════ */
if (want('vehicle-compliance')) {
  console.log('\n#vehicle/compliance');
  const H = 'vehicle/L45235/compliance';
  /* Three documents (synthetic): one expired, one inside 30 days, one well
     clear — the three treatments the plan names. */
  const three = (q, real) => ({ ...real, documents: [
    { doc_type: 'Vehicle Registration Form', platform: 'uber', status: 'ACTIVE', expires_at: '2026-12-31T00:00:00Z', days_left: 96 },
    { doc_type: 'Insurance', platform: 'uber', status: 'EXPIRED', expires_at: '2026-09-12T00:00:00Z', days_left: -12 },
    { doc_type: 'Permit', platform: 'uber', status: 'ACTIVE', expires_at: '2026-10-01T00:00:00Z', days_left: 7 },
  ] });
  const docs = (page) => page.evaluate(() => {
    const p = [...document.querySelectorAll('#view .panel')].find((x) => x.querySelector('h3')?.textContent === 'Sent by the platforms');
    const hs = [...p.querySelectorAll('thead th')].map((h) => h.textContent.replace(/[↑↓]/g, '').trim());
    const at = (name) => hs.indexOf(name);
    return [...p.querySelectorAll('tbody tr')].map((tr) => {
      const d = tr.children[at('Days left')]; const st = tr.children[at('Status there')]; const pl = tr.children[at('Platform')];
      return { doc: tr.children[at('Document')]?.textContent.trim(), days: d?.textContent.trim(), neg: /--sem-neg/.test(d?.innerHTML || ''),
        chip: d?.querySelector('.pill')?.className || null, dim: !!d?.querySelector('.dim'),
        status: st?.querySelector('.pill')?.className || null, plat: !!pl?.querySelector('.pchip .sw') };
    });
  });
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page } = await open('arkiv', H, { fixtures: { '/api/vehicle/profile': three } });
    const r = await docs(page);
    check('days left ascending, as before', JSON.stringify(r.map((x) => x.doc)) === JSON.stringify(['Insurance', 'Permit', 'Vehicle Registration Form']), JSON.stringify(r.map((x) => x.doc)));
    const [exp, soon, clear] = r;
    check('expired: the negative color as text, in words, no chip', exp.neg && !exp.chip && exp.days === 'expired 12 days ago', JSON.stringify(exp));
    check('under 30 days: an ink outline chip (amber is not a token)', soon.chip === 'pill' && !soon.neg && soon.days === '7 days', JSON.stringify(soon));
    check('the rest grey, no chip', clear.dim && !clear.chip && clear.days === '96 days', JSON.stringify(clear));
    check('the status an outline chip and the platform a swatch', r.every((x) => x.status === 'pill' && x.plat), JSON.stringify(r.map((x) => [x.status, x.plat])));
    const s = await shape(page);
    check('the papers a car needs come first, then what the platforms sent, then what the car is', JSON.stringify(s.heads.slice(0, 3)) === JSON.stringify(['Papers', 'Sent by the platforms', 'What the car is']) && /3 documents/.test(s.colophon), JSON.stringify([s.heads, s.colophon]));
    const all = await txtOf(page, '#view');
    check('the platform\'s own id of the car is not on the page', !/veh-0/.test(all) && !/Platform record/.test(all), '');
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', H, { width: 390 });
    check('#vehicle/compliance at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #vehicle/trips ═══════════════════════════════════════════════════════ */
if (want('vehicle-trips')) {
  console.log('\n#vehicle/trips');
  const H = 'vehicle/L45235/trips';
  const rowsOf = (page) => page.evaluate(() => {
    const p = [...document.querySelectorAll('#view .panel')].find((x) => x.querySelector('h3')?.textContent === 'Trip records');
    const hs = [...p.querySelectorAll('thead th')].map((h) => h.textContent.replace(/[↑↓]/g, '').trim());
    const at = (n) => hs.indexOf(n);
    return { heads: hs, more: !!p.querySelector('button.btn'), rows: [...p.querySelectorAll('tbody tr')].map((tr) => ({
      plat: !!tr.children[at('Platform')]?.querySelector('.pchip .sw'), status: tr.children[at('Status')]?.querySelector('.pill')?.className || null,
      fare: tr.children[at('Fare')]?.textContent.trim(), link: tr.children[at('Requested')]?.querySelector('a')?.getAttribute('href') || '' })) };
  });
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', H);
    const r = await rowsOf(page);
    const res = answer('/api/vehicle/trips');
    check('every column kept, in order', JSON.stringify(r.heads) === JSON.stringify(['Requested', 'Driver', 'Platform', 'From', 'To', 'Km', 'Product', 'Status', 'Fare']), JSON.stringify(r.heads));
    check('the first page (drawn to 400, the rest named), and the button that loads the next', r.rows.length === Math.min(400, res.rows.length) && r.more === ((res.total ?? 0) > res.rows.length), JSON.stringify([r.rows.length, res.rows.length, res.total, r.more]));
    check('the platform a swatch and an ink label; the status an outline chip', r.rows.every((x) => x.plat && x.status === 'pill'), JSON.stringify(r.rows.slice(0, 2)));
    check('every fare exact, with its fils', r.rows.filter((x) => /AED/.test(x.fare || '')).every((x) => /AED [\d,]+\.\d{2}$/.test(x.fare)), JSON.stringify(r.rows.slice(0, 3).map((x) => x.fare)));
    check('every trip time still opens that day\'s replay', r.rows.every((x) => /^#vehicle\/L45235\/movement\?(.*&)?day=\d{4}-\d{2}-\d{2}/.test(x.link)), JSON.stringify(r.rows.slice(0, 2).map((x) => x.link)));
    const s = await shape(page);
    check('the colophon counts the trip records', /trip records/.test(s.colophon), s.colophon);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', H, { width: 390 });
    check('#vehicle/trips at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #unauthorized ════════════════════════════════════════════════════════
   Rewritten 2026-12-25 with the page (Stage 4, the audit of 2026-12-24: 13
   issues). What it pins now: one name per idea, a statement that adds up, a
   reason for every journey not judged, and no figure said twice.
   REVERSIONS, run 2026-12-25: with drawStatement()'s "Not judged" lines taken
   out, "the statement adds up" fails; with fourMarks()'s table put back on
   bars, "where they start" fails. */
if (want('unauthorized')) {
  console.log('\n#unauthorized');
  const H = 'unauthorized';
  const flagged = (page) => page.evaluate(() => {
    const p = document.querySelector('[data-panel="un-list"]');
    const hs = [...p.querySelectorAll('thead th')].map((h) => h.textContent.replace(/[↑↓]/g, '').trim());
    return { heads: hs, cap: [...p.querySelectorAll('p.cap')].map((c) => c.textContent).join(' '), rows: p.querySelectorAll('tbody tr').length };
  });
  {
    const { ctx, page, answer } = await open('arkiv', H);
    const s = await shape(page);
    const sum = answer('/api/unauthorized/summary');
    const daily = answer('/api/unauthorized/daily');
    const rows = answer('/api/unauthorized/list').filter((r) => r.counts_once !== false);
    const t = sum.totals;
    check('00: the verdict is the statement, and it answers the page\'s question', s.vdctIn00
      && new RegExp(`${n(t.unauthorized)} journeys carried a passenger with no booking`).test(await txtOf(page, '#view .cband')), (await txtOf(page, '#view .cband')).slice(0, 200));
    check('four tiles, untoned, the lost revenue first', JSON.stringify(Object.keys(s.values)) === JSON.stringify(
      ['Estimated lost revenue', 'Distance with passenger, no booking', 'Last 7 days', 'Seat sensor faults'])
      && s.hero === 'Estimated lost revenue' && (await toned(page)).length === 0 && !s.bare.length, JSON.stringify([s.hero, Object.keys(s.values)]));
    check('figures are the endpoint\'s', s.values['Distance with passenger, no booking'] === `${n(t.unauth_km)} km` && s.values['Estimated lost revenue'] === aedOf(sum.value.forgone_aed), JSON.stringify(s.values));
    const withData = daily.filter((d) => !d.uncollected);
    const mean = (a) => a.reduce((x, d) => x + (+d.unauthorized || 0), 0) / a.length;
    const m = mean(withData.slice(-7)), pm = mean(withData.slice(-14, -7));
    check('the last seven days with seat data against the seven before, both numbers in words', s.values['Last 7 days'] === `${m.toFixed(1)} a day`
      && (await txtOf(page, '#view .cband')).includes(`previous 7 days: ${pm.toFixed(1)} a day`), JSON.stringify([s.values['Last 7 days'], m, pm]));
    const st = await page.evaluate(() => [...document.querySelectorAll('[data-panel="un-statement"] table.stmt tr')].map((r) => ({ l: r.children[0].textContent.trim(), v: +r.children[1].textContent.replace(/,/g, ''), to: r.querySelector('td a')?.getAttribute('href') || null })));
    const less = st.filter((r) => /^Less: /.test(r.l));
    check('the statement adds up: examined, less each group, leaves the unauthorized trips', st[0]?.l === 'Journeys examined' && st[0].v === t.segments
      && st.at(-1).l === 'Unauthorized trips' && st.at(-1).v === t.unauthorized && st[0].v - less.reduce((x, r) => x + r.v, 0) === st.at(-1).v, JSON.stringify(st));
    check('…every group is a list one press away, and "not judged" says why, one line for each recorded reason', less.every((r) => /#segments\/verdict\//.test(r.to || ''))
      && less.filter((r) => /^Less: Not judged: /.test(r.l)).length === 1 + sum.not_judged.length, JSON.stringify(less.map((r) => r.l)));
    const trend = await page.evaluate(() => document.querySelector('[data-panel="un-days"] svg')?.outerHTML.match(/var\(--[a-z0-9-]+\)/g) || []);
    check('unauthorized trips a day on their own axis, in the job token', trend.includes('var(--mk-fill)'), JSON.stringify(trend.slice(0, 4)));
    const veh = await bars(page, 'un-cars');
    check('cars: the job token, the kilometres beside the count', veh.length > 0 && veh.every((b) => /--mk-fill/.test(b.fill) && /(\d km|no distance)/.test(b.v)), JSON.stringify(veh.slice(0, 2)));
    await page.waitForFunction(() => [...document.querySelectorAll('[data-panel="un-list"] thead th')].some((h) => h.textContent.includes('Likely driver')), null, { timeout: 10000 }).catch(() => {});
    const fl = await flagged(page);
    check('the latest trips: the likely driver, why, and the value; every row is one kind, so no column says so', fl.heads.includes('Likely driver') && fl.heads.includes('Why') && fl.heads.includes('Est. lost revenue')
      && !fl.heads.includes('Classified as') && !fl.heads.includes('Verdict'), JSON.stringify(fl.heads));
    const near = await bars(page, 'un-near');
    const plats = new Set(rows.filter((r) => r.nearest_platform).map((r) => r.nearest_platform));
    check('the nearest booking by platform: a bar for each, in its colour', near.length === plats.size && near.every((b) => /--c-/.test(b.fill)), JSON.stringify(near));
    const nearTxt = await txtOf(page, '[data-panel="un-near"]');
    const none = rows.filter((r) => !r.nearest_platform).length;
    check('trips with no booking near them on that car are counted in words', !none || nearTxt.includes(`${n(none)} trip`), nearTxt.slice(-160));
    const hrs = await page.evaluate(() => !!document.querySelector('[data-panel="un-hours"] svg'));
    const where = await page.evaluate(() => [...document.querySelectorAll('[data-panel="un-where"] tbody tr')].map((r) => r.children.length));
    const areas = new Set(rows.map((r) => r.start_place?.area).filter((a) => a && !/unnamed road/i.test(a)));
    check('what time of day, drawn; where they start, the area and its count in two columns', hrs && where.length === Math.min(12, areas.size) && where.every((k) => k === 2), JSON.stringify([hrs, where.length, areas.size]));
    const dots = await page.evaluate(() => document.querySelectorAll('[data-panel="un-size"] svg circle.sc-dot').length);
    check('how long, how far: a dot per trip with both', dots === rows.filter((r) => +r.duration_min > 0 && +r.distance_km > 0).length, String(dots));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const cov = sum.coverage;
    check('†: the days with no seat data, the trips with no driver on record, why the car carried somebody', ab['Days with no seat sensor data']?.fig === `${n(cov.days_in_window - cov.days_with_data)} of ${n(cov.days_in_window)}`
      && !!ab['Trips with no driver on record'] && ab['Why the car carried somebody']?.fig === 'Not recorded', JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    check('the colophon counts every journey examined', new RegExp(`${n(sum.byVerdict.reduce((a, r) => a + r.n, 0))} journeys examined`).test(s.colophon), s.colophon);
    check('the seat sensor health tables kept', s.heads.includes('Seat sensor health') && s.heads.includes('What each seat sensor recorded'), JSON.stringify(s.heads));
    /* Plain words: the matcher's own codes are never on the page. */
    const said = await txtOf(page, '#view');
    check('none of the matcher\'s own words is on the page', !/\b(segments?|rung|ladder|sensor_suspect|unverifiable|bracketed|forgone|reconciler)\b/i.test(said), (said.match(/.{30}\b(segments?|rung|ladder|sensor_suspect|unverifiable|bracketed|forgone|reconciler)\b.{30}/i) || [])[0]);
    const skel = await page.evaluate(() => [...document.querySelectorAll('#view .skel')].map((x) => x.closest('.panel')?.querySelector('h3')?.textContent || '?'));
    check('no loading skeleton left behind anywhere on the page', !skel.length, JSON.stringify(skel));
    await ctx.close();
  }
  {
    /* The likely drivers unreadable and no rate (synthetic): the table stands
       on who had the car and says why; the lost revenue absent with its reason. */
    const noRate = (q, real) => ({ ...real, value: { forgone_aed: null, basis: 'no booking in this window carries both a fare and a distance, so there is no rate' } });
    const { ctx, page } = await open('arkiv', H, { fixtures: { '/api/unauthorized/attributed': () => [], '/api/unauthorized/summary': noRate } });
    await page.waitForFunction(() => /could not be loaded/.test(document.querySelector('#view')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
    const s = await shape(page);
    const fl = await flagged(page);
    check('likely drivers unreadable: who had the car that day, and the table says why', fl.heads.includes('Driver that day') && !fl.heads.includes('Likely driver')
      && /could not be loaded/.test(fl.cap), JSON.stringify([fl.heads, fl.cap.slice(0, 120)]));
    check('the lost revenue absent with the endpoint\'s reason', s.na['Estimated lost revenue'] === 'no booking in this window carries both a fare and a distance, so there is no rate', JSON.stringify(s.na));
    await ctx.close();
  }
  {
    /* The likely drivers held (production answers them in ~30 s): the page is
       drawn without them, a line says they are coming, and they arrive. */
    let release; const gate = new Promise((r) => { release = r; });
    const { ctx, page } = await open('arkiv', H, { hold: { url: '**/api/unauthorized/attributed**', gate } });
    const before = await flagged(page);
    const s = await shape(page);
    check('the likely drivers held: the whole page drawn, the table on who had the car, a line saying they are still loading', /^† /.test(s.heads.at(-1))
      && before.heads.includes('Driver that day') && !before.heads.includes('Likely driver') && /still loading/.test(before.cap), JSON.stringify([before.heads.slice(0, 5), before.cap.slice(0, 80)]));
    release();
    await page.waitForFunction(() => [...document.querySelectorAll('[data-panel="un-list"] thead th')].some((h) => h.textContent.includes('Likely driver')), null, { timeout: 10000 }).catch(() => {});
    const after = await flagged(page);
    check('…and when they land they join the table, the loading line gone', after.heads.includes('Likely driver') && !/still loading/.test(after.cap), JSON.stringify([after.heads.slice(0, 5), after.cap]));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', H, { width: 390 });
    check('#unauthorized at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #segments ════════════════════════════════════════════════════════════
   Rewritten 2026-12-25 with the page (12 issues): five levels in one table,
   where a row of chips and two bar charts said the same five numbers, and each
   ride listed once, where the list was longer than the count above it.
   REVERSION, run 2026-12-25: with `extra.once = 1` taken out of
   renderSegments(), "the list asks for each ride once" fails. */
if (want('segments')) {
  console.log('\n#segments');
  const H = 'segments';
  const TIERS = ['bracketed', 'last_trip', 'sole_custodian', 'ambiguous', 'unknown'];
  const FIRM = ['bracketed', 'last_trip', 'sole_custodian'];
  const tableOf = (page, id) => page.evaluate((k) => { const p = document.querySelector(`[data-panel="${k}"]`);
    return p ? { heads: [...p.querySelectorAll('thead th')].map((h) => h.textContent.replace(/[↑↓]/g, '').trim()),
      rows: [...p.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.innerText.replace(/\s+/g, ' ').trim())),
      foot: [...p.querySelectorAll('tfoot tr')].map((r) => [...r.children].map((c) => c.innerText.replace(/\s+/g, ' ').trim())),
      text: p.textContent } : null; }, id);
  {
    const { ctx, page, answer } = await open('arkiv', H);
    const s = await shape(page);
    const att = answer('/api/unauthorized/attributed');
    const dist = att.distribution;
    check('00: the verdict is the statement; four tiles, the trips the hero', s.vdctIn00 && s.hero === 'Unauthorized trips'
      && JSON.stringify(Object.keys(s.values)) === JSON.stringify(['Unauthorized trips', 'Distance with passenger, no booking', 'Estimated lost revenue', 'No single driver']), JSON.stringify(Object.keys(s.values)));
    check('figures are the endpoint\'s: the trips, their distance, the one lost-revenue figure', s.values['Unauthorized trips'] === n(dist.segments)
      && s.values['Distance with passenger, no booking'] === `${Math.round(att.value.km).toLocaleString('en-US')} km`
      && s.values['Estimated lost revenue'] === aedOf(att.value.forgone_aed) && s.values['No single driver'] === n(dist.ambiguous + dist.unknown), JSON.stringify([s.values, att.value]));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const lv = await tableOf(page, 'seg-levels');
    const last = (lv.foot[0] || lv.rows.at(-1)).join(' | ');
    check('how sure we are: the five levels in one table, strongest first, each with its strength, journeys and km', lv.rows.length >= 5
      && TIERS.every((k, i) => lv.rows[i].some((c) => c === n(dist[k] || 0))) && /\bproven\b/i.test(lv.rows[0][1]) && /rule/i.test(lv.rows[1].join(' ')) && /inferred/i.test(lv.rows[2].join(' ')), JSON.stringify(lv.rows));
    check('…and they add up to the headline', new RegExp(`\\b${n(dist.segments)}\\b`).test(last), last);
    const links = await page.evaluate(() => [...document.querySelectorAll('[data-panel="seg-levels"] a')].map((a) => a.getAttribute('href')).filter((h) => /tier=/.test(h || '')).length);
    check('each level that holds a trip filters the list', links === TIERS.filter((k) => dist[k]).length || links >= 5, String(links));
    const who = await tableOf(page, 'seg-who');
    const keys = new Set(); att.rows.filter((x) => x.counts_once !== false).forEach((x) => (x.attribution_candidates || []).forEach((c) => keys.add(c.key || c.id || c.name)));
    check('the drivers named: one row each, one column for each level, never a sum of them; km and money on proven trips only', who.rows.length === Math.min(10, keys.size)
      && who.heads.includes('Km, proven only') && who.heads.includes('Est. lost revenue, proven only') && !who.heads.some((h) => /total|all levels/i.test(h)), JSON.stringify([who.heads, who.rows.length, keys.size]));
    check('how every journey was classified: ranked bars in the job token, not a donut', (await bars(page, 'seg-verdicts')).length > 0
      && await page.evaluate(() => !document.querySelector('[data-panel="seg-verdicts"] svg path.arc')));
    const veh = await bars(page, 'seg-cars');
    check('cars in the job token', veh.length > 0 && veh.every((b) => /--mk-fill/.test(b.fill)), JSON.stringify(veh.slice(0, 2)));
    const ask = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((u) => /\/api\/(segments|unauthorized\/attributed)\?/.test(u)));
    check('the list asks for each ride once, and every record of every sensor is one press away (ruling 4)', ask.length >= 2 && ask.every((u) => /[?&]once=1/.test(u))
      && await page.evaluate(() => [...document.querySelectorAll('#view a')].some((a) => /each=1/.test(a.getAttribute('href') || ''))), JSON.stringify(ask));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('†: who was really driving, the trips with no single driver, why the car carried somebody',
      ab['Who was really driving']?.fig === 'Not recorded' && ab['Trips with no single driver']?.fig === n((dist.ambiguous || 0) + (dist.unknown || 0))
      && ab['Why the car carried somebody']?.fig === 'Not recorded', JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    const said = await txtOf(page, '#view');
    check('none of the matcher\'s own words is on the page', !/\b(segments?|rung|ladder|sensor_suspect|unverifiable|bracketed|custodian|forgone|reconciler)\b/i.test(said), (said.match(/.{30}\b(segments?|rung|ladder|sensor_suspect|unverifiable|bracketed|custodian|forgone|reconciler)\b.{30}/i) || [])[0]);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', H, { fixtures: { '/api/unauthorized/attributed': () => [] } });
    const s = await shape(page);
    check('an unreadable answer about the drivers is said, and never "no trip"', s.na['No single driver'] === 'the likely drivers did not load'
      && /The likely drivers could not be loaded/.test(await txtOf(page, '#view')) && s.values['Unauthorized trips'] !== '0', JSON.stringify([s.values, s.na]));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', H, { width: 390 });
    check('#segments at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #segment ═════════════════════════════════════════════════════════════ */
if (want('segment')) {
  console.log('\n#segment');
  const H = 'segment/L45235/2026-08-03T04:00:00.000Z';
  {
    const { ctx, page, answer } = await open('arkiv', H);
    const s = await shape(page);
    const d = answer('/api/segment');
    const g = d.segment;
    const hd = await txtOf(page, '#view .cband .sechd');
    check('00: how it was classified and how long, in the band\'s note', hd.includes(g.verdict === 'unauthorized' ? 'Unauthorized' : '') && hd.includes(`${g.duration_min} min`), hd);
    const D = g.verdict === 'unauthorized' ? 'Distance with passenger, no booking' : 'Distance';
    check('the tiles: the distance (the hero), the nearest booking, its worth, who had the car, the tracker', s.hero === D
      && ['To the nearest booking', 'Estimated lost revenue', 'Had the car that day', 'Tracker readings'].every((l) => l in s.values || l in s.na), JSON.stringify([s.hero, s.values, s.na]));
    check('figures are the endpoint\'s: km, the gap, the worth exact, the readings', s.values[D] === `${(+g.distance_km).toLocaleString('en-US', { maximumFractionDigits: 1 })} km`
      && s.values['To the nearest booking'] === `${n(g.nearest_gap_min)} min` && s.values['Estimated lost revenue'] === aedOf(d.value.forgone_aed)
      && s.values['Tracker readings'] === n(d.profile.fixes), JSON.stringify(s.values));
    check('who had the car: nobody on record is an absence, never a name', g.drivers ? !s.na['Had the car that day'] : /no driver is on record for this car that day/.test(s.na['Had the car that day'] || ''), JSON.stringify([g.drivers, s.na]));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    /* The one line the page is opened for: never folded away. */
    const box = await page.evaluate(() => { const b = [...document.querySelectorAll('#view .note')].find((x) => /^Likely driver/.test(x.textContent.trim())); return b ? { t: b.innerText, a: b.querySelectorAll('a.ent').length } : null; });
    check('the likely driver is on the page, unfolded, with the evidence in one line and the check in full under it', box && box.a >= 1 && /The check in full: /.test(box.t) && /inference and not a record/.test(box.t), JSON.stringify(box));
    const fx = await page.evaluate(() => { const p = document.querySelector('[data-panel="seg-fixes"]');
      return p ? { bars: [...p.querySelectorAll('.hb')].map((b) => ({ k: b.querySelector('.k')?.textContent.trim(), v: b.querySelector('.v')?.textContent.trim(), fill: b.querySelector('.fill')?.getAttribute('style') })),
        cap: [...p.querySelectorAll('p.cap')].at(-1)?.textContent || '' } : null; });
    const seat = d.track.filter((x) => x.seat_occupied != null || x.seat_count != null).length;
    check('what the readings hold: with a seat reading and without (grey), which tracker wrote them, the largest jump', fx && fx.bars[0].v === n(seat) && fx.bars[1].v === n(d.track.length - seat)
      && /--grey/.test(fx.bars[1].fill) && /Written by/.test(fx.cap) && /largest jump/.test(fx.cap), JSON.stringify(fx));
    const H4 = s.heads;
    check('what the readings hold sits directly under what the tracker recorded', H4.indexOf('What those readings hold') === H4.indexOf('What the tracker recorded') + 1, JSON.stringify(H4));
    const ch = await page.evaluate(() => { const p = [...document.querySelectorAll('#view .panel')].find((x) => x.querySelector('h3')?.textContent === 'Bookings we collected that day, by platform');
      return p ? { hb: [...p.querySelectorAll('.hb')].map((b) => ({ v: b.querySelector('.v')?.textContent.trim(), fill: b.querySelector('.fill')?.getAttribute('style') })), chips: p.querySelectorAll('.chip').length } : null; });
    check('platforms that day: ranked bars in each platform\'s colour, not chips', ch && ch.chips === 0 && ch.hb.length === d.channels_that_day.length
      && ch.hb.every((b, i) => !i || +ch.hb[i - 1].v.replace(/,/g, '') >= +b.v.replace(/,/g, '')) && ch.hb.every((b) => /--c-|--mk-fill/.test(b.fill)), JSON.stringify(ch));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    check('†: who was in the car, where it ended, what it was worth', ab['Who was in the car']?.fig === 'Not recorded' && !!ab['Where it ended'] && !!ab['What it was worth'], JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    check('the evidence tables kept', ['Why it was classified so', 'Who had this car around that day'].every((h) => H4.includes(h)), JSON.stringify(H4));
    await ctx.close();
  }
  {
    /* The list's period rate differs from this page's month rate (synthetic):
       the † cell names BOTH valuations and says which is which. */
    const other = (q, real) => ({ ...real, rows: (real.rows || []).map((x) => (x.forgone_aed != null ? { ...x, forgone_aed: +(Number(x.forgone_aed) + 0.57).toFixed(2), aed_per_km: 4.52 } : x)) });
    const { ctx, page, answer } = await open('arkiv', H, { fixtures: { '/api/unauthorized/attributed': other } });
    const s = await shape(page);
    const d = answer('/api/segment');
    const w = Object.fromEntries(s.abs.map((a) => [a.label, a]))['What it was worth'];
    check('what it was worth: both valuations, this page\'s and the list\'s, each with its rate', w && w.fig === `${aedOf(d.value.forgone_aed)} or ${aedOf(d.value.forgone_aed + 0.57)}`
      && /on this page/.test(w.why) && /on the list/.test(w.why), JSON.stringify(w));
    await ctx.close();
  }
  {
    /* A journey with no driver on record and no distance measured (synthetic). */
    const bare = (q, real) => ({ ...real, segment: { ...real.segment, drivers: null, distance_km: null, nearest_gap_min: null } });
    const { ctx, page } = await open('arkiv', H, { fixtures: { '/api/segment': bare } });
    const s = await shape(page);
    check('no distance and no nearby booking: both absent with their reasons', /no distance was measured on this journey/.test(s.na[s.hero] || '')
      && /no booking on .* touched this car near the journey|no nearby booking was recorded/.test(s.na['To the nearest booking'] || ''), JSON.stringify(s.na));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', H, { width: 390 });
    check('#segment at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #safety (people, vehicles, events) ═══════════════════════════════════ */
if (want('safety')) {
  console.log('\n#safety');
  const panelBars = (page, h) => page.evaluate((hh) => {
    const p = [...document.querySelectorAll('#view .panel')].find((x) => x.querySelector('h3')?.textContent === hh);
    return p ? [...p.querySelectorAll('.hb')].map((b) => ({ k: b.querySelector('.k')?.textContent.trim(), v: b.querySelector('.v')?.textContent.trim(),
      fill: b.querySelector('.fill')?.getAttribute('style') || '' })) : null;
  }, h);
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'safety');
    const s = await shape(page);
    const drv = answer('/api/alerts/by-driver');
    const F = answer('/api/kpis');
    const rows = (drv.rows || drv).filter((r) => r.driver_name !== '(unattributed)');
    const km = (r) => +(r.alert_km ?? r.booked_km);
    const rated = rows.filter((r) => r.per_100km != null && km(r) >= 200).sort((a, b) => b.per_100km - a.per_100km);
    check('00, shared by the tabs: the worst rate the hero, the fleet rate, then the four figures', s.vdctIn00 && s.hero === 'Worst rate on the road'
      && JSON.stringify(Object.keys(s.values)) === JSON.stringify(['Worst rate on the road', 'Fleet events per 100 km', 'Driving events', 'Device faults', 'Vehicles involved', 'Drivers named']), JSON.stringify(Object.keys(s.values)));
    check('the worst rate is the top rated driver\'s, over 200 km', s.values['Worst rate on the road'] === `${(+rated[0].per_100km).toLocaleString('en-US', { maximumFractionDigits: 2 })} / 100 km`, JSON.stringify([s.values['Worst rate on the road'], rated[0]?.per_100km]));
    const d = await txtOf(page, '#view .cband .kpi.is-hero .t-d');
    const fx = (d.match(/against the fleet's ([\d,]+(?:\.\d+)?)/) || [])[1];
    check('set against the fleet\'s rate, up is worse', fx != null && Math.abs(Number(fx.replace(/,/g, '')) - Number(F.alerts_per_100km)) < 0.005
      && (Number(rated[0].per_100km) > Number(F.alerts_per_100km) ? /worse/.test(d) : /better/.test(d)), d);
    check('"events nobody held the car for" is in the band\'s note with its figure, not a tile', !('Events nobody held the car for' in s.values)
      && /nobody held the car for|every event has a driver/.test(await txtOf(page, '#view .cband .sechd')), await txtOf(page, '#view .cband .sechd'));
    check('both cohort links kept', /cohort/.test(s.hrefs['Vehicles involved'] || '') && /cohort/.test(s.hrefs['Drivers named'] || ''), JSON.stringify(s.hrefs));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const hard = await panelBars(page, 'Who drives hardest');
    check('who drives hardest: in the FMS/InfoTrack identity, the fleet rate named', hard.length > 0 && hard.every((b) => /--c-fms/.test(b.fill))
      && /The fleet as a whole runs at/.test(await txtOf(page, '#view')), JSON.stringify(hard.slice(0, 1)));
    const spread = await bars(page, 'saf-spread');
    check('the shape of the rated drivers: every rated driver in exactly one of at most six equal bins, the last reaching the worst rate', spread.length >= 1 && spread.length <= 6
      && spread.reduce((a, b) => a + +b.v, 0) === rated.length && parseFloat((spread.at(-1).k.split('–')[1] || '').replace(/,/g, '')) >= +rated[0].per_100km, JSON.stringify([spread, rated.length]));
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const unrated = rows.filter((r) => r.per_100km == null || km(r) < 200).length;
    check('†: what counts as harsh, events nobody could place, drivers who cannot be rated (counted), what actually happened', ab['What counts as harsh']?.none
      && !!ab['Events nobody could place'] && (unrated ? ab['Drivers who cannot be rated']?.fig === `${n(unrated)} of ${n(rows.length)}` : ab['Drivers who cannot be rated']?.none) && ab['What actually happened']?.fig === 'Not recorded', JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    await ctx.close();
  }
  {
    /* The directory's rows reversed (synthetic order): the page must rank
       them itself, not trust the order they arrive in. */
    const rev = (q, real) => (Array.isArray(real) ? [...real].reverse() : { ...real, rows: [...(real.rows || [])].reverse() });
    const { ctx, page, answer } = await open('arkiv', 'safety/vehicles', { fixtures: { '/api/vehicles/directory': rev } });
    const s = await shape(page);
    const worst = await panelBars(page, 'Worst vehicles');
    check('#safety/vehicles: the shared band, the worst vehicles in the FMS identity', s.hero === 'Worst rate on the road' && worst.length > 0 && worst.every((b) => /--c-fms/.test(b.fill)), JSON.stringify(worst.slice(0, 1)));
    await page.waitForFunction(() => document.querySelectorAll('[data-panel="saf-veh-rate"] .hb').length > 0 || /could not|No car/.test(document.querySelector('[data-panel="saf-veh-rate"]')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
    const dir = answer('/api/vehicles/directory');
    const rr = (Array.isArray(dir) ? dir : dir.rows).filter((r) => r.alerts_per_100km != null && +r.alert_km >= 200).sort((a, b) => b.alerts_per_100km - a.alerts_per_100km);
    const vr = await bars(page, 'saf-veh-rate');
    check('above the fleet rate, car by car: the highest rates over 200 km of the feed, highest first', vr.length === Math.min(12, rr.length) && vr.every((b, i) => b.k === rr[i].plate), JSON.stringify([vr.map((b) => b.k), rr.slice(0, 12).map((r) => r.plate)]));
    check('the vehicle table kept', s.heads.some((h) => /^Every vehicle with an event/.test(h)), JSON.stringify(s.heads));
    await ctx.close();
  }
  {
    const { ctx, page, answer } = await open('arkiv', 'safety/events');
    const s = await shape(page);
    const sum = answer('/api/alerts/summary');
    const kinds = await bars(page, 'saf-kinds');
    const drivingN = sum.filter((r) => !r.device).length;
    check('#safety/events: one ranked list — driving kinds first in the FMS identity, the tracker\'s faults after, in ink', kinds.length === sum.length
      && kinds.slice(0, drivingN).every((b) => /--c-fms/.test(b.fill)) && kinds.slice(drivingN).every((b) => /--ink/.test(b.fill) && /fault in the tracker box/.test(b.k)), JSON.stringify(kinds));
    check('the two are never one total: the caption gives each its share', /driving events .* are behaviour the fleet can coach/.test(await txtOf(page, '[data-panel="saf-kinds"]')), await txtOf(page, '[data-panel="saf-kinds"]'));
    check('no donut left on the tab', !(await page.evaluate(() => !!document.querySelector('#view svg .arc, #view svg path[data-arc]'))), '');
    await ctx.close();
  }
  for (const t of ['safety', 'safety/vehicles', 'safety/events']) {
    const { ctx, page } = await open('arkiv', t, { width: 390 });
    check(`#${t} at 390: nothing scrolls sideways`, (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #live ════════════════════════════════════════════════════════════════ */
if (want('live')) {
  console.log('\n#live');
  const cells = (page) => page.evaluate(() => {
    const p = [...document.querySelectorAll('#view .panel')].find((x) => x.querySelector('h3')?.textContent === 'Live vehicles');
    const hs = [...p.querySelectorAll('thead th')].map((h) => h.textContent.replace(/[↑↓]/g, '').trim());
    const at = (n) => hs.indexOf(n);
    return { heads: hs, rows: [...p.querySelectorAll('tbody tr')].map((tr) => ({
      status: tr.children[at('Status')]?.querySelector('.pill, .tag')?.className || null,
      age: tr.children[at('Fix age')]?.innerHTML || '' })) };
  });
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'live');
    const s = await shape(page);
    const live = answer('/api/live');
    const rows = live.rows || live;
    const stale = rows.filter((r) => r.stale).length;
    const f = await vfig(page);
    /* By LABEL, not by value: in the mock the one stale car and the one car
       silent over a day are both "1" — two different measures that happen to
       agree (the COVERAGE trap on folding by value). */
    check('00: the verdict is the statement; its figure is not a tile (ruling 7) and Vehicles tracked moves to the note', s.vdctIn00
      && !Object.keys(s.values).some((l) => /not reporting|stale/i.test(l)) && (stale ? f === n(stale) : true)
      && !('Vehicles tracked' in s.values) && /tracked with a usable fix/.test(await txtOf(page, '#view .cband .sechd')), JSON.stringify([f, s.values]));
    check('the remaining tiles, untoned: fresh (the hero), silent over a day, engaged — and moving unless the verdict is it', s.hero === 'Fresh (<30 min)'
      && ['Silent over a day', 'Engaged'].every((l) => l in s.values) && (stale ? 'Moving' in s.values : !('Moving' in s.values)) && (await toned(page)).length === 0, JSON.stringify(Object.keys(s.values)));
    check('the Live vehicles table sits directly under the band, the new panels below it', s.heads[1] === 'Live vehicles'
      && s.heads.indexOf('Every tracked car, by feed and freshness') > 1, JSON.stringify(s.heads));
    const c = await cells(page);
    check('status an outline chip; the fix age ink, never a toned tag', c.rows.every((x) => x.status === 'pill' && !/class="tag/.test(x.age)), JSON.stringify(c.rows.slice(0, 2)));
    const fresh = await page.evaluate(() => [...document.querySelectorAll('[data-panel="live-fresh"] .grid > div')].map((b) => ({
      cap: b.querySelector('.cap')?.textContent.trim(), n: [...b.querySelectorAll('.hb .v')].map((v) => +v.textContent.replace(/,/g, '')),
      fill: b.querySelector('.hb .fill')?.getAttribute('style') || '' })));
    const feeds = [...new Set(rows.map((r) => r.source))];
    check('every tracked car by feed and freshness: one plot per feed in its colour, the three bands summing to the feed', fresh.length === feeds.length
      && fresh.every((b) => b.n.reduce((a, x) => a + x, 0) === +(b.cap.split('·')[1] || '').replace(/[^\d]/g, '') && /--c-/.test(b.fill)), JSON.stringify(fresh));
    const carry = await page.evaluate(() => [...document.querySelectorAll('[data-panel="live-fields"] tbody tr')].length);
    check('what a live row carries: one row per feed', carry === feeds.length, `${carry} vs ${feeds.length}`);
    const status = await page.evaluate(() => document.querySelectorAll('[data-panel="live-status"] .grid > div').length);
    check('what the cars say they are doing: one small panel per feed', status === feeds.length, `${status}`);
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const silent = rows.filter((r) => r.fix_age_min != null && r.fix_age_min >= 1440).length;
    check('†: where a silent car is (counted), fuel (not reported), cars with no position, a passenger on board', (silent ? ab['Where a silent car is']?.fig === n(silent) : ab['Where a silent car is']?.none)
      && ab['Fuel in the tank']?.fig === 'Not reported' && !!ab['Cars with no position'] && !!ab['A passenger on board'], JSON.stringify(s.abs.map((a) => [a.label, a.fig])));
    await ctx.close();
  }
  {
    /* Nothing stale (synthetic): the verdict is the moving count, so the
       Moving tile folds into it by name. */
    const fresh = (q, real) => { const rs = (real.rows || real).map((r) => ({ ...r, stale: false, fix_age_min: 2 }));
      return Array.isArray(real) ? rs : { ...real, rows: rs }; };
    const { ctx, page } = await open('arkiv', 'live', { fixtures: { '/api/live': fresh } });
    const s = await shape(page);
    check('nothing stale: the verdict counts the moving cars, and the Moving tile folds into it', /moving right now/.test(await txtOf(page, '#view .cband .vdct')) && !('Moving' in s.values)
      && 'Fresh (<30 min)' in s.values, JSON.stringify(Object.keys(s.values)));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'live', { width: 390 });
    check('#live at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #feeds ═══════════════════════════════════════════════════════════════ */
if (want('feeds')) {
  console.log('\n#feeds');
  const chips = (page) => page.evaluate(() => [...document.querySelectorAll('[data-panel="feeds"] tbody .pill')].map((p) => ({
    t: p.textContent.trim(), cls: p.className, neg: /--sem-neg/.test(p.getAttribute('style') || '') })));
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'feeds');
    const s = await shape(page);
    const d = answer('/api/vehicles/feeds');
    const t = d.totals;
    /* The operator, 2026-10-06: "it should also show a number of vehicle
       which is not receiving any data whether fms or cabman": that count is
       still the hero. The two rows of seven tiles became four on 2026-12-25
       (the audit's nine issues): "receiving" and "not receiving" were each
       other's complement and stood twice, so the complement is a sub-line. */
    check('00: four counts untoned, the cars sending nothing at all the hero', JSON.stringify(Object.keys(s.values)) === JSON.stringify(
      ['No data at all', 'Active on Uber', 'Sending FMS data', 'Sending CABMAN data']) && s.hero === 'No data at all' && (await toned(page)).length === 0,
      JSON.stringify([s.hero, Object.keys(s.values)]));
    const dark = (d.rows || []).filter((r) => !r.seat_receiving && !r.fms_seat_receiving && !r.fms_receiving).length;
    check('…and that count is the cars with no CABMAN, no FMS seat count and no FMS reading', s.values['No data at all'] === n(dark),
      JSON.stringify([s.values['No data at all'], dark]));
    const band = await txtOf(page, '#view .cband');
    check('the counts are the endpoint\'s, and the cars that do not send are in the sub-line', s.values['Sending CABMAN data'] === n(t.seat.receiving) && s.values['Sending FMS data'] === n(t.fms.receiving)
      && band.includes(`${n(t.fms.not_receiving)} `), JSON.stringify([s.values, band.slice(0, 400)]));
    check('Uber\'s list is said against the cars in service, never alone as "active"', new RegExp(`of ${n(d.in_service.cars)} cars in service`).test(band), band.slice(0, 400));
    const c = await chips(page);
    check('a feed state is an outline chip in words; a car that sends nothing says so in the negative colour, as text', c.length > 0
      && c.every((x) => x.cls === 'pill' && (x.t === 'Never sent' || /^No data in/.test(x.t)) === x.neg), JSON.stringify([...new Set(c.map((x) => `${x.t}/${x.neg}`))]));
    check('the rules line is kept as the page\'s source', !!(await page.$('#view .srcline')), '');
    const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
    const noAcc = (d.rows || []).filter((r) => r.seat_state === 'no_account').length;
    check('†: the cars CABMAN cannot see (counted), and why a car sends nothing', (noAcc ? ab['Cars CABMAN cannot see']?.fig === `${n(noAcc)} car${noAcc === 1 ? '' : 's'}` : !ab['Cars CABMAN cannot see'])
      && ab['Why a car sends nothing']?.fig === 'Not recorded', JSON.stringify(s.abs));
    /* The cars that work and are not on Uber's list were "not shown", with no
       way to find out which: they are named now. */
    const off = await page.evaluate(() => [...document.querySelectorAll('[data-panel="feeds-off-list"] a.ent')].map((a) => a.textContent.trim()));
    check('the cars in service that are not on Uber\'s list are named', d.off_list.length ? d.off_list.every((r) => off.includes(r.plate)) : off.length === 0, JSON.stringify([d.off_list, off]));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'feeds', { width: 390 });
    check('#feeds at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #map and #map/replay ═════════════════════════════════════════════════ */
if (want('map')) {
  console.log('\n#map');
  /* The fills Leaflet drew, and the hexes the page's own tokens resolve to. */
  const marks = (page) => page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const v = (n) => cs.getPropertyValue(n).trim().toLowerCase();
    const ramp = {};
    for (const f of ['uber', 'bolt', 'yango', 'hotel', 'cabman', 'fms']) for (const st of ['engaged', 'available', 'idle']) ramp[v(`--c-${f}-${st}`)] = `${f}-${st}`;
    return { ramp, legacy: ['--s1', '--s3', '--s5', '--b300'].map(v), outline: v('--abs-outline'),
      paths: [...document.querySelectorAll('.leaflet-overlay-pane path')].map((p) => ({ fill: (p.getAttribute('fill') || '').toLowerCase(),
        fo: p.getAttribute('fill-opacity'), stroke: (p.getAttribute('stroke') || '').toLowerCase(), dash: p.getAttribute('stroke-dasharray') })) };
  });
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page, answer } = await open('arkiv', 'map');
    const m = await marks(page);
    const live = (answer('/api/live').rows || answer('/api/live'));
    const drawn = m.paths.filter((p) => p.fill && p.fill !== 'none');
    check('live: every filled mark is a step of a feed\'s own ramp; a stale one an outline with no fill', drawn.length > 0
      && drawn.every((p) => (p.fo === '0' ? p.stroke === m.outline : !!m.ramp[p.fill])), JSON.stringify(drawn.slice(0, 3)));
    const leg = await page.evaluate(() => [...document.querySelectorAll('#view .legend > span')].map((s) => s.textContent.trim()));
    const feeds = [...new Set(live.filter((r) => r.lat != null && Math.abs(+r.lat) > 0.5).map((r) => r.source))];
    check('the legend names each feed on the map with its three steps, then the no-seat-reading ring and the stale outline', feeds.every((f) => leg.some((t) => /: passenger aboard · moving · stopped/.test(t)))
      && leg.filter((t) => /: passenger aboard · moving · stopped/.test(t)).length >= 1 && leg.some((t) => /no seat reading/.test(t)) && leg.some((t) => /Stale fix/.test(t)), JSON.stringify(leg));
    check('the toggle, the four tiles and the permalink kept', !!(await page.$('#mLive')) && !!(await page.$('#mReplay'))
      && (await page.evaluate(() => document.querySelectorAll('#view > .kpis > .kpi').length)) === 4 && /Click a marker to replay/.test(await txtOf(page, '#view')), '');
    check('no replay marks in live mode', !(await page.$('[data-panel="map-gaps"]')), '');
    await ctx.close();
  }
  {
    /* Replay, the day's fixes from two feeds interleaved and no custody
       record (synthetic): the marks below the map, the Distance tile saying
       the two feeds were interleaved, the Driver absent with its reason. */
    const two = (q, real) => ({ ...real, driver: null, driver_id: null, driver_trips: null,
      segments: (real.segments || []).map((sg) => ({ ...sg, points: sg.points.map((pt, i) => ({ ...pt, source: i % 2 ? 'fms' : 'cabman', status: i % 3 ? 'Moving' : 'Idle' })) })) });
    const { ctx, page, answer } = await open('arkiv', 'map/replay/L45235?day=2026-08-21', { fixtures: { '/api/map/journey': two } });
    await page.waitForFunction(() => document.querySelectorAll('[data-panel="map-days"] svg').length > 0, null, { timeout: 8000 }).catch(() => {});
    const s = await shape(page);
    const j = answer('/api/map/journey');
    const tiles = await page.evaluate(() => [...document.querySelectorAll('#view > .kpis > .kpi')].map((k) => ({ l: k.querySelector('.l')?.textContent.trim(),
      na: k.querySelector('.t-na')?.textContent.trim() || null, sub: k.querySelector('.s')?.textContent.trim() || '', hero: k.classList.contains('is-hero') })));
    const T = Object.fromEntries(tiles.map((x) => [x.l, x]));
    check('replay: the four tiles untoned, no hero; the driver absent with its reason', tiles.length === 4 && tiles.every((x) => !x.hero)
      && /no custody record names who held the car that day/.test(T.Driver?.na || '') && (await toned(page)).length === 0, JSON.stringify(tiles));
    check('distance: said to be summed across two interleaved feeds, and that the right figure awaits a ruling', /from 2 feeds .*interleaved/.test(T.Distance?.sub || '')
      && /owner’s ruling/.test(T.Distance?.sub || ''), T.Distance?.sub);
    const pts = j.segments.flatMap((sg) => sg.points).sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
    const gaps = await bars(page, 'map-gaps');
    check('how long between fixes: every gap in one band, the broken ones grey', gaps.length === 6 && gaps.reduce((a, b) => a + +b.v, 0) === pts.length - 1
      && gaps.slice(4).every((b) => /--grey/.test(b.fill)), JSON.stringify(gaps));
    const st = await bars(page, 'map-status');
    check('what each fix said: the status words counted', st.reduce((a, b) => a + +b.v, 0) === pts.length && st.some((b) => b.k === 'Moving'), JSON.stringify(st));
    const sp = await bars(page, 'map-speed');
    check('how fast: the moving fixes only', sp.reduce((a, b) => a + +b.v, 0) === pts.filter((p) => p.speed != null && p.speed > 3).length, JSON.stringify(sp));
    const days = await page.evaluate(() => document.querySelectorAll('[data-panel="map-days"] svg').length);
    const dq = answer('/api/map/days', (q) => !!q.plate);
    check('this car\'s days: asked for by plate (the fleet list is capped), fixes and top speed a day', !!dq && days >= 2, JSON.stringify([!!dq, days]));
    check('the marks sit below the map and the permalink', s.heads.indexOf('How long between one fix and the next') >= 0
      && (await page.evaluate(() => { const w = document.querySelector('#view .mapwrap'); const g = document.querySelector('[data-panel="map-gaps"]'); return !!(w && g && (w.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING)); })), JSON.stringify(s.heads));
    await page.click('#mLive');
    await page.waitForTimeout(800);
    check('back to live: the replay marks go', !(await page.$('[data-panel="map-gaps"]')), '');
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'map', { width: 390 });
    check('#map at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #sources — "Collection health" ═══════════════════════════════════════════
   Rewritten 2026-12-25 (side stage): one row per source instead of one per run,
   the answer first, the money's reach second, the engineering tables behind a
   button. Tried: the runs table taken from `status` instead of `states` fails
   "one row per source"; the administrator button drawing its tables at once
   fails "nothing is asked for until". */
if (want('sources')) {
  console.log('\n#sources');
  {
    const withMap = (q, real) => ({ ...real, fields: (real.fields || []).map((f, i) => ({ ...f, mapped_to: i % 2 ? null : `col_${i}` })) });
    const { ctx, page, answer } = await open('arkiv', 'sources', { fixtures: { '/api/schema/raw-fields': withMap } });
    const asked = []; page.on('request', (r) => { if (/\/api\/(schema|rollups|cache-stats)/.test(r.url())) asked.push(r.url()); });
    const s = await shape(page);
    const status = answer('/api/status');
    const cov = answer('/api/coverage');
    const holes = status.flatMap((r) => (r.failed_windows || []).map((w) => ({ source: r.source, ...w })));
    const srcs = [...new Set(status.map((r) => r.source))];
    check('00: how many are down is the hero, then partly collected, working, missing days, oldest data', s.hero === 'Sources down'
      && JSON.stringify(Object.keys({ ...s.values, ...s.na })) === JSON.stringify(['Sources down', 'Partly collected', 'Working normally', 'Missing trip days', 'Oldest data']), JSON.stringify([s.hero, s.values, s.na]));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    const ans = await txtOf(page, '#pageAnswer');
    check('the first line says which source is down and how many are partly collected', /1 source is down: Bolt/.test(ans) && /2 are partly collected/.test(ans), ans.slice(0, 220));
    check('order: at a glance → money → sources → data sets → age | rows → refused → administrator → †',
      JSON.stringify(s.heads.slice(0, 8)) === JSON.stringify(['At a glance', 'How far the money reaches, by channel', 'Last run of each source', 'What we hold of each data set',
        'How old the newest data is', 'Rows on record, by source', 'Date ranges refused', 'For the administrator']) && /^† /.test(s.heads.at(-1)), JSON.stringify(s.heads));
    const rows = await page.evaluate(() => [...document.querySelectorAll('[data-panel="src-runs"] tbody tr')].map((tr) => ({ s: tr.children[1]?.textContent.trim(), html: tr.children[1]?.innerHTML || '' })));
    check('one row per source, not one per run', rows.length === srcs.length && srcs.length < status.length, `${rows.length} rows, ${srcs.length} sources, ${status.length} runs`);
    check('a state is a word: Down with its "!", partly collected an outline chip, OK plain', rows.every((x) => (x.s === 'Down' ? /pill bad/.test(x.html)
      : x.s === 'OK' ? /class="dim"/.test(x.html) : /class="pill"/.test(x.html))) && ['Down', 'Partly collected', 'By hand', 'OK'].every((w) => rows.some((x) => x.s === w)), JSON.stringify(rows));
    const total = ['trips', 'earnings', 'telemetry', 'alerts', 'ledger'].flatMap((k) => cov[k] || []).reduce((x, r) => x + (+r.n || 0), 0);
    check('every data set\'s rows add up to the table\'s own total', await page.evaluate((t) => [...document.querySelectorAll('[data-panel="src-held"] tfoot td, [data-panel="src-held"] tfoot th')]
      .some((c) => c.textContent.trim() === t), n(total)), n(total));
    const heldY = await page.evaluate(() => [...document.querySelectorAll('[data-panel="src-held"] tbody tr')].map((r) => r.textContent.replace(/\s+/g, ' ')).find((t) => /^Yango earnings/.test(t)) || '');
    check('a data set that stopped is counted up to yesterday, not to its last row', /21 of 32/.test(heldY) && /11 days/.test(heldY) && /still open/.test(heldY), heldY);
    const why = await page.evaluate(() => [...document.querySelectorAll('[data-panel="src-why"] .g2 > div')].map((b) => [...b.querySelectorAll('.hb')].map((h) => ({
      k: h.querySelector('.k')?.textContent.trim(), v: +h.querySelector('.v')?.textContent.replace(/,/g, ''), fill: h.querySelector('.fill')?.getAttribute('style') || '' }))));
    check('refused ranges: every refusal in one reason and under one source, the sources in their colours', why.length === 2
      && why[0].reduce((x, y) => x + y.v, 0) === holes.length && why[1].reduce((x, y) => x + y.v, 0) === holes.length && why[1].every((x) => /--c-|--mk-fill/.test(x.fill)), JSON.stringify(why));
    const when = await page.evaluate(() => document.querySelectorAll('[data-panel="src-when"] .grid > div').length);
    check('one plot per source of the month each range starts in', when === new Set(holes.map((h) => h.source)).size, `${when}`);
    const age = await bars(page, 'src-age');
    check('age of the newest data: no bar for the ledger, which is imported by hand', age.length > 0 && !age.some((x) => /ledger/i.test(x.k)), JSON.stringify(age.map((x) => x.k)));
    check('the engineering tables: nothing is asked for until somebody opens them', asked.length === 0 && !/Summary tables \(internal\)/.test(await txtOf(page, '#view')), asked.join());
    await page.click('[data-panel="src-admin"] button');
    await page.waitForFunction(() => [...document.querySelectorAll('#view thead th')].some((h) => h.textContent.includes('Stored as')), null, { timeout: 8000 }).catch(() => {});
    const cap = await txtOf(page, '[data-panel="src-admin"]');
    check('the coordinates caption names each source once ("uber and uber" was the defect)', /Uber sends addresses as text/.test(cap) && !/uber and uber/i.test(cap), (cap.match(/[^.]*addresses as text[^.]*/) || [''])[0].slice(-160));
    const field = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-panel="src-admin"] tbody tr')].map((r) => [r.children[0]?.textContent.trim(), r.lastElementChild?.textContent.trim()])));
    check('the census says what each field is stored as, and shows no plate or id as an example', cap.includes('Stored as')
      && field['Number plate'] === 'not shown' && field['Trip UUID'] === 'not shown' && /1\.4/.test(field['Surge multiplier'] || ''), JSON.stringify(field));
    const ab = Object.fromEntries(s.abs.map((x) => [x.label, x]));
    check('†: what a provider never sent, days never to be served, why a provider refused', ab['What a provider holds and never sent']?.fig === 'Not reported'
      && !!ab['Days no provider will serve again'] && !!ab['Why a provider refused'], JSON.stringify(s.abs.map((x) => [x.label, x.fig])));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'sources', { width: 390 });
    check('#sources at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #coverage — "Missing days" ══════════════════════════════════════════════
   Rewritten 2026-12-25 (side stage). Tried: missingDays() reading missing_days
   again fails "a data set that stopped"; the extra trips summed over the weeks
   as well fails the check on the two figures ("Agreement"); one chart drawn
   instead of one per source fails "one chart per source". */
if (want('coverage')) {
  console.log('\n#coverage');
  {
    const { ctx, page, answer } = await open('arkiv', 'coverage');
    await page.waitForFunction(() => document.querySelectorAll('#view .cband .kpi').length >= 7, null, { timeout: 8000 }).catch(() => {});
    const s = await shape(page);
    const all = answer('/api/coverage/calendar', (q) => q.from === '2000-01-01');
    const cov = answer('/api/coverage');
    const ver = answer('/api/coverage/verified');
    const lost = all.sources.reduce((x, r) => x + r.missing_to_date, 0);
    check('00: missing trip days is the hero, over the whole record up to yesterday', s.hero === 'Missing trip days' && s.values['Missing trip days'] === n(lost), JSON.stringify([s.hero, s.values]));
    const months = ver.windows.filter((w) => !w.error && w.kind !== 'week');
    check('"Agreement" is two figures: the Uber trips we also hold, and the extra ones we hold', s.values['Uber trips we also hold'] === `${ver.agreement_pct}%`
      && s.values['Extra trips we hold'] === n(months.reduce((x, r) => x + r.ours_only, 0)) && !Object.keys(s.values).some((l) => /agreement/i.test(l)), JSON.stringify(s.values));
    const nm = (cov.earnings_gaps || []).reduce((x, r) => x + (+r.bookings_before || 0), 0);
    check('the bookings with no statement are in the first band, with the dates', nm > 0 && s.values['Bookings with no earnings statement'] === n(nm)
      && /to 8 Feb 2026/.test(s.subs['Bookings with no earnings statement'] || ''), JSON.stringify(s.subs));
    check('a data set that stopped is counted: Yango earnings 11 days, CABMAN positions 8', s.values['Other missing days'] === '19' && /Yango earnings 11/.test(s.subs['Other missing days'] || ''), JSON.stringify([s.values['Other missing days'], s.subs['Other missing days']]));
    check('no tile anywhere wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    check('one hero on the page: the Uber check\'s tiles are a hero-less row', (await page.evaluate(() => document.querySelectorAll('#view .kpi.is-hero').length)) === 1);
    const ans = await txtOf(page, '#pageAnswer');
    check('the first line says how many days, whose, and what has no statement', new RegExp(`${n(lost)} trip days are missing from the whole record`).test(ans) && ans.includes(`${n(nm)} Uber bookings before 9 Feb 2026`), ans.slice(0, 260));
    const win = await page.evaluate(() => { const p = document.querySelector('[data-panel="cov-window"]'); return { svg: p?.querySelectorAll('svg').length || 0, names: [...(p?.querySelectorAll('h4') || [])].map((h) => h.textContent) }; });
    check('the chosen dates day by day: one chart per source, each under its name', win.svg === all.sources.length && new Set(win.names).size === all.sources.length, JSON.stringify(win));
    const sets = await page.evaluate(() => [...document.querySelectorAll('[data-panel="cov-datasets"] tbody tr')].map((r) => r.textContent.replace(/\s+/g, ' ')));
    check('every data set has a row, trips and the rest; the one that stopped says since when', ['Uber trips', 'Hotel trips', 'CABMAN positions', 'Safety alerts', 'Yango earnings'].every((k) => sets.some((r) => r.startsWith(k)))
      && /^Yango earnings.*21 of 32.*11 days.*11 days/.test(sets.find((r) => r.startsWith('Yango earnings')) || ''), JSON.stringify(sets.find((r) => r.startsWith('Yango earnings'))));
    const sc = await page.evaluate(() => { const p = document.querySelector('[data-panel="cov-uber"]');
      return p ? { dots: p.querySelectorAll('svg circle.sc-dot').length, ref: !!p.querySelector('svg .sc-ref') } : null; });
    check('Uber says against we hold: a dot per report Uber answered, the line where they agree', sc && sc.ref && sc.dots === ver.windows.filter((w) => !w.error && w.uber_rows != null && w.our_rows != null).length, JSON.stringify(sc));
    const mt = await page.evaluate(() => { const t = document.querySelector('[data-panel="cov-uber"] table'); return { rows: [...t.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent.trim())), foot: [...t.querySelectorAll('tfoot td, tfoot th')].map((c) => c.textContent.trim()) }; });
    check('the check is one row per month, both fleets in it, and a total the weeks are never added to', mt.rows.length === new Set(months.map((w) => w.window_from)).size
      && mt.foot.includes(n(months.reduce((x, r) => x + r.uber_rows, 0))) && mt.foot.includes(n(months.reduce((x, r) => x + r.our_rows, 0))), JSON.stringify(mt));
    const why = await page.evaluate(() => [...document.querySelectorAll('#view .panel[id^="src-"]')].flatMap((p) => { const hs = [...p.querySelectorAll('thead th')].map((h) => h.textContent.replace(/[↑↓]/g, '').trim()); const i = hs.indexOf('Why missing');
      return i < 0 ? [] : [...p.querySelectorAll('tbody tr')].map((tr) => tr.children[i].textContent.trim()); }));
    check('each gap says why it is missing, in words', why.length > 0 && why.every((w) => /^(The provider returned nothing|The request failed|Never requested)/.test(w)), JSON.stringify(why));
    check('no date on the page is written as a database writes it', !/\b20\d\d-\d\d-\d\d\b/.test(await txtOf(page, '#view')), (await txtOf(page, '#view')).match(/.{20}\b20\d\d-\d\d-\d\d\b/)?.[0]);
    const H = s.heads;
    check('order: 00 → data sets → by day → Uber check → extra → no statement → … → the calendars → †', JSON.stringify(H.slice(1, 6)) === JSON.stringify(['Every data set, from its first day to yesterday',
      'Bookings stored on each day, by source', 'Checked against Uber’s own report', 'Extra trips we hold', 'Bookings with no earnings statement']) && /^† /.test(H.at(-1)), JSON.stringify(H));
    const ab = Object.fromEntries(s.abs.map((x) => [x.label, x]));
    check('†: bookings with no money (counted), ratings before we asked, a day that came half full', (nm ? ab['Bookings with no money']?.fig === n(nm) : ab['Bookings with no money']?.none)
      && !!ab['Ratings before we first asked'] && ab['A day that came half full']?.fig === 'Uber only', JSON.stringify(s.abs.map((x) => [x.label, x.fig])));
    await ctx.close();
  }
  {
    /* The window's calendar unreadable (synthetic): the tile absent with its
       reason, and the charts say why they are not drawn. */
    const { ctx, page } = await open('arkiv', 'coverage', { fixtures: { '/api/coverage/calendar': (q, real) => (q.from === '2000-01-01' ? real : null) } });
    await page.waitForFunction(() => document.querySelectorAll('#view .cband .kpi').length >= 7, null, { timeout: 8000 }).catch(() => {});
    const s = await shape(page);
    const k = Object.keys(s.na).find((l) => /^Missing trip days in these dates/.test(l));
    check('the window unreadable: its tile absent with the true reason', !!k && s.na[k] === 'the calendar for these dates could not be read', JSON.stringify(s.na));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'coverage', { width: 390 });
    check('#coverage at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #providers and one field's page ══════════════════════════════════════
   Rewritten 2026-12-25 (side stage). Tried: personalField() always false fails
   "no name, plate or id". Where a field is held and what an answer was are the
   server's: test/provider_fields.test.mjs takes those rules out one by one. */
if (want('providers')) {
  console.log('\n#providers');
  {
    const { ctx, page, answer } = await open('arkiv', 'providers');
    const s = await shape(page);
    const d = answer('/api/probe/results');
    const ends = d.surfaces.filter((x) => !x.retired && !x.check);
    const ok = ends.filter((x) => x.outcome === 'data' || x.outcome === 'empty');
    const add = (l, k) => l.reduce((a, x) => a + (x[k] || 0), 0);
    check('00: how many endpoints responded with data is the hero', s.hero === 'Responding with data' && s.values['Responding with data'] === `${ok.length} of ${ends.length}`, JSON.stringify([s.hero, s.values]));
    check('refused and not reachable are told apart', s.values['Refused or not reachable'] === n(ends.length - ok.length) && /^5 refused, 2 not reachable$/.test(s.subs['Refused or not reachable'] || ''), s.subs['Refused or not reachable']);
    check('fields not stored: counted by where each one is, and how many sit in the original record', s.values['Fields not stored'] === n(add(ends, 'record_n') + add(ends, 'dropped_n'))
      && (s.subs['Fields not stored'] || '').startsWith(`${add(ends, 'record_n')} are`), JSON.stringify([s.values['Fields not stored'], s.subs['Fields not stored']]));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    check('the band says every provider has a login set', /all 6 providers have a login set/.test(await txtOf(page, '#view .cband .sechd')), await txtOf(page, '#view .cband .sechd'));
    const ans = await txtOf(page, '#pageAnswer');
    check('the first line: how many responded, and the money that is on no page', ans.includes(`${ok.length} of ${ends.length} endpoints responded with data`) && /Bolt’s cancellation fee/.test(ans) && /Ask Bolt to add Ecosine to our login/.test(ans), ans.slice(0, 400));
    check('order: 00 → money → endpoints by provider → refused → every field → yes or no → †', JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Money fields: what reaches the books', 'Endpoints by provider',
      'Refused or not reachable', 'Every field, endpoint by endpoint', 'Yes or no, asked with the check', '† What this page does not know']), JSON.stringify(s.heads));
    const rowsOf = (key) => page.evaluate((k) => [...document.querySelectorAll(`[data-panel="${k}"] tbody tr`)].map((r) => [...r.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim())), key);
    const money = await rowsOf('prov-money');
    check('the money: Bolt’s tip is stored, its cancellation fee is in the original record only, its earnings unknown', money.some((r) => r[1] === 'Tip' && r[3] === 'Stored') && money.some((r) => r[1] === 'Cancellation fee' && r[3] === 'Original record only')
      && money.some((r) => r[1] === 'Company earnings' && r[3] === 'Unknown'), JSON.stringify(money));
    const no = await rowsOf('prov-refused');
    check('never reached is not "answered 200": CABMAN says no connection (timeout)', no.filter((r) => /^CABMAN/.test(r[0])).every((r) => r[2] === 'No connection (timeout)') && !/error body/i.test(await txtOf(page, '#view')), JSON.stringify(no));
    check('a refusal inside a 200 is a refusal: Bolt, Ecosine, with the reason', no.filter((r) => /Ecosine/.test(r[1]) && /does not cover this company/.test(r[2])).length === 2, JSON.stringify(no));
    const foot = await page.evaluate(() => [...document.querySelectorAll('[data-panel="prov-endpoints"] tfoot td, [data-panel="prov-endpoints"] tfoot th')].map((c) => c.textContent.trim()));
    check('endpoints by provider: a total under every column', foot.includes(n(ends.length)) && foot.includes(n(add(ends, 'sent_n'))) && foot.includes(n(add(ends, 'record_n'))), JSON.stringify(foot));
    check('an answer from before each fleet was asked apart is named and not counted', /Not counted: 1 answer from 25 Aug 2026/.test(await txtOf(page, '[data-panel="prov-endpoints"]')));
    const closed = await page.evaluate(() => ({ n: document.querySelectorAll('.pv-ep').length, open: document.querySelectorAll('.pv-ep[open]').length, on: document.querySelector('[data-panel="prov-fields"] .chip.on')?.dataset.prov }));
    check('one provider at a time, every endpoint closed', closed.n === ends.filter((x) => x.provider === closed.on).length && closed.open === 0, JSON.stringify(closed));
    await page.click('[data-panel="prov-fields"] .chip[data-prov="yango"]');
    await page.evaluate(() => document.querySelectorAll('.pv-ep').forEach((x) => { x.open = true; }));
    const y = await page.evaluate(() => [...document.querySelectorAll('.pv-ep tbody tr')].map((r) => [...r.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim())));
    check('Yango’s ledger: kind, time, order, driver and currency are stored, under our own names', ['category_id', 'event_at', 'order_id', 'driver_profile_id', 'currency_code'].every((k) => /^Stored/.test(y.find((r) => r[0] === k)?.[5] || '')), JSON.stringify(y.slice(0, 8)));
    check('no name, plate or id is printed as an example; a kind is', y.find((r) => r[0] === 'driver_profile.name')?.[4] === 'not shown' && !/Test Driver One/.test(await txtOf(page, '#view')) && /platform_ride_fee/.test(y.find((r) => r[0] === 'category_id')?.[4] || ''), JSON.stringify(y.map((r) => [r[0], r[4]])));
    await page.click('#pvUnkept');
    const left = await page.evaluate(() => { document.querySelectorAll('.pv-ep').forEach((x) => { x.open = true; }); return [...document.querySelectorAll('.pv-ep tbody tr')].map((r) => r.children[5].textContent.trim()); });
    check('"only the fields that are not stored" leaves only those', left.length > 0 && left.every((t) => !/^Stored/.test(t)), JSON.stringify(left));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'providers/uber/drivers/firstName');
    const r = await page.evaluate(() => ({ h: document.querySelector('#view .panel h3')?.textContent, rows: document.querySelectorAll('#view tbody tr').length, t: document.querySelector('#view .panel')?.textContent,
      crumb: !!document.querySelector('#view p.cap a.lnk[href="#providers"]') }));
    check('one field’s page: the way back, where the field is held, and a name’s values not shown', r.crumb && r.h === 'firstName' && r.rows === 0 && /Stored: held from Uber/.test(r.t) && /values are not shown/.test(r.t), JSON.stringify(r));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'providers/hotel/trip-report/paymentMethod');
    const r = await page.evaluate(() => ({ rows: document.querySelectorAll('#view tbody tr').length }));
    check('…and a field with a few kinds lists them', r.rows > 0, JSON.stringify(r));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'providers', { width: 390 });
    check('#providers at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #settings ════════════════════════════════════════════════════════════ */
if (want('settings')) {
  console.log('\n#settings');
  const chips = (page) => page.evaluate(() => ({
    tags: [...document.querySelectorAll('[data-panel="credentials"] .setrow .tag')].map((t) => t.className),
    pills: [...document.querySelectorAll('[data-panel="credentials"] .setrow .pill')].map((t) => ({ c: t.className, t: t.textContent.trim() })),
    formKpis: document.querySelectorAll('[data-panel="credentials"] .kpis > .kpi').length,
    rows: document.querySelectorAll('[data-panel="credentials"] .setrow').length,
    buttons: ['#saveAll', '#runInc', '#runBack', '#runProbe', '#runAnalyst'].filter((x) => document.querySelector(x)).length,
  }));
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    /* Two credentials with an expiry (synthetic): one expired, one in five
       days — the band, the bars and the chips all have something to say. */
    const exp = (q, real) => (real || []).map((d, i) => (i === 0 ? { ...d, expiry: { expired: true, expires_at: new Date(Date.now() - 3 * 864e5).toISOString(), days_left: -3 } }
      : i === 1 ? { ...d, expiry: { expired: false, expires_at: new Date(Date.now() + 5 * 864e5).toISOString(), days_left: 5 } } : d));
    const { ctx, page, answer } = await open('arkiv', 'settings', { fixtures: { '/api/settings': exp } });
    await page.waitForFunction(() => document.querySelectorAll('#view .cband .kpi').length >= 5, null, { timeout: 8000 }).catch(() => {});
    const s = await shape(page);
    const defs = answer('/api/settings');
    check('00 → needs a person → days left → paste → who may change it → the form → what was run → clean-up → †', JSON.stringify(s.heads.slice(0, 7)) === JSON.stringify(['At a glance',
      'Needs a person', 'Days left on each credential that expires', 'Paste a credential, or drop its files', 'Admin access', 'Credentials', 'Run history'])
      && s.heads.some((h) => /^Data clean-up/.test(h)), JSON.stringify(s.heads));
    const set = (d) => d.configured || (d.seen_by || []).length;
    check('the tiles: expired (the hero), expires soonest, required and missing, set, set on the server', s.hero === 'Expired credentials' && s.values['Expired credentials'] === String(defs.filter((d) => d.expiry?.expired).length)
      && s.values['Credentials set'] === `${n(defs.filter(set).length)} of ${n(defs.length)}`
      && s.values['Required credentials missing'] === n(defs.filter((d) => !set(d) && !d.optional).length) && defs.some((d) => !set(d) && d.optional)
      && /^1 day left$/.test(s.values['Expires soonest'] || '') && s.values['Set on the server'] === n(defs.filter((d) => d.source === 'environment' || d.source === 'elsewhere').length), JSON.stringify(s.values));
    check('no tile wears a tone, none prints a bare dash', (await toned(page)).length === 0 && !s.bare.length);
    check('with no admin token set, the first thing on the band is a warning that anyone can change credentials',
      /^Anyone can change credentials/.test(await txtOf(page, '#view .cband #gateOpen')), await txtOf(page, '#view .cband #gateOpen'));
    const left = await bars(page, 'set-left');
    const gone = left.filter((x) => /^Expired/.test(x.v));
    check('days left: an expired key draws no bar, prints no "0", says how long ago; the others their days', gone.length === defs.filter((d) => d.expiry?.expired).length
      && gone.some((x) => x.v === 'Expired 3 days ago') && gone.every((x) => /width:0(\.0)?%/.test(x.fill)) && left.some((x) => x.v === '5 days left' && /--mk-fill/.test(x.fill)), JSON.stringify(left));
    const c = await chips(page);
    check('the form kept whole — every row, all five buttons — and its own tile row folded into the band', c.rows === defs.length && c.buttons === 5 && c.formKpis === 0, JSON.stringify(c));
    check('every chip says where the value is kept, in words; the expired one red with its "!"; no toned tag', c.tags.length === 0
      && c.pills.every((x) => (/^Expired/.test(x.t) ? /\bbad\b/.test(x.c) : x.c === 'pill' && ['Saved here', 'Server setting', 'Built-in default', 'Held by the collector', 'Not set'].includes(x.t))), JSON.stringify(c.pills));
    /* The defect: 55 of 102 rows were an unnamed box, because the reading layer
       folded the name with the hint. Tried by putting the name back in the
       hint's own <div> as plain text, without its <label>: this fails. */
    const named = await page.evaluate(() => [...document.querySelectorAll('[data-panel="credentials"] .setrow')].map((r) => {
      const l = r.querySelector('label'); const b = l?.getBoundingClientRect();
      return { t: l?.textContent.trim() || '', seen: !!b && b.width > 0 && b.height > 0 && !l.closest('[data-fx="fold"]'), box: !!(l && document.getElementById(l.htmlFor)) };
    }));
    check('every box in the form has its name and its key beside it, whatever the length of its hint', named.length === defs.length && named.every((x) => x.t && x.seen && x.box), JSON.stringify(named.filter((x) => !x.seen)));
    const btn = await txtOf(page, '#runBack');
    check('the full re-collection says how far back it goes, from the setting', btn === `Re-collect full history (${defs.find((d) => d.key === 'BACKFILL_MONTHS').value} months)`, btn);
    const runs = await page.evaluate(() => [...document.querySelectorAll('[data-panel="set-runs"] tbody tr')].map((r) => [r.children[0]?.textContent.trim(), r.children[1]?.textContent.trim()]));
    check('run history: the run and its number are two columns, the run in words', runs.length > 0 && runs.every(([a1, b1]) => /^[A-Z][a-z]/.test(a1) && /^\d+$/.test(b1)), JSON.stringify(runs));
    const ab = Object.fromEntries(s.abs.map((x) => [x.label, x]));
    check('†: whether a set credential is accepted, when one with no date expires', !!ab['Whether a set credential is accepted'] && !!ab['When the other credentials expire'], JSON.stringify(s.abs.map((x) => x.label)));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'settings', { width: 390 });
    check('#settings at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

/* ══ #notfound ════════════════════════════════════════════════════════════ */
if (want('notfound')) {
  console.log('\n#notfound');
  const look = (page) => page.evaluate(() => {
    const n = document.querySelector('#view .panel .note');
    return n ? { cls: n.className, text: n.textContent.trim(), dot: getComputedStyle(n, '::before').content,
      near: [...document.querySelectorAll('#view .panel p.cap a.ent')].map((a) => a.getAttribute('href')),
      panels: document.querySelectorAll('#view .panel').length } : null;
  });
  /* The Classic screen was removed (2026-12-25): the old skin's page is no
     longer reachable (index.html stamps Arkiv on every load), so its check
     went with it. */
  {
    const { ctx, page } = await open('arkiv', 'zzz-not-a-page');
    const r = await look(page);
    check('an ink notice: no error class, no red dot — a missing page is an absence, not a worse number', !!r && r.cls === 'note' && (r.dot === 'none' || r.dot === 'normal'), JSON.stringify(r));
    check('the sentence kept whole, and the fallback link', !!r && /^#zzz-not-a-page is not a page in this product, so there is nothing below to read\. Nothing has been filtered out/.test(r.text)
      && r.near.some((h) => /^#unit(\?|$)/.test(h)), JSON.stringify(r));
    check('nothing else drawn under it', !!r && r.panels === 1, JSON.stringify(r));
    await ctx.close();
  }
  {
    /* A renamed page: #hotels is matched on the LABEL to the page that holds the hotel channel. */
    const { ctx, page } = await open('arkiv', 'hotels');
    const r = await look(page);
    check('the closest destinations kept: #hotels names a real page by its label', !!r && r.near.length >= 2 && r.near.some((h) => !/^#unit(\?|$)/.test(h)), JSON.stringify(r));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('arkiv', 'zzz-not-a-page', { width: 390 });
    check('#notfound at 390: nothing scrolls sideways', (await shape(page)).overflowX <= 0);
    await ctx.close();
  }
}

await done();

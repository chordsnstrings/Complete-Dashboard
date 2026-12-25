/* The page phase, section "Money" — each page under the contract.
   ═══════════════════════════════════════════════════════════════════════════
   docs/UI-REDESIGN-PLAN.md §4 (Money), the operator's rulings (§1) and the
   house principle. For every converted page: the contract's shape under the
   skin, its figures against the answer the page itself received, and its
   absences with their true reasons.

   The Classic screen was removed (2026-12-25; index.html stamps Arkiv on
   every load and no longer reads ?skin=). Its "old skin" checks went with
   it, and test/arkiv_classic_frozen.test.mjs too. Where an Arkiv page was
   held to what the Classic page drew — #unit's tile keys and ledger
   captions, #revenue's tone classes — it is now held to the answer those
   are drawn from (economics.js, revenue.js), or, for a key that is a
   constant of the module, to the list the Classic page carried on the last
   commit that had it: with no second skin, a cross-skin comparison would
   only compare the Arkiv page with itself.

   Synthetic data only: the mock, and fixtures built here. */
import { harness, shape } from './arkiv_pages.mjs';

const { check, start, open, done } = harness('Arkiv page phase — Money');
await start();

/* money() as the pages print it: two decimals, separators, always. */
const aed = (n) => `${Number(n) < 0 ? '−' : ''}AED ${Math.abs(Number(n)).toLocaleString('en-US',
  { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const txtOf = (page, sel) => page.evaluate((s) => {
  const n = document.querySelector(s);
  return n ? n.textContent.replace(/\s+/g, ' ').trim() : '';
}, sel);
const toned = (page) => page.evaluate(() => [...document.querySelectorAll('#view .kpis.glance > .kpi')]
  .filter((t) => /\bt-(good|warn|critical|serious)\b/.test(t.className)).map((t) => t.className));
const keys = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)]
  .map((t) => t.getAttribute('data-kpi')).filter(Boolean), sel);

/* ══ #unit — Revenue per car and driver ═══════════════════════════════════
   docs/MASTER-PLAN.md stage 2. The page reads the ledgers on Net Revenue
   (net=1). PROVED BY REVERTING, 2026-12-25: with the page asking without
   net=1, "the cars plus the line that names no car are the fleet's figure"
   and the platform table's total fail. */
console.log('\n#unit');
const UNIT_HEADS = ['At a glance', 'From the cars to the fleet’s Net Revenue', 'Revenue per Car-Day, less running cost',
  'Cars by revenue per earning day', 'How few cars bring in the revenue', 'Net Revenue per km, by platform',
  'Cars with the highest revenue per earning day', 'Cars with the lowest revenue per earning day',
  'Drivers with the highest revenue per day driven', 'Drivers with the lowest revenue per day driven',
  'Drivers by revenue per day driven', 'Days earned against revenue per day, one dot per car', 'What the cars did',
  'What the drivers did', 'Utilization of online hours', 'Insured cars with no revenue', '† What this page does not know'];
const UNIT_TILES = ['Revenue per Car-Day', 'Active Cars', 'Net Revenue attributed to cars', 'Revenue not linked to a car', 'Revenue per km',
  'Revenue per Trip', 'Revenue per Online Hour', 'Active Drivers', 'Idle Car-Days', 'Revenue forgone', 'Insured cars with no revenue'];
const stmt = (page, key) => page.evaluate((k) => [...document.querySelectorAll(`[data-panel="${k}"] .stmt tr`)].map((tr) => ({ kind: tr.className.replace('st-', ''),
  label: tr.querySelector('th').textContent.trim(), value: tr.querySelector('td.num').textContent.trim(), note: tr.querySelector('.st-n').textContent.trim() })), key);
const fil = (x) => Math.round(Number(String(x).replace('−', '-').replace(/[^0-9.-]/g, '')) * 100);
const ledgerCaps = (page) => page.evaluate(() => ['unit-cars-top', 'unit-cars-bottom', 'unit-drivers-top', 'unit-drivers-bottom']
  .map((k) => document.querySelector(`[data-panel="${k}"] .cap, [data-panel="${k}"] > p`)?.textContent.replace(/\s+/g, ' ').trim() || ''));
{
  const { ctx, page, answer } = await open('arkiv', 'unit');
  const s = await shape(page);
  const A = answer('/api/economics/assets'), D = answer('/api/economics/drivers'), inc = answer('/api/finance/income-statement'), ch = answer('/api/charging/sessions');
  const t = A.totals, dt = D.totals, np = t.not_placed;
  check('both ledgers were asked for Net Revenue', A.basis === 'net_revenue' && D.basis === 'net_revenue', `${A.basis} ${D.basis}`);
  check('the sections, in order', JSON.stringify(s.heads) === JSON.stringify(UNIT_HEADS), JSON.stringify(s.heads));
  const order = await page.evaluate(() => { const v = document.querySelector('#view');
    return [v.firstElementChild.className, v.children[1]?.firstElementChild?.className]; });
  check('the tab bar is kept, and 00 is the first thing under it', order[0].includes('tabs') && order[1] === 'cband', JSON.stringify(order));
  check('the first line answers the page: what a car brings in on a day it earns', (await txtOf(page, '.vdct-claim')) === `A car brings in ${aed(t.aed_per_earning_day)} on a day it earns`, await txtOf(page, '.vdct-claim'));
  check('Revenue per Car-Day leads, and every figure has its own tile', s.hero === 'Revenue per Car-Day' && s.values['Revenue per Car-Day'] === aed(t.aed_per_earning_day)
    && JSON.stringify(Object.keys(s.values)) === JSON.stringify(UNIT_TILES), JSON.stringify(Object.keys(s.values)));
  check('Idle Car-Days and Revenue forgone are two figures, and the second says over how many days',
    s.values['Idle Car-Days'] === String(t.idle_vehicle_days) && s.values['Revenue forgone'] === aed(t.forgone_at_own_rate) && s.subs['Revenue forgone'].includes(`over ${t.idle_days_priced} days`), JSON.stringify(s.subs));
  check('the hourly figure says how many drivers are measured', s.subs['Revenue per Online Hour'] === `${dt.people_with_availability} of ${dt.people} drivers measured`, s.subs['Revenue per Online Hour']);
  check('no tile sub-line runs to a paragraph', Object.values(s.subs).every((x) => x.length <= 60), JSON.stringify(s.subs));
  check('no tile wears a tone — a level is not better or worse', (await toned(page)).length === 0, JSON.stringify(await toned(page)));
  check('Active Cars, Active Drivers and Insured cars with no revenue open their lists', s.hrefs['Active Cars']?.startsWith('#cohort/unit-moved-unpaid')
    && s.hrefs['Active Drivers']?.startsWith('#cohort/unit-drove-unpaid') && s.hrefs['Insured cars with no revenue']?.startsWith('#cohort/unit-idle-documented'), JSON.stringify(s.hrefs));

  const adds = await stmt(page, 'unit-adds');
  const sum = (k) => adds.filter((x) => x.kind === k).reduce((a, x) => a + fil(x.value), 0);
  check('the cars plus the line that names no car are the fleet’s figure, to the fils', fil(adds[0].value) + fil(adds[1].value) === fil(adds.at(-1).value)
    && fil(adds.at(-1).value) === fil(t.fleet_net_revenue) && adds.at(-1).label === 'Net Revenue', JSON.stringify(adds));
  check('…and its parts add up to it, each with its reason', sum('of') === fil(np.net_revenue) && adds.filter((x) => x.kind === 'of').every((x) => x.note), JSON.stringify(adds));
  const cost = await stmt(page, 'unit-cost');
  const own = new Set(A.rows.map((r) => r.plate));
  const spent = ch.vehicles.filter((v) => own.has(v.plate)).reduce((a, v) => a + v.cost, 0);
  check('charging is joined: the cars’ own charging over the same earning days', fil(cost.find((x) => x.label === 'Less charging cost').value) === -Math.round(spent / t.earning_vehicle_days * 100), JSON.stringify(cost));
  check('every other cost says its true reason, and no profit is claimed', ['Less driver pay', 'Less Salik the fleet pays', 'Less garage work', 'Less lease and insurance', 'Contribution per Car-Day']
    .every((l) => { const x = cost.find((c) => c.label === l); return x && x.value === '—' && x.note; })
    && cost.find((c) => c.label === 'Less driver pay').note === inc.cost_of_revenue.lines.find((l) => l.key === 'driver_pay').absent_reason, JSON.stringify(cost));
  check('nothing on the page says there is no cost feed', !/No cost feed|holds no cost data/i.test(await txtOf(page, '#view')));

  const axes = (k) => page.evaluate((key) => [...document.querySelectorAll(`[data-panel="${key}"] .ax-t`)].map((x) => x.textContent.trim()), k);
  check('the three charts name both axes', JSON.stringify([await axes('unit-hist'), await axes('unit-phist'), await axes('unit-conc')])
    === JSON.stringify([['Number of cars', 'AED per earning day'], ['Number of drivers', 'AED per day driven'], ['Share of Net Revenue, running total', 'Cars, highest revenue first']]));
  const money = A.rows.filter((r) => r.money > 0).map((r) => r.money);
  const top = Math.min(20, money.length), pc = (money.slice(0, top).reduce((a, x) => a + x, 0) / money.reduce((a, x) => a + x, 0) * 100).toFixed(1);
  check('the curve’s reading is stated under its title', (await txtOf(page, '[data-panel="unit-conc"] p.cap')) === `The top ${top} cars bring in ${pc}% of the Net Revenue on cars.`, await txtOf(page, '[data-panel="unit-conc"] p.cap'));
  const chan = await page.evaluate(() => { const x = document.querySelector('[data-panel="unit-chan"] table');
    return { rows: [...x.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent.trim())), foot: [...x.querySelectorAll('tfoot td')].map((c) => c.textContent.trim()) }; });
  check('per km is one basis on every platform, and its total is the cars’ Net Revenue', chan.rows.length === A.by_platform.length
    && fil(chan.foot[1]) === fil(t.money) && chan.rows.reduce((a, r) => a + fil(r[1]), 0) === fil(t.money), JSON.stringify(chan));
  const perDay = A.rows.map((r) => r.aed_per_earning_day).filter((x) => x != null).map(Number).sort((a, b) => a - b);
  const hist = await txtOf(page, '[data-panel="unit-hist"]');
  check('the spread is over every car with a daily rate, with the middle car and the fleet’s rate', hist.includes(`${perDay.length} cars that earned`)
    && hist.includes(`The middle car brings in ${aed(perDay[Math.floor(perDay.length / 2)])} a day`) && hist.includes(`The fleet’s rate is ${aed(t.aed_per_earning_day)}`), hist);
  /* The floor is the window's (economics.js): ten earning days, or a third of a shorter one. */
  const wDays = A.window_days || 30;
  const gate = Math.max(1, Math.min(10, Math.ceil(wDays / 3)));
  const nD = (n, noun) => `${n === 1 ? 'one' : n} ${noun}${n === 1 ? '' : 's'}`;
  const caps = await ledgerCaps(page);
  check('the four ranked lists say the floor of days they use', caps[0].startsWith(`Cars with at least ${nD(gate, 'earning day')}`) && caps[1].includes(nD(gate, 'earning day'))
    && caps[2].startsWith(`Drivers with at least ${nD(gate, 'day')} driven`) && caps[3].startsWith(`At least ${nD(gate, 'day')} driven`), JSON.stringify(caps));
  const fit = await page.evaluate(() => ['unit-drivers-top', 'unit-drivers-bottom', 'unit-cars-top', 'unit-cars-bottom'].map((k) => { const w = document.querySelector(`[data-panel="${k}"] .tscroll`); return w.scrollWidth - w.clientWidth; }));
  check('the four ranked lists fit at 1440 without a sideways scroll', fit.every((x) => x <= 1), fit.join());
  check('Online hours has its own column', await page.evaluate(() => [...document.querySelectorAll('[data-panel="unit-drivers-top"] th')].some((h) => h.textContent.trim() === 'Online hours')));
  const did = await page.evaluate(() => ['unit-cars-did', 'unit-people-did', 'unit-hours'].map((k) => [...document
    .querySelectorAll(`[data-panel="${k}"] .hb`)].map((h) => [h.querySelector('.k').textContent.trim(), h.querySelector('.v').textContent.replace(/\s+/g, ' ').trim()])));
  check('what the cars did: earned, moved with no revenue, never moved — the answer’s totals',
    did[0].map(([, v]) => v.split(' ')[0]).join() === [t.earning, t.moved_unpaid, t.still].join(), JSON.stringify(did[0]));
  check('what the drivers did: the answer’s totals', did[1].map(([, v]) => v.split(' ')[0]).join() === [dt.earning, dt.drove_unpaid, dt.idle].join(), JSON.stringify(did[1]));
  check('…and each says who is counted', (await txtOf(page, '[data-panel="unit-cars-did"]')).includes(`${t.vehicles} cars on the fleet list`)
    && (await txtOf(page, '[data-panel="unit-people-did"]')).includes('everybody who drove in these dates, or whose platform account was in a payout file'));
  const hrs = await txtOf(page, '[data-panel="unit-hours"]');
  check('utilization is hours with a passenger over hours online, for the measured drivers', did[2].length === 2 && hrs.includes(`Measured for ${dt.people_with_availability} of ${dt.people} drivers`)
    && hrs.includes(`Utilization ${((dt.measured_hours_online - dt.measured_idle_h) / dt.measured_hours_online * 100).toFixed(1)}%`), hrs);
  const dead = await txtOf(page, '[data-panel="unit-dead"]');
  check('the documents are said in words, and tracker journeys are defined', /Expires (today|in \d+ days?)/i.test(dead) && dead.includes('Tracker journeys are drives the car’s own tracker recorded'), dead.slice(0, 500));
  check('the map is folded away, and drawn when it is opened', await page.evaluate(async () => { const d = document.querySelector('details[data-panel="unit-map"]'); const shut = !d.open && !d.querySelector('.legend');
    d.open = true; await new Promise((r) => setTimeout(r, 2500)); return shut && !!d.querySelector('.legend'); }));
  const leg = await page.evaluate(() => [...document.querySelectorAll('[data-panel="unit-map"] .legend i')]
    .map((i) => ({ cls: i.className, bg: getComputedStyle(i).backgroundColor, ring: getComputedStyle(i).boxShadow })));
  check('the map\'s legend is by FORM: an ink dot, the negative dot, and the absence outline for a car that never moved',
    leg.length === 3 && leg[2].cls.includes('ak-sw-out') && leg[2].bg === 'rgba(0, 0, 0, 0)' && /inset/.test(leg[2].ring)
    && leg[0].bg !== leg[1].bg, JSON.stringify(leg));
  check('the † band: the costs, the idle days, the measured drivers, the trips with no fare', s.abs.length === 4 && s.abs[0].none && s.abs[1].fig === aed(t.forgone_at_own_rate)
    && s.abs[2].fig === `${dt.people_with_availability} of ${dt.people}` && s.abs[3].fig === String(t.no_fare_trips), JSON.stringify(s.abs));
  check('three highlights at most: the hero, the busiest band, the measured drivers', s.hl === 3, String(s.hl));
  check('the colophon counts the cars that earned and the money', s.colophon.includes(`${t.earning} of ${t.vehicles} cars earned`) && s.colophon.includes(aed(t.money)), s.colophon);
  check('no sideways scroll at 1440', s.overflowX <= 0, String(s.overflowX));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'unit', { width: 390, scheme: 'dark' });
  const s = await shape(page);
  check('390, dark: every section, no sideways scroll', s.heads.length === UNIT_HEADS.length && s.overflowX <= 0, `${s.heads.length} ${s.overflowX}`);
  await ctx.close();
}
/* An investor's fares are every driver's Net Revenue and not the company's:
   the page says both, and with nobody marked there is no such line. */
{
  const inv = (_q, real) => ({ ...real, net_revenue: real.net_revenue - 1000, investors: { people: 1, net_revenue_all_drivers: real.net_revenue, net_revenue: 1000, by_platform: [], fees: { value: null } } });
  const { ctx, page } = await open('arkiv', 'unit', { fixtures: { '/api/finance/income-statement': inv } });
  const x = await stmt(page, 'unit-adds');
  check('with an investor the total is named for every driver, and the company’s follows', x.some((l) => l.label === 'Net Revenue, all drivers') && x.some((l) => l.label.startsWith('Investor drivers') && l.value === '−AED 1,000.00')
    && x.at(-1).label === 'Net Revenue', JSON.stringify(x));
  await ctx.close();
}
/* The ranked lists prune a column nobody on the list has; the reason is the
   list's own, beside how many drivers are measured. */
{
  const noHours = (_q, real) => ({ ...real, rows: real.rows.map((r) => ({ ...r, measured_hours_online: null, measured_idle_h: null, aed_per_measured_hour: null })) });
  const a = await open('arkiv', 'unit', { fixtures: { '/api/economics/drivers': noHours } });
  const dt = a.answer('/api/economics/drivers').totals;
  const wa = await txtOf(a.page, '[data-panel="unit-drivers-bottom"] .pbody');
  check('a list with no measured hours says so of the list, and counts who is measured',
    wa.includes('none of the drivers on this list has measured online hours') && wa.includes(`measured for ${dt.people_with_availability} of ${dt.people} drivers`)
    && !wa.includes('for anyone in these dates'), wa.slice(0, 400));
  await a.ctx.close();
}

/* ══ #unit/assets — Every car ═════════════════════════════════════════════ */
console.log('\n#unit/assets');
const footOf = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#view table tfoot td')].map((c, i) => [document.querySelectorAll('#view table thead th')[i].dataset.key, c.textContent.trim()])));
{
  const { ctx, page, answer } = await open('arkiv', 'unit/assets');
  const s = await shape(page);
  const A = answer('/api/economics/assets');
  const t = A.totals;
  const r = await page.evaluate(() => ({
    order: [document.querySelector('#view').firstElementChild.className, document.querySelector('#view').children[1]?.firstElementChild?.className],
    ref: !!document.querySelector('#view svg .sc-ref'),
    search: !!document.querySelector('#view input[type="search"], #view input[type="text"]'),
    rows: document.querySelectorAll('#view table tbody tr').length,
  }));
  check('the tab bar, then 00', r.order[0].includes('tabs') && r.order[1] === 'cband', JSON.stringify(r.order));
  check('all six tiles, Net Revenue the hero with the answer\'s total, none toned',
    s.glance === 6 && s.hero === 'Net Revenue attributed to cars' && s.values['Net Revenue attributed to cars'] === aed(t.money) && (await toned(page)).length === 0, JSON.stringify(s.values));
  check('Moved, Never moved and Insured cars with no revenue open their lists',
    ['Moved, no revenue', 'Never moved', 'Insured cars with no revenue'].every((l) => s.hrefs[l]?.startsWith('#cohort/')), JSON.stringify(s.hrefs));
  check('the search is kept, and the table holds every car', r.search && r.rows === A.rows.length, JSON.stringify(r));
  const f = await footOf(page);
  check('the total row is the tile’s figure, and its rates are the fleet’s', fil(f.money) === fil(t.money) && fil(f.aed_per_km) === fil(t.aed_per_km) && fil(f.aed_per_earning_day) === fil(t.aed_per_earning_day) && fil(f.aed_per_trip) === fil(t.aed_per_trip), JSON.stringify(f));
  await page.click('#view .toolbar .chip[data-b="earning"]');
  check('a filter re-adds the total row and says how many cars it is over', (await footOf(page)).plate === `${t.earning} cars shown`, JSON.stringify(await footOf(page)));
  const cap = await page.evaluate(() => [...document.querySelectorAll('#view .panel')].map((c) => c.textContent).find((x) => /per km \(the line\)/.test(x)) || '');
  check('the line the caption describes is drawn, at the fleet\'s own rate', r.ref && cap.includes(`${aed(t.aed_per_km)} per km (the line)`), cap);
  check('the colophon', s.colophon.includes(`${A.rows.length} cars`) && s.colophon.includes(aed(t.money)), s.colophon);
  check('no sideways scroll at 1440', s.overflowX <= 0, String(s.overflowX));
  await ctx.close();
}

/* ══ #unit/drivers — Every driver ═════════════════════════════════════════ */
console.log('\n#unit/drivers');
{
  const { ctx, page, answer } = await open('arkiv', 'unit/drivers');
  const s = await shape(page);
  const D = answer('/api/economics/drivers');
  const dt = D.totals;
  check('eight tiles, Net Revenue the hero with the answer\'s total, none toned',
    s.glance === 8 && s.hero === 'Net Revenue attributed to drivers' && s.values['Net Revenue attributed to drivers'] === aed(dt.money) && (await toned(page)).length === 0, JSON.stringify(s.values));
  check('…and Not placed on any driver beside it: the two are the fleet’s figure', fil(s.values['Not placed on any driver']) + fil(dt.money) === fil(dt.fleet_net_revenue), JSON.stringify(s.values));
  check('Revenue per Online Hour names the drivers it is computed over', s.values['Revenue per Online Hour'] === aed(dt.aed_per_measured_hour)
    && s.subs['Revenue per Online Hour'].startsWith(`${dt.people_with_availability} of ${dt.people} drivers measured`), s.subs['Revenue per Online Hour']);
  check('Drove, no fare and No completed trip open their lists', s.hrefs['Drove, no fare']?.startsWith('#cohort/unit-drove-unpaid')
    && s.hrefs['No completed trip']?.startsWith('#cohort/unit-earned-nothing'), JSON.stringify(s.hrefs));
  check('the table holds every driver, and its total row is the tile’s figure', (await page.$$eval('#view table tbody tr', (x) => x.length)) === D.rows.length && fil((await footOf(page)).money) === fil(dt.money), JSON.stringify(await footOf(page)));
  check('the colophon', s.colophon.includes(`${D.rows.length} drivers`) && s.colophon.includes(aed(dt.money)), s.colophon);
  await ctx.close();
}
{
  const none = (_q, real) => ({ ...real, totals: { ...real.totals, aed_per_measured_hour: null, measured_hours_online: null, people_with_availability: 0 } });
  const { ctx, page } = await open('arkiv', 'unit/drivers', { fixtures: { '/api/economics/drivers': none } });
  const s = await shape(page);
  check('with nothing measured, Revenue per Online Hour is ABSENT with the reason, not a dash',
    s.na['Revenue per Online Hour'] === 'no online hours were measured for anyone in these dates' && s.bare.length === 0, JSON.stringify(s.na));
  await ctx.close();
}

/* ══ #revenue — Money by platform ═════════════════════════════════════════ */
console.log('\n#revenue');
const REV_HEADS = ['At a glance', 'What each channel is accounted on', 'How many bookings each channel filed',
  'Uber’s money, six ways', 'Money by channel', 'What the platforms added', 'What the platforms took out',
  'Channels whose money is not collected', 'The payout, broken down', '† What this page does not know'];
const revRead = (page) => page.evaluate(() => {
  const t = (n) => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
  const tbl = document.querySelector('[data-panel="rev-accounted"]') ? [...document.querySelectorAll('#view table')]
    .find((x) => /Report a fare/i.test(x.querySelector('thead')?.textContent || '')) : null;
  return {
    first: document.querySelector('#view .stack')?.firstElementChild?.className,
    vfig: t(document.querySelector('.cband .vdct-fig > b')),
    tones: [...document.querySelectorAll('#view .kpis .kpi')].map((k) => [t(k.querySelector('.l')), (k.className.match(/t-\w+/) || [''])[0]]),
    acc: [...document.querySelectorAll('[data-panel="rev-accounted"] .hb')].map((h) => [t(h.querySelector('.k')), t(h.querySelector('.v')),
      h.querySelector('.fill').className]),
    six: [...document.querySelectorAll('[data-panel="rev-six"] .hb')].map((h) => [t(h.querySelector('.k')), t(h.querySelector('.v'))]),
    head: tbl ? [...tbl.querySelectorAll('thead th')].map(t) : [],
    rows: tbl ? [...tbl.querySelectorAll('tbody tr')].map((tr) => [tr.className, t(tr.querySelector('td'))]) : [],
    added: document.querySelectorAll('[data-panel="rev-added"] .hb').length,
    took: [...document.querySelectorAll('[data-panel="rev-took"] .hb .v')].map(t),
    dropped: t(document.querySelector('.cband .rev-dropped')),
  };
});
/* The Classic screen was removed (2026-12-25): its tile row and its Basis
   and Why columns are no longer reachable. The tone classes the Arkiv tiles
   were held to "as the old page had them" are worked out from the answer,
   as revenue.js does, below. */
{
  const { ctx, page, answer } = await open('arkiv', 'revenue');
  const s = await shape(page);
  const r = await revRead(page);
  const d = answer('/api/revenue');
  const t = d.totals;
  const live = d.platforms.filter((x) => (+x.bookings || 0) > 0);
  check('the section order is the plan\'s: 00, accounted by channel, bookings beside Uber six ways, the table, '
    + 'the leaf lines, the payout tree, †', JSON.stringify(s.heads) === JSON.stringify(REV_HEADS), JSON.stringify(s.heads));
  check('00 leads the page and the verdict is its statement', r.first === 'cband' && s.vdctIn00, r.first);
  check('all seven tiles, Accounted for the hero with the answer\'s total (the verdict\'s figure here is a count)',
    s.glance === 7 && s.hero === 'Accounted for' && s.values['Accounted for'] === aed(t.accounted) && r.vfig !== s.values['Accounted for'],
    JSON.stringify([r.vfig, s.values]));
  /* revenue.js: Accounted for is toned by how much of the window is dark
     (or under-covered), the no-money tile by whether any booking is dark or
     under-covered; the five between carry no tone. */
  const tAcc = t.dark_pct == null ? ''
    : `t-${t.dark_pct >= 50 ? 'critical' : (t.dark_pct >= 10 || (t.undercovered_pct || 0) >= 10) ? 'warn' : 'good'}`;
  const tDark = `t-${t.dark_bookings ? 'critical' : t.undercovered_bookings ? 'warn' : 'good'}`;
  const revTones = [['Accounted for', tAcc], ['Fares charged', ''], ['Paid into the bank', ''], ['On-trip revenue', ''],
    ['Cash the platforms report', ''], ['Tips', ''], ['Bookings with no money value', tDark]];
  check('…each tile keeps its tone class (the plan: labels, sub-lines and tone classes kept)',
    JSON.stringify(r.tones) === JSON.stringify(revTones), JSON.stringify([r.tones, revTones]));
  check('01: one bar per channel, its best figure and basis; a channel with none is the OUTLINE with its reason',
    r.acc.length === live.length && live.every((p) => {
      const row = r.acc.find(([k]) => k.startsWith(p.platform === 'hotel' ? 'Hotel' : p.platform[0].toUpperCase() + p.platform.slice(1)));
      return row && (p.best == null ? /hb-outline/.test(row[2]) && row[1] === p.basis_note : row[1] === aed(p.best));
    }), JSON.stringify(r.acc));
  const u = live.find((p) => p.platform === 'uber');
  check('03: Uber six ways, every figure the answer filed, the counted one marked',
    r.six.every(([k, v]) => v === aed(u[{ 'Fares on the trips': 'fares', 'Statement gross': 'statement_gross',
      'Statement net': 'statement_net', 'Paid into the bank': 'payouts', 'Service fee Uber kept': 'statement_fees',
      'Cash taken at the kerb': 'statement_cash' }[k.replace(' · counted', '')]])) && r.six.length >= 4, JSON.stringify(r.six));
  check('the channel table: one line of figures a row, Basis and Why on a full-width line beneath it',
    !r.head.includes('Basis') && !r.head.includes('Why') && r.rows.filter(([c]) => c === 'rev-why').length === live.length
    && r.rows.every(([c], i) => (i % 2 ? c === 'rev-why' : c !== 'rev-why')), JSON.stringify(r.rows));
  /* Sorted, the second line must follow ITS channel, not the row index. */
  await page.evaluate(() => [...document.querySelectorAll('#view table thead th')].find((th) => /^Bookings/.test(th.textContent.trim()))
    ?.querySelector('button, .sortbtn, [role="button"]')?.click() || [...document.querySelectorAll('#view table thead th')]
    .find((th) => /^Bookings/.test(th.textContent.trim()))?.click());
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => {
    const tbl = [...document.querySelectorAll('#view table')].find((x) => /Report a fare/i.test(x.querySelector('thead')?.textContent || ''));
    return [...tbl.querySelectorAll('tbody tr')].map((tr) => [tr.className, tr.className === 'rev-why'
      ? tr.textContent.replace(/\s+/g, ' ').trim() : tr.querySelector('td').textContent.trim()]);
  });
  const pairs = [];
  for (let i = 0; i + 1 < after.length; i += 2) pairs.push([after[i][1], after[i + 1][1]]);
  check('…and after a sort each second line is still its own channel\'s', pairs.length === live.length && pairs.every(([name, why]) => {
    const p = live.find((x) => x.platform.toLowerCase() === name.toLowerCase());
    return p && why.includes(p.basis_note.slice(0, 40));
  }), JSON.stringify(pairs.map(([n, w]) => [n, w.slice(0, 60)])));
  check('the leaf lines: eight at most each way, what was taken out signed', r.added <= 8 && r.took.every((v) => v.startsWith('−')),
    JSON.stringify(r.took));
  check('the † band: under-covered bookings, the bank line, channels with neither, channels silent',
    s.abs.length === 4 && s.abs[0].fig === String(t.undercovered_bookings || 0) && s.abs[2].fig.endsWith(`of ${live.length}`),
    JSON.stringify(s.abs));
  check('the colophon', s.colophon.includes(`${t.bookings.toLocaleString('en-US')} bookings`) && s.colophon.includes(aed(t.accounted)), s.colophon);
  check('no sideways scroll at 1440', s.overflowX <= 0, String(s.overflowX));
  await ctx.close();
}
/* Ruling 7: when the verdict's figure IS the accounted total, the tile that
   printed it a second time is not drawn, and its split is kept in words. */
{
  const priced = (_q, real) => ({ ...real, platforms: real.platforms.map((p) => (p.platform === 'uber'
    ? { ...p, fares: 90000, priced_bookings: p.bookings, best: 61200, basis: 'statement', basis_note: 'statement net' } : p)) });
  const { ctx, page, answer } = await open('arkiv', 'revenue', { fixtures: { '/api/revenue': priced } });
  const s = await shape(page);
  const r = await revRead(page);
  const t = answer('/api/revenue').totals;
  check('the verdict carries the accounted total, and no tile repeats it (ruling 7)',
    r.vfig === aed(t.accounted) && !Object.values(s.values).includes(r.vfig) && !('Accounted for' in s.values), JSON.stringify([r.vfig, s.values]));
  check('…the split it carried is kept in words under the band, and the hero passes on',
    r.dropped.startsWith('Accounted for —') && r.dropped.includes(aed(t.accounted_fares)) && s.hero === 'Fares charged', `${r.dropped} | ${s.hero}`);
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'revenue', { width: 390, scheme: 'dark' });
  const s = await shape(page);
  check('390, dark: every section, no sideways scroll', s.heads.length === REV_HEADS.length && s.overflowX <= 0, `${s.heads.length} ${s.overflowX}`);
  await ctx.close();
}

/* ══ #corporate — five tabs ═══════════════════════════════════════════════ */
console.log('\n#corporate');
const CORP_HEADS = ['At a glance', 'The only margin in the product', 'What is booked', 'Where the money leaks',
  'How the fare is settled', 'Empty km before pickup, by time of day', 'Who books', 'Booked ahead or called on the spot',
  'Empty km after the drop, by drop area', 'Empty km after each drop, by drop area', '† What this page does not know'];
const corpRead = (page) => page.evaluate(() => {
  const t = (n) => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
  const panelOf = (name) => [...document.querySelectorAll('#view .panel')].find((p) => t(p.querySelector('h3')) === name);
  return {
    vfig: t(document.querySelector('.cband .vdct-fig > b')),
    bandCap: [...document.querySelectorAll('.cband > p.cap')].map(t),
    margin: [...document.querySelectorAll('[data-panel="corp-margin"] .hb')].map((h) => [t(h.querySelector('.k')), t(h.querySelector('.v'))]),
    marginText: t(document.querySelector('[data-panel="corp-margin"] .pbody')),
    leaks: [...document.querySelectorAll('[data-panel="corp-leaks"] a.hb')].map((a) => [t(a.querySelector('.k')), t(a.querySelector('.v')),
      a.getAttribute('href'), a.querySelector('.fill').className]),
    who: [...(panelOf('Who books')?.querySelectorAll('.hb') || [])].map((h) => [t(h.querySelector('.k')), h.hasAttribute('data-click')]),
    whoCap: t(panelOf('Who books')?.querySelector('.cap')),
    ahead: [...(panelOf('Booked ahead or called on the spot')?.querySelectorAll('.hb') || [])].map((h) => t(h.querySelector('.k'))),
  };
});
{
  const { ctx, page, answer } = await open('arkiv', 'corporate');
  const s = await shape(page);
  const r = await corpRead(page);
  const sm = answer('/api/corporate/summary');
  const lk = answer('/api/corporate/leakage');
  check('the order: 00, the margin, what is booked beside the leaks, settlement, empty km by time of day, who books, '
    + 'booked ahead, the two drop-area charts, †', JSON.stringify(s.heads) === JSON.stringify(CORP_HEADS), JSON.stringify(s.heads));
  check('00: the verdict is the statement and no tile repeats its figure (ruling 7)',
    s.vdctIn00 && r.vfig && !Object.values(s.values).includes(r.vfig), JSON.stringify([r.vfig, s.values]));
  check('…Billed is the verdict\'s figure, so its sub-line is kept in words under the band',
    r.vfig === aed(sm.revenue) && !('Billed' in s.values) && r.bandCap.some((c) => c.startsWith('Billed —') && c.includes(`over ${sm.priced.toLocaleString('en-US')} priced bookings`)),
    JSON.stringify(r.bandCap));
  check('Kept is the hero: billed less the cost filed, and its share', s.hero === 'Kept'
    && s.values.Kept === aed(sm.revenue - sm.cost) && s.subs.Kept.startsWith(`${((sm.revenue - sm.cost) / sm.revenue * 100).toFixed(1)}% of what was billed`),
    JSON.stringify([s.values.Kept, s.subs.Kept]));
  check('01: billed, cost filed, kept — the summary\'s three figures', JSON.stringify(r.margin.map(([, v]) => v))
    === JSON.stringify([aed(sm.revenue), aed(sm.cost), aed(sm.revenue - sm.cost)]), JSON.stringify(r.margin));
  check('03: every check, zeros included, each the address of its bookings', r.leaks.length === lk.kinds.length
    && r.leaks.every(([, , h], i) => h.split('?')[0] === `#corporate/leakage/${lk.kinds[i].kind}`)
    && r.leaks.some(([, v]) => v === '0'), JSON.stringify(r.leaks));
  check('booked ahead: two NAMED bars — the booked-ahead slice is not folded into "Other"',
    JSON.stringify(r.ahead) === JSON.stringify(['Scheduled in advance', 'On demand']), JSON.stringify(r.ahead));
  check('who books: a named property opens its page', r.who.length > 0 && r.who.every(([, c]) => c), JSON.stringify(r.who));
  check('the † band: which hotel, repeat business, approvals, hours given away', JSON.stringify(s.abs.map((a) => a.label))
    === JSON.stringify(['Which hotel', 'Repeat business', 'Approvals', 'Hours given away']), JSON.stringify(s.abs));
  check('no sideways scroll at 1440', s.overflowX <= 0, String(s.overflowX));
  await ctx.close();
}
/* Production today: no booking names its property. The concentration index
   is an artefact, and an unnamed bar must not open "No property chosen". */
const UNNAMED = (_q, real) => [{ ...real[0], partner_id: null, name: '(unnamed)',
  bookings: real.reduce((a, x) => a + x.bookings, 0) }];
{
  const { ctx, page } = await open('arkiv', 'corporate', { fixtures: { '/api/corporate/properties': UNNAMED } });
  const s = await shape(page);
  const r = await corpRead(page);
  check('with no named property, How much rests on one client is ABSENT with the reason, not an index of 10,000',
    /no booking names its property/.test(s.na['How much rests on one client'] || ''), JSON.stringify(s.na));
  check('…the unnamed bar is not a link, and the Herfindahl caption is gone', r.who.length === 1 && r.who[0][1] === false
    && !/Herfindahl/.test(r.whoCap), JSON.stringify([r.who, r.whoCap]));
  check('…and the † band says no hotel is named', s.abs[0].fig === 'None named' && /no partner id/.test(s.abs[0].why), JSON.stringify(s.abs[0]));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'corporate', { fixtures: {
    '/api/corporate/summary': (_q, real) => ({ ...real, has_cost: false, cost: null }) } });
  const s = await shape(page);
  const r = await corpRead(page);
  check('with no cost filed, Kept is ABSENT with the reason and the margin chart says why it is empty',
    /files no delivery cost/.test(s.na.Kept || '') && r.margin.length === 0 && /no margin to draw/.test(r.marginText),
    JSON.stringify([s.na, r.marginText]));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'corporate', { fixtures: {
    '/api/corporate/summary': (_q, real) => ({ ...real, approval_required_bookings: 0 }) } });
  const r = await corpRead(page);
  const u = r.leaks.find(([, , h]) => h.split('?')[0].endsWith('/unauthorized'));
  check('an authorisation check with nothing in scope is the OUTLINE with its reason, not a measured nought',
    u && /hb-outline/.test(u[3]) && u[1] === 'nothing in scope', JSON.stringify(u));
  await ctx.close();
}
/* The Classic screen was removed (2026-12-25): "the old overview — its tile
   row, no 00 band" has no page left to read. */
/* The Properties tab: an unnamed row says why it opens nothing. */
{
  const { ctx, page } = await open('arkiv', 'corporate/properties', { fixtures: { '/api/corporate/properties': UNNAMED } });
  const r = await page.evaluate(() => ({
    cell: document.querySelector('#view tbody tr td .ent-off')?.getAttribute('title') || '',
    link: !!document.querySelector('#view tbody tr td a'),
    cap: [...document.querySelectorAll('#view .panel .cap')].map((c) => c.textContent).find((x) => /partner id is empty/.test(x)) || '' }));
  check('properties: the unnamed row is not a link, and its reason is on it and in the words beneath',
    /partner id is empty/.test(r.cell) && !r.link && /\(unnamed\): no booking names its property/.test(r.cap), JSON.stringify(r));
  await ctx.close();
}
/* The Passengers tab: the purpose sentence had no subject when no row names
   its property ("Purpose is empty on 250 of these 300 rows. are the only
   booking sources that record one"). */
{
  const NOPROP = (_q, real) => ({ ...real, guests: real.guests.map((g) => ({ ...g, property: null })) });
  const a = await open('arkiv', 'corporate/guests', { fixtures: { '/api/corporate/guests': NOPROP } });
  const ca = await a.page.evaluate(() => [...document.querySelectorAll('#view p.cap')].map((c) => c.textContent)
    .find((x) => /^Purpose is empty/.test(x)) || '');
  check('passengers: with no property named, the purpose sentence says so rather than losing its subject',
    /No row here names its property/.test(ca) && !/\. are the only/.test(ca), ca);
  await a.ctx.close();
}
/* Money lost: a ranked check list, the no-scope check an outline with its
   reason in words. */
{
  const { ctx, page, answer } = await open('arkiv', 'corporate/leakage', { fixtures: {
    '/api/corporate/summary': (_q, real) => ({ ...real, approval_required_bookings: 0 }) } });
  const lk = answer('/api/corporate/leakage');
  const r = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('#view .leaks.ak-rank .leak')].map((a) => [a.querySelector('b').textContent.trim(),
      a.className, a.getAttribute('href')]),
    why: document.querySelector('#view .leak-why')?.textContent || '',
    tall: Math.max(...[...document.querySelectorAll('#view .leaks.ak-rank .leak')].map((a) => a.getBoundingClientRect().height)) }));
  const counts = r.rows.filter(([, c]) => !/leak-noscope|off/.test(c)).map(([b]) => Number(b.replace(/,/g, '')));
  check('money lost: every check as a ranked list, largest first, each still an address',
    r.rows.length === lk.kinds.length && counts.every((n, i) => i === 0 || counts[i - 1] >= n)
    && r.rows.filter(([, c]) => !/off/.test(c)).every(([, , h]) => h && h.startsWith('#corporate/leakage/')), JSON.stringify(r.rows));
  check('…one line a check, not a 132px box', r.tall < 70, String(r.tall));
  check('…the check with nothing in scope last, as the outline, its reason in words',
    /leak-noscope/.test(r.rows[r.rows.length - 1][1]) && r.rows[r.rows.length - 1][0] === 'none in scope'
    && /nothing in scope, not a measured nought/.test(r.why), JSON.stringify([r.rows[r.rows.length - 1], r.why]));
  await ctx.close();
  /* The Classic screen was removed (2026-12-25): "the old skin keeps the
     server's order" has no page left to read. */
}

/* ══ #property/<id> ═══════════════════════════════════════════════════════ */
console.log('\n#property');
{
  const { ctx, page, answer } = await open('arkiv', 'property/h-palm');
  const s = await shape(page);
  const row = answer('/api/corporate/properties').find((x) => x.partner_id === 'h-palm');
  const pr = answer('/api/corporate/property').profile;
  check('the order: 00, billed-cost-kept, the two daily charts, the exceptions, what they book, how they settle, when, †',
    JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Billed, cost, kept', 'Bookings and revenue per day',
      'The exceptions on this property’s bookings', 'What they book', 'How they settle', 'When they travel', '† What this page does not know']),
    JSON.stringify(s.heads));
  check('Kept on this property is the hero, from the property\'s row on the list', s.hero === 'Kept on this property'
    && s.values['Kept on this property'] === aed(row.revenue - row.cost), s.values['Kept on this property']);
  check('…and all eight of the old tiles follow', ['Bookings', 'Revenue', 'Average fare', 'Guests', 'Drivers', 'Vehicles',
    'First booking', 'Last booking'].every((l) => l in s.values) && s.values.Revenue === aed(pr.revenue), JSON.stringify(s.values));
  const charts = await page.evaluate(() => document.querySelectorAll('[data-panel="prop-daily"] svg').length);
  check('two daily charts, never a dual axis', charts === 2, String(charts));
  check('the † band says what no per-property payload carries', s.abs.length >= 3 && s.abs.every((a) => a.why), JSON.stringify(s.abs));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'property/h-palm', { fixtures: { '/api/corporate/properties': [] } });
  const s = await shape(page);
  check('a property missing from the window\'s list: Kept is ABSENT with THAT reason, not "did not load"',
    /not on the window’s property list/.test(s.na['Kept on this property'] || '') && !/did not load/.test(s.na['Kept on this property'] || ''),
    JSON.stringify(s.na));
  await ctx.close();
}

await done();

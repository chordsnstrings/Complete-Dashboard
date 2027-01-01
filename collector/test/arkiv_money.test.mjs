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
   captions — it is now held to the answer those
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
   docs/MASTER-PLAN.md stage 2. The page reads the ledgers on Net Revenue.
   PROVED BY REVERTING, 2026-12-25: with the page asking for the older mixed
   basis, "the cars plus the line that names no car are the fleet's figure"
   and the platform table's total fail. */
console.log('\n#unit');
const UNIT_HEADS = ['At a glance', 'From the cars to the fleet’s Net Revenue', 'Net Revenue per Car-Day, less running cost',
  'Cars by Net Revenue per Car-Day', 'How few cars bring in the revenue', 'Net Revenue per km, by platform',
  'Cars with the highest Net Revenue per Car-Day', 'Cars with the lowest Net Revenue per Car-Day',
  'Drivers with the highest Net Revenue per day worked', 'Drivers with the lowest Net Revenue per day worked',
  'Drivers by Net Revenue per day worked', 'Days earned against revenue per day, one dot per car', 'What the cars did',
  'What the drivers did', 'Utilization of online hours', 'Insured cars with no revenue', '† What this page does not know'];
const UNIT_TILES = ['Net Revenue per Car-Day', 'Cars that earned', 'Net Revenue attributed to cars', 'Revenue not linked to a car', 'Net Revenue per km',
  'Net Revenue per Trip', 'Net Revenue per Online Hour', 'Drivers who earned', 'Idle Car-Days', 'Revenue forgone', 'Insured cars with no revenue'];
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
    return [[...document.querySelectorAll('#viewShow .show-p a')].map((a) => a.textContent).join('|'), v.firstElementChild?.firstElementChild?.className]; });
  check('its tabs are the Show list beside the title, and 00 is the first thing on the page', order[0].split('|').length >= 2 && order[1] === 'cband', JSON.stringify(order));
  check('the first line answers the page: what a car brings in on a day it earns', (await txtOf(page, '.vdct-claim')) === `A car brings in ${aed(t.aed_per_earning_day)} on a day it earns`, await txtOf(page, '.vdct-claim'));
  check('Net Revenue per Car-Day leads, and every figure has its own tile', s.hero === 'Net Revenue per Car-Day' && s.values['Net Revenue per Car-Day'] === aed(t.aed_per_earning_day)
    && JSON.stringify(Object.keys(s.values)) === JSON.stringify(UNIT_TILES), JSON.stringify(Object.keys(s.values)));
  check('Idle Car-Days and Revenue forgone are two figures, and the second says over how many days',
    s.values['Idle Car-Days'] === String(t.in_service.idle_vehicle_days) && s.values['Revenue forgone'] === aed(t.forgone_at_own_rate) && s.subs['Revenue forgone'].includes(`over ${t.idle_days_priced} days`), JSON.stringify(s.subs));
  check('the hourly figure says how many drivers are measured', s.subs['Net Revenue per Online Hour'] === `${dt.people_with_availability} of ${dt.people} drivers measured`, s.subs['Net Revenue per Online Hour']);
  check('no tile sub-line runs to a paragraph', Object.values(s.subs).every((x) => x.length <= 60), JSON.stringify(s.subs));
  check('no tile wears a tone — a level is not better or worse', (await toned(page)).length === 0, JSON.stringify(await toned(page)));
  check('Cars that earned, Drivers who earned and Insured cars with no revenue open their lists', s.hrefs['Cars that earned']?.startsWith('#cohort/unit-moved-unpaid')
    && s.hrefs['Drivers who earned']?.startsWith('#cohort/unit-drove-unpaid') && s.hrefs['Insured cars with no revenue']?.startsWith('#cohort/unit-idle-documented'), JSON.stringify(s.hrefs));

  const adds = await stmt(page, 'unit-adds');
  const sum = (k) => adds.filter((x) => x.kind === k).reduce((a, x) => a + fil(x.value), 0);
  check('the cars plus the line that names no car are the fleet’s figure, to the fils', fil(adds[0].value) + fil(adds[1].value) === fil(adds.at(-1).value)
    && fil(adds.at(-1).value) === fil(t.fleet_net_revenue) && adds.at(-1).label === 'Net Revenue', JSON.stringify(adds));
  check('…and its parts add up to it, each with its reason', sum('of') === fil(np.net_revenue) && adds.filter((x) => x.kind === 'of').every((x) => x.note), JSON.stringify(adds));
  const cost = await stmt(page, 'unit-cost');
  const own = new Set(A.rows.map((r) => r.plate));
  const spent = ch.vehicles.filter((v) => own.has(v.plate)).reduce((a, v) => a + v.cost, 0);
  check('charging is joined: the cars’ own charging over the same earning days', fil(cost.find((x) => x.label === 'Less charging cost').value) === -Math.round(spent / t.earning_vehicle_days * 100), JSON.stringify(cost));
  check('every other cost says its true reason, and no profit is claimed', ['Less driver pay', 'Less Salik the fleet pays', 'Less lease, insurance and garage work', 'Car Profit per Car-Day']
    .every((l) => { const x = cost.find((c) => c.label === l); return x && x.value === '—' && x.note; })
    && cost.find((c) => c.label === 'Less driver pay').note === inc.cost_of_revenue.lines.find((l) => l.key === 'driver_pay').absent_reason, JSON.stringify(cost));
  check('nothing on the page says there is no cost feed', !/No cost feed|holds no cost data/i.test(await txtOf(page, '#view')));

  const axes = (k) => page.evaluate((key) => [...document.querySelectorAll(`[data-panel="${key}"] .ax-t`)].map((x) => x.textContent.trim()), k);
  check('the three charts name both axes', JSON.stringify([await axes('unit-hist'), await axes('unit-phist'), await axes('unit-conc')])
    === JSON.stringify([['Number of cars', 'Net Revenue per Car-Day (AED)'], ['Number of drivers', 'Net Revenue per day worked (AED)'], ['Share of Net Revenue, running total', 'Cars, highest revenue first']]));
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
  check('Online Hours has its own column', await page.evaluate(() => [...document.querySelectorAll('[data-panel="unit-drivers-top"] th')].some((h) => h.textContent.trim() === 'Online Hours')));
  const did = await page.evaluate(() => ['unit-cars-did', 'unit-people-did', 'unit-hours'].map((k) => [...document
    .querySelectorAll(`[data-panel="${k}"] .hb`)].map((h) => [h.querySelector('.k').textContent.trim(), h.querySelector('.v').textContent.replace(/\s+/g, ' ').trim()])));
  check('what the cars did: earned, moved with no revenue, never moved — the answer’s totals',
    did[0].map(([, v]) => v.split(' ')[0]).join() === [t.in_service.earning, t.in_service.moved_unpaid, t.in_service.still].join(), JSON.stringify(did[0]));
  check('what the drivers did: the answer’s totals', did[1].map(([, v]) => v.split(' ')[0]).join() === [dt.earning, dt.drove_unpaid, dt.idle].join(), JSON.stringify(did[1]));
  check('…and each says who is counted', (await txtOf(page, '[data-panel="unit-cars-did"]')).includes('In service is a plate with a VIN, as on Cars.')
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
  check('the colophon counts the cars that earned and the money', s.colophon.includes(`${t.in_service.earning} of ${t.in_service.vehicles} cars in service earned`) && s.colophon.includes(aed(t.money)), s.colophon);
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
    order: [document.querySelectorAll('#viewShow .show-p a').length, document.querySelector('#view').firstElementChild?.firstElementChild?.className],
    ref: !!document.querySelector('#view svg .sc-ref'),
    search: !!document.querySelector('#view input[type="search"], #view input[type="text"]'),
    rows: document.querySelectorAll('#view table tbody tr').length,
  }));
  check('the Show list beside the title, then 00', r.order[0] >= 2 && r.order[1] === 'cband', JSON.stringify(r.order));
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
  check('Net Revenue per Online Hour names the drivers it is computed over', s.values['Net Revenue per Online Hour'] === aed(dt.aed_per_measured_hour)
    && s.subs['Net Revenue per Online Hour'].startsWith(`${dt.people_with_availability} of ${dt.people} drivers measured`), s.subs['Net Revenue per Online Hour']);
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
  check('with nothing measured, Net Revenue per Online Hour is ABSENT with the reason, not a dash',
    s.na['Net Revenue per Online Hour'] === 'no online hours were measured for anyone in these dates' && s.bare.length === 0, JSON.stringify(s.na));
  await ctx.close();
}

/* ══ #revenue — Revenue by platform ═══════════════════════════════════════
   docs/MASTER-PLAN.md stage 2, fourteen issues of the audit of 2026-12-19.
   The page prints three answers side by side, so every figure is held to the
   answer that owns it: Gross Revenue to Net Revenue to the Income Statement,
   settled / cash / owed to Where the money is, the rest to /api/revenue.
   PROVED BY REVERTING, 2026-12-25, one at a time:
     `net: num(inc.net_revenue)` in sums() taken from anywhere else
        → "the hero is the Income Statement's Net Revenue" fails;
     `other` left out of the table's columns
        → "settled + cash + owed + the last column" fails;
     lineName() returning its code → "no code of Uber's is on the page" fails;
     weeksBadge() returning null → "each breakdown panel wears its weeks" fails;
     the gap line out of linesTree() → "what Uber does not itemize" fails. */
console.log('\n#revenue');
const REV_HEADS = ['At a glance', 'Every platform, line by line', 'Net Revenue by platform', 'Bookings by platform', 'Bookings and fares by platform',
  'Uber: from Gross Revenue to what it paid', 'Uber: what its weekly driver statements say', 'Platforms with bookings that carry no fare',
  'Revenue lines on the platform statement', 'Deductions on the platform statement', 'Uber’s statement, line by line', '† What this page does not know'];
const revRead = (page) => page.evaluate(() => {
  const t = (n) => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
  const tbl = (key) => {
    const x = document.querySelector(`[data-panel="${key}"] table`);
    if (!x) return null;
    const head = [...x.querySelectorAll('thead th')].map((h) => t(h).replace(/[↑↓▾▴]/g, '').trim());
    const row = (tr) => Object.fromEntries([...tr.children].map((c, i) => [head[i], t(c)]));
    return { head, rows: [...x.querySelectorAll('tbody tr')].map(row), foot: row(x.querySelector('tfoot tr') || document.createElement('tr')) };
  };
  const st = (key) => [...document.querySelectorAll(`[data-panel="${key}"] table.stmt tr`)].map((r) => ({ kind: r.className.replace('st-', ''),
    label: t(r.children[0]), value: t(r.children[1]), note: t(r.children[2]), pad: parseFloat(r.children[0].style.paddingLeft) || 0 }));
  return { main: tbl('revenue-channels'), fares: tbl('rev-fares'), uber: st('rev-six'), weekly: st('rev-uber-weekly'), tree: st('rev-tree'),
    weeklyText: t(document.querySelector('[data-panel="rev-uber-weekly"]')), notes: [...document.querySelectorAll('[data-panel="revenue-channels"] .where-basis li')].map(t),
    badges: ['rev-added', 'rev-took', 'rev-tree'].map((k) => t(document.querySelector(`[data-panel="${k}"] > p.cap`))),
    bars: Object.fromEntries(['rev-net-chart', 'rev-added', 'rev-took'].map((k) => [k, [...document.querySelectorAll(`[data-panel="${k}"] .hb`)].map((h) => [t(h.querySelector('.k')), t(h.querySelector('.v'))])])),
    lead: t(document.querySelector('.answer') || document.querySelector('[data-answer]')), text: t(document.querySelector('#view')) };
});
/* A table cell or a statement value as a number; a dash is null. */
const cellNum = (v) => { const x = String(v ?? '').replace(/AED|at least|%/g, '').replace(/[\s,]/g, '').replace('−', '-'); return x === '' || x === '—' ? null : Number(x); };
const near = (a, b) => (a == null || b == null ? a == b : Math.abs(a - b) < 0.006);   // eslint-disable-line eqeqeq
/* The page's own Income Statement: the strip above it asks for the last 14
   days', by dates rather than by period. */
const incOf = (answer) => answer('/api/finance/income-statement', (x) => Boolean(x.period));
const PNAME = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'Hotel' };
{
  const { ctx, page, answer } = await open('arkiv', 'revenue');
  const s = await shape(page);
  const r = await revRead(page);
  const d = answer('/api/revenue'), inc = incOf(answer), w = answer('/api/money/where');
  const live = d.platforms.filter((x) => (+x.bookings || 0) > 0);
  check('the sections, in order', JSON.stringify(s.heads) === JSON.stringify(REV_HEADS), JSON.stringify(s.heads));
  check('the hero is the Income Statement\'s Net Revenue, and Where the money is agrees', s.hero === 'Net Revenue' && s.values['Net Revenue'] === aed(inc.net_revenue)
    && inc.net_revenue === w.top.earned, JSON.stringify([s.hero, s.values, w.top.earned]));
  check('Gross Revenue, Platform Commission and Tips & Adjustments are that answer\'s, and add up to it',
    s.values['Gross Revenue'] === aed(inc.gross_revenue) && s.values['Platform Commission'] === aed(inc.platform_commission)
    && s.values['Tips & Adjustments'] === aed(inc.tips + inc.tolls + inc.refunds)
    && near(cellNum(s.values['Gross Revenue']) + cellNum(s.values['Platform Commission']) + cellNum(s.values['Tips & Adjustments']), inc.net_revenue), JSON.stringify(s.values));
  const placed = (k) => w.platform_places.reduce((a, x) => a + (x[k] || 0), 0);
  check('settled, cash and still owed are Where the money is\'s', s.values['Settlements for these trips'] === aed(placed('settled'))
    && s.values['Cash fares'] === aed(placed('cash')) && s.values['Still owed'] === aed(placed('owed')), JSON.stringify(s.values));
  const own = w.places.find((x) => x.key === 'owed_platforms').value + w.places.find((x) => x.key === 'owed_hotels').value;
  check('…and still owed is the two owed places of that page together', near(placed('owed'), own), `${placed('owed')} ${own}`);
  check('one row a platform; every money cell is its answer\'s', r.main.rows.length === inc.by_platform.length && inc.by_platform.every((b) => {
    const row = r.main.rows.find((x) => x.Platform === PNAME[b.platform]), p = w.platform_places.find((x) => x.platform === b.platform);
    return row && near(cellNum(row['Gross Revenue']), b.gross_revenue) && near(cellNum(row['Platform Commission']), b.platform_commission) && near(cellNum(row['Net Revenue']), b.net_revenue)
      && near(cellNum(row.Settled), p.settled) && near(cellNum(row['Cash fares']), p.cash) && near(cellNum(row['Still owed']), p.owed);
  }), JSON.stringify(r.main.rows));
  check('settled + cash + owed + the last column is Net Revenue, on every row and on the total', [...r.main.rows, r.main.foot].every((x) => near(
    ['Settled', 'Cash fares', 'Still owed', 'Other or not matched'].reduce((a, k) => a + (cellNum(x[k]) || 0), 0), cellNum(x['Net Revenue']))), JSON.stringify([r.main.rows, r.main.foot]));
  check('the total row is the tiles', near(cellNum(r.main.foot['Net Revenue']), inc.net_revenue) && near(cellNum(r.main.foot['Gross Revenue']), inc.gross_revenue)
    && near(cellNum(r.main.foot.Settled), placed('settled')) && near(cellNum(r.main.foot['Still owed']), placed('owed')), JSON.stringify(r.main.foot));
  check('a dash has its true reason in words under the table', w.platform_places.filter((x) => x.settled == null).every((x) => r.notes.includes(`${PNAME[x.platform]}: ${x.settled_absent_reason}`)), JSON.stringify(r.notes));
  check('Bolt\'s and Yango\'s commission are printed, never "not published"', ['Bolt', 'Yango'].every((n) => cellNum(r.main.rows.find((x) => x.Platform === n)['Platform Commission']) < 0) && !/not published/.test(r.text));
  check('trips with a fare: X of Y eligible (Z not eligible), the answer\'s own counts', live.every((p) => {
    const c = r.fares.rows.find((x) => x.Platform === PNAME[p.platform])['Trips with a fare'], f = (n) => n.toLocaleString('en-US');
    return c === `${f(p.priced_bookings)} of ${f(p.chargeable_bookings)} eligible${p.uncharged_bookings ? ` (${f(p.uncharged_bookings)} not eligible)` : ''}`;
  }), JSON.stringify(r.fares.rows.map((x) => x['Trips with a fare'])));
  /* Uber's statement: one flow, top to bottom. */
  const v = (l, of = r.uber) => cellNum(of.find((x) => x.label === l)?.value);
  check('Uber: gross − commission + tips + refunds = Net Revenue; less cash, unpaid and the named difference = settled',
    near(v('Gross Revenue') + v('Less Platform Commission') + v('Plus Tips') + v('Plus Refunds & Adjustments'), v('Net Revenue'))
    && near(v('Net Revenue') + v('Less cash fares') + v('Less not paid out yet') + (v('Difference from Uber’s daily statement') || 0), v('Settlements for these trips')), JSON.stringify(r.uber));
  check('…the commission in its two parts, and the difference with the reason Where the money is gives it',
    near(v('Uber’s service fee') + v('VAT on commission'), v('Less Platform Commission'))
    && r.uber.find((x) => /^Difference/.test(x.label))?.note === w.places.find((x) => x.key === 'unexplained').reasons.find((x) => x.key === 'uber_statement')?.why, JSON.stringify(r.uber));
  const u = live.find((p) => p.platform === 'uber'), wk = (l) => v(l, r.weekly);
  check('Uber\'s weekly statements: their gross, commission, net, tips, Salik and cash, to the payment they lead to',
    wk('Gross Revenue on the statements') === u.statement_gross && wk('Less Platform Commission, before VAT') === -u.statement_fees && wk('Net on the statements') === u.statement_net
    && near(wk('Payment the statements lead to'), u.statement_net + u.statement_tips + u.statement_salik - u.statement_cash), JSON.stringify(r.weekly));
  check('…and how far their gross is from the trips\' Gross Revenue, in words', ((by) => r.weeklyText.includes(`${aed(Math.abs(by))} ${by >= 0 ? 'less' : 'more'} than the Gross Revenue of the trips`))(inc.by_platform.find((b) => b.platform === 'uber').gross_revenue - u.statement_gross), r.weeklyText.slice(-400));
  /* Uber's tree: plain names, one indented statement, no share column. */
  check('no code of Uber\'s is on the page, and no "Share of its parent"', !/little fare|your earnings|taxes earnings|reimbursements expenses|driver tax\b|[a-z]+_[a-z]+/.test(r.text) && !/Share of its parent/i.test(r.text)
    && r.tree.some((x) => x.label === 'Base fare') && r.tree.some((x) => x.label === 'VAT on commission') && r.tree.some((x) => x.label === 'A new uber line'), (r.text.match(/.{20}[a-z]+_[a-z]+.{10}/) || [''])[0]);
  const top = r.tree.filter((x) => x.kind === 'sub');
  check('the unindented lines add up to the total of the statement; a deeper line sits further in', near(top.reduce((a, x) => a + cellNum(x.value), 0), cellNum(r.tree.at(-1).value))
    && r.tree.find((x) => x.label === 'Base fare').pad > r.tree.find((x) => x.label === 'Fares').pad && r.tree.find((x) => x.label === 'Fares').pad > 0, JSON.stringify(r.tree));
  check('the payments feed, which repeats part of the weeks, is said and not added', !r.tree.some((x) => /Fares after Uber/.test(x.label)) && /payments feed also shows AED 1,840\.00/.test(r.text));
  check('each breakdown panel wears its weeks under its title', r.badges.every((b) => /^Statement weeks \d+ \w+( \d{4})? – \d+ \w+ \d{4} \(31 of 31 days\)$/.test(b)), JSON.stringify(r.badges));
  check('a deduction is signed', r.bars['rev-took'].length > 0 && r.bars['rev-took'].every(([, x]) => x.startsWith('−')) && r.bars['rev-added'].length <= 8, JSON.stringify(r.bars['rev-took']));
  check('it is "platform" throughout, and "Accounted for" is gone', !/\bchannels?\b/i.test(r.text) && !/accounted for/i.test(r.text), (r.text.match(/.{30}\bchannels?\b.{20}/i) || [''])[0]);
  check('no US-style date', !/\b[A-Z][a-z]{2} \d{1,2}, \d{4}/.test(r.text), (r.text.match(/\b[A-Z][a-z]{2} \d{1,2}, \d{4}/) || [''])[0]);
  check('the † band and the colophon', s.abs.length === 4 && s.abs[0].fig === String(d.totals.undercovered_bookings || 0) && s.abs[2].fig.endsWith(`of ${live.length}`)
    && s.colophon.includes(aed(inc.net_revenue)), JSON.stringify([s.abs, s.colophon]));
  check('no sideways scroll at 1440', s.overflowX <= 0, String(s.overflowX));
  await ctx.close();
}
/* The weeks short of the dates, the open week, a line Uber does not itemize,
   a week that starts before the dates: each said where it matters. */
{
  const fix = (_q, real) => {
    const [a, b] = real.window;
    const day = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
    return { ...real,
      components: real.components.map((c) => (c.category === 'toll' ? { ...c, amount: 1500 } : c)),
      components_span: { from: day(a, 5), to: day(a, 25), days: 21, span_days: 21, gap_days: 0, window_days: real.window_days, whole_window: false },
      running_week: [{ platform: 'uber', from: day(b, -3), to: b, why: 'Uber has not filed it yet' }],
      platforms: real.platforms.map((p) => (p.platform === 'uber' ? { ...p, statement_net: 71200, open_week_derived: 10000, open_week_days: 4, payouts: 52000, payout_days: 27, payout_drivers: 57,
        first_period: day(a, -2), last_period: day(b, 3) } : p)) };
  };
  const { ctx, page } = await open('arkiv', 'revenue', { fixtures: { '/api/revenue': fix } });
  const r = await revRead(page);
  check('the badge says how many of the days the weeks cover', r.badges.every((b) => /\(21 of 31 days\)$/.test(b)), JSON.stringify(r.badges));
  check('what Uber does not itemize is a line of its own, so the lines add up', r.tree.some((x) => x.label === 'Difference Uber does not itemize' && x.value === 'AED 600.00'), JSON.stringify(r.tree.slice(-8)));
  const wk = (l) => r.weekly.find((x) => x.label === l);
  check('the week not filed is left out of the statement\'s net and valued apart', wk('Net on the statements')?.value === 'AED 61,200.00' && /not filed yet and is not in these lines/.test(r.weeklyText) && r.weeklyText.includes('AED 10,000.00 net'), r.weeklyText);
  check('the payment beside it, the difference, and the days each covers', wk('Uber’s driver reports say it paid')?.value === 'AED 52,000.00' && wk('Difference')?.value === 'AED 190.00', JSON.stringify(r.weekly));
  check('…and why the weeks start before the dates', /Uber files whole weeks: the ones that touch these dates run from/.test(r.weeklyText), r.weeklyText.slice(-300));
  check('the statements cover fewer days than the trips, and the page says so', /The statements cover 27 of the 31 days; the trips cover them all\./.test(r.weeklyText), r.weeklyText);
  await ctx.close();
}
/* A reader who may not see where the money is keeps Net Revenue and gets the
   reason for the rest; with an investor the company's figure and every
   driver's are both there. */
{
  const hide = (_q, real) => ({ ...real, places: null, check: null, flags: null, platform_places: real.platform_places.map((p) => ({ platform: p.platform, settled: null, cash: null, owed: null, other: null })) });
  const { ctx, page, answer } = await open('arkiv', 'revenue', { fixtures: { '/api/money/where': hide } });
  const s = await shape(page);
  check('without Where the money is: Net Revenue stands, settled, cash and owed say they are not shown to the role',
    s.values['Net Revenue'] === aed(incOf(answer).net_revenue)
    && ['Settlements for these trips', 'Cash fares', 'Still owed'].every((l) => /not shown to your role/.test(`${s.values[l]} ${s.subs[l]}`)), JSON.stringify([s.values, s.subs]));
  await ctx.close();
}
{
  const inv = (_q, real) => ({ ...real, net_revenue: real.net_revenue - 1000, investors: { people: 1, net_revenue_all_drivers: real.net_revenue, net_revenue: 1000, by_platform: [], fees: { value: null } } });
  const { ctx, page, answer } = await open('arkiv', 'revenue', { fixtures: { '/api/finance/income-statement': inv } });
  const s = await shape(page), r = await revRead(page);
  const net = incOf(answer).net_revenue;
  check('with an investor: the tile is the company\'s figure, the table every driver\'s, each named', s.values['Net Revenue'] === aed(net)
    && s.subs['Net Revenue'].includes(`Net Revenue, all drivers ${aed(net + 1000)}`) && near(cellNum(r.main.foot['Net Revenue, all drivers']), net + 1000), JSON.stringify([s.values['Net Revenue'], s.subs['Net Revenue'], r.main.foot]));
  /* Uber's own statement is about every driver too. Proved by naming it plain
     Net Revenue again. */
  const u = await txtOf(page, '[data-panel="rev-six"]');
  check('…and Uber\'s step-by-step names the figure the same way', u.includes('Net Revenue, all drivers'), u.slice(0, 300));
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
/* Rebuilt 2026-12-25. It led with "Kept", AED 5,650.00 in production: the
   fares of the bookings the hotel system gave no cost for, because on every
   booking with both the cost IS the price. The page leads with Gross Revenue
   and what is owed as of today; a Gross Profit is drawn only where a real cost
   exists. REVERSION: print `sum.revenue - sum.cost` as Gross Profit whatever
   the answer says, and "no real cost" below fails. */
const CORP_HEADS = ['At a glance', 'What hotels, companies and staff owe', 'How guests paid', 'What is booked', 'Revenue leakage',
  'Empty km to pickup, by time of day', 'Booked ahead or on the day', 'Gross Revenue by hotel', 'Empty km after the drop', '† What this page does not know'];
const corpRead = (page) => page.evaluate(() => {
  const t = (n) => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
  const panelOf = (name) => [...document.querySelectorAll('#view .panel')].find((p) => t(p.querySelector('h3')) === name);
  const foot = (name) => [...(panelOf(name)?.querySelectorAll('tfoot tr > *') || [])].map(t);
  return {
    vfig: t(document.querySelector('.cband .vdct-fig > b')),
    tabs: [...document.querySelectorAll('#view .tabs a, #view .tabbar a')].map(t),
    owed: foot('What hotels, companies and staff owe'), owedRows: panelOf('What hotels, companies and staff owe')?.querySelectorAll('tbody tr').length,
    paid: foot('How guests paid'),
    leaks: [...document.querySelectorAll('[data-panel="corp-leaks"] a.hb')].map((a) => [t(a.querySelector('.k')), t(a.querySelector('.v')),
      a.getAttribute('href'), a.querySelector('.fill').className]),
    hours: [...(panelOf('Empty km to pickup, by time of day')?.querySelectorAll('.hb .k') || [])].map(t),
    who: [...(panelOf('Gross Revenue by hotel')?.querySelectorAll('.hb') || [])].map((h) => [t(h.querySelector('.k')), h.hasAttribute('data-click')]),
    ahead: [...(panelOf('Booked ahead or on the day')?.querySelectorAll('.hb') || [])].map((h) => t(h.querySelector('.k'))),
    text: t(document.querySelector('#view')),
  };
});
{
  const { ctx, page, answer } = await open('arkiv', 'corporate');
  const s = await shape(page);
  const r = await corpRead(page);
  const sm = answer('/api/corporate/summary');
  const lk = answer('/api/corporate/leakage');
  const owe = answer('/api/settlement/receivables');
  const grp = (k) => owe.groups.find((g) => g.key === k).balance;
  check('the order: 00, what is owed, how guests paid, what is booked, the leaks, empty km, booked ahead, by hotel, after the drop, †',
    JSON.stringify(s.heads) === JSON.stringify(CORP_HEADS), JSON.stringify(s.heads));
  check('00: the verdict is Gross Revenue and no tile repeats its figure (ruling 7)',
    s.vdctIn00 && r.vfig === aed(sm.revenue) && !Object.values(s.values).includes(r.vfig), JSON.stringify([r.vfig, s.values]));
  check('what hotels and companies owe today is the hero, with staff salaries apart', s.hero === 'Owed by hotels and companies, today'
    && s.values[s.hero] === aed(grp('on_account')) && s.values['Owed from staff salaries, today'] === aed(grp('salary')), JSON.stringify(s.values));
  check('no real cost filed: Gross Profit is ABSENT with the reason, and nothing on the page says "kept" or a margin',
    /files the price of the ride as its cost/.test(s.na['Gross Profit'] || '') && !/\bKept\b|margin/i.test(r.text), JSON.stringify(s.na));
  check('the ages add up to the balance, the total row is the answer’s', r.owedRows === 2 && r.owed.at(-1) === aed(owe.total)
    && Math.abs(owe.ageing.buckets.reduce((x, y) => x + y.amount, 0) - owe.total) < 0.005, JSON.stringify(r.owed));
  check('how guests paid has a total and says where each way of paying lands', r.paid[0] === 'Total' && /Accounts Receivable|Cash held by drivers/.test(r.text), JSON.stringify(r.paid));
  check('every leak is listed, zeros included, each the address of its bookings', r.leaks.length === lk.kinds.length
    && r.leaks.every(([, , h], i) => h.split('?')[0] === `#corporate/leakage/${lk.kinds[i].kind}`)
    && r.leaks.some(([, v]) => v === '0'), JSON.stringify(r.leaks));
  check('free, AED 0.00 and no fare at all are three names', ['Rides free of charge', 'Zero-fare bookings', 'Unpriced bookings']
    .every((w) => r.leaks.some(([k]) => k.startsWith(w))), JSON.stringify(r.leaks.map(([k]) => k)));
  check('each time of day says its hours', r.hours.length > 0 && r.hours.every((h) => /\d\d–\d\d$/.test(h)), JSON.stringify(r.hours));
  check('booked ahead: two NAMED bars — the booked-ahead slice is not folded into "Other"',
    r.ahead.length === 2 && !r.ahead.some((x) => /other/i.test(x)), JSON.stringify(r.ahead));
  check('by hotel: a named hotel opens its page', r.who.length > 0 && r.who.every(([, c]) => c), JSON.stringify(r.who));
  /* The review of 2026-12-25: "What this page does not know" printed "4 named",
     "48.1%", "0.0%" and "6.4 h", which it knew. They stand beside their own
     tables now. REVERSION RUN: the old five-cell band put back, 2 fail. */
  check('the † band lists only what is not known', s.abs.length === 1 && s.abs[0].label === 'Fares not on record' && s.abs[0].why, JSON.stringify(s.abs));
  const said = await page.evaluate(() => document.querySelector('#view').innerText);
  check('the four figures it does know are printed beside their tables', /\d+ hotels named/.test(said) && /[\d.]+% of bookings came from a guest who booked more than once/.test(said)
    && /Approvals: \d+ of \d+ bookings/.test(said) && /and took [\d.]+ driver hours/.test(said), said.slice(0, 200));
  check('no sideways scroll at 1440', s.overflowX <= 0, String(s.overflowX));
  await ctx.close();
}
/* Production today: no booking names its hotel. */
const UNNAMED = (_q, real) => [{ ...real[0], partner_id: null, name: '(unnamed)',
  bookings: real.reduce((a, x) => a + x.bookings, 0) }];
{
  const { ctx, page } = await open('arkiv', 'corporate', { fixtures: { '/api/corporate/properties': UNNAMED } });
  const s = await shape(page);
  const r = await corpRead(page);
  check('with no hotel named, there is no Hotels tab and no one-bar chart: the page says it is not available and why',
    !/\bHotels\b/.test(r.tabs.join('|')) && r.who.length === 0 && /Bookings carry no hotel id/.test(r.text), JSON.stringify([r.tabs, r.who]));
  check('…and the † band says no hotel is named', s.abs[0].fig === 'None named' && /stopped sending the hotel’s name in July 2026/.test(s.abs[0].why), JSON.stringify(s.abs[0]));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'corporate', { fixtures: {
    '/api/corporate/summary': (_q, real) => ({ ...real, has_cost: true, cost: 600, costed_revenue: 1000, costed_bookings: 9, gross_profit: 400, cost_absent_reason: null }) } });
  const s = await shape(page);
  check('with a real cost on some bookings, Gross Profit is the server’s figure and says over how many', s.values['Gross Profit'] === aed(400)
    && /9 bookings/.test(s.subs['Gross Profit'] || ''), JSON.stringify([s.values['Gross Profit'], s.subs['Gross Profit']]));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'corporate', { fixtures: {
    '/api/corporate/summary': (_q, real) => ({ ...real, approval_required_bookings: 0 }) } });
  const r = await corpRead(page);
  const u = r.leaks.find(([, , h]) => h.split('?')[0].endsWith('/unauthorized'));
  check('an authorisation check with nothing in scope is the OUTLINE with its reason, not a measured nought',
    u && /hb-outline/.test(u[3]) && u[1] === 'nothing to check', JSON.stringify(u));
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
    cap: [...document.querySelectorAll('#view .panel .cap')].map((c) => c.textContent).find((x) => /names its hotel/.test(x)) || '' }));
  check('properties: the unnamed row is not a link, and its reason is on it and in the words beneath',
    /no booking names its hotel/.test(r.cell) && !r.link && /\(unnamed\): no booking names its hotel/.test(r.cap), JSON.stringify(r));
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
    /leak-noscope/.test(r.rows[r.rows.length - 1][1]) && r.rows[r.rows.length - 1][0] === 'nothing to check'
    && /nothing to check\. No booking in these dates was at a hotel that needs an approval/.test(r.why), JSON.stringify([r.rows[r.rows.length - 1], r.why]));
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
  check('the order: 00, revenue-cost-profit, the two daily charts, the exceptions, what they book, how they settle, when, †',
    JSON.stringify(s.heads) === JSON.stringify(['At a glance', 'Gross Revenue, cost and Gross Profit', 'Bookings and revenue per day',
      'The exceptions on this property’s bookings', 'What they book', 'How they settle', 'When they travel', '† What this page does not know']),
    JSON.stringify(s.heads));
  check('Gross Profit at this hotel is absent with the reason while the cost filed is the price itself',
    row.cost == null || row.cost === row.revenue ? /files the price of the ride as its cost/.test(s.na['Gross Profit at this hotel'] || '')
      : s.values['Gross Profit at this hotel'] === aed((row.costed_revenue ?? row.revenue) - row.cost), JSON.stringify([s.na, s.values['Gross Profit at this hotel']]));
  check('…and all eight of the old tiles follow', ['Bookings', 'Gross Revenue', 'Revenue per Trip', 'Guests', 'Drivers', 'Cars',
    'First booking', 'Last booking'].every((l) => l in s.values) && s.values['Gross Revenue'] === aed(pr.revenue), JSON.stringify(s.values));
  const charts = await page.evaluate(() => document.querySelectorAll('[data-panel="prop-daily"] svg').length);
  check('two daily charts, never a dual axis', charts === 2, String(charts));
  check('the † band says what no per-property payload carries', s.abs.length >= 3 && s.abs.every((a) => a.why), JSON.stringify(s.abs));
  await ctx.close();
}
{
  const { ctx, page } = await open('arkiv', 'property/h-palm', { fixtures: { '/api/corporate/properties': [] } });
  const s = await shape(page);
  const gp = s.na['Gross Profit at this hotel'] || '';
  check('a hotel missing from the list for these dates: Gross Profit is ABSENT with THAT reason, not "did not load"',
    /not on the list/.test(gp) && !/did not load/.test(gp), JSON.stringify(s.na));
  await ctx.close();
}

/* ══ second reading, 2026-12-26 ═══════════════════════════════════════════
   Each of these was taken out of its page once and its check seen to fail:
   `ahead` read as `next` (payouts.js); MISSING.by_day not used (revenue.js);
   kinds counted as gaps (vehiclecosts.js); foldRows out (profitdriver.js);
   the median through fmt() (performance.js). */
console.log('\nsecond reading');
{
  const past = (_q, b) => ({ ...b, coverage: b.coverage.map((c) => (c.balance ? { ...c, balance: c.balance.map((x) => ({ ...x, next_payout_on: '2026-01-05', checked_at: '2026-01-02T08:00:00Z' })) } : c)) });
  const { ctx, page } = await open('arkiv', 'payouts', { fixtures: { '/api/finance/payouts': past } });
  const s = await shape(page);
  check('a payout date that has passed is not the next payout: the tile is absent and says when Bolt was last read',
    /Bolt last named .*2026, which has passed\. Its balance was last read on/.test(s.na['Next Bolt payout'] || ''), JSON.stringify(s.na));
  await ctx.close();
}
{
  const { ctx, page, answer } = await open('arkiv', 'revenue');
  const inc = answer('/api/finance/income-statement'), rev = answer('/api/revenue');
  const none = (rev.platforms || rev.rows || []).filter((p) => p.basis === 'none' && inc.by_platform.find((b) => b.platform === p.platform)?.net_revenue != null);
  const said = await txtOf(page, '[data-panel="rev-missing"]');
  check('a platform with a Net Revenue above is not said to have no money: its fares come from its statement', !none.length || (/comes from the platform’s own statement/.test(said) && !/money is not collected/.test(said)), JSON.stringify([none.length, said]));
  await ctx.close();
}
{
  const { ctx, page, answer } = await open('arkiv', 'profit-driver');
  const n = answer('/api/profit/drivers')?.rows?.length ?? null;
  const seen = await page.evaluate(() => { const t = [...document.querySelectorAll('#view table')].sort((a, b) => b.tBodies[0].rows.length - a.tBodies[0].rows.length)[0];
    return { all: t.tBodies[0].rows.length, shown: [...t.tBodies[0].rows].filter((r) => r.offsetParent).length, foot: [...(t.tFoot?.rows || [])].filter((r) => r.offsetParent).length }; });
  check('Profit per driver opens on 15 drivers and keeps its totals in sight', seen.all <= 15 || (seen.shown === 15 && seen.foot > 0), JSON.stringify([n, seen]));
  await ctx.close();
}
{
  /* One kind of cost missing in two months is one kind, not two bills. */
  const gap = (month) => ({ kind: 'cars', category: 'car_insurance', month, fleet_id: null, count: 2, of: 12, plates: [], car_ids: [], why: null, text: `2 of 12 cars have no car insurance (${month})` });
  const two = (_q, b) => ({ ...b, value: b.value ?? -10, missing: [gap('2026-11-01'), gap('2026-12-01')] });
  const { ctx, page } = await open('arkiv', 'vehicle-costs', { fixtures: { '/api/costs/vehicle': two } });
  const s = await shape(page);
  check('Vehicle costs counts the kinds of cost that are not complete, and calls no gap a bill', s.subs['Vehicle costs'] === '1 kind of cost is not complete: see Not in yet', JSON.stringify(s.subs));
  await ctx.close();
}
{
  const { ctx, page, answers } = await open('arkiv', 'performance');
  const s = await shape(page);
  const meds = answers.flatMap((a) => [a.body?.summary, a.body?.stats, a.body]).filter((x) => x && x.jobs_median != null).map((x) => String(Math.round(x.jobs_median * 10) / 10));
  check('the median beside Trips Completed keeps its half, as the table under it does', meds.some((m) => s.subs['Trips Completed'].startsWith(`${m} for the median driver`)), JSON.stringify([meds, s.subs['Trips Completed']]));
  await ctx.close();
}

await done();

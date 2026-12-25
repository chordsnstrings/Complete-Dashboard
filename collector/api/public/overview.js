/* Fleet activity (#overview): how much work the fleet did, and what it brought in.
   ─────────────────────────────────────────────────────────────────────────
   Rebuilt 2026-12-25 to the approved mockup (docs/MASTER-PLAN.md stage 1, the
   audit's 14 issues on this screen) and moved out of app.js. What changed:

   1. THE GAP BETWEEN GROSS AND NET IS A STATEMENT. The two tiles differed by
      AED 306,463.98 and nothing on the page said what the difference was. The
      Income Statement's own lines are printed here: commission by platform,
      tips, tolls, refunds, Net Revenue. One endpoint, so they cannot disagree.
   2. BOOKINGS AND TRIPS COMPLETED ARE TWO FIGURES. A tile headed "Trips" said
      22,906, which counted 2,552 cancelled bookings.
   3. ONE DAILY AVERAGE, over complete days. The page printed 764 (with the
      unfinished day in it) and 772.6 (without).
   4. THE MONEY LINE USES THIS PAGE'S DATES. It was the last four weeks under a
      30-day page, so two Net Revenue figures stood on one screen.
   5. ONE "OTHER". How riders paid folded unknown processors into "Other" and
      the chart then folded its smallest classes into a second one.
   6. "Not compared" is said once, with the way to get a comparison.
   7. Yesterday's charging moved to the Charging page, whose figures they are.
   8. A FACT IS SAID ONCE. "Uber carried 91%" stood in the line under the title,
      in At a glance and on the Bookings tile, and the bookings and the daily
      average stood twice each. The line under the title keeps all three
      (answers.js), the platform table has every share, and At a glance says
      what that line does not: the trips completed and what they charged. */

import { hbars, gapBars, donut, empty, fmt, isToday, drawnAs } from './charts.js';
import { channelKey } from './tokens.js';
import { el, esc, panel, loading, tableFrom, entity, money, sourceLabel, sourceToken, tierLabel, plural, countOf, verdict,
  glance, secHead, absenceBand, pageFoot, swatch, statement, legendHtml, UBER_FARE_WHY } from './ui.js';
import { state, q, api, params, href, hrefFilter, currentGen, alive, windowLabel, dayLabel } from './data.js';
import { fleetVerdict } from './verdicts.js';
import { unlessWithheld, canOpenView } from './access.js';
import { answer } from './answers.js';
import { T } from './terms.js';

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const dayKey = (v) => String(v ?? '').slice(0, 10);
const share = (n, of) => (num(of) ? `${fmt(n / of * 100, 1)}%` : '\u2014');

/* "9–31 Aug", "25 Aug – 23 Sep", or both years when they differ. */
const spanLabel = (a, b) => {
  const A = dayLabel(a).split(' '), B = dayLabel(b).split(' ');
  if (A.length < 3 || B.length < 3) return `${dayLabel(a)} – ${dayLabel(b)}`;
  if (A[2] !== B[2]) return `${A.join(' ')} – ${B.join(' ')}`;
  return A[1] === B[1] ? `${A[0]}–${B[0]} ${B[1]}` : `${A[0]} ${A[1]} – ${B[0]} ${B[1]}`;
};

/* ── how riders paid ──────────────────────────────────────────────────────
   Grouped by settlement route, not by the processor's name: charted raw this
   was nineteen slices whose largest was `braintree`, a payment integration.
   The classes are the ones the Settlement page uses. `atRide` (#finance): ink
   for the two routes settled at the ride, grey where the money is somewhere
   else first, and each label carries what the route earned. */
const CLASS = {
  cash: 'Cash', 'cash-driver': 'Cash', 'cash-supervisor': 'Cash',
  'pos-driver': 'Card', 'pos-supervisor': 'Card', braintree: 'Card', zaakpay: 'Card',
  kcp_pg: 'Card', card: 'Card', credit_card: 'Card', in_app: 'Card',
  apple_pay: 'Phone wallet', google_pay: 'Phone wallet', paypal: 'Phone wallet', alipay2: 'Phone wallet',
  digital: 'Phone wallet', wallet: 'Phone wallet', cashless: 'Phone wallet',
  'room-charge': 'Billed to a hotel or company', 'hotel-charge': 'Billed to a hotel or company',
  company: 'Billed to a hotel or company', corporate: 'Billed to a hotel or company', invoice: 'Billed to a hotel or company',
  business: 'Billed to a hotel or company',
  'posted-for-salary': 'Taken from a salary', salary: 'Taken from a salary',
  'foc-complimentary': 'Free of charge', foc: 'Free of charge', complimentary: 'Free of charge',
  offline: 'Paid outside the Uber app', derivative: 'Uber adjustment (split fare or credit)',
};
const CLASS_TAB = {
  Cash: ['settlement', 'cash'], 'Billed to a hotel or company': ['settlement', 'receivables'],
  'Taken from a salary': ['settlement', 'receivables'], Card: ['settlement'],
  'Phone wallet': ['settlement'], 'Free of charge': ['corporate', 'leakage'],
};
export function paymentMix(host, detail, { atRide = false } = {}) {
  host.innerHTML = '';
  const groups = (detail && detail.groups) || [];
  if (!groups.length) { empty(host, 'No trip in this range records how it was paid'); return; }
  const folded = new Map();
  groups.forEach((g) => {
    const k = CLASS[String(g.label || '').toLowerCase()] || 'Other';
    const cur = folded.get(k) || { label: k, n: 0, revenue: 0, priced: 0 };
    cur.n += g.n; cur.revenue += Number(g.revenue) || 0; cur.priced += g.priced_n || 0;
    folded.set(k, cur);
  });
  const rows = [...folded.values()].sort((a, b) => b.n - a.n);
  /* `max` above the number of classes: the chart's own fold would add a second
     "Other" beside this one. */
  donut(host, atRide ? rows.map((r) => ({ ...r, disp: `${r.label} · ${r.priced
    ? `${money(r.revenue)} over ${fmt(r.priced)} priced` : 'no fare reported'}` })) : rows, {
    as: 'bars', max: rows.length,
    ...(atRide ? { label: 'disp', colorFor: (d) => (['Card', 'Phone wallet'].includes(d.label) ? '--ink' : '--grey') } : {}),
    clickable: (d) => !!CLASS_TAB[d.label],
    onClick: (d) => { const t = CLASS_TAB[d.label]; if (t) location.hash = href(...t); },
  });
  const owed = rows.filter((r) => ['Billed to a hotel or company', 'Taken from a salary'].includes(r.label));
  const cap = el('p', 'cap');
  cap.innerHTML = [
    owed.length ? `${fmt(owed.reduce((a, r) => a + r.n, 0))} are paid after the ride: `
      + `<a class="lnk" href="${href('settlement', 'receivables')}">what is outstanding, and from whom</a>.` : '',
    detail.unlabelled_trips ? `${countOf(detail.unlabelled_trips, 'booking')} of ${fmt(detail.total_trips)} ${plural(detail.unlabelled_trips, 'says', 'say')} nothing about payment.` : '',
  ].filter(Boolean).join(' ');
  host.append(cap);
}

/* ── the revenue statement ────────────────────────────────────────────────
   The Income Statement's lines for these dates and this filter. A platform
   whose commission is not measured prints a dash and its own reason. */
const PLATFORM = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'Hotel' };
function revenueLines(inc) {
  const by = inc.by_platform || [];
  const fee = (p) => ({ kind: 'of', label: PLATFORM[p.platform] || sourceLabel(p.platform),
    ...(p.platform_commission == null ? { na: p.absent_reason || 'not measured for these dates' }
      : { value: money(p.platform_commission), note: Number(p.platform_commission) === 0 ? 'our own channel: no commission' : p.basis }) });
  const line = (label, v, note) => ({ label, ...(v == null ? { na: note || 'not reported for these dates' } : { value: money(v), note }) });
  return [
    { ...line(T.GROSS_REVENUE, inc.gross_revenue, 'what riders and hotels were charged'), kind: 'sub' },
    line(T.PLATFORM_COMMISSION, inc.platform_commission, 'what each platform kept:'),
    ...by.map(fee),
    line(T.TIPS, inc.tips),
    line(T.TOLLS, inc.tolls, inc.tolls == null ? null : 'Bolt and Yango; Uber files its tolls inside refunds'),
    line(T.REFUNDS, inc.refunds),
    /* Only while somebody is an investor (api/investor.js). */
    ...(inc.investors ? [{ ...line(T.NET_REVENUE_ALL, inc.investors.net_revenue_all_drivers), kind: 'sub' },
      line(T.INVESTOR_REVENUE, inc.investors.net_revenue == null ? null : -inc.investors.net_revenue, 'they keep it')] : []),
    { ...(inc.net_revenue == null ? { label: T.NET_REVENUE, na: inc.net_revenue_absent_reason || 'not measured for these dates' }
      : { label: T.NET_REVENUE, value: money(inc.net_revenue), note: 'what the fleet keeps from the trips' }), kind: 'total' },
  ];
}

/* The buckets /api/kpis counts, the ones the Cancellations page draws. */
const OUTCOMES = [
  ['Trip completed', 'completed_trips'], ['Cancelled by rider', 'cancelled_by_rider'],
  ['Cancelled by driver', 'cancelled_by_driver'], ['Offer not taken', 'declined_offers'],
  ['Cancelled, reason not given', 'cancelled_unsaid'], ['Other outcome', 'other_outcome'],
  ['No outcome filed', 'no_outcome'],
];

export async function renderOverview(root) {
  const gen = currentGen();
  const GRAIN_WORD = { day: 'day', week: 'week', month: 'month' };
  let per = GRAIN_WORD[state.grain] || 'day';
  const ch = state.platform ? channelKey(state.platform) : null;
  const ink = ch ? `--c-${ch}` : '--ink';

  const band = el('section', 'cband');
  const head = secHead('00', 'At a glance', windowLabel());
  const vHost = el('div'), tiles = el('div'), gcap = el('p', 'cap');
  band.append(head, vHost, tiles, gcap);
  root.append(band);
  const rev = panel(`Revenue, ${windowLabel().replace(/^(This|Last|Today|Yesterday)/, (w) => w.toLowerCase())}`, null, 'ov-revenue');
  const trend = panel(`Bookings per ${per}`, null, 'ov-trend');
  const mix = panel('Bookings by platform', null, 'ov-channel');
  const g1 = el('div', 'grid g2');
  const out = panel('How every booking ended', null, 'ov-outcome');
  const pay = panel('How riders paid', 'Bookings by payment route', 'ov-settle');
  g1.append(out.panel, pay.panel);
  const prod = panel('Bookings by service type', null, 'ov-tiers');
  const lead = panel('Top drivers', null, 'ov-drivers');
  const absHost = el('div');
  root.append(rev.panel, trend.panel, mix.panel, g1, prod.panel, lead.panel, absHost);
  [tiles, rev.body, trend.body, mix.body, out.body, prod.body, pay.body, lead.body].forEach((b) => loading(b));

  /* A comparison needs a calendar period and no platform filter:
     /api/compare/period sums driver_day, one row per person per day across
     every platform, and answers a filter with a 400 that says so. */
  const wantCmp = !!state.period && !state.platform;
  /* `stamp` asks past every cache (today.js todayLive says why it is needed);
     without one these are the page's ordinary cached reads. */
  const read = (path, extra = {}, stamp = null) => (stamp == null ? q(path, extra)
    : api(`${path}?${params({ ...extra, t: stamp })}`, { cache: 'no-store' }));
  const ask = (t = null) => Promise.all([
    read('/api/kpis', {}, t), read('/api/trips/daily', {}, t), read('/api/mix', { by: 'platform' }, t), read('/api/mix', {}, t),
    read('/api/mix/detail', { by: 'payment' }, t), read('/api/mix', { by: 'status' }, t),
    unlessWithheld(read('/api/drivers/leaderboard', {}, t), (e) => ({ withheldWhy: e.message })),
    wantCmp ? read('/api/compare/period', {}, t).catch(() => ({ failed: true })) : Promise.resolve(null),
    read('/api/finance/income-statement', {}, t).catch((e) => ({ failed: String(e.message || e) })),
  ]);
  let got = await ask();
  /* The reader may have left while the answers were in flight; the footer
     belongs to the next page by then. */
  if (!alive(gen)) return;
  /* ANSWERS OF DIFFERENT AGES. Nine routes, each cached on its own clock, so
     for a minute after a collection the tile read AED 1,042,603.46 over a
     statement of AED 1,042,123.09, and 17,830 bookings over a table totalling
     17,819 (production, 2026-12-25 11:21); asked again they agreed. Where two
     that must agree do not, the whole set is asked afresh, once, so every
     figure on the page is of one moment. */
  const apart = ([K, , plat, , , , , , I]) => (num(K.trips) != null && Array.isArray(plat)
      && plat.reduce((a, r) => a + (num(r.n) || 0), 0) !== num(K.trips))
    || (!I.failed && num(K.revenue) != null && num(I.gross_revenue) != null
      && Math.abs(num(K.revenue) - num(I.gross_revenue)) > 0.005);
  if (apart(got)) {
    got = await ask(Math.floor(Date.now() / 60000)).catch(() => got);
    if (!alive(gen)) return;
  }
  const [k, daily, byPlat, byProd, payDetail, byStatus, drivers, cmp, inc] = got;

  per = GRAIN_WORD[daily[0]?.grain] || per;
  const last = daily[daily.length - 1];
  const live = last && !last.uncollected && isToday(last.d);
  if (live) head.querySelector('.sechd-note').textContent = `${windowLabel()}, today still filling`;
  /* Complete buckets: not today, not one the window clips; an uncollected one
     is a gap, never 0. */
  const complete = daily.filter((d, i) => !(i === daily.length - 1 && live)
    && !(d.partial === true && +d.days > 0 && +d.days < +d.of_days));
  const series = (key) => complete.map((d) => (d.uncollected ? null : num(d[key])));
  const measured = complete.filter((d) => !d.uncollected && num(d.trips) != null);
  const v = fleetVerdict({ kpis: k, daily, byPlatform: byPlat });
  const perDay = v.wholeDays ? v.perDay : null;

  /* ── the deltas ──────────────────────────────────────────────────────── */
  const can = wantCmp && cmp && !cmp.failed && cmp.previous;
  const against = can ? spanLabel(cmp.previous.from, cmp.previous.to) : '';
  /* A side that holds nothing is named as the empty side, and never read as a
     change of −100%. */
  const emptySide = (a, b) => (a == null ? 'not compared: this window holds nothing to compare'
    : b == null ? `not compared: ${against} holds nothing to compare against`
      : 'not compared: the days before hold zero, and a change against zero is not a percentage');
  const dl = (key) => {
    if (!can) return {};
    const c = num(cmp.change_pct?.[key]);
    return { delta: c == null ? { value: null, na: emptySide(num(cmp.now?.[key]), num(cmp.before?.[key])) }
      : { value: c, unit: '%', of: `against ${against}` } };
  };
  const rate = (s) => (num(s?.trips) ? (num(s.completed) / num(s.trips)) * 100 : null);

  /* ── 00 · at a glance ────────────────────────────────────────────────── */
  const claim = v.branch === 'gap' ? `${fmt(v.uncollected)} of these ${countOf(v.days, 'day')} ${plural(v.uncollected, 'was', 'were')} never collected, so every total here is short`
    : k.completed_trips == null ? `${fmt(k.trips)} bookings${k.revenue != null ? `, ${money(k.revenue)} ${T.GROSS_REVENUE}` : ''}`
      : `${fmt(k.completed_trips)} trips completed${k.revenue != null ? `, ${money(k.revenue)} ${T.GROSS_REVENUE}` : ''}`;
  verdict(vHost, { claim, figure: perDay == null ? fmt(k.trips) : fmt(perDay), unit: perDay == null ? 'bookings' : 'bookings a day',
    sub: null, tone: v.tone, meta: perDay == null ? null : `the average of ${countOf(v.wholeDays, 'complete day')}` });
  answer(root, 'overview', { k, daily, byPlat, cmp });

  const neither = (num(k.cancelled_trips) || 0) - (num(k.cancelled_by_rider) || 0) - (num(k.cancelled_by_driver) || 0);
  const why = [k.cancelled_by_rider ? `${fmt(k.cancelled_by_rider)} rider` : null,
    k.cancelled_by_driver ? `${fmt(k.cancelled_by_driver)} driver` : null,
    /* The two named parts came to 1,793 under a total of 1,993: offers nobody
       took, and cancellations with no reason. The table below has both. */
    neither > 0 ? `${fmt(neither)} neither` : null].filter(Boolean).join(', ');
  glance(tiles, [
    { label: 'Bookings', key: 'bookings', hero: true, hl: ch || 'ink', value: fmt(k.trips), to: href('demand'),
      spark: series('trips'), ...dl('trips') },
    k.completed_trips == null ? { label: 'Trips Completed', key: 'completed', na: 'no platform here says how its bookings ended' }
      : { label: 'Trips Completed', key: 'completed', value: fmt(k.completed_trips), sub: `${k.completion_pct}% of bookings`, spark: series('completed'),
        ...(can && rate(cmp.now) != null && rate(cmp.before) != null
          ? { delta: { value: rate(cmp.now) - rate(cmp.before), unit: 'points', d: 1, of: `completion rate against ${against}` } } : {}) },
    k.cancel_pct == null ? { label: 'Cancellation Rate', key: 'cancel', na: 'no platform here says how its bookings ended' }
      : { label: 'Cancellation Rate', key: 'cancel', value: `${k.cancel_pct}%`, sub: `${fmt(k.cancelled_trips)}: ${why || 'nobody named'}`, to: href('cancellations') },
    k.revenue == null || !k.priced_trips ? { label: T.GROSS_REVENUE, key: 'gross', na: 'no booking here carries a price' }
      : { label: T.GROSS_REVENUE, key: 'gross', value: money(k.revenue), sub: `on ${fmt(k.priced_trips)} priced (${fmt(num(k.priced_pct), 1)}%)`,
        to: href('revenue'), spark: series('revenue'), ...dl('fares') },
    k.avg_fare == null ? { label: 'Revenue per Trip', key: 'per-trip', na: 'no booking here carries a price' }
      : { label: 'Revenue per Trip', key: 'per-trip', value: money(k.avg_fare), sub: 'Gross Revenue ÷ priced bookings' },
    { label: 'Active Drivers', key: 'drivers', value: fmt(k.drivers), sub: 'took a booking', to: href('drivers') },
    { label: 'Active Cars', key: 'cars', value: fmt(k.vehicles), to: href('vehicles'),
      sub: k.km == null ? 'took a booking' : `${fmt(k.km)} km booked, ${k.avg_km ?? '\u2014'} a trip` },
    /* From the tracker on the car, not from a platform, so a platform filter
       cannot narrow it: said by leaving the platform's swatch off. Under the
       rate stand its two halves. "136 tracked cars" stood there and is not
       one of them: 75 cars sent the month's 106,418 events (2026-12-25), and
       events per car are on Driving safety, where that count is. */
    k.alerts_per_100km == null
      ? { label: 'Harsh driving per 100 km', key: 'harsh', na: k.alerts_per_100km_absent || 'not measured for these dates', channel: null }
      : { label: 'Harsh driving per 100 km', key: 'harsh', value: fmt(k.alerts_per_100km, 1), channel: null, to: href('safety'),
        sub: `${fmt(k.alerts)} events${k.alert_km == null ? '' : ` over ${fmt(k.alert_km)} km booked`}` },
  ].map((t) => ({ channel: ch, who: false, ...t })));
  gcap.innerHTML = can ? `Each change is against ${esc(against)}, the same number of days just before.`
    : state.period && state.platform ? 'Not compared: clear the platform filter to compare with the days before.'
      : state.period ? 'Not compared: the comparison did not load.'
        : `Not compared: <a class="lnk" href="${hrefFilter('overview', { period: 'month', from: '', to: '' })}">pick a calendar month</a> to compare it with the days before.`;

  /* ── 01 · revenue ────────────────────────────────────────────────────── */
  rev.body.innerHTML = '';
  if (!inc || inc.failed) empty(rev.body, `The Income Statement did not load: ${inc?.failed || 'no answer'}`);
  else {
    rev.body.append(statement(revenueLines(inc)));
    const go = el('p', 'cap');
    go.innerHTML = `Costs and Gross Profit: <a class="lnk" href="${href('income')}">${T.INCOME_STATEMENT}</a>.`;
    rev.body.append(go);
    /* Where that money is now, over THIS page's dates and filters. */
    if (canOpenView('where')) {
      q('/api/money/where').then((d) => {
        if (!alive(gen)) return;
        const P = Object.fromEntries((d.places || []).map((p) => [p.key, p]));
        const f = (p) => (p?.value == null ? 'not measured' : `${p.at_most ? 'at most ' : p.at_least ? 'at least ' : ''}${money(p.value)}`);
        go.insertAdjacentHTML('beforeend', ` Of ${T.NET_REVENUE}, <b class="num">${esc(f(P.bank))}</b> is in the bank, <b class="num">${esc(f(P.drivers))}</b> is `
          + `cash held by drivers and <b class="num">${esc(f(P.owed_platforms))}</b> is owed by platforms: `
          + `<a class="lnk" href="${href('where')}">Where the money is</a>.`);
        go.classList.add('where-check-line');
      }).catch(() => {});
    }
  }

  /* ── 02 · bookings per day ───────────────────────────────────────────── */
  trend.panel.querySelector('h3').textContent = `Bookings per ${per}`;
  const inPer = per === 'day' ? 'on this day' : `in this ${per}`;
  const journeys = !(state.platform && ch !== 'fms') && k.telematics_journeys != null;
  gapBars(trend.body, daily, { x: 'd', y: 'trips', label: 'bookings', color: ink,
    part: { key: 'completed', color: '--grey', words: ['completed', 'not completed'] },
    ...(journeys ? { secondary: 'telematics_journeys', secondaryLabel: 'tracker trips (GPS)',
      secondaryLine: { color: '--c-fms', label: 'Tracker trips (GPS)' } } : {}),
    gapLabel: `nothing was collected ${inPer}`,
    aria: `Bookings per ${per}, completed and not completed`,
    onClick: per === 'day' ? (d) => { location.hash = href('day', dayKey(d.d)); } : null });
  /* The legend's first mark takes the series' own colour. */
  trend.body.insertAdjacentHTML('afterbegin', legendHtml([['lg-ink', 'Trips completed'], ['lg-grey', 'Not completed'],
    journeys ? ['lg-line', 'Tracker trips (GPS): the same work seen from the car'] : null,
    daily.some((d) => d.uncollected) ? ['lg-now', `Nothing was collected ${inPer}: not zero`] : null]));
  if (ch) trend.body.querySelector('.lg-ink').style.background = `var(${ink})`;
  if (measured.length) {
    const top = measured.reduce((a, d) => (num(d.trips) > num(a.trips) ? d : a));
    const cN = measured.reduce((a, d) => a + (num(d.cancelled) || 0), 0), tN = measured.reduce((a, d) => a + num(d.trips), 0);
    trend.body.append(el('p', 'cap ov-stats', esc(`Busiest ${per}: ${dayLabel(dayKey(top.d))}, ${fmt(top.trips)} bookings. `
      + `${share(cN, tN)} were cancelled over ${countOf(measured.length, `complete ${per}`)}.${per === 'day' ? ' Click a bar to open that day.' : ''}`)));
  }

  /* ── 03 · by platform, with what each brought in ─────────────────────── */
  mix.body.innerHTML = '';
  const incOf = Object.fromEntries((inc?.by_platform || []).map((p) => [p.platform, p]));
  const charted = byPlat.reduce((a, r) => a + (num(r.n) || 0), 0);
  const amt = (v0, reason) => (v0 == null ? `<span class="ent-off" title="${esc(reason || 'not measured for these dates')}">\u2014</span>` : money(v0));
  if (!byPlat.length) empty(mix.body, 'No booking in this range.');
  else {
    mix.body.append(tableFrom(byPlat.map((r) => ({ ...r, ...(incOf[r.label] || {}), label: r.label, gross: incOf[r.label]?.gross_revenue ?? r.revenue })), [
      { label: 'Platform', key: 'label', render: (r) => `<a class="lnk" href="${hrefFilter('platforms', { platform: r.label })}"><span class="chn">${swatch(r.label)}${esc(sourceLabel(r.label))}</span></a>` },
      { label: 'Bookings', key: 'n', num: true, render: (r) => fmt(r.n) },
      { label: 'Share', key: 'share', num: true, sortValue: (r) => num(r.n), render: (r) => share(num(r.n), charted) },
      { label: `${T.GROSS_REVENUE} (AED)`, key: 'gross', num: true, render: (r) => amt(r.gross) },
      { label: `${T.PLATFORM_COMMISSION} (AED)`, key: 'platform_commission', num: true, render: (r) => amt(r.platform_commission, r.absent_reason) },
      { label: `${T.NET_REVENUE} (AED)`, key: 'net_revenue', num: true, render: (r) => amt(r.net_revenue, r.absent_reason) },
    ], { sortable: true, sortId: 'ov-platforms', cards: true, cardLead: 'label', foot: { n: fmt(charted), share: '100%',
      gross: amt(num(inc?.gross_revenue) ?? num(k.revenue)), platform_commission: amt(inc?.platform_commission), net_revenue: inc?.investors ? amt(inc.investors.net_revenue_all_drivers) : amt(inc?.net_revenue, inc?.net_revenue_absent_reason) } }));
  }

  /* ── 04 · how every booking ended ────────────────────────────────────── */
  const ends = OUTCOMES.map(([label, key]) => ({ label, n: num(k[key]) }));
  const filed = ends.filter((b) => b.n > 0);
  out.body.innerHTML = '';
  if (!filed.length) empty(out.body, 'No platform in this range says how its bookings ended.');
  else {
    const n = filed.reduce((a, b) => a + b.n, 0);
    out.body.append(tableFrom(filed, [
      { label: 'Outcome', key: 'label', render: (r) => esc(r.label) },
      { label: 'Bookings', key: 'n', num: true, render: (r) => fmt(r.n) },
      { label: 'Share', key: 's', num: true, render: (r) => share(r.n, num(k.trips)) },
    ], { foot: { n: fmt(n), s: share(n, num(k.trips)) } }));
    const un = ends.filter((b) => b.n == null).map((b) => b.label.toLowerCase());
    if (un.length) out.body.append(el('p', 'cap', esc(`Not reported: ${un.join(', ')}.`)));
  }
  const codes = (byStatus || []).map((r) => `${r.label} ${fmt(r.n)}`);
  if (codes.length) {
    const det = el('details', 'fold');
    det.innerHTML = `<summary>Platform status codes</summary><p class="cap">${esc(codes.join(', '))}</p>`;
    out.body.append(det);
  }

  /* ── 05 · how riders paid ────────────────────────────────────────────── */
  paymentMix(pay.body, payDetail);

  /* ── 06 · service types ──────────────────────────────────────────────── */
  const SHOW = 12;
  const tierRows = byProd.map((r) => {
    const [plat, tier] = String(r.label || '').split(/:\s*/);
    return { ...r, plat, label: tier ? `${sourceLabel(plat)} · ${tierLabel(tier)}` : sourceLabel(r.label) };
  });
  const rest = tierRows.slice(SHOW);
  const drawn = rest.length ? [...tierRows.slice(0, SHOW), { label: `${countOf(rest.length, 'smaller type')}`, n: rest.reduce((a, r) => a + (num(r.n) || 0), 0), rest: true }] : tierRows;
  hbars(prod.body, drawn, { signed: false, colorFor: (d) => (d.rest ? '--grey' : sourceToken(d.plat)), shareOf: (d) => share(num(d.n), num(k.trips)) });
  if (rest.length) {
    const det = el('details', 'fold');
    det.innerHTML = `<summary>The ${fmt(rest.length)} smaller types</summary><p class="cap">${esc(rest.map((r) => `${r.label} ${fmt(r.n)}`).join(', '))}</p>`;
    prod.body.append(det);
  }

  /* ── 07 · top drivers ────────────────────────────────────────────────── */
  topDrivers(lead.body, drivers, k);

  /* ── † what is not known, and why ────────────────────────────────────── */
  const noKm = num(k.trips) != null && num(k.trips_with_distance) != null ? num(k.trips) - num(k.trips_with_distance) : null;
  const unpriced = num(k.trips) != null && num(k.priced_trips) != null ? num(k.trips) - num(k.priced_trips) : null;
  absenceBand(absHost, [
    { label: 'Bookings with no price yet', fig: unpriced == null ? null : fmt(unpriced), hl: true, none: 'Not counted',
      why: unpriced == null ? 'This window carries no count of priced bookings.'
        : `${UBER_FARE_WHY}, so the newest Uber bookings are priced only after it. A booking cancelled without a fee has no price to carry.` },
    { label: 'Bookings with no distance', fig: noKm == null ? null : fmt(noKm), none: 'Not counted',
      why: noKm == null ? 'This window carries no count of bookings with a distance.'
        : `The platform sent none. The average is over the ${fmt(k.trips_with_distance)} that carry one.` },
    { label: 'Days with a silent source', fig: `${fmt(v.uncollected + v.partial)} of ${fmt(v.days)}`,
      why: v.uncollected + v.partial
        ? [v.uncollected ? `${fmt(v.uncollected)} had nothing collected, drawn ${drawnAs('absent')}.` : '',
          v.partial ? `${fmt(v.partial)} had at least one source silent, so their bars read low.` : '',
          'Missing days names which source and when.'].filter(Boolean).join(' ')
        : 'Every source filed on every day in this window.' },
    { label: `${T.NET_REVENUE}, day by day`, fig: null, none: 'No series',
      why: 'Most of it comes from weekly payout statements, so a daily line would be a guess. Gross Revenue is the daily money line.' },
  ], { name: 'What is not known, and why', note: null });

  pageFoot({ colophon: [`${windowLabel()}, Dubai time`, `${fmt(k.trips)} bookings counted`] }, root);
}

/* The twelve who completed most, against the whole fleet. One row per person,
   not per platform account. The rank is stamped on the row, so a reader's own
   sort does not renumber it. */
function topDrivers(host, drivers, k) {
  host.innerHTML = '';
  if (drivers?.withheldWhy) { host.append(el('p', 'note', `Not shown to your role: ${drivers.withheldWhy}`)); return; }
  const all = Array.isArray(drivers) ? drivers : (drivers.rows || []);
  if (!all.length) { empty(host, 'No driver took a booking in this range.'); return; }
  const top = all.slice(0, 12).map((r, i) => ({ ...r, _rank: i + 1 }));
  const sum = (key) => top.reduce((a, r) => a + (num(r[key]) || 0), 0);
  const priced = top.some((r) => num(r.revenue) != null);
  const people = num(drivers.people) ?? all.length;
  const m = (x) => (num(x) == null ? '\u2014' : money(x));
  host.append(tableFrom(top, [
    { label: 'Driver', key: 'driver_name', render: (r) => `<span class="rk">${r._rank}</span>${entity('driver', r.driver_ext_id, r.driver_name)}` },
    { label: 'Platforms', key: 'platforms', render: (r) => (r.platforms || (r.platform ? [r.platform] : []))
      .map((p) => `<span class="chn">${swatch(p)}${esc(sourceLabel(p))}</span>`).join(', ') },
    { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    { label: 'Bookings', key: 'trips', num: true, render: (r) => fmt(r.trips) },
    { label: 'Trips Completed', key: 'completed_trips', num: true, render: (r) => fmt(r.completed_trips) },
    { label: 'Completion Rate', key: 'completion_pct', num: true, render: (r) => (r.completion_pct != null ? `${r.completion_pct}%` : '\u2014') },
    { label: 'Distance (km)', key: 'km', num: true, render: (r) => fmt(r.km) },
    ...(priced ? [{ label: `${T.GROSS_REVENUE} (AED)`, key: 'revenue', num: true, render: (r) => m(r.revenue) }] : []),
  ], { sortable: true, sortId: 'lead', cards: true, cardLead: 'driver_name', foot: [
    { label: `These ${fmt(top.length)}`, trips: fmt(sum('trips')), completed_trips: fmt(sum('completed_trips')),
      completion_pct: share(sum('completed_trips'), sum('trips')), km: fmt(sum('km')), revenue: m(sum('revenue')) },
    { label: `Whole fleet (${countOf(people, 'driver')})`, trips: fmt(k.trips), completed_trips: fmt(k.completed_trips),
      completion_pct: k.completion_pct == null ? '\u2014' : `${k.completion_pct}%`, km: fmt(k.km), revenue: m(k.revenue) },
  ] }));
  host.append(el('p', 'cap', top.length < people
    ? `Showing the top ${fmt(top.length)} of ${fmt(people)} drivers, ranked by trips completed.` : 'Ranked by trips completed.'));
}

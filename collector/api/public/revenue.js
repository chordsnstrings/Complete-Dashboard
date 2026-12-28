/* FINANCE › REVENUE BY PLATFORM
   ─────────────────────────────────────────────────────────────────────────
   For each platform: Gross Revenue, Platform Commission, Tips & Adjustments,
   Net Revenue, and how much of it is settled, in cash, or still owed.

   WHAT IT WAS. The page read one address, /api/revenue, and led with
   "Accounted for": one figure per platform, whichever that platform files
   (Uber's statement net, after its fee; Bolt's, Yango's and the hotel's fares,
   before any fee), added together. For 25 Nov to 24 Dec 2026 that was
   AED 1,031,946.29 where Where the money is and the Income Statement say
   AED 1,063,226.48, and its Bolt row said the platform's commission "is not
   published to us" and its payout "not reported", on dates for which the
   other two pages print both (audit of 2026-12-19: fourteen issues, four
   money figures that do not add up to one another).

   WHAT IT IS. Nothing about revenue is worked out here:
     GET /api/finance/income-statement  Gross Revenue to Net Revenue, by
                                        platform: the one function every
                                        finance page reads (whereStatement);
     GET /api/money/where               what became of each platform's Net
                                        Revenue (`platform_places`): settled,
                                        cash with drivers, still owed;
     GET /api/revenue                   what the platforms FILE: bookings, how
                                        many carry a fare, Uber's weekly
                                        statements, line by line, and the
                                        platforms that filed nothing.
   A reader who may not see where the money is gets the first and the third,
   and the reason in place of the second. */
import { empty, fmt, hbars } from './charts.js';
import { el, esc, panel, loading, tableFrom, note, pill, money, fils, pct, dateStr, dayStr, dtStr, sourceLabel, countOf, plural,
  andList, glance, glanceBand, bandTiles, absenceBand, pageFoot, swatch, sourceToken, statement } from './ui.js';
import { q, href, hrefFilter, state, currentGen, alive, windowLabel } from './data.js';
import { T, DEF } from './terms.js';
import { linesTree } from './uber_lines.js';
/* ANS: the page's lead sentence and its Act-on box (answers.js). */
import { answer } from './answers.js';

const r2 = (v) => Math.round(v * 100) / 100;
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const amt = (v) => esc(fils(v));
const aed = (v) => money(v, 'AED');
const absent = (why) => `<span class="ent-off" title="${esc(why)}">—</span>`;
const NOT_YOURS = 'not shown to your role';

export async function renderRevenue(root) {
  const gen = currentGen();
  root.innerHTML = '';
  const host = el('div', 'stack'); root.append(host); loading(host);
  const caught = (e) => ({ _err: e });
  const [d, inc, where] = await Promise.all([q('/api/revenue'),
    q('/api/finance/income-statement').catch(caught), q('/api/money/where').catch(caught)]);
  if (!alive(gen)) return;
  host.innerHTML = '';

  /* A platform with no booking is not the same as a platform that is not
     there: the endpoint returns the platforms with rows. */
  const live = (d.platforms || []).filter((r) => (+r.bookings || 0) > 0);
  if (!live.length) { noBooking(host); return; }

  const rows = platformRows(d, inc, where, live);
  const S = sums(rows, inc, where);
  answer(root, 'revenue', { ...d, income: inc._err ? null : inc, income_error: inc._err || null, where: where._err ? null : where, sums: S });

  band(host, d, inc, S, live);
  byPlatform(host, inc, rows, S);
  const g = el('div', 'grid g2'); host.append(g);
  netChart(g, rows, S);
  bookingsChart(g, live, d.totals);
  bookingsTable(host, d, live, rows, S);
  const uber = rows.find((r) => r.platform === 'uber');
  if (uber) uberPanels(host, d, inc, where, uber, live.find((r) => r.platform === 'uber'));
  notCollected(host, d, live, rows);
  silentPlatforms(host, d);
  breakdown(host, d);
  doors(host, d);
  absences(host, d, live, S);
}

function noBooking(host) {
  const box = el('div', 'empty');
  box.innerHTML = state.platform
    ? `<b>No booking on ${esc(sourceLabel(state.platform))} in these dates</b>`
      + 'That is about this platform, not about the dates: either nothing collects from it, or it is refusing our requests.'
    : '<b>No booking on any platform in these dates</b>Choose a longer range above, or check Collection health.';
  const links = el('p', 'cap');
  links.innerHTML = `<a class="lnk" href="${href('sources')}">Which collector is failing and why</a>`
    + (state.platform ? ` · <a class="lnk" href="${hrefFilter('revenue', { platform: '' })}">every platform</a>` : '');
  box.append(links);
  host.append(box);
}

/* ── one row per platform, from the three answers ──────────────────────────
   Every money figure is the endpoint's own. The one thing worked out is Tips
   & Adjustments, the sum of the three lines the Income Statement prints. */
export function platformRows(d, inc, where, live) {
  const by = new Map((inc.by_platform || []).map((b) => [b.platform, b]));
  const at = new Map((where.platform_places || []).map((b) => [b.platform, b]));
  const names = [...new Set([...(inc.by_platform || []).map((b) => b.platform), ...live.map((r) => r.platform)])];
  return names.map((platform) => {
    const b = by.get(platform) || {}, w = at.get(platform) || {}, f = live.find((r) => r.platform === platform) || {};
    const parts = [b.tips, b.tolls, b.refunds].map(num).filter((v) => v != null);
    const gross = num(b.gross_revenue);
    return { platform, bookings: num(f.bookings), trips: num(f.completed_trips), km: num(f.km),
      gross, commission: num(b.platform_commission), parts: b.commission_parts || null,
      commission_pct: gross && num(b.platform_commission) != null ? (Math.abs(b.platform_commission) / gross) * 100 : null,
      tips: num(b.tips), tolls: num(b.tolls), refunds: num(b.refunds),
      adjustments: parts.length ? r2(parts.reduce((a, v) => a + v, 0)) : null,
      adjustments_why: b.tips_tolls_absent_reason || null, at_least: b.tips_tolls_at_least_reason || null, tolls_why: b.tolls_absent_reason || null,
      net: num(b.net_revenue), why: b.absent_reason || (!inc.by_platform || b.gross_revenue != null ? null
        : `no trip in these dates carries a fare${f.statement_gross != null ? '; its weekly driver statements, further down, do' : ''}`), basis: b.basis || null,
      settled: num(w.settled), settled_why: w.settled_absent_reason || null, cash: num(w.cash), owed: num(w.owed), owed_why: w.owed_absent_reason || null, other: num(w.other) };
  }).sort((a, b) => (b.net ?? -1) - (a.net ?? -1) || (b.bookings || 0) - (a.bookings || 0));
}
/* The totals, each from the answer that owns it. `placed` is why the last four
   columns are absent when they are: the reader's role, or a failed read. */
export function sums(rows, inc, where) {
  const add = (k) => { const v = rows.map((r) => r[k]).filter((x) => x != null); return v.length ? r2(v.reduce((a, x) => a + x, 0)) : null; };
  const inv = inc.investors || null;
  const placed = where._err ? (where._err.name === 'WithheldError' ? NOT_YOURS : `Where the money is could not be read: ${String(where._err.message || where._err)}`)
    : (where.platform_places || []).length && add('cash') == null ? NOT_YOURS : null;
  return { gross: num(inc.gross_revenue), commission: num(inc.platform_commission), adjustments: add('adjustments'),
    tips: num(inc.tips), tolls: num(inc.tolls), refunds: num(inc.refunds),
    net: num(inc.net_revenue), net_all: inv ? num(inv.net_revenue_all_drivers) : num(inc.net_revenue), investors: inv,
    net_why: inc._err ? (inc._err.name === 'WithheldError' ? NOT_YOURS : `the ${T.INCOME_STATEMENT} could not be read: ${String(inc._err.message || inc._err)}`)
      : inc.net_revenue_absent_reason || 'not measured for these dates',
    trips: add('trips'), bookings: add('bookings'), km: add('km'),
    settled: add('settled'), cash: add('cash'), owed: add('owed'), other: add('other'), placed_why: placed,
    settled_by: rows.filter((r) => r.settled != null).map((r) => r.platform),
    unsettled: rows.filter((r) => r.settled == null && r.settled_why), unowed: rows.filter((r) => r.owed == null && r.owed_why) };
}

/* ── 00 At a glance ────────────────────────────────────────────────────── */
function band(host, d, inc, S, live) {
  const t = d.totals || {};
  const noFare = t.no_fare_bookings ?? t.dark_bookings;
  /* Six of 14,997 is not "0.0%". */
  const share1 = (n, of) => (n > 0 && n / of < 0.001 ? 'under 0.1%' : pct((n / of) * 100, 1));
  const share = S.gross && S.commission != null ? `${pct((Math.abs(S.commission) / S.gross) * 100, 1)} of ${T.GROSS_REVENUE}` : '';
  const place = (label, key, v, sub) => (v == null ? { label, value: null, na: S.placed_why || S.net_why, who: false, key }
    : { label, value: aed(v), sub, who: false, key });
  const none = live.filter((r) => r.basis === 'none').length;
  const under = partCovered(d, live);
  const tiles = [
    S.net == null ? { label: T.NET_REVENUE, value: null, na: S.net_why, hero: true, who: false, key: 'rev-net' }
      : { label: T.NET_REVENUE, value: aed(S.net), hero: true, who: false, key: 'rev-net', to: href('income'),
        sub: S.investors ? `${T.NET_REVENUE_ALL} ${aed(S.net_all)}, less ${aed(S.investors.net_revenue)} that ${countOf(S.investors.people, 'investor driver')} ${plural(S.investors.people, 'keeps', 'keep')}`
          : `the same figure as the ${T.INCOME_STATEMENT} and Where the money is` },
    S.gross == null ? { label: T.GROSS_REVENUE, value: null, na: S.net_why, who: false, key: 'rev-gross' }
      : { label: T.GROSS_REVENUE, value: aed(S.gross), who: false, key: 'rev-gross',
        sub: S.trips != null ? `${countOf(S.trips, 'completed trip')} on ${countOf((inc.by_platform || []).length, 'platform')}` : DEF[T.GROSS_REVENUE] },
    S.commission == null ? { label: T.PLATFORM_COMMISSION, value: null, na: S.net_why, who: false, key: 'rev-commission' }
      : { label: T.PLATFORM_COMMISSION, value: aed(S.commission), who: false, key: 'rev-commission', sub: share },
    S.adjustments == null ? { label: T.TIPS_ADJUSTMENTS, value: null, na: 'no platform states tips, tolls or refunds for these dates', who: false, key: 'rev-adjustments' }
      : { label: T.TIPS_ADJUSTMENTS, value: aed(S.adjustments), who: false, key: 'rev-adjustments',
        sub: `${T.TIPS} ${aed(S.tips)} · ${T.TOLLS} ${aed(S.tolls)} · ${T.REFUNDS} ${aed(S.refunds)}` },
    place(T.SETTLEMENTS_FOR_TRIPS, 'rev-settled', S.settled, S.unsettled.length
      ? `${S.settled_by.length ? `${andList(S.settled_by.map(sourceLabel))}, without the card machines` : 'for the trips of these dates'}; no payment record from ${andList(S.unsettled.map((r) => sourceLabel(r.platform)))}` : 'the platforms only, without the card machines'),
    place(T.CASH_FARES, 'rev-cash', S.cash, 'fares riders paid in cash; Cash held by drivers lists who has it'),
    place(T.STILL_OWED, 'rev-owed', S.owed, S.unowed.length ? `not known for ${andList(S.unowed.map((r) => sourceLabel(r.platform)))}`
      : 'by the platforms and the hotels, for these dates'),
    /* Bookings with NO money are one thing and bookings whose statement
       reaches only part of the dates are another (measured 2026-09-02: both
       were counted here, 232,832 of 234,499 of them, under a money figure that
       included them). Two clauses, two counts. */
    { label: 'Bookings with no fare or statement', value: fmt(noFare), who: false, key: 'rev-dark',
      sub: [t.bookings ? `${share1(noFare, t.bookings)} of ${fmt(t.bookings)} bookings` : null,
        none ? `${countOf(none, 'platform')} of ${fmt(live.length)} ${plural(none, 'reports', 'report')} no money at all` : null,
        t.undercovered_bookings ? `${fmt(t.undercovered_bookings)} more are covered for part of the dates: ${under}` : null].filter(Boolean).join(' · ') },
  ];
  const A = glanceBand(host, windowLabel());
  const cash = tiles.find((x) => x.key === 'rev-cash');
  if (cash.value) cash.to = href('settlement', 'cash');
  glance(A.tilesHost, bandTiles(tiles).tiles);
  if (d.caveat) A.band.append(note(caveatWords(d, live), 'warn'));
}
/* Which report covers only part of the dates, and how much of them. Each
   platform is described by the coverage of the report it is counted on. */
function partCovered(d, live) {
  return live.filter((r) => r.basis === 'partial_payout' || r.basis === 'partial_statement').map((r) => {
    const stmt = r.basis === 'partial_statement';
    const days = stmt ? r.statement_coverage_days : r.payout_coverage_days;
    const base = (stmt ? r.statement_coverage_base : r.payout_coverage_base) ?? d.window_days;
    const what = stmt ? 'statement' : 'payment report';
    return days == null ? `${sourceLabel(r.platform)}’s ${what}, over an unstated number of days`
      : `${sourceLabel(r.platform)}’s ${what} covers ${fmt(days)} of the ${fmt(base)} days it worked`;
  }).join(', ');
}
function caveatWords(d, live) {
  const t = d.totals || {};
  const dark = live.filter((r) => r.basis === 'none' || r.basis === 'partial_fares').map((r) => sourceLabel(r.platform));
  if (!dark.length) return esc(d.caveat);
  return esc(`${andList(dark)} ${plural(dark.length, 'has', 'have')} bookings with no fare and no statement: ${fmt(t.dark_bookings)} of ${fmt(t.bookings)} in these dates. `
    + 'Every revenue figure in this product leaves them out, so each one is less than the fleet took.');
}

/* ── 01 Every platform, line by line ────────────────────────────────────────────── */
function byPlatform(host, inc, rows, S) {
  const p = panel('Every platform, line by line', 'In AED. Settled, cash, owed and the last column add up to Net Revenue.', 'revenue-channels');
  host.append(p.panel);
  if (inc._err) { empty(p.body, `Not shown: ${S.net_why}.`); return; }
  const cell = (k, why) => (r) => (r[k] == null ? absent(why(r) || S.placed_why || S.net_why) : amt(r[k]));
  const net = S.investors ? T.NET_REVENUE_ALL : T.NET_REVENUE;
  const named = (r) => `<span class="chn">${swatch(r.platform)}<a class="ent" href="${hrefFilter('platforms', { platform: r.platform })}">${esc(sourceLabel(r.platform))}</a></span>`;
  const cols = [
    { label: 'Platform', key: 'platform', render: named },
    { label: 'Trips Completed', key: 'trips', num: true, render: (r) => fmt(r.trips) },
    { label: T.GROSS_REVENUE, key: 'gross', num: true, render: cell('gross', (r) => r.why) },
    { label: T.PLATFORM_COMMISSION, key: 'commission', num: true, render: cell('commission', (r) => r.why) },
    { label: 'Commission %', key: 'commission_pct', num: true, render: (r) => (r.commission_pct == null ? absent(r.why || 'no fare to measure it against') : pct(r.commission_pct, 1)) },
    { label: T.TIPS_ADJUSTMENTS, key: 'adjustments', num: true,
      render: (r) => (r.adjustments == null ? absent(r.adjustments_why || r.why || 'not stated by the platform') : `${r.at_least ? '<span class="dim">at least</span> ' : ''}${amt(r.adjustments)}`) },
    { label: net, key: 'net', num: true, render: (r) => (r.net == null ? absent(r.why || S.net_why) : `<b>${amt(r.net)}</b>`) },
    { label: 'Settled', key: 'settled', num: true, render: cell('settled', (r) => r.settled_why) },
    { label: T.CASH_FARES, key: 'cash', num: true, render: cell('cash', () => null) },
    { label: T.STILL_OWED, key: 'owed', num: true, render: cell('owed', (r) => r.owed_why) },
    { label: 'Other or not matched', key: 'other', num: true, render: cell('other', (r) => r.why) },
  ];
  const tot = (v) => (v == null ? '' : amt(v));
  p.body.append(tableFrom(rows, cols, { sortable: true, sortId: 'chan', defaultSort: { key: 'net', dir: 'desc' }, cards: true,
    foot: { trips: fmt(S.trips), gross: tot(S.gross), commission: tot(S.commission),
      commission_pct: S.gross && S.commission != null ? pct((Math.abs(S.commission) / S.gross) * 100, 1) : '',
      adjustments: tot(S.adjustments), net: S.net_all == null ? '' : `<b>${amt(S.net_all)}</b>`,
      settled: tot(S.settled), cash: tot(S.cash), owed: tot(S.owed), other: tot(S.other) } }));
  /* The footnotes: how each platform's figures are measured, and the reason
     for each dash, in words rather than on hover only. */
  const ul = el('ul', 'where-basis');
  const say = (r, text) => ul.append(el('li', 'dim', `${esc(sourceLabel(r.platform))}: ${esc(text)}`));
  for (const r of rows) {
    if (r.net == null && r.why) say(r, r.why);
    if (r.basis) say(r, r.basis);
    if (r.settled == null && r.settled_why && r.settled_why !== r.why) say(r, r.settled_why);
    const tips = r.adjustments_why || r.at_least || r.tolls_why;
    if (tips) say(r, tips);
    if (r.other) say(r, OTHER[r.platform] || 'the part no payment record explains');
  }
  if (S.placed_why) ul.append(el('li', 'dim', esc(`Settled, cash and still owed: ${S.placed_why}`)));
  if (S.investors) ul.append(el('li', 'dim', esc(`This table is about every driver. ${T.NET_REVENUE} above leaves out the ${aed(S.investors.net_revenue)} investor drivers keep.`)));
  if (ul.children.length) p.body.append(ul);
}
/* What the last column holds, by platform (api/where_money_routes.js
   platform_places). */
const OTHER = {
  uber: 'the last column is the difference between Uber’s trips and Uber’s daily statement; Where the money is lists the reasons',
  hotel: 'the last column is fares a guest paid by card, or in cash to a supervisor',
  bolt: 'the last column is tips and tolls Bolt has not paid with its weekly payment, and rounding',
  yango: 'the last column is rounding',
};

function netChart(g, rows, S) {
  const p = panel(`${S.investors ? T.NET_REVENUE_ALL : T.NET_REVENUE} by platform`, null, 'rev-net-chart');
  g.append(p.panel);
  const have = rows.filter((r) => r.net != null);
  if (!have.length) { empty(p.body, `Not measured: ${S.net_why}.`); return; }
  hbars(p.body, have.map((r) => ({ label: sourceLabel(r.platform), n: r.net, platform: r.platform })),
    { signed: false, colorFor: (x) => sourceToken(x.platform), valueFmt: (v) => aed(v),
      shareOf: (x) => (S.net_all > 0 ? `${((x.n / S.net_all) * 100).toFixed(1)}%` : null) });
  const lost = rows.filter((r) => r.net == null);
  if (lost.length) p.body.append(el('p', 'cap', esc(lost.map((r) => `${sourceLabel(r.platform)}: ${r.why || S.net_why}`).join('; ') + '.')));
}
function bookingsChart(g, live, t) {
  const p = panel('Bookings by platform', null, 'rev-bookings');
  g.append(p.panel);
  hbars(p.body, [...live].sort((a, b) => b.bookings - a.bookings).map((r) => ({ label: sourceLabel(r.platform), n: +r.bookings || 0, platform: r.platform })),
    { signed: false, colorFor: (x) => sourceToken(x.platform),
      shareOf: (x) => (t.bookings ? `${((x.n / t.bookings) * 100).toFixed(1)}%` : null) });
}

/* ── Bookings and fares by platform ──────────────────────────────────────
   "Report a fare 19,279 · 100%" beside 20,823 bookings (audit): the share was
   over the bookings that COULD carry a fare, and nothing said so. The words
   are now the arithmetic. */
function bookingsTable(host, d, live, rows, S) {
  const p = panel('Bookings and fares by platform', 'A booking cancelled without a charge cannot carry a fare, so it is not eligible for one.', 'rev-fares');
  host.append(p.panel);
  const net = new Map(rows.map((r) => [r.platform, r.net]));
  const sum = (k) => live.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const list = live.map((r) => ({ ...r, per_km: net.get(r.platform) != null && Number(r.km) > 0 ? r2(net.get(r.platform) / r.km) : null }));
  const priced = list.filter((r) => r.per_km != null);
  const perKm = priced.length && priced.length === list.length && S.net_all != null ? r2(S.net_all / sum('km')) : null;
  p.body.append(tableFrom(list, [
    { label: 'Platform', key: 'platform', render: (r) => `<span class="chn">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>` },
    { label: 'Bookings', key: 'bookings', num: true, render: (r) => fmt(r.bookings) },
    { label: 'Trips Completed', key: 'completed_trips', num: true, render: (r) => fmt(r.completed_trips) },
    { label: 'Trips with a fare', key: 'priced_bookings', num: true,
      render: (r) => `${fmt(r.priced_bookings)} of ${fmt(r.chargeable_bookings)} eligible${r.uncharged_bookings ? ` <span class="dim">(${fmt(r.uncharged_bookings)} not eligible)</span>` : ''}` },
    { label: 'Drivers', key: 'drivers', num: true, render: (r) => fmt(r.drivers) },
    { label: 'Cars', key: 'vehicles', num: true, render: (r) => fmt(r.vehicles) },
    { label: 'Distance (km)', key: 'km', num: true, render: (r) => fmt(r.km) },
    { label: `${T.NET_PER_KM} (AED)`, key: 'per_km', num: true,
      render: (r) => (r.per_km == null ? absent(net.get(r.platform) == null ? `${T.NET_REVENUE} is not measured for this platform` : 'no booking carries a distance') : amt(r.per_km)) },
  ], { sortable: true, sortId: 'revfares', defaultSort: { key: 'bookings', dir: 'desc' }, cards: true,
    foot: { bookings: fmt(sum('bookings')), completed_trips: S.trips == null ? '' : fmt(S.trips),
      priced_bookings: `${fmt(sum('priced_bookings'))} of ${fmt(sum('chargeable_bookings'))} eligible${sum('uncharged_bookings') ? ` <span class="dim">(${fmt(sum('uncharged_bookings'))} not eligible)</span>` : ''}`,
      km: fmt(sum('km')), per_km: perKm == null ? '' : amt(perKm) } }));
  p.body.append(el('p', 'cap', 'Drivers and Cars have no total: one driver or one car can work on two platforms. '
    + 'Revenue per car and driver divides by the trips placed on a car, so its figure per km can differ a little.'));
}

/* ── Uber: the same money, step by step ────────────────────────────────── */
function uberPanels(host, d, inc, where, u, f) {
  const g = el('div', 'grid g2'); host.append(g);
  const a = panel(`Uber: from ${T.GROSS_REVENUE} to what it paid`, null, 'rev-six');
  const b = panel('Uber: what its weekly driver statements say', null, 'rev-uber-weekly');
  g.append(a.panel, b.panel);
  if (u.net == null) empty(a.body, `Not measured: ${u.why || 'no Uber trip in these dates carries a fare'}.`);
  else {
    const w = u.cash == null ? null : (where.platform_places || []).find((x) => x.platform === 'uber');
    const why = (((where.places || []).find((x) => x.key === 'unexplained') || {}).reasons || []).find((x) => x.key === 'uber_statement');
    a.body.append(statement([
      { label: T.GROSS_REVENUE, value: aed(u.gross), note: u.trips != null ? `the fares of ${countOf(u.trips, 'completed trip')}, and of bookings cancelled with a charge` : '' },
      { label: `Less ${T.PLATFORM_COMMISSION}`, value: aed(u.commission), note: u.commission_pct != null ? `${pct(u.commission_pct, 1)} of ${T.GROSS_REVENUE}` : '' },
      ...(u.parts ? [{ kind: 'of', label: 'Uber’s service fee', value: aed(u.parts.service_fee) }, { kind: 'of', label: 'VAT on commission', value: aed(u.parts.vat_on_fee) }] : []),
      { label: `Plus ${T.TIPS}`, value: aed(u.tips) },
      { label: `Plus ${T.REFUNDS}`, value: aed(u.refunds), note: u.tolls_why ? 'Salik and toll refunds are inside it; Uber’s daily statement does not separate them' : '' },
      { kind: 'sub', label: inc?.investors ? T.NET_REVENUE_ALL : T.NET_REVENUE, value: aed(u.net) },
      ...(w ? [
        { label: `Less ${T.CASH_FARES.toLowerCase()}`, value: aed(-w.cash) },
        { label: 'Less not paid out yet', value: aed(-w.owed), note: 'Uber pays each Monday for the week before' },
        ...(Math.abs(w.other) >= 0.01 ? [{ label: 'Difference from Uber’s daily statement', value: aed(-w.other), note: why ? why.why : 'Uber’s trips and Uber’s daily statement do not agree to this amount' }] : []),
        { kind: 'total', label: T.SETTLEMENTS_FOR_TRIPS, value: aed(w.settled), note: 'Uber’s transfers for these days' },
      ] : [{ kind: 'total', label: T.SETTLEMENTS_FOR_TRIPS, na: sums([u], inc, where).placed_why || 'not measured for these dates' }]),
    ]));
  }
  weeklyStatement(b.body, d, u, f);
}
/* Uber's second report: one statement per driver per week. It is a different
   report from the daily fleet statement Net Revenue is built on, and it stops
   where Uber has filed. For 25 Nov to 24 Dec 2026 its gross was AED 131,568.44
   under the fares of the trips and nothing said why: four of the thirty days
   were not filed yet. The last line says it. */
function weeklyStatement(body, d, u, f) {
  if (!f || f.statement_gross == null && f.statement_net == null && f.payouts == null) {
    empty(body, 'Uber has filed no weekly driver statement for these dates.'); return;
  }
  const n = (v) => num(v) || 0;
  const open = n(f.open_week_derived);
  const filedNet = f.statement_net == null ? null : r2(n(f.statement_net) - open);
  const filedDays = Math.max(0, n(f.statement_days) - n(f.open_week_days));
  const other = filedNet == null || f.statement_gross == null ? 0 : r2(filedNet - n(f.statement_gross) + n(f.statement_fees));
  const expected = filedNet == null ? null : r2(filedNet + n(f.statement_tips) + n(f.statement_salik) - n(f.statement_cash));
  const gap = expected == null || f.payouts == null ? null : r2(n(f.payouts) - expected);
  const rw = (d.running_week || []).filter((w) => w && w.from && w.platform === 'uber');
  const span = f.first_period ? weeksNote(f, d.window) : '';
  const grossGap = u.gross == null || f.statement_gross == null ? null : r2(u.gross - n(f.statement_gross));
  body.append(statement([
    f.statement_gross != null ? { label: `${T.GROSS_REVENUE} on the statements`, value: aed(f.statement_gross),
      note: `${countOf(f.statement_drivers ?? 0, 'driver')}, ${fmt(filedDays)} of ${countOf(d.window_days, 'day')}` } : null,
    f.statement_fees != null ? { label: `Less ${T.PLATFORM_COMMISSION}, before VAT`, value: aed(-n(f.statement_fees)),
      note: f.statement_gross ? `${pct((f.statement_fees / f.statement_gross) * 100, 1)} of the line above` : '' } : null,
    Math.abs(other) >= 1 ? { label: 'Other lines on the statements', value: aed(other) } : null,
    filedNet != null ? { kind: 'sub', label: 'Net on the statements', value: aed(filedNet) } : null,
    f.statement_tips != null ? { label: `Plus ${T.TIPS}`, value: aed(f.statement_tips) } : null,
    f.statement_salik != null ? { label: 'Plus Salik and toll refunds', value: aed(f.statement_salik) } : null,
    f.statement_cash != null ? { label: `Less ${T.CASH_FARES.toLowerCase()}`, value: aed(-n(f.statement_cash)) } : null,
    expected != null ? { kind: 'sub', label: 'Payment the statements lead to', value: aed(expected) } : null,
    f.payouts != null ? { label: 'Uber’s driver reports say it paid', value: aed(f.payouts),
      note: `${f.payout_drivers != null ? `${countOf(f.payout_drivers, 'driver')}, ` : ''}${fmt(f.payout_days || 0)} of ${countOf(d.window_days, 'day')}` } : null,
    gap != null ? { kind: 'total', label: 'Difference', value: aed(gap),
      note: Math.abs(gap) < 1 ? 'the two agree' : `${expected ? `${pct(Math.abs(gap / expected) * 100, 1)} of what the statements lead to. ` : ''}${gapWhy(f, filedDays, d, n)} Payout check lists it by month.` } : null,
  ]));
  if (open) {
    body.append(el('p', 'cap', esc(`${rw.length ? `${dateStr(rw[0].from)} to ${dateStr(rw[0].to)} is` : 'The running week is'} not filed yet and is not in these lines. `
      + `The rest of this product values it at ${aed(open)} net: each day’s own fares less the commission measured on the weeks before.`)));
  } else if (rw.length) {
    body.append(el('p', 'cap', esc(`Not in these lines: ${dateStr(rw[0].from)} to ${dateStr(rw[0].to)}, which Uber has not filed yet.`)));
  }
  if (grossGap != null && Math.abs(grossGap) >= 1) {
    body.append(el('p', 'cap rev-grossgap', `<b>${esc(aed(Math.abs(grossGap)))}</b> ${esc(`${grossGap > 0 ? 'less' : 'more'} than the ${T.GROSS_REVENUE} of the trips. `
      + (filedDays < Number(d.window_days)
        ? `The statements cover ${fmt(filedDays)} of the ${countOf(d.window_days, 'day')}; the trips cover them all.`
        : 'Both cover every day of these dates; Uber does not itemize the difference between its trips and its statements.'))}`));
  }
  if (span) body.append(el('p', 'cap', esc(span)));
}
function gapWhy(f, filedDays, d, n) {
  const paid = n(f.payout_days);
  if (paid !== filedDays) return `The payments cover ${countOf(paid, 'day')} and the statements ${fmt(filedDays)}.`;
  return 'Both cover the same days; Uber does not itemize it.';
}
/* Why a report of 25 Nov to 24 Dec starts on 23 Nov: Uber files whole weeks.
   Only the days inside the dates are counted (driver_payout_day is one row a
   day, api/revenue_routes.js). */
function weeksNote(f, w = []) {
  const from = String(w[0] || '').slice(0, 10), to = String(w[1] || '').slice(0, 10);
  const a = String(f.first_period).slice(0, 10), b = String(f.last_period || '').slice(0, 10);
  if (!from || !b || (a >= from && b <= to)) return '';
  return `Uber files whole weeks: the ones that touch these dates run from ${dateStr(a)} to ${dateStr(b)}. Only their days inside these dates are counted.`;
}

/* ── what is missing, and what would fix it ────────────────────────────── */
const MISSING = {
  by_day: 'No booking carries a fare. Its money comes from the platform’s own statement, so it cannot be split by trip.',
  none: 'No fare is on any booking and no statement is filed, so none of its money is known.',
  partial_fares: 'Some bookings carry a fare and the rest carry nothing, so its figures cover only part of its work.',
};
/* A platform whose Net Revenue stands in the table above HAS its money: Uber's
   comes by the day, on its statement. The panel read the bookings alone and said
   "none of its money is known" under AED 767,050.00 of it. */
function notCollected(host, d, live, rows) {
  const net = new Map(rows.map((r) => [r.platform, r.net]));
  const missing = live.filter((r) => MISSING[r.basis]);
  const said = (r) => (r.basis === 'none' && net.get(r.platform) != null ? MISSING.by_day : MISSING[r.basis]);
  if (!missing.length) return;
  const p = panel('Platforms with bookings that carry no fare', 'What is missing on the bookings, and where the money comes from if it does.', 'rev-missing');
  const all = d.totals.bookings || 1;
  p.body.append(tableFrom(missing, [
    { label: 'Platform', key: 'platform', render: (r) => esc(sourceLabel(r.platform)) },
    { label: 'Bookings', key: 'bookings', num: true, render: (r) => fmt(r.bookings) },
    { label: 'Share of all bookings', key: '_s', num: true, render: (r) => pct((r.bookings / all) * 100, 1) },
    { label: 'Drivers', key: 'drivers', num: true, render: (r) => fmt(r.drivers) },
    { label: 'Cars', key: 'vehicles', num: true, render: (r) => fmt(r.vehicles) },
    { label: 'What is missing', key: 'basis', render: (r) => `<span class="wrap">${esc(said(r))}</span>` },
  ], { cards: true }));
  const l = el('p', 'cap');
  l.innerHTML = `<a class="lnk" href="${href('sources')}">Collection health</a> shows which collector is failing and why.`;
  p.body.append(l);
  host.append(p.panel);
}
/* A platform that returned NOTHING has no row above at all: configured, tried,
   and refused. Without this panel a reader counts three platforms and
   concludes the fleet has three. The platform's own words stay on hover. */
const RUN = { ok: 'finished', partial: 'finished in part', error: 'failed', failed: 'failed' };
const said = (e) => (/not[_ ]?(authori|allow|entitl)|unauthori|forbidden|\b40[13]\b/i.test(e) ? 'It refused our sign-in.'
  : /time?d? ?out|timeout|ETIMEDOUT/i.test(e) ? 'It did not answer in time.'
    : /\b5\d\d\b|unavailable/i.test(e) ? 'Its service was not working.' : 'The collection stopped with an error.');
function silentPlatforms(host, d) {
  const silent = d.silent_platforms || [];
  if (!silent.length) return;
  const p = panel('Platforms that reported nothing at all', 'Set up for this fleet, with no booking in these dates. What they carry is unknown, not zero.', 'rev-silent');
  p.body.append(tableFrom(silent, [
    { label: 'Platform', key: 'platform', render: (r) => esc(sourceLabel(r.platform)) },
    { label: 'Last collection', key: 'collection_status', render: (r) => pill(RUN[r.collection_status] || (r.collection_status ? 'failed' : 'never run'),
      r.collection_status === 'ok' ? 'ok' : r.collection_status ? 'bad' : 'warn') },
    { label: 'When', key: 'collection_at', render: (r) => (r.collection_at ? esc(dtStr(r.collection_at)) : absent('no collection has ever been recorded for this platform')) },
    { label: 'What happened', key: 'collection_error', render: (r) => (r.collection_error
      ? `<span class="wrap" title="${esc(r.collection_error)}">${esc(said(r.collection_error))}</span>`
      : r.collection_at ? 'It finished without an error and returned no booking.' : absent('it has never run')) },
  ], { cards: true }));
  const l = el('p', 'cap');
  l.innerHTML = `<a class="lnk" href="${href('sources')}">Which collector is failing and why →</a>`;
  p.body.append(l);
  host.append(p.panel);
}

/* ── Uber's statement, line by line ──────────────────────────────────────
   Built from the statement weeks wholly inside the dates, which is why every
   panel here wears its weeks (audit: AED 517,571.67 over 21 days stood beside
   AED 776,358.35 over 30 with only small print to say so). */
export function weeksBadge(d) {
  const sp = d.components_span;
  if (!sp || !sp.from) return null;
  return `Statement weeks ${dayStr(sp.from)} – ${dateStr(sp.to)} (${fmt(sp.days)} of ${countOf(sp.window_days ?? d.window_days, 'day')})`;
}
function breakdown(host, d) {
  const tree = linesTree(d.components);
  if (!tree.lines.length && !tree.apart.length) {
    host.append(note('No statement line has been collected for these dates. The lines are where surge, wait time, airport fees and toll refunds are listed one by one.'));
    return;
  }
  const badge = weeksBadge(d);
  const main = tree.lines.length ? tree : { ...tree, lines: tree.apart, apart: [] };
  const many = new Set(main.lines.map((l) => l.platform)).size > 1;
  const nm = (l) => (many ? `${sourceLabel(l.platform)}: ${l.name}` : l.name);
  const only = many ? 'the platform statements' : `${sourceLabel(main.lines[0].platform)}’s statement`;

  const g = el('div', 'grid g2'); host.append(g);
  const leaves = main.lines.filter((l) => l.leaf);
  const draw = (p, list, word) => {
    g.append(p.panel);
    if (!list.length) { empty(p.body, `No line of ${only} ${word} money in these weeks.`); return; }
    hbars(p.body, list.slice(0, 8).map((l) => ({ label: nm(l), n: Math.abs(l.amount), platform: l.platform })),
      { signed: false, colorFor: (x) => sourceToken(x.platform), valueFmt: (v) => `${word === 'took off' ? '−' : ''}${aed(v)}` });
    if (list.length > 8) p.body.append(el('p', 'cap', esc(`The 8 largest of ${list.length}; the table below has every line.`)));
  };
  draw(panel('Revenue lines on the platform statement', badge, 'rev-added'), leaves.filter((l) => l.amount > 0).sort((a, b) => b.amount - a.amount), 'added');
  draw(panel('Deductions on the platform statement', badge, 'rev-took'), leaves.filter((l) => l.amount < 0).sort((a, b) => a.amount - b.amount), 'took off');

  const p = panel(`${only[0].toUpperCase()}${only.slice(1)}, line by line`, badge, 'rev-tree');
  /* `accounts`, not drivers: the table behind it carries no person key, so
     one driver with two platform records is two. */
  const line = (l) => ({ kind: l.depth === 0 ? 'sub' : l.depth === 1 ? 'line' : 'of', label: nm(l), value: aed(l.amount),
    note: l.accounts != null ? `${countOf(l.accounts, 'driver account')}` : '' });
  const table = statement([...main.lines.map(line), ...(tree.lines.length ? [{ kind: 'total', label: 'Total of the statement', value: aed(tree.total) }] : [])]);
  main.lines.forEach((l, i) => { table.rows[i].cells[0].style.paddingLeft = `${l.depth * 22}px`; });
  p.body.append(table);
  if (main.lines.some((l) => l.depth > 0)) p.body.append(el('p', 'cap', 'An indented line is part of the line above it and is not added again.'));
  if (main.apart.length) {
    p.body.append(el('p', 'cap', esc(`Uber’s payments feed also shows ${aed(main.apart[0].amount)} earned and not yet paid out when it was read. It is part of the same weeks, so it is not added here.`)));
  }
  const why = treeSpanNote(d).trim();
  if (why) p.body.append(el('p', 'cap', esc(why)));
  host.append(p.panel);
}
/* The span the lines describe, when it is not the window (CAL-R9). They are
   built from report weeks wholly inside the window, so a month shows the weeks
   inside it and not the two that straddle its ends, while the figures above
   cover every day. Empty when the weeks cover the whole window. */
function treeSpanNote(d) {
  const sp = d.components_span;
  if (!sp || sp.whole_window) return '';
  /* `days` is the days the weeks COVER, not first to last (SIB7): a week
     missing from the middle is named as missing, not counted, and the edge
     sentence is said only where an edge is cut. */
  const w = d.window || [];
  const cut = !(w[0] && w[1]) || sp.from > String(w[0]).slice(0, 10) || sp.to < String(w[1]).slice(0, 10);
  /* What is HELD, not why (review of SIB7): a missing week means Uber did not
     file it OR the collector did not reach it, and nothing says which. */
  const gap = Number(sp.gap_days) > 0
    ? ` This breakdown holds no statement week for ${fmt(sp.gap_days)} of the days between ${dayStr(sp.from)} `
      + `and ${dayStr(sp.to)}, so those days are not in it.` : '';
  return ` These are the statement weeks wholly inside this window, ${dayStr(sp.from)} to ${dayStr(sp.to)} — `
    + `${fmt(sp.days)} of its ${fmt(sp.window_days)} days.`
    + (cut ? ' A week that runs across either edge of the window '
      + 'cannot be cut at a day, so it is not in this breakdown, though the figures above count its days.' : '')
    + gap;
}

/* ── where to go next, and the dates ───────────────────────────────────── */
function doors(host, d) {
  const p = el('p', 'cap');
  p.innerHTML = `<a class="lnk" href="${href('income')}">${esc(T.INCOME_STATEMENT)}</a> takes this ${esc(T.NET_REVENUE)} down to ${esc(T.GROSS_PROFIT)} · `
    + `<a class="lnk" href="${href('where')}">Where the money is</a> places it · `
    + `<a class="lnk" href="${href('reconcile')}">Payout check</a> sets the statements beside the payments, month by month · `
    + `<a class="lnk" href="${href('provenance')}">Audit trail</a> lists every request behind these figures.`;
  host.append(p);
  /* With the year: at 365 days this read "Aug 25 – Aug 25". */
  host.append(el('p', 'cap', esc(`${dateStr(`${String(d.window[0]).slice(0, 10)}T12:00:00`)} – ${dateStr(`${String(d.window[1]).slice(0, 10)}T12:00:00`)}, both days included: ${countOf(d.window_days, 'day')}.`)));
}
function absences(host, d, live, S) {
  const t = d.totals || {};
  const slot = el('div'); host.append(slot);
  const noBank = live.filter((r) => r.statement_net != null && r.statement_bank == null);
  const neither = live.filter((r) => r.payouts == null && r.statement_net == null);
  const filed = live.some((r) => r.payouts != null || r.statement_net != null);
  const silent = d.silent_platforms || [];
  const names = (l) => andList(l.map((r) => sourceLabel(r.platform)));
  absenceBand(slot, [
    { label: 'Bookings a statement covers in part', hl: true, fig: fmt(t.undercovered_bookings || 0),
      why: t.undercovered_bookings ? `${partCovered(d, live)}. The other days are not on it.`
        : filed ? 'Every statement a platform files reaches across the days it worked in these dates.' : 'No platform has filed a weekly statement for these dates.' },
    { label: 'The bank line on the statement', fig: filed && !noBank.length ? 'Filed' : null, none: filed ? 'Not filed' : 'No statement yet',
      why: noBank.length ? `${names(noBank)} ${plural(noBank.length, 'files', 'file')} a statement with no bank figure, so what it paid comes from its separate payment reports.`
        : filed ? 'Every platform that files a statement files its bank line too.' : 'No platform has filed a weekly statement for these dates, so there is no bank line to read.' },
    { label: 'No weekly statement of its own', fig: `${fmt(neither.length)} of ${fmt(live.length)}`,
      why: neither.length ? `${names(neither)} ${plural(neither.length, 'files', 'file')} no weekly driver statement, so ${plural(neither.length, 'its figures come', 'their figures come')} from the trips, the orders and the payments.`
        : 'Every platform files a statement or a payment report.' },
    { label: 'Platforms that reported nothing', fig: fmt(silent.length),
      why: silent.length ? `${names(silent)} ${plural(silent.length, 'is', 'are')} set up and returned no booking. What ${plural(silent.length, 'it carries', 'they carry')} is unknown, not zero.`
        : 'Every platform that is set up returned bookings in these dates.' },
  ]);
  pageFoot({ colophon: [windowLabel(), `${fmt(t.bookings)} bookings · ${countOf(live.length, 'platform')}`,
    S.net != null ? `${aed(S.net)} ${T.NET_REVENUE}` : null] }, host);
}

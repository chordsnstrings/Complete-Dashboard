/* FINANCE › REVENUE IN DETAIL (#finance) — rebuilt around the Income Statement
   (docs/MASTER-PLAN.md Stage 3; the audit of 2026-12-24, finance 1–17).
   ─────────────────────────────────────────────────────────────────────
   WHAT WAS WRONG. The page led with "Mixed-basis revenue": Uber after its
   commission, Bolt, Yango and the hotel before theirs, tips and refunds left
   out. Over one thirty days it read AED 1,031,946.29 while Where the money is
   read AED 1,063,891.49 for "Earned". Gross Revenue was the seventh tile,
   "never added to" the first; Platform Commission was on no line; "Bank
   collection" added Uber's payouts to card payments and called the sum a bank
   figure, with no bank feed behind it; and "no cost feed" was said of a fleet
   whose charging is measured to the fils.

   WHAT THE PAGE IS NOW (second reading, 2026-12-26). It printed the whole
   Income Statement, the whole Cash position and the platform table a second
   time, line for line as on Income Statement and Where the money is, so three
   menu entries showed one set of tables. Those three are a link each now, and
   the page keeps what is only here:
     00  what the fleet kept, what the platforms kept, where the rest stands
     01  Net Revenue day by day, the Income Statement's figure cut by day
     02  Uber's own statement, from fare to payout, in plain words
     03  Uber's payout report by day
     04  what each product earns; tips by driver; Yango's own ledger
      †  what no provider tells us
   Net Revenue is one function (api/where_money_routes.js) read by both
   answers; nothing on this page adds a figure of one kind to another. There is
   no form here: hand-ins and hotel payments are recorded on their own pages.

   IT LEFT app.js. The old page was 860 lines of the first screen's own file,
   sent to every reader of every page. It loads when it is opened now. */
import { gapBars, fmt, empty } from './charts.js';
import { el, esc, panel, loading, tableFrom, kpiRow, note, entity, money, pct, countOf, plural, glance, glanceBand, bandTiles,
  absenceBand, pageFoot, verdict, statement, legendHtml, sourceLabel, dayStr, dateStr, tierLabel, foldRows, nameCase, UBER_FARE_WHY } from './ui.js';
import { q, href, windowLabel, currentGen, alive } from './data.js';
import { canOpenView, unread, NOT_SHOWN } from './access.js';
import { dubaiDay } from './tz.js';
import { T, DEF, NO_BANK_FEED } from './terms.js';
import { ledgerName } from './statement_feeds.js';
import { weekOnWeek, uberLines, awaiting, bounded, cashOfDates, platformName } from './finlines.js';

const sentence = (s) => { const t = String(s || ''); return t ? `${t[0].toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? '' : '.'}` : ''; };
const failed = (e) => ({ failed: String(e?.message || e || 'no answer') });
const go = (html) => { const p = el('p', 'cap', html); p.dataset.fx = 'keep'; return p; };
const link = (view, words, seg = null) => (canOpenView(view) ? `<a class="lnk" href="${esc(href(view, seg))}">${esc(words)}</a>` : esc(words));

/* A product as a person reads it: the feeds say "uber: Electric" and
   "hotel: pick_and_drop" (finance 14). */
const HOTEL_KIND = { drop_off: 'drop-off', pick_and_drop: 'pick-up and drop-off', hourly: 'by the hour' };
export function productName(r) {
  const raw = String(r.label ?? '').trim();
  const m = /^([a-z]+):\s*(.*)$/i.exec(raw);
  const plat = r.platform || (m ? m[1].toLowerCase() : null);
  const name = m ? m[2] : raw;
  if (!plat || !platformName(plat)) return tierLabel(name);
  if (plat === 'hotel') return `Hotel ${HOTEL_KIND[name] || tierLabel(name).toLowerCase()}`;
  const said = tierLabel(name ? name[0].toUpperCase() + name.slice(1) : '');
  if (said.toLowerCase().startsWith(plat)) return said;      // "Bolt", "UberX"
  return said === 'Other' ? `${platformName(plat)}, other products` : `${platformName(plat)} ${said}`;
}

/* The first line answers the page's question: what the fleet kept, and how
   much of it is still in drivers' hands, in AED first (finance 17). */
export function financeVerdict(inc, P) {
  if (inc?.net_revenue == null) {
    return { claim: `${T.NET_REVENUE} is not measured for these dates`, sub: sentence(inc?.failed ? `the ${T.INCOME_STATEMENT} could not be read (${inc.failed.slice(0, 80)})` : inc?.net_revenue_absent_reason || 'no reason was given') };
  }
  const held = P?.drivers;
  const net = Number(inc.net_revenue);
  /* "The fleet kept AED 0.00 of the AED 0.00 riders and hotels were charged"
     stood over dates with no booking at all (the review of 2026-12-25). */
  if (!net && !Number(inc.gross_revenue)) return { claim: 'No fare is recorded for these dates' };
  if (held?.value == null || !(net > 0)) return { claim: `The fleet kept ${money(net)} of the ${money(inc.gross_revenue)} riders and hotels were charged` };
  const { own, before } = cashOfDates(held);
  return {
    claim: `${money(net)} ${T.NET_REVENUE}, and ${bounded(own)} of it is cash held by drivers`,
    figure: pct((Number(own.value) / net) * 100, 0), unit: `of ${T.NET_REVENUE} is cash with drivers`,
    sub: [before ? `Drivers hold ${bounded(held)} in all: ${money(before)} is from before these dates.` : '',
      held.at_most ? `At most, because ${(held.at_most_reasons || [])[0] || 'the card part is not known'}.` : ''].filter(Boolean).join(' ') || null,
  };
}

/* The tiles, in the statement's order. Exported for the suites. */
export function financeTiles({ inc, P = {}, k = null, today = dubaiDay(new Date()), whereFailed = null }) {
  const days = inc?.by_day || [];
  const why = inc?.failed ? `the ${T.INCOME_STATEMENT} could not be read (${inc.failed.slice(0, 80)})` : inc?.net_revenue_absent_reason || 'not measured for these dates';
  const series = (key) => days.filter((d) => d.day < today).map((d) => (d[key] == null ? null : Math.abs(Number(d[key]))));
  const week = (key) => (days.length ? weekOnWeek(days, key, today) : null);
  const gross = inc?.gross_revenue;
  const gp = inc?.gross_profit || {};
  const place = (p, sub) => (p?.value == null ? { na: whereFailed === NOT_SHOWN ? NOT_SHOWN : whereFailed ? unread('/api/money/where', `Where the money is could not be read (${whereFailed.slice(0, 80)})`) : p?.absent_reason || 'not measured for these dates' }
    : { value: bounded(p), sub });
  const fee = inc?.platform_commission;
  const before = cashOfDates(P.drivers).before;
  return [
    { label: T.NET_REVENUE, hero: true, who: false, key: 'fin-net', to: href('income'), ...(inc?.net_revenue == null ? { na: why }
      : { value: money(inc.net_revenue), sub: 'after commission, with tips, tolls and refunds', delta: week('net_revenue'), spark: series('net_revenue') }) },
    { label: T.GROSS_REVENUE, key: 'fin-gross', ...(gross == null ? { na: why }
      : { value: money(gross), delta: week('gross_revenue'), spark: series('gross_revenue'),
        sub: k?.priced_trips != null ? `${fmt(k.priced_trips)} of ${fmt(k.trips)} bookings carry a fare` : 'what riders and hotels were charged' }) },
    { label: T.PLATFORM_COMMISSION, key: 'fin-fee', ...(fee == null ? { na: why }
      : { value: money(fee), sub: Number(gross) ? `${pct((Math.abs(fee) / gross) * 100, 1)} of ${T.GROSS_REVENUE}` : null }) },
    { label: T.GROSS_PROFIT, who: false, key: 'fin-gp', to: href('income'), ...(gp.value == null ? { na: gp.absent_reason || why }
      : { value: bounded(gp), sub: gp.estimate ? gp.estimate_reason : inc.gross_margin_pct != null ? `${T.GROSS_MARGIN} ${inc.gross_margin_pct}%` : DEF[T.GROSS_PROFIT] }) },
    { label: T.CASH_DRIVERS, who: false, key: 'fin-cash', to: canOpenView('deposits') ? href('deposits') : null, ...place(P.drivers, before ? `${money(before)} is from before these dates` : P.drivers?.at_most ? 'an upper limit: why is on Where the money is' : 'cash fares, less hand-ins and card payments') },
    { label: T.UNRECONCILED, who: false, key: 'fin-unrec', to: canOpenView('where') ? href('where') : null,
      ...place(P.unexplained, (P.unexplained?.reasons || []).length ? `${countOf(P.unexplained.reasons.length, 'cause')}, on Where the money is` : 'every dirham is placed') },
  ];
}

/* ── the smaller panels ──────────────────────────────────────────────── */
function dailyPanel(p, inc, today) {
  const days = inc?.by_day || [];
  if (!days.length) { empty(p.body, inc?.failed ? 'The Income Statement could not be read, so its days are not known.' : 'No trip with a fare falls in these dates.'); return; }
  const by = new Map(days.map((d) => [d.day, d]));
  const rows = [];
  const end = inc.to < today ? inc.to : today;
  for (let t = Date.parse(`${days[0].day < inc.from ? days[0].day : inc.from}T12:00:00Z`); ; t += 86400000) {
    const day = new Date(t).toISOString().slice(0, 10);
    if (day > end) break;
    const d = by.get(day);
    rows.push({ d: day, net: d?.net_revenue ?? null, gap: d?.net_revenue == null, wait: Number(d?.uber_awaiting) || 0 });
    if (rows.length > 4000) break;
  }
  gapBars(p.body, rows, { x: 'd', y: 'net', label: T.NET_REVENUE, color: '--ink', gapKey: 'gap', gapLabel: 'no Net Revenue is known for this day', gapShort: true,
    hatchIf: (d) => d.wait > 0, hatchNote: 'an estimate: Uber has not filed this day yet', valueFmt: (v) => money(v), axisFmt: (v) => fmt(v), aria: `${T.NET_REVENUE} by day` });
  const wait = awaiting(days);
  p.body.append(el('div', '', legendHtml([['lg-ink', `${T.NET_REVENUE}, AED a day`],
    wait.amount ? ['lg-hatch', 'estimate: Uber has not filed this day'] : null, rows.some((r) => r.gap) ? ['lg-gap', 'no figure for this day'] : null])));
  p.body.append(el('p', 'cap', esc(`These days add up to the ${T.NET_REVENUE} above.${wait.amount ? ` ${money(wait.amount)} of it, over ${countOf(wait.days.length, 'day')}, is an estimate until Uber files.` : ''}`)));
  const w = weekOnWeek(days, 'net_revenue', today);
  if (w.span) {
    const s = (a) => `${dayStr(a[0])} – ${dayStr(a[1])}`;
    p.body.append(el('p', 'cap', esc(`The comparison on the tiles is ${s(w.span.last)} against ${s(w.span.before)}, the same two weeks on every tile.`
      + (w.span.estimated ? ` ${countOf(w.span.estimated, 'day')} of the last seven ${plural(w.span.estimated, 'is', 'are')} still an estimate, without Uber’s VAT, tips and refunds.` : ''))));
  }
}

function payoutPanel(p, fin) {
  const fr = fin?.rows || [];
  if (!fr.length) { empty(p.body, 'The daily report could not be read.'); return; }
  gapBars(p.body, fr.map((r) => ({ ...r, gap: r.payout == null })), { x: 'd', y: 'payout', label: T.PAYOUT_REPORT, color: '--ink',
    gapKey: 'gap', gapLabel: 'no report yet', gapShort: true, valueFmt: (v) => money(v), axisFmt: (v) => fmt(v), aria: `${T.PAYOUT_REPORT} by day` });
  p.body.append(el('p', 'cap', esc(`${money(fin.totals?.payout)} over these dates. ${DEF[T.PAYOUT_REPORT]} A weekly report is divided over its days, so a day here is a share and not a measurement.`)));
  p.body.append(go(`Which transfer paid it: ${link('payouts', T.SETTLEMENTS_RECEIVED)}.`));
}

function tiersPanel(p, byProd, bySvc, k) {
  p.body.innerHTML = '';
  const N = (v) => (v == null ? null : Number(v));
  /* A product none of whose bookings carries a fare has no revenue figure: the
     feed sums nothing to 0, and AED 0.00 would say it earned nothing. */
  const list = (byProd || []).map((r) => ({ ...r, name: productName(r), revenue: Number(r.priced_n) ? N(r.revenue) : null,
    per: Number(r.priced_n) ? (N(r.revenue_per_trip) ?? N(r.revenue) / r.priced_n) : null }));
  const priced = list.filter((r) => r.per != null);
  if (!list.length) { empty(p.body, 'No booking in these dates names a product.'); return; }
  const sum = (a, f) => a.reduce((x, r) => x + (Number(f(r)) || 0), 0);
  const total = Math.round(sum(list, (r) => r.revenue) * 100) / 100;
  const nP = sum(list, (r) => r.priced_n);
  if (!priced.length) p.body.append(note(`No product carries a fare in these dates. ${UBER_FARE_WHY}. Until then this table fills from the hotel, Yango and Bolt bookings.`));
  /* ONE PANEL, ONE READ. The tiles took /api/kpis' averages while the table
     and its Total row added the products, so one name read AED 220.30 on the
     tile and AED 47.29 under it wherever the two answers covered different
     bookings. The rate per trip is the products' own total now. The rate per
     km is /api/kpis' only where both count the same bookings; otherwise it is
     the products' own fares over the distance of the bookings that report one,
     or a dash when the rows do not carry it. */
  const same = Number(k?.priced_trips) === nP;
  const kmRows = list.filter((r) => Number(r.priced_km));
  const kmRev = kmRows.length && kmRows.every((r) => r.priced_km_revenue != null) ? sum(kmRows, (r) => r.priced_km_revenue) : null;
  const kmKm = sum(kmRows, (r) => r.priced_km);
  const perKm = same ? N(k.revenue_per_km) : kmRev != null && kmKm ? kmRev / kmKm : null;
  if (priced.length) p.body.append(kpiRow([
    { label: T.GROSS_REVENUE, value: money(total), sub: `on ${fmt(nP)} bookings that carry a fare` },
    { label: T.REVENUE_PER_TRIP, value: nP ? money(total / nP, 'AED', 2) : '—', sub: `over ${fmt(nP)} bookings that carry a fare${same && +k.priced_fee_bookings
      ? `, ${fmt(k.priced_fee_bookings)} of them a cancellation that carried only a fee` : ''}` },
    { label: T.REVENUE_PER_KM, value: perKm == null ? '—' : money(perKm, 'AED', 2), sub: perKm == null ? 'no distance on a booking with a fare'
      : same ? `${money(k.priced_measured_revenue)} over ${fmt(k.priced_km)} km, the ${fmt(k.priced_measured_trips)} trips that report both`
        : `${money(kmRev)} over ${fmt(kmKm)} km, the bookings that report both` },
  ]));
  const host = el('div');
  const table = tableFrom(list, [
    { label: 'Product', key: 'name' },
    { label: 'Bookings', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'With a fare', key: 'priced_n', num: true, render: (r) => fmt(r.priced_n) },
    { label: T.GROSS_REVENUE, key: 'revenue', num: true, render: (r) => (r.revenue == null ? '—' : money(r.revenue)) },
    { label: '% of gross', key: '_s', num: true, sortValue: (r) => N(r.revenue), render: (r) => (total && r.revenue != null ? pct((r.revenue / total) * 100, 1) : '—') },
    { label: T.REVENUE_PER_TRIP, key: 'per', num: true, render: (r) => (r.per == null ? '—' : money(r.per, 'AED', 2)) },
    { label: T.REVENUE_PER_KM, key: 'revenue_per_km', num: true, render: (r) => (r.revenue_per_km == null ? '—' : money(r.revenue_per_km, 'AED', 2)) },
  ], { compact: true, sortable: true, sortId: 'finproducts', defaultSort: { key: 'revenue', dir: 'desc' },
    foot: { name: 'Total', n: fmt(sum(list, (r) => r.n)), priced_n: fmt(nP), revenue: money(total), _s: total ? '100%' : '—',
      per: nP ? money(total / nP, 'AED', 2) : '—', revenue_per_km: perKm != null ? money(perKm, 'AED', 2) : '—' } });
  host.append(table); p.body.append(host);
  if (list.length > 12) foldRows(host, table, { shown: 12, total: list.length, noun: 'product', key: 'finproducts' });
  p.body.append(el('p', 'cap', 'Trip length differs between products, so compare them by the kilometer before moving cars from one to another. Products of two platforms are not alternatives to each other.'));
  const named = (bySvc || []).filter((r) => r.label && r.label !== 'unknown');
  if (named.length) {
    const biz = named.filter((r) => /business|corporate|u4b/i.test(r.label));
    const n = sum(named, (r) => r.n);
    const say = (l) => tierLabel(String(l).replace(/\s+/g, '_')).toLowerCase();
    p.body.append(el('p', 'cap', esc(biz.length
      ? `Uber marks ${pct((sum(biz, (r) => r.n) / n) * 100, 1)} of these trips as business work: ${named.map((r) => `${say(r.label)} ${fmt(r.n)}`).join(', ')}.`
      : `Uber marks all ${fmt(n)} of these trips “${say(named[0].label)}”: no Uber for Business work is on record.`)));
  }
}

function uberPanel(p, comp, k) {
  p.body.innerHTML = '';
  const rows = Array.isArray(comp) ? comp : comp?.rows || [];
  if (comp?.failed) { p.body.append(note(`Uber’s statement could not be read (${comp.failed.slice(0, 120)}).`)); return; }
  if (!rows.length) {
    p.body.append(note(comp?.overlapping
      ? `No whole statement week falls inside these dates. Uber files a week at a time, and ${countOf(comp.overlapping, 'line')} overlap${comp.overlapping === 1 ? 's' : ''} them only in part. `
        + `The record runs ${dateStr(comp.first_period)} to ${dateStr(comp.last_period)}: choose dates that hold a whole week.`
      : 'No line of an Uber weekly statement has been collected for these dates yet.'));
    return;
  }
  const u = uberLines(rows);
  const span = comp?.first_period ? `Uber’s weekly statements inside these dates. The record runs ${dateStr(comp.first_period)} to ${dateStr(comp.last_period)}.` : 'Uber’s weekly statements inside these dates.';
  if (u.lines.length) p.body.append(statement(u.lines, { caption: span }));
  else p.body.append(note('The statements in these dates name their lines and put an amount on none of them.'));
  if (u.unvalued.length) p.body.append(el('p', 'cap', esc(`Named with no amount, so not in the lines above: ${u.unvalued.join(', ')}.`)));
  for (const a of u.apart) p.body.append(el('p', 'cap', esc(`Not added: ${a.name}, ${money(a.amount)}${a.kids.length ? ` (${a.kids.join(', ')})` : ''}. It repeats part of the weekly statement.`)));
  p.body.append(el('p', 'cap', esc(`Whole weeks only, so it is less than Uber’s ${T.GROSS_REVENUE} for these dates. `
    + (k?.statement_net != null ? `Day by day, Uber’s own daily report puts its ${T.NET_REVENUE} for these dates at ${money(k.statement_net)}, before tips and refunds.` : 'Uber’s daily report holds nothing for these dates yet.'))));
}

function tipsPanel(p, tipRows, inc) {
  p.body.innerHTML = '';
  const list = Array.isArray(tipRows) ? tipRows : tipRows?.rows || [];
  /* Tips collected in a week Uber has not filed are left out on purpose, and
     that is not the same absence as none collected (CAL-M1b review). */
  if (!list.length) {
    p.body.append(note((tipRows?.totals?.running_week || []).length ? 'Uber has filed no weekly statement inside these dates yet, so no tip by driver is counted.'
      : 'No tip by driver has been collected for these dates. Uber files a driver’s tips on its weekly statement.'));
    return;
  }
  const all = tipRows?.totals || null;
  const floor = tipRows?.fare_floor ?? 300;
  const ranked = [...list].sort((a, b) => (Number(b.tips) || 0) - (Number(a.tips) || 0)).slice(0, 10);
  const shown = ranked.reduce((a, r) => a + (Number(r.tips) || 0), 0);
  const tot = all?.tips != null ? Number(all.tips) : list.reduce((a, r) => a + (Number(r.tips) || 0), 0);
  p.body.append(tableFrom(ranked, [
    { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, nameCase(r.driver_name) || r.driver_ext_id) },
    { label: T.TIPS, key: 'tips', num: true, render: (r) => money(r.tips, 'AED', 2) },
    { label: 'Fares after commission', key: 'fare', num: true, render: (r) => (r.fare == null ? '—' : money(r.fare)) },
    { label: 'Tips, % of fares', key: 'tip_pct', num: true, render: (r) => (r.tip_pct == null ? '—'
      : Number(r.fare) >= floor ? pct(r.tip_pct, 2) : `<span class="dim" title="under ${esc(money(floor))} of fares: too little to compare">${pct(r.tip_pct, 2)}</span>`) },
  ], { compact: true, sortable: true, sortId: 'tips', defaultSort: { key: 'tips', dir: 'desc' },
    foot: { driver_name: 'All drivers', tips: money(tot, 'AED', 2), fare: all?.fare != null ? money(all.fare) : '—',
      tip_pct: Number(all?.fare) ? pct((tot / Number(all.fare)) * 100, 2) : '—' } }));
  const wait = all?.running_week || [];
  const more = [`The ten who were tipped most, ${money(shown)} of ${money(tot)}, from the weekly statements Uber has closed`
    + `${all?.drivers ? ` for ${countOf(all.drivers, 'driver')}${all.tipped_drivers ? `, ${fmt(all.tipped_drivers)} of them tipped` : ''}` : ''}.`];
  if (tipRows?.excluded_n) more.push(`${countOf(tipRows.excluded_n, 'driver')} with under ${money(floor)} of fares ${plural(tipRows.excluded_n, 'is', 'are')} not listed.`);
  if (inc?.tips != null && Math.abs(Number(inc.tips) - tot) >= 1) more.push(`The ${T.TIPS} line of the Income Statement, ${money(inc.tips)}, is larger: it reads Uber’s daily report, which already holds the open week, and Bolt’s and Yango’s tips.`);
  for (const w of wait) more.push(`Not counted here: ${sourceLabel(w.platform)} ${dayStr(w.from)} to ${dayStr(w.to)}, because ${w.why}.`);
  p.body.append(el('p', 'cap', esc(more.join(' '))));
}

function ledgerPanel(p, ledger) {
  p.body.innerHTML = '';
  if (ledger?.failed) { p.body.append(note(`Yango’s ledger could not be read (${ledger.failed.slice(0, 120)}).`)); return; }
  if (!ledger?.length) { empty(p.body, 'Yango filed no ledger line for these dates.'); return; }
  const priced = ledger.filter((r) => r.amount != null && Number(r.amount) !== 0).map((r) => ({ ...r, amount: Number(r.amount), name: ledgerName(r.category) }));
  const flat = ledger.filter((r) => r.amount != null && Number(r.amount) === 0);
  const blank = ledger.filter((r) => r.amount == null);
  const side = (f) => priced.filter(f).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  const add = side((r) => r.amount > 0), took = side((r) => r.amount < 0);
  const sum = (a) => Math.round(a.reduce((x, r) => x + r.amount, 0) * 100) / 100;
  const entries = (r) => countOf(r.n, 'entry', 'entries');
  p.body.append(statement([
    ...add.map((r) => ({ label: r.name, value: money(r.amount), note: entries(r) })),
    { label: 'Credits', value: money(sum(add)), kind: 'sub' },
    ...took.map((r) => ({ label: r.name, value: money(r.amount), note: entries(r) })),
    { label: 'Debits', value: money(sum(took)), kind: 'sub' },
    { label: 'Credits less debits', value: money(sum(priced)), kind: 'total', note: 'fares of both kinds, tips and tolls, after Yango’s commission' },
  ], { caption: 'Yango’s own ledger of the fleet’s account, in these dates' }));
  const names = (a) => a.map((r) => `${ledgerName(r.category)} (${entries(r)})`).join(', ');
  if (flat.length) p.body.append(el('p', 'cap', esc(`Filed at AED 0.00: ${names(flat)}.`)));
  if (blank.length) p.body.append(el('p', 'cap', esc(`Filed with no amount, so not in the lines above: ${names(blank)}.`)));
}

export async function renderFinance(root) {
  const gen = currentGen();
  const AKB = glanceBand(root, windowLabel());
  loading(AKB.tilesHost);
  const today = dubaiDay(new Date());
  const to = el('div'); root.append(to);
  to.append(go(`From ${T.GROSS_REVENUE} to ${T.GROSS_PROFIT}, line by line: ${link('income', T.INCOME_STATEMENT)}.`),
    go(`Where this ${T.NET_REVENUE} is now, and who holds the cash: ${link('where', 'Where the money is')}.`),
    go(`Each platform, from ${T.GROSS_REVENUE} to ${T.NET_REVENUE}: ${link('revenue', 'Revenue by platform')}.`));
  const pDay = panel(`${T.NET_REVENUE} by day`, 'By the day the trips ran.', 'fin-money');
  const pUber = panel('Uber’s statement, from fare to payout', 'Uber’s own weekly lines, in the order it adds them.', 'fin-components');
  const pPay = panel(`${T.PAYOUT_REPORT}, by day`, 'By the day the work was done, not the day a transfer arrived.', 'fin-payouts');
  const pTier = panel('Revenue by product', 'What each kind of ride brings in.', 'fin-tiers');
  const pTips = panel('Tips by driver', 'From Uber’s weekly statements.', 'fin-tips');
  const pLed = panel('Yango’s ledger: credits and debits', 'What Yango added to the fleet’s account and what it took.', 'fin-ledger');
  const all = [pDay, pUber, pPay, pTier, pTips, pLed];
  for (const p of all) { root.append(p.panel); loading(p.body); }
  const absHost = el('div'); root.append(absHost);

  /* An empty answer is a failed one: it is said, never read as nought. */
  const read = (path) => q(path).then((r) => r || failed(null), failed);
  const [inc, w, k, byProd, bySvc, comp, tipRows, fin, ledger] = await Promise.all([
    read('/api/finance/income-statement'), canOpenView('where') ? read('/api/money/where') : Promise.resolve({ failed: NOT_SHOWN }),
    q('/api/kpis').catch(() => null), q('/api/mix').catch(() => []), q('/api/mix', { by: 'service' }).catch(() => []),
    read('/api/earnings/components'), q('/api/earnings/tips').catch(() => []),
    q('/api/finance/daily').catch(() => null), read('/api/finance/ledger'),
  ]);
  if (!alive(gen)) return;
  const P = Object.fromEntries((w.places || []).map((p) => [p.key, p]));

  const vd = financeVerdict(inc, P);
  verdict(AKB.vHost, vd);
  const tiles = financeTiles({ inc, P, k, today, whereFailed: w.failed });
  glance(AKB.tilesHost, bandTiles(tiles, { figure: vd.figure || null, reasons: Object.fromEntries(tiles.filter((t) => t.na).map((t) => [t.label, t.na])) }).tiles);

  dailyPanel(pDay, inc, today);
  uberPanel(pUber, comp, k);
  payoutPanel(pPay, fin);
  tiersPanel(pTier, byProd, bySvc, k);
  tipsPanel(pTips, tipRows, inc);
  ledgerPanel(pLed, ledger);

  /* † what no provider tells us, with the reason that is true. Charging is
     measured; what is not is on the statement's own lines (finance 3). */
  const costs = [...(inc.cost_of_revenue?.lines || [])].filter((l) => l.value == null && l.absent_reason);
  const COST = { charging: T.CHARGING_COST, driver_pay: T.DRIVER_PAY, salik_paid: T.SALIK_PAID };
  absenceBand(absHost, [
    k ? { label: 'Bookings that carry a fare', hl: true, fig: k.priced_pct != null ? pct(k.priced_pct, 1) : null, none: 'None',
      why: k.priced_pct == null ? 'No booking in these dates carries a fare.'
        : `${fmt(k.trips - k.priced_trips)} of ${fmt(k.trips)} carry none: most were cancelled, and Uber’s trip list has no fare column, so a fare arrives with Uber’s payments report. No amount is guessed for them.` } : null,
    { label: T.BANK_STATEMENT, none: 'Not read', why: `${NO_BANK_FEED[0].toUpperCase()}${NO_BANK_FEED.slice(1)}.` },
    ...costs.map((l) => ({ label: COST[l.key] || l.key, none: 'Not measured', why: sentence(l.absent_reason) })),
  ].filter(Boolean));
  pageFoot({ colophon: [`${windowLabel()} · Dubai time`, inc.net_revenue != null ? `${money(inc.net_revenue)} ${T.NET_REVENUE}` : null] }, root);
}

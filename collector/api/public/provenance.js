/* THE AUDIT TRAIL: how Net Revenue is built, feed by feed.
   ─────────────────────────────────────────────────────────────────────────
   Money reaches this fleet through nine feeds, and three of Uber's carry the
   same trips at three points: the fare, what is left after the commission, and
   what is left of that after the cash the drivers kept. So most of what is
   stored is deliberately NOT added into Net Revenue, and a reader has to be
   able to see which feed is, which is not, and why.

   REBUILT 2026-12-25 (UI audit of 2026-12-24, provenance 1–9). What was wrong:

   IT COULD NOT TRACE ITS OWN HEADLINE. The page led with a mixed-basis figure
   (AED 1,031,946.29: Uber after its commission, Bolt and Yango before theirs)
   and the feeds it marked "counted" came to AED 133,002.40, 13% of it, with
   the rest "matching no call listed here". It leads with Net Revenue now, the
   Income Statement's own (GET /api/finance/income-statement), and the trail is
   that answer's own lines with the feed beside each one. The lines add up to
   it; nothing is computed here.

   TWO LISTS OF ONE THING, IN CODE NAMES. Ranked bars of amounts that "are never
   added", used against unused by ink against grey alone, then the same feeds
   again in two tables with one sixty-word reason four times over. One table: a
   row a feed, Used? in a word, the reason in a few. The names are statement_feeds.js.

   A FEED WITH NO SUM HAS NO AMOUNT. "AED 1,516,873.86 returned" by Uber's daily
   earnings report held most days twice, once in the week and once alone; the
   weekly lines hold each total beside the parts inside it. Both are dashes now,
   and the row says so and says what was sent. */
import { el, esc, panel, loading, tableFrom, sourceLabel, money, pct, countOf, plural, andList, glance, secHead, absenceBand, pageFoot, statement, dayStr } from './ui.js';
import { unread } from './access.js';
import { fmt, empty } from './charts.js';
import { q, href, windowLabel } from './data.js';
import { T } from './terms.js';
import { incomeLines, awaiting, platformName, fleetName } from './finlines.js';
import { lineName } from './uber_lines.js';
import { KIND, kindName, feedOf, feedName, ledgerName, noSum } from './statement_feeds.js';

const num = (v) => (v == null ? null : Number(v));
const r2 = (v) => Math.round(v * 100) / 100;

/* ── the trail ─────────────────────────────────────────────────────────── */
const FARES = { uber: 'uber_trips', hotel: 'hotel_trip_report', bolt: 'bolt_order_history', yango: 'yango_orders' };
/** The Income Statement's own lines, a platform at a time, each with the feed
    it is read from. A platform's parts add up to its Net Revenue, and the
    platforms to the page's. */
export function trail(inc) {
  const out = [], wait = awaiting(inc.by_day);
  const part = (label, v, note) => { if (v != null && Number(v) !== 0) out.push({ label, value: money(v), note, kind: 'of' }); };
  for (const b of [...(inc.by_platform || [])].sort((x, y) => (num(y.net_revenue) || 0) - (num(x.net_revenue) || 0))) {
    const p = b.platform, name = platformName(p), books = p === 'yango' ? 'yango_park_ledger' : 'bolt_order_history';
    const est = p === 'uber' && wait.amount ? `. Of it ${money(wait.amount)} is an estimate: Uber has not filed ${andList(wait.days.map((d) => dayStr(d.day)))}, so ${plural(wait.days.length, 'that day is', 'those days are')} the fares less the fee on each trip` : '';
    const basis = b.basis ? `${b.basis[0].toUpperCase()}${b.basis.slice(1)}` : '';
    out.push({ label: `${name}: ${T.NET_REVENUE}`, kind: 'sub',
      ...(b.net_revenue == null ? { na: b.absent_reason || 'not measured for these dates' } : { value: money(b.net_revenue), note: `${basis}${est}` }) });
    part('Gross Revenue, before any commission', b.gross_revenue, `${feedName(FARES[p])}, trip by trip`);
    if (p === 'hotel') { out.push({ label: 'Commission', value: 'none', note: 'our own channel', kind: 'of' }); continue; }
    if (p === 'uber' && b.commission_parts?.service_fee != null) {
      part('Uber’s service fee', b.commission_parts.service_fee, `${feedName('uber_trips')}, the fee on each trip`);
      part('VAT on that fee', b.commission_parts.vat_on_fee, feedName('uber_fleet_statement'));
    } else if (b.platform_commission == null) out.push({ label: `${name}’s commission`, na: b.absent_reason || 'not measured for these dates', kind: 'of' });
    else part(`${name}’s commission`, b.platform_commission, p === 'uber' ? feedName('uber_trips') : `${feedName(books)}`);
    part('Tips', b.tips, feedName(p === 'uber' ? 'uber_fleet_statement' : books));
    part('Tolls (Salik)', b.tolls, feedName(books));
    part('Refunds, tolls included', b.refunds, feedName('uber_fleet_statement'));
  }
  /* The total, and an investor's part where the statement holds one: the
     Income Statement's own lines, down to the company's Net Revenue. */
  const down = incomeLines(inc, { fromNet: true });
  const at = down.findIndex((l) => l.label === T.NET_REVENUE);
  out.push(...down.slice(0, at + 1).map((l) => (l === down[0] && !l.na ? { ...l, note: 'the platforms above, added up' } : l)));
  return out;
}

/* ── the feeds ─────────────────────────────────────────────────────────── */
/** One row a feed, both fleets together, with the split under it. */
export function feedRows(d, inc) {
  const m = new Map();
  for (const r of d.rows) {
    const k = `${r.source}|${r.kind}`;
    if (!m.has(k)) m.set(k, { source: r.source, platform: r.platform, kind: r.kind, all: [] });
    m.get(k).all.push(r);
  }
  const rows = [...m.values()].map((f) => {
    const add = (k) => f.all.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    const by = (k, say = fmt) => f.all.filter((r) => r[k]).map((r) => (r.fleet_id ? `${fleetName(r.fleet_id)} ${say(r[k])}` : say(r[k]))).join(', ');
    const twice = add('restated_rows'), sent = r2(add('amount')), use = feedOf(f.source);
    const why = [use.why];
    if (noSum(f.source)) why.push('each total and the parts inside it are both lines, so there is no sum');
    if (twice) why.push(`it sent ${money(sent)}, but ${fmt(twice)} of its ${fmt(add('rows_seen'))} figures cover days another of them covers`);
    return { ...f, seen: add('rows_seen'), twice, days: add('reported_days'), spans: add('period_rows'), longest: Math.max(...f.all.map((r) => Number(r.max_period_days) || 1)),
      drivers: by('drivers'), fleets: f.all.length > 1 && !twice && !noSum(f.source) ? by('amount', money) : f.all.map((r) => fleetName(r.fleet_id)).filter(Boolean).join(', '),
      amount: twice || noSum(f.source) ? null : sent, used: use.used, why: why.join('; ') };
  });
  /* Uber's daily fleet statement is stored with the accounts, not with these
     feeds, and Net Revenue reads three lines of it: it is a row like the rest. */
  const u = (inc?.by_platform || []).find((b) => b.platform === 'uber');
  const lines = u ? [u.commission_parts?.vat_on_fee, u.tips, u.refunds].filter((v) => v != null).map(Number) : [];
  if (lines.length) {
    const use = feedOf('uber_fleet_statement');
    rows.push({ source: 'uber_fleet_statement', platform: 'uber', kind: null, seen: null, twice: 0, days: null, spans: null, longest: 1, drivers: '', fleets: '', amount: r2(lines.reduce((a, v) => a + v, 0)), used: use.used, why: use.why });
  }
  const rank = { Yes: 0, 'In part': 1, 'Not known': 2, No: 3 };
  return rows.sort((a, b) => (rank[a.used] ?? 2) - (rank[b.used] ?? 2) || Math.abs(b.amount || 0) - Math.abs(a.amount || 0));
}

/* ── the platforms' own words ──────────────────────────────────────────── */
/* Each name beside the line of ours it belongs to (provenance 7). A name that
   holds other names is a subtotal and is said to be one. */
const GROSS = ['fare', 'little_fare', 'surge', 'wait_time', 'transport_fare_charges_via_wait_time', 'cancellation', 'transport_fare_cancellation_extra_waiting',
  'transport_fare_charges_reserve_reservation_fee_coupled', 'business_products_surcharge', 'adjustment', 'intermediary_fare_spot_driver_adjust_up'];
const FEE = ['service_fee', 'tax_on_service_fee', 'platform_ride_fee', 'platform_ride_vat', 'platform_reposition_fee'];
const BACK = ['reimbursements_expenses', 'reimbursements', 'refunds', 'toll', 'toll_reimbursement', 'sharjah_city_surcharge', 'airport_fee_partner', 'expenses', 'compensation', 'promotion_discount', 'promotion_promocode'];
const SUBTOTAL = ['your_earnings', 'earnings', 'net_fare'];
export function termOf({ source, category: c }) {
  const yango = String(source || '').startsWith('yango');
  if (yango && (c === 'card' || c === 'cash_collected')) return T.GROSS_REVENUE;
  if (yango && c === 'platform_mandatory_fee') return 'None: the rider pays it on top of the fare';
  if (c === 'card_toll_road') return T.TOLLS;
  if (c === 'cash_collected' || c === 'payouts') return T.CASH_FARES;
  if (GROSS.includes(c)) return T.GROSS_REVENUE;
  if (FEE.includes(c)) return T.PLATFORM_COMMISSION;
  if (c === 'tip') return T.TIPS;
  if (BACK.includes(c)) return T.REFUNDS;
  if (SUBTOTAL.includes(c)) return 'A subtotal: it holds other lines';
  return 'Other';
}
const TERM_ORDER = [T.GROSS_REVENUE, T.PLATFORM_COMMISSION, T.TIPS, T.TOLLS, T.REFUNDS, T.CASH_FARES, 'A subtotal: it holds other lines'];
const orderOf = (t) => { const i = TERM_ORDER.indexOf(t); return i < 0 ? 99 : i; };
const FIRST = 12;

function namesPanel(root, d) {
  const p = panel('The platforms’ own names, beside ours', 'What each platform calls a line, what it means, and the line of the Income Statement it belongs to. Some names hold others, so the amounts are not added up.', 'prov-names');
  const rows = d.categories.map((c) => ({ ...c, amount: num(c.amount), term: termOf(c), say: String(c.source || '').startsWith('yango') ? ledgerName(c.category) : lineName(c.category) }))
    .sort((a, b) => orderOf(a.term) - orderOf(b.term) || Math.abs(b.amount || 0) - Math.abs(a.amount || 0));
  const host = el('div'), more = el('p', 'cap'); let open = false;
  more.dataset.fx = 'keep';
  p.body.append(host, more);
  (function draw() {
    host.innerHTML = ''; more.innerHTML = '';
    host.append(tableFrom(open ? rows : rows.slice(0, FIRST), [
      { label: 'The platform’s own name', key: 'category', render: (c) => `“${esc(String(c.category || '').replace(/_/g, ' '))}”` },
      { label: 'In plain words', key: 'say', render: (c) => esc(c.say) },
      { label: 'Our line', key: 'term', render: (c) => esc(c.term) },
      { label: 'Data feed', key: 'source', render: (c) => esc(feedName(c.source)) },
      { label: 'Figures', key: 'rows_seen', num: true, render: (c) => fmt(c.rows_seen) },
      { label: 'Amount', key: 'amount', num: true, render: (c) => (c.amount == null ? '—' : esc(money(c.amount))) },
    ], { compact: true, cards: true, cardLead: 'say' }));
    if (!open && rows.length > FIRST) {
      more.append(`The first ${FIRST} of ${fmt(rows.length)}. `);
      const b = el('button', 'chip', `Show all ${fmt(rows.length)}`); b.type = 'button'; b.onclick = () => { open = true; draw(); };
      more.append(b);
    }
  }());
  root.append(p.panel);
}

export async function renderProvenance(root) {
  root.innerHTML = '';
  loading(root);
  const [d, inc] = await Promise.all([
    q('/api/money/sources').catch(() => null),
    q('/api/finance/income-statement').catch(() => null),
  ]);
  root.innerHTML = '';
  if (!d?.rows) { empty(root, 'The list of feeds did not load', 'Open the page again in a minute. Data health says whether the platforms’ feeds are running.'); return; }
  if (!d.rows.length) { empty(root, 'No platform sent an amount for these dates', 'That is not proof of a quiet week. Missing days says which feeds ran.'); return; }

  const feeds = feedRows(d, inc), net = num(inc?.net_revenue), wait = awaiting(inc?.by_day);
  const here = [...new Set(d.rows.map((r) => r.platform))];
  const known = [...new Set([...(inc?.by_platform || []).map((b) => b.platform), ...here])];
  const n = (u) => feeds.filter((f) => f.used === u).length;
  const band = el('section', 'cband'), tiles = el('div');
  band.append(secHead('00', 'At a glance', windowLabel()), tiles);
  root.append(band);
  glance(tiles, [
    net == null ? { label: T.NET_REVENUE, hero: true, na: inc?.net_revenue_absent_reason || unread('/api/finance/income-statement', 'the Income Statement did not load, so the figure this page explains is not known here') }
      : { label: T.NET_REVENUE, value: money(net), hero: true, sub: 'the same figure as on the Income Statement and Where the money is' },
    inc?.by_day && wait.amount ? { label: 'Of it, an estimate', value: money(wait.amount), sub: `${countOf(wait.days.length, 'Uber day')} with no statement yet: ${andList(wait.days.map((x) => dayStr(x.day)))}` }
      : inc?.by_day ? { label: 'Of it, an estimate', value: money(0), sub: 'Uber has filed every day in these dates' } : { label: 'Of it, an estimate', na: 'the Income Statement did not say which days Uber has not filed' },
    { label: 'Data feeds', value: fmt(feeds.length), sub: `${fmt(n('Yes'))} used in ${T.NET_REVENUE}, ${fmt(n('In part'))} used in part, ${fmt(n('No') + n('Not known'))} not used` },
    { label: 'Platforms with money', value: `${fmt(here.length)} of ${fmt(known.length)}`, sub: andList(here.map(sourceLabel)) },
  ]);

  const tp = panel(net == null ? 'How it is built' : `How ${money(net)} is built`, 'Each line, and the feed it is read from. A platform’s lines add up to its Net Revenue, and the platforms to the total.', 'prov-trail');
  if (inc && (inc.by_platform || []).length) {
    tp.body.append(statement(trail(inc)));
    const links = el('p', 'cap', `The same lines in one column: <a class="lnk" href="${href('income')}">the Income Statement</a>. Where this money is now: <a class="lnk" href="${href('where')}">settled, with drivers or still owed</a>.`);
    links.dataset.fx = 'keep';
    tp.body.append(links);
  } else empty(tp.body, inc?.net_revenue_absent_reason || unread('/api/finance/income-statement', 'The Income Statement did not load, so its lines cannot be listed here.', 'The Income Statement is not shown to your role.'));
  root.append(tp.panel);

  const fp = panel('Every data feed that carries money', 'One ride is seen up to three times: as a fare, as a line inside a payout, and in the payout. Net Revenue counts it once.', 'prov-feeds');
  fp.body.append(tableFrom(feeds, [
    { label: 'Data feed', key: 'source', render: (f) => `<b>${esc(feedName(f.source))}</b>` },
    { label: 'What it holds', key: 'kind', render: (f) => (f.kind ? `${esc(kindName(f.kind))}<br><span class="dim">${esc(KIND[f.kind]?.holds || '')}</span>` : `Account statement<br><span class="dim">Uber’s own total for the fleet, a day at a time</span>`) },
    { label: 'Covers', key: 'longest', render: (f) => (f.longest <= 1 ? 'One day each' : f.days ? `Up to ${fmt(f.longest)} days each<br><span class="dim">${fmt(f.days)} are single days</span>` : `Up to ${fmt(f.longest)} days each`) },
    { label: 'Figures', key: 'seen', num: true, render: (f) => (f.seen == null ? '<span class="dim">not counted here</span>' : fmt(f.seen)) },
    { label: 'Drivers', key: 'drivers', num: true, render: (f) => (f.drivers ? esc(f.drivers) : '<span class="dim">whole fleet</span>') },
    { label: 'Amount', key: 'amount', num: true, render: (f) => `${f.amount == null ? '<span class="ent-off">no sum</span>' : `<b>${esc(money(f.amount))}</b>`}${f.fleets ? `<br><span class="dim">${esc(f.fleets)}</span>` : ''}` },
    { label: 'Used?', key: 'used', render: (f) => `<b>${esc(f.used)}</b>` },
    { label: 'For what, or why not', key: 'why', render: (f) => `<span class="wrap">${esc(f.why)}</span>` },
  ], { compact: true, cards: true, cardLead: 'source' }));
  const seen = feeds.reduce((a, f) => a + (f.seen || 0), 0), twice = feeds.reduce((a, f) => a + f.twice, 0);
  fp.body.append(el('p', 'cap', esc(`${fmt(seen)} figures in all. ${twice ? `${fmt(twice)} of them (${pct((twice / seen) * 100, 1)}) cover days another figure of the same feed covers, `
    + `all in ${andList(feeds.filter((f) => f.twice).map((f) => feedName(f.source)))}; the longer period is the one counted.` : 'None covers a day another of the same feed covers.'}`)));
  root.append(fp.panel);

  if (d.categories?.length) namesPanel(root, d);

  const silent = known.filter((p) => !here.includes(p)), whole = feeds.filter((f) => !f.drivers && f.kind);
  const abs = el('div'); root.append(abs);
  absenceBand(abs, [
    { label: 'One total of every feed', hl: true, fig: null, none: 'Not an amount', why: 'The feeds hold the same trips at different points, so adding them counts money more than once.' },
    ...(silent.length ? [{ label: 'Platforms that sent no amount', fig: null, none: andList(silent.map(sourceLabel)), why: 'It is on the Income Statement for these dates, and none of its feeds sent an amount.' }] : []),
    ...(inc?.net_revenue_absent_reason ? [{ label: T.NET_REVENUE, fig: null, none: 'Not measured', why: inc.net_revenue_absent_reason }] : []),
    ...(whole.length ? [{ label: 'Whose money it is', fig: null, none: `Not named in ${countOf(whole.length, 'feed')}`, why: `${andList(whole.map((f) => feedName(f.source)))} ${plural(whole.length, 'is', 'are')} about the fleet, not about named drivers.` }] : []),
    { label: T.BANK_STATEMENT, fig: null, none: 'Not read', why: 'FleetMirror reads what the platforms send. No feed here is the bank’s: a person loads its statement on Bank match.' },
  ]);
  pageFoot({ colophon: [windowLabel(), countOf(feeds.length, 'data feed')] }, root);
}

/* #platforms: which booking channel brings the work and the money, and how
   well does each one complete it?
   ───────────────────────────────────────────────────────────────────────
     #platforms            the channels side by side
     #platforms/tiers      the car types riders asked for, and which cars
                           carry the premium ones
     #platforms/funnel     the offers each channel made, and how many were taken

   (The addresses keep their first names, because they are in people's
   bookmarks and in the access rules; the words on the tabs changed.)

   Rebuilt 2026-12-25 to the approved mockup (the audit, Platforms 0 to 12).
   What was wrong, as measured on production that day:

   1. A COUNT UNDER THE WRONG NAME. "Declined the offer · only Yango 212".
      Bolt filed all 212. The name was taken from the driver report in the table
      underneath, which only Yango files, and not from the place the count came
      from. Every count here is now read per channel, so its channel is its own.
   2. THREE DIFFERENT "OFFER" FIGURES on one page: 212 turned down, 21 offered,
      2 lost. There is one table, a row per channel, and the source of each.
   3. THE MONEY WAS A GREY NOTE ("AED 1,205,407.87 reported"). It is a column,
      with Revenue per Trip and Revenue per km, and a total that ties.
   4. BOLT COMPLETED 49.3% AND NOTHING SAID WHY. The outcomes stand beside the
      rate, and a channel below the others says where its bookings went and
      what to do about it.
   5. "Behind the best car of their own model: 70" over a panel saying that is
      not a shortfall. It is a spread, and it is called one.
   6. The car types had no money, under a note that this was deliberate because
      Uber sends no fares. It has sent them since September 2026.

   Moved out of app.js as it was rebuilt: a page's code loads when it is
   opened, and app.js loads with the first screen. */
import { el, esc, panel, loading, tableFrom, tabBar, entity, dayStr, dateStr, dtStr, money, pct, custody, sourceLabel, sourceToken,
  countOf, sentence, verdict, dominantBar, andList, glance, glanceBand, bandTiles, absenceBand, pageFoot, pill, swatch,
  foldRows } from './ui.js';
import { hbars, donut, fmt, empty } from './charts.js';
import { state, q, qAll, href, hrefFilter, setFilter, windowLabel, windowNote, currentGen, alive } from './data.js';
import { fleetLabel, hides } from './access.js';
import { shareOf } from './verdicts.js';
import { membersOf } from './cohorts.js';
import { carType, carTypeOf } from './cartypes.js';
import { PART } from './findingwords.js';
import { T } from './terms.js';

const TABS = [
  { id: 'share', label: 'Share of work', ic: '◨' },
  { id: 'tiers', label: 'Car types', ic: '◆' },
  { id: 'funnel', label: 'Offers accepted', ic: '⌁' },
];
/* The channels this fleet books through. The tracker is not one: it sees the
   car move and knows nothing of a booking. */
const CHANNELS = ['uber', 'bolt', 'hotel', 'yango'];
/* Which channels file an offer the driver did not take. Measured, not guessed
   (api/cancellation_sql.js OFFER_CHANNELS: all 5,307 of 2026 came from Bolt).
   For the others the count is not nought, it is not filed. */
const FILES_REFUSALS = new Set(['bolt']);
const REV_PER_TRIP = 'Revenue per Trip', REV_PER_KM = 'Revenue per km';
const DASH = '\u2014';
/* After a "no", a list is joined with or: "no booking came from Yango, Bolt and
   the hotel" is also true when two of the three sent some. */
const orList = (a) => andList(a).replace(/ and (?=\S+( \S+)*$)/, ' or ');
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const dash = (why) => `<span class="ent-off" title="${esc(why)}">${DASH}</span>`;
const count = (v, why) => (num(v) == null ? dash(why) : fmt(v));
const aed = (v, why) => (num(v) == null ? dash(why) : money(v));
/* Two bookings in twenty thousand are not "0.0%". */
const share = (n, of) => (!(of > 0) ? DASH : n > 0 && n / of < 0.0005 ? '<0.1%' : pct((n / of) * 100, 1));
/* One decimal always: a column reading 13.9, 14, 14.2 does not line up. */
const one = (v) => Number(v).toFixed(1);
/* A channel inside a sentence. The hotel channel's label is "Hotel", which is
   a word and not a name: "Uber and Hotel file no offers". */
const said = (p) => (p === 'hotel' ? 'the hotel channel' : sourceLabel(p));
const Said = (p) => said(p).replace(/^t/, 'T');
const keep = (node) => { node.dataset.fx = 'keep'; return node; };
const link = (to, words) => `<a class="lnk" href="${to}">${esc(words)}</a>`;
const chan = (p) => `<span class="chn">${swatch(p)}${esc(sourceLabel(p))}</span>`;
const NO_LOAD = 'the figures for these dates did not load';
/* Who a sentence is about while the page's filters are on. "No channel took a
   booking in these dates" stood on a page narrowed to Bolt, over a day on which
   Uber took twelve (review of 2026-12-25). */
const inFleet = () => (state.fleet ? ` in ${fleetLabel(state.fleet)}` : '');
const nobodyTook = () => `${state.platform ? Said(state.platform) : 'No channel'} took ${state.platform ? 'no' : 'a'} booking in these dates${inFleet()}.`;
const everyChannel = () => (state.platform ? said(state.platform) : 'all channels');

export async function renderPlatforms(root) {
  const tab = TABS.some((t) => t.id === state.param) ? state.param : 'share';
  root.append(tabBar(TABS, tab, (id) => href('platforms', id === 'share' ? null : id)));
  const host = el('div', 'stack'); root.append(host);
  if (tab === 'tiers') return carTypesTab(host);
  if (tab === 'funnel') return offersTab(host);
  return shareTab(host);
}

/* How a booking ended, in the words Fleet activity uses for the same five
   counts (overview.js OUTCOMES), from the same answer (/api/kpis). */
const OUTCOMES = [
  ['Trip completed', 'completed_trips'], ['Offer not taken', 'declined_offers'], ['Cancelled by rider', 'cancelled_by_rider'],
  ['Cancelled by driver', 'cancelled_by_driver'], ['Cancelled, reason not given', 'cancelled_unsaid'],
  ['Other outcome', 'other_outcome'], ['No outcome filed', 'no_outcome'],
];
/* Whether a channel could have filed this outcome at all. Yango writes
   "cancelled" and never by whom, so 0 beside "Cancelled by rider" would clear
   the rider of 25 cancellations nobody attributed. */
const notFiled = (platform, key, k) => {
  if (key === 'declined_offers' && !FILES_REFUSALS.has(platform)) return `${said(platform)} does not file an offer the driver did not take`;
  if (['cancelled_by_rider', 'cancelled_by_driver'].includes(key) && num(k?.cancelled_unsaid) > 0
    && !(num(k?.cancelled_by_rider) + num(k?.cancelled_by_driver))) return `${said(platform)} files "cancelled" and never says by whom`;
  return null;
};

/* The channels of the window, one row each, biggest first; and their total,
   added from the rows so that every column ties to the figure under it. */
async function channelRows() {
  const [byPlat, K] = await Promise.all([q('/api/mix', { by: 'platform' }), q('/api/kpis').catch(() => null)]);
  const per = await Promise.all(byPlat.map((r) => q('/api/kpis', { platform: r.label }).catch(() => null)));
  const n = byPlat.reduce((a, r) => a + shareOf(r), 0);
  const rows = byPlat.map((r, i) => ({ p: r.label, n: shareOf(r), k: per[i], done: num(per[i]?.completed_trips), of: num(per[i]?.bookable_trips),
    rate: num(per[i]?.completion_pct), revenue: num(r.revenue), priced: num(r.priced_n), perTrip: num(r.revenue_per_trip),
    km: num(r.avg_km), perKm: num(r.revenue_per_km) }));
  const add = (key) => (rows.some((r) => r[key] != null) ? rows.reduce((a, r) => a + (r[key] || 0), 0) : null);
  /* Trips Completed only when every channel's own count arrived: a total with a
     channel missing from it is not the fleet's. */
  const whole = rows.length > 0 && rows.every((r) => r.done != null && r.of != null);
  const done = whole ? add('done') : num(K?.completed_trips), of = whole ? add('of') : num(K?.bookable_trips);
  const revenue = add('revenue'), priced = add('priced');
  return { rows, K, all: { n, done, of, rate: of > 0 ? +((done / of) * 100).toFixed(1) : null, revenue, priced,
    perTrip: revenue != null && priced > 0 ? revenue / priced : null, km: num(K?.avg_km), perKm: num(K?.revenue_per_km),
    /* Fares exist and the amounts were withheld: a different fact from "no
       booking carries a fare", and the page must not say the second. */
    hidden: revenue == null && priced > 0 } };
}

/* ── Share of work ───────────────────────────────────────────────────────── */
async function shareTab(root) {
  const gen = currentGen();
  const B = glanceBand(root, windowLabel());
  const tableP = panel('Channels side by side', 'Every booking of these dates, whether or not it was completed', 'plat-table');
  const barP = panel('Share of bookings', 'Choose a channel to see its drivers and to show only that channel everywhere', 'plat-share');
  const doneP = panel('Completion Rate by channel', 'Trips Completed, of the channel\u2019s own bookings', 'plat-done');
  const endP = panel('How each channel\u2019s bookings ended', 'The channels\u2019 own outcomes, added up in one set of words', 'plat-ends');
  const kmP = panel('Average trip distance by channel', 'Bookings that carry a distance', 'plat-km');
  const fleetP = panel('Bookings by fleet', null, 'plat-fleet');
  const heldP = panel('Data held per channel', 'How far back the bookings go, and when each channel last sent any', 'plat-held');
  const absHost = el('div');
  const g1 = el('div', 'grid g2'); g1.append(doneP.panel, endP.panel);
  const g2 = el('div', 'grid g2'); g2.append(kmP.panel, fleetP.panel);
  root.append(tableP.panel, barP.panel, g1, g2, heldP.panel, absHost);
  [tableP, barP, doneP, endP, kmP, fleetP, heldP].forEach((p) => loading(p.body));
  /* qAll for the record of what is held: the table lists every channel, so it
     follows the dates and not the channel filter. */
  const [{ rows, K, all }, byFleet, plats] = await Promise.all([channelRows(), q('/api/mix', { by: 'fleet' }), qAll('/api/platforms')]);
  if (!alive(gen)) return;
  /* A channel with nothing in the window stays in the list. A channel absent
     from a table reads as a channel that does not exist. Under a channel
     filter only that channel was asked about. */
  const silent = [...new Set(plats.filter((r) => r.platform !== 'fms' && !(num(r.window_bookings) > 0) && !rows.some((x) => x.p === r.platform)
    && (!state.platform || state.platform === r.platform)).map((r) => r.platform))]
    .filter((p) => !plats.some((r) => r.platform === p && num(r.window_bookings) > 0));

  B.band.querySelector('.sechd-note').textContent = windowNote(plats[0]?.window_from, plats[0]?.window_to);
  shareGlance(B, { rows, all, K, silent });
  sideBySide(tableP.body, { rows, all, silent });
  barP.body.innerHTML = '';
  /* The bar is also the control: choosing a channel narrows the dashboard. A
     silent channel is still a real choice, and "Bolt did nothing here" is the
     answer somebody chasing a dead sign-in wants. */
  dominantBar(barP.body, rows.map((r, i) => ({ label: sourceLabel(r.p), key: r.p, value: r.n, cls: `c${i + 1}`, token: sourceToken(r.p),
    note: `${share(r.n, all.n)} of bookings` }))
    .concat(silent.map((p) => ({ label: sourceLabel(p), key: p, value: 0, cls: 'dead', note: 'no booking in these dates' }))), {
    total: all.n, unitLabel: `${countOf(all.n, 'booking')} in these dates`,
    onClick: (d) => setFilter({ platform: d.key, view: 'drivers', param: null, sub: null }) });
  completion(doneP.body, rows, all);
  ended(endP.body, rows, all);

  const km = rows.filter((r) => r.km != null);
  if (!km.length) empty(kmP.body, 'No booking in these dates carries a distance.');
  else {
    hbars(kmP.body, [...km].sort((a, b) => b.km - a.km).map((r) => ({ label: sourceLabel(r.p), n: r.km, p: r.p })),
      { signed: false, colorFor: (d) => sourceToken(d.p), valueFmt: (x) => `${fmt(x, 1)} km` });
  }

  fleets(fleetP.body, byFleet);
  held(heldP.body, plats);
  shareAbsent(absHost, { plats, K });
  pageFoot({ colophon: [windowLabel(), state.platform ? sourceLabel(state.platform) : 'every channel'] }, root);
}

/* The first line answers the question: who brings the work and the money, and
   which channel does not finish what it takes. */
function shareGlance({ vHost, tilesHost }, { rows, all, K, silent }) {
  const lead = rows[0];
  const rated = rows.filter((r) => r.rate != null && r.of > 0).sort((a, b) => a.rate - b.rate);
  const low = rated.length > 1 ? rated[0] : null;
  const claim = !lead ? nobodyTook()
    : rows.length === 1 ? `${Said(lead.p)} brought ${countOf(lead.n, 'booking')}${lead.revenue != null ? ` and ${money(lead.revenue)} of ${T.GROSS_REVENUE}` : ''}.`
      : `${Said(lead.p)} brought ${share(lead.n, all.n)} of bookings${lead.revenue != null ? ` and ${money(lead.revenue)} of ${T.GROSS_REVENUE}` : ''}.`;
  const says = [];
  if (low && all.rate != null && low.rate < all.rate) {
    says.push(`${Said(low.p)} completed ${low.rate < 50 ? 'fewer than half' : pct(low.rate, 1)} of its bookings; all channels together completed ${pct(all.rate, 1)}.`);
  }
  if (silent.length && lead) says.push(`No booking came from ${orList(silent.map(said))} in these dates.`);
  const v = verdict(vHost, { claim, sub: says.join(' ') || null });
  const s = v.querySelector('.vdct-sub'); if (s) keep(s);
  if (!lead) return;
  /* Counted per channel, so the name on the tile is the channel that filed it. */
  const refused = rows.filter((r) => FILES_REFUSALS.has(r.p) && num(r.k?.declined_offers) != null);
  const nRefused = refused.reduce((a, r) => a + num(r.k.declined_offers), 0);
  const { tiles } = bandTiles([
    rows.length > 1
      ? { label: `${Said(lead.p)}\u2019s share of bookings`, value: share(lead.n, all.n), sub: `${fmt(lead.n)} of ${countOf(all.n, 'booking')}`, hero: true }
      : { label: 'Bookings', value: fmt(all.n), sub: `all from ${said(lead.p)}`, hero: true },
    { label: 'Trips Completed', value: all.done == null ? null : fmt(all.done), sub: all.rate == null ? null : `${pct(all.rate, 1)} of all bookings` },
    { label: T.GROSS_REVENUE, value: all.revenue == null ? null : money(all.revenue), sub: all.perTrip == null ? null : `${money(all.perTrip)} per trip` },
    low ? { label: 'Lowest completion rate', value: pct(low.rate, 1), sub: `${sourceLabel(low.p)}: ${fmt(low.done)} of ${fmt(low.of)}` }
      : { label: 'Completion Rate', value: rated[0] ? pct(rated[0].rate, 1) : null, sub: rated[0] ? `${fmt(rated[0].done)} of ${fmt(rated[0].of)}` : null },
    { label: 'Offers not taken by drivers', value: refused.length ? fmt(nRefused) : null, sub: refused.length ? `all from ${andList(refused.map((r) => said(r.p)))}` : null,
      to: href('platforms', 'funnel'), who: false },
  ], { reasons: {
    'Trips Completed': K ? 'no channel files how its bookings ended' : NO_LOAD,
    [T.GROSS_REVENUE]: all.hidden ? 'amounts are not shown to your role' : 'no booking in these dates carries a fare',
    'Completion Rate': 'this channel files no outcome in these dates',
    'Offers not taken by drivers': rows.some((r) => FILES_REFUSALS.has(r.p)) ? NO_LOAD : 'only Bolt files these, and no Bolt booking is shown here',
  } });
  glance(tilesHost, tiles);
}

/* One row per channel, nine columns, and a total that ties. */
function sideBySide(host, { rows, all, silent }) {
  host.innerHTML = '';
  if (!rows.length) { empty(host, nobodyTook()); return; }
  const noFare = all.hidden ? 'amounts are not shown to your role' : 'no booking of this channel carries a fare';
  const quiet = silent.map((p) => ({ p, n: 0, quiet: true }));
  const none = (r, why) => (r.quiet ? 'no booking in these dates' : why);
  host.append(tableFrom([...rows, ...quiet], [
    { label: 'Channel', key: 'p', render: (r) => chan(r.p) },
    { label: 'Bookings', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'Share', key: 'share', num: true, sortValue: (r) => r.n, render: (r) => share(r.n, all.n) },
    { label: 'Trips Completed', key: 'done', num: true, render: (r) => count(r.done, none(r, NO_LOAD)) },
    { label: 'Completion Rate', key: 'rate', num: true, render: (r) => (r.rate == null ? dash(none(r, 'no outcome filed')) : pct(r.rate, 1)) },
    { label: T.GROSS_REVENUE, key: 'revenue', num: true, absent: noFare, render: (r) => aed(r.revenue, none(r, noFare)) },
    { label: REV_PER_TRIP, key: 'perTrip', num: true, absent: noFare, render: (r) => aed(r.perTrip, none(r, noFare)) },
    { label: 'Average trip distance (km)', key: 'km', num: true, absent: 'no booking carries a distance', render: (r) => (r.km == null ? dash(none(r, 'no booking carries a distance')) : one(r.km)) },
    { label: REV_PER_KM, key: 'perKm', num: true, absent: all.hidden ? noFare : 'too few bookings carry both a fare and a distance',
      render: (r) => aed(r.perKm, none(r, all.hidden ? noFare : 'too few bookings carry both a fare and a distance')) },
  ], { sortable: true, sortId: 'plat-table', cards: true, cardLead: 'p', foot: { n: fmt(all.n), share: '100%',
    done: count(all.done, NO_LOAD), rate: all.rate == null ? DASH : pct(all.rate, 1), revenue: aed(all.revenue, noFare), perTrip: aed(all.perTrip, noFare),
    km: all.km == null ? DASH : one(all.km), perKm: aed(all.perKm, noFare) } }));
  if (all.priced > 0) {
    host.append(el('p', 'cap', `Money is over the ${fmt(all.priced)} of ${countOf(all.n, 'booking')} that carry a fare.`));
    host.append(el('p', 'cap', `${T.PLATFORM_COMMISSION} and ${T.NET_REVENUE}: ${link(href('revenue'), 'Revenue by platform')}.`));
  }
}

/* The rate, then for each channel below the rest: where the others went, and
   the one thing to do about the largest part of it. */
function completion(host, rows, all) {
  host.innerHTML = '';
  const rated = rows.filter((r) => r.rate != null && r.of > 0);
  if (!rated.length) { empty(host, 'No channel says how its bookings ended in these dates.'); return; }
  const compared = all.rate != null && rated.length > 1;
  const gap = (r) => { const d = r.rate - all.rate; return Math.abs(d) < 0.05 ? 'same' : `${d > 0 ? '+' : '\u2212'}${one(Math.abs(d))}`; };
  hbars(host, [...rated].sort((a, b) => b.rate - a.rate).map((r) => ({ label: sourceLabel(r.p), n: r.rate, p: r.p, r })),
    { signed: false, colorFor: (d) => sourceToken(d.p), valueFmt: (x) => pct(x, 1), shareOf: compared ? (d) => gap(d.r) : null });
  if (compared) host.append(el('p', 'cap', esc(`Beside each rate: points above or below all channels together, ${pct(all.rate, 1)}.`)));
  /* Twenty bookings, the floor the car-type comparison uses too: a rate over
     six bookings is not a finding. */
  if (!compared) return;
  rated.filter((r) => r.rate < all.rate && r.of >= 20).sort((a, b) => a.rate - b.rate).forEach((r) => {
    const { why, act } = whyLow(r);
    if (!why) return;
    const p = keep(el('p', 'note'));
    p.innerHTML = `<b>${esc(`Why ${sourceLabel(r.p)} is at ${pct(r.rate, 1)}`)}</b><br>${esc(why)}${act ? `<br><b>What to do:</b> ${act}` : ''}`;
    host.append(p);
  });
}
function whyLow(r) {
  const g = (key) => num(r.k?.[key]) || 0;
  const refused = g('declined_offers'), rider = g('cancelled_by_rider'), driver = g('cancelled_by_driver'), unsaid = g('cancelled_unsaid');
  const rest = r.of - r.done - refused - rider - driver - unsaid;
  const parts = [[refused, 'offers the driver did not take'], [rider, 'cancelled by the rider'], [driver, 'cancelled by the driver after accepting'],
    [unsaid, 'cancelled, and the channel does not say by whom'], [rest, 'ended another way']].filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]);
  if (!parts.length) return {};
  const lost = r.of - r.done;
  const why = `${fmt(lost)} of ${countOf(r.of, 'booking')} did not become a trip: ${andList(parts.map(([n, w]) => `${fmt(n)} ${w}`))}.`;
  const name = sourceLabel(r.p);
  const who = num(r.k?.drivers);
  /* Whose side the largest part is on decides who to speak to. The driver's
     two parts are one conversation, so they are weighed together. */
  const drivers = refused + driver, most = Math.max(drivers, rider, unsaid);
  const act = !most ? null
    : most === unsaid ? `${link(hrefFilter('trips', { platform: r.p }), `open ${name}\u2019s bookings`)} and ask the drivers: the channel gives no reason.`
      : drivers >= lost / 3 ? `go through the ${fmt(drivers)} with the ${who ? countOf(who, 'driver') : 'drivers'} who had ${name} bookings in these dates: ${link(hrefFilter('cancellations', { platform: r.p }), 'Cancellations')} lists them by driver.`
        : `look at the hours and places riders cancel: ${link(hrefFilter('cancellations', { platform: r.p }), 'Cancellations')}.`;
  return { why, act };
}

/* Every outcome, a column per channel. The word for each is Fleet activity's,
   so the two pages can be read side by side. */
function ended(host, rows, all) {
  host.innerHTML = '';
  const cols = rows.filter((r) => r.k);
  if (!cols.length) { empty(host, rows.length ? 'The outcomes of these dates did not load.' : 'No booking in these dates, so none has an outcome.'); return; }
  const lines = OUTCOMES.map(([label, key]) => ({ label, key, all: cols.reduce((a, r) => a + (num(r.k[key]) || 0), 0),
    ...Object.fromEntries(cols.map((r) => [r.p, num(r.k[key])])) })).filter((l) => l.all > 0);
  /* Each column's total and shares are the outcomes' OWN bookings (/api/kpis
     bookable_trips), the count the completion rate beside it divides by. They
     were the bookings of /api/mix, a second request: Yango read 97.0% completed
     here and 96.0% in the table above, and a column did not add up to its foot. */
  const of = cols.reduce((a, r) => a + (r.of || 0), 0);
  const cell = (n, base) => `${fmt(n)}${base > 0 && n > 0 ? ` <span class="dim">${share(n, base)}</span>` : ''}`;
  host.append(tableFrom(lines, [
    { label: 'Outcome', key: 'label', render: (l) => esc(l.label) },
    ...cols.map((r) => ({ label: sourceLabel(r.p), key: r.p, num: true, render: (l) => {
      const why = !l[r.p] ? notFiled(r.p, l.key, r.k) : null;
      return why ? dash(why) : cell(l[r.p] || 0, r.of);
    } })),
    ...(cols.length > 1 ? [{ label: 'All', key: 'all', num: true, render: (l) => cell(l.all, of) }] : []),
  ], { compact: true, cards: true, cardLead: 'label', foot: { ...Object.fromEntries(cols.map((r) => [r.p, fmt(r.of)])), all: fmt(of) } }));
  const gaps = [...new Set(cols.flatMap((r) => OUTCOMES.filter(([, key]) => lines.some((l) => l.key === key) && !num(r.k[key]))
    .map(([, key]) => notFiled(r.p, key, r.k)).filter(Boolean)))];
  if (gaps.length) host.append(el('p', 'cap', esc(`${DASH} means the channel never files it: ${gaps.join('; ')}.`)));
}

function fleets(host, byFleet) {
  host.innerHTML = '';
  const rows = (byFleet || []).filter((r) => shareOf(r) > 0);
  if (!rows.length) { empty(host, 'No booking in these dates names its fleet.'); return; }
  const n = rows.reduce((a, r) => a + shareOf(r), 0);
  const priced = rows.some((r) => num(r.priced_n) > 0);
  const why = priced ? 'amounts are not shown to your role' : 'no booking in these dates carries a fare';
  /* Two fleets are not two channels: ink and grey, never a channel's colour. */
  donut(host, rows.map((r) => ({ label: fleetLabel(r.label), n: shareOf(r) })), { as: 'bar100', colorFor: (d, i) => (i === 0 ? '--ink' : '--grey') });
  const money$ = rows.some((r) => num(r.revenue) != null);
  const rev = rows.reduce((a, r) => a + (num(r.revenue) || 0), 0), of = rows.reduce((a, r) => a + (num(r.priced_n) || 0), 0);
  host.append(tableFrom(rows, [
    { label: 'Fleet', key: 'label', render: (r) => esc(fleetLabel(r.label)) },
    { label: 'Bookings', key: 'n', num: true, render: (r) => fmt(shareOf(r)) },
    { label: 'Share', key: 'share', num: true, render: (r) => share(shareOf(r), n) },
    { label: T.GROSS_REVENUE, key: 'revenue', num: true, absent: why, render: (r) => aed(r.revenue, why) },
    { label: REV_PER_TRIP, key: 'revenue_per_trip', num: true, absent: why, render: (r) => aed(r.revenue_per_trip, why) },
  ], { compact: true, cards: true, cardLead: 'label', foot: { n: fmt(n), share: '100%', revenue: money$ ? money(rev) : DASH, revenue_per_trip: money$ && of > 0 ? money(rev / of) : DASH } }));
}

/* About the record, not about how the channels compare, so it is folded. The
   tracker's row counts journeys and says so: it had a column of its own, "Rows
   stored", which repeated the bookings on every other row. */
function held(host, plats) {
  host.innerHTML = '';
  const det = el('details', 'fold');
  det.innerHTML = '<summary>Show what is held for each channel and fleet</summary>';
  const windowed = plats.some((r) => r.windowed && r.window_bookings != null);
  const run = (r) => (!r.collection_at ? dash('no run on record') : `${esc(dtStr(r.collection_at))}${r.collection_status && r.collection_status !== 'ok'
    ? ` <span class="dim">${r.collection_status === 'partial' ? 'in part' : 'failed'}</span>` : ''}`);
  det.append(tableFrom(plats, [
    { label: 'Channel', key: 'platform', render: (r) => chan(r.platform) },
    { label: 'Fleet', key: 'fleet_id', render: (r) => (r.fleet_id ? esc(fleetLabel(r.fleet_id)) : dash('no booking of either fleet')) },
    { label: 'Bookings held', key: 'bookings', num: true, sortValue: (r) => num(r.bookings) || 0,
      render: (r) => (r.platform === 'fms' ? `<span class="dim">${fmt(r.rows_seen ?? r.trips)} tracker journeys, not bookings</span>` : fmt(r.bookings ?? r.trips)) },
    ...(windowed ? [{ label: 'In these dates', key: 'window_bookings', num: true,
      render: (r) => (r.platform === 'fms' ? dash('the tracker files no bookings') : fmt(r.window_bookings)) }] : []),
    { label: 'First booking', key: 'earliest', render: (r) => dateStr(r.earliest) },
    { label: 'Last booking', key: 'latest', render: (r) => dateStr(r.latest) },
    { label: 'Last collected', key: 'collection_at', render: run },
  ], { sortable: true, sortId: 'cov', defaultSort: { key: 'bookings', dir: 'desc' } }));
  det.append(el('p', 'cap', `Bookings held is everything on record, whatever dates are chosen above. ${link(href('coverage'), 'Missing days')} shows the days a channel sent nothing.`));
  host.append(det);
}

/* "None" beside a banner reading "9 sources need attention" (2026-12-25). Both
   were true: the banner counts every source, this cell only the channels. So
   it says which it means, and sends the reader to the page that has the rest.
   It gives no count of its own of the others: the bar at the top already does,
   by its own rule, and a second number beside it would disagree. */
function shareAbsent(host, { plats, K }) {
  const seen = new Set(plats.filter((r) => num(r.bookings ?? r.trips) > 0).map((r) => r.platform));
  const dark = hides('BK') ? [] : CHANNELS.filter((p) => !seen.has(p));
  const state$ = (p) => { const rs = plats.filter((r) => r.platform === p && r.collection_at); return rs.some((r) => r.collection_status === 'error') ? 'failed' : rs.some((r) => r.collection_status === 'partial') ? 'part' : 'ok'; };
  const failed = CHANNELS.filter((p) => !dark.includes(p) && state$(p) === 'failed'), part = CHANNELS.filter((p) => !dark.includes(p) && state$(p) === 'part');
  /* "Not collecting" is what a failed run proves. A channel we hold nothing
     from may be collected every hour and simply have sent nothing. */
  const figs = [failed.length ? `${andList(failed.map(sourceLabel))} not collecting` : null, dark.length ? `Nothing held from ${andList(dark.map(sourceLabel))}` : null].filter(Boolean);
  absenceBand(host, [
    { label: 'Booking channels', fig: figs.length ? figs.join('; ') : 'All collecting',
      html: true, why: `${dark.length ? `No booking on record: ${esc(andList(dark.map(sourceLabel)))}. ` : ''}${failed.length ? `Last run failed: ${esc(andList(failed.map(sourceLabel)))}. ` : ''}`
        + `${part.length ? `${esc(andList(part.map(sourceLabel)))} in part. ` : ''}Every other source: ${link(href('sources'), 'Collection health')}.` },
    { label: 'Offers from Uber and the hotel', fig: null, none: 'Not filed', why: 'They send the booking, and nothing about the offers before it.' },
    { label: 'Tracker journeys (not bookings)', fig: K?.telematics_journeys != null ? fmt(K.telematics_journeys) : null, none: 'Not counted',
      why: K?.telematics_journeys != null ? 'GPS journeys the cars made. They are not bookings, so they have no share here.' : 'This answer carries no count of them.' },
  ]);
}

/* ── Car types ───────────────────────────────────────────────────────────── */
async function carTypesTab(root) {
  loading(root);
  const gen = currentGen();
  const [t, mix, types, chans] = await Promise.all([q('/api/tiers/by-vehicle'), q('/api/tiers/mix', { by: 'daypart' }),
    q('/api/mix', { by: 'product' }).catch(() => null), q('/api/mix', { by: 'platform' }).catch(() => null)]);
  if (!alive(gen)) return;
  root.innerHTML = '';
  if (!t.vehicles.length) { empty(root, 'No Uber trip names a car in these dates.'); return; }
  const min = t.premium_min_trips || 20;
  /* The registry's own test, so a tile and the list it opens cannot disagree. */
  const under = membersOf('tiers-behind', t).sort((a, b) => b.premium_gap_pct - a.premium_gap_pct);
  const models = modelSpread(t.vehicles, min);
  const rated = num(t.premium_rated_vehicles) ?? t.vehicles.filter((r) => num(r.trips) >= min).length;
  const kinds = (Array.isArray(types) ? types : []).filter((r) => num(r.n) > 0).map((r) => ({ ...r, ...carTypeOf(r.label) })).sort((a, b) => b.n - a.n);
  const named = kinds.reduce((a, r) => a + num(r.n), 0);

  const B = glanceBand(root, windowNote(t.window?.from, t.window?.to));
  const v = verdict(B.vHost, { claim: `${pct(t.fleet_premium_pct, 1)} of Uber trips were premium: Black or Comfort.`,
    sub: kinds.length ? `Riders asked for ${kinds[0].name} most: ${fmt(kinds[0].n)} of the ${countOf(named, 'booking')} that name a car type.` : null });
  const s = v.querySelector('.vdct-sub'); if (s) keep(s);
  const wide = models[0];
  glance(B.tilesHost, bandTiles([
    { label: 'Premium trips', value: pct(t.fleet_premium_pct, 1), sub: 'Black and Comfort, of Uber trips', hero: true },
    { label: 'Cars that took Uber trips', value: fmt(t.vehicles.length), sub: 'in these dates' },
    /* More than five points: a car 3 points under the highest of 34 is not on
       this tile, and it said "below their model's highest" of all of them. */
    { label: `More than ${GAP_POINTS} points below their model\u2019s highest`, value: rated ? fmt(under.length) : null,
      sub: `of ${countOf(rated, 'car')} with ${fmt(min)} Uber trips`, cohort: under.length ? 'tiers-behind' : null },
    { label: 'Widest spread in one model', value: wide ? `${fmt(wide.spread, 1)} points` : null, sub: wide ? wide.model : null },
    { label: 'Bookings with a car type', value: kinds.length ? fmt(named) : null, sub: Array.isArray(chans) ? `of ${countOf(chans.reduce((a, r) => a + shareOf(r), 0), 'booking')}` : null },
  ], { reasons: { [`More than ${GAP_POINTS} points below their model\u2019s highest`]: `no car has ${fmt(min)} Uber trips in these dates`,
    'Widest spread in one model': !wide && hides('BK') ? 'not shown to your role' : `no model has two cars with ${fmt(min)} Uber trips each`, 'Bookings with a car type': types ? 'no booking names one' : NO_LOAD } }).tiles);

  const typeP = panel('Car types the riders asked for', 'The class of car; for the hotel, how the car was booked', 'tiers-asked');
  root.append(typeP.panel);
  askedFor(typeP.body, kinds, types, named);

  const dayP = panel('Uber car types by time of day', 'Trips, and each type\u2019s part of that time of day', 'tiers-daypart');
  const spreadP = panel('Premium trips %, spread within each car model', `Lowest car to highest, in points; cars with ${fmt(min)} Uber trips or more`, 'tiers-spread');
  root.append(dayP.panel, spreadP.panel);
  byTimeOfDay(dayP.body, mix);
  if (!models.length) empty(spreadP.body, `No model has two cars with ${fmt(min)} Uber trips each in these dates.`);
  else {
    /* The range is a table of its own. Inside the bar's label it was cut at
       phone width to "Tesla Model Y, 34 car…", which is the range gone. */
    hbars(spreadP.body, models.slice(0, 12).map((m) => ({ label: m.model, n: m.spread })),
      { signed: false, color: '--mk-fill', valueFmt: (x) => `${fmt(x, 1)} points` });
    spreadP.body.append(tableFrom(models.slice(0, 12), [
      { label: 'Model', key: 'model' }, { label: 'Cars', key: 'cars', num: true, render: (m) => fmt(m.cars) },
      { label: 'Lowest', key: 'low', num: true, render: (m) => pct(m.low, 1) }, { label: 'Highest', key: 'high', num: true, render: (m) => pct(m.high, 1) },
    ], { compact: true }));
    if (models.length > 12) spreadP.body.append(el('p', 'cap', esc(`The 12 widest of ${countOf(models.length, 'model')}.`)));
    spreadP.body.append(keep(el('p', 'cap', 'One car of each model is always the highest, so a car under it has not failed at anything. A wide spread says the same car can carry more premium work than some of them do.')));
  }
  carTable(root, t, min);
  pageFoot({ colophon: [windowLabel(), countOf(t.vehicles.length, 'car')] }, root);
}

/* The register names no make or model for some plates, and the endpoint puts
   those under "(unknown)": fourteen different cars, compared as one model. */
const modelOf = (r) => { const k = r.model_key || [r.make, r.model].filter(Boolean).join(' '); return k && k !== '(unknown)' ? k : null; };
/* The endpoint flags a car once it is this many points under (premium_gap_pct,
   api/analytics_routes.js). */
const GAP_POINTS = 5;

/* Per model, over the cars with enough trips for a share to mean something
   (the endpoint's own floor). */
function modelSpread(vehicles, min) {
  const by = new Map();
  vehicles.filter((r) => num(r.trips) >= min && num(r.premium_pct) != null).forEach((r) => {
    const key = modelOf(r);
    if (!key) return;
    by.set(key, [...(by.get(key) || []), num(r.premium_pct)]);
  });
  return [...by].filter(([, xs]) => xs.length > 1).map(([model, xs]) => ({ model, cars: xs.length, low: Math.min(...xs), high: Math.max(...xs),
    spread: Math.max(...xs) - Math.min(...xs) })).filter((m) => m.spread > 0).sort((a, b) => b.spread - a.spread);
}

/* The money by car type. "No revenue column here is deliberate" stood on this
   page until the fares arrived; every priced booking carries both its type and
   its fare, and /api/mix has added them up since. */
function askedFor(host, kinds, types, named) {
  host.innerHTML = '';
  if (!kinds.length) { empty(host, types ? 'No booking in these dates names a car type.' : 'The car types did not load.'); return; }
  const priced = kinds.reduce((a, r) => a + (num(r.priced_n) || 0), 0);
  const money$ = kinds.some((r) => num(r.revenue) != null);
  const rev = kinds.reduce((a, r) => a + (num(r.revenue) || 0), 0);
  const why = !money$ && priced > 0 ? 'amounts are not shown to your role' : 'no booking of this type carries a fare';
  foldRows(host, tableFrom(kinds, [
    { label: 'Channel and car type', key: 'name', render: (r) => `<span class="chn">${r.platform ? swatch(r.platform) : ''}${esc(r.name)}</span>` },
    { label: 'Bookings', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'Share', key: 'share', num: true, sortValue: (r) => num(r.n), render: (r) => share(num(r.n), named) },
    { label: 'Average trip distance (km)', key: 'avg_km', num: true, absent: 'no booking carries a distance', render: (r) => (num(r.avg_km) == null ? dash('no booking of this type carries a distance') : one(r.avg_km)) },
    { label: T.GROSS_REVENUE, key: 'revenue', num: true, absent: why, render: (r) => aed(r.revenue, why) },
    { label: REV_PER_TRIP, key: 'revenue_per_trip', num: true, absent: why, render: (r) => aed(r.revenue_per_trip, why) },
  ], { sortable: true, sortId: 'tiers-asked', cards: true, cardLead: 'name',
    foot: { n: fmt(named), share: '100%', revenue: money$ ? money(rev) : DASH, revenue_per_trip: money$ && priced > 0 ? money(rev / priced) : DASH } }),
  { shown: 12, total: kinds.length, noun: 'car type', key: 'tiers-asked' });
  if (money$ && priced > 0) host.append(el('p', 'cap', esc(`${T.GROSS_REVENUE} is over the ${fmt(priced)} of ${countOf(named, 'booking')} that carry a fare.`)));
}

function byTimeOfDay(host, mix) {
  host.innerHTML = '';
  if (!mix.length) { empty(host, 'No Uber trip in these dates carries both a car type and an hour.'); return; }
  const tiers = [...new Set(mix.map((r) => r.tier))]
    .sort((a, b) => mix.filter((x) => x.tier === b).reduce((s, x) => s + x.n, 0) - mix.filter((x) => x.tier === a).reduce((s, x) => s + x.n, 0));
  const rows = [...new Set(mix.map((r) => r.label))].map((dp) => {
    const cells = mix.filter((r) => r.label === dp), total = cells.reduce((a, r) => a + r.n, 0);
    const km = cells.reduce((a, r) => a + (num(r.avg_km) || 0) * r.n, 0);
    return { label: dp, total, avg_km: total ? km / total : null, ...Object.fromEntries(tiers.map((x) => [x, cells.find((r) => r.tier === x)?.n || 0])) };
  }).sort((a, b) => b.total - a.total);
  const n = rows.reduce((a, r) => a + r.total, 0);
  host.append(tableFrom(rows, [
    /* The hours of each part, or "Late" beside "Evening" is a guess. */
    { label: 'Time of day', key: 'label', render: (r) => `${esc(sentence(r.label))}${PART[r.label] ? ` <span class="dim" style="white-space:nowrap">${esc(PART[r.label])}</span>` : ''}` },
    ...tiers.map((x) => ({ label: carType('uber', x), key: x, num: true,
      render: (r) => (r[x] ? `${fmt(r[x])} <span class="dim">${share(r[x], r.total)}</span>` : dash('no trip of this type at this time of day')) })),
    { label: 'Bookings', key: 'total', num: true, render: (r) => fmt(r.total) },
    { label: 'Average trip distance (km)', key: 'avg_km', num: true, render: (r) => (r.avg_km ? one(r.avg_km) : dash('no trip here carries a distance')) },
  ], { compact: true, sortable: true, sortId: 'tiermix', defaultSort: { key: 'total', dir: 'desc' }, cards: true, cardLead: 'label',
    foot: { ...Object.fromEntries(tiers.map((x) => [x, fmt(rows.reduce((a, r) => a + r[x], 0))])), total: fmt(n) } }));
  const prem = {};
  /* Black and Comfort exactly, the endpoint's is_premium_tier (schema_v62.sql).
     A pattern that also matched "Comfort EV" printed 1,551 evening trips under
     the words "Black and Comfort" where the two make 1,441. */
  mix.filter((r) => /^(black|comfort)$/i.test(String(r.tier).trim())).forEach((r) => { prem[r.label] = (prem[r.label] || 0) + r.n; });
  const top = Object.entries(prem).sort((a, b) => b[1] - a[1])[0];
  host.append(el('p', 'cap', esc(top ? `Most Black and Comfort trips run ${PART[top[0]] ? `from ${PART[top[0]]}` : `in the ${top[0]}`}: ${fmt(top[1])}.` : 'No Black or Comfort trip ran in these dates.')));
}

function carTable(root, t, min) {
  const p = panel(`Every car that took Uber trips: ${countOf(t.vehicles.length, 'car')}`, 'Premium is Black plus Comfort, of the car\u2019s own Uber trips', 'tiers-cars');
  root.append(p.panel);
  /* Both comparisons rest on a floor of trips. On the first days of a month no
     car has twenty Uber trips, both columns are empty throughout, and the
     sentence says why with the endpoint's own number. */
  /* Every car with enough trips gets its own distance. The endpoint sends
     premium_gap_pct only past five points, and a car at 24.8% under a highest
     of 28.0% read "—, fewer than 20 trips, or no other car of this model". */
  const peers = new Map();
  t.vehicles.forEach((r) => { const m = modelOf(r); if (m && num(r.trips) >= min && num(r.premium_pct) != null) peers.set(m, (peers.get(m) || 0) + 1); });
  const cars = t.vehicles.map((r) => {
    const m = modelOf(r), few = num(r.trips) < min;
    /* The endpoint leaves the highest out where it is nought: a model whose
       cars have the trips and carried no premium one. */
    const best = !m ? null : num(r.model_best_pct) ?? (peers.get(m) ? 0 : null);
    const whyNot = !m ? 'the model of this car is not on record' : best == null ? `no car of this model has ${fmt(min)} Uber trips in these dates`
      : few ? `fewer than ${fmt(min)} Uber trips in these dates` : 'no other car of this model has enough trips to compare with';
    return { ...r, best, whyNot, under: best == null || few || num(r.premium_pct) == null || !(peers.get(m) > 1) ? null : Math.max(0, best - num(r.premium_pct)) };
  });
  foldRows(p.body, tableFrom(cars, [
    { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    { label: 'Driven by', key: 'driver_refs', render: (r) => custody(r) + (r.driver_n > (r.driver_refs || []).length ? ` <span class="dim">+${fmt(r.driver_n - (r.driver_refs || []).length)} more</span>` : '') },
    { label: 'Model', key: 'model_key', render: (r) => esc([r.year, r.make, r.model].filter(Boolean).join(' ') || DASH) },
    { label: 'Uber trips', key: 'trips', num: true },
    { label: 'Black', key: 'black', num: true }, { label: 'Comfort', key: 'comfort', num: true },
    { label: 'Electric', key: 'electric', num: true }, { label: 'UberX', key: 'uberx', num: true },
    { label: 'Premium trips', key: 'premium_pct', num: true, render: (r) => pct(r.premium_pct, 1) },
    { label: 'Highest of this model', key: 'best', num: true,
      absent: `no car has the ${fmt(min)} Uber trips this comparison needs in these dates`,
      render: (r) => (r.best == null ? dash(r.whyNot) : pct(r.best, 1)) },
    { label: 'Points under it', key: 'under', num: true,
      absent: `no car has both ${fmt(min)} Uber trips and another car of its model to compare with`,
      render: (r) => (r.under == null ? dash(r.whyNot) : one(r.under)) },
    { label: 'Distance (km)', key: 'km', num: true, render: (r) => fmt(r.km) },
    { label: 'Average trip distance (km)', key: 'avg_km', num: true, render: (r) => one(r.avg_km) },
  ], { sortable: true, sortId: 'tiers', defaultSort: { key: 'trips', dir: 'desc' } }), { shown: 20, total: t.vehicles.length, noun: 'car', key: 'tiers-cars' });
}

/* ── Offers accepted ─────────────────────────────────────────────────────── */
/* Two reports, never added together: Yango's weekly driver report counts the
   offers it made and how many were accepted; Bolt files each offer nobody
   took as a booking that ended there, and not how many it made. */
async function offersTab(root) {
  loading(root);
  const gen = currentGen();
  const [res, { rows: chans, K }] = await Promise.all([q('/api/funnel/drivers').catch((e) => { if (e?.name === 'WithheldError') throw e; return null; }), channelRows()]);
  if (!alive(gen)) return;
  root.innerHTML = '';
  const rows = Array.isArray(res) ? res : (res?.rows || []);
  const total = Array.isArray(res) || !res ? null : num(res.total);
  const live = rows.filter((r) => r.offered != null);
  const sum = (list, k) => list.reduce((a, r) => a + (num(r[k]) || 0), 0);
  /* One row per channel of the fleet, whether or not it files anything: an
     empty row with its reason is the answer to "and Uber?". */
  const wanted = state.platform ? CHANNELS.filter((p) => p === state.platform) : CHANNELS;
  const span = (list) => { const a = list.map((r) => String(r.period_start)).sort()[0], b = list.map((r) => String(r.period_end)).sort().pop(); return `${dayStr(a)} to ${dayStr(b)}`; };
  const table = wanted.map((p) => {
    const mine = live.filter((r) => String(r.platform).toLowerCase() === p), k = chans.find((c) => c.p === p)?.k;
    if (mine.length) {
      const offers = sum(mine, 'offered'), taken = sum(mine, 'accepted');
      return { p, offers, taken, refused: offers - taken, rate: offers > 0 ? (taken / offers) * 100 : null, done: sum(mine, 'completed'),
        source: `${sourceLabel(p)}\u2019s driver report, ${span(mine)}`, why: 'no offer was made in these periods' };
    }
    if (FILES_REFUSALS.has(p) && num(k?.declined_offers) != null) {
      return { p, offers: null, taken: null, refused: num(k.declined_offers), rate: null, source: 'How each booking ended', why: `${sourceLabel(p)} files the offers not taken, and not how many it made` };
    }
    const why = p === 'yango' ? 'no driver report for these dates' : FILES_REFUSALS.has(p) ? 'no booking in these dates' : `${said(p)} sends no offer counts`;
    return { p, offers: null, taken: null, refused: null, rate: null, source: `Not filed: ${why}`, why };
  });
  const report = table.filter((r) => r.offers != null), bolt = table.filter((r) => r.offers == null && r.refused != null);
  const offers = sum(report, 'offers'), taken = sum(report, 'taken'), done = sum(report, 'done');
  const names = (list) => andList(list.map((r) => said(r.p)));

  /* The tile counts what the channel itself files as not taken: Bolt's, from
     its bookings or from its driver report, or a report's own refusals where
     Bolt files none. "Only Bolt files these, and it has none here" stood over a
     table whose Bolt row read 176. */
  const own = table.filter((r) => FILES_REFUSALS.has(r.p) && r.refused != null), missed = own.length ? own : report;
  /* A channel that writes "cancelled" and never by whom has no count here. */
  const unsaid = state.platform ? notFiled(state.platform, 'cancelled_by_rider', K) : null;
  const by = (key) => (K && !unsaid && num(K[key]) != null ? fmt(K[key]) : null);

  const B = glanceBand(root, windowNote(res?.window?.from, res?.window?.to));
  const claim = report.length && offers > 0 ? `Drivers accepted ${fmt(taken)} of the ${countOf(offers, 'offer')} ${names(report)} reports.`
    : bolt.length ? `Drivers did not take ${countOf(sum(bolt, 'refused'), 'offer')} from ${names(bolt)}.` : 'No channel reports its offers for these dates.';
  const silent = table.filter((r) => r.offers == null && r.refused == null);
  const says = [report.length && offers > 0 && bolt.length ? `They did not take ${countOf(sum(bolt, 'refused'), 'offer')} from ${names(bolt)}, which does not say how many it made.` : null,
    silent.length ? `No offers are filed by ${orList(silent.map((r) => said(r.p)))}.` : null].filter(Boolean).join(' ');
  const v = verdict(B.vHost, { claim, sub: says || null });
  const s = v.querySelector('.vdct-sub'); if (s) keep(s);
  glance(B.tilesHost, bandTiles([
    { label: 'Offers accepted', value: offers > 0 ? pct((taken / offers) * 100, 1) : null, sub: `${fmt(taken)} of ${fmt(offers)}, ${names(report)}`, hero: true },
    { label: 'Offers not taken', value: missed.length ? fmt(sum(missed, 'refused')) : null, sub: missed.length ? names(missed) : null },
    { label: 'Accepted offers completed', value: taken > 0 ? pct((done / taken) * 100, 1) : null, sub: `${fmt(done)} of ${fmt(taken)}, ${names(report)}` },
    { label: 'Cancelled by driver', value: by('cancelled_by_driver'), sub: `after accepting, ${everyChannel()}` },
    { label: 'Cancelled by rider', value: by('cancelled_by_rider'), sub: state.platform ? said(state.platform) : 'all channels that say who' },
  ], { reasons: { 'Offers accepted': report.length ? 'no offer was made in these periods' : 'no channel reports offers for these dates',
    'Offers not taken': 'no channel shown here reports offers for these dates', 'Accepted offers completed': 'no accepted offer is reported here',
    'Cancelled by driver': unsaid || NO_LOAD, 'Cancelled by rider': unsaid || NO_LOAD } }).tiles);

  const tp = panel('Offers and acceptance, by channel', 'What each channel files, and where the count comes from', 'funnel-channels');
  root.append(tp.panel);
  tp.body.append(tableFrom(table, [
    { label: 'Channel', key: 'p', render: (r) => chan(r.p) },
    { label: 'Offers', key: 'offers', num: true, render: (r) => count(r.offers, r.why) },
    { label: 'Accepted', key: 'taken', num: true, render: (r) => count(r.taken, r.why) },
    { label: 'Not taken', key: 'refused', num: true, render: (r) => count(r.refused, r.why) },
    { label: 'Acceptance Rate', key: 'rate', num: true, render: (r) => (r.rate == null ? dash(r.why) : pct(r.rate, 1)) },
    { label: 'Source', key: 'source', render: (r) => esc(r.source) },
  ], { cards: true, cardLead: 'p' }));
  if (table.length > 1) tp.body.append(el('p', 'cap', 'There is no total: the channels count different things over different days.'));

  if (live.length) driverReport(root, { live, rows, total, K });
  pageFoot({ colophon: [windowLabel(), live.length ? countOf(live.length, 'driver report') : 'no driver report'] }, root);
}

function driverReport(root, { live, rows, total }) {
  const who = andList([...new Set(live.map((r) => sourceLabel(r.platform)))]);
  /* The same dates on every row stood in a column four lines tall and pushed the
     last column off a 1500 px screen (review, 2026-12-25). One period for all is
     said once; two or more are a column that does not wrap. */
  const span = (r) => `${dayStr(r.period_start)} to ${dayStr(r.period_end)}`;
  const spans = [...new Set(live.map(span))];
  const p = panel(`${who}\u2019s report, driver by driver`, spans.length === 1 ? `One row per driver, ${spans[0]}`
    : 'One row per driver, for the longest period the channel reported', 'funnel-drivers');
  root.append(p.panel);
  /* "ACTIVE" on all eleven rows told nobody anything. One word for all is one
     line; two or more words are a column. */
  const states = [...new Set(live.map((r) => r.state || null))];
  const oneState = states.length === 1 && live.length > 1;
  const f = (k) => live.reduce((a, r) => a + (num(r[k]) || 0), 0);
  p.body.append(tableFrom(live, [
    { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
    { label: 'Channel', key: 'platform', render: (r) => chan(r.platform) },
    ...(spans.length === 1 ? [] : [{ label: 'Period', key: 'period_start', render: (r) => `<span style="white-space:nowrap">${esc(span(r))}</span>` }]),
    { label: 'Offers', key: 'offered', num: true, render: (r) => fmt(r.offered) },
    { label: 'Accepted', key: 'accepted', num: true, render: (r) => fmt(r.accepted) },
    { label: 'Acceptance Rate', key: 'accept_pct', num: true, render: (r) => pct(r.accept_pct, 1) },
    { label: 'Completed', key: 'completed', num: true, render: (r) => fmt(r.completed) },
    { label: 'Completion Rate', key: 'complete_pct', num: true, render: (r) => pct(r.complete_pct, 1) },
    { label: 'Cancelled by driver', key: 'cancelled_driver', num: true, render: (r) => fmt(r.cancelled_driver) },
    { label: 'Cancelled by rider', key: 'cancelled_client', num: true, render: (r) => fmt(r.cancelled_client) },
    { label: 'Online Hours', key: 'hours', num: true, render: (r) => one(r.hours) },
    /* Each leaves the table when no channel reports it here, and says why: all
       three stood as dashes on production (2026-12-25). */
    { label: T.GROSS_REVENUE, key: 'gross', num: true, absent: 'the channel reports offers here and money elsewhere: Revenue by platform has it', render: (r) => money(r.gross) },
    { label: 'Cash share', key: 'cash_pct', num: true, absent: 'the channel reports offers here and not how the rider paid', render: (r) => pct(r.cash_pct, 0) },
    { label: T.PLATFORM_COMMISSION, key: 'commission_cost', num: true, absent: 'the channel reports offers here and its fee elsewhere: Revenue by platform has it', render: (r) => money(r.commission_cost) },
    ...(oneState ? [] : [{ label: 'State', key: 'state', render: (r) => (r.state ? pill(r.state, r.state === 'active' ? 'ok' : 'warn')
      : '<span class="ent-off" title="this channel publishes no standing for its drivers, so neither this report nor the roster holds one">no standing published</span>') }]),
  ], { sortable: true, sortId: 'funnel', defaultSort: { key: 'offered', dir: 'desc' }, cards: true, cardLead: 'driver_name',
    foot: { ...Object.fromEntries(['gross', 'commission_cost'].filter((k) => live.some((r) => num(r[k]) != null)).map((k) => [k, money(f(k))])), offered: fmt(f('offered')), accepted: fmt(f('accepted')), completed: fmt(f('completed')), cancelled_driver: fmt(f('cancelled_driver')), cancelled_client: fmt(f('cancelled_client')), hours: fmt(+f('hours').toFixed(1), 1) },
    capped: total && total > rows.length ? `all ${fmt(total)} rows` : null }));
  /* Two-word headings on two lines: fourteen on one line were 55 px wider than
     the screen, and the last column was off it. */
  for (const th of p.body.querySelectorAll('thead th')) th.style.whiteSpace = 'normal';
  if (oneState) p.body.append(el('p', 'cap', esc(states[0] ? `All ${countOf(live.length, 'driver')} are ${states[0]} on ${who} today.` : `${who} publishes no standing for its drivers.`)));
  /* Hours beside no offers is not a missing measurement, it is the measurement:
     a driver logged on for 77 hours and sent nothing. */
  const idle = live.filter((r) => !(num(r.offered) > 0));
  if (idle.length && idle.length < live.length) {
    p.body.append(el('p', 'cap', esc(`${countOf(idle.length, 'driver')} of ${fmt(live.length)} got no offer at all, over ${fmt(idle.reduce((a, r) => a + (num(r.hours) || 0), 0), 1)} online hours, so there is no rate to show for them.`)));
  }
  if (total && total > rows.length) p.body.append(el('p', 'cap', esc(`Showing ${fmt(rows.length)} of ${countOf(total, 'driver')}, the ones with the most offers.`)));
}

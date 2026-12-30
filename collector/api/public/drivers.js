/* Drivers: who drove and what each earned (#drivers).
   ──────────────────────────────────────────────────────────────────────────
   Who is on the books, who drove in these dates, and how many trips and how
   much Net Revenue each driver brought in.

   ONE MONEY. The table had three money columns and defined none of them:
   Money (a platform's statement, or its fares less Uber's fee), Paid (the
   payout) and Fares (what riders were charged), tagged "· 1/7", "· 30d" and
   "· 459". A driver's money is now his share of the fleet's Net Revenue, from
   the split every page reads (/api/money/split/drivers, api/net_split.js): the
   figure Top earners ranks him on, for the same dates, to the fils. All the
   drivers and "Not placed on any driver" add up to the Income Statement.
   Settled by platform (the payout) keeps its own column, under More columns.

   ONE HEADCOUNT, and the other one explained. Driver roster lists records as
   the platforms file them, 340 where this page says 323 (14–20 Dec 2026). The
   difference is worked out from the two answers and printed (headcount()).

   A LICENCE THAT READS AS EXPIRED IS A STATEMENT ABOUT THE FILE. The page said
   "146 drivers cannot legally drive"; 61 of the 146 carry one and the same
   date, 1 Jan 2026, and 40 of them drove that week. It says "licence on file
   has expired" now, and says which of them share one date.

   LEFT THE PAGE: the dots of trips against distance and the curve of how the
   work concentrates (neither led to an action; the share of the twenty busiest
   is under the table), and the cards of the busiest six, which repeated the
   first six rows of the table below them. */
import { hbars, empty, fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, foldRows, note, pill, entity, statement, money, pct,
  sourceLabel, countOf, plural, glance, bandTiles, glanceBand, absenceBand, pageFoot, dateStr, swatch } from './ui.js';
import { T, DEF } from './terms.js';
import { CHANNEL_ORDER } from './tokens.js';
import { q, qAll, href, currentGen, alive, windowLabel } from './data.js';
import { answer } from './answers.js';
import { CAT_KEYS, CAT_KEY_LABEL, catKey, catMatches, catBadge, noCategories, catFailure, TIER_KEYS, TIER_KEY_LABEL, tierKey, tierBadge, monthLong } from './category.js';
import { hides, gated, levelOf, NOT_SHOWN } from './access.js';

const absent = (why) => `<span class="ent-off" title="${esc(why)}">—</span>`;
const amt = (v) => money(v).replace('AED ', '');
const sum = (rows, f) => rows.reduce((a, r) => a + (Number(f(r)) || 0), 0);
const r2 = (v) => Math.round(v * 100) / 100;
const day = (d) => dateStr(`${String(d).slice(0, 10)}T12:00:00`);
const openDriver = (r) => { location.hash = href('driver', r.driver_ext_id); };
const order = (p) => { const i = CHANNEL_ORDER.indexOf(String(p || '').toLowerCase()); return i < 0 ? 99 : i; };
/** Platform chips: a swatch and an ink label, in the fixed channel order. */
const platChips = (platforms) => [...(platforms || [])].sort((a, b) => order(a) - order(b))
  .map((p) => `<span class="pchip">${swatch(p)}${esc(sourceLabel(p))}</span>`).join(' ');
const COMPLETION_TARGET = 95;
const BLOCKED = /suspend|deact|block|reject/i;
/** Drove, Idle or Never driven: the page's one status. */
const statusOf = (r) => (hides('BK') ? 'hidden' : r.active_in_window ? 'drove' : r.ever_driven ? 'idle' : 'never');
const STATUS = { hidden: ['Not shown', 'dim'], drove: ['Drove', 'ok'], idle: ['Idle', 'warn'], never: ['Never driven', 'dim'] };

/** The licence date that many people share, or null. Real dates are spread over
    the calendar: on 20 Dec 2026, 180 people had a date, on 113 different days;
    61 of them had 1 Jan 2026 and no other day had more than two. */
export function sharedLicenceDate(rows) {
  const tally = new Map();
  let dated = 0;
  for (const r of rows) {
    const d = String(r.licence_expires || '').slice(0, 10);
    if (!d || r.licence_placeholder) continue;
    dated++; tally.set(d, (tally.get(d) || 0) + 1);
  }
  const [date, n] = [...tally.entries()].sort((a, b) => b[1] - a[1])[0] || [null, 0];
  return n >= 5 && n >= dated * 0.1 ? { date, n, of: dated } : null;
}

/** Each driver's money onto the directory's rows: by person, then by account.
    A driver the money names and the directory does not (a filter can do that)
    is a row of its own, so the table always adds up to the split. */
export function joinSplit(rows, S) {
  const byPerson = new Map(), byAcct = new Map(), byKey = new Map();
  for (const r of rows) {
    if (r.person_id != null) byPerson.set(String(r.person_id), r);
    for (const id of r.ids || []) byAcct.set(id, r);
    if (r.person_key) byKey.set(`k:${r.person_key}`, r);
  }
  const why = S._err ? (S._err.name === 'WithheldError' ? 'money per driver is not shown to your role' : `${T.NET_REVENUE} per driver did not load: ${S._err.message}`) : null;
  for (const r of rows) Object.assign(r, { net: null, gross: null, commission: null, tips: null, tolls: null, paid_trips: 0, no_fare: 0, net_why: why || (r.trips ? 'no paid trip in these dates' : 'no booking in these dates') });
  const extra = [];
  for (const m of S.rows || []) {
    let r = (m.person_id != null && byPerson.get(String(m.person_id))) || (m.ids || []).map((id) => byAcct.get(id)).find(Boolean) || byKey.get(m.key);
    if (!r || r._joined) {
      r = { driver_ext_id: m.driver_ext_id, ids: m.ids || [], driver_name: m.driver_name || m.driver_ext_id || 'Name not on file', person_id: m.person_id, trips: m.bookings, completed: m.trips, bookable: m.bookings,
        days: m.days, km: m.km, platforms: (m.platforms || []).map((p) => p.platform), active_in_window: m.bookings > 0, ever_driven: true, not_listed: true };
      extra.push(r);
    }
    /* A row of the split with no fare on it has no revenue; it has a reason. */
    const paid = m.gross_revenue || m.net_revenue;
    Object.assign(r, { _joined: true, net: paid || m.net_revenue_absent_reason ? m.net_revenue : null, gross: paid ? m.gross_revenue : null, commission: m.platform_commission, tips: m.tips, tolls: m.tolls,
      paid_trips: m.trips, no_fare: m.no_fare_trips || 0, net_why: m.net_revenue_absent_reason || (hides('EARN') ? NOT_SHOWN : m.trips ? 'no fare has reached any trip of theirs in these dates' : 'no completed trip in these dates') });
  }
  const all = [...rows, ...extra];
  for (const r of all) {
    r.per_trip = r.net != null && r.paid_trips ? r.net / r.paid_trips : null;
    r.per_km = r.net != null && r.km > 0 ? r.net / r.km : null;
    /* Bookings that were not completed and still carried a fare. */
    r.fee_only = r.priced_trips == null || r.completed == null ? null : Math.max(0, r.priced_trips - r.completed + r.no_fare);
  }
  return all;
}

const PART = { no_driver: 'trips with no driver named', no_driver_line: 'tips and tolls with no driver named', gross: 'fares', fee: 'commission',
  vat: 'VAT on the commission', tips: 'tips', tolls: 'tolls', refunds: 'refunds and expenses', rounding: 'rounding' };
/** The statement: the drivers, then what is on no driver, then the fleet. */
function howItAddsUp(host, S, rows) {
  if (S._err) { empty(host, S._err.name === 'WithheldError' ? 'Money per driver is not shown to your role.' : `${T.NET_REVENUE} per driver did not load: ${S._err.message}`); return; }
  const np = S.not_placed || { parts: [] };
  const f = S.fleet || {};
  const paid = rows.filter((r) => r.gross > 0);
  const add = (k) => money(r2(sum(rows, (r) => r[k])));
  const unmeasured = (S.rows || []).find((r) => r.net_revenue == null && r.net_revenue_absent_reason);
  host.append(statement([
    { label: T.GROSS_REVENUE, value: add('gross'), note: `fares of ${countOf(paid.length, 'driver')}` },
    { label: `Less ${T.PLATFORM_COMMISSION}`, ...(unmeasured ? { na: unmeasured.net_revenue_absent_reason } : { value: add('commission') }), note: 'with the VAT on it' },
    { label: `Plus ${T.TIPS}`, value: add('tips') },
    { label: `Plus ${T.TOLLS}`, value: add('tolls'), note: 'paid back by the riders' },
    { kind: 'sub', label: `${T.NET_REVENUE} of the drivers`, ...(S.placed == null ? { na: f.absent_reason || 'not measured in these dates' } : { value: money(S.placed) }), note: 'the total of the table below' },
    { label: 'Not placed on any driver', needs: 'REV', ...(np.net_revenue == null ? { na: np.net_revenue_absent_reason || 'not measured in these dates' } : { value: money(np.net_revenue) }), note: np.parts.length ? 'made of the lines below' : 'nothing in these dates' },
    ...np.parts.map((x) => ({ kind: 'of', label: `${x.platform ? `${sourceLabel(x.platform)}: ` : ''}${PART[x.line] || x.line}`, value: money(x.amount), note: x.why })),
    { kind: 'total', label: S.investors ? T.NET_REVENUE_ALL : T.NET_REVENUE, ...(f.net_revenue == null ? { na: f.absent_reason || 'not measured in these dates' } : { value: money(f.net_revenue) }), note: 'the same figure as the Income Statement' },
    ...(S.investors ? [
      { label: T.INVESTOR_REVENUE, ...(S.investors.net_revenue == null ? { na: 'not measured in these dates' } : { value: money(-S.investors.net_revenue) }), note: 'they keep it' },
      { kind: 'total', label: `${T.NET_REVENUE}, the company’s`, ...(S.investors.company_net_revenue == null ? { na: 'not measured in these dates' } : { value: money(S.investors.company_net_revenue) }), note: 'as on the Income Statement' }] : []),
  ]));
}

/** Net Revenue per booked km: the twelve lowest, with the drivers' own rate beside them. */
function perKm(host, rows, netWhy) {
  const list = rows.filter((r) => r.per_km != null && r.km >= 100);
  if (netWhy) { empty(host, `${T.NET_REVENUE} is not measured for these dates: ${netWhy}.`); return; }
  if (!list.length) { empty(host, 'No driver has both revenue and 100 booked km in these dates.'); return; }
  const rate = sum(list, (r) => r.net) / sum(list, (r) => r.km);
  const low = [...list].sort((a, b) => a.per_km - b.per_km).slice(0, 12);
  hbars(host, low.map((r) => ({ ...r, label: r.driver_name, n: r2(r.per_km) })), { signed: false, color: '--mk-fill', valueFmt: (v) => money(v), onClick: openDriver });
  const top = [...list].sort((a, b) => b.per_km - a.per_km)[0];
  host.append(el('p', 'cap', esc(`AED per booked km, over ${countOf(list.length, 'driver')} with 100 booked km or more. Together they bring in ${money(rate)} per km; the highest, ${top.driver_name}, ${money(top.per_km)}.`)));
}

/* ── the table ──────────────────────────────────────────────────────────── */
let more = false;                  // the reader's choice, kept while the page is open
function columns(rows, { cats, tierMonth, shared, walletWhy }) {
  const has = (f) => rows.some(f);
  const v = (key, why, d = null) => (r) => (r[key] == null ? absent(typeof why === 'function' ? why(r) : why) : d == null ? amt(r[key]) : fmt(r[key], d));
  const main = [
    /* The name first, with the place inside it: this column is the one that
       stays on screen when the table is scrolled on a phone. */
    { label: 'Driver', key: 'driver_name',
      render: (r) => `<span class="rkw"><span class="rk" title="${r._rank ? `number ${fmt(r._rank)} by ${T.NET_REVENUE} in these dates` : `no ${T.NET_REVENUE} in these dates`}">${r._rank ? fmt(r._rank) : '–'}</span><span class="who">${entity('driver', r.driver_ext_id, r.driver_name)}</span></span>` },
    { label: 'Status', key: '_status', sortValue: (r) => ['never', 'idle', 'drove'].indexOf(statusOf(r)),
      render: (r) => {
        const said = r.platform_state ? `the platform says: ${r.platform_state}` : r.can_earn === false ? 'the platform says: cannot earn' : 'no platform reports a status for this driver';
        const stop = r.is_banned === true ? 'barred' : BLOCKED.test(r.platform_state || '') ? r.platform_state : null;
        return pill(...STATUS[statusOf(r)], said) + (stop ? ` <small class="dim">${esc(String(stop).toLowerCase())}</small>` : '');
      } },
    { label: 'Fleet', key: 'fleet_id', render: (r) => (r.fleet_id ? pill(sourceLabel(r.fleet_id), r.identity_from_history ? 'dim' : 'plat') : absent('no trip of theirs names a fleet')) },
    { label: 'Trips Completed', key: 'completed', num: true, render: v('completed', 'no platform of theirs reports how a booking ended', 0) },
    { label: 'Completion Rate', key: 'completion_pct', num: true,
      render: (r) => (r.completion_pct == null ? absent('no booking in these dates')
        : pct(r.completion_pct) + (Number(r.completion_pct) < COMPLETION_TARGET ? ` <small class="dim">(target ${COMPLETION_TARGET}%)</small>` : '')) },
    { label: `${T.GROSS_REVENUE} (AED)`, key: 'gross', num: true,
      render: (r) => (r.gross == null ? absent(r.net_why)
        : `<span title="${esc(r.fee_only ? `${DEF[T.GROSS_REVENUE]} Includes ${countOf(r.fee_only, 'booking')} not completed that still carried a fare.` : DEF[T.GROSS_REVENUE])}">${amt(r.gross)}</span>`) },
    { label: `${T.NET_REVENUE} (AED)`, key: 'net', num: true,
      render: (r) => (r.net == null ? absent(r.net_why) : `<span title="${esc(DEF[T.NET_REVENUE])}">${amt(r.net)}</span>`) },
    { label: 'Net Revenue per Trip (AED)', key: 'per_trip', num: true, 
      render: (r) => (r.per_trip == null ? absent('no revenue, or no completed trip')
        : `<span title="${esc(`${money(r.net)} over ${countOf(r.paid_trips, 'completed trip')}${r.no_fare ? `, ${fmt(r.no_fare)} of them with no fare on record` : ''}`)}">${amt(r.per_trip)}</span>`) },
    { label: 'Distance (km)', key: 'km', num: true, render: v('km', 'no booking of theirs carries a distance', 0) },
    { label: 'Licence expiry', key: 'licence_days_left', num: true,
      sortValue: (r) => (r.licence_placeholder ? null : r.licence_days_left),
      render: (r) => {
        if (hides('DOC', 'HR')) return absent(NOT_SHOWN);
        if (r.licence_placeholder) return absent('the date on file is one the source writes when nobody filled the field in');
        if (r.licence_days_left == null) return absent('neither HR’s list nor a platform files a licence date for this driver');
        const d = String(r.licence_expires || '').slice(0, 10);
        const when = d ? `<small class="dim lic-d">${esc(day(d))}</small>` : '';
        if (shared && d === shared.date) return pill('Check date', 'warn', `${fmt(shared.n)} people have this same date on file`) + when;
        return pill(r.licence_days_left < 0 ? 'Expired' : countOf(r.licence_days_left, 'day'), r.licence_days_left < 0 ? 'bad' : r.licence_days_left < 30 ? 'warn' : 'ok') + when;
      } },
  ];
  if (!more) return main;
  return [...main,
    { label: 'Bookings', key: 'trips', num: true, render: (r) => fmt(r.trips) },
    { label: 'Days worked', key: 'days', num: true, render: (r) => fmt(r.days || 0) },
    { label: 'Main car', key: 'plate', render: (r) => (r.plate == null ? absent('no booking of theirs names a car')
      : entity('vehicle', r.plate, r.plate) + (r.identity_from_history ? ' <small class="dim">before these dates</small>' : '')) },
    { label: 'Accounts held', key: '_p', nosort: true, render: (r) => platChips(r.accounts_held || r.platforms) || absent('no platform account on file') },
    ...(has((r) => r.platform_state || r.can_earn != null) ? [{ label: 'Platform status', key: 'platform_state',
      render: (r) => (r.platform_state ? esc(r.platform_state) : r.can_earn === false ? 'cannot earn' : absent('no platform reports a status for this driver')) }] : []),
    /* true or nothing: false is not a fact worth a column of "no". */
    { label: 'Barred', key: 'barred', absent: 'only a driver the platform has barred is marked', render: (r) => (r.barred ? pill('Barred', 'bad', 'the platform has barred this driver') : '') },
    { label: 'Settled by platform (AED)', key: 'payout', num: true, absent: 'no payout statement reaches anybody in these dates',
      render: (r) => (r.payout ? `<span title="${esc(`payout statements for ${countOf(r.payout_days || 0, 'day')} of these dates; cash the driver already holds is not in it`)}">${amt(r.payout)}</span>` : absent(r.trips ? 'no payout statement reaches this driver in these dates' : 'no booking in these dates')) },
    ...(cats ? [{ label: 'Category', key: '_catk', sortValue: (r) => (r._cat ? CAT_KEYS.indexOf(r._catk) : 99), render: (r) => (r._cat ? catBadge(r._cat) : absent(r.person_id == null ? 'this account is not placed on a person, and a category belongs to a person' : 'this person is not on the category list your role reads')) },
      { label: tierMonth ? `Tier, ${monthLong(tierMonth)}` : 'Tier', key: '_tierk', sortValue: (r) => (r._cat?.tier ? ['A', 'B', 'C', 'none'].indexOf(tierKey(r._cat.tier)) : 99), render: (r) => (r._cat ? tierBadge(r._cat.tier) : '') }] : []),
    { label: 'Rider rating', key: 'platform_rating', num: true, absent: 'no rating is on file for anybody. Uber publishes a rating and is asked for it once a week; Bolt, Yango and the hotel channel have sent none',
      render: (r) => (r.platform_rating == null ? absent('no platform has sent a rating for this driver') : `${fmt(r.platform_rating, 2)} <small class="dim">(Uber)</small>`) },
    { label: 'Trips on Uber, all time', key: 'platform_lifetime_trips', num: true, absent: 'Uber has sent no lifetime count for anybody', render: v('platform_lifetime_trips', 'Uber has sent no lifetime count for this driver', 0) },
    { label: 'Bookings on record, all time', key: 'lifetime_trips', num: true, render: v('lifetime_trips', 'no trip history is held for this driver’s platforms', 0) },
    { label: 'Charging wallet balance (AED)', key: 'charging_wallet', num: true, absent: walletWhy, render: walletCell },
    { label: 'First booking', key: 'first_trip', sortValue: (r) => (r.first_trip ? Date.parse(r.first_trip) : null), render: (r) => (r.first_trip ? dateStr(r.first_trip) : absent('no booking in these dates')) },
    { label: 'Last booking', key: 'last_trip', sortValue: (r) => (r.last_trip || r.last_ever ? Date.parse(r.last_trip || r.last_ever) : null),
      render: (r) => { const t = r.last_trip || r.last_ever; return t ? `${dateStr(t)} <small class="dim">${countOf(Math.max(0, Math.floor((Date.now() - Date.parse(t)) / 864e5)), 'day')} ago</small>` : absent('no booking on record'); } },
  ];
}
function walletCell(r) {
  const w = r._cw;
  if (!w) return absent(r.person_id == null ? 'this account is not placed on a person, and a wallet is linked to a person' : 'no PowerDrive charging wallet is linked to this person');
  if (w.fleet != null) return `${amt(w.fleet)}<small class="dim" title="charges against the company’s fleet limit: this is what is left of it"> · fleet</small>`;
  if (w.fleetUnknown) return absent('on the company’s fleet wallet, and PowerDrive states no limit left');
  if (w.balance == null) return absent('the linked PowerDrive account carries no personal wallet');
  return `<span class="${w.balance < 0 ? 'bad' : ''}" title="${w.balance < 0 ? 'below zero: owing PowerDrive for charging already done' : 'as PowerDrive holds it today'}">${amt(w.balance)}</span>`
    + (w.n > 1 ? `<small class="dim" title="two PowerDrive accounts are linked to this person; added together"> · ${w.n} wallets</small>` : '');
}
/** PowerDrive's wallets onto the rows. Only what PowerDrive stated is added: a
    wallet with no balance says so, and never reads AED 0. */
function joinWallets(rows, wallets) {
  const by = new Map();
  for (const w of (!wallets._err && !wallets.why && Array.isArray(wallets.rows) ? wallets.rows : [])) {
    const k = String(w.person_id);
    const o = by.get(k) || { balance: null, fleet: null, fleetUnknown: false, n: 0 };
    if (w.using_fleet_wallet) {
      if (w.fleet_limit_available == null) o.fleetUnknown = true;
      else o.fleet = (o.fleet || 0) + w.fleet_limit_available;
    } else if (w.balance != null) { o.balance = (o.balance || 0) + w.balance; o.n += 1; }
    by.set(k, o);
  }
  for (const r of rows) {
    r._cw = (r.person_id != null && by.get(String(r.person_id))) || null;
    const v = r._cw ? (r._cw.fleet ?? r._cw.balance) : null;
    r.charging_wallet = v == null ? null : r2(v);
  }
  /* Worded to hold whether nobody or only some have one: the table prints it
     after "N of M rows carry one" when the column is thin. */
  return wallets._err ? `the charging wallets could not be read: ${wallets._err.message}`
    : wallets.why || 'a PowerDrive wallet is shown only where a driver’s mobile matches one PowerDrive customer and the names agree, or a person confirmed the match';
}

/** The total row of whatever is on screen. */
function footOf(list, label) {
  const c = sum(list, (r) => r.completed), b = sum(list, (r) => r.bookable), net = r2(sum(list, (r) => r.net));
  /* The trips of the drivers who have a Net Revenue, as in the tile above. */
  const n = sum(list, (r) => (r.net != null ? r.paid_trips : 0));
  const money$ = list.some((r) => r.net != null);
  /* A driver with fares and no measured Net Revenue leaves the list without its total. */
  const off = list.find((r) => r.gross > 0 && r.net == null);
  return { label, completed: fmt(c), completion_pct: b ? pct(c / b * 100, 1) : '', gross: money$ || off ? amt(r2(sum(list, (r) => r.gross))) : '', net: off ? absent(off.net_why) : money$ ? amt(net) : '', per_trip: off ? absent(off.net_why) : money$ && n ? amt(net / n) : '',
    km: fmt(sum(list, (r) => r.km)), trips: fmt(sum(list, (r) => r.trips)), days: fmt(sum(list, (r) => r.days)), payout: list.some((r) => r.payout) ? amt(r2(sum(list, (r) => r.payout))) : '',
    lifetime_trips: fmt(sum(list, (r) => r.lifetime_trips)) };
}

/* ── the two headcounts, reconciled ─────────────────────────────────────── */
/** { records, second, missing } between Driver roster's answer and these rows,
    or null while they cannot be reconciled one record at a time. */
export function headcount(rows, roster) {
  const people = roster?.people;
  if (!Array.isArray(people) || !people.length) return null;
  const by = new Map();
  for (const r of rows) for (const id of r.ids || []) by.set(id, r);
  const seen = new Set();
  let unknown = 0;
  for (const p of people) { const r = by.get(p.driver_ext_id); if (r) seen.add(r); else unknown++; }
  if (unknown) return null;
  return { records: people.length, second: people.length - seen.size, missing: rows.length - seen.size };
}

export async function renderDriverDirectory(root) {
  const gen = currentGen();
  const B = glanceBand(root, windowLabel());
  const tiles = el('div'); B.tilesHost.append(tiles); loading(tiles);
  const g = el('div', 'grid g2'); root.append(g);
  const st = panel('How the drivers add up', 'What riders paid, less commission, and what no trip places on a driver.', 'drivers-money');
  const km = panel(`${T.NET_PER_KM}: the twelve lowest`, 'Drivers with 100 booked km or more. A long drive to a low fare, or a car taken home, shows here.', 'drivers-perkm');
  g.append(st.panel, km.panel);
  const bar = el('div', 'toolbar');
  bar.innerHTML = `<input id="dq" type="search" placeholder="Search by name, plate or platform…">
    <button type="button" class="chip" id="dmore" aria-pressed="false">More columns</button><span class="cap" id="dn"></span>`;
  root.append(bar);
  const tbl = panel('Every driver', 'Click a column to rank by it. Click a row to open the driver.', 'drivers-list');
  root.append(tbl.panel);
  const xp = panel('Drivers on more than one platform', 'Trips in these dates on each platform, for people who worked on two or more.', 'drivers-cross');
  const pay = panel('Payout statements', 'What the platforms settled, and any two statements that cover the same days.', 'drivers-payouts');
  root.append(xp.panel, pay.panel);
  const absHost = el('div'); root.append(absHost);
  [st, km, tbl, xp, pay].forEach((p) => loading(p.body));

  /* Read beside the directory, which is the slow one here. */
  const soft = (path, extra) => qAll(path, extra).catch((e) => ({ _err: e }));
  const splitP = q('/api/money/split/drivers').catch((e) => ({ _err: e }));
  const walletsP = soft('/api/charging/wallets'), catsP = soft('/api/driver-category'), rosterP = q('/api/roster').catch(() => null);
  const crossP = q('/api/drivers/cross-platform').catch((e) => ({ _err: e })), payP = q('/api/drivers/performance').catch((e) => ({ _err: e }));
  const dir = (await q('/api/drivers/directory')).map((r) => ({ ...r, barred: r.is_banned === true ? true : null }));
  const S = await splitP;
  const rows = joinSplit(dir, S);
  const walletWhy = joinWallets(rows, await walletsP);
  const cats = await catsP;
  if (!alive(gen)) return;

  /* The category, joined on the person. The two columns and the two filters
     wait until a category is set for somebody: 323 rows read "not yet set". */
  const catOk = Array.isArray(cats.rows);
  const catBy = new Map(catOk ? cats.rows.map((c) => [String(c.person_id), c]) : []);
  for (const r of rows) { r._cat = (r.person_id != null && catBy.get(String(r.person_id))) || null; r._catk = r._cat ? catKey(r._cat) : null; }
  const anyCat = rows.some((r) => r._cat?.category), unset = rows.filter((r) => r._cat && !r._cat.category).length;
  const tierMonth = catOk ? cats.rows.find((c) => c.tier)?.tier?.month || null : null;

  [...rows].filter((r) => r.net != null).sort((a, b) => b.net - a.net || String(a.driver_name).localeCompare(String(b.driver_name))).forEach((r, i) => { r._rank = i + 1; });
  const active = rows.filter((r) => r.active_in_window), idle = rows.filter((r) => statusOf(r) === 'idle'), never = rows.filter((r) => statusOf(r) === 'never');
  const shared = sharedLicenceDate(rows);
  /* HR's date leads, so both classes are asked for, as on Papers due. */
  const noDates = gated() && !(levelOf('DOC') === 'F' && levelOf('HR') === 'F');
  const expired = rows.filter((r) => r.licence_days_left != null && r.licence_days_left < 0 && !r.licence_placeholder);
  const onDate = shared ? expired.filter((r) => String(r.licence_expires).slice(0, 10) === shared.date).length : 0;
  const onShared = onDate > 1 ? onDate : 0;
  const notFilled = rows.filter((r) => r.licence_placeholder).length;
  const completed = sum(rows, (r) => r.completed), bookable = sum(rows, (r) => r.bookable), bookings = sum(rows, (r) => r.trips);
  const net = S._err || S.fleet?.net_revenue == null ? null : S.placed;
  const paidTrips = sum(rows, (r) => (r.net != null ? r.paid_trips : 0));
  const why = S._err ? rows[0]?.net_why : S.fleet?.absent_reason || 'not measured in these dates';

  /* ── the answer line, the tiles ────────────────────────────────────── */
  let pairs = null;
  const say = () => answer(root, 'drivers', { total: rows.length, active: active.length, idle: idle.length, never: never.length, expired: expired.length,
    expiredDrove: expired.filter((r) => r.active_in_window).length, shared: onShared ? { n: onShared, date: day(shared.date) } : null,
    notFilled, pendingPairs: pairs, completed, net, unset: catOk && !anyCat ? unset : 0 });
  say();
  tiles.remove();
  const fleets = new Map();
  rows.forEach((r) => { if (r.fleet_id) fleets.set(r.fleet_id, (fleets.get(r.fleet_id) || 0) + 1); });
  glance(B.tilesHost, bandTiles([
    { label: 'Drove', value: fmt(active.length), sub: `of ${countOf(rows.length, 'driver')} on the books`, hero: true },
    { label: 'Trips Completed', value: fmt(completed), sub: `of ${countOf(bookings, 'booking')}${bookable ? ` · ${pct(completed / bookable * 100, 1)}, target ${COMPLETION_TARGET}%` : ''}` },
    { label: `${T.NET_REVENUE} of the drivers`, ...(net == null ? { na: why } : { value: money(net), sub: `after commission, on ${money(r2(sum(rows, (r) => r.gross)))} gross` }) },
    { label: T.NET_PER_TRIP, ...(net == null || !paidTrips ? { na: net == null ? why : 'no completed trip in these dates' } : { value: money(net / paidTrips), sub: `over ${countOf(paidTrips, 'completed trip')} of drivers with revenue` }) },
    { label: 'On the books', value: fmt(rows.length), sub: [...fleets.entries()].sort((a, b) => b[1] - a[1]).map(([f, n]) => `${fmt(n)} ${sourceLabel(f)}`).join(' · ') || 'no row names a fleet' },
    { label: 'Idle', needs: 'BK', value: fmt(idle.length), sub: 'drove before, not in these dates' },
    { label: 'Never driven', value: fmt(never.length), sub: 'no booking on any platform' },
    { label: 'Licence on file expired', ...(noDates ? { na: NOT_SHOWN } : { value: fmt(expired.length) }), sub: noDates ? 'Papers due says whose licence has run out' : onShared ? `${fmt(onShared)} of them on ${day(shared.date)}` : 'the date on file has passed' },
  ]).tiles);
  [st, km, tbl, xp, pay].forEach((p) => { p.body.innerHTML = ''; });
  howItAddsUp(st.body, S, rows);
  perKm(km.body, rows, S.fleet?.absent_reason);

  /* ── the table, its search and its filters ─────────────────────────── */
  if (anyCat) {
    const pick = (id, label, all, keys, words) => {
      const s = el('select', null, `<option value="">${all}</option>${keys.map((k) => `<option value="${k}">${esc(words[k])}</option>`).join('')}`);
      s.id = id; s.setAttribute('aria-label', label); s.onchange = () => draw();
      bar.insertBefore(s, bar.querySelector('#dmore'));
    };
    pick('dcatf', 'Driver category', 'Every category', CAT_KEYS, CAT_KEY_LABEL);
    pick('dtierf', 'Tier', 'Every tier', TIER_KEYS, TIER_KEY_LABEL);
  }
  const draw = () => {
    const t = bar.querySelector('#dq').value.trim().toLowerCase();
    const k = bar.querySelector('#dcatf')?.value || '', tk = bar.querySelector('#dtierf')?.value || '';
    let list = t ? rows.filter((r) => `${r.driver_name} ${r.plate || ''} ${(r.platforms || []).map(sourceLabel).join(' ')}`.toLowerCase().includes(t)) : rows;
    if (k) list = list.filter((r) => r._cat && catMatches(r._cat, k));
    if (tk) list = list.filter((r) => r._cat?.tier && tierKey(r._cat.tier) === tk);
    const whole = list.length === rows.length;
    bar.querySelector('#dn').textContent = whole ? countOf(rows.length, 'driver') : `${fmt(list.length)} of ${countOf(rows.length, 'driver')}`;
    const b = bar.querySelector('#dmore'); b.classList.toggle('on', more); b.setAttribute('aria-pressed', String(more)); b.textContent = more ? 'Fewer columns' : 'More columns';
    tbl.body.innerHTML = '';
    if (!list.length) {
      const in_ = [k ? CAT_KEY_LABEL[k] : null, tk ? TIER_KEY_LABEL[tk] : null].filter(Boolean).join(', ');
      tbl.body.append(note(in_ && !t ? `Nobody on the books is in “${in_}”.` : `No driver ${in_ ? `in “${in_}” ` : ''}matches “${t}”. All ${fmt(rows.length)} are searched, by name, plate and platform.`));
      return;
    }
    foldRows(tbl.body, tableFrom(list, columns(rows, { cats: anyCat, tierMonth, shared, walletWhy }), { sortable: true, sortId: 'dir', defaultSort: { key: 'net', dir: 'desc' },
      foot: footOf(list, whole ? `All ${countOf(rows.length, 'driver')}` : `${countOf(list.length, 'driver')} shown`), onRow: openDriver }),
    { shown: 12, total: list.length, noun: 'driver', key: 'drivers-dir' });
  };
  bar.querySelector('#dq').oninput = draw;
  bar.querySelector('#dmore').onclick = () => { more = !more; draw(); };
  /* The body is emptied on every search, so the bar stands clear of it. */
  bar.style.marginBottom = '12px';
  draw();
  const feeOnly = sum(rows, (r) => r.fee_only);
  const by = active.map((r) => Number(r.trips) || 0).sort((a, b) => b - a), mid = by.length ? (by[(by.length - 1) >> 1] + by[by.length >> 1]) / 2 : null;
  /* Fifteen words a line at most: a longer one is folded out of sight (focus.js). */
  const say2 = (html) => tbl.panel.append(el('p', 'cap', html));
  if (!S._err && S.fleet?.net_revenue != null) say2(esc(`With ${money(S.not_placed?.net_revenue)} not placed on any driver, the fleet’s ${T.NET_REVENUE} is ${money(S.fleet.net_revenue)}.`));
  if (feeOnly) say2(esc(`${T.GROSS_REVENUE} includes ${countOf(feeOnly, 'booking')} not completed that still carried a fare.`));
  if (by.length) say2(esc(`Half of those who drove took ${fmt(mid, 1)} bookings or more; the busiest took ${fmt(by[0])}.`));
  if (by.length > 20) say2(esc(`The 20 busiest took ${pct(by.slice(0, 20).reduce((a, n) => a + n, 0) / bookings * 100, 1)} of all bookings.`));
  if (cats._err && !noCategories(cats._err)) say2(`Category: ${catFailure(cats._err)}. The column is left off.`);
  else if (catOk && unset) say2(`${anyCat ? `${countOf(unset, 'driver')} ${plural(unset, 'has', 'have')} no category yet` : 'No driver has a category yet'}. <a href="${href('driver-category')}">Set it on Category</a>.`);
  if (onShared) say2(esc(`${fmt(onShared)} expired licences all carry ${day(shared.date)}. Check them against the register.`));

  /* ── what arrives after ────────────────────────────────────────────── */
  qAll('/api/same-person', { counts: 1 }).then((c) => {
    if (!alive(gen) || !c || c.pending == null || !Number.isFinite(Number(c.pending))) return;
    pairs = Number(c.pending); say();
  }).catch(() => { /* a reader who may not review pairs is told nothing about them */ });
  const [cross, pf, roster] = await Promise.all([crossP, payP, rosterP]);
  if (!alive(gen)) return;
  /* One name per person: the row's name on this page, whichever account the
     other two lists named him by. */
  const nameOf = new Map(rows.flatMap((r) => (r.ids || []).map((id) => [id, r.driver_name])));
  crossPanel(xp.body, cross, nameOf);
  payoutPanel(pay.body, pf, nameOf);
  const h = headcount(rows, roster);
  if (h && (h.second || h.missing)) say2(`<a href="${href('roster')}">Headcount and status</a> shows ${fmt(h.records)} records: ${fmt(h.second)} ${plural(h.second, 'is a repeat', 'are repeats')} and ${fmt(h.missing)} ${plural(h.missing, 'person is', 'people are')} missing.`);
  const noDate = rows.filter((r) => !r.licence_expires).length, noRating = rows.filter((r) => r.platform_rating == null).length;
  absenceBand(absHost, [
    noDates ? { label: 'Licence date', none: 'Hidden', why: 'Licence dates are not shown to your role.' } : { label: 'Licence date', hl: true, fig: noDate ? `${fmt(noDate)} of ${fmt(rows.length)}` : null, none: 'Everyone has one', why: noDate ? 'Neither HR’s list nor a platform files an expiry date for them, so nobody can say from here whether they may drive.' : 'Every driver has a licence date on file.' },
    { label: 'Rider rating', fig: noRating ? `${fmt(noRating)} of ${fmt(rows.length)}` : null, none: 'Everyone has one', why: noRating ? 'No platform has sent a rating for them. Uber is asked once a week.' : 'Every driver has a platform rating.' },
    { label: 'Driver pay and profit', none: 'On another page', html: true,
      why: `Driver pay is on <a href="${href('salary')}">Monthly payroll</a>. What each driver leaves the company is on <a href="${href('profit-driver')}">Profit per driver</a>.` },
  ]);
  pageFoot({ colophon: [windowLabel(), `${fmt(rows.length)} on the books`] }, root);
}

/* ── people who work more than one platform ─────────────────────────────── */
function crossPanel(host, cross, nameOf) {
  if (cross._err) { host.append(note(`Trips per platform did not load: ${cross._err.message}`, 'warn')); return; }
  /* Trips hidden: a table of dashes over 171 people is no answer. */
  if (hides('BK')) { host.append(note(`Trips per platform are ${NOT_SHOWN}.`)); return; }
  const people = (cross.drivers || []).map((r) => ({ ...r, driver_name: nameOf.get(r.driver_ext_id) || r.driver_name }));
  const plats = [...(cross.platforms || [])].sort((a, b) => order(a) - order(b));
  const col = (p) => `${p}_trips`;
  const multi = people.filter((r) => plats.filter((p) => (r[col(p)] || 0) > 0).length > 1);
  /* The counts are the endpoint's: the list it sends stops at 150 people. */
  const n = cross.multi_platform ?? multi.length, of = cross.people ?? people.length;
  if (!n) { host.append(el('div', 'note', plats.length ? `Nobody worked on more than one of these in these dates: ${plats.map(sourceLabel).join(', ')}.` : 'No platform has trips in these dates.')); return; }
  /* A tracker names a car, and only some feeds name the driver with it. Where
     no journey names any of these people the count is unknown, not 0. */
  const journeys = multi.some((r) => r.telematics_journeys > 0);
  const S = (f) => fmt(sum(multi, f));
  foldRows(host, tableFrom(multi, [
    { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
    ...plats.map((p) => ({ label: `${sourceLabel(p)} trips`, key: col(p), num: true, render: (r) => fmt(r[col(p)] || 0) })),
    { label: 'Bookings', key: 'booking_trips', num: true, render: (r) => fmt(r.booking_trips || 0) },
    ...(journeys ? [{ label: 'Tracker journeys', key: 'telematics_journeys', num: true, render: (r) => fmt(r.telematics_journeys || 0) }] : []),
    { label: 'Main car', key: 'main_plate', absent: 'no trip of these people names a car',
      render: (r) => (r.main_plate ? entity('vehicle', r.main_plate, r.main_plate) + (r.plate_n > 1 ? ` <small class="dim" title="${esc((r.plates || []).join(', '))}">and ${fmt(r.plate_n - 1)} more</small>` : '') : absent('no trip of theirs in these dates names a car')) },
    { label: 'Distance (km)', key: 'km', num: true, absent: 'no trip of these people carries a distance', render: (r) => (r.km == null ? absent('no distance on their trips') : fmt(r.km)) },
  ], { sortable: true, sortId: 'cross', defaultSort: { key: 'booking_trips', dir: 'desc' },
    foot: { label: `${countOf(multi.length, 'driver')} listed`, ...Object.fromEntries(plats.map((p) => [col(p), S((r) => r[col(p)])])), booking_trips: S((r) => r.booking_trips), ...(journeys ? { telematics_journeys: S((r) => r.telematics_journeys) } : {}), km: S((r) => r.km) } }),
  { shown: 10, total: multi.length, noun: 'driver', key: 'drivers-cross' });
  host.append(el('p', 'cap', esc(`${fmt(n)} of the ${fmt(of)} people who worked in these dates used more than one platform.`)));
  if (cross.truncated) host.append(el('p', 'cap', esc(`The list is drawn from the ${fmt(people.length)} busiest.`)));
  host.append(el('p', 'cap', journeys ? 'Tracker journeys are the same trips seen by the car, so they are not in Bookings.' : 'No tracker journey in these dates names its driver, so none are counted here.'));
}

/* ── the payout statements, and only the ones that overlap ──────────────── */
function payoutPanel(host, pf, nameOf) {
  if (pf._err) { host.append(note(pf._err.name === 'WithheldError' ? 'Payout statements are not shown to your role.' : `The payout statements did not load: ${pf._err.message}`)); return; }
  const list = (Array.isArray(pf) ? pf : pf.rows || []).map((r) => ({ ...r, driver_name: nameOf.get(r.driver_ext_id) || r.driver_name })), t = pf.totals || {};
  if (!list.length) { empty(host, 'No platform has sent a payout statement that touches these dates.'); return; }
  const differ = list.filter((r) => r.counted != null && r.earnings != null && Math.abs(r.counted - r.earnings) >= 0.01);
  const line = (t2) => host.append(el('p', 'cap', esc(t2)));
  line(`${countOf(Number(t.total) || list.length, 'statement')} for ${countOf(Number(t.people) || 0, 'person', 'people')}: ${money(t.earnings)} over ${countOf(Number(t.payout_days) || 0, 'day')}, from ${(t.platforms || []).map(sourceLabel).join(' and ') || 'no platform'}.`);
  line('Cash the drivers already hold is not in it.');
  if (!differ.length) {
    line(pf.truncated ? `None of the ${fmt(list.length)} newest covers a day another one covers.` : 'No two of them cover the same day, so each is counted in full.');
    return;
  }
  line(`${countOf(differ.length, 'statement')} ${plural(differ.length, 'covers', 'cover')} a day another one covers. Only the last column is counted.`);
  foldRows(host, tableFrom(differ, [
    { label: 'Platform', key: 'platform', render: (r) => sourceLabel(r.platform) },
    { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
    { label: 'Statement from', key: 'period_start', render: (r) => dateStr(r.period_start) },
    { label: 'Statement to', key: 'period_end', render: (r) => dateStr(r.period_end) },
    { label: 'Trips', key: 'trips', num: true, render: (r) => fmt(r.trips || 0) },
    { label: 'On the statement (AED)', key: 'earnings', num: true, render: (r) => amt(r.earnings) },
    { label: 'Counted here (AED)', key: 'counted', num: true, render: (r) => amt(r.counted) },
  ], { sortable: true, sortId: 'perf', defaultSort: { key: 'period_start', dir: 'desc' }, rowMark: (r) => r.platform,
    foot: { label: 'Total', trips: fmt(sum(differ, (r) => r.trips)), earnings: amt(r2(sum(differ, (r) => r.earnings))), counted: amt(r2(sum(differ, (r) => r.counted))) } }),
  { shown: 10, total: differ.length, noun: 'statement', key: 'drivers-perf' });
}

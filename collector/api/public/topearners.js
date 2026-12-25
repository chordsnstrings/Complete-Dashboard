/* Top earners: the last complete week (#top-performers/<monday>).
   ──────────────────────────────────────────────────────────────────────────
   Who brought in the most Net Revenue per day worked in one week, Monday to
   Sunday, and what the best five did differently from the lowest five. One
   person's week (#performer/<id>/<monday>) is performers.js.

   EVERYBODY ON ONE FIGURE. This page ranked "Net earnings", tagged payout, fare
   or both: an Uber payout (after commission and after the cash the driver had
   kept) sorted against a hotel fare (gross). A hotel driver with AED 2,410
   gross stood above Uber drivers who had earned more, and the page's own first
   rule was that it does not rank a blended total. It ranks each driver's share
   of the fleet's Net Revenue now, the figure the Drivers page shows for the same
   person and the same days (/api/economics/drivers, api/net_ledgers.js).

   WHAT IT STILL REFUSES.
   1. A part-finished week. The week is the last whole Monday to Sunday.
   2. A rate over too little work. Under four days or fifteen bookings a driver
      is listed under the ranking, with which of the two was missed.
   3. Calling a fall a fall before the week is settled: a channel that has not
      delivered, or fares not priced yet, make a week look poor. The page says
      whether every day of the week has settled (the Month target page's own
      test) and shows the change in trips and in hours online beside it.
   4. Money for a week that has none. The fares on record reach back only so
      far; before that the ranking is on bookings a day, and says so.

   HOURS ONLINE ARE HELD. The page said "Uber sends none". Uber's own timeline
   has been collected since 28 Jul 2026: on the week of 14–20 Dec 2026 it covers
   92 of the 106 people who drove. It is Uber's alone, so the figure says so. */
import { hbars, empty, fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, foldRows, entity, money, pct, countOf, plural, sourceLabel,
  glance, glanceBand, bandTiles, absenceBand, pageFoot, dateStr, swatch } from './ui.js';
import { T, DEF } from './terms.js';
import { CHANNEL_ORDER } from './tokens.js';
import { q, api, href, currentGen, alive } from './data.js';
import { answer } from './answers.js';
import { shiftDay } from './history.js';
import { isWeek, weekName } from './pagemeta.js';

/* Enough of a week to rank on. */
export const MIN_DAYS = 4;
export const MIN_BOOKINGS = 15;
const NET_DAY = `${T.NET_REVENUE} per day worked`;

const eligible = (r) => (r.days_worked || 0) >= MIN_DAYS && (r.bookings || 0) >= MIN_BOOKINGS;
const amt = (v) => money(v).replace('AED ', '');
const absent = (why) => `<span class="ent-off" title="${esc(why)}">—</span>`;
const sum = (rows, f) => rows.reduce((a, r) => a + (Number(f(r)) || 0), 0);
const r2 = (v) => Math.round(v * 100) / 100;
const order = (p) => { const i = CHANNEL_ORDER.indexOf(String(p || '').toLowerCase()); return i < 0 ? 99 : i; };
const chips = (ps) => [...(ps || [])].sort((a, b) => order(a) - order(b)).map((p) => `<span class="pchip">${swatch(p)}${esc(sourceLabel(p))}</span>`).join(' ');

/** What the week is ranked on: Net Revenue where the week has any, else bookings. */
const MONEY = { money: true, name: NET_DAY, of: (r) => r.aed_per_day_worked ?? null, fmt: (v) => money(v), cell: (v) => amt(v), column: `${NET_DAY} (AED)` };
const WORK = { money: false, name: 'Bookings per day worked', of: (r) => (r.days_worked ? (r.bookings || 0) / r.days_worked : null), fmt: (v) => fmt(v, 1), cell: (v) => fmt(v, 1), column: 'Bookings per day worked' };
export const basisOf = (rows) => (rows.some((r) => r.money > 0) ? MONEY : WORK);

/** One week's rows, split into ranked and not, best first. Pure. */
export function rankWeek(answered) {
  const rows = (answered?.rows || []).filter((r) => (r.days_worked || 0) > 0);
  /* With one platform's commission not measured only the people who never drove
     for it have a Net Revenue, and a ranking of those is not the week's: it
     goes by bookings then, with the server's reason beside it. */
  const basis = answered?.totals?.money_absent_reason ? WORK : basisOf(rows);
  const ranked = rows.filter((r) => eligible(r) && basis.of(r) != null).sort((a, b) => basis.of(b) - basis.of(a) || String(a.driver_name).localeCompare(String(b.driver_name)));
  ranked.forEach((r, i) => { r._rank = i + 1; r._rate = basis.of(r); });
  const rest = rows.filter((r) => !r._rank).sort((a, b) => (b.money ?? -1) - (a.money ?? -1) || (b.bookings || 0) - (a.bookings || 0));
  for (const r of rest) {
    r._why = [(r.days_worked || 0) < MIN_DAYS ? `${countOf(r.days_worked, 'day')} worked, ${MIN_DAYS} needed` : null,
      (r.bookings || 0) < MIN_BOOKINGS ? `${countOf(r.bookings || 0, 'booking')}, ${MIN_BOOKINGS} needed` : null].filter(Boolean).join('; ') || r.money_absent_reason || 'no revenue to rank on';
  }
  return { rows, basis, ranked, rest };
}

/** Best five against lowest five: averages over the people, one row a measure. */
export function twoEnds({ ranked, basis }) {
  if (ranked.length < 4) return null;
  const n = Math.min(5, Math.floor(ranked.length / 2));
  const best = ranked.slice(0, n), low = ranked.slice(-n);
  const avg = (list, f) => { const v = list.map(f).filter((x) => x != null); return v.length ? v.reduce((a, x) => a + x, 0) / v.length : null; };
  const times = (a, b) => (a != null && b > 0 ? `${fmt(a / b, 1)}×` : null);
  const plus = (a, b, d, unit) => { if (a == null || b == null) return null; const x = Number((a - b).toFixed(d)); return `${x > 0 ? '+' : x < 0 ? '−' : ''}${fmt(Math.abs(x), d)} ${unit}`; };
  const row = (measure, f, show, diff) => { const a = avg(best, f), b = avg(low, f); return { measure, best: a == null ? null : show(a), low: b == null ? null : show(b), diff: diff(a, b) }; };
  return { n, rows: [
    ...(basis.money ? [row(NET_DAY, basis.of, money, times)] : []),
    row('Bookings a day', (r) => (r.bookings || 0) / r.days_worked, (v) => fmt(v, 1), times),
    ...(basis.money ? [row(`${T.NET_REVENUE} per trip completed`, (r) => r.aed_per_trip, money, times)] : []),
    row('Booked km a day', (r) => (r.km == null ? null : r.km / r.days_worked), (v) => `${fmt(v)} km`, times),
    row('Hours online on Uber, a day', (r) => (r.measured_hours_online ? r.measured_hours_online / r.days_worked : null), (v) => `${fmt(v, 1)} h`, times),
    row('Days worked', (r) => r.days_worked, (v) => fmt(v, 1), (a, b) => plus(a, b, 1, 'days')),
    row('Completion rate', (r) => r.completion_pct, (v) => pct(v), (a, b) => plus(a, b, 0, 'pts')),
  ].filter((r) => r.best != null || r.low != null) };
}

const weekEnd = (mon) => shiftDay(mon, 6);
/** One week's ledger on Net Revenue. */
const ledger = (mon) => q('/api/economics/drivers', { from: mon, to: weekEnd(mon) });

/** Which days of the week have not settled, or null when nobody can say. */
async function openDays(mon) {
  const months = [...new Set([mon, weekEnd(mon)].map((d) => d.slice(0, 7)))];
  const got = await Promise.all(months.map((month) => api(`/api/target/month?month=${month}`).catch(() => null)));
  const days = got.flatMap((m) => m?.days || []).filter((d) => d.day >= mon && d.day <= weekEnd(mon));
  return days.length === 7 && days.every((d) => d.settled != null) ? days.filter((d) => !d.settled) : null;
}

let more = false;
function columns(basis) {
  const cell = (key, why, show = amt) => (r) => (r[key] == null ? absent(typeof why === 'function' ? why(r) : why) : show(r[key]));
  const noMoney = (r) => r.money_absent_reason || 'no fare is on record for this driver in this week';
  const main = [
    { label: 'Driver', key: 'driver_name', render: (r) => `<span class="rkw"><span class="rk" title="number ${fmt(r._rank)} on ${esc(basis.name)}">${fmt(r._rank)}</span><span class="who">${entity('driver', r.driver_ext_id, r.driver_name)}</span></span>` },
    { label: basis.column, key: '_rate', num: true, render: (r) => basis.cell(r._rate) },
    ...(basis.money ? [{ label: `${T.NET_REVENUE} (AED)`, key: 'money', num: true, render: (r) => (r.money == null ? absent(noMoney(r)) : `<span title="${esc(DEF[T.NET_REVENUE])}">${amt(r.money)}</span>`) }] : []),
    { label: 'Days worked', key: 'days_worked', num: true, render: (r) => fmt(r.days_worked) },
    { label: 'Bookings', key: 'bookings', num: true, render: (r) => `<span title="every booking given to them, cancelled ones included">${fmt(r.bookings)}</span>` },
    { label: 'Trips completed', key: 'completed', num: true, render: cell('completed', 'no platform of theirs reports how a booking ended', fmt) },
    { label: 'Completion rate', key: 'completion_pct', num: true, render: cell('completion_pct', 'no platform of theirs reports how a booking ended', (v) => pct(v)) },
    ...(basis.money ? [{ label: `${T.NET_REVENUE} per trip (AED)`, key: 'aed_per_trip', num: true, render: cell('aed_per_trip', noMoney) }] : []),
    { label: 'Booked km', key: 'km', num: true, render: cell('km', 'no booking of theirs carries a distance', (v) => fmt(v)) },
    { label: 'Hours online (Uber)', key: 'measured_hours_online', num: true, absent: 'Uber’s timeline of who was online does not reach this week', render: cell('measured_hours_online', 'Uber’s timeline has no online time for this driver in this week', (v) => fmt(v, 1)) },
  ];
  if (!more) return main;
  return [...main,
    ...(basis.money ? [{ label: `${T.NET_REVENUE} per hour online (AED)`, key: 'aed_per_measured_hour', num: true, absent: 'Uber’s timeline of who was online does not reach this week', render: cell('aed_per_measured_hour', 'no online time is measured for this driver in this week') },
      { label: `${T.GROSS_REVENUE} (AED)`, key: 'gross_revenue', num: true, render: cell('gross_revenue', noMoney) }] : []),
    { label: 'Fleet', key: 'fleet_id', render: (r) => (r.fleet_id ? esc(sourceLabel(r.fleet_id)) : absent('no trip of theirs names a fleet')) },
    { label: 'Platforms', key: '_plats', nosort: true, render: (r) => chips(r.platforms) || absent('no platform is named on their bookings') },
    /* The platform's word at the moment of looking, not of the week. */
    { label: 'Platform status now', key: 'state', absent: 'no platform reports a status for these drivers', render: (r) => (r.state ? esc(r.state) : absent('no platform reports a status for this driver')) },
  ];
}
function footOf(rows, basis, label) {
  const days = sum(rows, (r) => r.days_worked), trips = sum(rows, (r) => (r.money != null ? r.trips : 0)), net = r2(sum(rows, (r) => r.money));
  const hours = sum(rows, (r) => r.measured_hours_online), done = sum(rows, (r) => r.completed), out = sum(rows, (r) => (r.completion_pct ? r.completed / r.completion_pct * 100 : 0));
  return { label, _rate: days ? basis.cell(basis.money ? net / days : sum(rows, (r) => r.bookings) / days) : '', money: basis.money ? amt(net) : '', days_worked: fmt(days), bookings: fmt(sum(rows, (r) => r.bookings)),
    completed: fmt(done), completion_pct: out ? pct(done / out * 100) : '', aed_per_trip: basis.money && trips ? amt(net / trips) : '', km: fmt(sum(rows, (r) => r.km)), measured_hours_online: hours ? fmt(hours, 1) : '',
    gross_revenue: basis.money ? amt(r2(sum(rows, (r) => r.gross_revenue))) : '' };
}

export async function renderTopEarners(root, param) {
  const gen = currentGen();
  const bar = el('div', 'toolbar'); root.append(bar);
  const when = el('span');
  const B = glanceBand(root, when);
  const tiles = el('div'); B.tilesHost.append(tiles); loading(tiles);
  const g = el('div', 'grid g2'); root.append(g);
  /* On the left, so the chat button never sits on the values at the right. */
  const heroP = panel('The top twelve', 'Click a driver to open that week.', 'perf-hero');
  const endsP = panel('What the best did differently', 'Averages of the best and the lowest of the ranked drivers.', 'perf-ends');
  g.append(heroP.panel, endsP.panel);
  const listP = panel('Every ranked driver', `At least ${MIN_DAYS} days and ${MIN_BOOKINGS} bookings. Click a row to open that week.`, 'perf-list');
  const outP = panel('Not ranked', `Under ${MIN_DAYS} days or ${MIN_BOOKINGS} bookings: too little of the week to compare.`, 'perf-out');
  root.append(listP.panel, outP.panel);
  const absHost = el('div'); root.append(absHost);
  [heroP, endsP, listP, outP].forEach((p) => loading(p.body));

  const weeks = await q('/api/performer/weeks').catch(() => ({ weeks: [] }));
  const wk = (isWeek(param) ? param : null) || weeks.latest_complete;
  if (!alive(gen)) return;
  if (!wk) { [heroP, endsP, listP, outP].forEach((p) => { p.body.innerHTML = ''; }); tiles.remove(); answer(root, 'top-performers', { none: true }); empty(listP.body, 'No whole week is on record yet.'); return; }
  const name = weekName(wk);
  when.textContent = name.text;
  /* A week in the address that the record does not list is still offered, and
     still shown: empty, which is the truth about it. */
  const offered = (weeks.weeks || []).map((w) => w.week);
  const list = offered.includes(wk) ? offered : [wk, ...offered];
  bar.innerHTML = `<label class="cap" for="pweek">Week</label><select id="pweek">${list.map((w) => `<option value="${esc(w)}"${w === wk ? ' selected' : ''}>${esc(weekName(w)?.text || w)}</option>`).join('')}</select>
    <button type="button" class="chip" id="pmore" aria-pressed="false">More columns</button><span class="cap">Weeks run Monday to Sunday, Dubai time.</span>`;
  bar.querySelector('#pweek').onchange = (e) => { location.hash = href('top-performers', e.target.value); };

  const d = await ledger(wk);
  if (!alive(gen)) return;
  const { rows, basis, ranked, rest } = rankWeek(d);
  const t = d.totals || {};
  /* A role that may not see money gets the rows with it taken out. That is not
     a week with no fares on record. */
  const hidden = Object.keys(d._withheld || {}).length > 0;
  const noNet = t.money_absent_reason || 'no fare is on record for this week';
  const top = ranked[0], last = ranked[ranked.length - 1];
  const times = top && last && ranked.length > 1 && last._rate > 0 ? top._rate / last._rate : null;
  const perDay = basis.money ? t.aed_per_day_worked : sum(rows, (r) => r.days_worked) ? sum(rows, (r) => r.bookings) / sum(rows, (r) => r.days_worked) : null;
  const latest = wk === weeks.latest_complete;

  /* ── the answer and the tiles, drawn again when the rest arrives ─────── */
  let prev = null, open = null;
  const draw = () => {
    answer(root, 'top-performers', { week: name, latest, money: basis.money, hidden, why: noNet, top: top ? { name: top.driver_name, rate: basis.fmt(top._rate) } : null,
      perDay: perDay == null ? null : basis.fmt(perDay), change: prev && prev.basis === basis && prev.perDay ? (perDay - prev.perDay) / prev.perDay * 100 : null, prevWeek: prev?.name?.span || null,
      open: open?.map((x) => x.day) || null, ranked: ranked.length, rest: rest.length });
    B.tilesHost.innerHTML = '';
    const of = prev ? `on ${prev.name.span}` : '';
    const chg = (now, was, o = {}) => (prev && was ? { delta: { value: (now - was) / was * 100, unit: '%', d: 1, of, kind: 'change', ...o } } : {});
    const hours = t.measured_hours_online;
    glance(B.tilesHost, bandTiles([
      { label: `Best: ${basis.name}`, hero: true, ...(top ? { value: basis.fmt(top._rate), sub: `${top.driver_name}, ${countOf(top.days_worked, 'day')}` } : { na: 'nobody worked enough of this week to be ranked' }) },
      { label: `Fleet average: ${basis.name}`, ...(perDay == null ? { na: 'nobody drove in this week' } : { value: basis.fmt(perDay), sub: 'every driver, every day worked' }), ...(prev?.basis === basis ? chg(perDay, prev.perDay) : {}) },
      { label: 'Trips completed', value: fmt(sum(rows, (r) => r.completed)), sub: `by ${countOf(rows.length, 'driver')}`, ...chg(sum(rows, (r) => r.completed), prev?.trips, { neutral: true }) },
      { label: 'Hours online (Uber)', ...(hours ? { value: `${fmt(hours, 0)} h`, sub: `${fmt(t.people_with_availability)} drivers with a timeline` } : { na: 'Uber’s timeline does not reach this week' }), ...(hours ? chg(hours, prev?.hours, { neutral: true }) : {}) },
      { label: `${T.NET_REVENUE} per hour online`, ...(t.aed_per_measured_hour ? { value: money(t.aed_per_measured_hour), sub: 'all their revenue, hours on Uber' } : { na: hours ? noNet : 'Uber’s timeline does not reach this week' }) },
      { label: 'Drivers ranked', value: `${fmt(ranked.length)} of ${fmt(rows.length)}`, sub: 'who drove in this week', ...(prev ? { delta: { value: ranked.length - prev.ranked, d: 0, of, neutral: true } } : {}) },
      { label: 'Worked all 7 days', value: `${fmt(rows.filter((r) => r.days_worked >= 7).length)} of ${fmt(rows.length)}`, sub: 'who drove in this week' },
      { label: 'Best against lowest ranked', ...(times ? { value: `${fmt(times, 1)}×`, sub: `the lowest is ${basis.fmt(last._rate)}` } : { na: ranked.length < 2 ? 'fewer than two drivers are ranked' : 'the lowest ranked driver has no revenue to divide by' }) },
    ]).tiles);
  };
  draw();
  [heroP, endsP, listP, outP].forEach((p) => { p.body.innerHTML = ''; });

  /* ── the top twelve, one color ─────────────────────────────────────── */
  heroP.panel.querySelector('h3').textContent = ranked.length > 12 ? 'The top twelve' : 'The ranking';
  if (!ranked.length) empty(heroP.body, `Nobody worked ${MIN_DAYS} days and ${MIN_BOOKINGS} bookings in this week.`);
  else {
    hbars(heroP.body, ranked.slice(0, 12).map((r) => ({ label: r.driver_name, n: r2(r._rate), r })), { signed: false, color: '--mk-fill', valueFmt: (v) => basis.fmt(v), onClick: (x) => { location.hash = href('performer', x.r.driver_ext_id, wk); } });
    heroP.body.append(el('p', 'cap', esc(`${basis.name}.`)));
  }
  const ends = twoEnds({ ranked, basis });
  if (!ends) empty(endsP.body, 'Fewer than four drivers are ranked, so there are no two ends to compare.');
  else endsP.body.append(tableFrom(ends.rows, [
    { label: 'Measure', key: 'measure' }, { label: `Best ${ends.n}`, key: 'best', num: true, render: (r) => r.best ?? absent('not measured for these drivers') },
    { label: `Lowest ${ends.n}`, key: 'low', num: true, render: (r) => r.low ?? absent('not measured for these drivers') },
    { label: 'Difference', key: 'diff', num: true, render: (r) => r.diff ?? absent('nothing to compare') }]));

  /* ── the ranking ───────────────────────────────────────────────────── */
  const openWeek = (r) => { location.hash = href('performer', r.driver_ext_id, wk); };
  const table = () => {
    const b = bar.querySelector('#pmore'); b.classList.toggle('on', more); b.setAttribute('aria-pressed', String(more)); b.textContent = more ? 'Fewer columns' : 'More columns';
    listP.body.innerHTML = '';
    if (!ranked.length) { empty(listP.body, `Nobody worked enough of this week to be ranked: ${MIN_DAYS} days and ${MIN_BOOKINGS} bookings.`); return; }
    foldRows(listP.body, tableFrom(ranked, columns(basis), { sortable: true, sortId: 'top-earners', defaultSort: { key: '_rate', dir: 'desc' }, foot: footOf(ranked, basis, `${countOf(ranked.length, 'driver')} ranked`), onRow: openWeek }),
      { shown: 15, total: ranked.length, noun: 'driver', key: 'top-earners' });
  };
  bar.querySelector('#pmore').onclick = () => { more = !more; table(); };
  table();

  /* ── not ranked, and how it all adds up ────────────────────────────── */
  if (!rest.length) empty(outP.body, 'Everybody who drove is ranked.');
  else foldRows(outP.body, tableFrom(rest, [
    { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
    { label: 'Days worked', key: 'days_worked', num: true, render: (r) => fmt(r.days_worked) },
    { label: 'Bookings', key: 'bookings', num: true, render: (r) => fmt(r.bookings) },
    { label: 'Trips completed', key: 'completed', num: true, render: (r) => fmt(r.completed || 0) },
    ...(basis.money ? [{ label: `${T.NET_REVENUE} (AED)`, key: 'money', num: true, render: (r) => (r.money == null ? absent(r.money_absent_reason || 'no fare is on record for this driver in this week') : amt(r.money)) }] : []),
    { label: 'Why not ranked', key: '_why', render: (r) => esc(r._why) },
  ], { sortable: true, sortId: 'top-out', defaultSort: { key: 'days_worked', dir: 'desc' }, onRow: openWeek,
    foot: { label: `${countOf(rest.length, 'driver')} not ranked`, days_worked: fmt(sum(rest, (r) => r.days_worked)), bookings: fmt(sum(rest, (r) => r.bookings)), completed: fmt(sum(rest, (r) => r.completed)), money: rest.some((r) => r.money != null) ? amt(r2(sum(rest, (r) => r.money))) : '' } }),
  { shown: 10, total: rest.length, noun: 'driver', key: 'top-out' });
  if (basis.money && t.fleet_net_revenue != null) {
    const a = r2(sum(ranked, (r) => r.money)), b = r2(sum(rest, (r) => r.money)), np = t.not_placed?.net_revenue ?? 0, other = r2(t.money - a - b);
    outP.panel.append(el('p', 'cap', esc(`Ranked ${money(a)} + not ranked ${money(b)}${Math.abs(other) >= 0.01 ? ` + no booking ${money(other)}` : ''} + not placed on any driver ${money(np)} = the fleet’s ${money(t.fleet_net_revenue)} ${T.NET_REVENUE}.`)));
  }

  /* ── the week before, and whether this one has settled ─────────────── */
  const before = shiftDay(wk, -7);
  const settled = el('p', 'cap'); B.band.append(settled);
  const [pw, od] = await Promise.all([ledger(before).catch(() => null), openDays(wk)]);
  if (!alive(gen)) return;
  if (pw?.rows?.length) {
    const P = rankWeek(pw);
    if (P.rows.length) prev = { name: weekName(before), basis: P.basis, ranked: P.ranked.length, trips: sum(P.rows, (r) => r.completed), hours: pw.totals?.measured_hours_online || null, perDay: P.basis.money ? pw.totals?.aed_per_day_worked : null };
  }
  open = od;
  draw();
  settled.innerHTML = od == null ? 'Whether every day of this week has settled is not known.'
    : od.length ? `${countOf(od.length, 'day')} of this week ${plural(od.length, 'has', 'have')} not settled: ${esc(od.map((x) => dateStr(`${x.day}T12:00:00`)).join(', '))}. ${T.NET_REVENUE} can still change.`
      : 'Every day of this week has settled: all platforms delivered and the fares are priced.';
  const cells = [];
  if (!basis.money) cells.push({ label: `${T.NET_REVENUE} in this week`, none: hidden ? 'Not shown' : t.money_absent_reason ? 'Not measured' : 'Not on record', why: `${hidden ? 'Money is not shown to your role' : noNet[0].toUpperCase() + noNet.slice(1)}, so the ranking is on bookings a day. The money columns are left out, not shown as zero.` });
  const noTime = rows.filter((r) => !r.measured_hours_online).length;
  cells.push({ label: 'Hours online', fig: noTime ? `${fmt(noTime)} of ${fmt(rows.length)}` : null, none: 'Everyone has them',
    why: noTime ? 'have none. The hours come from Uber’s timeline, so a driver on other platforms only, or before 28 Jul 2026, has none.' : 'From Uber’s timeline of who was online. Bolt, Yango and the hotel channel send none.' });
  cells.push({ label: 'Why somebody did little', none: 'Not recorded', why: 'Leave, a car off the road and a lapsed licence are not on this page. Read a driver’s own week before you speak to them.' });
  absenceBand(absHost, cells);
  pageFoot({ colophon: [name.text, `${fmt(ranked.length)} ranked`] }, root);
}

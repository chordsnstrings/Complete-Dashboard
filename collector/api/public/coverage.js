/* Missing days (#coverage) — the difference between a quiet week and a week we
   did not collect.
   ──────────────────────────────────────────────────────────────────────────
   Every trend line in this dashboard is a count of rows in a table. When a
   collector stops, the count goes to zero and the chart draws a collapse. This
   fleet has had a real one: the Uber backfill held thousands of trips in June
   and thousands in August, and nothing at all between 16 July and 2 August.
   Read off the Overview that is a business in freefall; read off this page it
   is eighteen days nobody fetched.

   Rebuilt 2026-12-25 (the UI audit of 2026-12-24, docs/MASTER-PLAN.md side
   stage). What was wrong with it:

     · it counted the five TRIP sources and only as far as each one's last row,
       so CABMAN's positions, dead since 11 December, and Yango's weekly
       summary, dead since 11 October, were nowhere on the page about gaps;
     · "Agreement 100%" stood beside windows where we hold more trips than Uber
       lists. It says that nothing Uber has is missing, and only that;
     · the fact finance needs, 236,078 Uber bookings with no statement, was
       half-way down.

   Every count of days here is source_health.js's, the same one Collection
   health and Settings print. */
import { empty, fmt, gapBars, hbars, scatter } from './charts.js';
import { el, esc, panel, loading, tableFrom, foldRows, note, entity, dateStr, dtStr,
  sourceLabel, countOf, pill, pct, glance, glanceBand, bandTiles,
  absenceBand, pageFoot, kpiTiles, sourceToken, andList } from './ui.js';
import { dubaiDay } from './tz.js';
import { q, api, href, currentGen, alive, qChan, MONTH_SHORT, windowLabel } from './data.js';
import { answer } from './answers.js';
import { missingTrips, missingDays, heldRows, biggestGap } from './source_health.js';
import { hides } from './access.js';

/* What one row of a trip source is: a booking on a ride channel, finished or
   not; a journey the tracker saw on FMS. Never "trip" for both. */
const unit = (src) => (src === 'fms' ? 'journey' : 'booking');
const iso = (v) => String(v || '').slice(0, 10);
/* "Nov 2026" for a whole month, the two dates for a week. */
const monthOf = (r) => `${MONTH_SHORT[+iso(r.window_from).slice(5, 7) - 1]} ${iso(r.window_from).slice(0, 4)}`;

export async function renderCoverage(root) {
  root.innerHTML = '';
  loading(root);
  const gen = currentGen();
  /* The whole observed history, always — the window HIGHLIGHTS, it does not
     bound. At the default thirty days the fms panel read "No missing day" and
     at 365 the same panel read "152": a page whose subject is missing days must
     not itself hide a five-month hole behind a date range. The selected window
     has its own tile and its own charts. */
  const [c, win, ver] = await Promise.all([
    api('/api/coverage/calendar?from=2000-01-01&to=' + encodeURIComponent(dubaiDay())),
    q('/api/coverage/calendar').catch(() => null),
    /* qChan, not q: this reads every window ever audited and takes only a
       fleet, so a date range is meaningless to it (test/window_honesty). */
    qChan('/api/coverage/verified').catch(() => ({ failed: true })),
  ]);
  if (!alive(gen)) return;
  root.innerHTML = '';
  if (!c.sources.length) return empty(root, 'No source has ever written a dated row.');
  const AKB = glanceBand(root, 'the whole record, up to yesterday');
  const miss = missingTrips(c);
  /* The band and the answer are drawn when the last answer lands: two of the
     tiles are about data sets only /api/coverage counts, and it takes some
     seconds cold. The panels that do not need it are up meanwhile. */
  loading(AKB.tilesHost, 'Counting the whole record…');
  const sets = panel('Every data set, from its first day to yesterday', 'Open one below to see its days', 'cov-datasets');
  root.append(sets.panel); loading(sets.body);
  windowBySource(root, win, c);
  uberCheck(root, ver);
  extraTrips(root, ver);
  /* Null when it could not be read. An empty object here said "0 bookings
     with no statement: every booking is inside the statements' dates" of an
     answer nobody had (the review of 2026-12-25). */
  const cov = await q('/api/coverage').catch(() => null);
  /* The await on this page that never asked whether the reader was still here
     (docs/UI-REDESIGN-PLAN.md §3): without it the anchor scroll below reads
     location.hash, which by then is the NEXT page's. */
  if (!alive(gen)) return;
  const rows = heldRows(cov, c);
  band(AKB, { c, win, ver, cov, miss, rows });
  answer(root, 'coverage', { miss, sources: c.sources, rows, ver, money: cov?.earnings_gaps || [] });
  datasets(sets.body, rows, cov);
  noStatement(root, cov);
  quietTogether(root, c);
  c.sources.forEach((s) => oneSource(root, s));
  arrive();
  absence(root, c, cov, ver);
}

/* Days missing from every daily data set that is not a trip feed: positions,
   alerts, earnings. A trip feed is one with a source of its own (`src`). */
const otherMissing = (rows) => rows.filter((r) => !r.src && missingDays(r.cal) > 0)
  .map((r) => ({ what: r.what, days: missingDays(r.cal), open: r.cal.open_gap || null })).sort((a, b) => b.days - a.days);

/* Whole months only, as the server's own totals are: a checked week sits
   inside a checked month, and adding both would count its trips twice. */
const unread = (ver) => (ver?.failed ? 'the check against Uber could not be read just now' : 'no whole month has been checked with Uber yet');
const NOT_READ = 'the count of each data set could not be read just now';
const wholeMonths = (ver) => ((ver && ver.windows) || []).filter((w) => !w.error && w.kind !== 'week');
const sumOf = (rows, k) => rows.reduce((a, r) => a + (+r[k] || 0), 0);

function band(AKB, { c, win, ver, cov, miss, rows }) {
  AKB.tilesHost.innerHTML = '';
  const months = wholeMonths(ver);
  const extra = sumOf(months, 'ours_only');
  const none = (cov?.earnings_gaps || []);
  const noMoney = sumOf(none, 'bookings_before');
  const other = otherMissing(rows);
  const winDays = win ? win.sources.reduce((a, s) => a + missingDays(s), 0) : null;
  const names = (l, n = 2) => `${l.slice(0, n).join(', ')}${l.length > n ? `, ${fmt(l.length - n)} more` : ''}`;
  glance(AKB.tilesHost, bandTiles([
    { label: 'Missing trip days', value: fmt(miss.days), hero: true,
      sub: miss.by.length ? `${names(miss.by.map((x) => `${sourceLabel(x.source)} ${fmt(x.days)}`), 3)}; all history` : 'every source has every day' },
    ver && ver.agreement_pct != null
      ? { label: 'Uber trips we also hold', value: pct(ver.agreement_pct, 1), sub: `of ${fmt(ver.uber_rows)} in ${countOf(ver.measured_months, 'monthly report')}` }
      : { label: 'Uber trips we also hold', na: unread(ver) },
    months.length ? { label: 'Extra trips we hold', value: fmt(extra), sub: `${pct((100 * extra) / Math.max(1, sumOf(months, 'our_rows')), 1)} of ours, not on Uber’s report` }
      : { label: 'Extra trips we hold', na: unread(ver) },
    !cov ? { label: 'Bookings with no earnings statement', na: NOT_READ } : { label: 'Bookings with no earnings statement', value: fmt(noMoney),
      sub: none.length ? `${sourceLabel(none[0].platform)}, ${dateStr(none[0].trips_from)} to ${dateStr(before(none[0].earnings_from))}` : 'every booking is inside the statements’ dates' },
    !cov ? { label: 'Other missing days', na: NOT_READ } : { label: 'Other missing days', value: fmt(other.reduce((a, r) => a + r.days, 0)),
      sub: other.length ? names(other.map((r) => `${r.what} ${fmt(r.days)}`)) : 'positions, alerts and earnings are complete' },
    /* The dates by their own name. Both this tile and the charts said "the
       last 30 days" over This month, the page's own default: on 25 December
       the charts ran over 25 days (the review of 2026-12-25). */
    winDays == null ? { label: 'Missing trip days in these dates', na: 'the calendar for these dates could not be read' }
      : { label: 'Missing trip days in these dates', value: fmt(winDays), sub: windowLabel() },
    { label: 'Bookings and journeys stored', value: fmt(sumOf(c.sources, 'total_rows')), sub: `${countOf(c.sources.length, 'source')}; the tracker’s are journeys` },
  ]).tiles);
}
/* The day before: "to 5 Feb" for a statement record that starts on 6 Feb. */
const before = (day) => dubaiDay(new Date(Date.parse(`${iso(day)}T12:00:00+04:00`) - 864e5));

/* ── every data set, one row each ──────────────────────────────────────────
   Was a bar per data set, ranked by how many days it has: the length of a
   history, which tells nobody what to do. The latest day and the days since
   are what somebody acts on. */
function datasets(host, rows, cov) {
  host.innerHTML = '';
  if (!rows.length) { host.append(note('The record of what is held could not be read just now.')); return; }
  const sorted = [...rows].sort((a, b) => missingDays(b.cal) - missingDays(a.cal) || (+b.n || 0) - (+a.n || 0));
  host.append(tableFrom(sorted, [
    { label: 'Data set', key: 'what', render: (r) => (r.src ? `<a class="lnk" href="#src-${esc(r.src)}" data-src="${esc(r.src)}">${esc(r.what)}</a>` : esc(r.what)) },
    { label: 'From', key: 'from', render: (r) => dateStr(r.cal?.first_day || r.from) },
    { label: 'Latest', key: 'to', render: (r) => (r.to ? (r.day ? dateStr(r.to) : dtStr(r.to)) : '—') },
    { label: 'Days held', key: '_d', num: true, sortValue: (r) => +r.cal?.days_with_data || 0, render: (r) => (!r.cal ? '—' : r.cal.event_driven ? fmt(r.cal.days_with_data)
      : `${fmt(r.cal.days_with_data)} of ${fmt(r.cal.days_with_data + missingDays(r.cal))}`) },
    { label: 'Missing', key: '_m', num: true, sortValue: (r) => missingDays(r.cal), render: (r) => (!r.cal ? '—'
      : r.cal.event_driven ? '<span class="ent-off" title="entries arrive when money moves: a day with none is a quiet day">not a daily feed</span>'
        : missingDays(r.cal) ? `<b>${countOf(missingDays(r.cal), 'day')}</b>` : 'none') },
    { label: 'Nothing since', key: '_s', num: true, sortValue: (r) => +r.cal?.days_since_last || 0, render: (r) => (!r.cal || r.cal.event_driven ? '—' : +r.cal.days_since_last > 0
      ? pill(`${countOf(r.cal.days_since_last, 'day')}`, null, `the last one is ${dateStr(r.cal.last_day)}`) : '<span class="dim">up to date</span>') },
    { label: 'Longest gap', key: '_g', render: (r) => { const g = r.cal?.event_driven ? null : biggestGap(r.cal);
      return g ? `${dateStr(g.from)} → ${dateStr(g.to)}` : '—'; } },
  ], { sortable: true, sortId: 'covsets', cards: true }));
  /* The rows by day are on this page; which panel is a link away. */
  host.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[data-src]'); if (!a) return;
    e.preventDefault(); document.getElementById(`src-${a.dataset.src}`)?.scrollIntoView({ block: 'start' });
  });
  const p = el('p', 'cap');
  p.innerHTML = `Whether each source is still being read: <a class="lnk" href="${href('sources')}">Collection health</a>.`;
  host.append(p);
  /* Counted from the day roll-up since 2026-11-25 (src/coverage_rollup.js):
     the last 14 days are rebuilt every quarter hour, the days before only by
     the nightly pass, and each is said. */
  if (cov?.counts_as_of) {
    host.append(el('p', 'cap', `Counted ${dtStr(cov.counts_as_of)}${cov.older_counted_at ? `; days older than 14 at ${dtStr(cov.older_counted_at)}` : ''}.`));
  }
}

/* ── the window, one chart per source ──────────────────────────────────────
   All sources were added into one bar a day, where a source of four trips a day
   can die unseen under one of six hundred. */
function windowBySource(root, win, c) {
  const p = panel('Bookings stored on each day, by source', `${windowLabel()}. An outline is a day with nothing.`, 'cov-window');
  root.append(p.panel);
  if (!win || !win.sources) { p.body.append(note('The calendar for these dates could not be read, so the days cannot be drawn.')); return; }
  const held = new Map(win.sources.map((s) => [s.source, s]));
  const [from, to] = Array.isArray(win.window) ? win.window.map(iso)
    : [iso(win.from) || win.sources.map((s) => iso(s.first_day)).filter(Boolean).sort()[0], iso(win.to) || dubaiDay()];
  if (!from || !to) { p.body.append(note('No source wrote a dated row in these dates.')); return; }
  const g = el('div', 'grid g2'); p.body.append(g);
  c.sources.forEach((s) => {
    const by = new Map((held.get(s.source)?.days || []).map((d) => [iso(d.day), +d.rows || 0]));
    const series = [];
    for (let t = Date.parse(`${from}T12:00:00Z`); t <= Date.parse(`${to}T12:00:00Z`); t += 864e5) {
      const k = dubaiDay(new Date(t));
      if (k >= iso(s.first_day)) series.push({ d: k, rows: by.get(k) || 0, none: !by.has(k) });
    }
    const box = el('div'); g.append(box);
    box.append(el('h4', 'sub', esc(sourceLabel(s.source))));
    const b = el('div'); box.append(b);
    /* The outline of a day with nothing is today's too, until its first row:
       today is unfinished, not missing. */
    const dark = series.filter((r) => r.none && r.d !== dubaiDay()).length;
    if (!series.length) { b.append(note(`${sourceLabel(s.source)} starts after these dates.`)); return; }
    gapBars(b, series, { x: 'd', y: 'rows', label: `${unit(s.source)}s`, gapKey: 'none', gapLabel: 'nothing was collected',
      color: sourceToken(s.source) || '--mk-fill', onClick: (r) => { location.hash = href('day', r.d); } });
    if (!hides('BK') || series.some((r) => r.rows)) box.append(el('p', 'cap', `${countOf(series.reduce((a, r) => a + r.rows, 0), unit(s.source))}${dark ? '' : '; no day with none'}.`));
  });
  p.body.append(el('p', 'cap', 'A day with bookings is not proof that all of them came.'));
}

/* ── the only figure on this page that is not our own opinion of ourselves ──
   Everything else here counts rows in our tables, and has one blind spot it can
   never see past: a day we collected a TENTH of has rows on it, so it is not a
   gap. Trips per driver per day fell from 10.0 in February 2026 to 3.4 in
   March, by the same three quarters in both fleets at once, and the calendar
   called the year complete.

   So this panel is Uber's answer, not ours: a nightly job asks Uber for its own
   trip report over dates we already hold and compares Uber's trip ids against
   the ones we stored. */
function uberCheck(root, ver) {
  const { panel: vp, body } = panel('Checked against Uber’s own report', 'Uber’s trip report for dates we already hold, matched trip by trip', 'cov-uber');
  root.append(vp);
  const rows = (ver && ver.windows) || [];
  if (!rows.length) {
    body.append(note(ver?.failed ? 'The check against Uber could not be read just now. Load the page again.'
      : 'Nothing has been checked with Uber yet: the nightly check has not run.'));
    return;
  }
  const missN = +ver.trips_uber_has_that_we_never_stored || 0;
  const months = wholeMonths(ver);
  const tiles = el('div', 'kpis glance');
  tiles.innerHTML = kpiTiles(bandTiles([
    { label: 'Missing from our data', value: fmt(missN), sub: missN ? 'real trips absent from every figure' : 'nothing Uber lists is missing' },
    { label: 'Uber trips we also hold', ...(ver.agreement_pct == null ? { na: 'no whole month has been checked with Uber yet' }
      : { value: pct(ver.agreement_pct, 1), sub: `${fmt(ver.uber_rows)} on Uber’s side, ${fmt(ver.our_rows)} on ours` }) },
    { label: 'Filed under the other fleet', value: fmt(ver.trips_filed_under_the_other_fleet || 0), sub: 'held, but against the wrong fleet' },
    { label: 'Reports checked', value: fmt(ver.measured_windows), sub: [
      ver.past_retention_windows ? `${fmt(ver.past_retention_windows)} more are too old to ask` : null,
      ver.errored_windows ? `${fmt(ver.errored_windows)} could not be asked` : null].filter(Boolean).join('; ') || 'one per fleet and month, or week' },
    { label: 'Reports with a trip we miss', value: fmt(ver.disagreeing_windows), sub: 'of those checked' },
  ]).tiles.map((x) => ({ ...x, glance: true, hero: false })));
  body.append(tiles);
  monthTable(body, months);
  worstMonth(body, rows);
  body.append(readAs(ver));
  dots(body, rows);
  const rest = rows.filter((r) => r.error || r.kind === 'week');
  if (rest.length) {
    body.append(el('h4', 'sub', 'Checked by the week, or not answered'));
    body.append(el('p', 'cap', 'Inside the months above, so never added to them.'));
    foldRows(body, checkTable(rest, 'covweeks'), { shown: 6, total: rest.length, noun: 'report', key: 'cov-weeks' });
  }
}
/* One row per month and fleet, the months added up at the foot. */
function monthTable(body, months) {
  if (!months.length) { body.append(note('No whole month has been checked with Uber yet.')); return; }
  const by = new Map();
  months.forEach((r) => by.set(iso(r.window_from), [...(by.get(iso(r.window_from)) || []), r]));
  const list = [...by.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([k, rs]) => ({ k, window_from: k, rs,
    fleets: rs.map((r) => sourceLabel(r.fleet_id)), uber_rows: sumOf(rs, 'uber_rows'), our_rows: sumOf(rs, 'our_rows'), uber_only: sumOf(rs, 'uber_only'),
    ours_only: sumOf(rs, 'ours_only'), misfiled: sumOf(rs, 'misfiled'), checked: rs.map((r) => r.verified_at).sort().pop() }));
  const split = (r, k) => ` title="${esc(r.rs.map((x) => `${sourceLabel(x.fleet_id)} ${fmt(x[k])}`).join(', '))}"`;
  const cell = (k) => (r) => `<span${split(r, k)}>${fmt(r[k])}</span>`;
  body.append(tableFrom(list, [
    { label: 'Month', key: 'window_from', render: (r) => `${esc(monthOf(r))}${r.rs.length === 1 ? ` <span class="dim">${esc(r.fleets[0])} only</span>` : ''}` },
    { label: 'Uber says', key: 'uber_rows', num: true, render: cell('uber_rows') },
    { label: 'We hold', key: 'our_rows', num: true, render: cell('our_rows') },
    { label: 'Missing from our data', key: 'uber_only', num: true, render: (r) => (r.uber_only ? `<span class="cov-miss cov-miss-bad"${split(r, 'uber_only')}>▼ ${fmt(r.uber_only)} short</span>` : '0') },
    { label: 'Extra trips we hold', key: 'ours_only', num: true, render: cell('ours_only') },
    { label: 'Filed under the other fleet', key: 'misfiled', num: true, render: cell('misfiled') },
    { label: 'Checked', key: 'checked', render: (r) => dateStr(r.checked) },
  ], { sortable: true, sortId: 'covmonths', cards: true, foot: { label: `${countOf(list.length, 'month')}, both fleets`,
    uber_rows: fmt(sumOf(list, 'uber_rows')), our_rows: fmt(sumOf(list, 'our_rows')), uber_only: fmt(sumOf(list, 'uber_only')),
    ours_only: fmt(sumOf(list, 'ours_only')), misfiled: fmt(sumOf(list, 'misfiled')) } }));
}
const checkTable = (rows, id) => tableFrom(rows, [
  { label: 'Dates', key: 'window_from', render: (r) => `${dateStr(r.window_from)} → ${dateStr(r.window_to)}${r.kind === 'week' ? ` ${pill('week')}` : ''}` },
  { label: 'Fleet', key: 'fleet_id', render: (r) => esc(sourceLabel(r.fleet_id)) },
  { label: 'Uber says', key: 'uber_rows', num: true, render: (r) => (r.error ? '—' : fmt(r.uber_rows)) },
  { label: 'We hold', key: 'our_rows', num: true, render: (r) => (r.error ? '—' : fmt(r.our_rows)) },
  { label: 'Missing from our data', key: 'uber_only', num: true, render: (r) => (r.error ? '—' : fmt(r.uber_only)) },
  { label: 'Extra trips we hold', key: 'ours_only', num: true, render: (r) => (r.error || r.ours_only == null ? '—' : fmt(r.ours_only)) },
  { label: 'Checked', key: 'verified_at', render: (r) => dateStr(r.verified_at) },
  { label: 'Uber’s answer', key: 'error', absent: 'Uber answered every one of these', render: (r) => (r.past_retention ? 'Too old: Uber no longer serves it'
    : r.error ? `<span title="${esc(String(r.error).slice(0, 300))}">Refused</span>` : '<span class="dim">answered</span>') },
], { sortable: true, sortId: id, cards: true });
/* What a hundred percent does and does not mean, and how far back the other
   two Uber records go: a month whose trips are confirmed is read as "that month
   is verified", and for money and ratings that is false in two different ways. */
function readAs(ver) {
  const h = ver.horizons || {};
  const t = tableFrom([
    { k: 'Trips', v: 'Whether each trip Uber lists for the month is also in our data. The fare, times and car of the trip are not checked.' },
    { k: 'Money', v: h.money?.from_day ? `Held from ${dateStr(h.money.from_day)}. Uber serves about 192 days, so nothing earlier can be fetched.` : 'No Uber money is on record.' },
    { k: 'Ratings', v: h.rating?.from_day ? `Held from ${dateStr(h.rating.from_day)}, the day we first asked. Uber keeps no history of them.` : 'No rating is on record yet. Uber keeps no history of them.' },
  ], [{ label: 'What the check covers', key: 'k' }, { label: 'How far', key: 'v', render: (r) => `<span class="wrap">${esc(r.v)}</span>` }], { compact: true });
  t.classList?.add('cov-readas');
  return t;
}
/* The month with the most trips missing, and which days they fall on. Four
   dead days and thirty-one thin ones are the same shortfall and different
   causes: a range the backfill never landed, or a collection that was running
   and getting part of the answer. */
function worstMonth(body, rows) {
  const w = rows.filter((r) => !r.error && (+r.uber_only || 0) > 0).sort((a, b) => b.uber_only - a.uber_only)[0];
  if (!w) return;
  const bad = (w.days || []).filter((d) => (d.missing || 0) > 0).sort((a, b) => b.missing - a.missing);
  const dead = bad.filter((d) => !d.ours).length;
  const p = el('p', 'note err');
  p.innerHTML = `The most trips missing: ${esc(monthOf(w))}, ${esc(sourceLabel(w.fleet_id))}, ${fmt(w.uber_only)}. <a class="lnk" href="${href('settings')}">Uber still serves them: re-collect</a>.`;
  body.append(p);
  if (bad.length) {
    body.append(el('p', 'cap', `On ${countOf(bad.length, 'day')}: ${dead ? `${fmt(dead)} with nothing at all, ${fmt(bad.length - dead)} short` : 'all of them short, none empty'}.`));
    body.append(el('p', 'cap', `The worst day is ${dateStr(bad[0].day)}: Uber ${fmt(bad[0].uber)}, we hold ${fmt(bad[0].ours)}.`));
  }
}
/* Uber says against we hold, one point per report: on the line they agree. */
function dots(host, rows) {
  const pts = rows.filter((r) => !r.error && r.uber_rows != null && r.our_rows != null)
    .map((r) => ({ ...r, uber: +r.uber_rows, ours: +r.our_rows, lab: `${dateStr(r.window_from)} · ${sourceLabel(r.fleet_id)}` }));
  if (!pts.length) return;
  host.append(el('h4', 'sub', 'Uber says, against what we hold'));
  const b = el('div'); host.append(b);
  scatter(b, pts, { x: 'uber', y: 'ours', label: 'lab', xLabel: 'Uber says', yLabel: 'we hold',
    xFmt: (v) => fmt(v), yFmt: (v) => fmt(v), refLine: { slope: 1 } });
  host.append(el('p', 'cap', `${countOf(pts.length, 'report')}. Below the line, trips are missing; above it, we hold extra.`));
}
function extraTrips(root, ver) {
  const p = panel('Extra trips we hold', 'In our data, and not on Uber’s report for that month', 'cov-ours');
  root.append(p.panel);
  const ok = wholeMonths(ver).filter((r) => r.ours_only != null);
  if (!ok.length) { p.body.append(note(ver?.failed ? 'The check against Uber could not be read just now.' : 'No whole month has been checked with Uber yet, so nothing can be said either way.')); return; }
  const extra = ok.filter((r) => +r.ours_only > 0).sort((x, y) => y.ours_only - x.ours_only);
  if (!extra.length) { p.body.append(note(`In all ${countOf(ok.length, 'monthly report')}, every trip we hold is on Uber’s list.`)); return; }
  const b = el('div'); p.body.append(b);
  hbars(b, extra.slice(0, 12).map((r) => ({ label: `${monthOf(r)} · ${sourceLabel(r.fleet_id)}`, n: +r.ours_only })), { signed: false, color: '--mk-fill' });
  p.body.append(el('p', 'cap', `${fmt(sumOf(extra, 'ours_only'))} trips in ${fmt(extra.length)} of ${countOf(ok.length, 'monthly report')}${extra.length > 12 ? '; the twelve largest are drawn' : ''}.`));
  p.body.append(el('p', 'cap', 'Uber drops some trips from a report later, and does not say why.'));
}

/* ── the gap nobody can close ──────────────────────────────────────────────
   Uber's earnings API serves roughly the last six months and its trip feed a
   year or more, so part of the record has bookings, distance and drivers with
   no money attached and none that can ever be fetched. */
function noStatement(root, cov) {
  const gaps = cov?.earnings_gaps || [];
  if (!gaps.length) return;
  const { panel: mp, body } = panel('Bookings with no earnings statement', 'The work is on record; the provider no longer serves the money', 'cov-money');
  body.append(tableFrom(gaps, [
    { label: 'Channel', key: 'platform', render: (r) => sourceLabel(r.platform) },
    { label: 'Trips from', key: 'trips_from', render: (r) => dateStr(r.trips_from) },
    { label: 'Statements from', key: 'earnings_from', render: (r) => dateStr(r.earnings_from) },
    { label: 'Bookings before that', key: 'bookings_before', num: true, render: (r) => fmt(r.bookings_before) },
  ]));
  const g = gaps[0];
  body.append(el('p', 'note', `Revenue before ${dateStr(g.earnings_from)} does not rest on ${sourceLabel(g.platform)}’s statements.`));
  root.append(mp);
}

/* ── the distinction that changes what you do about a gap ──────────────────
   A gap in one source is a collection failure and the fix is to re-run the
   collector. The same gap in two independent providers, over the same days,
   resuming on the same day, is a fleet that was not operating. The two look
   identical on a per-source calendar. */
function quietTogether(root, c) {
  const shared = c.shared_silence || [];
  if (!shared.length) return;
  const { panel: sp, body } = panel('Days when several sources went quiet together', 'More likely the fleet did not work than that both failed', 'cov-shared');
  root.append(sp);
  body.append(tableFrom(shared, [
    { label: 'From', key: 'from', render: (r) => dateStr(r.from) },
    { label: 'To', key: 'to', render: (r) => dateStr(r.to) },
    { label: 'Days', key: 'days', num: true, render: (r) => fmt(r.days) },
    { label: 'Sources with nothing', key: 'sources', render: (r) => esc(andList((r.sources || []).map(sourceLabel))) },
  ]));
  body.append(el('p', 'cap', 'Also counted as missing days for each source, above.'));
}

/* ── one source, day by day ────────────────────────────────────────────────── */
/* Three states, and only one is worth chasing. An open gap is the days since
   the source's last row. */
const WHY_GONE = { asked_and_empty: 'The provider returned nothing', window_failed: 'The request failed', never_asked: 'Never requested' };
function oneSource(root, s) {
  const { panel: p, body } = panel(sourceLabel(s.source), `${countOf(s.total_rows, unit(s.source))} on ${countOf(s.days_with_data, 'day')}, ${dateStr(s.first_day)} to ${dateStr(s.last_day)}`);
  /* Collection health links to a source's own section here. */
  p.id = `src-${s.source}`;
  root.append(p);
  body.append(calendarOf(s));
  const gaps = [...(s.gaps || []), ...(s.open_gap ? [{ ...s.open_gap, open: true }] : [])];
  if (!gaps.length) { body.append(el('p', 'cap', 'No missing day, from its first day to yesterday.')); return; }
  body.append(tableFrom(gaps, [
    { label: 'Missing from', key: 'from', render: (g) => entity('day', iso(g.from), dateStr(g.from)) },
    { label: 'To', key: 'to', render: (g) => `${entity('day', iso(g.to), dateStr(g.to))}${g.open ? ' <span class="dim">still open</span>' : ''}` },
    { label: 'Days', key: 'days', num: true, render: (g) => fmt(g.days) },
    { label: 'Why missing', key: 'verdict', render: (g) => {
      const part = [g.days_answered ? `${fmt(g.days_answered)} returned nothing` : null, g.days_failed ? `${fmt(g.days_failed)} failed` : null,
        g.days_unrequested ? `${fmt(g.days_unrequested)} never requested` : null].filter(Boolean);
      return esc(WHY_GONE[g.verdict] || 'Not known') + (part.length > 1 ? ` <span class="dim">${esc(part.join(', '))}</span>` : '');
    } },
  ], { compact: true, sortable: true, cards: true, sortId: `gaps-${s.source}`, defaultSort: { key: 'days', dir: 'desc' },
    foot: { label: `${countOf(gaps.length, 'gap')}`, days: fmt(gaps.reduce((a, g) => a + (+g.days || 0), 0)) } }));
  const n = (v) => gaps.filter((g) => g.verdict === v).reduce((a, g) => a + (+g.days || 0), 0);
  if (n('window_failed')) {
    const l = el('p', 'cap');
    l.innerHTML = `${countOf(n('window_failed'), 'day')} can be fetched again: <a class="lnk" href="${href('settings')}">Settings</a>.`;
    body.append(l);
  }
  if (n('asked_and_empty')) body.append(el('p', 'cap', `${countOf(n('asked_and_empty'), 'day')} will not come back: the provider was asked and had nothing.`));
}
/* One cell per day between the first and last day this source wrote anything,
   one column per week, one row per weekday: in week columns an eighteen-day
   hole is a block nobody can miss. Shade is rows against that source's OWN
   median, because a tracker and a daily report share no absolute scale. */
function calendarOf(s) {
  const strip = el('div', 'cal');
  if (!s.first_day || !s.last_day) return strip;
  const seen = new Map(s.days.map((d) => [iso(d.day), d]));
  const lead = (new Date(Date.parse(s.first_day)).getUTCDay() + 6) % 7;
  for (let i = 0; i < lead; i++) strip.append(el('i', 'c void'));
  const end = s.open_gap?.to && s.open_gap.to > iso(s.last_day) ? s.open_gap.to : iso(s.last_day);
  for (let t = Date.parse(iso(s.first_day)); t <= Date.parse(end); t += 864e5) {
    const key = dubaiDay(new Date(t));
    const d = seen.get(key);
    /* Today is unfinished: drawn hatched, so a short day still being
       collected is not read as a thin one. */
    const cell = el('i', d ? (key === dubaiDay() ? 'c today' : 'c') : 'c gap');
    if (d) cell.style.opacity = String(0.22 + Math.min(1, d.rows / Math.max(1, s.median_rows_per_day * 1.5)) * 0.78);
    /* Every day opens its own page. display:contents, so the anchor does not
       become a grid item of its own and shift every cell after it. */
    const link = el('a', 'cal-day');
    link.href = href('day', key);
    link.title = cell.title = d ? `${dateStr(key)}: ${countOf(d.rows, unit(s.source))}, ${fmt(d.plates)} cars, ${fmt(d.drivers)} drivers` : `${dateStr(key)}: nothing collected`;
    link.append(cell); strip.append(link);
  }
  return strip;
}

/* Arrive at the source somebody came here to look at: `?days=365&at=src-fms`.
   The older `#coverage?days=365#src-fms` is still read, for a bookmark. Not a
   variable called `q`: that is the query helper imported above, and shadowing
   it here once blanked the page ("Cannot access 'q' before initialization"). */
function arrive() {
  const asked = new URLSearchParams((location.hash.split('?')[1] || '').split('#')[0]);
  const anchor = asked.get('at') || (location.hash.match(/#(src-[^?&#]+)$/) || [])[1];
  if (!anchor) return;
  requestAnimationFrame(() => {
    const target = document.getElementById(decodeURIComponent(anchor));
    if (target) target.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
}

function absence(root, c, cov, ver) {
  const gaps = cov?.earnings_gaps || [];
  const noMoney = sumOf(gaps, 'bookings_before');
  const rating = ver?.horizons?.rating?.from_day;
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'Bookings with no money', hl: noMoney > 0, fig: noMoney ? fmt(noMoney) : null, none: cov && hides('BK') ? 'Not shown to your role' : cov ? 'None' : 'Not read',
      why: cov && hides('BK') ? null : !cov ? 'The count of each data set could not be read just now.' : noMoney ? `${andList(gaps.map((g) => sourceLabel(g.platform)))} no longer ${gaps.length === 1 ? 'serves' : 'serve'} those statements: that money can never be fetched.`
        : 'Every booking on record falls inside the dates its provider still serves money for.' },
    { label: 'Ratings before we first asked', fig: null, none: 'Never held',
      why: rating ? `Uber keeps no history of a rating. Ours starts on ${dateStr(rating)}.`
        : ver?.failed ? 'Uber keeps no history of a rating. Our first day could not be read.' : 'Uber keeps no history of a rating, and none has been read yet.' },
    { label: 'A day that came half full', fig: null, none: 'Uber only',
      why: 'Only Uber sends a report to check against; elsewhere, half a day looks complete.' },
  ]);
  pageFoot({ colophon: ['the whole record', countOf(c.sources.length, 'source')] }, root);
}

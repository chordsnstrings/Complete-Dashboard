/* #unauthorized: the journeys that carried a passenger nobody booked.
   ──────────────────────────────────────────────────────────────────────────
   Moved out of app.js on 2026-12-25 and rewritten against the audit of
   2026-12-24 (thirteen issues). What the page got wrong, as measured on
   production that day:

     1. "Could not be verified: 115 — a revenue channel was unreadable at the
        time". Not one of the 115 has that reason. Their recorded reason is
        that the journey runs past the end of the tracker data. The page gave
        a reason that was not the true one, for a count it had right. The
        reasons now come from the server, one line each.
     2. The CABMAN pads sent nothing after 11 December, and the page said so in
        a table near the foot. The headline read as the whole fleet's figure.
     3. Three cars read "passenger" on more than 90 of 100 readings and their
        journeys were counted like any other. They still are — a figure is not
        moved on a suspicion — but the headline says how many of the trips
        rest on such a sensor, and each of those rows is marked.
     4. Ten tiles gave the same groups the statement under them gives. One
        statement that adds up replaced them: examined, less every group,
        leaves the unauthorized trips.
     5. A mean per day with no dates; the average is now said against the seven
        days before, with both numbers.

   The words are in ./unauthorized_words.js, shared with the full list, the
   driver page and the phone, so the four cannot come to differ again. The
   table of journeys is ./segments.js's, so there is one of it. */
import { empty, fmt, hbars, gapBars, barChart, scatter } from './charts.js';
import { el, esc, panel, loading, tableFrom, note, entity, money, verdict, foldRows, statement, countOf, plural, sourceLabel, sourceToken,
  timeStr, dayStr, dateStr, TZ, SEG_SOURCES, SEG_SOURCE_LABEL, glance, glanceBand, bandTiles, absenceBand, pageFoot } from './ui.js';
import { q, qAll, href, alive, currentGen, windowLabel } from './data.js';
import { answer } from './answers.js';
import { segmentTable, withAttribution } from './segments.js';
import { VERDICT, reasonCounts, placeText, lostRevenue, blindLine, stuckCars, inDoubt } from './unauthorized_words.js';
import { hides } from './access.js';
import { withheldSentence } from './access_model.js';

const dayKey = (v) => String(v ?? '').slice(0, 10);
const DAY = 864e5;
/* A seat pad needs this many readings before "it never says passenger" is a
   finding: 0 of 213 is one, 0 of 2 is two samples. */
const FIX_FLOOR = 20;
const linkN = (n, h) => `<a class="ent" href="${esc(h)}">${fmt(n)}</a>`;

/* "17 days (Nov 25 – Dec 11)": the count said once, then the first and the
   last day. "17 25 Nov 2026 – 11 Dec 2026" read as one long number. */
export const daysWithDates = (n, first, last) => (n == null ? null
  : `${countOf(n, 'day')}${first ? ` (${first === last ? dayStr(first) : `${dayStr(first)} – ${dayStr(last)}`})` : ''}`);

/* CABMAN'S SILENCE, for the headline. The last day a CABMAN pad recorded a
   journey, when that is two days or more before the end of the period: every
   CABMAN car after it is not measured, and "0 on those cars" would be a clean
   record nobody saw. Null when the pads are recording or the reader may not
   see the coverage. */
export function cabmanSilence(sum, daily) {
  const c = sum?.coverage?.by_source?.cabman;
  if (!c) return null;
  const end = dayKey((daily || []).at(-1)?.d);
  if (!c.last_day) return { since: null };
  if (!end || Date.parse(end) - Date.parse(dayKey(c.last_day)) < 2 * DAY) return null;
  return { since: dayKey(c.last_day) };
}

export async function renderUnauthorized(root) {
  const AKB = glanceBand(root, windowLabel());
  const wait = el('div', 'kpis'); AKB.tilesHost.append(wait);
  const st = panel('How every journey was classified', 'Every journey a seat sensor recorded, each counted once. The lines add up.', 'un-statement');
  root.append(st.panel);
  const trend = panel('Unauthorized trips by day', 'Click a day for its journeys. An outline is a day no seat sensor recorded.', 'un-days'); root.append(trend.panel);
  const veh = panel('Cars with unauthorized trips', 'Most trips first. Click a car to list its journeys.', 'un-cars'); root.append(veh.panel);
  const list = panel('The latest unauthorized trips', 'Click a row for the evidence', 'un-list'); root.append(list.panel);
  const by = panel('What each seat sensor recorded', 'Every record of every sensor, before a ride in two records is counted once', 'un-by-sensor'); root.append(by.panel);
  const health = panel('Seat sensor health', 'A sensor that never says “passenger”, or always does, makes the counts above wrong', 'un-health'); root.append(health.panel);
  [wait, st.body, trend.body, veh.body, list.body, by.body, health.body].forEach(loading);

  const gen = currentGen();
  /* The likely drivers are NOT awaited with the rest: on production they took
     29 to 32 seconds on a page that otherwise draws in five. The table draws
     at once with who had the car, and gains the driver when they land. */
  const attP = qAll('/api/unauthorized/attributed', { verdict: 'unauthorized', limit: 500 }).catch(() => null);
  const [sum, daily, byVeh, rowsAll, sensors] = await Promise.all([
    q('/api/unauthorized/summary'), q('/api/unauthorized/daily'), q('/api/unauthorized/by-vehicle'),
    q('/api/unauthorized/list', { verdict: 'unauthorized' }), q('/api/sensor-health'),
  ]);
  if (!alive(gen)) return;
  const t = sum.totals || {};
  const n = +t.unauthorized || 0;
  const examined = t.segments != null ? +t.segments : (sum.byVerdict || []).reduce((a, r) => a + (+r.n || 0), 0);
  const bad = stuckCars(sensors);
  const vehRows = (byVeh.rows || (Array.isArray(byVeh) ? byVeh : [])).filter((r) => +r.unauthorized > 0);
  /* The list holds every sensor's record; a ride is shown once here and on the
     full list. */
  const rows = rowsAll.filter((r) => r.counts_once !== false).map((r) => ({ ...r, sensor_in_doubt: inDoubt(r, bad) }));
  const S = readSensors(sensors);

  headline(AKB, { sum, t, n, examined, daily, sensors, S });
  wait.remove();
  answer(root, 'unauthorized', { sum, vehicles: byVeh.total ?? vehRows.length, stuck: S.read ? S.stuck : null, dead: S.read ? S.dead : null });

  drawStatement(st.body, sum, t, n, examined);
  coverageNote(st.panel, sum.coverage);
  drawDays(trend.body, daily);
  drawCars(veh.body, vehRows, byVeh, examined);

  /* ── the latest journeys ───────────────────────────────────────────────── */
  list.body.innerHTML = '';
  const tHost = el('div'); const tCap = el('p', 'cap'); list.body.append(tHost, tCap);
  const draw = (rs, opts = {}) => { tHost.innerHTML = '';
    foldRows(tHost, segmentTable(rs, { emptyMsg: 'No unauthorized trip in this period', ...opts }), { shown: 8, total: rows.length, noun: 'trip', key: 'unauth-seg' }); };
  draw(rows);
  const all = `<a class="lnk" href="${esc(href('segments'))}">The full list, with how sure we are of each driver</a>`;
  if (rows.length) {
    tCap.innerHTML = `The likely drivers are still loading. Until then this shows who had the car that day. ${all}`;
    attP.then((attRaw) => {
      if (!alive(gen)) return;
      const wa = withAttribution(rows, attRaw);
      if (wa.att) draw(wa.rows);
      tCap.innerHTML = wa.att ? all : `The likely drivers could not be loaded, so this shows only who had the car that day. ${all}`;
    });
  } else tCap.innerHTML = all;
  fourMarks(root, list.panel, rows, n);

  drawBySensor(by, sum);
  drawHealth(health.body, S, sensors);
  absences(root, { t, cov: sum.coverage, rows, daily, sum });
  pageFoot({ colophon: [windowLabel(), `${fmt(examined)} journeys examined`] }, root);
}

/* ── the headline ────────────────────────────────────────────────────────── */
function headline(AKB, { sum, t, n, examined, daily, sensors, S }) {
  const quiet = cabmanSilence(sum, daily);
  const down = String(document.documentElement.dataset.feedDown || '').split(' ').includes('cabman');
  const why = down ? 'the CABMAN feed is down' : 'CABMAN has recorded no journey since';
  const doubt = sensors?.in_doubt;
  const sub = [
    n && examined ? `That is out of ${countOf(examined, 'journey')} the seat sensors recorded, each counted once.` : '',
    quiet ? (quiet.since ? `CABMAN cars since ${dayStr(quiet.since)}: not measured, because ${why}.`
      : `CABMAN cars: not measured in this period, because ${down ? why : 'CABMAN recorded no journey in it'}.`) : '',
    doubt?.journeys && n ? `${fmt(doubt.journeys)} of them ${plural(doubt.journeys, 'is', 'are')} on ${countOf(doubt.cars, 'car')} `
      + 'whose seat sensor says “passenger” almost all the time. Check the sensor before you act on those trips.' : '',
  ].filter(Boolean).join(' ');
  const v = verdict(AKB.vHost, {
    claim: n ? `${countOf(n, 'journey')} carried a passenger with no booking`
      : examined ? 'Every journey we could judge had a booking' : 'No seat sensor recorded a journey in this period',
    tone: n ? 'bad' : null,
    sub: sub || (examined ? `${countOf(examined, 'journey')} ${plural(examined, 'was', 'were')} examined, each counted once.`
      : 'This is missing evidence. It does not mean that every journey was booked.'),
  });
  v.querySelector('.vdct-sub')?.setAttribute('data-fx', 'keep');

  /* The last seven days that carry seat data, against the seven before them,
     both numbers in words: "Mean a day 0.6" had no dates and no comparison. */
  const withData = (daily || []).filter((d) => !d.uncollected);
  const mean = (a) => (a.length ? a.reduce((x, d) => x + (+d.unauthorized || 0), 0) / a.length : null);
  const last = withData.slice(-7), prev = withData.slice(-14, -7);
  const m = mean(last), pm = prev.length === 7 ? mean(prev) : null;
  const span = last.length ? `${dayStr(last[0].d)} – ${dayStr(last.at(-1).d)}` : '';
  const lost = lostRevenue(sum.value, sum._withheld?.REV != null);
  glance(AKB.tilesHost, bandTiles([
    lost.aed == null ? { label: 'Estimated lost revenue', na: lost.basis, hero: true }
      : { label: 'Estimated lost revenue', value: money(lost.aed), sub: lost.basis, hero: true },
    /* The true reason, of three: "no distance was measured on these journeys"
       was said of a period that had no journeys (reviewed on an empty
       database, 2026-12-25). */
    t.unauth_km == null ? { label: 'Distance with passenger, no booking', na: n ? 'no distance was measured on these journeys'
      : examined ? 'there is no unauthorized trip in this period' : 'no seat sensor recorded a journey in this period' }
      : { label: 'Distance with passenger, no booking', value: `${fmt(+t.unauth_km)} km`, sub: 'under those trips' },
    m == null ? { label: 'Last 7 days', na: 'no day in this period has seat sensor data' }
      /* One day has no average, and "24 Dec – 24 Dec" is one date. */
      : last.length === 1 ? { label: 'Last day with data', value: fmt(m), sub: `${dayStr(last[0].d)}. Fewer than 7 earlier days to compare with` }
      : { label: `Last ${countOf(last.length, 'day')}`, value: `${fmt(m, 1)} a day`,
        sub: `${pm != null ? `previous 7 days: ${fmt(pm, 1)} a day` : 'fewer than 7 earlier days to compare with'}. Days with seat sensor data, ${span}` },
    /* Nothing was read, so nothing was judged: "0 faults" here was a clean
       record nobody had measured. */
    !S.read ? { label: 'Seat sensor faults', na: 'no seat reading was on record in this period' } : { label: 'Seat sensor faults', value: fmt(S.dead + S.stuck),
      sub: `${countOf(S.stuck, 'sensor')} that ${plural(S.stuck, 'says', 'say')} “passenger” almost always, ${fmt(S.dead)} that never ${plural(S.dead, 'does', 'do')}. See Seat sensor health below` },
  ]).tiles);
}

/* ── the statement: examined, less every group, leaves the trips ──────────
   The tiles counted 299 of 382 journeys once and the page never said where the
   rest were. Every group is here once, with a link to its list, and the last
   line is what is left. "Not judged" is one line per RECORDED reason, from
   the server's own counts. */
function drawStatement(host, sum, t, n, examined) {
  host.innerHTML = '';
  if (!examined) { empty(host, 'No seat sensor recorded a journey in this period'); return; }
  const V = (key) => +(t[key] || 0);
  const L = (v) => href('segments', 'verdict', v);
  /* The distance under each group stands in its note: 2,227 km of journeys
     nobody could judge, beside 154 km of unauthorized trips, is how a reader
     sees what the count leaves out. Measured kilometres only; a group with
     none says nothing about distance. */
  const kmOf = Object.fromEntries((sum.byVerdict || []).map((r) => [r.verdict, r.km]));
  const less = (key, label = VERDICT[key].label, count = V(key), means = `${VERDICT[key].means}${+kmOf[key] ? ` ${fmt(kmOf[key])} km.` : ''}`) => (count
    ? { label: `Less: ${label}`, html: linkN(count, L(key)), note: means } : null);
  const why = reasonCounts((sum.not_judged || []).map((r) => ({ verdict: 'unverifiable', ...r })));
  const said = why.reduce((a, r) => a + r.n, 0);
  const notJudged = V('unverifiable') ? [
    ...why.map((r) => less('unverifiable', `Not judged: ${r.why.charAt(0).toLowerCase()}${r.why.slice(1)}`, r.n, NOT_JUDGED[r.why] || '')),
    said < V('unverifiable') ? less('unverifiable', 'Not judged, no reason written down', V('unverifiable') - said, '') : null,
  ] : [];
  const lines = [
    { label: 'Journeys examined', html: linkN(examined, L('all')), note: 'Every journey with a passenger reading, a ride counted once', kind: 'sub' },
    less('authorized'), less('stationary'), less('partial'), ...notJudged, less('pending'), less('sensor_suspect'),
  ].filter(Boolean);
  /* What is left is COMPUTED by subtraction and checked against the count the
     server gave: if they ever differ, the line that is missing is named here
     rather than hidden in a total that does not add up. */
  const known = ['authorized', 'stationary', 'partial', 'unverifiable', 'pending', 'sensor_suspect'].reduce((a, k) => a + V(k), 0);
  const gap = examined - known - n;
  if (gap) lines.push({ label: 'Less: classified in a way this page does not know', value: fmt(gap), note: 'Tell the person who runs this system' });
  lines.push({ label: 'Unauthorized trips', html: linkN(n, href('segments')), note: VERDICT.unauthorized.means, kind: 'total' });
  host.append(statement(lines));
  const c = el('p', 'cap', esc(blindLine(t.low_confidence)));
  c.dataset.fx = 'keep';
  host.append(c);
}
const NOT_JUDGED = {
  'The journey runs past the end of the tracker data': 'We do not know how far it went, so it was not compared with the bookings.',
  'The tracker’s clock was wrong': 'Its times cannot be lined up with the bookings.',
  'Bookings from one platform had not arrived': 'A booking may exist that we had not collected.',
  'We do not read one of this fleet’s platform accounts': 'A booking may exist on it.',
  'FMS sent no end time': 'A journey with no end cannot be compared.',
  'FMS sent no usable distance': 'We cannot tell if the car travelled.',
};

function coverageNote(after, cov) {
  if (!cov || cov.complete || cov.days_in_window == null) return;
  const missing = cov.days_in_window - cov.days_with_data;
  /* "On 0 of the 25 days. On the other 25" is two sentences about one fact. */
  const w = note(!cov.days_with_data ? `No seat sensor recorded a journey on any day of this period, so nothing in its ${countOf(cov.days_in_window, 'day')} could be judged.`
    : `Seat sensors recorded journeys on ${fmt(cov.days_with_data)} of the ${countOf(cov.days_in_window, 'day')} in this period. `
    + `On the other ${fmt(missing)} nothing could be judged, so these counts are for the days with data.`, 'warn');
  w.dataset.fx = 'keep'; w.dataset.panel = 'un-coverage';
  after.after(w);
}

function drawDays(host, daily) {
  host.innerHTML = '';
  const box = el('div'); host.append(box);
  /* Its own axis: beside every journey examined, the unauthorized ones lie on
     the baseline. A day no sensor recorded is an outline, never a zero. */
  gapBars(box, daily, { x: 'd', y: 'unauthorized', color: '--mk-fill', label: 'unauthorized',
    gapLabel: 'no seat sensor recorded anything',
    onClick: (d) => { location.hash = href('segments', 'day', dayKey(d.d)); } });
}

function drawCars(host, vehRows, byVeh, examined) {
  host.innerHTML = '';
  if (!vehRows.length) { empty(host, examined ? 'No car has an unauthorized trip in this period' : 'No journey was examined in this period, so no car can be named'); return; }
  const box = el('div'); host.append(box);
  hbars(box, vehRows.slice(0, 12).map((r) => ({ label: `${r.plate} · ${r.drivers || 'no driver on record'}`, plate: r.plate, n: r.unauthorized, km: r.unauth_km })),
    { signed: false, color: '--mk-fill', shareOf: (d) => (d.km != null ? `${fmt(d.km)} km` : 'no distance'),
      onClick: (d) => { location.hash = href('segments', 'plate', d.plate); } });
  host.append(el('p', 'cap', `${byVeh.total > 12 ? `The 12 with the most, of ${fmt(byVeh.total)} cars.` : `${countOf(byVeh.total ?? vehRows.length, 'car')}.`} `
    + 'The names are the drivers who had the car on those days. That is not proof of who was driving.'));
}

/* ── four pictures of the trips on the list ──────────────────────────────── */
function fourMarks(root, after, rows, total) {
  const g1 = el('div', 'grid g2'); const g2 = el('div', 'grid g2');
  after.after(g1); g1.after(g2);
  if (total > rows.length) g1.before(el('p', 'cap', `The four panels below are drawn from the latest ${fmt(rows.length)} of the ${fmt(total)} trips.`));
  const near = panel('Platform of the nearest booking', 'The booking closest in time on the same car', 'un-near');
  const hours = panel('What time of day they happen', 'Trips by the hour they started, Dubai time', 'un-hours');
  const where = panel('Where they start', 'The area each trip started in', 'un-where');
  const size = panel('How long and how far', 'One dot for each trip', 'un-size');
  g1.append(near.panel, hours.panel); g2.append(where.panel, size.panel);
  if (!rows.length) { [near, hours, where, size].forEach((p) => p.body.append(note('No unauthorized trip in this period.'))); return; }
  const nb = new Map();
  rows.forEach((r) => { const k = r.nearest_platform || ''; nb.set(k, (nb.get(k) || 0) + 1); });
  const none = nb.get('') || 0; nb.delete('');
  const b1 = el('div'); near.body.append(b1);
  if (nb.size) hbars(b1, [...nb.entries()].sort((a, b) => b[1] - a[1]).map(([p, k]) => ({ label: sourceLabel(p), n: k, plat: p })),
    { signed: false, colorFor: (x) => sourceToken(x.plat) || '--mk-fill' });
  const gaps = rows.map((r) => r.nearest_gap_min).filter((x) => x != null).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  near.body.append(el('p', 'cap', (gaps.length ? `Half of them were within ${countOf(gaps[Math.floor(gaps.length / 2)], 'minute')} of a booking. ` : '')
    + (none ? `${countOf(none, 'trip')} had no booking near ${plural(none, 'it', 'them')} on that car.` : '')));
  const hb = el('div'); hours.body.append(hb);
  const byH = Array.from({ length: 24 }, () => 0);
  rows.forEach((r) => { if (!r.started_at) return; const h = +new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: TZ }).format(new Date(r.started_at)); if (Number.isFinite(h)) byH[h]++; });
  barChart(hb, byH.map((k, h) => ({ h: String(h).padStart(2, '0'), n: k })), { x: 'h', y: 'n', label: 'trips', color: '--mk-fill' });
  /* A table, with the count in its own column: beside a bar the count ran into
     the name of the place ("Al Barsha 9" is an area; it read as nine trips). */
  const areas = new Map(); let noArea = 0;
  rows.forEach((r) => { const a = placeText(r.start_place); if (a) areas.set(a, (areas.get(a) || 0) + 1); else noArea++; });
  if (areas.size) {
    const top = [...areas.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12).map(([area, k]) => ({ area, k }));
    where.body.append(tableFrom(top, [{ label: 'Area', key: 'area', render: (r) => esc(r.area) }, { label: 'Trips', key: 'k', num: true }], { compact: true }));
  }
  where.body.append(el('p', 'cap', [areas.size > 12 ? `The 12 with the most, of ${fmt(areas.size)} areas.` : '',
    noArea && hides('LOC') ? withheldSentence('LOC') : noArea ? `${countOf(noArea, 'trip')} started where no area has a name in our records.` : ''].filter(Boolean).join(' ')));
  const dots = rows.filter((r) => +r.duration_min > 0 && +r.distance_km > 0).map((r) => ({ ...r, duration_min: +r.duration_min, distance_km: +r.distance_km, lab: `${r.plate} ${timeStr(r.started_at)}` }));
  const sb = el('div'); size.body.append(sb);
  if (dots.length) scatter(sb, dots, { x: 'duration_min', y: 'distance_km', label: 'lab', xLabel: 'minutes', yLabel: 'km',
    xFmt: (v) => fmt(v), yFmt: (v) => fmt(v), onClick: (r) => { location.hash = href('segment', r.plate, r.started_at, r.source ? { source: r.source } : null); } });
  else sb.append(note('No trip has both a time and a distance.'));
}

/* ── what each sensor recorded ─────────────────────────────────────────────
   The counts above take a ride once; these take every record. Without the
   sentence under the table a reader who adds the three rows gets more than the
   headline and has no way to find out why. */
function drawBySensor(p, sum) {
  p.body.innerHTML = '';
  if (!sum.by_source) { p.panel.remove(); return; }
  const src = SEG_SOURCES.map((s) => ({ source: s, ...(sum.by_source[s] || {}) }));
  const none = (r) => `<span class="ent-off" title="${esc(r.absent || 'no record from this sensor')}">no record</span>`;
  const cell = (f, unit = '') => (r) => (r[f] == null ? none(r) : `${fmt(r[f])}${unit}`);
  p.body.append(tableFrom(src, [
    { label: 'Seat sensor', key: 'source', render: (r) => esc(r.label || SEG_SOURCE_LABEL[r.source]) },
    { label: 'Days with data', key: 'days_with_data', num: true, render: (r) => (r.days_with_data == null ? none(r) : esc(daysWithDates(r.days_with_data, r.first_day, r.last_day))) },
    { label: 'Cars', key: 'plates', num: true, render: cell('plates') },
    { label: 'Records', key: 'segments', num: true, render: (r) => (r.segments ? fmt(r.segments) : none(r)) },
    { label: 'Matched to a booking', key: 'authorized', num: true, render: cell('authorized') },
    { label: 'Unauthorized trips', key: 'unauthorized', num: true, render: cell('unauthorized') },
    { label: 'Their distance', key: 'unauth_km', num: true, render: (r) => (r.unauthorized == null ? none(r) : r.unauth_km == null
      ? '<span class="ent-off" title="no distance was measured on these journeys">—</span>' : `${fmt(r.unauth_km)} km`) },
  ], { compact: true, cards: true }));
  const c = el('p', 'cap', 'FMS live and FMS trip are two records of the same FMS device, so one ride is often in both. '
    + 'That is why the rows add up to more than the counts above. CABMAN and FMS live keep no history: a day they were not read is lost.');
  p.body.append(c);
}

/* ── the sensors themselves ──────────────────────────────────────────────── */
function readSensors(sensors) {
  const rows = sensors?.rows || (Array.isArray(sensors) ? sensors : []);
  const cab = rows.filter((r) => !r.source || r.source === 'cabman').map((s) => ({ ...s,
    pct: s.total_fixes ? +(s.occupied_fixes / s.total_fixes * 100).toFixed(1) : null,
    /* The server names the state; a row from before it did is judged by the
       same rule here. */
    state: s.state || (s.occupied_fixes > 0 ? 'ok' : s.total_fixes >= FIX_FLOOR ? 'never triggers' : 'too few fixes to judge') }));
  const live = rows.filter((r) => r.source === 'fms_live').map((s) => ({ ...s, pct: s.counted_fixes ? +(s.occupied_fixes / s.counted_fixes * 100).toFixed(1) : null }));
  const trip = rows.filter((r) => r.source === 'fms_trip');
  const isStuck = (r) => r.state === 'always reads a passenger';
  const dead = cab.filter((r) => r.state === 'never triggers').length + live.filter((r) => r.dead).length + trip.filter((r) => r.dead).length;
  return { cab, live, trip, dead, stuck: [...cab, ...live].filter(isStuck).length, read: cab.length + live.length + trip.length };
}
/* The state in words. "ok" is said as what it means, and the two faults are
   told apart: one invents passengers and the other hides them. */
const STATE = {
  ok: ['Works', null],
  suspect: ['Some readings not plausible', 'warn'],
  'always reads a passenger': ['In doubt: almost always “passenger”', 'warn'],
  'never triggers': ['Fault: never says “passenger”', 'warn'],
  'never reports a passenger': ['Fault: never says “passenger”', 'warn'],
  'no journey seat count': ['Fault: trips with no seat count', 'warn'],
  'too few fixes to judge': ['Too few readings to judge', 'dim'],
  'no bookings to judge against': ['No booking to judge it by', 'dim'],
};
const stateCell = (r) => { const [w, tone] = STATE[r.state] || [r.state || 'not stated', 'dim'];
  return `<span class="tag${tone ? ` ${tone}` : ''}" title="${esc(r.state === 'suspect' ? `${countOf(r.sensor_suspect_segments, 'journey')} left out as not plausible`
  : r.occupied_fixes != null ? `${fmt(r.occupied_fixes)} of ${countOf(r.counted_fixes ?? r.total_fixes, 'reading')} say “passenger”` : '')}">${esc(w)}</span>`; };
const doubtLast = (r) => (r.unauthorized ? linkN(r.unauthorized, href('segments', 'plate', r.plate)) : '<span class="ent-off">—</span>');

function drawHealth(host, S, sensors) {
  host.innerHTML = '';
  const pct = sensors?.in_doubt?.pct;
  const part = (title, rule, rows, cols, id, total) => {
    host.append(el('h4', 'sub', esc(title)));
    const c = el('p', 'cap', esc(rule)); host.append(c);
    if (!rows.length) { host.append(note('No car had one in this period.')); return; }
    const t = tableFrom(rows, [
      { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      { label: 'Seat sensor', key: 'state', render: stateCell },
      ...cols,
    ], { compact: true, sortable: true, sortId: `sensors-${id}`, capped: total > rows.length ? `all ${fmt(total)} cars` : null });
    foldRows(host, t, { shown: 10, total: rows.length, noun: 'car', key: `sensors-${id}` });
    if (total > rows.length) host.append(el('p', 'cap', `${fmt(rows.length)} of ${fmt(total)} cars: the faults first, then the readings furthest from normal.`));
  };
  const share = { label: '“Passenger”', key: 'pct', num: true, render: (r) => (r.pct == null ? '<span class="ent-off" title="no reading in this period">—</span>' : `${fmt(r.pct, 1)}%`) };
  /* Only on the table that has one: a column empty in every row says nothing. */
  const rest = (list) => (list.some((r) => r.unauthorized) ? [{ label: 'Trips resting on it', key: 'unauthorized', num: true, render: doubtLast }] : []);
  const doubtful = pct == null ? '' : ` In doubt when more than ${fmt(pct)}% of them say “passenger”.`;
  part('CABMAN seat pad', `A fault when at least ${FIX_FLOOR} readings came in and none says “passenger”.${doubtful}`, S.cab, [
    share, { label: 'Readings', key: 'total_fixes', num: true }, { label: 'That say “passenger”', key: 'occupied_fixes', num: true }, ...rest(S.cab)], 'cabman',
  sensors?.by_source?.cabman?.total ?? S.cab.length);
  if (!sensors?.by_source) return;
  part('FMS live seat count', `A fault when the car had bookings and no reading says “passenger”.${doubtful}`, S.live, [
    share, { label: 'Readings', key: 'counted_fixes', num: true }, { label: 'That say “passenger”', key: 'occupied_fixes', num: true },
    { label: 'Bookings', key: 'bookings', num: true }, ...rest(S.live)], 'live', sensors.by_source.fms_live?.total ?? S.live.length);
  part('FMS trip seat count', 'A fault when the car had bookings and FMS wrote no trip with a seat count.', S.trip, [
    { label: 'Trips with a seat count', key: 'journeys', num: true }, { label: 'Live readings', key: 'live_fixes', num: true },
    { label: 'Bookings', key: 'bookings', num: true }], 'trip', sensors.by_source.fms_trip?.total ?? S.trip.length);
  if (pct != null) {
    const c = el('p', 'cap'); c.dataset.fx = 'keep';
    c.innerHTML = `The ${fmt(pct)}% is a setting: <a class="lnk" href="${esc(href('to-review', 'setup'))}">Places and rules</a>. A trip that rests only on a sensor in doubt is marked on the lists and opens no case. It stays in the counts above.`;
    host.append(c);
  }
}

function absences(root, { t, cov, rows, daily, sum }) {
  const dark = cov && cov.days_in_window != null && cov.days_with_data != null ? cov.days_in_window - cov.days_with_data : null;
  const noDriver = rows.filter((r) => !r.drivers || (Array.isArray(r.drivers) && !r.drivers.length)).length;
  const quiet = cabmanSilence(sum, daily);
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    quiet ? { label: 'What the CABMAN cars did', hl: true, fig: null, none: quiet.since ? `Not measured since ${dateStr(quiet.since)}` : 'Not measured',
      why: `CABMAN recorded no journey ${quiet.since ? 'after that day' : 'in this period'}. A car with only a CABMAN sensor has no evidence either way.` } : null,
    { label: 'Days with no seat sensor data', fig: dark ? `${fmt(dark)} of ${fmt(cov.days_in_window)}` : null, none: dark === 0 ? 'None' : 'Not stated',
      why: dark ? 'No seat sensor recorded a journey on these days, so nothing on them could be judged.'
        : dark === 0 ? 'A seat sensor recorded a journey on every day of this period.' : 'The service did not say which days it covers.' },
    /* No trip, no line: "for every trip listed here" was said over an empty list. */
    !rows.length ? null : { label: 'Trips with no driver on record', fig: noDriver ? `${fmt(noDriver)} of ${fmt(rows.length)}` : null, none: 'None',
      why: noDriver ? 'No booking names who had the car that day.' : 'For every trip listed here, a booking names who had the car that day.' },
    { label: 'Why the car carried somebody', fig: null, none: 'Not recorded', why: 'The sensors record that a seat was taken, not who sat in it or why.' },
  ].filter(Boolean));
}

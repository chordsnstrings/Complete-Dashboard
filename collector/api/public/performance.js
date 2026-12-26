/* Week on week: what the fleet and each driver did in one week, against the
   week before and against that driver's own normal.
   ──────────────────────────────────────────────────────────────────────────
   Two questions an operator asks before they know whose page to open:

     who is doing the most work, and who brings in the most from it —
     asked separately, because a single blended score answers neither;

     and which people are doing something DIFFERENT from what they usually do,
     which is not the same list as the top and the bottom of either column. A
     driver in the middle who has quietly halved is the row somebody must see.

   ── WHAT THE AUDIT OF 2026-12-24 FOUND, AND WHAT EACH LINE HERE ANSWERS ──
     · "Jobs 12 · Expected 41 · Difference −56": three numbers in one row that
       do not reconcile. Now this week − their normal = gap, and the gap is
       the part from the days worked plus the part from the pace. The server
       makes the whole trips add up (api/performance_routes.js wholeGap).
     · "The bar 3.5σ", "4.5σ": notation nobody here reads. The page says how
       rarely chance alone would do it, coarsely, because the spread behind it
       comes from four earlier weeks (sql: onceIn).
     · The revenue table's "vs usual" was the TRIPS difference beside AED. It
       is now their Gross Revenue against their own normal, in AED.
     · "Gross revenue ▼ −121,797.98" with nothing to say whether the work fell
       or the data was late. "Is the week fully collected" answers it per
       channel, by the rule the Month target page uses, and the hours drivers
       were online stand beside the fall.
     · The toolbar offered "Last 30 days" over a page with its own weeks. The
       page is on NO_FILTER (data.js) and names its week in the first line.

   Jobs is Trips completed here, as everywhere. Bookings also counts the ones
   nobody rode. */
import { gapBars, dec, scatter } from './charts.js';
import { el, esc, panel, loading, tableFrom, note, tabBar, money, fmt, dateStr, plural, countOf,
  glance, glanceBand, bandTiles, absenceBand, pageFoot, delta, foldRows, pct } from './ui.js';
import { api, state, href } from './data.js';
import { dayMonth } from './tz.js';
import { weekName } from './pagemeta.js';
import { answer } from './answers.js';
import { T, DEF } from './terms.js';

const absent = (why) => `<span class="dim" title="${esc(why)}">—</span>`;
const r2 = (v) => Math.round(v * 100) / 100;
const sum = (rows, f) => rows.reduce((a, r) => a + (Number(f(r)) || 0), 0);
const signed = (v, d = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const ordinal = (n) => {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return '';
  const t = v % 100;
  return `${v}${t >= 11 && t <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][v % 10] || 'th'}`;
};

/* What a period is called: {text, span}. "Week 51: 14–20 Dec 2026" and
   "14–20 Dec 2026"; a month is its own name in both. */
export function periodName(iso, grain) {
  if (grain === 'month') { const m = new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); return { text: m, span: m }; }
  const w = weekName(iso);
  return w ? { text: w.text, span: w.span } : { text: dateStr(iso), span: dateStr(iso) };
}
/* Short, for a chip and a column: "14–20 Dec", "Nov 2026". */
const periodShort = (iso, grain) => (grain === 'month' ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('Sept', 'Sep')
  : periodName(iso, grain).span.replace(/ \d{4}$/, ''));

/** How rarely chance alone does this, in words. Coarse on purpose: the spread
    behind it is four earlier periods, so "once in 147,000 weeks" would be a
    figure nobody measured. */
export function rarity(onceIn, grain) {
  if (onceIn == null) return null;
  if (onceIn >= 1000) return `rarer than 1 ${grain} in 1,000`;
  const p = 10 ** Math.floor(Math.log10(onceIn));
  return `about 1 ${grain} in ${fmt(Math.max(1, Math.round(onceIn / p) * p))}`;
}

/** The two halves of the headline: who is outside their own normal range. */
export function movedPhrase(d) {
  if (!d.movement?.tested) return null;
  const up = d.movers.filter((m) => m.direction === 'up').length, down = d.movers.length - up;
  if (!d.movers.length) return 'Nobody is outside their normal range.';
  const is = (n) => (n === 1 ? 'is' : 'are');
  if (!up) return `${countOf(down, 'driver')} ${is(down)} well below their normal; none is above.`;
  if (!down) return `${countOf(up, 'driver')} ${is(up)} well above their normal; none is below.`;
  return `${countOf(down, 'driver')} ${is(down)} well below their normal and ${fmt(up)} ${is(up)} well above.`;
}

const driverCell = (r, to, rank = null) => (rank == null ? '' : `<span class="rkw"><span class="rk">${fmt(rank)}</span><span class="who">`)
  + (r.driver_ext_id
    /* `to` is the Record tab, not the Overview: the reader has just read a row
       about somebody's week, and that tab is the same weeks for them alone.
       Each column spells the address out (test/interlinking.test.mjs). */
    ? `<a class="ent" href="${to}">${esc(r.driver_name || r.driver_ext_id)}</a>`
    : `<span class="ent-off">${esc(r.driver_name || '—')}</span>`)
  + (rank == null ? '' : '</span></span>');

/* ── who is outside their normal range ──────────────────────────────────── */
function moversPanel(host, d) {
  const L = d.grain;
  host.innerHTML = '';
  if (!d.period_complete) { host.append(el('p', 'cap', `This ${L} has not finished, so nobody is compared with their normal yet.`)); return; }
  if (!d.movement.tested) { host.append(el('p', 'cap', `Nobody has two earlier ${L}s on record, so there is no normal to compare with.`)); return; }
  const part = (v, now, then, unit) => `${signed(v)}<span class="csub">${esc(`${dec(now, 1)} ${unit}, normally ${dec(then, 1)}`)}</span>`;
  const cols = [
    { label: 'Driver', key: 'driver_name', render: (r) => driverCell(r, href('driver', r.driver_ext_id, 'record')) },
    { label: `Trips this ${L}`, key: '_now', num: true, render: (r) => fmt(r.gap.now) },
    { label: 'Their normal', key: '_normal', num: true, render: (r) => fmt(r.gap.normal) },
    /* A sign and an arrow, never the arrow's color alone. */
    { label: 'Gap', key: '_gap', num: true, render: (r) => delta(r.gap.total, { d: 0 }) },
    { label: 'From the days worked', key: '_days', num: true, render: (r) => part(r.gap.days, r.split.days_now, r.split.days_then, 'days') },
    { label: 'From trips per day', key: '_pace', num: true, render: (r) => part(r.gap.pace, r.split.rate_now, r.split.rate_then, 'a day') },
    { label: 'How unusual', key: '_z', render: (r) => `${esc(rarity(r.once_in, L) || 'not measured')}<span class="csub">${esc(`${fmt(r.gap.now)} trips; ${fmt(r.expected)} expected for ${countOf(r.split.days_now, 'day')} worked, after the whole fleet’s change this ${L}`)}</span>` },
  ];
  const half = (dir, title, none) => {
    const rows = d.movers.filter((m) => m.direction === dir && m.gap)
      .map((m) => ({ ...m, _now: m.gap.now, _normal: m.gap.normal, _gap: m.gap.total, _days: m.gap.days, _pace: m.gap.pace, _z: -Math.abs(m.z) }));
    const p = el('div', 'pcol');
    p.append(el('h4', null, title));
    /* An empty half is a finding, not "no data for this range". */
    if (!rows.length) p.append(el('p', 'cap', none));
    else p.append(tableFrom(rows, cols, { compact: true, sortable: rows.length > 1, sortId: `perf-${dir}`,
      ...(rows.length > 1 ? { foot: { label: countOf(rows.length, 'driver'), _now: fmt(sum(rows, (r) => r._now)), _normal: fmt(sum(rows, (r) => r._normal)), _gap: signed(sum(rows, (r) => r._gap)), _days: signed(sum(rows, (r) => r._days)), _pace: signed(sum(rows, (r) => r._pace)) } } : {}) }));
    return p;
  };
  host.append(half('down', 'Below their normal', `Nobody is below their normal range this ${L}.`),
    half('up', 'Above their normal', `Nobody is above their normal range this ${L}.`));
  /* The legend in the open: three short lines, where a closed list of six
     notes stood. */
  host.append(el('p', 'cap', `Their normal is their own average over up to four ${L}s before.`),
    el('p', 'cap', 'Unusual allows for the days they worked and for how the whole fleet moved.'),
    ...(d.movement.once_in ? [el('p', 'cap', `Named only when chance alone does it less than once in ${fmt(d.movement.once_in)} ${L}s.`)] : []),
    el('p', 'cap', esc(d.movement.why)));
}

/* ── one ranking, twice, on two different bases ─────────────────────────── */
const vsTrips = (r, L) => {
  if (!r.gap) return `<span class="dim">${esc(r.no_verdict || 'no normal yet')}</span>`;
  return r.changed ? `${delta(r.gap.total, { d: 0 })}<span class="csub">unusual</span>`
    : `${signed(r.gap.total)}<span class="csub">normal range</span>`;
};
function rankTable(host, rows, basis, d) {
  const L = d.grain, onValue = basis === 'value';
  host.innerHTML = '';
  const noNormal = d.period_complete ? `nobody here has a normal to compare with yet` : `this ${L} has not finished`;
  const usable = onValue ? rows.filter((r) => r.value_rankable) : rows;
  if (!usable.length) {
    host.append(note(onValue ? 'No driver has a fare on enough of their completed trips to be ranked on Gross Revenue. The fares have not arrived; the trips ranking is not affected.'
      : `No driver accepted a booking in this ${L}.`));
    return;
  }
  const sorted = usable.map((r) => ({ ...r, _gap: r.gap?.total ?? null, _done: r.rates?.completion?.pct ?? null, _other: (onValue ? r.jobs_position : r.value_position)?.rank ?? null }))
    .sort((a, b) => (onValue ? (b.value || 0) - (a.value || 0) : b.completed - a.completed));
  const cols = [
    /* The rank rides inside the name: the first column is the pinned one, and
       a pinned rank would scroll the name away (test/pinned_identity). It is
       the server's rank, never the row's index, so sorting keeps it. */
    { label: 'Driver', key: 'driver_name', render: (r) => driverCell(r, href('driver', r.driver_ext_id, 'record'), (onValue ? r.value_position : r.jobs_position)?.rank) },
    ...(onValue ? [
      { label: `${T.GROSS_REVENUE} (AED)`, key: 'value', num: true, render: (r) => dec(r.value, 2) },
      { label: `${T.GROSS_REVENUE} per trip (AED)`, key: 'value_per_job', num: true, render: (r) => (r.value_per_job == null ? absent('no completed trip carries a fare') : dec(r.value_per_job, 2)) },
      { label: 'Trips completed', key: 'completed', num: true, render: (r) => fmt(r.completed) },
      { label: 'Rank on trips', key: '_other', num: true, render: (r) => (r.jobs_position ? ordinal(r.jobs_position.rank) : absent('not ranked')) },
      { label: 'Their normal (AED)', key: 'value_normal', num: true, absent: noNormal, render: (r) => (r.value_normal == null ? absent(r.value_gap_absent || r.no_verdict || 'no normal yet') : dec(r.value_normal, 2)) },
      { label: `${T.GROSS_REVENUE} vs normal (AED)`, key: 'value_gap', num: true, absent: noNormal,
        render: (r) => (r.value_gap == null ? `<span class="dim">${esc(r.value_gap_absent || r.no_verdict || 'no normal yet')}</span>` : signed(r.value_gap, 2)) },
    ] : [
      { label: 'Trips completed', key: 'completed', num: true, render: (r) => fmt(r.completed) },
      { label: 'Trips per day worked', key: 'intensity', num: true, render: (r) => (r.intensity == null ? absent('no day worked') : dec(r.intensity, 1)) },
      { label: 'Completion rate', key: '_done', num: true, render: (r) => (r._done == null ? absent(r.rates?.absent || 'not measured') : pct(r._done)) },
      { label: `Rank on ${T.GROSS_REVENUE}`, key: '_other', num: true,
        render: (r) => (r.value_position ? ordinal(r.value_position.rank) : `<span class="dim" title="${esc(r.value_absent || '')}">not ranked</span>`), absent: 'no driver has a fare on enough of their completed trips' },
      { label: 'Trips vs their normal', key: '_gap', num: true, absent: noNormal, render: (r) => vsTrips(r, L) },
    ]),
  ];
  const done = sum(usable, (r) => r.completed), days = sum(usable, (r) => r.active_days), acc = sum(usable, (r) => r.accepted);
  const withGap = usable.filter((r) => r.gap), withMoney = usable.filter((r) => r.value_gap != null);
  const foot = onValue ? { label: `${countOf(usable.length, 'driver')}`, value: dec(d.summary.value, 2), value_per_job: d.summary.value_trips ? dec(d.summary.value / d.summary.value_trips, 2) : '', completed: fmt(done),
    value_normal: withMoney.length ? dec(sum(withMoney, (r) => r.value_normal), 2) : '', value_gap: withMoney.length ? `${signed(r2(sum(withMoney, (r) => r.value_gap)), 2)}<span class="csub">${countOf(withMoney.length, 'driver')} with a normal</span>` : '' }
    : { label: `${countOf(usable.length, 'driver')}`, completed: fmt(done), intensity: days ? dec(done / days, 1) : '', _done: acc ? pct(done / acc * 100) : '',
      _gap: withGap.length ? `${signed(sum(withGap, (r) => r.gap.total))}<span class="csub">${countOf(withGap.length, 'driver')} with a normal</span>` : '' };
  foldRows(host, tableFrom(sorted, cols, { compact: true, sortable: true, sortId: onValue ? 'pv' : 'pj', foot }), { shown: 15, total: sorted.length, noun: 'driver', key: onValue ? 'pv' : 'pj' });
  if (onValue && usable.length < rows.length) host.append(el('p', 'cap', `${countOf(rows.length - usable.length, 'driver')} not ranked here: under ${Math.round(d.value_coverage_min * 100)}% of their trips carry a fare.`));
}

/* ── is the period fully collected ──────────────────────────────────────── */
/** The rows of the panel: each channel, the fares, and the hours drivers were
    online. `hours` is {now, before} from /api/online/hours/range, each
    {h} or {why}; null while it loads. */
export function collectedRows(d, hours = null) {
  const c = d.collected, b = d.collected_before;
  if (!c) return [];
  const day = (x) => dateStr(`${x}T12:00:00`);
  const named = new Map([...(b?.channels || []), ...c.channels].map((x) => [x.name, x]));
  const cell = (side, name) => {
    if (!side) return { why: `no earlier ${d.grain} is on record` };
    const ch = side.channels.find((x) => x.name === name);
    if (!ch) return { why: 'this platform was not collecting then' };
    if (!side.days) return { why: 'no day of it has ended yet' };
    return ch.missing.length ? { text: `No: ${ch.missing.length > 3 ? countOf(ch.missing.length, 'day') : ch.missing.map(day).join(', ')} missing`, bad: true }
      : { text: side.days === 1 ? 'Yes, 1 day' : `Yes, all ${fmt(side.days)} days` };
  };
  const fares = (s) => (!s ? { why: `no earlier ${d.grain} is on record` } : s.priced_pct == null ? { why: 'no trip in it yet' } : { text: `${dec(s.priced_pct, 1)}%`, bad: s.priced_pct < 99 });
  const rows = [...named.keys()].sort().map((name) => ({ what: name.replace(' · ', ', '), now: cell(c, name), before: cell(b, name) }));
  rows.push({ what: 'Trips that carry a fare', now: fares(c), before: fares(b) });
  const h = (x) => (hours == null ? { text: 'reading…' } : x?.h != null ? { text: `${fmt(x.h)} h` } : { why: x?.why || 'not measured' });
  rows.push({ what: 'Hours drivers were online (Uber)', now: h(hours?.now), before: h(hours?.before), hours: true });
  return rows;
}
/** One line: is it, and if not, what is missing. */
export function collectedLine(c, grain, running = false) {
  if (!c) return null;
  if (c.complete == null) return c.days ? `Whether this ${grain} is fully collected is not known: no platform’s collection is on record.` : `No day of this ${grain} has ended yet.`;
  /* A running week answers for the days that have ended, and says so: "Yes,
     all 4 days" under a week of seven read as a finished week. */
  if (c.complete && running) return `Yes, so far: every platform delivered the ${c.days === 1 ? 'one day' : `${fmt(c.days)} days`} that ended, and the fares are in.`;
  if (c.complete) return `Yes. Every platform delivered ${c.days === 1 ? 'the day' : `all ${fmt(c.days)} days`}, and the fares are in.`;
  const late = c.channels.filter((x) => x.missing.length).map((x) => x.name.replace(' · ', ', '));
  const what = [late.length ? `${late.join(' and ')} ${late.length === 1 ? 'has' : 'have'} not delivered every day` : null,
    c.priced_pct != null && c.priced_pct < 99 ? `${dec(c.priced_pct, 1)}% of trips carry a fare` : null].filter(Boolean);
  return `No: ${fmt(c.days - c.settled)} of ${countOf(c.days, 'day')} can still change${what.length ? `. ${what.join('; ')}` : ''}.`;
}
/* A side's hours, only when every day of it is on the timeline: a week with a
   day missing is not a week with fewer hours. */
export function hoursOf(days, from, to) {
  const own = (days || []).filter((x) => x.day >= from && x.day <= to);
  if (!own.length) return { why: 'the timeline was not read' };
  const gap = own.filter((x) => x.total_h == null || !x.complete);
  if (gap.length) return { why: `Uber’s timeline is missing ${countOf(gap.length, 'day')} of it${gap[0].absent_why ? `: ${gap[0].absent_why}` : ''}` };
  return { h: Math.round(sum(own, (x) => x.total_h) * 10) / 10 };
}
function drawCollected(host, d, hours) {
  host.innerHTML = '';
  const L = d.grain;
  if (!d.collected) { host.append(note(`Whether this ${L} is fully collected could not be read${d.collected_absent ? `: ${d.collected_absent}` : '.'}`)); return; }
  host.append(el('p', 'cap', esc(collectedLine(d.collected, L, !d.period_complete))));
  /* A hole in the earlier one moves the change just as much. */
  if (d.period_complete && d.collected_before?.complete === false) host.append(el('p', 'cap', `The ${L} before is not, so the change between the two can mislead.`));
  if (hours?.now?.h != null && hours?.before?.h) {
    const c = (hours.now.h - hours.before.h) / hours.before.h * 100;
    host.append(el('p', 'cap', esc(`Drivers were online ${fmt(hours.now.h)} h on Uber, ${Math.abs(c) < 0.05 ? `the same as the ${L} before` : `${dec(Math.abs(c), 1)}% ${c > 0 ? 'more' : 'fewer'} than the ${L} before`}.`)));
  }
  const show = (x) => (x.text ? (x.bad ? `<b>${esc(x.text)}</b>` : esc(x.text)) : absent(x.why));
  const prev = d.collected_before ? periodShort(d.collected_before.from, L) : `the ${L} before`;
  host.append(tableFrom(collectedRows(d, hours), [
    { label: 'Delivered for every day', key: 'what', render: (r) => esc(r.what) },
    { label: periodShort(d.period, L), key: 'now', num: true, render: (r) => show(r.now) },
    { label: prev, key: 'before', num: true, render: (r) => show(r.before) },
  ], { compact: true }));
}

/* ── the page ───────────────────────────────────────────────────────────── */
export async function renderPerformance(root, periodParam) {
  const grain = state.grain === 'month' ? 'month' : 'week';
  const L = grain;

  const head = el('div'); root.append(head);
  head.append(tabBar([{ id: 'week', label: 'By week', ic: '▤' }, { id: 'month', label: 'By month', ic: '▦' }],
    grain, (g) => href('performance', null, null, { grain: g })));
  const when = el('span');
  const B = glanceBand(root, when);
  loading(B.tilesHost);
  /* The period chips are chrome: above the band whose period they choose. */
  const pick = el('div'); root.insertBefore(pick, B.band);
  const cp = panel(`Is this ${L} fully collected?`, 'A platform that has not delivered makes the figures fall.', 'perf-collected');
  const mv = panel('Outside their normal range', 'Each driver against their own earlier record, not against each other.', 'perf-movers');
  const jb = panel('Ranked on trips completed', 'Click a name for that driver’s own record.', 'perf-trips');
  const vl = panel(`Ranked on ${T.GROSS_REVENUE}`, 'Fares charged, before platform commission. The same people in a different order.', 'perf-value');
  const scP = panel(`Every driver: trips against ${T.GROSS_REVENUE}`, 'One dot per driver. Click a dot for their record.', 'perf-scatter');
  const trend = panel(`The fleet, ${L} by ${L}`, `Click a bar or a row to open that ${L}.`, 'perf-trend');
  const panels = [cp, mv, jb, vl, scP, trend];
  panels.forEach((p) => { root.append(p.panel); loading(p.body); });

  let d;
  try {
    /* THE DEFAULT REQUEST IS WRITTEN OUT, once per grain, rather than
       assembled from a URLSearchParams.
       ─────────────────────────────────────────────────────────────────────
       api/warm.js warms exactly these two keys, the response cache keys on the
       full URL, and test/warm.test.mjs reads BOTH files to check that what is
       warmed is what is asked for — by looking for the literal inside the
       api() call, which is the only thing it can check from source. That guard
       exists because a warmed key differing from the requested one by a single
       character warms nothing and looks like it worked: seventeen paths times
       four windows were warmed that way for weeks, the warmer logging a
       successful pass the whole time.

       A chosen period is a different key and is not warmed — a reader who
       clicks back through the chips pays for that query, which is the right
       trade for thirteen keys per grain nobody may open. */
    d = periodParam
      ? await api(`/api/performance/fleet?grain=${grain}&period=${encodeURIComponent(periodParam)}`)
      : grain === 'month'
        ? await api('/api/performance/fleet?grain=month')
        : await api('/api/performance/fleet?grain=week');
  } catch (e) {
    panels.forEach((p) => p.panel.remove());
    B.tilesHost.innerHTML = '';
    B.tilesHost.append(note(`This page could not be read: ${String(e && e.message ? e.message : e)}`, 'warn'));
    answer(root, 'performance', { err: String(e && e.message ? e.message : e) });
    return;
  }

  /* ── which period ────────────────────────────────────────────────────── */
  const name = periodName(d.period, grain);
  const at = d.periods.findIndex((x) => x.period === d.period);
  const me = d.periods[at] || {};
  const lastDone = [...d.periods].reverse().find((p) => p.complete)?.period;
  const running = !d.period_complete;
  /* On its last day a week has seen all 7 days and is not over: "7 of 7 days"
     read as finished beside a page that calls the week before the last one. */
  const days = (p) => (Number(p.elapsed_days) >= Number(p.total_days) ? 'still running' : `${fmt(p.elapsed_days)} of ${fmt(p.total_days)} days`);
  const soFar = running ? ` (${days(me)})` : '';
  when.textContent = `${name.text}${running ? soFar : d.period === lastDone ? ` (last complete ${L})` : ''}`;
  pick.innerHTML = '';
  const picker = el('div', 'chips');
  [...d.periods].reverse().forEach((p) => {
    const a = el('a', `chip${p.period === d.period ? ' on' : ''}`);
    a.href = href('performance', p.period, null, { grain });
    if (p.period === d.period) a.setAttribute('aria-current', 'page');
    a.textContent = periodShort(p.period, grain) + (p.complete ? '' : ` (${days(p)})`);
    picker.append(a);
  });
  pick.append(picker);

  /* ── the answer and the tiles ────────────────────────────────────────── */
  const s = d.summary && d.summary.drivers ? d.summary : null;
  const prev = !running && at > 0 ? [...d.periods.slice(0, at)].reverse().find((x) => x.complete) : null;
  const pName = prev ? periodName(prev.period, grain) : null;
  const change = (now, then) => (prev && now != null && Number(then) ? (now - then) / then * 100 : null);
  const perTrip = (x) => (x?.value != null && x.value_trips ? x.value / x.value_trips : null);
  const upN = d.movers.filter((m) => m.direction === 'up').length;
  answer(root, 'performance', s ? { name, grain, running, soFar: running ? `${fmt(me.elapsed_days)} of ${fmt(me.total_days)} days` : null, last: d.period === lastDone, prev: pName?.span || null,
    drivers: s.drivers, trips: s.completed, gross: s.value, tripsChange: change(s.completed, prev?.completed), grossChange: change(s.value, prev?.value),
    moved: running ? null : movedPhrase(d), down: d.movers.length - upN, up: upN, complete: d.collected?.complete ?? null, beforeComplete: d.collected_before?.complete ?? null }
    : { none: true, name, grain });
  const none = `nobody accepted a booking in ${name.span}`;
  const vs = (now, then, dd = 1, extra = {}) => { const c = change(now, then); return c == null ? {} : { delta: { value: c, unit: '%', d: dd, of: `on ${pName.span}`, kind: 'change', neutral: true, ...extra } }; };
  B.tilesHost.innerHTML = '';
  glance(B.tilesHost, bandTiles([
    { label: 'Trips completed', key: 'perf-jobs', hero: true, ...(s ? { value: fmt(s.completed), sub: `${dec(s.jobs_median, s.jobs_median % 1 ? 1 : 0)} for the median driver`, ...vs(s.completed, prev?.completed) } : { na: none }) },
    { label: T.GROSS_REVENUE, key: 'perf-value', ...(s?.value != null ? { value: money(s.value), sub: s.value_drivers < s.drivers ? `of ${fmt(s.value_drivers)} drivers with fares in` : 'fares before platform commission', ...vs(s.value, prev?.value) } : { na: s ? `no completed trip in this ${L} carries a fare` : none }) },
    { label: `${T.GROSS_REVENUE} per trip`, key: 'perf-fare', ...(perTrip(s) != null ? { value: money(perTrip(s)), sub: 'before platform commission', ...vs(perTrip(s), perTrip(prev)) } : { na: s ? `no completed trip in this ${L} carries a fare` : none }) },
    { label: 'Active drivers', key: 'perf-drivers', ...(s ? { value: fmt(s.drivers), sub: `accepted a booking, ${periodShort(d.period, grain)}`,
      ...(prev ? { delta: { value: s.drivers - prev.drivers, d: 0, of: `on ${pName.span}`, kind: 'change', neutral: true } } : {}) } : { na: none }) },
    { label: 'Median trips per day worked', key: 'perf-pace', ...(s ? { value: dec(s.intensity_median, 1), sub: `${fmt(s.active_days)} days worked in all`,
      ...(prev && prev.intensity_median != null ? { delta: { value: s.intensity_median - prev.intensity_median, d: 1, of: `on ${pName.span}`, kind: 'change', neutral: true } } : {}) } : { na: none }) },
    { label: 'Completion rate', key: 'perf-done', ...(s?.accepted ? { value: pct(s.completed / s.accepted * 100), sub: `of ${fmt(s.accepted)} accepted bookings`,
      ...(prev?.accepted ? { delta: { value: s.completed / s.accepted * 100 - prev.completed / prev.accepted * 100, unit: ' points', d: 1, of: `on ${pName.span}`, kind: 'change', neutral: true } } : {}) } : { na: none }) },
    /* "0 changed" over nobody compared is not a count of nobody changing. */
    { label: 'Outside their normal range', key: 'perf-moved', ...(running ? { na: `the ${L} has not finished` } : !d.movement.tested ? { na: `nobody active has enough earlier ${L}s to compare with yet` }
      : { value: `${fmt(d.movers.length - upN)} below · ${fmt(upN)} above`, sub: `of ${fmt(d.movement.tested)} with enough history` }) },
  ]).tiles);
  if (running && d.period_partial_note) B.band.append(el('p', 'cap', `This ${L} is still running, so it is not compared with a finished one.`));

  drawCollected(cp.body, d, null);
  moversPanel(mv.body, d);
  rankTable(jb.body, d.rows, 'jobs', d);
  rankTable(vl.body, d.rows, 'value', d);
  drawScatter(scP.body, d);
  drawTrend(trend.body, d, grain);
  drawAbsence(root, d, name);

  /* ── the hours, last: they answer the first panel and hold up nothing ── */
  const from = d.collected_before?.from || d.period;
  const o = await api(`/api/online/hours/range?from=${from}&to=${d.period_end}`).catch((e) => ({ err: String(e?.message || e) }));
  if (!root.isConnected) return;
  const side = (a, b) => (o.err ? { why: `the online hours could not be read: ${o.err}` } : hoursOf(o.days, a, b));
  drawCollected(cp.body, d, { now: running ? { why: `the ${L} has not finished` } : side(d.period, d.period_end), before: d.collected_before ? side(d.collected_before.from, d.collected_before.to) : { why: `no earlier ${L} is on record` } });
}

/* ── the scatter, with the fleet's own line ─────────────────────────────── */
/** The drivers farthest from the fleet's Gross Revenue per trip, in AED:
    what the page names on the chart. */
export function outliers(rows, slope, n = 6) {
  return [...rows].map((r) => ({ r, off: r.value - slope * r.completed })).sort((a, b) => Math.abs(b.off) - Math.abs(a.off)).slice(0, n).map((x) => x.r);
}
function drawScatter(host, d) {
  host.innerHTML = '';
  const rows = (d.rows || []).filter((r) => r.value_rankable && r.value != null && r.completed != null).map((r) => ({ ...r, value: Number(r.value), completed: Number(r.completed) }));
  if (!rows.length) { host.append(note('No driver in this period has enough priced trips to be placed.')); return; }
  const slope = d.summary?.value_trips ? d.summary.value / d.summary.value_trips : null;
  const named = slope == null ? new Set() : new Set(outliers(rows, slope));
  const box = el('div'); host.append(box);
  scatter(box, rows, { x: 'completed', y: 'value', label: 'driver_name', xLabel: 'Trips completed', yLabel: T.GROSS_REVENUE,
    yFmt: (v) => money(v), xFmt: (v) => fmt(v), refLine: slope == null ? null : { slope }, annotate: (r) => (named.has(r) ? r.driver_name : null),
    aria: `Trips completed against ${T.GROSS_REVENUE}, one dot per driver`,
    onClick: (r) => { if (r.driver_ext_id) location.hash = href('driver', r.driver_ext_id, 'record'); } });
  if (slope != null) host.append(el('p', 'cap', `The line is the fleet’s average: ${money(slope)} per trip.`), el('p', 'cap', 'Above it, a driver’s trips bring in more than average; below it, less.'));
}

/* ── the fleet over time: two charts with their axis named, and the table ─ */
/** What to notice: where the shown period's median stands among the finished
    ones. */
export function noticeOf(periods, period, grain) {
  const done = periods.filter((p) => p.complete && p.jobs_median != null);
  const me = done.find((p) => p.period === period);
  if (!me || done.length < 3) return null;
  const v = done.map((p) => p.jobs_median);
  const place = me.jobs_median <= Math.min(...v) ? 'the lowest' : me.jobs_median >= Math.max(...v) ? 'the highest' : null;
  const n = (x) => dec(x, x % 1 ? 1 : 0);
  return `${periodShort(period, grain)}: ${n(me.jobs_median)} trips for the median driver${place ? `, ${place} of ${fmt(done.length)}` : `; ${n(Math.min(...v))} to ${n(Math.max(...v))} over ${fmt(done.length)}`} finished ${grain}s.`;
}
function drawTrend(host, d, L) {
  host.innerHTML = '';
  const go = (iso) => { location.hash = href('performance', iso, null, { grain: L }).slice(1); };
  const series = d.periods.map((p) => ({ period: L === 'month' ? periodShort(p.period, L) : dayMonth(`${p.period}T12:00:00Z`, { year: false }), iso: p.period, median: p.jobs_median, none: p.jobs_median == null, n: p.drivers || 0,
    partial: !p.complete, days: p.elapsed_days, of_days: p.total_days }));
  const chart = (title, y, label) => { const box = el('div'); host.append(el('h4', 'sub', title), box);
    gapBars(box, series, { x: 'period', y, label, gapKey: 'none', gapLabel: 'nobody worked in this period', inProgress: false, bucketNoun: `${L}s`, onClick: (r) => go(r.iso), aria: `${title}, ${L} by ${L}` }); };
  chart('Median trips per driver', 'median', 'median trips per driver');
  const see = noticeOf(d.periods, d.period, L);
  if (see) host.append(el('p', 'cap', esc(see)));
  chart('Active drivers', 'n', 'active drivers');
  host.append(el('p', 'cap', `Drivers who accepted at least one booking in the ${L}.`));
  const rows = [...d.periods].reverse();
  const done = rows.filter((p) => p.complete);
  const rate = (p) => (p.accepted ? p.completed / p.accepted * 100 : null);
  const none = 'nobody accepted a booking in it';
  host.append(tableFrom(rows, [
    { label: L === 'month' ? 'Month' : 'Week', key: 'period', render: (p) => `<a class="ent" href="${href('performance', p.period, null, { grain: L })}">${esc(periodShort(p.period, L))}</a>${p.complete ? '' : `<span class="csub">${fmt(p.elapsed_days)} of ${fmt(p.total_days)} days</span>`}` },
    { label: 'Active drivers', key: 'drivers', num: true, render: (p) => fmt(p.drivers) },
    { label: 'Trips completed', key: 'completed', num: true, render: (p) => fmt(p.completed) },
    { label: 'Median trips per driver', key: 'jobs_median', num: true, render: (p) => (p.jobs_median == null ? absent(none) : dec(p.jobs_median, p.jobs_median % 1 ? 1 : 0)) },
    { label: 'Median trips per day worked', key: 'intensity_median', num: true, render: (p) => (p.intensity_median == null ? absent(none) : dec(p.intensity_median, 1)) },
    { label: 'Completion rate', key: 'accepted', num: true, render: (p) => (rate(p) == null ? absent(none) : pct(rate(p))) },
    { label: `${T.GROSS_REVENUE} (AED)`, key: 'value', num: true, render: (p) => (p.value == null ? absent('no completed trip in it carries a fare') : `<span title="${esc(DEF[T.GROSS_REVENUE])}">${dec(p.value, 2)}</span>`) },
    { label: `${T.GROSS_REVENUE} per trip (AED)`, key: 'value_trips', num: true, render: (p) => (p.value == null || !p.value_trips ? absent('no completed trip in it carries a fare') : dec(p.value / p.value_trips, 2)) },
    { label: 'Median per driver (AED)', key: 'value_median', num: true, render: (p) => (p.value_median == null ? absent('no completed trip in it carries a fare') : dec(p.value_median, 2)) },
  ], { compact: true, onRow: (p) => go(p.period), rowMark: (p) => (p.period === d.period ? 'on' : null),
    foot: { label: `${fmt(done.length)} finished ${L}s`, completed: fmt(sum(done, (p) => p.completed)), accepted: sum(done, (p) => p.accepted) ? pct(sum(done, (p) => p.completed) / sum(done, (p) => p.accepted) * 100) : '',
      value: done.some((p) => p.value != null) ? dec(sum(done, (p) => p.value), 2) : '', value_trips: sum(done, (p) => p.value_trips) ? dec(sum(done, (p) => p.value) / sum(done, (p) => p.value_trips), 2) : '' } }));
}

function drawAbsence(root, d, name) {
  const R = d.rows || [], L = d.grain;
  const noUsual = R.filter((r) => r.z == null);
  const why = new Map();
  noUsual.forEach((r) => why.set(r.no_verdict || 'no reason given', (why.get(r.no_verdict || 'no reason given') || 0) + 1));
  const s = d.summary || {};
  const dropped = sum(R, (r) => r.dropped);
  const other = s.accepted != null && s.completed != null ? Number(s.accepted) - Number(s.completed) - dropped : null;
  const gate = d.rate_gates?.show ?? 30;
  const under = R.filter((r) => r.rates?.absent).length;
  const host = el('div'); root.append(host);
  absenceBand(host, [
    { label: 'No normal to compare against', fig: noUsual.length ? `${fmt(noUsual.length)} of ${fmt(R.length)}` : null, none: 'Everyone has one',
      why: noUsual.length ? [...why.entries()].map(([w, n]) => `${fmt(n)}: ${w}`).join('; ') : `Every active driver has enough earlier ${L}s.` },
    { label: 'Cancelled by the rider or not reported', fig: other != null && other > 0 ? fmt(other) : null, none: other == null ? 'Not measured' : 'None',
      why: other == null ? `This ${L} carries no accepted or completed count.` : `${fmt(s.accepted)} accepted, less ${fmt(s.completed)} completed and ${fmt(dropped)} cancelled by the driver.` },
    { label: `Completion rate, under ${gate} bookings`, fig: under ? `${fmt(under)} of ${fmt(R.length)}` : null, none: 'Every one shown',
      why: `Not shown for a driver with fewer than ${gate} accepted bookings: too few to say.` },
  ]);
  pageFoot({ colophon: [name.text, `${fmt(R.length)} active ${plural(R.length, 'driver', 'drivers')}`] }, root);
}

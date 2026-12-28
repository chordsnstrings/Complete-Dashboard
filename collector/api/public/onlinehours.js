/* #online-hours — Uber accounts online, hour by hour, for any day kept.
   ───────────────────────────────────────────────────────────────────────
   The operator, 2026-10-14: "we need to show driver online by hour on uber and
   store it to fetch previous data".

   One day at a time (a day picker, and the day in the address:
   #online-hours/2026-10-01), read from /api/online/hours: how many accounts
   were online in each hour, the hours they add up to, what the hours were used
   for, and every account's minutes hour by hour. Below it the last 14 or 30
   days as a day by hour grid from /api/online/hours/range — the history Uber
   itself stops answering for after 31 days — where a press opens that day.

   Two sources, never blended without saying so. The hours Uber's timeline has
   recorded are CONFIRMED (stored in driver_online_hour). Today's hours after
   its last run come from the live status feed and are PROVISIONAL: hatched, and
   named so in every row they touch; the timeline replaces them within three
   hours. An hour that has not happened is empty, and a day nothing was
   recorded on says why.

   Rebuilt on 2026-12-25 (side stage). The audit read 741.1 hours in the tile
   and 529.9 for the same day in the list under it, 79 drivers at the peak and
   66: the tile added the provisional hours and the list did not, and nothing
   said so. Every figure that can hold both says how much of it is confirmed.
   The per-hour "online at once" column went: for a whole hour it IS the hours
   online, so it printed one figure twice; the day's own average is a tile. */
import { el, esc, panel, tableFrom, entity, timeStr, dayStr, glance, glanceBand, bandTiles, absenceBand, pageFoot, countOf,
  verdict, legendHtml, foldRows, plural, dayField } from './ui.js';
import { dubaiDay } from './tz.js';
import { barChart, empty, fmt, SEQ } from './charts.js';
import { api, href } from './data.js';
import { OPS } from './terms.js';

const HH = (h) => `${String(h).padStart(2, '0')}:00`;
const SPAN = (h) => `${HH(h)}\u2013${HH((h + 1) % 24)}`;
const H1 = (v) => (v == null ? '\u2014' : (+v).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
/* What an hour rests on, in the reader's words. */
const SOURCE = {
  recorded: 'Confirmed', 'recorded+live': 'Mixed', live: 'Provisional',
  partial: 'Part of the hour', not_collected: 'Not in yet', not_built: 'Not ready yet', future: '\u2014',
};
/* Why an hour has no figure. */
const UNMEASURED = {
  not_built: 'Uber\u2019s record has reached this hour, but it has not been added up yet',
  not_collected: 'Uber\u2019s record has not reached this hour',
};
const step = (v, max) => (v > 0 ? `var(${SEQ[Math.min(SEQ.length - 1, Math.floor((v / max) * (SEQ.length - 0.01)))]})` : 'var(--surface-2)');
/* Both grids are shades only, and neither said what a shade was worth. */
const shadeKey = (from, to, words) => `<p class="legend hm-key" data-fx="keep"><span class="hm-strip"><span class="hm-end">${esc(from)}</span>${
  SEQ.map((c) => `<i class="hm-step" style="background:var(${c})"></i>`).join('')}<span class="hm-end">${esc(to)}</span></span><span>${esc(words)}</span></p>`;
const hourHeads = () => Array.from({ length: 24 }, (_, h) => `<th class="num" style="padding:2px 1px;font-size:var(--t3)">${String(h).padStart(2, '0')}</th>`).join('');

/* Both grids run past the edge at phone width, and nothing on the screen said
   so. Every other table names the columns it cuts (ui.js scrollCue); naming
   twenty-four hours would be longer than the table. */
function sideways(host, wrap) {
  const cue = el('p', 'cap tcue', 'Scroll sideways for the hours of the day.');
  cue.hidden = true;
  host.append(cue);
  const sync = () => { cue.hidden = wrap.scrollWidth <= wrap.clientWidth + 2; };
  if (typeof ResizeObserver === 'function') new ResizeObserver(sync).observe(wrap);
  requestAnimationFrame(sync);
}

export async function renderOnlineHours(root, param) {
  root.innerHTML = '';
  let day = /^\d{4}-\d{2}-\d{2}$/.test(String(param || '')) ? param : dubaiDay();
  let span = 14;
  let fleet = '';
  const AKB = glanceBand(root, 'Uber only');

  /* The day and the fleet come first: every figure under them is theirs. */
  const controls = el('div', 'btnrow');
  controls.style.cssText = 'margin:12px 0;gap:14px;align-items:center;flex-wrap:wrap';
  const prev = el('button', 'btn', '\u2039 Day before'); prev.type = 'button';
  const next = el('button', 'btn', 'Day after \u203a'); next.type = 'button';
  const dayIn = el('input'); dayIn.type = 'date'; dayIn.className = 'inp'; dayIn.value = day; dayIn.max = dubaiDay();
  dayIn.setAttribute('aria-label', 'Day');
  const fleetIn = el('select', 'inp');
  fleetIn.setAttribute('aria-label', 'Fleet');
  fleetIn.innerHTML = '<option value="">Both fleets</option><option value="ecosine">Ecosine</option><option value="egari">Egari</option>';
  controls.append(prev, dayField(dayIn), next, fleetIn);
  AKB.band.insertBefore(controls, AKB.vHost);

  const chartP = panel('Uber accounts online by hour', 'Online at any point in each hour.', 'oh-chart');
  const tableP = panel('Each hour', 'How many were online, for how long, and what the time was used for.', 'oh-hours');
  const peopleP = panel('Every Uber account, hour by hour', 'Minutes online in each hour of the day, most hours first.', 'oh-people');
  const rangeP = panel('Previous days', 'Uber accounts online in each hour of each day. Press a day to open it.', 'oh-range');
  root.append(chartP.panel, tableP.panel, peopleP.panel, rangeP.panel);
  const absHost = el('div'); root.append(absHost);
  const footHost = el('div'); root.append(footHost);

  const go = (d) => { location.hash = href('online-hours', d); };
  prev.onclick = () => go(new Date(Date.parse(`${day}T12:00:00Z`) - 864e5).toISOString().slice(0, 10));
  next.onclick = () => { const n = new Date(Date.parse(`${day}T12:00:00Z`) + 864e5).toISOString().slice(0, 10); if (n <= dubaiDay()) go(n); };
  next.disabled = day >= dubaiDay();
  dayIn.onchange = () => { if (dayIn.value) go(dayIn.value); };
  fleetIn.onchange = () => { fleet = fleetIn.value; draw(); drawRange(); };

  const isToday = day === dubaiDay();
  const named = isToday ? `Today (${dayStr(`${day}T12:00:00`)})` : `On ${dayStr(`${day}T12:00:00`)}`;

  const draw = async () => {
    [chartP, tableP, peopleP].forEach((p) => { p.body.innerHTML = '<div class="loading">Loading\u2026</div>'; });
    let d;
    try {
      d = await api(`/api/online/hours?day=${encodeURIComponent(day)}${fleet ? `&fleet=${fleet}` : ''}`);
    } catch (e) {
      [chartP, tableP, peopleP].forEach((p) => { p.body.innerHTML = ''; empty(p.body, `Could not load this day: ${esc(String(e.message || e))}`); });
      return;
    }
    glanceOf(d);
    chartOf(d);
    hoursOf(d);
    peopleOf(d);
    absenceOf(d);
  };

  /* ── the first screen ─────────────────────────────────────────────────── */
  const glanceOf = (d) => {
    const t = d.totals || {};
    const past = d.hours.filter((h) => h.state !== 'future');
    const measured = past.filter((h) => h.avg_online != null);
    const mins = measured.reduce((a, h) => a + h.measured_min, 0);
    const avgAll = mins ? measured.reduce((a, h) => a + h.avg_online * h.measured_min, 0) / mins : null;
    const none = 'no hour of this day is measured yet';
    const soft = t.provisional_h > 0;
    const peak = t.peak_drivers ? d.hours[t.peak_hour] : null;
    const peakSoft = peak && /live/.test(peak.state);
    AKB.vHost.innerHTML = '';
    verdict(AKB.vHost, {
      claim: t.drivers == null ? `${named} no hour is measured yet`
        : !t.drivers ? `${named} no Uber account ${isToday ? 'has come' : 'came'} online`
          : `${named} ${countOf(t.drivers, 'Uber account')} came online. The peak was ${fmt(t.peak_drivers)} at ${SPAN(t.peak_hour)}, `
            + `with ${H1(t.online_h)} hours online${isToday ? ' so far' : ''}`,
    });
    AKB.tilesHost.innerHTML = '';
    glance(AKB.tilesHost, bandTiles([
      { label: 'Uber accounts online', value: t.drivers == null ? null : fmt(t.drivers), hero: true, sub: t.drivers == null ? none : 'a person with two accounts counts twice' },
      { label: 'Peak hour', value: peak ? SPAN(t.peak_hour) : null,
        sub: peak ? `${fmt(t.peak_drivers)} accounts online${peakSoft ? ', provisional' : ''}` : t.drivers == null ? none : 'nobody was online' },
      { label: OPS.ONLINE_HOURS, value: t.online_h == null ? null : `${H1(t.online_h)} h`,
        sub: t.online_h == null ? none : soft ? `${H1(t.confirmed_h ?? 0)} confirmed + ${H1(t.provisional_h)} provisional`
          : t.confirmed_h == null ? 'none of it is confirmed yet' : t.provisional_h === 0 ? 'all confirmed by Uber' : 'added up over every account' },
      { label: 'Average online at the same time', value: avgAll == null ? null : H1(avgAll), sub: avgAll == null ? none : 'over the measured hours' },
      t.utilization_pct == null
        ? { label: OPS.UTILIZATION, na: d.confirmed_to ? 'nobody was online in the confirmed hours' : 'no hour of this day is confirmed yet' }
        : { label: OPS.UTILIZATION, value: `${fmt(t.utilization_pct)}%`, sub: `${H1(t.on_trip_h)} of ${H1(t.confirmed_h)} confirmed hours on a trip` },
    ]).tiles);
  };

  /* ── the hours, drawn ─────────────────────────────────────────────────── */
  const chartOf = (d) => {
    const past = d.hours.filter((h) => h.state !== 'future');
    const anyLive = d.hours.some((h) => h.live_h > 0);
    chartP.body.innerHTML = '';
    if (d.absent_why && !past.some((h) => h.drivers)) return void empty(chartP.body, `Nobody to show: ${esc(d.absent_why)}.`);
    /* An hour nothing measured keeps its null: barChart draws no bar and its
       tooltip says —, and the caption says how many and why. `?? 0` drew those
       hours as hours with nobody online. */
    const rows = d.hours.map((h) => ({ h: HH(h.hour).slice(0, 2), drivers: h.drivers, live: h.live_h > 0 && h.state !== 'recorded' }));
    chartP.body.insertAdjacentHTML('beforeend', '<p class="cap">Up the side: accounts online. Along the bottom: the hour.</p>');
    const box = el('div'); chartP.body.append(box);
    barChart(box, rows, { x: 'h', y: 'drivers', label: 'accounts online', color: '--mk-fill',
      colorFor: (r) => (r.live ? '--b300' : null), projected: (r) => r.live,
      aria: `Uber accounts online in each hour of ${day}` });
    chartP.body.insertAdjacentHTML('beforeend', legendHtml([['lg-ink', 'solid: confirmed by Uber'],
      anyLive ? ['lg-hatch', 'hatched: provisional, from the live feed'] : null]));
    const gap = past.filter((h) => h.drivers == null);
    if (gap.length) {
      chartP.body.append(el('p', 'cap', `${countOf(gap.length, 'hour')} ${plural(gap.length, 'has', 'have')} no bar: ${esc(UNMEASURED[gap[0].state] || 'no minute of it is measured')}.`));
    }
    chartP.body.append(el('p', 'cap', 'An account online for one minute of an hour is counted in that hour. The hours online in the table below count the minutes.'));
  };

  /* ── the hours, in a table ────────────────────────────────────────────── */
  const hoursOf = (d) => {
    const t = d.totals || {};
    const rows = d.hours.filter((h) => h.state !== 'future').map((h) => ({ ...h,
      util: h.on_trip_h != null && h.confirmed_h > 0 ? (h.on_trip_h / h.confirmed_h) * 100 : null }));
    tableP.body.innerHTML = '';
    if (!rows.length) return void empty(tableP.body, 'This day has not started');
    const off = (why, words = '\u2014') => `<span class="ent-off" title="${esc(why)}">${esc(words)}</span>`;
    const later = 'known once Uber confirms the hour';
    tableP.body.append(tableFrom(rows, [
      { label: 'Hour', key: 'hour', sortValue: (h) => h.hour, render: (h) => `<span style="white-space:nowrap">${SPAN(h.hour)}</span>` },
      { label: 'Uber accounts online', key: 'drivers', num: true, render: (h) => (h.drivers == null ? off(UNMEASURED[h.state] || 'not measured') : fmt(h.drivers)) },
      { label: `${OPS.ONLINE_HOURS} (h)`, key: 'online_h', num: true, render: (h) => (h.online_h == null ? off(UNMEASURED[h.state] || 'not measured')
        : `<span title="${esc(`${H1(h.avg_online)} online at the same time on average, over the ${fmt(h.measured_min)} minutes measured`)}">${H1(h.online_h)}</span>`) },
      { label: 'Trips Completed', key: 'trips', num: true, render: (h) => (h.trips == null ? off(later) : fmt(h.trips)) },
      { label: `${OPS.HOURS_ON_TRIP} (h)`, key: 'on_trip_h', num: true, render: (h) => (h.on_trip_h == null ? off(later) : H1(h.on_trip_h)) },
      { label: OPS.UTILIZATION, key: 'util', num: true, render: (h) => (h.util == null ? off(h.on_trip_h == null ? later : 'nobody was online') : `${fmt(h.util, 0)}%`) },
      { label: 'Source', key: 'state', render: (h) => (/^recorded$|live/.test(h.state) ? esc(SOURCE[h.state])
        : off(h.state === 'partial' ? `${h.measured_min} minutes of the hour are measured` : UNMEASURED[h.state] || 'nothing measured this hour', SOURCE[h.state] || h.state)) },
    ], { compact: true, sortable: true, sortId: 'oh-hours', defaultSort: { key: 'hour', dir: 'asc' },
      foot: { hour: isToday ? 'Whole day so far' : 'Whole day', drivers: t.drivers == null ? '\u2014' : fmt(t.drivers), online_h: H1(t.online_h),
        trips: t.trips == null ? '\u2014' : fmt(t.trips), on_trip_h: H1(t.on_trip_h), util: t.utilization_pct == null ? '\u2014' : `${fmt(t.utilization_pct)}%` } }));
    tableP.body.append(el('p', 'cap', `Uber trips only. ${OPS.UTILIZATION} is the hours on a trip as a share of the confirmed hours online.`));
    tableP.body.append(el('p', 'cap', 'A trip runs from the request to the drop-off, so the drive to the rider is inside it, and it is counted in the hour it was asked for. '
      + 'A booking that was cancelled is not a completed trip, but the time spent on it counts as time on a trip.'));
    tableP.body.append(el('p', 'cap', esc(d.basis)));
  };

  /* ── every account ────────────────────────────────────────────────────── */
  const peopleOf = (d) => {
    const people = (d.drivers || []).filter((p) => p.total_min > 0);
    peopleP.body.innerHTML = '';
    if (!people.length) {
      return void empty(peopleP.body, d.absent_why ? `Nobody: ${esc(d.absent_why)}.` : 'No Uber account was online on this day.');
    }
    const at = (v, h) => (v ? timeStr(v) : h >= 0 ? `<span title="only the hour is held for this day">${HH(h)}</span>` : '\u2014');
    peopleP.body.insertAdjacentHTML('beforeend', shadeKey('0', '60 min', 'online in the hour'));
    const wrap = el('div', 'oh-grid-wrap');
    wrap.style.cssText = 'overflow-x:auto';
    const tbl = el('table', 'tbl compact oh-grid');
    tbl.innerHTML = `<thead><tr><th>Driver</th><th class="num">Online (h)</th><th class="num">On a trip (h)</th><th class="num">First online</th><th class="num">Last online</th>${hourHeads()}</tr></thead><tbody>${people.map((p) => `<tr>
        <td>${p.name ? entity('driver', p.driver_ext_id, p.name) : '<span class="ent-off" title="no name on file for this Uber account">unnamed account</span>'}</td>
        <td class="num">${H1(p.total_min / 60)}</td>
        <td class="num">${p.on_trip_min == null ? '<span class="ent-off" title="known once Uber confirms the hours">\u2014</span>' : H1(p.on_trip_min / 60)}</td>
        <td class="num">${at(p.first_at, p.first_hour)}</td>
        <td class="num">${p.online_now ? 'online now' : at(p.last_at, p.last_hour)}</td>
        ${p.minutes.map((m, h) => `<td title="${esc(`${HH(h)} \u00b7 ${fmt(m, 0)} min${p.live[h] ? ' \u00b7 provisional' : ''}`)}" style="padding:0;min-width:16px;background:${step(m, 60)};${p.live[h] ? 'background-image:repeating-linear-gradient(45deg,transparent 0 3px,var(--surface) 3px 4px)' : ''}"></td>`).join('')}</tr>`).join('')}</tbody>`;
    wrap.append(tbl);
    sideways(peopleP.body, wrap);
    foldRows(peopleP.body, wrap, { shown: 25, total: people.length, noun: 'driver', key: 'oh-people' });
    peopleP.body.append(el('p', 'cap', `${countOf(people.length, 'Uber account')}.${d.hours.some((h) => h.live_h > 0) ? ' Hatched cells are provisional.' : ''}`));
  };

  /* ── what is not in it ────────────────────────────────────────────────── */
  const absenceOf = (d) => {
    const anyLive = d.hours.some((h) => h.live_h > 0);
    const sameDay = d.timeline_to && dubaiDay(new Date(d.timeline_to)) === day;
    absHost.innerHTML = '';
    absenceBand(absHost, [
      { label: 'Confirmed up to', fig: d.timeline_to ? (sameDay ? timeStr(d.timeline_to) : `${dayStr(d.timeline_to)}, ${timeStr(d.timeline_to)}`) : null, none: 'Not yet run',
        why: anyLive ? 'Later hours are provisional, from the live feed.' : 'Uber\u2019s record is read every three hours.' },
      { label: 'Days before 28 Jul 2026', fig: null, none: 'Never collected', why: 'Uber keeps only 31 days, so they cannot be filled.' },
      { label: 'Online on the other platforms', fig: null, none: 'Not collected', why: 'Only Uber\u2019s online times are collected here.' },
      /* The audit asked for this rate or its absence. One calculation per idea:
         money over measured hours is worked out on #unit (economics.js), so
         this page names that one and does not divide a second way. */
      { label: 'Net Revenue per Online Hour', fig: null, none: 'Not on this page', html: true,
        why: `It is on <a class="lnk" href="${href('unit')}">Revenue per car and driver</a>, over the dates chosen there.` },
    ]);
    footHost.innerHTML = '';
    pageFoot({ colophon: [dayStr(`${day}T12:00:00`), fleet || 'both fleets', 'Uber'] }, footHost);
  };

  /* ── the days before ──────────────────────────────────────────────────── */
  const spanCtl = el('div', 'chips');
  spanCtl.style.cssText = 'margin:6px 0 10px';
  const spanBtns = [14, 30].map((n) => {
    const b = el('button', `chip${n === span ? ' on' : ''}`, `${n} days`); b.type = 'button';
    b.setAttribute('aria-pressed', n === span);
    b.onclick = () => { span = n; spanBtns.forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); drawRange(); };
    return b;
  });
  spanCtl.append(...spanBtns);
  const rangeHost = el('div');
  rangeP.body.append(spanCtl, rangeHost);
  const drawRange = async () => {
    rangeHost.innerHTML = '<div class="loading">Loading\u2026</div>';
    const to = day;
    const from = new Date(Date.parse(`${to}T12:00:00Z`) - (span - 1) * 864e5).toISOString().slice(0, 10);
    let r;
    try {
      r = await api(`/api/online/hours/range?from=${from}&to=${to}${fleet ? `&fleet=${fleet}` : ''}`);
    } catch (e) { rangeHost.innerHTML = ''; empty(rangeHost, `Could not load the days before: ${esc(String(e.message || e))}`); return; }
    rangeHost.innerHTML = '';
    const max = Math.max(1, ...r.days.flatMap((x) => x.drivers || [0]));
    /* A day not finished is confirmed to a time, and its figures stop there. */
    const recDay = r.recorded_to ? dubaiDay(new Date(r.recorded_to)) : null;
    const upTo = (x) => (x.day === recDay ? `confirmed to ${timeStr(r.recorded_to)}` : 'not finished');
    const whole = r.days.filter((x) => x.drivers && x.complete);
    const week = whole.slice(-7);
    const mean = (rows, f) => rows.reduce((a, x) => a + f(x), 0) / rows.length;
    const avgRow = (rows, words) => (rows.length ? `<tr><th>${esc(words)}</th><td class="num">${H1(mean(rows, (x) => x.peak))}</td><td class="num">${H1(mean(rows, (x) => x.total_h))}</td>
      ${Array.from({ length: 24 }, (_, h) => `<td class="num" style="padding:2px 1px;font-size:var(--t3)">${fmt(mean(rows, (x) => x.drivers[h]), 0)}</td>`).join('')}</tr>` : '');
    rangeHost.insertAdjacentHTML('beforeend', shadeKey('0', fmt(max), 'accounts online in the hour'));
    const wrap = el('div'); wrap.style.cssText = 'overflow-x:auto';
    const tbl = el('table', 'tbl compact oh-range');
    tbl.innerHTML = `<thead><tr><th>Day</th><th class="num">Peak accounts online</th><th class="num">${esc(OPS.ONLINE_HOURS)} (h)</th>${hourHeads()}</tr></thead>
      <tbody>${[...r.days].reverse().map((x) => `<tr class="${x.day === day ? 'sel' : ''}">
        <td><a class="lnk" href="${href('online-hours', x.day)}">${esc(dayStr(`${x.day}T12:00:00`)).replace(' ', '\u00a0')}</a></td>
        <td class="num">${x.peak == null ? '\u2014' : fmt(x.peak)}</td>
        <td class="num">${H1(x.total_h)}${x.drivers && !x.complete ? ` <span class="dim">${esc(upTo(x))}</span>` : ''}</td>
        ${x.drivers ? x.drivers.map((n, h) => `<td title="${esc(`${dayStr(`${x.day}T12:00:00`)} ${HH(h)} \u00b7 ${n} online`)}" style="padding:0;min-width:16px;background:${step(n, max)}"></td>`).join('')
          : `<td colspan="24" class="ent-off" style="text-align:center">${esc(x.absent_why || 'nothing recorded')}</td>`}</tr>`).join('')}
      </tbody>
      <tfoot>${avgRow(week, `Average, last ${countOf(week.length, 'whole day')}`)}${whole.length > week.length ? avgRow(whole, `Average, all ${fmt(whole.length)} whole days`) : ''}</tfoot>`;
    wrap.append(tbl);
    rangeHost.append(wrap);
    sideways(rangeHost, wrap);
    rangeHost.append(el('p', 'cap', 'Confirmed hours only: today\u2019s provisional hours are not in this table.'));
    rangeHost.append(el('p', 'cap', 'Uber keeps 31 days; FleetMirror keeps every day since 28 Jul 2026.'));
    rangeHost.append(el('p', 'cap', whole.length
      ? `The averages are over whole days: ${fmt(whole.length)} of the ${fmt(span)} shown. A day that is not finished is left out.`
      : 'No whole day in this range has been recorded, so there is no average.'));
  };

  draw();
  drawRange();
}

/* Driver cover: which hours of the week need more drivers next month than
   work them now, and by how many.
   ──────────────────────────────────────────────────────────────────────────
   For every weekday-hour, next month's expected bookings against what the
   drivers who work that hour have been doing in it. Two things decide how to
   read it, and both were at the bottom of the page until the side stage
   (2026-12-25):

   IT IS THE FORECAST THAT MAKES EVERY HOUR SHORT, NOT THE ROTA. An hour is
   sized against its OWN drivers' rate, so the demand divides back out and
   drivers needed comes to the drivers already there times one number, the same
   in all 168 hours (the derivation is in api/capacity_routes.js). At January
   2027's planning figure of 32,800 that number is 1.24, so all 168 hours are
   short; at the low end of the same forecast it is 0.87, and none is. The page
   said "168 hours of the week are short of people" and left the reader to find
   out why. The reason stands under the first line now, and a switch shows the
   week at the low and the high end.

   NO ROTA IS HELD. Every gap is against who has turned up. The page is called
   Driver cover and the rota is named absent.

   The figure is the planning figure of the Forecast page: the same call to
   forecastMonths, forecast[0]. */

import { empty, fmt, heatmap, gapBars } from './charts.js';
import { el, esc, panel, loading, tableFrom, note, countOf, plural,
  signed, foldRows, verdict, sourceLine, glance, glanceBand, bandTiles, absenceBand, pageFoot, legendHtml } from './ui.js';
import { q, api, href } from './data.js';
import { dubaiDay, monthYear } from './tz.js';

const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH = (m) => monthYear(String(m).slice(0, 7));
const slotLink = (r) => href('slot', String(r.dow), String(r.hour));
const hhmm = (h) => `${String(h).padStart(2, '0')}:00`;
const hourName = (r) => `${DOW[r.dow]} ${hhmm(r.hour)}`;

/* The endpoint's own rule for a short hour and an hour with cover to spare:
   half a driver either way, and enough history to say so. */
const isShort = (r) => r.driver_gap != null && r.driver_gap >= 0.5 && !r.thin;
const isSpare = (r) => r.driver_gap != null && r.driver_gap <= -0.5 && !r.thin;

/* THE WEEK AT ANOTHER MONTH TOTAL. Everything the forecast touches is
   proportional to it — bookings expected and drivers needed — and the drivers
   who work the hour now are not. So the low and the high end of the forecast
   are this answer scaled, and nothing is asked of the server again. At the
   planning figure the rows are the server's own, untouched. */
export function weekAt(d, target) {
  if (!target || !d.target_bookings || target === d.target_bookings) return d.cells || [];
  const k = target / d.target_bookings;
  const r1 = (v) => (v == null ? null : +(v * k).toFixed(1));
  return (d.cells || []).map((c) => {
    const need = r1(c.drivers_needed);
    return { ...c, expected_per_occurrence: r1(c.expected_per_occurrence),
      expected_month: c.expected_month == null ? null : Math.round(c.expected_month * k),
      drivers_needed: need, driver_gap: need == null ? null : +(need - c.drivers_per_occurrence).toFixed(1) };
  });
}

export async function renderCapacity(root) {
  root.innerHTML = '';
  loading(root);
  /* The platforms are asked for the window the PROJECTION was fitted over, not
     for the reader's: #capacity hides the range control, and q() sends it
     anyway. Measured on production 2026-09-03: the projection rested on 84
     days and 31,247 bookings and the line under the page said 13,390. So the
     capacity answer comes first and its own window_days decides. */
  const d = await q('/api/capacity');
  const fitted = Number(d?.window_days) > 0 ? Number(d.window_days) : 84;
  const to = dubaiDay();
  const from = dubaiDay(new Date(Date.now() - (fitted - 1) * 864e5));
  const plats = await api(`/api/platforms?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
    .catch(() => []);
  root.innerHTML = '';
  if (!d.ok) {
    root.append(el('div', 'empty', `<b>Driver cover cannot be worked out yet</b>${esc(d.reason || '')}`));
    return;
  }

  const plans = [
    { id: 'low', label: 'Low end', target: d.target_low },
    { id: 'plan', label: 'Planning figure', target: d.target_bookings },
    { id: 'high', label: 'High end', target: d.target_high },
  ].filter((p) => p.target != null);
  const draw = (id) => {
    const plan = plans.find((p) => p.id === id) || plans.find((p) => p.id === 'plan');
    root.innerHTML = '';
    drawWeek(root, d, plan, plans, draw);
    /* The rota is planned against demand from every platform the fleet works,
       and an audit of production found this page naming none of them. */
    const src = sourceLine(plats, {
      note: `The week is sized on the bookings these platforms reported over the last ${fmt(fitted)} days, so one that stopped collecting makes it smaller`,
    });
    if (src) root.append(src);
    pageFoot({ colophon: [`for ${MONTH(d.target_month)}`, `${fmt(d.window_days)} days of history`] }, root);
  };
  draw('plan');
}

function drawWeek(root, d, plan, plans, draw) {
  const cells = weekAt(d, plan.target);
  const mon = MONTH(d.target_month);
  const short = cells.filter(isShort).sort((a, b) => b.driver_gap - a.driver_gap);
  const spare = cells.filter(isSpare).sort((a, b) => a.driver_gap - b.driver_gap);
  const sum = (rows) => rows.reduce((a, r) => a + Math.abs(+r.driver_gap || 0), 0);
  const extra = sum(short);
  /* Driver-hours into people, with the hours each stated. */
  const each = d.week?.hours_per_driver || null;
  const people = (h) => (each ? h / each : null);

  const AKB = glanceBand(root, `for ${mon}`);
  const bookings = `${fmt(plan.target)} bookings`;
  verdict(AKB.vHost, {
    claim: short.length
      ? `If ${mon} brings ${bookings}, ${short.length === cells.length ? `all ${fmt(cells.length)}` : `${fmt(short.length)} of the ${fmt(cells.length)}`} hours of the week ${plural(short.length, 'needs', 'need')} more drivers than work ${plural(short.length, 'it', 'them')} now`
      : `If ${mon} brings ${bookings}, no hour of the week needs another driver`,
    /* A real recommendation: which hours first, and how many people. It read
       "Each hour below opens its own slot page", which is a tip about links. */
    recommend: short.length
      ? `start with ${short.slice(0, 3).map(hourName).join(', ')}: about ${countOf(Math.max(1, Math.round(short[Math.min(2, short.length - 1)].driver_gap)), 'more driver')} in each.`
        + (plan.id !== 'low' && d.target_low != null && !weekAt(d, d.target_low).some(isShort) ? ` At the low end of the forecast (${fmt(d.target_low)}) no hour is short, so settle the figure first.` : '')
      : spare.length ? `no driver has to be added. ${hourName(spare[0])} has the most to spare, about ${fmt(-spare[0].driver_gap, 1)}.` : null,
  });

  /* What to do stays on the page: focus.js folds a sentence over fifteen words
     behind the panel's notes, and this one is the point of the first screen. */
  const rec = AKB.vHost.querySelector('.vdct-rec');
  if (rec) rec.dataset.fx = 'keep';

  /* Why the week reads the way it does, in the first screen. */
  /* The recent rate over a month AS LONG AS THIS ONE. It was multiplied by 30
     whatever the month: January has 31 days, so 32,800 read as 30% above
     25,278 where a like month is 26,121 and the difference 26% — the 1.25
     times the hours below need. */
  const days = new Date(Date.UTC(+d.target_month.slice(0, 4), +d.target_month.slice(5, 7), 0)).getUTCDate();
  const rate = d.observed_bookings != null && d.window_days ? (d.observed_bookings / d.window_days) * days : null;
  const lift = rate ? Math.round((plan.target / rate - 1) * 100) : null;
  if (lift != null && Math.abs(lift) >= 5) {
    const why = el('p', 'cap cap-why');
    why.dataset.fx = 'keep';
    /* Said of the hours as they are: "nearly every hour reads short" stood
       under "every hour of the week has the drivers it needs", and "the hours
       read covered" over 34 short ones (review, 2026-12-25). */
    const reads = !short.length ? 'no hour reads short' : short.length === cells.length ? 'every hour reads short' : `${fmt(short.length)} of the ${fmt(cells.length)} hours read short`;
    why.innerHTML = `<b>Why ${reads}:</b> ${fmt(plan.target)} is ${Math.abs(lift)}% ${lift > 0 ? 'above' : 'below'} `
      + `the rate of the last ${fmt(d.window_days)} days (${fmt(Math.round(rate))} bookings in ${days} days), and every hour takes the same share of that. `
      + (short.length ? (lift > 0 ? 'It shows the size of the forecast, not a fault in the rota.' : 'So the size of the forecast is not the reason: these hours are short because of when the bookings come.') : lift > 0 ? 'The hours are small enough that the rise is under half a driver in each.' : 'It shows the size of the forecast, not spare cover in the rota.');
    AKB.vHost.after(why);
  }
  const sw = el('div', 'chips');
  sw.setAttribute('role', 'group');
  sw.setAttribute('aria-label', `Bookings to plan ${mon} for`);
  sw.innerHTML = plans.map((p) => `<button type="button" class="chip${p.id === plan.id ? ' on' : ''}" aria-pressed="${p.id === plan.id}" data-plan="${p.id}">${esc(p.label)}: ${fmt(p.target)}</button>`).join('');
  sw.querySelectorAll('button').forEach((b) => { b.onclick = () => draw(b.dataset.plan); });
  AKB.vHost.after(sw);

  /* Ranked on what the hour HAS TAKEN, not on what it needs: busy and short of
     drivers are different questions (Tuesday 18:00 was printed as the busiest
     hour when it was the twelfth). And the two "each time" figures are told
     apart: "94.5" here is the past, "118.5" in the table is the forecast. */
  const busy = [...cells].filter((c) => c.bookings_per_occurrence != null).sort((a, b) => b.bookings_per_occurrence - a.bookings_per_occurrence)[0];
  const top = short[0];
  glance(AKB.tilesHost, bandTiles([
    short.length ? { label: 'Extra driver-hours needed a week', hero: true, value: `${fmt(Math.ceil(extra))} h`,
      sub: people(extra) != null ? `the hours of ${countOf(Math.ceil(people(extra)), 'driver')} (${fmt(each, 1)} h each)` : 'over the hours that are short' }
      : { label: 'Driver-hours to spare a week', hero: true, value: `${fmt(sum(spare), sum(spare) < 10 ? 1 : 0)} h`,
        sub: !spare.length ? 'no hour has half a driver to spare'
          : people(sum(spare)) >= 1 ? `about ${countOf(Math.floor(people(sum(spare))), 'driver')} at ${fmt(each, 1)} h each` : 'less than one driver\u2019s week' },
    { label: `Bookings planned for, ${mon}`, value: fmt(plan.target), sub: d.target_low != null ? `forecast range ${fmt(d.target_low)} to ${fmt(d.target_high)}` : 'no range can be given' },
    { label: 'Hours short of drivers', value: `${fmt(short.length)} of ${fmt(cells.length)}`, sub: spare.length ? `${fmt(spare.length)} with drivers to spare` : 'none with drivers to spare' },
    top ? { label: 'Biggest gap', html: `<a class="ent" href="${slotLink(top)}">${hourName(top)}</a>`, sub: `${signed(top.driver_gap, { d: 1 })} drivers: ${fmt(top.drivers_needed, 1)} needed, ${fmt(top.drivers_per_occurrence, 1)} now` }
      : { label: 'Biggest gap', na: 'no hour is short at this figure' },
    busy ? { label: 'Busiest hour lately', html: `<a class="ent" href="${slotLink(busy)}">${hourName(busy)}</a>`, sub: `had ${fmt(busy.bookings_per_occurrence, 1)} bookings on average` }
      : { label: 'Busiest hour lately', na: 'no hour has enough history' },
  ]).tiles);

  if (d.forecast_kind === 'extrapolation') {
    root.append(note(`${mon} is past the third forecast month: its total is the trend line carried on. Read the hours below as a pattern, not as a plan.`, 'err'));
  }
  hoursTable(root, d, cells, short, spare, mon);
  weekMap(root, d, cells);
  weekCharts(root, cells, short, mon);
  capacityAbsence(root, d, cells);
}

/* ── 01 · the hours ────────────────────────────────────────────────────────
   One table where there were three: "Add people here" and "Every hour, with
   the arithmetic" repeated the same top rows, and "Cover to spare here" was an
   empty section saying there was none. Every hour of the week is in it, the
   largest gap first, folded after ten. */
function hoursTable(root, d, cells, short, spare, mon) {
  const p = panel(short.length ? 'Hours to add drivers' : spare.length ? 'Hours with drivers to spare' : 'Every hour of the week',
    `${mon}, ${short.length ? 'the largest gap' : 'the most to spare'} first. Press an hour to see who works it.`, 'cap-hours-table');
  root.append(p.panel);
  const rows = [...cells].sort((a, b) => (short.length ? (b.driver_gap ?? -99) - (a.driver_gap ?? -99) : (a.driver_gap ?? 99) - (b.driver_gap ?? 99)));
  const word = (r) => (isShort(r) ? 'add' : isSpare(r) ? 'to spare' : 'even');
  foldRows(p.body, tableFrom(rows, [
    { label: 'Hour', key: '_s', sortValue: (r) => r.dow * 24 + r.hour,
      render: (r) => `<a class="ent" href="${slotLink(r)}">${DOW[r.dow].slice(0, 3)}\u00a0${hhmm(r.hour)}</a>${r.thin ? ' <span class="tag">little history</span>' : ''}` },
    { label: 'Drivers to add', key: 'driver_gap', num: true,
      render: (r) => (r.driver_gap == null ? '—' : `${esc(signed(r.driver_gap, { d: 1 }))} <span class="dim">${word(r)}</span>`) },
    { label: 'Drivers needed', key: 'drivers_needed', num: true, render: (r) => (r.drivers_needed == null ? '—' : fmt(r.drivers_needed, 1)) },
    { label: 'Drivers now', key: 'drivers_per_occurrence', num: true, render: (r) => fmt(r.drivers_per_occurrence, 1) },
    { label: 'Bookings expected each week', key: 'expected_per_occurrence', num: true, render: (r) => fmt(r.expected_per_occurrence, 1) },
    { label: 'Bookings per driver', key: 'bookings_per_driver', num: true, render: (r) => (r.bookings_per_driver == null ? '—' : fmt(r.bookings_per_driver, 1)) },
    { label: 'Most drivers seen', key: 'most_drivers_seen', num: true, render: (r) => (r.most_drivers_seen == null ? '—' : fmt(r.most_drivers_seen)) },
    { label: `Times in ${mon}`, key: 'occurrences_next', num: true, render: (r) => (r.occurrences_next == null ? '—' : fmt(r.occurrences_next)) },
    { label: 'Bookings a month', key: 'expected_month', num: true, render: (r) => fmt(r.expected_month) },
    { label: 'Share of month', key: 'share_pct', num: true, render: (r) => (r.share_pct == null ? '—' : `${r.share_pct}%`) },
  ], { compact: true, sortable: true, sortId: 'cells' }), { shown: 10, total: rows.length, noun: 'hour', key: 'cap-cells' });
  /* The panel for spare cover was empty at every planning figure above the
     recent rate; one line says so, or names the hours. */
  const line = el('p', 'cap');
  line.dataset.fx = 'keep';
  line.textContent = !short.length ? 'No hour is short of drivers at this figure.'
    : spare.length ? `${countOf(spare.length, 'hour')} ${plural(spare.length, 'has', 'have')} drivers to spare: ${spare.slice(0, 3).map((r) => `${hourName(r)} (${fmt(-r.driver_gap, 1)})`).join(', ')}${spare.length > 3 ? ' and others' : ''}. Move drivers from there before adding any.`
      : 'No hour has drivers to spare at this figure, so nobody can be moved from one hour to another.';
  p.body.append(line);
  /* 149 of 166 short hours had once carried the drivers the forecast needs:
     the gap is the average turnout, not the fleet's reach. */
  const reached = short.filter((r) => r.most_drivers_seen != null && r.most_drivers_seen >= r.drivers_needed).length;
  if (reached) {
    p.body.append(el('p', 'cap', `${fmt(reached)} of the ${fmt(short.length)} short ${plural(short.length, 'hour')} ${plural(reached, 'has', 'have')} had that many drivers at least once in the last ${fmt(d.window_days)} days.`));
  }
  if (cells.length < 168) {
    p.body.append(el('p', 'cap', `${countOf(168 - cells.length, 'hour')} of the week had no booking in the last ${fmt(d.window_days)} days, so nothing is worked out for ${plural(168 - cells.length, 'it', 'them')}.`));
  }
  p.body.append(el('p', 'cap', `"Drivers now" is the average number of drivers with a booking in that hour over the last ${fmt(d.window_days)} days; a week with none counts as none. ${esc(d.caveat || '')}`));
}

/* ── 02 · the week ───────────────────────────────────────────────────────── */
function weekMap(root, d, cells) {
  const p = panel('Drivers needed, every hour of the week', 'The stronger the shade, the more drivers needed. Press an hour to open it.', 'cap-map');
  root.append(p.panel);
  /* A cell with no need worked out stays ABSENT, not nought. */
  heatmap(p.body, cells.map((c) => ({ dow: c.dow, h: c.hour, trips: c.drivers_needed })), { unit: 'drivers needed', valueFmt: (v) => fmt(v, 1),
    gapLabel: 'no need worked out: no driver or no booking in this hour',
    onClick: (c) => { location.hash = href('slot', String(c.dow), String(c.h)); } });
  const k = cells.filter((c) => c.drivers_needed != null && c.drivers_per_occurrence > 0).map((c) => c.drivers_needed / c.drivers_per_occurrence);
  const lo = k.length ? Math.min(...k) : null, hi = k.length ? Math.max(...k) : null;
  /* The multiplier is one number on the live answer; said only when it is. */
  if (lo != null && hi / lo < 1.05) {
    p.body.append(el('p', 'cap', `Every hour needs about ${fmt((lo + hi) / 2, 2)} times the drivers it has now, so this is also the pattern of today\u2019s cover.`));
  }
}

/* ── 03 · by hour of day and by weekday ──────────────────────────────────── */
function weekCharts(root, cells, short, mon) {
  const g = el('div', 'grid g2'); root.append(g);
  const hp = panel('Drivers working now and drivers needed, by hour of day', 'The seven days of the week added together.', 'cap-hours');
  const wp = panel('Driver-hours to add, by weekday', `Over the hours that are short. Hatched: a projection for ${mon}.`, 'cap-week');
  g.append(hp.panel, wp.panel);
  if (!cells.length) { empty(hp.body, 'No hour has enough history to size.'); empty(wp.body, 'No hour has enough history to size.'); return; }
  const byH = Array.from({ length: 24 }, (_, h) => {
    const mine = cells.filter((c) => +c.hour === h);
    const now = mine.reduce((a, c) => a + (+c.drivers_per_occurrence || 0), 0);
    const need = mine.filter((c) => c.drivers_needed != null).reduce((a, c) => a + +c.drivers_needed, 0);
    return { x: hhmm(h), now: +now.toFixed(1), need: +need.toFixed(1), none: !mine.length };
  });
  const hc = el('div'); hp.body.append(hc);
  gapBars(hc, byH, { x: 'x', y: 'now', label: 'driver-hours worked now, a week', color: '--ink', gapKey: 'none',
    gapLabel: 'no history for this hour', bucketNoun: 'hours', inProgress: false, secondary: 'need',
    secondaryLabel: 'driver-hours needed, a week', secondaryLine: { color: '--grey', label: 'needed' }, valueFmt: (v) => fmt(v, 1) });
  hp.body.append(el('div', 'legend', legendHtml([['lg-ink', 'bars: drivers working now'], ['lg-grey', 'line: drivers needed']])));
  if (!short.length) { empty(wp.body, 'No hour is short of drivers at this figure.'); return; }
  /* The same short hours the first tile adds up, so the seven columns add to
     its figure. */
  const byD = DOW.map((name, dow) => ({ x: name, gap: +short.filter((c) => +c.dow === dow).reduce((a, c) => a + +c.driver_gap, 0).toFixed(1) }));
  gapBars(wp.body, byD, { x: 'x', y: 'gap', label: 'driver-hours to add', color: '--ink', gapKey: '__none', bucketNoun: 'weekdays',
    inProgress: false, hatchIf: () => true, hatchNote: `a projection for ${mon}, not a measurement`, valueFmt: (v) => fmt(v, 1) });
}

function capacityAbsence(root, d, cells) {
  const host = el('div'); root.append(host);
  const thin = cells.filter((c) => c.thin).length;
  absenceBand(host, [
    { label: 'Scheduled drivers (rota)', hl: true, fig: null, none: 'Not in any feed',
      why: 'No platform sends a schedule. Every gap is against who turned up.' },
    { label: 'What a driver could do', fig: null, none: 'Not measured', why: 'Bookings per driver is what they have been doing, not a limit.' },
    { label: 'Hours with too little history', fig: fmt(thin), why: thin ? `Worked fewer than four times in ${fmt(d.window_days)} days: not counted as short.` : `Every hour was worked at least four times in ${fmt(d.window_days)} days.` },
  ]);
  const links = el('p', 'cap');
  links.dataset.fx = 'keep';   // links, not an explanation: never cut to one line
  links.innerHTML = `See also: <a class="lnk" href="${href('forecast')}">Forecast</a>, where the planning figure comes from · `
    + `<a class="lnk" href="${href('supply')}">Online time</a>, hours with drivers and no trips · `
    + `<a class="lnk" href="${href('retention')}">Joiners and leavers</a> · <a class="lnk" href="${href('playbook')}">What to do about it</a>`;
  root.append(links);
}

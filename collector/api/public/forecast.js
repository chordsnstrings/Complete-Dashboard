/* Bookings forecast: how many bookings to plan for, and how sure that is.
   ──────────────────────────────────────────────────────────────────────────
   Rebuilt in the side stage (2026-12-25) from the audit's mockup. What was
   wrong was not the arithmetic but which figure the reader was given. January
   2027 was "near 27,800" in the headline (the same month last year, scaled),
   32,800 in the day-by-day plan under it, and 32,800 on Driver cover — three
   readings of one month. There is ONE PLANNING FIGURE now: the trend method's,
   d.forecast[0], which the route also spreads over the days (`daily`) and
   /api/capacity spreads over the hours. The other method stands beside it as
   a cross-check, each with its own range.

   What the page has always been careful about, and still is:

   THE RANGE IS DRAWN. A point estimate on nine months of a recovering series
   is a number with a range around it wide enough to change what you would do.

   THE MONTHS IT DOES NOT USE ARE NAMED. Bookings ran at 30,000 a month until
   February 2026 and 6,987 in March; a line through that drop predicts a
   recovery nothing supports.

   THE FORECAST IS SCORED, against the months it could have been asked for and
   against the month in progress, and the losing method's score is printed too.

   THE COMPARISON IS WITH THE SAME MONTH A YEAR EARLIER, never with last month.
   Dubai has a season, and month on month cannot tell a season from a trend.

   A FLEET THAT SHRANK IS NOT A FLEET THAT GOT QUIETER. Bookings are cars times
   the work each one does, so every year-on-year row carries both halves.

   Taken out in the rebuild: the twelve-month total (9 of its 12 months are the
   line carried on, and it said 584,400 as though somebody had forecast it) and
   those nine months' bars, which were the tallest on the chart. The months
   stay in the table, folded and named for what they are. */

import { fmt, barChart, scatter, drawnAs } from './charts.js';
import { el, esc, panel, loading, tableFrom, kpiRow, note, pill, dayStr,
  countOf, plural, sourceLabel, signed, verdict, foldRows } from './ui.js';
import { q, href, hrefFilter, state } from './data.js';
import { glance, glanceBand, bandTiles, absenceBand, pageFoot } from './ui.js';
import { monthYear } from './tz.js';

/* "Jan 2027", never "Jan 27": that reads as the 27th of January, and beside
   it "Dec 24" really is the 24th of December. */
const MONTH = (m) => monthYear(String(m).slice(0, 7));
/* In a table cell the month stays on one line. */
const MT = (m) => MONTH(m).replace(' ', '\u00a0');
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TREND = 'Trend method', LAST_YEAR = 'Same-month-last-year method', REPEAT = 'Average of the last three months';
/* A ratio reads better as the percentage move it is. */
const movePct = (r) => (r == null ? null : Math.round((r - 1) * 1000) / 10);
const moveStr = (r) => (r == null ? '—' : signed(movePct(r), { unit: '%', d: 1 }));
const range = (r) => (r && r.low != null ? `${fmt(r.low)} to ${fmt(r.high)}` : null);
const DIRECTION = { up: 'busier than usual', down: 'quieter than usual',
  mixed: 'pulled both ways', neutral: 'about normal' };
/* The server's reasons name a month as "2025-01" and a platform by its key.
   Said here the way the rest of the page says them. */
const plain = (t) => esc(String(t || '')
  .replace(/\b20\d\d-\d\d\b/g, (m) => MONTH(m))
  .replace(/\b(uber|bolt|yango|hotel|careem|cabman)\b/g, (k) => sourceLabel(k)));
/* A platform that ran in only one of the two months. The change printed is over
   the two TOTALS (the route's own sentence said it was over the shared
   platforms, which is `like_ratio`), so the other one is given here. */
const differ = (r) => `${[...(r.new_channels || []), ...(r.lost_channels || [])].map((c) => sourceLabel(c.platform)).join(' and ')} ran in only one of the two months.`
  + (r.like_ratio != null ? ` Over the platforms both months have, the change is ${moveStr(r.like_ratio)}.` : '');
/* Do two ranges miss each other altogether? Only that is a disagreement the
   reader has to be warned about; two points inside each other's range are not. */
const apart = (a, b) => !!a && !!b && a.low != null && b.low != null && (a.low > b.high || a.high < b.low);

export async function renderForecast(root) {
  root.innerHTML = '';
  loading(root);
  const d = await q('/api/forecast', { horizon: 12 });
  root.innerHTML = '';
  if (!d.ok) { refused(root, d); return; }

  const next = d.forecast[0];
  const seas = d.seasonal && d.seasonal.ok ? d.seasonal : null;
  const lastYear = new Map((seas?.forecast || []).map((r) => [r.m, r]));
  const sNext = lastYear.get(next.m)?.point != null ? lastYear.get(next.m) : null;
  const D = { d, next, seas, lastYear, sNext, ip: d.in_progress, sdy: d.same_days_year_ago };

  forecastGlance(root, D);
  nextMonths(root, D);
  accuracy(root, D);
  byMonth(root, D);
  dayByDay(root, D);
  monthSoFar(root, D);
  yearOnYear(root, D);
  tourism(root, D);
  calendar(root, D);
  forecastAbsence(root, D);
}

/* Name the filter that produced the refusal. `#forecast?platform=bolt`
   rendered "No booking has ever been collected." — a claim about the whole
   fleet, on a page describing one platform. */
function refused(root, d) {
  const who = [state.platform && sourceLabel(state.platform), state.fleet && sourceLabel(state.fleet)].filter(Boolean);
  const box = el('div', 'empty');
  box.innerHTML = `<b>Not enough to forecast from</b>${
    who.length
      ? `${esc(who.join(', '))}: ${plain(d.reason || 'nothing to draw a trend through.')} `
        + 'That is about this selection, not about the whole fleet.'
      : plain(d.reason || '')}`;
  root.append(box);
  if (who.length) {
    const links = el('p', 'cap');
    links.innerHTML = `<a class="lnk" href="${hrefFilter('forecast', { platform: '', fleet: '' })}">Forecast the whole fleet</a>`
      + (state.platform ? ` · <a class="lnk" href="${href('sources')}">why this platform has no bookings</a>` : '');
    root.append(links);
  }
  if (d.months_used?.length) root.append(note(`Months that would have been used: ${d.months_used.map(MONTH).join(', ')}.`));
}

/* ── 00 ────────────────────────────────────────────────────────────────────
   The planning figure and its range, the cross-check and ITS range, the month
   so far (counted, with what it is on track for in the line under it — the
   tile used to print the projection under the words "so far"), the same days
   last year, and how wrong the method has been. "27,800 to 32,800" is gone:
   it was the two methods' points, printed as though it were a range. */
function forecastGlance(root, { d, next, sNext, ip, sdy }) {
  const AKB = glanceBand(root, `next month: ${MONTH(next.m)}`);
  const err = d.model_scores?.mean_abs_pct || {};
  const scored = d.model_scores?.n || 0;
  const best = ['line', 'seasonal', 'flat'].filter((k) => err[k] != null).sort((a, b) => err[a] - err[b])[0];
  const split = apart(next, sNext);
  const weak = (+d.r2 || 0) < 0.5 || d.n < 4 || d.beats_flat === false;
  verdict(AKB.vHost, {
    claim: weak ? `Plan ${MONTH(next.m)} on about ${fmt(next.point)} bookings, and treat it as a guess`
      : `Plan ${MONTH(next.m)} on ${fmt(next.point)} bookings${range(next) ? `; anywhere from ${range(next)} is possible` : ''}`,
    sub: `This is the trend method${best === 'line' ? `, the closest of the three over the ${countOf(scored, 'month')} that can be checked` : ''}. `
      + (sNext ? `The same month last year, scaled, says ${fmt(sNext.point)}.` : 'No second method can be built for this month.'),
    recommend: split ? 'the two methods disagree by more than their ranges. Do not plan on either alone.'
      : range(next) ? `build the rota for ${fmt(next.point)}, and know what you would do at ${fmt(next.low)} and at ${fmt(next.high)}.` : null,
  });
  /* What to do stays on the page: focus.js folds a sentence over fifteen words
     behind the panel's notes, and this one is the point of the first screen. */
  const rec = AKB.vHost.querySelector('.vdct-rec');
  if (rec) rec.dataset.fx = 'keep';
  glance(AKB.tilesHost, bandTiles([
    { label: `${MONTH(next.m)}, trend method`, hero: true, value: fmt(next.point), sub: range(next) ? `range ${range(next)}` : 'no range can be given' },
    sNext ? { label: `${MONTH(next.m)}, same month last year`, value: fmt(sNext.point), sub: range(sNext) ? `range ${range(sNext)}` : 'no range can be given' }
      : { label: `${MONTH(next.m)}, same month last year`, na: 'too few months can be compared with the year before' },
    ip ? { label: `${MONTH(ip.m)} so far`, value: fmt(ip.trips_so_far), sub: `${countOf(ip.days_so_far, 'whole day')}; on track for ${fmt(ip.projected)}` }
      /* On the 1st nothing is counted yet, and the list starts at the month
         after: on 1 January 2027 the page had no figure for January at all. */
      : d.current_month?.point != null ? { label: `${MONTH(d.current_month.m)}, trend method`, value: fmt(d.current_month.point),
        sub: `${range(d.current_month) ? `range ${range(d.current_month)}; ` : ''}no whole day has been collected yet` }
        : { label: 'The month so far', na: 'no whole day of the current month has been collected yet' },
    sdy ? { label: `Against the same ${sdy.through_day} days of ${MONTH(sdy.ly_m)}`, value: moveStr(sdy.ratio), sub: `${fmt(sdy.trips_so_far)} against ${fmt(sdy.ly_same_days)}` }
      : { label: 'Against the same days last year', na: 'last year\u2019s same days cannot be compared' },
    err.line != null ? { label: 'Trend method, average error', value: `${err.line}%`, sub: `over the ${countOf(scored, 'month')} that can be checked` }
      : { label: 'Trend method, average error', na: 'no month can be checked yet' },
  ]).tiles);
  if (!d.beats_flat) {
    root.append(note(`The trend follows less than half of the movement between months. On this evidence, "next month repeats the last three" `
      + `(${fmt(d.flat_baseline)} bookings) is as good a plan, and easier to defend.`, 'err'));
  }
}

/* ── 01 · the next three months, both methods ──────────────────────────────
   One row per month carrying BOTH methods and both ranges, and a word where
   the two cannot both be right. March 2027 is six-fold apart (38,600 against
   6,100) because last March is itself after the drop: the page printed the
   pair and said nothing. */
function nextMonths(root, { d, lastYear }) {
  const three = d.forecast.filter((r) => r.kind === 'forecast').length;
  const p = panel(three === 3 ? 'The next three months' : `The next ${countOf(three, 'month')}`, 'Bookings expected, by each method, with its range.', 'fc-months');
  root.append(p.panel);
  const care = (r) => {
    const s = lastYear.get(r.m);
    const out = [];
    if (apart(r, s)) out.push('the methods disagree; do not plan on either alone');
    if (s?.base_post_break) out.push(`${MONTH(s.base_m)} already had the drop in it, so the last-year method counts the drop twice`);
    if (r.kind !== 'forecast') out.push('past the forecast: the line carried on');
    return out.join('; ');
  };
  const cell = (r) => (r == null || r.point == null ? null : r.point);
  foldRows(p.body, tableFrom(d.forecast.map((r) => { const s = lastYear.get(r.m); return { ...r, _s: cell(s), _sr: range(s), _base: s?.base ?? null, _why: s?.reason, _bm: s?.base_m }; }), [
    { label: 'Month', key: 'm', render: (r) => MT(r.m) },
    { label: TREND, key: 'point', num: true, render: (r) => `<b>${fmt(r.point)}</b>` },
    { label: 'Trend range', key: '_r', num: true, render: (r) => range(r) || '—' },
    { label: LAST_YEAR, key: '_s', num: true,
      render: (r) => (r._s != null ? fmt(r._s) : `<span class="ent-off" title="${plain(r._why || 'no month a year earlier')}">no figure</span>`) },
    { label: 'Last-year range', key: '_sr', num: true, render: (r) => r._sr || '—' },
    { label: 'Bookings a year earlier', key: '_base', num: true,
      render: (r) => (r._base == null ? '—' : `${fmt(r._base)} <span class="dim">${esc(MONTH(r._bm))}</span>`) },
    { label: REPEAT, key: 'flat', num: true, render: (r) => fmt(r.flat) },
    { label: 'Read with care', key: '_care', render: (r) => esc(care(r)) || '<span class="dim">—</span>' },
  ], { compact: true, cards: true }), { shown: three || 3, total: d.forecast.length, noun: 'month', key: 'fc-months' });
  p.body.append(el('p', 'cap', `${TREND}: a straight line through the ${countOf(d.n, 'whole month')} since ${d.break ? cutAt(d) : 'the record began'}. `
    + `${LAST_YEAR}: last year\u2019s bookings times how this fleet has run against last year. `
    + 'If months keep behaving as they have, about 19 in 20 fall inside the range. The months past the third are the trend line carried on, not a forecast.'));
}

/* ── 02 · how wrong each has been ────────────────────────────────────────── */
function accuracy(root, { d }) {
  const ms = d.model_scores;
  if (!ms) return;
  const p = panel('How accurate each method has been', 'Each month forecast from only the months before it, then checked.', 'fc-scores');
  root.append(p.panel);
  const NAME = { line: 'the trend method', seasonal: 'the same-month-last-year method', flat: 'the average of the last three months' };
  if (ms.rows?.length) {
    const off = (k) => (r) => (r[k] == null ? '—' : signed(r[k], { unit: '%' }));
    const err = ms.mean_abs_pct || {};
    const mean = (k) => (err[k] == null ? '—' : `<b>${err[k]}%</b>`);
    p.body.append(tableFrom(ms.rows, [
      { label: 'Month', key: 'm', render: (r) => MT(r.m) },
      { label: 'Actual bookings', key: 'actual', num: true, render: (r) => fmt(r.actual) },
      { label: TREND, key: 'line', num: true, render: (r) => fmt(r.line) },
      { label: 'Trend error', key: 'line_err_pct', num: true, render: off('line_err_pct') },
      { label: LAST_YEAR, key: 'seasonal', num: true, render: (r) => fmt(r.seasonal) },
      { label: 'Last-year error', key: 'seasonal_err_pct', num: true, render: off('seasonal_err_pct') },
      { label: REPEAT, key: 'flat', num: true, render: (r) => fmt(r.flat) },
      { label: 'Three-month error', key: 'flat_err_pct', num: true, render: off('flat_err_pct') },
    ], { compact: true, foot: { label: 'Average error, either way', line_err_pct: mean('line'), seasonal_err_pct: mean('seasonal'), flat_err_pct: mean('flat') } }));
    const best = ['line', 'seasonal', 'flat'].filter((k) => err[k] != null).sort((a, b) => err[a] - err[b])[0];
    const say = el('p', 'cap');
    say.dataset.fx = 'keep';
    /* Printed whichever way it falls: the page plans on the trend method, and
       says so when another has been closer. */
    say.innerHTML = `<b>Over the ${countOf(ms.n, 'month')} that can be checked, ${NAME[best]} has been the closest: ${err[best]}% out on average.</b> `
      + `Trend ${err.line}%, same month last year ${err.seasonal}%, last three months ${err.flat}%. `
      + (best === 'line' ? 'That is why this page plans on it. ' : 'This page and Driver cover still plan on the trend method, so that both say one figure. ')
      + `${fmt(ms.n)} ${plural(ms.n, 'month is', 'months are')} few, so both methods stay on the page. A plus means the method said too many.`;
    p.body.append(say);
  } else {
    p.body.append(note('No month can be checked yet. A method can only be checked on a finished month that has a month a year earlier to compare with, '
      + 'and enough such months before it.'));
  }
  const fit = d.r2 == null ? null : d.r2 >= 0.8 ? 'good' : d.r2 >= 0.5 ? 'fair' : 'weak';
  if (fit) {
    p.body.append(el('p', 'cap', `Fit of the trend line: ${fit}. It follows ${Math.round(d.r2 * 100)}% of the movement between the months used, and a typical month sits ${fmt(d.typical_error)} bookings off it.`));
  }
  if (ms.unscorable?.length) {
    p.body.append(el('p', 'cap', `${countOf(ms.unscorable.length, 'month')} could not be checked: too few earlier months had a month a year before them to compare with.`));
  }
}

/* ── 03 · observed and forecast on one axis ────────────────────────────────
   One chart where there were two. The three forecast months only, each with
   its range; the month in progress at its WHOLE days, the same count as the
   tile above (its row said 17,943 with today's part day in it, the tile
   17,718). */
/* Was the month the trend starts at a sharp fall? Only then is it "the drop". */
const fell = (d) => !!d.break && d.break.change_pct != null && d.break.change_pct <= -20;
const cutAt = (d) => (fell(d) ? `the ${MONTH(d.break.to)} drop` : MONTH(d.break.to));

function byMonth(root, { d, ip }) {
  const drop = fell(d);
  const used = new Set(d.months_used);
  const whole = (m) => (ip && m.m === ip.m ? { ...m, trips: ip.trips_so_far, _days: ip.days_so_far } : m);
  const hist = (d.observed || []).filter((m) => !m.no_data).map(whole);
  const fc = d.forecast.filter((r) => r.kind === 'forecast');
  /* The caption names the treatment the chart DRAWS (charts.js drawnAs). */
  const p = panel('Bookings by month, observed and forecast',
    `${drawnAs('projected') === 'hatched' ? 'Hatched bars are forecast' : 'The last bars are forecast'}: the trend method, with its range.`, 'fc-year');
  root.append(p.panel);
  const chart = el('div'); p.body.append(chart);
  barChart(chart, [
    ...hist.map((m) => ({ label: MONTH(m.m), n: m.trips, kind: m.partial_month || m._days ? 'partial' : used.has(m.m) ? 'fitted' : 'excluded' })),
    ...fc.map((f) => ({ label: MONTH(f.m), n: f.point, kind: 'forecast', lo: f.low, hi: f.high })),
  ], { x: 'label', y: 'n', label: 'bookings', lo: 'lo', hi: 'hi', projected: (r) => r.kind === 'forecast',
    colorFor: (r) => ({ fitted: '--b500', excluded: '--grey', partial: '--grey', forecast: '--s3' }[r.kind] || '--b400') });
  p.body.append(el('div', 'legend', [
    ['--b500', `used in the trend (${countOf(d.n, 'month')})`],
    ['--grey', d.break ? `not used: before ${cutAt(d)}, or not a whole month` : 'not used: not a whole month'],
    ['--s3', 'forecast; the thin line is its range', true],
  ].map(([c, t, proj]) => `<span><i class="sw${proj ? ' sw-proj' : ''}" style="background:var(${c})"></i>${esc(t)}</span>`).join('')));

  if (d.break) {
    const n = el('div', 'note');
    n.dataset.fx = 'keep';
    /* Three facts, each said only where it holds (review, 2026-12-25). The cut
       is where one line stops fitting (src/forecast.js regimeWindow), not
       always a drop: a series that trebled in the autumn was cut at a 3% move
       and told its bookings "have not come back to the old level". And the
       closed airspace belongs to March 2026, not to whatever month the cut
       falls in. */
    const shock = (d.tourism?.context || []).find((c) => c.kind === 'shock' && (c.m === d.break.to || c.m === d.break.from));
    const old = (d.observed || []).find((m) => m.m === d.break.from)?.trips;
    const since = (d.observed || []).filter((m) => used.has(m.m)).map((m) => +m.trips);
    const below = drop && old != null && since.length > 0 && Math.max(...since) < old;
    n.innerHTML = `<b>Why the trend starts in ${esc(MONTH(d.break.to))}.</b> ${drop ? `Bookings moved ${signed(d.break.change_pct, { unit: '%' })} between `
      + `${esc(MONTH(d.break.from))} and ${esc(MONTH(d.break.to))}${below ? ' and have not come back to the old level' : ''}` : 'One line does not fit the months before it and the months after it'}, so the `
      + `${countOf((d.months_excluded || []).length, 'earlier month')} ${plural((d.months_excluded || []).length, 'is', 'are')} not used.`
      + (shock ? ' Regional conflict had closed airspace and cut travel to Dubai.' : '');
    p.body.append(n);
  }

  /* What the trend is made of: each driver doing more, or more drivers. */
  const withD = hist.filter((m) => m.drivers != null && m.drivers > 0);
  if (!withD.length) return;
  const per = (m) => (m._days || !m.drivers ? null : m.trips / m.drivers);
  foldRows(p.body, tableFrom([...withD].reverse(), [
    { label: 'Month', key: 'm', render: (m) => MT(m.m) + (m._days ? ` <span class="tag dim">${countOf(m._days, 'whole day')}</span>` : m.partial_month ? ' <span class="tag dim">part month</span>' : '') },
    { label: 'Bookings', key: 'trips', num: true, render: (m) => fmt(m.trips) },
    { label: 'Drivers with a booking', key: 'drivers', num: true, render: (m) => fmt(m.drivers) },
    { label: 'Cars with a booking', key: 'vehicles', num: true, render: (m) => (m.vehicles == null ? '—' : fmt(m.vehicles)) },
    { label: 'Bookings per driver', key: '_pd', num: true, sortValue: per,
      render: (m) => (per(m) == null ? '<span class="dim" title="the month is not finished">—</span>' : fmt(per(m), 1)) },
    { label: 'Used in the trend', key: '_u', sortValue: (m) => (used.has(m.m) ? 1 : 0), render: (m) => (used.has(m.m) ? 'yes' : '<span class="dim">no</span>') },
  ], { compact: true, sortable: true, sortId: 'fcmonths', defaultSort: { key: 'm', dir: 'desc' } }), { shown: 6, total: withD.length, noun: 'month', key: 'fc-hist' });
  const fitted = withD.filter((m) => used.has(m.m));
  if (fitted.length >= 2) {
    const a = fitted[0], z = fitted[fitted.length - 1];
    const dMove = Math.round((z.drivers / a.drivers - 1) * 100), pMove = Math.round((per(z) / per(a) - 1) * 100);
    p.body.append(el('p', 'cap', `From ${MONTH(a.m)} to ${MONTH(z.m)} the number of drivers moved ${signed(dMove, { unit: '%' })} and each driver\u2019s bookings ${signed(pMove, { unit: '%' })}. `
      + (Math.abs(pMove) > Math.abs(dMove) ? 'The growth is mostly each driver doing more, and that has a ceiling.' : 'The growth is mostly more drivers, and it stops when hiring stops.')));
  }
}

/* ── 04 · next month's days ──────────────────────────────────────────────── */
function dayByDay(root, { d, next }) {
  if (!d.daily?.length) return;
  const p = panel(`${MONTH(d.next_month)}, day by day`, `The planning figure of ${fmt(next.point)} shared out by weekday.`, 'fc-days');
  root.append(p.panel);
  /* One colour. Friday and Saturday wore another with nothing to say why, and
     the weekend has been Saturday and Sunday since 2022. */
  const chart = el('div'); p.body.append(chart);
  barChart(chart, d.daily.map((x) => ({ label: `${+x.day.slice(8)} ${DOW[x.dow].slice(0, 3)}`, n: x.expected })), { x: 'label', y: 'n', label: 'expected bookings' });
  const hi = [...d.daily].sort((a, b) => b.expected - a.expected)[0];
  const lo = [...d.daily].sort((a, b) => a.expected - b.expected)[0];
  p.body.append(el('p', 'cap', `Busiest: ${dayStr(hi.day)}, ${fmt(hi.expected)}. Quietest: ${dayStr(lo.day)}, ${fmt(lo.expected)}. A day is no surer than its month.`));
  if (!d.weekday_shares) return;
  const by = new Map();
  for (const x of d.daily) { const a = by.get(x.dow) || { sum: 0, n: 0 }; a.sum += +x.expected; a.n += 1; by.set(x.dow, a); }
  const g = (r) => by.get(r.dow) || { sum: 0, n: 0 };
  p.body.append(tableFrom([...d.weekday_shares].sort((a, b) => a.dow - b.dow), [
    { label: 'Weekday', key: 'dow', render: (r) => DOW[r.dow] },
    { label: 'Expected per day', key: 'exp', num: true, render: (r) => (g(r).n ? fmt(g(r).sum / g(r).n, 0) : '—') },
    { label: `Days in ${MONTH(d.next_month)}`, key: 'ndays', num: true, render: (r) => fmt(g(r).n) },
    { label: 'Month total', key: 'tot', num: true, render: (r) => fmt(Math.round(g(r).sum)) },
    { label: 'Average lately', key: 'mean', num: true, render: (r) => fmt(r.mean, 1) },
    { label: 'Share of a week', key: 'share', num: true, render: (r) => `${(r.share * 100).toFixed(1)}%` },
    { label: 'Weeks averaged', key: 'n', num: true },
  ], { compact: true, foot: { label: 'Month', ndays: fmt(d.daily.length), tot: fmt(Math.round(d.daily.reduce((a, x) => a + +x.expected, 0))) } }));
  p.body.append(el('p', 'cap', `Each day is a rounded share of ${fmt(next.point)}, so the days can add up to a few bookings more or less. "Average lately" is what that weekday did over the last complete weeks.`));
}

/* ── 05 · the month in progress ──────────────────────────────────────────── */
function monthSoFar(root, { ip, sdy }) {
  if (!ip) return;
  const p = panel(`${MONTH(ip.m)} so far`, 'What the month in progress says about the forecast made for it.', 'fc-inprogress');
  root.append(p.panel);
  p.body.append(kpiRow([
    { label: 'Bookings so far', value: fmt(ip.trips_so_far), sub: `${ip.days_so_far} whole ${plural(ip.days_so_far, 'day')} of ${ip.days_total}` },
    { label: 'Bookings per day', value: fmt(ip.per_day, 1), sub: 'over those whole days' },
    { label: 'On track for', value: fmt(ip.projected), sub: 'if the other days are like these' },
    sdy ? { label: 'On last year\u2019s pattern', value: fmt(sdy.projected), sub: `${MONTH(sdy.ly_m)} was ${(sdy.share_of_month_by_now * 100).toFixed(1)}% done by this day` } : null,
    sdy ? { label: `Against the same ${sdy.through_day} days of ${MONTH(sdy.ly_m)}`, value: moveStr(sdy.ratio), sub: `${fmt(sdy.trips_so_far)} against ${fmt(sdy.ly_same_days)}` } : null,
    ip.forecast != null ? { label: 'The trend method had said', value: fmt(ip.forecast),
      sub: ip.low != null ? `${ip.within_interval ? 'inside' : 'outside'} its range, ${range(ip)}` : null } : null,
  ]));
  p.body.append(el('p', 'cap', `Whole days only${ip.last_whole_day ? `, up to ${dayStr(ip.last_whole_day)}` : ''}. Today is still being collected and is not counted.`));
}

/* ── 06 · every month against the same month a year earlier ────────────────
   The refusals make it a comparison rather than an arithmetic operation. This
   record does not start at one date — Uber's first month is April 2025 — so
   January 2026 against January 2025 is Uber, Bolt and Yango against BOLT
   ALONE, and a 481% rise would be a fact about when collecting began.
   A refused pair still CARRIES its ratio (the route serves it so the refusal
   can quote it), which is why the filter asks `comparable` and not `ratio`. */
function yearOnYear(root, { d, ip, sdy }) {
  const yoy = Array.isArray(d.yoy) ? d.yoy : [];
  if (!yoy.length) return;
  /* The month in progress is not a row here: 24 days of December against all
     of last December read as a 41.5% fall. It is compared above, over the same
     days of both. */
  const usable = yoy.filter((r) => r.ratio != null && r.comparable !== 'no' && !(ip && r.m === ip.m));
  const no = yoy.filter((r) => r.comparable === 'no' && r.reason);
  const p = panel('Every month against the same month a year earlier', 'Bookings, split into the number of cars and what each car did.', 'fc-yoy');
  root.append(p.panel);
  if (usable.length) {
    const MOVED = { 'fleet size': 'the number of cars', 'work per vehicle': 'bookings per car' };
    p.body.append(tableFrom(usable, [
      { label: 'Month', key: 'm', render: (r) => MT(r.m)
        + (r.partial ? ' <span class="tag dim">part month</span>' : '')
        + (r.comparable === 'partly' ? ` <span class="tag" title="${esc(differ(r))}">platforms differ</span>` : '') },
      { label: 'Bookings', key: 'trips', num: true, render: (r) => fmt(r.trips) },
      { label: 'A year earlier', key: 'ly_trips', num: true, render: (r) => fmt(r.ly_trips) },
      { label: 'Change in bookings', key: '_ch', num: true, sortValue: (r) => r.ratio, render: (r) => moveStr(r.ratio) },
      { label: 'Active Cars', key: 'vehicles', num: true, render: (r) => fmt(r.vehicles) },
      { label: 'Cars a year earlier', key: 'ly_vehicles', num: true, render: (r) => fmt(r.ly_vehicles) },
      { label: 'Change in cars', key: '_vr', num: true, sortValue: (r) => r.vehicle_ratio, render: (r) => moveStr(r.vehicle_ratio) },
      { label: 'Bookings per car', key: '_pv', num: true, sortValue: (r) => r.per_vehicle, render: (r) => (r.per_vehicle == null ? '—' : fmt(r.per_vehicle, 1)) },
      { label: 'Per car a year earlier', key: '_lpv', num: true, sortValue: (r) => r.ly_per_vehicle, render: (r) => (r.ly_per_vehicle == null ? '—' : fmt(r.ly_per_vehicle, 1)) },
      { label: 'Change per car', key: '_ir', num: true, sortValue: (r) => r.intensity_ratio, render: (r) => moveStr(r.intensity_ratio) },
      { label: 'What moved it', key: '_lb', render: (r) => esc(r.split ? MOVED[r.split.led_by] || r.split.led_by : '—') },
    ], { compact: true, sortable: true, sortId: 'fcyoy', defaultSort: { key: 'm', dir: 'desc' } }));
    p.body.append(el('p', 'cap', 'An active car is one with at least one booking that month. Bookings are active cars times bookings per active car, so the change in cars times the change per car is the change in bookings.'
      + (ip && sdy ? ` ${MONTH(ip.m)} is not finished, so it is compared above, over the same days of both years.` : '')));
  } else p.body.append(note('No month in the record can be compared with the same month a year earlier yet.'));

  /* The refusals. At the start of any record every month's year-ago month is
     simply not there: one fact, said once. The rest get a row each. */
  const early = no.filter((r) => /record begins after it/.test(r.reason));
  const rest = no.filter((r) => !early.includes(r));
  if (no.length) {
    const rb = el('div', 'note');
    rb.dataset.fx = 'keep';
    rb.innerHTML = `<b>${countOf(no.length, 'month')} cannot be compared with the year before, and ${plural(no.length, 'is', 'are')} not shown as growth.</b>`
      + (early.length ? ` For ${fmt(early.length)} of them (${MONTH(early[0].m)} to ${MONTH(early[early.length - 1].m)}) nothing was collected a year earlier.` : '');
    p.body.append(rb);
  }
  if (rest.length) {
    foldRows(p.body, tableFrom(rest, [
      { label: 'Month', key: 'm', render: (r) => MT(r.m) },
      { label: 'Bookings', key: 'trips', num: true, render: (r) => fmt(r.trips) },
      { label: 'Bookings a year earlier', key: 'ly_trips', num: true, render: (r) => (r.ly_trips == null ? '—' : fmt(r.ly_trips)) },
      { label: 'Why it is not compared', key: 'reason', render: (r) => plain(r.reason) },
    ], { compact: true, cards: true }), { shown: 2, total: rest.length, noun: 'month', key: 'fc-notcompared' });
    p.body.append(el('p', 'cap', 'The platforms of both months are checked every time this page opens, so a month joins the table above by itself once the earlier one has them.'));
  }
}

/* ── 07 · Dubai's visitors ─────────────────────────────────────────────────
   The share of the movement each comparison explains, in words, including the
   one that is SUPPOSED to be low: how many cars run is the operator's
   decision, not the city's. */
function tourism(root, { d }) {
  const t = d.tourism;
  if (!t) return;
  const p = panel('Dubai\u2019s visitors and this fleet\u2019s bookings', 'Overnight visitors from abroad, published by Dubai\u2019s Department of Economy and Tourism.', 'fc-tourism');
  root.append(p.panel);
  const tb = p.body;
  if (t.ok) {
    const share = (x) => `${Math.round(x.r2 * 100)}%`;
    const read = (x) => (x.r2 >= 0.6 ? 'a clear link' : x.r2 >= 0.3 ? 'a weak link; a hint only' : 'too weak to build on');
    tb.append(kpiRow([
      { label: 'Tourism explains, of bookings per car', value: share(t.per_vehicle), sub: `${read(t.per_vehicle)}, over ${countOf(t.n, 'month')}` },
      { label: 'Tourism explains, of all bookings', value: share(t.bookings), sub: `${read(t.bookings)}, same months` },
      { label: 'Tourism explains, of the number of cars', value: share(t.vehicles), sub: 'low, as it should be: you decide it' },
      { label: 'Each million more visitors', value: signed(Math.round(t.per_vehicle.slope * 1000), {}), sub: 'Bookings per Active Car, on average' },
    ]));
    const dots = t.series.filter((r) => r.visitors != null && r.per_vehicle != null && t.months.includes(r.m));
    if (dots.length) {
      const sc = el('div');
      tb.append(sc);
      scatter(sc, dots.map((r) => ({ name: MONTH(r.m), mv: r.visitors / 1e6, per_vehicle: r.per_vehicle })), {
        x: 'mv', y: 'per_vehicle', label: 'name', xLabel: 'Dubai visitors that month, millions', yLabel: 'Bookings per Active Car',
        xFmt: (v) => `${(+v).toFixed(1)}m`, aria: 'Dubai visitors against bookings per active car, one dot per month',
      });
      tb.append(el('p', 'cap', `One dot per month, ${fmt(dots.length)} in all. A typical month sits ${fmt(t.per_vehicle.typical_error, 1)} bookings per car away from the average line.`));
    }
  } else tb.append(note(plain(t.reason || 'Too few months have both a published visitor figure and a booking count over the same platforms.')));

  if (t.series?.length) {
    const why = (m) => (t.excluded || []).find((e) => e.m === m)?.reason || '';
    const rows = t.series.filter((r) => r.trips).reverse();
    foldRows(tb, tableFrom(rows, [
      { label: 'Month', key: 'm', render: (r) => MT(r.m) + (r.partial_month ? ' <span class="tag dim">part month</span>' : '') },
      { label: 'Dubai visitors', key: 'visitors', num: true,
        render: (r) => (r.visitors == null ? `<span class="ent-off" title="${plain(r.reason)}">not published</span>` : fmt(r.visitors)) },
      { label: 'Bookings', key: 'trips', num: true, render: (r) => fmt(r.trips) },
      { label: 'Active Cars', key: 'vehicles', num: true, render: (r) => fmt(r.vehicles) },
      { label: 'Bookings per Active Car', key: 'per_vehicle', num: true, render: (r) => (r.per_vehicle == null ? '—' : fmt(r.per_vehicle, 1)) },
      { label: 'Used in the tourism comparison', key: '_in', render: (r) => (t.months?.includes(r.m) ? 'yes' : `<span class="dim" title="${plain(why(r.m))}">no</span>`) },
    ], { compact: true, sortable: true, sortId: 'fctour', defaultSort: { key: 'm', dir: 'desc' } }), { shown: 6, total: rows.length, noun: 'month', key: 'fc-tour' });
  }
  for (const a of (t.aggregates || [])) {
    const n = el('div', 'note');
    n.innerHTML = `<b>${esc(a.label)}: ${fmt(a.visitors)} visitors.</b> ${esc(a.note)}`;
    tb.append(n);
  }
  if (t.reconciliation?.length) {
    tb.append(el('p', 'cap', 'The visitor figures are typed in by hand; nothing here can read them from Dubai\u2019s tourism department. They are checked against the totals it published: '
      + t.reconciliation.map((c) => `${esc(c.label)} ${fmt(c.got)} against ${fmt(c.expect)} published (${c.ok ? 'agrees' : 'DOES NOT AGREE'})`).join('; ') + '.'));
  }
  for (const c of (t.context || [])) {
    const n = el('div', 'note');
    n.innerHTML = `<b>${esc(c.headline)}.</b> ${esc(c.detail)}`;
    tb.append(n);
  }
}

/* ── 08 · the calendar names events and moves no number ────────────────────
   A line over nine months cannot know that Ramadan moves about eleven days
   earlier every year. The calendar was researched automatically, and the same
   question asked a second way returned a Ramadan a year out of date with the
   same confidence, so it may name an event and may not move a figure. */
function calendar(root, { d }) {
  const c = d.calendar;
  if (!c?.months?.length) return;
  const p = panel('Events calendar', 'Researched automatically, not measured. No figure on this page uses it.', 'fc-calendar');
  root.append(p.panel);
  p.body.append(tableFrom(c.months, [
    { label: 'Month', key: 'm', render: (r) => MT(r.m) },
    { label: 'Expect', key: 'direction', render: (r) => pill(DIRECTION[r.direction] || r.direction) },
    { label: 'What is on', key: 'events', render: (r) => (r.events || []).map((e) => esc(e)).join(' · ') },
    { label: 'Why', key: 'note', render: (r) => esc(r.note) },
  ], { compact: true, cards: true }));
  p.body.append(el('p', 'cap', `Written on ${dayStr(c.generated)}.${c.checked ? ` ${esc(c.checked)}` : ''}`));
  const clash = c.months.filter((m) => m.disagrees_with_measurement);
  if (clash.length) {
    p.body.append(el('p', 'note', `The calendar and this fleet\u2019s own record disagree about ${clash.map((m) => MONTH(m.m)).join(', ')}. Go by the record: it is a measurement.`));
  }
}

function forecastAbsence(root, { d }) {
  const host = el('div'); root.append(host);
  const past = d.forecast.filter((r) => r.kind !== 'forecast').length;
  absenceBand(host, [
    { label: 'Gross Revenue', hl: true, fig: null, none: 'Not forecast',
      why: 'Uber fares arrive weekly, so the money of recent months is incomplete.' },
    { label: 'A range for one day', fig: null, none: 'Not given', why: 'A day is a share of its month; only the month has a range.' },
    { label: 'Months not used in the trend', fig: fmt((d.months_excluded || []).length),
      why: d.break ? `They are before ${cutAt(d)}, or not whole.` : 'Every whole month is used.' },
    { label: 'After the third month', fig: past ? countOf(past, 'month') : null, none: 'Nothing',
      why: past ? 'The trend line carried on, in the first table. Not a forecast.' : 'Nothing is carried on.' },
  ]);
  const links = el('p', 'cap');
  links.dataset.fx = 'keep';   // links, not an explanation: never cut to one line
  links.innerHTML = `See also: <a class="lnk" href="${href('capacity')}">Driver cover</a>, on the same planning figure · `
    + `<a class="lnk" href="${href('causes')}">Why bookings changed</a> · <a class="lnk" href="${href('playbook')}">What to do about it</a> · <a class="lnk" href="${href('demand')}">When bookings come in</a>`;
  root.append(links);
  pageFoot({ colophon: [`next month: ${MONTH(d.next_month || d.forecast[0].m)}`, `${countOf(d.n, 'month')} in the trend`] }, root);
}

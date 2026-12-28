/* This driver against their own record.
   ──────────────────────────────────────────────────────────────────────────
   The operator asked for performance "week by week, and month by month, a
   comparison of what they used to do, out of the active drivers what was their
   position, and whether it got better or worse" — and then said what the
   subject of it is, which is what this page is built around:

     "it's a performance difference of the solo driver
      not comparison between the fleet drivers."

   REBUILT IN STAGE 5 (2026-12-25, the UI audit, driver-record 1 to 7). It
   printed AED 1,199.99 beside "0 of 6 completed trips priced": the answer
   never carried the count of trips with a fare, and the page read a missing
   field as nought (api/performance_routes.js sends it now). It spoke of the
   last whole week under a bar that said "This month" and did not say so. A
   place in the fleet was given three ways in one tile. A fall of 17 trips was
   an arrow and the words "within range", with no unit. One column was blank in
   twelve rows of thirteen, and the reason was on no screen.

   So the person is the subject and the fleet is the context. Every panel here
   reads left to right as: what they did, what they usually do, where that puts
   them, and whether the difference is real.

   ── FOUR THINGS THIS PAGE WILL NOT DO ───────────────────────────────────
   1. It will not blend jobs and money into one score. Two positions, side by
      side, on the operator's instruction — and where they disagree that IS the
      finding: 12th on jobs and 40th on value is a driver working short hops,
      which is a thing to say to them.
   2. It will not draw an arrow on a period that has not finished. The bar for
      the week in progress is drawn as unfinished (hollow in the old skin, a
      hatch under Arkiv), by the same chart helper that draws today's bar on
      the landing page, and it is given no verdict.
   3. It will not charge the weather to the driver. Every verdict is against
      their own baseline AFTER the fleet's own movement over the same periods
      is taken out, and the page prints the fleet's movement beside it so the
      reader can see the adjustment rather than trust it.
   4. It will not print a percentage it cannot support. A completion rate over
      eleven bookings is not a completion rate; those cells say what they were
      measured over, or say why they are blank.

   api/performance_sql.js carries the measurements behind all four. */
/* `dec` comes from charts.js, which owns the number formatters; ui.js
   re-exports `fmt` from the same place, so there is one set of them in the
   product rather than a per-page copy. */
import { gapBars, dec, drawnAs, drawnNoun } from './charts.js';
import { el, esc, panel, loading, tableFrom, verdict,
  money, fmt, signed, countOf, plural, tabBar, glance, glanceBand, pageFoot } from './ui.js';
import { api, state, href, currentGen, alive, personAddr, windowLabel } from './data.js';
import { say, splitAbsent, notMeasured } from './drivermoney.js';
import { dayMonth, monthYear } from './tz.js';
import { T } from './terms.js';
import { hides, NOT_SHOWN } from './access.js';

/* The ordinal, once, for every position printed on this page. 111th, not
   111st: the teens break the last-digit rule and a table of positions is where
   somebody notices. */
const ordinal = (n) => {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return '';
  const t = v % 100;
  if (t >= 11 && t <= 13) return `${v}th`;
  return `${v}${['th', 'st', 'nd', 'rd'][v % 10] || 'th'}`;
};

/* A period, named the way it is spoken: "week of 14 Dec" and "December 2026",
   never "w/c 2026-12-14" and never "2026-W51". */
const dm = (iso, o) => dayMonth(`${iso}T12:00:00Z`, o);
/* The one-word form for a chart axis and the first column of the table. */
const periodShort = (iso, grain) => (grain === 'month' ? monthYear(iso, { short: true }) : dm(iso, { year: false }));
/* The days it covers: "14 – 20 Dec 2026". */
const periodDays = (p) => {
  const [a, b] = [p.period, p.end || p.period];
  return `${a.slice(0, 7) === b.slice(0, 7) ? Number(a.slice(8)) : dm(a, { year: false })} \u2013 ${dm(b, { year: true })}`;
};

/* A PLACE IN THE FLEET, SAID ONCE. "96th of 108 · 9th percentile · level with
   2 others" is three ways to say one thing, and "96th" on its own sounds high.
   The share of drivers this one did better than comes from the answer's own
   percentile (api/performance_sql.js position()), the rank stands in brackets,
   and the ties are on hover in the table. */
const better = (pos) => (pos.rank === 1 ? `Best of ${fmt(pos.of)}` : pos.percentile <= 0 ? `Lowest of ${fmt(pos.of)}` : `Better than ${fmt(pos.percentile)}%`);
const placed = (pos) => pos.rank === 1 || pos.percentile <= 0;
const rankOf = (pos) => `${ordinal(pos.rank)} of ${fmt(pos.of)} drivers`;

/* The change against their usual, in trips and with its verdict in words. */
const swing = (v) => (!v.changed ? 'inside their normal swing' : v.direction === 'up' ? 'more than their normal swing' : 'less than their normal swing');

/* ── the headline ─────────────────────────────────────────────────────── */
function headline(host, p, grain) {
  const L = grain === 'month' ? 'month' : 'week';
  if (!p) {
    return verdict(host, { claim: `No whole ${L} to report on yet`,
      sub: `The only ${L} here is still running, and part of a ${L} cannot be compared with whole ones.` });
  }
  const j = p.judgement || {};
  const v = j.verdict;
  const trips = countOf(p.completed, 'trip');
  if (!v) {
    return verdict(host, { claim: `${trips} over ${countOf(p.active_days, 'day')} worked`,
      sub: j.absent ? `Not compared with their usual: ${j.absent}.` : hides('COND', 'EARN') ? 'How that compares with their usual is not shown to your role.' : 'There is not enough of their own record to say what is usual.' });
  }
  /* Whether the gap is days or pace, in the same two words every time, so a
     reader learns the shape once: "worked fewer days" and "did less on the
     days they worked" are different conversations to have with somebody. */
  const bits = [];
  if (Math.abs(v.split.days_part) >= 0.5) {
    const d = v.split.days_now - v.split.days_then;
    bits.push(`${signed(v.split.days_part, { d: 0 })} from working ${dec(Math.abs(d), 1)} ${d >= 0 ? 'more' : 'fewer'} ${plural(Math.abs(d), 'day')}`);
  }
  if (Math.abs(v.split.rate_part) >= 0.5) {
    bits.push(`${signed(v.split.rate_part, { d: 0 })} from doing ${dec(v.split.rate_now, 1)} trips a day, usually ${dec(v.split.rate_then, 1)}`);
  }
  verdict(host, {
    claim: `${trips} against a usual ${fmt(v.own_usual)} (${signed(v.split.total, { d: 0 })}), ${swing(v)}`,
    sub: bits.length ? `${bits.join(' and ')}.` : null,
    tone: !v.changed ? null : v.direction === 'up' ? 'good' : 'warn',
  });
  /* The fleet's own movement, beside every verdict. It is the adjustment that
     was made, and a page that made it silently would be asking to be trusted. */
  const f = v.fleet;
  const d = f?.measured ? (f.factor - 1) * 100 : null;
  host.append(el('p', 'cap', d == null ? 'How the whole fleet moved could not be measured, so the usual figure was not adjusted.'
    : Math.abs(d) < 5 ? 'The whole fleet was level over the same time.'
      : `The whole fleet was ${d > 0 ? 'up' : 'down'} ${dec(Math.abs(d), 0)}% over the same time. This driver\u2019s usual figure was ${d > 0 ? 'raised' : 'lowered'} by the same share before comparing.`));
}

/* ── the figures of the last whole period ─────────────────────────────── */
function tilesOf(p) {
  const jp = p.jobs_position, vp = p.value_position, v = p.judgement?.verdict;
  const priced = p.priced_completed;
  /* A place, a pace and a usual are how well a driver works: hidden from some
     roles, and a hidden one is not "no booking in that time" (2026-12-28). */
  const kept = p.completed && hides('COND', 'EARN') ? NOT_SHOWN : null;
  const off = kept || 'this driver took no booking in that time, so there is no place among those who did';
  return splitAbsent([
    { label: 'Trips Completed', hero: true, who: false, value: fmt(p.completed), sub: `${countOf(p.active_days, 'day')} worked` },
    jp ? { label: 'Trips rank', value: better(jp), sub: `${placed(jp) ? '' : `${rankOf(jp)} \u00b7 `}middle driver ${fmt(jp.median)} trips` } : { label: 'Trips rank', na: off },
    p.value == null ? { label: T.GROSS_REVENUE, na: 'no completed trip in that time carries a fare yet' }
      : { label: T.GROSS_REVENUE, value: money(p.value), sub: priced != null && priced < p.completed ? `${fmt(priced)} of ${countOf(p.completed, 'trip')} with a fare so far`
        : vp ? `middle driver ${money(vp.median)}` : 'every trip with a fare' },
    vp ? { label: `${T.GROSS_REVENUE} rank`, value: better(vp), sub: placed(vp) ? 'drivers with a fare on most trips' : rankOf(vp) } : { label: `${T.GROSS_REVENUE} rank`, na: p.value_absent || kept || 'no completed trip in that time, so there is nothing to rank' },
    p.intensity == null ? { label: 'Trips per day worked', na: kept || 'no day worked in that time' }
      : { label: 'Trips per day worked', value: dec(p.intensity, 1), sub: v ? `usually ${dec(v.split.rate_then, 1)}` : 'on the days worked' },
    p.offered_only_days ? { label: 'Days with offers, none taken', value: fmt(p.offered_only_days), sub: 'Bolt offers' } : null,
  ]);
}

/* ── every period, as a table ─────────────────────────────────────────── */
function recordTable(host, rec) {
  const grain = rec.grain, L = grain === 'month' ? 'month' : 'week';
  const rows = [...rec.periods].reverse();
  const rate = rows.some((p) => p.rates?.completion);
  const pos = (x) => (x ? `<span title="${esc(`${better(x)}${x.tied > 1 ? `, level with ${countOf(x.tied - 1, 'other')}` : ''}`)}">${esc(ordinal(x.rank))} of ${fmt(x.of)}</span>` : null);
  const dash = (why) => `<span class="ent-off" title="${esc(why)}">\u2014</span>`;
  const sum = (f) => rows.reduce((a, p) => a + (Number(f(p)) || 0), 0);
  host.innerHTML = '';
  host.append(tableFrom(rows, [
    { label: grain === 'month' ? 'Month' : 'Week of', key: 'period', render: (p) => `<span class="nb">${esc(periodShort(p.period, grain))}</span>${p.complete ? '' : ' <span class="dim">so far</span>'}` },
    { label: 'Trips Completed', key: 'completed', num: true, render: (p) => fmt(p.completed) },
    { label: 'Trips rank', key: 'jobs_position', num: true, sortValue: (p) => p.jobs_position?.percentile, render: (p) => pos(p.jobs_position) || dash(`took no booking in this ${L}`) },
    { label: 'vs usual', key: 'change', num: true, sortValue: (p) => p.judgement?.verdict?.split.total,
      /* The number of trips more or fewer, and in words whether that is a
         change. Without a verdict, which of the reasons applies. */
      render: (p) => {
        const v = p.judgement?.verdict;
        if (!v) return dash(p.judgement?.absent || 'no usual to compare with yet');
        const n = signed(v.split.total, { d: 0 });
        return `<span title="${esc(`${fmt(p.completed)} trips against a usual ${fmt(v.own_usual)}: ${swing(v)}`)}">${v.changed ? `<b>${esc(n)}</b>` : `${esc(n)} <span class="dim">normal</span>`}</span>`;
      } },
    { label: T.GROSS_REVENUE, key: 'value', num: true, render: (p) => (p.value == null ? dash(p.completed ? 'no completed trip of this time carries a fare yet' : 'no completed trip') : money(p.value, 'AED', 2)) },
    { label: 'Revenue rank', key: 'value_position', num: true, sortValue: (p) => p.value_position?.percentile, render: (p) => pos(p.value_position) || dash(p.value_absent || 'no completed trip to rank') },
    { label: 'Days worked', key: 'active_days', num: true, render: (p) => fmt(p.active_days) },
    { label: 'Trips per day worked', key: 'intensity', num: true, render: (p) => (p.intensity == null ? dash('no day worked') : dec(p.intensity, 1)) },
    ...(rate ? [{ label: 'Completion Rate', key: 'rates', num: true, sortValue: (p) => p.rates?.completion?.pct,
      render: (p) => (p.rates?.completion ? `${dec(p.rates.completion.pct, 1)}%` : dash(`fewer than ${fmt(rec.rate_gates.show)} bookings taken, too few for a rate`)) }] : []),
  ], { compact: true, foot: { period: countOf(rows.length, L), completed: fmt(sum((p) => p.completed)), value: money(sum((p) => p.value), 'AED', 2), active_days: fmt(sum((p) => p.active_days)) } }));
  host.append(el('p', 'cap', 'vs usual: trips more or fewer than this driver\u2019s own usual.'));
  host.append(el('p', 'cap', `Rank: the place among drivers who worked that ${L}. 1st is most.`));
  if (!rate && !hides('COND')) host.append(el('p', 'cap', `No Completion Rate: it needs ${fmt(rec.rate_gates.show)} bookings taken in one ${L}.`));
}

/* ── the page ─────────────────────────────────────────────────────────── */
export async function renderDriverRecord(root, id, prof) {
  const gen = currentGen();
  /* `day` is a legitimate setting on the toolbar and it means nothing here:
     this tab compares PERIODS, and a day against a driver's usual day is a
     question the Activity tab answers. */
  const asked = state.grain;
  const grain = asked === 'month' ? 'month' : 'week';
  const L = grain;

  const head = el('div'); root.append(head);
  head.append(tabBar(
    [{ id: 'week', label: 'Week by week', ic: '\u25a4' }, { id: 'month', label: 'Month by month', ic: '\u25a6' }],
    /* Through href, never a hand-written '#…' string: the renderer owns the
       address, and a hand-written one loses every other parameter. */
    grain, (g) => href('driver', prof?.person_id != null ? personAddr(prof.person_id) : id, 'record', { grain: g }),
  ));
  const wait = el('div'); root.append(wait); loading(wait);

  let rec;
  try {
    rec = await api(`/api/performance/driver?id=${encodeURIComponent(id)}&grain=${grain}`);
  } catch (e) {
    /* THE READ COMES BEFORE THE PANELS. It used to draw four headings first
       and fill or fail them after, so a failed read was four headings over
       nothing, and later the same sentence five times. One line, which says
       that a failed request is not a measurement. */
    if (!alive(gen)) return;
    const why = String(e && e.message ? e.message : e);
    wait.innerHTML = '';
    wait.append(say(e?.status === 404
      ? 'No weekly record is kept for this account yet. That says nothing about what this driver did: the other tabs read other records and are not affected.'
      : `The weekly record could not be read: ${why}. That says nothing about what this driver did. Load the page again.`, 'warn'));
    return;
  }
  if (!alive(gen)) return;
  wait.remove();
  const over = `the last ${countOf(rec.periods?.length || 0, L)}`;
  if (rec.absent) {
    root.append(say(`No booking on any platform in ${over}, so there is no record to compare.`));
    pageFoot({ colophon: [`${L} by ${L}`] }, root);
    return;
  }

  const latest = rec.periods.find((p) => p.period === rec.latest_complete) || null;
  /* WHICH DAYS THIS IS ABOUT (driver-record 2). The bar above says "This
     month" and this tab reads whole weeks, so the heading names the days and
     the line under it says the bar does not reach this tab. */
  const AKB = glanceBand(root, latest ? `Last whole ${L}: ${periodDays(latest)}` : null);
  headline(AKB.vHost, latest, grain);
  AKB.vHost.append(el('p', 'cap', `This tab always shows ${over}, not \u201c${windowLabel()}\u201d.`));
  let absent = [];
  if (latest) { const t = tilesOf(latest); absent = t.absent; glance(AKB.tilesHost, t.shown); }

  const tbl = panel(`Every ${L}, newest first`, null, 'driver-record-table'); root.append(tbl.panel);
  recordTable(tbl.body, rec);

  const behind = drawnNoun('behind', undefined, { article: false });
  const running = rec.periods.some((p) => !p.complete) ? ` The ${L} still running is drawn ${drawnAs('unfinished')}.` : '';
  const jobs = panel(`Trips, ${L} by ${L}`, `The ${behind} behind is the middle driver of the fleet`); root.append(jobs.panel);
  gapBars(jobs.body, rec.periods.map((p) => ({ period: periodShort(p.period, grain), jobs: p.completed, fleet: p.fleet_jobs_median,
    /* The tooltip already carries "the week in progress" and "2 of 7 days" for
       a partial period; adding a verdict to that would be the arrow on an
       unfinished week the whole page is built to avoid. */
    partial: !p.complete, days: p.elapsed_days, of_days: p.total_days })), {
    x: 'period', y: 'jobs', label: 'trips', secondary: 'fleet', secondaryLabel: 'the middle driver',
    inProgress: false, aria: `Trips each ${L}, with the middle driver of the fleet behind` });
  if (running) jobs.body.append(el('p', 'cap', running.trim()));

  const g = el('div', 'grid g2'); root.append(g);
  if (rec.periods.some((p) => p.value != null)) {
    const val = panel(`${T.GROSS_REVENUE}, ${L} by ${L}`, `The ${behind} behind is the middle driver`); g.append(val.panel);
    gapBars(val.body, rec.periods.map((p) => ({ period: periodShort(p.period, grain), value: p.value || 0, fleet: p.fleet_value_median,
      partial: !p.complete, days: p.elapsed_days, of_days: p.total_days })), {
      x: 'period', y: 'value', label: 'in fares', valueFmt: (v) => money(v), axisFmt: (v) => fmt(v),
      secondary: 'fleet', secondaryLabel: 'the middle driver', inProgress: false,
      aria: `${T.GROSS_REVENUE} each ${L}, with the middle driver of the fleet behind` });
    const short = rec.periods.filter((p) => p.completed > 0 && !p.value_rankable).length;
    if (short) val.body.append(el('p', 'cap', `${countOf(short, L)} not ranked: too few trips carry a fare yet.`));
  } else absent.push({ label: T.GROSS_REVENUE, why: `no completed trip in ${over} carries a fare` });
  if (rec.periods.some((p) => p.jobs_position)) {
    const pos = panel(`Rank, ${L} by ${L}`, 'Share of the drivers at work whom this one did better than'); g.append(pos.panel);
    gapBars(pos.body, rec.periods.map((p) => ({ period: periodShort(p.period, grain),
      pctl: p.jobs_position ? p.jobs_position.percentile : 0, vpctl: p.value_position ? p.value_position.percentile : 0,
      unplaced: !p.jobs_position, partial: !p.complete, days: p.elapsed_days, of_days: p.total_days })), {
      x: 'period', y: 'pctl', label: 'by trips', gapKey: 'unplaced', gapLabel: 'took no booking, so not ranked',
      secondary: 'vpctl', secondaryLabel: `by ${T.GROSS_REVENUE}`, max: 100, inProgress: false,
      axisFmt: (v) => `${fmt(v)}%`, valueFmt: (v) => `better than ${fmt(v)}%`,
      aria: `Share of active drivers this one did better than, each ${L}` });
    pos.body.append(el('p', 'cap', `The bar is by trips, the ${behind} behind by ${T.GROSS_REVENUE}.`));
  }
  if (g.children.length < 2) g.classList.remove('g2');

  notMeasured(root, absent);
  pageFoot({ basis: `\u201cUsual\u201d is this driver\u2019s own last ${countOf(rec.baseline_periods, L)}, after the whole fleet\u2019s movement is taken out. A swing is called a change only when it is bigger than the swings this driver often has.`,
    colophon: [`${L} by ${L}`, countOf(rec.periods.length, L)] }, root);
}

/* Findings (#insights): what the rules found, on the fleet as it stands.
   ─────────────────────────────────────────────────────────────────────
   Severity is a claim, so each row shows the figure it rests on and links to
   its evidence — a dashboard that asserts without showing its working gets
   ignored the first time it is wrong.

   Rebuilt 2026-12-25 to the approved mockup (docs/MASTER-PLAN.md stage 1; the
   audit's 13 issues on this screen), and moved out of app.js so the first
   screen no longer downloads it. What changed, and why:

   1. EVERY OPEN ACTION IS HERE. The page listed 200 and had no way to reach the
      other 74.
   2. A ROW'S FIGURE CARRIES ITS UNIT. Rows ended in "504.94" and "0", whose
      meaning was a hover title: they read "505 h silent (21 days)" and
      "expires today".
   3. NEITHER COST IS "MEASURED". The cancellations figure assumes each
      cancelled job lost 30% of the average fare, and the idle-car figure assumes
      AED 120 a car a day. Both tiles say (est.), their assumption and their
      period, and they are never added to each other.
   4. THE TILES ADD UP. 169 critical and 104 warnings were 273 of 274. The last
      one is news with no date on it (bookings up on the base month, rain ahead):
      it reads "for information", and it has its own button like the other two.
   5. ONE TABLE BY KIND, with its total, replaces three charts of the same count
      (by category, by kind, by cost).
   6. A LICENCE ROW SAYS WHETHER THE DRIVER IS DRIVING. Of 90 expired licences 6
      belonged to somebody who drove in the last 30 days. They lead their list,
      and the people who stopped come last in theirs. */

import { empty, fmt, areaChart, barChart, hbars } from './charts.js';
import { el, esc, panel, loading, tableFrom, foldRows, pill, money, entity, countOf, plural, verdict, glance,
         secHead, pageFoot, statement, sourceLabel, dateStr, dayStr } from './ui.js';
import { unread } from './access.js';
import { api, state, href, currentGen, alive } from './data.js';
import { namesLine } from './people.js';

const hasFig = (v) => v != null && v !== '' && Number.isFinite(Number(v));
const sentence = (w) => (w ? w[0].toUpperCase() + w.slice(1) : '');
const pctOf = (v) => (!hasFig(v) ? '\u2014' : Number(v) <= 1 ? `${fmt(Number(v) * 100, 1)}%` : fmt(v, 2));
const URGENCY = { critical: 'Act today', warning: 'This week' };
/* Every other level the rules write ("info", "good") is news, not a job with a
   date. The page called it "not graded", which read as a gap in the checks. */
const NEWS = 'For information';
const urgencyOf = (r) => URGENCY[r.severity] || NEWS;
const isNews = (level) => !(level in URGENCY);
const RANK = { critical: 0, warning: 1 };
const AREA = { compliance: 'Compliance', data: 'Data feeds', utilisation: 'Utilization', safety: 'Safety',
  revenue: 'Revenue', demand: 'Demand', cost: 'Cost' };
const areaOf = (c) => AREA[c] || sentence(String(c || ''));

/* One entry per rule (src/insights.js): what a person calls it, who acts on it,
   and its figure in words. `row` is the short form on a row that already names
   the car or the driver beside it. The order is the order things are done in
   within one urgency: papers, then people, then cars, then devices. */
const day = (n) => countOf(Math.abs(Math.round(n)), 'day');
const pct = (d = 1) => (v) => `${fmt(Number(v) * 100, d)}%`;
const KIND = {
  vehicle_doc_expired: ['Vehicle document expired', 'Fleet manager', (v) => `${day(v)} ago`],
  vehicle_doc_expiring: ['Vehicle document expiring', 'Fleet manager', (v) => (Number(v) <= 0 ? 'expires today' : `${day(v)} left`)],
  licence_expired: ['Driving licence expired', 'HR', (v) => `${day(v)} ago`],
  licence_expiring: ['Driving licence expiring', 'HR', (v) => (Number(v) <= 0 ? 'expires today' : `${day(v)} left`)],
  drivers_online_no_trips: ['Online, nothing completed', 'Operations supervisor', (v) => countOf(v, 'driver')],
  unsafe_driving: ['Driving alerts', 'Operations supervisor', (v) => `${fmt(v, 1)} per 100 km`],
  idle_vehicle: ['Car not earning and not moving', 'Operations supervisor', () => 'no booking in 14 days'],
  vehicle_dormant: ['Car with no signal or booking', 'Fleet manager', (v) => `${day(v)} silent`],
  low_utilisation: ['Car earning in few of its online hours', 'Operations supervisor', (v) => `${pct(0)(v)} of online hours`],
  tracker_feed_dark: ['A whole tracker feed is silent', 'Fleet technician', (v) => countOf(v, 'tracker')],
  stale_tracker: ['Tracker silent', 'Fleet technician', (v) => (v > 720 ? `${day(v / 24)} silent` : `${fmt(v, 0)} h silent${v >= 48 ? ` (${day(v / 24)})` : ''}`)],
  cancellation_rate: ['A platform cancels above 10%', 'Operations supervisor', (v) => `${pct()(v)} cancelled`],
  /* "Drivers": the fleet as a whole can meet a target, and the table below says
     it does, while two of its drivers miss it. Without the word the finding
     and that table contradicted each other. */
  above_target_cancellation: ['Drivers over Uber\u2019s cancellation target', 'Operations supervisor', (v) => countOf(v, 'driver')],
  below_target_acceptance: ['Drivers under Uber\u2019s acceptance target', 'Operations supervisor', (v) => countOf(v, 'driver')],
  partner_concentration: ['One hotel carries the revenue', 'Fleet manager', (v) => `${pct(0)(v)} of hotel trips`],
  volume_trend: ['Bookings changing', 'Fleet manager', (v) => `${v > 0 ? '+' : v < 0 ? '\u2212' : ''}${fmt(Math.abs(v) * 100, 0)}%`],
  deadhead_waste: ['Driving empty between jobs', 'Operations supervisor', (v) => `${fmt(v * 100, 0)} km per 100 paid`],
  low_tip_rate: ['Low tip rate', 'Operations supervisor', (v) => `${pct()(v)} of fares`],
  licence_data_unreliable: ['Licence dates cannot be trusted', 'HR', (v) => `${pct(0)(v)} on one date`],
  utilisation_not_measured: ['Online hours per car not reported', 'Fleet technician', () => ''],
  weather_rain: ['Rain ahead', 'Operations supervisor', (v) => `${fmt(v, 1)} mm`],
  weather_heat: ['Extreme heat ahead', 'Operations supervisor', (v) => `${fmt(v, 0)} \u00b0C`],
};
const ORDER = Object.keys(KIND);
const kindOf = (c) => KIND[c]?.[0] || sentence(String(c || '').replace(/_/g, ' '));
const actsOf = (c) => KIND[c]?.[1] || '\u2014';
const figureOf = (r) => (hasFig(r.metric) ? (KIND[r.code]?.[2] ? KIND[r.code][2](Number(r.metric)) : fmt(r.metric, 1)) : '');
/* A finding about the fleet names nothing in the next column, so its own
   sentence is the row; one about a car or a driver is the kind, and the car or
   the driver stands beside it. */
const ENTITY_VIEW = { vehicle: 'vehicle', driver: 'driver', partner: 'property' };
const nameIn = (r) => /^(.+)\u2019s licence|^(.+)'s licence/.exec(r.title || '');
const whoCell = (r) => {
  const view = ENTITY_VIEW[r.entity_type];
  if (view && r.entity_id) {
    const m = r.entity_type === 'driver' ? nameIn(r) : null;
    return entity(view, r.entity_id, m ? (m[1] || m[2]) : r.entity_id);
  }
  if (r.entity_type === 'platform' || r.entity_type === 'source') return esc(sourceLabel(String(r.entity_id || '').split(':')[0]));
  return esc(r.fleet_id ? sourceLabel(r.fleet_id) : 'Fleet');
};
/* Whether the driver of a licence row still drives: true, false, or null where
   the rule that wrote the row did not say (a row from before 2026-12-25). */
const driving = (r) => {
  const d = /^licence_exp/.test(r.code) && Array.isArray(r.refs) ? r.refs[0] : null;
  return typeof d?.drove_30d === 'boolean' ? { yes: d.drove_30d, last: d.last_drove || null } : null;
};
const drivingLine = (r) => {
  const d = driving(r);
  return !d ? '' : `<span class="dim pb-u">${esc(d.yes ? `Drove in the last 30 days (${dayStr(d.last)})`
    : d.last ? `Not driving now: last drove ${dateStr(d.last)}` : 'Not driving now: no trip on record')}</span>`;
};
/* Which paper, on a row that names only the car: the rule's own sentence is
   "<plate>: Vehicle Registration Form expires in 32 days". */
const PAPER = /^[^:]+: (.+?) (?:expires|expired) /;
const whatOf = (r) => {
  if (!ENTITY_VIEW[r.entity_type] || !r.entity_id) return r.title;
  const paper = /^vehicle_doc_/.test(r.code) ? PAPER.exec(r.title || '')?.[1] : null;
  return paper ? `${paper} ${r.code === 'vehicle_doc_expired' ? 'expired' : 'expiring'}` : kindOf(r.code);
};
const stopped = (r) => (driving(r)?.yes === false ? 1 : 0);
const urgency = (a, b) => (RANK[a.severity] ?? 2) - (RANK[b.severity] ?? 2)
  /* 84 people who no longer drive would stand above every tracker and every
     harsh driver of the week, so they close the list they are in. */
  || stopped(a) - stopped(b)
  || (ORDER.indexOf(a.code) + 1 || 99) - (ORDER.indexOf(b.code) + 1 || 99)
  || (/^(vehicle_doc|licence)_/.test(a.code)
    ? Math.abs(Number(a.metric)) - Math.abs(Number(b.metric)) : Number(b.metric) - Number(a.metric)) || 0;

const facetNow = () => {
  const kind = state.param === 'severity' ? 'severity' : (state.param ? 'category' : null);
  return { kind, value: kind === 'severity' ? state.sub : state.param };
};
/* The chips are ADDRESSES: #insights/<category> and #insights/severity/<level>
   can be sent to the person whose list it is. Two groups, because an area and
   an urgency are two different questions in one row of buttons. */
function chips(sum, all, { kind, value }) {
  const count = (k, f) => Object.fromEntries((sum?.[k] || []).map((r) => [r[f], Number(r.n)]));
  const cats = count('by_category', 'category'), sevs = count('by_severity', 'severity');
  const news = Object.keys(sevs).filter(isNews).reduce((a, k) => a + sevs[k], 0);
  const chip = (to, label, on) => `<a class="btn${on ? ' primary' : ''}"${on ? ' aria-current="true"' : ''} href="${to}">${esc(label)}</a>`;
  const bar = el('div', 'panel fnd-chips');
  bar.innerHTML = `<div class="btnrow"><span class="lab">Area</span>${chip(href('insights'), `All (${fmt(sum?.total?.n ?? all.length)})`, !value)}`
    + Object.keys(cats).sort((a, b) => cats[b] - cats[a]).map((c) => chip(href('insights', c), `${areaOf(c)} (${fmt(cats[c])})`,
      kind === 'category' && value === c)).join('')
    + `</div><div class="btnrow"><span class="lab">Urgency</span>${['critical', 'warning'].filter((k) => sevs[k]).map((k) =>
      chip(href('insights', 'severity', k), `${URGENCY[k]} (${fmt(sevs[k])})`, kind === 'severity' && value === k)).join('')}${
      news ? chip(href('insights', 'severity', 'info'), `${NEWS} (${fmt(news)})`, kind === 'severity' && !!value && isNews(value)) : ''}</div>`;
  return bar;
}

/* ── what Uber asks for ──────────────────────────────────────────────────── */
/* A target's gap, or null when either side is missing: Number(null) is 0, and
   a row carrying no figures at all once printed "on target". A fraction pair is
   a gap in percentage POINTS; a rating is a gap in its own units. */
function targetGap(r) {
  if (!hasFig(r.org_value) || !hasFig(r.target_value)) return null;
  const org = Number(r.org_value), target = Number(r.target_value);
  const frac = org <= 1 && target <= 1;
  const lower = /cancel/i.test(String(r.rec_type || ''));
  return { gap: frac ? (org - target) * 100 : org - target, frac, met: lower ? org <= target : org >= target };
}
/* The measure arrives as Uber's own constant (RECOMMENDATION_TYPE_ORG_…). */
const measureOf = (v) => sentence(String(v || '').replace(/^RECOMMENDATION_TYPE_/, '').replace(/^ORG_/, '').toLowerCase().replace(/_/g, ' '));
const recColumns = () => [
  { label: 'Measure', key: 'rec_type', render: (r) => esc(measureOf(r.rec_type) || '\u2014') },
  { label: 'Account', key: 'fleet_id', render: (r) => esc(sourceLabel(r.fleet_id || r.platform)) },
  { label: 'Period', key: 'period_start', render: (r) => (r.period_start ? `${dayStr(r.period_start)} to ${dayStr(r.period_end)}` : 'current') },
  { label: 'Fleet', key: 'org_value', num: true, render: (r) => pctOf(r.org_value) },
  { label: 'Uber\u2019s target', key: 'target_value', num: true, render: (r) => pctOf(r.target_value) },
  { label: 'Status', key: '_gap', sortValue: (r) => targetGap(r)?.gap ?? null, render: (r) => {
    const g = targetGap(r);
    if (g == null) return '<span class="dim">no target published</span>';
    const by = g.frac ? `${fmt(Math.abs(g.gap), 1)} points` : fmt(Math.abs(g.gap), 2);
    return `<span class="${g.met ? 'tg-over' : 'tg-under'}">${g.met ? '▲ Met' : '▼ Missed'}, ${by} ${g.gap >= 0 ? 'above' : 'below'}</span>`;
  } },
  { label: 'Drivers named', key: 'flagged_count', num: true, render: (r) => (r.flagged_count != null ? fmt(r.flagged_count) : '\u2014') },
];

export async function renderInsights(root) {
  const gen = currentGen();
  const band = el('section', 'cband');
  const vHost = el('div'), tiles = el('div');
  band.append(secHead('00', 'At a glance', 'Right now'), vHost, tiles);
  root.append(band);
  loading(tiles);
  const [sum, page] = await Promise.all([
    api('/api/insights/summary').catch(() => null),
    api('/api/insights?limit=1000').catch((e) => ({ insights: [], why: e?.message || 'the request failed' })),
  ]);
  if (!alive(gen)) return;
  const all = page.insights || [];
  const total = Number(sum?.total?.n ?? all.length);
  const sev = Object.fromEntries((sum?.by_severity || []).map((r) => [r.severity, Number(r.n)]));
  if (!sum) all.forEach((r) => { sev[r.severity] = (sev[r.severity] || 0) + 1; });
  const today = sev.critical || 0, week = sev.warning || 0, rest = Math.max(0, total - today - week);
  if (page.why || !all.length) {
    vHost.remove();
    empty(tiles, page.why ? `The findings did not load: ${page.why}`
      : 'No open findings: either the fleet is clean, or the collectors have not finished a run yet.');
    return;
  }

  /* Counted per rule from the summary (every open finding), or from the rows
     where a server does not say. */
  const byCode = Array.isArray(sum?.by_code) ? sum.by_code : [...all.reduce((m, r) => {
    const c = m.get(r.code) || { code: r.code, category: r.category, n: 0, priced: 0, impact: null };
    c.n += 1;
    if (hasFig(r.impact_aed)) { c.priced += 1; c.impact = (c.impact || 0) + Number(r.impact_aed); }
    return m.set(r.code, c);
  }, new Map()).values()];
  const has = (c) => byCode.some((r) => r.code === c && Number(r.n) > 0);
  const cost = (c) => byCode.find((r) => r.code === c && Number(r.impact) > 0) || null;
  const idle = cost('idle_vehicle'), canc = cost('cancellation_rate');
  const priced = byCode.reduce((a, r) => a + (Number(r.priced) || 0), 0);
  /* Every finding ever raised that the last check no longer raises, not what one
     check cleared: "604 resolved since the last check" stood under a check that
     runs every half hour. */
  const cleared = Number(sum?.resolved_since_last_run || 0);
  /* The days the cancellations were counted over, off the findings themselves:
     the check runs on whatever window the collector used, and one total over
     two different windows has no period to print. The check reads up to the
     START of its last day, so 22 to 25 December is three days, not four. */
  const spans = [...new Set(all.filter((r) => r.code === 'cancellation_rate' && r.window_start && r.window_end)
    .map((r) => `${String(r.window_start).slice(0, 10)}|${String(r.window_end).slice(0, 10)}`))];
  const span = spans.length !== 1 ? null : (([a, b]) => ({ from: a, to: b, days: Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 864e5)) }))(spans[0].split('|'));

  verdict(vHost, {
    claim: `${countOf(total, 'open finding')}: ${fmt(today)} to act on today, ${fmt(week)} this week${rest ? `, ${fmt(rest)} for information` : ''}`,
    figure: fmt(today), unit: 'to act on today', tone: null, sub: null,
  });
  glance(tiles, [
    { label: 'Open findings', key: 'open', hero: true, value: fmt(total), sub: `${fmt(week)} this week${rest ? `, ${fmt(rest)} for information` : ''}` },
    { label: 'Holding cost of idle cars (est.)', key: 'idle', value: idle ? money(idle.impact) : null,
      na: idle ? undefined : has('idle_vehicle') ? 'not priced' : 'no idle car on the list', sub: idle ? `${countOf(idle.n, 'car')}, 14 days, AED 120 a day` : null },
    { label: 'Lost to cancellations (est.)', key: 'cancel', value: canc ? money(canc.impact) : null,
      na: canc ? undefined : has('cancellation_rate') ? 'not priced' : 'none flagged at the last check',
      sub: canc ? `${span ? `${countOf(span.days, 'day')}, ` : ''}30% of the average fare` : 'only platforms with over 50 jobs are checked' },
    { label: 'With no cost estimate', key: 'unpriced', value: fmt(total - priced), sub: 'ranked by urgency' },
    { label: 'Resolved so far', key: 'cleared', value: fmt(cleared), sub: 'found before, gone at the last check' },
  ]);

  /* ── the list ────────────────────────────────────────────────────────── */
  const facet = facetNow();
  root.append(chips(sum, all, facet));
  const news = facet.kind === 'severity' && isNews(facet.value);
  let rows = facet.value ? all.filter((r) => (news ? isNews(r.severity) : String(r[facet.kind] || '') === facet.value)) : all.slice();
  if (facet.value && page.truncated) {
    const levels = news ? Object.keys(sev).filter(isNews) : [facet.value];
    const parts = await Promise.all(levels.map((v) => api(`/api/insights?limit=1000&${facet.kind}=${encodeURIComponent(v)}`).catch(() => null)));
    if (!alive(gen)) return;
    if (parts.length && parts.every((x) => Array.isArray(x?.insights))) rows = parts.flatMap((x) => x.insights);
  }
  rows.sort(urgency);
  const word = !facet.value ? null : facet.kind === 'severity' ? (URGENCY[facet.value] || NEWS) : areaOf(facet.value);
  const list = panel(word ? `Most urgent first: ${word}` : 'Most urgent first', null, 'ins-list');
  root.append(list.panel);
  if (!rows.length) empty(list.body, `Nothing open under ${word}.`);
  else {
    foldRows(list.body, tableFrom(rows, [
      { label: 'Urgency', key: 'severity', render: (r) => pill(urgencyOf(r), { critical: 'bad', warning: 'warn' }[r.severity] || null) },
      { label: 'What', key: 'code', render: (r) => `<a class="lnk" href="${href('action', r.code, r.entity_id || '-')}">`
        + `${esc(whatOf(r))}</a>${namesLine(r)}` },
      { label: 'Car or driver', key: 'entity_id', render: (r) => `${whoCell(r)}${drivingLine(r)}` },
      { label: 'Do this', key: 'action', render: (r) => `<span class="fnd-do">${esc(r.action || '')}</span>` },
      /* Only while a finding carries one: an empty column says nothing. */
      ...(rows.some((r) => figureOf(r)) ? [{ label: 'Figure', key: 'metric', num: true, render: (r) => `<span class="fnd-fig">${esc(figureOf(r))}</span>` }] : []),
    ], { cards: true, cardLead: 'code' }), { shown: 12, total: rows.length, noun: 'finding', key: 'insights' });
    if (page.truncated) list.body.append(el('p', 'cap', `Showing ${fmt(rows.length)} of ${fmt(total)}: pick an area above to see the rest.`));
  }

  /* ── by kind, with its total ─────────────────────────────────────────── */
  const kinds = panel('Open findings, by kind', null, 'ins-kind');
  root.append(kinds.panel);
  const kindRows = byCode.map((r) => ({ ...r, n: Number(r.n), name: kindOf(r.code) })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  const counted = kindRows.reduce((a, r) => a + r.n, 0);
  kinds.body.append(tableFrom(kindRows, [
    { label: 'Kind', key: 'name', render: (r) => esc(r.name) },
    { label: 'Open', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'Area', key: 'category', render: (r) => `<a class="lnk" href="${href('insights', r.category)}">${esc(areaOf(r.category))}</a>` },
    { label: 'Who acts', key: 'who', render: (r) => esc(actsOf(r.code)) },
  ], { cards: true, cardLead: 'name', foot: { n: fmt(counted) } }));

  /* ── the four that need their own calls ──────────────────────────────── */
  const rec = panel('What Uber asks the fleet to meet', 'Missing a target affects how Uber shares out trips', 'ins-recs'); root.append(rec.panel);
  const g2 = el('div', 'grid g2'); root.append(g2);
  const lic = panel('How old the expired licences are', null, 'ins-lic');
  const docs = panel('Vehicle documents expiring', 'Total by days from today', 'ins-docs');
  g2.append(lic.panel, docs.panel);
  const dark = panel('Cars with a silent tracker', 'Hours since the last position', 'ins-dark'); root.append(dark.panel);
  [rec.body, docs.body].forEach((b) => loading(b));

  const lapsed = all.filter((r) => r.code === 'licence_expired' && hasFig(r.metric)).map((r) => ({ d: Math.max(0, -Number(r.metric)), driving: driving(r) }));
  if (!lapsed.length) empty(lic.body, 'No open finding says a driving licence has expired.');
  else {
    const B = [['0–30 days', 0, 30], ['31–90', 31, 90], ['91–180', 91, 180], ['181–365', 181, 365], ['Over a year', 366, Infinity]];
    barChart(lic.body, B.map(([label, a, b]) => ({ label, n: lapsed.filter((x) => x.d >= a && x.d <= b).length })),
      { x: 'label', y: 'n', color: '--ink', label: 'licences', aria: 'Expired licences by days since they expired' });
    /* Said only where every row carries the answer. The old rule graded every
       expired licence "act today", so reading it off the grade printed "100
       belong to somebody who drove in the last 30 days" when 6 did. */
    const working = lapsed.filter((x) => x.driving?.yes).length;
    lic.body.append(el('p', 'cap', esc(`${countOf(lapsed.length, 'licence')}${!lapsed.every((x) => x.driving) ? '.' : working
      ? `: ${fmt(working)} ${plural(working, 'belongs', 'belong')} to somebody who drove in the last 30 days.`
      : ': none belongs to somebody who drove in the last 30 days.'}`)));
  }

  const silent = all.filter((r) => r.code === 'stale_tracker' && hasFig(r.metric)).sort((a, b) => Number(b.metric) - Number(a.metric));
  /* A working car whose tracker died two years ago is 23,592 hours silent, and
     beside it every other bar is a hairline. Those are counted in words. */
  const recent = silent.filter((r) => Number(r.metric) <= 720), older = silent.length - recent.length;
  /* The all-clear needs BOTH findings closed. Five or more trackers that stop
     together are filed as one `tracker_feed_dark` and their cars get no
     `stale_tracker` row (src/insights.js), so with a whole feed down this panel
     said "Every tracked car has reported in the last day" under a list whose
     second line was that feed (2026-12-26). */
  const quiet = all.filter((r) => r.code === 'stale_tracker').length || Number(byCode.find((r) => r.code === 'stale_tracker')?.n || 0);
  if (!silent.length && has('tracker_feed_dark')) empty(dark.body, 'A whole tracker feed is silent, so its cars are not listed one by one. It is in the list above.'
    + (quiet ? ` ${countOf(quiet, 'more car')} ${plural(quiet, 'has', 'have')} a silent tracker; the hours were not recorded.` : ''));
  else if (!silent.length && quiet) empty(dark.body, `${countOf(quiet, 'car')} ${plural(quiet, 'has', 'have')} a silent tracker; the hours were not recorded.`);
  else if (!silent.length) empty(dark.body, 'Every tracked car has reported in the last day.');
  else {
    if (recent.length) hbars(dark.body, recent.map((r) => ({ label: r.entity_id, n: Number(r.metric), plate: r.entity_id })),
      { signed: false, valueFmt: (v) => `${fmt(v, 0)} h`, onClick: (d) => { location.hash = href('vehicle', d.plate); } });
    if (older) dark.body.append(el('p', 'cap', `${fmt(older)} ${recent.length ? 'more ' : ''}working ${plural(older, 'car has', 'cars have')} been silent for over 30 days.`));
    if (has('tracker_feed_dark')) dark.body.append(el('p', 'cap', 'A whole tracker feed is silent too. Its cars are not in this chart: it is in the list above.'));
  }

  const [recRes, cv] = await Promise.all([
    api('/api/recommendations').catch(() => null),
    api('/api/compliance/vehicles').catch(() => null),
  ]);
  if (!alive(gen)) return;
  rec.body.innerHTML = '';
  const recs = !recRes ? null : Array.isArray(recRes) ? recRes : (recRes.rows || []);
  if (!recs) empty(rec.body, unread('/api/recommendations', 'Uber\u2019s targets did not load.', 'Uber\u2019s targets are not shown to your role.'));
  else if (!recs.length) empty(rec.body, 'Uber has published no target for this account yet.');
  else rec.body.append(tableFrom(recs, recColumns(), { sortable: true, sortId: 'recs', cards: true, cardLead: 'rec_type' }));

  docs.body.innerHTML = '';
  const undated = Number(cv?.totals?.expired_undated || 0), dated = Number(cv?.totals?.expired || 0) - undated;
  const ahead = (cv?.rows || []).map((r) => (hasFig(r.days_left) ? Number(r.days_left) : null)).filter((d) => d != null && d >= 0 && d <= 45);
  if (!cv) empty(docs.body, unread('/api/compliance/vehicles', 'The vehicle documents did not load.', 'The dates of car papers are not shown to your role.'));
  else if (!ahead.length) empty(docs.body, 'No vehicle document expires in the next 45 days.');
  else {
    areaChart(docs.body, Array.from({ length: 46 }, (_, i) => ({ d: i ? `${i}` : 'today', n: ahead.filter((x) => x <= i).length })),
      { x: 'd', y: 'n', color: '--ink', aria: 'Vehicle documents expiring, by days from today' });
    docs.body.append(el('p', 'cap', esc(`${fmt(ahead.filter((x) => x <= 7).length)} in the next 7 days, ${fmt(ahead.length)} in the next 45.`
      + (dated > 0 ? ` ${fmt(dated)} more have already expired.` : ''))));
  }
  /* Uber files the paper of a car it has switched off as expired, with no
     date. No rule here can raise a paper without a date, so none is in the
     list above, and this is where the page says so. */
  if (undated) docs.body.append(el('p', 'cap', esc(`${fmt(undated)} ${ahead.length ? 'more ' : ''}${plural(undated, 'is', 'are')} marked expired with no date, so not in the list.`)));

  /* ── how to read it ──────────────────────────────────────────────────── */
  const how = panel('How to read this page', null, 'ins-how'); root.append(how.panel);
  how.body.append(statement([
    { label: 'Which dates', note: 'None. This page always shows the fleet as it is now.' , value: '' },
    { label: 'Costs', note: 'Estimates on the assumption printed under each. What a car really costs to hold is not recorded in FleetMirror.', value: '' },
    canc && span ? { label: 'Cancellations', note: `Each cancelled booking is taken as 30% of the average fare lost, ${dayStr(span.from)} to ${dayStr(span.to)}.`, value: '' } : null,
    { label: 'For information', note: 'News with no date to act by, such as bookings rising or rain ahead.', value: '' },
    { label: 'Resolved', note: 'Raised by an earlier check and not by the last one. Who took and closed a finding is on the finding\u2019s own page.', value: '' },
  ]));
  pageFoot({ colophon: [`${fmt(total)} open`, `${fmt(today)} to act on today`] }, root);
}

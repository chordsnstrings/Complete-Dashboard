/* Headcount and status — who is on the books, and who is working.
   ──────────────────────────────────────────────────────────────────────────
   No single platform can answer the questions on this page. Uber knows a driver
   is on its waiting list; Bolt knows one is suspended and which car they still
   hold; Yango and the hotel channel each know a third thing. Held together and
   joined against the bookings each person actually took, they become:

     #roster              everyone, by what they are doing
     #roster/pipeline     on the books, no booking yet
     #roster/idle         allowed to work, no booking in these dates
     #roster/blocked      blocked on every platform, and who still holds a car
     #roster/states       what each platform says, in its own word

   The last tab exists because a status we do not recognise must be visible
   rather than quietly bucketed: guessing wrong here describes somebody's
   employment incorrectly.

   THE SIDE STAGE (MASTER-PLAN, 2026-12-25). The page counted one person's
   records as several people (341 lines for 305 people; api/roster_people.js),
   said its status twice under two names ("Standing", "Reported as"), hid the
   possible duplicates in a paragraph under the table, and drew the tiles
   again as a bar. The words below are the audit's, except where they would
   have been untrue: see STATUS.in_pipeline and lastBookingRows(). */

import { donut, hbars, empty, fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, tabBar, note, pill, entity, dateStr, dtStr, money, pct, sourceLabel, countOf, plural, verdict, foldRows,
  UBER_FARE_WHY, glance, glanceBand, bandTiles, absenceBand, pageFoot, sourceToken, statement } from './ui.js';
import { q, href, state, windowLabel } from './data.js';
import { T, DEF } from './terms.js';
import { maybeSamePerson } from './name_twin.js';
/* ANS: the page's answer line and Act-on strip (answers.js). */
import { answer } from './answers.js';
import { excelButton } from './listexcel.js';
import { hides } from './access.js';

export const ROSTER_TABS = [
  { id: 'all', label: 'Everyone', ic: '◧' },
  { id: 'pipeline', label: 'Never driven and onboarding', ic: '⋯' },
  { id: 'idle', label: 'Idle', ic: '◌' },
  { id: 'blocked', label: 'Blocked', ic: '⊘' },
  { id: 'states', label: 'What each platform says', ic: '❑' },
];

/* One name per status, said the same on the tile, the bar, the Status column
   and the list a tile opens (cohorts.js). */
const STATUS = {
  working: 'Working',
  idle_this_window: 'Idle',
  never_started: 'Never driven',
  /* The audit's word for this one is "Onboarding". On production 3 of its 7
     people are inactive or refused, and calling a refused driver "onboarding"
     sends somebody to the wrong conversation; see categoryLabel(). */
  in_pipeline: 'Onboarding or refused',
  blocked: 'Blocked',
  // No platform described this person in a word we recognise, so nothing is
  // claimed about whether they can work.
  unclassified: 'Status not reported',
  // We hold no bookings for any platform this person is on, so their work is
  // unobserved rather than zero.
  activity_unknown: 'Bookings not collected',
};
/* The platform's word, without the code around it: Uber sends
   ONBOARDING_STATUS_WAITLIST, and the raw word stays on hover. */
const stateWord = (x) => ({ waitlist: 'waiting list', unknown: 'not known' })[x] || String(x || '—');
const ownWord = (x) => (x ? String(x).replace(/^ONBOARDING_STATUS_/, '').toLowerCase().replace(/_/g, ' ') : '—');
/* Waiting to start, by the platform's own word. */
const isOnboarding = (r) => (r.states || []).some((x) => x === 'onboarding' || x === 'waitlist');
/* The word a row wears. in_pipeline means "no platform this person holds
   permits work today", which is a different sentence for somebody on a waiting
   list than for somebody a platform refused, or who used to drive. */
export const categoryLabel = (r) => (r.category === 'in_pipeline'
  ? (isOnboarding(r) && !(r.lifetime_trips > 0) ? 'Onboarding' : 'Not allowed to work')
  : STATUS[r.category] || r.category);

/* Two records, one person — stated as a suspicion, never acted on as a merge.
   ─────────────────────────────────────────────────────────────────────────
   bin/numbers-audit.mjs put three payouts against rows on #roster/pipeline
   that did not carry them, and the reason turned out to be the finding rather
   than the fault: one man filed twice, once under the short name a platform
   issues him by (646 bookings) and once under his full legal name (none).

   The name fold cannot see it. It collapses case, whitespace and a repeated
   word, which is the noise it was written for; a name with three extra words
   in the middle is not noise, and folding on a shared prefix would merge real
   people. So the suspicion is printed beside the row, with the record to check
   it against, and nothing is merged: showing one person twice is recoverable
   and merging two people is not. Pairs already confirmed on the Same person
   page are one line before they reach here (api/roster_people.js). */
export const hasDriven = (p) => (p.trips || 0) > 0 || (p.lifetime_trips || 0) > 0;
export const twinFor = (r, drove) => drove.find((o) => maybeSamePerson(r.name, o.name)) || null;

/* What an absent date means, in the person's own terms.
     null lifetime    we collect no bookings for any platform they are on, so we
                      cannot say whether they have ever driven
     0                we looked and there is nothing: they have not
     >0 with no date  they have driven and the record carries no time */
const neverOrUnknown = (r) => (r.lifetime_trips == null
  ? '<span class="ent-off" title="we collect no bookings from any platform this person is on">not collected</span>'
  : r.lifetime_trips
    ? '<span class="ent-off">not recorded</span>'
    : '<span class="ent-off">never</span>');

const FILTER = {
  pipeline: (x) => ['in_pipeline', 'never_started', 'unclassified', 'activity_unknown'].includes(x.category),
  idle: (x) => x.category === 'idle_this_window',
  blocked: (x) => x.category === 'blocked',
};
const share = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : null);
/* With a platform or fleet chosen, an empty list says nothing about whether the
   platforms have sent theirs: "no platform has sent its list yet" was printed
   under a chip naming one that lists nobody (review of 2026-12-25). */
const nobodyListed = () => (state.platform || state.fleet
  ? 'Nobody is on a platform’s list of drivers for the platform and fleet chosen above.'
  : 'No platform has sent its list of drivers yet. It appears after the next collection.');

export async function renderRoster(root) {
  const tab = ROSTER_TABS.some((t) => t.id === state.param) ? state.param : 'all';
  root.innerHTML = '';
  root.append(tabBar(ROSTER_TABS, tab, (id) => href('roster', id === 'all' ? null : id)));
  const host = el('div', 'stack'); root.append(host);
  if (tab === 'states') return rosterStates(host);

  loading(host);
  const d = await q('/api/roster');
  host.innerHTML = '';
  answer(root, 'roster', d);
  const t = d.totals;
  /* Before the tiles: "0 of the 0 drivers on the books" and seven zeros over
     nobody were seven measurements of an empty list. */
  if (!d.people.length) { host.append(note(nobodyListed())); return; }
  const AKB = glanceBand(host, windowLabel());

  /* Only people who have produced nothing are given a possible duplicate. Two
     records that have BOTH driven are two working drivers until something
     other than a name says otherwise. */
  const drove = (d.people || []).filter(hasDriven);
  const people = (d.people || []).map((r) => ({
    /* One column, two sources, one sortable number: the trips' own fares where
       the platform prices them, the statement's fare line where it does not. */
    ...r, fares_shown: r.revenue ?? r.statement_fares ?? null,
    twin: hasDriven(r) ? null : twinFor(r, drove),
  }));
  const shown = FILTER[tab] ? people.filter(FILTER[tab]) : people;
  const holding = t.holding_vehicle_while_blocked || 0;

  verdict(AKB.vHost, {
    claim: `${fmt(t.working)} of the ${countOf(t.people, 'driver')} on the books took a booking in these dates`,
    figure: share(t.working || 0, t.people) || '—', unit: 'of the drivers worked',
    recommend: holding ? `${countOf(holding, 'blocked driver')} still ${holding === 1 ? 'holds a car. Take it' : 'hold a car. Take the cars'} back.` : null,
    cohort: holding ? 'roster-blocked-holding' : null,
  });

  const newcomers = people.filter((x) => x.category === 'in_pipeline' && isOnboarding(x) && !(x.lifetime_trips > 0)).length;
  const refused = (t.in_pipeline || 0) - newcomers;
  const TILES = [
    { label: 'Drivers on the books', value: fmt(t.people), hero: true,
      sub: t.multi_platform ? `${fmt(t.multi_platform)} on 2 or more platforms` : null },
    { label: 'Drove in these dates', value: fmt(t.working), sub: share(t.working || 0, t.people) },
    { label: 'Idle: allowed to work, no booking', value: fmt(t.idle_this_window), sub: share(t.idle_this_window || 0, t.people),
      cohort: t.idle_this_window ? 'roster-idle' : null },
    { label: 'Never driven', value: fmt(t.never_started), sub: 'no booking on any platform, ever',
      cohort: t.never_started ? 'roster-never-started' : null },
    { label: STATUS.in_pipeline, value: fmt(t.in_pipeline),
      sub: t.in_pipeline ? `${fmt(newcomers)} onboarding, ${fmt(refused)} inactive or refused` : null,
      cohort: t.in_pipeline ? 'roster-pipeline' : null },
    t.unclassified ? { label: STATUS.unclassified, value: fmt(t.unclassified), sub: 'the platform’s word is not one we know',
      cohort: 'roster-unclassified' } : null,
    t.activity_unknown ? { label: STATUS.activity_unknown, value: fmt(t.activity_unknown), sub: 'we get no bookings from their platform' } : null,
    { label: 'Blocked on every platform', value: fmt(t.blocked), sub: share(t.blocked || 0, t.people),
      cohort: t.blocked ? 'roster-blocked' : null },
    { label: 'Blocked but holding a car', value: t.blocked ? `${fmt(holding)} of ${fmt(t.blocked)}` : fmt(holding),
      sub: 'cost of an idle car: not recorded', cohort: holding ? 'roster-blocked-holding' : null },
  ];
  glance(AKB.tilesHost, bandTiles(TILES).tiles);

  if (tab === 'all') {
    headcount(host, t, people, d.people_basis);
    statusBar(host, d.people);
    const g = el('div', 'grid g2'); host.append(g);
    lastBooking(g, d.people);
    platformsHeld(g, d.people);
  }
  if (tab === 'pipeline') rosterPipeline(host, people.filter(FILTER.pipeline));
  if (tab === 'idle') rosterDormant(host, people.filter(FILTER.idle));

  if (!shown.length) {
    host.append(note(tab === 'idle'
      ? 'Everyone who is allowed to work took at least one booking in these dates.'
      : tab === 'blocked' ? 'Nobody is blocked on every platform they hold.'
        : 'Everybody on the books has driven.'));
    return;
  }

  const TITLE = {
    /* Short: a line over 15 words is cut to its first half (focus.js), and the
       half it lost here was which dates the money is for. */
    all: ['Everyone on the books', 'Everyone a platform lists.'],
    pipeline: ['Never driven and onboarding', 'Waiting, refused or never started.'],
    idle: ['Idle: allowed to work, no booking', 'No booking in these dates.'],
    blocked: ['Blocked on every platform', 'Refused by every platform.'],
  };
  const [rTitle, rSub] = TITLE[tab] || TITLE.all;
  const rp = panel(`${rTitle}: ${countOf(shown.length, 'driver')}`, `${rSub} Bookings and money: ${windowLabel()}.`, 'roster-table');
  excelButton(host, { list: 'headcount', root: host, panels: ['roster-table'], said: windowLabel() });
  host.append(rp.panel);
  const rosterTable = tableFrom(shown, columns(shown), { sortable: true, sortId: 'roster', defaultSort: { key: 'trips', dir: 'desc' },
    foot: totalRow(shown) });
  foldRows(rp.body, rosterTable, { shown: 12, total: shown.length, noun: 'driver', key: `roster-${tab}` });

  rosterAbsence(host, d, shown, tab, tab === 'blocked' ? carsHeld(shown) : null);
}

/* Every column of the drivers table, the ones the page is read for first
   (MASTER-PLAN mockup), the rest to the right. A column with nothing in it for this tab
   is left out, and what it would have said is in the "Not measured" band. */
/* The days somebody is away, today or in the next fourteen. Never why. */
const awayCell = (r) => (!r.away ? '<span class="ent-off">no</span>' : r.away.now ? `<b>until ${esc(dateStr(r.away.to))}</b>` : esc(r.away.from === r.away.to ? `on ${dateStr(r.away.from)}` : `from ${dateStr(r.away.from)} to ${dateStr(r.away.to)}`));

function columns(shown) {
  const any = (f) => shown.some(f);
  return [
    /* "Possible duplicate of" is said under the name, on the rows that have
       one: as a column it read "no match" on every other row. */
    { label: 'Driver', key: 'name',
      render: (r) => (r.driver_ext_id ? entity('driver', r.driver_ext_id, r.name || '(unnamed)') : esc(r.name || '—'))
        + (r.twin ? `<br><small class="dim" data-dup title="every word of one name is in the other, and that record has driven">Possible duplicate of ${
          entity('driver', r.twin.driver_ext_id, r.twin.name)} (${countOf(r.twin.lifetime_trips || 0, 'booking')})</small>` : '') },
    { label: 'Status', key: 'category', sortValue: (r) => categoryLabel(r), render: (r) => pill(categoryLabel(r), null) },
    { label: 'Accounts held', key: 'platforms',
      render: (r) => `${(r.platforms || []).map(sourceLabel).join(', ')}${r.accounts > (r.platforms || []).length
        ? ` <small class="dim">${r.accounts} accounts</small>` : ''}` },
    { label: 'Bookings', key: 'trips', num: true },
    { label: 'Trips Completed', key: 'completed', num: true, render: (r) => (r.completed == null
      ? '<span class="ent-off" title="no platform of theirs says how a booking ended">—</span>' : fmt(r.completed)) },
    /* The trips' fares where the trips carry them; the statement's own fare
       line where they do not, marked. Gross either way (terms.js). */
    ...(any((r) => r.fares_shown != null) ? [{ label: T.GROSS_REVENUE, key: 'fares_shown', num: true,
      render: (r) => (r.revenue != null ? `<span title="${esc(DEF[T.GROSS_REVENUE])}">${money(r.revenue)}</span>`
        : r.statement_fares != null
          ? `${money(r.statement_fares)}<span class="dim" title="no booking of theirs carries a fare; this is the fare line of ${
            countOf(r.statement_fare_periods, 'weekly statement')}"> from statement</span>`
          : `<span class="ent-off" title="no booking of theirs carries a fare — ${UBER_FARE_WHY}">—</span>`) }] : []),
    /* What the platforms reported paying for these days. Beside the fares and
       never added to them: it came out of that same money. */
    ...(any((r) => r.payout != null) ? [{ label: 'Settled by platform', key: 'payout', num: true,
      render: (r) => (r.payout == null
        ? '<span class="ent-off" title="no platform statement in these dates covers any of their accounts">—</span>'
        : `${money(r.payout)}${r.payout_days
          ? `<span class="dim" title="days in these dates that a platform statement covers"> · ${countOf(r.payout_days, 'day')}</span>` : ''}`) }] : []),
    { label: 'Last booking', key: 'last_ever', sortValue: (r) => (r.last_ever ? Date.parse(r.last_ever) : null),
      render: (r) => (r.last_ever ? `${dateStr(r.last_ever)} <small class="dim">${ago(r.days_since_last_trip)}</small>` : neverOrUnknown(r)) },
    /* Who planned the cars could not see that a driver is on leave: the days,
       never the kind (api/away.js, RUN Pb10). */
    ...(any((r) => r.away) ? [{ label: 'Away', key: 'away', sortValue: (r) => r.away?.from || null, render: awayCell }] : []),
    { label: 'Platform status', key: 'states', sortValue: (r) => (r.states || []).join(', '),
      render: (r) => ((r.states || []).length ? `<span title="what each platform calls it">${esc(r.states.map(stateWord).join(', '))}</span>`
        : '<span class="ent-off" title="on this page because they drove; no platform lists them now">on no platform’s list</span>') },
    { label: 'Car', key: 'plates',
      render: (r) => ((r.plates || []).length
        ? (r.plates || []).slice(0, 2).map((p2) => entity('vehicle', p2, p2)).join(' ')
        : '<span class="ent-off" title="no record attaches a car to this person">none</span>') },
    ...(any((r) => r.km != null) ? [{ label: 'Distance (km)', key: 'km', num: true, render: (r) => (r.km == null
      ? '<span class="ent-off" title="no booking of theirs in these dates carries a distance">—</span>' : fmt(r.km)) }] : []),
    { label: 'Bookings ever', key: 'lifetime_trips', num: true,
      render: (r) => (r.lifetime_trips != null ? fmt(r.lifetime_trips) : neverOrUnknown(r)) },
    { label: 'First booking', key: 'first_trip', sortValue: (r) => (r.first_trip ? Date.parse(r.first_trip) : null),
      render: (r) => (r.first_trip ? dateStr(r.first_trip) : neverOrUnknown(r)) },
    ...(any((r) => r.score != null) ? [{ label: 'Bolt driver score (0–100)', key: 'score', num: true,
      render: (r) => (r.score == null
        ? '<span class="ent-off" title="only Bolt scores drivers, and only its own">—</span>' : fmt(r.score)) }] : []),
    ...(any((r) => r.observed_at) ? [{ label: 'Last seen on a platform roster', key: 'observed_at',
      sortValue: (r) => (r.observed_at ? Date.parse(r.observed_at) : null),
      render: (r) => (r.observed_at
        ? `${dateStr(r.observed_at)} <small class="dim">${ago(Math.floor((Date.now() - Date.parse(r.observed_at)) / 864e5))}</small>`
        : '<span class="ent-off">not listed now</span>') }] : []),
    ...(any((r) => r.reason) ? [{ label: 'Platform’s reason', key: 'reason',
      render: (r) => (r.reason
        ? `<span class="wrap" title="${esc(r.reason)}">${esc(String(r.reason).slice(0, 90))}${String(r.reason).length > 90 ? '…' : ''}</span>`
        : '<span class="ent-off" title="a platform gives a reason only when it blocks somebody">none given</span>') }] : []),
  ];
}
const ago = (n) => (n == null ? '' : n <= 0 ? 'today' : `${countOf(n, 'day')} ago`);

/* A total under every column that can be added. A person counted once each. */
function totalRow(rows) {
  const sum = (k) => { const v = rows.map((r) => r[k]).filter((x) => x != null); return v.length ? v.reduce((a, x) => a + Number(x), 0) : null; };
  const f = (k, how = fmt) => { const v = sum(k); return v == null ? '' : how(v); };
  return { name: `Total, ${countOf(rows.length, 'driver')}`, trips: f('trips'), completed: f('completed'), km: f('km'),
    fares_shown: f('fares_shown', money), payout: f('payout', money), lifetime_trips: f('lifetime_trips') };
}

/* HOW THE HEADCOUNT IS REACHED, as an addition a reader can check.
   This page read 341 and the Drivers page 323 for one window (2026-12-25).
   The audit proposed "341 − 18 merged = 323", which lands on the number and is
   not what happened: 36 records were a second one of somebody already counted,
   and 18 people on that page are on no platform's list any more. */
function headcount(host, t, people, basis) {
  const p = panel('How the headcount is reached', 'From the platforms’ lists to the number on the Drivers page.', 'roster-headcount');
  host.append(p.panel);
  const second = Math.max(0, (t.records ?? t.people) - t.people - (t.company_accounts || 0));
  const twins = people.filter((r) => r.twin).length;
  p.body.append(statement([
    t.records != null ? { label: 'Records on the platforms’ lists', value: fmt(t.records), note: 'Accounts with the same name are one record.' } : null,
    t.records != null ? { label: 'Less: second record of the same person', value: second ? `−${fmt(second)}` : '0',
      note: 'Already confirmed as one person.' } : null,
    t.company_accounts ? { label: 'Less: accounts of the company itself', value: `\u2212${fmt(t.company_accounts)}`,
      note: 'A platform lists the company under its own name. It is not a person.' } : null,
    { label: 'Drivers on the books', value: fmt(t.people), kind: 'total' },
    t.off_roster != null ? { label: 'Add: drove before, on no platform’s list now', value: fmt(t.off_roster), note: 'Not in the headcount above.' } : null,
    t.off_roster != null ? { label: 'Drivers page', html: `<a href="${href('drivers')}">${fmt(t.people + t.off_roster)}</a>`, kind: 'total',
      note: 'The same people, counted the same way.' }
      : { label: 'Drivers page', na: state.platform || state.fleet ? 'Compared only with every platform and both fleets chosen.'
        : 'Not compared yet: the list of everyone who ever drove is rebuilt after the next collection.' },
  ].filter(Boolean)));
  if (basis) p.body.append(note(basis));
  p.body.append(el('p', 'cap', twins
    ? `Possible duplicate records, to review: <b>${fmt(twins)}</b>. Each shares every word of a name with somebody who has driven. They are counted as `
      + `separate people until somebody confirms them on <a href="${href('same-person')}">Possible duplicates</a>.`
    : 'Nobody here who has never driven shares a name with somebody who has.'));
}

/* What everyone is doing: one bar whose key prints each status's share. It printed the
   counts, which are the figures of the tiles directly above it. */
function statusBar(host, people) {
  const { panel: p1, body } = panel('Status of every driver', 'Click a part to open its drivers.', 'roster-status');
  const to = { in_pipeline: ['roster', 'pipeline'], never_started: ['roster', 'pipeline'],
    unclassified: ['roster', 'pipeline'], activity_unknown: ['roster', 'pipeline'],
    idle_this_window: ['roster', 'idle'], blocked: ['roster', 'blocked'], working: ['drivers'] };
  const keyOf = {};
  const parts = Object.keys(STATUS).map((k) => {
    const n = people.filter((x) => x.category === k).length;
    const label = STATUS[k];
    keyOf[label] = k;
    return { label, n };
  }).filter((x) => x.n);
  /* On the page before it is drawn (2026-12-28): drawn first, the strip had no
     width yet, was drawn at 720 units and shown on a phone at half size, 6 px
     words, until the next redraw: 5 of 72 openings still showed it after a
     second. Its own box: a redraw after layout clears its host. */
  host.append(p1);
  const box = el('div'); body.append(box);
  donut(box, parts, { as: 'bar100', clickable: (x) => !!to[keyOf[x.label]],
    onClick: (x) => { const go = to[keyOf[x.label]]; if (go) location.hash = href(...go); } });
}

/* Days since the last booking, every driver in exactly one row.
   The audit read 258 + 78 = 336 of 341 and asked for a "date unknown: 5" row.
   Nobody's date is unknown: the five had never driven either, but were
   onboarding or blocked, so "Never driven" did not count them. The row that
   makes the table add up is everybody with no booking ever. */
export function lastBookingRows(people) {
  const B = [['Today', 0, 1], ['1–6 days ago', 1, 7], ['7–29 days ago', 7, 30], ['30–89 days ago', 30, 90],
    ['90–179 days ago', 90, 180], ['180 days ago or more', 180, Infinity]];
  const dated = people.filter((r) => r.days_since_last_trip != null && r.last_ever);
  const rest = people.filter((r) => !(r.days_since_last_trip != null && r.last_ever));
  const never = rest.filter((r) => r.lifetime_trips === 0);
  const started = never.filter((r) => r.category === 'never_started').length;
  const unseen = rest.filter((r) => r.lifetime_trips == null).length;
  const undated = rest.length - never.length - unseen;
  return [
    ...B.map(([when, lo, hi]) => ({ when, n: dated.filter((r) => Math.max(0, r.days_since_last_trip) >= lo && Math.max(0, r.days_since_last_trip) < hi).length })),
    { when: 'Never', n: never.length, note: never.length > started
      ? `${fmt(started)} never driven, ${fmt(never.length - started)} onboarding, refused or blocked` : '' },
    ...(unseen ? [{ when: 'Bookings not collected', n: unseen, note: 'their platform sends us no bookings' }] : []),
    ...(undated ? [{ when: 'Date not recorded', n: undated, note: '' }] : []),
  ];
}
function lastBooking(host, people) {
  const p = panel('Days since last booking', 'On any platform, counted from today.', 'roster-recency');
  host.append(p.panel);
  if (hides('BK')) { empty(p.body, ''); return; }
  const rows = lastBookingRows(people);
  p.body.append(tableFrom(rows, [
    { label: 'Last booking', key: 'when', render: (r) => `${esc(r.when)}${r.note ? ` <small class="dim">${esc(r.note)}</small>` : ''}` },
    { label: 'Drivers', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'Share', key: 'share', num: true, render: (r) => share(r.n, people.length) },
  ], { compact: true, foot: { when: 'Total', n: fmt(people.length), share: '100%' } }));
}
function platformsHeld(host, people) {
  const p = panel('Platforms each driver has an account on',
    'Platform accounts with the same name are counted as one person.', 'roster-platforms');
  host.append(p.panel);
  const by = new Map();
  people.forEach((x) => { const n = (x.platforms || []).length; by.set(n, (by.get(n) || 0) + 1); });
  p.body.append(tableFrom([...by.entries()].sort((a, b) => a[0] - b[0]).map(([k, n]) => ({ k, n })), [
    { label: 'Accounts on', key: 'k', render: (r) => countOf(r.k, 'platform') },
    { label: 'Drivers', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'Share', key: 'share', num: true, render: (r) => share(r.n, people.length) },
  ], { compact: true, foot: { k: 'Total', n: fmt(people.length), share: '100%' } }));
}
/* The statuses of the people who have not started, as one bar. */
function rosterPipeline(host, rows) {
  const p = panel('Why they are not working', 'By status', 'roster-pipe');
  host.append(p.panel);
  const by = new Map();
  rows.forEach((r) => by.set(categoryLabel(r), (by.get(categoryLabel(r)) || 0) + 1));
  if (!by.size) { empty(p.body, 'Everybody on the books has driven.'); return; }
  donut(p.body, [...by.entries()].sort((a, b) => b[1] - a[1]).map(([label, n]) => ({ label: `${label} ${fmt(n)}`, n })), { as: 'bar100' });
}
/* Idle longest: the twelve whose last booking is oldest. */
function rosterDormant(host, rows) {
  const p = panel('Idle for longest', 'The twelve drivers whose last booking is oldest. They are still allowed to work.', 'roster-dormant');
  host.append(p.panel);
  const r = rows.filter((x) => x.days_since_last_trip != null).sort((a, b) => b.days_since_last_trip - a.days_since_last_trip).slice(0, 12);
  if (!r.length) { empty(p.body, 'Nobody here has a last booking on record.'); return; }
  hbars(p.body, r.map((x) => ({ label: x.name || '(unnamed)', n: x.days_since_last_trip, id: x.driver_ext_id })),
    { signed: false, color: '--mk-fill', valueFmt: (v) => `${fmt(v)} days`,
      onClick: (x) => { if (x.id) location.hash = href('driver', x.id); } });
}
/* One entry per CAR, with how many blocked drivers hold it: two on one car is
   two people, not a typo. */
function carsHeld(shown) {
  const holding = shown.filter((x) => x.holding_vehicle_while_blocked);
  if (!holding.length) return null;
  const per = new Map();
  holding.forEach((x) => (x.plates || []).forEach((p2) => per.set(p2, (per.get(p2) || 0) + 1)));
  const plates = [...per.entries()].sort((a, b) => b[1] - a[1]);
  return { n: holding.length, html: `${countOf(holding.length, 'blocked driver')} still ${plural(holding.length, 'has', 'have')} ${plates.length === 1 ? 'a car' : countOf(plates.length, 'car')}: `
    + plates.slice(0, 12).map(([p2, k]) => entity('vehicle', p2, p2) + (k > 1 ? ` <span class="dim">(${k} drivers)</span>` : '')).join(', ')
    + (plates.length > 12 ? ` <span class="dim">and ${fmt(plates.length - 12)} more</span>` : '')
    + '. Since when, and at what cost, is not recorded.' };
}
function rosterAbsence(host, d, shown, tab, held = null) {
  const noReason = shown.filter((r) => !r.reason).length;
  const cells = [
    { label: 'Platform’s reason for a status', fig: noReason ? `${fmt(noReason)} of ${fmt(shown.length)}` : null, none: 'Every driver has one',
      why: noReason ? `${countOf(noReason, 'driver')} ${plural(noReason, 'carries', 'carry')} no reason. A platform gives one only when it blocks somebody.` : 'Every driver here carries a reason.' },
    { label: `${T.NET_REVENUE} per driver`, fig: null, none: 'Not on this page',
      why: `${T.GROSS_REVENUE} here is before commission. The driver’s page has ${T.NET_REVENUE}, under Money.` },
    shown.length && 'away' in shown[0] && !shown.some((r) => r.away) ? { label: 'Away', fig: null, none: 'Nobody on record', why: 'No leave or absence is recorded for these drivers from today to two weeks ahead.' } : null,
    { label: 'Company accounts', fig: d.totals?.company_accounts ? `${fmt(d.totals.company_accounts)} left out` : null, none: d.totals?.company_accounts === 0 ? 'None found' : 'Not read',
      why: d.totals?.company_accounts == null ? 'The company\u2019s own accounts could not be read. One may be counted as a driver.' : 'Listed under the company\u2019s own name. One under a person\u2019s name cannot be told apart.' },
    { label: 'Who is one person', fig: null, none: 'By name, then by review', why: 'Records with the same name, or confirmed on Possible duplicates, count as one person.' },
  ];
  if (held) cells.unshift({ label: 'Blocked but holding a car', hl: true, fig: `${fmt(held.n)} of ${fmt(shown.length)}`, html: true, why: held.html });
  if (tab === 'idle') {
    cells.unshift({ label: 'Why they took no booking', fig: null, none: 'Not recorded',
      why: 'Recorded leave stands under Away. The others may be sick. Widen the dates first.' });
  }
  const absHost = el('div'); host.append(absHost);
  absenceBand(absHost, cells);
  pageFoot({ colophon: [windowLabel(), `${fmt((d.totals || {}).people)} on the books`] }, host);
}

async function rosterStates(host) {
  loading(host);
  const d = await q('/api/roster/states');
  host.innerHTML = '';
  const AKB = glanceBand(host, 'As each platform last sent it');
  const none = d.no_state_reported || [], words = d.unrecognised_words || [];
  const TILES = [
    /* Accounts, not people: a person on two platforms is two here. */
    { label: 'Platform accounts', value: fmt(d.rows), sub: 'a driver on two platforms has two' },
    { label: 'Oldest reading', value: d.oldest_observation ? dtStr(d.oldest_observation) : '—' },
    { label: 'Newest reading', value: d.newest_observation ? dtStr(d.newest_observation) : '—' },
    { label: 'Words we do not know', value: fmt(words.length), sub: words.length ? 'listed below, as sent' : null },
    { label: 'Platforms that send no status', value: fmt(none.length), sub: none.map((r) => sourceLabel(r.platform)).join(', ') || null },
  ];
  glance(AKB.tilesHost, bandTiles(TILES, { reasons: { 'Oldest reading': 'no account carries the time it was read', 'Newest reading': 'no account carries the time it was read' } }).tiles);
  if (!d.by_state.length) return empty(host, nobodyListed());
  statesMultiples(host, d.by_state);
  if (words.length) {
    const { panel: p, body } = panel('Words we do not know',
      'Kept as the platform sent it. Whether these drivers can work is not known.');
    body.append(tableFrom(words, [
      { label: 'Platform', key: 'platform', render: (r) => sourceLabel(r.platform) },
      { label: 'The platform’s word', key: 'word', render: (r) => `<span title="${esc(r.word)}">${esc(ownWord(r.word))}</span>` },
      { label: 'Accounts', key: 'n', num: true },
    ]));
    host.append(p);
  }
  if (none.length) {
    host.append(note(`${none.map((r) => `${sourceLabel(r.platform)} (${countOf(r.n, 'account')})`).join(', ')} `
      + `${plural(none.length, 'sends', 'send')} no status. These drivers are on the books; whether they can work is not known from there.`));
  }
  const sp = panel(`What each platform says: ${countOf(d.by_state.length, 'status', 'statuses')}`,
    'One row per platform and status, with the platform’s own word beside ours.');
  host.append(sp.panel);
  const sum = (k) => d.by_state.reduce((a, r) => a + (r[k] || 0), 0);
  sp.body.append(tableFrom(d.by_state, [
    { label: 'Platform', key: 'platform', render: (r) => sourceLabel(r.platform) },
    { label: 'Status', key: 'state', render: (r) => esc(stateWord(r.state)) },
    { label: 'Platform’s own word', key: 'state_raw', render: (r) => `<span title="${esc(r.state_raw || '')}">${esc(ownWord(r.state_raw))}</span>` },
    { label: 'Accounts', key: 'n', num: true },
    { label: 'With a car', key: 'with_vehicle', num: true,
      render: (r) => `${fmt(r.with_vehicle)} <small class="dim">${pct((r.with_vehicle / r.n) * 100, 0)}</small>` },
  ], { foot: { platform: 'Total', n: fmt(sum('n')), with_vehicle: fmt(sum('with_vehicle')) } }));
  pageFoot({ colophon: ['status on each platform', countOf(d.rows, 'account')] }, host);
}

/* One small chart per platform, in that platform's color and under its name. */
function statesMultiples(host, byState) {
  const plats = [...new Set(byState.map((r) => r.platform))];
  if (!plats.length) return;
  const p = panel('Status on each platform', 'Accounts by status, and how many of them have a car.', 'roster-multiples');
  host.append(p.panel);
  const g = el('div', 'grid g2'); p.body.append(g);
  for (const pl of plats) {
    const box = el('div');
    /* The chart draws in its own box: hbars() clears its host first, which
       wiped the platform's name off every one of these charts. */
    const chart = el('div');
    box.append(el('h4', 'sub', esc(sourceLabel(pl))), chart);
    /* One bar per status: Uber's "accepted" and "applied" are both onboarding,
       and two bars with one name read as a mistake. The table keeps the words. */
    const by = new Map();
    for (const r of byState.filter((x) => x.platform === pl)) {
      const c = by.get(r.state) || { state: r.state, n: 0, with_vehicle: 0 };
      c.n += r.n; c.with_vehicle += r.with_vehicle; by.set(r.state, c);
    }
    const rows = [...by.values()].sort((a, b) => b.n - a.n);
    hbars(chart, rows.map((r) => ({ label: `${stateWord(r.state)} · ${fmt(r.with_vehicle)} with a car`, n: r.n })),
      { signed: false, color: sourceToken(pl) || '--mk-fill' });
    g.append(box);
  }
}

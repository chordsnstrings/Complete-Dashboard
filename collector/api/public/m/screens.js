/* The phone's screens.
   ─────────────────────────────────────────────────────────────────────────
   Five destinations and the drill-downs behind them. The set is not the
   desktop's fourteen views shrunk: it is what someone actually opens a phone
   for — is the fleet working, is the money arriving, who is out, where are the
   cars, and what needs doing — with everything else one tap away in More.

   Every screen is `async (deck, ctx)`. `ctx.alive()` is false once the reader
   has navigated away, and every await is followed by a check: on a slow
   connection a reader taps twice, and the second screen must not be painted
   over by the first one's response arriving late.
*/
import { state, q, qAll, qChan, api, href, windowLabel, hidesRange, oneRecord, personIdOf, personAddr, adminHeader } from '../data.js';
import { VIEWS, SECTIONS, SUB_PAGES, DRILL_LABEL, rowOf, sectionOf, jobs } from '../menu.js';
import { icon } from '../icons.js';
import { el, esc, money, fmt, dayStr, card, lede, stats, rows, row, seg, search, chips,
  skeleton, empty, failed, spark, bars, unwrap, cut, splitToday, atGlance, rowMark, dayField, under } from './ui.js';
/* The redesign's page-contract pieces (docs/UI-REDESIGN-PLAN.md "Phone PWA —
   redesign"), the desktop's own: the numbered section head and the absence
   band, so a phone section and a desktop panel are one form, and the reason
   the desktop gives for an unpriced booking is the sentence the phone gives. */
import { secHead, absenceBand, UBER_FARE_WHY, swatch, statement } from '../ui.js';
/* A driver's money, from the one reader his own page uses. */
import { readDriverMoney, splitAbsent, notMeasured } from '../drivermoney.js';
import { moneyTile } from '../earnglance.js';
import { takenWords } from '../money_parts.js';
/* The deposit rules, shared with the desktop form rather than copied. A
   validation living in two bundles is how the phone comes to refuse what the
   desktop accepts — and the person standing next to the car with the cash in
   their hand is the one who finds out. */
import { compress, putReceipt, keepOne, submitEntry, recorders, defaultRecorder, recorderLabel, aed, parseAmount,
  loadPeople, personRef } from '../deposit_core.js';
/* The one place a channel key becomes a word a person reads — and the one
   place an instant becomes a clock. Both shared with the desktop rather than
   copied, so 'fms' is "FMS telematics" on both screens and 13:00Z is 17:00 on
   both: timeStr and dtStr pass timeZone: TZ, which is what makes the phone's
   collector-health times equal the ones on the desktop page beside them. */
import { sourceLabel, timeStr, dtStr, dateStr, plural, custodyText, standingNote, dialable,
  countOf, TIER_SHORT,
  alertRateFigure, splitAlerts, avgKmSub, pct as pctOf } from '../ui.js';
import { dubaiClock, dubaiDay, dayMonth, monthYear } from '../tz.js';
import { who, roleNames, signOut, fleetNames, fleetLabel, canOpenView, levelOf, mayJob, hides, NOT_SHOWN, trueWhy } from '../access.js';
import { todayLive, tripValue, keptShare, netEstimate } from '../today.js';
import { targetLive, targetView, downloadToday } from '../target.js';
import { targetHoursLive, hourChart, REFRESH_MS } from '../targetpage.js';
/* The three words the desktop page uses for the three states it refuses to
   colour. Imported rather than retyped — see the comment on GREY there. */
import { excelButton } from '../listexcel.js';
import { GREY, startWords, onlineWords, probableCar, notCheckedLine, feedLine, startGroups, beforeStart } from '../onlinetime.js';
import { EVERYBODY, readLate, lateClaim, drawLate, lateRest, keepLate, ownStart } from '../lateown.js';
import { parseParam, pageHref, listUrl, watchUrl, parseSpans, HOTEL_WORD, shortDay as lpDay, spanWords as lpSpan, pts as lpPts } from '../lowperf.js';
import { reach } from '../reach.js';
import { focusSwitch } from './focus-m.js';
import { isTesla, maySend, teslaControl, teslaLine, teslaQuick } from '../tesla_quick.js';
import { carsOf, countsOf, feedsDown, downWhy, ageText, byState, noPlaceWhy, untracked, FRESH_MIN } from '../live_model.js';
import { safetyOf, timesFleet, typeMakes, typeLabel } from '../safety_model.js';
import { unitFor } from '../metric_unit.js';
import { T, OPS, NO_BANK_FEED, areaName } from '../terms.js';
import { outcomeWord, noDriverWords } from '../bookingwords.js';
import { findingSentence, findingsWindow, foundLine, gapOf, inUnit, sideOf } from '../findingwords.js';
import { verdictLabel, seenBy } from '../unauthorized_words.js';
import { catBadge, noCategories, catFailure, tierBadge } from '../category.js';
import { medianGain, RANK_FLOOR_H } from '../hourrates.js';

/* THE FIVE TABS, and which pages light each one: the sections of the menu
   (../menu.js), so a page added to the menu has its tab without a line here.
   They were five lists typed by hand, and #driver-category, #retention,
   #cancellations and thirteen more opened with no tab lit at all. `screens` are
   the phone's own addresses, which the menu does not know. `ic` is the section's
   mark (../icons.js), the same drawing the desktop's menu shows. */
export const TABS = [
  { id: 'today', route: 'today', label: 'Today', ic: 'sun', secs: ['Today'], screens: ['today'] },
  { id: 'money', route: 'money', label: 'Finance', ic: 'coins', secs: ['Finance', 'Record'], screens: ['money'] },
  { id: 'people', route: 'people', label: 'Drivers', ic: 'users', secs: ['Drivers'], screens: ['people'] },
  { id: 'fleet', route: 'fleet', label: 'Fleet', ic: 'car', secs: ['Fleet'], screens: ['fleet'] },
  { id: 'more', route: 'more', label: 'More', ic: 'ellipsis', secs: ['Unauthorized trips', 'Operations', 'Records and set-up'], screens: ['more', 'credentials', 'account'] },
];
/** The tab a page belongs to, or null for an address that is no page. */
export const tabOf = (view, param) => TABS.find((t) => t.screens.includes(view) || t.secs.includes(sectionOf(view, param))) || null;

/* The header names the window the screen is ACTUALLY showing. It said
   "Last N days" unconditionally, which under a calendar period is a label for
   a window the screen is not using. */
const WINDOW_NOTE = () => windowLabel()
  + (state.platform ? ` · ${sourceLabel(state.platform)}` : '') + (state.fleet ? ` · ${fleetLabel(state.fleet)}` : '');

/* THE HEADER. A page of the menu is called what the menu calls it, on both
   shells: this was a second list of 60 names, twenty-one of them with the line
   "Built for a bigger screen". Written here are only the phone's own addresses
   (they have no row in the menu), and the short line under a name where the
   screen has something truer to say than the window. */
const OWN_TITLE = {
  today: ['Today', () => `Now, then ${windowLabel().replace(/^(This|Last)/, (w) => w.toLowerCase())}`],
  target: ['Today', () => OWN_TITLE.today[1]()],
  money: ['Finance', () => WINDOW_NOTE()],
  people: ['Drivers', () => WINDOW_NOTE()],
  fleet: ['Cars', () => WINDOW_NOTE()],
  more: ['More', () => 'Every page, as in the menu'],
  credentials: ['Paste a credential', () => 'Tested before it is stored'],
};
const OWN_SUB = {
  deposits: 'One driver, one amount', 'online-time': 'Who to call', payouts: 'Platform reports',
  charging: 'Yesterday and today', 'low-performers': 'Against their own target',
  live: 'Positions now', sources: 'Is each source still collecting',
};
export function titleFor(view, param) {
  if (view === 'target' && param === 'hours') return { title: 'Every hour of today', sub: 'Both fleets' };
  const own = OWN_TITLE[view];
  if (own) return { title: own[0], sub: own[1]() };
  const row = rowOf(view);
  const line = OWN_SUB[view] || (hidesRange(view) || oneRecord(view) ? sectionOf(view, param) || '' : WINDOW_NOTE());
  if (row) {
    const tab = (SUB_PAGES[view] || []).find((x) => x.param === param);
    return { title: tab?.label || row.label, sub: line };
  }
  if (view === 'vehicle' && param) return { title: param, sub: line };
  if (DRILL_LABEL[view]) return { title: DRILL_LABEL[view], sub: line };
  return { title: 'Page not found', sub: '' };
}

/* A number the API sends as a string stays a string all the way to the screen
   unless something converts it — `round(sum(...)::numeric)` comes back as
   "100733", and "100733" + 0 is a bug waiting for a total. */
const n = (v) => (v == null || v === '' ? null : Number(v));
const D3M = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/* Where the window is changed from, in the words of the shell the reader has.
   The old phone opened its sheet from a ⋮ in the header; the redesign has no
   ⋮ — its control bar names the window and opens the same sheet — so an empty
   state telling a reader to use "the ⋮ menu" would point at a control that
   is not on their screen. */
const WIDEN = () => ('Widen the window from the bar above.');
const countOfDays = (nDays) => `${fmt(nDays)} ${nDays === 1 ? 'day' : 'days'}`;

/* ── the month's target, under the day (../target.js) ─────────────────────
   Today's own cell is the head of this screen now, so the card holds what is
   left: yesterday, the month so far and the month. */
function targetBand(vm) {
  const box = el('div', 'targetnow tg-phone');
  if (vm.absent) {
    box.append(el('p', 'tg-absent', esc(vm.absent)));
  } else {
    const g = el('div', 'tg-cells');
    for (const x of vm.cells.filter((c) => !/(^|-)today$/.test(c.key))) {
      const cell = el('div', `tg-cell${x.tone ? ` tg-${x.tone}` : ''}`);
      cell.dataset.tg = x.key;
      cell.append(el('span', 'tg-l', esc(x.label)), el('b', 'tg-v', esc(x.value)));
      if (x.bar != null) {
        const b = el('span', 'tg-bar');
        const i = document.createElement('i');
        i.style.width = `${x.bar.toFixed(1)}%`;
        b.append(i);
        cell.append(b);
      }
      for (const sub of x.subs) cell.append(el('span', `tg-sub${sub.tone ? ` tg-${sub.tone}` : ''}`, esc(sub.text)));
      g.append(cell);
    }
    /* A chart here, not thirty-one controls: a day's square is eleven
       pixels wide at 390px, a quarter of what a thumb needs (44px,
       test/phone_arkiv), so on the phone it says its day and links nowhere.
       The desktop's squares are links; a pointer can hit them. */
    const strip = el('div', 'tg-strip');
    for (const d of vm.strip) {
      const a = el('span', `tg-d tg-${d.tone}`, String(d.n));
      a.title = d.title;
      a.setAttribute('aria-label', d.title);
      strip.append(a);
    }
    box.append(g, strip);
  }
  return box;
}
function targetCard(vm) {
  const c = card(vm.title, vm.meta ? `${vm.scope} \u00b7 ${vm.meta}` : vm.scope);
  c.card.classList.add('m-target');
  const box = targetBand(vm);
  const btn = el('button', 'm-btn tg-xl', 'Download today as Excel');
  btn.type = 'button';
  const msg = el('p', 'm-cap');
  msg.hidden = true;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    msg.hidden = true;
    try { await downloadToday(); } catch (e) { msg.textContent = e.message; msg.hidden = false; }
    finally { btn.disabled = false; }
  });
  c.body.append(box, btn, msg);
  return c.card;
}
/* The trips minimum, the revenue card's twin — the operator, the same day:
   "There should also be a minimum 12 trips per day per active driver. there
   should be a similar chart for that too." Same words as the desktop's band
   (../target.js tripsView), the same cells, the same strip. */
function tripsCard(b) {
  const c = card(b.title, b.meta ? `${b.scope} \u00b7 ${b.meta}` : b.scope);
  c.card.classList.add('m-target');
  c.body.append(targetBand(b));
  return c.card;
}

/* ── THE JOBS DONE ON THE MOVE ────────────────────────────────────────────
   Take cash, book a garage visit, answer an unauthorized trip, call a driver
   who has not started. The list is ../menu.js JOBS, and a job is drawn only
   when its page is on the menu and this reader may open it: a job whose page
   is not built yet is not here, and one whose page arrives appears without a
   line in this file. */
export function jobList(host, { but = null } = {}) {
  const list = jobs().filter((j) => j.view !== but && mayJob(j) && canOpenView(j.view, undefined, undefined, { phone: Boolean(SCREENS[j.view]) }));
  if (!list.length) return null;
  const nav = el('nav', 'm-jobs');
  nav.setAttribute('aria-label', 'Do a job');
  for (const j of list) {
    const a = el('a', 'm-job', `<span aria-hidden="true">${icon(j.ic)}</span><b>${esc(j.label)}</b>`);
    a.href = href(...j.to);
    a.dataset.job = j.view;
    nav.append(a);
  }
  host.append(el('p', 'm-sec', 'Do a job'), nav);
  return nav;
}

/* ── TODAY, BEFORE ANYTHING ELSE ──────────────────────────────────────────
   WHAT WAS WRONG (the audit of 2026-12-24, phone-today 1). The screen called
   Today opened on December's target and the trips target, then two six-row
   hourly tables, and the day itself, 500 bookings and AED 29,874.81, was the
   last card. And the day had two Gross Revenues: the live strip's estimate in
   one card and the hour-by-hour estimate in another, read at two moments.

   NOW. The first line is the day's Gross Revenue against its target, the
   second the trips against theirs; one Gross Revenue on the screen, the
   Target page's own (GET /api/target/hours), and the live strip's
   (GET /api/day) only where no target is set or shown. Net Revenue is the
   desktop strip's estimate on that same Gross (today.js netEstimate): the
   tile named "Net earnings" was a fare here, a statement there and "worked
   out" elsewhere, and its line said so in 14 words. */
function dayHead(h, now, kept) {
  const R = h && !h.revenue?.absent ? h.revenue : null;
  const P = h && !h.trips?.absent ? h.trips : null;
  const tv = now ? tripValue(now, fmt, sourceLabel) : { amount: null };
  const gross = R ? R.done : tv.amount;
  const est = R ? R.estimate : tv.estimated;
  return { R, P, tv, gross, est, net: netEstimate(gross, kept),
    grossName: est ? `${T.GROSS_REVENUE} (est.)` : T.GROSS_REVENUE,
    clock: h?.clock || now?.asOf || dubaiClock().hhmm };
}
const share = (a, b) => (b > 0 ? `${fmt((a / b) * 100, 0)}%` : null);
function drawDay(host, { h, now, kept, why }) {
  host.innerHTML = '';
  const x = dayHead(h, now, kept);
  const { R, P } = x;
  const today = dayMonth(new Date(), { weekday: true });
  /* Nothing answered is not nothing booked (the live strip still answers with
     its cars when its bookings did not come). */
  if (!R && !P && now?.bookings == null) {
    lede(host, { claim: 'Today could not be read just now', sub: `${today}, ${x.clock} Dubai. It is asked again every minute.${why ? ` ${why}` : ''}`, tone: 'warn' });
    return;
  }
  /* Before the first booking there is no figure to show, only the target: a
     row of noughts at 06:00 reads as a dead fleet. */
  if (!(R?.done > 0) && !(P?.done > 0) && !now?.started) {
    const aim = [R ? money(R.target) : null, P ? countOf(P.target, 'trip') : null].filter(Boolean).join(' and ');
    lede(host, { claim: 'No booking has landed yet today',
      sub: `${today}, ${x.clock} Dubai, on any platform.${aim ? ` Today’s target is ${aim}.` : ''}${now?.tracked ? ` ${fmt(now.fresh ?? 0)} of ${countOf(now.tracked, 'car')} with a tracker are reporting.` : ''}` });
    if (why) host.append(el('p', 'tg-absent', esc(`Today’s target could not be read: ${why}`)));
    return;
  }
  const trips = P ? `${fmt(P.done)} of ${countOf(P.target, 'trip')} done` : now?.completed != null ? `${countOf(now.completed, 'trip')} done` : null;
  lede(host, {
    claim: x.gross == null ? (trips || `${fmt(now?.bookings)} bookings so far today`)
      : R ? `${money(x.gross)} of today’s ${money(R.target)}` : `${money(x.gross)} ${T.GROSS_REVENUE} so far today`,
    sub: `${today}, to ${x.clock}, both fleets.${x.gross != null && trips ? ` ${trips}.` : ''}`
      + (R ? ` ${T.GROSS_REVENUE} is ${R.ahead >= 0 ? `▲ ${money(R.ahead)} above` : `▼ ${money(-R.ahead)} below`} today’s target pace.` : ''),
    tone: R && R.ahead < 0 ? 'warn' : null,
  });
  if (why) host.append(el('p', 'tg-absent', esc(`Today’s target could not be read: ${why}`)));
  const day = href('day', now?.day || dubaiDay(new Date()));
  const cancelled = now?.cancelled ?? null;
  stats(host, [
    { label: x.grossName, key: 'gross', hero: true, href: day,
      value: x.gross == null ? '—' : money(x.gross), na: x.gross == null ? (x.tv.sub || h?.revenue?.absent || 'not measured yet today') : null,
      sub: R ? `${share(R.done, R.target)} of ${money(R.target)}` : x.tv.sub },
    R ? { label: R.ahead >= 0 ? 'Above target pace by' : 'Below target pace by', key: 'pace', value: `${R.ahead >= 0 ? '▲' : '▼'} ${money(Math.abs(R.ahead))}`,
      sub: `${money(R.need_by_now)} was due by now`, href: href('target', 'hours') } : null,
    P ? { label: 'Trips Completed', key: 'trips', value: `${fmt(P.done)} of ${fmt(P.target)}`, sub: Math.round(P.ahead) ? `${P.ahead >= 0 ? '▲' : '▼'} ${countOf(Math.abs(Math.round(P.ahead)), 'trip')} ${P.ahead >= 0 ? 'above' : 'below'} pace` : 'on the pace', href: href('target', 'hours') }
      : now?.completed != null ? { label: 'Trips Completed', key: 'trips', value: fmt(now.completed), sub: 'so far today', href: day } : null,
    now?.bookings != null ? { label: 'Bookings', key: 'bookings', value: fmt(now.bookings),
      sub: cancelled == null ? null : `${fmt(cancelled)} cancelled, ${fmt((cancelled / now.bookings) * 100, 1)}%`, href: day } : null,
    { label: `${T.NET_REVENUE} (est.)`, key: 'net', value: x.net == null ? '—' : money(x.net),
      na: x.net == null ? (x.gross == null ? 'needs Gross Revenue first' : kept?.why || 'the Income Statement did not load') : null,
      sub: x.net == null ? null : `${fmt(100 * kept.share, 1)}% of Gross Revenue`, href: href('income') },
    now?.expected != null && now.fares != null ? { label: `${T.GROSS_REVENUE} on record`, key: 'priced', value: money(now.fares), sub: `${fmt(now.priced)} of ${fmt(now.bookings)} bookings priced`, href: day } : null,
    now?.fresh != null ? { label: 'Cars reporting (tracker)', key: 'reporting', value: fmt(now.fresh), sub: now.tracked ? `of ${fmt(now.tracked)} with a tracker` : null, href: href('live') } : null,
    now?.km != null ? { label: 'Distance', key: 'km', value: `${fmt(now.km)} km`, sub: now.drivers != null ? `${countOf(now.drivers, 'driver')} in ${countOf(now.vehicles, 'car')}` : null } : null,
    now?.lastAt ? { label: 'Last booking', key: 'latest', value: timeStr(now.lastAt), sub: 'on any platform', href: day } : null,
  ], false, { hero: true });
  /* What the reader needs to trust the figures above, a line each. */
  const notes = [
    x.est ? 'Uber’s fares arrive hours after each ride, so today is part estimated.' : null,
    x.net != null ? `${T.NET_REVENUE} is today’s ${T.GROSS_REVENUE} at the share the fleet kept from ${dayStr(kept.from)} to ${dayStr(kept.to)}.` : null,
    now?.unrated ? `${countOf(now.unrated, 'booking')} on ${(now.unratedPlatforms || []).map(sourceLabel).join(', ') || 'a platform with no priced day yet'} ${now.unrated === 1 ? 'is' : 'are'} not in the estimate.` : null,
  ].filter(Boolean);
  notes.forEach((t) => host.append(el('p', 'm-cap', esc(t))));
}
/* ONE CHART AND THE HOUR NOW (phone-today 6). Two six-row tables of "Under …
   still arriving" were too much to read standing up. Every hour, with its
   words, is on Today against target (#target). */
function drawHours(host, h) {
  host.innerHTML = '';
  const R = h?.revenue, P = h?.trips;
  if (!h || (R?.absent && P?.absent)) return;
  const isMoney = !R.absent;
  const x = isMoney ? R : P;
  const c = card('Hour by hour', `${isMoney ? T.GROSS_REVENUE : 'Trips Completed'} each hour, against its target`);
  c.card.classList.add('m-target', 'm-hours');
  const box = el('div', 'targetnow tg-phone tg-page');
  box.innerHTML = `${hourChart(x, { isMoney, W: 320, every: 6 })}`
    + '<p class="hp-key"><span class="hk hk-done-over"></span>▲ on target<span class="hk hk-done-under"></span>▼ under'
    + '<span class="hk hk-need"></span>target<span class="hk hk-usual"></span>usual</p>';
  c.body.append(box);
  const th = x.this_hour;
  if (th) {
    const done = th.done;
    const f = isMoney ? money : (v) => countOf(Math.round(v), 'trip');
    const t2 = isMoney && !P.absent ? P.this_hour : null;
    const tripsNow = t2 ? t2.done : null;
    rows(c.body, [row({ title: `This hour, ${th.label}`,
      sub: `needs ${f(th.catch_up ?? th.need)} to stay on today’s target${t2 ? `, and ${countOf(Math.ceil(t2.catch_up ?? t2.need), 'trip')}` : ''}`,
      value: done == null ? '—' : f(done), note: tripsNow == null ? 'so far' : `${countOf(tripsNow, 'trip')} so far`, wrap: true })]);
  }
  rows(c.body, [row({ title: 'Every hour of today', sub: 'target, usual and done, hour by hour', to: href('target', 'hours') })]);
  host.append(c.card);
}

/* ── who drove the journeys no booking explains ───────────────────────────
   /api/unauthorized/attributed since yesterday: each ride once (a journey
   two providers saw is one ride), the person the attribution rules name and
   the rule that named them — in ../ui.js's words — and the fare it would
   have earned at the fleet's own rate. Every name is an INFERENCE, never a
   trip record (the route's own note), and the card says so. */
const yesterdayOf = (day) => new Date(Date.parse(`${day}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);
function namedBy(r) {
  const names = (r.attribution_candidates || []).map((x) => x && x.name).filter(Boolean);
  const tier = r.attribution_tier;
  if (tier !== 'unknown' && !names.length && hides('ACCUSE')) return 'the driver is not shown to your role';
  if (tier === 'unknown' || !names.length) return 'no driver on record';
  /* A last trip days old is a weaker naming; said in the few words a phone
     row has room for ("that trip 21 days before" was cut by its ellipsis). */
  const gap = Number(r.attribution_last_trip_gap_min);
  const rule = tier === 'last_trip' && gap > 1440 ? `last trip ${Math.round(gap / 1440)} d before` : (TIER_SHORT[tier] || tier);
  return tier === 'ambiguous' ? `${names.slice(0, 2).join(' or ')}${names.length > 2 ? ` +${names.length - 2}` : ''} · ${TIER_SHORT.ambiguous}`
    : `${r.attribution_responsible || names[0]} · ${rule}`;
}
function unauthWhoCard(u, why) {
  const c = card('Unauthorized trips and the likely driver', 'yesterday and today · both fleets · seat occupied, car moved, no booking on any platform');
  c.card.classList.add('m-who');
  if (!u) {
    c.body.append(el('p', 'tg-absent', esc(trueWhy(`Could not be read${why ? `: ${why}` : '.'}`, { full: true }))));
    return c.card;
  }
  const once = (u.rows || []).filter((r) => r.counts_once !== false);
  if (!once.length) {
    c.body.append(el('p', 'm-cap', 'None since yesterday: every journey with a passenger that could be judged had a booking.'));
    return c.card;
  }
  const lost = once.reduce((a, r) => a + (Number(r.forgone_aed) || 0), 0);
  const tally = new Map();
  for (const r of once) {
    const one = r.attribution_tier !== 'ambiguous' && r.attribution_tier !== 'unknown' && r.attribution_candidates?.[0];
    if (!one) continue;
    const t = tally.get(one.id) || { name: r.attribution_responsible || one.name, id: one.id, n: 0, km: 0 };
    t.n += 1;
    t.km += Number(r.distance_km) || 0;
    tally.set(one.id, t);
  }
  const top = [...tally.values()].sort((a, b) => b.n - a.n || b.km - a.km).slice(0, 5);
  c.body.append(el('p', 'm-cap', esc(`${fmt(u.rides ?? once.length)} ${(u.rides ?? once.length) === 1 ? 'journey' : 'journeys'}`
    + ` · estimated lost revenue ${money(lost)}${u.truncated ? ' (the most recent shown)' : ''}`)));
  if (top.length) {
    c.body.append(el('p', 'm-cap', '<b>Linked most often</b> · journeys each'));
    rows(c.body, top.map((t) => row({ title: t.name, sub: `${fmt(t.km, 1)} km`, value: `${fmt(t.n)}`, to: href('driver', t.id) })));
  }
  c.body.append(el('p', 'm-cap', '<b>Latest</b> · estimated lost revenue at the fleet’s rate'));
  rows(c.body, once.slice(0, 8).map((r) => row({
    title: `${r.plate || '—'} · ${dtStr(r.started_at)} · ${fmt(r.distance_km, 1)} km`,
    sub: namedBy(r),
    value: r.forgone_aed != null ? money(r.forgone_aed) : '—',
    to: href('vehicle', r.plate),
  })));
  c.body.append(el('p', 'm-cap', 'Each name comes from a rule about who had the car. It is not proof of who drove.'));
  rows(c.body, [row({ title: 'Every unauthorized trip', sub: 'the rule behind each name, and its evidence', to: href('unauthorized') })]);
  return c.card;
}

/* ── Today ──────────────────────────────────────────────────────────────── */
async function today(deck, ctx) {
  /* THE ORDER (phone-today 1): the day, the jobs, the hour, the month, then
     what needs a person. Every slow read fills its own card, so the first
     line never waits: /api/unauthorized/attributed took 13–16 s on production
     uncached (2026-10-05), and the Income Statement is read for fourteen
     days. */
  skeleton(deck, 4);
  const errOf = (e) => ({ err: String(e?.message || e) });
  const dayNow = dubaiDay(new Date());
  const whoP = api(`/api/unauthorized/attributed?from=${yesterdayOf(dayNow)}&to=${dayNow}&limit=200`).catch(errOf);
  /* Yesterday's charging, for the shortcut under "Go to" (CCD, the operator
     2026-12-14: reach the per-car charging from the daily pages). */
  const chgP = qAll('/api/charging/car-days', { from: yesterdayOf(dayNow), to: yesterdayOf(dayNow) }).catch(() => null);
  const keptP = keptShare(dayNow, { quiet: true }).catch(() => null);
  const restP = Promise.all([
    q('/api/kpis').catch(() => null),
    q('/api/trips/daily').catch(() => []),
    api('/api/status').catch(() => []),
    q('/api/unauthorized/summary').catch(() => null),
    /* The month's target (../target.js). A role not shown revenue gets no card. */
    targetLive().catch(() => null),
    q('/api/finance/income-statement').catch(() => null),
  ]);
  const [h0, now0] = await Promise.all([targetHoursLive().catch(errOf), todayLive().catch(() => null)]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  const dayHost = el('div', 'm-day'), hourHost = el('div', 'm-hour');
  const D = { h: h0?.err ? null : h0, why: h0?.err || null, now: now0, kept: null };
  const redraw = () => { drawDay(dayHost, D); drawHours(hourHost, D.h); };
  redraw();
  deck.append(dayHost);
  jobList(deck);
  deck.append(hourHost);
  keptP.then((k2) => { D.kept = k2; if (ctx.alive()) drawDay(dayHost, D); });
  /* Redrawn every minute while this screen is the one open. The day and its
     target are read together, so the two can never be of two moments. */
  const tick = setInterval(async () => {
    if (!ctx.alive()) { clearInterval(tick); return; }
    if (document.hidden) return;
    const [h, n1] = await Promise.all([targetHoursLive().catch(() => null), todayLive().catch(() => null)]);
    if (!ctx.alive() || (!h && !n1)) return;
    if (h) { D.h = h; D.why = null; }
    if (n1) D.now = n1;
    redraw();
  }, REFRESH_MS);

  const rest = el('div', 'm-then m-stack');
  deck.append(rest);
  skeleton(rest, 3);
  const [k, daily, status, unauth, tgt, inc] = await restP;
  if (!ctx.alive()) return;
  rest.innerHTML = '';
  await thisMonth(rest, ctx, { k, daily, status, unauth, tgt, inc, now: D.now, whoP, chgP });
}

/** The second half of the screen: the month, under the bar's own window. */
async function thisMonth(deck, ctx, { k, daily, status, unauth, tgt, inc, now, whoP, chgP }) {
  const tvm = targetView(tgt, now);
  if (tvm) deck.append(targetCard(tvm));
  if (tvm?.trips) deck.append(tripsCard(tvm.trips));
  if (!k) {
    failed(deck, new Error('The figures for these dates could not be fetched.'));
  } else {
    windowHalf(deck, { k, daily, inc, now });
  }

  /* Who had the car on the trips no booking explains, yesterday and today. */
  const whoSlot = card('Unauthorized trips and the likely driver', 'yesterday and today · both fleets');
  whoSlot.card.classList.add('m-who');
  whoSlot.body.append(el('p', 'm-cap', 'Reading the unauthorized trips…'));
  deck.append(whoSlot.card);
  whoP.then((u) => { if (ctx.alive()) whoSlot.card.replaceWith(unauthWhoCard(u?.err ? null : u, u?.err)); });

  /* What needs a person, not a chart. */
  const bad = (status || []).filter((r) => r.status && r.status !== 'ok');
  const unauthN = (unauth?.byVerdict || []).find((v) => v.verdict === 'unauthorized')?.n;
  const attention = [];
  if (bad.length) {
    attention.push(row({ title: `${countOf([...new Set(bad.map((b) => b.source))].length, 'source')} to check`,
      sub: [...new Set(bad.map((b) => sourceLabel(b.source)))].join(', '), value: '›', to: href('sources') }));
  }
  if (n(unauthN)) {
    attention.push(row({ title: countOf(n(unauthN), 'unauthorized trip'),
      sub: 'seat occupied, car moved, no booking', value: '›', to: href('unauthorized'), tone: 'critical' }));
  }
  if (n(k?.alerts)) {
    attention.push(row({ title: countOf(n(k.alerts), 'driving alert'),
      sub: 'from the car trackers', value: '›', to: href('safety') }));
  }
  if (attention.length) {
    deck.append(el('p', 'm-sec', 'Needs attention'));
    rows(deck, attention);
  }
  deck.append(el('p', 'm-sec', 'Go to'));
  rows(deck, [
    row({ title: 'Fleet right now', sub: 'where every car is now', value: '›', to: href('live') }),
    chargingShortcut(await chgP),
  ]);
}

/** The bar's window: how much work, what it brought in, what was cancelled. */
function windowHalf(deck, { k, daily, inc, now }) {
  /* Today is still being collected, so it is neither averaged into the daily
     rate nor used as the "last full day" it was being compared as. On
     production that comparison read "down 81%" every morning — 103 bookings
     so far against yesterday's 543. */
  const { complete, today: partial } = splitToday(daily);
  const series = complete.map((d) => n(d.trips) || 0);
  const days = complete.length;
  /* NULL, NOT ZERO, when there is no complete day to average over: on a
     today-only window the screen led with "0 bookings a day" above a tile
     reading 523 (2026-09-08). A rate with no denominator is absent; the figure
     becomes what today has taken so far and says at which minute. */
  const perDay = days ? Math.round(series.reduce((a, b) => a + b, 0) / days) : null;
  const soFar = partial ? (n(partial.trips) || 0) : null;
  const last = series[series.length - 1] ?? 0;
  const prev = series[series.length - 2] ?? 0;
  const drift = prev ? Math.round(((last - prev) / prev) * 100) : 0;

  deck.append(secHead('00', 'At a glance', WINDOW_NOTE()));
  /* The TOTAL covers the whole window, today included; the RATE covers the
     complete days only, so the two are said as the two spans they are. */
  lede(deck, {
    claim: perDay != null
      ? `${fmt(perDay)} bookings a day`
      /* Today is the whole window, so today is the whole answer. */
      : soFar != null ? `${fmt(soFar)} bookings so far today`
        : `${fmt(k.trips)} bookings`,
    sub: perDay != null
      ? `${fmt(perDay)} a day over the ${countOfDays(days)} that are complete.`
        + (days >= 2 ? ` ${dayStr(complete[days - 1].d)} ran ${drift >= 0 ? '▲ up' : '▼ down'} ${Math.abs(drift)}% on the day before it.` : '')
        /* The SAME number the day's own tile shows: one today per screen. */
        + (partial || now?.started ? ` Today has ${fmt(now?.started ? now.bookings : soFar)} so far.` : '')
      : `There is no whole day in these dates yet, so there is no daily rate: this is today, as of ${dubaiClock().hhmm} Dubai.`,
    tone: perDay != null && drift < -25 ? 'warn' : null,
  });
  /* GROSS AND NET FROM ONE STATEMENT (X1 and X2 of the audit of 2026-12-24).
     "Net earnings" here was /api/kpis `accounted`: a platform statement where
     one was filed, the fares where none was, with no tips and no refunds. It
     is Net Revenue now, the Income Statement's, the figure the desktop's
     Overview and Money in and out print for the same dates. */
  const gross = n(inc?.gross_revenue) ?? n(k.revenue);
  stats(deck, [
    { label: 'Bookings', key: 'w-bookings', value: fmt(k.trips),
      sub: perDay != null ? `${fmt(k.drivers)} drivers, ${fmt(k.vehicles)} cars` : 'today so far' },
    { label: T.GROSS_REVENUE, key: 'w-gross', value: gross != null ? money(gross) : '\u2014', href: href('finance'),
      sub: n(k.priced_trips)
        ? `on ${fmt(k.priced_trips)} of ${fmt(k.trips)} bookings priced`
        : 'no booking in this range carries a price',
      na: gross == null && !n(k.priced_trips) ? 'no booking in this range carries a price' : null,
      tone: n(k.priced_pct) != null && n(k.priced_pct) < 60 ? 'warn' : null },
    { label: T.NET_REVENUE, key: 'w-net', href: href('income'), value: n(inc?.net_revenue) != null ? money(n(inc.net_revenue)) : '\u2014',
      sub: n(inc?.net_revenue) != null ? 'after commission, with tips' : null,
      na: n(inc?.net_revenue) != null ? null : inc ? inc.net_revenue_absent_reason || 'not measured for these dates' : 'the Income Statement did not load' },
    { label: 'Completed', value: fmt(k.completed_trips),
      sub: n(k.completion_pct) != null ? `${pctOf(k.completion_pct, 1)} of ${fmt(k.bookable_trips)}`
        : 'no booking in this range carries an outcome',
      tone: n(k.completion_pct) >= 90 ? 'good' : n(k.completion_pct) >= 80 ? null : 'warn' },
    { label: 'Cancelled', value: fmt(k.cancelled_trips),
      sub: n(k.cancel_pct) != null ? `${n(k.cancel_pct)}% of ${fmt(k.bookable_trips)}`
        : 'no booking in this range carries an outcome',
      tone: n(k.cancel_pct) >= 20 ? 'warn' : null },
    { label: 'Distance', value: `${fmt(k.km)} km`, sub: `${n(k.avg_km) ?? '—'} km a trip` },
  ], false, { hero: true });

  /* A chart of nothing, captioned "0 complete days", is a panel that looks
     broken: with nothing to draw the caption is the whole answer. */
  const trend = card('Bookings a day', days
    ? `${days} complete ${days === 1 ? 'day' : 'days'}`
      + (partial ? ', today excluded — it is still filling' : ' in this window')
    : 'nothing to chart yet — today is the only day in these dates, and it is '
      + 'still being collected');
  if (days) {
    trend.body.append(spark(series, { h: 46 }));
    const foot = el('p', 'm-cap');
    foot.style.cssText = 'margin:8px 0 0;display:flex;justify-content:space-between';
    foot.append(el('span', null, dayStr((complete[0] || {}).d) || ''),
      el('span', null, dayStr((complete[days - 1] || {}).d) || ''));
    trend.body.append(foot);
  }
  deck.append(trend.card);

  /* WHO CALLED THE CANCELLATIONS OFF, as rows rather than four more tiles: a
     breakdown is a list of parts of one number. FOUR lines, not two:
     api/cancellation_sql.js carries the measurement — over 2026, 5,307 of the
     fleet's 7,032 driver-attributed cancellations are Bolt offers nobody picked
     up, and Yango never names who cancelled. */
  if (n(k.cancelled_trips)) {
    const pct = (v) => (k.cancelled_trips
      ? ` · ${Math.round((v / k.cancelled_trips) * 100)}% of them` : '');
    const unplaced = n(k.other_outcome) || 0;
    deck.append(el('p', 'm-sec', 'Who called it off'));
    rows(deck, [
      row({ title: 'The rider', sub: `changed their mind or did not show${pct(k.cancelled_by_rider)}`,
        value: fmt(k.cancelled_by_rider) }),
      row({ title: 'The driver', sub: `took the job, then ended it${pct(k.cancelled_by_driver)}`,
        value: fmt(k.cancelled_by_driver),
        tone: n(k.cancelled_by_driver) ? 'bad' : null }),
      n(k.declined_offers)
        ? row({ title: 'Offer not taken',
          sub: `Bolt only — nobody was left waiting${pct(k.declined_offers)}`,
          value: fmt(k.declined_offers) })
        : null,
      n(k.cancelled_unsaid)
        ? row({ title: 'Nobody said who',
          sub: `the platform does not report it${pct(k.cancelled_unsaid)}`,
          value: fmt(k.cancelled_unsaid) })
        : null,
    ]);
    /* Named BELOW the list, not inside it: it is not a cancellation. */
    if (unplaced) {
      const cap = el('p', 'm-cap');
      cap.style.cssText = 'margin:8px 2px 0';
      cap.textContent = `${fmt(unplaced)} more booking${unplaced === 1 ? ' is' : 's are'} neither `
        + 'completed nor cancelled — a status this product has not mapped to an outcome.';
      deck.append(cap);
    }
  }

  /* † WHAT THIS SCREEN DOES NOT KNOW: what the tiles above leave out, each
     with its TRUE reason, in the desktop's own sentences. */
  {
    const noPrice = n(k.trips) != null && n(k.priced_trips) != null ? n(k.trips) - n(k.priced_trips) : null;
    const noKm = n(k.trips) != null && n(k.trips_with_distance) != null ? n(k.trips) - n(k.trips_with_distance) : null;
    const unplaced = n(k.other_outcome) || 0;
    absenceBand(deck, [
      { label: 'Bookings not yet priced', fig: noPrice == null ? null : fmt(noPrice), hl: true, none: 'Not counted',
        why: noPrice == null ? 'The kpis answer carries no priced count for this window.'
          : `${fmt(k.priced_trips)} of ${fmt(k.trips)} bookings carry a price, and Gross Revenue is over those alone. `
            + `${UBER_FARE_WHY}, so the newest Uber bookings are priced only after it; a booking cancelled `
            + 'without a fee has no price to carry.' },
      { label: 'Bookings carrying no distance', fig: noKm == null ? null : fmt(noKm), none: 'Not counted',
        why: noKm == null ? 'The kpis answer carries no count of bookings with a distance.'
          : `The platform filed these bookings with no distance on them. The Distance tile's mean is over the `
            + `${fmt(k.trips_with_distance)} that carry one, never over all ${fmt(k.trips)}.`
            + (n(k.trips_without_vehicle) ? ` A further ${fmt(k.trips_without_vehicle)} name no plate, so they `
              + 'can appear on no per-car page.' : '') },
      unplaced ? { label: 'Outcome not mapped', fig: fmt(unplaced),
        why: `${unplaced === 1 ? 'This booking is' : 'These bookings are'} neither completed nor cancelled `
          + '— a status this product has not mapped to an outcome.' } : null,
    ], { name: '† What this screen does not know' });
  }
}

/* ── Money ──────────────────────────────────────────────────────────────── */
/* A line's note is a few words here. The long ones (why a sum is "at most",
   which basis a platform reports on) are a paragraph in a 390 px table, and
   they stand whole on the page each card opens. A reason for a MISSING figure
   (`na`) is never cut. */
const shortNote = (l) => (String(l.note || '').length > 90 ? { ...l, note: '' } : l);
async function moneyScreen(deck, ctx) {
  /* WHAT WAS WRONG (the audit of 2026-12-24, phone-money 9–14). The screen led
     with "20% of bookings are still to be collected", a share of bookings
     that reads as work not done; it showed Gross revenue 1,024,876.30 and Net
     earnings 790,883.76 with nothing between them; it never said where the
     money is; and it listed the tracker feed as a channel that sells trips.

     NOW it is the desktop's own two answers in the phone's cards: the Income
     Statement's lines (GET /api/finance/income-statement, laid out by
     finlines.js, the module that draws Money in and out and the Income
     Statement) and Where the money is (GET /api/money/where). Nothing here is
     worked out again. */
  skeleton(deck, 4);
  const err = (e) => ({ _err: e });
  const [k, daily, settle, plats, inc, w, fin] = await Promise.all([
    q('/api/kpis').catch(() => null),
    q('/api/trips/daily').catch(() => []),
    q('/api/settlement/mix').catch(() => null),
    q('/api/platforms').catch(() => []),
    q('/api/finance/income-statement').catch(err),
    q('/api/money/where').catch(err),
    import('../finlines.js'),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!k && inc._err) { failed(deck, new Error('The money view could not be fetched.')); return; }
  const whyNot = (d, what) => (d._err?.name === 'WithheldError' ? 'not shown to your role' : `${what} did not load`);
  const P = Object.fromEntries((w.places || []).map((p) => [p.key, p]));
  const gross = n(inc.gross_revenue), net = n(inc.net_revenue);
  const at = (p) => (p?.value == null ? null : fin.bounded(p));

  /* One line: what came in, then who has the part that is not in the bank. */
  deck.append(secHead('00', 'At a glance', WINDOW_NOTE()));
  lede(deck, {
    claim: gross == null ? `${T.GROSS_REVENUE} is ${inc._err ? whyNot(inc, 'the Income Statement') : 'not measured for these dates'}`
      : `${money(gross)} ${T.GROSS_REVENUE}, ${net == null ? `${T.NET_REVENUE} not measured` : `${money(net)} ${T.NET_REVENUE}`}`,
    sub: at(P.drivers) || at(P.owed_hotels)
      ? [at(P.drivers) ? `${at(P.drivers)} is cash held by drivers` : null,
        at(P.owed_hotels) ? `${at(P.owed_hotels)} is owed by hotels and companies` : null].filter(Boolean).join(' · ') + '.'
      : w._err ? `Where it is now: ${whyNot(w, 'the figure')}.` : 'No cash and no hotel bill is outstanding for these dates.',
    tone: null,
  });

  /* ── the statement, Gross to Net ─────────────────────────────────────── */
  const st = card('From Gross Revenue to Net Revenue', 'what riders were charged, less what each platform kept');
  st.card.classList.add('m-stmt');
  if (inc._err) st.body.append(el('p', 'tg-absent', esc(`The Income Statement: ${whyNot(inc, 'it')}.`)));
  else {
    const all = fin.incomeLines(inc);
    /* Down to the company's Net Revenue; the costs under it are the Income
       Statement page's. */
    const end = all.findIndex((l) => l.kind === 'total' && l.label === T.NET_REVENUE);
    st.body.append(statement(all.slice(0, end + 1).map(shortNote)));
    if (inc.net_revenue_open) st.body.append(el('p', 'm-cap', esc(`${inc.net_revenue_open}.`)));
  }
  rows(st.body, [row({ title: T.INCOME_STATEMENT, sub: 'costs and Gross Profit', to: href('income') })]);
  deck.append(st.card);

  /* ── where it is now ─────────────────────────────────────────────────── */
  const wh = card('Where the money is', `the same ${T.NET_REVENUE}, by who holds it now`);
  wh.card.classList.add('m-where');
  if (w._err) wh.body.append(el('p', 'tg-absent', esc(`Where the money is: ${whyNot(w, 'it')}.`)));
  else {
    /* The bold lines of the desktop's statement, the ones that add up; the
       parts under each are on the page this card opens. */
    wh.body.append(statement(fin.cashLines(w).filter((l) => l.kind !== 'of').map(shortNote)));
    wh.body.append(el('p', 'm-cap', esc(`${T.BANK_STATEMENT}: ${NO_BANK_FEED}`)));
  }
  rows(wh.body, [
    row({ title: 'Where the money is', sub: 'every part of each line', to: href('where') }),
    row({ title: 'Cash to collect', sub: 'which driver holds how much', to: href('deposits') }),
  ]);
  deck.append(wh.card);

  /* ── per trip ────────────────────────────────────────────────────────── */
  const priced = n(k?.priced_trips);
  const noPrice = n(k?.trips) != null && priced != null ? n(k.trips) - priced : null;
  if (k) {
    deck.append(el('p', 'm-sec', 'Per trip'));
    stats(deck, [
      { label: 'Revenue per Trip', key: 'per-trip', value: n(k.avg_fare) != null ? money(n(k.avg_fare)) : '—',
        sub: 'Gross Revenue ÷ priced bookings', na: n(k.avg_fare) == null ? 'no booking here carries a price' : null },
      /* From the server, over the trips reporting BOTH a fare and a distance:
         dividing by every trip's distance gave 0.42 (2026-09).
         How many are priced has a history: 875 of 12,410 bookings had a fare
         when Uber filed none a trip; its weekly payments report has priced them
         since (89.8% of August by 2026-09-08), so the newest week is the one
         still to come. */
      { label: 'Revenue per km', key: 'per-km', value: n(k.revenue_per_km) != null ? money(n(k.revenue_per_km), 'AED', 2) : '—',
        sub: n(k.priced_measured_trips) ? `over ${fmt(k.priced_measured_trips)} trips with both` : null,
        na: !n(k.priced_measured_trips) ? 'no trip has both a price and a distance' : null },
      { label: 'Bookings priced', key: 'priced', value: priced != null ? fmt(priced) : '—', sub: `of ${fmt(k.trips)}` },
      noPrice == null ? null : { label: 'Not priced yet', key: 'unpriced', value: fmt(noPrice), sub: 'Uber prices a trip later' },
    ]);
  }

  /* Today drops the last point to a fraction of a day's fares and the line
     draws it as a cliff. Same separation as the Today screen. */
  const { complete: fullDays, today: partialDay } = splitToday(daily);
  if (fullDays.length > 1) {
    const c = card(`${T.GROSS_REVENUE} a day`, `${countOfDays(fullDays.length)}${partialDay ? ', today excluded: it is still filling' : ''}`);
    c.body.append(spark(fullDays.map((d) => n(d.revenue) || 0), { h: 46, tone: 'var(--s3)' }));
    deck.append(c.card);
  }

  /* ── how riders paid, in AED ─────────────────────────────────────────── */
  const methods = (settle?.methods || []).filter((m) => n(m.trips));
  if (methods.length) {
    const m = card('How riders paid', 'the fares on each way of paying, and what it means');
    m.card.classList.add('m-paid');
    rows(m.body, methods.map((r) => row({
      title: r.label, sub: r.meaning,
      value: r.revenue == null ? '—' : money(r.revenue),
      note: `${countOf(n(r.trips), 'booking')}${r.revenue == null ? ', no fare yet' : ''}`, wrap: true,
    })));
    if (settle.unlabelled_trips) {
      m.body.append(el('p', 'm-cap', esc(`${countOf(settle.unlabelled_trips, 'booking')} more ${settle.unlabelled_trips === 1 ? 'says' : 'say'} nothing about payment`
        + `${settle.unlabelled_platforms?.length ? ` (${settle.unlabelled_platforms.map(sourceLabel).join(', ')})` : ''}.`)));
    }
    rows(m.body, [row({ title: 'How riders paid, in full', sub: 'with cash held and what is owed', to: href('settlement') })]);
    deck.append(m.card);
  }

  /* ── by platform ─────────────────────────────────────────────────────── */
  /* The tracker sells no trip: "FMS telematics 0 bookings" stood in this list
     (phone-money 12). */
  const byPlat = new Map();
  unwrap(plats).rows.filter((p2) => p2.platform !== 'fms').forEach((p2) => {
    byPlat.set(p2.platform, (byPlat.get(p2.platform) || 0) + (n(p2.window_bookings ?? p2.bookings ?? p2.trips) || 0));
  });
  const incOf = Object.fromEntries((inc.by_platform || []).map((p) => [p.platform, p]));
  const names = [...new Set([...byPlat.keys(), ...Object.keys(incOf)])]
    .filter((p) => byPlat.get(p) || n(incOf[p]?.gross_revenue))
    .sort((a, b) => (n(incOf[b]?.gross_revenue) || 0) - (n(incOf[a]?.gross_revenue) || 0) || (byPlat.get(b) || 0) - (byPlat.get(a) || 0));
  if (names.length) {
    deck.append(el('p', 'm-sec', 'By platform'));
    const total = [...byPlat.values()].reduce((a, v) => a + v, 0) || 1;
    const box = rows(deck, names.map((p) => {
      const i = incOf[p], b = byPlat.get(p);
      return row({
        title: sourceLabel(p),
        sub: [b == null ? null : `${countOf(b, 'booking')}, ${Math.round((b / total) * 100)}%`,
          i?.net_revenue == null ? null : `${T.NET_REVENUE} ${money(i.net_revenue)}`].filter(Boolean).join(' · '),
        value: i?.gross_revenue == null ? '—' : money(i.gross_revenue),
        note: i?.gross_revenue == null ? 'no fare reported' : T.GROSS_REVENUE,
        to: href('platforms'),
      });
    }));
    names.forEach((p, i) => box.children[i]?.querySelector('.k b')?.insertAdjacentHTML('afterbegin', swatch(p)));
  }

  /* † WHAT THIS SCREEN DOES NOT KNOW, each with the reason the desktop gives. */
  absenceBand(deck, [
    { label: 'Bookings not yet priced', fig: noPrice == null ? null : fmt(noPrice), hl: true, none: 'Not counted',
      why: noPrice == null ? 'The kpis answer carries no booking count for this window.'
        : `${fmt(priced)} of ${fmt(k.trips)} bookings carry a price, and Gross Revenue is over those alone. `
          + `${UBER_FARE_WHY}, so the newest Uber bookings are priced only after it; a booking cancelled `
          + 'without a fee has no price to carry.' },
    settle?.unlabelled_trips ? { label: 'Bookings with no way of paying', fig: fmt(settle.unlabelled_trips),
      why: `They record none at all${settle.unlabelled_platforms?.length
        ? ` (${settle.unlabelled_platforms.map(sourceLabel).join(', ')})` : ''}, so How riders paid can say nothing about them.` }
      : null,
  ], { name: '† What this screen does not know' });
}

/* ── Drivers ────────────────────────────────────────────────────────────────
   THE DESKTOP'S OWN LIST, READ FROM THE SAME TWO ADDRESSES (phone-people
   15–19). This screen read /api/drivers/leaderboard, whose `money` is a third
   figure: a platform statement where one was filed and the fares where none
   was, printed as "Net earnings" and only when a reader sorted by it. The
   desktop's Drivers page reads /api/drivers/directory with the split of the
   Income Statement (/api/money/split/drivers) joined onto it by drivers.js
   joinSplit(); so does this one, and every row now carries its Gross Revenue,
   its trips and its km whatever the order. */
const span = (S) => (S?.from && S?.to ? `${dayStr(`${S.from}T12:00:00`)} to ${dayStr(`${S.to}T12:00:00`)}` : windowLabel());
const listBar = (deck) => {
  const bar = el('div', 'm-listbar'), list = el('div', 'm-list m-stack');
  deck.append(bar, list);
  skeleton(list, 5);
  return { bar, list };
};
/* A sum of trips and money that a row carries whatever the list is sorted by. */
const tripsNote = (v) => (n(v) == null ? 'trips not known' : countOf(n(v), 'trip'));
async function people(deck, ctx) {
  const { bar, list } = listBar(deck);
  const [dir, S, mod] = await Promise.all([
    q('/api/drivers/directory').catch((e) => ({ _err: e })),
    q('/api/money/split/drivers').catch((e) => ({ _err: e })),
    import('../drivers.js'),
  ]);
  if (!ctx.alive()) return;
  if (dir._err) { list.innerHTML = ''; failed(list, dir._err); return; }
  const book = unwrap(dir);
  const all = mod.joinSplit(book.rows.map((r) => ({ ...r })), S);
  /* Who took a booking is hidden from a role without bookings: nobody then has
     the mark, and the screen opened on "Active Drivers: 0" over "No driver took
     a booking". Everybody is listed, and the reason is said. */
  const blind = !!hides('BK'), noMoney = !blind && !!hides('EARN');
  const active = blind ? all : all.filter((r) => r.active_in_window);
  const idle = blind ? [] : all.filter((r) => !r.active_in_window);
  /* The claim is the count and what it counts; "People who drove · 120 people"
     was a second name for the desktop's Drivers. */
  deck.insertBefore(blind ? secHead(null, `Drivers: ${fmt(all.length)}`, 'on the books. Who drove in these dates is not shown to your role')
    : secHead(null, `Active Drivers: ${fmt(active.length)}`, `with a booking, ${span(S)}`), list);
  const KEY = { gross: (r) => n(r.gross), trips: (r) => n(r.completed), km: (r) => n(r.km), net: (r) => n(r.net) };
  let sort = 'trips', term = '';
  const rowFor = (r) => row({
    title: r.driver_name || r.driver_ext_id, name: r.driver_name || '?', photo: r.picture_url || null,
    sub: [(r.platforms || []).map(sourceLabel).join(', ') || null, n(r.km) == null ? null : `${fmt(r.km)} km`,
      blind ? r.plate || null : noMoney ? null : (sort === 'net' ? r.net : r.gross) == null ? r.net_why : null].filter(Boolean).join(' \u00b7 ') || (blind ? 'no platform on record' : 'no booking in these dates'),
    wrap: !noMoney && (sort === 'net' ? r.net : r.gross) == null,
    value: blind || noMoney ? '' : sort === 'net' ? (r.net == null ? '\u2014' : money(r.net)) : (r.gross == null ? '\u2014' : money(r.gross)),
    note: blind ? '' : tripsNote(r.completed),
    to: href('driver', r.driver_ext_id || (r.person_id != null ? `p${r.person_id}` : '')),
  });
  const draw = () => {
    list.innerHTML = '';
    const hit = (r) => !term || String(r.driver_name || '').toLowerCase().includes(term.toLowerCase());
    /* Absences last, never first and never as zero: the desktop tables' rule. */
    const shown = active.filter(hit).sort((a, b) => (KEY[sort](b) ?? -1) - (KEY[sort](a) ?? -1)
      || String(a.driver_name).localeCompare(String(b.driver_name)));
    if (shown.length) {
      if (noMoney) list.append(el('p', 'm-cap', 'What each driver earned is not shown to your role.'));
      else if (!blind) list.append(el('p', 'm-cap', esc(sort === 'net' ? `${T.NET_REVENUE} on the right: after commission, with tips.` : `${T.GROSS_REVENUE} on the right: what riders were charged.`)));
      rows(list, shown.map(rowFor));
    }
    /* A name typed is a person looked for, whether or not they drove. */
    const rest = term ? idle.filter(hit) : [];
    if (rest.length) {
      list.append(el('p', 'm-sec', 'No booking in these dates'));
      rows(list, rest.map(rowFor));
    }
    if (!shown.length && !rest.length) {
      if (term) empty(list, 'Nobody matches that', 'Try part of a name.');
      else empty(list, 'No driver took a booking in these dates', WIDEN());
    }
    if (!term && idle.length) list.append(el('p', 'm-cap', esc(`${countOf(idle.length, 'more driver')} on the books took no booking in these dates. Search finds them too.`)));
    cut(list, book, 'drivers on the books', 'shown');
  };
  search(bar, 'Search drivers', (v) => { term = v; draw(); });
  if (!blind) seg(bar, [{ id: 'trips', label: 'Bookings' }, ...(noMoney ? [] : [{ id: 'gross', label: 'Gross' }, { id: 'net', label: 'Net' }]), { id: 'km', label: 'Distance' }],
    sort, (id) => { sort = id; draw(); });
  draw();
}

/* ── Cars ─────────────────────────────────────────────────────────────────── */
/* What a car is doing, in the words of Fleet right now (live_model.js): a
   passenger on board outranks the speed, and a tracker that stopped reporting
   says how long ago. "stale fix" was the database's word (phone-fleet 34). */
function carNow(p) {
  if (!p) return 'In no feed';
  if (p.state === 'trip') return 'Passenger on board';
  if (p.moving) return `Moving ${Math.round(p.speed)} km/h`;
  if (p.state === 'standing') return 'Standing';
  return p.state === 'none' ? 'No tracker' : `Last seen ${ageText(p.age) || 'long'} ago`;
}
async function fleet(deck, ctx) {
  /* THE CARS THAT ARE NOT WORKING, FIRST (offroad.js; docs/GARAGE-PLAN.md).
     The morning's question is asked at the cars, so its answer heads this
     tab, in the page's own sentence. It is filled in when it arrives and
     never holds the list below; where it cannot be read, the link is still
     the way to the page. A link of its own and not a row: every row on this
     tab is a car. */
  const { bar, list } = listBar(deck);
  const road = el('a', 'g-road', '<b>Off the road</b><span>every car that is not working, and why</span><i aria-hidden="true">\u203a</i>');
  road.href = href('off-road');
  bar.append(road);
  const roadSays = road.querySelector('span');
  Promise.all([import('../offroad.js'), api('/api/garage/off-road', { cache: 'no-store' })])
    .then(([m, d]) => { const said = m.offRoadLine(d?.totals); if (said && ctx.alive()) roadSays.textContent = said; }).catch(() => { /* the words stay as they are */ });

  /* THE DESKTOP'S OWN LIST (vehicles.js): every car in /api/vehicles/directory,
     so a car laid up for a month is here too (FIXLIST V9), with its money from
     the split of the Income Statement (/api/money/split/cars). This tab read
     /api/vehicles, sorted by "Fares" and showed no money on any row, and the
     name on each row was that address's own spelling of the driver. */
  const [dirRaw, S, live] = await Promise.all([
    q('/api/vehicles/directory').catch((e) => ({ _err: e })),
    q('/api/money/split/cars').catch((e) => ({ _err: e })),
    api('/api/live').catch(() => []),
  ]);
  if (!ctx.alive()) return;
  if (dirRaw._err) { list.innerHTML = ''; failed(list, dirRaw._err); return; }
  const paid = new Map((S.rows || []).map((r) => [r.plate, r]));
  const pos = new Map(carsOf(live).map((c) => [c.plate, c]));
  const book = unwrap(dirRaw);
  const all = book.rows.map((r) => {
    const m = paid.get(r.plate) || {};
    return { ...r, gross: m.gross_revenue ?? null, done: S._err ? null : m.trips ?? 0, booked_km: m.km ?? null, now: carNow(pos.get(r.plate)),
      why: S._err ? null : m.net_revenue_absent_reason || 'no paid trip in these dates' };
  });
  const cars = all.filter((r) => r.vin);
  const active = cars.filter((r) => n(r.trips) > 0), idle = cars.filter((r) => !(n(r.trips) > 0));
  const others = all.filter((r) => !r.vin && n(r.trips) > 0);
  deck.insertBefore(secHead(null, `Active Cars: ${fmt(active.length)}`, `cars that took a booking, ${span(S)}`), list);
  const KEY = { trips: (r) => n(r.done), gross: (r) => n(r.gross), km: (r) => n(r.booked_km) };
  let sort = 'trips', term = '';
  const hit = (c) => !term || `${c.plate} ${c.current_driver || ''}`.toLowerCase().includes(term.toLowerCase());
  const rowFor = (c) => row({
    title: c.plate,
    sub: [c.now, c.current_driver, sort === 'km' && n(c.booked_km) != null ? `${fmt(c.booked_km)} km` : null,
      c.gross == null ? c.why : null].filter(Boolean).join(' \u00b7 '), wrap: c.gross == null,
    value: c.gross == null ? '\u2014' : money(c.gross), note: tripsNote(c.done), to: href('vehicle', c.plate),
  });
  /* Longest without a booking first; a car that never took one heads the list. */
  const since = (r) => (r.last_trip_ever ? Date.parse(r.last_trip_ever) : -Infinity);
  const idleRow = (c) => {
    const area = pos.get(c.plate)?.position?.place?.area;
    const moved = n(c.days_moved) > 0 ? `moved on ${countOf(n(c.days_moved), 'day')}` : null;
    const days = c.last_trip_ever ? Math.max(0, Math.floor((Date.now() - Date.parse(c.last_trip_ever)) / 864e5)) : null;
    return row({ title: c.plate, sub: [c.now, area, moved].filter(Boolean).join(' \u00b7 '), wrap: true,
      value: days == null ? '\u2014' : fmt(days), note: days == null ? 'never booked' : `days since ${dayStr(c.last_trip_ever)}`, to: href('vehicle', c.plate) });
  };
  const draw = () => {
    list.innerHTML = '';
    const byKey = (a, b) => (KEY[sort](b) ?? -1) - (KEY[sort](a) ?? -1) || String(a.plate).localeCompare(String(b.plate));
    const shown = active.filter(hit).sort(byKey), rest = idle.filter(hit).sort((a, b) => since(a) - since(b)), more = others.filter(hit).sort(byKey);
    if (!shown.length && !rest.length && !more.length) {
      if (term) empty(list, 'No car matches that', 'Try part of a plate or a driver\u2019s name.');
      else empty(list, 'No car is on the books', 'The fleet\u2019s list of cars is empty.');
      return;
    }
    if (shown.length) {
      list.append(el('p', 'm-cap', S._err ? `${esc(T.GROSS_REVENUE)} per car did not load.` : `${esc(T.GROSS_REVENUE)} on the right: what riders were charged.`));
      rows(list, shown.map(rowFor));
    } else if (!term) empty(list, 'No car took a booking in these dates', WIDEN());
    if (more.length) {
      list.append(el('p', 'm-sec', 'Plates with no car on file'));
      rows(list, more.map(rowFor));
    }
    const off = el('div', 'fleet-idle');
    list.append(off);
    if (!idle.length) { off.append(el('p', 'm-cap', 'Every car took a booking in these dates.')); return; }
    if (!rest.length) return;
    off.append(secHead(null, 'Cars that took no booking', `${fmt(idle.length)} of ${countOf(cars.length, 'car')} \u00b7 longest first`));
    rows(off, rest.map(idleRow));
    cut(list, book, 'cars on the books', 'shown');
  };
  search(bar, 'Search plates or drivers', (v) => { term = v; draw(); });
  seg(bar, [{ id: 'trips', label: 'Bookings' }, { id: 'gross', label: 'Gross' }, { id: 'km', label: 'Distance' }], sort, (id) => { sort = id; draw(); });
  draw();
}

/* ── Fleet right now ────────────────────────────────────────────────────
   The desktop page's own counts and words (live_model.js), so the two cannot
   disagree about a car: the old screen's "Moving" counted a speed four days
   old, and "Reporting" counted 136 cars of which 57 had reported. The map and
   one car's day are the desktop's module, at #live/map and #live/day. */
async function live(deck, ctx) {
  skeleton(deck, 4);
  const [feed, ctl] = await Promise.all([api('/api/live').catch(() => null),
    maySend() ? Promise.race([teslaControl().catch(() => null), new Promise((r) => { setTimeout(r, 4000, null); })]) : null]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!feed) { failed(deck, new Error('The live feed could not be fetched.')); return; }
  if (!feed.length) { empty(deck, 'No car is reporting', 'No feed reports any car right now.'); return; }

  const cars = carsOf(feed), k = countsOf(cars);
  const checked = feed.map((v) => v.polled_at).filter(Boolean).sort().pop();
  const why = untracked(k); const told = (t) => (why && t.value != null ? { label: t.label, na: why } : t);
  atGlance(deck, [
    { label: 'Reporting now', value: `${fmt(k.reporting)} of ${fmt(k.cars)}`, sub: `the tracker reported in the last ${FRESH_MIN} minutes` },
    k.seats ? { label: 'Passenger on board', value: `${fmt(k.passenger)} of ${fmt(k.seats)}`, sub: 'cars whose seat sensor reported' }
      : { label: 'Passenger on board', na: 'no car with a seat sensor reported in the last 30 minutes' },
    { label: 'Moving now', value: fmt(k.moving), sub: 'above 3 km/h' },
    { label: 'Tracker late', value: fmt(k.stale), sub: 'last reported 30 minutes to 24 hours ago', tone: k.stale ? 'warn' : 'good' },
    { label: 'Tracker silent over 24 h', value: fmt(k.silent), sub: k.longest ? `the longest ${ageText(k.longest.age)}` : 'none', tone: k.silent ? 'warn' : 'good' },
  ].map(told), { note: checked ? `last checked ${timeStr(checked)} Dubai` : 'no reading carries a time' });
  for (const f of feedsDown(cars)) {
    const bar = el('div', 'm-stale', esc(`${sourceLabel(f.source)}: no position from any of its ${countOf(f.n, 'car')} for ${ageText(f.age)}. ${downWhy(f)}`));
    bar.setAttribute('role', 'status'); deck.append(bar);
  }
  rows(deck, [
    row({ title: 'The map', sub: `${fmt(k.onMap)} of ${fmt(k.cars)} cars have a position`, to: href('live', 'map') }),
    row({ title: 'One car\u2019s day', sub: 'where it went, with a passenger or empty', to: href('live', 'day') }),
  ]);

  deck.append(el('p', 'm-sec', 'Every car'));
  const list = [...cars].sort(byState);
  const line = teslaLine(ctl, list.map((c) => c.plate)); if (line) deck.append(line);
  const vehRows = rows(deck, list.map((c) => row({
    title: c.plate,
    /* How old the position is, on every row: a place without its age reads as
       where the car is. Uber's word stands beside the tracker's, never over it. */
    sub: [c.position ? [c.position.age == null ? 'position of unknown age' : `${ageText(c.position.age)} old`, c.position.place?.area].filter(Boolean).join(', ') : noPlaceWhy(c).toLowerCase(),
      c.uberFresh && c.uberWord ? `Uber: ${c.uberWord.toLowerCase()}` : null, c.source ? sourceLabel(c.source) : 'Uber'].filter(Boolean).join(' \u00b7 ').replace(/^./, (x) => x.toUpperCase()),
    value: c.moving ? fmt(Math.round(c.speed)) : c.state === 'silent' || c.state === 'stale' ? (ageText(c.age) || '\u2014') : c.state === 'none' ? '\u2014' : fmt(Math.round(c.speed || 0)),
    note: { trip: 'km/h, passenger', moving: 'km/h', standing: 'km/h, standing', stale: 'since it reported', silent: 'silent', none: 'no tracker' }[c.state],
    tone: c.state === 'silent' ? 'warn' : null,
    to: href('vehicle', c.plate),
  })));
  /* Which feed saw each car, as SPEC §4's row marker: a 3px rule in the
     channel's identity in the gutter, never a tinted row and never the plate
     in a colour. The feed's name stays in the sub-line. */
  /* Under each car, outside its link: who has it, Call, and on a Tesla Lock, Find
     and Cool. A button inside the row's own link would open the car instead. */
  [...vehRows.children].forEach((r, i) => {
    const c = list[i]; rowMark(r, c.source || 'uber'); r.classList.add('wrapsub');
    const w = el('div', 'lv-car'); r.replaceWith(w); w.append(r);
    if (c.driver) w.append(el('div', 'lv-who', `<span>${esc(c.driver)}${c.driverDay && String(c.driverDay).slice(0, 10) < dubaiDay() ? ` <span class="dim">as of ${esc(dayStr(c.driverDay))}</span>` : ''}</span>${reach({ person: c.person, account: c.driverId, name: c.driver, about: 'live' })}`));
    if (!line && isTesla(ctl, c.plate)) w.append(el('div', 'lv-tesla', teslaQuick(c.plate)));
  });
  if (maySend() && !ctl) deck.append(el('p', 'm-cap', 'Whether the Teslas can be controlled could not be read, so Lock, Find and Cool are not here now.'));
}

/* ── Safety and unauthorized ────────────────────────────────────────────── */
async function safety(deck, ctx) {
  skeleton(deck, 3);
  /* The whole fleet, whatever platform chip is on: an alert comes from the box
     in the car (safety.js asks the same way). */
  const own = { fleet: state.fleet };
  const lost = {};
  const read = (what, call, none) => call.catch((e) => { lost[what] = e; return none; });
  const [sum, byVeh, byDrv, fleet, weekly] = await Promise.all([
    read('sum', qAll('/api/alerts/summary', own), []), read('veh', qAll('/api/alerts/by-vehicle', own), { rows: [] }),
    read('drv', qAll('/api/alerts/by-driver', own), { rows: [], totals: {} }), read('rate', qAll('/api/kpis', own), {}),
    read('weeks', api(`/api/alerts/weekly?weeks=12${state.fleet ? `&fleet=${encodeURIComponent(state.fleet)}` : ''}`), {}),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  /* A SUMMARY THAT DID NOT LOAD IS NOT A WINDOW WITH NO EVENTS. */
  if (lost.sum) { failed(deck, chWithheld(lost.sum) ? lost.sum : new Error('The driving alerts could not be fetched.')); return; }
  const S = safetyOf({ byType: sum || [], byVeh, byDrv, fleet, limits: weekly.limits });
  if (!S.drivingN && !S.faultN) { empty(deck, 'No driving alert in this window', 'Nothing to review.'); return; }
  const w = S.worst;
  const statement = lede(deck, { claim: S.rate != null ? `${fmt(S.rate, 1)} driving alerts per 100 km` : `${fmt(S.drivingN)} driving alerts`,
    sub: S.rate != null ? `${fmt(S.drivingN)} alerts across the fleet${S.median != null ? `; the median rated driver is at ${fmt(S.median, 1)}` : ''}.${S.top ? ` ${typeMakes(S.top.type).replace(/^./, (c) => c.toUpperCase())} ${Math.round(S.topShare)}% of them.` : ''}`
      : `No rate: ${S.rateWhy || (lost.rate ? (chWithheld(lost.rate) ? 'the fleet\u2019s km are not shown to your role' : 'the fleet\u2019s km could not be fetched') : 'the alert feed covered no day in these dates')}.` });
  /* The statement IS the glance here (ruling 7: its figure is not repeated
     as a tile), so 00 heads it directly. */
  deck.insertBefore(secHead('00', 'At a glance', windowLabel() + (state.fleet ? ` \u00b7 ${state.fleet}` : '')), statement);

  deck.append(el('p', 'm-sec', `Coach these drivers: above ${fmt(S.coachAt)} per 100 km`));
  if (lost.drv) deck.append(el('p', 'm-cap', chWithheld(lost.drv) ? 'The alerts by driver are not shown to your role.' : 'The alerts by driver could not be fetched.'));
  else if (!S.coach.length) deck.append(el('p', 'm-cap', S.rated.length ? `No rated driver is above it.${w ? ` The highest is ${esc(w.driver_name)}, ${fmt(w.rate, 1)}.` : ''}` : `No driver has ${fmt(S.floor)} booked km to rate.`));
  else rows(deck, S.coach.map((r) => row({ title: r.driver_name, name: r.driver_name, sub: [`${fmt(r.n)} alerts over ${fmt(r.km)} km`, S.rate ? timesFleet(r.rate, S.rate) : null].filter(Boolean).join(' \u00b7 '),
    value: fmt(r.rate, 1), note: 'per 100 km', to: r.driver_ext_id ? href('driver', r.driver_ext_id, 'quality') : null })));
  if (weekly.limits) deck.append(el('p', 'm-cap', `Under ${fmt(S.floor)} booked km gets no rate.${weekly.limits.starting ? ' Both limits are starting values nobody has confirmed yet.' : ''}`));

  const c = card('Alerts by type', null);
  bars(c.body, S.driving.map((r) => ({ label: r.type, n: r.n })), { max: 8 });
  if (S.faultN) c.body.append(el('p', 'm-cap', `${countOf(S.faultN, 'tracker fault')} on top: the box losing power, not driving.`));
  deck.append(c.card);
  const vRows = S.vRows.map((r) => ({ ...r, n: n(r.driving_alerts ?? r.alerts) || 0 })).filter((r) => r.n).sort((a, b) => b.n - a.n);
  if (vRows.length) {
    deck.append(el('p', 'm-sec', 'By car'));
    rows(deck, vRows.map((r) => row({
      title: r.plate,
      sub: [r.sharp_turn && countOf(r.sharp_turn, 'sharp turn'), r.harsh_brake && `${fmt(r.harsh_brake)} harsh braking`, r.harsh_accel && `${fmt(r.harsh_accel)} harsh acceleration`,
        r.overspeed && `${fmt(r.overspeed)} speeding`].filter(Boolean).join(' \u00b7 ') || 'alerts recorded',
      value: fmt(r.n), note: 'driving alerts', to: href('vehicle', r.plate),
    })));
    if (byVeh.truncated) deck.append(el('p', 'm-cap', `The ${fmt(vRows.length)} cars with the most, of ${fmt(S.cars)}.`));
  }
  if (S.nobodyN) deck.append(el('p', 'm-cap', `${countOf(S.nobodyN, 'alert')} fell on a day nobody is on record with the car, so ${S.nobodyN === 1 ? 'it is' : 'they are'} given to no one.`));
}

async function unauthorized(deck, ctx) {
  skeleton(deck, 3);
  const [sum, listRaw] = await Promise.all([
    q('/api/unauthorized/summary').catch(() => null),
    /* Each ride once, as the figure above the list counts it. */
    q('/api/unauthorized/list', { once: 1 }).catch(() => []),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!sum) { failed(deck, new Error('The unauthorized trips could not be fetched.')); return; }
  /* THE REDESIGN, only under the token: 00 heads the statement; the tiles
     stay the verdict breakdown with no hero (ruling 7 — the statement's
     figure is the headline and is not made a second one); the coverage note,
     which qualifies the statement, moves directly under it; every row carries
     the mark of the provider that saw it; and the list says it was cut. */
  const v = Object.fromEntries((sum.byVerdict || []).map((r) => [r.verdict, r]));
  /* No journey recorded is missing evidence. "0 unauthorized trips" in the
     green of a good result stood here over a period no sensor had watched
     (review, 2026-12-25); the desktop page's words are used. */
  const examined = (sum.byVerdict || []).reduce((a, r) => a + (+r.n || 0), 0);
  const statement = lede(deck, !examined ? { claim: 'No seat sensor recorded a journey in this period',
    sub: 'This is missing evidence. It does not mean that every journey was booked.', tone: null } : {
    claim: `${countOf(v.unauthorized?.n || 0, 'unauthorized trip')}`,
    sub: 'The seat was occupied, the car moved, and no platform has a booking.',
    tone: (v.unauthorized?.n || 0) > 0 ? 'bad' : 'good',
  });
  stats(deck, ['unauthorized', 'partial', 'authorized', 'sensor_suspect'].map((key) => v[key] && ({
    label: verdictLabel(key),
    value: fmt(v[key].n),
    sub: `${fmt(v[key].km)} km`,
    tone: key === 'unauthorized' ? 'bad' : key === 'authorized' ? 'good' : null,
  })).filter(Boolean));
  /* Each provider's own count beside the combined one, and the rule that
     relates them: the figures above count a ride once across CABMAN DT, FMS's
     live seat count and FMS's journeys, and the providers' own counts can add
     up to more. A provider with nothing reads "no evidence", never 0. */
  if (examined && sum.by_source) {
    const per = ['cabman', 'fms_live', 'fms_trip'].map((k) => {
      const e = sum.by_source[k] || {};
      return `${e.label || k} ${e.unauthorized == null ? 'nothing recorded' : fmt(e.unauthorized)}`;
    }).join(' · ');
    deck.append(el('p', 'm-cap', `By sensor: ${per}. A ride two sensors saw is counted once in the figures above.`));
  }
  /* The window asked for is not the window answered: only the days a
     seat-sensor provider watched can be judged. Saying "21 trips in 30 days"
     over three days of evidence would be the most misleading sentence on the
     phone. Three sources reach back three different distances, so the
     sentence names each provider's days. */
  const cov = sum.coverage;
  if (examined && cov && cov.complete === false) {
    const c2 = el('div', 'm-stale');
    const per = cov.by_source
      ? ` (${['cabman', 'fms_live', 'fms_trip'].map((k) => `${cov.by_source[k]?.label || k} `
        + `${cov.by_source[k]?.days_with_data || 0}`).join(', ')})` : '';
    c2.textContent = `A seat sensor watched only ${cov.days_with_data} of the ${cov.days_in_window} days in this `
      + `period${per}. The count is over those days.`;
    deck.append(c2);
    /* Directly under the claim it qualifies: read after the tiles, "21
       trips" had already been read as 21 in thirty days. */
    deck.insertBefore(c2, statement.nextSibling);
  }
  deck.insertBefore(secHead('00', 'At a glance', WINDOW_NOTE()), statement);
  const items = unwrap(listRaw).rows;
  if (items.length) {
    deck.append(el('p', 'm-sec', 'The latest unauthorized trips'));
    const segRows = rows(deck, items.slice(0, 40).map((r) => row({
      title: r.plate || '—',
      /* custodyText, not r.driver_name — a field /api/segments has never
         returned, so every row said "no driver" including the ones naming two
         people. See its definition in ../ui.js for what the words mean. */
      /* With its provider: a ride two providers saw is two rows here. */
      sub: `${custodyText(r)}${r.started_at ? ` · ${dayStr(r.started_at)}` : ''} · ${seenBy(r).text}`,
      value: r.distance_km != null ? `${n(r.distance_km)}` : '',
      note: r.distance_km != null ? 'km' : '', wrap: true,
      to: href('vehicle', r.plate),
    })));
    /* The provider's mark: CABMAN DT, or FMS (its live seat count and its
       journeys are both FMS's). The provider's own words stay in the row. */
    items.slice(0, 40).forEach((r, i) => rowMark(segRows.children[i],
      /^fms/.test(String(r.source || '')) ? 'fms' : r.source));
    /* THE LIST WAS CUT AND DID NOT SAY SO. The screen draws forty rows of
       what /api/unauthorized/list returns — newest first, and that route
       stops at 300 (api/server.js) — under a heading reading "Every one of
       them". cut() says which forty, of how many. */
    cut(deck, { rows: items.slice(0, 40), total: items.length, truncated: items.length > 40 },
      items.length >= 300 ? 'journeys (this list stops at 300)' : 'journeys', 'most recent');
  }
}

/* ── Sources ────────────────────────────────────────────────────────────── */
/* ONE READING OF THE RUNS, THE DESKTOP'S (2026-12-25). This screen judged each
   collector by the status of its own latest run and printed it: "3 of 8
   collectors need attention", "uber_fleet · ecosine", "partial", and OK for a
   feed whose newest position was a fortnight old. source_health.js says what
   state a SOURCE is in, from its runs and from the age of its data; here it is
   one row each, the worst first. Loaded with the screen, not with the app: it
   is this screen's alone. */
async function sources(deck, ctx) {
  skeleton(deck, 3);
  const [st, cov, health] = await Promise.all([api('/api/status').catch(() => null),
    api('/api/coverage').catch(() => null), import('../source_health.js')]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!Array.isArray(st)) { failed(deck, new Error('The state of the collection could not be read.')); return; }
  const states = health.sourceStates(st, cov);
  const n = (s) => states.filter((x) => x.state === s).length;
  const down = n('down'), part = n('part');
  const statement = lede(deck, {
    claim: !states.length ? 'No source has been read yet'
      : down ? `${down} of ${states.length} sources ${down === 1 ? 'is' : 'are'} down`
        : part ? `No source is down; ${part} partly collected` : `All ${states.length} sources are collected`,
    sub: down ? `A source that is down stops the figures where they were.${part ? ` ${part} more ${part === 1 ? 'is' : 'are'} partly collected.` : ''}`
      : part ? 'Partly collected: some of the dates asked for were refused.' : 'Every source finished its last run, and its data is new.',
    tone: down ? 'critical' : part ? 'warn' : 'good',
  });
  deck.insertBefore(secHead('00', 'At a glance', 'runs, and the age of the data'), statement);
  if (!states.length) return;
  deck.append(secHead(null, 'Every source', `${fmt(states.length)} · the worst first`));
  /* An error nothing here has a phrase for is printed whole: the reason a
     source stopped is the one thing this screen exists to say. */
  const said = (i) => `${i.text.endsWith('…') && i.raw ? i.raw : i.text}${i.fleets.length ? ` (${i.fleets.map(sourceLabel).join(', ')})` : ''}`;
  const srcRows = rows(deck, states.map((s) => row({
    title: s.label,
    sub: s.issues.length ? s.issues.map(said).join('. ')
      : s.state === 'hand' ? `imported by hand; covers up to ${s.covers ? dayStr(s.covers) : 'a day not recorded'}`
        : s.lastData ? `${s.dataIs === 'last run that stored something' ? 'last stored something' : `newest ${s.dataIs}`} ${dtStr(s.lastData)}` : 'nothing has arrived yet',
    value: health.STATE_WORD[s.state],
    /* The day too, when it is not today: "last run 01:11" nine days later read
       as this morning's. */
    note: s.lastTry ? `last run ${dubaiDay(new Date(s.lastTry)) === dubaiDay() ? timeStr(s.lastTry) : dtStr(s.lastTry)}` : null,
    tone: { down: 'critical', part: 'warn', ok: 'good' }[s.state],
  })));
  states.forEach((s, i) => { rowMark(srcRows.children[i], s.source); srcRows.children[i].classList.add('wrapsub'); });
}

/* ── Every trip ─────────────────────────────────────────────────────────── */
/* The record, on the device it gets asked about from.
   ─────────────────────────────────────────────────────────────────────────
   "What happened on that job" is a question asked standing next to the car,
   not at a desk. The desktop's nine-column table does not survive a 390px
   screen, so this is the same list as a stack of cards: who, which car, when,
   and the two ends of the journey — with the same search, because a plate and
   a name are the two things somebody has in their head at that moment.

   The channel is on every card for the same reason it is on every desktop
   row: a mixed list with the channel in a filter somewhere above reads as one
   channel's. */
const AREA = (a) => { const s = String(a || ''); return (s.split(' - ')[1] || s).trim(); };

async function tripsScreen(deck, ctx) {
  /* THE REDESIGN, only under the token: the search and the kind stay first
     as the list's controls; 00 heads the count; each booking carries its
     channel's row mark (its name stays in the row, L5.6); and the pager
     brings the reader back to the top of the list it just replaced — the old
     one scrolled the WINDOW, which on the phone does not scroll (the deck
     does), so "Older ›" left the reader at the foot of forty new rows. */
  const host = el('div');
  let term = '', kind = 'bookings', offset = 0;
  let named = new URLSearchParams(location.hash.split('?')[1] || '').get('named') === 'none' ? 'none' : '';

  search(deck, 'Plate, driver or place', (v) => { term = v; offset = 0; draw(); });
  seg(deck, [{ id: 'bookings', label: 'Bookings' }, { id: 'telematics', label: 'Tracker journeys' },
    { id: 'all', label: 'Both' }], kind, (v) => { kind = v; offset = 0; draw(); });
  seg(deck, [{ id: 'any', label: 'Any driver' }, { id: 'none', label: 'No driver named' }], named || 'any', (v) => { named = v === 'none' ? v : ''; offset = 0; draw(); });
  deck.append(host);

  async function draw() {
    skeleton(host, 4);
    let d;
    try {
      d = await q('/api/trips/list', { limit: 40, offset, q: term, named, kind: kind === 'bookings' ? '' : kind });
    } catch (e) { if (ctx.alive()) { host.innerHTML = ''; failed(host, e); } return; }
    if (!ctx.alive()) return;
    host.innerHTML = '';
    host.append(secHead('00', 'At a glance', WINDOW_NOTE()));

    lede(host, {
      claim: `${fmt(d.total)} ${kind === 'telematics' ? 'tracker journeys' : kind === 'all' ? 'bookings and tracker journeys' : 'bookings'}`
        + (named ? ' with no driver named' : '') + (term ? ` matching “${term}”` : ''),
      /* The total of the search, as on the desktop's last row: "how much did
         this car take" is asked standing next to the car. */
      sub: kind === 'telematics' ? 'What the trackers saw: cars moving, not bookings.'
        : d.total && d.completed != null ? `${fmt(d.completed)} became trips${d.revenue != null ? `; ${T.GROSS_REVENUE} ${money(d.revenue)}` : ''}. Newest first.`
          : 'Newest first.',
    });
    if (d.no_driver?.n && kind !== 'telematics') host.append(el('p', 'm-cap', esc(noDriverWords(d.no_driver))));
    if (!d.rows.length) {
      empty(host, term ? 'Nothing matches that' : named ? 'Every booking in these dates names its driver' : 'No booking in these dates',
        term ? 'Try a plate, part of a name, or a community.' : '');
      return;
    }
    /* Two columns, and what goes in each is decided by what a phone can fit.
       The left is who and where — the half that identifies the job and the
       half that is long. The right is when and on whose behalf, both short.
       Putting the route in the right column, beside a channel name, gave
       every card an ellipsis three words in. */
    const tripRows = rows(host, d.rows.map((r) => row({
      title: r.driver_name || r.driver_ext_id || 'Unnamed driver',
      /* How it ended, first and in words: "cancelled" alone did not say by
         whom, and an offer a Bolt driver did not take is not a cancellation. */
      sub: (r.outcome === 'not_completed' ? `${outcomeWord(r.status, r.outcome)} · ` : '')
        + (r.has_fare ? `${money(r.price, r.currency || 'AED')} · ` : '')
        + `${r.plate || 'no vehicle'} · ${AREA(r.pickup_addr) || '—'} → ${AREA(r.dropoff_addr) || '—'}`,
      /* Was a local `clock` helper: ui.js's options object copied a fifth
         time with 'Asia/Dubai' written out by hand. It was CORRECT — the one
         phone clock that already said Dubai — but a literal is not reachable
         from the constant that decides it, and timeStr is the same formatter
         (2-digit, h23, timeZone: TZ) the other three now go through. */
      value: timeStr(r.requested_at),
      note: `${dayStr(r.requested_at)} · ${sourceLabel(r.platform)}`,
      tone: r.outcome === 'not_completed' ? 'critical' : null,
      to: r.plate ? href('vehicle', r.plate) : (r.driver_ext_id ? href('driver', r.driver_ext_id) : null),
    })));
    d.rows.forEach((r, i) => rowMark(tripRows.children[i], r.platform));

    /* Rows, not page numbers: what a reader wants to know is how much of the
       window is behind them, not which page they are on. */
    const nav = el('div', 'm-seg');
    const mk = (label, on, go) => {
      const b = el('button', null, label);
      b.type = 'button'; b.disabled = !on;
      b.onclick = () => {
        offset = go; draw();
        deck.scrollTo({ top: 0 });
      };
      nav.append(b);
    };
    mk('‹ Newer', offset > 0, Math.max(0, offset - 40));
    mk('Older ›', d.truncated, offset + 40);
    host.append(nav);
    host.append(el('p', 'm-cap',
      `${fmt(d.offset + 1)}–${fmt(d.offset + d.shown)} of ${fmt(d.total)}`));
    /* Counted over the rows on this screen. It took the window's count of
       fares from the page's count of rows, two different sets, and gave "the
       channel publishes none" as the reason, which is not true of any channel:
       Uber sends its fares hours after the trip. */
    const waiting = d.rows.filter((r) => !r.has_fare && r.outcome === 'completed' && r.platform === 'uber').length;
    if (waiting) host.append(el('p', 'm-cap', `${fmt(waiting)} of these ${waiting === 1 ? 'trips waits' : 'trips wait'} for a fare: Uber sends it hours after the trip.`));
  }
  await draw();
}

/* ── More ───────────────────────────────────────────────────────────────── */
/* EVERY PAGE, AS IN THE MENU: the desktop's sections, groups and names, in its
   order, from its own list (../menu.js). It was a hand-kept list under other
   headings ("Analyse", "Operate", "On the desktop"), with 21 of the menu's 73
   pages on it and six of those marked "built for a bigger screen". A page this
   role may not open is left out, as the desktop's rail leaves it out. */
export function menuList() {
  const may = (v) => canOpenView(v.id, '', '', { phone: Boolean(screenFor(v.id)) });
  return SECTIONS.map((sec) => ({ id: sec.id, pages: VIEWS.filter((v) => v.sec === sec.id && may(v)).flatMap((v) => [
    { id: v.id, ic: v.ic, label: v.label, sub: v.sub, grp: v.grp || null, to: href(v.id) },
    ...(SUB_PAGES[v.id] || []).map((x) => ({ id: `${v.id}/${x.param}`, ic: x.ic, label: x.label, sub: x.sub || null, grp: v.grp || null, to: href(v.id, x.param) }))]) }))
    .filter((x) => x.pages.length);
}
async function more(deck) {
  const menu = menuList();
  const host = el('div', 'm-menu');
  const draw = (needle = '') => {
    host.innerHTML = '';
    const has = (p) => !needle || `${p.label} ${p.sub || ''}`.toLowerCase().includes(needle);
    for (const sec of menu) {
      const hit = sec.pages.filter(has);
      if (!hit.length) continue;
      const h = el('h2', 'm-sec', esc(sec.id)); h.dataset.sec = sec.id; host.append(h);
      let grp = null, box = null;
      for (const p of hit) {
        if (!box || p.grp !== grp) {
          grp = p.grp;
          if (grp) host.append(el('h3', 'm-grp', esc(grp)));
          box = rows(host, []);
        }
        const r = row({ title: p.label, sub: p.sub, value: '›', to: p.to });
        r.classList.add('wrapsub', 'marked'); r.dataset.page = p.id;
        const mark = el('span', 'm-mark', icon(p.ic)); mark.setAttribute('aria-hidden', 'true'); r.prepend(mark); box.append(r);
      }
    }
    if (!host.children.length) empty(host, 'No page has that in its name', 'Clear the search to see the whole menu.');
  };
  search(deck, 'Find a page', (v) => draw(String(v || '').trim().toLowerCase()));
  draw();
  deck.append(host);
  /* A tool of this app with no page on the desktop's menu: a sign-in string is
     read off a phone. Under admin only, as the audit asked (phone-more 46). */
  if (canOpenView('credentials', '', '', { phone: true })) {
    deck.append(el('h2', 'm-sec', 'For an admin'));
    rows(deck, [row({ title: 'Paste a credential', sub: 'tested first, then stored', value: '›', to: href('credentials') })]);
  }

  const c = card('This app', null);
  const p = el('p', 'm-cap');
  p.style.margin = '0';
  p.innerHTML = 'Installed from the browser menu — <b>Add to Home Screen</b>. It keeps the last '
    + 'numbers it saw, so it opens with something to read even with no signal.';
  c.body.append(p);
  const b = el('button', 'm-chip');
  b.type = 'button'; b.textContent = 'Open the desktop version';
  b.style.marginTop = '10px';
  b.onclick = () => { location.href = `/?ui=desktop${location.hash}`; };
  c.body.append(b);
  /* FOCUS's switch (m/focus-m.js), under the redesign: the desktop keeps it
     in the control bar beside the theme; the phone's bar is the window's, so
     it lives with the other things about this app. After the desktop button,
     which stays the card's first. */
  c.body.append(focusSwitch());
  c.body.append(accountBlock());
  deck.append(c.card);
  /* Under the redesign "This app" carries the masthead the header has no
     room for — the wordmark and whose fleet this is — and the way to the
     desktop is a full-width button, the form every other action on the
     phone takes, rather than a chip that reads as a filter. */
  const mast = el('p', 'ak-mast');
  mast.append(el('span', 'ak-mast-word', '<span class="logo" aria-hidden="true"></span>FleetMirror'), el('span', 'ak-mast-org', `${esc(fleetNames())} · Dubai`));
  c.body.prepend(mast);
  b.className = 'm-btn';
}

/* The account, at the end of "This app": who is signed in and as what, the
   account page, the Access pages and Approvals for those who use them, and
   sign out — or, for a visitor, the way to sign in. Full-width buttons, the
   form every action on the phone takes (48px, a thumb's target). After the
   desktop button, so the card's first button is still the one it was. */
function accountBlock() {
  const box = el('div', 'acct-block');
  const link = (to, text) => { const a = el('a', 'm-btn', esc(text)); a.href = to; return a; };
  if (who.signedIn && who.kind === 'user') {
    const caps = who.access?.caps || [];
    const p = el('p', 'm-cap', `Signed in as <b>${esc(who.user?.name || who.user?.label || who.user?.email || '')}</b>`
      + `${roleNames().length ? ` — ${esc(roleNames().join(', '))}` : ''}.`);
    p.style.margin = '14px 0 0';
    box.append(p, link('#account', 'Your account'));
    if (caps.includes('access.manage')) box.append(link('#access', 'Access'));
    if (['cash.import', 'cash.import.commit', 'identity.merge'].some((x) => caps.includes(x))) box.append(link('#approvals', 'Approvals'));
    const out = el('button', 'm-btn', 'Sign out');
    out.type = 'button';
    out.onclick = () => signOut();
    box.append(out);
  } else if (who.signedIn && who.kind === 'device') {
    const p = el('p', 'm-cap', `This screen is signed in as “${esc(who.device?.name || 'a display')}”.`);
    p.style.margin = '14px 0 0';
    box.append(p);
  } else {
    box.append(link('/signin', 'Sign in'));
  }
  return box;
}

/* ── settlements received ───────────────────────────────────────────────────
   What the platforms say they paid the fleet, and whether each payment matches
   Uber's payout report. The rules are the desktop page's own (../payouts.js:
   what can be checked, the sums, the reason a payment cannot be), and the two
   reads are the ones it makes, so the two builds cannot disagree.

   WHAT WAS WRONG (the audit of 2026-12-24, phone-payouts 49–52): the screen led
   with one small Bolt payment of the last payout day and "nothing to compare it
   against", while the day's total was not shown at all; its only money tile was
   the total of twenty-one months, beside screens that speak of a month; and
   "wire", "ours" and "our own figure" are this program's words. It now leads
   with the whole last payout day, then this month and last month, and says
   Received, Expected and Difference.

   qChan and not q: the subject is the whole record, and the window selector
   came off the desktop page for the same reason. */
const spanShort = (a, b) => {
  const x = dayStr(`${String(a).slice(0, 10)}T12:00:00`), y = dayStr(`${String(b).slice(0, 10)}T12:00:00`);
  return x.split(' ')[1] === y.split(' ')[1] ? `${x.split(' ')[0]}\u2013${y}` : `${x} \u2013 ${y}`;
};
async function payouts(deck, ctx) {
  const unknown = [];
  skeleton(deck, 4);
  const [d, rec, rules] = await Promise.all([
    qChan('/api/finance/payouts').catch(() => null),
    qChan('/api/finance/payouts/reconcile').catch(() => null),
    import('../payouts.js'),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!d) { failed(deck, new Error('The settlements did not load.')); return; }
  const { checkable, checkedTotals, latestChecked, whyNot, weekdayOf, WIDE_PCT, signedMoney, signedPct } = rules;
  const M2 = (v) => money(v, 'AED', 2);
  const day = (v) => String(v || '').slice(0, 10);
  const wd = (v) => `${weekdayOf(v).slice(0, 3)} ${dayStr(`${day(v)}T12:00:00`)}`;
  const from = (r) => `${sourceLabel(r.platform)} ${sourceLabel(r.fleet_id) || r.fleet_id}`;
  const recRows = rec && Array.isArray(rec.rows) ? rec.rows : [];
  const key = (r, v) => `${r.platform}|${r.fleet_id}|${day(r.paid_on)}|${Math.abs(+v || 0).toFixed(2)}`;
  const by = new Map(recRows.map((r) => [key(r, r.wire), r]));
  /* A settlement is money arriving, so it is shown positive whatever sign the
     platform files it under, as on the desktop. */
  const list = (d.payouts || []).map((p) => ({ ...p, ...(by.get(key(p, p.amount)) || {}), paid_on: day(p.paid_on), wire: Math.abs(+p.amount || 0) }));
  const sum = (rs) => rs.reduce((a, r) => a + r.wire, 0);
  const dates = [...new Set(list.map((r) => r.paid_on))].sort();

  if (!list.length) {
    empty(deck, 'No settlement has been collected yet',
      'That is about collection, not about the platforms. What each one publishes is below.');
  } else {
    /* ── the last payout day, whole ── */
    const on = dates.at(-1), last = list.filter((r) => r.paid_on === on);
    const names = [...new Set(last.map((r) => sourceLabel(r.platform)))];
    const checked = rec ? latestChecked(list) : null;
    const said = !rec ? 'The comparison with Uber\u2019s payout report did not load.'
      : checked ? `${checked.on === on ? 'Uber\u2019s part' : `The last settlement that could be checked, on ${wd(checked.on)},`} is for ${spanShort(checked.period_start, checked.period_end)}: ${M2(checked.wire)} received, ${M2(checked.report)} expected, a difference of ${signedMoney(checked.delta)} (${signedPct(checked.delta_pct)}).`
        : 'None of it can be checked against Uber\u2019s payout report.';
    const statement = lede(deck, { claim: `${M2(sum(last))} on ${wd(on)}`,
      sub: `The last payout day: ${countOf(last.length, 'settlement')} from ${names.join(' and ')}. ${said}`,
      tone: checked && Math.abs(checked.delta_pct || 0) >= WIDE_PCT ? 'warn' : null });
    /* ── this month and last month, in the desktop's own month table ── */
    const months = rec && Array.isArray(rec.months) ? rec.months : null;
    const cur = dubaiDay().slice(0, 7);
    const prev = new Date(Date.parse(`${cur}-01T12:00:00Z`) - 864e5).toISOString().slice(0, 7);
    const monthTile = (m, label, none) => {
      const x = months?.find((y) => y.month === m);
      return x?.transfers ? { label, value: M2(x.wire), long: true, sub: countOf(x.transfers, 'settlement') }
        : { label, long: true, na: months ? none : 'the month totals did not load' };
    };
    const tiles = stats(deck, [
      monthTile(cur, `${monthYear(cur)} so far`, 'no platform reports a settlement this month yet'),
      monthTile(prev, monthYear(prev), 'no platform reports a settlement in that month'),
    ], false, { hero: true });
    const weekdays = [...new Set(dates.map(weekdayOf))];
    const rest = el('p', 'm-cap', esc(`On record since ${dateStr(dates[0])}: ${M2(sum(list))}, ${countOf(list.length, 'settlement')} on ${countOf(dates.length, 'day')}${weekdays.length === 1 ? `, every one a ${weekdays[0]}` : ''}.`));
    rest.dataset.fx = 'keep';
    tiles.after(rest);
    deck.insertBefore(secHead('00', 'At a glance', 'by the day it was paid'), statement);
  }

  /* ── received against expected, newest first ──────────────────────────────
     ONE LIST. The register and the comparison were two, twenty-five rows and
     twelve, and a reader set one beside the other by date and amount. `bank` and
     `bank_statements` are Stage 9's (the bank match): the words follow the
     answer, and without a statement the screen says that none is read. */
  if (list.length) {
    const c = card('Received against expected', `Expected is Uber\u2019s payout report for the days the settlement is for. ${d.bank_statements
      ? '\u201cThe bank has it\u201d is said only where a line of the bank statement matches.' : 'No bank statement is read.'}`);
    const SHOWN = 25;
    const box = rows(c.body, list.slice(0, SHOWN).map((r) => row({
      title: `${wd(r.paid_on)} \u00b7 ${from(r)}`,
      sub: [r.period_start && r.period_end ? `for ${spanShort(r.period_start, r.period_end)}` : null,
        !rec ? null : checkable(r) ? `expected ${M2(r.calculated)}` : `cannot be checked: ${whyNot(r)}`,
        checkable(r) ? `difference ${signedMoney(r.delta)}` : null,
        r.bank?.has ? 'the bank has it' : null].filter(Boolean).join(' \u00b7 '),
      value: M2(r.wire), note: checkable(r) ? `${signedPct(r.delta_pct)}${Math.abs(r.delta_pct || 0) >= WIDE_PCT ? ', check' : ''}` : null,
      tone: checkable(r) && Math.abs(r.delta_pct || 0) >= WIDE_PCT ? 'warn' : null, wrap: true,
    })));
    list.slice(0, SHOWN).forEach((r, i) => rowMark(box.children[i], r.platform));
    cut(c.body, { rows: list.slice(0, SHOWN), total: list.length, truncated: list.length > SHOWN }, 'settlements', 'most recent');
    if (!rec) c.body.append(el('p', 'm-cap', 'The comparison did not load, so no difference is shown. None is shown as zero.'));
    deck.append(c.card);
    /* ── what cannot be checked: once for each reason, never once a row ── */
    const kinds = new Map();
    for (const r of rec ? list.filter((x) => !checkable(x)) : []) (kinds.get(whyNot(r)) || kinds.set(whyNot(r), []).get(whyNot(r))).push(r);
    for (const [why, rs] of kinds) {
      unknown.push({ label: `Cannot be checked \u2014 ${[...new Set(rs.map((x) => sourceLabel(x.platform)))].join(', ')}`, fig: fmt(rs.length),
        why: `${countOf(rs.length, 'settlement')}, ${M2(sum(rs))}: ${why}.` });
    }
    const all = checkedTotals(list);
    if (rec && all.n) {
      const p = el('p', 'm-cap', esc(`${fmt(all.n)} of ${countOf(list.length, 'settlement')} on record can be checked. Together they differ by ${signedMoney(all.delta)} (${signedPct(all.delta_pct)}).`));
      p.dataset.fx = 'keep'; c.body.append(p);
    }
  }

  /* ── the days no Uber statement is held for ───────────────────────────────
     The count and the true reason, and no "ask Uber now" button: that ask walks
     Uber's report limit for up to four minutes, and holds the phone for them. */
  const un = (rec?.unchecked || []).filter((u) => u.count);
  if (un.length) {
    const total = un.reduce((a, u) => a + u.count, 0);
    unknown.push({ label: 'Uber statement days not collected', fig: fmt(total),
      why: `No Uber statement is held for ${fmt(total)} days `
        + `(${un.map((u) => `${sourceLabel(u.fleet_id) || u.fleet_id} ${fmt(u.count)}`).join(', ')}). `
        + 'Either the day was never asked for, or Uber refused: its report limit closes for minutes at a time. '
        + 'A day with no statement is not a day with no settlement. The nightly job collects them, Mondays first.' });
  }

  /* ── what each platform publishes, and the one that publishes nothing ── */
  {
    const c = card('What each platform publishes', null);
    const box = rows(c.body, (d.coverage || []).map((cv) => {
      const mine = (cv.record_span || []).reduce((a, x) => a + (n(x.transfers) || 0), 0);
      return row({
        title: sourceLabel(cv.platform),
        sub: cv.publishes_payouts ? cv.cadence || 'When it pays is not known.' : cv.absent || 'It publishes no settlement.',
        value: cv.publishes_payouts ? fmt(mine) : '\u2014',
        note: cv.publishes_payouts ? plural(mine, 'settlement') : null,
        wrap: true,
      });
    }));
    (d.coverage || []).forEach((cv, i) => box.children[i]?.querySelector('.k b')?.insertAdjacentHTML('afterbegin', swatch(cv.platform)));
    deck.append(c.card);
  }
  if (unknown.length) {
    unknown[0].hl = true;
    absenceBand(deck, unknown, { name: '\u2020 What this screen does not know' });
  }
}

/* ── driver ─────────────────────────────────────────────────────────────
   One person, in the order a phone is read in: who they are, what they brought
   in and what cash they hold, the two things done standing next to them (call,
   take the cash), then the detail.

   WHAT WAS WRONG (the audit of 2026-12-24, phone-driver 20–25). An address
   that named a person (#driver/p288, which is how every desktop page links)
   failed; the two money tiles read "Money in" and "Bank deposit" with 14-word
   lines under them that said the same thing twice; and the one figure a person
   standing at the car needs, the cash he holds, was not there.

   The money is the desktop driver page's own, from its one reader
   (drivermoney.js), so the two shells cannot give one person two figures. */
/** The tabs of a page, as rows: the desktop's own list, so a tab added there
 *  is on the phone without a line here. Each opens the desktop tab in the
 *  phone's frame. */
const tabRows = (view, id, tabs) => tabs.map((t) => row({ title: t.id === 'overview' ? 'Full overview' : t.label,
  to: href(view, id, t.id) }));
/** Buttons beside a person or a car: { ic, label, to, view }; one whose page
 *  this reader may not open is not drawn. */
function actionGrid(host, list, label) {
  const nav = el('nav', 'm-jobs');
  nav.setAttribute('aria-label', label);
  for (const j of list.filter(Boolean)) {
    if (j.view && !canOpenView(...j.view)) continue;
    const a = el('a', 'm-job', `<span aria-hidden="true">${icon(j.ic)}</span><b>${esc(j.label)}</b>`);
    a.href = j.to; a.dataset.act = j.act;
    nav.append(a);
  }
  if (nav.children.length) host.append(nav);
  return nav;
}
async function driver(deck, ctx) {
  skeleton(deck, 4);
  const asked = personIdOf(ctx.param);
  const profile = await qAll('/api/driver/profile', asked != null ? { person: asked } : { id: ctx.param }).catch((e) => ({ _err: e }));
  if (!ctx.alive()) return;
  if (profile._err) {
    deck.innerHTML = '';
    if (profile._err.name === 'WithheldError' || profile._err.status !== 404) failed(deck, profile._err);
    else empty(deck, asked != null ? 'No such person' : 'No such driver', 'Nothing on record carries this address. Search the Drivers list.');
    return;
  }
  /* The account every other address takes, and the address the page is known
     by: the person, where the account is on one. The desktop's two. */
  const id = profile.id || null;
  const addr = profile.person_id != null ? personAddr(profile.person_id) : (id || ctx.param);
  const lost = new Map();
  const read = (what, p) => p.catch((e) => { lost.set(what, e); return { _err: e }; });
  const none = Promise.resolve(null);
  const [kpis, daily, standing, quality, D, page, DG, pd, target] = await Promise.all([
    id ? read('kpis', qAll('/api/driver/kpis', { id })) : none,
    id ? qAll('/api/driver/daily', { id }).catch(() => []) : none,
    id ? read('standing', qAll('/api/driver/standing', { id })) : none,
    /* The PER-PERSON endpoint, not the fleet leaderboard: /api/alerts/by-driver
       reads no id and once printed the top six rows of the whole fleet as one
       man's own (measured on production 2026-09-04). */
    id ? read('quality', qAll('/api/driver/quality', { id })) : none,
    /* THE SAME MONEY AS HIS PAGE ON THE COMPUTER: what riders paid, Net Revenue
       and the cash he holds, from the one reader every tab uses
       (drivermoney.js). A read that failed says so in each tile. */
    id ? readDriverMoney(id, profile).catch(() => null) : none,
    import('../pagemeta.js'),
    import('../driver_glance.js'),
    id && profile.person_id != null ? qAll('/api/charging/driver', { person: profile.person_id }).catch((e) => ({ _err: e })) : none,
    id && profile.person_id != null && ['M', 'F'].includes(levelOf('EARN')) ? api(`/api/target/driver?person=${encodeURIComponent(profile.person_id)}`).catch((e) => ({ _err: e })) : none,
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  const k = kpis && !kpis._err ? kpis : {};
  /* The compliance row is where a person's face, phone and email live (see
     sql/schema_v57.sql). The first row that carries a picture wins. */
  const cRows = profile.compliance || [];
  const c = cRows.find((x) => x && x.picture_url) || cRows[0] || {};
  const name = profile.name || ctx.param;
  const bookings = n(k.trips) || 0, days = n(k.days_worked) || 0;
  ctx.setTitle(name, windowLabel());
  /* ── what they earned, and the cash they hold ── */
  const lostMoney = (label, key) => ({ label, key, na: 'the money statement could not be read just now' });
  const figs = D?.M.figs || { gross: lostMoney(T.GROSS_REVENUE, 'gross'), net: lostMoney(T.NET_REVENUE, 'net'), cash: lostMoney(T.CASH_DRIVER, 'cash') };
  const { gross, net, cash: cashFig } = figs;
  const cash = D?.S && !D.S._err ? D.S.places?.driver : null;
  deck.append(secHead('00', 'At a glance', windowLabel()));
  lede(deck, {
    claim: name, name, photo: c.picture_url || null,
    sub: [lost.has('kpis') ? 'The figures could not be fetched' : countOf(n(k.completed) ?? bookings, 'trip'),
      gross.na ? null : `${gross.text} ${T.GROSS_REVENUE}`, n(cash?.value) > 0 && !cashFig.na ? `${cashFig.text} cash to collect` : null].filter(Boolean).join(', ') + '.',
  });
  /* The driver category, READ-ONLY (FIX-STATUS DCT): set on the Driver
     category page, never here. Fetched after the lede and never holding the
     screen; a 404 is a server with no categories, and draws nothing. */
  if (profile.person_id != null) {
    const anchor = deck.lastElementChild;
    const put = (html) => { if (ctx.alive() && anchor?.isConnected) anchor.after(el('p', 'cap dcat-badge', html)); };
    api(`/api/driver-category/${encodeURIComponent(profile.person_id)}/history`)
      .then((h) => put(`Category ${catBadge(h.current || {}, { next: h.next })} ${h.tier !== undefined ? tierBadge(h.tier) : ''}`))
      .catch((e) => { if (!noCategories(e)) put(`Category: ${catFailure(e)}`); });
  }

  /* Reaching a driver is what a phone is FOR, and taking his cash is the job
     most often done standing next to him: the form opens with him chosen and
     the amount he holds in it. */
  const reach = [c.phone && { label: 'Call', v: c.phone, to: `tel:${dialable(c.phone)}` },
    c.email && { label: 'Email', v: c.email, to: `mailto:${c.email}` }].filter(Boolean);
  if (reach.length) {
    const rc = card('Contact', c.platform ? `from the ${sourceLabel(c.platform)} record` : null);
    rows(rc.body, reach.map((x) => row({ title: x.v, sub: x.label, to: x.to })));
    rc.card.classList.add('ak-reach');
    deck.append(rc.card);
  }
  actionGrid(deck, [
    profile.person_id == null ? null : { ic: 'hand-coins', act: 'cash', label: 'Record cash handed in', view: ['deposits', undefined, undefined, { phone: true }],
      to: href('deposits', addr, n(cash?.value) > 0 ? n(cash.value).toFixed(2) : undefined) },
    { ic: 'wallet', act: 'money', label: 'Open the Money tab', view: ['driver', 'money', addr], to: href('driver', addr, 'money') },
  ], 'For this driver');

  if (!id) {
    empty(deck, 'No platform account', 'This person has no account on Uber, Bolt, Yango or the hotel platform, so there is no trip to show.');
  } else if (lost.has('kpis')) {
    failed(deck, new Error('This driver\u2019s figures could not be fetched, so none of them is shown.'));
  } else stats(deck, [
    moneyTile(gross, { hero: true, long: true, sub: gross.na ? null : n(k.priced_trips) != null && n(k.priced_trips) < bookings ? `on ${fmt(k.priced_trips)} of ${countOf(bookings, 'booking')}` : 'what riders were charged' }),
    moneyTile(net, { long: true, sub: net.na ? null : 'after commission, with tips' }),
    moneyTile(cashFig, { long: true, tone: n(cash?.value) > 0 ? 'warn' : null,
      sub: cashFig.na ? null : cash?.oldest_open_day ? `oldest from ${dayStr(`${cash.oldest_open_day}T12:00:00`)}` : 'nothing held' }),
    { label: 'Trips Completed', key: 'd-trips', value: k.completed == null ? '\u2014' : fmt(k.completed),
      na: k.completed == null ? 'no booking here records how it ended' : null,
      sub: `of ${countOf(bookings, 'booking')}${days ? `, ${countOfDays(days)} worked` : ''}` },
    { label: 'Completion Rate', key: 'd-completion', value: k.completion_pct != null ? pctOf(k.completion_pct, 1) : '\u2014',
      sub: k.not_completed != null ? `${fmt(k.not_completed)} not completed` : null,
      ...(k.completion_pct == null
        ? { na: 'no booking in this window records whether it was completed', tone: null }
        : { tone: n(k.completion_pct) >= 90 ? 'good' : n(k.completion_pct) >= 80 ? null : 'warn' }) },
    /* avgKmSub, not "N km a booking": avg_km is over the bookings THAT REPORT
       A DISTANCE (measured on production over every driver who worked
       2026-09-06: 39 of 87 had a smaller denominator). */
    k.km == null
      ? { label: 'Distance', key: 'd-km', value: '\u2014', na: avgKmSub(k), long: true }
      : { label: 'Distance', key: 'd-km', value: `${fmt(k.km)} km`, sub: avgKmSub(k), long: true },
  ], false, { hero: true });

  /* THE SAME FIGURES AS THE PAGE ON THE COMPUTER, group by group
     (driver_glance.js; the operator, 2026-12-28: "give required data to
     everyone at one glance"). The six above are not said twice, and what is not
     measured is in one list with its reason. The car and the papers wait for
     slower answers and are filled when they come. */
  if (id && !lost.has('kpis') && D) {
    const doors = DG.doorsOf(addr); const absent = []; const said = new Set([gross.key, net.key, cashFig.key, 'trips', 'completion', 'alerts']);
    const missing = el('div', 'stack');
    /* The name and its tiles stand in the deck itself: the section head's rule
       is drawn for a child of the deck. */
    const block = (name, tiles, after = null) => {
      const x = splitAbsent(tiles.filter((t) => t && !said.has(t.key))); absent.push(...x.absent);
      missing.innerHTML = ''; notMeasured(missing, absent);
      if (!x.shown.length) { after?.previousElementSibling?.remove(); after?.remove(); return; }
      const g = stats(after ? el('div') : deck, x.shown.map(({ to, hero, who, ...t }) => ({ ...t, href: to })));
      if (after) after.replaceWith(g); else g.before(el('p', 'm-sec', name));
    };
    const waits = (name, answer, make) => { deck.append(el('p', 'm-sec', name)); const wait = el('p', 'm-cap', 'Reading.'); deck.append(wait);
      answer.then((x) => { if (ctx.alive() && wait.isConnected) block(name, make(x), wait); }); };
    block(DG.GROUP.money, [...DG.moneyTiles(D, { to: doors.money, pd }), target ? DG.targetTile(target) : null]);
    block(DG.GROUP.work, DG.workTiles(D, { days: profile.window, to: doors }));
    const rest = DG.readRest(id, profile, { quality: () => (quality?._err ? Promise.reject(quality._err) : quality) });
    waits(DG.GROUP.car, rest.car, (x) => DG.carTiles({ ...x, prof: profile, k, to: doors }));
    waits(DG.GROUP.people, rest.people, (x) => DG.peopleTiles({ ...x, prof: profile, to: doors }));
    deck.append(missing);
  }

  /* TODAY IS NOT A DAY YET, and this chart once drew it as one: a driver eight
     hours into a shift showed a collapse at the right-hand edge. */
  const { complete: fullTripDays, today: partialTripDay } = splitToday(daily || []);
  const series = (fullTripDays || []).map((d) => n(d.trips) || 0);
  if (series.length > 1 && (!hides('BK') || series.some(Boolean))) {
    const c2 = card('Bookings a day', perDayWords(fullTripDays)
      + (partialTripDay
        ? ` \u00b7 today excluded, it is still filling: ${countOf(n(partialTripDay.trips) || 0, 'booking')} so far`
        : ''));
    c2.body.append(spark(series, { h: 44 }));
    deck.append(c2.card);
  }

  /* Against the fleet, not against nothing. */
  if (lost.has('standing')) {
    deck.append(el('p', 'm-sec', 'Compared with the fleet'));
    failed(deck, new Error('How this driver stands against the fleet could not be fetched.'));
  }
  if (standing?.metrics?.length) {
    const RATE = new Set(['completion', 'cancel']);
    const val = (m, v) => (v == null ? '\u2014' : `${fmt(v, Number.isInteger(Number(v)) ? 0 : 1)}${RATE.has(m.key) ? '%' : unitFor(m) ? ` ${unitFor(m)}` : ''}`);
    deck.append(el('p', 'm-sec', 'Compared with the fleet'));
    rows(deck, standing.metrics.slice(0, 6).map((m) => row({
      title: m.label,
      sub: m.median != null ? `middle driver ${val(m, m.median)}` : null,
      value: m.value == null ? NOT_SHOWN : val(m, m.value),
      /* In ui.js, with the desktop, because two of the sentences this block
         used to produce were false. See standingNote. */
      ...(() => { const sn = standingNote(m); return { note: sn.text, tone: sn.tone }; })(),
    })));
    deck.append(el('p', 'm-cap', esc(`Against ${countOf(n(standing.n_peers) || 0, 'driver')}${standing.peer_floor ? ` with ${fmt(standing.peer_floor)} bookings or more` : ''}. The middle driver has as many above him as below.`)));
  }

  /* How this person drives, and how that compares - not a count on its own.
     ───────────────────────────────────────────────────────────────────────
     A bare list of event types answers "how many", which is the question
     nobody has: 87 events is good over 40,000 km and alarming over 900. The
     rate and the fleet's own rate come back in the same response, so both are
     on the tile. Main Power Lost is the tracker complaining about its own
     wiring and is split out rather than counted as driving - the word list is
     the server's, in api/alert_coverage_sql.js, and splitAlerts reads the flag
     the rows already carry. */
  const qy = quality || {};
  const ev = splitAlerts(qy.alerts || []);
  const rate = alertRateFigure(qy);
  if (lost.has('quality')) {
    deck.append(el('p', 'm-sec', 'Driving alerts'));
    failed(deck, chWithheld(lost.get('quality')) ? lost.get('quality') : new Error('This driver’s driving alerts could not be fetched.'));
  }
  if (ev.total || rate.measured) {
    deck.append(el('p', 'm-sec', 'Driving alerts'));
    const base = qy.fleet_alerts_per_100km;
    const ratio = rate.measured && base > 0 ? rate.value / base : null;
    stats(deck, [
      /* Absent WITH THE REASON, never a zero. An untracked car supplies a full
         denominator from the trip table and an empty numerator, and the 0.0
         that used to print made exactly those people the fleet's safest. */
      rate.measured
        ? { label: 'Driving alerts per 100 km', value: rate.text,
            sub: base != null
              ? (ratio == null ? `the fleet’s is ${fmt(base, 1)}`
                : `${ratio >= 1.05 ? 'more than' : ratio <= 0.95 ? 'fewer than' : 'about'} the fleet’s ${fmt(base, 1)}`)
              : (rate.title || 'over the days the alert feed covered'),
            tone: ratio == null ? null
              : ratio <= 0.7 ? 'good' : ratio <= 1.3 ? null : 'warn' }
        : { label: 'Driving alerts per 100 km', value: 'not measured', sub: rate.title, long: true,
            ...(rate.title ? { na: rate.title } : {}) },
      /* When the feed has not marked which rows are tracker faults, the count
         is every row and the tile says so rather than heading a total nobody
         has split with the word "driving". */
      { label: 'Events', value: fmt(ev.drivingN),
        sub: !ev.classified && ev.total
          ? 'not split from tracker faults - this tracker feed does not mark them'
          : (qy.alert_km ? `over ${fmt(qy.alert_km)} km the feed covered`
            : 'no matched distance') },
      /* Named, not hidden. A car whose every alert is its own power loss has a
         wiring job waiting, and that is worth a line even though it is not
         this person's driving. */
      ev.deviceN
        ? { label: 'Tracker faults', value: fmt(ev.deviceN),
            sub: 'the box reporting its own power loss, not driving' }
        : null,
    ], true);
    if (ev.driving.length) {
      rows(deck, ev.driving.slice(0, 6).map((r) => row({
        title: typeLabel(r.alert_type),
        sub: r.latest ? `latest ${dayStr(r.latest)}` : null,
        value: fmt(n(r.n)), note: 'events',
      })));
    }
  }

  deck.append(el('p', 'm-sec', 'Everything about them'));
  rows(deck, tabRows('driver', addr, page.DRIVER_TABS));
}

/* ── vehicle ──────────────────────────────────────────────────────────────
   WHAT WAS WRONG (the audit of 2026-12-24, phone-vehicle 38–42). "Drivers: 0"
   stood over a list of seven drivers (the tile read attributed_drivers, a
   count of drivers PAID by statement); the same driver was in the list once
   for every platform; a tracker silent for thirteen days was a row half way
   down; and nothing said what the car cost to charge.

   Money is the row of /api/money/split/cars for this plate (the desktop's Cars
   page); the drivers are /api/vehicle/drivers-detail `totals`, one row for one
   person (the desktop's Drivers tab); charging is /api/charging/car-days. */
/* Uber's word on the car, as a sentence. A status we have no word for is
   given as the platform's own. */
const mayWork = (spec) => (!spec.compliance_status ? null
  : spec.compliance_status === 'ACTIVE' ? `Can take work on ${sourceLabel(spec.platform || 'uber')}`
    : `${sourceLabel(spec.platform || 'uber')} says: ${String(spec.compliance_status).toLowerCase().replace(/_/g, ' ')}`);
async function vehicle(deck, ctx) {
  const plate = ctx.param;
  skeleton(deck, 4);
  /* This car's charging, day by day (CCD): drawn after "Who drove it". */
  const lost = new Map();
  const read = (what, p) => p.catch((e) => { lost.set(what, e); return { _err: e }; });
  const [profile, kpis, daily, dd, safe, cd, S, page] = await Promise.all([
    qAll('/api/vehicle/profile', { plate }).catch(() => null),
    read('kpis', qAll('/api/vehicle/kpis', { plate })),
    qAll('/api/vehicle/daily', { plate }).catch(() => []),
    read('drivers', qAll('/api/vehicle/drivers-detail', { plate })),
    read('safety', qAll('/api/vehicle/safety', { plate })),
    qAll('/api/charging/car-days', { plate }).catch((e) => ({ _err: e })),
    qAll('/api/money/split/cars').catch((e) => ({ _err: e })),
    import('../pagemeta.js'),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!profile) { failed(deck, new Error('No car in the record carries this plate.')); return; }
  const k = kpis?._err ? {} : kpis || {}, spec = profile.spec || {};
  const people2 = dd?._err ? null : dd?.totals || [];
  const t = profile.telemetry, w = profile.last_position, b = profile.last_booking_ever;
  const ago = (iso) => { const d = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 864e5));
    return d === 0 ? 'today' : d === 1 ? 'yesterday' : `${fmt(d)} days ago`; };
  const at = (iso) => `${dayStr(iso)} ${timeStr(iso)}`;
  const silent = t?.stale ? Math.floor((Date.now() - Date.parse(t.last_fix)) / 864e5) : null;
  ctx.setTitle(plate, [spec.make, spec.model].filter(Boolean).join(' ') || 'vehicle');
  deck.append(secHead('00', 'At a glance', windowLabel()));
  /* The dead tracker under the plate, where the car is read about first. */
  const now = !t ? 'No tracker has ever reported this car'
    : t.stale ? `No tracker signal${silent >= 1 ? ` for ${countOfDays(silent)}` : ` since ${at(t.last_fix)}`}`
      : n(t.speed) > 3 ? `Moving ${Math.round(t.speed)} km/h` : 'Standing';
  const plateLede = lede(deck, { claim: plate,
    sub: [[spec.year, spec.make, spec.model].filter(Boolean).join(' ') || null, spec.colour || null, now, mayWork(spec)].filter(Boolean).join(' \u00b7 '),
    tone: (spec.compliance_status && spec.compliance_status !== 'ACTIVE') || !t || t.stale ? 'warn' : null });
  plateLede.classList.add('ak-plate');

  /* ── what it brought in, and what charging it cost ── */
  const m = S?._err ? null : (S?.rows || []).find((r) => r.plate === plate) || null;
  const moneyWhy = S?._err ? (S._err.name === 'WithheldError' ? 'not shown to your role' : 'the money per car did not load')
    : m?.net_revenue_absent_reason || S?.fleet?.absent_reason || 'no paid trip on this car in these dates';
  const gross = m?.gross_revenue ?? null, net = m?.net_revenue ?? null;
  const ct = cd && !cd._err && !cd.why ? cd.totals : null;
  const cost = ct && ct.charges ? n(ct.cost) : ct ? 0 : null;
  const chgWhy = cd?._err ? (chWithheld(cd._err) ? 'not shown to your role' : 'the charging record did not load') : cd?.why || (chHid(cd)('CASH') ? 'not shown to your role' : 'no amount is stated on these charges');
  /* The two are over the same dates or they are not subtracted: the charging
     read answers for a bounded number of days (`capped`). */
  const sameDates = !cd?.capped && (!S?.from || cd?.from === S.from);
  const after = net == null || cost == null ? null : Math.round((net - cost) * 100) / 100;
  if (lost.has('kpis')) {
    failed(deck, new Error('This car\u2019s figures could not be fetched, so none of them is shown.'));
  } else stats(deck, [
    { label: T.GROSS_REVENUE, key: 'v-gross', hero: true, value: gross == null ? '\u2014' : money(gross), na: gross == null ? moneyWhy : null,
      sub: gross == null ? null : 'what riders were charged', long: true },
    { label: T.NET_REVENUE, key: 'v-net', value: net == null ? '\u2014' : money(net), na: net == null ? moneyWhy : null, sub: net == null ? null : 'after commission, with tips', long: true },
    { label: 'Trips Completed', key: 'v-trips', value: k.completed == null ? '\u2014' : fmt(k.completed), na: k.completed == null ? 'no booking here records how it ended' : null,
      sub: `of ${countOf(n(k.trips) || 0, 'booking')}${k.days_worked ? `, ${countOfDays(k.days_worked)} worked` : ''}` },
    people2 ? { label: 'Drivers', key: 'v-drivers', value: fmt(people2.length), sub: people2.length ? 'drove it in these dates' : 'nobody drove it in these dates' }
      : { label: 'Drivers', key: 'v-drivers', value: '\u2014', na: 'who drove it could not be fetched' },
    { label: T.CHARGING_COST, key: 'v-charging', value: cost == null ? '\u2014' : `${ct.cost_unknown ? 'at least ' : ''}${money(cost)}`, na: cost == null ? chgWhy : null, long: true,
      sub: cost == null ? null : ct.charges ? `${chCount(ct.charges, 'session')}, ${fmt(ct.kwh)} kWh, VAT included` : 'no PowerDrive session in these dates' },
    net == null || cost == null || !sameDates
      ? { label: T.AFTER_CHARGING, key: 'v-after', value: '\u2014', na: net == null ? moneyWhy : cost == null ? chgWhy : `the charging record covers ${dayStr(`${cd.from}T12:00:00`)} to ${dayStr(`${cd.to}T12:00:00`)} only` }
      : { label: T.AFTER_CHARGING, key: 'v-after', value: `${ct.cost_unknown ? 'at most ' : ''}${money(after)}`, sub: 'the two figures above, one less the other', long: true },
    /* /api/vehicle/kpis spells the denominator measured_trips rather than
       trips_with_distance and avgKmSub reads both. */
    k.km == null
      ? { label: 'Distance', key: 'v-km', value: '\u2014', na: avgKmSub(k), long: true }
      : { label: 'Distance', key: 'v-km', value: `${fmt(k.km)} km`, sub: avgKmSub(k), long: true },
  ], false, { hero: true });
  actionGrid(deck, jobs().filter((j) => (j.view === 'garage' || j.view === 'handover') && mayJob(j)).map((j) => ({ ic: j.ic, act: j.view, label: j.label, view: [j.view], to: href(...j.to) })), 'For this car');
  /* Who drove it last, by the record, and the call to them. */
  const last = profile.current_driver;
  if (last?.driver_ext_id) rows(deck, [under(row({ title: 'Last driver', sub: last.driver_name || 'name not on the list', value: last.as_of ? dayStr(last.as_of) : null, to: href('driver', last.driver_ext_id) }), reach({ account: last.driver_ext_id, name: last.driver_name || '', about: 'car' }))]);

  /* WHERE THE CAR IS AND HOW LONG SINCE IT EARNED (FIXLIST V9, V10): the
     newest fix that carried a real position, and the last booking on any
     channel, unwindowed. Each absent one says why. */
  rows(deck, [
    t ? { title: 'Tracker', value: t.stale ? 'No signal' : { moving: 'Moving', standing: 'Standing' }[t.tracker_state] || 'Reporting', sub: `${String(t.source || 'tracker').toUpperCase()} \u00b7 last signal ${at(t.last_fix)}`, tone: t.stale ? 'warn' : null }
      : { title: 'Tracker', value: 'none', sub: 'no CABMAN or FMS tracker has ever reported this car', tone: 'warn' },
    w ? { title: 'Last seen', value: w.place?.area || (hides('LOC') ? 'not shown to your role' : 'unnamed area'),
      sub: `${at(w.at)} \u00b7 ${ago(w.at)}${w.place?.area || hides('LOC') ? '' : ' \u00b7 no trip has named this spot'}` }
      : { title: 'Last seen', value: '\u2014', sub: 'no fix from its tracker has ever carried a position' },
    b ? { title: 'Last booking', value: ago(b), sub: dayStr(b) }
      : { title: 'Last booking', value: '\u2014', sub: 'no platform has ever filed a booking in this car' },
  ]);

  /* ── who drove it: one row for one person ── */
  deck.append(el('p', 'm-sec', 'Who drove it'));
  if (!people2) failed(deck, new Error('Who drove this car could not be fetched.'));
  else if (!people2.length) deck.append(el('p', 'm-cap', 'No booking in these dates names a driver of this car.'));
  else {
    rows(deck, people2.slice(0, 10).map((r) => row({
      title: r.driver_name || r.driver_ext_id || '\u2014',
      sub: [countOfDays(n(r.days) || 0), (r.platforms || []).map(sourceLabel).join(', ') || null].filter(Boolean).join(' \u00b7 '),
      value: fmt(n(r.trips)), note: 'bookings',
      to: r.driver_ext_id ? href('driver', r.driver_ext_id) : null,
    })));
    if (people2.length > 10) deck.append(el('p', 'm-cap', esc(`The 10 with most days, of ${countOf(people2.length, 'driver')}. All of them are under Drivers below.`)));
  }

  carCharging(deck, cd);

  /* TODAY IS NOT A DAY YET (see driver()). */
  const { complete: fullTripDays, today: partialTripDay } = splitToday(daily);
  const series = (fullTripDays || []).map((d) => n(d.trips) || 0);
  if (series.length > 1 && (!hides('BK') || series.some(Boolean))) {
    const c = card('Bookings a day', perDayWords(fullTripDays)
      + (partialTripDay
        ? ` \u00b7 today excluded, it is still filling: ${countOf(n(partialTripDay.trips) || 0, 'booking')} so far`
        : ''));
    c.body.append(spark(series, { h: 44 }));
    deck.append(c.card);
  }

  if (lost.has('safety')) {
    const c = card('Driving alerts', null);
    failed(c.body, chWithheld(lost.get('safety')) ? lost.get('safety') : new Error('This car\u2019s driving alerts could not be fetched.'));
    deck.append(c.card);
  }
  if (safe?.by_type?.length) {
    const c = card('Driving alerts', 'A count says more about how far this car drove than how it was driven.');
    /* The shares are of DRIVING events. "Main Power Lost (tracker fault) 12 · 8%"
       stood in this list, so a loose cable was 8% of the harsh driving; the
       driver's page and Driving safety leave the faults out. */
    const ev = splitAlerts(safe.by_type);
    if (ev.drivingN) bars(c.body, ev.driving.map((r) => ({ label: typeLabel(r.alert_type), n: n(r.n) })), { max: 6 });
    else c.body.append(el('p', 'm-cap', 'No driving event is on record for this car in these dates.'));
    if (ev.deviceN) {
      c.body.append(el('p', 'm-cap', esc(`${countOf(ev.deviceN, 'tracker fault')} ${ev.deviceN === 1 ? 'is' : 'are'} not counted (${ev.device.map((r) => typeLabel(r.alert_type)).join(', ')}): `
        + 'the tracker reported them about itself, not about the driving.')));
    }
    deck.append(c.card);
  }

  deck.append(el('p', 'm-sec', 'Everything about this car'));
  rows(deck, tabRows('vehicle', plate, page.VEHICLE_TABS));
}

/* ── charging ──────────────────────────────────────────────────────────────
   The operator, 2026-12-14: "let's start tracking charging sessions per car
   per day from now on" — and, asked how people would reach it, a phone
   screen for it rather than the "built for a bigger screen" note #charging
   showed here. The desktop grid is a month of columns; on a phone the
   question is the one asked at the start of a shift: which cars charged
   yesterday (or today so far), which took bookings and had no PowerDrive
   charge, and how many charges are on no car and why. One read, the
   desktop panel's own (/api/charging/car-days for those two Dubai days),
   so the two cannot disagree. A battery reading of 0 is the charger's "did
   not read the car" and reads "no reading" (CCD2). */
const chDay = (d) => dayMonth(`${d}T12:00:00Z`, { weekday: true });
const chCount = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
const chWithheld = (e) => e?.name === 'WithheldError';
/* A field withheld from this reader arrives null, named in `_withheld`. */
const chHid = (d) => (cls) => !!(d && d._withheld && Object.prototype.hasOwnProperty.call(d._withheld, cls));
let chPick = 'yesterday';
async function charging(deck, ctx) {
  skeleton(deck, 4);
  const today = dubaiDay(new Date());
  const yday = yesterdayOf(today);
  /* THE COST LEADS (phone-charging 53): charging is a direct cost, and this
     screen said nothing about money. The figure is the desktop's own Charging
     cost (/api/charging/sessions, every wallet, VAT included) for each of the
     two days, so a charge that is on no car is in it too. */
  const paid = {};
  const [d] = await Promise.all([
    qAll('/api/charging/car-days', { from: yday, to: today }).catch((e) => ({ _err: e })),
    ...[yday, today].map((x) => qAll('/api/charging/sessions', { from: x, to: x }).then((s) => { paid[x] = s; }, (e) => { paid[x] = { _err: e }; })),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (d?._err) {
    if (chWithheld(d._err)) { empty(deck, 'Not shown to your role', d._err.message); return; }
    failed(deck, d._err);
    return;
  }
  if (d.why) { empty(deck, 'PowerDrive not read yet', d.why); return; }
  if (!Array.isArray(d.rows) || !Array.isArray(d.worked_only)) { failed(deck, new Error('The charging answer was not the shape this screen reads.')); return; }
  const hid = chHid(d);
  seg(deck, [{ id: 'yesterday', label: chDay(yday) }, { id: 'today', label: 'Today so far' }], chPick, (id) => { chPick = id; draw(); });
  const body = el('div', 'm-stack');
  deck.append(body);
  function draw() {
    body.innerHTML = '';
    const day = chPick === 'today' ? today : yday;
    const cars = d.rows.filter((r) => r.day === day).sort((a, b) => b.charges - a.charges || (a.plate < b.plate ? -1 : 1));
    const idle = d.worked_only.filter((w) => w.day === day).sort((a, b) => b.trips - a.trips || (a.plate < b.plate ? -1 : 1));
    const off = (d.off_car || []).find((o) => o.day === day) || null;
    let charges = 0; let kwh = 0;
    for (const r of cars) { charges += r.charges; kwh += r.kwh; }
    const s = paid[day], t = s?.totals || null;
    const cost = t?.cost ?? null;
    const noCost = s?._err ? (chWithheld(s._err) ? 'not shown to your role' : 'the cost could not be read')
      : !t || hid('CASH') ? 'not shown to your role' : t.charges ? 'no charge states an amount' : 'no charge on record';
    const when = chPick === 'today' ? 'today so far' : 'yesterday';
    const read = d.synced_at ? ` Last read ${dtStr(d.synced_at)}.` : '';
    lede(body, cost != null ? { claim: `Charging cost ${when}: ${money(cost)}`,
      sub: `${chDay(day)}. VAT included, PowerDrive only: ${chCount(t.charges, 'session')}, ${fmt(Math.round(t.kwh))} kWh${t.cost_unknown ? `, and ${fmt(t.cost_unknown)} more that state no amount` : ''}.${read}` }
      : { claim: `${chCount(cars.length, 'car')} charged at PowerDrive ${chCount(charges, 'time')}`,
        sub: `${chDay(day)}${chPick === 'today' ? ', so far' : ''}. Charging cost: ${noCost}.${read}` });
    /* Every reason with its count, so they add up to the figure. */
    stats(body, [
      { label: 'Sessions linked to a car', value: fmt(charges), sub: `${fmt(Math.round(kwh))} kWh` },
      { label: 'Cars charged', value: fmt(cars.length), sub: cars.some((r) => r.soc_low) ? `${fmt(cars.filter((r) => r.soc_low).length)} plugged in under 20%` : null },
      { label: 'Worked, no PowerDrive session', value: chCount(idle.length, 'car'), sub: 'may have charged elsewhere' },
      off ? { label: 'Sessions not linked to a car', value: fmt(off.charges), sub: offReasons(off) || null }
        : { label: 'Sessions not linked to a car', value: '0', sub: 'every session is linked to a car' },
    ]);
    if (cars.length) {
      body.append(el('p', 'm-sec', 'Cars charged'));
      rows(body, cars.map((r) => row({ title: r.plate,
        sub: [chCount(r.charges, 'session'), `${fmt(r.kwh)} kWh`, plugIn(r),
          hid('ID') ? null : (r.drivers || []).join(', ') || null].filter(Boolean).join(' · '),
        value: r.cost == null ? '—' : money(r.cost), note: r.cost != null ? (r.cost_unknown ? `and ${fmt(r.cost_unknown)} not stated` : null) : hid('CASH') ? 'not shown to you' : 'no amount stated',
        tone: r.soc_low ? 'warn' : null, wrap: true, to: href('vehicle', r.plate) })));
    }
    if (idle.length) {
      body.append(el('p', 'm-sec', 'Worked, no PowerDrive session'));
      const cap = el('p', 'm-cap', esc('These cars took a booking and have no PowerDrive session. They may have charged elsewhere, or a driver used a wallet that is not linked to him.'));
      body.append(cap);
      rows(body, idle.map((w) => row({ title: w.plate, sub: hid('ID') ? null : (w.drivers || []).join(', ') || null,
        value: fmt(w.trips), note: w.trips === 1 ? 'booking' : 'bookings', to: href('vehicle', w.plate) })));
    }
    if (!cars.length && !idle.length) {
      empty(body, chPick === 'today' ? 'Nothing read yet today' : 'No charge and no booking',
        chPick === 'today' ? 'PowerDrive is read every three hours; the day fills as it is read.' : `No car charged at PowerDrive or took a booking on ${chDay(day)}.`);
    }
    body.append(el('p', 'm-sec', 'More'));
    rows(body, [row({ title: 'Every car, day by day', sub: 'a month at a time, and what each car cost', value: '›', to: '#charging/all' })]);
  }
  draw();
}
/* A line has no scale of its own, so its dates and its two ends are in words. */
const perDayWords = (days) => {
  const v = days.map((d) => n(d.trips) || 0), at = (d) => dayStr(d.d ?? d.day);
  const lo = Math.min(...v), hi = Math.max(...v);
  return `${countOfDays(days.length)}, ${at(days[0])} to ${at(days[days.length - 1])}, ${lo === hi ? countOf(hi, 'booking') : `from ${fmt(lo)} to ${countOf(hi, 'booking')}`} a day`;
};
/* Why charges are on no car, every reason with its count. */
const offReasons = (o) => [
  o.no_link ? `${fmt(o.no_link)}: the wallet belongs to none of our drivers` : null,
  o.no_trip ? `${fmt(o.no_trip)}: the driver was in no car within 12 hours` : null,
  o.not_yet ? `${fmt(o.not_yet)}: not worked out yet` : null,
].filter(Boolean).join(', ');
/* The Today screen's shortcut: yesterday's figures when they could be read,
   the address either way. */
function chargingShortcut(d) {
  const ok = d && !d.why && d.totals;
  return row({ title: 'Charging',
    sub: ok ? `yesterday: ${chCount(d.totals.cars_charged, 'car')} charged, ${fmt(d.totals.cars_worked_never_charged)} worked with no PowerDrive session`
      : 'every car, yesterday and today',
    value: '›', to: href('charging') });
}
/* The battery when the car was plugged in: "lowest 59%" read as a battery that
   fell to 59 (phone-charging 56). */
const plugIn = (r) => (!r.soc_known ? 'no battery reading' : `battery at plug-in ${r.soc_known > 1 ? 'from ' : ''}${fmt(r.soc_min)}%`);
/* One car's charging, day by day, on its phone screen. */
function carCharging(deck, cd) {
  deck.append(el('p', 'm-sec', 'Charging'));
  if (cd?._err) {
    if (chWithheld(cd._err)) { rows(deck, [row({ title: 'Charging', value: '—', sub: 'not shown to your role' })]); return; }
    failed(deck, new Error('This car’s charging could not be fetched.'));
    return;
  }
  if (!cd || cd.why) { rows(deck, [row({ title: 'Charging', value: '—', sub: cd?.why || 'PowerDrive has not been read' })]); return; }
  const hid = chHid(cd);
  const days = [...cd.rows.map((r) => ({ ...r, worked_only: false })),
    ...cd.worked_only.map((w) => ({ ...w, worked_only: true, charges: 0 }))].sort((a, b) => (a.day < b.day ? 1 : -1));
  if (!days.length) {
    rows(deck, [row({ title: 'No PowerDrive charge', value: '—',
      sub: `${dayStr(`${cd.from}T12:00:00`)} to ${dayStr(`${cd.to}T12:00:00`)}: it may charge elsewhere, or by a driver whose wallet is not linked`, wrap: true })]);
    return;
  }
  rows(deck, days.slice(0, 10).map((r) => (r.worked_only
    ? row({ title: chDay(r.day), sub: `${chCount(r.trips, 'booking')} · no PowerDrive session on record`, value: '—' })
    : row({ title: chDay(r.day),
      sub: [`${fmt(r.kwh)} kWh`, r.cost == null ? (hid('CASH') ? null : 'no amount stated') : money(r.cost),
        plugIn(r)].filter(Boolean).join(' · '),
      value: fmt(r.charges), note: r.charges === 1 ? 'charge' : 'charges', tone: r.soc_low ? 'warn' : null, wrap: true }))));
  if (days.length > 10) {
    const p = el('p', 'm-cap', esc(`The 10 most recent of ${fmt(days.length)} days. Every day is under Full overview below.`));
    p.style.cssText = 'margin:8px 2px 0';
    deck.append(p);
  }
}

/* ── corporate ────────────────────────────────────────────────────────────
   Gross Revenue and what is still owed, as the desktop page has led with since
   2026-12-25. The screen used to say what "the driver was paid" and what was
   "kept": the hotel system files the price of the ride as its cost, so both
   were the same figure read twice (api/analytics_routes.js has the count). */
async function corporate(deck, ctx) {
  skeleton(deck, 4);
  const [sum, props, recv] = await Promise.all([
    q('/api/corporate/summary').catch(() => null),
    q('/api/corporate/properties').catch(() => []),
    q('/api/settlement/receivables').catch(() => null),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!sum) { failed(deck, new Error('The hotel bookings could not be fetched.')); return; }
  if (!sum.bookings) { empty(deck, 'No hotel or company booking in these dates', WIDEN()); return; }
  const owed = (k) => (recv?.groups || []).find((x) => x.key === k)?.balance ?? null;
  const noOwed = recv ? 'no ride has been charged this way' : 'the balance could not be read';
  const statement = lede(deck, {
    claim: sum.revenue == null ? `${fmt(sum.bookings)} hotel bookings, none with a fare yet`
      : `${money(n(sum.revenue))} from ${fmt(sum.bookings)} hotel bookings`,
    sub: recv?.total != null ? `${money(n(recv.total))} is still owed as of today.` : 'What is still owed could not be read.',
  });
  const tile = (label, v, why, sub = null, more = {}) => (v == null ? { label, value: '—', na: why, ...more } : { label, value: v, sub, ...more });
  stats(deck, [
    tile('Owed by hotels, today', owed('on_account') == null ? null : money(n(owed('on_account'))), noOwed, 'as of today', { hero: true }),
    tile('Owed from staff salaries, today', owed('salary') == null ? null : money(n(owed('salary'))), noOwed, 'as of today'),
    tile('Gross Profit', sum.gross_profit == null ? null : money(n(sum.gross_profit)), (sum.cost_absent_reason || 'no real cost is filed').replace(/\.$/, '')),
    tile('Revenue per Trip', sum.avg_fare == null ? null : money(n(sum.avg_fare)), 'no booking here has a fare'),
    tile('Revenue per km', sum.revenue_per_km ? money(n(sum.revenue_per_km)) : null, sum.priced ? 'no booking here has a fare and a distance' : 'no booking here has a fare'),
    tile('Empty km to pickup', sum.deadhead_km == null ? null : `${fmt(sum.deadhead_km)} km`, 'no booking here says where the driver set off',
      sum.deadhead_ratio_pct != null ? `unpaid, ${n(sum.deadhead_ratio_pct)}% of the paid km` : 'unpaid', { tone: n(sum.deadhead_ratio_pct) > 20 ? 'warn' : null }),
    { label: 'Rides free of charge', value: fmt(sum.foc_trips ?? 0), sub: 'given free on purpose' },
  ], false, { hero: true });
  deck.insertBefore(secHead('00', 'At a glance', WINDOW_NOTE()), statement);
  const rowsIn = unwrap(props);
  const named = rowsIn.rows.filter((r) => r.partner_id);
  if (!named.length) { deck.append(el('p', 'm-sec', 'By hotel'), el('div', 'm-fieldnote', 'Bookings carry no hotel name, so they cannot be split by hotel.')); return; }
  deck.append(el('p', 'm-sec', 'By hotel'));
  rows(deck, rowsIn.rows.map((r) => row({
    title: r.name || r.partner_id,
    sub: `${fmt(r.bookings)} bookings · ${money(n(r.avg_fare))} average`,
    value: money(n(r.revenue)), note: 'fares',
    to: r.partner_id ? href('property', r.partner_id) : null,
  })));
  cut(deck, rowsIn, 'hotels');
}

/* ── analyst ────────────────────────────────────────────────────────────── */
async function analyst(deck, ctx) {
  skeleton(deck, 3);
  /* The desktop's own request and words (../findingwords.js): one row a
     finding at its latest check, whole fleet, the last 30 nights. This screen
     said "230 of 336 claims held up", which was 28 findings counted nightly. */
  const d = await api(`/api/analyst/findings?${new URLSearchParams({ ...findingsWindow(), view: 'claims' })}`).catch(() => null);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (!d) { failed(deck, new Error('The findings could not be reached.')); return; }
  if (!d.runs) {
    empty(deck, 'No nightly check has run yet', d.empty_reason || 'So there is no finding to show.');
    return;
  }
  const n = d.distinct || {};
  const like = (d.claims || []).filter((f) => !f.not_comparable), ok = like.filter((f) => f.verdict === 'confirmed');
  const by = (side) => ok.filter((f) => sideOf(f) === side).sort((a, b) => String(a.unit).localeCompare(String(b.unit)) || Math.abs(b.effect) - Math.abs(a.effect));
  const problems = by('problem');
  const statement = lede(deck, {
    claim: foundLine(d),
    sub: `${problems.length ? `${countOf(problems.length, 'problem')}. ` : ''}Each is measured in the database, over ${countOf(d.nights ?? d.runs, 'night')} of checks.`,
  });
  stats(deck, [
    { label: 'Confirmed', value: fmt(n.confirmed) },
    { label: 'Rejected', value: fmt(n.refuted) },
    { label: 'Too small', value: fmt(n.immaterial) },
    { label: 'Not checkable', value: fmt(n.unsupported) },
  ]);
  /* 00 heads the statement; the four verdicts stay tiles with no hero (the
     statement's figure is the headline — ruling 7). */
  deck.insertBefore(secHead('00', 'At a glance', 'the last 30 nights, both fleets'), statement);
  for (const [title, list] of [['Problems', problems], ['Strengths', by('strength')], ['Other differences', by('other')]]) {
    if (!list.length) continue;
    deck.append(el('p', 'm-sec', title));
    list.forEach((f) => {
      const c = card(null, null);
      c.card.classList.add('m-finding');
      c.body.append(el('b', 'ak-claim', esc(findingSentence(f))),
        el('p', 'm-cap', esc(`${inUnit(f, f.measured_value)} against ${inUnit(f, f.baseline_value)}: ${gapOf(f)}, over ${countOf(f.segment_n, 'booking')}.`)),
        el('p', 'm-cap', esc(`Last confirmed ${dayMonth(f.last_confirmed)}, on ${countOf(f.nights_confirmed, 'night')} in all.`)));
      if (f.action) c.body.append(el('p', 'm-cap', `<b>Suggested by the model, not checked:</b> ${esc(f.action)}`));
      deck.append(c.card);
    });
  }
  const apart = Number(n.not_comparable) || 0;
  if (apart) deck.append(el('p', 'm-cap', esc(`${countOf(apart, 'more claim', 'more claims')} ${apart === 1 ? 'is' : 'are'} not counted: ${apart === 1 ? 'it sets' : 'they set'} bookings beside something that is not a booking.`)));
  if (d.last_run) {
    /* dtStr, because this one crosses a DAY: 23:10 UTC is the next day in
       Dubai (production, measured). */
    deck.append(el('p', 'm-cap', esc(`Last check ${dtStr(d.last_run)}.`)));
  }
}

/* ── paste a credential ─────────────────────────────────────────────────
   On a phone this is not a devtools workflow — it is the one where somebody
   sends you a token and you want it in before the collector's next tick,
   standing somewhere that is not a desk. Same endpoint as the desktop panel,
   same rule: nothing is stored until the provider has accepted it. */
async function credentials(deck, ctx) {
  const c = card('Paste a credential',
    'A cookie jar, a token, or a whole curl command. It is tried against the provider before anything is stored.');
  deck.append(c.card);

  const ta = el('textarea');
  ta.rows = 6;
  ta.placeholder = 'Paste here — several at once is fine, separated by a blank line. '
    + 'An Uber OAuth application goes in as its two lines, id and secret, in either order.';
  ta.style.cssText = 'width:100%;background:var(--surface-2);border:1px solid var(--rule);'
    + "border-radius:11px;padding:11px 12px;font-family:'IBM Plex Mono',monospace;font-size:.76rem;"
    + 'line-height:1.5;resize:vertical;color:var(--ink);-webkit-appearance:none';
  c.body.append(ta);

  const btn = el('button', 'm-chip');
  btn.type = 'button';
  btn.textContent = 'Read and test';
  btn.style.cssText = 'margin-top:10px;min-height:40px;padding:9px 16px';
  c.body.append(btn);

  /* THE REDESIGN, only under the token: the paste box and both buttons in
     the redesign's forms — the buttons full-width 48px .m-btn (the old chips
     were 40px, set inline where no sheet can reach them), the first action
     the primary one — each provider's reason printed whole rather than cut
     at the end of one line, and "Stored …" marked as the good news it is:
     the old screen dressed it in the staleness bar's warning colours. */
  ta.removeAttribute('style'); ta.className = 'ak-paste';
  btn.removeAttribute('style'); btn.className = 'm-btn primary';

  const out = el('div');
  deck.append(out);

  const post = async (apply) => {
    const text = ta.value.trim();
    if (text.length < 20) return;
    btn.disabled = true;
    btn.textContent = apply ? 'Applying…' : 'Asking each provider…';
    out.innerHTML = '';
    let d;
    try {
      d = await api('/api/settings/paste', {
        method: 'POST',
        /* The token the desktop sends, for a visitor only (data.js adminHeader). */
        headers: { 'content-type': 'application/json', ...adminHeader() },
        body: JSON.stringify({ text, apply }),
      });
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Read and test';
      failed(out, e);
      return;
    }
    if (!ctx.alive()) return;
    btn.disabled = false; btn.textContent = 'Read and test';
    out.innerHTML = '';
    if (!d.proposals.length) {
      empty(out, 'Nothing recognised', 'No part of that looked like a credential this dashboard stores.');
      return;
    }
    const verdicts = rows(out, d.proposals.map((r) => row({
      /* Three keys where an OAuth application resolved to three. Showing the
         first alone would hide the two that make it work. */
      title: r.keys?.length ? r.keys.join(', ') : (r.key || 'could not be named'),
      sub: `${r.provider}${r.fleet ? ` \u00b7 ${r.fleet}` : ''} \u00b7 ${r.detail || r.why || ''}`,
      value: r.verdict === 'pass' ? 'accepted' : r.verdict === 'unknown' ? 'no answer' : 'refused',
      tone: r.verdict === 'pass' ? 'good' : r.verdict === 'unknown' ? 'warn' : 'critical',
    })));
    [...verdicts.children].forEach((r) => r.classList.add('wrapsub'));
    const good = d.proposals.filter((r) => r.verdict === 'pass');
    if (d.applied?.length) {
      out.append(el('div', 'm-stale ak-ok', `Stored ${d.applied.join(', ')} — live on the collector's next tick.`));
    } else if (good.length) {
      const go = el('button', 'm-chip');
      go.type = 'button';
      go.textContent = `Apply the ${good.length} that were accepted`;
      go.style.cssText = 'margin-top:12px;min-height:40px;padding:9px 16px';
      go.removeAttribute('style'); go.className = 'm-btn primary';
      go.onclick = () => post(true);
      const wrap = el('div');
      wrap.style.cssText = 'display:flex;justify-content:center';
      wrap.removeAttribute('style');
      wrap.append(go);
      out.append(wrap);
    }
  };
  btn.onclick = () => post(false);
}

/* ── Online time ─────────────────────────────────────────────────────────
   The one screen on this app that exists to make somebody pick up a phone.

   It was going to be the fallback — "built for a bigger screen, open the
   desktop version" — and that was the wrong call for this page specifically.
   Every other wide table here is something a reader LOOKS at; this one ends in
   an action, and the action is a phone call to a driver who has not come
   online. The person doing the chasing is holding the phone they would make
   the call on. Sending them to a desktop build to read a number they then type
   by hand is the opposite of what the page is for.

   So the row IS the call. `to` is a tel: link rather than a drill-down, which
   is the only screen here where that is true, and the caption says so — a
   chevron that dials is a surprise unless the page tells you first.

   The three grey states from api/online_routes.js survive the shrink intact.
   A phone has less room to explain, which is exactly why the temptation is to
   drop the reasons and show two colours; a two-colour version of this screen
   would put "LATE" beside a driver Uber was never asked about and send a
   caller to accuse somebody of something that was never measured. The chip
   carries the state's own short word and the sub carries the full sentence. */
/* THE CALL LIST'S 00 · AT A GLANCE (the redesign only).
   ─────────────────────────────────────────────────────────────────────────
   /api/online-time answers far more than the old phone printed: how many of
   the on-time were proved by a trip rather than a timeline, WHICH grey
   states the unjudged are in and how many of them drove anyway, how many
   drove at all out of those allowed to take work, the feed's own clock, and
   the day nobody has been asked about yet. The desktop page prints all of it
   (onlinetime.js renderOnlineTime); the design puts it in the 00 band; the
   operator's rule is that the new UI adds what it has more of. So it is
   added, in the desktop page's words: the sentences themselves are
   onlinetime.js's (notCheckedLine, feedLine, GREY), so the two builds cannot
   drift apart.

   How many came online after the start is the STATEMENT's figure and is not
   repeated as a tile (ruling 7). With no readable start time nothing is
   judged, and the tiles say so rather than printing a zero. The call list
   below keeps its order, its rows and its tel: links. */
function callListGlance(body, statement, d, judged) {
  const t = d.totals || {};
  body.insertBefore(secHead('00', 'At a glance',
    `${dayStr(`${d.day}T12:00:00`)} · ${judged ? `start ${d.expected_start}` : 'no start time'}`), statement);
  const when = d.day === dubaiDay() ? 'today' : 'on this day';
  const worked = t.worked ?? t.drove;
  stats(body, [
    { label: 'Started on time', value: judged ? fmt(t.on_time ?? 0) : '\u2014',
      na: judged ? null : 'no start time to judge against',
      sub: judged
        ? t.on_time_by_trip ? `${fmt(t.on_time_by_trip)} of them known from a booking` : `online by ${d.expected_start}`
        : null },
    { label: 'Not judged', value: judged ? fmt(t.unjudged ?? 0) : fmt(t.people),
      sub: judged
        ? 'each reason is counted below' : 'everyone, for want of a start time' },
    { label: `Took a booking ${when}`, value: fmt(worked),
      /* The bookings are of every channel and the people have an Uber account,
         so the ones who worked elsewhere only are named (phone-online-time 61). */
      sub: `of ${fmt(t.people - (t.cannot_earn || 0))} who could work${worked > t.drove ? ` · ${fmt(worked - t.drove)} on other platforms only` : ''}` },
  ]);
  const unread = notCheckedLine(d);
  if (unread) body.append(el('div', 'm-stale', esc(unread)));
  if (d.feed?.note) body.append(el('p', 'm-cap', esc(feedLine(d))));
}

/* WHO IS LATE BY THEIR OWN START (OPS, 2026-12-30), and the screen this opens
   on. The list, its order and its words are the desktop page's (../lateown.js).
   Everybody against one start time is the second press, as it was. */
async function lateStarts(deck, ctx) {
  const top = el('div'); const body = el('div', 'm-stack'); const rest = el('div', 'lo-rest'); deck.append(top, body, rest);
  const { card: c, body: list } = card('Who to call', 'By each driver\u2019s own start time today'); skeleton(top, 1);
  const say = (d) => { top.innerHTML = ''; lede(top, lateClaim(d)); };
  list.addEventListener('late-changed', (e) => say(e.detail));
  const draw = async () => {
    let d; try { d = await readLate(); } catch (e) { if (ctx.alive() && !list.querySelector('.lo')) { top.innerHTML = ''; failed(top, e); } return; }
    if (!ctx.alive() || list.querySelector('.rc-pane')) return;
    if (!c.isConnected) body.append(c); say(d); drawLate(list, d); c.hidden = d.rows != null && !d.rows.length && !(d.not_coming || []).length; lateRest(rest, d);
    rest.append(el('p', 'm-cap', `Read at ${timeStr(d.now)}. The page reads it again every two minutes.`));
  };
  await draw(); if (ctx.alive()) keepLate(deck, draw);
}

async function onlineTime(deck, ctx) {
  seg(deck, [{ id: 'own', label: 'Late and not seen' }, { id: 'one-time', label: 'Everybody' }], ctx.param === EVERYBODY ? 'one-time' : 'own',
    (id) => { location.hash = href('online-time', id === 'own' ? null : EVERYBODY); });
  if (ctx.param !== EVERYBODY) return lateStarts(deck, ctx);
  /* The same localStorage key the desktop page writes. One reader, one
     standard for when the fleet starts — a phone that kept its own copy would
     colour the same morning two different ways depending which screen it was
     read on. */
  const KEY = 'online-time:start';
  const readStart = () => {
    try { return localStorage.getItem(KEY) || '06:00'; } catch { return '06:00'; }
  };
  let start = readStart();
  let day = dubaiDay();
  let only = 'late';

  const head = el('div');
  head.style.cssText = 'display:flex;flex-direction:column;gap:10px';
  deck.append(head);
  const body = el('div', 'm-stack');
  deck.append(body);
  /* UBER, ONLINE BY THE HOUR (2026-10-14) — the operator's "show driver online
     by hour on uber". Under the call list, for the same day: how many were
     online in each hour, the busiest hour, the driver-hours, and the way to
     every driver's hours on the desktop page (#online-hours/<day>). Hours past
     the timeline's last run are the live feed's and say so. */
  // A section, not a div: the call list stays the deck's last div, where the
  // page's own tests and its scroll anchor look for it.
  const hoursHost = el('section');
  deck.append(hoursHost);
  const loadHours = async () => {
    hoursHost.innerHTML = '';
    let h;
    try { h = await q('/api/online/hours', { day }); } catch (e) {
      const c = card('Online Hours', null); hoursHost.append(c.card);
      failed(c.body, chWithheld(e) ? e : new Error('The hours could not be fetched.')); return;
    }
    if (!ctx.alive()) return;
    const past = (h.hours || []).filter((x) => x.state !== 'future');
    const c = card('Online Hours', `Uber accounts online in each hour of ${dayStr(`${day}T12:00:00`)}`);
    hoursHost.append(c.card);
    if (!past.some((x) => x.drivers)) {
      c.body.append(el('p', 'm-cap', esc(h.absent_why ? `Nobody to show: ${h.absent_why}.` : 'No Uber account was online on this day.')));
      return;
    }
    /* Only the hours something measured: an unmeasured hour is null, and
       `|| 0` drew it as an hour with nobody online. */
    c.body.append(spark(past.filter((x) => x.drivers != null).map((x) => x.drivers), { h: 44 }));
    const t = h.totals || {};
    /* The same words and the same split as the desktop page: the hours Uber has
       confirmed and the ones only the live feed has. */
    const h1 = (v) => Number(v).toFixed(1);
    rows(c.body, [
      { title: 'Peak hour', value: t.peak_drivers ? `${String(t.peak_hour).padStart(2, '0')}:00` : '\u2014',
        sub: t.peak_drivers ? `${fmt(t.peak_drivers)} accounts online` : 'nobody online' },
      { title: 'Uber accounts online', value: fmt(t.drivers), sub: 'a person with two accounts counts twice' },
      { title: 'Online Hours', value: t.online_h == null ? '\u2014' : `${h1(t.online_h)} h`, sub: t.provisional_h > 0
        ? `${h1(t.confirmed_h ?? 0)} confirmed + ${h1(t.provisional_h)} provisional`
        : t.confirmed_h == null ? 'none of it is confirmed yet' : t.provisional_h === 0 ? 'all confirmed by Uber' : 'added up over every account' },
      { title: 'Utilization', value: t.utilization_pct == null ? '\u2014' : `${t.utilization_pct}%`, sub: t.utilization_pct == null
        ? (t.confirmed_h == null ? 'no hour of this day is confirmed yet' : 'nobody was online in the confirmed hours') : 'of the confirmed hours were on a trip' },
      { title: 'Every hour, every driver', sub: 'on the full page', value: '\u203a', to: `#online-hours/${day}` },
    ]);
  };

  const ctrl = el('div');
  ctrl.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap';
  const dayIn = el('input'); dayIn.type = 'date'; dayIn.value = day; dayIn.className = 'm-inp';
  const startIn = el('input'); startIn.type = 'time'; startIn.value = start; startIn.className = 'm-inp';
  const lab = (t, node) => {
    const w = el('label');
    w.style.cssText = 'display:flex;gap:6px;align-items:center;flex:1 1 auto;min-width:0';
    w.append(el('span', 'm-cap', esc(t)), node);
    return w;
  };
  ctrl.append(lab('Day', dayField(dayIn)), lab('Start', startIn));
  head.append(ctrl);

  const FILTERS = [
    { id: 'late', label: 'Call list' },
    { id: 'grey', label: 'Not judged' },
    { id: 'all', label: 'Everyone' },
  ];
  seg(head, FILTERS, only, (id) => { only = id; paint(); });

  let d = null;
  let gen = 0;

  const paint = () => {
    if (!d) return;
    body.innerHTML = '';
    const t = d.totals;
    /* Same rule as the desktop tiles: with no readable start time there is no
       verdict, and "Nobody is late" is a claim rather than an absence. The
       phone is the shell where that matters most — this lede is often the only
       line read. */
    const judged = d.expected_start != null;
    const early = beforeStart(d);
    const statement = lede(body, {
      claim: !d.rows.length ? 'No driver with an Uber account on this day' : !judged ? 'Nobody can be judged yet'
        : early ? `It is not ${d.expected_start} yet, so nobody can be late`
        : (t.late
          ? `${t.late} ${t.late === 1 ? 'driver' : 'drivers'} came online after ${d.expected_start}`
          : `Nobody came online after ${d.expected_start}`),
      /* The grey count rides in the lede and not only in the list, because a
         reader who filters to "Call list" and sees three rows must not conclude
         that three is the whole problem when four more were never measured. */
      sub: !judged
        ? (d.start_why || 'No start time is set.')
        : `${fmt(t.on_time || 0)} started on time`
          + (t.unjudged ? ` · ${fmt(t.unjudged)} not judged` : '')
          + ` · ${fmt(t.people || 0)} drivers with an Uber account`,
      tone: !judged || early || !d.rows.length ? null : (t.late ? 'bad' : 'good'),
    });
    callListGlance(body, statement, d, judged);
    /* The same groups as the full page's table, one line each: every driver
       with an Uber account once, so the tiles' three sets of people meet. */
    const groupsCard = () => {
      const { card: gc, body: gb } = card('Every driver, counted once', `${fmt(t.people)} with an Uber account`);
      rows(gb, startGroups(d).map((g) => row({ title: g.g, sub: g.m, value: fmt(g.n), wrap: true })));
      body.append(gc);
      const notes = [
        (t.worked ?? t.drove) > t.drove ? `${fmt((t.worked ?? t.drove) - t.drove)} took bookings on another platform only.` : '',
        judged && t.unjudged_but_worked ? `${fmt(t.unjudged_but_worked)} not judged did take a booking, but after ${d.expected_start}. That does not make them late.` : '',
      ].filter(Boolean).join(' ');
      if (notes) gb.append(el('p', 'm-cap', esc(notes)));
    };

    /* Worst first. The endpoint returns the roster in its own order and the
       desktop table re-sorts on the client; the phone has no column headers to
       sort by, so the order it is given IS the order, and the order a call
       list wants is the person who is furthest behind. Absences sort last
       rather than as zero — the same rule every table in ui.js follows. */
    const worstFirst = (a, b) => (b.minutes_late ?? -Infinity) - (a.minutes_late ?? -Infinity);
    const late = d.rows.filter((r) => r.late === true).sort(worstFirst);
    const grey = d.rows.filter((r) => r.late == null);
    const shown = only === 'late' ? late
      : (only === 'grey' ? grey : [...late, ...d.rows.filter((r) => r.late === false).sort(worstFirst), ...grey]);
    if (!shown.length) {
      /* An empty call list has TWO causes and they are opposite: everybody
         beat the start time, or there is no start time to beat. This read
         "Everyone measured on 2026-09-09 was online by null" — a claim that
         nobody was late, on a day nothing had been judged, with the missing
         time printed as the word null. */
      empty(body, only === 'late' ? (judged && !early ? 'Nobody to call' : 'Nobody to call yet')
        : 'Nothing here',
        only !== 'late' ? 'No driver is in this state on this day.'
          : (!d.rows.length ? 'No driver with an Uber account is on record for this day.'
            : early ? `The call list fills after ${d.expected_start}.`
            : judged ? `Everyone measured on ${dayStr(`${d.day}T12:00:00`)} was online by ${d.expected_start}.`
            /* The lede two inches above already carries start_why in full.
               Repeating it here is the same sentence twice on a 402px screen. */
            : 'Set a start time above, as HH:MM, to see who came online after it.'));
      groupsCard();
      return;
    }

    const { card: c, body: cb } = card(
      only === 'late' ? 'Call list' : (only === 'grey' ? 'Not judged' : 'Everyone'),
      'Tap a row to call. Where there is no time, the reason is shown.');
    excelButton(body, { list: 'late-starts', said: `${dayStr(`${d.day}T12:00:00`)}, expected start ${d.expected_start || 'not set'}`,
      sheets: () => [{ name: only === 'late' ? 'Call list' : only === 'grey' ? 'Not judged' : 'Everyone',
        cols: ['Driver', 'Phone', 'Came online', judged ? `After ${d.expected_start}` : 'After the start', 'First booking', 'Car', 'Own start'].map((label) => ({ label, kind: 'text' })),
        rows: shown.map((r) => [r.name || r.driver_ext_id || '', r.phone || '', onlineWords(r), r.late ? startWords(r) : '', r.worked_first_local || r.first_trip_local || '', r.plate || '', r.own_start ? ownStart(r.own_start, r.own_basis) : '']) }] });
    body.append(c);
    rows(cb, shown.map((r) => {
      const grey = r.late == null;
      const where = r.where?.area || null;
      /* The test here looked for "?" or "unknown" in a sentence that contains
         neither, so a car nobody saw the driver in was printed as theirs. */
      const car = r.plate ? `${r.plate}${probableCar(r) ? ' (probable)' : ''}` : null;
      /* The first booking on ANY channel, as the full page shows: this read
         Uber's own first trip, blank for everybody who worked elsewhere. */
      const first = r.worked_first_local || r.first_trip_local;
      return row({
        title: r.name || r.driver_ext_id || '?',
        name: r.name || '?',
        photo: r.picture_url || null,
        /* Car, place and first trip — the three things the caller is asked
           next. The reason sentence comes last and only when there is one,
           so a normal row stays one line. */
        sub: [r.own_start ? ownStart(r.own_start, r.own_basis) : null, car, where, first ? `first booking ${first}${r.worked_first_local ? ` ${sourceLabel(r.worked_first_platform)}` : ''}` : null]
          .filter(Boolean).join(' · ') || 'nothing else known about this day',
        value: onlineWords(r),
        tone: grey ? null : (r.late ? 'bad' : null),
        note: grey ? null : (r.late ? `${startWords(r)} after ${d.expected_start}` : startWords(r)),
        to: r.phone ? `tel:${dialable(r.phone)}` : null,
      });
    }));
    /* ONE LINE PER DISTINCT STATE, not one line for the list.
       ─────────────────────────────────────────────────────────────────────
       This printed the FIRST grey row's `online_why` under the whole list,
       which on the "Cannot judge" filter meant three drivers in three
       different states — never asked, not in yet, already on — sat above a
       single sentence explaining only the first of them. A reader takes a
       sentence under a list as being about the list. That is the house rule's
       exact failure: not an absent reason but a reason that is not the true
       one, which is worse, because it is believed.

       The word each row carries is the key, so the line and the chip cannot
       drift apart. */
    const reasons = new Map();
    for (const r of shown) {
      if (r.late == null && r.online_why && !reasons.has(r.online_basis)) {
        reasons.set(r.online_basis, r.online_why);
      }
    }
    for (const [basis, why] of reasons) {
      cb.append(el('p', 'm-cap', `${GREY[basis] || basis} — ${why}`));
    }
    /* Somebody with no number cannot be chased from here at all, and that is
       a roster gap the operations team can close — so it is stated, not left
       as a row that quietly does nothing when tapped. */
    const noPhone = shown.filter((r) => !r.phone).length;
    if (noPhone) {
      cb.append(el('p', 'm-cap',
        `${noPhone} of these ${shown.length} ${noPhone === 1 ? 'has' : 'have'} no phone number `
        + 'on file and cannot be called from here.'));
    }
    groupsCard();
  };

  const load = async () => {
    const mine = ++gen;
    body.innerHTML = '';
    skeleton(body, 5);
    try {
      /* q(path, extra) builds `path?<params>` — the query string is ITS job.
         Passing a path that already carried one produced
         `/api/online-time?day=..&start=..?from=..`, so `start` arrived with a
         `?from=` glued to it, failed the HH:MM validation, and the page
         rendered "Against null" and judged nobody. It looked like an empty
         day rather than a broken call, which is the dangerous kind of wrong
         on a page whose job is to produce a call list. */
      d = await q('/api/online-time', { day, start });
    } catch (e) {
      if (mine !== gen || !ctx.alive()) return;
      body.innerHTML = '';
      return failed(body, e);
    }
    if (mine !== gen || !ctx.alive()) return;
    paint();
  };

  dayIn.onchange = () => { day = dayIn.value || dubaiDay(); load(); loadHours(); };
  startIn.onchange = () => {
    start = startIn.value || '06:00';
    try { localStorage.setItem(KEY, start); } catch { /* private window */ }
    load();
  };
  loadHours();
  await load();
}

/* ── Where cars wait (#optimise) ────────────────────────────── */
/* The desktop page's own order, for a phone: the median wait first, then
   WHERE cars stand and WHEN it is worth being online, as two ranked lists.
   Its names are the desktop's (terms.js), its best and weakest hours come off
   the one rule (hourrates.js), and "a month" is gone from the gain: it was
   printed under whatever window was chosen (side stage, 2026-12-25). */
async function optimise(deck, ctx) {
  skeleton(deck, 4);
  const [opt, bal] = await Promise.all([
    q('/api/optimise').catch((e) => ({ error: e.message })),
    q('/api/supply/balance').catch(() => null),
  ]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (opt?.error) { failed(deck, new Error(opt.error)); return; }

  const T = bal?.covered ? bal.totals : null;
  const gain = medianGain(bal?.cells);
  const rated = (bal?.cells || []).filter((c) => n(c.online_h) >= RANK_FLOOR_H && n(c.jobs_per_online_h) != null)
    .sort((a, b) => n(b.jobs_per_online_h) - n(a.jobs_per_online_h));
  const med = opt.median_wait_overall;

  const statement = lede(deck, {
    claim: med != null ? `After a drop-off, a car waits more than ${med} minutes half of the time`
      : 'No area and hour has three waits of up to four hours, so there is no wait to state',
    sub: T && T.idle_pct != null
      ? `On Uber, ${fmt(n(T.idle_pct))}% of online hours were idle: ${fmt(n(T.on_job_h))} of ${fmt(n(T.online_h))} hours went on a trip.`
      : 'No online time was collected for this window, so idle time cannot be told from time off.',
  });

  /* THE REDESIGN: 00 heads the statement, and the tiles are two columns with
     the lead figure across the row — three to a row at 390px gave each figure
     110px, and "+1,234" at a display size does not fit that. */
  stats(deck, [
    { label: OPS.MEDIAN_WAIT, value: med != null ? `${med} min` : '\u2014', sub: `${fmt(opt.handovers)} waits, per car` },
    { label: OPS.CAR_WAIT, value: opt.handovers ? `${fmt(opt.idle_h_between_jobs)} h` : '\u2014', sub: 'gaps up to 4 hours' },
    { label: 'Bookings gained', value: gain.bookings >= 1 ? `+${fmt(Math.round(gain.bookings))}` : '\u2014',
      sub: gain.bookings >= 1 ? 'if weaker hours reached the usual rate'
        : gain.median != null ? 'no hour is below the usual rate' : !bal ? 'the online time did not load' : !T ? 'no online time was collected' : 'no hour has more than five online hours each time' },
  ], false, { hero: true });
  deck.insertBefore(secHead('00', 'At a glance', WINDOW_NOTE()), statement);

  const body = el('div');
  const bar = el('div');
  deck.append(bar, body);
  const at = (r) => `${D3M[r.dow]} ${String(r.h).padStart(2, '0')}:00`;

  const hours = () => {
    body.innerHTML = '';
    if (!rated.length) {
      empty(body, 'No hour has enough online time to rank',
        'Online time has to be collected before an hour can be judged.');
      return;
    }
    const line = (r) => ({
      title: at(r),
      sub: `${fmt(Math.round(n(r.online_h)))} hours online · ${fmt(n(r.jobs))} ${n(r.jobs) === 1 ? 'booking' : 'bookings'}`,
      value: n(r.jobs_per_online_h).toFixed(2),
      note: 'per online hour',
    });
    const c = card('Best hours to be online',
      'Bookings per Online Hour on Uber: a rate, so a quiet hour with two drivers can beat a busy one with twenty.');
    body.append(c.card);
    rows(c.body, rated.slice(0, 12).map(line));
    if (gain.median != null) c.body.append(el('p', 'm-cap', `Half of the hours of the week are below ${gain.median.toFixed(2)}.`));
    const w = card('Weakest hours with drivers online', 'The other end of the same list: hours to move drivers out of.');
    body.append(w.card);
    rows(w.body, [...rated].reverse().slice(0, 6).map(line));
  };

  const places = () => {
    body.innerHTML = '';
    const waits = opt.waits || [];
    if (!waits.length) {
      empty(body, 'No wait to list',
        'An area and hour is listed from its third wait: a drop-off, then the same car\u2019s next request within four hours.');
      return;
    }
    const top = waits.slice(0, 15);
    const c = card('Longest waits, by area and hour', 'Each car followed from a drop-off to its next request.');
    body.append(c.card);
    rows(c.body, top.map((r) => ({
      title: areaName(r.area) + (r.charging_site ? ' \u00b7 near a charger' : ''),
      sub: `${at(r)} · ${fmt(n(r.handovers))} ${n(r.handovers) === 1 ? 'wait' : 'waits'}`,
      value: `${fmt(Math.round(n(r.idle_h)))} h`,
      note: `median ${fmt(n(r.median_wait_min))} min`,
    })));
    const idle = top.reduce((a, r) => a + (n(r.idle_h) || 0), 0);
    c.body.append(el('p', 'm-cap',
      `These ${top.length} hold ${fmt(Math.round(idle))} of the ${fmt(opt.idle_h_between_jobs)} hours waited `
      + `(${Math.round((idle / Math.max(1, n(opt.idle_h_between_jobs))) * 100)}%)`
      + (opt.totals?.waits > top.length ? `, of ${fmt(opt.totals.waits)} areas and hours with a wait.` : '.')));
    if ((opt.charging_sites || []).length) {
      c.body.append(el('p', 'm-cap',
        `Near a charger: ${opt.idle_h_at_charging_sites != null ? `at most ${fmt(opt.idle_h_at_charging_sites)} hours ` : 'some of the hours '}`
        + `${opt.idle_h_charging_pct != null ? `(${opt.idle_h_charging_pct}%) ` : ''}`
        + `followed a drop-off in an area with one (${opt.charging_sites.join(' and ')}). It is matched on the address, `
        + 'so some of that time is charging and not waiting.'
        + ((opt.charging_aliases || []).length
          ? ` ${opt.charging_aliases.map((a) => `${a.site} is written `
            + `${a.written.map((x) => `\u201c${x}\u201d`).join(' and ')}`).join('; ')}.`
          : '')));
    }
    if (opt.empty_arrival_pct != null) {
      c.body.append(el('p', 'm-cap',
        `${opt.empty_arrival_pct}% of bookings with a known area (${fmt(opt.empty_arrivals)} of ${fmt(opt.placed_bookings)}) were more than the cars `
        + 'that had finished a trip there in the hour before.'));
    }
  };

  let tab = 'places';
  seg(bar, [{ id: 'places', label: 'Where' }, { id: 'hours', label: 'When' }], tab, (id) => {
    tab = id;
    (id === 'hours' ? hours : places)();
  });
  places();
}

/* ── below target, and a watch list followed (../lowperf.js) ────────────
   The desktop page's list as cards: grouped by how far below target, each
   person's share of their target, what they are short by, their days off and
   how their own share moved between the last two whole weeks.
   The grid and the written lines stay on the desktop: a fortnight of numbers
   across 390 pixels is the wide table this app exists not to squeeze. What
   travels (2026-10-19): the count of each measured cause at the top, and per
   person the two averages a day — active (a day off as nothing) and driven —
   and the causes they carry, in words. */
const LP_CAUSE = { days_off: 'days off', short_days: 'short days', low_rate: 'low revenue per hour on a trip', late_start: 'late starts', few_trips: 'few trips', abandons: 'driver cancellations after accepting' };
/* Their OWN change first, the arrow on it (lowperf.js trendCell). */
const lpMove = (t) => (!t?.verdict ? (/provisional/.test(t?.why || '') ? 'last week provisional' : 'too few days to judge')
  : `${{ improving: '▲ ', slipping: '▼ ', steady: '' }[t.verdict]}${lpPts(t.change)} last week`);
const lpPct = (v) => (v == null ? '—' : `${fmt(v, 1)}%`);
async function lowPerformers(deck, ctx) {
  const r = parseParam(ctx.param === 'month' ? null : ctx.param, ctx.sub);
  const top = el('div');
  deck.append(top);
  chips(top, [{ id: 'hide', label: 'Hide hotel-only' }, { id: 'mostly', label: 'Hide mostly hotel' }, { id: 'show', label: 'Everyone' }],
    r.hotel, (h) => { location.hash = pageHref({ ...r, hotel: h }); });
  const list = el('div');
  deck.append(list);
  skeleton(list, 5);
  const [v, lists] = await Promise.all([api(listUrl(r)).catch((e) => ({ _err: e })), api('/api/lowperf/watch').catch(() => ({ lists: [] }))]);
  if (!ctx.alive()) return;
  list.innerHTML = '';
  if (v._err) { failed(list, v._err); return; }
  if (v.why) { empty(list, 'Nothing to judge yet', v.why); return; }
  const rowsIn = v.rows || [];
  const span = lpSpan(v.from, v.to);
  lede(list, { claim: `${fmt(rowsIn.length)} of ${fmt(v.totals.population)} drivers are below their Gross Revenue target`,
    sub: `${span} · ${HOTEL_WORD[v.hotel]} · on-target drivers at ${lpPct(v.yardstick?.rest?.pct)}`, tone: rowsIn.length ? 'critical' : null });
  const band = (k) => rowsIn.filter((x) => x.band === k);
  stats(list, [
    { label: 'Under half', value: fmt(band('lt50').length) },
    { label: 'Half to 80%', value: fmt(band('lt80').length) },
    { label: '80% or more', value: fmt(band('lt100').length) },
  ], true);
  const causes = (v.cause_rules || []).filter((c) => v.totals.causes?.[c.key]);
  if (causes.length) {
    const c = card('Why below target', `against the median of the ${fmt(v.medians?.people ?? 0)} on-target drivers`);
    rows(c.body, causes.map((x) => row({ title: x.label, sub: x.rule, value: fmt(v.totals.causes[x.key]) })));
    list.append(c.card);
  }
  for (const [k, title] of [['lt50', 'Under half of target'], ['lt80', 'Half to 80% of target'], ['lt100', '80% of target or more']]) {
    const b = band(k);
    if (!b.length) continue;
    const c = card(title, `${fmt(b.length)} ${b.length === 1 ? 'driver' : 'drivers'}`);
    rows(c.body, b.map((x) => under(row({ title: x.name || '(withheld)',
      sub: `${lpPct(x.gross_pct)} of target${x.own_target ? ' set for this driver' : ''}${x.days_off ? ` · ${fmt(x.days_off)} ${x.days_off === 1 ? 'day' : 'days'} off` : ''} · ${lpMove(x.trend)}`
        + `${x.avg_active != null ? ` · ${money(x.avg_active)} per day available${x.avg_driven != null ? `, ${money(x.avg_driven)} per day worked` : ''}` : ''}`
        + `${Object.values(x.causes || {}).some(Boolean) ? ` · ${Object.keys(x.causes).filter((k2) => x.causes[k2]).map((k2) => LP_CAUSE[k2] || k2).join(', ')}` : ''}`,
      value: x.gross_short ? `▼ ${money(x.gross_short)}` : '—', tone: 'critical', to: x.driver_ext_id ? href('driver', x.driver_ext_id) : undefined }), reach({ account: x.driver_ext_id || (x.ids || [])[0] || null, name: x.name || '', about: 'target' }))));
    list.append(c.card);
  }
  if (v.left_out?.length) list.append(el('p', 'm-cap', `Not counted: ${v.left_out.map((d) => d.label).join(', ')} — a day is judged once every platform has delivered it and its fares are in.`));
  const ls = (lists?.lists || []);
  if (ls.length) {
    const c = card('Watch lists', 'saved on a day, followed from then on');
    rows(c.body, ls.map((l) => row({ title: l.name, sub: `saved ${lpDay(l.saved_day)} · ${fmt(l.members)} people`, value: '›', to: href('watchlist', String(l.id)) })));
    list.append(c.card);
  }
}
async function watchList(deck, ctx) {
  if (!ctx.param) { location.hash = href('low-performers'); return; }
  skeleton(deck, 4);
  const w = await api(watchUrl(ctx.param, parseSpans(ctx.sub))).catch((e) => ({ _err: e }));
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  if (w._err) { failed(deck, w._err); return; }
  const ch = (x) => (x == null ? '' : ` (${x >= 0 ? '+' : '−'}${fmt(Math.abs(x), 1)} points)`);
  lede(deck, { claim: w.watch.name, sub: `saved ${lpDay(w.watch.saved_day)} · ${w.rows.length} people · the list ${lpPct(w.list.a.pct)} → ${lpPct(w.list.b.pct)}${ch(w.list.change)}, everyone else ${lpPct(w.rest.a.pct)} → ${lpPct(w.rest.b.pct)}` });
  stats(deck, [
    { label: 'Up 10 points or more', value: fmt(w.moves.improving) },
    { label: 'Steady', value: fmt(w.moves.steady) },
    { label: 'Down 10 points or more', value: fmt(w.moves.slipping) },
  ], true);
  const c = card(`${w.a.label} → ${w.b.label}`, 'each driver’s own % of target');
  rows(c.body, w.rows.map((x) => row({ title: x.name || '(withheld)', sub: `${lpPct(x.a.pct)} → ${lpPct(x.b.pct)}`,
    value: x.move?.verdict ? `${{ improving: '▲ ', slipping: '▼ ', steady: '' }[x.move.verdict]}${lpPts(x.move.change)}` : '—', tone: x.move?.verdict === 'slipping' ? 'critical' : null,
    to: x.driver_ext_id ? href('driver', x.driver_ext_id) : undefined })));
  deck.append(c.card);
  if (w.missing.length) deck.append(el('p', 'm-cap', `${w.missing.length} saved ${w.missing.length === 1 ? 'person was' : 'people were'} not found on any day shown.`));
}

/* THE PHONE'S OWN SCREENS. Every other page of the menu is the desktop's own
   module in the one frame (./frame.js), so this table is only what a phone does
   differently: a screen a thumb reads faster than the page it stands for.
   `target`, `drivers` and `vehicles` are the menu's addresses for Today,
   Drivers and Cars. Until 2026-12-25 #overview, #finance, #unit, #settlement and
   #revenue also opened Money or Today: five menu entries that drew a page the
   reader had not asked for. Each opens its own page now. */
export const SCREENS = {
  today, target: today, money: moneyScreen, people, drivers: people, fleet, vehicles: fleet, driver, vehicle, more,
  live, safety, unauthorized, sources, corporate, analyst, credentials, optimise, trips: tripsScreen,
  'online-time': onlineTime, payouts, 'low-performers': lowPerformers, watchlist: watchList,
  deposits, charging,
};
/** The screen an address opens: the phone's own, or the desktop page in the
    frame. A driver's and a car's TABS (#driver/x/money) are desktop pages, and
    so is #target/hours: the desktop's Today, with every hour of the day, and
    #charging/all: the desktop's month of charging, car by car; #live/map and
    #live/day are the map and one car's day. */
export const screenFor = (view, sub, param) => (SCREENS[view] && !(sub && (view === 'driver' || view === 'vehicle'))
  && !(view === 'target' && param === 'hours') && !(view === 'charging' && param === 'all')
  && !(view === 'live' && (param === 'map' || param === 'day')) ? SCREENS[view] : null);

/* ── cash handed in ─────────────────────────────────────────────────────
   ═══════════════════════════════════════════════════════════════════════════
   THE ONE SCREEN IN THIS APP THAT WRITES. Everything else here answers a
   question; this records an event, and it is on the phone because that is
   where the event happens — a supervisor takes notes from a driver at the car,
   in a basement car park, one-handed.

   So the order is the order of the handover and not the order of the data
   model: who it came from, how much, a photograph, save. The supervisor names
   themselves once and it sticks, because somebody working through five drivers
   should not re-pick it five times — and re-picking per entry is how an audit
   column fills with whoever was last in the list.

   ── WHY IT IS NOT THE DESKTOP FORM NARROWED ──────────────────────────────
   The desktop screen is a worklist with a form beside it: who is carrying the
   most, what is already recorded, and the next receipt off the pile. Here
   there is no pile. There is one driver in front of you, and the only list
   that matters is the one you are searching to find them. Same rules, from
   ../deposit_core.js; different question.

   ── AND THE CAMERA IS IN THE FLOW, NOT BESIDE IT ─────────────────────────
   `capture="environment"` opens the rear camera directly rather than a file
   picker. The compressor then runs on this device: api/server.js is a 512MB
   instance serving every page in the product, and decoding a twelve-megapixel
   image there to resize it is how it dies. It also means the bytes crossing a
   car-park connection are the compressed ones, which is the difference between
   a save that completes and one that times out with the cash already handed
   over. */
let PHONE_SUP = null;

/* THE LIST FIRST, THEN THE FORM (the audit of 2026-12-24, phone-deposits 26–32).
   The drivers to collect from stood under the form, so the first thing done
   was to scroll past every field; their rows ran together as one paragraph
   ("Driver A AED 9,568.99 · since 12-01Driver B …"); and one act had three
   names. The rules are ../deposit_core.js's, the desktop's own, and so is the
   answer to "how much does he hold" (/api/money/cash-held, the answer Record ›
   Cash hand-in prints).

   THREE THINGS THE FORM COULD NOT DO, now the desktop's too:
     a second, separate hand-in of the same amount on the same day (the server
       refuses it until somebody says so, and this screen had no way to say so);
     a dropped connection: the words say what is known, every field stays, and
       the same entry sent again is written once (../data.js);
     a day other than today: the cash taken last night, recorded this morning. */
const COLLECT_OVER = 99, COLLECT_FIRST = 8;
async function deposits(deck, ctx) {
  skeleton(deck, 3);
  /* THE ROSTER, not the people who already carry a balance: exposure reads
     `driver`, which is empty until somebody records an entry, so this search
     found nobody on a fresh ledger. */
  let [d, held] = await Promise.all([loadPeople(), api('/api/money/cash-held').catch((e) => ({ _err: e }))]);
  if (!ctx.alive()) return;
  deck.innerHTML = '';
  /* What Operations took and Accounts has not answered, first, as on the desk:
     the same panel (../cashtaken.js), which draws nothing while nothing waits. */
  const waits = el('div', 'm-page ct-phone'); deck.append(waits);
  import('../cashtaken.js').then(({ takenPanel }) => { if (ctx.alive()) takenPanel(waits, { done: async () => { const now = await api('/api/money/cash-held', { method: 'GET' }).catch(() => null); if (now && ctx.alive()) { held = now; drawCollect(); } } }); })
    .catch((e) => { if (ctx.alive()) waits.append(el('p', 'm-cap', esc(`Cash taken by Operations could not be opened: ${e.message}`))); });
  const people3 = d.ok ? (d.people || []).filter((p) => p.name) : [];
  const holds = () => new Map((held.people || []).map((x) => [String(x.person_id), x]));
  /* Each state line carries a TONE, drawn as ruling 1's dot: warn (hollow), the
     form is not finished or nothing is recorded yet; crit (solid), the server
     refused it or no answer came, with the cash already in hand; ok (good), the
     server's own word that it holds it. The words stay ink either way. */
  const tone = (node, t) => { if (t) node.dataset.tone = t; else delete node.dataset.tone; };

  /* ── who to collect from ── */
  const collectCard = card('Cash to collect', null);
  collectCard.card.classList.add('m-collectcard');
  let every = false;
  const drawCollect = () => {
    const c = collectCard.body; c.innerHTML = '';
    if (held._err) {
      c.append(el('p', 'm-cap', esc(held._err.name === 'WithheldError' ? 'Who holds cash is not shown to your role. The form below still works.'
        : 'Who holds cash could not be read just now. The form below still works.')));
      return;
    }
    const due = (held.people || []).filter((x) => x.with_driver > COLLECT_OVER)
      .sort((a, b) => (b.days_held ?? -1) - (a.days_held ?? -1) || b.with_driver - a.with_driver);
    c.append(el('p', 'm-cap', esc(held.value > 0
      ? `Drivers hold ${held.at_most ? 'at most ' : ''}${money(held.value)}, ${dayStr(`${held.from}T12:00:00`)} to ${dayStr(`${held.to}T12:00:00`)}. ${due.length ? `These ${fmt(due.length)} hold over AED ${COLLECT_OVER} each, the longest first. Tap one to fill in the form.` : `Nobody holds over AED ${COLLECT_OVER}.`}`
      : 'No driver holds cash from the last 30 days.')));
    c.lastChild.dataset.fx = 'keep';
    const box = el('div', 'm-rows');
    for (const x of every ? due : due.slice(0, COLLECT_FIRST)) {
      /* A row, drawn as every other row on the phone, and a button: it fills
         in the form below instead of opening a page. */
      const r = row({ title: x.name || 'Name not on file', value: money(x.with_driver),
        sub: [x.oldest_open_day ? `since ${dayStr(`${x.oldest_open_day}T12:00:00`)}` : null, x.days_held != null ? countOfDays(x.days_held) : null, takenWords(x.taken)].filter(Boolean).join(' \u00b7 '),
        note: 'at most' });
      if (!held.at_most) r.querySelector('.v span')?.remove();
      const b = el('button', `${r.className} go m-collect`, r.innerHTML);
      b.type = 'button';
      b.append(el('span', 'chev', '\u203a'));
      b.onclick = () => pick(x.person_id, x.with_driver, x.name);
      box.append(b);
    }
    c.append(box);
    if (!every && due.length > COLLECT_FIRST) {
      const more = el('button', 'm-btn', `Show all ${fmt(due.length)}`);
      more.type = 'button'; more.onclick = () => { every = true; drawCollect(); };
      c.append(more);
    }
  };
  drawCollect();
  deck.append(collectCard.card);
  if (!d.ok) { failed(deck, new Error(d.error)); return; }

  const form = el('div', 'm-form');
  deck.append(form);

  /* ── who is taking it, once ─────────────────────────────────────────── */
  if (defaultRecorder()) PHONE_SUP = defaultRecorder();
  const whoCard = card('Taken by', defaultRecorder() ? 'You are signed in, so it is recorded as you' : 'Who is taking the cash');
  const supChips = chips(whoCard.body,
    recorders().map((x) => ({ id: x, label: recorderLabel(x) })),
    PHONE_SUP, (id) => {
      PHONE_SUP = id;
      [...whoCard.body.querySelectorAll('.m-chip')].forEach((c) => c.classList.toggle('on',
        c.textContent.toLowerCase() === String(recorderLabel(id)).toLowerCase()));
      say('');
    });
  /* Marks these as controls rather than filters — see m.css. */
  supChips.classList.add('m-supervisors');

  /* ── who it came from ───────────────────────────────────────────────── */
  const fromCard = card('Driver', 'Pick him from the list');
  let chosen = null;
  const hits = el('div', 'm-picklist');
  const chosenLine = el('div', 'm-picked');
  chosenLine.style.display = 'none';
  const input = search(fromCard.body, 'Search a driver\u2026', (term) => {
    hits.innerHTML = '';
    if (!term || term.length < 2) return;
    const t = term.toLowerCase();
    /* SEARCHED BY NAME, CHOSEN BY ROW: two people can share a name, so the
       button carries the person, and the line says which account it is. */
    const found = people3.filter((p) => p.name.toLowerCase().includes(t));
    found.slice(0, 8).forEach((p) => {
      const twin = found.some((y) => y !== p && y.name === p.name);
      const b = el('button', 'm-pick', esc(p.name)
        + (p.on_the_ledger ? '' : ' <span class="m-pickhint">first entry</span>')
        + (p.ext_id && twin ? ` <span class="m-pickhint">${esc(sourceLabel(p.platform))} ${esc(p.ext_id)}</span>` : ''));
      b.type = 'button';
      b.onclick = () => choose(p);
      hits.append(b);
    });
    if (!hits.children.length) hits.append(el('div', 'm-fieldnote', 'Nobody matches that. Try part of a name.'));
  });
  const holdsLine = (p) => {
    const x = p?.person_id == null ? null : holds().get(String(p.person_id));
    if (held._err) return 'What he holds could not be read just now.';
    return x && x.with_driver > 0 ? `He holds ${held.at_most ? 'at most ' : ''}${money(x.with_driver)}, since ${dayStr(`${x.oldest_open_day}T12:00:00`)}.${x.taken ? ` ${takenWords(x.taken)}.` : ''}`
      : 'No cash fares from the last 30 days are in his hands.';
  };
  function choose(p) {
    chosen = p;
    hits.innerHTML = ''; input.value = '';
    chosenLine.style.display = '';
    chosenLine.innerHTML = `<strong>${esc(p.name)}</strong><span>${esc(holdsLine(p))}</span>${p.accounts > 1 ? `<span>One hand-in covers his ${fmt(p.accounts)} platform accounts.</span>` : ''}${p.on_the_ledger ? '' : '<span>This is the first entry for this driver.</span>'}`;
    say('');
  }
  /** A row of the list, or the address's own driver: him, and what he holds. */
  function pick(personId, amount, name = null) {
    const p = people3.find((y) => String(y.person_id) === String(personId))
      || (name ? { person_id: Number(personId), name, accounts: null, on_the_ledger: true } : null);
    if (!p) { hits.innerHTML = ''; hits.append(el('div', 'm-fieldnote bad', 'The driver in this link is not on the list. Search his name.')); return; }
    choose(p);
    if (Number(amount) > 0) { amt.value = Number(amount).toFixed(2); amt.oninput(); }
    form.scrollIntoView?.({ block: 'start' });
  }
  fromCard.body.append(hits, chosenLine);

  /* ── how much ───────────────────────────────────────────────────────── */
  const amtCard = card('Amount (AED)', null);
  const amt = el('input', 'm-amount');
  amt.type = 'text'; amt.inputMode = 'decimal'; amt.placeholder = 'Type the amount'; amt.setAttribute('aria-label', 'Amount in AED');
  const amtEcho = el('div', 'm-fieldnote');
  amt.oninput = () => {
    const v = parseAmount(amt.value);
    amtEcho.textContent = v == null
      ? (amt.value.trim() ? 'Digits, and at most two decimals.' : '')
      : aed(v);
    amtEcho.classList.toggle('bad', v == null && !!amt.value.trim());
    tone(amtEcho, v == null && amt.value.trim() ? 'warn' : '');
    say('');
  };
  amtCard.body.append(amt, amtEcho);

  /* ── the proof ──────────────────────────────────────────────────────── */
  const picCard = card('Receipt photo', 'Made smaller on this phone before it is sent');
  const pic = el('input', 'm-file');
  pic.type = 'file'; pic.accept = 'image/*'; pic.setAttribute('capture', 'environment'); pic.setAttribute('aria-label', 'Receipt photo');
  const picNote = el('div', 'm-fieldnote');
  const prev = el('img', 'm-shot'); prev.style.display = 'none'; prev.alt = 'The receipt you photographed';
  /* `turn`: an answer to what the form held before is dropped, and does not open Save. */
  let shot = null; let turn = 0; const kept = keepOne((b) => putReceipt(b, PHONE_SUP));
  pic.onchange = async () => {
    shot = null; kept.touch(); prev.style.display = 'none'; say('');
    const f = pic.files && pic.files[0];
    tone(picNote, '');
    if (!f) { picNote.textContent = ''; return; }
    picNote.textContent = 'Compressing\u2026'; picNote.classList.remove('bad');
    const out = await compress(f); if (f !== pic.files?.[0]) return;
    if (out.error) {
      picNote.textContent = out.error; picNote.classList.add('bad'); tone(picNote, 'warn'); return;
    }
    shot = out;
    const kb = (v) => `${Math.round(v / 1024)}KB`;
    picNote.textContent = `${kb(out.from)} \u2192 ${kb(out.bytes)}`;
    prev.src = URL.createObjectURL(out.blob); prev.style.display = '';
  };
  picCard.body.append(pic, picNote, prev);

  /* ── the day, the note, and the save ────────────────────────────────── */
  const endCard = card('Date and note', null);
  const day = el('input', 'm-noteinput');
  day.type = 'date'; day.value = dubaiDay(); day.max = day.value; day.setAttribute('aria-label', 'Day the cash was handed over');
  const noteIn = el('input', 'm-noteinput');
  noteIn.type = 'text'; noteIn.placeholder = 'For example: cash from 20 to 24 December'; noteIn.setAttribute('aria-label', 'Note');
  noteIn.oninput = () => say('');
  day.oninput = () => say('');
  const state1 = el('div', 'm-fieldnote'); state1.setAttribute('role', 'status');
  const sentence = el('div', 'm-sentence'); sentence.style.display = 'none';
  const twice = el('label', 'm-twice'); twice.hidden = true;
  const twiceBox = el('input'); twiceBox.type = 'checkbox';
  twice.append(twiceBox, document.createTextNode(' This is a second, separate hand-in'));
  twiceBox.onchange = () => { save.disabled = true; };
  const check = el('button', 'm-btn', 'Preview');
  const save = el('button', 'm-btn primary', 'Save hand-in');
  check.type = 'button'; save.type = 'button'; save.disabled = true;
  endCard.body.append(dayField(day), noteIn, state1, sentence, twice, check, save);
  form.append(whoCard.card, fromCard.card, amtCard.card, picCard.card, endCard.card);

  /* `crit` is the server's refusal, or an answer that never came, rather than a
     field this form found missing — see the tones above. */
  function say(text, bad = false, crit = false) {
    state1.textContent = text;
    state1.classList.toggle('bad', bad);
    tone(state1, bad ? (crit ? 'crit' : 'warn') : '');
    if (!text) { turn += 1; sentence.style.display = 'none'; save.disabled = true; twice.hidden = true; twiceBox.checked = false; }
  }
  const missing = () => {
    if (!PHONE_SUP) return 'Say who is recording this.';
    if (!chosen) return 'Pick the driver it came from.';
    if (parseAmount(amt.value) == null) return 'Enter the amount handed in.';
    if (!shot) return 'Take a photograph of the receipt.';
    if (noteIn.value.trim().length < 3) return 'Write a note.';
    return null;
  };
  const payload = () => ({
    /* By id where there is one, by account where there is not — the server
       resolves the second inside the same transaction as the entry. */
    ...personRef(chosen), person_name: chosen.name,
    type_code: 'cash_deposit', amount: parseAmount(amt.value), settles_via: 'cash',
    effective_on: day.value || dubaiDay(), entered_by: PHONE_SUP,
    note: noteIn.value.trim(), receipt_sha: kept.sha,
    ...(twiceBox.checked ? { allow_duplicate: true } : {}),
  });
  /* What he holds once this is saved: the figure of the list above less what
     is typed, and "at most" stays with it. More than he is known to hold is
     said and not refused: a hand-in can cover cash from before the list. */
  const afterThis = () => {
    const x = chosen?.person_id == null || held._err ? null : holds().get(String(chosen.person_id));
    if (!x || !(x.with_driver > 0)) return '';
    const left = Math.round((x.with_driver - parseAmount(amt.value)) * 100) / 100;
    return left >= 0 ? ` After it he holds ${held.at_most ? 'at most ' : ''}${money(left)}.` : ` It is ${money(-left)} more than the cash we know he holds.`;
  };
  const refused = (out) => {
    sentence.style.display = 'none';
    if (!out.duplicate) { say(out.error, true, true); return; }
    const u = out.duplicate;
    /* Operations took it and Accounts has not answered: the server's own sentence. */
    if (u.waits) say(out.error, true);
    else say(`${chosen?.name || 'This driver'} already has this hand-in: ${aed(u.amount)} on ${dayStr(`${u.on}T12:00:00`)}, saved by ${recorderLabel(String(u.entered_by))}.`, true);
    twice.hidden = false;
  };
  const paper = el('div', 'm-paper'); state1.after(paper);
  let busy = false;
  const alone = (fn) => async () => { if (busy) return; busy = true; try { await fn(); } finally { busy = false; } };

  check.onclick = alone(async () => {
    const bad = missing();
    if (bad) { say(bad, true); return; }
    const second = twiceBox.checked;
    state1.textContent = 'Checking\u2026'; state1.classList.remove('bad'); tone(state1, '');
    const mine = turn;
    try { await kept.send(() => shot?.blob); } catch (e) { if (mine === turn) say(e.message, true, true); return; }
    if (mine !== turn) return;
    const out = await submitEntry(payload()); if (mine !== turn) return;
    if (out.error) { refused(out); return; }
    twice.hidden = !second;
    /* THE SERVER'S SENTENCE, verbatim: api/ledger_routes.js writes it so this
       screen and the desktop form cannot describe one entry differently. */
    sentence.textContent = out.sentence;
    sentence.style.display = '';
    state1.textContent = `Nothing is recorded yet.${afterThis()}`;
    state1.classList.remove('bad');
    tone(state1, 'warn');
    save.disabled = false;
  });

  save.onclick = alone(async () => {
    save.disabled = true;
    state1.textContent = 'Saving\u2026'; tone(state1, '');
    const out = await submitEntry(payload(), { commit: true });
    if (out.error) {
      /* No answer: everything stays and the button works again. A refusal that
         names an entry already there keeps it off until the box is ticked. */
      if (out.duplicate) refused(out); else { state1.textContent = out.error; state1.classList.add('bad'); tone(state1, 'crit'); save.disabled = false; }
      return;
    }
    sentence.textContent = out.sentence;
    sentence.style.display = '';
    /* The receipt's own number, and the paper the desk can print of it
       (../cash_receipt.js). */
    const no = out.entry?.receipt_no; state1.textContent = no == null ? 'Recorded.' : `Recorded. Receipt ${no}.`; paper.innerHTML = '';
    if (no != null) { const a = el('a', 'm-btn', `Open receipt ${esc(String(no))}`); a.href = href('cash-day', 'receipt', out.entry.id); paper.append(a); }
    state1.classList.remove('bad');
    tone(state1, 'ok');
    amt.value = ''; amtEcho.textContent = ''; noteIn.value = '';
    pic.value = ''; picNote.textContent = ''; prev.style.display = 'none';
    shot = null; kept.touch(); chosen = null; twice.hidden = true; twiceBox.checked = false;
    chosenLine.style.display = 'none';
    /* The list says what is still to collect, this one taken off it. */
    const now = await api('/api/money/cash-held', { method: 'GET' }).catch(() => null);
    if (now && ctx.alive()) { held = now; drawCollect(); }
  });

  /* Opened from a driver's card or from Where the money is: him, and the
     amount he holds, as the desktop form opens. */
  const from = personIdOf(ctx.param);
  if (from != null) pick(from, Number(ctx.sub) || null, holds().get(String(from))?.name || null);

  /* The desktop page's own two: every hand-in of the day on one list, and the
     card payments that wait for a name (../card_review.js). */
  if (canOpenView('cash-day')) { const b = el('div', 'm-rows'); b.append(row({ title: 'Cash of one day', sub: 'many drivers at once, with one picture', to: href('cash-day') })); deck.append(b); }
  const cards = card('Card payments with no driver', 'Until somebody says whose they are, a driver seems to hold cash that the card has paid.'); cards.card.dataset.panel = 'cards-no-driver'; cards.body.classList.add('m-page'); deck.append(cards.card);
  try { const { cardReview } = await import('../card_review.js'); if (ctx.alive()) await cardReview(cards.body); } catch (e) { if (ctx.alive()) cards.body.append(el('p', 'm-cap', esc(`The list could not be opened: ${e.message}`))); }
}

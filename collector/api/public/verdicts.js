/* What each page CONCLUDES, separated from how it says it.
   ─────────────────────────────────────────────────────────────────────────
   The first verdict written into a page read `r.value` for a channel's share,
   where /api/mix returns `n`. Every load computed a 0% leader, every load fell
   through to the branch that restates the totals, and the page looked fine:
   a sentence appeared, it was true, and it was the wrong one. A verdict that
   cannot be wrong because it never says anything is worse than no verdict, and
   nothing in a rendered page distinguishes the two.

   So the DECISION lives here as a pure function over the endpoint payloads,
   returning raw numbers and a branch name. The page formats it. That makes the
   branch a thing a test can assert against the same fixtures the mock API
   serves — which is where the field-name bug would have been caught. */

import { dubaiDay } from './tz.js';

/** Which field a mix row carries its count in. The endpoints are not uniform:
 *  /api/mix says `n`, some rollups say `value`, some say `trips`. */
export const shareOf = (r) => +(r?.n ?? r?.value ?? r?.trips ?? 0) || 0;

/**
 * Fleet activity. Ranked by what a reader must not miss, not by a fixed
 * sentence: a hole in the record makes every rate computed across it wrong, so
 * it outranks any figure those rates produce — including a bad one.
 * @returns {{branch, tone, perDay, days, uncollected, partial, leadPct, lead, others}}
 */
export function fleetVerdict({ kpis = {}, daily = [], byPlatform = [] } = {}) {
  /* A ROW is not a day once the series can be bucketed.
     ─────────────────────────────────────────────────────────────────────────
     This counted rows, which was the same thing while the series was always
     daily. At a week grain a ninety-day window arrives as five rows, and the
     page then read "2,043 bookings over 5 days" and divided by five to get a
     daily rate — a figure seven times too large, printed as a headline, with
     nothing on screen to suggest it was wrong.

     A bucketed row carries `days`; a daily row does not and is worth one. */
  const daysIn = (d) => (Number.isFinite(+d?.days) ? +d.days : 1);
  const days = daily.reduce((a, d) => a + daysIn(d), 0);
  /* THE DAILY AVERAGE is over complete days that were collected: not today,
     not a bucket the window clips, not a day nobody filed. #overview printed
     764 (with the unfinished day in it) and 772.6 (without) on one screen. */
  const today = dubaiDay();
  const whole = daily.filter((d) => !d.uncollected && Number.isFinite(+d.trips) && String(d.d ?? '').slice(0, 10) !== today
    && !(d.partial === true && +d.days > 0 && +d.days < +d.of_days));
  const wholeDays = whole.reduce((a, d) => a + daysIn(d), 0);
  const perDay = wholeDays ? Math.round(whole.reduce((a, d) => a + (+d.trips || 0), 0) / wholeDays)
    : days ? Math.round((+kpis.trips || 0) / days) : 0;
  /* Also days rather than rows: a week bucket carrying `uncollected_days: 2`
     is two lost days, and counting it as one understates the hole — which is
     the one number on this verdict that exists to be alarming. */
  const lost = (d) => (Number.isFinite(+d?.uncollected_days) ? +d.uncollected_days : (d?.uncollected ? 1 : 0));
  const uncollected = daily.reduce((a, d) => a + lost(d), 0);
  const partial = daily.filter((d) => !d.uncollected && (+d.sources_silent || 0) > 0)
    .reduce((a, d) => a + daysIn(d), 0);

  const charted = byPlatform.reduce((a, r) => a + shareOf(r), 0);
  const lead = [...byPlatform].sort((a, b) => shareOf(b) - shareOf(a))[0] || null;
  const leadPct = lead && charted ? Math.round((shareOf(lead) / charted) * 100) : 0;
  /* A second channel worth the name carries at least a tenth of the work.
     Below that the fleet has one channel and some rounding. */
  const others = byPlatform.filter((r) => r !== lead && shareOf(r) >= charted * 0.1).length;

  const cancel = kpis.cancel_pct == null ? null : +kpis.cancel_pct;
  const branch = uncollected ? 'gap'
    : (cancel != null && cancel >= 15) ? 'cancellations'
      : leadPct >= 80 ? 'single-channel'
        : others ? 'multi-channel' : 'plain';
  const tone = branch === 'gap' ? 'bad' : branch === 'cancellations' ? 'warn' : null;

  return { branch, tone, days, perDay, wholeDays, uncollected, partial, lead, leadPct, others, charted };
}

/**
 * The drivers directory. The question an operator opens it with is "who is on
 * the books and not earning", which was previously reachable only by scrolling
 * past everyone who is.
 */
export function driversVerdict({ rows = [], expired = [], idle = [], never = [], notFilled = [] } = {}) {
  const total = rows.length;
  const notEarning = idle.length + never.length;
  const idlePct = total ? Math.round((notEarning / total) * 100) : 0;
  const blocked = rows.filter((r) => /suspend|deact|block|reject/i.test(r.platform_state || '')).length;
  const branch = expired.length ? 'expired' : idlePct >= 50 ? 'idle' : 'working';
  return {
    branch,
    tone: branch === 'expired' ? 'bad' : branch === 'idle' ? 'warn' : null,
    total, notEarning, idlePct, blocked,
    expired: expired.length, idle: idle.length, never: never.length, notFilled: notFilled.length,
    active: total - notEarning,
  };
}

/**
 * Revenue by channel. Two different silences, which the first draft conflated
 * and shipped: there is no `accounted` field on a platform row, so testing it
 * was true for every channel and the page announced "Uber and Hotel and Yango
 * report work and no money" over a window in which all three reported money.
 *
 *   dark        bookings and no money ANYWHERE — nothing this product reports
 *               about revenue includes that work
 *   payoutOnly  money exists but never on the trip. This is Uber here, and it
 *               is the single fact that makes every per-booking rate in the
 *               product read low if you do not know it.
 */
export const platformMoney = (r) => (+r?.fares || 0) + (+r?.payouts || 0) + (+r?.statement_net || 0);

export function revenueVerdict({ platforms = [], totals = {} } = {}) {
  const live = platforms.filter((r) => (+r.bookings || 0) > 0);
  const dark = live.filter((r) => !platformMoney(r));
  const payoutOnly = live.filter((r) => platformMoney(r) && !(+r.fares));
  const lead = [...live].sort((a, b) => (+b.bookings || 0) - (+a.bookings || 0))[0] || null;
  const bookings = +totals.bookings || live.reduce((a, r) => a + (+r.bookings || 0), 0);
  const leadPct = lead && bookings ? Math.round((lead.bookings / bookings) * 100) : 0;
  const branch = dark.length ? 'dark' : payoutOnly.length ? 'payout-only' : 'priced';
  return {
    branch,
    tone: branch === 'dark' ? 'bad' : branch === 'payout-only' ? 'warn' : null,
    live, dark, payoutOnly, lead, leadPct, bookings,
    darkBookings: dark.reduce((a, r) => a + (+r.bookings || 0), 0),
    payoutOnlyBookings: payoutOnly.reduce((a, r) => a + (+r.bookings || 0), 0),
  };
}

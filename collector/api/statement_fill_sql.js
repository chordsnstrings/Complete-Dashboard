/* THE DAY'S OWN MONEY, WHEN THE WEEK'S STATEMENT HAS NOT ARRIVED YET.
   ──────────────────────────────────────────────────────────────────────────
   Uber files this fleet WEEKLY. src/rollup.js:916 divides each statement by
   the days it covers — `p.net / p.days` across
   generate_series(period_start, period_end) — so every Uber day on every page
   is a seventh of a week, and `period_days` is carried beside it so a reader
   knows. That is correct and honest for a week that has CLOSED.

   For a week still running it is neither, and the failure is severe. Measured
   on production 2026-09-10, with the week 7–13 Sept still open:

     31 Aug – 6 Sept (closed)   AED 25,768.69 a day
     7 – 13 Sept     (open)     AED  4,444.39 a day

   an 83% collapse — drawn as six tall bars and then a cliff, on the panel
   whose subject is the money. The fleet's work did not move at all: 675, 787
   and 763 bookings on the 7th, 8th and 9th against 665–820 the week before.
   Two errors compound to produce it. The numerator is whatever Uber has
   settled so far, which lags; and the denominator is the whole seven days,
   three of which have not happened — so the money that HAS been earned is
   spread across days with no work in them.

   ── What we already hold, and it is better ────────────────────────────────
   Uber's per-trip fare is on `trip.price` at Dubai-day grain, for 88–92% of
   bookings (the rest are cancellations, which correctly carry no fare), and
   that gross is the statement's own `fare` line — docs/COVERAGE.md:145 holds
   6/6 fully-priced driver-weeks equal to it to the cent. The statement's net
   is that gross less Uber's commission, and the commission is a CONSTANT this
   fleet can measure rather than a number anyone has to assume.

   Measured over ten closed weeks, 29 June to 6 September 2026:

     net / gross per week   0.7372 0.7458 0.7459 0.7481 0.7484
                            0.7496 0.7497 0.7500 0.7526 0.7449

   a spread of ±1% around 0.7468. And the method was BACKTESTED rather than
   asserted: predicting each closed week's filed net from its own gross times
   the ratio of the weeks BEFORE it is accurate to within 0.42% worst case
   over six consecutive out-of-sample weeks (−0.42, +0.23, −0.16, −0.30,
   +0.39, +0.19). Against that, a smeared open week is 83% low.

   So for a day inside an open statement period this module answers with the
   day's OWN fares at the fleet's own measured commission, and every surface
   that prints it says which of the two bases it used. A closed period keeps
   the statement: that is Uber's own filed number, it reconciles against the
   bank wire, and nothing derived should ever displace it.

   ── What this is NOT ──────────────────────────────────────────────────────
   It is not a forecast. Every figure it produces is built from trips that have
   already happened and fares Uber has already published per trip; the only
   derived quantity is the commission rate, and that is measured, not chosen.
   A day with no trips yet gets no money, not an average.

   It is also not a replacement for asking Uber for daily money. The surfaces
   that might serve that — POST /v1/vehicle-suppliers/transactions and
   analytics-data/query's vs:TotalEarnings — are probed by
   /api/probe/uber/realtime and recorded in docs/COVERAGE.md. If either
   answers, it outranks this. */

/* The fleet's clock, from its one home in src/util.js. Imported rather than
   re-derived: a second `+4 hours` in this file would be a second place for the
   Dubai day to be got wrong, and whether a statement week has closed is
   decided entirely by which day it is here. */
import { dubaiIso } from '../src/util.js';

/* THE OPEN PERIOD, asked WITHOUT the display window.
   ──────────────────────────────────────────────────────────────────────────
   Deliberately unfiltered by from/to. A reader looking at 1–9 September must
   still be told that the 7th, 8th and 9th sit inside a period running to the
   13th — and a query bounded by their window would see a last day of the 9th,
   conclude the period had closed, and print the smear as though it were
   final. The bound belongs to what the reader is looking at; whether a week
   has finished does not. */
/* tail_from — A CLOSED WEEK UBER HAS NOT FILED YET IS NOT A STATEMENT EITHER
   (2026-12-17, independent review of CAL-M1b). The open period was only the
   platform's LAST period, kept while its last day is today or later. When the
   week turns over — Monday from 00:00 Dubai until the evening catch-up stores
   Uber's your_earnings root for the week just ended — that week's rows are
   still its REST tail (root_priced = false: what was unpaid at each driver's
   last daily payout, about 27.8k against about 150k for a week on production
   in December). Before any row of the new week exists there was no open
   period at all, and after one exists the open period was the new week
   alone; either way /api/kpis, /api/revenue, /api/day, the trend, the daily
   series and the monthly report counted the tail as Uber's statement while
   driver_day and every filedStatement reader left it out, and the commission
   for the new week was measured over the tail days as if they were closed
   (net/gross ≈ 0.27 in place of ≈ 0.75). So the first tail day after the last
   day Uber filed is returned beside the last day, and openPeriods widens the
   period back to it. Mid-week nothing moves: the tail begins where the
   running week does. */
export const openStatementSql = () => `
  WITH s AS (
    SELECT platform, day, period_days, root_priced
      FROM driver_statement_day
     WHERE source <> 'ledger'
       AND ($1::text IS NULL OR platform = $1)
       AND ($2::text IS NULL OR fleet_id = $2)),
  f AS (
    SELECT platform, max(day) AS filed_to
      FROM s WHERE root_priced IS NOT FALSE GROUP BY 1)
  SELECT s.platform,
         max(s.day)::date AS last_day,
         max(s.period_days)::int AS period_days,
         min(s.day) FILTER (WHERE s.root_priced = false
                              AND (f.filed_to IS NULL OR s.day > f.filed_to))::date AS tail_from
    FROM s LEFT JOIN f ON f.platform = s.platform
   GROUP BY 1`;

/* The commission, measured over CLOSED periods only.
   Numerator and denominator over the SAME days by construction — an inner
   join on the day — because a day present on one side and absent on the other
   would move the ratio without either figure being wrong. */
export const commissionSql = () => `
  WITH s AS (
    SELECT platform, day, sum(net) AS net
      FROM driver_statement_day
     WHERE source <> 'ledger'
       AND day BETWEEN $1::date AND $2::date
       AND ($3::text IS NULL OR platform = $3)
       AND ($4::text IS NULL OR fleet_id = $4)
     GROUP BY 1, 2),
  g AS (
    SELECT platform, local_day AS day, sum(price) AS gross
      FROM trip_norm
     WHERE has_fare AND is_booking
       AND local_day BETWEEN $1::date AND $2::date
       AND ($3::text IS NULL OR platform = $3)
       AND ($4::text IS NULL OR fleet_id = $4)
     GROUP BY 1, 2)
  SELECT s.platform,
         round(sum(s.net)::numeric, 2)   AS net,
         round(sum(g.gross)::numeric, 2) AS gross,
         count(*)::int                   AS days
    FROM s JOIN g ON g.platform = s.platform AND g.day = s.day
   GROUP BY 1`;

/* BOTH SIDES of each open day: what the smear currently contributes, and the
   gross that will replace it. One query rather than two, because every caller
   needs the pair — the new figure alone cannot correct a window total without
   knowing what it is displacing. A FULL join, so a day with trips and no
   statement row, or a statement row and no trips, still appears; either is a
   real state and neither may silently vanish from an arithmetic correction.

   Small by construction: at most one period, at most its own days.

   tail_net — THE PART OF statement_net THAT IS NOT A STATEMENT (2026-12-17,
   CAL-M1b). The rows refreshStatements priced from Uber's REST net_fare alone
   (root_priced = false, sql/schema_v137.sql) are the running period's tail:
   what is still unpaid since each driver's last DAILY payout, not the week
   so far. Measured on production 2026-12-17: every Uber row of the open week
   14–20 Dec is one (91 drivers, net 30,609.72 against 102,396.36 of their
   trips' fare less Uber's fee over 14–17 Dec). Carried apart so a caller can
   tell a day whose statement is that tail from one Uber actually filed: the
   fill replaces both when it can measure a commission, removes the tail when
   it cannot (fillOpenDays), and a reader of driver_day — which since CAL-M1
   holds the TRIPS' money on a tail day, never the tail — knows there is
   nothing on that day for the fill to replace (heldFill below). */
export const openDaysSql = () => `
  WITH s AS (
    SELECT platform, day, sum(net) AS net,
           sum(net) FILTER (WHERE root_priced = false) AS tail_net
      FROM driver_statement_day
     WHERE source <> 'ledger'
       AND day BETWEEN $1::date AND $2::date
       AND ($3::text IS NULL OR platform = $3)
       AND ($4::text IS NULL OR fleet_id = $4)
     GROUP BY 1, 2),
  g AS (
    SELECT platform, local_day AS day, sum(price) AS gross
      FROM trip_norm
     WHERE has_fare AND is_booking
       AND local_day BETWEEN $1::date AND $2::date
       AND ($3::text IS NULL OR platform = $3)
       AND ($4::text IS NULL OR fleet_id = $4)
     GROUP BY 1, 2)
  SELECT coalesce(s.platform, g.platform) AS platform,
         to_char(coalesce(s.day, g.day), 'YYYY-MM-DD') AS d,
         round(s.net::numeric, 2)   AS statement_net,
         round(s.tail_net::numeric, 2) AS tail_net,
         round(g.gross::numeric, 2) AS gross
    FROM s FULL OUTER JOIN g ON g.platform = s.platform AND g.day = s.day`;

const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

/* Which platforms are mid-period, and over which days.
   `today` is passed rather than read, so a test can put the clock anywhere and
   so this cannot disagree with the Dubai day the rest of the request used. */
export function openPeriods(rows, today) {
  const out = new Map();
  for (const r of rows || []) {
    const last = iso(r.last_day);
    const days = Number(r.period_days) || 1;
    /* Days after the last one Uber filed that hold only the REST tail
       (openStatementSql): open whatever today is, closed or not. */
    const tail = r.tail_from ? iso(r.tail_from) : null;
    /* A period of ONE day is a day Uber measured, not a week it smeared —
       there is nothing to improve on and nothing to warn about. */
    if (!last || (!tail && (days <= 1 || last < iso(today)))) continue;
    const start = new Date(`${last}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - (days - 1));
    const weekStart = iso(start);
    out.set(r.platform, { platform: r.platform, period_days: days,
      open_start: tail && tail < weekStart ? tail : weekStart, open_end: last,
      /* what fillNote must say: the last week closed and unfiled, or an
         unfiled week before the one still running */
      closed: last < iso(today), unfiled_before: !!(tail && tail < weekStart) });
  }
  return out;
}

/* The measured commission, or null with the reason it could not be measured.
   Never a default: a rate nobody measured, applied to real money, is exactly
   the kind of invented figure this product exists not to print. */
export function commissionOf(rows, platform) {
  const r = (rows || []).find((x) => x.platform === platform);
  const gross = r == null ? 0 : Number(r.gross) || 0;
  const net = r == null ? 0 : Number(r.net) || 0;
  if (!r || gross <= 0) {
    return { rate: null, why: 'no closed statement period sits beside a priced day, so this '
      + 'fleet’s commission has never been measured and nothing here will guess it',
    /* What happens to the open days for want of a rate is said by the
       caller, which knows whether they hold a filed statement or only the
       running week's tail (resolveOpenFill, CAL-M1b). */
    cause: 'no closed statement period sits beside a priced day, so this fleet’s commission '
      + 'has never been measured and nothing here will guess it' };
  }
  /* Below 8 days there is not one whole week behind it, and a part-week ratio
     is the same partial-period error this module exists to remove. */
  if ((Number(r.days) || 0) < 8) {
    return { rate: null, days: r.days,
      why: `only ${r.days} closed day(s) carry both a statement and a priced fare — too few to `
        + 'measure a commission from, so the day stays on what the statement says',
      cause: `only ${r.days} closed day(s) carry both a statement and a priced fare — too few to `
        + 'measure a commission from' };
  }
  return { rate: net / gross, days: r.days, net, gross };
}

/* THE SUBSTITUTION, as plain arithmetic a test can run without a database.
   ──────────────────────────────────────────────────────────────────────────
   Returns, per platform, the per-day replacements and the single delta a
   window total has to move by. Both come out of the same loop on purpose: a
   caller that corrected the bars from one calculation and the tile from
   another would be free to disagree with itself, and that drift is the defect
   `/api/finance/daily`'s own reconciliation note was added to catch.

   A day inside the open period contributes `gross × rate` and nothing else. A
   day with no priced trip yet contributes NOTHING rather than an average —
   this is arithmetic over trips that have happened, not a forecast, and the
   difference is the whole reason it is allowed on this page at all. */
export function fillOpenDays({ openDays, periods, rates }) {
  const byDay = new Map();
  /* Per platform as well as in total, because the WINDOW total has to be
     corrected on the platform row that produced it — api/income_sql.js chooses
     one basis per channel, so a delta applied to the wrong channel would move
     a figure that was already right. */
  const byPlatform = new Map();
  /* The derived money in its OWN right, not only as a delta. A caller has to
     be able to say "this much of the total is not a statement" — folding it
     into accounted_statements would put derived money under a name that claims
     Uber filed it. */
  let total = 0;
  let delta = 0, applied = 0;
  for (const r of openDays || []) {
    const per = periods.get(r.platform);
    if (!per) continue;
    /* Per PLATFORM, because the commission is a property of the channel and
       not of the fleet. A channel whose rate could not be measured keeps its
       statement untouched — see commissionOf(), which returns null with a
       reason rather than a default. */
    const rate = rates instanceof Map ? rates.get(r.platform) : rates;
    if (r.d < per.open_start || r.d > per.open_end) continue;
    const tail = r.tail_net == null ? null : Number(r.tail_net);
    const gross = r.gross == null ? 0 : Number(r.gross);
    /* NO RATE, BUT A TAIL: the tail still goes (2026-12-17, CAL-M1b).
       ──────────────────────────────────────────────────────────────────────
       Without a measurable commission a FILED statement stands as filed —
       that is Uber's own number. The running week's REST tail is not one: it
       is what is unpaid since each driver's last daily payout (openDaysSql
       above), so leaving it "as filed" would print it as the week's
       statement, the defect CAL-M1 removed from driver_day. It is taken out
       and nothing replaces it: the day is absent, and resolveOpenFill says
       why in the note. */
    if (rate == null) {
      if (tail == null || tail === 0) continue;
      byDay.set(`${r.platform}\u0000${r.d}`, { platform: r.platform, d: r.d, was: tail, gross,
        now: null, tail });
      byPlatform.set(r.platform, +((byPlatform.get(r.platform) || 0) - tail).toFixed(2));
      delta -= tail;
      applied++;
      continue;
    }
    const was = r.statement_net == null ? 0 : Number(r.statement_net);
    /* NULL, not zero, for a day with no priced trip yet.
       ──────────────────────────────────────────────────────────────────────
       The open period runs to the end of its week, so on 2026-09-10 it covers
       the 11th, 12th and 13th — days that have not happened. Returning 0 for
       those states that the fleet earned nothing on them, which is a
       measurement of a day nobody has lived; the house rule is that an
       unmeasurable figure renders absent WITH A REASON and never as zero. The
       smear they carried before is still removed either way — `was` is
       subtracted from the delta below whether or not anything replaces it. */
    const now = gross > 0 ? +(gross * rate).toFixed(2) : null;
    byDay.set(`${r.platform}\u0000${r.d}`, { platform: r.platform, d: r.d, was, gross, now, tail });
    byPlatform.set(r.platform,
      +((byPlatform.get(r.platform) || 0) + ((now ?? 0) - was)).toFixed(2));
    delta += (now ?? 0) - was;
    total += now ?? 0;
    applied++;
  }
  return { byDay, byPlatform, delta: +delta.toFixed(2), total: +total.toFixed(2), applied };
}

/* The sentence every surface prints, built once so the two shells and the two
   endpoints cannot word the same fact differently. */
export function fillNote(per, rate, days) {
  const lead = per.closed
    ? `Uber files weekly and has not yet filed its statement for the week to ${per.open_end}: `
      + 'what is stored for it is only what was unpaid at each driver’s last daily payout. '
    : per.unfiled_before
      ? `Uber files weekly; it has not yet filed its statement for the week before this one, `
        + `and the week to ${per.open_end} has not closed, so neither statement covers what has been earned. `
      : `Uber files weekly and the week to ${per.open_end} has not closed, so its statement `
        + 'covers only part of what has been earned. ';
  return lead + 'These days are instead each day’s own Uber '
    + `fares less Uber’s commission, measured at ${(rate * 100).toFixed(1)}% over the `
    + `${days} closed statement days before it — not a forecast: every fare in it is one Uber `
    + 'has already published against a trip that has already run.';
}

/* THE WHOLE THING, in one call, so the two endpoints cannot do it differently.
   ──────────────────────────────────────────────────────────────────────────
   Two rounds and not one, because the second depends on the first: the
   commission has to be measured over the days BEFORE the open period began,
   and where that boundary falls is what round one establishes. Everything in
   round two is bounded to at most one period, so the cost is two small reads.

   `q` is passed rather than imported — this module is loaded by test/mount.mjs
   with its exports injected as globals, and a database handle reached for at
   module scope is a module that cannot be tested without one. */
export async function resolveOpenFill({ q, from, to, platform, fleet,
  /* Defaulted HERE rather than at the two call sites. Both of them live inside
     the region test/mount.mjs slices out of api/server.js, and server.js's own
     dubaiIso is declared above that region — so a handler that reached for it
     was undefined under the harness and took 23 assertions in
     test/aggregates.test.mjs down with it. A module that needs today's date
     should own how it gets one. */
  today = dubaiIso().slice(0, 10),
  lookbackDays = 56 }) {
  const none = { periods: new Map(), rates: new Map(),
    fill: { byDay: new Map(), byPlatform: new Map(), delta: 0, total: 0, applied: 0 }, notes: [] };
  const periods = openPeriods(await q(openStatementSql(), [platform, fleet]), today);
  if (!periods.size) return none;

  const shift = (d, n) => {
    const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n);
    return x.toISOString().slice(0, 10);
  };
  const starts = [...periods.values()].map((p) => p.open_start).sort();
  const cTo = shift(starts[0], -1);
  const cFrom = shift(cTo, -(lookbackDays - 1));

  /* The open days that actually MATTER to this caller: the period, clipped to
     the window being drawn. A window ending before the period began needs none
     of this, and asking anyway would correct days nobody is looking at. */
  const ends = [...periods.values()].map((p) => p.open_end).sort();
  const oFrom = starts[0] > from ? starts[0] : from;
  const oTo = ends[ends.length - 1] < to ? ends[ends.length - 1] : to;
  if (oFrom > oTo) return none;

  const [commRows, openDays] = await Promise.all([
    q(commissionSql(), [cFrom, cTo, platform, fleet]),
    q(openDaysSql(), [oFrom, oTo, platform, fleet]),
  ]);

  const rates = new Map();
  const notes = [];
  for (const per of periods.values()) {
    const c = commissionOf(commRows, per.platform);
    if (c.rate == null) {
      /* Absent WITH the true reason, and a FILED statement is left exactly as
         it was. An unmeasurable commission is a reason to say so, never a
         reason to invent one. Where the open days hold only the running
         week's REST tail, fillOpenDays takes it out (CAL-M1b) and the note
         says so instead of claiming the day stays on a statement. */
      const tailed = (openDays || []).some((r) => r.platform === per.platform
        && r.tail_net != null && Number(r.tail_net) !== 0);
      notes.push({ platform: per.platform, open_end: per.open_end, rate: null,
        why: tailed && c.cause
          ? `${c.cause}. ${RUNNING_WEEK_WHY}, so the days of the week to ${per.open_end} are left `
            + 'without a figure rather than given that one'
          : c.why });
      continue;
    }
    rates.set(per.platform, c.rate);
    notes.push({ platform: per.platform, open_end: per.open_end, open_start: per.open_start,
      rate: c.rate, days: c.days, why: fillNote(per, c.rate, c.days) });
  }
  return { periods, rates, notes, fill: fillOpenDays({ openDays, periods, rates }) };
}

/* Move the window total onto the same basis as the days.
   ──────────────────────────────────────────────────────────────────────────
   /api/finance/daily draws bars and prints the tile's own figure beside them
   so a reader can check the two rather than trust them, and it raises a note
   when they drift. Correcting the bars alone would fire that note on every
   open week — the panel accusing itself of the arithmetic it had just been
   taught to do. So the platform row that feeds fleetIncome() moves by the same
   per-platform delta, before the basis is chosen over it. */
export function applyFillToPlatforms(byPlat, fill) {
  if (!fill || !fill.byPlatform || !fill.byPlatform.size) return 0;
  let moved = 0;
  for (const [platform, d] of fill.byPlatform) {
    const row = byPlat.get(platform);
    if (!row || d === 0) continue;
    row.statement_net = +(((row.statement_net == null ? 0 : Number(row.statement_net)) + d)
      .toFixed(2));
    moved += d;
  }
  return +moved.toFixed(2);
}

/* ══════════════════════════════════════════════════════════════════════════
   THE RUNNING WEEK'S REST TAIL, FOR EVERY READER (2026-12-17, CAL-M1b).
   ══════════════════════════════════════════════════════════════════════════
   CAL-M1 stored which Uber surface priced each statement row
   (driver_statement_day.root_priced, sql/schema_v137.sql) and taught
   driver_day not to take a REST-only row as the day's statement: Uber's REST
   payments surface answers only for the CURRENT payment period, every Uber
   driver here is paid daily, so its net_fare for the open week is what is
   still unpaid since the driver's last daily payout — not the week so far.

   Every reader that queried driver_statement_day DIRECTLY still took it as
   the week's statement. Measured on production 2026-12-17, window 14–17 Dec:
   /api/revenue accounted AED 30,618.83 (Uber on its "statement" of 16,657.19)
   where /api/kpis, which runs the fill above, read 118,751.60 for the same
   window; /api/day for the 15th read 6,846.95 against a closed weekday's
   ~41,000; the people ledger summed 30,827.73. The same rows carry the tail's
   cash, tips and Salik — also "since the last payout" — into every cash and
   tip figure. Closed weeks carry no such row (every root-less period in
   history loses its days to a root-priced week), so nothing before the open
   week moves.

   What each reader does is decided per reader and recorded beside it:
     (a) fleet money where a fill exists → resolveOpenFill, as /api/kpis does;
     (b) person-grain money → the trips' own money on those days, the value
         driver_day gives them since CAL-M1 (openTailTripsSql);
     (c) a figure with no fill (cash, tips, Salik, a per-day statement line)
         → the tail is left out (filedStatement) and the running week is
         named ABSENT with this reason (RUNNING_WEEK_WHY, runningWeekSql). */

/* A statement row Uber FILED — anything but the running period's REST tail.
   NULL counts as filed: it is a row the statement fold did not write (the
   operator's imports), which every reader already decides about by source. */
export const filedStatement = (a = '') => `${a ? `${a}.` : ''}root_priced IS NOT FALSE`;

/* The one sentence, so no two surfaces word the same fact differently.
   It does not say "still running": a REST-only row is the running week's on
   production (sql/schema_v137.sql measured nothing else since February), but
   the rule that marks it — no Uber root — is true of an old REST snapshot
   too, and "not filed" is the half that is true of both. */
export const RUNNING_WEEK_WHY = 'Uber has not filed a statement for this week yet; its payments '
  + 'surface sends only what is unpaid since each driver\u2019s last daily payout, which is not '
  + 'the week\u2019s money';

/* Which days of a window are the running week's tail, per platform — for a
   reader that leaves the tail out, so it can say which days it left out and
   why rather than printing a smaller figure with nothing beside it. Same four
   parameters as platformStatements(). */
export const runningWeekSql = () => `
  SELECT platform, to_char(min(day), 'YYYY-MM-DD') AS from_day,
         to_char(max(day), 'YYYY-MM-DD') AS to_day,
         count(DISTINCT day)::int AS days,
         count(DISTINCT coalesce(nullif(person_key, ''), driver_ext_id, name_key))::int AS drivers
    FROM driver_statement_day
   WHERE source <> 'ledger' AND root_priced = false
     AND day BETWEEN $1::date AND $2::date
     AND ($3::text IS NULL OR platform = $3)
     AND ($4::text IS NULL OR fleet_id = $4)
   GROUP BY platform ORDER BY platform`;
export const runningWeekOf = (rows) => (rows || []).map((r) => ({
  platform: r.platform, from: r.from_day, to: r.to_day, days: r.days, drivers: r.drivers,
  why: RUNNING_WEEK_WHY }));

/* NAME THE HALF THAT IS NOT A STATEMENT — lifted out of /api/kpis so /api/revenue
   and /api/day (CAL-M1b) say it in the same words.
   ──────────────────────────────────────────────────────────────────────────
   accounted_statements sums the platform rows' statement_net, and those rows
   have just had an open period's derived money added to them — so without this,
   money the fleet derived from its own trips would be reported under a figure
   whose caption says Uber filed it. The TOTAL is right either way; which half
   it sits in is what has to be true.

   A REMAINDER IS NOT A STATEMENT (CAL-R4). When every statement day in the
   window lies inside the open week, what is left after taking the fill back
   out is the rounding of the per-day shares — period=week on 2026-12-17 left
   AED −0.01, and `|| null` keeps −0.01 because it is truthy, so the Overview
   printed "AED −0.01 in statement net". Half a fils per filled day is the most
   rounding can leave; under it there is no filed statement in this figure. */
export function nameDerived(income, resolved) {
  const fill = resolved?.fill;
  if (!fill) return income;
  /* A fill that only took a tail out (no rate) derived nothing, and still
     moved accounted_statements: the note says why. */
  const noRate = (resolved.notes || []).filter((n) => n.rate == null && fill.byPlatform.has(n.platform));
  if (fill.total) {
    income.accounted_derived = fill.total;
    income.accounted_derived_note = resolved.notes.filter((n) => n.rate != null).map((n) => n.why);
  }
  if (noRate.length) income.running_week_absent_note = noRate.map((n) => n.why);
  if ((fill.total || noRate.length) && income.accounted_statements != null) {
    const left = +(income.accounted_statements - fill.total).toFixed(2);
    income.accounted_statements = Math.abs(left) <= 0.005 * Math.max(1, fill.applied)
      ? null : left;
  }
  return income;
}

/* THE FILL OVER WHAT driver_day HOLDS (2026-12-17, CAL-M1b).
   ──────────────────────────────────────────────────────────────────────────
   /api/compare/period moves driver_day's money by the fill's delta (CAL-R3),
   and the delta is `derived − statement`. That was right while driver_day
   held the running week's statement. Since CAL-M1 it does not: on a day whose
   Uber statement is the REST tail it holds each trip's fare less Uber's own
   fee instead (src/rollup.js open_tail). Subtracting the tail it no longer
   holds and adding the fleet's derived money on top of the trips it does
   counted the running week about twice. Measured on production 2026-12-17
   for 14–17 Dec: driver_day holds 30,618.84 today, 16,657.20 of it the tail;
   the 91 tail drivers' trips at fare less fee come to 104,677.92 (2,339
   trips); the tile's derived money is 104,786.62. With CAL-M1 deployed
   driver_day holds ~118,639.56, and the fill would have added 88,129.43 on
   top — ~206,769, a change of +24.8% on 10–13 Dec (165,650.08) where
   driver_day's own money reads −28.4%. So the fill applies only to the days whose statement driver_day
   still holds (no tail on that platform-day); a tail day is driver_day's own
   trip money, left as it is. */
export function heldFill(resolved) {
  let delta = 0, total = 0, days = 0, tailDays = 0;
  for (const x of resolved?.fill?.byDay?.values() || []) {
    if (x.tail != null) { tailDays++; continue; }
    delta += (x.now ?? 0) - x.was;
    total += x.now ?? 0;
    days++;
  }
  return { delta: +delta.toFixed(2), total: +total.toFixed(2), days, tailDays };
}

/* A PERSON'S RUNNING WEEK, valued the way driver_day values it (CAL-M1b).
   ──────────────────────────────────────────────────────────────────────────
   The fill is a FLEET figure — one commission measured over the fleet's closed
   weeks — and cannot be cut by person. A person-grain reader (the people
   ledger, a driver's Money in tile) instead takes, on each day whose Uber
   statement is the running week's tail, that person's own trips: each fare
   plus Uber's service fee on it from Uber's payments report (negative), and a
   trip the payments report has not reached yet at its price. That is
   src/rollup.js open_tail exactly — the same person fold (the stored key), the
   same days, the same rows (bookings with a fare, an account named) — so the
   ledger and the driver's Activity tab add up the same running week. On the
   closed week before, the same arithmetic agrees with Uber's filed statement
   to 0.3% (sql/schema_v137.sql).

   Parameters: $1 from, $2 to, then whatever `where` references, applied to
   trip_norm `n`. Bounded to the tail's own days by an InitPlan, so a year's
   window reads one week of trips.

   THE TRIPS FIRST, THEN THE TAIL DAYS (measured on production 2026-12-17).
   Written as one join, the planner paired each of the 364 tail person-days
   with every Uber trip of its DAY (212,849 rows) before it could test the
   person, and the query took 5.4 s; the trips of the tail's days read first
   (MATERIALIZED, 2,339 rows) and then kept where the person had a tail that
   day is the same 104,677.92 in 120 ms. */
export const openTailTripsSql = (where = '') => `
  WITH ot AS (
    SELECT DISTINCT coalesce(nullif(person_key, ''), driver_ext_id) AS person, day
      FROM driver_statement_day
     WHERE source <> 'ledger' AND platform = 'uber' AND root_priced = false
       AND day BETWEEN $1::date AND $2::date),
  b AS (SELECT min(day) AS lo, max(day) AS hi FROM ot),
  tr AS MATERIALIZED (
    SELECT n.driver_ext_id, n.platform, n.local_day, n.price,
           coalesce(nullif(tk.person_key, ''), tk.driver_ext_id) AS person,
           CASE WHEN jsonb_typeof(tk.raw -> 'uber_payments' -> 'service_fee') = 'number'
                THEN (tk.raw -> 'uber_payments' ->> 'service_fee')::numeric END AS fee
      FROM trip_norm n
      JOIN trip tk ON tk.platform = n.platform AND tk.external_id = n.external_id
     WHERE n.platform = 'uber' AND n.is_booking AND n.has_fare
       AND coalesce(btrim(n.driver_ext_id), '') <> ''
       AND n.local_day BETWEEN (SELECT lo FROM b) AND (SELECT hi FROM b)
       ${where})
  SELECT driver_ext_id, platform,
         round(sum(price + coalesce(fee, 0))::numeric, 2) AS open_net,
         count(DISTINCT local_day)::int AS open_days
    FROM tr
   WHERE EXISTS (SELECT 1 FROM ot WHERE ot.person = tr.person AND ot.day = tr.local_day)
   GROUP BY 1, 2`;

/* ── the other half of the market ─────────────────────────────────────────
   Every page in this product measures DEMAND — how much work arrived, when,
   from where. Nothing measured supply, because until the driver availability
   collector landed there was nothing to measure it with.

   Now there is, and the number is the largest in the business. Sampled across
   the six busiest drivers over ~24 days each, on production:

       online 336h  on-job  72h   78% idle      online 343h  on-job 56h  83%
       online 315h  on-job  69h   78% idle      online 279h  on-job 55h  80%
       online 375h  on-job  65h   82% idle      online 278h  on-job 53h  81%

   Those are the BEST people. The fleet is paying for supply it is not selling,
   four hours in five, and that fact existed only on individual driver pages.

   This endpoint answers the two questions that turn it into a decision:
     · WHEN — online driver-hours against jobs, by weekday and hour, so an
       over-supplied slot is visible as one
     · WHERE — how long a driver waits after a dropoff in each area, which is
       the repositioning question stated in the only geography we have

   The where uses the DROPOFF AREA of the job before the wait, not a tracker
   position. A driver idles where their last job left them; the addresses are
   already rolled into areas by /api/geo/corridors, and a lat/lng has no area
   without a geocoder we do not run. It is a proxy, and it is named as one. */
import { areaOf } from './analytics_routes.js';
import { config } from '../src/config.js';
/* A real import, not a copy: this module is loaded as an ES module by
   api/server.js, so unlike the route bodies server.js evaluates inside its own
   `new Function` slice (see the note above isoDay there) a top-level binding is
   in scope here. src/util.js imports nothing, so there is no cycle.
   isoDay() in src/sources/ledger.js is the sibling helper for a pg DATE, and it
   is deliberately NOT what is used below: a DATE arrives as a Date at LOCAL
   midnight and has no instant to convert, whereas every value converted here is
   a real timestamptz instant, which has to be moved onto the Dubai clock. */
import { dubaiIso } from '../src/util.js';
/* One definition of an online span, shared with the driver pages and with the
   rollup that writes driver_day.online_min — src/rollup.js computes this same
   shape, and the two agreeing is the whole reason the module exists rather
   than a fourth private copy. See its header for the defect all four copies
   carried. */
import { onlineSpansSql } from './online_span_sql.js';

/* ── charging ─────────────────────────────────────────────────────────────
   A car standing still for fifty minutes is not automatically waste. This
   fleet is 44% electric and has chargers at two of the very places the idle
   ranking puts at the top, so without this the optimiser reads a charging
   session as downtime and recommends moving the cars away from the only
   place they can refuel — advice that would cost trips rather than win them.

   It is a NAME match, not a geofence: the trip data gives an address string
   and nothing else, so this can only say "the area this car was left in
   contains a charger", never "this car was plugged in". That is a weaker
   claim and every surface that uses it says so rather than netting the hours
   off silently. */
export const chargingSites = () => config.chargingSites;

/* Anchored, not a substring: an area that merely CONTAINS the words is a
   different place, and flagging it would excuse idle time with no charger
   behind it. The trailing space and comma admit the one variant providers
   actually write — "Al Garhoud DU, AE". */
const hits = (a, name) => {
  const n = String(name).toLowerCase();
  return a === n || a.startsWith(`${n} `) || a.startsWith(`${n},`);
};

/* Returns the SITE a wait sits on, or null — the label, so the page can name
   it, and so an area written under an alias is attributed to the site it
   actually is rather than to itself. */
export const chargingSiteOf = (area, sites) => {
  if (!area) return null;
  const a = String(area).toLowerCase();
  return sites.find((s) => s.names.some((n) => hits(a, n)))?.label || null;
};

export const isCharging = (area, sites) => chargingSiteOf(area, sites) != null;

export function supplyRoutes(app, { q, wrap, range, FB }) {
  /* ── when: supply against demand, by weekday and hour ─────────────────── */
  app.get('/api/supply/balance', wrap(async (req, res) => {
    const p = range(req);

    /* Both halves over the days the AVAILABILITY feed actually covers.
       ─────────────────────────────────────────────────────────────────────
       Online hours come from driver_timeline_event, which Uber serves for
       about 31 days and nothing older; time on a job comes from the trip
       record, which goes back a year. Both queries honoured the requested
       window, and that was the bug: widening the range added job hours and no
       online hours, so the headline moved without the fleet moving. Measured
       on production, the same fleet through the four range chips:

         30 days  online 24,344  on job  5,288  →  78% idle
         90 days  online 29,175  on job 11,962  →  59% idle
         6 months online 29,175  on job 19,087  →  35% idle
         12 months online 29,175  on job 89,379 →   1% idle

       — three times as many on-job hours as online hours at a year, which is
       impossible, printed as "1% of the hours this fleet pays for are idle".
       The denominator was frozen and only the numerator grew.

       So the span the availability feed covers INSIDE the window is measured
       first, and the job and demand halves are clamped to it. The response
       says which span it used, because a rate over 31 of the 365 days somebody
       asked for is only honest if it says so. */
    /* The chips filter the numerator and not the denominator.
       ─────────────────────────────────────────────────────────────────────
       Both queries below read driver_timeline_event, and both bound it on the
       window alone — `[p[0], p[1]]` — while the on-job and demand halves carry
       the whole of `p`, which range(req) returns as [from, to, platform,
       fleet]. So one fleet's job hours were being divided by BOTH fleets'
       online hours, and one platform's job hours by a platform that has no
       availability feed at all. Measured on production over 2026-08-06 →
       2026-09-05, every variant fetched in one pass:

         unfiltered      online_h 25,907   on job 6,102   76% idle
         &fleet=ecosine  online_h 25,907   on job 4,634   82% idle
         &fleet=egari    online_h 25,907   on job 1,468   94% idle
         &platform=bolt  online_h 25,907   on job   138   99% idle
         &platform=uber  online_h 25,907   on job 4,595   82% idle

       Byte-identical denominators under six different chips, down to the
       heatmap cells — dow 0 hour 0 read online_h 30.45 under all of them. The
       numerator split correctly, 4,634 + 1,468 = 6,102; only the divisor was
       unfiltered.

       How big the error is can be measured WITHOUT this fix being deployed,
       and the first version of this comment carried the audit's guess of
       "roughly 9,800" instead, which is not a measurement and was not close.
       driver_day.online_min is built from the same driver_timeline_event
       ONLINE spans by src/rollup.js:927-932, and /api/compare/period sums that
       column with the fleet chip honoured. Over the identical window, fetched
       from production on 2026-09-05:

         unfiltered     online_min 1,609,712  →  26,829 h
         &fleet=ecosine online_min 1,074,609  →  17,910 h
         &fleet=egari   online_min   534,900  →   8,915 h

       Egari is 33.2% of the fleet's online time, not 100% of it. Scaled onto
       this endpoint's own 25,907 h — the two totals differ by 3.6% because
       driver_day folds a span into the Dubai day it started in — Egari's share
       of the denominator is about 8,610 h. So its real idle is about 7,140 h
       and about 83% rather than the 24,439 h and 94% the page printed: the
       idle hours were overstated about three and a half times over.

       The platform chips were worse than wrong. driver_timeline_event holds
       platform 'uber' and nothing else — src/sources/uber_timeline.js sets
       SRC = 'uber' at :29 and stamps it on every row it builds at :143 — so
       #supply?platform=bolt was printing Uber's 25,907 hours as Bolt's and
       calling that channel 99% idle, with no availability feed for Bolt
       existing anywhere. api/public/optimise.js builds the Rota recommendation
       off the same totals, so #optimise inherited the fabricated denominator
       too.

       Both queries therefore take the full `p` and repeat the platform and
       fleet predicates the W() helper in api/server.js applies to trip_norm —
       in the WHERE for the span query below, and in `spans` for the one after
       it, for the reason set out above that query. The table carries both
       columns — platform text NOT NULL, fleet_id text NOT NULL,
       sql/schema_v37.sql:26-27 — so this is a filter the feed can actually
       answer, not a guess.

       What DID need changing downstream, and did not get it in the first pass,
       is what the page says once `covered` goes false. One sentence used to
       serve it — Uber keeps about 31 days and nothing older, so wait for the
       backfill — and under a Bolt chip that sentence is false in a way a
       reader acts on: there is no Bolt feed to backfill. `uncovered` below
       tells the two cases apart and api/public/supply.js prints the matching
       one. An absent figure with the RIGHT reason beside it is the honest
       answer here; a fabricated 99% was never one, and neither is an absence
       explained by something that did not happen. */
    /* THE WINDOW IS DUBAI DAYS, AND IT ENDED A DAY EARLY (CAL-T4, 2026-12-17).
       ─────────────────────────────────────────────────────────────────────
       This query and the span builder below bound the timeline with
       `at >= $1::timestamptz AND at <= $2::timestamptz` on the bare date
       strings range() returns. Production's session TimeZone is GMT, so
       ?from=2026-11-01&to=2026-11-30 read 2026-11-01T00:00Z → 2026-11-30T00:00Z:
       04:00 Dubai on the first day to 04:00 Dubai on the last. `bounded` then
       handed the last event's INSTANT (2026-11-29T23:44:44Z) to the job and
       demand queries, whose local_day BETWEEN cast it to 2026-11-29 — so jobs
       and on-job hours ended one Dubai day early. Measured on production:
       jobs 26,736 = the bookings of Dubai 1–29 Nov exactly (1–30 is 27,496,
       760 more); online 29,704 h against 30,627 h of driver_day for Dubai
       1–30 Nov (−3.0%); on 10–16 Dec, −12% of online hours and −13% of jobs.
       The occurrence counts were built over 29 days while "30" was printed.

       Now the timeline is bound on Dubai midnights — the DAYWIN shape
       api/server.js uses for every raw-timestamp table — and `bounded` carries
       the DUBAI CALENDAR DAYS of the feed's first and last event, so local_day
       BETWEEN reads exactly the days the online half covers. The clamp to the
       feed's reach (the 12-month-window defect above) is kept: on a window the
       feed covers end to end those days ARE the window, and on a wider one
       they are the part of it the feed reaches.

       `platforms` is which channels the feed carries in this window: the job
       half is read over those and nothing else (CAL-T3, below). */
    const [span] = await q(
      `SELECT min(at) AS from_at, max(at) AS to_at,
              count(DISTINCT (at AT TIME ZONE 'Asia/Dubai')::date)::int AS days,
              array_agg(DISTINCT platform ORDER BY platform) AS platforms
         FROM driver_timeline_event
        WHERE kind = 'status' AND status <> ''
          AND at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
          AND at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
          AND ($3::text IS NULL OR platform = $3)
          AND ($4::text IS NULL OR fleet_id = $4)`, p);
    /* Where the feed has nothing, leave the window alone: every query then
       returns nothing and `covered` already says so. */
    /* Dubai calendar days, not instants: local_day BETWEEN casts an instant to
       its UTC date in a GMT session, which is what dropped the last day. */
    const bounded = span && span.from_at
      ? [dubaiIso(span.from_at), dubaiIso(span.to_at), ...p.slice(2)]
      : p;
    /* THE JOB HALF IS THE FEED'S OWN CHANNELS (CAL-T3, 2026-12-17).
       ─────────────────────────────────────────────────────────────────────
       The chip fix above made each chip honest and left the DEFAULT view
       mixing two bases: online hours come only from Uber's timeline (the one
       availability feed), while on-job hours and jobs were read over every
       channel's bookings. idle is online minus on-job per slot, so 2,555 h of
       hotel, Bolt and Yango job time — 1,880 h of it hotel timers left
       running for hours — was subtracted from Uber's online hours, whether or
       not the driver was logged into Uber at the time. Measured on production,
       ?from=2026-11-01&to=2026-11-30: no chip idle 61%, 0.90 jobs per online
       hour, 11,729 h on a job, 26,736 jobs; &platform=uber over the same
       hours idle 69%, 0.83, 9,175 h, 24,615 jobs. The headline understated
       idle by 8 points and overstated sell-through by 8%, and #optimise sized
       its upside off it.

       So with no platform chip the job half is the bookings of the channels
       the feed carries (read from the table, so a second feed joins without a
       code change), and `basis` says so. A booking on another channel taken
       while still logged into Uber is counted idle on Uber's clock — the
       opposite error, bounded on production at about two points (the
       verifier: even if every non-Uber hour but the >3 h hotel timers fell
       inside Uber online time, idle would be 66.9%). Taking it out properly
       means intersecting each person's other-channel bookings with his own
       Uber spans — a person join across accounts this query does not make —
       and subtracting them unclipped is what produced the 61%: a hotel
       timer's length is not time anybody was in the car. */
    const feedPlatforms = (span && span.platforms) || [];

    /* Online minutes land in the hour they were online IN, not the hour the
       span started — a shift from 18:00 to 02:00 is eight hours of supply
       across eight slots, and attributing all of it to 18:00 would invent a
       peak that is really a shift boundary. generate_series over the span does
       the splitting; the clamps keep the first and last hour partial. */
    /* The chip predicates sit AFTER lead(), not before it.
       ─────────────────────────────────────────────────────────────────────
       This is a correctness bug the chip fix itself introduced, and it is the
       reason the two predicates are in `spans` rather than beside the window
       bound in `ev` where they were first written. A span is not one row: it
       is an ONLINE row and the very next event on that driver's timeline,
       whatever that next event is. lead() reads whatever rows the CTE hands
       it, so a predicate applied BEFORE it does not select spans, it deletes
       events out of the middle of a timeline and lets the survivors close each
       other.

       Reproduced on PGlite against one driver, three events — ONLINE at Dubai
       10:00 stamped fleet 'egari', OFFLINE two hours later stamped 'ecosine',
       then the next day's ONLINE at 10:00. Unfiltered the endpoint answers 3
       online hours, which is right. With the predicates in `ev`,
       &fleet=egari answered 25 — the OFFLINE that ended the shift was filtered
       away, so the 10:00 ONLINE ran on to the following morning's ONLINE and
       painted 25 consecutive heatmap cells for a driver who was online for
       two. A one-row filter turned a 2-hour span into a 24-hour one, in the
       direction that inflates the denominator, which is the direction this
       whole fix exists to stop.

       After the move, `ev` is the driver's timeline as the provider wrote it
       and `spans` keeps the ONLINE rows belonging to the chip. The end of a
       span is then the real instant the driver stopped being online — a
       provider stamping the closing row with another fleet_id or another
       platform does not mean the driver stayed logged in, and the span is
       attributed to the fleet that OPENED it, which is the fleet whose supply
       it was. src/rollup.js:927-932 computes driver_day.online_min from this
       same shape with lead() over the unfiltered stream, so this is also what
       makes the two agree rather than two answers to one question.

       The span query above keeps its predicates in the WHERE deliberately: it
       has no window function to disturb, and what it reports is the reach of
       the chip's own rows, which is exactly what min(at)/max(at) over them
       means. */
    /* The chip predicates are handed to the shared builder as its `keep`
       argument, which applies them after lead() for exactly the reason set out
       above — see api/online_span_sql.js, which records the reproduction.

       The builder is also what stops this heatmap under-reporting supply. Its
       `spans` CTE used to filter `next_at IS NOT NULL`, so every driver whose
       most recent status event is ONLINE contributed nothing from that instant
       onward; Uber sends ONLINE as a repeated heartbeat and stops sending it
       while a driver is on a job, so the dropped event is the one immediately
       before the work. On production 2026-09-10 that was 60 of 89 drivers and
       7,518 minutes of availability in a single day — all of it missing from
       the denominator of every idle-share this endpoint computes, in the
       direction that flatters the fleet. */
    const supply = await q(
      `WITH ${onlineSpansSql({
    /* Dubai midnights, as the span query above (CAL-T4). A span that opens on
       the last day is closed at its own Dubai midnight by the builder, so
       nothing here runs past the window. */
    where: `at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
            AND at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`,
    keep: `($3::text IS NULL OR platform = $3)
              AND ($4::text IS NULL OR fleet_id = $4)`,
  })},
       slots AS (
         SELECT sp.driver_ext_id, g AS slot,
                extract(epoch FROM (
                  least(sp.span_end AT TIME ZONE 'Asia/Dubai', g + interval '1 hour')
                  - greatest(sp.span_start AT TIME ZONE 'Asia/Dubai', g)))/60 AS mins
           FROM spans sp,
                LATERAL generate_series(
                  date_trunc('hour', sp.span_start AT TIME ZONE 'Asia/Dubai'),
                  sp.span_end AT TIME ZONE 'Asia/Dubai', interval '1 hour') AS g)
       SELECT extract(dow FROM slot)::int AS dow,
              extract(hour FROM slot)::int AS h,
              round(sum(greatest(0, mins))::numeric / 60, 4) AS online_h,
              /* ACCOUNTS, and named that way, because this is the one site in
                 the driver-vs-account sweep where folding is not affordable.
                 ──────────────────────────────────────────────────────────
                 THE DEFECT was the NAME. This was called drivers and it
                 counts DISTINCT driver_ext_id over online spans, so one human
                 with an Uber and a Yango account is two — the same inflation
                 /api/slot carried, in the grid the Slot page is opened from.

                 WHAT FOLDING WOULD COST. The spans are built from
                 driver_timeline_event (sql/schema_v37.sql), which has NO
                 person_key and is not one of the six tables sql/schema_v53.sql
                 generates it on. Reaching a person key from here means either
                 a join to driver_platform_state or to trip on driver_ext_id,
                 inside a query that already expands every online span into
                 per-hour slices with a LATERAL generate_series — so the join
                 would be evaluated against the EXPANDED row set, which on a
                 90-day window is hundreds of thousands of slot rows for a
                 figure nothing on the page draws. api/public/supply.js renders
                 online_h, on_job_h, idle_h and jobs; the drivers field is passed
                 through at supply_routes.js:323 and never drawn.

                 So it stays raw and stops claiming to be people. When somebody
                 wants the people figure here, the cheap route is to fold in
                 the spans CTE — before the generate_series, where the row
                 count is spans and not slot-slices — and that is a change to
                 api/online_span_sql.js, not to this query. */
              count(DISTINCT driver_ext_id)::int AS accounts
         FROM slots GROUP BY 1, 2 ORDER BY 1, 2`, p);

    /* The same split for time ON a job, so idle is a subtraction over
       identical slots rather than two differently-shaped numbers. */
    /* Clamped to the window's end (2026-12-17, CAL-T2). The series was
       spread from request to drop-off with no bound, so a booking requested
       inside the window put every hour it ran past the window's end into
       the per-weekday totals as well — one hotel booking left open for
       114 h added 114 on-job hours. The open bookings themselves now carry
       no end (src/sources/hotel.js believableEnd); this keeps the window's
       arithmetic to the window either way. */
    const onJob = await q(
      `WITH j AS (
         SELECT requested_at AS s,
                least(ended_at, (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')) AS e
           FROM trip_norm
          WHERE ${FB} AND is_booking AND ended_at IS NOT NULL AND ended_at > requested_at
            AND platform = ANY($5::text[])),
       slots AS (
         SELECT g AS slot,
                extract(epoch FROM (
                  least(j.e AT TIME ZONE 'Asia/Dubai', g + interval '1 hour')
                  - greatest(j.s AT TIME ZONE 'Asia/Dubai', g)))/60 AS mins
           FROM j, LATERAL generate_series(
                  date_trunc('hour', j.s AT TIME ZONE 'Asia/Dubai'),
                  j.e AT TIME ZONE 'Asia/Dubai', interval '1 hour') AS g)
       SELECT extract(dow FROM slot)::int AS dow, extract(hour FROM slot)::int AS h,
              round(sum(greatest(0, mins))::numeric / 60, 4) AS on_job_h
         FROM slots GROUP BY 1, 2`, [...bounded, feedPlatforms]);

    /* The feed's channels only, for the reason at feedPlatforms (CAL-T3). */
    const demand = await q(
      `SELECT local_dow AS dow, local_hour AS h, count(*)::int AS jobs
         FROM trip_norm WHERE ${FB} AND platform = ANY($5::text[]) GROUP BY 1, 2`, [...bounded, feedPlatforms]);

    /* How many times each weekday actually OCCURRED in the window.
       ─────────────────────────────────────────────────────────────────────
       A 30-day window holds five of two weekdays and four of the other five,
       so summed hours make those two look 25% bigger for calendar reasons.
       The first version of this endpoint reported "the worst single hour of
       the week is Thu 18:00" — and every one of its top six idle slots was a
       Thursday, because Thursday happened five times. That is a fact about the
       calendar, not about the fleet.

       Everything below is therefore PER OCCURRENCE: what a typical Thursday
       at 18:00 looks like, which is the only form a rota can be built from.
       The Rota gaps page already learned this lesson; this one had to too. */
    /* PER WEEKDAY-HOUR, AND NO LATER THAN THE HOUR UNDER WAY (FIX-STATUS
       SIB5, 2026-12-17). This counted occurrences per weekday by DAY, so when
       the feed's last day is today — every range chip ends today, and the
       timeline is read every few minutes — each hour of today still to come
       was one occurrence of its weekday-hour although nobody could yet have
       been online or taken a job in it: Thursday 20:00 at 14:00 on a Thursday
       was divided by five Thursdays on a 30-day window with four Thursday
       20:00s behind it, and read 20% low. The review of CAL-T4 fixed exactly
       this in /api/optimise's occurrence series (below); this is the same
       series, the same cap, keyed the same way. A window ending before today
       is unchanged: its last day ends before now. */
    const occ = await q(
      `SELECT extract(dow FROM g)::int AS dow, extract(hour FROM g)::int AS h, count(*)::int AS n
         FROM generate_series($1::date::timestamp,
                              least($2::date::timestamp + interval '23 hours',
                                    date_trunc('hour', now() AT TIME ZONE 'Asia/Dubai')),
                              interval '1 hour') AS g
        GROUP BY 1, 2`, [String(bounded[0]).slice(0, 10), String(bounded[1]).slice(0, 10)]);
    const key = (r) => `${r.dow}|${r.h}`;
    const occBy = new Map(occ.map((r) => [key(r), r.n || 1]));
    const per = (k, v) => Math.round((v / (occBy.get(k) || 1)) * 100) / 100;

    const jobBy = new Map(onJob.map((r) => [key(r), +r.on_job_h || 0]));
    const demBy = new Map(demand.map((r) => [key(r), r.jobs]));
    const cells = supply.map((r) => {
      const on = +r.online_h || 0;
      const busy = jobBy.get(key(r)) || 0;
      const jobs = demBy.get(key(r)) || 0;
      /* Floored: the two series come from different providers' clocks, and a
         job overhanging its own online span by seconds must not render as
         negative idle supply. */
      const idle = Math.max(0, on - busy);
      return {
        dow: r.dow, h: r.h,
        occurrences: occBy.get(key(r)) || 1,
        /* Per a typical occurrence of this weekday-hour. The raw totals are
           kept alongside because a reader checking the arithmetic needs them,
           but nothing is CHARTED off them. */
        online_h: per(key(r), on), on_job_h: per(key(r), busy), idle_h: per(key(r), idle),
        jobs: per(key(r), jobs),
        /* Platform accounts online in this hour, NOT people — see the query.
           The old key is kept beside it, holding the same value, because it is
           on the wire today and removing a field is a separate change from
           telling the truth about it; `accounts` is the name to read. */
        accounts: r.accounts,
        drivers: r.accounts,
        total_online_h: Math.round(on * 10) / 10, total_jobs: jobs,
        /* Jobs per online hour — the slot's own sell-through, and the one
           figure occurrence count cannot distort: it is a ratio of two things
           counted over the same days. */
        jobs_per_online_h: on ? Math.round((jobs / on) * 100) / 100 : null,
      };
    });

    /* The totals are over the REAL window, not over the per-occurrence figures
       — "80% of the hours drivers were online" is a fact about what happened,
       and normalising it would answer a question nobody asked. */
    /* From the hours as the query sends them, not from the cells' tenths: 168
       of those added up are up to half an hour adrift, and for one whole day
       this is the figure Online hours prints (test/online_hours.test.mjs).
       Idle is one less the other over the whole window, so the two parts add
       up to the hours online; adding up the cells' floored ones did not
       (27,205 online, 7,414 on a trip, 19,792 idle). */
    const tot = supply.reduce((a, r) => ({ online_h: a.online_h + (+r.online_h || 0),
      on_job_h: a.on_job_h + (jobBy.get(key(r)) || 0), jobs: a.jobs + (demBy.get(key(r)) || 0) }),
    { online_h: 0, on_job_h: 0, jobs: 0 });
    tot.idle_h = Math.max(0, tot.online_h - tot.on_job_h);

    const r1 = (v) => Math.round(v * 10) / 10;

    const covered = supply.length > 0;

    /* WHY there is nothing, because it is not one reason, and the page prints
       a sentence off it.
       ─────────────────────────────────────────────────────────────────────
       Until the chip fix landed, `covered` was false only for a window that
       predates the collector, so one sentence could serve it — Uber keeps
       about 31 days of availability and nothing older, so this page fills in
       going forward and cannot be backfilled. The chip fix made a second case
       reachable and gave it that same sentence, which is false in it:
       #supply?platform=bolt is not a window problem and no amount of waiting
       fills it in. driver_timeline_event carries platform 'uber' and nothing
       else — src/sources/uber_timeline.js writes SRC = 'uber' at :29 and
       stamps it on every row at :143 — so Bolt, Hotel and Yango have no
       availability feed to be inside or outside the window OF. A reader told
       to wait for the backfill would wait forever.

       The two are told apart by asking whether the chip has ever produced a
       row at all, window bound dropped, which is the same predicate pair the
       queries above use. Rows but none here is a window problem; no rows ever
       is a feed that does not exist. `platforms` beside it is what the feed
       DOES carry, read from the table rather than hard-coded, so the page
       names the collected channel from the data instead of asserting 'uber'
       and drifting the day a second collector lands. */
    let uncovered = null;
    if (!covered) {
      /* Three states, not two. "Has this chip ever produced a row" split
         'outside-window' from 'no-feed' and got a third case wrong in between:
         a chip with rows INSIDE the requested window that open no span — a
         driver who went online and never went offline, or a window holding one
         lone event — answered 'outside-window' and told the reader the days
         "cannot be backfilled past that", which is a claim about Uber's
         retention and not about this window at all. So the count is taken
         twice: once bounded to the window, once not. Rows in the window but no
         span is its own answer, and it is the one an operator can act on. */
      const [ever] = await q(
        `SELECT count(*)::int AS n
           FROM driver_timeline_event
          WHERE kind = 'status' AND status <> ''
            AND ($1::text IS NULL OR platform = $1)
            AND ($2::text IS NULL OR fleet_id = $2)`, p.slice(2));
      const [inWin] = await q(
        `SELECT count(*)::int AS n
           FROM driver_timeline_event
          WHERE kind = 'status' AND status <> ''
            AND at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
            AND at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
            AND ($3::text IS NULL OR platform = $3)
            AND ($4::text IS NULL OR fleet_id = $4)`, p);
      const feed = await q(
        `SELECT DISTINCT platform FROM driver_timeline_event
          WHERE kind = 'status' AND status <> '' ORDER BY 1`);
      /* A future window is neither: nothing has happened yet, and saying the
         days cannot be backfilled would be a statement about the past. */
      const future = new Date(`${p[0]}T00:00:00+04:00`) > new Date();
      uncovered = {
        reason: ever.n === 0 ? 'no-feed'
          : future ? 'not-yet'
            : inWin.n > 0 ? 'no-span' : 'outside-window',
        platforms: feed.map((r) => r.platform),
        /* Named separately from `platforms`, because the page's sentence about
           WHICH channels the feed carries is only informative when the feed
           carries any. An empty list under "the availability feed carries…"
           reads as a rendering fault; the page needs to know it is empty. */
        feed_empty: feed.length === 0,
      };
    }

    res.json({
      cells,
      /* Absent with the reason beside it, never zero.
         ─────────────────────────────────────────────────────────────────
         `tot` is a reduction over `supply` cells, so when the feed answers
         nothing every field of it is 0 — and 0 here is not a measurement, it
         is the absence of one. idle_pct and jobs_per_online_h already guarded
         themselves because they divide by online_h; the four summed fields did
         not, and the platform chips made that branch reachable for the first
         time. api/public/supply.js headlined the result as "0 jobs in this
         window", which reads as a channel that sold nothing rather than a
         channel whose supply was never collected — and jobs is the field that
         reads worst as a zero, because Bolt really did sell 614 rides in the
         window that printed it.

         totals.jobs is not the window's job count in any case: it is the jobs
         that fell in an hour supply was measured for, which is why it belongs
         with the other three rather than being rescued from `demand`. With no
         measured hour there is no such count, so it is null and `uncovered`
         above says why. */
      totals: covered ? {
        /* One decimal (review, 2026-12-25). Whole hours are nothing over a
           month and too coarse for a day: 3.6 hours on a trip of 27.1 went out
           as 4 of 27, and the page's Utilization, the one over the other, read
           14.8% where it was 13.3%, beside an idle share of 87%. */
        online_h: r1(tot.online_h), on_job_h: r1(tot.on_job_h),
        idle_h: r1(tot.idle_h), jobs: tot.jobs,
        idle_pct: tot.online_h ? Math.round((tot.idle_h / tot.online_h) * 100) : null,
        jobs_per_online_h: tot.online_h ? Math.round((tot.jobs / tot.online_h) * 100) / 100 : null,
      } : {
        online_h: null, on_job_h: null, idle_h: null, jobs: null,
        idle_pct: null, jobs_per_online_h: null,
      },
      /* Whether there is anything to say at all — a window before the
         collector started, or a chip the collector has never covered, has
         demand and no supply, and a balance chart drawn over that reads as a
         fleet that was never online. WHICH of the two it is now travels in
         `uncovered` beside it rather than being assumed by the page. */
      covered,
      /* Null when covered; {reason, platforms} when not — see the note above
         the probe that fills it. */
      uncovered,
      /* The channels the job half is counted over (CAL-T3), as data, so a
         sentence that states the basis can name them rather than say "every
         channel" of figures that are one channel's (review, 2026-12-17:
         api/public/answers.js did). Empty when no feed covers the window. */
      job_platforms: feedPlatforms,
      /* The span every figure above is actually over, which is the
         availability feed's own reach inside the window rather than the window
         the reader picked. A page that prints a rate has to be able to say
         what it divided by. */
      measured: span && span.from_at ? {
        /* Dubai days, not UTC days — the same clock `days` beside them counts on.
           ─────────────────────────────────────────────────────────────────────
           from_at/to_at are min(at)/max(at) over driver_timeline_event.at, a
           bare timestamptz (sql/schema_v37.sql:29): no to_char, no ::text, so
           node-postgres hands back a Date, and the iso() helper that stood
           above (gone since CAL-T4) turned an INSTANT into its UTC calendar day. `days` in the same row is
           count(DISTINCT (at AT TIME ZONE 'Asia/Dubai')::date) — Dubai days.
           Two clocks in one object, and production printed the contradiction:
           GET /api/supply/balance?from=2026-07-28&to=2026-07-29 answered
           {"from":"2026-07-28","to":"2026-07-28","days":2}, a span of one day
           beside a count of two, and ?to=2026-08-01 answered 07-28 → 07-31
           with days 5. Anything from 20:00 UTC onward is already tomorrow in
           Dubai, which is where max(at) fell.
           dubaiIso() applies src/util.js's constant +04:00 — the same shift
           Postgres's AT TIME ZONE 'Asia/Dubai' applies, since Dubai has had no
           daylight saving since 1990 — so the printed span and the count beside
           it can no longer disagree. */
        from: dubaiIso(span.from_at),
        to: dubaiIso(span.to_at),
        days: span.days,
        /* True when the reader asked for more than the feed can answer, which
           is the case the pages have to caption.
           Both sides have to be on ONE clock. p[0] is a Dubai calendar date
           string from winDays (api/server.js range → api/window.js), which
           the old iso()'s String(v) branch passed through untouched, while the left
           side was the UTC day of an instant — and the UTC day of an instant
           is never LATER than its Dubai day, so the error could only bias this
           flag toward false. That suppresses "Availability is only reported
           from …" (api/public/supply.js:151-156, api/public/optimise.js:117)
           in exactly the boundary case the caption exists for. */
        narrower_than_window: dubaiIso(span.from_at) > String(p[0]).slice(0, 10),
      } : null,
      /* In the words of the page that prints it (side stage, 2026-12-25). It
         said "attributed", "identical slots" and "PER OCCURRENCE". */
      basis: 'A shift is shared out over the hours it was worked in, not counted in the hour it '
        + 'began, and a trip is shared out the same way, so idle time is one less the other, hour '
        + 'by hour. A figure for one hour is for one typical day of that weekday: 30 days hold five '
        + 'of two weekdays and four of the others, and adding them up would make those two look '
        + 'busier for the calendar’s reasons.'
        /* The job half's basis, said on the page (CAL-T3): which channels the
           time on a job and the jobs are counted over, read from the feed. */
        + (feedPlatforms.length
          ? ` Time on a trip and the bookings are ${feedPlatforms.map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(' and ')}`
            + `’s bookings only — the ${feedPlatforms.length === 1 ? 'platform that reports' : 'platforms that report'} when a driver is online. A booking on `
            + 'another platform is not taken off these online hours, so a driver who takes one '
            + 'while still online here counts as idle for that time.'
          : ''),
    });
  }));

  /* ── where: how long the wait is after a dropoff in each area ──────────── */
  /* Where the cars should BE, and when.
     ─────────────────────────────────────────────────────────────────────
     /api/supply/balance answers WHEN the fleet is over-supplied and
     /api/supply/areas answers WHERE a driver waits, and neither answers the
     question the operator actually has, which is both at once: at 17:00 on a
     Thursday, which areas are producing work that no car is already standing
     in?

     The join that makes it answerable is arrivals against departures in the
     SAME place one hour apart. A trip that ends in an area leaves a car
     there; a trip that starts in that area an hour later can use it. Where
     departures exceed the arrivals before them, the difference is cars
     driving in empty — which is the deadhead the corporate page already
     measures, here attributed to a place and an hour so it can be pre-empted
     rather than reported.

     Three things this is careful not to claim:

       · the area is parsed from address text, the same second dash-separated
         segment /api/geo/corridors uses. It is a community, not a polygon,
         and rows whose address does not carry one are excluded rather than
         bucketed into a fake area that would then rank.
       · a car that ended a trip in an area may have left it for reasons this
         cannot see. The arrival count is an UPPER bound on cars available,
         so the gap it implies is a lower bound — the honest direction.
       · bookings only. An FMS row is the tracker's record of a journey a ride
         platform already reported, and counting it would double every place. */
  app.get('/api/optimise', wrap(async (req, res) => {
    const p = range(req);
    const rows = await q(
      `WITH t AS (
         SELECT requested_at AT TIME ZONE 'Asia/Dubai' AS s,
                ended_at AT TIME ZONE 'Asia/Dubai' AS e,
                ${areaOf('pickup_addr')} AS from_area,
                ${areaOf('dropoff_addr')} AS to_area,
                price, has_fare
           FROM trip_norm
          WHERE ${FB} AND is_booking),
       pick AS (
         SELECT from_area AS area, extract(dow FROM s)::int AS dow,
                extract(hour FROM s)::int AS h, count(*)::int AS pickups,
                /* Over the bookings that CARRY a fare, and the count beside
                   it. A place-hour of Uber work has no price on any row, and
                   averaging across the priced and the unpriced answered
                   "AED 0" — which reads as "this place earns nothing" rather
                   than "nothing here reported a price". */
                round(avg(price) FILTER (WHERE has_fare)::numeric, 1) AS avg_fare,
                count(*) FILTER (WHERE has_fare)::int AS priced_pickups
           FROM t WHERE from_area IS NOT NULL GROUP BY 1, 2, 3),
       /* Shifted an hour forward: a car that arrives at 16:00 is the car
          available to a 17:00 booking, and comparing the two hours as if they
          were the same one understates every evening peak. */
       arrive AS (
         SELECT to_area AS area, extract(dow FROM e + interval '1 hour')::int AS dow,
                extract(hour FROM e + interval '1 hour')::int AS h, count(*)::int AS arrivals
           FROM t WHERE to_area IS NOT NULL AND e IS NOT NULL GROUP BY 1, 2, 3),
       /* How many times this weekday-hour happened in the window, so a slot
          is a RATE rather than a count that rewards the longer window. */
       /* Every Dubai hour of the window's Dubai days: 00:00 on the first to
          23:00 on the last. This read $1::timestamptz AT TIME ZONE
          'Asia/Dubai', which in production's GMT session is UTC midnight
          moved onto the Dubai clock — 04:00 on the first day to 04:00 on the
          last — so on ?from=2026-11-01&to=2026-11-30 Monday 05:00–23:00 held
          four occurrences against five Mondays of pickups, and every one of
          those slots' rates read 25% high (the same clock slip as CAL-T4 in
          /api/supply/balance above). Calendar arithmetic on local timestamps
          is the same in every session time zone.
          ...AND NO LATER THAN THE HOUR UNDER WAY (review of CAL-T4,
          2026-12-17). Run to 23:00 on the last day, the series counted hours
          that have not happened yet whenever the window ends today — the
          default, since every range chip ends today — so each weekday-hour of
          today after now had one occurrence more than it had pickups for, and
          its rate read 20–25% low on a 30-day window (one in five Thursdays
          that had not been driven yet). Capped at the current Dubai hour, a
          slot is divided by the times it has actually occurred; the hour in
          progress counts, as its pickups so far do. */
       occ AS (
         SELECT extract(dow FROM g)::int AS dow, extract(hour FROM g)::int AS h,
                count(*)::int AS occurrences
           FROM generate_series($1::date::timestamp,
                                least($2::date::timestamp + interval '23 hours',
                                      date_trunc('hour', now() AT TIME ZONE 'Asia/Dubai')),
                                interval '1 hour') AS g
          GROUP BY 1, 2)
       SELECT coalesce(p.area, a.area) AS area,
              coalesce(p.dow, a.dow) AS dow, coalesce(p.h, a.h) AS h,
              coalesce(p.pickups, 0) AS pickups,
              coalesce(a.arrivals, 0) AS arrivals,
              p.avg_fare, p.priced_pickups,
              o.occurrences
         FROM pick p
         FULL OUTER JOIN arrive a ON a.area = p.area AND a.dow = p.dow AND a.h = p.h
         LEFT JOIN occ o ON o.dow = coalesce(p.dow, a.dow) AND o.h = coalesce(p.h, a.h)
        WHERE coalesce(p.pickups, 0) + coalesce(a.arrivals, 0) >= 3
        ORDER BY coalesce(p.pickups, 0) DESC`, p);

    const num = (v) => (v == null ? null : Number(v));
    const slots = rows.map((r) => {
      const occ = Math.max(1, num(r.occurrences) || 1);
      const pickups = num(r.pickups) || 0;
      const arrivals = num(r.arrivals) || 0;
      return {
        area: r.area, dow: num(r.dow), h: num(r.h), occurrences: occ,
        pickups, arrivals,
        /* Positive: work starts here that no car was already standing in. */
        gap: pickups - arrivals,
        per_occurrence: Math.round((pickups / occ) * 100) / 100,
        avg_fare: num(r.avg_fare),
        priced_pickups: num(r.priced_pickups),
      };
    });

    /* The ranking the board asks for: the place-hours where the fleet is
       driving in empty most often. Sorted by the gap PER OCCURRENCE, because
       a slot that happens four times in a month and a slot that happens
       thirty times are not the same opportunity at the same total. */
    const movesAll = slots
      .filter((s2) => s2.gap > 0 && s2.pickups >= 4)
      .map((s2) => ({
        ...s2,
        gap_per_occurrence: Math.round((s2.gap / s2.occurrences) * 100) / 100,
        /* A week's worth, which is the unit a rota is written in. */
        weekly: Math.round((s2.gap / s2.occurrences) * 100) / 100,
      }))
      .sort((a, b) => b.gap_per_occurrence - a.gap_per_occurrence);
    const moves = movesAll.slice(0, 40);

    /* And the other side of the same coin: where cars land and nothing
       starts. That is where the idle hours are actually being spent. */
    const surplusAll = slots
      .filter((s2) => s2.gap < 0 && s2.arrivals >= 4)
      .map((s2) => ({ ...s2, idle_per_occurrence: Math.round((-s2.gap / s2.occurrences) * 100) / 100 }))
      .sort((a, b) => b.idle_per_occurrence - a.idle_per_occurrence);
    const surplus = surplusAll.slice(0, 20);

    /* The measurement that cannot be fooled by an address book.
       ─────────────────────────────────────────────────────────────────────
       The area arithmetic above ranked Al Garhoud as the fleet's worst
       shortfall and Dubai Int'l Airport as its largest surplus, for every
       hour of every day — which reads as "move the cars from the airport to
       the airport", because Terminal 1 and 3 stand IN Al Garhoud and the two
       providers write the same place two different ways. An area parsed from
       text cannot know that, and no amount of counting fixes it.

       A CAR knows. Take each vehicle's trips in order: the minutes between
       one drop-off and its next pick-up is that vehicle's idle gap, measured
       without reference to what either place was called. Where the gap is
       long, the car is waiting. Where it is short, the last drop-off left it
       somewhere with work — which is the definition of a good position and
       the only one this data can honestly support.

       Capped at four hours: a longer gap is a shift ending, not a car
       waiting for a fare, and averaging the two together turns every
       overnight break into a repositioning problem. */
    const chains = await q(
      `WITH t AS (
         SELECT plate,
                requested_at AT TIME ZONE 'Asia/Dubai' AS s,
                ended_at AT TIME ZONE 'Asia/Dubai' AS e,
                ${areaOf('dropoff_addr')} AS to_area
           FROM trip_norm
          WHERE ${FB} AND is_booking AND plate IS NOT NULL AND ended_at IS NOT NULL),
       chain AS (
         SELECT plate, to_area AS area, e,
                lead(s) OVER (PARTITION BY plate ORDER BY e) AS next_s
           FROM t),
       gaps AS (
         SELECT area, extract(dow FROM e)::int AS dow, extract(hour FROM e)::int AS h,
                extract(epoch FROM (next_s - e)) / 60 AS wait_min
           FROM chain
          WHERE next_s IS NOT NULL AND next_s > e AND area IS NOT NULL
            AND next_s - e <= interval '4 hours'),
       slot AS (
         SELECT area, dow, h, count(*)::int AS handovers,
                round(percentile_cont(0.5) WITHIN GROUP (ORDER BY wait_min)::numeric, 0) AS median_wait_min,
                round(sum(wait_min)::numeric / 60, 1) AS idle_h,
                sum(wait_min) AS idle_min
           FROM gaps GROUP BY 1, 2, 3 HAVING count(*) >= 3)
       SELECT s.area, s.dow, s.h, s.handovers, s.median_wait_min, s.idle_h,
              /* THE MEDIAN OF THE WAITS, NOT A MEAN OF MEDIANS (side stage,
                 2026-12-25). median_wait_overall was each area-and-hour's own
                 median averaged by how many waits it held. That is a mean, and
                 no wait need be shorter than it for half of them: the page
                 calls the figure "Median wait", which says half are. Computed
                 here over the same waits the hours are summed over (the slots
                 with three or more), so the figure and its label agree. */
              (SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY g.wait_min)::numeric, 0)
                 FROM gaps g JOIN slot k ON k.area = g.area AND k.dow = g.dow AND k.h = g.h) AS median_all
         FROM slot s
        ORDER BY s.idle_min DESC`, p);

    const sites = chargingSites();
    const waits = chains.map((r) => ({
      area: r.area, dow: num(r.dow), h: num(r.h),
      handovers: num(r.handovers),
      median_wait_min: num(r.median_wait_min),
      idle_h: num(r.idle_h),
      /* True where the AREA holds a charger, which is not the same as this
         car having been plugged in. Named `charging_site`, not `charging`,
         so nothing downstream can read it as a measurement. */
      charging_site: chargingSiteOf(r.area, sites),
    }));
    const totalIdle = waits.reduce((a, x) => a + (x.idle_h || 0), 0);
    const chargeIdle = waits.filter((x) => x.charging_site)
      .reduce((a, x) => a + (x.idle_h || 0), 0);
    const totalHandovers = waits.reduce((a, x) => a + x.handovers, 0);

    const totalPickups = slots.reduce((a, x) => a + x.pickups, 0);
    /* EVERY AREA AND HOUR THAT RAN SHORT, NOT THE FORTY LISTED (side stage,
       2026-12-25). This summed `moves`, which is cut to its 40 worst rows,
       and divided by the bookings of every area and hour: a numerator from 40
       rows over a denominator from 3,354. Production, 26 Nov to 25 Dec 2026:
       775 of 13,448 (5.8%) where the same definition over every row is 5,925
       (44.1%). The page printed the 5.8% as "bookings where no car waited".
       Still a count of bookings beyond the cars that finished there in the
       hour before, so it says nothing of a car that had stood there longer. */
    const totalGap = slots.reduce((a, x) => a + Math.max(0, x.gap), 0);
    res.json({
      window: [p[0], p[1]],
      areas_seen: new Set(slots.map((x) => x.area)).size,
      slots_seen: slots.length,
      placed_bookings: totalPickups,
      empty_arrivals: totalGap,
      empty_arrival_pct: totalPickups ? Math.round((totalGap / totalPickups) * 1000) / 10 : null,
      /* The headline the whole page exists for: hours a car spent between
         jobs, and where. Trips are what a fleet sells; this is what it pays
         for and does not sell. */
      idle_h_between_jobs: Math.round(totalIdle * 10) / 10,
      /* The share of that idle standing somewhere with a charger. An upper
         bound on charging, and a floor on how much of the ranking above is
         about refuelling rather than about waiting for work. */
      charging_sites: sites.map((s2) => s2.label),
      /* Where a site is written more than one way, the page has to say so —
         a reader looking at twenty rows labelled with the alias would
         otherwise read them as pure waiting. */
      charging_aliases: sites.filter((s2) => s2.names.length > 1)
        .map((s2) => ({ site: s2.label, written: s2.names })),
      idle_h_at_charging_sites: Math.round(chargeIdle * 10) / 10,
      idle_h_charging_pct: totalIdle ? Math.round((chargeIdle / totalIdle) * 1000) / 10 : null,
      handovers: totalHandovers,
      median_wait_overall: chains.length ? num(chains[0].median_all) : null,
      /* Ranked by idle hours, which is the quantity a rota can actually
         reduce — a long median in a place with three handovers is a story
         about three cars. */
      waits: waits.slice(0, 40),
      moves,
      surplus,
      slots,
      /* Every ranking above is a head, not a census. A reader who sees forty
         rows has no way to know whether that is the whole fleet or the worst
         forty of six hundred, and the difference changes what the ranking
         means — so each list names the population it was cut from. */
      totals: {
        waits: waits.length,
        moves: movesAll.length,
        surplus: surplusAll.length,
        slots: slots.length,
      },
      shown: {
        waits: Math.min(waits.length, 40),
        moves: moves.length,
        surplus: surplus.length,
        slots: slots.length,
      },
      note: 'An area is the second dash-separated segment of the address text, not a polygon, and '
        + 'two providers can write one place two ways — Terminal 3 is addressed both as Dubai '
        + "Int'l Airport and as Al Garhoud, so `moves` and `surplus` will rank them against each "
        + 'other as though they were different places. `waits` does not have that problem: it '
        + "follows each VEHICLE from one drop-off to its next pick-up, so it measures the car's "
        + 'own idle time without reference to what either place was called. Gaps over four hours '
        + 'are excluded as shift ends rather than waiting. Rows in an area that '
        + 'holds a charging station carry `charging_site`, naming that site: this '
        + 'fleet is largely electric, so idle time there is an upper bound that '
        + 'mixes waiting with refuelling, and it is a name match on the address, '
        + 'not a geofence and not a plug event. `charging_aliases` lists any site '
        + 'written more than one way — the airport charger is reached under both '
        + "\"Al Garhoud\" and \"Dubai Int'l Airport\", so rows under either name "
        + 'are attributed to it.',
    });
  }));

  app.get('/api/supply/areas', wrap(async (req, res) => {
    const p = range(req);
    const rows = await q(
      `WITH j AS (
         SELECT driver_ext_id,
                coalesce(${areaOf('dropoff_addr')}, '(unrecorded)') AS area,
                ended_at,
                lead(requested_at) OVER (PARTITION BY driver_ext_id ORDER BY requested_at) AS next_at
           FROM trip_norm
          WHERE ${FB} AND is_booking AND ended_at IS NOT NULL
            AND coalesce(btrim(driver_ext_id), '') <> ''),
       gaps AS (
         SELECT area, extract(epoch FROM (next_at - ended_at))/60 AS wait_min
           FROM j
          WHERE next_at IS NOT NULL AND next_at > ended_at
            /* A gap longer than six hours is a shift ending, not a wait for
               work. Counting those would rank an area by who goes home there. */
            AND next_at - ended_at < interval '6 hours')
       SELECT area,
              count(*)::int AS waits,
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY wait_min)::numeric, 0) AS median_wait_min,
              round(avg(wait_min)::numeric, 0) AS mean_wait_min,
              round(sum(wait_min)::numeric / 60, 1) AS waiting_h
         FROM gaps GROUP BY 1
        HAVING count(*) >= 5
        ORDER BY sum(wait_min) DESC`, p);
    res.json({
      areas: rows,
      basis: 'From a drop-off to the next request on the same driver account. The area is where '
        + 'the last trip ended, which stands in for where the driver waited: no feed says where '
        + 'he stood. Gaps of six hours or more are left out, because the shift had ended, and an '
        + 'area needs five waits to be listed.',
    });
  }));
}

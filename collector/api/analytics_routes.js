/* Commercial analytics — the questions an operator asks that the trip table
   already contains the answer to, and nothing was reading.
   ──────────────────────────────────────────────────────────────────────────
   Everything here is built on `trip_ext` (sql/schema_v9.sql). Three rules hold
   across every endpoint, because breaking any of them is how this dashboard
   previously produced numbers that were not true:

   1. MONEY RATIOS ONLY OVER PRICED ROWS. The Uber trip export carries no fare
      column, so 30,330 of the fleet's trips have a NULL price. Dividing total
      revenue by total trips answered "what is the average fare" with a number
      four times too small. Every money figure below states its denominator.

   2. A COMPLIMENTARY RIDE IS NOT A ZERO-PRICE SALE. `foc-complimentary` rides
      have cost 0. Counted as sales they drag the average fare down; excluded
      entirely they hide a real cost. They are counted as trips, excluded from
      price averages, and reported on their own.

   3. NULL IS NOT ZERO. `deadhead_km` exists only on the hotel channel, which
      is the only source that records where the driver set off from. Everywhere
      else it is unmeasured, and an unmeasured approach leg is never charted as
      a zero-kilometre one. */
import { dubaiDay, winDays } from './window.js';
import { cardNet, dubaiToday } from '../src/card_notes.js';
import { custodyOverWindow, custodyCountOverWindow, peopleCount, personKey, personKeyStored, NAMED } from './custody_sql.js';
import { spanGaps, lastWholeDay, dayAnswer } from './coverage_gaps.js';
import { filedStatement, runningWeekSql, runningWeekOf } from './statement_fill_sql.js';
import { onlyFleet } from './access/one_fleet.js';
import { readProbe } from '../src/provider_fields.js';

/* A number that lives in a JSON blob is a number a provider can change into a
   word without telling us. Every numeric read out of `raw` is guarded, because
   an unguarded cast fails the whole query for every driver the moment one row
   is malformed. */
const J = (key) => `CASE WHEN raw ->> '${key}' ~ '^-?[0-9]+(\\.[0-9]+)?$'
                         THEN (raw ->> '${key}')::numeric END`;

const NUM = (v) => (v == null ? null : Number(v));
const round = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? null
  : Math.round(Number(v) * 10 ** d) / 10 ** d);
const share = (n, total) => (total ? round((n / total) * 100, 1) : null);

/* An address here is a formatted string, not a structured place, and picking
   the area out of it is one rule that lives in sql/schema_v67.sql as
   place_area() so the read API, the gazetteer builder and any future caller
   cannot drift apart on what "area" means.

   It used to be the SECOND dash-separated segment, and that was wrong in a way
   the Territory tab rendered under the heading "area". Measured against real
   production addresses on 2026-09-07:

     Cluster T - Al Thanyah Fifth - Jumeirah Lakes Towers - Dubai - UAE
       second segment: "Al Thanyah Fifth"        (a sub-community)
     4538+544 - Al Falak St - Al Safouh Second - Dubai Internet City - Dubai - UAE
       second segment: "Al Falak St"             (a street)
     Sheraton Hotel, Mall of The Emirates - Level 2 - Sheikh Zayed Rd -
       Al Barsha First - Al Barsha - Dubai - UAE
       second segment: "Level 2"                 (a floor of a hotel)

   place_area() takes the third segment from the END — the one before city and
   country — which on those three is "Jumeirah Lakes Towers", "Dubai Internet
   City" and "Al Barsha". Counting from the end is also what survives an
   address that is not in English, and a meaningful share of them are not:

     Boulevard Street - برج خليفة - Burj Residence Phase I & II - دبي - 阿拉伯联合酋长国

   The whole reasoning, and what NULL means, is in the migration. */
export const areaOf = (col) => `place_area(${col})`;

/* Which properties run an approval workflow at all, in ONE definition.
   ─────────────────────────────────────────────────────────────────────────
   A missing or ungranted authorisation is evidence of something only at a
   property whose own workflow requires one — measured on production on
   2026-09-05, one of the six hotel properties declares partner.approval_required
   and the other five do not, and without the qualifier the leakage category
   fired on 87% of every booking on the channel. The predicate and the shape of
   the property list were written inside the leakage handler and the Overview
   summary needed both as well; a second copy of a rule this load-bearing is a
   second copy to drift, so they live here and each route reads them. */
const REQUIRES_APPROVAL = `partner_id IN (
  SELECT partner_id FROM partner WHERE platform = 'hotel' AND approval_required)`;

/** How many hotel properties require an authorisation, how many have said
    either way, and how many there are. The three counts a page needs to tell
    "nobody requires one" from "nobody has told us" from "one does and it is
    being ignored" — never one number standing in for all three. */
const approvalShape = async (q) => (await q(
  `SELECT count(*) FILTER (WHERE approval_required)::int requiring,
          count(*) FILTER (WHERE approval_required IS NOT NULL)::int declared,
          count(*)::int properties
   FROM partner WHERE platform = 'hotel'`))[0]
  || { requiring: 0, declared: 0, properties: 0 };

export function analyticsRoutes(app, { q, wrap, range, F, FB }) {
  /* ───────────────────────── settlement ─────────────────────────
     Who settles the fare, and when. */

  app.get('/api/settlement/mix', wrap(async (req, res) => {
    const p = range(req);
    const rows = await q(
      `SELECT settlement_class, platform,
              count(*)::int trips,
              count(*) FILTER (WHERE price IS NOT NULL AND NOT is_complimentary)::int priced_trips,
              sum(price) FILTER (WHERE NOT is_complimentary) AS revenue,
              sum(distance_km) FILTER (WHERE has_distance) AS km,
              count(*) FILTER (WHERE is_complimentary)::int foc_trips,
              min(requested_at) first_at, max(requested_at) last_at
       FROM trip_ext WHERE ${FB}
       GROUP BY 1, 2`, p);
    /* The hotel's COMPLETED fares paid on the driver's own card machine
       (pos-driver, classed 'card' above) — as the driver page counts them — for
       the Finance tile "Cash trips (including POS)"
       (the operator, 2026-11-24: every cash trip, whichever way the rider paid
       at the car; POS goes straight to the bank). */
    const [posRow] = await q(
      `SELECT count(*)::int trips,
              count(*) FILTER (WHERE price IS NOT NULL AND NOT is_complimentary)::int priced_trips,
              sum(price) FILTER (WHERE NOT is_complimentary) AS revenue
         FROM trip_ext WHERE ${FB} AND lower(coalesce(payment_type, '')) = 'pos-driver' AND outcome = 'completed'`, p);
    /* And the card payments (Network International) that paid cash trips over
       the same days, from 1 Aug 2026 (src/card_notes.js) — with the hotel's
       card-machine fares, the POS payments that come into the bank, which the
       Finance page adds to Bank collection (the operator, 2026-11-24: "Bank
       Collection should add POS payment as well, as that comes into the
       bank"). A card payment is placed on a person, not a fleet or a
       platform, so a filtered page says it cannot split it. */
    let posCard = { on_cash: null, from: null, to: null, absent: null };
    if (req.query.fleet || req.query.platform) {
      posCard.absent = 'card payments are placed on a person, not on a fleet or a platform, so they are not split here';
    } else {
      const [wf, wt] = winDays(req);
      const net = await cardNet(q, null, { from: wf, to: [wt, dubaiToday()].sort()[0] })
        .catch((e) => ({ by: new Map(), absent: `the card payments could not be read (${String(e.message || e).slice(0, 120)})` }));
      posCard = net.absent ? { on_cash: null, from: null, to: null, absent: net.absent }
        : { on_cash: round([...net.by.values()].reduce((a, r) => a + (r.on_cash || 0), 0), 2), from: net.from, to: net.card_to, absent: null };
      /* CARD THAT COULD NOT BE PLACED (2026-12-17, CAL-C6). A card payment
         comes off a driver's cash only once it is placed on a person; one on
         a terminal with no driver, or on an Emirates ID no person holds, is
         taken off nobody. The driver tile says "at most" for a driver whose
         card part is unknown (CARD-3b/3c); the fleet figure said nothing,
         and in November 2026 AED 22,043.80 of card (278 payments) sat
         unplaced beside a Cash in hand shown as exact. So it is measured over
         the same days the card was taken off for, and the figure becomes AT
         MOST when any is there (the Deposits page lists them to place). */
      if (!net.absent && net.from && net.card_to) {
        const [u] = await q(`SELECT count(*)::int AS n, coalesce(sum(p.amount) FILTER (WHERE p.amount > 0), 0)::float AS amount
            FROM card_payment p LEFT JOIN card_id_person m ON m.emirates_id = p.emirates_id
           WHERE p.txn_day BETWEEN $1::date AND $2::date AND m.person_id IS NULL AND p.amount > 0`, [net.from, net.card_to]);
        posCard.unplaced = { payments: u?.n || 0, amount: round(NUM(u?.amount) || 0, 2) };
      }
    }
    /* CASH IN HAND, the fleet's (the operator, 2026-11-24: "add Cash In Hand
       to the Finance page too"): the driver tile's definition summed over the
       fleet — the drivers' own cash trips (trip_cash: completed, cash and
       cash-driver, the platform's own cash figure where it filed one) less
       what card payments (POS) paid of them, from 1 Aug 2026. Read from
       trip_cash itself (it has no local_day, so not through F), over the same
       Dubai days, platform and fleet. A card part that cannot be split or read
       leaves it a ceiling, said. */
    const [chRow] = await q(
      `SELECT count(*)::int trips, count(*) FILTER (WHERE cash_amount IS NULL)::int unvalued, sum(cash_amount) AS cash
         FROM trip_cash
        WHERE requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
          AND requested_at <  (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
          AND ($3::text IS NULL OR platform = $3) AND ($4::text IS NULL OR fleet_id = $4)`, p);
    const chCash = chRow?.trips && chRow.unvalued < chRow.trips ? round(NUM(chRow.cash) || 0, 2) : (chRow?.trips ? null : 0);
    const cashInHand = { trips: chRow?.trips || 0, unvalued: chRow?.unvalued || 0, cash: chCash,
      card: posCard.on_cash, card_from: posCard.from, card_to: posCard.to, absent: posCard.absent,
      value: chCash == null || posCard.on_cash == null ? null : round(chCash - posCard.on_cash, 2),
      card_unplaced: posCard.unplaced || null,
      at_most: Boolean(posCard.unplaced?.amount > 0) };

    const total = rows.reduce((a, r) => a + r.trips, 0);
    const labelled = rows.filter((r) => r.settlement_class);
    const byClass = new Map();
    for (const r of labelled) {
      const c = byClass.get(r.settlement_class) || {
        settlement_class: r.settlement_class, trips: 0, priced_trips: 0, revenue: 0,
        km: 0, foc_trips: 0, platforms: new Set(), last_at: null,
      };
      c.trips += r.trips; c.priced_trips += r.priced_trips;
      c.revenue += NUM(r.revenue) || 0; c.km += NUM(r.km) || 0;
      c.foc_trips += r.foc_trips; c.platforms.add(r.platform);
      if (!c.last_at || r.last_at > c.last_at) c.last_at = r.last_at;
      byClass.set(r.settlement_class, c);
    }

    res.json({
      total_trips: total,
      unlabelled_trips: rows.filter((r) => !r.settlement_class).reduce((a, r) => a + r.trips, 0),
      unlabelled_platforms: [...new Set(rows.filter((r) => !r.settlement_class).map((r) => r.platform))],
      pos_driver: { trips: posRow?.trips || 0, priced_trips: posRow?.priced_trips || 0,
        revenue: posRow?.priced_trips ? round(NUM(posRow.revenue) || 0, 2) : null },
      pos_card: posCard,
      cash_in_hand: cashInHand,
      classes: [...byClass.values()].map((c) => ({
        settlement_class: c.settlement_class,
        label: LABEL[c.settlement_class] || c.settlement_class,
        meaning: MEANING[c.settlement_class] || null,
        trips: c.trips,
        trip_share_pct: share(c.trips, total),
        priced_trips: c.priced_trips,
        // A revenue figure over a class where nothing is priced is not zero —
        // it is unknown, and saying zero would understate the class.
        revenue: c.priced_trips ? round(c.revenue, 2) : null,
        avg_fare: c.priced_trips ? round(c.revenue / c.priced_trips, 2) : null,
        km: c.km ? round(c.km, 0) : null,
        foc_trips: c.foc_trips,
        platforms: [...c.platforms].sort(),
        last_at: c.last_at,
      })).sort((a, b) => b.trips - a.trips),
    });
  }));

  const LABEL = {
    cash: 'Cash', card: 'Card', wallet: 'Wallet', on_account: 'On account',
    salary: 'Salary deduction', complimentary: 'Complimentary',
    off_platform: 'Settled off-platform', adjustment: 'Adjustment', other: 'Other',
  };
  const MEANING = {
    cash: 'The driver was handed money and is holding it until it is banked.',
    card: 'Cleared through a card processor at the end of the ride.',
    wallet: 'Apple Pay, Google Pay, PayPal and equivalents — cleared, no cash risk.',
    on_account: 'Charged to the room or the property. Outstanding until the hotel settles.',
    salary: 'Posted against an employee’s salary. Outstanding until payroll runs.',
    complimentary: 'Given away. Costs a driver-hour and fuel, earns nothing.',
    /* This used to end "the export gives no further detail", which was true of
       the trip export and is no longer true of the record. The payments report
       prices these rides like any other: 475 of Ecosine's 505 off-platform
       trips for 24-30 August 2026 carry a fare, AED 28,205 at an average of
       AED 59.38 — HIGHER than card (56.56) or cash (52.18) — with nothing
       collected in cash and Uber's usual 25% service fee taken out of them.
       So it is a settlement route, and one Uber pays for. */
    off_platform: 'Uber settled the fare outside the app. It is a paid, commissioned ride like '
      + 'any other — the payments report prices these at a slightly HIGHER average fare than '
      + 'card or cash, with no cash collected — so it is a settlement route and not unpaid work.',
    adjustment: 'A derived charge — split fare, credit or correction.',
  };

  /* Cash in drivers' hands. The count is knowable on every channel; the VALUE
     is knowable only where a fare has been collected for the trip. That used
     to mean "not Uber", which is most of the fleet. It now means "not Uber
     YET": REPORT_TYPE_PAYMENTS_ORDER prices them and the backfill is walking
     the weeks, so this figure fills in behind it. The route already reports
     priced_cash_trips against cash_trips per row and says so in words rather
     than assuming either state. */
  app.get('/api/settlement/cash-exposure', wrap(async (req, res) => {
    const p = range(req);
    /* Grouped once, with the fleet-wide totals riding on the rows.
       ─────────────────────────────────────────────────────────────────────
       This asked the same question of the same window twice over: once for the
       two hundred drivers the page lists, and again for the totals printed
       underneath them — a second statement that scanned trip_ext once for the
       sums and grouped it all over again, inside itself, for the driver count.
       Three passes where the data supports one. Cold at a wide window the pair
       took about thirty-five seconds, close enough to the gateway's own
       patience that the Settlement page was one slow morning from showing
       nothing at all.

       So the window is aggregated once and the totals are read off that same
       result. The window aggregates below run over every holder the CTE
       produced, before ORDER BY and LIMIT reduce it to a page, which is the
       whole point of them being here: "AED x is in drivers' hands" is a figure
       somebody sizes a cash control on, and summing the visible page
       understates it by exactly the tail nobody is watching. The driver count
       has the same problem and is the likelier of the two to be wrong first,
       because a fleet has more drivers than it has drivers worth listing.

       That count is over the SAME grouping the list uses, not over DISTINCT
       driver_ext_id. Those differ whenever one person appears both with and
       without a platform id, and a tile reading 4 above a list of 5 rows is a
       contradiction on screen — worse than either number being slightly off.
       Being the CTE's own row count it can no longer drift from the list it
       describes, which the separate statement could always have done. */
    const rows = await q(
      /* FROM trip_cash, the house rule for "cash in a hand" (2026-12-17,
         CAL-C1). This read trip_ext WHERE driver_holds_cash with no
         completed filter and summed the fare: in November 2026 it counted
         4,380 "cash bookings" (1,019 of them cancelled, which put no cash
         in any hand), valued Uber at the fare instead of Uber's own
         cash-collected figure (205,596.05 against the 222,177.90 the driver
         page, Finance and the 05:00 text all use), and called the 848
         unpriced ones — every one a booking that never ran — "a channel that
         does not report a fare". trip_cash is completed trips only, valued
         at the platform's own cash figure where there is one, windowed here
         on the same Dubai days, platform and fleet as the Finance tile's
         Cash in hand (it has no local_day, so not through the F/FB filter). */
      `WITH holders AS (
         SELECT coalesce(driver_name, '(unnamed)') driver_name, driver_ext_id,
                count(*)::int cash_trips,
                count(*) FILTER (WHERE cash_amount IS NOT NULL)::int priced_cash_trips,
                sum(cash_amount) AS cash_value,
                /* The unpriced ones by platform, for the caveat's true
                   reason — in this one pass (test/aggregates: the window is
                   aggregated once). */
                count(*) FILTER (WHERE cash_amount IS NULL AND platform = 'uber')::int  AS _unv_uber,
                count(*) FILTER (WHERE cash_amount IS NULL AND platform = 'bolt')::int  AS _unv_bolt,
                count(*) FILTER (WHERE cash_amount IS NULL AND platform = 'yango')::int AS _unv_yango,
                count(*) FILTER (WHERE cash_amount IS NULL AND platform = 'hotel')::int AS _unv_hotel,
                array_agg(DISTINCT platform) platforms,
                array_remove(array_agg(DISTINCT plate), NULL) plates,
                max(requested_at) last_cash_trip,
                /* The normalised name, folded ONCE per holder.
                   ────────────────────────────────────────────────────────
                   This was computed inside the lateral below, which means it
                   was recomputed for every row of driver_statement_day the
                   lateral scanned, for every holder — on production that is
                   about four hundred people against a year of statement days,
                   so a regexp_replace ran tens of millions of times to answer
                   one page. Measured 2026-09-07 on the default (all-time)
                   window: 97 and 102 seconds on two runs, and a 500 from the
                   gateway on a third, which is what this page actually served
                   the first time it was asked today.

                   Folding it here changes no figure — it is the same
                   expression against the same column — and it is the only
                   place it can be folded, because a LATERAL cannot see a
                   sibling's output. */
                lower(regexp_replace(coalesce(driver_name, '(unnamed)'), '\\s+', ' ', 'g')) AS _nk,
                /* The PERSON behind this row, folded ONCE per holder, beside
                   the name fold above and for the same reason it is up here
                   rather than in the lateral.
                   ────────────────────────────────────────────────────────
                   trip_ext does NOT carry person_key: sql/schema_v62.sql builds
                   it over trip_norm, a view whose star was frozen in
                   sql/schema_v18.sql before the column existed. So this is
                   personKey(), the COMPUTED form — the same value the stored
                   column holds (test/person_key.test.mjs) and carrying
                   identityCase, so the verified merge register applies and
                   "Aliyan khalil" and "Raja Aliyan Khalil Raja Khalil Ahmed"
                   fold together where no spelling rule could.

                   It is a function of the grouping key, so max() is choosing
                   between identical values, and it is evaluated once per holder
                   here rather than once per statement-day inside the lateral —
                   which is the whole point of the paragraph above. */
                max(${personKey()}) AS _pk
           FROM trip_cash
          WHERE requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
            AND requested_at <  (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
            AND ($3::text IS NULL OR platform = $3) AND ($4::text IS NULL OR fleet_id = $4)
          GROUP BY 1, 2),
       /* HOW MANY PEOPLE, beside how many rows.
          ──────────────────────────────────────────────────────────────
          THE DEFECT. The tile above this list reads "Drivers holding cash"
          and its value was count(*) over holders — one row per
          (driver_name, driver_ext_id). Over from=2026-06-01&to=2026-09-16
          that answered 252 on a fleet where /api/kpis counts 151 people who
          drove, and of the 200 rows this endpoint returns only 126 are
          distinct people (1.59x). 62 people appear two or three times.

          Keeping both ROWS is deliberate and the block below says why: the
          statement is filed under the NAME, both spellings match it, and
          blanking one would hide the money from whichever spelling the reader
          searched for. What was never defensible is the COUNT over them. The
          rows stay; the tile now counts people.

          It matters for more than the tile. AED 233,665 of the AED 361,489 of
          known cash — 64.6% — sits on people split across two or three rows,
          so no row shows what any of them is actually holding: Kashif Ali
          Ayyub Khan appears three times at AED 5,016 + 1,685 + 1,163 instead
          of once at 7,864. statement_name_rows already tells a row it shares
          its statement; person_rows now tells it how many rows are the same
          HUMAN, which is the stronger statement and the one the register
          knows.

          A separate CTE rather than a window function: count(DISTINCT ...)
          OVER () is not a thing Postgres will do, and the alternative — a
          second statement — is exactly the extra scan the block above this
          query spent thirty-five seconds removing. holders is already
          materialised, so this is a pass over a few hundred rows. */
       people_tot AS (
         SELECT count(DISTINCT coalesce(nullif(h._pk, ''), h.driver_ext_id, h.driver_name))::int n
           FROM holders h),
       joined AS (
         SELECT h.*, s.statement_cash, s.statement_days
         FROM holders h
         /* WHO is holding it, not just how much of it we can price.
            ──────────────────────────────────────────────────────────────
            cash_value above is sum(trip.price) over the cash bookings that
            carry a fare, and Uber's export carries none — so on production
            5,860 of 6,294 cash bookings had no figure and the Value column
            read "—" for 106 of the 140 people on the list. The page already
            showed a fleet-level "Cash the platforms report" tile from the
            payout statements; the per-person figure behind it was never
            joined, so an operator could see that AED 1.5m of cash existed and
            not which drivers were holding it, which is the only question this
            page is for.

            driver_statement_day.cash is that figure per driver per day
            (sql/schema_v25.sql:41). Identity there is the normalised NAME plus
            fleet — the ledger predates our platform ids and its people must
            not vanish for want of a match — so the name is matched first and
            the platform id accepted as well where both sides carry one. Two
            different people sharing a name merge, which happens on this fleet;
            the page says so rather than the number pretending otherwise.

            source <> 'ledger', matching /api/driver/earnings: the operator's
            own import and the platform's statement are two measurements of the
            same cash and adding them counts it twice. */
         LEFT JOIN LATERAL (
           SELECT round(sum(d.cash)::numeric, 2) AS statement_cash,
                  count(DISTINCT d.day)::int     AS statement_days
             FROM driver_statement_day d
            WHERE d.source <> 'ledger' AND NOT d.pseudo AND d.cash IS NOT NULL
              /* Filed statements only (2026-12-17, CAL-M1b): the running
                 week's REST rows carry only the cash taken since the
                 driver's last DAILY payout, spread over seven days — not the
                 cash of his week. The week is named in running_week. */
              AND ${filedStatement('d')}
              AND d.day BETWEEN $1::date AND $2::date
              AND ($3::text IS NULL OR d.platform = $3)
              AND ($4::text IS NULL OR d.fleet_id = $4)
              AND (d.name_key = h._nk
                   OR (h.driver_ext_id IS NOT NULL AND d.driver_ext_id = h.driver_ext_id))
         ) s ON true
       ),
       /* ONE PERSON PER NAME, when the total is taken.
          ──────────────────────────────────────────────────────────────
          holders is grouped by (driver_name, driver_ext_id), and this fleet
          spells one man's name two ways under two ids — "Kashif Ali Ayyub
          khan" and "KASHIF ALI AYYUB KHAN" are both on the production list.
          The statement is filed under the NAME, so both rows match the same
          statement and both SHOULD show it: as far as the statement is
          concerned they are one person, and blanking one of them would hide
          the money from whichever spelling the reader searched for.

          The fleet total is a different question, and summing the rows
          answered it wrong — AED 241,585 against a tile reading AED 234,098,
          a part larger than its whole. It is taken over one row per name.
          _name_rows rides out so a row can say it shares its statement. */
       ranked AS (
         SELECT j.*,
                count(*)     OVER (PARTITION BY j._nk)::int AS _name_rows,
                row_number() OVER (PARTITION BY j._nk ORDER BY j.cash_trips DESC) AS _name_rn,
                /* How many rows on this list are the same PERSON. _name_rows
                   above is the same question asked of the normalised NAME, and
                   the name cannot answer it for the pairs the merge register
                   holds — "Aliyan khalil" and "Raja Aliyan Khalil Raja Khalil
                   Ahmed" are one man and no spelling rule reaches them. */
                count(*) OVER (PARTITION BY coalesce(nullif(j._pk, ''),
                                                     j.driver_ext_id, j.driver_name))::int AS _person_rows
           FROM joined j
       )
       SELECT *,
              (SELECT n FROM people_tot) AS _people,
              count(*) OVER ()::int AS _drivers,
              sum(cash_trips) OVER ()::int AS _cash_trips,
              sum(priced_cash_trips) OVER ()::int AS _priced,
              sum(_unv_uber) OVER ()::int AS _t_unv_uber, sum(_unv_bolt) OVER ()::int AS _t_unv_bolt,
              sum(_unv_yango) OVER ()::int AS _t_unv_yango, sum(_unv_hotel) OVER ()::int AS _t_unv_hotel,
              sum(cash_value) OVER () AS _value,
              sum(statement_cash) FILTER (WHERE _name_rn = 1) OVER () AS _stmt_cash,
              count(statement_cash) FILTER (WHERE _name_rn = 1) OVER ()::int AS _stmt_drivers
         FROM ranked
         ORDER BY cash_trips DESC LIMIT 200`, p);
    const totals = rows.length
      ? { people: rows[0]._people, drivers: rows[0]._drivers, cash_trips: rows[0]._cash_trips,
          priced: rows[0]._priced, value: rows[0]._value,
          stmt_cash: rows[0]._stmt_cash, stmt_drivers: rows[0]._stmt_drivers }
      : { people: 0, drivers: 0, cash_trips: 0, priced: 0, value: null, stmt_cash: null, stmt_drivers: 0 };
    /* Read before the loop below strips the window totals off the rows. */
    const unvaluedBy = Object.fromEntries(['uber', 'bolt', 'yango', 'hotel']
      .map((pl) => [pl, Number(rows[0]?.[`_t_unv_${pl}`]) || 0]).filter(([, n]) => n > 0));
    for (const r of rows) {
      r.statement_name_rows = r._name_rows || 1;
      /* How many rows on this page are this same human. 1 for most people; 2
         or 3 for the 62 the register folds, and those are the rows whose cash
         figure is a fraction of what the person is actually holding. */
      r.person_rows = r._person_rows || 1;
      delete r._people; delete r._drivers; delete r._cash_trips; delete r._priced;
      delete r._value;
      delete r._stmt_cash; delete r._stmt_drivers; delete r._name_rows;
      delete r._name_rn; delete r._nk; delete r._pk; delete r._person_rows;
      for (const pl of ['uber', 'bolt', 'yango', 'hotel']) { delete r[`_unv_${pl}`]; delete r[`_t_unv_${pl}`]; }
    }
    const cashTrips = totals.cash_trips || 0;
    const priced = totals.priced || 0;
    /* WHICH platform's trips have no amount, so the caveat can give each its
       own true reason (the review of the cash fixes, 2026-12-17): on
       production the unvalued completed cash trips were 21 Bolt trips of
       Dec 2024 – Aug 2025, which Bolt will never price, and one Uber trip
       whose payments report had not come yet. */

    res.json({
      unvalued_by_platform: unvaluedBy,
      drivers: rows.map((r) => ({
        ...r, cash_value: r.priced_cash_trips ? round(r.cash_value, 2) : null,
        /* Beside the booking figure, never merged with it: one is the fares of
           the cash bookings that carry one, the other is what the platform's
           statement says the person took. They measure the same cash from two
           sides and adding them counts it twice. */
        statement_cash: r.statement_cash == null ? null : round(r.statement_cash, 2),
        statement_days: r.statement_days ?? 0,
        /* How many rows on this list the statement behind that figure is
           shared with. 1 for almost everybody; 2 where one man's name is
           spelled two ways under two platform ids, which this fleet does. */
        statement_name_rows: r.statement_name_rows || 1,
        value_known_pct: share(r.priced_cash_trips, r.cash_trips),
      })),
      /* PEOPLE holding cash — what the tile says, folded on the register.
         driver_rows is the same population counted as rows of this list, which
         is what `truncated` and the panel heading must compare against: the
         list is rows, so a cap over rows is a fact about rows. Both come back
         and both are named. */
      driver_count: totals.people || 0,
      driver_rows: totals.drivers || 0,
      shown: rows.length,
      truncated: (totals.drivers || 0) > rows.length,
      total_cash_trips: cashTrips,
      total_cash_value_known: priced ? round(NUM(totals.value) || 0, 2) : null,
      /* Over one row per NAME, not per row: see the ranked CTE. Summing the
         column double-counts every man this fleet spells two ways. */
      total_statement_cash: totals.stmt_cash == null ? null : round(NUM(totals.stmt_cash), 2),
      statement_cash_drivers: totals.stmt_drivers || 0,
      /* The days the Statement cash column leaves out, and why (CAL-M1b). */
      running_week: runningWeekOf(await q(runningWeekSql(), p)),
      value_known_pct: share(priced, cashTrips),
      /* The true reason (CAL-C1): a completed cash trip with no figure is
         one whose platform has not priced it yet — Uber publishes the amount
         on its payments report hours after the ride — not a channel that
         never does. */
      caveat: priced < cashTrips
        ? `${(cashTrips - priced).toLocaleString('en-US')} of ${cashTrips.toLocaleString('en-US')} `
          + `completed cash trips have no amount (${Object.entries(unvaluedBy).map(([pl, n]) => `${n} on ${pl}: `
            + (pl === 'uber' ? 'Uber publishes the amount on its payments report hours after the ride'
              : `${pl} sent no price for them`)).join('; ')}), so the value column is a floor, not the total.`
        : null,
    });
  }));

  /* What is owed, and by whom. */
  app.get('/api/settlement/receivables', wrap(async (req, res) => {
    /* A booking a recorded hotel payment settled (POST /api/money/hotel-payment,
       sql/schema_v147.sql) is no longer outstanding. Before it, this page said
       "nothing records a receivable being settled" and kept counting a booking
       the fleet's money page had moved to In the bank (review of 2026-12-24). */
    const RECV_OPEN = ' AND NOT EXISTS (SELECT 1 FROM hotel_payment_booking hb'
      + ' WHERE hb.platform = trip_ext.platform AND hb.external_id = trip_ext.external_id)';
    const p = range(req);
    /* One counterparty, one row.
       ─────────────────────────────────────────────────────────────────────
       The group key included driver_ext_id, so a hotel's debt was split by
       whichever driver happened to run each booking. Le Meridien appeared
       EIGHT times in production — 3,155 / 2,245 / 1,215 / 830 / 720 / 285 /
       95 / 70 — and so did Aloft, in a 29-row table over about 13 real
       counterparties, above a tile reading "Counterparties 29 — every one of
       them listed below". Nobody chasing that debt rings a driver about a
       hotel's room charges.

       The driver ids are kept, as an array, because they are the drill-down: a
       salary deduction IS a person, and a property's row can still say which
       drivers ran the work. */
    const KEY = `settlement_class,
              CASE WHEN settlement_class = 'salary' THEN coalesce(driver_name, '(unnamed driver)')
                   ELSE coalesce(partner_name, partner_id, '(unnamed property)') END`;
    const rows = await q(
      `SELECT settlement_class,
              CASE WHEN settlement_class = 'salary' THEN coalesce(driver_name, '(unnamed driver)')
                   ELSE coalesce(partner_name, partner_id, '(unnamed property)') END AS counterparty,
              max(partner_id) AS partner_id,
              (array_agg(driver_ext_id ORDER BY driver_ext_id)
                 FILTER (WHERE driver_ext_id IS NOT NULL))[1] AS driver_ext_id,
              array_remove(array_agg(DISTINCT driver_ext_id), NULL) AS driver_ids,
              /* AN ACCOUNTS READING, AND IT IS THE RIGHT ONE — so it is named
                 that way rather than folded.
                 ──────────────────────────────────────────────────────────
                 This was called drivers and it was the one genuinely ambiguous
                 count in the driver-vs-account sweep. It is the SIZE OF THE
                 driver_ids ARRAY beside it — the drill-down the comment above
                 says is deliberate — and api/custody_sql.js's rule is that the
                 count beside a list has to be a count OF that list. The list
                 is ids, so the count is ids.

                 It is also not inflated in practice: measured on production
                 over from=2026-06-01&to=2026-09-16 it comes to 31 across every
                 counterparty and the register changes none of them, because
                 the ids on the big rows are hotel ObjectIds the register does
                 not alias, and the one that IS an alias
                 (6a423abb13880329d04e1999) survives only because none of its
                 partners is filed against the same counterparty. The grouping
                 already puts one counterparty per row, so the person question
                 is not the one this row asks.

                 Renamed rather than left alone, because nothing renders it
                 today and a field called drivers that counts accounts is a
                 trap for whoever renders it first. */
              count(DISTINCT driver_ext_id)::int driver_accounts,
              count(*)::int trips,
              count(*) FILTER (WHERE price IS NOT NULL)::int priced_trips,
              sum(price) AS amount,
              min(requested_at) oldest, max(requested_at) newest
       FROM trip_ext
       WHERE ${FB} AND is_receivable${RECV_OPEN}
       GROUP BY 1, 2 ORDER BY amount DESC NULLS LAST LIMIT 200`, p);
    // Same rule: the outstanding total is a sum over the table, not over the
    // page. A receivables figure that quietly excludes its own tail is worse
    // than no figure, because somebody will reconcile against it.
    const [t] = await q(
      // Counted over the same grouping the list uses, for the same reason as
      // cash exposure: the tile has to describe the list it sits above.
      `SELECT count(*)::int trips,
              count(*) FILTER (WHERE price IS NOT NULL)::int priced_trips,
              sum(price) AS amount,
              (SELECT count(*)::int FROM (
                 SELECT 1 FROM trip_ext WHERE ${FB} AND is_receivable${RECV_OPEN}
                 GROUP BY ${KEY}) g) AS counterparties
       FROM trip_ext WHERE ${FB} AND is_receivable${RECV_OPEN}`, p);

    /* ── how old the debt is, over the DEBT rather than over the window ────
       oldest_days was min(requested_at) inside the same window as everything
       else, so at days=7 the oldest receivable could not exceed seven days and
       at days=30 it could not exceed thirty. The tone that warns on debt over
       sixty days was therefore unreachable at any range a reader would pick,
       on the page whose entire subject is money that has been owed too long.

       Ageing is a property of the receivable, not of the range chip, so this
       drops the lower bound and keeps the upper one — "as at the end of the
       selected window". Nothing here records settlement, so every receivable
       booking is treated as outstanding, which the response says in words.

       sql/schema_v30.sql carries a partial index matching is_receivable's own
       expression so this does not become a full scan of 253,000 trips. */
    /* Bound with [to, platform, fleet] rather than the usual four: there is no
       lower bound to bind, and a $1 nothing references is a parameter Postgres
       cannot infer a type for. */
    const RECV_TO_DATE = `local_day <= $1::date AND is_booking AND is_receivable${RECV_OPEN}
       AND ($2::text IS NULL OR platform=$2) AND ($3::text IS NULL OR fleet_id=$3)`;
    const AGE = (lo, hi) => `($1::date - local_day) >= ${lo}`
      + (hi == null ? '' : ` AND ($1::date - local_day) <= ${hi}`);
    /* Counted over the same pair the list groups on, so "3 counterparties in
       0-30 days" means the same three rows a reader can scroll to. Counting
       distinct driver_ext_id here instead would split one hotel's debt across
       whichever drivers ran its bookings — the exact error the KEY comment
       above describes, arriving by a different route. */
    const CPARTY = `(settlement_class,
              CASE WHEN settlement_class = 'salary' THEN coalesce(driver_name, '(unnamed driver)')
                   ELSE coalesce(partner_name, partner_id, '(unnamed property)') END)`;
    const [age] = await q(
      `SELECT min(requested_at) AS oldest,
              count(*)::int trips,
              count(DISTINCT ${CPARTY}) FILTER (WHERE ${AGE(0, 30)})::int c_0_30,
              count(DISTINCT ${CPARTY}) FILTER (WHERE ${AGE(31, 60)})::int c_31_60,
              count(DISTINCT ${CPARTY}) FILTER (WHERE ${AGE(61, 90)})::int c_61_90,
              count(DISTINCT ${CPARTY}) FILTER (WHERE ${AGE(91, null)})::int c_90_plus,
              count(*) FILTER (WHERE ${AGE(0, 30)})::int n_0_30,
              count(*) FILTER (WHERE ${AGE(31, 60)})::int n_31_60,
              count(*) FILTER (WHERE ${AGE(61, 90)})::int n_61_90,
              count(*) FILTER (WHERE ${AGE(91, null)})::int n_90_plus,
              sum(price) FILTER (WHERE ${AGE(0, 30)}) AS a_0_30,
              sum(price) FILTER (WHERE ${AGE(31, 60)}) AS a_31_60,
              sum(price) FILTER (WHERE ${AGE(61, 90)}) AS a_61_90,
              sum(price) FILTER (WHERE ${AGE(91, null)}) AS a_90_plus
       FROM trip_ext WHERE ${RECV_TO_DATE}`, [p[1], p[2], p[3]]);
    res.json({
      rows: rows.map((r) => ({
        ...r, amount: r.priced_trips ? round(r.amount, 2) : null,
        label: LABEL[r.settlement_class] || r.settlement_class,
        age_days: r.oldest ? Math.floor((Date.now() - Date.parse(r.oldest)) / 864e5) : null,
      })),
      /* Unknown is null, not 0. With receivable bookings on record and not one
         of them priced, this answered 0 and #settlement/receivables printed
         "Outstanding AED 0.00 across N bookings, N of which carry no fare" —
         a measured nought over bookings nobody valued. A nought stays for the
         one case it is true: no receivable booking at all. The page's sub-line
         already names the unpriced count, which is the reason. */
      total: t?.priced_trips ? round(NUM(t.amount) || 0, 2) : (t?.trips ? null : 0),
      total_trips: t?.trips || 0,
      counterparties: t?.counterparties || 0,
      priced_trips: t?.priced_trips || 0,
      /* Measured over every receivable up to the end of the window, not over
         the window — see RECV_TO_DATE above. */
      oldest_days: age?.oldest ? Math.floor((Date.now() - Date.parse(age.oldest)) / 864e5) : null,
      /* RECV_TO_DATE binds only the upper end, so this really is the oldest
         unsettled booking on record. The tile has always branched on this flag
         and the response has never sent it, so the page has been telling every
         reader the figure was bounded by their window when it never was. */
      ages_over_all_time: true,
      ageing: {
        as_at: p[1],
        note: 'A receivable leaves this list only when a hotel payment recorded on Where the money is settles '
          + 'its booking; every other receivable booking up to the end of the selected window is counted as '
          + 'outstanding. Ageing is measured from the booking date.',
        total_trips: age?.trips || 0,
        buckets: [
          { label: '0-30 days', trips: age?.n_0_30 || 0, counterparties: age?.c_0_30 || 0,
            amount: round(NUM(age?.a_0_30) || 0, 2) },
          { label: '31-60 days', trips: age?.n_31_60 || 0, counterparties: age?.c_31_60 || 0,
            amount: round(NUM(age?.a_31_60) || 0, 2) },
          { label: '61-90 days', trips: age?.n_61_90 || 0, counterparties: age?.c_61_90 || 0,
            amount: round(NUM(age?.a_61_90) || 0, 2) },
          { label: 'over 90 days', trips: age?.n_90_plus || 0, counterparties: age?.c_90_plus || 0,
            amount: round(NUM(age?.a_90_plus) || 0, 2) },
        ],
      },
      shown: rows.length,
      truncated: (t?.counterparties || 0) > rows.length,
    });
  }));

  /* ───────────────────────── corporate / hotel channel ─────────────────────
     The only channel in this fleet that reports a cost as well as a price, the
     property that booked, the guest, and where the driver set off from. */

  app.get('/api/corporate/summary', wrap(async (req, res) => {
    const p = range(req);
    const [s] = await q(
      `SELECT count(*)::int bookings,
              count(*) FILTER (WHERE price IS NOT NULL AND NOT is_complimentary)::int priced,
              sum(price) FILTER (WHERE NOT is_complimentary) revenue,
              sum(cost)  FILTER (WHERE NOT is_complimentary) cost,
              sum(distance_km) FILTER (WHERE has_distance) km,
              sum(deadhead_km) deadhead_km,
              count(*) FILTER (WHERE deadhead_km IS NOT NULL)::int deadhead_measured,
              count(*) FILTER (WHERE is_complimentary)::int foc_trips,
              count(*) FILTER (WHERE over_run)::int overrun_trips,
              count(*) FILTER (WHERE is_scheduled)::int scheduled_trips,
              count(*) FILTER (WHERE ${REQUIRES_APPROVAL})::int approval_required_bookings,
              count(*) FILTER (WHERE has_authorization AND ${REQUIRES_APPROVAL})::int authorized_trips,
              count(*) FILTER (WHERE authorization_pending AND ${REQUIRES_APPROVAL})::int authorization_pending_trips,
              count(*) FILTER (WHERE coalesce(is_missing,false))::int missing_trips,
              count(DISTINCT guest_id)::int guests,
              count(DISTINCT partner_id)::int properties,
              ${peopleCount()}::int drivers,
              count(DISTINCT plate)::int vehicles,
              count(*) FILTER (WHERE zone = 'outside-dubai')::int outside_dubai,
              count(*) FILTER (WHERE zone IS NOT NULL)::int zoned
       FROM trip_ext WHERE ${F} AND platform = 'hotel'`, p);

    const approval = await approvalShape(q);

    // Client concentration. The Herfindahl index is the standard way to say
    // "how much of this business rests on one customer" in one number, and the
    // top-property share is the same fact in a form anyone can act on.
    const props = await q(
      `SELECT coalesce(partner_name, partner_id, '(unnamed)') name, count(*)::int n
       FROM trip_ext WHERE ${F} AND platform = 'hotel' GROUP BY 1 ORDER BY n DESC`, p);
    const totalN = props.reduce((a, r) => a + r.n, 0);
    const hhi = totalN ? Math.round(props.reduce((a, r) => a + (r.n / totalN) ** 2, 0) * 10000) : null;

    res.json({
      ...s,
      revenue: s.priced ? round(s.revenue, 2) : null,
      // A cost figure only means something if it is a DIFFERENT number from the
      // fare. The hotel report returns one money value per booking; recording
      // it twice produced a gross margin of exactly zero on every property.
      cost: s.cost != null ? round(s.cost, 2) : null,
      has_cost: s.cost != null && s.priced > 0 && round(s.cost, 0) !== round(s.revenue, 0),
      avg_fare: s.priced ? round(NUM(s.revenue) / s.priced, 2) : null,
      km: round(s.km, 0),
      revenue_per_km: s.priced && NUM(s.km) > 0 ? round(NUM(s.revenue) / NUM(s.km), 2) : null,
      deadhead_km: round(s.deadhead_km, 0),
      deadhead_measured_pct: share(s.deadhead_measured, s.bookings),
      // Every approach kilometre is a kilometre driven with nobody paying. As a
      // share of paid distance it is the cleanest statement of positioning cost.
      deadhead_ratio_pct: NUM(s.km) > 0 && NUM(s.deadhead_km) != null
        ? round((NUM(s.deadhead_km) / NUM(s.km)) * 100, 1) : null,
      scheduled_pct: share(s.scheduled_trips, s.bookings),

      /* THE AUTHORISATION RATE, OVER THE BOOKINGS ITS OWN CAPTION NAMES.
         The page prints "of bookings at properties that require one" under this
         figure and the figure was share(authorized_trips, bookings) — every
         booking on the channel, whether the property runs an approval workflow
         or not. Measured on production on 2026-09-05 over 2026-01-01 →
         2026-09-05: 225 authorised over 1,737 channel bookings printed 13%,
         while the caption's own denominator is the 225 bookings of "Office",
         the single property of six whose approval_required is true. The old
         number was neither the caption's rate nor any other rate an operator
         has a use for — it was the share of the channel that happens to be one
         property's business.

         With has_authorization redefined as GRANTED in sql/schema_v62.sql, both
         halves now say the same thing: how many bookings at properties that
         require an authorisation actually got one. That is 0 of 225 today —
         the whole channel holds exactly two granted approvals in the entire
         record, both under operatorApproval and both dated 2026-09-04, and
         neither is at the approval-requiring property, so neither is in this
         denominator.

         HOW THAT LAST FACT WAS CHECKED, because the sentence here first cited
         /api/trip and that endpoint cannot answer it: the trip object it
         returns carries no partner_id column at all — plate, driver, times,
         money and `raw`, and nothing that names the property. The provider
         puts the property in the booking itself, as raw.hotel (an id, e.g.
         68a846bb80fe7c13cc244f55) beside raw.company and raw.hotelOperator, so
         it is the stored record and the partner_id derived from it that answer
         this, not the response shape. authorization_pending_trips carries the other 225, so the
         page can say the approvals were raised and never answered rather than
         never asked for.

         Absent, with the reason, wherever the denominator does not exist —
         three different reasons, because "no property requires one", "no
         property has said whether it requires one" and "one does and no booking
         in this window is at it" are three different things to do about it, and
         a reader acts on the sentence. */
      authorized_pct: share(s.authorized_trips, s.approval_required_bookings),
      authorized_absent_reason: s.approval_required_bookings ? null
        : !approval.declared
          ? 'No property on this channel has declared whether it requires an authorisation, so '
            + 'there is no set of bookings this rate could be measured over. The property list is '
            + 'read on every collection — if this persists, the channel is not sending the flag.'
          : !approval.requiring
            ? `None of the ${approval.properties} properties on this channel requires an `
              + 'authorisation, so there is no rate to measure. This is not a rate of zero.'
            : `No booking in this window is at one of the ${approval.requiring} of `
              + `${approval.properties} properties that require an authorisation.`,
      outside_dubai_pct: share(s.outside_dubai, s.zoned),
      concentration_hhi: hhi,
      top_property: props[0]?.name || null,
      top_property_share_pct: share(props[0]?.n || 0, totalN),
    });
  }));

  app.get('/api/corporate/properties', wrap(async (req, res) => {
    const p = range(req);
    res.json((await q(
      `SELECT partner_id, coalesce(partner_name, partner_id, '(unnamed)') name,
              count(*)::int bookings,
              count(*) FILTER (WHERE price IS NOT NULL AND NOT is_complimentary)::int priced,
              sum(price) FILTER (WHERE NOT is_complimentary) revenue,
              sum(cost)  FILTER (WHERE NOT is_complimentary) cost,
              sum(distance_km) FILTER (WHERE has_distance) km,
              avg(deadhead_km) avg_deadhead_km,
              count(*) FILTER (WHERE is_complimentary)::int foc,
              count(*) FILTER (WHERE over_run)::int overrun,
              count(*) FILTER (WHERE is_scheduled)::int scheduled,
              count(*) FILTER (WHERE product = 'hourly')::int hourly,
              count(*) FILTER (WHERE product = 'pick_and_drop')::int pick_and_drop,
              count(*) FILTER (WHERE product = 'drop_off')::int drop_off,
              count(DISTINCT guest_id)::int guests,
              ${peopleCount()}::int drivers,
              min(requested_at) first_at, max(requested_at) last_at
       FROM trip_ext WHERE ${F} AND platform = 'hotel'
       GROUP BY 1, 2 ORDER BY bookings DESC`, p)).map((r) => ({
      ...r,
      revenue: r.priced ? round(r.revenue, 2) : null,
      cost: r.cost != null ? round(r.cost, 2) : null,
      avg_fare: r.priced ? round(NUM(r.revenue) / r.priced, 2) : null,
      km: round(r.km, 0),
      revenue_per_km: r.priced && NUM(r.km) > 0 ? round(NUM(r.revenue) / NUM(r.km), 2) : null,
      avg_deadhead_km: round(r.avg_deadhead_km, 2),
      // Bookings per distinct guest: a property whose guests come back is worth
      // more than one with the same volume from strangers.
      bookings_per_guest: r.guests ? round(r.bookings / r.guests, 2) : null,
      scheduled_pct: share(r.scheduled, r.bookings),
    })));
  }));

  app.get('/api/corporate/property', wrap(async (req, res) => {
    const id = req.query.id;
    if (!id) return res.status(400).json({ error: 'id required' });
    const p = [...range(req), id];
    const W = `${F} AND platform = 'hotel' AND (partner_id = $5 OR partner_name = $5)`;
    const [profile] = await q(
      `SELECT coalesce(partner_name, partner_id) name, partner_id,
              count(*)::int bookings, min(requested_at) first_at, max(requested_at) last_at,
              count(DISTINCT guest_id)::int guests, ${peopleCount()}::int drivers,
              count(DISTINCT plate)::int vehicles,
              sum(price) FILTER (WHERE NOT is_complimentary) revenue,
              count(*) FILTER (WHERE price IS NOT NULL AND NOT is_complimentary)::int priced
       FROM trip_ext WHERE ${W} GROUP BY 1, 2`, p);
    if (!profile) return res.status(404).json({ error: 'no bookings for that property in this window' });
    const [daily, types, payments, guests, drivers, dayparts] = await Promise.all([
      q(`SELECT to_char(ext_local_day, 'YYYY-MM-DD') AS day, count(*)::int bookings,
                sum(price) FILTER (WHERE NOT is_complimentary) revenue
         FROM trip_ext WHERE ${W} GROUP BY 1 ORDER BY 1`, p),
      q(`SELECT product AS label, count(*)::int n,
                sum(price) FILTER (WHERE NOT is_complimentary) revenue,
                avg(distance_km) FILTER (WHERE has_distance) avg_km
         FROM trip_ext WHERE ${W} GROUP BY 1 ORDER BY n DESC`, p),
      q(`SELECT payment_type AS label, settlement_class, count(*)::int n,
                sum(price) FILTER (WHERE NOT is_complimentary) revenue
         FROM trip_ext WHERE ${W} GROUP BY 1, 2 ORDER BY n DESC`, p),
      q(`SELECT guest_id, count(*)::int bookings,
                sum(price) FILTER (WHERE NOT is_complimentary) revenue,
                max(room_no) room_no, min(requested_at) first_at, max(requested_at) last_at
         FROM trip_ext WHERE ${W} AND guest_id IS NOT NULL
         GROUP BY 1 ORDER BY bookings DESC, revenue DESC NULLS LAST LIMIT 40`, p),
      q(`SELECT driver_name, driver_ext_id, count(*)::int bookings,
                avg(deadhead_km) avg_deadhead_km,
                sum(price) FILTER (WHERE NOT is_complimentary) revenue
         FROM trip_ext WHERE ${W} AND driver_name IS NOT NULL
         GROUP BY 1, 2 ORDER BY bookings DESC LIMIT 40`, p),
      q(`SELECT daypart AS label, count(*)::int n FROM trip_ext WHERE ${W} GROUP BY 1`, p),
    ]);
    res.json({
      profile: { ...profile, revenue: profile.priced ? round(profile.revenue, 2) : null,
        avg_fare: profile.priced ? round(NUM(profile.revenue) / profile.priced, 2) : null },
      daily: daily.map((d) => ({ ...d, revenue: round(d.revenue, 2) })),
      types: types.map((t) => ({ ...t, revenue: round(t.revenue, 2), avg_km: round(t.avg_km, 1) })),
      payments: payments.map((x) => ({ ...x, revenue: round(x.revenue, 2), label_class: LABEL[x.settlement_class] || null })),
      guests: guests.map((g) => ({ ...g, revenue: round(g.revenue, 2) })),
      /* 40 of a property's 478 passengers were listed with nothing saying so.
         profile.guests is the count over the whole window, so the cap is
         checkable against it rather than against the list's own length. */
      guests_shown: guests.length,
      guests_truncated: (profile?.guests ?? 0) > guests.length,
      drivers: drivers.map((d) => ({ ...d, revenue: round(d.revenue, 2), avg_deadhead_km: round(d.avg_deadhead_km, 2) })),
      drivers_shown: drivers.length,
      drivers_truncated: (profile?.drivers ?? 0) > drivers.length,
      dayparts,
    });
  }));

  /* Passengers. The hotel channel issues a NEW passenger record per booking —
     checked against a year of live data, 1,254 bookings carry 1,254 distinct
     client ids and no id appears twice. So this is not a customer table and
     repeat business is not measurable from it. The endpoint says that in the
     response rather than reporting a repeat rate of zero as if it were a
     finding about the business. */
  app.get('/api/corporate/guests', wrap(async (req, res) => {
    const p = range(req);
    /* What counts as a room number.
       ─────────────────────────────────────────────────────────────────────
       The hotel channel writes an EMPTY STRING into roomNumber far more often
       than it writes a room, and an empty string is not null — so
       `room_no IS NOT NULL` counted every one of them. Production reported
       bookings_with_room 875 of 875, a flat 100%, while 226 of the 300 guest
       rows returned carried room_no "". Worse, the repeat query grouped on it:
       one pseudo-room made of every blank passed `HAVING count(*) > 1` and the
       tiles read repeat_rooms 13 / repeat_bookings 791 above a list of 11
       rooms totalling 24 bookings.

       The room list below already filtered on this expression; the three
       figures printed ABOVE the list did not, which is exactly how a KPI comes
       to contradict the table under it. One definition, used by all four. */
    const ROOM = `room_no IS NOT NULL AND room_no ~ '^[0-9]{2,5}$'`;
    const rows = await q(
      `SELECT guest_id, count(*)::int bookings,
              sum(price) FILTER (WHERE NOT is_complimentary) AS revenue,
              count(*) FILTER (WHERE price IS NOT NULL AND NOT is_complimentary)::int priced,
              count(DISTINCT partner_id)::int properties,
              max(coalesce(partner_name, partner_id)) property,
              -- The id, so the property name is openable. Where a guest or a
              -- room has used more than one property the name is the busiest
              -- one and this is its id; the properties count above says when
              -- that is a simplification.
              (array_agg(partner_id ORDER BY partner_id) FILTER (WHERE partner_id IS NOT NULL))[1] AS partner_id,
              max(room_no) room_no, max(trip_purpose) purpose,
              min(requested_at) first_at, max(requested_at) last_at,
              sum(distance_km) FILTER (WHERE has_distance) AS km
       FROM trip_ext WHERE ${F} AND platform = 'hotel' AND guest_id IS NOT NULL
       GROUP BY 1 ORDER BY bookings DESC, revenue DESC NULLS LAST LIMIT 300`, p);
    const [all] = await q(
      `SELECT count(DISTINCT guest_id)::int guests, count(*)::int bookings,
              count(*) FILTER (WHERE ${ROOM})::int with_room,
              count(DISTINCT room_no) FILTER (WHERE ${ROOM})::int rooms
       FROM trip_ext WHERE ${F} AND platform = 'hotel' AND guest_id IS NOT NULL`, p);
    const repeat = rows.filter((r) => r.bookings > 1);

    // One id per booking means the id is a booking, whatever the field is called.
    const idIsPerBooking = all && all.bookings > 20 && all.guests === all.bookings;

    // Where a room number IS recorded, it is the only thing on this channel
    // that can recur — so it is the only repeat signal available, and it is
    // reported as what it is: a room, not a person.
    const byRoom = await q(
      `SELECT room_no, count(*)::int bookings,
              count(DISTINCT coalesce(partner_name, partner_id))::int properties,
              max(coalesce(partner_name, partner_id)) property,
              (array_agg(partner_id ORDER BY partner_id) FILTER (WHERE partner_id IS NOT NULL))[1] AS partner_id,
              sum(price) FILTER (WHERE NOT is_complimentary) AS revenue,
              min(requested_at) first_at, max(requested_at) last_at
       FROM trip_ext
       WHERE ${F} AND platform = 'hotel' AND ${ROOM}
       GROUP BY 1 HAVING count(*) > 1 ORDER BY bookings DESC LIMIT 80`, p);

    // The page's "Rooms seen more than once" tile was this list's length, and
    // the list stops at 80. Counted properly, so the tile is a fact about the
    // channel rather than about the query.
    const [roomTot] = await q(
      `SELECT count(*)::int repeat_rooms, sum(n)::int repeat_bookings FROM (
         SELECT count(*)::int n FROM trip_ext
         WHERE ${F} AND platform = 'hotel' AND ${ROOM}
         GROUP BY room_no HAVING count(*) > 1) g`, p);

    res.json({
      guests: rows.map((r) => ({
        ...r, revenue: r.priced ? round(r.revenue, 2) : null, km: round(r.km, 0),
        span_days: r.first_at && r.last_at
          ? Math.round((Date.parse(r.last_at) - Date.parse(r.first_at)) / 864e5) : null,
      })),
      /* 300 of 875 guest rows reached the page. total_guests is the count over
         the window, so a reader can see the cap bite instead of taking 300 for
         the channel's whole passenger list. */
      guests_shown: rows.length,
      guests_truncated: (all?.guests ?? 0) > rows.length,
      total_guests: all?.guests ?? 0,
      total_bookings: all?.bookings ?? 0,
      bookings_with_room: all?.with_room ?? 0,
      distinct_rooms: all?.rooms ?? 0,
      repeat_guests: repeat.length,
      repeat_rate_pct: share(repeat.length, rows.length),
      bookings_from_repeat_pct: share(repeat.reduce((a, r) => a + r.bookings, 0),
        rows.reduce((a, r) => a + r.bookings, 0)),
      // The single most important field in this response.
      id_is_per_booking: idIsPerBooking,
      caveat: idIsPerBooking
        ? `This channel issues a new passenger record per booking — ${all.guests} ids across `
          + `${all.bookings} bookings, none of them repeated. Repeat travel cannot be measured from it, `
          + 'and a repeat rate of 0% here is a fact about the identifier, not about the customers.'
        : null,
      rooms: byRoom.map((r) => ({ ...r, revenue: round(r.revenue, 2) })),
      repeat_rooms: roomTot?.repeat_rooms || 0,
      repeat_bookings: roomTot?.repeat_bookings || 0,
      rooms_truncated: (roomTot?.repeat_rooms || 0) > byRoom.length,
    });
  }));

  /* Everything on this channel that costs money and should not.
     Each row is one named, dated, clickable booking — a leakage report you can
     act on rather than a percentage you can only worry about. */
  app.get('/api/corporate/leakage', wrap(async (req, res) => {
    const p = range(req);

    /* A missing authorisation is only evidence of anything at a property whose
       own workflow requires one. Without that qualifier this fired on 1,095 of
       1,254 live bookings — 87% — because most properties do not use the
       approval flow at all, and a finding that fires on seven bookings in eight
       is not a finding. The property list carries the flag; the collector now
       keeps it. Where no property has ever declared the flag, the category
       reports zero and says why, rather than accusing everybody. */
    const approval = await approvalShape(q);

    const kinds = {
      complimentary: `is_complimentary`,
      overrun: `over_run`,
      unpriced: `price IS NULL AND NOT is_complimentary`,
      zero_priced: `price = 0 AND NOT is_complimentary`,
      /* Reads GRANTED now, not "an object is attached" — see sql/schema_v62.sql.
         The predicate is unchanged; what changed underneath it is that
         has_authorization stopped answering a different question from the one
         this category asks. On production over 2026-01-01 → 2026-09-05 it
         answered 0 out of 1,737 while all 225 bookings at the one
         approval-requiring property had been raised for approval and never
         granted by anybody — 212 of them billed — and the strip drew that zero
         as a category that had looked and found nothing. */
      unauthorized: approval?.requiring
        ? `NOT has_authorization AND price IS NOT NULL AND price > 0 AND ${REQUIRES_APPROVAL}`
        : `false`,
      deadhead_exceeds_fare: `deadhead_km IS NOT NULL AND distance_km > 0 AND deadhead_km > distance_km`,
      missing: `coalesce(is_missing, false)`,
    };
    const only = kinds[req.query.kind] ? req.query.kind : null;

    const counts = await q(
      `SELECT ${Object.entries(kinds).map(([k, w]) => `count(*) FILTER (WHERE ${w})::int "${k}"`).join(', ')},
              count(*)::int total,
              sum(price) FILTER (WHERE ${kinds.overrun}) overrun_value,
              sum(cost)  FILTER (WHERE ${kinds.complimentary}) foc_cost,
              sum(distance_km) FILTER (WHERE ${kinds.complimentary} AND has_distance) foc_km,
              sum(duration_s)  FILTER (WHERE ${kinds.complimentary}) foc_seconds,
              sum(deadhead_km) FILTER (WHERE ${kinds.deadhead_exceeds_fare}) wasted_km
       FROM trip_ext WHERE ${F} AND platform = 'hotel'`, p);

    const rows = only ? await q(
      `SELECT external_id, requested_at, ended_at, driver_name, driver_ext_id, plate,
              coalesce(partner_name, partner_id) property, partner_id, product, payment_type,
              settlement_class, price, cost, distance_km, deadhead_km, hours, room_no,
              trip_purpose, over_run, has_authorization, authorization_pending,
              authorization_status, guest_id
       FROM trip_ext WHERE ${F} AND platform = 'hotel' AND ${kinds[only]}
       ORDER BY requested_at DESC LIMIT 500`, p) : [];

    res.json({
      kinds: Object.keys(kinds).map((k) => ({
        kind: k, label: LEAK_LABEL[k], why: LEAK_WHY[k], n: counts[0]?.[k] ?? 0,
        // A category that cannot fire is not the same as one that found nothing.
        disabled: k === 'unauthorized' && !approval?.requiring
          ? (approval?.declared
            ? `None of the ${approval.properties} properties on this channel requires an authorisation, `
              + 'so a missing one is not evidence of anything.'
            : 'No property has declared whether it requires an authorisation, so a missing one cannot '
              + 'be judged. The property list is read on every collection — if this persists, the '
              + 'channel is not sending the flag.')
          : null,
      })),
      summary: {
        total: counts[0]?.total ?? 0,
        overrun_value: round(counts[0]?.overrun_value, 2),
        // Complimentary rides carry no cost figure on this channel, so what was
        // given away is measured in the things that ARE recorded: distance and
        // the driver's time.
        foc_cost: round(counts[0]?.foc_cost, 2),
        foc_km: round(counts[0]?.foc_km, 1),
        foc_hours: counts[0]?.foc_seconds ? round(counts[0].foc_seconds / 3600, 1) : null,
        wasted_km: round(counts[0]?.wasted_km, 1),
        properties_requiring_approval: approval?.requiring ?? 0,
        properties: approval?.properties ?? 0,
      },
      kind: only, rows,
    });
  }));

  const LEAK_LABEL = {
    complimentary: 'Given away', overrun: 'Ran past the booked hours',
    unpriced: 'No fare recorded', zero_priced: 'Priced at zero',
    unauthorized: 'Charged with no approved authorisation',
    deadhead_exceeds_fare: 'Drove further to reach the job than the job itself',
    missing: 'Flagged as a missing trip by the booking system',
  };
  const LEAK_WHY = {
    complimentary: 'A driver-hour and the fuel were spent; nothing was billed. This channel reports no '
      + 'delivery cost, so what was given away is measured in distance and driver time.',
    overrun: 'An hourly charter that ran over its booked hours. Whether the extra time was billed '
      + 'is not in this record — it is worth checking against the invoice.',
    unpriced: 'The booking closed without a fare. Either it was never billed or the price never '
      + 'reached us; both are worth a query.',
    zero_priced: 'A completed booking with a fare of exactly zero that is not marked complimentary.',
    /* This said "with no authorisation object attached", which is what the
       column used to measure and is false of every booking in the category
       today: the provider attaches the object when the booking is RAISED, and
       on production on 2026-09-05 all 225 bookings at the one
       approval-requiring property carried one, 212 of them were billed, and not
       one had been granted. A
       reader shown these rows under the old sentence would go looking for a
       missing object and find one on every row. */
    unauthorized: 'A billed booking at a property whose own workflow requires an authorisation, '
      + 'where no authorisation was ever granted. The Authorised column separates the two states a '
      + 'row can be in — nothing on file at all, or an authorisation raised and never answered, '
      + 'in the provider’s own word. '
      + 'Properties that do not use the approval flow are excluded — without that qualifier this '
      + 'category flagged 87% of every booking on the channel.',
    deadhead_exceeds_fare: 'The unpaid approach leg was longer than the paid ride. Repeated on the '
      + 'same property or daypart, this is a positioning problem, not bad luck.',
    missing: 'The booking system itself flagged this record as incomplete.',
  };

  /* The unpaid leg, cut every way it can be acted on. */
  app.get('/api/corporate/approach', wrap(async (req, res) => {
    const p = range(req);
    const by = { property: `coalesce(partner_name, partner_id, '(unnamed)')`,
      daypart: 'daypart', driver: `coalesce(driver_name, '(unnamed)')`,
      type: 'product', zone: `coalesce(zone, '(unrecorded)')` };
    const dim = by[req.query.by] || by.property;
    /* BOTH unpaid legs, reported separately and never silently added.
       This measured only the approach — driver start to pickup — and reported
       it as "deadhead", which is half the empty running and the forgivable
       half: sending a car 5 km to collect somebody is the cost of doing the
       job. The expensive one is where the driver is LEFT. The hotel API has
       reported driverEndLat/Lon all along, on most bookings, and it was never
       stored.

       `measured_both` is the only denominator a combined ratio may use.
       Dividing a total that mixes measured approaches with unmeasured returns
       by a booking count produces a confident understatement, which is exactly
       the failure this endpoint already had. */
    res.json(await q(
      `SELECT ${dim} AS label, count(*)::int bookings,
              count(*) FILTER (WHERE deadhead_km IS NOT NULL)::int measured,
              count(*) FILTER (WHERE return_deadhead_km IS NOT NULL)::int measured_return,
              count(*) FILTER (WHERE both_legs_measured)::int measured_both,
              round(sum(deadhead_km)::numeric, 1) deadhead_km,
              round(avg(deadhead_km)::numeric, 2) avg_deadhead_km,
              round(sum(return_deadhead_km)::numeric, 1) return_km,
              round(avg(return_deadhead_km)::numeric, 2) avg_return_km,
              -- Over the bookings where both legs exist, so the two halves of
              -- the sum come from the same rows.
              round(sum(total_deadhead_km) FILTER (WHERE both_legs_measured)::numeric, 1) both_km,
              round(avg(total_deadhead_km) FILTER (WHERE both_legs_measured)::numeric, 2) avg_both_km,
              round(sum(distance_km) FILTER (WHERE has_distance)::numeric, 1) paid_km,
              round((100.0 * sum(deadhead_km)
                     / nullif(sum(distance_km) FILTER (WHERE has_distance), 0))::numeric, 1) ratio_pct,
              round(avg(total_deadhead_pct) FILTER (WHERE both_legs_measured)::numeric, 1) both_ratio_pct,
              -- Where the return leg is long, the driver finished somewhere
              -- with nothing to pick up. That is a dispatch problem with a
              -- location attached, not a driver problem.
              count(*) FILTER (WHERE return_deadhead_km > 15)::int stranded_15km
       FROM trip_ext WHERE ${F} AND platform = 'hotel'
       GROUP BY 1 HAVING count(*) FILTER (WHERE deadhead_km IS NOT NULL
                                             OR return_deadhead_km IS NOT NULL) > 0
       ORDER BY coalesce(sum(total_deadhead_km), sum(deadhead_km)) DESC NULLS LAST LIMIT 60`, p));
  }));

  /* Where a job ENDS and leaves the driver with nothing.
     The corridor view answers "where does work start and finish"; this answers
     the operationally different question of which drop-off points cost the
     most to leave, measured by how far the driver had to go afterwards. A
     limousine fleet's controllable waste lives here rather than in the fare. */
  app.get('/api/corporate/stranding', wrap(async (req, res) => {
    const p = range(req);
    /* The thirty worst, and how many there are.
       ─────────────────────────────────────────────────────────────────────
       bin/cap-audit.mjs: "returns exactly 30 (LIMIT 30), silently". It is a
       ranked slice of a longer list and it looked like the list. The count
       rides on the rows through a window over the same grouping — a second
       statement would scan trip_ext again for one number, and could drift
       from the list it describes. */
    const rows = await q(
      `WITH place AS (
         SELECT coalesce(nullif(btrim(split_part(dropoff_addr, ',', 1)), ''), '(no address)') AS place,
                count(*)::int drops,
                count(*) FILTER (WHERE return_deadhead_km IS NOT NULL)::int measured,
                round(avg(return_deadhead_km)::numeric, 2) avg_return_km,
                round(sum(return_deadhead_km)::numeric, 1) return_km,
                round(max(return_deadhead_km)::numeric, 1) worst_km,
                count(*) FILTER (WHERE return_deadhead_km > 15)::int over_15km,
                round(avg(distance_km) FILTER (WHERE has_distance)::numeric, 1) avg_paid_km
           FROM trip_ext
          WHERE ${F} AND platform = 'hotel' AND coalesce(btrim(dropoff_addr), '') <> ''
          GROUP BY 1
         HAVING count(*) FILTER (WHERE return_deadhead_km IS NOT NULL) >= 3
       )
       SELECT *, count(*) OVER ()::int AS _total FROM place
        ORDER BY avg_return_km DESC NULLS LAST LIMIT 30`, p);
    const total = rows.length ? rows[0]._total : 0;
    res.json({ rows: rows.map(({ _total, ...r }) => r), total,
      shown: rows.length, truncated: total > rows.length });
  }));

  /* ───────────────────────── product tiers ─────────────────────────
     Uber's consumer tier is the limousine product mix. The export carries no
     fare, so this is deliberately a MIX and DISTANCE analysis, not a revenue
     one — a tier table with invented money would be worse than none. */
  app.get('/api/tiers/by-vehicle', wrap(async (req, res) => {
    const p = range(req);
    /* ONE FLEET, for a reader whose access covers one fleet (api/access/
       one_fleet.js). The trips, the per-model figures and the vehicle count
       follow the fleet the gate writes into ?fleet= ($4). Who held each car
       did not: custody is read by plate, and an account filed under the other
       fleet that drove one of these cars would have been named beside it.
       Narrowed ($5), only that fleet's custody records are read. */
    const only = onlyFleet(req);
    const rows = await q(
      `WITH agg AS (
       SELECT t.plate,
              count(*)::int trips,
              count(*) FILTER (WHERE t.uber_tier = 'Black')::int black,
              count(*) FILTER (WHERE t.uber_tier = 'Comfort')::int comfort,
              count(*) FILTER (WHERE t.uber_tier = 'Electric')::int electric,
              count(*) FILTER (WHERE t.uber_tier = 'UberX')::int uberx,
              count(*) FILTER (WHERE t.is_premium_tier)::int premium,
              round(sum(t.distance_km) FILTER (WHERE t.has_distance)::numeric, 0) km,
              round(avg(t.distance_km) FILTER (WHERE t.has_distance)::numeric, 1) avg_km,
              max(vp.make) AS make, max(vp.model) AS model, max(vp.year)::int AS year,
              max(vp.colour) AS colour
       -- The window filter is applied inside a subquery rather than beside the
       -- join: vehicle_profile also has platform and fleet_id columns, and the
       -- shared filter names them bare, which makes the reference ambiguous.
       FROM (SELECT * FROM trip_ext WHERE ${F} AND platform = 'uber' AND plate IS NOT NULL) t
       /* ONE profile row per plate, or this join multiplies the rows the
          aggregates above are computed over.
          ─────────────────────────────────────────────────────────────────
          This joined vehicle_profile directly, which is keyed (platform,
          vehicle_ext_id) and holds a plate once per vehicle record. Uber files
          MORE THAN ONE vehicle_ext_id per plate — measured on production
          2026-09-07: 222 of them across 138 plates — so a plate with two
          records had every figure in this CTE doubled: trips, completed,
          premium, km, and avg_km left alone only because it is a mean. Proven
          by construction: five trips on one plate report 5 with one profile
          row and 10 with two, and 5 again through the view.

          DISTINCT ON rather than the view alone, because the join normalises
          the plate — vehicle_plate gives one row per RAW plate, and 'L 36397'
          and 'L36397' are two of those normalising to one. Ordered by plate so
          the row chosen is stable rather than whatever the heap returns. */
       LEFT JOIN (SELECT DISTINCT ON (upper(replace(plate, ' ', '')))
                         upper(replace(plate, ' ', '')) AS norm_plate,
                         make, model, year, colour
                    FROM vehicle_plate
                   ORDER BY upper(replace(plate, ' ', '')), plate) vp
              ON vp.norm_plate = upper(replace(t.plate, ' ', ''))
       GROUP BY t.plate ORDER BY trips DESC LIMIT 250),
       /* ONE ROW PER PERSON, not one per platform account.
          ─────────────────────────────────────────────────────────────────
          Byte-for-byte the same defect as /api/product/by-vehicle in
          api/server.js, in a copy of the same CTE, and it must move with it or
          #vehicles and the tier table will print two different answers to
          "who drove this car". The long form of the reasoning is at that call
          site; the measurement for THIS one, over
          from=2026-06-01&to=2026-09-16, is 63 of 101 vehicles repeating a
          person in driver_refs and sum(driver_n) = 377:

            L44251  Wisal Muhammad Muhammad / 107 days,
                    Wisal Muhammad Irshah Muhammad / 9,
                    WISAL MUHAMMAD IRSHAD MUHAMMAD / 1        → driver_n 3, people 1
            L36397  "Aliyan khalil" and
                    "Raja Aliyan Khalil Raja Khalil Ahmed"     → a HAND_MERGES entry
                                                                 listed as two of the
                                                                 car's three drivers
            L36395  Bakht Zada Sharif, Bakht Zada Bakht Sharif,
                    Bakht Zada Bakht Sharif                    → driver_n 3, people 1

          L36397 is the case a spelling rule can never reach and the reason the
          fold is on the STORED person key rather than on personFold: the
          register (api/identity_map.js, via sql/schema_v53.sql) is what knows
          those two records are one man, and vehicle_driver_day.person_key
          already carries it.

          Both readings come back and both are named — driver_n is people,
          driver_accounts is the platform records behind them. */
       held AS (
         SELECT v.plate, ${personKeyStored('v')} AS person,
                (array_agg(v.driver_name ORDER BY v.is_primary DESC, v.trips DESC))[1] AS driver_name,
                (array_agg(v.driver_ext_id ORDER BY v.is_primary DESC, v.trips DESC))[1] AS driver_ext_id,
                count(DISTINCT v.day)::int days,
                count(DISTINCT v.driver_ext_id)::int accounts
           FROM vehicle_driver_day v
          WHERE v.plate IN (SELECT plate FROM agg)
            AND v.day BETWEEN $1::date AND $2::date
            AND ${NAMED('v')}${only ? ' AND v.fleet_id = $5' : ''}
          GROUP BY v.plate, ${personKeyStored('v')}),
       ranked AS (
         SELECT h.*, row_number() OVER (PARTITION BY h.plate
                                        ORDER BY h.days DESC, h.driver_name) rn
           FROM held h),
       per_plate AS (
         SELECT r.plate,
                jsonb_agg(jsonb_build_object('name', r.driver_name, 'id', r.driver_ext_id,
                                             'days', r.days)
                          ORDER BY r.days DESC, r.driver_name)
                  FILTER (WHERE r.rn <= 3) AS driver_refs,
                count(DISTINCT r.person)::int AS driver_n,
                sum(r.accounts)::int AS driver_accounts
           FROM ranked r GROUP BY r.plate)
       /* Who ran this car over the window. "L45240 does 4% premium work against
          a fleet median of 31%" is a finding about a person as much as an
          asset, and the row used to name only the asset — leaving the reader
          to open the vehicle page and work backwards to who had it before
          they could act on anything.

          Custody resolved ONCE for the 250 plates, not once per output row.
          custodyOverWindow and custodyCountOverWindow are correlated
          subqueries in the SELECT list, so each of them re-grouped
          vehicle_driver_day for every plate on the page — 500 groupings to
          decorate 250 rows. This tab measured 4,794ms cold at a 12-month
          window. /api/product/by-vehicle already makes exactly this trade and
          says why; this is the same shape. */
       SELECT a.*, p2.driver_refs, coalesce(p2.driver_n, 0) AS driver_n,
              coalesce(p2.driver_accounts, 0) AS driver_accounts
         FROM agg a LEFT JOIN per_plate p2 ON p2.plate = a.plate
        ORDER BY a.trips DESC`, only ? [...p, only] : p);
    const fleetPremium = rows.reduce((a, r) => a + r.premium, 0);
    const fleetTrips = rows.reduce((a, r) => a + r.trips, 0);
    const fleetPct = share(fleetPremium, fleetTrips);
    // A model that carries premium work somewhere in the fleet can carry it
    // everywhere. Comparing a car against its OWN model's best premium share is
    // the honest version of "this car is under-used" — comparing a BYD against
    // a Lexus is not a finding, it is a spec sheet.
    /* Enough trips for a SHARE to mean anything. Deliberately not scaled to
       the window the way #unit's day gate is: that one asks "has this car
       worked enough of the window", which is a question about the window; this
       one asks "is this proportion measured over enough trips to compare",
       which is a question about arithmetic and has the same answer over a day
       as over a year. */
    const PREMIUM_MIN_TRIPS = 20;
    const byModel = new Map();
    for (const r of rows) {
      const k = [r.make, r.model].filter(Boolean).join(' ') || '(unknown)';
      const cur = byModel.get(k) || { premium: 0, trips: 0, best: 0 };
      cur.premium += r.premium; cur.trips += r.trips;
      cur.best = Math.max(cur.best, r.trips >= PREMIUM_MIN_TRIPS ? (r.premium / r.trips) * 100 : 0);
      byModel.set(k, cur);
    }
    /* How many Uber-carrying vehicles there ARE, so the 250 the list stops at
       cannot be read as the fleet. */
    const [vt] = await q(
      `SELECT count(DISTINCT plate)::int vehicles FROM trip_ext
        WHERE ${F} AND platform = 'uber' AND plate IS NOT NULL`, p);
    res.json({
      /* The days these are, for the page's first line (windowNote). */
      window: { from: p[0], to: p[1] },
      fleet_premium_pct: fleetPct,
      /* The floor the two comparison columns rest on, RETURNED rather than
         written into a tooltip on the page. It is a sample-size guard, not a
         windowed one — a share over three trips is not a share — so it does
         not scale with the window, and on a window short enough that no car
         reaches it BOTH columns are empty on every row. The page can only say
         that if it knows the number and how many cars cleared it. */
      premium_min_trips: PREMIUM_MIN_TRIPS,
      premium_rated_vehicles: rows.filter((r) => r.trips >= PREMIUM_MIN_TRIPS).length,
      total: vt?.vehicles ?? rows.length,
      shown: rows.length,
      truncated: (vt?.vehicles ?? 0) > rows.length,
      vehicles: rows.map((r) => {
        const k = [r.make, r.model].filter(Boolean).join(' ') || '(unknown)';
        /* Plates the register names no model for are not one model: they were
           compared with one another, and a van stood "38 points below" a sedan. */
        const m = k === '(unknown)' ? null : byModel.get(k);
        const pctv = share(r.premium, r.trips);
        return {
          ...r, premium_pct: pctv,
          model_key: k,
          model_premium_pct: m && m.trips ? share(m.premium, m.trips) : null,
          model_best_pct: m && m.best ? round(m.best, 1) : null,
          // Only claim a shortfall where the same model demonstrably carries
          // more premium work and this car has enough trips to judge.
          premium_gap_pct: m && m.best && r.trips >= PREMIUM_MIN_TRIPS && pctv != null && m.best - pctv > 5
            ? round(m.best - pctv, 1) : null,
        };
      }),
    });
  }));

  /* Twenty rows, and it sorted the whole year to reach them.
     ─────────────────────────────────────────────────────────────────────────
     Both grouping keys were view expressions — daypart is a CASE over the
     Dubai hour, and uber_tier is a CASE over product — and Postgres keeps no
     statistics for an expression. It therefore estimated sixty-seven thousand
     groups where a daypart against a tier can only ever produce twenty, ruled
     out a hash aggregate on that estimate, and sorted every Uber trip in the
     window through a temp file instead: eighty-five thousand rows spilled to
     the same disk the backfill is already saturating, to produce twenty.

     So the aggregate is taken at the grain the calendar keys already hold —
     the local hour, day or weekday, as narrow integers beside product, which
     is a real column with real statistics — and the label is applied to the
     twenty-odd rows that come out. Both halves of the distance average travel
     up with them, because an average of averages is not an average. */
  app.get('/api/tiers/mix', wrap(async (req, res) => {
    const p = range(req);
    /* The label of a daypart is a fold of the hour, and the other three
       dimensions are their own label. Written as grain and label rather than
       one dimension because the grain is what the database groups on and the
       label is what the page reads. */
    const by = {
      day: ['local_day', 'k'],
      daypart: ['local_hour', `CASE WHEN k < 5 THEN 'night' WHEN k < 10 THEN 'morning'
                        WHEN k < 15 THEN 'midday' WHEN k < 20 THEN 'evening'
                        ELSE 'late' END`],
      dow: ['local_dow', 'k'],
      hour: ['local_hour', 'k'],
    };
    const [grain, label] = by[req.query.by] || by.daypart;
    /* product rather than uber_tier: the two differ only on rows this filter
       has already excluded, and the real column is the one the planner can
       cost. */
    res.json(await q(
      `WITH mix AS (
         SELECT ${grain} AS k, product AS tier, count(*)::int n,
                sum(distance_km) FILTER (WHERE has_distance) km,
                count(distance_km) FILTER (WHERE has_distance) km_n
           FROM trip_norm
          WHERE ${F} AND platform = 'uber' AND product IS NOT NULL
          GROUP BY 1, 2)
       SELECT ${label} AS label, tier, sum(n)::int n,
              round((sum(km) / nullif(sum(km_n), 0))::numeric, 1) avg_km
         FROM mix GROUP BY 1, 2 ORDER BY 1, n DESC`, p));
  }));

  /* ───────────────────────── coverage calendar ─────────────────────────
     A collection hole and a quiet week produce the same chart. This is the
     endpoint that tells them apart, and it exists because the Uber backfill has
     a real one: 2026-07-16 to 2026-08-02 holds zero trips between two months
     that hold thousands. */
  app.get('/api/coverage/calendar', wrap(async (req, res) => {
    /* The platform and fleet chips reached this route and were dropped:
       /api/coverage/calendar?platform=uber returned all four sources
       unchanged. Both dimensions are real here — a source IS a platform and
       rollup_day carries a row per fleet — so both are honoured, with one
       caveat kept from the comment below: asking for one PLATFORM narrows the
       calendar to that source's own row, which is what a reader selecting it
       means, while the fleet '*' row remains the default because the question
       is usually whether a source collected at all. */
    const [from, to, platform, fleet] = range(req);
    /* The day grain, precomputed.
       ─────────────────────────────────────────────────────────────────────
       source_day_coverage is an aggregate over the entire trip table. It
       groups every collected row by platform and Dubai day and takes two
       COUNT DISTINCTs in each bucket, and no index narrows that, because a
       year-long window genuinely touches every row. At seven days it is
       cheap; at three hundred and sixty-five it is two hundred thousand rows
       hashed into fifteen hundred buckets each carrying two distinct sets,
       and it ran past the gateway's seventy-five seconds. The windows this
       page exists for — the wide ones, where a four-month hole is visible at
       all — were the only windows it could not answer.

       rollup_day already holds this, at this grain, refreshed after every
       collection: its per-platform rows carry every row that landed on a day,
       the distinct plates that drove it, and the people who drove them. So
       the page reads those, and computes the grain live only when the rollup
       has nothing for the window — a fresh database, or a deploy that lands
       before the first collection. The fallback is the ORIGINAL query rather
       than a restatement of it, because a fast path and a slow path written as
       two different statements are two answers to one question, and only one
       of them ever gets fixed.

       Which rollup rows: a source IS a platform, so the stored platform '*'
       row is excluded — it is the total across every collector, not a
       collector. fleet_id '*' is the row that is wanted, because the question
       here is whether a SOURCE was collecting at all, not whether it was
       collecting for one fleet.

       One measure changes, and for the better. The view counted distinct
       driver_ext_id — the provider's number for an account — so a driver the
       provider names but never numbers did not exist to it, and a hotel day
       worked by four named drivers reported zero drivers. Zero and unknown are
       different facts, and this page of all pages should not confuse them.
       rollup_day counts distinct PEOPLE, folded across a person's several
       platform accounts, which is what every other page in this product counts
       and what this calendar's tooltip has always claimed to say. */
    const P = [from, to, platform, fleet];
    const rollupReady = (await q(
      `SELECT 1 FROM rollup_day
        WHERE day BETWEEN $1::date AND $2::date
          AND platform <> '*' AND fleet_id = coalesce($4, '*')
          AND ($3::text IS NULL OR platform = $3) LIMIT 1`, P)).length > 0;
    /* to_char on either path, not the raw date: the driver hands a DATE back
       as a JS Date whose string form is "Tue Aug 01 2026 …", and slicing ten
       characters off that yields "Tue Aug 01" — which then parses as the year
       2001 and moved every gap in this report a quarter of a century into the
       past. */
    const coverageSql = rollupReady
      ? `SELECT r.platform AS source, to_char(r.day, 'YYYY-MM-DD') AS day,
                r.trips AS rows, r.vehicles AS plates, r.drivers
         FROM rollup_day r
         WHERE r.day BETWEEN $1::date AND $2::date
           AND r.platform <> '*' AND r.fleet_id = coalesce($4, '*')
           AND ($3::text IS NULL OR r.platform = $3)
         ORDER BY 1, 2`
      : `SELECT source, to_char(day, 'YYYY-MM-DD') AS day, rows, plates, drivers
       FROM source_day_coverage
       WHERE day BETWEEN $1::date AND $2::date
         AND ($3::text IS NULL OR source = $3)
         AND ($4::text IS NULL OR true)
       ORDER BY source, day`;
    const rows = await q(coverageSql, P);
    const bySource = new Map();
    for (const r of rows) {
      const s = bySource.get(r.source) || { source: r.source, days: [], total: 0 };
      s.days.push({ day: r.day, rows: r.rows, plates: r.plates, drivers: r.drivers });
      s.total += r.rows;
      bySource.set(r.source, s);
    }
    const out = [...bySource.values()].map((s) => {
      /* One definition of a gap, shared with /api/coverage — see
         api/coverage_gaps.js. Its rule is the one this had: gaps are counted
         only INSIDE a source's own observed span, because a feed that started
         in March has no hole in January. */
      return { source: s.source, total_rows: s.total, ...spanGaps(s.days, lastWholeDay(dubaiDay(Date.now()), to)), days: s.days };
    }).sort((a, b) => b.total_rows - a.total_rows);

    /* ── the question this page could not answer ──────────────────────────
       A hole in one source is a collection failure. The SAME hole in two
       independent providers, over the same days, resuming on the same day, is
       almost certainly not: it is a fleet that was not operating.

       This one is live right now. Uber is dark 2025-10-23 → 2026-02-22 and FMS
       is dark 2025-09-21 → 2026-02-22, and the two resume on the identical
       day. Uber's report API and a Chinese telematics box do not share an
       outage. Reading the coverage page as it stood, somebody would spend a
       week trying to re-fetch four months that were never driven.

       The distinction is worth making explicitly rather than leaving to the
       reader, because the two conclusions lead to opposite actions: re-run the
       collector, or stop trying. */
    const dayKeys = [];
    for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) {
      dayKeys.push(new Date(t).toISOString().slice(0, 10));
    }
    /* Two different populations, deliberately.

       DARK is over sources with a collecting span — a source that has reported
       on exactly one day has no interior, so "it was dark on the 8th" says
       nothing about it.

       LIVE is over EVERY source. Anything that saw a single row that day means
       the day was not silent, whatever the source's span looks like. Computing
       both over the same restricted set let a one-day source report inside a
       claimed fleet-wide silence without breaking it — which is precisely the
       false positive this whole block exists to avoid, since a window that is
       'evidence the fleet was not working' collapses the moment one trip
       lands in it. */
    const spans = out.filter((s) => s.first_day && s.last_day && s.days_with_data > 1);
    const seenBy = new Map(out.map((s) => [s.source, new Set(s.days.map((d) => d.day))]));
    const inSpan = (s, d) => d >= s.first_day && d <= s.last_day;

    const shared = [];
    let run = null;
    for (const d of dayKeys) {
      const dark = spans.filter((s) => inSpan(s, d) && !seenBy.get(s.source).has(d)).map((s) => s.source);
      const live = out.filter((s) => seenBy.get(s.source).has(d)).map((s) => s.source);
      if (dark.length >= 2 && live.length === 0) {
        const key = dark.slice().sort().join(',');
        if (run && run.key === key) { run.to = d; run.days++; }
        else { if (run) shared.push(run); run = { key, sources: dark.slice().sort(), from: d, to: d, days: 1 }; }
      } else if (run) { shared.push(run); run = null; }
    }
    if (run) shared.push(run);

    /* WAS A GAP EVER ASKED FOR?
       ──────────────────────────────────────────────────────────────────────
       This is the distinction that decides what to do about a hole, and it is
       the one the page could not make. FMS is dark for 155 days over a period
       Uber — now fully collected — shows as busy, and the obvious reading was
       a broken collector. The collection_run chunk records say otherwise:
       every window covering that period was requested and came back with zero
       rows and no error. The provider was asked and answered "nothing".

       So the FMS hole is not a collection failure. It is the date the
       telematics boxes started reporting. Nobody should spend another hour
       trying to re-fetch it, and nothing in this product said so until the
       per-window records existed to say it.

       Only a request that came back clean counts as an answer. One that
       failed is still an open question until a later one succeeds.

       collection_run.detail IS the list of windows, not a wrapper around one.
       logRun stores chunks.map(...) — a bare array, as schema_v12 documents and
       as /api/status has always read it — and this asked for detail -> 'chunks'
       instead. In Postgres that is not an error: a text key against a JSON
       array is NULL, so coalesce handed the expansion an empty array, this
       query returned nothing on every row, and every hole in the product fell
       through to "no record of anyone asking". The page whose whole purpose is
       telling a hole worth chasing from one the provider has already answered
       was giving the chasing answer to all of them, and the only reason the
       tests agreed was that the fixture wrote a shape the collector does not.

       jsonb_typeof rather than a bare expansion, because JSONB guarantees no
       shape: a row holding anything but an array contributes no windows,
       instead of failing the statement and taking the page down with it. */
    /* A run that lists no windows (Yango's) answers for its own dates when it
       finished clean; the alert windows are left out, because a refused alert
       request says nothing about a day of trips (coverage_gaps.js dayAnswer
       has both measurements). */
    const attempts = await q(
      `SELECT source, fleet_id AS fleet,
              (c ->> 'from') AS from_day, (c ->> 'to') AS to_day,
              (c ->> 'error') IS NOT NULL AS failed,
              max(finished_at) AS last_tried
       FROM collection_run r,
            jsonb_array_elements(
              CASE WHEN jsonb_typeof(r.detail) = 'array' THEN r.detail ELSE '[]'::jsonb END) c
       WHERE c ? 'from' AND c ? 'to' AND coalesce(c ->> 'kind', '') <> 'alerts'
       GROUP BY 1, 2, 3, 4, 5
       UNION ALL
       SELECT source, fleet_id, to_char(window_start, 'YYYY-MM-DD'), to_char(window_end, 'YYYY-MM-DD'),
              false, max(finished_at)
         FROM collection_run
        WHERE status = 'ok' AND window_start IS NOT NULL AND window_end IS NOT NULL
          AND (detail IS NULL OR jsonb_typeof(detail) <> 'array' OR jsonb_array_length(detail) = 0)
        GROUP BY 1, 2, 3, 4`);
    const askedFor = new Map();   // source -> [{ fleet, from, to, failed, at }]
    for (const a of attempts) {
      if (!a.from_day || !a.to_day) continue;
      if (fleet && a.fleet && a.fleet !== fleet) continue;
      if (!askedFor.has(a.source)) askedFor.set(a.source, []);
      askedFor.get(a.source).push({ fleet: a.fleet, from: a.from_day, to: a.to_day, failed: a.failed,
        at: a.last_tried ? new Date(a.last_tried).toISOString() : '' });
    }
    /* Coverage is by the UNION of windows, not by any single one.
       The first version of this asked whether ONE chunk spanned the whole gap.
       Collectors chunk by month; a 155-day hole is never spanned by a monthly
       window, so the live FMS gap — requested six times over, every window
       answered with zero rows and no error — was labelled "no record of
       asking", which is the opposite of what the records say. The check has to
       be per day: is every day of this hole inside some window that came back? */
    const dayList = (gFrom, gTo) => {
      const out2 = [];
      for (let t = Date.parse(gFrom); t <= Date.parse(gTo); t += 864e5) {
        out2.push(new Date(t).toISOString().slice(0, 10));
      }
      return out2;
    };

    for (const s of out) {
      const mine = askedFor.get(s.source) || [];
      const judge = (g) => {
        const said = dayList(g.from, g.to).map((d) => dayAnswer(d, mine));
        const n = (k) => said.filter((x) => x === k).length;
        const failedDays = n('failed'), answeredDays = n('answered');
        return {
          ...g,
          // Three states, and only the last two are worth chasing.
          verdict: failedDays ? 'window_failed'
            : answeredDays === said.length ? 'asked_and_empty'
              : 'never_asked',
          // A partly-requested gap is still "never asked" as a verdict — you
          // cannot conclude anything from a hole with unrequested days in it —
          // but saying how much of it WAS requested is the difference between
          // "start the backfill" and "it is nearly done".
          days_answered: answeredDays,
          days_failed: failedDays,
          days_unrequested: said.length - answeredDays - failedDays,
        };
      };
      s.gaps = (s.gaps || []).map(judge);
      if (s.open_gap) s.open_gap = judge(s.open_gap);
      s.gaps_asked_and_empty = s.gaps.filter((g) => g.verdict === 'asked_and_empty')
        .reduce((a, g) => a + g.days, 0);
      s.gaps_never_asked = s.gaps.filter((g) => g.verdict === 'never_asked')
        .reduce((a, g) => a + g.days, 0);
      s.gaps_window_failed = s.gaps.filter((g) => g.verdict === 'window_failed')
        .reduce((a, g) => a + g.days, 0);
    }

    res.json({
      window: [from, to],
      sources: out,
      /* Windows where two or more independent sources were each inside their
         own collecting span and each saw nothing, with no other source seeing
         anything either. Reported separately from per-source gaps because the
         conclusion is different: this is evidence about the fleet, not about
         the collector. */
      shared_silence: shared
        .filter((g) => g.days >= 3)
        .sort((a, b) => b.days - a.days)
        .slice(0, 10)
        .map(({ key, ...g }) => g),
    });
  }));
  /* The only completeness figure here that is not computed from our own rows.
     ─────────────────────────────────────────────────────────────────────────
     /api/coverage/calendar above counts the trip table and reports gaps in it.
     It is honest and it is self-referential: it can see a day that went
     missing entirely and it cannot see a day we collected a tenth of, because
     that day has rows on it and therefore is not a gap.

     The March 2026 measurement is what that blind spot looks like in practice.
     Trips per active driver per day fall from 10.0 in February to 3.4 in
     March, in the SAME month, by the same three quarters, in both fleets —
     Ecosine 17,385 to 4,203, Egari 8,052 to 1,862 — across two separate
     businesses holding two separate Uber orgs. The calendar called that year
     complete, with gaps: [] and missing_days: 0, because every day had rows.

     So this reads uber_trip_audit, where a nightly job records what Uber
     itself said when asked again for a window we already hold. It computes
     nothing: an Uber report costs minutes at the provider, so the answer is
     read, not produced.

     Anything this returns is a statement about TRIPS. Money has a rolling
     192-day horizon and ratings have no history at all, and a reader who sees
     one green tick must not conclude three. */
  app.get('/api/coverage/verified', wrap(async (req, res) => {
    const fleet = ['ecosine', 'egari'].includes(String(req.query.fleet)) ? String(req.query.fleet) : null;
    /* The other two horizons, beside the one being verified.
       ─────────────────────────────────────────────────────────────────────
       A reader who sees a month of trips confirmed against Uber will read it
       as "that month is verified", and for money and ratings that is false in
       two different ways. Uber serves earnings on a rolling window of roughly
       192 days — a probe on 2026-08-31 was answered for 2026-02-20 and not for
       2026-02-01 — so the money horizon walks forward daily and everything
       behind it is permanently unpriced. A rating has no time dimension at
       all: GetDriver returns one current number, so the history starts the day
       we first asked and can never reach back. Stated here, from the tables
       themselves, so the page says it with dates rather than adjectives. */
    /* ONE FLEET, for a reader whose access covers one fleet (api/access/
       one_fleet.js). The windows and every total below already follow the
       fleet the gate writes into ?fleet=; the two horizons counted both
       fleets' money days and rating readings beside one fleet's windows.
       Narrowed ($1), they count that fleet's rows alone. */
    const only = onlyFleet(req);
    const ONE = only ? ' AND fleet_id = $1' : '';
    const [money] = await q(
      `SELECT to_char(min(day), 'YYYY-MM-DD') AS from_day,
              to_char(max(day), 'YYYY-MM-DD') AS to_day, count(*)::int AS rows
         FROM driver_payout_day WHERE platform = 'uber'${ONE}`, only ? [only] : []);
    const [rating] = await q(
      `SELECT to_char(min(observed_on), 'YYYY-MM-DD') AS from_day,
              to_char(max(observed_on), 'YYYY-MM-DD') AS to_day, count(*)::int AS rows
         FROM driver_rating_history WHERE platform = 'uber'${ONE}`, only ? [only] : []);
    const rows = await q(
      `SELECT fleet_id, kind, to_char(window_from, 'YYYY-MM-DD') AS window_from,
              to_char(window_to, 'YYYY-MM-DD') AS window_to, verified_at,
              uber_rows, our_rows, in_both, uber_only, ours_only,
              agreement_pct::float8 AS agreement_pct, outside_window,
              error, past_retention, took_ms, sample_missing, days, misfiled
         FROM uber_trip_audit
        WHERE ($1::text IS NULL OR fleet_id = $1)
        ORDER BY window_from DESC, kind, fleet_id`, [fleet]);
    /* Totalled over MONTHS alone. The table also holds four rolling Mon-Sun
       weeks per fleet, and a week sits inside a month — summing both counts
       every trip in that week twice and divides an agreement percentage by a
       doubled denominator, which would inflate the one number this whole
       panel asks to be trusted on. The weeks are listed, never added. */
    const measured = rows.filter((r) => !r.error);
    const months = measured.filter((r) => r.kind !== 'week');
    const sum = (k) => months.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    /* Counts of WINDOWS are over every row, including the weeks: a week that
       disagrees is a finding and dropping it would hide the most recent one
       there is. Sums of TRIPS are over months alone, for the overlap reason
       above. The two populations differ on purpose and are named separately
       so nothing has to guess which it is looking at. */
    const disagreeing = measured.filter((r) => (r.uber_only || 0) > 0);
    res.json({
      windows: rows,
      verified_windows: rows.length,
      measured_windows: measured.length,
      measured_months: months.length,
      /* Named so a reader of the JSON knows the totals below are not over
         every row it just received. */
      totals_over: 'whole calendar months only; week windows are listed but never added',
      /* A window Uber will not serve any more is not a failure of ours, and
         counting it as one would put a permanent red mark on every month past
         retention. */
      past_retention_windows: rows.filter((r) => r.past_retention).length,
      errored_windows: rows.filter((r) => r.error && !r.past_retention).length,
      disagreeing_windows: disagreeing.length,
      uber_rows: sum('uber_rows'), our_rows: sum('our_rows'),
      trips_uber_has_that_we_never_stored: sum('uber_only'),
      /* Trips Uber served for one fleet that we hold under the other. A
         reconciliation defect, not loss — kept out of the number above and
         reported beside it, because moving it into the headline would be the
         one overstatement that discredits the whole panel. */
      trips_filed_under_the_other_fleet: sum('misfiled'),
      agreement_pct: sum('uber_rows')
        ? Math.round(((sum('uber_rows') - sum('uber_only')) / sum('uber_rows')) * 1000) / 10 : null,
      last_verified_at: rows.reduce((a, r) => (!a || r.verified_at > a ? r.verified_at : a), null),
      verifies: 'trips only. Uber money is a rolling 192-day window and a rating has no history to check.',
      horizons: {
        money: { ...money, note: 'Uber serves earnings on a rolling window of about 192 days. Trips '
          + 'older than that are on record with no money against them, permanently — asking again '
          + 'returns nothing.' },
        rating: { ...rating, note: 'Uber reports a rating as one current number with no history. This '
          + 'record starts the day we first asked and grows one reading per driver per week; it can '
          + 'never be backfilled.' },
      },
    });
  }));

  /* ───────────────────────── corridors ─────────────────────────
     Where the work starts and ends. Every channel returns a formatted address
     rather than a place id, so the community is parsed out of the string; the
     response says so, because a parsed area is evidence of a pattern and not a
     geofence.

     The page asks three things — which corridors carry the work, which areas
     the work starts in, and how many of each there are altogether — and it
     asked them as five separate aggregations of the same window, each one
     pulling the same address strings apart again to build its group key. All
     three are readings of one table at corridor grain, so the corridor grain
     is computed once and everything else is derived from it.

     The origins panel and the three tiles are over a NARROWER set of rows than
     the corridor list: a trip that names only a drop-off is a corridor out of
     nowhere, and it has no origin at all. That restriction rides on the
     corridor row as a count of its own rather than becoming another pass.

     The three shapes come back in one result set with a kind on each row,
     because splitting them in JS costs nothing and a second statement would
     cost a second scan. */
  /* The seconds a booking took, from whichever of the two the record has.
     A channel's own duration wins where it files one; otherwise the gap
     between the request and the dropoff, which every page in this product
     that measures on-trip time already uses (api/performer_routes.js:93,
     api/public/trip.js:67). Bounded: an end at or before the request is a
     clock artefact, and no Dubai corridor takes six hours. */
  const TRIP_SECONDS = `coalesce(duration_s,
    CASE WHEN ended_at IS NOT NULL AND ended_at > requested_at
          AND ended_at < requested_at + interval '6 hours'
         THEN extract(epoch FROM (ended_at - requested_at)) END)`;

  /* ── THE WAVE, OVER DAYS THAT HAVE HAD ONE ────────────────────────────────
     "Morning wave or evening wave" asks which way an area leans, and it is a
     RATIO of two hour windows — 05:00–09:59 against 16:00–21:59, Dubai (the
     SQL is BETWEEN 5 AND 9 and BETWEEN 16 AND 21, so both run to :59; the page
     said :00 in its tooltip and was an hour short in each direction). Both
     were counted over every day the window touches, today included, and today
     has had a morning and, until 22:00, only part of an evening or none.

     Measured against /api/geo/corridors on production, 2026-09-02 at 18:07
     Dubai — morning / evening per pickup area:

       Sep 1 alone (whole)   Al Garhoud 17 / 21   Business Bay 2 / 8
       Sep 2 alone (part)    Al Garhoud 11 /  6   Business Bay 9 / 1
       Sep 1–2 together      Al Garhoud 28 / 27   Business Bay 11 / 9

     Both areas are evening-heavy on the only day that finished, and both flip
     to morning-heavy the moment the part-day is folded in. The page drew the
     flipped version. Earlier the same day, at 15:17, the today-only window
     returned evening = 0 for EVERY area and the page drew the whole fleet as
     a morning fleet.

     An evening that has not happened is not a quiet evening. So a day enters
     BOTH halves or NEITHER, and it enters them once its evening window has
     closed — 22:00 Dubai, one hour past the last evening hour. Before that the
     day is held out of the wave entirely (its trips still count everywhere
     else on the page) and the response names it, so the page can say which
     days the ratio is over instead of implying it is over all of them.

     Right at both ends of the clock by construction: at 23:59 Dubai today has
     had its evening and is counted like any other day, and at 00:05 it is held
     out — which is the only thing stopping four mornings and no evening from
     turning an evening-heavy area over. */
  const WAVE_M = [5, 9];
  const WAVE_E = [16, 21];
  const WAVE_CLOSES = 22;
  /* Evaluated in Postgres against the Dubai clock rather than the session's
     UTC one, for the same reason local_day is: at 02:00 Dubai the server's
     date is still yesterday and the fleet works through that hour. */
  const WAVE_DONE = `local_day < ((now() AT TIME ZONE 'Asia/Dubai')::date
      + CASE WHEN (now() AT TIME ZONE 'Asia/Dubai')::time >= time '${WAVE_CLOSES}:00'
             THEN 1 ELSE 0 END)`;

  app.get('/api/geo/corridors', wrap(async (req, res) => {
    const p = range(req);
    const [winFrom, winTo] = p;
    /* Which half of the page is being asked for.
       ─────────────────────────────────────────────────────────────────────
       Cold at a 12-month window this endpoint measured 8.45s and the page 7.9
       to 14.4s, all of it one skeleton. The KPI row and the origins panel are
       a roll-up of the same aggregate the corridor list needs, so they can be
       painted the moment it lands rather than after 120 corridor rows have
       been ordered and cut. `part=summary` returns the totals and origins,
       `part=corridors` the list; no `part` returns everything, which is what
       every existing caller gets. */
    const part = ['summary', 'corridors'].includes(req.query.part) ? req.query.part : null;
    const wantCorridors = part !== 'summary';
    const wantSummary = part !== 'corridors';
    const rows = await q(
      `WITH base AS (
         SELECT coalesce(${areaOf('pickup_addr')}, '(unrecorded)') AS from_area,
                coalesce(${areaOf('dropoff_addr')}, '(unrecorded)') AS to_area,
                count(*)::int AS trips,
                round(avg(distance_km) FILTER (WHERE has_distance)::numeric, 1) AS avg_km,
                /* THE TIME A CORRIDOR TAKES, WHICH THIS PAGE IS FOR.
                   ────────────────────────────────────────────────────────
                   duration_s is declared on sql/schema.sql:64, mapped from
                   Uber's "Trip Duration" in src/probe.js, and written by
                   nothing — so avg_min was NULL on all 119 corridors in every
                   window, on the page whose whole subject is which routes
                   carry the work and what they cost in time.

                   The measurement exists. 180 of 200 production bookings
                   carry BOTH requested_at and ended_at, and #trip has always
                   shown their difference ("3 min · requested to ended — the
                   channel reports no duration") while this page said nothing
                   was measured about the same trips. Two pages disagreeing
                   about whether a figure exists is the failure this product
                   is built to avoid.

                   It is request-to-dropoff, not drive time: it contains the
                   approach and the rider's wait, and the page says so rather
                   than presenting one as the other. Bounded on both sides —
                   an end before the request is a clock artefact and six hours
                   is not a Dubai corridor — so one bad row cannot move a
                   corridor's average by an hour. */
                round(avg(${TRIP_SECONDS})::numeric / 60, 1) AS avg_min,
                /* The denominator the average actually used. "priced" counted
                   price IS NOT NULL while avg_fare additionally excluded
                   complimentary rides, so the printed "N priced" was not the N
                   the AED beside it was divided by. A complimentary ride has a
                   price of zero that is not a price; counted separately rather
                   than folded into either. */
                count(*) FILTER (WHERE price IS NOT NULL AND NOT is_complimentary)::int AS priced,
                count(*) FILTER (WHERE is_complimentary)::int AS complimentary,
                round(avg(price) FILTER (WHERE price IS NOT NULL AND NOT is_complimentary)::numeric, 2) AS avg_fare,
                /* WHAT A ROUTE EARNS (side stage, 2026-12-25). The page ranks
                   routes and could only rank them by how often they were
                   driven, so "which route earns the most" had no answer on
                   the page that lists the routes. gross is the sum avg_fare is
                   the mean of, over the same bookings; the rate is the
                   definition /api/kpis prints (place_sql.js RATE_SQL) — fare
                   over kilometres, both sums over the bookings that carry
                   BOTH, because a fare with no distance under it inflates the
                   rate and a distance with no fare deflates it. */
                sum(price) FILTER (WHERE price IS NOT NULL AND NOT is_complimentary) AS gross,
                sum(price) FILTER (WHERE price IS NOT NULL AND NOT is_complimentary AND has_distance) AS rate_fare,
                sum(distance_km) FILTER (WHERE price IS NOT NULL AND NOT is_complimentary AND has_distance) AS rate_km,
                count(*) FILTER (WHERE price IS NOT NULL AND NOT is_complimentary AND has_distance)::int AS rate_n,
                /* How many rows carried a duration at all. avg_min is NULL on
                   every corridor in every window because duration_s is never
                   written by any collector, though sql/schema.sql:64 declares
                   it and src/probe.js maps Uber's "Trip Duration" to it. A
                   column of dashes with no denominator reads as "these trips
                   took no time"; with the count beside it the page can say the
                   field is not collected. */
                count(${TRIP_SECONDS})::int AS min_n,
                /* Which of the two answered, so the page can name the basis
                   rather than implying a channel reported it. */
                count(duration_s)::int AS min_reported_n,
                array_agg(DISTINCT platform) AS platforms,
                -- The pickup-only measures, carried at corridor grain so the
                -- origins panel is a roll-up rather than another scan. The
                -- distance average is kept as its two halves because an
                -- average of averages is not an average.
                /* AN EMPTY STRING IS NOT AN ADDRESS, and IS NOT NULL says it is.
                    ──────────────────────────────────────────────────────────
                    Uber sends a blank pickup address on 23.0% of the trips it
                    marks settled offline, against 2.4% of every other Uber
                    trip — measured over 4,000 August 2026 bookings. Those
                    arrive as '' and not as NULL, because csv-parse hands an
                    empty cell back as an empty string, so every FILTER here
                    counted them as pickups that HAVE an address and then
                    bucketed them into '(unrecorded)' — which is the one place
                    a reader looks to find out how many are missing.

                    AREA above already gets this right: it is
                    nullif(btrim(...), ''), so the empty string was excluded
                    from the numerator and counted in the denominator. Every
                    share on this page was therefore taken over a base that
                    included rows the page had already decided it could not
                    place. */
                count(*) FILTER (WHERE coalesce(btrim(pickup_addr), '') <> '')::int AS from_trips,
                count(*) FILTER (WHERE coalesce(btrim(pickup_addr), '') <> '' AND ${WAVE_DONE}
                                   AND local_hour BETWEEN ${WAVE_M[0]} AND ${WAVE_M[1]})::int AS from_morning,
                count(*) FILTER (WHERE pickup_addr IS NOT NULL AND ${WAVE_DONE}
                                   AND local_hour BETWEEN ${WAVE_E[0]} AND ${WAVE_E[1]})::int AS from_evening,
                sum(distance_km) FILTER (WHERE has_distance
                  AND coalesce(btrim(pickup_addr), '') <> '') AS from_km,
                count(distance_km) FILTER (WHERE has_distance
                  AND coalesce(btrim(pickup_addr), '') <> '') AS from_km_n
           FROM trip_ext
          /* FB, not F. Every other demand endpoint in this product counts
             bookings; this one counted raw trips, so FMS telematics twins —
             the tracker's own record of journeys the ride platforms already
             reported — were charted as demand. Measured at days=7: unfiltered
             gave corridors_3plus 302 / corridors_all 3,303 / origins_all 703,
             and &platform=fms ALONE gave 187 / 1,217 / 193, so FMS supplied
             62% of "corridors seen 3+ times". The list carried rows like
             "Dubai | United Arab Emirates, | 93 | fms", and the top origin
             "Dubai" was 985 trips of which 805 were twins. */
          WHERE ${FB} AND (coalesce(btrim(pickup_addr), '') <> ''
                            OR coalesce(btrim(dropoff_addr), '') <> '')
          GROUP BY 1, 2),
       corridor AS (
         SELECT row_number() OVER () AS seq, c.*
           FROM (SELECT * FROM base WHERE ${wantCorridors ? 'trips >= 3' : 'false'}
                  ORDER BY trips DESC LIMIT 120) c),
       origin AS (
         SELECT row_number() OVER () AS seq, o.*
           FROM (SELECT from_area AS area, sum(from_trips)::int AS trips,
                        sum(from_morning)::int AS morning, sum(from_evening)::int AS evening,
                        round((sum(from_km) / nullif(sum(from_km_n), 0))::numeric, 1) AS avg_km
                   FROM base WHERE ${wantSummary ? 'true' : 'false'} GROUP BY 1
                  HAVING sum(from_trips) > 0
                  ORDER BY trips DESC LIMIT 60) o)
       SELECT 'corridor' AS kind, seq, from_area, to_area, trips, avg_km, avg_min, min_n,
              min_reported_n, priced,
              complimentary, avg_fare, platforms, NULL::int AS morning, NULL::int AS evening,
              NULL::int AS corridors_3plus, NULL::int AS corridors_all, NULL::int AS origins_all,
              NULL::int AS pickups_all, NULL::int AS pickups_named,
              round(gross::numeric, 2) AS gross, round((rate_fare / nullif(rate_km, 0))::numeric, 2) AS revenue_per_km,
              rate_n, NULL::int AS same_area, NULL::numeric AS same_area_km
         FROM corridor
       UNION ALL
       SELECT 'origin', seq, area, NULL, trips, avg_km, NULL, NULL, NULL, NULL,
              NULL, NULL, NULL, morning, evening,
              NULL, NULL, NULL, NULL, NULL,
              NULL, NULL, NULL, NULL, NULL
         FROM origin
       UNION ALL
       /* Counted over every corridor, not over the lists. The page's "Distinct
          pickup areas" and "Corridors seen 3+ times" tiles were the lengths of
          lists capped at 60 and 120 rows — right until the fleet works more
          than 120 distinct corridors, at which point both tiles quietly become
          the cap. One row, always, so an empty window still states its zeroes. */
       SELECT 'total', 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
              NULL, NULL, NULL, NULL, NULL,
              count(*) FILTER (WHERE from_trips >= 3)::int,
              count(*) FILTER (WHERE from_trips > 0)::int,
              count(DISTINCT from_area) FILTER (WHERE from_trips > 0 AND from_area <> '(unrecorded)')::int,
              /* The two denominators the page needs and could not compute.
                 The origins list is the top 60 areas of 1,237, so a share
                 taken over the rows it received is a share of a truncated
                 base -- "the top five areas are 52.4%" was 52.4% OF THE
                 SIXTY, not of the window. These count every corridor in the
                 base CTE, which is the whole window. */
              sum(from_trips)::int,
              sum(from_trips) FILTER (WHERE from_area <> '(unrecorded)')::int,
              /* The line the length-against-fare chart is read against, and
                 the bookings that start and end in one area — both over every
                 route in the window. The page added the second up over the 119
                 rows it was sent and gave it as a share of those rows, a third
                 base beside two others. */
              NULL, round((sum(rate_fare) / nullif(sum(rate_km), 0))::numeric, 2), sum(rate_n)::int,
              coalesce(sum(from_trips) FILTER (WHERE from_area = to_area AND from_area <> '(unrecorded)'), 0)::int,
              round((sum(from_km) FILTER (WHERE from_area = to_area AND from_area <> '(unrecorded)')
                / nullif(sum(from_km_n) FILTER (WHERE from_area = to_area AND from_area <> '(unrecorded)'), 0))::numeric, 1)
         FROM base
       ORDER BY 1, 2`, p);

    const totalRow = rows.find((r) => r.kind === 'total');
    const t = {
      corridors_3plus: totalRow?.corridors_3plus ?? 0,
      corridors_all: totalRow?.corridors_all ?? 0,
      origins_all: totalRow?.origins_all ?? 0,
      /* Every pickup in the window, and the part of it that carries a
         parseable area. One denominator for every share on the page. */
      pickups_all: totalRow?.pickups_all ?? 0,
      pickups_named: totalRow?.pickups_named ?? 0,
      same_area: totalRow?.same_area ?? 0,
      same_area_km: totalRow?.same_area_km ?? null,
      revenue_per_km: totalRow?.revenue_per_km ?? null,
    };
    const corridors = rows.filter((r) => r.kind === 'corridor').map((r) => ({
      from_area: r.from_area, to_area: r.to_area, trips: r.trips, avg_km: r.avg_km,
      avg_min: r.avg_min, min_n: r.min_n, min_reported_n: r.min_reported_n,
      priced: r.priced, complimentary: r.complimentary,
      avg_fare: r.avg_fare, gross: r.gross, revenue_per_km: r.revenue_per_km, rate_n: r.rate_n,
      platforms: r.platforms,
    }));
    const origins = rows.filter((r) => r.kind === 'origin').map((r) => ({
      area: r.from_area, trips: r.trips, morning: r.morning, evening: r.evening, avg_km: r.avg_km,
    }));
    const shown = corridors.filter((r) => r.from_area !== '(unrecorded)' || r.to_area !== '(unrecorded)');
    /* The day the wave cannot describe yet, named rather than silently
       dropped. Null once 22:00 Dubai has passed, because from then on today
       has had both of its windows and is counted like any other day.

       Counted here rather than in SQL: this endpoint reads trip_ext exactly
       once by design (it was 8.45s cold at a 12-month window and test/
       aggregates.test.mjs pins the single scan), and how many days a date
       range holds is arithmetic on two strings, not a question for the
       database. Calendar days, so an unbounded ask reports null rather than
       nine thousand — a sentence a reader would have to take on trust. */
    const nowAt = new Date();
    const today = dubaiDay(nowAt);
    const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(nowAt);
    const waveOpen = hhmm < `${WAVE_CLOSES}:00`;
    /* Anchored at noon so adding or subtracting a day cannot cross a midnight
       and land on the wrong date. */
    const shiftDay = (d, n) => {
      const x = new Date(`${d}T12:00:00Z`);
      x.setUTCDate(x.getUTCDate() + n);
      return x.toISOString().slice(0, 10);
    };
    const spanDays = (a, b) => Math.round(
      (Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5) + 1;
    const bounded = winFrom > '2000-01-01' && winTo < '2100-01-01';
    /* The last day whose evening window has closed, clipped to the window. */
    const lastWave = (() => {
      const cutoff = waveOpen ? today : shiftDay(today, 1);
      const end = winTo < cutoff ? winTo : shiftDay(cutoff, -1);
      return end >= winFrom ? end : null;
    })();
    res.json({
      note: 'Areas are parsed from the address text each provider returns, not from a place id. '
        + 'Bookings only — an FMS row is the tracker\'s own record of a journey a ride platform '
        + 'already reported, and counting it would chart the same trip twice.',
      part: part || 'all',
      /* What `morning` and `evening` on each origin are over. Without this the
         page could only say "05:00–09:00 against 16:00–21:00" and had no way
         to tell a reader that one of the days in the window is in neither. */
      wave: {
        morning: WAVE_M,
        evening: WAVE_E,
        days: bounded ? (lastWave ? spanDays(winFrom, lastWave) : 0) : null,
        window_days: bounded ? spanDays(winFrom, winTo) : null,
        live_day: waveOpen && (winFrom <= today && today <= winTo) ? today : null,
        closes: `${WAVE_CLOSES}:00`,
        as_of: hhmm,
      },
      corridors: shown,
      origins,
      totals: t,
      shown: shown.length,
      truncated: t.corridors_all > shown.length,
      origins_shown: origins.length,
      origins_truncated: t.origins_all > origins.length,
      /* How many of the bookings behind these corridors carry a time at all,
         and how many of those a channel actually reported rather than the
         record implying. Both, because they are different claims: no channel
         on this fleet files a duration, so the whole of the first number is
         request-to-dropoff and the page has to be able to say that. */
      duration_measured: corridors.reduce((a, r) => a + (r.min_n || 0), 0),
      duration_reported: corridors.reduce((a, r) => a + (r.min_reported_n || 0), 0),
    });
  }));

  /* ───────────────────────── acceptance funnel ─────────────────────────
     Yango and Bolt report the counts a trip table cannot: how many requests
     were offered, accepted, and who cancelled. This is the only place in the
     data where lost demand is visible at all. */
  /* One covering period per driver, not every report window that touches this one.
     ─────────────────────────────────────────────────────────────────────────
     This summed overlapping Yango report periods. Measured on production at
     days=30, Aliyan Khalil came back as NINE rows totalling 145 offers:
     2026-07-24→08-23 (53), 2026-07-23→08-22 (51) — two 31-day windows offset
     by a day, describing the same work — plus a 7-day and five short windows
     nested inside them. The four KPI tiles above the table were therefore
     about 3× the truth; deduplicated to one covering period per driver the
     same window reads roughly a third of what it did, while the accept and
     complete RATES barely move, because both numerator and denominator were
     inflated by the same duplication.

     The longest period wins: it is the one that covers the window rather than
     a slice of it, and periods_seen says how many were folded away so a reader
     can tell a clean weekly report from a pile of overlapping catch-ups.

     State comes from driver_platform_state, not from `raw ->> 'state'`. The
     two never coexisted in one row: at days=30 production returned 57 rows
     with metrics and 143 with a state, and ZERO with both, so the State column
     on this page was structurally `—` on every visible row for ever. */
  app.get('/api/funnel/drivers', wrap(async (req, res) => {
    const [from, to] = range(req);
    /* ONE FLEET'S FUNNEL, for a reader whose access covers one fleet
       (api/access/one_fleet.js): driver_performance files each platform
       period under the fleet whose account reported it, so the candidates —
       and with them the rows, the total and every per-row rate — are that
       fleet's alone ($3). Null for everyone else: the statement as it was. */
    const only = onlyFleet(req);
    const fp = only ? [from, to, only] : [from, to];
    const metrics = `${J('count_orders_all')}              offered,
              ${J('count_orders_accepted')}         accepted,
              ${J('count_orders_completed')}        completed,
              ${J('count_orders_cancelled_by_driver')} cancelled_driver,
              ${J('count_orders_cancelled_by_client')} cancelled_client,
              ${J('work_time_seconds')}             work_time_seconds,
              ${J('price_cash')}                    price_cash,
              ${J('price_cashless')}                price_cashless,
              ${J('price_platform_commission')}     commission,
              ${J('driver_score')}                  driver_score`;
    /* The dedup key falls back to the name because the hotel channel names
       drivers it never numbers, and grouping every one of those under a NULL
       id would fold separate people into one row. */
    const CAND = `SELECT platform, coalesce(driver_ext_id, driver_name) person_key,
                         driver_name, driver_ext_id, period_start, period_end,
                         (period_end - period_start + 1)::int period_days, ${metrics}
                    FROM driver_performance
                   WHERE period_start <= $2::date AND period_end >= $1::date
                     AND raw IS NOT NULL
                     AND raw ->> 'count_orders_all' IS NOT NULL${only ? ' AND fleet_id = $3' : ''}`;
    const [rows, [t]] = await Promise.all([
      q(`WITH cand AS (${CAND}),
              counted AS (SELECT platform, person_key, count(*)::int periods_seen
                            FROM cand GROUP BY 1,2),
              best AS (SELECT DISTINCT ON (platform, person_key) * FROM cand
                        ORDER BY platform, person_key, period_days DESC, period_start DESC)
         SELECT b.*, c.periods_seen, s.state, s.state_raw, s.can_earn
           FROM best b
           JOIN counted c ON c.platform = b.platform AND c.person_key = b.person_key
           LEFT JOIN driver_platform_state s
             ON s.platform = b.platform AND s.driver_ext_id = b.driver_ext_id
          WHERE b.offered IS NOT NULL
          ORDER BY b.offered DESC NULLS LAST LIMIT 200`, fp),
      /* The list was LIMIT 200 and returned exactly 200 — a cap that has
         already bitten, reported as a complete funnel. */
      q(`WITH cand AS (${CAND}),
              best AS (SELECT DISTINCT ON (platform, person_key) * FROM cand
                        ORDER BY platform, person_key, period_days DESC, period_start DESC)
         SELECT count(*)::int drivers FROM best WHERE offered IS NOT NULL`, fp),
    ]);
    res.json({ window: { from, to }, rows: rows.map((r) => ({
      ...r,
      accept_pct: r.offered > 0 ? round((r.accepted / r.offered) * 100, 1) : null,
      complete_pct: r.accepted > 0 ? round((r.completed / r.accepted) * 100, 1) : null,
      // The commission arrives negative — it is money leaving. Reported as a
      // positive cost with an explicit label rather than a signed number that
      // sums to something meaningless.
      commission_cost: r.commission != null ? round(Math.abs(r.commission), 2) : null,
      gross: r.price_cash != null || r.price_cashless != null
        ? round((NUM(r.price_cash) || 0) + (NUM(r.price_cashless) || 0), 2) : null,
      hours: r.work_time_seconds != null ? round(r.work_time_seconds / 3600, 1) : null,
      cash_pct: (NUM(r.price_cash) || 0) + (NUM(r.price_cashless) || 0) > 0
        ? round(((NUM(r.price_cash) || 0) / ((NUM(r.price_cash) || 0) + (NUM(r.price_cashless) || 0))) * 100, 1)
        : null,
    })),
    total: t?.drivers ?? rows.length,
    shown: rows.length,
    truncated: (t?.drivers ?? 0) > rows.length });
  }));
}

/* ───────────────────────── the analyst ─────────────────────────
   Findings a model proposed and the database then judged. Read-only here; the
   generation pass is a collector job, because it costs a model call and must
   not be triggerable by anyone who loads a page. */
export function analystRoutes(app, { q, wrap, range }) {
  /* What every provider surface actually sends, and which of those fields we
     have nowhere to put. Read from the stored probe rather than run live: the
     credentials live in the collector, and a page load must never be able to
     spend somebody else's API quota. */
  app.get('/api/probe/results', wrap(async (_req, res) => {
    const rows = await q(
      `SELECT provider, surface, ok, http_status, record_count, top_keys, fields,
              unmapped, error, note, probed_at
       FROM provider_probe ORDER BY provider, surface`);
    /* What came back, said once: whether each endpoint responded, was refused
       or was never reached, and where every field ends up. The stored `ok`,
       `error` and `unmapped` were read as they stand, so a connection that
       timed out read as an answer, a refusal in a 200 read as data, and 223
       fields read as thrown away where 114 have no place of ours (2026-12-25). Worked
       out from the stored fields on every read, so a row written by an older
       check is corrected without asking the provider again. */
    res.json(readProbe(rows));
  }));

  app.get('/api/analyst/findings', wrap(async (req, res) => {
    const [from, to] = range(req);
    const verdicts = String(req.query.verdict || 'confirmed').split(',')
      .filter((v) => ['confirmed', 'refuted', 'immaterial', 'unsupported'].includes(v));
    /* analyst_finding records the fleet it was generated for and the chip on
       #analyst reached this route and was dropped. Platform is deliberately
       not applied: a finding is a claim about a metric and a segment, and the
       segment may itself BE a platform — narrowing the list by one would hide
       every finding about the others rather than narrowing anything. */
    /* `view=claims`: the page and the phone read one row a claim (below) and
       never the 230 nightly rows behind them, so they do not ask for those. */
    const rows = req.query.view === 'claims' ? [] : await q(
      /* Overlap, not containment.
         ─────────────────────────────────────────────────────────────────────
         A pass runs over "the last 30 days" measured from the collector's
         clock; the page asks for the last 30 days measured from the reader's.
         The two windows differ by a day, and `window_start >= from` then hid
         every finding at the exact range the page opens on — five confirmed
         claims on production, invisible on the default view and visible at 60
         days. A reader asking about a period wants the analysis that covers
         it. */
      `SELECT * FROM analyst_finding
       WHERE window_start <= $2::date AND window_end >= $1::date
         AND ($3::text[] IS NULL OR verdict = ANY($3))
         AND ($4::text IS NULL OR fleet_id = $4)
       ORDER BY created_at DESC,
                CASE verdict WHEN 'confirmed' THEN 0 WHEN 'refuted' THEN 1
                             WHEN 'immaterial' THEN 2 ELSE 3 END,
                abs(coalesce(effect_pct, 0)) DESC
       LIMIT 300`, [from, to, verdicts.length ? verdicts : null, req.query.fleet || null]);
    // The unit belongs to the metric, not to a guess at the front end: a page
    // deriving "%" from a column name printed a distance difference as a bare
    // number and a fare difference as a percentage.
    const { METRICS, notComparable } = await import('../src/analyst.js');
    for (const r of rows) {
      r.unit = METRICS[r.metric]?.unit ?? '';
      r.metric_label = METRICS[r.metric]?.label ?? r.metric;
    }
    /* ── One finding, however many nights confirmed it (2026-12-25) ────────
       Production: "228 judgements survived the check". The model makes the
       same claims again every night; 336 stored checks are 28 claims. So a
       claim is its dimension, segment, metric and direction, it is counted
       once, under its LATEST check, and it carries how many nights confirmed
       it and between which values. A claim confirmed in November and too
       small tonight is too small, and `last_confirmed` says since when.
       `not_comparable` (src/analyst.js) is counted apart: a tracker journey
       or an Uber adjustment set against bookings decides nothing. */
    const claims = await q(
      `WITH w AS (
         SELECT * FROM analyst_finding
          WHERE window_start <= $2::date AND window_end >= $1::date
            AND ($3::text IS NULL OR fleet_id = $3)
       ), g AS (
         SELECT (array_agg(id ORDER BY created_at DESC, id DESC))[1] AS id,
                count(DISTINCT (created_at AT TIME ZONE 'Asia/Dubai')::date)::int AS nights_checked,
                count(DISTINCT (created_at AT TIME ZONE 'Asia/Dubai')::date) FILTER (WHERE verdict = 'confirmed')::int AS nights_confirmed,
                min(created_at) FILTER (WHERE verdict = 'confirmed') AS first_confirmed,
                max(created_at) FILTER (WHERE verdict = 'confirmed') AS last_confirmed,
                min(measured_value) FILTER (WHERE verdict = 'confirmed') AS measured_min,
                max(measured_value) FILTER (WHERE verdict = 'confirmed') AS measured_max
           FROM w GROUP BY dimension, segment, metric, direction
       )
       SELECT w.*, g.nights_checked, g.nights_confirmed, g.first_confirmed, g.last_confirmed, g.measured_min, g.measured_max
         FROM g JOIN w ON w.id = g.id
        ORDER BY w.created_at DESC, abs(coalesce(w.effect_pct, 0)) DESC, w.id
        LIMIT 300`, [from, to, req.query.fleet || null]);
    const distinct = { confirmed: 0, refuted: 0, immaterial: 0, unsupported: 0, not_comparable: 0 };
    for (const c of claims) {
      c.unit = METRICS[c.metric]?.unit ?? '';
      c.metric_label = METRICS[c.metric]?.label ?? c.metric;
      c.not_comparable = notComparable(c);
      if (c.not_comparable) distinct.not_comparable += 1;
      else if (c.verdict in distinct) distinct[c.verdict] += 1;
    }
    const [counts] = await q(
      `SELECT count(*) FILTER (WHERE verdict = 'confirmed')::int confirmed,
              count(*) FILTER (WHERE verdict = 'refuted')::int refuted,
              count(*) FILTER (WHERE verdict = 'immaterial')::int immaterial,
              count(*) FILTER (WHERE verdict = 'unsupported')::int unsupported,
              count(DISTINCT run_id)::int runs, max(created_at) last_run, max(model) model,
              count(DISTINCT (created_at AT TIME ZONE 'Asia/Dubai')::date)::int nights
       FROM analyst_finding
       /* The same overlap the list above uses. These two predicates were
          written apart and drifted apart: the list matched by overlap and the
          counts by containment, so the page showed eleven findings under four
          tab counts all reading zero. One window rule, both queries. */
       WHERE window_start <= $2::date AND window_end >= $1::date
         AND ($3::text IS NULL OR fleet_id = $3)`, [from, to, req.query.fleet || null]);
    /* What the last pass actually did.
       ─────────────────────────────────────────────────────────────────────
       `configured` was the only thing this endpoint knew, and it reads the
       API process's environment while the analyst runs in the COLLECTOR — so
       it could say "configured" about a component it cannot see. Worse, an
       empty list has three causes and it could distinguish none of them.

       Production, 2026-08-26: confirmed 0, runs 0, last_run null, configured
       true, and the page reporting the analyst as quiet. The collector log
       had it — a 429 from the model endpoint, then a 120-second abort on the
       retry — and nothing wrote it anywhere a page could read. analyst_run
       (sql/schema_v35.sql) is that record, and this is where it surfaces. */
    const [lastRun] = await q(
      `SELECT run_id, outcome, proposed, dropped, confirmed, model, error,
              duration_ms, finished_at
         FROM analyst_run ORDER BY finished_at DESC LIMIT 1`).catch(() => []);
    res.json({
      ...counts, findings: rows, claims, distinct,
      fleet: req.query.fleet || null,
      /* Whether the model that writes these is configured at all. An empty
         list means "no finding" only when the generator can run; with
         no model key set it means the pass has never happened, and the page
         described that as a scheduling delay. */
      configured: !!(process.env.ANALYST_API_KEY || process.env.ARK_API_KEY),
      last_pass: lastRun || null,
      /* The sentence the page prints above an empty list, composed here so
         every surface that shows it says the same thing. */
      empty_reason: rows.length || claims.some((c) => verdicts.includes(c.verdict)) ? null
        : !lastRun ? 'the analyst has not run yet — no pass has been recorded'
          : lastRun.outcome === 'failed'
            ? `the last pass could not reach the model: ${lastRun.error || 'the call failed'}`
            : lastRun.outcome === 'no_model'
              ? 'no model is configured for the collector, so the analyst can measure but not propose'
              : lastRun.outcome === 'empty'
                /* "The model had nothing to say" and "we could not read what
                   it said" are different facts about different problems, and
                   the page reported the first while production was in the
                   second — twelve good proposals thrown away by the parser. */
                ? (lastRun.dropped_reasons
                  ? `the last pass proposed ${lastRun.dropped} and none survived the checks before `
                    + `measurement: ${lastRun.dropped_reasons}`
                  : 'the last pass ran and the model proposed nothing worth checking')
                : 'the last pass ran and nothing it proposed survived measurement',
      platform_applies: false,
    });
  }));

  /* What the checker is allowed to check, published so the rules are readable
     rather than folklore. A threshold nobody can see is a threshold nobody can
     argue with. */
  /* What the model was actually shown.
     ─────────────────────────────────────────────────────────────────────────
     The analyst's whole claim is that a proposal is a hypothesis the database
     then settles — but a reader looking at a refuted finding has no way to see
     the input that produced it, and neither did anybody tuning the prompt. The
     brief is aggregate rows this API already serves in other shapes, computed
     read-only, with no model call and no cost, so exposing it adds no surface
     beyond what #analyst already implies. */
  app.get('/api/analyst/brief', wrap(async (req, res) => {
    const { buildBrief } = await import('../src/analyst.js');
    const [from, to, , fleet] = range(req);
    /* The route's own connection, not the collector's module-level pool: this
       process may not have one, and a 500 reading "ENOTFOUND db" is a worse
       answer than the brief. */
    /* coverageFleet: the one fleet a narrowed reader's brief is counted for
       (api/access/one_fleet.js) — its trip figures follow ?fleet=, which the
       gate rewrote; its per-source coverage follows this. */
    res.json(await buildBrief([from, to, fleet || null],
      { db: { query: (text, params) => q(text, params).then((rows) => ({ rows })) },
        coverageFleet: onlyFleet(req) }));
  }));

  app.get('/api/analyst/rules', wrap(async (_req, res) => {
    const { METRICS, DIMENSIONS, MATERIALITY } = await import('../src/analyst.js');
    res.json({
      metrics: Object.entries(METRICS).map(([k, m]) => ({
        metric: k, label: m.label, kind: m.kind, unit: m.unit, defined_over: m.where })),
      dimensions: Object.keys(DIMENSIONS),
      materiality: MATERIALITY,
      note: 'The model chooses a metric, a dimension and a segment from these lists. It never writes a '
        + 'query. Each claim is measured against the rest of the fleet in the same window, and is only '
        + 'shown as confirmed when it is true, large enough to act on, and larger than the sample size '
        + 'would produce by chance.',
    });
  }));
}

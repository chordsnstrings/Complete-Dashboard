/* The to-do list: what operations should do this month to earn more.
   ──────────────────────────────────────────────────────────────────────────
   Every other page here answers a question. This one proposes an action, which
   is a much stronger claim and needs a much stricter contract. Four rules, and
   each exists because breaking it produces a plausible instruction that wastes
   somebody's week:

   1. EVERY ACTION CARRIES ITS OWN ARITHMETIC. `basis` says in words how the
      size was computed, from which rows. An action nobody can check is an
      opinion with a database behind it.

   2. MEASURED AND MODELLED MONEY NEVER MIX. The Uber export has no fare
      column, so most of this fleet's volume cannot be priced at all. Actions
      touching it report trips, and convert to AED only when the caller
      supplies a rate — reported separately, beside the rate that produced it.

   3. THE SIZE IS THE CEILING, NOT THE EXPECTATION. "Nine idle vehicles at the
      fleet's median output" is what they would earn if every one were
      redeployed and matched the median. Both are optimistic. The field is
      named `ceiling` so nothing downstream reads it as a promise.

   4. AN ACTION WITH NOTHING BEHIND IT IS NOT SHOWN. A zero is not a to-do. */
import { custodyLatest, custodyOverWindow, custodyCountOverWindow, peopleCount, peopleCountStored, JOIN_TRIP } from './custody_sql.js';
import { papersDue, papersToRenew } from './papers.js';
import { licenceDays } from './hr_roster.js';
import { dubaiDay } from './window.js';
import { fleetRoster, setAsidePlates } from './fleet_roster.js';
import { leftPlates } from '../src/car_file.js';

export function playbookRoutes(app, { q, wrap, range, DAYWIN }) {
  app.get('/api/playbook', wrap(async (req, res) => {
    /* The platform and fleet chips were read and thrown away: every query below
       bound only [from, to], so the md5 of /api/playbook was IDENTICAL with no
       filter, &platform=bolt, &platform=uber, &fleet=egari and &fleet=ecosine.
       On a two-fleet operator that means the Egari playbook proposed actions
       sized on Ecosine's cars.

       Where each dimension applies is not uniform, and pretending it is would
       be its own lie:
         PF    — trip-shaped rows, where both a channel and a fleet exist.
         FLEET — the vehicle universe and vehicle documents. A car belongs to a
                 fleet; it does not belong to a booking channel, and
                 vehicle_document.platform is the SOURCE that reported the
                 document ('fms'), never a channel — filtering documents by
                 platform=uber would empty the only loss-avoidance action on
                 the page while the documents were still expiring. */
    const p = range(req);
    const [from, to] = p;
    const PF = (alias = '') => {
      const c = alias ? `${alias}.` : '';
      return `AND ($3::text IS NULL OR ${c}platform=$3) AND ($4::text IS NULL OR ${c}fleet_id=$4)`;
    };
    /* The plates trip and telemetry hold, by skipping through their plate
       indexes (api/telemetry_sql.js TELEMETRY_PLATES): ~150 probes each
       rather than a read of every trip and every fix — both #playbook queries
       took 11–15 s on production 2026-10-05 reading them whole. `plate > ''`
       is the old `plate IS NOT NULL AND plate <> ''`. */
    const PLATES_SKIP = `tp AS (
           (SELECT plate FROM trip WHERE plate > '' ORDER BY plate LIMIT 1)
           UNION ALL
           SELECT (SELECT t.plate FROM trip t WHERE t.plate > tp.plate ORDER BY t.plate LIMIT 1) FROM tp WHERE tp.plate IS NOT NULL
         ),
         tt AS (
           (SELECT plate FROM telemetry_snapshot ORDER BY plate LIMIT 1)
           UNION ALL
           SELECT (SELECT t.plate FROM telemetry_snapshot t WHERE t.plate > tt.plate ORDER BY t.plate LIMIT 1) FROM tt WHERE tt.plate IS NOT NULL
         ),`;
    const FLEET = (alias = '', bind = '$4') => {
      const c = alias ? `${alias}.` : '';
      return `AND (${bind}::text IS NULL OR ${c}fleet_id=${bind})`;
    };
    /* The operator's own revenue-per-booking assumption. Null by default and
       deliberately so: this fleet's only measured rate comes from the hotel
       channel, which is corporate limousine work, and applying it to UberX
       would invent about half a business. */
    /* A booking a recorded hotel payment settled is not to be collected again.
       The amount on this card is Where the money is's and already left it out,
       while the accounts, the bookings and the oldest day did not: with every
       account paid the page still said "nobody has paid for them yet" (review
       of 2026-12-25). */
    const UNPAID = `NOT EXISTS (SELECT 1 FROM hotel_payment_booking hb
             WHERE hb.platform = trip_ext.platform AND hb.external_id = trip_ext.external_id)`;
    const rate = Number(req.query.aed_per_trip) > 0 ? Number(req.query.aed_per_trip) : null;

    const [
      [fleet], idle, blocked, thinSlots, [recv], [cash], expiring, [cancel], strand, licenceKnown,
      recvRows, cashRows, cancelRows, licRead, [measuredRate], aside, left,
    ] = await Promise.all([
      /* The reference numbers every size below is expressed against.

         The vehicle universe is the same union the vehicles directory uses —
         every plate that has ever appeared in a trip, a telemetry fix or a
         document. Counting only plates seen in THIS window reported 93
         vehicles where the directory reported 131, which understates idle
         capacity by exactly the vehicles that are most idle: a car that
         produced nothing and did not even move is invisible to a query
         scoped to the window's own rows. */
      q(`WITH RECURSIVE ${PLATES_SKIP}
         plates AS (
           SELECT plate FROM tp WHERE plate IS NOT NULL
              AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM trip x WHERE x.plate = tp.plate AND x.fleet_id = $4))
           UNION SELECT plate FROM tt WHERE plate IS NOT NULL
              AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM telemetry_snapshot x WHERE x.plate = tt.plate AND x.fleet_id = $4))
           UNION SELECT plate FROM vehicle_document WHERE plate IS NOT NULL ${FLEET()}
         ),
         v AS (
           SELECT p.plate,
                  count(t.*) FILTER (WHERE t.is_booking)::int bookings,
                  count(t.*) FILTER (WHERE NOT t.is_booking)::int journeys
           FROM plates p
           LEFT JOIN trip_norm t ON t.plate = p.plate AND ${DAYWIN('t.requested_at')} ${PF('t')}
           GROUP BY 1)
         SELECT count(*)::int vehicles_seen,
                count(*) FILTER (WHERE bookings > 0)::int earning,
                count(*) FILTER (WHERE bookings = 0 AND journeys > 0)::int moved_only,
                count(*) FILTER (WHERE bookings = 0 AND journeys = 0)::int still,
                /* Whether the journey feed filed ANYTHING in the window. With
                   none, moved_only is 0 and still is every idle car — not
                   because none moved, but because nothing reported movement,
                   and the payload could not tell those apart (plan §4
                   #playbook). The Arkiv page draws the split as not measured
                   when this is 0. */
                coalesce(sum(journeys), 0)::int journeys_in_window,
                percentile_cont(0.5) WITHIN GROUP (ORDER BY bookings)
                  FILTER (WHERE bookings > 0) AS median_bookings
          FROM v`, p),

      // Vehicles on the books that took no booking in the window.
      q(`WITH RECURSIVE ${PLATES_SKIP}
         plates AS (
           SELECT plate FROM tp WHERE plate IS NOT NULL
              AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM trip x WHERE x.plate = tp.plate AND x.fleet_id = $4))
           UNION SELECT plate FROM tt WHERE plate IS NOT NULL
              AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM telemetry_snapshot x WHERE x.plate = tt.plate AND x.fleet_id = $4))
           UNION SELECT plate FROM vehicle_document WHERE plate IS NOT NULL ${FLEET()}
         ),
         /* "veh", not "v" — and the rename is the whole fix.
            custodyOverWindow and custodyCountOverWindow alias
            vehicle_driver_day as "v" (api/custody_sql.js:59,70). With the CTE
            also called "v", the injected predicate "v.plate = v.plate" bound
            BOTH sides to the inner table: a self-comparison that is true for
            every custody row in the window. So every idle-vehicle detail row
            came back with the same three drivers and the same driver_n — 123
            on all twelve rows in production, including L12377, L19261 and
            L25379, which have journeys 0 and no custody at all. The page named
            real people beside a car they had never held. */
         veh AS (
           SELECT p.plate,
                  count(t.*) FILTER (WHERE t.is_booking)::int bookings,
                  count(t.*) FILTER (WHERE NOT t.is_booking)::int journeys,
                  max(t.local_day) FILTER (WHERE t.is_booking) AS last_booking
           FROM plates p
           LEFT JOIN trip_norm t ON t.plate = p.plate AND ${DAYWIN('t.requested_at')} ${PF('t')}
           GROUP BY 1)
         SELECT plate, bookings, journeys, to_char(last_booking,'YYYY-MM-DD') AS last_booking,
                ${custodyOverWindow('veh.plate')} AS driver_refs,
                ${custodyCountOverWindow('veh.plate')} AS driver_n,
                /* The last person to hold this car at all, with the day —
                   because redeploying it is a phone call, and after the alias
                   fix above a car nobody held IN THE WINDOW correctly returns
                   no custodians, which leaves nobody to ring. The expiring
                   documents action already carries this field for exactly the
                   same reason. NULL where the car has genuinely never been
                   held, which is itself the finding. */
                ${custodyLatest('veh.plate')} AS held_by
          FROM veh WHERE bookings = 0 ORDER BY journeys DESC, plate LIMIT 1000`, p),

      /* Somebody who cannot earn on any platform, holding a car. The vehicle
         is the fleet's constraint, not the person, so this is the cheapest
         capacity in the business to recover. */
      q(`SELECT s.full_name, s.driver_ext_id, s.plate, s.platform, s.state, s.state_reason
         FROM driver_platform_state s
         WHERE s.plate IS NOT NULL AND s.state IN ('suspended','deactivated')
           AND ($1::text IS NULL OR s.platform=$1) AND ($2::text IS NULL OR s.fleet_id=$2)
         ORDER BY s.full_name LIMIT 200`, [p[2], p[3]]),

      /* Hours where work reliably turns up and almost nobody covers it. Both
         halves matter: a thin hour with no demand is correctly unstaffed. */
      q(`WITH s AS (
           -- "hour" is a reserved word; unquoted as an alias it is a syntax
           -- error rather than a column name.
           SELECT n.local_dow AS dow, n.local_hour AS slot_hour,
                  count(*)::int trips,
                  count(DISTINCT n.local_day)::int days_seen,
                  ${peopleCountStored()}::int drivers
           FROM trip_norm n ${JOIN_TRIP}
           WHERE n.is_booking AND ${DAYWIN('n.requested_at')} ${PF('n')}
           GROUP BY 1,2)
         SELECT dow, slot_hour AS hour, trips, days_seen, drivers,
                round(trips::numeric / nullif(days_seen,0), 1) AS trips_per_occurrence
          FROM s
          WHERE drivers <= 3 AND days_seen >= 3 AND trips >= 20
          ORDER BY trips DESC LIMIT 20`, p),

      // Money already earned and not collected. Measured — these channels price.
      q(`SELECT count(*)::int trips,
                count(*) FILTER (WHERE price IS NOT NULL)::int priced,
                round(sum(price)::numeric, 2) AS amount,
                /* Attributed the way #settlement/receivables attributes it — the page this
                   action links to. Coalescing partner-first folded every driver's salary
                   deduction into their employer, so the card said 6 counterparties and the
                   evidence page it opens said 11, over the very same AED 37,881. A salary
                   deduction is owed by the person it comes out of. */
                count(DISTINCT CASE WHEN settlement_class = 'salary' THEN coalesce(driver_name, '(unnamed driver)')
                     ELSE coalesce(partner_name, partner_id, '(unnamed property)') END)::int counterparties,
                max(((now() AT TIME ZONE 'Asia/Dubai')::date - local_day))::int AS oldest_days
         FROM trip_ext WHERE ${DAYWIN('requested_at')} AND is_receivable AND ${UNPAID} ${PF()}`, p),

      // Cash a driver is personally holding at the end of a shift.
      q(`SELECT count(*)::int trips,
                count(*) FILTER (WHERE price IS NOT NULL)::int priced,
                round(sum(price)::numeric, 2) AS amount,
                /* PEOPLE holding cash, not platform accounts.
                   ──────────────────────────────────────────────────────────
                   THE DEFECT. This is the size figure behind the action card
                   "Reconcile cash held by N drivers across M bookings", and
                   coalesce(driver_ext_id, driver_name) counts ACCOUNTS: over
                   from=2026-06-01&to=2026-09-16 production returned exactly
                   252 — more people holding cash than the 151 the same window
                   says drove at all, which is a sentence that cannot be true
                   and was printed on the fleet's to-do list.

                   It has to move with the count on /api/settlement/cash-exposure,
                   because this card LINKS to that page: the 252 on the card
                   and the 252 on the tile are the same number and a reader who
                   found them disagreeing would trust neither.

                   trip_ext does NOT carry person_key — sql/schema_v62.sql
                   builds it over trip_norm, whose star was frozen in
                   sql/schema_v18.sql before the column existed — so this uses
                   peopleCount(), the COMPUTED form of the same key.
                   test/person_key.test.mjs holds the two equal row for row and
                   the computed form carries identityCase, so the verified merge
                   register applies. The cost is two regexp_replace calls per
                   row over the window's CASH bookings only, which is a few
                   thousand: the measurement that makes the regex unaffordable
                   (2,434ms against 129ms, sql/schema_v20.sql) was over the
                   whole trip table. peopleCount's fallback keeps a cash booking
                   whose name we cannot read as its own holder rather than
                   pooling them.

                   accounts rides out beside it, named, because a cash float is
                   reconciled per account as well as per person. */
                ${peopleCount('coalesce(driver_ext_id, driver_name)', 'driver_name')}::int drivers,
                count(DISTINCT coalesce(driver_ext_id, driver_name))::int driver_accounts
         FROM trip_ext WHERE ${DAYWIN('requested_at')} AND driver_holds_cash ${PF()}`, p),

      /* A paper past its date is a car that may not work. The one reading of
         every car's papers (api/papers.js), which the Papers due page prints,
         so this list and that page cannot name different cars. Until
         2026-12-25 it was a second query here, over documents that carry a
         date, and it left out the 16 registrations Uber marks EXPIRED with no
         date at all: the only cars on the fleet that could not work that day
         were the ones this list never named (UI audit, compliance 4). */
      papersDue(q, { fleet: p[3] }).then(async (due) => {
        const rows = papersToRenew(due);
        /* Whoever is driving it now, with the day that reading comes from. */
        const held = new Map((await q(`SELECT x.plate, ${custodyLatest('x.plate')} AS held_by FROM unnest($1::text[]) AS x(plate)`, [[...new Set(rows.map((r) => r.plate))]])).map((r) => [r.plate, r.held_by]));
        return rows.map((r) => ({ ...r, held_by: held.get(r.plate) ?? null }));
      }),

      // Bookings lost at the door.
      q(`SELECT count(*) FILTER (WHERE outcome='not_completed')::int lost,
                count(*) FILTER (WHERE outcome IS NOT NULL)::int judged,
                round(100.0*count(*) FILTER (WHERE outcome='not_completed')
                      /nullif(count(*) FILTER (WHERE outcome IS NOT NULL),0),1) AS pct
         FROM trip_norm WHERE is_booking AND ${DAYWIN('requested_at')} ${PF()}`, p),

      // Drop-off areas that leave a driver furthest from the next job.
      q(`SELECT coalesce(nullif(btrim(split_part(dropoff_addr, ',', 1)), ''), '(no address)') AS place,
                count(*)::int drops,
                round(avg(return_deadhead_km)::numeric,1) AS avg_return_km,
                round(sum(return_deadhead_km)::numeric,0) AS return_km
         FROM trip_ext
         WHERE ${DAYWIN('requested_at')} AND return_deadhead_km IS NOT NULL ${PF()}
         GROUP BY 1 HAVING count(*) >= 5
         ORDER BY sum(return_deadhead_km) DESC LIMIT 10`, p),

      /* HR's date, or one typed from a renewed licence, by account. */
      licenceDays(q),

      /* ── the evidence the three money actions were missing ─────────────
         Four of the seven actions carried 8-12 detail rows and expanded into a
         table. These three carried no `detail` key at all — including the two
         naming the largest MEASURED sums on the page (AED 38,595 across six
         counterparties, and cash held by 119 drivers). An action a reader
         cannot open is an instruction they have to take on faith, on the one
         page in this product that proposes doing something.

         Each row carries the id its entity page is keyed on, so the front
         end's RENDER map can link a counterparty and a driver rather than
         printing a name. */
      q(`SELECT CASE WHEN settlement_class = 'salary' THEN coalesce(driver_name, '(unnamed driver)')
                     ELSE coalesce(partner_name, partner_id, '(unnamed property)') END AS counterparty,
                max(partner_id) AS partner_id, max(driver_ext_id) AS driver_ext_id,
                max(settlement_class) AS settlement_class,
                count(*)::int trips,
                count(*) FILTER (WHERE price IS NOT NULL)::int priced,
                round(sum(price)::numeric, 2) AS amount,
                max(((now() AT TIME ZONE 'Asia/Dubai')::date - local_day))::int AS oldest_days
         FROM trip_ext WHERE ${DAYWIN('requested_at')} AND is_receivable AND ${UNPAID} ${PF()}
         GROUP BY 1 ORDER BY sum(price) DESC NULLS LAST LIMIT 12`, p),

      q(`SELECT coalesce(driver_name, '(unnamed)') AS driver, max(driver_ext_id) AS driver_ext_id,
                /* Which cars the money was taken in. A cash-handling control is
                   applied to a person, but the reconciliation is done against
                   a shift in a vehicle, and a driver row with no plate on it is
                   a dead end on a page full of links. */
                array_remove(array_agg(DISTINCT plate), NULL) AS plates,
                count(*)::int trips,
                count(*) FILTER (WHERE price IS NOT NULL)::int priced,
                round(sum(price)::numeric, 2) AS amount,
                /* True when this driver's cash bookings come from a channel
                   that reports no fare — the AED beside them is then a floor
                   over the priced minority, not their takings. */
                bool_or(price IS NULL) AS has_unpriced_channel
         FROM trip_ext WHERE ${DAYWIN('requested_at')} AND driver_holds_cash ${PF()}
         GROUP BY 1 ORDER BY sum(price) DESC NULLS LAST, count(*) DESC LIMIT 12`, p),

      q(`SELECT platform,
                count(*) FILTER (WHERE outcome='not_completed')::int lost,
                count(*) FILTER (WHERE outcome IS NOT NULL)::int judged,
                round(100.0*count(*) FILTER (WHERE outcome='not_completed')
                      /nullif(count(*) FILTER (WHERE outcome IS NOT NULL),0),1) AS pct
         FROM trip_norm WHERE is_booking AND ${DAYWIN('requested_at')} ${PF()}
         GROUP BY 1 HAVING count(*) FILTER (WHERE outcome IS NOT NULL) > 0
         ORDER BY 2 DESC`, p),

      /* Whose licence it is. The action said "4 driver licences expire" and
         named nobody, so the reader had to find the four on another page. The
         count is of these rows, once the date that counts is put on each. */
      q(`SELECT coalesce(full_name, driver_ext_id) AS driver, driver_ext_id,
                to_char(licence_expires,'YYYY-MM-DD') AS expires_at,
                (licence_expires::date - (now() AT TIME ZONE 'Asia/Dubai')::date)::int AS days_left
         FROM driver_compliance
         WHERE licence_expires IS NOT NULL
           AND licence_expires BETWEEN (now() AT TIME ZONE 'Asia/Dubai')::date AND (now() AT TIME ZONE 'Asia/Dubai')::date + 45
           AND ($1::text IS NULL OR platform=$1) AND ($2::text IS NULL OR fleet_id=$2)
         ORDER BY licence_expires, driver`, [p[2], p[3]]),

      /* The measured Revenue per Trip of THIS window: the same average, over
         the same priced bookings, that /api/kpis answers (avg_fare), so the
         page can turn a booking estimate into an AED estimate without asking
         the reader to know the rate. Until 2026-12-25 the page left an empty
         box and showed no money beside any booking figure. */
      q(`SELECT round(avg(price) FILTER (WHERE is_booking AND has_fare)::numeric, 2) AS per_trip,
                count(*) FILTER (WHERE is_booking AND has_fare)::int AS priced
         FROM trip_norm WHERE ${DAYWIN('requested_at')} ${PF()}`, p),

      /* The plates the tracker has stopped listing and nothing else knows —
         the same rule, from the same function, the Cars page sets aside by. */
      fleetRoster(q).then((r) => setAsidePlates(q, r)),
      /* A car that was sold or left us is nobody's to put back to work. */
      leftPlates(q, p[1]),
    ]);

    /* ── what capacity ADDED to this fleet actually produces ─────────────
       Every ceiling below is "n × the fleet's median earning vehicle". That is
       the right benchmark for reactivating a car an experienced driver will
       take, and the wrong one for capacity that is genuinely new — and this
       fleet has just run the experiment. It recruited 26 drivers in July after
       six months of almost no intake, and they did not produce anything like
       the median.

       So the median is reported as the ceiling and the observed first-month
       figure beside it, and the action says which applies. Sizing a
       redeployment plan on the median when new capacity delivers a third of it
       is how a plan misses by 3x while looking arithmetically sound. */
    /* From rollup_person_month, which is exactly this shape already: one row
       per person per month, with their bookings.

       What was here self-joined trip_norm to itself over the WHOLE history, on
       a regex-folded name, twice — 175,000 rows folded on each side and joined
       on the computed key. It was most of this endpoint's eleven seconds.

       It also folded names its own way — lowercase and whitespace, but NOT a
       repeated word — which made it the fifth definition of "the same person"
       in this codebase and the second that disagreed with the others. So
       "Najeeb Ullah Khan Khan" was a separate hire here, with his own ramp.
       The rollup is keyed on person_key, the one stored fold. */
    const [ramp] = await q(
      `WITH first_month AS (
         SELECT person_key, min(month) AS joined FROM rollup_person_month GROUP BY 1),
       last_day AS (SELECT max(covers_to) AS d FROM rollup_state),
       output AS (
         SELECT r.person_key, r.bookings
         FROM rollup_person_month r
         JOIN first_month f ON f.person_key = r.person_key AND r.month = f.joined
         -- Their first month must be a WHOLE month, or a driver who started on
         -- the 28th looks like a bad hire.
         WHERE f.joined < date_trunc('month', (SELECT d FROM last_day))
           AND f.joined >= date_trunc('month', (SELECT d FROM last_day)) - interval '6 months')
       SELECT count(*)::int n,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY bookings) AS median_first_month
        FROM output`);

    /* ── a ceiling labelled "bookings/month" has to BE per month ──────────
       median_bookings is a median over the requested window, and every ceiling
       below multiplied it by a vehicle count and labelled the product
       "bookings/month". Measured on production: median_bookings came back 38 /
       120 / 1,656 at 7 / 30 / 365 days, so the SAME 31 blocked vehicles were
       sized at 1,163 / 3,705 / 51,336 "bookings/month" depending only on which
       range chip was selected, and the same 8 documents — whose 7-day horizon
       does not move at all — at 300 / 956 / 13,248.

       Worse, new_driver_first_month is a genuine calendar-month figure (19 at
       every window, because it is measured per month by construction), so the
       basis text compared a monthly number against a windowed one and read
       "50% of the median" at 7 days, "16%" at 30 and "1%" at 365 for the same
       two facts.

       Normalising once, here, is what makes every downstream figure agree at
       every window. 30 days is the month this fleet's rota and payout periods
       are quoted in. */
    const windowDays = Math.max(1,
      Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5) + 1);
    const medianWindow = Number(fleet?.median_bookings) || 0;
    const median = medianWindow * 30 / windowDays;
    const raw = [];

    /* "Put 1 vehicles back to work" was on the live page at days=365. Counts
       are interpolated into six titles and two of them also carry a they/it. */
    const s = (n, one, many = `${one}s`) => (Number(n) === 1 ? one : many);
    /* These sentences are read beside tables where every number carries a
       separator, and they were interpolating raw integers: "2509 bookings",
       "1288 bookings lost at the door". */
    const n = (v) => Math.round(Number(v) || 0).toLocaleString('en-US');
    const they = (n) => (Number(n) === 1 ? 'it' : 'they');

    /* One place that decides an action's numbers, so no action can quietly
       omit a field or model from a different figure than it displays.

       Both were real: some actions carried no aed_* keys at all, so "nothing is
       modelled unless a rate is supplied" was true of the value and false of
       the shape; and one modelled from an unrounded ceiling while displaying a
       rounded one, printing AED 13 of upside against a ceiling of 0. A modelled
       figure has to be the rate times THE NUMBER ON SCREEN. */
    /* `direction` is not decoration. `bookings_ceiling` used to be
       acts.reduce over anything whose ceiling_unit matched /bookings/, and
       'bookings/month protected' matches — so renew_documents' 956 bookings of
       AVOIDED LOSS were summed into "Modelled upside" beside the redeployment
       ceiling of the very same cars. Money you keep and money you gain are
       different quantities and adding them produces one that is neither. */
    const act = (a) => {
      const ceiling = a.ceiling == null ? null : Math.round(a.ceiling);
      const modelable = ceiling != null && /bookings/.test(a.ceiling_unit || '');
      raw.push({
        direction: 'gain',
        /* Uniform on every action, so the mock and the real API answer in the
           same shape and the page never has to ask whether a key exists. */
        detail_of: null,
        ...a,
        ceiling,
        /* To the fils, not the dirham — the operator's money ruling of
           2026-09-23. The modelled figure is still the rate times THE NUMBER
           ON SCREEN (the rounded ceiling); only its own rounding moved. */
        aed_measured: a.aed_measured == null ? null : Math.round(a.aed_measured * 100) / 100,
        aed_modelled: rate && modelable && ceiling > 0 ? Math.round(ceiling * rate * 100) / 100 : null,
      });
    };

    /* ── COLLECT: money already earned ─────────────────────────────────── */
    if (Number(recv?.amount) > 0) {
      /* No amount in the title: what is still owed is Accounts Receivable on
         Where the money is, which takes off what has been recorded as paid,
         and a second amount here would be a second answer to one question. */
      act({
        id: 'collect_receivables', group: 'Collect', horizon: 'this week',
        title: `Collect Accounts Receivable from ${recv.counterparties} ${s(recv.counterparties, 'account')}`,
        why: `${n(recv.trips)} ${s(recv.trips, 'booking')} in this window ${s(recv.trips, 'was', 'were')} charged to a `
          + 'hotel room, a company account or a salary, and no payment is recorded for '
          + `${s(recv.trips, 'it', 'them')} yet. The oldest of ${s(recv.trips, 'it', 'them')} is ${n(recv.oldest_days)} ${s(recv.oldest_days, 'day')} old. `
          + 'What is owed from before these dates is on Hotels owed.',
        basis: 'The fares of the bookings charged to an account: room charges, company accounts and salary '
          + 'postings. Measured, because the channel these come from reports every fare.',
        size: recv.counterparties, size_unit: s(recv.counterparties, 'account'),
        aed_measured: Number(recv.amount),
        certainty: 'measured', effort: 'low',
        link: '#settlement/receivables',
        detail: recvRows.map((r) => ({
          counterparty: r.counterparty, partner_id: r.partner_id, driver_ext_id: r.driver_ext_id,
          settlement_class: r.settlement_class, trips: r.trips, amount: Number(r.amount),
          oldest_days: r.oldest_days,
        })),
      });
    }
    if (Number(cash?.trips) > 0) {
      act({
        id: 'reconcile_cash', group: 'Collect', horizon: 'this week',
        /* "Held by" went with the amount: this figure is the cash fares the
           drivers TOOK, before hand-ins and card payments come off, and it was
           printed as what they hold (AED 182,213.43 taken against AED
           165,269.25 still held, same 30 days, 2026-12-25). What they hold is
           Where the money is's answer, and the page reads it from there. */
        title: `Reconcile cash with ${cash.drivers} ${s(cash.drivers, 'driver')}`,
        why: `${s(cash.drivers, 'This driver', 'These drivers')} took cash on ${n(cash.trips)} `
          + `${s(cash.trips, 'booking')} in this window. `
          + (cash.priced < cash.trips
            ? `${n(cash.trips - cash.priced)} of those bookings carry no fare, so the amount taken is at least this, `
              + `counted over the ${n(cash.priced)} that do.`
            : 'Every one carries a fare.'),
        basis: 'The fares of the bookings the driver was paid for in cash, before anything handed in is taken off. '
          + 'A fare the supervisor collected is left out: the driver never held it.',
        size: cash.drivers, size_unit: s(cash.drivers, 'driver'),
        aed_measured: Number(cash.amount) || null,
        certainty: cash.priced < cash.trips ? 'partly measured' : 'measured', effort: 'low',
        link: '#settlement/cash',
        detail: cashRows.map((r) => ({
          driver: r.driver, driver_ext_id: r.driver_ext_id, plates: r.plates,
          trips: r.trips, priced: r.priced,
          amount: Number(r.amount), unpriced_channel: r.has_unpriced_channel,
        })),
      });
    }

    /* ── DEPLOY: capacity the fleet already owns ───────────────────────── */
    /* THREE GROUPS OF IDLE PLATE, AND ONLY ONE OF THEM IS WORK (2026-12-25).
       ─────────────────────────────────────────────────────────────────────
       Every plate that took no booking was one row of "Put 168 vehicles back
       to work". On production that morning 132 of the 168 were plates the
       tracker has stopped listing and nothing else has ever known — the Cars
       page sets those aside, so the two pages disagreed about the size of the
       fleet by 132 cars and the ceiling was more than four times too big. And
       a car held by a driver who cannot earn is already the subject of its own
       action, with its own ceiling, so counting it here as well added the same
       car to the total twice. What is left is the cars somebody can act on. */
    const blockedPlates = new Set(blocked.map((b) => b.plate));
    const gone = idle.filter((v) => left.has(v.plate));
    const offList = idle.filter((v) => aside.has(v.plate) && !left.has(v.plate));
    const heldBlocked = idle.filter((v) => !aside.has(v.plate) && !left.has(v.plate) && blockedPlates.has(v.plate));
    const idleCars = idle.filter((v) => !aside.has(v.plate) && !left.has(v.plate) && !blockedPlates.has(v.plate));
    if (idleCars.length && median > 0) {
      const neverMoved = idleCars.filter((v) => !v.journeys).length;
      act({
        id: 'redeploy_idle_vehicles', group: 'Deploy', horizon: 'this month',
        title: `Return ${idleCars.length} idle ${s(idleCars.length, 'car')} to service`,
        why: `${s(idleCars.length, 'This car', 'These cars')} took no booking in this window. `
          + (fleet.journeys_in_window
            ? `${n(neverMoved)} did not move either; ${n(idleCars.length - neverMoved)} moved without a booking. `
            : 'Whether they moved is not measured: the tracker filed no journey in this window. ')
          + (heldBlocked.length
            ? `${n(heldBlocked.length)} more idle ${s(heldBlocked.length, 'car is', 'cars are')} held by a driver who `
              + 'cannot earn, and counted under that action. ' : '')
          + (offList.length
            ? `${n(offList.length)} more ${s(offList.length, 'plate', 'plates')} on record `
              + `${s(offList.length, 'is', 'are')} left out: the tracker has stopped listing `
              + `${s(offList.length, 'it', 'them')} and nothing else has a record of ${s(offList.length, 'it', 'them')}.`
            : ''),
        basis: `Best case: ${idleCars.length} × the median car that is working (${n(median)} `
          + `bookings a month, from ${Math.round(medianWindow)} over the ${windowDays} days requested), not `
          + 'the mean, because a handful of very busy cars would otherwise set the target for every '
          + 'idle one. It assumes an experienced driver takes each car.'
          + (ramp?.median_first_month
            ? ` This fleet's last ${ramp.n} genuinely new drivers produced a median of `
              + `${Math.round(ramp.median_first_month)} bookings in their first whole month, `
              + `${Math.round((ramp.median_first_month / median) * 100)}% of that. Where these `
              + `cars need NEW drivers, the realistic figure is nearer `
              + `${n(idleCars.length * Number(ramp.median_first_month))} bookings.`
            : ''),
        size: idleCars.length, size_unit: s(idleCars.length, 'car'),
        best_case: true,
        ceiling: Math.round(idleCars.length * median), ceiling_unit: 'bookings/month',
        aed_measured: null,
        certainty: 'ceiling', effort: 'high',
        link: '#vehicles',
        detail: idleCars.slice(0, 12).map((v) => ({ plate: v.plate, journeys: v.journeys,
          last_booking: v.last_booking, driver_refs: v.driver_refs, driver_n: v.driver_n,
          held_by: v.held_by })),
      });
    }
    /* Cars, not rows: one car can be attached to two stopped drivers, or to one
       driver on two platforms, and each row was being sized as another car. */
    const blockedCars = blockedPlates.size;
    if (blocked.length) {
      act({
        id: 'recover_blocked_vehicles', group: 'Deploy', horizon: 'this week',
        title: `Reassign ${blockedCars} ${s(blockedCars, 'car')} held by `
          + `${s(blocked.length, 'a driver', 'drivers')} who cannot earn on ${s(blockedCars, 'it', 'them')}`,
        why: 'The platform reports each of these drivers suspended or deactivated, and still shows them with a car. '
          + 'Giving the car to a driver who can work is the cheapest capacity this fleet has.',
        basis: 'Drivers the platform itself reports as stopped, with a car attached: the platform\'s own word, not a '
          + 'guess from quiet weeks. Best case: each car × the median car that is working, because these cars can go '
          + 'to drivers already working.',
        size: blockedCars, size_unit: s(blockedCars, 'car'),
        best_case: true,
        ceiling: Math.round(blockedCars * median), ceiling_unit: 'bookings/month',
        aed_measured: null,
        certainty: 'ceiling', effort: 'low',
        link: '#roster/blocked',
        detail: blocked.slice(0, 12).map((b) => ({ plate: b.plate, driver: b.full_name,
          driver_ext_id: b.driver_ext_id, state: b.state })),
      });
    }

    /* ── COVER: demand that turns up and nobody serves ─────────────────── */
    if (thinSlots.length) {
      const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const top = thinSlots[0];
      act({
        id: 'staff_thin_slots', group: 'Cover', horizon: 'next rota',
        title: `Cover ${thinSlots.length} busy ${s(thinSlots.length, 'hour')} that ${s(thinSlots.length, 'has', 'have')} `
          + 'three drivers or fewer',
        why: `The worst is ${DOW[top.dow]} at ${String(top.hour).padStart(2, '0')}:00 — ${n(top.trips)} bookings `
          + `across ${top.days_seen} occurrences, covered by ${top.drivers}. An hour held up by that few people `
          + 'stops working the day one of them is off.',
        basis: 'Weekday-hour cells with at least 20 bookings over at least 3 occurrences and 3 or fewer distinct '
          + 'drivers. Both halves are required: a thin hour with no demand is correctly unstaffed.',
        size: thinSlots.length, size_unit: s(thinSlots.length, 'hour'),
        certainty: 'observed', effort: 'medium',
        link: `#slot/${top.dow}/${top.hour}`,
        detail: thinSlots.slice(0, 12).map((s) => ({
          slot: `${DOW[s.dow]} ${String(s.hour).padStart(2, '0')}:00`,
          trips: s.trips, drivers: s.drivers, per_occurrence: s.trips_per_occurrence,
        })),
      });
    }

    /* ── IMPROVE: more out of what is already running ──────────────────── */
    if (Number(cancel?.lost) > 0) {
      act({
        id: 'reduce_cancellations', group: 'Improve', horizon: 'this month',
        title: `Win back some of ${n(cancel.lost)} cancelled ${s(cancel.lost, 'booking')}`,
        why: `${cancel.pct}% of the bookings with a known outcome did not complete: the rider did not show, the driver `
          + 'declined, or one of them cancelled. The fleet already had this demand.',
        basis: `Counted over the ${n(cancel.judged)} bookings whose platform reports an outcome, in one reading of every `
          + 'platform\'s own words. The estimate assumes a quarter of them could be won back.',
        size: cancel.lost, size_unit: `lost ${s(cancel.lost, 'booking')}`,
        /* The evidence here is one row per platform, not a sample of the lost
           bookings themselves, so the page must not offer to show "3 of 1,288".
           Every other action's detail IS a slice of the thing it counts. */
        detail_of: 'platform',
        /* Scaled to the month like every other ceiling on this page: cancel.lost
           is a count over the requested window, so at 365 days the unscaled
           quarter was a year's worth of recovery labelled per month. */
        ceiling: Math.round(cancel.lost * 0.25 * 30 / windowDays),
        ceiling_unit: 'bookings/month if a quarter are recoverable',
        aed_measured: null,
        certainty: 'ceiling', effort: 'medium',
        link: '#platforms/funnel',
        detail: cancelRows.map((r) => ({
          platform: r.platform, lost: r.lost, judged: r.judged, pct: r.pct == null ? null : Number(r.pct),
        })),
      });
    }
    if (strand.length) {
      const totalKm = strand.reduce((a, s) => a + Number(s.return_km || 0), 0);
      act({
        id: 'cut_return_deadhead', group: 'Improve', horizon: 'this month',
        title: `Cut empty km from ${strand.length} drop-off ${s(strand.length, 'area')}`,
        why: `The largest is ${strand[0].place}: ${n(strand[0].drops)} drop-offs, each followed by `
          + `${strand[0].avg_return_km} km of empty driving on average.`,
        basis: 'Straight-line distance from the drop-off to where the driver ended the job, which only the hotel '
          + 'channel reports. The road is longer than a straight line, so the real distance is at least this.',
        size: strand.length, size_unit: `drop-off ${s(strand.length, 'area')}`,
        ceiling: Math.round(totalKm), ceiling_unit: 'unpaid km',
        direction: 'gain',
        certainty: 'measured', effort: 'medium',
        link: '#corporate/approach',
        detail: strand.slice(0, 8).map((s) => ({ place: s.place, drops: s.drops, avg_return_km: s.avg_return_km })),
      });
    }

    /* ── PROTECT: capacity about to stop being legal ───────────────────── */
    const past = expiring.filter((d) => d.expired);
    const soon = expiring.filter((d) => d.expired || d.days_left <= 7);
    /* Cars, not documents: registration and insurance lapse on the same day,
       and a car with both was counted, and sized, as two. */
    const cars = (l) => new Set(l.map((d) => d.plate)).size;
    const docCars = cars(soon.length ? soon : expiring);
    const laterCars = cars(expiring) - docCars;
    const pastCars = cars(past); const weekCars = docCars - pastCars;
    if (expiring.length) {
      act({
        id: 'renew_documents', group: 'Protect', horizon: soon.length ? 'today' : 'within 45 days',
        /* Protect, not gain: this ceiling is bookings KEPT, and it was being
           summed into the same total as bookings won. */
        direction: 'protect',
        due: pastCars ? 'Today' : soon.length ? 'Within 7 days' : 'Within 45 days',
        title: `Renew documents on ${docCars} ${s(docCars, 'car')}`,
        why: soon.length
          ? `${pastCars ? `${n(pastCars)} ${s(pastCars, 'car')} cannot legally work today: a paper is past its date. ` : ''}`
            + `${weekCars ? `${n(weekCars)} ${s(weekCars, 'car')} can no longer work legally once ${s(weekCars, 'its', 'their')} documents lapse this week. ` : ''}`
            + `${laterCars ? `${n(laterCars)} more ${s(laterCars, 'has', 'have')} a document expiring within 45 days.` : ''}`.trim()
          : `${n(docCars)} ${s(docCars, 'car has', 'cars have')} a document expiring within 45 days. None expires this week.`,
        basis: 'Every car paper that is past its date or runs out inside the warning, as the Papers due page reads them: '
          + 'the date a person typed, the platform\'s own date, or the days a premium covers, whichever is latest. '
          + 'A car set aside there with a reason is left out. What is at stake is each of those cars × the median car '
          + 'that is working: bookings the fleet has now and would lose, not a gain.',
        size: docCars, size_unit: s(docCars, 'car'),
        ceiling: Math.round((soon.length ? docCars : 0) * median), ceiling_unit: 'bookings/month at stake',
        aed_measured: null,
        certainty: 'measured', effort: 'low',
        link: '#compliance',
        /* All of them, not the first twelve: this one is printed on the page as
           the list of cars to renew, and its caption counts what is due this
           week against the rest. Cut at twelve, both were short. */
        detail: expiring.map((d) => ({ plate: d.plate, doc_type: d.doc_type, expires_at: d.expires_at,
          days_left: d.days_left, expired: d.expired, held_by: d.held_by })),
      });
    }
    /* The date that counts (api/hr_roster.js licenceDays): a renewed licence is
       not asked for again because a platform still files the old day. */
    const dayNow = Date.parse(dubaiDay(new Date()));
    const licDue = licRead.map((r) => { const o = licenceKnown.get(r.driver_ext_id); return o ? { ...r, expires_at: o.day, days_left: Math.round((Date.parse(o.day) - dayNow) / 864e5) } : r; })
      .filter((r) => r.days_left >= 0 && r.days_left <= 45).sort((a, b) => a.days_left - b.days_left);
    if (licDue.length > 0) {
      act({
        id: 'renew_licences', group: 'Protect', horizon: 'within 45 days',
        direction: 'protect',
        due: 'Within 45 days',
        title: `Renew ${licDue.length} driver ${s(licDue.length, 'licence')}`,
        why: 'A driver must stop working on the day the licence lapses.',
        basis: 'Driving licences with a recorded expiry date inside 45 days. A placeholder date the source writes for '
          + 'an empty field is not an expiry and is left out.',
        size: licDue.length, size_unit: s(licDue.length, 'driver'),
        certainty: 'measured', effort: 'low',
        link: '#compliance',
        detail: licDue.slice(0, 12),
      });
    }

    /* Ordered by what it costs to leave alone: certainty first (a measured
       figure outranks a ceiling), then size. A ceiling that dwarfs a measured
       amount is not thereby more valuable — it is less certain. */
    const CERT = { measured: 0, 'partly measured': 1, observed: 2, ceiling: 3 };
    /* 'within 45 days' is its own rank: filed as 'this month', the papers
       printed "Within 45 days" above two rows due this month, under a heading
       that says "Soonest first" (seen on production, 2026-12-25). */
    const HORIZON = { today: 0, 'this week': 1, 'next rota': 2, 'this month': 3, 'within 45 days': 4 };
    const acts = raw;
    acts.sort((a, b) => (HORIZON[a.horizon] ?? 9) - (HORIZON[b.horizon] ?? 9)
      || (CERT[a.certainty] ?? 9) - (CERT[b.certainty] ?? 9)
      || (b.aed_measured ?? 0) - (a.aed_measured ?? 0)
      || (b.ceiling ?? 0) - (a.ceiling ?? 0));

    res.json({
      window: [from, to],
      window_days: windowDays,
      actions: acts,
      fleet: { ...fleet,
        /* The fleet as the Cars page counts it: every plate on record, less the
           ones only a tracker that has stopped listing them ever knew. */
        on_list: (fleet?.vehicles_seen || 0) - offList.length - gone.length,
        off_list: offList.length,
        idle_on_list: idle.length - offList.length - gone.length,
        /* The measured Revenue per Trip of this window (/api/kpis avg_fare). */
        revenue_per_trip: measuredRate?.per_trip == null ? null : Number(measuredRate.per_trip),
        priced_trips: measuredRate?.priced || 0,
        /* Per month, matching the unit every ceiling below is labelled with.
           The window figure is kept beside it so the normalisation is checkable
           rather than a number that appeared from nowhere. */
        median_bookings: median ? Math.round(median) : null,
        median_bookings_window: medianWindow ? Math.round(medianWindow) : null,
        median_unit: 'bookings per 30 days',
        /* What capacity genuinely ADDED to this fleet produces in its first
           whole month, measured. Reported beside the median because the two
           differ by about 3x here and using the wrong one misses a plan by
           that factor while looking arithmetically sound. */
        new_driver_first_month: ramp?.median_first_month ? Math.round(ramp.median_first_month) : null,
        new_drivers_measured: ramp?.n || 0 },
      /* Totals kept apart on purpose. Adding a measured receivable to a
         modelled ceiling produces a number that is neither. */
      totals: (() => {
        /* Gain and protection are totalled apart. The old reduce matched
           /bookings/ against ceiling_unit, and 'bookings/month protected'
           matches — so renew_documents' avoided loss was added to the
           redeployment ceiling of the SAME cars and printed as upside.
           `bookings_ceiling` survives with the gain-only value it was always
           meant to carry, so the existing tile keeps working while naming the
           right quantity. */
        const bk = (x) => (/bookings/.test(x.ceiling_unit || '') ? (x.ceiling || 0) : 0);
        const gain = acts.filter((x) => x.direction !== 'protect');
        const protect = acts.filter((x) => x.direction === 'protect');
        const ceilGain = gain.reduce((a, x) => a + bk(x), 0);
        return {
          aed_measured: acts.reduce((a, x) => a + (x.aed_measured || 0), 0),
          aed_modelled: rate ? gain.reduce((a, x) => a + (x.aed_modelled || 0), 0) : null,
          aed_modelled_at_risk: rate ? protect.reduce((a, x) => a + (x.aed_modelled || 0), 0) : null,
          bookings_ceiling: ceilGain,
          bookings_ceiling_gain: ceilGain,
          bookings_at_risk: protect.reduce((a, x) => a + bk(x), 0),
          ceiling_unit: 'bookings per 30 days',
        };
      })(),
      assumption: rate
        ? { aed_per_trip: rate, note: 'Supplied by the caller. Every modelled figure is this rate times a ceiling.' }
        : { aed_per_trip: null,
          note: 'No rate supplied, so nothing here is converted to money: fleet.revenue_per_trip is the measured '
            + 'Revenue per Trip of the window, over the bookings that carry a fare. Uber\'s fares come from a payments '
            + 'report collected a week at a time, so its newest bookings are not in it yet.' },
    });
  }));
}

/* Occupancy segments as addressable pages, with the evidence attached.
   ──────────────────────────────────────────────────────────────────────────
   An "unexplained trip" is an accusation. Until this file existed it lived in
   a modal: you clicked a bar, read a hardcoded English sentence keyed on the
   verdict, and had no way to send anyone the thing you were looking at. Four
   separate click paths all opened the same modal, and none of them had an
   address.

   Worse, the sentence was asserted rather than shown. `reconcile` already
   records WHY it decided what it decided — which channels it could read, how
   far away the nearest booking was, whether a telemetry gap falls inside the
   window — and none of that reached the screen. A verdict nobody can falsify
   is not evidence; it is an opinion with a database behind it.

   So: `/api/segments` is a filterable list that also returns its own facets
   (so the page can offer the next filter rather than making you guess), and
   `/api/segment` is one interval with everything that was true around it —
   every booking on every channel within an hour either side, not just the
   nearest; the driver who actually held the car that day; and the raw fixes. */
import { placeEnds, RATE_SQL, forgone, rateBasis, NO_RATE } from './place_sql.js';
import { custodyNames, custodyRefs, peopleCount, personKey } from './custody_sql.js';
import { areaOf } from './analytics_routes.js';
import { occCountsOnce, occSeenBy, occSourceLabel, occBySource, OCC_DEDUPE_RULE, OCC_SOURCES } from './occupancy_sql.js';
import { onlyFleet } from './access/one_fleet.js';

/* THE RECONCILER'S OWN VOCABULARY, in one place.
   ─────────────────────────────────────────────────────────────────────────
   Lifted out of segmentRoutes() so that api/unauthorized_routes.js can
   validate `?verdict=` against the same list rather than against a second copy
   of it. Both endpoints there took the parameter unvalidated while validating
   `tier` one line below, specifically so that "an unknown value is ignored
   rather than returning an empty page as a clean one" — and the same reasoning
   had simply not been applied to verdict. A British-spelled `?verdict=
   unauthorised`, which is what a hand-typed URL or a report script carries,
   matched no row and produced an all-clear distribution under a coverage note
   confirming the sensor WAS watching. */
export const RECONCILER_VERDICTS = ['unauthorized', 'authorized', 'sensor_suspect',
  'partial', 'stationary', 'unverifiable', 'pending'];

export function segmentRoutes(app, { q, wrap, range, DAYWIN }) {
  const VERDICTS = RECONCILER_VERDICTS;

  /* A reason is a SHAPE, not a string.
     ─────────────────────────────────────────────────────────────────────────
     The reason facet grouped on the raw text, so every matched segment was its
     own "reason": production reported facet_totals {reason: 109, reason_shown:
     20} over a menu whose rows were "matched uber trip fa66c89c-…", "matched
     hotel trip 6a8aa7d1…" and four separate "telemetry clock is {2339, 2903,
     2439, 2438} min behind wall time". Four shapes carried meaning and 109
     filters were offered, of which 89 could not even be selected because the
     list stops at 20.

     The trip id and the minute count are what vary; the sentence is what
     means something. Both are replaced before grouping, and the skew comes
     back as a NUMBER on each segment so a page can name the affected plates
     instead of leaving 37 unverifiable segments discoverable only by reading
     four table rows. */
  /* Two id shapes, not one. Uber and Bolt trip ids are 32-hex UUIDs; the hotel
     channel issues 24-hex Mongo ObjectIds with no dashes, which the UUID
     pattern cannot match. Those fell through to the digits-to-N rule below and
     came out as "matched hotel trip NaNdbNbNbaNdbfNccN" — a different mangling
     per id, so every hotel match became its own reason and the menu this code
     exists to collapse was fragmented again, twelve of its twenty rows
     matching a single segment each. */
  const REASON_SHAPE = (col) => `regexp_replace(
    regexp_replace(coalesce(${col}, '(no reason recorded)'),
                   '[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}|[0-9a-f]{24}',
                   '<trip id>', 'gi'),
    '[0-9]+', 'N', 'g')`;
  const SKEW = (col) => `(regexp_match(${col}, '([0-9]+) min behind'))[1]::int`;

  /* `source` and its words on every segment: which provider produced it —
     CABMAN DT, FMS live seat count or FMS trip seat count — beside its own
     timestamps. A segment is addressed by (source, plate, started_at) now
     (sql/schema_v85.sql). */
  /* `counts_once` says whether this row represents its ride in a combined
     figure (occCountsOnce): a page that sums rows itself — per person, per
     day — sums only these, so one ride two providers saw is counted once. */
  const SEG_COLS = `o.source, ${occSourceLabel('o.source')} AS source_label, o.passengers,
     ${occCountsOnce('o')} AS counts_once,
     o.plate, o.fleet_id, o.started_at, o.ended_at, o.duration_min, o.distance_km,
     o.top_speed, o.fixes, o.max_gap_min, o.ignition_ratio, o.verdict,
     o.matched_platform, o.matched_trip_id, o.low_confidence, o.unavailable_sources,
     o.verdict_reason, o.nearest_platform, o.nearest_trip_id, o.nearest_gap_min,
     o.channels_checked, o.boundary_gap_min,
     ${SKEW('o.verdict_reason')} AS clock_skew_min,
     o.start_lat, o.start_lng, o.end_lat, o.end_lng,
     /* Both ends named. Shared with /api/unauthorized/list through
        api/place_sql.js so the same segment cannot be described as starting in
        two different places on two screens. */
     ${placeEnds('o')},
     to_char((o.started_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS local_day`;

  /* The driver who held the car ON THE DAY OF THE SEGMENT, from the shared
     definition — the same one the day page and the playbook use, so the person
     an unauthorised journey names is the person the to-do list chases. */
  const SEG_DAY = `(o.started_at AT TIME ZONE 'Asia/Dubai')::date`;
  const CUSTODY = custodyNames('o.plate', SEG_DAY);
  const CUSTODY_IDS = custodyRefs('o.plate', SEG_DAY);

  /* ── the list, with the facets that make the next click obvious ────────── */
  app.get('/api/segments', wrap(async (req, res) => {
    const [from, to] = range(req);
    const verdict = req.query.verdict && req.query.verdict !== 'all' ? String(req.query.verdict) : null;
    const plate = req.query.plate ? String(req.query.plate) : null;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(req.query.day || '') ? req.query.day : null;
    const driver = req.query.driver ? String(req.query.driver) : null;
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 300));
    /* Each ride once, named by every provider that recorded it (see `once` in
       api/unauthorized_routes.js); without it, every record. */
    const once = String(req.query.once || '') === '1';
    /* ONE FLEET'S SEGMENTS, for a reader whose access covers one fleet
       (api/access/one_fleet.js). This list never read the fleet chip at all
       — the system audit of 2026-11-12 found it answering both fleets under
       either — so a one-fleet reader was refused it outright. The gate now
       writes the reader's fleet into `_fmfleet`, and it narrows EVERY query
       below: the rows, the total, and each facet and per-provider count,
       because a facet counted over both fleets beside one fleet's rows is the
       other fleet's figure printed as yours. Null for everyone else, so an
       unrestricted reader's answer is exactly what it was. */
    const only = onlyFleet(req);

    // $1..$2 window, $3 verdict, $4 plate, $5 day, $6 driver, $7 the one
    // fleet — all optional and all nullable, so one statement serves every
    // filter combination rather than five near-identical ones drifting apart.
    const p = [from, to, verdict, plate, day, driver, only];
    const WHERE = `${DAYWIN('o.started_at')}
       AND ($3::text IS NULL OR o.verdict = $3)
       AND ($4::text IS NULL OR o.plate = $4)
       AND ($5::text IS NULL OR (o.started_at AT TIME ZONE 'Asia/Dubai')::date = $5::date)
       AND ($6::text IS NULL OR ${custodyNames('o.plate', SEG_DAY, '$7')} ILIKE '%' || $6 || '%')
       AND ($7::text IS NULL OR o.fleet_id = $7)${once ? ` AND ${occCountsOnce('o')}` : ''}`;
    /* The window alone ($1, $2), narrowed to the one fleet ($3) when there is
       one — what the facets are counted over. */
    const pw = [from, to, only];
    const WIN = `${DAYWIN('o.started_at')} AND ($3::text IS NULL OR o.fleet_id = $3)`;
    /* Who held the car, from that fleet's custody records only ($7). */
    const CUSTODY_1 = custodyNames('o.plate', SEG_DAY, '$7');
    const CUSTODY_IDS_1 = custodyRefs('o.plate', SEG_DAY, '$7');

    /* THE FACETS ARE TOTALS, SO THEY COUNT A RIDE ONCE.
       ─────────────────────────────────────────────────────────────────────
       The list above shows every segment of every provider, each with its own
       source and timestamps (ruling 4, 2026-09-23). The facets are counts a
       page puts in tiles and a donut, and one ride an FMS car made is two
       segments from that day on — FMS's live count and FMS's journey — so a
       facet that counted rows would count it twice. `n` and `km` are counted
       through occCountsOnce(); `segments` is every row behind them, and the
       `source` facet is each provider's own count. The list's own `total` is
       a count of ROWS, because it is the size of the list. */
    /* ONE READ OF THE WINDOW FOR EVERY FACET. They were six statements side by
       side, each reading the window again, four of them asking of every
       segment whether another provider's outranks it and two of them folding
       its reason. At production's size, 45,000 segments in 30 days, that was
       2.5 s for thirty days and 6.6 s for ninety, on most of the pool; this
       is one statement (test/reads_at_size.test.mjs holds every facet to
       what the six gave). Rows come back tagged with the facet they belong
       to, and are dealt out below. Ties are settled by the key and kilometres
       are added as decimals: the six left both to the order rows came in, so
       one window said 44,314.8 km and then 44,314.9. */
    const FACETS = `WITH w AS MATERIALIZED (
         SELECT o.verdict, o.plate, o.source, o.distance_km::numeric AS distance_km, to_char((o.started_at AT TIME ZONE 'Asia/Dubai')::date,'YYYY-MM-DD') AS day,
                ${REASON_SHAPE('o.verdict_reason')} AS reason, ${SKEW('o.verdict_reason')} AS skew, ${occCountsOnce('o')} AS once
           FROM occupancy_segment o WHERE ${WIN}),
       v AS (SELECT verdict AS key, count(*) FILTER (WHERE once)::int n,
                    round(sum(distance_km) FILTER (WHERE once),1) km, count(*)::int segments,
                    jsonb_build_object('cabman', count(*) FILTER (WHERE source='cabman'),
                      'fms_live', count(*) FILTER (WHERE source='fms_live'),
                      'fms_trip', count(*) FILTER (WHERE source='fms_trip')) AS by_source
               FROM w GROUP BY 1),
       p AS (SELECT plate AS key, count(*) FILTER (WHERE once)::int n,
                    count(*) FILTER (WHERE verdict='unauthorized' AND once)::int unauthorized,
                    round(sum(distance_km) FILTER (WHERE verdict='unauthorized' AND once),1) unauth_km,
                    count(*)::int segments
               FROM w GROUP BY 1),
       d AS (SELECT day AS key, count(*) FILTER (WHERE once)::int n,
                    count(*) FILTER (WHERE verdict='unauthorized' AND once)::int unauthorized
               FROM w GROUP BY 1),
       r AS (SELECT reason AS key, count(*) FILTER (WHERE once)::int n, count(*)::int segments, min(verdict) AS verdict,
                    max(skew)::int AS max_skew_min, count(*) FILTER (WHERE skew IS NOT NULL)::int skewed
               FROM w GROUP BY 1),
       s AS (SELECT source AS key, count(*)::int segments,
                    count(*) FILTER (WHERE verdict='unauthorized')::int unauthorized,
                    round(sum(distance_km) FILTER (WHERE verdict='unauthorized'),1) unauth_km
               FROM w GROUP BY 1)
       (SELECT 'verdict' AS facet, key, n, km, segments, by_source, NULL::int AS unauthorized, NULL::numeric AS unauth_km,
               NULL::text AS verdict, NULL::int AS max_skew_min, NULL::int AS skewed, row_number() OVER (ORDER BY n DESC, key) AS seat FROM v)
       UNION ALL (SELECT 'plate', key, n, NULL, segments, NULL, unauthorized, unauth_km, NULL, NULL, NULL,
               row_number() OVER (ORDER BY unauthorized DESC, n DESC, key) AS seat FROM p ORDER BY seat LIMIT 40)
       UNION ALL (SELECT 'day', key, n, NULL, NULL, NULL, unauthorized, NULL, NULL, NULL, NULL, row_number() OVER (ORDER BY key) FROM d)
       UNION ALL (SELECT 'reason', key, n, NULL, segments, NULL, NULL, NULL, verdict, max_skew_min, skewed,
               row_number() OVER (ORDER BY n DESC, key) AS seat FROM r ORDER BY seat LIMIT 60)
       UNION ALL (SELECT 'source', key, NULL, NULL, segments, NULL, unauthorized, unauth_km, NULL, NULL, NULL, 1 FROM s)
       UNION ALL (SELECT 'plates', NULL, count(*)::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 1 FROM p WHERE key IS NOT NULL)
       UNION ALL (SELECT 'reasons', NULL, count(*)::int, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 1 FROM r WHERE key IS NOT NULL)`;
    const [rows, facetRows, [tot]] = await Promise.all([
      q(`SELECT ${SEG_COLS}, ${occSeenBy('o')} AS seen_by, ${CUSTODY_1} AS drivers, ${CUSTODY_IDS_1} AS driver_refs
          FROM occupancy_segment o WHERE ${WHERE}
          ORDER BY o.started_at DESC, o.source LIMIT ${limit}`, p),
      // Facets are computed over the WINDOW, not over the current filter —
      // a verdict count that changes when you pick a verdict tells you nothing
      // about what else is there. Counted per ride (`once`), the reasons too:
      // counted as records, the menu read "matched uber trip 15,898" over
      // 11,532 matched journeys.
      q(FACETS, pw),
      q(`SELECT count(*)::int n,
                count(*) FILTER (WHERE o.low_confidence)::int low_confidence,
                count(*) FILTER (WHERE o.verdict_reason IS NULL)::int unreasoned
          FROM occupancy_segment o WHERE ${WHERE}`, p),
    ]);
    const facet = (name, cols) => facetRows.filter((x) => x.facet === name).sort((x, y) => x.seat - y.seat)
      .map((x) => Object.fromEntries(cols.map((c) => [c, x[c]])));
    const byVerdict = facet('verdict', ['key', 'n', 'km', 'segments', 'by_source']);
    const byPlate = facet('plate', ['key', 'n', 'unauthorized', 'unauth_km', 'segments']);
    const byDay = facet('day', ['key', 'n', 'unauthorized']);
    // What the reconciler actually said: a reason with no rows is one we never give.
    const byReason = facet('reason', ['key', 'n', 'segments', 'verdict', 'max_skew_min', 'skewed']);
    // Each provider's own figures over the window: every segment it produced.
    const bySource = facet('source', ['key', 'segments', 'unauthorized', 'unauth_km']).map(({ key, ...x }) => ({ source: key, ...x }));
    // How many facet values exist, against how many the lists above show.
    const facetN = { plates: facet('plates', ['n'])[0]?.n, reasons: facet('reasons', ['n'])[0]?.n };

    res.json({
      rows,
      total: tot?.n ?? 0,
      truncated: (tot?.n ?? 0) > rows.length,
      low_confidence: tot?.low_confidence ?? 0,
      unreasoned: tot?.unreasoned ?? 0,
      filter: { verdict, plate, day, driver },
      facets: { verdict: byVerdict, plate: byPlate, day: byDay, reason: byReason,
        /* Every provider, whether or not it produced anything, with the true
           reason where it did not — see occBySource(). */
        source: OCC_SOURCES.map((s) => ({ key: s,
          ...occBySource(bySource, only ? { from, to, fleet: only } : { from, to })[s] })) },
      /* How the facet counts relate to the rows and to each other. */
      dedupe_rule: OCC_DEDUPE_RULE,
      /* A facet list is a set of filters somebody can choose. Two of these are
         capped — the 40 busiest plates and the 60 commonest reasons — and a
         truncated facet list is not a shorter menu, it is a filter that cannot
         be selected at all: the plate you are looking for is simply absent and
         the page gives no hint that it exists. The counts say how many there
         are so the page can offer a search rather than implying the menu is
         complete. */
      facet_totals: {
        plate: facetN?.plates ?? (byPlate || []).length,
        reason: facetN?.reasons ?? (byReason || []).length,
        plate_shown: (byPlate || []).length,
        reason_shown: (byReason || []).length,
      },
      known_verdicts: VERDICTS,
      /* A tracker whose clock is two days out cannot be compared against a
         booking at all, and 37 unverifiable segments in production were
         exactly that. Named here so the page can say which cars, rather than
         leaving it to be inferred from four rows of a facet list. */
      clock_skew: {
        segments: rows.filter((r) => r.clock_skew_min != null).length,
        plates: [...new Set(rows.filter((r) => r.clock_skew_min != null).map((r) => r.plate))],
        max_min: rows.reduce((a, r) => Math.max(a, r.clock_skew_min || 0), 0) || null,
      },
    });
  }));

  /* ── one interval, with everything that was true around it ─────────────── */
  app.get('/api/segment', wrap(async (req, res) => {
    const plate = String(req.query.plate || '');
    const at = String(req.query.at || '');
    if (!plate || !at) return res.status(400).json({ error: 'plate and at are required' });
    const t = Date.parse(at);
    if (!Number.isFinite(t)) return res.status(400).json({ error: 'at must be a timestamp' });

    /* A segment is (source, plate, started_at) now. `source` is optional so
       every address written before it existed still opens: without it the
       first provider in OCC_SOURCES order that has a segment at that instant
       answers, and `other_sources` names any other provider holding one at
       the same instant, so the ambiguity is visible rather than resolved in
       silence. An unknown source is refused rather than ignored. */
    const source = req.query.source ? String(req.query.source) : null;
    if (source && !OCC_SOURCES.includes(source)) {
      return res.status(400).json({ error: `source must be one of ${OCC_SOURCES.join(', ')}` });
    }
    const found = await q(
      `SELECT ${SEG_COLS}, ${CUSTODY} AS drivers, ${CUSTODY_IDS} AS driver_refs
       FROM occupancy_segment o
       WHERE o.plate = $1 AND o.started_at = $2::timestamptz AND ($3::text IS NULL OR o.source = $3)
       ORDER BY array_position(ARRAY['cabman','fms_live','fms_trip']::text[], o.source)`,
      [plate, at, source]);
    const seg = found[0];
    if (!seg) return res.status(404).json({ error: 'no segment starts at that instant for that plate' });

    const [track, nearby, driverTrips, sameDay, custody, neighbours] = await Promise.all([
      /* The fixes themselves — THIS PROVIDER'S fixes. Capped, because a stuck
         sensor can produce a segment hours long and nobody reads 400 rows of
         GPS. A CABMAN segment is shown CABMAN's fixes; an FMS segment, live or
         journey, FMS's live fixes with their seat count. On the two cars with
         both trackers the devices report different positions, so a track that
         mixed them would zig-zag between two places and be read as a route.
         An FMS journey from before 2026-09-23 has FMS position fixes and no
         seat count on them; the journey itself is the seat evidence. */
      q(`SELECT captured_at, lat, lng, speed, seat_occupied, seat_count, ignition, status, source
          FROM telemetry_snapshot
          WHERE plate = $1 AND source = $4
            AND captured_at BETWEEN $2::timestamptz - interval '5 minutes'
                                AND coalesce($3::timestamptz, $2::timestamptz + interval '4 hours') + interval '5 minutes'
          ORDER BY captured_at LIMIT 400`,
        [plate, seg.started_at, seg.ended_at, seg.source === 'cabman' ? 'cabman' : 'fms']),

      /* Every booking on every channel within an hour either side — for THIS
         VEHICLE. The reconciler keeps only the nearest; that is enough to
         decide, and not enough to argue with. Thirteen accusations each
         showing a nearest booking exactly 240 minutes away is a clock skew,
         and you can only see that shape if you can see the neighbours.

         Four hours either side rather than one, because four hours is the
         actual observed skew — a window narrower than the bug cannot show the
         bug, and that is the whole reason this query exists. */
      q(`SELECT platform, external_id, driver_name, driver_ext_id, requested_at, ended_at,
                status, outcome, price, distance_km, pickup_addr, dropoff_addr,
                round(extract(epoch from (requested_at - $2::timestamptz))/60)::int gap_min
          FROM trip_norm
          WHERE plate = $1
            AND requested_at BETWEEN $2::timestamptz - interval '4 hours'
                                 AND coalesce($3::timestamptz, $2::timestamptz) + interval '4 hours'
          ORDER BY requested_at LIMIT 40`, [plate, seg.started_at, seg.ended_at]),

      /* And the same question asked of the PERSON rather than the car. A
         driver who was demonstrably on a booking in someone else's vehicle at
         that moment did not take this one, and no per-plate query can see it. */
      q(`SELECT t.platform, t.external_id, t.plate, t.driver_name, t.driver_ext_id,
                t.requested_at, t.ended_at, t.status, t.outcome, t.price,
                round(extract(epoch from (t.requested_at - $2::timestamptz))/60)::int gap_min
          FROM trip_norm t
          WHERE t.driver_name IS NOT NULL
            AND t.driver_name IN (SELECT DISTINCT v.driver_name FROM vehicle_driver_day v
                                   WHERE v.plate = $1
                                     AND v.day = ($2::timestamptz AT TIME ZONE 'Asia/Dubai')::date
                                     AND v.driver_name IS NOT NULL)
            AND t.requested_at BETWEEN $2::timestamptz - interval '90 minutes'
                                   AND coalesce($3::timestamptz, $2::timestamptz) + interval '90 minutes'
          ORDER BY t.requested_at LIMIT 40`, [plate, seg.started_at, seg.ended_at]),

      // What else this vehicle did on the same day — the flag in context.
      /* Every provider's segments on this car that day, each with its own
         source — so a ride two providers saw sits beside itself, visibly two
         readings of one trip rather than silently merged. */
      q(`SELECT ${SEG_COLS}
          FROM occupancy_segment o
          WHERE o.plate = $1
            AND (o.started_at AT TIME ZONE 'Asia/Dubai')::date = ($2::timestamptz AT TIME ZONE 'Asia/Dubai')::date
          ORDER BY o.started_at, o.source`, [plate, seg.started_at]),

      q(`SELECT day, driver_name, driver_ext_id, platform, trips
          FROM vehicle_driver_day
          WHERE plate = $1 AND day BETWEEN ($2::timestamptz AT TIME ZONE 'Asia/Dubai')::date - 2
                                       AND ($2::timestamptz AT TIME ZONE 'Asia/Dubai')::date + 2
          ORDER BY day`, [plate, seg.started_at]),

      /* Was the collector even reading every channel that day? A verdict of
         "no booking anywhere" reached while a revenue channel was down is a
         statement about our collection, not about the driver. `low_confidence`
         already flags this; showing which sources actually wrote rows that day
         lets someone check it rather than trust it. */
      q(`SELECT platform, count(*)::int rows_that_day
          FROM trip_norm
          WHERE (requested_at AT TIME ZONE 'Asia/Dubai')::date
                = ($1::timestamptz AT TIME ZONE 'Asia/Dubai')::date
          GROUP BY 1 ORDER BY 1`, [seg.started_at]),
    ]);

    // Speed profile straight off the fixes: a "trip" that never exceeded
    // walking pace is a parked car with a warm seat, whatever the verdict says.
    const speeds = track.map((r) => Number(r.speed)).filter((n) => Number.isFinite(n));
    const moving = speeds.filter((s) => s > 3).length;

    /* WHAT THIS JOURNEY'S DISTANCE WAS WORTH, valued over its own calendar
       month in Dubai time.
       ─────────────────────────────────────────────────────────────────────
       The list route values a segment over the WINDOW the reader picked; this
       page has no window, and inventing one silently would let the same
       segment be worth two different amounts on two screens with nothing
       saying why. So each names its basis out loud — "over this window" there,
       "the fleet's rate that month" here — and a reader comparing them can see
       which is which rather than finding a contradiction.

       The month rather than the day: a single Dubai day can hold too few
       priced-and-measured bookings for a stable rate, and a segment at 03:00
       would be valued off the handful of night rides around it. */
    const [rk] = await q(
      `${RATE_SQL}
        WHERE (requested_at AT TIME ZONE 'Asia/Dubai')::date
              >= date_trunc('month', $1::timestamptz AT TIME ZONE 'Asia/Dubai')::date
          AND (requested_at AT TIME ZONE 'Asia/Dubai')::date
              < (date_trunc('month', $1::timestamptz AT TIME ZONE 'Asia/Dubai')
                 + interval '1 month')::date
          AND ($2::text IS NULL OR fleet_id = $2)`, [seg.started_at, seg.fleet_id || null]);
    const rate = rk?.aed_per_km == null ? null : Number(rk.aed_per_km);
    const month = new Date(seg.started_at).toLocaleDateString('en-GB',
      { timeZone: 'Asia/Dubai', month: 'long', year: 'numeric' });

    res.json({
      segment: seg,
      other_sources: found.slice(1).map((r) => ({ source: r.source, source_label: r.source_label })),
      /* Beside the segment rather than inside it, because it is not something
         the reconciler recorded about the journey — it is this endpoint
         valuing the journey's distance, and the two must not be confused. */
      value: {
        forgone_aed: forgone(seg.distance_km, rate),
        aed_per_km: rate,
        km: seg.distance_km,
        basis: rate == null ? NO_RATE(month) : rateBasis(rate, rk, `in ${month}`),
      },
      track,
      profile: {
        fixes: track.length,
        moving_fixes: moving,
        moving_pct: track.length ? Math.round((moving / track.length) * 100) : null,
        max_speed: speeds.length ? Math.max(...speeds) : null,
        median_speed: speeds.length
          ? [...speeds].sort((a, b) => a - b)[Math.floor(speeds.length / 2)] : null,
        // A gap larger than two poll intervals means we did not observe the
        // whole window, whatever the verdict claims to know about it.
        observed: seg.max_gap_min == null ? null : seg.max_gap_min <= 11,
      },
      nearby_vehicle_trips: nearby,
      nearby_driver_trips: driverTrips,
      same_day_segments: sameDay,
      custody,
      channels_that_day: neighbours,
    });
  }));
}

/* One cell of the weekday × hour heatmap, as a page.
   ──────────────────────────────────────────────────────────────────────────
   The heatmap has always been the most-used chart on the demand page and the
   least useful, because clicking a cell opened a modal that said "Slot-level
   trip list requires per-trip drill; showing driver ranking for the range" and
   then showed the ranking for the WHOLE range — the same table whichever cell
   you clicked. A dark cell told you Tuesday 19:00 was busy and nothing else.

   A slot is an operational unit: it is when you roster people. So the question
   is not "how many trips" but "is this hour covered, by whom, on which
   platform, and is it worth covering" — and every one of those is answerable
   from data already in the table. */
export function slotRoutes(app, { q, wrap, range }) {
  app.get('/api/slot', wrap(async (req, res) => {
    const [from, to] = range(req);
    const dow = Number(req.query.dow), hour = Number(req.query.hour);
    if (!Number.isInteger(dow) || dow < 0 || dow > 6) return res.status(400).json({ error: 'dow must be 0-6' });
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) return res.status(400).json({ error: 'hour must be 0-23' });

    // Every query below is over bookings only. A telematics journey has no
    // platform, no fare and no outcome, so folding it in here would inflate
    // "trips in this slot" with rows that cannot answer any of the questions.
    const SLOT = `is_booking AND local_dow = $3 AND local_hour = $4
                  AND local_day BETWEEN $1::date AND $2::date`;
    const p = [from, to, dow, hour];

    const [[head], drivers, platforms, corridors, occurrences, peers, settle, outcome] = await Promise.all([
      q(`SELECT count(*)::int trips,
                count(DISTINCT local_day)::int days_seen,
                ${peopleCount()}::int drivers,
                count(DISTINCT plate)::int vehicles,
                count(DISTINCT platform)::int platforms,
                round(avg(distance_km) FILTER (WHERE has_distance)::numeric,1) avg_km,
                round(sum(price) FILTER (WHERE has_fare)::numeric, 2) revenue,
                count(*) FILTER (WHERE has_fare)::int priced_n,
                round(100.0*count(*) FILTER (WHERE outcome='completed')
                      /nullif(count(*) FILTER (WHERE outcome IS NOT NULL),0),1) completion_pct
          FROM trip_norm WHERE ${SLOT}`, p),

      /* Who actually covers this hour. The point of the page: an hour served by
         two people is an hour that breaks when one of them is off. */
      /* ONE ROW PER PERSON, on the page whose whole subject is how few people
         cover an hour.
         ─────────────────────────────────────────────────────────────────
         THE DEFECT. GROUP BY driver_ext_id LIMIT 40 gave one human with three
         platform accounts THREE of the forty rows, with his trips split
         between them — so a thinly-covered hour looked better staffed than it
         is, which is the precise opposite of the judgement this table exists
         to support ("a slot held up by one or two people is a rota risk, not a
         strength", api/public/slot.js:103). It also mis-ordered the list, for
         the same reason /api/day's did: a person who worked the hour 30 times
         across two accounts sorted below one who worked it 20 times on one.

         trip_norm cannot expose person_key — it is a view created in
         sql/schema_v18.sql, before the column, and a view's star is frozen at
         creation — so personKey() computes the fold. That is the per-row regex
         and it is the right trade HERE and not everywhere: this query is one
         weekday-hour, a few thousand rows at the widest window, not the
         175,000-row scan that cost /api/alerts/by-driver 93 seconds. The
         headline beside it already pays exactly this cost with peopleCount().

         accounts comes back on the row so a person holding three can be seen
         to be holding three, rather than the fold silently hiding it. */
      q(`SELECT max(driver_ext_id) driver_ext_id,
                coalesce(mode() WITHIN GROUP (ORDER BY driver_name), '(unnamed)') driver_name,
                count(DISTINCT driver_ext_id)::int accounts,
                count(*)::int trips,
                count(DISTINCT local_day)::int days,
                string_agg(DISTINCT platform, ', ') platforms,
                round(sum(price) FILTER (WHERE has_fare)::numeric, 2) revenue,
                round(100.0*count(*) FILTER (WHERE outcome='completed')
                      /nullif(count(*) FILTER (WHERE outcome IS NOT NULL),0),1) completion_pct
          FROM trip_norm WHERE ${SLOT} AND driver_ext_id IS NOT NULL
          GROUP BY ${personKey()} ORDER BY trips DESC LIMIT 40`, p),

      q(`SELECT platform, count(*)::int trips,
                round(sum(price) FILTER (WHERE has_fare)::numeric, 2) revenue,
                count(*) FILTER (WHERE has_fare)::int priced_n
          FROM trip_norm WHERE ${SLOT} GROUP BY 1 ORDER BY trips DESC`, p),

      /* Where the work in this hour actually starts — the rostering question is
         "put a car where", not just "put a car on".

         Split on the DASH, not on a comma. Every channel returns a formatted
         address of the form "01 Cluster E - Al Thanyah Fifth - Dubai - UAE",
         which contains no comma at all, so split_part(addr, ',', 1) returned
         the whole string: twelve bars covering 29 of a slot's 118 trips, the
         largest of them "(no address)", and the rest whole raw addresses that
         could never group with each other. The expression that does this
         correctly already existed in api/analytics_routes.js and is imported
         rather than copied, so #slot and #corridors cannot drift into two
         different taxonomies for the same place. */
      q(`SELECT coalesce(${areaOf('pickup_addr')}, '(no address)') AS place,
                count(*)::int trips
          FROM trip_norm WHERE ${SLOT} AND pickup_addr IS NOT NULL
          GROUP BY 1 ORDER BY trips DESC LIMIT 12`, p),

      /* Every occurrence of this slot in the window, so the average has a
         spread behind it. One Friday with 40 trips and eleven with 2 is a
         different business from twelve Fridays with 5. */
      q(`SELECT to_char(local_day,'YYYY-MM-DD') AS day, count(*)::int trips,
                round(sum(price) FILTER (WHERE has_fare)::numeric, 2) revenue
          FROM trip_norm WHERE ${SLOT} GROUP BY 1 ORDER BY 1`, p),

      /* The same hour on every other weekday, so "busy" has something to be
         busy against. Its own parameter list: reusing `p` left $3 unreferenced,
         and Postgres refuses a statement whose parameter it cannot type. */
      q(`SELECT local_dow AS dow, count(*)::int trips,
                count(DISTINCT local_day)::int days
          FROM trip_norm
          WHERE is_booking AND local_hour = $3 AND local_day BETWEEN $1::date AND $2::date
          GROUP BY 1 ORDER BY 1`, [from, to, hour]),

      q(`SELECT settlement_class, count(*)::int trips,
                round(sum(price) FILTER (WHERE has_fare)::numeric, 2) revenue
          FROM trip_ext WHERE ${SLOT} GROUP BY 1 ORDER BY trips DESC`, p),

      q(`SELECT coalesce(outcome,'(not reported)') AS outcome, count(*)::int trips
          FROM trip_norm WHERE ${SLOT} GROUP BY 1 ORDER BY trips DESC`, p),
    ]);

    /* How many times this weekday even OCCURRED in the window. Without it, a
       slot seen on 3 of 4 Tuesdays and a slot seen on 3 of 12 look identical,
       and the second is a coverage hole wearing an average. */
    /* …and only the times it has HAPPENED (FIX-STATUS SIB5, 2026-12-17). The
       window runs to today on every range chip, so on a Tuesday morning the
       Tuesday 18:00 still to come counted as an occurrence with no bookings:
       trips_per_occurrence and coverage_pct read low by one occurrence in
       four on a 30-day window. The same cap as /api/optimise's and
       /api/supply/balance's series: this weekday-hour on each day of the
       window, no later than the Dubai hour under way. */
    /* …and the ones still to come counted beside it (review of SIB5): the
       page says "of the 4 Tuesdays in this window", and on a Tuesday morning
       with this slot at 18:00 the window holds 5 — the fifth has not reached
       this hour yet. days_to_come lets the sentence say so instead of
       miscounting the window's Tuesdays. */
    const [{ n: possible, n_all: possibleAll } = { n: 0, n_all: 0 }] = await q(
      `SELECT count(*) FILTER (WHERE g <= date_trunc('hour', now() AT TIME ZONE 'Asia/Dubai'))::int n,
              count(*)::int n_all
         FROM generate_series($1::date::timestamp + make_interval(hours => $4::int),
                              $2::date::timestamp + make_interval(hours => $4::int),
                              interval '1 day') g
       WHERE extract(dow from g)::int = $3::int`, [from, to, dow, hour]);

    /* Whether the window holds any bookings at all, anywhere. Two very
       different states both produce zero here and they must not read alike:
       a fleet that worked 5,000 bookings and none in this hour is a coverage
       hole worth staffing, while a window with no data in it is not a finding
       about this hour — it is the absence of any finding. Reported as 0.0
       trips per Tuesday, the second is a claim nothing supports. */
    const [{ n: measured } = { n: 0 }] = await q(
      `SELECT count(*)::int n FROM trip_norm
       WHERE is_booking AND local_day BETWEEN $1::date AND $2::date`, [from, to]);

    /* ONE PAGE, ONE ANSWER.
       ──────────────────────────────────────────────────────────────────────
       THE DEFECT, and it was visible on screen without any measurement: this
       was count(DISTINCT driver_ext_id) while head.drivers a hundred lines
       above is peopleCount() — so /api/slot returned TWO totals for one hour,
       and api/public/slot.js printed them a few centimetres apart, the tile
       reading "People covering it: 110" and the table cap reading "all 126
       people who work this hour". Measured on production over
       from=2026-06-01&to=2026-09-16: dow=4 hour=19 gave 110 against 126
       (+14.5%); dow=1 hour=8 gave 99 against 109; dow=0 hour=0 gave 70 against
       81. The raw one was the one rendered under the word people.

       Folded with peopleCount(), the same expression the headline uses, so the
       two figures on one page are now the same figure. The accounts reading is
       returned beside it and named, because "110 people across 126 platform
       accounts" is the honest sentence and the cap on the list below is a cap
       over PEOPLE now that the list is one row per person. */
    const [drvTot] = await q(
      `SELECT ${peopleCount()}::int n,
              count(DISTINCT driver_ext_id)::int accounts
       FROM trip_norm
       WHERE ${SLOT} AND driver_ext_id IS NOT NULL`, p);

    res.json({
      slot: { dow, hour },
      headline: {
        ...head,
        possible_days: possible,
        days_to_come: Math.max(0, (possibleAll || 0) - (possible || 0)),
        window_trips: measured,
        // Trips per occurrence of this weekday, not per day the slot happened
        // to fire. The second flatters an hour nobody covers.
        trips_per_occurrence: possible && measured ? +((head?.trips || 0) / possible).toFixed(1) : null,
        coverage_pct: possible && measured ? Math.round(((head?.days_seen || 0) / possible) * 100) : null,
        revenue_per_priced_trip: head?.priced_n
          ? +(Number(head.revenue) / head.priced_n).toFixed(2) : null,
      },
      drivers,
      /* 40 of a slot's 62 drivers were listed with nothing saying so, on a page
         whose whole subject is how few people cover an hour. */
      drivers_total: drvTot?.n ?? drivers.length,
      driver_accounts_total: drvTot?.accounts ?? null,
      drivers_shown: drivers.length,
      drivers_truncated: (drvTot?.n ?? 0) > drivers.length,
      platforms, corridors, occurrences, peers, settlement: settle, outcome,
    });
  }));
}

/* WHERE A DRIVER'S MONEY WENT — per platform, reconciled (FIX-STATUS EBD).
   ─────────────────────────────────────────────────────────────────────────
   GET /api/driver/money-breakdown?person=|id=&from=&to= (the driver page's
   window). The operator, 2026-12-17, on one driver's Earnings tab: "the
   numbers don't add up to net earnings … I need to understand what's wrong
   with the earning data", then "build the breakdown and fix the labels. also
   check the bank payout and check with bolt how the commission is kept".

   docs/COVERAGE.md ("THE DRIVER EARNINGS TILES DO NOT ADD UP…") has the
   measurement this is built on: one driver's November reconciled to the fil.
   The tiles above it answer four different questions on four different
   bases; this answers ONE — where the money his work earned went — per
   platform, each on its own platform's terms:

   UBER, WEEK BY WEEK. Uber files a statement per Monday–Sunday week (gross,
   its fee, net, the cash the driver collected) and pays the bank per week.
   driver_day spreads each week over its seven days, so a calendar window
   that cuts a week carries a share of it. For every Uber week the window
   touches: the statement's net and cash over the days inside the window, and
   the payout rows dated inside it. A whole week closes — net − cash ≈ payout,
   the rest being tips, Salik and Uber's adjustments, which the statement's
   net leaves out and the payout carries. A cut week does not, and says so:
   its payout is dated in the other window. driver_payout_day holds two grains
   under one key (daily rows, and a weekly row displacing the Sunday's): only
   the DAILY rows are summed here, as the Bank collection tile sums them.

   BOLT, FROM BOLT'S OWN ORDERS. Bolt's fleet-integration feed states, per
   order, the price, its commission and the driver's net (bolt_fi_order;
   price − commission = net on every order measured). Commission ≈ 25%. On a
   cash ride the driver keeps the whole fare and Bolt books its commission
   against the FLEET's balance; on an in-app ride Bolt keeps it and owes the
   rest. Bolt pays the FLEET weekly, in one sum for every driver — there is no
   per-driver Bolt payout, and this says so rather than showing one. Bolt's
   portal writes the QUOTED price on bookings that never ran; those are listed
   as what they are and are not money. Where the feed did not answer for the
   fleet (it answered Egari only in November 2026), Bolt is the completed
   rides' prices, before a commission nobody reported — said.

   HOTEL, from the bookings' prices: no statement, no payout, no commission
   reported. */
import { driverScope } from './driver_routes.js';
import { winDays, dubaiSpanSql } from './window.js';

const countWord = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
/* A number from a Bolt order's price block (raw->'order_price'), or NULL. */
const ORDER_NUM = (k) => `(CASE WHEN o.raw->'order_price'->>'${k}' ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (o.raw->'order_price'->>'${k}')::numeric END)`;
/* The portal's quoted price, from raw, as a number or NULL. */
const QUOTE = `(CASE WHEN n.raw->>'price' ~ '^[0-9]+(\\.[0-9]+)?$' THEN (n.raw->>'price')::numeric END)`;

const r2 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const n0 = (v) => (v == null ? 0 : Number(v));

export function earningsBreakdownRoutes(app, { q, wrap }) {
  const { resolve } = driverScope({ q, wrap });

  app.get('/api/driver/money-breakdown', wrap(async (req, res) => {
    const d = await resolve(req);
    if (!d) return res.status(404).json({ error: 'driver not found' });
    if (d.unresolvable === 'spine-unreadable') return res.status(503).json({ error: 'the person register could not be read' });
    if (d.unresolvable === 'not-a-person-id') return res.status(400).json({ error: 'person must be a person id' });
    const [from, to] = winDays(req);
    const keys = d.keys || [];

    /* The person's accounts by platform: the page's match set (ids, and name:
       keys for a channel that files none) AND every live account the person
       register files under the same person. The match set is folded from the
       names on trips, so an account with no trip of its own — Bolt's
       fleet-integration id, an Uber account seen only in statements — is not
       in it, and its money would be missing from a breakdown built on it. */
    const personIds = d.person_id != null ? [Number(d.person_id)]
      : (await q(`SELECT DISTINCT driver_id FROM driver_platform_id
                   WHERE external_id = ANY($1::text[]) AND detached_at IS NULL AND driver_id IS NOT NULL`, [keys]))
        .map((r) => Number(r.driver_id));
    const accts = await q(`SELECT DISTINCT platform, external_id FROM driver_platform_id
                            WHERE detached_at IS NULL AND (external_id = ANY($1::text[]) OR driver_id = ANY($2::bigint[]))`,
    [keys, personIds]);
    const ids = [...new Set([...keys, ...accts.map((a) => a.external_id)])];
    const idsOf = (p) => accts.filter((a) => a.platform === p).map((a) => a.external_id);
    const uberIds = idsOf('uber');
    const boltIds = idsOf('bolt');

    /* ── UBER, week by week ─────────────────────────────────────────────── */
    const weeks = uberIds.length ? await q(`
      WITH days AS (
        SELECT dd.day, (dd.day - (extract(isodow FROM dd.day)::int - 1))::date AS wk,
               sum(dd.stmt_gross) g, sum(dd.stmt_fees) f, sum(dd.stmt_net) n, sum(dd.stmt_cash) c,
               sum(dd.stmt_tips) tips, sum(dd.stmt_salik) salik
          FROM driver_day dd
         WHERE dd.driver_ext_id = ANY($3::text[]) AND dd.day BETWEEN $1::date AND $2::date
         GROUP BY dd.day),
      pay AS (
        SELECT (p.day - (extract(isodow FROM p.day)::int - 1))::date AS wk, sum(p.earnings) AS paid, count(*)::int AS paid_days
          FROM driver_payout_day p
         WHERE p.platform = 'uber' AND p.driver_ext_id = ANY($3::text[]) AND p.day BETWEEN $1::date AND $2::date
           AND p.period_days = 1
         GROUP BY 1),
      /* Which kind of absence a week with no statement on these rows is
         (independent review of CAL-M1): the running week, whose only filing
         is the REST tail (root_priced = false); a week Uber did file, whose
         days sit on another of the person's accounts (driver_day files a
         person's day under the account that worked most that day — measured
         on production, one account's four closed weeks); or none at all. */
      st AS (
        SELECT (s.day - (extract(isodow FROM s.day)::int - 1))::date AS wk,
               bool_or(s.root_priced = false) AS open,
               bool_or(s.root_priced IS NOT FALSE AND s.net IS NOT NULL) AS filed
          FROM driver_statement_day s
         WHERE s.platform = 'uber' AND s.source <> 'ledger' AND s.driver_ext_id = ANY($3::text[])
           AND s.day BETWEEN $1::date AND $2::date
         GROUP BY 1),
      wk AS (
        SELECT wk, count(*)::int AS days_in, round(sum(g)::numeric, 2) gross, round(sum(f)::numeric, 2) fees,
               round(sum(n)::numeric, 2) net, round(sum(c)::numeric, 2) cash,
               round(sum(tips)::numeric, 2) tips, round(sum(salik)::numeric, 2) salik
          FROM days GROUP BY wk)
      SELECT to_char(wk.wk, 'YYYY-MM-DD') AS week_start, to_char(wk.wk + 6, 'YYYY-MM-DD') AS week_end,
             (wk.wk >= $1::date AND wk.wk + 6 <= $2::date) AS whole,
             wk.days_in, wk.gross::float, wk.fees::float, wk.net::float, wk.cash::float, wk.tips::float, wk.salik::float,
             round(pay.paid::numeric, 2)::float AS paid, coalesce(pay.paid_days, 0) AS paid_days,
             coalesce(st.open, false) AS open, coalesce(st.filed, false) AS filed
        FROM wk LEFT JOIN pay ON pay.wk = wk.wk LEFT JOIN st ON st.wk = wk.wk
       ORDER BY wk.wk`, [from, to, uberIds]) : [];
    const uw = weeks.filter((w) => w.net != null || w.paid != null).map((w) => {
      const kept = n0(w.net) - n0(w.cash);
      const residual = w.paid == null || w.net == null ? null : r2(n0(w.paid) - kept);
      return { ...w, owed_after_cash: w.net == null ? null : r2(kept), residual,
        /* A week with payouts and no statement is the RUNNING week: the only
           figure Uber's REST surface files for it is the tail still unpaid
           since the last daily payout, which is not the week's net and is no
           longer taken as one (src/rollup.js open_tail, CAL-M1). */
        why: w.net == null && w.open
          ? 'Uber has not filed this week\u2019s statement yet: it is still running, and what its payments surface files meanwhile is only what is unpaid since the last daily payout, not the week\u2019s net. Its payouts so far are here'
          : w.net == null && w.filed
            ? 'Uber filed this week\u2019s statement, but each day of it sits on another of this person\u2019s accounts \u2014 a person\u2019s day is filed under the account that worked most that day \u2014 so its net is on that account\u2019s days, not on this Uber row'
          : w.net == null ? 'no Uber statement for this week has arrived'
          : !w.whole
          ? `only ${w.days_in} of this week\u2019s 7 days ${w.days_in === 1 ? 'is' : 'are'} in the window: the statement\u2019s share of it is here, its payout rows are dated ${w.paid_days ? `here on ${w.paid_days} day${w.paid_days === 1 ? '' : 's'} and ` : ''}in the window that holds the rest of the week`
          : w.paid == null ? 'no payout row for this week has arrived'
            : `the payout carries tips (${r2(w.tips) ?? 0}), Salik (${r2(w.salik) ?? 0}) and Uber's own adjustments, which the statement's net leaves out` };
    });
    const sum = (arr, k) => r2(arr.reduce((a, x) => a + n0(x[k]), 0));
    const uber = uberIds.length ? {
      weeks: uw,
      gross: sum(uw, 'gross'), fees: sum(uw, 'fees'), net: sum(uw, 'net'), cash: sum(uw, 'cash'),
      tips: sum(uw, 'tips'), salik: sum(uw, 'salik'), paid: sum(uw, 'paid'),
      fee_pct: sum(uw, 'gross') ? r2((100 * sum(uw, 'fees')) / sum(uw, 'gross')) : null,
      whole_weeks: uw.filter((w) => w.whole).length, cut_weeks: uw.filter((w) => !w.whole).length,
    } : null;

    /* ── BOLT, from Bolt's own orders ───────────────────────────────────── */
    /* The Dubai-day window on bolt_fi_order.created_at is written as a RANGE
       on the column (dubaiSpanSql), not as (created_at AT TIME ZONE …)::date:
       that form wraps the column, no index on bolt_fi_order can serve it, and
       test/indexes.test.mjs refuses it (CI shard 3/4 at 4186bde). */
    let bolt = null;
    if (boltIds.length) {
      const [orders, portal, fiFleets] = await Promise.all([
        q(`SELECT CASE WHEN o.status = 'finished' THEN 'ride'
                       WHEN o.commission IS NOT NULL OR coalesce(o.net_earnings, 0) <> 0 THEN 'fee'
                       ELSE 'none' END AS kind,
                  coalesce(o.raw->>'payment_method', 'unknown') AS pay,
                  count(*)::int AS n, round(sum(o.ride_price), 2)::float AS price,
                  round(sum(o.commission), 2)::float AS commission, round(sum(o.net_earnings), 2)::float AS net,
                  /* Bolt's booking fee and the rider's cash discount, from the
                     order's own price block (CAL-C4): on a cash ride the
                     driver takes ride_price + booking_fee − cash_discount,
                     Bolt's "cash payments to drivers" basis. */
                  round(sum(${ORDER_NUM('booking_fee')}), 2)::float AS booking_fee,
                  round(sum(${ORDER_NUM('cash_discount')}), 2)::float AS cash_discount
             FROM bolt_fi_order o
            WHERE (o.driver_uuid = ANY($3::text[]) OR o.portal_driver_id = ANY($3::text[]))
              AND ${dubaiSpanSql('o.created_at')}
              AND o.disposition <> 'superseded'
            GROUP BY 1, 2`, [from, to, boltIds]),
        q(`SELECT n.outcome, count(*)::int AS n,
                  count(*) FILTER (WHERE n.has_fare)::int AS priced,
                  round(sum(n.price) FILTER (WHERE n.has_fare)::numeric, 2)::float AS price,
                  /* The price the portal QUOTED on a booking that never ran,
                     kept in raw and never in price (FIX-STATUS BQP): shown so
                     the operator can see what was left out, and why. */
                  count(*) FILTER (WHERE n.price IS NULL AND ${QUOTE} > 0)::int AS quoted,
                  round(sum(${QUOTE}) FILTER (WHERE n.price IS NULL AND ${QUOTE} > 0)::numeric, 2)::float AS quoted_amount,
                  count(*) FILTER (WHERE t.raw ? 'fleet_integration')::int AS in_feed,
                  array_agg(DISTINCT t.fleet_id) FILTER (WHERE t.fleet_id IS NOT NULL) AS fleets
             FROM trip_norm n JOIN trip t ON t.platform = n.platform AND t.external_id = n.external_id
            WHERE n.platform = 'bolt' AND t.driver_ext_id = ANY($3::text[])
              AND n.local_day BETWEEN $1::date AND $2::date AND n.is_booking
            GROUP BY 1`, [from, to, boltIds]),
        q(`SELECT DISTINCT fleet_id FROM bolt_fi_order
            WHERE ${dubaiSpanSql('created_at')}`, [from, to]),
      ]);
      const pick = (kind, pay = null) => orders.filter((o) => o.kind === kind && (pay == null || o.pay === pay));
      const tot = (arr, k) => r2(arr.reduce((a, x) => a + n0(x[k]), 0));
      const rides = pick('ride');
      const cash = pick('ride', 'cash');
      const app = rides.filter((o) => o.pay !== 'cash');
      const fees = pick('fee');
      const done = portal.find((p) => p.outcome === 'completed') || { n: 0, priced: 0, price: null, in_feed: 0 };
      /* Since FIX-STATUS BQP a booking that never ran carries a price only
         when Bolt charged a cancellation or no-show fee, so `priced` here is
         fees and `quoted` is the quotes that are not money. */
      const notRun = portal.find((p) => p.outcome === 'not_completed') || { n: 0, priced: 0, price: null, quoted: 0, quoted_amount: null };
      const fleets = [...new Set(portal.flatMap((p) => p.fleets || []))];
      const feedFleets = new Set(fiFleets.map((f) => f.fleet_id));
      const fromOrders = rides.length > 0 && done.in_feed >= done.n;
      const net = fromOrders ? r2(tot(rides, 'net') + n0(tot(fees, 'net'))) : null;
      bolt = {
        source: fromOrders ? 'bolt_orders' : 'trip_prices',
        rides: fromOrders ? rides.reduce((a, o) => a + o.n, 0) : done.n,
        price: fromOrders ? tot(rides, 'price') : done.price,
        commission: fromOrders ? tot(rides, 'commission') : null,
        commission_pct: fromOrders && tot(rides, 'price') ? r2((100 * tot(rides, 'commission')) / tot(rides, 'price')) : null,
        net: fromOrders ? r2(tot(rides, 'net')) : null,
        fees: fromOrders ? { n: fees.reduce((a, o) => a + o.n, 0), commission: tot(fees, 'commission'), net: tot(fees, 'net') }
          : notRun.priced ? { n: notRun.priced, commission: null, net: null, charged: notRun.price } : null,
        earned: fromOrders ? net : (done.price == null && !notRun.priced ? null : r2(n0(done.price) + n0(notRun.price))),
        /* What the driver took in cash: Bolt's own figure, ride price +
           booking fee − cash discount (CAL-C4). It was the ride price alone,
           so this panel printed 439.00 here and 454.00 for the same rides in
           the Cash in hand split below (trip_cash), and the booking fees the
           driver also took — AED 5 a ride, 290 on Egari's 58 November cash
           rides — were in neither line. Bolt files no toll in it, so none is
           added. */
        cash: fromOrders ? { rides: cash.reduce((a, o) => a + o.n, 0),
          kept: r2(tot(cash, 'price') + tot(cash, 'booking_fee') - tot(cash, 'cash_discount')),
          ride_price: tot(cash, 'price'), booking_fee: tot(cash, 'booking_fee'), cash_discount: tot(cash, 'cash_discount'),
          commission_owed: tot(cash, 'commission') } : null,
        in_app: fromOrders ? { rides: app.reduce((a, o) => a + o.n, 0), price: tot(app, 'price'), net: r2(tot(app, 'net') + n0(tot(fees, 'net'))) } : null,
        /* What Bolt owes the fleet for this work: the in-app net less the
           commission on his cash rides, which Bolt takes from the same
           balance. Paid weekly to the FLEET, in one sum for every driver. */
        owed_to_fleet: fromOrders ? r2(tot(app, 'net') + n0(tot(fees, 'net')) - n0(tot(cash, 'commission'))) : null,
        quoted_not_run: { bookings: notRun.quoted || 0, amount: notRun.quoted_amount, counted: false },
        why: fromOrders ? null
          : fleets.some((f) => !feedFleets.has(f))
            ? `Bolt's order feed did not answer for ${fleets.filter((f) => !feedFleets.has(f)).join(' and ')} in this window, so Bolt is the completed rides' prices and the fees Bolt charged, before a commission Bolt did not report`
            : 'some completed Bolt rides are not in Bolt\'s order feed, so Bolt is the completed rides\' prices and the fees Bolt charged, before a commission Bolt did not report',
      };
    }

    /* ── HOTEL ──────────────────────────────────────────────────────────── */
    const [hotel] = await q(`
      SELECT count(*) FILTER (WHERE n.outcome = 'completed')::int AS rides,
             round(sum(n.price) FILTER (WHERE n.outcome = 'completed' AND n.has_fare)::numeric, 2)::float AS fares
        FROM trip_norm n JOIN trip t ON t.platform = n.platform AND t.external_id = n.external_id
       WHERE n.platform = 'hotel' AND t.driver_ext_id = ANY($3::text[]) AND n.local_day BETWEEN $1::date AND $2::date
         AND n.is_booking`, [from, to, ids]);

    /* ── cash trips priced from the trips, per platform (the Cash in hand
       tile's figure, split) ─────────────────────────────────────────────── */
    const cashRows = await q(`
      SELECT tc.platform, count(*)::int AS trips, round(sum(tc.cash_amount)::numeric, 2)::float AS cash
        FROM trip_cash tc
       WHERE tc.driver_ext_id = ANY($3::text[])
         AND (tc.requested_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date
         AND tc.cash_amount IS NOT NULL
       GROUP BY 1 ORDER BY 1`, [from, to, ids]);

    /* ── the tile beside it, and the difference, explained ─────────────── */
    /* Over the page's own match set: exactly what the Net earnings tile sums.
       An account the register files under the driver but the match set lacks
       is named, because its money is in the breakdown and not in the tile.
       So are the Uber days the tile values at their FARES because no Uber
       statement covers them yet (driver_day.money = the statement's net, else
       the fares): this total takes Uber from its statements only. */
    const [tile] = await q(`SELECT round(sum(money)::numeric, 2)::float AS net_earnings
                              FROM driver_day WHERE driver_ext_id = ANY($3::text[]) AND day BETWEEN $1::date AND $2::date`,
    [from, to, keys]);
    /* Measured from the Uber trips, not from driver_day's rows: driver_day
       lands a person's whole day on ONE account (the busiest), so an Uber
       account's row can carry another platform's fares. */
    /* `valued` is what the tile actually took for those days: the fares, less
       Uber's fee from its payments report on a day whose only statement is
       the running week's unsettled tail (src/rollup.js open_tail, CAL-M1) —
       the same join, so the sentence cannot describe a different sum. */
    const [uberAtFares] = uberIds.length ? await q(`
      SELECT count(DISTINCT n.local_day)::int AS days, round(sum(n.price) FILTER (WHERE n.has_fare)::numeric, 2)::float AS fares,
             round(sum(n.price + CASE WHEN ot.open AND jsonb_typeof(t.raw -> 'uber_payments' -> 'service_fee') = 'number'
                                      THEN (t.raw -> 'uber_payments' ->> 'service_fee')::numeric ELSE 0 END)
                   FILTER (WHERE n.has_fare)::numeric, 2)::float AS valued,
             count(DISTINCT n.local_day) FILTER (WHERE ot.open)::int AS open_days
        FROM trip_norm n
        JOIN trip t ON t.platform = n.platform AND t.external_id = n.external_id
        LEFT JOIN LATERAL (
          SELECT true AS open FROM driver_statement_day s
           WHERE s.platform = 'uber' AND s.source <> 'ledger' AND s.root_priced = false AND s.day = n.local_day
             AND coalesce(nullif(s.person_key, ''), s.driver_ext_id) = coalesce(nullif(t.person_key, ''), t.driver_ext_id)
           LIMIT 1) ot ON true
       WHERE n.platform = 'uber' AND n.driver_ext_id = ANY($3::text[]) AND n.local_day BETWEEN $1::date AND $2::date
         AND n.outcome = 'completed' AND n.has_fare
         AND NOT EXISTS (SELECT 1 FROM driver_day dd WHERE dd.driver_ext_id = ANY($4::text[]) AND dd.day = n.local_day
                            AND dd.stmt_net IS NOT NULL)`, [from, to, uberIds, keys]) : [null];
    const beyond = accts.filter((a) => !keys.includes(a.external_id)).map((a) => a.platform);
    const parts = [
      uber ? { platform: 'uber', earned: uber.net, basis: 'after Uber\'s fee (its statements)' } : null,
      bolt ? { platform: 'bolt', earned: bolt.earned,
        basis: bolt.source === 'bolt_orders' ? 'after Bolt\'s commission (its own orders)' : 'before Bolt\'s commission (not reported)' } : null,
      hotel?.rides ? { platform: 'hotel', earned: hotel.fares, basis: 'the bookings\' prices; no commission reported' } : null,
    ].filter(Boolean);
    const earned = r2(parts.reduce((a, p) => a + n0(p.earned), 0));
    res.json({
      from, to, person_id: d.person_id ?? null,
      uber, bolt, hotel: hotel?.rides ? hotel : null,
      cash_trips: cashRows,
      total: {
        earned, parts,
        tile_net_earnings: tile?.net_earnings ?? null,
        difference: tile?.net_earnings == null ? null : r2(tile.net_earnings - earned),
        /* Only the causes that apply to THIS answer, each measured (the
           review of 2026-12-17: a fixed sentence blamed Bolt's commission
           where Bolt came from trip prices on both sides). */
        why_different: [
          bolt?.source === 'bolt_orders'
            ? 'The Net earnings tile adds Bolt at its trip prices, BEFORE Bolt\'s commission, which Bolt states on every order; this total takes Bolt from those orders.'
            : bolt ? 'Both take Bolt at its trip prices, before a commission Bolt did not report, so Bolt is not the difference.' : null,
          uberAtFares?.days
            ? (uberAtFares.open_days
              ? `The tile values ${countWord(uberAtFares.days, 'Uber day')} that no filed Uber statement covers yet from the trips themselves (AED ${uberAtFares.valued}): the fares, less Uber\'s fee from its payments report on the ${countWord(uberAtFares.open_days, 'day')} of the week still running; this total takes Uber from its statements only.`
              : `The tile values ${countWord(uberAtFares.days, 'Uber day')} that no Uber statement covers yet at the trips\' fares (AED ${uberAtFares.fares}); this total takes Uber from its statements only.`)
            : null,
          beyond.length ? `This total also counts ${countWord(beyond.length, 'account')} (${[...new Set(beyond)].join(', ')}) `
            + 'that the person register files under this driver and the tile does not reach.' : null,
        ].filter(Boolean).join(' '),
        accounts_beyond_tile: beyond.length,
      },
    });
  }));
}

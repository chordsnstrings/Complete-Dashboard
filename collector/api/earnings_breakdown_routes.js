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
   driver_statement_day spreads each week over its seven days, so a calendar
   window that cuts a week carries a share of it. For every Uber week the
   window touches: the statement's net and cash over the days inside the
   window, and the payout rows dated inside it. A whole week closes — net −
   cash ≈ payout; where the payout is higher the rest is tips, Salik and
   Uber's adjustments, which the statement's net leaves out and the payout
   carries, and where it is lower, or the cash exceeded the net, the week
   says that instead (SIB2, wholeWeekWhy below). A cut week does not,
   and says so: its payout is dated in the other window. driver_payout_day
   holds two grains under one key (daily rows, and a weekly row on the days
   no daily row covers): the DAILY rows are summed, as the Bank collection
   tile sums them, and a week Uber reported ONLY as one 7-day figure is taken
   from that figure, once (CAL-M7, below).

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
   reported.

   YANGO, from the bookings' prices, before Yango's commission — the basis the
   Net earnings tile adds them on (CAL-M4, below). */
import { driverScope } from './driver_routes.js';
import { winDays, dubaiSpanSql } from './window.js';
import { UBER_FEE_SQL } from './income_sql.js';

const countWord = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
/* A number from a Bolt order's price block (raw->'order_price'), or NULL. */
const ORDER_NUM = (k) => `(CASE WHEN o.raw->'order_price'->>'${k}' ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (o.raw->'order_price'->>'${k}')::numeric END)`;
/* The portal's quoted price, from raw, as a number or NULL. */
const QUOTE = `(CASE WHEN n.raw->>'price' ~ '^[0-9]+(\\.[0-9]+)?$' THEN (n.raw->>'price')::numeric END)`;

const r2 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const n0 = (v) => (v == null ? 0 : Number(v));

/* WHY A WHOLE UBER WEEK'S PAYOUT DIFFERS FROM NET LESS CASH, BY SIGN
   (FIX-STATUS SIB2, 2026-12-17).
   ─────────────────────────────────────────────────────────────────────────
   Every whole week with a payout was explained the same way: "the payout
   carries tips, Salik and Uber's own adjustments, which the statement's net
   leaves out". Tips and Salik can only RAISE a payout above net less cash, so
   that sentence explains a Left over above zero and nothing else — and it
   was printed under shortfalls as well. Measured on production over the
   whole Monday–Sunday weeks of 2026-09-01..12-13, per person on his Uber
   accounts (driver_statement_day, source <> 'ledger', against the DAILY
   payout rows): 1,237 weeks paid more than net less cash by over AED 1
   (+160,414.48 in all, every one of them carrying tips or Salik); 66 within
   AED 1; 51 paid LESS by over AED 1 (−2,968.66, down to −301.25; 47 of them
   carried tips or Salik, which therefore cannot be the cause); and 6 where
   the cash the driver kept exceeded the week's net, so the driver owed Uber
   the difference. Nothing in the statement or the payout rows names the
   cause of a short week (7 of 7 daily payouts are on record for most of
   them; none of the 51 follows a week the driver ended owing Uber; the
   statement's bank, network_cash and unremitted columns are empty on every
   uber_rest row), so the sentence says the shortfall and that its cause is
   not in what Uber sends, rather than borrowing the positive case's reason.
   Nor does it say anything was "taken off" (review of SIB2): over
   2026-09-07..12-13 the week AFTER a short one was paid on average AED
   197.49 above its net less cash, against 122.42 after every other week,
   and 46 of the 48 short weeks with a following week are followed by one
   paid more than the shortfall — so much of a shortfall looks like pay dated
   into the next week, which one row cannot prove. The sentence names both
   and chooses neither.

   Within AED 1 either way is rounding across seven daily payouts and is said
   as agreement.

   CASH ABOVE NET IS A CLAUSE, NOT A FOURTH SIGN (review of SIB2,
   2026-12-17). The first version ended the sentence there — "what Uber paid
   into the bank is set against that debt here, not against tips" — on the
   premise that such a week's Left over is positive by construction. It is
   not: Uber files the debt as NEGATIVE daily payouts. Of the 6 weeks on
   production (2026-09-01..12-13), 5 have payout rows summing below zero
   (−1.90 to −49.31 for the week), and the Left over is −4.59, −1.06, −0.71,
   +20.74, +21.48 and +31.92: one agrees within AED 1, in two Uber took more
   than the debt, in three less. So the debt is stated first, and the Left
   over is then explained by its own sign like any other week's. */
export function wholeWeekWhy({ net, cash, tips, salik, kept, residual }) {
  const aed = (v) => `AED ${Number(v).toFixed(2)}`;
  if (residual == null) return 'the payout cannot be set against this week\u2019s statement: its net is not filed';
  const owed = net != null && cash != null && Number(cash) > Number(net)
    ? `the driver kept ${aed(cash)} in cash, ${aed(-kept)} more than the week\u2019s net of ${aed(net)}, `
      + `so for this week he owed Uber ${aed(-kept)} rather than Uber owing him; `
    : '';
  if (residual > 1) {
    /* Only what the week carries, each with its currency: "tips (0), Salik
       (4.2)" listed a nought as if it had been paid (2026-12-26). */
    const parts = [['tips', tips], ['Salik', salik]].filter(([, v]) => r2(v)).map(([w, v]) => `${w} (${aed(v)})`);
    const carried = parts.length ? `${parts.join(', ')} and Uber's own adjustments` : "Uber's own adjustments";
    /* With a debt the week's payout rows are often negative, and "the
       payout carries tips" would describe money paid that was not; the
       arithmetic is said instead, with the same three terms behind it. */
    return owed
      ? `${owed}Uber\u2019s payout rows come to ${aed(residual)} more than the net less the cash kept \u2014 `
        + `${carried}, which the statement\u2019s net leaves out`
      : `the payout also carries ${carried}, `
        + 'which the statement\u2019s net leaves out';
  }
  if (residual < -1) {
    return `${owed}Uber paid ${aed(-residual)} less than the statement\u2019s net less the cash kept. Tips and Salik only `
      + 'add to a payout, so they do not explain it, and nothing Uber sends \u2014 statement or payout \u2014 '
      + 'says whether it was taken off or paid in a later week';
  }
  return `${owed}the payout matches the statement\u2019s net less the cash kept, to within AED 1`;
}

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
    /* FROM UBER'S STATEMENTS, NOT FROM driver_day's ROWS (CAL-M3, 2026-12-17).
       ───────────────────────────────────────────────────────────────────
       This read driver_day.stmt_* on the person's UBER accounts only. The
       roll-up lands a person's whole day — every platform's statement with it
       — on ONE account, the day's busiest by booking count (src/rollup.js,
       the owner CTE), and on a day with more Bolt, hotel or Yango bookings
       than Uber ones that account is not an Uber account. Those days' Uber
       net sat in driver_day on a Bolt or hotel row: in the Net earnings tile,
       which sums every account, and missing here. Measured on production for
       November 2026: AED 4,176.23 of Uber statement net over 12 people on
       non-Uber rows (Bolt 1,942.45, hotel 1,971.21, Yango 262.57); one
       driver's Uber read 9,094.24 against 9,679.23 filed, and the lede blamed
       the whole 963.47 gap on Bolt's commission, whose real share was 378.45.

       So the Uber weeks are read from driver_statement_day itself, on the
       Uber accounts (every Uber statement row carries its account id —
       7,230 of 7,230 in November, all in the register), and the owner choice
       cannot move them. `source <> 'ledger'` for the reason the roll-up and
       /api/driver/kpis give: the operator's workbook is reference data. The
       tile beside it still reads driver_day, which is what it is. */
    const weeks = uberIds.length ? await q(`
      WITH days AS (
        SELECT s.day, (s.day - (extract(isodow FROM s.day)::int - 1))::date AS wk,
               sum(s.gross) FILTER (WHERE s.root_priced IS NOT FALSE) g,
               sum(s.fees) FILTER (WHERE s.root_priced IS NOT FALSE) f,
               sum(s.net) FILTER (WHERE s.root_priced IS NOT FALSE) n,
               sum(s.cash) FILTER (WHERE s.root_priced IS NOT FALSE) c,
               sum(s.tips) FILTER (WHERE s.root_priced IS NOT FALSE) tips,
               sum(s.salik) FILTER (WHERE s.root_priced IS NOT FALSE) salik
          FROM driver_statement_day s
         WHERE s.platform = 'uber' AND s.source <> 'ledger'
           AND s.driver_ext_id = ANY($3::text[]) AND s.day BETWEEN $1::date AND $2::date
         GROUP BY s.day),
      /* A WEEK UBER REPORTED ONLY AS ONE 7-DAY FIGURE IS A REPORT (CAL-M7).
         This summed period_days = 1 rows alone, so a week whose pay Uber
         filed only as a 7-day report — period_earnings on the week's rows,
         earnings NULL there so no day-sum counts it twice — read "no payout
         row for this week has arrived", even when the report said AED 0.00
         (one driver's 16–22 November, 7 rows of it on production). Per
         account: its daily rows where it has any in the week; otherwise its
         7-day report for that Monday-to-Sunday, taken ONCE — period_earnings
         repeats on each of the week's rows. */
      pay_acct AS (
        SELECT p.driver_ext_id, (p.day - (extract(isodow FROM p.day)::int - 1))::date AS wk,
               sum(p.earnings) FILTER (WHERE p.period_days = 1) AS daily,
               count(*) FILTER (WHERE p.period_days = 1)::int AS daily_n,
               max(p.period_earnings) FILTER (WHERE p.period_days = 7
                 AND p.period_start = (p.day - (extract(isodow FROM p.day)::int - 1))::date) AS weekly
          FROM driver_payout_day p
         WHERE p.platform = 'uber' AND p.driver_ext_id = ANY($3::text[]) AND p.day BETWEEN $1::date AND $2::date
         GROUP BY 1, 2),
      pay AS (
        SELECT wk, sum(daily) AS paid, sum(daily_n)::int AS paid_days,
               sum(weekly) FILTER (WHERE daily_n = 0) AS paid_weekly
          FROM pay_acct GROUP BY wk),
      /* THE RUNNING WEEK (CAL-M1, kept through CAL-M3). The only Uber filing
         for it is the REST tail still unpaid since the last daily payout
         (root_priced = false) — not the week's net — so the days CTE leaves those
         rows out of every sum and the week is named as running. Review of
         CAL-M1 also named a closed week whose statement sat on another of the
         person's accounts in driver_day; reading driver_statement_day on
         every Uber account of the person (CAL-M3, above) shows that week's
         net, so that case no longer arises here. */
      st AS (
        SELECT (s.day - (extract(isodow FROM s.day)::int - 1))::date AS wk,
               bool_or(s.root_priced = false) AS open
          FROM driver_statement_day s
         WHERE s.platform = 'uber' AND s.source <> 'ledger' AND s.driver_ext_id = ANY($3::text[])
           AND s.day BETWEEN $1::date AND $2::date
         GROUP BY 1),
      wk AS (
        SELECT wk, count(*)::int AS days_in, round(sum(g)::numeric, 2) gross, round(sum(f)::numeric, 2) fees,
               round(sum(n)::numeric, 2) net, round(sum(c)::numeric, 2) cash,
               round(sum(tips)::numeric, 2) tips, round(sum(salik)::numeric, 2) salik
          FROM days GROUP BY wk)
      SELECT to_char(w.wk, 'YYYY-MM-DD') AS week_start, to_char(w.wk + 6, 'YYYY-MM-DD') AS week_end,
             (w.wk >= $1::date AND w.wk + 6 <= $2::date) AS whole,
             /* a week with payout rows and no statement row is still a week
                in the window: its days in the window, not none */
             coalesce(wk.days_in, least(w.wk + 6, $2::date) - greatest(w.wk, $1::date) + 1) AS days_in, wk.gross::float, wk.fees::float, wk.net::float, wk.cash::float, wk.tips::float, wk.salik::float,
             round(pay.paid::numeric, 2)::float AS paid, coalesce(pay.paid_days, 0) AS paid_days,
             round(pay.paid_weekly::numeric, 2)::float AS paid_weekly,
             coalesce(st.open, false) AS open
        FROM (SELECT wk FROM wk UNION SELECT wk FROM pay) w
        LEFT JOIN wk ON wk.wk = w.wk LEFT JOIN pay ON pay.wk = w.wk LEFT JOIN st ON st.wk = w.wk
       ORDER BY w.wk`, [from, to, uberIds]) : [];
    const uw = weeks.filter((w) => w.net != null || w.paid != null || w.paid_weekly != null).map((w) => {
      /* A whole week takes its 7-day report where no daily row covers it; a
         cut week cannot take a share of a figure Uber filed for the whole
         week, and names it instead. */
      const weekly = w.whole && w.paid_weekly != null;
      const paid = weekly ? r2(n0(w.paid) + w.paid_weekly) : w.paid;
      const kept = n0(w.net) - n0(w.cash);
      const residual = paid == null || w.net == null ? null : r2(n0(paid) - kept);
      const { paid_weekly: weeklyReport, ...row } = w;
      return { ...row, paid, paid_basis: paid == null ? null : weekly ? (w.paid_days ? 'daily_and_weekly' : 'weekly') : 'daily',
        /* Whether Uber has itemised the riders' fares and its fee for this
           week: a week filed as the driver's net alone (on production all
           637 statement rows of 14–20 December, gross and fee NULL) cannot
           be added in as nothing. The running week itself is no longer one
           of them here — its REST tail is left out of the sums above and the
           week is named as running (CAL-M1) — but a root-priced week filed
           net-only would be, so the rule stays.
           A week whose net is 0.00 is not one of them (review of
           2026-12-17): Uber files a row for every account every day, and on
           a week of no Uber work it is net 0.00 with gross and fee NULL — 585
           person-weeks over 153 people in November, 12 of them beside weeks
           Uber did itemise. Nothing was earned, so nothing waits to be
           itemised, and naming such a week "filed as the driver's net only
           so far" told the reader money was missing that never existed. Its
           gross stays NULL in the row (the table draws '—'); it is only kept
           out of the list of weeks the caption names. */
        itemised: w.net == null || w.gross != null || Number(w.net) === 0,
        owed_after_cash: w.net == null ? null : r2(kept), residual,
        /* A week with payouts and no statement is the RUNNING week: the only
           figure Uber's REST surface files for it is the tail still unpaid
           since the last daily payout, which is not the week's net and is no
           longer taken as one (src/rollup.js open_tail, CAL-M1). */
        why: w.net == null && w.open
          ? 'Uber has not filed this week\u2019s statement yet: it is still running, and what its payments surface files meanwhile is only what is unpaid since the last daily payout, not the week\u2019s net. Its payouts so far are here'
          : w.net == null && w.whole ? 'no Uber statement for this week has arrived'
          : !w.whole
          ? `only ${w.days_in} of this week\u2019s 7 days ${w.days_in === 1 ? 'is' : 'are'} in these dates: the statement\u2019s share of it is here, `
            + (weeklyReport != null && !w.paid_days
              ? `and Uber reported this week\u2019s pay as one 7-day figure, AED ${weeklyReport.toFixed(2)} for the whole week, which has no share by day`
              : `its payout rows are dated ${w.paid_days ? `here on ${w.paid_days} day${w.paid_days === 1 ? '' : 's'} and ` : ''}outside these dates, with the rest of the week`)
          : paid == null ? 'no payout for this week has arrived \u2014 neither a daily nor a 7-day report'
            : `${weekly && !w.paid_days ? 'Uber reported this week\u2019s pay as one 7-day figure, not day by day; ' : ''}`
              + wholeWeekWhy({ net: w.net, cash: w.cash, tips: w.tips, salik: w.salik, kept, residual }) };
    });
    /* NULL WHEN NO TERM WAS REPORTED (CAL-M7). This summed through n0, so a
       window whose weeks carry no gross — the running week, filed as net
       alone — printed "riders paid AED 0.00, Uber kept AED 0.00" (one
       driver, days=7: his trips that week priced 681.42 with fees 173.39),
       while the table beside it drew the same weeks as '—'. */
    const sum = (arr, k) => {
      const xs = arr.map((x) => x[k]).filter((v) => v != null);
      return xs.length ? r2(xs.reduce((a, v) => a + Number(v), 0)) : null;
    };
    const itemised = uw.filter((w) => w.gross != null && w.fees != null);
    const uber = uberIds.length ? {
      weeks: uw,
      /* Riders paid and Uber's fee over the weeks Uber itemised, and those
         weeks named apart, so the caption never states a part as the whole. */
      gross: sum(uw, 'gross'), fees: sum(uw, 'fees'), net: sum(uw, 'net'), cash: sum(uw, 'cash'),
      tips: sum(uw, 'tips'), salik: sum(uw, 'salik'), paid: sum(uw, 'paid'),
      fee_pct: sum(itemised, 'gross') ? r2((100 * sum(itemised, 'fees')) / sum(itemised, 'gross')) : null,
      unitemised_weeks: uw.filter((w) => !w.itemised).map((w) => ({ week_start: w.week_start, week_end: w.week_end, net: w.net })),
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

    /* ── YANGO (CAL-M4, 2026-12-17) ─────────────────────────────────────────
       There was no Yango part at all. Yango files no statement here, so the
       Net earnings tile (driver_day.money, coalesce(statement net, fares) per
       platform) adds Yango at its bookings' prices — every priced booking,
       a cancellation fee included — and the "corrected total" beside it
       silently dropped the whole platform, then explained the gap with a
       sentence about Bolt. Measured on production for November 2026: one
       driver's tile 19,127.87 against a breakdown of 15,994.87, the 3,133.00
       his Yango fares; fleet-wide AED 7,373.00 over 8 drivers (completed
       bookings 7,337.00, cancellation fees 36.00).

       So Yango is a part, on the basis the tile adds it on and said so:
       the bookings' prices, before Yango's commission. */
    const [yango] = await q(`
      SELECT count(*) FILTER (WHERE n.outcome = 'completed')::int AS rides,
             round(sum(n.price) FILTER (WHERE n.outcome = 'completed' AND n.has_fare)::numeric, 2)::float AS fares,
             /* A booking that did not run carries money only where Yango charged
                a fee: 11 of one driver's November cancellations carry a price of
                0, which is no fee and is not counted as one. */
             count(*) FILTER (WHERE n.outcome IS DISTINCT FROM 'completed' AND n.has_fare AND n.price > 0)::int AS fees_n,
             round(sum(n.price) FILTER (WHERE n.outcome IS DISTINCT FROM 'completed' AND n.has_fare AND n.price > 0)::numeric, 2)::float AS fees
        FROM trip_norm n JOIN trip t ON t.platform = n.platform AND t.external_id = n.external_id
       WHERE n.platform = 'yango' AND t.driver_ext_id = ANY($3::text[]) AND n.local_day BETWEEN $1::date AND $2::date
         AND n.is_booking`, [from, to, ids]);
    const yangoPart = yango && (yango.rides || yango.fees_n) ? {
      ...yango,
      earned: yango.fares == null && yango.fees == null ? null : r2(n0(yango.fares) + n0(yango.fees)),
    } : null;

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
       is named, because its money is in the breakdown and not in the tile. */
    const [tile] = await q(`SELECT round(sum(money)::numeric, 2)::float AS net_earnings
                              FROM driver_day WHERE driver_ext_id = ANY($3::text[]) AND day BETWEEN $1::date AND $2::date`,
    [from, to, keys]);
    /* UBER DAYS NO FILED STATEMENT COVERS ARE IN THE TOTAL (EBD-OPEN,
       2026-12-18). This total took Uber from its statements only, and named
       the days the tile valued from the trips in a sentence. Measured on
       production after 254faa2: one driver's 14–17 December read "by platform
       it is AED 17.70" under a Net earnings tile of 561.50 — the whole running
       week's Uber work (532.50, the fares less Uber's fee) missing from the
       answer the panel exists to give, and the tile beside it right. Since
       UNS every such day — the running week's REST tail and every day before
       Uber's statements begin on 9 February 2026 — is worth the same thing in
       the roll-up: each fare less Uber's own fee on it, from Uber's payments
       report (a trip that report has not reached yet counts at its fare).
       So the Uber part is its statements' net PLUS those days, the basis
       named, and the sentence that explained the gap has no gap to explain.

       "No filed statement" is read on the SAME rows the weeks above read —
       driver_statement_day on the person's Uber accounts, root_priced IS NOT
       FALSE, source <> 'ledger' — so a day is in the statements' net or in
       this sum, never both and never neither. (It read driver_day.stmt_net
       on the tile's match set, which lands a person's whole day on one
       account: a day whose busiest account is one the match set lacks had no
       such row, and its filed Uber net would have been added twice.) Measured
       from the Uber trips, not from driver_day's rows, for the reason above. */
    const [unfiled] = uberIds.length ? await q(`
      SELECT count(DISTINCT n.local_day)::int AS days, count(*)::int AS trips,
             round(sum(n.price)::numeric, 2)::float AS fares,
             round(sum(${UBER_FEE_SQL('t.')})::numeric, 2)::float AS fees,
             round(sum(n.price + coalesce(${UBER_FEE_SQL('t.')}, 0))::numeric, 2)::float AS valued,
             count(*) FILTER (WHERE (${UBER_FEE_SQL('t.')}) IS NULL)::int AS unreported
        FROM trip_norm n
        JOIN trip t ON t.platform = n.platform AND t.external_id = n.external_id
       WHERE n.platform = 'uber' AND n.driver_ext_id = ANY($3::text[]) AND n.local_day BETWEEN $1::date AND $2::date
         AND n.outcome = 'completed' AND n.has_fare
         AND NOT EXISTS (SELECT 1 FROM driver_statement_day s
                          WHERE s.platform = 'uber' AND s.source <> 'ledger' AND s.root_priced IS NOT FALSE
                            AND s.driver_ext_id = ANY($3::text[]) AND s.day = n.local_day)`, [from, to, uberIds]) : [null];
    if (uber && unfiled?.days) uber.unfiled = unfiled;
    const uberEarned = !uber ? null
      : uber.net == null && !unfiled?.days ? null : r2(n0(uber.net) + (unfiled?.days ? n0(unfiled.valued) : 0));
    const uberBasis = !unfiled?.days ? 'after Uber\'s fee (its statements)'
      : `after Uber\'s fee: ${uber.net == null ? '' : 'its statements, and '}`
        + `${countWord(unfiled.days, 'day')} no filed Uber statement covers from the trips, each fare less Uber\'s own fee on it from its payments report`
        + (unfiled.unreported ? ` (${countWord(unfiled.unreported, 'trip')} not in that report yet at ${unfiled.unreported === 1 ? 'its' : 'their'} fare)` : '');
    const beyond = accts.filter((a) => !keys.includes(a.external_id)).map((a) => a.platform);
    const parts = [
      uber ? { platform: 'uber', earned: uberEarned, basis: uberBasis } : null,
      bolt ? { platform: 'bolt', earned: bolt.earned,
        basis: bolt.source === 'bolt_orders' ? 'after Bolt\'s commission (its own orders)' : 'before Bolt\'s commission (not reported)' } : null,
      hotel?.rides ? { platform: 'hotel', earned: hotel.fares, basis: 'the bookings\' prices; no commission reported' } : null,
      yangoPart ? { platform: 'yango', earned: yangoPart.earned, basis: 'the bookings\' prices, before Yango\'s commission (as the tile adds them)' } : null,
    ].filter(Boolean);
    const earned = r2(parts.reduce((a, p) => a + n0(p.earned), 0));
    res.json({
      from, to, person_id: d.person_id ?? null,
      uber, bolt, hotel: hotel?.rides ? hotel : null, yango: yangoPart,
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
          beyond.length ? `This total also counts ${countWord(beyond.length, 'account')} (${[...new Set(beyond)].join(', ')}) `
            + 'that the person register files under this driver and the tile does not reach.' : null,
        ].filter(Boolean).join(' '),
        accounts_beyond_tile: beyond.length,
      },
    });
  }));
}

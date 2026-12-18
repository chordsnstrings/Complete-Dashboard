/* WHERE A DRIVER'S MONEY WENT (api/earnings_breakdown_routes.js; FIX-STATUS EBD).
   ─────────────────────────────────────────────────────────────────────────
   A month shaped like the one the operator asked about on 2026-12-17
   (docs/COVERAGE.md, "THE DRIVER EARNINGS TILES DO NOT ADD UP…"), on a real
   schema through the real route:
     · Uber week by week: a whole week closes (payout − (net − cash) is the
       tips/Salik/adjustments residual); a week the window cuts says so and
       has no payout here; only the DAILY payout rows are summed — the weekly
       row that displaces a Sunday is never added on top;
     · Bolt from Bolt's own orders: price, commission, net, the no-show fee,
       cash rides against in-app, and what Bolt owes the fleet;
     · Bolt bookings that never ran, whose quote raw keeps (FIX-STATUS BQP), are listed as
       that and are not money;
     · the total earned beside the Net earnings tile, and the difference;
     · a driver whose completed Bolt rides are not all in Bolt's feed falls
       back to the trips' prices and says why.
   Synthetic people only. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = (x) => JSON.stringify(x);

const pg = new PGlite();
await applySchema(pg);
const q = (t, p = []) => pg.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine'),('egari','Egari') ON CONFLICT DO NOTHING`);

/* p1 drives Uber and Bolt; p2 has a Bolt ride Bolt's feed never returned. */
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Money One'), (2, 'Test Money Two')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES
  ('uber','mu-1',1,'human:test'), ('bolt','mb-portal',1,'human:test'), ('bolt','mb-uuid',1,'human:test'),
  ('bolt','mb2-portal',2,'human:test')`);

/* ── Uber: 1 Nov 2026 is a Sunday, so the window 1–30 Nov opens on the last
   day of the week 26 Oct–1 Nov (cut) and holds the whole week 2–8 Nov. */
/* The Uber week is read from Uber's statement itself (driver_statement_day,
   CAL-M3); driver_day carries the same day for the Net earnings tile. */
const uday = async (day, { gross, fees, net, cash, tips = null, salik = null }) => {
  await q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed, money, money_source,
                                  stmt_gross, stmt_fees, stmt_net, stmt_cash, stmt_tips, stmt_salik)
           VALUES ('mu-1', $1::date, 'egari', '{uber}', 5, 5, $4, 'statement', $2, $3, $4, $5, $6, $7)`,
  [day, gross, fees, net, cash, tips, salik]);
  await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, gross, fees, net, cash, tips, salik, source, period_days)
           VALUES ('uber', 'egari', 'Test Money One', 'mu-1', $1::date, $2, $3, $4, $5, $6, $7, 'uber_rest', 7)`,
  [day, gross, fees, net, cash, tips, salik]);
};
await uday('2026-11-01', { gross: 70, fees: 17.5, net: 52.5, cash: 10 });
for (const dd of ['02', '03', '04', '05', '06', '07', '08']) {
  await uday(`2026-11-${dd}`, { gross: 140, fees: 35, net: 105, cash: 20, tips: dd === '04' ? 3 : null, salik: 0.5 });
}
/* Payouts at both grains: Mon–Sat daily rows (100 each), and the week's row
   on its Sunday (605), as Uber's feed files them. */
for (const dd of ['02', '03', '04', '05', '06', '07']) {
  await q(`INSERT INTO driver_payout_day (platform, driver_ext_id, day, period_start, period_end, period_days, period_earnings, earnings, fleet_id)
           VALUES ('uber', 'mu-1', $1::date, $1::date, $1::date, 1, 100, 100, 'egari')`, [`2026-11-${dd}`]);
}
await q(`INSERT INTO driver_payout_day (platform, driver_ext_id, day, period_start, period_end, period_days, period_earnings, earnings, fleet_id)
         VALUES ('uber', 'mu-1', '2026-11-08', '2026-11-02', '2026-11-08', 7, 605, NULL, 'egari'),
                ('uber', 'mu-1', '2026-10-31', '2026-10-31', '2026-10-31', 1, 90, 90, 'egari')`);

/* An Uber trip on a day no Uber statement covers (20 Nov): the Net earnings
   tile values that day at its fare, and this total — Uber from its
   statements only — does not, so the difference names it. */
await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, status, price)
         VALUES ('uber', 'ut-20', 'egari', 'U1', 'mu-1', 'Test Money One', '2026-11-20T10:00:00+04:00', 'completed', 40)`);

/* ── Bolt: Bolt's own orders, and the portal's trip rows. ─────────────── */
const order = (ref, status, pay, price, commission, net) => q(
  `INSERT INTO bolt_fi_order (fleet_id, order_reference, created_at, status, driver_uuid, portal_driver_id,
                              ride_price, commission, net_earnings, disposition, raw)
   VALUES ('egari', $1, '2026-11-03T10:00:00+04:00', $2, 'mb-uuid', 'mb-portal', $4, $5, $6, 'enriched', $3::jsonb)`,
  [ref, status, j({ payment_method: pay }), price, commission, net]);
await order('o1', 'finished', 'cash', 100, 25, 75);
/* Bolt's own price block on the cash ride: booking fee 5, cash discount 2,
   toll 4.20 — the driver took 100 + 5 − 2 = 103 (CAL-C4); no toll is added. */
await q(`UPDATE bolt_fi_order SET raw = raw || $1::jsonb WHERE order_reference = 'o1'`,
  [j({ order_price: { ride_price: 100, booking_fee: 5, cash_discount: 2, toll_fee: 4.2 } })]);
await order('o2', 'finished', 'in_app', 200, 50, 150);
await order('o3', 'client_did_not_show', 'in_app', 0, 4, 12);
await order('o4', 'client_cancelled', 'cash', null, null, null);
let n = 0;
/* `quote` is the portal's raw price on a booking that never ran: since
   FIX-STATUS BQP it is kept in raw and the row's price is NULL. */
const btrip = (ext, status, price, { inFeed = true, name = 'Test Money One', quote = null } = {}) => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, status, price, raw)
   VALUES ('bolt', $1, 'egari', 'B1', $2, $6, '2026-11-03T10:00:00+04:00', $3, $4, $5::jsonb)`,
  [`bt${++n}`, ext, status, price, j({ ...(inFeed ? { fleet_integration: { kind: 'test' } } : {}),
    ...(quote != null ? { price: quote, fare_finalised: 0 } : {}) }), name]);
await btrip('mb-portal', 'finished', 100);
await btrip('mb-portal', 'finished', 200);
await btrip('mb-portal', 'client_cancelled', null, { quote: 80 });   // the quote on a booking that never ran: raw only
await q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed, money, money_source, fares)
         VALUES ('mb-portal', '2026-11-03', 'egari', '{bolt}', 3, 2, 380, 'fares', 380)`);
/* p2: Bolt's feed returned ONE of his two finished rides (an order and its
   trip), the other only the portal carries. With orders present, a breakdown
   taken from them alone would drop the 150 ride without a word. */
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('bolt','mb2-uuid',2,'human:test')`);
await q(`INSERT INTO bolt_fi_order (fleet_id, order_reference, created_at, status, driver_uuid, portal_driver_id,
                                    ride_price, commission, net_earnings, disposition, raw)
         VALUES ('egari', 'o21', '2026-11-04T10:00:00+04:00', 'finished', 'mb2-uuid', 'mb2-portal', 50, 12.5, 37.5, 'enriched', $1::jsonb)`,
[j({ payment_method: 'cash' })]);
await btrip('mb2-portal', 'finished', 50, { name: 'Test Money Two' });
await btrip('mb2-portal', 'finished', 150, { inFeed: false, name: 'Test Money Two' });
await btrip('mb2-portal', 'client_did_not_show', 15.6, { inFeed: false, name: 'Test Money Two' });   // a no-show fee Bolt charged

const api = await mountAll(pg, {});
const get = (path) => api.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`);
const r = await get('/api/driver/money-breakdown?person=1&from=2026-11-01&to=2026-11-30');
const b = r.body || {};
check('the breakdown answers for a person and a window', r.status === 200 && b.from === '2026-11-01' && b.to === '2026-11-30', `${r.status} ${j(b).slice(0, 200)}`);

/* Uber */
const [cut, whole] = b.uber?.weeks || [];
check('Uber: two weeks — the one the window cuts, then the whole one', cut?.week_start === '2026-10-26' && cut.whole === false && cut.days_in === 1
  && whole?.week_start === '2026-11-02' && whole.whole === true && whole.days_in === 7, j(b.uber?.weeks));
check('…the cut week carries its day\u2019s share and no payout here, and says why',
  cut?.net === 52.5 && cut.cash === 10 && cut.paid === null && /only 1 of this week\u2019s 7 days/.test(cut.why || ''), j(cut));
check('…the whole week closes: paid 600 = net 735 − cash 140 + a residual of 5 (tips, Salik, adjustments)',
  whole?.net === 735 && whole.cash === 140 && whole.paid === 600 && whole.residual === 5 && /tips/.test(whole.why || ''), j(whole));
check('…only the DAILY payout rows are summed: the weekly row on the Sunday is not added on top', b.uber?.paid === 600
  && whole?.paid_days === 6, j({ paid: b.uber?.paid, paid_days: whole?.paid_days }));
check('…Uber\u2019s fee is a quarter', b.uber?.fee_pct === 25 && b.uber.whole_weeks === 1 && b.uber.cut_weeks === 1, j(b.uber));

/* Bolt */
const o = b.bolt || {};
check('Bolt from Bolt\u2019s own orders: 2 rides, riders paid 300, commission 75 (25%), his share 225',
  o.source === 'bolt_orders' && o.rides === 2 && o.price === 300 && o.commission === 75 && o.commission_pct === 25 && o.net === 225, j(o));
check('…plus the no-show fee: his Bolt earnings 237', o.fees?.net === 12 && o.earned === 237, j(o));
check('…cash ride: the driver kept Bolt\u2019s own cash figure, 100 + booking fee 5 − cash discount 2 = 103 (no toll); Bolt takes 25 from the fleet\u2019s balance; in-app share 162; Bolt owes the fleet 137',
  o.cash?.kept === 103 && o.cash.booking_fee === 5 && o.cash.cash_discount === 2 && o.cash.commission_owed === 25
  && o.in_app?.net === 162 && o.owed_to_fleet === 137, j(o));
check('…the booking that never ran is listed with its quote, as left out — not money', o.quoted_not_run?.bookings === 1
  && o.quoted_not_run.amount === 80 && o.quoted_not_run.counted === false, j(o.quoted_not_run));

/* Total */
/* EBD-OPEN (2026-12-18): the Uber day no filed statement covers (20 Nov,
   40) is IN the total, valued as the tile values it, not left to a sentence. */
check('the total earned is Uber\u2019s net, the day no statement covers, and Bolt from its orders: 787.5 + 40 + 237 = 1,064.5',
  b.total?.earned === 1064.5, j(b.total));
const uPart = (b.total?.parts || []).find((p) => p.platform === 'uber');
check('…Uber\u2019s part is its statements plus that day, and its basis names the day and the trip not in Uber\u2019s payments report yet',
  uPart?.earned === 827.5 && /its statements, and 1 day no filed Uber statement covers from the trips, each fare less Uber.s own fee on it from its payments report \(1 trip not in that report yet at its fare\)/.test(uPart.basis || '')
  && b.uber?.unfiled?.days === 1 && b.uber.unfiled.valued === 40 && b.uber.unfiled.unreported === 1, j({ uPart, unfiled: b.uber?.unfiled }));
check('…beside the Net earnings tile, and why they differ — the commission, no longer any quote', b.total?.tile_net_earnings != null
  && b.total.difference === Math.round((b.total.tile_net_earnings - b.total.earned) * 100) / 100
  && /BEFORE Bolt/.test(b.total.why_different || '') && !/quoted/.test(b.total.why_different || ''), j(b.total));
/* …and since the total now holds that day, the difference no longer has an
   Uber sentence to give (it named the day the total left out). */
check('…the difference is no longer blamed on an Uber day the total left out',
  !/Uber day|statements only/.test(b.total?.why_different || ''), b.total?.why_different);
check('…an account the register files under the driver that the tile\u2019s match set does not reach is named, not silently added',
  b.total?.accounts_beyond_tile === 0 || /that the person register files under this driver/.test(b.total?.why_different || ''), j(b.total));

/* Fallback */
const r2 = await get('/api/driver/money-breakdown?person=2&from=2026-11-01&to=2026-11-30');
check('a completed Bolt ride missing from Bolt\u2019s feed: Bolt is the trips\u2019 prices, before a commission nobody reported, and says why',
  r2.status === 200 && r2.body.bolt?.source === 'trip_prices' && /not in Bolt/.test(r2.body.bolt.why || ''), j(r2.body?.bolt));
check('…and the difference is not blamed on Bolt\u2019s commission: both sides take Bolt at trip prices',
  /Bolt is not the difference/.test(r2.body.total?.why_different || '') && !/own orders|those orders|BEFORE/.test(r2.body.total?.why_different || ''),
  r2.body.total?.why_different);
check('…and the no-show fee Bolt charged counts with them: 50 + 150 + 15.60',
  r2.body.bolt?.earned === 215.6 && r2.body.bolt.fees?.n === 1 && r2.body.bolt.fees.charged === 15.6, j(r2.body?.bolt));
check('an unknown person is a 404', (await get('/api/driver/money-breakdown?person=999&from=2026-11-01&to=2026-11-30')).status === 404);

/* THE RUNNING WEEK (CAL-M1). Uber's REST surface files only the tail since
   the last daily payout for it (root_priced = false), so driver_day values
   the day from its trips: fare + Uber's fee from the payments report. The
   breakdown names that basis and the amount the tile took, and says the
   week's statement is not filed yet beside the payouts so far. */
await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, net, period_days, source, root_priced)
         VALUES ('uber', 'egari', 'Test Money One', 'mu-1', '2026-12-15', 5, 7, 'uber_rest', false)`);
await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, status, price, raw)
         VALUES ('uber', 'ut-dec', 'egari', 'U1', 'mu-1', 'Test Money One', '2026-12-15T10:00:00+04:00', 'completed', 80,
                 '{"uber_payments": {"fare": 80, "service_fee": -20}}'::jsonb)`);
await q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed, money, money_source, money_period_days)
         VALUES ('mu-1', '2026-12-15', 'egari', '{uber}', 1, 1, 60, 'fares', 1)`);
await q(`INSERT INTO driver_payout_day (platform, driver_ext_id, day, period_start, period_end, period_days, period_earnings, earnings, fleet_id)
         VALUES ('uber', 'mu-1', '2026-12-15', '2026-12-15', '2026-12-15', 1, 45, 45, 'egari')`);
const r3 = await get('/api/driver/money-breakdown?person=1&from=2026-12-14&to=2026-12-20');
check('the running week is valued from its trips on both sides: the breakdown\u2019s Uber part is 60 (80 less the fee 20), the same as the tile',
  r3.body?.total?.earned === 60 && r3.body.total.tile_net_earnings === 60 && r3.body.total.difference === 0
  && /^after Uber.s fee: 1 day no filed Uber statement covers from the trips/.test(r3.body.total.parts?.[0]?.basis || '')
  && r3.body.uber?.unfiled?.fares === 80 && r3.body.uber.unfiled.fees === -20, j(r3.body?.total));
const runWk = (r3.body?.uber?.weeks || [])[0];
check('…and the week shows its payouts so far beside a statement that is not filed yet, not the tail as its net',
  runWk && runWk.net == null && runWk.paid === 45 && /has not filed this week.s statement yet/.test(runWk.why || ''), j(runWk));

/* …AND A CLOSED WEEK IS NOT "STILL RUNNING" (independent review of
   CAL-M1). Measured on production: one account's four closed weeks carry
   payouts and no stmt_net on its Uber driver_day rows, because the person's
   days sit on his hotel account (the busier one) and the filed statement
   with them. The Uber weeks are read from driver_statement_day itself
   (CAL-M3), so such a week shows the net Uber filed; and a closed week with
   payouts and no statement at all is listed, saying none arrived. */
await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, net, period_days, source, root_priced)
         VALUES ('uber', 'egari', 'Test Money One', 'mu-1', '2026-11-24', 40, 7, 'uber_rest', true)`);
await q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed, money, money_source, money_period_days)
         VALUES ('mu-1', '2026-11-24', 'egari', '{uber}', 1, 1, NULL, 'none', NULL),
                ('mu-1', '2026-12-01', 'egari', '{uber}', 1, 1, NULL, 'none', NULL)`);
await q(`INSERT INTO driver_payout_day (platform, driver_ext_id, day, period_start, period_end, period_days, period_earnings, earnings, fleet_id)
         VALUES ('uber', 'mu-1', '2026-11-24', '2026-11-24', '2026-11-24', 1, 30, 30, 'egari'),
                ('uber', 'mu-1', '2026-12-01', '2026-12-01', '2026-12-01', 1, 25, 25, 'egari')`);
/* A trip on 24 Nov, a day Uber FILED (net 40) whose driver_day row on the
   match set carries no stmt_net (the person's day sits on another account):
   it is in the statement's net, so it must not be added again from the
   trips. Reading "no filed statement" off driver_day.stmt_net counted it
   twice (EBD-OPEN). */
await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, status, price, raw)
         VALUES ('uber', 'ut-24', 'egari', 'U1', 'mu-1', 'Test Money One', '2026-11-24T10:00:00+04:00', 'completed', 52,
                 '{"uber_payments": {"fare": 52, "service_fee": -13}}'::jsonb)`);
const r4 = await get('/api/driver/money-breakdown?person=1&from=2026-11-23&to=2026-12-06');
check('a trip on a day Uber filed is in the statement\u2019s net only, not added again from the trips',
  r4.body?.total?.parts?.[0]?.earned === 40 && r4.body.uber?.unfiled == null, j({ parts: r4.body?.total?.parts, unfiled: r4.body?.uber?.unfiled }));
const [filedWk, bareWk] = r4.body?.uber?.weeks || [];
check('a closed week Uber filed, whose days sit on another account, shows the net Uber filed — not that it is still running',
  filedWk?.net === 40 && filedWk?.paid === 30 && !/still running/.test(filedWk?.why || ''), j(filedWk));
check('…and a closed week with no statement at all says none arrived', bareWk?.net == null
  && /no Uber statement for this week has arrived/.test(bareWk?.why || ''), j(bareWk));

await api.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

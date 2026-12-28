/* THE RUNNING WEEK'S REST TAIL, AT EVERY DIRECT READER (2026-12-17, CAL-M1b)
   ─────────────────────────────────────────────────────────────────────────
   CAL-M1 stored which Uber surface priced each statement row
   (driver_statement_day.root_priced): a period priced from REST net_fare
   alone is the RUNNING payment period, and since every Uber driver here is
   paid daily its net is only what is unpaid since the last daily payout —
   not the week. driver_day stopped taking it; every reader that queried
   driver_statement_day directly did not. Measured on production 2026-12-17
   for 14–17 Dec: /api/revenue accounted 30,618.83 against /api/kpis
   118,751.60 on the same rows; /api/day for the 15th 6,846.95 against a
   closed weekday's ~41,000; the people ledger 30,827.73. And the merge of
   CAL-M1 with CAL-R3 left /api/compare/period subtracting a tail driver_day no
   longer holds while adding the derived money on top of the trips it does.

   One synthetic driver, shaped like production: two closed weeks Uber filed
   from its your_earnings root (net 75 a day on 100 of fares, tips 2, cash
   10), then the running week from REST net_fare alone — a tail of 60 net,
   5 tips, 30 cash, 4 Salik since the last daily payout — with three days
   driven so far at 100 of fare and Uber's fee of 25 each, and one cash ride
   of 40 (fee 10) today. The week's money so far is 255 on either basis
   (340 of fares at the 75% commission measured on the closed weeks; each
   trip's fare less its own fee), and the tail spread over those three days is
   60 × 3/7 = 25.71.

   Each check was run with its fix reverted and seen to fail; the revert
   proofs are in FIX-STATUS CAL-M1b. Synthetic names, ids and amounts only. */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { refreshRollups } from '../src/rollup.js';
import { fillOpenDays, heldFill, nameDerived } from '../api/statement_fill_sql.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const near = (a, b, tol = 0.02) => a != null && Math.abs(Number(a) - b) <= tol;

const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);

const shift = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/* The fill decides "open" against the real Dubai day, so the fixture is
   built around it. */
const TODAY = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const W0 = shift(TODAY, -2);            // the running week began two days ago
const WEND = shift(W0, 6);              // …and runs four days past today
const C2 = [shift(W0, -7), shift(W0, -1)];
const C1 = [shift(W0, -14), shift(W0, -8)];
const ID = 'u-ow1', NAME = 'Open Week Alpha';

let seq = 0;
const trip = (day, { price = 100, fee = -25, pay = 'cashless' } = {}) => q(
  `INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at,
                     ended_at, status, distance_km, price, currency, payment_type, raw)
   VALUES ('uber','ecosine',$1,$2,$3,'OW1',$4::timestamptz,$4::timestamptz + interval '20 minutes',
           'completed',10,$5,'AED',$6,$7::jsonb)`,
  [`ow-t${++seq}`, ID, NAME, `${day}T10:00:00+04:00`, price, pay,
    JSON.stringify({ uber_payments: { fare: price, service_fee: fee } })]);
const comp = (ps, pe, cat, amt, parent = null) => q(
  `INSERT INTO driver_earnings_component (platform, driver_ext_id, period_start, period_end, category,
     amount, driver_name, fleet_id, parent) VALUES ('uber',$1,$2,$3,$4,$5,$6,'ecosine',$7)`,
  [ID, ps, pe, cat, amt, NAME, parent]);
const perf = (day, earnings) => q(
  `INSERT INTO driver_performance (platform, fleet_id, driver_ext_id, driver_name, period_start,
     period_end, trips, earnings) VALUES ('uber','ecosine',$1,$2,$3,$3,1,$4)`, [ID, NAME, day, earnings]);

/* Two CLOSED weeks from Uber's root: your_earnings 539 less tip 14 = net 525
   (75 a day), fare 700, fee 175, cash 70. */
for (const [a, b] of [C1, C2]) {
  await comp(a, b, 'your_earnings', 539);
  await comp(a, b, 'tip', 14, 'your_earnings');
  await comp(a, b, 'fare', 700, 'your_earnings');
  await comp(a, b, 'service_fee', -175, 'your_earnings');
  await comp(a, b, 'cash_collected', -70, 'your_earnings');
  for (let d = a; d <= b; d = shift(d, 1)) { await trip(d); await perf(d, 65); }
}
/* The RUNNING week, REST only: the tail since the last daily payout. */
await comp(W0, WEND, 'net_fare', 60, 'earnings');
await comp(W0, WEND, 'tip', 5, 'earnings');
await comp(W0, WEND, 'cash_collected', -30, 'earnings');
await comp(W0, WEND, 'toll', 4, 'earnings');
for (let d = W0; d <= TODAY; d = shift(d, 1)) { await trip(d); await perf(d, 60); }
/* One cash booking on the open week, so the driver is on the cash-holders list. */
await trip(TODAY, { price: 40, fee: -10, pay: 'cash' });

await refreshRollups({ db });

const [rp] = await q(`SELECT bool_and(root_priced = false) AS tail, count(*)::int n FROM driver_statement_day
                       WHERE day BETWEEN $1 AND $2`, [W0, WEND]);
check('fixture: the running week is seven REST-only (root_priced = false) rows', rp.tail === true && rp.n === 7,
  JSON.stringify(rp));

const { get: raw, server } = await mountAll(db);
const get = async (p) => {
  const r = await raw(p);
  if (r.status !== 200 || !r.body) { fail++; console.log(`  ✗ ${p} answered ${r.status}: ${JSON.stringify(r.body || r.raw).slice(0, 300)}`); return {}; }
  return r.body;
};
const OPEN = `from=${W0}&to=${TODAY}`;
const CLOSED = `from=${C2[0]}&to=${C2[1]}`;
const TAIL3 = +(60 * 3 / 7).toFixed(2);

/* ── (a) fleet money: the same fill /api/kpis runs ───────────────────────── */
console.log('(a) fleet money takes the open-period fill');
const K = await get(`/api/kpis?${OPEN}`);
check('/api/kpis (unchanged): 340 of fares × 75% = 255', near(K.accounted, 255), String(K.accounted));
const R = await get(`/api/revenue?${OPEN}`);
check('/api/revenue accounts the running week as /api/kpis does (255), not the tail (25.71)',
  near(R.totals?.accounted, K.accounted), `revenue ${R.totals?.accounted} vs kpis ${K.accounted}`);
check('…names the derived part, and leaves no remainder under "statements"',
  near(R.totals?.accounted_derived, 255) && R.totals?.accounted_statements == null,
  `${R.totals?.accounted_derived} / ${R.totals?.accounted_statements}`);
const ru = (R.platforms || []).find((r) => r.platform === 'uber') || {};
check('…and on the Uber row: open_week_derived 255 over 3 days, replacing the tail',
  near(ru.open_week_derived, 255) && ru.open_week_days === 3 && near(ru.open_week_replaced, TAIL3),
  JSON.stringify({ d: ru.open_week_derived, n: ru.open_week_days, r: ru.open_week_replaced }));
check('…whose basis note says the week has not closed', /has not closed/.test(ru.basis_note || ''), ru.basis_note);
check('the tail\u2019s cash and tips are not the week\u2019s: statement cash and tips are absent, not 12.86 / 2.14',
  R.totals?.statement_cash == null && R.totals?.tips == null,
  `${R.totals?.statement_cash} / ${R.totals?.tips}`);
check('…and the response names the running week with its true reason',
  R.running_week?.[0]?.from === W0 && /has not filed a statement for this week/.test(R.running_week?.[0]?.why || ''),
  JSON.stringify(R.running_week));
const RC = await get(`/api/revenue?${CLOSED}`);
check('a CLOSED week does not move: accounted 525, cash 70, tips 14, nothing derived',
  near(RC.totals?.accounted, 525) && near(RC.totals?.statement_cash, 70) && near(RC.totals?.tips, 14)
    && RC.totals?.accounted_derived == null && (RC.running_week || []).length === 0,
  JSON.stringify({ a: RC.totals?.accounted, c: RC.totals?.statement_cash, t: RC.totals?.tips }));

const D = await get(`/api/day?day=${shift(W0, 1)}`);
check('/api/day on a running-week day is the day\u2019s fares at the measured commission (75), not 60/7',
  near(D.headline?.accounted, 75) && near(D.headline?.accounted_derived, 75),
  `${D.headline?.accounted} / ${D.headline?.accounted_derived}`);
/* THE PARTS NAME THE WHOLE on the pages that read /api/day and /api/revenue
   (CAL-M1b review). Both endpoints now move the running week's derived money
   out of accounted_statements into accounted_derived, and no page read it:
   the Today band (both shells), the day page and the revenue page printed
   parts that no longer added up to the figure above them — 15 Dec 2026 on
   production, 27,252.86 of 29,935.51 unnamed. Run through the Today band's
   own builder, from the field mapping todayLive uses. */
{
  const todaySrc = readFileSync(new URL('../api/public/today.js', import.meta.url), 'utf8');
  const { moneyHalves, wiredNote } = await import('../api/public/today.js');
  const h = D.headline || {};
  const num = (v) => (v == null ? null : Number(v));
  const t = { money: num(h.accounted), moneyFares: num(h.accounted_fares),
    moneyStatements: num(h.accounted_statements), moneyDerived: num(h.accounted_derived),
    moneyPayouts: num(h.accounted_payouts), moneyWired: num(h.reported_payouts) ?? 60,
    moneyWiredPlatforms: ['uber'] };
  const halves = moneyHalves(t);
  const parts = (halves.match(/[\d,]+\.\d\d/g) || []).map((x) => Number(x.replace(/,/g, '')));
  check('the Today band reads accounted_derived off /api/day…', /moneyDerived: num\(h\.accounted_derived\)/.test(todaySrc));
  check('…and its halves add up to the tile on a running-week day (75), naming the part not filed',
    near(parts.reduce((a, b) => a + b, 0), Number(h.accounted)) && /week not filed yet/.test(halves),
    `${JSON.stringify(halves)} vs ${h.accounted}`);
  check('…and what Uber wired is still said not to be added, on the derived basis',
    /worked out from the day\u2019s own fares already counts the same trips/.test(wiredNote(t) || ''),
    String(wiredNote(t)));
  const daySrc = readFileSync(new URL('../api/public/day.js', import.meta.url), 'utf8');
  const revSrc = readFileSync(new URL('../api/public/revenue.js', import.meta.url), 'utf8');
  /* The day page left it on 2026-12-28 (TERMS): one Net Revenue, the Income
     Statement's, and no parts of a mixture to name. */
  check('the day page has no accounted parts to name: it reads Net Revenue', !/h\.accounted/.test(daySrc.replace(/\/\*[^]*?\*\//g, '')) && /\/api\/finance\/income-statement/.test(daySrc));
  /* The phone left it the same day (Stage 6): its screens read Net Revenue from
     the Income Statement and have no accounted parts to name. */
  const phoneSrc = readFileSync(new URL('../api/public/m/screens.js', import.meta.url), 'utf8').replace(/\/\*[^]*?\*\//g, '');
  check('the phone has no accounted parts to name: it reads Net Revenue', !/k\.accounted/.test(phoneSrc) && /\/api\/finance\/income-statement/.test(phoneSrc));
  /* The Revenue page left the mixed basis on 2026-12-25: it reads Net Revenue
     from the Income Statement, so it has no accounted parts to name. */
  check('the revenue page has no accounted parts to name: it reads Net Revenue', !/accounted/.test(revSrc.replace(/\/\*[^]*?\*\//g, '')) && /\/api\/finance\/income-statement/.test(revSrc));
  /* "Uber's money, six ways" drew the filled statement_net as "Statement net"
     beside gross, fees and cash that leave the running week out. Its
     successor takes the open week's money back out and names it apart. */
  check('…and its Uber statement panel leaves the open week out of the net and names it apart',
    /r2\(n\(f\.statement_net\) - open\)/.test(revSrc) && /open = n\(f\.open_week_derived\)/.test(revSrc)
      && /not filed yet and is not in these lines/.test(revSrc));
}
const DC = await get(`/api/day?day=${shift(C2[0], 2)}`);
check('…and a closed day keeps Uber\u2019s statement (75), nothing derived',
  near(DC.headline?.accounted, 75) && DC.headline?.accounted_derived == null, String(DC.headline?.accounted));

const T = await get(`/api/trend/monthly`);
const tDerived = (T.months || []).reduce((a, m) => a + (Number(m.accounted_derived) || 0), 0);
check('/api/trend/monthly moves the running week onto the fill in the month(s) it falls in (255)',
  near(tDerived, 255), String(tDerived));

/* ── (b) person money: the running week from the person's own trips ──────── */
console.log('(b) person money values the running week from the trips');
const E = await get(`/api/economics/drivers?${OPEN}&basis=mixed`);
const er = (E.rows || []).find((r) => (r.ids || [r.driver_ext_id]).includes(ID)) || {};
check('the people ledger: his trips\u2019 fare less fee, 3 × 75 + 30 = 255, not the tail 25.71',
  near(er.money, 255) && near(er.open_week_from_trips, 255), JSON.stringify({ m: er.money, o: er.open_week_from_trips }));
check('…and says why no statement stands for those days', /has not filed a statement for this week/.test(E.totals?.open_week_why || ''),
  String(E.totals?.open_week_why));
const EC = await get(`/api/economics/drivers?${CLOSED}&basis=mixed`);
const ec = (EC.rows || []).find((r) => (r.ids || [r.driver_ext_id]).includes(ID)) || {};
check('…a closed week does not move (525, nothing from trips)', near(ec.money, 525) && ec.open_week_from_trips == null,
  JSON.stringify({ m: ec.money, o: ec.open_week_from_trips }));

const DK = await get(`/api/driver/kpis?id=${ID}&${OPEN}`);
check('the driver\u2019s Money in tile: 255 from his trips, as his Activity tab (driver_day) has it',
  near(DK.accounted, 255) && near(DK.open_week_from_trips, 255), `${DK.accounted} / ${DK.open_week_from_trips}`);
const [dd] = await q(`SELECT round(sum(money)::numeric,2) m FROM driver_day WHERE driver_ext_id = $1 AND day BETWEEN $2 AND $3`, [ID, W0, TODAY]);
check('…which is driver_day\u2019s own figure for the same days (fare + fee on every booking)',
  near(DK.accounted, Number(dd.m)), `kpis ${DK.accounted} vs driver_day ${dd.m}`);

/* ── (c) no fill: the tail is left out and the week named ───────────────── */
console.log('(c) cash, tips and per-day statement lines leave the tail out and say so');
const DE = await get(`/api/driver/earnings?id=${ID}&${OPEN}`);
check('/api/driver/earnings: no statement net, cash or tips for the running week (not 25.71 / 12.86 / 2.14)',
  DE.fare == null && DE.statement_cash == null && DE.tips == null && DE.statement_days === 0,
  JSON.stringify({ f: DE.fare, c: DE.statement_cash, t: DE.tips, d: DE.statement_days }));
check('…and names the three days with the reason', DE.running_week?.days === 3
  && /has not filed a statement for this week/.test(DE.running_week?.why || ''), JSON.stringify(DE.running_week));
const DEC = await get(`/api/driver/earnings?id=${ID}&${CLOSED}`);
check('…a closed week does not move: net 525, cash 70, tips 14', near(DEC.fare, 525) && near(DEC.statement_cash, 70)
  && near(DEC.tips, 14) && DEC.running_week == null, JSON.stringify({ f: DEC.fare, c: DEC.statement_cash, t: DEC.tips }));

const TP = await get(`/api/earnings/tips?${OPEN}`);
check('/api/earnings/tips: the running week is not a tip rate (fleet tips absent, not 2.14)',
  TP.totals?.tips == null && TP.totals?.running_week?.[0]?.days === 3, JSON.stringify(TP.totals));
/* The Overview's Tips tile on such a window led with "no tip data collected
   yet" before naming the running week — the tips WERE collected and are left
   out on purpose (CAL-M1b review). */
check('…and the Finance page’s tips table does not call the running week "not collected" (finance.js since 2026-12-25)',
  /running_week \|\| \[\]\)\.length \? 'Uber has filed no weekly statement inside these dates yet/
    .test(readFileSync(new URL('../api/public/finance.js', import.meta.url), 'utf8')));

const CE = await get(`/api/settlement/cash-exposure?${OPEN}`);
const cr = (CE.drivers || []).find((r) => r.driver_ext_id === ID) || {};
check('cash in hand: no statement cash from the tail (not 12.86), and the week named',
  cr.statement_cash == null && CE.running_week?.[0]?.from === W0, JSON.stringify({ c: cr.statement_cash, w: CE.running_week }));

/* …and the cash page says so (CAL-M1b review; rebuilt 2026-12-25). Its answer
   is /api/money/cash-held now: the platform's own figure leaves the running
   week out, and the page names that week and why, in place of a dash that was
   once put down to "no payout statement covers this window". REVERSION TRIED:
   the running-week cell dropped from settlement.js, 1 fails. */
{
  const H = await get(`/api/money/cash-held?${OPEN}`);
  const hr = (H.people || []).find((r) => r.name === cr.driver_name || r.name === cr.name) || (H.people || [])[0] || {};
  check('cash held: no platform figure from the running week, and the week named', hr.statement_cash == null
    && H.running_week?.[0]?.from === W0 && /has not filed a statement for this week/.test(H.running_week[0].why || ''), JSON.stringify({ c: hr.statement_cash, w: H.running_week }));
  const setSrc = readFileSync(new URL('../api/public/settlement.js', import.meta.url), 'utf8');
  check('…and the page prints that week with the reason, not a bare dash',
    /label: 'Platform’s own figure, this week'/.test(setSrc) && /running\[0\]\.why/.test(setSrc) && /none: 'Not filed yet'/.test(setSrc));
}

const [tr] = await q(`SELECT external_id FROM trip WHERE driver_ext_id = $1 AND requested_at::date = $2::date LIMIT 1`, [ID, shift(W0, 1)]);
const TR = await get(`/api/trip?platform=uber&id=${tr?.external_id}`);
check('/api/trip on a running-week day: no "net fare that day" from the tail, reason week_running',
  TR.statement_day == null && TR.statement_absent === 'week_running' && /has not filed a statement for this week/.test(TR.statement_absent_why || ''),
  JSON.stringify({ s: TR.statement_day, a: TR.statement_absent }));

const month = W0.slice(0, 7);
const RCN = await get(`/api/reconcile?month=${month}`);
const rday = (RCN.rows || []).find((r) => r.d === shift(W0, 1)) || {};
check('/api/reconcile: a running-week day sets no tail against the bank (no on-trip net), and says why',
  rday.ontrip_net == null && rday.running_days === 1 && /has not filed a statement for this week/.test(rday.running_why || ''),
  JSON.stringify({ n: rday.ontrip_net, r: rday.running_days }));

/* …and the month that holds the running week says so in its delta pill
   (CAL-M1b review). The current month is period_cut, whose sentence said one
   side is "a weekly report spread evenly across its days" — true of the
   tail before CAL-M1b, false once the endpoint leaves it out. */
{
  const { statusOf } = await import('../api/public/reconcile.js');
  const RCM = await get('/api/reconcile');
  const mr = (RCM.rows || []).find((r) => r.m === month) || {};
  const st = statusOf({ ...mr, delta: mr.delta ?? 10, delta_pct: mr.delta_pct ?? 1, period_cut: true });
  check('/api/reconcile month row carries the running week (running_days, running_why)',
    mr.running_days > 0 && /has not filed a statement for this week/.test(mr.running_why || ''),
    JSON.stringify({ r: mr.running_days, w: mr.running_why }));
  check('…and its status says the week is left out and not compared, not that it is an average',
    /an Uber week is not filed yet/.test(st.word) && /left out of both sides and are not compared/.test(st.why) && !/average/.test(st.why), JSON.stringify(st));
  const plain = statusOf({ delta: 10, delta_pct: 1, period_cut: true, running_days: 0 });
  check('…while an open period with no running week keeps its own sentence', /average and not a measurement/.test(plain.why), JSON.stringify(plain));
}

/* Over the closed week AND the running one, so the person has a row. */
const LC = await get(`/api/ledger/cash-position?from=${C2[0]}&to=${TODAY}`);
const lp = (LC.people || []).find((r) => r.driver_ext_id === ID) || {};
check('/api/ledger/cash-position: the person earned the closed week\u2019s 525 and held its 70, not + the tail\u2019s 25.71 / 12.86',
  near(lp.earned_net, 525) && near(lp.cash_sum, 70) && lp.days_worked === 7 && LC.running_week?.[0]?.from === W0,
  JSON.stringify({ n: lp.earned_net, c: lp.cash_sum, d: lp.days_worked, w: LC.running_week }));

/* The tip-rate insight's own SQL, run as written (src/insights.js tipSignal). */
const insightsSrc = readFileSync(new URL('../src/insights.js', import.meta.url), 'utf8');
const tipSql = insightsSrc.slice(insightsSrc.indexOf('`WITH t AS (', insightsSrc.indexOf('async function tipSignal')) + 1,
  insightsSrc.indexOf('LIMIT 40`', insightsSrc.indexOf('async function tipSignal')) + 'LIMIT 40'.length);
const weeks = await q(tipSql);
check('the low-tip insight still ranks a week Uber filed (the closed weeks, 525 of fare)',
  weeks.some((w) => w.driver_ext_id === ID), JSON.stringify(weeks.map((w) => w.driver_ext_id)));
/* The threshold is fare > 200; put a big tail on a second driver so the
   running week WOULD rank if it were read. */
await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, net, tips, source, period_days, root_priced)
         VALUES ('uber','ecosine','Open Week Beta','u-ow2',$1,700,0,'uber_rest',7,false)`, [TODAY]);
const weeks2 = await q(tipSql);
check('…even a running-week tail large enough to rank (700 of fare, no tips) is not ranked',
  !weeks2.some((w) => w.driver_ext_id === 'u-ow2'), JSON.stringify(weeks2.map((w) => w.driver_ext_id)));
await q(`DELETE FROM driver_statement_day WHERE driver_ext_id = 'u-ow2'`);

/* ── compare/period: the fill only over what driver_day holds ───────────── */
console.log('compare/period after CAL-M1');
const CP = await get(`/api/compare/period?${OPEN}`);
check('the running week is driver_day\u2019s own trip money (255), not trips + derived − tail (484.29)',
  near(CP.now?.money, 255) && CP.now?.open_week_delta == null && CP.now?.open_week_trip_days === 3,
  JSON.stringify({ m: CP.now?.money, d: CP.now?.open_week_delta, t: CP.now?.open_week_trip_days }));
check('…against the three closed days before it at 75 (225): +13.3%, not a doubling',
  near(CP.before?.money, 225) && CP.change_pct?.money === 13.3, `${CP.before?.money} → ${CP.change_pct?.money}%`);
/* The Overview has no money tile with a change on this basis any more
   (2026-12-25): Net Revenue there is the Income Statement's, uncompared, and
   the changes it prints are bookings and fares. So it has no basis to name. */
const ovSrc = readFileSync(new URL('../api/public/overview.js', import.meta.url), 'utf8');
check('…and the Overview prints no change on that money', !/dl\('money'\)|change_pct\??\.money/.test(ovSrc));

/* ── the arithmetic, without a database ─────────────────────────────────── */
console.log('the fill module');
const periods = new Map([['uber', { platform: 'uber', open_start: '2026-12-14', open_end: '2026-12-20' }]]);
const noRate = fillOpenDays({ periods, rates: new Map(), openDays: [
  { platform: 'uber', d: '2026-12-15', statement_net: 8.57, tail_net: 8.57, gross: 100 },
  { platform: 'uber', d: '2026-12-16', statement_net: 3, tail_net: null, gross: 100 }] });
check('with no measurable commission the tail is still taken out (−8.57), a filed day stands',
  noRate.delta === -8.57 && noRate.applied === 1 && noRate.byDay.get('uber\u00002026-12-15')?.now == null
    && !noRate.byDay.has('uber\u00002026-12-16'), JSON.stringify({ d: noRate.delta, n: noRate.applied }));
const withRate = fillOpenDays({ periods, rates: new Map([['uber', 0.75]]), openDays: [
  { platform: 'uber', d: '2026-12-15', statement_net: 8.57, tail_net: 8.57, gross: 100 },
  { platform: 'uber', d: '2026-12-16', statement_net: 10, tail_net: null, gross: 100 }] });
const h = heldFill({ fill: withRate });
check('heldFill moves driver_day only on the day whose statement it holds (65 = 75 − 10), not the tail day',
  h.delta === 65 && h.days === 1 && h.tailDays === 1, JSON.stringify(h));
const inc = nameDerived({ accounted_statements: 0.004 }, { fill: { total: 0, applied: 1, byPlatform: new Map([['uber', -8.57]]) },
  notes: [{ platform: 'uber', rate: null, why: 'x' }] });
check('nameDerived: a tail taken out with no rate leaves no remainder "statement" and carries the reason',
  inc.accounted_statements == null && inc.running_week_absent_note?.[0] === 'x', JSON.stringify(inc));

server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

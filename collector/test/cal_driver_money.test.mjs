/* THE DRIVER'S MONEY AND HOURS, AS THE CALCULATION AUDIT OF 2026-12-17 FOUND
   THEM (FIX-STATUS CAL-M3, M4, M7, M8, T1, T6, T8). Each finding below was
   measured on production and confirmed by a second, adversarial pass; each
   check is one of those shapes, built small, on a real schema through the
   real route. Synthetic people only.

     M3  Where the money went read Uber's weeks from driver_day on the Uber
         accounts only — and the roll-up lands a person's whole day on the
         busiest account, a Bolt or hotel one whenever those bookings
         outnumber Uber's. That Uber money was in the tile and not here.
     M4  Where the money went had no Yango part: a Yango driver's total was
         short by all of his Yango money, with no reason given.
     M7  Uber gross and fee summed through n0, so a week Uber had not
         itemised read AED 0.00; a week paid by one 7-day report read "no
         payout row for this week has arrived".
     M8  statement_fares added Uber's REST net_fare to the GraphQL fare line
         for the same weeks.
     T1  Utilisation divided every channel's job time by Uber-only online
         time (246.6% on production).
     T6  driver_day measured waiting per ACCOUNT, so /api/driver/days, which
         sums a person's accounts, disagreed with the shift panel.
     T8  Hours online said "no channel this driver works publishes
         availability" to a driver Yango had filed 250 hours for. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { refreshDriverDays } from '../src/rollup.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = (x) => JSON.stringify(x);

const pg = new PGlite();
await applySchema(pg);
const q = (t, p = []) => pg.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine'),('egari','Egari') ON CONFLICT DO NOTHING`);

let tn = 0;
const trip = (platform, drv, name, at, { end = null, status = 'completed', price = null } = {}) => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at, status, price)
   VALUES ($1, $2, 'egari', 'C1', $3, $4, $5::timestamptz, $6::timestamptz, $7, $8)`,
  [platform, `cal-${++tn}`, drv, name, at, end, status, price]);
const person = async (id, name, accounts) => {
  await q('INSERT INTO driver (id, full_name) VALUES ($1, $2)', [id, name]);
  for (const [platform, ext] of accounts) {
    await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ($1, $2, $3, 'human:test')`, [platform, ext, id]);
  }
};

/* ── T6 first: it runs the roll-up over the trips, and every other fixture
   below writes driver_day by hand. One person, an Uber and a Bolt account,
   21 November: Uber 09:00–09:30, Bolt 10:00–10:20, Uber 11:00–11:30.
   Per account the Uber gap is 09:30→11:00, 90 minutes, and the Bolt account
   has none; the person waited 30 + 40 = 70. ─────────────────────────────── */
await person(6, 'Test Cal Six', [['uber', 'wu-6'], ['bolt', 'wb-6']]);
await trip('uber', 'wu-6', 'Test Cal Six', '2026-11-21T09:00:00+04:00', { end: '2026-11-21T09:30:00+04:00' });
await trip('bolt', 'wb-6', 'Test Cal Six', '2026-11-21T10:00:00+04:00', { end: '2026-11-21T10:20:00+04:00', price: 30 });
await trip('uber', 'wu-6', 'Test Cal Six', '2026-11-21T11:00:00+04:00', { end: '2026-11-21T11:30:00+04:00' });
await refreshDriverDays(pg);

/* ── M3 + M4: Uber, Bolt and Yango accounts. The Uber week of 2–8 November
   is filed at 100 a day on the Uber account; the roll-up landed 7 and 8
   November on the Bolt account (more Bolt bookings those days), so driver_day
   carries the Uber net of those two days on a Bolt row. ─────────────────── */
await person(3, 'Test Cal Three', [['uber', 'cu-3'], ['bolt', 'cb-3'], ['yango', 'cy-3']]);
for (const dd of ['02', '03', '04', '05', '06', '07', '08']) {
  const day = `2026-11-${dd}`;
  await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, gross, fees, net, cash, source, period_days)
           VALUES ('uber', 'egari', 'Test Cal Three', 'cu-3', $1::date, 133.33, 33.33, 100, 10, 'uber_rest', 7)`, [day]);
  await trip('uber', 'cu-3', 'Test Cal Three', `${day}T08:00:00+04:00`, { end: `${day}T08:30:00+04:00` });
  const onBolt = dd === '07' || dd === '08';
  if (onBolt) {
    await trip('bolt', 'cb-3', 'Test Cal Three', `${day}T12:00:00+04:00`, { end: `${day}T12:20:00+04:00`, price: 50 });
    await trip('bolt', 'cb-3', 'Test Cal Three', `${day}T13:00:00+04:00`, { end: `${day}T13:20:00+04:00`, price: 50 });
  }
  await q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed, money, money_source, stmt_net, stmt_cash, fares)
           VALUES ($1, $2::date, 'egari', $3, $4, $4, $5, 'mixed', 100, 10, $6)`,
  [onBolt ? 'cb-3' : 'cu-3', day, onBolt ? '{bolt}' : '{uber}', onBolt ? 3 : 1, onBolt ? 200 : 100, onBolt ? 100 : null]);
}
/* Yango: two completed bookings at 40 and 60 and a cancellation Yango
   charged 5 for — the tile adds all three at their prices (driver_day.money
   takes a platform's fares where it files no statement). */
await trip('yango', 'cy-3', 'Test Cal Three', '2026-11-04T15:00:00+04:00', { end: '2026-11-04T15:30:00+04:00', price: 40 });
await trip('yango', 'cy-3', 'Test Cal Three', '2026-11-04T16:00:00+04:00', { end: '2026-11-04T16:30:00+04:00', price: 60 });
await trip('yango', 'cy-3', 'Test Cal Three', '2026-11-04T17:00:00+04:00', { status: 'cancelled', price: 5 });
/* …and a cancellation carrying a price of 0, as 11 of one driver's November
   ones do on production: no fee, and not counted as one. */
await trip('yango', 'cy-3', 'Test Cal Three', '2026-11-04T18:00:00+04:00', { status: 'cancelled', price: 0 });
await q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed, money, money_source, fares)
         VALUES ('cy-3', '2026-11-04', 'egari', '{yango}', 3, 2, 105, 'fares', 105)`);

/* ── M7 + M8: one Uber account over three whole weeks.
     2–8 Nov   itemised, paid by daily rows (Mon–Sat 100 each)
     9–15 Nov  net only — gross and fee not filed, as the running week is on
               production — and paid by ONE 7-day report of AED 0.00
     16–22 Nov itemised, and no payout of either grain
   The statement's earnings breakdown for the first week carries the fare
   line (1,000) and REST's net_fare (40) for the same period; the second
   week carries REST's net_fare alone (500). ─────────────────────────────── */
await person(4, 'Test Cal Four', [['uber', 'cu-4']]);
const days = (a, b) => { const out = []; for (let d = a; d <= b; d++) out.push(`2026-11-${String(d).padStart(2, '0')}`); return out; };
for (const day of days(2, 22)) {
  const itemised = !(day >= '2026-11-09' && day <= '2026-11-15');
  await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, gross, fees, net, cash, source, period_days)
           VALUES ('uber', 'egari', 'Test Cal Four', 'cu-4', $1::date, $2, $3, 75, 5, 'uber_rest', 7)`,
  [day, itemised ? 100 : null, itemised ? 25 : null]);
  await trip('uber', 'cu-4', 'Test Cal Four', `${day}T09:00:00+04:00`, { end: `${day}T09:30:00+04:00` });
}
for (const day of days(2, 7)) {
  await q(`INSERT INTO driver_payout_day (platform, driver_ext_id, day, period_start, period_end, period_days, period_earnings, earnings, fleet_id)
           VALUES ('uber', 'cu-4', $1::date, $1::date, $1::date, 1, 100, 100, 'egari')`, [day]);
}
await q(`INSERT INTO driver_payout_day (platform, driver_ext_id, day, period_start, period_end, period_days, period_earnings, earnings, fleet_id)
         VALUES ('uber', 'cu-4', '2026-11-08', '2026-11-02', '2026-11-08', 7, 600, NULL, 'egari')`);
for (const day of days(9, 15)) {
  await q(`INSERT INTO driver_payout_day (platform, driver_ext_id, day, period_start, period_end, period_days, period_earnings, earnings, fleet_id)
           VALUES ('uber', 'cu-4', $1::date, '2026-11-09', '2026-11-15', 7, 0, NULL, 'egari')`, [day]);
}
const comp = (ps, pe, cat, amount) => q(
  `INSERT INTO driver_earnings_component (platform, driver_ext_id, fleet_id, period_start, period_end, category, parent, amount, driver_name)
   VALUES ('uber', 'cu-4', 'egari', $1, $2, $3, $4, $5, 'Test Cal Four')`,
  [ps, pe, cat, cat === 'fare' ? 'your_earnings' : 'earnings', amount]);
await comp('2026-11-02', '2026-11-08', 'fare', 1000);
await comp('2026-11-02', '2026-11-08', 'net_fare', 40);
await comp('2026-11-09', '2026-11-15', 'net_fare', 500);

/* ── M7, the idle week (review of 2026-12-17): Uber files a statement row
   for every account every day, and on a week the driver did no Uber work it
   is net 0.00 with gross and fee NULL — 585 person-weeks over 153 people in
   November on production, 12 of them beside weeks Uber did itemise. Nothing
   was earned, so nothing is waiting to be itemised: such a week is not named
   as "filed as the driver's net only so far". 2–8 Nov itemised, 9–15 Nov
   idle. ────────────────────────────────────────────────────────────────── */
await person(9, 'Test Cal Nine', [['uber', 'cu-9']]);
for (const day of days(2, 15)) {
  const idle = day >= '2026-11-09';
  await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, gross, fees, net, cash, source, period_days)
           VALUES ('uber', 'egari', 'Test Cal Nine', 'cu-9', $1::date, $2, $3, $4, $5, 'uber_rest', 7)`,
  [day, idle ? null : 100, idle ? null : 25, idle ? 0 : 75, idle ? 0 : 5]);
  if (!idle) await trip('uber', 'cu-9', 'Test Cal Nine', `${day}T09:00:00+04:00`, { end: `${day}T09:30:00+04:00` });
}

/* ── T1: an Uber and a hotel account on one day. Uber: 120 min online,
   30 on a job; hotel: 240 min of jobs and no online figure (nothing but
   Uber publishes one). Uber over Uber is 25%; all jobs over Uber online is
   225%. ─────────────────────────────────────────────────────────────────── */
await person(5, 'Test Cal Five', [['uber', 'tu-5'], ['hotel', 'th-5']]);
await trip('uber', 'tu-5', 'Test Cal Five', '2026-11-03T09:00:00+04:00', { end: '2026-11-03T09:30:00+04:00' });
await trip('hotel', 'th-5', 'Test Cal Five', '2026-11-03T13:00:00+04:00', { end: '2026-11-03T17:00:00+04:00', price: 300 });
await q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed, on_job_min, online_min, idle_online_min)
         VALUES ('tu-5', '2026-11-03', 'egari', '{uber}', 1, 1, 30, 120, 90),
                ('th-5', '2026-11-03', 'egari', '{hotel}', 1, 1, 240, NULL, NULL)`);

/* ── T8: a Yango and Uber driver with only Yango's WEEKLY hours, and a
   hotel-only driver. ───────────────────────────────────────────────────── */
await person(7, 'Test Cal Seven', [['yango', 'ty-7'], ['uber', 'tu-7']]);
await trip('yango', 'ty-7', 'Test Cal Seven', '2026-11-10T09:00:00+04:00', { end: '2026-11-10T09:30:00+04:00', price: 20 });
await trip('uber', 'tu-7', 'Test Cal Seven', '2026-11-11T09:00:00+04:00', { end: '2026-11-11T09:30:00+04:00' });
await q(`INSERT INTO driver_performance (platform, driver_ext_id, driver_name, period_start, period_end, trips, hours_online, fleet_id)
         VALUES ('yango', 'ty-7', 'Test Cal Seven', '2026-11-09', '2026-11-15', 0, 57.4, 'egari'),
                ('yango', 'ty-7', 'Test Cal Seven', '2026-11-16', '2026-11-22', 0, 162.5, 'egari')`);
/* …and a Yango driver whose only hours are one 31-day report, as Yango
   filed for 23 July – 22 August 2026 on production (18 such rows, and 22 of
   4 days): not a week, and not to be called one. */
await person(10, 'Test Cal Ten', [['yango', 'ty-10']]);
await trip('yango', 'ty-10', 'Test Cal Ten', '2026-08-05T09:00:00+04:00', { end: '2026-08-05T09:30:00+04:00', price: 20 });
await q(`INSERT INTO driver_performance (platform, driver_ext_id, driver_name, period_start, period_end, trips, hours_online, fleet_id)
         VALUES ('yango', 'ty-10', 'Test Cal Ten', '2026-07-23', '2026-08-22', 1, 100, 'egari')`);
await person(8, 'Test Cal Eight', [['hotel', 'th-8']]);
await trip('hotel', 'th-8', 'Test Cal Eight', '2026-11-12T09:00:00+04:00', { end: '2026-11-12T09:40:00+04:00', price: 90 });

const api = await mountAll(pg, {});
const get = (path) => api.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`);
const NOV = 'from=2026-11-01&to=2026-11-30';

console.log('M3: Uber money the roll-up filed on a Bolt account');
{
  const b = (await get(`/api/driver/money-breakdown?person=3&${NOV}`)).body || {};
  check('Uber\u2019s net is the whole filed week, 700 — not the 500 on the Uber account\u2019s driver_day rows',
    b.uber?.net === 700 && b.uber.weeks?.length === 1 && b.uber.weeks[0].net === 700, j(b.uber));
  check('…so the total meets the tile: Uber 700 + Bolt 200 + Yango 105 = 1,005, no difference left to explain',
    b.total?.earned === 1005 && b.total.tile_net_earnings === 1005 && b.total.difference === 0, j(b.total));
}

console.log('M4: a Yango part');
{
  const b = (await get(`/api/driver/money-breakdown?person=3&${NOV}`)).body || {};
  const y = b.yango || {};
  check('Yango is answered: 2 completed bookings at 100, and the cancellation fee Yango charged, 5 — 105 in all',
    y.rides === 2 && y.fares === 100 && y.fees_n === 1 && y.fees === 5 && y.earned === 105, j(b.yango));
  check('…and it is a part of the total, on the tile\u2019s basis, said',
    (b.total?.parts || []).some((p) => p.platform === 'yango' && p.earned === 105 && /before Yango/.test(p.basis)), j(b.total?.parts));
}

console.log('M7: no measured zero for a line nobody filed; a 7-day report is a report');
{
  const b = (await get(`/api/driver/money-breakdown?person=4&from=2026-11-02&to=2026-11-22`)).body || {};
  const u = b.uber || {};
  const [w1, w2, w3] = u.weeks || [];
  check('riders paid and Uber\u2019s fee are summed over the weeks Uber itemised: 1,400 and 350, a quarter',
    u.gross === 1400 && u.fees === 350 && u.fee_pct === 25, j({ gross: u.gross, fees: u.fees, fee_pct: u.fee_pct }));
  check('…and the week it did not itemise is named, with its net',
    j(u.unitemised_weeks) === j([{ week_start: '2026-11-09', week_end: '2026-11-15', net: 525 }]) && w2?.itemised === false && w1?.itemised === true,
    j(u.unitemised_weeks));
  check('a week paid by ONE 7-day report of AED 0.00 reads paid 0.00 from that report, once — not "not arrived"',
    w2?.paid === 0 && w2.paid_basis === 'weekly' && /one 7-day figure/.test(w2.why) && !/arrived/.test(w2.why), j(w2));
  check('…a week paid day by day still sums its daily rows only (the 7-day row on its Sunday is not added)',
    w1?.paid === 600 && w1.paid_basis === 'daily', j(w1));
  check('…a whole week with neither grain says so', w3?.paid === null && /neither a daily nor a 7-day report/.test(w3.why || ''), j(w3));
  check('…and the window\u2019s paid is 600 + 0', u.paid === 600, j(u.paid));
  const only = (await get(`/api/driver/money-breakdown?person=4&from=2026-11-09&to=2026-11-15`)).body?.uber || {};
  check('a window holding only the unitemised week: riders paid and Uber\u2019s fee are ABSENT, not AED 0.00',
    only.gross === null && only.fees === null && only.fee_pct === null && only.net === 525, j(only));
  const idle = (await get(`/api/driver/money-breakdown?person=9&from=2026-11-02&to=2026-11-15`)).body?.uber || {};
  check('a week with a net of 0.00 and no gross is idle, not unitemised: no week is named as net-only',
    j(idle.unitemised_weeks) === '[]' && idle.gross === 700 && idle.fee_pct === 25
    && (idle.weeks || []).length === 2 && idle.weeks.every((w) => w.itemised === true),
    j({ unitemised: idle.unitemised_weeks, gross: idle.gross, weeks: (idle.weeks || []).map((w) => [w.week_start, w.net, w.itemised]) }));
}

console.log('M8: statement_fares is the fare line, never net_fare');
{
  const k = (await get(`/api/driver/kpis?person=4&${NOV}`)).body || {};
  check('the kpis fare line is 1,000: not + 40 of REST net_fare on the same week, not + 500 of a net_fare-only week',
    Number(k.statement_fares) === 1000 && k.statement_fare_periods === 1, `${k.statement_fares} / ${k.statement_fare_periods}`);
  const r = (await get(`/api/roster?${NOV}`)).body || {};
  const row = (r.people || []).find((p) => /Cal Four/.test(p.name || ''));
  check('…and so is the roster\u2019s', row && Number(row.statement_fares) === 1000 && row.statement_fare_periods === 1,
    j(row && { statement_fares: row.statement_fares, periods: row.statement_fare_periods }));
}

console.log('T1: utilisation is Uber\u2019s job time over Uber\u2019s online time');
{
  const k = (await get(`/api/driver/kpis?person=5&${NOV}`)).body || {};
  check('2.0 h online, 0.5 h on job, 25% — not 4.5 h on job and 225%',
    k.hours_online === 2 && k.hours_on_job === 0.5 && k.utilisation_pct === 25, j({ on: k.hours_online, job: k.hours_on_job, u: k.utilisation_pct }));
  check('…every account\u2019s job time is still returned, under its own name', k.hours_on_job_all_days === 4.5, j(k.hours_on_job_all_days));
}

console.log('T6: the stored waiting is the person\u2019s, and agrees with the shift panel');
{
  const dd = (await get(`/api/driver/days?person=6&from=2026-11-21&to=2026-11-21`)).body || {};
  const sh = (await get(`/api/driver/shift?person=6&from=2026-11-21&to=2026-11-21`)).body || {};
  const walked = (sh.days || []).reduce((a, x) => a + (x.wait_min || 0), 0);
  check('the stored record waits 70 minutes (30 + 40), not 90 (the Uber gap a Bolt job filled)',
    dd.totals?.wait_min === 70 && dd.days?.[0]?.longest_wait_min === 40, j({ totals: dd.totals, day: dd.days?.[0] }));
  check('…the same as the shift panel walks over the person\u2019s merged jobs', walked === 70, String(walked));
}

console.log('T8: an absent Hours online says the true reason');
{
  const k7 = (await get(`/api/driver/kpis?person=7&${NOV}`)).body || {};
  check('Yango\u2019s weekly hours are named with their total, and the Uber account\u2019s empty feed beside them',
    k7.hours_online === null && /Yango reported this driver\u2019s hours by the week only \u2014 219\.9 h over 2 weekly reports/.test(k7.hours_online_absent || '')
    && /Uber publishes availability, and its feed holds none/.test(k7.hours_online_absent || '')
    && !/no channel/.test(k7.hours_online_absent || ''), k7.hours_online_absent);
  const k8 = (await get(`/api/driver/kpis?person=8&${NOV}`)).body || {};
  check('a hotel-only driver: no channel he works publishes daily availability, and why',
    k8.hours_online === null && /no Uber account/.test(k8.hours_online_absent || ''), k8.hours_online_absent);
  const k10 = (await get(`/api/driver/kpis?person=10&from=2026-08-01&to=2026-08-31`)).body || {};
  check('…hours Yango filed as one 31-day report are not called weekly',
    k10.hours_online === null && /Yango reported this driver\u2019s hours only in reports covering several days \u2014 100 h over 1 report of 31 days/.test(k10.hours_online_absent || '')
    && !/week/.test(k10.hours_online_absent || ''), k10.hours_online_absent);
  const k5 = (await get(`/api/driver/kpis?person=5&${NOV}`)).body || {};
  check('…and a driver with hours has no absence reason', k5.hours_online === 2 && k5.hours_online_absent === null, j(k5.hours_online_absent));
}

await api.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

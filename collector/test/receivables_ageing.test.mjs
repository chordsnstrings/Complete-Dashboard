/* ── two figures that could not be what they claimed ───────────────────────
   "Oldest debt" was min(requested_at) computed INSIDE the selected window, so
   at days=7 the oldest receivable could not exceed seven days and at days=30 it
   could not exceed thirty. The over-60-day warning tone on the Outstanding page
   was unreachable at every range the page offers, on the one screen whose whole
   subject is money that has been owed too long.

   And "bookings with a room" tested `room_no IS NOT NULL`. The hotel channel
   writes an EMPTY STRING into roomNumber more often than it writes a room, and
   an empty string is not null: production reported 875 of 875 bookings with a
   room — a flat 100% — while 226 of 300 guest rows carried room_no "". Those
   blanks then grouped into ONE pseudo-room that passed HAVING count(*) > 1, so
   the repeat tiles read 13 rooms / 791 bookings above a list of 11 rooms
   totalling 24.

   2026-12-25: the page is one balance AS OF A DAY (api/receivables.js). Its
   headline used to be the window's bookings beside an ageing table of the
   whole record, and the two never added up. So the checks below read the
   balance as of a fixed day (?as_of=) and hold the window to one job: the
   bookings newly billed inside it.
   REVERSION: put a "local_day >= from" back into the balance query of
   api/receivables.js; the May debt leaves and the balance checks fail.

   Both need rows outside one tidy month, which is why they live here rather
   than in analytics_routes.test.mjs, whose fixture counts are pinned exactly. */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';

const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
await applySchema(db);

let n = 0;
const hotel = (o) => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name,
     requested_at, distance_km, status, payment_type, price, partner_id, partner_name, raw)
   VALUES ('hotel',$1,'ecosine',$2,$3,$4,$5,12,'completed',$6,$7,$8,$9,$10)`,
  [`h${n++}`, o.plate || 'L100', o.drv, `Driver ${o.drv}`, o.at, o.pay, o.price,
    o.partner, o.partnerName, JSON.stringify(o.raw || {})]);

/* One property, three drivers, ten room charges inside the window. The group
   key used to include driver_ext_id, so this became three rows for one hotel. */
for (let i = 0; i < 9; i++) {
  await hotel({ drv: `hd${i % 3}`, at: `2026-08-${String(10 + i).padStart(2, '0')}T10:00:00+04:00`,
    pay: 'room-charge', price: 100, partner: 'h1', partnerName: 'Le Meridien',
    raw: { client: `g${i}`, roomNumber: String(2000 + (i % 3)) } });
}
/* Blank room numbers, which are not rooms. Six of them, on six bookings, so a
   naive HAVING count(*) > 1 makes one pseudo-room of six. */
for (let i = 0; i < 6; i++) {
  await hotel({ drv: 'hd0', at: `2026-08-${String(20 + i).padStart(2, '0')}T10:00:00+04:00`,
    pay: 'room-charge', price: 70, partner: 'h1', partnerName: 'Le Meridien',
    raw: { client: `b${i}`, roomNumber: '' } });
}
// A salary deduction inside the window: a second counterparty, and one whose
// identity really is a person rather than a property.
await hotel({ drv: 'hd2', at: '2026-08-14T10:00:00+04:00', pay: 'posted-for-salary', price: 45,
  partner: 'h1', partnerName: 'Le Meridien', raw: { client: 'sal2' } });
// A debt from May: older than any window the page offers.
await hotel({ drv: 'hd0', at: '2026-05-02T10:00:00+04:00', pay: 'room-charge', price: 250,
  partner: 'h1', partnerName: 'Le Meridien', raw: { client: 'old', roomNumber: '2000' } });
// And one from three weeks before the window, for the 31-60 bucket.
await hotel({ drv: 'hd1', at: '2026-07-08T10:00:00+04:00', pay: 'posted-for-salary', price: 60,
  partner: null, partnerName: null, raw: { client: 'sal' } });

const { server, get } = await mountAll(db, { serverRoutes: false });

console.log('\nreceivables: one counterparty, one row');

const at = '&as_of=2026-08-31';
const mo = await (await get(`/api/settlement/receivables?from=2026-08-01&to=2026-08-31${at}`)).body;
const lm = mo.rows.filter((r) => r.counterparty === 'Le Meridien');
check('a property owing money is one row, not one per driver who drove for it',
  lm.length === 1, JSON.stringify(mo.rows.map((r) => [r.counterparty, r.trips])));
check('and its amount is the whole debt, the May booking included, not one driver\'s slice',
  Number(lm[0].amount) === 9 * 100 + 6 * 70 + 250, String(lm[0].amount));
/* `driver_accounts`, not `drivers`. The figure is the SIZE OF THE driver_ids
   ARRAY beside it — the deliberate drill-down this assertion is about — so it
   is an ACCOUNTS reading and is now named one. It was the single genuinely
   ambiguous count in the person-vs-account sweep and it was resolved by keeping
   the arithmetic and fixing the word: api/custody_sql.js's rule is that the
   count beside a list has to be a count OF that list, and the list is ids. */
check('the accounts behind it are kept, so the row is still a drill-down',
  lm[0].driver_accounts === 3 && lm[0].driver_ids.length === 3,
  JSON.stringify([lm[0].driver_accounts, lm[0].driver_ids]));
check('the debtor count equals the number of debtors listed: one hotel, two employees',
  mo.counterparties === mo.rows.length && mo.counterparties === 3,
  `${mo.counterparties} vs ${mo.rows.length}`);

console.log('\nreceivables: a balance does not move with the dates at the top of the page');

const wk = await (await get(`/api/settlement/receivables?from=2026-08-25&to=2026-08-31${at}`)).body;
check('the balance is the same at a seven-day window and a month-long one',
  wk.total === mo.total && mo.total === 9 * 100 + 6 * 70 + 45 + 250 + 60, `${wk.total} vs ${mo.total}`);
check('the window filters the new billings, and only them',
  wk.window.new_billed === 70 && mo.window.new_billed === 9 * 100 + 6 * 70 + 45, JSON.stringify([wk.window, mo.window]));
check('the oldest debt is the same too', wk.oldest_days === mo.oldest_days, `${wk.oldest_days} vs ${mo.oldest_days}`);
check('and it can exceed the window, which is the whole point',
  mo.oldest_days === 121 && mo.oldest_on === '2026-05-02', `${mo.oldest_days} ${mo.oldest_on}`);
check('the debt is aged into four buckets, each with a count and an amount',
  mo.ageing.buckets.length === 4
  && mo.ageing.buckets.every((b) => typeof b.trips === 'number' && typeof b.amount === 'number'),
  JSON.stringify(mo.ageing.buckets));
check('the May debt lands past ninety days, where no window could have found it',
  mo.ageing.buckets[3].trips === 1 && mo.ageing.buckets[3].amount === 250,
  JSON.stringify(mo.ageing.buckets[3]));
check('the July salary posting lands in 31-60 days',
  mo.ageing.buckets[1].trips === 1 && mo.ageing.buckets[1].amount === 60,
  JSON.stringify(mo.ageing.buckets[1]));
check('the buckets add up to the balance, in bookings and in money',
  mo.ageing.buckets.reduce((a, b) => a + b.trips, 0) === mo.ageing.total_trips && mo.ageing.total_trips === mo.total_trips
  && mo.ageing.buckets.reduce((a, b) => a + b.amount, 0) === mo.total,
  JSON.stringify([mo.ageing.buckets, mo.ageing.total_trips, mo.total]));
/* The panel that computed all of this and never appeared: settlement.js read
   `r.buckets` where the endpoint nests them at `r.ageing.buckets`. `undefined`
   failed the guard, so the panel was ABSENT rather than empty. Live on
   2026-09-01 it was hiding AED 70,434 across 565 bookings. */
check('the page reads the path the endpoint actually ships',
  /r\.ageing\??\.buckets/.test(readFileSync('api/public/settlement.js', 'utf8'))
  && !/\br\.buckets\b/.test(readFileSync('api/public/settlement.js', 'utf8')),
  'a guard on an absent key hides the panel instead of emptying it');
check('every bucket carries its debtor count, counted the way the list groups',
  mo.ageing.buckets.map((b) => b.counterparties).join() === '2,1,0,1',
  JSON.stringify(mo.ageing.buckets.map((b) => [b.label, b.counterparties])));
check('the answer says the day it is as of', mo.as_of === '2026-08-31' && mo.ageing.as_at === '2026-08-31', mo.as_of);

console.log('\nguests: an empty string is not a room number');

const g = await (await get('/api/corporate/guests?from=2026-08-01&to=2026-08-31')).body;
check('the fixture really does carry blank room numbers',
  g.guests.some((x) => x.room_no === ''), JSON.stringify(g.guests.map((x) => x.room_no)));
check('bookings with a room count the ones with a ROOM, not the ones with a field',
  g.bookings_with_room === 9 && g.total_bookings === 16,
  `${g.bookings_with_room} of ${g.total_bookings}`);
check('the distinct-room count excludes the blank',
  g.distinct_rooms === 3, String(g.distinct_rooms));
/* The pseudo-room: six blanks grouped together passed HAVING count(*) > 1 and
   became the largest "repeat room" on the page. */
check('the repeat-room tiles agree with the list beneath them',
  g.repeat_rooms === g.rooms.length
  && g.repeat_bookings === g.rooms.reduce((a, x) => a + x.bookings, 0),
  JSON.stringify({ tiles: [g.repeat_rooms, g.repeat_bookings], list: g.rooms.length }));
check('and the blank is not one of them',
  g.repeat_rooms === 3 && g.rooms.every((x) => /^[0-9]{2,5}$/.test(x.room_no)),
  JSON.stringify(g.rooms.map((x) => [x.room_no, x.bookings])));
check('the truncation flag agrees with the counted total',
  g.rooms_truncated === false, String(g.rooms_truncated));

/* ── an outstanding total nobody priced is not a nought ─────────────────────
   Found on 2026-09-23 while every money figure moved to the fils: with
   receivable bookings on record and none of them priced, `total` answered 0,
   and the page printed "Outstanding AED 0.00 across 1 bookings, 1 of which
   carry no fare". The nought stays for the one case it is true — no
   receivable booking at all.
   REVERSION: restore `: 0` as the unpriced branch of `total` in
   api/receivables.js; the first check fails on 0. */
console.log('\nan unpriced receivable is not an outstanding nought');
await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name,
   requested_at, distance_km, status, payment_type, price, partner_id, partner_name, raw)
   VALUES ('hotel','hx1','egari','L200','hdx','Driver hdx','2026-08-12T10:00:00+04:00',12,
     'completed','room-charge',NULL,'h9','Synthetic Hotel','{}')`);
const unpriced = await (await get('/api/settlement/receivables?from=2026-08-01&to=2026-08-31&fleet=egari&as_of=2026-08-31')).body;
check('receivables on record and none priced: the total is null, not 0',
  unpriced.total === null && unpriced.no_fare_trips === 1 && unpriced.nothing_owed.length === 1
  && /none of them carries a fare/.test(unpriced.total_absent_reason),
  JSON.stringify({ total: unpriced.total, trips: unpriced.total_trips, priced: unpriced.priced_trips }));
const none = await (await get('/api/settlement/receivables?from=2026-08-01&to=2026-08-31&platform=bolt')).body;
check('…and no receivable at all is still a measured nought',
  none.total === 0 && none.total_trips === 0, JSON.stringify({ total: none.total, trips: none.total_trips }));

server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

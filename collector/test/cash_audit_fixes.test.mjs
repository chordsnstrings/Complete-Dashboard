/* THE CASH FINDINGS OF THE CALCULATION AUDIT (2026-12-17, CAL-C1..C6).
   ─────────────────────────────────────────────────────────────────────────
   The operator: "fix the cash". One check block per finding, each proved by
   reverting its fix (FIX-STATUS CASH):
     · C2  "To hand in" (the money workbook's Cash to collect and Cash by day,
           and the 07:00 report) takes off what card payments paid of the cash
           fares, as Cash in hand does; where the card part cannot be known it
           is AT MOST, with the reason, never a silent gross.
     · C5  trip_cash: Bolt cash is Bolt's own figure (price − the rider's cash
           discount) where its order is held, and AT MOST the price where not;
           Uber's payments figure and the fare floor are unchanged.
     · C1  the Settlement cash panel reads trip_cash: completed trips only, at
           the platform's own cash figure, with a true caveat.
     · C6  Finance's Cash in hand is AT MOST when card in the same days could
           not be placed on a driver, and says how much.
     · C3  "Generated" (advances, salary) is the work's money on every
           platform, not Uber's payout report alone.
   Synthetic people and numbers only. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { cashToCollect, buildMoneyWorkbook } from '../api/money_workbook.js';
import { loadDirectory } from '../api/driver_routes.js';
import { readWorkbook, sheetNamed } from '../src/salary/xlsx.js';
import { cardNet } from '../src/card_notes.js';
import { mountAll } from './mount.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = (x) => JSON.stringify(x);
const r2 = (n) => Math.round(Number(n) * 100) / 100;

const pg = new PGlite();
await applySchema(pg);
const q = (t, p = []) => pg.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine'),('egari','Egari') ON CONFLICT DO NOTHING`);

/* p1: an Emirates ID linked, card paid 60 of his cash fares on 10 Nov.
   p2: no Emirates ID known — his card part cannot be known.
   uc-3: an account on no person. */
const EID1 = '784199012345671';
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Cash One'), (2, 'Test Cash Two')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES
  ('uber','uc-1',1,'human:test'), ('uber','uc-2',2,'human:test')`);
let n = 0;
const trip = (ext, name, day, price, { status = 'completed', pay = 'cash', platform = 'uber', raw = null } = {}) => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, status, price, payment_type, raw)
   VALUES ($1, $2, 'ecosine', 'C1', $3, $4, $5::timestamptz, $6, $7, $8, $9::jsonb)`,
  [platform, `ct${++n}`, ext, name, `${day}T10:00:00+04:00`, status, price, pay, raw == null ? null : j(raw)]);
await trip('uc-1', 'Test Cash One', '2026-11-10', 100);
await trip('uc-1', 'Test Cash One', '2026-11-11', 50);
await trip('uc-2', 'Test Cash Two', '2026-11-10', 80);
await trip('uc-3', 'Test Cash Three', '2026-11-10', 40);
await q(`INSERT INTO card_import (id, read_at, rows_read, rows_kept, day_from, day_to, status)
         VALUES (1, '2026-11-12T01:00:00Z', 2, 2, '2026-11-01', '2026-11-11', 'ok')`);
await q(`INSERT INTO card_payment (import_id, row_no, txn_day, fleet_id, terminal_id, amount, emirates_id)
         VALUES (1, 1, '2026-11-10', 'ecosine', 'T1', 60, $1), (1, 2, '2026-11-11', 'ecosine', 'T2', 5, NULL)`, [EID1]);
await q(`INSERT INTO card_id_link (emirates_id, person_id, decided_by) VALUES ($1, 1, 'test')`, [EID1]);

console.log('\nC2 — "To hand in" takes off what card paid of the cash fares');
const cash = await cashToCollect({ q, from: '2026-11-10', to: '2026-11-11' });
const by = Object.fromEntries(cash.people.map((e) => [e.key, e]));
const p1 = by.p1, p2 = by.p2;
const acct = cash.people.find((e) => !e.person);
check('p1: cash 150, card paid 60 of it, so 90 to hand in — not the gross 150', p1?.cashTaken === 150 && p1.card === 60 && p1.toHandIn === 90 && p1.atMost === false,
  j(p1 && { cash: p1.cashTaken, card: p1.card, toHandIn: p1.toHandIn, atMost: p1.atMost }));
const day = (key, d) => [...cash.byPersonDay.values()].find((x) => x.e.key === key && x.day === d);
check('…and Cash by day books the card on the fare\u2019s own day: 10 Nov 100 − 60, 11 Nov 50 − 0',
  day('p1', '2026-11-10')?.card === 60 && day('p1', '2026-11-11')?.card === 0, j([day('p1', '2026-11-10')?.card, day('p1', '2026-11-11')?.card]));
check('p2, no Emirates ID known: nothing taken off, and the figure is AT MOST, with the reason', p2?.toHandIn === 80 && p2.card === null && p2.atMost === true
  && /Emirates ID/i.test(p2.cardAbsent || ''), j(p2 && { toHandIn: p2.toHandIn, card: p2.card, atMost: p2.atMost, why: p2.cardAbsent }));
check('an account on no person: at most, and says why', acct?.toHandIn === 40 && acct.atMost === true && /no person/.test(acct.cardAbsent || ''),
  j(acct && { toHandIn: acct.toHandIn, why: acct.cardAbsent }));

/* A fare after the card sheet's last day has no card figure yet: the
   figure is at most, and the day's card part is unknown, not 0. */
await trip('uc-1', 'Test Cash One', '2026-11-12', 30);
const later = await cashToCollect({ q, from: '2026-11-10', to: '2026-11-12' });
const l1 = later.people.find((e) => e.key === 'p1');
const l12 = [...later.byPersonDay.values()].find((x) => x.e.key === 'p1' && x.day === '2026-11-12');
check('a fare after the card sheet\u2019s last day: card still taken off before it, the total AT MOST, the day unknown',
  l1?.card === 60 && l1.toHandIn === 120 && l1.atMost === true && /card sheet/.test(l1.cardAbsent || '') && l12?.card === null,
  j(l1 && { card: l1.card, toHandIn: l1.toHandIn, atMost: l1.atMost, why: l1.cardAbsent, day12: l12?.card }));

console.log('\nC5 — trip_cash: Bolt\u2019s own cash figure, and the basis said');
/* Egari: a Bolt cash ride whose order Bolt's feed holds (ride 100 + booking
   fee 5 = portal price 105, cash discount 2). Ecosine: one it does not. */
await trip('bc-1', 'Test Cash One', '2026-11-13', 105, { platform: 'bolt' });
await q(`UPDATE trip SET fleet_id = 'egari' WHERE external_id = 'ct${n}'`);
const boltTrip = `ct${n}`;
await q(`INSERT INTO bolt_fi_order (fleet_id, order_reference, created_at, status, driver_uuid, portal_driver_id, ride_price, commission, net_earnings,
                                    disposition, trip_external_id, raw)
         VALUES ('egari', 'bo-1', '2026-11-13T10:00:00+04:00', 'finished', 'bu-1', 'bc-1', 100, 25, 75, 'enriched', $1, $2::jsonb)`,
[boltTrip, j({ payment_method: 'cash', order_price: { ride_price: 100, booking_fee: 5, cash_discount: 2, toll_fee: 4.2 } })]);
await trip('bc-2', 'Test Cash Two', '2026-11-13', 50, { platform: 'bolt' });
await trip('uc-2', 'Test Cash Two', '2026-11-13', 100, { raw: { uber_payments: { cash_collected: -120 } } });
await trip('hc-1', 'Test Cash Three', '2026-11-13', 70, { platform: 'hotel' });
const tc = Object.fromEntries((await q(`SELECT driver_ext_id, cash_amount::float AS cash, cash_basis
                                         FROM trip_cash WHERE (requested_at AT TIME ZONE 'Asia/Dubai')::date = '2026-11-13'`)).map((r) => [r.driver_ext_id, r]));
check('Bolt with its order held: price 105 − cash discount 2 = 103, basis bolt_order (the toll is not added)', tc['bc-1']?.cash === 103 && tc['bc-1'].cash_basis === 'bolt_order', j(tc['bc-1']));
check('Bolt with no order held: the price, basis bolt_price — at most, not a floor', tc['bc-2']?.cash === 50 && tc['bc-2'].cash_basis === 'bolt_price', j(tc['bc-2']));
check('Uber\u2019s own cash-collected figure and the hotel\u2019s fare floor are unchanged', tc['uc-2']?.cash === 120 && tc['uc-2'].cash_basis === 'payments_report'
  && tc['hc-1']?.cash === 70 && tc['hc-1'].cash_basis === 'fare_only', j([tc['uc-2'], tc['hc-1']]));
const cols = (await q(`SELECT column_name FROM information_schema.columns WHERE table_name = 'trip_cash' ORDER BY ordinal_position`)).map((r) => r.column_name);
check('…and the view keeps v80\u2019s thirteen columns exactly, so an older file\u2019s replay cannot fail',
  cols.join(',') === 'platform,fleet_id,external_id,driver_ext_id,driver_name,requested_at,ended_at,plate,fare,currency,cash_reported,cash_amount,cash_basis', cols.join(','));

const api = await mountAll(pg);
const base = `http://127.0.0.1:${api.port}`;
const get = async (path) => { const r = await fetch(`${base}${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`); return { status: r.status, body: await r.json().catch(() => null) }; };

console.log('\nC1 — the Settlement cash panel counts completed cash trips at the platform\u2019s cash figure');
await trip('uc-2', 'Test Cash Two', '2026-11-13', 15, { status: 'rider_cancelled' });   // a booking that never ran
const ex = await get('/api/settlement/cash-exposure?from=2026-11-13&to=2026-11-13');
check('the cancelled cash booking is not counted, and Uber is valued at its own 120, not the fare 100',
  ex.status === 200 && ex.body?.total_cash_trips === 4 && ex.body.total_cash_value_known === 103 + 50 + 120 + 70,
  j({ status: ex.status, trips: ex.body?.total_cash_trips, value: ex.body?.total_cash_value_known }));
check('…and no caveat blames a channel that "does not report a fare"', !/does not report a fare/.test(ex.body?.caveat || ''), ex.body?.caveat);

console.log('\nC6 — Finance\u2019s Cash in hand is AT MOST when card could not be placed');
await q(`INSERT INTO card_payment (import_id, row_no, txn_day, fleet_id, terminal_id, amount, emirates_id)
         VALUES (1, 3, '2026-11-10', 'ecosine', 'T3', 25, '784199099999999')`);
const mix = await get('/api/settlement/mix?from=2026-11-10&to=2026-11-11');
const ch = mix.body?.cash_in_hand;
check('card on an Emirates ID no person holds (25) and on a terminal with no driver (5) is named, and the figure is at most',
  mix.status === 200 && ch?.at_most === true && ch.card_unplaced?.amount === 30 && ch.card_unplaced.payments === 2,
  j({ status: mix.status, at_most: ch?.at_most, unplaced: ch?.card_unplaced }));
check('…while the placed card is still taken off (60)', ch?.card === 60, j(ch));

console.log('\nC3 — "Generated" is the work on every platform');
await q(`INSERT INTO driver (id, full_name) VALUES (3, 'Test Cash Hotel')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('hotel','hh-3',3,'human:test')`);
await q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed, money, money_source, fares)
         VALUES ('hh-3', '2026-11-20', 'ecosine', '{hotel}', 4, 4, 300, 'fares', 300)`);
const exp = await get('/api/ledger/exposure?from=2026-11-01&to=2026-11-30');
const h3 = (exp.body?.people || exp.body?.rows || []).find((p) => Number(p.person_id) === 3);
check('a hotel-only driver\u2019s work is generated money (300), not a measured 0.00 or "no earnings reported"',
  exp.status === 200 && h3?.earned === 300 && h3.earned_absent_reason == null && /every platform/.test(h3.earned_basis || ''),
  j({ status: exp.status, earned: h3?.earned, why: h3?.earned_absent_reason, keys: exp.body && Object.keys(exp.body) }));

console.log('\nthe review of 2026-12-17 — the workbook itself, a filtered sheet, the next morning, the ledger, the caveat');
/* THE WORKBOOK, not only the 07:00 path: an older line reset To hand in to
   the gross after the card came off, so Cash to collect printed the card
   beside a To hand in that still held it. */
const wbFor = async (o = {}) => {
  const r = await buildMoneyWorkbook({ q, from: '2026-11-10', to: '2026-11-11', now: new Date('2026-11-12T08:00:00Z'),
    directory: await loadDirectory(q, { from: '2026-11-10', to: '2026-11-11', platform: o.platform || null, fleet: null }), ...o });
  return { ...r, file: readWorkbook(r.wb.toBuffer()) };
};
const rowsOf = (file, name) => (sheetNamed(file, name)?.rows || []);
const full = await wbFor();
const cc = rowsOf(full.file, 'Cash to collect');
const hdr = cc.find((r) => r.includes('To hand in (AED)')) || [];
const p1Row = cc.find((r) => String(r[0] || '').includes('Test Cash One')) || [];
const toHand = Number(p1Row[hdr.indexOf('To hand in (AED)')]), cardCol = Number(p1Row[hdr.indexOf('Card paid of them (AED)')]);
check('the workbook\u2019s Cash to collect: p1 card 60 off, To hand in 90 — not the gross 150', cardCol === 60 && toHand === 90, j({ cardCol, toHand }));
const cd = rowsOf(full.file, 'Cash by day');
const cdh = cd.find((r) => r.includes('To hand in so far (AED)')) || [];
const p1Days = cd.filter((r) => String(r[1] || '').includes('Test Cash One'));
const soFar = Number(p1Days[p1Days.length - 1]?.[cdh.indexOf('To hand in so far (AED)')]);
check('…and Cash by day ends on the same 90, so the two sheets agree', soFar === 90, j({ soFar }));
const rmTot = rowsOf(full.file, 'Read me').find((r) => r[0] === 'To hand in (AED)')?.[1];
check('…and the Read me total is net of the card too', Number(rmTot) === r2(full.totals.toHandIn) && full.totals.card >= 60, j({ rmTot, tot: full.totals }));

/* A SHEET FILTERED to one platform takes no card off: card is placed on a
   person, not a platform, and would come off fares the sheet does not show. */
const boltOnly = await wbFor({ platform: 'uber' });
const bo = rowsOf(boltOnly.file, 'Cash to collect');
const bh = bo.find((r) => r.includes('To hand in (AED)')) || [];
const bp1 = bo.find((r) => String(r[0] || '').includes('Test Cash One')) || [];
check('a platform-filtered workbook takes no card off and says at most, with the reason',
  Number(bp1[bh.indexOf('To hand in (AED)')]) === 150 && /not taken off a filtered sheet/.test(String(bp1[bh.indexOf('About “To hand in”')] || '')),
  j(bp1));

/* CARD PAID THE NEXT MORNING for the last day's fares comes off, even when
   it is the person's only card payment (notesByPerson kept only card inside
   [from, to]). p4: cash 70 on 20 Nov, card 70 on 21 Nov just after midnight. */
await q(`INSERT INTO driver (id, full_name) VALUES (4, 'Test Cash Four')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','uc-4',4,'human:test')`);
await trip('uc-4', 'Test Cash Four', '2026-11-20', 70);
const EID4 = '784199012345674';
await q(`INSERT INTO card_id_link (emirates_id, person_id, decided_by) VALUES ($1, 4, 'test')`, [EID4]);
await q(`INSERT INTO card_payment (import_id, row_no, txn_day, fleet_id, terminal_id, amount, emirates_id)
         VALUES (1, 4, '2026-11-21', 'ecosine', 'T4', 70, $1), (1, 5, '2026-11-22', 'ecosine', 'T5', 1, NULL)`, [EID4]);
await q(`UPDATE card_import SET read_at = '2026-11-23T01:00:00Z', day_to = '2026-11-22' WHERE id = 1`);
const nm = await cardNet(q, [4], { from: '2026-11-20', to: '2026-11-20', today: '2026-11-23' });
check('card paid the next morning comes off the last day\u2019s fares, even as the person\u2019s only card payment',
  nm.by.get('4')?.on_cash === 70, j([...nm.by.entries()]));

/* THE LEDGER says AT MOST where collected cash is Bolt valued at Bolt's
   price with no Bolt order held — a ceiling, the other way from a floor. */
await q(`INSERT INTO driver (id, full_name) VALUES (5, 'Test Cash Five')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('bolt','bc-5',5,'human:test')`);
await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, effective_on, entered_by, note, entry_source)
         VALUES (5, 'Test Cash Five', 'human:test', 'cash_opening', 1, 'cash', 10, '2026-11-01', 'test', 'test', 'manual')`);
await trip('bc-5', 'Test Cash Five', '2026-11-15', 60, { platform: 'bolt' });
const led = await get('/api/ledger/exposure?from=2026-11-01&to=2026-11-30');
const p5 = (led.body?.people || []).find((p) => Number(p.person_id) === 5);
check('the ledger: Bolt cash valued at Bolt\u2019s price is AT MOST, said, and not called a floor',
  p5?.owes?.cash_basis?.is_at_most === true && p5.owes.cash_basis.is_a_floor === false
  && /a cash discount Bolt did not report/.test(p5.owes.cash_basis.at_most_reason || ''), j(p5?.owes?.cash_basis));

/* The caveat names each platform's own reason for an unpriced trip. */
await trip('bc-2', 'Test Cash Two', '2026-11-14', null, { platform: 'bolt' });
const ex2 = await get('/api/settlement/cash-exposure?from=2026-11-14&to=2026-11-14');
check('an unpriced Bolt cash trip: the caveat says Bolt sent no price, not that a platform will price it later',
  /1 on bolt: bolt sent no price for them/.test(ex2.body?.caveat || ''), ex2.body?.caveat);

await api.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

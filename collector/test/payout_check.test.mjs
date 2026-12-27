/* PAYOUT CHECK — what the variance is made of, and who reported a payout.
   ─────────────────────────────────────────────────────────────────────
   Measured on production 2026-12-25 over July to November 2026: the variance
   (3.2 to 5.6% every month, "usually timing" on the old page) is the refunds
   Uber pays back, which Expected Payout leaves out, less the VAT on Uber's
   own fee. What is left is 0.5 to 1.1% of the expected payout.

   And the small "bank payout" of January 2026 (AED 7,433.44) was Yango's
   weekly statements alone, in a column read as Uber's money.

   TAKEN OUT, AND WATCHED FAIL (2026-12-25):
     · `- (Number(r.salik) || 0)` in varianceItems (the Salik counted twice):
       checks 1 and 2;
     · `array_agg(DISTINCT p.platform …) AS payout_platforms` in
       api/reconcile_routes.js: checks 5 and 6;
     · statusOf's `period_cut` branch: check 4;
     · payouts.js checkable() without its days test (the page's headline summed
       a whole week's payout against 3 days of report): checks 7 and 8;
     · each audited day counted once, in auditSpan and in
       api/payout_routes.js: checks 10 and 11. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { varianceItems, statusOf } from '../api/public/reconcile.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

console.log('\nthe reconciling items');
const row = { delta: 29602.07, salik: 2607.94, expected_covered: 924589.58 };
const inc = { by_platform: [{ platform: 'bolt', refunds: 5 }, { platform: 'uber', refunds: 55361.14, commission_parts: { vat_on_fee: -17956.53 } }] };
{
  const i = varianceItems(row, inc);
  check('1. refunds beyond the Salik already expected, the VAT, and what is left', i.refunds === 52753.2 && i.vat === -17956.53 && i.left === -5194.6, JSON.stringify(i));
  check('2. the three add up to the variance to the fils', Math.abs(i.refunds + i.vat + i.left - row.delta) < 0.005);
  check('3. no refunds line, no items: nothing is guessed', varianceItems(row, { by_platform: [{ platform: 'uber', refunds: null }] }) === null && varianceItems(row, { failed: 'x' }) === null
    && varianceItems({ delta: null }, inc) === null);
}
check('4. an open month is never called checked', !statusOf({ ontrip_net: 1, bank_payout: 1, delta: 1, delta_pct: 1, period_cut: true }).checked);

console.log('\nsettlements: what can be checked, and the sums over it');
{
  const { checkable, checkedTotals, latestChecked, auditSpan, whyNot, sourceName } = await import('../api/public/payouts.js');
  const R = (o) => ({ platform: 'uber', fleet_id: 'ecosine', paid_on: '2026-12-21', period_start: '2026-12-14', period_end: '2026-12-20', days_with_rows: 7, period_days: 7, ...o });
  const rows = [R({ wire: 1000, calculated: 990, delta: 10, delta_pct: 1 }), R({ fleet_id: 'egari', wire: 500, calculated: 504, delta: -4, delta_pct: -0.8 }),
    R({ paid_on: '2026-02-09', wire: 163093.27, calculated: 21520.52, delta: 141572.75, delta_pct: 86.8, days_with_rows: 3 }),
    R({ platform: 'bolt', wire: 20, period_start: null, period_end: null, calculated: null, delta: null, calculated_absent: 'provider_states_no_period', days_with_rows: null, period_days: null })];
  const t = checkedTotals(rows);
  check('7. a week the report covers in part is not a comparison', !checkable(rows[2]) && whyNot(rows[2]) === 'Uber’s payout report holds 3 of the 7 days', whyNot(rows[2]));
  check('8. …so it is in no total: 6 over 2 of 4, not 141,578.75 over 3', t.n === 2 && t.rows === 4 && t.delta === 6 && t.wire === 1500 && t.delta_pct === 0.4, JSON.stringify(t));
  const l = latestChecked(rows);
  check('9. the latest payout date is both fleets added', l.on === '2026-12-21' && l.wire === 1500 && l.fleets === 2 && l.delta === 6, JSON.stringify(l));
  check('…and nothing checkable is null, never a zero variance', checkedTotals([rows[3]]).delta === null && latestChecked([rows[3]]) === null);
  const w = (fleet_id, a, b) => ({ platform: 'uber', fleet_id, period_start: a, period_end: b });
  const s = auditSpan([w('ecosine', '2026-08-01', '2026-08-31'), w('ecosine', '2026-08-02', '2026-09-01'), w('egari', '2026-08-01', '2026-08-31'), w('egari', '2026-08-02', '2026-09-01')]);
  check('10. overlapping checks count each day once: 32 days, not 124', s.days === 32 && s.fleets === 2 && s.from === '2026-08-01' && s.to === '2026-09-01', JSON.stringify(s));
  check('a source has a plain name', sourceName('REPORT_TYPE_PAYMENTS_ORGANIZATION (one-day window)') === 'Uber payment statement, one day at a time' && sourceName('fleetOwnerPortal/getPayouts') === 'Bolt payout list'
    && sourceName('LEDGER fleetOwnerPortal/getFleetBalanceDetails') === 'Bolt balance statement' && sourceName(null, 'uber') === 'Uber records');
}

console.log('\nwho reported the payout');
const db = new PGlite(); await applySchema(db);
await db.query(`INSERT INTO driver_payout_day (platform, fleet_id, driver_ext_id, driver_name, day, period_start, period_end, earnings, cash_earnings)
  VALUES ('yango','ecosine','y1','Test Driver One','2026-01-06','2026-01-05','2026-01-11',700,0),
         ('uber','ecosine','u1','Test Driver Two','2026-03-03','2026-03-03','2026-03-03',500,NULL),
         ('yango','ecosine','y1','Test Driver One','2026-03-03','2026-03-02','2026-03-08',80,0)`);
await db.query(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, status, requested_at, ended_at)
  VALUES ('uber','ecosine','t1','u1','Test Driver Two','completed','2026-01-06T08:00:00Z','2026-01-06T08:30:00Z'),
         ('uber','ecosine','t2','u1','Test Driver Two','completed','2026-03-03T08:00:00Z','2026-03-03T08:30:00Z')`);
const { get } = await mountAll(db);
const body = async (u) => { const r = await get(u); return r.body || r; };
{
  const m = await body('/api/reconcile');
  const jan = (m.rows || []).find((r) => r.m === '2026-01'), mar = (m.rows || []).find((r) => r.m === '2026-03');
  check('5. a month only Yango reported says so', JSON.stringify(jan?.payout_platforms) === '["yango"]' && Number(jan?.bank_payout) === 700, JSON.stringify(jan));
  check('6. a month both reported names both', JSON.stringify(mar?.payout_platforms) === '["uber","yango"]', JSON.stringify(mar?.payout_platforms));
  check('…and a month with a payout and no statement is not checkable, with the reason', !statusOf(jan).checked && /no (Uber )?statement/.test(statusOf(jan).word), statusOf(jan).word);
}
{
  for (const [a, b] of [['2026-08-01', '2026-08-31'], ['2026-08-02', '2026-09-01']]) {
    await db.query(`INSERT INTO payout_audit (platform, fleet_id, period_start, period_end, outcome, wires_found, wires_new) VALUES ('uber','ecosine',$1,$2,'audited',0,0)`, [a, b]);
  }
  const r = await body('/api/finance/payouts/reconcile');
  check('11. the endpoint counts each audited day once too', r.audit?.audited_days === 32, JSON.stringify(r.audit?.audited_days));
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

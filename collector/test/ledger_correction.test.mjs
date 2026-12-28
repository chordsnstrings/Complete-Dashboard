/* A WRONG ENTRY IN A DRIVER'S ACCOUNT IS UNDONE BY A SECOND ENTRY.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md stage 2; api/ledger_routes.js correctEntry;
   sql/schema_v151.sql.

   The defect. driver_ledger has carried `reverses_id` since schema_v78 and no
   route could use it: a type has one direction, so "reversing" a cash advance
   of 5,000 either failed or wrote a second advance of 5,000.

   What must hold:
   1. the correction names the entry, takes its date, and cancels it to the
      fils; both rows stay;
   2. the balance is right at EVERY date, not only after today;
   3. a figure about ONE TYPE — cash handed in, cash advanced, salary paid,
      the opening cash count — stops counting the corrected entry. Its
      correction is under another type, so a sum by type would have kept it;
   4. one entry is corrected once, a correction is not corrected, and a save
      names the amount (the step-up check reads it).

   PROVED BY REVERTING, 2026-12-25: with the `reverses_id` branch taken out of
   POST /api/ledger/entry, section 1 fails (the "correction" is refused); with
   api/where_money_routes.js reading driver_ledger instead of
   driver_ledger_standing, section 3 fails with the wrong 700 still handed in.
   The independent review of the same day: with `stands` taken out of
   api/register_routes.js, "cash taken" counts 5,800 of advances where 800
   stands; with the duplicate check reading driver_ledger, the salary typed after
   its correction is refused as "already has a Salary of 3000". */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { clearIdentityLinkCache } from '../api/identity_links.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const close = (a, b) => a != null && Math.abs(Number(a) - Number(b)) < 0.005;

const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
clearIdentityLinkCache();
/* Money given to a driver above the cost book's limit waits for a second
   person since RUN (api/ledger_ask.js, test/cash_box.test.mjs). This suite is
   about the entry itself, so the limit is out of its way. */
await q(`INSERT INTO cost_setting (key, value, effective_from, set_by, why) VALUES ('second_person_above', 100000, (now() AT TIME ZONE 'Asia/Dubai')::date, 'test', 'out of the way')`);
const { get, port } = await mountAll(db);
const post = async (body) => {
  const r = await fetch(`http://127.0.0.1:${port}/api/ledger/entry`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', 'U-1', 1, 'human')`);
const save = async (type_code, amount, day, extra = {}) => {
  const r = await post({ person_id: 1, type_code, amount, effective_on: day, entered_by: 'ahsan', note: 'for the test',
    receipt_sha: 'a'.repeat(64), dry_run: false, ...extra });
  if (!r.body.ok) throw new Error(JSON.stringify(r.body));
  return Number(r.body.entry.id);
};
const at = async (day, book) => Number((await q(`SELECT coalesce(sum(amount), 0)::float AS b FROM driver_ledger
   WHERE person_id = 1 AND book = $2 AND effective_on <= $1::date AND entry_source <> 'verification'`, [day, book]))[0].b);

console.log('\n1. the correction');
const adv = await save('cash_advance', 5000, '2026-12-02');
const keep = await save('cash_advance', 800, '2026-12-05');
const dry = await post({ reverses_id: adv, note: 'against the wrong driver', entered_by: 'ahsan' });
check('the check says what would happen and writes nothing', dry.body.ok === true && dry.body.wrote === false && dry.body.entry?.id === null
  && (await q(`SELECT count(*)::int n FROM driver_ledger`))[0].n === 2, JSON.stringify(dry.body));
check('…it names the entry, its amount, its date and the balance either side', /correcting entry \d+: cash advance of AED 5,000\.00 for Test Driver One, dated 2026-12-02/.test(dry.body.sentence || '')
  && /from AED 5,800\.00 to AED 800\.00/.test(dry.body.sentence || ''), dry.body.sentence);
check('saving without the amount is refused: the large-amount check reads it',
  (await post({ reverses_id: adv, note: 'against the wrong driver', entered_by: 'ahsan', dry_run: false })).status === 400);
check('an amount that is not the entry’s is refused, with both figures',
  /is for AED 5,000\.00, not AED 500\.00/.test((await post({ reverses_id: adv, amount: 500, note: 'wrong', entered_by: 'ahsan' })).body.refused?.[0] || ''));
const done = await post({ reverses_id: adv, amount: 5000, note: 'against the wrong driver', entered_by: 'ahsan', dry_run: false });
const [fix] = await q(`SELECT *, to_char(effective_on, 'YYYY-MM-DD') AS day FROM driver_ledger WHERE reverses_id = $1`, [adv]);
check('saved: a second entry that names the first, equal and opposite, on the same date',
  done.body.ok === true && fix && close(fix.amount, -5000) && fix.day === '2026-12-02' && fix.book === 'advance' && /^Corrects entry/.test(fix.note), JSON.stringify(fix));
check('both entries are still there', (await q(`SELECT count(*)::int n FROM driver_ledger`))[0].n === 3);

console.log('\n2. the balance, on every date');
check('before the entry, on its day, and after: the wrong advance was never owed',
  close(await at('2026-12-01', 'advance'), 0) && close(await at('2026-12-02', 'advance'), 0) && close(await at('2026-12-04', 'advance'), 0)
  && close(await at('2026-12-05', 'advance'), 800) && close(await at('2026-12-31', 'advance'), 800));
const ex = (await get('/api/ledger/exposure?person_id=1&to=2026-12-31')).body;
check('the exposure page owes 800 of advances, not 5,800', close(ex.people?.[0]?.owes?.advance, 800), JSON.stringify(ex.people?.[0]?.owes));

console.log('\n3. figures about one type');
const real = await save('cash_deposit', 300, '2026-12-03');
const wrong = await save('cash_deposit', 700, '2026-12-03', { allow_duplicate: true });
const w0 = (await get('/api/money/where?from=2026-12-01&to=2026-12-10')).body;
const office = (w) => w.places?.find((p) => p.key === 'office')?.parts?.find((x) => x.key === 'handins')?.value;
check('before the correction 1,000 reads as handed in', close(office(w0), 1000), office(w0));
await post({ reverses_id: wrong, amount: 700, note: 'typed twice', entered_by: 'ahsan', dry_run: false });
const w1 = (await get('/api/money/where?from=2026-12-01&to=2026-12-10&_=1')).body;
check('after it, the 300 that was handed in', close(office(w1), 300), office(w1));
check('…and the cash advanced is the one that stands', close(w1.places?.find((p) => p.key === 'drivers')?.parts?.find((x) => /advance/i.test(x.key))?.value ?? 800, 800),
  JSON.stringify(w1.places?.find((p) => p.key === 'drivers')));
const reg = (await get('/api/ledger/entries?type_code=cash_deposit&from=2026-12-01&to=2026-12-31')).body;
check('the cash hand-in register lists all three and totals the one that stands', reg.entries.length === 3 && close(reg.totals.cash, -300) && reg.totals.corrections === 1,
  JSON.stringify(reg.totals));
check('…each half names the other', reg.entries.find((e) => Number(e.id) === wrong)?.corrected_by != null
  && Number(reg.entries.find((e) => e.reverses_id != null)?.reverses_id) === wrong);
check('…and the per-person line counts the one hand-in', reg.by_person[0].entries === 1 && close(reg.by_person[0].back, 300), JSON.stringify(reg.by_person));
const st = (await get('/api/driver/register?person=1&from=2026-12-01&to=2026-12-31')).body;
const line = (id) => st.lines.find((l) => l.entry_id === id);
check('the driver’s own statement shows both halves, each naming the other', line(adv)?.corrected_by === Number(fix.id) && line(Number(fix.id))?.reverses_id === adv
  && line(keep)?.corrected_by === null, JSON.stringify([line(adv), line(keep)]).slice(0, 300));
const terms = st.over_window.cash_taken_terms;
check('cash taken over the window counts the advance and the hand-in that stand, not the corrected ones',
  close(terms.cash_advance, 800) && terms.cash_advance_rows === 1 && close(terms.cash_deposit, -300) && terms.cash_deposit_rows === 1
  && close(st.over_window.cash_taken, 500), JSON.stringify(terms).slice(0, 300));
check('the register says how many entries stand, beside how many it lists', reg.totals.rows === 3 && reg.totals.standing === 1, JSON.stringify(reg.totals));
const pay = await save('salary', 3000, '2026-12-01');
await post({ reverses_id: pay, amount: 3000, note: 'the wrong month', entered_by: 'ahsan', dry_run: false });
const again = await post({ person_id: 1, type_code: 'salary', amount: 3000, effective_on: '2026-12-01', entered_by: 'ahsan', note: 'typed again', receipt_sha: 'a'.repeat(64) });
check('the same salary typed after a correction is not called a duplicate of the one that was undone', again.body.ok === true, JSON.stringify(again.body.refused));
const is = (await get('/api/finance/income-statement?from=2026-12-01&to=2026-12-31')).body;
const dp = is.cost_of_revenue.lines.find((l) => l.key === 'driver_pay');
check('a salary taken back leaves driver pay NOT RECORDED, not AED 0.00', dp.value === null && /no salary has ever been recorded/.test(dp.absent_reason), JSON.stringify(dp));

console.log('\n4. what is refused');
check('the same entry corrected twice', /already corrected/.test((await post({ reverses_id: adv, note: 'again', entered_by: 'ahsan' })).body.refused?.[0] || ''));
check('a correction of a correction', /itself a correction/.test((await post({ reverses_id: Number(fix.id), note: 'undo that', entered_by: 'ahsan' })).body.refused?.[0] || ''));
check('an entry that does not exist', /no entry 99999/.test((await post({ reverses_id: 99999, note: 'nothing', entered_by: 'ahsan' })).body.refused?.[0] || ''));
check('no reason given', /what was wrong/.test((await post({ reverses_id: real, entered_by: 'ahsan' })).body.refused?.[0] || ''));
check('nobody named', (await post({ reverses_id: real, note: 'wrong amount', entered_by: 'somebody' })).status === 400);
check('a correction type picked by hand', /names the entry it undoes/.test((await post({ person_id: 1, type_code: 'correction_cash_up', amount: 10,
  effective_on: '2026-12-03', entered_by: 'ahsan', note: 'by hand' })).body.refused?.[0] || ''));

/* A correction carries the wrong entry's own date. PROVED BY REVERTING,
   2026-12-25: without the lock in correctEntry the closed month took it. */
await q(`INSERT INTO period_lock_event (month, action, by_whom) VALUES ('2026-12-01', 'closed', 'haseeb')`);
check('an entry in a closed month: reopen the month first', /December 2026 is closed/.test((await post({ reverses_id: real, note: 'wrong amount', entered_by: 'ahsan' })).body.refused?.[0] || ''));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

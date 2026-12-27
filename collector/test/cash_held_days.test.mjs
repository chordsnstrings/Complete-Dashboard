/* CASH A DRIVER HOLDS: one figure for one driver, on every page that prints it.
   ═══════════════════════════════════════════════════════════════════════════
   Written by the independent review of Stage 3 (2026-12-25). api/cash_held.js
   was the one calculation, but the driver's own page and the exposure read
   still did their own sums, and the shared one added up a whole period at once
   instead of going day by day. What was measured, each on made-up drivers:

     - 200 collected and 500 handed in: the list said 0, his own page −300;
     - a hand-in entered twice and corrected: the list 200, his own page −300,
       exposure 500, and Where the money is still said "handed in 500";
     - counted at 300, then 80 collected: the list 380, his own page 200;
     - counted twice on one day (300, then the correct 250): the list 650;
     - a hand-in on the 1st paid for cash taken on the 3rd;
     - a repayment of a salary advance lowered the cash he held;
     - 105 collected, then counted at 200: his register column said 305;
     - a second salary for one month was accepted when its day differed;
     - a hotel payment dated tomorrow took the debt off today's balance and was
       in no list of money received;
     - a paid hotel booking was still "to collect" on the Action list.

   REVERSIONS RUN, one at a time, and what failed:
     cash_held.js  a repayment not capped at the cash advance      the two repayment checks
     cash_held.js  counts of one day added together                "two counts on one day", exposure
     cash_held.js  the days walked newest first                    three "one driver" checks
     where_money_routes.js  the driver page not asked for one person   five "one driver" checks
     where_money_routes.js  "ever" said whatever the period        "says up to when"
     where_money_routes.js  paid_on up to tomorrow                 "dated tomorrow"
     where_money_routes.js  covers_to not checked                  "for rides up to tomorrow"
     ledger_routes.js  the month rule of a salary dropped          "a second salary"
     ledger_routes.js  exposure's own cash sum put back            "the exposure read"
     import_routes.js  the month rule dropped                      "a sheet cannot add one"
     register_routes.js  a column that is not the day's holding    "the register column"
     playbook_routes.js  paid bookings kept                        the two Action list checks */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const J = (x) => JSON.stringify(x);

const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
const today = (await q(`SELECT to_char((now() AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS d`))[0].d;
const back = (n) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
const { server, get, port } = await mountAll(db, { serverRoutes: false });
const post = async (path, body) => {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};

let seq = 0;
/* A driver, his cash trips [[days back, AED]] and his entries [[type, AED, days back]]. */
const SIGN = { cash_deposit: ['cash', -1], cash_opening: ['cash', 1], cash_advance: ['advance', 1], salary_advance: ['advance', 1], repayment: ['advance', -1] };
const enter = async (id, name, type, amount, ago, reverses = null) => Number((await q(
  `INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, effective_on, entered_by, note, reverses_id)
   VALUES ($1,$2,'person_id',$3,$4,$5,$6,$7::date,'tester','test entry',$8) RETURNING id`,
  [id, name, type, SIGN[type][1], SIGN[type][0], amount * SIGN[type][1], back(ago), reverses]))[0].id);
const trip = (ext, name, ago, price, o = {}) => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, distance_km, status, payment_type, price, partner_name)
   VALUES ($1,$2,'ecosine','T1',$3,$4,$5::timestamptz,10,$6,$7,$8,$9)`,
  [o.platform || 'bolt', o.id || `t${seq++}`, ext, name, `${back(ago)}T10:00:00+04:00`, o.status || 'finished', o.pay || 'cash', price, o.partner || null]);
const driver = async (name, trips, entries = []) => {
  const [d] = await q(`INSERT INTO driver (full_name) VALUES ($1) RETURNING id`, [name]);
  const id = Number(d.id); const ext = `b${id}`;
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, display_name, basis) VALUES ('bolt',$1,$2,$3,'human')`, [ext, id, name]);
  for (const [ago, price] of trips) await trip(ext, name, ago, price);
  for (const [type, amount, ago] of entries) await enter(id, name, type, amount, ago);
  return { id, name, ext };
};
const W = `from=${back(29)}&to=${today}`;
/* The four places that print it, over the same thirty days. */
const everywhere = async (p) => {
  const [list, where, page, book] = await Promise.all([get('/api/money/cash-held'), get(`/api/money/where?${W}`),
    get(`/api/driver/money-statement?person=${p.id}&${W}`), get(`/api/ledger/advance-book?person_id=${p.id}`)]);
  return [list.body.people.find((x) => Number(x.person_id) === p.id)?.with_driver,
    /* a collect list names only who still holds some */
    where.body.collect.people.find((x) => Number(x.person_id) === p.id)?.with_driver ?? 0,
    page.body.places.driver.value, book.body.rows[0]?.cash_held];
};
const same = async (what, p, want) => { const got = await everywhere(p); check(`${what}: AED ${want} on the list, Where the money is, his page and the advance book`, got.every((v) => v === want), J(got)); };

console.log('\nbefore anything is recorded');
{
  const w = (await get(`/api/money/where?${W}`)).body;
  check('with no hand-in at all, the reason says there has never been one', /no hand-in has ever been recorded/.test(w.places.find((p) => p.key === 'office').parts[0].absent_reason),
    J(w.places.find((p) => p.key === 'office')));
}

console.log('\none driver, one figure');
const over = await driver('Test Driver One', [[5, 120], [2, 80]], [['cash_deposit', 500, 1]]);
await same('200 collected and 500 handed in', over, 0);
const undone = await driver('Test Driver Two', [[5, 120], [2, 80]]);
const first = await enter(undone.id, undone.name, 'cash_deposit', 500, 1);
await enter(undone.id, undone.name, 'cash_opening', 500, 1, first);
await same('a hand-in that was corrected away', undone, 200);
const counted = await driver('Test Driver Three', [[40, 60], [5, 120], [2, 80]], [['cash_opening', 300, 3]]);
await same('counted at 300 three days ago, then 80 collected', counted, 380);
const twice = await driver('Test Driver Four', [[2, 100]], [['cash_opening', 300, 3], ['cash_opening', 250, 3]]);
await same('two counts on one day: the one entered last is the count', twice, 350);
const early = await driver('Test Driver Five', [[3, 100]], [['cash_deposit', 100, 5]]);
await same('a hand-in on the first day does not pay for cash taken later', early, 100);
const sal = await driver('Test Driver Six', [[4, 100]], [['salary_advance', 900, 6], ['repayment', 400, 2]]);
await same('a repayment of a salary advance does not lower the cash he holds', sal, 100);
const adv = await driver('Test Driver Seven', [[4, 100]], [['cash_advance', 50, 3], ['repayment', 80, 1]]);
await same('a repayment takes off the cash advance and no more', adv, 100);

const more = await driver('Test Driver Nine', [[2, 100]], [['cash_opening', 300, 10], ['cash_deposit', 500, 5]]);
await same('counted at 300, 500 handed in, then 100 collected', more, 100);

console.log('\nwhat Where the money is says about hand-ins');
{
  const w = (await get(`/api/money/where?${W}`)).body;
  const office = w.places.find((p) => p.key === 'office');
  check('With the office counts the hand-ins that stand: 500, 100 and 500, not the corrected 500', office.value === 1100, J(office));
  const old = (await get(`/api/money/where?from=${back(29)}&to=${back(8)}`)).body.places.find((p) => p.key === 'drivers');
  check('a period that ends before the first hand-in says up to when, not "ever"', new RegExp(`no hand-in is recorded up to \\d+ \\w+ 20\\d\\d`).test((old.at_most_reasons || []).join(' ')), J(old.at_most_reasons));
}

console.log('\nexposure and the register');
{
  const e = async (p) => (await get(`/api/ledger/exposure?person_id=${p.id}`)).body.people[0]?.owes?.cash;
  check('the exposure read holds the same fares for a counted driver', await e(counted) === 380 && await e(twice) === 350 && await e(more) === 100, J([await e(counted), await e(twice), await e(more)]));
  const reg = (await get(`/api/driver/register?person=${counted.id}&${W}`)).body;
  check('the register column ends where the tile stands, and is not known before the count', reg.lines.at(-1).running_cash === 380 && reg.lines.find((l) => l.kind === 'trip').running_cash === null
    && reg.opening.cash === 300, J([reg.lines.map((l) => l.running_cash), reg.opening.cash]));
}

console.log('\none salary a month');
{
  const pay = (on, amount) => post('/api/ledger/entry', { entered_by: 'haseeb', person_id: over.id, type_code: 'salary', amount, note: 'salary', effective_on: on, dry_run: false });
  const a = await pay('2026-10-31', 3000); const b = await pay('2026-10-28', 3100); const c = await pay('2026-11-30', 3100);
  check('a second salary for a month is refused whatever its day, and names the first', a.body.ok === true && b.status === 400 && b.body.duplicate?.on === '2026-10-31' && b.body.duplicate.amount === 3000, J([a.body.refused, b.body]));
  check('and the next month is accepted', c.body.ok === true, J(c.body.refused));
  const sheet = (rows) => post('/api/ledger/import/commit', { batch: `test-${seq++}`, entered_by: 'haseeb', rows });
  const row = (on, amount) => ({ person_id: undone.id, type_code: 'salary', amount, effective_on: on });
  const s1 = await sheet([{ person_id: over.id, type_code: 'salary', amount: 2500, effective_on: '2026-10-15' }]);
  const s2 = await sheet([row('2026-10-15', 2500), row('2026-10-31', 2600)]);
  check('a sheet cannot add one either, against the books or against its own rows', s1.status === 400 && s1.body.duplicate === true && s2.status === 400 && /row 2: the books already hold a salary for that month/.test(s2.body.refused[0])
    && Number((await q(`SELECT count(*)::int AS n FROM driver_ledger WHERE person_id = $1 AND type_code = 'salary'`, [undone.id]))[0].n) === 0, J([s1.body, s2.body]));
}

console.log('\nhotel payments');
{
  await trip('h1', 'Test Driver Eight', 4, 90, { platform: 'hotel', pay: 'room-charge', status: 'Completed', id: 'h-1', partner: 'Test Hotel One' });
  await trip('h1', 'Test Driver Eight', 2, 60, { platform: 'hotel', pay: 'room-charge', status: 'Completed', id: 'h-2', partner: 'Test Hotel Two' });
  const pay = (paid, to, amount) => post('/api/money/hotel-payment', { entered_by: 'haseeb', settlement_class: 'on_account', covers_from: back(5), covers_to: to, paid_on: paid, amount, dry_run: false });
  const owed = async () => (await get('/api/settlement/receivables')).body.total;
  const later = await pay(back(-1), today, 150);
  check('a payment dated tomorrow is refused, and the debt stands', later.status === 422 && /in the future/.test(J(later.body)) && await owed() === 150, J([later.status, later.body, await owed()]));
  check('so is one for rides up to tomorrow', (await pay(today, back(-1), 150)).status === 422);
  const to = async () => (await get(`/api/playbook?${W}`)).body.actions.find((a) => a.id === 'collect_receivables');
  const before = await to();
  const ok = await pay(today, back(3), 90);
  const after = await to();
  check('a recorded payment leaves the Action list: 2 accounts and 150, then 1 and 60', ok.status === 200 && before.size === 2 && before.aed_measured === 150 && after.size === 1 && after.aed_measured === 60
    && after.detail.length === 1 && after.detail[0].counterparty === 'Test Hotel Two', J([ok.status, ok.body, before.size, before.aed_measured, after?.size, after?.aed_measured, after?.detail]));
  check('and its oldest day is the oldest still unpaid', /is 2 days old/.test(after.why), after.why);
}

server.close();
console.log(`\n${fail ? '✗' : '✓'} cash_held_days: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

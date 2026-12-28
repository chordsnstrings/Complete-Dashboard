/* INVESTOR DRIVERS: NOTHING MOVES UNTIL ONE IS MARKED, THEN EVERY PART ADDS UP.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md stage 2; api/investor.js, api/investor_routes.js,
   sql/schema_v151.sql.

   1. While nobody is an Investor, every answer is the same bytes as before —
      with nobody set, with everybody set to Company, and with an investor who
      only starts after the dates asked about.
   2. Once somebody is: every driver's Net Revenue stays as it was, his part of
      it (his own row of the split) is taken out, and what is left is the
      company's; the parts add up on every platform to the fils.
   3. The fee is income by the day, whole for a whole month; an investor with
      no fee makes the line "at least"; a corrected entry stops counting.
   4. Only a signed-in person who may record costs and is shown the amount
      enters one (2026-12-28: it was whoever sets categories).
   5. Another person approves it. Until then it counts nowhere and the amount
      before it stays; a closed month keeps its income.

   PROVED BY REVERTING, 2026-12-25: with investorBlock answering an empty block
   instead of null when no day of the window is an investor's, "an investor
   until September" fails; with the investor lines left out of incomeStatement
   (investors: null always), section 2 stops on its first check;
   with feesDue reading every entry instead of the standing ones, "a corrected
   entry stops counting" fails. 2026-12-28: with FEE_COUNTS always true, with the
   CASH question out of moneyHand, and with the loop over closed months out of
   holds(), section 4 or 5 fails. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { investorDays, feesDue } from '../api/investor.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const F = (v) => Math.round(Number(v) * 100);

const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'), ('uber','U-2',2,'human')`);
let n = 0;
const trip = (platform, acct, name, plate, day, price, fee) => q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, raw)
   VALUES ($1,'ecosine',$2,$3,$4,$5,$6::timestamptz,$6::timestamptz + interval '20 minutes','completed',$7,'card','AED',$8)`,
[platform, `t${++n}`, acct, name, plate, `${day}T08:00:00Z`, price, JSON.stringify(fee == null ? {} : { uber_payments: { service_fee: fee } })]);
for (const day of ['2026-11-05', '2026-11-20']) {
  await trip('uber', 'U-1', 'Test Driver One', 'A11111', day, 100.1, -25.03);
  await trip('uber', 'U-2', 'Test Driver Two', 'A22222', day, 81.33, -20.33);
  await trip('hotel', null, 'Test Driver Three', 'A22222', day, 55, null);
  await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses)
     VALUES ('uber','ecosine',$1,'statement',0,0,0,0,5,-2.27,3)`, [day]);
  await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, tips, salik, source) VALUES ('uber','ecosine','Test Driver One','U-1',$1,5,3,'statement')`, [day]);
}
const r27 = (monthly) => Math.round((monthly * 27 / 31) * 100) / 100;
let as = null;
const HR = { kind: 'user', user: { id: 31, email: 'hr@example.test' }, access: { caps: ['drivers.categorise'] }, levels: {} };
const FIN = { kind: 'user', user: { id: 32, email: 'fin@example.test' }, access: { caps: ['cost.record', 'cost.approve'] }, levels: { CASH: 'F' } };
const FI2 = { ...FIN, user: { id: 33, email: 'fi2@example.test' } };
const { get, port } = await mountAll(db, { pre: (app) => app.use((req, _res, next) => { if (as) req.fm = as; next(); }) });
const post = async (path, body, who = HR) => {
  as = who;
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  as = null;
  return { status: r.status, body: await r.json() };
};
const ROUTES = ['/api/finance/income-statement', '/api/money/where', '/api/money/split/drivers', '/api/money/split/cars', '/api/driver/money-statement?person=1'];
const NOV = 'from=2026-11-01&to=2026-11-30';
const all = async (w = NOV) => Promise.all(ROUTES.map(async (r) => JSON.stringify((await get(`${r}${r.includes('?') ? '&' : '?'}${w}`)).body)));

console.log('\n1. nobody is an investor');
const before = await all();
check('no answer mentions investors', before.every((b) => !/investor/i.test(b)), before.find((b) => /investor/i.test(b))?.slice(0, 200));
await post('/api/driver-category', { person_ids: [1, 2], category: 'company', subcategory: 'commissioned', effective_from: '2026-01-01' });
const company = await all();
check('everybody set to Company: every answer is the same, byte for byte', company.every((b, i) => b === before[i]), ROUTES.filter((_, i) => company[i] !== before[i]).join());
await q(`INSERT INTO driver_category_change (person_id, category, effective_from, source, set_by) VALUES (1, 'investor', '2026-12-01', 'manual', 'test')`);
const later = await all();
check('an investor from December: November is the same, byte for byte', later.every((b, i) => b === before[i]), ROUTES.filter((_, i) => later[i] !== before[i]).join());

await q(`DELETE FROM driver_category_change WHERE category = 'investor'`);
await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, source, set_by) VALUES (1, 'investor', NULL, '2026-02-01', 'manual', 'test'), (1, 'company', 'commissioned', '2026-10-01', 'manual', 'test')`);
const earlier = await all();
check('an investor until September: November is the same, byte for byte', earlier.every((b, i) => b === before[i]), ROUTES.filter((_, i) => earlier[i] !== before[i]).join());
await q(`DELETE FROM driver_category_change WHERE effective_from IN ('2026-02-01','2026-10-01')`);

console.log('\n2. one driver is an investor from 16 November');
await q(`DELETE FROM driver_category_change WHERE category = 'investor'`);
const set = await post('/api/driver-category', { person_id: 1, category: 'investor', effective_from: '2026-11-16' });
check('he is set through the page’s own route', set.status === 200 && set.body.ok === true, JSON.stringify(set.body));
const old = JSON.parse(before[0]), now = JSON.parse((await all())[0]);
const splitNow = (await get(`/api/money/split/drivers?${NOV}`)).body;
check('every driver’s Net Revenue stays beside the new one, to the fils', F(now.investors.net_revenue_all_drivers) === F(old.net_revenue), JSON.stringify(now.investors));
check('the company’s is that less what he keeps', F(now.net_revenue) === F(old.net_revenue) - F(now.investors.net_revenue) && F(now.investors.net_revenue) > 0);
const his = (await get('/api/money/split/drivers?from=2026-11-16&to=2026-11-30')).body.rows.find((r) => r.person_id === 1);
check('what he keeps is his own row of the split for his investor days', F(his.net_revenue) === F(now.investors.net_revenue)
  && F(splitNow.rows.find((r) => r.person_id === 1).investor_net_revenue) === F(his.net_revenue), `${his.net_revenue} vs ${now.investors.net_revenue}`);
check('…platform by platform too', F(now.investors.by_platform.reduce((a, b) => a + b.net_revenue, 0)) === F(now.investors.net_revenue));
check('Gross Revenue, commission and the platform columns are what they were', ['gross_revenue', 'platform_commission', 'tips', 'tolls', 'refunds'].every((k) => F(now[k]) === F(old[k]))
  && JSON.stringify(now.by_platform) === JSON.stringify(old.by_platform));
check('the split still adds up to the fleet, and names the company’s part', F(splitNow.rows.reduce((a, r) => a + F(r.net_revenue) / 100, 0)) + F(splitNow.not_placed.net_revenue) === F(old.net_revenue)
  && F(splitNow.investors.company_net_revenue) === F(now.net_revenue));
const w = (await get(`/api/money/where?${NOV}`)).body;
check('Where the money is keeps every place and names the company’s part', F(w.top.earned) === F(old.net_revenue) && F(w.top.investors.company_net_revenue) === F(now.net_revenue)
  && F(w.check.unexplained) === F(JSON.parse(before[1]).check.unexplained));
/* The Income Statement's last line said the places there hold THIS Net Revenue;
   they hold every driver's. Proved by taking the sentence out again. */
check('the Income Statement says which of the two the places there add up to, and only while somebody is an investor', /add up to Net Revenue, all drivers/.test(now.bridge.note) && !/investor/i.test(old.bridge.note), now.bridge.note);

console.log('\n3. the monthly fee');
const P = '/api/driver-category/investor-fees';
/* Finance enters it and another person approves it. */
const send = (body, who = FIN) => post(P, { ...body, dry_run: false }, who); const answer = (id, a = 'approve', who = FI2, why) => post(`${P}/answer`, { id, answer: a, why, dry_run: false }, who);
const enter = async (body) => { const r = await send(body); if (r.status === 200) { const a = await answer(r.body.id); if (a.status !== 200) return a; } return r; };
check('no fee entered: the line is absent with that reason, not nought', now.investors.fees.value === null && /no monthly fee has been entered/.test(now.investors.fees.absent_reason));
check('a fee before he was an investor is refused, with the day', /not Investor on 2026-11-01/.test((await send({ person_id: 1, monthly_aed: 3000, starts_on: '2026-11-01' })).body.detail || ''));
const f1 = await enter({ person_id: 1, monthly_aed: 9000, starts_on: '2026-11-16', note: 'typed wrong' });
check('entered', f1.body.ok === true, JSON.stringify(f1.body));
const f2 = await enter({ person_id: 1, monthly_aed: 3000, starts_on: '2026-11-16', replaces_id: f1.body.id, note: 'three thousand, not nine' });
check('corrected by a second entry that names the first', f2.body.ok === true, JSON.stringify(f2.body));
const list = (await get(P)).body.people.find((x) => x.person_id === 1);
check('both stay on the page, each naming the other', list.fees.length === 2 && list.fees.find((x) => x.id === f1.body.id).replaced_by === f2.body.id
  && list.fees.find((x) => x.id === f1.body.id).stands === false && list.fees.find((x) => x.id === f2.body.id).replaces_id === f1.body.id, JSON.stringify(list));
const paid = (await get(`/api/finance/income-statement?${NOV}`)).body;
check('a corrected entry stops counting: 15 of 30 days of 3,000 is 1,500', F(paid.investors.fees.value) === 150000 && paid.investors.fees.at_least === false, JSON.stringify(paid.investors.fees));
check('the fee is income beside Net Revenue, not inside it', F(paid.net_revenue) === F(now.net_revenue) && F(paid.investors.net_revenue_and_fees) === F(now.net_revenue) + 150000);
check('one fee at a time: an overlapping one is refused, naming the entry', /already have a fee for some of those days \(entry/.test((await send({ person_id: 1, monthly_aed: 100, starts_on: '2026-12-01' })).body.detail || ''));
check('an entry is corrected once', /already corrected/.test((await send({ person_id: 1, monthly_aed: 100, starts_on: '2026-11-16', replaces_id: f1.body.id })).body.detail || ''));
await post('/api/driver-category', { person_id: 2, category: 'investor', effective_from: '2026-11-16' });
const two = (await get(`/api/finance/income-statement?${NOV}`)).body;
check('a second investor with no fee makes the line "at least", and says so', two.investors.fees.at_least === true && /1 of 2 investor drivers has no monthly fee/.test(two.investors.fees.note), JSON.stringify(two.investors.fees));
const one = (await get(`/api/finance/income-statement?${NOV}&platform=uber`)).body;
check('for one platform the fee is not split, said', one.investors.fees.value === null && /not for one fleet or one platform/.test(one.investors.fees.absent_reason));
const gone = await enter({ person_id: 1, remove: true, replaces_id: f2.body.id, note: 'he signed for December' });
check('marked a mistake: it stops counting and stays on the page', gone.body.ok === true && (await get(`/api/finance/income-statement?${NOV}`)).body.investors.fees.value === null
  && (await get(P)).body.people.find((x) => x.person_id === 1).fees.length === 3, JSON.stringify(gone.body));
{
  const who = investorDays([{ id: 1, person_id: 7, category: 'investor', effective_from: '2026-01-10', set_at: '2026-01-01' }, { id: 2, person_id: 7, category: 'company', effective_from: '2026-03-01', set_at: '2026-02-20' }]);
  const fee = [{ id: 1, person_id: 7, monthly_aed: 1000, starts_on: '2026-01-10', ends_on: null, replaces_id: null }];
  check('a whole month is the whole amount, whatever its length', feesDue(who, fee, '2026-02-01', '2026-02-28').value === 1000);
  check('part months by their days; nothing after he stops being an investor', F(feesDue(who, fee, '2026-01-01', '2026-04-30').value) === 170968);
  check('a fee whose last day has passed is not due after it', feesDue(who, [{ ...fee[0], ends_on: '2026-01-31' }], '2026-02-01', '2026-02-28').value === null);
}

/* Two people saving at once. Measured on a real Postgres, 2026-12-25: four first
   fees sent together left three in force, and four corrections of one entry gave
   one a database error. This store runs one statement at a time, so what is held
   here is the order inside one transaction: the lock, the reads, the insert. Proved by taking the lock out of api/investor_routes.js. */
{
  const said = [], real = db.transaction.bind(db);
  db.transaction = (fn) => real((t) => fn(new Proxy(t, { get: (o, k) => (k === 'query' ? (sql, p) => { said.push(sql); return o.query(sql, p); } : typeof o[k] === 'function' ? o[k].bind(o) : o[k]) })));
  const f3 = await send({ person_id: 1, monthly_aed: 3000, starts_on: '2026-12-01' });
  db.transaction = real;
  const [l, r, i] = [/pg_advisory_xact_lock/, /FROM investor_fee/, /INSERT INTO investor_fee/].map((re) => said.findIndex((x) => re.test(x)));
  check('one fee is saved under a lock: lock, read, insert, in one transaction', f3.body.ok === true && l === 0 && l < r && r < i, JSON.stringify([l, r, i, f3.body]));
}

console.log('\n4. who may');
check('not signed in: 401', (await send({ person_id: 1, monthly_aed: 1, starts_on: '2026-11-16' }, null)).status === 401);
check('signed in without the right: 403', (await send({ person_id: 1, monthly_aed: 1, starts_on: '2026-11-16' }, { ...HR, access: { caps: ['export'] } })).status === 403);

check('whoever sets categories and is not shown the amount cannot change it', (await send({ person_id: 1, monthly_aed: 1, starts_on: '2026-11-16' }, HR)).status === 403
  && (await send({ person_id: 1, monthly_aed: 1, starts_on: '2026-11-16' }, { ...FIN, levels: { CASH: 'A' } })).body.error === 'withheld');

console.log('\n5. a second person');
{
  const one = async () => (await get(P)).body.people.find((x) => x.person_id === 1); const wait = (await one()).fees.find((x) => x.waits); const DEC = 'from=2026-12-01&to=2026-12-27';
  const due = async () => (await get(`/api/finance/income-statement?${DEC}`)).body.investors.fees; const none = await due();
  check('an amount that waits counts nowhere, and the page says that it waits', wait?.monthly_aed === 3000 && wait.stands === false && (await one()).monthly_aed === null, wait);
  check('the person who entered it cannot approve it', (await answer(wait.id, 'approve', FIN)).status === 409);
  check('…nor somebody who is not shown it', (await answer(wait.id, 'approve', { ...FI2, levels: {} })).status === 403);
  check('nothing else is entered while it waits', /waits for a second person/.test((await send({ person_id: 1, monthly_aed: 5, starts_on: '2026-12-01' })).body.detail || ''));
  check('turning it down needs a reason, and then nothing has changed', (await answer(wait.id, 'refuse', FI2)).status === 400 && (await answer(wait.id, 'refuse', FI2, 'not agreed')).status === 200 && (await one()).fees.find((x) => x.id === wait.id).refused_why === 'not agreed' && F((await due()).value) === F(none.value));
  const f = await enter({ person_id: 1, monthly_aed: 3100, starts_on: '2026-12-01' }); check('approved by another person it is income', f.status === 200 && F((await due()).value) === F(r27(3100)), JSON.stringify([f.body, await due()]));
  const c = await send({ person_id: 1, monthly_aed: 6200, starts_on: '2026-12-01', replaces_id: f.body.id }); check('a correction that waits leaves the amount before it in force', c.status === 200 && (await one()).monthly_aed === 3100 && F((await due()).value) === F(r27(3100)), JSON.stringify(await due()));
  await answer(c.body.id); check('…and approved, takes its place', (await one()).monthly_aed === 6200 && F((await due()).value) === F(r27(6200)), JSON.stringify(await due()));
  await q(`INSERT INTO period_lock_event (month, action, by_whom) VALUES ('2026-11-01', 'closed', 'ahsan')`);
  const shut = await send({ person_id: 1, monthly_aed: 3000, starts_on: '2026-11-16', ends_on: '2026-11-30' }); check('a closed month keeps its income: refused, with the amount', shut.status === 409 && /November 2026 is closed, and this would change its income by AED 1,500\.00/.test(shut.body.detail), JSON.stringify(shut.body));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

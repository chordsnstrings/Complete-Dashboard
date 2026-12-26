/* THE SALE OF A CAR (docs/MASTER-PLAN.md Stage 10): api/car_sales.js,
   sql/schema_v177.sql, the line on the Income Statement, the page behind it,
   and the lists of cars that must stop holding the car.

   TAKEN OUT, TO SEE THIS FAIL (each alone):
     cost_statement.js, the line pushed after the costs  → 4, 6, 7
     car_sales.js bookedIn, always the month of the sale → 8
     car_sales.js, the closed month read as of now       → 7
     car_routes.js, saleLocked at the correction / undo  → 7
     schema_v177, 'car_end' out of car_file_keep         → 3
     car_left.js, `lx.on_day <= day` → false             → 10
     vehicle_routes.js, the filter by leftPlates         → 10
     off_road.js leftOn, an empty set                    → 11
     economics_routes.js, heldDays → windowDays          → 10
     where_money_routes.js, lostValue → 0                → 7 (EBITDA)
     off_road.js leftOn, without `until`                 → 12
     cost_routes.js month/reopen, without saleInLater    → 13
     insights.js, the sold cars left in each rule: no
       signal, the tracker stopped, the paper, idle      → 14, one check each */
import { company, counter, today, plus, first, M, E, close, why } from './company_money_world.mjs';
import { closeMonth } from './close_month.mjs';
import { linesOf } from '../api/month_close.js';
import { carDayStateTick } from '../src/car_day_state.js';
import { carsOn } from '../api/revenue_target.js';
import { loadOffRoad, leftOn } from '../api/off_road.js';
import { leftPlates } from '../src/car_file.js';

const { check, done } = counter();
const w = await company(); const { q, get, base } = w;
const cars = async (path, body, by = 'ahsan', dry = false) => { const r = await fetch(`${base}/api/cars/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, no_proof_why: 'made up', dry_run: dry, ...body }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
const r2 = (n) => Math.round(n * 100) / 100;
const NOW = first(today); const SOLD = plus(M, 9); const BOUGHT = `${Number(M.slice(0, 4)) - 2}${M.slice(4)}`;
const op = (d, k) => d.operating_costs.lines.find((l) => l.key === k);
const month = (a = M, z = E) => get(`/api/finance/income-statement?from=${a}&to=${z}`);
const page = (a = M, z = E) => get(`/api/cars/sales?from=${a}&to=${z}`);
/* The worth by hand: the price less an equal part for each day owned. */
const LIFE = days(BOUGHT, plus(BOUGHT, Math.round(5 * 365.25) - 1));
const lost = (upto, price = 100000, resale = 30000) => Math.round((price - resale) * 100 * days(BOUGHT, upto) / LIFE) / 100;
const worth = (day) => r2(100000 - lost(day));

await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10003','ecosine','Make','Model',2023,'MADEUPVIN3'), ('T10004','ecosine','Make','Model',2023,'MADEUPVIN4'), ('T10005','ecosine','Make','Model',2023,'MADEUPVIN5')`);
await w.settle();
const hold = (plate, more = {}) => cars('holding', { plate, held_as: 'owned', from_day: BOUGHT, price: '100000', life_years: '5', resale: '30000', ...more });
for (const p of ['T10001', 'T10002', 'T10003']) await hold(p);
await cars('holding', { plate: 'T10005', held_as: 'investor', owner: 'Test Investor', from_day: BOUGHT });
for (const h of await q(`SELECT id FROM car_holding WHERE needs_second AND approved_by IS NULL`)) await cars('approve', { id: Number(h.id) }, 'haseeb');

console.log('1. a month with no sale has no such line');
{
  const d = await month(); check('the statement holds its four cost lines and no fifth', !op(d, 'car_sales') && d.operating_costs.lines.length === 4, d.operating_costs.lines.map((l) => l.key));
  check('nor does the month as it would be closed', !linesOf(d).some((l) => l.key === 'car_sales'));
  const p = await page(); check('and the page says none was sold, with no figure', p.sales.length === 0 && p.line === null, p);
}

console.log('2. what a sale is refused for');
{
  const S = { plate: 'T10001', kind: 'sold', on_day: SOLD, price: '45000' };
  check('no buyer', (await cars('end', S)).status === 400);
  check('no price', (await cars('end', { ...S, price: '', to_whom: 'Test Buyer' })).status === 400);
  check('a day still to come', (await cars('end', { ...S, to_whom: 'Test Buyer', on_day: plus(today, 1) })).status === 400);
  const inv = await cars('end', { ...S, plate: 'T10005', to_whom: 'Test Buyer' }); check('a car that is an investor\u2019s is given back, not sold', inv.status === 400 && /given back and not sold/.test(why(inv)), inv);
  const pre = await cars('end', { ...S, to_whom: 'Test Buyer' }, 'ahsan', true);
  check('looking first says the worth, the loss and that it waits for a second person', pre.status === 200 && close(pre.body.worth, worth(SOLD)) && close(pre.body.gain, r2(45000 - worth(SOLD))) && pre.body.needs_second && /loss of AED/.test(pre.body.sentence), pre.body);
  check('…and writes nothing', (await q(`SELECT count(*)::int AS n FROM car_end`))[0].n === 0);
}

console.log('3. the second person');
let sale;
{
  sale = (await cars('end', { plate: 'T10001', kind: 'sold', on_day: SOLD, price: '45000', to_whom: 'Test Buyer' })).body;
  const d = await month(); const l = op(d, 'car_sales');
  check('until then the line is there and has no figure, with the reason', l && l.value === null && /waits for a second person/.test(l.absent_reason), l);
  check('\u2026and its note is a sentence', /^The price T\d+/.test(l?.note || ''), l?.note);
  const miss = await get(`/api/costs/missing?month=${M}`); const i = miss.operating.find((x) => x.kind === 'sale_waits');
  check('it is on What is missing, for a second person, and cannot be set aside', i && i.owner === 'A second person' && i.may_set_aside === false && i.record === 'record-car', i);
  check('not by the one who typed it', (await cars('approve', { end_id: sale.id }, 'Ahsan')).status === 400);
  check('by another', (await cars('approve', { end_id: sale.id }, 'haseeb')).status === 200);
  check('once', (await cars('approve', { end_id: sale.id }, 'haseeb')).status === 409);
}

console.log('4. what it won or lost');
{
  const l = op(await month(), 'car_sales'); const want = r2(45000 - worth(SOLD));
  check('the price less what the car was worth that day', close(l.value, want) && want < 0, [l.value, want]);
  const file = await get('/api/cars/file?plate=T10001'); check('the worth is the one on the car\u2019s own page', close(file.end.worth, worth(SOLD)), file.end);
  await w.save('entry', { category: 'car_sale_cost', bill_date: SOLD, service_from: SOLD, service_to: SOLD, net: '500', vat: '25', belongs_to: 'car', plate: 'T10001', description: 'Auction fee', supplier: { name: 'Test Auction', kind: 'other' }, no_proof_why: 'made up' });
  const after = await month(); const l2 = op(after, 'car_sales');
  check('less the bills it took to sell it, with their VAT', close(l2.value, r2(want - 525)), [l2.value, l2.note]);
  check('and those bills are on no other line', !(op(after, 'vehicle').parts || []).some((p) => p.category === 'car_sale_cost'));
  const p = await page(); check('the page\u2019s row and the statement\u2019s line are one figure', p.sales.length === 1 && close(p.sales[0].gain, l2.value) && close(p.line.value, l2.value) && close(p.sales[0].costs, 525), p.sales);
  check('only the car\u2019s own fleet has it', op(await get(`/api/finance/income-statement?from=${M}&to=${E}&fleet=egari`), 'car_sales') === undefined && close(op(await get(`/api/finance/income-statement?from=${M}&to=${E}&fleet=ecosine`), 'car_sales').value, l2.value));
}

console.log('5. one dirham, counted once');
{
  /* All the loss of value the statement ever took, and the sale: exactly what
     the car cost less what it sold for. */
  const y = await month(BOUGHT, today); const dep = op(y, 'vehicle').parts.find((x) => x.category === 'car_depreciation').value;
  const others = (await get(`/api/cars/profit?from=${BOUGHT}&to=${today}`)).cars; const mine = others.find((c) => c.plate === 'T10001').lines.find((l) => l.key === 'depreciation').value;
  check('its loss of value and the loss on the sale come to 45,000 less 100,000', close(r2(mine + op(y, 'car_sales').value + 525), -55000), [mine, op(y, 'car_sales').value, dep]);
  const p = await get(`/api/cars/profit?from=${M}&to=${E}`); const dc = p.columns.find((c) => c.key === 'depreciation');
  check('the cars still add up to the company line for line', close(r2(dc.cars + dc.other_plates + dc.not_placed), dc.company), dc);
  check('and the sale stands between the cars and Operating Profit, on no car', p.income.lines.some((l) => l.key === 'car_sales' && l.after) && !p.cars.some((c) => c.lines.some((l) => l.key === 'car_sales')));
}

console.log('6. a sale is corrected, never deleted');
{
  const same = await cars('end', { plate: 'T10001', kind: 'sold', on_day: SOLD, price: '45000', to_whom: 'Test Buyer', corrects: sale.id, fix_why: 'nothing really' }); check('a correction that changes nothing is refused', same.status === 409, same);
  check('one with no reason is refused', (await cars('end', { plate: 'T10001', kind: 'sold', on_day: SOLD, price: '54000', to_whom: 'Test Buyer', corrects: sale.id })).status === 400);
  const fix = await cars('end', { plate: 'T10001', kind: 'sold', on_day: SOLD, price: '54000', to_whom: 'Test Buyer', corrects: sale.id, fix_why: 'two digits were swapped' });
  check('the right price is saved and waits for the second person again', fix.status === 200 && fix.body.needs_second, fix);
  await cars('approve', { end_id: fix.body.id }, 'haseeb');
  check('the line moves by the 9,000', close(op(await month(), 'car_sales').value, r2(54000 - worth(SOLD) - 525)));
  const p = await page(); check('the first one is still there, with who corrected it and why', p.taken_back.length === 1 && p.taken_back[0].price === 45000 && p.taken_back[0].corrected && /two digits/.test(p.taken_back[0].why) && p.sales[0].corrects_id === sale.id, p.taken_back);
  let kept = 0; for (const sql of ['DELETE FROM car_end', `UPDATE car_end SET price = 1 WHERE undone_at IS NULL`, `UPDATE car_end SET approved_at = now() WHERE undone_at IS NULL`]) await q(sql).catch(() => { kept += 1; });
  check('the database deletes none, edits none, and approves none twice', kept === 3, kept);
  sale = fix.body;
}

console.log('7. in a closed month');
let closed;
{
  const shut = await closeMonth(w.post, get, M); check('the month closes with it', shut.status === 200, why(shut));
  const d = await month(); const all = d.operating_costs.lines.reduce((a, l) => a + (l.value || 0), 0);
  check('Operating Profit is Gross Profit and every line under it, this one too', d.operating_profit.value != null && close(d.operating_profit.value, r2(d.gross_profit.value + all)) && op(d, 'car_sales').state === 'complete', d.operating_profit);
  const dep = op(d, 'vehicle').parts.find((x) => x.category === 'car_depreciation').value; check('EBITDA is Operating Profit with the lost value and the sale put back', dep < 0 && close(d.ebitda.value, r2(d.operating_profit.value - dep - op(d, 'car_sales').value)), d.ebitda);
  const [snap] = await q(`SELECT statement FROM period_snapshot WHERE month = $1::date ORDER BY id DESC LIMIT 1`, [M]); closed = op(d, 'car_sales').value;
  check('and the kept month has the line', linesOf(snap.statement).find((l) => l.key === 'car_sales')?.value === closed);
  const u = await cars('undo', { what: 'end', id: sale.id, why: 'a mistake' }); check('it cannot be taken back while the month is closed', u.status === 409 && /Reopen the month/.test(why(u)), u);
  const c = await cars('end', { plate: 'T10001', kind: 'sold', on_day: SOLD, price: '50000', to_whom: 'Test Buyer', corrects: sale.id, fix_why: 'wrong again' }); check('nor corrected', c.status === 409, c);
  check('the car file of a car that is gone takes no new price', (await hold('T10001', { price: '110000' })).status === 409);
  /* Its price taken back after the close: the closed month reads the file as it stood. */
  const [h] = await q(`SELECT id FROM car_holding WHERE car_id = (SELECT car_id FROM car_plate WHERE plate = 'T10001' LIMIT 1) AND undone_at IS NULL ORDER BY id LIMIT 1`);
  await cars('undo', { what: 'holding', id: Number(h.id), why: 'made up' }); check('and what is typed about the car afterwards does not move the closed month', close(op(await month(), 'car_sales').value, closed), op(await month(), 'car_sales'));
}

console.log('8. a sale of a closed month, typed after it closed');
{
  const s = await cars('end', { plate: 'T10002', kind: 'sold', on_day: plus(M, 4), price: '70000', to_whom: 'Test Buyer' }); await cars('approve', { end_id: s.body.id }, 'haseeb');
  check('it says so, and counts in the month that is open', s.status === 200 && s.body.month === NOW && /is closed and keeps its figures/.test(JSON.stringify(s.body.checks)), s.body);
  check('the closed month does not move', close(op(await month(), 'car_sales').value, closed));
  const l = op(await month(NOW, today), 'car_sales'); check('the worth is the one at the end of the closed month, which already holds its loss to that day', close(l.value, r2(70000 - worth(E))), [l.value, r2(70000 - worth(E))]);
  const all = (await get(`/api/cars/profit?from=${BOUGHT}&to=${today}`)).cars.find((c) => c.plate === 'T10002').lines.find((x) => x.key === 'depreciation').value;
  check('so its loss of value and the sale still come to 70,000 less 100,000', close(r2(all + l.value), -30000), [all, l.value]);
}

console.log('9. a car that left without a sale');
{
  const x = await cars('end', { plate: 'T10003', kind: 'written_off', on_day: today, why: 'made-up accident' }); check('it says its worth is on no line', x.status === 200 && /on no line of the Income Statement/.test(JSON.stringify(x.body.checks)), x.body);
  const p = await page(NOW, today); check('the page lists it with that worth, apart from the sales', p.left.length === 1 && close(p.left[0].worth, worth(today)) && p.sales.every((s) => s.plate !== 'T10003'), p.left);
  check('and it moves no line', close(op(await month(NOW, today), 'car_sales').value, r2(70000 - worth(E))));
}

console.log('10. no list of cars to use holds it');
{
  const gone = ['T10001', 'T10002', 'T10003']; const has = (list) => gone.filter((p) => list.includes(p));
  const board = await get('/api/garage/off-road'); check('Off the road: not a car, working or not', board.totals.cars === 2 && !has(board.rows.map((r) => r.plate)).length, board.totals);
  const who = await get('/api/garage/people'); check('nobody is asked to be responsible for it', !has(who.rows.map((r) => r.plate)).length, who.rows.map((r) => r.plate));
  const one = await get('/api/garage/car?plate=T10001'); check('its own garage page still opens', one.plate === 'T10001' || one.car?.plate === 'T10001' || Array.isArray(one.visits), one);
  await q(`INSERT INTO vehicle_document (platform, vehicle_ext_id, doc_type, plate, fleet_id, expires_at) SELECT 'uber', 'doc-' || p, 'registration', p, 'ecosine', now() + interval '200 days' FROM unnest(ARRAY['T10001','T10002','T10003','T10004','T10005']) p`);
  const nowList = await get(`/api/vehicles/directory?from=${NOW}&to=${today}`); check('Cars, this month: gone, and the others are there', !has(nowList.map((r) => r.plate)).length && nowList.some((r) => r.plate === 'T10004'), nowList.map((r) => r.plate));
  const then = await get(`/api/vehicles/directory?from=${M}&to=${E}`); check('Cars, the month it worked in: there, with its booking', then.some((r) => r.plate === 'T10001' && Number(r.trips) === 1), then.map((r) => [r.plate, r.trips]));
  const before = await get(`/api/vehicles/directory?from=${plus(M, -40)}&to=${plus(M, -1)}`); check('…and in the history before it, working or not', before.some((r) => r.plate === 'T10001') && before.some((r) => r.plate === 'T10002'), before.map((r) => r.plate));
  const pb = await get(`/api/playbook?from=${NOW}&to=${today}`); check('Actions does not ask to put it back to work', !/T1000[123]/.test(JSON.stringify((pb.actions || []).filter((a) => a.id === 'redeploy_idle_vehicles'))), pb.actions?.find((a) => a.id === 'redeploy_idle_vehicles')?.detail);
  const asset = (await get(`/api/economics/assets?from=${M}&to=${E}`)).rows.find((r) => r.plate === 'T10001'); check('it stood idle only until it left', asset && asset.idle_days <= 9, asset && [asset.idle_days, asset.days_moved]);
  await q(`DELETE FROM car_day_state`); await carDayStateTick({ q, now: new Date() });
  const st = await q(`SELECT plate, to_char(max(day), 'YYYY-MM-DD') AS last, count(*)::int AS n FROM car_day_state GROUP BY 1 ORDER BY 1`); const last = (p) => st.find((x) => x.plate === p)?.last || null;
  check('the record of each car\u2019s days stops the day before it left', (last('T10001') == null || last('T10001') < SOLD) && last('T10004') === plus(today, -1), st);
}

console.log('11. a day\u2019s target is not shared over it');
{
  const off = await loadOffRoad(q, M); const facts = (d) => ({ carDays: new Map([[d, new Set(['T10001', 'T10003', 'T10004'])]]), offRoad: off });
  const now = carsOn(facts(plus(today, -1)), today).cars; check('a car that left today is asked for nothing today, though it earned yesterday', !now.has('T10003') && now.has('T10004'), [...now]);
  check('nor is one that left before', !now.has('T10001'));
  check('a finished month\u2019s plan does not move for a sale typed after it', carsOn(facts(plus(SOLD, -1)), SOLD).cars.has('T10001') && leftOn(off, SOLD, Infinity).has('T10001') && !leftOn(off, plus(SOLD, -1), Infinity).has('T10001'));
}
console.log('12. a plate that moved to a working car before its old car was sold');
{
  await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10006','ecosine','Make','Model',2023,'MADEUPVIN6'), ('T10007','ecosine','Make','Model',2023,'MADEUPVIN7')`); await w.settle();
  for (const p of ['T10006', 'T10007']) await hold(p, { price: '', life_years: '', resale: '' });
  const a = await cars('plate', { plate: 'T10006', new_plate: 'T10016', from_day: plus(M, 5), why: 'made up' }); const b = await cars('plate', { plate: 'T10007', new_plate: 'T10006', from_day: plus(M, 6), why: 'made up' });
  const c = await cars('end', { plate: 'T10016', kind: 'sold', on_day: plus(M, 20), price: '1000', to_whom: 'Test Buyer' }); check('the plate moved, and the old car left under its new one', a.status === 200 && b.status === 200 && c.status === 200, [a, b, c]);
  const off = await loadOffRoad(q, M); const left = leftOn(off, today, Infinity); const list = await leftPlates(q, today);
  check('a day\u2019s target goes on asking the working car', !left.has('T10006') && left.has('T10016'), [...left]); check('…and every list of cars says the same', !list.has('T10006') && list.has('T10016'), [...list.keys()]);
}
console.log('13. a late sale, and the month it was made in opened again');
{
  /* T10002 left in M and was typed after M closed, so it counts in NOW. NOW is
     closed here by hand: a month that is not over cannot be closed on the page. */
  const reopen = (m) => w.save('month/reopen', { month: m, why: 'made up' }); const plates = async (a, z) => (await page(a, z)).sales.map((s) => s.plate); const [m0, n0] = [await plates(M, E), await plates(NOW, today)];
  await q(`INSERT INTO period_lock_event (month, action, by_whom, set_aside) VALUES ($1::date, 'closed', 'test', 0)`, [NOW]);
  const no1 = await reopen(M); check('not while the month that holds the sale is closed: two closed months would have it', no1.status === 409 && /T10002/.test(why(no1)) && /first/.test(why(no1)) && !m0.includes('T10002') && n0.includes('T10002'), [no1, m0, n0]);
  const a = await reopen(NOW); const b = await reopen(M); const [m1, n1] = [await plates(M, E), await plates(NOW, today)]; check('that one first, and then the sale is back in its own month, once', a.status === 200 && b.status === 200 && m1.includes('T10002') && !n1.includes('T10002'), [a, b, m1, n1]);
}
console.log('14. nobody is sent to look for a sold car');
{
  /* The three other rules that name a car: no signal, a quiet tracker, a paper
     to renew. Each has a sold car and a car of ours in the same state. */
  const { pool } = await import('../src/db.js'); pool.query = async (t, p) => ({ rows: await q(t, p) }); const { computeInsights } = await import('../src/insights.js');
  await q(`DELETE FROM telemetry_snapshot WHERE plate = ANY($1)`, [['T10001', 'T10002', 'T10004', 'T10005']]);
  const fix = (plate, ago) => q(`INSERT INTO telemetry_snapshot (source, plate, fleet_id, captured_at, polled_at, lat, lng) VALUES ('fms', $1, 'ecosine', now() - ($2 || ' days')::interval, now() - ($2 || ' days')::interval, 25.1, 55.2)`, [plate, String(ago)]);
  await fix('T10001', 40); await fix('T10004', 40); await fix('T10002', 3); await fix('T10005', 6);
  for (const p of ['T10001', 'T10004']) await q(`INSERT INTO vehicle_document (platform, vehicle_ext_id, doc_type, plate, fleet_id, status, expires_at) VALUES ('uber', $1, 'registration', $1, 'ecosine', 'ACTIVE', now() + interval '10 days')`, [p]);
  for (const p of ['T10001', 'T10004']) await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, vin, fleet_id) VALUES ('uber', $1, $1, 'MADEUP' || $1, 'ecosine') ON CONFLICT DO NOTHING`, [`${p}`]);
  const gone = await leftPlates(q, today); check('two of the four cars left, and two are ours', gone.has('T10001') && gone.has('T10002') && !gone.has('T10004') && !gone.has('T10005'), [...gone.keys()]);
  await computeInsights({ from: M, to: today }); const named = async (code) => (await q(`SELECT entity_id FROM insight WHERE code = $1 ORDER BY 1`, [code])).map((r) => r.entity_id);
  const [dormant, stale, papers, idle] = [await named('vehicle_dormant'), await named('stale_tracker'), await named('vehicle_doc_expiring'), await named('idle_vehicle')];
  check('"no signal or booking" names our car only', dormant.includes('T10004') && !dormant.includes('T10001'), dormant); check('"the tracker stopped" names our car only', stale.includes('T10005') && !stale.includes('T10002'), stale);
  check('"renew this paper" names our car only', papers.includes('T10004') && !papers.includes('T10001'), papers); check('"neither earned nor moved" names our car only', idle.includes('T10004') && !idle.includes('T10001'), idle);
}
await w.stop();
done();

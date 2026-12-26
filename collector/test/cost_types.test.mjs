/* Cost types and Vehicle costs, on a real database engine (api/cost_types.js,
   sql/schema_v172.sql; docs/MASTER-PLAN.md section 4). Made-up company.

   PROVED BY TAKING IT OUT (run 2026-12-25), each put back after:
     · `active` read as a filter again in cost_statement.js (contextOf): "a type
       out of use keeps the month it was used in" fails;
     · `if (!t.active) continue` taken out: "…and is asked for no more" fails;
     · the garage's rows left out of /api/costs/vehicle: "the cars and the rest
       are the line" fails;
     · the line's own check left out of the change route: "a type never moves to
       another line" fails. */
import { company, counter, close, why, today, plus, M, E } from './company_money_world.mjs';

const { check, done } = counter(); const w = await company(); const { get, save, post, q, statement } = w;
const NP = { no_proof_why: 'made up' }; const W = `/api/costs/vehicle?from=${M}&to=${E}`;
const types = () => get('/api/costs/types'); const one = async (code) => (await types()).types.find((t) => t.code === code);
const vehicleLine = async (more = '') => (await statement(more)).operating_costs.lines.find((l) => l.key === 'vehicle');
const bill = (over) => save('entry', { category: 'car_cleaning', belongs_to: 'car', plate: 'T10001', fleet_id: 'ecosine', bill_date: M, service_from: M, service_to: M, net: '100', vat: '5', supplier: { name: 'Sample Wash', kind: 'other' }, invoice_number: `W-${Math.random()}`, description: 'made up', ...NP, ...over });

console.log('\n1. the list of types');
{
  const t = await types(); const all = await q('SELECT code FROM cost_category');
  check('every type is there, each with its line in words', t.types.length === all.length && t.types.every((x) => x.line_label && x.label), t.types.length);
  check('a type another page fills says so', ['charging', 'car_repair', 'car_lease', 'traffic_fine'].every((c) => t.types.find((x) => x.code === c).fixed) && !t.types.find((x) => x.code === 'car_cleaning').fixed);
}

console.log('\n2. adding one');
let code;
{
  const bare = await save('type', { label: 'Car washing contract', line: 'vehicle' }); check('it needs a reason', bare.status === 400 && /why/i.test(why(bare)), bare);
  const noline = await save('type', { label: 'Something', why: 'made up' }); check('…and a line on the Income Statement', noline.status === 400 && /line/.test(why(noline)), noline);
  const same = await save('type', { label: 'cleaning', line: 'vehicle', why: 'made up' }); check('a name already on the list is refused', same.status === 409 && /already a cost type/.test(why(same)), same);
  const feed = await save('type', { label: 'More charging', line: 'charging', why: 'made up' }); check('nobody adds a type to a line the app fills', feed.status === 400, feed);
  const dry = await post('type', { label: 'Car washing contract', line: 'vehicle', why: 'We sign one' }); check('a check adds nothing', dry.status === 200 && dry.body.dry_run && !(await types()).types.some((t) => t.label === 'Car washing contract'), dry);
  const ok = await save('type', { label: 'Car washing contract', line: 'vehicle', owner: 'Operations', due_day: '10', needs_proof: false, why: 'We sign one' }); code = ok.body.code;
  const t = await one(code); check('it is added, with who and why kept', ok.status === 200 && t?.owner === 'Operations' && t.due_day === 10 && t.needs_proof === false && t.added_by === 'ahsan' && (await types()).changes[0].why === 'We sign one', [ok, t]);
  const form = await get('/api/costs/form'); check('…and the bill form offers it', form.types.some((x) => x.code === code && x.may_type), form.types.length);
  const b = await bill({ category: code, net: '50', vat: '2.5', no_proof_why: undefined }); check('a bill of it needs no picture, and lands on Vehicle costs', b.status === 200 && close((await vehicleLine()).value, -52.5), [b, await vehicleLine()]);
  const second = await save('type', { label: 'Car washing-contract!', line: 'vehicle', why: 'Another one' }); check('two names that spell the same get two codes', second.status === 200 && second.body.code !== code, second);
}

console.log('\n3. changing one, and putting it out of use');
{
  const stay = await save('type', { code, line: 'office', why: 'made up' }); check('a type never moves to another line', stay.status === 400 && /stays on/.test(why(stay)), stay);
  const none = await save('type', { code, owner: 'Operations', why: 'made up' }); check('the same again is not a change', none.status === 400, none);
  const fix = await save('type', { code: 'car_repair', label: 'Mending', why: 'made up' }); check('a type the garage fills keeps its name', fix.status === 400 && /another page/.test(why(fix)), fix);
  const who = await save('type', { code: 'car_repair', owner: 'Workshop', why: 'New person' }); check('…but who looks after it can change', who.status === 200 && (await one('car_repair')).owner === 'Workshop', who);
  const name = await save('type', { code, label: 'Washing contract', why: 'Shorter' }); check('a type is renamed, and the old name is kept in its history', name.status === 200 && (await types()).changes.some((c) => c.category === code && c.what === 'label' && c.was === 'Car washing contract'), name);
  const big = await bill({ category: code, net: '3000', vat: '150', no_proof_why: undefined }); const wait = await save('type', { code, active: false, why: 'Ended' });
  check('it is not put out of use while a cost of it waits', big.body.needs_second && wait.status === 409 && /waits for a second person/.test(why(wait)), [big, wait]);
  await save('approve', { id: big.body.id, answer: 'refuse', why: 'made up' }, 'haseeb');
  const before = await vehicleLine(); const off = await save('type', { code, active: false, why: 'Ended' }); const after = await vehicleLine();
  check('a type out of use keeps the month it was used in', off.status === 200 && close(before.value, -52.5) && close(after.value, before.value) && after.parts.some((p) => p.category === code), [before.value, after.value]);
  check('…and is offered no more', !(await get('/api/costs/form')).types.some((t) => t.code === code) && (await bill({ category: code })).status >= 400);
  const over = await save('overhead', { category: 'office_telecom', label: 'Test lines', starts_on: today.slice(0, 7) }); const held = await save('type', { code: 'office_telecom', active: false, why: 'made up' });
  check('a type with a line expected every month stays until that line ends', over.status === 200 && held.status === 409 && /Test lines/.test(why(held)), held);
  const rent = async () => (await statement()).operating_costs.lines.find((l) => l.key === 'office').missing.filter((x) => x.category === 'office_rent').length;
  const asked = await rent(); await save('type', { code: 'office_rent', active: false, why: 'We own it' }); check('…and is asked for no more', asked === 1 && await rent() === 0, [asked, await rent()]);
  let err = null; try { await q('DELETE FROM cost_type_change'); } catch (e) { err = e.message; } check('the database keeps every change', /never edited or deleted/.test(err || ''), err);
}

console.log('\n4. Vehicle costs: by type, by month, by car');
{
  await bill({}); await bill({ plate: 'T10002', fleet_id: 'egari', net: '40', vat: '0' }); await bill({ belongs_to: 'fleet', plate: undefined, fleet_id: 'ecosine', category: 'car_tracker', net: '200', vat: '10' });
  const send = async (path, body) => (await fetch(`${w.base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...body }) })).json();
  const g = await send('/api/garage/garage', { name: 'Test Garage', kind: 'general' }); const v = await send('/api/garage/visit', { plate: 'T10001', kind: 'maintenance', work_type: 'ac', garage_id: g.id ?? g.garage?.id, in_at: `${plus(M, 3)}T08:00:00+04:00` });
  await q(`INSERT INTO garage_line (visit_id, work_type, parts, labour, vat, added_by) VALUES ($1, 'ac', 300, 100, 20, 'ahsan')`, [v.id ?? v.visit?.id]);
  const d = await get(W); const L = await vehicleLine(); const sum = (l) => l.reduce((a, x) => a + Math.round(x.value * 100), 0) / 100;
  check('the total is the Income Statement\u2019s own line', close(d.value, -L.value) && close(d.value, 52.5 + 105 + 40 + 210 + 420), [d.value, L.value]);
  check('the types add up to it', close(sum(d.types), d.value), d.types);
  check('the cars and the rest are the line', close(sum(d.cars) + (d.no_car?.value || 0), d.value) && close(d.no_car.value, 210) && close(d.cars.find((c) => c.plate === 'T10001').value, 577.5), [d.cars, d.no_car]);
  check('what is missing is the statement\u2019s own list', d.missing.length === L.missing.length && d.state === L.state, [d.missing.length, L.missing.length]);
  const p = await get(`/api/cars/profit?from=${M}&to=${E}`); const lineSum = (c) => c.lines.filter((l) => ['lease', 'depreciation', 'insurance', 'registration', 'garage', 'other'].includes(l.key)).reduce((a, l) => a + Math.round((l.value || 0) * 100), 0) / -100;
  check('each car says what Profit per car says', d.cars.every((c) => close(c.value, lineSum(p.cars.find((x) => x.plate === c.plate)))), d.cars.map((c) => c.value));
  const eg = await get(`${W}&fleet=egari`); check('one fleet is that fleet\u2019s line', close(eg.value, 40) && close(eg.value, -(await vehicleLine('&fleet=egari')).value) && eg.cars.length === 1, eg);
  const y = await get(`/api/costs/vehicle?from=${plus(M, -20)}&to=${today}`); check('over several months, the months add up to the total', y.by_month.length >= 2 && close(sum(y.by_month.filter((m) => m.value != null)), y.value), [y.by_month, y.value]);
}
done();

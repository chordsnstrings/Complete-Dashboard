/* A made-up company for the Stage 9 suites: two fleets that worked in the last
   finished month, on PGlite, with every route mounted as it ships. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';

export const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
export const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const first = (d) => `${d.slice(0, 7)}-01`;
export const E = plus(first(today), -1);   // the last day of the last finished month
export const M = first(E);                 // …and its first
export const at = (d, hm = '10:00') => `${d}T${hm}:00+04`;
export const close = (a, b) => a != null && Math.abs(a - b) < 0.005;

const NP = { no_proof_why: 'made up' };
export async function company() {
  const pg = new PGlite(); await applySchema(pg);
  const q = (t, p) => pg.query(t, p).then((r) => r.rows);
  const m = await mountAll(pg, {});
  const base = `http://127.0.0.1:${m.port}`;
  const get = async (path) => (await fetch(`${base}${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).json();
  const post = async (path, body, by = 'ahsan') => { const r = await fetch(`${base}/api/costs/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const save = (path, body, by) => post(path, { ...body, dry_run: false }, by);
  const file = async (path, bytes, about, by = 'ahsan') => { const r = await fetch(`${base}/api/costs/${path}?about=${encodeURIComponent(JSON.stringify({ by, ...about }))}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: bytes }); return { status: r.status, body: await r.json().catch(() => null) }; };
  await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10001','ecosine','Make','Model',2023,'MADEUPVIN1'), ('T10002','egari','Make','Model',2023,'MADEUPVIN2')`);
  await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two')`);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'), ('uber','U-2',2,'human')`);
  let k = 0;
  for (const [fleet, who, plate, d] of [['ecosine', 'U-1', 'T10001', M], ['egari', 'U-2', 'T10002', plus(M, 1)]]) {
    await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, raw)
       VALUES ('uber',$1,$2,$3,'Test Driver',$4,$5,$5,'completed',1000,'card','AED',$6::jsonb)`, [fleet, `x${k += 1}`, who, plate, at(d), JSON.stringify({ uber_payments: { service_fee: -250 } })]);
    await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES ('uber',$1,$2,'statement',0,750,0,0,0,0,0)`, [fleet, d]);
  }
  for (let d = M; d <= E; d = plus(d, 1)) await q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_excl_vat, cost_incl_vat) VALUES ($1,'y1',$2,10,1,1.05)`, [`c${d}`, at(d)]);
  await q(`INSERT INTO source_state (source, fleet_id, key, value) VALUES ('yocharge','-','sessions_through',$1)`, [JSON.stringify(today)]);
  const statement = (more = '') => get(`/api/finance/income-statement?from=${M}&to=${E}${more}`);
  /* The two monthly totals, and everything else set aside: what is left for a
     test to work on is what it adds itself. */
  const settle = async () => {
    const two = await save('monthly', { month: M, items: ['ecosine', 'egari'].flatMap((fleet_id) => [{ category: 'payroll_total', fleet_id, amount: 100, people: 1, ...NP }, { category: 'salik_total', fleet_id, amount: 10, ...NP }]) });
    for (const r of await q(`SELECT id FROM cost_entry WHERE needs_second AND approved_by IS NULL`)) await save('approve', { id: Number(r.id), answer: 'approve' }, 'haseeb');
    const miss = await get(`/api/costs/missing?month=${M}`);
    for (const i of [...miss.gross, ...miss.operating]) if (i.may_set_aside && !i.overhead_id) await save('set-aside', { category: i.category, month: M, fleet_id: i.fleet_id, why: 'made up' });
    return two;
  };
  return { pg, q, m, base, get, post, save, file, statement, settle, stop: () => m.close?.() };
}
export const why = (r) => r.body?.detail || r.body?.sentence || JSON.stringify(r.body);
export function counter() {
  let pass = 0; let fail = 0;
  return { check: (name, ok, got) => { if (ok) { pass += 1; console.log(`  ✓ ${name}`); } else { fail += 1; console.log(`  ✗ ${name}  got: ${JSON.stringify(got)?.slice(0, 500)}`); } },
    done: () => { console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); } };
}

/* WHO SEES WHAT ON THE DRIVER CATEGORY PAGE (FIX-STATUS DCT, the operator
   2026-12-17: "Yes let HR see both" — bookings and driver cash).
   ─────────────────────────────────────────────────────────────────────────
   Through the real gate (api/access/middleware.js identify + gate) with real
   sessions, against a real schema:
     · the HR officer, whose role holds neither bookings nor driver cash, sees
       both on GET /api/driver-category — the last trip, "drove after his last
       working day", "not yet set and driving" and what a cancelled driver
       owes — and the answer says so (`sees`);
     · the lift is the HR officer's alone: the Dispatcher (bookings, no cash)
       and the Operations manager (no cash, no HR rows) read the same route
       with the cash withheld, and their `sees` says so;
     · and it is this route's alone: the HR officer is still refused the cash
       pages, and still gets no bookings on the tiers read.
   Synthetic people only. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { accessLayer } from '../api/access/middleware.js';
import * as svc from '../api/access/service.js';
import { hashPassword } from '../api/access/crypto.js';
import { liftForRoles } from '../api/access/shape.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = (x) => JSON.stringify(x);

const pg = new PGlite();
await applySchema(pg);
const db = { query: (t, p) => pg.query(t, p) };
const q = (t, p = []) => pg.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine'),('egari','Egari') ON CONFLICT DO NOTHING`);
const [{ today: T }] = await q(`SELECT ((now() AT TIME ZONE 'Asia/Dubai')::date)::text AS today`);
const d = (n) => new Date(Date.parse(`${T}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/* p1: cancelled, drove after his last day, owes AED 300. p2: driving, not set. */
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Access One'), (2, 'Test Access Two')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','ua-1',1,'human:test'), ('uber','ua-2',2,'human:test')`);
for (const [ext, day] of [['ua-1', d(-25)], ['ua-1', d(-5)], ['ua-2', d(-3)]]) {
  await q(`INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed) VALUES ($1, $2::date, 'ecosine', '{uber}', 2, 2)`, [ext, day]);
}
await q(`INSERT INTO driver_category_change (person_id, category, effective_from, last_working_day, cancelled_on, cancel_reason, set_by)
         VALUES (1, 'cancelled', $1::date, $2::date, $1::date, 'resigned', 'test')`, [d(-15), d(-20)]);
await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, effective_on, entered_by, note, entry_source)
         VALUES (1, 'Test Access One', 'human:test', 'cash_advance', 1, 'advance', 300, $1::date, 'test', 'test', 'manual')`, [d(-30)]);

const layer = accessLayer({ db });
const { port } = await mountAll(pg, { pre: (app) => { app.use(layer.identify); app.use(layer.gate); } });
const base = `http://127.0.0.1:${port}`;
await svc.setConfig(db, 'mfa', 'none', null);
const cfg = await svc.getConfig(db, { fresh: true });
async function person(email, role) {
  const u = await svc.createUser(db, { email, name: `Test ${role}`, status: 'active', passwordHash: hashPassword('a long enough test password') });
  await svc.createGrant(db, { userId: u.id, roleCode: role, fleets: null, reason: 'test' });
  const s = await svc.createSession(db, { userId: u.id, mfaOk: true, cfg });
  return { cookie: `fm_sid=${s.token}` };
}
const HRO = await person('hr@example.test', 'HRO');
const DSP = await person('dispatch@example.test', 'DSP');
const OPS = await person('ops@example.test', 'OPS');
const get = async (who, path) => {
  const r = await fetch(base + path, { headers: { cookie: who.cookie } });
  let body = null; try { body = await r.json(); } catch { /* not json */ }
  return { status: r.status, body };
};
const rowOf = (b, id) => (b?.rows || []).find((r) => r.person_id === id);

/* ── the HR officer ───────────────────────────────────────────────────── */
const hr = await get(HRO, `/api/driver-category?_=${Math.random()}`);
const h1 = rowOf(hr.body, 1); const h2 = rowOf(hr.body, 2);
check('the HR officer reads the list', hr.status === 200 && h1 && h2, `${hr.status} ${j(hr.body).slice(0, 200)}`);
check('…and sees bookings here: the last trip, drove-after, not-yet-set-and-driving',
  h1?.last_trip === d(-5) && h1.flags.drove_after?.days === 1 && h2?.flags.not_set === true, j([h1, h2]));
check('…and driver cash here: what the cancelled driver owes', h1?.flags.owes?.state === 'owes' && h1.flags.owes.amount === 300, j(h1?.flags.owes));
check('…and the answer says so', hr.body?.sees?.BK === true && hr.body.sees.CASH === true && hr.body.sees.HR === true, j(hr.body?.sees));
check('…with nothing of bookings or cash marked withheld', !hr.body?._withheld?.BK && !hr.body?._withheld?.CASH, j(hr.body?._withheld));

/* ── other roles keep their own levels ────────────────────────────────── */
const ds = await get(DSP, `/api/driver-category?_=${Math.random()}`);
const s1 = rowOf(ds.body, 1);
check('the Dispatcher reads the list with bookings (his role holds them) but NO driver cash',
  ds.status === 200 && s1?.last_trip === d(-5) && s1.flags.owes == null && ds.body.sees.CASH === false, j([ds.status, s1?.flags, ds.body?.sees]));
const op = await get(OPS, `/api/driver-category?_=${Math.random()}`);
const o1 = rowOf(op.body, 1);
check('the Operations manager: no driver cash and no HR rows, said in `sees`',
  op.status === 200 && o1?.flags.owes == null && op.body.sees.CASH === false && op.body.sees.HR === false, j([op.status, o1?.flags.owes, op.body?.sees]));

/* ── this route's alone ───────────────────────────────────────────────── */
const exp = await get(HRO, `/api/ledger/exposure?_=${Math.random()}`);
check('the HR officer is still refused the cash pages (the lift is this route\u2019s only)', exp.status === 403, `${exp.status} ${j(exp.body).slice(0, 160)}`);
check('…and the history route lifts nothing (it carries no bookings or cash to lift)',
  (await get(HRO, `/api/driver-category/1/history?_=${Math.random()}`)).status === 200);

/* ── the rule itself ──────────────────────────────────────────────────── */
const entry = { subject: 'ID', liftForRoles: { HRO: { BK: 'ID', CASH: 'ID' } } };
check('a role-scoped lift raises only for the role it names', j(liftForRoles({ ID: 'F' }, entry, ['DSP'])) === j({ ID: 'F' })
  && j(liftForRoles({ ID: 'F' }, entry, ['HRO'])) === j({ ID: 'F', BK: 'F', CASH: 'F' }));
check('…never above the reader\u2019s level of the subject', j(liftForRoles({ ID: 'M' }, entry, ['HRO'])) === j({ ID: 'M', BK: 'M', CASH: 'M' }));
check('…never lowers', liftForRoles({ ID: 'M', CASH: 'F' }, entry, ['HRO']).CASH === 'F');
check('…and never to a class that is not the subject', j(liftForRoles({ ID: 'F' }, { subject: 'ID', liftForRoles: { HRO: { CASH: 'EARN' } } }, ['HRO'])) === j({ ID: 'F' }));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

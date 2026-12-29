/* BLOCK UBER CASH TRIPS, MADE UP — for the practice server (mockapi.mjs) and the
   browser suite (test/cash_stop_page.test.mjs).
   ─────────────────────────────────────────────────────────────────────────
   As mock_shift.mjs: THE ROUTES ARE THE REAL ONES over a small made-up fleet in a
   database in memory, built the first time one of these addresses is asked for.
   One driver or more on each of the four lists, one who is only over on Bolt, and
   one block that is over. Nobody is real and nothing can reach Uber. */
import { dubaiDay } from './api/public/tz.js';

const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

async function build(people) {
  const [{ PGlite }, { applySchema }, { pgliteTx }, { default: express }, { cashStopRoutes }] = await Promise.all([import('@electric-sql/pglite'), import('./test/schema.mjs'), import('./api/tx.js'), import('express'), import('./api/cash_stop_routes.js')]);
  const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows); const today = dubaiDay();
  /* name, fleet, AED a day on Uber for how many days, the platforms beside it, AED handed in yesterday, the block: hours ago */
  const P = [...people.filter((p) => p.person_id).slice(0, 5), ...Array.from({ length: 5 }, (_, i) => ({ person_id: 131 + i, name: `Driver ${i + 31}` }))].map((p, i) => ({ id: p.person_id, name: p.name, ext: `U-C${i + 1}`, fleet: i % 3 === 2 ? 'egari' : 'ecosine' }));
  const plan = [[300, 6, 0, 0, null], [220, 5, 60, 0, null], [600, 2, 0, 0, null], [260, 7, 0, 0, 30], [250, 6, 0, 0, 28], [240, 6, 0, 1200, 50], [90, 5, 0, 0, null], [0, 0, 400, 0, null], [310, 9, 0, 0, null], [280, 4, 40, 0, null]];
  for (const [i, p] of P.entries()) {
    const [uber, days, bolt, hand, ago] = plan[i];
    await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [p.id, p.name]);
    for (const pl of ['uber', 'bolt']) await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ($1, $2, $3, 'human')`, [pl, `${p.ext}-${pl}`, p.id]);
    const trip = (pl, k, at, price) => q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, distance_km, status, payment_type, price) VALUES ($1, $2, $3, $4, $5, $6, $7, 12, 'completed', 'cash', $8)`, [pl, `C-${p.ext}-${pl}-${k}`, p.fleet, `C1002${i}`, `${p.ext}-${pl}`, p.name, at, price]);
    /* The blocked ones stop two days ago, but for the fifth, who took one an hour ago. */
    const last = ago == null ? 1 : 3;
    for (let k = 0; k < days; k += 1) await trip('uber', k, `${plus(today, -last - k)}T11:20:00+04:00`, uber);
    if (bolt) for (let k = 0; k < 4; k += 1) await trip('bolt', k, `${plus(today, -1 - k)}T15:20:00+04:00`, bolt);
    if (i === 4) await trip('uber', 'late', new Date(Date.now() - 36e5).toISOString(), 45);
    if (hand) await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, entered_by, note) VALUES ($1, $2, 'manual', 'cash_deposit', -1, 'cash', $3, 'cash', $4, 'ahsan', 'made up')`, [p.id, p.name, -hand, plus(today, -1)]);
    if (ago != null) await q(`INSERT INTO cash_stop (person_id, fleet_id, limit_aed, held_aed, blocked_by, blocked_at) VALUES ($1, $2, 1000, $3, 'haseeb', now() - $4 * interval '1 hour')`, [p.id, p.fleet, uber * days, ago]);
  }
  await q(`INSERT INTO cash_stop (person_id, fleet_id, limit_aed, held_aed, blocked_by, blocked_at, allowed_by, allowed_at) VALUES ($1, 'ecosine', 1000, 1240, 'haseeb', now() - interval '9 days', 'hossam', now() - interval '7 days')`, [P[0].id]);
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { if (!req.get('x-practice-unsigned')) req.fm = { kind: 'user', user: { id: 1, email: 'practice@example.test' } }; next(); });
  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { console.error('[mock_cash_stop]', String(e.message).slice(0, 300)); if (!res.headersSent) res.status(500).json({ error: 'server', detail: String(e.message).slice(0, 200) }); });
  cashStopRoutes(app, { q, wrap, tx: pgliteTx(pg) }); return app;
}

let made = null;
/* Named one by one: test/mockapi.test.mjs reads these lines. */
export function mountCashStopMocks(app, { people = [] } = {}) {
  const real = async (req, res, next) => { try { made = made || build(people); (await made)(req, res, next); } catch (e) { made = null; next(e); } };
  app.get('/api/cash-stop', real); app.post(/^\/api\/cash-stop/, real);
}

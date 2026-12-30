/* THE CALL BUTTONS, WHO HAS A CAR AND THE NOTES OF A SHIFT, MADE UP — for the
   practice server (mockapi.mjs) and the browser suites (test/reach_page.test.mjs).
   ─────────────────────────────────────────────────────────────────────────
   As mock_shift.mjs: THE ROUTES ARE THE REAL ONES over a small made-up fleet in a
   database in memory, built the first time one of these addresses is asked for.
   Every made-up driver has a number but the last three, two share one, and the
   plates are the practice server's own. Nobody is real and no number rings. */
import { dubaiDay } from './api/public/tz.js';
import { seedLate, practiceLate } from './mock_late.mjs';

async function build({ people, plates, named = [], drivers = [] }) {
  const [{ PGlite }, { applySchema }, { pgliteTx }, { default: express }, { reachRoutes }] = await Promise.all([import('@electric-sql/pglite'), import('./test/schema.mjs'), import('./api/tx.js'), import('express'), import('./api/reach_routes.js')]);
  const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows); const ago = (m) => new Date(Date.now() - m * 6e4).toISOString(); const today = dubaiDay();
  const all = people.filter((p) => p.person_id); const number = (i) => `+9715000${String(1000 + i).padStart(5, '0')}`;
  for (const [i, p] of all.entries()) {
    await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [p.person_id, p.name]); const ids = p.account_ids?.length ? p.account_ids : [`U-R${p.person_id}`];
    for (const [k, a] of ids.entries()) { const pl = p.platforms?.[k] || 'uber'; await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ($1, $2, $3, 'human') ON CONFLICT DO NOTHING`, [pl, a, p.person_id]);
      if (k === 0 && i < all.length - 3) await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`, [pl, a, i % 3 === 2 ? 'egari' : 'ecosine', p.name, number(i === 4 ? 3 : i)]); }
  }
  /* Made-up drivers of another practice list who only need a number to ring. */
  for (const [i, p] of named.entries()) { await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [p.person_id, p.name]); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', $1, $2, 'human') ON CONFLICT DO NOTHING`, [`U-N${p.person_id}`, p.person_id]);
    await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone) VALUES ('uber', $1, 'ecosine', $2, $3) ON CONFLICT DO NOTHING`, [`U-N${p.person_id}`, p.name, number(500 + i)]); }
  for (const [i, c] of plates.entries()) {
    await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ($1, $2, 'Tesla', 'Model Y', 2024, $3) ON CONFLICT DO NOTHING`, [c, i % 3 === 2 ? 'egari' : 'ecosine', `MADEUPVINREACH${String(i).padStart(3, '0')}`]);
    const p = all[i % all.length]; if (!p) continue;
    if (i !== 5) await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at, status) VALUES ('uber', $1, 'ecosine', $2, $3, $4, $5, $6, 'completed')`, [`REACH-${i}`, c, p.account_ids?.[0] || `U-R${p.person_id}`, p.name, ago(95), ago(60)]);
    await q(`INSERT INTO telemetry_snapshot (plate, fleet_id, source, captured_at, polled_at, lat, lng, speed) VALUES ($1, 'ecosine', 'fms', $2, now(), $3, $4, 0)`, [c, ago(3 + i), 25.2 + i / 100, 55.27 + i / 100]);
    if (i < 2) { const [car] = await q(`INSERT INTO car (vin) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id`, [`MADEUPVINREACH${String(i).padStart(3, '0')}`]); if (car) await q(`INSERT INTO car_handover (car_id, plate, fleet_id, at, to_person, km, unsigned_why, entered_by) VALUES ($1, $2, 'ecosine', $3, $4, $5, 'made up', 'ahsan')`, [car.id, c, ago(200), p.person_id, 84210 + i]); }
  }
  if (all[1]) await q(`INSERT INTO driver_call (person_id, result, about, on_day, words, called_by, called_at) VALUES ($1, 'no_answer', 'late', $2::date, NULL, 'haseeb', $3)`, [all[1].person_id, today, ago(2)]);
  await seedLate(q, drivers);
  await q(`INSERT INTO shift_note (words, still_open, written_by, written_at) VALUES ('Two cars wait for tires at the garage. The parking key is with the guard.', $1::jsonb, 'haseeb', $2)`, [JSON.stringify([{ key: 'late_now', text: '3 drivers are late and not seen', count: 3 }]), ago(300)]);
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { if (req.get('x-practice-signed')) req.fm = { kind: 'user', user: { id: 1, email: 'practice@example.test' } }; next(); });
  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { console.error('[mock_reach]', String(e.message).slice(0, 300)); if (!res.headersSent) res.status(500).json({ error: 'server', detail: String(e.message).slice(0, 200) }); });
  reachRoutes(app, { q, wrap, tx: pgliteTx(pg) }); app.late = (day) => practiceLate(q, day); return app;
}

let made = null;
/* Named one by one: test/mockapi.test.mjs reads these lines. */
export function mountReachMocks(app, fleet = { people: [], plates: [], named: [], drivers: [] }) {
  const real = async (req, res, next) => { try { made = made || build(fleet); (await made)(req, res, next); } catch (e) { made = null; next(e); } };
  app.get('/api/contacts', real); app.get('/api/cars/known', real); app.get('/api/calls', real); app.get('/api/shift-notes', real);
  /* Late starts asks the same database who is late (mockapi.mjs /api/online-time). */
  app.set('practice-late', async (day) => { try { made = made || build(fleet); return (await made).late(day); } catch (e) { made = null; throw e; } });
  app.post(/^\/api\/calls/, real); app.post(/^\/api\/shift-notes/, real);
}

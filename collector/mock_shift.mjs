/* THE SHIFT PLAN, WRITTEN TEXTS AND COMPLAINTS, MADE UP — for the practice server
   (mockapi.mjs) and the browser suite (test/shift_texts_desk_page.test.mjs).
   ─────────────────────────────────────────────────────────────────────────
   As mock_pay.mjs: THE ROUTES ARE THE REAL ONES over a small made-up fleet in a
   database in memory, because a copy of the answers written by hand would have to
   know every refusal and would drift from it. One database for the three parts
   (mock_texts.mjs and mock_desk.mjs ask here for it), built the first time one of
   these addresses is asked for. Everything posted works until the process ends.

   NO TEXT CAN LEAVE FROM HERE. The routes only write rows into this database; what
   sends them is the collector worker, which never sees it.

   The cars are the practice server's own eight and six more; the people are its
   five and 21 numbered ones, twelve of them with no work of late. Nobody is real. */
import { dubaiDay } from './api/public/tz.js';

const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const at = (d, hm) => `${d}T${hm}:00+04:00`;
const PLATES = ['L45235', 'L12615', 'L46174', 'L40971', 'L94178', 'L36397', 'L76098', 'L82923', 'X10021', 'X10022', 'X10023', 'X10024', 'X10025', 'X10026'];

async function build(people) {
  const [{ PGlite }, { applySchema }, { pgliteTx }, { default: express }, { shiftRoutes }, { textRoutes }, { deskRoutes }] = await Promise.all([import('@electric-sql/pglite'), import('./test/schema.mjs'), import('./api/tx.js'), import('express'), import('./api/shift_routes.js'), import('./api/text_routes.js'), import('./api/desk_routes.js')]);
  const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows); const today = dubaiDay();
  const P = [...people.filter((p) => p.person_id).slice(0, 5), ...Array.from({ length: 21 }, (_, i) => ({ person_id: 101 + i, name: `Driver ${i + 9}` }))].map((p, i) => ({ id: p.person_id, name: p.name, ext: `U-S${i + 1}`, fleet: i % 4 === 3 ? 'egari' : 'ecosine', i }));
  const J = JSON.stringify(P); const C = JSON.stringify(PLATES.map((plate, i) => ({ plate, fleet: i % 4 === 3 ? 'egari' : 'ecosine', i })));
  await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) SELECT x.plate, x.fleet, CASE WHEN x.i % 2 = 0 THEN 'Tesla' ELSE 'BYD' END, CASE WHEN x.i % 2 = 0 THEN 'Model Y' ELSE 'Han' END, 2024, 'MADEUPS' || x.i FROM jsonb_to_recordset($1::jsonb) AS x(plate text, fleet text, i int)`, [C]);
  await q(`INSERT INTO driver (id, full_name) SELECT x.id, x.name FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, name text)`, [J]);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) SELECT 'uber', x.ext, x.id, 'human' FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, ext text)`, [J]);
  await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, fleet_id, full_name) SELECT 'uber', x.ext, x.fleet, x.name FROM jsonb_to_recordset($1::jsonb) AS x(ext text, fleet text, name text)`, [J]);
  await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone, licence_expires) SELECT 'uber', x.ext, x.fleet, x.name, CASE WHEN x.i = 6 THEN NULL ELSE '05000000' || lpad((x.i + 1)::text, 2, '0') END, $2::date + CASE WHEN x.i = 11 THEN -12 ELSE 200 + x.i END FROM jsonb_to_recordset($1::jsonb) AS x(ext text, fleet text, name text, i int)`, [J, today]);
  await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) SELECT x.id, 'company', 'commissioned', $2::date - 300, 'ahsan' FROM jsonb_to_recordset($1::jsonb) AS x(id bigint)`, [J, today]);
  /* Nine days of bookings: the first eight drivers on their cars by day, three
     others on the first three cars by night, one nobody saw since. */
  const trips = []; const id = (d, p, k) => `S-${d}-${p.i}-${k}`;
  for (let b = 9; b >= 0; b -= 1) for (const p of P) { if (p.i > 11 || (p.i + b) % 7 === 0) continue; const d = plus(today, -b); const night = p.i >= 8; const plate = PLATES[night ? p.i - 8 : p.i];
    for (const [k, h] of (night ? ['19:20', '21:05', '23:40'] : ['07:15', '09:40', '12:30', '15:10']).entries()) if (Date.parse(at(d, h)) < Date.now()) trips.push({ x: id(d, p, k), fleet: p.fleet, ext: p.ext, name: p.name, plate, t: at(d, h) }); }
  await q(`INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, pickup_addr, dropoff_addr) SELECT 'uber', x.x, x.fleet, x.ext, x.name, x.plate, x.t::timestamptz, x.t::timestamptz + interval '35 minutes', 'completed', 'Made up street 1', 'Made up street 2' FROM jsonb_to_recordset($1::jsonb) AS x(x text, fleet text, ext text, name text, plate text, t text)`, [JSON.stringify(trips)]);
  await q(`INSERT INTO collection_run (source, status, finished_at) VALUES ('uber', 'ok', now() - interval '20 minutes')`);
  /* One car in the garage, one with a paper that ran out, one driver away. */
  await q(`INSERT INTO garage (id, name, kind, created_by) VALUES (1, 'Practice garage', 'body', 'ahsan')`);
  await q(`INSERT INTO garage_visit (plate, kind, garage_id, work_type, reason, state, in_at, expected_back, opened_by) VALUES ($1, 'maintenance', 1, 'service', 'made up', 'in_garage', $2, $3, 'ahsan')`, [PLATES[12], at(plus(today, -2), '10:00'), plus(today, 3)]);
  await q(`INSERT INTO vehicle_document (platform, vehicle_ext_id, plate, fleet_id, doc_type, status, expires_at) VALUES ('uber', 'V-14', $1, 'ecosine', 'Vehicle Registration', 'EXPIRED', $2)`, [PLATES[13], at(plus(today, -6), '00:00')]);
  await q(`INSERT INTO person_absence (person_id, kind, from_day, to_day, entered_by) VALUES ($1, 'annual_leave', $2, $3, 'ahsan')`, [P[12].id, plus(today, -1), plus(today, 5)]);
  const plan = []; for (const [b, list] of [[-1, [0, 1, 2, 3, 4, 5, 8, 9]], [0, [0, 1, 2, 3, 4, 8]]]) for (const i of list) plan.push({ day: plus(today, b), shift: i >= 8 ? 'night' : 'day', plate: PLATES[i >= 8 ? i - 8 : i === 4 && b < 0 ? 9 : i], fleet: P[i].fleet, id: P[i].id });
  await q(`INSERT INTO shift_plan (day, shift, plate, fleet_id, person_id, how, entered_by) SELECT x.day::date, x.shift, x.plate, x.fleet, x.id, 'last', 'ahsan' FROM jsonb_to_recordset($1::jsonb) AS x(day text, shift text, plate text, fleet text, id bigint)`, [JSON.stringify(plan)]);
  await q(`INSERT INTO usual_car (person_id, plate, shift, fleet_id, entered_by) SELECT x.id, x.plate, 'day', x.fleet, 'ahsan' FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, plate text, fleet text)`, [JSON.stringify(P.slice(0, 4).map((p, i) => ({ id: p.id, plate: PLATES[i], fleet: p.fleet })))]);
  /* Three texts: one that went out, one a second person has to read, one stopped. */
  const text = async (o) => { const [t] = await q(`INSERT INTO person_text (message_text, parts, to_kind, people, with_number, written_by, written_at, needs_second) VALUES ($1, 1, $2, $3, $3, $4, now() - $5::interval, $6) RETURNING id`, [o.words, o.kind, o.to.length, o.by, o.ago, !!o.second]);
    for (const p of o.to) { const [m] = o.second ? [{ id: null }] : await q(`INSERT INTO sms_outbox (kind, dedupe_key, person_id, fleet_id, destination, message_text, status, sent_at, provider_status, detail) VALUES ('person_text', $1, $2, $3, '971500000000', $4, 'sent', now() - $5::interval, 'Delivered', '{}') RETURNING id`, [`person_text:${t.id}:${p.id}`, p.id, p.fleet, o.words, o.ago]);
      await q(`INSERT INTO person_text_to (text_id, person_id, sms_id) VALUES ($1, $2, $3)`, [t.id, p.id, m.id]); } return t.id; };
  await text({ words: 'The office is open until 20:00 today. Bring your handover paper.', kind: 'planned', to: P.slice(0, 4), by: 'operations@example.test', ago: '3 days' });
  await text({ words: 'The parking at the office is closed on Friday. Use the street behind it.', kind: 'fleet', to: P.slice(0, 24), by: 'operations@example.test', ago: '2 hours', second: true });
  /* Complaints: a late one, a found item nobody has fetched, a new one, a closed one. */
  const [t0] = trips.filter((t) => t.t.startsWith(plus(today, -3))); const one = async (o) => { const [c] = await q(`INSERT INTO complaint (kind, reported_by, channel, reported_at, happened_at, words, passenger_name, passenger_contact, item, item_where, platform, booking, plate, person_id, fleet_id, follow_by, due_on, entered_by, entered_at, outcome, closed_words, closed_by, closed_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'ecosine', $15, $16, 'ahsan', $4, $17, $18, $19, $20) RETURNING id`,
    [o.kind, o.from, o.channel, at(plus(today, -o.ago), '10:05'), o.when || null, o.words, o.name || null, o.phone || null, o.item || null, o.where || null, o.booking ? 'uber' : null, o.booking || null, o.plate || null, o.person || null, o.follow, plus(today, o.due), o.outcome || null, o.closed || null, o.outcome ? 'haseeb' : null, o.outcome ? new Date().toISOString() : null]);
    for (const s of [['recorded', null, null], ...(o.steps || [])]) await q(`INSERT INTO complaint_step (complaint_id, by, what, now_is, words) VALUES ($1, 'ahsan', $2, $3, $4)`, [c.id, s[0], s[1], s[2]]); };
  await one({ kind: 'lost_item', from: 'passenger', channel: 'phone', ago: 3, when: t0?.t, words: 'Left a phone on the back seat and calls every day.', name: 'Test Passenger', phone: '0500000099', item: 'A black phone in a red case', where: 'office', booking: t0?.x, plate: t0?.plate, person: P.find((p) => p.ext === t0?.ext)?.id, follow: 'Haseeb', due: -1, steps: [['note', null, 'The driver brought it to the office.'], ['item', 'At the office', null]] });
  await one({ kind: 'driving', from: 'hotel', channel: 'email', ago: 1, when: at(plus(today, -1), '09:40'), words: 'The guest says the car drove too fast on the way to the airport.', plate: PLATES[1], person: P[1].id, follow: 'Ahsan', due: 2 });
  await one({ kind: 'car', from: 'driver', channel: 'in_person', ago: 0, words: 'The back seat belt sticks.', plate: PLATES[2], follow: 'Hossam', due: 0 });
  await one({ kind: 'price', from: 'passenger', channel: 'platform', ago: 6, words: 'Paid for a toll that was not on the way.', plate: PLATES[0], person: P[0].id, follow: 'Haseeb', due: -3, outcome: 'not_justified', closed: 'The gate is on the way and the crossing is on the statement.' });
  const app = express(); app.use(express.json());
  /* A text needs a signed-in person. The practice server is one, unless a suite
     says it is not. */
  app.use((req, _res, next) => { if (!req.get('x-practice-unsigned')) req.fm = { kind: 'user', user: { id: 1, email: 'practice@example.test' } }; next(); });
  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { console.error('[mock_shift]', String(e.message).slice(0, 300)); if (!res.headersSent) res.status(500).json({ error: 'server', detail: String(e.message).slice(0, 200) }); });
  const deps = { q, wrap, tx: pgliteTx(pg) }; shiftRoutes(app, deps); textRoutes(app, deps); deskRoutes(app, deps);
  return app;
}

let made = null;
export const realOver = (people) => (req, res, next) => {
  made = made || build(people);
  made.then((a) => a(req, res, next), (e) => { made = null; console.error('[mock_shift]', e.message.slice(0, 400)); res.status(500).json({ error: 'mock', detail: String(e.message).slice(0, 300) }); });
};

/* Named one by one: test/mockapi.test.mjs reads these lines. */
export function mountShiftMocks(app, { people = [] } = {}) {
  const real = realOver(people);
  app.get('/api/shift/day', real); app.get('/api/shift/week', real); app.get('/api/shift/changes', real); app.get('/api/shift/settings', real); app.get('/api/export/shift-plan.xlsx', real);
  app.post(/^\/api\/shift\//, real);
}

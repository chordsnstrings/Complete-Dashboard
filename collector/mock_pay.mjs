/* PAY, SALIK PER DRIVER AND FINES, MADE UP — every /api/pay, /api/salik and
   /api/fines route the pages call, for the practice server (mockapi.mjs) and
   the browser suites (test/pay_pages.test.mjs).
   ─────────────────────────────────────────────────────────────────────────
   THE ROUTES HERE ARE THE REAL ONES, over a small made-up fleet in a database
   in memory (PGlite). A copy of the answers written by hand would have to know
   the steps, the limits, the ladder of 4.3 and what a run writes, and would
   drift from every one of them; this cannot. It costs about four seconds, so it
   is built the first time one of these addresses is asked for and never by a
   suite that does not.

   Nobody here is real. The people are the practice server's own, so a name
   opens a driver's page, and the rest are numbered. Everything posted works
   until the process ends. PAY_BY_DRIVER=closed starts it as production is
   before signing in is required. */
import { dubaiDay } from './api/public/tz.js';
import { seedDriverPage, mountDriverPage } from './mock_me.mjs';
import { seedHr } from './mock_hr.mjs';
import { seedLeavers } from './mock_leavers.mjs';

const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const first = (d) => `${d.slice(0, 7)}-01`;

/* `access`: a real access layer in front, for the suites that need one
   (test/driver_page.test.mjs). */
export async function buildPractice(people, { access = null, also = [] } = {}) {
  const [{ PGlite }, { applySchema }, { makeNetSplit }, facts, est, { matchTolls }, { pgliteTx }, { default: express }] = await Promise.all([import('@electric-sql/pglite'), import('./test/schema.mjs'), import('./api/net_split.js'), import('./src/pay/facts.js'), import('./src/pay/estimate.js'), import('./src/toll_match.js'), import('./api/tx.js'), import('express')]);
  const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows);
  const today = dubaiDay(); const THIS = first(today); const M = first(plus(THIS, -1)); const E = plus(THIS, -1); const from = plus(M, -62);
  const all = [...people.filter((p) => p.person_id), ...Array.from({ length: Math.max(0, 26 - people.length) }, (_, i) => ({ person_id: 101 + i, name: `Driver ${i + 9}`, ext_id: `U-PAY-${i + 1}` }))];
  const P = all.map((p, i) => ({ id: p.person_id, name: p.name, ext: p.ext_id || `U-PAY-X${p.person_id}`, i, plan: i % 13 === 12 ? 'investor' : i % 7 === 6 ? 'hotel' : i === 9 ? 'none' : 'company', fleet: i % 3 === 0 ? 'egari' : 'ecosine', plate: `X${10001 + i}`, size: 26 + ((i * 7) % 24) }));
  const J = JSON.stringify(P);
  await q(`INSERT INTO driver (id, full_name) SELECT x.id, x.name FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, name text)`, [J]);
  /* Numbers given by hand do not move the counter: a driver added here took number 1, a made-up person's own. */
  await q(`SELECT setval(pg_get_serial_sequence('driver', 'id'), (SELECT max(id) FROM driver))`);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) SELECT CASE WHEN x.plan = 'hotel' THEN 'hotel' ELSE 'uber' END, x.ext, x.id, 'human' FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, ext text, plan text)`, [J]);
  await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) SELECT x.plate, x.fleet, CASE WHEN x.i = 7 THEN 'Lexus' WHEN x.i % 2 = 0 THEN 'Tesla' ELSE 'BYD' END, 'Model', 2023, 'MADEUP' || x.i FROM jsonb_to_recordset($1::jsonb) AS x(plate text, fleet text, i int) ON CONFLICT DO NOTHING`, [J]);
  await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, new_since, set_by) SELECT x.id, CASE x.plan WHEN 'investor' THEN 'investor' ELSE 'company' END, CASE x.plan WHEN 'investor' THEN NULL WHEN 'hotel' THEN 'fixed_salary' ELSE CASE WHEN x.i = 4 THEN 'new' ELSE 'commissioned' END END, '2026-01-01', CASE WHEN x.i = 4 THEN DATE '2026-01-01' END, 'practice' FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, plan text, i int) WHERE x.plan <> 'none'`, [J]);
  /* The rules start in December 2026, and pay from January 2027: a month before
     that needs a version of its own, and one that pays it. */
  if (M < '2027-01-01') await q(`INSERT INTO pay_rule_version (effective_month, rules, what_changed, prepared_by, approved_by, approved_at) SELECT CASE WHEN $1::date >= '2026-12-01' THEN $1::date ELSE DATE '2026-01-01' END, rules || '{"first_paid_month":"2026-01-01"}'::jsonb, 'Made up, so the practice server has a finished month', 'practice', 'practice two', now() FROM pay_rule_version ORDER BY id LIMIT 1`, [M]);
  /* Six days a week, three to six trips a day, the same on every start. */
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km, raw)
      SELECT CASE WHEN x.plan = 'hotel' THEN 'hotel' ELSE 'uber' END, x.fleet, 'pay-' || x.i || '-' || d::date || '-' || n, x.ext, x.name, x.plate, at, at + interval '40 minutes', 'completed', price, 'card', 'AED', 14, CASE WHEN x.plan = 'hotel' THEN '{}'::jsonb ELSE jsonb_build_object('uber_payments', jsonb_build_object('service_fee', -round(price * 0.25, 2))) END
        FROM jsonb_to_recordset($1::jsonb) AS x(ext text, name text, plan text, fleet text, plate text, size int, i int)
        CROSS JOIN generate_series($2::date, $3::date, interval '1 day') d CROSS JOIN generate_series(1, 9) n
        CROSS JOIN LATERAL (SELECT ('x' || substr(md5(x.i || '|' || d::date || '|' || n), 1, 7))::bit(28)::int AS h) r
        CROSS JOIN LATERAL (SELECT (d::date + make_interval(hours => 7 + n, mins => 10 + r.h % 15))::timestamp AT TIME ZONE 'Asia/Dubai' AS at, round((x.size * 2.2 + r.h % 60)::numeric, 2) AS price) p
       WHERE (extract(dow FROM d)::int + x.i) % 7 <> 0 AND (n <= 5 OR r.h % 3 = 0) AND p.at < now() - interval '2 hours'`, [J, from, today]);
  await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, tips, salik, source) SELECT 'uber', fleet_id, max(driver_name), driver_ext_id, (requested_at AT TIME ZONE 'Asia/Dubai')::date, round(count(*) * 1.35, 2), count(*) * 4, 'statement' FROM trip WHERE platform = 'uber' AND requested_at < now() - interval '2 days' GROUP BY 2, 4, 5`);
  await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) SELECT 'uber', fleet_id, day, 'statement', 0, 0, 0, 0, sum(tips), 0, sum(salik) FROM driver_statement_day GROUP BY 2, 3`);
  /* Uber's payments report: read for every week since, with the same refunds by trip (src/pay/toll_refund.js). */
  await q(`INSERT INTO uber_payments_week (fleet_id, week, through, has_tolls, orders, tolls, read_at) SELECT f, w::date, w::date + 6, true, 1, 0, w + interval '30 days' FROM unnest(ARRAY['ecosine', 'egari']) f, generate_series(date_trunc('week', $1::date), $2::date, interval '7 days') w`, [from, E]);
  await q(`INSERT INTO uber_toll_refund (trip_external_id, week, fleet_id, driver_ext_id, amount) SELECT external_id, date_trunc('week', requested_at AT TIME ZONE 'Asia/Dubai')::date, fleet_id, driver_ext_id, 4 FROM trip WHERE platform = 'uber' AND requested_at < now() - interval '2 days'`);
  /* Everybody on the company plan charges from a wallet, but one who has none. */
  await q(`INSERT INTO charging_link (yc_user_id, person_id, tier) SELECT 'w' || x.i, x.id, 'confirmed' FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, plan text, i int) WHERE x.i <> 5`, [J]);
  await q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_incl_vat) SELECT 'pc-' || x.i || '-' || d::date, 'w' || x.i, (d::date + interval '23 hours')::timestamp AT TIME ZONE 'Asia/Dubai', 32 + x.i % 9, round((32 + x.i % 9) * 0.42, 2) FROM jsonb_to_recordset($1::jsonb) AS x(i int) CROSS JOIN generate_series($2::date, $3::date, interval '1 day') d WHERE (extract(dow FROM d)::int + x.i) % 7 <> 0 AND (d::date + interval '23 hours')::timestamp AT TIME ZONE 'Asia/Dubai' < now()`, [J, from, today]);
  /* One trip Uber never priced: that driver waits for Uber alone, and can be paid on what is known. */
  await q(`UPDATE trip SET price = NULL, raw = '{}'::jsonb WHERE external_id = (SELECT min(external_id) FROM trip WHERE driver_ext_id = $1 AND (requested_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $2::date AND $3::date)`, [P[10].ext, M, E]);
  /* The finished month's Salik statement, one a fleet; none for this month. */
  for (const f of ['ecosine', 'egari']) {
    const [i] = await q(`INSERT INTO statement_import (kind, fleet_id, account, covers_from, covers_to, file_name, file_sha256, file_bytes, column_map, stated_total, read_total, lines, lines_kept, lines_repeated, status, loaded_by) VALUES ('salik', $1, $2, $3, $4, $5, $2, 'x', '{}', 0, 0, 0, 0, 0, 'ok', 'ahsan') RETURNING id`, [f, `practice-${f}`, M, E, `Salik ${M.slice(0, 7)} ${f}.csv`]);
    await q(`INSERT INTO toll_crossing (import_id, fleet_id, account, line_no, crossed_at, crossed_day, gate, plate, amount) SELECT $1::bigint, $2::text, 'practice-' || $2::text, row_number() OVER (ORDER BY t.requested_at, t.external_id), t.requested_at + interval '10 minutes', ((t.requested_at + interval '10 minutes') AT TIME ZONE 'Asia/Dubai')::date, 'Gate ' || (t.distance_km::int % 5 + 1), t.plate, CASE WHEN length(t.external_id) % 2 = 0 THEN 4 ELSE 6 END FROM trip t WHERE t.fleet_id = $2 AND (t.requested_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $3::date AND $4::date`, [i.id, f, M, E]);
    /* A few at hours nobody was booked, on a car two men shared: the other man
       drove it at five that morning. With one man only, the rule of 2026-12-29
       names him at any gap, and there would be nothing here to decide. */
    const other = P.filter((p) => p.fleet === f && p.plan === 'company').at(-1); // not one the run below stops or pays off by hand
    await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km, raw)
      SELECT 'uber', $1, 'pay-shared-' || $1 || '-' || g, $2, $3, $4, at, at + interval '20 minutes', 'completed', 0.01, 'card', 'AED', 3, '{"uber_payments":{"service_fee":0}}' FROM generate_series(1, 9) g CROSS JOIN LATERAL (SELECT ($5::date + g + time '05:00')::timestamp AT TIME ZONE 'Asia/Dubai' AS at) t`, [f, other.ext, other.name, P.find((p) => p.fleet === f).plate, M]);
    await q(`INSERT INTO toll_crossing (import_id, fleet_id, account, line_no, crossed_at, crossed_day, gate, plate, amount) SELECT $1::bigint, $2::text, 'practice-' || $2::text, 90000 + g, ($3::date + g + time '04:15')::timestamp AT TIME ZONE 'Asia/Dubai', $3::date + g, 'Gate 2', $4, 4 FROM generate_series(1, 9) g`, [i.id, f, M, P.find((p) => p.fleet === f).plate]);
  }
  /* What the paper says is what its lines come to (the book lets nobody edit a loaded file, so the practice server steps round its guard). */
  await q('ALTER TABLE statement_import DISABLE TRIGGER statement_import_keep'); await q(`UPDATE statement_import i SET (stated_total, read_total, lines, lines_kept) = (SELECT sum(amount), sum(amount), count(*), count(*) FROM toll_crossing c WHERE c.import_id = i.id) WHERE kind = 'salik'`); await q('ALTER TABLE statement_import ENABLE TRIGGER statement_import_keep');
  await matchTolls(q, {});
  const led = (person, type, amount, on) => q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by) SELECT $1::bigint, 'practice', 'practice', $2::date, t.code, t.direction, t.book, $4::numeric * t.direction, 'Made up', 'none', 'ahsan' FROM ledger_type t WHERE t.code = $3`, [person, on, type, amount]);
  const co = P.filter((p) => p.plan === 'company'); const hotel = P.filter((p) => p.plan === 'hotel');
  await led(co[0].id, 'traffic_fine', 600, plus(M, 9)); await led(co[1].id, 'cash_advance', 1500, plus(M, 3)); await led(co[2].id, 'damage', 2600, plus(M, 12));
  await q(`INSERT INTO pay_person_term (person_id, kind, amount, from_month, note, entered_by, approved_by, approved_at) VALUES ($1, 'advance_a_month', 300, $2, 'Signed paper of 2 October', 'ahsan', 'haseeb', now())`, [co[1].id, M]);
  for (const h of hotel.slice(0, -1)) await q(`INSERT INTO pay_person_term (person_id, kind, amount, from_month, note, entered_by, approved_by, approved_at) VALUES ($1, 'basic_salary', 3800, $2, 'His contract', 'ahsan', 'haseeb', now())`, [h.id, M]);
  await q(`INSERT INTO person_absence (person_id, kind, from_day, to_day, note, entered_by) VALUES ($1, 'annual_leave', $3, $4, NULL, 'ahsan'), ($2, 'sick', $5, $5, 'Clinic note kept by HR', 'haseeb')`, [co[3].id, co[4].id, plus(today, 2), plus(today, 6), plus(THIS, 2)]);
  const [inv] = P.filter((p) => p.plan === 'investor'); if (inv) await q(`INSERT INTO investor_fee (person_id, monthly_aed, starts_on, set_by) VALUES ($1, 3500, '2026-01-01', 'ahsan')`, [inv.id]);
  /* STAGE 10. What the papers of each say, but for a few whose papers nobody
     typed, so a page shows both. One left this month. The numbers are made up
     and the accounts are of banks that do not exist (999 and 998). */
  const [{ seal }, { ibanProblem }] = await Promise.all([import('./api/access/crypto.js'), import('./src/pay/iban.js')]);
  const iban = (bank, n) => { const b = `${bank}${String(n).padStart(16, '0')}`; for (let k = 2; k < 99; k += 1) { const v = `AE${String(k).padStart(2, '0')}${b}`; if (!ibanProblem(v)) return v; } return null; };
  const facts10 = []; const put = (p, kind, o) => facts10.push({ p: p.id, kind, from_day: o.day, amount: o.amount ?? null, sealed: o.number ? seal(o.number) : null, last4: o.number ? o.number.slice(-4) : null, print: o.number ? `practice-${kind}-${p.id}` : null, route: o.route ?? null, note: o.note });
  const paidBy = [...co, ...hotel]; const START = plus(first(today), -1) < '2026-11-30' ? plus(first(today), -1) : '2026-11-30';
  paidBy.forEach((p, i) => {
    if (i % 9 === 8) return; const since = plus(today, -(120 + ((i * 397) % 2700)));
    put(p, 'joined', { day: since, note: 'His contract' }); if (p.plan === 'company') put(p, 'basic_wage', { day: since, amount: 1200 + (i % 5) * 150, note: 'His contract' });
    if (i % 9 !== 7 && since < '2026-12-01') put(p, 'leave_left', { day: START, amount: (i * 7) % 24, note: 'The HR sheet' });
    if (i % 6 !== 5) { put(p, 'worker_no', { day: today, number: String(10000000000000 + p.id), note: 'His labor card' }); put(p, 'bank_account', { day: today, number: iban(i % 2 ? '999' : '998', 70000 + p.id), route: i % 2 ? '899910101' : '899810101', note: 'The letter of his bank' }); }
  });
  await q(`INSERT INTO driver (id, full_name) VALUES (190, 'Driver 40')`); await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) VALUES (190, 'company', 'commissioned', '2023-01-01', 'ahsan')`);
  const gone = { id: 190 }; const lastDay = plus(today, -4); await q(`INSERT INTO driver_category_change (person_id, category, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES (190, 'cancelled', $1, $2, $1, 'resigned', 'ahsan')`, [plus(lastDay, 1), lastDay]);
  put(gone, 'joined', { day: plus(lastDay, -1100), note: 'His contract' }); put(gone, 'basic_wage', { day: plus(lastDay, -1100), amount: 1500, note: 'His contract' }); put(gone, 'leave_left', { day: plus(lastDay, -20), amount: 11, note: 'The HR sheet' });
  await q(`INSERT INTO work_fact (person_id, kind, from_day, amount, sealed, last4, print, route_code, note, entered_by, approved_by, approved_at) SELECT x.p, x.kind, x.from_day, x.amount, x.sealed, x.last4, x.print, x.route, x.note, 'ahsan', 'haseeb', now() FROM jsonb_to_recordset($1::jsonb) AS x(p bigint, kind text, from_day date, amount numeric, sealed text, last4 text, print text, route text, note text)`, [JSON.stringify(facts10)]);
  await q(`INSERT INTO work_fact (person_id, kind, from_day, amount, note, entered_by) VALUES ($1, 'basic_wage', $2, 2100, 'His new contract', 'ahsan')`, [co[0].id, THIS]);
  await q(`INSERT INTO bank_file_company (employer_no, route_code, reference, note, entered_by, approved_by, approved_at) VALUES ('0000000099999', '899910101', 'made up company', 'The establishment card', 'ahsan', 'haseeb', now())`);
  /* The second is the picture mockapi's POST /api/ledger/receipt says it kept. */
  for (const k of ['a', 'c']) await q(`INSERT INTO driver_ledger_receipt (sha256, bytes, content_type, byte_len, uploaded_by, expires_on) VALUES ($1, 'x', 'image/png', 1, 'practice', $2::date + 365)`, [k.repeat(64), today]);
  const F1 = co[5]; await q(`INSERT INTO fine_notice (authority, number, fleet_id, plate, at, reason, amount, pay_before, receipt_sha, person_id, step, strength, how, entered_by) VALUES ('Dubai Police', 'DP-1001', $1, $2, ($3::date + time '10:20')::timestamp AT TIME ZONE 'Asia/Dubai', 'Speeding, 21 to 30 km/h over', 600, $4, $5, $6, 1, 'strong', 'An Uber booking was running, 10:10 to 10:50', 'ahsan')`, [F1.fleet, F1.plate, plus(THIS, 3), plus(THIS, 33), 'a'.repeat(64), F1.id]);
  /* The estimate of yesterday and of today, so a page can say what changed. */
  const netSplit = makeNetSplit({ q, F: facts.F, W: facts.W });
  for (const [month, day] of [[M, today], [THIS, plus(today, -3)], [THIS, plus(today, -1)], [THIS, today]]) if (day >= month) await est.writeEstimate({ q, netSplit, month, today: day });
  await est.payBacktest({ q, netSplit, today, months: 2 });
  const app = express(); app.use(express.json());
  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { console.error('[mock_pay]', e.message.slice(0, 300)); if (!res.headersSent) res.status(500).json({ error: 'server', detail: e.message.slice(0, 200) }); });
  const deps = { q, wrap, tx: pgliteTx(pg), F: facts.F, W: facts.W };
  /* The drivers' own page, before the staff's routes: its door stands in front. */
  await seedLeavers(q, P, { today, led });
  await seedDriverPage(q, P, { today });
  await seedHr(q, P, { today, also });
  const me = mountDriverPage(app, { pg, q, tx: deps.tx, wrap, access: access ? access(pg) : null });
  for (const [f, name] of [['pay_routes', 'payRoutes'], ['pay_run_routes', 'payRunRoutes'], ['salik_routes', 'salikRoutes'], ['fine_routes', 'fineRoutes'], /* its functions write the month of end of service */ ['cost_routes', 'costRoutes'], ['work_routes', 'workRoutes'], ['service_routes', 'serviceRoutes'], ['bank_file_routes', 'bankFileRoutes'], ['people_routes', 'peopleRoutes'], ['person_merge_routes', 'personMergeRoutes'], ['hr_routes', 'hrRoutes'], ['leaver_routes', 'leaverRoutes'], ['pay_month_routes', 'payMonthRoutes']]) (await import(`./api/${f}.js`))[name](app, deps);
  /* An entry undone from a driver's question is undone on this made-up account. */
  (await import('./api/ledger_routes.js')).ledgerWriteRoutes(app, { wrap, tx: deps.tx });
  return { app, pg, q, P, today, THIS, M, ...me };
}

/* One made-up company for every part whose routes are the real ones: the driver
   sheet (mock_people.mjs), HR's papers (mock_hr.mjs), the leavers (mock_leavers.mjs) and Contracts must read one
   database. Built at the first question, of whichever part. */
let made = null; let who = []; let whoElse = [];
export const practiceDoor = (req, res, next) => {
  made = made || buildPractice(who, { also: whoElse });
  made.then((a) => a.app(req, res, next), (e) => { made = null; console.error('[mock_pay]', e.message.slice(0, 400)); res.status(500).json({ error: 'mock', detail: String(e.message).slice(0, 300) }); });
};
export const practiceReal = practiceDoor;
export const practice = practiceDoor;

export function mountPayMocks(app, { people = [], also = [] } = {}) {
  if (process.env.PAY_BY_DRIVER == null) process.env.PAY_BY_DRIVER = 'practice';
  who = people; whoElse = also; made = null; const real = practiceDoor;
  /* Named one by one: test/mockapi.test.mjs reads these lines to see that every
     address a page calls is answered here. */
  app.get('/api/pay/rules', real); app.get('/api/pay/drivers', real); app.get('/api/pay/driver', real); app.get('/api/pay/terms', real); app.get('/api/pay/leave', real); app.get('/api/pay/profit', real); app.get('/api/pay/run', real);
  app.get('/api/pay/contracts', real); app.get('/api/pay/work-rules', real); app.get('/api/pay/leave/days', real); app.get('/api/pay/service', real); app.get('/api/pay/nothing-due', real); app.get('/api/pay/bank-file', real); app.get('/api/pay/bank-file/text', real);
  app.get('/api/salik', real); app.get('/api/salik/crossings', real); app.get('/api/salik/doubtful', real); app.get('/api/fines', real); app.get('/api/fines/who', real);
  app.get('/api/me/start', real); app.get('/api/me/pay', real); app.get('/api/me/trips', real); app.get('/api/me/charging', real); app.get('/api/me/tolls', real); app.get('/api/me/account', real); app.get('/api/me/fines', real); app.get('/api/me/payslips', real); app.get('/api/me/papers', real); app.get('/api/me/questions', real);
  app.get('/api/driver-page', real); app.get('/api/driver-page/people', real); app.get('/api/driver-questions', real);
  /* The page itself is not there while it is off, as on the real server. */
  app.use((req, res, next) => (/^\/me(\/|$)/.test(req.path) ? real(req, res, next) : next()));
  app.post('/api/ledger/entry', (req, res, next) => (req.body?.question_id != null ? real(req, res, next) : next()));
  app.post(/^\/api\/(pay|salik|fines|me|driver-page|driver-questions)(\/|$)/, real);
}

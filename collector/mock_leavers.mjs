/* THE DRIVERS WHO LEAVE, MADE UP, for the practice server and the browser suite
   (test/leavers_page.test.mjs). The routes are the real ones over the made-up
   company of mock_pay.mjs, so the last money here is worked out by the same
   engine, from the same account, as everything on the pay pages.

   Three drivers: one who left four days ago and owes an advance, a fine and
   cash (person 190, seeded there with his papers); one who left with nothing on
   file and nobody started a list for; and one marked to leave next week. */
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export async function seedLeavers(q, P, { today, led }) {
  const last = plus(today, -4);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', 'U-PAY-GONE', 190, 'human'), ('bolt', 'B-PAY-GONE', 190, 'human')`);
  /* His last days of driving, with the tips and tolls Uber filed for them. */
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km, raw)
      SELECT 'uber', 'ecosine', 'gone-' || d::date || '-' || n, 'U-PAY-GONE', 'Driver 40', 'X19999', at, at + interval '40 minutes', 'completed', 70 + n * 5, 'card', 'AED', 14, jsonb_build_object('uber_payments', jsonb_build_object('service_fee', -round((70 + n * 5) * 0.25, 2)))
        FROM generate_series($1::date, $2::date, interval '1 day') d CROSS JOIN generate_series(1, 6) n CROSS JOIN LATERAL (SELECT (d::date + make_interval(hours => 8 + n))::timestamp AT TIME ZONE 'Asia/Dubai' AS at) t`, [plus(last, -40), last]);
  await q(`INSERT INTO driver_day (day, driver_ext_id, fleet_id, platforms, trips, completed) SELECT d::date, 'U-PAY-GONE', 'ecosine', ARRAY['uber'], 6, 6 FROM generate_series($1::date, $2::date, interval '1 day') d ON CONFLICT DO NOTHING`, [plus(last, -40), last]);
  await q(`INSERT INTO charging_link (yc_user_id, person_id, tier) VALUES ('w-gone', 190, 'confirmed')`);
  await q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_incl_vat) SELECT 'pc-gone-' || d::date, 'w-gone', (d::date + interval '23 hours')::timestamp AT TIME ZONE 'Asia/Dubai', 34, 14.28 FROM generate_series($1::date, $2::date, interval '1 day') d`, [plus(last, -40), last]);
  await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, fleet_id, full_name, state, observed_at) VALUES ('uber', 'U-PAY-GONE', 'ecosine', 'Driver 40', 'active', now()), ('bolt', 'B-PAY-GONE', 'ecosine', 'Driver 40', 'inactive', now())`);
  await led(190, 'cash_advance', 400, plus(last, -20)); await led(190, 'traffic_fine', 250, plus(last, -10)); await led(190, 'salary_advance', 300, plus(last, -30));
  const [car] = await q(`INSERT INTO car (vin) VALUES ('MADEUPVINLEAVER01') RETURNING id`).catch(() => [null]);
  if (car) await q(`INSERT INTO car_handover (car_id, plate, fleet_id, at, to_person, unsigned_why, entered_by) VALUES ($1, 'X19999', 'ecosine', ($2::date + time '09:00')::timestamp AT TIME ZONE 'Asia/Dubai', 190, 'Made up', 'ahsan')`, [car.id, plus(last, -200)]);
  await q(`INSERT INTO driver (id, full_name) VALUES (191, 'Driver 41'), (192, 'Driver 42')`);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', 'U-PAY-GONE2', 191, 'human'), ('uber', 'U-PAY-SOON', 192, 'human')`);
  await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) VALUES (191, 'company', 'commissioned', '2023-01-01', 'ahsan'), (192, 'company', 'commissioned', '2023-01-01', 'ahsan')`);
  await q(`INSERT INTO driver_category_change (person_id, category, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES (191, 'cancelled', $1, $2, $1, 'terminated', 'ahsan'), (192, 'cancelled', $3, $4, $3, 'end_of_contract', 'ahsan')`, [plus(today, -24), plus(today, -25), plus(today, 8), plus(today, 7)]);
  const [l] = await q(`INSERT INTO leaver (person_id, last_day, why, opened_by) VALUES (190, $1, 'resigned', 'ahsan') RETURNING id`, [last]);
  await q(`INSERT INTO leaver_step (leaver_id, step, state, on_day, said_by) VALUES ($1, 'papers', 'done', $2, 'ahsan')`, [l.id, plus(today, -2)]);
  await q(`INSERT INTO leaver (person_id, last_day, why, opened_by) VALUES (192, $1, 'end_of_contract', 'ahsan')`, [plus(today, 7)]);
}

/* Named one by one: test/mockapi.test.mjs reads these lines. */
export function mountLeaverMocks(app) {
  const real = async (req, res, next) => (await import('./mock_pay.mjs')).practice(req, res, next);
  app.get('/api/leavers', real); app.get('/api/leavers/one', real); app.get('/api/leavers/money', real);
  app.post('/api/leavers/open', real); app.post('/api/leavers/step', real); app.post('/api/leavers/undo', real);
  app.post('/api/leavers/money/prepare', real); app.post('/api/leavers/money/answer', real); app.post('/api/leavers/money/paid', real); app.post('/api/leavers/money/undo', real);
}

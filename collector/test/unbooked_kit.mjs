/* A made-up fleet for the unauthorized-trip suites: drivers, bookings, seat
   readings and journeys, over the real schema. No real plate, name or place. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';

export const dubaiDay = (d) => new Date(new Date(d).getTime() + 4 * 3600e3).toISOString().slice(0, 10);
export async function kit() {
  const pg = new PGlite();
  await applySchema(pg);
  const q = (t, p) => pg.query(t, p).then((r) => r.rows);
  const today = dubaiDay(Date.now());
  const day = (ago) => new Date(Date.parse(`${today}T00:00:00Z`) - ago * 864e5).toISOString().slice(0, 10);
  const at = (ago, hm) => new Date(`${day(ago)}T${hm}:00+04:00`).toISOString();
  const rule = (code, value, from = '2020-01-01') => q(`INSERT INTO unbooked_rule (code, value, from_day, set_by, note) VALUES ($1,$2,$3,'ahsan','test')`, [code, String(value), from]);
  let n = 0;
  const driver = async (name, ...accounts) => {
    const [d] = await q(`INSERT INTO driver (full_name) VALUES ($1) RETURNING id`, [name]);
    for (const a of accounts) await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id) VALUES ('uber',$1,$2)`, [a, d.id]);
    return Number(d.id);
  };
  const booking = async (plate, from, to, o = {}) => {
    n += 1; const id = o.id || `bk-${n}`;
    await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at, status, distance_km, price, currency)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'AED')`,
    [o.platform || 'uber', id, o.fleet || 'ecosine', plate, o.account || null, o.name || null, from, to, o.status || 'completed', o.km ?? 10, o.price ?? null]);
    return id;
  };
  const place = (id, a, b, platform = 'uber') => q(`INSERT INTO trip_place (platform, external_id, fleet_id, pickup_area, pickup_basis, dropoff_area, dropoff_basis, inputs)
      VALUES ($1,$2,'ecosine',$3,'address',$4,'address','t')`, [platform, id, a, b]);
  const journey = (plate, from, to, o = {}) => q(
    `INSERT INTO occupancy_segment (source, plate, fleet_id, started_at, ended_at, duration_min, distance_km, top_speed, fixes, passengers, verdict, verdict_reason,
        start_lat, start_lng, end_lat, end_lng, nearest_platform, nearest_trip_id, nearest_gap_min, matched_platform, matched_trip_id)
     VALUES ($1,$2,$3,$4::timestamptz,$5::timestamptz,(extract(epoch FROM $5::timestamptz - $4::timestamptz)/60)::int,$6,$7,12,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
    [o.source || 'fms_live', plate, o.fleet || 'ecosine', from, to, o.km ?? 18, 80, 1, o.verdict || 'unauthorized', o.why ?? 'no booking overlaps',
      o.from?.[0] ?? 25.1000, o.from?.[1] ?? 55.2000, o.to?.[0] ?? 25.2000, o.to?.[1] ?? 55.3000,
      o.nearest ?? null, null, o.gap ?? null, o.match ? 'uber' : null, o.match || null]);
  /* Every platform the fleet uses sent its bookings for the last weeks. */
  const collected = (platform = 'uber', fleet = 'ecosine') => q(
    `INSERT INTO collection_run (source, fleet_id, mode, status, window_start, window_end, started_at, finished_at)
     VALUES ($1,$2,'incremental','ok',$3::date,$4::date,now(),now() + interval '1 hour')`, [platform, fleet, day(60), day(-1)]);
  const cell = (lat, lng, area) => q(`INSERT INTO booking_cell (cell_lat, cell_lng, area, n, distinct_names, observations) VALUES (round($1::numeric/0.005)::int, round($2::numeric/0.005)::int, $3, 9, 1, 9) ON CONFLICT DO NOTHING`, [lat, lng, area]);
  return { pg, q, today, day, at, rule, driver, booking, place, journey, collected, cell };
}
export function checker() {
  const t = { pass: 0, fail: 0 };
  t.check = (name, ok, x = '') => { if (ok) { t.pass += 1; console.log(`  ✓ ${name}`); } else { t.fail += 1; console.log(`  ✗ ${name} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
  t.done = () => { console.log(`\n${t.pass} passed, ${t.fail} failed`); process.exit(t.fail ? 1 : 0); };
  return t;
}

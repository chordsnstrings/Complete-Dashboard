/* A CAR A PERSON ADDED, AND THE SAME CAR WHEN A PLATFORM REPORTS IT.
   ─────────────────────────────────────────────────────────────────────────
   sql/schema_v187.sql car_added; api/car_add.js writes the row. Runs at the top
   of syncCars (src/car_file.js): each hour in the worker, and before every
   write of the car file.

   THE CAR IS TYPED FIRST AND REPORTED LATER, and the two meet by themselves:

     the platform reports the same plate and the same VIN   nothing to do: one
                                                            row each, one car
     the platform reports the plate with another VIN        a letter was typed
                                                            wrong. The platform
                                                            read it off the
                                                            papers, so its VIN is
                                                            the car's
     the platform reports the VIN on another plate          the plate was typed
                                                            wrong, or it changed.
                                                            The typed row leaves
                                                            the vehicle records,
                                                            so no list counts the
                                                            car twice

   What a person typed stays on car_added. A plate that carried nothing (no
   booking, no visit, no bill) was a typing mistake, so the car's first plate is
   put right; one that did carry something is history, and is only ended.
   What cannot be settled is returned as a question, as syncCars does. */
export const TYPED = 'typed';
/** The plates of the cars a person added: a new car has no trip, no tracker and
    no paper of a platform, and is ours all the same. `live` for the plate it has
    now, so a list holds the car once. Read from car_plate and not from the typed
    vehicle record, which leaves when a platform reports the VIN on another
    plate: that car has no booking on its first day there either. */
export const addedPlatesSql = ({ live = false } = {}) => `SELECT cp.plate FROM car_added ca JOIN car_plate cp ON cp.car_id = ca.car_id AND cp.undone_at IS NULL WHERE ca.undone_at IS NULL${live ? ' AND cp.to_day IS NULL' : ''}`;
const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const WORD = { uber: 'Uber', yango: 'Yango', bolt: 'Bolt' };
const word = (p) => WORD[p] || p || 'A platform';

/* What is recorded under a plate from a day on: [the words, one or many, the
   query]. $1 the plate, $2 the day. A thing taken back or voided is not there. */
export const ON_PLATE = Object.freeze([
  ['booking', `SELECT count(*) FROM trip WHERE plate = $1 AND requested_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Dubai')`],
  ['garage visit', `SELECT count(*) FROM garage_visit WHERE plate = $1 AND voided_at IS NULL AND in_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Dubai')`],
  ['cost', `SELECT count(*) FROM cost_entry e WHERE e.plate = $1 AND e.service_to >= $2::date AND e.reverses_id IS NULL AND e.refused_by IS NULL AND NOT EXISTS (SELECT 1 FROM cost_entry r WHERE r.reverses_id = e.id AND r.refused_by IS NULL)`],
  ['fine', `SELECT count(*) FROM fine_notice WHERE plate = $1 AND withdrawn_at IS NULL AND at >= ($2::date::timestamp AT TIME ZONE 'Asia/Dubai')`],
  ['Salik crossing', `SELECT count(*) FROM toll_crossing WHERE plate = $1 AND live AND crossed_day >= $2::date`],
  ['accident', `SELECT count(*) FROM accident WHERE plate = $1 AND voided_at IS NULL AND happened_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Dubai')`],
  ['unauthorized trip', `SELECT count(*) FROM unbooked_case WHERE plate = $1 AND started_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Dubai')`],
  ['time off the road', `SELECT count(*) FROM car_out_of_service WHERE plate = $1 AND coalesce(to_day, 'infinity'::date) >= $2::date`],
  ['reading of its kilometers', `SELECT count(*) FROM car_km WHERE plate = $1 AND undone_at IS NULL AND on_day >= $2::date`],
]);
/* What is recorded on the car itself, whatever plate it carries. $1 the car. */
export const ON_CAR = Object.freeze([
  ['price or lease', `SELECT count(*) FROM car_holding WHERE car_id = $1 AND undone_at IS NULL`],
  ['contract', `SELECT count(*) FROM car_contract WHERE car_id = $1 AND undone_at IS NULL`],
  ['paper', `SELECT count(*) FROM car_paper WHERE car_id = $1 AND undone_at IS NULL`],
  ['handover', `SELECT count(*) FROM car_handover WHERE car_id = $1 AND undone_at IS NULL`],
  ['paper set aside', `SELECT count(*) FROM paper_exception WHERE car_id = $1 AND undone_at IS NULL`],
  ['day it left us', `SELECT count(*) FROM car_end WHERE car_id = $1 AND undone_at IS NULL`],
]);
const plural = { 'time off the road': 'times off the road', 'reading of its kilometers': 'readings of its kilometers', 'price or lease': 'prices or leases', 'paper set aside': 'papers set aside', 'day it left us': 'days it left us' };
/** What hangs on it, in words: ["1 garage visit", "2 papers"]. */
export async function hangsOn(q, { carId = null, plate = null, since = null }) {
  const out = [];
  const count = async (list, params) => { for (const [name, sql] of list) { const n = Number((await q(sql, params))[0]?.count || 0); if (n) out.push(`${n} ${n === 1 ? name : plural[name] || `${name}s`}`); } };
  if (carId != null) await count(ON_CAR, [carId]);
  if (plate) await count(ON_PLATE, [plate, since]);
  return out;
}

/** The vehicle records go back to what they said before the car was typed. */
export async function leaveRecords(tq, a) {
  await tq(`DELETE FROM vehicle_profile WHERE platform = '${TYPED}' AND vehicle_ext_id = $1`, [`car:${a.id}`]);
  if (!a.was) { await tq(`DELETE FROM vehicle WHERE plate = $1 AND ext_id IS NULL`, [a.plate]); await tq(`UPDATE vehicle SET vin = NULL WHERE plate = $1`, [a.plate]); return; }
  const w = a.was;
  await tq(`UPDATE vehicle SET fleet_id = $2, make = $3, model = $4, year = $5::int, color = $6, vin = $7, updated_at = now() WHERE plate = $1`, [a.plate, w.fleet_id ?? null, w.make ?? null, w.model ?? null, w.year ?? null, w.color ?? null, w.vin ?? null]);
}

export async function joinTyped(tq, { questions = [] } = {}) {
  const rows = await tq(`SELECT a.id::int AS id, a.car_id::int AS car_id, a.car_plate_id::int AS car_plate_id, a.plate, a.fleet_id, a.was, a.joined_at IS NOT NULL AS joined, ${ymd('a.first_day')} AS first_day, k.vin,
        (SELECT jsonb_agg(DISTINCT jsonb_build_object('vin', upper(btrim(p.vin)), 'by', p.platform)) FROM vehicle_profile p WHERE p.plate = a.plate AND p.platform <> '${TYPED}' AND coalesce(btrim(p.vin), '') <> '' AND upper(btrim(p.vin)) IS DISTINCT FROM a.vin_before) AS says,
        (SELECT jsonb_agg(DISTINCT jsonb_build_object('plate', p.plate, 'by', p.platform)) FROM vehicle_profile p WHERE p.platform <> '${TYPED}' AND upper(btrim(p.vin)) = k.vin AND p.plate <> a.plate AND btrim(p.plate) <> '') AS elsewhere
      FROM car_added a JOIN car k ON k.id = a.car_id WHERE a.undone_at IS NULL ORDER BY a.id`);
  const mark = (id, how) => tq(`UPDATE car_added SET joined_at = clock_timestamp(), joined_how = $2 WHERE id = $1 AND joined_at IS NULL`, [id, how]);
  let joined = 0;
  for (const r of rows) {
    const says = r.says || []; const same = says.find((s) => s.vin === r.vin);
    if (same) { if (!r.joined) { await mark(r.id, `${word(same.by)} reports the same plate and VIN.`); joined += 1; } continue; }
    if (says.length) {
      const vins = [...new Set(says.map((s) => s.vin))];
      const [other] = vins.length === 1 ? await tq(`SELECT id::int AS id FROM car WHERE vin = $1`, [vins[0]]) : [];
      if (vins.length > 1 || other) { questions.push({ kind: 'typed_vin_differs', plate: r.plate, car_id: r.car_id, other_car_id: other?.id ?? null }); continue; }
      await tq(`UPDATE car SET vin = $2 WHERE id = $1`, [r.car_id, vins[0]]);
      await tq(`UPDATE vehicle SET vin = $2 WHERE plate = $1`, [r.plate, vins[0]]);
      await tq(`UPDATE vehicle_profile SET vin = $2 WHERE platform = '${TYPED}' AND vehicle_ext_id = $1`, [`car:${r.id}`, vins[0]]);
      await mark(r.id, `${word(says[0].by)} reports this plate with VIN ${vins[0]}, so that is the car\u2019s VIN now. ${r.vin} was typed.`); joined += 1; continue;
    }
    const there = r.elsewhere || []; if (!there.length || r.joined) continue;
    const plates = [...new Set(there.map((t) => t.plate))];
    if (plates.length > 1) { questions.push({ kind: 'typed_plate_differs', plate: r.plate, car_id: r.car_id }); continue; }
    const now = plates[0]; const [taken] = await tq(`SELECT car_id::int AS car_id FROM car_plate WHERE plate = $1 AND undone_at IS NULL AND to_day IS NULL AND car_id <> $2`, [now, r.car_id]);
    if (taken) { questions.push({ kind: 'plate_on_two', plate: now, car_id: r.car_id, other_car_id: taken.car_id }); continue; }
    const held = await hangsOn(tq, { plate: r.plate, since: r.first_day });
    if (!held.length) {
      const [p] = await tq(`SELECT id FROM car_plate WHERE id = $1 AND undone_at IS NULL AND to_day IS NULL`, [r.car_plate_id]);
      if (p) {
        await tq(`UPDATE car_plate SET undone_by = 'the app', undone_at = clock_timestamp(), undone_why = $2 WHERE id = $1`, [r.car_plate_id, `${word(there[0].by)} reports this car on ${now}, and nothing was ever recorded on ${r.plate}.`]);
        await tq(`INSERT INTO car_plate (car_id, plate, fleet_id, from_day, why) VALUES ($1, $2, $3, $4::date, $5)`, [r.car_id, now, r.fleet_id, r.first_day, `${r.plate} was typed; ${word(there[0].by)} reports ${now}.`]);
      }
    }
    await leaveRecords(tq, r);
    await mark(r.id, `${word(there[0].by)} reports this car on ${now}. ${held.length ? `${r.plate} stays on its history.` : `${r.plate} was typed.`}`); joined += 1;
  }
  return joined;
}

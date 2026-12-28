/* A CAR A PERSON ADDED, AND THE SAME CAR WHEN A PLATFORM REPORTS IT.
   ─────────────────────────────────────────────────────────────────────────
   sql/schema_v187.sql car_added; api/car_add.js writes the row. Runs at the top
   of syncCars (src/car_file.js): each hour in the worker, and before every
   write of the car file.

   THE CAR IS TYPED FIRST AND REPORTED LATER, and the two meet by themselves:

     the platform reports the same plate and the same VIN   nothing to do: one
                                                            row each, one car
     the platform reports the plate with another VIN        a question. A person
                                                            reads the card and
                                                            types the VIN once
                                                            more (api/car_add.js
                                                            settleVin)
     the platform reports the VIN on another plate          the plate was typed
                                                            wrong, or it changed.
                                                            The typed row leaves
                                                            the vehicle records,
                                                            so no list counts the
                                                            car twice

   A CAR'S VIN IS NEVER WRITTEN OVER HERE. It was, until the review of
   2026-12-28: "another VIN on the plate" was taken for a letter typed wrong, and
   every row of car_added was asked, for ever. So a typed car that had moved to a
   new plate, or been sold, got the VIN of the NEXT car on its old plate: its
   price, papers and visits then stood under a car we never had them for, and
   the new car was on no list at all. The two cases look the same from here. A
   car and the platform are now joined only on the SAME VIN; a row that is joined
   already, whose plate was ended or taken back, or whose car left us is not
   joined again. All it can still do is let go of its old plate, so the car that
   carries it now is seen (`release`).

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
export const word = (p) => WORD[p] || p || 'A platform';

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

/* Every car added by hand, with what the platforms say of its plate and of its
   VIN. `says` leaves out the VIN of the car that had the plate before, and one a
   person has looked at and set aside. */
export const typedRows = (q) => q(`SELECT a.id::int AS id, a.car_id::int AS car_id, a.car_plate_id::int AS car_plate_id, a.plate, a.fleet_id, a.was, a.joined_at IS NOT NULL AS joined, ${ymd('a.first_day')} AS first_day, k.vin,
        EXISTS (SELECT 1 FROM car_plate cp WHERE cp.id = a.car_plate_id AND cp.undone_at IS NULL AND cp.to_day IS NULL) AS on_plate,
        EXISTS (SELECT 1 FROM car_end e WHERE e.car_id = a.car_id AND e.undone_at IS NULL) AS left_us,
        EXISTS (SELECT 1 FROM vehicle_profile t WHERE t.platform = '${TYPED}' AND t.vehicle_ext_id = 'car:' || a.id) AS typed_record,
        (SELECT cp.plate FROM car_plate cp WHERE cp.car_id = a.car_id AND cp.undone_at IS NULL AND cp.to_day IS NULL ORDER BY cp.id DESC LIMIT 1) AS plate_now,
        (SELECT jsonb_agg(DISTINCT jsonb_build_object('vin', upper(btrim(p.vin)), 'by', p.platform)) FROM vehicle_profile p WHERE p.plate = a.plate AND p.platform <> '${TYPED}' AND coalesce(btrim(p.vin), '') <> ''
            AND upper(btrim(p.vin)) IS DISTINCT FROM a.vin_before AND NOT (upper(btrim(p.vin)) = ANY (a.vin_not))) AS says,
        (SELECT jsonb_agg(DISTINCT jsonb_build_object('plate', p.plate, 'by', p.platform)) FROM vehicle_profile p WHERE p.platform <> '${TYPED}' AND upper(btrim(p.vin)) = k.vin AND p.plate <> a.plate AND btrim(p.plate) <> '') AS elsewhere
      FROM car_added a JOIN car k ON k.id = a.car_id WHERE a.undone_at IS NULL ORDER BY a.id`);

/** What one row of typedRows asks for: 'same' and 'moved' join it, 'release'
    gives its old plate up, 'ask' is for a person, null is nothing to do. */
export function lookAt(r) {
  const says = r.says || []; const others = says.filter((s) => s.vin !== r.vin);
  if (r.left_us || !r.on_plate) { if (others.length && r.typed_record) return { do: 'release' }; if (r.left_us) return null; }
  else if (says.length > others.length) return r.joined ? null : { do: 'same', by: says.find((s) => s.vin === r.vin).by };
  else if (others.length) return { do: 'ask', kind: 'typed_vin_differs', reported: others };
  const there = r.elsewhere || []; if (!there.length || r.joined) return null;
  const plates = [...new Set(there.map((t) => t.plate))]; const now = plates.length === 1 ? plates[0] : plates.find((p) => p === r.plate_now);
  return now ? { do: 'moved', now, by: there.find((t) => t.plate === now).by } : { do: 'ask', kind: 'typed_plate_differs', reported: there };
}

/** A car that left us gives its plate up on its last day, when the plate is
    reported on another car: what addCar does when that car is typed. */
export const giveUpPlate = (tq, plate, carId) => tq(`UPDATE car_plate p SET to_day = greatest(coalesce(p.from_day, e.on_day), e.on_day) FROM car_end e
    WHERE e.car_id = p.car_id AND e.undone_at IS NULL AND p.plate = $1 AND p.car_id <> $2 AND p.undone_at IS NULL AND p.to_day IS NULL RETURNING p.id::int AS id, ${ymd('p.to_day')} AS to_day`, [plate, carId]);

export async function joinTyped(tq, { questions = [] } = {}) {
  const mark = (id, how) => tq(`UPDATE car_added SET joined_at = clock_timestamp(), joined_how = $2 WHERE id = $1 AND joined_at IS NULL`, [id, how]);
  let joined = 0;
  for (const r of await typedRows(tq)) {
    const l = lookAt(r); if (!l) continue;
    if (l.do === 'ask') { questions.push({ kind: l.kind, plate: r.plate, car_id: r.car_id }); continue; }
    if (l.do === 'release') { await leaveRecords(tq, r); continue; }
    if (l.do === 'same') { await mark(r.id, `${word(l.by)} reports the same plate and VIN.`); joined += 1; continue; }
    const now = l.now; const free = (await giveUpPlate(tq, now, r.car_id)).map((x) => x.to_day).sort().at(-1) || null;
    /* On another car of ours: syncCars asks about that, in the same words as for any car. */
    if ((await tq(`SELECT 1 FROM car_plate WHERE plate = $1 AND undone_at IS NULL AND to_day IS NULL AND car_id <> $2`, [now, r.car_id])).length) continue;
    const held = await hangsOn(tq, { plate: r.plate, since: r.first_day });
    if (!held.length && r.on_plate) {
      await tq(`UPDATE car_plate SET undone_by = 'the app', undone_at = clock_timestamp(), undone_why = $2 WHERE id = $1`, [r.car_plate_id, `${word(l.by)} reports this car on ${now}, and nothing was ever recorded on ${r.plate}.`]);
      await tq(`INSERT INTO car_plate (car_id, plate, fleet_id, from_day, why) VALUES ($1, $2, $3, greatest($4::date, $6::date + 1), $5)`, [r.car_id, now, r.fleet_id, r.first_day, `${r.plate} was typed; ${word(l.by)} reports ${now}.`, free]);
    }
    await leaveRecords(tq, r);
    await mark(r.id, `${word(l.by)} reports this car on ${now}. ${held.length || !r.on_plate ? `${r.plate} stays on its history.` : `${r.plate} was typed.`}`); joined += 1;
  }
  return joined;
}

/* HOW FAR WILL THIS CAR REALLY GO ON WHAT IS IN ITS BATTERY?
   ═════════════════════════════════════════════════════════════════════════
   The operator, 2026-12-25: "can we also predict the range from the battery?"

   WHY TESLA'S OWN FIGURE IS NOT THE ANSWER. `battery_range` is a RATING: the
   battery level times a fixed number for the model. Over the 79 cars measured
   on 2026-12-25 it was 2.28 to 5.32 km for each 1%, and it does not move with
   how the car is driven, the heat, or an hour of air conditioning at a hotel
   door. So the prediction here is measured on the car itself: how many
   kilometres it really drove for each 1% of battery it really used.

   ONE STRETCH is a run of driving with no charge inside it: the battery at its
   start, the battery at its end, and the kilometres between. The battery is
   seen by
     (a) Tesla's readings (tesla_reading, src/sources/tesla.js), at the car's
         own time, and
     (b) PowerDrive, the level a car arrived with when it was plugged in
         (charging_session.soc_start; 0 means the charger did not read it).
   Both go on ONE timeline per car, so a stretch can start at a Tesla reading
   and end at a PowerDrive plug. PowerDrive's level at the END of a charge
   would start the next stretch, and the code takes it when it is there. It is
   never there today: 0 of 1,234 sessions carried a `soc_end` (docs/COVERAGE.md,
   PowerDrive). So a stretch cannot yet run from one PowerDrive charge to the
   next, and before the first Tesla readings there is nothing to learn from.

   WHERE THE KILOMETRES COME FROM: THE TRACKER'S OWN ODOMETER
   (telemetry_snapshot.odometer, CABMAN and FMS), not the other three we hold.
     · Straight lines between position fixes miss every corner between them,
       and miss everything while the tracker is silent.
     · FMS's journeys are filed twice for some trips and cover only journeys.
     · Bookings know nothing of the empty kilometres, which use the battery too.
   A counter on the car counts through a silence and needs only its two ends.
   Tesla's own odometer would be better and is a paid read; the free one does
   not carry it.
   Each end of a stretch is placed between the last tracker fix before it and
   the first one after it, of the SAME tracker. What the counter moved between
   those two is how unsure that end is. If both ends together are unsure by
   more than a tenth of the stretch, that is a tracker gap and it is not used.

   WHAT IS LEFT OUT: under 10% used (a level is a whole number, so 1% either
   way is already 10% of it), a tracker gap, a counter that went back, and a
   rate no Tesla does (under 1 or over 7 km for each 1%: a parked week, or a
   charge nobody recorded). Last 60 days only, so it follows the season.
   A car needs 5 stretches and 100% of battery used in all. Until then the
   figure shown is Tesla's, it says so, and it says what is missing.

   HOW GOOD IS IT? backtest() answers that and nothing else may. It predicts
   every stretch from the car's OTHER stretches and reports the middle error.
   Until enough stretches exist it is null, and nobody may call this accurate.

   The arithmetic is pure functions, tested in test/tesla_range.test.mjs.
   learnRanges() reads the database once a night, in the collector, and leaves
   one small record, so a page reads an answer and never works one out. */

export const RULES = Object.freeze({
  days: 60, minUsed: 10, minStretches: 5, minUsedInAll: 100,
  minRate: 1, maxRate: 7, maxUnsure: 0.10, cap: 1.15, minChecks: 10,
  /* A level may rise by 1 with no charge: rolling downhill, or a cold battery
     warming. More than that is a charge we did not see. */
  riseAllowed: 1,
  /* How far either side of a moment to look for a tracker fix. */
  bracketDays: 3,
});
const CHARGING = new Set(['Charging', 'Starting']);
const ms = (t) => (t instanceof Date ? t.getTime() : typeof t === 'number' ? t : Date.parse(t));
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Cut one car's timeline into stretches with no charge inside.
    readings: [{at, pct, charging_state, added_kwh}], Tesla's, any order.
    charges:  [{from, to, start_pct, end_pct}], every charge we know of on this
              car; a level is null where it was not read or cannot be trusted. */
export function stretchesOf(readings, charges = []) {
  const ev = [
    ...readings.map((r) => ({ kind: 'reading', at: ms(r.at), pct: num(r.pct), on: CHARGING.has(r.charging_state), added: num(r.added_kwh) }))
      .filter((r) => Number.isFinite(r.at) && r.pct !== null),
    ...charges.map((c) => { const at = ms(c.from); const to = c.to == null ? at : Math.max(at, ms(c.to));
      return { kind: 'charge', at, to: Number.isFinite(to) ? to : at, a: num(c.start_pct), b: num(c.end_pct) }; })
      .filter((c) => Number.isFinite(c.at)),
    /* A charge before a reading of the same moment, so the reading is inside it. */
  ].sort((x, y) => x.at - y.at || (x.kind === 'charge' ? -1 : 1));
  const out = []; let first = null; let last = null; let low = null; let sure = null; let added = null; let busyTo = -Infinity;
  const close = () => { if (first && last && last.at > first.at) out.push({ from: first, to: last, used: first.pct - last.pct }); first = null; last = null; low = null; sure = null; };
  const see = (p) => { if (!first) first = p; last = p; low = low === null ? p.pct : Math.min(low, p.pct); };
  for (const e of ev) {
    if (e.kind === 'charge') {
      if (e.a !== null && e.at > busyTo && first && e.a <= last.pct + RULES.riseAllowed) see({ at: e.at, pct: e.a });
      close();
      busyTo = Math.max(busyTo, e.to);
      if (e.b !== null) see({ at: e.to, pct: e.b });
      added = null;
      continue;
    }
    if (e.at <= busyTo || e.on) { if (e.on) { close(); added = e.added; } continue; }
    /* `charge_energy_added` keeps the last charge's figure until another charge
       starts, so a new figure is a charge we have no other record of. It came
       somewhere after the last reading that carried the old figure: a reading
       in between that gave none may already be after it, so the stretch ends
       at the last one we are sure of. */
    const another = added !== null && e.added !== null && Math.abs(e.added - added) > 0.05;
    if (last && another) { if (sure) last = sure; close(); }
    /* Measured from the lowest level of the stretch, not from the reading
       before: 50, 51, 52, 53, 54 is a charge that never rose by two at once. */
    if (last && e.pct > low + RULES.riseAllowed) close();
    see({ at: e.at, pct: e.pct });
    if (e.added !== null) { added = e.added; sure = last; }
  }
  close();
  return out;
}

/** The counter at a moment, from the fixes either side of it:
    {before: {at, km}, after: {at, km}} → {km, unsure} | null. */
export function counterAt(at, b) {
  const x = b?.before; const y = b?.after;
  if (!x || !y) return null;
  const [t, t0, t1, k0, k1] = [ms(at), ms(x.at), ms(y.at), num(x.km), num(y.km)];
  if (k0 === null || k1 === null || k1 < k0 || !(t0 <= t && t <= t1)) return null;
  return { km: t1 === t0 ? k0 : k0 + ((k1 - k0) * (t - t0)) / (t1 - t0), unsure: k1 - k0 };
}

/** One stretch's kilometres, and why it is or is not used. `ends` is one entry
    a tracker: {source: {from: bracket, to: bracket}}. The surer tracker wins. */
export function measure(s, ends) {
  const base = { from: s.from.at, to: s.to.at, used: s.used, km: null, rate: null };
  if (!(s.used >= RULES.minUsed)) return { ...base, ok: false, no: 'small' };
  let best = null; let back = false;
  for (const [source, e] of Object.entries(ends || {})) {
    const a = counterAt(s.from.at, e.from); const b = counterAt(s.to.at, e.to);
    if (!a || !b) continue;
    const km = b.km - a.km;
    if (km < 0) { back = true; continue; }
    const unsure = a.unsure + b.unsure;
    if (!best || unsure < best.unsure) best = { source, km, unsure };
  }
  if (!best) return { ...base, ok: false, no: back ? 'counter' : 'gap' };
  const got = { ...base, km: best.km, rate: best.km / s.used, source: best.source, unsure: best.unsure };
  /* A car that stood still has 0 km and nothing to be a tenth of: it is the
     rate that refuses it, not the tracker. */
  if (best.unsure > RULES.maxUnsure * best.km && best.unsure > 0) return { ...got, ok: false, no: 'gap' };
  if (got.rate < RULES.minRate || got.rate > RULES.maxRate) return { ...got, ok: false, no: 'rate' };
  return { ...got, ok: true, no: null };
}

const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
/* The rate below which `p` of the battery used was driven. */
function rateAt(list, p) {
  const s = [...list].sort((a, b) => a.rate - b.rate); const all = sum(s, (x) => x.used); let run = 0;
  for (const x of s) { run += x.used; if (run >= p * all - 1e-9) return x.rate; }
  return s[s.length - 1].rate;
}

/** Kilometres for each 1% of battery, from the stretches that can be used.
    Weighted by the battery used, which is all the kilometres over all the
    battery: a 60% stretch says six times as much as a 10% one. */
export function learn(measured) {
  const use = measured.filter((m) => m.ok); const used = sum(use, (m) => m.used);
  const model = { samples: use.length, used: Math.round(used * 10) / 10,
    seen: measured.filter((m) => m.no !== 'small').length, gaps: measured.filter((m) => m.no === 'gap' || m.no === 'counter').length,
    km_per_pct: null, low: null, high: null };
  if (use.length < RULES.minStretches || used < RULES.minUsedInAll) return model;
  const rate = sum(use, (m) => m.km) / used;
  /* Low and high: what 80% of its own battery use fell between. Held around
     the middle, which a very lopsided list could otherwise step outside. */
  return { ...model, km_per_pct: rate, low: Math.min(rate, rateAt(use, 0.1)), high: Math.max(rate, rateAt(use, 0.9)) };
}

/** What our own figure still needs, in one short sentence. */
export function lacking(model) {
  if (!model) return 'Our own figure is worked out each night.';
  if (model.no_plate) return 'Not matched to our register, so its kilometres are unknown.';
  if (!model.seen) return 'No drive of 10% battery or more between charges seen yet.';
  if (!model.samples && model.gaps) return 'Its tracker missed the drives between charges.';
  if (model.samples < RULES.minStretches) return `Has ${model.samples} of the ${RULES.minStretches} drives between charges it needs.`;
  return `Has ${Math.round(model.used)}% of the ${RULES.minUsedInAll}% battery use it needs.`;
}

/** The range to show for one reading. `pct` is the level the car can use,
    `teslaKm` Tesla's own figure for it, `model` what learn() gave. */
export function predict({ pct, teslaKm, model }) {
  const level = num(pct); const t = num(teslaKm);
  const tesla = t === null ? null : Math.round(t);
  const samples = model?.samples || 0;
  if (level === null || !model || model.km_per_pct == null) {
    return { km: tesla, basis: tesla === null ? null : 'tesla', tesla_km: tesla, km_per_pct: null, samples, low_km: null, high_km: null,
      why: level === null ? 'The last reading gave no battery level.' : lacking(model) };
  }
  /* NEVER MORE THAN 1.15 TIMES TESLA'S FIGURE. A rating is close to the best a
     car can do. If our own measure says a car will beat it by more, the measure
     is what is wrong, and a driver sent out on it is who pays. */
  const top = t === null ? Infinity : t * RULES.cap;
  const km = (rate) => Math.round(Math.min(level * rate, top));
  return { km: km(model.km_per_pct), basis: 'predicted', tesla_km: tesla, km_per_pct: Math.round(model.km_per_pct * 100) / 100,
    samples, low_km: km(model.low), high_km: km(model.high),
    why: level * model.km_per_pct > top ? 'Held at 1.15 times Tesla’s figure.' : null };
}

/** HOW FAR OFF WOULD IT HAVE BEEN? Each stretch predicted from the same car's
    OTHER stretches, by the same rules: a car whose others would not be enough
    to predict from is not tested, because it would not have been predicted.
    byCar: one list of measured stretches a car. */
export function backtest(byCar) {
  const off = []; let cars = 0;
  for (const list of byCar) {
    const use = list.filter((m) => m.ok); let any = false;
    use.forEach((m, i) => {
      const others = learn(use.filter((_, k) => k !== i));
      if (others.km_per_pct == null || !(m.km > 0)) return;
      off.push((Math.abs(m.used * others.km_per_pct - m.km) / m.km) * 100); any = true;
    });
    if (any) cars += 1;
  }
  if (off.length < RULES.minChecks) return null;
  off.sort((a, b) => a - b); const h = off.length >> 1;
  const mid = off.length % 2 ? off[h] : (off[h - 1] + off[h]) / 2;
  return { cars, stretches: off.length, median_error_pct: Math.round(mid * 10) / 10 };
}

/* ── the nightly read ─────────────────────────────────────────────────── */

/* WHICH PLATE A VIN IS ON, from our register and never from Tesla (a car's
   name there is typed by whoever set it up).
   ─────────────────────────────────────────────────────────────────────────
   A plate has ONE VIN, and it is the one the rest of the product shows: the
   vehicle table, then Uber's profile, then Yango's, then the others, which is
   the order of garageCarsSql over vehicle_plate (sql/schema_v66.sql). Only
   then is a VIN given its plate.

   It read every profile row by itself until 2026-12-25 and took the newest.
   Yango files 104 cars on 58 VINs (COVERAGE), so with an Uber row and a wrong,
   newer Yango row on three cars, Tesla health listed one plate twice, the
   car's own page said it was not on the account, and a car's battery and tyre
   warning were shown on another car's plate.

   A VIN left on two plates (a car given a new one, or a VIN only Yango files
   and files twice) goes to the better source, then to the row a collector
   touched last: one row a VIN, one a plate. */
export const PLATE_BY_VIN = `SELECT DISTINCT ON (vin) vin, plate FROM (
    SELECT DISTINCT ON (plate) plate, upper(btrim(vin)) AS vin, ord, updated_at FROM (
      SELECT plate, vin, 0 AS ord, '' AS platform, '' AS ext, updated_at FROM vehicle
      UNION ALL
      SELECT plate, vin, CASE platform WHEN 'uber' THEN 1 WHEN 'yango' THEN 2 ELSE 3 END, platform, vehicle_ext_id, updated_at FROM vehicle_profile WHERE btrim(plate) <> ''
    ) every WHERE btrim(vin) <> '' ORDER BY plate, ord, platform, ext
  ) one WHERE length(vin) = 17 ORDER BY vin, ord, updated_at DESC NULLS LAST, plate`;

/* The fixes either side of each moment, for each tracker. UNIQUE (source,
   plate, captured_at) serves every one of these as a two-row index read. */
const BRACKETS = `SELECT p.i::int AS i, s.source, b.captured_at AS b_at, b.odometer AS b_km, a.captured_at AS a_at, a.odometer AS a_km
    FROM unnest($2::timestamptz[]) WITH ORDINALITY AS p(t, i)
   CROSS JOIN (VALUES ('fms'), ('cabman')) AS s(source)
   JOIN LATERAL (SELECT captured_at, odometer FROM telemetry_snapshot x WHERE x.source = s.source AND x.plate = $1 AND x.odometer > 0
                    AND x.captured_at <= p.t AND x.captured_at > p.t - interval '${RULES.bracketDays} days' ORDER BY x.captured_at DESC LIMIT 1) b ON true
   JOIN LATERAL (SELECT captured_at, odometer FROM telemetry_snapshot x WHERE x.source = s.source AND x.plate = $1 AND x.odometer > 0
                    AND x.captured_at >= p.t AND x.captured_at < p.t + interval '${RULES.bracketDays} days' ORDER BY x.captured_at LIMIT 1) a ON true`;

/** Every car's rate, and the check on them. One car at a time, so 60 days of
    readings for the whole fleet are never held at once. */
export async function learnRanges({ q, now = new Date() }) {
  const from = new Date(ms(now) - RULES.days * 86_400_000).toISOString();
  const cars = await q(`SELECT t.vin, p.plate, coalesce(v.fleet_id, vp.fleet_id) AS fleet_id FROM tesla_vehicle t
    LEFT JOIN (${PLATE_BY_VIN}) p ON p.vin = upper(btrim(t.vin)) LEFT JOIN vehicle v ON v.plate = p.plate LEFT JOIN vehicle_plate vp ON vp.plate = p.plate ORDER BY t.vin`);
  /* A PowerDrive level is believed only where the session names the car itself
     or its driver had one car that day. 'nearest_trip' is a guess between two
     cars: it still ends a stretch, and its level is not used. */
  const power = await q(`SELECT plate, started_at, stopped_at,
           CASE WHEN plate_basis IN ('session_plate', 'only_car') AND soc_start > 0 THEN soc_start END AS a,
           CASE WHEN plate_basis IN ('session_plate', 'only_car') AND soc_end > 0 THEN soc_end END AS b
      FROM charging_session WHERE started_at >= $1::timestamptz AND kwh > 0 AND plate IS NOT NULL`, [from]);
  const supers = await q('SELECT vin, started_at, stopped_at FROM tesla_supercharge WHERE started_at >= $1::timestamptz', [from]);
  const by = (rows, k) => { const m = new Map(); for (const r of rows) { if (!m.has(r[k])) m.set(r[k], []); m.get(r[k]).push(r); } return m; };
  const onPlate = by(power, 'plate'); const onVin = by(supers, 'vin');
  const out = {}; const lists = []; const byFleet = {};
  for (const c of cars) {
    if (!c.plate) { out[c.vin] = { no_plate: true, samples: 0 }; continue; }
    const readings = await q(`SELECT read_at AS at, coalesce(usable_battery_level, battery_level) AS pct, charging_state, charge_added_kwh AS added_kwh
        FROM tesla_reading WHERE vin = $1 AND read_at >= $2::timestamptz ORDER BY read_at`, [c.vin, from]);
    const charges = [...(onPlate.get(c.plate) || []).map((s) => ({ from: s.started_at, to: s.stopped_at, start_pct: s.a, end_pct: s.b })),
      ...(onVin.get(c.vin) || []).map((s) => ({ from: s.started_at, to: s.stopped_at, start_pct: null, end_pct: null }))];
    const big = stretchesOf(readings, charges).filter((s) => s.used >= RULES.minUsed);
    let ends = [];
    if (big.length) {
      const at = big.flatMap((s) => [s.from.at, s.to.at]).map((t) => new Date(t).toISOString());
      ends = big.map(() => ({}));
      for (const r of await q(BRACKETS, [c.plate, at])) {
        const k = (r.i - 1) >> 1; const side = (r.i - 1) % 2 ? 'to' : 'from';
        (ends[k][r.source] ||= {})[side] = { before: { at: r.b_at, km: r.b_km }, after: { at: r.a_at, km: r.a_km } };
      }
    }
    const measured = big.map((s, i) => measure(s, ends[i]));
    lists.push(measured); (byFleet[c.fleet_id || '-'] ||= []).push(measured);
    const m = learn(measured); const r4 = (v) => (v == null ? null : Math.round(v * 1e4) / 1e4);
    out[c.vin] = { ...m, km_per_pct: r4(m.km_per_pct), low: r4(m.low), high: r4(m.high) };
  }
  return { at: new Date(ms(now)).toISOString(), cars: out, check: backtest(lists),
    /* A reader of one fleet is told how the figure does on that fleet's cars. */
    checks: Object.fromEntries(Object.entries(byFleet).map(([f, l]) => [f, backtest(l)])), checks_needed: RULES.minChecks };
}

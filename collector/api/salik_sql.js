/* TOLLS: what the statements say was paid, what the platforms paid back, what
   each driver is charged and what stays with the company. One place.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 4.4 and 5.3; sql/schema_v164.sql toll_whose. The
   Salik page, a driver's pay (src/pay/facts.js), Profit per driver and the
   Income Statement's Salik line all read their tolls from here.

   A crossing is HIS when a person decided so, or when the app is sure he had
   the car (steps 0 to 2 of src/toll_match.js). One exception: during a booking
   on a platform that states no toll refund (a hotel, or Bolt for a fleet whose
   orders it refuses us) nobody could show him the refund he is owed, so it
   stays with the company, unless the pay rules say otherwise or a person
   decided it. Everything else is the company's until a person says otherwise.

   A REFUND IS COUNTED ONCE. It is the toll figure in the driver's Net Revenue
   (api/net_split.js), which each platform states once a day for cash and card
   trips together. The cash a passenger gave for the toll sits inside the cash
   he collected, and is never added here a second time.

   Fils in, fils out. */
const fils = (v) => Math.round((Number(v) || 0) * 100);
/* `$3`: the rule for jobs with no refund to see. */
const HIS = `(w.person_id IS NOT NULL AND (w.decision_id IS NOT NULL OR NOT (w.no_refund AND $3 = 'company')))`;

/** Per person: { cost, crossings, waiting } over [from, to]. `waiting`: the
    crossings that may be his and nobody has decided. */
export async function tollsByPerson(q, { from, to, noRefund = 'company', fleet = null }) {
  const out = new Map();
  const at = (r) => { const k = Number(r.p); if (!out.has(k)) out.set(k, { cost: 0, crossings: 0, waiting: 0, fleets: new Set() }); const x = out.get(k); for (const f of r.fleets) if (f) x.fleets.add(f); return x; };
  for (const r of await q(`SELECT w.person_id::text AS p, sum(w.amount)::text AS amount, count(*)::int AS n, array_agg(DISTINCT w.fleet_id) AS fleets FROM toll_whose w
       WHERE w.crossed_day BETWEEN $1::date AND $2::date AND ${HIS} AND ($4::text IS NULL OR w.fleet_id = $4) GROUP BY 1`, [from, to, noRefund, fleet])) { const x = at(r); x.cost = fils(r.amount); x.crossings = r.n; }
  for (const r of await q(`SELECT c->>'person_id' AS p, count(*)::int AS n, array_agg(DISTINCT w.fleet_id) AS fleets FROM toll_whose w CROSS JOIN LATERAL jsonb_array_elements(coalesce(w.candidates, '[]'::jsonb)) c
       WHERE w.state = 'doubtful' AND w.crossed_day BETWEEN $1::date AND $2::date AND c->>'person_id' IS NOT NULL AND ($3::text IS NULL OR w.fleet_id = $3) GROUP BY 1`, [from, to, fleet])) at(r).waiting = r.n;
  return out;
}

/** The statements' crossings, sorted by how each found its driver. */
export async function tollGroups(q, { from, to, noRefund = 'company', fleet = null }) {
  return (await q(`SELECT w.state, w.step, ${HIS} AS his, coalesce(w.no_refund, false) AS no_refund, count(*)::int AS n, sum(w.amount)::text AS amount FROM toll_whose w
       WHERE w.crossed_day BETWEEN $1::date AND $2::date AND ($4::text IS NULL OR w.fleet_id = $4) GROUP BY 1, 2, 3, 4 ORDER BY 2 NULLS LAST, 1`, [from, to, noRefund, fleet]))
    .map((r) => ({ state: r.state, step: r.step, his: r.his === true, no_refund: r.no_refund === true, crossings: r.n, amount: fils(r.amount) }));
}

/** What the approved runs charged drivers for tolls, dated in [from, to]: the
    standing `salik` lines of the driver accounts, in fils. */
export async function tollsCharged(q, { from, to }) {
  const rows = await q(`SELECT person_id::text AS p, sum(amount)::text AS amount FROM driver_ledger_standing WHERE type_code = 'salik' AND effective_on BETWEEN $1::date AND $2::date GROUP BY 1`, [from, to]);
  return new Map(rows.map((r) => [Number(r.p), fils(r.amount)]));
}

/** One driver's own crossings in [from, to], each with its day, minute, car and
    amount in fils: by the same rule as his toll cost above, so the list adds up
    to it. No gate: his own page (api/me_routes.js) shows no places. */
export async function crossingsOf(q, { person, from, to, noRefund = 'company' }) {
  return (await q(`SELECT w.crossing_id::text AS id, to_char(w.crossed_day, 'YYYY-MM-DD') AS day, to_char(w.crossed_at AT TIME ZONE 'Asia/Dubai', 'HH24:MI') AS time, w.plate, w.amount::text AS amount FROM toll_whose w
       WHERE w.crossed_day BETWEEN $1::date AND $2::date AND ${HIS} AND w.person_id = $4::bigint ORDER BY w.crossed_at DESC, w.crossing_id DESC`, [from, to, noRefund, person]))
    .map((r) => ({ ...r, amount: fils(r.amount) }));
}

/* THE SAME ANSWER FROM FEWER READS: the pages that were slow at production's size.
   ─────────────────────────────────────────────────────────────────────────
   Measured 2026-12-25 on a made-up database as large as production's (460,000
   bookings, 312,000 FMS journeys, 1.15 million alerts, 243,000 occupancy
   segments) before the one deploy. Nothing failed, but the same rows were read
   again and again inside one request. What is held here is both halves: how
   often a request may read the big tables, and that the answer is the one the
   old reads gave (each old statement is written out below as the reference).

   PROVED BY REVERTING, 2026-12-25, each alone:
     1. src/driver_tiers.js cpt reading jb again       -> "no page builds every booking…"
        where_money_routes.js without `once`           -> "the fleet statement is read once…"
        net_split.js without seat()                    -> "in whatever order the rows come"
        net_split.js km rounded per row, 1 decimal     -> "kilometres are the bookings' own sum"
        net_split.js with `open` made per module       -> "six pages asked…"
        net_split.js without the scope in the key      -> "…but never between…"
        net_split_routes.js reading the split again    -> "…once per request"
     2. segment_routes.js with the six facet reads     -> "one statement gives every list"
        occCountsOnce without the first-source test    -> "the first source is never looked up"
     3. capacity_routes.js with the second people read -> "the twelve weeks are read once"
     4. alertCoverage grouping the window              -> "the covered days are looked up…"
        drivingCount/ev without the count per kind     -> "events are counted before…"
     5. analytics_routes.js with the LATERAL           -> "the statements are read once…" */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { readSplit } from '../api/net_split.js';
import { alertCoverage } from '../api/alert_coverage_sql.js';
import { OCC_SOURCE_ORDER, occCountsOnce } from '../api/occupancy_sql.js';
import { peopleCount } from '../api/custody_sql.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const raw = new PGlite();
await applySchema(raw);
/* Every statement a request sends, so a test can count its reads. A turn of
   the event loop before each, as a database across a socket gives: without it
   PGlite answers a whole request before the next one is even read. `hold`
   makes the long read long, as it is at size. */
let log = [], hold = 0;
const turn = (s) => new Promise((done) => { if (hold && /AS no_fare/.test(s)) setTimeout(done, hold); else setImmediate(done); });
const db = new Proxy(raw, { get: (t, k) => (k === 'query' ? async (s, p, o) => { log.push({ s: String(s), p }); await turn(s); return t.query(s, p, o); }
  : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
const q = (t, p = []) => raw.query(t, p).then((r) => r.rows);
const { get } = await mountAll(db);
const asked = async (path) => { log = []; const r = await get(path); return { ...r, log: [...log] }; };
/* Every scan of one table in a plan, times the times it ran. */
const scansOf = async ({ s, p }, table) => {
  const [{ 'QUERY PLAN': plan }] = await q(`EXPLAIN (ANALYZE, FORMAT JSON) ${s}`, p);
  let n = 0;
  const walk = (x) => { if (x['Relation Name'] === table) n += x['Actual Loops']; (x.Plans || []).forEach(walk); };
  walk((typeof plan === 'string' ? JSON.parse(plan) : plan)[0].Plan);
  return n;
};

/* ── the made-up fleet ──────────────────────────────────────────────────── */
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two'), (3, 'Test Driver Three')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES
  ('uber','U-1',1,'human'), ('bolt','B-1',1,'human'), ('uber','U-2',2,'human'), ('uber','U-3',3,'human')`);
let n = 0;
const trip = (platform, acct, name, plate, at, price, { fee = null, pay = 'card', km = 10, fleet = 'ecosine' } = {}) => q(
  `INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km, raw)
   VALUES ($1,$2,$3,$4,$5,$6,$7::timestamptz,$7::timestamptz + interval '20 minutes','completed',$8,$9,'AED',$10,$11)`,
  [platform, fleet, `t${++n}`, acct, name, plate, at, price, pay, km, JSON.stringify(fee == null ? {} : { uber_payments: { service_fee: fee } })]);
/* Three equal thirds of a dirham on one day: the spare fils of the column has
   to go to one of them, and nothing about the money says which. */
await trip('uber', 'U-1', 'Test Driver One', 'A11111', '2026-12-08T06:00:00Z', 10.004, { fee: -2.504, km: 0.44 });
await trip('uber', 'U-2', 'Test Driver Two', 'A22222', '2026-12-08T07:00:00Z', 10.004, { fee: -2.504, km: 0.44 });
await trip('uber', 'U-3', 'Test Driver Three', 'A33333', '2026-12-08T08:00:00Z', 10.004, { fee: -2.504, km: 0.44 });
await trip('uber', 'U-1', 'Test Driver One', 'A11111', '2026-12-09T06:00:00Z', 20, { fee: -5, km: 0.44, pay: 'cash' });
await trip('uber', 'U-1', 'Test Driver One', 'A11111', '2026-12-10T06:00:00Z', 20, { fee: -5, km: 0.44 });
await trip('bolt', 'B-1', 'Test Driver One', 'A11111', '2026-12-08T10:00:00Z', 40, { pay: 'cash' });
await trip('hotel', null, 'Test Driver Two', 'A22222', '2026-12-08T13:00:00Z', 250);
await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses)
  VALUES ('uber','ecosine','2026-12-08','statement',0,0,0,0,0,-1.01,0)`);
/* An investor, so the statements read the split as well (api/investor.js). */
await q(`INSERT INTO driver_category_change (person_id, category, effective_from, source, set_by) VALUES (2, 'investor', '2026-12-01', 'manual', 'test')`);
const W = 'from=2026-12-08&to=2026-12-10', D = ['2026-12-08', '2026-12-10', null];

console.log('\n1. Net Revenue: one read of each thing');
{
  const CELLS = /AS no_fare/, FLEET = (l) => l.log.filter((x) => /FROM platform_account_day/.test(x.s)).map((x) => `${x.s.replace(/\s+/g, ' ')}${JSON.stringify(x.p)}`);
  const pages = ['/api/finance/income-statement', '/api/money/where', '/api/money/split/drivers', '/api/money/split/cars'];
  const got = [];
  for (const p of pages) got.push([p, await asked(`${p}?${W}`)]);
  check('all four answer', got.every(([, r]) => r.status === 200), JSON.stringify(got.map(([p, r]) => [p, r.status])));
  check('the bookings are cut by driver, car and day once per request',
    got.every(([, r]) => r.log.filter((x) => CELLS.test(x.s)).length === 1), JSON.stringify(got.map(([p, r]) => [p, r.log.filter((x) => CELLS.test(x.s)).length])));
  log = []; hold = 400;
  await Promise.all([...pages, '/api/economics/assets', '/api/economics/drivers'].map((p) => get(`${p}?${W}`)));
  hold = 0;
  const cuts = log.filter((x) => CELLS.test(x.s)).length;
  check('six pages asked for the same dates at one moment cut them once between them', cuts === 1, `${cuts} times`);
  const { withFleetScope } = await import('../src/fleet_scope.js');
  const { makeNetSplit } = await import('../api/net_split.js');
  let runs = 0;
  const some = makeNetSplit({ q: (s, p) => { if (CELLS.test(s)) runs += 1; return q(s, p); }, F: '', W: () => '', whereStatement: async () => ({ top: { earned: null, by_platform: [] } }) });
  await Promise.all([some([...D.slice(0, 2), null, 'ecosine']), withFleetScope(['ecosine'], () => some([...D.slice(0, 2), null, 'ecosine'])), some([...D.slice(0, 2), null, 'ecosine'])]);
  check('…but never between a reader of one fleet and a reader of both', runs === 2, `${runs} reads for two readers of both and one of one fleet`);
  const twice = (list) => [...new Set(list.filter((x, i) => list.indexOf(x) !== i))];
  const two = got.map(([p, r]) => [p, twice(FLEET(r))]).filter(([, t]) => t.length);
  check('the fleet statement is read once per request, not once for the page and once for its investors', two.length === 0, JSON.stringify(two).slice(0, 400));
  const his = await asked(`/api/driver/money-statement?person=1&${W}`);
  const commission = [...got.map(([, r]) => r), his].flatMap((r) => r.log.filter((x) => /\bjb AS\b/.test(x.s) && /\bcpt\b/.test(x.s) && !/\bown AS\b.*FROM jb/s.test(x.s.split('cpt').pop())));
  const built = async ({ s, p }) => {            // planned is not built: a CTE nobody pulls from runs zero times
    const [{ 'QUERY PLAN': plan }] = await q(`EXPLAIN (ANALYZE, FORMAT JSON) ${s}`, p);
    let n = 0;
    const walk = (x) => { if (x['Subplan Name'] === 'CTE jb') n += x['Actual Loops']; (x.Plans || []).forEach(walk); };
    walk((typeof plan === 'string' ? JSON.parse(plan) : plan)[0].Plan);
    return n;
  };
  const jb = [];
  for (const c of commission) jb.push(await built(c));
  check('no page builds every booking to find Bolt’s and Yango’s commission', jb.length > 0 && jb.every((x) => x === 0), `${jb.length} statements, ${jb.filter(Boolean).length} build it`);

  const base = await readSplit(q, [...D.slice(0, 2), null, null], Promise.resolve((await get(`/api/money/where?${W}`)).body.top));
  const back = await readSplit((s, p) => q(s, p).then((r) => r.reverse()), [...D.slice(0, 2), null, null], Promise.resolve((await get(`/api/money/where?${W}`)).body.top));
  /* A year of this is 50,000 rows in a process that may hold 512 MB: the
     database's own row goes as soon as it is read, and no second list is made.
     REVERSION, 2026-12-27: cells built with trips.map() -> fails. */
  let first = null;
  await readSplit((s, p) => q(s, p).then((r) => { if (r.length && 'no_fee' in r[0] && 'fares' in r[0]) first = { list: r, row: r[0] }; return r; }), [...D.slice(0, 2), null, null], Promise.resolve((await get(`/api/money/where?${W}`)).body.top));
  check('the split lets go of each database row as it takes it', first && !first.list.includes(first.row) && first.list[0].k?.startsWith(first.list[0].platform), JSON.stringify(first?.list[0]));
  const lines = (s) => s.drivers.rows.map((r) => [r.key, r.gross, r.fee, r.vat]).sort();
  check('in whatever order the rows come, the spare fils is on the same driver', eq(lines(base), lines(back)), JSON.stringify([lines(base), lines(back)]));
  const fees = base.atoms.filter((a) => a.day === '2026-12-08' && a.platform === 'uber').map((a) => a.fee).sort();
  check('…and the spare fils is there to place: three commissions of 2.504 make 7.51', eq(fees, [-250, -250, -251]), JSON.stringify(fees));
  const car = base.cars.rows.find((r) => r.key === 'A11111');
  const [{ km }] = await q(`SELECT sum(distance_km)::float AS km FROM trip WHERE plate = 'A11111'`);
  check('kilometres are the bookings’ own sum: 0.44 a day stays 0.44 and is not added as 0.4', Math.abs(car.km - km) < 0.001, `${car.km} vs ${km}`);
}

console.log('\n2. occupancy segments: one read of the window');
{
  const seg = (source, plate, a, b, verdict, reason, km) => q(`INSERT INTO occupancy_segment (source, plate, started_at, ended_at, fleet_id, duration_min, distance_km, verdict, verdict_reason)
    VALUES ($1,$2,$3::timestamptz,$4::timestamptz,'ecosine',extract(epoch FROM ($4::timestamptz - $3::timestamptz))/60,$5,$6,$7)`, [source, plate, a, b, km, verdict, reason]);
  const why = ['matched uber trip 0f0e0d0c-1111-2222-3333-444455556666', 'no completed booking overlaps; nearest is a bolt trip 12 min away', 'sensor clock 45 min behind the meter', null];
  let i = 0;
  for (const d of ['08', '09', '10']) for (const pl of ['A11111', 'A22222', 'A33333']) for (const h of [4, 9, 15]) {
    const at = (m) => `2026-12-${d}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`;
    const v = ['authorized', 'unauthorized', 'unknown'][i % 3];
    await seg('fms_trip', pl, at(0), at(20), v, why[i % 4], 3.25 + i);
    if (i % 2) await seg('cabman', pl, at(5), at(25), v, why[(i + 1) % 4], 3.5);
    if (i % 3) await seg('fms_live', pl, at(21), at(40), v === 'unknown' ? 'unauthorized' : v, why[(i + 2) % 4], 2.15);
    i += 1;
  }
  const r = await asked(`/api/segments?${W}&verdict=unauthorized&once=1`);
  const NOT_EXISTS = `NOT EXISTS (SELECT 1 FROM occupancy_segment r_once WHERE r_once.plate = o.plate AND r_once.verdict = o.verdict
      AND array_position(ARRAY['${OCC_SOURCE_ORDER.join("','")}']::text[], r_once.source) < array_position(ARRAY['${OCC_SOURCE_ORDER.join("','")}']::text[], o.source)
      AND r_once.started_at <= coalesce(o.ended_at, o.started_at) AND coalesce(r_once.ended_at, r_once.started_at) >= o.started_at)`;
  const [un] = await q(`SELECT count(*)::int AS n, count(*) FILTER (WHERE ${occCountsOnce('o')})::int AS once,
     count(*) FILTER (WHERE (${occCountsOnce('o')}) IS DISTINCT FROM (${NOT_EXISTS}))::int AS off FROM occupancy_segment o`);
  check('a ride two providers saw counts once, by the plain rule', un.off === 0 && un.once < un.n && un.once > 0, JSON.stringify(un));
  const plan = JSON.stringify(await q(`EXPLAIN (ANALYZE, FORMAT JSON) SELECT ${occCountsOnce('o')} AS o FROM occupancy_segment o WHERE o.source = '${OCC_SOURCE_ORDER[0]}'`));
  check('the first source is never looked up: nothing outranks it', !/"Relation Name":"occupancy_segment","Alias":"r_once"[^}]*"Actual Loops":[1-9]/.test(plan)
    && !/"Alias":"r_once","Startup Cost[^}]*"Actual Loops":[1-9]/.test(plan), plan.slice(0, 300));
  const windowReads = r.log.filter((x) => /FROM occupancy_segment o\s+WHERE/.test(x.s) && !/r_seen/.test(x.s.split('FROM occupancy_segment o')[0]));
  check('one statement gives every list beside the rows, and one the total', r.status === 200 && windowReads.length === 2, `${windowReads.length}: ${windowReads.map((x) => x.s.replace(/\s+/g, ' ').slice(0, 60)).join(' | ')}`);
  const ONCE = `(SELECT o.*, ${NOT_EXISTS} AS once FROM occupancy_segment o WHERE (o.started_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR o.fleet_id = $3)) o`;
  const f = r.body.facets, tidy = (list) => [...list].map((x) => JSON.stringify(Object.entries(x).filter(([k]) => k !== 'label').sort())).sort();
  const ref = {
    verdict: await q(`SELECT verdict AS key, count(*) FILTER (WHERE once)::int n, round(sum(distance_km::numeric) FILTER (WHERE once),1) km, count(*)::int segments FROM ${ONCE} GROUP BY 1`, D),
    plate: await q(`SELECT plate AS key, count(*) FILTER (WHERE once)::int n, count(*) FILTER (WHERE verdict='unauthorized' AND once)::int unauthorized,
       round(sum(distance_km::numeric) FILTER (WHERE verdict='unauthorized' AND once),1) unauth_km, count(*)::int segments FROM ${ONCE} GROUP BY 1`, D),
    day: await q(`SELECT to_char((started_at AT TIME ZONE 'Asia/Dubai')::date,'YYYY-MM-DD') AS key, count(*) FILTER (WHERE once)::int n, count(*) FILTER (WHERE verdict='unauthorized' AND once)::int unauthorized FROM ${ONCE} GROUP BY 1`, D),
  };
  const pick = (list, like) => list.map((x) => Object.fromEntries(Object.keys(like[0]).map((k) => [k, x[k]])));
  for (const k of Object.keys(ref)) check(`by ${k}: the figures the separate read gives`, f?.[k]?.length === ref[k].length && ref[k].length > 1 && eq(tidy(pick(f[k], ref[k])), tidy(ref[k])),
    `${JSON.stringify(f?.[k])?.slice(0, 260)} vs ${JSON.stringify(ref[k]).slice(0, 260)}`);
  const reasons = await q(`SELECT count(*)::int AS n, count(DISTINCT coalesce(verdict_reason,'-'))::int AS kinds FROM occupancy_segment`);
  check('by reason: every segment has one, trip ids and minutes folded away', f.reason.reduce((a, x) => a + x.segments, 0) === reasons[0].n && f.reason.length === reasons[0].kinds
    && f.reason.some((x) => x.key === 'matched uber trip <trip id>') && f.reason.some((x) => x.max_skew_min === 45), JSON.stringify(f.reason).slice(0, 300));
}

console.log('\n3. capacity: the twelve weeks once');
{
  /* Four months, so a month can be forecast; one person under two names. */
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km)
     SELECT 'bolt', 'ecosine', 'c' || g, CASE g % 3 WHEN 0 THEN 'B-1' WHEN 1 THEN 'B-7' ELSE NULL END, CASE g % 3 WHEN 0 THEN 'Test Driver One' WHEN 1 THEN 'TEST  Driver One' ELSE 'Test Driver Four' END,
            'A44444', timestamptz '2026-08-01T05:00:00Z' + g * interval '7 hours', timestamptz '2026-08-01T05:20:00Z' + g * interval '7 hours', 'completed', 30, 'card', 'AED', 5
       FROM generate_series(1, 440) g`);
  const r = await asked('/api/capacity');
  check('a week’s drivers are printed', r.status === 200 && r.body.ok === true && r.body.week?.drivers > 0, JSON.stringify(r.body).slice(0, 300));
  const people = r.log.filter((x) => /AS drivers?\b|int drivers/.test(x.s) && /local_day > \(SELECT/.test(x.s));
  check('the twelve weeks are read once, and the person is the stored one', people.length === 1 && !/\bWHEN '/.test(people[0].s), `${people.length} reads`);
  const [old] = await q(`WITH last AS (SELECT max(local_day) AS d FROM trip_norm WHERE is_booking),
       w AS (SELECT ((SELECT d FROM last) - local_day) / 7 AS wk, ${peopleCount()}::int drivers FROM trip_norm WHERE is_booking AND local_day > (SELECT d FROM last) - 84 GROUP BY 1)
     SELECT round(sum(drivers)::numeric / 12, 1) AS drivers FROM w`);
  const cells = await q(`SELECT local_dow AS dow, local_hour AS hour, max(n)::int AS most FROM (SELECT local_dow, local_hour, local_day, ${peopleCount()}::int n FROM trip_norm
      WHERE is_booking AND local_day > (SELECT max(local_day) FROM trip_norm WHERE is_booking) - 84 GROUP BY 1, 2, 3) x GROUP BY 1, 2 ORDER BY 1, 2`);
  check('…and both are what counting the names gave', r.body.week.drivers === Number(old.drivers)
    && eq(r.body.cells.map((c) => [c.dow, c.hour, c.most_drivers_seen]), cells.map((c) => [c.dow, c.hour, c.most])), `${r.body.week.drivers} vs ${old.drivers}`);
}

console.log('\n4. alerts: counted before they are joined');
{
  await q(`INSERT INTO vehicle_driver_day (plate, day, platform, driver_name, driver_ext_id, fleet_id, trips) VALUES
    ('A11111','2026-12-08','uber','Test Driver One','U-1','ecosine',3), ('A11111','2026-12-09','bolt','TEST DRIVER ONE','B-1','ecosine',2), ('A22222','2026-12-08','uber','Test Driver Two','U-2','ecosine',4)`);
  const kinds = ['Harsh Brake', 'OverSpeed', 'Main Power Lost', 'Sharp Turn', 'Idle'];
  await q(`INSERT INTO alert (platform, external_id, fleet_id, plate, alert_type, occurred_at)
     SELECT 'fms', 'a' || g, CASE WHEN g % 11 = 0 THEN 'egari' ELSE 'ecosine' END, 'A' || (1 + g % 3) * 11111, ($1::text[])[1 + g % 5], timestamptz '2026-12-07T19:40:00Z' + g * interval '19 minutes'
       FROM generate_series(1, 170) g`, [kinds]);
  for (const fleet of [null, 'egari']) {
    log = [];
    const c = await alertCoverage((s, p) => { log.push({ s, p }); return q(s, p); }, '2026-12-05', '2026-12-12', { fleet });
    const old = (await q(`SELECT to_char((occurred_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day FROM alert WHERE fleet_id = coalesce($1, fleet_id) GROUP BY 1 ORDER BY 1`, [fleet])).map((x) => x.day);
    check(`the covered days are the days with an event (${fleet || 'both fleets'})`, eq(c.days, old) && old.length >= 3, `${JSON.stringify(c.days)} vs ${JSON.stringify(old)}`);
  }
  const days = log.find((x) => /FROM alert/.test(x.s));
  check('the covered days are looked up one by one, not grouped out of every event', /EXISTS/.test(days.s) && !/GROUP BY/.test(days.s), days.s.slice(0, 200));
  const v = await asked(`/api/alerts/by-vehicle?${W}`), d = await asked(`/api/alerts/by-driver?${W}`), k = await asked(`/api/kpis?${W}`);
  const oldV = await q(`WITH ev AS (SELECT plate, alert_type, (occurred_at AT TIME ZONE 'Asia/Dubai')::date AS day FROM alert WHERE (occurred_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date),
       cu AS (SELECT DISTINCT ON (plate, day) * FROM vehicle_driver_day ORDER BY plate, day, trips DESC NULLS LAST, driver_name),
       j AS (SELECT ev.plate, ev.alert_type, c.driver_name, coalesce(nullif(c.person_key, ''), c.driver_ext_id) AS person FROM ev LEFT JOIN cu c ON c.plate = ev.plate AND c.day = ev.day),
       t AS (SELECT DISTINCT ON (plate) plate, name, n FROM (SELECT plate, person, mode() WITHIN GROUP (ORDER BY driver_name) AS name, count(*)::int n FROM j WHERE driver_name IS NOT NULL GROUP BY 1, 2) x ORDER BY plate, n DESC, name)
     SELECT j.plate, count(*)::int alerts, sum((alert_type ILIKE '%brake%')::int)::int harsh_brake, sum((alert_type ILIKE '%turn%')::int)::int sharp_turn, sum((alert_type ILIKE '%speed%')::int)::int overspeed,
            count(*) FILTER (WHERE alert_type !~* 'brake|accel|turn|speed')::int other, count(*) FILTER (WHERE driver_name IS NULL)::int unattributed, count(DISTINCT person)::int drivers,
            max(t.name) AS top_driver, max(t.n) AS top_driver_alerts FROM j LEFT JOIN t ON t.plate = j.plate GROUP BY 1 ORDER BY alerts DESC, plate`, D.slice(0, 2));
  check('by car: every count, the driver named and his own events are the old ones', oldV.length === 3
    && eq(oldV, v.body.rows.map((x) => Object.fromEntries(Object.keys(oldV[0]).map((c) => [c, x[c]])))), `${JSON.stringify(oldV)} vs ${JSON.stringify(v.body.rows)}`.slice(0, 600));
  const total = (await q(`SELECT count(*)::int n, count(*) FILTER (WHERE alert_type ~* 'power')::int device FROM alert WHERE (occurred_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date`, D.slice(0, 2)))[0];
  check('by driver and in the KPIs: driving events and device faults add up to every event', d.body.rows.reduce((a, x) => a + x.driving_alerts, 0) === total.n - total.device
    && d.body.rows.reduce((a, x) => a + x.device_alerts, 0) === total.device && JSON.stringify(k.body).includes(`"alerts":${total.n - total.device}`), `${JSON.stringify(total)} ${JSON.stringify(d.body.rows).slice(0, 300)}`);
  const all = [...v.log, ...d.log, ...k.log].filter((x) => /FROM alert\b/.test(x.s) && /ILIKE|~\*/.test(x.s));
  check('events are counted per car, day and kind before a name or a pattern is asked of them', all.length >= 3 && all.every((x) => /count\(\*\) AS n\s+FROM alert|count\(\*\) AS n FROM alert/.test(x.s)), JSON.stringify(all.filter((x) => !/count\(\*\) AS n\s+FROM alert/.test(x.s)).map((x) => x.s.slice(0, 300))));
}

console.log('\n5. who holds cash: the statements once');
{
  await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, cash, source) VALUES
    ('uber','ecosine','Test Driver One','U-1','2026-12-08',12.5,'statement'), ('uber','ecosine','Test Driver One','OTHER','2026-12-09',7.25,'statement'),
    ('uber','ecosine','Another Spelling','U-1','2026-12-10',3.1,'statement'), ('uber','ecosine','Test Driver Two','U-2','2026-12-08',99,'statement')`);
  const r = await asked(`/api/settlement/cash-exposure?${W}`);
  const one = r.body.drivers.find((x) => x.driver_ext_id === 'U-1');
  check('one person: the days under his name and the days under his account, a day under both once', r.status === 200 && one?.statement_cash === 22.85 && one?.statement_days === 3, JSON.stringify(one));
  const bolt = r.body.drivers.find((x) => x.driver_ext_id === 'B-1');
  check('his second account is met by the name alone', bolt?.statement_cash === 19.75 && bolt?.statement_days === 2 && bolt.person_rows === 2, JSON.stringify(bolt));
  check('nothing of the working reaches the page', r.body.drivers.every((x) => Object.keys(x).every((k) => !k.startsWith('_'))), JSON.stringify(Object.keys(one || {})));
  const list = r.log.find((x) => /cash_trips/.test(x.s));
  const scans = await scansOf(list, 'driver_statement_day');
  check('the statements are read once, not once per person on the list', r.body.drivers.length >= 2 && scans === 1, `${scans} scans for ${r.body.drivers.length} people`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

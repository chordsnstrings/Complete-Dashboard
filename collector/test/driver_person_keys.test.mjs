/* ── the driver page's person keys, one branch per way in (FIX-STATUS DRVQ) ─
   On production on 2026-12-18 the dashboard became "extremely slow". The
   cause was api/unauthorized_sql.js personKeysForDriver(). It found a
   driver's person keys with ONE scan of trip under three ORed conditions: the
   account id, the collapsing fold ('name:' || person_key) and the plain fold
   of driver_name. No index can serve an OR across an id and two computed
   names, so every call read the whole trip_econ_day_idx (764,238 trips). One
   driver's 6 keys took 33.6 s, and /api/driver/unauthorized ran it three
   times per request. At 09:36 UTC twelve of them ran at once (four driver
   pages open) and held every connection the API has.

   What has to hold:

   1 · THE SAME KEYS. The branch form returns exactly the old single scan's
       set, for key arrays that reach every branch: ids, both folds, a
       repeated-word name, odd spacing and case, an id-less hotel row, the
       degenerate key 'name:', a NULL element, and keys matching nothing. The
       old SQL is kept here verbatim as the reference.
   2 · EACH BRANCH CAN USE AN INDEX. With sequential scans off, the plan
       reaches trip only through trip_driver_requested_idx,
       trip_person_key_idx and trip_name_fold_idx. It never touches
       trip_econ_day_idx, the whole-table index the OR was reading.
   3 · THE INDEX IS SPELT AS THE QUERY SPELLS IT. sql/schema_v146.sql's
       expression is NAME_FOLD's, character for character. Otherwise the
       planner sees no index at all.
   4 · ONCE PER REQUEST. /api/driver/unauthorized resolves the keys once and
       hands them to its three reads as $3; it no longer runs the lookup in
       each of them. */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { personKeysForDriver, NAME_FOLD } from '../api/unauthorized_sql.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = (x) => JSON.stringify(x);

const pg = new PGlite();
await applySchema(pg);
const q = (t, p = []) => pg.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine'),('egari','Egari') ON CONFLICT DO NOTHING`);

/* The old lookup, verbatim as it stood before DRVQ (comments removed): the
   reference every key array below is compared against. */
const OLD = `SELECT DISTINCT pkey FROM ( SELECT coalesce(nullif(t.person_key, ''), t.driver_ext_id) AS pkey FROM trip t
  WHERE t.driver_ext_id = ANY($1) OR ('name:' || coalesce(t.person_key, '')) = ANY($1)
     OR ('name:' || lower(regexp_replace(btrim(t.driver_name), '\\s+', ' ', 'g'))) = ANY($1)
  UNION ALL SELECT unnest($1::text[]) ) s WHERE coalesce(btrim(pkey), '') <> ''`;
const NEW = personKeysForDriver('$1');

/* Trips reaching every branch. person_key is generated from driver_name
   (sql/schema_v53.sql), so the folds below are the ones production builds. */
let n = 0;
const trip = (platform, id, name, at = '2026-11-10T08:00:00+04:00') => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, status, price)
   VALUES ($1, $2, 'egari', 'K1', $3, $4, $5, 'completed', 10)`, [platform, `x${n++}`, id, name, at]);
await trip('uber', 'u-1', 'Amir Khan');                   // numbered: the account branch
await trip('uber', 'u-1', 'Amir  KHAN ');                 // same account, odd spacing and case
await trip('hotel', null, 'Amir Khan');                   // id-less: reached only through a fold
await trip('bolt', 'b-1', 'Sajid Gul Gul Muhammad');      // collapsing fold ≠ plain fold
await trip('hotel', '', 'Sajid Gul Gul Muhammad');        // id '' and a repeated-word name
await trip('yango', 'y-9', null);                         // no name: person_key falls back to the id
await trip('hotel', null, '   ');                         // a blank name: the degenerate key's row
await trip('uber', 'u-2', 'Someone Else');                // never asked for

const rows = await q(`SELECT driver_ext_id, driver_name, person_key FROM trip ORDER BY external_id`);
const fold = (await q(`SELECT DISTINCT person_key FROM trip WHERE driver_name ~ 'Sajid'`)).map((r) => r.person_key);
console.log('fixture person keys:', j(rows.map((r) => r.person_key)));

const sets = async (sql, keys) => (await q(sql, [keys])).map((r) => r.pkey).sort();
const CASES = [
  ['an account id alone', ['u-1']],
  ['an account plus its plain-fold name key', ['u-1', 'name:amir khan']],
  ['the plain fold of a repeated-word name', ['name:sajid gul gul muhammad']],
  ['the collapsing fold of the same name', fold.map((k) => `name:${k}`)],
  ['both folds and the account', ['b-1', 'name:sajid gul gul muhammad', ...fold.map((k) => `name:${k}`)]],
  ['an id-less channel through the plain fold only', ['name:amir khan']],
  ['the degenerate key name: alone', ['name:']],
  ['a NULL element and a key that matches nothing', [null, 'nobody', 'name:nobody at all']],
  ['an empty array', []],
  ['the no-name row, by its id', ['y-9']],
];
console.log('\n1 · the same keys as the single scan');
for (const [label, keys] of CASES) {
  const [a, b] = [await sets(OLD, keys), await sets(NEW, keys)];
  check(`${label}: ${j(b)}`, j(a) === j(b), `old ${j(a)} new ${j(b)}`);
}
check('…and the fixture does reach every branch (the plain fold finds the id-less hotel row)',
  (await sets(NEW, ['name:amir khan'])).length >= 2, j(await sets(NEW, ['name:amir khan'])));

console.log('\n2 · each branch reaches trip through an index');
await q('SET enable_seqscan = off');
const plan = (await q(`EXPLAIN ${NEW}`, [['u-1', 'name:amir khan']])).map((r) => r['QUERY PLAN']).join('\n');
await q('RESET enable_seqscan');
check('the account branch uses trip_driver_requested_idx', /trip_driver_requested_idx/.test(plan), plan);
check('the collapsing fold uses trip_person_key_idx', /trip_person_key_idx/.test(plan), plan);
check('the plain fold uses trip_name_fold_idx', /trip_name_fold_idx/.test(plan), plan);
check('…and nothing reads trip whole: no seq scan of trip, no trip_econ_day_idx',
  !/Seq Scan on trip\b/.test(plan) && !/trip_econ_day_idx/.test(plan), plan);

console.log('\n3 · the index is spelt as the query spells it');
const v146 = readFileSync(new URL('../sql/schema_v146.sql', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const idxExpr = (v146.match(/ON trip \((\(.*\))\)\s*\n\s*WHERE driver_name IS NOT NULL;/) || [])[1];
check('schema_v146 indexes NAME_FOLD exactly, partial on driver_name IS NOT NULL',
  idxExpr === NAME_FOLD('t').replace(/t\./g, ''), `${idxExpr} vs ${NAME_FOLD('t').replace(/t\./g, '')}`);
check('schema_v146 is registered', readFileSync(new URL('../src/schema_files.js', import.meta.url), 'utf8').includes("'schema_v146.sql'"));
check('the index exists after the schema replays',
  (await q(`SELECT 1 FROM pg_indexes WHERE tablename = 'trip' AND indexname = 'trip_name_fold_idx'`)).length === 1);

console.log('\n4 · once per request');
const ur = readFileSync(new URL('../api/unauthorized_routes.js', import.meta.url), 'utf8');
const handler = ur.slice(ur.indexOf("app.get('/api/driver/unauthorized'"));
const body = handler.slice(0, handler.indexOf('\n  }));'));
const code = body.replace(/\/\*[\s\S]*?\*\//g, '');
check('the handler calls personKeysForDriver once, before its three reads',
  (code.match(/personKeysForDriver\(/g) || []).length === 1
  && code.indexOf('personKeysForDriver(') < code.indexOf('const rowsP'), '');
check('…and the three reads take the resolved keys as $3',
  (code.match(/WITH me AS \(\$\{ME\}\)/g) || []).length === 3
  && /const ME = 'SELECT unnest\(\$3::text\[\]\) AS pkey';/.test(code)
  && /const params = \[p\[0\], p\[1\], meKeys, verdict, fleet\];/.test(code), '');

await pg.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

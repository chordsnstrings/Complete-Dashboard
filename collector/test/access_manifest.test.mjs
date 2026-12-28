/* EVERY ROUTE IS DECLARED — or the build fails.
   ═════════════════════════════════════════════════════════════════════════
   The access gate refuses a signed-in caller any /api path with no manifest
   entry (deny by default, ULM-DESIGN §9.1). So a route added in code and not
   declared is a page that works for anonymous visitors while sign-in is
   optional, and breaks for every signed-in person the moment it is not: the
   worst way to find out. This walks every route declaration in api/*.js and
   fails on any that api/access/manifest.json does not cover, and on any entry
   that is malformed or declares a route that no longer exists.

   REVERSION: delete one entry from manifest.json — "every route in code has
   an entry" fails and names it. */
import { readFileSync, readdirSync } from 'node:fs';
import { lookupEntry, allEntries, FOUR_EYES } from '../api/access/manifest.js';
import { CLASS_CODES, CAP_CODES, ROLE } from '../api/public/access_model.js';
import { parsePath } from '../api/access/shape.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const API = new URL('../api/', import.meta.url);
const declared = [];
for (const f of readdirSync(API)) {
  if (!f.endsWith('.js')) continue;
  const src = readFileSync(new URL(f, API), 'utf8');
  for (const m of src.matchAll(/\.(get|post|put|delete|patch)\(\s*(['"`])(\/api\/[^'"`]*)\2/g)) {
    declared.push({ method: m[1].toUpperCase(), path: m[3], file: f });
  }
}
const inCode = declared.filter((d) => !d.path.startsWith('/api/auth/') && !d.path.startsWith('/api/access/'));

console.log('\n1. coverage');
const missing = inCode.filter((d) => !lookupEntry(d.method, d.path.replace(/:[a-z_]+/gi, 'x')));
check(`every route in code has an entry (${inCode.length} routes)`, missing.length === 0,
  missing.map((d) => `${d.method} ${d.path} (${d.file})`).join('; '));
const codeKeys = new Set(inCode.map((d) => `${d.method} ${d.path}`));
const stale = allEntries().filter((e) => !codeKeys.has(`${e.method} ${e.path}`));
check('no entry declares a route that no longer exists', stale.length === 0, stale.map((e) => `${e.method} ${e.path}`).join('; '));
check('the sign-in and access routes decide for themselves', lookupEntry('GET', '/api/auth/me')?.self === true
  && lookupEntry('POST', '/api/access/users')?.self === true);
check('an undeclared path has no entry (so the gate refuses it)', lookupEntry('GET', '/api/nothing-here') === null);
check('the bare prefixes are not sign-in routes (/api/auth/ is the banner by another spelling)',
  !lookupEntry('GET', '/api/auth/')?.self && !lookupEntry('GET', '/api/access/')?.self);

console.log('\n2. every entry is well formed');
/* The Tesla token job on GitHub has no account here: it proves which job it is
   with a statement GitHub signs, inside the handler (api/tesla_keeper_routes.js,
   test/tesla_keeper.test.mjs). Named one by one, so any other write marked
   public, or left with no action, still fails below. */
const JOB_ONLY = ['/api/tesla/keeper/key', '/api/tesla/keeper/token'];
/* The drivers' own page (api/driver_door.js). A driver has no account and no role
   here: his session is a cookie of its own that opens these addresses and nothing
   else, and he writes only these five. His whole answer is about himself, so the
   grain is `self`. Both are named one by one, for the same reason as above.
   /api/me/leave (2026-12-28, finding P12): he asks for leave himself, where
   before he told a supervisor and nothing was written down. It writes one row
   that waits for a second person, only for the person of his own session, and
   changes no pay until the office approves it (api/hr_routes.js). */
const DRIVER_WRITES = ['/api/me/code', '/api/me/sign-in', '/api/me/sign-out', '/api/me/questions', '/api/me/leave'];
const bad = [];
for (const e of allEntries()) {
  const k = `${e.method} ${e.path}`;
  if (!CLASS_CODES.includes(e.subject)) bad.push(`${k}: subject ${e.subject}`);
  if (!e.carries.includes(e.subject)) bad.push(`${k}: carries lacks its subject`);
  for (const c of e.carries) if (!CLASS_CODES.includes(c)) bad.push(`${k}: carries ${c}`);
  for (const f of e.fields) {
    if (!CLASS_CODES.includes(f.class)) bad.push(`${k}: field class ${f.class}`);
    for (const p of f.paths) if (!parsePath(p).length) bad.push(`${k}: path "${p}"`);
  }
  for (const c of e.whole) if (!CLASS_CODES.includes(c)) bad.push(`${k}: whole ${c}`);
  if (!['record', 'list', 'aggregate', 'none'].includes(e.grain) && !(e.grain === 'self' && e.path.startsWith('/api/me/'))) bad.push(`${k}: grain ${e.grain}`);
  /* 'narrow' (2026-11-12, api/access/one_fleet.js): mixed for an
     unrestricted reader, narrowed in the handler for a one-fleet reader. */
  if (!['param', 'rows', 'global', 'mixed', 'narrow'].includes(e.fleet)) bad.push(`${k}: fleet ${e.fleet}`);
  if (e.fleet === 'rows' && !e.fleetRows.length) bad.push(`${k}: rows without paths`);
  if (e.cap && !CAP_CODES.includes(e.cap)) bad.push(`${k}: cap ${e.cap}`);
  if (e.method !== 'GET' && !e.cap && !JOB_ONLY.includes(e.path) && !DRIVER_WRITES.includes(e.path)) bad.push(`${k}: a write with no action`);
  if (e.search && (!e.search.param || !Array.isArray(e.search.classes)
    || !e.search.classes.every((c) => CLASS_CODES.includes(c)))) bad.push(`${k}: search ${JSON.stringify(e.search)}`);
  if (e.capBy) for (const c of [e.capBy.default, ...Object.values(e.capBy.map)]) if (!CAP_CODES.includes(c)) bad.push(`${k}: capBy ${c}`);
  /* A lift (AG-17, api/access/shape.js liftLevels) raises a class to the
     reader's level of the route's SUBJECT and nothing else: a lift to any
     other class would hand out a class the gate never judged this reader on.
     The lifted class must be one the route declares it carries. */
  for (const [cls, by] of Object.entries(e.lift || {})) {
    if (!CLASS_CODES.includes(cls)) bad.push(`${k}: lift ${cls}`);
    if (by !== e.subject) bad.push(`${k}: lift ${cls} to ${by}, not to the subject ${e.subject}`);
    if (!e.carries.includes(cls)) bad.push(`${k}: lifts ${cls} but does not carry it`);
  }
  /* Another door for one role (RUN, 2026-12-28): a role that exists, a class the
     route carries and that role holds. More than one action: known ones. */
  for (const [role, cls] of Object.entries(e.subjectFor || {})) {
    if (!ROLE[role]) bad.push(`${k}: subjectFor names no role ${role}`);
    else if (!ROLE[role].levels[cls]) bad.push(`${k}: subjectFor judges ${role} on ${cls}, which it does not hold`);
    if (!e.carries.includes(cls)) bad.push(`${k}: subjectFor ${cls} is not carried`);
  }
  for (const c of e.capAny || []) if (!CAP_CODES.includes(c) || !e.cap) bad.push(`${k}: capAny ${c}`);
  /* A lift for one role (api/access/shape.js liftForRoles) obeys the same
     rules, and names a role that exists. */
  for (const [role, lifts] of Object.entries(e.liftForRoles || {})) {
    if (!ROLE[role]) bad.push(`${k}: liftForRoles names no role ${role}`);
    for (const [cls, by] of Object.entries(lifts || {})) {
      if (!CLASS_CODES.includes(cls)) bad.push(`${k}: liftForRoles ${role} ${cls}`);
      if (by !== e.subject && by !== e.subjectFor?.[role]) bad.push(`${k}: liftForRoles ${role} lifts ${cls} to ${by}, not to the subject ${e.subject}`);
      if (!e.carries.includes(cls)) bad.push(`${k}: liftForRoles ${role} lifts ${cls} but does not carry it`);
    }
  }
}
check('classes, grains, fleet rules and actions are all known values', bad.length === 0, bad.slice(0, 20).join('; '));
const pub = allEntries().filter((e) => e.public).map((e) => e.path);
const roleLifted = allEntries().filter((e) => e.liftForRoles).map((e) => `${e.method} ${e.path}`).sort();
/* RUN, 2026-12-28 (docs/RUN-PLAN.md): each of these was a job its own role could
   not do. Finance: the hotel plan and the last day it pays by, the pick-up that
   says which hotel a ride is, the wage it approves, why a charging wallet is
   suggested for a driver (it answers that queue). HR: the wage it typed, in the
   driver sheet too, and whether an account it takes off a driver ever drove. */
check('one role is lifted on these reads and no other, each named with its reason',
  JSON.stringify(roleLifted) === JSON.stringify(['GET /api/charging/review', 'GET /api/driver-category', 'GET /api/export/driver-sheet.xlsx', 'GET /api/hotel-invoices/one', 'GET /api/hotel-invoices/rides', 'GET /api/leavers/money', 'GET /api/pay/contracts', 'GET /api/pay/service', 'GET /api/pay/terms', 'GET /api/people/one', 'GET /api/people/sheet']), roleLifted.join(', '));
const lifted = allEntries().filter((e) => e.lift).map((e) => `${e.method} ${e.path}`).sort();
check('only the two PowerDrive wallet reads lift a class (contact details, to the reader\'s driver cash)',
  JSON.stringify(lifted) === JSON.stringify(['GET /api/charging/driver', 'GET /api/charging/wallets'])
  && allEntries().filter((e) => e.lift).every((e) => JSON.stringify(e.lift) === '{"CT":"CASH"}'), lifted.join(', '));
check('the lifted wallet reads are audited, as every read of contact details is',
  allEntries().filter((e) => e.lift).every((e) => e.auditRead === true));
check('only the assistant\'s stored conversation shapes tables by their source route',
  JSON.stringify(allEntries().filter((e) => e.sourcedTables).map((e) => `${e.method} ${e.path}`)) === JSON.stringify(['GET /api/agent/state']));
/* The public driver API is the one deliberate addition (operator, 2026-12-16:
   "the api will be public" — FIX-STATUS PUB). Named here path by path, so any
   other route marked public still fails this check. */
const PUBLIC_OK = ['/api/health', '/api/ready', '/api/public/v1/drivers', '/api/public/v1/drivers/:id', '/api/public/v1/drivers/:id/photo', ...JOB_ONLY];
check('only the health checks, the public driver API and the Tesla job answer without signing in', pub.every((p) => PUBLIC_OK.includes(p)), pub.join(', '));
check('every change needs an action', allEntries().filter((e) => e.method !== 'GET' && !JOB_ONLY.includes(e.path) && !DRIVER_WRITES.includes(e.path)).every((e) => e.cap));
check('a driver\'s own page: these five writes and no other, every address of it his own, none of them public',
  JSON.stringify(allEntries().filter((e) => e.path.startsWith('/api/me/') && e.method !== 'GET').map((e) => e.path).sort()) === JSON.stringify([...DRIVER_WRITES].sort())
  && allEntries().filter((e) => e.path.startsWith('/api/me/')).every((e) => e.self === true && e.grain === 'self' && !e.public && !e.cap));
check('the two addresses of the Tesla job: exactly these, and a person\'s role never reaches them',
  JSON.stringify(allEntries().filter((e) => e.method !== 'GET' && e.public).map((e) => e.path)) === JSON.stringify(JOB_ONLY));
check('raw records and query plans are the Owner’s alone (subject RAW)',
  ['/api/schema/raw-fields', '/api/schema/raw-values', '/api/unauthorized/attributed/plan']
    .every((p) => lookupEntry('GET', p)?.subject === 'RAW'));
/* Except /api/probe/results, which reads the stored results of past probes
   and calls nobody: the Providers page every role opens. Its verbatim sample
   values are raw provider records, withheld below the Owner. */
check('probes spend quota, so they are an action', allEntries()
  .filter((e) => e.path.startsWith('/api/probe/') && e.subject !== 'RAW' && e.path !== '/api/probe/results')
  .every((e) => e.cap === 'collector.probe'));
check('reading stored probe results is not a probe, and its raw samples are withheld',
  lookupEntry('GET', '/api/probe/results')?.cap == null
  && lookupEntry('GET', '/api/probe/results')?.fields.some((f) => f.class === 'RAW' && f.paths.includes('surfaces[].fields[].values')));
check('cash pages are about cash', ['/api/ledger/entries', '/api/ledger/people', '/api/ledger/cash-position']
  .every((p) => lookupEntry('GET', p)?.subject === 'CASH'), ['/api/ledger/entries', '/api/ledger/people', '/api/ledger/cash-position']
  .map((p) => `${p}:${lookupEntry('GET', p)?.subject}`).join(' '));
check('the trigger’s action follows the job it asks for', lookupEntry('POST', '/api/settings/trigger')?.capBy?.map?.backfill === 'collector.backfill');
check('the trip search is held to the columns a role may see', JSON.stringify(lookupEntry('GET', '/api/trips/list')?.search?.classes) === '["ID","LOC","VEH"]');
check('the park ledger follows the fleet asked for (it ignored it until 2026-09-28)', lookupEntry('GET', '/api/finance/ledger')?.fleet === 'param');
/* A route narrowed by row must carry nothing counted over every fleet beside
   those rows: the HR roster's totals and upload history and the feeds'
   totals did, so a one-fleet reader was shown the other fleet's counts as
   theirs. REVERSION: set either back to fleet 'rows' — this fails. Since
   2026-11-12 both are 'narrow': their handlers count the totals for the one
   fleet too (test/access_one_fleet.test.mjs proves it) — still never 'rows'. */
check('answers that count every fleet beside their rows are not narrowed by row',
  ['/api/hr-roster', '/api/vehicles/feeds'].every((p) => ['mixed', 'narrow'].includes(lookupEntry('GET', p)?.fleet)),
  ['/api/hr-roster', '/api/vehicles/feeds'].map((p) => `${p}:${lookupEntry('GET', p)?.fleet}`).join(' '));
check('four-eyes routes are declared', Object.keys(FOUR_EYES).every((k) => { const [m, p] = k.split(' '); return lookupEntry(m, p)?.fourEyes; }));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

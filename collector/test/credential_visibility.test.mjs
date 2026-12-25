/* ── the Settings page was describing one process's environment ────────────
   The API and the collector are separate components with separate
   environments. UBER_WEB_COOKIE and YANGO_COOKIE are set on the collector
   worker and nowhere else, which is correct: only the collector calls those
   providers, and a web-facing service has no business holding a session cookie
   it never uses.

   But Settings is served BY the API, and it showed both as "unset". An
   operator reading that page would conclude the Uber session had expired and
   go capture a new one, while the collector had a working one all along — and
   a diagnostic I wrote reported exactly that before I checked the deployment
   spec and found the credential was there.

   So each process records what it can see, and the page shows the union. The
   rule these tests exist to enforce is the one that makes it safe: names and
   presence only. This table is read by a web service. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';

const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
await applySchema(db);

const { readFileSync } = await import('node:fs');
const src = readFileSync('src/settings.js', 'utf8');

console.log('\ncredential visibility: presence, never a value');

/* The whole safety argument in one assertion. If a value can reach this table
   it has been copied into something a web service reads, which is precisely
   where these credentials were deliberately not put. */
const fn = src.slice(src.indexOf('export async function recordCredentialVisibility'),
  src.indexOf('// Safe view for the Settings UI'));
check('the recorded row carries only component, key, configured and source',
  /\[r\.component, r\.key, r\.configured, r\.source\]/.test(fn), fn.slice(0, 200));
check('and no secret value is read into it at all',
  !/cache\[d\.key\]\s*\}/.test(fn) && !/enc\(|value:/.test(fn));
/* `cache[d.key] != null` is a presence test and is fine; assigning it is not. */
check('presence is tested, not captured',
  /const fromDb = cache\[d\.key\] != null;/.test(fn));

const cols = await q(
  `SELECT column_name FROM information_schema.columns WHERE table_name = 'credential_visibility'`);
const names = cols.map((c) => c.column_name).sort();
check('the table has no column a secret could be written to',
  JSON.stringify(names) === JSON.stringify(['component', 'configured', 'key', 'observed_at', 'source']),
  JSON.stringify(names));

console.log('\ncredential visibility: the page shows the union, not one environment');

/* What the page DRAWS, since 2026-12-25: these two read the text of app.js,
   and failed when the page moved to its own file without a word on it
   changing. REVERSION (run that day): isSet() reading `configured` alone ->
   the first check fails. */
const { keptChip } = await import('../api/public/settings.js');
const kept = (d) => keptChip(d).replace(/<[^>]*>/g, '').trim();
check('a credential held only by another component reads as held, not as unset',
  kept({ configured: false, seen_by: ['collector'] }) === 'Held by the collector', kept({ configured: false, seen_by: ['collector'] }));
check('and one held nowhere still reads as unset',
  kept({ configured: false, seen_by: [] }) === 'Not set', kept({ configured: false, seen_by: [] }));
check('…unless nothing is lost without it, which is said',
  kept({ configured: false, seen_by: [], optional: 'the other key does the same work' }) === 'Not set, optional');
check('describeSettings merges the other components in',
  /FROM credential_visibility/.test(src) && /seen_by:/.test(src));
/* A missing table must not take the Settings page down — it is new, and the
   API may boot against a database the migration has not reached. */
check('a database without the table degrades to the old behaviour rather than failing',
  /catch \{ elsewhere = \{\}; \}/.test(src));

console.log('\ncredential visibility: both components record');

const idx = readFileSync('src/index.js', 'utf8');
const server = readFileSync('api/server.js', 'utf8');
check('the collector records its view at boot', /recordCredentialVisibility\('collector'\)/.test(idx));
check('and hourly, since a settings change can arrive at any time',
  /cron\.schedule\('5 \* \* \* \*', \(\) => recordCredentialVisibility/.test(idx));
check('the api records its own, so the page can name the difference',
  /recordCredentialVisibility\('api'\)/.test(server));

console.log('\ncredential visibility: it round-trips');

const { recordCredentialVisibility, SETTING_DEFS, SETTING_DEFAULTS } = await import('../src/settings.js');
/* Against this database, not the module's own pool. The first version of this
   test called it bare, the pool could not resolve its host, and the assertion
   fell through to a branch that passed while testing nothing — which is worse
   than no test, because the suite then reports coverage it does not have. */
await recordCredentialVisibility('collector', db);
const stored = await q('SELECT component, key, configured, source FROM credential_visibility');
check('a row is written for every credential in the catalogue',
  stored.length > 10, String(stored.length));
check('all attributed to the component that recorded them',
  stored.every((r) => r.component === 'collector'), JSON.stringify(stored.slice(0, 2)));
/* Four sources, not three. A key with a code default — src/config.js resolves
   get('FMS_ECOSINE_USER', 'ecosinetranspor') and FMS has collected 41,809 trip
   rows with it — was being recorded as "unset", which the Settings page paints
   amber. Two of the three warnings on that page were credentials in daily use. */
check('every row names a source of environment, settings, default or unset',
  stored.every((r) => ['environment', 'settings', 'default', 'unset'].includes(r.source)),
  JSON.stringify([...new Set(stored.map((r) => r.source))]));
check('a credential the code supplies is recorded as configured, not as missing',
  stored.find((r) => r.key === 'FMS_ECOSINE_USER')?.source === 'default'
  && stored.find((r) => r.key === 'FMS_ECOSINE_USER')?.configured === true,
  JSON.stringify(stored.find((r) => r.key === 'FMS_ECOSINE_USER')));
check('and one nothing supplies is still unset',
  stored.find((r) => r.key === 'FMS_ECOSINE_PASS')?.source === 'unset',
  JSON.stringify(stored.find((r) => r.key === 'FMS_ECOSINE_PASS')));
/* describeSettings itself needs the module's own pool, which this test does not
   have — so the rule is asserted where it is decided: no secret may carry a
   code default at all, which is what makes publishing default_value safe. */
check('a default is never declared for a secret',
  SETTING_DEFS.filter((d) => d.secret).every((d) => SETTING_DEFAULTS[d.key] == null),
  JSON.stringify(SETTING_DEFS.filter((d) => d.secret && SETTING_DEFAULTS[d.key] != null)
    .map((d) => d.key)));

/* Re-recording must update in place. Appending would grow a row per hour per
   credential for ever, and the page would then show a credential as held by
   'collector' long after it stopped being. */
const before = stored.length;
await recordCredentialVisibility('collector', db);
const after = await q('SELECT count(*)::int n FROM credential_visibility');
check('recording again updates rather than appends',
  after[0].n === before, `${before} -> ${after[0].n}`);

// A second component is its own set of rows, not a replacement for the first.
await recordCredentialVisibility('api', db);
const both = await q('SELECT DISTINCT component FROM credential_visibility ORDER BY 1');
check('a second component records alongside the first, not over it',
  JSON.stringify(both.map((r) => r.component)) === '["api","collector"]',
  JSON.stringify(both));

/* Which keys nothing is lost without (2026-12-25). Settings said "8 keys not
   set" on a page where none was needed. Each has to be a key the page really
   offers, with the reason a person reads; a key whose absence stops a source
   must not be in the list. REVERSION (run that day): UBER_CLIENT_ID added to
   MAY_BE_EMPTY -> the last check fails. */
{
  const { SETTING_DEFS, MAY_BE_EMPTY } = await import('../src/settings.js');
  const keys = new Set(SETTING_DEFS.map((d) => d.key));
  const gone = Object.keys(MAY_BE_EMPTY).filter((k) => !keys.has(k));
  check('every key said to be optional is one the page offers, with its reason', !gone.length && Object.values(MAY_BE_EMPTY).every((w) => w.length > 15), gone.join());
  const needed = ['UBER_CLIENT_ID', 'UBER_CLIENT_SECRET', 'BOLT_CLIENT_ID', 'YANGO_API_KEY', 'FMS_PASSWORD', 'CABMAN_PASSWORD', 'HOTEL_COOKIE'].filter((k) => keys.has(k));
  check('…and none a source stops without', needed.length >= 3 && needed.every((k) => !MAY_BE_EMPTY[k]), needed.filter((k) => MAY_BE_EMPTY[k]).join() || `only ${needed.length} known keys`);
  /* Which ones a job renews (the review of 2026-12-25): Tesla's token lasts
     eight hours, so Settings asked for a new one every day. REVERSION (run that
     day): `renews` dropped from the list the page is sent -> fails. */
  const { RENEWS_ITSELF, describeSettings } = await import('../src/settings.js');
  /* The function reads through the module's own pool, which has no server here;
     it is pointed at this file's database, as everything above is. */
  const { pool } = await import('../src/db.js');
  pool.query = (...x) => db.query(...x);
  const sent = await describeSettings();
  check('a key a job renews is sent with how, and no other key is', Object.keys(RENEWS_ITSELF).every((k) => keys.has(k))
    && sent.every((s) => (s.renews || null) === (RENEWS_ITSELF[s.key] || null)) && sent.some((s) => s.renews), JSON.stringify(sent.filter((s) => s.renews).map((s) => s.key)));
  const wordy = SETTING_DEFS.filter((d) => /JWT|the Sources page/.test(d.hint || '')).map((d) => d.key);
  check('no hint names a page that does not exist', !wordy.length, wordy.join());
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

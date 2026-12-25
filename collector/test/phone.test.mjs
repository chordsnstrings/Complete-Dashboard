/* The phone application, checked without a browser.
   ─────────────────────────────────────────────────────────────────────────
   /m is a second application at the same address, and the failure mode that
   matters most for it is silent: a screen that renders an empty state because
   the endpoint answered an envelope it did not expect looks exactly like a
   quiet week. Both People and Fleet did that on the first run against the real
   API, and nothing failed — the pages just said "nobody drove".

   So the shape adapters, the disclosure rules and the route table are checked
   here as plain functions. What needs a browser — that each screen paints, and
   that nothing overflows a 390px viewport — is test/phone_render.mjs.

   The PWA files are checked too, because a manifest with an icon that is not
   on disk installs an app with no icon, and a service worker precaching a
   module that has been renamed installs an app that cannot open offline.
*/
import { readFileSync, existsSync } from 'node:fs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const PUB = 'api/public';

/* ── the shape adapters ─────────────────────────────────────────────────
   Imported as source rather than executed: m/ui.js pulls in ../ui.js, which
   reaches for `document`. The two functions under test are pure, so they are
   lifted out and run — the alternative is a DOM shim that tests itself. */
const uiSrc = readFileSync(`${PUB}/m/ui.js`, 'utf8');
const lift = (name) => {
  const at = uiSrc.indexOf(`export const ${name} = `);
  if (at === -1) throw new Error(`${name} is not exported from m/ui.js`);
  const from = uiSrc.slice(at + `export const `.length);
  const end = from.search(/\n};\n/);
  // eslint-disable-next-line no-new-func
  return new Function(`const ${from.slice(0, end + 2)}\nreturn ${name};`)();
};
const unwrap = lift('unwrap');

/* ── the number a handset will dial ────────────────────────────────────
   Lifted out of ../ui.js the same way, for the same reason. Five tel: links
   in this product handed the STORED string to the href, and the stored string
   is not one shape: src/identity_link.js:72 records the hotel feed writing
   971558089547 where Uber writes +971558089547, and both spellings are live in
   the same column on #online-time. Without the plus a phone dials it as a
   local number — the dialler opens, the call does not connect, and nobody
   reads a failed call as a data problem. */
const uiSrcTop = readFileSync(`${PUB}/ui.js`, 'utf8');
const dialable = (() => {
  const at = uiSrcTop.indexOf('export const dialable = ');
  const from = uiSrcTop.slice(at + 'export const '.length);
  const end = from.search(/\n};\n/);
  // eslint-disable-next-line no-new-func
  return new Function(`const ${from.slice(0, end + 2)}\nreturn dialable;`)();
})();

console.log('\nevery stored spelling of one handset dials the same number');
check('Uber\'s spelling is already E.164', dialable('+971558089547') === '+971558089547');
check('the hotel feed\'s bare 971 gets its plus', dialable('971558089547') === '+971558089547');
check('the roster\'s 00971 becomes a plus', dialable('00971558089547') === '+971558089547');
check('a UAE national number becomes international', dialable('0558089547') === '+971558089547');
check('…and so does a bare mobile', dialable('558089547') === '+971558089547');
check('spaces, dashes and brackets are not dialled',
  dialable(' +971 55-808 9547 ') === '+971558089547');
check('a number that could be any country keeps its digits and gains NO country code',
  dialable('4155552671') === '4155552671',
  'guessing +971 onto a number that is not one dials a stranger');
check('nothing in, nothing out', dialable(null) === null && dialable('') === null
  && dialable('   ') === null && dialable('abc') === null);

console.log('\nand every tel: link in the product goes through it');
for (const f of ['driver.js', 'people.js', 'onlinetime.js', 'm/screens.js']) {
  const body = readFileSync(`${PUB}/${f}`, 'utf8');
  const raw = [...body.matchAll(/tel:\$\{([^}]*)\}/g)].map((m) => m[1])
    .filter((x) => !/dialable\(/.test(x));
  check(`${f} dials nothing raw`, raw.length === 0, raw.join('; '));
}

check('an envelope gives up its rows', unwrap({ rows: [1, 2, 3] }).rows.length === 3);
check('a bare array is an envelope with three rows', unwrap([1, 2, 3]).rows.length === 3);
check('…and reports itself untruncated', unwrap([1, 2]).truncated === false);
/* The defect this exists for: .rows off an array is undefined, and a screen
   reading `.length` on that throws or paints an empty state. */
check('an array never yields undefined rows', Array.isArray(unwrap([1]).rows));
check('null is an empty envelope, not a crash', unwrap(null).rows.length === 0);
check('a string is an empty envelope, not a crash', unwrap('nope').rows.length === 0);
check('the total comes from the envelope, not the page',
  unwrap({ rows: [1], people: 74 }).total === 74);
check('…from `total` as well', unwrap({ rows: [1], total: 12 }).total === 12);
check('…and from the nested totals the alert feed uses',
  unwrap({ rows: [1], totals: { vehicles: 118 } }).total === 118);
check('a cut list is marked cut', unwrap({ rows: [1], total: 9, truncated: true }).truncated === true);

/* ── the route table ────────────────────────────────────────────────────── */
const screensSrc = readFileSync(`${PUB}/m/screens.js`, 'utf8');
/* The shared component file both shells import — NOT m/ui.js, which is the
   phone's own renderer. standingNote lives here so the two cannot drift. */
const sharedUiSrc = readFileSync(`${PUB}/ui.js`, 'utf8');
/* Comments out first: these files explain themselves in prose, and a word
   inside a comment is not a route name or a line of code. */
const bare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const appSrc = readFileSync(`${PUB}/m/app.js`, 'utf8');

const tabIds = [...screensSrc.matchAll(/\{ id: '([a-z]+)', route: '([a-z]+)'/g)].map((m) => m[2]);
check('there are five destinations', tabIds.length === 5, tabIds.join(','));
const routed = screensSrc.slice(screensSrc.indexOf('export const SCREENS = {'));
for (const t of tabIds) {
  check(`the ${t} tab has a screen behind it`, new RegExp(`\\b${t}\\b`).test(routed));
}
/* The tab a page lights comes from the menu's own sections (../menu.js) since
   2026-12-25: five lists typed by hand had left sixteen pages with no tab lit,
   which reads as "you are nowhere". So EVERY page of the menu is asked, and
   the drill-downs with them. */
const { tabOf, SCREENS: LIVE, screenFor } = await import('../api/public/m/screens.js');
const { VIEWS } = await import('../api/public/menu.js');
check('every tab route is owned by its own tab', tabIds.every((t) => tabOf(t)?.id === t), tabIds.map((t) => `${t}:${tabOf(t)?.id}`).join(' '));
check('the detail pages are owned', tabOf('driver')?.id === 'people' && tabOf('vehicle')?.id === 'fleet');
check('every page of the menu lights a tab', VIEWS.every((v) => tabOf(v.id)), VIEWS.filter((v) => !tabOf(v.id)).map((v) => v.id).join(', '));

/* A detail page has a phone screen; its tabs are the desktop's own, in the
   frame. Both halves of that rule have to be present or `#driver/x/earnings`
   renders the person again under the wrong title. */
check('a sub-page of a detail page goes to the frame',
  LIVE.driver && LIVE.vehicle && screenFor('driver', undefined, 'x') === LIVE.driver && screenFor('driver', 'earnings', 'x') === null && screenFor('vehicle', 'trips', 'x') === null);

check('every screen the table names is defined', (() => {
  const body = bare(routed).slice(bare(routed).indexOf('{') + 1);
  const entries = body.slice(0, body.indexOf('};')).split(',')
    .map((x) => x.trim()).filter(Boolean);
  const impls = entries.map((e) => (e.includes(':') ? e.split(':')[1] : e).trim());
  return impls.length >= 12 && impls.every((fnName) =>
    new RegExp(`(async function|function|const) ${fnName}\\b`).test(screensSrc));
})());

/* ── disclosure ─────────────────────────────────────────────────────────
   A phone shows eight rows of seventy-four with no scrollbar to hint at the
   rest, so a cut list that does not say so is a lie of omission. */
check('the cut-list line exists', /export const cut = /.test(uiSrc));
/* The function's OWN body, found by its boundaries rather than by counting
   2,600 characters from its start. The character count was a guess that held
   until the People screen grew a comment explaining why it ranks on `money`
   and not on `revenue` — at which point `cut(` fell past the cut-off and this
   reported a disclosure that had never moved as missing. A test pinned to how
   long a function happens to be fails on every edit that is not a bug. */
const bodyOf = (name) => {
  const at = screensSrc.indexOf(`async function ${name}(`);
  if (at < 0) return '';
  const rest = screensSrc.slice(at + 1);
  const end = rest.search(/\n(?:async function |function |\/\* \u2500\u2500)/);
  return end < 0 ? rest : rest.slice(0, end);
};
for (const screen of ['people', 'fleet']) {
  const body = bodyOf(screen);
  check(`${screen} discloses that its list was cut`, body.length > 400 && /\bcut\(/.test(body));
}
/* A share taken over the rows that FITTED read 17% five times and summed to
   84%. The denominator must be everything. */
check('a share is taken over every row, not the visible ones',
  /const all = list\.filter[\s\S]*?const total = all\.reduce/.test(bare(uiSrc))
  && !/const total = rowsIn\.reduce/.test(uiSrc));

/* A percentile is a rank, and the two ends of it are not shares.
   "top 0%" is what the best driver in the fleet scored before this.

   The rule is unchanged; only its address is. The phone had its own copy of
   this phrasing and the desktop its own copy of the colour thresholds, and
   two of the sentences that produced were false — "lowest in the fleet" over
   a value equal to the median, and the same phrase over the fleet's WORST
   cancellation rate, which the server ranks inverted. Both shells call
   standingNote in ui.js now, so the assertion follows it there and this file
   checks that the phone stopped hand-rolling it. */
check('the phone does not write this sentence itself',
  !/'(highest|lowest) in the fleet'/.test(bare(screensSrc))
    && /standingNote\(m\)/.test(bare(screensSrc)));
check('the top of the fleet is not called "top 0%"',
  /p >= 100 \? 'top of the fleet'/.test(bare(sharedUiSrc)),
  '100 must get its own phrase; 100 - 100 is a share of nothing');
check('…and the bottom is named as a bottom',
  /bottom of the fleet/.test(bare(sharedUiSrc))
    && /`bottom \$\{p\}%`/.test(bare(sharedUiSrc)));
/* And the two ends never claim a DIRECTION, because half these metrics are
   ranked inverted and "lowest in the fleet" over the worst cancellation rate
   in the fleet reads as the best one. */
check('…neither end says highest or lowest of a VALUE',
  !/(highest|lowest) in the fleet/.test(bare(sharedUiSrc)),
  'the percentile is a rank; the value may run either way');

/* "1 days worked", under a tile reading 10, on the production render of a
   one-day window — in three places, all of them `${n} days worked` written
   out. This file already has countOfDays for exactly this. */
check('a count of one day is not "1 days"',
  !/\$\{[a-zA-Z0-9_.?]+days_worked\} days worked/.test(bare(screensSrc))
    && (bare(screensSrc).match(/countOfDays\(/g) || []).length >= 4,
  'seen on production 2026-09-06 in the profile header and both Bookings tiles');

/* ── the PWA files ──────────────────────────────────────────────────────── */
const manifest = JSON.parse(readFileSync(`${PUB}/manifest.webmanifest`, 'utf8'));
check('the manifest names the app', !!manifest.name && !!manifest.short_name);
check('it is installable as an app, not a tab', manifest.display === 'standalone');
check('it starts on the phone build', /ui=phone/.test(manifest.start_url));
check('it declares a maskable icon',
  manifest.icons.some((i) => i.purpose === 'maskable'));
for (const icon of manifest.icons) {
  const f = `${PUB}${icon.src}`;
  check(`${icon.src} is on disk`, existsSync(f));
  if (existsSync(f)) {
    const head = readFileSync(f).subarray(0, 8);
    check(`${icon.src} is a real PNG`, head.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));
  }
}
for (const s of manifest.shortcuts || []) {
  check(`the "${s.name}" shortcut points at the phone build`, /ui=phone/.test(s.url));
}

const sw = readFileSync(`${PUB}/sw.js`, 'utf8');
/* Comments blanked before the paths are read out. The array carries one
   explaining why daterange.js, tz.js and swr.js are in it, and an apostrophe
   in that prose ("the phone's three files") was read as the start of a path —
   nine imaginary shell files, each reported as missing. A lint that parses
   prose is a lint that fails on a comment. */
const shell = [...sw.slice(sw.indexOf('const SHELL_FILES'), sw.indexOf('self.addEventListener'))
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .matchAll(/'([^']+)'/g)].map((m) => m[1]);
check('the worker precaches a shell', shell.length >= 6);
for (const f of shell) {
  if (f === '/') continue;
  check(`the shell file ${f} exists`, existsSync(`${PUB}${f}`));
}
/* A cached POST would replay a credential write or a collection trigger. */
check('the worker never answers a POST from a cache',
  /request\.method !== 'GET'\) return;/.test(sw));
/* `fresh.ok` alone, or `fresh.ok && …` narrowing it further (the data cache
   also refuses a no-store answer — ULM-8); never a condition that widens it. */
check('a failed response is not cached as if it were good', /if \(fresh\.ok(\)| && )/.test(sw));
check('a cached answer says when it was stored', /x-sw-cached-at/.test(sw));
check('activate retires every cache that is not this version',
  /caches\.keys\(\)[\s\S]{0,120}caches\.delete/.test(sw));

/* ── the phone names whoever held the car, or says it does not know ───────
   The #unauthorized list read `r.driver_name`. /api/segments has never
   returned that field — it answers `drivers`, a comma-joined string, and
   `driver_refs`, name-and-id pairs, which is what the desktop's "Driver that
   day" column reads. So every row on the phone said "no driver". Measured on
   production 2026-09-03 over ?verdict=unauthorized&days=7: L63960 on 2 Sept
   was held by Roy Vellespen Ocdol, L45243 by Waseem Abbas Nabi and Zain Hassan
   Raja Nasrullah Khan, and the phone printed "no driver" against all of them.

   The wording was wrong even where the field really is null. An unauthorised
   journey is a car that MOVED with nobody accounted for; "no driver" reads as
   "nobody drove it", which is the opposite claim. */
{
  const { custodyText } = await import('../api/public/ui.js');
  /* The two shapes production actually returns, and the one that is genuinely
     empty — L82907 on 1 Sept carries drivers: null. */
  check('one custodian is named',
    custodyText({ drivers: 'Roy Vellespen Ocdol',
      driver_refs: [{ id: 'a', name: 'Roy Vellespen Ocdol' }] }) === 'Roy Vellespen Ocdol');
  check('a handover day names one and counts the other, rather than dropping it',
    custodyText({ drivers: 'Waseem Abbas Nabi, Zain Hassan Raja Nasrullah Khan',
      driver_refs: [{ id: 'a', name: 'Waseem Abbas Nabi' },
        { id: 'b', name: 'Zain Hassan Raja Nasrullah Khan' }] }) === 'Waseem Abbas Nabi +1',
    'a phone row has space for one name; "+1" is the difference between one '
    + 'person to ring and a question about which of two');
  check('…and asked for both, it gives both',
    custodyText({ driver_refs: [{ name: 'A One' }, { name: 'B Two' }] }, { max: 2 })
      === 'A One, B Two');
  check('a row with no driver on record says the driver is not known, not that '
    + 'nobody drove it',
    custodyText({ drivers: null, driver_refs: null }) === 'driver not known'
    && custodyText({}) === 'driver not known');
  check('the comma-joined string alone is enough, without the ref pairs',
    custodyText({ drivers: 'Solo Name Only' }) === 'Solo Name Only',
    'older rows and the same-day table hand over drivers without driver_refs');

  /* Comments blanked, or the rule matches the comment ABOVE the fix that
     explains the bug by naming it — the same way the shell-file lint above
     read an apostrophe in its own prose as a path. */
  const seg = screensSrc
    .slice(screensSrc.indexOf("deck.append(el('p', 'm-sec', 'The latest unauthorized trips'))"))
    .replace(/\/\*[\s\S]*?\*\//g, ' ');
  check('the phone list reads the fields the endpoint returns',
    /custodyText\(r\)/.test(seg.slice(0, 600)) && !/driver_name/.test(seg.slice(0, 600)),
    'r.driver_name is not a field /api/segments has ever answered');
  check('…and the words are not "no driver" anywhere on that screen',
    !/no driver/.test(seg.slice(0, 600)));
}

/* ── the version has to CHANGE, or the shell cache is permanent ───────────
   The worker is cache-first for the shell and its version string is the
   cache's identity: activate() deletes every cache that is not the current
   one, so bumping it is how a deploy reaches an installed phone. It was the
   literal 'fleet-v1' and never once changed, which pinned every phone that had
   opened the app to the bundle it first fetched, permanently.

   Reported from a real phone on 2026-09-03: a window picker offering "7 days /
   30 days / 90 days / 12 months" — the control replaced in fb24dbc — on a
   deploy that had been serving the calendar picker for weeks. The deploy was
   fine. Nothing could deliver it.

   So the server substitutes a hash of every file the worker can cache, and
   what is asserted here is that the mechanism exists, that it is derived from
   the shell rather than from a deploy id, and that it actually moves when a
   shell file does. */
{
  const srv = readFileSync('api/server.js', 'utf8');
  check('the server serves /sw.js itself, ahead of the static middleware',
    /app\.get\('\/sw\.js'/.test(srv)
    && srv.indexOf("app.get('/sw.js'") < srv.indexOf("app.use(express.static(join(__dir, 'public')"),
    'express.static would answer first and the literal would ship');
  check('…and rewrites the VERSION line with a hash of the shell',
    /const VERSION = '\[\^'\]\*';\/, `const VERSION = 'fleet-\$\{shellHash\}';`/.test(srv)
    || /VERSION = '\[\^'\]\*';[\s\S]{0,80}fleet-\$\{shellHash\}/.test(srv),
    'the substitution is what makes a deploy reach an installed phone');
  check('the hash is over the shell\u2019s CONTENT, not a deploy id',
    /h\.update\(readFileSync\(f\)\)/.test(srv) && !/DEPLOYMENT_ID/.test(srv),
    'a deploy that changed only server code must not retire every phone\u2019s cache');
  check('…and sw.js is excluded from its own hash',
    /name\.name === 'sw\.js'\) continue/.test(srv));

  /* Driven, not merely pattern-matched: the same computation over the real
     tree, once as it stands and once with one shell byte changed. */
  const { createHash } = await import('node:crypto');
  const { readdirSync } = await import('node:fs');
  const { join: j, extname } = await import('node:path');
  const exts = new Set(['.js', '.css', '.html', '.webmanifest']);
  const walk = (dir) => {
    const out = [];
    for (const n of readdirSync(dir, { withFileTypes: true })) {
      const full = j(dir, n.name);
      if (n.isDirectory()) { out.push(...walk(full)); continue; }
      if (n.name === 'sw.js') continue;
      if (exts.has(extname(n.name))) out.push(full);
    }
    return out;
  };
  const hashOf = (mutate) => {
    const h = createHash('sha256');
    for (const f of walk(PUB).sort()) {
      h.update(f.slice(f.indexOf('/public/')));
      h.update(mutate && f.endsWith('/m/app.js')
        ? Buffer.concat([readFileSync(f), Buffer.from('//x')]) : readFileSync(f));
    }
    return h.digest('hex').slice(0, 12);
  };
  const a = hashOf(false), b = hashOf(true);
  check('the version moves when a shell file changes by one byte', a !== b, `${a} vs ${b}`);
  check('…and is stable when nothing does', a === hashOf(false), a);

  /* Reaching the cache is not reaching the reader. A worker swap does not
     re-evaluate modules the page has already run, so without a reload the new
     shell sits in the cache until the reader cold-starts the app. */
  const m = readFileSync(`${PUB}/m/app.js`, 'utf8');
  /* …and never under a half-filled form: the new version waits for it. */
  check('the page reloads once when a new worker takes control, and not under a form being filled in',
    /controllerchange[\s\S]{0,300}if \(typed\(\)\) setTimeout\(go, 5000\); else location\.reload\(\)/.test(m));
  check('…guarded, because the reload brings up a worker that fires it again',
    /let reloading = false;[\s\S]{0,260}if \(reloading\) return;/.test(m),
    'an unguarded reload here is a boot loop on a screen a reader cannot leave');
  check('and a pull-to-refresh ASKS for a new worker rather than only '
    + 'telling the current one not to wait',
    /getRegistration\?\.\(\)[\s\S]{0,60}update\(\)/.test(m));
}

/* ── the boot switch ────────────────────────────────────────────────────
   The one change to a file the desktop also reads. If this regresses, every
   desktop reader gets the phone build or no build at all. */
const html = readFileSync(`${PUB}/index.html`, 'utf8');
check('the switch needs BOTH a coarse pointer and a narrow viewport',
  /max-width: 760px[\s\S]{0,60}pointer: coarse/.test(html));
check('?ui= overrides it', /ui=phone|getParameter|get\('ui'\)/.test(html));
check('the desktop bundle is still what a desktop loads',
  /phone \? '\/m\/app\.js' : '\/app\.js'/.test(html));
check('the phone stylesheet is only fetched on a phone',
  /if \(phone\)[\s\S]{0,400}m\/m\.css/.test(html));
check('the desktop shell is still in the document', /<aside class="side">/.test(html));
check('the phone mounts in its own element', /<div id="m"><\/div>/.test(html));
check('the manifest is linked', /rel="manifest"/.test(html));
check('iOS is told it is an app', /apple-mobile-web-app-capable/.test(html));
check('the notch is accounted for', /viewport-fit=cover/.test(html));

/* ── today is not a day yet ───────────────────────────────────────────────
   /api/trips/daily fills the window to its last day, and that day is TODAY —
   a few hours old when somebody opens this at breakfast. The phone averaged it
   into the daily rate and compared it against yesterday, so its headline read
   "the last full day ran down 81% on the one before it" every morning: 103
   bookings so far against yesterday's 543. Measured on production.

   The desktop already separates the two — gapBars draws today hollow and says
   it is still being collected. This is the same separation for a screen with
   no chart to hang it on. */
const scr = readFileSync(`${PUB}/m/screens.js`, 'utf8');
const mui = readFileSync(`${PUB}/m/ui.js`, 'utf8');

check('the phone has one place that separates today from the complete days',
  /export const splitToday/.test(mui));
check('…and it reuses the desktop’s answer to "is this today in Dubai"',
  /isToday/.test(mui) && /export const isToday/.test(readFileSync(`${PUB}/charts.js`, 'utf8')));
check('the Today screen averages over the complete days only',
  /const \{ complete, today: partial \} = splitToday\(daily\)/.test(scr));
/* The rendered sentence, not the word: the comment above the fix quotes the
   old wording to explain what went wrong, and a bare substring match on it
   fails for the explanation rather than for the code. */
check('…and no longer renders "The last full day ran …"',
  !/The last full day ran/.test(scr));
check('…naming the day it actually compared instead',
  /dayStr\(complete\[days - 1\]\.d\)/.test(scr));
check('…and reporting today separately, as still filling',
  /still being collected/.test(scr));
check('the Money screen drops today from its fares spark too',
  /const \{ complete: fullDays, today: partialDay \} = splitToday\(daily\)/.test(scr));

/* A COUNT CHART'S FLOOR IS ZERO, AND IT WAS THE SERIES' OWN MINIMUM.
   ─────────────────────────────────────────────────────────────────────────
   `lo` was Math.min(...v), so the smallest day in the window was drawn ON the
   baseline — a day with work and a day with none rendering identically, with
   no axis, no label and no caption to separate them.

   Reported from the phone as "I think one day's data is missing", on Shahab
   Ali Shaukat Hayat over 2026-09-01..09-08. Nothing was missing:
   /api/driver/daily returns all eight days — 12, 11, 11, 12, 12, 9, 14, 9 —
   and 9 was the minimum, so both 9s sat on the floor and the last one, the one
   carrying the end-dot, read as zero. Zero-based, that 9 sits at 64% of the
   chart's height.

   All four callers of spark() plot a count or an amount per day, every one of
   which has a meaningful zero. The RATING trend is a different renderer in
   api/public/ui.js and is correctly min-scaled — test/uber_profile.test.mjs
   guards that — which is the case `zeroBased: false` exists for. */
/* spark() moved to charts.js in reskin STEP 3 (docs/UI-REDESIGN-PLAN.md §3:
   "spark(values): moved from m/ui.js into charts.js so both shells share
   it"), and m/ui.js re-exports it, so the phone's four callers import what
   they always did. These checks read it where it now lives, and the first
   one also holds the re-export — a phone screen importing `spark` from
   './ui.js' must still find it. Changed deliberately; the review named this
   test as the one the move would break. */
const sparkSrc = readFileSync(`${PUB}/charts.js`, 'utf8');
check('m/ui.js re-exports the one sparkline from charts.js',
  /import \{[^}]*\bspark\b[^}]*\} from '\.\.\/charts\.js'/.test(mui)
  && /export \{[^}]*\bspark\b[^}]*\}/.test(mui) && !/export const spark/.test(mui));
check('the count sparkline puts its floor at zero, not at the smallest day',
  /const lo = zeroBased \? Math\.min\(0, \.\.\.v\) : Math\.min\(\.\.\.v\);/.test(sparkSrc),
  'the smallest day sat on the baseline, so 9 bookings and 0 rendered the same');
check('…and a negative value still keeps the true minimum, with zero on the chart',
  /Math\.min\(0, \.\.\.v\)/.test(sparkSrc),
  'Math.min(0, …) is the min for a series that goes negative and 0 for one that does not');
check('…while a caller whose zero is meaningless can still ask for the old scale',
  /zeroBased = true(, cls = null)? \} = \{\}\) =>/.test(sparkSrc),
  'a rating between 4.9 and 5.0 is a flat line on a zero-based axis');
check('the measurement that reported it is written down',
  /one day's data is missing/.test(sparkSrc) && /Shahab/.test(sparkSrc));

/* splitToday keyed on `d` alone. /api/driver/daily's rows carry `day`, so the
   driver and vehicle charts got today: null every time and drew the part-day
   that is still filling as though it were a whole one. */
check('splitToday finds today whichever key the rows use',
  /isToday\(last\?\.d \?\? last\?\.day\)/.test(mui),
  'the Today module keys on d, /api/driver/daily on day');
check('the driver and vehicle charts drop the part-day as the other two do',
  (scr.match(/splitToday\(daily(?: \|\| \[\])?\)/g) || []).length >= 4,
  'four charts on this phone, four exclusions');
check('…and say what they dropped and how far it has got',
  /today excluded, it is still filling: \$\{countOf\(n\(partialTripDay\.trips\)/.test(scr),
  'a chart that silently drops a day is a chart with a hole in it');
/* Read as "countOf is in an import from ../ui.js", not as its neighbours on
   the import line: the tiles beside it moved to ../moneytiles.js
   (FIX-STATUS LAZY10) and the literal neighbours went with them. */
check('…with countOf in scope, since it is the shared helper',
  /import \{[^}]*\bcountOf\b[^}]*\} from '\.\.\/ui\.js'/.test(scr),
  'it was used in the caption before it was imported, which throws at render');

/* ── the money a phone shows, and a note that went stale under it ─────────
   The rule here was written when `revenue` — sum(trip.price) — covered 875 of
   12,410 bookings, because Uber's trip export carries no fare column: the
   phone printed AED 65,367 under the word Revenue while the fleet had taken
   AED 469,438, so the screen was made to lead with `accounted` instead.

   The premise has since changed and the rule had to change with it.
   src/sources/uber.js:563 walks Uber's weekly PAYMENTS report and UPDATEs
   trip.price to the RIDER FARE; measured on production 2026-09-08, `revenue`
   covers 12,567 of August's 13,993 bookings (89.8%) and 9,610 of July's
   10,780. It is no longer one channel in three — it is the fleet's gross trip
   value, and a screen that hides it is hiding the figure an operator asked for
   by name: "we should get the trip value overall which was 35k yesterday".

   So both are shown, and the test pins the thing that actually matters — that
   neither can be read as a second opinion about the other. */
/* 2026-12-25, one name for one idea: `accounted` is a platform's statement
   where one was filed and a fare where none was, so it is on no phone screen
   any more. What the fleet keeps is Net Revenue, from the Income Statement,
   on both builds (test/phone_figures.test.mjs holds the two equal). */
check('the phone shows what the fleet keeps, by its one name',
  /label: T\.NET_REVENUE, key: 'w-net'/.test(scr) && !/label: 'Net earnings'/.test(scr));
check('…from the Income Statement, and never from `accounted`',
  /q\('\/api\/finance\/income-statement'\)/.test(scr) && !/\bk\.accounted\b/.test(scr.replace(/\/\*[\s\S]*?\*\//g, '')));
check('…and no tile is labelled Revenue over the fares figure',
  !/label: 'Revenue', value: money\(n\(k\.revenue\)\)/.test(scr));
/* Each screen pinned by the sub-line only IT carries. A bare
   /label: 'Trip value'/ passed against a renamed overview tile because the
   Today card three hundred lines above carries the same label — proved by
   reverting the overview tile alone and watching the suite stay green. */
check('…while Gross Revenue is shown beside it on Today’s month card',
  /label: T\.GROSS_REVENUE, key: 'w-gross'/.test(scr), 'what riders were charged and what the fleet keeps are two facts, not one figure twice');
check('…and it always carries the share of bookings that carry a price',
  /of \$\{fmt\(k\.trips\)\} bookings priced/.test(scr),
  'a window that includes today is understated here by construction and has to say so');
/* MONEY IN IS NOT ALWAYS THE SMALLER OF THE TWO, and copy that assumes it is
   will be false on every window that includes today. Measured on production
   2026-09-08: AED 7,170 of money in against AED 2,874 of trip value, because
   the statement half covers a week whose trips are mostly priced while the
   day's own Uber bookings are not priced yet. So no screen may describe one
   figure as a part of the other, or name their difference as commission. */
{
  const rendered = scr.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  check('no screen claims money in is a part of trip value',
    !/of that is net earnings/.test(rendered) && !/gap is what the platforms keep/.test(rendered),
    'money in exceeded trip value on 2026-09-08 and the sentence would have been nonsense');
  check('…the two are the first and the last line of one statement instead',
    /statement\(/.test(rendered) && /T\.INCOME_STATEMENT/.test(rendered));
}

/* The stale sentence itself, pinned so it cannot come back: a screen telling
   an operator that most of their work is missing from a figure that holds nine
   tenths of it makes a correct number look broken.

   Tested against the CODE with its comments stripped, and that distinction is
   the whole point. A block comment recording what the fleet used to look like
   and why the copy changed is what this repository asks every fix to leave
   behind; the same words in a rendered string are a lie told to a reader. A
   guard that cannot tell them apart forces the next person to delete the
   history in order to get the suite green. */
{
  const rendered = scr.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  check('no screen still tells a reader Uber prices nothing per trip',
    !/Uber publishes no per-trip fare/.test(rendered)
    && !/875 of 12,410/.test(rendered),
    'the weekly payments walk has priced ~90% of every month since it landed');
  check('…and the history of why it changed is still in the file',
    /875 of 12,410/.test(scr) && /89\.8%/.test(scr),
    'the measurement that retired a rule belongs beside the rule it retired');
}

/* Per km read AED 0 on production. Two faults compounding: it divided the
   PRICED fares by EVERY trip's distance — two different populations, 65,367
   over 154,746 km — and then Math.round turned the 0.42 into 0. The server
   already computes the rate over the trips reporting both, and names its
   base. */
check('per km comes from the server’s own rate, not a client division',
  /label: 'Revenue per km', key: 'per-km', value: n\(k\.revenue_per_km\) != null \? money\(n\(k\.revenue_per_km\)/.test(scr));
check('…to two decimals, because a rate under one dirham rounds to nothing',
  /revenue_per_km\), 'AED', 2\)/.test(scr));
check('…and no money figure on this screen is Math.round-ed into a whole',
  !/money\(Math\.round\(/.test(scr));

/* ── the phone says what it was built from too ────────────────────────────
   The desktop grew provenance first, and the phone is the surface an operator
   actually opens — the screenshots that started this audit were phone
   screenshots. Not a second implementation: the same sourceLine the desktop
   uses, so the two applications cannot describe the fleet's feeds
   differently. */
const mapp = readFileSync(`${PUB}/m/app.js`, 'utf8');
check('the phone stamps a source line on its screens',
  /async function akFoot/.test(mapp) && /line = sourceLine\(plats/.test(mapp));
check('…using the desktop’s helper rather than its own',
  /sourceLine/.test(mapp) && /from '\.\.\/ui\.js'/.test(mapp));
check('…unfiltered where the screen is unfiltered',
  /hidesChannel\(id\) \? await qAll/.test(mapp));
check('…over the whole record where the screen has no window',
  /whole: hidesRange\(id\)/.test(mapp));
check('…and never on a screen with nothing on it',
  /deck\.querySelector\('\.m-card, \.m-stat, \.m-row, \.m-lede'\)/.test(mapp));
check('the credential and settings screens are exempt',
  /NO_SOURCE = new Set\(\['more', 'sources', 'credentials', 'settings'\]\)/.test(mapp));
check('and the phone styles it rather than inheriting a desktop footer rule',
  /\.m-src\{/.test(readFileSync(`${PUB}/m/m.css`, 'utf8')));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

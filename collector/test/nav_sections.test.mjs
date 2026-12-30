/* A short rail, and nothing outside it.
   ─────────────────────────────────────────────────────────────────────────
   The rail used to hold thirty-six destinations in seven collapsible groups,
   and a detail page was lit through a PARENT map that named the top-level page
   it sat within. PARENT had entries for driver, vehicle, property, day,
   performer, action, slot, segments and segment — and NONE for `trip` or
   `cohort`, so #trip/<id> and #cohort/<key> lit nothing in the rail and forced
   no group open. The comment three lines above it described that exact defect
   as having been fixed for the other three.

   That is a hole a map develops silently: it is not wrong when it is written,
   it becomes wrong when somebody adds a view and does not think about the
   rail. So the map is checked against the two places views are declared — the
   VIEWS array and the V handler table — rather than against a list somebody
   maintains by hand, and a view added without a section fails here.

   Read as source rather than imported: app.js is a browser module with a
   top-level `document` and cannot be loaded in node. The shapes below are the
   ones the file actually uses, and each regex is anchored to a declaration
   rather than to prose. */
import { readFileSync, readdirSync } from 'node:fs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

/* The menu is menu.js since 2026-12-25 (the phone reads the same list); the V
   handlers are still app.js's. */
const src = ['menu.js', 'app.js'].map((f) => readFileSync(new URL(`../api/public/${f}`, import.meta.url), 'utf8')).join('\n');

/* ── what the file declares ──────────────────────────────────────────────── */
const SECTIONS = [...src.matchAll(/\{ id: '([A-Z][a-z -]+)', ic: '[^']*', to: '([a-z-]+)' \}/g)]
  .map((m) => ({ id: m[1], to: m[2] }));
const VIEWS = [...src.matchAll(
  /\{ id: '([a-z-]+)', label: '([^']*)', ic: '[^']*', sec: '([A-Z][a-z -]+)'(?:, grp: '([^']*)')?(?:, twin: '([^']*)')?(?:,\s*sub: '([^']*)')?/g)]
  .map((m) => ({ id: m[1], label: m[2], sec: m[3], grp: m[4] || null, twin: m[5] || null, sub: m[6] || null }));
/* Every V.<name> handler, which is the real list of addresses the router can
   reach — VIEWS is only the ones that also want a rail row. */
const HANDLERS = [...new Set([...src.matchAll(/^V\.([a-zA-Z]+) = /gm)].map((m) => m[1]))];
const drillBlock = src.match(/const DRILL_SECTION = \{([\s\S]*?)\};/);
const DRILL = drillBlock
  ? Object.fromEntries([...drillBlock[1].matchAll(/'?([a-z-]+)'?: '([A-Z][a-z -]+)'/g)].map((m) => [m[1], m[2]]))
  : {};

/* A RANGE, not a literal count — and the range is the invariant, which the
   literal never was.
   ─────────────────────────────────────────────────────────────────────────
   This read `SECTIONS.length === 6` and failed the day Finance was split back
   out of Money, which is a change the rail was supposed to be able to absorb.
   A test pinned to a number turns every deliberate navigation decision into a
   test failure and teaches whoever hits it to edit the number, which is the
   same as having no assertion at all.

   What actually matters is that the rail stays scannable. It held thirty-six
   destinations in seven collapsible groups and that is the failure this file
   was written about; below four the grouping is doing no work, above eight the
   rail is a menu again. Every other assertion here — each section lands on a
   real page inside itself, no section holds one page, no handler is orphaned —
   is the part that catches a mistake, and none of them cares how many there
   are. */
const RAIL_MIN = 4, RAIL_MAX = 8;
console.log('\nthe rail is a handful of sections and every one of them goes somewhere');
check('the rail is small enough to scan without a menu',
  SECTIONS.length >= RAIL_MIN && SECTIONS.length <= RAIL_MAX,
  `${SECTIONS.length} sections, expected ${RAIL_MIN}–${RAIL_MAX}`);
/* The regex above is the only thing that finds them, so an empty match reads
   as "nothing declared" rather than as a pass. */
check('…and the declarations were actually found', SECTIONS.length > 0, String(SECTIONS.length));
check('and each lands on a real page',
  SECTIONS.every((s) => VIEWS.some((v) => v.id === s.to)),
  JSON.stringify(SECTIONS.filter((s) => !VIEWS.some((v) => v.id === s.to))));
check('…on a page that is inside the section it lands from',
  SECTIONS.every((s) => (VIEWS.find((v) => v.id === s.to) || {}).sec === s.id),
  JSON.stringify(SECTIONS.filter((s) => (VIEWS.find((v) => v.id === s.to) || {}).sec !== s.id)));

console.log('\nevery page names a section, and no page names one that does not exist');
const names = new Set(SECTIONS.map((s) => s.id));
check('every VIEWS row carries a section', VIEWS.length >= 35, String(VIEWS.length));
const strays = VIEWS.filter((v) => !names.has(v.sec)).map((v) => `${v.id}→${v.sec}`);
check('and every one of them is a section that exists', strays.length === 0, strays.join(', '));
/* A section with one page needs no strip and reads as a category invented to
   hold one thing — which is what "Set up" was. */
const thin = SECTIONS.filter((s) => VIEWS.filter((v) => v.sec === s.id).length < 2);
check('no section holds fewer than two pages',
  thin.length === 0, thin.map((s) => s.id).join(', '));

console.log('\nand every address the router can reach lights something');
/* This is the assertion PARENT failed. `trip` and `cohort` had handlers and no
   entry, so two real addresses lit nothing at all. */
/* Settings, Your account, Access, Approvals and the fleet names sit OUTSIDE
   the rail's sections: they are reached from the masthead (the account box,
   the settings cog), belong to no section, and highlight none. */
const IGNORE = new Set(['notfound', 'account', 'fleetnames']);
const orphans = HANDLERS.filter((h) => !IGNORE.has(h)
  && !VIEWS.some((v) => v.id === h) && !DRILL[h]);
check('no V handler is missing from both VIEWS and DRILL_SECTION',
  orphans.length === 0, orphans.join(', '));
check('…including trip and cohort, which is the pair PARENT never covered',
  !!DRILL.trip && !!DRILL.cohort, JSON.stringify([DRILL.trip, DRILL.cohort]));
const badDrill = Object.entries(DRILL).filter(([, sec]) => !names.has(sec));
check('and every drill-down points at a section that exists',
  badDrill.length === 0, JSON.stringify(badDrill));

/* THE MENU THE OPERATOR APPROVED, 2026-12-25 (docs/MASTER-PLAN.md section 4),
   held page by page: what is in each section and in what order. A page added
   by a later stage is added here in the same commit. Stage 3 (2026-12-25)
   put every form under Record (Hotel payment and Advance limit joined it) and
   left the reports in Finance (Advances). Stage 7 (2026-12-25) added Car file,
   Handover and Profit per car. REVERSION: move any page
   to another section, or rename one, and this names it. */
console.log('\nthe approved menu');
const MENU = {
  Today: ['Today', 'To do', 'Shift plan', 'Month target', 'Today vs yesterday', 'Action list', 'Findings'],
  Finance: ['Income Statement', 'Revenue by platform', 'Revenue per car and driver', 'Charging', 'Driver pay', 'Pay run', 'Salik', 'Vehicle costs', 'Profit per car', 'Cars sold', 'Profit per driver', 'Revenue in detail',
    'Where the money is', 'How riders paid', 'Hotel and corporate accounts', 'Hotel invoices', 'End of service', 'Advances',
    'Settlements received', 'Payout check', 'Provider statements', 'Audit trail', 'Bank match', 'Month close'],
  Record: ['Cash hand-in', 'Take cash for Accounts', 'Cash of one day', 'Office cash box', 'Advance or deduction', 'Monthly payroll', 'Recovered trip', 'Hotel invoice', 'Hotel payment', 'Opening cash balances', 'Add drivers', 'Advance limit', 'Payroll and Salik totals', 'Salik statement', 'Add a car', 'Car file', 'Cost or supplier bill', 'Fine', 'Import a sheet', 'What is missing'],
  Drivers: ['Drivers', 'Headcount and status', 'Joiners and leavers', 'Leaving drivers', 'Top earners', 'Below target', 'Week on week', 'Category', 'Pay rules', 'Leave', 'Contracts', 'Warnings and notes', 'Drivers\u2019 questions',
    'Online Hours', 'Late starts', 'Cancellations', 'SMS log', 'Send a text'],
  Fleet: ['Fleet right now', 'Cars', 'Off the road', 'Garage', 'Service due', 'Spare parts', 'Accidents', 'Tesla health', 'Tesla control', 'Handover', 'Papers due', 'Driving safety', 'Tracker data'],
  'Unauthorized trips': ['Unauthorized trips', 'To review', 'Money recovered', 'Full list'],
  Operations: ['Fleet activity', 'Every booking', 'Complaints and lost property', 'Block Uber cash trips', 'Platforms', 'When bookings come in', 'Online time', 'Where cars wait', 'Routes', 'Airport',
    'Forecast', 'Driver cover', 'Why bookings changed', 'Automated findings'],
  'Records and set-up': ['HR documents', 'Office staff', 'Driver records', 'Possible duplicates', 'Suppliers', 'Cost types', 'Collection health', 'Missing days', 'Provider fields', 'Settings'],
};
check('the eight sections, in order', JSON.stringify(SECTIONS.map((s) => s.id)) === JSON.stringify(Object.keys(MENU)), JSON.stringify(SECTIONS.map((s) => s.id)));
for (const [sec, want] of Object.entries(MENU)) {
  const got = VIEWS.filter((v) => v.sec === sec).map((v) => v.label);
  check(`${sec}: its pages, in order`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
}
check('Finance keeps its three groups together', JSON.stringify([...new Set(VIEWS.filter((v) => v.sec === 'Finance').map((v) => v.grp))])
  === JSON.stringify(['Statements', 'Cash and balances', 'Checks']));
check('cash held by drivers and what hotels owe have places of their own',
  /settlement: \[\{ param: 'cash', ic: '[a-z-]+', label: 'Cash held by drivers', sub: '[^']+' \}, \{ param: 'receivables', ic: '[a-z-]+', label: 'Hotels owed', sub: '[^']+' \}\]/.test(src));
/* THE LINES (menu.js LINES, 2026-12-29): what the menu shows under a section, each
   named by its first page, the rest its tabs. Every name of the menu is on one
   line and one only, in its own section, so nothing a reader could reach is gone.
   REVERSION: take any name out of LINES, or put one on two lines. */
{
  const M = await import('../api/public/menu.js');
  const on = Object.entries(M.LINES).flatMap(([sec, lines]) => lines.flatMap((l) => l.map((id) => ({ id, sec, n: l.length }))));
  const names = [...M.VIEWS.map((v) => v.id), ...Object.entries(M.SUB_PAGES).flatMap(([v, l]) => l.map((x) => `${v}/${x.param}`))];
  const miss = names.filter((id) => on.filter((x) => x.id === id).length !== 1), strange = on.filter((x) => !names.includes(x.id)), moved = on.filter((x) => M.placeOf(x.id)?.sec !== x.sec);
  check(`every one of the ${names.length} names is on one line of the menu, in its own section`, !miss.length && !strange.length && !moved.length, JSON.stringify([miss, strange, moved]));
  check('the menu is short: no section has more than nine lines, and no line more than six pages', Object.values(M.LINES).every((l) => l.length <= 9 && l.every((x) => x.length <= 6)), JSON.stringify(Object.entries(M.LINES).map(([s, l]) => [s, l.length, Math.max(...l.map((x) => x.length))])));
  check('the pairs that answer one question stand on one line', M.lineOf('insights').ids.includes('playbook') && M.lineOf('same-person').ids.includes('identity'));
  check('a desk opens pages that exist', Object.values(M.DESKS).every((d) => d.name && d.pages.length >= 4 && d.pages.length <= 8 && d.pages.every((id) => names.includes(id))));
}
check('no two pages share a name', new Set(VIEWS.map((v) => v.label)).size === VIEWS.length);

/* A page is called by one name everywhere. The names it had before are still
   in comments, which record history; on screen, in the Excel files and in the
   agent's answers they send a reader to a page that is not in the menu. */
console.log('\nno sentence sends a reader to a page by a name it no longer has');
{
  const RETIRED = ['To-do list', 'Money per car and driver', 'Money by platform', 'Corporate & hotels', 'Bring a sheet in', 'Starting balances',
    'The lending line', 'What landed, and when', 'Payouts to the bank', 'Bank reconciliation', 'Cash and unpaid', 'Why trips changed', 'Rota gaps',
    'Better or worse', 'One person, two records', 'Map & replay', 'All unauthorized trips', 'Data sources', 'What each API offers', 'Collection gaps',
    'Money → ', 'People → ', 'Work → ', 'Sources → ', 'Set up → '];
  /* Comments out, strings left: block comments, then line comments that are
     not inside a URL. */
  const bare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
  const hits = [];
  for (const dir of ['../api/public/', '../api/public/m/', '../api/', '../src/']) for (const f of readdirSync(new URL(dir, import.meta.url)).filter((x) => x.endsWith('.js') && x !== 'identity_map.js')) {
    const t = bare(readFileSync(new URL(dir + f, import.meta.url), 'utf8'));
    for (const r of RETIRED) if (t.includes(r)) hits.push(`${dir.replace('../', '')}${f}: ${r}`);
  }
  check('every page is named as the menu names it', hits.length === 0, hits.join(' · '));
}

/* ── the shell says the page's name; the page must not say it again ─────────
   The rail's own register already prints each view's label as the <h1> and its
   `sub` as the sentence under it, before the view's module runs at all. A page
   that then opens with panel('<its own label>', '<its own sub>') puts the same
   heading and the same sentence on the screen twice, a few hundred pixels
   apart — which is the defect the platforms page was fixed for, hand-fixed,
   with nothing stopping the next page from doing it.

   The Online time page did it the day it was written, and rendered against the
   fixtures before anybody noticed. So the rule is checked rather than
   remembered, and it is checked on the SUB rather than only on the label: a
   sub is a whole sentence, so a module containing one verbatim is repeating
   the shell and not coincidentally agreeing with it. The label is checked too,
   but only in the panel-title position, because short labels like "Money" or
   "Work" appear as ordinary words all over these files. */
console.log('\nno page reprints the heading the shell already gave it');
const pages = readdirSync(new URL('../api/public/', import.meta.url))
  .filter((f) => f.endsWith('.js') && f !== 'app.js' && f !== 'menu.js');
const echoes = [];
const OWN = Object.fromEntries([...src.matchAll(/^ {2}'?([\w-]+)'?: '\.\/([\w-]+\.js)',$/gm)].map((m) => [m[1], m[2]]));
check('every page names the file that draws it', VIEWS.filter((v) => OWN[v.id]).length > 40, String(Object.keys(OWN).length));
for (const f of pages) {
  const body = readFileSync(new URL(`../api/public/${f}`, import.meta.url), 'utf8');
  for (const v of VIEWS) {
    if (v.sub && body.includes(v.sub)) echoes.push(`${f} repeats the sub of #${v.id}`);
    /* Its OWN page: Money in and out and a driver's page each carry a panel
       "How riders paid", which is the one name for that idea and not an echo
       of the page of that name (2026-12-25). */
    if (body.includes(`panel('${v.label}'`) && f === OWN[v.id]) echoes.push(`${f} panels the label of #${v.id}`);
  }
}
check('no view module reprints its own label or its own one-liner',
  echoes.length === 0, echoes.join('; '));

/* ── a control that governs nothing is not shown ────────────────────────
   Every control in the toolbar has a rule saying which pages it applies to,
   and the reason is written at api/public/data.js:330 — "an address that
   carries a filter the destination page hides is a filter nobody can see,
   change or undo". The grain select had no rule at all and so appeared on all
   sixteen windowless pages, bucketing a window they do not have and riding
   along into every link leaving them. It buckets a window, so it applies
   exactly where a window does. */
console.log('\nthe grain select follows the window it buckets');
check('grain is hidden wherever the range is',
  /setDisp\('#fGrain', lost \|\| hidesRange\(state\.view\)\);/.test(src),
  'setDisp(\'#fGrain\', lost) showed it on #live, #sources, #day, #trip, '
  + '#segment, #map, #compliance, #online-time and eight more');
check('…and still set both ways, so it is not lost for the rest of the session',
  /Still set BOTH ways rather than only hidden/.test(src));

console.log('\nthe collapsing-group machinery is gone, not merely unused');
check('no group heading is rendered', !/el\('button', `grp/.test(src));
check('and the stylesheet no longer styles one',
  !/#nav \.grp\{/.test(readFileSync(new URL('../api/public/app.css', import.meta.url), 'utf8')));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

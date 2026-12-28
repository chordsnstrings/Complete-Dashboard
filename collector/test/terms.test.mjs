/* ONE NAME FOR EACH THING — the label lint (REV1, docs/REVAMP-PLAN.md §2).
   ─────────────────────────────────────────────────────────────────────
   The operator, 2026-12-25: "Let's make all numbers name the same." The
   audit found the fleet's revenue after commission under eight names. A page
   that has moved to api/public/terms.js must not type a retired money label
   again — this test reads each moved file with its comments stripped and
   fails on any retired label in a string.

   MOVED (R1): the Income Statement, Where the money is, the driver Earnings
   tab's glance and the Money tab, and in app.js the fleet headlines (Fleet
   activity, Money in and out, the header strip). R2 adds the per-driver and
   per-car pages, the single-day page and the phone; until then they are
   listed in NOT_YET with what still says "Net earnings", so a file cannot
   quietly join or leave the list.
   REVERSION: put label: 'Earned' back on Where the money is's hero and the
   first check fails. */
import { readFileSync, readdirSync } from 'node:fs';
import { T, DEF, OPS, OPS_DEF, RETIRED, JOINED } from '../api/public/terms.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const code = (f) => readFileSync(new URL(`../api/public/${f}`, import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const quoted = (src, label) => {
  const e = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /* Case-sensitive: a label is written in its case; 'earned' is a data key. */
  return new RegExp(`['"\`]${e}['"\`]|['"\`]${e}\\b|label: ['"\`]${e}`).test(src);
};

console.log('\nthe files that have moved to the shared names');
for (const f of ['income.js', 'where.js', 'finance.js', 'finlines.js', 'earnglance.js', 'driverledger.js', 'vehicle.js', 'vehfile.js', 'profitcar.js']) {
  const src = code(f);
  const hits = RETIRED.filter((l) => quoted(src, l));
  check(`${f}: no retired money label`, hits.length === 0, JSON.stringify(hits));
  check(`${f}: imports its names from terms.js`, /from '\.\/terms\.js'/.test(src));
}

console.log('\napp.js: the fleet headlines');
{
  /* app.js may not import terms.js (the first screen's module cap), so it
     writes the names out — and must write them the same. */
  const src = code('app.js');
  /* The header strip's 'net earnings' cell is R4's, with the phone's Today
     cell (test/today_band.test.mjs holds the two shells to one module). */
  check('no "Net earnings" label left in app.js (the strip cell is R4’s)', !/['"`]Net earnings['"`]/.test(src));
  /* Fleet activity moved to its own file on 2026-12-25; it imports the names. */
  const ov = code('overview.js');
  /* #finance left app.js the same day (finance.js): it imports them too. */
  const fin = code('finance.js');
  check('Fleet activity, Revenue in detail and the strip say Net Revenue', /T\.NET_REVENUE/.test(ov) && /T\.NET_REVENUE/.test(fin) && /'Net Revenue \(est\.\)'/.test(src));
  check('…and read it from the Income Statement', /\/api\/finance\/income-statement/.test(ov) && /\/api\/finance\/income-statement/.test(fin)
    && /\/api\/finance\/income-statement/.test(code('today.js')));
  /* RETIRED (2026-12-25, finance 1): a total of Uber after its commission and
     the others before theirs is not a revenue figure of anything. Net Revenue
     is on the page instead; the old total must not come back to any file. */
  check('the mixed-basis total is on no Finance page', !/Mixed-basis revenue/.test(src) && !/Mixed-basis revenue/.test(fin) && !/Mixed-basis revenue/.test(code('where.js')));
}

console.log('\nthe list itself');
{
  check('every term has a one-line definition', Object.values(T).filter((t) => !['Income Statement'].includes(t)).every((t) => typeof DEF[t] === 'string' && DEF[t].length > 20),
    JSON.stringify(Object.values(T).filter((t) => !DEF[t])));
  check('no retired label is also a term', !RETIRED.some((r) => Object.values(T).includes(r)));
}

/* NOT YET (R2): what still says "Net earnings", and why. A file leaves this
   list only by moving — the check fails if a listed file no longer has it
   (move it to the list above) or an unlisted file gains it. */
console.log('\nnot yet moved (R2), pinned');
{
  const NOT_YET = []; // day.js was the last; it reads the Income Statement since 2026-12-28
  const all = ['day.js', 'economics.js', 'performers.js', 'topearners.js', 'drivers.js', 'm/screens.js', 'driver.js', 'vehicle.js', 'ui.js', 'pagemeta.js', 'earnwhere.js'];
  for (const f of all) {
    const has = /['"`]Net earnings/.test(code(f));
    if (NOT_YET.includes(f)) check(`${f}: still on the old name, listed for R2`, has, 'it moved: take it off NOT_YET and add it to the moved list');
    else check(`${f}: no "Net earnings" label`, !has);
  }
}

/* THE WHOLE PRODUCT, ONE NAME A FIGURE (the operator, 2026-12-28: "remember
   terminology should be all consistent everywhere").
   ─────────────────────────────────────────────────────────────────────
   Everything a person can read a figure's name in: every page, the phone, the
   Excel files, the e-mails, the lists the server writes and the assistant's
   columns. Two rules over each label (a whole quoted string, or the whole text
   of a table heading), with its unit taken off:
     1. it is none of the old names (JOINED and RETIRED in terms.js);
     2. if it is one of ours in other capitals, it is written as ours.
   Sentences are left alone: "over 3 completed trips" is English, not a name.
   REVERSION: label: 'Completion rate' back on compare.js fails rule 1, label:
   'Online hours' on any page fails rule 2, 'Km' back in money_workbook.js
   fails for the Excel files, and <th>Days driven</th> on targetmonth.js fails
   for the headings written as HTML. */
console.log('\none name for each figure, in every page, file and e-mail');
{
  const root = new URL('../', import.meta.url);
  const list = (dir, ok) => readdirSync(new URL(dir, root)).filter((f) => f.endsWith('.js') && ok(f)).map((f) => dir + f);
  /* Two kinds of name that are not ours to change: a feed's own words (the
     header of a report Uber writes, the statement line a platform prints), and
     the file that lists the names. */
  const THEIRS = new Set(['api/public/terms.js', 'api/public/source_health.js', 'api/public/uber_lines.js']);
  const files = [...list('api/public/', () => true), ...list('api/public/m/', () => true),
    ...list('api/', (f) => /_workbook\.js$|_statement\.js$|^monthly_pack|^month_close|^target_month|^agent_tools|^driver_routes|^history_routes|^where_money/.test(f)),
    ...['monthly_report', 'report_findings', 'daily_report', 'low_trips_email', 'analyst'].map((f) => `src/${f}.js`)].filter((f) => !THEIRS.has(f));
  /* `${T.NET_REVENUE} per trip` is a label too: the name is put in before the
     text is read, or a name built from two parts is seen by nobody. */
  const strip = (s) => s.replace(/\$\{(T|OPS)\.([A-Z_]+)\}/g, (m, l, k) => ({ T, OPS })[l][k] ?? m).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{(,])\/\/[^\n]*/gm, '$1');
  const unit = (l) => l.replace(/\s*\((AED|km|%|Uber|h)\)$/i, '').replace(/,? AED$/, '').trim();
  /* A label where a label is written: after label:, as a col()/figure()/tile()/
     row()/cell()/panel()/card() name, in a header array, or as a heading's text.
     A key ('completion'), a CSS class and a route are lower case and are never
     one of these names. */
  const LABEL = /'((?:[^'\\\n]|\\.){2,60})'|`([^`$\n]{2,60})`|>([^<>{}$\n]{2,60})<\/(?:th|dt|h[1-6]|b|span)>/g;
  const old = new Map([...Object.entries(JOINED), ...RETIRED.map((r) => [r, null])]);
  const ours = new Map([...Object.values(T), ...Object.values(OPS)].map((t) => [t.toLowerCase(), t]));
  const names = [];
  for (const f of files) {
    const src = strip(readFileSync(new URL(f, root), 'utf8'));
    for (const m of src.matchAll(LABEL)) {
      const raw = (m[1] ?? m[2] ?? m[3]).trim();
      if (!/^[A-Z]/.test(raw)) continue;
      names.push({ f, l: unit(raw), at: src.slice(0, m.index).split('\n').length });
    }
  }
  check(`the pages, files and e-mails were read (${files.length} files, ${names.length} capitalised strings)`, files.length > 150 && names.length > 4000);
  /* "Earned" is no name for money, and is one for two other things: the state
     of a car or a driver on a day (it earned, it stood), and days of leave. */
  const STATE = { 'api/public/economics.js': 'Earned', 'api/public/leave.js': 'Earned' };
  const back = names.filter((n) => old.has(n.l) && STATE[n.f] !== n.l);
  check('no figure is under an old name anywhere', back.length === 0,
    JSON.stringify(back.slice(0, 12).map((n) => `${n.f}: ${n.l}${old.get(n.l) ? ` → ${old.get(n.l)}` : ''}`)));
  const odd = names.filter((n) => ours.has(n.l.toLowerCase()) && ours.get(n.l.toLowerCase()) !== n.l);
  check('…and none of our names is written in other capitals', odd.length === 0,
    JSON.stringify(odd.slice(0, 12).map((n) => `${n.f}: ${n.l} → ${ours.get(n.l.toLowerCase())}`)));
  /* "Trips" alone does not say which count it is: every booking, or the ones
     driven to the end. It stood over all three kinds of number until
     2026-12-28 (a driver's bookings by distance, his pay's completed trips).
     It may stand where another party's own count is quoted, or a menu word. */
  const TRIPS_OK = new Set(['api/public/drivers.js', 'api/public/driver.js', 'api/public/pagemeta.js', 'api/public/coverage.js',
    'api/public/unauthorized.js', 'api/public/recovered.js', 'api/agent_tools.js']);
  const bare = names.filter((n) => n.l === 'Trips' && !TRIPS_OK.has(n.f));
  check('"Trips" alone heads no count of ours', bare.length === 0, JSON.stringify(bare.map((n) => `${n.f}:${n.at}`)));
  /* 3. a heading or a line that BEGINS with a name ("Booked km against
     revenue") says it as ours too. Names of two words and more; "Completed
     trips with no fare" and "Idle time between drivers" are English. */
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const two = [...ours.values(), ...old.keys()].filter((t) => t.includes(' ') && !['Completed trips', 'Idle Time'].includes(t));
  const begins = new RegExp(`^(${two.sort((a, b) => b.length - a.length).map(esc).join('|')})(?![\\w-])`, 'i');
  const heads = [];
  for (const f of files) {
    const src = strip(readFileSync(new URL(f, root), 'utf8'));
    for (const m of src.matchAll(/'((?:[^'\\\n]|\\.){4,200})'|`((?:[^`\\]|\\.){4,300}?)`/g)) {
      const raw = (m[1] ?? m[2]).trim(); const k = /^[A-Z]/.test(raw) && begins.exec(raw)?.[1];
      if (k && !two.includes(k)) heads.push(`${f}: ${raw.slice(0, 60)}`);
      else if (k && old.has(k)) heads.push(`${f}: ${raw.slice(0, 60)}`);
    }
  }
  check('…nor does a heading begin with one of them', heads.length === 0, JSON.stringify(heads.slice(0, 12)));
  check('every joined name leads to a name of ours', Object.values(JOINED).every((v) => typeof v === 'string' && v && !(v in JOINED)));
  check('every name of the operations list says what it counts', Object.values(OPS).every((t) => typeof OPS_DEF[t] === 'string' && OPS_DEF[t].length > 20),
    JSON.stringify(Object.values(OPS).filter((t) => !OPS_DEF[t])));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

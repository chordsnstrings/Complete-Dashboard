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
import { readFileSync } from 'node:fs';
import { T, DEF, RETIRED } from '../api/public/terms.js';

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
  check('Fleet activity, Income and cash and the strip say Net Revenue', /T\.NET_REVENUE/.test(ov) && /T\.NET_REVENUE/.test(fin) && /'Net Revenue \(est\.\)'/.test(src));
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
  const NOT_YET = ['actualearnings.js', 'day.js', 'moneytiles.js', 'm/screens.js'];
  const all = ['actualearnings.js', 'day.js', 'economics.js', 'moneytiles.js', 'performers.js', 'topearners.js', 'drivers.js', 'm/screens.js', 'driver.js', 'vehicle.js', 'ui.js', 'pagemeta.js', 'earnwhere.js'];
  for (const f of all) {
    const has = /['"`]Net earnings/.test(code(f));
    if (NOT_YET.includes(f)) check(`${f}: still on the old name, listed for R2`, has, 'it moved: take it off NOT_YET and add it to the moved list');
    else check(`${f}: no "Net earnings" label`, !has);
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

/* EVERY SENTENCE OF THE DRIVERS' PAGE, IN EVERY LANGUAGE.
   ─────────────────────────────────────────────────────────────────────────
   api/public/driver_words.js. A missing row would show English in the middle of
   an Arabic page, and a lost {place} would drop an amount or a date out of a
   sentence about somebody's pay. The third part is the other way round: every
   code the server can send (a kind of ledger line, a thing his pay waits for, a
   line of the pay sheet) has a sentence, because sentence() throws without one.

   REVERSIONS in driver_words.js (each run 2026-12-25, failed as named, then put
   back): {date} out of one Arabic sentence; w_part_month renamed; one Urdu row
   left out; a sentence the page asks for by name renamed. */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { LANGS, WORDS, sentence } from '../api/public/driver_words.js';
import { REASONS } from '../api/me_routes.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const keys = Object.keys(WORDS.en); const places = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
const digits = (s) => (s.replace(/\{\w+\}/g, '').match(/\d+/g) || []).sort().join();
const me = read('api/public/me/me.js');

console.log('\n1. the table');
check('three languages, English first', LANGS.map((l) => l.code).join() === 'en,ar,ur' && LANGS.filter((l) => l.dir === 'rtl').length === 2);
for (const l of LANGS.slice(1)) {
  const w = WORDS[l.code]; const wrong = (f) => keys.filter((k) => !f(k)); const all = (n, f) => check(`${l.english}: ${n}`, !wrong(f).length, wrong(f));
  all(`every one of the ${keys.length} sentences`, (k) => w[k]?.trim());
  all('no place lost', (k) => places(w[k]) === places(WORDS.en[k]));
  all('no digit in Arabic script', (k) => !/[\u0660-\u0669\u06f0-\u06f9]/.test(w[k]));
  all('the same digits as the English', (k) => digits(w[k]) === digits(WORDS.en[k]));
}
check('the file says at the top that nobody has checked them', /NOT CHECKED BY A\s+PERSON YET/.test(read('api/public/driver_words.js').slice(0, 1800)));

console.log('\n2. the page and the table');
const asked = [...me.matchAll(/\b(?:T|head)\('(\w+)'/g)].map((m) => m[1]); const used = new Set([...asked, ...[...me.matchAll(/'(\w+)'/g)].map((m) => m[1])]);
/* These come from the server as a code: section 3, and why there is no pay sheet. */
const ABSENT = [...read('api/me_routes.js').matchAll(/'(nothing_yet|not_worked_out)'/g)].map((m) => m[1]); const byCode = (k) => /^[wlkpro]_/.test(k) || ABSENT.includes(k);
check(`the ${asked.length} sentences the page asks for by name exist`, asked.length > 60 && asked.every((k) => WORDS.en[k]), asked.filter((k) => !WORDS.en[k]));
check('no sentence is kept that the page never says', keys.every((k) => used.has(k) || byCode(k)), keys.filter((k) => !used.has(k) && !byCode(k)));

console.log('\n3. every code the server can send');
{
  const engine = read('src/pay/engine.js'); const codes = (re) => [...new Set([...engine.matchAll(re)].map((m) => m[1]))]; const none = (p, list) => list.filter((k) => !WORDS.en[`${p}_${k}`]);
  const lines = codes(/\bline\('(\w+)'/g); const waits = codes(/\bwait\('(\w+)'/g);
  check(`the ${lines.length} lines of the pay sheet`, lines.length > 12 && !none('l', lines).length, none('l', lines));
  check(`the ${waits.length} things his pay can wait for`, waits.length > 8 && !none('w', waits).length, none('w', waits));
  const pg = new PGlite(); await applySchema(pg);
  const kinds = (await pg.query(`SELECT code FROM ledger_type WHERE (book IN ('advance', 'deduction') OR code IN ('commission', 'incentive', 'reimbursement')) AND code NOT LIKE 'correction%' ORDER BY 1`)).rows.map((r) => r.code);
  check(`the ${kinds.length} kinds of line on his account`, kinds.length > 8 && !none('k', kinds).length, none('k', kinds));
  check('the reasons he can give, and the answers he can be given', !none('r', REASONS).length && !none('o', ['stands', 'will_correct', 'corrected']).length);
}

console.log('\n4. a sentence');
check('its places are filled', sentence('en', 'next_reach', { n: 11, pct: '30%' }) === '11 more trips reaches 30%');
check('one that changed since it was read is said in English', sentence('ar', 'signin', {}, new Set(['signin'])) === 'Sign in' && sentence('ar', 'signin') === WORDS.ar.signin);
let threw = false; try { sentence('en', 'not_there'); } catch { threw = true; } check('one that does not exist is a fault, not an empty line', threw);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

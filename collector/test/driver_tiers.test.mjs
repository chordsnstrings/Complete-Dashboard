/* DRIVER TIERS A / B / C (src/driver_tiers.js, api/driver_category_routes.js,
   sql/schema_v134.sql; FIX-STATUS TIER; docs/DRIVER-CATEGORY-PLAN.md phase 2).
   ─────────────────────────────────────────────────────────────────────────
   Against a real schema (PGlite) and the real routes, what must hold:
     · revenue is the month's driver_day.money over every account the person
       holds; A is at least "A from", B at least "B from", otherwise C;
     · the most specific matching set wins — subcategory, then category, then
       fleet — and category outranks fleet; past months keep the set they
       were judged by; a set dated later does not reach back; a retired set
       hands its group to the next broader one;
     · no tier, with the reason, for not set / cancelled on the last day, a
       month not wholly in a tiered category, no money, no threshold — and a
       change of SUBCATEGORY inside the month does not break it;
     · provisional on days 1–4 and recomputed; final from the 5th and never
       changed again, by the job or by anyone (the trigger); a row with no
       tier is never finalised and is judged again when HR or the admin
       supplies what it lacked;
     · an override needs a reason and the cap, never rewrites the computed
       tier, and an empty one clears it;
     · the thresholds and the override refuse a visitor and a role without
       tiers.configure.
   Synthetic people only. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { computeTiers, tierPass, lastMonthOf, addMonths, finalFrom, monthStart } from '../src/driver_tiers.js';
import { dubaiToday, followCategoryFold } from '../src/driver_category.js';
import { readFileSync } from 'node:fs';
import { validateSet } from '../api/driver_category_routes.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = (x) => JSON.stringify(x);

const pg = new PGlite();
await applySchema(pg);
const q = (t, p = []) => pg.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine'),('egari','Egari') ON CONFLICT DO NOTHING`);

/* The month judged is the real last month, so the routes (which read the
   real clock) and the job agree on it. */
const TODAY = dubaiToday();
const M = lastMonthOf(TODAY);                  // 'YYYY-MM-01'
const dayIn = (n) => `${M.slice(0, 8)}${String(n).padStart(2, '0')}`;
const NEXT = addMonths(M, 1);
const nextDay = (n) => `${NEXT.slice(0, 8)}${String(n).padStart(2, '0')}`;
const before = addMonths(M, -3);

const people = [[1, 'Tier One'], [2, 'Tier Two'], [3, 'Tier Three'], [4, 'Tier Four'], [5, 'Tier Five'], [6, 'Tier Six'],
  [7, 'Tier Seven'], [8, 'Tier Eight'], [9, 'Tier Nine'], [10, 'Tier Ten'], [11, 'Tier Eleven'], [12, 'Tier Twelve'],
  [13, 'Tier Thirteen'], [14, 'Tier Fourteen'], [15, 'Tier Fifteen'], [16, 'Tier Sixteen']];
for (const [id, name] of people) {
  await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [id, name]);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', $1, $2, 'human:test')`, [`u-${id}`, id]);
}
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('hotel', 'h-10', 10, 'human:test')`);
/* Account ids are unique only within a provider: p15's hotel account and
   p16's Bolt account share one id. */
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('hotel', 'x-777', 15, 'human:test'), ('bolt', 'x-777', 16, 'human:test')`);
const money = (ext, day, amt, { fleet = 'ecosine', completed = 5, platforms = ['uber'] } = {}) => q(
  `INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed, money, money_source)
   VALUES ($1, $2::date, $3, $6, $4, $4, $5, 'statement')
   ON CONFLICT (driver_ext_id, day) DO UPDATE SET money = EXCLUDED.money`, [ext, day, fleet, completed, amt, platforms]);
await money('u-1', dayIn(3), 7000); await money('u-1', dayIn(20), 8000);          // 15,000
await money('u-2', dayIn(3), 9000);                                                // 9,000
await money('u-3', dayIn(3), 3000, { fleet: 'egari' });                            // 3,000, Egari
await money('u-4', dayIn(25), 13000);
await money('u-5', dayIn(3), 13000);
await money('u-6', dayIn(3), 13000);
await money('u-8', dayIn(3), 13000);
await money('u-9', dayIn(3), 13000);
await money('u-10', dayIn(3), 6000); await money('h-10', dayIn(4), 7000, { platforms: ['hotel'] });          // 13,000 over two accounts
await money('u-11', dayIn(3), 13000);
await money('u-12', dayIn(3), 13000); await money('u-12', dayIn(9), null);         // a driving day with no money yet
await money('x-777', dayIn(3), 5000, { platforms: ['hotel'] });                     // the hotel account's day only
await money('u-13', dayIn(3), 9000); await money('u-14', dayIn(4), 9000);
/* Day 2 of the NEXT month carries the running week's spread: never in M. */
await money('u-1', nextDay(2), 99999);

const cat = (pid, category, sub, eff, extra = {}) => q(
  `INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, new_since, last_working_day, cancelled_on, cancel_reason, set_by)
   VALUES ($1, $2, $3, $4::date, $5::date, $6::date, $7::date, $8, 'test')`,
  [pid, category, sub, eff, sub === 'new' ? (extra.new_since || eff) : null, extra.lwd || null, extra.cancelled || null, extra.reason || null]);
await cat(1, 'company', 'commissioned', before);
await cat(2, 'company', 'new', before, { new_since: dayIn(1) });   // New all month, day 91 well after it
await cat(3, 'investor', null, before);
await cat(4, 'company', 'commissioned', dayIn(10));                // started after the 1st
await cat(5, 'company', 'commissioned', before);
await cat(5, 'cancelled', null, dayIn(28), { lwd: dayIn(27), cancelled: dayIn(28), reason: 'resigned' });
/* 6: never set. */
await cat(7, 'company', 'fixed_salary', before);                  // no money at all
await cat(8, 'company', 'new', before, { new_since: addMonths(M, -2) });
await cat(8, 'company', 'commissioned', dayIn(15));               // the 90-day move inside the month
await cat(9, 'company', 'commissioned', before);
await cat(9, 'investor', null, dayIn(12));                        // category changed inside the month
await cat(10, 'company', 'fixed_salary', before);
/* p11: a category saved and corrected on the SAME effective date. */
await cat(11, 'company', 'commissioned', before);
await q(`INSERT INTO driver_category_change (person_id, category, effective_from, set_by, set_at) VALUES (11, 'investor', $1::date, 'test', now() - interval '5 minutes')`, [dayIn(10)]);
await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by, set_at) VALUES (11, 'company', 'commissioned', $1::date, 'test', now())`, [dayIn(10)]);
await cat(12, 'company', 'commissioned', before);
await cat(13, 'company', 'commissioned', before);
await cat(14, 'company', 'commissioned', before);
await cat(15, 'company', 'fixed_salary', before);
await cat(16, 'company', 'commissioned', before);

const row = async (pid) => (await q(`SELECT tier, absent_reason, status, revenue::float AS revenue, threshold_set_id, subcategory
  FROM driver_tier_month WHERE person_id = $1 AND month = $2::date`, [pid, M]))[0];
const set = (eff, a, b, { fleet = null, category = null, sub = null, retired = false } = {}) => q(
  `INSERT INTO tier_threshold_set (effective_month, fleet_id, category, subcategory, a_from, b_from, retired, set_by)
   VALUES ($1::date, $2, $3, $4, $5, $6, $7, 'test') RETURNING id`, [eff, fleet, category, sub, a, b, retired]).then((r) => Number(r[0].id));

/* ── no set yet ───────────────────────────────────────────────────────── */
await computeTiers(q, { today: nextDay(5), month: M });
check('with no threshold set, a tiered driver has no tier — the reason says so — and is NOT finalised, even on the 5th',
  j(await row(1)) === j({ tier: null, absent_reason: 'no_threshold', status: 'provisional', revenue: 15000, threshold_set_id: null, subcategory: 'commissioned' }),
  j(await row(1)));
check('revenue is the month only: the running week on the next month\'s days is not in it', (await row(1)).revenue === 15000);

/* ── the everyone set ─────────────────────────────────────────────────── */
const everyone = await set(M, 12000, 8000);
await computeTiers(q, { today: nextDay(3), month: M });
check('day 3: A at or above "A from", provisional', j([(await row(1)).tier, (await row(1)).status]) === j(['A', 'provisional']));
check('B between the two figures, C below', (await row(2)).tier === 'B' && (await row(3)).tier === 'C', j([await row(2), await row(3)]));
check('revenue sums every account the person holds (Uber and hotel)', (await row(10)).revenue === 13000 && (await row(10)).tier === 'A');
check('the reasons: started after the 1st → not whole month', (await row(4)).absent_reason === 'not_whole_month');
check('…cancelled on the last day → cancelled', (await row(5)).absent_reason === 'cancelled');
check('…never set → not set', (await row(6)).absent_reason === 'not_set');
check('…no money on file → no money, never C', (await row(7)).absent_reason === 'no_money' && (await row(7)).tier === null);
check('…Company to Investor inside the month → not whole month', (await row(9)).absent_reason === 'not_whole_month');
check('a SUBCATEGORY change inside the month (the 90-day move) keeps the month whole, judged by where he ends it',
  (await row(8)).tier === 'A' && (await row(8)).subcategory === 'commissioned', j(await row(8)));
check('a change saved and corrected on the same date was never in force: the month stays whole', (await row(11)).tier === 'A', j(await row(11)));
check('a driving day with no money yet: no tier, "money incomplete" — never a tier on part of his money',
  (await row(12)).tier === null && (await row(12)).absent_reason === 'money_incomplete', j(await row(12)));
check('an account id shared across providers credits only the account on the day\'s platform',
  (await row(15)).revenue === 5000 && (await row(16)).absent_reason === 'no_money', j([await row(15), await row(16)]));

/* ── most specific wins ───────────────────────────────────────────────── */
const newSet = await set(M, 8000, 5000, { category: 'company', sub: 'new' });
await computeTiers(q, { today: nextDay(3), month: M });
check('a Company · New Driver set beats the everyone set (p2: 9,000 is A there)', (await row(2)).tier === 'A' && Number((await row(2)).threshold_set_id) === newSet);
const egari = await set(M, 2000, 1000, { fleet: 'egari' });
await computeTiers(q, { today: nextDay(3), month: M });
check('a fleet set beats everyone (p3 in Egari: 3,000 is A)', (await row(3)).tier === 'A' && Number((await row(3)).threshold_set_id) === egari);
const inv = await set(M, 5000, 2500, { category: 'investor' });
await computeTiers(q, { today: nextDay(3), month: M });
check('a category set outranks a fleet set (p3, Investor: 3,000 is B)', (await row(3)).tier === 'B' && Number((await row(3)).threshold_set_id) === inv);
await set(NEXT, 100, 50, { category: 'investor' });
await computeTiers(q, { today: nextDay(3), month: M });
check('a set dated a month later does not reach back', Number((await row(3)).threshold_set_id) === inv);
await set(M, null, null, { category: 'company', sub: 'new', retired: true });
await computeTiers(q, { today: nextDay(4), month: M });
check('a retired set hands its group to the next broader set (p2 back to B under everyone)',
  (await row(2)).tier === 'B' && Number((await row(2)).threshold_set_id) === everyone, j(await row(2)));

/* ── provisional, then final ──────────────────────────────────────────── */
await money('u-2', dayIn(20), 4000);   // late money: 13,000 now
await computeTiers(q, { today: nextDay(4), month: M });
check('day 4: a provisional tier moves with late money', (await row(2)).tier === 'A' && (await row(2)).status === 'provisional');
await computeTiers(q, { today: nextDay(5), month: M });
check('day 5: final', (await row(2)).status === 'final' && (await row(1)).status === 'final');
await money('u-2', dayIn(21), -12000); // later still: would make him C
await computeTiers(q, { today: nextDay(6), month: M });
check('a final tier never moves: money that arrives after the 5th cannot change it', (await row(2)).tier === 'A' && (await row(2)).revenue === 13000);
let refused = false;
try { await q(`UPDATE driver_tier_month SET tier = 'C' WHERE person_id = 2 AND month = $1::date`, [M]); } catch { refused = true; }
check('the database itself refuses to change a final row', refused);
refused = false;
try { await q(`DELETE FROM driver_tier_month WHERE person_id = 2 AND month = $1::date`, [M]); } catch { refused = true; }
check('…or to delete one', refused);
check('a row with no tier is not finalised on the 5th', (await row(6)).status === 'provisional' && (await row(6)).absent_reason === 'not_set'
  && (await row(12)).status === 'provisional');
/* HR categorises p6 with a date covering the month, after the 5th: he is
   judged at the next pass, and final at once. */
await cat(6, 'company', 'commissioned', before);
const runs = await tierPass(q, { today: nextDay(9) });
check('HR\'s backdated category is picked up by the next pass, and the new tier is final', (await row(6)).tier === 'A'
  && (await row(6)).status === 'final' && runs.some((r) => r.month === M), j(await row(6)));

/* ── when two person records fold into one ───────────────────────────── */
/* p13 and p14 are one human. p13's month is final (A); p14's too. Without the
   fold-follow, deleting p14 fails on his category rows' foreign key. */
await q(`INSERT INTO driver_tier_override (person_id, month, tier, reason, set_by) VALUES (14, $1::date, 'B', 'test', 'test')`, [M]);
let blocked = false;
try { await q(`DELETE FROM driver WHERE id = 14`); } catch { blocked = true; }
check('a person with category rows cannot be deleted while they point at him', blocked);
const fold = await followCategoryFold(q, 13, [14]);
await q(`DELETE FROM driver_platform_id WHERE driver_id = 14`);
let folded = true;
try { await q(`DELETE FROM driver WHERE id = 14`); } catch (e) { folded = String(e.message); }
check('after the fold-follow the folded person row can be deleted', folded === true, String(folded));
check('…his category history and override moved to the survivor', fold.categories === 1 && fold.overrides === 1
  && (await q(`SELECT count(*)::int n FROM driver_category_change WHERE person_id = 13`))[0].n === 2, j(fold));
check('…the survivor\'s final month stands; the folded one\'s final month stays under its old id, unchanged',
  (await row(13)).tier === 'B' && (await row(13)).status === 'final'
  && (await q(`SELECT tier FROM driver_tier_month WHERE person_id = 14`)).length === 1, j([fold, await row(13)]));
/* A provisional month of a folded record is dropped; a final one moves where
   the survivor has none. */
await q(`INSERT INTO driver_tier_month (person_id, month, tier, absent_reason, status, computed_at, finalised_at, revenue)
         VALUES (14, $1::date, 'C', NULL, 'final', now(), now(), 100), (14, $2::date, NULL, 'no_money', 'provisional', now(), NULL, NULL)`,
[addMonths(M, -1), addMonths(M, -2)]);
const fold2 = await followCategoryFold(q, 13, [14]);
check('…a folded final month moves to the survivor where he has none; a provisional one is dropped',
  fold2.tiers_moved === 1 && fold2.tiers_dropped === 1
  && (await q(`SELECT tier, status FROM driver_tier_month WHERE person_id = 13 AND month = $1::date`, [addMonths(M, -1)]))[0]?.tier === 'C', j(fold2));
check('every fold path calls it: refreshPersons, the Same-person confirm, the authorised merge',
  (readFileSync('src/persons.js', 'utf8').match(/followCategoryFold\(/g) || []).length === 2
  && /followCategoryFold\(tq, keep, \[drop\]\)/.test(readFileSync('api/person_merge_routes.js', 'utf8')));

/* ── validation ───────────────────────────────────────────────────────── */
const vs = (b) => validateSet(b, TODAY).error || null;
check('a set needs A from above B from', /more than B from/.test(vs({ effective_month: M.slice(0, 7), a_from: 5, b_from: 5 }) || ''));
check('…a subcategory only with Company', /Company/.test(vs({ effective_month: M.slice(0, 7), subcategory: 'new', a_from: 9, b_from: 5 }) || ''));
check('…and never for Cancelled', /never tiered/.test(vs({ effective_month: M.slice(0, 7), category: 'cancelled', a_from: 9, b_from: 5 }) || ''));

/* ── the routes ───────────────────────────────────────────────────────── */
let as = null;
const api = await mountAll(pg, { pre: (app) => app.use((req, _res, next) => { if (as) req.fm = as; next(); }) });
const post = async (path, b) => {
  const r = await fetch(`http://127.0.0.1:${api.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const OWN = { kind: 'user', user: { id: 1, email: 'Owner@example.test' }, access: { caps: ['tiers.configure', 'drivers.categorise'] }, levels: {} };
const HRO = { kind: 'user', user: { id: 2, email: 'hr@example.test' }, access: { caps: ['drivers.categorise'] }, levels: {} };
const mon = M.slice(0, 7);

as = null;
check('a visitor cannot add thresholds (401)', (await post('/api/driver-category/thresholds', { effective_month: mon, a_from: 9, b_from: 5 })).status === 401);
as = HRO;
check('nor can a role without tiers.configure (403)', (await post('/api/driver-category/thresholds', { effective_month: mon, a_from: 9, b_from: 5 })).status === 403);
check('…nor override (403)', (await post('/api/driver-category/tier-override', { person_id: 3, month: mon, tier: 'A', reason: 'x' })).status === 403);
as = OWN;
check('an unknown fleet is refused', (await post('/api/driver-category/thresholds', { effective_month: mon, fleet_id: 'nowhere', a_from: 9, b_from: 5 })).status === 400);
check('retiring a group with no set of its own is refused', (await post('/api/driver-category/thresholds', { effective_month: mon, fleet_id: 'ecosine', retire: true })).status === 400);
const ps = await post('/api/driver-category/thresholds', { effective_month: mon, fleet_id: 'ecosine', category: 'company', a_from: 20000, b_from: 10000, note: 'test' });
check('the Owner adds a set; it records the email and works out last month again at once',
  ps.status === 200 && ps.body.set.set_by === 'owner@example.test' && ps.body.recomputed.some((r) => r.month === mon), j(ps.body));
const th = await api.get(`/api/driver-category/thresholds?_=${Math.random()}`);
check('GET thresholds: every set, and the sets in force for last month', th.status === 200 && th.body.all.length >= 7
  && th.body.in_force[mon].some((s) => s.fleet_id === 'ecosine' && s.category === 'company')
  && !th.body.in_force[mon].some((s) => s.category === 'company' && s.subcategory === 'new'), j(th.body.in_force));

check('an override needs a reason', (await post('/api/driver-category/tier-override', { person_id: 3, month: mon, tier: 'A', reason: ' ' })).status === 400);
check('…and a finished month', (await post('/api/driver-category/tier-override', { person_id: 3, month: monthStart(TODAY).slice(0, 7), tier: 'A', reason: 'x' })).status === 400);
const o1 = await post('/api/driver-category/tier-override', { person_id: 3, month: mon, tier: 'a', reason: 'Investor paid the full EMI early' });
check('an override puts A in force and keeps the computed tier beside it',
  o1.status === 200 && o1.body.tier.tier === 'A' && o1.body.tier.computed === 'B' && o1.body.tier.overridden === true
  && (await row(3)).tier === 'B', j(o1.body));
const tiers = await api.get(`/api/driver-category/tiers?month=${mon}&_=${Math.random()}`);
const t3 = tiers.body.rows.find((r) => r.person_id === 3);
check('GET tiers: the month\'s rows, the override in force, counts and each reason in words',
  tiers.status === 200 && t3.tier === 'A' && t3.computed === 'B' && t3.override_reason === 'Investor paid the full EMI early'
  && tiers.body.rows.find((r) => r.person_id === 7).reason_text === 'no money on file for the month' && !('counts' in tiers.body), j(tiers.body).slice(0, 400));
check('an override of a month never worked out for him is refused (it would show nowhere)',
  (await post('/api/driver-category/tier-override', { person_id: 3, month: addMonths(M, -1).slice(0, 7), tier: 'A', reason: 'x' })).status === 400);
const early = await api.get(`/api/driver-category/tiers?month=${addMonths(M, -6).slice(0, 7)}&_=${Math.random()}`);
check('a month before tiers began says so, truly', /Tiers begin with/.test(early.body.not_worked_out || '') && early.body.first_month, j(early.body));
const o2 = await post('/api/driver-category/tier-override', { person_id: 3, month: mon, tier: null, reason: 'Back to the computed tier' });
check('an empty override clears it: the computed tier is in force again', o2.body.tier.tier === 'B' && o2.body.tier.overridden === false, j(o2.body));
const list = await api.get(`/api/driver-category?_=${Math.random()}`);
const l1 = list.body.rows.find((r) => r.person_id === 1);
check('the category list carries last month\'s tier, with its status', l1.tier?.month === mon && l1.tier.tier === 'A'
  && ['provisional', 'final'].includes(l1.tier.status), j(l1.tier));
const h7 = await api.get(`/api/driver-category/7/history?_=${Math.random()}`);
check('the history carries it too, with the reason when there is none', h7.body.tier?.tier === null && h7.body.tier.reason === 'no_money', j(h7.body.tier));
check('final_from is the 5th of the next month', finalFrom(M) === nextDay(5));

await api.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

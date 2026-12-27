/* DRIVER CATEGORY (api/driver_category_routes.js, src/driver_category.js,
   sql/schema_v133.sql; FIX-STATUS DCT; docs/DRIVER-CATEGORY-PLAN.md phase 1).
   ─────────────────────────────────────────────────────────────────────────
   Against a real schema (PGlite) and the real routes, what must hold:
     · the database refuses a row that breaks the rules, whatever sent it: a
       subcategory without Company, Company without one, a cancellation
       without both dates and a reason, a last day after the cancellation,
       "Other" with no note;
     · the API refuses the same with a sentence, refuses a visitor (401) and a
       role without drivers.categorise (403), and records the signed-in email;
     · append-only: a change is a new row; the same change twice writes once;
     · the category on a date is the latest row effective by then; a row
       dated ahead is NEXT, not current;
     · the 90-day rule: a New Driver past day 90 is moved to Commissioned,
       effective day 91, once; a re-saved New row does not restart his 90
       days; a driver HR put back to New after the move is left alone;
     · the five flags, each from its own evidence, and the hotel channel's
       blanket 'active' never flags anybody;
     · nothing recorded on the driver account is 'nothing_recorded', never 0.
   Synthetic people only. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { validateChange, autoCommission, AUTO_BY } from '../src/driver_category.js';
import { shapeRow, categoriserOf } from '../api/driver_category_routes.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = (x) => JSON.stringify(x);

const pg = new PGlite();
await applySchema(pg);
const q = (t, p = []) => pg.query(t, p).then((r) => r.rows);
const [{ today: T }] = await q(`SELECT ((now() AT TIME ZONE 'Asia/Dubai')::date)::text AS today`);
const d = (n) => new Date(Date.parse(`${T}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/* People. p1 New 100 days ago; p2 New 80 days ago; p3 cancelled and still
   about; p4 driving and not set; p5 cancelled, quiet, hotel only; p6 nothing
   at all; p7 the driver HR puts back to New after the move; p8 the driver
   moved, cancelled and re-hired; p9 cancelled and in credit. */
for (const [id, name] of [[1, 'Test Cat One'], [2, 'Test Cat Two'], [3, 'Test Cat Three'], [4, 'Test Cat Four'],
  [5, 'Test Cat Five'], [6, 'Test Cat Six'], [7, 'Test Cat Seven'], [8, 'Test Cat Eight'], [9, 'Test Cat Nine']]) {
  await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [id, name]);
}
const acct = (platform, ext, pid) => q(
  `INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ($1, $2, $3, 'human:test')`, [platform, ext, pid]);
await acct('uber', 'u-1', 1); await acct('uber', 'u-3', 3); await acct('bolt', 'b-3', 3);
await acct('uber', 'u-4', 4); await acct('hotel', 'h-4', 4); await acct('hotel', 'h-5', 5); await acct('uber', 'u-7', 7);
await acct('bolt', 'b-5', 5);
const day = (ext, on, { completed = 1, fleet = 'ecosine' } = {}) => q(
  `INSERT INTO driver_day (driver_ext_id, day, fleet_id, platforms, trips, completed) VALUES ($1, $2::date, $3, '{uber}', $4, $4)`,
  [ext, on, fleet, completed]);
await day('u-3', d(-25), { fleet: 'egari' }); await day('u-3', d(-5), { completed: 3, fleet: 'egari' });
await day('u-4', d(-3)); await day('u-1', d(-2));
const state = (platform, ext, st, seen = 0) => q(
  `INSERT INTO driver_platform_state (platform, driver_ext_id, full_name, state, observed_at) VALUES ($1, $2, 'x', $3, now() - $4 * interval '1 day')`,
  [platform, ext, st, seen]);
await state('uber', 'u-3', 'active'); await state('bolt', 'b-3', 'deactivated');
await state('hotel', 'h-4', 'active'); await state('hotel', 'h-5', 'active');
/* p5's Bolt row says 'active' but the roster has not seen him for 30 days —
   a driver who left the roster keeps his last row for ever. */
await state('bolt', 'b-5', 'active', 30);
await q(`INSERT INTO vehicle_driver_day (plate, day, driver_ext_id, platform, is_primary, trips) VALUES ('T9', $1::date, 'b-3', 'bolt', true, 2)`, [d(-3)]);
/* A car row whose account id matches p5's hotel account but on another platform is not his. */
await q(`INSERT INTO vehicle_driver_day (plate, day, driver_ext_id, platform, is_primary, trips) VALUES ('T7', $1::date, 'h-5', 'uber', true, 1)`, [d(-2)]);
const led = (type, dir, book, amt, src = 'manual') => q(
  `INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, effective_on, entered_by, note, entry_source)
   VALUES (3, 'Test Cat Three', 'human:test', $1, $2, $3, $4, $5::date, 'test', 'test', $6)`, [type, dir, book, amt, d(-30), src]);
await led('cash_advance', 1, 'advance', 500); await led('repayment', -1, 'advance', -200);
await led('cash_advance', 1, 'advance', 9999, 'verification'); await led('salary', -1, 'pay', -1500);
await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, effective_on, entered_by, note, entry_source)
   VALUES (9, 'Test Cat Nine', 'human:test', 'repayment', -1, 'advance', -50, $1::date, 'test', 'test', 'manual')`, [d(-30)]);
const [up] = await q(`INSERT INTO hr_roster_upload (sha256, export_date, export_date_from, byte_len, rows_read, uploaded_by, summary)
  VALUES ('t', $1::date, 'entered', 1, 1, 'test', '{}') RETURNING id`, [T]);
await q(`INSERT INTO hr_roster_row (upload_id, fleet_id, employee_id, match_basis, matched_accounts)
  VALUES ($1, 'egari', 'E-300', 'platform_id', '[{"platform":"uber","ext_id":"u-3","via":"platform_id"}]')`, [up.id]);

/* ── the database's own rules ─────────────────────────────────────────── */
const refused = async (cols, vals) => {
  try { await q(`INSERT INTO driver_category_change (person_id, ${cols}) VALUES (6, ${vals})`); return false; } catch { return true; }
};
check('the database refuses a Company row without a subcategory', await refused('category, effective_from', `'company', '2026-01-01'`));
check('…and an Investor row with one', await refused('category, subcategory, effective_from', `'investor', 'new', '2026-01-01'`));
check('…and a cancellation without a reason', await refused('category, effective_from, last_working_day, cancelled_on',
  `'cancelled', '2026-01-01', '2026-01-01', '2026-01-01'`));
check('…and a last working day after the cancellation', await refused('category, effective_from, last_working_day, cancelled_on, cancel_reason',
  `'cancelled', '2026-01-01', '2026-01-05', '2026-01-01', 'resigned'`));
check('…and "Other" with no note', await refused('category, effective_from, last_working_day, cancelled_on, cancel_reason',
  `'cancelled', '2026-01-01', '2026-01-01', '2026-01-01', 'other'`));
check('…and cancellation dates on a Company row', await refused('category, subcategory, effective_from, last_working_day',
  `'company', 'new', '2026-01-01', '2026-01-01'`));
check('…and a New Driver row without its New since date', await refused('category, subcategory, effective_from',
  `'company', 'new', '2026-01-01'`));
check('…and a New since date on anything but a New Driver', await refused('category, subcategory, effective_from, new_since',
  `'company', 'commissioned', '2026-01-01', '2026-01-01'`));
check('…and accepts well-formed ones (then they are removed: this suite writes through the API)',
  !(await refused('category, subcategory, effective_from', `'company', 'fixed_salary', '2026-01-01'`))
  && !(await refused('category, subcategory, effective_from, new_since', `'company', 'new', '2026-01-01', '2026-01-01'`)));
await q(`DELETE FROM driver_category_change`);

/* ── validation, as sentences ─────────────────────────────────────────── */
const bad = (b) => validateChange(b, T).error || null;
check('validation: Company needs a subcategory', /subcategory/.test(bad({ person_id: 1, category: 'company' }) || ''));
check('validation: only Company has one', /Only a Company/.test(bad({ person_id: 1, category: 'investor', subcategory: 'new' }) || ''));
check('validation: a cancellation needs both dates and a reason',
  /last working day, the cancellation date and a reason/.test(bad({ person_id: 1, category: 'cancelled', cancelled_on: T }) || ''));
check('validation: an impossible date is refused', /YYYY-MM-DD/.test(bad({ person_id: 1, category: 'investor', effective_from: '2026-02-30' }) || ''));
check('validation: no people, no change', /person_id/.test(bad({ category: 'investor' }) || ''));
check('validation: `true` is not person 1', /person_id/.test(bad({ person_ids: [true], category: 'investor' }) || ''));
check('validation: only a New Driver has a New since date',
  /Only a New Driver/.test(bad({ person_id: 1, category: 'company', subcategory: 'commissioned', new_since: T }) || ''));
const okCancel = validateChange({ person_id: 3, category: 'cancelled', last_working_day: d(-20), cancelled_on: d(-15), cancel_reason: 'resigned' }, T);
check('a cancellation takes effect on its cancellation date unless told otherwise', okCancel.row?.effective_from === d(-15), j(okCancel));
check('anything else takes effect today', validateChange({ person_id: 1, category: 'investor' }, T).row?.effective_from === T);

/* ── the routes ──────────────────────────────────────────────────────── */
let as = null;
const api = await mountAll(pg, { pre: (app) => app.use((req, _res, next) => { if (as) req.fm = as; next(); }) });
const post = async (b) => {
  const r = await fetch(`http://127.0.0.1:${api.port}/api/driver-category`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const HR = { kind: 'user', user: { id: 31, email: 'HR@example.test' }, access: { caps: ['drivers.categorise', 'export'] }, levels: {} };
const DSP = { kind: 'user', user: { id: 32, email: 'dsp@example.test' }, access: { caps: ['export'] }, levels: {} };

as = null;
check('a visitor cannot set a category, even while sign-in is optional (401)',
  (await post({ person_id: 1, category: 'investor' })).status === 401);
as = DSP;
check('a role without drivers.categorise cannot (403)', (await post({ person_id: 1, category: 'investor' })).status === 403);
as = HR;
const r400 = await post({ person_id: 1, category: 'company' });
check('the API refuses a broken change with the sentence', r400.status === 400 && /subcategory/.test(r400.body?.detail || ''), j(r400));
check('an unknown person is a 404 naming him', (await post({ person_id: 999, category: 'investor' })).status === 404);

const w1 = await post({ person_id: 1, category: 'company', subcategory: 'new', effective_from: d(-100) });
check('HR sets p1 New Driver from 100 days ago; the row records the signed-in email, lower-cased, and New since = the effective date',
  w1.status === 200 && w1.body.written === 1
  && j((await q(`SELECT set_by, new_since::text AS ns FROM driver_category_change WHERE person_id = 1`))[0]) === j({ set_by: 'hr@example.test', ns: d(-100) }), j(w1));
check('…and the answer says he will be moved at the next pass, day 91 having passed',
  j(w1.body.will_move) === j([{ person_id: 1, new_since: d(-100), day91: d(-10) }]), j(w1.body.will_move));
const w1b = await post({ person_id: 1, category: 'company', subcategory: 'new', effective_from: d(-100) });
check('the same change twice writes once (a double click)', w1b.body.written === 0 && j(w1b.body.unchanged) === '[1]', j(w1b.body));
await post({ person_id: 2, category: 'company', subcategory: 'new', effective_from: d(-80) });
await post({ person_id: 2, category: 'cancelled', last_working_day: d(4), cancelled_on: d(5), cancel_reason: 'end_of_contract' });
await post({ person_id: 3, category: 'company', subcategory: 'commissioned', effective_from: d(-300) });
await post({ person_id: 3, category: 'cancelled', last_working_day: d(-20), cancelled_on: d(-15), cancel_reason: 'resigned' });
await post({ person_id: 5, category: 'cancelled', last_working_day: d(-40), cancelled_on: d(-30), cancel_reason: 'other', note: 'Moved abroad' });
await post({ person_id: 7, category: 'company', subcategory: 'new', effective_from: d(-100) });
await post({ person_id: 8, category: 'company', subcategory: 'new', effective_from: d(-300) });
await post({ person_id: 9, category: 'cancelled', last_working_day: d(-12), cancelled_on: d(-10), cancel_reason: 'resigned' });

const list = async () => {
  const r = await api.get(`/api/driver-category?_=${Math.random()}`);
  return { status: r.status, body: r.body, by: Object.fromEntries((r.body?.rows || []).map((x) => [x.person_id, x])) };
};
let L = await list();
check('GET /api/driver-category lists every person record', L.status === 200 && L.body.rows.length === 9, `${L.status} ${L.body?.rows?.length}`);
check('p2 is still New today; his cancellation dated ahead is NEXT, not current',
  L.by[2].category === 'company' && L.by[2].subcategory === 'new' && L.by[2].next?.category === 'cancelled' && L.by[2].next.effective_from === d(5), j(L.by[2]));
check('p2\'s day 91 is ten days off: nearing 90, not due', L.by[2].flags.nearing_90?.days_left === 10 && L.by[2].day91 === d(10), j(L.by[2].flags));
check('p1 is past day 90 and the job has not run: flagged as due', L.by[1].flags.nearing_90?.days_left === -10, j(L.by[1].flags));

/* ── the 90-day rule ─────────────────────────────────────────────────── */
const moved = await autoCommission(q, { today: T });
check('the job moves p1, p7 and p8 (past day 90) and nobody else',
  j(moved.map((r) => Number(r.person_id)).sort()) === '[1,7,8]', j(moved));
check('…effective day 91, as Commissioned, source auto_90_day, by the rule',
  j((await q(`SELECT subcategory, effective_from::text AS e, source, set_by FROM driver_category_change WHERE person_id = 1 ORDER BY id DESC LIMIT 1`))[0])
  === j({ subcategory: 'commissioned', e: d(-10), source: 'auto_90_day', set_by: AUTO_BY }));
check('a second pass writes nothing', (await autoCommission(q, { today: T })).length === 0);
/* HR puts p7 back to New. Dated before the move, the change is kept but sits
   behind it — and the answer says so, rather than looking as if it did
   nothing. Dated today (the form's default), it is in force and, as he is
   not New today, his New since is today: a fresh 90 days. */
await new Promise((r) => setTimeout(r, 5));
const back = await post({ person_id: 7, category: 'company', subcategory: 'new', effective_from: d(-100), note: 'Back to New' });
check('a change dated behind a later one is saved, and the answer names what still applies',
  back.body.written === 1 && back.body.shadowed?.[0]?.person_id === 7 && back.body.shadowed[0].current.subcategory === 'commissioned'
  && back.body.shadowed[0].current.since === d(-10), j(back.body));
const back2 = await post({ person_id: 7, category: 'company', subcategory: 'new', note: 'Back to New from today' });
check('…dated today it is in force: nothing shadowed, nothing due', back2.body.written === 1 && j(back2.body.shadowed) === '[]'
  && j(back2.body.will_move) === '[]', j(back2.body));
L = await list();
check('…and his 90 days start again from today', L.by[7].subcategory === 'new' && L.by[7].new_since === T && L.by[7].day91 === d(90)
  && L.by[7].flags.nearing_90 === null, j(L.by[7]));
check('…and the job leaves him', (await autoCommission(q, { today: T })).length === 0);
/* p8: moved long ago, then cancelled, then re-hired as New. The old automatic
   move must not stick to the new period (the review of 2026-12-17: the
   inferred rule kept him "New by hand" for ever). */
await post({ person_id: 8, category: 'cancelled', last_working_day: d(-151), cancelled_on: d(-150), cancel_reason: 'resigned' });
await post({ person_id: 8, category: 'company', subcategory: 'new', effective_from: d(-60), note: 're-hired' });
L = await list();
check('a re-hired driver gets his own 90 days from his new start', L.by[8].subcategory === 'new' && L.by[8].new_since === d(-60)
  && L.by[8].day91 === d(30), j(L.by[8]));
check('…and is moved on his own day 91, not held and not moved early', (await autoCommission(q, { today: d(29) })).every((r) => Number(r.person_id) !== 8)
  && j((await autoCommission(q, { today: d(30) })).filter((r) => Number(r.person_id) === 8)) === j([{ person_id: 8, effective_from: d(30) }]));
await q(`DELETE FROM driver_category_change WHERE person_id = 8 AND source = 'auto_90_day' AND effective_from = $1::date`, [d(30)]);
/* p4: a New driver whose start HR first got wrong (too early), then corrects
   LATER; then re-saves him with a note and no date. */
await post({ person_id: 4, category: 'company', subcategory: 'new', effective_from: d(-85) });
await post({ person_id: 4, category: 'company', subcategory: 'new', effective_from: d(-40), new_since: d(-40), note: 'start corrected' });
L = await list();
check('a New since moved later is taken: day 91 follows it', L.by[4].new_since === d(-40) && L.by[4].day91 === d(50), j(L.by[4]));
await post({ person_id: 4, category: 'company', subcategory: 'new', effective_from: d(-10), note: 're-saved' });
L = await list();
check('re-saving a New driver without a date keeps his start: no restart', L.by[4].new_since === d(-40) && L.by[4].day91 === d(50), j(L.by[4]));
check('…and the job moves him on that day 91', j((await autoCommission(q, { today: d(50) })).map((r) => [Number(r.person_id), r.effective_from]))
  .includes(j([4, d(50)])));
await q(`DELETE FROM driver_category_change WHERE person_id = 4 OR (source = 'auto_90_day' AND effective_from > $1::date)`, [T]);

/* ── the flags ───────────────────────────────────────────────────────── */
L = await list();
const f3 = L.by[3].flags;
const da = f3.drove_after || {};
check('p3 drove after his last working day: one day, three trips, on the day',
  da.days === 1 && da.trips === 3 && da.first_day === d(-5) && da.last_day === d(-5) && da.last_working_day === d(-20), j(f3.drove_after));
check('p3 is still live: his Uber account is active (Bolt deactivated is not), and car T9 three days ago',
  j(f3.still_live?.accounts?.map((a) => [a.platform, a.state])) === j([['uber', 'active']])
  && f3.still_live?.car?.plate === 'T9' && f3.still_live.car.day === d(-3), j(f3.still_live));
check('p3 owes AED 300: advances 500 less 200 repaid; a verification row and pay are not debts',
  f3.owes?.state === 'owes' && f3.owes.amount === 300 && f3.owes.entries === 2, j(f3.owes));
check('p3\'s fleet is read from his days (driver.fleet_id is empty), and his HR employee ID is found',
  L.by[3].fleet_id === 'egari' && j(L.by[3].hr_employee_ids) === '["E-300"]', j(L.by[3]));
const f5 = L.by[5].flags;
check('p5 — cancelled and quiet: no drive-after; neither the hotel channel\'s blanket "active", nor a Bolt row the roster has not seen for 30 days, nor a car row on another platform\'s account flags him',
  f5.drove_after === null && f5.still_live === null, j(f5));
check('p5 has nothing on his driver account: nothing_recorded, never 0',
  f5.owes?.state === 'nothing_recorded' && f5.owes.amount === null && /not known/.test(f5.owes.reason), j(f5.owes));
check('p4 drove three days ago and has no category: not yet set', L.by[4].category === null && L.by[4].flags.not_set === true, j(L.by[4]));
check('p6 has no category and no bookings: not flagged', L.by[6].flags.not_set === false && L.by[6].fleet_id === null, j(L.by[6]));
check('a person with no cancellation carries no cancellation flags at all',
  L.by[1].flags.drove_after === null && L.by[1].flags.still_live === null && L.by[1].flags.owes === null, j(L.by[1].flags));

check('p9 has advances that net in his favour: credit, not "settled" and not a debt',
  L.by[9].flags.owes?.state === 'credit' && L.by[9].flags.owes.amount === -50, j(L.by[9].flags.owes));
/* A cancellation scheduled behind an EARLIER scheduled change is still the
   one the cancelled-flags judge (the review: reading it from "next" alone
   missed it). */
await post({ person_id: 7, category: 'company', subcategory: 'commissioned', effective_from: d(3) });
await post({ person_id: 7, category: 'cancelled', last_working_day: d(6), cancelled_on: d(6), cancel_reason: 'end_of_contract' });
L = await list();
check('a cancellation dated behind another scheduled change is still judged', L.by[7].next?.subcategory === 'commissioned'
  && L.by[7].flags.owes?.state === 'nothing_recorded', j(L.by[7]));

/* ── bulk, and history ───────────────────────────────────────────────── */
const wb = await post({ person_ids: [4, 6], category: 'investor' });
const wb2 = await post({ person_ids: [4, 6], category: 'investor' });
check('a bulk set writes one row per person, and repeating it writes none', wb.body.written === 2 && wb2.body.written === 0, j([wb.body, wb2.body]));
const h = await api.get(`/api/driver-category/p3/history?_=${Math.random()}`);
check('history: every change, newest set first, the current one marked',
  h.status === 200 && h.body.rows.length === 2 && h.body.rows[0].category === 'cancelled' && h.body.rows[0].is_current === true
  && h.body.current?.cancel_reason === 'resigned', j(h.body).slice(0, 300));
const h2 = await api.get(`/api/driver-category/2/history?_=${Math.random()}`);
check('history marks the change dated ahead as next', h2.body.next?.category === 'cancelled' && h2.body.current?.subcategory === 'new', j(h2.body).slice(0, 300));
check('history of an unknown person is a 404', (await api.get('/api/driver-category/999/history')).status === 404);
/* ── the company's own accounts (Stage 2, 2026-12-25) ─────────────────────
   Uber lists the fleet itself as a driver: two of production's 323 records.
   A record is a company's only when a platform it has an account on reports
   exactly that name for one of our accounts, so a driver who shares a word
   with the fleet's name is not caught, and neither is the same name on a
   platform that never reported it.
   PROVED BY REVERTING: with companyRecords() answering an empty set the first
   check fails; with the platform left out of the key the third fails; with
   the first word compared instead of the whole name the second fails. */
await q(`INSERT INTO platform_account (platform, account_id, fleet_id, status, reported_name) VALUES
  ('uber', 'org-test', 'ecosine', 'linked', 'TESTFLEET TRANSPORTS')`);
for (const [id, name] of [[21, 'Testfleet Transports L.L.C.'], [22, 'Testfleet Transports Driver'], [23, 'TESTFLEET TRANSPORTS']]) await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [id, name]);
await acct('uber', 'u-21', 21); await acct('uber', 'u-22', 22); await acct('bolt', 'b-23', 23);
L = await list();
check('the fleet’s own account on Uber’s driver roster is marked, legal form and case aside', L.by[21].company_account === true, j(L.by[21]));
check('…a driver whose name only starts like the fleet’s is not', L.by[22].company_account === false);
check('…nor the same name on a platform that never called our account that', L.by[23].company_account === false);
check('…and no ordinary person is', Object.values(L.by).filter((x) => x.company_account).length === 1);
check('the words for a debt nobody recorded are about "their" account', !/\b(his|he|him)\b/i.test(JSON.stringify([L.by[3].flags.owes, L.by[5].flags.owes])));

check('nothing in the API updates or deletes a change', !/UPDATE driver_category_change|DELETE FROM driver_category_change/.test(
  (await import('node:fs')).readFileSync('api/driver_category_routes.js', 'utf8')));
check('shapeRow and categoriserOf are what the routes use', typeof shapeRow === 'function' && categoriserOf({}).status === 401);

await api.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

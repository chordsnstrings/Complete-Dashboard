/* CASH HELD BY DRIVERS IS ONE NUMBER (api/cash_held.js).
   The audit of 2026-12-25 found six answers to "how much cash do the drivers
   hold": AED 4,073,079.44 on two pages, 118,960.38 on a third, and others.
   This holds the build (cash fares + advances − card machine − hand-ins), the
   start date, the day he has held cash since, a correction that must not count,
   and that a driver's own opening count replaces the window's first day.

   PROVED BY TAKING IT OUT: with `!filtered` removed from the hand-in read, the
   platform-filter check fails; with STANDING reduced to the verification rule,
   the corrected hand-in is subtracted and "a corrected hand-in" fails; with the
   lone `advances` term dropped from the build, "the parts add up" fails. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { holdings, cashHeldAnswer } from '../api/cash_held.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass++; console.log(`  ✓ ${n}`); } else { fail++; console.log(`  ✗ ${n} ${x}`); } };

console.log('\nthe arithmetic, with no database');
const people = new Map([['1', { name: 'Test Driver One', fleet_id: 'ecosine', platforms: new Set(['uber']),
  days: [{ day: '2026-12-01', cash: 100, trips: 2 }, { day: '2026-12-03', cash: 50, trips: 1 }] }]]);
const e = (type_code, day, amount) => ({ person_id: '1', name: 'Test Driver One', type_code, day, amount });
const base = { from: '2026-12-01', to: '2026-12-10', people, counts: new Map(), cardDays: new Map() };
const [a] = holdings({ ...base, entries: [e('cash_deposit', '2026-12-04', -100), e('cash_advance', '2026-12-05', 30)] });
check('held = fares + advances − hand-ins', a.with_driver === 80 && a.collected === 150 && a.advanced === 30 && a.handed_in === 100, JSON.stringify(a));
check('a hand-in pays the oldest day first, so he has held cash since the 3rd', a.oldest_open_day === '2026-12-03' && a.days_held === 7, `${a.oldest_open_day} ${a.days_held}`);
const [c] = holdings({ ...base, entries: [], cardDays: new Map([['1', new Map([['2026-12-03', 50]])]]) });
check('a card-machine payment comes off the day it paid', c.with_driver === 100 && c.oldest_open_day === '2026-12-01', JSON.stringify(c));
const [k] = holdings({ ...base, entries: [e('cash_opening', '2026-12-02', 500)], counts: new Map([['1', { on: '2026-12-02', amount: 500 }]]) });
check('his own count replaces the start: what he took before it is inside the count', k.with_driver === 550 && k.start_on === '2026-12-02' && k.start_basis === 'count', JSON.stringify(k));
const [z] = holdings({ ...base, entries: [], counts: new Map([['1', { on: '2026-12-02', amount: 0 }]]) });
check('a count of nought is a count: only the cash after it is held', z.with_driver === 50 && z.opening === 0 && z.start_basis === 'count', JSON.stringify(z));
const [f] = holdings({ ...base, entries: [e('cash_deposit', '2026-12-04', -100)], filtered: true });
check('under a platform or fleet filter nothing recorded against the person is taken off', f.with_driver === 150 && f.handed_in === 0, JSON.stringify(f));

console.log('\nfrom the database, through both addresses');
const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
const today = (await q(`SELECT to_char((now() AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS d`))[0].d;
const back = (n) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
const person = async (name, ext) => {
  const [d] = await q(`INSERT INTO driver (full_name) VALUES ($1) RETURNING id`, [name]);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, display_name, basis) VALUES ('bolt', $1, $2, $3, 'human')`, [ext, d.id, name]);
  return Number(d.id);
};
const one = await person('Test Driver One', 'b1'); const two = await person('Test Driver Two', 'b2');
let n = 0;
const trip = (ext, name, day, price) => q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, distance_km, status, payment_type, price)
  VALUES ('bolt', $1, 'ecosine', 'T1', $2, $3, $4::timestamptz, 10, 'finished', 'cash', $5)`, [`t${n++}`, ext, name, `${day}T10:00:00+04:00`, price]);
await trip('b1', 'Test Driver One', back(5), 120); await trip('b1', 'Test Driver One', back(2), 80); await trip('b2', 'Test Driver Two', back(1), 60);
const entry = (o) => q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, effective_on, entered_by, note, reverses_id)
  VALUES ($1,$2,'person_id',$3,$4,$5,$6,$7::date,'tester','test entry',$8) RETURNING id`, [o.p, o.name, o.type, o.dir, o.book, o.amount, o.on, o.reverses || null]).then((r) => Number(r[0].id));
await entry({ p: one, name: 'Test Driver One', type: 'cash_deposit', dir: -1, book: 'cash', amount: -50, on: back(1) });
const wrong = await entry({ p: two, name: 'Test Driver Two', type: 'cash_deposit', dir: -1, book: 'cash', amount: -60, on: back(1) });
await q(`UPDATE driver_ledger SET entry_source = 'verification' WHERE id = $1`, [wrong]);
const { server, get } = await mountAll(db, { serverRoutes: false });
const held = (await get('/api/money/cash-held')).body;
check('with no dates it answers for the last 30 days, and says from when', held.from === back(29) && held.to === today && /Counted from/.test(held.start_note), `${held.from} ${held.start_note}`);
check('the held figure: 200 + 60 − 50', held.value === 210, String(held.value));
check('the parts add up to it, line by line', Math.round(held.lines.reduce((x, l) => x + (l.value || 0), 0) * 100) / 100 === held.value, JSON.stringify(held.lines));
check('a line with nothing recorded is absent with its reason, not a nought', held.lines.find((l) => l.key === 'advanced').value === null
  && /no cash advance has ever been recorded/.test(held.lines.find((l) => l.key === 'advanced').absent_reason));
check('an entry written to test the form does not lower what he holds', held.people.find((x) => Number(x.person_id) === two).with_driver === 60);
const w = (await get(`/api/money/where?from=${back(29)}&to=${today}`)).body;
check('Where the money is prints the same figure, from the same function', w.cash_held.value === held.value && JSON.stringify(w.cash_held.lines) === JSON.stringify(held.lines), JSON.stringify([w.cash_held?.value, held.value]));
const book = (await get('/api/ledger/advance-book')).body;
check('and the advance book holds the same figure per driver', book.cash.value === held.value && book.rows.find((x) => x.person_id === one).cash_held === 150, JSON.stringify(book.cash?.value));
const fl = (await get('/api/money/cash-held?fleet=ecosine&days=30')).body;
check('a fleet filter leaves hand-ins out and says why', fl.value === 260 && /recorded against a person/.test(fl.note), `${fl.value} ${fl.note}`);
const real = await entry({ p: two, name: 'Test Driver Two', type: 'cash_deposit', dir: -1, book: 'cash', amount: -40, on: back(0) });
await entry({ p: two, name: 'Test Driver Two', type: 'cash_advance', dir: 1, book: 'advance', amount: 40, on: back(0), reverses: real }).catch(() => null);
const after = (await get('/api/money/cash-held')).body.people.find((x) => Number(x.person_id) === two);
check('a corrected hand-in counts for nothing, and neither does the entry that corrects it', after.with_driver === 60 && after.handed_in === 0 && after.advanced === 0 && after.last_hand_in === null, JSON.stringify(after));

/* He is counted: the driver page's exposure read must hold the same fare cash. */
await entry({ p: one, name: 'Test Driver One', type: 'cash_opening', dir: 1, book: 'cash', amount: 500, on: back(3) });
await q(`INSERT INTO card_import (id, read_at, rows_read, rows_kept, day_from, day_to, status) VALUES (1, now(), 1, 1, $1, $2, 'ok')`, [back(20), today]);
await q(`INSERT INTO card_payment (import_id, row_no, txn_day, fleet_id, terminal_id, amount, emirates_id) VALUES (1, 1, $1, 'ecosine', 'T1', 30, '784199000000001')`, [back(2)]);
await q(`INSERT INTO card_id_link (emirates_id, person_id, decided_by) VALUES ('784199000000001', $1, 'test')`, [one]);
const c2 = (await get('/api/money/cash-held')).body.people.find((x) => Number(x.person_id) === one);
const ex = (await get(`/api/ledger/exposure?person_id=${one}`)).body.people[0];
check('a counted driver holds 500 + 80 − 30 by card − 50 on both reads', c2.with_driver === 500 && c2.paid_by_card === 30 && ex.owes.cash === 500, JSON.stringify([c2.with_driver, ex.owes.cash]));

/* HOW AN ADVANCE WAS PAID (review of 2026-12-28): the entry's settles_via was
   never read. PROVED BY TAKING IT OUT: with ADVANCE_AS answering the entry's own
   type, the kept 25 and the bank's 70 each raise the cash held, and four checks
   below fail. */
console.log('\nan advance kept from the cash he holds, and one by bank transfer');
{
  const paid = async (p, name, way, amount) => { const at = await entry({ p, name, type: 'cash_advance', dir: 1, book: 'advance', amount, on: today }); await q('UPDATE driver_ledger SET settles_via = $2 WHERE id = $1', [at, way]); return at; };
  const read = async () => { const h = (await get('/api/money/cash-held')).body; const w2 = (await get(`/api/money/where?from=${back(29)}&to=${today}`)).body; const b2 = (await get('/api/ledger/advance-book')).body;
    const x = h.people.find((y) => Number(y.person_id) === two); const row = b2.rows.find((y) => y.person_id === two);
    return { held: x.with_driver, fares: x.fares_held, asked: x.fares_held + (row.net_owed || 0), adv: row.net_owed || 0, all: h.value, lines: h.lines, gap: w2.places.find((y) => y.key === 'unexplained').value, check: w2.check,
      parts: w2.places.find((y) => y.key === 'drivers') }; };
  const was = await read(); const kept = await paid(two, 'Test Driver Two', 'cash_in_hand', 25); const now = await read();
  check('kept from the cash: the cash goes down by it, the advance up by it, and what he is asked for is the same', was.held === 60 && now.held === 35 && now.adv === was.adv + 25 && now.asked === was.asked, JSON.stringify([was.held, now.held, now.adv, was.asked, now.asked]));
  check('and the parts name it and add up', now.lines.find((l) => l.key === 'kept')?.value === -25 && Math.round(now.lines.reduce((x, l) => x + (l.value || 0), 0) * 100) / 100 === now.all, JSON.stringify(now.lines));
  check('and Where the money is still explains the same amount: the cash was earned, and it is on the advance now', now.gap === was.gap && now.check.kept_as_advance === 25 && Math.round(now.parts.parts.reduce((x, l) => x + (l.value || 0), 0) * 100) / 100 === now.parts.value, JSON.stringify([was.gap, now.gap, now.parts]));
  const reg = (await get(`/api/driver/register?person=${two}&from=${back(29)}&to=${today}`)).body.over_window;
  check('and the cash taken on his own list takes it off as well', reg?.cash_taken === 35 && reg?.cash_taken_terms.cash_kept_as_advance === 25, JSON.stringify(reg?.cash_taken_terms));
  const his = (await get(`/api/driver/money-statement?person=${two}&from=${back(29)}&to=${today}`)).body;
  check('and on his own page the days end on the same figure', his.places?.driver.value === 35 && his.days?.at(-1)?.with_driver === 35 && his.days.reduce((x, d) => x + d.kept, 0) === 25, JSON.stringify([his.error, his.places?.driver, his.days?.at(-1)]));
  await entry({ p: two, name: 'Test Driver Two', type: 'correction_advance_down', dir: -1, book: 'advance', amount: -25, on: today, reverses: kept }); const undone = await read();
  check('undoing it undoes both', undone.held === was.held && undone.adv === was.adv && undone.asked === was.asked, JSON.stringify([undone.held, undone.adv]));
  await paid(two, 'Test Driver Two', 'bank', 70); const wired = await read();
  check('an advance by bank transfer raises the advance and no cash', wired.held === was.held && wired.adv === was.adv + 70 && wired.gap === was.gap, JSON.stringify([wired.held, wired.adv]));
  await paid(two, 'Test Driver Two', 'cash', 15); const given = await read();
  check('and one in cash from the office is with him, as before', given.held === was.held + 15 && given.fares === was.fares && given.adv === was.adv + 85, JSON.stringify([given.held, given.fares, given.adv]));
}

console.log('\nan "at most" is said with its reasons');
const ans = cashHeldAnswer({ ...{ from: 'a', to: 'b', filtered: false, people: [], unplaced_cash: 0, unvalued_trips: 0, counted: 0, handins_ever: false, advances_ever: true, value: 0 },
  build: { opening: null, collected: 0, advanced: 0, paid_by_card: null, handed_in: 0, before_window: 0 } }, { card: { absent: 'the sheet was never read' } });
check('no hand-in ever, and no card reading: both named', ans.at_most && ans.at_most_reasons.length === 2 && ans.at_most_reasons.includes('the sheet was never read'), JSON.stringify(ans.at_most_reasons));

server?.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

/* OFF THE ROAD and ONE GARAGE VISIT, the words and sums that need no browser
   (api/public/offroad.js, garagevisit.js, garage_ui.js).
     · the morning's sentence, and never a zero for a count nobody has;
     · where a suggestion's button goes, with its key in the address;
     · the steps of a visit from its own history, and the bill's step only for
       a reader who may see costs;
     · VAT at 5% to the fils, and the difference between an invoice and its
       lines in words;
     · the earlier work's warranty: left, ended, none promised, or not read;
     · a Tesla's range: ours with its spread, Tesla's own, or the reason;
     · a date and time typed in a form is Dubai's, whatever the browser's.
   Made-up cars only. */
import assert from 'node:assert/strict';
import { offRoadLine, suggestionHref, inOrder, isLong, LONG_DAYS } from '../api/public/offroad.js';
import { stepsOf, visitSays, invoiceSays, vatOf, repeatSays, promiseOf, teslaPrefill, eventSays, isOpen } from '../api/public/garagevisit.js';
import { localBox, fromBox, digits, dueHtml, today, addDays, batteryHtml } from '../api/public/garage_ui.js';

/* The house tally: run-all.mjs reads "N passed, M failed", which node:test
   never prints, so a green file was counted as failing. */
const cases = []; const test = (name, fn) => cases.push([name, fn]);

/* Watched failing: with the old order (longest first) the car that stopped
   yesterday comes last of the unexplained. */
test('among the unexplained the newest stop comes first, elsewhere the longest', () => {
  const r = (plate, why, days, visit = null) => ({ plate, why, days, visit });
  const rows = [r('A', 'no_reason', 474), r('B', 'no_reason', 1), r('C', 'garage', 3, {}), r('D', 'garage', 9, {}), r('E', 'out_of_service', 50), r('F', 'no_reason', 31), r('G', 'garage', 2, { days_late: 1 })];
  assert.deepEqual(inOrder(rows).map((x) => x.plate), ['B', 'F', 'A', 'G', 'D', 'C', 'E']);
});
test('only an unexplained car can be long-standing, from the day after the limit', () => {
  assert.equal(LONG_DAYS, 30);
  assert.equal(isLong({ why: 'no_reason', days: 30 }), false); assert.equal(isLong({ why: 'no_reason', days: 31 }), true);
  assert.equal(isLong({ why: 'out_of_service', days: 400 }), false); assert.equal(isLong({ why: 'garage', days: 90 }), false);
  assert.equal(isLong({ why: 'no_reason', days: null }), false, 'an unknown age is not a long one');
});
test('the sentence answers the morning question', () => {
  assert.equal(offRoadLine({ cars: 139, off_road: 9, no_reason: 2 }), '9 of 139 cars are not working. 2 have no reason.');
  assert.equal(offRoadLine({ cars: 139, off_road: 1, no_reason: 1 }), '1 of 139 cars is not working. 1 has no reason.');
  assert.equal(offRoadLine({ cars: 139, off_road: 3, no_reason: 0 }), '3 of 139 cars are not working. Each has a reason.');
  assert.equal(offRoadLine({ cars: 139, off_road: 0, no_reason: 0 }), 'All 139 cars are working.');
  assert.equal(offRoadLine({ cars: 139, off_road: null }), null, 'an unknown count is not zero');
  assert.equal(offRoadLine(null), null);
});

test('unexplained cars first, then late ones, then the longest', () => {
  const r = inOrder([{ plate: 'C', why: 'out_of_service', days: 40 }, { plate: 'B', why: 'garage', days: 9, visit: { days_late: 0 } }, { plate: 'A', why: 'garage', days: 3, visit: { days_late: 2 } }, { plate: 'D', why: 'no_reason', days: 1 }]);
  assert.deepEqual(r.map((x) => x.plate), ['D', 'A', 'B', 'C']);
});

test("a suggestion's button opens the right form, by its key", () => {
  const open = suggestionHref({ key: 'tesla_in_service:X1:2026-12-20', plate: 'X1', action: { do: 'open_visit', prefill: {} } });
  assert.match(open, /^#garage-visit\/new\/X1\?/);
  assert.equal(new URLSearchParams(open.split('?')[1]).get('s'), 'tesla_in_service:X1:2026-12-20');
  assert.match(suggestionHref({ key: 'k', plate: 'X1', action: { do: 'close_visit', prefill: { visit_id: 7 } } }), /^#garage-visit\/7\?.*do=back/);
  assert.match(suggestionHref({ key: 'k', plate: 'X1', action: { do: 'close_visit', prefill: { visit_id: 7, back_at: '2026-12-24T10:00:00Z' } } }), /at=2026-12-24T10/);
  assert.match(suggestionHref({ key: 'k', plate: 'X1', action: { do: 'look', prefill: { visit_id: 7 } } }), /^#garage-visit\/7/);
  assert.match(suggestionHref({ key: 'k', plate: 'X1', action: { do: 'look' } }), /^#vehicle\/X1\/garage/);
  assert.equal(suggestionHref({ key: 'k', plate: null, action: { do: 'look' } }), null);
});

const V = (o) => ({ id: 1, plate: 'X1', garage: 'Garage A', garage_id: 1, work_type: 'brakes', kind: 'maintenance', state: 'repair', in_at: '2026-12-22T07:30:00Z', back_at: null, expected_back: '2026-12-26', days: 3, days_late: 0, voided: null, ...o });
const ev = (what, now, at, o = {}) => ({ what, now, at, field: what, was: null, ...o });

test('the steps come from the history, and the bill only where costs are seen', () => {
  const events = [ev('state', 'repair', '2026-12-22T10:10:00Z'), ev('opened', 'waiting', '2026-12-22T07:31:00Z')];
  const s = stepsOf({ visit: V(), events, costs: true, invoices: [] });
  assert.deepEqual(s.map((x) => x.code), ['waiting', 'repair', 'ready', 'back', 'bill']);
  assert.deepEqual(s.map((x) => (x.now ? 'now' : x.done ? 'done' : 'todo')), ['done', 'now', 'todo', 'todo', 'todo']);
  assert.equal(s[1].at, '2026-12-22T10:10:00Z');
  assert.equal(s.at(-1).why, 'No invoice yet');
  assert.ok(!stepsOf({ visit: V(), events, costs: false }).some((x) => x.code === 'bill'));
  const p = stepsOf({ visit: V({ state: 'parts' }), events: [ev('state', 'parts', '2026-12-23T10:00:00Z'), ...events], costs: false });
  assert.deepEqual(p.map((x) => x.code), ['waiting', 'repair', 'parts', 'ready', 'back']);
  const b = stepsOf({ visit: V({ state: 'back', back_at: '2026-12-24T10:00:00Z' }), events, costs: true, invoices: [{ total_incl: 525, lines_total: 483 }] });
  assert.equal(b.find((x) => x.code === 'back').done, true);
  assert.equal(b.at(-1).done, false); assert.equal(b.at(-1).why, 'The bill differs');
  const ok = stepsOf({ visit: V(), events, costs: true, invoices: [{ total_incl: 483, lines_total: 483 }, { total_incl: 9, lines_total: null, voided: { by: 'x' } }] });
  assert.equal(ok.at(-1).done, true, 'a cancelled invoice is not counted');
  /* Maintenance starts in repair (api/garage_routes.js) and may go straight
     back: a step nobody recorded is not drawn with a tick. */
  const straight = stepsOf({ visit: V({ state: 'back', back_at: '2026-12-24T10:00:00Z' }), events: [ev('opened', 'repair', '2026-12-22T07:31:00Z'), ev('state', 'back', '2026-12-24T10:01:00Z')], costs: false });
  assert.deepEqual(straight.map((x) => [x.code, x.done]), [['repair', true], ['back', true]]);
});

/* A day of another year is written with its year. */
const Y = new Date(Date.now() + 4 * 3600e3).getUTCFullYear() === 2026 ? '' : ' 2026';
test('the visit in one sentence', () => {
  assert.equal(visitSays(V()), `At Garage A since 22 Dec${Y} for brakes. Expected back on 26 Dec${Y}.`);
  assert.match(visitSays(V({ days_late: 2 })), /It is 2 days late\.$/);
  assert.match(visitSays(V({ expected_back: null })), /No date was given for its return\.$/);
  assert.match(visitSays(V({ garage: null, work_type: 'ac' })), /^At a garage not decided yet since 22 Dec(?: 2026)? for A\/C and cooling\./);
  assert.match(visitSays(V({ state: 'back', back_at: '2026-12-24T10:00:00Z', days: 2 })), /^Back on the road since 24 Dec(?: 2026)?, after 2 days at Garage A/);
  assert.match(visitSays(V({ voided: { at: '2026-12-24T10:00:00Z', by: 'x', reason: 'Wrong car.' } })), /cancelled on 24 Dec(?: 2026)?: Wrong car\./);
  assert.equal(isOpen(V()), true); assert.equal(isOpen(V({ voided: {} })), false); assert.equal(isOpen(V({ state: 'back' })), false);
});

test('VAT is 5% to the fils, and a difference is said in words', () => {
  assert.equal(vatOf(280, 60), 17); assert.equal(vatOf(0.1, 0.2), 0.02); assert.equal(vatOf(99.99, 0), 5); assert.equal(vatOf(0, 0), 0);
  assert.equal(invoiceSays({ total_incl: 525, lines_total: 483 }).text, 'AED 42.00 more than the lines.');
  assert.equal(invoiceSays({ total_incl: 400.5, lines_total: 483 }).text, 'AED 82.50 less than the lines.');
  assert.equal(invoiceSays({ total_incl: 0.3, lines_total: 0.1 + 0.2 }).tone, 'good');
  assert.equal(invoiceSays({ total_incl: null, lines_total: 483 }).text, 'The printed total was not typed.');
  assert.equal(invoiceSays({ total_incl: 525, lines_total: null }).text, 'No work line is on this invoice yet.');
});

test('did we pay for this before', () => {
  /* The answer is under_warranty; the days are null for three different answers
     (garage_sql.js garageWarranty). test/garage_screens.test.mjs walks each one
     from the real routes. */
  assert.equal(repeatSays(null), null);
  const r = { days_ago: 37, garage: 'Garage A' }; const say = (w, left, o) => repeatSays({ ...r, under_warranty: w, warranty_left_days: left }, o).then;
  assert.equal(repeatSays({ ...r, under_warranty: true, warranty_left_days: 53 }).head, 'The same work was done 37 days before, at Garage A.');
  assert.match(say(true, 53, { now: true }), /^Its warranty has 53 days left\. Ask/); assert.match(say(true, 53), /was still under warranty when the car came in, with 53 days left\. Ask/);
  assert.match(say(true, 0, { now: true }), /ends today\. Ask/); assert.match(say(true, null), /by kilometers\. Ask them to do it free/);
  assert.match(say(false, null), /had ended/); assert.match(say(null, null), /Nothing here says it is still under warranty/);
  assert.match(say(undefined, undefined), /Look for its warranty/, 'not read is not "none"');
  const visit = V({ state: 'back', back_at: '2026-11-15T10:00:00Z' }); const l = (o) => ({ work_type: 'brakes', warranty_months: null, warranty_km: null, ...o });
  const held = (left) => ({ under_warranty: true, warranty_left_days: left }); const no = (w) => ({ under_warranty: w, warranty_left_days: null });
  const of = (lines, day = '2026-12-25', v = visit) => promiseOf({ visit: v, lines }, 'brakes', day);
  assert.deepEqual(of([l({ warranty_months: 3 }), l({ warranty_months: 1 })]), held(52));
  assert.deepEqual(of([l({ warranty_months: 1 })]), no(false), 'ended is not "none written down"');
  assert.deepEqual(of([l({}), l({ warranty_months: 12, work_type: 'tyres' }), l({ warranty_months: 12, voided: { by: 'x' } })]), no(null));
  assert.deepEqual(of([l({ warranty_km: 5000 })]), no(null), 'kilometres nobody has written down yet are not known');
  assert.deepEqual(of([l({ warranty_months: 1, warranty_km: 5000 })]), no(false));
  assert.deepEqual(promiseOf({ visit }, 'brakes', '2026-12-25'), {});
  assert.deepEqual(of([l({ warranty_months: 1 })], '2026-02-01', { ...visit, back_at: '2026-01-31T08:00:00Z' }), held(27), 'a month from the 31st ends with the month');
  assert.deepEqual(of([l({ warranty_months: 1 })], '2026-12-15'), held(0), 'its last day is still covered');
});

test('Tesla\u2019s own visit fills the form in', () => {
  const p = teslaPrefill({ visit_id: 77, at: '2026-06-01T05:00:00Z', completed_at: '2026-06-02T11:00:00Z', place: 'Service A', work: [{ description: 'Arm replaced' }, { description: 'Alignment' }] });
  assert.deepEqual([p.tesla_visit_id, p.in_at, p.back_at], ['77', '2026-06-01T05:00:00Z', '2026-06-02T11:00:00Z']);
  assert.equal(p.reason, 'Tesla\u2019s own visit at Service A: Arm replaced, Alignment.');
  assert.equal(teslaPrefill({ visit_id: 1, at: null, completed_at: '2026-06-02T11:00:00Z', work: [] }).in_at, '2026-06-02T11:00:00Z');
});

test('a change is said in plain words', () => {
  assert.equal(eventSays({ what: 'expected_back', was: '2026-12-20', now: '2026-12-23' }), `Expected back moved: 20 Dec${Y} → 23 Dec${Y}`);
  assert.equal(eventSays({ what: 'expected_back', was: null, now: '2026-12-23' }), `Expected back: 23 Dec${Y}`);
  assert.equal(eventSays({ what: 'state', field: 'state', was: 'waiting', now: 'repair' }), 'Waiting for approval or papers → In repair');
  assert.equal(eventSays({ what: 'edited', field: 'garage_id', was: null, now: '2' }, [{ id: 2, name: 'Garage B' }]), 'Garage: nothing → Garage B');
  const pays = { what: 'edited', field: 'who_pays', was: null, now: null };
  assert.equal(eventSays({ ...pays, who_pays: { was: null, now: 'insurer' } }), 'Who pays: nothing → The insurer');
  assert.equal(eventSays(pays), 'Who pays changed', 'a role without garage costs is not told to whom');
  assert.equal(eventSays({ what: 'edited', field: 'driver_id', was: null, now: null, driver: { was: 'Driver 1', now: 'Driver 2' } }), 'Driver: Driver 1 → Driver 2');
  assert.equal(eventSays({ what: 'edited', field: 'work_type', was: 'brakes', now: 'tyres' }), 'Main work: Brakes → Tyres');
});

test('a typed time is Dubai time, and digits are digits', () => {
  assert.equal(fromBox('2026-12-25T01:30'), '2026-12-24T21:30:00.000Z');
  assert.equal(localBox('2026-12-24T21:30:00Z'), '2026-12-25T01:30');
  assert.equal(fromBox(''), null); assert.equal(fromBox('2026-12-25'), null);
  assert.equal(digits('1,250.50'), 1250.5); assert.equal(digits('0'), 0); assert.equal(digits('12.345'), null); assert.equal(digits('-5'), null); assert.equal(digits(''), null);
});

test('late and old are words, not only a colour', () => {
  assert.match(dueHtml(addDays(today(), -2)), /2 days late/); assert.match(dueHtml(today()), /, today/); assert.match(dueHtml(null), /No date given/);
  const h = (n) => new Date(Date.now() - n * 36e5).toISOString();
  assert.match(batteryHtml({ battery: { level: 11 }, read_at: h(3) }), /11%, low.*read 3 hours ago/s);
  assert.match(batteryHtml({ battery: { level: 64 }, read_at: h(24 * 6) }), /read 6 days ago, an old reading/);
  assert.match(batteryHtml({ battery: 11, read_at: h(3) }), /11%, low/, 'the board sends the level alone'); assert.match(batteryHtml({ battery: 0, read_at: h(3) }), /0%, low/);
  assert.match(batteryHtml({ battery: null }), /never answered/); assert.equal(batteryHtml(null), '');
  assert.match(batteryHtml({ battery: null, read_at: h(3) }), /not in its last reading/, 'a car that answered without a level did answer');
  assert.doesNotMatch(batteryHtml({ battery: 15, read_at: h(3) }), /low/, 'low is under 15%, as the server counts it');
  assert.match(batteryHtml({ battery: 14, read_at: h(3) }), /14%, low/);
});

let pass = 0; let fail = 0;
for (const [name, fn] of cases) {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}\n${e.stack || e}`); }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;

/* THE FORMS ABOUT WHO A DRIVER IS: the mobile, the fleet, an account that is
   not theirs, and two records that are one driver.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28; api/people_routes.js and, for the join,
   api/person_merge_routes.js, which had no screen: the HR officer could answer
   "same driver" on Possible duplicates and nothing on any page could then make
   the two records one. The forms are here because three pages open them: Add
   drivers, Possible duplicates and a driver's own page.

   Each one checks first and shows what the save will do, in the words the
   server gives, before the button that saves stands there (cost_ui.js
   checkLine). */
import { el, esc, note, tableFrom, countOf, fmt } from './ui.js';
import { href } from './data.js';
import { canDo } from './access.js';
import { read, send, whoField, input, choice, select, today } from './garage_ui.js';
import { aed, sendCost, checkLine, checksList, mustRead, personField, plainDays } from './cost_ui.js';

export const mayPeople = () => canDo('drivers.categorise');
export const mayDecide = () => canDo('identity.decide');
export const mayJoin = () => canDo('identity.merge');
export const recordHref = (id) => href('driver-sheet', 'one', String(id));
const says = (o) => mustRead(esc(plainDays(o.sentence)), 'c-says');
const drawn = (box, o) => box.append(says(o), checksList(o.checks || []));
/** A refusal that is about another record carries the way to it. */
export const withRecord = async (p) => { const o = await p; return !o.ok && o.person_id ? { ...o, see: [recordHref(o.person_id), `Open the record of ${o.name || `driver ${o.person_id}`}`] } : o; };

export function phoneForm(host, { person, done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f); const g = el('div', 'g-grid'); f.append(g);
  const v = input(g, 'Mobile', { type: 'tel', mode: 'tel', key: 'phone', placeholder: '050 000 0000', hint: 'A UAE mobile.' }); const n = input(g, 'Where it comes from', { key: 'note', hint: 'Such as a call, or the driver\u2019s own message.' }); whoField(f);
  checkLine(f, { check: 'Check it', save: 'Use this mobile', cancel, asks: { same_number: ['Yes, it is this driver\u2019s number now', { shared_ok: true }], hr_name: ['Yes, it is this driver\u2019s number', { hr_ok: true }] },
    missing: () => [v.value.trim() ? null : 'Type the mobile.', n.value.trim().length < 3 ? 'Say where it comes from.' : null].filter(Boolean),
    ask: (m) => withRecord(sendCost('/api/people/phone', { ...m, person_id: person.person_id, phone: v.value.trim(), note: n.value.trim() })), show: drawn, done });
}
export function fleetForm(host, { person, fleets, done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f); const g = el('div', 'g-grid'); f.append(g);
  const v = select(g, 'Fleet', [{ code: '', label: 'Choose the fleet' }, ...fleets.map((x) => ({ code: x.id, label: x.name }))], { key: 'fleet' }); const d = input(g, 'From this day', { type: 'date', key: 'from_day', value: today() }); const n = input(g, 'Where it is written', { key: 'note', hint: 'Such as the contract.' }); whoField(f);
  checkLine(f, { check: 'Check it', save: 'Save the fleet', cancel, missing: () => [v.value ? null : 'Choose the fleet.', d.value ? null : 'Choose the day it starts.', n.value.trim().length < 3 ? 'Say where it is written.' : null].filter(Boolean),
    ask: (m) => sendCost('/api/people/fleet', { ...m, person_id: person.person_id, fleet_id: v.value, from_day: d.value, note: n.value.trim() }), show: drawn, done });
}
/** "This account is not theirs". Nothing moves until a second person agrees. */
export function splitForm(host, { person, account, done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', `The ${esc(account.platform_name)} account ${esc(account.name || account.external_id)} is not ${esc(person.name)}\u2019s`)); const g = el('div', 'g-grid'); f.append(g);
  const to = personField(g, 'Whose is it?', { key: 'to', hint: 'Leave it empty when the driver has no record here: the account then gets a record of its own.' }); to.fill().then(() => { to.options[0].textContent = 'Nobody on our records yet'; });
  const why = input(g, 'What shows it', { key: 'why', hint: 'Such as another photo, or trips at the same time in two cars.' }); whoField(f);
  checkLine(f, { check: 'See what moves', save: 'Ask a second person', cancel, missing: () => [why.value.trim().length < 3 ? 'Say what shows it.' : null].filter(Boolean),
    ask: (m) => sendCost('/api/people/account', { ...m, platform: account.platform, external_id: account.external_id, to_person: to.value ? Number(to.value) : null, why: why.value.trim() }), show: drawn, done });
}

const HID = '<span class="g-none">not shown to your role</span>';
/** "Join these records": what each holds, which one stays, and why. */
export async function joinForm(host, { a, b, done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f); f.append(note('Reading both records.'));
  let d; try { d = await read(`/api/person/merge?keep=${encodeURIComponent(a)}&drop=${encodeURIComponent(b)}`); } catch (e) { f.innerHTML = ''; f.append(note(e.body?.why || e.message, 'err')); return; }
  if (!f.isConnected) return; f.innerHTML = ''; const two = [d.keep, d.drop];
  f.append(el('p', 'g-formhead', 'Join these two records into one'), tableFrom(two, [{ label: 'Record', key: 'name', render: (r) => `${esc(r.name || 'no name')}<div class="dim" data-fx="keep">driver number ${esc(r.person_id)}</div>` },
    { label: 'Platform accounts', key: 'accounts', num: true, sortValue: (r) => r.accounts.length, render: (r) => fmt(r.accounts.length) },
    { label: 'Lines on the driver\u2019s account', key: 'entries', num: true, render: (r) => (r.entries == null ? HID : fmt(r.entries)) }, { label: 'Their total', key: 'balance', num: true, render: (r) => (r.balance == null ? (r.entries === 0 ? 'nothing recorded' : HID) : esc(aed(r.balance))) }], { cards: true, cardLead: 'name' }));
  const heavy = (r) => (r.entries || 0) * 1000 + r.accounts.length; const stay = choice(f, 'Which record stays?', two.map((r) => ({ code: String(r.person_id), label: `${r.name || 'no name'}, number ${r.person_id}` })), { value: String((heavy(two[1]) > heavy(two[0]) ? two[1] : two[0]).person_id), key: 'keep' });
  const why = input(f, 'What shows they are one driver', { key: 'why', hint: 'Such as the same Emirates ID on both.' }); whoField(f);
  checkLine(f, { check: 'See what moves', save: 'Join them', cancel, missing: () => [why.value.trim().length < 3 ? 'Say what shows they are one driver.' : null].filter(Boolean),
    ask: async (m) => { const keep = Number(stay.value); const drop = two.find((r) => r.person_id !== keep).person_id; return send('/api/person/merge', { ...m, keep, drop, why: why.value.trim() }); },
    show: (box, o) => { const n = o.moved_entries; box.append(says({ sentence: `${o.drop.name || 'The record'}, number ${o.drop.person_id}, goes into ${o.keep.name || 'the record'}, number ${o.keep.person_id}: ${countOf(o.drop.accounts.length, 'platform account')}${n == null ? ' and every line of the driver\u2019s account' : ` and ${countOf(n, 'line')} of the driver\u2019s account${n && o.moved_amount != null ? `, together ${aed(o.moved_amount)}` : ''}`}.` }), checksList([{ ok: false, text: 'The lines and the trips of both are counted as one driver\u2019s from then on. Joining is not undone by a button.' }])); },
    done: (o) => done({ keep: o.status === 'awaiting' ? null : o.keep?.person_id ?? Number(stay.value), sentence: o.status === 'awaiting' ? 'Sent. It waits under Approvals for a second person who may join records and see cash, such as the Owner. Nothing has moved yet.' : `Joined into one record, number ${o.keep?.person_id ?? stay.value}.` }) });
}

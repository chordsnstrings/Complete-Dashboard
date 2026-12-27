/* RECORDS AND SET-UP › COST TYPES — the list a cost is filed under.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md section 4; api/cost_types.js. A type decides which line of
   the Income Statement a cost lands on, and what the form asks for. Its line is
   chosen once: moving a type would move every month it was ever used in. */
import { el, esc, panel, note, loading, tableFrom, foldRows, countOf, dayStr, verdict, glance, glanceBand, pageFoot, pill, fmt } from './ui.js';
import { canDo } from './access.js';
import { whoField, input, select, choice } from './garage_ui.js';
import { read, aed, sendCost, mustRead, whoName, checkLine, cap1, plainDays } from './cost_ui.js';
import { acts, onAct, small, redrawer } from './company_ui.js';

const maySet = () => canDo('cost.policy');
const YN = [['yes', 'Yes'], ['no', 'No']].map(([code, label]) => ({ code, label }));
const yn = (v) => (v ? 'yes' : 'no');
const WHAT = { added: 'Added', label: 'Name', note: 'Note', owner: 'Who looks after it', due_day: 'Day it is due', needs_proof: 'Picture needed', has_vat: 'VAT', second_person: 'Second person', cadence: 'How often', active: 'In use' };
const said = (what, v, d) => (v == null ? 'nothing' : ['needs_proof', 'has_vat', 'active'].includes(what) ? (v === 'true' ? 'yes' : 'no') : what === 'second_person' ? (v === 'always' ? 'always' : 'above the limit') : what === 'cadence' ? d.comes.find((c) => c.code === v)?.label || v : v);
const FILLED = { feed: 'read by the app', garage: 'the garage visits', total: 'the monthly totals' };
const comesFrom = (t) => (t.code === 'car_depreciation' ? 'worked out from the car file' : t.source === 'manual' ? 'typed as a bill' : FILLED[t.source] || t.source);

/** One form for both: a new type, or a change to `t`. */
function typeForm(host, d, { t = null, done, cancel }) {
  const f = el('div', 'depform g-form g-grid'); host.append(f); const free = !t || !t.fixed; const F = {};
  if (t?.fixed) f.append(mustRead(`${esc(t.label)} is filled by another page of this app, so its name and rules stay as they are.`, 'depnote g-wide'));
  if (free) F.label = input(f, 'Name', { value: t?.label || '', key: 'label', placeholder: 'Car washing contract' });
  if (!t) F.line = select(f, 'Line on the Income Statement', [{ code: '', label: 'Choose the line' }, ...d.lines], { key: 'line', hint: 'It cannot be moved afterwards.' });
  F.owner = input(f, 'Who looks after it', { value: t?.owner || 'Finance', key: 'owner', placeholder: d.owners.slice(0, 3).join(', ') });
  F.due_day = input(f, 'Day of the next month it is due', { value: String(t?.due_day ?? 5), mode: 'numeric', key: 'due_day' });
  if (free) {
    F.cadence = select(f, 'How often it comes', d.comes.map((c) => ({ code: c.code, label: cap1(c.label) })), { value: t?.cadence && d.comes.some((c) => c.code === t.cadence) ? t.cadence : 'as_it_happens', key: 'cadence' });
    F.second_person = select(f, 'A second person approves it', [{ code: 'above_limit', label: d.second_person_above == null ? 'Above the limit' : `Above ${aed(d.second_person_above).replace(/\.00$/, '')}` }, { code: 'always', label: 'Always' }], { value: t?.second_person || 'above_limit', key: 'second_person' });
    F.needs_proof = choice(f, 'A picture of the bill is needed', YN, { value: yn(t ? t.needs_proof : true), key: 'needs_proof' });
    F.has_vat = choice(f, 'The bill can carry VAT', YN, { value: yn(t ? t.has_vat : true), key: 'has_vat' });
  }
  F.note = input(f, 'Note under the type on the form', { value: t?.note || '', key: 'note', wide: true }); F.why = input(f, t ? 'Why it changes' : 'Why it is needed', { key: 'why', wide: true }); whoField(f);
  const body = () => ({ ...(t ? { code: t.code } : { line: F.line.value }), owner: F.owner.value.trim(), due_day: F.due_day.value.trim(), note: F.note.value.trim(), why: F.why.value.trim(),
    ...(free ? { label: F.label.value.trim(), cadence: F.cadence.value, second_person: F.second_person.value, needs_proof: F.needs_proof.value === 'yes', has_vat: F.has_vat.value === 'yes' } : {}) });
  checkLine(f, { check: 'Check it', save: t ? 'Save the change' : 'Add the type', cancel,
    missing: () => [free && !F.label.value.trim() ? 'Give it a name.' : null, !t && !F.line.value ? 'Choose its line.' : null, F.why.value.trim() ? null : 'Say why, in a few words.'].filter(Boolean),
    ask: (x) => sendCost('/api/costs/type', { ...x, ...body() }), show: (b, o) => b.append(mustRead(esc(o.sentence), 'depsentence')), done });
}
function useForm(host, t, { done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f); const on = t.active;
  f.append(mustRead(on ? `Take <b>${esc(t.label)}</b> out of use? It is no longer offered. Every cost recorded under it still counts.` : `Put <b>${esc(t.label)}</b> back in use?`, 'g-formhead'));
  const why = input(f, 'Why', { key: 'why' }); whoField(f);
  checkLine(f, { check: 'Check it', save: on ? 'Take it out of use' : 'Put it back', cancel, missing: () => [why.value.trim() ? null : 'Say why, in a few words.'].filter(Boolean),
    ask: (x) => sendCost('/api/costs/type', { ...x, code: t.code, active: !on, why: why.value.trim() }), show: (b, o) => b.append(mustRead(esc(o.sentence), 'depsentence')), done });
}

export async function renderCostTypes(root) {
  root.innerHTML = ''; const { band, vHost, tilesHost } = glanceBand(root, 'As of today'); loading(tilesHost);
  let d; try { d = await read('/api/costs/types'); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The types could not be read: ${e.message}`, 'err')); return; }
  if (!root.isConnected) return;
  const redraw = redrawer(root, renderCostTypes); const live = d.types.filter((t) => t.active); const own = live.filter((t) => !t.fixed); const other = live.filter((t) => /other/i.test(t.label)); const piled = other.reduce((a, t) => a + t.entries, 0);
  verdict(vHost, { claim: `${countOf(live.length, 'type')} of cost ${live.length === 1 ? 'is' : 'are'} in use, and ${fmt(own.length)} of them you can rename or take out of use.`,
    sub: own.length < live.length ? 'For the others you can only change who looks after them, the due day and the note.' : null });
  tilesHost.innerHTML = '';
  glance(tilesHost, [{ key: 'ct-live', label: 'Types in use', value: fmt(live.length), sub: `${fmt(d.types.length - live.length)} out of use`, hero: true }, { key: 'ct-own', label: 'Yours to rename', value: fmt(own.length), sub: 'or to take out of use' },
    { key: 'ct-app', label: 'Filled by another page', value: fmt(live.length - own.length), sub: 'charging, garage, car file, fines' }, { key: 'ct-other', label: 'Costs filed as \u201cother\u201d', value: fmt(piled), sub: piled ? 'a type of its own would say more' : 'nothing is filed that way' }]);

  const p = panel('Every type of cost', 'By line of the Income Statement', 'ct-list'); root.append(p.panel);
  if (maySet()) { const h = el('div'); const b = el('button', 'btn g-add', 'Add a cost type'); b.type = 'button'; b.onclick = () => { b.hidden = true; h.innerHTML = ''; typeForm(h, d, { done: redraw, cancel: () => { h.innerHTML = ''; b.hidden = false; b.focus({ preventScroll: true }); } }); h.querySelector('input')?.focus({ preventScroll: true }); }; p.body.append(b, h); }
  const rows = [...live, ...d.types.filter((t) => !t.active)];
  const t = tableFrom(rows, [
    { label: 'Type', key: 'label', render: (x) => `<b>${esc(x.label)}</b>${x.active ? '' : ` ${pill('out of use', null)}`}${small(esc(x.note || ''))}` },
    { label: 'Line', key: 'line_label' },
    { label: 'Comes from', key: 'source', render: (x) => esc(comesFrom(x)) },
    { label: 'Looked after by', key: 'owner', render: (x) => `${esc(x.owner)}${x.source === 'feed' ? '' : small(`due on day ${esc(x.due_day)}`)}` },
    { label: 'The form asks', key: 'second_person', render: (x) => (x.source !== 'manual' ? '<span class="g-none">nothing</span>' : esc(cap1([x.needs_proof ? 'a picture' : 'no picture', x.has_vat ? 'VAT' : 'no VAT', x.second_person === 'always' ? 'always a second person' : 'a second person above the limit'].join(', ')))) },
    { label: 'Used', key: 'entries', num: true, render: (x) => (x.entries ? `${esc(fmt(x.entries))}${small(esc(`last ${dayStr(x.last_on)}`))}` : `<span class="g-none">${x.source === 'manual' ? 'never' : 'counted on its own page'}</span>`) },
    { label: 'Action', render: (x) => (maySet() ? acts(x.code, [x.active ? ['change', 'Change'] : null, x.fixed ? null : ['use', x.active ? 'Take out of use' : 'Put back']]) : '<span class="g-none">view only</span>') },
  ], { cards: true, cardLead: 'label', sortable: true, sortId: 'cost-types' });
  onAct(t, rows, (x) => x.code, (what, x, host, cancel) => (what === 'use' ? useForm(host, x, { done: redraw, cancel }) : typeForm(host, d, { t: x, done: redraw, cancel })));
  foldRows(p.body, t, { shown: 12, total: rows.length, noun: 'type', key: 'cost-types' });

  const h = panel('What was changed', 'Who, when and why', 'ct-changes'); root.append(h.panel);
  if (!d.changes.length) h.body.append(note('Nobody has added or changed a type yet.'));
  else foldRows(h.body, tableFrom(d.changes, [{ label: 'Day', key: 'on_day', render: (c) => `<span class="g-nw">${esc(dayStr(c.on_day))}</span>` }, { label: 'Type', key: 'label' },
    { label: 'Change', key: 'what', render: (c) => (c.what === 'added' ? 'Added' : `${esc(WHAT[c.what] || c.what)}: ${esc(said(c.what, c.was, d))} \u2192 <b>${esc(said(c.what, c.now_is, d))}</b>`) }, { label: 'Why', key: 'why', render: (c) => esc(plainDays(c.why)) }, { label: 'By', key: 'by_whom', render: (c) => esc(whoName(c.by_whom)) }], { cards: true, cardLead: 'label' }), { shown: 10, total: d.changes.length, noun: 'change', key: 'ct-changes' });
  pageFoot({ basis: 'A type is never deleted. Taking one out of use changes no figure of any month.' }, root);
}

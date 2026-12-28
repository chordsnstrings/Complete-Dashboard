/* RECORD › ADD A CAR — a car that is ours before any platform reports it.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars (audit C1 and C4, 2026-12-28). A car came into the app
   only when Uber, Bolt, Yango or a tracker named it, so a car on its way from
   the dealer had no papers, no price, no garage visit and no handover here, and
   there was no form to say it exists. Now it is typed, or twenty at once from
   the spreadsheet of all cars, and it is then a car like every other one.

   When a platform later reports the same VIN or plate the two become one by
   themselves (src/car_join.js); the list says so. A car can be taken back only
   while nothing hangs on it.

   A CAR THAT GOT A NEW PLATE IS NOT A NEW CAR. That form stood on Car file,
   which Operations cannot open, so it is here too: whoever collects the plate
   says it, and the car keeps its history.

   #add-car, #add-car/sheet, #add-car/plate. */
import { el, esc, panel, note, tableFrom, foldRows, countOf, verdict, glance, pageFoot, tabBar } from './ui.js';
import { href } from './data.js';
import { digits } from './garage_ui.js';
import { begin, again, none } from './pay_ui.js';
import { asked, heading, reasonForm } from './cost_ui.js';
import { input, select, whoField, sendCost, checkLine, checksList, mustRead, plainDays, whoName, plateForm, openUnder, dayY, today, mayHold, mayPaper } from './car_ui.js';
import { sheetLoader, leftOut } from './sheetload.js';

const TABS = [{ id: 'one', label: 'One car' }, { id: 'sheet', label: 'Many cars from a spreadsheet' }, { id: 'plate', label: 'A car got a new plate' }];
/** Who adds a car: whoever records garage visits, or costs. */
export const mayAdd = () => mayPaper() || mayHold();
const EMPTY = `data:text/csv;charset=utf-8,${encodeURIComponent('Plate,VIN,Make,Model,Model year,Color,Fleet,First day with us\n')}`;

/* What a new car still needs before it may drive, and where each is recorded.
   Its price and lease are Finance's, so nobody else is asked for them. */
export function stillNeeds(r) {
  const o = []; const p = r.plate_now || r.plate;
  if (!r.registration) o.push(['Registration', href('vehicle', p, 'compliance')]); if (!r.insurance) o.push(['Insurance', href('vehicle', p, 'compliance')]);
  if (!r.held) o.push(['Price or lease', mayHold() ? href('record-car', null, null, { plate: p, do: 'holding' }) : null]); if (!r.given) o.push(['First handover', href('handover', 'new')]);
  return o;
}

/* What the app could not settle about a plate or a VIN (src/car_questions.js):
   each in one sentence, with the form that answers it under it. */
function questions(root, d, redraw) {
  if (!d.questions?.length) return;
  const P = panel(d.questions.length === 1 ? 'One question about a car' : `${d.questions.length} questions about cars`, 'The platforms and our list do not agree, and only a person can say which is right', 'car-questions'); root.append(P.panel);
  for (const x of d.questions) {
    const box = el('div'); box.dataset.q = x.kind; box.append(mustRead(esc(plainDays(x.text)), 'c-says')); P.body.append(box); const row = el('div', 'depactions'); box.append(row); const under = el('div');
    if (x.settle === 'plate' && mayPaper()) { const a = el('a', 'btn', 'Record a new plate'); a.href = href('add-car', 'plate', null, { plate: x.settle_plate }); row.append(a); }
    if ((x.settle === 'vin' || x.also === 'vin') && mayAdd()) {
      const b = el('button', 'btn', x.settle === 'vin' ? 'Type the VIN again' : 'It has no new plate'); b.type = 'button'; row.append(b);
      b.onclick = () => { if (under.firstChild) { under.innerHTML = ''; return; } let vin; const r = reasonForm(under, { title: `The VIN of ${x.plate}`, label: 'How you know', hint: 'The registration card, or the plate on the car itself.', save: 'Save the VIN', cancel: () => { under.innerHTML = ''; }, done: redraw, send: (y) => sendCost('/api/fleet/cars/vin', { ...y, id: x.added_id, vin: vin.value.trim() }) });
        const g = el('div', 'g-grid'); r.f.insertBefore(g, r.why.closest('.g-field, label, div')); vin = input(g, 'VIN on the card', { key: 'vin' }); vin.maxLength = 24; vin.autocomplete = 'off'; vin.spellcheck = false; whoField(r.who); vin.focus({ preventScroll: true }); };
    }
    box.append(under);
  }
}

export async function renderAddCar(root, param) {
  const tab = TABS.some((t) => t.id === param) ? param : 'one'; const g = await begin(root, '/api/fleet/cars', 'The cars'); if (!g) return; const { vHost, tilesHost, d } = g; const redraw = again(() => renderAddCar(root, param), root);
  const live = d.added.filter((r) => r.state !== 'taken back'); const need = live.filter((r) => stillNeeds(r).length); const waits = live.filter((r) => r.state === 'by hand');
  verdict(vHost, { claim: !live.length ? `${countOf(d.ours, 'car')} on the list. None of them was added by hand.` : need.length ? `${countOf(need.length, 'car')} added by hand still ${need.length === 1 ? 'needs' : 'need'} something: a paper, its price or a handover.` : `${countOf(live.length, 'car')} added by hand, and none of them lacks anything.` });
  glance(tilesHost, [{ key: 'a-ours', label: 'Cars on the list', value: d.ours, sub: 'with those added here' }, { key: 'a-hand', label: 'Added by hand', value: live.length, sub: waits.length ? `${waits.length} not on a platform yet` : live.length ? 'every one is on a platform now' : 'none so far' }, { key: 'a-need', label: 'Still need something', value: need.length, sub: need.length ? 'the list below says what' : 'nothing is missing' }]);
  root.append(tabBar(TABS, tab, (id) => href('add-car', id === 'one' ? null : id)));
  questions(root, d, redraw);
  if (tab === 'plate') return plate(root, d, redraw); if (tab === 'sheet') sheet(root, d, () => renderAddCar(root, param)); else one(root, d, redraw); list(root, d, redraw);
  pageFoot({ basis: 'A car added here is on every list of cars from its first day. When a platform reports the same VIN or plate, the two become one car by themselves.', colophon: [countOf(d.added.length, 'car'), 'Dubai time'] }, root); return undefined;
}

function one(root, d, redraw) {
  const P = panel('Add one car', 'Copy it from the registration card', 'add-car'); root.append(P.panel); if (!mayAdd()) { P.body.append(note('Your role can read this list and not add a car.', 'warn')); return; }
  const f = el('div', 'depform g-form'); P.body.append(f); const g = el('div', 'g-grid'); f.append(g);
  const plate2 = input(g, 'Plate', { key: 'plate', placeholder: 'A12345' }); const vin = input(g, 'VIN', { key: 'vin', hint: '17 letters and digits, from the registration card. A car is known by it when its plate changes.' }); vin.maxLength = 24; for (const x of [plate2, vin]) { x.autocomplete = 'off'; x.spellcheck = false; }
  const make = input(g, 'Make', { key: 'make', list: 'add-makes' }); const model = input(g, 'Model', { key: 'model', list: 'add-models' }); const year = input(g, 'Model year', { key: 'year', mode: 'numeric' }); const color = input(g, 'Color', { key: 'color', placeholder: 'Optional' });
  const opts = (id, l) => { const x = el('datalist'); x.id = id; x.innerHTML = [...new Set(l)].map((v) => `<option value="${esc(v)}"></option>`).join(''); g.append(x); return x; }; opts('add-makes', d.models.map((m) => m.make)); const ml = opts('add-models', d.models.map((m) => m.model));
  make.addEventListener('input', () => { const l = d.models.filter((m) => m.make.toLowerCase() === make.value.trim().toLowerCase()); ml.innerHTML = (l.length ? l : d.models).map((m) => `<option value="${esc(m.model)}"></option>`).join(''); });
  const fleet = select(g, 'Fleet', [{ code: '', label: 'Choose the fleet' }, ...d.fleets.map((x) => ({ code: x.id, label: x.name }))], { key: 'fleet_id', value: d.fleets.length === 1 ? d.fleets[0].id : '' }); const first = input(g, 'First day it is ours', { type: 'date', max: today(), key: 'first_day' }); const say = input(g, 'Note', { key: 'note', wide: true, placeholder: 'Optional' }); whoField(f);
  checkLine(f, { check: 'See what it will do', save: 'Add the car', missing: () => [plate2.value.trim() ? null : 'Type the plate.', vin.value.trim() ? null : 'Type the VIN.', make.value.trim() ? null : 'Type the make.', model.value.trim() ? null : 'Type the model.', digits(year.value) ? null : 'Type the model year.', fleet.value ? null : 'Choose the fleet.', first.value ? null : 'Choose the first day it is ours.'].filter(Boolean),
    ask: (m) => sendCost('/api/fleet/cars', { ...m, plate: plate2.value.trim(), vin: vin.value.trim(), make: make.value.trim(), model: model.value.trim(), year: year.value.trim(), color: color.value.trim() || null, fleet_id: fleet.value, first_day: first.value, note: say.value.trim() || null }),
    show: (box, o) => { box.append(heading('What saving this will do'), mustRead(esc(plainDays(o.sentence)), 'c-says')); if (o.checks?.length) box.append(checksList(o.checks)); }, done: redraw });
}

function sheet(root, d, back) {
  const P = panel('Load many cars at once', 'One row for each car. Nothing is saved until you have read what it will do', 'add-cars'); root.append(P.panel); if (!mayAdd()) { P.body.append(note('Your role can read this list and not add a car.', 'warn')); return; }
  P.body.append(mustRead(`<a class="btn" href="${EMPTY}" download="new-cars.csv">Download an empty list</a> It opens in Excel. The spreadsheet of all cars from Car file works too: a car we have stays as it is, and only new plates are added.`, 'c-says'));
  sheetLoader(P.body, { path: '/api/fleet/cars/sheet', columns: d.columns.map((c) => ({ ...c, note: String(c.note || '').replace(/^Only for a new car(: |\.$)/, '') || null })), save: (o) => `Add ${countOf(o.added.length, 'car')}`, back: 'Back to the list of cars', again: back,
    show: (box, o) => { leftOut(box, o.refused); if (!o.added.length) return; box.append(heading('New cars')); foldRows(box, tableFrom(o.added, [{ label: 'Row', key: 'row', num: true }, { label: 'Car', key: 'plate', render: (r) => `<b>${esc(r.plate)}</b><div class="dim">${esc(r.name)}</div>` }, { label: 'Fleet', key: 'fleet_name' }, { label: 'First day', key: 'first_day', render: (r) => esc(dayY(r.first_day)) }], { cards: true, cardLead: 'plate' }), { shown: 12, total: o.added.length, noun: 'car' }); } });
}

function plate(root, d, redraw) {
  const P = panel('A car got a new plate', 'The same car keeps its papers, its costs and its history', 'new-plate'); root.append(P.panel);
  if (!mayPaper()) P.body.append(note('Your role cannot record a new plate.', 'warn')); else plateForm(P.body, { title: '', pick: true, cars: d.plates, plate: asked().get('plate') || '', done: redraw });
  pageFoot({ basis: 'Do not add it as a new car: its bookings on the old plate would stand under another car.', colophon: [countOf(d.ours, 'car')] }, root);
}

function list(root, d, redraw) {
  const P = panel('Cars added by hand', d.added.length ? 'The newest first, with what each still needs' : null, 'added-cars'); root.append(P.panel); if (!d.added.length) { P.body.append(note('No car has been added by hand yet.')); return; }
  const t = tableFrom(d.added, [
    { label: 'Car', key: 'plate', render: (r) => `<a class="lnk" href="${esc(href('vehicle', r.plate_now || r.plate))}"><b>${esc(r.plate_now || r.plate)}</b></a><div class="dim" data-fx="keep">${esc([r.name, r.color].filter(Boolean).join(', '))}${r.plate_now && r.plate_now !== r.plate ? `, added as ${esc(r.plate)}` : ''}</div>` },
    { label: 'Fleet', key: 'fleet_name' }, { label: 'First day', key: 'first_day', render: (r) => `<span class="g-nw">${esc(dayY(r.first_day))}</span>` },
    { label: 'Where it stands', key: 'state', render: (r) => (r.state === 'taken back' ? `Taken back by ${esc(whoName(r.undone_by))}<div class="dim" data-fx="keep">${esc(r.undone_why)}</div>` : r.state === 'reported by a platform' ? `On a platform since ${esc(dayY(r.joined_on))}<div class="dim" data-fx="keep">${r.joined_how === 'vin' ? 'the same VIN' : 'the same plate'}: one car</div>` : `No platform has reported it yet<div class="dim" data-fx="keep">added by ${esc(whoName(r.entered_by))}, ${esc(dayY(r.entered_on))}</div>`) },
    { label: 'Still needs', key: 'needs', render: (r) => { if (r.state === 'taken back') return none('nothing'); const n = stillNeeds(r); return n.length ? `<span data-fx="keep">${n.map(([w, h]) => (h ? `<a class="lnk g-nw" href="${esc(h)}">${esc(w)}</a>` : `<span class="g-nw">${esc(w)}</span>`)).join(', ')}</span>` : none('nothing'); } },
    { label: 'Action', key: 'go', render: (r) => (r.state === 'by hand' && mayAdd() ? `<button type="button" class="btn g-act" data-do="back" data-id="${r.id}">Take it back</button>` : none('nothing to do')) }], { cards: true, cardLead: 'plate', sortable: true, sortId: 'added-cars' });
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = d.added.find((x) => String(x.id) === b.dataset.id); if (!r) return; openUnder(t, b, (h, cancel) => whoField(reasonForm(h, { title: `Take back ${r.plate}`, hint: 'Typed by mistake, or it never came. Refused when a paper, a bill, a visit or a handover hangs on it.', save: 'Take it back', send: (y) => sendCost('/api/fleet/cars/undo', { ...y, id: r.id }), done: redraw, cancel }).who)); });
  foldRows(P.body, t, { shown: 15, total: d.added.length, noun: 'car', key: 'added-cars' }); if (d.truncated) P.body.append(note('The newest 500 are shown.'));
}

/* ONE GARAGE VISIT, from the day a car goes in to the day its bill is right.
   ─────────────────────────────────────────────────────────────────────────
     #garage-visit/<id>           the visit
     #garage-visit/new[/<plate>]  opening one, with ?s=<key> when a suggestion
                                  on Off the road sent the reader here

   The approved mockup (2026-12-25) asks three things of this page: what is
   being done to the car, what it will cost, and did we pay for it before. So
   it opens with one sentence, the steps with the one obvious next button, and
   a warning when the same work was done within ninety days (ruling 14).

   RULES IT KEEPS
   · Every change is kept, never overwritten: a moved date is itself a
     finding, so "Expected back" says how many times it moved.
   · The cost is the sum of the work lines, never typed. An invoice is checked
     against them and the difference is said in words.
   · Nothing is deleted. A mistake is cancelled with who, when and why, and
     stays on the page.
   · What it cost is its own permission (class GAR). A reader without it sees
     the visit, and the true reason the money is not there.
   · An action a person may not take is not drawn (canDo); the server decides
     again whatever this page shows. */
import { el, esc, panel, note, loading, tableFrom, entity, money, countOf, dayStr, dtStr, plural,
  verdict, glance, glanceBand, statement, pageFoot, foldRows } from './ui.js';
import { href, personAddr, sendOnce, saidBy } from './data.js';
import { fleetLabel, unlessWithheld, canOpenView } from './access.js';
import { compress, cameraButton } from './deposit_core.js';
import { WORK_TYPES, WORK_TYPE, VISIT_KINDS, VISIT_STATES, VISIT_STATE, FAULTS, PAYERS, ATTACHMENT_KINDS, REPEAT_DAYS, labelOf } from './garage_model.js';
import { read, send, seesCosts, costsWhy, mayRecord, mayCost, recorder, whoField, saveLine, input, area, select, choice, field, digits,
  today, addDays, between, localBox, fromBox, seesNames, noName } from './garage_ui.js';
import { ageHtml, ageWords as ageOf, alertHtml, batteryHtml as teslaBattery, isOld as oldReading, rangeHtml, tyresHtml, warrantyHtml } from './tesla_bits.js';
import { dubaiDay } from './tz.js';

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
/* "for brakes", "for A/C and cooling": the label's own capitals are names. */
const forWork = (code) => { const l = WORK_TYPE[code]?.label || 'work not named'; return /^[A-Z][a-z]/.test(l) ? l[0].toLowerCase() + l.slice(1) : l; };
const workChoices = (kind, held = null) => WORK_TYPES.filter((w) => (!w.accidentOnly || kind === 'accident') && (!w.historyOnly || w.code === held));
export const isOpen = (v) => Boolean(VISIT_STATE[v?.state]?.open) && !v.voided && !v.back_at;

/* ── the money, added up here only to show it while it is typed ───────── */
export const vatOf = (parts, labour, rate = 0.05) => r2((Number(parts || 0) + Number(labour || 0)) * rate);
export function invoiceSays(i) {
  if (i.total_incl == null) return { tone: null, text: 'The printed total was not typed.' };
  if (i.lines_total == null) return { tone: 'bad', text: 'No work line is on this invoice yet.' };
  const d = r2(Number(i.total_incl) - Number(i.lines_total));
  if (Math.abs(d) < 0.005) return { tone: 'good', text: 'Matches the lines.' };
  return { tone: 'bad', text: `${money(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than the lines.` };
}

/* ── did we pay for this before? ────────────────────────────────────────
   THE ANSWER IS under_warranty, NEVER THE DAYS. The server leaves the days null
   for a promise that has ended, for one held by kilometres alone and for none
   at all (api/garage_sql.js garageWarranty). This read the days, so on real
   answers an ended warranty and one still held by kilometres both said "No
   warranty was written down for it" — the second of them a repair paid for
   that the garage owed (found 2026-12-25; the made-up garage sent 0 for ended,
   which hid it).
     undefined   the earlier visit's lines were not read yet
     true        a promise still stood: ask for it free
     false       every promise had run out
     null        none is written down, or it is by kilometres nobody wrote down
   `now`: said of today, on the form. A visit is said of the day the car came
   in, because by the time it is read the days have moved on. */
export function repeatSays(r, { now = false } = {}) {
  if (!r) return null;
  const left = r.warranty_left_days; const w = r.under_warranty; const days = left == null ? null : countOf(left, 'day');
  return { head: `The same work was done ${r.days_ago ? `${countOf(r.days_ago, 'day')} before` : 'the same day'}${r.garage ? `, at ${r.garage}` : ''}.`,
    then: w === undefined ? 'Look for its warranty before paying again.'
      : w === null ? 'Nothing here says it is still under warranty. Ask the garage before paying.'
      : !w ? (now ? 'Its warranty has ended.' : 'Its warranty had ended when the car came in.')
      : left === 0 ? `Its warranty ${now ? 'ends today' : 'ended the day the car came in'}. Ask them to do it free.`
      : now ? `${days ? `Its warranty has ${days} left` : 'It is still under warranty, by kilometers'}. Ask them to do it free.`
      : `It was still under warranty when the car came in${days ? `, with ${days} left` : ', by kilometers'}. Ask them to do it free.` };
}
/* What an earlier visit's own lines still promise on a day, by the server's
   rule: months count from the day the car came back, and a line that promises
   kilometres too cannot be said to stand until the car's are written down. */
export function promiseOf(d, workType, day) {
  if (!Array.isArray(d?.lines)) return {};
  const v = d.visit; const [y, m, dom] = dubaiDay(v.back_at || v.in_at).split('-').map(Number);
  const until = (months) => { /* the 31st plus a month is that month's last day */ const last = new Date(Date.UTC(y, m - 1 + months + 1, 0, 12)); last.setUTCDate(Math.min(dom, last.getUTCDate())); return Math.round((last.getTime() - Date.parse(`${day}T12:00:00Z`)) / 864e5); };
  const mine = d.lines.filter((l) => !l.voided && (!workType || l.work_type === workType) && (l.warranty_months || l.warranty_km));
  let left = null; let unknown = !mine.length;
  for (const l of mine) { const n = l.warranty_months ? until(Number(l.warranty_months)) : null;
    if (n != null && n < 0) continue;
    if (l.warranty_km) unknown = true; else left = Math.max(left ?? 0, n); }
  return { under_warranty: left != null ? true : unknown ? null : false, warranty_left_days: left };
}
const repeatBox = (r, id, o) => {
  const s = repeatSays(r, o); const b = el('div', 'g-warn'); b.dataset.warn = 'repeat'; b.dataset.fx = 'keep'; // a warning is never folded (focus.js)
  b.innerHTML = `<b>${esc(s.head)}</b><span data-fx="keep">${esc(s.then)}</span>${id ? ` <a class="lnk" href="${href('garage-visit', id)}">See that visit</a>` : ''}`;
  return b;
};

/* Tesla's visit as the form's first values. A finished one carries both times;
   the kind of work is left for a person, because Tesla describes it in words. */
export function teslaPrefill(s) {
  const work = (s.work || []).map((w) => w.description).filter(Boolean); const done = s.completed_at || null;
  return { tesla_visit_id: String(s.visit_id), kind: 'maintenance', in_at: s.at || done, back_at: done,
    reason: `Tesla\u2019s own visit${s.place ? ` at ${s.place}` : ''}${work.length ? `: ${work.slice(0, 4).join(', ')}` : ''}.`.slice(0, 600) };
}

/* ═══ OPENING A VISIT ═════════════════════════════════════════════════════ */
async function renderNew(root, plateIn) {
  root.innerHTML = '';
  const p = panel('Send a car to a garage', 'A car can have one open visit at a time.', 'garage-new'); root.append(p.panel);
  if (!mayRecord()) { p.body.append(note('Your role can read garage visits but not open one.', 'warn')); return { title: 'New garage visit' }; }
  loading(p.body);
  const asked_ = new URLSearchParams(location.hash.split('?')[1] || ''); const key = asked_.get('s'); const teslaId = asked_.get('tesla_visit_id'); const accId = asked_.get('accident');
  const [people, places, road, tesla, hit_] = await Promise.all([read('/api/garage/people').catch(() => null), read('/api/garage/garages').catch(() => null), key ? read('/api/garage/off-road').catch(() => null) : null,
    teslaId && plateIn ? read(`/api/tesla/car?plate=${encodeURIComponent(plateIn)}`).catch(() => null) : null,
    accId ? read(`/api/accidents/one?id=${encodeURIComponent(accId)}`).then((x) => x.accident).catch(() => null) : null]);
  if (!root.isConnected) return undefined;
  p.body.innerHTML = '';
  const sug = key ? (road?.suggestions || []).find((s) => s.key === key) || null : null;
  /* "Record this visit" on the car's page names Tesla's own visit. Off the road
     asks about the last ninety days only, so an older one has no question to be
     filled in from. The form then opened empty, dated now: saved as it stood it
     put the car in a garage today, tied to nothing, and Tesla's visit went on
     asking to be recorded. It is filled in from Tesla's visit itself. */
  const theirs = !sug && teslaId ? (tesla?.services || []).find((s) => String(s.visit_id) === teslaId) || null : null;
  /* From an accident (accidents.js): who drove, the fault, the report and the
     insurer are written there, so this form shows them and does not ask again.
     Two boxes for one answer is how the two came to differ. */
  const crash = hit_ && !hit_.voided ? hit_ : null;
  const pre = crash ? { kind: 'accident', plate: crash.plate, reason: crash.what_happened || '' } : sug?.action?.prefill || (theirs && !theirs.garage_visit_id ? teslaPrefill(theirs) : WORK_TYPE[asked_.get('w')] ? { work_type: asked_.get('w') } : {}); // `w`: "Book it" on Service due
  /* Kept in sight: the page folds a long line behind an "i", and where the
     first values came from is what a person has to check before saving. */
  const filled = (text) => { const x = note(text); x.dataset.fx = 'keep'; p.body.append(x); };
  if (crash) filled(`For the accident of ${dayStr(crash.on_day)}. The driver, the fault, the police report and the insurer are taken from it.`);
  else if (accId) p.body.append(note('That accident could not be read, so this visit will not be joined to it.', 'warn'));
  if (sug) filled(`Filled in from ${sug.source === 'Tracker' ? 'the tracker' : sug.source === 'Bookings' ? 'the bookings' : sug.source}: ${sug.title.replace(/\.$/, '')}. Check it, then save.`);
  else if (theirs?.garage_visit_id) p.body.append(Object.assign(note(''), { innerHTML: `This Tesla visit is already recorded. <a class="lnk" href="${href('garage-visit', theirs.garage_visit_id)}">Open it</a>` }));
  else if (theirs) filled(`Filled in from Tesla\u2019s own visit${theirs.place ? ` at ${theirs.place}` : ''}. Choose the main work, check the rest, then save.`);
  else if (teslaId) p.body.append(note('That Tesla visit could not be read here. Only the car is filled in, and saving will not tie the two together.', 'warn'));
  else if (key) p.body.append(note(plateIn ? 'That question has been answered already. Only the car is filled in.' : 'That question has been answered already.', 'warn'));

  const cars = people?.rows || []; const open = (places?.rows || []).filter((g) => !g.retired_at);
  const f = el('div', 'depform g-form g-grid'); p.body.append(f);
  const plate = input(f, 'Car', { value: plateIn || pre.plate || '', placeholder: 'Plate', list: 'g-cars', key: 'plate' });
  plate.autocomplete = 'off'; plate.spellcheck = false;
  const dl = el('datalist'); dl.id = 'g-cars'; dl.innerHTML = cars.map((c) => `<option value="${esc(c.plate)}">${esc([c.make, c.model].filter(Boolean).join(' '))}</option>`).join('');
  const about = el('div', 'depnote'); plate.after(dl, about);
  let kind; let work; const acc = el('div', 'g-acc');
  kind = choice(f, 'Maintenance or an accident', VISIT_KINDS, { value: pre.kind || 'maintenance', key: 'kind', onPick: () => { fillWork(); acc.hidden = kind.value !== 'accident'; look(); } });
  work = select(f, 'Main work', [], { key: 'work_type' });
  const fillWork = () => { const was = work.value || pre.work_type || ''; const list = workChoices(kind.value);
    work.innerHTML = `<option value="">Choose the work</option>${list.map((w) => `<option value="${w.code}">${esc(w.label)}</option>`).join('')}`; work.value = list.some((w) => w.code === was) ? was : ''; };
  fillWork();
  const garage = select(f, 'Garage', [{ code: '', label: 'Not decided yet' }, ...open.map((g) => ({ code: String(g.id), label: g.name }))], { value: pre.garage_id == null ? '' : String(pre.garage_id), key: 'garage_id' });
  if (!open.length) garage.after(el('div', 'depnote', `${places ? 'No garage is on the list yet.' : 'The list of garages could not be read.'} <a class="lnk" href="${href('garage', 'garages')}">Garages</a>`));
  const inAt = input(f, 'Came in', { type: 'datetime-local', value: localBox(pre.in_at || new Date()), max: localBox(), key: 'in_at' });
  const due = input(f, 'Expected back', { type: 'date', key: 'expected_back' });
  due.after(el('div', 'depnote', 'Leave empty if the garage has not said.'));
  /* Most cars are sent in and come back later. A visit written down after it
     ended (Tesla's own list finds them) carries both times at once. */
  const back = input(f, 'Back on the road at', { type: 'datetime-local', value: pre.back_at ? localBox(pre.back_at) : '', max: localBox(), key: 'back_at' }); back.parentElement.hidden = !pre.back_at;
  const isBack = el('button', 'btn g-add', 'It is already back'); isBack.type = 'button'; isBack.hidden = Boolean(pre.back_at); isBack.onclick = () => { isBack.hidden = true; back.parentElement.hidden = false; back.focus(); };
  due.parentElement.append(isBack);
  const reason = area(f, 'What is wrong', { value: pre.reason || '', placeholder: 'Optional', key: 'reason' });

  /* An accident only. Who was driving is picked from the drivers on file,
     never typed: a name cannot settle who somebody is (entry_form.js). */
  acc.hidden = kind.value !== 'accident'; f.append(acc);
  acc.append(el('p', 'g-formhead', 'The accident'));
  const fault = choice(acc, 'Whose fault', FAULTS, { value: pre.fault || null, key: 'fault' });
  const police = input(acc, 'Police report number', { key: 'police_report' });
  const insurer = input(acc, 'Insurer', { key: 'insurer' });
  const driver = await driverPick(acc, null);
  if (!root.isConnected) return undefined;
  if (crash) { acc.remove(); kind.wrap.hidden = true; }

  /* What is already known of this car: an open visit stops the form, and the
     same work within ninety days is said before anything is agreed. */
  const known = el('div', 'g-known'); f.append(known);
  let car = null; let asked = 0; const promised = new Map();
  function look() {
    known.innerHTML = '';
    if (!car) return;
    const now = car.now?.visit;
    if (now) known.append(Object.assign(el('div', 'g-warn'), { innerHTML: `<b>${esc(car.plate)} already has an open visit.</b> <a class="lnk" href="${href('garage-visit', now.id)}">Open it</a>` }));
    const ago = (v) => between(dubaiDay(v.back_at || v.in_at), today());
    if (work.value === 'excess') return; // a payment to an insurer, not work that can fail (garageRepeatsSql)
    const same = (car.visits || []).filter((v) => !v.voided && v.id !== now?.id && v.work_type === work.value && ago(v) >= 0 && ago(v) <= REPEAT_DAYS).sort((a, b) => ago(a) - ago(b))[0];
    if (!same) return;
    known.append(repeatBox({ days_ago: ago(same), garage: same.garage, ...promised.get(same.id) }, same.id, { now: true }));
    if (promised.has(same.id)) return;
    promised.set(same.id, {});
    read(`/api/garage/visit?id=${encodeURIComponent(same.id)}`).then((d) => { promised.set(same.id, promiseOf(d, same.work_type, today())); if (f.isConnected) look(); }).catch(() => {});
  }
  const learn = async () => {
    const v = plate.value.trim().toUpperCase(); const hit = cars.find((c) => String(c.plate).toUpperCase() === v); car = null; look();
    about.className = `depnote${v && cars.length && !hit ? ' bad' : ''}`;
    about.textContent = hit ? [[hit.make, hit.model].filter(Boolean).join(' '), hit.person ? `${hit.person} is responsible` : null].filter(Boolean).join(' · ') : v && cars.length ? 'No car of ours has this plate.' : '';
    if (!v || (cars.length && !hit)) return;
    asked += 1; const mine = asked;
    const c = await read(`/api/garage/car?plate=${encodeURIComponent(hit?.plate || v)}`).catch(() => null);
    if (mine === asked && f.isConnected) { car = c; look(); }
  };
  plate.oninput = learn; work.onchange = look; if (plate.value) learn();

  whoField(f);
  saveLine(f, { label: 'Open the visit', path: '/api/garage/visit',
    check: () => [
      !plate.value.trim() ? 'Choose the car.' : cars.length && !cars.some((c) => String(c.plate).toUpperCase() === plate.value.trim().toUpperCase()) ? 'Choose a car from the list.' : null,
      work.value ? null : 'Choose the main work.', fromBox(inAt.value) ? null : 'Say when it came in.',
      (due.value && inAt.value && due.value < inAt.value.slice(0, 10)) || (back.value && inAt.value && back.value < inAt.value) ? 'It cannot be back before it came in.' : null,
      kind.value === 'accident' && !crash && !fault.value ? 'Say whose fault it was, even "Not decided yet".' : null, driver.check()].filter(Boolean),
    body: () => ({ plate: cars.find((c) => String(c.plate).toUpperCase() === plate.value.trim().toUpperCase())?.plate || plate.value.trim().toUpperCase(), kind: kind.value, work_type: work.value, reason: reason.value.trim() || null,
      garage_id: garage.value ? Number(garage.value) : null, in_at: fromBox(inAt.value), expected_back: due.value || null, ...(back.value ? { back_at: fromBox(back.value) } : {}),
      ...(crash ? { accident_id: crash.id } : kind.value === 'accident' ? { driver_id: driver.id(), fault: fault.value, police_report: police.value.trim() || null, insurer: insurer.value.trim() || null } : {}),
      ...(sug ? { suggestion_key: sug.key } : {}), ...(pre.tesla_visit_id ? { tesla_visit_id: pre.tesla_visit_id } : {}) }),
    done: (out) => { location.hash = href('garage-visit', out.id); } });
  pageFoot({ basis: 'The car is listed as off the road from the day it came in.', colophon: ['Garage', 'Dubai time'] }, root);
  return { title: 'New garage visit' };
}

/* Who was driving, from the drivers on file: person_id is driver.id, the id
   garage_visit.driver_id holds. Without the list the field says why. */
export async function driverPick(form, current) {
  const list = await unlessWithheld(read('/api/driver-category'), null).catch(() => null);
  const rows = (list?.rows || []).filter((d) => d.person_id != null && d.name);
  if (!rows.length) { field(form, 'Who was driving', { hint: 'The list of drivers could not be read here. The visit can be saved without it.' }); return { id: () => current, check: () => null, touched: false }; }
  const twice = new Map(); rows.forEach((d) => twice.set(d.name, (twice.get(d.name) || 0) + 1));
  const words = (d) => (twice.get(d.name) > 1 ? `${d.name} (${d.person_id})` : d.name); const by = new Map(rows.map((d) => [words(d), d.person_id]));
  const i = input(form, 'Who was driving', { value: rows.filter((d) => String(d.person_id) === String(current)).map(words)[0] || '', placeholder: 'Type a name, or leave empty', list: 'g-drivers', key: 'driver_id' });
  i.autocomplete = 'off'; const dl = el('datalist'); dl.id = 'g-drivers'; dl.innerHTML = [...by.keys()].map((n) => `<option value="${esc(n)}"></option>`).join(''); i.after(dl);
  /* `box`, `add` and `set`: a form that fills the driver in by itself (accidents.js, filled.js). */
  const nameOf = (id) => [...by].find(([, x]) => String(x) === String(id))?.[0] || '';
  return { box: i, add: (id, name) => { if (!nameOf(id)) by.set(by.has(name) ? `${name} (${id})` : name, id); }, set: (id) => { i.value = id ? nameOf(id) : ''; }, id: () => by.get(i.value.trim()) ?? null, check: () => (i.value.trim() && !by.has(i.value.trim()) ? 'Choose the driver from the list, or leave it empty.' : null) };
}

/* ═══ THE VISIT ═══════════════════════════════════════════════════════════ */
const NEXT = {
  waiting: { to: 'repair', label: 'The repair has started' },
  repair: { to: 'ready', label: 'Ready to collect', or: { to: 'parts', label: 'Waiting for parts' } },
  parts: { to: 'repair', label: 'The parts arrived' },
  ready: { to: 'back', label: 'Back on the road' },
};
/* Each step with the day it began. "Waiting for parts" is drawn only when the
   car is or was there: four cars in five never see it. The last step is the
   bill's, and only a reader who may see costs is told about it. */
const oldestFirst = (evs) => [...(evs || [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
export function stepsOf(d) {
  const v = d.visit; const evs = oldestFirst(d.events);
  const began = {}; const first = evs.find((e) => e.what === 'opened')?.now; if (VISIT_STATE[first]) began[first] = v.in_at;
  for (const e of evs) if (e.what === 'state' && VISIT_STATE[e.now]) began[e.now] = e.at;
  if (!Object.keys(began).length) began[v.state] = v.in_at;
  if (v.state === 'back') began.back = v.back_at;
  /* A step the car went past without anybody recording it is left out: a tick
     beside it would say it happened. */
  const order = ['waiting', 'repair', 'parts', 'ready', 'back']; const at = order.indexOf(v.state);
  const out = order.filter((c) => began[c] || v.state === c || (at >= 0 && order.indexOf(c) > at && c !== 'parts')).map((c) => ({ code: c, label: VISIT_STATE[c].label,
    now: v.state === c && c !== 'back', done: v.state === c ? c === 'back' : Boolean(began[c]) && (at < 0 || order.indexOf(c) < at || c === 'parts'), at: began[c] || null }));
  if (v.state === 'written_off') out.push({ code: 'written_off', label: 'Written off', now: true, done: false, at: began.written_off || null });
  if (d.costs) {
    const live = (d.invoices || []).filter((i) => !i.voided); const says = live.map((i) => invoiceSays(i).tone);
    out.push({ code: 'bill', label: 'Bill matched', now: false, done: live.length > 0 && says.every((t) => t === 'good'), at: null, why: !live.length ? 'No invoice yet' : says.every((t) => t === 'good') ? null : 'The bill differs' });
  }
  return out;
}
export function visitSays(v) {
  const place = v.garage || 'a garage not decided yet'; const work = forWork(v.work_type);
  if (v.voided) return `This visit was cancelled on ${dayStr(v.voided.at)}: ${v.voided.reason}`;
  if (v.state === 'written_off') return `Written off after an accident. It went to ${place} on ${dayStr(v.in_at)}.`;
  if (v.state === 'back' || v.back_at) return `Back on the road since ${dayStr(v.back_at)}, ${v.days === 0 ? 'the same day it went in,' : `after ${v.days == null ? 'a time not known' : countOf(v.days, 'day')} at ${place}`} for ${work}.`;
  const due = !v.expected_back ? 'No date was given for its return.' : v.days_late > 0 ? `It is ${countOf(v.days_late, 'day')} late.` : `Expected back on ${dayStr(v.expected_back)}.`;
  return `At ${place} since ${dayStr(v.in_at)} for ${work}. ${due}`;
}

/* The booking that says the car is working again is when it was back (?at=). */
const backFrom = (v) => { const at = new URLSearchParams(location.hash.split('?')[1] || '').get('at'); const t = Date.parse(at || ''); return t >= Date.parse(v.in_at) && t <= Date.now() ? localBox(at) : null; };
/* A panel that opens a form under its own button, one at a time. */
export function opener(host, label, draw, { primary = false, key = null } = {}) {
  const b = el('button', `btn g-add${primary ? ' primary' : ''}`, esc(label)); b.type = 'button'; if (key) b.dataset.open = key;
  const under = el('div', 'g-under');
  b.onclick = () => { if (under.childElementCount) { under.innerHTML = ''; b.setAttribute('aria-expanded', 'false'); return; }
    host.querySelectorAll('.g-under').forEach((u) => { u.innerHTML = ''; }); host.querySelectorAll('[aria-expanded]').forEach((x) => x.setAttribute('aria-expanded', 'false')); b.setAttribute('aria-expanded', 'true');
    const f = el('div', 'depform g-form'); under.append(f); draw(f, () => { under.innerHTML = ''; b.setAttribute('aria-expanded', 'false'); }); f.querySelector('input,select,textarea,button')?.focus({ preventScroll: true }); };
  return { b, under };
}
/* Cancel a line, an invoice or the visit: a reason, always. */
const cancelForm = (path, id, label, { redraw }) => (f, shut) => {
  const why = input(f, 'Why it is cancelled', { key: 'reason' }); whoField(f);
  saveLine(f, { label, path, cancel: shut, done: redraw, check: () => (why.value.trim().length < 3 ? ['Write why.'] : []), body: () => ({ id, reason: why.value.trim() }) });
};

function stepsPanel(root, d, redraw) {
  const v = d.visit; const p = panel('The visit', null, 'garage-steps'); root.append(p.panel);
  const ol = el('ol', 'g-steps');
  for (const s of stepsOf(d)) {
    const li = el('li', s.now ? 'now' : s.done ? 'done' : 'todo'); li.dataset.step = s.code; if (s.now) li.setAttribute('aria-current', 'step');
    li.innerHTML = `<b><span aria-hidden="true">${s.now ? '●' : s.done ? '✓' : '○'}</span> ${esc(s.label)}</b><span class="dim">${esc(s.at ? dtStr(s.at) : s.why || (s.done ? 'done' : s.now ? 'now' : 'not yet'))}</span>`;
    ol.append(li);
  }
  p.body.append(ol);
  if (v.voided || !mayRecord()) return;
  const bar = el('div', 'g-next'); const unders = el('div', 'g-next-under'); p.body.append(bar, unders);
  const step = (n, primary) => {
    /* Back on the road asks for the time and the kilometres. Any other step
       is one press, once the page knows who is pressing. */
    const draw = (f, shut) => {
      const back = n.to === 'back'; let at; let km;
      if (back) {
        at = input(f, 'Back on the road at', { type: 'datetime-local', value: backFrom(v) || localBox(), min: localBox(v.in_at), max: localBox(), key: 'back_at' });
        km = input(f, 'Kilometers now', { mode: 'numeric', placeholder: 'Optional', key: 'km_out' });
      }
      whoField(f);
      saveLine(f, { label: n.label, path: '/api/garage/visit/update', cancel: shut, done: redraw,
        check: () => [back && !fromBox(at.value) ? 'Say when it was back.' : null, back && km.value.trim() && digits(km.value) == null ? 'Kilometers are digits only.' : null].filter(Boolean),
        body: () => ({ id: v.id, state: n.to, ...(back ? { back_at: fromBox(at.value), ...(km.value.trim() ? { km_out: digits(km.value) } : {}) } : {}) }) });
    };
    const o = opener(p.body, n.label, draw, { primary, key: `step-${n.to}` }); const slow = o.b.onclick;
    o.b.onclick = async () => {
      if (n.to === 'back' || !recorder()) { slow(); return; }
      o.b.disabled = true; const out = await send('/api/garage/visit/update', { id: v.id, state: n.to, by: recorder() });
      if (!o.b.isConnected) return; o.b.disabled = false;
      if (out.error) { o.under.innerHTML = ''; o.under.append(note(out.error, 'err')); } else redraw();
    };
    bar.append(o.b); unders.append(o.under);
    return o;
  };
  const n = isOpen(v) ? NEXT[v.state] : null;
  if (n) {
    const main = step(n, true); if (n.or) step(n.or, false);
    /* "It is back" on Off the road (?do=back): the form opens at once. The car
       can be back from any step, so it opens wherever the visit stands. */
    if (new URLSearchParams(location.hash.split('?')[1] || '').get('do') === 'back') (n.to === 'back' ? main : step(NEXT.ready, false)).b.click();
    const mv = opener(p.body, v.expected_back ? 'Move the date' : 'Give a date', (f, shut) => {
      const day = input(f, 'Expected back', { type: 'date', value: v.expected_back && v.expected_back > today() ? v.expected_back : addDays(today(), 1), min: dubaiDay(v.in_at), key: 'expected_back' });
      const why = input(f, 'Why it moved', { placeholder: 'Optional', key: 'note' }); whoField(f);
      saveLine(f, { label: 'Save the date', path: '/api/garage/visit/update', cancel: shut, done: redraw, check: () => (day.value ? [] : ['Choose the day.']), body: () => ({ id: v.id, expected_back: day.value, ...(why.value.trim() ? { note: why.value.trim() } : {}) }) });
    }, { key: 'due' });
    bar.append(mv.b); unders.append(mv.under);
  }
  const other = opener(p.body, isOpen(v) ? 'Another step' : 'Correct the step', (f, shut) => {
    const to = select(f, 'The visit is now', VISIT_STATES.filter((s) => s.code !== v.state && (s.code !== 'written_off' || v.kind === 'accident')), { key: 'state' });
    const at = input(f, 'Back on the road at', { type: 'datetime-local', value: localBox(), min: localBox(v.in_at), max: localBox(), key: 'back_at' });
    const sync = () => { at.parentElement.hidden = to.value !== 'back'; }; to.onchange = sync; sync();
    const why = input(f, 'Why', { placeholder: 'Optional', key: 'note' }); whoField(f);
    saveLine(f, { label: 'Save the step', path: '/api/garage/visit/update', cancel: shut, done: redraw, check: () => (to.value === 'back' && !fromBox(at.value) ? ['Say when it was back.'] : []),
      body: () => ({ id: v.id, state: to.value, ...(to.value === 'back' ? { back_at: fromBox(at.value) } : {}), ...(why.value.trim() ? { note: why.value.trim() } : {}) }) });
  }, { key: 'other' });
  bar.append(other.b); unders.append(other.under);
}

/* ── the work and the bill ────────────────────────────────────────────── */
function moneyPanels(root, d, redraw) {
  const v = d.visit; const p = panel('The work, line by line', null, 'garage-lines'); root.append(p.panel);
  const live = (d.lines || []).filter((l) => !l.voided); const gone = (d.lines || []).filter((l) => l.voided); const invs = (d.invoices || []).filter((i) => !i.voided);
  const held = live.filter((l) => l.waits); const sum = (k) => r2(live.filter((l) => !l.waits).reduce((s, l) => s + Number(l[k] || 0), 0));
  const line = (l) => `${esc(l.description || labelOf(WORK_TYPES, l.work_type) || 'Work')}${l.description ? `<div class="dim">${esc(labelOf(WORK_TYPES, l.work_type) || '')}</div>` : ''}`;
  const may = mayCost() && !v.voided;
  const promise = (l) => esc([l.warranty_months ? countOf(l.warranty_months, 'month') : null, l.warranty_km ? `${Number(l.warranty_km).toLocaleString('en-US')} km` : null].filter(Boolean).join(' or ') || 'none written down');
  /* What was done and its warranty are the car's; what it cost is not for
     every role, and the page says so. */
  if (!d.costs) {
    if (live.length) p.body.append(tableFrom(live, [{ label: 'Work', key: 'description', render: line }, { label: 'Quantity', key: 'quantity', num: true, render: (l) => esc(String(Number(l.quantity ?? 1))) }, { label: 'Warranty', key: 'warranty_months', render: promise }], { cards: true, cardLead: 'description' }));
    const n = note(`${live.length ? '' : 'No work line has been entered yet. '}${costsWhy()}`); n.dataset.fx = 'keep'; p.body.append(n); return;
  }
  if (!live.length) p.body.append(note('No work line has been entered yet, so the cost is not known.'));
  /* A bill above the limit waits for a second person (api/garage_second.js). */
  if (held.length) { const n = note('', 'warn'); n.dataset.fx = 'keep'; n.dataset.waits = '1'; n.innerHTML = `${esc(money(held.reduce((s, l) => s + Number(l.total || 0), 0)))} waits for a second person. It is not in the car\u2019s cost until then.${canOpenView('record-cost') ? ` <a class="lnk" href="${href('record-cost')}">See what waits</a>` : ''}`; p.body.append(n); }
  if (live.length) {
    const t = tableFrom(live, [
      { label: 'Work', key: 'description', render: line },
      { label: 'Quantity', key: 'quantity', num: true, render: (l) => esc(String(Number(l.quantity ?? 1))) },
      { label: 'Parts', key: 'parts', num: true, render: (l) => esc(money(l.parts)) },
      { label: 'Labour', key: 'labour', num: true, render: (l) => esc(money(l.labour)) },
      { label: 'VAT', key: 'vat', num: true, render: (l) => esc(money(l.vat)) },
      { label: 'Total', key: 'total', num: true, render: (l) => `${esc(money(l.total))}${l.waits ? '<div class="g-bad">waits</div>' : ''}` },
      { label: 'Warranty', key: 'warranty_months', render: promise },
      { label: 'Invoice', key: 'invoice_number', render: (l) => esc(l.from_shelf ? 'from our shelf' : l.invoice_number || 'not billed yet') },
      ...(may ? [{ label: 'Action', render: (l) => `<button type="button" class="btn g-act" data-cancel="${esc(String(l.id))}">${l.from_shelf ? 'Put back' : 'Cancel the line'}</button>` }] : []),
    ], { cards: true, cardLead: 'description', foot: { label: held.length ? 'Total with VAT, without what waits' : 'Total with VAT', parts: esc(money(sum('parts'))), labour: esc(money(sum('labour'))), vat: esc(money(sum('vat'))), total: esc(money(sum('total'))) } });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('[data-cancel]'); if (!b) return; const tr = b.closest('tr'); const had = tr.nextElementSibling?.classList.contains('g-formrow'); t.querySelectorAll('.g-formrow').forEach((x) => x.remove()); if (had) return;
      const fr = el('tr', 'g-formrow'); const td = el('td'); td.colSpan = tr.children.length; const f = el('div', 'depform g-form'); td.append(f); fr.append(td); tr.after(fr); cancelForm('/api/garage/line/void', Number(b.dataset.cancel), 'Cancel the line', { redraw })(f, () => fr.remove()); });
    p.body.append(t);
  }
  if (gone.length) p.body.append(cancelled(gone.map((l) => [`${l.description || labelOf(WORK_TYPES, l.work_type)}, ${money(l.total)}`, l.voided]), 'line'));
  if (may) {
    const add = opener(p.body, 'Add a work line', (f, shut) => {
      f.classList.add('g-grid');
      const what = input(f, 'What was done', { placeholder: 'Front brake pads', key: 'description', wide: true });
      const type = select(f, 'Kind of work', workChoices(v.kind), { value: v.work_type, key: 'work_type' });
      const qty = input(f, 'Quantity', { value: '1', mode: 'decimal', key: 'quantity' });
      const parts = input(f, 'Parts, before VAT (AED)', { mode: 'decimal', placeholder: '0.00', key: 'parts' });
      const labour = input(f, 'Labour, before VAT (AED)', { mode: 'decimal', placeholder: '0.00', key: 'labour' });
      const vat = input(f, 'VAT (AED)', { mode: 'decimal', placeholder: '0.00', key: 'vat' });
      const says = el('div', 'depnote', 'Filled in as 5% of parts and labour.'); vat.after(says);
      const inv = invs.length ? select(f, 'Invoice', [{ code: '', label: 'Not billed yet' }, ...invs.map((i) => ({ code: String(i.id), label: i.number }))], { key: 'invoice_id' }) : null;
      const months = input(f, 'Warranty, months', { mode: 'numeric', placeholder: 'Optional', key: 'warranty_months' }); const km = input(f, 'Warranty, kilometers', { mode: 'numeric', placeholder: 'Optional', key: 'warranty_km' });
      const total = el('p', 'g-total'); f.append(total);
      /* 5% until a person types another figure; clearing it brings 5% back. */
      let own = false; const amount = (i) => (i.value.trim() ? digits(i.value) : 0);
      const add5 = () => { const a = amount(parts); const b = amount(labour); if (!own) vat.value = a != null && b != null && a + b > 0 ? vatOf(a, b).toFixed(2) : '';
        const c = amount(vat); total.textContent = a == null || b == null || c == null ? 'Digits, and at most two decimals.' : `Total with VAT ${money(r2(a + b + c))}`; };
      parts.oninput = add5; labour.oninput = add5; vat.oninput = () => { own = vat.value.trim() !== ''; says.textContent = own ? 'Typed by you.' : 'Filled in as 5% of parts and labour.'; add5(); }; add5();
      whoField(f);
      saveLine(f, { label: 'Save the line', path: '/api/garage/line', cancel: shut, done: redraw,
        check: () => [what.value.trim() ? null : 'Say what was done.', [parts, labour, vat].some((i) => amount(i) == null) ? 'Amounts are digits, with at most two decimals.' : !parts.value.trim() && !labour.value.trim() ? 'Give the parts, the labour, or both. Type 0 if it was free.' : null,
          digits(qty.value) > 0 ? null : 'Give the quantity.', [months, km].some((i) => i.value.trim() && !/^\d+$/.test(i.value.trim())) ? 'A warranty is whole months or kilometers.' : null].filter(Boolean),
        body: () => ({ visit_id: v.id, work_type: type.value, description: what.value.trim(), quantity: digits(qty.value), parts: amount(parts), labour: amount(labour), vat: amount(vat),
          warranty_months: months.value.trim() ? Number(months.value) : null, warranty_km: km.value.trim() ? Number(km.value) : null, invoice_id: inv?.value ? Number(inv.value) : null }) });
    }, { key: 'line' });
    p.body.append(add.b, add.under);
  }

  const b = panel('Invoices', 'Each is checked against its own work lines.', 'garage-invoices'); root.append(b.panel);
  if (!invs.length) b.body.append(note('No invoice has been entered yet.'));
  for (const i of invs) {
    const s = invoiceSays(i); const box = el('div', 'g-inv'); box.dataset.invoice = i.number;
    box.append(statement([
      { label: `Invoice ${i.number}, as printed`, ...(i.total_incl == null ? { na: 'The printed total was not typed.' } : { value: money(i.total_incl) }), note: [i.garage, i.invoice_date ? dayStr(i.invoice_date) : null].filter(Boolean).join(', ') },
      { label: 'Its work lines, with VAT', ...(i.lines_total == null ? { na: 'No work line is on this invoice yet.' } : { value: money(i.lines_total) }) },
      i.total_incl != null && i.lines_total != null ? { label: 'Difference', value: money(r2(i.total_incl - i.lines_total)), kind: 'total' } : null]));
    box.append(el('p', s.tone === 'bad' ? 'g-bad' : s.tone === 'good' ? 'g-good' : 'dim', esc(s.text)));
    if (may) { const c = opener(b.body, 'Cancel the invoice', cancelForm('/api/garage/invoice/void', i.id, 'Cancel the invoice', { redraw }), { key: `void-${i.id}` }); box.append(c.b, c.under); }
    b.body.append(box);
  }
  const dead = (d.invoices || []).filter((i) => i.voided); if (dead.length) b.body.append(cancelled(dead.map((i) => [`Invoice ${i.number}`, i.voided]), 'invoice'));
  if (may && !v.garage_id) b.body.append(note('Name the garage first: an invoice belongs to a garage.'));
  else if (may) {
    const add = opener(b.body, 'Add an invoice', (f, shut) => {
      const no = input(f, 'Invoice number', { key: 'number' }); const day = input(f, 'Date on it', { type: 'date', value: today(), max: today(), key: 'invoice_date' });
      const tot = input(f, 'Printed total, with VAT (AED)', { mode: 'decimal', placeholder: '0.00', key: 'total_incl' }); whoField(f);
      saveLine(f, { label: 'Save the invoice', path: '/api/garage/invoice', cancel: shut, done: redraw, check: () => [no.value.trim() ? null : 'Give the invoice number.', tot.value.trim() && digits(tot.value) == null ? 'The total is digits, with at most two decimals.' : null].filter(Boolean),
        body: () => ({ visit_id: v.id, number: no.value.trim(), invoice_date: day.value || null, total_incl: tot.value.trim() ? digits(tot.value) : null }) });
    }, { key: 'invoice' });
    b.body.append(add.b, add.under);
  }
}
const cancelled = (list, noun) => {
  const x = el('details', 'g-more'); x.innerHTML = `<summary>${esc(`${list.length} cancelled ${plural(list.length, noun)}`)}</summary><ul>${list.map(([w, by]) => `<li>${esc(w)}: ${esc(by.reason || 'no reason kept')} <span class="dim">${esc(by.by || '')}, ${esc(dtStr(by.at))}</span></li>`).join('')}</ul>`;
  return x;
};

/* ── photos and PDFs ──────────────────────────────────────────────────── */
const MAX_FILE = 5 * 1024 * 1024;
/* One photo or PDF: the same form for a visit and for an accident
   (accidents.js), so a paper is sent, checked and refused in one way. */
export function fileForm(f, shut, { kinds, address, done }) {
  const kind = choice(f, 'What it is', kinds, { key: 'kind' }); const pick = input(f, 'The file', { type: 'file', value: null, key: 'file' }); pick.accept = 'image/*,application/pdf'; pick.classList.add('depfile');
  const says = el('div', 'depnote'); pick.after(says); cameraButton(pick); let ready = null;
  pick.onchange = async () => {
    ready = null; const file = pick.files?.[0]; says.className = 'depnote'; says.textContent = file ? 'Reading the file' : ''; if (!file) return;
    if (file.type === 'application/pdf') { if (file.size > MAX_FILE) { says.className = 'depnote bad'; says.textContent = 'This PDF is over 5 MB. Send a smaller one.'; return; } ready = { blob: file, name: file.name }; says.textContent = 'Ready to send.'; return; }
    const out = await compress(file); if (!f.isConnected) return;
    if (out.error) { says.className = 'depnote bad'; says.textContent = `${out.error}.`; return; } ready = { blob: out.blob, name: file.name.replace(/\.\w+$/, '.jpg') }; says.textContent = 'Ready to send.';
  };
  whoField(f); const bar = el('div', 'depactions'); const go = el('button', 'btn primary', 'Add the file'); go.type = 'button'; const no = el('button', 'btn', 'Cancel'); no.type = 'button'; no.onclick = shut; const err = el('div', 'depverdict'); err.setAttribute('role', 'status'); bar.append(go, no); f.append(err, bar);
  go.onclick = async () => {
    err.innerHTML = ''; const miss = [kind.value ? null : 'Say what it is.', ready ? null : 'Choose a photo or a PDF.', recorder() ? null : 'Say who is recording this.'].filter(Boolean); if (miss.length) { err.append(note(miss.join(' '), 'warn')); return; }
    go.disabled = true; const to = address({ kind: kind.value, name: ready.name || '', by: recorder() });
    let lost = null;
    const r = await sendOnce(to, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': ready.blob.type }, body: ready.blob }).catch((e) => { lost = e.message; return null; }); const j = r ? await r.json().catch(() => ({})) : {};
    if (!f.isConnected) return; go.disabled = false;
    if (!r?.ok) { err.append(note(lost || saidBy(j, r?.status), 'err')); return; } done();
  };
}
function filesPanel(root, d, redraw) {
  const v = d.visit; const p = panel('Photos and papers', null, 'garage-files'); root.append(p.panel);
  /* An invoice is a cost and a police report names people; the server keeps
     each for the roles that may read it (api/garage_routes.js FILE_CLASS). */
  const kept = (a) => (a.kind === 'invoice' && !d.costs) || (a.kind === 'police_report' && !seesNames());
  const list = (d.attachments || []).filter((a) => !kept(a)); const hid = (d.attachments || []).length - list.length;
  if (list.length) {
    const g = el('div', 'g-files');
    for (const a of list) {
      const url = `/api/garage/attachment?visit=${encodeURIComponent(v.id)}&sha256=${encodeURIComponent(a.sha256)}`; const name = a.name || labelOf(ATTACHMENT_KINDS, a.kind) || 'File';
      const c = el(a.gone ? 'div' : 'a', 'g-file'); if (!a.gone) { c.href = url; c.target = '_blank'; c.rel = 'noopener'; }
      const pic = !a.gone && /^image\//.test(a.content_type || '') ? `<img src="${esc(url)}" alt="${esc(name)}" loading="lazy">` : `<span class="g-pdf">${a.gone ? 'No longer kept' : 'PDF'}</span>`;
      c.innerHTML = `${pic}<b>${esc(name)}</b><span class="dim">${esc([labelOf(ATTACHMENT_KINDS, a.kind), dayStr(a.added_at)].filter(Boolean).join(', '))}</span>${a.gone ? '<span class="dim">Files are kept for five years.</span>' : ''}`;
      /* The server may keep a file from this reader: say so, never a broken
         picture. */
      const img = c.querySelector('img'); if (img) img.onerror = () => img.replaceWith(el('span', 'g-pdf', 'Not shown here'));
      g.append(c);
    }
    p.body.append(g);
  } else if (!hid) p.body.append(note('No photo or paper has been added yet.'));
  if (hid) p.body.append(note(`${countOf(hid, 'file')} not shown to your role: an invoice or a police report.`));
  if (!mayRecord() || v.voided) return;
  const add = opener(p.body, 'Add a photo or PDF', (f, shut) => fileForm(f, shut, { kinds: ATTACHMENT_KINDS, address: (q) => `/api/garage/attachment?${new URLSearchParams({ visit: v.id, ...q })}`, done: redraw }), { key: 'file' });
  p.body.append(add.b, add.under);
}

/* ── the facts, and correcting them ───────────────────────────────────── */
export const kv = (rows) => {
  const g = el('div', 'kv'); g.innerHTML = rows.filter(Boolean).map(([k, h]) => `<div class="kv-k">${esc(k)}</div><div class="kv-v">${h}</div>`).join('');
  /* Facts, not prose: a Tesla warning of sixteen words was folded away under
     "1 note" and left "Last warning" with nothing beside it (focus.js). */
  g.querySelectorAll('.kv-v, .kv-v *').forEach((n) => { n.dataset.fx = 'keep'; }); return g; };
const or = (v, none) => (v == null || v === '' ? `<span class="g-none">${esc(none)}</span>` : esc(v));
const kmHtml = (km, from) => (km == null ? '<span class="g-none">not written down</span>' : `${esc(Number(km).toLocaleString('en-US'))} km <span class="dim">${from === 'tracker' ? 'from the tracker' : 'typed'}</span>`);
function factsPanel(root, d, garages, redraw) {
  const v = d.visit; const p = panel(v.kind === 'accident' ? 'The accident and the car' : 'About this visit', null, 'garage-facts'); root.append(p.panel);
  p.body.append(kv([
    ['Car', `${entity('vehicle', v.plate, v.plate)} <span class="dim">${esc([v.make, v.model].filter(Boolean).join(' '))}${v.fleet_id ? `, ${esc(fleetLabel(v.fleet_id))}` : ''}</span>`],
    v.history ? ['Where this comes from', `An old record, loaded from ${esc(v.history.ref?.startsWith('log row') ? 'the team\u2019s log' : 'the old invoices')} <span class="dim">${esc([v.history.ref, v.history.undated ? 'the paper has no date, so the day is a stand-in' : null].filter(Boolean).join(', '))}</span>`] : null,
    v.history?.log_ref ? ['In the team\u2019s log', `${v.history.log_amount == null ? (d.costs ? 'no amount written' : 'yes') : `${esc(money(v.history.log_amount))} approved`} <span class="dim">${esc(v.history.log_ref)}. Not counted as a cost</span>`] : null,
    ['Kind', esc(labelOf(VISIT_KINDS, v.kind) || '')], ['Main work', esc(labelOf(WORK_TYPES, v.work_type) || '')], ['What is wrong', or(v.reason, 'nothing written')],
    ['Garage', or(v.garage, 'not decided yet')], ['Responsible', or(v.responsible, noName('nobody named for this car'))],
    ...(v.accident_id ? [['The accident', `<a class="ent" href="${href('accident', v.accident_id)}">Open the accident</a> <span class="dim">the driver, the report and the claim are written there</span>`]] : []),
    ...(v.kind === 'accident' ? [['Driver', v.driver ? entity('driver', v.driver_id == null ? null : personAddr(v.driver_id), v.driver) : or(null, noName('not said'))], ['Fault', or(labelOf(FAULTS, v.fault), 'not said')],
      ['Police report', or(v.police_report, 'no number yet')], ['Insurer', or(v.insurer, 'not named')], ['Surveyed', or(v.surveyed_on && dayStr(v.surveyed_on), 'not yet')], ['Approved', or(v.approved_on && dayStr(v.approved_on), 'not yet')]] : []),
    ['Kilometers in', kmHtml(v.km_in, v.km_in_from)], v.back_at || v.km_out != null ? ['Kilometers out', kmHtml(v.km_out, v.km_out_from)] : null,
    d.costs ? ['Who pays', or(labelOf(PAYERS, v.who_pays), 'not said')] : null]));
  if (!mayRecord() || v.voided) return;
  const ed = opener(p.body, 'Correct the details', async (f, shut) => {
    f.classList.add('g-grid'); const was = {}; const got = {}; const put = (k, i, get = (x) => x.value.trim() || null, from = v[k] ?? null) => { got[k] = () => get(i); was[k] = from; return i; };
    const known = garages.some((g) => g.id === v.garage_id);
    put('garage_id', select(f, 'Garage', [{ code: '', label: 'Not decided yet' }, ...garages.filter((g) => !g.retired_at || g.id === v.garage_id).map((g) => ({ code: String(g.id), label: g.name })), ...(v.garage_id && !known ? [{ code: String(v.garage_id), label: v.garage || 'This garage' }] : [])], { value: v.garage_id ?? '', key: 'garage_id' }), (x) => (x.value ? Number(x.value) : null));
    put('work_type', select(f, 'Main work', workChoices(v.kind, v.work_type), { value: v.work_type, key: 'work_type' }), (x) => x.value);
    put('reason', area(f, 'What is wrong', { value: v.reason, key: 'reason' })); const km = put('km_in', input(f, 'Kilometers in', { value: v.km_in ?? '', mode: 'numeric', key: 'km_in' }), (x) => (x.value.trim() ? digits(x.value) : null), v.km_in == null ? null : Number(v.km_in));
    /* A finished visit: when it was back decides the days off the road, and the
       kilometres are often read off the car afterwards. Neither could be put
       right without opening the visit again, though the server takes both. */
    let back = null; let out = null;
    if (v.state === 'back' && v.back_at) {
      const box = localBox(v.back_at);
      back = put('back_at', input(f, 'Back on the road at', { type: 'datetime-local', value: box, min: localBox(v.in_at), max: localBox(), key: 'back_at' }), (x) => fromBox(x.value), fromBox(box));
      out = put('km_out', input(f, 'Kilometers out', { value: v.km_out ?? '', mode: 'numeric', key: 'km_out' }), (x) => (x.value.trim() ? digits(x.value) : null), v.km_out == null ? null : Number(v.km_out));
    }
    if (d.costs) put('who_pays', select(f, 'Who pays', [{ code: '', label: 'Not said yet' }, ...PAYERS], { value: v.who_pays, key: 'who_pays' }), (x) => x.value || null);
    let drv = { check: () => null };
    if (v.accident_id) f.append(note('The driver, the fault, the police report and the insurer are changed on the accident.'));
    if (v.kind === 'accident') {
      if (!v.accident_id) { put('fault', select(f, 'Fault', FAULTS, { value: v.fault, key: 'fault' }), (x) => x.value); put('police_report', input(f, 'Police report number', { value: v.police_report, key: 'police_report' })); put('insurer', input(f, 'Insurer', { value: v.insurer, key: 'insurer' })); }
      put('surveyed_on', input(f, 'Surveyed on', { type: 'date', value: v.surveyed_on, key: 'surveyed_on' })); put('approved_on', input(f, 'Approved on', { type: 'date', value: v.approved_on, key: 'approved_on' }));
      if (!v.accident_id) drv = await driverPick(f, v.driver_id); if (!f.isConnected) return; if (!v.accident_id && drv.touched !== false) { got.driver_id = drv.id; was.driver_id = v.driver_id ?? null; }
    }
    const changes = () => Object.fromEntries(Object.keys(got).map((k) => [k, got[k]()]).filter(([k, x]) => String(x ?? '') !== String(was[k] ?? '')));
    whoField(f);
    saveLine(f, { label: 'Save the changes', path: '/api/garage/visit/update', cancel: shut, done: redraw, check: () => [[km, out].some((x) => x && x.value.trim() && digits(x.value) == null) ? 'Kilometers are digits only.' : null, back && !fromBox(back.value) ? 'Say when it was back.' : null, drv.check(), Object.keys(changes()).length ? null : 'Nothing was changed.'].filter(Boolean), body: () => ({ id: v.id, ...changes() }) });
  }, { key: 'edit' });
  const vd = opener(p.body, 'This visit was a mistake', cancelForm('/api/garage/visit/void', v.id, 'Cancel the visit', { redraw }), { key: 'void' });
  const bar = el('div', 'g-next'); bar.append(ed.b, vd.b);
  if (v.kind === 'accident' && !v.accident_id) bar.append(Object.assign(el('a', 'btn', 'Record the accident'), { href: href('accident', 'new', v.plate, { visit: v.id }) }));
  p.body.append(bar, ed.under, vd.under);
}

/* ── what Tesla says ──────────────────────────────────────────────────────
   The car's own reading in the words of Tesla health and the car's own page
   (tesla_bits.js), so one reading is never worded two ways. It was headed "What
   Tesla says now" and worded here a second time, and a reading six days old
   said "charging" under that heading. Only while the car is in the garage: a
   finished visit is about a day long past, and the car's page has its reading. */
function teslaPanel(root, t) {
  const p = panel('What the car says', null, 'garage-tesla'); root.append(p.panel);
  if (!t.read_at) { p.body.append(note('This Tesla has never answered, so there is nothing to show.')); return; }
  if (oldReading(t)) p.body.append(note(`This reading is ${ageOf(t.age_h) || 'over a day'} old. The car may be different now.`, 'warn'));
  p.body.append(kv([
    ['Reading', ageHtml(t)],
    ['At Tesla for service', t.in_service ? `yes${t.in_service_since ? ` <span class="dim">since ${esc(dayStr(t.in_service_since))}</span>` : ''}` : 'no'],
    ['Battery', teslaBattery(t)], ['Range', rangeHtml(t)], ['Tyres, bar', tyresHtml(t)], ['Last warning', alertHtml(t)], ['Warranty', warrantyHtml(t)]]));
  p.body.append(el('p', 'g-links', t.plate ? `<a class="lnk" href="${href('vehicle', t.plate, 'garage')}">Everything on this car</a>` : ''));
}

/* ── the changes, in words ────────────────────────────────────────────── */
const FIELD = { garage_id: 'Garage', reason: 'What is wrong', work_type: 'Main work', driver_id: 'Driver', fault: 'Fault', police_report: 'Police report', insurer: 'Insurer', surveyed_on: 'Surveyed', approved_on: 'Approved', who_pays: 'Who pays', km_in: 'Kilometers in', km_out: 'Kilometers out', back_at: 'Back at' };
const isDate = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x || ''));
export function eventSays(e, garages = []) {
  const say = (x) => { if (x == null || x === '') return 'nothing'; if (isDate(x)) return dayStr(x);
    if (e.field === 'garage_id') return garages.find((g) => String(g.id) === String(x))?.name || String(x); if (e.field === 'back_at') return dtStr(x);
    return VISIT_STATE[x]?.label || (e.field === 'work_type' && WORK_TYPE[x]?.label) || (e.field === 'fault' && labelOf(FAULTS, x)) || (e.field === 'who_pays' && labelOf(PAYERS, x)) || String(x); };
  /* A payer and a driver travel in fields of their own, so a role that may not
     read one is told that it changed and not to what. */
  const own = e.field === 'who_pays' ? e.who_pays : e.field === 'driver_id' ? e.driver : e;
  const moved = `${say(own?.was)} → ${say(own?.now)}`;
  switch (e.what) {
    case 'opened': return 'Opened the visit';
    case 'state': return moved;
    case 'expected_back': return e.was ? `Expected back moved: ${moved}` : `Expected back: ${say(e.now)}`;
    case 'edited': return !own ? `${FIELD[e.field]} changed` : `${FIELD[e.field] || 'Detail'}: ${moved}`;
    case 'line': return `Work line added${e.now ? `: ${e.now}` : ''}`;
    case 'invoice': return `Invoice added${e.now ? `: ${e.now}` : ''}`;
    case 'attachment': return `File added${e.now ? `: ${e.now}` : ''}`;
    case 'voided': return e.field ? `Cancelled ${e.field === 'line' ? 'a work line' : 'an invoice'}${e.was ? `: ${e.was}` : ''}` : 'Cancelled the visit';
    default: return 'Note';
  }
}

export async function renderGarageVisit(root, id, sub) {
  if (!id || id === 'new') return renderNew(root, sub);
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost);
  let d; let garages;
  try {
    [d, garages] = await Promise.all([read(`/api/garage/visit?id=${encodeURIComponent(id)}`), mayRecord() ? read('/api/garage/garages').then((g) => g.rows || []).catch(() => []) : []]);
  } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(e.status === 404 ? 'There is no garage visit with this number.' : `The visit could not be read: ${e.message}`, 'err')); return { title: 'Garage visit' };
  }
  if (!root.isConnected) return undefined;
  const v = d.visit; d.costs = seesCosts();
  /* A saved change redraws the page where the reader stood, and drops ?do=,
     which asked for a form that has now been answered. */
  const redraw = async () => {
    if (/[?&]do=/.test(location.hash)) history.replaceState(history.state, '', href('garage-visit', id));
    const at = window.scrollY; await renderGarageVisit(root, id, sub); window.scrollTo({ top: at });
  };
  verdict(vHost, { claim: visitSays(v) });
  const moves = (d.events || []).filter((e) => e.what === 'expected_back' && e.was).length;
  const c = v.cost;
  glance(tilesHost, [
    { key: 'days', label: isOpen(v) ? 'Days off the road' : 'Days it took', value: v.days === 0 ? (isOpen(v) ? 'Today' : 'Same day') : v.days, ...(v.days == null ? { na: 'not known' } : {}), sub: `came in ${dtStr(v.in_at)}` },
    v.expected_back ? { key: 'due', label: 'Expected back', value: dayStr(v.expected_back), sub: [v.days_late > 0 && isOpen(v) ? `${countOf(v.days_late, 'day')} late` : null, moves ? `moved ${['', 'once', 'twice'][moves] || `${moves} times`}` : null].filter(Boolean).join(', ') || null, tone: v.days_late > 0 && isOpen(v) ? 'critical' : null }
      : { key: 'due', label: 'Expected back', na: 'no date given' },
    { key: 'cost', label: 'Cost with VAT', ...(!d.costs ? { na: 'not shown to your role' } : c?.total == null ? { na: v.cost_waits != null ? `${money(v.cost_waits)} waits for a second person` : 'no work line yet' } : { value: money(c.total), sub: v.cost_waits != null ? `and ${money(v.cost_waits)} waits for a second person` : `${countOf(c.lines, 'line')}, VAT ${money(c.vat)}` }) },
    { key: 'who', label: 'Responsible', ...(v.responsible ? { value: v.responsible } : { na: noName('nobody named') }) }]);
  tilesHost.classList.add('g-two');
  if (v.repeat_of && !v.voided) band.append(repeatBox(v.repeat_of, v.repeat_of.visit_id));

  stepsPanel(root, d, redraw);
  moneyPanels(root, d, redraw);
  filesPanel(root, d, redraw);
  factsPanel(root, d, garages, redraw);
  if (d.tesla && isOpen(v)) teslaPanel(root, d.tesla);

  const e = panel('Earlier visits of this car', null, 'garage-earlier'); root.append(e.panel);
  if (!(d.earlier || []).length) e.body.append(note('No earlier visit is on record.'));
  else e.body.append(tableFrom(d.earlier, [
    { label: 'Came in', key: 'in_at', render: (x) => `<a class="ent" href="${href('garage-visit', x.id)}">${esc(dayStr(x.in_at))}</a>` }, { label: 'Garage', key: 'garage', render: (x) => or(x.garage, 'not decided') },
    { label: 'Work', key: 'work_type', render: (x) => esc(labelOf(WORK_TYPES, x.work_type) || '') }, { label: 'Days', key: 'days', num: true },
    ...(d.costs ? [{ label: 'Cost with VAT', key: 'cost', num: true, render: (x) => (x.cost?.total == null ? `<span class="g-none">${x.cost_waits != null ? esc(`${money(x.cost_waits)} waits`) : 'not entered'}</span>` : esc(money(x.cost.total))) }] : [])], { cards: true, cardLead: 'in_at' }));

  const h = panel('Every change', null, 'garage-history'); root.append(h.panel);
  const log = tableFrom(oldestFirst(d.events).reverse(), [{ label: 'When', key: 'at', render: (x) => esc(dtStr(x.at)) }, { label: 'What', key: 'what', render: (x) => `${esc(eventSays(x, garages))}${x.note ? `<div class="dim">${esc(x.note)}</div>` : ''}` }, { label: 'Who', key: 'by', render: (x) => esc(x.by || 'not known') }], { cards: true, cardLead: 'at' });
  foldRows(h.body, log, { shown: 10, total: (d.events || []).length, noun: 'change', key: 'garage-history' });
  pageFoot({ basis: 'Entered by people. A tracker, a booking or Tesla only suggests.', colophon: [`Visit ${v.id}`, `opened ${dtStr(v.opened_at)}`, 'Dubai time'] }, root);
  return { title: `${v.plate}${v.garage ? ` at ${v.garage}` : ' in a garage'}` };
}

/* HANDOVER — who gave which car to whom, when, and in what state.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; mockup new-handover, 2026-12-25;
   api/car_handover.js. Until now the app worked out who had a car from the
   bookings around a moment. That is a fair answer and it is not a record: a car
   that changes hands at noon with no booking until the evening has nobody on it
   for six hours. A handover is a person saying so at the car, with the
   kilometres, the battery, pictures and two signatures, and it is the strongest
   answer the app has from that minute on (api/unauthorized_sql.js, `handover`).

   Three screens at one address: the list (#handover), the form (#handover/new,
   made to be filled in standing beside the car) and one handover
   (#handover/<number>), which prints as the signed form. Nothing here is edited
   or deleted. A wrong one is taken back with a reason. */
import { el, esc, panel, note, loading, tableFrom, foldRows, countOf, verdict, glance, glanceBand, pageFoot, entity, fmt } from './ui.js';
import { href, q, windowLabel } from './data.js';
import { compress, putReceipt, keepOne, pictureHref } from './deposit_core.js';
import { read, recorder, localBox } from './garage_ui.js';
import { excelButton } from './listexcel.js';
import { canDo } from './access.js';
import { askCar, fillBox, fillDriver, pastOf } from './filled.js';
import { ageText } from './live_model.js';
import { asked } from './cost_ui.js';
import { field, input, select, choice, area, digits, whoField, personField, sendCost, checkLine, checksList, mustRead, cap1, plainDays, whoName, heading, undoForm, dayY, mayHandover } from './car_ui.js';

const SIDES = [['front', 'Front'], ['back', 'Back'], ['left', 'Left side'], ['right', 'Right side'], ['inside', 'Inside']];
const OFFICE = 'The office';
const person = (id, name) => (id ? entity('driver', id, name) : OFFICE);
const pic = (sha, alt) => `<a href="${esc(pictureHref(sha, 'car'))}" target="_blank" rel="noopener"><img class="ho-pic" src="${esc(pictureHref(sha, 'car'))}" alt="${esc(alt)}" loading="lazy"></a>`;
const signWords = (h) => (h.signed ? 'Both signed' : `Not signed${h.unsigned_why ? `: ${h.unsigned_why}` : ''}`);

export async function renderHandover(root, param) {
  root.innerHTML = '';
  if (param === 'new') return form(root);
  if (/^\d+$/.test(String(param || ''))) return one(root, param);
  return list(root);
}

/* ── every handover in the dates chosen ─────────────────────────────────── */
async function list(root) {
  const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let d;
  try { d = await q('/api/cars/handovers'); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The handovers could not be read: ${e.message}`, 'err')); return null; }
  if (!root.isConnected) return null; const rows = d.rows; const open = rows.filter((h) => h.undecided); const un = rows.filter((h) => !h.signed);
  verdict(vHost, { claim: !d.ever ? 'No handover is recorded yet. Until one is, who had a car is worked out from the bookings around the moment.'
    : !rows.length ? `${windowLabel()}: no car changed hands. The first handover we hold is of ${dayY(d.first)}.` : `${windowLabel()}: ${countOf(rows.length, 'handover')}. ${open.length ? `${countOf(open.length, 'handover')} ${open.length === 1 ? 'has a new mark' : 'have new marks'} nobody has decided on.` : 'No new mark waits for a decision.'}` });
  tilesHost.innerHTML = '';
  glance(tilesHost, [{ key: 'ho-n', label: 'Handovers', value: fmt(rows.length), sub: windowLabel(), hero: true }, { key: 'ho-cars', label: 'Cars that changed hands', value: fmt(new Set(rows.map((h) => h.plate)).size), sub: 'different cars' },
    { key: 'ho-un', label: 'Not signed by both', value: fmt(un.length), sub: un.length ? 'each says why' : rows.length ? 'every one is signed by both' : 'no handover in these dates' }, { key: 'ho-marks', label: 'New marks to decide', value: fmt(open.reduce((a, h) => a + h.undecided, 0)), sub: open.length ? 'who bears each one' : 'nothing waits' }]);
  if (mayHandover()) { const r = el('div', 'depactions'); r.innerHTML = `<a class="btn primary" href="${href('handover', 'new')}">Record a handover</a>`; root.append(r); }
  if (!rows.length) return null;
  const P = panel('Handovers', 'The newest first', 'handover-list'); root.append(P.panel);
  excelButton(root, { list: 'handovers', root, panels: ['handover-list'], said: windowLabel(), before: P.panel });
  foldRows(P.body, tableFrom(rows, [
    { label: 'When', key: 'at', render: (h) => `<a class="lnk" href="${href('handover', h.id)}">${esc(dayY(h.day))} at ${esc(h.time)}</a>` }, { label: 'Car', key: 'plate', render: (h) => entity('vehicle', h.plate, h.plate) },
    { label: 'From', key: 'from_name', render: (h) => person(h.from_person, h.from_name) }, { label: 'To', key: 'to_name', render: (h) => person(h.to_person, h.to_name) },
    { label: 'Kilometers', key: 'km', num: true, render: (h) => (h.km == null ? '\u2014' : esc(fmt(Math.round(h.km)))) }, { label: 'Signed', key: 'signed', render: (h) => esc(signWords(h)) },
    { label: 'New marks', key: 'new_marks', num: true, render: (h) => (h.new_marks ? `${fmt(h.new_marks)}${h.undecided ? `<div class="dim" data-fx="keep">${fmt(h.undecided)} to decide</div>` : ''}` : '0') },
  ], { cards: true, cardLead: 'at', sortable: true, sortId: 'handovers' }), { shown: 15, total: rows.length, noun: 'handover', key: 'handovers' });
  pageFoot({ basis: 'A handover is typed at the car by the supervisor. It says who had the car from that minute, until the next handover or until another driver takes bookings on it on a later day.' }, root);
  return null;
}

/* ── the form ───────────────────────────────────────────────────────────── */
function photoField(form0, label, key) {
  const pick = input(form0, label, { type: 'file', value: null, key }); pick.accept = 'image/*'; pick.setAttribute('capture', 'environment'); pick.classList.add('depfile');
  const says = el('div', 'depnote'); says.setAttribute('role', 'status'); pick.after(says); let ready = null; let work = null; const kept = keepOne((b) => putReceipt(b, recorder(), 'car'));
  /* As in cost_ui.js proofField: send() waits for a picture still being made smaller. */
  pick.onchange = () => { const w = reading(); work = w; w.finally(() => { if (work === w) work = null; }); };
  const reading = async () => { ready = null; kept.touch(); const f = pick.files?.[0]; says.className = 'depnote'; says.textContent = f ? 'Reading the picture' : ''; if (!f) return; const out = await compress(f); if (!form0.isConnected || f !== pick.files?.[0]) return; if (out.error) { says.className = 'depnote bad'; says.textContent = `${cap1(out.error)}.`; return; } ready = out.blob; says.textContent = 'Ready.'; };
  return { key, send: () => kept.send(async () => { await work; return ready; }) };
}
/* A signature is drawn with a finger and kept as a picture in the same store
   as every other proof: one store, one retention rule (docs/COVERAGE.md). */
/* Pixels of the kept picture, not a colour of the page: white in every theme. */
const SIGN_PAPER = 'rgb(255,255,255)';
/* `door`: whose picture it is. A driver who signs a note signs a paper of a person (people_ui.js). */
export function signField(form0, label, key, door = null) {
  const w = field(form0, label, { key, hint: 'Sign with a finger or the mouse.' }); const c = el('canvas', 'ho-sign'); c.width = 600; c.height = 180; c.setAttribute('role', 'img'); c.setAttribute('aria-label', `${label}: draw here`); w.bind(c);
  const g = c.getContext('2d'); let on = false; let any = false; const kept = keepOne((x) => putReceipt(x, recorder(), door || 'car')); const wipe = () => { g.fillStyle = SIGN_PAPER; g.fillRect(0, 0, c.width, c.height); any = false; kept.touch(); }; wipe();
  const at = (e) => { const r = c.getBoundingClientRect(); return [((e.clientX - r.left) * c.width) / r.width, ((e.clientY - r.top) * c.height) / r.height]; };
  c.addEventListener('pointerdown', (e) => { on = true; c.setPointerCapture?.(e.pointerId); g.strokeStyle = '#111'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.moveTo(...at(e)); e.preventDefault(); });
  c.addEventListener('pointermove', (e) => { if (!on) return; g.lineTo(...at(e)); g.stroke(); any = true; kept.touch(); });
  for (const ev of ['pointerup', 'pointercancel']) c.addEventListener(ev, () => { if (on && any) form0.dispatchEvent(new Event('input', { bubbles: true })); on = false; });
  const b = el('button', 'btn g-act', 'Clear'); b.type = 'button'; c.after(b);
  /* Clear is a change like a stroke: the check of a signature that is gone goes with it. */
  b.onclick = () => { wipe(); form0.dispatchEvent(new Event('input', { bubbles: true })); };
  /* Not before the pen is up: half a signature is no signature. */
  const penUp = () => new Promise((r) => { const look = () => (on && c.isConnected ? setTimeout(look, 80) : r()); look(); });
  return { has: () => any, send: () => kept.send(async () => { await penUp(); return any ? new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85)) : null; }) };
}
/* THE FORM FILLS ITSELF (FIX-STATUS OPSDAY, 2026-12-30; ./filled.js has the rules).
   Choosing the car asks what the app knows of it: who had it last, the count of
   its tracker, the battery a Tesla gave. A handover written down later than it
   happened asks for that minute, where a battery is not known and a count is only
   taken from the day before it. Kilometers the app would have to work out are said
   and not filled in: they are read off the car. */
const OLD_BATTERY_MIN = 60;
function knowTheCar(f, { plate, when, from, to, km, bat, listed, own, K }) {
  const F = { from: fillBox(from, { own }), km: fillBox(km), bat: fillBox(bat) }; K(F.km); let turn = 0; let set = false;
  const ago = (min) => (min < 1 ? 'a moment ago' : `${ageText(min)} ago`);
  const kmSays = (x, past) => {
    if (!x) return past ? 'What it had driven at that minute is not known. Copy it from the paper, or leave it empty.' : 'No tracker counts its kilometers and nobody has read it yet. Read them on the dashboard.';
    return x.about ? `About ${fmt(x.km)} km by now: ${fmt(Math.round(x.read))} km at ${esc(x.from)} on ${esc(dayY(x.at))}, and what it drove since. Read the dashboard.` : `${fmt(x.km)} km at ${esc(x.from)} today. Read the dashboard.`;
  };
  const look = async () => {
    turn += 1; const me = turn; for (const x of Object.values(F)) x.say(''); const p = plate.value; if (!p) return;
    const past = set ? pastOf(when.value) : null; let k;
    try { [k] = await Promise.all([askCar(p, past), listed]); } catch (e) {
      if (me !== turn || !f.isConnected) return; F.from.say(`Who had it last could not be read: ${esc(plainDays(cap1(e.message)))}`); return; }
    if (me !== turn || !f.isConnected) return;
    fillDriver(F.from, from, k.who, { ask: 'Choose who gives it, or leave it empty for the office.', not: to.value });
    if (k.km?.source) F.km.put(k.km.km, `Filled in from ${esc(k.km.from)}, ${past ? `at ${esc(k.km.at.slice(11))} on ${esc(dayY(k.km.at.slice(0, 10)))}` : esc(ago(k.km.age_min))}. Change it if the dashboard says something else.`, { from: k.km.source });
    else F.km.say(kmSays(k.km, past));
    if (k.battery && k.battery.age_min <= OLD_BATTERY_MIN) F.bat.put(k.battery.level, `Filled in from the car itself, ${esc(ago(k.battery.age_min))}.`);
    else F.bat.say(k.battery ? `The car said ${k.battery.level}% ${esc(ago(k.battery.age_min))}. Read it on the screen of the car.` : /tesla/i.test(k.car || '') ? (past ? 'What the battery was at that minute is not known.' : 'The car has sent no battery reading. Read it on its screen.') : '');
    f.dispatchEvent(new Event('input'));
  };
  plate.addEventListener('change', look); when.addEventListener('change', () => { set = true; look(); }); if (plate.value) look();
}
async function form(root) {
  const { band, vHost, tilesHost } = glanceBand(root); tilesHost.remove(); verdict(vHost, { claim: 'Fill this in beside the car, with both drivers there.' });
  if (!mayHandover()) { band.append(note('Your role can read handovers and not record one.', 'warn')); return { title: 'Record a handover' }; }
  let d; try { d = await read('/api/cars/form'); } catch (e) { if (e?.name === 'WithheldError') throw e; band.append(note(`The list of cars could not be read: ${e.message}`, 'err')); return { title: 'Record a handover' }; }
  if (!root.isConnected) return null;
  const P = panel('The handover', 'No driver when the office gives or takes it', 'handover-new'); root.append(P.panel); const f = el('div', 'depform g-form g-grid'); P.body.append(f);
  const A = asked(); const plate = select(f, 'Car', [{ code: '', label: 'Choose a car' }, ...d.cars.filter((c) => !c.left).map((c) => ({ code: c.plate, label: `${c.plate}${c.name ? `, ${c.name}` : ''}` }))], { key: 'plate', value: A.get('plate') || '' });
  const when = input(f, 'Date and time', { type: 'datetime-local', key: 'when', value: localBox() });
  const from = personField(f, 'Given by', { key: 'from' }); const to = personField(f, 'Taken by', { key: 'to' }); const listed = Promise.all([from.fill(A.get('from')), to.fill(A.get('to'))]);
  let kmBox = null; const place = input(f, 'Place', { key: 'place', placeholder: 'The office, a parking, the garage' }); const km = input(f, 'Kilometers on the car', { mode: 'decimal', key: 'km' }); const bat = input(f, 'Battery, in %', { mode: 'numeric', key: 'battery', hint: 'Only for an electric car.' });
  knowTheCar(f, { plate, when, from, to, km, bat, listed, own: !!A.get('from'), K: (x) => { kmBox = x; } });
  f.append(heading('Pictures of the car')); const shots = SIDES.map(([k, l]) => photoField(f, l, `photo-${k}`));
  f.append(heading('Marks and damage')); const box = el('div', 'g-wide ho-marks'); f.append(box); const marks = [];
  const add = () => { const r = el('div', 'g-grid ho-mark'); box.append(r); const m = { spot: input(r, 'Where', { key: 'spot', placeholder: 'Front bumper' }), what: input(r, 'What', { key: 'what', placeholder: 'Scratch, 10 cm' }), fresh: choice(r, 'Is it new?', [{ code: 'no', label: 'It was there before' }, { code: 'yes', label: 'New' }], { key: 'fresh' }), photo: photoField(r, 'Picture of it', 'mark-photo') }; const x = el('button', 'btn g-act', 'Remove this mark'); x.type = 'button'; x.onclick = () => { r.remove(); marks.splice(marks.indexOf(m), 1); }; r.append(x); marks.push(m); };
  const more = el('button', 'btn', 'Add a mark'); more.type = 'button'; more.onclick = add; box.after(more); more.classList.add('g-wide');
  f.append(heading('Signatures')); const s1 = signField(f, 'Signature of the driver who gives it', 'sign-from'); const s2 = signField(f, 'Signature of the driver who takes it', 'sign-to');
  const why = input(f, 'Somebody did not sign? Say why', { key: 'unsigned', wide: true }); const said = area(f, 'Anything else', { key: 'note', wide: true }); whoField(f);
  checkLine(f, { check: 'Check it', save: 'Save the handover',
    missing: () => [plate.value ? null : 'Choose the car.', from.value || to.value ? null : 'Choose the driver who gives it, the driver who takes it, or both.', when.value ? null : 'Type the date and the time.',
      (from.value && !s1.has()) || (to.value && !s2.has()) ? (why.value.trim().length < 3 ? 'Somebody has not signed. Let them sign, or say why.' : null) : null, marks.some((m) => m.spot.value.trim() && !m.fresh.value) ? 'Say for each mark if it is new.' : null].filter(Boolean),
    async ask(m) {
      try {
        const photos = {}; for (const s of shots) { const sha = await s.send(); if (sha) photos[s.key.slice(6)] = sha; }
        const list0 = []; for (const x of marks) list0.push({ spot: x.spot.value.trim(), what: x.what.value.trim(), is_new: x.fresh.value === 'yes', photo_sha: await x.photo.send() });
        return await sendCost('/api/cars/handover', { ...m, plate: plate.value, day: when.value.slice(0, 10), time: when.value.slice(11, 16), from_person: from.value || null, to_person: to.value || null, place: place.value.trim(), km: digits(km.value), km_from: kmBox?.source || null, battery: bat.value.trim(), photos, marks: list0, from_signed: from.value ? await s1.send() : null, to_signed: to.value ? await s2.send() : null, unsigned_why: why.value.trim(), note: said.value.trim() });
      } catch (e) { return { ok: false, error: e.message }; }
    },
    show: (b, o) => { b.append(mustRead(esc(plainDays(o.sentence)), 'c-says'), heading('Checked for you'), checksList(o.checks), heading('What changes'), ...o.from_now.map((t) => mustRead(esc(plainDays(t)), 'c-says'))); },
    done: (o) => { location.hash = href('handover', o.id).replace(/^.*#/, '#'); } });
  return { title: 'Record a handover' };
}

/* ── one handover ───────────────────────────────────────────────────────── */
async function one(root, id) {
  const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let h;
  try { h = await read(`/api/cars/handover?id=${encodeURIComponent(id)}`); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(cap1(String(e.message).replace(/^\d{3} [a-z_]+: /, '')), 'err')); const back = el('div', 'depactions'); back.innerHTML = `<a class="btn" href="${href('handover')}">All handovers</a>`; band.append(back); return null; }
  if (!root.isConnected) return null; const again = async (out) => { await renderHandover(root, id); if (out?.sentence) { const n = note(plainDays(out.sentence), 'ok'); n.dataset.fx = 'keep'; root.querySelector('.panel')?.before(n); } };
  const start = `${dayY(h.day)} at ${h.time}`; const gone = !!h.undone_by;
  verdict(vHost, { claim: `${h.sentence}, car ${h.plate}, on ${start}. ${gone ? `Taken back by ${whoName(h.undone_by)}: ${h.undone_why}.` : `${h.signed ? 'Both have signed.' : `${signWords(h)}.`}`}` });
  tilesHost.innerHTML = '';
  glance(tilesHost, [{ key: 'h-km', label: 'Kilometers on the car', ...(h.km == null ? { na: 'not written down' } : { value: fmt(Math.round(h.km)) }), sub: h.km_from ? `counted by its ${h.km_from === 'fms' ? 'FMS' : 'CABMAN'} tracker, not read on the dashboard` : h.driven != null ? `${fmt(h.driven)} km since the handover before` : h.before ? 'the one before has no kilometers' : 'the first handover of this car', hero: true },
    { key: 'h-bat', label: 'Battery', ...(h.battery == null ? { na: 'not written down' } : { value: `${h.battery}%` }), sub: 'as the car showed it' }, { key: 'h-place', label: 'Where', value: h.place || '\u2014', sub: h.place ? 'where it changed hands' : 'not written down' },
    { key: 'h-new', label: 'New marks', value: fmt(h.new_marks), sub: h.undecided ? `${fmt(h.undecided)} to decide` : h.new_marks ? 'all decided' : 'none' }]);
  const G = panel('Who and when', null, 'handover-who'); root.append(G.panel);
  G.body.append(tableFrom([['Car', entity('vehicle', h.plate, h.plate)], ['From', person(h.from_person, h.from_name)], ['To', person(h.to_person, h.to_name)], ['Date and time', esc(start)], ['Place', esc(h.place || 'not written down')], ['Written down by', `${esc(whoName(h.entered_by))} on ${esc(dayY(h.entered_on))}`], ...(h.note ? [['Note', esc(h.note)]] : [])].map(([k, v]) => ({ k, v })), [{ label: 'What', key: 'k' }, { label: 'Answer', key: 'v', render: (r) => r.v }]));
  const S = panel('Pictures and signatures', null, 'handover-pictures'); root.append(S.panel); const shown = h.sides.filter((s) => s.sha);
  if (!shown.length) S.body.append(note('No picture of the car was taken.', 'warn')); const grid = el('div', 'ho-pics'); grid.dataset.fx = 'keep';
  grid.innerHTML = [...shown.map((s) => [s.label, s.sha]), ...(h.from_signed ? [[`Signed by ${h.from_name}`, h.from_signed]] : []), ...(h.to_signed ? [[`Signed by ${h.to_name}`, h.to_signed]] : [])].map(([l, sha]) => `<figure>${pic(sha, l)}<figcaption>${esc(l)}</figcaption></figure>`).join(''); S.body.append(grid);
  const M = panel('Marks and damage', 'A new mark is one that was not there when the last driver took the car', 'handover-marks'); root.append(M.panel);
  if (!h.marks.length) M.body.append(note('No mark was written down.'));
  else {
    const can = canDo('garage.assign') && !gone; const word = Object.fromEntries(h.bears.map((b) => [b.code, b.label]));
    const t = tableFrom(h.marks, [{ label: 'Where', key: 'spot' }, { label: 'What', key: 'what', render: (m) => `${esc(m.what)}${m.photo_sha ? `<div>${pic(m.photo_sha, `${m.spot}, ${m.what}`)}</div>` : ''}` }, { label: 'New?', key: 'is_new', render: (m) => (m.is_new ? '<b>New</b>' : 'It was there before') },
      { label: 'Who bears it', key: 'bears', render: (m) => (!m.is_new ? 'nobody now' : m.bears ? `${esc(word[m.bears] || m.bears)}<div class="dim" data-fx="keep">${esc(whoName(m.decided_by))}, ${esc(dayY(m.decided_on))}: ${esc(m.decision_why || '')}</div>` : can ? `<button type="button" class="btn g-act" data-do="bear" data-id="${m.id}">Decide</button>` : 'not decided') }], { cards: true, cardLead: 'spot' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const m = h.marks.find((x) => String(x.id) === b.dataset.id); import('./car_ui.js').then((u) => u.openUnder(t, b, (host, cancel) => decide(host, m, h, again, cancel))); });
    M.body.append(t);
  }
  const N = panel(`What changes from ${h.time}`, null, 'handover-changes'); root.append(N.panel);
  const lines = gone ? ['It was taken back, so it changes nothing.'] : [h.to_person ? `A trip with no booking on ${h.plate} from this minute is asked of ${h.to_name} first.` : `A trip with no booking on ${h.plate} from this minute has no driver to ask: the car is with the office.`,
    h.later ? `It counts until the next handover, on ${dayY(h.later.day)} at ${h.later.time}: ${h.later.sentence}.` : 'It counts until the next handover, or until another driver takes bookings on it on a later day.', 'What was already decided for the days before does not change.'];
  N.body.append(...lines.map((x) => mustRead(esc(x), 'c-says'))); if (h.other_bookings.length) N.body.append(note(plainDays(h.other_bookings.map((o) => `${o.name} took ${countOf(o.bookings, 'booking')} on this car after it, from ${o.day} ${o.time}.`).join(' ')) + ' Check the time or the name.', 'warn'));
  const acts = [{ label: 'Print the signed form', button: true }, { label: 'All handovers', href: href('handover') }]; const row = el('div', 'depactions lp-noprint'); root.append(row);
  for (const a of acts) { const b = el(a.href ? 'a' : 'button', 'btn', esc(a.label)); if (a.href) b.href = a.href; else { b.type = 'button'; b.onclick = () => window.print(); } row.append(b); }
  if (!gone && mayHandover()) { const u = el('button', 'btn', 'Take it back'); u.type = 'button'; row.append(u); const host = el('div'); root.append(host); u.onclick = () => { host.innerHTML = ''; undoForm(host, { title: 'Take this handover back', what: 'handover', id: h.id, done: again, cancel: () => { host.innerHTML = ''; } }); }; }
  return { title: `Handover of ${h.plate}` };
}
function decide(host, m, h, done, cancel) {
  const f = el('div', 'depform g-form g-grid'); host.append(f); f.append(heading(`${m.spot}, ${m.what}`));
  const who = choice(f, 'Who bears it?', h.bears, { key: 'bears' }); const why = input(f, 'Why', { key: 'why', wide: true }); whoField(f);
  checkLine(f, { check: 'See what it means', save: 'Save the decision', cancel, missing: () => [who.value ? null : 'Say who bears it.', why.value.trim().length < 3 ? 'Say why, in a few words.' : null].filter(Boolean),
    ask: (x) => sendCost('/api/cars/handover/decide', { ...x, id: m.id, bears: who.value, why: why.value.trim() }), show: (b, o) => b.append(mustRead(esc(o.sentence), 'c-says')), done });
}

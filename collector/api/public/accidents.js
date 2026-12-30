/* ACCIDENTS AND CLAIMS — what happened, who pays, has the insurer paid?
   ─────────────────────────────────────────────────────────────────────────
     #accidents              every accident, the open claims first
     #accident/<id>          one accident, from the road to the last dirham
     #accident/new[/<plate>] recording one (?visit=<id> joins a garage visit)

   docs/COMPANY-SYSTEM-PLAN.md C6 and docs/GARAGE-PLAN.md rulings 9 to 11; the
   approved mockup new-accidents (2026-12-25). An accident used to live inside
   a garage visit: one with no repair had nowhere to be written, and money from
   an insurer was a sentence in the notes that reached no account.

   RULES IT KEEPS
   · What the insurer or a driver owes is money owed to the company until it
     arrives. It is not a cost and is never taken off one.
   · Money that arrived is one cost below zero on that car, recorded here once
     and counted where every other cost is (api/cost_routes.js).
   · A driver pays only after a named person, not the one who asked, decides
     it, with a picture of what he signed.
   · Where a claim stands is worked out from its amounts (accident_model.js),
     never picked from a list.
   · A figure a reader's role does not cover is not drawn, and the page says
     so; the server decides again whatever this page shows. */
import { el, esc, panel, note, loading, tableFrom, entity, countOf, dayStr, dtStr, plural, verdict, glance, glanceBand, statement, pageFoot, foldRows } from './ui.js';
import { href, personAddr } from './data.js';
import { excelButton } from './listexcel.js';
import { fleetLabel, canDo } from './access.js';
import { REPORT_COLORS, reportLabel, WHOSE, ACCIDENT_FILES } from './accident_model.js';
import { WORK_TYPE, labelOf } from './garage_model.js';
import { read, mayCost, seesCosts, costsWhy, seesNames, noName, whoField, saveLine, input, area, select, choice, digits, today, localBox, fromBox } from './garage_ui.js';
import { checkLine, checksList, proofField, reasonForm, sendCost, mayRecordCost, mayApprove, mayCharge, aed, plainDays, whoName, mustRead } from './cost_ui.js';
import { opener, kv, driverPick, fileForm } from './garagevisit.js';
import { askCar, fillBox, fillDriver, pastOf } from './filled.js';

/* The garage's people open and update an accident, and so does whoever answers
   for safety: Safety took the call about one and could only read (2026-12-28).
   The Dispatcher too: the driver on the road calls the desk (2026-12-30).
   Joining it to a garage visit, or taking it out, stays with the garage. */
const mayRecord = () => ['garage.record', 'finding.own', 'desk.record'].some((c) => canDo(c));
const mayGarage = () => canDo('garage.record');

const or = (v, none) => (v == null || v === '' ? `<span class="g-none">${esc(none)}</span>` : esc(v));
const none = (t) => `<span class="g-none">${esc(t)}</span>`;
const say = (r) => REPORT_COLORS.find((x) => x.code === r.fault)?.short || 'Not said';
const link = (r, words) => `<a class="ent" href="${href('accident', r.id)}">${esc(words)}</a>`;
const RULE = 'What an insurer or a driver owes is money owed to the company until it arrives. It is not taken off a cost before that.';

/* The red or green of the report, as a word with a mark: a color alone says
   nothing to one reader in twelve. */
const colorHtml = (r) => `<span class="acc-c" data-c="${esc(r.fault || '')}">${esc(say(r))}</span>`;

/** The first sentence of the page: how many claims are open, what is owed. */
export function accidentsLine(t, { costs = true } = {}) {
  if (!t) return 'The accidents are not known.';
  const open = t.claims_open ? `${countOf(t.claims_open, 'claim')} ${plural(t.claims_open, 'is', 'are')} open.` : 'No claim is open.';
  if (!costs) return open;
  if (t.owed > 0) return `${open} Insurers owe the company ${aed(t.owed)}.`;
  return t.claims_open ? `${open} No insurer has agreed an amount that is still to be paid.` : `${open} No insurer owes the company money.`;
}

/* ═══ THE LIST ════════════════════════════════════════════════════════════ */
export async function renderAccidents(root) {
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root, 'Today, in Dubai'); loading(tilesHost);
  let d;
  try { d = await read('/api/accidents'); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(`The accidents could not be read: ${e.message}`, 'err')); return;
  }
  if (!root.isConnected) return;
  const t = d.totals; const costs = seesCosts(); const rows = d.rows.filter((r) => !r.voided); const gone = d.rows.filter((r) => r.voided);
  verdict(vHost, { claim: accidentsLine(t, { costs }) }); vHost.append(mustRead(esc(costs ? RULE : costsWhy()), 'vdct-sub'));
  tilesHost.classList.add('g-two');
  glance(tilesHost, [
    { key: 'claims', label: 'Claims open', value: t.claims_open, sub: t.claims_asked ? `${countOf(t.claims_asked, 'claim')} with no answer yet` : t.claims_open ? 'every one has an answer' : 'nothing is asked of an insurer' },
    costs ? { key: 'owed', label: 'Insurers owe', value: aed(t.owed), sub: 'agreed and not paid yet' } : null,
    costs ? { key: 'asked', label: 'Asked, not agreed', value: aed(t.asked_open), sub: 'owed by nobody until an insurer agrees' } : null,
    costs ? { key: 'received', label: 'Received this year', value: aed(t.received_year), sub: t.waiting ? `${aed(t.waiting)} more waits for a second person` : 'taken off the cost of each car' } : null,
    { key: 'year', label: 'Accidents this year', value: t.this_year, sub: t.accidents ? `${countOf(t.accidents, 'accident')} on record in all, ${t.undecided ? `${t.undecided} with a report not decided` : 'every report decided'}` : 'none is on record' },
  ].filter(Boolean));
  const bar = el('div', 'g-next');
  if (mayRecord()) bar.append(Object.assign(el('a', 'btn primary', 'Record an accident'), { href: href('accident', 'new') }));
  bar.append(Object.assign(el('a', 'btn', 'Cars off the road'), { href: href('off-road') })); band.append(bar);

  const owing = (r) => (r.claim?.owed != null ? aed(r.claim.owed) : none(r.claim?.asked != null ? 'nothing agreed yet' : 'no amount yet'));
  const report = (r) => (r.police_report ? `${colorHtml(r)}${r.report_held ? '' : `<div class="dim">no picture of it</div>`}` : `${none('missing')}<div class="dim">${esc(say(r))}</div>`);
  const open = rows.filter((r) => r.claim_open);
  const p = panel('Open claims', 'An insurer was asked and has not paid it all.', 'accidents-open'); root.append(p.panel);
  if (!open.length) p.body.append(note('No claim is open.', 'ok'));
  else {
    foldRows(p.body, tableFrom(open, [
      { label: 'Car', key: 'plate', render: (r) => `${entity('vehicle', r.plate, r.plate)}<div class="dim">${esc([r.make, r.model].filter(Boolean).join(' '))}</div>` },
      { label: 'Date', key: 'on_day', render: (r) => link(r, dayStr(r.on_day)) },
      { label: 'Police report', key: 'fault', render: report },
      ...(costs ? [{ label: 'Repair with VAT', key: 'repair', num: true, render: (r) => (r.repair == null ? none('no bill yet') : esc(aed(r.repair))) },
        { label: 'Insurer owes', key: 'owed', num: true, sortValue: (r) => r.claim?.owed ?? null, render: owing }] : []),
      { label: 'Insurer', key: 'insurer', sortValue: (r) => r.claim?.insurer, render: (r) => esc(r.claim.insurer) },
      { label: 'Where it stands', key: 'claim_label', render: (r) => esc(r.claim_label) },
    ], { sortable: true, sortId: 'acc-open', cards: true, cardLead: 'plate', ...(costs ? { foot: { repair: open.some((r) => r.repair != null) ? esc(aed(open.reduce((s, r) => s + Number(r.repair || 0), 0))) : none('no bill yet'), owed: esc(aed(t.owed)) } } : {}) }), { shown: 12, noun: 'claim', key: 'accidents-open' });
  }

  /* What a person can do next, one line an accident: the first thing missing. */
  const todo = rows.filter((r) => r.todo.length);
  const w = panel('Needs something from us', 'The next missing thing on each accident.', 'accidents-todo'); root.append(w.panel);
  if (!todo.length) w.body.append(note('Nothing is missing on any accident.', 'ok'));
  else {
    const box = el('div', 'g-asks');
    for (const r of todo) {
      const c = el('div', 'g-ask'); c.dataset.id = r.id;
      c.innerHTML = `<div class="g-ask-w" data-fx="keep"><b>${entity('vehicle', r.plate, r.plate)}, ${esc(dayStr(r.on_day))}</b><span data-fx="keep">${esc(r.todo[0].text)}</span>${r.todo.length > 1 ? `<span class="dim" data-fx="keep">and ${r.todo.length - 1} more</span>` : ''}</div>
        <div class="g-ask-a"><a class="btn" href="${href('accident', r.id)}">Open it</a></div>`;
      box.append(c);
    }
    w.body.append(box); foldAsks(w.body, box, 5);
  }

  if (d.visits_without.length) {
    const v = panel('Garage visits after an accident, with no accident recorded', 'Record the accident once and the claim has somewhere to live.', 'accidents-loose'); root.append(v.panel);
    v.body.append(tableFrom(d.visits_without, [
      { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) }, { label: 'Came in', key: 'in_at', render: (r) => `<a class="ent" href="${href('garage-visit', r.id)}">${esc(dayStr(r.in_at))}</a>` },
      { label: 'Garage', key: 'garage', render: (r) => or(r.garage, 'not decided') },
      { label: 'Action', render: (r) => (mayRecord() ? `<a class="btn" href="${href('accident', 'new', r.plate, { visit: r.id })}">Record the accident</a>` : none('view only')) },
    ], { cards: true, cardLead: 'plate' }));
  }

  if (rows.length) excelButton(root, { list: 'accidents', root, panels: ['accidents-all', 'accidents-open'] });
  const a = panel('Every accident', null, 'accidents-all'); root.append(a.panel);
  if (!rows.length) a.body.append(note('No accident is on record yet. An accident that is not recorded here is not known to have happened: nothing else reports one.'));
  else foldRows(a.body, tableFrom(rows, [
    { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) }, { label: 'When', key: 'happened_at', render: (r) => link(r, dtStr(r.happened_at)) },
    { label: 'Where', key: 'place', render: (r) => or(r.place, 'not written') },
    { label: 'Driver', key: 'driver', render: (r) => driverHtml(r) },
    { label: 'Police report', key: 'fault', render: report }, { label: 'Claim', key: 'claim_label', render: (r) => esc(r.claim_label) },
    ...(costs ? [{ label: 'Cost to the company', key: 'company', num: true, sortValue: (r) => r.who_bears?.company ?? null, render: (r) => (r.who_bears?.company != null ? esc(aed(r.who_bears.company)) : none(noBill(r))) }] : []),
  ], { sortable: true, sortId: 'acc-all', cards: true, cardLead: 'plate' }), { shown: 12, noun: 'accident', key: 'accidents-all' });
  if (gone.length) a.body.append(mustRead(`${countOf(gone.length, 'accident')} cancelled as a mistake: ${gone.slice(0, 5).map((r) => link(r, `${r.plate}, ${dayStr(r.on_day)}`)).join(', ')}.`, 'dim'));
  pageFoot({ basis: 'Recorded by people, with the photos and the police report. Repair costs come from the garage visits, money received from the cost book.', colophon: ['Accidents', `as of ${dayStr(d.day)}`, 'Dubai time'] }, root);
}
function foldAsks(host, box, shown) {
  const all = [...box.children]; if (all.length <= shown) return;
  all.slice(shown).forEach((n) => { n.hidden = true; });
  const b = el('button', 'btn', `Show all ${all.length}`); b.type = 'button'; b.onclick = () => { all.forEach((n) => { n.hidden = false; }); b.remove(); }; host.append(b);
}
const driverHtml = (r) => (!seesNames() ? none(noName('')) : r.person_id != null ? entity('driver', personAddr(r.person_id), r.driver || 'Driver') : r.no_driver_why ? `${none('nobody')}<div class="dim">${esc(r.no_driver_why)}</div>` : none('not said'));

/* WHO HAD THE CAR AT THAT MINUTE, proposed (FIX-STATUS OPSDAY, 2026-12-30). A fine's
   form has asked the bookings since its first day; an accident asked the person
   who was standing at the road. The same answer (src/toll_match.js) is put into
   the box and says so under it (./filled.js). A driver the app is not sure of is
   put there marked "Likely" and has to be agreed to: the name decides who may be
   asked to pay a part. Returns what still has to be said, or null. */
function whoWasIn(f, { plate, when, driver, nobody, own }) {
  if (!driver.box) return () => null; const F = fillBox(driver.box, { own, form: f, set: driver.set }); let turn = 0; const empty = () => nobody.value.trim();
  const look = async () => {
    turn += 1; const me = turn; F.say(''); const p = plate.value.trim(); if (!p || !fromBox(when.value)) return; if (empty()) return; let k;
    try { k = await askCar(p, pastOf(when.value)); } catch (e) { if (me === turn && f.isConnected) F.say(`Who had it could not be found: ${esc(plainDays(e.message))}`); return; }
    if (me !== turn || !f.isConnected || empty()) return;
    fillDriver(F, driver.box, k.who, { ask: 'Choose who was driving, or say that nobody was.', confirm: 'Yes, it was them', add: driver.add });
  };
  plate.addEventListener('change', look); when.addEventListener('change', look);
  /* Nobody was driving: the name the app put there goes out again. */
  nobody.addEventListener('input', () => { if (empty()) { turn += 1; F.say(''); } }); nobody.addEventListener('change', () => { if (!empty()) look(); });
  if (plate.value) look(); return () => (F.unsure ? 'Say if the driver the app found is right: press “Yes, it was them”, or choose another.' : null);
}

/* ═══ RECORDING ONE ═══════════════════════════════════════════════════════ */
async function renderNew(root, plateIn) {
  root.innerHTML = '';
  const p = panel('Record an accident', 'The phone at the place is enough: when, where, who drove. The rest can follow.', 'accident-new'); root.append(p.panel);
  if (!mayRecord()) { p.body.append(note('Your role can read accidents but not record one.', 'warn')); return { title: 'New accident' }; }
  loading(p.body);
  const visitId = new URLSearchParams(location.hash.split('?')[1] || '').get('visit');
  const [people, from] = await Promise.all([read('/api/garage/people').catch(() => null), visitId ? read(`/api/garage/visit?id=${encodeURIComponent(visitId)}`).then((x) => x.visit).catch(() => null) : null]);
  if (!root.isConnected) return undefined;
  p.body.innerHTML = '';
  if (from) p.body.append(mustRead(`Filled in from the garage visit of ${esc(dayStr(from.in_at))}. The time is when the car came in, so put the time of the accident. Saving joins the two.`));
  else if (visitId) p.body.append(note('That garage visit could not be read. It can be joined afterwards.', 'warn'));
  const cars = people?.rows || []; const f = el('div', 'depform g-form g-grid'); p.body.append(f);
  const plate = input(f, 'Car', { value: plateIn || from?.plate || '', placeholder: 'Plate', list: 'a-cars', key: 'plate' }); plate.autocomplete = 'off'; plate.spellcheck = false;
  const dl = el('datalist'); dl.id = 'a-cars'; dl.innerHTML = cars.map((c) => `<option value="${esc(c.plate)}">${esc([c.make, c.model].filter(Boolean).join(' '))}</option>`).join(''); plate.after(dl);
  const when = input(f, 'When it happened', { type: 'datetime-local', value: localBox(from?.in_at || new Date()), max: localBox(), key: 'happened_at' });
  const place = input(f, 'Where', { placeholder: 'Road or area', key: 'place' });
  const driver = await driverPick(f, from?.driver_id ?? null); if (!f.isConnected) return undefined;
  const nobody = input(f, 'Nobody was driving? Say why', { placeholder: 'It was parked', key: 'no_driver_why' });
  const unsure = whoWasIn(f, { plate, when, driver, nobody, own: from?.driver_id != null });
  const fault = choice(f, 'The police report', REPORT_COLORS, { value: from?.fault || null, key: 'fault' });
  const police = input(f, 'Police report number', { value: from?.police_report || '', placeholder: 'Leave empty if it is not here yet', key: 'police_report' });
  const what = area(f, 'What happened', { value: from?.reason || '', placeholder: 'In a few words', key: 'what_happened' });
  whoField(f);
  saveLine(f, { label: 'Record the accident', path: '/api/accidents/record',
    check: () => [plate.value.trim() ? null : 'Choose the car.', fromBox(when.value) ? null : 'Say when it happened.', driver.check(), unsure(), fault.value ? null : 'Say what the report shows, even "Not decided yet".'].filter(Boolean),
    body: () => ({ plate: plate.value.trim().toUpperCase(), happened_at: when.value, place: place.value.trim() || null, person_id: driver.id(), no_driver_why: driver.id() == null ? nobody.value.trim() || null : null, fault: fault.value,
      police_report: police.value.trim() || null, what_happened: what.value.trim() || null, ...(from ? { visit_id: Number(visitId) } : {}) }),
    done: (out) => { location.hash = href('accident', out.id); } });
  p.body.append(mustRead('Photos and the police report are added on the next page. No garage may repair the car without the report.'));
  pageFoot({ basis: 'An accident is recorded once. Nothing is deleted: a mistake is cancelled with its reason.', colophon: ['Accidents', 'Dubai time'] }, root);
  return { title: 'New accident' };
}

/* ═══ ONE ACCIDENT ════════════════════════════════════════════════════════ */
export function accidentSays(a, { costs = true } = {}) {
  if (a.voided) return `This record was cancelled on ${dayStr(a.voided.at)}: ${a.voided.reason}`;
  const report = { at_fault: 'The report is red: our driver was at fault.', not_at_fault: 'The report is green: the other side was at fault.' }[a.fault] || 'The report is not decided yet.';
  const c = a.claim; if (!c) return `${report} No claim is made.`;
  if (!costs) return `${report} ${a.claim_label}.`;
  if (a.claim_state === 'paid') return `${report} The insurer paid ${aed(c.received)}, all it agreed.`;
  if (a.claim_state === 'refused') return `${report} The insurer refused the claim.`;
  if (c.owed != null) return `${report} The insurer still owes ${aed(c.owed)}.`;
  return `${report} ${c.asked == null ? 'No amount was asked for yet.' : `${aed(c.asked)} was asked for and nothing is agreed yet.`}`;
}
/* Why an accident has no cost of ours. "No repair bill yet" was said of all of
   them, and for two it is not the reason: a repair somebody else paid straight
   to the garage, and a car written off, whose bill will never come. */
const writtenOff = (a) => a.visits.some((v) => v.state === 'written_off') && !a.visits.some((v) => v.open || v.cost != null);
export const noBill = (a) => (a.visits.some((v) => v.cost_waits != null) ? `the repair bill of ${aed(a.visits.reduce((s, v) => s + Number(v.cost_waits || 0), 0))} waits for a second person` : a.paid_by_others != null && a.repair == null ? 'somebody else paid the repair' : writtenOff(a) ? 'written off, so no repair bill' : 'no repair bill yet');
const STATE = { counts: 'counts', waiting: 'waits for a second person', turned_down: 'turned down', undone: 'undone' };
const FIELD = { happened_at: 'When', place: 'Where', person_id: 'Driver', no_driver_why: 'Why nobody drove', fault: 'Police report', police_report: 'Report number', what_happened: 'What happened', insurer: 'Insurer', whose: 'Whose insurer', claim_number: 'Claim number', asked: 'Asked', agreed: 'Agreed', refused_on: 'Refused on', refused_why: 'Why it was refused' };
/** One change in words. An amount and a name travel in fields of their own, so
    a reader who may not see one is told that it changed and not to what. */
export function accidentEvent(e) {
  const one = (x) => (x == null || x === '' ? 'nothing' : e.field === 'fault' ? reportLabel(x) : e.field === 'whose' ? labelOf(WHOSE, x) || x : e.field === 'happened_at' ? dtStr(x) : plainDays(x));
  const amount = e.amounts ? (e.amounts.was == null ? aed(e.amounts.now) : `${aed(e.amounts.was)} → ${e.amounts.now == null ? 'nothing' : aed(e.amounts.now)}`) : null;
  switch (e.what) {
    case 'recorded': return 'Recorded the accident';
    case 'edited': { const own = e.field === 'person_id' ? e.driver : e; return own && (own.was != null || own.now != null) ? `${FIELD[e.field] || 'Detail'}: ${e.field === 'person_id' ? `${own.was || 'nobody'} → ${own.now || 'nobody'}` : `${one(own.was)} → ${one(own.now)}`}` : `${FIELD[e.field] || 'Detail'} changed`; }
    case 'visit': return e.now ? `Joined: ${e.now}` : `Taken off: ${e.was || 'a garage visit'}`;
    case 'claim_opened': return `Claim opened with ${e.now || 'an insurer'}`;
    case 'claim': return e.amounts || ['asked', 'agreed'].includes(e.field) ? `${FIELD[e.field]}${amount ? `: ${amount}` : ' changed'}` : `${FIELD[e.field] || 'Claim'}: ${one(e.was)} → ${one(e.now)}`;
    case 'received': return `Money received${amount ? `: ${amount}` : ''}`;
    case 'share_asked': return `Asked that the driver pays a part${amount ? `: ${amount}` : ''}`;
    case 'share_decided': return `Decided: ${e.now || ''}`;
    case 'file': return `File added${e.now ? `: ${e.now}` : ''}`;
    case 'voided': return 'Cancelled the record';
    default: return 'Note';
  }
}

export async function renderAccident(root, id, sub) {
  if (!id || id === 'new') return renderNew(root, sub);
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost);
  let d;
  try { d = await read(`/api/accidents/one?id=${encodeURIComponent(id)}`); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(e.status === 404 ? 'There is no accident with this number.' : `The accident could not be read: ${e.message}`, 'err')); return { title: 'Accident' };
  }
  if (!root.isConnected) return undefined;
  const a = d.accident; const costs = seesCosts(); const c = a.claim; const title = `${a.plate}, ${dayStr(a.on_day)}`;
  const redraw = async () => { const at = window.scrollY; await renderAccident(root, id, sub); window.scrollTo({ top: at }); };
  verdict(vHost, { claim: accidentSays(a, { costs }) }); if (!costs) vHost.append(mustRead(esc(costsWhy()), 'vdct-sub'));
  tilesHost.classList.add('g-two');
  glance(tilesHost, [
    { key: 'report', label: 'Police report', ...(a.fault === 'undecided' ? { na: 'not decided yet' } : { value: say(a) }), sub: a.police_report ? `number ${a.police_report}` : 'no number yet' },
    { key: 'claim', label: 'Claim', value: c ? null : 'None', ...(c ? { value: c.insurer } : {}), sub: a.claim_label },
    costs ? { key: 'owed', label: 'Insurer owes', ...(c?.owed != null ? { value: aed(c.owed), sub: c.received ? `${aed(c.received)} arrived` : 'nothing arrived yet' } : { na: c ? 'no amount agreed yet' : 'no claim made' }) } : null,
    costs ? { key: 'bears', label: 'Cost to the company', ...(a.who_bears?.company != null ? { value: aed(a.who_bears.company), sub: 'after what came back' } : { na: noBill(a) }) } : null,
  ].filter(Boolean));

  if (a.todo.length) {
    const p = panel('What is missing', null, 'accident-todo'); root.append(p.panel);
    const ul = el('ul', 'c-checks'); ul.dataset.fx = 'keep'; ul.innerHTML = a.todo.map((x) => `<li class="look" data-fx="keep" data-code="${esc(x.code)}">${esc(x.text)}</li>`).join(''); p.body.append(ul);
  }
  whatHappened(root, d, redraw);
  if (costs) { claimPanel(root, d, redraw); bearsPanel(root, d, redraw); sharePanel(root, d, redraw); }
  repairPanel(root, d, costs, redraw);
  papersPanel(root, d, costs, redraw);
  const h = panel('Every change', null, 'accident-history'); root.append(h.panel);
  foldRows(h.body, tableFrom([...d.events].reverse(), [{ label: 'When', key: 'at', render: (x) => esc(dtStr(x.at)) },
    { label: 'What', key: 'what', render: (x) => `${esc(accidentEvent(x))}${x.note ? `<div class="dim">${esc(plainDays(x.note))}</div>` : ''}` }, { label: 'Who', key: 'by', render: (x) => esc(whoName(x.by)) }], { cards: true, cardLead: 'at' }), { shown: 10, noun: 'change', key: 'accident-history' });
  pageFoot({ basis: 'Entered by people. The repair comes from the garage visits and the money from the cost book.', colophon: [`Accident ${a.id}`, `recorded ${dtStr(a.recorded_at)} by ${whoName(a.recorded_by)}`, 'Dubai time'] }, root);
  return { title };
}

/* ── when, where, who ─────────────────────────────────────────────────── */
function whatHappened(root, d, redraw) {
  const a = d.accident; const p = panel('What happened', null, 'accident-facts'); root.append(p.panel);
  p.body.append(kv([
    ['Car', `${entity('vehicle', a.plate, a.plate)} <span class="dim">${esc([a.make, a.model].filter(Boolean).join(' '))}${a.fleet_id ? `, ${esc(fleetLabel(a.fleet_id))}` : ''}</span>`],
    ['When', esc(dtStr(a.happened_at))], ['Where', or(a.place, 'not written')], ['Driver', driverHtml(a)],
    ['Police report', `${colorHtml(a)} <span class="dim">${esc(a.police_report ? `number ${a.police_report}` : 'no number yet')}${a.report_held ? ', on file' : ', no picture yet'}</span>`],
    ['In words', or(a.what_happened, 'nothing written')]]));
  if (!mayRecord() || a.voided) return;
  const ed = opener(p.body, 'Correct the details', async (f, shut) => {
    f.classList.add('g-grid'); const box = localBox(a.happened_at);
    const when = input(f, 'When it happened', { type: 'datetime-local', value: box, max: localBox(), key: 'happened_at' }); const place = input(f, 'Where', { value: a.place || '', key: 'place' });
    const driver = await driverPick(f, a.person_id); if (!f.isConnected) return; const nobody = input(f, 'Nobody was driving? Say why', { value: a.no_driver_why || '', key: 'no_driver_why' });
    const fault = choice(f, 'The police report', REPORT_COLORS, { value: a.fault, key: 'fault' }); const police = input(f, 'Police report number', { value: a.police_report || '', key: 'police_report' }); const what = area(f, 'What happened', { value: a.what_happened || '', key: 'what_happened' });
    const changed = () => { const now = { happened_at: when.value === box ? undefined : when.value, place: place.value.trim() || null, person_id: driver.touched === false ? a.person_id : driver.id(), fault: fault.value, police_report: police.value.trim() || null, what_happened: what.value.trim() || null };
      now.no_driver_why = now.person_id == null ? nobody.value.trim() || null : null;
      return Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== undefined && String(v ?? '') !== String(k === 'happened_at' ? box : a[k] ?? ''))); };
    whoField(f); saveLine(f, { label: 'Save the changes', path: '/api/accidents/update', cancel: shut, done: redraw, check: () => [driver.check(), Object.keys(changed()).length ? null : 'Nothing was changed.'].filter(Boolean), body: () => ({ id: a.id, ...changed() }) });
  }, { key: 'edit' });
  const vd = opener(p.body, 'This record was a mistake', (f, shut) => { const why = input(f, 'Why it is cancelled', { key: 'reason' }); whoField(f);
    saveLine(f, { label: 'Cancel the record', path: '/api/accidents/void', cancel: shut, done: redraw, check: () => (why.value.trim().length < 3 ? ['Write why.'] : []), body: () => ({ id: a.id, reason: why.value.trim() }) }); }, { key: 'void' });
  const bar = el('div', 'g-next'); bar.append(ed.b, vd.b); p.body.append(bar, ed.under, vd.under);
}

/* ── the claim and the money that arrives ─────────────────────────────── */
function claimPanel(root, d, redraw) {
  const a = d.accident; const c = a.claim; const p = panel('The insurance claim', null, 'accident-claim'); root.append(p.panel);
  if (!c) p.body.append(note(a.fault === 'at_fault' ? 'No claim is made. A small repair is often cheaper than our own insurer\u2019s excess.' : 'No claim is made.'));
  else p.body.append(kv([
    ['Insurer', `${esc(c.insurer)} <span class="dim">${esc(labelOf(WHOSE, c.whose) || '')}</span>`], ['Claim number', or(c.claim_number, 'not given yet')],
    ['Asked', c.asked == null ? none('nothing asked yet') : `${esc(aed(c.asked))} <span class="dim">on ${esc(dayStr(c.asked_on))}</span>`],
    ['Agreed', c.agreed == null ? none(c.refused_on ? 'refused' : 'nothing agreed yet') : `${esc(aed(c.agreed))} <span class="dim">on ${esc(dayStr(c.agreed_on))}</span>`],
    ['Received', `${esc(aed(c.received))}${c.waiting ? ` <span class="dim">and ${esc(aed(c.waiting))} waits for a second person</span>` : ''}`],
    ['Still owed', c.owed == null ? none('nothing is agreed, so nothing is owed') : esc(aed(c.owed))],
    c.refused_on ? ['Refused', `${esc(dayStr(c.refused_on))} <span class="dim">${esc(c.refused_why || '')}</span>`] : null]));
  if (a.voided) return;
  const bar = el('div', 'g-next'); const under = []; const add = (o) => { bar.append(o.b); under.push(o.under); };
  if (c && c.agreed != null && a.claim_open && mayRecordCost()) add(opener(p.body, 'Record insurer money', (f, shut) => receivedForm(f, d, { shut, redraw }), { key: 'received', primary: true }));
  if (mayCost()) add(opener(p.body, c ? 'Change the claim' : 'Open a claim', (f, shut) => claimForm(f, a, { shut, redraw }), { key: 'claim', primary: !c }));
  if (bar.childElementCount) p.body.append(bar, ...under);
}
function claimForm(f, a, { shut, redraw }) {
  const c = a.claim; f.classList.add('g-grid');
  const insurer = input(f, 'Insurer', { value: c?.insurer || '', key: 'insurer' }); const whose = choice(f, 'Whose insurer', WHOSE, { value: c?.whose || (a.fault === 'not_at_fault' ? 'theirs' : a.fault === 'at_fault' ? 'ours' : null), key: 'whose' });
  const number = input(f, 'Claim number', { value: c?.claim_number || '', key: 'claim_number' });
  const asked = input(f, 'Amount asked, AED', { value: c?.asked ?? '', mode: 'decimal', key: 'asked' }); const askedOn = input(f, 'Asked on', { type: 'date', value: c?.asked_on || today(), max: today(), key: 'asked_on' });
  const agreed = input(f, 'Amount agreed, AED', { value: c?.agreed ?? '', mode: 'decimal', key: 'agreed', hint: 'Empty until the insurer agrees.' }); const agreedOn = input(f, 'Agreed on', { type: 'date', value: c?.agreed_on || today(), max: today(), key: 'agreed_on' });
  const refused = c ? input(f, 'Refused? Say why', { value: c.refused_why || '', key: 'refused_why' }) : null; whoField(f);
  const amount = (i) => i.value.trim() === '' ? null : digits(i.value);
  const body = () => { const o = { id: a.id, insurer: insurer.value.trim() || null, whose: whose.value, claim_number: number.value.trim() || null };
    if (String(amount(asked) ?? '') !== String(c?.asked ?? '') || (amount(asked) != null && askedOn.value !== (c?.asked_on || ''))) Object.assign(o, { asked: amount(asked), asked_on: amount(asked) == null ? null : askedOn.value });
    if (String(amount(agreed) ?? '') !== String(c?.agreed ?? '') || (amount(agreed) != null && agreedOn.value !== (c?.agreed_on || ''))) Object.assign(o, { agreed: amount(agreed), agreed_on: amount(agreed) == null ? null : agreedOn.value });
    if (refused && refused.value.trim() !== (c.refused_why || '')) Object.assign(o, refused.value.trim() ? { refused_on: c.refused_on || today(), refused_why: refused.value.trim() } : { refused_on: null, refused_why: null });
    return o; };
  saveLine(f, { label: c ? 'Save the claim' : 'Open the claim', path: '/api/accidents/claim', cancel: shut, done: redraw, body,
    check: () => [insurer.value.trim() ? null : 'Type the insurer\u2019s name.', whose.value ? null : 'Say whose insurer it is.', [asked, agreed].some((i) => i.value.trim() && digits(i.value) == null) ? 'An amount is digits, like 1250.50.' : null].filter(Boolean) });
}
const effect = (box, out) => { box.append(mustRead(esc(plainDays(out.sentence || 'It can be saved.')))); if (out.checks?.length) box.append(checksList(out.checks)); };
/* Checked first, then saved: the cost book's rule for every amount. */
function receivedForm(f, d, { shut, redraw }) {
  const a = d.accident; const c = a.claim; f.classList.add('g-grid');
  const amount = input(f, 'Amount received, AED', { value: String(c.owed ?? ''), mode: 'decimal', key: 'amount' }); const on = input(f, 'The day it arrived', { type: 'date', value: today(), max: today(), key: 'on' });
  const ref = input(f, 'Transfer or cheque number', { key: 'reference' }); const pic = proofField(f); whoField(f);
  checkLine(f, { check: 'See what it will do', save: (o) => (o.needs_second ? 'Save and send for approval' : 'Save the money received'), cancel: shut, show: effect, done: redraw,
    missing: () => [digits(amount.value) ? null : 'Type the amount.', on.value ? null : 'Say when it arrived.', ref.value.trim() ? null : 'Type the transfer or cheque number.', pic.has() ? null : 'Add a picture of the payment, or say why there is none.'].filter(Boolean),
    ask: async (more) => { const sent = await pic.send(); if (sent.error) return { error: sent.error };
      return sendCost('/api/accidents/received', { id: a.id, amount: amount.value.trim(), on: on.value, reference: ref.value.trim(), receipt_sha: sent.receipt_sha, no_proof_why: sent.no_proof_why, ...more }); } });
}

/* ── who bears it ─────────────────────────────────────────────────────── */
function bearsPanel(root, d, redraw) {
  const a = d.accident; const b = a.who_bears; const p = panel('Who bears it', null, 'accident-bears'); root.append(p.panel);
  const day = (kind) => { const m = a.money.filter((x) => x.kind === kind && x.state === 'counts'); return m.length ? `${kind === 'driver' ? 'charged' : 'received'} ${dayStr(m[m.length - 1].on_day)}` : kind === 'driver' ? 'no part of it is his' : 'nothing arrived yet'; };
  if (!b) p.body.append(note(a.paid_by_others != null ? `${aed(a.paid_by_others)} of repair is paid by somebody else, so it is not a cost of ours.` : writtenOff(a) ? 'The car was written off, so there is no repair bill. What the car was worth is not counted here.' : 'No repair bill is entered yet, so there is nothing to share out.'));
  else {
    p.body.append(statement([{ label: 'Repair, with VAT', ...(b.repair == null ? { na: noBill(a) } : { value: aed(b.repair), note: 'the garage bills the company pays' }) }, { label: 'The insurer', value: aed(-b.insurer), note: day('insurer') },
      { label: 'The driver, agreed in writing', value: aed(-b.driver), note: day('driver') }, { label: 'Cost to the company', kind: 'total', ...(b.company == null ? { na: writtenOff(a) ? 'not known: what the car was worth is not entered here' : a.paid_by_others != null ? 'no bill of ours to set it against' : 'not known until the repair bill is entered' } : { value: aed(b.company), note: b.company < 0 ? 'more came back than the repair cost' : '' }) }]));
    if (a.paid_by_others != null) p.body.append(mustRead(`${esc(aed(a.paid_by_others))} more was paid straight to the garage by somebody else. It is not a cost of ours, so it is not in the sum.`));
  }
  if (!a.money.length) return;
  const t = tableFrom(a.money, [{ label: 'Day', key: 'on_day', render: (m) => esc(dayStr(m.on_day)) }, { label: 'From', key: 'kind', render: (m) => `${m.kind === 'driver' ? 'The driver' : 'The insurer'}${m.reference ? `<div class="dim">${esc(m.reference)}</div>` : ''}` },
    { label: 'Amount', key: 'amount', num: true, render: (m) => esc(aed(m.amount)) }, { label: 'State', key: 'state', render: (m) => `${esc(STATE[m.state] || m.state)}${m.approved_by ? `<div class="dim">approved by ${esc(whoName(m.approved_by))}</div>` : ''}` },
    { label: 'Entered by', key: 'entered_by', render: (m) => esc(whoName(m.entered_by)) }, { label: 'Action', render: (m) => act(m) }], { cards: true, cardLead: 'on_day' });
  function act(m) {
    if (m.state === 'counts' && mayRecordCost()) return `<button type="button" class="btn" data-do="undo" data-id="${m.id}">Undo it</button>`;
    if (m.state === 'waiting' && mayApprove()) return `<button type="button" class="btn" data-do="approve" data-id="${m.id}">Approve</button> <button type="button" class="btn" data-do="refuse" data-id="${m.id}">Turn it down</button>`;
    return none('nothing to do');
  }
  t.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-do]'); if (!btn) return; const m = a.money.find((x) => String(x.id) === btn.dataset.id); const tr = btn.closest('tr'); if (!m || !tr) return;
    t.querySelectorAll('.g-formrow').forEach((x) => x.remove()); const fr = el('tr', 'g-formrow'); const td = el('td'); td.colSpan = tr.children.length; fr.append(td); tr.after(fr); const cancel = () => fr.remove();
    const what = btn.dataset.do; const name = `${aed(m.amount)} from ${m.kind === 'driver' ? 'the driver' : 'the insurer'}`;
    const R = reasonForm(td, what === 'undo' ? { title: `Undo ${name}`, hint: 'A second line is written against it. Both stay on the list.', save: 'Undo it', done: redraw, cancel, send: (x) => sendCost('/api/costs/reverse', { ...x, id: m.id }) }
      : { title: `${what === 'approve' ? 'Approve' : 'Turn down'} ${name}`, save: what === 'approve' ? 'Approve it' : 'Turn it down', done: redraw, cancel, send: (x) => sendCost('/api/costs/approve', { ...x, id: m.id, answer: what === 'approve' ? 'approve' : 'refuse' }) });
    whoField(R.who); R.why.focus({ preventScroll: true });
  });
  p.body.append(t);
}

/* ── the driver's part ────────────────────────────────────────────────── */
function sharePanel(root, d, redraw) {
  const a = d.accident; const s = a.driver_share; const p = panel('Does the driver pay a part?', null, 'accident-share'); root.append(p.panel);
  const who = seesNames() ? s?.name || a.driver || 'The driver' : 'The driver';
  /* Not while he does pay one: the report can turn green after he was charged,
     and "No" over a charge that stands was the page hiding it. */
  const charged = s && s.decision === 'charge' && !s.given_back;
  if (a.fault === 'not_at_fault' && !charged) { p.body.append(note('No. The report is green, so our driver was not at fault.')); return; }
  if (a.fault === 'not_at_fault') p.body.append(note('The report is green now, so our driver was not at fault. His part still stands: undo it under Who bears it, and he gets it back.', 'warn'));
  if (!s) p.body.append(note(a.person_id == null ? 'Nobody is named as the driver, so nobody can be asked.' : 'Nobody has asked. The company bears it until somebody does.'));
  else {
    p.body.append(mustRead(s.decision == null ? `${esc(whoName(s.asked_by))} asked on ${esc(dayStr(s.asked_at))} that ${esc(who)} pays ${esc(aed(s.amount))}: ${esc(s.why)}. Nothing is on his account until another person decides.`
      : s.decision === 'charge' ? `${esc(whoName(s.decided_by))} decided on ${esc(dayStr(s.decided_at))} that ${esc(who)} pays ${esc(aed(s.amount))}: ${esc(s.decision_why || s.why)}.${s.given_back ? ' It was undone afterwards and the amount was given back to him.' : ''}`
      : `${esc(whoName(s.decided_by))} decided on ${esc(dayStr(s.decided_at))} that the company pays the ${esc(aed(s.amount))}: ${esc(s.decision_why || s.why)}.`));
  }
  if (a.voided) return;
  const bar = el('div', 'g-next'); const under = []; const add = (o) => { bar.append(o.b); under.push(o.under); };
  const standing = s && (s.decision == null || (s.decision === 'charge' && !s.given_back));
  if (!standing && a.person_id != null && mayCost()) add(opener(p.body, 'Ask that the driver pays a part', (f, shut) => {
    const amount = input(f, 'His part, AED', { mode: 'decimal', key: 'amount' }); const why = input(f, 'Why', { key: 'why' }); whoField(f);
    saveLine(f, { label: 'Send the question', path: '/api/accidents/share', cancel: shut, done: redraw, check: () => [digits(amount.value) ? null : 'Type the amount.', why.value.trim().length < 3 ? 'Say why he would pay it.' : null].filter(Boolean), body: () => ({ id: a.id, amount: amount.value.trim(), why: why.value.trim() }) });
  }, { key: 'share' }));
  if (s && s.decision == null && mayCharge()) add(opener(p.body, 'Decide it', (f, shut) => {
    const pick = choice(f, 'Who pays it', [{ code: 'charge', label: 'The driver pays it' }, { code: 'company', label: 'The company pays it' }], { key: 'decision', onPick: () => { pic.pick.parentElement.hidden = pick.value !== 'charge'; } });
    const why = input(f, 'Why', { key: 'why' }); const pic = proofField(f, { need: false, hint: 'A picture of what he signed. A charge is not saved without it.' }); pic.why.parentElement.hidden = true; pic.pick.parentElement.hidden = true; whoField(f);
    checkLine(f, { check: 'See what it will do', save: 'Save the decision', cancel: shut, show: effect, done: redraw,
      missing: () => [pick.value ? null : 'Say who pays it.', why.value.trim().length < 3 ? 'Say why, in a few words.' : null, pick.value === 'charge' && !pic.has() ? 'Add a picture of what he signed.' : null].filter(Boolean),
      ask: async (more) => { const sent = pick.value === 'charge' ? await pic.send() : {}; if (sent.error) return { error: sent.error };
        return sendCost('/api/accidents/share/decide', { share_id: s.id, decision: pick.value, why: why.value.trim(), receipt_sha: sent.receipt_sha || null, ...more }); } });
  }, { key: 'decide', primary: true }));
  if (bar.childElementCount) p.body.append(bar, ...under);
}

/* ── the repair ───────────────────────────────────────────────────────── */
function repairPanel(root, d, costs, redraw) {
  const a = d.accident; const p = panel('The repair', null, 'accident-repair'); root.append(p.panel);
  if (!a.visits.length) p.body.append(note('No garage visit is joined to this accident.'));
  else p.body.append(tableFrom(a.visits, [{ label: 'Came in', key: 'in_at', render: (v) => `<a class="ent" href="${href('garage-visit', v.id)}">${esc(dayStr(v.in_at))}</a>` }, { label: 'Garage', key: 'garage', render: (v) => or(v.garage, 'not decided yet') },
    { label: 'Work', key: 'work_type', render: (v) => esc(WORK_TYPE[v.work_type]?.label || '') }, { label: 'Now', key: 'state_label', render: (v) => esc(v.state_label || '') }, { label: 'Days', key: 'days', num: true },
    ...(costs ? [{ label: 'Cost with VAT', key: 'cost', num: true, render: (v) => (v.cost == null ? none(v.cost_waits != null ? `${aed(v.cost_waits)} waits for a second person` : 'no bill yet') : esc(aed(v.cost))) }] : [])], { cards: true, cardLead: 'in_at' }));
  if (!mayGarage() || a.voided) return;
  const bar = el('div', 'g-next'); let under = null;
  if (d.visits_to_join.length) { const o = opener(p.body, 'Join a garage visit', (f, shut) => { const v = select(f, 'Which visit', d.visits_to_join.map((x) => ({ code: String(x.id), label: `${dayStr(x.in_at)}, ${x.garage || 'garage not decided'}` })), { value: String(d.visits_to_join[0].id), key: 'visit_id' }); whoField(f);
    saveLine(f, { label: 'Join it', path: '/api/accidents/visit', cancel: shut, done: redraw, body: () => ({ id: a.id, visit_id: Number(v.value) }) }); }, { key: 'join' }); bar.append(o.b); under = o.under; }
  if (!a.visits.some((v) => v.open)) bar.append(Object.assign(el('a', `btn${a.visits.length ? '' : ' primary'}`, 'Send the car to a garage'), { href: href('garage-visit', 'new', a.plate, { accident: a.id }) }));
  if (bar.childElementCount) p.body.append(bar); if (under) p.body.append(under);
}

/* ── the papers ───────────────────────────────────────────────────────── */
function papersPanel(root, d, costs, redraw) {
  const a = d.accident; const p = panel('Photos and papers', null, 'accident-files'); root.append(p.panel);
  /* A police report names people and a claim paper states amounts; the server
     keeps each for the roles that may read it (api/accident_routes.js). */
  const kept = (x) => (x.kind === 'claim' && !costs) || (x.kind === 'police_report' && !seesNames());
  const list = d.attachments.filter((x) => !kept(x)); const hid = d.attachments.length - list.length;
  if (list.length) {
    const g = el('div', 'g-files');
    for (const x of list) {
      const url = `/api/accidents/attachment?${new URLSearchParams({ accident: a.id, sha256: x.sha256 })}`; const name = x.name || labelOf(ACCIDENT_FILES, x.kind) || 'File';
      const c = el(x.gone ? 'div' : 'a', 'g-file'); if (!x.gone) { c.href = url; c.target = '_blank'; c.rel = 'noopener'; }
      c.innerHTML = `${!x.gone && /^image\//.test(x.content_type || '') ? `<img src="${esc(url)}" alt="${esc(name)}" loading="lazy">` : `<span class="g-pdf">${x.gone ? 'No longer kept' : 'PDF'}</span>`}<b>${esc(name)}</b><span class="dim">${esc([labelOf(ACCIDENT_FILES, x.kind), dayStr(x.added_at)].filter(Boolean).join(', '))}</span>`;
      const img = c.querySelector('img'); if (img) img.onerror = () => img.replaceWith(el('span', 'g-pdf', 'Not shown here')); g.append(c);
    }
    p.body.append(g);
  } else if (!hid) p.body.append(note('No photo or paper has been added yet.'));
  if (hid) p.body.append(note(`${countOf(hid, 'file')} not shown to your role: a police report or a claim paper.`));
  if (!mayRecord() || a.voided) return;
  const o = opener(p.body, 'Add a photo or PDF', (f, shut) => fileForm(f, shut, { kinds: ACCIDENT_FILES, address: (q) => `/api/accidents/attachment?${new URLSearchParams({ accident: a.id, ...q })}`, done: redraw }), { key: 'file' });
  p.body.append(o.b, o.under);
}

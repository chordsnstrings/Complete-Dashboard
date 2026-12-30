/* ONE BOX FOR A PAGE, A DRIVER OR A PLATE (sidemenu.js opens it: the box at the
   top of the menu, the / key, or Ctrl+K). Loaded the first time it is opened.
   ─────────────────────────────────────────────────────────────────────────
   The audit of 2026-12-29: a driver could only be reached by way of the Drivers
   page's own box, and a page only by knowing which of eight sections it is in.

   THE NAMES ON SCREEN ARE NOT TOUCHED. A person who types "salary" is shown Driver
   pay and Monthly payroll under their own names: WORDS maps what people say to the
   pages that answer it, and is never shown. Every page is also found by its name
   and by the sentence under its title.

   Drivers and cars come from the two lists the forms already use, for whoever may
   read them; the server refuses the rest, and the box then says which list is not
   there rather than "nothing found".

   "WHO HAS THIS CAR?" IS ANSWERED IN THE BOX (OPS, 2026-12-30): with three cars or
   fewer left, the first of them says who has it, where it stands and offers the
   call, so the question that opened four pages needs none. A driver found by name
   has the same Call line. Who sees no phone number sees no such line. */
import { el, esc, dayStr } from './ui.js';
import { api, href, personAddr } from './data.js';
import { dialable } from './ui.js';
import { mayRing, contacts } from './reach.js';
import { icon } from './icons.js';
import { PLACES, placeOf } from './menu.js';
import { canOpenView } from './access.js';
import { peopleList } from './cost_ui.js';

export const WORDS = {
  salary: ['driver-pay', 'salary', 'pay-run'], wage: ['driver-pay', 'salary', 'pay-run'], payslip: ['driver-pay', 'pay-run'], commission: ['pay-rules', 'driver-pay'], bonus: ['pay-rules', 'driver-pay'],
  petrol: ['vehicle-costs', 'record-cost'], diesel: ['vehicle-costs', 'record-cost'], fuel: ['vehicle-costs', 'record-cost'], electricity: ['charging'], charger: ['charging'], wallet: ['charging', 'settlement/cash'], topup: ['charging'], kwh: ['charging'],
  toll: ['salik', 'salik/doubtful', 'salik-statement'], gate: ['salik', 'salik/doubtful'], police: ['fine'], radar: ['fine'], ticket: ['fine'], penalty: ['fine'], traffic: ['fine'],
  crash: ['accidents'], damage: ['accidents', 'handover'], insurance: ['compliance', 'accidents'], claim: ['accidents'], repair: ['garage', 'service-due'], workshop: ['garage'], mechanic: ['garage'], maintenance: ['service-due', 'garage'], oil: ['service-due'],
  tyre: ['parts', 'service-due'], tire: ['parts', 'service-due'], stock: ['parts'], broken: ['off-road', 'garage'], idle: ['off-road', 'optimise'], parked: ['off-road', 'optimise', 'live'],
  visa: ['hr-roster', 'compliance'], passport: ['hr-roster'], emirates: ['hr-roster'], licence: ['hr-roster', 'compliance'], license: ['hr-roster', 'compliance'], permit: ['hr-roster', 'compliance'], expired: ['compliance', 'hr-roster'], expiry: ['compliance', 'hr-roster'], renew: ['compliance', 'hr-roster'],
  registration: ['compliance', 'record-car'], mulkiya: ['compliance', 'record-car'], holiday: ['leave'], vacation: ['leave'], sick: ['leave'], absent: ['leave', 'online-time'], resign: ['leavers', 'end-of-service'], quit: ['leavers', 'end-of-service'], fired: ['leavers', 'end-of-service'], gratuity: ['end-of-service'], final: ['end-of-service'],
  hire: ['driver-sheet', 'retention'], new: ['driver-sheet', 'add-car', 'retention'], recruit: ['driver-sheet'], loan: ['advances', 'advance'], borrow: ['advances', 'advance'], deduct: ['advance', 'advances'], limit: ['policy'],
  accept: ['deposits', 'cash-taken'], taken: ['cash-taken', 'deposits'], block: ['cash-stop'], stop: ['cash-stop', 'off-road'], collect: ['settlement/cash', 'deposits'], debt: ['settlement/cash', 'settlement/receivables', 'advances'], owe: ['settlement/receivables', 'settlement/cash', 'suppliers'], owes: ['settlement/receivables', 'settlement/cash'], money: ['where', 'deposits', 'settlement/cash'], deposit: ['deposits', 'bank-match'], safe: ['cash-box'], petty: ['cash-box'],
  transfer: ['bank-match', 'payouts'], iban: ['pay-run', 'bank-match'], statement: ['income', 'receipts', 'salik-statement'], bill: ['record-cost', 'hotel-invoices', 'suppliers'], invoice: ['hotel-invoices', 'make-invoice', 'record-cost'], receipt: ['receipts', 'record-cost'], vendor: ['suppliers'], expense: ['vehicle-costs', 'record-cost', 'cost-types'], spend: ['vehicle-costs', 'record-cost'],
  profit: ['income', 'profit-car', 'profit-driver'], loss: ['income', 'profit-car'], pnl: ['income'], sales: ['income', 'revenue', 'finance'], turnover: ['income', 'revenue'], earnings: ['income', 'revenue', 'driver-pay'], tips: ['income', 'finance'], refund: ['income', 'finance'], uber: ['revenue', 'platforms', 'payouts'], bolt: ['revenue', 'platforms'], yango: ['revenue', 'platforms'],
  map: ['live', 'optimise'], gps: ['feeds', 'live'], location: ['live'], tracker: ['feeds'], camera: ['safety'], black: ['unauthorized', 'to-review', 'recovered-trip'], illegal: ['unauthorized', 'to-review'], offline: ['unauthorized', 'online-time'], stolen: ['unauthorized'], customer: ['complaints', 'corporate'], passenger: ['complaints', 'corporate'], guest: ['corporate'], forgot: ['complaints'], phone: ['complaints', 'send-text'],
  speed: ['safety'], speeding: ['safety'], harsh: ['safety'], best: ['top-performers'], worst: ['low-performers'], weak: ['low-performers'], lazy: ['low-performers'], late: ['online-time'], hours: ['online-hours'], login: ['settings', 'online-time'], password: ['settings'], token: ['settings'], credential: ['settings'],
  duplicate: ['same-person'], double: ['same-person'], merge: ['same-person', 'identity'], budget: ['month-target', 'target'], goal: ['target', 'month-target'], plan: ['shift-plan', 'month-target'], roster: ['roster', 'shift-plan'], schedule: ['shift-plan'], timetable: ['shift-plan'], shift: ['shift-plan'],
  lock: ['tesla-control'], unlock: ['tesla-control'], battery: ['car-health', 'charging'], range: ['car-health'], tesla: ['car-health', 'tesla-control'], sms: ['send-text', 'messages'], whatsapp: ['send-text', 'messages'], message: ['messages', 'send-text', 'driver-questions'], cancel: ['cancellations'], reject: ['cancellations'], flight: ['airport'], arrival: ['airport'],
  excel: ['import-sheet', 'driver-sheet'], upload: ['import-sheet', 'driver-sheet'], csv: ['import-sheet'], history: ['provenance', 'trips'], trip: ['trips', 'unauthorized'], ride: ['trips'], job: ['trips', 'to-do'], task: ['to-do'], swap: ['handover'], key: ['handover', 'settings'], buy: ['add-car', 'parts'], sell: ['cars-sold'], sold: ['cars-sold'], staff: ['office-staff'], office: ['office-staff', 'cash-box'], missing: ['missing', 'coverage'],
};
const flat = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const tight = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** The pages a reader may open that answer what was typed, the closest first. */
export function findPages(typed, may = (p) => canOpenView(p.view, p.param || '', p.param || '')) {
  const n = flat(typed); if (!n) return [];
  const said = new Map(); const toks = n.split(' ');
  for (const [w, ids] of Object.entries(WORDS)) if (toks.some((t) => t === w || t === `${w}s` || (t.length >= 4 && w.startsWith(t)))) ids.forEach((id, i) => said.set(id, Math.max(said.get(id) || 0, 50 - i)));
  return PLACES.map((id) => placeOf(id)).filter((p) => p && may(p)).map((p) => {
    const l = flat(p.label); const each = toks.every((t) => l.split(' ').some((w) => w.startsWith(t)));
    const score = l === n ? 100 : l.startsWith(n) ? 90 : each ? 80 : l.includes(n) ? 60 : said.get(p.id) || (n.length >= 3 && toks.every((t) => flat(p.sub).includes(t)) ? 10 : 0);
    return { ...p, score };
  }).filter((p) => p.score > 0).sort((a, b) => b.score - a.score);
}
/** People and plates: every word typed starts a word of the name; a plate by any part of it. */
export const findPeople = (people, typed) => { const t = flat(typed).split(' ').filter(Boolean); if (!t.length) return [];
  return people.filter((p) => { const w = flat(p.name).split(' '); return t.every((x) => w.some((y) => y.startsWith(x))); })
    .sort((a, b) => Number(flat(b.name).startsWith(t[0])) - Number(flat(a.name).startsWith(t[0])) || a.name.localeCompare(b.name)); };
export const findCars = (cars, typed) => { const t = tight(typed); if (t.length < 2) return [];
  return cars.filter((c) => tight(c.plate).includes(t)).sort((a, b) => Number(tight(b.plate).startsWith(t)) - Number(tight(a.plate).startsWith(t)) || String(a.plate).localeCompare(String(b.plate))); };

let CARS = null;
const carList = () => { CARS = CARS || api('/api/cars/form').then((d) => (d?.cars || []).filter((c) => c.plate)); return CARS.catch((e) => { CARS = null; throw e; }); };
const MANY = 6; const FEW = 3; const ASK_MS = 250;
const span = (m) => (m < 1 ? 'now' : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`);
/** What the box says of one car, as lines: [address, sign, words, small words]. Pure, for the test. */
export function carAnswer(k, phone = null) {
  if (!k) return []; const w = k.who || {}; const out = [];
  /* With its day: "has it" of a signature nine days old is another thing than of this morning. */
  const how = [w.how, w.since ? `${dayStr(w.since.slice(0, 10))} at ${w.since.slice(11, 16)}` : ''].filter(Boolean).join(', '); const sure = w.strength === 'strong';
  const has = w.left_us ? `${w.name} had it last, and has left us` : sure ? `${w.name} has it` : `${w.name}, most likely`;
  if (w.person_id) out.push([href('driver', personAddr(w.person_id)), 'contact', has, how]);
  /* A name on a booking that belongs to no driver record: said, with no page to open. */
  else out.push([href('vehicle', k.plate), 'contact', w.office ? 'The office has it' : w.name ? has : 'Nobody has it, as far as we know', how]);
  if (k.place) out.push([href('live', 'day', k.plate), 'map-pinned', k.place.name ? `Seen at ${k.place.name}` : 'Its place on the map', span(k.place.age_min)]);
  if (w.person_id && phone) out.push([`tel:${phone}`, 'phone', `Call ${w.name}`, phone]);
  return out;
}
let box = null;

export function openFinder({ mini = false, typed = '', go = false } = {}) {
  if (box) { box.querySelector('input').focus(); return; }
  const back = document.activeElement;
  box = el('div', `finder${mini ? ' mini' : ''}`); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Find a page, a driver or a car');
  box.innerHTML = `<div class="fi-b"><label class="fi-i">${icon('search')}<input type="text" placeholder="Page, driver or plate" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="fiList" aria-autocomplete="list" aria-label="Page, driver or plate"></label><div id="fiList" class="fi-l" role="listbox" aria-label="What was found"></div><p class="fi-s" role="status"></p></div>`;
  document.body.append(box);
  const input = box.querySelector('input'), list = box.querySelector('.fi-l'), says = box.querySelector('.fi-s');
  let people = null, cars = null, wrong = [], at = -1, turn = 0; let phones = null; const known = new Map(); let soon = null;
  const mayPeople = canOpenView('driver'), mayCars = canOpenView('vehicle');
  const shut = () => { if (!box) return; box.remove(); box = null; removeEventListener('hashchange', shut); back?.focus?.({ preventScroll: true }); };
  const opts = () => [...list.querySelectorAll('a')];
  const pick = (i) => { const all = opts(); at = all.length ? (i + all.length) % all.length : -1; all.forEach((a, j) => { a.setAttribute('aria-selected', String(j === at)); a.classList.toggle('on', j === at); }); if (at >= 0) { input.setAttribute('aria-activedescendant', all[at].id); all[at].scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant'); };
  const group = (name, rows, more) => { if (!rows.length) return; const g = el('div', 'fi-g'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', name); g.append(el('p', null, esc(name))); g.append(...rows); if (more > 0) g.append(el('p', 'fi-m', `${more} more. Type a little more of the name.`)); list.append(g); };
  const line = (to, ic, label, sub) => { const a = el('a', null, `<span class="ic">${icon(ic)}</span><span class="fi-t">${esc(label)}</span>${sub ? `<span class="fi-w">${esc(sub)}</span>` : ''}`); a.href = to; a.id = `fi-${++turn}`; a.setAttribute('role', 'option'); a.tabIndex = -1; return a; };
  const draw = (keep = false) => {
    const was = at; const v = input.value; list.innerHTML = '';
    if (!v.trim()) { says.textContent = 'Type what you look for. Everyday words work too: salary, toll, crash.'; pick(-1); return; }
    const pg = findPages(v), pe = findPeople(people || [], v), ca = findCars(cars || [], v);
    const pages = () => group('Pages', pg.slice(0, MANY).map((p) => line(href(p.view, p.param), p.ic, p.label, p.sec)), 0);
    const strong = pg.length && pg[0].score >= 40; if (strong) pages();
    const ring = (id) => dialable(phones?.people.get(Number(id))?.phone);
    group('Drivers', pe.slice(0, MANY).flatMap((p, i) => { const a = line(href('driver', personAddr(p.person_id)), 'contact', p.name); const n = i === 0 && pe.length <= FEW && ring(p.person_id); return n ? [a, line(`tel:${n}`, 'phone', `Call ${p.name}`, n)] : [a]; }), pe.length - MANY);
    const first = ca.length && ca.length <= FEW && !ca[0].left ? ca[0].plate : null; const got = first ? known.get(first) : null;
    group('Cars', ca.slice(0, MANY).flatMap((c) => [line(href('vehicle', c.plate), 'car-front', c.plate, [c.name, c.left ? 'no longer ours' : null].filter(Boolean).join(', ')), ...(got && c.plate === first ? carAnswer(got, ring(got.who?.person_id)).map((x) => line(...x)) : [])]), ca.length - MANY);
    clearTimeout(soon); if (first && !known.has(first)) soon = setTimeout(() => { known.set(first, null); api(`/api/cars/known?plate=${encodeURIComponent(first)}`, { cache: 'no-store' }).then((k) => { known.set(first, k); if (box && input.value === v) draw(true); }).catch(() => {}); }, ASK_MS);
    if (!strong) pages();
    const n = opts().length; const wait = (mayPeople && !people && !wrong.includes('drivers')) || (mayCars && !cars && !wrong.includes('cars'));
    says.textContent = [n ? '' : wait ? 'Looking.' : 'Nothing here has that name.', wrong.length ? `The list of ${wrong.join(' and ')} could not be read just now.` : ''].filter(Boolean).join(' ');
    pick(n ? (keep === true && was > 0 && was < n ? was : 0) : -1);
  };
  input.addEventListener('input', () => draw());
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); shut(); } else if (e.key === 'ArrowDown') { e.preventDefault(); pick(at + 1); } else if (e.key === 'ArrowUp') { e.preventDefault(); pick(at - 1); }
    else if (e.key === 'Enter') { const a = opts()[at]; if (a) { e.preventDefault(); a.click(); } } else if (e.key === 'Tab') { e.preventDefault(); }
  });
  box.addEventListener('pointerdown', (e) => { if (e.target === box) shut(); });
  list.addEventListener('click', (e) => { const a = e.target.closest('a'); if (a && !(e.metaKey || e.ctrlKey || e.shiftKey)) { const same = a.getAttribute('href') === location.hash; if (same) shut(); } });
  addEventListener('hashchange', shut);
  input.value = typed; draw(); input.focus();
  if (go) opts()[at]?.click();
  /* The two lists, once each; a list this reader may not read is not asked for. */
  if (mayPeople) peopleList().then((l) => { people = l; if (!l.length) wrong.push('drivers'); if (box) draw(); });
  if (mayRing()) contacts().then((b) => { phones = b; if (box) draw(true); }).catch(() => {});
  if (mayCars) carList().then((l) => { cars = l; if (box) draw(); }).catch(() => { wrong.push('cars'); if (box) draw(); });
}

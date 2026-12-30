/* WHAT THE APP PUT INTO A BOX, AND THAT IT DID.
   ─────────────────────────────────────────────────────────────────────────
   FIX-STATUS OPSDAY, 2026-12-30. A handover was typed from nothing beside a car
   whose last driver, kilometers and battery were all on record, and an accident
   asked for a driver the bookings name. The app now fills in what it knows. That
   is only safe with four rules, and this file is the one place they are kept:

   · A value the app filled in says so under its box, and from where. The line goes
     the moment a person changes the value: then it is theirs.
   · What a person typed or chose is never written over, whatever is found later.
     Emptying a box is an answer too.
   · What the app is not sure of is marked "Likely".
   · What is not known leaves the box empty and says why, and a value the app had
     put in for another car goes out with it.

   fillBox(control, { set, own }) watches one control in its field. The control may
   be a box one types in, or a list (typelist.js): both send `input` or `change`
   when a person uses them, and neither does when a value is set from here. */
import { el, esc, dayStr, dateStr } from './ui.js';
import { read } from './garage_ui.js';
import { cap1, plainDays } from './cost_ui.js';

export function fillBox(control, { set = null, own = false, form = control.closest('.depform') } = {}) {
  const wrap = control.closest('.depfield'); const says = el('p', 'fl-say'); says.setAttribute('role', 'status'); says.hidden = true; says.dataset.fx = 'keep'; wrap.append(says);
  const put = set || ((v) => { control.value = v; }); let mine = null; let typed = own; let tag = null; let likely = false; let sure = false;
  const words = (html, cls = '') => { says.className = `fl-say${cls}`; says.innerHTML = html || ''; says.hidden = !html; };
  const drop = () => { mine = null; tag = null; likely = false; sure = false; };
  const same = () => mine != null && control.value === mine;
  /* Caught on the way down: the box of a list keeps its own events to itself. */
  const used = (e) => { if (e.target.closest?.('.fl-say')) return;
    /* Touched and left as the app put it: agreed to, and still the app's. As the
       person's own it stayed, words and all, when another car was chosen. */
    if (same()) { sure = true; return; }
    typed = true; if (mine != null) drop(); words(''); };
  wrap.addEventListener('input', used, true); wrap.addEventListener('change', used, true);
  return {
    get typed() { return typed; },
    /** Whose number it still is ('cabman', 'fms'), or null once a person changed it. */
    get source() { return same() ? tag : null; },
    /** A likely value nobody has agreed to yet. */
    get unsure() { return same() && likely && !sure; },
    /** Fill it in, unless a person did. `confirm` adds a button that says they agree. */
    put(value, html, { from = null, maybe = false, confirm = null } = {}) {
      if (typed) return false; put(String(value)); mine = control.value; tag = from; likely = maybe; sure = false; words(html, maybe ? ' fl-likely' : '');
      if (confirm) { const b = el('button', 'btn', confirm); b.type = 'button'; b.dataset.do = 'agree'; b.onclick = () => { sure = true; b.remove(); form?.dispatchEvent(new Event('input')); }; says.append(' ', b); }
      return true;
    },
    /** Nothing to fill in: the reason, or what is known beside the box. */
    say(html) { if (typed) { if (control.value === '') words(html); return; } if (mine != null) { if (same()) put(''); drop(); } words(html); },
  };
}

/** The minute to ask about, from a box with a day and a time: null for now. Ten
    minutes is a form being filled in, not a time in the past. */
export const pastOf = (v) => (v && Date.parse(`${v}:00+04:00`) < Date.now() - 6e5 ? v : null);
/** What the app knows of a car, now or at that minute. */
export const askCar = (plate, past = null) => read(`/api/cars/known?plate=${encodeURIComponent(plate)}${past ? `&at=${encodeURIComponent(past)}` : ''}`)
  .catch((e) => { throw new Error(String(e.message).replace(/^\d{3} [a-z_]+: /, '')); });

/* ── the driver a car was with (api/car_known.js, src/toll_match.js) ─────── */
const moment = (s) => (s ? `${dayWords(s.slice(0, 10))} at ${s.slice(11, 16)}` : '');
const dayWords = (d) => (d.slice(0, 4) === String(new Date().getFullYear()) ? dayStr(d) : dateStr(d));
/* How the driver was found, as the second half of a sentence. */
const because = (how) => { const t = plainDays(String(how || '')).replace(/^He had signed/, 'they had signed').replace(/\.$/, ''); return t ? `${t[0].toLowerCase()}${t.slice(1)}` : 'the app found nothing more'; };

/** Put who had the car into a list of drivers. `w` is `who` of /api/cars/known.
    `ask`: what to do where nobody is known. `confirm`: a likely driver counts only
    when somebody agrees. */
export function fillDriver(F, control, w, { ask = 'Choose the driver.', confirm = null, not = null, add = null } = {}) {
  const but = `${w.but ? ` ${esc(plainDays(w.but))}` : ''}${w.left_us ? ' They have left us since.' : ''}`;
  if (w.office) { F.say(`The office has had it since ${esc(moment(w.since))}. Leave this empty if that is right.`); return; }
  if (w.person_id == null) {
    const names = (w.candidates || []).map((c) => c.name).filter(Boolean);
    F.say(w.strength === 'choose' ? `${names.length > 1 ? `It may be ${esc(names.join(' or '))}. ` : ''}${esc(cap1(because(w.how)))}. ${ask}`
      : w.name ? `The app found ${esc(w.name)} (${esc(because(w.how))}), who is on no driver record here. ${ask}` : `${esc(cap1(because(w.how)))}. ${ask}`); return;
  }
  if (not && String(w.person_id) === String(not)) { F.say(`${esc(w.name)} has had it already, says the app: ${esc(because(w.how))}. ${ask}`); return; }
  /* A driver the list does not hold is still the driver the app found (fine.js). */
  if (add) add(w.person_id, w.name || `driver ${w.person_id}`); else if (![...control.options].some((o) => o.value === String(w.person_id))) { const o = el('option', null, esc(w.name || `driver ${w.person_id}`)); o.value = String(w.person_id); control.append(o); }
  const sure = w.strength === 'strong'; const from = w.since && sure ? `Filled in from the handover of ${esc(moment(w.since))}.` : w.since ? `Filled in from ${esc(because(w.how))}, ${esc(moment(w.since))}.` : `Filled in, because ${esc(because(w.how))}.`;
  F.put(w.person_id, sure ? `${from}${but}` : `<b>Likely, not sure.</b> ${from}${but}`, { maybe: !sure, confirm: sure ? null : confirm });
}

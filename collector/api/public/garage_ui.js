/* THE GARAGE'S SHARED PIECES: one form style, one "who is recording this",
   one way to send a change, and one wording for a date, a lateness and a
   battery reading.
   ─────────────────────────────────────────────────────────────────────────
   Off the road (offroad.js) and a visit (garagevisit.js) both record, and a
   rule tightened on one screen and left loose on the other is the defect
   entry_form.js was written to end. So the parts they share are here, and the
   two pages are layout around them.

   WHO RECORDED IT follows the ledger's rule (deposit_core.js recorders()):
   signed in, the person signed in, with nothing to pick; otherwise one of the
   four supervisors, named once and remembered for the session.

   READS ARE NEVER A KEPT COPY. api() answers a plain GET from this browser's
   last copy and redraws the page when the live answer differs (swr.js). On a
   page with a form that would paint yesterday's garage first and then wipe
   what a person was typing, so every read here says no-store. */
import { el, esc, note, countOf, dayStr, dayField } from './ui.js';
import { api } from './data.js';
import { post, canDo, levelOf } from './access.js';
import { withheldSentence } from './access_model.js';
import { dubaiDay, dubaiClock } from './tz.js';
import { recorders, defaultRecorder, recorderLabel } from './deposit_core.js';
import { typeable } from './typelist.js';

export const read = (path) => api(path, { cache: 'no-store' });

/* What a garage bill says is its own class (access_model.js GAR). The server
   leaves the figures out; the page says so rather than drawing an empty box. */
export const seesCosts = () => levelOf('GAR') === 'F';
export const costsWhy = () => withheldSentence('GAR', { level: levelOf('GAR') === 'A' ? 'A' : '' });
export const mayRecord = () => canDo('garage.record');
export const mayCost = () => canDo('garage.cost') && seesCosts();
/* A name the server left out is not a car nobody looks after: the reason given
   is the true one. */
export const seesNames = () => levelOf('ID') === 'F';
export const HIDDEN = 'not shown to your role';
export const noName = (none) => (seesNames() ? none : HIDDEN);
/* The same for a garage's phone (CT) and for where a place is (LOC). The server
   sends null for each, and null read as a number is 0: a finance manager's map
   link opened the sea off Africa (0, 0) until 2026-12-25. */
export const seesPhones = () => levelOf('CT') === 'F';
export const seesPlaces = () => levelOf('LOC') === 'F';

/* ── sending a change ─────────────────────────────────────────────────────
   { ok, … } or { error }. post() adds the sign-in header and asks the person
   to confirm it is them when the server wants that; a refusal carries the
   server's own sentence, never "400". */
export async function send(path, body) {
  try { return { ok: true, ...(await post(path, body)) }; } catch (e) {
    const b = e.body || {};
    const said = [].concat(b.refused || [], b.detail || b.why || []).filter(Boolean).join(' ');
    /* `lost`: no answer came, so nobody knows if it was written. The same change
       may be sent again and is answered by the first (data.js sendOnce). */
    return { error: said || e.message || 'It was not saved. Try again.', ...(e.lost ? { lost: true } : {}) };
  }
}

/* ── who is recording ─────────────────────────────────────────────────── */
let BY = null;
export const recorder = () => defaultRecorder() || BY;
/* The chips, or nothing at all when somebody is signed in. A page can hold
   several forms and there is ONE person at the keyboard: a name pressed on one
   form is the name on all of them, and what another form had checked as the
   person before is checked again. The approval of the fines showed Ahsan while it
   was sent as Haseeb, who had been pressed two forms up (2026-12-29). */
export function whoField(form, label = 'Recorded by') {
  if (defaultRecorder()) return;
  const w = field(form, label);
  const chips = el('div', 'depchips');
  for (const s of recorders()) {
    const b = el('button', `depchip${BY === s ? ' on' : ''}`, esc(recorderLabel(s)));
    b.type = 'button'; b.dataset.by = s; b.setAttribute('aria-pressed', String(BY === s));
    b.onclick = () => {
      BY = s;
      for (const c of document.querySelectorAll('.depchips [data-by]')) { const on = c.dataset.by === s; c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on)); }
      for (const f of new Set([...document.querySelectorAll('.depchips [data-by]')].map((c) => c.closest('.depform')))) f?.dispatchEvent(new Event('input'));
    };
    chips.append(b);
  }
  w.append(chips);
}

/* ── fields: the deposit form's own look (app.css .dep*), 44px targets ─── */
let seq = 0;
export function field(form, label, { hint = null, wide = false, key = null } = {}) {
  const w = el('div', `depfield${wide ? ' g-wide' : ''}`);
  const l = el('label', 'deplabel', esc(label));
  if (key) w.dataset.field = key;
  w.append(l);
  if (hint) w.append(el('div', 'depnote', esc(hint)));
  form.append(w);
  /* A label a finger can press, and a name a screen reader can say. */
  w.bind = (input) => { seq += 1; input.id = `g-f${seq}`; l.htmlFor = input.id; w.append(input.type === 'date' ? dayField(input) : input); return input; };
  return w;
}
export function input(form, label, { type = 'text', value = '', mode = null, placeholder = '', max = null, min = null, list = null, ...o } = {}) {
  const w = field(form, label, o); const i = el('input', 'depinput');
  i.type = type; if (value != null) i.value = value; if (mode) i.inputMode = mode; if (placeholder) i.placeholder = placeholder;
  if (max) i.max = max; if (min) i.min = min; if (list) i.setAttribute('list', list);
  return w.bind(i);
}
export function area(form, label, { value = '', placeholder = '', ...o } = {}) {
  const i = el('textarea', 'depinput'); i.rows = 2; i.maxLength = 600; i.value = value || ''; i.placeholder = placeholder;
  return field(form, label, { wide: true, ...o }).bind(i);
}
const LONG = 15;
export function select(form, label, options, { value = '', ...o } = {}) {
  const s = el('select', 'depinput');
  s.innerHTML = options.map((x) => `<option value="${esc(x.code)}">${esc(x.label)}</option>`).join('');
  s.value = value == null ? '' : String(value);
  field(form, label, o).bind(s);
  /* A long list is one to type in: the cars, the drivers, the kinds of cost. */
  return options.length > LONG ? typeable(s, { hint: 'Type a part of it' }) : s;
}
/* A choice of a few, as chips: nothing is chosen until a person chooses. */
export function choice(form, label, options, { value = null, onPick = null, ...o } = {}) {
  const w = field(form, label, { wide: true, ...o }); const box = el('div', 'depchips');
  const out = { value, box, wrap: w, pick(v) { out.value = v; for (const c of box.children) { c.classList.toggle('on', c.dataset.code === v); c.setAttribute('aria-pressed', String(c.dataset.code === v)); } if (onPick) onPick(v); } };
  for (const x of options) {
    const b = el('button', `depchip${x.code === value ? ' on' : ''}`, esc(x.label));
    b.type = 'button'; b.dataset.code = x.code; b.setAttribute('aria-pressed', String(x.code === value));
    b.onclick = () => out.pick(x.code); box.append(b);
  }
  w.append(box);
  return out;
}
/* Digits with at most two decimals, or null; zero is a real answer here (a
   line can be all labour), which deposit_core's parseAmount refuses. */
export const digits = (s) => {
  const t = String(s ?? '').trim().replace(/,/g, '');
  return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : null;
};
/* The save line of every form: what is missing in words, one button, and the
   server's refusal where the eye already is. `check` returns the sentences for
   what is missing; `body` the request; `done` runs after a save. */
export function saveLine(form, { label, path, check = () => [], body, done, cancel = null, extra = null }) {
  const says = el('div', 'depverdict'); says.setAttribute('role', 'status');
  const row = el('div', 'depactions'); const save = el('button', 'btn primary', esc(label)); save.type = 'button';
  row.append(save); if (extra) row.append(extra);
  if (cancel) { const c = el('button', 'btn', 'Cancel'); c.type = 'button'; c.onclick = cancel; row.append(c); }
  form.append(says, row);
  save.onclick = async () => {
    says.innerHTML = '';
    const missing = [...check(), ...(recorder() ? [] : ['Say who is recording this.'])];
    if (missing.length) { says.append(note(missing.join(' '), 'warn')); return; }
    save.disabled = true;
    const out = await send(path, { ...body(), by: recorder() });
    if (!form.isConnected) return;
    save.disabled = false;
    if (out.error) { says.append(note(out.error, 'err')); return; }
    await done(out);
  };
  return { save, says };
}

/* ── words for days ───────────────────────────────────────────────────── */
export const today = () => dubaiDay();
/* From noon, so adding days can never cross a midnight (timezone.test). */
export const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const between = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
/* A Dubai wall clock for a date-and-time box, and back to an instant: the box
   has no zone of its own, and the browser's is not the fleet's. */
export const localBox = (v = new Date()) => { const d = v instanceof Date ? v : new Date(v); return Number.isNaN(d.getTime()) ? '' : `${dubaiDay(d)}T${dubaiClock(d).hhmm}`; };
export const fromBox = (s) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(s || '')) ? new Date(`${s}:00+04:00`).toISOString() : null);

/* When it is due back: late in words and colour, never colour alone. */
export function dueHtml(day, { open = true, none = 'No date given' } = {}) {
  if (!day) return `<span class="g-none">${esc(none)}</span>`;
  const n = between(day, today());
  if (!open) return esc(dayStr(day));
  if (n > 0) return `<span class="g-bad">${esc(`${dayStr(day)}, ${countOf(n, 'day')} late`)}</span>`;
  return `${esc(dayStr(day))}${n === 0 ? ', today' : n === -1 ? ', tomorrow' : ''}`;
}
/* How old a reading is. Tesla's readings are the car's own, hours or days old
   (schema_v149.sql: 27 of 79 were over a day old), so an old one says so. */
export function ageWords(at) {
  const h = (Date.now() - Date.parse(at)) / 36e5;
  if (!Number.isFinite(h)) return null;
  if (h < 1) return 'read within the hour';
  return h < 48 ? `read ${countOf(Math.round(h), 'hour')} ago` : `read ${countOf(Math.floor(h / 24), 'day')} ago`;
}
export const isOld = (at) => (Date.now() - Date.parse(at)) / 36e5 > 24;
/* Low is under 15%, as the server counts it (api/tesla_fleet_routes.js, which
   this file cannot import): at exactly 15 the two pages used to disagree. */
export const BATTERY_LOW = 15;
/* A Tesla's battery beside its age: old is said in words, low in colour and a
   word. A car that never answered has no reading, which is not an empty one. */
export function batteryHtml(t) {
  if (!t) return '';
  /* The board sends the level alone; a full Tesla record holds it in battery. */
  const level = t.battery != null && typeof t.battery === 'object' ? t.battery.level : t.battery;
  /* A reading can come without a level; that car did answer. */
  if (level == null) return `<span class="g-none">${t.read_at ? 'not in its last reading' : 'never answered'}</span>`;
  const lv = Math.round(Number(level)); const old = isOld(t.read_at);
  const flat = t.tyres_warn === 'hard' ? '<div class="g-bad">a tyre is very low</div>' : '';
  return `${Number(level) < BATTERY_LOW ? `<span class="g-bad">${lv}%, low</span>` : `${lv}%`}<div class="dim">${esc(ageWords(t.read_at) || 'no time on it')}${old ? ', an old reading' : ''}</div>${flat}`;
}

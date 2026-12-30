/* MY SHIFT: the first thing on To do for whoever runs the shift (todo.js).
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, the operations steps of 2026-12-30. Measured first: a person
   on shift looked at eight pages to learn what needs doing now (25 seconds,
   eight times a day), and told the next one by word of mouth. So:

     THE NOTE FROM THE SHIFT BEFORE, on top until somebody says it was read,
     with what was open then beside what is open now;
     SIX NUMBERS, each the way to its own list: who is late against their own
     start, which cars are free, which stand with no reason, which trips to ask
     about, which complaints are due, whose Uber cash trips to block;
     THE END OF THE SHIFT: the app writes down what is still open, the person
     adds a line.

   NO SECOND COUNT. Every number is the line To do has already
   (api/todo_sources.js) and opens the list that line opens; a line shown here is
   not repeated further down. A list that did not answer says so in its own
   place, and so does one that cannot be sure (`say`: Uber's feed is behind): a
   nought there would be read as "nobody is late". */
import { el, esc, panel, note, dayStr, timeStr } from './ui.js';
import { href, api } from './data.js';
import { canDo, canOpenView } from './access.js';
import { whoField, recorder, area } from './garage_ui.js';
import { checkLine, mustRead, reasonForm, sendCost, whoName } from './cost_ui.js';
import { placeOf } from './todo_words.js';

/** Whose first page this is. */
export const SHIFT_JOBS = Object.freeze(['OPS', 'DSP']);
/** The rights a note asks for (api/access/manifest.json). */
export const mayWrite = () => ['desk.record', 'garage.record', 'finding.own'].some(canDo);

const n_ = (n) => n.toLocaleString('en-US');
const since = (l) => { const d = l.map((x) => x.oldest).filter(Boolean).sort()[0]; return d ? `the oldest since ${dayStr(d)}` : ''; };
const parts = (l, words) => l.map((x) => (words[x.key] ? `${n_(x.count)} ${words[x.key]}` : '')).filter(Boolean).join(', ');
/* key, the name, the lines it adds up, the list that has to have answered, the
   page behind it when nothing waits, whose it is, and what stands under it. */
const TILES = [
  { key: 'late', name: 'Late and not seen', lines: ['late_now'], list: 'late_now', page: ['online-time'], jobs: ['OPS', 'DSP'], sub: (l) => l[0].note, none: 'nobody is past their own start' },
  { key: 'free', name: 'Cars free now', lines: ['free_cars'], list: 'free_cars', page: ['shift-plan'], jobs: ['OPS', 'DSP'], sub: (l) => l[0].note, none: 'every car that can go out has a driver' },
  { key: 'idle', name: 'Cars standing, no reason given', lines: ['off_road_no_reason'], list: 'off_road', page: ['off-road'], jobs: ['OPS'], sub: since, none: 'every standing car has its reason' },
  { key: 'trips', name: 'Trips to ask about', lines: ['unauthorized_review', 'unauthorized_answer', 'unauthorized_decide'], list: 'unauthorized', page: ['to-review'], jobs: ['OPS'],
    sub: (l) => parts(l, { unauthorized_review: 'to look at', unauthorized_answer: 'without an answer', unauthorized_decide: 'to decide' }), none: 'no unauthorized trip waits' },
  { key: 'complaints', name: 'Complaints due', lines: ['desk-late', 'desk-today'], list: 'desk', page: ['complaints'], jobs: ['OPS', 'DSP'], sub: (l) => parts(l, { 'desk-late': 'late', 'desk-today': 'for today' }), none: 'none is due' },
  { key: 'block', name: 'Uber cash trips to block', lines: ['cash-stop:block'], list: 'cash-stop', page: ['cash-stop'], jobs: ['OPS', 'DSP'], sub: () => 'drivers holding too much cash', none: 'nobody holds too much cash' },
];

/** The tiles of these jobs over the lines of To do. Pure. `roles` empty: a
    visitor who has not said which job is theirs is shown all six.
      { key, name, count, sub, to: [page, param, sub], ask, state } where state is
      'late' (something of it is late), 'open', 'none' or 'unread'. */
export function shiftTiles({ items = [], failed = [] }, roles = []) {
  const mine = roles.filter((r) => SHIFT_JOBS.includes(r)); const quiet = new Map(failed.map((f) => [f.key, f.say || 'this list could not be read']));
  return TILES.filter((t) => !mine.length || mine.some((r) => t.jobs.includes(r))).map((t) => {
    const l = t.lines.map((k) => items.find((x) => x.key === k)).filter(Boolean); const count = l.reduce((n, x) => n + x.count, 0);
    const at = l[0] ? placeOf(l[0], roles) : t.page; const base = { key: t.key, name: t.name, to: at, ask: l[0]?.ask || null, lines: t.lines };
    if (l.length) return { ...base, count, sub: t.sub(l) || '', state: l.some((x) => x.kind === 'late') ? 'late' : 'open' };
    return quiet.has(t.list) ? { ...base, count: null, sub: quiet.get(t.list), state: 'unread' } : { ...base, count: 0, sub: t.none, state: 'none' };
  });
}

/** What was open when the note was written, against now: [{ text, was, now }].
    `now` is null where the reader's own list does not have that line. */
export function sinceNote(open, { items = [], failed = [] }, seen = () => true) {
  return (open || []).map((x) => { const y = items.find((i) => i.key === x.key); return { key: x.key, text: x.text, was: x.count, now: y ? y.count : failed.length || !seen(x.key) ? null : 0 }; });
}

const link = (t) => href(t.to[0], t.to[1] || null, t.to[2] || null, t.ask || undefined);
function grid(tiles) {
  const g = el('ul', 'ms-grid');
  for (const t of tiles) {
    const li = el('li'); const may = canOpenView(t.to[0], t.to[2] || '', t.to[1] || ''); const box = el(may ? 'a' : 'div', `ms-tile ${t.state}`); if (may) box.href = link(t); box.dataset.key = t.key; li.dataset.fx = 'keep';
    box.innerHTML = `<b>${t.count == null ? '\u2014' : n_(t.count)}</b><span class="ms-name">${esc(t.name)}</span><span class="ms-sub">${esc(t.sub)}</span>`; li.append(box); g.append(li);
  }
  return g;
}

/* A line that says what is open is the work, never an explanation to fold away
   (focus.js folded the longest one). */
const keep = (tag, html) => { const e = el(tag, null, html); e.dataset.fx = 'keep'; return e; };
const when = (at) => `${dayStr(String(at).slice(0, 10))} at ${String(at).slice(11, 16)}`;
/* What was open then, and what became of it. */
function openThen(n, d, seen) {
  const l = sinceNote(n.still_open, d, seen); if (!l.length) return mustRead('Nothing was open then.');
  const ul = el('ul', 'ms-then'); for (const x of l) ul.append(keep('li', `${esc(x.text)}${x.now == null ? '' : ` <b>${x.now === 0 ? 'Done since.' : x.now === x.was ? 'The same now.' : `${n_(x.now)} now.`}</b>`}`)); return ul;
}
function noteCard(n, d, { redraw, seen, late = true }) {
  const c = el('div', 'ms-note'); c.dataset.id = n.id; c.dataset.fx = 'keep';
  c.append(el('p', 'ms-words', esc(n.words)), el('p', 'ms-by', `${esc(whoName(n.by))}, ${esc(when(n.at))}${n.read_by ? `, read by ${esc(whoName(n.read_by))} ${esc(when(n.read_at))}` : ''}`));
  if (late) c.append(openThen(n, d, seen)); if (!mayWrite()) return c;
  const spot = el('div', 'depform ms-acts'); const row = el('div', 'depactions'); const say = el('div'); say.setAttribute('role', 'status');
  if (!n.read_at) {
    const b = el('button', 'btn primary', 'I have read it'); b.type = 'button'; whoField(spot, 'Who read it?');
    b.onclick = async () => { say.innerHTML = ''; if (!recorder()) { say.append(note('Say who read it.', 'warn')); return; }
      b.disabled = true; const out = await sendCost('/api/shift-notes/read', { id: n.id, by: recorder(), dry_run: false }); if (!c.isConnected) return; b.disabled = false; if (out.ok) redraw(out.sentence); else say.append(note(out.error, 'err')); }; row.append(b);
  }
  /* Only whoever wrote it can take it back, so nobody else is offered it. */
  const under = el('div'); const own = String(recorder() || '').toLowerCase() === String(n.by).toLowerCase(); const back = el('button', 'btn', 'Take it back'); back.type = 'button'; back.onclick = () => { if (under.firstChild) { under.innerHTML = ''; return; }
    const R = reasonForm(under, { title: 'Take this note back', save: 'Take it back', send: (x) => sendCost('/api/shift-notes/undo', { ...x, id: n.id }), done: (o) => redraw(o.sentence), cancel: () => { under.innerHTML = ''; } }); whoField(R.who); };
  if (own) row.append(back); if (!row.children.length) return c;
  spot.append(say, row); c.append(spot, under); return c;
}

/* THE END OF THE SHIFT. What is open is said by the app; the line is the
   person's. READ AGAIN WHEN THE FORM OPENS, and once more before it is saved if
   that is a while ago (review, 2026-12-30): To do stands open all day, and the
   next shift was handed the list of that morning, with what had been done since
   on it and what had come up missing. Where it cannot be read, the page's own
   list goes, and the form says from when that is. */
const OLD_MS = 12e4;
function endForm(host, first, { redraw, off, pick, from }) {
  let open = first; let read = 0;
  const f = el('div', 'depform g-form ms-end'); host.append(f); f.append(el('p', 'g-formhead', 'For the next shift'));
  const w = el('div', 'g-wide'); f.append(w);
  const draw = (said = '') => { w.innerHTML = ''; w.append(el('p', 'deplabel', open.length ? 'Still open, written down by the app' : 'Nothing is open.')); if (said) w.append(el('p', 'ms-by', said)); if (open.length) { const ul = el('ul', 'ms-then'); for (const x of open) ul.append(keep('li', esc(x.text))); w.append(ul); } };
  const again = async () => { try { open = pick(await api('/api/to-do', { cache: 'no-store' })); read = Date.now(); draw(); } catch { draw(`The list could not be read again. This is what was open at ${from}.`); } };
  draw('Reading what is open now.'); again();
  const t = area(f, 'What should they know?', { key: 'words', placeholder: 'Who called in sick, which car waits where, who promised what' }); t.maxLength = 1000;
  const chip = el('button', 'depchip', 'Nothing special'); chip.type = 'button'; chip.onclick = () => { t.value = 'Nothing special.'; t.dispatchEvent(new Event('input', { bubbles: true })); }; t.after(chip);
  whoField(f, 'Who writes it?');
  checkLine(f, { save: 'Leave the note', cancel: off, missing: () => (t.value.trim().length >= 3 ? [] : ['Write a line for the next shift.']),
    ask: async (x) => { if (Date.now() - read > OLD_MS) await again(); return sendCost('/api/shift-notes', { ...x, words: t.value.trim(), open: open.map(({ key, text, count }) => ({ key, text, count })) }); }, show: (b, o) => b.append(mustRead(esc(o.sentence))), done: (o) => redraw(o.sentence) });
  t.focus();
}

/** Draws My shift into `root`. `d` is the answer of To do, `roles` whose list is
    looked at. Returns the keys of the lines it says, so they are not said twice. */
export async function myShift(root, d, roles, { redraw, said = null } = {}) {
  const pick = (all) => all.items.filter((x) => !roles.length || x.owners.some((r) => roles.includes(r))); const mine = pick(d); const from = timeStr(new Date()); const tiles = shiftTiles(d, roles);
  const { panel: p, body } = panel(roles.length ? 'My shift' : 'The shift now', null, 'my-shift'); root.append(p);
  if (said) { const s = note(said, 'ok'); s.dataset.fx = 'keep'; body.append(s); }
  const before = el('div', 'ms-before'); body.append(before, grid(tiles)); const foot = el('div'); body.append(foot);
  const shown = new Set(tiles.flatMap((t) => t.lines));
  let notes; try { notes = await api('/api/shift-notes', { cache: 'no-store' }); } catch (e) {
    if (e?.name !== 'WithheldError') before.append(note(`The notes between the shifts could not be read: ${e.message}`, 'err')); return shown;
  }
  if (!p.isConnected) return shown;
  /* A line of a job this reader's list does not have is not "done since". */
  const seen = (k) => !roles.length || tiles.some((t) => t.lines.includes(k)) || mine.some((x) => x.key === k); const o = { redraw, seen };
  if (notes.waiting.length) { before.append(el('h4', 'c-head', notes.waiting.length === 1 ? 'From the shift before' : `From the shifts before: ${notes.waiting.length}`)); for (const n of notes.waiting) before.append(noteCard(n, d, o)); }
  if (mayWrite()) {
    const b = el('button', 'btn', 'End my shift'); b.type = 'button'; const spot = el('div', 'td-spot'); const row = el('div', 'depactions ms-foot'); row.append(b); foot.append(row, spot); b.setAttribute('aria-expanded', 'false');
    const off = () => { spot.innerHTML = ''; b.setAttribute('aria-expanded', 'false'); }; b.onclick = () => { if (spot.firstChild) { off(); return; } b.setAttribute('aria-expanded', 'true'); endForm(spot, mine, { redraw, off, pick, from }); };
  }
  const read = notes.rows.filter((n) => n.read_at);
  if (read.length) { const g = el('details', 'g-long'); g.append(el('summary', null, `Notes of the last 30 days (${read.length})`)); for (const n of read) g.append(noteCard(n, d, { ...o, late: false })); foot.append(g); }
  return shown;
}

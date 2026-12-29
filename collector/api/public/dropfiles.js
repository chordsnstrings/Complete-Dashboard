/* THE SALIK AND FINE FILES, DROPPED TOGETHER.
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-12-29: "can we figure out which company which car which
   date without the names of the files only from the content? if we can it's
   easier for operations team". Measured on 35 real files: yes, every one
   (src/known_files.js). So nobody says what a file is, whose it is or which
   days it holds. All of them go in one place, in any order, a .zip too; each is
   read and checked; then one button saves them.

   WHAT IS SHOWN BEFORE THE SAVE is what the file says. How much of it is NEW is
   said beforehand only when one file is chosen: Salik gives the whole month
   again each day, so of ten files of one month each would claim the same
   crossings. They are saved in the order they were downloaded, and then each
   says what it brought.

   Used by Fine (fine.js) and Salik statement (salikstatement.js). A file of any
   other shape is loaded there column by column, as before. */
import { el, esc, note, tableFrom, foldRows, countOf, fmt } from './ui.js';
import { href } from './data.js';
import { dubaiDay } from './tz.js';
import { whoField, field, input, select, today } from './garage_ui.js';
import { recorder, sendFile, aed, plainDays, spanWords, heading, checksList, mustRead } from './cost_ui.js';

const MOST = 100; const LIMIT = 4 * 1024 * 1024;
const READS = /\.(xls|xlsx|csv)$/i;

/* ── a .zip, unpacked here ─────────────────────────────────────────────────
   The browser unpacks (DecompressionStream); this reads the list of what is
   inside. The time each file was saved comes with it, in the clock of the
   computer that made the zip, which is Dubai's. */
export async function unzip(buf) {
  const b = new Uint8Array(buf); const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let e = b.length - 22;
  while (e >= 0 && e > b.length - 65558 && v.getUint32(e, true) !== 0x06054b50) e -= 1;
  if (e < 0 || v.getUint32(e, true) !== 0x06054b50) throw new Error('That .zip cannot be read. Unpack it on the computer and choose the files.');
  const out = []; let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true);
  for (let i = 0; i < n && p + 46 <= b.length && v.getUint32(p, true) === 0x02014b50; i += 1) {
    const flags = v.getUint16(p + 8, true); const how = v.getUint16(p + 10, true); const t = v.getUint16(p + 12, true); const d = v.getUint16(p + 14, true); const size = v.getUint32(p + 20, true); const full = v.getUint32(p + 24, true);
    const nl = v.getUint16(p + 28, true); const at = v.getUint32(p + 42, true); const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)); p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    const short = name.split('/').pop(); if (!READS.test(short) || name.startsWith('__MACOSX')) continue;
    if (flags & 1) throw new Error('That .zip has a password. Unpack it on the computer and choose the files.');
    if (out.length >= MOST) throw new Error(`That .zip holds more than ${MOST} files. Choose fewer.`);
    if (full > LIMIT || (how !== 0 && how !== 8)) { out.push({ name: short, error: full > LIMIT ? 'It is over 4 MB.' : 'It is packed in a way the browser cannot read.' }); continue; }
    const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true); let bytes = b.slice(from, from + size);
    if (how === 8) bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    const two = (x) => String(x).padStart(2, '0'); const taken = d ? `${1980 + (d >> 9)}-${two((d >> 5) & 15)}-${two(d & 31)}T${two(t >> 11)}:${two((t >> 5) & 63)}:${two((t & 31) * 2)}+04:00` : null;
    out.push({ name: short, bytes, taken });
  }
  return out;
}

const KIND = { salik: 'Salik', fines: 'Fines' };
/** One file to the server. `first` is the page's own kind; the server says when
    the file is the other one, so nobody has to. */
async function send(x, about) {
  const salik = (m) => sendFile('/api/costs/salik', x.bytes, m); const fines = (m) => sendFile('/api/fines/sheet', x.bytes, m);
  const m = { name: x.name, taken_at: x.day || x.taken, taken_sure: x.sure || undefined, fleet_id: x.fleet || undefined, ...about };
  let kind = x.kind; let o = await (kind === 'fines' ? fines : salik)(m);
  if (!o.ok && o.kind && o.kind !== kind) { kind = o.kind; o = await (kind === 'fines' ? fines : salik)(m); }
  x.kind = kind; return o;
}

/** `kind`: which of the two the page is about. `after(box)` when files were
    saved: the page draws itself again and hands the same box back as `kept`, so
    what became of each file stays on the screen beside figures that hold it.
    (Three fines were saved under a headline that said none waits, 2026-12-29.) */
export function dropFiles(host, { kind, after, kept = null }) {
  if (kept) { host.append(kept); return; }
  const f = el('div', 'depform g-form'); host.append(f);
  const w = field(f, 'The files', { hint: 'As they were downloaded: .xls, or a .zip of many. Any name, any order, both companies together.' });
  const pick = el('input', 'depinput depfile'); pick.type = 'file'; pick.multiple = true; pick.accept = '.xls,.xlsx,.csv,.zip'; w.dataset.field = 'files'; pick.setAttribute('aria-label', 'The files'); w.append(pick);
  const box = el('div', 'g-wide'); box.setAttribute('role', 'status'); f.append(box); let list = []; let busy = false; let run = 0;

  const order = () => [...list].sort((a, b) => { const k = (x) => String(x.day || x.taken || '') || `${x.out?.reading?.to || x.out?.reading?.last || ''}`; return k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0; });
  const good = (x) => x.out?.ok && x.out.known;
  /* How much is new is only known beforehand for a file that stands alone. */
  const alone = (x) => list.filter((y) => good(y) && y.kind === x.kind && y.out.fleet_id === x.out.fleet_id).length === 1;
  const holds = (x) => { const o = x.out; const R = o.reading; return x.kind === 'salik' ? `${countOf(R.lines, 'crossing')}, ${aed(R.read_total)}` : `${countOf(R.lines, 'fine')}, ${aed(R.total)}`; };
  const says = (x) => {
    if (x.error) return { word: 'Not read', why: x.error, bad: true };
    const o = x.out; if (!o) return { word: 'Reading' };
    if (!o.ok) return { word: o.needs ? 'One answer needed' : 'Not taken', why: plainDays(o.error), bad: true };
    if (!o.known) return { word: 'Not taken', why: 'The app does not know this kind of file. Load it below, where you say which column is which.', bad: true };
    const watch = (o.checks || []).filter((c) => !c.ok && !(x.kind === 'fines' && !x.saved && !alone(x) && /no driver yet|second person/.test(c.text))).map((c) => plainDays(c.text));
    /* A fine that did not go in is named, with its reason: "2 fines are not
       recorded, each with its reason" named neither. */
    const out = x.kind === 'fines' ? (o.refused || []) : []; const lost = out.slice(0, 8).map((r) => `Fine ${r.number}, ${r.plate}, ${aed(r.amount)}: ${plainDays(r.why)}.`).concat(out.length > 8 ? [`And ${out.length - 8} more.`] : []);
    if (x.saved) return { word: o.nothing ? 'Nothing new' : 'Saved', why: [plainDays(o.sentence), ...watch].join(' '), lost };
    return { word: o.nothing ? 'Nothing new' : 'Read', why: [o.nothing || alone(x) ? plainDays(o.sentence) : '', ...watch].filter(Boolean).join(' '), lost };
  };
  const draw = () => {
    box.innerHTML = ''; if (!list.length) return; const rows = order().map((x) => ({ x, name: x.name }));
    const t = tableFrom(rows, [
      { label: 'File', key: 'name', render: ({ x }) => `<b>${esc(x.name)}</b>` },
      { label: 'What it is', key: 'kind', render: ({ x }) => (good(x) ? `${KIND[x.kind]}<div class="dim" data-fx="keep">${esc(x.out.fleet_name)}</div>` : '') },
      { label: 'Days', key: 'days', render: ({ x }) => (good(x) ? `<span class="g-nw">${esc(x.kind === 'salik' ? spanWords(x.out.reading.from, x.out.reading.complete_to < x.out.reading.from ? x.out.reading.to : x.out.reading.complete_to) : x.out.reading.first ? spanWords(x.out.reading.first.slice(0, 10), x.out.reading.last.slice(0, 10)) : 'no fine on it')}</span>` : '') },
      { label: 'It holds', key: 'holds', render: ({ x }) => (good(x) ? esc(holds(x)) : '') },
      { label: 'Where it stands', key: 'state', render: ({ x }) => { const s = says(x); return `${s.bad ? '<b>' : ''}${esc(s.word)}${s.bad ? '</b>' : ''}${s.why ? `<div class="dim" data-fx="keep">${esc(s.why)}</div>` : ''}${(s.lost || []).map((l) => `<div class="dim" data-fx="keep">${esc(l)}</div>`).join('')}`; } }], { cards: true, cardLead: 'name' });
    foldRows(box, t, { shown: 40, total: rows.length, noun: 'file', key: 'files' });
    for (const x of list) if (!x.saved && x.out?.needs) question(x);
    if (!busy) actions();
  };
  /* The two things a file may not say: whose it is, when it was downloaded. */
  function question(x) {
    const q = el('div', 'depform g-form'); box.append(q); q.append(el('p', 'g-formhead', esc(x.name)));
    const again = async () => { x.out = null; draw(); x.out = await send(x, { by: recorder() || 'ahsan', dry_run: true }); if (f.isConnected) draw(); };
    if (x.out.needs === 'fleet_id') { const s = select(q, 'Which company is it for?', [{ code: '', label: 'Choose the company' }, ...(x.out.fleets || []).map((c) => ({ code: c.id, label: c.name }))], { key: 'fleet_id' }); s.onchange = () => { x.fleet = s.value || null; again(); }; return; }
    const d = input(q, 'When was it downloaded?', { type: 'date', max: today(), key: 'taken_at', value: x.out.taken_at ? dubaiDay(new Date(x.out.taken_at)) : null });
    const b = el('button', 'btn', 'Use this day'); b.type = 'button'; const r = el('div', 'depactions'); r.append(b); q.append(r);
    b.onclick = () => { if (!d.value) return; x.sure = !!x.out.taken_at; x.day = new Date(Math.min(Date.now(), Date.parse(`${d.value}T23:59:00+04:00`))).toISOString(); again(); };
  }
  function actions() {
    const ready = list.filter((x) => good(x) && !x.saved); const saved = list.filter((x) => x.saved);
    if (saved.length && !ready.length) return;
    const row = el('div', 'depactions'); if (ready.length === 1 && list.length === 1 && ready[0].out.checks?.length) box.append(heading('Checked for you'), checksList(ready[0].out.checks));
    const says2 = el('div'); says2.setAttribute('role', 'status');
    if (ready.length) { const g = el('button', 'btn primary', `Save ${countOf(ready.length, 'file')}`); g.type = 'button'; g.dataset.do = 'save-files'; g.onclick = () => { if (!recorder()) { says2.innerHTML = ''; says2.append(note('Say who is recording this.', 'warn')); return; } save(); }; row.append(g); }
    const c = el('button', 'btn', 'Clear the list'); c.type = 'button'; c.onclick = () => { list = []; pick.value = ''; draw(); }; row.append(c); if (ready.length) whoField(box); box.append(says2, row);
  }
  const progress = (word, i, n) => { let p = box.querySelector('.c-says'); if (!p) { p = mustRead('', 'c-says'); box.prepend(p); } p.textContent = `${word} ${fmt(i)} of ${fmt(n)}.`; };
  /* One at a time: the server writes one file at a time too. A file whose answer
     was lost can be sent again: what is in already is not counted twice. */
  async function save() { try { await saving(); } finally { busy = false; } }
  async function saving() {
    busy = true; const go = order().filter((x) => good(x) && !x.saved); const sum = { salik: { n: 0, a: 0 }, fines: { n: 0, a: 0 } };
    for (const [i, x] of go.entries()) {
      draw(); progress('Saving file', i + 1, go.length); const o = await send(x, { by: recorder(), dry_run: false }); if (!f.isConnected) return; x.out = o; if (!o.ok) continue; x.saved = true;
      if (o.nothing) continue; if (x.kind === 'salik') { sum.salik.n += o.kept; sum.salik.a += o.kept_total; } else { sum.fines.n += o.rows.length; sum.fines.a += o.total; }
    }
    busy = false; draw(); const left = go.filter((x) => !x.saved).length; const ok = go.length - left; if (!ok) return;
    const said = [`${countOf(ok, 'file')} saved.`, sum.salik.n ? `${countOf(sum.salik.n, 'new crossing')}, ${aed(sum.salik.a)}.` : '', sum.fines.n ? `${countOf(sum.fines.n, 'new fine')}, ${aed(sum.fines.a)}. A second person approves them${kind === 'fines' ? ' below' : ' on Fine'}.` : '', !sum.salik.n && !sum.fines.n ? 'Nothing in them was new.' : '', left ? `${countOf(left, 'file')} not taken, each with its reason.` : ''].filter(Boolean).join(' ');
    const n = note(said, left ? 'warn' : 'ok'); n.dataset.fx = 'keep'; box.prepend(n);
    if (kind !== 'fines' && sum.fines.n) { const r = el('div', 'depactions', `<a class="btn" href="${href('fine')}">Open Fine</a>`); n.after(r); }
    await after(f); if (n.isConnected) n.scrollIntoView({ block: 'center' });
  }
  async function take(files) { if (busy || !files?.length) return; try { await taking(files); } finally { busy = false; } }
  async function taking(files) {
    busy = true; run += 1; const me = run; list = []; box.innerHTML = '';
    for (const x of files) {
      try {
        if (/\.zip$/i.test(x.name)) { const inside = await unzip(await x.arrayBuffer()); if (!inside.length) list.push({ name: x.name, error: 'There is no Excel file in it.' }); else list.push(...inside); }
        else if (!READS.test(x.name)) list.push({ name: x.name, error: 'It is not an Excel file. Choose the file as Salik or the police gave it.' });
        else if (x.size > LIMIT) list.push({ name: x.name, error: 'It is over 4 MB.' });
        else list.push({ name: x.name, bytes: new Uint8Array(await x.arrayBuffer()), taken: x.lastModified ? new Date(x.lastModified).toISOString() : null });
      } catch (e) { list.push({ name: x.name, error: e.message || 'It cannot be read.' }); }
    }
    if (list.length > MOST) { list = []; busy = false; box.append(note(`Choose at most ${MOST} files at once.`, 'warn')); return; }
    const go = list.filter((x) => x.bytes); for (const x of go) x.kind = kind;
    for (const [i, x] of go.entries()) { draw(); progress('Reading file', i + 1, go.length); x.out = await send(x, { by: recorder() || 'ahsan', dry_run: true }); if (!f.isConnected || me !== run) return; }
    busy = false; draw();
  }
  pick.onchange = () => take([...(pick.files || [])]);
  /* On the box itself: after a save it stands on a page drawn again, in another host. */
  f.addEventListener('dragover', (e) => { e.preventDefault(); w.classList.add('f-over'); }); f.addEventListener('dragleave', () => w.classList.remove('f-over'));
  f.addEventListener('drop', (e) => { e.preventDefault(); w.classList.remove('f-over'); take([...(e.dataTransfer?.files || [])]); });
  return f;
}

/** The way in for a file of another shape, folded under the drop area. */
export function otherFile(host, fill) {
  const d = el('details', 'fold f-other'); d.append(el('summary', null, 'Another kind of file')); host.append(d); const b = el('div'); d.append(b); let drawn = false;
  d.addEventListener('toggle', () => { if (d.open && !drawn) { drawn = true; fill(b); } });
}

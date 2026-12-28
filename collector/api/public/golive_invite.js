/* ACCESS → INVITE MANY (#access/invite).
   ─────────────────────────────────────────────────────────────────────────
   Forty people were forty forms, each with a link to copy by hand. Here a list is
   pasted, or an Excel or CSV file is chosen, and nothing is written until the last
   button: the columns are proposed and can be changed, a word like "cashier" is asked
   about once ("Cash desk?"), and every line says when that person's role starts or
   what is wrong with it, in words. The good lines ticked are saved together or not at
   all. Then the links leave by e-mail or text, counted first, or go on paper.

   Every rule is the single invitation's: the server decides each line with the same
   function (api/access/invite.js), and reads the list again when it is saved. */
import { panel, note, dayField } from './ui.js';
import { post, csrfHeaders } from './access.js';
import { h, field, msgLine, act, uid, endOfDay, fleetsText } from './account.js';
import { sendBox, line } from './golive_send.js';
import { count, MAX_ROWS, isoDay, wholeCompany } from './golive_words.js';

const KEYS = [['name', 'Name'], ['email', 'E-mail'], ['mobile', 'Mobile'], ['contact', 'E-mail or mobile in one column'], ['role', 'Role'], ['fleet', 'Fleet']];
const word = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

export async function inviteManyTab(host, ctx) {
  host.append(h('p', { class: 'acx-p' }, h('a', { href: '#access' }, '← Everyone with an account')));
  const start = panel('Invite many people', null, 'gl-many');
  const steps = h('div', { class: 'gl-steps' });
  start.body.append(line(`Put one person on each line: name, e-mail or mobile, role, fleet. The fleet can be left out. Up to ${MAX_ROWS} people. Nothing is saved until the last step.`));
  const text = h('textarea', { class: 'depinput acx-in gl-paste', rows: 6, spellcheck: false, placeholder: 'Test Person, person@example.com, Dispatcher\nTest Other, 050 123 4567, Cash desk', 'data-acx': 'paste' });
  const file = h('input', { type: 'file', accept: '.xlsx,.csv,.tsv,.txt', class: 'depinput acx-in depfile', 'data-acx': 'file' });
  const msg = msgLine(); const read = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'read' }, 'Read the list');
  const open = (r, again = null) => { msg.set(''); columns(steps, r, ctx, again); steps.scrollIntoView?.({ block: 'nearest' }); };
  read.addEventListener('click', async () => {
    if (!text.value.trim()) { msg.set('Paste the list first, or choose a file.', 'bad'); return; }
    file.value = ''; const r = await act(read, msg, () => post('/api/access/invites/read', { text: text.value })); if (r) open(r);
  });
  file.addEventListener('change', async () => {
    const f = file.files?.[0]; if (!f) return; const bytes = await f.arrayBuffer();
    const send = async (sheet = null) => { const r = await act(null, msg, () => upload(bytes, sheet)); if (r) open(r, send); };
    msg.set('Reading the file.'); await send();
  });
  start.body.append(h('div', { class: 'acx-form acx-form-wide' }, field('Paste from Excel, or type', text), h('div', { class: 'acx-actions' }, read, msg), field('Or choose a file', file, 'Excel or CSV.')), steps);
  host.append(start.panel);
}
async function upload(bytes, sheet) {
  const r = await fetch(`/api/access/invites/read${sheet ? `?${new URLSearchParams({ sheet })}` : ''}`, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/octet-stream', ...csrfHeaders() }, body: bytes })
    .catch(() => { throw new Error('The file did not reach the server. Check the connection and choose it again.'); });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.detail || (r.status === 413 ? 'The file is too large. Keep only the list of people in it.' : 'The file could not be read.'));
  return j;
}

/* ── which column is which ── */
function columns(host, r, ctx, again) {
  host.replaceChildren();
  const box = h('div', { class: 'gl-step', 'data-acx': 'columns' }, h('h4', { class: 'acx-h4' }, 'Which column is which'),
    line(`${count(r.body.length, 'person', 'people')} read. ${r.header === 0 ? 'The first line holds the titles.' : 'There is no line with titles, so look at what we matched.'}`));
  if (again && r.sheets?.length > 1) {
    const s = h('select', { class: 'depinput acx-in' }, r.sheets.map((x) => h('option', { value: x }, x))); s.value = r.sheet; s.addEventListener('change', () => again(s.value)); box.append(field('Page of the workbook', s));
  }
  const sel = {}; const grid = h('div', { class: 'gl-cols' });
  for (const [k, label] of KEYS) {
    if (k === 'contact' && r.columns.contact == null && (r.columns.email != null || r.columns.mobile != null)) continue;
    const s = h('select', { class: 'depinput acx-in', 'data-col': k }, h('option', { value: '' }, 'Not in the list'), r.heads.map((c) => h('option', { value: String(c.i) }, c.label + (r.header === 0 ? '' : r.sample[0]?.[c.i] ? `: ${String(r.sample[0][c.i]).slice(0, 24)}` : ''))));
    s.value = r.columns[k] == null ? '' : String(r.columns[k]); sel[k] = s; grid.append(field(label, s));
  }
  box.append(grid);
  const msg = msgLine(); const go = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'check' }, 'Check every line'); const out = h('div', { 'data-acx': 'checked' });
  go.addEventListener('click', async () => {
    const cols = Object.fromEntries(Object.entries(sel).filter(([, s]) => s.value !== '').map(([k, s]) => [k, Number(s.value)]));
    if (cols.name == null) { msg.set('Choose the column that holds the name.', 'bad'); return; }
    if (cols.email == null && cols.mobile == null && cols.contact == null) { msg.set('Choose the column that holds the e-mail address or the mobile.', 'bad'); return; }
    const c = await act(go, msg, () => post('/api/access/invites/check', { body: r.body, columns: cols })); if (c) { checked(out, c, ctx); out.scrollIntoView?.({ block: 'nearest' }); }
  });
  Object.values(sel).forEach((s) => s.addEventListener('change', () => out.replaceChildren()));
  box.append(h('div', { class: 'acx-actions' }, go, msg), out);
  host.append(box);
}

/* ── every line, and what is wrong with it ── */
/* `fleetSaid` travels with the line until somebody chooses: without it a fleet the list
   spelled wrongly came back from the next check as every fleet, and nobody was told. */
const asked = (r) => ({ n: r.n, name: r.name, email: r.email, mobile: r.mobile, role: r.role, said: r.said, sure: r.sure, fleets: r.fleets, fleetSaid: r.fleetSaid });
function checked(host, first, ctx) {
  let c = first; const off = new Set(); let reason = ''; let ends = ''; let editing = null;
  const roles = ctx.roles.filter((x) => !x.device); const roleSel = (value, key) => { const s = h('select', { class: 'depinput acx-in', ...(key ? { 'data-word': key } : {}) }, h('option', { value: '' }, 'Choose a role'), roles.map((x) => h('option', { value: x.code }, x.name))); s.value = value || ''; return s; };
  const about = () => ({ reason, ends_at: ends ? endOfDay(ends) : null });
  const again = async (btn, msg, people) => { const r = await act(btn, msg, () => post('/api/access/invites/check', { people, ...about() })); if (r) { c = { ...r, sensitive: r.sensitive || c.sensitive, auditor: r.auditor || c.auditor }; editing = null; draw(); } };
  const draw = () => {
    host.replaceChildren(); const msg = msgLine(); const all = () => c.rows.map(asked);
    if (c.words.length) {
      const picks = c.words.map((w) => ({ w, s: roleSel(w.role, w.key) })); const yes = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'words-yes' }, 'These are right');
      yes.addEventListener('click', () => {
        const map = new Map(picks.filter((x) => x.s.value).map((x) => [x.w.key, x.s.value]));
        if (map.size < picks.length) { msg.set('Choose a role for each word.', 'bad'); return; }
        again(yes, msg, all().map((p) => (map.has(word(p.said)) && !p.sure ? { ...p, role: map.get(word(p.said)), sure: true } : p)));
      });
      host.append(h('div', { class: 'acx-confirm gl-words', 'data-acx': 'words' }, h('h4', { class: 'acx-h4 gl-h' }, picks.length === 1 ? 'One word we must ask about' : `${picks.length} words we must ask about`),
        picks.map(({ w, s }) => field(w.name ? `You wrote "${w.word}". Is that ${w.name}?` : `You wrote "${w.word}". Which role is that?`, s)), h('div', { class: 'acx-actions' }, yes, msg)));
    }
    /* A line that only lacks the one reason for all of them is not a wrong line. */
    const why = (r) => r.problems.length > 0 && r.problems.every((x) => x.startsWith('Say briefly why'));
    const good = c.rows.filter((r) => !r.problems.length); const wait = c.rows.filter(why); const bad = c.rows.filter((r) => r.problems.length && !why(r));
    host.append(h('h4', { class: 'acx-h4' }, good.length === c.rows.length ? (good.length === 1 ? 'The line is ready' : `All ${good.length} are ready`) : `${good.length} of ${c.rows.length} are ready`));
    if (bad.length) host.append(line(`${count(bad.length, 'line needs', 'lines need')} a correction. You can correct ${bad.length === 1 ? 'it' : 'them'} here, or leave ${bad.length === 1 ? 'it' : 'them'} out and invite the others.`));
    if (wait.length) host.append(line(`${count(wait.length, 'line waits', 'lines wait')} for one thing: write below why they need the role.`));
    if (c.sensitive) { const i = h('input', { class: 'depinput acx-in', value: reason, 'data-acx': 'many-reason' }); i.addEventListener('change', () => { reason = i.value.trim(); again(null, msg, all()); }); host.append(h('div', { class: 'acx-form' }, field('Why they need it', i, line('One sentence for all of them. Asked because a role in the list opens cash, pay, HR papers or who may see what.', 'depnote')))); }
    if (c.auditor) { const i = h('input', { type: 'date', class: 'depinput acx-in', min: isoDay(Date.now()), value: ends, 'data-acx': 'many-ends' }); i.addEventListener('change', () => { ends = i.value; again(null, msg, all()); }); host.append(h('div', { class: 'acx-form' }, field('The last day for an Auditor', dayField(i), 'An Auditor always has an end date.'))); }
    const list = h('ul', { class: 'gl-list' });
    for (const r of [...bad, ...wait, ...good]) {
      const ok = !r.problems.length; const tick = h('input', { type: 'checkbox', id: uid(), checked: ok && !off.has(r.n), disabled: !ok, 'aria-label': `Invite ${r.name || `line ${r.n}`}` });
      tick.addEventListener('change', () => { if (tick.checked) off.delete(r.n); else off.add(r.n); saveWords(); });
      const fix = h('button', { type: 'button', class: 'btn', 'data-fix': r.n }, 'Correct'); fix.addEventListener('click', () => { editing = editing === r.n ? null : r.n; draw(); });
      const role = roles.find((x) => x.code === r.role);
      list.append(h('li', { class: `gl-line${ok || why(r) ? '' : ' bad'}`, 'data-line': r.n }, h('span', { class: 'gl-tick' }, tick), h('span', { class: 'gl-line-n' }, h('b', null, r.name || `Line ${r.n}`), h('span', { class: 'acx-sub' }, [r.email, r.mobile].filter(Boolean).join(' · ') || 'no e-mail address, no mobile')),
        h('span', { class: 'gl-line-r' }, role?.name || (r.said ? `"${r.said}"` : 'no role'), h('span', { class: 'acx-sub' }, r.fleetSaid ? `"${r.fleetSaid}"` : r.fleets ? `only ${fleetsText(r.fleets, ctx.fleets)}` : 'every fleet')),
        h('span', { class: 'gl-line-s' }, ok ? r.starts : why(r) ? 'waits for the reason above' : r.problems.join(' ')), fix));
      if (editing === r.n) list.append(h('li', { class: 'gl-edit' }, edit(r, ctx, roleSel, msg, (next) => again(null, msg, c.rows.map((x) => (x.n === r.n ? next : asked(x)))))));
    }
    const save = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'many-save' }); const smsg = msgLine();
    const saveWords = () => { const n = good.filter((r) => !off.has(r.n)).length; save.textContent = n ? `Invite ${n === 1 ? 'this person' : `these ${n} people`}` : 'Invite'; save.disabled = !n || Boolean(c.words.length); };
    saveWords(); if (c.words.length) smsg.set('First answer the question about the words above.');
    save.addEventListener('click', async () => {
      const people = good.filter((r) => !off.has(r.n)).map(asked);
      const r = await act(save, smsg, async () => { try { return await post('/api/access/invites', { people, ...about() }); } catch (e) { if (e.body?.rows) { const by = new Map(e.body.rows.map((x) => [x.n, x])); c = { ...c, rows: c.rows.map((x) => by.get(x.n) || x) }; draw(); host.prepend(note(e.message, 'err')); return { stop: true }; } throw e; } });
      if (!r || r.stop) return; saveWords();
      host.closest('.pbody').replaceChildren(done(r.made, ctx));
    });
    host.append(good.length ? line('A ticked line is invited. Nothing has been saved yet.', 'depnote') : '', list, c.words.length ? '' : msg, h('div', { class: 'acx-actions gl-savebar' }, save, smsg));
  };
  draw();
}
function edit(r, ctx, roleSel, msg, next) {
  const n = h('input', { class: 'depinput acx-in', value: r.name || '' }); const e = h('input', { class: 'depinput acx-in', type: 'email', value: r.email || '' }); const m = h('input', { class: 'depinput acx-in', type: 'tel', value: r.mobile || '' });
  const s = roleSel(r.role); const f = h('select', { class: 'depinput acx-in' }, h('option', { value: '' }, 'Every fleet'), ctx.fleets.map((x) => h('option', { value: x.id }, `Only ${x.name || x.id}`))); f.value = r.fleets?.length === 1 ? r.fleets[0] : '';
  const whole = () => { const w = wholeCompany(ctx.roleBy.get(s.value)); f.disabled = w; if (w) f.value = ''; }; s.addEventListener('change', whole); whole();
  const go = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'fix-go' }, 'Check it again');
  go.addEventListener('click', () => next({ n: r.n, name: n.value, email: e.value, mobile: m.value, role: s.value || null, said: '', sure: true, fleets: f.value ? [f.value] : null }));
  return h('div', { class: 'gl-cols' }, field('Name', n), field('E-mail', e), field('Mobile', m), field('Role', s), field('Fleet', f), h('div', { class: 'acx-actions' }, go));
}
function done(made, ctx) {
  const waits = made.filter((m) => /^waits/.test(m.starts || ''));
  const box = h('div', { 'data-acx': 'many-done' }, line(`${count(made.length, 'person has', 'people have')} an account now. Nothing was sent yet.`),
    waits.length ? line(`${waits.map((m) => `${m.name} (${m.role})`).slice(0, 12).join(', ')}${waits.length > 12 ? ` and ${waits.length - 12} more` : ''}: the role ${waits[0].starts}. The link can go now; they see the pages once it is approved.`) : null);
  box.append(sendBox(made.map((m) => ({ id: m.id, name: m.name || m.signin, signin: m.signin, email: m.email, mobile: m.mobile })), { owner: ctx.owner, ways: ctx.ov.ways || {}, textParts: ctx.ov.text_parts || 1, fresh: true, onClose: () => { location.hash = '#access'; } }));
  return box;
}

/* TODAY › TO DO — what is late, what waits and what runs out, by whose job it is.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md. Every list this page counts was on some page already and
   nothing brought them to the person whose job they are: an HR officer's first
   page was a count of cars, and a dispatcher learned that a booking had no
   driver by opening the right filter of the right list. The server collects the
   lines (api/todo_sources.js); this page puts the reader's own first.

   WHOSE. Signed in: the lines of the reader's roles, and nobody else's. The
   Owner: his own, and under them everybody's by job. Nobody signed in (signing
   in is optional today): the reader says which job to look at, once, and this
   device remembers it. It is a filter and not a right: nothing is shown here that
   a visitor cannot open today.

   "NOTHING IS WAITING FOR YOU" IS SAID ONLY WHEN EVERY LIST ANSWERED. Where one
   did not, the page names it first; an empty page over a list that could not be
   read would be the one answer nobody checks. */
import { el, esc, panel, note, loading, tableFrom, countOf, dayStr, verdict, glance, glanceBand, pageFoot } from './ui.js';
import { href, api, state, store, sendOnce } from './data.js';
import { who, canOpenView, csrfHeaders } from './access.js';
import { ROLE } from './access_model.js';
import { KINDS, HEAD, whenOf, placeOf } from './todo_words.js';
import { whoField, input, choice, field } from './garage_ui.js';
import { checkLine, reasonForm, mustRead, whoName } from './cost_ui.js';
import { myShift, SHIFT_JOBS } from './myshift.js';

const LOOK = 'todo.job';
const admin = () => (state.admin ? { 'x-admin-token': state.admin } : {});
const get = (path) => api(path, { cache: 'no-store', headers: admin() });
/* While nobody signs in the list of addresses is changed with the admin key, as
   Settings are, so the key goes along (cost_ui.js sendCost has no place for it). */
async function send(path, body) {
  try {
    const r = await sendOnce(path, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json', ...csrfHeaders(), ...admin() }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, ...j } : { ...j, ok: false, error: j.detail || 'It was not saved. Try again.' };
  } catch (e) { return { ok: false, lost: !!e.lost, error: e.lost ? e.message : 'The server did not answer. Try again.' }; }
}

const things = (n) => countOf(n, 'thing');
const isAre = (n) => (n === 1 ? 'is' : 'are');
const names = (roles) => roles.map((r) => ROLE[r]?.name || r);
const and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);

/** The page's first sentence. `whose`: '' for the reader, or a job's name. */
export function todoLine(items, { failed = 0, whose = '' } = {}) {
  const n = items.length; const late = items.filter((x) => x.kind === 'late').length; const you = whose ? `the ${whose}` : 'you';
  if (n) return `${things(n)} ${isAre(n)} waiting for ${you}${late ? `, ${late === n ? (n === 1 ? 'and it is late' : 'and all of them are late') : `${late} of them late`}` : ''}.`;
  return failed ? `Nothing is waiting for ${you} in what could be read.` : `Nothing is waiting for ${you}.`;
}

const link = ([page, param, sub], ask) => href(page, param || null, sub || null, ask || undefined);
const opens = ([page, param, sub]) => canOpenView(page, sub || '', param || '');

/* One line: what, since when, whose else, and the way to the list itself. */
function row(x, day, mine) {
  const li = el('li', `td-row${x.kind === 'late' ? ' late' : ''}`); li.dataset.key = x.key; li.dataset.fx = 'keep'; /* a job to do is never folded as an explanation (focus.js) */
  const at = placeOf(x, mine); const may = opens(at); const others = x.owners.filter((r) => !mine.includes(r));
  const shared = !mine.length ? '' : !others.length || !x.owners.some((r) => mine.includes(r)) ? '' : `shared with: ${names(others).join(', ')}`;
  const when = whenOf(x, day, dayStr);
  li.innerHTML = `<div class="td-what"><b>${esc(x.text)}</b>${when || shared ? `<span>${esc([when, shared].filter(Boolean).join(' · '))}</span>` : ''}${
    x.split && may ? `<span class="td-split">${x.split.map((p) => `<a class="lnk" href="${esc(link(p.href, p.ask))}">${esc(p.text)}: ${p.count.toLocaleString('en-US')}</a>`).join(' ')}</span>` : ''}</div>`;
  if (!may) li.append(el('span', 'td-no', 'its page is not shown to your role'));
  else if (!x.split) { const a = el('a', 'btn td-go', 'Open the list'); a.href = link(at, x.ask); a.setAttribute('aria-label', `Open the list: ${x.text}`); li.append(a); }
  return li;
}
function rows(items, day, mine) { const ul = el('ul', 'td-list'); for (const x of items) ul.append(row(x, day, mine)); return ul; }

function byKind(root, items, day, mine) {
  for (const k of KINDS) {
    const l = items.filter((x) => x.kind === k); if (!l.length) continue;
    const { panel: p, body } = panel(`${HEAD[k]} (${l.length})`, null, `todo-${k}`); body.append(rows(l, day, mine)); root.append(p);
  }
}

/* Everybody's, for whoever may see it all: one job a fold, its own count on it. */
function byJob(root, d, skip) {
  const { panel: p, body } = panel('Everybody, by job', 'A thing that is two people’s job is under both.', 'todo-jobs');
  let any = 0;
  for (const j of d.jobs) {
    const l = d.items.filter((x) => x.owners.includes(j.code)); if (!l.length || skip.includes(j.code)) continue; any += 1;
    const late = l.filter((x) => x.kind === 'late').length;
    const box = el('details', 'g-long td-job'); box.dataset.job = j.code;
    box.append(el('summary', null, `${esc(j.name)}: ${things(l.length)}${late ? `, ${late} late` : ''}`), rows(l, d.day, [j.code])); body.append(box);
  }
  const none = d.jobs.filter((j) => !skip.includes(j.code) && !d.items.some((x) => x.owners.includes(j.code))).map((j) => j.name);
  if (none.length) body.append(mustRead(`Nothing is waiting for: ${esc(none.join(', '))}.`));
  if (any || none.length) root.append(p);
}

/* ── who gets it by e-mail ───────────────────────────────────────────────── */
const WHEN = [{ code: 'morning', label: 'Every working morning' }, { code: 'late', label: 'Only when something is late' }];
/* Several jobs can be one person's, so these chips stay pressed one by one. */
function jobsField(form, jobs, value) {
  const w = field(form, 'Which jobs', { wide: true, key: 'jobs', hint: 'The e-mail has the lines of these jobs and no other.' }); const box = el('div', 'depchips'); const on = new Set(value);
  for (const j of jobs) {
    const b = el('button', `depchip${on.has(j.code) ? ' on' : ''}`, esc(j.name)); b.type = 'button'; b.dataset.code = j.code; b.setAttribute('aria-pressed', String(on.has(j.code)));
    b.onclick = () => { if (on.has(j.code)) on.delete(j.code); else on.add(j.code); b.classList.toggle('on', on.has(j.code)); b.setAttribute('aria-pressed', String(on.has(j.code))); }; box.append(b);
  }
  w.append(box); return () => [...on];
}
const sentWords = (l) => (!l ? 'nothing yet' : `${l.test ? 'a test' : l.status === 'nothing' ? 'nothing to send' : l.status === 'failed' ? 'could not be sent' : `sent, ${things(l.items ?? 0)}`}, ${dayStr(l.day)}${l.test && l.status === 'failed' ? ', could not be sent' : ''}`);

async function emails(root) { const { panel: p, body } = panel('By e-mail in the morning', null, 'todo-emails'); root.append(p); await fillEmails(p, body); }
async function fillEmails(p, body, after = null) {
  if (!after) loading(body); let d;
  try { d = await get('/api/to-do/emails'); } catch (e) { body.innerHTML = ''; body.append(note(`Who gets this by e-mail could not be read: ${e.message}`, 'err')); return; }
  if (!p.isConnected) return; body.innerHTML = '';
  if (after) { const n = note(after, 'ok'); n.dataset.fx = 'keep'; body.append(n); }
  const again = (out) => fillEmails(p, body, out?.sentence || 'Saved.');
  const says = d.count ? `${countOf(d.count, 'person gets', 'people get')} this at about 7:30 on working days: counts, sentences and links, and no names.`
    : 'Nobody gets this by e-mail yet. Nothing is sent until somebody is written down here.';
  body.append(mustRead(esc(says)));
  if (d.you) body.append(mustRead(`You get it for ${esc(and(names(d.you.roles)))}${d.you.send_when === 'late' ? ', only when something is late' : ''}.`));
  if (!d.may_change) {
    if (!who.signedIn && d.list.length) body.append(tableFrom(d.list, [{ label: 'Who', key: 'person' }, { label: 'Address', key: 'address' }, { label: 'Jobs', key: 'roles', render: (r) => `<span class="wrap">${esc(names(r.roles).join(', '))}</span>` }], { cards: true }));
    body.append(mustRead(who.signedIn ? 'The Owner or an Access admin changes who gets it.' : `The admin key is needed to change who gets it. <a class="lnk" href="${href('settings')}">Enter it on Settings</a>.`)); return;
  }
  if (!d.ready) body.append(note(d.ready_why, 'warn'));
  const spot = el('div', 'td-spot'); let open = null;
  const close = () => { spot.innerHTML = ''; open = null; };
  const form = (was) => {
    if (open === (was?.id ?? 'new')) { close(); return; } close(); open = was?.id ?? 'new';
    const f = el('div', 'depform g-form'); spot.append(f); f.append(el('p', 'g-formhead', was ? `Change ${esc(was.person)}` : 'Send it to one more person'));
    const n = input(f, 'Whose address', { value: was?.person || '', key: 'person' }); const a = input(f, 'E-mail address', { type: 'email', mode: 'email', value: was?.address || '', key: 'address' });
    const jobs = jobsField(f, d.jobs, was?.roles || []); const w = choice(f, 'When', WHEN, { value: was?.send_when || null, key: 'when' }); const by = el('div', 'g-wide'); f.append(by); whoField(by);
    checkLine(f, { cancel: close,
      missing: () => [n.value.trim().length < 2 ? 'Say whose address it is.' : null, a.value.trim() ? null : 'Write the e-mail address.', jobs().length ? null : 'Choose at least one job.', w.value ? null : 'Choose when it is sent.'].filter(Boolean),
      ask: (b) => send('/api/to-do/email', { ...b, person: n.value, address: a.value, roles: jobs(), send_when: w.value, replaces: was?.id ?? null }),
      show: (box, out) => box.append(note(out.sentence, 'ok')), done: again });
    for (const c of f.querySelectorAll('.depchip')) c.addEventListener('click', () => f.dispatchEvent(new Event('change')));
    f.scrollIntoView({ block: 'nearest' }); n.focus({ preventScroll: true });
  };
  const end = (r) => { close(); open = `end-${r.id}`; const x = reasonForm(spot, { title: `Take ${r.person} off the list`, save: 'Take off', cancel: close, send: (b) => send('/api/to-do/email/end', { ...b, id: r.id }), done: again }); whoField(x.who); x.why.focus(); };
  const test = (r) => { close(); open = `test-${r.id}`; const f = el('div', 'depform g-form'); spot.append(f); f.append(el('p', 'g-formhead', `Send ${esc(r.person)} a test`)); const by = el('div', 'g-wide'); f.append(by); whoField(by);
    checkLine(f, { check: 'Show what would be sent', save: 'Send it now', cancel: close, ask: (b) => send('/api/to-do/email/test', { ...b, id: r.id }), show: (box, out) => box.append(note(out.sentence, 'ok')), done: again }); };
  if (d.list.length) {
    const t = tableFrom(d.list, [
      { label: 'Who', key: 'person', render: (r) => `<b>${esc(r.person)}</b>` }, { label: 'Address', key: 'address', render: (r) => `<span class="td-addr">${esc(r.address)}</span>` },
      { label: 'Jobs', key: 'roles', render: (r) => `<span class="wrap">${esc(names(r.roles).join(', '))}</span>` }, { label: 'When', key: 'send_when', render: (r) => (r.send_when === 'late' ? 'only when something is late' : 'every working morning') },
      { label: 'Last e-mail', key: 'last', render: (r) => `<span class="wrap">${esc(sentWords(r.last))}${r.last?.error ? `: ${esc(r.last.error)}` : ''}</span>` },
      { label: '', key: '_a', render: (r) => `<span class="g-acts"><button type="button" class="btn g-act" data-do="form" data-id="${r.id}">Change</button><button type="button" class="btn g-act" data-do="test" data-id="${r.id}">Send a test</button><button type="button" class="btn g-act" data-do="end" data-id="${r.id}">Take off</button></span>` },
    ], { cards: true });
    t.addEventListener('click', (e) => { const b = e.target.closest?.('[data-do]'); if (!b) return; const r = d.list.find((x) => String(x.id) === b.dataset.id); if (r) ({ form, test, end })[b.dataset.do](r); });
    body.append(t);
  }
  const add = el('button', 'btn', 'Add a person'); add.type = 'button'; add.dataset.do = 'add'; add.onclick = () => form(null);
  const line = el('div', 'depactions'); if (d.count < d.most) line.append(add); body.append(line, spot);
  if (d.gone.length) { const g = el('details', 'g-long'); g.append(el('summary', null, `Taken off or changed (${d.gone.length})`)); const ul = el('ul', 'td-gone'); ul.innerHTML = d.gone.map((x) => `<li>${esc(x.person)}, ${esc(x.address)}: ${dayStr(x.ended_on)} by ${esc(whoName(x.ended_by))}, ${esc(x.ended_why)}</li>`).join(''); g.append(ul); body.append(g); }
}

/* ── the page ───────────────────────────────────────────────────────────── */
export async function renderTodo(root, param = '', said = null) {
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root); band.classList.add('td-band'); loading(tilesHost); let d;
  try { d = await get('/api/to-do'); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(`The list could not be read: ${e.message}`, 'err')); return;
  }
  if (!root.isConnected) return; tilesHost.innerHTML = '';
  /* One that answered and cannot be sure (`say`) has its words on My shift. */
  const lost = d.failed.filter((f) => !f.say);
  const known = (c) => (d.jobs.some((j) => j.code === c) ? c : null);
  /* A job in the address is looked at by whoever may see them all. */
  const asked = d.everybody ? known(String(param || '').toUpperCase()) : null; const kept = !d.signed_in ? known(store.get(LOOK, '')) : null;
  const look = asked || kept; const mine = look ? [look] : d.roles; const own = d.everybody ? d.items.filter((x) => mine.length && x.owners.some((r) => mine.includes(r))) : d.items;
  /* A visitor who has not said which job he does is shown all of them. */
  const all = !d.signed_in && !look; const shown = all ? d.items : own; const whose = d.signed_in && look && !d.roles.includes(look) ? ROLE[look].name : '';

  verdict(vHost, { claim: all ? `${things(shown.length)} ${isAre(shown.length)} waiting for the people who work here${shown.some((x) => x.kind === 'late') ? `, ${shown.filter((x) => x.kind === 'late').length} of them late` : ''}.` : todoLine(shown, { failed: lost.length, whose }) });
  /* Whoever runs the shift opens on it, and so does a visitor who has not said
     which job is theirs; for everybody else the four numbers of the list. */
  const shift = all || mine.some((r) => SHIFT_JOBS.includes(r));
  const n = (k) => shown.filter((x) => x.kind === k); const first = (l, k) => l.map((x) => x[k]).filter(Boolean).sort()[0];
  const lateDue = first(n('late'), 'due'); const soon = first(n('expiring'), 'due'); const old = first(n('waiting'), 'oldest');
  if (shift) tilesHost.remove(); else glance(tilesHost, [
    { key: 'td-late', label: HEAD.late, value: n('late').length, sub: !n('late').length ? 'nothing is late' : lateDue && lateDue < d.day ? `the first was due ${dayStr(lateDue)}` : 'past the day it should be done' },
    { key: 'td-today', label: HEAD.today, value: n('today').length, sub: n('today').length ? 'to do before the day ends' : 'nothing is for today only' },
    { key: 'td-waiting', label: HEAD.waiting, value: n('waiting').length, sub: !n('waiting').length ? 'nothing waits' : old && old < d.day ? `the oldest is from ${dayStr(old)}` : 'no day is set for these' },
    { key: 'td-expiring', label: HEAD.expiring, value: n('expiring').length, sub: !n('expiring').length ? 'nothing runs out soon' : soon ? `the first on ${dayStr(soon)}` : 'in the next weeks' },
  ]);
  if (lost.length) {
    const w = note(`${lost.length === 1 ? 'One list' : `${lost.length} lists`} could not be read, so something may be missing here: ${lost.map((f) => f.label).join('; ')}.`, 'warn'); w.dataset.fx = 'keep'; w.dataset.say = 'failed';
    const b = el('button', 'btn', 'Read them again'); b.type = 'button'; b.onclick = () => renderTodo(root, param); band.append(w, b);
  }
  let picker = null;
  if (!d.signed_in) {
    const f = el('div', 'depform td-look'); const c = field(f, 'Which job is yours?', { hint: 'This device remembers it.' }); const s = el('select', 'depinput');
    s.innerHTML = `<option value="">All of them</option>${d.jobs.map((j) => `<option value="${j.code}">${esc(j.name)}</option>`).join('')}`; s.value = look || ''; c.bind(s);
    s.onchange = () => { store.set(LOOK, s.value); if (param) location.hash = href('to-do'); else renderTodo(root); };
    /* Asked first while it is not known; once it is, the work comes first. */
    if (look) picker = f; else band.append(f);
  } else if (asked && !d.roles.includes(asked)) band.append(mustRead(`You are looking at the list of the ${esc(ROLE[asked].name)}. <a class="lnk" href="${href('to-do')}">Back to yours</a>.`));

  const told = shift ? await myShift(root, d, all ? [] : mine, { said, redraw: (words) => renderTodo(root, param, words) }) : new Set();
  if (!root.isConnected) return;
  const rest = shown.filter((x) => !told.has(x.key)); if (shift && !all && rest.length) root.append(el('h3', 'c-head ms-rest', 'Everything else that waits'));
  if (!all) byKind(root, rest, d.day, mine);
  if (d.everybody && !asked && (all || d.signed_in)) byJob(root, d, d.signed_in ? d.roles : []);
  if (picker) root.append(picker);
  await emails(root);
  if (!root.isConnected) return;
  pageFoot({ basis: `Read just now from ${d.asked} lists. A line leaves by itself when its job is done on the page it opens; nothing is ticked off here.` }, root);
}

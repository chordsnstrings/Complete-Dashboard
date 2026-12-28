/* YOUR ACCOUNT — #account. Who you are here, what you can see, and your own
   sign-in: password, two-step, where you are signed in, the look, and the
   access you asked for.
   ─────────────────────────────────────────────────────────────────────────
   collector/docs/ULM-DESIGN.md §10.2 ("the account menu … your access, a
   read-only list of your grants and their expiries") and §10.5 ("More →
   Account shows your name and fleet scope, and a sign-out"). Every figure on
   this page is read from the server at the moment the page is drawn —
   /api/auth/me, /api/auth/sessions, /api/auth/requests — and every change is
   sent through access.js post(), which carries the CSRF header and, when the
   server answers "confirm it is you", asks for the password or the code and
   retries. The page decides nothing: a button offered here that the server
   then refuses shows the server's own sentence, in place, never a guess.

   ── THE LOOK ─────────────────────────────────────────────────────────────
   The Look panel (Arkiv or Classic) was here from 2026-09-28 until the
   operator removed the Classic screen on 2026-12-25; index.html stamps Arkiv
   for everyone.

   ── WHAT IS NOT ON THIS PAGE, AND WHY ─────────────────────────────────────
   There is no "change what I sign in with": no route accepts it from the
   person themselves, and a field that the server would ignore is worse than no
   field. A name can be changed since 2026-12-28 (/api/auth/name): the first
   Owner had none, and this page told them to ask the Owner for one. What is
   already written in the records keeps the name it was written with.

   ── AN OWNER'S WAY BACK ──────────────────────────────────────────────────
   The emergency code (api/access/rescue.js) is made here, by an Owner who has
   just confirmed who they are, and shown once: printed, put away, and typed at
   /signin when a phone or a password is lost. The page says when one was made
   and whether it still works; it can never show it again.

   A session is named by the first twelve characters of its token's SHA-256,
   which is what /api/auth/sessions returns: enough to sign one out, nothing a
   thief could use. The token itself never reaches any page.

   The small form kit at the bottom of this file (h, field, msgLine, act,
   oneTimeLink, fleetPicker, roleSelect, endOfDay…) is shared with
   accessadmin.js, which imports it from here: both pages are loaded on
   demand, and this is the one of the two every signed-in person opens. */
import { el, esc, panel, note, tableFrom, dtStr, dateStr } from './ui.js';
import { who, loadWho, getJson, post, signOut, toSignIn, fleetLabel, roleLabel, askForm, firstPage } from './access.js';
import { VIEWS, DRILL_LABEL, viewLabel } from './menu.js';
import { ROLE, ROLES, CLASS, CLASSES, CAP, CAPS, rank } from './access_model.js';
import { registerPasskey, passkeySupported } from './signin_methods.js';

/* A sign-in name as it is dialled or written: 050 000 0001, name@company.com. */
export const signInShown = (n) => (/^\+9715\d{8}$/.test(String(n || '')) ? `0${n.slice(4, 6)} ${n.slice(6, 9)} ${n.slice(9)}` : String(n || ''));
const DAYS = (min) => Math.round(Number(min) / 1440);

/* ═════════════════════════ the page ═════════════════════════ */

export async function accountPage(root, _param, _sub) {
  root.innerHTML = '';
  root.classList.add('acx-page');
  await loadWho();
  /* /api/auth/me now names every grant's role, the company's own included. */
  rememberRoles((who.grants || []).filter((g) => g.name).map((g) => ({ code: g.role, name: g.name })));

  if (!who.signedIn) {
    anonymousPanels(root);
    return { title: 'Your account', sub: 'You are not signed in on this browser' };
  }
  if (who.kind === 'device') {
    devicePanel(root);
    return { title: 'This screen', sub: 'A wall display, signed in with its own screen link' };
  }

  if (who.restricted) {
    /* app.js sends a restricted session to /signin before any page is drawn;
       this is for the phone build and for an address opened directly. The
       server refuses everything but the password and two-step routes until
       the account is set up, so only those two are offered. */
    root.append(note(who.restricted === 'password'
      ? 'Finish setting up your account first: choose your own password below. Until then nothing else here will open.'
      : 'Finish setting up your account first: turn on two-step sign-in below. Your role requires it, and until it is on nothing else here will open.', 'warn'));
    /* Once the step is done the rest of the page can open, so each reloads
       it rather than drawing the next panel into a page built for this one. */
    if (who.restricted === 'password') root.append(passwordPanel({ then: () => location.reload() }));
    else root.append(twoStepPanel({ then: () => location.reload() }));
    root.append(signOutRow());
    return { title: 'Your account', sub: 'Finish setting up your account' };
  }

  const first = startPanel();
  if (first) root.append(first);
  root.append(youPanel());
  if (who.owner && !who.preview) root.append(emergencyPanel());
  if (firstPage(VIEWS) !== 'account' || who.preview) root.append(seesPanel());
  /* Access reviews waiting for this person as a team's lead (ULM §11.3,
     api/public/reviews_ui.js); nothing is drawn when none wait. */
  const reviewsHost = h('div'); root.append(reviewsHost);
  import('./reviews_ui.js').then((m) => m.waitingPanel(reviewsHost)).catch(() => {});
  if (who.owner) root.append(previewPanel());
  root.append(passwordPanel(), twoStepPanel(), passkeysPanel(), mobilePanel(), sessionsPanel(), requestsPanel());
  return { title: 'Your account', sub: `Signed in as ${signInShown(who.user?.email)}` };
}

/* ── not signed in ────────────────────────────────────────────────────── */
function anonymousPanels(root) {
  const p = panel('You are not signed in', null, 'acct-anon');
  p.body.append(el('p', 'acx-p', who.mode === 'enforced'
    ? 'Sign-in is required on FleetMirror. Sign in with the e-mail or mobile you were invited with.'
    : 'Sign-in is optional for now: without an account you still see every page, as before. '
      + 'Signed in, the pages follow your role, and your own settings follow you to any browser.'));
  p.body.append(h('div', { class: 'acx-actions' },
    h('button', { type: 'button', class: 'btn primary', onclick: () => toSignIn() }, 'Sign in')));
  root.append(p.panel);
}

function devicePanel(root) {
  const p = panel('This browser is a wall display', null, 'acct-device');
  p.body.append(el('p', 'acx-p', `It is signed in as the screen “${esc(who.device?.name || 'unnamed')}”, with the Wall display role: `
    + 'company totals, live counts and how fresh the data is. It has no password and no person behind it; '
    + 'the Owner or an Access admin can switch it off from Settings → Access → Screens.'));
  root.append(p.panel);
}

/* WHAT WAITS, FOR WHOM, AND WHO CAN HELP (./access.js firstPage sends a person
   who can open nothing here). Two people were told the same untrue sentence,
   "you hold no role, ask the Owner": somebody nobody had given a role, and
   somebody whose role waited for an Owner's yes. /api/auth/me now names what
   waits (api/access/team_joins.js). Drawn for them only: a person whose pages
   open and who waits for nothing sees no panel. */
const names = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
const anyOf = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}`);
function startPanel() {
  if (who.preview) return null;
  const waiting = who.waiting || [];
  const nothing = firstPage(VIEWS) === 'account';
  if (!waiting.length && !nothing) return null;
  const p = panel(nothing ? 'No page is open to you yet' : 'A role that does not work yet', null, 'acct-start');
  for (const w of waiting) {
    const over = w.fleets?.length ? ` in ${names(w.fleets.map((f) => fleetLabel(f)))}` : '';
    const how = w.starts_at ? `It starts by itself on ${dtStr(w.starts_at)}, Dubai time.`
      : w.waits_for?.length ? `It waits for ${anyOf(w.waits_for)} to say yes.`
        : 'It waits for an Owner who did not ask for it. There is no such Owner yet.';
    p.body.append(h('p', { class: 'acx-p', 'data-acx': 'waits' }, h('b', null, `${w.name}${over}. `),
      w.team ? `Comes with the team ${w.team}. ` : '', how));
  }
  if (nothing && !waiting.length) p.body.append(h('p', { class: 'acx-p' }, 'Nobody has given you a role yet. A role decides which pages you see.'));
  if (who.owners?.length) p.body.append(h('p', { class: 'acx-p', 'data-acx': 'owners' }, `${who.owners.length > 1 ? 'The Owners are' : 'The Owner is'} ${names(who.owners)}. Ask them if this is urgent.`));
  if (nothing && !waiting.length) p.body.append(askForm({ label: 'Ask for a role: say what you do and what you need to see' }));
  return p.panel;
}

async function endPreview(btn, msg = null) {
  const ok = await act(btn, msg, () => post('/api/auth/preview', { role: null }));
  if (ok) location.reload();
}

function signOutRow() {
  return h('div', { class: 'acx-actions acx-signout' },
    h('button', { type: 'button', class: 'btn', onclick: () => signOut() }, 'Sign out'));
}

/* ── you ──────────────────────────────────────────────────────────────── */
function youPanel() {
  const u = who.user || {};
  const p = panel('You', null, 'acct-you');
  const dl = h('dl', { class: 'acx-dl' });
  const row = (k, v) => dl.append(h('dt', null, k), v instanceof Node ? h('dd', null, v) : h('dd', null, String(v)));
  row('Name', nameRow(u));
  row('You sign in with', signInShown(u.email) || '—');
  row('Last sign-in', u.lastLoginAt ? `${dtStr(u.lastLoginAt)} Dubai` : 'This is the first');
  row('Fleets', fleetScopeText());
  if (!who.owner && who.owners?.length) row(who.owners.length > 1 ? 'Owners' : 'Owner', names(who.owners));
  p.body.append(dl);

  const grants = who.grants || [];
  p.body.append(h('h4', { class: 'acx-h4' }, 'Your roles'));
  if (!grants.length) {
    p.body.append(el('p', 'acx-p dim', (who.waiting || []).length ? 'No role works for you yet. See what waits, above.' : 'You have no role yet.'));
  } else {
    const ul = h('ul', { class: 'acx-list' });
    const teamName = (id) => (who.teams || []).find((t) => t.id === id)?.name;
    for (const g of grants) {
      const r = ROLE[g.role];
      ul.append(h('li', null,
        h('b', null, roleName(g.role)),
        h('span', { class: 'dim' }, ` · ${fleetsText(g.fleets, who.fleets)} · ${g.expires_at ? `until ${dateStr(g.expires_at)}` : 'no end date'}`
          + (g.via === 'team' ? ` · through the team ${teamName(g.team_id) || ''}` : '')),
        r?.desc ? h('div', { class: 'acx-sub' }, r.desc) : null));
    }
    p.body.append(ul);
  }
  const teams = who.teams || [];
  p.body.append(h('h4', { class: 'acx-h4' }, 'Your teams'));
  p.body.append(teams.length
    ? h('ul', { class: 'acx-list' }, teams.map((t) => h('li', null, t.name, t.lead ? h('span', { class: 'dim' }, ' · you lead it') : null)))
    : el('p', 'acx-p dim', 'You are in no team.'));
  p.body.append(signOutRow());
  return p.panel;
}

/* The name with a way to change it, in place. */
function nameRow(u) {
  const box = h('div', { 'data-acx': 'my-name' });
  const draw = (edit = false) => {
    if (!edit) {
      box.replaceChildren(u.name ? h('span', null, u.name) : h('span', { class: 'dim' }, 'No name yet.'), ' ',
        h('button', { type: 'button', class: 'btn', onclick: () => draw(true) }, u.name ? 'Change' : 'Add my name'));
      return;
    }
    const input = h('input', { class: 'depinput acx-in', maxLength: 120, autocomplete: 'name', value: u.name || '', id: uid() });
    const msg = msgLine();
    const btn = h('button', { type: 'submit', class: 'btn primary' }, 'Save');
    const form = h('form', { class: 'acx-form' }, field('Your name, as people in the company know you', input, 'Records you have already made keep the name they were made with.'),
      h('div', { class: 'acx-actions' }, btn, h('button', { type: 'button', class: 'btn', onclick: () => draw() }, 'Cancel'), msg));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = await act(btn, msg, () => post('/api/auth/name', { name: input.value }));
      if (!r) return;
      u.name = r.name;
      draw();
    });
    box.replaceChildren(form);
    input.focus();
  };
  draw();
  return box;
}

/* ── the emergency code ───────────────────────────────────────────────── */
function emergencyPanel() {
  const p = panel('Emergency code', 'Your way back in when your phone or password is lost.', 'acct-emergency');
  const draw = async () => {
    let s;
    try { s = await getJson('/api/auth/emergency-code'); } catch (e) { p.body.replaceChildren(note(`Whether a code is kept could not be read: ${e.message}`, 'err')); return; }
    const msg = msgLine();
    const make = h('button', { type: 'button', class: `btn${s.live ? '' : ' primary'}`, 'data-acx': 'emergency-make' }, s.live ? 'Make a new one' : 'Make an emergency code');
    make.addEventListener('click', async () => {
      const r = await act(make, msg, () => post('/api/auth/emergency-code', {}));
      if (r) shown(r);
    });
    p.body.replaceChildren(...[
      s.live ? h('p', { class: 'acx-p' }, h('span', { class: 'pill ok' }, 'Kept'), ` A code was made on ${dateStr(s.made_at)}. It cannot be shown again.`)
        : note('There is no emergency code. Make one now and print it.', 'warn'),
      s.live ? h('p', { class: 'acx-p dim' }, 'Paper lost? Make a new one. The old code stops working at once.') : null,
      h('p', { class: 'acx-p dim' }, 'One code for all Owners. It works once, and every Owner is told.'),
      h('div', { class: 'acx-actions' }, make, msg)].filter(Boolean));
  };
  const shown = ({ code, made_at }) => {
    const lines = ['FleetMirror emergency code', code, `Made on ${dateStr(made_at)}. It works once.`,
      `When an Owner cannot get in: open ${location.host}/signin and choose “I am an Owner and cannot get in”. Type the Owner’s sign-in name, this code and a new password.`,
      'Keep this page where you keep contracts and keys. Do not photograph it.'];
    const done = h('button', { type: 'button', class: 'btn', onclick: () => draw() }, 'I have put it away');
    p.body.replaceChildren(
      note('The code is shown only now. Print it or write it down.', 'warn'),
      h('p', { class: 'acx-secret acx-emergency', 'data-acx': 'emergency-code' }, code),
      h('p', { class: 'acx-p dim' }, 'Capitals, spaces and dashes do not matter when it is typed.'),
      h('div', { class: 'acx-actions' },
        h('button', { type: 'button', class: 'btn primary', onclick: () => printSheet(lines) }, 'Print it'), copyButton(code, 'Copy'), done));
    p.panel.scrollIntoView?.({ block: 'nearest' });
  };
  draw();
  return p.panel;
}

/* One sheet of paper with these lines and nothing else of the page on it
   (access.css .acx-sheet). The first line is a heading, the second is what is
   kept: large, in a type where l and 1 differ. */
function printSheet([head, main, ...rest]) {
  document.querySelector('.acx-sheet')?.remove();
  const sheet = h('div', { class: 'acx-sheet' }, h('h1', null, head),
    (Array.isArray(main) ? main : [main]).map((m) => h('p', { class: 'acx-sheet-main' }, m)), rest.map((t) => h('p', null, t)));
  document.body.append(sheet);
  document.body.classList.add('acx-printing');
  const over = () => { document.body.classList.remove('acx-printing'); sheet.remove(); window.removeEventListener('afterprint', over); };
  window.addEventListener('afterprint', over);
  window.print();
}

function fleetScopeText() {
  const scope = who.access?.scope || [];
  const all = who.fleets || [];
  if (!scope.length) return 'None — your roles cover no fleet yet';
  if (scope.length === all.length) return `Every fleet (${all.map((f) => f.name || fleetLabel(f.id)).join(', ')})`;
  return scope.map((id) => all.find((f) => f.id === id)?.name || fleetLabel(id)).join(', ');
}

/* What the pages will show this person, class by class — the same levels the
   server shapes every answer with (who.access.levelsAny: on at least one of
   their fleets). Where a level holds on some fleets only, it says so, so a
   reader who sees Egari's cash and not Ecosine's is not left guessing. */
function seesPanel() {
  const a = who.access || {};
  const any = a.levelsAny || {};
  const all = a.levels || {};
  const p = panel('What the pages show you', who.preview
    ? `While you preview, this is what ${esc(roleLabel(who.preview))} sees, not you.`
    : 'Your roles decide this. What is not shown is left out of pages and downloads, and the page says so.',
  'acct-sees');
  const groups = [['F', 'In full'], ['M', 'Masked — the last characters only'], ['A', 'Totals only'], ['', 'Not shown']];
  const dl = h('dl', { class: 'acx-dl acx-levels' });
  for (const [lv, label] of groups) {
    const cls = CLASSES.filter((c) => (any[c.code] || '') === lv);
    if (!cls.length) continue;
    dl.append(h('dt', null, label), h('dd', null, cls.map((c) => {
      const partial = lv && (all[c.code] || '') !== lv;
      return `${c.plain}${partial ? ' (on some of your fleets)' : ''}`;
    }).join(', ')));
  }
  p.body.append(dl);
  const caps = a.capsAny || [];
  p.body.append(h('h4', { class: 'acx-h4' }, 'What you can do'));
  const list = h('ul', { class: 'acx-list' }, caps.map((c) => h('li', null, CAP[c]?.name || c,
    CAP[c]?.note ? h('span', { class: 'dim' }, ` — ${CAP[c].note}`) : null)));
  /* The Owner holds all twenty; the list is folded behind one sentence
     rather than printed as a wall of bullets nobody needs to read. */
  if (!caps.length) p.body.append(el('p', 'acx-p dim', who.preview ? 'Nothing: a preview is read-only.' : 'Read only: your roles include no action.'));
  else if (caps.length === CAPS.length) p.body.append(h('details', { class: 'acx-more' }, h('summary', null, `Every action FleetMirror has — all ${caps.length}`), list));
  else p.body.append(list);
  return p.panel;
}

/* ── the Owner previews a role ─────────────────────────────────────────── */
function previewPanel() {
  const p = panel('Preview as a role', 'See the app as one role sees it. You can look, and change nothing until you end it.', 'acct-preview');
  const msg = msgLine();
  if (who.preview) {
    p.body.append(el('p', 'acx-p', `You are previewing <b>${esc(roleLabel(who.preview))}</b>${who.previewFleet ? ` in ${esc(fleetLabel(who.previewFleet))}` : ''}.`),
      h('div', { class: 'acx-actions' },
        h('button', { type: 'button', class: 'btn primary', 'data-acx': 'end-preview', onclick: (e) => endPreview(e.currentTarget, msg) }, 'End the preview'), msg));
    return p.panel;
  }
  /* People, the company's own roles, and the wall display, which is a screen
     and not a person, each under its own heading. */
  const own = who.companyRoles || [];
  const group = (label, rows) => (rows.length ? h('optgroup', { label }, rows.map((r) => h('option', { value: r.code }, r.name))) : null);
  const sel = h('select', { class: 'depinput acx-in', id: uid(), 'data-acx': 'preview-role' },
    group('People', ROLES.filter((r) => r.code !== 'OWN' && !r.device)),
    group('Roles your company made', own),
    group('Screens, not people', ROLES.filter((r) => r.device)));
  const say = () => (ROLE[sel.value] || own.find((r) => r.code === sel.value))?.[ROLE[sel.value] ? 'desc' : 'description'] || '';
  const desc = h('p', { class: 'depnote' }, say());
  sel.addEventListener('change', () => { desc.textContent = say(); });
  const fleets = who.fleets || [];
  const fsel = h('select', { class: 'depinput acx-in', id: uid(), 'data-acx': 'preview-fleet' },
    h('option', { value: '' }, 'Every fleet'), fleets.map((f) => h('option', { value: f.id }, fleetLabel(f.id))));
  const btn = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'start-preview' }, 'Preview this role');
  btn.addEventListener('click', async () => {
    const ok = await act(btn, msg, () => post('/api/auth/preview', { role: sel.value, fleet: fsel.value || null }));
    /* With no page in the address, the app opens the role's own first page. */
    if (ok) location.replace(location.pathname + location.search);
  });
  p.body.append(h('div', { class: 'acx-form' }, field('Role', sel, desc), fleets.length > 1 ? field('Fleet', fsel) : null,
    h('div', { class: 'acx-actions' }, btn, msg)));
  return p.panel;
}

/* A phone changes what is typed: the first letter to a capital, a word to
   another word. Not in a password. */
const AS_TYPED = Object.freeze({ autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' });

/* ── password ─────────────────────────────────────────────────────────── */
function passwordPanel({ then = null } = {}) {
  const p = panel('Password', 'At least 12 characters. Three or four ordinary words are stronger than a short '
    + 'word with symbols, and easier to type on a phone.', 'acct-password');
  const form = h('form', { class: 'acx-form', autocomplete: 'on' });
  const user = h('input', { type: 'text', autocomplete: 'username', value: who.user?.email || '', hidden: true, readOnly: true, tabIndex: -1 });
  const cur = h('input', { ...AS_TYPED, type: 'password', class: 'depinput acx-in', autocomplete: 'current-password', required: true, id: uid(), name: 'current' });
  const nxt = h('input', { ...AS_TYPED, type: 'password', class: 'depinput acx-in', autocomplete: 'new-password', required: true, minLength: 12, id: uid(), name: 'next' });
  const rep = h('input', { ...AS_TYPED, type: 'password', class: 'depinput acx-in', autocomplete: 'new-password', required: true, minLength: 12, id: uid(), name: 'repeat' });
  const msg = msgLine();
  const btn = h('button', { type: 'submit', class: 'btn primary' }, 'Change my password');
  form.append(user, field('Current password', cur), field('New password', nxt), field('New password again', rep),
    h('div', { class: 'acx-actions' }, btn, msg));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (nxt.value !== rep.value) { msg.set('The two new passwords are not the same.', 'bad'); return; }
    if (nxt.value.length < 12) { msg.set('Use at least 12 characters.', 'bad'); return; }
    const ok = await act(btn, msg, () => post('/api/auth/password', { current: cur.value, next: nxt.value }));
    if (!ok) return;
    form.reset();
    msg.set('Changed. Every other browser and phone you were signed in on has been signed out; this one stays signed in.', 'ok');
    await loadWho();
    if (then) setTimeout(then, 1200);
  });
  p.body.append(form);
  return p.panel;
}

/* ── my mobile, for a reset code ──────────────────────────────────────────
   The only place a password-reset code by text message can go. Setting it
   asks the person to confirm it is them (post() opens that dialog on the
   server's "stepup" answer), and it only counts once they have typed back a
   code sent to it. The number is shown masked, even here. */
function mobilePanel() {
  const p = panel('Mobile for a forgotten password', 'If you forget your password, a code can be texted here from the '
    + 'sign-in page. It changes the password only: two-step sign-in is still asked.', 'acct-mobile');
  const draw = () => {
    p.body.replaceChildren();
    const ph = who.user?.phone;
    const msg = msgLine();
    if (who.user?.signsInWith === 'mobile') {
      p.body.append(h('p', { class: 'acx-p' }, `A code goes to ${signInShown(who.user.email)}, the mobile you sign in with.`));
      return;
    }
    /* Without a text service no code can arrive, so no number can be checked. */
    if (!ph && !who.canText) {
      p.body.append(note('FleetMirror cannot send text messages yet, so no mobile can be checked.', 'warn'),
        h('p', { class: 'acx-p' }, 'If you forget your password, ask an Owner or an Access admin for a link.'));
      return;
    }
    if (ph && !p.editing) {
      p.body.append(h('p', { class: 'acx-p' }, `Reset codes go to ${ph.masked}, confirmed ${dateStr(ph.confirmedAt)}.`));
      const change = h('button', { type: 'button', class: 'btn' }, 'Use a different mobile');
      const remove = h('button', { type: 'button', class: 'btn' }, 'Remove it');
      change.addEventListener('click', () => { p.editing = true; draw(); });
      remove.addEventListener('click', async () => {
        const ok = await act(remove, msg, () => post('/api/auth/phone/remove', {}));
        if (!ok) return;
        await loadWho(); draw();
      });
      p.body.append(h('div', { class: 'acx-actions' }, change, remove, msg));
      return;
    }
    const form = h('form', { class: 'acx-form' });
    const num = h('input', { type: 'tel', class: 'depinput acx-in', autocomplete: 'tel', inputMode: 'tel', required: true, id: uid(), placeholder: '050 123 4567' });
    const send = h('button', { type: 'submit', class: 'btn primary' }, 'Text me a code');
    form.append(field('UAE mobile number', num), h('div', { class: 'acx-actions' }, send, msg));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!num.value.trim()) { msg.set('Enter your mobile number.', 'bad'); return; }
      const r = await act(send, msg, () => post('/api/auth/phone', { phone: num.value }));
      if (!r) return;
      const cf = h('form', { class: 'acx-form' });
      const code = h('input', { type: 'text', class: 'depinput acx-in', autocomplete: 'one-time-code', inputMode: 'numeric', maxLength: 6, required: true, id: uid() });
      const ok = h('button', { type: 'submit', class: 'btn primary' }, 'Confirm');
      const m2 = msgLine();
      cf.append(h('p', { class: 'acx-p' }, (r && r.detail) || 'A code is on its way.'), field('Code from the text message', code),
        h('div', { class: 'acx-actions' }, ok, m2));
      cf.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const done = await act(ok, m2, () => post('/api/auth/phone/verify', { code: code.value.trim() }));
        if (!done) return;
        p.editing = false;
        await loadWho(); draw();
      });
      form.replaceWith(cf);
      code.focus();
    });
    p.body.append(form);
    if (ph) {
      const cancel = h('button', { type: 'button', class: 'btn' }, 'Keep the current one');
      cancel.addEventListener('click', () => { p.editing = false; draw(); });
      p.body.append(cancel);
    }
  };
  draw();
  return p.panel;
}

/* ── two-step sign-in ─────────────────────────────────────────────────── */
function twoStepPanel({ then = null } = {}) {
  const p = panel('Two-step sign-in', null, 'acct-twostep');
  const body = p.body;
  const draw = () => {
    if (then && who.user?.totp) { then(); return; }
    body.innerHTML = '';
    const on = Boolean(who.user?.totp);
    const required = Boolean(who.mfaRequired);
    body.append(h('p', { class: 'acx-p', 'data-acx': 'twostep-state' },
      h('span', { class: `pill ${on ? 'ok' : required ? 'bad' : 'dim'}` }, on ? 'On' : 'Off'), ' ',
      on ? 'After your password, signing in asks for the code from your authenticator app.'
        : 'Signing in asks for your password only.'));
    if (!on) body.append(h('p', { class: 'acx-p dim' }, 'With it on, a stolen password is not enough to get in.'));
    if (on) {
      body.append(recoveryLine(body, draw));
      if (required) {
        body.append(el('p', 'acx-p dim', 'Your role needs it, so it stays on.'),
          el('p', 'acx-p dim', `Phone lost? Use a recovery code${who.owner ? ' or the emergency code' : ', or ask an Owner to reset it'}.`));
        return;
      }
      const msg = msgLine();
      const btn = h('button', { type: 'button', class: 'btn' }, 'Turn two-step sign-in off');
      btn.addEventListener('click', async () => {
        const ok = await act(btn, msg, () => post('/api/auth/totp/disable', {}));
        if (!ok) return;
        await loadWho();
        draw();
      });
      body.append(el('p', 'acx-p dim', 'Turning it off asks you to confirm with a code first.'),
        h('div', { class: 'acx-actions' }, btn, msg));
      return;
    }
    /* Unrestricted here, with two-step required and off, can only be a
       session a multi-factor method opened (a passkey, or a provider that
       used two factors — middleware.js identify): saying "nothing opens until
       it is on" to that person would not be true. */
    if (required) {
      body.append(note(who.restricted
        ? 'Your role requires two-step sign-in, so it has to be on before anything else here opens.'
        : 'Your role requires two-step sign-in. This session already counts as two-step — you signed in with a passkey, or with a provider '
          + 'that used two factors. Signing in with your password alone would ask you to set this up first.', 'warn'));
    }
    const msg = msgLine();
    const btn = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'totp-start' }, 'Set up two-step sign-in');
    btn.addEventListener('click', async () => {
      const r = await act(btn, msg, () => post('/api/auth/totp/setup', {}));
      if (r) setupSteps(body, r, draw);
    });
    body.append(h('div', { class: 'acx-actions' }, btn, msg));
  };
  draw();
  return p.panel;
}

/* ── passkeys (and the single sign-on link) ─────────────────────────────
   A passkey is the phone's or laptop's own lock — a fingerprint, a face or
   its PIN — used in place of a password AND a code (ULM-DESIGN §5.1: it
   counts as two-step). Added here only: signed in, and re-confirmed (the
   server asks; post() shows the "confirm it is you" dialog and retries).
   The panel stays HIDDEN while passkeys are off and the person has none and
   no single sign-on link — so with the Owner's switches off this page is
   what it was. With some, it lists them (removable even while the switch is
   off: a way in can always be taken away) and says when they cannot be used. */
function passkeysPanel() {
  const p = panel('Passkeys', null, 'acct-passkeys');
  p.panel.hidden = true;
  const host = h('div');
  const msg = msgLine();
  p.body.append(host, msg);
  const draw = async () => {
    let d;
    try { d = await getJson('/api/auth/passkeys'); } catch (e) {
      p.panel.hidden = false;
      host.replaceChildren(note(`Your passkeys could not be read: ${e.message}`, 'err'));
      return;
    }
    const keys = d.passkeys || [];
    const links = d.sso || [];
    p.panel.hidden = !d.on && !keys.length && !links.length;
    host.replaceChildren();
    host.append(h('p', { class: 'acx-p' }, 'Sign in with your phone’s or laptop’s own lock — a fingerprint, your face or its PIN — '
      + 'instead of your password and a code. Nothing to type, and nothing a fake sign-in page could copy.'));
    if (!d.on && keys.length) host.append(note(`${d.why || 'Passkeys are switched off.'} The ones below cannot sign you in until they are on again; you can still remove them.`, 'warn'));
    if (keys.length) {
      host.append(tableFrom(keys, [
        { label: 'Passkey', key: 'name', render: (k) => `${esc(k.name || 'Passkey')}${k.synced ? ' <span class="pill dim">synced</span>' : ''}`
          + (k.disabled_at ? ' <span class="pill bad">switched off</span>' : '') },
        { label: 'Added', key: 'created_at', render: (k) => esc(dateStr(k.created_at)) },
        { label: 'Last used', key: 'last_used_at', render: (k) => esc(k.last_used_at ? dtStr(k.last_used_at) : 'not yet') },
        { label: '', key: 'id', render: (k) => `<button type="button" class="btn" data-pk-remove="${Number(k.id)}">Remove</button>` },
      ], { compact: true, cards: true, cardLead: 'name' }));
      for (const k of keys.filter((x) => x.disabled_reason)) {
        host.append(note(`${k.name || 'A passkey'} is switched off: ${k.disabled_reason} Remove it, then add it again.`, 'warn'));
      }
    }
    if (d.on) {
      const name = h('input', { class: 'depinput acx-in', maxLength: 60, placeholder: 'Work laptop', 'data-acx': 'passkey-name' });
      const add = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'passkey-add' }, 'Add a passkey');
      add.addEventListener('click', async () => {
        if (!passkeySupported()) { msg.set('This browser cannot make passkeys. Use a current Chrome, Edge, Safari or Firefox.', 'bad'); return; }
        const r = await act(add, msg, () => registerPasskey(post, { name: name.value.trim() }));
        if (!r) return;
        await draw();
        msg.set('Passkey added. Next time, choose “Continue with passkey” on the sign-in page.', 'ok');
      });
      host.append(h('div', { class: 'acx-inrow' }, field('Name it, so you know which device it is', name), add));
    }
    for (const l of links) {
      let at = l.issuer;
      try { at = new URL(l.issuer).host; } catch { /* the issuer as stored */ }
      host.append(h('p', { class: 'acx-p dim', 'data-acx': 'sso-link' },
        `Single sign-on: this account is linked to ${l.email} at ${at}, since ${dateStr(l.created_at)}. An Owner or Access admin can unlink it.`));
    }
  };
  host.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-pk-remove]');
    if (!b) return;
    const r = await act(b, msg, () => post('/api/auth/passkeys/remove', { id: Number(b.dataset.pkRemove) }));
    if (!r) return;
    await draw();
    msg.set(`Passkey removed.${r.signedOut ? ` ${plural(r.signedOut, 'other session was', 'other sessions were')} signed out.` : ''}`, 'ok');
  });
  draw();
  return p.panel;
}

/* The secret is shown three ways because people set this up three ways: a
   QR code for a phone camera, the key in groups of four for typing, and the
   otpauth link for somebody reading this ON the phone that holds the app.
   The QR is drawn by the vendored qrcode-generator (api/public/vendor/
   qrcode.js), black on white whatever the theme, because an inverted code is
   one many phone cameras will not read. If that module cannot load, the key
   and the link still work, and the page says the picture is missing. */
async function setupSteps(host, { secret, uri, same = false }, done, { move = false } = {}) {
  host.innerHTML = '';
  const grouped = String(secret).replace(/(.{4})/g, '$1 ').trim();
  const qrBox = h('div', { class: 'acx-qr', 'data-acx': 'qr' });
  const msg0 = msgLine();
  const fresh = h('button', { type: 'button', class: 'btn', 'data-acx': 'totp-fresh' }, 'Start with a new key');
  fresh.addEventListener('click', async () => {
    const r = await act(fresh, msg0, () => post('/api/auth/totp/setup', { fresh: true, ...(move ? { move: true } : {}) }));
    if (r) setupSteps(host, r, done, { move });
  });
  host.append(h('ol', { class: 'acx-steps' },
    h('li', null, h('p', { class: 'acx-p' }, 'On the phone that has your authenticator app? '), h('p', { class: 'acx-p' }, h('a', { href: uri, class: 'btn primary', 'data-acx': 'otpauth' }, 'Open my authenticator app')),
      h('p', { class: 'acx-p' }, 'On a computer? Scan this picture with the app on your phone:'), qrBox,
      h('p', { class: 'depnote' }, 'Google Authenticator, Microsoft Authenticator and Apple Passwords all work.')),
    h('li', null, h('p', { class: 'acx-p' }, 'Or type this key into the app (spaces do not matter):'),
      h('div', { class: 'acx-link-row' }, h('code', { class: 'acx-secret', 'data-acx': 'secret' }, grouped), copyButton(secret, 'Copy the key')),
      h('p', { class: 'depnote' }, `${same ? 'This is the same key as before. ' : ''}The key stays the same for 30 minutes.`), h('div', { class: 'acx-actions' }, fresh, msg0)),
    h('li', null, h('p', { class: 'acx-p' }, 'Then enter the six-digit code the app now shows for FleetMirror:'))));
  try {
    const { qrcode } = await import('/vendor/qrcode.js');
    const qr = qrcode(0, 'M');
    qr.addData(uri);
    qr.make();
    qrBox.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true, alt: 'QR code to add FleetMirror to an authenticator app' });
  } catch {
    qrBox.append(el('p', 'depnote bad', 'The QR picture could not be drawn in this browser — use the key below instead; it does the same.'));
  }
  const code = h('input', { class: 'depinput acx-in acx-code', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7, id: uid(), 'data-acx': 'totp-code' });
  const msg = msgLine();
  const btn = h('button', { type: 'submit', class: 'btn primary', 'data-acx': 'totp-enable' }, 'Turn it on');
  const cancel = h('button', { type: 'button', class: 'btn', onclick: () => done() }, 'Not now');
  const form = h('form', { class: 'acx-form' }, field('Six-digit code', code), h('div', { class: 'acx-actions' }, btn, cancel, msg));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await act(btn, msg, () => post('/api/auth/totp/enable', { code: code.value.replace(/\s+/g, '') }));
    if (!r) return;
    await loadWho();
    recoveryCodes(host, r.recoveryCodes || [], done);
  });
  host.append(form);
  code.focus?.();
}

/* How many recovery codes are left and whether they were kept; new ones, and the
   move to another phone. Both ask "confirm it is you" first (post() does). */
function recoveryLine(host, done) {
  const rc = who.user?.recovery;
  const box = h('div', { 'data-acx': 'recovery' });
  if (who.preview || !rc) return box;
  const msg = msgLine();
  const fresh = h('button', { type: 'button', class: 'btn', 'data-acx': 'recovery-new' }, 'Make new recovery codes');
  fresh.addEventListener('click', async () => {
    const r = await act(fresh, msg, () => post('/api/auth/recovery/new', {}));
    if (r) recoveryCodes(host, r.recoveryCodes || [], async () => { await loadWho(); done(); }, 'New recovery codes. The older ones do not work any more.');
  });
  const move = h('button', { type: 'button', class: 'btn', 'data-acx': 'totp-move' }, 'Move to another phone');
  move.addEventListener('click', async () => {
    const r = await act(move, msg, () => post('/api/auth/totp/setup', { move: true }));
    if (r) setupSteps(host, r, done, { move: true });
  });
  box.append(!rc.left ? note('No recovery codes left. Make new ones: a lost phone would lock you out.', 'warn')
    : !rc.kept ? note(`Did you keep your ${plural(rc.left, 'recovery code', 'recovery codes')}? If not, make new ones now.`, 'warn')
      : h('p', { class: 'acx-p' }, `Recovery codes: ${rc.left} left.`),
  h('div', { class: 'acx-actions' }, fresh, move, msg));
  return box;
}

function recoveryCodes(host, codes, done, first = 'Two-step sign-in is on. You were signed out on every other browser.') {
  host.innerHTML = '';
  const text = codes.join('\n');
  const name = signInShown(who.user?.email);
  const msg = msgLine();
  const kept = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'recovery-kept' }, 'I have kept them');
  kept.addEventListener('click', async () => {
    const r = await act(kept, msg, () => post('/api/auth/recovery/kept', {}));
    if (!r) return;
    if (who.user?.recovery) who.user.recovery.kept = true;
    done();
  });
  host.append(
    note(first, 'ok'),
    h('p', { class: 'acx-p' }, h('b', null, 'Your recovery codes. '), 'Each lets you in once when you do not have your phone.'),
    h('p', { class: 'acx-p' }, 'They are shown only now. Print them, or save them in a password manager.'),
    h('ul', { class: 'acx-codes', 'data-acx': 'recovery-codes' }, codes.map((c) => h('li', null, h('code', null, c)))),
    h('div', { class: 'acx-actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => printSheet([`FleetMirror recovery codes for ${name}`, codes, 'Use one instead of the code from your app when you do not have your phone. Each works once.']) }, 'Print'),
      h('button', { type: 'button', class: 'btn', onclick: () => download('fleetmirror-recovery-codes.txt',
        `FleetMirror recovery codes for ${name}\nEach works once.\n\n${text}\n`) }, 'Save as a file'),
      copyButton(text, 'Copy'), kept, msg));
}

/* How long this one lasts, in the server's figures (/api/auth/me `session`), and
   what the other kind does. Short lines: a long one is folded away on this page
   (focus.js), and this is the thing people come to ask. */
function stayLines() {
  const s = who.session || {};
  const short = who.owner || (who.access?.capsAny || []).some((c) => c === 'access.manage' || c === 'credentials.write');
  const days = s.phone && s.idle_minutes ? DAYS(s.idle_minutes) : short ? 7 : 30;
  const line = (b, t) => h('p', { class: 'acx-p' }, h('b', null, b), ` ${t}`);
  return h('div', { 'data-acx': 'stay' },
    s.phone ? line('This phone', `stays signed in for ${days} days after you last use it.`)
      : line('This computer', `signs you out after ${s.idle_minutes ? Math.round(s.idle_minutes / 60) : 12} hours without use.`),
    s.phone ? line('An office computer', 'signs you out after 12 hours without use.')
      : line('Your phone', `stays signed in for ${days} days after you last use it.`));
}

/* ── where you are signed in ──────────────────────────────────────────── */
function sessionsPanel() {
  const p = panel('Where you are signed in', null, 'acct-sessions');
  const host = h('div');
  const msg = msgLine();
  p.body.append(stayLines(), host, msg);
  const draw = async () => {
    host.innerHTML = '';
    let d;
    try { d = await getJson('/api/auth/sessions'); } catch (e) {
      host.append(note(`The list could not be read: ${e.message}`, 'err'));
      return;
    }
    const rows = (d.sessions || []).map((s) => ({ ...s, current: s.id === d.current }));
    if (!rows.length) { host.append(el('p', 'acx-p dim', 'The list came back empty, which cannot be right while you read this. Reload the page.')); return; }
    host.append(tableFrom(rows, [
      { label: 'Browser', key: 'ua', render: (s) => `${esc(uaSummary(s.ua))}${s.phone ? ' <span class="pill dim">phone</span>' : ''}${s.current ? ' <span class="pill ok">this one</span>' : ''}`
        + (s.view_as ? ` <span class="pill dim">previewing ${esc(roleName(s.view_as))}</span>` : '') },
      { label: 'Address', key: 'ip', render: (s) => `<span class="mono">${esc(s.ip || '—')}</span>` },
      { label: 'Signed in', key: 'created_at', render: (s) => esc(dtStr(s.created_at)) },
      { label: 'Last used', key: 'last_seen_at', render: (s) => esc(dtStr(s.last_seen_at)) },
      { label: 'Ends, if not used', key: 'ends_at', render: (s) => `${esc(dtStr(s.ends_at))}${s.phone ? '' : `<div class="acx-sub">at the latest ${esc(dtStr(s.expires_at))}</div>`}` },
      { label: '', key: 'id', render: (s) => (s.current
        ? '<button type="button" class="btn" data-out="me">Sign out</button>'
        : `<button type="button" class="btn" data-out="${esc(s.id)}">Sign it out</button>`) },
    ], { compact: true, cards: true, cardLead: 'ua' }));
    if (rows.length > 1) {
      host.append(h('div', { class: 'acx-actions' },
        h('button', { type: 'button', class: 'btn', 'data-out': 'all' }, 'Sign out everywhere else')));
    }
  };
  host.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-out]');
    if (!b) return;
    const which = b.dataset.out;
    if (which === 'me') { signOut(); return; }
    const r = await act(b, msg, () => post('/api/auth/sessions/revoke', which === 'all' ? { all: true } : { id: which }));
    if (!r) return;
    msg.set(which === 'all' ? `Signed out ${plural(r.revoked, 'other session', 'other sessions')}.` : 'Signed out.', 'ok');
    draw();
  });
  draw();
  return p.panel;
}

/* ── the access you asked for ─────────────────────────────────────────── */
const REQ_STATE = {
  open: ['waiting for a decision', 'warn'], approved: ['approved', 'ok'],
  declined: ['declined', 'bad'], withdrawn: ['withdrawn', 'dim'],
};
function requestsPanel() {
  const p = panel('Access you asked for', 'An Owner or an Access admin decides, and the answer comes here.', 'acct-requests');
  (async () => {
    let d;
    try { d = await getJson('/api/auth/requests'); } catch (e) {
      p.body.append(note(`Your requests could not be read: ${e.message}`, 'err'));
      return;
    }
    const rows = d.requests || [];
    if (!rows.length) {
      p.body.append(el('p', 'acx-p dim', 'You have asked for nothing. A page that is not shown to your role has a box to ask with.'));
      return;
    }
    p.body.append(tableFrom(rows, [
      { label: 'Asked', key: 'created_at', render: (r) => esc(dtStr(r.created_at)) },
      { label: 'For', key: 'class_code', render: (r) => esc(requestWhat(r)) },
      { label: 'Why you asked', key: 'reason', render: (r) => esc(r.reason || '—') },
      { label: 'Answer', key: 'status', render: (r) => {
        const [t, tone] = REQ_STATE[r.status] || [r.status, 'dim'];
        return `<span class="pill ${tone}">${esc(t)}</span>${r.decided_at ? ` <span class="dim">${esc(dtStr(r.decided_at))}</span>` : ''}`
          + (r.decision_reason ? `<div class="acx-sub">${esc(r.decision_reason)}</div>` : '');
      } },
    ], { compact: true, cards: true, cardLead: 'class_code' }));
  })();
  return p.panel;
}

export function requestWhat(r) {
  const parts = [];
  const codes = r.classes?.length ? r.classes : r.class_code ? [r.class_code] : [];
  if (codes.length) parts.push(codes.map((c) => CLASS[c]?.plain || c).join(', '));
  if (r.role_code) parts.push(`the ${roleName(r.role_code)} role`);
  /* The page by the name the menu gives it: it read "on #driver/12/money". */
  const view = String(r.view || '').split('/')[0];
  if (view) { const name = DRILL_LABEL[view] || viewLabel(view); parts.push(name === view ? 'on a page of the app' : `on ${name}`); }
  return parts.join(' · ') || 'a role';
}

/* ═════════════════ the form kit, shared with accessadmin.js ═════════════════ */

let seq = 0;
export const uid = () => `acx-${++seq}`;

/* One element, its children, then its properties — in that order so a
   <select>'s value is set after its options exist. `on<event>` binds a
   listener; a non-string value is set as a property (checked, disabled,
   readOnly…); a string becomes an attribute. Children may be nodes, strings
   (always text, never markup) or arrays of either. */
export function h(tag, props = null, ...kids) {
  const n = document.createElement(tag);
  for (const k of kids.flat(3)) if (k != null && k !== false) n.append(k instanceof Node ? k : String(k));
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k === 'for') n.htmlFor = v;
      else if (k === 'dataset') Object.assign(n.dataset, v);
      else if (/^on[a-z]+$/.test(k) && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (typeof v !== 'string' && k in n) n[k] = v;
      else n.setAttribute(k, v === true ? '' : String(v));
    }
  }
  return n;
}

/* A labelled control. `hint` is a sentence under it, or a node. */
export function field(label, control, hint = null) {
  if (!control.id) control.id = uid();
  const w = h('div', { class: 'acx-field' }, h('label', { class: 'deplabel', for: control.id }, label), control);
  if (hint) w.append(hint instanceof Node ? hint : h('p', { class: 'depnote' }, hint));
  return w;
}

/* The line a change reports into: the server's own sentence on a refusal,
   in place, next to the button that was pressed. */
export function msgLine() {
  const m = h('p', { class: 'acx-msg', role: 'status', 'aria-live': 'polite' });
  m.set = (text, tone = '') => { m.textContent = text || ''; m.className = `acx-msg${tone ? ` ${tone}` : ''}`; };
  return m;
}

/* Runs one change: the button is held while it is in flight, and a refusal
   is written to `msg` in the server's words. Returns the answer, or null
   when nothing changed. Cancelling the "confirm it is you" dialog is not an
   error the reader made, so it is said plainly as what it is. */
export async function act(btn, msg, fn) {
  if (btn) btn.disabled = true;
  msg?.set?.('');
  try {
    return (await fn()) || { ok: true };
  } catch (e) {
    msg?.set?.(explain(e), 'bad');
    return null;
  } finally {
    if (btn) btn.disabled = false;
  }
}
export const explain = (e) => (e?.message === 'Not confirmed.'
  ? 'Nothing was changed: you did not confirm it was you.'
  : e?.message || 'The server did not say why.');

export function copyButton(text, label = 'Copy') {
  const b = h('button', { type: 'button', class: 'btn acx-copy' }, label);
  b.addEventListener('click', async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      /* Clipboard refused (an old browser, or a page not served over HTTPS):
         the older route, through a selection. */
      const t = h('textarea', { class: 'acx-offscreen', readOnly: true });
      t.value = text;
      document.body.append(t);
      t.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      t.remove();
    }
    b.textContent = ok ? 'Copied' : 'Select it and copy';
    setTimeout(() => { b.textContent = label; }, 2400);
  });
  return b;
}

function download(name, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* A one-time link (an invitation, a password reset, a wall display's screen
   link): shown this once, because the server keeps only its hash and cannot
   show it again. The full address is printed, not just the path, because it
   is going to be pasted into a message to somebody else. */
export function oneTimeLink({ heading, path, text = null, copy = 'Copy the link', lines = [], key = 'link' }) {
  const url = text || `${location.origin}${path}`;
  const input = h('input', { class: 'depinput acx-in acx-link-url', readOnly: true, value: url, 'aria-label': heading, 'data-acx': key });
  input.addEventListener('focus', () => input.select());
  return h('div', { class: 'acx-link', 'data-acx': `${key}-box` },
    h('p', { class: 'acx-link-h' }, heading),
    h('div', { class: 'acx-link-row' }, input, copyButton(url, copy)),
    lines.filter(Boolean).map((l) => h('p', { class: 'depnote' }, l)));
}

/* ── words for grants, fleets and roles ──────────────────────────────── */
let customNames = {};
/* accessadmin.js hands in the company's own roles once it has read them, so
   a grant of a custom role reads by its name everywhere on both pages. */
export const rememberRoles = (roles = []) => {
  customNames = { ...customNames,
    ...Object.fromEntries(roles.filter((r) => !ROLE[r.code] && r.name).map((r) => [r.code, r.name])) };
};
/* /api/auth/me sends each grant's role name, so a role the company made
   itself reads by its name. Should a name ever be missing, it is said to be
   the company's own rather than passed off as a name. */
export const roleName = (code) => ROLE[code]?.name || customNames[code]
  || (/^C_/.test(String(code || '')) ? `your company’s own role ${code}` : String(code || '—'));

export function fleetsText(fleets, all = []) {
  if (!fleets || !fleets.length) return 'every fleet';
  return fleets.map((id) => all.find((f) => f.id === id)?.name || fleetLabel(id)).join(', ');
}

/* A browser, as a person names it, from its user-agent string. Order
   matters: Edge and Opera also say "Chrome", and Chrome also says "Safari". */
export function uaSummary(ua) {
  const s = String(ua || '');
  if (!s) return 'Unknown browser';
  const browser = /Edg\//.test(s) ? 'Edge' : /OPR\//.test(s) ? 'Opera' : /HeadlessChrome/.test(s) ? 'Chrome (automated)'
    : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Version\/.*Safari/.test(s) ? 'Safari' : 'A browser';
  const os = /iPhone|iPad/.test(s) ? 'iPhone or iPad' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows'
    : /Mac OS X|Macintosh/.test(s) ? 'Mac' : /CrOS/.test(s) ? 'ChromeOS' : /Linux/.test(s) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

export const plural = (n, one, many) => `${Number(n) || 0} ${Number(n) === 1 ? one : many}`;

/* The last moment of a Dubai calendar day, for an end date typed as a day:
   "until 30 Oct" means through the 30th in the city the fleet runs in, not
   midnight UTC — which is 04:00 on the 30th in Dubai. */
export const endOfDay = (d) => (d ? `${d}T23:59:59+04:00` : null);

/* The role chooser. `roles` is the overview's list (built-ins and the
   company's own). Screens' roles are for devices and are left out — a
   person cannot hold one. `mark` names classes to call out beside each role
   that holds them (a request for driver cash lists the roles with cash
   first). */
export function roleSelect(roles, { selected = '', mark = null, blank = 'Choose a role' } = {}) {
  const people = roles.filter((r) => !r.device);
  const holds = (r) => mark && rank(r.levels?.[mark]) > 0;
  const ordered = mark ? [...people.filter(holds), ...people.filter((r) => !holds(r))] : people;
  const sel = h('select', { class: 'depinput acx-in', required: true },
    h('option', { value: '' }, blank),
    ordered.map((r) => h('option', { value: r.code },
      `${r.name}${r.custom ? ' (your company’s own)' : ''}${holds(r) ? ` — includes ${CLASS[mark]?.plain || mark}` : ''}`)));
  sel.value = selected || '';
  return sel;
}

/* The fleet chooser: every fleet — now and any added later — or only the
   ones ticked. The server reads no fleets as every fleet, so "every" sends
   none rather than today's list, which would quietly exclude a fleet added
   next month. */
export function fleetPicker(fleets = [], { name = uid() } = {}) {
  const every = h('input', { type: 'checkbox', checked: true, id: uid(), 'data-acx': 'fleet-every' });
  const boxes = fleets.map((f) => h('input', { type: 'checkbox', value: f.id, id: uid(), name, disabled: true, 'data-fleet': f.id }));
  const list = h('div', { class: 'acx-fleets-only' }, fleets.map((f, i) => h('label', { class: 'acx-check', for: boxes[i].id }, boxes[i], f.name || fleetLabel(f.id))));
  /* What a fleet-limited grant gets, said before it is given. 77 read routes
     combine every fleet's records with no fleet on their rows (a person's
     page, a car's page, the day, the overview's figures), or count every
     fleet beside rows that could be narrowed (the HR roster, the vehicle
     feeds); the server refuses
     them to a reader limited to some fleets, with that reason
     (api/access/middleware.js judge()). */
  const limits = h('p', { class: 'depnote acx-fleet-limits' },
    'Limited to some fleets, this person sees those fleets’ lists and totals. Pages that combine every '
    + 'fleet’s records — the overview figures, the day, a driver’s or a car’s page, the HR documents, the vehicle feeds — '
    + 'stay closed to them, '
    + 'and say why. Choose every fleet if they need those pages.');
  limits.hidden = true;
  every.addEventListener('change', () => {
    boxes.forEach((b) => { b.disabled = every.checked; if (every.checked) b.checked = false; });
    list.classList.toggle('off', every.checked);
    limits.hidden = every.checked;
  });
  list.classList.add('off');
  const node = h('fieldset', { class: 'acx-fleets' }, h('legend', { class: 'deplabel' }, 'Fleets'),
    h('label', { class: 'acx-check', for: every.id }, every, 'Every fleet, including any added later'), list, limits);
  return {
    node,
    /* null = every fleet; [] = none ticked, which the caller refuses. */
    value: () => (every.checked ? null : boxes.filter((b) => b.checked).map((b) => b.value)),
  };
}

/* SET UP → ACCESS — #access[/<tab>[/<id>]]. Who has an account, what each
   of them may see and do, and the company's own sign-in settings.
   ─────────────────────────────────────────────────────────────────────────
   collector/docs/ULM-DESIGN.md §10.4 is the screen; §6.4 (the ceiling, the
   second Owner), §11.2 (a user's lifecycle), §11.3 (reviews) and §12 (the
   audit log) are the rules it draws. The rules are ENFORCED in
   api/access/routes.js and nowhere else: this page offers a change and shows
   whatever the server answers, in its own words, beside the button that was
   pressed. So a manager who is not an Owner sees the Approve button on a
   pending grant replaced by the sentence saying only an Owner approves — and
   if the page ever got that wrong, the server's refusal would say so in the
   same place. Nothing here is a second copy of a rule that can drift.

   ── SUB-PAGES ARE ADDRESSES, NOT MODALS ──────────────────────────────────
   #access (people), #access/person/<id>, #access/teams, #access/roles,
   #access/requests, #access/approvals, #access/reviews, #access/screens,
   #access/audit, #access/settings. Each can be linked to, reloaded and sent
   to a colleague ("the request on #access/requests"), which a dialog cannot.
   Everything is read from GET /api/access/overview (one request, no cache —
   access.js getJson, never data.js's stale-while-revalidate, because these
   answers are about people and must not outlive the session that read them)
   plus the three lists that have their own routes: reviews, the audit log,
   and requests already decided.

   ── ONE-TIME LINKS ───────────────────────────────────────────────────────
   An invitation, a reset and a screen link are shown ONCE: the server keeps
   only a hash of the token, so the page that receives it is the only place it
   will ever be readable. It is printed as a full address with a copy button,
   at the top of the tab (and scrolled to), and it survives the tab redrawing
   itself after the change — it is lost only when the reader leaves or makes
   another change, and the box says so.

   ── EMPTY IS A SENTENCE ──────────────────────────────────────────────────
   Every list that can be empty says what would appear in it and how it gets
   there. "No requests" alone reads the same as "requests are broken". */
import { el, esc, panel, note, dayField, tableFrom, tabBar, dtStr, dateStr, money, glance, glanceBand, absenceBand, pageFoot } from './ui.js';
import { who, loadWho, getJson, post, closedBlock, toSignIn } from './access.js';
import { dubaiDay } from './tz.js';
import { CLASSES, CAPS, CAP, LEVEL_NAME, rank, roleIsSensitive } from './access_model.js';
import {
  h, field, msgLine, act, oneTimeLink, roleSelect, fleetPicker, endOfDay, roleName, rememberRoles,
  fleetsText, plural, requestWhat, uid, explain,
} from './account.js';
/* Passkeys and single sign-on: the Owner's switches and a person's methods. */
import { signinMethodsPanel, personSigninMethods } from './signin_methods_admin.js';
/* Going to required sign-in: the readiness page, a list of people, sending links. */
import { goLiveTab, afterOnPeople, asked } from './golive.js';
import { inviteManyTab } from './golive_invite.js';
import { sendBox, sentWords, line } from './golive_send.js';
import { startWords, wholeCompany, nameOfSignin, whenOf, dayOf, listOf, count } from './golive_words.js';

const TABS = [
  { id: 'ready', label: 'Ready to switch on', sub: 'What must be true before everyone is asked to sign in, and the switch itself' },
  { id: 'people', label: 'People', sub: 'Everyone with an account: their roles, fleets, teams and sign-in' },
  { id: 'teams', label: 'Teams', sub: 'Named groups whose members all hold the team’s roles' },
  { id: 'roles', label: 'Roles', sub: 'What each role sees, class by class, and what it can do' },
  { id: 'requests', label: 'Requests', sub: 'Access people asked for from a page that was not open to them' },
  { id: 'approvals', label: 'Approvals', sub: 'Sensitive grants waiting for an Owner' },
  { id: 'reviews', label: 'Reviews', sub: 'Every quarter, and monthly for sensitive access: each role and team place kept or taken out, line by line' },
  { id: 'screens', label: 'Screens', sub: 'Wall displays: signed in with a screen link, no person behind them' },
  { id: 'audit', label: 'Audit', sub: 'Who did what, when — append-only, each entry chained to the one before' },
  { id: 'settings', label: 'Settings', sub: 'Whether sign-in is required, and the company-wide sign-in rules' },
];
const TAB = Object.fromEntries(TABS.map((t) => [t.id, t]));

/* ═════════════════════════ the page ═════════════════════════ */

export async function accessPage(root, param, sub) {
  root.innerHTML = '';
  root.classList.add('acx-page');
  await loadWho();
  const title = { title: 'Access', sub: 'Who can sign in, and what each person may see and do' };

  if (!who.signedIn || who.kind !== 'user') {
    root.append(closedBlock({ title: 'Sign in to manage access',
      detail: who.mode === 'enforced'
        ? 'Managing access needs an account. Sign in as the Owner or an Access admin.'
        : 'Sign-in is optional for now, so every other page opens without an account — but deciding who may see what is done by a named, signed-in Owner or Access admin, so that every change carries their name.' }));
    root.append(h('div', { class: 'acx-actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => toSignIn() }, 'Sign in')));
    return title;
  }
  if (who.preview) {
    root.append(closedBlock({ title: 'Access cannot be changed while you preview a role',
      detail: `You are previewing the ${roleName(who.preview)} role, which is read-only — and a ${roleName(who.preview)} does not manage access. End the preview on your account page to come back here as yourself.` }));
    root.append(h('p', { class: 'acx-p' }, h('a', { href: '#account' }, 'Your account → End the preview')));
    return title;
  }
  if (!(who.access?.caps || []).includes('access.manage')) {
    root.append(closedBlock({ view: 'access', title: 'Access is managed by the Owner and Access admins',
      detail: 'Your role does not include inviting people or changing what they can see. If you need to, ask for it below — the Owner or an Access admin decides.' }));
    return title;
  }

  const tabId = param === 'person' ? 'people' : (TAB[param] ? param : 'people');
  const drawn = { person: personTab, invite: inviteManyTab }[param] || RENDER[tabId];
  const bar = h('div');
  const flash = h('div', { class: 'acx-flash', 'data-acx': 'flash' });
  const host = h('div', { class: 'acx-tab', 'data-acx-tab': ['person', 'invite'].includes(param) ? param : tabId });
  /* Under the page contract: 00 after the tabs, † and the colophon after the
     tab, both redrawn on every reload from the same overview (accessContract). */
  const band = h('div', { 'data-acx': 'glance' });
  const tail = h('div', { 'data-acx': 'absence' });
  /* The readiness page opens with where things stand, and a list of people with the
     list: six counts above either would be read first. */
  band.hidden = tail.hidden = [goLiveTab, inviteManyTab].includes(drawn);
  root.append(bar, band, flash, host, tail);

  const ctx = { flash, host, sub, param };
  /* What a change reports is painted once the tab has been redrawn from the
     server's answer, never before: a "revoked" line above a table still
     listing the grant would be the page contradicting itself. A change calls
     say() and then reload(); reload() is already running when the queued
     paint comes due, so it waits for the redraw and is painted at its end. */
  let pending = null; let reloading = false;
  const paint = () => { if (pending) { flash.replaceChildren(note(...pending)); pending = null; } };
  ctx.say = (text, tone = 'ok') => { pending = [text, tone]; queueMicrotask(() => { if (!reloading) paint(); }); };
  ctx.showLink = (box) => { flash.replaceChildren(box); box.scrollIntoView?.({ block: 'center' }); };
  ctx.reload = async () => {
    reloading = true;
    try {
      try { build(ctx, await getJson('/api/access/overview')); } catch (e) {
        host.replaceChildren(note(`The access lists could not be read: ${e.message}`, 'err'));
        return;
      }
      bar.replaceChildren(tabBar(TABS.map((t) => ({ ...t, label: tabLabel(t, ctx) })), tabId,
        (id) => (id === 'people' ? '#access' : `#access/${id}`)));
      host.replaceChildren();
      await drawn(host, ctx);
      accessContract(band, tail, root, ctx);
    } finally {
      reloading = false;
      paint();
    }
  };
  await ctx.reload();
  if (param === 'person') {
    const u = ctx.byId?.get(Number(sub));
    return { title: u ? (u.name || u.email) : 'Access', sub: u ? `${u.email} — their access, teams and sign-in` : 'No such person' };
  }
  if (param === 'invite') return { title: 'Access', sub: 'Invite many people from one list' };
  return { title: 'Access', sub: TAB[tabId].sub };
}

/* ── the page contract (HANDOFF §4.5) ─────────────────────────────────────
   From the one overview answer every tab already reads:
     00  who has an account (the hero, its sub the People tab's status
         counts, whose tile row it replaces), two-step on the active accounts,
         the sensitive grants waiting for an Owner, the requests waiting, the
         wall screens, and whether sign-in is required — all counted from
         GET /api/access/overview, nothing derived;
     01… the tab's panels, numbered by arkiv.css;
     †   what this page cannot know: who reads without an account while
         sign-in is optional, who stands in front of a wall screen, and the
         platforms' own portal logins, which are not this product's accounts;
     the colophon. The old skin draws exactly what it drew before. */
function accessContract(band, tail, root, ctx) {
  const users = ctx.users || [];
  const count = (s) => users.filter((u) => u.status === s).length;
  const active = users.filter((u) => u.status === 'active');
  const screens = (ctx.devices || []).filter((d) => !d.revoked_at).length;
  const pending = (ctx.grants || []).filter((g) => g.status === 'pending').length;
  const required = ctx.config?.mode === 'enforced';
  band.replaceChildren();
  glance(glanceBand(band, 'As the server answered when this page opened').tilesHost, [
    { label: 'People with an account', value: String(users.length), hero: true,
      sub: [`${count('active')} active`, `${count('invited')} invited`, `${count('suspended')} suspended`,
        count('offboarded') ? `${count('offboarded')} offboarded` : null].filter(Boolean).join(' · ') },
    { label: 'Two-step on', value: `${active.filter((u) => u.totp_enabled).length} of ${active.length}`, sub: 'of the active accounts' },
    { label: 'Waiting for an Owner', value: String(pending), sub: 'sensitive grants, which an Owner approves' },
    { label: 'Requests', value: String((ctx.requests || []).length), sub: 'asked for from a page that was not open to them' },
    { label: 'Wall screens', value: String(screens), sub: 'signed in with a screen link, no person behind them' },
    { label: 'Sign-in', value: required ? 'Required' : 'Optional',
      sub: required ? 'every page needs an account' : 'pages open without an account; managing access does not' },
  ]);
  tail.replaceChildren();
  absenceBand(tail, [
    { label: 'Who reads without an account', fig: null, none: required ? 'Nobody' : 'No name',
      why: required ? 'Sign-in is required, so every reader has an account and a name.'
        : 'Sign-in is optional, so a visitor without an account still opens the product, and what they read carries no name.' },
    { label: 'Who stands at a wall screen', fig: null, none: 'Not known',
      why: 'A screen signs in with its own link and has no person behind it, so who reads it is not recorded.' },
    { label: 'The platforms’ own logins', fig: null, none: 'Not managed here',
      why: 'The Uber, Bolt and Yango portals have their own accounts, kept on each platform; this page neither sees nor changes them.' },
  ]);
  pageFoot({ colophon: ['Access', `${users.length} ${users.length === 1 ? 'person' : 'people'}`,
    required ? 'sign-in required' : 'sign-in optional'] }, root);
}

function tabLabel(t, ctx) {
  const n = t.id === 'requests' ? ctx.requests.length
    : t.id === 'approvals' ? ctx.grants.filter((g) => g.status === 'pending').length : 0;
  return n ? `${t.label} · ${n}` : t.label;
}

/* Everything the tabs look things up by, from one overview answer. */
function build(ctx, ov) {
  rememberRoles(ov.roles || []);
  Object.assign(ctx, {
    ov, me: ov.me || {}, owner: Boolean(ov.me?.owner), users: ov.users || [], teams: ov.teams || [],
    grants: ov.grants || [], requests: ov.requests || [], devices: ov.devices || [], fleets: ov.fleets || [],
    roles: ov.roles || [], config: ov.config || {}, owners: ov.owners || [],
  });
  ctx.byId = new Map(ctx.users.map((u) => [u.id, u]));
  ctx.teamById = new Map(ctx.teams.map((t) => [t.id, t]));
  ctx.roleBy = new Map(ctx.roles.map((r) => [r.code, r]));
  ctx.nameOf = (id) => { const u = ctx.byId.get(Number(id)); return u ? (u.name || u.email) : (id == null ? 'the system' : `person #${id}`); };
  ctx.personLink = (id) => {
    const u = ctx.byId.get(Number(id));
    return u ? `<a href="#access/person/${u.id}">${esc(u.name || u.email)}</a>` : esc(ctx.nameOf(id));
  };
  ctx.directGrants = (uid) => ctx.grants.filter((g) => g.user_id === uid);
  ctx.teamsOf = (uid) => ctx.teams.filter((t) => t.members.includes(uid));
  ctx.teamGrants = (tid) => ctx.grants.filter((g) => g.team_id === tid);
}

const RENDER = {
  ready: goLiveTab,
  people: peopleTab, teams: teamsTab, roles: rolesTab, requests: requestsTab, approvals: approvalsTab,
  reviews: reviewsTab, screens: screensTab, audit: auditTab, settings: settingsTab,
};

/* ── shared pieces ────────────────────────────────────────────────────── */
function grantText(g, ctx) {
  const bits = [roleName(g.role_code), fleetsText(g.fleets, ctx.fleets), g.expires_at ? `until ${dateStr(g.expires_at)}` : 'no end date'];
  if (g.status === 'pending') bits.push('waiting for an Owner’s approval');
  else if (g.effective_at && new Date(g.effective_at).getTime() > Date.now()) bits.push(`takes effect ${dtStr(g.effective_at)}`);
  return bits.join(' · ');
}
const empty = (text) => el('p', 'acx-p acx-empty', esc(text));

/* A reason, asked for in place before a change that ends something. */
function askReason(host, { prompt, confirm, onConfirm, danger = false }) {
  host.replaceChildren();
  const input = h('input', { class: 'depinput acx-in', required: true, minLength: 3, 'data-acx': 'reason' });
  const msg = msgLine();
  const go = h('button', { type: 'submit', class: `btn${danger ? ' primary' : ''}`, 'data-acx': 'confirm' }, confirm);
  const form = h('form', { class: 'acx-form acx-ask' }, field(prompt, input),
    h('div', { class: 'acx-actions' }, go, h('button', { type: 'button', class: 'btn', onclick: () => host.replaceChildren() }, 'Cancel'), msg));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (input.value.trim().length < 3) { msg.set('Say briefly why — it is kept in the audit log.', 'bad'); return; }
    await act(go, msg, () => onConfirm(input.value.trim()));
  });
  host.append(form);
  input.focus?.();
}

/* A role, its fleets and an optional end date — the three things every grant
   carries — plus what the chosen role is and WHEN IT STARTS, before anything is
   pressed (docs/ULM-DESIGN.md §17.2 points 6, 7 and 12). The form used to say only
   that a role "can need a second Owner", and an Owner learned from the answer whether
   it did. The server says it for every role (overview `starts`), by the rule it will
   judge the press with.
   Cash desk, HR and Finance are always every fleet: one safe, one set of papers, one
   set of books. Choosing one fleet for them opened half their pages. */
function grantFields(ctx, { selected = '', mark = null, onRole = null } = {}) {
  const role = roleSelect(ctx.roles, { selected, mark });
  const about = h('p', { class: 'depnote', 'data-fx': 'keep' });
  const starts = h('p', { class: 'gl-starts', 'data-fx': 'keep', 'data-acx': 'starts' });
  const fleets = fleetPicker(ctx.fleets);
  const whole = h('p', { class: 'depnote', 'data-fx': 'keep' }, 'Every fleet. This role is never given for one fleet: the cash, the books and the HR papers are kept for the company as a whole.');
  const ends = h('input', { type: 'date', class: 'depinput acx-in', min: dubaiDay() });
  const explainRole = () => {
    const r = ctx.roleBy.get(role.value);
    about.textContent = r ? [r.desc || '', r.timeboxed ? 'This role must have an end date.' : ''].filter(Boolean).join(' ') : '';
    const s = r && ctx.ov.starts?.[r.code]; const w = s ? startWords(s) : '';
    starts.textContent = !w ? '' : s.refuse ? w : `This role ${w}.${s.status === 'pending' || s.hours ? ` ${s.why || ''}` : ''}`.trim();
    starts.classList.toggle('bad', Boolean(s?.refuse));
    whole.hidden = !wholeCompany(r); fleets.node.hidden = !whole.hidden;
    onRole?.(r);
  };
  role.addEventListener('change', explainRole);
  explainRole();
  const node = h('div', { class: 'acx-grant' },
    field('Role', role, h('div', null, about, starts)), h('div', null, fleets.node, whole),
    field('Ends (optional)', dayField(ends), 'Access stops at the end of this day, Dubai time. Leave it empty for no end date.'));
  return {
    node, role,
    value() {
      const r = ctx.roleBy.get(role.value);
      if (!r) return { error: 'Choose a role.' };
      const f = wholeCompany(r) ? null : fleets.value();
      if (f && !f.length) return { error: `Tick at least one fleet for ${r.name}, or choose every fleet.` };
      if (r.timeboxed && !ends.value) return { error: `${r.name} must have an end date.` };
      return { role: r.code, fleets: f, expires_at: endOfDay(ends.value) };
    },
  };
}

/* One click arms a button and a second one within a few seconds fires it —
   for the changes that end something for somebody else. */
function armed(label, sure, onFire) {
  const b = h('button', { type: 'button', class: 'btn' }, label);
  let armedAt = 0;
  b.addEventListener('click', () => {
    if (Date.now() - armedAt < 6000) { armedAt = 0; b.textContent = label; b.classList.remove('primary'); onFire(b); return; }
    armedAt = Date.now();
    b.textContent = sure;
    b.classList.add('primary');
    setTimeout(() => { if (armedAt && Date.now() - armedAt >= 6000) { armedAt = 0; b.textContent = label; b.classList.remove('primary'); } }, 6100);
  });
  return b;
}

/* ═════════════════════════ People ═════════════════════════ */
/* WHERE A PERSON STANDS, IN WORDS. "invited" said the same for a link sent an hour
   ago, one that ended last month and one nobody ever sent (found 2026-12-28), and an
   account that was opened and never used again looked like everybody's. */
function standing(u) {
  const l = u.link; const went = ['email', 'text'].filter((v) => u.sent?.[v]?.ok && (!l || new Date(u.sent[v].at) >= new Date(new Date(l.made_at).getTime() - 5000)));
  const by = went.length ? ` by ${listOf(went.map((v) => (v === 'email' ? 'e-mail' : 'text')))}` : '';
  if (u.status === 'offboarded') return ['Left', 'dim', u.offboarded_at ? dayOf(u.offboarded_at) : ''];
  if (u.status === 'suspended') return ['Suspended', 'bad', u.suspended_reason || ''];
  if (u.last_login_at) return ['Signed in', 'ok', `last ${whenOf(u.last_seen_at && new Date(u.last_seen_at) > new Date(u.last_login_at) ? u.last_seen_at : u.last_login_at)}`];
  if (u.status === 'active') return ['Never signed in', 'warn', 'the account is made and nobody used it'];
  if (!l) return ['No link yet', 'warn', 'nothing was sent'];
  return l.live ? [went.length ? 'Link sent' : 'Link made', 'warn', `${went.length ? `${dayOf(l.made_at)}${by}, ` : 'not sent from here, '}works until ${whenOf(l.ends_at)}`]
    : ['Link ended', 'bad', `on ${dayOf(l.ends_at)}, never used`];
}
const waitingToEnter = (u) => ['invited', 'active'].includes(u.status) && !u.last_login_at;
const asPerson = (u) => ({ id: u.id, name: u.name || nameOfSignin(u.email), signin: nameOfSignin(u.email), email: u.email.includes('@') ? u.email : null, mobile: u.mobile });

function peopleTab(host, ctx) {
  const users = ctx.users;
  /* Under the page contract these counts are 00's (accessContract): printed
     here as well they would be the same figures twice, one band apart. */
  if (ctx.owner && ctx.config.mode === 'enforced') { const box = h('div'); host.append(box); afterOnPeople(box, ctx); }

  const p = panel('Everyone with an account', 'Click a name to change their roles, teams or sign-in.', 'acx-people');
  const q = h('input', { type: 'search', class: 'depinput acx-in', placeholder: 'Name, e-mail or mobile', 'data-acx': 'people-search' });
  const st = h('select', { class: 'depinput acx-in', 'data-acx': 'people-status' },
    h('option', { value: 'current' }, 'Everybody who works here'), h('option', { value: 'waiting' }, 'Not signed in yet'), h('option', { value: 'all' }, 'Also people who left'),
    h('option', { value: 'suspended' }, 'Suspended'), h('option', { value: 'offboarded' }, 'Left'));
  const rl = h('select', { class: 'depinput acx-in' }, h('option', { value: '' }, 'Any role'),
    ctx.roles.filter((r) => !r.device).map((r) => h('option', { value: r.code }, r.name)));
  const tableHost = h('div'); const sendHost = h('div');
  p.body.append(h('div', { class: 'acx-filters' }, field('Find', q), field('Show', st), field('Role', rl)), sendHost, tableHost);
  const digits = (s) => String(s || '').replace(/\D/g, '').replace(/^(971|0)/, '');
  const draw = () => {
    const needle = q.value.trim().toLowerCase(); const num = digits(needle);
    const rows = users.filter((u) => ({ all: true, current: u.status !== 'offboarded', waiting: waitingToEnter(u) }[st.value] ?? u.status === st.value))
      .filter((u) => !needle || `${u.name} ${u.email}`.toLowerCase().includes(needle) || (num.length > 3 && (digits(u.email).includes(num) || digits(u.mobile).includes(num))))
      .filter((u) => !rl.value || ctx.directGrants(u.id).some((g) => g.role_code === rl.value)
        || ctx.teamsOf(u.id).some((t) => ctx.teamGrants(t.id).some((g) => g.role_code === rl.value)));
    tableHost.replaceChildren(); sendHost.replaceChildren();
    if (!rows.length) {
      tableHost.append(empty(!users.length ? 'Nobody has an account yet. Invite the first person below.'
        : st.value === 'waiting' && !needle && !rl.value ? 'Everybody with an account has signed in.' : 'Nobody matches these filters.'));
      return;
    }
    /* A link for many is asked for where the list of them is on the screen. */
    const some = rows.filter((u) => waitingToEnter(u) && u.id !== ctx.me.id);
    if (st.value === 'waiting' && some.length) {
      const b = h('button', { type: 'button', class: 'btn', 'data-acx': 'people-send' }, some.length === 1 ? `Send ${some[0].name || nameOfSignin(some[0].email)} a new link` : `Send new links to these ${some.length}`);
      b.addEventListener('click', () => sendHost.replaceChildren(sendBox(some.map(asPerson), { owner: ctx.owner, ways: ctx.ov.ways || {}, textParts: ctx.ov.text_parts || 1, onClose: () => ctx.reload() })));
      sendHost.append(h('div', { class: 'acx-actions gl-over' }, b));
    }
    const table = tableFrom(rows, [
      { label: 'Person', key: 'name', sortValue: (u) => (u.name || u.email).toLowerCase(),
        render: (u) => `${ctx.personLink(u.id)}${ctx.owners.includes(u.id) ? ' <span class="pill">Owner</span>' : ''}<div class="acx-sub">${esc(nameOfSignin(u.email))}</div>` },
      { label: 'Sign-in', key: 'status', sortValue: (u) => (u.last_login_at ? Date.parse(u.last_login_at) : waitingToEnter(u) ? 0 : -1), render: (u) => { const [t, tone, more] = standing(u);
        return `<span class="pill ${tone}">${esc(t)}</span>${more ? `<div class="acx-sub">${esc(more)}</div>` : ''}`
          + (u.locked_until && new Date(u.locked_until) > new Date() ? `<div class="acx-sub">locked until ${esc(whenOf(u.locked_until))}, after wrong passwords</div>` : ''); } },
      { label: 'Roles', key: 'roles', sortValue: (u) => ctx.directGrants(u.id).length, render: (u) => {
        const own = ctx.directGrants(u.id).map((g) => `<div>${esc(grantText(g, ctx))}</div>`);
        const viaTeams = ctx.teamsOf(u.id).flatMap((t) => ctx.teamGrants(t.id)
          .map((g) => `<div>${esc(grantText(g, ctx))} <span class="dim">· through ${esc(t.name)}</span></div>`));
        return [...own, ...viaTeams].join('') || '<span class="dim">no role, so every page is closed to them</span>';
      } },
      { label: 'Teams', key: 'teams', sortValue: (u) => ctx.teamsOf(u.id).length,
        render: (u) => esc(ctx.teamsOf(u.id).map((t) => t.name).join(', ')) || '<span class="dim">none</span>' },
      { label: 'Two-step', key: 'totp_enabled', sortValue: (u) => (u.totp_enabled ? 1 : 0),
        render: (u) => (u.totp_enabled ? '<span class="pill ok">on</span>' : '<span class="pill dim">off</span>') },
    ], { sortable: true, sortId: 'acx-people', defaultSort: { key: 'name', dir: 'asc' }, cards: false });
    table.classList.add('gl-people');
    /* On a phone, one line a person: a card with five labels made forty people 18
       screens long. The name opens everything else. */
    const list = h('ul', { class: 'gl-plist' }, rows.slice().sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email)).map((u) => { const [t, tone, more] = standing(u);
      const held = [...new Set([...ctx.directGrants(u.id), ...ctx.teamsOf(u.id).flatMap((x) => ctx.teamGrants(x.id))].map((g) => roleName(g.role_code)))];
      return h('li', null, h('a', { href: `#access/person/${u.id}` }, h('span', { class: 'gl-pn' }, h('b', null, u.name || nameOfSignin(u.email)), h('span', { class: 'acx-sub' }, held.join(', ') || 'no role')),
        h('span', { class: 'gl-ps' }, h('span', { class: `pill ${tone}` }, t), h('span', { class: 'acx-sub' }, more)))); }));
    tableHost.append(table, list);
  };
  [q, st, rl].forEach((c) => c.addEventListener(c === q ? 'input' : 'change', draw));
  draw();
  host.append(p.panel, invitePanel(ctx));
}

/* ONE PERSON. The link leaves by e-mail or text now; it used to be shown to whoever
   made it, with "nothing is emailed from here". Only an Owner still sees it, as the
   way that is left when neither works. */
function invitePanel(ctx) {
  const p = panel('Invite a person', null, 'acx-invite'); const from = asked.invite; asked.invite = null;
  p.body.append(line('They get a link that works once and choose their own password.'),
    h('div', { class: 'acx-actions gl-over' }, h('a', { class: 'btn', href: '#access/invite', 'data-acx': 'many' }, 'Invite many from a list')));
  const email = h('input', { type: 'email', class: 'depinput acx-in', autocomplete: 'off', value: from?.contact.includes('@') ? from.contact : '', 'data-acx': 'invite-email' });
  const mobile = h('input', { type: 'tel', class: 'depinput acx-in', autocomplete: 'off', value: from && !from.contact.includes('@') ? from.contact : '', placeholder: '050 123 4567', 'data-acx': 'invite-mobile' });
  const name = h('input', { class: 'depinput acx-in', autocomplete: 'off', value: from?.name || '', 'data-acx': 'invite-name' });
  const reason = h('input', { class: 'depinput acx-in', 'data-acx': 'invite-reason' });
  const whyLabel = () => (needsWhy() ? 'Why they need it' : 'Why they need it (optional)');
  const why = field('Why they need it (optional)', reason, 'Needed for a role that opens cash, pay, HR papers or who may see what.');
  const rows = h('div', { class: 'acx-grants' });
  const grants = [];
  const needsWhy = () => grants.some((g) => { const r = ctx.roleBy.get(g.role.value); return r && roleIsSensitive(r); });
  const addRow = () => {
    const g = grantFields(ctx, { onRole: () => { why.querySelector('label').textContent = whyLabel(); } });
    const box = h('div', { class: 'acx-grant-row' }, g.node);
    const drop = h('button', { type: 'button', class: 'btn acx-drop' }, 'Remove this role');
    drop.addEventListener('click', () => { grants.splice(grants.indexOf(g), 1); box.remove(); why.querySelector('label').textContent = whyLabel(); });
    box.append(drop);
    grants.push(g);
    rows.append(box);
  };
  addRow();
  const teamBoxes = ctx.teams.map((t) => h('input', { type: 'checkbox', value: String(t.id), id: uid() }));
  const teams = ctx.teams.length
    ? h('fieldset', { class: 'acx-fleets' }, h('legend', { class: 'deplabel' }, 'Teams'),
      ctx.teams.map((t, i) => h('label', { class: 'acx-check', for: teamBoxes[i].id }, teamBoxes[i], t.name)))
    : null;
  /* How the link leaves: ticked as soon as there is an address for it. */
  const ways = ctx.ov.ways || {}; const touched = new Set();
  const way = (key, label, input, off) => { const i = h('input', { type: 'checkbox', id: uid(), 'data-acx': `invite-by-${key}` }); i.addEventListener('change', () => touched.add(key));
    const set = () => { const has = Boolean(input.value.trim()) && (key === 'email' || ctx.owner || !email.value.trim()); i.disabled = !ways[key] || !has; if (!touched.has(key) || i.disabled) i.checked = Boolean(ways[key]) && has && (key === 'email' || !email.value.trim()); }; [email, mobile].forEach((x) => x.addEventListener('input', set)); set();
    return { i, node: h('label', { class: 'acx-check gl-check', for: i.id }, i, h('span', null, label, ways[key] ? null : h('span', { class: 'dim' }, ` ${off}`))) }; };
  const parts = ctx.ov.text_parts || 1;
  const byMail = way('email', 'Send the link by e-mail', email, 'E-mail is not set up in this app.');
  const byText = way('text', `Send the link by text${parts > 1 ? `, charged as ${parts} texts` : ''}`, mobile, 'Texting is not set up in this app.');
  const msg = msgLine();
  const send = h('button', { type: 'submit', class: 'btn primary', 'data-acx': 'invite-send' }, 'Invite them');
  const form = h('form', { class: 'acx-form', novalidate: true },
    field('Name', name, 'As it should read on every page. It can be changed later.'),
    h('div', { class: 'gl-when' }, field('E-mail', email), field('Mobile', mobile)),
    line('One of the two is enough. They sign in with the e-mail address, or with the mobile when there is none.', 'depnote'),
    h('h4', { class: 'acx-h4' }, 'Roles'), rows,
    h('div', { class: 'acx-actions' }, h('button', { type: 'button', class: 'btn', onclick: addRow }, 'Add another role')),
    teams, why, byMail.node, byText.node,
    h('div', { class: 'acx-actions' }, send, msg));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!email.value.trim() && !mobile.value.trim()) { msg.set('Write an e-mail address or a mobile.', 'bad'); return; }
    const picked = [];
    for (const g of grants) {
      const v = g.value();
      if (v.error) { msg.set(v.error, 'bad'); return; }
      picked.push(v);
    }
    const teamIds = teamBoxes.filter((b) => b.checked).map((b) => Number(b.value));
    if (!picked.length && !teamIds.length) {
      msg.set('Give them at least one role or one team. Without one they could sign in and see nothing at all.', 'bad');
      return;
    }
    if (needsWhy() && reason.value.trim().length < 3) { msg.set('Say briefly why they need it. One of these roles opens sensitive records.', 'bad'); return; }
    const by = [byMail.i.checked ? 'email' : null, byText.i.checked ? 'text' : null].filter(Boolean);
    const r = await act(send, msg, () => post('/api/access/users', {
      email: email.value.trim(), mobile: mobile.value.trim(), name: name.value.trim(), grants: picked, teams: teamIds, reason: reason.value.trim(), send: by }));
    if (!r) return;
    if (from) await post(`/api/access/asks/${from.id}`, { how: 'invited' }).catch(() => null);
    const who2 = name.value.trim() || email.value.trim() || mobile.value.trim();
    await ctx.reload();
    ctx.showLink(linkAnswer(r, { heading: `Invitation for ${who2}`, key: 'invite', days: r.expiresInDays || 7, notes: r.notes }));
  });
  p.body.append(form);
  if (from) queueMicrotask(() => p.panel.scrollIntoView?.({ block: 'start' }));
  return p.panel;
}
/* What became of a link: that it left, and for an Owner the link itself — small once
   it was sent, whole when nothing left. */
function linkAnswer(r, { heading, key, days, notes = [] }) {
  const left = r.sent?.email === 'sent' || r.sent?.text === 'sent'; const words = r.detail || sentWords(r.sent);
  const says = [words || null, left ? `It works once, for ${days === 1 ? '24 hours' : `${days} days`}.` : null, ...notes].filter(Boolean);
  if (!r.link) return h('div', { class: 'acx-link', 'data-acx': `${key}-box` }, h('p', { class: 'acx-link-h' }, heading), says.map((t) => h('p', { class: 'depnote' }, t)));
  return oneTimeLink({ key, heading, path: r.link, lines: [...says,
    left ? 'You can also hand it over yourself. Whoever has it can open the account, so give it to them only. It is shown only this once.'
      : `Send it to them privately, in a message only they will read. It works once, for ${days === 1 ? '24 hours' : `${days} days`}. It is shown only this once: copy it now.`] });
}

/* ═════════════════════════ One person ═════════════════════════ */
function personTab(host, ctx) {
  const id = Number(ctx.sub);
  const u = ctx.byId.get(id);
  host.append(h('p', { class: 'acx-p' }, h('a', { href: '#access' }, '← Everyone with an account')));
  if (!u) {
    host.append(empty(`There is no person numbered ${ctx.sub || '(none)'} — the link may be from before they were removed. The list above has everyone.`));
    return;
  }
  const self = u.id === ctx.me.id;
  const isOwner = ctx.owners.includes(u.id);

  const who1 = panel(esc(u.name || u.email), null, 'acx-person');
  const dl = h('dl', { class: 'acx-dl' });
  const row = (k, v) => dl.append(h('dt', null, k), h('dd', null, v));
  row('Signs in with', nameOfSignin(u.email));
  if (u.mobile && u.mobile !== nameOfSignin(u.email)) row('Mobile', u.mobile);
  const [st, tone, more] = standing(u);
  row('Where they stand', h('span', { html: `<span class="pill ${tone}">${esc(st)}</span> ${esc(more ? `${more[0].toUpperCase()}${more.slice(1)}.` : '')}${u.status === 'offboarded' ? ' The account is kept so their name stays on what they recorded.' : ''}` }));
  if (isOwner) row('Standing', 'Owner');
  row('Account made', `${dtStr(u.created_at)}${u.created_by ? ` by ${ctx.nameOf(u.created_by)}` : ''}`);
  row('Last sign-in', u.last_login_at ? dtStr(u.last_login_at) : 'Never');
  row('Two-step sign-in', u.totp_enabled ? 'On' : 'Off');
  if (u.failed_logins) row('Wrong passwords', `${u.failed_logins} in a row${u.locked_until && new Date(u.locked_until) > new Date() ? `, locked until ${dtStr(u.locked_until)}` : ''}`);
  who1.body.append(dl);
  host.append(who1.panel);

  /* Their access. */
  const acc = panel('Their roles', 'Given to them directly, or through a team they are in.', 'acx-person-grants');
  const direct = ctx.directGrants(u.id);
  const ask = h('div', { class: 'acx-inline' });
  if (direct.length) {
    acc.body.append(tableFrom(direct, [
      { label: 'Role', key: 'role_code', render: (g) => `<b>${esc(roleName(g.role_code))}</b>` },
      { label: 'Fleets', key: 'fleets', render: (g) => esc(fleetsText(g.fleets, ctx.fleets)) },
      { label: 'Ends', key: 'expires_at', render: (g) => (g.expires_at ? esc(dtStr(g.expires_at)) : '<span class="dim">no end date</span>') },
      { label: 'State', key: 'status', render: (g) => (g.status === 'pending' ? '<span class="pill warn">waiting for an Owner</span>'
        : new Date(g.effective_at) > new Date() ? `<span class="pill warn">from ${esc(dtStr(g.effective_at))}</span>` : '<span class="pill ok">in force</span>') },
      { label: 'Given', key: 'created_at', render: (g) => `${esc(dtStr(g.created_at))}<div class="acx-sub">by ${esc(ctx.nameOf(g.granted_by))}${g.reason ? ` — ${esc(g.reason)}` : ''}</div>` },
      { label: '', key: 'id', render: (g) => `<button type="button" class="btn" data-revoke="${g.id}">${g.status === 'pending' ? 'Withdraw' : 'Revoke'}</button>` },
    ], { compact: true, cards: true, cardLead: 'role_code' }));
  } else {
    acc.body.append(empty('No role given to them directly.'));
  }
  const viaTeams = ctx.teamsOf(u.id).flatMap((t) => ctx.teamGrants(t.id).map((g) => ({ g, t })));
  if (viaTeams.length) {
    acc.body.append(h('h4', { class: 'acx-h4' }, 'Through their teams'),
      h('ul', { class: 'acx-list' }, viaTeams.map(({ g, t }) => h('li', null, grantText(g, ctx), ' · ',
        h('a', { href: '#access/teams' }, t.name)))));
  }
  acc.body.append(ask);
  acc.body.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-revoke]');
    if (!b) return;
    const g = direct.find((x) => x.id === Number(b.dataset.revoke));
    askReason(ask, { prompt: `Why ${g.status === 'pending' ? 'withdraw' : 'revoke'} ${roleName(g.role_code)}?`, confirm: 'Revoke it', danger: true,
      onConfirm: async (reason) => {
        await post(`/api/access/grants/${g.id}/revoke`, { reason });
        ctx.say(`${roleName(g.role_code)} ${g.status === 'pending' ? 'withdrawn' : 'revoked'} for ${u.name || u.email}. It stopped applying at once.`);
        await ctx.reload();
      } });
  });
  host.append(acc.panel);

  /* Give them a role. */
  if (u.status !== 'offboarded') {
    const give = panel('Give them a role', null, 'acx-person-give');
    if (self) {
      give.body.append(empty('You cannot give access to yourself. Another Owner or Access admin can.'));
    } else {
      const g = grantFields(ctx);
      const reason = h('input', { class: 'depinput acx-in', 'data-acx': 'grant-reason' });
      const msg = msgLine();
      const btn = h('button', { type: 'submit', class: 'btn primary', 'data-acx': 'grant-give' }, 'Give this role');
      const form = h('form', { class: 'acx-form' }, g.node, field('Why', reason, 'Needed for a role that opens cash, pay, HR papers or who may see what.'),
        h('div', { class: 'acx-actions' }, btn, msg));
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const v = g.value();
        if (v.error) { msg.set(v.error, 'bad'); return; }
        if (roleIsSensitive(ctx.roleBy.get(v.role)) && reason.value.trim().length < 3) { msg.set('Say briefly why. This role opens sensitive records.', 'bad'); return; }
        const r = await act(btn, msg, () => post('/api/access/grants', { userId: u.id, ...v, reason: reason.value.trim() }));
        if (!r) return;
        ctx.say(r.note ? `${roleName(v.role)} given to ${u.name || u.email}. ${r.note}`
          : `${roleName(v.role)} given to ${u.name || u.email}. It applies from their next click.`, r.note ? 'warn' : 'ok');
        await ctx.reload();
      });
      give.body.append(form);
    }
    host.append(give.panel);
  }

  /* Teams. */
  const tp = panel('Their teams', null, 'acx-person-teams');
  const mine = ctx.teamsOf(u.id);
  const tmsg = msgLine();
  if (mine.length) {
    tp.body.append(h('ul', { class: 'acx-list' }, mine.map((t) => {
      const b = h('button', { type: 'button', class: 'btn acx-mini' }, 'Take them out');
      b.addEventListener('click', async () => {
        const r = await act(b, tmsg, () => post(`/api/access/teams/${t.id}`, { member: { userId: u.id, on: false } }));
        if (r) { ctx.say(`${u.name || u.email} taken out of ${t.name}.`); await ctx.reload(); }
      });
      return h('li', null, h('a', { href: '#access/teams' }, t.name), t.lead_user_id === u.id ? h('span', { class: 'dim' }, ' · leads it') : null, ' ', b);
    })));
  } else {
    tp.body.append(empty('In no team.'));
  }
  const others = ctx.teams.filter((t) => !t.members.includes(u.id));
  if (others.length && u.status !== 'offboarded' && !self) {
    const sel = h('select', { class: 'depinput acx-in' }, others.map((t) => h('option', { value: String(t.id) }, t.name)));
    const b = h('button', { type: 'button', class: 'btn' }, 'Add them');
    b.addEventListener('click', async () => {
      const t = ctx.teamById.get(Number(sel.value));
      const r = await act(b, tmsg, () => post(`/api/access/teams/${t.id}`, { member: { userId: u.id, on: true } }));
      if (r) { ctx.say(`${u.name || u.email} added to ${t.name}; they hold its roles from their next click.`); await ctx.reload(); }
    });
    tp.body.append(h('div', { class: 'acx-inrow' }, field('Add to a team', sel), b));
  }
  tp.body.append(tmsg);
  host.append(tp.panel);

  host.append(actionsPanel(u, ctx, { self, isOwner }));
}

/* Each action with the sentence that says what it does, BEFORE the button:
   the reader should never learn what "reset" meant by pressing it. */
function actionsPanel(u, ctx, { self, isOwner }) {
  const p = panel('Their account', null, 'acx-person-actions');
  const who2 = u.name || u.email;
  const run = (action, extra = {}, done = null) => async (btn, msg) => {
    const r = await act(btn, msg, () => post(`/api/access/users/${u.id}`, { action, ...extra }));
    if (!r) return;
    /* Redrawn first, then reported: a one-time link shown before the redraw
       would be scrolled to and then jumped away from. */
    await ctx.reload();
    if (done) done(r); else ctx.say(`Done: ${who2}.`);
  };
  const item = (title, sentence, controls = [], button = null) => {
    const msg = msgLine();
    const node = h('div', { class: 'acx-action', 'data-action': title }, h('h4', { class: 'acx-h4' }, title), h('p', { class: 'acx-p' }, sentence));
    if (controls.length) node.append(...controls);
    if (button) {
      const b = button.node;
      b.addEventListener('acx-fire', () => button.fire(b, msg));
      node.append(h('div', { class: 'acx-actions' }, b, msg));
    }
    p.body.append(node);
  };
  const plainBtn = (label, fire, dataAct) => {
    const b = h('button', { type: 'button', class: 'btn', 'data-acx': dataAct }, label);
    b.addEventListener('click', () => b.dispatchEvent(new Event('acx-fire')));
    return { node: b, fire };
  };
  const armedBtn = (label, sure, fire, dataAct) => {
    const b = armed(label, sure, (btn) => btn.dispatchEvent(new Event('acx-fire')));
    b.dataset.acx = dataAct;
    return { node: b, fire };
  };

  if (isOwner && !ctx.owner) p.body.append(note('This person is an Owner: only another Owner can change their account.', 'warn'));
  if (u.status === 'offboarded') {
    item('Bring them back', 'They have left. Reinstating reopens this same account — so their name stays joined to everything they recorded before — '
      + 'with no roles and no teams: give them fresh ones after.',
    [], plainBtn('Reinstate', run('reinstate', {}, () => ctx.say(`${who2} reinstated, with no roles. Give them what they need now.`, 'warn')), 'reinstate'));
    return p.panel;
  }

  const newName = h('input', { class: 'depinput acx-in', value: u.name || '', 'data-acx': 'rename' });
  item('Name', 'The name shown for them on every page and in the audit log. Their email, which they sign in with, does not change.',
    [field('Name', newName)], plainBtn('Rename', (b, m) => run('rename', { name: newName.value.trim() }, () => ctx.say(`Renamed to ${newName.value.trim() || '(no name)'}.`))(b, m), 'rename-go'));

  /* The link goes to the person. An Owner can still be shown it, for when neither
     e-mail nor text reaches them; an Access admin never is (§17.2 point 7). */
  const linkBox = h('div', { class: 'acx-inline' }); const invited = u.status === 'invited';
  const linkItem = h('div', { class: 'acx-action', 'data-action': 'link' }, h('h4', { class: 'acx-h4' }, 'A new sign-in link'), line(invited
    ? 'For somebody who has not used the first one. It works once, for 7 days, and the one before it stops working.'
    : 'For a forgotten password. They choose a new one with it. It works once, for 24 hours, and their password keeps working until then.'));
  if (u.status === 'suspended') linkItem.append(line('They are suspended, so no link can be sent. Reinstate them first.', 'depnote'));
  else {
    const lmsg = msgLine(); const open = h('button', { type: 'button', class: 'btn', 'data-acx': 'link-open' }, 'Send a new link');
    open.addEventListener('click', () => linkBox.replaceChildren(sendBox([asPerson(u)], { owner: ctx.owner, ways: ctx.ov.ways || {}, textParts: ctx.ov.text_parts || 1 })));
    const show = ctx.owner ? h('button', { type: 'button', class: 'btn', 'data-acx': 'reset' }, 'Show me the link') : null;
    show?.addEventListener('click', () => run('reset', { send: [] }, (r) => ctx.showLink(linkAnswer(r, { heading: `Sign-in link for ${who2}`, key: 'reset', days: invited ? 7 : 1 })))(show, lmsg));
    linkItem.append(h('div', { class: 'acx-actions' }, open, show, lmsg), linkBox);
  }
  p.body.append(linkItem);

  item('Sign them out everywhere', 'Ends every session they have open, on every browser and phone. They can sign straight back in — use Suspend to stop that.',
    [], plainBtn('Sign them out', run('signout', {}, (r) => ctx.say(`Signed ${who2} out of ${plural(r.revoked, 'session', 'sessions')}.`)), 'signout'));

  if (u.totp_enabled) {
    item('Reset two-step sign-in', 'For a lost or replaced phone: turns their two-step sign-in off and signs them out. '
      + 'If their role requires it they will be asked to set it up again the next time they sign in.',
    [], armedBtn('Reset two-step', 'Press again to reset', run('reset_mfa', {}, () => ctx.say(`Two-step sign-in reset for ${who2}.`)), 'reset-mfa'));
  }
  p.body.append(personSigninMethods(u, ctx));

  if (self) {
    p.body.append(note('This is you. You cannot suspend or offboard yourself; another Owner or Access admin can.', 'warn'));
    return p.panel;
  }
  if (u.status === 'suspended') {
    item('Reinstate', 'Lets them sign in again, with exactly the roles and teams they had before.', [],
      plainBtn('Reinstate', run('reinstate', {}, () => ctx.say(`${who2} can sign in again.`)), 'reinstate'));
  } else {
    const why = h('input', { class: 'depinput acx-in', 'data-acx': 'suspend-reason' });
    item('Suspend', 'Stops them signing in and ends their sessions at once. Their roles and teams are kept, so reinstating them restores exactly what they had.',
      [field('Why', why)], plainBtn('Suspend', (b, m) => {
        if (why.value.trim().length < 3) { m.set('Say why — it is shown to other admins and kept in the audit log.', 'bad'); return undefined; }
        return run('suspend', { reason: why.value.trim() }, () => ctx.say(`${who2} is suspended.`, 'warn'))(b, m);
      }, 'suspend'));
  }
  const whyOff = h('input', { class: 'depinput acx-in', 'data-acx': 'offboard-reason' });
  item('Offboard', 'For someone who has left: signs them out everywhere, ends every role, takes them out of every team and cancels any unused link. '
    + 'The account is kept, so their name stays on everything they recorded.',
  [field('Why', whyOff)], armedBtn('Offboard', `Press again to offboard ${who2}`, (b, m) => {
    if (whyOff.value.trim().length < 3) { m.set('Say why — it is kept in the audit log.', 'bad'); return undefined; }
    return run('offboard', { reason: whyOff.value.trim() }, () => ctx.say(`${who2} is offboarded.`, 'warn'))(b, m);
  }, 'offboard'));
  return p.panel;
}

/* ═════════════════════════ Teams ═════════════════════════ */
function teamsTab(host, ctx) {
  const people = ctx.users.filter((u) => u.status !== 'offboarded');
  const personOptions = (blank) => [h('option', { value: '' }, blank),
    ...people.map((u) => h('option', { value: String(u.id) }, `${u.name || u.email}${u.name ? ` (${u.email})` : ''}`))];

  if (!ctx.teams.length) {
    host.append(note('No teams yet. A team is a named group — Finance, Night dispatch, the cash office — whose members all hold '
      + 'the roles given to the team. Make one below; give it roles; add people.', 'warn'));
  }
  for (const t of ctx.teams) host.append(teamPanel(t, ctx, personOptions));

  const p = panel('Make a team', null, 'acx-team-new');
  const name = h('input', { class: 'depinput acx-in', required: true, 'data-acx': 'team-name' });
  const desc = h('input', { class: 'depinput acx-in' });
  const lead = h('select', { class: 'depinput acx-in' }, personOptions('No lead yet'));
  const msg = msgLine();
  const btn = h('button', { type: 'submit', class: 'btn primary', 'data-acx': 'team-create' }, 'Make the team');
  const form = h('form', { class: 'acx-form' }, field('Name', name), field('What it is for (optional)', desc),
    field('Lead', lead, 'The lead attests the team’s access each quarter.'), h('div', { class: 'acx-actions' }, btn, msg));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await act(btn, msg, () => post('/api/access/teams', { name: name.value.trim(), description: desc.value.trim(),
      lead: lead.value ? Number(lead.value) : null }));
    if (!r) return;
    ctx.say(`Made the team ${name.value.trim()}. Give it a role and add its members below.`);
    await ctx.reload();
  });
  p.body.append(form);
  host.append(p.panel);
}

function teamPanel(t, ctx, personOptions) {
  const p = panel(esc(t.name), t.description ? esc(t.description) : null, `acx-team-${t.id}`);
  p.panel.dataset.team = t.name;
  const msg = msgLine();
  const lead = ctx.byId.get(t.lead_user_id);
  p.body.append(h('p', { class: 'acx-p' }, lead ? `Led by ${lead.name || lead.email}.` : 'No lead: nobody attests this team’s access each quarter until one is chosen.'));

  /* Members. */
  const members = t.members.map((id) => ctx.byId.get(id)).filter(Boolean);
  p.body.append(h('h4', { class: 'acx-h4' }, `Members (${members.length})`));
  if (members.length) {
    p.body.append(h('ul', { class: 'acx-list' }, members.map((u) => {
      const b = h('button', { type: 'button', class: 'btn acx-mini', 'data-acx': 'member-remove' }, 'Take out');
      b.addEventListener('click', async () => {
        const r = await act(b, msg, () => post(`/api/access/teams/${t.id}`, { member: { userId: u.id, on: false } }));
        if (r) { ctx.say(`${u.name || u.email} taken out of ${t.name}; the team’s roles stopped applying to them at once.`); await ctx.reload(); }
      });
      return h('li', null, h('a', { href: `#access/person/${u.id}` }, u.name || u.email), h('span', { class: 'dim' }, ` · ${u.email} · ${u.status}`), ' ', b);
    })));
  } else {
    p.body.append(empty('Nobody is in this team yet. Add someone below — they get the team’s roles.'));
  }
  const add = h('select', { class: 'depinput acx-in', 'data-acx': 'member-pick' }, personOptions('Choose a person'));
  [...add.options].forEach((o) => { if (t.members.includes(Number(o.value))) o.remove(); });
  const addBtn = h('button', { type: 'button', class: 'btn', 'data-acx': 'member-add' }, 'Add to the team');
  addBtn.addEventListener('click', async () => {
    if (!add.value) { msg.set('Choose a person first.', 'bad'); return; }
    const u = ctx.byId.get(Number(add.value));
    const r = await act(addBtn, msg, () => post(`/api/access/teams/${t.id}`, { member: { userId: u.id, on: true } }));
    if (r) { ctx.say(`${u.name || u.email} added to ${t.name}; they hold its roles from their next click.`); await ctx.reload(); }
  });
  p.body.append(h('div', { class: 'acx-inrow' }, field('Add a member', add), addBtn), msg);

  /* The team's roles. */
  const tg = ctx.teamGrants(t.id);
  p.body.append(h('h4', { class: 'acx-h4' }, 'Roles every member holds'));
  const ask = h('div', { class: 'acx-inline' });
  if (tg.length) {
    p.body.append(h('ul', { class: 'acx-list' }, tg.map((g) => {
      const b = h('button', { type: 'button', class: 'btn acx-mini' }, 'Revoke');
      b.addEventListener('click', () => askReason(ask, { prompt: `Why revoke ${roleName(g.role_code)} from the whole team?`, confirm: 'Revoke it', danger: true,
        onConfirm: async (reason) => {
          await post(`/api/access/grants/${g.id}/revoke`, { reason });
          ctx.say(`${roleName(g.role_code)} revoked from ${t.name}.`);
          await ctx.reload();
        } }));
      return h('li', null, grantText(g, ctx), ' ', b);
    })));
  } else {
    p.body.append(empty('The team gives no role yet, so being in it changes nothing.'));
  }
  p.body.append(ask);

  const giveBox = h('details', { class: 'acx-more' }, h('summary', null, 'Give the team a role'));
  const g = grantFields(ctx);
  const reason = h('input', { class: 'depinput acx-in', required: true });
  const gmsg = msgLine();
  const gbtn = h('button', { type: 'submit', class: 'btn primary' }, 'Give it to the team');
  const gform = h('form', { class: 'acx-form' }, g.node, field('Why', reason), h('div', { class: 'acx-actions' }, gbtn, gmsg));
  gform.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = g.value();
    if (v.error) { gmsg.set(v.error, 'bad'); return; }
    if (reason.value.trim().length < 3) { gmsg.set('Say briefly why.', 'bad'); return; }
    const r = await act(gbtn, gmsg, () => post('/api/access/grants', { teamId: t.id, ...v, reason: reason.value.trim() }));
    if (!r) return;
    ctx.say(`${roleName(v.role)} given to everyone in ${t.name}.${r.note ? ` ${r.note}` : ''}`, r.note ? 'warn' : 'ok');
    await ctx.reload();
  });
  giveBox.append(gform);
  p.body.append(giveBox);

  /* Rename, lead, archive. */
  const edit = h('details', { class: 'acx-more' }, h('summary', null, 'Change the team'));
  const nm = h('input', { class: 'depinput acx-in', value: t.name });
  const ds = h('input', { class: 'depinput acx-in', value: t.description || '' });
  const ld = h('select', { class: 'depinput acx-in' }, personOptions('No lead'));
  ld.value = t.lead_user_id ? String(t.lead_user_id) : '';
  const emsg = msgLine();
  const save = h('button', { type: 'button', class: 'btn primary' }, 'Save');
  save.addEventListener('click', async () => {
    const r = await act(save, emsg, () => post(`/api/access/teams/${t.id}`, {
      name: nm.value.trim() || t.name, description: ds.value.trim(), lead: ld.value ? Number(ld.value) : null }));
    if (r) { ctx.say(`${nm.value.trim() || t.name} saved.`); await ctx.reload(); }
  });
  const archive = armed('Archive the team', 'Press again to archive', async (b) => {
    const r = await act(b, emsg, () => post(`/api/access/teams/${t.id}`, { archived: true }));
    if (r) { ctx.say(`${t.name} archived. Its roles no longer apply to its members; their own roles are unchanged.`, 'warn'); await ctx.reload(); }
  });
  edit.append(h('div', { class: 'acx-form' }, field('Name', nm), field('What it is for', ds), field('Lead', ld),
    h('div', { class: 'acx-actions' }, save),
    h('p', { class: 'acx-p' }, 'Archiving ends the team: its roles stop applying to everyone in it at once. Roles given to people directly are not touched, and the team’s history stays in the audit log.'),
    h('div', { class: 'acx-actions' }, archive, emsg)));
  p.body.append(edit);
  return p.panel;
}

/* ═════════════════════════ Roles ═════════════════════════ */
const LV_SHORT = { F: 'Full', M: 'Masked', A: 'Totals', '': '—' };
function rolesTab(host, ctx) {
  const roles = ctx.roles;
  const lvCell = (l) => `<span class="acx-lv lv-${l || 'none'}" title="${esc(LEVEL_NAME[l || ''])}">${esc(LV_SHORT[l || ''])}</span>`;
  const head = `<tr><th scope="col">Class</th>${roles.map((r) => `<th scope="col" data-role="${esc(r.code)}">${esc(r.name)}${r.custom ? '<div class="acx-sub">your own</div>' : ''}</th>`).join('')}</tr>`;

  const m = panel('What each role sees', 'Full: the real value. Masked: the real value’s last characters only. Totals: counts and sums, '
    + 'never a row. —: not shown at all, and the page says so where it would have been. There is no made-up stand-in at any level.', 'acx-matrix');
  let rowsHtml = '';
  let group = '';
  for (const c of CLASSES) {
    if (c.group !== group) { group = c.group; rowsHtml += `<tr class="acx-grp"><th colspan="${roles.length + 1}" scope="rowgroup">${esc(group)}</th></tr>`; }
    rowsHtml += `<tr><th scope="row" title="${esc(c.desc)}"><b>${esc(c.name)}</b><div class="acx-sub">${esc(c.desc)}</div></th>${roles.map((r) => `<td>${lvCell(r.levels?.[c.code])}</td>`).join('')}</tr>`;
  }
  m.body.append(h('div', { class: 'acx-scroll', 'data-acx': 'matrix', html: `<table class="acx-matrix"><thead>${head}</thead><tbody>${rowsHtml}</tbody></table>` }));
  host.append(m.panel);

  const c = panel('What each role can do', 'Reading is never implied by an action, and an action is never implied by reading.', 'acx-caps');
  const capRows = CAPS.map((cap) => `<tr><th scope="row" title="${esc(cap.note || cap.name)}"><b>${esc(cap.name)}</b>${cap.note ? `<div class="acx-sub">${esc(cap.note)}</div>` : ''}</th>${roles.map((r) => `<td>${(r.caps || []).includes(cap.code) ? '<span class="acx-lv lv-F">Yes</span>' : '<span class="acx-lv lv-none">—</span>'}</td>`).join('')}</tr>`).join('');
  c.body.append(h('div', { class: 'acx-scroll', html: `<table class="acx-matrix"><thead>${head.replace('>Class<', '>Action<')}</thead><tbody>${capRows}</tbody></table>` }));
  host.append(c.panel);

  const l = panel('The roles', null, 'acx-role-list');
  l.body.append(h('dl', { class: 'acx-dl acx-roles' }, roles.flatMap((r) => [
    h('dt', null, r.name),
    h('dd', null, r.desc || (r.basedOn ? `Your company’s own, based on ${roleName(r.basedOn)}.` : 'Your company’s own role.'),
      roleIsSensitive(r) ? h('span', { class: 'pill warn acx-tagged' }, 'needs a second Owner') : null,
      r.device ? h('span', { class: 'pill dim acx-tagged' }, 'for a screen, not a person') : null,
      r.timeboxed ? h('span', { class: 'pill dim acx-tagged' }, 'always has an end date') : null),
  ])));
  host.append(l.panel);
  host.append(duplicatePanel(ctx));
}

function duplicatePanel(ctx) {
  const p = panel('Duplicate to customise', 'Start from a role, change what it sees and does, and give it a name. A role you make '
    + 'can never hold more than you do yourself — the server refuses one that would, and says so here.', 'acx-role-new');
  const mine = { levels: ctx.me.levels || {}, caps: ctx.me.caps || [] };
  const base = h('select', { class: 'depinput acx-in', 'data-acx': 'role-base' },
    ctx.roles.filter((r) => !r.device).map((r) => h('option', { value: r.code }, r.name)));
  const name = h('input', { class: 'depinput acx-in', required: true, 'data-acx': 'role-name' });
  const desc = h('input', { class: 'depinput acx-in' });
  const selects = new Map();
  const grid = h('div', { class: 'acx-lvgrid' });
  for (const c of CLASSES) {
    const s = h('select', { class: 'depinput acx-in', 'data-class': c.code },
      ['F', 'M', 'A', ''].map((l) => h('option', { value: l }, LEVEL_NAME[l])));
    selects.set(c.code, s);
    grid.append(field(c.name, s));
  }
  const capBoxes = new Map();
  const caps = h('fieldset', { class: 'acx-fleets acx-capset' }, h('legend', { class: 'deplabel' }, 'Actions'),
    CAPS.map((cap) => {
      const b = h('input', { type: 'checkbox', value: cap.code, id: uid() });
      capBoxes.set(cap.code, b);
      return h('label', { class: 'acx-check', for: b.id }, b, cap.name);
    }));
  const above = h('p', { class: 'depnote', 'data-acx': 'above' });
  const check = () => {
    const over = CLASSES.filter((c) => rank(selects.get(c.code).value) > rank(mine.levels[c.code])).map((c) => c.name);
    const overCaps = CAPS.filter((cap) => capBoxes.get(cap.code).checked && !mine.caps.includes(cap.code)).map((cap) => cap.name);
    const all = [...over, ...overCaps];
    above.textContent = all.length ? `Above your own access, so the server will refuse it: ${all.join(', ')}.` : '';
    above.className = all.length ? 'depnote bad' : 'depnote';
  };
  const fill = () => {
    const r = ctx.roleBy.get(base.value);
    for (const [code, s] of selects) s.value = r?.levels?.[code] || '';
    for (const [code, b] of capBoxes) b.checked = (r?.caps || []).includes(code);
    check();
  };
  base.addEventListener('change', fill);
  grid.addEventListener('change', check);
  caps.addEventListener('change', check);
  fill();
  const msg = msgLine();
  const btn = h('button', { type: 'submit', class: 'btn primary', 'data-acx': 'role-create' }, 'Make the role');
  const form = h('form', { class: 'acx-form acx-form-wide' }, field('Start from', base), field('Name', name), field('What it is for (optional)', desc),
    h('h4', { class: 'acx-h4' }, 'What it sees'), grid, caps, above, h('div', { class: 'acx-actions' }, btn, msg));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const levels = Object.fromEntries([...selects].filter(([, s]) => s.value).map(([c, s]) => [c, s.value]));
    const capList = [...capBoxes].filter(([, b]) => b.checked).map(([c]) => c);
    const r = await act(btn, msg, () => post('/api/access/roles', { name: name.value.trim(), description: desc.value.trim(),
      basedOn: base.value, levels, caps: capList }));
    if (!r) return;
    ctx.say(`Made the role ${name.value.trim()}. Give it to a person from their page, or to a team.`);
    await ctx.reload();
  });
  p.body.append(form);
  return p.panel;
}

/* ═════════════════════════ Requests ═════════════════════════ */
async function requestsTab(host, ctx) {
  const open = ctx.requests;
  const p = panel('Waiting for a decision', 'Asked from a page that told the person it was not shown to their role. Approve by giving them a role — '
    + 'for a period, if the need is temporary — or decline with a reason they will read on their account page.', 'acx-requests');
  if (!open.length) {
    p.body.append(empty('Nobody is waiting. When a page tells someone “not shown to your role”, it offers them a box to ask; '
      + 'what they ask appears here, with the page they were on and their reason.'));
  }
  for (const r of open) p.body.append(requestCard(r, ctx));
  host.append(p.panel);

  const done = panel('Decided', null, 'acx-requests-done');
  host.append(done.panel);
  {
    let d;
    try { d = await getJson('/api/access/requests'); } catch (e) { done.body.append(note(`Could not be read: ${e.message}`, 'err')); return; }
    const rows = (d.requests || []).filter((r) => r.status !== 'open').slice(0, 50);
    if (!rows.length) { done.body.append(empty('No request has been decided yet.')); return; }
    done.body.append(tableFrom(rows, [
      { label: 'Asked by', key: 'email', render: (r) => ctx.personLink(r.user_id) },
      { label: 'For', key: 'class_code', render: (r) => esc(requestWhat(r)) },
      { label: 'Answer', key: 'status', render: (r) => `<span class="pill ${r.status === 'approved' ? 'ok' : 'dim'}">${esc(r.status)}</span>` },
      { label: 'Decided', key: 'decided_at', render: (r) => `${esc(dtStr(r.decided_at))}<div class="acx-sub">by ${esc(ctx.nameOf(r.decided_by))}${r.decision_reason ? ` — ${esc(r.decision_reason)}` : ''}</div>` },
    ], { compact: true, cards: true, cardLead: 'email' }));
  }
}

function requestCard(r, ctx) {
  const card = h('div', { class: 'acx-card', 'data-request': String(r.id) });
  card.append(h('p', { class: 'acx-p', html: `${ctx.personLink(r.user_id)} <span class="dim">${esc(r.email)} · asked ${esc(dtStr(r.created_at))}</span>` }),
    h('p', { class: 'acx-p' }, h('b', null, 'For: '), requestWhat(r),
      r.view ? h('span', null, ' — ', h('a', { href: `#${r.view}` }, 'the page they were on')) : null),
    h('blockquote', { class: 'acx-quote' }, r.reason || '(no reason given)'));
  if (r.user_id === ctx.me.id) {
    card.append(empty('Your own request: someone else must decide it.'));
    return card;
  }
  const g = grantFields(ctx, { selected: r.role_code || '', mark: r.class_code || null });
  const reason = h('input', { class: 'depinput acx-in', 'data-acx': 'approve-reason' });
  const msg = msgLine();
  const yes = h('button', { type: 'submit', class: 'btn primary', 'data-acx': 'approve' }, 'Approve');
  const approve = h('form', { class: 'acx-form' }, g.node, field('Note (optional)', reason, 'Kept with the grant and in the audit log; their own reason is kept too.'),
    h('div', { class: 'acx-actions' }, yes, msg));
  approve.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = g.value();
    if (v.error) { msg.set(v.error, 'bad'); return; }
    const res = await act(yes, msg, () => post(`/api/access/requests/${r.id}`, { approve: true, ...v, reason: reason.value.trim() }));
    if (!res) return;
    ctx.say(`Approved: ${roleName(v.role)} for ${r.name || r.email}.${res.note ? ` ${res.note}` : ''}`, res.note ? 'warn' : 'ok');
    await ctx.reload();
  });
  const noWhy = h('input', { class: 'depinput acx-in', 'data-acx': 'decline-reason' });
  const nmsg = msgLine();
  const no = h('button', { type: 'submit', class: 'btn', 'data-acx': 'decline' }, 'Decline');
  const decline = h('form', { class: 'acx-form' }, field('Why not', noWhy, 'They read this on their account page.'), h('div', { class: 'acx-actions' }, no, nmsg));
  decline.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (noWhy.value.trim().length < 3) { nmsg.set('Say why — they will read it.', 'bad'); return; }
    const res = await act(no, nmsg, () => post(`/api/access/requests/${r.id}`, { approve: false, reason: noWhy.value.trim() }));
    if (!res) return;
    ctx.say(`Declined ${r.name || r.email}’s request.`);
    await ctx.reload();
  });
  card.append(h('div', { class: 'acx-split' },
    h('div', null, h('h4', { class: 'acx-h4' }, 'Approve'), approve),
    h('div', null, h('h4', { class: 'acx-h4' }, 'Decline'), decline)));
  return card;
}

/* ═════════════════════════ Approvals ═════════════════════════ */
/* Thirty roles prepared by an Access admin were thirty presses, each redrawing the
   page. Here they are one list to read, a tick to take off anything that should not
   go through, and one press. The server judges each one again. */
function allOfThese(host, mine, ctx) {
  /* The name is what the asker typed; the address is where the link went. */
  const signsIn = (g) => { const u = g.user_id && ctx.byId.get(g.user_id); return u ? `signs in with ${nameOfSignin(u.email)}, ` : ''; };
  if (mine.length < 2) return;
  const box = h('div', { class: 'acx-inline', 'data-acx': 'approve-box' });
  const open = h('button', { type: 'button', class: 'btn', 'data-acx': 'approve-all' }, 'Approve all of these');
  open.addEventListener('click', () => {
    row.hidden = true;
    const msg = msgLine(); const yes = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'approve-yes' });
    const ticks = mine.map((g) => ({ g, i: h('input', { type: 'checkbox', checked: true, id: uid(), value: String(g.id) }) }));
    const draw = () => { const n = ticks.filter((t) => t.i.checked).length; yes.textContent = n ? `Approve ${n === 1 ? 'this one' : `these ${n}`}` : 'Approve'; yes.disabled = !n; };
    ticks.forEach((t) => t.i.addEventListener('change', draw)); draw();
    yes.addEventListener('click', async () => {
      const r = await act(yes, msg, () => post('/api/access/grants/approve', { ids: ticks.filter((t) => t.i.checked).map((t) => t.g.id) })); if (!r) return;
      const name = (id) => { const g = mine.find((x) => x.id === id); return g ? `${g.user_id ? ctx.nameOf(g.user_id) : 'the team'}, ${roleName(g.role_code)}` : 'one role'; };
      ctx.say(`Approved ${count(r.approved.length, 'role', 'roles')}. ${r.approved.length === 1 ? 'It applies' : 'They apply'} from now.${r.refused.length ? ` Not approved: ${r.refused.map((x) => `${name(x.id)}: ${x.why}`).join(' ')}` : ''}`, r.refused.length ? 'warn' : 'ok'); await ctx.reload();
    });
    const no = h('button', { type: 'button', class: 'btn', onclick: () => { box.replaceChildren(); row.hidden = false; } }, 'Not now');
    box.replaceChildren(h('div', { class: 'acx-confirm' }, line('Take off the tick of any you do not want.'), h('div', { class: 'gl-ticks' }, ticks.map(({ g, i }) => h('label', { class: 'acx-check gl-check', for: i.id }, i,
      h('span', null, h('b', null, g.user_id ? ctx.nameOf(g.user_id) : `The team ${ctx.teamById.get(g.team_id)?.name || ''}`), `: ${roleName(g.role_code)}, ${fleetsText(g.fleets, ctx.fleets)}`, h('span', { class: 'acx-sub' }, signsIn(g), `asked by ${ctx.nameOf(g.granted_by)}${g.reason ? `: ${g.reason}` : ''}`))))),
      h('div', { class: 'acx-actions' }, yes, no, msg)));
  });
  const row = h('div', { class: 'acx-actions gl-over' }, open);
  host.append(row, box);
}

function approvalsTab(host, ctx) {
  const pending = ctx.grants.filter((g) => g.status === 'pending');
  const later = ctx.grants.filter((g) => g.status === 'active' && new Date(g.effective_at).getTime() > Date.now());
  const forWhom = (g) => (g.user_id ? ctx.personLink(g.user_id) : `the team <a href="#access/teams">${esc(ctx.teamById.get(g.team_id)?.name || `#${g.team_id}`)}</a>`);
  const ask = h('div', { class: 'acx-inline' });
  const msg = msgLine();

  const p = panel('Waiting for an Owner', 'A role that opens cash, pay, HR papers, the platforms\u2019 logins or who may see what needs an Owner beside the person who gave it. '
    + 'Nobody approves a role they gave, or one for themselves.', 'acx-approvals');
  if (!ctx.owner && pending.length) p.body.append(note('Only an Owner approves these. You can decline one.', 'warn'));
  if (!pending.length) {
    p.body.append(empty(ctx.config.mode === 'enforced' ? 'Nothing is waiting. A sensitive role waits here when an Access admin gives it, or when one of several Owners does.'
      : 'Nothing is waiting. While sign-in is optional, what an Owner gives starts at once. A sensitive role waits here when an Access admin gives it.'));
  } else {
    allOfThese(p.body, pending.filter((g) => ctx.owner && g.granted_by !== ctx.me.id && g.user_id !== ctx.me.id), ctx);
    p.body.append(tableFrom(pending, [
      { label: 'For', key: 'user_id', render: (g) => `${forWhom(g)}${g.user_id ? `<div class="acx-sub">${esc(nameOfSignin(ctx.byId.get(g.user_id)?.email))}</div>` : ''}` },
      { label: 'Role', key: 'role_code', render: (g) => `<b>${esc(roleName(g.role_code))}</b><div class="acx-sub">${esc(fleetsText(g.fleets, ctx.fleets))} · ${g.expires_at ? `until ${esc(dateStr(g.expires_at))}` : 'no end date'}</div>` },
      { label: 'Why', key: 'reason', render: (g) => esc(g.reason || '—') },
      { label: 'Asked', key: 'created_at', render: (g) => `${esc(dtStr(g.created_at))}<div class="acx-sub">by ${esc(ctx.nameOf(g.granted_by))}</div>` },
      { label: '', key: 'id', render: (g) => {
        const mineToGive = g.granted_by === ctx.me.id || g.user_id === ctx.me.id;
        return `${ctx.owner && !mineToGive ? `<button type="button" class="btn primary" data-approve="${g.id}">Approve</button> ` : ''}`
          + `<button type="button" class="btn" data-decline="${g.id}">Decline</button>`
          + (ctx.owner && mineToGive ? '<div class="acx-sub">you gave it, so another Owner approves it</div>' : '');
      } },
    ], { compact: true, cards: true, cardLead: 'role_code' }));
  }
  p.body.append(ask, msg);
  p.body.addEventListener('click', async (e) => {
    const a = e.target.closest('button[data-approve]');
    const d = e.target.closest('button[data-decline]');
    if (a) {
      const g = pending.find((x) => x.id === Number(a.dataset.approve));
      const r = await act(a, msg, () => post(`/api/access/grants/${g.id}/approve`, {}));
      if (r) { ctx.say(`Approved: ${roleName(g.role_code)}. It applies from now.`); await ctx.reload(); }
    } else if (d) {
      const g = pending.find((x) => x.id === Number(d.dataset.decline));
      askReason(ask, { prompt: `Why decline ${roleName(g.role_code)}?`, confirm: 'Decline it',
        onConfirm: async (reason) => { await post(`/api/access/grants/${g.id}/revoke`, { reason }); ctx.say('Declined.'); await ctx.reload(); } });
    }
  });
  host.append(p.panel);

  const l = panel('Starting later', 'A sensitive role given by the only Owner, while sign-in is required, waits before it starts, '
    + 'so that one stolen account cannot open everything at once. With a second Owner, they approve it and it starts straight away.', 'acx-later');
  if (!later.length) l.body.append(empty('No role is waiting to start.'));
  else {
    const lmsg = msgLine();
    l.body.append(tableFrom(later, [
      { label: 'For', key: 'user_id', render: forWhom },
      { label: 'Role', key: 'role_code', render: (g) => `<b>${esc(roleName(g.role_code))}</b>` },
      { label: 'Takes effect', key: 'effective_at', render: (g) => esc(dtStr(g.effective_at)) },
      { label: 'Given by', key: 'granted_by', render: (g) => esc(ctx.nameOf(g.granted_by)) },
      { label: '', key: 'id', render: (g) => `<button type="button" class="btn" data-stop="${g.id}">Cancel it</button>` },
    ], { compact: true, cards: true, cardLead: 'role_code' }), lmsg);
    l.body.addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-stop]');
      if (!b) return;
      const r = await act(b, lmsg, () => post(`/api/access/grants/${b.dataset.stop}/revoke`, { reason: 'cancelled before it took effect' }));
      if (r) { ctx.say('Cancelled before it took effect.'); await ctx.reload(); }
    });
  }
  host.append(l.panel);
}

/* ═════════════════════════ Reviews ═════════════════════════ */
/* A review is a CYCLE since 2026-11-12 (ULM-DESIGN §11.3; the server is
   api/access/reviews.js, the cards api/public/reviews_ui.js): every role
   given directly and every place in a team that holds a role, each line
   with whoever decides it — the team's lead, or an Access admin or the
   Owner — and what became of it. It closes 14 days after it opens; a line
   nobody decided ends 14 days after that unless someone attests it first. */
async function reviewsTab(host, ctx) {
  let d;
  try { d = await getJson('/api/access/reviews'); } catch (e) { host.append(note(`The reviews could not be read: ${e.message}`, 'err')); return; }
  const { reviewCards, KIND_WORD } = await import('./reviews_ui.js');
  const cycles = d.cycles || [];
  const items = d.items || [];
  const open = cycles.filter((c) => !c.closed_at);
  const closed = cycles.filter((c) => c.closed_at);
  const sched = d.schedule || {};

  const top = panel(`This month: the ${sched.thisMonth?.period || ''} ${KIND_WORD[sched.thisMonth?.kind] || 'review'}`, sched.why || null, 'acx-review-open');
  const msg = msgLine();
  const opener = (kind, label) => {
    const b = h('button', { type: 'button', class: kind === 'quarterly' ? 'btn primary' : 'btn', 'data-acx': kind === 'quarterly' ? 'review-open' : `review-open-${kind}` }, label);
    b.addEventListener('click', async () => {
      const r = await act(b, msg, () => post('/api/access/reviews/open', { kind }));
      if (!r) return;
      ctx.say(`Opened the ${r.period} ${KIND_WORD[kind]}: ${plural(r.items, 'line', 'lines')} to attest `
        + `(${plural(r.grants, 'role given directly', 'roles given directly')}, ${plural(r.memberships, 'team place', 'team places')}), due ${dateStr(r.due_at)}.`);
      await ctx.reload();
    });
    return b;
  };
  top.body.append(h('div', { class: 'acx-actions' },
    opener('quarterly', 'Open this quarter’s review'), opener('monthly', 'Open this month’s sensitive-access review'),
    opener('adhoc', 'Open an extra review now'), msg));
  top.body.append(h('p', { class: 'acx-p acx-dim' }, `A review is due ${d.rules?.openDays ?? 14} days after it opens. A line nobody decided by then `
    + `ends ${d.rules?.unattestedDays ?? 14} days later unless someone attests it first. Nobody attests their own access; an Owner’s is attested by another Owner, `
    + 'and the only Owner is never ended by a review.'));
  host.append(top.panel);

  const op = panel('Open reviews', null, 'acx-reviews');
  if (!open.length) op.body.append(empty('No review is open. Open one above; each line then appears here with whoever decides it.'));
  for (const c of open) {
    const n = c.counts || {};
    const head = h('p', { class: 'acx-p', html: `<b>${esc(c.period)} ${esc(KIND_WORD[c.kind] || '')}</b> · opened ${esc(dtStr(c.opened_at))} by ${esc(c.opened_by ? ctx.nameOf(c.opened_by) : 'the schedule')}`
      + ` · ${esc(plural(n.pending || 0, 'line waits', 'lines wait'))}, ${esc(String(n.kept || 0))} kept, ${esc(String(n.revoked || 0))} taken out` });
    const cmsg = msgLine();
    const close = h('button', { type: 'button', class: 'btn', 'data-acx': 'review-close' }, 'Close it now');
    close.addEventListener('click', async () => {
      const r = await act(close, cmsg, () => post(`/api/access/reviews/${c.id}/close`, {}));
      if (!r) return;
      ctx.say(`Closed ${c.period}: ${plural(r.unattested, 'line was', 'lines were')} not attested and end ${dateStr(r.expires_at)} unless attested first`
        + `${r.keptOwner ? `; the only Owner’s access was kept` : ''}.`, r.unattested ? 'warn' : 'ok');
      await ctx.reload();
    });
    op.body.append(head, h('div', { class: 'acx-actions' }, close, cmsg));
    const mine = items.filter((i) => i.cycle_id === c.id && i.state === 'pending');
    for (const el2 of reviewCards(mine, { cycle: c, fleets: ctx.fleets, say: ctx.say, reload: ctx.reload })) op.body.append(el2);
  }
  host.append(op.panel);

  const ending = items.filter((i) => i.state === 'unattested');
  if (ending.length) {
    const ep = panel('Not attested — ending', 'These were in a review that closed with nobody deciding them. Each ends on the date shown unless someone attests it first.', 'acx-reviews-ending');
    for (const c of closed) {
      const mine = ending.filter((i) => i.cycle_id === c.id);
      if (mine.length) for (const el2 of reviewCards(mine, { cycle: c, fleets: ctx.fleets, say: ctx.say, reload: ctx.reload })) ep.body.append(el2);
    }
    host.append(ep.panel);
  }

  const cp = panel('Finished reviews', null, 'acx-reviews-done');
  if (!closed.length) cp.body.append(empty('No review has been finished yet.'));
  else {
    cp.body.append(tableFrom(closed, [
      { label: 'Review', key: 'period', render: (c) => `<b>${esc(c.period)}</b><div class="acx-sub">${esc(KIND_WORD[c.kind] || '')}</div>` },
      { label: 'Opened', key: 'opened_at', render: (c) => `${esc(dtStr(c.opened_at))}<div class="acx-sub">by ${esc(c.opened_by ? ctx.nameOf(c.opened_by) : 'the schedule')}</div>` },
      { label: 'Closed', key: 'closed_at', render: (c) => `${esc(dtStr(c.closed_at))}<div class="acx-sub">by ${esc(c.closed_by ? ctx.nameOf(c.closed_by) : 'the schedule, on its due date')}</div>` },
      { label: 'What became of each line', key: 'counts', render: (c) => {
        const n = c.counts || {};
        return esc([`${n.kept || 0} kept`, `${n.revoked || 0} taken out`, n.unattested ? `${n.unattested} ending` : null,
          n.expired ? `${n.expired} ended unattested` : null, n.gone ? `${n.gone} already gone` : null].filter(Boolean).join(' · '));
      } },
    ], { compact: true, cards: true, cardLead: 'period' }));
  }
  host.append(cp.panel);
}

/* ═════════════════════════ Screens ═════════════════════════ */
function screensTab(host, ctx) {
  const list = panel('Wall displays', 'A screen signs in once with its own link and stays signed in as the Wall display role: company totals, '
    + 'live counts and how fresh the data is — no driver, no money per person. It has no password; switching it off here ends it at once.', 'acx-screens');
  const lmsg = msgLine();
  if (!ctx.devices.length) {
    list.body.append(empty('No screen has been set up. Make one below, then open its link once on the screen itself.'));
  } else {
    list.body.append(tableFrom(ctx.devices, [
      { label: 'Screen', key: 'name', render: (d) => `<b>${esc(d.name)}</b>` },
      { label: 'Fleets', key: 'fleets', render: (d) => esc(fleetsText(d.fleets, ctx.fleets)) },
      { label: 'Set up', key: 'created_at', render: (d) => `${esc(dtStr(d.created_at))}<div class="acx-sub">by ${esc(ctx.nameOf(d.created_by))}</div>` },
      { label: 'Last seen', key: 'last_seen_at', render: (d) => (d.last_seen_at ? esc(dtStr(d.last_seen_at)) : '<span class="dim">never — its link has not been opened</span>') },
      { label: 'State', key: 'revoked_at', render: (d) => (d.revoked_at ? `<span class="pill dim">switched off ${esc(dateStr(d.revoked_at))}</span>` : '<span class="pill ok">on</span>') },
      { label: '', key: 'id', render: (d) => (d.revoked_at ? '' : `<button type="button" class="btn" data-off="${d.id}">Switch off</button>`) },
    ], { compact: true, cards: true, cardLead: 'name' }), lmsg);
    list.body.addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-off]');
      if (!b) return;
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Press again to switch off'; b.classList.add('primary'); return; }
      const d = ctx.devices.find((x) => x.id === Number(b.dataset.off));
      const r = await act(b, lmsg, () => post(`/api/access/devices/${d.id}/revoke`, {}));
      if (r) { ctx.say(`${d.name} is switched off; the screen shows the sign-in page from its next refresh.`, 'warn'); await ctx.reload(); }
    });
  }
  host.append(list.panel);

  const p = panel('Set up a screen', null, 'acx-screen-new');
  const name = h('input', { class: 'depinput acx-in', required: true, placeholder: 'Office wall', 'data-acx': 'screen-name' });
  const fleets = fleetPicker(ctx.fleets);
  const msg = msgLine();
  const btn = h('button', { type: 'submit', class: 'btn primary', 'data-acx': 'screen-create' }, 'Make the screen link');
  const form = h('form', { class: 'acx-form' }, field('Name', name, 'Where it hangs, so it can be told apart in the audit log.'), fleets.node,
    h('div', { class: 'acx-actions' }, btn, msg));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = fleets.value();
    if (f && !f.length) { msg.set('Tick at least one fleet, or choose every fleet.', 'bad'); return; }
    const r = await act(btn, msg, () => post('/api/access/devices', { name: name.value.trim(), fleets: f }));
    if (!r) return;
    const nm = name.value.trim();
    await ctx.reload();
    ctx.showLink(oneTimeLink({ key: 'screen', heading: `Screen link for ${nm}`, path: r.link, lines: [
      'Open it once in the browser on the screen itself; the screen then stays signed in for a year, or until it is switched off here.',
      'Anyone who has the link can see what the wall display shows, so do not send it round.',
      'It is shown only this once: copy it now.',
    ] }));
  });
  p.body.append(form);
  host.append(p.panel);
}

/* ═════════════════════════ Audit ═════════════════════════ */
const ACTION_WORDS = {
  'auth.login': 'signed in', 'auth.login_failed': 'a wrong password', 'auth.login_refused': 'sign-in refused (account not active)',
  'auth.logout': 'signed out', 'auth.code_failed': 'a wrong two-step code', 'auth.recovery_code_used': 'signed in with a recovery code',
  'auth.password_changed': 'changed their password', 'auth.password_change_failed': 'a wrong current password',
  'auth.stepup': 'confirmed it was them', 'auth.stepup_failed': 'failed to confirm it was them',
  'auth.totp_enabled': 'turned two-step on', 'auth.totp_disabled': 'turned two-step off',
  'auth.sessions_revoked': 'signed out everywhere else', 'auth.session_revoked': 'signed one session out',
  'auth.invite_accepted': 'accepted their invitation', 'auth.reset_accepted': 'used a reset link',
  'auth.device_signed_in': 'a screen signed in',
  'access.bootstrap_owner': 'the first Owner was created', 'access.user_invited': 'invited a person',
  'access.user_rename': 'renamed a person', 'access.user_suspend': 'suspended a person', 'access.user_reinstate': 'reinstated a person',
  'access.user_offboard': 'offboarded a person', 'access.user_reset_mfa': 'reset a person’s two-step', 'access.link_issued': 'made a sign-in link',
  'access.sessions_revoked': 'signed a person out everywhere', 'access.grant_created': 'gave a role', 'access.grant_approved': 'approved a role',
  'access.grant_revoked': 'revoked a role', 'access.team_created': 'made a team', 'access.team_updated': 'changed a team',
  'access.team_member_added': 'added a team member', 'access.team_member_removed': 'took out a team member',
  'access.role_created': 'made a role', 'access.requested': 'asked for access', 'access.request_approved': 'approved a request',
  'access.request_declined': 'declined a request', 'access.device_created': 'set up a screen', 'access.device_revoked': 'switched off a screen',
  'access.config_changed': 'changed the sign-in settings', 'access.review_opened': 'opened a review', 'access.review_attested': 'attested a team',
  'access.review_kept': 'kept a line of a review', 'access.review_revoked': 'took out a line of a review',
  'access.review_gone': 'decided a review line that had already ended', 'access.review_closed': 'closed a review',
  'access.review_expired': 'ended access nobody attested', 'access.user_dormant': 'suspended an account nobody had signed in to for 60 days',
  'finding.taken': 'took a finding', 'finding.assigned': 'gave a finding to someone', 'finding.closed': 'closed a finding',
  'finding.reopened': 'reopened a finding',
  'access.preview_started': 'started previewing a role', 'access.preview_ended': 'ended a preview', 'access.housekeeping': 'daily tidy-up',
  'proposal.declined': 'declined a proposal', 'proposal.withdrawn': 'withdrew a proposal',
};
const actionWords = (a) => ACTION_WORDS[a] || (a.startsWith('act:') ? `did ${CAP[a.slice(4)]?.name || a.slice(4)}`
  : a.startsWith('read:') ? `read ${a.slice(5)}` : a);

/* A detail object, in a line: values the log stores only as a keyed hash
   (passwords, emails, phone numbers — audit.js scrub) say so rather than
   printing the hash, which means nothing to a reader. */
function detailLine(d) {
  if (!d || typeof d !== 'object') return '';
  const val = (v) => {
    if (v == null || v === '') return null;
    if (typeof v !== 'object') return String(v);
    if (v.hashed) return '(kept as a hash)';
    if (Array.isArray(v)) return v.length ? v.map((x) => (typeof x === 'object' ? (x?.role ? roleName(x.role) : JSON.stringify(x)) : String(x))).join(', ') : null;
    return JSON.stringify(v);
  };
  const parts = Object.entries(d).map(([k, v]) => {
    const s = k === 'role' ? roleName(v) : val(v);
    return s == null ? null : `${k}: ${s}`;
  }).filter(Boolean);
  const out = parts.join(' · ');
  return out.length > 180 ? `${out.slice(0, 179)}…` : out;
}

async function auditTab(host, ctx) {
  if (!who.access?.levels?.AUDIT) {
    host.append(closedBlock({ cls: 'AUDIT', view: 'access/audit', title: 'The audit log is not open to your role' }));
    return;
  }
  const chain = panel('Is the log intact?', 'Each entry carries a hash of itself and of the entry before, so an entry edited or removed after it '
    + 'was written breaks the chain from that point on. Checking reads every entry.', 'acx-chain');
  const vmsg = h('div', { 'data-acx': 'chain' });
  const vbtn = h('button', { type: 'button', class: 'btn', 'data-acx': 'chain-check' }, 'Check the chain');
  vbtn.addEventListener('click', async () => {
    vbtn.disabled = true;
    vmsg.replaceChildren(el('p', 'acx-p dim', 'Checking…'));
    try {
      const r = await getJson('/api/access/audit/verify');
      vmsg.replaceChildren(r.ok
        ? note(`Intact. All ${r.rows} entries follow from the one before, so none has been edited or removed since it was written.`, 'ok')
        : note(`Broken at entry #${r.brokenAt}: that entry, or the one before it, was changed or removed after it was written. `
          + `The ${r.rows} entries read before it are consistent. Tell the Owner — nothing in FleetMirror edits this log.`, 'err'));
    } catch (e) { vmsg.replaceChildren(note(`The check could not run: ${e.message}`, 'err')); }
    vbtn.disabled = false;
  });
  chain.body.append(h('div', { class: 'acx-actions' }, vbtn), vmsg);

  const p = panel('Every entry, newest first', null, 'acx-audit');
  const kind = h('select', { class: 'depinput acx-in', 'data-acx': 'audit-kind' },
    [['', 'Everything'], ['auth.', 'Signing in and out'], ['access.', 'Access changes'], ['act:', 'Actions on the data'],
      ['read:', 'Recorded reads'], ['proposal.', 'Four-eyes proposals']].map(([v, t]) => h('option', { value: v }, t)));
  const actor = h('select', { class: 'depinput acx-in', 'data-acx': 'audit-actor' }, h('option', { value: '' }, 'Anyone'),
    ctx.users.map((u) => h('option', { value: String(u.id) }, u.name || u.email)));
  const tableHost = h('div');
  const more = h('button', { type: 'button', class: 'btn', 'data-acx': 'audit-older' }, 'Older entries');
  const msg = msgLine();
  let rows = [];
  const LIMIT = 100;
  const load = async (before = null) => {
    const q = new URLSearchParams({ limit: String(LIMIT) });
    if (before) q.set('before', String(before));
    if (kind.value) q.set('action', kind.value);
    if (actor.value) q.set('actor', actor.value);
    more.disabled = true;
    try {
      const d = await getJson(`/api/access/audit?${q}`);
      rows = before ? rows.concat(d.rows || []) : (d.rows || []);
      draw((d.rows || []).length === LIMIT);
    } catch (e) { msg.set(`The log could not be read: ${e.message}`, 'bad'); }
    more.disabled = false;
  };
  const draw = (hasMore) => {
    tableHost.replaceChildren();
    if (!rows.length) {
      tableHost.append(empty(kind.value || actor.value ? 'No entry matches these filters.' : 'The log is empty.'));
      more.style.display = 'none';
      return;
    }
    tableHost.append(tableFrom(rows.slice(), [
      { label: 'When', key: 'at', render: (r) => `${esc(dtStr(r.at))}<div class="acx-sub mono">#${r.id}</div>` },
      /* A sign-in is written before any session exists, so its actor is
         "anonymous"; the person it is about is the one at the sign-in page. */
      { label: 'Who', key: 'actor_label', render: (r) => (r.actor_id ? ctx.personLink(r.actor_id)
        : r.subject_type === 'user' && r.subject_id && r.action.startsWith('auth.')
          ? `${ctx.personLink(r.subject_id)}<div class="acx-sub">at the sign-in page</div>` : esc(r.actor_label || '—')) },
      { label: 'What', key: 'action', render: (r) => `${esc(actionWords(r.action))}<div class="acx-sub mono" data-action-code>${esc(r.action)}</div>` },
      { label: 'About', key: 'subject_id', render: (r) => (r.subject_type === 'user' && r.subject_id
        ? ctx.personLink(r.subject_id) : esc([r.subject_type, r.subject_id].filter(Boolean).join(' ') || '—')) },
      { label: 'Detail', key: 'detail', render: (r) => esc(detailLine(r.detail)) || '<span class="dim">—</span>' },
      { label: 'Address', key: 'ip', render: (r) => `<span class="mono">${esc(r.ip || '—')}</span>` },
    ], { compact: true, cards: true, cardLead: 'action' }));
    /* style, not the hidden attribute: .btn sets display, which outranks the
       browser's own [hidden] rule. */
    more.style.display = hasMore ? '' : 'none';
    tableHost.append(h('p', { class: 'depnote' }, `${plural(rows.length, 'entry', 'entries')} shown.`));
  };
  more.addEventListener('click', () => load(rows.length ? rows[rows.length - 1].id : null));
  kind.addEventListener('change', () => load());
  actor.addEventListener('change', () => load());
  p.body.append(h('div', { class: 'acx-filters' }, field('Kind', kind), field('Who', actor)), tableHost,
    h('div', { class: 'acx-actions' }, more, msg));
  host.append(chain.panel, p.panel);
  await load();
}

/* ═════════════════════════ Settings ═════════════════════════ */
const MFA_WORDS = {
  admins: 'The Owner and Access admins must use two-step sign-in. Everyone else may.',
  writers: 'Everyone whose role can change anything — record cash, import, merge, manage access — must use it. Read-only roles may.',
  none: 'Nobody is made to. Anyone may turn it on for themselves.',
};
function settingsTab(host, ctx) {
  const cfg = ctx.config;
  const owner = ctx.owner;
  if (!owner) host.append(note('Only the Owner changes these. You can read them here.', 'warn'));

  /* Sign-in: optional or required. */
  const m = panel('Sign-in', null, 'acx-mode');
  const modeNow = cfg.mode === 'enforced' ? 'enforced' : 'open';
  const MODES = [
    { id: 'open', name: 'Optional', desc: 'People without an account still see everything, as today. Signed in, the pages follow each person’s role.' },
    { id: 'enforced', name: 'Required', desc: 'Nothing is shown without signing in. Anyone without an account sees the sign-in page and nothing else; wall displays keep working with their screen link.' },
  ];
  const radios = MODES.map((x) => {
    const id = uid();
    const r = h('input', { type: 'radio', name: 'acx-mode', value: x.id, id, checked: x.id === modeNow, disabled: !owner, 'data-acx': `mode-${x.id}` });
    return { x, r, node: h('label', { class: `acx-look${x.id === modeNow ? ' on' : ''}`, for: id }, r,
      h('span', { class: 'acx-look-t' }, h('b', null, x.name), x.id === modeNow ? h('span', { class: 'dim' }, ' — now') : null),
      h('span', { class: 'acx-look-d' }, x.desc)) };
  });
  const confirmHost = h('div', { 'data-acx': 'mode-confirm' });
  const msg = msgLine();
  const save = h('button', { type: 'button', class: 'btn primary', disabled: !owner, 'data-acx': 'mode-save' }, 'Change sign-in');
  const send = async (mode, btn) => {
    const r = await act(btn, msg, () => post('/api/access/config', { mode }));
    if (!r) return;
    if (r.config?.mode !== mode) {
      ctx.say('Saved — but the server keeps sign-in required whatever this says: ACCESS_MODE is set to “enforced” on the platform, '
        + 'as a break-glass. Only removing it there makes sign-in optional again.', 'warn');
    } else {
      ctx.say(mode === 'enforced' ? 'Sign-in is now required. Anyone without an account sees the sign-in page.'
        : 'Sign-in is optional again: people without an account see every page.', mode === 'enforced' ? 'ok' : 'warn');
    }
    await ctx.reload();
  };
  save.addEventListener('click', () => {
    const want = radios.find((x) => x.r.checked)?.x.id;
    confirmHost.replaceChildren();
    if (!want || want === modeNow) { msg.set('That is already the setting.', ''); return; }
    const active = ctx.users.filter((u) => u.status === 'active');
    const invited = ctx.users.filter((u) => u.status === 'invited');
    const owners = ctx.owners.map((id) => ctx.byId.get(id)).filter(Boolean);
    const screens = ctx.devices.filter((d) => !d.revoked_at).length;
    const yes = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'mode-yes' },
      want === 'enforced' ? 'Yes, require sign-in' : 'Yes, make it optional');
    yes.addEventListener('click', () => send(want, yes));
    const no = h('button', { type: 'button', class: 'btn', onclick: () => { confirmHost.replaceChildren(); } }, 'Cancel');
    confirmHost.append(h('div', { class: 'acx-confirm' }, want === 'enforced'
      ? [h('p', { class: 'acx-p' }, h('b', null, `${plural(active.length, 'person has', 'people have')} an active account and will be able to sign in`),
        active.length ? `: ${active.map((u) => u.name || u.email).slice(0, 15).join(', ')}${active.length > 15 ? ` and ${active.length - 15} more` : ''}.` : '.'),
      h('p', { class: 'acx-p' }, h('b', null, 'Owners: '), owners.length ? owners.map((u) => (u.name ? `${u.name} (${u.email})` : u.email)).join(', ') : 'none active — the server will keep refusing people until one is.'),
      invited.length ? h('p', { class: 'acx-p' }, `${plural(invited.length, 'person has', 'people have')} an invitation they have not used yet, and cannot sign in until they do.`) : null,
      h('p', { class: 'acx-p' }, `Everyone else — anyone who opens FleetMirror without an account, including on a shared office screen — will see the sign-in page and nothing else. ${screens ? `${plural(screens, 'wall display keeps', 'wall displays keep')} working.` : 'No wall display is set up.'}`)]
      : [h('p', { class: 'acx-p' }, 'Anyone who can reach FleetMirror’s address will see every page again without signing in — driver names, cash and all. Signed-in people keep seeing their own role’s view.')],
    h('div', { class: 'acx-actions' }, yes, no)));
  });
  m.body.append(h('div', { class: 'acx-looks', role: 'radiogroup', 'aria-label': 'Sign-in' }, radios.map((x) => x.node)),
    h('div', { class: 'acx-actions' }, save, msg), confirmHost);
  host.append(m.panel);

  /* The other three settings, each saved on its own. */
  const one = (title, key, control, sentence, toValue, done, label) => {
    const p = panel(title, null, `acx-set-${key}`);
    const mm = msgLine();
    const b = h('button', { type: 'button', class: 'btn', disabled: !owner, 'data-acx': `save-${key}` }, 'Save');
    b.addEventListener('click', async () => {
      const v = toValue();
      if (v === undefined) return;
      const r = await act(b, mm, () => post('/api/access/config', { [key]: v }));
      if (!r) return;
      ctx.say(done(r.config?.[key] ?? v));
      await ctx.reload();
    });
    control.disabled = !owner;
    p.body.append(h('p', { class: 'acx-p' }, sentence), h('div', { class: 'acx-inrow' }, field(label, control), b), mm);
    host.append(p.panel);
    return mm;
  };
  const mfa = h('select', { class: 'depinput acx-in', 'data-acx': 'mfa' },
    Object.keys(MFA_WORDS).map((k) => h('option', { value: k }, { admins: 'Owner and Access admins', writers: 'Everyone who can change anything', none: 'Nobody is made to' }[k])));
  mfa.value = cfg.mfa || 'admins';
  const mfaHint = h('span', null, MFA_WORDS[mfa.value]);
  mfa.addEventListener('change', () => { mfaHint.textContent = MFA_WORDS[mfa.value]; });
  one('Who must use two-step sign-in', 'mfa', mfa, mfaHint, () => mfa.value, (v) => `Two-step policy saved: ${MFA_WORDS[v] || v}`, 'Must use it');
  signinMethodsPanel(host, ctx);

  const cash = h('input', { type: 'number', min: '0', step: '100', class: 'depinput acx-in acx-num', value: String(cfg.cash_stepup_aed ?? ''), 'data-acx': 'cash' });
  const cmsg = one('Re-confirming a large cash entry', 'cash_stepup_aed', cash,
    'A single cash entry above this many AED asks the person recording it to confirm it is them first — the password, or the two-step code.',
    () => {
      const n = Number(cash.value);
      if (cash.value === '' || !Number.isFinite(n) || n < 0) { cmsg.set('Enter an amount in AED, 0 or more.', 'bad'); return undefined; }
      return n;
    }, (v) => `Cash entries above AED ${Number(v).toLocaleString('en-US')} now ask the recorder to confirm it is them.`, 'Above, in AED');

  const hours = h('input', { type: 'number', min: '0', max: '168', step: '1', class: 'depinput acx-in acx-num', value: String(cfg.single_owner_delay_hours ?? ''), 'data-acx': 'delay' });
  const hmsg = one('When there is only one Owner', 'single_owner_delay_hours', hours,
    'While sign-in is required and the company has a single Owner, a sensitive role that Owner gives waits this many hours before it takes effect — '
    + 'so one stolen Owner account cannot hand out access at once. 0 turns the wait off. With two Owners, the second approves instead.',
    () => {
      const n = Number(hours.value);
      if (hours.value === '' || !Number.isFinite(n) || n < 0 || n > 168) { hmsg.set('Enter 0 to 168 hours.', 'bad'); return undefined; }
      return n;
    }, (v) => `A sensitive grant by the only Owner now waits ${v} hours.`, 'Hours to wait');

  /* The monthly revenue target (api/revenue_target.js), first: it is the
     figure the Today page now leads with. */
  targetPanel(host, ctx);

  /* The 08:00 low-trips email (src/low_trips_email.js): its minimum — and,
     on the operator's ruling of 2026-10-02, the Today page's trips target
     per active driver too, so the page and the email cannot disagree. */
  const trips = h('input', { type: 'number', min: '1', max: '100', step: '1', class: 'depinput acx-in acx-num', value: String(cfg.low_trips_min ?? 10), 'data-acx': 'low-trips' });
  const tmsg = one('Trips a day per active driver (Today target and 08:00 email)', 'low_trips_min', trips,
    'The trips each active driver is asked for on an AVERAGE day. Since 11 October 2026 each weekday asks its share of it, '
    + 'learned from the fleet’s own last 8 weeks — a Sunday fewer than a Thursday; the Target page lists each weekday’s — and that day’s number '
    + 'is the Today page’s trips target (active drivers × it), the 13:00/18:00 driver texts’ goal and the 08:00 email’s minimum: '
    + 'every day at 08:00 Dubai, each active driver — anyone with a completed trip in the last 8 days — who completed fewer '
    + 'than the day before’s minimum is emailed to the list on the Settings page (Low-trips email recipients). '
    + 'A trip is a completed booking on Uber, Bolt, Yango or the hotel channel; a driver on two platforms counts once. '
    + 'A change shows on Today at once and applies from the next 08:00 email.',
    () => {
      const n = Number(trips.value);
      if (trips.value === '' || !Number.isInteger(n) || n < 1 || n > 100) { tmsg.set('Enter a whole number of trips, 1 to 100.', 'bad'); return undefined; }
      return n;
    }, (v) => `From the next 08:00 email, drivers under the day’s share of ${v} trips on an average day are listed.`, 'Trips a day');

  /* The two driver messages by SMS (src/driver_sms.js). Each can be stopped
     here without a deploy; off also stops the trip messages waiting for 07:00. */
  const smsSwitch = (key, title, sentence, what) => {
    const sel = h('select', { class: 'depinput acx-in', 'data-acx': key },
      h('option', { value: 'on' }, 'On — messages are sent'), h('option', { value: 'off' }, 'Off — nothing is sent'));
    /* sms_receipt is the one switch that is OFF unless set (D5). */
    sel.value = key === 'sms_receipt' ? (cfg[key] === 'on' ? 'on' : 'off') : (cfg[key] === 'off' ? 'off' : 'on');
    one(title, key, sel, sentence, () => sel.value,
      (v) => (v === 'off' ? `${what} are switched off. Nothing more is sent until you switch them on.` : `${what} are on.`), 'Sending');
  };
  smsSwitch('sms_cash', 'Driver text: cash to deposit (from 05:00)',
    'Every day from 05:00 Dubai, each driver who took cash the day before is texted: “Please deposit AED X of Uber cash you '
    + 'received on 23 Nov. Talk to your supervisor on WhatsApp.” X is Uber’s own cash-collected figure, Bolt’s price less '
    + 'the rider’s cash discount where Bolt’s order is held (at most the price where not) and the fare on '
    + 'the other channels, less what card payments (Network International) paid of them that day, and the message names '
    + 'the channels it covers (“Uber and Yango cash”) and the day. Only a driver with more than AED 99 left is texted. A '
    + 'channel that did not collect — Bolt, say — is left out and the rest is still sent. It waits until Uber’s figures '
    + 'for the day are in AND the card payments sheet has the day, and gives up at 20:00 if they never are. The Messages '
    + 'page shows every message, what each left out, and every one held back, with the reason.', 'Cash reminders');
  smsSwitch('sms_trip', 'Driver text: register a trip',
    'When a journey with no booking is found, the driver it names is texted: “Please Register your trip from X to Y - '
    + 'z km with your supervisor - ADMIN.” Only when exactly one driver is named — the last driver of the car counts, '
    + 'however long ago their last Uber trip was — the trip is 4 km or more, no booking is within 30 minutes and both '
    + 'places have a readable name. Found at night, it waits until 07:00.',
    'Trip messages');
  smsSwitch('sms_receipt', 'Driver text: receipt for cash handed in',
    'When a cash hand-in is recorded (Cash hand-in, a driver’s Money tab, Where the money is), the driver is texted: '
    + '“FleetMirror: we received AED X of cash from you on 24 Dec. Thank you.” One receipt per recorded entry, to the number '
    + 'the other driver texts use; a driver with no number, or a number two people share, is held with that reason. Off '
    + 'until switched on: every message costs money.',
    'Hand-in receipts');
  smsSwitch('sms_person', 'Driver text: written by a person',
    'A text somebody writes on the Send a text page, to one driver, a list, a fleet or everybody planned for a day. It is '
    + 'kept with the name of who wrote it, and to more than 20 drivers a second person has to say yes. Off stops new ones '
    + 'and the ones waiting for 07:00.',
    'Texts written by a person');
  /* The goal texts (src/target_sms.js): three states, dry run by default. */
  {
    const sel = h('select', { class: 'depinput acx-in', 'data-acx': 'sms_target' },
      h('option', { value: 'dry' }, 'Dry run — decided and shown in the SMS log, nothing sent'),
      h('option', { value: 'on' }, 'On — messages are sent'), h('option', { value: 'off' }, 'Off — nothing is decided or sent'));
    sel.value = ['on', 'off'].includes(cfg.sms_target) ? cfg.sms_target : 'dry';
    one('Driver text: today’s trip goal (13:00 and 18:00)', 'sms_target', sel,
      `At 13:00 and 18:00 Dubai, a driver behind today’s goal (today’s weekday share of the ${cfg.low_trips_min || 10} trips above, `
      + 'counted across every app they drive on) is texted how many they have, how many are left, and the busiest areas '
      + 'for the next hours. A driver on pace — at least 85% of what a usual day has reported by now — or already at the '
      + 'goal gets nothing; so does one who has not started today. If the latest collection is over 45 minutes old the '
      + 'slot waits, and at :30 gives up rather than text on old numbers. The SMS log shows every decision.',
      () => sel.value,
      (v) => (v === 'off' ? 'Goal texts are switched off.' : v === 'dry' ? 'Goal texts are a dry run: decided and shown, not sent.'
        : 'Goal texts are on.'), 'Sending');
  }

  reportPanel(host, ctx);

  const s = panel('Sessions', null, 'acx-sessions-rule');
  s.body.append(h('p', { class: 'acx-p' }, `A signed-in browser is signed out after ${plural(Math.round((cfg.idle_minutes || 720) / 60), 'hour', 'hours')} without use, `
    + `and after ${plural(cfg.session_days || 7, 'day', 'days')} whatever happens. These two are fixed for now and not changed from here.`));
  host.append(s.panel);
}

/* The 07:00 daily report email (src/daily_report.js): who gets it. The Owner
   and Access admins keep the list; each change is audited. Loaded on its own
   so a slow answer never holds the settings above it. */
/* ── the revenue target: daily targets by vehicle class ──────────────────
   The operator, 2026-10-02: "Every month, the admin will set a specific
   revenue target … when setting it the admin panel will show yesterday's
   active cars which earned money." And 2026-10-29: "Let me set targets
   vehicle wise. Make model year - per day target, which will reflect
   everywhere." So the Owner no longer types a month: they type what a car of
   each make + model + year should earn on an AVERAGE day, and one figure for
   every other car, and the month is the sum of every car's plan
   (api/revenue_target.js). Beside each box: the cars the class counts today,
   what a car of it usually earns (the last 4 weeks' settled days), and what
   the box asks of today. Each box starts at the figure in force — under one
   rate for every car, that rate — so a save that touches nothing asks the
   days left what they were asked, give or take the weekday shape (class
   rates share by the month's frozen weights; a month save made after the
   1st by its own). Every save is kept (who, when, every
   figure); a later one changes only the days from it on. Exported for
   test/class_target_panel.test.mjs, which draws it on its own. */
export function targetPanel(host, ctx) {
  const owner = ctx.owner;
  const p = panel('Revenue target — daily, by vehicle class', null, 'acx-target');
  const mm = msgLine();
  const state = h('div', { class: 'acx-target-now' });
  const facts = h('div', { class: 'acx-target-facts' });
  const grid = h('div', { class: 'acx-target-grid' });
  const preview = h('p', { class: 'acx-p acx-dim', 'aria-live': 'polite' });
  const histHost = h('div', { class: 'acx-target-hist' });
  const save = h('button', { type: 'button', class: 'btn primary', disabled: !owner, 'data-acx': 'target-save' }, 'Save daily targets');
  let d = null;
  let boxes = [];        // [{c, input}] — one a class, in the table's order
  let other = null;      // the box for every other car
  const two = (v) => Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const keyOf = (c) => `${String(c.make).toLowerCase()}|${String(c.model).toLowerCase()}|${c.year ?? ''}`;
  const val = (input) => (input.value === '' ? null : Number(input.value));
  const say = () => {
    if (!d) return;
    const C = d.classes;
    const pv = C.preview;
    const o = val(other);
    if (!(o > 0)) { preview.textContent = 'Enter the AED a day for every other car — it covers any class left empty and any car with no make or model on file.'; return; }
    /* What these figures ask: today's cars at their class's figure (an empty
       box is the figure for every other car), × the weekday weights. The
       days already gone keep what they were planned at. */
    let perDay = o * C.unclassed.cars_now;
    for (const { c, input } of boxes) {
      const r = val(input);
      perDay += (r > 0 ? r : o) * c.cars_now;
    }
    const cur = d.current;
    const keep = pv.past_plan;
    const gone = keep != null ? keep : perDay * pv.weight_sum_gone;
    const month = gone + perDay * pv.weight_sum_left;
    const next = perDay * pv.weight_sum_next;
    const today = perDay * pv.today_weight;
    preview.textContent = `Over today’s ${C.cars_now} cars these figures ask AED ${two(perDay)} on an average day — today, a `
      + `${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(`${pv.today}T12:00:00Z`).getUTCDay()]}, AED ${two(today)}. `
      /* With no earlier day's save the days gone are planned at these
         figures over each day's own cars, which this preview takes as
         today's: "about". */
      + `${cur.month_name} would come to ${keep == null && pv.days_gone ? 'about ' : ''}AED ${two(month)}`
      + (keep != null ? ` (the ${pv.days_gone} days already gone keep the AED ${two(keep)} they were planned at)` : (pv.days_gone ? ` (the ${pv.days_gone} days already gone planned at these figures too)` : ''))
      + `, and ${d.next.month_name} to AED ${two(next)} at today’s cars. `
      + (pv.weights ? `Shared by weekday — ${pv.weights_line} of an average day: a Sunday asks AED ${two(perDay * pv.weights[0])}, a Thursday AED ${two(perDay * pv.weights[4])}.`
        : 'Every day is asked the same: too few whole weeks to learn the weekdays from.')
      + (cur.target && cur.summary ? ` Now: ${cur.month_name} stands at AED ${two(cur.summary.month_target)}.` : '');
  };
  const draw = () => {
    const c = d.context;
    facts.replaceChildren(h('ul', { class: 'acx-list' },
      h('li', null, h('b', null, `${c.cars_7_days} cars`), ` earned in the 7 days to yesterday${c.cars_off ? `, with ${c.cars_off} more off the road today and not counted` : ''}; ${c.cars_yesterday} earned yesterday.`),
      h('li', null, h('b', null, `${c.active_drivers} active drivers`), ` (a completed trip in the last 8 days); about ${Math.round(c.drivers_a_day)} drive on a day.`),
      c.last_month.fares != null ? h('li', null, h('b', null, c.last_month.month_name), `: ${money(c.last_month.fares)} gross over ${c.last_month.cars} cars`
        + (c.last_month.avg_fare ? `, AED ${two(c.last_month.avg_fare)} a trip.` : '.')) : null));
    const cur = d.current;
    const f = d.classes.in_force;
    state.replaceChildren(cur.target
      ? h('p', { class: 'acx-p' }, h('b', null, `${cur.month_name}: ${money(cur.summary.month_target)}`),
        cur.summary.kind === 'class'
          ? ` — daily targets by vehicle class, set ${cur.summary.rates_set_day}: ${money(cur.summary.rate)} a car on an average day on average over ${cur.summary.cars_now} cars.`
          : ` — one figure for every car, ${money(cur.target.rate)} a car ${cur.summary.weighted ? 'on an average day' : 'a day'} over ${cur.summary.cars_now} cars (the month as typed on ${cur.target.set_day}). Each box below starts at it.`)
      : h('p', { class: 'acx-p' }, h('b', null, `${cur.month_name} has no target yet. `), 'The Today page says so until one is saved.'));
    /* The boxes: a class's figure in force, else the one rate for every car,
       else empty with what the class usually earns as its hint. */
    const inForce = new Map((f?.rates || []).map((x) => [keyOf(x), x.rate]));
    const start = (cl) => {
      if (!f) return '';
      if (f.kind === 'class') return inForce.has(keyOf(cl)) ? String(inForce.get(keyOf(cl))) : '';
      return f.flat_rate != null ? Number(f.flat_rate).toFixed(2) : '';
    };
    const C = d.classes;
    const inp = (v, hint, label) => {
      const x = h('input', { type: 'number', min: '1', step: '1', class: 'depinput acx-in acx-num', value: v,
        placeholder: hint != null ? String(Math.round(hint)) : '', 'aria-label': label, inputmode: 'decimal' });
      x.disabled = !owner;
      x.addEventListener('input', say);
      return x;
    };
    boxes = C.classes.map((cl) => ({ c: cl, input: inp(start(cl), cl.usual, `${cl.label}: AED a car on an average day`) }));
    other = inp(f ? (f.kind === 'class' ? String(f.other_rate) : (f.flat_rate != null ? Number(f.flat_rate).toFixed(2) : '')) : '',
      C.fleet_usual, 'Every other car: AED a car on an average day');
    other.dataset.acx = 'target-other';
    const usual = (v) => (v == null ? h('span', { class: 'acx-dim' }, '—') : `AED ${two(v)}`);
    grid.replaceChildren(h('div', { class: 'acx-tablewrap' }, h('table', { class: 'acx-cls' },
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Make, model, year'), h('th', { scope: 'col' }, 'Cars now'),
        h('th', { scope: 'col' }, 'On file'), h('th', { scope: 'col' }, 'Usually earns a car a day'),
        h('th', { scope: 'col' }, 'Target, AED a car on an average day'))),
      h('tbody', null, ...boxes.map(({ c: cl, input }) => h('tr', { 'data-class': keyOf(cl) },
        h('th', { scope: 'row' }, cl.label), h('td', null, String(cl.cars_now)), h('td', null, String(cl.plates)),
        h('td', null, usual(cl.usual)), h('td', null, input))),
      h('tr', { class: 'acx-cls-other' }, h('th', { scope: 'row' }, 'Every other car',
        h('span', { class: 'acx-dim' }, C.unclassed.cars_now
          ? ` — a class left empty, and ${plural(C.unclassed.cars_now, 'car', 'cars')} counted now with no make or model on file (${C.unclassed.plates.join(', ')})`
          : ' — a class left empty, and any car with no make or model on file (none counted now)')),
      h('td', null, String(C.unclassed.cars_now)), h('td', null, '—'), h('td', null, usual(C.fleet_usual)), h('td', null, other))))),
    h('p', { class: 'acx-p acx-dim' }, `“Usually earns” is each class’s fares over the ${C.usual_days} settled days from ${C.usual_from} to ${C.usual_to} ÷ the days its cars were counted — the figure at which those days would have met their target exactly. “Every other car” beside it is the whole fleet’s.`));
    const saves = [
      ...(C.saves || []).map((x) => ({ at: x.set_at, text: `Daily targets by class from ${x.set_day} — `
        + `${x.rates.length ? x.rates.map((r) => `${r.label} AED ${two(r.rate)}`).join('; ') : 'no class of its own'}; every other car AED ${two(x.other_rate)}`
        + ` — set ${dtStr(x.set_at)} by ${x.by || 'someone no longer named'}.` })),
      ...cur.saves.map((x) => ({ at: x.set_at, text: `${cur.month_name}: ${money(x.gross)} — set ${dtStr(x.set_at)} by ${x.by === 'system:seed' ? 'the deploy, on the operator’s instruction'
        : x.by === 'system:reweight' ? 'the weekday re-shape (the same month target, the days left shared by weekday)'
          : (x.by || 'someone no longer named')}, over ${x.cars} cars, AED ${two(x.rate)} a car ${x.weighted ? 'on an average day, shared by weekday,' : 'a day'} from that day.` })),
    ].sort((a, b) => (a.at < b.at ? 1 : -1));
    histHost.replaceChildren(saves.length ? h('ul', { class: 'acx-list' }, saves.map((x) => h('li', null, x.text)))
      : empty('No target has been saved yet.'));
    say();
  };
  const load = async () => {
    try { d = await getJson('/api/access/target'); draw(); } catch (e) { mm.set(explain(e), 'bad'); }
  };
  save.addEventListener('click', async () => {
    const o = val(other);
    if (!(o > 0)) { mm.set('Enter the AED a day for every other car, above zero.', 'bad'); return; }
    const bad = boxes.find(({ input }) => input.value !== '' && !(Number(input.value) > 0));
    if (bad) { mm.set(`Enter the AED a day for ${bad.c.label} above zero, or leave it empty for the figure for every other car.`, 'bad'); return; }
    const rates = boxes.filter(({ input }) => input.value !== '')
      .map(({ c: cl, input }) => ({ make: cl.make, model: cl.model, year: cl.year, rate: Number(input.value) }));
    const res = await act(save, mm, () => post('/api/access/target/classes', { rates, other: o }));
    if (!res) return;
    const nk = res.saved.rates.length;
    mm.set(`Saved from ${res.saved.set_day}: ${nk === 1 ? 'one class with a figure of its own' : `${nk} classes with figures of their own`}, every other car AED ${two(res.saved.other_rate)}. `
      + `${res.month_name} now comes to ${money(res.summary?.month_target)}`
      + (res.summary?.today_needs != null ? `; today needs ${money(res.summary.today_needs)}.` : '.'), 'ok');
    await load();
  });
  p.body.append(...[
    h('p', { class: 'acx-p' }, 'One target for both fleets — gross fares, before any platform commission — set as what a car of each make, model and year '
      + 'should earn on an AVERAGE day. A day’s target is every car counted that day (it earned in the 7 days before and is not in a garage or out of service) at its class’s figure × the '
      + 'weekday’s weight, learned from the fleet’s own last 8 weeks: a Sunday asks less than a Thursday. A save applies from today and carries into every month '
      + 'after it until the next save; the days already gone keep the target they were judged against. A class left empty is asked the figure for '
      + 'every other car, which also covers any car with no make or model on file. A day under target is caught up over the days left; a driver’s share of a '
      + 'day follows the class of the car they drive. The Today page leads with what today needs and whether yesterday was over (green) or under (red).'),
    state, facts, grid, preview,
    /* The message beside the button, in a row: on its own in the panel's
       column, the message line's 220px flex basis became its height. */
    h('div', { class: 'acx-actions' }, save, mm),
    owner ? null : h('p', { class: 'acx-p acx-dim' }, 'Only the Owner sets it.'),
    h('h4', { class: 'acx-h4' }, 'Saved'), histHost].filter(Boolean));
  host.append(p.panel);
  load();
}

function reportPanel(host, ctx) {
  const p = panel('Daily report email', null, 'acx-report');
  const mm = msgLine();
  const listHost = h('div', { class: 'acx-report-list' });
  const runsHost = h('div', { class: 'acx-report-runs' });
  const input = h('input', { type: 'email', class: 'depinput acx-in', placeholder: 'name@company.ae',
    'aria-label': 'Email address to add', 'data-acx': 'report-email', autocomplete: 'off' });
  const add = h('button', { type: 'button', class: 'btn', 'data-acx': 'report-add' }, 'Add');
  const RUN_WORDS = { sent: 'sent to everyone', partial: 'sent to some', failed: 'not sent', composed: 'being sent' };
  const draw = (d) => {
    listHost.replaceChildren(d.recipients.length
      ? h('ul', { class: 'acx-list' }, d.recipients.map((r) => {
        const b = h('button', { type: 'button', class: 'btn', 'data-acx': `report-remove-${r.id}` }, 'Remove');
        b.addEventListener('click', async () => {
          const res = await act(b, mm, () => post(`/api/access/report/recipients/${r.id}/remove`, {}));
          if (!res) return;
          mm.set(`${res.email || r.email} no longer gets the report.`, 'ok');
          load();
        });
        return h('li', { class: 'acx-inrow' }, h('span', null, r.email), h('span', { class: 'acx-dim' }, ` added by ${r.added_by}`), b);
      }))
      : empty('Nobody gets the report yet. Add an address below.'));
    runsHost.replaceChildren(d.runs.length
      ? h('ul', { class: 'acx-list' }, d.runs.map((r) => h('li', null,
        `${dateStr(r.day)} — ${RUN_WORDS[r.status] || r.status}`
        + (r.sent ? ` (${r.sent} sent${r.failed ? `, ${r.failed} not` : ''})` : '')
        + (r.error ? `: ${r.error}` : r.why ? `: ${r.why}` : '')
        + (r.commentary && r.commentary !== 'ok' ? ` · no commentary: ${r.commentary_why || r.commentary}` : ''))))
      : empty('No report has been sent yet. The first goes out at 07:00 Dubai.'));
  };
  const load = async () => {
    try { draw(await getJson('/api/access/report')); } catch (e) { mm.set(explain(e), 'bad'); }
  };
  add.addEventListener('click', async () => {
    const email = input.value.trim();
    if (!email) { mm.set('Type an email address first.', 'bad'); return; }
    const res = await act(add, mm, () => post('/api/access/report/recipients', { email }));
    if (!res) return;
    input.value = '';
    mm.set(`${res.email} will get the report from the next one.`, 'ok');
    load();
  });
  const me = h('button', { type: 'button', class: 'btn', 'data-acx': 'report-send-me' }, 'Send me yesterday\u2019s report now');
  const meMsg = msgLine();
  me.addEventListener('click', async () => {
    meMsg.set('Composing and sending — this takes up to a minute…', '');
    const res = await act(me, meMsg, () => post('/api/access/report/send-me', {}));
    if (!res) return;
    meMsg.set(`Sent to ${res.to} — the report for ${dateStr(res.day)}. Nobody else on the list was sent it.`, 'ok');
    load();
  });
  p.body.append(
    h('p', { class: 'acx-p' }, 'Every day at 07:00 Dubai, the day before is emailed to the people below: fares, cash trips, '
      + 'active cars, cars and drivers that earned, the average per driver and per car, and every driver who drove. '
      + 'Two or three sentences at the top are written by GLM 5.2 from those figures alone; every number in them is '
      + 'checked against the figures, and they are left out if one is not.'),
    listHost,
    h('div', { class: 'acx-inrow' }, field('Add someone', input), add),
    mm,
    h('p', { class: 'acx-p' }, h('a', { href: '/api/access/report/preview', target: '_blank', rel: 'noopener' },
      'See yesterday’s email as it would be sent'), ' — with the measured findings’ own actions; GLM 5.2 writes the summary and orders the actions when it is sent.'),
    h('div', { class: 'acx-inrow' }, me), meMsg,
    h('h4', { class: 'acx-h4' }, 'The last two weeks'),
    runsHost);
  host.append(p.panel);
  load();
}


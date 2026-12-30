/* ACCESS → READY TO SWITCH ON (docs/ULM-DESIGN.md §17.2 points 1 and 14, §17.3).
   ─────────────────────────────────────────────────────────────────────────
   There was no page that said what must be true before everybody is asked to sign
   in. The switch stood alone under Settings and would lock the company out with one
   press; the review of 2026-12-28 found it could be made by one Owner with nobody
   invited. This is the page an Owner works down on the days before, the morning of
   the day, and the week after.

   One sentence says where things stand. Then a row for each thing: Done, Not yet or
   Not needed, what is true about it in names, and the one button that moves it. The
   day and the switch are under the rows, because they are the last thing to do.
   Everything here is the server's answer (GET /api/access/ready), counted there; the
   page works nothing out for itself, and the reasons it gives for not being ready are
   the ones the switch itself refuses with. */
import { panel, note, dayField } from './ui.js';
import { getJson, post } from './access.js';
import { h, field, msgLine, act } from './account.js';
import { sendBox, codeSlip, line } from './golive_send.js';
import { dayWarnings, usualMessage, whenOf, dayOf, listOf, count, clockOf, isoDay } from './golive_words.js';
import { href } from './data.js';

const STATE = { done: ['Done', 'ok'], todo: ['Not yet', 'warn'], skip: ['Not needed', 'dim'] };
const button = (label, key, primary = false) => h('button', { type: 'button', class: `btn${primary ? ' primary' : ''}`, 'data-acx': key }, label);
const link = (label, to) => h('a', { class: 'btn', href: to }, label);
const pill = (state) => h('span', { class: `pill ${STATE[state][1]}` }, STATE[state][0]);

export async function goLiveTab(host, ctx) {
  let d;
  try { d = await getJson('/api/access/ready'); } catch (e) { host.append(note(`This page could not be read: ${e.message}`, 'err')); return; }
  const on = d.mode === 'enforced';
  const top = panel(on ? 'Sign-in is required' : 'Where things stand', null, 'gl-first');
  top.body.append(line(d.first, 'acx-p gl-first'));
  if (!d.owner) top.body.append(line('You can read this page and send links. Printing, choosing the day and the switch are for an Owner.', 'depnote'));
  if (!on && d.plan?.status === 'stopped') top.body.append(note(`Sign-in was to be required from ${whenOf(d.plan.at)}, and it did not happen. ${d.plan.why} Everybody can still open the app without an account.`, 'warn'));
  host.append(top.panel);
  if (on && d.after) afterCard(host, d.after, { ...ctx, ways: d.rows.find((r) => r.id === 'send')?.ways, textParts: d.text_parts, owner: d.owner });
  if (d.asks.length) asksPanel(host, d, ctx);
  rowsPanel(host, d, ctx);
  if (!on) { dayPanel(host, d, ctx); switchPanel(host, d, ctx); } else backPanel(host, d, ctx);
  guidePanel(host, d, ctx);
}

/* ── the rows ─────────────────────────────────────────────────────────── */
function rowsPanel(host, d, ctx) {
  const on = d.mode === 'enforced';
  const p = panel(on ? 'What should still be true' : 'Before the day', null, 'gl-rows');
  const list = h('dl', { class: 'gl-rows' });
  const ways = d.rows.find((r) => r.id === 'send')?.ways || {};
  for (const r of d.rows) {
    const more = h('div', { class: 'gl-more' }); const msg = msgLine();
    const acts = d.owner || ['jobs', 'people', 'screens', 'typed'].includes(r.id) ? ROW[r.id]?.(r, { d, ctx, more, msg, ways }) || [] : [];
    list.append(h('div', { class: 'gl-row', 'data-row': r.id, 'data-state': r.state },
      h('dt', null, h('span', { class: 'gl-title' }, r.title), pill(r.state)),
      h('dd', null, h('div', { class: 'gl-text' }, r.text), acts.length ? h('div', { class: 'acx-actions gl-do' }, acts, msg) : null, more)));
  }
  p.body.append(list);
  host.append(p.panel);
}
const go = (b, msg, fn) => { b.addEventListener('click', () => act(b, msg, async () => { await fn(); return true; })); return b; };
const ROW = {
  owner: (r, { ctx }) => {
    if (r.state === 'done') return [];
    if (!r.people.length) return [link('Invite an Owner', '#access')];
    const me = r.people.some((o) => o.id === ctx.me.id);
    return [link(me ? 'Open your account' : `Open ${r.people[0].name}`, me ? '#account' : `#access/person/${r.people[0].id}`)];
  },
  second: (r, { msg, more }) => [go(button(r.code ? 'Print a new code' : 'Print an emergency code', 'print-code', r.state !== 'done'), msg, async () => {
    const { code } = await post('/api/access/ready/code'); more.replaceChildren(codeSlip(code)); more.scrollIntoView?.({ block: 'nearest' });
  })],
  jobs: (r, { d, ctx, more, msg }) => {
    const rows = r.jobs.map((j) => {
      const b = j.state === 'done' || !d.owner ? null : button(j.state === 'skip' ? 'Somebody will' : 'An Owner does this', `job-${j.id}`);
      if (b) go(b, msg, async () => { await post('/api/access/ready/skip', { id: `job:${j.id}`, on: j.state !== 'skip' }); await ctx.reload(); });
      return h('li', { class: 'gl-job', 'data-job': j.id, 'data-state': j.state }, h('span', { class: 'gl-job-t' }, j.title, h('span', { class: 'dim' }, ` · ${j.roleName}`)), h('span', { class: 'gl-job-w' }, j.text), b);
    });
    more.append(h('ul', { class: 'gl-jobs' }, rows));
    if (r.alone.length) more.append(h('p', { class: 'gl-text' }, h('b', null, 'Needs two people: '), r.alone.join(' ')));
    return r.state === 'done' ? [] : [link('Invite people', '#access/invite')];
  },
  people: (r, { d, ctx, more, ways }) => {
    if (!r.not.length) return r.state === 'done' ? [] : [link('Invite people', '#access/invite')];
    const some = r.not.filter((p) => p.id !== ctx.me.id);
    if (!some.length) return [];
    const b = button(some.length === 1 ? `Send ${some[0].name} a new link` : `Send new links to these ${some.length}`, 'send-new', true);
    b.addEventListener('click', () => { more.replaceChildren(sendBox(some, { owner: d.owner, ways, textParts: d.text_parts, onClose: () => ctx.reload() })); });
    return [b];
  },
  screens: (r, { d, ctx, msg }) => {
    if (r.state === 'done') return [];
    if (r.state === 'skip') return [go(button('We do have a screen', 'screens-yes'), msg, async () => { await post('/api/access/ready/skip', { id: 'screens', on: false }); await ctx.reload(); })];
    return [link('Add a screen', '#access/screens'), d.owner && !/Not opened/.test(r.text) ? go(button('We have none', 'screens-none'), msg, async () => { await post('/api/access/ready/skip', { id: 'screens' }); await ctx.reload(); }) : null].filter(Boolean);
  },
  send: (r, { ctx, msg }) => ['email', 'text'].filter((v) => r.ways[v]).map((v) => go(button(v === 'email' ? 'Send me a test e-mail' : 'Send me a test text', `test-${v}`, r.state !== 'done' && v === 'email'), msg, async () => {
    let words; let tone = 'ok';
    try { const o = await post('/api/access/ready/test', { via: v }); words = `The test left for ${o.to}. Look whether it arrived.`; } catch (e) { if (e.status !== 502) throw e; words = e.message; tone = 'warn'; }
    ctx.say(words, tone); await ctx.reload();
  })),
  typed: (r) => [...new Map((r.typed || []).map((t) => [t.page, t])).values()].map((t) => link(`Open ${PAGE[t.page] || t.page}`, href(t.page))),
};
const PAGE = { 'record-cost': 'the costs', suppliers: 'the suppliers', 'record-car': 'the cars', 'salik-statement': 'the Salik statements', 'pay-run': 'the pay run', 'pay-rules': 'the pay rules', 'end-of-service': 'end of service', contracts: 'the contracts',
  accidents: 'the accidents', 'cash-box': 'the office cash box', 'cash-day': 'the cash of one day', 'driver-category': 'the driver categories', 'driver-sheet': 'the driver sheet', fine: 'the fines', garage: 'the garage',
  leave: 'the leave', leavers: 'the leaving drivers', missing: 'What is missing', 'month-close': 'the month\u2019s close', deposits: 'Cash hand-in' };

/** Who the invitation form on People starts with: a person who asked for an account. */
export const asked = { invite: null };

/* ── people who wrote "I have no account" ─────────────────────────────── */
function asksPanel(host, d, ctx) {
  const p = panel(d.asks.length === 1 ? 'Somebody asks for an account' : `${d.asks.length} people ask for an account`, null, 'gl-asks');
  p.body.append(line('They wrote this themselves on a page that asks for no account, so check that you know the person before you invite them.'));
  const msg = msgLine();
  p.body.append(h('ul', { class: 'gl-jobs' }, d.asks.map((a) => {
    const no = go(button('Remove', 'ask-no'), msg, async () => { await post(`/api/access/asks/${a.id}`, { how: 'dismissed' }); ctx.say(`Removed: ${a.name}. They are not told.`); await ctx.reload(); });
    const yes = a.account ? link('Open their page', `#access/person/${a.account}`) : go(button('Invite them', 'ask-yes', true), msg, async () => { asked.invite = a; location.hash = '#access'; });
    return h('li', { class: 'gl-job', 'data-ask': a.id }, h('span', { class: 'gl-job-t' }, h('b', null, a.name), ` · ${a.contact}`),
      h('span', { class: 'gl-job-w' }, `${whenOf(a.at)}${a.times > 1 ? `, asked ${a.times} times` : ''}${a.account ? '. There is an account with this already.' : ''}`), h('span', { class: 'gl-two' }, yes, no));
  })), msg);
  host.append(p.panel);
}

/* ── the day ──────────────────────────────────────────────────────────── */
const nextGoodDay = () => { const t = new Date(Date.now() + 14 * 86400_000); while (new Date(t.getTime() + 4 * 3600_000).getUTCDay() !== 2 || dayWarnings(t).length) t.setTime(t.getTime() + 86400_000); return isoDay(t); };
function dayPanel(host, d, ctx) {
  const set = d.plan?.status === 'planned' ? d.plan : null;
  const p = panel('Choose the day', null, 'gl-day');
  p.body.append(line(set ? `Sign-in will be required from ${whenOf(set.at)}. Until then every page says so to people who are not signed in.`
    : 'Everybody who opens the app without signing in reads your message until then. At that time the app starts to ask everybody to sign in, by itself.'));
  p.body.append(line(d.can ? 'If an Owner could no longer be sure to get back in at that time, it does not switch, and the Owners get an e-mail that says why.' : `${d.owner ? 'You can choose a day now, but it' : 'An Owner can choose a day now. It'} will not switch until this is put right: ${d.reasons.join(' ')}`, 'depnote'));
  if (!d.owner) { host.append(p.panel); return; }
  const day = h('input', { type: 'date', class: 'depinput acx-in', min: isoDay(Date.now()), value: set ? isoDay(set.at) : nextGoodDay(), 'data-acx': 'day' });
  const time = h('select', { class: 'depinput acx-in', 'data-acx': 'time' }, [...new Set([...Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`), ...(set ? [clockOf(set.at)] : [])])].sort().map((t) => h('option', { value: t }, t)));
  time.value = set ? clockOf(set.at) : '09:00';
  const text = h('textarea', { class: 'depinput acx-in', rows: 3, maxLength: 300, 'data-acx': 'message' });
  const at = () => (day.value && /^\d\d:\d\d/.test(time.value) ? new Date(`${day.value}T${time.value.slice(0, 5)}:00+04:00`) : null);
  let own = set && set.message && set.message !== set.usual ? set.message : null; text.value = own || (at() ? usualMessage(at()) : '');
  const warn = h('div', { class: 'gl-warn', 'data-acx': 'day-warnings' });
  const draw = () => { const v = at(); if (v && !own) text.value = usualMessage(v); warn.replaceChildren(...(v ? dayWarnings(v) : []).map((w) => note(w, 'warn'))); warn.querySelectorAll('.note').forEach((n) => { n.dataset.fx = 'keep'; }); };
  [day, time].forEach((i) => ['input', 'change'].forEach((e) => i.addEventListener(e, draw)));
  text.addEventListener('input', () => { own = text.value.trim() || null; }); draw();
  const msg = msgLine(); const save = button(set ? 'Change the day' : 'Set this day', 'day-save', !set);
  go(save, msg, async () => {
    const v = at(); if (!v) throw new Error('Choose a day and a time.');
    const r = await post('/api/access/plan', { at: v.toISOString(), message: own || '' });
    ctx.say(`Sign-in will be required from ${whenOf(r.plan.at)}. Everybody who is not signed in reads that from now on.`); await ctx.reload();
  });
  const stop = set ? go(button('Cancel the day', 'day-cancel'), msg, async () => { await post('/api/access/plan', { cancel: true }); ctx.say('The day is cancelled. Sign-in stays optional, and the message is gone.'); await ctx.reload(); }) : null;
  p.body.append(h('div', { class: 'acx-form' }, h('div', { class: 'gl-when' }, field('Day', dayField(day)), field('Time, in Dubai', time)), warn,
    field('What everybody reads until then', text, 'You can write your own words. Empty it for the usual sentence.'), h('div', { class: 'acx-actions' }, save, stop, msg)));
  host.append(p.panel);
}

/* ── the switch, and the way back ─────────────────────────────────────── */
function switchPanel(host, d, ctx) {
  const p = panel('Ask everyone to sign in now', null, 'gl-switch');
  const not = d.rows.find((r) => r.id === 'people').not;
  p.body.append(line('From that moment nothing opens without an account, on every phone, computer and wall screen.'));
  if (!d.can) p.body.append(line(`Not possible yet. ${d.reasons.join(' ')}`, 'acx-p gl-stop'));
  if (!d.owner || !d.can) { host.append(p.panel); return; }
  const ask = h('div', { 'data-acx': 'switch-confirm' }); const msg = msgLine();
  const b = button('Ask everyone to sign in now', 'switch');
  b.addEventListener('click', () => {
    const yes = button('Yes, from now on', 'switch-yes', true); const no = button('Not now', 'switch-no');
    no.addEventListener('click', () => { ask.replaceChildren(); b.hidden = false; });
    go(yes, msg, async () => { await post('/api/access/config', { mode: 'enforced' }); ctx.say('Everybody is asked to sign in from now on. This page shows who has and who could not.'); await ctx.reload(); });
    b.hidden = true;
    const todo = d.rows.filter((r) => r.state === 'todo' && r.id !== 'people');
    ask.replaceChildren(h('div', { class: 'acx-confirm', role: 'alert' },
      h('p', { class: 'acx-p' }, h('b', null, not.length ? `Cannot get in yet: ` : 'Everybody with an account has signed in once.'), not.length ? `${listOf(not.map((x) => x.name), 40)}. They have an account and never signed in with it.` : ''),
      h('p', { class: 'acx-p' }, 'Anybody with no account at all sees the sign-in page and nothing else.'),
      todo.length ? h('p', { class: 'acx-p' }, h('b', null, 'Still open: '), `${listOf(todo.map((r) => r.title[0].toLowerCase() + r.title.slice(1)), 9)}.`) : null,
      h('p', { class: 'acx-p' }, h('b', null, 'To go back: '), 'any Owner opens this page and presses "Make sign-in optional again". An Owner who lost the phone uses a recovery code or the emergency code on the sign-in page.'),
      h('div', { class: 'acx-actions' }, yes, no, msg)));
  });
  p.body.append(h('div', { class: 'acx-actions' }, b), ask);
  host.append(p.panel);
}
function backPanel(host, d, ctx) {
  const p = panel('Going back', null, 'gl-back');
  p.body.append(line(d.pinned ? 'Sign-in is also set to required in the hosting settings, so it cannot be made optional here. Your developer removes that setting first.'
    : 'If something is wrong, any Owner can make sign-in optional again with one press. Everything then opens to anybody with the address, without a name: the drivers and their phone numbers, the cash, the pay and the HR papers. Nothing recorded is lost, and people who are signed in stay signed in.'));
  if (d.owner && !d.pinned) {
    const msg = msgLine();
    p.body.append(h('div', { class: 'acx-actions' }, go(button('Make sign-in optional again', 'switch-back'), msg, async () => { await post('/api/access/config', { mode: 'open' }); ctx.say('Sign-in is optional again. Every page opens without an account.', 'warn'); await ctx.reload(); }), msg));
  }
  host.append(p.panel);
}

/* ── the seven days after ─────────────────────────────────────────────── */
export function afterCard(host, a, ctx) {
  const p = panel(`Got in since the switch: ${a.signed} of ${a.of}`, null, 'gl-after');
  const box = h('div'); const row = (x, words) => {
    const b = button('Send new link', 'after-send');
    b.addEventListener('click', () => { box.replaceChildren(sendBox([x], { owner: ctx.owner, ways: ctx.ways || {}, textParts: ctx.textParts || 1 })); box.scrollIntoView?.({ block: 'nearest' }); });
    return h('li', { class: 'gl-job', 'data-person': x.id }, h('span', { class: 'gl-job-t' }, h('a', { href: `#access/person/${x.id}` }, x.name)), h('span', { class: 'gl-job-w' }, words), b);
  };
  if (a.failed.length) p.body.append(h('h4', { class: 'acx-h4 gl-h' }, 'Tried and could not get in'), h('ul', { class: 'gl-jobs' }, a.failed.map((x) => row(x, `${x.why}, ${count(x.n, 'time', 'times')}, last ${whenOf(x.last)}`))));
  if (a.not.length) p.body.append(h('h4', { class: 'acx-h4 gl-h' }, 'Not seen since'), h('ul', { class: 'gl-jobs' }, a.not.map((x) => row(x, x.never ? 'never signed in' : 'has signed in before'))));
  if (!a.failed.length && !a.not.length) p.body.append(line('Everybody with an account got in.'));
  if (a.strangers) p.body.append(line(`${count(a.strangers, 'try was', 'tries were')} made with a name nobody here has. That can be a typing mistake.`));
  p.body.append(box, line(`Shown until ${dayOf(a.until)}.`, 'depnote'));
  host.append(p.panel);
}
/** The same card on People, for an Owner, while it lasts. */
export async function afterOnPeople(host, ctx) {
  const d = await getJson('/api/access/ready').catch(() => null);
  if (d?.after && host.isConnected) { const box = h('div'); afterCard(box, d.after, { ...ctx, ways: d.rows.find((r) => r.id === 'send')?.ways, textParts: d.text_parts, owner: d.owner }); host.replaceChildren(...box.childNodes); }
}

/* ── the page for the staff ───────────────────────────────────────────── */
function guidePanel(host, d, ctx) {
  const p = panel('The page for your staff', null, 'gl-guide');
  p.body.append(line(`One page on how to use the link, put the app on a phone, and what to do when the password is forgotten. It names nobody and asks for no account. Send its address, ${location.origin}/guide, or print it.`));
  p.body.append(h('div', { class: 'acx-actions' }, h('a', { class: 'btn', href: '/guide', target: '_blank', rel: 'noopener' }, 'Open the page')));
  if (d.owner) {
    const i = h('input', { class: 'depinput acx-in', maxLength: 160, value: d.call, placeholder: 'For example: Call the office, 04 123 4567', 'data-acx': 'guide-call' }); const msg = msgLine();
    const b = go(button('Save', 'guide-save'), msg, async () => { const r = await post('/api/access/guide', { call: i.value }); ctx.say(r.call ? 'Saved. The page for your staff shows it now.' : 'Saved. The page now says to ask an Owner.'); await ctx.reload(); });
    p.body.append(h('div', { class: 'acx-form gl-call' }, field('Who to call for help', i, 'Everybody can read this line.'), h('div', { class: 'acx-actions' }, b, msg)));
  }
  host.append(p.panel);
}

/* Access reviews on the page — the lines a person keeps or ends.
   ─────────────────────────────────────────────────────────────────────────
   docs/ULM-DESIGN.md §11.3 and §17 (decision 8); the server is
   api/access/reviews.js. A review is a CYCLE: it opens (on the schedule once
   sign-in is required, or by an Access admin), lists one line per role given
   directly and one per person in a team that holds a role, and closes after
   14 days. A line nobody decided is then LATE: it goes on working and is
   listed until somebody keeps it or an Owner ends it.

   Two pages draw the same cards:
     Set up → Access → Reviews (accessadmin.js) — an Access admin or the
       Owner, every line;
     Your account (account.js) — a team lead, the people in their team.
   A card is one team's lines, or the roles given directly, within one
   review. A line the reader may decide has Keep / End, with NOTHING chosen
   beforehand; a line they may not says the server's reason. Until 2026-12-28
   "Keep" was chosen on every line, so one press of "Attest these" confirmed
   thirty people nobody had read. Now "Save" sends only the lines somebody
   answered, and "Keep all" is its own button that asks once more, so saying
   yes to everybody is a thing a person does, not a thing they did not undo.
   The server judges each line on its own; a refusal is written beside the
   button in the server's words. */
import { esc, dateStr, panel } from './ui.js';
import { who, getJson, post } from './access.js';
import { h, msgLine, act, roleName, fleetsText, plural } from './account.js';

export const KIND_WORD = Object.freeze({ quarterly: 'review of everybody', monthly: 'review of roles that see sensitive things', adhoc: 'extra review of everybody' });
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/* A period as a person says it: "2027-Q2" reads April to June 2027. */
export function periodText(c) {
  const p = String(c?.period || '');
  let m = /^(\d{4})-Q([1-4])$/.exec(p);
  if (m) return `${MONTH[(m[2] - 1) * 3]} to ${MONTH[(m[2] - 1) * 3 + 2]} ${m[1]}`;
  m = /^(\d{4})-(\d{2})$/.exec(p);
  if (m) return `${MONTH[m[2] - 1]} ${m[1]}`;
  return c?.opened_at ? dateStr(c.opened_at) : p;
}
export const cycleTitle = (c) => `${periodText(c)}, ${KIND_WORD[c?.kind] || 'review'}`;

/* A change that ends something, or answers for many at once, is asked twice:
   what will happen in one sentence, then the button that does it. */
export function twoPress(host, { ask, yes, onYes, key = 'yes' }) {
  const msg = msgLine();
  const go = h('button', { type: 'button', class: 'btn primary', 'data-acx': key }, yes);
  go.addEventListener('click', () => act(go, msg, onYes));
  host.replaceChildren(h('div', { class: 'acx-confirm', role: 'group' }, [].concat(ask).map((t) => h('p', { class: 'acx-p' }, t)),
    h('div', { class: 'acx-actions' }, go, h('button', { type: 'button', class: 'btn', onclick: () => host.replaceChildren() }, 'Back'), msg)));
  go.focus?.();
}

/* The cards for `items` (one review's lines, as GET /api/access/reviews
   lists them), grouped by team; direct grants first. */
export function reviewCards(items, { cycle, fleets = [], say = () => {}, reload = async () => {} } = {}) {
  const groups = new Map();
  for (const it of items) {
    const k = it.kind === 'membership' ? `team:${it.team_id}` : 'direct';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  const order = [...groups.keys()].sort((a, b) => (a === 'direct' ? -1 : b === 'direct' ? 1 : a.localeCompare(b)));
  return order.map((k) => card(groups.get(k), { cycle, fleets, say, reload, direct: k === 'direct' }));
}

function card(lines, { cycle, fleets, say, reload, direct }) {
  const title = direct ? 'Roles given to a person' : `Team ${lines[0].team_name || lines[0].team_id}`;
  const late = lines.some((l) => l.state === 'unattested');
  const c = h('div', { class: 'acx-card', dataset: { review: String(cycle?.id ?? lines[0].cycle_id), reviewGroup: direct ? 'direct' : `team-${lines[0].team_id}` } },
    h('p', { class: 'acx-p', html: `<b>${esc(title)}</b>`
      + (late ? ` · ${esc(cycleTitle(cycle))}` : cycle ? ` · answer by ${esc(dateStr(cycle.due_at))}` : '') }));
  if (!direct) {
    const n = (lines[0].roles || []).length;
    c.append(h('p', { class: 'acx-p acx-dim' }, `This team gives ${n === 1 ? 'the role' : 'the roles'} ${(lines[0].roles || []).map(roleName).join(', ')}. “End” takes the person out of the team.`));
  }
  const choices = [];
  for (const l of lines) {
    const what = direct ? `${l.roles.map(roleName).join(', ')}, ${fleetsText(l.fleets, fleets)}` : '';
    const name = l.user_name || l.user_email;
    const person = h('span', { class: 'acx-rv-who' }, name,
      h('span', { class: 'dim' }, `${what ? ` · ${what}` : ''}${l.user_status !== 'active' ? ` · account ${l.user_status}` : ''}`),
      l.late_before ? h('span', { class: 'acx-sub acx-block' }, 'Not confirmed in the review before this one.') : null);
    const row = h('div', { class: 'acx-rv', dataset: { line: String(l.id) } }, person);
    if (l.canDecide) {
      const group = `acx-rl-${l.id}`;
      const keep = h('input', { type: 'radio', name: group, value: 'keep', 'aria-label': `Keep ${name}` });
      const drop = h('input', { type: 'radio', name: group, value: 'remove', 'aria-label': `End for ${name}` });
      row.append(h('span', { class: 'acx-rv-pick' }, h('label', { class: 'acx-check' }, keep, 'Keep'), h('label', { class: 'acx-check' }, drop, 'End')));
      choices.push({ l, keep, drop });
    } else {
      row.append(h('span', { class: 'acx-sub' }, l.why || 'Not yours to decide.'));
    }
    c.append(row);
  }
  if (!choices.length) return c;
  const why = h('input', { class: 'depinput acx-in', 'data-acx': 'review-reason', 'aria-label': 'Why it ends', placeholder: 'Why, where you chose End (optional)' });
  const msg = msgLine();
  const twice = h('div', { class: 'acx-inline' });
  const send = async (decisions) => {
    const r = await post(`/api/access/reviews/${cycle?.id ?? lines[0].cycle_id}/attest`, { decisions });
    const refused = (r.results || []).filter((x) => !x.ok);
    const bits = [r.kept ? `${r.kept} kept` : null, r.revoked ? `${r.revoked} ended` : null, r.gone ? `${r.gone} had already ended` : null].filter(Boolean);
    say(`${title}: ${bits.join(', ') || 'nothing changed'}.${refused.length ? ` ${plural(refused.length, 'line was', 'lines were')} not changed: ${refused[0].detail}` : ''}`,
      refused.length ? 'warn' : 'ok');
    await reload();
    return r;
  };
  const save = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'attest' }, 'Save my answers');
  save.addEventListener('click', async () => {
    const reason = why.value.trim();
    const decisions = choices.filter((x) => x.keep.checked || x.drop.checked)
      .map(({ l, keep }) => ({ item: l.id, keep: keep.checked, ...(keep.checked || !reason ? {} : { reason }) }));
    if (!decisions.length) { msg.set('Choose Keep or End on at least one line.', 'bad'); return; }
    await act(save, msg, () => send(decisions));
  });
  const all = h('button', { type: 'button', class: 'btn', 'data-acx': 'keep-all' }, `Keep all ${choices.length}`);
  all.addEventListener('click', () => twoPress(twice, { key: 'keep-all-yes', yes: `Yes, keep all ${choices.length}`,
    ask: `${plural(choices.length, 'person keeps', 'people keep')} what is listed above. Your name is recorded as the one who confirmed it.`,
    onYes: () => send(choices.map(({ l }) => ({ item: l.id, keep: true }))) }));
  c.append(h('div', { class: 'acx-actions' }, why, save, choices.length > 1 ? all : null, msg), twice);
  return c;
}

/* The lines nobody confirmed in time, for an Owner: "End these" ends every
   line shown that this person may end, by its number, after a second press.
   Their own line and the only Owner's are never among them (canEnd). */
export function endThese(items, { say, reload }) {
  const mine = items.filter((i) => i.canEnd && i.canDecide);
  if (!mine.length) return h('p', { class: 'acx-p' }, 'Keep or end them one by one below. Only an Owner can end them all at once.');
  const box = h('div', { class: 'acx-inline' });
  const names = [...new Set(mine.map((i) => i.user_name || i.user_email))];
  const b = h('button', { type: 'button', class: 'btn', 'data-acx': 'end-late' }, `End these ${mine.length}`);
  b.addEventListener('click', () => twoPress(box, { key: 'end-late-yes', yes: `Yes, end ${mine.length === 1 ? 'it' : `these ${mine.length}`} now`,
    ask: `${names.slice(0, 12).join(', ')}${names.length > 12 ? ` and ${names.length - 12} more` : ''} ${names.length === 1 ? 'loses' : 'lose'} what is listed below at once. You can give it again on their page.`,
    onYes: async () => {
      const r = await post('/api/access/reviews/end', { items: mine.map((i) => i.id) });
      const refused = (r.results || []).filter((x) => !x.ok);
      say(`${plural(r.ended, 'line', 'lines')} ended.${refused.length ? ` ${refused.length} not ended: ${refused[0].detail}` : ''}`, refused.length ? 'warn' : 'ok');
      await reload();
      return r;
    } }));
  return h('div', null, h('div', { class: 'acx-actions' }, b), box);
}

/* Your account: the lines waiting for this person as a team's lead. An
   Access admin or the Owner decides on Set up → Access → Reviews, which
   lists every line; this panel is for a lead who manages no access, and is
   drawn only when something waits for them. */
export async function waitingPanel(host) {
  host.innerHTML = '';
  const caps = who.access?.caps || [];
  if (!who.signedIn || who.kind !== 'user' || caps.includes('access.manage') || !(who.teams || []).some((t) => t.lead)) return;
  let d;
  try { d = await getJson('/api/access/reviews'); } catch { return; }
  const items = (d.items || []).filter((i) => i.canDecide);
  if (!items.length) return;
  const p = panel('Who stays in your team?', 'You lead a team, so you say who keeps its roles. Nothing ends by itself.', 'acct-reviews');
  const msg = msgLine();
  const say = (text, tone = 'ok') => msg.set(text, tone);
  /* After a decision the panel is drawn again from the server; the answer
     stays on screen even when nothing is left waiting. */
  const reload = async () => {
    const said = msg.textContent;
    await waitingPanel(host);
    const m = host.querySelector('.acx-msg');
    if (m?.set) m.set(said);
    else if (said) host.append(h('p', { class: 'acx-msg ok', role: 'status' }, said));
  };
  for (const c of d.cycles || []) {
    const mine = items.filter((i) => i.cycle_id === c.id);
    for (const card of reviewCards(mine, { cycle: c, say, reload })) p.body.append(card);
  }
  p.body.append(msg);
  host.append(p.panel);
}

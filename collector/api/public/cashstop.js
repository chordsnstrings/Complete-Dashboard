/* BLOCK UBER CASH TRIPS — who holds too much cash, and what to do in Uber
   (#cash-stop).
   ─────────────────────────────────────────────────────────────────────────
   CASHSTOP (FIX-STATUS), 2026-12-29; api/cash_stop.js. The operator: "it should
   stop but we don't have access, so let's put a todo list for blocking uber cash
   trip to the operations when it goes above 1000". The block is set by a person in
   Uber's portal; here they say that it is done, and the app says when to take it
   off again.

   ONE DRIVER, ONE LIST. The lists stand in the order of the work: block, look
   again, allow, wait. A driver leaves a list by the button beside the name or
   because the cash came in; nobody ticks off a line by hand.

   MANY AT ONCE. In the first days the list is long (73 drivers on 2026-12-29,
   because no hand-in was ever recorded), so every list can be ticked and answered
   with one press.

   "CASH TAKEN" (OPS, 2026-12-30) records what Operations takes from the driver
   standing in front of them, under the row (cashtaken.js). It waits for Accounts,
   and until Accounts accepts it nothing moves here: the driver stays on the list
   they are on, with the words beside the cash (api/cash_stop.js).

   WHAT OPERATIONS DOES NOT SEE. The amount a driver holds is class CASH, which
   Operations and the Dispatcher do not have. The page says so and works without it. */
import { el, esc, panel, note, tableFrom, foldRows, countOf, verdict, glance, glanceBand, loading, pageFoot, entity, fmt, money, dayStr } from './ui.js';
import { href } from './data.js';
import { canDo, levelOf } from './access.js';
import { read, whoField, recorder } from './garage_ui.js';
import { sendCost, reasonForm, mustRead, whoName, aed, plainDays } from './cost_ui.js';
import { openUnder } from './car_ui.js';
import { again, none } from './pay_ui.js';
import { fleetName } from './finlines.js';
import { takenWords } from './money_parts.js';
import { takeForm, mayTake } from './cashtaken.js';
import { T } from './terms.js';

/* The same door as the complaints (api/access/manifest.json). */
export const mayStop = () => ['finding.own', 'drivers.categorise', 'export'].some(canDo) && ['M', 'F'].includes(levelOf('CT'));
const seesCash = () => ['M', 'F'].includes(levelOf('CASH'));
const APP = { bolt: 'Bolt', yango: 'Yango', hotel: 'the hotel' };
const said = (t) => (t ? `${dayStr(t)} ${t.slice(11, 16)}` : '');
const list = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] || '');
const clean = (e) => { const t = String(e.message || e).replace(/^\d{3} [a-z_]+: /, ''); return t.charAt(0).toUpperCase() + t.slice(1); };

export async function renderCashStop(root) {
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let d;
  try { d = await read('/api/cash-stop'); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The list could not be read: ${clean(e)}`, 'err')); return; }
  if (!root.isConnected) return; tilesHost.innerHTML = '';
  const of = (s) => d.rows.filter((r) => r.state === s); const block = of('block'); const look = of('look'); const allow = of('allow'); const waits = of('waits'); const blocked = d.rows.length - block.length;
  const limit = money(d.limit).replace(/\.00$/, ''); /* a round limit is said the way people say it; one with fils keeps them */
  const redraw = again(() => renderCashStop(root), root); const may = mayStop(); const see = seesCash();
  verdict(vHost, { claim: block.length ? `${countOf(block.length, 'driver')} ${block.length === 1 ? 'holds' : 'hold'} more than ${limit} in cash and can still take Uber cash trips.` : look.length ? `${countOf(look.length, 'driver')} took cash on Uber after the block. Look in Uber whether it is on.` : allow.length ? `${countOf(allow.length, 'driver')} may take Uber cash trips again.` : `Nothing to do in Uber: nobody else holds more than ${limit} in cash.` });
  glance(tilesHost, [{ key: 'cs-block', label: 'Block in Uber', value: fmt(block.length), sub: `hold more than ${limit}`, hero: true }, { key: 'cs-look', label: 'Look again', value: fmt(look.length), sub: 'cash on Uber after the block' }, { key: 'cs-allow', label: 'Allow again', value: fmt(allow.length), sub: `back at ${limit} or less` }, { key: 'cs-waits', label: 'Waiting for the cash', value: fmt(waits.length), sub: 'blocked, and the cash is not in yet' }]);
  if (d.at_most) root.append(note(`A driver may hold less than this list says: ${see && d.at_most_reasons?.length ? d.at_most_reasons.join('; ') : 'not every hand-in and card payment is recorded'}. Ask for the cash first, and record it on Cash hand-in.`, 'warn'));
  if (d.unlinked) root.append(note('Some cash trips are on an account that is linked to no driver, so they are in nobody’s figure here.', 'warn'));
  if (!see && d.rows.length) root.append(note('How much each driver holds is not shown to your role. Finance and the cash desk see it.', 'info'));
  if (!may) root.append(note('Your role reads this list. Operations and Dispatch block the trips in Uber.', 'info'));
  const who = el('div', 'depform g-form cs-who'); if (may && d.rows.length) { whoField(who, 'Who is doing this'); if (who.childElementCount) root.append(who); }

  const send = async (what, ids) => sendCost('/api/cash-stop', { what, person_ids: ids, by: recorder(), dry_run: false });
  const table = (host, rows, { what, button, many, after, key }) => {
    const says = el('div'); says.setAttribute('role', 'status'); const picked = new Set(); const btn = (r, k, words, prime) => `<button type="button" class="btn g-act${prime ? ' primary' : ''}" data-do="${k}" data-id="${r.person_id}">${esc(words)}</button>`;
    const acts = (r) => [may && what ? btn(r, 'do', button, true) : '',
      canDo('cash.record') && r.state !== 'allow' ? `<a class="btn g-act" href="${href('deposits', `p${r.person_id}`, r.held == null ? null : r.held)}">Cash received</a>` : '', mayTake() && r.state !== 'allow' ? btn(r, 'take', 'Cash taken') : '', may && r.state === 'waits' ? btn(r, 'allow', 'Allowed again') : '', may && r.stop ? btn(r, 'undo', 'Marked by mistake') : ''].filter(Boolean);
    const tick = may && what && rows.length > 1;
    const t = tableFrom(rows, [
      ...(tick ? [{ label: 'Tick', render: (r) => `<label class="pay-tick"><input type="checkbox" data-tick="${r.person_id}" aria-label="Tick ${esc(r.name || 'this driver')}"${picked.has(String(r.person_id)) ? ' checked' : ''}></label>` }] : []),
      { label: 'Driver', key: 'name', render: (r) => `${entity('driver', r.person_id, r.name)}${r.also?.length ? `<div class="dim" data-fx="keep">also takes cash on ${esc(list(r.also.map((p) => APP[p] || p)))}</div>` : ''}` },
      { label: 'Fleet in Uber', key: 'fleet_id', render: (r) => `${r.fleet_id ? esc(fleetName(r.fleet_id)) : none('not known')}${r.other ? `<div class="dim" data-fx="keep">and ${esc(fleetName(r.other.fleet_id))}, last on ${esc(dayStr(r.other.last))}</div>` : ''}` },
      { label: T.CASH_DRIVER_FARES, key: 'held', num: true, render: (r) => `${see && r.held != null ? aed(r.held) : none(r.state === 'allow' ? `${limit} or less` : `more than ${limit}`)}${r.taken ? `<div class="dim ct-waits" data-fx="keep">${esc(takenWords(r.taken))}</div>` : ''}` },
      ...(after === 'since' ? [{ label: `Above ${limit} since`, key: 'since', render: (r) => (r.since ? esc(dayStr(r.since)) : none('not known')) }] : []),
      ...(after === 'trips' ? [{ label: 'Cash trips after the block', key: 'after', render: (r) => (r.after ? `${fmt(r.after.trips)}<div class="dim" data-fx="keep">the last ${esc(said(r.after.last_at))}</div>` : none('none')) }] : []),
      ...(rows.some((r) => r.stop) ? [{ label: 'Blocked', key: 'blocked', render: (r) => (r.stop ? `${esc(said(r.stop.at))}<div class="dim" data-fx="keep">by ${esc(whoName(r.stop.by))}${r.stop.checked_at ? `, looked at again ${esc(said(r.stop.checked_at))}` : ''}</div>` : none('no')) }] : []),
      ...(rows.some((r) => acts(r).length) ? [{ label: 'Action', key: 'act', render: (r) => `<div class="g-acts">${acts(r).join('')}</div>` }] : []),
    ], { cards: true, cardLead: 'name', sortable: true, sortId: key });
    const press = async (b, kind, ids) => {
      says.innerHTML = ''; if (!recorder()) { says.append(note('Say first who is doing this.', 'warn')); says.scrollIntoView({ block: 'center' }); return; }
      b.disabled = true; const o = await send(kind, ids); if (!root.isConnected) return; b.disabled = false;
      if (!o.ok) { says.append(note(plainDays(o.error), 'err')); says.scrollIntoView({ block: 'center' }); return; } await redraw(o);
    };
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = rows.find((x) => String(x.person_id) === b.dataset.id);
      if (b.dataset.do === 'do') press(b, what, [r.person_id]); else if (b.dataset.do === 'allow') press(b, 'allowed', [r.person_id]);
      else if (b.dataset.do === 'take') openUnder(t, b, (h, cancel) => takeForm(h, { person: { id: r.person_id, name: r.name }, done: redraw, cancel }));
      else openUnder(t, b, (h, cancel) => { reasonForm(h, { title: `Uber cash was not blocked for ${r.name}?`, hint: 'Only if it was pressed by mistake. Once the cash is in, use “Allowed again” instead.', save: 'Take it back', send: (y) => sendCost('/api/cash-stop/undo', { ...y, id: r.stop.id }), done: redraw, cancel }); }); });
    if (tick) {
      const bar = el('div', 'depactions cs-bar'); const all = el('button', 'btn', `Tick all ${rows.length}`); all.type = 'button'; const go = el('button', 'btn primary', many(0)); go.type = 'button'; go.disabled = true; bar.append(all, go);
      const draw = () => { go.textContent = many(picked.size); go.disabled = !picked.size; all.textContent = picked.size === rows.length ? 'Untick all' : `Tick all ${rows.length}`; };
      t.addEventListener('change', (ev) => { const c = ev.target.closest('[data-tick]'); if (!c) return; if (c.checked) picked.add(c.dataset.tick); else picked.delete(c.dataset.tick); draw(); });
      all.onclick = () => { const on = picked.size !== rows.length; picked.clear(); if (on) for (const r of rows) picked.add(String(r.person_id)); for (const c of t.querySelectorAll('[data-tick]')) c.checked = on; draw(); };
      go.onclick = () => press(go, what, [...picked].map(Number)); host.append(bar); draw();
    }
    host.append(says); foldRows(host, t, { shown: 25, total: rows.length, noun: 'driver', key });
  };
  const part = (rows, title, sub, key, words, o) => { if (!rows.length) return; const p = panel(title, sub, key); root.append(p.panel); if (words) p.body.append(mustRead(esc(words), 'c-says')); table(p.body, rows, { key, ...o }); };
  part(block, 'Block in Uber', 'The longest above the limit first', 'cs-block-list', 'Open the driver in Uber’s fleet portal and block cash trips. Then press Blocked here. The app cannot do it itself: Uber has not given us that access.', { what: 'blocked', button: 'Blocked in Uber', after: 'since', many: (n) => (n ? `Blocked in Uber: ${countOf(n, 'driver')}` : 'Blocked in Uber') });
  part(look, 'Look again', 'These drivers took cash on Uber after the block', 'cs-look-list', 'Open the driver in Uber. If the block is not on, block it again. Then press the button here.', { what: 'looked', button: 'Checked: the block is on', after: 'trips', many: (n) => (n ? `Checked: ${countOf(n, 'driver')}` : 'Checked: the block is on') });
  part(allow, 'Allow again', `Their cash is back at ${limit} or less`, 'cs-allow-list', 'Take the block off in Uber, then press Allowed again.', { what: 'allowed', button: 'Allowed again', many: (n) => (n ? `Allowed again: ${countOf(n, 'driver')}` : 'Allowed again') });
  part(waits, 'Blocked, waiting for the cash', 'They come to Allow again by themselves once the cash is recorded', 'cs-waits-list', null, { after: 'since' });
  if (!d.rows.length) { const p = panel('Block in Uber', null, 'cs-block-list'); root.append(p.panel); p.body.append(note(`Nobody holds more than ${limit} in cash, and nobody is blocked.`, 'ok')); }
  if (d.left_over) root.append(note(`${countOf(d.left_over, 'driver')} who left ${d.left_over === 1 ? 'holds' : 'hold'} more than ${limit} too. There is nothing to block for them, only cash to collect.`, 'info'));
  if (d.lately?.length) { const p = panel('Over in the last 30 days', 'Allowed again, or taken back', 'cs-over-list'); root.append(p.panel);
    foldRows(p.body, tableFrom(d.lately, [{ label: 'Driver', key: 'name', render: (r) => entity('driver', r.person_id, r.name) }, { label: 'Blocked', key: 'blocked_at', render: (r) => `${esc(said(r.blocked_at))}<div class="dim" data-fx="keep">by ${esc(whoName(r.blocked_by))}</div>` },
      { label: 'How it ended', key: 'end', render: (r) => (r.undone_at ? `Marked by mistake, ${esc(said(r.undone_at))}<div class="dim" data-fx="keep">${esc(whoName(r.undone_by))}: ${esc(r.undone_why)}</div>` : `Allowed again, ${esc(said(r.allowed_at))}<div class="dim" data-fx="keep">by ${esc(whoName(r.allowed_by))}</div>`) }], { cards: true, cardLead: 'name' }), { shown: 10, total: d.lately.length, noun: 'driver', key: 'cs-over-list' }); }
  pageFoot({ basis: `${T.CASH_DRIVER_FARES} is every cash fare they took, on Uber, Bolt, Yango and the hotel, less card-machine payments and hand-ins. A cash advance is not counted. ${d.start_note}. For a blocked driver it is counted from the 30 days before the block, until a hand-in is recorded. The limit is ${limit}, set in Settings. A block in Uber stops cash trips on Uber only.`, colophon: ['Uber’s trips are read every 15 minutes', 'Dubai time'] }, root);
}

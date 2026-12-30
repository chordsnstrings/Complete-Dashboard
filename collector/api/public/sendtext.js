/* SEND A TEXT — one text a person writes, to one driver or to many (#send-text).
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28; api/text_routes.js. "The parking is closed
   today" went out driver by driver from somebody's own phone, so nobody knew who
   got it and nothing was kept.

   THE PAGE SENDS NOTHING. It checks a text (who gets it, who has no number, how
   long it is, what is known of the price) and puts it into the one outbox; the
   collector sends from there with its own rules: nothing between 22:00 and 07:00,
   its dry mode, its switch in Access, Settings. A text to more than 20 drivers
   waits here for a second person. Sending asks for a signed-in person, because it
   goes to private phones in the company's name; writing and checking does not.

   THE LENGTH IS COUNTED AS IT IS BILLED (sms_length.js, the sender's own count):
   160 letters, or 70 with one letter outside the plain set, then in parts. */
import { el, esc, panel, note, loading, tableFrom, foldRows, countOf, verdict, glance, glanceBand, pageFoot, entity, fmt, dayStr } from './ui.js';
import { href } from './data.js';
import { canDo, fleetList, fleetLabel, allFleetsLabel } from './access.js';
import { input, area, choice, select, today, addDays, personField, sendCost, checkLine, mustRead, cap1, dayY } from './car_ui.js';
import { peopleList, reasonForm, asked } from './cost_ui.js';
import { defaultRecorder } from './deposit_core.js';
import { whoField, read } from './garage_ui.js';
import { smsLength, plainLetters } from './sms_length.js';

export const mayText = () => canDo('texts.send') || canDo('drivers.categorise') || canDo('finding.own');
const clean = (e) => cap1(String(e.message || e).replace(/^\d{3} [a-z_]+: /, ''));
const TO = { one: 'One driver', list: 'A list', fleet: 'Everybody working', planned: 'Planned on a day' };
const toWords = (t) => (t.to_kind === 'planned' ? `Planned${t.to_day ? ` on ${dayStr(t.to_day)}` : ''}` : t.to_kind === 'fleet' ? (t.fleet_id ? `Everybody working at ${fleetLabel(t.fleet_id)}` : 'Everybody working') : TO[t.to_kind]);
const when = (s) => `${dayStr(s)} ${s.slice(11, 16)}`;
/** What became of a text, in one line, counted from its rows in the outbox. */
export const became = (t) => (t.undone_at ? `Stopped by ${t.undone_by}${t.sent ? `, ${countOf(t.sent, 'driver')} had it already` : ', nobody got it'}` : t.needs_second && !t.approved_at ? 'Waits for a second person'
  : [t.delivered ? `${fmt(t.delivered)} delivered` : null, t.sent - t.delivered > 0 ? `${fmt(t.sent - t.delivered)} sent` : null, t.queued ? `${fmt(t.queued)} on the way${t.waits_until && t.waits_until > new Date(Date.now() + 144e5).toISOString().slice(0, 16).replace('T', ' ') ? `, from ${when(t.waits_until)}` : ''}` : null, t.held ? `${fmt(t.held)} not sent` : null, t.failed ? `${fmt(t.failed)} failed` : null].filter(Boolean).join(', ') || 'nothing yet');

export async function renderSendText(root, param) {
  root.innerHTML = '';
  if (/^\d+$/.test(String(param || ''))) return one(root, param);
  return all(root);
}

async function all(root, said = null) {
  const redraw = (words = null) => { root.innerHTML = ''; return all(root, words); };
  const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let d;
  try { d = await read('/api/texts'); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`The texts could not be read: ${clean(e)}`, 'err')); return null; }
  if (!root.isConnected) return null; tilesHost.innerHTML = ''; const last = d.rows.find((t) => !t.undone_at && !(t.needs_second && !t.approved_at)); const month = d.rows.filter((t) => t.at.slice(0, 10) >= addDays(today(), -30));
  verdict(vHost, { claim: d.switched_off ? 'Texts written by a person are switched off in Access, Settings. Nothing written here can go out.' : `Nothing goes out before you have seen who gets it. ${d.waiting ? `${countOf(d.waiting, 'text')} ${d.waiting === 1 ? 'waits' : 'wait'} for a second person.` : last ? `The last text was on ${dayY(last.at.slice(0, 10))}, to ${countOf(last.people, 'driver')}.` : 'No text was written here in the last 90 days.'}` });
  glance(tilesHost, [{ key: 'tx-n', label: 'Texts in 30 days', value: fmt(month.length), sub: 'written by a person', hero: true }, { key: 'tx-sent', label: 'Reached a phone', value: fmt(month.reduce((a, t) => a + t.delivered, 0)), sub: `of ${fmt(month.reduce((a, t) => a + t.sent, 0))} sent in 30 days` },
    { key: 'tx-wait', label: 'Wait for a second person', value: fmt(d.waiting), sub: `texts to more than ${d.second_above} drivers` }, d.cost.each == null ? { key: 'tx-cost', label: 'Price of a text', na: 'the SMS company gives it after each text, and gave none in 30 days' } : { key: 'tx-cost', label: 'Price of a text', value: String(d.cost.each), sub: `average of the last ${countOf(d.cost.of, 'text')}; the SMS company names no currency` }]);
  if (said) { const n = note(said, 'ok'); n.dataset.fx = 'keep'; root.append(n); }
  const waiting = d.rows.filter((t) => t.needs_second && !t.approved_at && !t.undone_at);
  if (waiting.length) { const W = panel('Wait for a second person', 'Read the text and who it is for. Whoever wrote it cannot say yes', 'text-waiting'); root.append(W.panel);
    for (const t of waiting) { const x = el('div', 'tx-wait'); x.append(el('p', 'tx-words', esc(t.words)), el('p', 'cap', `${esc(toWords(t))}, ${countOf(t.with_number, 'driver')} with a number. Written by ${esc(t.by)}, ${esc(when(t.at))}. <a class="lnk" href="${href('send-text', t.id)}">Who it is for</a>`)); W.body.append(x); if (mayText()) x.append(steps(t, redraw)); } }
  if (d.switched_off) { /* nothing to write into */ } else if (mayText()) write(root, d, redraw); else root.append(note('Your role reads what was sent. Operations, the Dispatcher, HR, Safety and Management write.', 'info'));
  const P = panel('Texts written here', 'The last 90 days. The automatic texts are in the SMS log', 'text-list'); root.append(P.panel);
  if (!d.rows.length) P.body.append(note('Nobody has written a text here yet.', 'info'));
  else foldRows(P.body, tableFrom(d.rows, [{ label: 'When', key: 'at', render: (t) => `<a class="lnk" href="${href('send-text', t.id)}">${esc(when(t.at))}</a>` }, { label: 'Text', key: 'words', render: (t) => `<span class="tx-cut">${esc(t.words)}</span>` }, { label: 'To', key: 'people', render: (t) => `${countOf(t.people, 'driver')}<div class="dim" data-fx="keep">${esc(toWords(t))}</div>` }, { label: 'Written by', key: 'by', render: (t) => `${esc(t.by)}${t.approved_by ? `<div class="dim" data-fx="keep">agreed by ${esc(t.approved_by)}</div>` : ''}` }, { label: 'What became of it', key: 'sent', render: (t) => esc(became(t)) }], { cards: true, cardLead: 'at' }), { shown: 12, total: d.rows.length, noun: 'text', key: 'texts' });
  P.body.append(el('p', 'cap', `<a class="lnk" href="${href('messages', 'person')}">Every text, driver by driver, in the SMS log</a>`));
  pageFoot({ basis: 'A text is put into the same outbox as the automatic ones and sent from there every five minutes, never between 22:00 and 07:00. “Delivered” is what the phone company said back.' }, root);
  return null;
}

/* Yes, or stop. Nobody says yes to a text of their own (the server refuses). */
function steps(t, redraw) {
  const host = el('div'); const row = el('div', 'depactions'); host.append(row); const under = el('div', 'g-under'); host.append(under); const mine = defaultRecorder() && String(t.by).toLowerCase() === String(defaultRecorder()).toLowerCase(); const waits = t.needs_second && !t.approved_at;
  if (waits && !mine) { const y = el('button', 'btn primary', 'Yes, send it'); y.type = 'button'; row.append(y);
    y.onclick = async () => { y.disabled = true; under.innerHTML = ''; const o = await sendCost('/api/texts/approve', { id: t.id, by: defaultRecorder(), dry_run: false }); if (!host.isConnected) return; if (!o.ok) { y.disabled = false; under.append(note(o.error, 'err')); return; } redraw(o.sentence); }; }
  if (waits && mine) row.append(el('span', 'cap', 'You wrote it, so another person has to say yes.'));
  const s = el('button', 'btn', 'Stop it'); s.type = 'button'; row.append(s); s.onclick = () => { under.innerHTML = ''; reasonForm(under, { title: 'Stop this text', save: 'Stop it', danger: true, send: (x) => sendCost('/api/texts/stop', { ...x, id: t.id }), done: (o) => redraw(o.sentence), cancel: () => { under.innerHTML = ''; } }); };
  return host;
}

/* ── writing ────────────────────────────────────────────────────────────── */
function write(root, d, redraw) {
  const P = panel('Write a text', null, 'text-write'); root.append(P.panel); const f = el('div', 'depform g-form'); P.body.append(f); const A = asked(); const from = A.get('to') || (A.get('person') ? 'one' : null);
  if (!defaultRecorder()) f.append(mustRead('You can write and check a text. To send it, sign in first: it goes to private phones in the company’s name.', 'cap'));
  const part = el('div', 'depform g-form'); let get = () => ({ miss: ['Say who it is for.'] });
  const to = choice(f, 'Who is it for', [{ code: 'one', label: 'One driver' }, { code: 'list', label: 'A list I pick' }, { code: 'fleet', label: fleetList().length > 1 ? 'Everybody in a fleet' : 'Everybody working' }, { code: 'planned', label: 'Everybody planned on a day' }], { key: 'to', value: from, onPick: (v) => show(v) }); f.append(part);
  const show = (v) => { part.innerHTML = '';
    if (v === 'one') { const s = personField(part, 'Driver', { key: 'driver' }); s.fill(A.get('person')); get = () => ({ miss: s.value ? [] : ['Choose the driver.'], body: { person_id: s.value } }); }
    else if (v === 'list') { const L = picker(part); get = () => ({ miss: L.size ? [] : ['Choose at least one driver.'], body: { people: [...L] } }); }
    else if (v === 'fleet') { const many = fleetList().length > 1; const s = many ? choice(part, 'Which fleet', [{ code: 'all', label: allFleetsLabel() }, ...fleetList().map((x) => ({ code: x.id, label: x.name }))], { key: 'fleet' }) : null; get = () => ({ miss: s && !s.value ? ['Choose the fleet.'] : [], fleet: s && s.value !== 'all' ? s.value : null, body: {} }); }
    else if (v === 'planned') { const x = select(part, 'Day', Array.from({ length: 7 }, (_, i) => { const y = addDays(today(), i); return { code: y, label: `${i === 0 ? 'Today, ' : i === 1 ? 'Tomorrow, ' : ''}${dayStr(y)}` }; }), { key: 'day', value: A.get('day') || addDays(today(), 1) }); get = () => ({ miss: x.value ? [] : ['Choose the day.'], body: { day: x.value } }); } };
  if (from) show(from);
  const words = area(f, 'The text', { key: 'words', placeholder: 'The parking at the office is closed today. Use the street behind it.' }); words.rows = 4; const count = el('div', 'depnote'); count.setAttribute('role', 'status'); words.after(count);
  const tell = () => { const n = smsLength(plainLetters(words.value.trim())); count.textContent = !n.chars ? `Up to 160 letters are one text. ${d.max_parts} parts at most.` : `${countOf(n.chars, 'letter')}, ${n.parts === 1 ? 'one text' : `sent and billed as ${n.parts} texts`}. ${n.parts > d.max_parts ? `Too long: ${d.max_parts} parts at most.` : `Room for ${fmt(n.room)} more.`}${n.wide ? ` ${n.odd.length ? `“${n.odd.slice(0, 3).join('” “')}” makes` : 'Letters outside the plain set make'} every part shorter: 70 letters.` : ''}`; }; words.oninput = tell; tell(); whoField(f);
  /* Many drivers at once: who gets it is read before anything else, so a person asks for it. */
  checkLine(f, { self: false, check: 'Check who gets it', save: (o) => (o.needs_second ? 'Send it to a second person' : `Send it to ${countOf(o.gets, 'driver')}`), asks: { same_text: ['Yes, send it once more', { again: true }] }, missing: () => [...get().miss, words.value.trim().length < 3 ? 'Write the text.' : null].filter(Boolean),
    ask: (x) => { const g = get(); return sendCost(`/api/texts/send${g.fleet ? `?fleet=${encodeURIComponent(g.fleet)}` : ''}`, { ...x, to: to.value, words: words.value, ...g.body }); },
    show: (b, o) => { b.append(el('p', 'tx-words', esc(o.words)), mustRead(`<b>${countOf(o.gets, 'driver')}</b> of ${fmt(o.people)} ${o.gets === 1 ? 'gets' : 'get'} it, in ${countOf(o.length.parts, 'part')}: ${countOf(o.parts_in_all, 'text')} on the bill. ${esc(o.when)}`, 'c-says'), mustRead(esc(o.cost.each == null ? o.cost.why : `About ${Math.round(o.cost.each * o.parts_in_all * 100) / 100} in all. ${o.cost.why}`)));
      const left = o.names.filter((p) => p.left_us); if (left.length) b.append(note(`${left.map((p) => p.name).join(', ')} ${left.length === 1 ? 'has' : 'have'} left us.`, 'warn'));
      const fold = (t, rows, cols, open) => { if (!rows.length) return; const x = el('details', 'c-fold'); x.open = open; x.innerHTML = `<summary>${esc(t)}</summary>`; x.append(tableFrom(rows, cols, { compact: true })); b.append(x); };
      fold(`No text for ${countOf(o.no_number.length, 'driver')}`, o.no_number, [{ label: 'Driver', key: 'name', render: (p) => entity('driver', p.person_id, p.name) }, { label: 'Why', key: 'why', render: (p) => esc(p.why) }], true); fold(`Who gets it, ${countOf(o.names.length, 'driver')}`, o.names, [{ label: 'Driver', key: 'name', render: (p) => entity('driver', p.person_id, p.name) }], o.names.length < 7);
      if (!o.can_send) b.append(note('Sign in to send it. Your words are not kept until then.', 'warn')); },
    done: (o) => redraw(o.sentence) });
}
/* A list is picked by typing a part of a name; what is picked stays in sight. */
function picker(host) {
  const set = new Set(); const names = new Map(); const w = input(host, 'Find a driver', { type: 'search', key: 'find', placeholder: 'Type a part of the name' }); const got = el('div', 'tx-got'); const list = el('div', 'tx-hits'); w.after(list, got);
  const say = () => { got.innerHTML = ''; got.append(el('p', 'cap', set.size ? `${countOf(set.size, 'driver')} picked. Press a name to take it off.` : 'Nobody is picked yet.')); const r = el('div', 'depchips'); for (const id of set) { const b = el('button', 'depchip on', esc(names.get(id))); b.type = 'button'; b.setAttribute('aria-pressed', 'true'); b.setAttribute('aria-label', `Take ${names.get(id)} off the list`); b.onclick = () => { set.delete(id); say(); find(); }; r.append(b); } got.append(r); };
  const find = async () => { const t = w.value.trim().toLowerCase(); list.innerHTML = ''; if (t.length < 2) return; const all = await peopleList(); if (w.value.trim().toLowerCase() !== t) return; const hits = all.filter((p) => p.name.toLowerCase().includes(t) && !set.has(p.person_id)).slice(0, 12); list.innerHTML = ''; if (!hits.length) { list.append(el('p', 'cap', 'Nobody by that name who is not picked already.')); return; }
    const r = el('div', 'depchips'); for (const p of hits) { const b = el('button', 'depchip', esc(p.name)); b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.onclick = () => { set.add(p.person_id); names.set(p.person_id, p.name); say(); find(); }; r.append(b); } list.append(r); };
  w.addEventListener('input', find); say(); return set;
}

/* ── one text ───────────────────────────────────────────────────────────── */
const OUT = { queued: 'On the way', sent: 'Sent', held: 'Not sent', failed: 'Failed' };
async function one(root, id, said = null) {
  const redraw = (words) => { root.innerHTML = ''; return one(root, id, words); }; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let t;
  try { t = await read(`/api/texts/one?id=${encodeURIComponent(id)}`); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(clean(e), 'err')); return null; }
  if (!root.isConnected) return null; tilesHost.innerHTML = '';
  verdict(vHost, { claim: `Written by ${t.by} on ${dayY(t.at.slice(0, 10))} at ${t.at.slice(11, 16)}. ${became(t)}.` });
  glance(tilesHost, [{ key: 'tx-people', label: 'Drivers it was for', value: fmt(t.people), sub: toWords(t), hero: true }, { key: 'tx-num', label: 'With a number', value: fmt(t.with_number), sub: t.people - t.with_number ? `${fmt(t.people - t.with_number)} without` : 'all of them' }, { key: 'tx-parts', label: 'Parts', value: fmt(t.parts), sub: 'as it is billed' }, { key: 'tx-second', label: 'Second person', ...(t.approved_by ? { value: t.approved_by, sub: when(t.approved_at) } : { na: t.needs_second ? 'not yet' : 'not needed: 20 drivers or fewer' }) }]);
  if (said) { const n = note(said, 'ok'); n.dataset.fx = 'keep'; root.append(n); }
  const P = panel('The text', null, 'text-words'); root.append(P.panel); P.body.append(el('p', 'tx-words', esc(t.words))); if (t.undone_at) P.body.append(note(`Stopped by ${t.undone_by}, ${when(t.undone_at)}: ${t.undone_why}`, 'warn'));
  if (mayText() && !t.undone_at && (t.queued || (t.needs_second && !t.approved_at))) P.body.append(steps(t, redraw));
  const L = panel('Driver by driver', null, 'text-people'); root.append(L.panel);
  foldRows(L.body, tableFrom(t.to, [{ label: 'Driver', key: 'name', render: (p) => entity('driver', p.person_id, p.name) }, { label: 'What became of it', key: 'status', render: (p) => (p.status ? `${esc(p.provider_status === 'Delivered' ? 'Delivered' : OUT[p.status] || p.status)}${p.sent_at ? `, ${esc(when(p.sent_at))}` : ''}${p.why ? `<div class="dim" data-fx="keep">${esc(p.why)}</div>` : ''}` : t.undone_at ? 'Stopped before it went out' : 'Waits for the second person') }], { cards: true, cardLead: 'name' }), { shown: 25, total: t.to.length, noun: 'driver' });
  root.append(el('p', 'cap', `<a class="lnk" href="${href('send-text')}">Write another text</a>`));
  return { title: `Text of ${dayStr(t.at)}` };
}

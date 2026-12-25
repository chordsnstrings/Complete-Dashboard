/* RECORD › WHAT IS MISSING — what still has to be entered, and whose job it is.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 3; mockup new-missing, 2026-12-25. The list is the
   statement's own (api/cost_statement.js): the page cannot say a month is
   finished while the Income Statement says a line is incomplete. A gap closes
   by an entry, or by a named person writing why it does not apply. When
   nothing is left the month can be closed, and then takes no more entries.

   WHERE THIS LEAVES THE MOCKUP. "Send each person their list" would send
   messages; nothing here sends anything, so the list is copied instead. And
   the mockup's lease line is missing: no record says which cars are leased, so
   a lease cannot be expected of any car yet. */
import { el, esc, panel, note, loading, tableFrom, countOf, dayStr, plural, verdict, glance, glanceBand, pageFoot, entity } from './ui.js';
import { href, personAddr } from './data.js';
import { canDo } from './access.js';
import { T } from './terms.js';
import { whoField, input, select, between, today } from './garage_ui.js';
import { read, recorder, asked, aed, monthName, sendCost, mustRead, cap1, whoName, plainDays, shortLabel, reasonForm, mayRecordCost, mayCharge } from './cost_ui.js';

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const say = (n) => WORDS[n] || String(n);
const SETTING = { second_person_above: ['A second person approves a cost above', (v) => aed(v)], proof_years: ['A picture of a bill is kept for', (v) => countOf(v, 'year')], salik_accounts: ['Salik accounts a fleet has', (v) => String(v)] };

/** The page's first sentence, for a month. */
export function missingLine(d) {
  const g = d.gross.length; const o = d.operating.length; const name = d.month_name;
  if (d.closed) return `${name} is closed.`;
  if (g) return `${say(g)} ${plural(g, 'thing stands', 'things stand')} between you and ${name}\u2019s ${T.GROSS_PROFIT}.`;
  if (o) return `${name}\u2019s ${T.GROSS_PROFIT} has everything it needs. ${say(o)} ${plural(o, 'thing is', 'things are')} missing for ${T.OPERATING_PROFIT}.`;
  return d.finished ? `Nothing is missing for ${name}. It can be closed.` : `Nothing is missing for ${name} so far.`;
}
/* Where "Record it" goes, with the form already on the right month. */
export function recordHref(i) {
  if (!i.record || i.by_app) return null;
  if (i.record === 'record-cost') return href('record-cost', null, null, i.kind === 'second_person' ? { month: i.month } : { type: i.category, month: i.month, f: i.fleet_id, plate: i.plates?.length === 1 ? i.plates[0] : null });
  if (i.record === 'salary') return href('salary');
  /* How a car is held, its price, its contract (docs/MASTER-PLAN.md Stage 7).
     One car opens its form; many open the list of the cars still to say. A
     lease payment is recorded on the car's own page, beside its contract. */
  if (i.record === 'record-car') {
    const one = i.plates?.length === 1 ? i.plates[0] : null;
    if (i.why === 'no_rule') return href('record-car', 'settings');
    if (i.why === 'lease_due' && one) return href('vehicle', one);
    return href('record-car', null, null, one ? { plate: one, do: i.why === 'no_contract' ? 'contract' : 'holding' } : {});
  }
  return href(i.record, null, null, { month: i.month, f: i.fleet_id });
}
const setKey = (i) => [i.kind, i.why, i.category, i.fleet_id, i.entry_id, i.statement_id].join('|');

export async function renderMissing(root) {
  root.innerHTML = '';
  const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost);
  const A = asked(); const now = today(); let d;
  try { d = await read(`/api/costs/missing${/^\d{4}-\d{2}-01$/.test(A.get('month') || '') ? `?month=${A.get('month')}` : ''}`); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    tilesHost.innerHTML = ''; band.append(note(`The list could not be read: ${e.message}`, 'err')); return;
  }
  if (!root.isConnected) return;
  const redraw = async (out) => { await renderMissing(root); if (out?.sentence) { const n = note(plainDays(out.sentence), 'ok'); n.dataset.fx = 'keep'; root.querySelector('.panel')?.before(n); n.scrollIntoView({ block: 'center' }); } };
  verdict(vHost, { claim: missingLine(d) });
  tilesHost.innerHTML = '';
  const kinds = (list) => { const k = [...new Set(list.map((i) => shortLabel(i.label || i.line)))]; return k.length > 2 ? `${k[0]} and ${k.length - 1} more kinds` : k.join(' and '); };
  const late = d.oldest_due && d.oldest_due < now ? between(d.oldest_due, now) : 0; const oldest = d.oldest_due ? [...d.gross, ...d.operating].filter((i) => i.due === d.oldest_due) : [];
  glance(tilesHost, [
    { key: 'mi-gross', label: `Missing for ${T.GROSS_PROFIT}`, value: d.gross.length, sub: kinds(d.gross) || 'everything is in' },
    { key: 'mi-op', label: `Missing for ${T.OPERATING_PROFIT}`, value: d.operating.length ? `${d.operating.length} more` : 0, sub: kinds(d.operating) || 'everything is in' },
    { key: 'mi-old', label: 'Oldest gap', value: late ? countOf(late, 'day') : d.oldest_due ? 'none is late' : 'none', sub: late ? `late: ${kinds(oldest)}` : d.oldest_due ? `the first is due ${dayStr(d.oldest_due)}` : null },
  ]);

  const bar = el('div', 'depform g-form'); const mp = select(bar, 'Month', d.months.map((m) => ({ code: m.month, label: `${m.name}${m.closed ? ', closed' : ''}` })), { value: d.month, key: 'month' });
  mp.onchange = () => { location.hash = href('missing', null, null, { month: mp.value }); };

  const aside = (host, i, cancel) => {
    const one = i.kind === 'cars' && i.plates?.length > 1;
    const R = reasonForm(host, { title: `${i.label} for ${d.month_name}${i.fleet_name ? `, ${i.fleet_name}` : ''} does not apply`, label: 'Why it does not apply', hint: 'It then stops counting as missing. The reason is kept with your name.', save: 'Set it aside', done: redraw, cancel,
      send: (x) => sendCost('/api/costs/set-aside', { ...x, category: i.category, month: i.month, fleet_id: i.fleet_id, plate: which?.value || (i.plates?.length === 1 ? i.plates[0] : null) }) });
    let which = null;
    if (one) { which = select(R.who, 'For', [{ code: '', label: `All ${i.plates.length} cars without it` }, ...i.plates.map((p) => ({ code: p, label: p }))], { key: 'aside-plate' }); }
    whoField(R.who);
  };
  const table = (rows) => {
    const t = tableFrom(rows, [
      { label: 'What is missing', key: 'text', render: (i) => `<b>${esc(shortLabel(i.label))}${i.fleet_name ? `, ${esc(i.fleet_name)}` : ''}</b><div class="dim" data-fx="keep">${i.kind === 'none' ? '' : esc(plainDays(cap1(i.text)))}${i.plates?.length ? `. ${i.plates.slice(0, 6).map((p) => entity('vehicle', p, p)).join(', ')}${i.plates.length > 6 ? ` and ${i.plates.length - 6} more` : ''}` : ''}</div>` },
      { label: 'How much is in', key: 'have', render: (i) => esc(i.have) },
      { label: 'Whose job', key: 'owner', render: (i) => esc(i.owner) },
      { label: 'Due', key: 'due', render: (i) => (i.kind === 'not_finished' && !d.finished ? 'when the days are over' : !i.due ? '<span class="g-none">when PowerDrive sends it</span>' : `<span class="g-nw">${esc(dayStr(i.due))}</span>${i.due < now ? `<div class="g-bad">${esc(countOf(between(i.due, now), 'day'))} late</div>` : ''}`) },
      { label: 'Action', render: (i) => { const to = recordHref(i); const k = esc(setKey(i));
        return `<div class="g-acts">${to ? `<a class="btn g-act primary" href="${esc(to)}">${['second_person', 'statement_second'].includes(i.kind) ? 'Approve it' : 'Record it'}</a>` : `<span class="g-none">${i.by_app ? 'the app tries again by itself' : 'nothing to do yet'}</span>`}${i.may_set_aside && mayRecordCost() ? `<button type="button" class="btn g-act" data-set="${k}">Set aside</button>` : ''}</div>`; } },
    ], { cards: true, cardLead: 'text' });
    t.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-set]'); if (!b) return; const i = rows.find((x) => setKey(x) === b.dataset.set); const tr = b.closest('tr'); const was = tr.nextElementSibling?.classList.contains('g-formrow');
      t.querySelectorAll('.g-formrow').forEach((x) => x.remove()); if (was || !i) return;
      const fr = el('tr', 'g-formrow'); const td = el('td'); td.colSpan = tr.children.length; fr.append(td); tr.after(fr); aside(td, i, () => fr.remove()); td.querySelector('input,button')?.focus({ preventScroll: true });
    });
    return t;
  };
  const p1 = panel(`Before ${T.GROSS_PROFIT} can be shown`, null, 'missing-gross'); p1.body.append(bar); root.append(p1.panel);
  if (d.gross.length) p1.body.append(table(d.gross)); else p1.body.append(note('Nothing is missing.', 'ok'));
  const p2 = panel(`Before ${T.OPERATING_PROFIT} can be shown`, `${T.OPERATING_PROFIT} is shown only once the month is closed: until then a bill can still arrive.`, 'missing-operating'); root.append(p2.panel);
  if (d.operating.length) p2.body.append(table(d.operating)); else p2.body.append(note('Nothing is missing.', 'ok'));
  if (d.gross.length + d.operating.length) {
    const b = el('button', 'btn g-add', 'Copy the list, by person'); b.type = 'button'; const says = el('div', 'depnote'); says.setAttribute('role', 'status');
    b.onclick = async () => {
      const by = new Map(); for (const i of [...d.gross, ...d.operating]) by.set(i.owner, [...(by.get(i.owner) || []), i]);
      const words = [`What is missing for ${d.month_name}`, ...[...by].flatMap(([o, list]) => ['', `${o}:`, ...list.map((i) => `- ${i.text}${i.due ? `. Due ${dayStr(i.due)}` : ''}`)])].join('\n');
      try { await navigator.clipboard.writeText(words); says.textContent = 'Copied. Nothing was sent to anybody.'; } catch { says.textContent = 'This browser did not allow copying.'; }
    };
    p2.body.append(b, says);
  }

  if (d.to_decide.length) {
    const p = panel('Does the driver pay?', 'The company pays it until a named person decides.', 'missing-decide'); root.append(p.panel);
    const t = tableFrom(d.to_decide, [
      { label: 'Driver', key: 'name', render: (s) => `<b>${entity('driver', s.person_id ? personAddr(s.person_id) : null, s.name || 'not shown to your role')}</b><div class="dim" data-fx="keep">${esc([s.label, s.plate, `bill of ${dayStr(s.bill_date)}`, s.reason].filter(Boolean).join(' · '))}</div>` },
      { label: 'Driver\u2019s part', key: 'amount', num: true, render: (s) => esc(aed(s.amount)) }, { label: 'Entered by', key: 'entered_by', render: (s) => esc(whoName(s.entered_by)) },
      { label: 'Action', render: (s) => (mayCharge() ? `<div class="g-acts"><button type="button" class="btn g-act" data-d="charge" data-id="${s.id}">The driver pays</button><button type="button" class="btn g-act" data-d="company" data-id="${s.id}">The company pays</button></div>` : '<span class="g-none">view only</span>') },
    ], { cards: true, cardLead: 'name' });
    t.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-d]'); if (!b) return; const s = d.to_decide.find((x) => String(x.id) === b.dataset.id); t.querySelectorAll('.g-formrow').forEach((x) => x.remove());
      const tr = b.closest('tr'); const fr = el('tr', 'g-formrow'); const td = el('td'); td.colSpan = tr.children.length; fr.append(td); tr.after(fr); const charge = b.dataset.d === 'charge';
      const R = reasonForm(td, { title: charge ? `${s.name} pays ${aed(s.amount)}` : `The company pays the ${aed(s.amount)}`, hint: charge ? 'One line is written on the driver\u2019s account, linked to this cost.' : 'Nothing is written on the driver\u2019s account.', save: charge ? 'Charge the driver' : 'The company pays', done: redraw, cancel: () => fr.remove(), send: (x) => sendCost('/api/costs/decide', { ...x, share_id: s.id, decision: b.dataset.d }) });
      whoField(R.who); td.querySelector('input,button')?.focus({ preventScroll: true });
    });
    p.body.append(t);
  }

  const p3 = panel('Set aside, with a reason', null, 'missing-aside'); root.append(p3.panel);
  const under = el('div', 'g-under');
  if (!d.set_aside.length) p3.body.append(note('Nothing is set aside for this month.'));
  else {
    const ul = el('ul', 'c-checks'); const label = (a) => [...d.gross, ...d.operating].find((i) => i.category === a.category)?.label || a.label || a.category;
    ul.innerHTML = d.set_aside.map((a) => `<li data-fx="keep"><b>${esc(label(a))}${a.plate ? `, ${esc(a.plate)}` : ''}${a.fleet_name ? `, ${esc(a.fleet_name)}` : ''}</b>: \u201c${esc(a.why)}\u201d, ${esc(whoName(a.by))} on ${esc(dayStr(a.on))}${mayRecordCost() && !d.closed ? ` <button type="button" class="btn g-act" data-undo="${a.id}">Put it back</button>` : ''}</li>`).join('');
    ul.onclick = (ev) => { const b = ev.target.closest('button[data-undo]'); if (!b) return; under.innerHTML = ''; const R = reasonForm(under, { title: 'Put it back on the list', save: 'Put it back', done: redraw, cancel: () => { under.innerHTML = ''; }, send: (x) => sendCost('/api/costs/set-aside', { ...x, undo: b.dataset.undo }) }); whoField(R.who); };
    p3.body.append(ul, under);
  }

  const p4 = panel(`Close ${d.month_name}`, null, 'missing-close'); root.append(p4.panel);
  p4.body.append(mustRead('A closed month takes no more entries: no cost, hand-in, pay, hotel payment or garage line. A platform can still correct its own figures.'));
  p4.body.append(note(d.closed ? `${d.month_name} is closed: ${whoName(d.closed.by)} closed it on ${dayStr(d.closed.on)}.` : d.close_why, d.closed || d.can_close ? 'ok' : undefined));
  const shutHost = el('div', 'g-under');
  if (d.can_close && canDo('period.close')) {
    const b = el('button', 'btn primary g-add', esc(`Close ${d.month_name}`)); b.type = 'button';
    b.onclick = () => { shutHost.innerHTML = ''; const f = el('div', 'depform g-form'); shutHost.append(f); f.append(el('p', 'g-formhead', esc(`Close ${d.month_name}? ${d.set_aside.length ? `${countOf(d.set_aside.length, 'thing')} ${plural(d.set_aside.length, 'was', 'were')} set aside with a reason.` : 'Nothing was set aside.'}`))); whoField(f);
      const says = el('div', 'depverdict'); const go = el('button', 'btn primary', 'Yes, close it'); go.type = 'button'; const row = el('div', 'depactions'); row.append(go); f.append(says, row);
      go.onclick = async () => { says.innerHTML = ''; if (!recorder()) { says.append(note('Say who is closing it.', 'warn')); return; } go.disabled = true; const o = await sendCost('/api/costs/month/close', { month: d.month, by: recorder(), dry_run: false }); if (!f.isConnected) return; go.disabled = false; if (!o.ok) { says.append(note(plainDays(o.error), 'err')); return; } redraw(o); }; };
    p4.body.append(b);
  }
  if (d.closed && canDo('period.reopen')) {
    const b = el('button', 'btn g-add', esc(`Reopen ${d.month_name}`)); b.type = 'button';
    b.onclick = () => { shutHost.innerHTML = ''; const R = reasonForm(shutHost, { title: `Reopen ${d.month_name}`, save: 'Reopen it', done: redraw, cancel: () => { shutHost.innerHTML = ''; }, send: (x) => sendCost('/api/costs/month/reopen', { ...x, month: d.month }) }); whoField(R.who); };
    p4.body.append(b);
  }
  p4.body.append(shutHost);
  if (d.history.length) { const ul = el('ul', 'c-checks'); ul.innerHTML = d.history.map((h) => `<li data-fx="keep">${h.action === 'closed' ? 'Closed' : 'Reopened'} by ${esc(whoName(h.by))} on ${esc(dayStr(h.at.slice(0, 10)))} at ${esc(h.at.slice(11))}${h.why ? `: ${esc(h.why)}` : ''}${h.set_aside ? `, with ${esc(countOf(h.set_aside, 'thing'))} set aside` : ''}</li>`).join(''); p4.body.append(ul); }

  const p5 = panel('The figures these rules use', 'A change is dated, and the old figure is kept.', 'missing-settings'); root.append(p5.panel);
  const sHost = el('div', 'g-under');
  p5.body.append(tableFrom(d.settings.filter((s) => SETTING[s.key]), [
    { label: 'Rule', key: 'key', render: (s) => `${esc(SETTING[s.key][0])}${s.fleet_id ? ` (${esc(d.fleets.find((f) => f.id === s.fleet_id)?.name || s.fleet_id)})` : ''}` }, { label: 'Now', key: 'value', num: true, render: (s) => esc(SETTING[s.key][1](s.value)) },
    { label: 'Set', key: 'since', render: (s) => `${esc(s.set_by === 'starting value' ? 'a starting value, not yet confirmed' : `by ${whoName(s.set_by)}`)}<div class="dim" data-fx="keep">since ${esc(dayStr(s.since))}</div>` },
    { label: 'Action', render: (s) => (canDo('cost.policy') ? `<button type="button" class="btn g-act" data-key="${s.key}">Change</button>` : '<span class="g-none">the Owner changes it</span>') },
  ], { cards: true, cardLead: 'key' }), sHost);
  p5.body.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-key]'); if (!b) return; sHost.innerHTML = ''; const k = b.dataset.key;
    let v; let w; const R = reasonForm(sHost, { title: SETTING[k][0], label: 'Why it changes', save: 'Change it from today', done: redraw, cancel: () => { sHost.innerHTML = ''; }, send: (x) => sendCost('/api/costs/setting', { ...x, key: k, value: v.value.trim(), fleet_id: w?.value || null }) });
    v = input(R.who, 'The new figure', { mode: 'decimal', key: 'value' }); if (k === 'salik_accounts') w = select(R.who, 'For', [{ code: '', label: 'Every fleet' }, ...d.fleets.map((f) => ({ code: f.id, label: f.name }))], { key: 'setting-fleet' }); whoField(R.who); sHost.scrollIntoView({ block: 'center' }); });
  pageFoot({ basis: 'The list is the Income Statement\u2019s own: a line that is incomplete there has its reason here. Whose job it is and the day it is due are starting values.',
    colophon: [d.month_name, `${countOf(d.gross.length + d.operating.length, 'thing')} missing`, 'Dubai time'] }, root);
}

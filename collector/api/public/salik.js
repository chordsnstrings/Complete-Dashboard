/* FINANCE › SALIK — what the tolls cost, what the platforms paid back, what
   drivers owe and what stays with the company, to the fils.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 4.3 and 4.4; mockup new-salik. Every crossing of
   the loaded statements is matched to the driver who had the car at that minute
   (src/toll_match.js); what is not certain goes to `#salik/doubtful`, where a
   named person decides. `#salik/<person>` lists one driver's crossings.

     cost - refunded = charged to drivers + left with the company

   A month whose statement is not in full shows no split at all: part of a
   month's crossings beside the whole month's refunds would name a wrong debt. */
import { el, esc, panel, note, tableFrom, statement, glance, pageFoot, countOf, fmt, entity } from './ui.js';
import { href } from './data.js';
import { T } from './terms.js';
import { whoField, input, choice } from './garage_ui.js';
import { aed, read, sendCost, checkLine, personField, mayCharge, whoName, spanWords, mustRead, plainDays } from './cost_ui.js';
import { again, askedMonth, begin, closedPage, dayOf, lead, monthPick, near, none } from './pay_ui.js';

const at2 = (t) => `<span class="g-nw">${esc(dayOf(t))}, ${esc(String(t).slice(11, 16))}</span>`;
export async function renderSalik(root, param = null) {
  if (param === 'doubtful') return renderDoubtful(root);
  if (param) return renderOne(root, param);
  const m = askedMonth(); const g = await begin(root, `/api/salik${m ? `?month=${m}` : ''}`, 'Salik'); if (!g) return;
  const { vHost, tilesHost, d } = g; const by = d.by_driver;
  const load = `<a class="lnk" href="${href('salik-statement')}">Load a Salik statement</a>`;
  lead(vHost, d.complete ? { claim: `${d.month_name} tolls cost ${near(d.cost)}. The platforms refunded ${near(d.refunded)} and drivers owe ${near(d.charged)}.`, sub: d.doubtful.to_decide ? `${countOf(d.doubtful.to_decide, 'crossing')} still ${d.doubtful.to_decide === 1 ? 'needs' : 'need'} somebody to say who drove.` : 'Every crossing has an answer.' }
    : { claim: d.waits_for === 'refunds' ? `${d.month_name} tolls cost ${near(d.cost)}. What the platforms paid back is not all in yet.` : d.crossings ? `Only part of the ${d.month_name} statement is in, so nothing is split between drivers and the company.` : `What Salik cost in ${d.month_name} is not known yet.`, sub: d.absent_reason });
  glance(tilesHost, [
    { key: 'sk-cost', label: 'Tolls on the statement', value: d.cost == null ? null : near(d.cost), na: d.cost == null ? 'no statement is loaded' : null, sub: d.crossings ? countOf(d.crossings, 'crossing') : null },
    { key: 'sk-back', label: 'Refunded by the platforms', value: d.refunded == null ? null : near(d.refunded), na: d.refunded == null ? 'waits for Uber\u2019s report' : null, sub: d.refunded == null ? null : 'paid back by riders, cash and card' },
    { key: 'sk-owe', label: 'Drivers owe', value: d.charged == null ? null : near(d.charged), na: d.charged == null ? (d.waits_for === 'refunds' ? 'waits for Uber\u2019s report' : 'waits for the whole statement') : null, sub: d.charged == null ? null : countOf(d.drivers, 'driver') },
    { key: 'sk-left', label: 'Left with the company', value: d.left == null ? null : near(d.left), na: d.left == null ? (d.waits_for === 'refunds' ? 'waits for Uber\u2019s report' : 'waits for the whole statement') : null, sub: d.left == null ? null : 'each reason below' },
  ]);
  monthPick(root, d, 'salik');
  const s = panel('How the month adds up', null, 'salik-sum'); root.append(s.panel);
  if (d.complete) s.body.append(statement([{ label: 'Tolls on the statements', value: aed(d.cost), note: countOf(d.crossings, 'crossing') }, { label: 'Less refunded by the platforms', value: aed(-d.refunded), note: 'Uber\u2019s from its payments report, trip by trip; Bolt\u2019s and Yango\u2019s as they state it' }, { label: 'Not refunded', value: aed(d.cost - d.refunded), kind: 'total' },
    { label: 'Charged to drivers', value: aed(d.charged), note: `${countOf(d.drivers, 'driver')}. It comes off their pay with the pay run` }, { label: 'Left with the company', value: aed(d.left), note: `After the refunds. Once the pay run is approved, the Income Statement shows ${aed(d.cost - d.charged)} as ${T.SALIK_PAID}, because it counts the refunds in ${T.NET_REVENUE}` },
    ...d.reasons.map((r) => ({ label: r.label, value: aed(r.amount), kind: 'of' })), d.kept_over ? { label: 'Refunded to drivers above their tolls', value: aed(d.kept_over), note: 'Kept for their next month, not lost and not paid out' } : null]));
  else if (d.waits_for === 'refunds') s.body.append(note(plainDays(d.absent_reason), 'warn'), mustRead('The app asks Uber every night for the last 30 days, and every Sunday for older months. Nothing is charged to a driver until it is in.', 'depnote'));
  else s.body.append(note(plainDays(d.absent_reason), 'warn'), mustRead(`${load}. Until the whole month is in, the split waits, because the refunds of a whole month beside a part of its crossings would name a wrong debt.`, 'depnote'));
  const u = panel('Toll refunds in Uber\u2019s report', 'By week, as read trip by trip. A week can reach into the month before or after.', 'salik-uber'); root.append(u.panel);
  if (!d.uber_weeks.length) u.body.append(note(`Uber\u2019s payments report has not been read for a week of ${d.month_name} yet. The app asks every night for the last 30 days, and every Sunday for older months.`));
  else u.body.append(tableFrom(d.uber_weeks, [{ label: 'Week from', key: 'week', render: (x) => esc(dayOf(x.week)) }, { label: 'Read up to', key: 'through', render: (x) => esc(dayOf(x.through)) }, { label: 'Fleet', key: 'fleet_name', render: (x) => esc(x.fleet_name) },
    { label: 'Trips with a refund', key: 'trips', num: true, render: (x) => (x.has_tolls ? fmt(x.trips) : none('not in the report')) }, { label: 'Refunded', key: 'amount', num: true, render: (x) => (x.has_tolls ? aed(x.amount) : none('not in the report')) }],
  { cards: true, cardLead: 'week', foot: { trips: fmt(d.uber_weeks.reduce((a, x) => a + x.trips, 0)), amount: aed(d.uber_weeks.reduce((a, x) => a + (x.amount || 0), 0)) } }));
  if (d.found.length || d.doubtful.crossings) {
    const f = panel('How each crossing found its driver', 'Tried in this order; the first that answers is used.', 'salik-found'); root.append(f.panel);
    const rows = [...d.found, ...(d.doubtful.crossings ? [{ key: 'x', label: 'Not certain, or nobody found', crossings: d.doubtful.crossings, amount: d.doubtful.amount, then: `<a class="btn" href="${href('salik', 'doubtful', null, { month: d.month })}">Decide them</a>` }] : [])];
    f.body.append(tableFrom(rows, [{ label: 'How', key: 'label', render: (x) => esc(x.label) }, { label: 'Crossings', key: 'crossings', num: true, render: (x) => fmt(x.crossings) }, { label: 'Salik paid', key: 'amount', num: true, render: (x) => aed(x.amount) }, { label: 'What happens', key: 'then', render: (x) => (x.key === 'x' ? x.then : esc(x.then)) }],
      { cards: true, cardLead: 'label', foot: { crossings: fmt(rows.reduce((a, x) => a + x.crossings, 0)), amount: aed(rows.reduce((a, x) => a + x.amount, 0)) } }));
    f.body.append(mustRead(`On jobs whose platform states no refund (hotels), the tolls stay with ${d.no_refund_rule === 'company' ? 'the company' : 'the driver'}. That is <a class="lnk" href="${href('pay-rules')}">a pay rule</a>.`, 'depnote'));
  }
  const p = panel('By driver', by ? 'Tolls of his crossings, less what the platforms refunded him' : null, 'salik-drivers'); root.append(p.panel);
  if (!by) p.body.append(mustRead(esc(d.by_driver_why), 'depnote'), mustRead(esc(d.opens_when), 'depnote'));
  else if (!d.complete) p.body.append(note(d.waits_for === 'refunds' ? 'Shown once Uber\u2019s report of the whole month is in.' : 'Shown once the statement covers the whole month.'));
  else p.body.append(tableFrom(by, [
    { label: 'Driver', key: 'name', render: (x) => `${entity('driver', x.ext_id, x.name)}${x.plan === 'company' ? '' : `<div class="dim" data-fx="keep">${esc(x.plan_label)}: ${x.plan === 'investor' ? 'owes his own tolls, not collected by the app yet' : 'not charged'}</div>`}` },
    { label: 'Crossings', key: 'crossings', num: true, render: (x) => `<a class="lnk" href="${esc(href('salik', String(x.person_id), null, { month: d.month }))}">${fmt(x.crossings)}</a>${x.waiting ? `<div class="dim" data-fx="keep">${fmt(x.waiting)} more may be his</div>` : ''}` },
    { label: 'Salik paid', key: 'cost', num: true, render: (x) => aed(x.cost) }, { label: 'Refunded', key: 'refund', num: true, render: (x) => `${aed(x.refund)}${x.kept_before ? `<div class="dim" data-fx="keep">and ${esc(aed(x.kept_before))} kept from before</div>` : ''}` },
    { label: 'He owes', key: 'pays', num: true, render: (x) => (x.pays ? aed(x.pays) : none(x.plan === 'company' ? 'nothing' : x.plan === 'investor' ? 'not collected yet' : 'not charged')) }, { label: 'Refund kept for next month', key: 'kept_over', num: true, render: (x) => (x.kept_over ? aed(x.kept_over) : none('none')) }],
  { cards: true, cardLead: 'name', sortable: true, sortId: 'salik', defaultSort: { key: 'pays', dir: 'desc' }, foot: { crossings: fmt(by.reduce((a, x) => a + x.crossings, 0)), cost: aed(by.reduce((a, x) => a + x.cost, 0)), refund: aed(by.reduce((a, x) => a + x.refund, 0)), pays: aed(by.reduce((a, x) => a + x.pays, 0)), kept_over: aed(by.reduce((a, x) => a + x.kept_over, 0)) } }));
  const st = panel('Statements loaded', null, 'salik-files'); root.append(st.panel);
  if (d.statements.length) st.body.append(tableFrom(d.statements, [{ label: 'File', key: 'file_name', render: (x) => esc(x.file_name) }, { label: 'Fleet', key: 'fleet_name', render: (x) => esc(x.fleet_name) }, { label: 'Days it covers', key: 'from', render: (x) => esc(spanWords(x.from, x.to)) }, { label: 'Total printed on it', key: 'total', num: true, render: (x) => aed(x.total) }, { label: 'Where it stands', key: 'status', render: (x) => esc(x.status === 'ok' ? 'Counts' : 'Waits for a second person') }], { cards: true, cardLead: 'file_name' }));
  else st.body.append(note(`No statement for ${d.month_name} is loaded.`));
  st.body.append(el('p', 'cap', load));
  pageFoot({ basis: 'A crossing belongs to the driver who had the car at that minute: a booking running, or his bookings before and after it. Never to a driver by a guess.', colophon: [d.month_name, 'Dubai time'] }, root);
}

/* ── one driver's crossings ─────────────────────────────────────────────── */
async function renderOne(root, param) {
  const m = askedMonth(); const g = await begin(root, `/api/salik/crossings?person=${encodeURIComponent(String(param).replace(/^p/, ''))}${m ? `&month=${m}` : ''}`, 'His crossings'); if (!g) return;
  const { vHost, tilesHost, d } = g;
  if (d.shown === false) { await closedPage(root, g, d, { title: 'Salik of one driver', shows: ['Each crossing that is his, with the car, the gate and how we know'] }); return; }
  /* What it comes to for him: his own row of the month's split, the one the
     Salik page prints. "Before what the platforms refunded him" was all this
     page said, and the refund and the debt were on another page. */
  let row = null, split = null;
  try { split = await read(`/api/salik?month=${d.month}`); row = split.complete ? (split.by_driver || []).find((x) => Number(x.person_id) === Number(d.person_id)) || null : null; } catch (e) { if (e?.name === 'WithheldError') throw e; }
  if (!root.isConnected) return;
  const owes = !row ? null : row.plan === 'investor' ? `He is an investor and pays his own tolls: ${aed(row.cost)}, less ${aed(row.refund)} the platforms refunded. The app does not collect this from him yet.` : row.plan !== 'company' ? `He is on the ${row.plan_label.replace(/^[A-Z]/, (c) => c.toLowerCase())}, so nothing is charged to him.` : row.pays ? `The platforms refunded ${aed(row.refund)}, so he owes ${aed(row.pays)}.`
    : `The platforms refunded ${aed(row.refund)}, so he owes nothing.${row.kept_over ? ` ${aed(row.kept_over)} is kept for his next month.` : ''}`;
  lead(vHost, { claim: d.rows.length ? `${d.name} crossed ${countOf(d.rows.length, 'toll gate')} in ${d.month_name}: ${aed(d.total)}.` : split?.crossings ? `No crossing in ${d.month_name} is ${d.name}\u2019s.` : `What ${d.name} crossed in ${d.month_name} is not known yet.`,
    sub: owes || (split && !split.complete ? (split.waits_for === 'refunds' ? `What he owes is not worked out. ${plainDays(split.absent_reason)}` : 'What he owes is not worked out: the statement of the whole month is not in.') : null) }); tilesHost.remove();
  monthPick(root, { ...d, months: split?.months }, 'salik', String(d.person_id));
  const p = panel('Each crossing', null, 'salik-crossings'); root.append(p.panel);
  if (!d.rows.length) p.body.append(note(!split ? 'None is on record as his.' : !split.crossings ? `No Salik statement for ${d.month_name} is loaded, so his crossings are not known.` : split.complete || split.waits_for === 'refunds' ? 'The statements of the whole month are in, and none of their crossings is his.' : 'Only part of the month is loaded, and none of the crossings on it is his.'));
  else p.body.append(tableFrom(d.rows, [{ label: 'When', key: 'at', render: (x) => at2(x.at) }, { label: 'Gate', key: 'gate', render: (x) => esc(x.gate || '\u2014') }, { label: 'Car', key: 'plate', render: (x) => entity('vehicle', x.plate, x.plate) }, { label: 'Toll', key: 'amount', num: true, render: (x) => aed(x.amount) },
    { label: 'How we know', key: 'how', render: (x) => `<span class="seg-why" data-fx="keep">${esc(x.decided_by ? `${whoName(x.decided_by)} decided: ${x.decided_why}` : x.how)}</span>${x.no_refund ? '<div class="dim" data-fx="keep">This job states no refund</div>' : ''}` }], { cards: true, cardLead: 'at', sortable: true, sortId: 'salik-one', foot: { amount: aed(d.total) } }));
  root.append(mustRead(`<a class="lnk" href="${href('driver-pay', String(d.person_id), null, { month: d.month })}">His pay for the month</a> · <a class="lnk" href="${href('salik', null, null, { month: d.month })}">Every driver</a>`));
  pageFoot({ colophon: [d.month_name, 'Dubai time'] }, root);
  return { title: d.name };
}

/* ── the ones a person decides ──────────────────────────────────────────── */
async function renderDoubtful(root) {
  const m = askedMonth(); const g = await begin(root, `/api/salik/doubtful${m ? `?month=${m}` : ''}`, 'The crossings to decide'); if (!g) return;
  const { vHost, tilesHost, d } = g; const c = d.counts; const redraw = again(() => renderDoubtful(root), root);
  lead(vHost, { claim: c.ask ? `${countOf(c.ask, 'crossing')} of ${d.month_name} ${c.ask === 1 ? 'needs' : 'need'} somebody to say who drove: ${aed(c.ask_amount)}.` : c.all ? `No crossing of ${d.month_name} waits for a decision.` : `No Salik statement for ${d.month_name} is loaded.`, sub: c.ask ? 'Until somebody decides, they stay with the company, and a driver they may belong to waits in the pay run.' : c.all ? null : 'Who drove is asked once it is in.' });
  /* No statement: three noughts would say that nothing is doubtful. */
  if (!c.all) tilesHost.remove(); else glance(tilesHost, [{ key: 'sd-ask', label: 'A driver is likely, not certain', value: c.ask, sub: aed(c.ask_amount) }, { key: 'sd-none', label: 'Nobody found', value: c.nobody + c.not_looked, sub: 'stays with the company' }, { key: 'sd-done', label: 'Decided by a person', value: c.decided, sub: `of ${countOf(c.all, 'crossing')}` }]);
  monthPick(root, { ...d, months: monthsBack(d.today) }, 'salik', 'doubtful');
  if (d.rows.length) {
    const p = panel('Choose the crossings, then say whose they are', null, 'salik-decide'); root.append(p.panel);
    const on = new Set(); const t = tableFrom(d.rows, [
      { label: 'Choose', render: (x) => `<label class="pay-tick"><input type="checkbox" data-id="${x.id}" aria-label="Choose the crossing of ${esc(x.plate || '')} at ${esc(String(x.at).slice(11))} on ${esc(dayOf(x.at))}"></label>` },
      { label: 'When', key: 'at', render: (x) => at2(x.at) }, { label: 'Car', key: 'plate', render: (x) => (x.plate ? entity('vehicle', x.plate, x.plate) : none('no plate on the line')) }, { label: 'Toll', key: 'amount', num: true, render: (x) => aed(x.amount) },
      { label: 'Who it may be', key: 'who', render: (x) => (x.candidates.length ? x.candidates.map((k) => `<b>${esc(k.name)}</b>`).join(' or ') : none('nobody found')) }, { label: 'What we know', key: 'how', render: (x) => `<span class="seg-why" data-fx="keep">${esc(x.how || '')}</span>` }], { cards: true, cardLead: 'at', sortable: true, sortId: 'salik-doubt' });
    p.body.append(t);
    const f = el('div', 'depform g-form'); const says = el('p', 'g-formhead');
    if (mayCharge()) {
      p.body.append(f); f.append(says); const row = el('div', 'depactions'); const all = el('button', 'btn', 'Choose all'); all.type = 'button'; const nil = el('button', 'btn', 'Choose none'); nil.type = 'button'; row.append(all, nil); f.append(row);
      const bearer = choice(f, 'Whose are they', [{ code: 'driver', label: 'A driver\u2019s' }, { code: 'company', label: 'The company\u2019s' }], { key: 'bearer', onPick: (v) => { who.closest('.depfield').hidden = v !== 'driver'; } });
      const who = personField(f, 'Which driver', { key: 'person' }); who.fill(); who.closest('.depfield').hidden = true; const why = input(f, 'How you know', { key: 'why', hint: 'He can be shown this. A handover paper, a call, the camera.' }); whoField(f);
      const sum = () => { const r = d.rows.filter((x) => on.has(x.id)); says.textContent = r.length ? `${countOf(r.length, 'crossing')} chosen, ${aed(r.reduce((a, x) => a + x.amount, 0))}.` : 'Nothing is chosen yet.';
        const one = [...new Set(r.flatMap((x) => x.candidates.map((k) => k.person_id)))]; if (r.length && one.length === 1 && !who.value) who.value = String(one[0]); f.dispatchEvent(new Event('input')); };
      const line = checkLine(f, { check: 'See what it will do', save: 'Save the decision', missing: () => [on.size ? null : 'Choose at least one crossing.', bearer.value ? (bearer.value === 'driver' && !who.value ? 'Choose the driver.' : null) : 'Say whose they are.', why.value.trim().length < 3 ? 'Say how you know, in a few words.' : null].filter(Boolean),
        ask: (x) => sendCost('/api/salik/decide', { ...x, ids: [...on], bearer: bearer.value, person_id: bearer.value === 'driver' ? Number(who.value) : null, why: why.value.trim() }), show: (box, o) => box.append(note(plainDays(o.sentence))), done: redraw });
      const boxes = () => [...t.querySelectorAll('input[data-id]')]; t.addEventListener('change', (e) => { const b = e.target.closest('input[data-id]'); if (!b) return; if (b.checked) on.add(Number(b.dataset.id)); else on.delete(Number(b.dataset.id)); sum(); });
      all.onclick = () => { for (const r of d.rows) on.add(r.id); for (const b of boxes()) b.checked = true; sum(); }; nil.onclick = () => { on.clear(); for (const b of boxes()) b.checked = false; sum(); }; sum(); line.clear();
    } else p.body.append(note('You can read these. Deciding one needs another permission.'));
  }
  if (c.decided) { let z = null; try { z = await read(`/api/salik/doubtful?decided=1&month=${d.month}`); } catch (e) { if (e?.name === 'WithheldError') throw e; root.append(note(`The decided ones could not be read: ${e.message}`, 'warn')); }
    if (!root.isConnected) return; if (z) { const q = panel('Decided by a person', 'A decision is changed by deciding again. The last one counts, and every one is kept.', 'salik-decided'); root.append(q.panel);
      q.body.append(tableFrom(z.rows, [{ label: 'When', key: 'at', render: (x) => at2(x.at) }, { label: 'Car', key: 'plate', render: (x) => entity('vehicle', x.plate, x.plate) }, { label: 'Toll', key: 'amount', num: true, render: (x) => aed(x.amount) }, { label: 'Whose', key: 'name', render: (x) => esc(x.decided_bearer === 'driver' ? x.name : 'The company\u2019s') }, { label: 'Who decided', key: 'decided_by', render: (x) => `${esc(whoName(x.decided_by))}<div class="dim" data-fx="keep">${esc(x.decided_why)}</div>` }], { cards: true, cardLead: 'at', sortable: true, sortId: 'salik-done' })); } }
  root.append(mustRead(`<a class="lnk" href="${href('salik', null, null, { month: d.month })}">Salik for ${esc(d.month_name)}</a>`));
  pageFoot({ basis: 'Deciding charges nobody by itself. A driver\u2019s tolls, less his refunds, come off his pay when a second person approves the pay run.', colophon: [d.month_name, 'Dubai time'] }, root);
}
const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthsBack = (now) => Array.from({ length: 12 }, (_, i) => { const x = new Date(`${now.slice(0, 7)}-01T12:00:00Z`); x.setUTCMonth(x.getUTCMonth() - i); return { month: x.toISOString().slice(0, 10), name: `${NAMES[x.getUTCMonth()]} ${x.getUTCFullYear()}` }; });

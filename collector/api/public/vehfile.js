/* ONE CAR'S WHOLE FILE — the parts of the car page that come from the car file.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; mockup new-car-file, 2026-12-25;
   api/car_statement.js and api/car_routes.js. vehicle.js drew what the platforms
   and the tracker say; nothing on it said what the car cost, how it is held or
   which papers it has. These are those blocks: the statement (Net Revenue to Car
   Profit), how it is held and paid for, its papers, and one history over every
   plate it has worn.

   THE STATEMENT IS THE SERVER'S. No line is worked out here. A line with no
   figure prints its reason, a line that is not whole says what is missing, and
   there is a Car Profit only when every line is there. Until then the page says
   what is known so far and what it still leaves out, under its own name, never
   as a profit. */
import { el, esc, panel, note, tableFrom, foldRows, countOf, statement, fmt } from './ui.js';
import { href, hrefFilter } from './data.js';
import { dubaiDay } from './tz.js';
import { gapBars } from './charts.js';
import { T, DEF } from './terms.js';
import { pictureHref } from './deposit_core.js';
import { canOpenView, unread, hides, NOT_SHOWN } from './access.js';
import { read } from './garage_ui.js';
import { aed, cap1, dayY, dueHtml, PAPER, plainDays, mustRead, whoName, lineOf, low, carStatement, openUnder, holdingForm, contractForm, paperForm, exceptionForm, plateForm, endForm, payForm, undoForm, mayHold, mayPaper, mayHandover, mayExcept, today } from './car_ui.js';

const row = (label, value, note0 = '') => ({ label, value, note: note0 });
/* What riders were charged, down to Net Revenue: the same split of the same
   money as the Income Statement, for this car's bookings. Only the lines that
   hold something are printed; Net Revenue is always the last of them. */
/* An investor driver's own rides are left out of every line here, Net Revenue
   too (api/car_statement.js). They were printed as a line taken off, and the same
   amount came back on the next one as "Rounding and corrections" (2026-12-28). */
const investors = (st) => (st.kept_by_investors ? `. ${aed(st.kept_by_investors)} more on this car is an investor driver\u2019s own` : '');
export function revenueLines(st) {
  const r = st?.revenue; const net = lineOf(st, 'net'); if (!r || net?.value == null) return [];
  const some = [[T.TIPS, r.tips], [T.TOLLS, r.tolls], [T.REFUNDS, r.refunds]].filter(([, v]) => v != null && Math.abs(v) >= 0.005);
  const sum = Math.round((r.gross + r.fee + r.vat + (r.tips || 0) + (r.tolls || 0) + (r.refunds || 0) - net.value) * 100) / 100;
  return [row(T.GROSS_REVENUE, aed(r.gross), `what riders and hotels were charged, ${countOf(st.bookings, 'booking')}${investors(st)}`),
    ...(Math.abs(r.fee) >= 0.005 ? [row(T.PLATFORM_COMMISSION, aed(r.fee))] : [row(T.PLATFORM_COMMISSION, aed(0), 'no platform kept a commission on these bookings')]),
    ...(Math.abs(r.vat) >= 0.005 ? [row('VAT on the commission', aed(r.vat))] : []), ...some.map(([l, v]) => row(l, aed(v))),
    /* The parts are rounded one by one, so they can be a few fils from the
       figure. Said when it happens, never hidden in a line. */
    ...(Math.abs(sum) >= 0.01 ? [row('Rounding and corrections', aed(-sum))] : [])];
}

/** Net Revenue to Car Profit. `st` is /api/cars/statement. */
export function statementPanel(host, d) {
  const P = panel('What this car made', 'Its own statement for the dates above. A cost is below zero', 'veh-statement'); host.append(P.panel);
  if (d?._err) { P.body.append(note(unread('/api/cars/statement', `The statement could not be read: ${d._err.message}`, 'What this car made is not shown to your role.'), 'warn')); return P; }
  if (!d.car) { P.body.append(note(cap1(plainDays(d.absent_reason || 'there is no statement for these dates')) + '.', 'warn')); return P; }
  /* ITS LINES ARE COSTS, AND NOT EVERYBODY READS COSTS. They arrive empty for
     Operations and the Technician, and the whole page of the car failed on them:
     no garage, no papers, no way to record its new plate (audit C4, 2026-12-28). */
  if (!d.car.lines) { P.body.append(mustRead('What this car costs is not shown to your role, so what it made after its costs is not shown either.', 'c-says')); return P; }
  const st = d.car; const t = carStatement(st); const top = revenueLines(st);
  if (top.length) { const head = statement(top); t.querySelector('tbody').prepend(...head.querySelectorAll('tr')); }
  P.body.append(t); const profit = lineOf(st, 'profit');
  if (profit?.value == null && st.so_far) P.body.append(mustRead(`So far ${esc(aed(st.so_far.value))} is left of its ${T.NET_REVENUE} after ${esc(st.so_far.less.length ? st.so_far.less.map((x) => low(x)).join(', ') : 'no cost at all')}. That is not its profit: ${esc(st.so_far.missing.map((x) => low(x)).join(', '))} ${st.so_far.missing.length === 1 ? 'is' : 'are'} not in it.`, 'c-says'));
  P.body.append(mustRead(`${esc(DEF[T.CAR_PROFIT])}${canOpenView('profit-car') ? ` <a class="lnk" href="${href('profit-car')}">Every car, side by side</a>.` : ''}`, 'cap'));
  return P;
}
/** Gross Revenue by day, the same money as the statement's first line. */
export function revenueByDay(host, d) {
  host.innerHTML = ''; const days = d?.car?.by_day || [];
  if (d?._err || !d?.car) { host.append(note(d?._err ? unread('/api/cars/statement', `The statement could not be read: ${d._err.message}`, 'What this car made is not shown to your role.') : cap1(d?.absent_reason || 'There is no statement for these dates.'), 'warn')); return; }
  if (!days.length) { host.append(note('No booking on this car carries money in these dates.')); return; }
  const by = new Map(days.map((x) => [x.day, x])); const series = []; const now = today();
  for (let t = Date.parse(`${days[0].day}T12:00:00Z`); t <= Date.parse(`${days.at(-1).day}T12:00:00Z`); t += 864e5) { const k = new Date(t).toISOString().slice(0, 10); const x = by.get(k); series.push({ d: k, gross: x?.gross || 0, net: x?.net || 0, none: !x, partial: k === now }); }
  const box = el('div'); host.append(box);
  gapBars(box, series, { x: 'd', y: 'gross', label: T.GROSS_REVENUE, gapKey: 'none', gapLabel: 'no booking with money this day', valueFmt: (v) => aed(v), color: '--mk-fill', onClick: (r) => { location.hash = href('day', r.d); } });
  const best = days.reduce((a, x) => (x.gross > a.gross ? x : a), days[0]); const sum = (f) => days.reduce((a, x) => a + Math.round(f(x) * 100), 0) / 100;
  host.append(el('p', 'cap', `${esc(aed(sum((x) => x.gross)))} ${T.GROSS_REVENUE} and ${esc(aed(sum((x) => x.net)))} ${T.NET_REVENUE} over ${countOf(days.length, 'day')} with bookings. The best day was ${esc(dayY(best.day))}, ${esc(aed(best.gross))}. Today is drawn unfinished.`));
}

const STATE = { recorded: 'In the cost book', waiting: 'Waits for a second person', due: 'Due, not recorded', fell_due: 'Fell due', to_come: 'To come' };
/** How it is held, the price and what it lost, and its contracts. */
export function ownershipPanel(host, f, redraw) {
  const P = panel('Ownership and finance', 'Whose the car is, what it cost and what is paid for it', 'veh-owner'); host.append(P.panel);
  if (f?._err) { P.body.append(note(`The car\u2019s file could not be read: ${f._err.message}`, 'warn')); return; }
  if (!f.known) { P.body.append(note('This plate is not on our list of cars, so it has no file.', 'warn')); return; }
  const forms = el('div'); const bar = el('div', 'depactions'); let from = null;
  const lists = () => (from ||= read('/api/cars/form').catch(() => { from = null; return null; }));
  const act = (label, draw) => { const b = el('button', 'btn', esc(label)); b.type = 'button'; bar.append(b); b.onclick = async () => { const d = await lists(); if (!forms.isConnected) return; forms.innerHTML = ''; if (!d) { forms.append(note('The lists for this form could not be read. Try again.', 'err')); return; } draw(forms, { plate: f.plate, cars: d.cars, held: d.held, suppliers: d.suppliers, ends: d.ends, done: redraw, cancel: () => { forms.innerHTML = ''; } }); forms.querySelector('input,select,button')?.focus(); }; };
  const n = f.now;
  if (f.end) P.body.append(mustRead(`${esc(f.end.label)} on ${esc(dayY(f.end.on))}${f.end.to_whom ? ` to ${esc(f.end.to_whom)}` : ''}${f.end.price != null ? ` for ${esc(aed(f.end.price))}` : ''}.${f.end.waiting ? ' That price waits for a second person.' : ''}${f.end.worth != null ? ` It was worth ${esc(aed(f.end.worth))} in our books that day.` : ''}${canOpenView('cars-sold') ? ` What it won or lost is on <a class="lnk" href="${esc(hrefFilter('cars-sold', { from: `${f.end.on.slice(0, 7)}-01`, to: f.end.on }))}">Cars sold</a>.` : ''}`, 'c-says'));
  if (!n) P.body.append(note('Nobody has recorded how this car is held. Its lease or its lost value, and so its profit, wait for that.', 'warn'));
  else P.body.append(tableFrom([n], [
    { label: 'Held as', key: 'name', render: (h) => `<b>${esc(h.name)}</b>${h.waiting ? '<div class="dim" data-fx="keep">its price waits for a second person</div>' : ''}` }, { label: 'With', key: 'owner', render: (h) => esc(h.owner || (h.held_as === 'owned' ? 'the company' : 'not written down')) },
    { label: 'Since', key: 'from', render: (h) => esc(dayY(h.from)) }, { label: 'Price, without VAT', key: 'price', num: true, render: (h) => (h.price == null ? `<span class="ent-off">${['leased', 'investor'].includes(h.held_as) ? 'not our price' : hides('COST') ? NOT_SHOWN : 'not recorded'}</span>` : esc(aed(h.price))) },
    { label: 'Loses each month', key: 'loss', num: true, render: (h) => (h.loss ? esc(aed(h.loss.a_month)) : hides('COST') ? `<span class="ent-off">${NOT_SHOWN}</span>` : '\u2014') }, { label: 'Worth in our books', key: 'worth', num: true, render: (h) => (h.loss ? `${esc(aed(h.loss.worth))}<div class="dim" data-fx="keep">on ${esc(dayY(h.loss.on))}</div>` : hides('COST') ? `<span class="ent-off">${NOT_SHOWN}</span>` : '\u2014') },
  ], { cards: true, cardLead: 'name' }));
  if (n?.loss) P.body.append(mustRead(`It loses its value in equal parts over ${esc(fmt(n.loss.years))} years, down to ${esc(aed(n.loss.resale))} on ${esc(dayY(n.loss.until))}. ${n.loss.own_rule ? 'That rule is its own.' : 'That is the company rule.'} <a class="lnk" href="${href('record-car', 'settings')}">The rules</a>.`, 'cap'));
  if (!f.contracts) P.body.append(el('p', 'cap', `Whether this car has a lease or a loan is ${NOT_SHOWN}.`));
  for (const c of f.contracts || []) {
    const loan = c.kind === 'loan';
    P.body.append(el('h4', 'sub', esc(`${loan ? 'Loan' : 'Lease'}${c.number ? ` ${c.number}` : ''}, ${c.supplier || 'nobody named'}`)));
    P.body.append(tableFrom([c], [{ label: 'With', key: 'supplier', render: () => esc(c.supplier || '\u2014') }, { label: 'Monthly', key: 'monthly', num: true, render: () => (c.monthly == null ? 'not the same each month' : esc(aed(c.monthly))) }, { label: 'Whole contract', key: 'total', num: true, render: () => esc(aed(c.total)) },
      { label: 'Fallen due so far', key: 'fallen_due', num: true, render: () => esc(aed(c.fallen_due)) }, ...(loan ? [] : [{ label: 'In the cost book', key: 'recorded', num: true, render: () => esc(aed(c.recorded)) }]), { label: 'Still to come', key: 'left', num: true, render: () => esc(aed(c.left)) }, { label: 'Ends', key: 'ends_on', render: () => esc(dayY(c.ends_on)) }], { cards: true, cardLead: 'supplier' }));
    P.body.append(mustRead(loan ? `Paying back a loan is not a cost of the car: the car\u2019s cost is the value it loses.${c.finance_charge != null ? ` The bank\u2019s own charge is ${esc(aed(c.finance_charge))} over the whole loan.` : ''} Which payments have left the bank is not read here: a loan payment on a bank statement is named by a person on Bank match.` : 'A payment counts as a cost once its bill is in the cost book, over the days it covers.', 'cap'));
    /* What needs somebody first: a payment that fell due and is not recorded,
       then what is coming, then what is done, newest first. */
    const rank = { due: 0, waiting: 1, fell_due: 3, recorded: 3 }; const ord = (i) => rank[i.state] ?? 2;
    const plan = [...c.instalments].sort((a, b) => ord(a) - ord(b) || (ord(a) === 3 ? b.n - a.n : a.n - b.n));
    const t = tableFrom(plan, [{ label: 'Payment', key: 'n', num: true, render: (i) => (i.n === 0 ? 'at signing' : fmt(i.n)) }, { label: 'Due on', key: 'due_on', render: (i) => esc(dayY(i.due_on)) }, { label: 'Covers', key: 'covers_from', render: (i) => `${esc(dayY(i.covers_from))} to ${esc(dayY(i.covers_to))}` }, { label: 'Amount', key: 'amount', num: true, render: (i) => esc(aed(i.amount)) },
      { label: 'State', key: 'state', render: (i) => `${i.state === 'due' ? `<b>${STATE.due}</b>` : esc(STATE[i.state] || i.state)}${i.differs != null ? `<div class="dim" data-fx="keep">the bill says ${esc(aed(i.differs))}</div>` : ''}` },
      ...(!loan && mayHold() ? [{ label: '', key: 'go', render: (i) => (i.state === 'due' ? `<button type="button" class="btn g-act primary" data-do="pay" data-id="${i.id}">Record this payment</button>` : '') }] : [])], { cards: true, cardLead: 'n' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const i = c.instalments.find((x) => String(x.id) === b.dataset.id); openUnder(t, b, (h, cancel) => payForm(h, { title: `Lease payment due ${dayY(i.due_on)}`, plate: i.plate || f.plate, payment: i, supplier_id: c.supplier_id, done: redraw, cancel })); });
    foldRows(P.body, t, { shown: 6, total: c.instalments.length, noun: 'payment', key: `veh-pay-${c.id}` });
  }
  if (!f.end) {
    if (mayHold()) { act(n ? 'Change the ownership' : 'Record the ownership', (h, o) => holdingForm(h, { ...o, title: `Ownership of ${f.plate}` })); act('Add a lease or a loan', (h, o) => contractForm(h, { ...o, title: `A contract for ${f.plate}`, start: { kind: { leased: 'lease', financed: 'loan' }[n?.held_as] || null } })); }
    if (mayHandover()) act('It has a new plate', (h, o) => plateForm(h, { ...o, title: `A new plate for ${f.plate}` }));
    if (mayHold()) act('It was sold or left us', (h, o) => endForm(h, { ...o, title: `${f.plate} left us` }));
  }
  if (f.end && mayHold()) {
    act('Correct how it left', (h, o) => endForm(h, { ...o, was: f.end, title: `Correct: ${f.plate} left us` }));
    act('It did not leave us', (h, o) => undoForm(h, { ...o, title: `Take back: ${f.end.label.toLowerCase()} on ${dayY(f.end.on)}`, what: 'end', id: f.end.id }));
  }
  if (n && mayHold()) { const b = el('button', 'btn', 'Take back the ownership'); b.type = 'button'; bar.append(b); b.onclick = () => { forms.innerHTML = ''; undoForm(forms, { title: `Take back: ${n.name.toLowerCase()} since ${dayY(n.from)}`, what: 'holding', id: n.id, done: redraw, cancel: () => { forms.innerHTML = ''; } }); }; }
  if (bar.children.length) P.body.append(bar, forms);
}

/* A paper outside our three kinds came with a day and no state, under Uber's own
   code: "VEHICLE_INSPECTION, Due in — days". */
export const paperWords = (t) => (/_|^[A-Z ]+$/.test(t) ? String(t).replace(/_/g, ' ').toLowerCase().replace(/^./, (x) => x.toUpperCase()) : t);
const stands = (p, f) => { if (!p.to || p.state) return {}; const days = Math.round((Date.parse(p.to) - Date.parse(f.today)) / 864e5); return { days, days_left: days, state: days < 0 ? 'expired' : days <= (f.warn_days ?? 45) ? 'soon' : 'ok' }; };
/** Registration, insurance and permit, each with its state, and any other. */
export function papersPanel(host, f, redraw) {
  const P = panel('Papers', 'What this car needs to be on the road, and the last day of each', 'veh-papers'); host.append(P.panel);
  if (f?._err || !f?.papers) { P.body.append(note(f?._err ? `The car\u2019s papers could not be read: ${f._err.message}` : f?.end ? 'The car has left us, so no paper is asked for.' : 'This plate is not on our list of cars, so it has no papers here.', 'warn')); return; }
  const c = f.papers; const rows = [...Object.values(c.papers), ...c.others.map((p) => ({ ...p, ...stands(p, f), kind: 'other', label: paperWords(p.name || p.label || 'Another paper'), other: true }))];
  if (!c.may_work) P.body.append(note(`This car cannot legally work today: ${c.stops.map(low).join(' and ')} ${c.stops.length === 1 ? 'has' : 'have'} run out.`, 'err'));
  const t = tableFrom(rows, [{ label: 'Paper', key: 'label', render: (p) => `${esc(p.label)}${p.number ? `<div class="dim" data-fx="keep">number ${esc(p.number)}</div>` : ''}` },
    { label: 'State', key: 'state', render: (p) => `${p.state === 'none' ? '<span class="ent-off">not recorded in FleetMirror</span>' : dueHtml(p)}${p.exception ? `<div class="dim" data-fx="keep">set aside until ${esc(dayY(p.exception.until))} by ${esc(whoName(p.exception.by))}: ${esc(p.exception.why)}</div>` : ''}${p.differs ? `<div class="dim" data-fx="keep">${esc(p.differs)}</div>` : ''}` },
    { label: 'Valid until', key: 'to', render: (p) => (p.to ? esc(dayY(p.to)) : '\u2014') }, { label: 'From', key: 'by', render: (p) => { const seen = (p.all || []).find((x) => x.receipt_sha && x.to === p.to); return `${esc(p.by || (p.state === 'none' ? 'nobody has recorded it' : ''))}${seen ? `<div><a class="lnk" href="${esc(pictureHref(seen.receipt_sha, 'car'))}" target="_blank" rel="noopener">See the paper</a></div>` : ''}`; } },
    { label: 'Action', key: 'do', render: (p) => `<div class="g-acts">${mayPaper() && !p.other ? `<button type="button" class="btn g-act${p.state === 'expired' || p.state === 'soon' ? ' primary' : ''}" data-do="renew" data-kind="${esc(p.kind)}">${p.state === 'none' ? 'Record it' : 'Record a renewal'}</button>` : ''}${mayExcept() && ['expired', 'soon'].includes(p.state) && !p.exception && !p.other ? `<button type="button" class="btn g-act" data-do="aside" data-kind="${esc(p.kind)}">Set aside</button>` : ''}</div>` },
  ], { cards: true, cardLead: 'label' });
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const kind = b.dataset.kind; const title = `${PAPER[kind]} of ${f.plate}`;
    openUnder(t, b, (h, cancel) => (b.dataset.do === 'renew' ? paperForm : exceptionForm)(h, { title: b.dataset.do === 'renew' ? title : `Set aside: ${title}`, plate: f.plate, kind, done: redraw, cancel })); });
  P.body.append(t, mustRead(`The warning starts ${countOf(f.warn_days, 'day')} before the last day. Uber sends the registration of some cars. Nobody sends the insurance or the RTA permit. <a class="lnk" href="${href('compliance')}">Every car and driver</a>.`, 'cap'));
}

/** One history over every plate the car has worn. */
export function historyPanel(host, f, span) {
  const P = panel('History', 'What happened to this car, the newest first', 'veh-history'); host.append(P.panel);
  if (f?._err || !f?.known) { P.body.append(note(f?._err ? `The history could not be read: ${f._err.message}` : 'This plate is not on our list of cars, so it has no history here.', 'warn')); return; }
  if (f.plates.length > 1) P.body.append(mustRead(`One car, ${countOf(f.plates.length, 'plate')}: ${f.plates.map((p) => `${esc(p.plate)}${p.from || p.to ? ` (${p.from ? `from ${esc(dayY(p.from))}` : 'from the start'}${p.to ? ` to ${esc(dayY(p.to))}` : ''})` : ''}`).join(', ')}.`, 'c-says'));
  if (!f.history.length) P.body.append(note('Nothing is recorded yet.'));
  else foldRows(P.body, tableFrom(f.history, [{ label: 'Date', key: 'day', render: (h) => esc(dayY(h.day)) }, { label: 'What happened', key: 'what', render: (h) => (h.link ? `<a class="lnk" href="${esc(h.link)}">${esc(h.what)}</a>` : esc(h.what)) }, { label: 'More', key: 'more', render: (h) => esc(plainDays(h.more || '')) },
    ...(f.history.some((h) => h.amount != null) ? [{ label: 'AED', key: 'amount', num: true, render: (h) => (h.amount == null ? '' : esc(aed(h.amount))) }] : [])], { cards: true, cardLead: 'day' }), { shown: 8, total: f.history.length, noun: 'line', key: 'veh-history' });
  if (f.history_total > f.history.length) P.body.append(el('p', 'cap', `The newest ${fmt(f.history.length)} of ${fmt(f.history_total)}.`));
  const bar = el('div', 'depactions'); const more = span ? `&from=${span.from}&to=${span.to}` : '';
  bar.innerHTML = `<a class="btn" href="/api/export/car-file.xlsx?plate=${encodeURIComponent(f.plate)}${more}">Download the whole file (Excel)</a>${mayHandover() && !f.end ? `<a class="btn" href="${esc(href('handover', 'new', null, { plate: f.plate }))}">Record a handover</a>` : ''}`; P.body.append(bar);
}

/** The page's first line: is it working, with whom, and what did it make. */
export function firstLine({ prof, st, f, when }) {
  const last = prof.last_booking_ever ? String(prof.last_booking_ever) : null; const h = f?.handovers?.[0] || null; const day = last ? dubaiDay(new Date(last)) : null;
  const who = prof.current_driver?.driver_name || null; const now = today();
  const l = [f?.end ? `${f.end.label} on ${dayY(f.end.on)}.` : f?.papers && !f.papers.may_work ? `Cannot legally work today: ${f.papers.stops.map(low).join(' and ')} ${f.papers.stops.length === 1 ? 'has' : 'have'} run out.` : '',
    f?.end ? '' : day === now ? `Working today${who ? ` with ${who}` : ''}.` : day ? `Last booking on ${dayY(day)}${who ? `, with ${who}` : ''}.` : 'No booking on record.',
    h && h.to_person && !f.end && h.day >= (day || '') ? `Handed to ${h.to_name} on ${dayY(h.day)}.` : ''];
  const claim = l.filter(Boolean).join(' '); const m = [];
  const car = st?.car; const net = lineOf(car, 'net'); const p = lineOf(car, 'profit');
  if (p?.value != null) m.push(`${when}: it made ${aed(p.value)} after its own costs.`);
  else if (net?.value != null) m.push(`${when}: it brought in ${aed(net.value)} ${T.NET_REVENUE}. Its profit is ${car.lines ? 'not known yet' : NOT_SHOWN}.`);
  return { claim, sub: m.join(' ') || null, tone: f?.papers && !f.papers.may_work && !f.end ? 'bad' : null };
}

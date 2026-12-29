/* A CAR'S GARAGE TAB: is it working, who answers for it, what has been done to
   it and what that cost, and, for a Tesla, what the car says of itself.
   ─────────────────────────────────────────────────────────────────────────
   Two reads side by side, each failing on its own: what OUR people recorded
   (/api/garage/car) and what TESLA said (/api/tesla/car). Tesla being out of
   reach must not hide a visit, and the garage's own list never waits for it.

   A car that is not a Tesla gets no Tesla block and no line about it: there is
   nothing missing. A car our register calls a Tesla that Tesla does not know
   gets the server's reason, because there something IS missing.

   The range is OUR prediction where this car has given enough readings (the
   operator, 2026-12-25: "can we also predict the range from the battery?"),
   with the likely span and Tesla's own figure beside it. The words for every
   Tesla figure are tesla_bits.js, shared with the Tesla health page. */
import { el, esc, panel, loading, tableFrom, note, kpiRow, foldRows, fmt, money, countOf, pageFoot, dayStr, dtStr, dateStr } from './ui.js';
import { href, currentGen, alive } from './data.js';
import { canDo } from './access.js';
import { VISIT_STATE, REPEAT_DAYS } from './garage_model.js';
import { read, seesCosts, costsWhy, mayRecord, dueHtml, seesNames, noName, seesPlaces, HIDDEN } from './garage_ui.js';
import { visitsTable, repeatsTable, isOpenVisit, workLabel, garageName, outReason, noon, off } from './garage_bits.js';
import { spec, batteryHtml, rangeHtml, spanWords, tyresHtml, ageHtml, isOld, ageWords, dayWord, warrantyWords, STATE_WORD } from './tesla_bits.js';

const has = (v) => v != null && v !== '' && Number.isFinite(Number(v));
/* What the car is doing, in one word and one line under it. */
export function stateNow(now) {
  const since = now?.since ? `since ${now.since_at_least ? 'at least ' : ''}${dayStr(noon(now.since))}` : 'no first day known';
  const v = now?.visit;
  if (now?.state === 'garage') return { word: 'In a garage', tone: 'down', sub: [v ? garageName(v.garage) : null, since].filter(Boolean).join(', ') };
  if (now?.state === 'out_of_service') return { word: 'Out of service', tone: 'down', sub: `${outReason(now.out)}, ${since}${now.out?.expected_back ? `, expected back ${dayStr(noon(now.out.expected_back))}` : ''}` };
  if (now?.state === 'no_reason') return { word: 'Idle, no reason given', tone: 'down', sub: since };
  if (now?.state === 'working') return { word: 'Working', tone: null, sub: now.since ? since : 'taking bookings' };
  return { word: 'Not known', tone: null, sub: 'the garage records gave no answer' };
}

function garageBlock(host, d, plate) {
  const top = panel('Now', null, 'car-garage-now'); host.append(top.panel);
  const s = stateNow(d.now); const v = d.now?.visit;
  const visits = d.visits || []; const live = visits.filter((x) => !x.voided); const noCost = live.filter((x) => x.cost?.total == null && x.cost_waits == null).length; const held = live.filter((x) => x.cost_waits != null).reduce((s, x) => s + Number(x.cost_waits), 0);
  top.body.append(kpiRow([
    { label: 'State', value: s.word, sub: s.sub, tone: s.tone },
    { label: 'Responsible', value: d.responsible || (seesNames() ? 'Nobody yet' : 'Not shown'), sub: d.responsible ? 'answers for this car' : noName('no person is set') },
    { label: 'Days off the road', value: d.days_off_30 == null ? 'Not known' : fmt(d.days_off_30), sub: d.days_off_30 == null ? (d.days_off_why || 'the garage records gave no answer')
      : `of the last 30${d.days_off_year == null ? '' : `; ${fmt(d.days_off_year)} this year`}` },
    seesCosts() ? { label: 'Cost to date', value: d.cost?.total == null ? 'None entered' : money(d.cost.total),
      sub: !live.length ? 'no visit yet' : held ? `${money(held)} more waits for a second person` : noCost ? `${countOf(noCost, 'visit')} with no cost yet` : 'VAT included' } : null,
    { label: 'Done twice', value: fmt((d.repeats || []).length), sub: `same work within ${REPEAT_DAYS} days` },
  ]));
  if (v) {
    const line = el('div', 'vg-line');
    line.innerHTML = `<a class="ent" href="${href('garage-visit', v.id)}">${esc(workLabel(v.work_type))}</a><span>${esc(VISIT_STATE[v.state]?.label || v.state || '')}</span>`
      + `<span><span class="dim">Expected back</span> ${dueHtml(v.expected_back, { open: isOpenVisit(v) })}</span>`;
    top.body.append(line);
  }
  /* Only what this person may do. A car already in a garage gets its visit. */
  const acts = [
    mayRecord() && v ? `<a class="btn primary" href="${href('garage-visit', v.id)}">Open the visit</a>` : null,
    mayRecord() && !v ? `<a class="btn primary" href="${href('garage-visit', 'new', plate)}">Send to a garage</a>` : null,
    canDo('garage.assign') ? `<a class="btn" href="${href('garage', 'people', plate)}">${d.responsible ? 'Change who is responsible' : 'Set who is responsible'}</a>` : null,
  ].filter(Boolean);
  if (acts.length) top.body.append(el('div', 'vg-acts', acts.join('')));
  if (!seesCosts()) top.body.append(el('p', 'cap', esc(costsWhy())));

  const list = panel('Visits', null, 'car-visits'); host.append(list.panel);
  if (visits.length) foldRows(list.body, visitsTable(visits, { car: false }), { shown: 10, total: visits.length, noun: 'visit', key: 'car-visits' });
  else list.body.append(el('p', 'cap', 'No garage visit has been recorded for this car.'));
  if ((d.repeats || []).length) {
    const r = panel('The same work, done again', null, 'car-repeats'); host.append(r.panel);
    repeatsTable(r.body, d.repeats, { car: false });
  }
}

/* The visit form fills itself from the suggestion of the same name, which the
   server keeps for 90 days (api/garage_suggest.js); past that only the visit's
   own number is passed on. */
const recordHref = (s, plate) => {
  const at = Date.parse(s.completed_at || s.at || '');
  return href('garage-visit', 'new', plate, { tesla_visit_id: s.visit_id, ...(Date.now() - at < 90 * 864e5 ? { s: `tesla_service_visit:${plate}:${s.visit_id}` } : {}) });
};
/* ── what Tesla says ──────────────────────────────────────────────────── */
const kv = (rows) => el('div', 'vg-kv', rows.filter(Boolean).map(([k, v]) => `<div class="kv"><span class="kv-k">${esc(k)}</span><span class="kv-v">${v}</span></div>`).join(''));
const pair = (...panels) => { const g = el('div', 'gr-pair'); g.append(...panels); return g; };

function teslaBlock(host, d, plate) {
  const c = d.car;
  const now = panel('What the car says', null, 'car-tesla'); host.append(now.panel);
  /* What can be done to it from here has its own page (teslacontrol.js). */
  now.body.append(el('p', 'vg-line', `<a class="lnk" href="${href('tesla-control', plate)}">Control this car</a>`));
  if (!c.read_at) { now.body.append(el('p', 'cap', 'This Tesla has never answered us, so there is no reading of it.')); return; }
  if (isOld(c)) now.body.append(note(`This reading is ${ageWords(c.age_h) || 'over a day'} old. The car may be different now.`, 'warn'));
  const r = c.range || {}; const span = spanWords(r);
  const wheels = kv([
    ['Battery', batteryHtml(c)], ['Range', rangeHtml(c)],
    r.basis === 'predicted' && span ? ['Likely between', esc(span)] : null,
    r.basis && r.why ? ['About our prediction', esc(r.why)] : null,
    has(r.km_per_pct) ? ['Kilometers for each 1%', `${esc(fmt(r.km_per_pct, 2))} km${has(r.samples) ? `<div class="dim">${esc(`over ${countOf(r.samples, 'drive')} between charges`)}</div>` : ''}`] : null,
    ['Tyres, bar', tyresHtml(c)],
  ]);
  const rest = kv([
    ['Reading', ageHtml(c)],
    ['The car was', `${esc(STATE_WORD[c.state] || 'state not given')}${c.in_service ? `<div class="th-soft">${esc(`at Tesla for service${c.in_service_since ? ` since ${dtStr(c.in_service_since)}` : ''}`)}</div>` : ''}`],
    ['Left open', (c.open_parts || []).length ? `<span class="th-bad">${esc(c.open_parts.join(', '))}</span>` : 'nothing'],
    ['Software', `${c.software ? esc(c.software) : off('not given')}${c.update?.version ? `<div class="dim">${esc(`${c.update.version} ${c.update.status === 'available' ? 'is ready to install' : String(c.update.status || '').replace(/_/g, ' ')}`)}</div>` : ''}`],
    ['Model', esc(spec(c))],
  ]);
  const both = el('div', 'gr-pair'); both.append(wheels, rest); now.body.append(both);

  const warr = panel('Warranties', null, 'car-warranties');
  if ((d.warranties || []).length) warr.body.append(tableFrom([...d.warranties], [
    { label: 'Covers', key: 'name', render: (w) => esc(w.name || w.type || 'not named') },
    { label: 'State', key: 'state', render: (w) => { const x = warrantyWords(w); return `<span class="${x.ended ? 'th-bad' : ''}">${esc(x.text)}</span>`; } },
  ])); else warr.body.append(el('p', 'cap', 'Tesla gave no warranty for this car.'));

  const al = panel('Warnings on the screen', 'The last 30 days.', 'car-alerts');
  if ((d.alerts || []).length) foldRows(al.body, tableFrom([...d.alerts], [
    { label: 'Warning', key: 'text', render: (a) => esc(a.text || 'a warning with no words') },
    { label: 'Last seen', key: 'at', render: (a) => esc(dtStr(a.at)) },
    { label: 'Times', key: 'times', num: true, render: (a) => esc(fmt(a.times ?? 1)) },
  ]), { shown: 6, total: d.alerts.length, noun: 'warning', key: 'car-alerts' });
  else al.body.append(el('p', 'cap', 'No warning in the last 30 days.'));
  host.append(pair(warr.panel, al.panel));

  /* Tesla's list is Tesla's. A visit it shows and we do not is ours to record,
     by a person: nothing is copied across by itself. */
  const sv = panel('Tesla\u2019s own service visits', null, 'car-tesla-service'); host.append(sv.panel);
  if ((d.services || []).length) foldRows(sv.body, tableFrom([...d.services], [
    { label: 'When', key: 'at', render: (s) => `${esc(dateStr(s.at))}${s.completed_at ? `<div class="dim">${esc(`finished ${dayStr(s.completed_at)}`)}</div>` : ''}` },
    { label: 'Where', key: 'place', render: (s) => (s.place ? esc(s.place) : off('not given')) },
    { label: 'Work', key: 'work', sortValue: (s) => (s.work || []).length, render: (s) => ((s.work || []).length
      ? s.work.map((w) => `<div>${esc(w.description || 'not described')}${w.pay_type ? ` <span class="dim">${esc(w.pay_type)}</span>` : ''}</div>`).join('') : off('not described')) },
    { label: 'Status', key: 'status', render: (s) => esc(s.status || 'not given') },
    seesCosts() ? { label: 'Cost', key: 'total', num: true, render: (s) => (s.total == null ? off('not given')
      : esc(!s.currency || s.currency === 'AED' ? money(s.total) : `${s.currency} ${fmt(s.total, 2)}`)) } : null,
    { label: 'In our garage records', key: 'garage_visit_id', render: (s) => (s.garage_visit_id ? `<a class="lnk" href="${href('garage-visit', s.garage_visit_id)}">Open the visit</a>`
      : mayRecord() ? `<a class="btn" href="${recordHref(s, plate)}">Record this visit</a>` : off('not recorded')) },
  ].filter(Boolean), { sortable: true, sortId: 'vgserv', cards: true, cardLead: 'at' }), { shown: 6, total: d.services.length, noun: 'visit', key: 'car-tesla-service' });
  else sv.body.append(el('p', 'cap', 'Tesla has no service visit on record for this car.'));

  const sc = panel('Supercharger sessions', null, 'car-supercharges');
  /* The total is the server's, never re-added from the sessions this page was
     sent, and it says how many sessions carry no cost and are not in it. */
  const tot = d.supercharge_total || {};
  if ((d.supercharges || []).length) foldRows(sc.body, tableFrom([...d.supercharges], [
    { label: 'When', key: 'at', render: (s) => esc(dtStr(s.at)) },
    /* Where a car was charged is a position, and what it cost is money: each
       has its own permission, and "not given" would blame Tesla for it. */
    { label: 'Where', key: 'place', render: (s) => (s.place ? esc(s.place) : off(seesPlaces() ? 'not given' : HIDDEN)) },
    { label: 'kWh', key: 'kwh', num: true, render: (s) => (has(s.kwh) ? esc(fmt(s.kwh, 1)) : off('not given')) },
    { label: 'Minutes', key: 'minutes', num: true, render: (s) => (has(s.minutes) ? esc(fmt(s.minutes)) : off('not given')) },
    seesCosts() ? { label: 'Cost', key: 'cost', num: true, render: (s) => (has(s.cost) ? esc(money(s.cost)) : off('not given')) } : null,
  ].filter(Boolean), { cards: true, cardLead: 'at', foot: has(tot.cost) ? { cost: esc(money(tot.cost)), ...(has(tot.kwh) ? { kwh: esc(fmt(tot.kwh, 1)) } : {}) } : null }), { shown: 6, total: d.supercharges.length, noun: 'session', key: 'car-supercharges' });
  else sc.body.append(el('p', 'cap', 'No Supercharger session is on record.'));
  if (tot.cost_unknown) sc.body.append(el('p', 'cap', esc(`${countOf(tot.cost_unknown, 'session')} with no cost given, not in the total.`)));

  const hist = [...(d.history || [])].sort((a, b) => (a.day < b.day ? 1 : -1));
  const h = panel('Day by day', hist.length ? `${fmt(hist.length)} of the last 30 days gave a reading.` : null, 'car-tesla-days');
  if (hist.length) foldRows(h.body, tableFrom(hist, [
    { label: 'Day', key: 'day', render: (x) => esc(dayWord(x.day)) },
    { label: 'Battery', key: 'battery_min', render: (x) => (has(x.battery_min) ? esc(x.battery_min === x.battery_max || !has(x.battery_max) ? `${fmt(x.battery_min)}%` : `${fmt(x.battery_min)}% to ${fmt(x.battery_max)}%`) : off('not given')) },
    { label: 'Lowest tyre', key: 'tyre_min_bar', num: true, render: (x) => (has(x.tyre_min_bar) ? `${esc(fmt(x.tyre_min_bar, 1))} bar` : off('not given')) },
    { label: 'Tyre warning', key: 'warn', render: (x) => (x.warn ? `<span class="${x.warn === 'hard' ? 'th-bad' : 'th-soft'}">${x.warn === 'hard' ? 'very low' : 'a little low'}</span>` : 'none') },
  ]), { shown: 7, total: hist.length, noun: 'day', key: 'car-tesla-days' });
  else h.body.append(el('p', 'cap', 'No reading in the last 30 days.'));
  host.append(pair(sc.panel, h.panel));
}

export async function renderCarGarage(root, plate, prof) {
  const gen = currentGen();
  const ours = el('div', 'stack'); const teslas = el('div', 'stack');
  root.append(ours, teslas); loading(ours);
  const q = encodeURIComponent(plate);
  const isTesla = /tesla/i.test(prof?.spec?.make || '');
  const one = read(`/api/garage/car?plate=${q}`).then((d) => { if (!alive(gen)) return; ours.innerHTML = ''; garageBlock(ours, d, plate); },
    (e) => { if (!alive(gen)) return; ours.innerHTML = ''; ours.append(note(`This car\u2019s garage records could not be read: ${e.message}`, 'err')); });
  const two = read(`/api/tesla/car?plate=${q}`).then((d) => {
    if (!alive(gen)) return;
    if (d.car) teslaBlock(teslas, d, plate);
    else if (isTesla) { const p = panel('What the car says', null, 'car-tesla'); p.body.append(el('p', 'cap', esc(d.why || 'Tesla has nothing on this car.'))); teslas.append(p.panel); }
  }, (e) => { if (alive(gen) && isTesla) teslas.append(note(`What Tesla says about this car could not be read: ${e.message}`, 'err')); });
  await Promise.all([one, two]);
  if (alive(gen)) pageFoot({ basis: 'Visits, costs and people are our own records. Readings come from the car through Tesla.', colophon: ['Garage records'].concat(teslas.childNodes.length ? ['Tesla'] : []) }, root);
}

/* #garage: every visit to a garage, work that was done twice, what it all
   cost, the garages themselves, and who is responsible for each car.
   ─────────────────────────────────────────────────────────────────────────
   Six tabs (pagemeta.js GARAGE_TABS), each its own address, so a tab can be
   sent to somebody. docs/GARAGE-PLAN.md holds the operator's rulings; the ones
   this page carries: staff enter and the system only suggests (1), every car
   has one responsible person (3), a garage is retired and never deleted, and
   the same work on the same car within 90 days is a repeat (14).

   Costs are their own access class. Every other tab works without it, with the
   money left out and one line saying so; the Costs tab says who can open it.

   A save draws the tab again from a fresh read (garage_ui.js read() is never a
   kept copy), so what the page says next is what the server holds. */
import { el, esc, panel, loading, tableFrom, note, tabBar, countOf, plural, fmt, money, kpiRow, foldRows, pageFoot, dayStr } from './ui.js';
import { href, state, currentGen, alive } from './data.js';
import { canDo, closedBlock } from './access.js';
import { GARAGE_TABS } from './pagemeta.js';
import { monthYear } from './tz.js';
import { GARAGE_KINDS, PAYERS, REPEAT_DAYS, labelOf } from './garage_model.js';
import { read, seesCosts, costsWhy, mayRecord, whoField, field, input, area, select, saveLine, today, noName, seesNames, seesPhones, seesPlaces, HIDDEN } from './garage_ui.js';
import { visitsTable, repeatsTable, isOpenVisit, workLabel, garageName, noon, off, dash, parseMapsLink, carHtml } from './garage_bits.js';
import { tabHistory } from './garagehistory.js';

/* What the last save did, carried across the redraw it causes. */
let flash = null;
const showFlash = (host) => { if (flash) { host.append(note(flash, 'ok')); flash = null; } };
const costNote = (host) => { if (!seesCosts()) host.append(el('p', 'cap', esc(costsWhy()))); };

/* ── Visits ───────────────────────────────────────────────────────────── */
const SHOW = [['open', 'In a garage now'], ['closed', 'Back or written off'], ['history', 'From the old records'], ['all', 'Every visit']];
async function tabVisits(host, gen, redraw, sub) {
  const want = SHOW.some(([k]) => k === sub) ? sub : 'open';
  const bar = el('div', 'gr-bar');
  bar.innerHTML = `<div class="chips" role="group" aria-label="Which visits">${SHOW.map(([k, label]) =>
    `<a class="chip${k === want ? ' on' : ''}"${k === want ? ' aria-current="true"' : ''} href="${k === 'open' ? href('garage') : href('garage', 'visits', k)}">${esc(label)}</a>`).join('')}</div>`
    + (mayRecord() ? `<a class="btn primary" href="${href('garage-visit', 'new')}">New visit</a>` : '');
  const body = el('div', 'stack'); host.append(bar, body); loading(body);
  const d = await read(`/api/garage/visits?state=${want}`);
  if (!alive(gen)) return;
  body.innerHTML = '';
  const rows = d.rows || [];
  const live = rows.filter((v) => !v.voided);
  const late = live.filter((v) => v.days_late > 0).length;
  const noCost = live.filter((v) => (!v.cost || v.cost.total == null) && v.cost_waits == null).length; const held = live.filter((v) => v.cost_waits != null).reduce((s, v) => s + Number(v.cost_waits), 0);
  const p = panel(want === 'open' ? `${countOf(live.length, 'car')} in a garage now` : want === 'closed' ? 'Visits that are over' : want === 'history' ? 'Visits from the old records' : 'Every visit', null, 'garage-visits');
  body.append(p.panel);
  if (!rows.length) {
    p.body.append(el('p', 'cap', want === 'open' ? 'No car is in a garage, as far as anybody has recorded.' : want === 'closed' ? 'No visit is over yet.' : want === 'history' ? 'The old records are not loaded. They are loaded on the Old records tab.' : 'No visit has been recorded yet.'));
    return;
  }
  p.body.append(kpiRow([
    { label: want === 'open' ? 'In a garage' : 'Visits', value: fmt(live.length), sub: live.length < rows.length ? `${fmt(rows.length - live.length)} cancelled, not counted` : 'none cancelled' },
    want === 'history' ? { label: 'Day not known', value: fmt(live.filter((v) => v.history?.undated).length), sub: 'the paper has no date' }
      : { label: 'Late back', value: fmt(late), sub: late ? `longest ${countOf(Math.max(...live.map((v) => v.days_late || 0)), 'day')} late` : 'none past its day' },
    want === 'closed' || want === 'history' ? null : { label: 'No day given', value: fmt(live.filter((v) => isOpenVisit(v) && !v.expected_back).length), sub: 'open, with no expected day' },
    seesCosts() ? { label: 'Cost so far', value: d.totals?.cost == null ? 'None entered' : money(d.totals.cost), sub: held ? `${money(held)} more waits for a second person` : noCost ? `${countOf(noCost, 'visit')} with no cost yet` : 'every visit has a cost' } : null,
  ]));
  costNote(p.body);
  foldRows(p.body, visitsTable(rows), { shown: 25, total: rows.length, noun: 'visit', key: `garage-visits-${want}` });
}

/* ── Done twice ───────────────────────────────────────────────────────── */
async function tabRepeats(host, gen) {
  const p = panel('The same work, on the same car, again', `Within ${REPEAT_DAYS} days of the car coming back.`, 'garage-repeats');
  host.append(p.panel); loading(p.body);
  const d = await read(`/api/garage/repeats?days=${REPEAT_DAYS}`);
  if (!alive(gen)) return;
  p.body.innerHTML = '';
  const rows = d.rows || [];
  if (!rows.length) { p.body.append(el('p', 'cap', 'No work has been done twice.')); return; }
  const owed = rows.filter((r) => r.under_warranty === true).length;
  const same = rows.filter((r) => r.same_garage).length;
  const spent = rows.map((r) => r.again?.cost).filter((x) => x != null);
  p.body.append(kpiRow([
    { label: 'Done twice', value: fmt(rows.length), sub: `on ${countOf(new Set(rows.map((r) => r.plate)).size, 'car')}` },
    { label: 'Back to the same garage', value: fmt(same), sub: `of ${fmt(rows.length)}` },
    { label: 'Still under warranty', value: fmt(owed), sub: owed ? 'ask that garage to put it right' : 'none, or none recorded' },
    seesCosts() ? { label: 'The second time cost', value: spent.length ? money(spent.reduce((a, b) => a + Number(b), 0)) : 'None entered',
      sub: spent.length < rows.length ? `${fmt(rows.length - spent.length)} with no cost yet` : 'every one has a cost' } : null,
  ]));
  costNote(p.body);
  repeatsTable(p.body, rows);
}

/* ── Costs ────────────────────────────────────────────────────────────── */
/* The months are the page's own and sit in its address
   (#garage/costs/2026-10..2026-12), because the shared date control would
   offer days and a repair bill is read by the month. */
const addMonths = (m, n) => { const [y, k] = m.split('-').map(Number); return new Date(Date.UTC(y, k - 1 + n, 1)).toISOString().slice(0, 7); };
export function monthsOf(sub, now = today()) {
  const this_ = now.slice(0, 7);
  const m = /^(\d{4}-(?:0[1-9]|1[0-2]))\.\.(\d{4}-(?:0[1-9]|1[0-2]))$/.exec(String(sub || ''));
  let [a, b] = m ? [m[1], m[2]] : [addMonths(this_, -2), this_];
  if (a > b) [a, b] = [b, a];
  /* The last day of month b: the day before the 1st of the next, at noon UTC so
     that no zone can move it. Arithmetic on a date, never a reading of a clock. */
  const to = new Date(Date.parse(`${addMonths(b, 1)}-01T12:00:00Z`) - 864e5).toISOString().slice(0, 10);
  return { a, b, from: `${a}-01`, to };
}
const spanWords = (a, b) => (a === b ? monthYear(a) : `${monthYear(a)} to ${monthYear(b)}`);
async function tabCosts(host, gen, redraw, sub) {
  if (!seesCosts()) { host.append(closedBlock({ cls: 'GAR', view: 'garage/costs', title: 'Garage costs are not open to your role' })); return; }
  const { a, b, from, to } = monthsOf(sub);
  const now = today().slice(0, 7);
  const go = (x, y) => href('garage', 'costs', `${x}..${y}`);
  const months = Array.from({ length: 24 }, (_, i) => addMonths(now, -i));
  for (const m of [a, b]) if (!months.includes(m)) months.push(m);
  const opt = (sel) => months.map((m) => `<option value="${m}"${m === sel ? ' selected' : ''}>${esc(monthYear(m))}</option>`).join('');
  const bar = el('div', 'gr-bar');
  bar.innerHTML = `<div class="gr-months"><label>From <select data-m="a">${opt(a)}</select></label><label>To <select data-m="b">${opt(b)}</select></label></div>`
    + `<div class="chips">${[['This month', now, now], ['Last 3 months', addMonths(now, -2), now], ['This year', `${now.slice(0, 4)}-01`, now]]
      .map(([label, x, y]) => `<a class="chip${x === a && y === b ? ' on' : ''}" href="${go(x, y)}">${label}</a>`).join('')}</div>`;
  bar.onchange = () => { location.hash = go(bar.querySelector('[data-m=a]').value, bar.querySelector('[data-m=b]').value); };
  const body = el('div', 'stack'); host.append(bar, body); loading(body);
  const d = await read(`/api/garage/costs?from=${from}&to=${to}`);
  if (!alive(gen)) return;
  body.innerHTML = '';
  const p = panel(`Garage costs, ${spanWords(a, b)}`, 'By the day each car went in. Every total includes VAT.', 'garage-costs');
  body.append(p.panel);
  if (!d.visits) { p.body.append(el('p', 'cap', 'No visit was recorded in these months.')); return; }
  p.body.append(kpiRow([
    { label: 'Total', value: d.total == null ? 'None entered' : money(d.total), sub: 'VAT included', key: 'garage-total' },
    { label: 'Of it, VAT', value: d.vat == null ? 'None entered' : money(d.vat), sub: 'as typed on the lines' },
    { label: 'Visits', value: fmt(d.visits), sub: `on ${countOf((d.by_car || []).length, 'car')}` },
    { label: 'No cost yet', value: fmt(d.without_cost), sub: d.without_cost ? 'so the total is not complete' : d.waits?.visits ? 'but some bills wait' : 'the total is complete' },
    d.waits?.visits ? { label: 'Waits for a second person', value: money(d.waits.total), sub: `${countOf(d.waits.visits, 'visit')}, not in the total` } : null,
  ].filter(Boolean)));
  const amount = (r) => (r.total == null ? off('no cost yet') : esc(money(r.total)));
  const table = (key, title, rows, cols, foot = {}) => {
    const x = panel(title, null, key);
    if (rows?.length) foldRows(x.body, tableFrom([...rows], cols, { sortable: true, sortId: key, defaultSort: { key: 'total', dir: 'desc' }, cards: cols.length > 3, cardLead: cols[0].key,
      foot: { ...foot, total: d.total == null ? off('none entered') : esc(money(d.total)) } }), { shown: 12, total: rows.length, noun: 'row', key });
    else x.body.append(el('p', 'cap', 'Nothing entered.'));
    return x.panel;
  };
  body.append(table('garage-by-car', 'By car', d.by_car, [
    { label: 'Car', key: 'plate', render: (r) => carHtml(r.plate) },
    { label: 'Visits', key: 'visits', num: true, render: (r) => esc(fmt(r.visits)) },
    { label: 'Days off the road', key: 'days_off', num: true, render: (r) => (r.days_off == null ? off('not known', 'Only old records, which give one day each.') : esc(fmt(r.days_off))) },
    { label: 'Before VAT', key: 'net', num: true, render: (r) => (r.net == null ? dash('no cost yet') : esc(money(r.net))) },
    { label: 'VAT', key: 'vat', num: true, render: (r) => (r.vat == null ? dash('no cost yet') : esc(money(r.vat))) },
    { label: 'Total', key: 'total', num: true, render: amount },
  ], { visits: esc(fmt(d.visits)), vat: d.vat == null ? '' : esc(money(d.vat)), net: d.total == null || d.vat == null ? '' : esc(money(d.total - d.vat)) }));
  const pair = el('div', 'gr-pair');
  pair.append(table('garage-by-type', 'By kind of work', d.by_type, [
    { label: 'Work', key: 'work_type', sortValue: (r) => workLabel(r.work_type), render: (r) => esc(workLabel(r.work_type)) },
    { label: 'Lines', key: 'lines', num: true, render: (r) => esc(fmt(r.lines)) }, { label: 'Total', key: 'total', num: true, render: amount }]),
  table('garage-by-garage', 'By garage', d.by_garage, [
    { label: 'Garage', key: 'garage', render: (r) => (r.garage ? esc(r.garage) : off(garageName(null))) },
    { label: 'Visits', key: 'visits', num: true, render: (r) => esc(fmt(r.visits)) }, { label: 'Total', key: 'total', num: true, render: amount }]),
  table('garage-by-payer', 'By who paid', d.by_payer, [
    { label: 'Who paid', key: 'who_pays', render: (r) => (r.who_pays ? esc(labelOf(PAYERS, r.who_pays) || r.who_pays) : off('not said yet')) },
    { label: 'Total', key: 'total', num: true, render: amount }]),
  table('garage-by-month', 'By month', d.by_month, [
    { label: 'Month', key: 'month', render: (r) => esc(monthYear(r.month)) }, { label: 'Total', key: 'total', num: true, render: amount }]));
  body.append(pair);
}

/* ── Garages ──────────────────────────────────────────────────────────── */
async function tabGarages(host, gen, redraw) {
  const formHost = el('div'); const p = panel('The garages we use', 'A garage no longer used is retired, so its visits keep its name.', 'garage-list');
  const may = canDo('garage.list');
  const bar = el('div', 'gr-bar');
  if (may) { const b = el('button', 'btn primary', 'Add a garage'); b.type = 'button'; b.onclick = () => garageForm(formHost, null, redraw); bar.append(b); }
  host.append(bar, formHost, p.panel); showFlash(formHost); loading(p.body);
  const d = await read('/api/garage/garages');
  if (!alive(gen)) return;
  p.body.innerHTML = '';
  const rows = d.rows || [];
  if (!rows.length) { p.body.append(el('p', 'cap', 'No garage is on the list yet.')); return; }
  costNote(p.body);
  const draw = (list) => {
    const t = tableFrom([...list], [
      { label: 'Garage', key: 'name', render: (g) => `<b>${esc(g.name)}</b>${g.retired_at ? ' <span class="pill">retired</span>' : ''}<div class="dim">${esc(labelOf(GARAGE_KINDS, g.kind) || 'kind not said')}</div>` },
      { label: 'Contact', key: 'contact_name', render: contactHtml },
      { label: 'On the map', key: 'places', sortValue: (g) => (g.places || []).length, render: (g) => ((g.places || []).length
        ? g.places.map((x) => (x.lat == null || x.lng == null
          ? `<div>${esc(x.label || 'its place')} <span class="dim">${esc(seesPlaces() ? 'no pin' : HIDDEN)}</span></div>`
          : `<div><a class="lnk" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&amp;query=${Number(x.lat)},${Number(x.lng)}">${esc(x.label || 'its place')}</a> <span class="dim">${esc(fmt(x.radius_m))} m around</span></div>`)).join('')
        : off('no place yet', 'Without a place, a car standing there cannot be noticed.')) },
      { label: 'Cars there now', key: 'open_visits', num: true, render: (g) => esc(fmt(g.open_visits)) },
      { label: 'Visits', key: 'visits', num: true, render: (g) => esc(fmt(g.visits)) },
      { label: 'Usual stay', key: 'median_days', num: true, render: (g) => (g.median_days == null ? off('none finished') : esc(countOf(g.median_days, 'day'))) },
      { label: 'Work that came back', key: 'came_back', num: true, render: (g) => (g.came_back == null ? off('none finished') : esc(fmt(g.came_back))) },
      seesCosts() ? { label: 'Cost', key: 'cost', num: true, render: (g) => (g.cost == null ? off('no cost yet') : esc(money(g.cost))) } : null,
      may ? { label: 'Change', render: (g) => `<button type="button" class="btn" data-${g.retired_at ? 'back' : 'edit'}="${esc(g.id)}">${g.retired_at ? 'Use it again' : 'Edit'}</button>` } : null,
    ].filter(Boolean), { sortable: true, sortId: 'glist', cards: true, cardLead: 'name' });
    t.addEventListener('click', (e) => {
      const b = e.target.closest('[data-edit],[data-back]'); if (!b) return;
      const g = rows.find((x) => String(x.id) === (b.dataset.edit || b.dataset.back));
      if (b.dataset.edit) garageForm(formHost, g, redraw); else bringBack(formHost, g, redraw);
    });
    return t;
  };
  const using = rows.filter((g) => !g.retired_at); const gone = rows.filter((g) => g.retired_at);
  if (using.length) p.body.append(draw(using)); else p.body.append(el('p', 'cap', 'Every garage on the list is retired.'));
  if (gone.length) {
    const box = el('details', 'th-group'); box.append(el('summary', 'th-group-h', `Retired <span class="dim">${esc(countOf(gone.length, 'garage'))}</span>`), draw(gone));
    p.body.append(box);
  }
}

/* A phone is its own permission, and masked for some: no number to call is
   made out of the digits that are left. */
function contactHtml(g) {
  const phone = !g.contact_phone ? '' : seesPhones() ? `<a class="lnk" href="tel:${esc(g.contact_phone.replace(/[^+\d]/g, ''))}">${esc(g.contact_phone)}</a>` : `<span class="dim">${esc(g.contact_phone)}</span>`;
  const name = g.contact_name ? esc(g.contact_name) : '';
  const hid = [seesNames() || g.contact_name ? null : 'name', seesPhones() || g.contact_phone ? null : 'phone'].filter(Boolean);
  if (!name && !phone && !hid.length) return off('none given');
  return [name, phone, hid.length ? off(`${hid.join(' and ')} ${HIDDEN}`) : ''].filter(Boolean).map((x) => `<div>${x}</div>`).join('');
}

/* A retired garage, taken back: the server refuses a visit at one and a second
   garage of the same name is how its history would be split in two. */
function bringBack(host, g, redraw) {
  host.innerHTML = '';
  const p = panel(`Use ${esc(g.name)} again`, null, 'garage-form'); host.append(p.panel);
  const f = el('form', 'depform gr-form'); f.onsubmit = (e) => e.preventDefault(); p.body.append(f);
  f.append(el('p', 'cap', 'It goes back on the list a visit is opened from, with its places and its past visits.'));
  whoField(f);
  saveLine(f, { label: 'Put it back on the list', path: '/api/garage/garage', cancel: () => { host.innerHTML = ''; }, body: () => ({ id: g.id, retire: false }),
    done: () => { flash = `${g.name} is back on the list.`; redraw(); } });
  p.panel.scrollIntoView({ block: 'nearest' }); f.querySelector('button')?.focus({ preventScroll: true });
}

function garageForm(host, g, redraw) {
  host.innerHTML = '';
  const p = panel(g ? `Change ${esc(g.name)}` : 'Add a garage', null, 'garage-form'); host.append(p.panel);
  const f = el('form', 'depform gr-form'); f.onsubmit = (e) => e.preventDefault(); p.body.append(f);
  whoField(f);
  const name = input(f, 'Name', { value: g?.name || '', key: 'name' });
  const kind = select(f, 'What it does', [{ code: '', label: 'Choose' }, ...GARAGE_KINDS], { value: g?.kind || '', key: 'kind' });
  const who = input(f, 'Contact', { value: g?.contact_name || '', key: 'contact_name' });
  const tel = input(f, 'Phone', { value: g?.contact_phone || '', type: 'tel', key: 'contact_phone' }); tel.parentElement.hidden = !seesPhones();
  const notes = area(f, 'Note', { value: g?.notes || '', key: 'notes' });

  /* Where it stands: the tracker suggests a visit when a car stays inside. */
  const w = field(f, 'Where it is', { wide: true, hint: 'A car standing inside this circle is suggested as a visit.', key: 'places' });
  const list = el('div', 'gr-places'); w.append(list); w.hidden = !seesPlaces();
  const add = (x = {}) => {
    const row = el('div', 'gr-place');
    const box = (cls, label, value, extra = '') => `<label class="${cls}"><span>${label}</span><input class="depinput" ${extra} value="${esc(value ?? '')}"></label>`;
    row.innerHTML = box('gr-link', 'Paste a Google Maps link', '', 'data-k="link" type="text" autocomplete="off"')
      + box('', 'Name of the place', x.label, 'data-k="label" type="text" maxlength="80"')
      + box('', 'Latitude', x.lat, 'data-k="lat" inputmode="decimal"') + box('', 'Longitude', x.lng, 'data-k="lng" inputmode="decimal"')
      + box('', 'Metres around it', x.radius_m ?? 150, 'data-k="radius_m" type="number" min="30" max="2000" step="10"')
      + '<div class="gr-place-say depnote" role="status" data-fx="keep"></div><button type="button" class="btn" data-rm>Remove this place</button>';
    const k = (n) => row.querySelector(`[data-k="${n}"]`); const say = row.querySelector('.gr-place-say');
    k('link').oninput = () => {
      const t = k('link').value.trim(); if (!t) { say.textContent = ''; say.className = 'gr-place-say depnote'; return; }
      const r = parseMapsLink(t);
      say.className = `gr-place-say depnote${r.error || r.warn ? ' bad' : ''}`;
      if (r.error) { say.textContent = r.error; return; }
      k('lat').value = r.lat; k('lng').value = r.lng;
      say.textContent = r.warn || `Read from ${r.from}.`;
    };
    row.querySelector('[data-rm]').onclick = () => row.remove();
    row.place = () => ({ ...(x.id ? { id: x.id } : {}), label: k('label').value.trim() || null, lat: k('lat').value.trim(), lng: k('lng').value.trim(), radius_m: Number(k('radius_m').value) });
    list.append(row);
  };
  (g?.places || []).forEach(add); if (!g) add();
  const more = el('button', 'btn', 'Add another place'); more.type = 'button'; more.onclick = () => add(); w.append(more);
  /* A place left wholly empty is not a mistake, it is a place not given. */
  const places = () => [...list.children].map((r) => r.place()).filter((x) => x.lat !== '' || x.lng !== '');
  const num = (s) => (/^-?\d{1,3}(\.\d+)?$/.test(String(s)) ? Number(s) : NaN);
  const okPlace = (x) => Math.abs(num(x.lat)) <= 90 && Math.abs(num(x.lng)) <= 180;

  let retire = null;
  if (g) {
    retire = el('button', 'btn', 'Retire this garage'); retire.type = 'button';
  }
  const line = saveLine(f, { label: g ? 'Save the changes' : 'Add the garage', path: '/api/garage/garage', cancel: () => { host.innerHTML = ''; }, extra: retire,
    check: () => [name.value.trim() ? null : 'Give the garage a name.', kind.value ? null : 'Say what it does.',
      places().every(okPlace) ? null : 'A place needs a latitude and a longitude, in digits.',
      places().every((x) => x.radius_m >= 30 && x.radius_m <= 2000) ? null : 'The circle is 30 to 2,000 metres.'].filter(Boolean),
    body: () => ({ ...(g ? { id: g.id } : {}), name: name.value.trim(), kind: kind.value, contact_name: who.value.trim() || null, ...(seesPhones() ? { contact_phone: tel.value.trim() || null } : {}),
      notes: notes.value.trim() || null, ...(seesPlaces() ? { places: places().map((x) => ({ ...x, lat: num(x.lat), lng: num(x.lng) })) } : {}) }),
    done: () => { flash = g ? `${name.value.trim()} is saved.` : `${name.value.trim()} is on the list.`; redraw(); } });
  if (retire) {
    /* Asked once more, in place: it leaves every list a visit is opened from. */
    retire.onclick = () => {
      line.says.innerHTML = '';
      const ask = el('div', 'gr-ask', `<p>Retire ${esc(g.name)}? It leaves the list; its visits stay.</p>`);
      line.says.append(ask);
      saveLine(ask, { label: 'Yes, retire it', path: '/api/garage/garage', cancel: () => { line.says.innerHTML = ''; }, 
        /* Only what changes: the server leaves every field it is not sent, so a
           phone or a place this reader was not shown cannot be blanked. */
        body: () => ({ id: g.id, retire: true }),
        done: () => { flash = `${g.name} is retired.`; redraw(); } });
    };
  }
  p.panel.scrollIntoView({ block: 'nearest' });
  name.focus({ preventScroll: true });
}

/* ── Who is responsible ───────────────────────────────────────────────── */
async function tabPeople(host, gen, redraw, sub) {
  const may = canDo('garage.assign');
  const formHost = el('div'); const p = panel('Every car, and who answers for it', null, 'garage-people');
  host.append(formHost, p.panel); showFlash(formHost); loading(p.body);
  const d = await read('/api/garage/people');
  if (!alive(gen)) return;
  p.body.innerHTML = '';
  const rows = d.rows || [];
  if (!rows.length) { p.body.append(el('p', 'cap', 'No car is on the register.')); return; }
  /* #garage/people/<plate> comes from the car's page with that car ticked. */
  const asked = rows.find((r) => r.plate === sub);
  const picked = new Set(asked && may ? [asked.plate] : []);
  let who = asked ? 'all' : rows.some((r) => !r.person) ? 'none' : 'all'; let text = asked ? asked.plate : '';
  const nobody = rows.filter((r) => !r.person).length;
  p.body.append(el('p', 'cap', esc(nobody ? `${countOf(nobody, 'car')} of ${fmt(rows.length)} ${plural(nobody, 'has', 'have')} nobody yet.` : `All ${fmt(rows.length)} cars have somebody.`)));

  const bar = el('div', 'gr-bar');
  bar.innerHTML = `<input type="search" aria-label="Find a car or a person" placeholder="Find a car or a person" value="${esc(text)}">`
    + `<div class="chips"><button type="button" class="chip" data-who="none">Nobody yet</button><button type="button" class="chip" data-who="all">Every car</button></div>`
    + (may ? '<button type="button" class="btn" data-tick>Tick all shown</button>' : '');
  const tHost = el('div'); p.body.append(bar, tHost);
  const shown = () => rows.filter((r) => (who === 'all' || !r.person)
    && (!text || [r.plate, r.make, r.model, r.person].join(' ').toLowerCase().includes(text.toLowerCase())));
  let sync = () => {};
  const draw = () => {
    bar.querySelectorAll('[data-who]').forEach((b) => { b.classList.toggle('on', b.dataset.who === who); b.setAttribute('aria-pressed', String(b.dataset.who === who)); });
    tHost.innerHTML = '';
    const list = shown();
    if (!list.length) { tHost.append(el('p', 'cap', 'No car matches that.')); return; }
    foldRows(tHost, tableFrom([...list], [
      { label: 'Car', key: 'plate', render: (r) => (may ? `<label class="gr-tick"><input type="checkbox" data-plate="${esc(r.plate)}"${picked.has(r.plate) ? ' checked' : ''}><span class="sr">Choose</span></label> ` : '')
        + `<a class="ent" href="${href('vehicle', r.plate, 'garage')}">${esc(r.plate)}</a>` },
      { label: 'Model', key: 'model', render: (r) => esc([r.make, r.model].filter(Boolean).join(' ') || 'not on file') },
      { label: 'Responsible', key: 'person', render: (r) => (r.person ? `${esc(r.person)}<div class="dim">${r.from_day ? `since ${esc(dayStr(noon(r.from_day)))}` : 'first day not given'}</div>` : off(noName('nobody yet'))) },
    ], { sortable: true, sortId: 'gpeople', cards: true, cardLead: 'plate' }),
    { shown: text ? list.length : matchMedia('(max-width:560px)').matches ? 8 : 25, total: list.length, noun: 'car', key: 'garage-people' });
  };
  bar.querySelector('input').oninput = (e) => { text = e.target.value.trim(); draw(); };
  bar.onclick = (e) => {
    const w = e.target.closest('[data-who]'); if (w) { who = w.dataset.who; draw(); return; }
    if (e.target.closest('[data-tick]')) { const l = shown(); const all = l.every((r) => picked.has(r.plate)); l.forEach((r) => (all ? picked.delete(r.plate) : picked.add(r.plate))); draw(); sync(); }
  };
  tHost.addEventListener('change', (e) => {
    const c = e.target.closest('[data-plate]'); if (!c) return;
    if (c.checked) picked.add(c.dataset.plate); else picked.delete(c.dataset.plate);
    sync();
  });
  draw();
  if (!may) return;

  const fp = panel('Set who is responsible', null, 'garage-assign'); formHost.append(fp.panel);
  const chosen = el('p', 'cap gr-chosen'); fp.body.append(chosen);
  const f = el('form', 'depform gr-form'); f.onsubmit = (e) => e.preventDefault(); fp.body.append(f);
  whoField(f);
  const people = d.people || [];
  const OTHER = '\u0000other'; const NOBODY = '\u0000nobody';
  const sel = select(f, 'Person', [{ code: '', label: 'Choose' }, ...people.map((x, i) => ({ code: String(i), label: x.name })),
    { code: OTHER, label: 'Somebody else' }, { code: NOBODY, label: 'Nobody' }], { key: 'person' });
  const other = input(f, 'Their name', { key: 'other' }); const otherW = other.closest('.depfield');
  sel.onchange = () => { otherW.hidden = sel.value !== OTHER; }; otherW.hidden = true;
  const from = input(f, 'From', { type: 'date', value: today(), key: 'from_day' });
  const why = input(f, 'Note', { key: 'note' });
  const line = saveLine(f, { label: 'Save', path: '/api/garage/person',
    check: () => [picked.size ? null : 'Tick at least one car.', sel.value ? null : 'Choose the person.',
      sel.value === OTHER && other.value.trim().length < 2 ? 'Write their name.' : null, from.value ? null : 'Give the first day.'].filter(Boolean),
    body: () => { const x = people[Number(sel.value)]; const plates = [...picked];
      return { ...(plates.length === 1 ? { plate: plates[0] } : { plates }), person: sel.value === NOBODY ? null : sel.value === OTHER ? other.value.trim() : x.name,
        user_id: sel.value === NOBODY || sel.value === OTHER ? null : x.user_id ?? null, from_day: from.value, note: why.value.trim() || null }; },
    done: () => { const n = sel.value === NOBODY ? 'Nobody' : sel.value === OTHER ? other.value.trim() : people[Number(sel.value)].name;
      flash = `${n} ${n === 'Nobody' ? 'is' : 'is now'} responsible for ${countOf(picked.size, 'car')}, from ${dayStr(noon(from.value))}.`; redraw(); } });
  sync = () => {
    const l = [...picked];
    chosen.textContent = l.length ? `${countOf(l.length, 'car')}: ${l.slice(0, 6).join(', ')}${l.length > 6 ? ` and ${fmt(l.length - 6)} more` : ''}.` : 'Tick the cars in the list below.';
    line.save.textContent = l.length > 1 ? `Save for ${countOf(l.length, 'car')}` : 'Save';
  };
  sync();
}

const TABS = { visits: tabVisits, repeats: tabRepeats, costs: tabCosts, garages: tabGarages, people: tabPeople, history: tabHistory };
/* `sub` is the third part of the address: the visits shown, the months, or a
   car. The desktop leaves it in state.sub; the phone shell hands it over. */
export async function renderGarage(root, param, sub = state.sub) {
  const gen = currentGen();
  const tab = TABS[param] ? param : 'visits';
  root.innerHTML = ''; // the phone shell leaves its waiting blocks in here
  root.append(tabBar(GARAGE_TABS, tab, (t) => href('garage', t === 'visits' ? null : t)));
  const body = el('div', 'stack'); root.append(body);
  const draw = async () => {
    body.innerHTML = '';
    await TABS[tab](body, gen, () => { if (alive(gen)) draw().catch((e) => body.append(note(`Could not be read again: ${e.message}`, 'err'))); }, sub);
  };
  await draw();
  if (alive(gen)) pageFoot({ basis: 'What our own people recorded. Nothing here is written by a tracker, a booking or Tesla.', colophon: ['Garage records'] }, root);
}

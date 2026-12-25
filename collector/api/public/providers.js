/* Provider fields (#providers) — what each provider's API sends, which of it
   we store, and which endpoints are refusing.
   ──────────────────────────────────────────────────────────────────────────
   Every collector maps a chosen part of an answer into columns and drops the
   rest at the door. That decision was made once, per provider, and was not
   visible anywhere. This page is the audit of it, from the daily check's own
   record (src/probe.js, src/provider_fields.js).

   Rebuilt 2026-12-25 (the UI audit of 2026-12-24, docs/MASTER-PLAN.md side
   stage). It was 31 panels and 15,800 pixels under a figure, "fields we are
   not keeping", that was decided by the spelling of a name. In order now: what
   happened on the last check; the money, line by line, because that is what
   finance opens it for; the endpoints by provider with a total; the ones that
   refused, each with the true reason; then every field, one provider at a time
   and closed until somebody opens it. Where a field is, and whether an answer
   was an answer, is decided on the server, once. */

import { fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, note, pill, dtStr, dateStr, pct,
  sourceLabel, countOf, plural, andList, foldRows, glance, glanceBand, bandTiles,
  absenceBand, pageFoot, swatch } from './ui.js';
import { api, href, store } from './data.js';
import { dubaiDay } from './tz.js';
/* ANS: the page's answer line and Act-on strip (answers.js). */
import { answer } from './answers.js';
import { personalField, typeWord } from './field_words.js';

const mark = (p) => `${swatch(p)} `;
const fleetOf = (s) => (s.fleet ? sourceLabel(s.fleet) : '');
/* "Bolt company earnings, Ecosine". The address the collector asks is on the
   hover, for the person who has to find it in the code. */
const nameOf = (s) => `${s.endpoint_name || s.endpoint}${s.fleet ? `, ${fleetOf(s)}` : ''}`;
const withCode = (s) => `<span title="${esc(`${s.provider} ${s.surface}`)}">${esc(nameOf(s))}</span>`;
const sum = (rows, k) => rows.reduce((a, r) => a + (+r[k] || 0), 0);
/* Answered with a record, and answered at all. An endpoint that answers with
   nothing in it is not "responding with data", and is not refusing either. */
const sentData = (s) => s.outcome === 'data';
const answered = (s) => sentData(s) || s.outcome === 'empty';
const STATE = {
  stored: { word: 'Stored', why: 'held in a column of ours, or read from the original record by a page' },
  record: { word: 'Original record only', why: 'kept inside the original record; no page reads it' },
  /* "Fields not stored", the tile, counts this one and the one above. The two
     words stood on one page for two counts: 114 on the tile, 7 in the table
     under the same name (the review of 2026-12-25). */
  no: { word: 'Not kept', why: 'nothing of it is kept, not even in the original record' },
};

export async function renderProviders(root) {
  root.innerHTML = '';
  loading(root);
  const d = await api('/api/probe/results');
  root.innerHTML = '';
  if (!d.surfaces.length) {
    answer(root, 'providers', { asked: [] });
    root.append(note('No provider has been checked yet. The daily check runs in the collector, where the logins are; '
      + 'opening a page never asks a provider. Start one on the Settings page, or wait for tomorrow’s.'));
    return;
  }
  const live = d.surfaces.filter((s) => !s.retired);
  const unset = live.filter((s) => s.surface === '(not configured)');
  const ends = live.filter((s) => !s.check && s.surface !== '(not configured)');
  const checks = live.filter((s) => s.check);
  const old = d.surfaces.filter((s) => s.retired);
  const money = d.money_fields || [];
  const n = [...new Set(ends.map((s) => s.provider))].length;
  const data = { asked: ends, unset, money, last: d.last_probe };
  answer(root, 'providers', data);

  const AKB = glanceBand(root, unset.length ? `no login set for ${andList(unset.map((s) => sourceLabel(s.provider)))}` : `all ${fmt(n)} providers have a login set`);
  band(AKB, data);
  moneyTable(root, money);
  byProvider(root, ends, unset, old, checks);
  refused(root, ends);
  fields(root, ends);
  questions(root, checks);
  absence(root, ends, unset, d.last_probe);
}

function band(AKB, { asked, money, last }) {
  const ok = asked.filter(sentData);
  const blank = asked.filter((s) => s.outcome === 'empty');
  const no = asked.filter((s) => s.outcome === 'refused');
  const gone = asked.filter((s) => s.outcome === 'unreachable');
  const idle = asked.filter((s) => s.outcome === 'not_asked');
  const inRecord = sum(asked, 'record_n'), dropped = sum(asked, 'dropped_n');
  const off = money.filter((m) => m.state === 'record' || m.state === 'no');
  glance(AKB.tilesHost, bandTiles([
    { label: 'Responding with data', hero: true, value: `${fmt(ok.length)} of ${fmt(asked.length)}`, sub: `endpoints, over ${countOf(new Set(asked.map((s) => s.provider)).size, 'provider')}${blank.length ? `; ${fmt(blank.length)} sent nothing` : ''}` },
    { label: 'Refused or not reachable', value: fmt(no.length + gone.length),
      sub: no.length + gone.length ? `${fmt(no.length)} refused, ${fmt(gone.length)} not reachable` : idle.length ? 'every endpoint asked has answered' : 'every endpoint answered' },
    ...(idle.length ? [{ label: 'Not asked', value: fmt(idle.length), sub: idle.slice(0, 2).map((s) => `${sourceLabel(s.provider)} ${nameOf(s)}`).join('; ') }] : []),
    { label: 'Fields sent', value: fmt(sum(asked, 'sent_n')), sub: `${fmt(sum(asked, 'stored_n'))} of them stored` },
    { label: 'Fields not stored', value: fmt(inRecord + dropped), sub: `${fmt(inRecord)} are in the original record` },
    { label: 'Money fields on no page', value: fmt(off.length), sub: off.length ? [...new Set(off.map((m) => sourceLabel(m.provider)))].join(', ') : 'every amount sent is used' },
    last ? { label: 'Last check', value: dtStr(last), sub: 'once a day, by the collector' }
      : { label: 'Last check', na: 'the daily check has never run' },
  ]).tiles);
}

/* ── the money ─────────────────────────────────────────────────────────────
   Tips, tolls and fees sat in run-on lists of field names, so whether a line
   of the accounts CAN be filled for a provider was not on the page. */
function moneyTable(root, money) {
  const p = panel('Money fields: what reaches the books', 'What each provider sends, against the line it belongs to', 'prov-money');
  root.append(p.panel);
  if (!money.length) { p.body.append(note('No money field is listed for any provider.')); return; }
  const where = (m) => (m.state === 'stored' ? esc(m.where || '')
    : m.state === 'record' ? 'on no page yet' : m.state === 'no' ? 'nothing is kept' : `what it sends is not known${m.said ? `: ${esc(m.said.charAt(0).toLowerCase() + m.said.slice(1))}` : ''}`);
  p.body.append(tableFrom(money, [
    { label: 'Provider', key: 'provider', render: (m) => `${mark(m.provider)}${esc(sourceLabel(m.provider))}` },
    { label: 'Field', key: 'field', render: (m) => `<span class="wrap" title="${esc(m.keys.join(', ') || m.endpoint)}">${esc(m.field)}</span>` },
    { label: 'Line of the accounts', key: 'line', render: (m) => `<span class="wrap">${esc(m.line)}</span>` },
    { label: 'Stored', key: 'state', render: (m) => pill(m.state === 'stored' ? 'Stored' : m.state === 'record' ? 'Original record only' : m.state === 'no' ? STATE.no.word : 'Unknown', null, STATE[m.state]?.why) },
    { label: 'Where', key: 'where', render: (m) => `<span class="wrap">${where(m)}${m.fleets_with.length && m.fleets_without.length ? `; ${esc(andList(m.fleets_with.map(sourceLabel)))} only` : ''}</span>` },
  ], { cards: true }));
  const one = money.find((m) => m.fleets_with.length && m.fleets_without.length);
  /* Bolt's own portal is the second way in (src/sources/bolt.js); no other
     provider has one, so the sentence is Bolt's alone. */
  if (one) p.body.append(el('p', 'cap', `${sourceLabel(one.provider)} did not send ${andList(one.fleets_without.map(sourceLabel))}’s money fields here${
    one.provider === 'bolt' ? ': those amounts come from its portal' : ''}.`));
}

/* ── the endpoints, by provider ────────────────────────────────────────────── */
function byProvider(root, ends, unset, old, checks) {
  const p = panel('Endpoints by provider', 'One address a collector calls is one endpoint', 'prov-endpoints');
  root.append(p.panel);
  const rows = [...new Set(ends.map((s) => s.provider))].map((prov) => {
    const l = ends.filter((s) => s.provider === prov);
    return { prov, n: l.length, ok: l.filter(sentData).length, refused: l.filter((s) => s.outcome === 'refused').length,
      gone: l.filter((s) => s.outcome === 'unreachable').length, sent: sum(l, 'sent_n'), stored: sum(l, 'stored_n'), record: sum(l, 'record_n'), dropped: sum(l, 'dropped_n') };
  }).sort((a, b) => b.record + b.dropped - a.record - a.dropped);
  const tot = (k) => fmt(sum(rows, k));
  p.body.append(tableFrom(rows, [
    { label: 'Provider', key: 'prov', render: (r) => `${mark(r.prov)}<button type="button" class="src-open" data-prov="${esc(r.prov)}">${esc(sourceLabel(r.prov))}</button>` },
    { label: 'Endpoints', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'Responding with data', key: 'ok', num: true, render: (r) => fmt(r.ok) },
    { label: 'Refused', key: 'refused', num: true, render: (r) => fmt(r.refused) },
    { label: 'Not reachable', key: 'gone', num: true, render: (r) => fmt(r.gone) },
    { label: 'Fields sent', key: 'sent', num: true, render: (r) => (r.ok ? fmt(r.sent) : '<span class="ent-off" title="no endpoint sent a record, so what it sends is unknown">unknown</span>') },
    { label: 'Stored', key: 'stored', num: true, render: (r) => (r.ok ? fmt(r.stored) : '—') },
    { label: 'Original record only', key: 'record', num: true, render: (r) => (r.ok ? fmt(r.record) : '—') },
    { label: 'Not kept', key: 'dropped', num: true, render: (r) => (r.ok ? fmt(r.dropped) : '—') },
  ], { sortable: true, sortId: 'provends', cards: true, foot: { label: countOf(rows.length, 'provider'), n: tot('n'), ok: tot('ok'), refused: tot('refused'), gone: tot('gone'),
    sent: tot('sent'), stored: tot('stored'), record: tot('record'), dropped: tot('dropped') } }));
  p.body.addEventListener('click', (e) => { const b = e.target.closest?.('button[data-prov]'); if (b) open(b.dataset.prov); });
  if (unset.length) p.body.append(el('p', 'cap', `Not asked, because no login is set: ${andList(unset.map((s) => sourceLabel(s.provider)))}.`));
  if (checks.length) p.body.append(el('p', 'cap', `${countOf(checks.length, 'yes or no question')} asked beside these ${plural(checks.length, 'is', 'are')} listed further down.`));
  if (old.length) p.body.append(el('p', 'cap', `Not counted: ${countOf(old.length, 'answer')} from ${dateStr(old[0].probed_at)}, before each fleet was asked apart.`));
}

/* ── refused, or never reached ─────────────────────────────────────────────── */
function refused(root, ends) {
  const l = ends.filter((s) => !answered(s));
  if (!l.length) return;
  const p = panel(l.some((s) => s.outcome === 'not_asked') ? 'Refused, not reachable or not asked' : 'Refused or not reachable', 'What these would send is unknown, which is not the same as none', 'prov-refused');
  root.append(p.panel);
  p.body.append(tableFrom(l, [
    { label: 'Provider', key: 'provider', render: (s) => `${mark(s.provider)}${esc(sourceLabel(s.provider))}` },
    { label: 'Endpoint', key: 'endpoint_name', render: withCode },
    { label: 'What happened', key: 'said', render: (s) => `<span class="wrap" title="${esc(String(s.error || '').slice(0, 300))}">${esc(s.said)}</span>` },
    { label: 'Asked', key: 'probed_at', render: (s) => (s.probed_at ? dtStr(s.probed_at) : '—') },
  ], { sortable: true, sortId: 'refused', cards: true }));
  const c = el('p', 'cap');
  c.innerHTML = `Whether each source is still collecting: <a class="lnk" href="${href('sources')}">Collection health</a>.`;
  p.body.append(c);
}

/* ── every field, one provider at a time ───────────────────────────────────── */
let open = () => {};
function fields(root, ends) {
  const p = panel('Every field, endpoint by endpoint', 'Pick a provider, then open an endpoint', 'prov-fields');
  root.append(p.panel);
  const provs = [...new Set(ends.map((s) => s.provider))];
  const bar = el('div', 'chips'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Provider');
  const only = el('p', 'cap');
  only.innerHTML = `<label><input type="checkbox" id="pvUnkept" ${store.get('provUnkept') === '1' ? 'checked' : ''}> only the fields that are not stored</label>`;
  const host = el('div'); p.body.append(bar, only, host);
  let cur = provs.includes(store.get('provTab')) ? store.get('provTab') : provs[0];
  const draw = () => {
    bar.innerHTML = provs.map((x) => `<button type="button" class="chip${x === cur ? ' on' : ''}" data-prov="${esc(x)}" aria-pressed="${x === cur}">${mark(x)}${esc(sourceLabel(x))}</button>`).join('');
    host.innerHTML = '';
    ends.filter((s) => s.provider === cur).forEach((s) => host.append(endpoint(s, store.get('provUnkept') === '1')));
  };
  bar.addEventListener('click', (e) => { const b = e.target.closest('button[data-prov]'); if (b) { cur = b.dataset.prov; store.set('provTab', cur); draw(); } });
  only.querySelector('#pvUnkept').onchange = (e) => { store.set('provUnkept', e.target.checked ? '1' : ''); draw(); };
  open = (prov) => { cur = prov; store.set('provTab', prov); draw(); p.panel.scrollIntoView({ block: 'start' }); };
  draw();
}
function endpoint(s, unkeptOnly) {
  const d = el('details', 'pv-ep');
  const lost = (+s.record_n || 0) + (+s.dropped_n || 0);
  const head = s.outcome === 'data' ? `${countOf(s.sent_n, 'field')}, ${lost ? `${fmt(lost)} not stored` : 'all stored'}` : s.said;
  d.innerHTML = `<summary><b>${withCode(s)}</b> <span class="dim">${esc(head)}</span></summary>`;
  if (s.outcome !== 'data') {
    d.append(el('p', 'cap', s.outcome === 'empty' ? 'It answered and sent no record, so its fields are not known.' : 'What it would send is unknown, which is not the same as none.'));
    return d;
  }
  d.append(el('p', 'cap', `${countOf(s.record_count, 'record')} came back at ${dtStr(s.probed_at)}${s.described_n && s.described_n < s.record_count ? `; the first ${fmt(s.described_n)} were read` : ''}.`));
  const list = (s.fields || []).filter((f) => f.fill_pct && (!unkeptOnly || f.state !== 'stored'));
  const empties = (s.fields || []).filter((f) => !f.fill_pct);
  if (!list.length) { d.append(el('p', 'cap', unkeptOnly ? 'Every field it sends is stored.' : 'It answered and described no field.')); return d; }
  foldRows(d, tableFrom(list, [
    { label: 'Field', key: 'key', render: (f) => (canList(s, f)
      ? `<a class="ent" href="${href('providers', s.provider, s.surface)}/${encodeURIComponent(f.key)}"><code>${esc(f.key)}</code></a>` : `<code>${esc(f.key)}</code>`) },
    { label: 'Kind', key: 'type', render: (f) => esc(typeWord(f.type)) },
    { label: 'Filled', key: 'fill_pct', num: true, render: (f) => `<span class="pv-fill" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, +f.fill_pct || 0))}%"></i></span>${pct(f.fill_pct, 0)}` },
    { label: 'Distinct values', key: 'distinct_seen', num: true, render: (f) => (f.type === 'array' ? '—'
      : `<span title="${f.distinct_capped !== false ? 'every record read had a different one, so there are at least this many' : 'counted over the records read'}">${f.distinct_capped !== false ? 'at least ' : ''}${fmt(f.distinct_seen)}</span>`) },
    { label: 'Examples', key: 'values', render: (f) => examples(f) },
    { label: 'Stored', key: 'state', render: (f) => `${pill(STATE[f.state]?.word || 'Not known', null, STATE[f.state]?.why)}${f.state === 'stored' && f.where ? ` <span class="dim wrap">${esc(f.where)}</span>`
      : f.state === 'no' && f.where ? ` <span class="dim wrap">${esc(f.where)}</span>` : ''}` },
  ], { compact: true, sortable: true, cards: true, sortId: `pf-${s.provider}-${s.surface}` }),
  { shown: 12, total: list.length, noun: 'field', key: `pf-${s.provider}-${s.surface}` });
  if (empties.length) d.append(el('p', 'cap', `Always empty, so not counted: ${empties.map((f) => f.key).join(', ')}.`));
  return d;
}
/* An example only of a field that has a few kinds. A name, a plate or an id
   is one person's or one trip's, and the page needs none to say it exists. */
function examples(f) {
  if (f.values_withheld || personalField(f.key)) return '<span class="ent-off" title="one person’s or one trip’s, so no example is shown">not shown</span>';
  if (f.type === 'array') return '<span class="dim">a list of more fields</span>';
  if (!f.values) return `<span class="dim">many different ${f.type === 'number' ? 'numbers' : 'values (ids or text)'}</span>`;
  return `<span class="wrap">${f.values.map((v) => (v == null || v === 'null' ? '<span class="dim" title="sent, with nothing in it">(empty)</span>' : esc(v))).join(', ')}</span>`;
}
/* The page behind one field lists values from the records we stored, and can
   read only the top level of five tables' records. */
const canList = (s, f) => !!s.table && !f.key.includes('.') && f.type !== 'array' && f.state !== 'no' && !personalField(f.key) && !f.values_withheld;

/* ── the yes or no questions ───────────────────────────────────────────────── */
function questions(root, checks) {
  if (!checks.length) return;
  const p = panel('Yes or no, asked with the check', 'About a login or how far back a provider serves; no field is counted', 'prov-checks');
  root.append(p.panel);
  p.body.append(tableFrom(checks, [
    { label: 'Provider', key: 'provider', render: (s) => esc(sourceLabel(s.provider)) },
    { label: 'Fleet', key: 'fleet', absent: 'asked with one login', render: (s) => (s.fleet ? esc(fleetOf(s)) : 'one login') },
    { label: 'Question', key: 'q', render: (s) => `<span class="wrap" title="${esc(s.surface)}">${esc(s.check.ask)}</span>` },
    { label: 'Answer', key: 'a', render: (s) => (s.check.answer ? pill(s.check.answer) : `<span class="wrap">${esc(s.said)}</span>`) },
    { label: 'Why', key: 'w', render: (s) => (s.check.why ? `<span class="wrap">${esc(s.check.why)}</span>` : '—') },
    { label: 'Asked', key: 'probed_at', render: (s) => dtStr(s.probed_at) },
  ], { cards: true }));
}

function absence(root, ends, unset, last) {
  const l = ends.filter((s) => s.outcome === 'refused' || s.outcome === 'unreachable');
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'What a refused endpoint would send', hl: l.length > 0, fig: l.length ? countOf(l.length, 'endpoint') : null, none: 'None refused',
      why: l.length ? 'Its fields are unknown, not none.' : 'No endpoint refused or was out of reach.' },
    { label: 'Fields past the records read', fig: null, none: 'Not seen',
      why: 'The check reads 300 records of each answer. A later field is not here.' },
    { label: 'Providers not asked', fig: unset.length ? countOf(unset.length, 'provider') : null, none: 'None',
      why: unset.length ? 'No login is set for them, so nothing here says what they offer.' : 'Every provider has a login and was asked.' },
  ]);
  pageFoot({ colophon: ['the daily check', last ? dtStr(last) : 'never run'] }, root);
}

/* ── one field's values ────────────────────────────────────────────────────
   `#providers/<provider>/<endpoint>/<key>`. Whether a field is worth a column
   is decided by looking at what is in it. */
export async function renderProviderField(root, provider, surface, key) {
  root.innerHTML = '';
  loading(root);
  const d = await api('/api/probe/results').catch(() => ({ surfaces: [] }));
  const s = d.surfaces.find((x) => x.provider === provider && x.surface === surface) || null;
  const f = s && (s.fields || []).find((x) => x.key === key);
  root.innerHTML = '';
  const crumb = el('p', 'cap');
  crumb.innerHTML = `<a class="lnk" href="${href('providers')}">Provider fields</a> / <b>${esc(sourceLabel(provider))}, ${esc(s ? nameOf(s) : surface)}</b> / <code>${esc(key)}</code>`;
  root.append(crumb);
  const p = panel(`${key}`, 'The values this field takes in the stored records, most common first');
  root.append(p.panel);
  if (f) p.body.append(el('p', 'cap', `${STATE[f.state]?.word || 'Not known'}${f.where ? `: ${f.where}` : ''}. Filled in ${pct(f.fill_pct, 0)} of the records read.`));
  const box = el('div'); p.body.append(box);
  if (personalField(key)) {
    box.append(note(`This is one person’s or one trip’s, so its values are not shown. The last check saw ${f ? countOf(f.distinct_seen, 'different one') : 'it, and did not count them'}.`));
    return;
  }
  /* The list is read from the records of five tables, at their top level.
     Asked for a field inside another one, or for an endpoint whose records are
     kept elsewhere, it answered nothing, and the page said that no stored
     record carries the field, which was false. */
  if (s && (!s.table || key.includes('.'))) {
    box.append(note(f && f.state === 'no' ? 'Nothing of this field is kept, so there is no value to list.'
      : 'This page lists only fields at the top of a trip, position, alert or driver record. This one is kept deeper, so it cannot be listed here.'));
    return;
  }
  loading(box);
  const to = dubaiDay();
  const from = dubaiDay(new Date(Date.now() - 364 * 864e5));
  let rows;
  try {
    rows = await api(`/api/schema/raw-values?${new URLSearchParams({ key, table: s?.table || 'trip', platform: provider, from, to })}`);
  } catch (e) {
    box.innerHTML = '';
    box.append(note(`Could not read the values: ${e.message}`, 'err'));
    return;
  }
  box.innerHTML = '';
  if (!rows.length) {
    box.append(note(`No stored ${sourceLabel(provider)} record between ${dateStr(from)} and ${dateStr(to)} carries this field.`));
    return;
  }
  const total = rows.reduce((a, r) => a + (+r.n || 0), 0);
  box.append(tableFrom(rows, [
    { label: 'Value', key: 'value',
      render: (r) => (r.value == null || r.value === ''
        ? '<span class="ent-off" title="present in the record and empty">(empty)</span>'
        : `<span class="wrap">${esc(String(r.value).slice(0, 120))}</span>`) },
    { label: 'Records', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'Share', key: '_s', num: true,
      sortValue: (r) => (total ? (r.n / total) * 100 : null),
      render: (r) => pct(total ? (r.n / total) * 100 : 0, 1) },
  ], { sortable: true, sortId: 'rawvals', defaultSort: { key: 'n', dir: 'desc' }, foot: { label: countOf(rows.length, 'value'), n: fmt(total), _s: '100%' } }));
  box.append(el('p', 'cap', `Stored records, ${dateStr(from)} to ${dateStr(to)}${rows.length >= 60 ? '; the 60 commonest values' : ''}.`));
}

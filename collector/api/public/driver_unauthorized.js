/* A DRIVER'S UNAUTHORIZED TRIPS TAB (#driver/<id>/unauthorized).
   ═══════════════════════════════════════════════════════════════════════════
   Asked for in these words: "we can get the unauthorized trips on the time and
   date and we can match who drove that car using uber and put it on their
   profile along with another tab of all unauthorized trips".

   An unauthorized trip is, by definition, a journey no booking explains, so no
   record names its driver. Every name here is an INFERENCE, and naming the
   wrong person accuses an innocent employee of theft. Four rules follow:

   1. TWO LISTS, NEVER ONE COUNT. A journey this driver alone is linked to and
      a journey he is one of several possible drivers for are two different
      claims. They have two panels, and the second is never added to the first.
   2. AN EMPTY TAB IS NOT A CLEAN RECORD. How many days the seat sensors watched
      his cars stands in the first row of tiles, because it limits every count
      below it. Where they watched none, every figure is absent with that reason.
   3. THE STRENGTH OF THE LINK IS ON THE SCREEN, beside every journey, in the
      same words as every other page (ui.js TIER_LABEL). It has no colour: a
      colour would rank people by suspicion.
   4. A FAILED REQUEST SAYS SO. An answer this page cannot read is a failure of
      the request and never "no journey found": a bare [] once exonerated every
      driver in writing.

   REWRITTEN 2026-12-25 against the audit of 2026-12-24 (eight issues). The tab
   printed the field names of its own API ("attribution_tier", "the
   reconciler"), five tiles named after rules, a money figure that read as a
   debt followed by a paragraph saying it was not one, a 90-word paragraph on
   every row, pairs of raw coordinates, and one man in two spellings, which read
   as two men. The paragraph is still there, whole, behind "The check in full",
   with the one name; the row says the same measurement in one line.

   It has its own file because the driver page is 4,900 lines and three pieces of
   work edit it at once. */
import { el, esc, panel, empty, loading, tableFrom, note, entity, money, statement, countOf, plural, fmt, dayStr, timeStr, tripTime,
  glance, glanceBand, bandTiles, pageFoot, SEG_SOURCES, TIER_LABEL, TIER_SHORT, TIER_STRENGTH } from './ui.js';
import { qAll, href, windowLabel } from './data.js';
import { ridesOf } from './unbooked.js';
import { OPS } from './terms.js';
import { evidenceLine, whyLine, placeText, seenBy, LEVEL_MEANS } from './unauthorized_words.js';

const LINKED = ['handover', 'bracketed', 'last_trip', 'sole_custodian'];
const day = (iso) => dayStr(`${String(iso).slice(0, 10)}T12:00:00`);
const sum = (rows, k) => rows.reduce((a, r) => a + (r[k] == null ? 0 : Number(r[k])), 0);

/* ONE PERSON, ONE NAME. The server's sentence quotes the name as the trip that
   it rests on spelled it, so the page about one man said that the last trip was
   somebody with a shorter name. Where that record is one of this person's own
   accounts, the sentence carries the name at the top of the page. Any other
   person's name is left exactly as it was written. */
export function oneName(text, r, driver) {
  let s = String(text || '');
  const mine = new Set((driver?.ids || []).map(String));
  for (const c of [r.attribution_last_uber_driver, ...(r.attribution_candidates || [])]) {
    if (c?.name && driver?.name && mine.has(String(c.id)) && c.name !== driver.name) s = s.split(c.name).join(driver.name);
  }
  return s;
}

/* An area, and the coordinates on hover for whoever needs the spot. */
const end = (place, lat, lng) => {
  const area = placeText(place); const at = lat == null || lng == null ? null : `${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}`;
  if (area) return `<span${at ? ` title="${esc(at)}"` : ''}>${esc(area)}</span>`;
  return at ? `<span class="dim" title="${esc(`${at}. No booking has ever named this spot.`)}">${OPS.UNNAMED_AREA}</span>` : `<span class="dim">${OPS.NO_AREA}</span>`;
};
const fromTo = (r) => `${end(r.start_place, r.start_lat, r.start_lng)} <span class="dim">→</span> ${end(r.end_place, r.end_lat, r.end_lng)}`;

const linkCell = (r) => (TIER_STRENGTH[r.attribution_tier]
  ? `<b>${esc(TIER_STRENGTH[r.attribution_tier])}</b><div class="dim">${esc(TIER_SHORT[r.attribution_tier])}</div>`
  : esc(TIER_LABEL[r.attribution_tier] || 'Not recorded'));

function evidenceCell(r, driver) {
  const status = (r.candidate_statuses || []).filter((s) => s?.status);
  const small = [whyLine(r),
    r.clock_skew_min != null ? `This car’s tracker clock was ${countOf(Math.round(r.clock_skew_min), 'minute')} behind, so no booking can be compared with it by time` : null,
    status.length ? `Uber’s own status when it began: ${status.map((s) => `${(driver?.ids || []).map(String).includes(String(s.id)) ? driver.name : s.name} ${String(s.status).toLowerCase()}`).join(', ')}` : null,
    r.elsewhere ? 'Another sensor’s record of this ride names this driver alone' : null].filter(Boolean);
  return `<div class="wrap" style="min-width:24ch">${esc(evidenceLine(r))}${small.map((s) => `<div class="dim">${esc(s)}</div>`).join('')}`
    + `<details><summary class="dim" style="cursor:pointer">The check in full</summary><div class="dim" style="max-width:56ch">${
      esc(oneName(r.attribution_evidence, r, driver) || 'No working was recorded for this name. That is a fault: a name must never stand without one.')}</div></details></div>`;
}

const table = (rows, driver, { shared = false, sortId }) => tableFrom(rows, [
  { label: 'Started', key: 'started_at', render: (r) => `${tripTime(r.plate, r.started_at)}<div class="dim">${r.ended_at ? `to ${esc(timeStr(r.ended_at))}` : 'end not recorded'}${
    r.duration_min == null ? '' : ` · ${fmt(r.duration_min)} min`}</div>` },
  { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
  shared
    /* Every candidate, one per line and in the order sent, which is by name:
       any other order would be read as a ranking. */
    ? { label: 'Possible drivers', key: 'attribution_candidate_count', render: (r) => (r.attribution_candidates || []).map((x) =>
      `<div>${entity('driver', x.id, (driver?.ids || []).map(String).includes(String(x.id)) ? driver.name : x.name)}</div>`).join('') || '<span class="ent-off">nobody on record</span>' }
    : { label: 'Link', key: 'attribution_tier', sortValue: (r) => LINKED.indexOf(r.attribution_tier), render: linkCell },
  { label: 'Evidence', key: 'attribution_evidence', render: (r) => evidenceCell(r, driver) },
  { label: 'From → to', key: 'start_place', sortValue: (r) => placeText(r.start_place), render: fromTo },
  { label: 'Distance', key: 'distance_km', num: true, render: (r) => (r.distance_km == null ? '<span class="ent-off">not measured</span>' : `${fmt(r.distance_km, 1)} km`) },
  { label: 'Estimated lost revenue', key: 'forgone_aed', num: true, render: (r) => (r.forgone_aed == null
    ? `<span class="ent-off">${r.distance_km == null ? 'no distance' : 'no rate'}</span>` : money(r.forgone_aed)) },
  { label: 'Seen by', key: 'source', render: (r) => { const s = seenBy(r); return `<div class="wrap" style="min-width:18ch">${esc(s.text)}${s.of ? `<div class="dim">${esc(s.of)}</div>` : ''}</div>`; } },
], { sortable: true, sortId, defaultSort: { key: 'started_at', dir: 'desc' }, cards: true, cardLead: 'started_at',
  /* The row opens the journey, where the case for and against it is argued in
     full. A name that leads nowhere is a name nobody can check. */
  onRow: (r) => { location.hash = href('segment', r.plate, r.started_at, r.source ? { source: r.source } : null); } });

export async function tabUnauthorized(root, id, prof) {
  const p = panel('How this driver was linked', 'No booking means no record of who drove. Each link is a rule, not proof.', 'du-link');
  root.append(p.panel); loading(p.body);
  let res;
  try { res = await qAll('/api/driver/unauthorized', { id }); } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    p.body.innerHTML = '';
    p.body.append(note('The list could not be loaded just now. This says nothing about whether this driver has any: the request failed.', 'warn'));
    return;
  }
  /* A 200 carrying the wrong body is a failure, not a measured emptiness. */
  if (!res || !res.attributed || !res.attributed.rows || !res.coverage) {
    p.body.innerHTML = '';
    p.body.append(note('The list came back in a form this page cannot read, so nothing was loaded. This says NOTHING about whether this driver '
      + 'has any: the request failed. Try again.', 'warn'));
    return;
  }
  const att = res.attributed; const cand = res.also_a_candidate || { rows: [], total: 0 }; const cov = res.coverage;
  const driver = { ...res.driver, name: prof?.driver?.name || prof?.name || res.driver?.name };
  /* A RIDE ONCE. One ride of a car with FMS is normally two records, and with
     CABMAN three. The server marks the one that stands for the ride
     (counts_once, the rule of every combined figure); ridesOf() keeps that rule
     and says where two records of one ride disagree about the driver. */
  const rides = ridesOf(res).map((x) => ({ ...x.anchor, elsewhere: x.anchor._side === 'candidate' && x.mixed })).filter((r) => r.counts_once !== false);
  const mine = rides.filter((r) => r._side === 'named'); const shared = rides.filter((r) => r._side === 'candidate');
  const proven = mine.filter((r) => r.attribution_tier === 'bracketed');
  const km = sum(mine, 'distance_km'); const aed = sum(mine, 'forgone_aed'); const rate = res.value?.aed_per_km;
  const n = (k) => att.by_tier?.[k] || 0;
  const cars = cov.plates_held; const nothing = cov.days_with_data === 0;
  const span = cov.first_day && cov.last_day ? (cov.first_day === cov.last_day ? day(cov.first_day) : `${day(cov.first_day)} to ${day(cov.last_day)}`) : null;
  const onCars = cars ? `on the ${countOf(cars, 'car')} this driver had` : 'on this driver’s cars';

  /* ── the tiles ─────────────────────────────────────────────────────────
     With no day watched, the old row printed five counts of 0 and "AED 0",
     a measurement nobody took. Every tile is then absent with the reason. */
  const holder = el('div'); const AKB = glanceBand(holder, windowLabel()); p.panel.before(AKB.band);
  const why = cars === 0 ? 'this driver had no car in this period, so there was nothing to watch'
    : `no seat sensor watched ${cars ? `the ${countOf(cars, 'car')} this driver had` : 'this driver’s cars'} in this period, so nothing was looked at`;
  const tiles = [
    { label: 'Journeys linked to this driver', key: 'unauth-attributed', value: fmt(att.total), hero: true,
      sub: att.total ? [...(n('handover') ? [['handover', 'by a handover']] : []), ['bracketed', 'proven by trip times'], ['last_trip', 'last driver on the car'], ['sole_custodian', 'only driver of the car that day']]
        .map(([k, w]) => `${fmt(n(k))} ${w}`).join(' · ') : 'none in this period, on the days that were watched' },
    { label: 'Days the seat sensor watched', key: 'unauth-days', value: cov.days_with_data == null ? '—' : `${fmt(cov.days_with_data)} of ${fmt(cov.days_in_window)}`,
      sub: `${span ? `${span}, ` : ''}${cars ? countOf(cars, 'car') : 'this driver’s cars'}` },
    { label: 'Estimated lost revenue', key: 'unauth-lost', value: mine.length && rate != null ? money(aed, 'AED', 0) : null,
      ...(mine.length ? (rate == null ? { na: 'no booking in this period carries both a fare and a distance, so there is no rate' } : {}) : { na: 'no journey is linked to this driver' }),
      sub: `estimate, not owed: ${money(rate)}/km` },
    { label: 'Distance with passenger, no booking', key: 'unauth-km', value: mine.length && km ? `${fmt(km, 1)} km` : null,
      ...(mine.length ? (km ? {} : { na: 'no distance was measured on these journeys' }) : { na: 'no journey is linked to this driver' }),
      sub: `${fmt(sum(proven, 'distance_km'), 1)} km of it on proven journeys` },
    { label: 'Shared with other drivers', key: 'unauth-candidate', value: fmt(cand.total), sub: cand.total ? 'not counted in any figure here' : 'none in this period' },
  ];
  glance(AKB.tilesHost, bandTiles(nothing ? tiles.map((t) => ({ label: t.label, key: t.key, na: why })) : tiles).tiles);

  /* ── how the count is made up ──────────────────────────────────────────── */
  p.body.innerHTML = '';
  if (nothing) p.body.append(note(`${why[0].toUpperCase()}${why.slice(1)}. This is not a clean record.`, 'warn'));
  else {
    p.body.append(statement([
      ...LINKED.filter((k) => k !== 'handover' || n(k)).map((k) => ({ label: k === 'sole_custodian' ? `${TIER_LABEL[k]} (inferred)` : TIER_LABEL[k], value: fmt(n(k)), note: LEVEL_MEANS[k] })),
      { kind: 'total', label: 'Journeys linked to this driver', value: fmt(att.total) },
      { kind: 'of', label: 'Shared with other drivers, not counted above', value: fmt(cand.total), note: LEVEL_MEANS.ambiguous },
    ]));
    const gap = (cov.days_in_window || 0) - (cov.days_with_data || 0);
    if (gap > 0) {
      const c = note(`The seat sensors watched ${fmt(cov.days_with_data)} of the ${countOf(cov.days_in_window, 'day')}${span ? ` (${span})` : ''}. `
        + `The other ${countOf(gap, 'day')} ${plural(gap, 'was', 'were')} not watched, so nothing here says anything about ${plural(gap, 'it', 'them')}.`, 'warn');
      c.dataset.fx = 'keep'; p.body.append(c);
    }
    if (mine.length && rate != null) {
      p.body.append(el('p', 'cap', esc(`Estimated lost revenue: the distance at the fleet’s own ${money(rate)} per km in this period. ${
        money(sum(proven, 'forgone_aed'), 'AED', 0)} of it is on proven journeys, ${money(aed - sum(proven, 'forgone_aed'), 'AED', 0)} on the others. Nobody owes it.`)));
    }
    if (cov.by_source) {
      p.body.append(el('p', 'cap', esc(`Days watched by each sensor record: ${SEG_SOURCES.filter((k) => cov.by_source[k]).map((k) =>
        `${cov.by_source[k].label || k} ${fmt(cov.by_source[k].days_with_data || 0)}`).join(', ')}.`)));
    }
  }

  /* ── the journeys this driver is linked to ─────────────────────────────── */
  const a = panel('Journeys linked to this driver', `${countOf(att.total, 'ride')}, each once. Click one for everything we know about it.`, 'du-list');
  root.append(a.panel);
  if (mine.length) a.body.append(table(mine, driver, { sortId: 'dunauth' }));
  else {
    /* Three different absences, three different sentences: a single "none
       found" would read as a clean record, and on two it is not one. */
    empty(a.body, nothing ? 'Nothing was looked at in this period, so there is nothing to list. This is not a clean record.'
      : cand.total ? `No journey is linked to this driver alone. He is one of several possible drivers on ${countOf(cand.total, 'journey')}, listed below, and that is not the same thing.`
        : cov.days_with_data == null ? 'No journey is linked to this driver. How many days the seat sensors watched could not be measured, so this says nothing about the days they did not.'
          : `No journey is linked to this driver on the ${fmt(cov.days_with_data)} of ${countOf(cov.days_in_window, 'day')} the seat sensors watched ${onCars}.`);
  }
  if (res.truncated) {
    a.body.append(el('p', 'cap', esc(`The counts above cover the whole period. The lists hold the newest ${fmt((att.rows || []).length + (cand.rows || []).length)} sensor records, `
      + 'so the lists, the distance and the money can be short. Choose a shorter period to see every journey.')));
  }
  a.body.append(el('p', 'cap', `A ride recorded by two sensors is one line here. <a class="lnk" href="${esc(href('segments', null, null, { each: 1 }))}">Every record of every sensor</a>`));

  /* ── the journeys he is one of several possible drivers for ────────────── */
  const c = panel('Shared with other drivers', 'More than one driver had the car that day. Nobody is accused here.', 'du-shared');
  root.append(c.panel);
  if (shared.length) {
    const w = note('Every possible driver is listed and none is chosen. Do not add these to the journeys above.', 'warn'); w.dataset.fx = 'keep';
    c.body.append(w, table(shared, driver, { shared: true, sortId: 'dunauthc' }));
  } else {
    empty(c.body, nothing ? 'Nothing was looked at in this period.' : 'None. On every journey with no booking on this driver’s cars, the record points to one driver.');
  }
  const from = res.status_feed?.history_from;
  c.body.append(el('p', 'cap', esc(from ? `Uber’s own driver status is kept from ${day(from)}. It can support a link; it never makes one.`
    : 'Uber’s own driver status is not kept yet, so nothing here can be compared with it.')));
  pageFoot({ colophon: [windowLabel(), nothing ? 'no seat sensor watched' : cov.days_with_data != null && cov.days_in_window != null
    ? `${fmt(cov.days_with_data)} of ${fmt(cov.days_in_window)} days watched` : 'days watched not measured'] }, root);
}

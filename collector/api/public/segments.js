/* Unauthorized trips, as pages you can send someone.
   ──────────────────────────────────────────────────────────────────────────
   This replaces four click paths that all opened the same modal — a day bar, a
   verdict slice, a vehicle bar and a table row — none of which had an address.
   "This car carried a passenger with no booking behind it" is the most serious
   thing this product says about anyone, and until then the only way to share
   it was a screenshot.

   Two pages:
     #segments[/<kind>/<value>]  the full list, with its own filters
     #segment/<plate>/<started>  one journey and everything around it

   The evidence page shows the neighbours, not just the nearest booking. That
   is the difference between "no booking within 15 minutes" and "here is every
   booking this car and this driver had within the hour, judge for yourself".

   REWRITTEN 2026-12-25 (the audit of 2026-12-24, twelve issues on #segments).
   What was wrong, as measured on production:
     - the headline said 915 journeys and the list under it 1,137 rows, because
       the list printed a ride once per sensor record. It now asks for
       ?once=1 and tags a ride two sensors saw; every record of every sensor is
       one click away (#segments?each=1), as the operator ruled on 2026-09-23;
     - ten tiles, two of them the same count; the five levels printed three
       times (chips, a bar chart of journeys, a bar chart of km);
     - the reader was shown the matcher's own words: rung, ladder, custodian,
       sensor_suspect, attribution_tier, <trip id>, N min;
     - the largest group rests on the fleet's own rule and was drawn with the
       same weight as the group a driver's trip times prove.
   So: four tiles, one table of levels with what each rests on, a strength word
   (Proven, Rule, Inferred) beside every name, and plain reasons counted per
   journey. The words live in ./unauthorized_words.js for every page. */

import { empty, fmt, areaChart, hbars, gapBars } from './charts.js';
import { el, esc, panel, loading, tableFrom, note, entity, pill, timeStr, dayStr, dateStr, money, custody, verdict, foldRows,
         sourceLabel, countOf, plural, asList, noneChosen,
         trackerState, trackerSpeed, stillNote, UBER_FARE_WHY,
         segSourceLabel, bySourceLine, glance, glanceBand, bandTiles, absenceBand, pageFoot, sourceToken, TIER_LABEL, TIER_STRENGTH } from './ui.js';
import { q, qAll, api, href, state, windowLabel, alive, currentGen } from './data.js';
import { OPS } from './terms.js';
import { hides, NOT_SHOWN } from './access.js';
import { VERDICT, VERDICT_ORDER, verdictLabel, reasonOf, reasonCounts, whyLine, evidenceLine, seenBy, placeText,
         LEVELS, LEVEL_MEANS, ONE_NAME, lostRevenue, blindLine, stuckCars, inDoubt, platformsOf } from './unauthorized_words.js';

/* A classification is an outline chip, and only "Unauthorized" keeps the
   negative token — as text, never as a fill. */
const vTag = (v) => (`<span class="pill"${v === 'unauthorized' ? ' style="color:var(--sem-neg)"' : ''}>${esc(verdictLabel(v))}</span>`);

/* ═══ WHO WAS LIKELY DRIVING, WHEN NOBODY BOOKED THE JOURNEY ════════════════
   Asked for in these words: "we can get the unauthorized trips on the time and
   date and we can match who drove that car using uber ... along with another
   tab of all unauthorized trips".

   A handover day names two people for one journey that had one driver, and an
   operator holding two names has an accusation he cannot act on. So
   /api/unauthorized/attributed runs the five attribution levels whose SQL and
   whose measurements live in api/unauthorized_sql.js; nothing is decided here.
   Every name is an INFERENCE: nobody booked the journey, so no booking names
   its driver. This page keeps the strength of each claim impossible to miss
   and impossible to average away:

     - the STRENGTH is printed beside every name, in words, never in a colour:
       a green tag beside a person reads as "confirmed" and an amber one as
       "suspicious", which would rank people by how much the product suspects
       them;
     - the table of levels is printed ABOVE the list, so a reader knows what
       the page is before he reads a name;
     - several possible drivers are ALL printed, joined by "or", never a
       likeliest one;
     - where nobody is on record the page says so. It never offers the car's
       usual driver or the nearest booking's driver, which is exactly the
       plausible name a reader would take for an answer. */
const isFirm = (t) => ONE_NAME.includes(t);

/* `tier`, `who` and `each` ride in the address's QUERY STRING rather than in a
   path slot: the router's KINDS list (verdict|plate|day|driver) lives in
   app.js, and a filter that dies on reload is what this page exists to end. */
const hashQ = (k) => new URLSearchParams(location.hash.split('?')[1] || '').get(k);

/* Keyed on the PARSED instant, not on the string: /api/segments and
   /api/unauthorized/attributed are two responses, and a timestamp that ends in
   `Z` on one and `+00:00` on the other would silently match nothing. And on
   the PROVIDER: a journey is (source, plate, started_at) since
   sql/schema_v85.sql, so an FMS journey and an FMS live count can start at the
   same second on one car. A row with no source is CABMAN's. */
const segKey = (r) => `${r.source || 'cabman'}|${r.plate}|${Date.parse(r.started_at)}`;
const segHref = (r) => href('segment', r.plate, r.started_at, r.source ? { source: r.source } : null);

/* The attribution fields, named rather than spread wholesale: `clock_skew_min`
   is deliberately not here, because /api/segments computes its own and the
   warning about clocks is built from that one. */
const ATT_FIELDS = ['attribution_tier', 'attribution_candidates', 'attribution_candidate_count',
  'attribution_candidate_keys', 'attribution_evidence', 'attribution_responsible',
  'attribution_last_trip_gap_min', 'attribution_last_uber_driver',
  'bracket_before_min', 'bracket_after_min',
  'custodian_count', 'unnamed_custodian_count', 'clock_skew_basis',
  'candidate_statuses', 'nearest_booking', 'status_note',
  'forgone_aed', 'aed_per_km', 'rate_basis'];

/* THE LIKELY DRIVER, as one table cell: the name or names, the strength of the
   claim in a word, and under them the short evidence a reader can check
   against the car's own trips. The full sentence the server wrote is the
   title, and is printed in full on the journey's own page.

   A row with no attribution at all is not the same as "nobody on record": the
   first means the levels were never worked out for it (a booking explains it,
   or it is past the cap of the list), so it keeps who had the car that day,
   labelled as that. */
const attributionCell = (r) => {
  const tier = r.attribution_tier;
  if (!tier) {
    const day = custody(r, { title: 'This driver’s other journeys on this list',
      hrefFor: (dr) => href('segments', 'driver', dr.name) });
    return `<span class="tag dim" title="${esc(r.attribution_absent
      || 'no likely driver was worked out for this row')}">had the car that day</span> ${day}`;
  }
  const cands = Array.isArray(r.attribution_candidates) ? r.attribution_candidates : [];
  const why = [r.attribution_evidence, r.status_note].filter(Boolean).join(' ');
  /* Keyed on the LEVEL, not on the emptiness of the list: an empty list on any
     other level is a faulty row, and must not read as "nobody". */
  if (tier === 'unknown') return `<span class="tag dim" title="${esc(why)}">No driver on record</span>`;
  const tag = `<span class="tag" title="${esc(why)}">${esc(TIER_STRENGTH[tier] || 'Several possible')}</span>`;
  if (!cands.length) {
    return hides('ACCUSE') ? `${tag} <span class="ent-off">the name is ${NOT_SHOWN}</span>`
      : `${tag} <span class="ent-off" title="${esc(why)}">a name was expected here and none `
      + 'arrived: this row is faulty, not empty</span>';
  }
  const names = cands.map((c) => entity('driver', c.id, c.name))
    .join(tier === 'ambiguous' ? '<span class="dim"> or </span>' : ', ');
  return `${names} ${tag}<span class="seg-ev">${esc(evidenceLine(r))}</span>`;
};

/* ── how sure we are who was driving: one table ────────────────────────────
   The five levels were a row of chips, a bar chart of journeys and a bar chart
   of kilometres: the same five numbers three times (audit #7). One table now
   carries level, what it rests on, journeys, km and estimated lost revenue,
   and a click on a level filters the list. The counts come from
   `distribution`, the WHOLE period, never the rows on screen: a count that
   changes when you pick a level tells you nothing about what else is there. */
function levelTable(root, att, { kind, value, tier, who }) {
  const dist = att.distribution || {};
  /* by_tier's level is `key` and its km a numeric STRING. The first draft read
     `t.tier` and drew 0 km on every level. */
  const by = new Map((dist.by_tier || []).map((t) => [t.key ?? t.tier, t]));
  const p = panel('How sure we are who was driving',
    'Strongest first. Click a level to see only those journeys.', 'seg-levels');
  root.append(p.panel);
  const rows = LEVELS.filter((k) => k !== 'handover' || dist[k]).map((k) => ({ key: k, n: +(dist[k] || 0), km: by.get(k)?.km ?? null, aed: by.get(k)?.forgone_aed ?? null }));
  const go = (k) => href('segments', kind, value, { tier: k === tier ? null : k, who });
  const lost = lostRevenue(att.value, att._withheld?.REV != null);
  const km = rows.some((r) => r.km != null) ? rows.reduce((a, r) => a + (Number(r.km) || 0), 0) : null;
  p.body.append(tableFrom(rows, [
    { label: 'Attribution level', key: 'key', render: (r) => `<a class="ent" href="${esc(go(r.key))}">${esc(TIER_LABEL[r.key])}</a>`
      + (tier === r.key ? ' <span class="dim">shown below</span>' : '') },
    { label: 'Strength', key: 'firm', render: (r) => (TIER_STRENGTH[r.key] ? `<span class="tag">${esc(TIER_STRENGTH[r.key])}</span>` : '<span class="ent-off">no single driver</span>') },
    { label: 'What it rests on', key: 'means', render: (r) => `<span class="wrap">${esc(LEVEL_MEANS[r.key])}</span>` },
    { label: 'Journeys', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'Distance', key: 'km', num: true, render: (r) => (r.km == null
      ? `<span class="ent-off" title="${r.n ? 'no distance was measured on these journeys' : 'no journey on this level'}">—</span>` : `${fmt(r.km, 1)} km`) },
    { label: 'Estimated lost revenue', key: 'aed', num: true, render: (r) => (r.aed == null
      ? `<span class="ent-off" title="${esc(r.n ? lost.basis : 'no journey on this level')}">—</span>` : money(r.aed)) },
  ], { compact: true, cards: true, foot: { key: 'Every level', n: fmt(dist.segments || 0),
    km: km == null ? '—' : `${fmt(km, 1)} km`, aed: lost.aed == null ? '—' : money(lost.aed) } }));
  const said = [];
  if (att.bracket?.cap_min != null) {
    said.push(`“Proven” needs one of the driver’s own ${(att.bracket.platforms || ['uber']).map(sourceLabel).join(' or ')} trips `
      + `within ${Number(att.bracket.cap_min) % 60 ? countOf(Number(att.bracket.cap_min), 'minute') : countOf(Number(att.bracket.cap_min) / 60, 'hour')} on each side, with nobody else’s booking on the car in between.`);
  }
  if (att.status_feed?.history_from) {
    said.push(`A name can also be checked against Uber’s record of when that driver was online, which we hold from ${dateStr(att.status_feed.history_from)}.`);
  }
  const cap = el('p', 'cap', esc(said.join(' ')));
  cap.dataset.fx = 'keep';
  if (said.length) p.body.append(cap);
}

/* ── the drivers named, keyed on the PERSON and not on the spelling ────────
   Four counts, never one total. "His own trips are on both sides of the
   journey" and "he had the car on a day something happened" are not the same
   claim about a man, and a single total is the number that would get quoted.
   The table opens in the order of the names: any other order would read as a
   ranking of suspects. Distance and lost revenue are given for the proven
   journeys alone, and the headings say so (audit #12): a value on a level that
   rests on who had the car is a debt nobody measured. */
function whoPanel(root, rows, { kind, value, tier }, truncated) {
  const byKey = new Map();
  rows.forEach((r) => {
    const t = r.attribution_tier;
    if (!t || t === 'unknown') return;
    /* A ride once: the server marks the record that represents the ride. */
    if (r.counts_once === false) return;
    (Array.isArray(r.attribution_candidates) ? r.attribution_candidates : []).forEach((c) => {
      const key = c.key || c.id || c.name;
      if (!key) return;
      const cur = byKey.get(key) || { key, id: c.id, name: c.name, handover: 0, bracketed: 0, last_trip: 0, sole_custodian: 0, ambiguous: 0, km: 0, aed: 0 };
      cur[t] += 1;
      if (t === 'bracketed') { cur.km += Number(r.distance_km) || 0; cur.aed += Number(r.forgone_aed) || 0; }
      byKey.set(key, cur);
    });
  });
  const people = [...byKey.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  if (!people.length) return;
  const p = panel('Drivers named on these journeys', 'One column for each level. Do not add them together: they are different claims.', 'seg-who');
  root.append(p.panel);
  const num = (n) => (n ? fmt(n) : '<span class="ent-off">0</span>');
  const t = tableFrom(people, [
    { label: 'Likely driver', key: 'name', render: (r) => entity('driver', r.id, r.name) },
    ...(people.some((r) => r.handover) ? [{ label: 'Handover', key: 'handover', num: true, render: (r) => num(r.handover) }] : []),
    { label: 'Proven', key: 'bracketed', num: true, render: (r) => num(r.bracketed) },
    { label: 'Fleet rule', key: 'last_trip', num: true, render: (r) => num(r.last_trip) },
    { label: 'Only driver that day', key: 'sole_custodian', num: true, render: (r) => num(r.sole_custodian) },
    { label: 'One of several', key: 'ambiguous', num: true, render: (r) => num(r.ambiguous) },
    { label: 'Km, proven only', key: 'km', num: true, render: (r) => (r.bracketed ? `${fmt(r.km, 1)} km` : '<span class="ent-off" title="no proven journey">—</span>') },
    { label: 'Estimated lost revenue, proven only', key: 'aed', num: true,
      render: (r) => (r.aed ? money(r.aed) : `<span class="ent-off" title="${r.bracketed ? 'not valued' : 'no proven journey'}">—</span>`) },
    { label: '', key: 'key', render: (r) => `<a class="lnk" href="${esc(href('segments', kind, value, { tier, who: r.key }))}">open them</a>` },
  ], { compact: true, sortable: true, sortId: 'segwho', cards: true, defaultSort: { key: 'name', dir: 'asc' } });
  foldRows(p.body, t, { shown: 10, total: people.length, noun: 'driver', key: 'segwho' });
  if (truncated) {
    p.body.append(el('p', 'cap', 'These counts are a minimum: the list behind them stops at its cap, so older journeys are missing here. Choose a shorter period to see them all.'));
  }
}

/* The list. `kind` is one of verdict|plate|day|driver, so every filter is a
   real destination rather than an in-page one that dies on reload. */
export async function renderSegments(root, kind, value) {
  root.innerHTML = '';
  loading(root);
  /* The bare address means the unauthorized ones; #segments/verdict/all is
     every journey, whatever was decided about it. */
  const defaulted = !kind;
  const k = kind || 'verdict';
  const v = kind ? value : 'unauthorized';
  const extra = {}; extra[k] = v;
  const tier = LEVELS.includes(hashQ('tier')) ? hashQ('tier') : null;
  const who = hashQ('who') || null;
  /* RULING 4 (operator, 2026-09-23): every record of every provider is kept,
     with its own times. Listing them all made the list longer than the count
     above it, so the page lists each ride ONCE and `each=1` lists every
     record. */
  const each = hashQ('each') === '1';
  if (!each) extra.once = 1;
  /* Not awaited: which cars' seat sensors cannot be believed is a tag on a
     row, and the list must not wait for it. */
  const gen = currentGen();
  const sensP = q('/api/sensor-health').catch(() => null);
  const [d, attRaw] = await Promise.all([
    q('/api/segments', extra),
    /* qAll, not q: /api/segments does not bind the fleet while the attribution
       does, and asked with fleet=egari the attribution came back empty above a
       table of forty Ecosine journeys. So it is asked the question the list
       answers, and the fleet filter is named as doing nothing here. Caught:
       a list that dies because one service did not answer is worse than a list
       with no name on it. */
    qAll('/api/unauthorized/attributed', { verdict: 'unauthorized', limit: 500, ...(each ? {} : { once: 1 }) })
      .catch(() => null),
  ]);
  root.innerHTML = '';

  /* A 200 CARRYING THE WRONG BODY IS A FAILURE, NOT AN EMPTY ANSWER: `[]` read
     as an attribution once printed "nothing went unexplained" above thirteen
     journeys. No distribution means no attribution, and the page says so. */
  const { rows: merged, att } = withAttribution(d.rows || [], attRaw);
  d.rows = merged;
  const attFailed = !att;
  const dist = att?.distribution || {};
  const n = +(dist.segments || 0);
  const oneName = LEVELS.filter(isFirm).reduce((a, x) => a + (+dist[x] || 0), 0);
  const noOne = (+dist.ambiguous || 0) + (+dist.unknown || 0);
  const vf = d.facets.verdict || [];
  const unauth = vf.find((r) => r.key === 'unauthorized');
  const totalAll = vf.reduce((a, r) => a + r.n, 0);
  const rawAll = vf.reduce((a, r) => a + (r.segments ?? r.n), 0);

  const AKB = glanceBand(root, windowLabel());
  const lost = lostRevenue(att?.value, att?._withheld?.REV != null);
  const km = att ? att.value?.km ?? null : unauth?.km ?? null;
  const count = att ? n : +(unauth?.n || 0);
  const vd = verdict(AKB.vHost, count
    ? { claim: att ? `${fmt(oneName)} of ${countOf(n, 'unauthorized trip')} ${plural(oneName, 'points', 'point')} to one driver`
      : `${countOf(count, 'unauthorized trip')}, and the likely drivers did not load`,
    sub: (att ? `${+dist.handover ? `${fmt(+dist.handover)} rest on a recorded handover of the car. ` : ''}${fmt(+dist.bracketed || 0)} are proven by the driver’s own trip times. ${fmt(+dist.last_trip || 0)} rest on the fleet’s rule, `
      + `and ${fmt(+dist.sole_custodian || 0)} on who had the car that day. ` : '')
      + 'No platform has a booking for them, so every name here is an inference and not a record.' }
    : { claim: totalAll ? 'No unauthorized trip in this period' : 'No seat sensor recorded a journey in this period',
      sub: totalAll ? `${countOf(totalAll, 'journey')} ${plural(totalAll, 'was', 'were')} examined.`
        : 'This is missing evidence. It does not mean that every journey was booked.' });
  vd.querySelector('.vdct-sub')?.setAttribute('data-fx', 'keep');
  const noSeat = 'no seat sensor recorded a journey in this period';
  /* Four tiles (audit #6): ten stood here, two of them the same count. */
  glance(AKB.tilesHost, bandTiles([
    /* No journey recorded is missing evidence, never "0 of 0" (review, on an
       empty period, 2026-12-25). */
    !totalAll ? { label: 'Unauthorized trips', na: noSeat, hero: true }
      : { label: 'Unauthorized trips', value: fmt(count), sub: `of ${countOf(totalAll, 'journey')} examined, each counted once`, hero: true },
    km == null ? { label: 'Distance with passenger, no booking', na: count ? 'no distance was measured on these journeys' : totalAll ? 'there is no unauthorized trip in this period' : noSeat }
      : { label: 'Distance with passenger, no booking', value: `${fmt(km)} km`, sub: 'under those trips' },
    lost.aed == null ? { label: 'Estimated lost revenue', na: att ? lost.basis : 'the service that values the journeys did not answer' }
      : { label: 'Estimated lost revenue', value: money(lost.aed), sub: lost.basis },
    !totalAll ? { label: 'No single driver', na: noSeat } : att ? { label: 'No single driver', value: fmt(noOne), sub: `${fmt(+dist.ambiguous || 0)} with several possible drivers, ${fmt(+dist.unknown || 0)} with none on record` }
      : { label: 'No single driver', na: 'the likely drivers did not load' },
  ]).tiles);

  if (attFailed) {
    root.append(note('The likely drivers could not be loaded for this period. The list below is complete; what is missing is '
      + 'the name beside each journey. It shows who had the car that day instead, and says so.', 'warn'));
  }
  /* A control on screen that changes nothing has to say so. */
  const inert = [state.fleet && `fleet (${sourceLabel(state.fleet)})`, state.platform && `platform (${sourceLabel(state.platform)})`].filter(Boolean);
  if (inert.length) {
    const fleets = [...new Set(d.rows.map((r) => r.fleet_id).filter(Boolean))];
    root.append(note(`The ${inert.join(' and ')} filter at the top does not change this page. It lists every journey of every car`
      + `${fleets.length ? `, here ${fleets.map(sourceLabel).join(' and ')}` : ''}`
      + `${state.platform ? '. A journey with no booking belongs to no platform' : ''}.`, 'warn'));
  }
  /* A tracker whose clock is wrong cannot be matched against bookings, so the
     matcher refuses to judge those journeys. A guard that fires, withholds a
     decision and says nothing would read as a clean fleet. */
  const skew = d.clock_skew || {};
  if (skew.segments) {
    root.append(note(`${countOf(skew.segments, 'journey')} could not be judged: the tracker on `
      + `${skew.plates?.length ? skew.plates.join(', ') : 'at least one car'} reported times `
      + `${skew.max_min != null ? `up to ${fmt(Math.abs(skew.max_min))} minutes ` : ''}away from the clock the bookings use. `
      + 'They are counted as not judged, not as clean.', 'warn'));
  }

  /* What the counts rest on, in two lines: examined, judged blind (the same
     sentence as the summary page, from the same count), and which sensor
     wrote what. Nothing recorded: the headline says so once, and "0 records of
     these 0 journeys" above five lines of 0 said it six times more. */
  if (totalAll) {
    const c = el('p', 'cap'); c.dataset.fx = 'keep';
    const days = d.facets.day || [];
    const src = Object.fromEntries((d.facets.source || []).map((x) => [x.key, x]));
    c.innerHTML = [
      days.length ? `A seat sensor recorded journeys on ${esc(countOf(days.length, 'day'))}, from ${esc(dateStr(days[0].key))} to ${esc(dateStr(days[days.length - 1].key))}. A day with no record was not watched; it was not a quiet day.` : '',
      esc(blindLine(d.low_confidence)),
      Object.keys(src).length ? `The sensors wrote ${fmt(rawAll)} records of these ${fmt(totalAll)} journeys. Unauthorized, by record: ${bySourceLine(src, 'unauthorized')}. `
        + 'One ride can be in two records, so they add up to more than the count above.' : '',
    ].filter(Boolean).join(' ');
    root.append(c);
  }

  if (att && totalAll) {
    levelTable(root, att, { kind, value, tier, who });
    whoPanel(root, d.rows, { kind, value, tier }, !!d.truncated || !!att.truncated);
  }

  const g = el('div', 'grid g2'); root.append(g);
  // ── how every journey was classified: the counts AND the filter ─────────
  const vp = panel('How every journey was classified', 'Each journey counted once. Click one to list those.', 'seg-verdicts');
  g.append(vp.panel);
  if (vf.length) {
    const box = el('div'); vp.body.append(box);
    const order = [...vf].sort((a, b) => VERDICT_ORDER.indexOf(a.key) - VERDICT_ORDER.indexOf(b.key));
    hbars(box, order.map((r) => ({ label: verdictLabel(r.key), n: r.n, v: r.key })), { signed: false, color: '--mk-fill',
      onClick: (s) => { location.hash = href('segments', 'verdict', s.v); } });
  } else empty(vp.body, 'No journey was examined in this period');

  // ── which cars ──────────────────────────────────────────────────────────
  const pp = panel('Cars with unauthorized trips', 'Most trips first. Click a car to list its journeys.', 'seg-cars');
  g.append(pp.panel);
  const plates = (d.facets.plate || []).filter((r) => r.unauthorized > 0);
  if (plates.length) {
    const box = el('div'); pp.body.append(box);
    hbars(box, plates.slice(0, 12).map((r) => ({ label: r.key, n: r.unauthorized })),
      { color: '--mk-fill', signed: false, onClick: (s) => { location.hash = href('segments', 'plate', s.label); } });
    /* The facet is capped at the busiest cars, so the page says how many there
       are rather than implying the list is all of them. */
    const ft = d.facet_totals || {};
    pp.body.append(el('p', 'cap', [plates.length > 12 ? `The 12 with the most, of ${countOf(plates.length, 'car')}.` : `${countOf(plates.length, 'car')}.`,
      att?.coverage?.plates_with_sensor != null ? `Only a car with a seat sensor can appear here: ${fmt(+att.coverage.plates_with_sensor)}${att.coverage.plates_held != null ? ` of our ${fmt(+att.coverage.plates_held)} cars have` : ` ${plural(+att.coverage.plates_with_sensor, 'has', 'have')}`} one.` : '',
      ft.plate > ft.plate_shown ? `${fmt(ft.plate)} cars had a journey in this period; the ${fmt(ft.plate_shown)} busiest are searched here.` : ''].filter(Boolean).join(' ')));
  } else empty(pp.body, vf.length ? 'No car has an unauthorized trip in this period' : 'No journey was examined in this period, so no car can be named');

  // ── why, in plain words, counted per journey ────────────────────────────
  const rp = panel('Why each journey was classified so', 'What the match against the bookings found, each journey counted once', 'seg-reasons');
  root.append(rp.panel);
  const reasons = reasonCounts(d.facets.reason, { reason: 'key' });
  if (reasons.length) {
    const t = tableFrom(reasons, [
      { label: 'Reason', key: 'why', render: (r) => `<span class="wrap">${esc(r.why)}</span>` },
      { label: 'Classified as', key: 'verdict', render: (r) => vTag(r.verdict) },
      { label: 'Journeys', key: 'n', num: true },
    ], { compact: true, sortable: true, cards: true, sortId: 'reasons', defaultSort: { key: 'n', dir: 'desc' } });
    foldRows(rp.body, t, { shown: 10, total: reasons.length, noun: 'reason', key: 'segwhy' });
    if (d.unreasoned) rp.body.append(el('p', 'cap',
      `${countOf(d.unreasoned, 'journey')} on this list ${plural(d.unreasoned, 'has', 'have')} no reason written down: ${plural(d.unreasoned, 'it was', 'they were')} judged before reasons were recorded.`));
  } else empty(rp.body, 'No reason was recorded in this period');

  // ── day by day ──────────────────────────────────────────────────────────
  /* This was a strip of cells whose colour alone said how many trips a day
     had. Bars carry the count, and an outline is a day no sensor watched. */
  const days = d.facets.day || [];
  if (days.length) {
    const dp = panel('Unauthorized trips by day', 'Click a day for its journeys. An outline is a day no seat sensor recorded.', 'seg-days');
    root.append(dp.panel);
    const have = new Map(days.map((r) => [String(r.key).slice(0, 10), r]));
    const all = [];
    for (let t = Date.parse(`${String(days[0].key).slice(0, 10)}T12:00:00Z`), end = Date.parse(`${String(days[days.length - 1].key).slice(0, 10)}T12:00:00Z`); t <= end; t += 864e5) {
      const key = new Date(t).toISOString().slice(0, 10); const r = have.get(key);
      all.push(r ? { d: key, unauthorized: r.unauthorized, segments: r.n } : { d: key, unauthorized: null, uncollected: true });
    }
    const box = el('div'); dp.body.append(box);
    gapBars(box, all, { x: 'd', y: 'unauthorized', color: '--mk-fill', label: 'unauthorized', gapLabel: 'no seat sensor recorded anything',
      onClick: (x) => { location.hash = href('segments', 'day', x.d); } });
  }

  // ── the list itself ─────────────────────────────────────────────────────
  /* The two attribution filters are applied HERE: /api/segments knows nothing
     about levels, so the narrowing runs over the rows on screen, and the
     caption says so whenever the list is capped. */
  const whoName = who && d.rows
    .flatMap((r) => (Array.isArray(r.attribution_candidates) ? r.attribution_candidates : []))
    .find((c) => c.key === who)?.name;
  const shown = d.rows.filter((r) => {
    if (tier && r.attribution_tier !== tier) return false;
    if (who && !asList(r.attribution_candidate_keys).includes(who)) return false;
    return true;
  });
  const narrowed = tier || who;
  const isAll = k === 'verdict' && v === 'all';
  const noun = defaulted || (k === 'verdict' && v === 'unauthorized') ? 'unauthorized trip' : 'journey';
  const lp = panel(defaulted ? 'Every unauthorized trip' : isAll ? 'Every journey'
    : k === 'verdict' ? `Journeys: ${verdictLabel(v)}` : k === 'day' ? `Journeys on ${dateStr(v)}` : `Journeys: ${v}`,
  `${narrowed ? `${fmt(shown.length)} of ${countOf(d.rows.length, noun)}` : countOf(shown.length, noun)} listed${d.truncated ? `, the latest of ${fmt(d.total)}` : ''}. Click a row for the evidence.`, 'seg-list');
  root.append(lp.panel);
  {
    const way = el('p', 'cap'); way.dataset.fx = 'keep';
    const L = (h, t) => `<a class="lnk" href="${esc(h)}">${esc(t)}</a>`;
    way.innerHTML = [
      narrowed ? `Filter: ${[tier ? `<b>${esc(TIER_LABEL[tier])}</b>` : null, who ? `trips where <b>${esc(whoName || 'this driver')}</b> is named` : null].filter(Boolean).join(' and ')}. ${L(href('segments', kind, value), 'Remove this filter')}` : '',
      defaulted ? L(href('segments', 'verdict', 'all'), 'List every journey, booked ones too') : L(href('segments'), 'Back to every unauthorized trip'),
      each ? `Every record of every sensor is listed, so one ride can be here twice. ${L(href('segments', kind, value, { tier, who }), 'List each ride once')}`
        : `Each ride is listed once. ${L(href('segments', kind, value, { tier, who, each: 1 }), 'List every record of every sensor')}`,
    ].filter(Boolean).join(' · ');
    lp.body.append(way);
  }
  if (!shown.length) {
    const box = el('div', 'empty');
    box.innerHTML = narrowed
      ? `<b>No journey on this list matches</b>The counts above are for the whole period. This list stops at its cap${defaulted ? '' : ', and a filter is on as well'}.`
      : defaulted
        ? '<b>No unauthorized trip in this period</b>Either every journey was booked, or no seat sensor recorded anything. The line above says which days were watched.'
        : `<b>No journey here</b>${k === 'verdict' && VERDICT[v] ? esc(VERDICT[v].means) : 'Nothing in this period matches this filter.'}`;
    lp.body.append(box);
  } else {
    const tHost = el('div'); lp.body.append(tHost); tHost.append(segmentTable(shown));
    sensP.then((s) => {
      const bad = stuckCars(s);
      if (!alive(gen) || !shown.some((r) => inDoubt(r, bad))) return;
      tHost.replaceChildren(segmentTable(shown.map((r) => ({ ...r, sensor_in_doubt: inDoubt(r, bad) }))));
    });
    if (d.truncated) lp.body.append(el('p', 'cap',
      `The latest ${fmt(d.rows.length)} of ${fmt(d.total)} are listed. Choose a car, a day or a shorter period to see the others.`
      + (narrowed ? ' The filter runs over what is listed, not over the whole period.' : '')));
    if (att?.truncated) lp.body.append(el('p', 'cap',
      `A likely driver is worked out for the latest ${fmt(att.limit)} of ${fmt(att.total)}. Older rows show who had the car that day, and say so.`));
  }
  segAbsence(root, att, d);
}

function segAbsence(root, att, d) {
  const dist = att?.distribution || {};
  const none = (+dist.ambiguous || 0) + (+dist.unknown || 0);
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'Who was really driving', fig: null, none: 'Not recorded',
      why: 'Nobody books an unauthorized trip, so no record names its driver. Every name here is an inference.' },
    ...(att && +dist.segments ? [{ label: 'Trips with no single driver', hl: !!none, fig: none ? fmt(none) : null, none: 'None',
      why: `Several possible drivers, and nothing tells them apart: ${fmt(dist.ambiguous || 0)}. No driver on record: ${fmt(dist.unknown || 0)}.` }] : []),
    { label: 'Why the car carried somebody', fig: null, none: 'Not recorded',
      why: 'The sensors record that a seat was taken, not who sat in it or why.' },
  ]);
  pageFoot({ colophon: [windowLabel(), `${fmt(d.total)} on this list`] }, root);
}

/* WHERE A JOURNEY WENT, in the words the gazetteer learned from the fleet's
   own trips. The vote count rides in the tooltip: a name four hundred trips
   agree on and a name one stray trip supplied look the same in a table, and
   the difference matters when somebody is about to act on it. A place nothing
   ever named says so, with its position in the tooltip — never a bare pair of
   numbers and never the nearest place we happen to hold. */
const placeCell = (place, lat, lng) => {
  const name = placeText(place);
  if (name) {
    const votes = place.votes == null ? '' : `. ${fmt(place.votes)} of ${fmt(place.seen ?? place.votes)}`
      + ' trips here call it that';
    const thin = place.votes != null && place.votes < 5;
    const short = name.length > 18 ? `${name.slice(0, 17)}\u2026` : name;
    return `<span class="${thin ? 'dim' : ''}" title="${esc(`${name}, from the fleet\u2019s own trips${votes}`)}">`
      + `${esc(short)}${thin ? ' <span class="dim">(few trips)</span>' : ''}</span>`;
  }
  if (lat == null || lng == null) return '<span class="ent-off" title="no position was recorded for this end">Area not recorded</span>';
  return `<span class="ent-off" title="the fleet has never driven near enough to this spot to have a name for it: ${
    esc(Number(lat).toFixed(3))}, ${esc(Number(lng).toFixed(3))}">${OPS.UNNAMED_AREA}</span>`;
};

/* AED, and never under the word cost: it is what those kilometres would have
   earned. The rate is on the row so the tooltip can state it. */
const lostCell = (r) => (r.forgone_aed == null
  ? `<span class="ent-off" title="${esc(r.rate_basis || 'no distance was measured on this journey')}">—</span>`
  : `<span title="${esc(r.rate_basis || '')}">${money(r.forgone_aed)}</span>`);

/* The attribution merged onto rows a page already holds, keyed by segKey, with
   the TRUE reason for a row the levels were not worked out for. `attRaw` with
   no distribution is a failure, and the rows come back unchanged. */
export function withAttribution(rows, attRaw) {
  const att = attRaw && attRaw.distribution ? attRaw : null;
  if (!att) return { rows, att: null };
  const attOf = new Map((att.rows || []).map((r) => [segKey(r), r]));
  return { att, rows: rows.map((r) => {
    const a = attOf.get(segKey(r));
    if (a) return Object.assign({}, r, Object.fromEntries(ATT_FIELDS.map((f) => [f, a[f]])));
    const absent = r.verdict === 'unauthorized'
      ? `a likely driver is worked out for the ${fmt(att.limit)} most recent unauthorized trips, and this one is older`
      : 'a likely driver is only worked out for an unauthorized trip: a booking explains this one and names its driver';
    return Object.assign({}, r, { attribution_absent: absent, rate_basis: absent });
  }) };
}

/* A table of journeys where every cell that names something is a link to it.
   ──────────────────────────────────────────────────────────────────────────
   The reason stands next to the car (audit of #unauthorized, #8): it is the
   field that makes the row readable, and it stood last, after three columns
   that were empty on almost every row. Top speed, readings and ignition are
   drawn when at least half of the rows carry them (a list of CABMAN
   journeys); on a list of FMS trips they are on the journey's own page. The
   classification is a column only where the list holds more than one. */
const most = (rows, f) => rows.filter((r) => r[f] != null).length * 2 >= rows.length;
export function segmentTable(rows, opts = {}) {
  if (!rows.length) { const d = el('div'); empty(d, opts.emptyMsg || 'No journey here'); return d; }
  const anyFleet = new Set(rows.map((r) => r.fleet_id).filter(Boolean)).size > 1;
  const anyPlace = rows.some((r) => r.start_place || r.end_place || r.start_lat != null);
  const anyValue = rows.some((r) => r.forgone_aed != null);
  /* Conditional on the caller's data: a page that has not merged the
     attribution keeps who had the car that day, under its own heading. */
  const anyAtt = rows.some((r) => r.attribution_tier);
  const verdicts = new Set(rows.map((r) => r.verdict));
  const anyBlind = rows.some((r) => r.low_confidence);
  const anyDoubt = rows.some((r) => r.sensor_in_doubt);
  return tableFrom(rows, [
    { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate)
      + (anyDoubt && r.sensor_in_doubt ? ' <span class="tag warn" title="this car’s seat sensor says “passenger” almost all the time, so its journeys are in doubt">sensor in doubt</span>' : '') },
    ...(verdicts.size > 1 ? [{ label: 'Classified as', key: 'verdict', render: (r) => vTag(r.verdict) }] : []),
    { label: 'Why', key: 'verdict_reason', render: (r) => `<span class="seg-why" title="${esc(reasonOf(r.verdict, r.verdict_reason))}">${esc(whyLine(r))}</span>`
      + (anyBlind && r.low_confidence ? ` <span class="tag warn" title="a booking may exist that we did not see">${esc(
        asList(r.unavailable_sources).length ? `${asList(r.unavailable_sources).map(sourceLabel).join(', ')} not read` : 'a platform was not read')}</span>` : '') },
    (anyAtt
      ? { label: 'Likely driver', key: 'attribution_tier', render: attributionCell }
      : { label: 'Driver that day', key: 'drivers',
        render: (r) => custody(r, { title: 'This driver’s other journeys on this list',
          hrefFor: (d) => href('segments', 'driver', d.name) }) }),
    { label: 'Started', key: 'started_at',
      render: (r) => `<span class="seg-when"><a href="${segHref(r)}">${esc(`${dateStr(r.started_at)} ${timeStr(r.started_at)}`)}</a>`
        + (r.ended_at ? `<span class="dim"> → ${esc(timeStr(r.ended_at))}</span>` : '') + '</span>' },
    { label: 'Time', key: 'duration_min', num: true, render: (r) => (r.duration_min == null
      ? '<span class="ent-off" title="no end time was recorded">—</span>' : `${fmt(r.duration_min)} min`) },
    /* Null is not zero: "0 km" would say that the car did not move. */
    { label: 'Distance', key: 'distance_km', num: true,
      render: (r) => (r.distance_km == null
        ? '<span class="ent-off" title="no distance was measured on this journey">—</span>'
        : `${fmt(r.distance_km, 1)} km`) },
    ...(anyPlace ? [{ label: 'From \u2192 to', key: 'start_place',
      render: (r) => '<span class="seg-way">'
        + `${placeCell(r.start_place, r.start_lat, r.start_lng)}`
        + '<span class="dim"> \u2192 </span>'
        + `${placeCell(r.end_place, r.end_lat, r.end_lng)}</span>` }] : []),
    ...(anyValue ? [{ label: 'Estimated lost revenue', key: 'forgone_aed', num: true, render: lostCell }] : []),
    ...(anyFleet ? [{ label: 'Fleet', key: 'fleet_id', render: (r) => (r.fleet_id ? esc(sourceLabel(r.fleet_id)) : '—') }] : []),
    /* WHICH SENSOR SAW IT, and how many. The FMS live count and the FMS trip
       are two records of one device; CABMAN is another (seenBy). */
    { label: 'Seen by', key: 'source', render: (r) => { const s = r.seen_by ? seenBy(r) : { sensors: 1, text: segSourceLabel(r), of: null };
      /* Its own width: the last column was squeezed to one word a line, and
         every row stood 150 px tall on production's names (2026-12-27). */
      return `<div style="min-width:16ch">${s.sensors > 1 ? `<span class="tag" title="${esc(s.of)}">seen by 2 sensors</span>` : `<span${s.of ? ` title="${esc(s.of)}"` : ''}>${esc(s.text)}</span>`}`
        + `${r.passengers != null ? `<span class="dim"> · ${fmt(r.passengers)} aboard</span>` : ''}</div>`; } },
    ...(most(rows, 'top_speed') ? [{ label: 'Top speed', key: 'top_speed', num: true,
      render: (r) => (r.top_speed == null ? '<span class="ent-off" title="no speed was recorded on this journey">—</span>' : `${fmt(r.top_speed)} km/h`) }] : []),
    ...(most(rows, 'fixes') ? [{ label: 'Readings', key: 'fixes', num: true,
      render: (r) => (r.fixes == null ? '<span class="ent-off" title="an FMS trip is one record, not a list of readings">—</span>'
        : `${fmt(r.fixes)}${r.max_gap_min ? `<span class="dim" title="the longest time between two readings"> · gap ${fmt(r.max_gap_min)} min</span>` : ''}`) }] : []),
    ...(most(rows, 'ignition_ratio') ? [{ label: 'Ignition on', key: 'ignition_ratio', num: true,
      render: (r) => (r.ignition_ratio == null ? '<span class="ent-off" title="no ignition reading on this journey">—</span>' : `${fmt(r.ignition_ratio * 100, 0)}%`) }] : []),
  ], { sortable: true, cards: true, cardLead: 'plate', sortId: opts.sortId || 'segs', defaultSort: { key: 'started_at', dir: 'desc' },
    /* The row is a link too, bound through onRow so re-sorting cannot open the
       wrong journey; a click on a link in a cell is left to that link. */
    onRow: (r) => { location.hash = segHref(r); } });
}

/* ── one interval, with the case for and against ──────────────────────────── */
export async function renderSegment(root, plate, at) {
  root.innerHTML = '';
  /* Addressed with no id — a typed URL, a stale bookmark, a link whose id
     never got filled in. It went to the endpoint and printed the API's own
     complaint. #day has always answered this properly; these four did not. */
  if (!plate || !at) return noneChosen(root, 'segment', 'segments', 'The full list of unauthorized trips');
  loading(root);
  /* The provider rides in the address (?source=), because a segment is
     (source, plate, started_at) now. An address from before carries none and
     still opens: the server answers with the first provider holding a segment
     at that instant and names any other in other_sources. */
  const askSource = hashQ('source');
  let d;
  try {
    d = await api(`/api/segment?plate=${encodeURIComponent(plate)}&at=${encodeURIComponent(at)}`
      + (askSource ? `&source=${encodeURIComponent(askSource)}` : ''));
  } catch (e) {
    root.innerHTML = '';
    return empty(root, `No journey of ${esc(plate)} starts at that time. `
      + 'The address holds the exact start time, and a journey that was judged again can start a little earlier or later.');
  }
  root.innerHTML = '';
  const s = d.segment;

  /* WHICH PROVIDER THIS IS, AND ITS OWN TIMES — before any verdict is read.
     From 2026-09-23 one ride on an FMS car is normally two segments, FMS's
     live count and FMS's journey, and on the two cars with both trackers a
     CABMAN one too; each is a separate reading with its own start and end.
     The others on this car that day are in the table at the foot of the page. */
  const prov = el('p', 'note');
  prov.innerHTML = `Seen by <b>${esc(segSourceLabel(s))}</b>, from `
    + `${esc(`${dateStr(s.started_at)} ${timeStr(s.started_at)}`)} to `
    + `${s.ended_at ? esc(`${dateStr(s.ended_at)} ${timeStr(s.ended_at)}`) : '<span class="dim">no recorded end</span>'}`
    + (s.passengers != null ? ` · ${fmt(s.passengers)} ${plural(s.passengers, 'passenger')} by the sensor’s count` : '')
    + '.'
    + ((d.other_sources || []).length
      ? ` ${esc((d.other_sources || []).map((o) => o.source_label || o.source).join(' and '))} also `
        + 'recorded a journey of this car starting at the same moment: '
        + (d.other_sources || []).map((o) => `<a href="${href('segment', plate, s.started_at, { source: o.source })}">`
          + `open ${esc(o.source_label || o.source)}’s</a>`).join(' · ') + '.'
      : '');
  root.append(prov);

  /* Under the page contract (plan §4 #segment): a 00 band whose note carries
     the verdict and the duration unchanged; the tiles are what the journey
     carried with no booking, how far the nearest booking was, what it was
     worth, who was driving — "nobody is recorded" an absence, kept apart
     from the inferred name below — and what the telemetry saw. The evidence
     tables are unchanged; their tags are outline chips. New: what the fixes
     are (with a seat reading or none, which box wrote each, the largest jump
     between two), the channels that day as ranked bars, a † band. */
  segmentBand(root, s, d);

  /* WHERE IT WENT, stated before the evidence rather than left on a map the
     reader has to scroll to. Both ends named out of the fleet's own gazetteer
     (api/place_sql.js), with the coordinate kept beside the name so a reader
     who wants to check it can. */
  if (s.start_lat != null || s.end_lat != null) {
    const where = el('p', 'note');
    const end = (place, lat, lng) => (place?.area
      ? `<b>${esc(place.area)}</b>${place.votes != null && place.votes < 5
        ? ' <span class="dim">(only ' + fmt(place.votes) + ' trips here call it that)</span>' : ''}`
      : lat == null ? '<span class="dim">an area not recorded</span>'
        : `<span class="dim">an unnamed area (${esc(Number(lat).toFixed(4))}, ${esc(Number(lng).toFixed(4))})</span>`);
    where.innerHTML = `Started in ${end(s.start_place, s.start_lat, s.start_lng)}`
      + ` and ended in ${end(s.end_place, s.end_lat, s.end_lng)}.`
      + (s.distance_km != null && d.value?.aed_per_km
        ? ` The ${fmt(s.distance_km, 1)} km between them would have earned `
          + `an estimated <b>${money(d.value.forgone_aed)}</b> at the fleet\u2019s average of `
          + `${money(d.value.aed_per_km)} a kilometre. This is an estimate, not money anybody owes.`
        : '');
    where.dataset.fx = 'keep';
    root.append(where);
  }

  /* ── WHO THE EVIDENCE NAMES, ON THE PAGE THE ROW OPENS ─────────────────
     THE DEFECT THIS ANSWERS. Every row on both new surfaces opens this page,
     and the copy in three separate places calls it the one "where the case for
     and against it is argued in full" and says "a name on this page that leads
     nowhere is a name nobody can check". This page carried NO attribution at
     all. Its header printed `held that day by <b>${s.drivers}</b>` — the raw
     comma-joined day-grain custody string, flatly, with no tier, no evidence
     sentence and no hedge. So the bracketed row that reads "NAMED BY TIME ·
     Zain … · −54m/+75m" on the list opened a page whose first line was
     "L45243 — held that day by Waseem Abbas Ghulam Nabi, Zain Hassan Raja
     Nasrullah Khan": the narrowing the whole feature exists to perform, undone
     at the exact moment of verification. In the other direction an ambiguous
     row whose list cell says "none is chosen" opened a page reading as a joint
     accusation against both.

     So the attribution is fetched for this one segment and rendered ABOVE the
     custody line, and the custody line itself now says what grain it is. */
  let att = null;
  if (s.verdict === 'unauthorized') {
    const day = String(s.local_day);
    const raw = await qAll('/api/unauthorized/attributed',
      { verdict: 'unauthorized', limit: 500, from: day, to: day }).catch(() => null);
    const rows = raw && raw.distribution ? (raw.rows || []) : [];
    att = rows.find((r) => r.plate === plate && (r.source || 'cabman') === (s.source || 'cabman')
      && Date.parse(r.started_at) === Date.parse(s.started_at)) || null;
    const box = el('div', 'note' + (att ? '' : ' warn'));
    box.innerHTML = att
      ? `<b>Likely driver: ${esc(TIER_LABEL[att.attribution_tier] || TIER_LABEL.unknown)}</b>${TIER_STRENGTH[att.attribution_tier] ? ` <span class="tag">${esc(TIER_STRENGTH[att.attribution_tier])}</span>` : ''}<br>`
        + ((att.attribution_candidates || []).length
          ? (att.attribution_candidates || []).map((c) => entity('driver', c.id, c.name))
            .join(att.attribution_tier === 'ambiguous'
              ? '<span class="dim"> or </span>' : ', ')
          : '<span class="ent-off">No driver on record</span>')
        /* The measurement in one line first; the server's whole sentence is
           the working behind it and stays on the page, below it. */
        + `<br><span class="wrap">${esc(evidenceLine(att))}.</span>`
        + (att.attribution_evidence ? `<br><span class="wrap dim">The check in full: ${esc(att.attribution_evidence)}</span>` : '')
        + (att.status_note ? `<br><span class="wrap dim">${esc(att.status_note)}</span>` : '')
        + '<br><span class="dim">This journey has no booking, so the name is an inference and not a record. '
        + 'You can check it against the car’s own bookings below.</span>'
      : 'The likely driver could not be loaded, so this page shows only who had the car that day. '
        + 'That is a failed request. It says nothing about anybody.';
    /* Never folded: this is the one line the page is opened for. */
    box.dataset.fx = 'keep';
    root.append(box);
  }

  const head = el('div', 'note');
  head.innerHTML = `<b>${esc(plate)}</b> — ${entity('vehicle', plate, 'the car’s page')} · `
    /* DAY GRAIN, AND IT SAYS SO. This read "held that day by X, Y" with no
       qualifier, which is a narrowed name's voice describing a custody record.
       A handover day names two people for one journey that had one driver. */
    + (s.drivers
      ? `had the car that day: <b>${esc(s.drivers)}</b> <span class="dim">(this is not proof of who was driving)</span>`
      : 'no driver is on record for this car that day')
    + ` · <a href="${href('day', s.local_day)}">everything that happened on ${esc(dateStr(s.local_day))}</a>`
    + ` · <a href="${href('segments', 'plate', plate)}">this car’s other journeys</a>`;
  root.append(head);

  /* ── why ──────────────────────────────────────────────────────────────── */
  const why = panel('Why it was classified so', 'What the match against the bookings found, and what it could read at the time');
  root.append(why.panel);
  why.body.append(el('p', 'note', VERDICT[s.verdict] ? `${VERDICT[s.verdict].label}. ${VERDICT[s.verdict].means}` : 'It has not been judged yet.'));
  const facts = [];
  facts.push(['Reason', s.verdict_reason ? esc(reasonOf(s.verdict, s.verdict_reason)) : '<span class="dim">none: it was judged before reasons were written down</span>']);
  if (s.channels_checked) facts.push(['Platforms checked', esc(platformsOf(s.channels_checked))]);
  if (s.nearest_platform || s.nearest_trip_id) {
    facts.push(['Nearest booking', `${esc(s.nearest_platform ? sourceLabel(s.nearest_platform) : 'platform not recorded')}`
      + (s.nearest_gap_min != null ? `, ${countOf(s.nearest_gap_min, 'minute')} away` : '')
      + (s.nearest_trip_id && s.nearest_platform ? ` · <a class="lnk" href="${href('trip', s.nearest_platform, s.nearest_trip_id)}">open the booking</a>` : '')]);
  }
  if (s.boundary_gap_min != null) facts.push(['Nearest end of the tracker data', countOf(s.boundary_gap_min, 'minute')]);
  if (s.ignition_ratio != null) facts.push(['Ignition on', Math.round(s.ignition_ratio * 100) + '% of readings']);
  facts.push(['Tracker readings held', `${fmt(d.profile.fixes)}${d.profile.moving_pct != null ? ` · moving in ${d.profile.moving_pct}% of them` : ''}`]);
  why.body.append(tableFrom(facts.map(([k, v]) => ({ k, v })), [
    { label: 'Evidence', key: 'k' }, { label: '', key: 'v', render: (r) => r.v },
  ], { compact: true }));

  if (s.low_confidence) {
    why.body.append(el('p', 'note err',
      `Judged while we could not read: ${esc(s.unavailable_sources ? platformsOf(s.unavailable_sources) : 'a platform that was not written down')}. `
      + 'A booking may exist that we did not see. This is a gap in our records, not a finding about the driver.'));
  }

  /* A clock skew is only visible in the neighbours. If every nearby booking
     sits at the same offset, the fleet is not stealing cars — a timestamp is
     wrong somewhere. */
  const g2 = el('div', 'grid g2'); root.append(g2);
  const nv = panel('Bookings on this car, 4 hours before and after',
    'Every booking near the journey, not only the nearest one');
  g2.append(nv.panel);
  /* A LIST A ROLE MAY NOT READ ARRIVES AS null, NOT AS []. HR opens this page
     for the driver's conduct and is not shown bookings: `.length` of null ended
     the page there, and "no booking touched this car" would have been a finding
     nobody made. The walk of every linked page as every role, 2026-12-28. */
  if (d.nearby_vehicle_trips == null) empty(nv.body, `The bookings near this journey are ${NOT_SHOWN}`);
  else if (d.nearby_vehicle_trips.length) {
    nv.body.append(tableFrom(d.nearby_vehicle_trips, [
      { label: 'Platform', key: 'platform', render: (r) => sourceLabel(r.platform) },
      { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
      { label: 'Requested', key: 'requested_at', render: (r) => timeStr(r.requested_at) },
      { label: 'Offset', key: 'gap_min', num: true, render: (r) => (r.gap_min > 0 ? '+' : '') + r.gap_min + ' min' },
      { label: 'Outcome', key: 'outcome', render: (r) => (r.outcome
        ? (pill(r.outcome))
        : `<span class="tag dim">${esc(r.status || '—')}</span>`) },
      { label: 'Fare', key: 'price', num: true,
        absent: `none of the bookings around this interval carries a fare — ${UBER_FARE_WHY}`,
        render: (r) => (r.price != null ? money(r.price) : '—') },
    ], { compact: true }));
    const offs = d.nearby_vehicle_trips.map((r) => r.gap_min).filter((n) => n != null);
    const spread = offs.length > 1 ? Math.max(...offs) - Math.min(...offs) : null;
    if (offs.length > 2 && spread != null && spread < 5) {
      nv.body.append(el('p', 'note err',
        `Every booking near it is the same distance away, within ${countOf(spread, 'minute')}. That points to a wrong clock in the tracker, `
        + 'not to a ride without a booking.'));
    }
  } else {
    empty(nv.body, 'No booking on any platform we read touched this car within four hours before or after');
  }

  const nd = panel('Bookings of the driver who had this car, 90 minutes before and after',
    'A driver on a booking in another car did not drive this one');
  g2.append(nd.panel);
  if (d.nearby_driver_trips == null) empty(nd.body, `The driver\u2019s bookings are ${NOT_SHOWN}`);
  else if (d.nearby_driver_trips.length) {
    nd.body.append(tableFrom(d.nearby_driver_trips, [
      { label: 'Platform', key: 'platform', render: (r) => sourceLabel(r.platform) },
      { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      { label: 'Requested', key: 'requested_at', render: (r) => timeStr(r.requested_at) },
      { label: 'Offset', key: 'gap_min', num: true, render: (r) => (r.gap_min > 0 ? '+' : '') + r.gap_min + ' min' },
      { label: 'Outcome', key: 'outcome', render: (r) => esc(r.outcome || r.status || '—') },
    ], { compact: true }));
    const elsewhere = d.nearby_driver_trips.filter((r) => r.plate && r.plate !== plate);
    /* PLURAL-SAFE. This said "the person named above was not behind this
       wheel" in the singular while the line above it names every custodian of
       a handover day — two people, and the sentence picked one of them by
       grammar. */
    const held = String(s.drivers || '').split(',').filter((x) => x.trim()).length;
    if (elsewhere.length) nd.body.append(el('p', 'note err',
      `${countOf(elsewhere.length, 'of these bookings was', 'of these bookings were')} in a different car. Either the record of who had `
      + 'this car is wrong for that day, or '
      + (held > 1
        ? `at least one of the ${fmt(held)} drivers named above was not driving it. Nothing on record says which.`
        : 'the driver named above was not driving it.')));
  } else if (!s.drivers) {
    empty(nd.body, 'No driver is on record for this car that day, so there is nobody to check');
  } else {
    empty(nd.body, 'That driver has no booking on any platform within 90 minutes before or after');
  }

  /* ── the fixes ────────────────────────────────────────────────────────── */
  /* This provider's own fixes: CABMAN DT's for a CABMAN segment, FMS's for
     either FMS source. On the two cars with both trackers the devices report
     different positions, so the track never mixes them. */
  const tp = panel('What the tracker recorded',
    s.source === 'cabman' || !s.source
      ? `${countOf(d.track.length, 'CABMAN reading')}, one every five minutes, from five minutes before to five minutes after`
      : `${countOf(d.track.length, 'FMS reading')}, about six minutes apart, from five minutes before to five minutes after`
        + (s.source === 'fms_trip' ? '. The journey itself is the record FMS wrote; these are the positions around it' : ''));
  root.append(tp.panel);
  if (d.track.length) {
    /* Its own box under the contract only: the old skin draws straight into
       the panel body, as it always did (the golden holds its bytes). */
    const sp = el('div');
    tp.body.append(sp);
    areaChart(sp, d.track.map((r) => ({ t: timeStr(r.captured_at), speed: +r.speed || 0 })),
      { x: 't', y: 'speed', color: '--mk-fill' });
    tp.body.append(tableFrom(d.track.slice(0, 60), [
      { label: 'Time', key: 'captured_at', render: (r) => timeStr(r.captured_at) },
      trackerState, trackerSpeed,
      /* CABMAN DT's pad reading, or FMS's live seat count (occupied at 1 or
         more, the count itself beside it). An FMS fix from before the live
         count was collected (2026-09-23) carries none. */
      { label: 'Seat', key: 'seat_occupied', render: (r) => {
        if (r.source === 'fms') {
          return r.seat_count == null
            ? '<span class="tag dim" title="FMS’s live seat count was not reported on this fix">not reported</span>'
            : Number(r.seat_count) >= 1 ? (pill(`occupied · ${fmt(r.seat_count)}`))
              : '<span class="tag">empty · 0</span>';
        }
        return r.seat_occupied == null
          ? '<span class="tag dim">not reported</span>'
          : r.seat_occupied ? (pill('occupied')) : '<span class="tag">empty</span>';
      } },
      { label: 'Ignition', key: 'ignition', render: (r) => (r.ignition == null ? '—' : r.ignition ? 'on' : 'off') },
      { label: 'Lat', key: 'lat', num: true }, { label: 'Lng', key: 'lng', num: true },
    ], { compact: true }));
    const sn = stillNote(d.track.slice(0, 60));
    if (sn) tp.body.append(sn);
    if (d.track.length > 60) tp.body.append(el('p', 'cap', `First 60 of ${fmt(d.track.length)} readings.`));
    segmentFixes(root, tp.panel, d.track);
  } else {
    empty(tp.body, 'We hold no tracker reading for this time. The journey was worked out from readings we no longer have');
  }

  /* ── the day around it ────────────────────────────────────────────────── */
  if (d.same_day_segments.length > 1) {
    const sd = panel(`Every journey of this car on ${dateStr(s.local_day)}`,
      `${countOf(d.same_day_segments.length, 'record')}, from every sensor, so one ride can be here twice`);
    root.append(sd.panel);
    sd.body.append(segmentTable(d.same_day_segments.map((r) => ({ ...r, drivers: s.drivers }))));
  }

  if (d.custody.length) {
    const cp = panel('Who had this car around that day', 'From the bookings made in it');
    root.append(cp.panel);
    cp.body.append(tableFrom(d.custody, [
      { label: 'Day', key: 'day', render: (r) => dayStr(r.day) },
      { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
      { label: 'Platform', key: 'platform', render: (r) => sourceLabel(r.platform) },
      { label: 'Bookings', key: 'trips', num: true },
    ], { compact: true }));
  }

  if (d.channels_that_day?.length) {
    const ch = panel('Bookings we collected that day, by platform',
      '“No booking” means nothing if a platform was not being read');
    root.append(ch.panel);
    const cb = el('div'); ch.body.append(cb);
    hbars(cb, [...d.channels_that_day].sort((a, b) => b.rows_that_day - a.rows_that_day)
      .map((r) => ({ label: sourceLabel(r.platform), n: +r.rows_that_day || 0, plat: r.platform })),
    { signed: false, colorFor: (x) => sourceToken(x.plat) || '--mk-fill' });
    ch.body.append(el('p', 'cap',
      'For the whole fleet on that day, not for this car. A platform with nothing at all that day was not being read, '
      + 'and could not have shown the missing booking.'));
  }
  segmentAbsence(root, s, d, att);
}

/* ── #segment under the page contract ────────────────────────────────────── */
function segmentBand(root, s, d) {
  const AKB = glanceBand(root, `${verdictLabel(s.verdict)} · ${s.duration_min == null ? 'no end time' : `${fmt(s.duration_min)} min`}, ${timeStr(s.started_at)} → ${timeStr(s.ended_at)}`);
  const unb = s.verdict === 'unauthorized';
  const tiles = [
    s.distance_km == null
      ? { label: unb ? 'Distance with passenger, no booking' : 'Distance', na: 'no distance was measured on this journey', hero: true }
      : { label: unb ? 'Distance with passenger, no booking' : 'Distance', value: `${fmt(s.distance_km, 1)} km`, hero: true,
        sub: d.profile.max_speed != null ? `top speed ${Math.round(d.profile.max_speed)} km/h` : 'no speed recorded' },
    s.nearest_gap_min != null
      ? { label: 'To the nearest booking', value: `${fmt(s.nearest_gap_min)} min`,
        sub: `${s.nearest_platform ? sourceLabel(s.nearest_platform) : 'platform not recorded'}${s.channels_checked ? `; we checked ${platformsOf(s.channels_checked)}` : ''}` }
      : { label: 'To the nearest booking', na: s.channels_checked ? `no booking on ${platformsOf(s.channels_checked)} touched this car near the journey` : 'no nearby booking was recorded against this journey' },
    d.value?.forgone_aed == null
      ? { label: 'Estimated lost revenue', na: lostRevenue(d.value, d._withheld?.REV != null).basis }
      : { label: 'Estimated lost revenue', value: money(d.value.forgone_aed), sub: d.value?.basis || '' },
    s.drivers
      ? { label: 'Had the car that day', value: String(s.drivers).split(',').length > 1 ? `${countOf(String(s.drivers).split(',').length, 'person', 'people')}` : String(s.drivers),
        sub: 'from the bookings made in it; not proof of who was driving' }
      : { label: 'Had the car that day', na: 'no driver is on record for this car that day' },
    { label: 'Tracker readings', value: fmt(d.profile.fixes),
      sub: s.source === 'fms_trip' ? 'around the trip that FMS recorded itself'
        : `${d.profile.observed === null ? 'we do not know if all of it was seen' : d.profile.observed ? 'all of it was seen' : 'part of it was not seen'}`
          + (s.max_gap_min != null ? `; longest gap ${countOf(s.max_gap_min, 'minute')}` : '') },
  ];
  glance(AKB.tilesHost, bandTiles(tiles).tiles);
}
/* What the fixes are: a seat reading or none (no speed or seat invented for
   the rest), which box wrote each, and the largest jump between two. */
function segmentFixes(root, after, track) {
  const p = panel('What those readings hold', 'How many say if the seat was taken, and which tracker wrote them', 'seg-fixes');
  after.after(p.panel);
  const seat = track.filter((r) => r.seat_occupied != null || r.seat_count != null).length;
  const bySrc = new Map(); track.forEach((r) => { const k = r.source || 'unnamed'; bySrc.set(k, (bySrc.get(k) || 0) + 1); });
  const box = el('div'); p.body.append(box);
  hbars(box, [{ label: 'with a seat reading', n: seat }, { label: 'no seat reading', n: track.length - seat }],
    { signed: false, colorFor: (x) => (x.label === 'no seat reading' ? '--grey' : '--mk-fill') });
  const R = (x) => (x * Math.PI) / 180;
  let jump = null;
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1], b = track[i];
    if ([a.lat, a.lng, b.lat, b.lng].some((v) => v == null)) continue;
    const km = 6371 * 2 * Math.asin(Math.sqrt(Math.sin(R(b.lat - a.lat) / 2) ** 2
      + Math.cos(R(a.lat)) * Math.cos(R(b.lat)) * Math.sin(R(b.lng - a.lng) / 2) ** 2));
    const min = (Date.parse(b.captured_at) - Date.parse(a.captured_at)) / 60000;
    if (!jump || km > jump.km) jump = { km, min, at: b.captured_at };
  }
  p.body.append(el('p', 'cap', `Written by ${[...bySrc.entries()].map(([k, n]) => `${esc(k === 'unnamed' ? 'a tracker that is not named' : sourceLabel(k))} ${fmt(n)}`).join(', ')}.`
    + (jump ? ` The largest jump between two readings was ${fmt(jump.km, 2)} km in ${fmt(jump.min, 1)} minutes, at ${timeStr(jump.at)}.` : '')));
}
function segmentAbsence(root, s, d, att) {
  const cells = [
    { label: 'Who was in the car', fig: null, none: 'Not recorded',
      why: att ? 'The name above is an inference. Nobody booked this journey, so no record names the driver or the passenger.'
        : s.verdict === 'unauthorized' ? 'Nobody booked this journey, so no record names the driver. The line above says who had the car that day.'
          : 'The sensor records that a seat was taken, not who sat in it.' },
    { label: 'Where it ended', fig: null, none: s.end_place?.area ? 'Named' : 'Unnamed',
      why: s.end_place?.area ? `${s.end_place.area}, the name our own trips give that place.`
        : s.end_lat != null ? `No trip of ours has given that place a name (${Number(s.end_lat).toFixed(4)}, ${Number(s.end_lng).toFixed(4)}). We do not guess one.`
          : 'No position was recorded for the end of this journey.' },
    /* Both valuations, named — the plan's "name the second valuation". This
       page prices over the segment's calendar month (/api/segment value);
       the list it opens from prices over the reader's window, and the row the
       attribution fetch above already found carries that figure. */
    (att && att.forgone_aed != null && d.value?.forgone_aed != null
      && Math.abs(Number(att.forgone_aed) - Number(d.value.forgone_aed)) < 0.005)
      ? { label: 'What it was worth', fig: money(d.value.forgone_aed),
        why: `At ${money(d.value.aed_per_km)} a kilometre, the average of the journey\u2019s own month. The list uses the average of the period you chose, ${money(att.aed_per_km)}, and gives the same amount here.` }
    : (att && att.forgone_aed != null && d.value?.forgone_aed != null)
      ? { label: 'What it was worth', fig: `${money(d.value.forgone_aed)} or ${money(att.forgone_aed)}`,
        why: `${money(d.value.forgone_aed)} on this page, at ${money(d.value.aed_per_km)} a kilometre, the average of the journey\u2019s own month. `
          + `${money(att.forgone_aed)} on the list, at ${money(att.aed_per_km)}, the average of the period you chose. Both are estimates.` }
      : { label: 'What it was worth', fig: null, none: 'An estimate only',
        why: 'Nobody paid a fare we know of. This page values the distance at the average of the journey\u2019s own month, and the list at the average of the period you chose, so the two can differ a little.' },
  ];
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, cells);
  pageFoot({ colophon: [s.local_day, `${esc(s.plate || '')} · ${segSourceLabel(s)}`] }, root);
}

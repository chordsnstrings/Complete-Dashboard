/* #feeds — which cars are sending tracker and seat data, and whom to call.
   ═══════════════════════════════════════════════════════════════════════════
   Asked for in so many words: "the vehicles numbers active on uber but not
   receiving any seat sensor or FMS data and which one's receiving. the one
   that's receiving will be green, the ones not receiving will be red, along
   with driver names and phone number".

   So: a count at the top, one table, and one line per rule the table is
   built on. Every rule is decided in api/feed_routes.js, which carries the
   measurements behind each; this file only draws what it returns.

   REWRITTEN 2026-12-25 against the audit of 2026-12-24 (nine issues). The
   worst of them: every one of 126 rows said "nothing from CABMAN for any
   Ecosine car" while the CABMAN table under it called all 52 units silent. One
   failed connection was read out as 178 faults in cars. When a whole feed is
   down it is now said ONCE, at the top, and no car and no unit is judged on
   it. Seven tiles held three numbers, each repeated; there are four. And every
   cell named its source, which made each row four lines tall: the source is in
   the heading, the cell holds the state and the time.

   A good state is its word in --sem-pos and a bad one in --sem-neg, as text
   colour on an outline chip: never a fill, never colour alone. */
import { el, esc, panel, loading, tableFrom, note, entity, pill, countOf, plural,
  dtStr, dayStr, dialable, sourceLabel, andList, glance, glanceBand, bandTiles, absenceBand, pageFoot } from './ui.js';
import { fmt } from './charts.js';
import { api, href } from './data.js';
import { dubaiDay, monthYear } from './tz.js';
import { closedBlock } from './access.js';

/* Two seat sensors and one position feed. FMS and CABMAN are separate
   providers and each is meant to send seat data (the operator, 2026-09-23), so
   each has its own column, named for the provider. */
const FEEDS = { fms: 'FMS position', fms_seat: 'FMS seat count', seat: 'CABMAN seat unit' };

const posChip = (word) => `<span class="pill" style="color:var(--sem-pos)">${esc(word)}</span>`;
const negChip = (word, why) => `<span class="pill" style="color:var(--sem-neg)"${why ? ` title="${esc(why)}"` : ''}>${esc(word)}</span>`;
const offChip = (word, why) => `<span class="pill" style="color:var(--grey-strong)"${why ? ` title="${esc(why)}"` : ''}>${esc(word)}</span>`;

/* One feed on one car: the state in a word and the time of the last reading.
   A car the feed has never reported, a fleet with no account and a feed that
   is down are three other facts, and none of them is a fault in the car. */
function feedCell(r, feed, hours) {
  const at = r[`${feed}_at`]; const state = r[`${feed}_state`]; const reason = r[`${feed}_reason`];
  const chip = r[`${feed}_receiving`] ? posChip('Sending')
    : state === 'feed_dark' ? offChip('Feed down', reason)
      : state === 'never' ? negChip('Never sent', reason)
        : state === 'no_account' ? offChip('No account', reason) : negChip(`No data in ${hours} h`, reason);
  return `${chip}${at ? `<div class="dim fd-at">${esc(dtStr(at))}</div>` : ''}`;
}

/* `link` is handed in by the column rather than defined here, so the column
   that names a driver visibly links to one — test/interlinking.test.mjs reads
   each column's own text for the entity() call, and a renderer passed by name
   reads as a dead "Driver" column. */
function driverCell(r, link) {
  const refs = r.driver_refs || [];
  if (!refs.length) return `<span class="ent-off" title="${esc(r.driver_absent || '')}">no driver known</span>`;
  const basis = r.driver_basis === 'uber_assignment' ? null
    : `drove it most on ${r.driver_as_of ? esc(dayStr(`${String(r.driver_as_of).slice(0, 10)}T12:00:00`)) : 'an unrecorded day'}`;
  return `${refs.map(link).join('<br>')}${basis ? `<div class="dim">${basis}</div>` : ''}`;
}

/* THE NUMBER IS ONE TAP AWAY, NOT ON THE WALL. Every driver's phone number
   stood in full on a page of 126 rows, for whoever was looking at the screen
   (audit #8). Who may read them is unchanged: it is the same answer from the
   same address. The page shows a number when it is asked for, one car at a
   time, and keeps it shown when the table is sorted. */
const shownPhones = new Set();
function phoneCell(r) {
  const refs = r.driver_refs || [];
  if (!refs.length) return '<span class="ent-off">no driver known</span>';
  const has = refs.some((d) => dialable(d.phone));
  if (!has) return '<span class="ent-off">no phone on file</span>';
  if (!shownPhones.has(r.plate)) return `<button type="button" class="fd-ph" data-phone="${esc(r.plate)}">Show the number</button>`;
  return refs.map((d) => {
    /* With two drivers each number carries its owner's whole name: a list of
       two numbers beside two names is a guess about which is whose. */
    const who = refs.length > 1 ? `<span class="dim">${esc(d.name || 'name not on file')}: </span>` : '';
    const n = dialable(d.phone);
    return who + (n ? `<a class="lnk" href="tel:${esc(n)}">${esc(n)}</a>` : '<span class="ent-off">no phone on file</span>');
  }).join('<br>');
}
function phoneClicks(host, rows) {
  const by = new Map(rows.map((r) => [r.plate, r]));
  host.addEventListener('click', (e) => {
    const b = e.target.closest?.('button[data-phone]');
    if (!b) return;
    e.stopPropagation();
    shownPhones.add(b.dataset.phone);
    const s = el('span'); s.innerHTML = phoneCell(by.get(b.dataset.phone)); b.replaceWith(s);
    s.querySelector('a')?.focus();
  });
}

/* ── CABMAN: the seat unit against the car's own movement and bookings ─────
   The operator, 2026-10-20: "a separate seat sensor table for cabman … where
   we can see seat sensor data and cabman movement data". The table above says
   whether a reading ARRIVED; this one says whether it can be believed, by the
   two things the pad cannot influence: where CABMAN says the car went, and
   whether a booking says somebody was aboard. Every rule is decided in
   api/feed_routes.js (cabmanSeat) and printed under the table. */
const CAB_CHIP = {
  silent: { word: 'No CABMAN data', bad: true },
  elsewhere: { word: 'Not moving with the car', bad: true },
  no_seat: { word: 'Sends no seat reading', bad: true },
  unreported: { word: 'Quiet during bookings', bad: true },
  pad_dead: { word: 'Never says “passenger”', bad: true },
  pad_misses: { word: 'Misses passengers', bad: true },
  few: { word: 'Too few bookings to judge' },
  no_bookings: { word: 'No booking to check it by' },
  ok: { word: 'Works', good: true },
};
const pct1 = (x) => (x == null ? '' : ` (${fmt(x, 1)}%)`);
const cap1 = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/* A unit counts as gone when its last reading is this much older than the
   newest reading of the whole feed: the other units went on sending. Units
   last read in 2024 stood in the list beside working ones, flag "Active". */
const GONE_DAYS = 30;

function diagnosis(r, ctx) {
  const gone = r.last_at && ctx.feedLast && Date.parse(ctx.feedLast) - Date.parse(r.last_at) > GONE_DAYS * 864e5;
  if (gone) return { chip: negChip('Unit gone'), text: `Unit not seen since ${monthYear(dubaiDay(r.last_at))}: replace or remove it.` };
  if (!r.last_at) return { chip: negChip('Never sent'), text: 'On CABMAN’s list, but it has never sent a reading: check that a unit is fitted.' };
  if (r.verdict === 'silent' && ctx.down) return { chip: offChip('Not judged'), text: '' };
  const c = CAB_CHIP[r.verdict] || { word: r.verdict };
  return { chip: c.bad ? negChip(c.word) : c.good ? posChip(c.word) : pill(c.word), text: cap1(r.verdict_text) };
}

function cabUnitCell(r, hours, down) {
  if (!r.last_at) return negChip('Never sent');
  const chip = r.receiving ? posChip('Sending') : down ? offChip('Feed down') : negChip(`No data in ${hours} h`);
  /* What the unit said at its newest reading, only while it is sending: the
     flag of a reading from 2024 says nothing about today. "Engaged" is the
     seat pad's own state, so it is named as CABMAN's flag and nothing more. */
  const flag = r.receiving ? [r.last_status ? `flag ${r.last_status}` : null,
    r.last_speed == null ? null : Number(r.last_speed) > 0 ? `${fmt(r.last_speed)} km/h` : 'standing'].filter(Boolean).join(' · ') : '';
  return `${chip}<div class="dim fd-at">${esc(dtStr(r.last_at))}</div>${flag ? `<div class="dim">${esc(flag)}</div>` : ''}`;
}

function cabMoveCell(r, days) {
  /* Absent with the route's reason: no measured step is not a car that did
     not move. */
  if (r.km == null) return `<span class="ent-off" title="${esc(r.km_reason || '')}">not measured</span>`;
  if (!r.km) return `did not move<div class="dim">under 0.1 km over ${esc(countOf(r.steps, 'measured step'))}</div>`;
  return `${fmt(r.km, 1)} km`
    + `<div class="dim">moved on ${fmt(r.days_moved)} of the last ${fmt(days)} days</div>`
    + `${r.last_moved_at ? `<div class="dim">last moved ${esc(dtStr(r.last_moved_at))}</div>` : ''}`;
}

function cabSeatCell(r, days) {
  if (!r.seat_readings) return `<span class="ent-off" title="no seat reading in ${esc(String(days))} days">no reading</span>`;
  const head = r.occupied_readings
    ? `“passenger” on ${fmt(r.occupied_readings)} of ${fmt(r.seat_readings)} readings${pct1(r.occupied_pct)}`
    : `never “passenger”: ${countOf(r.seat_readings, 'reading')}, all empty`;
  const km = r.occupied_km == null ? ''
    : `<div class="dim">${fmt(r.occupied_km, 1)} km with a passenger${r.occupied_km_pct == null ? '' : ` (${fmt(r.occupied_km_pct, 1)}% of the km)`}</div>`;
  const last = r.last_occupied_at ? `<div class="dim">last passenger ${esc(dtStr(r.last_occupied_at))}</div>` : '';
  return `${head}${km}${last}`;
}

function cabBookCell(r, days) {
  const b = r.bookings || {};
  if (!b.total) return `<span class="ent-off">no completed booking in ${esc(String(days))} days</span>`;
  const ch = Object.entries(b.platforms || {}).sort((x, y) => y[1] - x[1])
    .map(([p, n]) => `${sourceLabel(p)} ${fmt(n)}`).join(' · ');
  const head = b.read
    ? `“passenger” in ${fmt(b.seat_seen)} of ${fmt(b.read)} bookings${pct1(b.seat_pct)}`
    : `${countOf(b.total, 'booking')}, none with a seat reading`;
  return `${head}<div class="dim">${esc(ch)}</div>`
    + `${b.read && b.no_reading ? `<div class="dim">${esc(countOf(b.no_reading, 'more booking'))} with no seat reading</div>` : ''}`
    + `${b.standing_still ? `<div class="dim">stood still through ${esc(countOf(b.standing_still, 'booking'))}</div>` : ''}`;
}

function renderCabman(host, d, feed) {
  const rows = d.rows || [];
  const t = d.totals || {};
  const v = t.verdicts || {};
  const days = d.days;
  const newest = rows.reduce((a, r) => (r.last_at && (!a || Date.parse(r.last_at) > Date.parse(a)) ? r.last_at : a), feed?.last_at || null);
  const ctx = { down: !!feed?.down || (rows.length > 0 && rows.every((r) => !r.receiving)), feedLast: newest };
  const counts = ctx.down ? [] : [
    v.silent ? `${fmt(v.silent)} with no data` : null,
    v.elsewhere ? `${fmt(v.elsewhere)} not moving with the car` : null,
    v.no_seat ? `${fmt(v.no_seat)} sending no seat reading` : null,
    v.unreported ? `${fmt(v.unreported)} quiet during bookings` : null,
    v.pad_dead ? `${fmt(v.pad_dead)} never saying “passenger”` : null,
    v.pad_misses ? `${fmt(v.pad_misses)} missing passengers` : null,
    /* Every verdict the table can print, so the groups add up to the cars. */
    v.few ? `${fmt(v.few)} with too few bookings to judge` : null,
    v.no_bookings ? `${fmt(v.no_bookings)} with no booking to check against` : null,
    v.ok ? `${fmt(v.ok)} working` : null,
  ].filter(Boolean);
  const p = panel(`CABMAN seat units, last ${days} days`,
    `${countOf(rows.length, 'car')} on CABMAN’s list${counts.length ? `: ${counts.join(', ')}` : ''}.`, 'feeds-cabman');
  p.panel.dataset.feed = 'cabman';
  host.append(p.panel);
  if (ctx.down && rows.length) {
    const n = note(`No unit is judged below: CABMAN has sent nothing from any car since ${newest ? dtStr(newest) : 'before our records'}. `
      + 'A unit is only called gone when the others went on sending after it stopped.', 'warn');
    n.dataset.fx = 'keep';
    p.body.append(n);
  }
  if (d.roster && !d.roster.known && d.roster.basis_reason) p.body.append(note(cap1(d.roster.basis_reason), 'warn'));
  if (!rows.length) {
    p.body.append(note(d.roster?.known ? 'CABMAN’s list holds no car of either fleet.'
      : `CABMAN’s list has not been read, and no CABMAN reading arrived in the last ${days} days.`, 'warn'));
  } else {
    /* With no reading in the whole period the three columns that compare
       readings would say "not measured" on every row; they come back with the
       feed. */
    const any = rows.some((r) => r.km != null || r.seat_readings);
    p.body.append(tableFrom(rows, [
      { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.vehicle_page ? r.plate : null, r.plate)
        + `<div class="dim">${esc(sourceLabel(r.fleet_id))}</div>` },
      { label: 'Diagnosis', key: 'verdict', sortValue: (r) => r.rank, render: (r) => { const x = diagnosis(r, ctx);
        return `${x.chip}${x.text ? `<div>${esc(x.text)}</div>` : ''}` + (ctx.down ? '' : (r.notes || []).map((n) => `<div class="dim">${esc(cap1(n))}</div>`).join('')); } },
      { label: `Last reading (${d.window_hours} h)`, key: 'receiving', sortValue: (r) => (r.last_at ? Date.parse(r.last_at) : 0), render: (r) => cabUnitCell(r, d.window_hours, ctx.down) },
      ...(any ? [{ label: `Movement, ${days} days`, key: 'km', sortValue: (r) => r.km, render: (r) => cabMoveCell(r, days) },
        { label: 'Seat readings', key: 'occupied_readings', sortValue: (r) => r.occupied_pct, render: (r) => cabSeatCell(r, days) }] : []),
      { label: `Against bookings, ${days} days`, key: 'bookings', sortValue: (r) => r.bookings?.seat_pct ?? null, render: (r) => cabBookCell(r, days) },
    ], { sortable: true, sortId: 'feeds-cabman', cards: true, cardLead: 'plate' }));
  }
  if (t.bookings_read) {
    const c = el('p', 'cap', `Of ${fmt(t.bookings)} completed bookings, ${fmt(t.bookings_read)} had a seat reading, and the seat said “passenger” in ${fmt(t.bookings_seat_seen)} of those${
      pct1(Math.round((1000 * t.bookings_seat_seen) / t.bookings_read) / 10)}.`);
    c.dataset.fx = 'keep'; p.body.append(c);
  }
  /* The plates CABMAN stopped listing: counted, with the check that says
     whether any of them was ever ours, never silently dropped. */
  const dep = d.departed || {};
  const when = (dep.groups || []).slice(0, 3).map((g) => `${fmt(g.plates)} last listed ${g.day ? dayStr(`${g.day}T12:00:00`) : 'on an unrecorded day'}`);
  const r = d.rules || {};
  const lines = [
    dep.plates ? ['Not in the table', `${countOf(dep.plates, 'plate')} CABMAN has stopped listing (${andList(when)}${(dep.groups || []).length > 3 ? ', and others' : ''}). `
      + (dep.with_bookings ? `${fmt(dep.with_bookings)} of them did have bookings with us, so look at them on Vehicles.`
        : 'Not one of them ever had a booking with either fleet: they are other companies’ cars that CABMAN used to send.')] : null,
    ['Movement', `from CABMAN’s own positions, never another tracker’s. A step counts when two readings are at most ${r.gap_min} minutes and under ${r.hop_km} km apart. With no such step nothing is measured, and the cell says so. A day is 24 hours counted back from now, and counts as moved at 1 km.`],
    ['Seat readings', 'the pad counts passengers; 1 or more is “passenger”. CABMAN’s own trip flag, Engaged, is the same pad, so it is not a second witness. The bookings and the movement are.'],
    ['Against bookings', `every completed booking on the car (Uber, Bolt, Yango, hotel), checked on the readings from ${r.pad_min} minutes before it was requested, but never before the last booking ended, to ${r.pad_min} minutes after it ended. FMS journeys are not bookings. A hotel booking’s times are not the ride’s (a car waits at the airport for its guest), so its seat is judged from its start to its close, at least about 2 minutes a km and at most 3 hours, and it is never judged for standing still. A booking with no seat reading says nothing about the pad and is counted apart.`],
    ['Diagnosis', `the pad is judged from ${fmt(r.min_bookings)} bookings with a seat reading, and works at ${fmt(Math.round((r.ok_share || 0) * 100))}% or more. The car stood still through a booking of ${r.trip_km} km and ${r.still_min} minutes or more when at least ${r.still_readings} readings, covering ${fmt(Math.round((r.still_cover || 0) * 100))}% of it, moved under ${r.still_km} km. At ${fmt(Math.round((r.elsewhere_share || 0) * 100))}% of the bookings measured, and at least three, the unit may be in another car. A unit is gone when its last reading is ${GONE_DAYS} days older than the newest of the whole feed.`],
  ].filter(Boolean);
  p.body.append(el('div', 'cap', lines.map(([k, x]) => `<div><b>${esc(k)}:</b> ${esc(x)}</div>`).join('')));
}

export async function renderFeeds(root) {
  root.innerHTML = '';
  loading(root);
  /* Asked at the same time as the table above, and settled on its own: a
     failure here costs this table, never the one above it. */
  const cabP = api('/api/vehicles/feeds/cabman').then((x) => ({ x }), (e) => ({ e }));
  let d;
  try { d = await api('/api/vehicles/feeds'); } catch (e) {
    root.innerHTML = '';
    /* Not shown to this reader is an answer with a reason, not a failure. */
    if (e?.name === 'WithheldError') {
      root.append(closedBlock({ view: 'feeds', title: 'This is not shown to your role', detail: e.message }));
      return;
    }
    root.append(note(`The list of cars could not be read: ${e.message}`, 'err'));
    return;
  }
  root.innerHTML = '';
  const rows = d.rows || [];
  const t = d.totals || {};
  const hours = d.window_hours;
  const total = t.vehicles ?? rows.length;
  const noAccount = rows.filter((r) => r.seat_state === 'no_account');
  const noAccountFleets = [...new Set(noAccount.map((r) => sourceLabel(r.fleet_id)))];
  /* From the endpoint, or from the rows when an older answer has no total (a
     cached answer straight after a deploy): the same rule either way. */
  const nd = t.no_data || (() => {
    const dark = rows.filter((r) => !r.seat_receiving && !r.fms_seat_receiving && !r.fms_receiving);
    const fleets = {};
    for (const r of dark) fleets[r.fleet_id || 'unknown'] = (fleets[r.fleet_id || 'unknown'] || 0) + 1;
    const gone = (x) => x === 'never' || x === 'no_account';
    return { vehicles: dark.length, fleets,
      never: dark.filter((r) => gone(r.seat_state) && gone(r.fms_seat_state) && gone(r.fms_state)).length };
  })();
  const feeds = d.feeds || {};
  const ndFleets = Object.entries(nd.fleets || {}).filter(([, n]) => n).map(([f, n]) => `${fmt(n)} ${sourceLabel(f)}`);
  const inService = d.in_service;

  /* ── a feed that is down, once, before anything is judged on it ────────── */
  for (const [f, name, what] of [['seat', 'CABMAN', 'seat readings'], ['fms', 'FMS', 'positions'], ['fms_seat', 'FMS', 'seat counts']]) {
    if (!feeds[f]?.down) continue;
    const b = el('div', 'note err');
    b.dataset.fx = 'keep'; b.dataset.panel = `feeds-down-${f}`;
    b.innerHTML = `<b>${esc(name)}: no ${esc(what)} from any car since ${esc(dtStr(feeds[f].last_at))}.</b> `
      + `Every car stopped together, so this is the connection or its login, not the cars. Fix it on <a class="lnk" href="${esc(href('sources'))}">Collection health</a>. `
      + 'No car is judged on it until it is back.';
    root.append(b);
  }

  const AKB = glanceBand(root, `Readings to ${dtStr(d.as_of)}. Sending means at least one reading in the last ${hours} hours`);
  /* No car on Uber's list is not "every car sent something": with nothing to
     look at, the three counts of what arrived are absent, with that reason
     (reviewed on an empty database, 2026-12-25). */
  const noCar = 'Uber’s list marks no car as active, so there is no car to look at';
  glance(AKB.tilesHost, bandTiles([
    !total ? { label: 'No data at all', na: noCar, key: 'none-no', hero: true } : { label: 'No data at all', value: fmt(nd.vehicles ?? 0), key: 'none-no', hero: true,
      sub: nd.vehicles ? `${countOf(nd.vehicles, 'car')} (${ndFleets.join(', ')})${nd.never ? `, including ${fmt(nd.never)} that ${plural(nd.never, 'has', 'have')} never sent anything` : ''}`
        : `every car sent something in ${hours} hours` },
    { label: 'Active on Uber', value: fmt(total), key: 'active',
      sub: inService ? `of ${countOf(inService.cars, 'car')} in service` : 'on Uber’s own list' },
    !total ? { label: 'Sending FMS data', na: noCar, key: 'fms-yes' } : { label: 'Sending FMS data', value: fmt(t.fms?.receiving ?? 0), key: 'fms-yes',
      sub: feeds.fms?.down ? 'the FMS feed is down' : `${countOf(t.fms?.not_receiving ?? 0, 'car')} not sending. Seat count: ${countOf(t.fms_seat?.receiving ?? 0, 'car')} sending, ${fmt(t.fms_seat?.not_receiving ?? 0)} not` },
    !total ? { label: 'Sending CABMAN data', na: noCar, key: 'seat-yes' } : { label: 'Sending CABMAN data', value: fmt(t.seat?.receiving ?? 0), key: 'seat-yes',
      sub: feeds.seat?.down ? `feed down since ${dtStr(feeds.seat.last_at)}`
        : noAccount.length ? `${fmt((t.seat?.not_receiving ?? 0) - noAccount.length)} not, ${fmt(noAccount.length)} with no account` : `${fmt(t.seat?.not_receiving ?? 0)} not` },
  ]).tiles);

  const fleets = Object.entries(t.fleets || {}).map(([f, n]) => `${fmt(n)} ${sourceLabel(f)}`);
  const p = panel(`${countOf(rows.length, 'car')} active on Uber`,
    fleets.length ? `${fleets.join(', ')}. Cars with data missing come first.` : 'No car to list yet', 'feeds');
  root.append(p.panel);
  if (!rows.length) {
    p.body.append(note('Uber’s list marks no car as active. Either the list has not been read yet, or Uber has no active car on it. '
      + 'Collection health says when it was last read.', 'warn'));
  } else {
    const on = (feed) => (r) => (r[`${feed}_receiving`] ? 1 : 0);
    const head = (feed) => `${FEEDS[feed]} (${hours} h)`;
    p.body.append(tableFrom(rows, [
      { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.vehicle_page ? r.plate : null, r.plate)
        + (!r.seat_receiving && !r.fms_seat_receiving && !r.fms_receiving
          ? `<div class="dim">${['seat_state', 'fms_seat_state', 'fms_state'].every((k) => r[k] === 'never' || r[k] === 'no_account')
            ? 'no data ever' : 'no data at all'}</div>` : '') },
      { label: 'Fleet', key: 'fleet_id', render: (r) => esc(sourceLabel(r.fleet_id)) },
      { label: head('fms'), key: 'fms_receiving', sortValue: on('fms'), render: (r) => feedCell(r, 'fms', hours) },
      { label: head('fms_seat'), key: 'fms_seat_receiving', sortValue: on('fms_seat'), render: (r) => feedCell(r, 'fms_seat', hours) },
      { label: head('seat'), key: 'seat_receiving', sortValue: on('seat'), render: (r) => feedCell(r, 'seat', hours) },
      /* A driver page is addressed by the PERSON where the spine has placed
         the account, and by the account otherwise — see "A DRIVER PAGE IS
         ADDRESSED BY THE PERSON" in docs/COVERAGE.md. Neither: plain text,
         not a dead link, which entity() does on a null id. */
      { label: 'Driver', key: 'driver_refs', sortValue: (r) => String(r.driver_refs?.[0]?.name || '').toLowerCase() || null,
        render: (r) => driverCell(r, (d) => entity('driver', d.person_id != null ? `p${d.person_id}` : d.id,
          d.name || 'name not on file')) },
      { label: 'Phone', key: 'phone', sortValue: (r) => r.driver_refs?.[0]?.phone || null, render: phoneCell },
    ], { sortable: true, sortId: 'feeds', cards: true, cardLead: 'plate' }));
    phoneClicks(p.body, rows);
  }
  const off = d.off_list || [];
  if (inService && (rows.length || off.length)) {
    const c = el('p', 'cap'); c.dataset.fx = 'keep'; c.dataset.panel = 'feeds-off-list';
    c.innerHTML = off.length
      ? `${esc(countOf(off.length, 'car'))} in service ${plural(off.length, 'is', 'are')} not on this list, because Uber does not have ${plural(off.length, 'it', 'them')} as active: ${
        off.map((x) => entity('vehicle', x.plate, x.plate)).join(', ')}. In service means active on Uber, or a completed booking on any platform in the last ${fmt(inService.days)} days.`
      : `Every car in service is on this list. In service means active on Uber, or a completed booking on any platform in the last ${fmt(inService.days)} days.`;
    p.body.append(c);
  }

  const cab = await cabP;
  if (cab.x) renderCabman(root, cab.x, feeds.seat);
  else if (cab.e?.name === 'WithheldError') {
    root.append(closedBlock({ view: 'feeds', title: 'The CABMAN table is not shown to your role', detail: cab.e.message }));
  } else root.append(note(`The CABMAN table could not be read: ${cab.e?.message || 'no answer'}`, 'err'));

  /* One short line per rule. The fleets holding each account come from the
     collector's own configuration, so these lines cannot drift from it. They
     are also THIS PAGE'S SOURCE LINE, and carry .srcline for that reason: the
     shell stamps every page that has none with a count of bookings, which is
     not what this page is built from. */
  const names = (list) => andList((list || []).map((f) => sourceLabel(f)));
  const rules = [
    ['Active on Uber', 'Uber’s own list marks the car as active. We read it every 30 minutes, for both fleets.'],
    [FEEDS.fms, `the live position from FMS (InfoTrack), with an account for ${names(d.accounts?.fms) || 'no fleet'}.`],
    [FEEDS.fms_seat, `the passenger count FMS reports live (every 2 minutes) or on each trip (every 30 minutes), whichever is newer, for ${names(d.accounts?.fms_seat) || 'no fleet'}.`],
    [FEEDS.seat, `the CABMAN seat pad, read every 5 minutes. We hold an account for ${names(d.accounts?.seat) || 'no fleet'}.`],
    ['Sending', `at least one reading in the last ${hours} hours. A tracker reports every few minutes while the car is driving and goes quiet for hours when it is parked, so a shorter time would mark parked cars. Fleet right now asks another question: it calls a position old after 30 minutes.`],
    ['Matched by', 'the plate, in capitals with no spaces or dashes.'],
    ['CABMAN table', 'CABMAN’s own readings for the cars on its list, held against the completed bookings on each car. It is the one place on this page a booking is read.'],
    ['Driver', 'whoever Uber assigns to the car, or, where it assigns nobody, whoever drove it most on the latest day with a trip. The phone is from the driver’s own record.'],
  ];
  root.append(el('div', 'cap srcline',
    rules.map(([k, v]) => `<div><b>${esc(k)}:</b> ${esc(v)}</div>`).join('') + `<div><a class="lnk" href="${esc(href('live'))}">Fleet right now</a></div>`));
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    noAccount.length ? { label: 'Cars CABMAN cannot see', hl: true, fig: countOf(noAccount.length, 'car'),
      why: `We hold no CABMAN account for ${andList(noAccountFleets)}, so its cars can never send us a CABMAN reading. That is not a fault in the car.` } : null,
    { label: 'Why a car sends nothing', fig: null, none: 'Not recorded',
      why: 'No tracker says why it stopped: a loose cable, no signal, a car in the garage and a unit that was removed all look the same from here.' },
  ].filter(Boolean));
  pageFoot({ colophon: ['Uber’s vehicle list and the tracker feeds', countOf(rows.length, 'car')] }, root);
}

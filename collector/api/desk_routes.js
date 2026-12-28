/* COMPLAINTS AND LOST PROPERTY: /api/desk/* (api/public/complaints.js is the
   page, sql/schema_v186.sql the tables, api/public/desk_model.js the words).
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. A lost phone and a hotel's complaint lived
   in a chat, so nobody could say who followed it or how it ended.

   WHO MAY WRITE. The brief names Operations, Dispatch, Safety and HR. No new
   right was made: the change needs finding.own (Operations, Safety, Management),
   drivers.categorise (Operations, HR) or export (the one action the Dispatcher
   holds beside asking the assistant), AND somebody who may see contact details
   (class CT), which leaves the Technician and the Analyst out. Finance passes by
   the same door. Read by whoever sees drivers' names.

   THE PASSENGER'S NAME AND PHONE are class PAX. Operations and the Dispatcher
   hold totals only of it, so they type a number and cannot read it again; the
   answer says there is one (`has_contact`) and the page says who can.

   WHO DROVE is found, never guessed: the bookings of the car around that minute
   with how far off each is, or the handover and the last booking before it, and a
   person chooses (find below). */
import { payForms, no, missing, clash, text, reason, isDay, day as aDay, id as anId, blank, personOf } from './pay_form.js';
import { KINDS, REPORTED, CHANNELS, WHERE, OUTCOMES, nameOf, outcomesFor } from './public/desk_model.js';
import { SUPERVISORS } from './ledger_routes.js';
import { dubaiIso } from '../src/util.js';

const PLATFORMS = ['uber', 'bolt', 'yango', 'hotel'];
const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const at = (c) => `to_char(${c} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI')`;
const oneOf = (list, v, ask) => { const s = String(v ?? ''); if (!list.some((x) => x[0] === s)) no(ask); return s; };
const say = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const ROW = `SELECT c.id::int AS id, c.kind, c.reported_by, c.channel, ${at('c.reported_at')} AS reported_at, ${at('c.happened_at')} AS happened_at, c.words, c.item, c.item_where, c.platform, c.booking, c.plate, c.person_id::int AS person_id, d.full_name AS driver, c.fleet_id,
    c.follow_by, ${ymd('c.due_on')} AS due_on, c.entered_by, ${at('c.entered_at')} AS entered_at, c.outcome, c.refund_said::float AS refund_said, c.closed_words, c.closed_by, ${at('c.closed_at')} AS closed_at, c.undone_by, ${at('c.undone_at')} AS undone_at, c.undone_why,
    (c.closed_at IS NULL AND c.undone_at IS NULL AND c.due_on < $1::date) AS overdue, ($1::date - c.due_on)::int AS days_late, (c.passenger_name IS NOT NULL OR c.passenger_contact IS NOT NULL) AS has_contact
  FROM complaint c LEFT JOIN driver d ON d.id = c.person_id`;
/* Late ones first, then by the day they are due, then the finished, newest first. */
const ORDER = `ORDER BY c.closed_at IS NOT NULL, CASE WHEN c.closed_at IS NULL THEN c.due_on END, c.id DESC`;
const words = (r) => ({ ...r, kind_name: nameOf(KINDS, r.kind), reported_by_name: nameOf(REPORTED, r.reported_by), channel_name: nameOf(CHANNELS, r.channel), item_where_name: r.item_where ? nameOf(WHERE, r.item_where) : null, outcome_name: r.outcome ? nameOf(OUTCOMES, r.outcome) : null });

export function deskRoutes(app, { q, wrap, tx }) {
  const { fleetOf, read, write } = payForms({ q, wrap, tx });
  const step = (tq, id, by, what, o = {}) => tq(`INSERT INTO complaint_step (complaint_id, by, what, was, now_is, words) VALUES ($1, $2, $3, $4, $5, $6)`, [id, by, what, o.was ?? null, o.now ?? null, o.words ?? null]);
  const get = async (tq, v, { lock = true } = {}) => { const id = anId(v, 'That complaint'); const [c] = await tq(`SELECT *, ${ymd('due_on')} AS due FROM complaint WHERE id = $1::bigint${lock ? ' FOR UPDATE' : ''}`, [id]); if (!c) missing('There is no such complaint.'); if (c.undone_at) clash('That complaint was taken back.'); return { ...c, id: Number(c.id) }; };
  const late = (v, what) => { const s = String(v ?? '').trim(); if (!s) return null; const t = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? new Date(`${s}:00+04:00`) : new Date(s); if (Number.isNaN(t.getTime())) no(`${what} must be a real date and time.`); if (t.getTime() > Date.now() + 5 * 6e4) no(`${what} cannot be in the future.`); return t.toISOString(); };

  app.get('/api/desk/complaints', read(async (req) => {
    const today = dubaiIso(); const fleet = fleetOf(req); const state = ['open', 'closed', 'all'].includes(String(req.query.state)) ? String(req.query.state) : 'open';
    const person = blank(req.query.person_id) ? null : anId(req.query.person_id, 'That driver'); const plate = blank(req.query.plate) ? null : String(req.query.plate).trim().toUpperCase();
    const where = `c.undone_at IS NULL AND ($2::text IS NULL OR c.fleet_id = $2) AND ($3::bigint IS NULL OR c.person_id = $3) AND ($4::text IS NULL OR c.plate = $4)`;
    const [rows, [n], [loose]] = await Promise.all([
      q(`${ROW} WHERE ${where} AND ($5 = 'all' OR ($5 = 'open') = (c.closed_at IS NULL)) ${ORDER} LIMIT 500`, [today, fleet, person, plate, state]),
      q(`SELECT count(*) FILTER (WHERE c.closed_at IS NULL)::int AS open, count(*) FILTER (WHERE c.closed_at IS NULL AND c.due_on < $1::date)::int AS overdue, count(*) FILTER (WHERE c.closed_at IS NULL AND c.kind = 'lost_item')::int AS lost, count(*) FILTER (WHERE c.closed_at IS NULL AND c.person_id IS NULL)::int AS no_driver,
          count(*) FILTER (WHERE c.closed_at IS NOT NULL)::int AS closed, count(*) FILTER (WHERE c.closed_at > now() - interval '30 days')::int AS closed_30, count(*)::int AS ever FROM complaint c WHERE ${where}`, [today, fleet, person, plate]),
      /* With one fleet chosen, a complaint nobody has tied to a car or a driver
         is in neither fleet: counted, so it is not lost a second time. */
      q(`SELECT count(*)::int AS n FROM complaint WHERE undone_at IS NULL AND closed_at IS NULL AND fleet_id IS NULL AND $1::text IS NOT NULL`, [fleet]),
    ]);
    return { today, state, rows: rows.map(words), counts: n, no_fleet: loose.n };
  }));

  app.get('/api/desk/complaint', read(async (req) => {
    const today = dubaiIso(); const id = anId(req.query.id, 'That complaint'); const fleet = fleetOf(req);
    const [c] = await q(`${ROW} WHERE c.id = $2::bigint AND ($3::text IS NULL OR c.fleet_id = $3)`, [today, id, fleet]); if (!c) missing('There is no such complaint.');
    const [[pax], steps, [trip]] = await Promise.all([q(`SELECT passenger_name, passenger_contact FROM complaint WHERE id = $1::bigint`, [id]),
      q(`SELECT id::int AS id, ${at('at')} AS at, by, what, was, now_is, words FROM complaint_step WHERE complaint_id = $1::bigint ORDER BY id DESC`, [id]),
      c.booking ? q(`SELECT platform, external_id AS booking, ${at('requested_at')} AS at, plate, status, pickup_addr AS from_place, dropoff_addr AS to_place FROM trip WHERE platform = $1 AND external_id = $2`, [c.platform, c.booking]) : []]);
    return { today, ...words(c), ...pax, trip: trip || null, steps };
  }));

  /* What the form chooses from. Whoever has an account or was named before can
     follow a complaint; the four names of the forms are always there. */
  app.get('/api/desk/people', read(async () => {
    const l = await q(`SELECT coalesce(nullif(btrim(name), ''), split_part(email, '@', 1)) AS name FROM access_user WHERE status = 'active' UNION SELECT follow_by FROM complaint WHERE undone_at IS NULL`);
    const seen = new Map(); for (const x of [...l.map((r) => r.name), ...SUPERVISORS.map((s) => s[0].toUpperCase() + s.slice(1))]) if (x && !seen.has(x.toLowerCase())) seen.set(x.toLowerCase(), x);
    return { people: [...seen.values()].sort((a, b) => a.localeCompare(b)) };
  }));

  /* THE TRIP: by its number, or by the car (or the driver) and the time. Six
     hours back and two on, the nearest first: a passenger says "about nine". */
  app.get('/api/desk/find', read(async (req) => {
    const booking = text(req.query.booking, 'The booking number', 80); const plate = blank(req.query.plate) ? null : String(req.query.plate).trim().toUpperCase(); const person = blank(req.query.person_id) ? null : anId(req.query.person_id, 'That driver'); const when = late(req.query.at, 'The time');
    const COLS = `t.platform, t.external_id AS booking, ${at('t.requested_at')} AS at, ${at('t.ended_at')} AS ended_at, t.plate, t.fleet_id, t.status, coalesce(d.id, NULL)::int AS person_id, coalesce(d.full_name, t.driver_name) AS driver, t.pickup_addr AS from_place, t.dropoff_addr AS to_place`;
    const FROM = `FROM trip t LEFT JOIN driver_platform_id i ON i.platform = t.platform AND i.external_id = t.driver_ext_id AND i.detached_at IS NULL LEFT JOIN driver d ON d.id = i.driver_id`;
    if (booking) { const rows = await q(`SELECT ${COLS}, NULL::int AS minutes ${FROM} WHERE t.platform = ANY($1) AND t.external_id = $2 LIMIT 5`, [PLATFORMS, booking]); return { by: 'booking', rows, had: null, none: rows.length ? null : 'No booking with that number is on record. A booking from today may not be read yet.' }; }
    if (!when || !(plate || person)) no('Give the booking number, or the car (or the driver) and about when it was.');
    const accounts = person ? await q(`SELECT external_id AS x FROM driver_platform_id WHERE driver_id = $1::bigint AND detached_at IS NULL`, [person]) : [];
    const rows = await q(`SELECT ${COLS}, round(extract(epoch FROM (greatest(t.requested_at - $2::timestamptz, $2::timestamptz - coalesce(t.ended_at, t.requested_at), interval '0'))) / 60)::int AS minutes ${FROM}
      WHERE t.platform = ANY($1) AND t.requested_at BETWEEN $2::timestamptz - interval '6 hours' AND $2::timestamptz + interval '2 hours' AND ${plate ? 't.plate = $3' : 't.driver_ext_id = ANY($3::text[])'} ORDER BY minutes, t.requested_at DESC LIMIT 8`, [PLATFORMS, when, plate || accounts.map((a) => a.x)]);
    /* No booking then: who had the car, by the last handover or booking before. */
    let had = null;
    if (plate && !rows.length) [had] = await q(`SELECT * FROM (
        SELECT h.at AS t, ${at('h.at')} AS at, h.to_person::int AS person_id, coalesce(d.full_name, 'the office') AS driver, 'handover' AS from_what FROM car_handover h LEFT JOIN driver d ON d.id = h.to_person WHERE h.plate = $1 AND h.undone_at IS NULL AND h.at <= $2
        UNION ALL (SELECT t.requested_at, ${at('t.requested_at')}, d.id::int, coalesce(d.full_name, t.driver_name), 'booking' ${FROM} WHERE t.plate = $1 AND t.platform = ANY($3) AND t.requested_at <= $2 ORDER BY t.requested_at DESC LIMIT 1)) x ORDER BY t DESC LIMIT 1`, [plate, when, PLATFORMS]);
    if (had) delete had.t;
    return { by: plate ? 'car' : 'driver', rows, had: had || null, none: rows.length ? null : plate ? 'No booking of this car is on record from 6 hours before to 2 hours after.' : 'No booking of this driver is on record from 6 hours before to 2 hours after.' };
  }));

  /* The car, the driver and the booking as typed or chosen, checked together. A
     booking says all three itself, so nobody can tie it to another driver. */
  async function trip(tq, b) {
    if (!blank(b.booking)) {
      const [t] = await tq(`SELECT t.platform, t.external_id, t.plate, t.fleet_id, t.requested_at, i.driver_id::int AS person_id FROM trip t LEFT JOIN driver_platform_id i ON i.platform = t.platform AND i.external_id = t.driver_ext_id AND i.detached_at IS NULL WHERE t.platform = $1 AND t.external_id = $2`, [String(b.platform || ''), String(b.booking).trim()]);
      if (!t) missing('That booking is not on record. Look for it again.');
      return { platform: t.platform, booking: t.external_id, plate: t.plate, person_id: t.person_id ?? (blank(b.person_id) ? null : (await personOf(tq, b.person_id)).id), fleet_id: t.fleet_id, happened_at: t.requested_at };
    }
    const plate = blank(b.plate) ? null : String(b.plate).trim().toUpperCase(); let fleet = null;
    if (plate) { const [v] = await tq(`SELECT fleet_id FROM vehicle WHERE upper(replace(plate, ' ', '')) = replace($1, ' ', '') UNION ALL SELECT fleet_id FROM car_plate WHERE plate = $1 AND undone_at IS NULL LIMIT 1`, [plate]); if (!v) no(`${plate} is not on our car list.`); fleet = v.fleet_id; }
    const p = blank(b.person_id) ? null : await personOf(tq, b.person_id);
    if (p && !fleet) { const [f] = await tq(`SELECT s.fleet_id FROM driver_platform_id m JOIN driver_platform_state s ON s.platform = m.platform AND s.driver_ext_id = m.external_id WHERE m.driver_id = $1 AND m.detached_at IS NULL AND s.fleet_id IS NOT NULL ORDER BY s.observed_at DESC NULLS LAST LIMIT 1`, [p.id]); fleet = f?.fleet_id || null; }
    return { platform: null, booking: null, plate, person_id: p?.id ?? null, fleet_id: fleet, happened_at: null };
  }
  const namesOf = async (tq, t) => { const [d] = t.person_id ? await tq(`SELECT full_name AS name FROM driver WHERE id = $1`, [t.person_id]) : []; return [t.plate, d?.name || (t.person_id ? `driver ${t.person_id}` : null)].filter(Boolean).join(', ') || null; };

  app.post('/api/desk/complaint', write(async (tq, b, by, { fleet }) => {
    const kind = oneOf(KINDS, b.kind, 'Say what it is about.'); const from = oneOf(REPORTED, b.reported_by, 'Say who reported it.'); const channel = oneOf(CHANNELS, b.channel, 'Say how it reached us.');
    const said = text(b.words, 'What happened', 4000); if (!said || said.length < 5) no('Write what happened.');
    const item = kind === 'lost_item' ? text(b.item, 'The item', 200) : null; if (kind === 'lost_item' && !item) no('Say what was lost.');
    const where = kind === 'lost_item' ? oneOf(WHERE, b.item_where || 'not_known', 'Say where the item is now.') : null;
    const follow = text(b.follow_by, 'The name', 120); if (!follow) no('Say who follows it up.'); const due = aDay(b.due_on, 'The day it must be done by'); const today = dubaiIso(); if (due < today) no('The day it must be done by is over. Choose today or a later day.');
    const t = await trip(tq, b); const when = late(b.happened_at, 'When it happened') || t.happened_at;
    /* The same thing told twice: the hotel and the passenger both call. */
    const [dup] = await tq(`SELECT id::int AS id, entered_by AS by, ${at('entered_at')} AS at FROM complaint WHERE undone_at IS NULL AND kind = $1 AND entered_at > now() - interval '14 days' AND ((booking IS NOT NULL AND platform = $2 AND booking = $3) OR ($4::text IS NOT NULL AND plate = $4 AND happened_at::date = $5::timestamptz::date) OR lower(btrim(words)) = lower($6)) ORDER BY id DESC LIMIT 1`, [kind, t.platform, t.booking, t.plate, when, said]);
    if (dup && b.again !== true) clash(`It may be recorded already: number ${dup.id}, by ${dup.by} on ${dup.at}.`, { same_case: dup.id });
    const [r] = await tq(`INSERT INTO complaint (kind, reported_by, channel, reported_at, happened_at, words, passenger_name, passenger_contact, item, item_where, platform, booking, plate, person_id, fleet_id, follow_by, due_on, entered_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::date, $18) RETURNING id::int AS id`, [kind, from, channel, late(b.reported_at, 'When it was reported') || new Date().toISOString(), when, said, text(b.passenger_name, 'The passenger’s name', 120), text(b.passenger_contact, 'The passenger’s phone or e-mail', 120), item, where, t.platform, t.booking, t.plate, t.person_id, t.fleet_id || fleet, follow, due, by]);
    await step(tq, r.id, by, 'recorded'); const who = await namesOf(tq, t);
    return { id: r.id, about: who, no_driver: !t.person_id, sentence: `Number ${r.id}: ${nameOf(KINDS, kind).toLowerCase()}${who ? `, ${who}` : ', no car and no driver yet'}. ${follow} follows it, until ${say(due)}.` };
  }));

  /* ONE STEP AT A TIME, each a line of the history: a note, who follows it, by
     when, the trip once it is found, where the item is. */
  app.post('/api/desk/step', write(async (tq, b, by) => {
    const c = await get(tq, b.id); const what = String(b.what || ''); const note = text(b.words, 'The note', 2000);
    if (what === 'opened') { if (!c.closed_at) clash('It is open already.'); const why = reason(b.words, 'Say why it is opened again.'); const due = aDay(b.due_on, 'The day it must be done by'); if (due < dubaiIso()) no('Choose today or a later day.');
      await tq(`UPDATE complaint SET outcome = NULL, refund_said = NULL, closed_words = NULL, closed_by = NULL, closed_at = NULL, due_on = $2::date WHERE id = $1`, [c.id, due]); await step(tq, c.id, by, 'opened', { was: nameOf(OUTCOMES, c.outcome), now: due, words: why }); return { id: c.id, sentence: `Number ${c.id} is open again, until ${say(due)}.` }; }
    if (c.closed_at) clash('It is closed. Open it again first.');
    if (what === 'note') { if (!note) no('Write the note.'); await step(tq, c.id, by, 'note', { words: note }); return { id: c.id, sentence: 'The note is kept.' }; }
    if (what === 'follow') { const now = text(b.follow_by, 'The name', 120); if (!now) no('Say who follows it up.'); const due = blank(b.due_on) ? c.due : aDay(b.due_on, 'The day'); if (now === c.follow_by && due === c.due) clash('That is how it stands already.'); if (due !== c.due && due < dubaiIso()) no('Choose today or a later day.');
      await tq(`UPDATE complaint SET follow_by = $2, due_on = $3::date WHERE id = $1`, [c.id, now, due]);
      if (now !== c.follow_by) await step(tq, c.id, by, 'follow', { was: c.follow_by, now, words: note }); if (due !== c.due) await step(tq, c.id, by, 'due', { was: c.due, now: due, words: now === c.follow_by ? note : null }); return { id: c.id, sentence: `${now} follows it, until ${say(due)}.` }; }
    if (what === 'trip') { const t = await trip(tq, b); if (!t.plate && !t.person_id) no('Choose the trip, the car or the driver.'); const was = await namesOf(tq, c); const now = await namesOf(tq, t);
      await tq(`UPDATE complaint SET platform = $2, booking = $3, plate = $4, person_id = $5, fleet_id = coalesce($6, fleet_id), happened_at = coalesce($7, happened_at) WHERE id = $1`, [c.id, t.platform, t.booking, t.plate, t.person_id, t.fleet_id, t.happened_at || late(b.happened_at, 'When it happened')]);
      await step(tq, c.id, by, 'trip', { was, now, words: note }); return { id: c.id, sentence: `It is about ${now}.` }; }
    if (what === 'item') { if (c.kind !== 'lost_item') clash('Nothing was lost here.'); const now = oneOf(WHERE, b.item_where, 'Say where the item is now.'); if (now === c.item_where && !note) clash('That is where it is already.');
      await tq(`UPDATE complaint SET item_where = $2 WHERE id = $1`, [c.id, now]); await step(tq, c.id, by, 'item', { was: nameOf(WHERE, c.item_where), now: nameOf(WHERE, now), words: note }); return { id: c.id, sentence: `The item: ${nameOf(WHERE, now).toLowerCase()}.` }; }
    return no('Say what to add.');
  }));

  app.post('/api/desk/close', write(async (tq, b, by) => {
    const c = await get(tq, b.id); if (c.closed_at) clash('It is closed already.'); const outcome = String(b.outcome || ''); if (!outcomesFor(c.kind).some((x) => x[0] === outcome)) no('Say how it ended.');
    const said = text(b.words, 'The note', 2000); let refund = null;
    if (outcome === 'refunded') { const s = String(b.refund ?? '').replace(/,/g, '').trim(); if (!/^\d{1,7}(\.\d{1,2})?$/.test(s) || !(Number(s) > 0)) no('Say how much was given back, in AED.'); refund = Number(s); }
    if (['solved', 'not_justified'].includes(outcome) && !said) no(outcome === 'solved' ? 'Say in a few words how it was put right.' : 'Say in a few words why it is not justified.');
    if (outcome === 'warning' && !c.person_id) no('Say first which driver it is about.');
    await tq(`UPDATE complaint SET outcome = $2, refund_said = $3, closed_words = $4, closed_by = $5, closed_at = now()${outcome === 'returned' ? ", item_where = 'given_back'" : outcome === 'not_found' ? ", item_where = 'not_found'" : ''} WHERE id = $1`, [c.id, outcome, refund, said, by]);
    await step(tq, c.id, by, 'closed', { now: nameOf(OUTCOMES, outcome), words: [refund ? `AED ${refund.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} said to be given back, not booked here.` : null, said].filter(Boolean).join(' ') || null });
    return { id: c.id, outcome, person_id: c.person_id == null ? null : Number(c.person_id), sentence: `Number ${c.id} is closed: ${nameOf(OUTCOMES, outcome).toLowerCase()}.` };
  }));

  app.post('/api/desk/undo', write(async (tq, b, by) => {
    const c = await get(tq, b.id); const why = reason(b.why); await tq(`UPDATE complaint SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [c.id, by, why]); await step(tq, c.id, by, 'taken_back', { words: why });
    return { id: c.id, sentence: `Number ${c.id} is taken back.` };
  }));
}

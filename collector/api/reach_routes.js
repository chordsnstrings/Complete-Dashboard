/* REACHING A DRIVER, AND HANDING THE SHIFT ON: phone numbers for the Call button,
   what each call gave, who has a car, and the note for the next shift.
   ─────────────────────────────────────────────────────────────────────────
   FIX-STATUS OPSDAY, 2026-12-30 (sql/schema_v197.sql; the page parts are
   api/public/reach.js and myshift.js). The audit of Operations' day counted two
   to five presses between "this driver is late" and the number on the phone, and
   two people of one shift ringing the same driver because no page said that
   somebody had.

   THE NUMBERS ARE ONE ANSWER, asked once by a page and kept in its memory: every
   list then has its Call button without a phone field of its own, and the class
   that guards a number (CT) is asked in one place. The number is the one HR set,
   then Uber's, then HR's list (src/driver_sms.js, the order a text uses). A text
   is not sent where that is in doubt; a person who rings hears who answers, so a
   doubtful number is given with the doubt.

   A CALL IS WRITTEN DOWN AS IT WAS HEARD, by one press: coming, no answer, sick,
   day off. It changes no plan, no leave and no list; it is there to be seen. */
import { payForms, no, missing, clash, reason, text, blank, id as anId, personOf } from './pay_form.js';
import { loadPhoneBook } from '../src/driver_sms.js';
import { uaeMobile } from '../src/smsala.js';
import { inFleetSql, notInFleet, NOT_THIS_FLEET } from '../src/person_fleet.js';
import { carKnown } from './car_known.js';
import { dubaiIso } from '../src/util.js';
import { RESULTS, ABOUT } from './public/reach_model.js';

const at = (c) => `to_char(${c} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI')`;
const label = (list, code) => list.find((x) => x.code === code)?.label || code;
const CALL = `SELECT c.id::int AS id, c.person_id::int AS person_id, d.full_name AS name, c.result, c.about, c.words, c.called_by AS by, ${at('c.called_at')} AS at, to_char(c.on_day, 'YYYY-MM-DD') AS day, c.undone_by, ${at('c.undone_at')} AS undone_at, c.undone_why
  FROM driver_call c LEFT JOIN driver d ON d.id = c.person_id`;
const said = (r) => ({ ...r, result_label: label(RESULTS, r.result), about_label: label(ABOUT, r.about) });

/** One number for each driver, the way a text finds it, with any doubt said. */
export async function contacts(q, { fleet = null, today = dubaiIso() } = {}) {
  const [book, keep, filed] = await Promise.all([loadPhoneBook(q),
    fleet ? q(`SELECT d.id::text AS id FROM driver d WHERE ${inFleetSql('d.id', '$2', '$1')}`, [fleet, today]) : null,
    /* Every number a platform files, as it is: a foreign mobile cannot be texted
       and can be rung, and an account nobody has joined to a driver yet has a
       number and no record. */
    q(`SELECT c.driver_ext_id AS account, max(c.phone) AS phone, max(p.driver_id)::text AS person, bool_or($1::text IS NULL OR c.fleet_id = $1) AS mine FROM driver_compliance c
        LEFT JOIN driver_platform_id p ON p.platform = c.platform AND p.external_id = c.driver_ext_id AND p.detached_at IS NULL
        WHERE c.phone IS NOT NULL AND btrim(c.phone) <> '' GROUP BY 1`, [fleet])]);
  /* A UAE mobile before a foreign one: a driver with an old number from abroad on
     Uber and a UAE one on the hotel channel was rung abroad (2026-12-30). */
  const other = new Map(filed.filter((r) => r.person).sort((a, b) => !!uaeMobile(a.phone) - !!uaeMobile(b.phone)).map((r) => [r.person, uaeMobile(r.phone) || r.phone])); const plus = (n) => (n && /^971\d+$/.test(n) ? `+${n}` : n);
  const mine = keep ? new Set(keep.map((r) => r.id)) : null; const out = [];
  for (const person of new Set([...book.personAccounts.keys(), ...book.setNums.keys()])) {
    if (mine && !mine.has(person)) continue;
    const uber = [...(book.uberNums.get(person) || [])]; const hr = [...(book.hrNums.get(person) || [])]; const set = book.setNums.get(person) || null;
    const all = [...new Set([set, ...uber, ...hr].filter(Boolean))]; const phone = set || uber[0] || hr[0] || other.get(person) || null;
    const shared = phone && [...(book.owners.get(phone) || [])].some((o) => o !== `p:${person}`);
    const doubt = !phone ? null : shared ? 'This number is on another record too, so somebody else may answer.' : !set && (uber.length > 1 || (!uber.length && hr.length > 1)) ? `One of ${all.length} numbers on record.` : null;
    out.push({ person_id: Number(person), phone: plus(phone), doubt, accounts: [...new Set((book.personAccounts.get(person) || []).map((a) => a.id))] });
  }
  return { people: out, loose: filed.filter((r) => !r.person && r.mine).map((r) => ({ account: r.account, phone: r.phone })) };
}

export function reachRoutes(app, { q, wrap, tx }) {
  const { fleetOf, read, write } = payForms({ q, wrap, tx });

  app.get('/api/contacts', read(async (req) => contacts(q, { fleet: fleetOf(req) })));

  /* { plate, at? }: who had it, where it is, its kilometers and its battery. */
  app.get('/api/cars/known', read(async (req) => {
    const v = String(req.query.at || '').trim(); let when = null;
    if (v) { const t = new Date(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00+04:00` : v); if (Number.isNaN(t.getTime())) no('That is not a moment.'); if (t.getTime() < Date.now() - 6e4) when = t.toISOString(); }
    if (blank(req.query.plate)) no('Type the plate of the car.');
    const k = await carKnown(q, { plate: req.query.plate, fleet: fleetOf(req), at: when }); if (!k) missing('This plate is not on our list of cars.'); return k;
  }));

  app.get('/api/calls', read(async (req) => {
    const fleet = fleetOf(req); const today = dubaiIso(); const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day || '')) ? String(req.query.day) : today;
    const inFleet = `($1::text IS NULL OR ${inFleetSql('c.person_id', '$2', '$1')})`;
    const rows = blank(req.query.person_id) ? await q(`${CALL} WHERE c.on_day = $2::date AND c.undone_at IS NULL AND ${inFleet} ORDER BY c.id DESC LIMIT 1000`, [fleet, day])
      : await q(`${CALL} WHERE c.person_id = $3::bigint AND c.on_day > $2::date - 90 AND ${inFleet} ORDER BY c.id DESC LIMIT 100`, [fleet, day, anId(req.query.person_id, 'That driver')]);
    return { day, today, rows: rows.map(said) };
  }));

  app.post('/api/calls', write(async (tq, b, by, { fleet }) => {
    if (!RESULTS.some((x) => x.code === b.result)) no('Say what the driver answered.');
    const about = blank(b.about) ? 'other' : String(b.about); if (!ABOUT.some((x) => x.code === about)) no('Say what the call was about.');
    const p = await personOf(tq, b.person_id); if ((await notInFleet(tq, [p.id], dubaiIso(), fleet)).length) no(NOT_THIS_FLEET); const words = text(b.words, 'The note', 300);
    await tq('SELECT 1 FROM driver WHERE id = $1::bigint FOR NO KEY UPDATE', [p.id]);
    const [twin] = await tq(`SELECT called_by FROM driver_call WHERE person_id = $1::bigint AND result = $2 AND undone_at IS NULL AND called_at > now() - interval '1 minute' AND lower(called_by) = lower($3)`, [p.id, b.result, by]);
    if (twin) clash(`That call to ${p.name} is written down already.`);
    const [r] = await tq(`INSERT INTO driver_call (person_id, result, about, on_day, words, called_by) VALUES ($1::bigint, $2, $3, $4::date, $5, $6) RETURNING id`, [p.id, b.result, about, dubaiIso(), words, by]);
    const [row] = await tq(`${CALL} WHERE c.id = $1::bigint`, [r.id]);
    return { call: said(row), sentence: `${p.name}: ${label(RESULTS, b.result).toLowerCase()}. Everybody on the shift sees it.` };
  }));

  app.post('/api/calls/undo', write(async (tq, b, by, { fleet }) => {
    const [c] = await tq(`${CALL} WHERE c.id = $1::bigint FOR UPDATE OF c`, [anId(b.id, 'That call')]); if (!c || (await notInFleet(tq, [c.person_id], dubaiIso(), fleet)).length) missing('There is no such call.');
    if (c.undone_at) clash('That call was taken back already.');
    await tq(`UPDATE driver_call SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1::bigint`, [c.id, by, reason(b.why)]);
    return { sentence: `The call to ${c.name || 'this driver'} is taken back.` };
  }));

  /* ── the note for the next shift ──────────────────────────────────────── */
  const NOTE = `SELECT n.id::int AS id, n.fleet_id, n.words, n.still_open, n.written_by AS by, ${at('n.written_at')} AS at, n.read_by, ${at('n.read_at')} AS read_at FROM shift_note n`;
  const mineOnly = `($1::text IS NULL OR n.fleet_id IS NULL OR n.fleet_id = $1)`;
  app.get('/api/shift-notes', read(async (req) => {
    const rows = await q(`${NOTE} WHERE n.undone_at IS NULL AND ${mineOnly} AND n.written_at > now() - interval '30 days' ORDER BY n.id DESC LIMIT 60`, [fleetOf(req)]);
    return { today: dubaiIso(), waiting: rows.filter((r) => !r.read_at), rows };
  }));
  app.post('/api/shift-notes', write(async (tq, b, by, { fleet }) => {
    const words = text(b.words, 'The note', 1000); if (!words || words.length < 3) no('Write a line for the next shift. "Nothing special" is a good one too.');
    const open = (Array.isArray(b.open) ? b.open : []).slice(0, 40).map((x) => ({ key: String(x?.key || '').slice(0, 80), text: String(x?.text || '').slice(0, 300), count: Math.max(0, Math.round(Number(x?.count) || 0)) })).filter((x) => x.key && x.text);
    const [r] = await tq(`INSERT INTO shift_note (fleet_id, words, still_open, written_by) VALUES ($1, $2, $3::jsonb, $4) RETURNING id`, [fleet, words, JSON.stringify(open), by]);
    const [note] = await tq(`${NOTE} WHERE n.id = $1::bigint`, [r.id]);
    return { note, sentence: `The note is kept with ${open.length} open ${open.length === 1 ? 'line' : 'lines'}. The next shift sees it first.` };
  }));
  const noteOf = async (tq, b, fleet) => { const [n] = await tq(`SELECT n.*, ${at('n.written_at')} AS on FROM shift_note n WHERE n.id = $2::bigint AND ${mineOnly} FOR UPDATE`, [fleet, anId(b.id, 'That note')]); if (!n || n.undone_at) missing('There is no such note.'); return n; };
  app.post('/api/shift-notes/read', write(async (tq, b, by, { fleet }) => {
    const n = await noteOf(tq, b, fleet); if (n.read_at) clash(`${n.read_by} read it already.`);
    await tq(`UPDATE shift_note SET read_by = $2, read_at = now() WHERE id = $1`, [n.id, by]);
    return { sentence: `Read by ${by}.` };
  }));
  app.post('/api/shift-notes/undo', write(async (tq, b, by, { fleet }) => {
    const n = await noteOf(tq, b, fleet); if (String(n.written_by).toLowerCase() !== by.toLowerCase()) no('Only the person who wrote it can take it back.');
    await tq(`UPDATE shift_note SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [n.id, by, reason(b.why)]);
    return { sentence: 'The note is taken back.' };
  }));
}

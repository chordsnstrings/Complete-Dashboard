/* PEOPLE, MADE UP: renewed papers, leave that is asked for, notes about a
   driver and the people of the office, for the practice server (mockapi.mjs) and
   test/people_pages.test.mjs.
   ─────────────────────────────────────────────────────────────────────────
   The routes are the REAL ones (api/hr_routes.js) over the made-up fleet of
   mock_pay.mjs, so a rule cannot drift from the page that shows it. What is
   written here is the seed, and one thing the practice server needs because its
   Papers due and HR documents are fixed answers: a paper typed through the real
   route is laid over those two, by the real rule (api/papers_of_people.js).

   Nobody here is real. */
import { practiceReal } from './mock_pay.mjs';
import { paperThatCounts } from './api/papers_of_people.js';
import { dubaiDay } from './api/public/tz.js';

const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export const STAFF = [['Office Person One', 'Accountant', -900, '0500009001'], ['Office Person Two', 'HR officer', -430, '0500009002'], ['Office Person Three', 'Receptionist', -90, null]];

/** `also`: people the fixed answers of mockapi name and the made-up fleet does
    not, as { person_id, name } or { fleet_id, employee_id, name }. With `dates`
    HR's list of the made-up fleet says what the fixed answers say of them. */
export async function seedHr(q, P, { today, also = [] }) {
  const co = P.filter((p) => p.plan === 'company');
  for (const a of also) {
    const D = a.dates; const dates = D && [D.passport, D.emirates_id, D.licence, D.visa, D.rta_permit];
    if (D && a.person_id != null) await q(`UPDATE hr_roster_row SET passport_expires = $2::date, emirates_id_expires = $3::date, licence_expires = $4::date, visa_expires = $5::date, rta_permit_expires = $6::date WHERE full_name = $1`, [a.name, ...dates]);
    else if (a.person_id != null) await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [a.person_id, a.name]);
    else await q(`INSERT INTO hr_roster_row (upload_id, fleet_id, employee_id, full_name, passport_expires, emirates_id_expires, licence_expires, visa_expires, rta_permit_expires, match_basis, matched_accounts) SELECT max(id), $1, $2, $3, $4::date, $5::date, $6::date, $7::date, $8::date, 'none', '[]'::jsonb FROM hr_roster_upload`, [a.fleet_id, a.employee_id, a.name, ...dates]);
  }
  if (also.some((a) => a.dates)) await q('UPDATE hr_roster_upload SET export_date = $1::date WHERE id = (SELECT max(id) FROM hr_roster_upload)', [plus(today, -1)]);
  const ask = (p, kind, a, b, note, from, by, days) => q(`INSERT INTO leave_request (person_id, kind, from_day, to_day, note, asked_from, asked_by, asked_at) VALUES ($1, $2, $3::date, $4::date, $5, $6, $7, now() - make_interval(days => $8::int)) RETURNING id`, [p.id, kind, plus(today, a), plus(today, b), note, from, by, days]).then((r) => r[0].id);
  await ask(co[5], 'annual_leave', 20, 33, 'To see my family.', 'driver', co[5].name, 3);
  await ask(co[6], 'unpaid_leave', 8, 9, 'A family matter, told by phone', 'office', 'ahsan', 1);
  const no = await ask(co[7], 'annual_leave', 4, 12, null, 'driver', co[7].name, 6);
  await q(`UPDATE leave_request SET answer = 'refused', answered_by = 'haseeb', answered_at = now(), answer_why = 'Too many are away in that week. Please choose another one.' WHERE id = $1`, [no]);
  for (const [i, [name, job, since, phone]] of STAFF.entries()) {
    const [s] = await q(`INSERT INTO office_staff (entered_by) VALUES ('ahsan') RETURNING id`);
    await q(`INSERT INTO office_staff_line (staff_id, name, job, joined_on, phone, leave_left, leave_left_on, entered_by) VALUES ($1, $2, $3, $4::date, $5, $6, $7::date, 'ahsan')`, [s.id, name, job, plus(today, since), phone, i === 0 ? 11 : null, i === 0 ? plus(today, -30) : null]);
    for (const [kind, n] of [[['visa', 410], ['passport', 900], ['emirates_id', 20]], [['visa', -4], ['passport', 300]], []][i]) await q(`INSERT INTO person_paper (staff_id, kind, expires, no_proof_why, entered_by) VALUES ($1, $2, $3::date, 'Seen on the original', 'ahsan')`, [s.id, kind, plus(today, n)]);
    if (i === 1) await q(`INSERT INTO staff_absence (staff_id, kind, from_day, to_day, entered_by) VALUES ($1, 'annual_leave', $2::date, $3::date, 'ahsan')`, [s.id, plus(today, -1), plus(today, 3)]);
  }
  const say = (p, kind, days, what, type, ref) => q(`INSERT INTO driver_note (person_id, kind, on_day, what, cause_type, cause_ref, entered_by) VALUES ($1, $2, $3::date, $4, $5, $6, 'haseeb')`, [p.id, kind, plus(today, -days), what, type || null, ref || null]);
  await say(co[0], 'written_warning', 40, 'Two trips with no booking on one evening. The driver said a friend asked.', 'unauthorized_trip', '118');
  await say(co[0], 'talk', 90, 'Came late to the handover three times in a week.'); await say(co[1], 'praise', 12, 'A rider wrote that the car was spotless and the driver waited with them.', 'complaint', '7');
}

const FIXED = { hr: [], compliance: [] };
/* The fixed answers of mockapi, with a paper just typed laid over them. */
function layOver(b, id) {
  const today = dubaiDay(); const doc = { id, kind: b.kind, expires: b.expires, entered_on: today, entered_by: b.by || 'practice', number_on_file: Boolean(b.number) };
  const is = (p, person, emp) => (b.person_id != null ? Number(person) === Number(b.person_id) : emp?.employee_id === b.employee_id && emp?.fleet_id === b.fleet_id);
  const over = (docs) => { docs[b.kind] = paperThatCounts(docs[b.kind], doc, { today, hrDay: plus(today, -1) }); return docs[b.kind]; };
  const done = new Set();
  for (const p of FIXED.hr) if (is(p, p.person_id, p)) { over(p.documents); done.add(p.documents); }
  for (const p of FIXED.compliance) {
    if (!is(p, p.person_id, p.hr)) continue;
    if (!p.hr) p.typed_documents = p.typed_documents || {}; const docs = p.hr ? p.hr.documents : p.typed_documents; const d = done.has(docs) ? docs[b.kind] : over(docs);
    if (b.kind === 'licence') Object.assign(p, { licence_status: d.days_left < 0 ? 'expired' : d.days_left <= 45 ? 'expiring' : 'valid', days_left: d.days_left, licence_expires: d.expires, licence_source: 'typed', licence_unknown_reason: null, licence_disagreement: null, licence_typed: { ...d.typed, hr_expires: d.hr_expires, hr_disagrees: d.hr_disagrees } });
  }
}

export function mountHrMocks(app, { hr = [], compliance = [] } = {}) {
  FIXED.hr = hr; FIXED.compliance = compliance; const real = practiceReal;
  app.get('/api/hr/papers', real); app.get('/api/hr/staff', real); app.get('/api/driver-notes', real); app.get('/api/driver-notes/picture/:sha', real); app.get('/api/pay/leave/requests', real); app.get('/api/me/leave', real);
  app.post(/^\/api\/(hr\/(paper|staff)|driver-notes)(\/|$)/, (req, res, next) => {
    if (req.path === '/api/hr/paper' && !req.body?.undo) { const json = res.json.bind(res); res.json = (o) => { if (o?.ok && !o.dry_run && o.id) layOver(req.body, o.id); return json(o); }; }
    return real(req, res, next);
  });
}

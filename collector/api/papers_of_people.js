/* A PERSON'S PAPER, AND WHICH OF TWO DATES COUNTS.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md) finding P9, 2026-12-28. HR's list is the only place a
   passport, an Emirates ID, a licence, a visa or an RTA permit had its last day,
   and it is loaded when HR exports it: 93 days old on production. A driver who
   renewed in between stayed "expired" on Papers due, on HR documents, on his
   own page and in every reminder, and nobody could say otherwise.

   So a person may now type the date from the new paper (person_paper,
   schema_v182), and TWO dates can be known for one paper. Which one counts is
   decided here, in paperThatCounts(), and nowhere else:

     the LATER of the two.

   A renewal only ever moves the last day forward, so the later date is the
   newer paper whichever of the two was written down first. It follows that an
   export HR makes next month cannot put an old date back: its earlier date
   loses, and because that export was made after the new one was typed, the page
   says the two disagree (`hr_disagrees`). HR's row itself is never written.

   A date typed wrong is taken back with a reason, and HR's counts again.

   Read by: api/hr_roster.js rosterView (HR documents, Papers due through
   hrForCompliance, the driver's own page), hrForProfile (the driver page) and
   licenceDays (the nightly alert and the plan of the day),
   api/hr_routes.js, api/hr_todo.js. A number is never in an answer from here:
   only whether one is on file. */
import { DOCS, docStatus } from '../src/hr_roster.js';

/* What each paper is called on a form. The order is HR's. */
export const PAPER_KINDS = Object.freeze([['licence', 'Driving licence'], ['emirates_id', 'Emirates ID'], ['visa', 'Visa'], ['passport', 'Passport'], ['rta_permit', 'RTA driver permit']]);
export const PAPER = Object.freeze(Object.fromEntries(PAPER_KINDS));
const D = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const key = (fleet, emp) => `${fleet}\u0000${emp}`;

/** Every date somebody typed and nobody took back, as a lookup:
    `of({ persons, employees, staff })` gives { kind: the latest one }. A driver
    is found by his person record or by HR's employee number, because a paper
    can be typed for somebody HR lists and no platform knows. */
export async function typedPapers(q) {
  const rows = await q(`SELECT id::int AS id, person_id::int AS person_id, fleet_id, employee_id, staff_id::int AS staff_id, kind, ${D('expires')} AS expires,
        number IS NOT NULL AS number_on_file, receipt_sha, entered_by, to_char(entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS entered_on
      FROM person_paper WHERE undone_at IS NULL ORDER BY expires DESC, id DESC`);
  const by = { person: new Map(), employee: new Map(), staff: new Map() };
  const put = (m, k, r) => { if (k == null) return; if (!m.has(k)) m.set(k, []); m.get(k).push(r); };
  for (const r of rows) { put(by.person, r.person_id, r); put(by.employee, r.employee_id == null ? null : key(r.fleet_id, r.employee_id), r); put(by.staff, r.staff_id, r); }
  const of = ({ persons = [], employees = [], staff = null } = {}) => {
    const mine = [...persons.flatMap((p) => by.person.get(Number(p)) || []), ...employees.flatMap((e) => by.employee.get(key(e.fleet_id, e.employee_id)) || []), ...(staff == null ? [] : by.staff.get(Number(staff)) || [])];
    const out = {};
    for (const r of mine) { const b = out[r.kind]; if (!b || r.expires > b.expires || (r.expires === b.expires && r.id > b.id)) out[r.kind] = r; }
    return out;
  };
  return { rows, of };
}

/** THE ONE RULE. `hr` is the paper as HR's list has it ({ expires, … } or null),
    `typed` the standing date a person typed, or nothing; `hrDay` the day of the
    export HR's date came from. The later date counts. With nothing typed, or
    HR's the later, the answer is HR's own and unchanged. */
export function paperThatCounts(hr, typed, { today, hrDay = null }) {
  if (!typed || (hr?.expires && hr.expires >= typed.expires)) return hr;
  const st = docStatus(typed.expires, today);
  return { ...(hr || {}), expires: typed.expires, days_left: st.days_left, status: st.status, expires_from_export: null, absent_reason: null,
    number_on_file: typed.kind === 'visa' ? null : Boolean(hr?.number_on_file || typed.number_on_file), number_from_export: hr?.number_from_export ?? null,
    source: 'typed', typed: { id: typed.id, on: typed.entered_on, by: typed.entered_by }, hr_expires: hr?.expires || null,
    hr_disagrees: Boolean(hr?.expires && hrDay && hrDay >= typed.entered_on) };
}

/** The five papers of somebody HR's list does not hold: only what was typed. */
export function typedOnly(typed, today) {
  return Object.fromEntries(DOCS.map((d) => [d.key, paperThatCounts({ expires: null, days_left: null, status: 'missing', expires_from_export: null, number_on_file: d.number ? false : null, number_from_export: null,
    absent_reason: 'nobody has recorded the last day of this paper' }, typed[d.key], { today })]));
}

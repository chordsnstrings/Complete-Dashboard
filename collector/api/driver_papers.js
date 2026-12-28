/* WHERE EACH DRIVER'S PAPERS STAND, decided before anything is hidden.
   ─────────────────────────────────────────────────────────────────────────
   WHAT WAS WRONG (docs/RUN-PLAN.md, ROLES, 2026-12-28). Papers due counted
   expired licences in the browser, from the licence date. The date is class
   DOC, so Safety and Management were sent bullets and Operations and the
   Dispatcher nothing at all, and the page counted what it had: "Nobody on this
   list holds an expired licence", on a practice copy where 28 did. The people
   who must stop a driver from working were told that nobody needed stopping.

   WHAT THIS IS. The state of each paper and nothing that identifies it:
     expired   past its date (on what day is not said)
     soon      runs out in `days`, and only then are the days given
     ok        later than that
     none      no date anybody can check
   Two answers carry it, both under DOC with `shownTo` (api/access/shape.js):
   the four roles that put people to work read the state, HR reads the dates as
   before, and nobody else reads either. No number, no date, no whose.

   THE LICENCE IS THE ROUTE'S OWN READING (licence_status, days_left: HR's date
   where HR has one, else the soonest real date on a platform), so this cannot
   disagree with the page HR sees. The other four come from HR's list and from the dates typed here
   (api/papers_of_people.js).
   Called on the finished rows, just before the answer is sent: whatever a
   renewal changes in them is already in them. */
/* `id_card` and not `emirates_id`: the gate blanks any field of that name for
   whoever is not shown documents, wherever it stands (shape.js NAME_CLASS). */
const HR_KEY = { id_card: 'emirates_id' };
export const DRIVER_PAPERS = Object.freeze({ licence: 'Driving licence', id_card: 'Emirates ID', visa: 'Visa', passport: 'Passport', rta_permit: 'RTA driver permit' });
/** The warning for a driver's paper, in days: the same 45 the page always used. */
export const DRIVER_WARN_DAYS = 45;

export function paperState(daysLeft) {
  if (daysLeft == null || !Number.isFinite(Number(daysLeft))) return { state: 'none' };
  const d = Number(daysLeft);
  return d < 0 ? { state: 'expired' } : d <= DRIVER_WARN_DAYS ? { state: 'soon', days: d } : { state: 'ok' };
}

/* HR's row already carries what was typed for that person; a driver HR's list does not know has only the typed date
   (`typed_documents`). Where both are there the later day counts, as it does for the licence. */
const later = (...docs) => docs.map((d) => d?.days_left).filter((d) => d != null).reduce((a, d) => (a == null || Number(d) > Number(a) ? d : a), null);

/** The five papers of one row of /api/compliance/drivers `people`. */
export function driverPapers(p) {
  const out = {};
  for (const k of Object.keys(DRIVER_PAPERS)) {
    out[k] = k === 'licence'
      ? paperState(p.licence_status === 'unknown' ? null : p.days_left)
      : paperState(later(p.hr?.documents?.[HR_KEY[k] || k], p.typed_documents?.[HR_KEY[k] || k]));
  }
  return out;
}

/** How many drivers stand where, paper by paper. */
export function countPapers(people) {
  return Object.entries(DRIVER_PAPERS).map(([kind, label]) => {
    const n = { expired: 0, soon: 0, ok: 0, none: 0 };
    for (const p of people) n[p.papers[kind].state] += 1;
    return { kind, label, ...n };
  });
}

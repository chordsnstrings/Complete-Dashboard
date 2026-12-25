/* The garage's fixed words, in one file read by the server and the pages.
   ─────────────────────────────────────────────────────────────────
   The operator's rulings of 2026-10-14 (docs/GARAGE-PLAN.md): fifteen work
   types, lamps under Exterior, insurance excess a type of its own and always
   an accident; every visit maintenance or accident; five states. A code is
   what the database keeps, a label is what a person reads: change a label
   here and every page, form and message changes with it. */
export const WORK_TYPES = Object.freeze([
  { code: 'ac', label: 'A/C and cooling' },
  { code: 'suspension', label: 'Suspension and steering' },
  { code: 'tyres', label: 'Tyres' },
  { code: 'wheels', label: 'Wheel and rim work' },
  { code: 'alignment', label: 'Alignment and balancing' },
  { code: 'brakes', label: 'Brakes' },
  { code: 'electrical', label: 'Battery and electrical' },
  { code: 'diagnostics', label: 'Programming and diagnostics' },
  { code: 'body', label: 'Body and paint' },
  { code: 'glass', label: 'Glass, windows and mirrors' },
  { code: 'engine', label: 'Engine, mechanical and drivetrain' },
  { code: 'service', label: 'Routine servicing' },
  { code: 'recovery', label: 'Recovery and towing' },
  { code: 'srs', label: 'Airbags and safety systems' },
  { code: 'exterior', label: 'Exterior and underbody parts, lamps' },
  { code: 'excess', label: 'Insurance excess', accidentOnly: true },
  /* Only the old records carry this (src/garage_history.js workOf): their words
     name no kind of work. Nobody can choose it for a visit they record. */
  { code: 'not_named', label: 'Work not named', historyOnly: true },
]);
/* An old invoice that names no car (a stock of tyres, a job on several cars) is
   still a cost. It is held under this, which no plate can be. */
export const NO_CAR = 'NO CAR NAMED';
export const WORK_TYPE = Object.freeze(Object.fromEntries(WORK_TYPES.map((t) => [t.code, t])));

export const VISIT_KINDS = Object.freeze([
  { code: 'maintenance', label: 'Maintenance' },
  { code: 'accident', label: 'Accident' },
]);
/* waiting → repair ⇄ parts → ready → back, or written_off. `open` states are
   the ones in which the car is off the road. */
export const VISIT_STATES = Object.freeze([
  { code: 'waiting', label: 'Waiting for approval or papers', open: true },
  { code: 'repair', label: 'In repair', open: true },
  { code: 'parts', label: 'Waiting for parts', open: true },
  { code: 'ready', label: 'Ready to collect', open: true },
  { code: 'back', label: 'Back on the road', open: false },
  { code: 'written_off', label: 'Written off', open: false },
]);
export const VISIT_STATE = Object.freeze(Object.fromEntries(VISIT_STATES.map((s) => [s.code, s])));
export const FAULTS = Object.freeze([
  { code: 'at_fault', label: 'Our driver at fault' },
  { code: 'not_at_fault', label: 'Our driver not at fault' },
  { code: 'undecided', label: 'Not decided yet' },
]);
export const PAYERS = Object.freeze([
  { code: 'company', label: 'The company' },
  { code: 'insurer', label: 'The insurer' },
  { code: 'driver', label: 'The driver' },
  { code: 'warranty', label: 'Warranty' },
]);
export const GARAGE_KINDS = Object.freeze([
  { code: 'general', label: 'General repairs' },
  { code: 'mechanical', label: 'Mechanical' },
  { code: 'body', label: 'Body and paint' },
  { code: 'tyres', label: 'Tyres' },
  { code: 'electric', label: 'Electric cars and batteries' },
  { code: 'authorised', label: 'The maker’s own centre' },
  { code: 'towing', label: 'Recovery and towing' },
]);
export const OUT_REASONS = Object.freeze([
  { code: 'no_driver', label: 'No driver' },
  { code: 'papers', label: 'Papers not in order' },
  { code: 'for_sale', label: 'For sale or being returned' },
  { code: 'held', label: 'Held by the police or the RTA' },
  { code: 'other', label: 'Another reason' },
]);
export const ATTACHMENT_KINDS = Object.freeze([
  { code: 'invoice', label: 'Invoice' },
  { code: 'job_card', label: 'Job card' },
  { code: 'photo', label: 'Photo' },
  { code: 'police_report', label: 'Police report' },
  { code: 'other', label: 'Other' },
]);
/* The same work on the same car again within this many days is a repeat
   (ruling 14). */
export const REPEAT_DAYS = 90;
export const labelOf = (list, code) => (list.find((x) => x.code === code) || {}).label || null;

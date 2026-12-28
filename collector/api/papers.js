/* WHICH CARS MAY WORK TODAY, AND WHOSE PAPERS RUN OUT NEXT.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; mockup new-papers-due, 2026-12-25;
   sql/schema_v167.sql. One reading for the Papers due page, the car file and
   the Action list (api/playbook_routes.js), so the three cannot name different
   cars.

   A CAR'S REGISTRATION is known from up to three places, and they can differ:
     · Uber's vehicle document, read by the app. Uber files an expired one as
       EXPIRED with NO date (FIXLIST V1; 16 of 139 cars on 2026-12-25);
     · what a person typed on the car file, from the card itself;
     · the days a registration fee in the cost book covers.
   THE LATEST END DATE WINS, because a renewed card is always the later one,
   and the place it came from is said beside it. Where Uber still calls the car
   expired and a person has typed a card that is valid, the car may work and the
   difference is said: Uber will not send it bookings until it has the card.

   INSURANCE is held by nobody but us: typed, or the days a premium covers.
   A paper nobody has recorded is NOT an expired paper. It is counted apart
   ("no date held"), and it never puts a car on the list of cars that may not
   work: that would be a finding made out of an empty box.

   AN EXCEPTION is a named person's reason and a last day (paper_exception).
   While it runs, the car is out of the count and listed with the reason. */
import { readCars } from '../src/car_file.js';
import { carSettings } from './car_cost.js';
import { COUNTED, UNDONE } from './cost_statement.js';
import { dubaiIso } from '../src/util.js';

const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const span = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
export const PAPERS = Object.freeze({ registration: 'Registration', insurance: 'Insurance', rta_permit: 'RTA permit' });
/* What a source calls each paper (vehicle_document.doc_type is the platform's
   own name for it). Anything else is a paper of its own name. */
const kindOf = (name) => (/registration|mulkiya/i.test(name) ? 'registration' : /insurance/i.test(name) ? 'insurance' : /permit/i.test(name) ? 'rta_permit' : 'other');
const SOURCE = { uber: 'Uber', yango: 'Yango', bolt: 'Bolt', hotel: 'the hotel channel', typed: 'the car file', bill: 'the cost book' };

/** Every car's papers today. { today, warn_days, cars: [{ plate, id, fleet_id,
    name, papers: { registration, insurance, rta_permit }, others, may_work,
    last_booking, last_driver }], counts }. `plate` narrows it to one car. */
export async function papersDue(q, { fleet = null, today = dubaiIso(), plate = null } = {}) {
  const [{ cars, carOn, carNamed }, settings, docs, typed, bills, except] = await Promise.all([
    readCars(q, { fleet }), carSettings(q),
    q(`SELECT plate, fleet_id, platform, doc_type, status, ${ymd(`(expires_at AT TIME ZONE 'Asia/Dubai')::date`)} AS to, ${ymd(`(updated_at AT TIME ZONE 'Asia/Dubai')::date`)} AS read_on
         FROM vehicle_document WHERE plate IS NOT NULL AND (expires_at IS NOT NULL OR upper(status) = 'EXPIRED')`),
    q(`SELECT id::int AS id, car_id::int AS car_id, kind, number, issuer, ${ymd('valid_from')} AS from, ${ymd('valid_to')} AS to, receipt_sha, no_proof_why, note, entered_by, ${ymd(`(entered_at AT TIME ZONE 'Asia/Dubai')`)} AS entered_on FROM car_paper WHERE undone_at IS NULL ORDER BY id`),
    q(`SELECT e.id::int AS id, e.plate, e.category, ${ymd('e.service_from')} AS from, ${ymd('e.service_to')} AS to FROM cost_entry e
        WHERE e.category IN ('car_registration', 'car_insurance') AND e.plate IS NOT NULL AND e.reverses_id IS NULL AND ${COUNTED('e')} AND NOT ${UNDONE('e')}`),
    q(`SELECT id::int AS id, car_id::int AS car_id, kind, ${ymd('until_day')} AS until, why, set_by, ${ymd(`(set_at AT TIME ZONE 'Asia/Dubai')`)} AS set_on FROM paper_exception WHERE subject = 'car' AND undone_at IS NULL AND until_day >= $1::date ORDER BY id`, [today]),
  ]);
  const warn = settings.on('paper_warn_days', today, { first: true });
  const mine = cars.filter((c) => (!plate || c === carNamed(plate)) && !(c.end && c.end.on < today));
  /* A paper on a plate the car file does not know (a car with no VIN on
     record) is still a car somebody may send out: it is judged under its
     plate and never dropped. */
  const strays = new Map();
  for (const d of docs) if (!carNamed(d.plate) && (!fleet || d.fleet_id === fleet) && (!plate || d.plate === plate) && !strays.has(d.plate)) strays.set(d.plate, { id: null, plate: d.plate, plates: [{ plate: d.plate }], fleet_id: d.fleet_id, name: null, end: null });
  mine.push(...strays.values());
  const found = new Map(mine.map((c) => [c, []]));
  const put = (c, x) => { if (c && found.has(c)) found.get(c).push(x); };
  for (const d of docs) put(carNamed(d.plate) || strays.get(d.plate), { kind: kindOf(d.doc_type), name: d.doc_type, to: d.to, from: null, source: d.platform, by: SOURCE[d.platform] || d.platform, says_expired: String(d.status || '').toUpperCase() === 'EXPIRED', read_on: d.read_on });
  for (const t of typed) put(mine.find((c) => c.id === t.car_id), { kind: t.kind, name: t.kind === 'other' ? t.note || 'Other paper' : PAPERS[t.kind], id: t.id, to: t.to, from: t.from, number: t.number, issuer: t.issuer, source: 'typed', by: SOURCE.typed, typed_by: t.entered_by, typed_on: t.entered_on, receipt_sha: t.receipt_sha, no_proof_why: t.no_proof_why });
  for (const b of bills) put(carOn(b.plate, b.from), { kind: b.category === 'car_insurance' ? 'insurance' : 'registration', name: b.category === 'car_insurance' ? 'Insurance' : 'Registration', to: b.to, from: b.from, cost_id: b.id, source: 'bill', by: SOURCE.bill });

  const judge = (c, kind) => {
    const l = found.get(c).filter((x) => x.kind === kind);
    const dated = l.filter((x) => x.to).sort((a, b) => b.to.localeCompare(a.to) || (b.source === 'typed') - (a.source === 'typed'));
    const best = dated[0] || null; const says = l.find((x) => x.says_expired) || null;
    const ex = except.filter((x) => x.car_id === c.id && x.kind === kind).at(-1) || null;
    const base = { kind, label: PAPERS[kind] || kind, exception: ex ? { id: ex.id, until: ex.until, why: ex.why, by: ex.set_by, on: ex.set_on } : null, all: l };
    if (!best && says) return { ...base, state: 'expired', to: null, days_left: null, source: says.source, by: says.by, from: null, detail: `${says.by} marks it expired and gives no date` };
    if (!best) return { ...base, state: 'none', to: null, days_left: null, source: null, by: null, from: null, detail: 'not recorded' };
    const left = span(today, best.to);
    const differs = says && left >= 0 && best.source !== says.source ? `${says.by} still marks it expired` : null;
    /* Uber says EXPIRED beside its own date in the future: its word wins, since
       that is what it acts on. */
    const state = left < 0 || (best.says_expired) ? 'expired' : left <= (warn?.value ?? 45) ? 'soon' : 'ok';
    return { ...base, state, to: best.to, from: best.from, days_left: left, source: best.source, by: best.by, number: best.number ?? null, issuer: best.issuer ?? null, differs, detail: null };
  };
  const last = mine.length ? await q(`SELECT p.plate, ${ymd('b.day')} AS day, b.name, b.ext FROM unnest($1::text[]) AS p(plate) LEFT JOIN LATERAL (
      SELECT (t.requested_at AT TIME ZONE 'Asia/Dubai')::date AS day, t.driver_name AS name, t.driver_ext_id AS ext FROM trip_norm t
       WHERE t.plate = p.plate AND t.is_booking AND t.requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai') ORDER BY t.requested_at DESC LIMIT 1) b ON true`, [mine.flatMap((c) => c.plates.map((p) => p.plate)), today]) : [];
  const lastOf = new Map(last.map((x) => [x.plate, x]));
  const rows = mine.map((c) => {
    const papers = Object.fromEntries(Object.keys(PAPERS).map((k) => [k, judge(c, k)]));
    const l = c.plates.map((p) => lastOf.get(p.plate)).filter((x) => x?.day).sort((a, b) => a.day.localeCompare(b.day)).at(-1) || null;
    /* May it work today: a paper it must have is past its date and no named
       person has said why that is all right. A paper nobody recorded is not
       known, which is a different answer. */
    const stops = Object.values(papers).filter((p) => p.state === 'expired' && !p.exception);
    return { id: c.id, plate: c.plate, plates: c.plates.map((p) => p.plate), fleet_id: c.fleet_id, name: c.name, papers, others: found.get(c).filter((x) => x.kind === 'other'), stops: stops.map((p) => p.kind), may_work: !stops.length,
      last_booking: l?.day || null, last_driver: l?.name || null, last_driver_ext_id: l?.ext || null,
      days_since: l?.day ? span(l.day, today) : null };
  });
  const each = (kind, state) => rows.filter((r) => r.papers[kind].state === state && !r.papers[kind].exception).length;
  return { today, warn_days: warn?.value ?? 45, warn_since: warn?.since ?? null, warn_by: warn?.set_by ?? null, cars: rows,
    counts: { cars: rows.length, cannot_work: rows.filter((r) => !r.may_work).length, worked_7: rows.filter((r) => !r.may_work && r.days_since != null && r.days_since <= 7).length,
      soon: rows.filter((r) => r.may_work && Object.values(r.papers).some((p) => p.state === 'soon' && !p.exception)).length,
      excepted: rows.filter((r) => Object.values(r.papers).some((p) => p.exception)).length,
      by_kind: Object.keys(PAPERS).map((k) => ({ kind: k, label: PAPERS[k], expired: each(k, 'expired'), soon: each(k, 'soon'), ok: each(k, 'ok'), none: rows.filter((r) => r.papers[k].state === 'none').length })) } };
}

/** The licences a named person has set aside, with the reason (POST
    /api/cars/exception with a driver). The licences themselves are
    /api/compliance/drivers, which stays the one reading of them. */
export const licenceExceptions = (q, { today = dubaiIso() } = {}) => q(`SELECT DISTINCT ON (person_id) id::int AS id, person_id::text AS person_id,
    /* the platform ids of that driver: a reader who is not shown who is the same
       person as whom still has to see that this licence was set aside */
    ARRAY(SELECT a.external_id FROM driver_platform_id a WHERE a.driver_id = paper_exception.person_id ORDER BY 1) AS accounts, ${ymd('until_day')} AS until, why, set_by AS by, ${ymd(`(set_at AT TIME ZONE 'Asia/Dubai')`)} AS on
    FROM paper_exception WHERE subject = 'driver' AND kind = 'licence' AND undone_at IS NULL AND until_day >= $1::date ORDER BY person_id, id DESC`, [today]);

/** What the Action list prints: one row for each paper that is past its date
    or runs out inside the warning, for cars that are still ours. The worst
    first, and a paper past its date before any other. */
export function papersToRenew(due) {
  const rows = due.cars.flatMap((c) => Object.values(c.papers).filter((p) => ['expired', 'soon'].includes(p.state) && !p.exception)
    .map((p) => ({ plate: c.plate, doc_type: p.label, expires_at: p.to, days_left: p.days_left, expired: p.state === 'expired', note: p.detail })));
  return rows.sort((a, b) => Number(b.expired) - Number(a.expired) || Number(a.days_left != null) - Number(b.days_left != null) || (a.days_left ?? 0) - (b.days_left ?? 0) || (a.plate < b.plate ? -1 : 1));
}

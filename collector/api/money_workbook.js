/* THE MONEY WORKBOOK — cash to collect, and every figure behind it, for a range.
   ═════════════════════════════════════════════════════════════════════════
   Asked for on 2026-09-28: "download the combined money and bank payouts and
   cash on hand etc every detail, every platform as a downloadable excel file
   based on the range". The operator then settled who it is for and how:

     · a SUPERVISOR CHASING CASH is the reader, so the first sheet after the
       notes is one row per driver, the most to collect first, with the
       number to ring;
     · "not measurable is not acceptable" for cash on hand, so the figure
       chased is one this database can always state — the operator's own
       definition of cash taken (2026-09-22, api/register_routes.js):
           cash trip amounts + cash advances − cash handed in, over the dates.
       It is a flow over the chosen dates, and the file says so in words:
       cash taken before the first date is outside it, and choosing earlier
       dates brings it in. Nothing is guessed to make it a "balance";
     · anyone may download it ("it's operations"); a signed-in reader's file
       holds only the classes their role holds in full, as the trip CSV does;
     · plain numbers, no formulas.

   Every sheet is built from the tables the pages read, through the same
   definitions: trip_cash (sql/schema_v80.sql) for the cash on a trip — Uber's
   own cash-collected figure where its payments report has arrived, the fare
   otherwise; driver_ledger for hand-ins and advances, with its sign
   convention (a hand-in is stored negative, so it is ADDED, never
   subtracted twice); ALL_PAYOUTS and PAYOUT_PROVIDERS from
   api/payout_routes.js for the bank, so the file and #payouts cannot say two
   different things; the phone chosen exactly as the 05:00 text chooses it
   (src/driver_sms.js phoneFor), with the reason in words where it holds back.

   What cannot be put in a number is put in a sentence beside it, never as a
   nought: a cash trip the platform has not priced yet is COUNTED, in its own
   column, and named on the notes sheet with the reason; a platform whose
   latest collection failed is named there too. */
import { Workbook } from '../src/xlsx_write.js';
import { phoneFor, HOLD_WHY, loadPhoneBook } from '../src/driver_sms.js';
import { uaeMobile } from '../src/smsala.js';
import { TRIP_RUN_SQL } from './run_kinds.js';
import { ALL_PAYOUTS, PAYOUT_PROVIDERS } from './payout_routes.js';
import { cardNet, cardPartFor, dubaiToday } from '../src/card_notes.js';
import { ADVANCE_AS } from './cash_held.js';

/* Every trip is one row each on the Trips sheet up to this many days. A
   month of bookings is about 25,000 rows; a year would be 290,000 on the
   smallest instance, and the trip CSV (api/export_routes.js) already streams
   any length. Measured: 5,552 bookings in the seven days to 2026-09-28. */
export const EVERY_TRIP_MAX_DAYS = 31;
/* The longest range one workbook is built for. Every other sheet grows with
   the drivers and the days, not the trips, and a year is what a supervisor or
   an accountant asks for; past it the file is refused with the reason. */
export const MAX_DAYS = 366;
/* A year's file is tens of thousands of rows written in one go, and Node
   serves nobody else while it writes. Between every batch the loop is handed
   back, so the health probe and every other reader are answered while one
   person's download builds (the outage of 2026-12-25, src/xlsx_write.js). */
const BREATHE_EVERY = 1000;
const breathe = () => new Promise((ok) => { setImmediate(ok); });

const PLATFORM = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'Hotel', fms: 'FMS' };
const FLEET = { ecosine: 'Ecosine', egari: 'Egari' };
const plat = (p) => PLATFORM[p] || p || '';
const fleetName = (f) => FLEET[f] || (f ? f[0].toUpperCase() + f.slice(1) : '');
const r2 = (n) => (n == null || n === '' || !Number.isFinite(Number(n)) ? null : Math.round(Number(n) * 100) / 100);
const r1 = (n) => (n == null || !Number.isFinite(Number(n)) ? null : Math.round(Number(n) * 10) / 10);
const num = (n) => (n == null || n === '' ? null : Number(n));

/* The class of data each kind of column carries (api/public/access_model.js).
   A signed-in reader whose role does not hold a class IN FULL gets
   "(withheld)" in every such cell that had a value — never an empty cell,
   which would read as "nothing recorded". */
const WITHHELD = '(withheld)';
const CLASS_WORDS = { ID: 'who drivers are', CT: 'contact details', CASH: 'cash', REV: 'revenue',
  PAY: 'bank payouts', VEH: 'vehicles', BK: 'bookings', EARN: 'driver earnings' };

/* A driver's account, the way every page keys one: the platform id, or for a
   hotel driver with none, their name folded exactly as api/register_routes.js
   folds it (CANON) — a key built two ways would match nothing. */
const ACCT = (a) => `coalesce(nullif(btrim(${a}.driver_ext_id), ''), 'name:' || lower(regexp_replace(btrim(${a}.driver_name), '\\s+', ' ', 'g')))`;
/* Dubai days as a range on the stored instant, so the index on requested_at
   is used rather than a function of it computed for every row. */
const IN_DAYS = (a) => `${a}.requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
  AND ${a}.requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`;
const FILTERS = (a) => `($3::text IS NULL OR ${a}.fleet_id = $3) AND ($4::text IS NULL OR ${a}.platform = $4)
  AND ($5::text[] IS NULL OR (${a}.platform || ':' || ${ACCT(a)}) = ANY($5) OR ('*:' || ${ACCT(a)}) = ANY($5))`;
const DUBAI_AT = (col) => `to_char((${col}) AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI')`;
const DUBAI_DAY = (col) => `to_char((${col}) AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD')`;

/* '971501234567' → '+971 50 123 4567', which is how a supervisor dials it. */
export const dialFormat = (n) => (/^9715\d{8}$/.test(String(n || ''))
  ? `+971 ${n.slice(3, 5)} ${n.slice(5, 8)} ${n.slice(8)}` : (n || ''));

/* The mobile beside a driver, and what to know about it. The 05:00 text
   holds back on any doubt; a supervisor RINGING can use a number the text
   would not, as long as the doubt is written next to it. */
function mobileFor(book, person) {
  const ph = phoneFor(book, person);
  if (ph.phone) return { mobile: dialFormat(ph.phone), note: ph.source === 'set' ? 'The number HR set' : ph.source === 'hr' ? 'HR’s number (Uber has none)' : 'Uber’s number' };
  const key = String(person);
  const all = [...new Set([...(book.uberNums.get(key) || []), ...(book.hrNums.get(key) || [])])];
  return { mobile: all.map(dialFormat).join(' / '), note: HOLD_WHY[ph.hold] || ph.hold || '' };
}

/* Cash per person, or per account no person has been placed on: cash from
   trips (trip_cash), advances and hand-ins (driver_ledger), keyed exactly as
   the workbook keys them. Shared by buildMoneyWorkbook and the 07:00 daily
   report (src/report_findings.js), so "to hand in" is one rule in one place:
   cash from trips − card that paid them + advances recorded − hand-ins
   recorded (the operator's definition, 2026-09-22, with card payments taken
   off from 1 Aug 2026 by the operator's rule of 24 Nov, CARD-3c). The card
   term is takeCardOff() below, which every caller runs after this; the
   toHandIn set here is the gross figure until it does. Returns the map the
   workbook goes on to fill with bookings, and the helpers it uses to do so. */
export function assembleCash({ cashRows, ledgerRows, personOf, driverRow }) {
  const who = new Map();
  const keyOf = (platformId, acct) => {
    const p = personOf.get(`${platformId}:${acct}`);
    return p ? `p${p}` : `a${platformId}:${acct}`;
  };
  const entry = (k, name, platformId, acct) => {
    if (!who.has(k)) {
      const pid = k.startsWith('p') ? k.slice(1) : null;
      const d = pid ? driverRow.get(pid) : null;
      who.set(k, { key: k, person: pid, name: d?.full_name || name || '(no name on the record)',
        placed: !!pid, platforms: new Set(), fleets: new Set(), accounts: new Set(),
        cashTrips: 0, cashTaken: 0, unpriced: 0, advanced: 0, handedIn: 0, lastCash: null, lastHandIn: null,
        bookings: 0, completed: 0, priced: 0, fares: 0, commission: 0, km: 0, daySet: new Set(), daysWorked: 0,
        faresBy: {}, acctPlatform: platformId, acct, homeFleet: d?.fleet_id || null });
    }
    const e = who.get(k);
    if (platformId) e.platforms.add(platformId);
    if (acct) e.accounts.add(`${platformId}:${acct}`);
    return e;
  };

  /* Cash per trip, per person, per day. */
  const byPersonDay = new Map();
  const unpricedBy = {};
  const basisBy = {};
  for (const t of cashRows) {
    const e = entry(keyOf(t.platform, t.acct), t.driver_name, t.platform, t.acct);
    if (t.fleet_id) e.fleets.add(t.fleet_id);
    e.cashTrips += 1;
    basisBy[t.platform] = basisBy[t.platform] || { payments_report: 0, bolt_order: 0, bolt_price: 0, fare_only: 0, unvalued: 0 };
    basisBy[t.platform][t.cash_basis] = (basisBy[t.platform][t.cash_basis] || 0) + 1;
    const pd = `${e.key}|${t.day}`;
    if (!byPersonDay.has(pd)) byPersonDay.set(pd, { e, day: t.day, trips: 0, cash: 0, unpriced: 0, advanced: 0, handedIn: 0 });
    const d = byPersonDay.get(pd);
    d.trips += 1;
    if (t.cash_amount == null) {
      e.unpriced += 1; d.unpriced += 1;
      unpricedBy[t.platform] = (unpricedBy[t.platform] || 0) + 1;
    } else {
      e.cashTaken += Number(t.cash_amount); d.cash += Number(t.cash_amount);
    }
    if (!e.lastCash || t.at > e.lastCash) e.lastCash = t.at;
    t.who = e;
  }
  /* Hand-ins (stored negative) and advances (stored positive). */
  for (const l of ledgerRows) {
    const e = entry(`p${l.person}`, l.person_name, null, null);
    if (e.homeFleet) e.fleets.add(e.homeFleet);
    const amt = Number(l.amount);
    const pd = `${e.key}|${l.day}`;
    if (!byPersonDay.has(pd)) byPersonDay.set(pd, { e, day: l.day, trips: 0, cash: 0, unpriced: 0, advanced: 0, handedIn: 0 });
    const d = byPersonDay.get(pd);
    /* api/cash_held.js ADVANCE_AS: cash he kept as an advance is not to hand in
       any more, and an advance by bank moved no cash. */
    if (l.type_code === 'advance_kept') { e.kept = (e.kept || 0) + amt; d.kept = (d.kept || 0) + amt; } else if (l.type_code === 'advance_elsewhere') { /* listed, and in no sum here */ } else if (l.type_code === 'cash_advance') { e.advanced += amt; d.advanced += amt; } else {
      e.handedIn += -amt; d.handedIn += -amt;
      if (!e.lastHandIn || l.day > e.lastHandIn) e.lastHandIn = l.day;
    }
    l.who = e;
  }
  for (const e of who.values()) e.toHandIn = r2(e.cashTaken + e.advanced - e.handedIn - (e.kept || 0));
  return { who, keyOf, entry, byPersonDay, unpricedBy, basisBy };
}

/* CARD THAT PAID THE CASH FARES IS NOT TO HAND IN (2026-12-17, CAL-C2).
   ─────────────────────────────────────────────────────────────────────────
   Card (POS) payments go straight to the bank, so the operator's rule since
   24 Nov 2026 (CARD-3c) is that what card paid of a driver's cash fares from
   1 Aug is not in his hand. The driver page, the Money tab, this file's
   Driver sheet, the exposure ceiling and the 05:00 text all took it off
   (src/card_notes.js); "To hand in" — the Cash to collect and Cash by day
   sheets, and the 07:00 report's list — did not. Measured on production
   (the calculation audit, 2026-12-17): November's To hand in was AED
   44,445.74 above Cash in hand for the same people and days, one driver's
   3,044.18 against 2,082.51 on the Driver sheet of the same file, and the
   07:00 report of 17 Dec listed 46 drivers holding AED 500 or more where 38
   did — eight of them had paid it to the bank by card.

   The same allocation as every other surface (cardNet: on_cash, booked on
   the FARE's day, through the card sheet's last day). Where the card part
   cannot be known — before 1 Aug, no Emirates ID on file, an account on no
   person, a fare after the sheet's last day, the sheet unread — nothing is
   taken off and the figure is AT MOST this, with the reason (`atMost`,
   `cardAbsent`), never a silent gross. */
export async function takeCardOff(q, who, byPersonDay, { from, to, fleet = null, platform = null, today = dubaiToday() }) {
  /* A FILTERED SHEET takes nothing off (the review of 2026-12-17). A card
     payment is placed on a person, never on a platform or a fleet, and is
     allocated against all of that person's cash fares — so on a sheet of
     one platform's cash it would come off fares the sheet does not show
     (one driver's 1,621.19 of card against his 116 of Bolt cash). The
     Finance tile already refuses to split it; so does this. */
  const filtered = fleet || platform;
  const ids = filtered ? [] : [...who.values()].filter((e) => e.person && e.cashTaken > 0).map((e) => e.person);
  const net = ids.length
    ? await cardNet(q, ids, { from, to: [to, today].sort()[0], today, withDays: true })
      .catch((err) => ({ from, to, card_to: null, by: new Map(), noId: new Set(),
        absent: `the card payments could not be read (${String(err.message || err).slice(0, 120)})` }))
    : null;
  const cashAfter = new Map();
  if (net?.card_to) {
    for (const d of byPersonDay.values()) {
      if (d.day > net.card_to && d.cash > 0) cashAfter.set(d.e.key, (cashAfter.get(d.e.key) || 0) + d.cash);
    }
  }
  for (const e of who.values()) {
    if (!(e.cashTaken > 0)) { e.card = 0; e.cardAbsent = null; } else if (filtered) {
      e.card = null;
      e.cardAbsent = 'card payments are placed on a person, not on a fleet or a platform, so they are not taken off a filtered sheet';
    } else if (!e.person) {
      e.card = null; e.cardAbsent = 'this account is on no person, so no card payment can be placed on it';
    } else {
      const part = cardPartFor(net, e.person);
      e.card = part.card; e.cardAbsent = part.absent;
      if (part.card != null && cashAfter.get(e.key) > 0) {
        e.cardAbsent = `card is taken off through ${net.card_to}, the card sheet's last day; a fare after it has no card figure yet`;
      }
    }
    e.atMost = e.cashTaken > 0 && e.cardAbsent != null;
    e.toHandIn = r2(e.cashTaken - (e.card || 0) + e.advanced - e.handedIn - (e.kept || 0));
  }
  for (const d of byPersonDay.values()) {
    const days = d.e.person ? net?.by?.get(String(d.e.person))?.days : null;
    const row = days ? days.find((r) => r.day === d.day) : null;
    d.card = filtered ? null : row ? r2(row.on_cash || 0) : (d.e.card == null || (net?.card_to && d.day > net.card_to) ? null : 0);
  }
  return net;
}

/** "To hand in" per person over [from, to] — the Cash to collect sheet's
    rows, without building a workbook. */
export async function cashToCollect({ q, from, to }) {
  const P = [from, to, null, null, null];
  const [cashRows, ledgerRows, acctRows, drivers] = await Promise.all([
    q(`SELECT tc.platform, tc.fleet_id, tc.external_id, ${ACCT('tc')} AS acct, tc.driver_ext_id, tc.driver_name, tc.plate,
              tc.fare, tc.cash_amount, tc.cash_basis,
              ${DUBAI_DAY('tc.requested_at')} AS day, ${DUBAI_AT('tc.requested_at')} AS at
         FROM trip_cash tc
        WHERE ${IN_DAYS('tc')} AND ${FILTERS('tc')}
        ORDER BY tc.requested_at, tc.external_id`, P),
    q(`SELECT e.id::text AS id, e.person_id::text AS person, e.person_name, ${ADVANCE_AS('e')} AS type_code, e.book,
              e.amount, to_char(e.effective_on, 'YYYY-MM-DD') AS day
         FROM driver_ledger_standing e
        WHERE e.effective_on BETWEEN $1::date AND $2::date
          AND ((e.book = 'cash' AND e.type_code <> 'cash_opening') OR ${ADVANCE_AS('e')} IN ('cash_advance', 'advance_kept'))
        ORDER BY e.effective_on, e.id`, [from, to]),
    q(`SELECT platform, external_id, driver_id::text AS person FROM driver_platform_id
        WHERE detached_at IS NULL AND driver_id IS NOT NULL`),
    q(`SELECT id::text AS id, full_name, fleet_id FROM driver`),
  ]);
  const personOf = new Map(acctRows.map((a) => [`${a.platform}:${a.external_id}`, a.person]));
  const driverRow = new Map(drivers.map((d) => [d.id, d]));
  const { who, byPersonDay } = assembleCash({ cashRows, ledgerRows, personOf, driverRow });
  await takeCardOff(q, who, byPersonDay, { from, to });
  return { byPersonDay, people: [...who.values()].filter((e) => e.cashTrips || e.advanced || e.handedIn || e.kept),
    handIns: ledgerRows.filter((l) => !/advance/.test(l.type_code)).length };
}

/**
 * Build the workbook.
 * @param q        (sql, params) => rows
 * @param from,to  Dubai days, inclusive
 * @param fleet, platform  the page's chips, or null for all
 * @param person   { id, name } for one driver's file, or { account } for one
 *                 unplaced account, or null for everyone
 * @param hide     Set of access classes this reader does not hold in full
 * @param now      the moment the file is made (tests pin it)
 */
/* THE DRIVERS SHEET IS THE DRIVERS PAGE (2026-10-20).
   ─────────────────────────────────────────────────────────────────────────
   "downloaded excel and the dashboard for drivers shows different numbers"
   (the operator, 2026-10-20). Measured on production for 1-20 October and
   for September, the two agreed for every driver on bookings, completed and
   fares — and still read as two different tables. Fifty-seven of 115
   drivers were named differently: the page keeps the longest name across a
   person's accounts, this file printed the person record's. "Days worked"
   was the most days on any ONE account, so a driver who worked Uber on
   Monday and Bolt on Tuesday read 1 here and 2 on the page. The page's
   Money and Paid columns were not in the file at all
   (docs/FIXLIST-2026-09-05.md DR1-DR3).

   So the sheet is now built FROM the page: `directory` is what
   loadDirectory() (api/driver_routes.js) returns for the same dates and
   chips — the very function /api/drivers/directory answers with — and each
   of its rows is a row here, in its order, under its name. What only this
   file holds (cash, Uber's commission, fares by platform) is attached to
   the row through the person's accounts, and anything that cannot be
   attached is listed, never dropped. The other sheets name each person the
   same way, so one person reads the same throughout the file.

   Passed in rather than imported: src/report_findings.js imports this
   module into the collector worker, which has no business loading the API's
   route modules. */
export async function buildMoneyWorkbook({ q, from, to, fleet = null, platform = null, person = null,
  directory, hide = new Set(), now = new Date() }) {
  if (!Array.isArray(directory)) throw new Error('buildMoneyWorkbook needs the Drivers page rows (loadDirectory)');
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5) + 1;
  const h = (cls, v) => (hide.has(cls) && v != null && v !== '' ? WITHHELD : v);

  /* One driver: their accounts, as "platform:id" keys the filters match. */
  let accts = null;
  if (person?.id != null) {
    const rows = await q(`SELECT platform, external_id FROM driver_platform_id
                           WHERE driver_id = $1 AND detached_at IS NULL`, [person.id]);
    accts = rows.map((r) => `${r.platform}:${r.external_id}`);
    if (!accts.length) accts = ['-:-'];
  } else if (person?.account) {
    accts = [`*:${person.account}`];
  }
  const P = [from, to, fleet, platform, accts];

  const [cashRows, ledgerRows, acctRows, byAcct, byDay, payouts, statements, runs, compliance, drivers] = await Promise.all([
    q(`SELECT tc.platform, tc.fleet_id, tc.external_id, ${ACCT('tc')} AS acct, tc.driver_ext_id, tc.driver_name, tc.plate,
              tc.fare, tc.cash_amount, tc.cash_basis,
              ${DUBAI_DAY('tc.requested_at')} AS day, ${DUBAI_AT('tc.requested_at')} AS at
         FROM trip_cash tc
        WHERE ${IN_DAYS('tc')} AND ${FILTERS('tc')}
        ORDER BY tc.requested_at, tc.external_id`, P),
    /* Hand-ins and advances. A hand-in is not per platform, so the platform
       chip does not narrow it; the notes sheet says so when one is set. */
    person?.account ? [] : q(`SELECT e.id::text AS id, e.person_id::text AS person, e.person_name, ${ADVANCE_AS('e')} AS type_code, e.book,
              e.amount, to_char(e.effective_on, 'YYYY-MM-DD') AS day, e.entered_by, e.note,
              (e.receipt_sha IS NOT NULL) AS has_receipt, coalesce(ty.label, e.type_code) AS label
         FROM driver_ledger_standing e
         JOIN driver d ON d.id = e.person_id
         LEFT JOIN ledger_type ty ON ty.code = e.type_code
        WHERE e.effective_on BETWEEN $1::date AND $2::date
          AND ((e.book = 'cash' AND e.type_code <> 'cash_opening') OR e.type_code = 'cash_advance')
          AND ($3::text IS NULL OR d.fleet_id = $3)
          AND ($4::bigint IS NULL OR e.person_id = $4)
        ORDER BY e.effective_on, e.id`, [from, to, fleet, person?.id ?? null]),
    q(`SELECT platform, external_id, driver_id::text AS person FROM driver_platform_id
        WHERE detached_at IS NULL AND driver_id IS NOT NULL`),
    q(`SELECT n.platform, n.fleet_id, ${ACCT('n')} AS acct, max(n.driver_ext_id) AS driver_ext_id, max(n.driver_name) AS name,
              count(*)::int AS bookings,
              count(*) FILTER (WHERE n.outcome = 'completed')::int AS completed,
              count(*) FILTER (WHERE n.has_fare)::int AS priced,
              sum(n.price) FILTER (WHERE n.has_fare) AS fares,
              sum(abs((n.raw -> 'uber_payments' ->> 'service_fee')::numeric)) AS commission,
              sum(n.distance_km) FILTER (WHERE n.has_distance) AS km,
              count(DISTINCT n.local_day)::int AS days
         FROM trip_norm n
        WHERE ${IN_DAYS('n')} AND n.is_booking AND ${FILTERS('n')}
        GROUP BY 1, 2, 3`, P),
    person ? [] : q(`SELECT to_char(n.local_day, 'YYYY-MM-DD') AS day, coalesce(n.fleet_id, 'unassigned') AS fleet_id, n.platform,
              count(*)::int AS bookings,
              count(*) FILTER (WHERE n.outcome = 'completed')::int AS completed,
              count(*) FILTER (WHERE n.has_fare)::int AS priced,
              sum(n.price) FILTER (WHERE n.has_fare) AS fares,
              sum(abs((n.raw -> 'uber_payments' ->> 'service_fee')::numeric)) AS commission,
              count(DISTINCT ${ACCT('n')})::int AS accounts
         FROM trip_norm n
        WHERE ${IN_DAYS('n')} AND n.is_booking AND ${FILTERS('n')}
        GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, P),
    person ? [] : q(`WITH ${ALL_PAYOUTS}
       SELECT platform, fleet_id, to_char(paid_on, 'YYYY-MM-DD') AS paid_on, amount, currency,
              to_char(period_start, 'YYYY-MM-DD') AS period_start, to_char(period_end, 'YYYY-MM-DD') AS period_end,
              source, listed_by_provider, basis
         FROM allp
        WHERE paid_on BETWEEN $1::date AND $2::date
          AND ($3::text IS NULL OR fleet_id = $3) AND ($4::text IS NULL OR platform = $4)
        ORDER BY paid_on, platform, fleet_id`, [from, to, fleet, platform]),
    person ? [] : q(`SELECT platform, fleet_id, to_char(day, 'YYYY-MM-DD') AS day, basis, currency,
              opening_balance, earnings, refunds_expenses, cash_collected, commission, tips, taxes,
              bank_transferred, closing_balance
         FROM platform_account_day
        WHERE day BETWEEN $1::date AND $2::date
          AND ($3::text IS NULL OR fleet_id = $3) AND ($4::text IS NULL OR platform = $4)
        ORDER BY day, platform, fleet_id`, [from, to, fleet, platform]),
    q(`SELECT source, fleet_id,
              ${DUBAI_AT("max(finished_at) FILTER (WHERE status IN ('ok', 'partial'))")} AS last_ok,
              (array_agg(status ORDER BY started_at DESC))[1] AS latest_status,
              ${DUBAI_AT('max(started_at)')} AS latest_at
         FROM collection_run
        WHERE source IN ('uber', 'bolt', 'yango', 'hotel') AND fleet_id IS NOT NULL AND ${TRIP_RUN_SQL}
        GROUP BY 1, 2 ORDER BY 1, 2`),
    q(`SELECT platform, driver_ext_id, phone FROM driver_compliance
        WHERE phone IS NOT NULL AND btrim(phone) <> ''`),
    q(`SELECT id::text AS id, full_name, fleet_id FROM driver`),
  ]);
  const book = await loadPhoneBook(q);

  const personOf = new Map(acctRows.map((a) => [`${a.platform}:${a.external_id}`, a.person]));
  const driverRow = new Map(drivers.map((d) => [d.id, d]));
  const compPhone = new Map();
  for (const c of compliance) {
    const n = uaeMobile(c.phone);
    if (n && !compPhone.has(`${c.platform}:${c.driver_ext_id}`)) compPhone.set(`${c.platform}:${c.driver_ext_id}`, n);
  }

  /* ── one entry per person, or per account no person has been placed on ──
     The cash half lives in assembleCash() so the 07:00 report's "to hand in"
     is this sheet's figure, not a second copy of the rule. */
  const { who, keyOf, entry, byPersonDay, unpricedBy, basisBy } = assembleCash({ cashRows, ledgerRows, personOf, driverRow });

  /* Everything else each person did in the dates. */
  for (const a of byAcct) {
    const e = entry(keyOf(a.platform, a.acct), a.name, a.platform, a.acct);
    if (a.fleet_id) e.fleets.add(a.fleet_id);
    e.bookings += a.bookings; e.completed += a.completed; e.priced += a.priced;
    e.fares += Number(a.fares || 0); e.commission += Number(a.commission || 0); e.km += Number(a.km || 0);
    e.daysWorked = Math.max(e.daysWorked, a.days);
    /* Only a platform that priced something puts a figure in its column: a
       platform whose bookings carried no fare leaves the cell empty, never
       0.00 (the notes sheet and #provenance say which channels send none). */
    if (a.priced) e.faresBy[a.platform] = (e.faresBy[a.platform] || 0) + Number(a.fares || 0);
  }
  const everyone = [...who.values()];
  /* To hand in, card taken off (CAL-C2) — once every person is in `who`.
     This was a second, older `toHandIn = cashTaken + advanced − handedIn`
     run after the card had been taken off, which put the gross back: the
     Cash to collect sheet and the Read me printed the card beside a To hand
     in that still held it, while Cash by day (its own running total) was
     netted (the review of 2026-12-17). */
  const cardAll = await takeCardOff(q, who, byPersonDay, { from, to, fleet, platform, today: dubaiToday(now.getTime()) });

  const contact = (e) => {
    if (e.placed) return mobileFor(book, e.person);
    const n = compPhone.get(`${e.acctPlatform}:${e.acct}`);
    return { mobile: n ? dialFormat(n) : '',
      note: n ? 'From this account’s own record: the account is not yet placed on a person.'
        : 'No mobile on this account’s record, and the account is not yet placed on a person.' };
  };
  /* The name the Drivers page prints for this person (or account), or, in
     one driver's own file, the name on their own page. */
  const pageNameByPerson = new Map();
  const pageNameByAcct = new Map();
  for (const r of directory) {
    if (r.person_id != null) pageNameByPerson.set(String(r.person_id), r.driver_name);
    for (const id of r.ids || []) if (!pageNameByAcct.has(id)) pageNameByAcct.set(id, r.driver_name);
  }
  const shownName = (e) => (person?.name && e.placed && String(e.person) === String(person.id) ? person.name
    : e.placed ? (pageNameByPerson.get(String(e.person)) || e.name)
      : (pageNameByAcct.get(e.acct) || e.name));
  const nameOf = (e) => (e.placed ? shownName(e) : `${shownName(e)} (${plat(e.acctPlatform)} account, not yet placed on a person)`);
  const fleetsOf = (e) => [...(e.fleets.size ? e.fleets : new Set(e.homeFleet ? [e.homeFleet] : []))].map(fleetName).join(' & ');
  const platsOf = (e) => [...e.platforms].map(plat).join(', ');

  const wb = new Workbook({ created: now });
  const nowDubai = new Date(now.getTime() + 4 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
  const scopeWords = fleet ? fleetName(fleet) : 'Ecosine & Egari';
  const cashPeople = everyone.filter((e) => e.cashTrips || e.advanced || e.handedIn || e.kept)
    .sort((a, b) => (b.toHandIn - a.toHandIn) || a.name.localeCompare(b.name));
  const sum = (arr, f) => r2(arr.reduce((acc, x) => acc + (Number(f(x)) || 0), 0));
  const tot = {
    people: cashPeople.length,
    taken: sum(cashPeople, (e) => e.cashTaken), advanced: sum(cashPeople, (e) => e.advanced),
    handedIn: sum(cashPeople, (e) => e.handedIn), toHandIn: sum(cashPeople, (e) => e.toHandIn),
    card: sum(cashPeople, (e) => e.card), atMost: cashPeople.filter((e) => e.atMost).length,
    trips: cashRows.length, unpriced: cashRows.filter((t) => t.cash_amount == null).length,
    handIns: ledgerRows.filter((l) => !/advance/.test(l.type_code)).length, kept: sum(cashPeople, (e) => e.kept),
  };
  const everyTrip = !hide.has('BK') && (!!person || days <= EVERY_TRIP_MAX_DAYS);

  /* ── Read me ─────────────────────────────────────────────────────────── */
  const rm = wb.sheet('Read me', { widths: [34, 110] });
  rm.text(`Cash and money — ${person ? (person.name || person.account) : scopeWords} — ${from} to ${to}`, 'title');
  rm.pair('Made', nowDubai, 'datetime');
  rm.pair('Dates', `${from} to ${to} (${days} day${days === 1 ? '' : 's'}). Every date and time in this file is Dubai time.`);
  rm.pair('Fleets', fleet ? fleetName(fleet) : 'Both — Ecosine and Egari');
  rm.pair('Platforms', platform ? plat(platform) : 'All — Uber, Bolt, Yango and Hotel');
  if (person) rm.pair('Driver', person.name || person.account);
  rm.blank();
  rm.text('Start here', 'bold');
  rm.text('“Cash to collect” lists every driver who took cash in these dates, the most to collect first, with the mobile to ring. '
    + 'Use the filter arrows on its header to show one fleet or one platform.');
  rm.blank();
  rm.text('Summary', 'bold');
  rm.pair('Drivers with cash in these dates', tot.people, 'int');
  rm.pair('Cash fares (AED)', h('CASH', tot.taken), 'money');
  rm.pair('…of which card paid, to the bank (AED)', h('CASH', tot.card), 'money');
  rm.pair('Advances recorded (AED)', h('CASH', tot.advanced), 'money');
  rm.pair('Hand-ins recorded (AED)', h('CASH', tot.handedIn), 'money');
  if (tot.kept) rm.pair('Kept by drivers as an advance (AED)', h('CASH', tot.kept), 'money');
  rm.push([['To hand in (AED)', 'bold'], [h('CASH', tot.toHandIn), 'moneyBold']]);
  rm.pair('Cash trips', tot.trips, 'int');
  rm.pair('…of which not priced yet', tot.unpriced, 'int');
  rm.blank();
  rm.text('How “To hand in” is worked out', 'bold');
  rm.text('To hand in = cash from trips − what card payments paid of them + advances recorded − hand-ins recorded, over these dates only. '
    + 'It is the operator’s own definition of cash taken (22 September 2026), with card payments (Network International), which go '
    + 'straight to the bank, taken off the cash fares from 1 August 2026 (the operator, 24 November 2026).');
  rm.text(tot.atMost
    ? `For ${tot.atMost} driver${tot.atMost === 1 ? '' : 's'} the card part could not be known, so their To hand in is AT MOST the figure `
      + '— the reason is on their row in “Cash to collect”.'
      + (cardAll?.card_to && cardAll.card_to < to ? ` The card payments sheet runs to ${cardAll.card_to}; a fare after it has no card figure yet.` : '')
    : 'Card is taken off every driver’s cash fares in these dates.');
  rm.text('Cash from a trip is the platform’s own cash-collected figure where it has sent one — Uber, once its nightly catch-up '
    + 'has read the payments report; it includes the booking fee and the tolls the rider paid, so it is higher than the fare — '
    + 'Bolt’s price less the rider’s cash discount where Bolt’s own order is held (at most the price where it is not: a discount '
    + 'Bolt did not report would come off), and the fare otherwise.');
  rm.text(tot.handIns
    ? `${tot.handIns} hand-in${tot.handIns === 1 ? ' is' : 's are'} recorded in FleetMirror for these dates and subtracted.`
    : 'No cash hand-in is recorded in FleetMirror for these dates, so “To hand in” is all the cash taken. '
      + 'Record each hand-in on Record → Cash hand-in; the next download subtracts it.');
  rm.text(`Cash a driver took before ${from} is not in these figures. Choose earlier dates to include it.`);
  if (platform) rm.text(`Only ${plat(platform)} trips are counted. A hand-in is not per platform, so every hand-in in these dates is subtracted in full.`);
  for (const [p, n] of Object.entries(unpricedBy).sort()) {
    rm.text(`${plat(p)}: ${n.toLocaleString('en')} cash trip${n === 1 ? ' has' : 's have'} no amount yet — `
      + (p === 'uber'
        ? 'Uber publishes a trip’s amount on its payments report hours after the ride, sometimes most of a day later; that report is read every hour, so the latest trips fill in as Uber publishes them.'
        : `${plat(p)} sent no fare for ${n === 1 ? 'it' : 'them'}.`)
      + ' They are counted under “Not priced yet” and are in no amount.');
  }
  if (!person) {
    rm.blank();
    rm.text('Bank payouts', 'bold');
    rm.text('Listed by the day the platform says it PAID; no bank statement is read here. An Uber wire pays for the Monday-to-Sunday week before it, shown beside it; '
      + 'Bolt does not say which days a payout covers. So the payouts in a range are not the money earned in it — '
      + 'the last week of a range is paid after it ends.');
    for (const prov of PAYOUT_PROVIDERS.filter((x) => !platform || x.platform === platform)) {
      const said = prov.publishes ? [prov.how, prov.cadence].filter(Boolean).join(' ') : prov.why_absent;
      rm.pair(plat(prov.platform), said);
    }
    if (!platform || platform === 'hotel') rm.pair('Hotel', 'No transfer from the hotel channel is collected by FleetMirror.');
  }
  rm.blank();
  rm.text('Is every platform in?', 'bold');
  const livePairs = new Set(byAcct.map((a) => `${a.platform}:${a.fleet_id}`));
  for (const r of runs.filter((x) => (!fleet || x.fleet_id === fleet) && (!platform || x.source === platform))) {
    const ok = ['ok', 'partial'].includes(r.latest_status);
    rm.pair(`${plat(r.source)} — ${fleetName(r.fleet_id)}`, ok
      ? `Collecting: last good collection ${r.last_ok}.`
      : `The latest collection (${r.latest_at}) FAILED; the last good one was ${r.last_ok || 'never'}. `
        + `${plat(r.source)} trips for ${fleetName(r.fleet_id)} after that may be missing from every figure here.`);
  }
  if (!livePairs.size && !cashRows.length) rm.text('No booking is on record for these dates and filters.');
  rm.blank();
  rm.text('The sheets', 'bold');
  const guide = [
    ...(person ? [['Driver', 'This driver as their own page shows them for these dates: bookings, gross revenue, bank collection, money, cash trips (including POS), km and days.']] : []),
    ['Cash to collect', 'One row per driver: cash from trips, what card paid of them, advanced, handed in, and to hand in, with the mobile.'],
    ['Cash by day', 'The same, per driver per day, with a running total to hand in across the dates.'],
    ['Cash trips', 'Every trip on which a driver took cash: when, which car, how much, and how the amount was valued.'],
    ['Hand-ins & advances', 'Every cash hand-in and cash advance recorded in FleetMirror in these dates.'],
    ...(person ? [] : [
      ['Drivers', 'The Drivers page for these dates, row for row, for everyone with a booking or with Money or Paid: the same names, bookings, fares, money, paid, km and days, with cash, commission and fares by platform beside them. '
        + 'Money is each platform’s statement net where it filed one; on a day with none it is the trips’ fares — an Uber trip’s less Uber’s own fee on it, from Uber’s payments report.'],
      ['Money by day', 'Per day, fleet and platform: bookings, fares, cash taken, commission.'],
      ['Bank payouts', 'Every transfer a platform made to the company’s bank in these dates.'],
      ['Platform statements', 'Each platform’s own daily account figures, where it publishes them.'],
    ]),
    ...(everyTrip ? [['Every trip', 'One row per booking, cash or not.']] : []),
  ];
  for (const [s, what] of guide) rm.pair(s, what);
  if (!everyTrip && !hide.has('BK')) {
    rm.text(`“Every trip” is included for ranges up to ${EVERY_TRIP_MAX_DAYS} days; this range is ${days}. `
      + 'For every booking over a longer range use the “every trip” CSV download on the Overview page.');
  }
  if (hide.size) {
    rm.blank();
    rm.text(`Cells reading ${WITHHELD} held a value your role does not include: ${[...hide].map((c) => CLASS_WORDS[c] || c).join(', ')}. `
      + 'An empty cell never had one.', 'bold');
  }

  /* ── Driver: one driver's file, their page's figures ─────────────────
     "excel this driver button should show the same thing then?" (the
     operator, 2026-10-20). The page's Earnings tiles, from the Drivers
     page's own row for this person (bookings, revenue, platform earnings,
     money, km and days agree with /api/driver/kpis by construction of the
     same fold) and this file's cash, which is the page's Cash collected
     tile since the same day: completed cash trips at the platform's own
     cash-collected figure, the fare otherwise. */
  if (person) {
    const mine = directory.find((r) => (person.id != null ? String(r.person_id) === String(person.id)
      : (r.ids || []).includes(person.account)));
    const es = everyone.filter((e) => (person.id != null ? e.placed && String(e.person) === String(person.id) : true));
    const cashTrips = es.reduce((a, e) => a + e.cashTrips, 0);
    const cashUnpriced = es.reduce((a, e) => a + e.unpriced, 0);
    /* All still waiting for a price: the page's tile reads "not reported",
       so this is empty, never a 0.00 that looks measured. */
    const cashTaken = cashTrips && cashUnpriced === cashTrips ? null : r2(es.reduce((a, e) => a + e.cashTaken, 0));
    /* "CASH TRIPS (INCLUDING POS)" AND "CASH IN HAND", as the page's two tiles
       (the operator, 2026-11-24; api/driver_routes.js /api/driver/kpis): the
       hotel's fares paid on the driver's own card machine are added to the
       cash trips; the POS part is those fares plus what card payments paid of
       the cash fares from 1 Aug 2026 (src/card_notes.js); cash in hand is the
       rest. */
    const [pos] = await q(`SELECT count(*)::int AS n, round(sum(price)::numeric, 2)::float AS v FROM trip_ext
        WHERE lower(coalesce(payment_type, '')) = 'pos-driver' AND outcome = 'completed'
          AND (requested_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date
          AND (platform || ':' || driver_ext_id = ANY($3::text[]) OR '*:' || driver_ext_id = ANY($3::text[]))`, [from, to, accts || []]);
    const posV = pos?.n ? r2(pos.v || 0) : 0;
    const net = person.id != null
      ? await cardNet(q, [person.id], { from, to: [to, dubaiToday(now.getTime())].sort()[0] })
        .catch((e) => ({ from, by: new Map(), absent: `the card payments could not be read (${String(e.message || e).slice(0, 120)})` }))
      : { from, by: new Map(), absent: 'this file is for one account on no person, so no card payment can be placed on it' };
    const part = cardPartFor(net, person.id);
    const inclPos = cashTaken == null && !posV ? cashTaken : r2((cashTaken || 0) + posV);
    const posPart = r2(posV + (part.card || 0));
    const inHand = cashTaken == null ? null : r2(cashTaken - (part.card || 0));
    const sd = wb.sheet('Driver', { widths: [34, 10, 10, 16, 10, 14, 18, 14, 18, 14, 14, 10, 12, 10, 10] });
    sd.header(['Driver', 'Bookings', 'Trips Completed', 'Gross Revenue (AED)', 'Priced', 'Revenue per Trip (AED)', 'Bank collection (AED)',
      'Money (AED)', 'Cash trips (including POS) (AED)', 'POS payments (AED)', 'Cash after card payments (AED)', 'Cash trips', 'Not priced yet', 'Distance (km)', 'Days worked'],
    ['text', 'int', 'int', 'money', 'int', 'money', 'money', 'money', 'money', 'money', 'money', 'int', 'int', 'int', 'int']);
    const priced = Number(mine?.priced_trips) || 0;
    sd.row([h('ID', person.name || person.account || mine?.driver_name || ''), Number(mine?.trips) || 0, Number(mine?.completed) || 0,
      h('REV', priced ? r2(mine.revenue) : null), priced, h('REV', priced ? r2(Number(mine.revenue) / priced) : null),
      /* Bank collection adds the POS payments, which come into the bank (the
         operator, 2026-11-24), as the page's tile does. */
      h('EARN', mine?.payout == null && !posPart ? null : r2((Number(mine?.payout) || 0) + posPart)), h('EARN', r2(mine?.money)),
      h('CASH', inclPos), h('CASH', posPart), h('CASH', inHand), cashTrips, cashUnpriced,
      mine?.km == null ? null : Number(mine.km), Number(mine?.days) || 0]);
    if (!mine) sd.text('No booking of theirs is on record for these dates and filters.', 'dim');
    rm.blank();
    rm.text(`Driver sheet — POS payments are ${pos?.n ? `${pos.n} hotel fare${pos.n === 1 ? '' : 's'} paid on the driver's card machine` : 'no hotel fare on the card machine'}`
      + (part.card != null ? ` plus what card payments (Network International) paid of the cash fares from ${net.from > '2026-08-01' ? net.from : '2026-08-01'}`
        + `${net.card_to && net.card_to < to ? ` to ${net.card_to}, the card sheet's last day` : ''}`
        : `; card payments are not taken off: ${part.absent}, so Cash after card payments is at most this`)
      + '. POS payments go to the bank; Cash after card payments is what is left in notes.', 'dim');
  }

  /* ── Cash to collect ─────────────────────────────────────────────────── */
  const cc = wb.sheet('Cash to collect', { widths: [34, 16, 20, 44, 20, 11, 16, 14, 14, 14, 16, 44, 12, 18, 14] });
  cc.header(['Driver', 'Fleet', 'Mobile', 'About the mobile', 'Platforms', 'Cash trips', 'Cash fares (AED)',
    'Card paid of them (AED)', 'Advances recorded (AED)', 'Hand-ins recorded (AED)', 'To hand in (AED)', 'About “To hand in”',
    'Not priced yet', 'Last cash trip', 'Last hand-in'],
  ['text', 'text', 'text', 'wrap', 'text', 'int', 'money', 'money', 'money', 'money', 'money', 'wrap', 'int', 'datetime', 'date']);
  for (const e of cashPeople) {
    const c = contact(e);
    cc.row([h('ID', nameOf(e)), fleetsOf(e), h('CT', c.mobile), h('CT', c.note), platsOf(e), e.cashTrips,
      h('CASH', r2(e.cashTaken)), h('CASH', e.card == null ? null : r2(e.card)), h('CASH', r2(e.advanced)), h('CASH', r2(e.handedIn)),
      h('CASH', e.toHandIn), [e.kept ? `Less AED ${r2(e.kept).toFixed(2)} kept as an advance.` : '', e.atMost ? `At most: card payments are not taken off in full — ${e.cardAbsent}.` : ''].filter(Boolean).join(' '),
      e.unpriced, e.lastCash, e.lastHandIn]);
  }
  if (!cashPeople.length) cc.text('No driver took cash, was advanced cash or handed any in during these dates.', 'dim');

  /* ── Cash by day ─────────────────────────────────────────────────────── */
  const cd = wb.sheet('Cash by day', { widths: [12, 34, 16, 11, 16, 14, 14, 14, 16, 18, 12] });
  cd.header(['Day', 'Driver', 'Fleet', 'Cash trips', 'Cash fares (AED)', 'Card paid of them (AED)', 'Advances recorded (AED)',
    'Hand-ins recorded (AED)', 'To hand in that day (AED)', 'To hand in so far (AED)', 'Not priced yet'],
  ['date', 'text', 'text', 'int', 'money', 'money', 'money', 'money', 'money', 'money', 'int']);
  const pdRows = [...byPersonDay.values()].sort((a, b) => a.e.name.localeCompare(b.e.name) || a.e.key.localeCompare(b.e.key) || a.day.localeCompare(b.day));
  const running = new Map();
  let n = 0;
  for (const d of pdRows) {
    if (++n % BREATHE_EVERY === 0) await breathe();
    /* The card part of THIS day's cash fares (null where it cannot be
       known: the day is then at most, as the person's row says). */
    const net = d.cash - (d.card || 0) + d.advanced - d.handedIn - (d.kept || 0);
    running.set(d.e.key, (running.get(d.e.key) || 0) + net);
    cd.row([d.day, h('ID', nameOf(d.e)), fleetsOf(d.e), d.trips, h('CASH', r2(d.cash)), h('CASH', d.card == null ? null : r2(d.card)),
      h('CASH', r2(d.advanced)), h('CASH', r2(d.handedIn)), h('CASH', r2(net)), h('CASH', r2(running.get(d.e.key))), d.unpriced]);
  }

  /* ── Cash trips ──────────────────────────────────────────────────────── */
  const ct = wb.sheet('Cash trips', { widths: [17, 34, 10, 12, 12, 14, 26, 14, 22] });
  ct.header(['When', 'Driver', 'Platform', 'Fleet', 'Car', 'Cash (AED)', 'How the cash was valued', 'Fare (AED)', 'Trip id'],
    ['datetime', 'text', 'text', 'text', 'text', 'money', 'text', 'money', 'text']);
  /* Every basis trip_cash can give (schema_v136, CAL-C5): Bolt's two read as
     what they are, never as the internal code. */
  const HOW = { payments_report: 'the platform’s cash-collected figure', fare_only: 'the fare',
    bolt_order: 'Bolt’s price less the rider’s cash discount (Bolt’s own order)',
    bolt_price: 'Bolt’s price — at most: a cash discount Bolt did not report would come off',
    unvalued: 'not priced yet' };
  for (const t of cashRows) {
    if (++n % BREATHE_EVERY === 0) await breathe();
    ct.row([t.at, h('ID', nameOf(t.who)), plat(t.platform), fleetName(t.fleet_id), h('VEH', t.plate),
      h('CASH', r2(t.cash_amount)), HOW[t.cash_basis] || t.cash_basis, h('REV', r2(t.fare)), t.external_id]);
  }

  /* ── Hand-ins & advances ─────────────────────────────────────────────── */
  const hi = wb.sheet('Hand-ins & advances', { widths: [12, 34, 18, 14, 26, 40, 10, 10] });
  hi.header(['Day', 'Driver', 'What', 'Amount (AED)', 'Recorded by', 'Note', 'Receipt', 'Entry'],
    ['date', 'text', 'text', 'money', 'text', 'wrap', 'text', 'text']);
  for (const l of ledgerRows) {
    hi.row([l.day, h('ID', nameOf(l.who)), l.label, h('CASH', r2(Math.abs(Number(l.amount)))), l.entered_by || '',
      l.note || '', l.has_receipt ? 'photo held' : 'none', l.id]);
  }
  if (!ledgerRows.length) hi.text('Nothing recorded in these dates. Hand-ins are recorded on Record → Cash hand-in.', 'dim');

  if (!person) {
    /* ── Drivers: the Drivers page, row for row ──────────────────────────
       See the note above buildMoneyWorkbook. Bookings, completed, fares,
       money, paid, km and days are the page's own figures; cash, Uber's
       commission and fares by platform are this file's, attached through
       the person (the spine id the page folded on) or, for an account no
       person holds, the account itself. */
    const dr = wb.sheet('Drivers', { widths: [34, 16, 20, 10, 10, 14, 13, 13, 13, 13, 14, 22, 14, 10, 14, 12, 14, 10, 9] });
    const PL = ['uber', 'bolt', 'yango', 'hotel'].filter((p) => !platform || p === platform);
    dr.header(['Driver', 'Fleet', 'Platforms', 'Bookings', 'Trips Completed', 'Gross Revenue (AED)',
      ...PL.map((p) => `Gross Revenue, ${plat(p)} (AED)`), 'Money (AED)', 'Money is', 'Paid (AED)', 'Cash trips', 'Cash fares (AED)',
      'Cash not priced yet', 'Platform Commission, Uber (AED)', 'Distance (km)', 'Days worked'],
    ['text', 'text', 'text', 'int', 'int', 'money', ...PL.map(() => 'money'), 'money', 'text', 'money', 'int', 'money', 'int', 'money', 'int', 'int']);
    const byAcctKey = new Map();
    for (const e of everyone) {
      for (const a of e.accounts) byAcctKey.set(a.slice(a.indexOf(':') + 1), e);
    }
    const attached = new Set();
    const entriesOf = (r) => {
      const out = new Set();
      if (r.person_id != null && who.has(`p${r.person_id}`)) out.add(who.get(`p${r.person_id}`));
      for (const id of r.ids || []) {
        const e = byAcctKey.get(id);
        if (e && (r.person_id == null ? !e.placed : String(e.person) === String(r.person_id))) out.add(e);
      }
      return [...out];
    };
    /* The page's own words for what its Money figure is made of. */
    const moneyIs = (r) => (r.money == null ? ''
      : r.money_period_days == null ? 'part from a statement that does not say its period'
        : r.money_period_days > 1 ? `${r.money_period_days}-day statements spread across their days`
          : r.money_source === 'fares' ? 'fares (Uber\u2019s less its fee)'
            : r.money_source === 'mixed' ? 'statements and fares (Uber\u2019s less its fee)' : 'filed per day');
    /* A row with no booking still carries the page's Money (a statement
       spread across its days) or Paid when either is not nought — dropping it
       left those figures on the page and out of the file (independent review,
       2026-10-20). Rows with neither a booking nor any money are the idle
       roster, which this sheet does not repeat. */
    for (const r of directory.filter((x) => Number(x.trips) > 0 || Number(x.money) || Number(x.payout))) {
      const es = entriesOf(r);
      es.forEach((e) => attached.add(e));
      const sumOf = (f) => es.reduce((a, e) => a + (Number(f(e)) || 0), 0);
      const faresBy = {};
      for (const e of es) for (const [p, v] of Object.entries(e.faresBy)) faresBy[p] = (faresBy[p] || 0) + v;
      const commission = sumOf((e) => e.commission);
      /* Every cash trip still waiting for a price is an unknown, not a nought:
         the page's tile reads "not reported" for it, so the cell is empty. */
      const cashN = sumOf((e) => e.cashTrips);
      const cashUnpriced = sumOf((e) => e.unpriced);
      dr.row([h('ID', r.driver_name), r.fleet_id ? fleetName(r.fleet_id) : '', (r.platforms || []).map(plat).join(', '),
        Number(r.trips) || 0, Number(r.completed) || 0, h('REV', Number(r.priced_trips) ? r2(r.revenue) : null),
        ...PL.map((p) => h('REV', faresBy[p] == null ? null : r2(faresBy[p]))),
        h('EARN', r2(r.money)), moneyIs(r), h('EARN', r2(r.payout)),
        cashN, h('CASH', cashN && cashUnpriced === cashN ? null : r2(sumOf((e) => e.cashTaken))), cashUnpriced,
        h('REV', commission ? r2(commission) : null), r.km == null ? null : Number(r.km), Number(r.days) || 0]);
    }
    /* Anything this file holds that no row of the page could take — never
       dropped. Measured zero on production when this was written. */
    const loose = everyone.filter((e) => !attached.has(e) && (e.bookings || e.cashTrips));
    for (const e of loose) {
      dr.row([h('ID', `${nameOf(e)} — not on the Drivers page for these dates`), fleetsOf(e), platsOf(e), e.bookings, e.completed,
        h('REV', e.priced ? r2(e.fares) : null), ...PL.map((p) => h('REV', e.faresBy[p] == null ? null : r2(e.faresBy[p]))),
        null, '', null, e.cashTrips, h('CASH', e.cashTrips && e.unpriced === e.cashTrips ? null : r2(e.cashTaken)), e.unpriced,
        h('REV', e.commission ? r2(e.commission) : null), null, null]);
    }

    /* ── Money by day ──────────────────────────────────────────────────── */
    const md = wb.sheet('Money by day', { widths: [12, 12, 10, 10, 10, 14, 14, 11, 14, 16] });
    md.header(['Day', 'Fleet', 'Platform', 'Bookings', 'Trips Completed', 'Gross Revenue (AED)', 'Cash fares (AED)', 'Cash trips',
      'Not priced yet', 'Platform Commission, Uber (AED)'],
    ['date', 'text', 'text', 'int', 'int', 'money', 'money', 'int', 'int', 'money']);
    const cashDay = new Map();
    for (const t of cashRows) {
      const k = `${t.day}|${t.fleet_id || 'unassigned'}|${t.platform}`;
      if (!cashDay.has(k)) cashDay.set(k, { cash: 0, trips: 0, unpriced: 0 });
      const c = cashDay.get(k);
      c.trips += 1;
      if (t.cash_amount == null) c.unpriced += 1; else c.cash += Number(t.cash_amount);
    }
    for (const d of byDay) {
      const c = cashDay.get(`${d.day}|${d.fleet_id}|${d.platform}`) || { cash: 0, trips: 0, unpriced: 0 };
      md.row([d.day, fleetName(d.fleet_id), plat(d.platform), d.bookings, d.completed,
        h('REV', d.priced ? r2(d.fares) : null), h('CASH', r2(c.cash)), c.trips, c.unpriced,
        h('REV', d.commission ? r2(d.commission) : null)]);
    }

    /* ── Bank payouts ──────────────────────────────────────────────────── */
    const bp = wb.sheet('Bank payouts', { widths: [12, 10, 12, 16, 14, 14, 44, 40] });
    bp.header(['Arrived', 'Platform', 'Fleet', 'Amount (AED)', 'Pays for, from', 'Pays for, to', 'Listed by the platform', 'Read from'],
      ['date', 'text', 'text', 'money', 'date', 'date', 'wrap', 'text']);
    for (const p of payouts) {
      bp.row([p.paid_on, plat(p.platform), fleetName(p.fleet_id), h('PAY', r2(p.amount)),
        p.period_start || (p.platform === 'bolt' ? 'Bolt does not say' : null), p.period_end,
        p.listed_by_provider ? 'yes' : 'not yet — read off Bolt’s balance ledger on the day it left; the list runs days behind',
        p.source || '']);
    }
    if (!payouts.length) bp.text('No transfer arrived in these dates. See “Bank payouts” on the Read me sheet for what each platform publishes.', 'dim');

    /* ── Platform statements ───────────────────────────────────────────── */
    const ps = wb.sheet('Platform statements', { widths: [12, 10, 12, 12, 14, 14, 14, 14, 14, 12, 12, 16, 14] });
    ps.header(['Day', 'Platform', 'Fleet', 'From', 'Opening (AED)', 'Earnings (AED)', 'Refunds & expenses (AED)',
      'Cash collected (AED)', 'Commission (AED)', 'Tips (AED)', 'Taxes (AED)', 'To the bank (AED)', 'Closing (AED)'],
    ['date', 'text', 'text', 'text', 'money', 'money', 'money', 'money', 'money', 'money', 'money', 'money', 'money']);
    for (const s of statements) {
      if (++n % BREATHE_EVERY === 0) await breathe();
      ps.row([s.day, plat(s.platform), fleetName(s.fleet_id),
        s.basis === 'statement' ? 'the platform’s statement' : 'summed from the platform’s dated rows',
        ...['opening_balance', 'earnings', 'refunds_expenses', 'cash_collected', 'commission', 'tips', 'taxes',
          'bank_transferred', 'closing_balance'].map((k) => h(k === 'bank_transferred' ? 'PAY' : 'REV', r2(num(s[k]))))]);
    }
    if (!statements.length) ps.text('No platform published a daily account statement for these dates and filters.', 'dim');
  }

  /* ── Every trip ──────────────────────────────────────────────────────── */
  if (everyTrip) {
    const trips = await q(
      `SELECT ${DUBAI_AT('n.requested_at')} AS at, n.platform, n.fleet_id, n.driver_name, n.driver_ext_id, ${ACCT('n')} AS acct,
              n.plate, n.product, n.payment_type, n.outcome, n.price, n.has_fare, n.distance_km, n.external_id,
              tc.cash_amount, tc.cash_basis
         FROM trip_norm n
         LEFT JOIN trip_cash tc ON tc.platform = n.platform AND tc.external_id = n.external_id
        WHERE ${IN_DAYS('n')} AND n.is_booking AND ${FILTERS('n')}
        ORDER BY n.requested_at, n.external_id`, P);
    const et = wb.sheet('Every trip', { widths: [17, 34, 10, 12, 12, 16, 16, 14, 13, 13, 9, 22] });
    et.header(['When', 'Driver', 'Platform', 'Fleet', 'Car', 'Product', 'Payment', 'Outcome', 'Fare (AED)',
      'Cash fares (AED)', 'Distance (km)', 'Trip id'],
    ['datetime', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'money', 'money', 'num1', 'text']);
    for (const t of trips) {
      if (++n % BREATHE_EVERY === 0) await breathe();
      const e = who.get(keyOf(t.platform, t.acct));
      et.row([t.at, h('ID', e ? nameOf(e) : t.driver_name), plat(t.platform), fleetName(t.fleet_id), h('VEH', t.plate),
        t.product || '', t.payment_type || '', t.outcome || '', h('REV', t.has_fare ? r2(t.price) : null),
        h('CASH', r2(t.cash_amount)), r1(t.distance_km), t.external_id]);
    }
  }

  return { wb, days, totals: tot, sheets: wb.sheets.map((s) => s.name), unpricedBy, basisBy };
}

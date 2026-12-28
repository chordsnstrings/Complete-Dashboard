/* CHARGING — PowerDrive wallets, the links to our people, and sessions.
   ─────────────────────────────────────────────────────────────────────────
   The read side of src/sources/yocharge.js (its header has the whole story:
   the MENA host, the precise link rule, watt-hours). Four reads and one write:

     GET  /api/charging/wallets   every linked person's wallet (CASH)
     GET  /api/charging/review    the review queue — candidates with their
                                  reason — and the customers in our fleet
                                  groups we cannot place (MRG: the people who
                                  decide them can read it without the cash)
     GET  /api/charging/sessions  charging in a window, by car, by driver, by
                                  day and by site — each car's count saying how
                                  it was put on the car
     GET  /api/charging/driver    one person: their wallet(s) and recent sessions
     GET  /api/charging/vehicle   one car: its charging in the window
     GET  /api/charging/car-days  every car's charging, day by day (CCD,
                                  2026-12-14), with that car's bookings the
                                  same day and the charges on no car, by reason
     POST /api/charging/link      confirm or refuse a candidate (a signed-in
                                  holder of identity.decide: the Owner,
                                  Management, an HR officer)

   A CHARGE is a session that delivered energy (kWh > 0). PowerDrive also files
   cancelled and zero-energy sessions; they are counted apart, never as charges.
   A wallet balance is a named driver's money. No link, no balance: a person
   with no wallet linked reads "no charging wallet linked", never AED 0.
   The number on a PowerDrive account never leaves this file whole — the last
   three digits, enough to tell two numbers apart on the review list.

   A DRIVER'S OWN NUMBERS DO, on the two wallet reads (AG-17, 2026-11-23). The
   operator: "give everyone asking about powerdrive wallet access to phone
   number". Whoever is shown a wallet is often shown it to chase it — a
   negative balance, a top-up — and the Cash desk, the role that works these
   balances, holds driver cash but not contact details, so it was handed a
   list of debts with every number withheld. Each wallet row, and the one-
   person read, now carry `phones`: every distinct number the person's
   platform driver records hold (driver_compliance, through the person
   spine's accounts — the numbers the Compliance page shows). `phones` is a
   contact key (class CT, api/access/shape.js DICT); the manifest entries of
   these two routes LIFT CT to the reader's level of CASH, the routes'
   subject, so a reader sees the numbers exactly as clearly as the balance
   beside them and nowhere else (api/access/shape.js liftLevels). Order: the
   number that is also the one on the PowerDrive account first — the number
   the driver registered to charge with — then the most recently reported.
   The PowerDrive number itself is only compared, never sent. */
import { dubaiDay, winDays } from './window.js';
import { get } from '../src/settings.js';
import { uaeMobile } from '../src/smsala.js';
import { recordName } from './access/service.js';

const tail = (p) => (p ? `•••••••${String(p).slice(-3)}` : null);
/* One number however it was written (05…, +9715…, 009715…): two records
   writing one mobile two ways are one number, listed once. A number that is
   not a UAE mobile is compared digit for digit, never rewritten. */
const phoneKey = (p) => uaeMobile(p) || String(p).replace(/\D/g, '');
/* Every distinct number on each person's platform driver records, newest
   report first. Through driver_platform_id → driver_compliance on the whole
   account key, platform AND id: the spine makes its accounts from these very
   rows (src/persons.js ACCOUNTS_SQL), so the pair always matches, and a
   numeric Bolt id equal to someone's FMS id can never hand over that
   person's number (the review of AG-17, 2026-11-23). A detached account is
   no longer theirs. */
async function phonesByPerson(q, personIds) {
  const ids = [...new Set(personIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const out = new Map();
  if (!ids.length) return out;
  const rows = await q(`SELECT a.driver_id::text AS person_id, btrim(c.phone) AS phone
      FROM driver_platform_id a JOIN driver_compliance c ON c.platform = a.platform AND c.driver_ext_id = a.external_id
     WHERE a.driver_id = ANY($1::bigint[]) AND a.detached_at IS NULL AND coalesce(btrim(c.phone), '') <> ''
     ORDER BY a.driver_id, c.updated_at DESC NULLS LAST, c.platform, c.driver_ext_id`, [ids]);
  for (const r of rows) {
    const list = out.get(r.person_id) || [];
    if (!list.some((x) => phoneKey(x) === phoneKey(r.phone))) list.push(r.phone);
    out.set(r.person_id, list);
  }
  return out;
}
/* The number PowerDrive holds for the wallet first, when the records carry
   it: `on` says whether the first number is that one. */
const withPowerDriveFirst = (list = [], ycNorms = []) => {
  const yc = new Set(ycNorms.filter(Boolean));
  const hit = list.filter((p) => yc.has(phoneKey(p)));
  return { phones: [...hit, ...list.filter((p) => !yc.has(phoneKey(p)))], on: hit.length > 0 };
};
const r2 = (v) => (v == null ? null : Math.round(Number(v) * 100) / 100);
/* Only links whose person still exists: a decision stranded by a fold the
   link did not follow is held back for review by the collector, not shown as
   "person 4" (src/charging_links.js has the story). */
export const LINK_SQL = `SELECT DISTINCT ON (c.yc_user_id) c.yc_user_id, c.person_id, c.tier FROM charging_link c
                   WHERE c.tier IN ('confirmed', 'auto') AND EXISTS (SELECT 1 FROM driver d WHERE d.id = c.person_id)
                   ORDER BY c.yc_user_id, (c.tier = 'confirmed') DESC, c.person_id`;
const BASES = ['session_plate', 'only_car', 'nearest_trip'];

/** Who may decide a link: a signed-in person holding identity.decide — the
    cap that decides same-person pairs (the Owner, Management, HR officers).
    Saying a PowerDrive customer IS one of our people is that same decision,
    and the manifest names the same cap, so the gate and this agree. */
export function deciderOf(req) {
  const fm = req.fm;
  if (fm?.kind !== 'user') return { status: 401, error: 'signin', detail: 'Sign in to confirm or refuse a charging wallet — it decides whose money a balance is.' };
  const caps = fm.access?.caps || [];
  /* Finance too (manifest `capAny`, 2026-12-28): a wallet with no driver holds
     the pay run it closes. The gate let Finance through and this second check
     still refused. */
  if (!caps.includes('identity.decide') && !caps.includes('cost.record')) {
    return { status: 403, error: 'not_allowed', detail: 'Only the Owner, Management, the Finance manager and HR officers decide whose a charging wallet is.' };
  }
  return { by: recordName(fm.user) || String(fm.user?.id ?? 'user') };
}

/* WHEN PowerDrive WAS LAST READ — successfully. The first build took the
   latest run of any outcome, so after a revoked key the pages said "last
   read <the time of the failure>" above balances frozen since the last good
   read, with no warning (the review, 2026-11-03). Now synced_at is the last
   good (or partial) run, and `failed` carries the latest run's failure when
   it is newer — every page that shows a figure says it. */
async function syncState(q) {
  const [r] = await q(`SELECT max(finished_at) FILTER (WHERE status IN ('ok', 'partial')) AS at,
                              (array_agg(status ORDER BY finished_at DESC))[1] AS status,
                              (array_agg(error ORDER BY finished_at DESC))[1] AS error,
                              max(finished_at) AS last_at
                         FROM collection_run WHERE source = 'yocharge'`);
  const [u] = await q(`SELECT count(*)::int AS customers, max(fetched_at) AS fetched FROM charging_user`);
  /* How many the last read SAW: strangers are not kept as rows
     (src/sources/yocharge.js pruneStrangers), only counted. */
  const [seen] = await q(`SELECT value FROM source_state WHERE source = 'yocharge' AND fleet_id = '-' AND key = 'customers_read'`);
  const read = Number(seen?.value);
  const failed = r?.status === 'error' || r?.status === 'partial'
    ? { at: r.last_at, status: r.status, error: r.error || (r.status === 'error' ? 'the run failed' : 'part of the run failed') } : null;
  return { synced_at: r?.at || null, status: r?.status || null, error: r?.status === 'error' ? (r.error || null) : null, failed,
    customers: u?.customers || 0, customers_read: Number.isFinite(read) && read > 0 ? read : null, wallets_at: u?.fetched || null };
}
/* PowerDrive's names for our fleets, read where they are kept: the API
   process never loads settings outside the settings routes, so get() alone
   could answer with a value from before a save (the review, 2026-11-03). */
async function fleetGroupsOf(q) {
  const [s] = await q(`SELECT value FROM app_setting WHERE key = 'YOCHARGE_FLEET_GROUPS'`).catch(() => []);
  /* A saved value is used as saved, an empty one included, as the collector
     uses it; the default only when nothing is saved. */
  const raw = s ? String(s.value ?? '') : String(get('YOCHARGE_FLEET_GROUPS', 'ecofleet,egari,ecofleet investor fleet'));
  return raw.split(',').map((x) => x.trim()).filter(Boolean).join(',');
}
const whyOf = (s) => (s.customers ? null
  : s.status === 'error' ? `PowerDrive has not been read: ${s.error || 'the last run failed'}.`
    : 'PowerDrive has not been read yet — the charging collector runs every six hours once its key and client id are set (Settings → Charging).');

/* The page's own range, read the way every other route reads it (winDays:
   from/to, a named period, days). Nothing sent means winDays' open sentinels,
   2000-01-01 to 2100-01-01 — read here as the last thirty days to today, and an
   end past today as today, so the label a page prints is a range a person
   would recognise. */
function windowOf(req, days = 30) {
  const today = dubaiDay(new Date());
  let [from, to] = winDays(req);
  if (to > today) to = today;
  if (from === '2000-01-01') from = new Date(Date.parse(`${to}T12:00:00Z`) - (days - 1) * 864e5).toISOString().slice(0, 10);
  if (from > to) from = to;   // a window wholly after today is today, never a backwards label
  return { from, to };
}
const SPAN = `cs.started_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
          AND cs.started_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`;

/** How many wait in the queue, for the wallets' tile. */
async function reviewCounts(q) {
  const groups = await fleetGroupsOf(q);
  const [r] = await q(`SELECT
      (SELECT count(*) FROM charging_link c WHERE c.tier IN ('candidate', 'held')
          AND EXISTS (SELECT 1 FROM driver d WHERE d.id = c.person_id)
          AND NOT EXISTS (SELECT 1 FROM charging_link x WHERE x.yc_user_id = c.yc_user_id AND x.tier IN ('confirmed', 'auto')
                            AND EXISTS (SELECT 1 FROM driver dd WHERE dd.id = x.person_id)))::int AS review,
      (SELECT count(*) FROM charging_user u
        WHERE (lower(u.fleet_group) = ANY(string_to_array(lower($1), ','))
               OR EXISTS (SELECT 1 FROM charging_link s WHERE s.yc_user_id = u.yc_user_id
                            AND NOT EXISTS (SELECT 1 FROM driver d WHERE d.id = s.person_id)))
          AND NOT EXISTS (SELECT 1 FROM charging_link c WHERE c.yc_user_id = u.yc_user_id AND c.tier <> 'refused'
                            AND EXISTS (SELECT 1 FROM driver d WHERE d.id = c.person_id)))::int AS unplaced`, [groups]);
  return r || { review: 0, unplaced: 0 };
}

export function chargingRoutes(app, { q, wrap }) {
  app.get('/api/charging/wallets', wrap(async (_req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const s = await syncState(q);
    const [rows, reviewN, groupsRow] = await Promise.all([
      q(`WITH link AS (${LINK_SQL})
         SELECT l.person_id::text AS person_id, l.tier, u.yc_user_id, d.full_name AS name, u.balance, u.hold_amount, u.phone_norm,
                u.using_fleet_wallet, u.fleet_limit, u.fleet_limit_available, u.fleet_group, u.last_session_at,
                (SELECT count(*) FROM charging_session cs WHERE cs.yc_user_id = u.yc_user_id AND cs.kwh > 0
                   AND cs.started_at > now() - interval '30 days')::int AS charges_30d
           FROM link l JOIN charging_user u ON u.yc_user_id = l.yc_user_id
           LEFT JOIN driver d ON d.id = l.person_id
          ORDER BY d.full_name NULLS LAST, u.yc_user_id`),
      reviewCounts(q),
      q(`SELECT count(DISTINCT lower(fleet_group))::int AS n FROM charging_user WHERE fleet_group IS NOT NULL`),
    ]);
    const phonesOf = await phonesByPerson(q, rows.map((r) => r.person_id));
    const out = rows.map((r) => {
      const ph = withPowerDriveFirst(phonesOf.get(r.person_id), [r.phone_norm]);
      return {
        person_id: r.person_id, name: r.name || null, tier: r.tier, yc_user_id: r.yc_user_id,
        balance: r2(r.balance), hold_amount: r2(r.hold_amount), using_fleet_wallet: !!r.using_fleet_wallet,
        fleet_limit: r2(r.fleet_limit), fleet_limit_available: r2(r.fleet_limit_available), fleet_group: r.fleet_group || null,
        last_session_at: r.last_session_at, charges_30d: r.charges_30d,
        /* [] is "none on their records", said as such — never a made-up number. */
        phones: ph.phones, phone_on_powerdrive: ph.on,
      };
    });
    const people = new Set(out.map((r) => r.person_id));
    /* A customer with no PERSONAL wallet has no balance — null, never 0 —
       and the total says how many it could not count (the review). */
    const known = out.filter((r) => r.balance != null);
    return res.json({
      ...s, why: whyOf(s), currency: 'AED',
      totals: {
        linked_people: people.size, linked_wallets: out.length,
        balance: known.length ? r2(known.reduce((a, r) => a + r.balance, 0)) : null, balance_unknown: out.length - known.length,
        nonzero: known.filter((r) => r.balance).length, negative: known.filter((r) => r.balance < 0).length,
        on_fleet_wallet: out.filter((r) => r.using_fleet_wallet).length,
        auto: out.filter((r) => r.tier === 'auto').length, confirmed: out.filter((r) => r.tier === 'confirmed').length,
        review: reviewN.review, unplaced: reviewN.unplaced, fleet_groups_seen: groupsRow[0]?.n || 0,
      },
      rows: out,
    });
  }));

  /* THE QUEUE, on its own (the review, 2026-11-03): it lived inside
     /api/charging/wallets, whose subject is CASH, so an HR officer — who
     holds identity.decide, the cap that decides these — was refused the page
     that holds the buttons. Its subject is MRG, the same-person decisions. */
  app.get('/api/charging/review', wrap(async (_req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const s = await syncState(q);
    const groups = await fleetGroupsOf(q);
    const [review, unplaced] = await Promise.all([
      q(`SELECT c.yc_user_id, c.person_id::text AS person_id, c.tier, c.reason, u.name AS yc_name, u.phone_norm, u.fleet_group,
                d.full_name AS our_name
           FROM charging_link c JOIN charging_user u ON u.yc_user_id = c.yc_user_id
           JOIN driver d ON d.id = c.person_id
          WHERE c.tier IN ('candidate', 'held')
            AND NOT EXISTS (SELECT 1 FROM charging_link x WHERE x.yc_user_id = c.yc_user_id AND x.tier IN ('confirmed', 'auto')
                              AND EXISTS (SELECT 1 FROM driver dd WHERE dd.id = x.person_id))
          ORDER BY (c.tier = 'held') DESC, u.name, c.person_id`),
      /* Unplaced: in our fleet groups, or carrying a decision about a person
         record that no longer exists (the second review: such a customer was
         in no list at all), and with no live link a person could act on. */
      q(`SELECT u.yc_user_id, u.name, u.phone_norm, u.fleet_group,
                EXISTS (SELECT 1 FROM charging_link s WHERE s.yc_user_id = u.yc_user_id
                          AND NOT EXISTS (SELECT 1 FROM driver d WHERE d.id = s.person_id)) AS stranded
           FROM charging_user u
          WHERE (lower(u.fleet_group) = ANY(string_to_array(lower($1), ','))
                 OR EXISTS (SELECT 1 FROM charging_link s WHERE s.yc_user_id = u.yc_user_id
                              AND NOT EXISTS (SELECT 1 FROM driver d WHERE d.id = s.person_id)))
            AND NOT EXISTS (SELECT 1 FROM charging_link c WHERE c.yc_user_id = u.yc_user_id AND c.tier <> 'refused'
                              AND EXISTS (SELECT 1 FROM driver d WHERE d.id = c.person_id))
          ORDER BY u.fleet_group, u.name`, [groups]),
    ]);
    return res.json({ ...s, why: whyOf(s),
      review: review.map((r) => ({ yc_user_id: r.yc_user_id, person_id: r.person_id, tier: r.tier, reason: r.reason,
        yc_name: r.yc_name || null, yc_phone: tail(r.phone_norm), yc_fleet_group: r.fleet_group || null, our_name: r.our_name || null })),
      unplaced: unplaced.map((r) => ({ yc_user_id: r.yc_user_id, yc_name: r.name || null, yc_phone: tail(r.phone_norm),
        yc_fleet_group: r.fleet_group || null, stranded: !!r.stranded })),
    });
  }));

  app.post('/api/charging/link', wrap(async (req, res) => {
    const who = deciderOf(req);
    if (who.error) return res.status(who.status).json({ error: who.error, detail: who.detail });
    const b = req.body || {};
    const yc = String(b.yc_user_id || '');
    const person = Number(b.person_id);
    const decision = b.decision === 'confirm' ? 'confirmed' : b.decision === 'refuse' ? 'refused' : null;
    if (!yc || !Number.isInteger(person) || person <= 0 || !decision) {
      return res.status(400).json({ error: 'bad_request', detail: 'Send yc_user_id, person_id and decision: confirm or refuse.' });
    }
    const [u] = await q('SELECT 1 FROM charging_user WHERE yc_user_id = $1', [yc]);
    const [d] = await q('SELECT 1 FROM driver WHERE id = $1', [person]);
    if (!u || !d) return res.status(404).json({ error: 'not_found', detail: !u ? 'No PowerDrive customer has that id.' : 'No person has that id.' });
    if (decision === 'confirmed') {
      /* One customer is one person. Already confirmed as somebody else: say
         so, and change nothing — the earlier decision is refused first, by a
         person, not overwritten here (the review, 2026-11-03). */
      const [other] = await q(`SELECT c.person_id::text AS p FROM charging_link c
                                WHERE c.yc_user_id = $1 AND c.person_id <> $2 AND c.tier = 'confirmed'
                                  AND EXISTS (SELECT 1 FROM driver d WHERE d.id = c.person_id)`, [yc, person]);
      if (other) {
        return res.status(409).json({ error: 'already_confirmed', person_id: other.p,
          detail: 'This PowerDrive customer is already confirmed as another of our people. Refuse that link first.' });
      }
      /* Confirming retires every other suggestion for that customer — it is
         not two people's wallet. */
      await q(`DELETE FROM charging_link WHERE yc_user_id = $1 AND person_id <> $2 AND tier IN ('auto', 'candidate', 'held')`, [yc, person]);
      /* …and any decision about it that names a person record that no longer
         exists: this confirmation replaces it (the second review: it
         answered 409 for a dead person, and refusing that answered 404). */
      await q(`DELETE FROM charging_link c WHERE c.yc_user_id = $1 AND NOT EXISTS (SELECT 1 FROM driver d WHERE d.id = c.person_id)`, [yc]);
    }
    try {
      await q(`INSERT INTO charging_link (yc_user_id, person_id, tier, reason, decided_by, decided_at)
               VALUES ($1, $2, $3, $4, $5, now())
               ON CONFLICT (yc_user_id, person_id) DO UPDATE SET tier = EXCLUDED.tier, reason = EXCLUDED.reason,
                 decided_by = EXCLUDED.decided_by, decided_at = now()`,
      [yc, person, decision, decision === 'confirmed' ? 'confirmed by a person' : 'refused by a person', who.by]);
    } catch (e) {
      /* Two confirmations of one customer sent at once: the second meets the
         one-confirmation index (sql/schema_v114.sql) — the same answer. */
      if (e.code === '23505') {
        return res.status(409).json({ error: 'already_confirmed',
          detail: 'This PowerDrive customer was just confirmed as another of our people. Refuse that link first.' });
      }
      throw e;
    }
    /* Its charges are put on cars again on the next run, against the person
       it now belongs to (or none). */
    await q(`UPDATE charging_session SET plate = NULL, plate_basis = NULL WHERE yc_user_id = $1`, [yc]);
    return res.json({ ok: true, yc_user_id: yc, person_id: String(person), tier: decision });
  }));

  app.get('/api/charging/sessions', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const { from, to } = windowOf(req);
    const s = await syncState(q);
    const P = [from, to];
    const [tot, cars, drivers, days, sites] = await Promise.all([
      q(`SELECT count(*)::int AS sessions, count(*) FILTER (WHERE cs.kwh > 0)::int AS charges,
                count(*) FILTER (WHERE cs.kwh IS NOT NULL AND cs.kwh <= 0)::int AS no_energy,
                count(*) FILTER (WHERE cs.kwh IS NULL)::int AS energy_unknown,
                coalesce(round(sum(cs.kwh) FILTER (WHERE cs.kwh > 0), 1), 0)::float AS kwh,
                round(sum(cs.cost_incl_vat) FILTER (WHERE cs.kwh > 0), 2)::float AS cost,
                count(*) FILTER (WHERE cs.kwh > 0 AND cs.cost_incl_vat IS NULL)::int AS cost_unknown,
                count(*) FILTER (WHERE cs.kwh > 0 AND cs.plate IS NOT NULL)::int AS on_a_car,
                count(*) FILTER (WHERE cs.kwh > 0 AND cs.plate_basis = 'session_plate')::int AS session_plate,
                count(*) FILTER (WHERE cs.kwh > 0 AND cs.plate_basis = 'only_car')::int AS only_car,
                count(*) FILTER (WHERE cs.kwh > 0 AND cs.plate_basis = 'nearest_trip')::int AS nearest_trip,
                count(*) FILTER (WHERE cs.kwh > 0 AND cs.plate_basis = 'no_trip')::int AS no_trip,
                count(*) FILTER (WHERE cs.kwh > 0 AND cs.plate_basis = 'no_link')::int AS no_link,
                count(*) FILTER (WHERE cs.kwh > 0 AND cs.plate_basis IS NULL)::int AS not_yet
           FROM charging_session cs WHERE ${SPAN}`, P),
      q(`SELECT cs.plate, count(*)::int AS charges, round(sum(cs.kwh), 1)::float AS kwh,
                round(sum(cs.cost_incl_vat), 2)::float AS cost, round(sum(coalesce(cs.charging_s, cs.duration_s, 0)) / 60.0)::int AS minutes,
                max(cs.started_at) AS last_at, count(DISTINCT cs.yc_user_id)::int AS drivers,
                count(*) FILTER (WHERE cs.plate_basis = 'session_plate')::int AS session_plate,
                count(*) FILTER (WHERE cs.plate_basis = 'only_car')::int AS only_car,
                count(*) FILTER (WHERE cs.plate_basis = 'nearest_trip')::int AS nearest_trip
           FROM charging_session cs WHERE ${SPAN} AND cs.kwh > 0 AND cs.plate IS NOT NULL
          GROUP BY 1 ORDER BY 2 DESC, 1`, P),
      q(`WITH link AS (${LINK_SQL})
         SELECT l.person_id::text AS person_id, d.full_name AS name, count(*)::int AS charges,
                round(sum(cs.kwh), 1)::float AS kwh, round(sum(cs.cost_incl_vat), 2)::float AS cost,
                max(cs.started_at) AS last_at, count(DISTINCT cs.plate)::int AS cars
           FROM charging_session cs JOIN link l ON l.yc_user_id = cs.yc_user_id LEFT JOIN driver d ON d.id = l.person_id
          WHERE ${SPAN} AND cs.kwh > 0
          GROUP BY 1, 2 ORDER BY 3 DESC, 2`, P),
      q(`SELECT to_char((cs.started_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day, count(*)::int AS charges,
                round(sum(cs.kwh), 1)::float AS kwh, round(sum(cs.cost_incl_vat), 2)::float AS cost
           FROM charging_session cs WHERE ${SPAN} AND cs.kwh > 0 GROUP BY 1 ORDER BY 1`, P),
      /* The twelve busiest sites, and how many there were. */
      q(`SELECT coalesce(cs.property_name, '(site not named)') AS site, count(*)::int AS charges, round(sum(cs.kwh), 1)::float AS kwh,
                count(*) OVER ()::int AS sites_total
           FROM charging_session cs WHERE ${SPAN} AND cs.kwh > 0 GROUP BY 1 ORDER BY 2 DESC LIMIT 12`, P),
    ]);
    const t = tot[0] || {};
    return res.json({ from, to, ...s, why: whyOf(s), currency: 'AED',
      /* no_energy: PowerDrive said none; energy_unknown: it said nothing (the
         second review — one was being counted as the other). */
      totals: { sessions: t.sessions || 0, charges: t.charges || 0, no_energy: t.no_energy || 0, energy_unknown: t.energy_unknown || 0,
        /* null when no charge carried an amount; cost_unknown says how many
           charges the total could not include (never a silent 0). */
        kwh: t.kwh || 0, cost: t.cost ?? null, cost_unknown: t.cost_unknown || 0, on_a_car: t.on_a_car || 0,
        basis: Object.fromEntries([...BASES, 'no_trip', 'no_link', 'not_yet'].map((k) => [k, t[k] || 0])) },
      vehicles: cars.map((c) => ({ ...c, basis: Object.fromEntries(BASES.map((k) => [k, c[k]])) })).map(({ session_plate: _a, only_car: _b, nearest_trip: _c, ...c }) => c),
      drivers, days, sites: sites.map(({ sites_total: _t, ...x }) => x), sites_total: sites[0]?.sites_total || 0 });
  }));

  app.get('/api/charging/driver', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const person = Number(req.query.person);
    if (!Number.isInteger(person) || person <= 0) return res.status(400).json({ error: 'person required' });
    const s = await syncState(q);
    const wallets = await q(`WITH link AS (${LINK_SQL})
      SELECT u.yc_user_id, l.tier, u.balance, u.hold_amount, u.using_fleet_wallet, u.fleet_limit_available, u.fleet_group, u.last_session_at,
             u.phone_norm
        FROM link l JOIN charging_user u ON u.yc_user_id = l.yc_user_id WHERE l.person_id = $1`, [person]);
    /* The numbers go with the wallet: none is linked, none is sent. */
    const ph = wallets.length ? withPowerDriveFirst((await phonesByPerson(q, [person])).get(String(person)), wallets.map((w) => w.phone_norm))
      : null;
    const [bf] = await q(`SELECT value FROM source_state WHERE source = 'yocharge' AND fleet_id = '-' AND key = 'backfilled'`);
    let backfilled = new Set();
    try { backfilled = new Set(JSON.parse(bf?.value || '[]')); } catch { /* not read yet */ }
    const recent = wallets.length ? await q(`SELECT cs.started_at, cs.kwh::float AS kwh, cs.cost_incl_vat::float AS cost, cs.plate, cs.plate_basis,
             cs.property_name AS site, round(coalesce(cs.charging_s, cs.duration_s, 0) / 60.0)::int AS minutes
        FROM charging_session cs WHERE cs.yc_user_id = ANY($1::text[]) AND cs.kwh > 0
       ORDER BY cs.started_at DESC LIMIT 20`, [wallets.map((w) => w.yc_user_id)]) : [];
    const [c30] = wallets.length ? await q(`SELECT count(*) FILTER (WHERE started_at > now() - interval '30 days')::int AS charges,
             coalesce(round(sum(kwh) FILTER (WHERE started_at > now() - interval '30 days'), 1), 0)::float AS kwh,
             round(sum(cost_incl_vat) FILTER (WHERE started_at > now() - interval '30 days'), 2)::float AS cost,
             count(*) FILTER (WHERE started_at > now() - interval '30 days' AND cost_incl_vat IS NULL)::int AS cost_unknown,
             count(*)::int AS ever
        FROM charging_session WHERE yc_user_id = ANY($1::text[]) AND kwh > 0`,
    [wallets.map((w) => w.yc_user_id)]) : [null];
    /* The same charges over the page's own dates (2026-12-28): the driver's
       page puts them beside the Net Revenue of those dates, and thirty days
       beside a week is no comparison. */
    const [from, till] = winDays(req); const now = dubaiDay(new Date()); const to = till > now ? now : till;
    const [win] = wallets.length ? await q(`SELECT count(*)::int AS charges, coalesce(round(sum(cs.kwh), 1), 0)::float AS kwh,
             round(sum(cs.cost_incl_vat), 2)::float AS cost, count(*) FILTER (WHERE cs.cost_incl_vat IS NULL)::int AS cost_unknown
        FROM charging_session cs WHERE ${SPAN} AND cs.kwh > 0 AND cs.yc_user_id = ANY($3::text[])`, [from, to, wallets.map((w) => w.yc_user_id)]) : [null];
    return res.json({ person_id: String(person), ...s, currency: 'AED',
      why: wallets.length ? null : (whyOf(s) || 'No PowerDrive charging wallet is linked to this driver.'),
      wallets: wallets.map((w) => ({ yc_user_id: w.yc_user_id, tier: w.tier, balance: r2(w.balance), hold_amount: r2(w.hold_amount),
        using_fleet_wallet: !!w.using_fleet_wallet, fleet_limit_available: r2(w.fleet_limit_available), fleet_group: w.fleet_group || null,
        last_session_at: w.last_session_at })),
      /* `recent` is the latest 20: charges_total says how many there are, so
         a cut list is never read as the whole record. */
      last_30_days: c30 ? { charges: c30.charges, kwh: c30.kwh, cost: c30.cost ?? null, cost_unknown: c30.cost_unknown } : null,
      in_dates: win ? { from, to, charges: win.charges, kwh: win.kwh, cost: win.cost ?? (win.charges ? null : 0), cost_unknown: win.cost_unknown } : null,
      /* Whether each wallet's whole history has been read yet: until it has,
         a count is "so far", not "all" (backfill, 150 customers a run). */
      history_read: wallets.length ? wallets.every((w) => backfilled.has(w.yc_user_id)) : null,
      charges_total: c30 ? c30.ever : 0, recent,
      phones: ph ? ph.phones : null, phone_on_powerdrive: ph ? ph.on : null });
  }));

  app.get('/api/charging/vehicle', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const plate = String(req.query.plate || '').toUpperCase().replace(/[\s-]+/g, '');
    if (!plate) return res.status(400).json({ error: 'plate required' });
    const { from, to } = windowOf(req);
    const s = await syncState(q);
    const P = [from, to, plate];
    const [t] = await q(`SELECT count(*)::int AS charges, coalesce(round(sum(cs.kwh), 1), 0)::float AS kwh,
             round(sum(cs.cost_incl_vat), 2)::float AS cost, count(*) FILTER (WHERE cs.cost_incl_vat IS NULL)::int AS cost_unknown,
             max(cs.started_at) AS last_at,
             count(*) FILTER (WHERE cs.plate_basis = 'session_plate')::int AS session_plate,
             count(*) FILTER (WHERE cs.plate_basis = 'only_car')::int AS only_car,
             count(*) FILTER (WHERE cs.plate_basis = 'nearest_trip')::int AS nearest_trip
        FROM charging_session cs WHERE ${SPAN} AND cs.kwh > 0 AND cs.plate = $3`, P);
    const recent = await q(`WITH link AS (${LINK_SQL})
      SELECT cs.started_at, cs.kwh::float AS kwh, cs.cost_incl_vat::float AS cost, cs.plate_basis, cs.property_name AS site,
             d.full_name AS driver, l.person_id::text AS person_id
        FROM charging_session cs LEFT JOIN link l ON l.yc_user_id = cs.yc_user_id LEFT JOIN driver d ON d.id = l.person_id
       WHERE ${SPAN} AND cs.kwh > 0 AND cs.plate = $3 ORDER BY cs.started_at DESC LIMIT 15`, P);
    return res.json({ plate, from, to, ...s, why: whyOf(s), currency: 'AED',
      charges: t.charges, kwh: t.kwh, cost: t.cost ?? null, cost_unknown: t.cost_unknown, last_at: t.last_at,
      basis: { session_plate: t.session_plate, only_car: t.only_car, nearest_trip: t.nearest_trip }, recent });
  }));

  /* EVERY CAR'S CHARGING, DAY BY DAY (CCD).
     ─────────────────────────────────────────────────────────────────────
     The operator, 2026-12-14: "let's start tracking charging sessions per
     car per day from now on". The sessions were already being read — every
     watched customer's, since 2026-11-03, histories backfilled, the day's
     sessions every three hours (the six-hourly full read and the wallet
     refresh between) — and each was already put on a car with its basis.
     What no page could answer was the per-car-per-day question: /sessions
     sums a car over the whole window, /vehicle lists one car's latest
     fifteen. This is that grain, computed from charging_session on every
     read and stored nowhere else, ON PURPOSE: a charge is put on a car by
     a link a person can confirm or refuse weeks later (attributeSessions
     redoes every charge whose link moved), so a stored per-day copy would
     keep yesterday's wrong car after the link was put right. The record IS
     the sessions table; this is a view of it at one grain.

     What it answers, per car per Dubai day (the day the charge STARTED):
       charges (kWh > 0 — a cancelled or zero-energy session is counted
       apart, as everywhere on these routes), energy, paid (null when no
       charge that day states an amount, cost_unknown otherwise), minutes,
       first and last start, the sites, who charged it, how each charge was
       put on the car — and the car's own BOOKINGS that day (trip_norm,
       is_booking, the same Dubai-day filter as /api/kpis), so "worked and
       charged", "worked and no PowerDrive charge" and "charged on a day it
       took no booking" (a 00:30 charge after an evening shift is put on the
       evening's car by the ±12-hour rule) can each be told apart.

     And what it cannot: a charge on another network, or by a customer
     linked to none of our people, is on no car — off_car says how many per
     day and why (no_link / no_trip / not yet worked out), never folded into
     a car's zero. A car with bookings and no charge is worked_only, not
     "charged nothing": the page says the charge may be elsewhere.

     THE BATTERY AT PLUG-IN, measured on production 2026-12-14: soc_start is
     EXACTLY 0 on 1,161 charges from 2026-11-01 (26%), against 10–28 at each
     of 1% … 11% — a spike no fleet of cars arriving at a charger produces.
     It is the value seven Le Méridien and Local Self Storage chargers send
     when they did not read the car (PD-NSDC120 alone: 249 of 957), while
     Extra Space's PD-NSDC114 sent it once in 672. So 0 is NOT REPORTED here,
     never "arrived empty": soc_min and soc_low read NULLIF(soc_start, 0) and
     soc_known says how many charges carried a reading. (soc_end is never
     filled by PowerDrive: 0 of 1,234 December charges.) The stored value is
     left as PowerDrive sent it.

     THE WINDOW is the page's (windowOf, nothing sent = the last 30 days),
     at most CAR_DAYS_MAX days ending on its last day — a longer one is cut
     and `capped` says to what, so a label never claims days it did not
     read. ?plate= narrows it to one car (the vehicle page); then off_car is
     null — a charge on no car cannot be said to be this one's. */
  app.get('/api/charging/car-days', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const plate = req.query.plate == null ? null : (String(req.query.plate).toUpperCase().replace(/[\s-]+/g, '') || null);
    const asked = windowOf(req);
    let { from } = asked;
    const { to } = asked;
    const span = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5) + 1;
    const capped = span > CAR_DAYS_MAX
      ? { asked_from: from, max_days: CAR_DAYS_MAX } : null;
    if (capped) from = new Date(Date.parse(`${to}T00:00:00Z`) - (CAR_DAYS_MAX - 1) * 864e5).toISOString().slice(0, 10);
    const s = await syncState(q);
    const P = [from, to, plate];
    const [rows, worked, off, tries, fleets, seen, sums] = await Promise.all([
      q(`WITH link AS (${LINK_SQL})
         SELECT to_char((cs.started_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day, cs.plate,
                count(*)::int AS charges, round(sum(cs.kwh), 1)::float AS kwh,
                round(sum(cs.cost_incl_vat), 2)::float AS cost,
                count(*) FILTER (WHERE cs.cost_incl_vat IS NULL)::int AS cost_unknown,
                round(sum(coalesce(cs.charging_s, cs.duration_s, 0)) / 60.0)::int AS minutes,
                min(cs.started_at) AS first_at, max(cs.started_at) AS last_at,
                min(${SOC})::float AS soc_min, count(${SOC})::int AS soc_known,
                count(*) FILTER (WHERE ${SOC} < 20)::int AS soc_low,
                array_agg(DISTINCT coalesce(cs.property_name, '(site not named)')) AS sites,
                array_remove(array_agg(DISTINCT d.full_name), NULL) AS drivers,
                /* …and openable: each name with the person it is (the link). */
                coalesce(jsonb_agg(DISTINCT jsonb_build_object('name', d.full_name, 'person_id', l.person_id::text))
                         FILTER (WHERE d.id IS NOT NULL), '[]'::jsonb) AS driver_refs,
                count(*) FILTER (WHERE d.id IS NULL)::int AS unnamed,
                count(*) FILTER (WHERE cs.plate_basis = 'session_plate')::int AS session_plate,
                count(*) FILTER (WHERE cs.plate_basis = 'only_car')::int AS only_car,
                count(*) FILTER (WHERE cs.plate_basis = 'nearest_trip')::int AS nearest_trip
           FROM charging_session cs LEFT JOIN link l ON l.yc_user_id = cs.yc_user_id LEFT JOIN driver d ON d.id = l.person_id
          WHERE ${SPAN} AND cs.kwh > 0 AND cs.plate IS NOT NULL AND ($3::text IS NULL OR cs.plate = $3)
          GROUP BY 1, 2 ORDER BY 1, 2`, P),
      /* The car's bookings that day — the /api/kpis filter (api/server.js
         W(): local_day plus the requested_at range its indexes range over),
         bookings only, a plate named. */
      q(`SELECT btrim(n.plate) AS plate, to_char(n.local_day, 'YYYY-MM-DD') AS day, count(*)::int AS trips,
                round(sum(n.distance_km) FILTER (WHERE n.has_distance)::numeric, 0)::int AS km,
                /* Who took the bookings, each with the account id that opens
                   them (test/interlinking: no name without an id). */
                coalesce(jsonb_agg(DISTINCT jsonb_build_object('name', btrim(n.driver_name), 'id', n.driver_ext_id))
                         FILTER (WHERE coalesce(btrim(n.driver_name), '') <> ''), '[]'::jsonb) AS driver_refs
           FROM trip_norm n
          WHERE n.local_day BETWEEN $1::date AND $2::date
            AND n.requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
            AND n.requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
            AND n.is_booking AND coalesce(btrim(n.plate), '') <> '' AND ($3::text IS NULL OR btrim(n.plate) = $3)
          GROUP BY 1, 2`, P),
      plate ? Promise.resolve(null) : q(`SELECT to_char((cs.started_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day,
                count(*)::int AS charges, round(sum(cs.kwh), 1)::float AS kwh,
                count(*) FILTER (WHERE cs.plate_basis = 'no_link')::int AS no_link,
                count(*) FILTER (WHERE cs.plate_basis = 'no_trip')::int AS no_trip,
                count(*) FILTER (WHERE cs.plate_basis IS NULL)::int AS not_yet
           FROM charging_session cs WHERE ${SPAN} AND cs.kwh > 0 AND cs.plate IS NULL GROUP BY 1 ORDER BY 1`, [from, to]),
      q(`SELECT count(*)::int AS n FROM charging_session cs
          WHERE ${SPAN} AND cs.kwh IS NOT NULL AND cs.kwh <= 0 AND ($3::text IS NULL OR cs.plate = $3)`, P),
      q(`SELECT plate, fleet_id FROM vehicle`),
      q(`SELECT max(started_at) AS at FROM charging_session`),
      /* The window's and each car's energy and amount, summed ONCE in SQL as
         /sessions sums them — adding the per-day figures, each already
         rounded, could miss /sessions' total by a fraction (the review of
         2026-12-14). */
      q(`SELECT cs.plate, round(sum(cs.kwh), 1)::float AS kwh, round(sum(cs.cost_incl_vat), 2)::float AS cost
           FROM charging_session cs
          WHERE ${SPAN} AND cs.kwh > 0 AND cs.plate IS NOT NULL AND ($3::text IS NULL OR cs.plate = $3)
          GROUP BY ROLLUP (cs.plate)`, P),
    ]);
    const sumOf = new Map(sums.map((x) => [x.plate ?? '\u0000all', x]));
    const fleetOf = new Map(fleets.map((v) => [v.plate, v.fleet_id || null]));
    const wk = new Map(worked.map((w) => [`${w.plate}|${w.day}`, w]));
    const charged = new Set();
    const out = rows.map((r) => {
      const k = `${r.plate}|${r.day}`;
      charged.add(k);
      const w = wk.get(k);
      return { day: r.day, plate: r.plate, fleet_id: fleetOf.get(r.plate) ?? null,
        charges: r.charges, kwh: r.kwh, cost: r.cost ?? null, cost_unknown: r.cost_unknown, minutes: r.minutes,
        first_at: r.first_at, last_at: r.last_at,
        soc_min: r.soc_min ?? null, soc_known: r.soc_known, soc_low: r.soc_low,
        sites: r.sites || [], drivers: r.drivers || [], driver_refs: byName(r.driver_refs), unnamed: r.unnamed,
        basis: { session_plate: r.session_plate, only_car: r.only_car, nearest_trip: r.nearest_trip },
        trips: w ? w.trips : 0, km: w ? (w.km ?? null) : null };
    });
    const workedOnly = worked.filter((w) => !charged.has(`${w.plate}|${w.day}`))
      .map((w) => ({ day: w.day, plate: w.plate, fleet_id: fleetOf.get(w.plate) ?? null, trips: w.trips, km: w.km ?? null,
        drivers: namesOf(w.driver_refs), driver_refs: byName(w.driver_refs) }))
      .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.plate < b.plate ? -1 : a.plate > b.plate ? 1 : 0));
    /* One line per car that charged or worked in the window. */
    const cars = new Map();
    const car = (p) => {
      if (!cars.has(p)) {
        cars.set(p, { plate: p, fleet_id: fleetOf.get(p) ?? null, charges: 0, kwh: 0, cost: null, cost_unknown: 0, minutes: 0,
          days_charged: 0, days_worked: 0, days_worked_charged: 0, trips: 0, soc_low: 0, last_at: null, people: new Set() });
      }
      return cars.get(p);
    };
    for (const r of out) {
      const c = car(r.plate);
      c.charges += r.charges; c.kwh += r.kwh; c.minutes += r.minutes; c.cost_unknown += r.cost_unknown; c.soc_low += r.soc_low;
      for (const x of r.drivers) c.people.add(x);
      for (const x of namesOf(wk.get(`${r.plate}|${r.day}`)?.driver_refs)) c.people.add(x);
      if (r.cost != null) c.cost = (c.cost || 0) + r.cost;
      c.days_charged += 1;
      if (r.trips) { c.days_worked += 1; c.days_worked_charged += 1; c.trips += r.trips; }
      if (!c.last_at || new Date(r.last_at) > new Date(c.last_at)) c.last_at = r.last_at;
    }
    for (const w of workedOnly) { const c = car(w.plate); c.days_worked += 1; c.trips += w.trips; for (const x of w.drivers) c.people.add(x); }
    /* Every list that names a car names who had it (test/completeness): a
       car's line carries everyone who charged it or took its bookings in the
       window; a worked day, who took that day's bookings. */
    const carList = [...cars.values()].map(({ people, ...c }) => ({ ...c, kwh: sumOf.get(c.plate)?.kwh ?? 0,
      cost: c.charges ? (sumOf.get(c.plate)?.cost ?? null) : null, drivers: [...people].sort() }))
      .sort((a, b) => b.charges - a.charges || b.days_worked - a.days_worked || (a.plate < b.plate ? -1 : 1));
    const sum = (xs, k) => xs.reduce((a, x) => a + (x[k] || 0), 0);
    const all = sumOf.get('\u0000all');
    const today = dubaiDay(new Date());
    return res.json({ plate, from, to, capped, ...s, why: whyOf(s), currency: 'AED',
      today, today_partial: to >= today, read_through: seen[0]?.at || null,
      days: daysFrom(from, to),
      totals: { charges: sum(out, 'charges'), kwh: all?.kwh ?? 0,
        cost: all?.cost ?? null, cost_unknown: sum(out, 'cost_unknown'),
        minutes: sum(out, 'minutes'), car_days: out.length,
        soc_known: sum(out, 'soc_known'), soc_low: sum(out, 'soc_low'),
        cars_charged: carList.filter((c) => c.charges).length, cars_worked: carList.filter((c) => c.days_worked).length,
        cars_worked_never_charged: carList.filter((c) => c.days_worked && !c.charges).length,
        worked_car_days: out.filter((r) => r.trips).length + workedOnly.length,
        worked_car_days_charged: out.filter((r) => r.trips).length,
        charged_without_booking: out.filter((r) => !r.trips).length,
        off_car: off ? sum(off, 'charges') : null,
        off_car_reasons: off ? { no_link: sum(off, 'no_link'), no_trip: sum(off, 'no_trip'), not_yet: sum(off, 'not_yet') } : null,
        no_energy: tries[0]?.n || 0 },
      cars: carList, rows: out, worked_only: workedOnly,
      off_car: off ? off.map((o) => ({ ...o, kwh: o.kwh ?? 0 })) : null });
  }));
}

/* At most two months a read: a 30-day window is ~1,000 charged car-days and
   ~1,600 more worked ones on production (December 2026), and the page draws
   one column per day. */
export const CAR_DAYS_MAX = 62;
/* {name, id} pairs ordered by name, and the distinct names they carry. */
const byName = (refs) => [...(refs || [])].sort((a, b) => String(a.name).localeCompare(String(b.name)));
const namesOf = (refs) => [...new Set((refs || []).map((x) => x.name).filter(Boolean))].sort();
/* soc_start of 0 is "not read" — see the head of /api/charging/car-days. */
const SOC = 'NULLIF(cs.soc_start, 0)';
function daysFrom(from, to) {
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`); t <= end; t += 864e5) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}


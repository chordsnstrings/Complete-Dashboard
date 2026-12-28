/* THE MESSAGES PAGE'S TWO ANSWERS — what was texted, and what would be.
   ═════════════════════════════════════════════════════════════════════════
   GET /api/sms/log      every message the product decided about (sms_outbox):
                         sent, waiting for 07:00, failed at the gateway, or held
                         back — with the reason in words. The answer to "why did
                         this driver get nothing?".
                         ?group=driver (texts to drivers) or staff (sign-in and
                         mobile-check codes); ?days=7 or ?from=&to= (Dubai days,
                         both included; neither: everything on record); ?kind=
                         ?status= ?limit=. `rows` is the newest of `total`;
                         `counts`, `by_kind` and `held_by` are counted over the
                         WHOLE group and range, never over the rows that fitted;
                         `runs` is what the 05:00 cash run and the 13:00 and
                         18:00 trip-target runs did in that range.
   GET /api/sms/preview what the next cash run and trip run WOULD decide, now,
                         without writing or sending anything.

   Both carry drivers' mobile numbers (class CT) and what was said to them — an
   amount of cash, a route (declared in api/access/manifest.json, so the shaper
   masks or withholds them by role). Neither answers someone who is not signed
   in, whatever the sign-in mode: while sign-in is optional the product's other
   pages still show everything to anyone, and this list would add every
   driver's number beside the words texted to them. */
import { HOLD_WHY, cashDepositRun, tripRegisterRun, dubaiDay, addDays } from '../src/driver_sms.js';
import { targetNudgeRun } from '../src/target_sms.js';
import { onlyFleet } from './access/one_fleet.js';

const DRIVER_TEXTS = ['cash_deposit', 'cash_receipt', 'trip_register', 'target_nudge', 'driver_code'];
const STAFF_CODES = ['reset_code', 'phone_code'];
/* Written by a person on Send a text (api/text_routes.js). A group of its own:
   counted among the automatic texts it would read as one the product decided. */
const BY_HAND = ['person_text'];
const RUNS = ['cash_run', 'target_run'];
const isDay = (v) => {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? Date.parse(`${v}T00:00:00Z`) : NaN;
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
};

/* The days asked for, as Dubai calendar days. The tiles used to count a
   rolling 168 hours beside a list cut at its newest 300 rows: two different
   sets of texts under one heading. One range now, for the tiles, the reasons
   and the list (side stage, 2026-12-25). */
export function smsRange(query = {}, now = new Date()) {
  const n = Number(query.days);
  if (Number.isInteger(n) && n >= 1 && n <= 366) return { from: addDays(dubaiDay(now), 1 - n), to: dubaiDay(now), days: n };
  const from = isDay(query.from) ? query.from : null;
  const to = isDay(query.to) ? query.to : null;
  return from && to && from > to ? { from: to, to: from, days: null } : { from, to, days: null };
}

export function smsRoutes(app, { q, wrap, access }) {
  const signedIn = (req, res) => {
    if (req.fm?.kind === 'user' && req.fm.user) return true;
    res.set('Cache-Control', 'no-store');
    res.status(401).json({ error: 'signin',
      detail: 'Sign in to see the messages: they carry drivers’ mobile numbers and what was texted to them.' });
    return false;
  };

  app.get('/api/sms/log', wrap(async (req, res) => {
    if (!signedIn(req, res)) return undefined;
    res.set('Cache-Control', 'private, no-store');
    const kind = ['cash_deposit', 'cash_receipt', 'trip_register', 'reset_code', 'phone_code', 'cash_run', 'target_nudge', 'target_run', 'driver_code', 'person_text'].includes(String(req.query.kind))
      ? String(req.query.kind) : null;
    const status = ['sent', 'queued', 'held', 'failed'].includes(String(req.query.status)) ? String(req.query.status) : null;
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
    /* ONE FLEET'S MESSAGES, for a reader whose access covers one fleet
       (api/access/one_fleet.js): sms_outbox files each message under the
       fleet of the driver it went to, so the rows and every count are
       that fleet's. A message filed under no fleet — a staff
       sign-in code — is not one fleet's and is left out. The switches are
       company settings, not records. Null for everyone else: as before. */
    const only = onlyFleet(req);
    const group = req.query.group === 'staff' ? STAFF_CODES : req.query.group === 'driver' ? DRIVER_TEXTS : req.query.group === 'person' ? BY_HAND : null;
    const range = smsRange(req.query);
    /* One WHERE, built once: the range and the reader's fleet on every query,
       the kinds and the status where they belong. $1..$3 are the range and the
       fleet, null for "not narrowed"; $4 the kinds; $5 the status. */
    const IN_RANGE = `($1::date IS NULL OR m.created_at >= $1::date::timestamp AT TIME ZONE 'Asia/Dubai')
          AND ($2::date IS NULL OR m.created_at < ($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
          AND ($3::text IS NULL OR m.fleet_id = $3)
          AND ($4::text[] IS NULL OR m.kind = ANY($4::text[]))`;
    const base = [range.from, range.to, only || null];
    const listed = [...base, kind ? [kind] : group, status];
    const LISTED = `${IN_RANGE} AND ($5::text IS NULL OR m.status = $5)`;
    const rows = await q(
      `SELECT m.id, m.kind, m.status, m.hold_reason, m.person_id, d.full_name AS person_name,
              m.user_id, u.email AS user_email, m.fleet_id, m.destination, m.sender, m.message_text,
              m.not_before, m.provider_status, m.cost, m.error, m.plate, m.trip_start, m.trip_end,
              to_char(m.business_day, 'YYYY-MM-DD') AS business_day, m.detail, m.created_at, m.sent_at
         FROM sms_outbox m
         LEFT JOIN driver d ON d.id = m.person_id
         LEFT JOIN access_user u ON u.id = m.user_id
        WHERE ${LISTED}
        ORDER BY m.created_at DESC, m.id DESC LIMIT ${limit}`, listed);
    const [{ n: total }] = await q(`SELECT count(*)::int AS n FROM sms_outbox m WHERE ${LISTED}`, listed);
    const counted = [...base, group || DRIVER_TEXTS];
    const [counts] = await q(
      `SELECT count(*) FILTER (WHERE m.status = 'sent')::int AS sent,
              count(*) FILTER (WHERE m.status = 'sent' AND m.provider_status = 'Delivered')::int AS delivered,
              count(*) FILTER (WHERE m.status = 'sent' AND m.provider_status IS NULL)::int AS no_report,
              count(*) FILTER (WHERE m.status = 'held')::int AS held,
              count(*) FILTER (WHERE m.status = 'queued')::int AS queued,
              count(*) FILTER (WHERE m.status = 'failed' AND coalesce(m.error, '') <> 'sending')::int AS failed,
              count(*) FILTER (WHERE m.status = 'failed' AND m.error = 'sending')::int AS interrupted,
              coalesce(sum(m.cost) FILTER (WHERE m.status = 'sent'), 0)::float AS cost
         FROM sms_outbox m WHERE ${IN_RANGE}`, counted);
    const byKind = await q(
      `SELECT m.kind, count(*)::int AS n FROM sms_outbox m WHERE ${IN_RANGE} GROUP BY 1 ORDER BY 2 DESC, 1`, counted);
    const heldBy = await q(
      `SELECT m.kind, m.hold_reason, count(*)::int AS n FROM sms_outbox m
        WHERE ${IN_RANGE} AND m.status = 'held' GROUP BY 1, 2 ORDER BY 3 DESC, 1, 2`, counted);
    const runs = group === STAFF_CODES || group === BY_HAND ? [] : await q(
      `SELECT m.id, m.kind, m.status, m.hold_reason, m.fleet_id, to_char(m.business_day, 'YYYY-MM-DD') AS business_day,
              m.detail, m.created_at
         FROM sms_outbox m WHERE ${IN_RANGE}
        ORDER BY m.business_day DESC, m.created_at DESC, m.id DESC LIMIT 1000`, [...base, RUNS]);
    const cfg = await access.getConfig();
    res.json({
      rows: rows.map((r) => ({ ...r, id: Number(r.id), person_id: r.person_id == null ? null : Number(r.person_id),
        user_id: r.user_id == null ? null : Number(r.user_id), why: r.hold_reason ? HOLD_WHY[r.hold_reason] || r.hold_reason : null })),
      total, range, counts, by_kind: byKind,
      held_by: heldBy.map((h) => ({ ...h, why: HOLD_WHY[h.hold_reason] || h.hold_reason })),
      runs: runs.map((x) => ({ ...x, id: Number(x.id), why: x.hold_reason ? HOLD_WHY[x.hold_reason] || x.hold_reason : null })),
      /* What a one-fleet reader does not see here, said rather than shown as
         an empty list: "no staff code was sent" would be untrue. */
      left_out: !only || group === BY_HAND ? null : group === STAFF_CODES
        ? 'Staff codes belong to no one fleet, so they are not shown to a reader of one fleet.'
        : 'The daily runs cover both fleets, so what each run did is not shown to a reader of one fleet.',
      switches: { sms_cash: cfg.sms_cash, sms_trip: cfg.sms_trip, sms_target: cfg.sms_target || 'dry', sms_receipt: cfg.sms_receipt === 'on' ? 'on' : 'off', sms_person: cfg.sms_person === 'off' ? 'off' : 'on' },
      hold_why: HOLD_WHY,
    });
  }));

  app.get('/api/sms/preview', wrap(async (req, res) => {
    if (!signedIn(req, res)) return undefined;
    res.set('Cache-Control', 'private, no-store');
    const kind = ['trip', 'target'].includes(String(req.query.kind)) ? String(req.query.kind) : 'cash';
    const cfg = await access.getConfig();
    const t0 = Date.now();
    const r = kind === 'cash' ? await cashDepositRun({ q, cfg, dry: true })
      : kind === 'target' ? await targetNudgeRun({ q, cfg, dry: true })
        : await tripRegisterRun({ q, cfg, dry: true });
    /* The name beside each person, so the preview reads like the log. */
    const ids = [...new Set((r.decisions || []).map((d) => d.person).filter(Boolean).map(String))];
    const names = new Map(ids.length ? (await q(
      `SELECT id::text AS id, full_name FROM driver WHERE id::text = ANY($1::text[])`, [ids])).map((x) => [x.id, x.full_name]) : []);
    const decisions = (r.decisions || []).map((d) => ({ ...d, name: d.person ? names.get(String(d.person)) || null : null,
      why: d.hold ? HOLD_WHY[d.hold] || d.hold : null }));
    res.json({ kind, ...r, decisions, took_ms: Date.now() - t0,
      note: 'A dry run: decided now, nothing written, nothing sent. The real run can differ by the time it is due.' });
  }));
}

/* Cancellations, per person, over the reader's own window.
   ──────────────────────────────────────────────────────────────────────────
   The operator's question is "who is cancelling, and was it them or the
   rider", and it has to be answerable per driver with a phone number beside
   it — the whole point is that a row ends in a phone call.

   api/cancellation_sql.js owns the attribution and explains, with the
   measurements, why Yango cancellations are counted into a THIRD bucket
   rather than assigned. This file adds the two things the page needs around
   it: the window, and the sentence that says what the numbers do not cover. */
import { winDays, first } from './window.js';
import { cancellationsSql, OFFER_CHANNELS } from './cancellation_sql.js';
import { onlyFleet } from './access/one_fleet.js';

export function cancellationRoutes(app, { q, wrap }) {
  app.get('/api/cancellations', wrap(async (req, res) => {
    const [from, to] = winDays(req);
    /* BOUND ON local_day, WHICH IS THE DUBAI CALENDAR DATE — not on
       requested_at, which is an instant in UTC.
       ─────────────────────────────────────────────────────────────────────
       This comment already said that and the query underneath it did not.
       It bound `n.requested_at >= $1 AND n.requested_at <= $2` against the
       output of win(), which is a pair of naked date strings the server's
       UTC session reads as UTC midnights. sql/schema_v18.sql:84 builds
       local_day as (requested_at AT TIME ZONE 'Asia/Dubai')::date, so the
       two bounds are the same window slid four hours: a "day" here began at
       04:00 Dubai and ran to 03:59 the next morning. Every other windowed
       route in the product — twenty-seven call sites, all of them
       `local_day BETWEEN $1::date AND $2::date` — bounds the other way, so
       this page disagreed with all of them, and the shorter the window the
       larger the share of it that was wrong.

       MEASURED on production 2026-09-10, this endpoint against the daily
       rollup over identical windows (both count outcome = 'not_completed'):

         window            rollup   this page   out by
         today             77       65          -12   (-16%)
         yesterday         85       88           +3
         week (07-10)     354      343          -11
         month (01-10)    856      846          -10

       Today loses its own first four hours and has not yet reached the four
       it borrows from tomorrow, which is why the live figure was always the
       one most wrong — and the live figure is the one on screen. The fix is
       not a new rule, it is the rule everything else already follows.

       winDays() rather than win(): win() widens the upper bound to
       23:59:59.999 for exactly the timestamptz comparison being removed
       here, and against a date column that string would have to be cast
       back down again. */
    /* ONE FLEET'S CANCELLATIONS, for a reader whose access covers one fleet
       (api/access/one_fleet.js): `_fmfleet` narrows the bookings themselves,
       so each person's row counts only their bookings in that fleet, the ids,
       plates and channels listed are only the ones those bookings carry, and
       every total below — summed from the rows — follows. A person who drives
       in both fleets appears with their one-fleet record, never with the other
       fleet's cancellations folded in. Null for everyone else: the statement
       is the one it always was. */
    const only = onlyFleet(req);
    /* THE PLATFORM AND FLEET CHIPS. The page showed both and sent both, and
       this route read the window alone: with "Yango" chosen, every figure on
       the page was still the whole fleet's under a control that said Yango
       (docs/COVERAGE.md recorded it). A narrowed reader's own fleet wins over
       whatever the address says. */
    const chip = (v) => { const x = first(v); return typeof x === 'string' && x ? x : null; };
    const platform = chip(req.query.platform);
    const fleet = only || chip(req.query.fleet);
    const people = await q(cancellationsSql({
      where: 'n.local_day BETWEEN $1::date AND $2::date AND n.is_booking'
        + ' AND ($3::text IS NULL OR n.platform = $3) AND ($4::text IS NULL OR n.fleet_id = $4)',
    }), [from, to, platform, fleet]);
    const rows = people.filter((r) => r.cancelled > 0);

    /* THE WHOLE FLEET, beside the drivers with a cancellation.
       A rate needs everybody's bookings under it, including the drivers who
       cancelled nothing. `rate_pct` is the one definition of the driver
       cancellation rate (terms.js): cancelled by the driver after accepting,
       over the bookings that reached them (bookings less Bolt's declined or
       missed offers). `cancel_pct` is /api/kpis cancel_pct: not completed over
       bookings with an outcome. Null, never 0, where there is nothing to
       divide by, and null too where every cancellation in the group is one
       whose platform does not say who cancelled: with Yango alone chosen the
       page read "Driver cancellation rate 0.0%" over six cancellations nobody
       had been named for (review of 2026-12-25). */
    const pct1 = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
    const group = (list) => {
      const sum = (k) => list.reduce((a, r) => a + (r[k] || 0), 0);
      const g = { drivers: list.filter((r) => r.person_key).length, bookings: sum('bookings'),
        with_outcome: sum('with_outcome'), completed: sum('completed'),
        accepted: sum('accepted'), cancelled: sum('cancelled'), dropped: sum('dropped') };
      const unsaid = g.cancelled > 0 && sum('unattributed') === g.cancelled;
      return { ...g, rate_pct: unsaid ? null : pct1(g.dropped, g.accepted), cancel_pct: pct1(g.cancelled, g.with_outcome) };
    };

    /* WHAT THIS PAGE CANNOT TELL YOU, computed rather than asserted.
       If no Yango cancellation fell in the window the caveat is not printed —
       a warning about data that is not on screen trains people to skip
       warnings. */
    const unattr = rows.reduce((a, r) => a + (r.unattributed || 0), 0);
    const channels = [...new Set(rows.flatMap((r) => r.unattributed_platforms || []))].sort();

    res.json({
      from, to, platform, fleet,
      rows,
      all: group(people),
      on_offer_channel: group(people.filter((r) => r.on_offer_channel)),
      off_offer_channel: group(people.filter((r) => !r.on_offer_channel)),
      totals: {
        drivers: rows.length,
        cancelled: rows.reduce((a, r) => a + (r.cancelled || 0), 0),
        by_driver: rows.reduce((a, r) => a + (r.by_driver || 0), 0),
        /* The two halves of by_driver, reported apart because they are two
           different acts — see api/cancellation_sql.js, which carries the
           measurement. by_driver is kept beside them so the three-bucket total
           still adds up and so a caller written against the old shape is not
           broken by this. */
        dropped: rows.reduce((a, r) => a + (r.dropped || 0), 0),
        declined: rows.reduce((a, r) => a + (r.declined || 0), 0),
        by_rider: rows.reduce((a, r) => a + (r.by_rider || 0), 0),
        unattributed: unattr,
      },
      /* How many of these people are even on a channel that reports an offer.
         The page needs it to word the offers column honestly: "3 of 45 drivers
         in this window work a channel that files offers" is a different
         sentence from "42 drivers turned nothing down". */
      offer_channel_drivers: rows.filter((r) => r.on_offer_channel).length,
      offer_channels: OFFER_CHANNELS,
      /* One sentence, written here so the desktop and the phone cannot word
         the same limitation differently. */
      unattributed_why: unattr
        ? `${channels.map((c) => c[0].toUpperCase() + c.slice(1)).join(' and ')} `
          + `${channels.length === 1 ? 'does' : 'do'} not say who cancelled, so ${unattr === 1 ? 'this one is' : 'these are'} counted and kept apart.`
        : null,
    });
  }));
}

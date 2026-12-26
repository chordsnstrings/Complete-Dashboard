/* GET /api/money/split/drivers and /api/money/split/cars
       ?from&to[&fleet][&platform][&daily=1]
   ─────────────────────────────────────────────────────────────────────────
   Net Revenue split over drivers, or over cars (api/net_split.js). Every row
   plus `not_placed` is `fleet.net_revenue`, the figure Where the money is and
   the Income Statement print, to the fils. Two addresses, not one with a
   switch, because a car's money and a person's money are not read by the same
   people (api/access/manifest.json: REV and EARN). */
import { makeNetSplit, splitRow, notPlaced, placedByPlatform, aedOf, netOf } from './net_split.js';
import { investorBlock } from './investor.js';

export function netSplitRoutes(app, { q, wrap, range, F, W }) {
  const netSplit = makeNetSplit({ q, F, W });
  const answer = (by) => wrap(async (req, res) => {
    const p = range(req);
    const s = await netSplit(p);
    const side = by === 'car' ? s.cars : s.drivers;
    const daily = req.query.daily === '1';
    /* Only while somebody is an investor (api/investor.js): how much of each
       row an investor driver keeps, and the company's own total. From the
       split just read: asked for again, it was read again, whole (the year:
       12.1 s, and 5.9 s without — a database at production's size,
       2026-12-25). */
    const inv = await investorBlock(q, async () => s, p);
    const kept = new Map();
    if (inv) {
      for (const a of s.atoms) {
        const person = a.acct ? s.keyOf(a.acct, a.person_key) : null;
        const key = by === 'car' ? a.plate : person;
        if (key && person?.startsWith('p:') && inv.on(person.slice(2), a.day) && !s.unmeasured.has(a.platform)) kept.set(key, (kept.get(key) || 0) + netOf(a));
      }
    }
    res.json({ from: p[0], to: p[1], platform: p[2], fleet_id: p[3], by,
      fleet: { net_revenue: aedOf(s.fleet.fils), absent_reason: s.fleet.absent_reason },
      /* A total of the rows that could be measured is not the drivers' Net
         Revenue; `by_platform` has what was measured. */
      placed: s.fleet.fils == null ? null : aedOf(side.rows.reduce((a, r) => a + (r.absent ? 0 : netOf(r)), 0)),
      by_platform: placedByPlatform(s, side),
      rows: side.rows.map((r) => ({ ...splitRow(r, { by, daily }), ...(kept.has(r.key) ? { investor_net_revenue: aedOf(kept.get(r.key)) } : {}) })),
      ...(inv ? { investors: { people: inv.people, net_revenue: inv.net_revenue,
        company_net_revenue: s.fleet.fils == null || inv.net_revenue == null ? null : aedOf(s.fleet.fils - Math.round(inv.net_revenue * 100)) } } : {}),
      not_placed: notPlaced(side, s.fleet.absent_reason) });
  });
  app.get('/api/money/split/drivers', answer('driver'));
  app.get('/api/money/split/cars', answer('car'));
}

/* GET /api/money/split?by=driver|car&from&to[&fleet][&platform][&daily=1]
   ─────────────────────────────────────────────────────────────────────────
   Net Revenue split over drivers, or over cars (api/net_split.js). Every row
   plus `not_placed` is `fleet.net_revenue`, the figure Where the money is and
   the Income Statement print, to the fils. */
import { makeNetSplit, splitRow, notPlaced, aedOf } from './net_split.js';

export function netSplitRoutes(app, { q, wrap, range, F, W }) {
  const netSplit = makeNetSplit({ q, F, W });
  app.get('/api/money/split', wrap(async (req, res) => {
    const by = req.query.by === 'car' ? 'car' : 'driver';
    const p = range(req);
    const s = await netSplit(p);
    const side = by === 'car' ? s.cars : s.drivers;
    const daily = req.query.daily === '1';
    res.json({ from: p[0], to: p[1], platform: p[2], fleet_id: p[3], by,
      fleet: { net_revenue: aedOf(s.fleet.fils), absent_reason: s.fleet.absent_reason },
      placed: aedOf(side.rows.reduce((a, r) => a + (r.absent ? 0 : ['gross', 'fee', 'vat', 'tips', 'tolls', 'refunds'].reduce((x, k) => x + r[k], 0)), 0)),
      rows: side.rows.map((r) => splitRow(r, { by, daily })),
      not_placed: notPlaced(side) });
  }));
}

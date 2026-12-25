/* THE PRACTICE SERVER'S NET REVENUE PER DRIVER AND PER CAR.
   Built by the real assembler (api/net_split.js) and the real fold
   (api/net_ledgers.js) from sample trips, so the mock's rows, its "not placed"
   line and its fleet total add up exactly the way production's do. Sample
   people and sample cars only, and no random number: the frozen pages read
   the one random stream in order. */
import { assembleSplit, personKeyer, splitRow, notPlaced, placedByPlatform, aedOf, netOf } from './api/net_split.js';
import { assetsOnNet, driversOnNet } from './api/net_ledgers.js';

const r2 = (x) => Math.round(x * 100) / 100;

export function mountSplitMocks(app, { plates, drivers, windowDays, dayISO }) {
  const D = (b) => String(dayISO(b)).slice(0, 10);
  const spine = drivers.flatMap((_, i) => [{ external_id: `drv-${i}`, person: 100 + i }, { external_id: `y-${i}`, person: 100 + i }]);
  /** The split for one request: the same sample month whatever the dates, narrowed by fleet and platform. */
  const splitFor = (query = {}) => {
    const cells = [], lines = [], vatDays = [];
    const cell = (platform, i, b, who, bookings, fares, km, extra = {}) => cells.push({ platform, fleet: i % 3 ? 'ecosine' : 'egari', day: D(b), acct: who == null ? null : `drv-${who}`,
      person_key: null, name: who == null ? null : drivers[who], plate: plates[i], bookings, trips: Math.max(0, bookings - (b % 4 === 0 ? 1 : 0)), km, fares, fee: 0, off: 0, ...extra });
    for (let i = 0; i < 6; i++) {
      const days = 27 - i;
      for (let b = 1; b <= days; b++) {
        const n = 14 - i, fare = r2(n * (46.35 + (b % 5) * 1.7));
        /* Driver 5 drove one car and no fare reached any trip of his. */
        if (i === 5 && b % 2) { cell('uber', i, b, 5, 3, 0, 40, { no_fare: 3 - (b % 4 === 0 ? 1 : 0) }); continue; }
        cell('uber', i, b, i === 5 ? 6 : b % 7 === 0 ? 7 : i, n, fare, n * 11.6, { fee: -r2(fare * 0.2512) });
        if (i % 3 === 0 && b % 3 === 0) cell('hotel', i, b, i, 1, 110 - i * 5, 14);
        if (i % 3 === 1 && b % 4 === 0) cell('bolt', i, b, i, 2, 61.4, 17, { off: 18.05 });
        if (b % 6 === 0) lines.push({ platform: 'uber', fleet: i % 3 ? 'ecosine' : 'egari', day: D(b), acct: `drv-${i === 5 ? 6 : i}`, tips: 5.5, tolls: 4 });
      }
    }
    /* What names no car, and what names no driver. */
    for (let b = 2; b < 26; b += 6) cell('uber', 1, b, 1, 2, 96.2, 21, { plate: null, fee: -24.1 });
    for (let b = 3; b < 26; b += 8) cell('hotel', 3, b, null, 1, 120, 15);
    for (let b = 1; b <= 27; b++) for (const fleet of ['ecosine', 'egari']) vatDays.push({ fleet, day: D(b), taxes: -r2(23.4 + (b % 4)) });
    const keep = (x) => (!query.fleet || x.fleet === query.fleet) && (!query.platform || (x.platform || 'uber') === query.platform);
    const C = cells.filter(keep), L = lines.filter(keep), T = vatDays.filter(keep);
    const sum = (xs, f) => r2(xs.reduce((a, x) => a + (f(x) || 0), 0));
    const by_platform = [...new Set(C.map((c) => c.platform))].map((platform) => {
      const mine = C.filter((c) => c.platform === platform), l = L.filter((x) => x.platform === platform);
      const uber = platform === 'uber', fares = sum(mine, (c) => c.fares), off = -sum(mine, (c) => c.off);
      const service = sum(mine, (c) => c.fee), vat = uber ? sum(T, (t) => t.taxes) : 0;
      const tips = uber ? r2(sum(l, (x) => x.tips) + 12.4) : 0, refunds = uber ? r2(sum(l, (x) => x.tolls) + 38) : 0;
      return { platform, riders_paid: fares, fee: uber ? r2(service + vat) : off, fee_parts: { service_fee: service, vat_on_fee: vat }, tips, tolls: uber ? null : 0, refunds,
        earned: r2(fares + (uber ? service + vat + tips + refunds : off)) };
    });
    return assembleSplit({ top: { by_platform, earned: sum(by_platform, (b) => b.earned) }, cells: C, lines: L, vatDays: T, keyOf: personKeyer(spine),
      names: new Map(drivers.map((d, i) => [String(100 + i), d])) });
  };
  const answer = (by) => (req, r) => {
    const s = splitFor(req.query), side = by === 'driver' ? s.drivers : s.cars;
    r.json({ from: req.query.from || D(windowDays), to: req.query.to || D(0), platform: req.query.platform || null, fleet_id: req.query.fleet || null, by,
      fleet: { net_revenue: aedOf(s.fleet.fils), absent_reason: s.fleet.absent_reason },
      placed: aedOf(side.rows.reduce((a, x) => a + (x.absent ? 0 : netOf(x)), 0)), by_platform: placedByPlatform(s, side),
      rows: side.rows.map((x) => splitRow(x, { by, daily: req.query.daily === '1' })), not_placed: notPlaced(side) });
  };
  app.get('/api/money/split/drivers', answer('driver'));
  app.get('/api/money/split/cars', answer('car'));
  /** The ledgers' ?net=1: the old sample answer, on Net Revenue. */
  return { onNet: (req, body, which) => (req.query.net !== '1' ? body : (which === 'assets' ? assetsOnNet : driversOnNet)(body, splitFor(req.query))) };
}

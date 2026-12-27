/* NET REVENUE, DAY BY DAY (Stage 3 second half, 2026-12-25).
   ─────────────────────────────────────────────────────────────────────
   WHAT WAS WRONG. "Money in and out" drew its days from /api/finance/daily,
   whose bars are the mixed-basis figure: Uber after its fee, Bolt, Yango and
   the hotel before theirs, tips and refunds left out. The page's first figure
   was Net Revenue, and its bars added up to something else: AED 1,031,946.29
   against AED 1,063,891.49 over the same 30 days (audit of 2026-12-24).

   WHAT THIS IS. The same rows the fleet statement adds up (whereStatement in
   api/where_money_routes.js: `uberDays`, `others` and the tips and tolls),
   added by day instead of over the window. Nothing is read again and nothing
   is valued a second way, so the days add up to Net Revenue itself, but for a
   fils of rounding a day. test/net_days.test.mjs holds the two together.

   A DAY UBER HAS NOT FILED is valued from its trips: the fare and Uber's own
   fee on each. It carries no VAT, tip or refund yet, so it is an estimate, and
   `uber_awaiting` says how much of the day it is. A day whose Bolt or Yango
   commission is not measured has no Net Revenue: null, never the gross. */
const N = (v) => (v == null || v === '' ? 0 : Number(v) || 0);
const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

/** `measured` is { bolt: bool, yango: bool }: false where the platform's
    commission could not be measured over these dates. */
export function netByDay({ uberDays = [], others = [], tipsTolls = { rows: [] }, measured = {} } = {}) {
  const by = new Map();
  const at = (day) => {
    if (!by.has(day)) by.set(day, { day, gross: 0, uber: null, bolt: null, yango: null, hotel: null, awaiting: 0, off: new Set() });
    return by.get(day);
  };
  for (const d of uberDays) {
    const x = at(d.day);
    const net = N(d.fares) + N(d.fee) + (d.st ? N(d.st.taxes) + N(d.st.tips) + N(d.st.refunds) : 0);
    x.gross += N(d.fares);
    x.uber = (x.uber || 0) + net;
    if (!d.st && (N(d.fares) || N(d.cash))) x.awaiting += net;
  }
  /* The statement counts a platform only where it has fares over the whole
     window, so a cash row or a tip with no fare anywhere is in neither. */
  const has = new Set(others.filter((d) => N(d.fares)).map((d) => d.platform));
  for (const d of others) {
    if (!has.has(d.platform)) continue;
    const x = at(d.day);
    x.gross += N(d.fares);
    x[d.platform] = (x[d.platform] || 0) + N(d.fares) - N(d.off);
    if (measured[d.platform] === false && N(d.fares)) x.off.add(d.platform);
  }
  for (const t of tipsTolls?.rows || []) {
    if (!has.has(t.platform)) continue;
    const x = at(t.day);
    x[t.platform] = (x[t.platform] || 0) + N(t.tips) + N(t.tolls);
  }
  const v = (n) => (n == null ? null : r2(n));
  return [...by.values()].sort((a, b) => (a.day < b.day ? -1 : 1)).map((x) => {
    for (const p of x.off) x[p] = null;
    return { day: x.day, gross_revenue: r2(x.gross),
      net_revenue: x.off.size ? null : r2(N(x.uber) + N(x.bolt) + N(x.yango) + N(x.hotel)),
      uber: v(x.uber), bolt: v(x.bolt), yango: v(x.yango), hotel: v(x.hotel), uber_awaiting: r2(x.awaiting) };
  });
}

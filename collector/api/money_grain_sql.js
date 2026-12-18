/* A WINDOW'S MONEY GRAIN AND LABEL, READ FROM THE DAYS THAT CARRY MONEY
   (2026-12-17, independent review of CAL-M6).
   ─────────────────────────────────────────────────────────────────────────
   CAL-M6 made driver_day read a day's grain (money_period_days) and label
   (money_source) from the terms that carry money, so a day of hotel fares
   beside an idle Uber account's 0.00 weekly statement reads fares / 1 instead
   of a seventh of a week. A day whose ONLY term is that 0.00 statement still
   reads statement / 7, money 0 — which is true of that day.

   Every reader that folds days into a window took max(money_period_days) and
   "mixed if more than one source" over ALL the window's days, so those 0.00
   days put the 7 and the "mixed" straight back on the person: measured on
   production for November 2026, 10 of the finding's 12 people (AED 69,150.85,
   every dirham of it per-booking fares) would still have read "7-day
   statements spread across their days" in the money workbook and a 1/7 grain
   on the Drivers page, the leaderboard, the Earnings tab and the public API.

   The same rule one level up: a day that adds nothing to the window's money
   says nothing about its grain or its label, and only when every day is
   nought are they read from all of them. `a` is the table alias ('' for
   none); `extra` narrows the rows an expression reads (the public API folds
   last month and all time in one pass). */
export function moneyGrainSql(a = '', extra = 'TRUE') {
  const c = a ? `${a}.` : '';
  const X = `(${extra})`;
  const NZ = `${c}money <> 0 AND ${X}`;
  const anyNz = `bool_or(${NZ})`;
  const period = (w, unknown) => `CASE WHEN bool_or(${unknown} AND ${c}money_period_days IS NULL) THEN NULL
                   ELSE max(${c}money_period_days) FILTER (WHERE ${w}) END`;
  const source = (w) => `CASE WHEN count(DISTINCT ${c}money_source) FILTER (WHERE ${c}money_source <> 'none' AND ${w}) > 1
                   THEN 'mixed'
                   ELSE max(${c}money_source) FILTER (WHERE ${c}money_source <> 'none' AND ${w}) END`;
  return {
    period: `CASE WHEN ${anyNz} THEN ${period(NZ, NZ)}
              ELSE ${period(X, `${c}money IS NOT NULL AND ${X}`)} END`,
    source: `CASE WHEN ${anyNz} THEN ${source(NZ)}
              ELSE ${source(X)} END`,
  };
}

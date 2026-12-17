/* The Yango performance mapping, exercised without a network or a database.
   ─────────────────────────────────────────────────────────────────────────
   pullPerformance is not exported and reaching it would mean standing up an
   HTTP fixture for a park this fleet is not currently entitled to. The
   mapping itself is a pure expression over one item, so it is lifted out of
   the source by its own text and evaluated — which also means a rewrite of
   that expression cannot pass this file by accident. */
import { readFileSync } from 'node:fs';

export async function rowsFromPerformance() {
  const src = readFileSync('src/sources/yango.js', 'utf8');
  /* The earnings half of the mapping became a named, exported function
     (summaryEarnings, CAL-M2: NULL where the summary reports no money at
     all, rather than a measured 0.00). The mapping still names it in place,
     and that text is what is lifted; the function itself is the real one. */
  const m = src.match(/earnings: summaryEarnings\(it\),[\s\S]*?cash_earnings: it\.price_cash,/);
  if (!m) throw new Error('the Yango earnings mapping is no longer where this test reads it');
  const expr = m[0].replace(/\/\*[\s\S]*?\*\//g, '').replace(/,\s*$/, '');
  const { summaryEarnings } = await import('../src/sources/yango.js');
  // eslint-disable-next-line no-new-func
  const build = new Function('it', 'summaryEarnings', `return { ${expr} };`);
  const worked = (r, it) => (it.count_orders_completed > 0 || (r.earnings || 0) > 0
    || (it.work_time_seconds || 0) > 0);
  return (it) => {
    const r = build(it, summaryEarnings);
    return worked(r, it) ? r : null;
  };
}

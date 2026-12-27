/* The hero sparklines: what /api/history answered, as a glance tile's `spark`.
   ─────────────────────────────────────────────────────────────────────────
   api/history_routes.js answers a page's hero series in one request, each
   point `{ d, v, why }` — `v` null where the point was not measured, with the
   reason. A glance tile (ui.js kpiTile, `glance` flag) takes `spark` as either
   an array of numbers, a null in it drawn as a GAP by charts.js spark(), or a
   STRING: the reason there is no line, printed where the line would be. These
   two functions are the whole translation, kept in one module so the four
   pages that draw one cannot each grow their own idea of when a line is worth
   drawing and what to say when it is not.

   Three rules, the house principle applied to a line on a tile:

   · A series the endpoint calls absent is the endpoint's sentence, never an
     empty box and never a flat line.
   · A line needs two measured points. With one, or none, the tile says why —
     from the points' own reasons, the most common first — instead of drawing
     an end-dot that reads as a figure with no history.
   · A request that failed says so, and says the figure above it is not
     affected: the hero figure came from the page's own endpoint, and a reader
     must not take a missing line for a missing number.
   · WITHHELD IS NOT UNMEASURED, AND NOT "DID NOT LOAD" (review of SPK,
     2026-11-12). The access gate answers a role without a series' class
     with its values nulled and the class named in `_withheld`
     (api/access/shape.js), and refuses a request outright with a 403 the
     pages' api() turns into a WithheldError. Read as data, the first drew a
     line of gaps captioned by whatever true gaps were left — "No daily line.
     Today is still being collected" over fourteen days the reader is simply
     not shown — and the second printed "the history did not load for this
     tile just now", which is what the Cash desk read on #deposits, its own
     page, until the route's subject was moved off BK. Each is now said in
     the gate's own words: the refusal's detail, or withheldSentence() for the
     class the series names (`series.class`, api/history_routes.js METRICS).

   One import, access_model.js, which has none of its own and touches no DOM:
   the pages pass in what they fetched, so this is testable in Node and costs
   nothing to load. */
import { withheldSentence } from './access_model.js';
import { dayMonth } from './tz.js';

const NOUN = { day: 'day', week: 'week' };
const LEAD = { day: 'No daily line.', week: 'No weekly line.' };
const sentence = (s) => {
  const t = String(s ?? '').trim();
  if (!t) return '';
  const c = t[0].toUpperCase() + t.slice(1);
  return /[.!?…]$/.test(c) ? c : `${c}.`;
};
const day = (d) => dayMonth(`${d}T12:00:00Z`);

/* The reasons behind a series' gaps, most common first, with their counts. */
export function gapReasons(series) {
  const n = new Map();
  for (const p of series?.points || []) if (p.v == null && p.why) n.set(p.why, (n.get(p.why) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([why, count]) => ({ why, count }));
}

/** The tile's `spark`: an array to draw, or the sentence that stands in for it.
    `failed` — the request itself did not answer. `refused` — the access gate
    refused it, in the gate's own words. `withheld` — the gate nulled this
    series' values for this role: the level `_withheld` names for its class
    ('' none, 'A' totals only, 'M' masked). */
export function sparkOf(series, { failed = false, refused = null, withheld = null } = {}) {
  if (refused) return `No line. ${sentence(refused)}`;
  if (!series) {
    return failed ? 'No line. The history did not load for this tile just now — the figure above is unaffected.' : null;
  }
  const lead = LEAD[series.grain] || 'No line.';
  if (series.absent) return `${lead} ${sentence(series.absent)}`;
  if (withheld != null) return `${lead} ${withheldSentence(series.class, { level: withheld })}`;
  const v = (series.points || []).map((p) => (p.v == null || !Number.isFinite(Number(p.v)) ? null : Number(p.v)));
  const measured = v.filter((x) => x != null).length;
  if (measured >= 2) return v;
  const { why, count } = gapReasons(series)[0] || {};
  const noun = NOUN[series.grain] || 'point';
  if (measured === 1) {
    return `${lead} Only one ${noun} in this span is measured, and a line needs two${why ? ` — the rest: ${why}` : ''}.`;
  }
  /* A reason is written of one day, so it is said of so many days: "Uber gave no
     online time for anybody on this day" stood under today's own count of
     drivers who had come online (review, 2026-12-25). */
  return `${lead} ${why ? sentence(`${count} ${count === 1 ? noun : `${noun}s`}: ${why}`) : sentence(`no ${noun} in this span is measured`)}`;
}

/** The line's own caption, for the tile's tooltip and its screen-reader label:
    what it counts, over which span, how much of it is drawn and why the rest
    is not. Null when there is no line to describe. */
export function sparkNote(series) {
  if (!series || series.absent || !Array.isArray(series.points) || !series.points.length) return null;
  const pts = series.points;
  const noun = NOUN[series.grain] || 'point';
  const measured = pts.filter((p) => p.v != null).length;
  const gaps = gapReasons(series)
    .map((g) => `${g.count} ${g.count === 1 ? noun : `${noun}s`}: ${g.why}`).join('; ');
  const span = `${day(pts[0].d)} to ${day(pts[pts.length - 1].d)}`;
  return `${series.label}, each ${noun}, ${span} — ${measured} of ${pts.length} drawn.`
    + (gaps ? ` Not drawn — ${gaps}.` : '')
    + (series.basis ? ` ${series.basis}` : '');
}

/** Both, for a tile: `{ spark, sparkTitle }` to spread into its item. */
export const sparkFields = (series, opts) => {
  const spark = sparkOf(series, opts);
  return spark == null ? {} : { spark, ...(Array.isArray(spark) ? { sparkTitle: sparkNote(series) } : {}) };
};

/** The line for one tile from a page's /api/history answer. Whatever the
    answer lacks — the request failed (the pages remember that as
    `{ failed: true, error }`), or it arrived without this series — the tile
    says the line did not load, rather than drawing nothing and saying
    nothing; unless the failure was the access gate's refusal, or the series
    arrived with its values withheld, and then it says that instead. */
export const lineFor = (hist, metric) => {
  const series = hist?.series?.[metric];
  const e = hist?.error;
  const refused = e?.name === 'WithheldError' ? (e.message || 'Not shown to your role.') : null;
  const held = series?.class && hist?._withheld ? hist._withheld[series.class] : undefined;
  return sparkFields(series, { failed: !series, refused, withheld: held ?? null });
};

/** What a page remembers when its /api/history request throws: `.catch(historyFailed)`.
    The error is kept so lineFor can tell the gate's refusal from a failure. */
export const historyFailed = (error) => ({ failed: true, error });

/* Calendar arithmetic on a YYYY-MM-DD, for the spans the pages ask for.
   Anchored at noon UTC, the codebase's documented way (test/timezone.test.mjs):
   no offset any calendar uses can carry noon across either midnight. */
/** The day `n` days from `d`. */
export const shiftDay = (d, n) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
/** The Monday of the week holding `d`. */
export const mondayOf = (d) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x.toISOString().slice(0, 10);
};

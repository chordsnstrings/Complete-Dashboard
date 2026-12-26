/* Where a dated source stopped answering, and for how long.
   ─────────────────────────────────────────────────────────────────────────
   Extracted from /api/coverage/calendar, which had the only copy. The Data
   coverage table on #sources needs the identical computation for datasets
   that are not trips — telemetry, safety alerts, the operator's ledger — and
   on production nine of its eleven rows read "not a dated source" against
   feeds that are plainly dated. Telemetry is the longest record the product
   holds and the table could say nothing about its continuity at all.

   Two copies of a gap-finder would be two definitions of a gap, and this one
   carries a rule worth keeping exactly: gaps are counted only INSIDE a
   source's own observed span. A feed that started in March has no hole in
   January — it has no history, which is a different statement and belongs in
   a different sentence. */

/**
 * @param days [{ day: 'YYYY-MM-DD', rows: number }] — ascending, one per day
 *             the source actually produced something on.
 * @param through 'YYYY-MM-DD' — the last whole day the reader may expect data
 *             for (lastWholeDay below). Without it the answer is the interior
 *             one only, as it always was.
 *
 * WHY `through` (the UI audit of 2026-12-24). Counting only between the first
 * and the latest row means a feed that STOPS never misses a day: CABMAN's last
 * position arrived on 11 December and two weeks later the Data coverage table
 * still read "113 of 113 days, missing none". The interior rule is right about
 * the days before a source started; it is wrong about the days after it went
 * quiet. So the quiet tail is measured here too, and kept as its own fields:
 * `missing_days` still means a hole with data on both sides (the calendar
 * draws those, and other pages compare with it), `days_since_last` is the
 * tail, `open_gap` its dates, and `missing_to_date` the two together — the
 * figure to print where the question is "what are we missing".
 */
export function spanGaps(days, through = null) {
  const seen = new Set(days.map((d) => d.day));
  const first = days[0]?.day;
  const last = days[days.length - 1]?.day;
  const gaps = [];
  if (first && last) {
    let run = null;
    for (let t = Date.parse(first); t <= Date.parse(last); t += 864e5) {
      const d = new Date(t).toISOString().slice(0, 10);
      if (seen.has(d)) { if (run) { gaps.push(run); run = null; } }
      else if (run) { run.to = d; run.days++; }
      else run = { from: d, to: d, days: 1 };
    }
    if (run) gaps.push(run);
  }
  const daily = days.map((d) => d.rows).sort((a, b) => a - b);
  const inside = gaps.reduce((a, g) => a + g.days, 0);
  const tail = through && last && through > last
    ? Math.round((Date.parse(through) - Date.parse(last)) / 864e5) : 0;
  const dayAfter = (d) => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
  return {
    days_with_data: days.length,
    first_day: first ?? null,
    last_day: last ?? null,
    median_rows_per_day: daily.length ? daily[Math.floor(daily.length / 2)] : 0,
    gaps: gaps.sort((a, b) => b.days - a.days).slice(0, 20),
    missing_days: inside,
    ...(through ? {
      days_since_last: tail,
      missing_to_date: inside + tail,
      open_gap: tail ? { from: dayAfter(last), to: through, days: tail } : null,
    } : {}),
  };
}

/* The last day a daily feed can be held to: yesterday, or the end of the
   window where that is earlier. Today is still being collected, so a feed that
   has written nothing yet this morning is not missing a day. Both arguments
   are 'YYYY-MM-DD' in Dubai. */
export const lastWholeDay = (today, to = null) => {
  const yesterday = new Date(Date.parse(today) - 864e5).toISOString().slice(0, 10);
  return to && to < yesterday ? to : yesterday;
};

/* WHY A DAY HAS NOTHING ON IT — read from the runs that asked for it.
   ─────────────────────────────────────────────────────────────────────────
   Three answers: the provider was asked and returned nothing for that day
   ('answered'), the last request for it failed ('failed'), or no run on record
   covers it ('unrequested'). Only the last two are worth chasing.

   THE DEFECT (measured on production, 2026-12-25). The Missing days page said a
   request had failed for 22 of its 25 missing trip days and that three were
   never asked for. None of that was true:

     · FMS, 2 days (28 Dec 2024, 4 Jan 2025): the trip window over both days
       came back clean with 2,843 and 3,117 trips on it. The window that failed
       was the one for SAFETY ALERTS, a different request with the same dates;
       every failure of a source was held against its trips.
     · Yango, 20 days: a failure from months ago outranked every clean answer
       since. Yango is read back to the start every week, the last time on 21
       December with no error, and the days are still empty.
     · Yango, 3 days "never requested": Yango's runs record no per-window list,
       only the run's own dates, and a run without a list counted as no asking.

   So: only trip requests count (the route leaves alerts out); a clean answer
   counts whether or not the rest of its window had rows; a run that finished
   'ok' and lists no windows answers for its own dates; and the LATEST word
   wins, per fleet, once the day itself was over. A failure still outranks an
   older answer. With two fleets behind one source the day is answered only when
   both were: one fleet's clean answer says nothing about the other's.

   @param day      'YYYY-MM-DD'
   @param attempts [{ fleet, from, to, failed, at }] for ONE source; `fleet`
                   null means the run covered the whole account. */
export function dayAnswer(day, attempts) {
  const over = attempts.filter((a) => a.from <= day && a.to >= day
    && (a.failed || String(a.at).slice(0, 10) > day));
  if (!over.length) return 'unrequested';
  const fleets = [...new Set(attempts.map((a) => a.fleet).filter(Boolean))];
  const one = (f) => {
    const mine = over.filter((a) => !a.fleet || !f || a.fleet === f)
      .sort((a, b) => (String(a.at) < String(b.at) ? 1 : -1));
    return !mine.length ? 'unrequested' : mine[0].failed ? 'failed' : 'answered';
  };
  const said = (fleets.length ? fleets : [null]).map(one);
  return said.includes('failed') ? 'failed' : said.includes('unrequested') ? 'unrequested' : 'answered';
}

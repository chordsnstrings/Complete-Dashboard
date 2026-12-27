/* THE HOURS OF THE WEEK, RANKED ONCE (side stage, 2026-12-25).
   ─────────────────────────────────────────────────────────────────────────
   Three screens name the best and the weakest hour of the week off the same
   answer (/api/supply/balance), and each had its own rule: Online time ranked
   hours with three online hours on a typical day, Where cars wait asked for
   twenty of the weak one and five of the good one, the phone five of both. On
   production, 26 Nov to 25 Dec 2026, that made the weakest hour Monday 03:00
   (0.13) on one page and Saturday 08:00 (0.33) on the page linked from it. One
   rule now: THREE online hours on a typical day. Below that it is one person,
   not an hour with too many drivers in it.

   What the weaker hours would bring at the fleet's own median rate is here
   too, since two screens print it. A cell of the answer is one typical day of
   its weekday, so every total multiplies the cell back out by the times that
   weekday came round; the median and the gain keep the floor they always had,
   more than five online hours.

   Pure: no fetch, no DOM. */
const n = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
export const RANK_FLOOR_H = 3;

export function hourEnds(cells) {
  const real = (cells || []).filter((c) => n(c.online_h) >= RANK_FLOOR_H && n(c.jobs_per_online_h) != null)
    .sort((a, b) => a.jobs_per_online_h - b.jobs_per_online_h);
  return { worst: real[0] || null, best: real[real.length - 1] || null };
}

export function medianGain(cells) {
  const real = (cells || []).filter((c) => n(c.online_h) > 5 && n(c.jobs_per_online_h) != null);
  const s = real.map((c) => Number(c.jobs_per_online_h)).sort((a, b) => a - b);
  if (!s.length) return { median: null, below: 0, hours: 0, bookings: 0 };
  const m = Math.floor(s.length / 2);
  const median = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  const low = real.filter((c) => c.jobs_per_online_h < median);
  const times = (c) => n(c.occurrences) || 1;
  return { median, below: low.length,
    hours: low.reduce((a, c) => a + Number(c.online_h) * times(c), 0),
    bookings: low.reduce((a, c) => a + (median - c.jobs_per_online_h) * Number(c.online_h) * times(c), 0) };
}

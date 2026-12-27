/* WHERE THE MONTH IS LIKELY TO END, and how often that was right.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 5.6 and 5.8. For drivers on the company plan:

     1. The days left, less his approved leave.
     2. Which weekdays he works: of the last 8 weeks, how many Mondays he drove.
     3. What one of his own working days adds to the base after his own
        charging. Charging is lumpy (a day with two charges, a day with none),
        so it is spread: his kWh over the 8 weeks against his fares over them.
     4. 1,000 possible months: for each day left, does he work, and if so one of
        his own past days, made larger or smaller for the weekday as the whole
        fleet's days are. Each possible month first draws its own 8 weeks out of
        his 8 weeks, because they are only a sample of how he works: without
        that the real pay was inside the range for 69% of made-up drivers on
        day 10, where 80% is what "9 in 10 above, 1 in 10 above" promises.
        The pay rules run on EVERY one of them, because the share jumps: the
        average month does not give the average pay.
     5. LOW is beaten 9 times in 10, HIGH is reached 1 time in 10, USUAL is the
        middle one.

   Under 10 working days there is no pattern to draw from: the middle of the
   other company drivers' days is used, and the answer says so.

   THE SAME PERSON AND DAY GIVE THE SAME ANSWER. The draw starts from a number
   made of the two, so the range moves when the facts move and never by itself.

   WHAT IT DOES NOT KNOW. A garage day (he may be given another car), tolls and
   money recovered for unauthorized trips are not in the days still to come.

   Pure. Fils throughout, as in engine.js. */
import { shareOf, stepsOf } from './engine.js';

export const DRAWS = 1000;
export const PATTERN_WEEKS = 8;
export const PATTERN_MIN_DAYS = 10;
const next = (d, n = 1) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const weekday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
const endOf = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
const mid = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };

/* A small generator with a fixed start (mulberry32): the draw is repeatable. */
function rolls(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const seedOf = (person, day) => [...`${person}|${day}`].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

/** How much a weekday brings against an average day, over the whole fleet:
    seven numbers around 1. `days`: [{ day, fares }] of everybody. */
export function weekdayWeights(days) {
  const by = Array.from({ length: 7 }, () => ({ sum: 0, n: 0 }));
  for (const d of days) if (d.fares > 0) { const b = by[weekday(d.day)]; b.sum += d.fares; b.n += 1; }
  const all = by.reduce((a, b) => a + b.sum, 0) / Math.max(1, by.reduce((a, b) => a + b.n, 0));
  return by.map((b) => (b.n >= 5 && all > 0 ? b.sum / b.n / all : 1));
}

/** His pattern from his own days before `day`: [{ day, fares, kwh }], fares
    after commission without tips and tolls. `leave`: (day) => boolean. */
export function patternOf(days, { day, rate, since = null, leave = () => false }) {
  const from = [next(day, -7 * PATTERN_WEEKS), since].filter(Boolean).sort().at(-1);
  const kept = days.filter((d) => d.day >= from && d.day < day);
  const worked = kept.filter((d) => d.fares > 0);
  const by = new Set(worked.map((d) => d.day));
  const seen = Array(7).fill(0); const drove = Array(7).fill(0);
  for (let d = from; d < day; d = next(d)) { if (leave(d)) continue; seen[weekday(d)] += 1; if (by.has(d)) drove[weekday(d)] += 1; }
  const fares = worked.reduce((a, d) => a + d.fares, 0);
  const charge = kept.reduce((a, d) => a + (d.kwh || 0), 0) * rate * 100;
  return { days: worked, n: worked.length, per_fare: fares > 0 ? Math.min(1, charge / fares) : 0, works: seen.map((n, i) => (n ? drove[i] / n : 0)),
    usual_day: worked.length ? Math.round(mid(worked.map((d) => d.fares)) * (1 - (fares > 0 ? Math.min(1, charge / fares) : 0))) : null };
}
/** The middle of several drivers' patterns, for one with too few days. */
export function sharedPattern(patterns) {
  const p = patterns.filter((x) => x.n >= PATTERN_MIN_DAYS);
  if (!p.length) return null;
  const days = p.map((x) => ({ day: x.days[Math.floor(x.days.length / 2)].day, fares: mid(x.days.map((d) => d.fares)) }));
  return { days, n: days.length, shared: true, per_fare: mid(p.map((x) => x.per_fare)), works: Array.from({ length: 7 }, (_, i) => p.reduce((a, x) => a + x.works[i], 0) / p.length), usual_day: mid(p.map((x) => x.usual_day)) };
}

/** The range at month end, or null with nothing to draw from. `extra` is what
    his pay holds beside the share (his tips so far); `doneToday` what today
    has already added to the base. */
export function project({ bands, part = 1, base, extra = 0, month, day, person, pattern, weights = Array(7).fill(1), leave = () => false, doneToday = 0, draws = DRAWS }) {
  if (!pattern || !pattern.days.length) return null;
  const steps = stepsOf(bands, part);
  const left = [];
  for (let d = day; d <= endOf(month); d = next(d)) if (!leave(d)) left.push(d);
  const roll = rolls(seedOf(person, day));
  const got = []; const own = pattern.days; const n = own.length;
  const mine = new Array(n);
  for (let i = 0; i < draws; i += 1) {
    let more = 0;
    for (let k = 0; k < n; k += 1) mine[k] = own[Math.floor(roll() * n)];
    for (const d of left) {
      if (roll() >= pattern.works[weekday(d)]) continue;
      const x = mine[Math.floor(roll() * n)];
      const add = x.fares * (weights[weekday(d)] / (weights[weekday(x.day)] || 1)) * (1 - pattern.per_fare);
      more += d === day ? Math.max(0, add - doneToday) : add;
    }
    const b = Math.round(base + more);
    got.push({ base: b, share: shareOf(steps, b).share, step: shareOf(steps, b).step });
  }
  const at = (list, p) => list[Math.min(list.length - 1, Math.floor(p * list.length))];
  const bases = got.map((x) => x.base).sort((a, b) => a - b); const shares = got.map((x) => x.share).sort((a, b) => a - b);
  const row = (p) => { const b = at(bases, p); return { base: b, pct: shareOf(steps, b).pct, pay: at(shares, p) + extra }; };
  const now = shareOf(steps, base).step;
  return { low: row(0.1), usual: row(0.5), high: row(0.9), days_left: left.length, work_days: Math.round(left.reduce((a, d) => a + pattern.works[weekday(d)], 0)),
    per_day: pattern.usual_day, from_days: pattern.n, shared: pattern.shared === true,
    chance: steps.map((s, i) => ({ pct: s.pct, step: i, of_ten: Math.round((10 * got.filter((x) => x.step >= i).length) / got.length) })).filter((c) => c.step > now && c.of_ten > 0) };
}

/** Stand on day `onDay` of a finished month, hide what came after, project, and
    compare with what the month really gave. `people`: [{ id, days, base }] with
    `base` the real base at the end; `days` reach back before the month.
    Answers counts for the whole company and names nobody. */
export function backtest({ bands, rate, people, month, onDay }) {
  const day = next(month, onDay); // the morning after: the last day known is onDay
  const weights = weekdayWeights(people.flatMap((p) => p.days.filter((d) => d.day < day)));
  const steps = stepsOf(bands);
  const pat = people.map((p) => patternOf(p.days, { day, rate }));
  const shared = sharedPattern(pat);
  const res = [];
  for (const [i, p] of people.entries()) {
    const inMonth = p.days.filter((d) => d.day >= month && d.day <= endOf(month));
    if (inMonth.filter((d) => d.fares > 0).length < 15) continue; // the pass mark is about drivers with 15 working days or more
    const base = Math.round(inMonth.filter((d) => d.day < day).reduce((a, d) => a + d.fares - (d.kwh || 0) * rate * 100, 0));
    const r = project({ bands, base, month, day, person: p.id, pattern: pat[i].n >= PATTERN_MIN_DAYS ? pat[i] : shared, weights });
    if (!r) continue;
    const real = shareOf(steps, p.base ?? Math.round(inMonth.reduce((a, d) => a + d.fares - (d.kwh || 0) * rate * 100, 0)));
    res.push({ onCourse: r.usual.base >= (steps[shareOf(steps, base).step + 1]?.from ?? Infinity), missed: real.step <= shareOf(steps, base).step, inside: real.share >= r.low.pay && real.share <= r.high.pay, right: shareOf(steps, r.usual.base).step === real.step, off: real.share > 0 ? (r.usual.pay - real.share) / real.share : 0 });
  }
  if (!res.length) return null;
  return { on_day: onDay, drivers: res.length, in_range: res.filter((x) => x.inside).length, right_pct: res.filter((x) => x.right).length,
    on_course: res.filter((x) => x.onCourse).length, on_course_missed: res.filter((x) => x.onCourse && x.missed).length,
    typical_error_pct: Math.round(1000 * mid(res.map((x) => Math.abs(x.off)))) / 10, bias_pct: Math.round((1000 * res.reduce((a, x) => a + x.off, 0)) / res.length) / 10 };
}

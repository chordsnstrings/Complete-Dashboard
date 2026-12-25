/* HOW A TESLA'S OWN READING IS SAID, written once for Tesla health and the
   car page's Garage tab, so the two can never word the same reading two ways.
   ─────────────────────────────────────────────────────────────────────────
   Three rules hold everywhere here.

   1. A READING HAS THE CAR'S OWN TIME, AND AN OLD ONE SAYS SO BESIDE ITS
      FIGURES. Measured 2026-12-25 over 79 cars: the median reading was 3.1
      hours old, 27 were over a day and 21 over a week. "62%" from last
      Thursday drawn like "62%" from this morning is a false statement about
      now, so every cell below carries its own mark, not only the last column.

   2. THE RANGE HAS TWO AUTHORS AND BOTH ARE NAMED. The operator: "can we also
      predict the range from the battery?" Where the server has enough of this
      car's own readings (range.basis 'predicted') the figure is ours, Tesla's
      stands beside it, and the low and high travel with it. Where it does not
      ('tesla') the figure is Tesla's and the cell says why ours is missing.
      This file never works out a range: it only words the server's.

   3. A COLOURED STATE CARRIES ITS WORD, and what is not known says why. A
      missing figure is never 0 and never a bare dash.

   Everything returns markup from escaped parts, for a table cell or a tile. */
import { esc, fmt, money, countOf, dtStr, dayStr, dubaiDay } from './ui.js';
import { href } from './data.js';

export const cap1 = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const has = (v) => v != null && v !== '' && Number.isFinite(Number(v));
export const none = (why, title = null) => `<span class="ent-off"${title ? ` title="${esc(title)}"` : ''}>${esc(why)}</span>`;
const dim = (html) => `<div class="dim">${html}</div>`;

/* A Dubai day ('YYYY-MM-DD') read at noon, so no clock moves it to the day before. */
export const dayWord = (d) => (d ? dayStr(`${String(d).slice(0, 10)}T12:00:00Z`) : null);

/* ── age ──────────────────────────────────────────────────────────────── */
export function ageWords(h) {
  if (!has(h)) return null;
  const n = Math.max(0, Number(h));
  if (n < 1) { const m = Math.max(1, Math.round(n * 60)); return countOf(m, 'minute'); }
  if (n < 48) return countOf(Math.round(n), 'hour');
  return countOf(Math.floor(n / 24), 'day');
}
/* `fresh` is the server's verdict (24 hours). A car with a reading that is not
   fresh is old; a car with no reading at all is neither, it never answered. */
export const isOld = (c) => !!(c && c.read_at && !c.fresh);
export const oldMark = (c) => (isOld(c)
  ? `<div class="th-old">old reading, ${esc(ageWords(c.age_h) || 'over a day')} ago</div>` : '');
export const noReading = (c) => (c?.read_at ? 'not in its last reading' : 'never answered');

export function ageHtml(c) {
  if (!c.read_at) return none('Never answered', 'Tesla has no reading of this car for us yet.');
  const w = ageWords(c.age_h);
  return `<div class="th-age">${isOld(c) ? `<span class="th-old">old: ${esc(w || 'over a day')}</span>` : esc(w || 'age not given')}`
    + `${dim(esc(dtStr(c.read_at)))}</div>`;
}

/* ── the car itself ───────────────────────────────────────────────────── */
export const spec = (c) => [c.year, c.model || c.make].filter(Boolean).join(' ') || 'model not on file';
/* No plate yet: Tesla knows a car by its VIN, and only the last four are ours to show. */
export const carHtml = (c) => (c.plate
  ? `<a class="ent" href="${href('vehicle', c.plate, 'garage')}">${esc(c.plate)}</a>`
  : `<span class="ent-off">No plate yet</span>`);
export const carText = (c) => c.plate || `VIN ending ${c.vin_end || 'unknown'}`;
export const STATE_WORD = { online: 'awake', asleep: 'asleep', offline: 'offline' };

/* ── battery ──────────────────────────────────────────────────────────── */
export function batteryHtml(c) {
  const b = c.battery;
  if (!b || !has(b.level)) return none(noReading(c));
  const low = (c.needs || []).some((n) => n.code === 'battery_low');
  const more = [
    b.charging ? (c.fresh ? 'charging' : 'was charging then') : null,
    has(b.limit) ? `charges to ${fmt(b.limit)}%` : null,
  ].filter(Boolean);
  return `<span class="th-fig">${esc(fmt(b.level))}%</span>${low ? ' <span class="th-bad">low</span>' : ''}`
    + (more.length ? dim(esc(more.join(', '))) : '') + oldMark(c);
}

/* ── range: ours, and Tesla's beside it ───────────────────────────────── */
export const spanWords = (r) => (r && has(r.low_km) && has(r.high_km) ? `${fmt(r.low_km)} to ${fmt(r.high_km)} km` : null);
export function rangeHtml(c) {
  const r = c.range;
  const km = r && (has(r.km) ? r.km : r.tesla_km);
  if (!c.read_at) return none(noReading(c));
  if (!r || !has(km)) return none(r?.why || noReading(c));
  const teslas = has(r.tesla_km) ? `Tesla says ${fmt(r.tesla_km)} km` : 'Tesla gave no figure';
  if (r.basis === 'predicted') {
    const span = spanWords(r);
    const t = [span ? `Likely between ${span}` : null,
      has(r.samples) ? `from ${countOf(r.samples, 'drive')} of this car between charges` : null].filter(Boolean).join(', ')
      + (r.why ? `. ${r.why}` : '');
    return `<span class="th-fig"${t ? ` title="${esc(t)}"` : ''}>${esc(fmt(r.km))} km</span> <span class="dim">our prediction</span>`
      + dim(esc(teslas)) + oldMark(c);
  }
  return `<span class="th-fig">${esc(fmt(km))} km</span> <span class="dim">Tesla\u2019s figure</span>`
    + `<div class="dim"${r.why ? ` title="${esc(r.why)}"` : ''}>our prediction needs more readings</div>${oldMark(c)}`;
}

/* ── tyres: the four pressures, the low one in words ──────────────────── */
/* "Very low", never "low now": the same words stand beside a reading that is
   nine days old and on a day three weeks back. */
const WHEEL = { fl: 'front left', fr: 'front right', rl: 'rear left', rr: 'rear right' };
export function tyreWords(t) {
  if (!t) return [];
  const of = (w) => Object.keys(WHEEL).filter((k) => t[k]?.warn === w).map((k) => WHEEL[k]);
  const join = (a) => (a.length === 4 ? 'all four tyres' : a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0]);
  const hard = of('hard'); const soft = of('soft');
  return [hard.length ? { tone: 'bad', text: `${join(hard)} very low` } : null,
    soft.length ? { tone: 'soft', text: `${join(soft)} a little low` } : null,
    /* Tesla can warn without naming the wheel. */
    !hard.length && !soft.length && t.warn ? { tone: t.warn === 'hard' ? 'bad' : 'soft',
      text: t.warn === 'hard' ? 'a tyre is very low' : 'a tyre is a little low' } : null].filter(Boolean);
}
export function tyresHtml(c) {
  const t = c.tyres;
  const seen = t && Object.keys(WHEEL).some((k) => has(t[k]?.bar));
  if (!t || (!seen && !t.warn)) return none(noReading(c));
  const cell = (k) => {
    const w = t[k];
    return has(w?.bar) ? `<span class="${w.warn ? `th-w-${w.warn}` : ''}" title="${esc(`${cap1(WHEEL[k])}${w.warn ? `, ${w.warn === 'hard' ? 'very low' : 'a little low'}` : ''}`)}">${esc(fmt(w.bar, 1))}</span>`
      : `<span class="ent-off" title="${esc(`${cap1(WHEEL[k])}: no pressure given`)}">none</span>`;
  };
  return `<span class="th-tyres"><i>Front</i>${cell('fl')}${cell('fr')}<i>Rear</i>${cell('rl')}${cell('rr')}</span>`
    + tyreWords(t).map((w) => `<div class="${w.tone === 'bad' ? 'th-bad' : 'th-soft'}">${esc(w.text)}</div>`).join('') + oldMark(c);
}

/* ── warnings, warranty, service ──────────────────────────────────────── */
export function alertHtml(c) {
  if (!c.last_alert) return none('none in the last 30 days');
  return `${esc(c.last_alert.text || 'a warning with no words')}${dim(esc(dtStr(c.last_alert.at))
    + (c.alerts_24h ? `, ${esc(fmt(c.alerts_24h))} in 24 hours` : ''))}`;
}
/* Ended BY KILOMETRES where Tesla says it is over and its last day is still
   ahead: "ended" beside a date in 2028 reads as a mistake without the reason. */
export function warrantyWords(w, today = dubaiDay(), { km = true } = {}) {
  if (!w) return null;
  const until = [w.until_day ? dayWord(w.until_day) : null, has(w.until_km) && (km || !w.until_day) ? `${fmt(w.until_km)} km` : null].filter(Boolean).join(' or ');
  if (w.state === 'expired') {
    const byKm = w.until_day && String(w.until_day).slice(0, 10) > today;
    return { ended: true, text: `ended${byKm ? ' by kilometres' : ''}${w.ended_at ? ` on ${dayWord(dubaiDay(w.ended_at))}` : ''}` };
  }
  if (w.state === 'upcoming') return { ended: false, text: `starts later${until ? `, until ${until}` : ''}` };
  return { ended: false, text: until ? `until ${until}` : 'running, no end given' };
}
/* `km: false` in the fleet's table, where the limit is the same on every row
   and the car's own page gives it in full. */
export function warrantyHtml(c, { km = true } = {}) {
  const line = (label, w) => {
    const x = warrantyWords(w, dubaiDay(), { km });
    return x ? `<div${km ? '' : ' class="th-warr"'}>${esc(label)} <span class="${x.ended ? 'th-bad' : 'dim'}">${esc(x.text)}</span></div>` : '';
  };
  const out = line('Car', c.warranty?.basic) + line('Battery', c.warranty?.battery);
  return out || none('not given by Tesla');
}
export function serviceHtml(c, { gar = true } = {}) {
  const s = c.last_service;
  if (!s) return none('none on Tesla\u2019s record');
  const at = s.completed_at || s.at;
  return `${esc(at ? dtStr(at) : 'date not given')}${dim(esc([s.place, s.work].filter(Boolean).join(': ') || s.status || 'no detail given'))}`
    + (gar && has(s.cost) ? dim(esc(money(s.cost))) : '');
}

/* ── what a need is called ────────────────────────────────────────────── */
/* The heading a group of the same need stands under. The FACT on each car is
   the server's own sentence; this is only the heading, and a code nobody has
   named here still reads as words. */
const NEED = {
  tyre_hard: 'Tyre very low', tyre_soft: 'Tyre a little low', battery_low: 'Battery low', in_service: 'At Tesla, no visit recorded here',
  alert_service: 'The car asks for service', warranty_ending: 'Warranty ending', not_reporting: 'Not heard from', update_waiting: 'Update waiting',
};
export const needLabel = (code) => NEED[code] || cap1(String(code || 'other').replace(/_/g, ' '));

/* What stopped the reading, and what fixes it. Until 2026-12-25 this sent the
   reader to Settings to save a key by hand. Nobody can: Tesla refuses this
   server's network, and a job on GitHub leaves a new key here every four hours
   (.github/workflows/tesla-token.yml). So the fix is that job. */
export function teslaProblem(d) {
  const st = d?.status;
  if (!st || st === 'ok') return null;
  const kept = d.read_at ? ` These are the last readings, from ${dtStr(d.read_at)}.` : '';
  const said = {
    no_token: 'Tesla is not being read: we hold no working key. The GitHub job \u201cTesla token\u201d saves a new one every 4 hours. If this stays longer, run that job by hand.',
    refused: 'Tesla refused our key. The GitHub job \u201cTesla token\u201d saves a new one every 4 hours. If this stays longer, our access needs checking with Tesla.',
    never: 'No Tesla has been read yet. Readings appear after the next collection.',
    /* Neither our key nor its absence: Tesla is down, or the allowance is used
       up. Sending somebody to replace a key that works would be wrong. */
  }[st] || 'Tesla could not be read at the last try. It is tried again by itself.';
  return { text: said + kept, why: d.why || null };
}
/* The server sends the check only once it has tested its own predictions
   against drives that already happened (api/tesla_range.js backtest()); absent
   means nothing is said. That check is a MEDIAN, so it is worded as one: half
   the predictions were closer than this. "On average" is kept for a mean. */
export function rangeCheckWords(d) {
  const x = d?.range_check;
  if (x && typeof x === 'object' && has(x.median_error_pct)) {
    return `Half of our predictions were within ${fmt(x.median_error_pct, 1)}% of the real distance${has(x.stretches) ? `, over ${countOf(x.stretches, 'drive')}` : ''}.`;
  }
  const v = x == null ? null : typeof x === 'object' ? (x.off_pct ?? x.avg_off_pct ?? x.mean_abs_pct ?? x.pct) : x;
  if (!has(v)) return null;
  const n = typeof x === 'object' ? (x.checked ?? x.n ?? x.samples) : null;
  return `Our prediction was off by ${fmt(v, 1)}% on average${has(n) ? `, over ${countOf(n, 'check')}` : ''}.`;
}

/* Two days, side by side — and the cut that makes them comparable.
   ─────────────────────────────────────────────────────────────────────────
     #compare                     today against yesterday
     #compare/<a>                 that day against the one before it
     #compare/<a>/<b>             any two days
     …?cut=full                   both days in full, partial today included

   The one thing this page must not do is compare a seven-hour today against a
   twenty-four-hour yesterday and call the difference a fall. So the default is
   the LIKE-FOR-LIKE cut: both days counted up to the same Dubai minute, which
   when one of them is today is the minute its bookings were last collected. The
   cut is named once, beside the heading.

   Rebuilt 2026-12-25 to the approved mockup (docs/MASTER-PLAN.md stage 1; the
   audit's 11 issues on this screen):

   1. THE MONEY LEADS. The page had no money tile: Gross Revenue stood only per
      platform, lower down. The figure is the hour chart's own
      (revenue_basis.revenue_by_cut), so tile, chart and header strip agree.
   2. ONE FIGURE PER TILE. "461 vs 513, +1.6 points better" set a rate's arrow
      on a count that fell by 52. Trips Completed and Completion Rate are two.
   3. THE TWO DAYS STAND IN ONE CHART, a pair of bars per hour, four measures
      in a 2×2 grid, in place of eight charts one above the other.
   4. The tracker is not a platform: its row left the platform table for the
      collection check, and the platform table has a total.
   5. Ten who took fewer and ten who took more, with totals; the arrows on a
      person's row carry no "better" or "worse", because a day off is neither.
      Every driver and every column is still one click away.
   6. Late sources are named in words, with what each brings and whether these
      two days are affected.
   7. ONE LINE SAYS HOW FAR BEHIND, THE OTHER SAYS WHERE. The line under the
      title and At a glance both gave the two days' bookings and the same
      percentage; At a glance now says which platform the change came from.

   WHO STOPPED. A driver who worked yesterday and has not appeared today is the
   most actionable row here, and a plain join would have dropped them: they come
   back as a row with a zero. */
import { pairBars, fmt, empty, isToday } from './charts.js';
import { el, esc, panel, dayField, loading, tableFrom, entity, money, dayStr, plural, countOf, sourceLabel, verdict, signed, andList,
  UBER_FARE_WHY, swatch, glance, secHead, absenceBand, pageFoot, chanChip, legendHtml, foldRows, dtStr, feedsBring } from './ui.js';
import { href, parseHash, qChan, currentGen, alive, state } from './data.js';
import { dubaiDay, dubaiClock, TZ } from './tz.js';
import { withheldSentence } from './access_model.js';
import { answer } from './answers.js';
import { T, OPS } from './terms.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/* Today in DUBAI, from the shared helper — not from the viewer's clock and not
   from UTC. Somebody opening this page at 02:00 Dubai is looking at a day that
   UTC still calls yesterday. */
const dubaiToday = () => dubaiDay();
/* Day arithmetic anchored at NOON: subtracting 24h from midnight lands on the
   wrong side of the boundary the moment an offset is involved. */
const before = (d) => dubaiDay(new Date(new Date(`${d}T12:00:00Z`).getTime() - 864e5));

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const hhmm = (ts) => {
  const d = ts ? new Date(ts) : null;
  if (!d || Number.isNaN(d.getTime())) return '\u2014';
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
};
const hrs = (m) => (num(m) == null ? '\u2014' : `${fmt(Number(m) / 60, 1)} h`);
const hh = (h) => `${String(h).padStart(2, '0')}:00`;
const pctOf = (x, y) => (num(y) ? ((Number(x) - Number(y)) / Number(y)) * 100 : null);
const rate = (x, n) => (num(n) ? (Number(x) / Number(n)) * 100 : null);

/* A change on a person's or a platform's row: which way and how much, in ink.
   Colour and "better" are kept for the fleet's own totals. Nothing where a
   side was not measured: a driver's waiting time is null below two bookings,
   and "— vs —, no change" called two unmeasured figures equal. */
const step = (now, then, { f = (v) => fmt(v), d = 0 } = {}) => {
  if (num(now) == null || num(then) == null) return '';
  const v = Number((Number(now) - Number(then)).toFixed(d));
  return v ? `<span class="cmp-step">${v > 0 ? '▲' : '▼'} ${f(Math.abs(v))}</span>` : '<span class="cmp-step dim">no change</span>';
};
const vs = (x, y) => `${x} <span class="dim">vs ${y}</span>`;

/* The booking platform a source feeds: a late one that still delivered
   bookings is working in part, and the check says so. */
const PLATFORM_OF = new Set(['uber', 'bolt', 'yango', 'hotel']);
/* The feeds these two days' bookings and revenue come from. Under a platform
   chip only that platform's: a late Bolt takes nothing from Uber's days. */
const countsHere = (source) => {
  const s = String(source).toLowerCase(), plat = s === 'uber_transactions' ? 'uber' : s;
  return PLATFORM_OF.has(plat) && (!state.platform || state.platform === plat);
};
/* A source with no complete run in a day. */
const isLate = (r) => !r.last_ok || Date.now() - new Date(r.last_ok).getTime() > 864e5;

/* THE CUT IS WHERE TODAY'S BOOKINGS STOP, not where the clock is.
   The server cuts both days at the clock, rounded up to the quarter hour, but
   bookings arrive on a run every thirty minutes. Measured 2026-12-25 at 12:13
   Dubai: today held nothing after the 12:01 run, while yesterday was counted
   to 12:15, eleven bookings and AED 413.75 that today could not have had. The
   page read −18.8% where the same minutes give −13.3%, and the error grows to
   half an hour of work before each run. So the page asks again at the minute
   of the last run, which the first answer carries. Null when that run was not
   today: then nothing says where today stops. */
const collectedTo = (p) => {
  const run = (p.collectors || []).find((r) => String(r.source).toLowerCase() === (state.platform || 'uber'))?.last_run;
  const at = run ? new Date(run) : null;
  if (!at || Number.isNaN(at.getTime()) || dubaiDay(at) !== dubaiToday()) return null;
  const c = dubaiClock(at);
  return c.hour * 60 + c.minute;
};

function toolbarPicks(bar, a, b, cut) {
  const keep = cut === 'full' ? { cut: 'full' } : null;
  const pick = (label, value, to) => {
    const w = el('label', 'pick', `<span>${esc(label)}</span>`);
    const i = el('input');
    i.type = 'date'; i.value = value; i.max = dubaiToday();
    i.onchange = () => { if (DAY.test(i.value)) location.hash = to(i.value); };
    w.append(dayField(i));
    return w;
  };
  const btn = (words, to) => { const x = el('a', 'btn', esc(words)); x.href = to; bar.append(x); return x; };
  bar.append(pick('Day', a, (v) => href('compare', v, b, keep)), pick('Against', b, (v) => href('compare', a, v, keep)));
  btn('Swap the two days', href('compare', b, a, keep));
  btn('Today vs yesterday', href('compare', dubaiToday(), before(dubaiToday())));
}

const NOW_MIN = () => { const c = dubaiClock(); return c.hour * 60 + c.minute; };
/* Has this hour happened yet on this side? One the live day has not reached is
   drawn as an outline, never as a bar of zero; so is the hour the cut stands
   in while it is still empty, because a cut at 12:01 leaves 12:00 a minute. */
const reachedHour = (p, key, h, nowMin) => !(p.is_today[key] && (h.past_cut || h.hour * 60 > nowMin
  || ((h.hour + 1) * 60 > p.cut_minutes && !Number(h[key]))));

/* One measure, both days, a pair of bars per hour. */
function hourPair(pnl, p, days, { ka, kb, noun, valueFmt, axisFmt, est = null, estNote }) {
  const host = pnl.body;
  host.innerHTML = '';
  /* An answer saved before the server counted this measure by the hour. */
  if (!(p.hours || []).some((h) => ka in h)) {
    empty(host, 'This answer was saved before the server counted this hour by hour. Reload the page to fetch a fresh one.');
    return;
  }
  const hs = p.hours.filter((h) => h[ka] || h[kb]);
  if (!hs.length) { empty(host, `No ${noun} on either day.`); return; }
  const now = NOW_MIN();
  pairBars(host, p.hours.map((h) => ({ x: hh(h.hour), a: h[ka], b: h[kb],
    gapA: !reachedHour(p, 'a', h, now), gapB: !reachedHour(p, 'b', h, now),
    estA: est ? Number(h[`a_${est}`]) > 0 : false, estB: est ? Number(h[`b_${est}`]) > 0 : false })), {
    names: days.names, label: noun, valueFmt, axisFmt, gapLabel: 'not reached yet', estNote,
    aria: `${noun} each hour, ${days.names[0]} and ${days.names[1]}`,
    onClick: (_d, side) => { location.hash = href('day', side === 'a' ? days.a : days.b); } });
  const top = (k) => hs.reduce((m, h) => (Number(h[k] || 0) > Number(m?.[k] || 0) ? h : m), null);
  const f = valueFmt || ((v) => fmt(v));
  const ta = top(ka), tb = top(kb);
  host.append(el('p', 'cap', esc(`Busiest hour: ${[ta ? `${hh(ta.hour)} ${days.names[0]} (${f(ta[ka])})` : null,
    tb ? `${hh(tb.hour)} ${days.names[1]} (${f(tb[kb])})` : null].filter(Boolean).join(', ')}.`)));
}

/* What the revenue figure holds for one day, in words: on record, plus an
   estimate for finished rides whose price has not arrived. The rides WAITING
   for a price are counted, not every booking without one: a cancellation that
   took no fee will never be priced. */
function revenueWords(name, x) {
  if (!x) return '';
  const est = num(x.estimated_by_cut) ? `${money(x.on_record_by_cut)} on record and ${money(x.estimated_by_cut)} estimated for `
    + `${andList((x.parts || []).map((r) => `${fmt(r.waiting ?? r.pending)} finished ${sourceLabel(r.platform)} ${plural(r.waiting ?? r.pending, 'ride')} not priced yet`
      /* Said in words because neither count times the rate is the figure: the
         platform's whole day is valued per booking, less what is on record. */
      + (num(r.per_booking) == null ? '' : ` (all its bookings at ${money(r.per_booking)} each, the average of ${countOf(r.days, 'settled day')}, less what is on record)`))) || 'rides not priced yet'}` : null;
  const unv = num(x.unvalued_bookings) ? `${countOf(x.unvalued_bookings, 'booking')} on ${andList((x.unvalued_platforms || []).map(sourceLabel))} `
    + `${plural(x.unvalued_bookings, 'has', 'have')} no price and nothing to estimate from, so ${plural(x.unvalued_bookings, 'it adds', 'they add')} nothing` : null;
  return [est, unv].some(Boolean) ? `${name}: ${[est, unv].filter(Boolean).join('; ')}.` : '';
}

/* The tracker's trips are not bookings, and it is not a platform. */
const bookingRows = (p) => (p.platforms || []).filter((r) => String(r.platform).toLowerCase() !== 'fms');

/* WHERE THE CHANGE CAME FROM: the platform that moved furthest the way the
   total moved, and what the rest did, so the two add up to the total in the
   line under the title. One platform on screen has no such split, and then it
   is bookings per driver, which no tile carries. */
function whereFrom(p, names) {
  const rows = bookingRows(p).map((r) => ({ who: sourceLabel(r.platform), d: (num(r.a.n) || 0) - (num(r.b.n) || 0) }));
  const all = rows.reduce((x, r) => x + r.d, 0);
  const words = (d) => `${fmt(Math.abs(d))} ${d < 0 ? 'fewer' : 'more'}`;
  if (rows.length > 1) {
    const top = rows.reduce((x, r) => { const w = (y) => (all ? Math.sign(all) * y.d : Math.abs(y.d)); return w(r) > w(x) ? r : x; });
    if (!top.d) return { claim: 'Every platform took as many bookings on one day as on the other', figure: '0', unit: 'bookings apart' };
    const rest = all - top.d;
    return { claim: `${top.who} took ${words(top.d)} ${plural(Math.abs(top.d), 'booking')} than ${names[1]}; the other platforms together took ${rest ? words(rest) : 'the same number'}`,
      figure: signed(top.d), unit: `${top.who} bookings vs ${names[1]}` };
  }
  const each = (t) => (num(t.drivers) ? Number(t.bookings) / Number(t.drivers) : null);
  const x = each(p.totals.a), y = each(p.totals.b);
  if (x == null || y == null) return null;
  return { claim: `${countOf(p.totals.a.drivers, 'driver')} took ${fmt(x, 1)} bookings each ${names[0]}, against ${fmt(y, 1)} each from ${fmt(p.totals.b.drivers)} ${names[1]}`,
    figure: fmt(x, 1), unit: 'bookings a driver' };
}

function platformTable(host, p, names, rb) {
  host.innerHTML = '';
  const rows = bookingRows(p);
  if (!rows.length) { empty(host, 'No booking on either day.'); return; }
  const flat = rows.map((r) => ({ platform: r.platform, na: r.a.n, nb: r.b.n, ca: r.a.cancelled, cb: r.b.cancelled, ga: r.a.fares, gb: r.b.fares,
    d: r.a.n - r.b.n }));
  const sum = (k) => flat.reduce((x, r) => x + (num(r[k]) || 0), 0);
  const m = (v) => (num(v) == null ? '<span class="dim" title="no booking here has a price yet">\u2014</span>' : money(v));
  const col = (key, label, render) => ({ key, label, num: true, render });
  const est = num(rb.a?.estimated_by_cut) || num(rb.b?.estimated_by_cut);
  host.append(tableFrom(flat, [
    { label: 'Platform', key: 'platform', render: (r) => `<span class="chn">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>` },
    col('na', `Bookings, ${names[0]}`, (r) => fmt(r.na)), col('nb', `Bookings, ${names[1]}`, (r) => fmt(r.nb)),
    col('d', 'Change', (r) => step(r.na, r.nb)),
    col('ca', `Cancelled, ${names[0]}`, (r) => fmt(r.ca)), col('cb', `Cancelled, ${names[1]}`, (r) => fmt(r.cb)),
    col('ga', `${T.GROSS_REVENUE}, ${names[0]}`, (r) => m(r.ga)), col('gb', `${T.GROSS_REVENUE}, ${names[1]}`, (r) => m(r.gb)),
  ], { sortable: true, sortId: 'cmp-plat', cards: true, cardLead: 'platform', foot: [
    { label: 'Total', na: fmt(sum('na')), nb: fmt(sum('nb')), d: step(sum('na'), sum('nb')), ca: fmt(sum('ca')), cb: fmt(sum('cb')),
      ga: m(sum('ga')), gb: m(sum('gb')) },
    est ? { label: 'With the estimate', ga: m(rb.a?.revenue_by_cut), gb: m(rb.b?.revenue_by_cut) } : null] }));
  /* An older day's Uber bookings carry no fare; what is on record is the
     fleet's share from Uber's statement or the imported ledger. That is money
     after commission, so it is said beside the table and never put under Gross
     Revenue. */
  const paid = rows.flatMap((r) => [['a', names[0]], ['b', names[1]]].map(([k, day]) => {
    const x = r[k], v = num(x.paid) ?? num(x.statement_net);
    return num(x.fares) == null && v != null ? `${sourceLabel(r.platform)}, ${day}: no fares on record; ${money(v)} reached the fleet after commission, from `
      + `${num(x.paid) != null ? 'its statement' : 'the imported ledger'}.` : null;
  })).filter(Boolean);
  if (paid.length) host.append(el('p', 'cap', esc(paid.join(' '))));
}

/* Ten who took fewer, ten who took more, each with its total. */
function driverTables(down, up, all, ds, names, partial, days) {
  const cols = [
    { label: 'Driver', key: 'driver_name', render: (r) => entity('performer', r.driver_ext_id, r.driver_name || r.pk) },
    { label: names[0][0].toUpperCase() + names[0].slice(1), key: 'na', num: true, render: (r) => (r.worked_a ? fmt(r.a.bookings) : `<span class="dim">${partial ? 'not out yet' : 'not out'}</span>`) },
    { label: names[1][0].toUpperCase() + names[1].slice(1), key: 'nb', num: true, render: (r) => (r.worked_b ? fmt(r.b.bookings) : '<span class="dim">not out</span>') },
    { label: 'Change', key: 'd_bookings', num: true, render: (r) => step(r.a.bookings, r.b.bookings) },
    { label: OPS.HOURS_ON_TRIP, key: 'd_on_trip_min', num: true, render: (r) => vs(hrs(r.a.on_trip_min), hrs(r.b.on_trip_min)) },
  ];
  const draw = (host, rows, none) => {
    host.innerHTML = '';
    if (!rows.length) { empty(host, none); return; }
    const s = (side, k) => rows.reduce((x, r) => x + (num(r[side][k]) || 0), 0);
    /* No row here was measured that day: the total is a dash, as each row is. */
    const time = (side) => hrs(rows.some((r) => num(r[side].on_trip_min) != null) ? s(side, 'on_trip_min') : null);
    foldRows(host, tableFrom(rows.map((r) => ({ ...r, na: r.a.bookings, nb: r.b.bookings })), cols, { sortable: true, sortId: 'cmp-moved', cards: true, cardLead: 'driver_name',
      foot: { label: rows.length > 1 ? `All ${fmt(rows.length)}` : 'Total', na: fmt(s('a', 'bookings')), nb: fmt(s('b', 'bookings')), d_bookings: step(s('a', 'bookings'), s('b', 'bookings')),
        d_on_trip_min: vs(time('a'), time('b')) } }),
    { shown: 10, total: rows.length, noun: 'driver', key: 'cmp-moved' });
  };
  const by = (sgn) => ds.filter((r) => sgn * r.d_bookings > 0).sort((x, y) => sgn * (y.d_bookings - x.d_bookings));
  draw(down, by(-1), 'Nobody took fewer bookings.');
  draw(up, by(1), 'Nobody took more bookings.');
  const det = el('details', 'fold');
  det.innerHTML = `<summary>${fmt(ds.length)} drivers, every column</summary>`;
  /* Drawn when it is opened: a hundred rows of nine columns nobody asked for
     were most of this page's 7,600 pixels. */
  det.addEventListener('toggle', () => {
    if (!det.open || det.querySelector('table')) return;
    det.append(tableFrom(ds, [
      { label: 'Driver', key: 'driver_name', render: (r) => entity('performer', r.driver_ext_id, r.driver_name || r.pk) },
      { label: 'Bookings', key: 'd_bookings', num: true, render: (r) => `${vs(fmt(r.a.bookings), fmt(r.b.bookings))} ${step(r.a.bookings, r.b.bookings)}` },
      { label: 'Distance (km)', key: 'd_km', num: true, render: (r) => vs(fmt(r.a.km), fmt(r.b.km)) },
      { label: OPS.HOURS_ON_TRIP, key: 'd_on_trip_min', num: true, render: (r) => vs(hrs(r.a.on_trip_min), hrs(r.b.on_trip_min)) },
      /* Summed gap by gap, not elapsed minus time with a passenger: the two
         differ wherever bookings overlap, and here they overlap often. */
      { label: 'Wait between trips', key: 'd_wait_min', num: true,
        render: (r) => `${vs(hrs(r.a.wait_min), hrs(r.b.wait_min))} ${step(r.a.wait_min, r.b.wait_min, { f: (v) => hrs(v) })}` },
      { label: 'First booking', key: 'first', num: true, sortValue: (r) => r.a.first_trip || null, render: (r) => vs(hhmm(r.a.first_trip), hhmm(r.b.first_trip)) },
      { label: 'Cancelled', key: 'cancelled', num: true, sortValue: (r) => r.a.cancelled, render: (r) => vs(fmt(r.a.cancelled), fmt(r.b.cancelled)) },
      { label: 'Platforms', key: 'platforms', render: (r) => (r.platforms || []).map((x) => chanChip(x, { tone: null })).join(' ') || '\u2014' },
      { label: 'Car', key: 'plates', render: (r) => (r.plates || []).map((x) => entity('vehicle', x, x)).join(', ') || '\u2014' },
    ], { sortable: true, sortId: 'cmp', compact: true, onRow: (r) => (r.driver_ext_id ? href('performer', r.driver_ext_id) : null) }));
  });
  all.innerHTML = '';
  if (ds.length) all.append(det);
}

/* Who is out on one of the days and not the other: the rows worth a call. */
function rosterLists(host, p, names, partial) {
  host.innerHTML = '';
  const list = (title, rows, none) => {
    const h = el('div', 'half');
    h.append(el('h4', null, esc(`${title}: ${fmt(rows.length)}`)));
    h.append(rows.length ? el('p', null, rows.map((r) => (r.driver_ext_id
      ? `<a class="ent" href="${href('performer', r.driver_ext_id)}">${esc(r.driver_name || r.driver_ext_id)}</a>` : esc(r.driver_name || '\u2014'))
      + ` <span class="dim">${countOf(r.bookings, 'booking')}${(r.plates || []).length ? `, ${esc((r.plates || []).join(', '))}` : ''}</span>`).join('; '))
      : el('p', 'cap', esc(none)));
    host.append(h);
  };
  list(`Out ${names[1]}, not ${partial && p.is_today.a ? 'yet ' : ''}${names[0]}`, p.stopped, `Everybody who drove ${names[1]} has driven ${names[0]}.`);
  list(`Out ${names[0]}, not ${names[1]}`, p.started, `Nobody drove ${names[0]} who had not driven ${names[1]}.`);
}

/* Was everything collected? A quiet day and an uncollected day look the same on
   every chart above. */
function collection(host, p, names) {
  host.innerHTML = '';
  const cols = p.collectors || [];
  if (!cols.length) { empty(host, 'No collector run on record.'); return; }
  const late = cols.filter(isLate);
  const n = (plat) => (p.platforms || []).find((r) => String(r.platform).toLowerCase() === plat);
  const effect = (r) => {
    const s = String(r.source).toLowerCase(), got = PLATFORM_OF.has(s) ? n(s)?.a?.n : null;
    if (PLATFORM_OF.has(s) && !countsHere(s)) return `No: this page shows ${sourceLabel(state.platform)} only`;
    if (got) return `Working in part: ${countOf(got, 'booking')} arrived ${names[0]}`;
    if (s === 'cabman') return 'No: bookings and revenue do not come from it';
    if (s === 'fms') return 'Only the tracker trips below';
    return countsHere(s) ? 'Yes: these two days may be missing work' : 'No';
  };
  if (late.length) {
    host.append(tableFrom(late, [
      { label: 'Source', key: 'source', render: (r) => esc(sourceLabel(r.source)) },
      { label: 'What it brings', key: 'brings', render: (r) => esc(andList(feedsBring([String(r.source).toLowerCase()])) || '\u2014') },
      { label: 'Last complete run', key: 'last_ok', render: (r) => `<span class="cmp-stale">${r.last_ok ? esc(dtStr(r.last_ok)) : 'never'}</span>` },
      { label: 'Does it change these figures?', key: 'effect', render: (r) => esc(effect(r)) },
    ], { cards: true, cardLead: 'source' }));
  }
  const t = p.totals;
  const say = (html) => host.append(el('p', 'cap', html));
  say(esc(`${late.length ? `The other ${fmt(cols.length - late.length)} of ${countOf(cols.length, 'source')}` : `All ${countOf(cols.length, 'source')}`} finished a run in the last day.`));
  /* Two counts on one screen, "4 sources" here and "8 of 17 need attention" at
     the top (2026-12-25), and neither wrong: the top counts any part of any
     run that failed, however recent; this table counts age. So it says so. */
  say(`\u201cNeed attention\u201d at the top counts runs that failed in part, not age: <a class="lnk" href="${href('sources')}">every run</a>.`);
  /* Under a chip the server leaves the tracker out, and "0" would be a count
     nobody made. */
  if (!state.platform) say(esc(`Tracker trips (GPS): ${fmt(t.a.telematics)} ${names[0]}, ${fmt(t.b.telematics)} ${names[1]}.`));
}

export async function renderCompare(root, aParam, bParam) {
  const gen = currentGen();
  const a = DAY.test(aParam || '') ? aParam : dubaiToday();
  const b = DAY.test(bParam || '') ? bParam : before(a);
  const cut = parseHash().cut === 'full' ? 'full' : 'auto';
  /* "today" and "yesterday" where that is what they are, the dates otherwise. */
  const names = isToday(a) && b === before(a) ? ['today', 'yesterday'] : [dayStr(`${a}T12:00:00Z`), dayStr(`${b}T12:00:00Z`)];

  const bar = el('div', 'toolbar'); root.append(bar);
  const band = el('section', 'cband');
  const head = secHead('00', 'At a glance', `${dayStr(a)} against ${dayStr(b)}`);
  const vHost = el('div'), tiles = el('div'), basis = el('div', 'cmp-basis');
  band.append(head, vHost, tiles, basis);
  root.append(band);
  const platP = panel('By platform', null, 'cmp-channel');
  const hoursP = panel('Hour by hour, both days', null, 'cmp-hours');
  root.append(platP.panel, hoursP.panel);
  const g4 = el('div', 'grid g2'); root.append(g4);
  const hourP = panel('Bookings', null, 'cmp-h-bookings');
  const revP = panel(T.GROSS_REVENUE, null, 'cmp-h-revenue');
  const cancP = panel('Bookings cancelled', null, 'cmp-h-cancel');
  const peopleP = panel('Active Drivers', null, 'cmp-h-people');
  g4.append(hourP.panel, revP.panel, cancP.panel, peopleP.panel);
  const g2 = el('div', 'grid g2'); root.append(g2);
  const downP = panel('Drivers with fewer bookings', null, 'cmp-down'), upP = panel('Drivers with more bookings', null, 'cmp-up');
  g2.append(downP.panel, upP.panel);
  const allHost = el('div'); root.append(allHost);
  const rosterP = panel('Who is out', null, 'cmp-roster');
  const freshP = panel('Was everything collected?', null, 'cmp-fresh');
  const absHost = el('div');
  root.append(rosterP.panel, freshP.panel, absHost);
  [tiles, hourP.body, cancP.body, peopleP.body, revP.body, downP.body, upP.body, platP.body, rosterP.body, freshP.body].forEach((x) => loading(x));
  toolbarPicks(bar, a, b, cut);

  let p = await qChan('/api/compare', { a, b, cut });
  if (!alive(gen)) return;
  const until = cut === 'auto' && (p.is_today.a || p.is_today.b) ? collectedTo(p) : null;
  if (until != null && until < p.cut_minutes) {
    p = await qChan('/api/compare', { a, b, cut: String(until) }).catch(() => p);
    if (!alive(gen)) return;
  }
  /* The late sources that can make one of these days look thinner than it was;
     a late photo feed cannot, and the line under the title counted it. */
  const short = (p.collectors || []).filter((r) => isLate(r) && countsHere(r.source));
  answer(root, 'compare', { p, a, b, short });
  const A = p.totals.a, B = p.totals.b;
  const partial = p.cut_minutes < 1440;
  const rb = p.revenue_basis || {};
  const days = { a, b, names };
  head.querySelector('.sechd-note').textContent = partial
    ? `Both days to ${p.cut_label} Dubai${p.cut_minutes === until ? ', when bookings were last collected' : ''}` : 'Both days in full';
  const toggle = el('a', 'btn', partial ? 'Compare whole days' : 'Compare to the same time of day');
  toggle.href = partial ? href('compare', a, b, { cut: 'full' }) : href('compare', a, b);
  bar.append(toggle);

  /* ── 00 ──────────────────────────────────────────────────────────────── */
  /* No booking priced and nothing estimated is no figure, not AED 0.00. */
  const gross = (r, t) => { const v = num(r?.revenue_by_cut) ?? num(t.fares); return v === 0 && !num(t.priced) ? null : v; };
  const ga = gross(rb.a, A), gb = gross(rb.b, B);
  const est = !!(num(rb.a?.estimated_by_cut) || num(rb.b?.estimated_by_cut));
  const held = p._withheld?.REV;
  const move = pctOf(A.bookings, B.bookings);
  const cap1 = (s) => s[0].toUpperCase() + s.slice(1);
  const from = whereFrom(p, names);
  if (from) verdict(vHost, { ...from, tone: move != null && move <= -15 ? 'warn' : null, sub: null });

  const of = `vs ${names[1]}`;
  const change = (x, y, o = {}) => { const v = pctOf(x, y); return v == null ? {} : { delta: { value: v, unit: '%', of, d: 1, ...o } }; };
  const points = (x, y, o = {}) => (x == null || y == null ? {} : { delta: { value: x - y, unit: 'points', of, d: 1, ...o } });
  const none = 'no booking to take a rate of';
  const compA = rate(A.completed, A.bookings), compB = rate(B.completed, B.bookings);
  const cancA = rate(A.cancelled, A.bookings), cancB = rate(B.cancelled, B.bookings);
  const full = partial && num(p.full_day?.b?.bookings) != null ? `; all day ${names[1]} ${fmt(p.full_day.b.bookings)}` : '';
  /* How much of each side has a price: a side with fewer priced reads low.
     The counts behind the two shares are in "What is not known". */
  const share = (t) => (num(t.bookings) && num(t.priced) != null ? `${fmt(rate(t.priced, t.bookings), 0)}%` : null);
  const priced = share(A) == null ? null : `${gb == null || share(B) == null ? share(A) : `${share(A)} vs ${share(B)}`} priced`;
  glance(tiles, [
    ga == null ? { label: T.GROSS_REVENUE, key: 'gross', hero: true, na: held != null ? withheldSentence('REV', { level: held === 'A' ? 'A' : '' }) : 'no booking here has a price yet' }
      : { label: `${T.GROSS_REVENUE}${est ? ' (est.)' : ''}`, key: 'gross', hero: true, value: money(ga), sub: [gb == null ? null : `vs ${money(gb)}`, priced].filter(Boolean).join('; '), ...change(ga, gb) },
    { label: 'Bookings', key: 'bookings', value: fmt(A.bookings), sub: `vs ${fmt(B.bookings)}${full}`, ...change(A.bookings, B.bookings) },
    { label: 'Trips Completed', key: 'completed', value: fmt(A.completed), sub: `vs ${fmt(B.completed)}`, ...change(A.completed, B.completed) },
    { label: 'Completion Rate', key: 'completion', ...(compA == null ? { na: none } : { value: `${fmt(compA, 1)}%`, sub: compB == null ? null : `vs ${fmt(compB, 1)}%`, ...points(compA, compB) }) },
    { label: 'Cancellation Rate', key: 'cancel', ...(cancA == null ? { na: none } : { value: `${fmt(cancA, 1)}%`,
      sub: `${fmt(A.cancelled)} vs ${fmt(B.cancelled)} cancelled`, ...points(cancA, cancB, { invert: true }) }) },
    { label: 'Active Drivers', key: 'drivers', value: fmt(A.drivers), sub: `vs ${fmt(B.drivers)}`, ...change(A.drivers, B.drivers) },
    { label: OPS.HOURS_ON_TRIP, key: 'ontrip', ...(num(A.on_trip_min) == null ? { na: 'no booking here reports when it ended' }
      : { value: hrs(A.on_trip_min), sub: `vs ${hrs(B.on_trip_min)}`, ...change(A.on_trip_min, B.on_trip_min) }) },
    { label: 'Distance (km)', key: 'km', ...(num(A.km) == null ? { na: 'no booking here carries a distance' }
      : { value: fmt(A.km), sub: `vs ${fmt(B.km)}`, ...change(A.km, B.km) }) },
  ]);
  const says = [revenueWords(cap1(names[0]), rb.a), revenueWords(cap1(names[1]), rb.b)].filter(Boolean).join(' ');
  if (says) basis.append(el('p', 'cap', esc(says)));

  /* ── the table, the hours, the people ────────────────────────────────── */
  platformTable(platP.body, p, names, rb);
  hoursP.body.innerHTML = legendHtml([['lg-ink', cap1(names[0])], ['lg-grey', cap1(names[1])],
    p.is_today.a || p.is_today.b ? ['lg-now', 'Hour not reached yet'] : null,
    (p.hours || []).some((h) => h.a_estimated > 0 || h.b_estimated > 0) ? ['lg-hatch', 'Holds an estimate'] : null]);
  hourPair(hourP, p, days, { ka: 'a', kb: 'b', noun: 'bookings' });
  hourPair(cancP, p, days, { ka: 'a_cancelled', kb: 'b_cancelled', noun: 'cancellations' });
  /* A person counts once in an hour however many accounts they drive under, in
     every hour they took a booking, so the hours add up to more than the day. */
  hourPair(peopleP, p, days, { ka: 'a_drivers', kb: 'b_drivers', noun: 'active drivers' });
  peopleP.body.insertAdjacentHTML('beforeend', `<p class="cap">Counted from bookings taken. <a class="lnk" href="${href('online-hours', a)}">Who was online on Uber</a>.</p>`);
  if (held != null && (p.hours || []).every((h) => h.a_revenue == null && h.b_revenue == null)) {
    empty(revP.body, withheldSentence('REV', { level: held === 'A' ? 'A' : '' }));
  } else {
    hourPair(revP, p, days, { ka: 'a_revenue', kb: 'b_revenue', noun: 'gross revenue', valueFmt: (v) => money(v), axisFmt: (v) => fmt(v),
      est: 'estimated', estNote: 'part of it is an estimate for rides not priced yet' });
  }
  driverTables(downP.body, upP.body, allHost, p.drivers || [], names, partial && p.is_today.a, days);
  rosterLists(rosterP.body, p, names, partial);
  collection(freshP.body, p, names);

  /* ── † ───────────────────────────────────────────────────────────────── */
  const now = NOW_MIN();
  const unreached = (p.hours || []).filter((h) => !reachedHour(p, 'a', h, now) || !reachedHour(p, 'b', h, now)).length;
  absenceBand(absHost, [
    { label: `Bookings priced ${names[0]}`, hl: true, fig: `${fmt(A.priced)} of ${fmt(A.bookings)}`,
      why: `${fmt(B.priced)} of ${fmt(B.bookings)} ${names[1]}. ${UBER_FARE_WHY}, so the newest Uber bookings are priced last.` },
    unreached ? { label: 'Hours not reached yet', fig: countOf(unreached, 'hour'),
      why: 'They are drawn as outlines, never as zero, and the tiles stop at the same minute on both days.' } : null,
    { label: 'Whether a driver has left', fig: null, none: 'Not known',
      why: `${countOf(p.stopped.length, 'person', 'people')} drove ${names[1]} and not ${partial ? 'yet ' : ''}${names[0]}. A day off, a late start and leaving look the same here.` },
  ], { name: 'What is not known, and why', note: null });
  pageFoot({ colophon: [`${dayStr(a)} against ${dayStr(b)}`, partial ? 'both days to the same minute' : 'both days in full'] }, root);
}

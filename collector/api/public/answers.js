/* ══ THE ANSWER LINE AND THE ACT-ON STRIP — the rules, one per page ═══════════
   The second half of FOCUS (HANDOFF 0.9; docs/AUDIT.md "Verbosity"; FIX-STATUS
   ANS, where every rule below is written out for the operator to review). The
   component that draws the result is answerline.js; this file decides every
   word of it.

   WHAT A RULE IS. A pure function of the data the page has ALREADY fetched —
   the page calls answer(view, key, data) at the point where that data is in
   hand, so a rule can never cause a request (the page's request count is
   unchanged; test/answers.test.mjs reads every page's hook for it). It returns
   either

     { text, basis, acts: [{ text, href, to }], none }   the page's answer, or
     { absent, basis, acts }                             why there is none.

   THE RULES EVERY RULE KEEPS (the task as set, 2026-11-12):
     · ONE line — a sentence answering the page's own question, with the
       figure that decides it, in the house's formatting (money to the fils,
       counts with separators, a true minus);
     · it states its BASIS — what it was computed from, and over what window;
     · when it cannot be computed it is ABSENT, with the TRUE reason: the
       server's own sentence where the server gave one (`why`, `absent`,
       `uncovered.reason`), the page's own failure sentence where the call
       failed — never a guess, and never a zero standing in for an unknown;
     · an ACT is something to do, not a restatement: at most three, ranked,
       each a link to where it is done — another page, a cohort list
       (#cohort/<key>, the same predicate the page's tile uses), or a panel
       further down this page (`to`: the panel's key, ui.js panel()'s
       data-panel, or its heading; answerline.js findTarget);
     · when nothing fired, `none` says what was checked, so "nothing to act on"
       is a finding with a basis, not a blank — and it names ONLY the checks
       that were actually made. A check whose data did not arrive (a call that
       failed, a count still in flight, a field withheld from the reader's
       role) is left out of it, and where nothing could be checked there is no
       `none` at all. The independent review of 2026-11-12 found the first
       version claiming checks it never ran: #payouts printed "the comparison
       … did not load, so no wire is checked" and, under it, "Nothing to act
       on: every transfer is checked"; #drivers told every role without the
       pair backlog (most of them: the count is refused below MRG) that "no
       pair of records awaits review".
     · A FIELD WITHHELD FROM THE READER'S ROLE IS NOT A ZERO. The server sends
       a withheld value as null (api/access/shape.js) and names the classes in
       x-fm-withheld, which api() gathers per render (access.js
       withheldNow()); answer() hands that map to every rule as
       `ctx.withheld` (class → the reader's level: '' hidden, 'A' totals only,
       'M' masked). A page that counts rows by a withheld flag counts zero —
       #drivers counted "0 drove, N never have" for a Cash desk, HR or
       Technician reader — so a rule that reads such a field asks first, and
       says "not shown to your role" instead of the count.

   AND ONE THE CODE ENFORCES. answerFor() refuses any sentence carrying NaN,
   undefined, null, Infinity or [object …] and draws the answer absent instead
   ("a figure it needs is missing") — the class of defect the verdict band's
   first version shipped (verdicts.js header: a 0% leader computed every load
   from the wrong field name, and a true but wrong sentence on screen). A rule
   that throws is drawn absent with the error, not swallowed.

   Where a page already computes something with care — the placeholder licence
   date on #drivers, the collection debt on #sources, which surfaces answered
   on #providers — the page hands the rule its own result rather than the rule
   recomputing it, so the answer and the page cannot disagree. Where the logic
   is shared and pure (verdicts.js fleetVerdict, cohorts.js membersOf) the rule
   calls the same function the page calls. */
import { fmt, money, countOf, plural, pct, dayStr, dateStr, dtStr, sourceLabel, andList } from './ui.js';
import { href, windowLabel, dayLabel, periodLabel, state } from './data.js';
import { fleetVerdict, revenueVerdict, shareOf } from './verdicts.js';
import { membersOf } from './cohorts.js';
import { mountAnswer, ACTS_MAX } from './answerline.js';
import { dayVsPlan, daysVsPlan } from './target.js';
/* What this render's answers withheld from the reader (x-fm-withheld,
   gathered by data.js api()). answerline.js already loads access.js, so this
   adds no module to the page. */
import { withheldNow } from './access.js';

/* ── small, shared ───────────────────────────────────────────────────────── */
/* A finite number, or null. Postgres sends numerics as strings; '' and null
   are not zero (ui.js fmt's own rule). */
export const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const abs = (v) => (num(v) == null ? null : Math.abs(Number(v)));
const absent = (reason, more = {}) => ({ absent: reason, ...more });
const act = (text, link, to = null) => ({ text, href: link, ...(to ? { to } : {}) });
/* A sentence's first letter up. */
const cap1 = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/* The page's own failure sentence, for a call that threw. */
const failed = (what, e) => `${what} could not be read: ${e?.message || 'no answer'}.`;
const ended = (s) => (/[.!?]$/.test(s) ? s : `${s}.`);
/* Was class `cls` withheld from (or masked for) this reader? Asked of the
   response's own `_withheld` stamp where the body is an object (shape.js puts
   it there), and of the render's x-fm-withheld map either way — an ARRAY
   body (the driver directory) cannot carry the stamp, only the header. */
const withheld = (ctx, cls, body = null) => !!(body && body._withheld
  && Object.prototype.hasOwnProperty.call(body._withheld, cls)) || !!ctx.withheld?.has(cls);
/* "Nothing to act on: a, b and c." from the checks that were MADE, or null
   when none could be — then the strip says nothing rather than something
   unchecked. */
const noneOf = (checked) => {
  const c = checked.filter(Boolean);
  if (!c.length) return null;
  return `Nothing to act on: ${c.length === 1 ? c[0] : `${c.slice(0, -1).join(', ')} and ${c[c.length - 1]}`}.`;
};

/* The window, as a phrase inside a sentence: "this month", "in the last 30
   days", "in August 2026", "from 3 Aug 2026 to 19 Aug 2026" (data.js windowLabel
   is written as a heading). */
export function winPhrase(label) {
  const s = String(label || '').trim();
  if (!s) return '';
  if (/^(Today|Yesterday|This |Last (week|month)$)/.test(s)) return s[0].toLowerCase() + s.slice(1);
  if (/^Last \d/.test(s)) return `in the ${s[0].toLowerCase()}${s.slice(1)}`;
  const span = s.match(/^(\d.*\d) – (\d.*\d)$/);
  if (span) return `from ${span[1]} to ${span[2]}`;
  return `in ${s}`;
}

/* The channel and fleet chips, as words for a basis — "every channel, both
   fleets", "Uber only, Ecosine only". Only for a page whose requests carry the
   chips (data.js q / qChan); a page that asks qAll() or bare api() covers
   every channel whatever the chips say, and its basis says so instead. */
export function scopeWords(ctx = {}) {
  return `${ctx.platform ? `${sourceLabel(ctx.platform)} only` : 'every platform'}, `
    + `${ctx.fleet ? `${sourceLabel(ctx.fleet)} only` : 'both fleets'}`;
}

/* ── the figures in a sentence: strict ──────────────────────────────────────
   ui.js's formatters print an unread figure as "—", which is right in a
   table cell and wrong in a sentence: "— of 330 drivers" reads as a figure,
   and no pattern can tell that dash from the house's own punctuation dash.
   So inside a rule every figure goes through one of these, which REFUSE a
   value that is not a number, and answerFor() turns the refusal into the
   absent line "a figure it needs is missing" — never a dash, never a zero. */
class Missing extends Error {}
const strict = (fn) => (v, ...rest) => {
  if (num(v) == null) throw new Missing('a figure it needs is missing from this page’s data');
  return fn(v, ...rest);
};
const F = strict(fmt);
const M = strict(money);
const C = strict(countOf);
const P = strict(pct);

/* ═══ THE RULES ═════════════════════════════════════════════════════════════
   Keyed by the page's address (#target → 'target'). Each takes (data, ctx):
   ctx = { win: the window label, platform, fleet: the chips, href, now, withheld: class → level
   withheld from this reader }. The wording is the operator's to
   review (FIX-STATUS ANS lists every template and the field behind each slot),
   and follows the demo the operator saw on 2026-10-22 wherever the live data
   supports the same sentence. */
export const RULES = {
  /* #target — "Are we on target this month, and what does today ask?"
     data: { t: /api/target, h: /api/target/hours, live: today's live strip } */
  target({ t, h } = {}, ctx) {
    if (!t || t._err) return absent(failed('The month', t?._err));
    const s = t.summary;
    const month = t.month_name || 'This month';
    if (!s) return absent(t.why || `No target is set for ${month}.`);
    const days = Array.isArray(t.days) ? t.days : [];
    const past = days.filter((d) => d.state === 'past');
    const basis = 'Basis: the month’s plan against gross fares before platform commission, both fleets; '
      + 'a past day is called over or under once it has settled.';
    let text;
    if (s.met) {
      text = `${month}’s target is met: ${M(s.earned)} Gross Revenue against ${M(s.month_target)}.`;
    } else if (!past.length) {
      if (num(s.today_needs) == null) return absent(`Nothing of ${month} has finished yet, and today’s share could not be read.`);
      text = `${month} has just begun: today’s target is ${M(s.today_needs)} Gross Revenue, and nothing is judged until tomorrow.`;
    } else {
      if (num(s.ahead) == null) return absent(`${month}’s plan to date could not be read.`);
      const unsettled = num(s.unsettled) || 0, judged = daysVsPlan(days);
      /* Where the month lands first, then why (the audit: "too many figures
         before the point"). */
      const pct = num(s.pace_pct);
      text = (num(s.month_end_pace) != null && pct != null ? `${month} is on course for ${M(s.month_end_pace)} Gross Revenue, ${F(pct, 1)}% of its target. ` : '')
        + `So far it is ${M(abs(s.ahead))} ${s.ahead >= 0 ? 'ahead of' : 'behind'} the plan as set, `
        /* The days are judged one by one from the plan each was given; an
           answer that carries no plan per day judges none, and says nothing. */
        + (judged.gone ? `with ${F(judged.under)} of ${C(judged.gone, 'day')} under` : `over ${C(past.length, 'day')}`)
        + (unsettled ? ` and ${F(unsettled)} not settled yet.` : '.');
    }
    const acts = [];
    const R = h && !h._err ? h.revenue || {} : null;
    const P = h && !h._err ? h.trips || {} : null;
    const trips = (v) => C(Math.round(v), 'trip');
    if (R && !R.absent && num(R.ahead) != null && R.ahead < 0 && !s.met) {
      acts.push(act(`Right now ${M(-R.ahead)}${R.estimate ? ' (est.)' : ''}`
        + (P && !P.absent && num(P.ahead) != null && P.ahead < 0 ? ` and ${trips(-P.ahead)}` : '')
        + ` behind today’s target pace at ${h.clock}`, ctx.href('target'), 'tp-today'));
    }
    const th = R && !R.absent ? R.this_hour || null : null;
    const need = th ? num(th.catch_up ?? th.need) : null;
    if (th && need != null && need > 0 && !s.met) {
      const pth = P && !P.absent ? P.this_hour || null : null;
      const pneed = pth ? num(pth.catch_up ?? pth.need) : null;
      acts.push(act(`This hour (${th.label}) must bring ${M(need)}`
        + (pneed != null && pneed > 0 ? ` and ${trips(pneed)}` : '') + ' to stay on today’s target', ctx.href('target'), 'tp-rev'));
    }
    const y = t.yesterday;
    const yp = dayVsPlan(y);
    if (yp && yp.verdict === 'under' && y.day) {
      acts.push(act(`Yesterday, ${y.label}, came in ${M(-yp.diff)} under the plan as set — open the day`, ctx.href('day', y.day)));
    }
    if (y && num(y.drove) && num(y.reached) != null && y.drove > y.reached) {
      acts.push(act(`${F(y.drove - y.reached)} of the ${F(y.drove)} who drove yesterday did under `
        + `${C(y.trips_min ?? t.trips_min, 'trip')} — see who is behind this month`, ctx.href('month-target', 'month', 'trips')));
    }
    /* Only the checks made: "today is not behind the usual day" needs the
       hours to have answered (a failed /api/target/hours left R null and the
       first version said it anyway), and "yesterday met its target" needs a
       yesterday judged OVER — not one still unsettled, nor none at all. */
    return { text, basis, acts,
      none: noneOf([s.met ? 'the month’s target is met' : null,
        R && !R.absent && num(R.ahead) != null && R.ahead >= 0 ? 'today is not behind its target pace' : null,
        yp && yp.verdict === 'over' ? 'yesterday met its plan' : null]) };
  },

  /* #overview — "How much work did the fleet do, and where did it come from?"
     data: { k: /api/kpis, daily: /api/trips/daily, byPlat: /api/mix?by=platform,
             cmp: /api/compare/period or null } */
  overview({ k, daily = [], byPlat = [], cmp = null } = {}, ctx) {
    if (!k) return absent('The booking counts did not load.');
    const trips = num(k.trips);
    if (trips == null) {
      /* A role the server withholds bookings from gets null with a
         `_withheld` stamp (access.js): that is a reason of its own. */
      return absent(k._withheld && Object.keys(k._withheld).length ? 'The booking count is not shown to your role.'
        : 'The booking count for this window could not be read.');
    }
    const v = fleetVerdict({ kpis: k, daily, byPlatform: byPlat });
    const ch = num(cmp?.change_pct?.trips);
    /* "6–30 Nov", as the tiles under this line write the same span. */
    const { from = '', to = '' } = cmp?.previous || {};
    const oneMonth = String(from).slice(0, 7) === String(to).slice(0, 7);
    const prev = cmp?.previous ? (oneMonth ? `${Number(String(from).slice(8, 10))}–${dayStr(to)}` : `${dayStr(from)} – ${dayStr(to)}`) : null;
    let text = `${F(trips)} ${plural(trips, 'booking')} ${winPhrase(ctx.win)}`
      + (v.wholeDays ? `, ${F(v.perDay)} a complete day` : '');
    if (ch != null && prev) {
      text += Math.round(ch * 10) === 0 ? `: level with ${prev}` : `: ${F(abs(ch), 1)}% ${ch > 0 ? 'more' : 'fewer'} than ${prev}`;
    }
    /* Under a channel chip every booking is that channel's: "Uber is 100% of
       the work" would be true and say nothing. */
    text += v.lead && v.leadPct && !ctx.platform ? `. ${sourceLabel(v.lead.label)} carried ${v.leadPct}% of them (${F(shareOf(v.lead))}).` : '.';
    const acts = [];
    if (v.uncollected) {
      acts.push(act(`${F(v.uncollected)} of ${C(v.days, 'day')} were never collected — drawn absent, not zero; see which source failed`,
        ctx.href('coverage')));
    }
    if (v.partial) {
      acts.push(act(`${F(v.partial)} of ${C(v.days, 'day')} had a source silent, so their bars read low — see which`, ctx.href('coverage')));
    }
    const cancel = num(k.cancel_pct);
    if (cancel != null && cancel >= 15) {
      acts.push(act(`${F(cancel, 1)}% of bookings did not complete — the acceptance funnel says whose failure each was`, ctx.href('platforms')));
    }
    return { text,
      basis: `Basis: every booking taken, cancelled ones included — ${scopeWords(ctx)}.${ch != null && prev ? ' The change is against the same number of days just before.' : ''}`,
      /* The cancellation clause only where the share was sent: a window with
         no booking answers cancel_pct null, and "fewer than 15% failed" is
         then a claim about nothing (review, 2026-11-12). */
      acts, none: noneOf([!v.uncollected && !v.partial ? 'every day was collected with no source silent' : null,
        cancel != null && cancel < 15 ? 'fewer than 15% of bookings failed to complete' : null]) };
  },

  /* #month-target — "Where does the month land at this pace, and who is behind?"
     data: /api/target/month */
  'month-target'(v, ctx) {
    if (!v || v._err) return absent(failed('The month', v?._err));
    const s = v.summary;
    const month = v.month_name || 'This month';
    if (!s) return absent(v.why || `No target is set for ${month}.`);
    if (num(s.month_target) == null) {
      return absent(v._withheld?.REV != null ? 'The month’s target is not shown to your role.' : 'The month’s target could not be read.');
    }
    const days = Array.isArray(v.days) ? v.days : [];
    const past = days.filter((d) => d.state === 'past');
    const tj = v.trajectory || {};
    const basis = 'Basis: the month’s plan against gross fares before commission, both fleets; the pace is '
      + 'the average settled day so far, carried over the days left by weekday.';
    let text;
    if (s.days_left === 0 && past.length) {
      const end = num(s.earned) - num(s.month_target);
      text = `${month} ended ${end >= 0 ? 'on target' : 'short of target'}: ${M(s.earned)} Gross Revenue, `
        + `${P((100 * s.earned) / s.month_target, 1)} of the ${M(s.month_target)} target; `
        + `${F(daysVsPlan(days).over)} of ${C(s.days_gone, 'day')} on plan.`;
    } else if (tj.avg && num(tj.avg.month_end) != null) {
      const times = tj.recent && num(tj.recent.per_day) > 0 && num(s.per_day_left) != null && s.days_left > 0 ? s.per_day_left / tj.recent.per_day : null;
      text = `${month} will end at about ${M(tj.avg.month_end)} Gross Revenue, ${P(tj.avg.pct, 1)} of its target.`
        + (times != null && times >= 1.05 ? ` Reaching it needs ${F(times, 1)} times the recent daily run-rate.` : '');
    } else {
      return absent(`Nothing of ${month} has finished yet, so there is no pace to carry to the month’s end.`, { basis });
    }
    const acts = [];
    const dr = v.drivers && !v.drivers.why ? v.drivers : null;
    const rows = dr?.rows || [];
    /* money_on is EARN and trips_on is BK (manifest): withheld, each is null
       on every row, which counts nobody behind — so neither count, nor the
       "nobody is behind" below, is said for a reader who lacks them. */
    const noEARN = withheld(ctx, 'EARN', v), noBK = withheld(ctx, 'BK', v);
    const mOff = noEARN ? 0 : rows.filter((r) => r.money_on === false).length;
    const tOff = noBK ? 0 : rows.filter((r) => r.trips_on === false).length;
    const verb = (n) => (n === 1 ? 'is' : 'are');
    if (mOff) {
      acts.push(act(`${F(mOff)} of ${C(rows.length, 'active driver')} ${verb(mOff)} behind their Gross Revenue target — the furthest first`,
        ctx.href('month-target'), 'mt-drivers'));
    }
    if (tOff) {
      acts.push(act(`${F(tOff)} of ${C(rows.length, 'active driver')} ${verb(tOff)} behind their trip target over the counted days`,
        ctx.href('month-target'), 'mt-drivers'));
    }
    const r = tj.recent;
    const pacing = s.days_left > 0 && num(s.per_day_left) != null && r && num(r.per_day) != null;
    if (pacing && r.per_day < s.per_day_left) {
      acts.push(act(`Every day left must bring ${M(s.per_day_left)}; the last ${C(r.days, 'settled day')} averaged `
        + `${M(r.per_day)}`, ctx.href('month-target'), 'mt-path'));
    }
    /* Only the checks made: no driver list yet (no settled day: drivers.why)
       or a withheld flag is not "no active driver is behind"; a month with
       no recent average is not "carried to its target". */
    return { text, basis, acts,
      none: noneOf([dr && rows.length && !noEARN && !noBK && !mOff && !tOff ? 'no active driver is behind' : null,
        pacing && r.per_day >= s.per_day_left ? 'the recent days carry the month to its target' : null]) };
  },

  /* #drivers — "Who drove, and what did each earn?"
     data (drivers.js renderDriverDirectory, the directory's own counts and the
     split's own total): { total, active, idle, never, completed, net, expired,
     expiredDrove, shared: {n, date}, notFilled, pendingPairs, unset } */
  drivers(d = {}, ctx) {
    const total = num(d.total);
    if (total == null) return absent('The list of drivers did not load.');
    if (!total) return absent('There is no driver on the list for this reader.');
    /* WHAT THE PAGE'S COUNTS ARE, FOR A READER WHO DOES NOT SEE EVERYTHING.
       The directory's counts are .filter() over the rows (drivers.js): drove =
       `active_in_window`, never = `!ever_driven`, expired = a negative
       `licence_days_left`. Those fields are BK and DOC (api/access/
       manifest.json), and the server sends a withheld one as null — so for a
       Cash desk, HR officer or Fleet technician reader (no bookings, or totals
       only) every row "never drove", and the first version of this line read
       "330 drivers on the books: 0 drove this month, 0 did not and 330 never
       have". Masked (DOC:M — Management, Safety, Auditor) a days-left figure
       arrives as "•••", which no comparison reads as expired. So: who drove
       is said only where bookings reached the page, and nothing is said about
       licences unless the dates did (review of 2026-11-12). The directory is
       an ARRAY, so the only word on what was withheld is the x-fm-withheld
       header (ctx.withheld) — and it is always read before this runs: the
       route carries DOC, which makes every answer no-store (access/
       middleware.js NO_STORE), so it is never handed back from data.js's
       stale-while-revalidate copy, which would skip the header. */
    const noBK = withheld(ctx, 'BK'), noDOC = withheld(ctx, 'DOC');
    const active = num(d.active) || 0, idle = num(d.idle) || 0, never = num(d.never) || 0;
    const expired = noDOC ? 0 : num(d.expired) || 0, notFilled = noDOC ? 0 : num(d.notFilled) || 0;
    /* null until /api/same-person answers — and it never does for a role
       without MRG (refused) or when it fails: then the backlog is unknown,
       which is not "no pair awaits review". */
    const pending = num(d.pendingPairs);
    /* Null for a reader without money, and where the split could not be
       measured: then the line is about people and trips only. */
    const net = num(d.net), done = num(d.completed);
    const brought = active && !noBK ? [done == null ? null : C(done, 'completed trip'), net == null ? null : `${M(net)} Net Revenue`].filter(Boolean).join(' and ') : '';
    const text = noBK
      ? `${C(total, 'driver')} on the books; who drove ${winPhrase(ctx.win)} is not shown to your role.`
      : `${F(active)} of ${C(total, 'driver')} drove ${winPhrase(ctx.win)}${brought ? ` and brought in ${brought}` : ''}. `
        + `${F(idle)} ${idle === 1 ? 'is' : 'are'} idle and ${F(never)} ${never === 1 ? 'has' : 'have'} never driven.`;
    const acts = [];
    /* A STATEMENT ABOUT THE FILE, NOT ABOUT THE LAW. This read "146 drivers
       cannot legally drive: the licence has expired". 61 of the 146 carry one
       shared date, 1 Jan 2026, and 40 of the 146 drove that same week
       (production, 14–20 Dec 2026): the file may be what is out of date. */
    if (expired) {
      const drove = noBK ? 0 : num(d.expiredDrove) || 0;
      acts.push(act(`The licence on file has expired for ${C(expired, 'driver')}${drove ? `, and ${F(drove)} of them drove` : ''}. `
        + (d.shared?.n ? `${F(d.shared.n)} share one date, ${d.shared.date}: check the register first` : 'Check them'), ctx.href('compliance')));
    }
    if (notFilled) {
      acts.push(act(`${C(notFilled, 'driver')} ${notFilled === 1 ? 'has' : 'have'} no real licence date on file, `
        + 'so whether they may drive cannot be judged', ctx.href('hr-roster')));
    }
    if (pending) acts.push(act(`${C(pending, 'pair')} of records ${pending === 1 ? 'awaits' : 'await'} review: one person may be counted twice`, ctx.href('same-person')));
    if (num(d.unset)) acts.push(act(`No category is set for ${C(d.unset, 'driver')}`, ctx.href('driver-category')));
    return { text,
      basis: 'Basis: each row is one person. Two platform accounts are joined only after a manager confirmed they are the same person.'
        + (noDOC ? ' Licence dates are not shown to your role, so no licence is judged here.' : ''),
      acts,
      none: noneOf([noDOC || expired ? null : 'no licence on file has expired', noDOC || notFilled ? null : 'every driver has a licence date',
        pending === 0 ? 'no pair of records awaits review' : null]) };
  },

  /* #top-performers — "Who brought in the most in the last whole week?"
     data (topearners.js): { week: {n, span, text}, latest, money, hidden,
     top: {name, rate}, perDay, change (%), prevWeek, open: [days] or null,
     ranked, rest }, or { none } where no whole week is on record. */
  'top-performers'(d = {}, ctx) {
    if (d.none) return absent('No whole week is on record yet.');
    if (!d.week) return absent('The week could not be read.');
    const unit = d.money ? 'Net Revenue per day worked' : 'bookings per day worked';
    const act$ = [];
    const when = `the week of ${d.week.span}`;
    const chg = num(d.change);
    const move = chg == null || !d.prevWeek ? '' : Math.abs(chg) < 0.05 ? `, the same as in ${d.prevWeek}`
      : `, ${fmt(Math.abs(chg), 1)}% ${chg > 0 ? 'above' : 'below'} ${d.prevWeek}`;
    const text = !d.top ? `Nobody worked enough of ${when} to be ranked.`
      : `${d.top.name} ${d.money ? 'brought in the most' : 'took the most bookings'} in ${when}: ${d.top.rate} ${unit}.`
        + (d.perDay ? ` The fleet average was ${d.perDay}${move}.` : '');
    if (d.open?.length) act$.push(act(`${C(d.open.length, 'day')} of this week ${d.open.length === 1 ? 'has' : 'have'} not settled, so these figures can still change`, ctx.href('coverage')));
    if (num(d.rest)) act$.push(act(`${C(d.rest, 'driver')} worked too little of the week to be ranked: see why`, ctx.href('top-performers', d.week.monday), 'perf-out'));
    act$.push(act('See who is below target', ctx.href('low-performers')));
    return { text,
      basis: d.money ? 'Basis: each driver’s Net Revenue from Monday to Sunday over the days they worked, the same figure as on Drivers. Ranking needs 4 days and 15 bookings.'
        : `Basis: bookings from Monday to Sunday over the days worked, because ${d.hidden ? 'money is not shown to your role' : d.why || 'no fare is on record for this week'}. Ranking needs 4 days and 15 bookings.`,
      acts: act$ };
  },

  /* #performance — "What did the fleet do this week, and who is off their own
     normal?" data (performance.js): { name: {text, span}, grain, running,
     soFar, last, prev (span), drivers, trips, gross, tripsChange, grossChange
     (%), moved (sentence), down, up, complete, beforeComplete (true, false or
     null where it is not known) }, { none } or { err }. */
  performance(d = {}, ctx) {
    if (d.err) return absent(`The page could not be read: ${d.err}.`);
    if (d.none) return absent(`Nobody accepted a booking in ${d.name?.span || 'this period'}.`);
    const move = (v, what) => (num(v) == null ? null : Math.abs(v) < 0.05 ? `the same ${what}` : `${fmt(Math.abs(v), 1)}% ${v > 0 ? 'more' : what === 'trips' ? 'fewer' : 'less'} ${what}`);
    const t = move(d.tripsChange, 'trips'), g = move(d.grossChange, 'Gross Revenue');
    const than = [t, g].some((x) => x && !/^the same/.test(x)) ? 'than' : 'as';
    const which = d.running ? `so far in ${d.name.span} (${d.soFar})` : d.last ? `in the last complete ${d.grain}, ${d.name.span}` : `in ${d.name.span}`;
    const text = `${C(d.drivers, 'driver')} completed ${C(d.trips, 'trip')} ${which}`
      + `${d.prev && (t || g) ? `: ${[t, g].filter(Boolean).join(' and ')} ${than} in ${d.prev}` : ''}.${d.moved ? ` ${d.moved}` : ''}`;
    const acts = [];
    if (d.complete === false) acts.push(act(`This ${d.grain} is not fully collected: see what is missing`, ctx.href('performance'), 'perf-collected'));
    else if (!d.running && d.prev && d.beforeComplete === false) acts.push(act(`The ${d.grain} before is not fully collected, so the change can mislead`, ctx.href('performance'), 'perf-collected'));
    if (!d.running && d.down) acts.push(act(`${C(d.down, 'driver')} well below their normal: see why, then ask them`, ctx.href('performance'), 'perf-movers'));
    if (!d.running && d.up) acts.push(act(`${C(d.up, 'driver')} well above their normal: see what changed`, ctx.href('performance'), 'perf-movers'));
    return { text, basis: `Basis: completed trips and the fares charged for them before platform commission, ${d.grain === 'month' ? 'whole months' : 'Monday to Sunday'}, Dubai time; both fleets, every platform.`,
      acts, none: d.running || d.complete == null || !d.moved ? undefined : 'Nothing to act on: every platform delivered and nobody is outside their normal range.' };
  },

  /* #driver-category — "Who is each driver to the company, and which tier did
     they reach last month?" d: { tab: 'categories', days, hidden (bookings are
     not this reader's), recent, todo, people, unset, sets (null: not read),
     month, tiered, driving, live, owes (null: not shown) }, { tab: 'tiers',
     month, A, B, C, no, people, unset, oneReason, sets, todo, days, final,
     finalOn }, { none } or { err }. */
  'driver-category'(d, ctx) {
    const at = (p, s) => ctx.href('driver-category', p, s);
    if (d.err) return { absent: `${d.tab === 'tiers' ? 'The tiers' : 'The categories'} could not be read: ${d.err}.`, acts: [] };
    if (d.withheld) return { absent: `Your role does not see drivers, so the tiers for ${d.month} are not shown.`, acts: [] };
    if (d.none) return { absent: d.none, acts: [] };
    if (d.tab === 'tiers') {
      const some = d.A + d.B + d.C;
      const why = [d.unset === d.no && d.no ? 'no category is set' : null, d.sets === 0 ? 'no threshold is in force' : null].filter(Boolean);
      const acts = [];
      if (d.sets === 0) acts.push(act(`Add a threshold set for ${d.month}`, ctx.href('driver-category', 'tiers'), 'tier-add'));
      if (d.todo) acts.push(act(`Set a category for ${C(d.todo, 'driver')} who drove in the last ${F(d.days)} days`, at('all', 'not_set')));
      return { text: some ? `${d.month}: ${C(d.A, 'driver')} in Tier A, ${F(d.B)} in Tier B and ${F(d.C)} in Tier C. ${F(d.no)} ${plural(d.no, 'has', 'have')} no tier.`
        : `Nobody has a tier for ${d.month}${why.length ? `: ${why.join(' and ')}` : d.oneReason ? `: ${d.oneReason}` : ''}.`,
      basis: `Basis: each driver's revenue for the month after platform commission, against the thresholds in force. ${!d.final ? `Provisional until ${d.finalOn}.` : some ? `Final since ${d.finalOn}.` : 'A tier given now is final.'}`,
      acts, none: some && !d.no ? 'Nothing to act on: every driver has a tier.' : undefined };
    }
    const acts = [];
    if (d.todo) acts.push(act(`Set a category for ${C(d.todo, 'driver')}`, at('all', 'not_set'), 'dcat-people'));
    if (d.driving) acts.push(act(`${C(d.driving, 'cancelled driver')} still ${plural(d.driving, 'drives', 'drive')}: stop their accounts`, at('all', 'drove_after')));
    if (d.live) acts.push(act(`${C(d.live, 'cancelled driver')} ${plural(d.live, 'has', 'have')} an account or a car still live`, at('all', 'still_live')));
    if (d.owes) acts.push(act(`${C(d.owes, 'cancelled driver')} still ${plural(d.owes, 'owes', 'owe')} advances`, at('all', 'owes')));
    if (d.sets === 0) acts.push(act(`Add tier thresholds: none is in force for ${d.month}`, at('tiers')));
    const set = d.recent - d.todo;
    const text = d.hidden ? `${F(d.people - d.unset)} of ${C(d.people, 'person', 'people')} have a category; ${F(d.unset)} do not. Who of them drives is not shown to your role.`
      : !d.recent ? `Nobody drove in the last ${F(d.days)} days, so nobody needs a category now.`
        : !set ? `Nobody has a category yet: ${C(d.todo, 'driver')} who drove in the last ${F(d.days)} days ${plural(d.todo, 'needs', 'need')} one before any tier can be worked out.`
          : d.todo ? `${F(d.todo)} of ${C(d.recent, 'driver')} who drove in the last ${F(d.days)} days still ${plural(d.todo, 'needs', 'need')} a category.`
            : `Every one of the ${C(d.recent, 'driver')} who drove in the last ${F(d.days)} days has a category.`;
    /* Only the checks this reader was given. */
    const seen = [d.hidden ? null : 'every driver has a category', d.driving === 0 ? 'no cancelled driver drives' : null, d.live === 0 ? 'none has a live account or car' : null,
      d.owes === 0 ? 'none has a recorded debt' : null].filter(Boolean);
    return { text, basis: 'Basis: every person record except the company\u2019s own accounts. HR, the Operations manager or the Owner set the category.', acts: acts.slice(0, 3),
      none: seen.length ? `Nothing to act on: ${seen.join(', ')}.` : undefined };
  },

  /* #vehicles — "Which cars are not working?"
     data: { rows: /api/vehicles/directory } — counted with cohorts.js, the
     same predicates the page's verdict and tiles use. */
  vehicles({ rows } = {}, ctx) {
    if (!Array.isArray(rows)) return absent('The vehicle directory did not load.');
    const cars = rows.filter((r) => r.vin);
    if (!cars.length) {
      return absent(rows.length ? `None of the ${C(rows.length, 'plate')} on record carries a VIN, so no car can be counted.`
        : 'No vehicle has any record in this window.');
    }
    const moved = membersOf('vehicles-moved-no-booking', rows).length;
    const still = membersOf('vehicles-still', rows).length;
    const stale = membersOf('vehicles-stale', rows).length;
    const docs = membersOf('vehicles-docs-due', rows).length;
    /* A car with no tracker is not a tracker that is reporting. */
    const blind = cars.filter((r) => !r.last_fix).length;
    const earning = cars.length - moved - still;
    const idle = [moved ? `${F(moved)} moved without one` : null, still ? `${F(still)} did not move at all` : null].filter(Boolean);
    const text = idle.length
      ? `${F(earning)} of ${C(cars.length, 'car')} took a booking ${winPhrase(ctx.win)}; ${idle.join(' and ')}.`
      : `All ${C(cars.length, 'car')} took a booking ${winPhrase(ctx.win)}.`;
    const acts = [];
    if (moved) acts.push(act(`${C(moved, 'car')} moved with nothing paying for it — review ${moved === 1 ? 'its' : 'their'} journeys`, ctx.href('cohort', 'vehicles-moved-no-booking')));
    if (still) acts.push(act(`${C(still, 'car')} did not move at all — find ${still === 1 ? 'it' : 'them'}`, ctx.href('cohort', 'vehicles-still')));
    if (stale) acts.push(act(`${C(stale, 'tracker')} silent over 24 hours — check ${stale === 1 ? 'it' : 'them'}`, ctx.href('cohort', 'vehicles-stale')));
    if (docs) acts.push(act(`${C(docs, 'car')} ${docs === 1 ? 'has' : 'have'} a document that expired or expires within 30 days`, ctx.href('cohort', 'vehicles-docs-due')));
    return { text,
      basis: 'Basis: the cars in service, which is every plate with a VIN. A plate with no VIN is in Register clean-up and is not counted.',
      acts, none: `Nothing to act on: every car took a booking, ${!blind ? 'every tracker is reporting' : blind === cars.length ? 'no car has a tracker reading to check'
        : `no tracker is silent (${C(blind, 'car')} ${blind === 1 ? 'has' : 'have'} none)`} and no document is due.` };
  },

  /* #unauthorized — "Did cars move with no booking behind them, and what did it cost?"
     data: { sum: /api/unauthorized/summary, vehicles, stuck, dead } — the last
     three are the page's own counts of the ranked vehicles and seat pads. */
  unauthorized({ sum, vehicles = null, stuck = null, dead = null } = {}, ctx) {
    if (!sum) return absent('The unauthorized-trip summary did not load.');
    const t = sum.totals || {};
    /* A count the summary did not send is unknown, not zero: "no journey was
       examined" is a claim about the fleet, and it was made on mockapi's
       summary (no `segments` key) beside a page showing 23 unauthorized
       journeys (review, 2026-11-12). The server always sends the key; a
       missing one says so. */
    const segs = num(t.segments);
    const w = winPhrase(ctx.win);
    if (segs == null) return absent('The summary does not say how many journeys were examined, so no share of them can be stated.');
    if (!segs) return absent(`No telematics journey was examined ${w}, so nothing can be said about movement without a booking.`);
    const un = num(t.unauthorized);
    if (un == null) return absent('The summary does not say how many journeys had no booking behind them.');
    const km = num(t.unauth_km);
    const forgone = num(sum.value?.forgone_aed);
    /* Revenue forgone is REV (manifest: value.forgone_aed, value.basis). For
       an HR officer or Safety reader — who open this page on COND and hold no
       REV — both arrive null, and the first version then printed the
       server's no-rate reason as its own fallback: "revenue forgone is not
       valued: there is no rate to value the distance at", a reason that was
       not the true one. The true one is the role. */
    const valueHidden = withheld(ctx, 'REV', sum);
    const human = num(t.needs_a_human) ?? ((num(t.unverifiable) || 0) + (num(t.partial) || 0));
    let text;
    if (un) {
      text = `${F(un)} of ${C(segs, 'journey')} examined ${w} had no booking behind ${un === 1 ? 'it' : 'them'}`
        + (km != null ? `: ${F(km)} km` : '')
        + (forgone != null ? `, ${M(forgone)} revenue forgone.`
          : valueHidden ? '; revenue forgone is not shown to your role.'
            : `; revenue forgone is not valued: ${String(sum.value?.basis || 'there is no rate to value the distance at').replace(/\.$/, '')}.`);
    } else {
      text = `None of the ${C(segs, 'journey')} examined ${w} was found without a booking`
        + (human ? `; ${F(human)} still ${human === 1 ? 'waits' : 'wait'} on a person.` : '.');
    }
    const acts = [];
    /* The destination lists exactly what the act counts: verdict
       'unverifiable'. (needs_a_human is the summary's low-confidence count,
       a different set with no list of its own, so it stays in the sentence.) */
    const unver = num(t.unverifiable) || 0;
    if (unver) {
      acts.push(act(`${C(unver, 'journey')} could not be verified: a revenue channel was unreadable at the time — review ${unver === 1 ? 'it' : 'them'}`,
        ctx.href('segments', 'verdict', 'unverifiable')));
    }
    if (num(vehicles)) acts.push(act(`${C(vehicles, 'car')} carried an unexplained journey — the worst are ranked`, ctx.href('unauthorized'), 'Vehicles with unexplained trips'));
    /* Two units, named as two units. `stuck` is the summary's sensor_suspect —
       occupancy READINGS excluded as implausible (a pad stuck on); `dead` is
       the page's count of SENSORS that never read a passenger. The page's
       tile captions the difference (app.js "Seat-pad faults"); the first
       version of this action dropped the caption and read "Seat sensors: 23
       stuck, 0 dead", which counts 23 readings as 23 sensors (review,
       2026-11-12; production's 23 is intervals). */
    if (num(dead) || num(stuck)) {
      const st = num(stuck) || 0, dd = num(dead) || 0;
      acts.push(act(`${F(st)} seat ${plural(st, 'reading')} excluded as stuck on, ${F(dd)} seat ${plural(dd, 'sensor')} `
        + `that never ${dd === 1 ? 'reads' : 'read'} a passenger — every count on this page leans on them`,
        ctx.href('unauthorized'), 'Seat-sensor health'));
    }
    return { text,
      basis: `Basis: every telematics journey in the window (${scopeWords(ctx)}), matched against the bookings `
        + 'of every channel; a journey cut by a telemetry gap is not judged.',
      acts, none: 'Nothing to act on: every journey could be checked against the channels, and every seat sensor reads.' };
  },

  /* #payouts — "Did the money that arrived match what we say was earned?"
     data: { d: /api/finance/payouts, rec: /api/finance/payouts/reconcile } */
  payouts({ d, rec } = {}, ctx) {
    if (!d) return absent('The payout register did not answer.');
    const payouts = d.payouts || [];
    const whole = d.scope === 'record';
    /* Where the page asked for no window (qChan sends none) the server says
       which span it answered over — `window` — and that span, not the window
       chosen for other pages, is what the sentence names. */
    /* …unless it is the server's own sentinel range (2000-01-01 → 2100-01-01),
       which is what an EMPTY register answers over (api/payout_routes.js
       payoutRange: "an empty register has no floor") — printed, it read "No
       transfer reached the bank between 1 Jan 2000 and 1 Jan 2100" on the
       preview. Then the truth is the whole record's: nothing collected. */
    const raw = Array.isArray(d.window) && d.window[0] && d.window[1] ? d.window : null;
    const span = raw && String(raw[0]) > '2000-01-01' && String(raw[1]) < '2100-01-01' ? raw : null;
    const record = whole || (raw && !span);
    const where = record ? 'on record' : span ? `between ${dayLabel(span[0])} and ${dayLabel(span[1])}` : 'in this window';
    const total = payouts.reduce((a, r) => a + (num(r.amount) || 0), 0);
    const ok = rec && !rec.__error;
    const comparable = ok ? (rec.rows || []).filter((r) => num(r.delta) != null) : [];
    const latest = [...comparable].sort((a, b) => (a.paid_on < b.paid_on ? 1 : -1))[0] || null;
    let text;
    if (!payouts.length) {
      text = record
        ? (ctx.platform || ctx.fleet ? `No transfer is on record for ${scopeWords(ctx)}.` : 'No transfer has been collected from any platform yet.')
        : `No transfer reached the bank ${where}.`;
      /* (and the register being empty is said as the page says it: a fact
         about the window, not about the platforms) */
    } else {
      text = `${M(total)} has reached the bank in ${C(payouts.length, 'transfer')} ${where}`
        + (!ok ? '; the comparison with our own figures did not load, so no wire is checked.'
          : latest ? `; the latest checked wire, ${dateStr(latest.paid_on)}, was ${M(abs(latest.delta))} `
            + `${latest.delta >= 0 ? 'above' : 'under'} our figure${num(latest.delta_pct) != null ? ` (${P(abs(latest.delta_pct), 2)})` : ''}.`
            : '; no transfer can be checked against our own figure yet.');
    }
    const acts = [];
    let worst = null, unchecked = null;
    if (ok) {
      worst = [...comparable].filter((r) => num(r.delta_pct) != null && abs(r.delta_pct) >= 5)
        .sort((a, b) => abs(b.delta_pct) - abs(a.delta_pct))[0] || null;
      if (worst) {
        acts.push(act(`${dateStr(worst.paid_on)}: the wire is ${P(abs(worst.delta_pct), 1)} ${worst.delta >= 0 ? 'above' : 'below'} `
          + 'our figure — check that transfer', ctx.href('payouts'), 'payout-diff'));
      }
      const t = rec.totals || {};
      unchecked = num(t.rows) == null || num(t.comparable_rows) == null ? null : num(t.rows) - num(t.comparable_rows);
      if (unchecked > 0) {
        acts.push(act(`${C(unchecked, 'transfer')} cannot be checked: no stated period, or no driver-day figure of ours for it`,
          ctx.href('payouts'), 'Every transfer, by the date it arrived'));
      }
    }
    const silent = (d.coverage || []).filter((c) => !c.publishes_payouts);
    if (silent.length) {
      acts.push(act(`${silent.map((c) => sourceLabel(c.platform)).join(', ')} publish${silent.length === 1 ? 'es' : ''} no transfer — `
        + `${silent.length === 1 ? 'its' : 'their'} money is checked nowhere on this page`, ctx.href('payouts'), 'What each platform publishes'));
    }
    return { text,
      basis: `Basis: the transfers each platform’s own books record ${record ? 'over the whole record' : span ? 'over that span' : 'in the window'} `
        + `(${scopeWords(ctx)}), each set against our driver-day figure for the week the wire names.`,
      /* Only what was checked (the header's rule): with the comparison
         failed, the line above already says "no wire is checked", and the
         first version then printed "every transfer is checked" under it. */
      acts, none: noneOf([ok && payouts.length && unchecked === 0 ? 'every transfer is checked' : null,
        ok && comparable.length && !worst ? 'none is 5% or more off our figure' : null,
        (d.coverage || []).length && !silent.length ? 'every platform publishes its transfers' : null]) };
  },

  /* #low-performers — "Who is below target, by how much, and why?"
     data: { v: the list endpoint's answer (lowperf.js listUrl), hotelWord: the
     page's own words for its hotel setting (lowperf.js HOTEL_WORD) } */
  'low-performers'({ v, hotelWord = null, span: said = null } = {}, ctx) {
    if (!v || v._err) return absent(failed('The list', v?._err));
    if (v.why) return absent(v.why);
    const rows = v.rows || [];
    const t = v.totals || {};
    const scoped = Number(v._withheld?.FLEET) > 0;
    const sum = (k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    const asked = scoped ? sum('gross_target') : num(t.below_target);
    const earned = scoped ? sum('gross') : num(t.below_gross);
    const days = C(v.counted_days, 'day');
    const n = rows.length;
    const span = `over ${said || `${dayLabel(v.from)} – ${dayLabel(v.to)}`}`;
    const hid = [[num(t.hidden_hotel_only), 'hotel-only'], [num(t.hidden_mostly_hotel), 'mostly-hotel']].filter(([x]) => x)
      .map(([x, w]) => `${F(x)} ${w} ${x === 1 ? 'driver' : 'drivers'}`).join(' and ');
    const basis = `Basis: each driver’s Gross Revenue, before commission, against their own Gross Revenue target, ${days} counted, `
      + `${v.fleet ? sourceLabel(v.fleet) : 'both fleets'}${hotelWord ? `; ${hotelWord.toLowerCase()}` : ''}.`;
    if (!n) return { text: `Nobody is below their Gross Revenue target ${span}${hid ? ` (${hid} not counted)` : ''}.`, basis, acts: [], none: 'Nothing to act on: nobody is below target.' };
    const short = asked == null || earned == null ? null : Math.max(0, asked - earned);
    const text = `${scoped || num(t.population) == null ? C(n, 'driver') : `${F(n)} of ${C(t.population, 'driver')}`} `
      + `${n === 1 ? 'is' : 'are'} below ${n === 1 ? 'the' : 'their'} Gross Revenue target ${span}${hid ? ` (${hid} not counted)` : ''}.`
      + (asked && short != null ? ` ${n === 1 ? 'That is' : 'Together they are'} ${money(short)} short, at ${P((100 * earned) / asked, 1)} of target.` : '');
    const acts = [];
    const lt50 = rows.filter((r) => r.band === 'lt50').length;
    const slipping = rows.filter((r) => r.trend?.verdict === 'slipping').length;
    const noCause = num(t.no_cause) || 0;
    if (lt50) acts.push(act(`${C(lt50, 'driver')} ${lt50 === 1 ? 'is' : 'are'} under half of their target — start with them`, ctx.href('low-performers'), 'lp-list'));
    if (slipping) acts.push(act(`${C(slipping, 'driver')} fell 10 points or more last week`, ctx.href('low-performers'), 'lp-weeks'));
    if (noCause) acts.push(act(`${C(noCause, 'driver')} below target ${noCause === 1 ? 'carries' : 'carry'} no measured cause — ask them why`, ctx.href('low-performers'), 'lp-why'));
    return { text, basis, acts, none: 'Nothing to act on: nobody is under half, nobody slipped, and every gap has a measured cause.' };
  },

  /* #compare — "Is today running ahead of or behind yesterday?"
     data: { p: /api/compare, a, b — the two Dubai days compared,
             short: the late sources these two days' figures come from } */
  compare({ p, a, b, short } = {}, ctx) {
    if (!p || !p.totals) return absent('The comparison did not load.');
    const A = p.totals.a || {}, B = p.totals.b || {};
    const na = num(A.bookings), nb = num(B.bookings);
    if (na == null || nb == null) return absent('The booking counts for the two days could not be read.');
    const partial = num(p.cut_minutes) != null && p.cut_minutes < 1440;
    const d0 = na - nb;
    const lead = partial ? `To ${p.cut_label} Dubai, ${dayStr(a)} has ${C(na, 'booking')} against ${F(nb)} on ${dayStr(b)}`
      : `${dayStr(a)} took ${C(na, 'booking')} against ${F(nb)} on ${dayStr(b)}`;
    const text = lead + (d0 === 0 ? ': the same number.'
      : nb ? `: ${F(abs(d0))} ${d0 > 0 ? 'more' : 'fewer'}, ${d0 > 0 ? '+' : '−'}${F(abs((100 * d0) / nb), 1)}%.`
        : `: ${F(abs(d0))} more, and a change against none is not a percentage.`);
    const acts = [];
    const stopped = (p.stopped || []).length;
    if (stopped) {
      acts.push(act(`${C(stopped, 'person', 'people')} drove on ${dayStr(b)} and ${stopped === 1 ? 'has' : 'have'} not on ${dayStr(a)}`
        + `${partial ? ' so far' : ''} — worth a call`, ctx.href('compare', a, b), 'cmp-roster'));
    }
    /* NAMED, AND ONLY WHERE IT COUNTS. This said "4 sources last succeeded over
       a day ago" under a header reading "8 of 17 data sources need attention",
       and three of the four (driver photos, seat sensors, an old import) bring
       nothing to either day. The page says which late ones do. */
    if (short?.length) {
      acts.push(act(`${andList(short.map((r) => sourceLabel(r.source)))} ${short.length > 1 ? 'have had no complete run in a day'
        : short[0].last_ok ? `has had no complete run since ${dayStr(short[0].last_ok)}` : 'has never had a complete run'}: bookings may be missing here`,
      ctx.href('compare', a, b), 'cmp-fresh'));
    }
    return { text,
      basis: partial ? 'Basis: both days cut at the same Dubai minute; bookings on the platforms and fleets chosen above.'
        : 'Basis: both days in full; bookings on the platforms and fleets chosen above.',
      acts, none: noneOf([!stopped ? 'nobody who drove the day before is missing' : null,
        (p.collectors || []).length && short && !short.length ? 'every source these figures come from finished a run in the last day' : null]) };
  },

  /* #supply — "When are drivers online with nobody in the car?"
     data: { bal: /api/supply/balance, areas: /api/supply/areas } */
  supply({ bal, areas } = {}, ctx) {
    if (!bal) return absent('The supply balance did not load.');
    if (!bal.covered) {
      const why = bal.uncovered?.reason;
      return absent(why === 'no-feed' ? 'This selection has no availability feed, so there are no online hours to measure idle time against.'
        : why === 'not-yet' ? 'This window is in the future, so nothing has been collected for it yet.'
          : why === 'no-span' ? 'Availability was recorded here but no shift closes, so there are no online hours to divide by.'
            : 'Driver availability was not collected inside this window: Uber serves the last 31 days and nothing older.');
    }
    const t = bal.totals || {};
    const online = num(t.online_h), idle = num(t.idle_h), rate = num(t.jobs_per_online_h), ip = num(t.idle_pct);
    if (online == null || idle == null || ip == null) {
      return absent('The availability feed gave no idle split for this window, so no idle share can be stated.');
    }
    const narrower = bal.measured && bal.measured.narrower_than_window;
    const text = `${cap1(winPhrase(ctx.win))}, ${F(idle)} of ${F(online)} online driver-hours carried nobody (${F(ip)}%)`
      + (rate != null ? `; an online hour sold ${F(rate, 2)} jobs` : '')
      + (narrower ? `, over the ${C(bal.measured.days, 'day')} availability covers.` : '.');
    const acts = [];
    const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const real = (bal.cells || []).filter((c) => num(c.online_h) >= 3 && num(c.jobs_per_online_h) != null);
    const worst = [...real].sort((x, y) => x.jobs_per_online_h - y.jobs_per_online_h)[0];
    const short = worst && rate ? Math.round((rate - worst.jobs_per_online_h) * worst.online_h * (num(worst.occurrences) || 1)) : null;
    if (worst && short > 0) {
      acts.push(act(`${DOW[worst.dow]} ${String(worst.h).padStart(2, '0')}:00 sells ${F(worst.jobs_per_online_h, 2)} jobs an online hour `
        + `against ${F(rate, 2)} — at the average, about ${F(short)} more ${plural(short, 'job')} this window`, ctx.href('supply'), 'Which hours sell the drivers you are paying for'));
    }
    const A = areas?.areas || [];
    if (A.length) acts.push(act(`Waiting between jobs, area by area: ${C(A.length, 'area')} measured — see where drivers wait longest`, ctx.href('supply'), 'Where the waiting happens'));
    /* The job half is the availability feed's own channels (CAL-T3), and the
       route names them in job_platforms. This line said "against the jobs
       they completed … (every channel, both fleets)" — every channel's jobs,
       completed ones — of figures that are Uber's bookings only, cancelled
       ones among them (review, 2026-12-17). A response without the field
       (cached before it) keeps the scope words, which the chips decide. */
    const jp = (bal.job_platforms || []).map(sourceLabel);
    return { text,
      basis: jp.length
        ? `Basis: drivers’ online hours from the availability feed, against the time on a job and the bookings on `
          + `${jp.join(' and ')} — the ${jp.length === 1 ? 'channel' : 'channels'} that feed carries — in the window `
          + `(${ctx.fleet ? `${sourceLabel(ctx.fleet)} only` : 'both fleets'}).`
        : `Basis: drivers’ online and on-job hours from the availability feed, against the jobs they completed, `
          + `in the window (${scopeWords(ctx)}).`,
      acts, none: 'Nothing to act on: no hour with real supply behind it sells below the average.' };
  },

  /* #live — "Where is every car, and which ones have gone quiet?"
     data: { rows: /api/live, fixed: the page's count of rows with a usable fix }
     — or { err } when the call failed, worded as the page words it. */
  live({ rows, fixed = null, err = null } = {}, ctx) {
    if (err || !Array.isArray(rows)) return absent(failed('The live feed', err));
    if (!rows.length) return absent('No feed reports a position for any car right now.');
    const fresh = rows.filter((r) => !r.stale).length;
    const stale = rows.length - fresh;
    const silent = rows.filter((r) => num(r.fix_age_min) != null && r.fix_age_min >= 1440).length;
    /* Moving NOW: a speed read off a fix under 30 minutes old. The page's
       Moving tile counts every row's last speed, so a car silent for a week
       that was doing 40 when it went quiet is "moving" there (found on the
       preview, 2026-11-12: "0 of 5 reported … 5 moving"; AUDIT ANS). A
       sentence that says "right now" may not inherit that. */
    const moving = rows.filter((r) => !r.stale && num(r.speed) > 3).length;
    const noFix = num(fixed) == null ? null : rows.length - fixed;
    const quiet = !silent ? '' : silent === stale ? (stale === 1 ? ' and silent over a day' : ', all silent over a day')
      : `, ${F(silent)} of them silent over a day`;
    const text = `${F(fresh)} of ${C(rows.length, 'car')} reported within 30 minutes`
      + (fresh ? `, ${F(moving)} of them moving` : '')
      + `; ${stale ? `${F(stale)} ${stale === 1 ? 'is' : 'are'} stale${quiet}` : 'none is stale'}.`;
    const acts = [];
    if (silent) acts.push(act(`${C(silent, 'car')} silent over a day — the tracker, not the car, is the first suspect`, ctx.href('live'), 'live-fresh'));
    if (stale) acts.push(act(`${C(stale, 'car')} with a stale fix — sort the table by fix age to bring them together`, ctx.href('live'), 'Live vehicles'));
    if (noFix) acts.push(act(`${C(noFix, 'car')} ${noFix === 1 ? 'reports' : 'report'} no usable fix — counted, never placed on a map`, ctx.href('live'), 'Live vehicles'));
    return { text,
      basis: 'Basis: the latest position from every feed that reports one; stale means no fix in 30 minutes, '
        + 'moving means above 3 km/h at a fix that is not stale.',
      acts, none: 'Nothing to act on: every car reported in the last 30 minutes with a usable fix.' };
  },

  /* #sources — "Which collector has stopped?"
     data (the page's own reading of /api/status, app.js V.sources):
     { rows, bad, partial, quietOk, blank, oldest, ageH, debt } — arrays where
     the page holds arrays, debt from collectionDebt(). */
  sources({ rows, bad = [], partial = [], quietOk = [], blank = [], oldest = null, ageH = null, debt = null } = {}, ctx) {
    if (!Array.isArray(rows)) return absent('The collectors’ status did not load.');
    if (!rows.length) return absent('No collector run is on record.');
    const parts = [];
    if (bad.length) parts.push(`${C(bad.length, 'collector')} failed on ${bad.length === 1 ? 'its' : 'their'} last run`);
    if (partial.length) parts.push(`${C(partial.length, 'run')} left windows unfetched`);
    if (quietOk.length) parts.push(`${F(quietOk.length)} reported success and wrote nothing`);
    const stalest = num(ageH) != null && oldest ? `the stalest scheduled source, ${sourceLabel(oldest.source)}, last finished `
      + `${ageH < 1 ? 'within the hour' : `${F(ageH)} h ago`}` : null;
    const owed = debt && num(debt.days) ? `${F(debt.days)} ${plural(debt.days, 'day')} still owed from ${C(debt.entries, 'refused window')}` : null;
    const text = parts.length
      ? `${cap1(parts.join(', '))}${owed ? `; ${owed}` : ''}${stalest ? `; ${stalest}` : ''}.`
      : `All ${C(rows.length, 'collector run')} last ran clean${stalest ? `; ${stalest}` : ''}.`;
    const acts = [];
    if (bad.length) acts.push(act(`${C(bad.length, 'collector')} failed on the last run — each row says why`, ctx.href('sources'), 'Collector health'));
    if (blank.length) acts.push(act(`${C(blank.length, 'run')} refused every window and wrote nothing — a dead source, not a partial one`, ctx.href('sources'), 'src-why'));
    if (quietOk.length) acts.push(act(`${C(quietOk.length, 'run')} reported success and wrote nothing — check ${quietOk.length === 1 ? 'it' : 'them'}`, ctx.href('sources'), 'Collector health'));
    if (owed) acts.push(act(`${cap1(owed)} — see which days each source covered`, ctx.href('coverage')));
    if (num(ageH) != null && ageH >= 24 && oldest) {
      acts.push(act(`${sourceLabel(oldest.source)} has not finished a scheduled run in ${F(ageH)} h — a feed that has stopped`,
        ctx.href('sources'), 'src-age'));
    }
    return { text,
      basis: 'Basis: the last run of every collector, per source, fleet and mode, as each one recorded it.',
      acts, none: 'Nothing to act on: every collector’s last run wrote rows, no window is owed, and every scheduled feed ran in the last day.' };
  },

  /* #providers — "Which provider refuses us, and what do we throw away?"
     data (the page's own reading of /api/probe/results, providers.js):
     { probed, live, refused, unmapped, worst, unconfigured } */
  providers({ probed = [], live = [], refused = [], unmapped = 0, worst = null, unconfigured = [] } = {}, ctx) {
    if (!probed.length) {
      return absent('No provider has been probed yet: the probe runs from the collector, where the credentials live, once a day or from Settings.');
    }
    const lost = num(unmapped) || 0;
    const text = `${F(live.length)} of ${C(probed.length, 'surface')} answered on the last probe`
      + (refused.length ? `; ${F(refused.length)} refused` : '')
      + (lost ? `, and ${C(lost, 'field')} that providers send ${lost === 1 ? 'has' : 'have'} no column on our side.` : '.');
    const acts = [];
    if (refused.length) acts.push(act(`${C(refused.length, 'surface')} refused on the last probe — read each status code`, ctx.href('providers'), 'Feeds that did not answer'));
    if (lost && worst?.unmapped_n) {
      acts.push(act(`${C(lost, 'field')} sent with no column — ${sourceLabel(worst.provider)}’s ${worst.surface} alone has ${F(worst.unmapped_n)}`,
        ctx.href('providers'), 'prov-unkept'));
    }
    if (unconfigured.length) {
      acts.push(act(`${unconfigured.map((x) => sourceLabel(x.provider)).join(', ')} ${unconfigured.length === 1 ? 'has' : 'have'} no credentials at all`,
        ctx.href('settings')));
    }
    return { text,
      basis: 'Basis: the collector’s last probe of every provider surface — a 2xx with something in it counts as answered.',
      acts, none: 'Nothing to act on: every surface answered and every field is kept.' };
  },

  /* #analyst — "What did the model claim, and what survived the check?"
     data: /api/analyst/findings (the counts are per verdict, every tab) */
  analyst(d, ctx) {
    if (!d) return absent('The analyst’s findings did not load.');
    const lp = d.last_pass || null;
    const total = ['confirmed', 'refuted', 'immaterial', 'unsupported'].reduce((a, k) => a + (num(d[k]) || 0), 0);
    const fail = lp && lp.outcome === 'failed'
      ? `The analyst’s last pass could not reach the model (${dtStr(lp.finished_at)} Dubai): ${String(lp.error || 'no reason was recorded').replace(/\.$/, '')}` : null;
    if (!total) {
      if (fail) return absent(`${ended(fail)} Nothing has been judged since.`, { acts: [act('See what the collector can reach', ctx.href('sources'))] });
      if (d.configured === false || lp?.outcome === 'no_model') {
        return absent('No model is configured for the analyst, so no pass runs and nothing is judged.', { acts: [act('Set the model credential', ctx.href('settings'))] });
      }
      return absent('No analyst pass has run yet, so no claim has been made or checked.');
    }
    const text = `${C(d.confirmed, 'judgement')} survived the check over ${C(d.runs, 'pass', 'passes')}; `
      + `${F(num(d.refuted) || 0)} ${num(d.refuted) === 1 ? 'was' : 'were'} contradicted by the data and `
      + `${F(num(d.immaterial) || 0)} ${num(d.immaterial) === 1 ? 'was' : 'were'} true but too small to act on.`;
    const acts = [];
    if (fail) acts.push(act(`${fail} — nothing new is judged until it is fixed`, ctx.href('sources')));
    if (num(d.confirmed)) acts.push(act(`${C(d.confirmed, 'confirmed judgement')} to review — nothing records whether any was acted on`, ctx.href('analyst')));
    return { text,
      basis: `Basis: every claim the model made${d.model ? ` (${d.model})` : ''}, each checked against the database before it is shown.`,
      acts, none: 'Nothing to act on: no claim survived the check.' };
  },

  /* ── Beyond the main pages ─────────────────────────────────────────────── */

  /* #roster — "Who on the books is not earning, and why?"
     data: /api/roster — totals, and people (for who holds a car while
     stopped); the acts open the cohort lists the page's tiles open. */
  roster(d, ctx) {
    if (!d || !d.totals) return absent('The roster did not load.');
    const t = d.totals;
    const people = num(t.people);
    if (!people) return absent('Nobody is on any platform’s roster for this selection.');
    const working = num(t.working) || 0, idle = num(t.idle_this_window) || 0, never = num(t.never_started) || 0;
    const blocked = num(t.blocked) || 0;
    const text = `${C(people, 'person', 'people')} on the books: ${F(working)} drove ${winPhrase(ctx.win)}, `
      + `${F(idle)} could earn and did not, ${F(never)} never have`
      + (blocked ? `; ${F(blocked)} cannot work on any platform they hold.` : '.');
    const holding = membersOf('roster-blocked-holding', d).length;
    const acts = [];
    if (holding) acts.push(act(`${C(holding, 'person', 'people')} stopped everywhere still ${holding === 1 ? 'holds' : 'hold'} a car — take it back`, ctx.href('cohort', 'roster-blocked-holding')));
    if (blocked) acts.push(act(`${C(blocked, 'person', 'people')} refused by every platform they hold — see which refused`, ctx.href('cohort', 'roster-blocked')));
    if (idle) acts.push(act(`${C(idle, 'person', 'people')} could earn and did not — a licence and a slot standing still`, ctx.href('cohort', 'roster-idle')));
    if (never) acts.push(act(`${C(never, 'recruit')} never drove — a pipeline that stalled`, ctx.href('cohort', 'roster-never-started')));
    return { text,
      basis: `Basis: every person on each platform’s roster (${scopeWords(ctx)}), with the standing each platform reports, over the window.`,
      acts, none: 'Nothing to act on: everyone on the books drove, and nobody is stopped.' };
  },

  /* #retention — "Did the count fall because people left or because nobody joined?"
     data: /api/retention */
  retention(d, ctx) {
    if (!d) return absent('The retention record did not load.');
    if (!d.ok) return absent(d.reason || 'Not enough history to follow a cohort.');
    const f = (d.flow || [])[(d.flow || []).length - 1];
    if (!f || num(f.active) == null) return absent('No complete month is on record yet.');
    const month = d.last_complete_month ? periodLabel(d.last_complete_month) : 'the last complete month';
    const joined = (num(f.joined) || 0) + (num(f.returning) || 0);
    const left = num(f.left) || 0;
    const net = num(f.net);
    const text = `In ${month}, ${F(joined)} ${plural(joined, 'driver')} arrived and ${F(left)} stopped: ${F(f.active)} earning`
      + (net == null ? '.' : net === 0 ? ', level with the month before.' : `, ${net > 0 ? '+' : '−'}${F(abs(net))} on the month before.`);
    const stopped = (d.stopped_last_month || []).length;
    const started = (d.started_last_month || []).length;
    const acts = [];
    if (stopped) acts.push(act(`${C(stopped, 'driver')} worked the month before and stopped — ask why`, ctx.href('cohort', 'retention-stopped')));
    if (started) acts.push(act(`${C(started, 'driver')} took a first booking — keep them`, ctx.href('cohort', 'retention-started')));
    return { text,
      basis: 'Basis: the month each driver first and last took a booking on any channel; the month in progress is left out.',
      acts, none: 'Nothing to act on: nobody stopped and nobody started in the last complete month.' };
  },

  /* #revenue — "Which channels report money, and which do not?"
     data: /api/revenue — the same verdicts.js revenueVerdict the page uses */
  revenue(d, ctx) {
    if (!d || !d.totals) return absent('The revenue by platform did not load.');
    const inc = d.income, S = d.sums || {};
    if (!inc) return absent(`Net Revenue is not shown: ${S.net_why || 'the Income Statement did not load'}.`);
    const net = num(S.net);
    if (net == null) return absent(`Net Revenue ${winPhrase(ctx.win)} is not measured: ${S.net_why || 'no fare is on record'}.`);
    const by = inc.by_platform || [];
    if (!by.length) return absent(`No platform reports a fare ${winPhrase(ctx.win)}, so there is no Net Revenue to show.`);
    const names = (rows) => andList(rows.map((r) => sourceLabel(r.platform)));
    const where = [num(S.settled) != null ? `${M(S.settled)} is settled to the bank` : null,
      num(S.owed) != null ? `${M(S.owed)} is still owed` : null].filter(Boolean);
    const text = `Net Revenue is ${M(net)} from ${C(by.length, 'platform')} ${winPhrase(ctx.win)}${where.length ? `: ${where.join(' and ')}` : ''}.`;
    /* The box lists real gaps. It said "Nothing to act on" on dates for which
       the page itself called two commissions missing (audit, 2026-12-19).
       Booking counts are BK: a reader without them is not told a platform has
       "0 bookings", the platform is not judged. */
    const v = revenueVerdict({ platforms: d.platforms || [], totals: d.totals });
    const acts = [];
    if (v.dark.length) {
      acts.push(act(`${names(v.dark)}: ${C(v.darkBookings, 'booking')} with no fare and no statement, so ${v.dark.length === 1 ? 'its' : 'their'} money is not in Net Revenue. See why`, ctx.href('sources')));
    }
    const noFee = by.filter((b) => b.net_revenue == null);
    if (noFee.length) acts.push(act(`${names(noFee)}: the commission is not measured for these dates`, ctx.href('sources')));
    for (const f of (d.where?.flags || []).filter((x) => x.key === 'overdue')) acts.push(act(f.text, ctx.href('where')));
    const silent = d.silent_platforms || [];
    if (silent.length) acts.push(act(`${names(silent)} ${silent.length === 1 ? 'is' : 'are'} set up and returned no booking. See why`, ctx.href('sources')));
    const hotel = (d.where?.platform_places || []).find((x) => x.platform === 'hotel');
    if (num(hotel?.owed) > 0) acts.push(act(`Hotels owe ${M(hotel.owed)} for these dates. Record a payment when one arrives`, ctx.href('where')));
    for (const b of by) if (b.tips_tolls_at_least_reason) acts.push(act(`${sourceLabel(b.platform)}: tips and tolls are counted on part of its trips only`, ctx.href('income')));
    return { text,
      basis: `Basis: Gross Revenue less Platform Commission, plus tips, tolls and refunds, the same way for every platform (${scopeWords(ctx)}).`,
      acts, none: withheld(ctx, 'BK', d) || !d.where ? null
        : 'Nothing to act on: every platform with bookings reports its fares, its commission is measured, and no payment is late.' };
  },

  /* #compliance — "Who and what cannot legally work, and what lapses next?"
     data (the page's own counts, app.js V.compliance): { vExpired, vWeek,
     dExpired, dWeek, byPerson, dNoDate, pConflict, vErr, dErr } — people
     when the spine placed them (byPerson), licence RECORDS when it did not,
     and the words say which.

     A HALF THAT FAILED IS NOT A HALF WITH NOTHING IN IT. The page catches
     each of its two calls into an empty answer ({ rows: [], totals: {} }),
     so a failed call counted 0 expired — and the first version of this rule
     then said "No licence or vehicle document has lapsed, and none expires
     within a week" over two calls that never answered (review,
     2026-11-12). The page now hands over each failure (vErr, dErr): both →
     absent with the reason; one → the half that answered is said, the other
     is named as unread, and nothing is claimed about it. */
  compliance(c = {}, ctx) {
    if (c.vErr && c.dErr) {
      return absent(`Neither the vehicle documents nor the driver licences could be read: ${c.dErr.message || c.vErr.message || 'no answer'}.`);
    }
    const vExpired = c.vErr ? null : num(c.vExpired), dExpired = c.dErr ? null : num(c.dExpired);
    if (vExpired == null && dExpired == null) return absent('The compliance record did not load.');
    const soon = (c.vErr ? 0 : num(c.vWeek) || 0) + (c.dErr ? 0 : num(c.dWeek) || 0);
    const unread = c.dErr ? `the driver licences could not be read (${String(c.dErr.message || 'no answer').replace(/\.$/, '')}), so no driver is counted here`
      : c.vErr ? `the vehicle documents could not be read (${String(c.vErr.message || 'no answer').replace(/\.$/, '')}), so no car is counted here` : null;
    const drv = c.byPerson ? (n) => `${C(n, 'driver')} ${n === 1 ? 'holds' : 'hold'} an expired licence`
      : (n) => `${C(n, 'licence record')} ${n === 1 ? 'has' : 'have'} expired`;
    const parts = [dExpired ? drv(dExpired) : null,
      vExpired ? `${C(vExpired, 'vehicle document')} ${vExpired === 1 ? 'has' : 'have'} expired` : null].filter(Boolean);
    const said = parts.length
      ? `${cap1(parts.join(' and '))}${soon ? `; ${F(soon)} more ${plural(soon, 'document')} ${soon === 1 ? 'expires' : 'expire'} within a week` : ''}`
      : unread
        ? `${c.dErr ? 'No vehicle document has lapsed' : 'No driver licence has lapsed'}${soon ? `; ${C(soon, 'document')} ${soon === 1 ? 'expires' : 'expire'} within a week` : ''}`
        : soon ? `Nothing has lapsed; ${C(soon, 'document')} ${soon === 1 ? 'expires' : 'expire'} within a week`
          : 'No licence or vehicle document has lapsed, and none expires within a week';
    const text = `${said}${unread ? `; ${unread}` : ''}.`;
    const acts = [];
    if (dExpired) acts.push(act(`${C(dExpired, c.byPerson ? 'driver' : 'licence record')} cannot legally work — soonest first`, ctx.href('compliance'), 'Driver licences'));
    if (vExpired) acts.push(act(`${C(vExpired, 'vehicle document')} expired — those cars cannot legally work`, ctx.href('compliance'), 'Vehicle documents'));
    if (num(c.pConflict)) acts.push(act(`${C(c.pConflict, 'driver')} ${c.pConflict === 1 ? 'has' : 'have'} records that disagree about a document — a filing error or a wrong merge`, ctx.href('compliance'), 'Driver licences'));
    if (num(c.dNoDate)) acts.push(act(`${C(c.dNoDate, 'record')} ${c.dNoDate === 1 ? 'carries' : 'carry'} no licence date — whether they may drive cannot be answered`, ctx.href('hr-roster')));
    return { text,
      basis: c.byPerson
        ? 'Basis: one row per person, each with every account’s documents; a default date a source writes for an empty field is not an expiry.'
        : 'Basis: licence records, not people — the person spine could not place these accounts; vehicle papers by plate.',
      acts, none: unread ? null : 'Nothing to act on: nothing has lapsed, and every record carries a licence date.' };
  },
};

/* ═══ RUNNING A RULE ════════════════════════════════════════════════════════
   Pure: no DOM, no request. The tests call this; the page calls answer(). */
const BAD = /\b(NaN|undefined|null|Infinity)\b|\[object /;
export function answerFor(page, data, ctx = {}) {
  const rule = RULES[page];
  if (!rule) return null;
  const c = { win: ctx.win ?? windowLabel(), platform: ctx.platform ?? null, fleet: ctx.fleet ?? null,
    href: ctx.href || href, now: ctx.now || new Date(),
    /* class → level for what this render's answers withheld (see the header);
       a test hands a Map or [[class, level]] pairs, the page access.js's. */
    withheld: ctx.withheld instanceof Map ? ctx.withheld : new Map(ctx.withheld || []) };
  let r;
  try {
    r = rule(data, c);
  } catch (e) {
    if (e instanceof Missing) return { page, absent: 'The answer could not be worded: a figure it needs is missing from this page’s data.' };
    return { page, absent: `The answer could not be worked out from this page’s data: ${e?.message || e}.` };
  }
  if (!r) return null;
  const acts = (r.acts || []).filter((a) => a && a.text && a.href).slice(0, ACTS_MAX);
  const words = [r.text, r.absent, r.basis, r.none, ...acts.map((a) => a.text)].filter(Boolean);
  if (words.some((w) => BAD.test(w))) {
    return { page, absent: 'The answer could not be worded: a figure it needs is missing from this page’s data.' };
  }
  return { page, ...r, acts };
}

/* ═══ THE HOOK ══════════════════════════════════════════════════════════════
   The one call a page makes, where its data is in hand:
       answer(view, 'payouts', { d, rec });
   Under the old skin it returns at once (Classic is byte-frozen); a render the
   reader has left draws nothing (answerline.js mountAnswer). */
export function answer(view, page, data) {
  return mountAnswer(view, answerFor(page, data, { win: windowLabel(), platform: state.platform || null,
    fleet: state.fleet || null, href, now: new Date(), withheld: withheldNow() }));
}

/* For a reader of the code: the page keys that have a rule. */
export const ANSWERED = Object.freeze(Object.keys(RULES));

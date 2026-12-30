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
    const basis = 'Basis: the month’s plan against Gross Revenue before platform commission, both fleets; '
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
        + (P && !P.absent && num(P.ahead) != null && Math.round(P.ahead) < 0 ? ` and ${trips(-P.ahead)}` : '')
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
      acts.push(act(`${F(cancel, 1)}% of bookings did not complete — Platforms says how each one ended`, ctx.href('platforms')));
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
    const basis = 'Basis: the month’s plan against Gross Revenue before commission, both fleets; the pace is '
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
    const noBK = withheld(ctx, 'BK'), noDOC = withheld(ctx, 'DOC') || withheld(ctx, 'HR');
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
        + (noDOC ? ' Licence dates are not shown to your role, so no licence is judged here.' : ' A licence date is HR\u2019s first, then a platform\u2019s.'),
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
    if (num(d.rest)) act$.push(act(`${C(d.rest, 'driver')} ${d.rest === 1 ? 'is' : 'are'} not ranked: see why`, ctx.href('top-performers', d.week.monday), 'perf-out'));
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
    if (!Array.isArray(rows)) return absent('The car directory did not load.');
    const cars = rows.filter((r) => r.vin);
    if (!cars.length) {
      return absent(rows.length ? `None of the ${C(rows.length, 'plate')} on record carries a VIN, so no car can be counted.`
        : 'No car has any record in this window.');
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
    if (!segs) return absent(`No seat sensor recorded a journey ${w}, so nothing can be said about movement without a booking.`);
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
        + (forgone != null ? `, an estimated ${M(forgone)} of lost revenue.`
          : valueHidden ? '; the estimated lost revenue is not shown to your role.'
            : `; the lost revenue is not estimated: ${String(sum.value?.basis || 'there is no rate to value the distance at').replace(/\.$/, '')}.`);
    } else {
      text = `None of the ${C(segs, 'journey')} examined ${w} was found without a booking`
        + (human ? `; ${F(human)} still ${human === 1 ? 'waits' : 'wait'} on a person.` : '.');
    }
    const acts = [];
    /* "Could not be judged" until the review of 2026-12-25: the page's own
       statement has three Not judged lines, 15 journeys in all, and the journeys
       with a gap in the tracker data are not in this list of 6.
       The destination lists exactly what the act counts: verdict
       'unverifiable'. (needs_a_human is the summary's low-confidence count,
       a different set with no list of its own, so it stays in the sentence.) */
    const unver = num(t.unverifiable) || 0;
    if (unver) {
      acts.push(act(`${C(unver, 'journey')} could not be compared with every booking; each says why. Look at ${unver === 1 ? 'it' : 'them'}`,
        ctx.href('segments', 'verdict', 'unverifiable')));
    }
    if (num(vehicles)) acts.push(act(`${C(vehicles, 'car')} had an unauthorized trip; the most are listed first`, ctx.href('unauthorized'), 'Cars with unauthorized trips'));
    /* Both are SENSORS: `stuck` reads "passenger" on nearly every reading,
       `dead` on none (api/seat_sensor_sql.js). Until 2026-12-25 `stuck` was the
       summary's count of implausible JOURNEYS, and the sentence had to say so
       (review, 2026-11-12); the page now counts the sensors themselves. */
    if (num(dead) || num(stuck)) {
      const st = num(stuck) || 0, dd = num(dead) || 0;
      acts.push(act(`${C(st, 'seat sensor')} almost always ${st === 1 ? 'says' : 'say'} “passenger” and ${F(dd)} never ${dd === 1 ? 'does' : 'do'}; every count on this page depends on them`,
        ctx.href('unauthorized'), 'Seat sensor health'));
    }
    return { text,
      /* The fleet only: the counts never follow the platform chip, because a
         trip with no booking belongs to no platform, and "(Bolt only)" stood
         above the whole fleet's count (review, 2026-12-25). */
      basis: `Basis: every journey a seat sensor recorded in this period (${ctx.fleet ? `${sourceLabel(ctx.fleet)} only` : 'both fleets'}), compared with the bookings `
        + 'of every platform. A journey the tracker did not see whole is not judged.'
        + (ctx.platform ? ` The ${sourceLabel(ctx.platform)} filter does not change this page: a trip with no booking belongs to no platform.` : ''),
      acts, none: `Nothing to act on: every journey could be judged${num(dead) == null ? '' : ', and every seat sensor works'}.` };
  },

  /* #payouts — "What did the platforms report paying us, and does it agree
     with Uber's own payout report?" data: { d: /api/finance/payouts, v: the
     sums payouts.js prints under this line } — one sum, worked out once.
     No bank account is read, so it never says money reached the bank. */
  payouts({ d, v } = {}, ctx) {
    if (!d || !v) return absent('The settlements did not load.');
    const { n, total, words, latest, ok } = v;
    let text;
    if (!v.record) {
      text = ctx.platform || ctx.fleet ? `No settlement is on record for ${scopeWords(ctx)}.` : 'No settlement has been collected from any platform yet.';
    } else if (!n) {
      text = `No platform reports a settlement ${words}; ${C(v.record, 'settlement')} ${v.record === 1 ? 'is' : 'are'} on record.`;
    } else {
      text = `The platforms report ${C(n, 'settlement')} ${words}, ${M(total)}`
        + (!ok ? '; the comparison with Uber’s payout report did not load, so none is checked.'
          : latest ? `; the latest checked Uber payout, ${dateStr(latest.on)}, is ${M(abs(latest.delta))} `
            + `${latest.delta >= 0 ? 'above' : 'below'} Uber’s payout report${num(latest.delta_pct) != null ? ` (${P(abs(latest.delta_pct), 2)})` : ''}.`
            : '; none of them can be checked.');
    }
    const acts = [];
    const worst = [...(v.wide || [])].sort((a, b) => abs(b.delta_pct) - abs(a.delta_pct))[0];
    if (worst) {
      acts.push(act(`${C(v.wide.length, 'settlement')} on record ${v.wide.length === 1 ? 'is' : 'are'} 5% or more from Uber’s payout report, the furthest ${P(abs(worst.delta_pct), 1)} on `
        + `${dateStr(worst.paid_on)}: check that the report is complete`, ctx.href('payouts'), 'payout-diff'));
    }
    if (v.uncheckable) {
      acts.push(act(`${C(v.uncheckable, 'settlement')} cannot be checked: the platform states no period, or Uber’s payout report is not held for the week`,
        ctx.href('payouts'), 'payout-monthly'));
    }
    if (v.missing) acts.push(act(`${C(v.missing, 'Uber statement day')} not collected`, ctx.href('payouts', 'ask')));
    const silent = (d.coverage || []).filter((c) => !c.publishes_payouts);
    if (silent.length) {
      acts.push(act(`${silent.map((c) => sourceLabel(c.platform)).join(' and ')} publish${silent.length === 1 ? 'es' : ''} no payout to the company: `
        + `${silent.length === 1 ? 'its' : 'their'} money is not checked on this page`, ctx.href('payouts'), 'payout-coverage'));
    }
    return { text,
      basis: `Basis: the payouts each platform’s own records list ${words} (${scopeWords(ctx)}), each set against Uber’s payout report for the days it pays for. ${d?.bank_statements ? 'What the bank shows is a column of its own, for matched lines only' : 'No bank statement has been loaded'}.`,
      acts, none: noneOf([ok && v.record && v.uncheckable === 0 ? 'every settlement is checked' : null,
        ok && v.record && v.uncheckable < v.record && !worst ? 'none is 5% or more from Uber’s payout report' : null,
        (d.coverage || []).length && !silent.length ? 'every platform publishes its payouts' : null]) };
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

  /* #supply — "How much of the time drivers are online on Uber carries a trip?"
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
    const job = num(t.on_job_h);
    /* The share the page leads on is the one ON A TRIP (Utilization), and the
       sentence says whose online time it is: only Uber reports it (the audit
       of 2026-12-24, #supply rows 3 and 7). */
    const text = `${cap1(winPhrase(ctx.win))}, drivers online on Uber were on a trip for `
      + `${job != null && online > 0 ? `${((100 * job) / online).toFixed(1)}%` : `${F(100 - ip)}%`} of their online hours. `
      + `${F(idle)} of ${F(online)} hours were idle`
      + (narrower ? `, over the ${C(bal.measured.days, 'day')} Uber reports.` : '.');
    const acts = [];
    const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const at = (c) => `${DOW[c.dow]} ${String(c.h).padStart(2, '0')}:00`;
    const real = (bal.cells || []).filter((c) => num(c.online_h) >= 3 && num(c.jobs_per_online_h) != null)
      .sort((x, y) => x.jobs_per_online_h - y.jobs_per_online_h);
    const worst = real[0], best = real[real.length - 1];
    const short = worst && rate ? Math.round((rate - worst.jobs_per_online_h) * worst.online_h * (num(worst.occurrences) || 1)) : null;
    /* An act says what to do and how much it is worth. "Mon 03:00 sells 0.13
       jobs an online hour" said neither, and 19 bookings in 30 days is small:
       the sentence says so with the number. */
    if (worst && short > 0) {
      const to = best && best !== worst && best.jobs_per_online_h > rate ? best : null;
      acts.push(act(`${to ? `Move drivers from ${at(worst)} (${worst.jobs_per_online_h.toFixed(2)} bookings per online hour) to ${at(to)} (${to.jobs_per_online_h.toFixed(2)})`
        : `Have fewer drivers online on ${at(worst)}: ${worst.jobs_per_online_h.toFixed(2)} bookings per online hour`}. `
        + `At the average of ${rate.toFixed(2)}, that one hour is worth about ${F(short)} more ${plural(short, 'booking')} in this window`,
      ctx.href('supply'), 'supply-grid'));
    }
    /* Of the five named areas with the most waiting, the one where a wait is
       longest: that is where to ask whether it is a queue or a charger. */
    const A = (areas?.areas || []).filter((r) => !/unrecorded/i.test(String(r.area)) && num(r.waiting_h) != null && num(r.median_wait_min) != null)
      .sort((x, y) => y.waiting_h - x.waiting_h).slice(0, 5).sort((x, y) => y.median_wait_min - x.median_wait_min);
    if (A.length) {
      acts.push(act(`Check the waits in ${A[0].area}: half are longer than ${F(A[0].median_wait_min)} minutes (${C(num(A[0].waits), 'wait')}). Queueing for work, or charging?`,
        ctx.href('supply'), 'supply-areas'));
    }
    acts.push(act('See which cars wait where, and the moves that follow from it', ctx.href('optimise')));
    /* The job half is the availability feed's own channels (CAL-T3), and the
       route names them in job_platforms. This line said "against the jobs
       they completed … (every channel, both fleets)" — every channel's jobs,
       completed ones — of figures that are Uber's bookings only, cancelled
       ones among them (review, 2026-12-17). A response without the field
       (cached before it) keeps the scope words, which the chips decide. */
    const jp = (bal.job_platforms || []).map(sourceLabel);
    return { text,
      basis: jp.length
        ? `Basis: the hours drivers were online, against the time on a trip and the bookings on `
          + `${jp.join(' and ')} — the ${jp.length === 1 ? 'platform' : 'platforms'} that report${jp.length === 1 ? 's' : ''} online time — in the window `
          + `(${ctx.fleet ? `${sourceLabel(ctx.fleet)} only` : 'both fleets'}).`
        : `Basis: the hours drivers were online, against their time on a trip and their bookings, `
          + `in the window (${scopeWords(ctx)}).`,
      acts, none: 'Nothing to act on: no hour with drivers online brings fewer bookings than the average.' };
  },

  /* #live — "Where is every car, and which ones have gone quiet?"
     data: { k: live_model.js countsOf(), down: feedsDown() } — or { err } when
     the call failed, worded as the page words it. The sentence is the model's
     own (k.say), so the line above the page and the figures in it are one
     count: they read 26 and 27 cars moving until 2026-12-25. */
  live({ k, down = [], err = null } = {}, ctx) {
    if (err || !k) return absent(failed('The live feed', err));
    if (!k.cars) return absent('No feed reports any car right now.');
    const quiet = Math.max(0, k.silent - down.reduce((s, f) => s + f.n, 0));
    const acts = down.map((f) => act(`${sourceLabel(f.source)} sent nothing from any of its ${C(f.n, 'car')} for ${f.ageSaid}: ${f.checked != null && f.checked < 120 ? 'ask the provider' : 'check the connection'}, not the cars`, ctx.href('sources')));
    if (quiet) acts.push(act(`${C(quiet, 'car')} whose tracker has been silent for over a day: ring the drivers`, ctx.href('feeds')));
    if (k.stale) acts.push(act(`${C(k.stale, 'car')} whose tracker is late (30 minutes or more)`, ctx.href('live'), 'live-cars'));
    if (k.noTracker) acts.push(act(`${C(k.noTracker, 'car')} with Uber\u2019s status only and no tracker, so no place on the map`, ctx.href('feeds')));
    return { text: k.say,
      basis: 'Basis: each car\u2019s own tracker, FMS or CABMAN. Moving means above 3 km/h in a report under 30 minutes old.',
      acts, none: 'Nothing to act on: every tracker reported in the last 30 minutes.' };
  },

  /* #safety — "How hard is the fleet driving, and whom do I talk to?"
     data: { S: safety_model.js safetyOf() } or { err }. */
  safety({ S, err = null } = {}, ctx) {
    if (err || !S) return absent(failed('The driving alerts', err));
    if (!S.drivingN) return absent('No driving alert is on record in these dates.');
    const above = S.rated.length ? ` ${S.coach.length ? `${C(S.coach.length, 'rated driver')} ${S.coach.length === 1 ? 'runs' : 'run'} above ${F(S.coachAt)}` : `No rated driver runs above ${F(S.coachAt)}`}` : '';
    const makes = S.topMakes || '';
    const top = S.top ? `${above ? ', and ' : ' '}${above ? makes : cap1(makes)} ${Math.round(S.topShare)}% of all alerts` : '';
    const text = S.rate != null ? `The fleet raised ${F(S.rate, 1)} driving alerts per 100 km ${winPhrase(ctx.win)}.${above}${top}.`
      : `The fleet raised ${F(S.drivingN)} driving alerts ${winPhrase(ctx.win)}, and no rate can be given: ${S.rateWhy || 'the alert feed covered no day'}.`;
    const acts = [];
    if (S.coach.length) acts.push(act(`Coach the ${C(S.coach.length, 'driver')} above ${F(S.coachAt)} alerts per 100 km`, ctx.href('safety'), 'saf-coach'));
    if (S.caution) acts.push(act(`Ask FMS where it sets the line for ${S.topSaid}: ${Math.round(S.topShare)}% of all alerts`, ctx.href('safety', 'events')));
    if (S.nobodyN) acts.push(act(`${C(S.nobodyN, 'alert')} ${S.nobodyN === 1 ? 'has' : 'have'} no driver on record: see which cars, and write down who had them`, ctx.href('safety', 'vehicles')));
    return { text, basis: `Basis: driving alerts per 100 booked km, in cars the alert feed watched, on days it covered (${ctx.fleet ? `${sourceLabel(ctx.fleet)} only` : 'both fleets'}). Tracker faults are not in it.`,
      acts, none: 'Nothing to act on: no rated driver is above the line, and every alert has a driver.' };
  },

  /* #sources — "Is every source still being read?"
     data (sources.js, whose readings are all source_health.js's): { states:
     one row per source, miss: missingTrips(), oldest, debt } */
  sources({ states, miss = null, oldest = null, debt = null } = {}, ctx) {
    if (!Array.isArray(states)) return absent('The collectors’ status did not load.');
    if (!states.length) return absent('No source has been read yet: no run is on record.');
    const of = (s) => states.filter((x) => x.state === s);
    const down = of('down'), part = of('part');
    const since = (s) => (s.lastData ? `nothing new since ${dtStr(s.lastData)}` : 'nothing has ever arrived');
    const gap = miss && num(miss.days) ? `${C(miss.days, 'trip day')} ${plural(miss.days, 'is', 'are')} missing from the whole record` : null;
    const text = `${down.length
      ? `${C(down.length, 'source')} ${plural(down.length, 'is', 'are')} down: ${andList(down.slice(0, 3).map((s) => `${s.label} (${since(s)})`))}`
      : 'No source is down'}${part.length ? `${down.length ? ', and' : ', but'} ${F(part.length)} ${plural(part.length, 'is', 'are')} partly collected` : ''}`
      + `${gap ? `. ${gap}` : miss ? '. No trip day is missing' : ''}.`;
    const acts = down.slice(0, 2).map((s) => act(`${s.label}: ${s.issues[0]?.text ? s.issues[0].text[0].toLowerCase() + s.issues[0].text.slice(1) : since(s)}`,
      ctx.href('sources'), 'src-runs'));
    if (debt && num(debt.coreDays)) acts.push(act(`${C(debt.coreDays, 'day')} of trips or money refused when asked for (some may already be held from another run): re-collect full history`, ctx.href('settings')));
    if (gap) acts.push(act(`${C(miss.days, 'missing trip day')}: see which`, ctx.href('coverage')));
    if (!down.length && part.length) acts.push(act(`${C(part.length, 'source')} partly collected: open the row for the reason`, ctx.href('sources'), 'src-runs'));
    return { text,
      basis: 'Basis: each source’s last runs and its newest stored row. Down means nothing new arrives; partly collected means some requests were refused.',
      acts, none: `Nothing to act on: every source is being read${miss ? ' and no trip day is missing' : ''}.` };
  },

  /* #coverage — "Is anything missing from the record?"
     data (coverage.js): { miss: missingTrips(), sources: the calendar's, rows:
     heldRows(), ver: Uber's own answer, money: earnings_gaps } */
  coverage({ miss, sources = [], rows = [], ver = null, money = [] } = {}, ctx) {
    if (!miss || num(miss.days) == null) return absent('The day-by-day calendar did not load.');
    const lost = num(ver?.trips_uber_has_that_we_never_stored);
    const checked = ver && num(ver.measured_months);
    const gap = money[0] && num(money[0].bookings_before) ? money[0] : null;
    const text = `${miss.days ? `${C(miss.days, 'trip day')} ${plural(miss.days, 'is', 'are')} missing from the whole record (${
      miss.by.slice(0, 3).map((x) => `${sourceLabel(x.source)} ${F(x.days)}`).join(', ')})` : 'No trip day is missing from the record'}${
      checked ? (lost ? `, and ${C(lost, 'trip')} Uber lists ${plural(lost, 'is', 'are')} not in our data` : `, and no Uber trip is missing in ${C(checked, 'monthly report')} checked`) : ''}.${
      gap ? ` ${C(gap.bookings_before, `${sourceLabel(gap.platform)} booking`)} before ${dateStr(gap.earnings_from)} ${plural(gap.bookings_before, 'has', 'have')} no statement behind ${plural(gap.bookings_before, 'it', 'them')}.` : ''}`;
    const acts = [];
    if (lost) acts.push(act(`${C(lost, 'trip')} Uber still serves: re-collect ${plural(lost, 'it', 'them')}`, ctx.href('settings')));
    rows.filter((r) => r.cal && !r.cal.event_driven && num(r.cal.days_since_last) > 1).sort((a, b) => a.cal.days_since_last - b.cal.days_since_last).slice(0, 2)
      .forEach((r) => acts.push(act(`${r.what}: nothing for ${C(r.cal.days_since_last, 'day')}`, ctx.href('coverage'), 'cov-datasets')));
    const failed = sources.reduce((a, s) => a + (num(s.gaps_window_failed) || 0), 0);
    if (failed) acts.push(act(`${C(failed, 'day')} missing because the request failed: re-collect`, ctx.href('settings')));
    if (gap) acts.push(act(`Do not rest a figure before ${dateStr(gap.earnings_from)} on ${sourceLabel(gap.platform)}’s statements`, ctx.href('coverage'), 'cov-money'));
    return { text,
      basis: 'Basis: a day counts as held when it has at least one row, up to yesterday. Only Uber gives a report of its own to count ours against.',
      /* Only what was read is claimed: with days missing that no request
         failed on, or Uber's check unread, the whole sentence was untrue. */
      acts, none: `Nothing to act on: ${miss.days ? 'no missing day is a request that failed'
        : rows.length ? 'every daily data set has every day up to yesterday' : 'no trip day is missing'}${checked ? ', and nothing Uber lists is missing' : ''}.` };
  },

  /* #settings — "Does every credential still work, and who can change them?"
     data (settings.js): { defs } from /api/settings, each with its expiry, and
     which may stay empty. Who may write is the page's own warning, from
     /api/admin-mode; this rule does not repeat it. */
  settings({ defs } = {}, ctx) {
    if (!Array.isArray(defs) || !defs.length) return absent('The list of credentials did not load.');
    /* Work for a person only. A key that may stay empty needs no renewal when
       it lapses, and one a job renews every four hours is always "about to
       expire": both stood in Act on every day (the review of 2026-12-25). */
    const old = defs.filter((d) => d.expiry?.expired && d.optional).length;
    const dead = defs.filter((d) => d.expiry?.expired && !d.optional);
    const soon = defs.filter((d) => d.expiry && !d.expiry.expired && !d.optional && !d.renews && num(d.expiry.days_left) != null && d.expiry.days_left <= 7);
    const missing = defs.filter((d) => !d.configured && !(d.seen_by || []).length && !d.optional);
    const name = (d) => `${d.group.replace(/ \(.*\)$/, '')}: ${d.label}`;
    const text = `${dead.length ? `${C(dead.length, 'credential')} ${plural(dead.length, 'has', 'have')} expired` : old ? 'No credential in use has expired' : 'No credential has expired'}${
      soon.length ? `${dead.length ? ' and' : ', but'} ${F(soon.length)} ${dead.length ? 'more ' : ''}${plural(soon.length, 'expires', 'expire')} within a week` : ''}. ${
      missing.length ? `${C(missing.length, 'required credential')} ${plural(missing.length, 'is', 'are')} missing.` : 'None that is needed is missing.'}`;
    const acts = [];
    if (dead.length) acts.push(act(`Renew ${andList(dead.slice(0, 2).map(name))}${dead.length > 2 ? ` and ${F(dead.length - 2)} more` : ''}`, ctx.href('settings'), 'set-act'));
    if (soon.length) acts.push(act(`Renew before it lapses: ${andList(soon.slice(0, 2).map(name))}${soon.length > 2 ? ` and ${F(soon.length - 2)} more` : ''}`, ctx.href('settings'), 'set-act'));
    if (missing.length) acts.push(act(`Find ${andList(missing.slice(0, 2).map(name))}`, ctx.href('settings'), 'credentials'));
    return { text,
      basis: 'Basis: the date a credential carries inside itself. One that carries none, as most API keys do, is not counted here.',
      acts, none: `Nothing to act on: every credential in use that carries a date has more than a week left${
        defs.some((d) => d.expiry && d.renews) ? ' or renews itself' : ''}, and none that is needed is missing.` };
  },

  /* #identity — "Which records are joined into one driver, and do those joins
     count in the money and trip totals?" data (identity.js, from
     /api/drivers/identity-links): { rec, hr, links } — rec is the server's own
     sum (api/merge_words.js), hr how many merges HR's list disagrees with, or
     null when that list could not be read. */
  identity({ rec, hr = null, links } = {}, ctx) {
    if (num(links) == null) return absent('The merged records did not load.');
    const n = num(rec?.merged), ok = num(rec?.in_totals);
    if (!links || !n) return { text: 'No two records are joined into one driver.', acts: [], none: 'Nothing to act on here.' };
    const apart = num(rec.driver_pages_only) || 0;
    const text = `${C(n, 'pair')} of records ${plural(n, 'is', 'are')} merged into single drivers; ${
      ok == null ? 'the server did not say how many the totals join' : !apart ? 'every one counts as one driver in the money and trip totals'
        : `${F(ok)} ${plural(ok, 'counts', 'count')} as one driver in every money and trip total, and ${F(apart)} only on the driver pages`}.`;
    const acts = [];
    if (apart) acts.push(act(`${C(apart, 'merge')} not in the totals yet: ask an admin to add ${plural(apart, 'it', 'them')}`, ctx.href('identity'), 'id-links'));
    if (hr) acts.push(act(`HR’s list disagrees with ${C(hr, 'merge')}: settle ${plural(hr, 'it', 'them')}`, ctx.href('same-person')));
    if (rec.automatic_unseen) acts.push(act(`${C(rec.automatic_unseen, 'automatic merge')} nobody has looked at`, ctx.href('identity'), 'id-links'));
    return { text,
      basis: 'Basis: the driver pages join a pair at once. The money and trip totals join it only after an admin adds it.',
      acts, none: `Nothing to act on: ${ok == null ? 'no merge waits for a person' : 'every merge counts in every total'}${
        hr == null ? '. HR’s list was not there to check them against.' : ', and HR’s list disagrees with none.'}` };
  },

  /* #same-person — "Which pairs, and which charging accounts, still need a
     person to answer?" data (sameperson.js): { pending, hr, charging } —
     pending from /api/same-person; hr the merges HR's list disagrees with, or
     null when it could not be read; charging { accounts, suggestions } from
     /api/charging/review, null until it answers or when it could not. */
  'same-person'({ pending, hr = null, charging = null } = {}, ctx) {
    if (num(pending) == null) return absent('The pairs to review did not load.');
    const own = num(charging?.accounts);
    const text = `${pending ? `${C(pending, 'pair')} of records ${plural(pending, 'waits', 'wait')} for an answer` : 'No pair of records is waiting for an answer'}${
      hr ? `${pending ? ', and' : ', but'} HR’s list disagrees with ${C(hr, 'existing merge')}: review ${plural(hr, 'that one', 'those')} first` : ''}.${
      own ? ` ${C(own, 'charging account')} still ${plural(own, 'needs', 'need')} an owner.` : ''}`;
    const acts = [];
    if (hr) acts.push(act(`Split or keep the ${plural(hr, 'merge', `${F(hr)} merges`)} HR disagrees with`, ctx.href('same-person'), 'sp-hr-contra'));
    if (pending) acts.push(act(`Answer the ${C(pending, 'pair')}: one driver filed twice, or two`, ctx.href('same-person'), 'sp-pending'));
    if (own) acts.push(act(`Say which driver owns each of the ${C(own, 'charging account')}`, ctx.href('same-person'), 'sp-charging-review'));
    return { text,
      basis: 'Basis: records with the same phone or email are joined without asking and are not here.',
      acts, none: `Nothing to act on: every pair has been answered${charging ? ', and no charging account has a suggested driver to confirm' : ''}.` };
  },

  /* #providers — "What do the providers send that never reaches a page, and
     who is refusing us?" data (providers.js, from /api/probe/results):
     { asked, unset, money, last } */
  providers({ asked = [], unset = [], money = [], last = null } = {}, ctx) {
    if (!asked.length) {
      return absent('No provider has been checked yet: the daily check runs in the collector, where the logins are, or from Settings.');
    }
    const by = (o) => asked.filter((s) => s.outcome === o);
    const ok = by('data').length, blank = by('empty').length;
    const no = by('refused'), gone = by('unreachable');
    const off = money.filter((m) => m.state === 'record' || m.state === 'no');
    const names = (l) => andList(l.map((m) => `${sourceLabel(m.provider)}’s ${m.field.charAt(0).toLowerCase()}${m.field.slice(1)}`));
    const text = `${F(ok)} of ${C(asked.length, 'endpoint')} responded with data on the last check${last ? ` (${dtStr(last)})` : ''}${blank ? `, and ${F(blank)} answered with nothing` : ''}. ${
      !money.length ? '' : off.length ? `Of the money they send, only ${names(off)} ${off.length === 1 && !/ and /.test(off[0].field) ? 'is' : 'are'} on no page.` : 'Every amount they send is used.'}`.trim();
    const acts = [];
    const provs = (l) => [...new Set(l.map((s) => s.provider))];
    provs(gone).forEach((p) => acts.push(act(`${sourceLabel(p)} cannot be reached: see since when`, ctx.href('sources'))));
    const barred = no.filter((s) => /does not cover/.test(s.said || ''));
    provs(barred).forEach((p) => acts.push(act(`Ask ${sourceLabel(p)} to add ${andList([...new Set(barred.filter((s) => s.provider === p && s.fleet).map((s) => sourceLabel(s.fleet)))])} to our login`, ctx.href('providers'), 'prov-refused')));
    const other = no.length - barred.length;
    if (other) acts.push(act(`${C(other, 'endpoint')} refused for another reason: read each`, ctx.href('providers'), 'prov-refused'));
    if (off.length) acts.push(act(`Decide whether to put ${names(off.slice(0, 1))} on the books`, ctx.href('providers'), 'prov-money'));
    if (unset.length) acts.push(act(`Set a login for ${andList(unset.map((x) => sourceLabel(x.provider)))}`, ctx.href('settings')));
    return { text,
      basis: 'Basis: one read-only call to each endpoint the collectors use, once a day. A refused endpoint tells nothing about what the provider offers.',
      acts, none: `Nothing to act on: ${by('not_asked').length ? 'no endpoint asked refused' : 'every endpoint responded'}${money.length ? ' and every amount sent is used' : ''}.` };
  },

  /* #analyst — "What did the nightly check find that is worth acting on?"
     data: /api/analyst/findings?view=claims. Counted in distinct findings:
     "228 judgements survived" was 28 claims restated nightly (Analyst 0).
     `found` (that sentence) and `problems` come with the call, from
     findingwords.js: importing it here put a 25th module on every page's
     first load (test/lazy_pages.test.mjs). */
  analyst(d, ctx) {
    if (!d) return absent('The automated findings did not load.');
    const lp = d.last_pass || null, n = d.distinct || {};
    const total = ['confirmed', 'refuted', 'immaterial', 'unsupported', 'not_comparable'].reduce((a, k) => a + (num(n[k]) || 0), 0);
    const fail = lp && lp.outcome === 'failed'
      ? `The last check could not reach the model (${dtStr(lp.finished_at)} Dubai): ${String(lp.error || 'no reason was recorded').replace(/\.$/, '')}` : null;
    if (!total) {
      if (fail) return absent(`${ended(fail)} Nothing has been checked since.`, { acts: [act('See what the collector can reach', ctx.href('sources'))] });
      if (d.configured === false || lp?.outcome === 'no_model') {
        return absent('No model is set up for the nightly check, so none runs and nothing is found.', { acts: [act('Set the model credential', ctx.href('settings'))] });
      }
      return absent('No nightly check has run yet, so there is no finding to show.');
    }
    const text = `${d.found} ${num(n.refuted) ? F(num(n.refuted)) : 'None'} ${num(n.refuted) > 1 ? 'were' : 'was'} rejected and `
      + `${F(num(n.immaterial) || 0)} ${num(n.immaterial) === 1 ? 'is' : 'are'} true but too small to matter.`;
    const acts = [];
    if (fail) acts.push(act(`${fail}: nothing new is checked until it is fixed`, ctx.href('sources')));
    const bad = num(d.problems) || 0;
    if (bad) acts.push(act(`${C(bad, 'confirmed problem')} to review`, ctx.href('analyst')));
    return { text,
      basis: `Basis: every pattern the model proposed over ${C(d.nights ?? d.runs, 'night')}, each measured in the database and counted once, at its latest check.`,
      acts, none: 'Nothing to act on: no problem is confirmed.' };
  },

  /* ── Beyond the main pages ─────────────────────────────────────────────── */

  /* #cancellations — "Who is cancelling: the riders or our drivers?"
     data: { d: /api/cancellations } — or { err } where the call failed */
  cancellations({ d, err } = {}, ctx) {
    if (err) return absent(failed('The cancellation list', err));
    if (!d?.totals) return absent('The cancellation list did not load.');
    const t = d.totals, A = d.all || {};
    if (!num(t.cancelled)) {
      return num(A.bookings) ? { text: `No booking was cancelled ${winPhrase(ctx.win)}, out of ${F(A.bookings)}.`,
        basis: `Basis: ${scopeWords(ctx)}.`, acts: [], none: 'Nothing to act on: nobody cancelled.' }
        : absent('No booking is on record for these dates.');
    }
    const lead = num(A.cancel_pct) != null
      ? `${F(t.cancelled)} of ${C(A.with_outcome, 'booking')} (${P(A.cancel_pct, 1)}) ${num(t.cancelled) === 1 ? 'was' : 'were'} cancelled ${winPhrase(ctx.win)}.`
      : `${C(t.cancelled, 'booking')} ${num(t.cancelled) === 1 ? 'was' : 'were'} cancelled ${winPhrase(ctx.win)}.`;
    /* With only Yango chosen nobody is named for any of them: "drivers
       cancelled 0, 0.0% of the bookings they accepted" was untrue. */
    const unsaid = num(t.unattributed) === num(t.cancelled);
    const from = [...new Set((d.rows || []).flatMap((r) => r.unattributed_platforms || []))].map(sourceLabel);
    const riders = !num(t.by_rider) ? 'No rider cancelled one.' : num(t.cancelled) === 1 ? 'The rider cancelled it.' : `Riders cancelled ${num(t.by_rider) === num(t.cancelled) ? 'all' : P((num(t.by_rider) / num(t.cancelled)) * 100, 0)} of them.`;
    const text = unsaid ? `${lead} ${from.length ? andList(from) : 'The platform'} ${from.length > 1 ? 'do' : 'does'} not say who cancelled.`
      : `${lead} ${riders} `
      + (num(t.dropped) ? `Drivers cancelled ${F(t.dropped)} after accepting${num(A.rate_pct) != null ? `, ${P(A.rate_pct, 1)} of the bookings they accepted` : ''}.`
        : `No driver cancelled after accepting${num(t.unattributed) ? ' on the platforms that say who' : ''}.`);
    const five = (d.rows || []).filter((r) => num(r.dropped) >= 5).length;
    const acts = [];
    if (five) acts.push(act(`${C(five, 'driver')} each cancelled 5 or more bookings after accepting: call them`, ctx.href('cancellations'), 'canc-drivers'));
    return { text, basis: `Basis: every booking on ${scopeWords(ctx)}. A Bolt offer the driver never took is not an accepted booking.`,
      acts, none: unsaid ? 'Nothing to act on here: who cancelled is not known.' : 'Nothing to act on: no driver cancelled 5 or more bookings after accepting.' };
  },

  /* #roster — "Who on the books is not earning, and why?"
     data: /api/roster — totals, and people (for who holds a car while
     stopped); the acts open the cohort lists the page's tiles open. */
  roster(d, ctx) {
    if (!d || !d.totals) return absent('The list of drivers did not load.');
    const t = d.totals;
    const people = num(t.people);
    if (!people) return absent('Nobody is on any platform’s list of drivers for this selection.');
    const working = num(t.working) || 0, idle = num(t.idle_this_window) || 0, never = num(t.never_started) || 0;
    const blocked = num(t.blocked) || 0, waiting = num(t.in_pipeline) || 0;
    const unread = (num(t.unclassified) || 0) + (num(t.activity_unknown) || 0);
    const holding = membersOf('roster-blocked-holding', d).length;
    const parts = [`${F(idle)} ${plural(idle, 'is', 'are')} idle`, `${F(never)} never started`,
      waiting ? `${F(waiting)} ${plural(waiting, 'is', 'are')} onboarding or refused` : null,
      blocked ? `${F(blocked)} ${plural(blocked, 'is', 'are')} blocked on every platform${holding ? ` (${F(holding)} still ${holding === 1 ? 'holds' : 'hold'} a car)` : ''}` : null,
      unread ? `the status of ${F(unread)} is not known` : null].filter(Boolean);
    const text = `${C(people, 'driver')} on the books. ${F(working)} drove ${winPhrase(ctx.win)}, `
      + `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}.`;
    const acts = [];
    if (holding) acts.push(act(`${C(holding, 'blocked driver')} still ${holding === 1 ? 'holds a car: take it back' : 'hold a car: take the cars back'}`, ctx.href('cohort', 'roster-blocked-holding')));
    if (blocked) acts.push(act(`${C(blocked, 'driver')} blocked on every platform: see who refused them`, ctx.href('cohort', 'roster-blocked')));
    if (idle) acts.push(act(`${C(idle, 'driver')} allowed to work took no booking: ask why`, ctx.href('cohort', 'roster-idle')));
    if (never) acts.push(act(`${C(never, 'driver')} never took a booking: see who`, ctx.href('cohort', 'roster-never-started')));
    return { text,
      basis: `Basis: every person a platform lists as a driver (${scopeWords(ctx)}), with the status each platform gives.`,
      acts, none: 'Nothing to act on: everyone on the books drove, and nobody is blocked.' };
  },

  /* #retention — "Did the count fall because people left or because nobody joined?"
     data: /api/retention */
  retention(d, ctx) {
    if (!d) return absent('The record of who joined and who left did not load.');
    if (!d.ok) return absent(d.reason || 'Not enough history to follow who joins and who leaves.');
    const f = (d.flow || [])[(d.flow || []).length - 1];
    if (!f || num(f.active) == null) return absent('No complete month is on record yet.');
    const month = d.last_complete_month ? periodLabel(d.last_complete_month) : 'the last complete month';
    const fresh = num(f.joined) || 0, back = num(f.returning) || 0, left = num(f.left) || 0;
    const net = num(f.net);
    /* One set of words: new, returning, left (retention.js MOVE). */
    const text = `In ${month} the fleet had ${C(f.active, 'active driver')}`
      + (net == null ? '.' : `, ${net === 0 ? 'the same as' : `${F(abs(net))} ${net > 0 ? 'more' : 'fewer'} than`} the month before: `
        + `${F(fresh + back)} came in (${F(fresh)} new, ${F(back)} returning) and ${F(left)} left.`);
    const stopped = (d.stopped_last_month || []).length;
    const started = (d.started_last_month || []).length;
    const look = [...(d.stopped_last_month || []), ...(d.started_last_month || [])].filter((r) => r.possible_duplicate_of).length;
    const acts = [];
    if (stopped) acts.push(act(`${C(stopped, 'driver')} left in ${month}: call them and ask why`, ctx.href('cohort', 'retention-stopped')));
    if (started) acts.push(act(`${C(started, 'new driver')} in ${month}: see how they are doing`, ctx.href('cohort', 'retention-started')));
    if (look) acts.push(act(`${C(look, 'record')} may be a driver already counted: check`, ctx.href('same-person')));
    return { text,
      basis: 'Basis: drivers with at least one booking in the month, on any platform. The month in progress is not counted.',
      acts, none: 'Nothing to act on: nobody left and nobody joined in the last complete month.' };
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
    const where = [num(S.settled) != null ? `${M(S.settled)} is settled` : null,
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
    /* A platform with a statement for part of its work is not `dark`, and it was
       named nowhere here: the box listed only the hotels while the table under it
       showed 4,746 eligible bookings with no fare (revenue 9, 2026-12-26). The
       count is that table's own: eligible less priced, on the platforms the page
       lists as not collected. */
    const gaps = v.live.filter((x) => !v.dark.includes(x) && ['none', 'partial_fares'].includes(x.basis))
      .map((x) => ({ platform: x.platform, n: (num(x.chargeable_bookings) || 0) - (num(x.priced_bookings) || 0) })).filter((x) => x.n > 0);
    if (gaps.length) {
      const n = gaps.reduce((a, x) => a + x.n, 0);
      acts.push(act(`${names(gaps)}: ${C(n, 'booking')} that should carry a fare ${n === 1 ? 'has' : 'have'} none. See which`, ctx.href('revenue'), 'rev-fares'));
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
  /* Two answers in one sentence, never one sum of the two: "70 cannot legally
     work" was 16 cars and 54 drivers, and nobody can act on 70 (the audit of
     2026-12-24, compliance #2). Who drove THIS WEEK comes first. */
  compliance(c = {}, ctx) {
    if (c.vErr && c.dErr) return absent(`Neither the cars\u2019 papers nor the driver licences could be read: ${String(c.dErr.message || c.vErr.message || 'no answer').replace(/\.$/, '')}.`);
    const cars = c.vErr ? null : num(c.carsStopped), drove = c.dErr ? null : num(c.drove);
    if (cars == null && drove == null) return absent('The papers did not load.');
    const who = c.byPerson ? 'driver' : 'licence record'; const exp = num(c.dExpired) || 0;
    const why = (e) => String(e.message || 'no answer').replace(/\.$/, '');
    const soon = [c.vErr || !num(c.carsSoon) ? null : C(c.carsSoon, 'car'), c.dErr || !num(c.dSoon) ? null : C(c.dSoon, who)].filter(Boolean);
    const said = [
      cars == null ? null : cars ? `${C(cars, 'car')} cannot legally work today${num(c.carsWorked) ? `, and ${F(c.carsWorked)} of them worked this week` : ''}` : 'every car with a date can legally work today',
      c.dHidden ? 'whether a driver\u2019s papers are in date is not shown to your role' : c.driveHid ? (exp ? `${C(exp, who)} ${exp === 1 ? 'has' : 'have'} an expired licence` : 'no driver licence has expired') : drove == null ? null : drove ? `${C(drove, who)} drove this week with an expired licence` : exp ? `${C(exp, who)} ${exp === 1 ? 'has' : 'have'} an expired licence and none drove this week` : 'no driver licence has expired'].filter(Boolean);
    const unread = c.dErr ? `The driver licences could not be read (${why(c.dErr)}), so no driver is counted here.` : c.vErr ? `The cars\u2019 papers could not be read (${why(c.vErr)}), so no car is counted here.` : '';
    const text = [`${cap1(said.join('; '))}.`, soon.length ? `${soon.join(' and ')} ${soon.length === 1 && /^1 /.test(soon[0]) ? 'has' : 'have'} a paper that runs out soon.` : '', unread].filter(Boolean).join(' ');
    const acts = [];
    if (drove) acts.push(act(`Stop ${C(drove, who)} who drove this week with an expired licence`, ctx.href('compliance'), 'Drivers with an expired licence'));
    if (cars) acts.push(act(`Take ${C(cars, 'car')} off the road until the paper is renewed`, ctx.href('compliance'), 'Cars past their date'));
    if (num(c.pConflict)) acts.push(act(`${C(c.pConflict, 'driver')} ${c.pConflict === 1 ? 'has' : 'have'} records that disagree about a paper`, ctx.href('compliance'), 'Driver licences'));
    if (num(c.dNoDate) && !c.dHidden) acts.push(act(`${C(c.dNoDate, who)} ${c.dNoDate === 1 ? 'has' : 'have'} no licence date we can check`, ctx.href('hr-roster')));
    return { text,
      basis: c.byPerson ? 'Basis: one row per driver, with the documents of every record they hold. A date a source fills in for an empty field is not a date.'
        : 'Basis: licence records, not drivers: these records could not be joined to a driver.',
      acts, none: unread || c.dHidden ? null : `Nothing to act on: no paper is past its date, and every ${who} has a licence date.` };
  },

  /* #hr-roster — v is /api/hr-roster with the page's own `counts` and `age`
     (hrroster.js hrCounts, exportAge), so the line and the tiles are one count. */
  'hr-roster'(v, ctx) {
    if (!v) return absent('HR’s export did not load.');
    if (!v.latest) return absent('No HR export has been uploaded yet, so no document can be counted.');
    const c = v.counts || {};
    const ex = v.totals?.expiring || {};
    const kinds = [['rta_permit', 'RTA driver permit'], ['visa', 'visa'], ['passport', 'passport'], ['emirates_id', 'Emirates ID'], ['licence', 'licence']]
      .map(([k, w]) => [num(ex[k]?.expired) || 0, w]).filter(([n]) => n).sort((a, b) => b[0] - a[0]).map(([n, w]) => C(n, w));
    const list = andList(kinds);
    const said = c.expired ? `${F(c.expired)} of ${C(c.people, 'driver')} ${c.expired === 1 ? 'holds' : 'hold'} an expired document: ${list}`
      : `none of ${C(c.people, 'driver')} holds an expired document`;
    const stale = num(v.age) > num(v.stale_after);
    const acts = [];
    if (stale) acts.push(act(`HR’s export is ${C(v.age, 'day')} old: upload the latest one first`, ctx.href('hr-roster'), 'Upload a new HR export'));
    if (c.expired) acts.push(act(`${C(c.expired, 'driver')} with an expired document: check for a renewal, soonest first`, ctx.href('hr-roster', 'expired'), 'Drivers, soonest expiry first'));
    if (num(v.totals?.matched?.none)) acts.push(act(`${C(v.totals.matched.none, 'driver')} on HR’s export ${v.totals.matched.none === 1 ? 'matches' : 'match'} no platform account: ask HR for their platform id or phone`, ctx.href('hr-roster', 'unlinked')));
    return { text: `By the dates on HR’s export of ${dateStr(v.latest.export_date)}, ${said}.`
        + (c.docs_expired_since ? ` ${F(c.docs_expired_since)} of the ${C(c.docs_expired, 'document')} expired after that export, so a renewal would not show here.` : ''),
      basis: 'Basis: the expiry dates HR filed, counted against today in Dubai.',
      acts, none: 'Nothing to act on: the export is recent, nothing has expired, and every driver is linked.' };
  },

  /* #messages — v is /api/sms/log?group=driver for the chosen days, with the
     page's own `stopped` (the cash runs that texted nobody). Every number is
     the server's count over those days, the same ones the tiles print. */
  messages(v, ctx) {
    if (!v?.counts) return absent('The SMS log did not load.');
    const c = v.counts, r = v.range || {};
    const when = r.from && r.to ? `From ${dateStr(`${r.from}T12:00:00`)} to ${dateStr(`${r.to}T12:00:00`)}`
      : r.from ? `Since ${dateStr(`${r.from}T12:00:00`)}` : r.to ? `Up to ${dateStr(`${r.to}T12:00:00`)}` : 'Since the first text';
    const decided = num(c.sent) + num(c.held) + num(c.queued) + num(c.failed) + num(c.interrupted || 0);
    const top = [...(v.held_by || [])].sort((a, b) => num(b.n) - num(a.n))[0];
    /* The reason's first sentence only: the whole of it is in the table. */
    const first = String(top?.why || '').split(/\.\s/)[0].replace(/\.\s*$/, '');
    const why = c.held && first ? ` The most common reason (${F(top.n)}): ${first.charAt(0).toLowerCase()}${first.slice(1)}.` : '';
    const acts = [];
    const shared = (v.held_by || []).filter((h) => h.hold_reason === 'number_shared').reduce((a, h) => a + num(h.n), 0);
    if (c.failed) acts.push(act(`${C(c.failed, 'text')} rejected by the SMS provider: read why, and check the number`, ctx.href('messages'), 'Messages, newest first'));
    if (shared) acts.push(act(`${C(shared, 'text')} held back because the number is on two people’s records: correct the number`, ctx.href('messages'), 'Why texts were held back'));
    const late = (v.stopped || []).filter((s) => !s.waiting);
    if (late.length) acts.push(act(`${C(late.length, 'day')} with no cash reminder sent: ask for that day’s cash by hand`, ctx.href('messages'), 'Daily cash hand-in run'));
    if (!decided) return { text: `${when}, no text to a driver was sent or held back.`, acts, none: 'Nothing to act on in these days.' };
    return { text: `${when}, ${C(c.sent, 'text')} went to drivers${c.sent ? `; ${c.delivered ? F(c.delivered) : 'none'} ${c.delivered > 1 ? 'are' : 'is'} confirmed delivered` : ''}.${c.queued ? ` ${F(c.queued)} ${c.queued === 1 ? 'is' : 'are'} queued.` : ''} ${c.failed ? F(c.failed) : 'None'} failed and ${c.held ? F(c.held) : 'none'} ${c.held === 1 || !c.held ? 'was' : 'were'} held back.${why}`,
      basis: 'Basis: every text the product decided on in these days, Dubai time. Staff codes are not counted.',
      acts, none: 'Nothing to act on: no text failed and no number is shared by two people.' };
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

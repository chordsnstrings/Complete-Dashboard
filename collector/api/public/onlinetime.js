/* Who came online when, and who has to be phoned about it.
   ──────────────────────────────────────────────────────────────────────────
   The reader sets the time the fleet is meant to start; everyone who came
   online after it is red and everyone who beat it is green. That is the whole
   product, and the difficulty is not the colour — it is refusing to colour a
   row the data cannot support.

   A red row is a phone call. api/online_routes.js distinguishes four reasons a
   driver has no online time and only one of them is about the driver: the
   timeline may not have caught up yet (it runs every three hours against a
   half-hourly trip pull), the driver may have been online since before
   midnight, or Uber may never have been asked about them at all — measured on
   production 2026-09-08, 25 of 109 people with an active Uber standing were
   never asked, because the collector only requests drivers who took a trip in
   the previous two days. None of those three may render as lateness, so this
   page has THREE states and not two: green, red, and a grey that says why.

   The first trip is on the row as evidence and never as a verdict. A trip is
   necessarily after going online — a median 68 to 73 minutes after it,
   measured over two days on production — so a lateness mark built on it would
   be systematically too kind, and a page that quietly did that would send
   nobody the calls it is for.

   TWO PAGES UNDER ONE NAME (OPS, 2026-12-30). #online-time opens on who is late
   against THEIR OWN start and has not been seen (lateown.js, decided in
   api/late_own.js): the planned shift, or the driver's usual start. All that is
   described here is #online-time/all, one press away: everybody, against the
   one time the reader sets, and the Excel file.

   NOT "LATE" (side stage, 2026-12-25). There one start time is applied to
   everybody: on 24 Dec a driver who began an afternoon shift at 18:31 read
   "+751 min late ▲ worse", which is an accusation one time for all cannot
   support. That page says what it knows, who came online after the time you set
   and how long after, and never calls it late. Every group is one line of one table that adds up to the number of
   drivers with an Uber account, because "77 cannot be judged" was three groups
   in one figure and the four tiles counted three different sets of people. */
import { el, esc, panel, loading, tableFrom, entity, sourceLabel, timeStr, verdict, foldRows, countOf, plural,
  dialable, glance, glanceBand, bandTiles, absenceBand, pageFoot, swatch, dayStr, dayField } from './ui.js';
import { dubaiDay } from './tz.js';
import { empty, fmt, hbars } from './charts.js';
import { CHANNEL_ORDER } from './tokens.js';
import { api, qAll, href } from './data.js';
import { excelButton } from './listexcel.js';
import { hides } from './access.js';
import { EVERYBODY, readLate, lateClaim, drawLate, lateRest, keepLate, ownStart } from './lateown.js';
/* ./history.js is NOT imported here statically, on purpose. m/screens.js
   imports this module (for GREY), so everything it imports statically is on
   the phone's offline path and must be in sw.js's SHELL_FILES
   (test/tokens.test.mjs walks that graph). The line is the desktop page's
   alone, so the module is loaded when the desktop page first draws one. */
const historyLib = () => import('./history.js');
/* The first of the fourteen days ending on `d` — noon-anchored, the
   codebase's way of doing date arithmetic on a bare day (test/timezone). */
const lineFrom = (d) => new Date(Date.parse(`${d}T12:00:00Z`) - 13 * 864e5).toISOString().slice(0, 10);

/* Remembered per reader, because the expected start is a property of how this
   fleet runs and not of the page load. localStorage rather than the URL: it is
   the reader's own standard, and putting it in a link would send somebody
   else's start time to whoever the link is pasted to. */
const KEY = 'online-time:start';
const readStart = () => {
  try { return localStorage.getItem(KEY) || '06:00'; } catch { return '06:00'; }
};
const saveStart = (v) => { try { localStorage.setItem(KEY, v); } catch { /* private window */ } };


/* The grey states, in the words the endpoint returns. Each carries its own
   sentence into the title so a reader who wants to know why gets the whole
   reason rather than a category.

   Exported because the phone screen shows the same three states and must show
   them in the same words. Two copies of this map is how the two shells end up
   calling the same absence "not asked" on one screen and "no data" on the
   other, over the same driver, on the same morning. */
export const GREY = {
  already_online: 'on since before midnight',
  awaiting_feed: 'not in yet',
  not_asked: 'not checked yet',
  cannot_earn: 'not allowed to work',
  absent: 'not online this day',
  /* A sixth, and it is the only one of these that is not an absence: the
     person was demonstrably working, on a channel that sends bookings and
     never says when somebody came online. It sits in this map because the
     Came online column has no time to print for them — but where the first
     booking lands before the start time the row reads "online by 05:10"
     instead of any of these words. */
  worked_elsewhere: 'worked another channel only',
};
/* The same states, a line each, in the order a caller cares about them. */
const MEANS = {
  cannot_earn: 'Uber does not let this account take trips.',
  absent: 'Uber was asked, and has no online time for them.',
  worked_elsewhere: 'Took bookings on a channel whose online times are not collected, the first after the start time.',
  awaiting_feed: 'Took an Uber booking; the online time has not arrived yet.',
  already_online: 'The shift began the day before, so this day has no start.',
  not_asked: 'Uber has not been asked about this day yet.',
};

/* Shared with the phone (m/screens.js), so the two builds cannot word one
   morning two ways. "751 min" is a number nobody converts while dialling. */
export const spanWords = (m) => {
  const n = Math.round(Math.abs(Number(m)));
  const h = Math.floor(n / 60), r = n % 60;
  return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`;
};
/** What a driver's own row says about the start time. */
/* Today, before the start time: nobody can be late yet, so an empty call list is
   no praise. At 01:11 with a start of 06:00 both screens said that nobody came
   online after 06:00 (the second reading of the audit, 2026-12-26). */
export const beforeStart = (d, at = new Date()) => d.expected_start != null && d.day === dubaiDay(at) && !(d.totals?.late > 0) && timeStr(at) < d.expected_start;
export const startWords = (r) => (r.late == null ? 'not judged' : r.late ? spanWords(r.minutes_late) : 'on time');
/** The chip where Uber has no online time: what the first booking proves, or the reason. */
export const onlineWords = (r) => (r.online_local ? r.online_local
  : r.judged_by === 'first_trip' ? `online by ${r.worked_first_local}` : (GREY[r.online_basis] || '\u2014'));
/** A plate the roster names and nobody saw this driver in is not proof. */
export const probableCar = (r) => /not a car/.test(r.plate_basis || '');
/** People no check has reached for this day: unmeasured, and why. */
export const notChecked = (d) => {
  const t = d.totals || {};
  if (!t.not_asked) return null;
  return [`${countOf(t.not_asked, 'driver')} not checked for this day yet.`,
    `They are unmeasured, not late, and are among the ${fmt(t.people - (t.cannot_earn || 0))} who could work. Every driver is checked every three hours for the last two days, so a recent day fills in by itself. `
    + (d.feed?.roster_swept_at
      /* A check runs per fleet, and these people are on the one it missed.
         Said outright: without it the two facts read as a contradiction. */
      ? `A full check reached this day at ${timeStr(d.feed.roster_swept_at)}, but not for their fleet.`
      : 'No check has reached this day yet.')];
};
export const notCheckedLine = (d) => notChecked(d)?.join(' ') ?? null;
/** When Uber's record was last read. */
export const feedLine = (d) => `${d.feed?.note || ''}${d.feed?.last_run_at ? ` It was last read at ${timeStr(d.feed.last_run_at)}.` : ''}`.trim();

/** The two pages, one press apart. */
const twoPages = (root, on) => root.append(el('div', 'tabs', [['', 'Late and not seen'], [EVERYBODY, 'Everybody, by one start time']]
  .map(([id, label]) => `<a href="${href('online-time', id)}"${on === id ? ' class="on" aria-current="page"' : ''}>${label}</a>`).join('')));

async function renderLate(root) {
  const top = el('div', 'lo-top'); const { panel: box, body } = panel('Who to call', 'By each driver\u2019s own start time today', 'ot-late'); root.append(top, box);
  const list = el('div'); const rest = el('div', 'lo-rest'); body.append(list, rest); loading(list);
  const say = (d) => { top.innerHTML = ''; verdict(top, lateClaim(d)); };
  list.addEventListener('late-changed', (e) => say(e.detail));
  const draw = async () => {
    let d; try { d = await readLate(); } catch { if (!root.isConnected || list.querySelector('.lo')) return; list.innerHTML = ''; empty(list, 'The list could not be loaded.'); return; }
    if (!list.isConnected || list.querySelector('.rc-pane')) return;
    say(d); drawLate(list, d); lateRest(rest, d); box.hidden = false;
    rest.append(el('p', 'cap', `Read at ${timeStr(d.now)}. The page reads it again every two minutes.`));
  };
  await draw(); keepLate(list, draw);
}

export async function renderOnlineTime(root, param = '') {
  root.innerHTML = '';
  twoPages(root, param === EVERYBODY ? EVERYBODY : '');
  if (param !== EVERYBODY) return renderLate(root);
  let day = dubaiDay();
  let start = readStart();

  /* Under the page contract (plan §4 #online-time): a 00 band — who came
     online after the start the hero, then on time, not judged, took a
     booking, and the wait for it — ABOVE the panel holding the day and the start, which stay in the
     page (the review's correction) and still govern every figure; the call
     list keeps its seven columns, its order and its sort, with the online
     cell a worded gap instead of a pink pill; two new sections from the same
     rows; a † band. Everything is redrawn with the rest on every change. */
  const AKB = glanceBand(root, null);
  const head = panel('Day and start time', 'Everybody is held against this one time. Their own start time is in the list.');
  root.append(head.panel);

  const controls = el('div', 'btnrow');
  controls.style.cssText = 'margin:10px 0;gap:14px;align-items:center;flex-wrap:wrap';
  const dayIn = el('input'); dayIn.type = 'date'; dayIn.value = day; dayIn.className = 'inp';
  const startIn = el('input'); startIn.type = 'time'; startIn.value = start; startIn.className = 'inp';
  const lab = (t, node) => {
    const w = el('label'); w.style.cssText = 'display:flex;gap:6px;align-items:center';
    w.append(el('span', 'note', t), node); return w;
  };
  controls.append(lab('Day', dayField(dayIn)), lab('Expected start', startIn));
  head.body.append(controls);

  /* WHO IS ONLINE AT THIS MOMENT, which is a different question from every
     other number on this page.
     ─────────────────────────────────────────────────────────────────────
     Everything below answers "when did they come online on this day" from the
     history. This one line answers "and who is online RIGHT NOW", off the feed
     that answers every two minutes — the feed whose per-driver status this
     product was throwing away until sql/schema_v70.sql. An operator standing
     up at nine in the morning wants the second question first.

     It renders only for TODAY. On any other day a live count is a statement
     about now placed under a heading about a past date, which is the most
     confidently wrong thing this page could print. */
  const liveHost = el('div');
  head.body.append(liveHost);
  const paintLive = () => {
    liveHost.innerHTML = '';
    if (day !== dubaiDay()) return;
    qAll('/api/status/fleet').then((f) => {
      if (day !== dubaiDay()) return;
      liveHost.innerHTML = '';
      const t = f.totals || {};
      /* A list that has never answered counted nobody: "Online now 0" would be
         a measurement (review, 2026-12-25). */
      if (f.stale && f.feed_age_min == null) {
        const none = el('div', 'lstat off');
        none.innerHTML = '<span class="lstat-dot"></span><b>Live count not available</b>';
        none.append(el('span', 'lstat-why', 'Uber\u2019s live list has not answered yet. This says nothing about how many drivers are working.'));
        liveHost.append(none);
        return;
      }
      const box = el('div', `lstat${f.stale ? ' stale' : t.working ? ' on' : ' off'}`);
      /* One sentence with its separators inside it: the count and the parts
         were two flex items, so copied or read aloud they ran together as
         "69 working right now12 on a trip". And the share it always implied. */
      const share = t.working ? ` (${fmt(((t.ontrip || 0) / t.working) * 100, 0)}%)` : '';
      box.innerHTML = `<span class="lstat-dot"></span><b>Online now ${fmt(t.working || 0)}</b>`;
      box.append(el('span', 'lstat-sum',
        ` · on a trip ${fmt(t.ontrip || 0)}${share} · waiting ${fmt(t.online || 0)} · offline ${fmt(t.offline || 0)}`
        /* The unknowns are named rather than folded into offline. Without this
           the three figures above do not add up to the roster and the reader
           closes the gap themselves, in the only direction available. */
        + (t.unknown ? ` · not reported ${fmt(t.unknown)}` : '')));
      if (f.unknown_note) box.append(el('span', 'lstat-why', f.unknown_note));
      /* The feed's own age, always. A live count off a feed that stopped
         answering an hour ago is a claim about an hour ago and looks
         identical to one about now. */
      box.append(el('span', 'lstat-why', f.stale
        ? `Uber\u2019s live list last answered ${f.feed_age_min} minutes ago. `
          + 'It normally answers every two minutes, so this may no longer be true.'
        : `${f.basis} Refreshed ${f.feed_age_min === 0 ? 'less than a minute'
          : `${f.feed_age_min} minute${f.feed_age_min === 1 ? '' : 's'}`} ago.`));
      liveHost.append(box);
    /* ABSENT WITH A REASON. "0 working right now" would be a measurement; a
       blank would read as one too, on a page whose every other line is full.
       What is true is that we asked and did not get an answer, so that is what
       it says. */
    }).catch(() => {
      if (day !== dubaiDay()) return;
      liveHost.innerHTML = '';
      const box = el('div', 'lstat off');
      box.innerHTML = '<span class="lstat-dot"></span><b>Live count unavailable</b>';
      box.append(el('span', 'lstat-why', 'The request for Uber\u2019s live list failed. This says '
        + 'nothing about how many drivers are working. The figures below are not affected.'));
      liveHost.append(box);
    });
  };
  paintLive();

  const tiles = el('div'); head.body.append(tiles);
  /* "Late last" was wrong about its own table. The default sort is the online
     minute descending, so the LATEST starter is the first row — which is the
     right order for a call list and the opposite of what the caption said. A
     caption that contradicts the sort teaches the reader to distrust the sort. */
  const list = panel('Every driver on this day',
    'Whoever came online after the start time is first: call from the top', 'ot-list');
  excelButton(root, { list: 'late-starts', root, panels: ['ot-list'], said: () => `${dayStr(`${day}T12:00:00`)}, expected start ${start || 'not set'}` });
  root.append(list.panel);
  const div = panel('Every driver, counted once', 'How the drivers with an Uber account divide on this day.', 'ot-groups');
  const wait = panel('Wait from coming online to a first booking', 'Drivers, by how long the first booking took to come.', 'ot-wait');
  const chan = panel('Accounts and bookings, by channel', 'Who has an account, and who took a booking on this day.', 'ot-chan');
  const absHost = el('div');
  root.append(div.panel, wait.panel, chan.panel, absHost);

  let gen = 0;
  const draw = async () => {
    const mine = ++gen;
    loading(tiles); loading(list.body);
    /* THE LATE LINE (plan §4 #online-time: "needs one /api/online-time
       request per day … or a history endpoint"): the fourteen days ending on
       the chosen day, judged against the same start, in ONE request beside
       this one and only under the contract (api/history_routes.js counts Late
       the way this endpoint does). A failure is remembered as one, with its
       error, so the tile says the line did not load rather than that there
       is none — or, when the access gate refused it, says that (history.js
       historyFailed, written out here because that module loads lazily). */
    const histP = api(`/api/history?page=online-time&from=${lineFrom(day)}&to=${encodeURIComponent(day)}`
        + `&start=${encodeURIComponent(start)}`).catch((error) => ({ failed: true, error }));
    let d;
    try {
      d = await api(`/api/online-time?day=${encodeURIComponent(day)}&start=${encodeURIComponent(start)}`);
    } catch (e) {
      if (mine !== gen) return;
      tiles.innerHTML = ''; list.body.innerHTML = '';
      return empty(list.body, 'That day could not be loaded.');
    }
    if (mine !== gen) return;
    tiles.innerHTML = ''; list.body.innerHTML = '';
    const t = d.totals;

    /* NO VERDICT IS ABSENT WITH A REASON, never two zeroes.
       ─────────────────────────────────────────────────────────────────────
       With no readable start time the endpoint returns no late/on-time counts
       at all, and `fmt(t.late ?? 0)` rendered that as a bold 0 under "Late" —
       a page stating, in the largest type on it, that nobody was late, on the
       morning it was told a start time it could not read. The counts are held
       back and `start_why` says which of the two absences this is. */
    const judged = d.expected_start != null;
    if (!judged) tiles.append(el('p', 'note warn', d.start_why || 'No start time is set.'));
    /* Today is "today"; any other day is its date. "Drove today" under a past
       date was a sentence about the wrong day. */
    const isToday = day === dubaiDay();
    const when = isToday ? 'today' : `on ${dayStr(`${day}T12:00:00`)}`;
    const could = t.people - (t.cannot_earn || 0);
    const worked = t.worked ?? t.drove;
    const AFTER = judged ? `Came online after ${d.expected_start}` : 'Came online after the start time';
    const w = waits(d.rows);
    const med = median(w.mins);
    const OT_TILES = [
      { label: AFTER, value: judged ? fmt(t.late ?? 0) : '—',
        sub: judged ? 'latest first in the list below' : 'no start time to judge against' },
      /* Two strengths of claim under one number, and the sub-line says so.
         Most of these came off Uber's own online time. The rest have none and
         were given a booking by the start time — which proves they were
         online, because a booking cannot be given to a driver who is not, but
         does not say when. */
      { label: 'Started on time', value: judged ? fmt(t.on_time ?? 0) : '—',
        sub: !judged ? 'no start time to judge against'
          : t.on_time_by_trip ? `${fmt(t.on_time_by_trip)} of them known from a booking` : `online by ${d.expected_start}` },
      /* A first-class figure and not a remainder: the people this page
         REFUSES to judge. Its parts are a table of their own below — as a
         sub-line they were cut off after the second one. */
      { label: 'Not judged', value: judged ? fmt(t.unjudged ?? 0) : fmt(t.people),
        sub: judged ? 'each reason is counted below' : 'everyone, for want of a start time' },
      /* `worked`, not `drove`: the latter counts Uber bookings alone. And "took
         a booking", not "drove": a booking that was cancelled is counted. */
      { label: `Took a booking ${when}`, value: fmt(worked), sub: `of ${fmt(could)} who could work` },
      med == null ? { label: 'Median wait to first booking', na: !t.reported ? 'no online time is held for this day' : `nobody who came online on this day has a booking after it${isToday ? ' yet' : ''}` }
        : { label: 'Median wait to first booking', value: spanWords(med), sub: `${countOf(w.mins.length, 'driver')} with a booking after coming online` },
    ];
    {
      AKB.vHost.innerHTML = '';
      const waited = med == null ? '' : `. The median wait for a first booking was ${spanWords(med)}`;
      /* "No driver came online after 06:00" over an empty list is praise for
         nobody. */
      verdict(AKB.vHost, { claim: !(d.rows || []).length ? 'No driver with an Uber account is on record for this day' : !judged ? `Nobody is judged ${when}: there is no start time to judge against`
        : beforeStart(d) ? `It is not ${d.expected_start} yet, so nobody can be late`
        : `${t.late ? countOf(t.late, 'driver') : 'No driver'} came online after ${d.expected_start} ${when}, ${fmt(t.on_time ?? 0)} started on time `
          + `and ${fmt(t.unjudged ?? 0)} cannot be judged${waited}` });
      /* Awaited with the day's own answer, the way #performer awaits its
         economics row: the two requests run side by side, and the history
         reads a few small roll-up tables where /api/online-time reads the
         timeline itself, so it is the faster of the two. A failure never
         holds the figure back — it becomes the line's reason. A newer draw
         that started meanwhile wins. With no start to judge against, the
         tile carries its own reason and no line: bandTiles() rebuilds a
         tile whose value is a bare dash as {label, na} and nothing else,
         so the line goes with the figure (test/history_sparklines pins it). */
      const hist = histP ? await histP : null;
      /* THE MODULE ITSELF CAN FAIL TO LOAD (review of SPK, 2026-11-12). This
         awaited the import bare, so a history.js that did not arrive — a
         dropped connection, a deploy that replaced the file between the page
         and its import — threw out of draw() here, before a single tile was
         drawn: the page sat on its skeleton for want of a decoration, the
         opposite of "a failure never holds the figure back" above. Caught, it
         becomes the line's reason like any other failure; the sentence is
         history.js's own, written out because that module is what failed. */
      const lib = hist ? await historyLib().catch(() => null) : null;
      if (mine !== gen) return;
      const line = !hist ? {}
        : lib ? lib.lineFor(hist, 'late')
          : { spark: 'No line. The history did not load for this tile just now — the figure above is unaffected.' };
      /* A line with no words under it was a squiggle: what it counts and over
         which days is printed, and the rest of the note is on hover. */
      if (Array.isArray(line.spark)) line.sparkCap = `${AFTER.toLowerCase()}, last ${line.spark.length} days`;
      AKB.tilesHost.innerHTML = '';
      glance(AKB.tilesHost, bandTiles(OT_TILES.map((x, i) => (i === 0 ? { ...x, hero: true, ...line } : x)),
        { reasons: { [AFTER]: d.start_why || 'no start time to judge against', 'Started on time': d.start_why || 'no start time to judge against' } }).tiles);
      otGroups(div.body, d, { judged, could, worked, when });
      otWait(wait.body, w, isToday); otChannels(chan.body, d.rows, { worked, when });
      absHost.innerHTML = ''; otAbsence(absHost, { ...d, day }, root);
    }

    /* Two paragraphs: a warning is drawn on one line, and as one sentence the
       reason was cut off at the edge of the page. */
    const unread = notChecked(d);
    if (unread) tiles.append(el('p', 'note warn', esc(unread[0])), el('p', 'cap', esc(unread[1])));

    if (!d.rows.length) { empty(list.body, 'Nobody is on the books for that day'); return; }

    if (judged && !(t.late > 0)) {
      const nobody = el('p', 'cap', `Nobody to call: no driver is known to have come online after ${esc(d.expected_start)}.`);
      nobody.dataset.fx = 'keep'; list.body.append(nobody);
    }
    const shown = Math.max(25, judged ? t.late || 0 : 0);
    foldRows(list.body, tableFrom(d.rows, [
      { label: 'Driver', key: 'name',
        render: (r) => (r.driver_ext_id
          ? entity('driver', r.driver_ext_id, r.name || r.driver_ext_id)
          : esc(r.name || '—')) },
      /* The figure. Where Uber has none, the endpoint's own sentence is on
         hover and the cell says the reason in a few words: burying it would
         leave a reader guessing which of the five it is. */
      { label: 'Came online', key: 'online_minute', num: true,
        render: (r) => (r.online_local ? `<span title="${esc(r.online_why)}">${esc(r.online_local)}</span>`
          : `<span class="tag dim" title="${esc(r.online_why)}">${esc(onlineWords(r))}</span>`) },
      /* Their own start that day, planned or usual, beside the one time everybody
         is held against here. */
      { label: 'Own start', key: 'own_start', num: true, absent: 'A blank here is a driver with no shift on the plan and no usual start.',
        render: (r) => (r.own_start ? esc(ownStart(r.own_start, r.own_basis)) : `<span class="ent-off" title="${esc(r.own_start_why || 'no start time known')}">not known</span>`) },
      /* How long after, in hours, in red text and in words. No arrow and no
         "late": see the head of this file. */
      { label: judged ? `After ${d.expected_start}` : 'After the start', key: 'minutes_late', num: true,
        sortValue: (r) => (r.late ? r.minutes_late : null),
        render: (r) => (r.late ? `<b class="ot-after" style="color:var(--sem-neg)">${startWords(r)}</b>`
          : `<span class="dim">${startWords(r)}</span>`) },
      /* Evidence, never a verdict — see the endpoint's header. Shown for every
         row that has one, including the ones on time, because "online 06:12,
         first booking 07:30" is the gap an operator actually acts on.

         EVERY EARNING CHANNEL, not just Uber. This column read
         `first_trip_local`, which is Uber's own first trip, so it was empty for
         precisely the people it could have helped: a driver with no Uber trip
         is a driver with no Uber timeline, which is what put them in the grey
         bucket in the first place. Measured on production 2026-09-10, 0 of the
         72 unjudged rows carried a value here and 4 of them were driving hotel
         jobs. The channel is named beside the time, because "07:25" means
         something different when Uber never saw it. */
      { label: 'First booking', key: 'worked_first_local', num: true,
        absent: 'A blank here is a driver who took no booking on any channel that day.',
        render: (r) => (r.worked_first_local
          ? `${esc(r.worked_first_local)}`
            + `<span class="dim" title="${esc(`first booking of ${r.worked_trips} on `
              + `${(r.worked_platforms || []).map(sourceLabel).join(' and ')}`)}"> `
            + `${esc(sourceLabel(r.worked_first_platform))} · ${isToday ? `${fmt(r.worked_trips)} so far` : countOf(r.worked_trips, 'booking')}</span>`
          : `<span class="ent-off" title="no booking on any channel on this day — not Uber, not the hotel channel, not Bolt or Yango">${isToday ? 'none yet' : 'none'}</span>`) },
      { label: 'Phone', key: 'phone',
        render: (r) => (r.phone
          ? `<a href="tel:${esc(dialable(r.phone))}">${esc(dialable(r.phone))}</a>`
          : hides('CT') ? '<span class="ent-off">not shown to your role</span>' : '<span class="ent-off" title="no phone on this driver’s compliance record">no number</span>') },
      { label: 'Car', key: 'plate',
        render: (r) => (r.plate
          ? `${entity('vehicle', r.plate, r.plate)}${probableCar(r) ? ` <span class="dim" title="${esc(r.plate_basis)}">(probable)</span>` : ''}`
          : '<span class="ent-off" title="no car on record for this driver on this day">—</span>') },
      /* The audit asked for "Last known area". It is not that: it is where the
         car was at the moment the driver came online, from the position
         nearest to it. */
      { label: 'Area when they came online', key: 'where',
        render: (r) => (r.where?.area
          ? `<span title="${esc(`${r.where.area} — ${r.where_why}`)}">${esc(r.where.area)}</span>`
          : `<span class="ent-off" title="${esc(r.where_why || 'no online moment to place')}">—</span>`) },
      { label: 'Platform accounts', key: 'portals',
        render: (r) => (chips(r.portals)) },
    ], { sortable: true, sortId: 'online-time',
      defaultSort: { key: 'online_minute', dir: 'desc' } }), { shown, total: d.rows.length, noun: 'driver', key: 'online-time' });
    if (d.rows.some((r) => r.plate && probableCar(r))) {
      list.body.append(el('p', 'cap', '(probable): the car Uber lists for this driver. Nobody saw them in it that day.'));
    }
    /* A whole column of dashes says why where it can be read: the reason in
       each cell is a hover, and a phone has none (28 December 2026, both
       trackers silent). */
    if (d.rows.some((r) => r.online_minute != null) && !d.rows.some((r) => r.where?.area)) {
      const why = el('p', 'cap', 'No area is known for this day: no tracker placed any of these cars within half an hour of its driver coming online.');
      why.dataset.fx = 'keep'; list.body.append(why);
    }

    /* Dubai, like every other clock on this page. The reader's expected start
       is a Dubai wall time and the online moments are compared against it, so
       printing the feed's last run on any other clock invites the reader to
       subtract four hours from the one number on the page that is already
       right. timeStr is ui.js's shared formatter; this page owns no clock. */
    list.body.append(el('p', 'cap', esc(feedLine(d))));
  };

  /* paintLive() as well as draw(), because the live line renders only for
     today: moving off today must clear it, and moving back must bring it
     back. Leaving it on screen under a past date is a count about now under a
     heading about then. */
  dayIn.onchange = () => { day = dayIn.value || dubaiDay(); paintLive(); draw(); };
  /* Re-fetched rather than recoloured in the browser, so the counts in the
     tiles and the colours in the table can never come from two different
     start times. */
  startIn.onchange = () => { start = startIn.value || '06:00'; saveStart(start); draw(); };
  await draw();
}

/* ── #online-time under the page contract ────────────────────────────────── */
const hm = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const order = (p) => { const i = CHANNEL_ORDER.indexOf(String(p || '').toLowerCase()); return i < 0 ? 99 : i; };
/* Swatch chips in the fixed channel order — never a coloured word. */
const chips = (ps) => [...(ps || [])].sort((a, b) => order(a) - order(b))
  .map((p) => `<span class="pchip">${swatch(p)}${esc(sourceLabel(p))}</span>`).join(' ');
/* Minutes from coming online to the first booking, for the people who have
   both on this day. A first booking BEFORE the online stamp is kept apart —
   it is the stamp that is late, not the job that is early. */
function waits(rows) {
  const out = { mins: [], before: 0, waiting: 0 };
  for (const r of rows || []) {
    const on = r.online_local ? hm(r.online_local) : null;
    if (on == null) continue;
    const first = r.worked_first_local ? hm(r.worked_first_local) : null;
    if (first == null) { out.waiting += 1; continue; }
    if (first < on) { out.before += 1; continue; }
    out.mins.push(first - on);
  }
  out.mins.sort((a, b) => a - b);
  return out;
}
const median = (xs) => { const n = xs.length; return !n ? null : n % 2 ? xs[(n - 1) / 2] : (xs[n / 2 - 1] + xs[n / 2]) / 2; };

/* EVERY DRIVER WITH AN UBER ACCOUNT, IN ONE GROUP EACH, and the total at the
   foot. The tiles above are three different sets of people: those judged, those
   not, and those who took a booking. This is where they are reconciled. */
export function startGroups(d) {
  const t = d.totals || {};
  const judged = d.expected_start != null;
  const by = judged ? t.unjudged_by_basis || {} : Object.fromEntries(Object.keys(MEANS).map((b) => [b, t[b] || 0]));
  return [
    ...(judged ? [
      { g: `Came online after ${d.expected_start}`, n: t.late ?? 0, m: `Their first online time on Uber was later than ${d.expected_start}.` },
      { g: 'Started on time', n: t.on_time ?? 0, m: t.on_time_by_trip
        ? `Online by ${d.expected_start}. ${fmt(t.on_time_by_trip)} of them ${plural(t.on_time_by_trip, 'has', 'have')} no online time, only a booking before it.` : `Online by ${d.expected_start}.` },
    ] : [{ g: 'Online time known', n: t.reported ?? 0, m: 'Uber has the time they came online. There is no start time to set it against.' }]),
    ...Object.keys(MEANS).filter((b) => by[b] > 0).map((b) => ({ g: `Not judged: ${GREY[b]}`, n: by[b], m: !judged && b === 'worked_elsewhere' ? 'Took bookings on a channel whose online times are not collected.' : MEANS[b] })),
  ];
}
function otGroups(host, d, { judged, could, worked, when }) {
  host.innerHTML = '';
  const t = d.totals || {};
  const rows = startGroups(d);
  host.append(tableFrom(rows, [
    { label: 'Group', key: 'g' },
    { label: 'Drivers', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'What it means', key: 'm' },
  ], { compact: true, foot: { g: 'Drivers with an Uber account', n: fmt(t.people), m: '' } }));
  const line = el('p', 'cap', `${fmt(t.people)} with an Uber account → ${fmt(could)} who could work → ${fmt(worked)} took a booking ${esc(when)}.`);
  line.dataset.fx = 'keep';
  host.append(line);
  if (worked > t.drove) {
    host.append(el('p', 'cap', `${countOf(worked - t.drove, 'driver')} took bookings on another channel only.`));
  }
  if (judged && t.unjudged_but_worked) {
    host.append(el('p', 'cap', `${countOf(t.unjudged_but_worked, 'driver')} who ${plural(t.unjudged_but_worked, 'is', 'are')} not judged did take a booking, but after ${esc(d.expected_start)}. `
      + 'That does not make them late: they may have been online and offered nothing.'));
  }
}

function otWait(host, w, isToday) {
  host.innerHTML = '';
  const B = [['0–15 min', 0, 15], ['15–30 min', 15, 30], ['30–60 min', 30, 60], ['1–2 h', 60, 120], ['2–3 h', 120, 180], ['3 h or more', 180, Infinity]];
  const bars = B.map(([label, lo, hi]) => ({ label, n: w.mins.filter((m) => m >= lo && m < hi).length }));
  if (!w.mins.length && !w.waiting && !w.before) { empty(host, 'Nobody came online on this day, so there is no wait to measure.'); return; }
  hbars(host, bars, { signed: false, color: '--mk-fill' });
  const sum = el('p', 'cap', `Total ${fmt(w.mins.length)} · online with no booking ${isToday ? 'yet ' : ''}${fmt(w.waiting)}`);
  sum.dataset.fx = 'keep';
  host.append(sum);
  if (w.before) {
    host.append(el('p', 'cap', `${countOf(w.before, 'driver')} ${plural(w.before, 'has', 'have')} a booking before the online time Uber gave, so that time is late and no wait is counted.`));
  }
}
function otChannels(host, rows, { worked, when }) {
  host.innerHTML = '';
  const has = new Map(), took = new Map();
  for (const r of rows || []) {
    for (const p of r.portals || []) has.set(p, (has.get(p) || 0) + 1);
    for (const p of r.worked_platforms || []) took.set(p, (took.get(p) || 0) + 1);
  }
  const ch = [...new Set([...has.keys(), ...took.keys()])].sort((a, b) => order(a) - order(b));
  if (!ch.length) { empty(host, 'No driver on the books for this day has a platform account or a booking.'); return; }
  host.append(tableFrom(ch.map((p) => ({ p, has: has.get(p) || 0, took: took.get(p) || 0 })), [
    { label: 'Channel', key: 'p', render: (r) => chips([r.p]) },
    { label: 'Drivers with an account', key: 'has', num: true },
    { label: `Took a booking ${when}`, key: 'took', num: true },
  ], { compact: true, foot: { p: 'Any channel, each driver once', has: fmt((rows || []).filter((r) => (r.portals || []).length).length), took: fmt(worked) } }));
  host.append(el('p', 'cap', 'A driver with two accounts is in two rows, so the rows add up to more than the last line.'));
}
function otAbsence(host, d, root) {
  const t = d.totals || {};
  absenceBand(host, [
    { label: 'Online since the last check', fig: null, none: 'Not yet seen',
      why: d.feed?.last_run_at ? `Uber was last read at ${timeStr(d.feed.last_run_at)}. Anyone online since is not here yet.`
        : 'Uber has not been read for this day yet.' },
    { label: 'A start time of their own', fig: d.own?.unknown ? `${countOf(d.own.unknown, 'driver')} without` : null, none: 'Not known for everybody', why: 'No shift on the plan and no usual start to go by. This page holds everybody against one time.' },
    { label: 'Online times on the other channels', fig: t.worked_elsewhere ? countOf(t.worked_elsewhere, 'driver') : null, none: 'Not collected',
      why: 'Only Uber\u2019s online times are collected here.' },
    { label: 'Why a driver started later', fig: null, none: 'Not recorded', why: 'Traffic, a handover and a late shift look the same here.' },
  ]);
  pageFoot({ colophon: [d.day ? dayStr(`${d.day}T12:00:00`) : '', d.expected_start ? `start ${d.expected_start}` : 'no start set'] }, root);
}

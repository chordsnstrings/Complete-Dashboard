// World-event layer: what was happening when the numbers moved.
//
// Four tiers, cheapest and most reliable first:
//   1. seasonal  — computed from the calendar (Dubai summer, school terms). Zero API risk.
//   2. calendar  — Ramadan/Eid, computed from the Hijri calendar (these reshape demand every year).
//   3. news      — GDELT headlines, classified by an LLM into "does this move a Dubai fleet?".
//   4. web       — upcoming Dubai events found by ModelArk's built-in web search
//                  (events_web.js): leads for the next 21 days, once a day.
//
// Nothing here claims causation. It supplies candidates so a human can judge, and it
// quantifies the coincidence so the judgement is informed.
import { config, thinkingSwitch } from '../config.js';
import { http } from '../http.js';
import { gregorianOfHijri } from './external.js';
import { upsert, upsertMany, logRun, pool } from '../db.js';
import { dubaiMonth } from '../util.js';
import { log } from '../log.js';
import { lastJsonArray } from '../analyst.js';
import { collectWeb } from './events_web.js';
import { isEnglish } from '../event_fold.js';

const SRC = 'events';
const q = (t, p = []) => pool.query(t, p).then((r) => r.rows);

/* ── 1. seasonal: the rhythms a Dubai fleet lives by ───────────────────── */
function seasonalEvents(fromYear, toYear) {
  const out = [];
  for (let y = fromYear; y <= toYear; y++) {
    // Peak summer: residents travel out, heat suppresses street demand, tourism troughs.
    out.push({ source: 'seasonal', code: 'summer', title: `Dubai summer ${y}`, category: 'seasonal', scope: 'dubai',
      starts_on: `${y}-06-15`, ends_on: `${y}-09-15`, expected_effect: 'demand_down', confidence: 0.75,
      summary: 'The hottest weeks, when many residents travel. Fewer people book from home, hotels are less full, and electric cars drive less far with the air conditioning on all day.' });
    // High season: tourism peak, events calendar, comfortable weather.
    out.push({ source: 'seasonal', code: 'high_season', title: `Dubai high season ${y}-${String(y + 1).slice(2)}`, category: 'seasonal', scope: 'dubai',
      starts_on: `${y}-11-01`, ends_on: `${y + 1}-03-31`, expected_effect: 'demand_up', confidence: 0.8,
      summary: 'Tourism peak with a dense events calendar. Historically the strongest months for ride demand.' });
    // UAE school calendar (approximate public-school terms; drives commuter patterns).
    out.push({ source: 'seasonal', code: 'school_summer_break', title: `UAE school summer break ${y}`, category: 'seasonal', scope: 'uae',
      starts_on: `${y}-07-01`, ends_on: `${y}-08-31`, expected_effect: 'demand_down', confidence: 0.6,
      summary: 'No school run, and many families travel. Weekday mornings are clearly less busy.' });
    out.push({ source: 'seasonal', code: 'school_winter_break', title: `UAE school winter break ${y}`, category: 'seasonal', scope: 'uae',
      starts_on: `${y}-12-08`, ends_on: `${y}-12-31`, expected_effect: 'demand_up', confidence: 0.5,
      summary: 'Commuter demand dips but leisure and airport demand rise over the holiday period.' });
  }
  return out;
}

/* ── 2. Ramadan / Eid, computed rather than fetched ─────────────────────── */
/* MEASURED, production /api/status, 2026-09-02:

     events incremental partial
       ramadan 2025: TypeError: fetch failed (ETIMEDOUT) …/hToG/01-09-1446
       ramadan 2026: TypeError: fetch failed (ETIMEDOUT) …/hToG/01-09-1447
       ramadan 2027: TypeError: fetch failed (ETIMEDOUT) …/hToG/01-09-1448

   The same failure as external.js and the same host, on the simplest endpoint
   Aladhan has — a single date conversion, which rules out "the calendar
   endpoints are slow": nothing is reached to be slow. The full diagnosis, and
   why the three other candidates were ruled out, is in external.js beside
   hijriOf().

   `hToG/01-09-<hy>` asks which Gregorian day is 1 Ramaḍān. That is arithmetic
   on a deterministic calendar, so it is done here. gregorianOfHijri agrees
   with the three rows this collector wrote WHEN Aladhan was still reachable —
   /api/events today holds Ramadan 1446 → 2025-03-01, 1447 → 2026-02-18,
   1448 → 2027-02-08, and it reproduces all three exactly.

   And it fixes an off-by-one the network version could not see. Ramadan is 29
   or 30 days depending on the year; `start + 29` assumed 30. Ramadan 1446 has
   29, so production's stored row ends 2025-03-30 — which is 1 Shawwāl, the
   Eid day, already claimed by the eid_fitr row beginning the same date. The
   month now ends where Shawwāl begins, whichever length the year has. */
export function ramadanEvents(years, failed = []) {
  const out = [];
  const dayAfter = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  for (const y of years) {
    // The Hijri year overlapping Gregorian year y.
    const hy = Math.round((y - 622) * 1.0307);
    const start = gregorianOfHijri(hy, 9, 1);          // 1 Ramaḍān
    const shawwal = gregorianOfHijri(hy, 10, 1);       // 1 Shawwāl — Eid al-Fitr
    if (!start || !shawwal) {
      /* Unreachable for any year this product asks about (ICU's Umm al-Qura
         tables run 1300–1600 AH), and reported rather than skipped if it ever
         is not: silence here is what put the collector two days behind. */
      log.warn(SRC, `ramadan ${y} not convertible`, { hy });
      failed.push(`ramadan ${y}: no Gregorian date for 01-09-${hy}`);
      continue;
    }
    const endOfRamadan = dayAfter(shawwal, -1);
    const eidEnd = dayAfter(shawwal, 2);
    out.push({ source: 'calendar', code: 'ramadan', title: `Ramadan ${hy}`, category: 'holiday', scope: 'uae',
      starts_on: start, ends_on: endOfRamadan, expected_effect: 'demand_down', confidence: 0.85,
      summary: 'Few bookings by day and many after sunset, when the fast ends. Working hours are shorter across the UAE.' });
    out.push({ source: 'calendar', code: 'eid_fitr', title: `Eid al-Fitr ${hy}`, category: 'holiday', scope: 'uae',
      starts_on: shawwal, ends_on: eidEnd, expected_effect: 'demand_up', confidence: 0.7,
      summary: 'Multi-day public holiday: leisure, family visiting and airport demand spike together.' });
  }
  return out;
}

/* ── 3. news: headlines that plausibly move a Dubai fleet ──────────────── */
// GDELT allows ~1 request / 5s. We make a handful of narrow queries, once per run.
const NEWS_QUERIES = [
  { code: 'gulf_conflict', q: '("Iran" OR "Strait of Hormuz" OR "Red Sea") (conflict OR strike OR attack OR war)', category: 'geopolitical', scope: 'regional' },
  { code: 'uae_travel', q: '("UAE" OR "Dubai") (tourism OR "travel demand" OR airport OR visa)', category: 'economic', scope: 'uae' },
  { code: 'dubai_transport', q: '("Dubai") (taxi OR "ride hailing" OR RTA OR transport)', category: 'regulatory', scope: 'dubai' },
  { code: 'fuel_energy', q: '("UAE fuel price" OR "petrol price" OR "electricity tariff")', category: 'economic', scope: 'uae' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchNews(failed = []) {
  const arts = [];
  for (const nq of NEWS_QUERIES) {
    try {
      const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(nq.q)}`
        + `&mode=artlist&maxrecords=10&format=json&timespan=7d&sort=hybridrel`;
      const { data } = await http(url, { timeoutMs: 30000, retries: 1, expect: 'json' });
      if (typeof data === 'string') {
        log.warn(SRC, `gdelt throttled for ${nq.code}`);
        failed.push(`news ${nq.code}: gdelt throttled`);
        await sleep(6000); continue;
      }
      for (const a of (data?.articles || [])) {
        arts.push({ ...nq, title: a.title, url: a.url, domain: a.domain, seendate: a.seendate });
      }
    } catch (e) {
      log.warn(SRC, `news ${nq.code} failed`, { err: String(e).slice(0, 80) });
      failed.push(`news ${nq.code}: ${String(e).slice(0, 110)}`);
    }
    await sleep(6000);                                   // respect the 1-per-5s limit
  }
  return arts;
}

// Ask an LLM whether a headline plausibly affects Dubai ride demand, and how.
// Conservative by design: default to "unknown / low confidence" rather than inventing a story.
export function classifyPrompt(articles) {
  const list = articles.slice(0, 30).map((a, i) => `${i}. ${a.title}`).join('\n');
  return `You assess whether news affects a taxi/ride-hailing fleet operating in Dubai, UAE.
For each headline return: index, effect (demand_up|demand_down|supply_down|risk_up|none), confidence 0-1, and one short reason.
Be strict: most headlines have no measurable effect on a Dubai fleet — use "none" with low confidence unless the link is direct and material.
Return ONLY a JSON array like [{"i":0,"effect":"none","confidence":0.1,"reason":"..."}].

${list}`;
}

/* The classifier's request, on its own so a test reads it without a network.
   ─────────────────────────────────────────────────────────────────────────
   THE THINKING SWITCH WAS MISSING HERE. The analyst moved to ModelArk on
   2026-11-16 and src/analyst.js proposeBody and src/credmodel.js both send
   {thinking: {type: 'disabled'}} through src/config.js thinkingSwitch —
   because ModelArk's hybrid models (Seed 2.0 Pro is the default) reason
   before they answer unless told not to, and the analyst's first tenure on
   ModelArk ended with every pass timing out (242 s: 120 s, twice). This
   caller reads the same config.analystModel and sent the bare body, so the
   classifier was the one ModelArk caller left thinking: 90 seconds and one
   retry for thirty headlines on a model that spends minutes before its first
   token. Sent where the endpoint understands it (ModelArk, MiniMax) and
   nowhere else — an unknown field is a 400 on a stricter server. */
export function classifyBody(prompt, m = config.analystModel) {
  return {
    model: m.model, messages: [{ role: 'user', content: prompt }], max_tokens: 1600,
    ...(thinkingSwitch(m.baseUrl) ? { thinking: { type: 'disabled' } } : {}),
  };
}

export async function classifyNews(articles, failed = []) {
  if (!articles.length || !config.analystModel?.apiKey) return [];
  const prompt = classifyPrompt(articles);
  try {
    const { data } = await http(`${config.analystModel.baseUrl}/chat/completions`, {
      method: 'POST', timeoutMs: 90000, retries: 1,
      headers: { authorization: `Bearer ${config.analystModel.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(classifyBody(prompt)),
    });
    const txt = data?.choices?.[0]?.message?.content || '';
    /* The analyst's bracket matcher, not `txt.match(/\[[\s\S]*\]/)`. The
       greedy regex spans the first [ to the last ], so a model that answers,
       reconsiders in prose and answers again — which MiniMax-M3 did to the
       analyst (src/analyst.js jsonArrays) — parsed to a thrown SyntaxError
       here, and every headline of the run was lost to one revision. An
       answer with no readable array is still reported — it used to throw
       into the catch below, and a classifier that said nothing usable is not
       a quiet news week. */
    const { arr, error } = lastJsonArray(txt);
    if (!arr) failed.push(`classifier: ${error}`);
    return arr || [];
  } catch (e) {
    log.warn(SRC, 'llm classify failed', { err: String(e).slice(0, 100) });
    failed.push(`classifier: ${String(e).slice(0, 110)}`);
    return [];
  }
}

/* ── break detection + attribution ─────────────────────────────────────── */
/* ── break decisions, kept pure so they can be tested ──────────────────────
   Everything here is arithmetic over two month summaries. The IO around it —
   reading trips, looking up overlapping events, writing metric_break — lives in
   detectBreaks below. The bug these functions exist to prevent was invisible
   precisely because the only test reimplemented the logic instead of calling
   it. */

export const prevMonth = (m) => {
  const [y, mm] = m.split('-').map(Number);
  return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`;
};

// `a` and `b` are consecutive-month summaries: { m, trips, drivers, attributed }.
// Returns null when the pair is not worth reporting as a break.
export function breakBetween(a, b, { minChange = 0.30, minTrips = 20 } = {}) {
  if (!a || !b) return null;                       // no observed neighbour: a gap, not a break
  if (prevMonth(b.m) !== a.m) return null;         // never compare across missing months
  if (a.trips < minTrips && b.trips < minTrips) return null;
  const change = a.trips ? (b.trips - a.trips) / a.trips : 0;
  if (Math.abs(change) < minChange) return null;

  // Driver counts only compare when both months carry driver ids. The
  // telematics feed does not, so an FMS-only month would otherwise read as
  // "every driver left".
  const comparable = a.attributed > 0 && b.attributed > 0;
  const dChange = comparable && a.drivers ? (b.drivers - a.drivers) / a.drivers : null;
  const prodA = a.trips / (a.drivers || 1), prodB = b.trips / (b.drivers || 1);
  const pChange = comparable && prodA ? (prodB - prodA) / prodA : null;

  // Fewer drivers (supply) versus each driver doing less (demand). Without
  // comparable driver counts we cannot separate the two, and saying so beats
  // picking one.
  let attribution = 'unattributable';
  if (comparable) {
    attribution = 'mixed';
    if (Math.abs(pChange) > Math.abs(dChange) * 2) attribution = 'demand';
    else if (Math.abs(dChange) > Math.abs(pChange) * 2) attribution = 'supply';
  }
  return {
    change_pct: change,
    drivers_from: comparable ? a.drivers : null,
    drivers_to: comparable ? b.drivers : null,
    driver_change_pct: dChange, productivity_change_pct: pChange, attribution,
  };
}

/* The last day of a YYYY-MM, by integer arithmetic. Date.UTC(y, m, 0) is the
   zeroth day of the NEXT month, which is the last day of this one — and it
   knows about February. No clock is read, so this cannot drift with the zone
   the container happens to run in. */
const lastDayOf = (m) => {
  const [y, mm] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10);
};

export async function detectBreaks() {
  // `HAVING count(*) > 20` used to drop thin months from the series. Combined
  // with comparing adjacent ROWS rather than adjacent MONTHS, that let October
  // 2025 sit next to August 2026 and produce a confident "-91% break" spanning
  // ten months in which nothing had been collected at all.
  /* AT TIME ZONE 'Asia/Dubai' before the truncation, not after it.
     ─────────────────────────────────────────────────────────────────────────
     requested_at is TIMESTAMPTZ and Postgres runs its session in UTC, so a
     bare date_trunc('month', …) cut the year on the UTC clock. Dubai is UTC+4
     with no daylight saving, so every month boundary leaked its first four
     hours backwards: a booking taken at 01:00 Dubai on the 1st is 21:00 UTC on
     the last day of the month before, and was counted against it.

     MEASURED over the real Uber year on disk (160,915 trips, 2025-09..2026-08):
     4.95% of all trips fall in Dubai hours 00:00-03:59 — hour 00 alone carries
     3,434, more than 04, 05 and 06 together — and 495 of them sit on the 1st
     of a month, which is what the old statement misfiled. The two bucketings
     disagree by up to 209 trips a month (December 2025: 19,020 Dubai against
     19,229 UTC, 1.1%). On that year it moved the reported size of a break
     rather than the verdict — Feb→Mar 2026 is -75.8% either way — but
     value_from/value_to are printed on #causes as the fleet's monthly trip
     counts, and there is no year in which the UTC month is the right one.

     Named by test/timezone.test.mjs at src/sources/events.js:211. */
  const rows = await q(
    `SELECT to_char(date_trunc('month', requested_at AT TIME ZONE 'Asia/Dubai'), 'YYYY-MM') AS m,
            platform,
            count(*)::int trips, count(distinct driver_ext_id)::int drivers,
            count(*) FILTER (WHERE driver_ext_id IS NOT NULL)::int attributed
     FROM trip GROUP BY 1,2 ORDER BY 2,1`);
  const byPlatform = {};
  for (const r of rows) (byPlatform[r.platform] ||= new Map()).set(r.m, r);

  /* The month that has not finished is not a month you can compare.
     ─────────────────────────────────────────────────────────────────────────
     MEASURED, production /api/breaks on 2026-09-02. The four most recent rows
     it serves — one per platform, every one with period_to 2026-09-01 and
     detected_at 2026-09-01, against a September that was one day old:

       uber   2026-08-01 -> 2026-09-01  12427 -> 1011  -91.9%  demand
       fms    2026-08-01 -> 2026-09-01  11214 ->  889  -92.1%  unattributable
       hotel  2026-08-01 -> 2026-09-01    920 ->   54  -94.1%  mixed
       yango  2026-08-01 -> 2026-09-01     29 ->    7  -75.9%  mixed

     None of those is a break. All four are the calendar, and they are the
     four largest "collapses" the page has ever shown.

     The running month is dropped rather than clipped or pro-rated. Comparing a
     part-month against a whole one is the bug; comparing a pro-rated guess
     against a measurement would be the same bug wearing arithmetic. The month
     becomes comparable the day it ends, and the next run reports it then.

     dubaiMonth(), not getUTCMonth(): between 20:00 and midnight UTC on the last
     day of a month it is already the next month in Dubai, which is exactly when
     the first trips of the new month arrive. */
  const openMonth = dubaiMonth();

  /* Every (metric, grain, platform, period_from, period_to) this run decided is
     still a break, and the platforms it was in a position to decide anything
     about at all. The third DELETE below removes the rows that are missing from
     `confirmed` — see the comment on it for why the run has to keep this list
     rather than trust the table. `covered` is read off byPlatform, which is
     built from the trip table a few lines above, so it names exactly the
     platforms whose monthly series this run actually recomputed. */
  const confirmed = [];
  const covered = Object.keys(byPlatform);

  let n = 0;
  for (const [platform, series] of Object.entries(byPlatform)) {
    for (const [m, b] of series) {
      if (m >= openMonth) continue;                   // still running, or ahead of the clock
      const verdict = breakBetween(series.get(prevMonth(m)), b);
      if (!verdict) continue;
      const a = series.get(prevMonth(m));
      const fromDate = `${a.m}-01`, toDate = `${b.m}-01`;
      /* The candidate window is both months IN FULL. period_to is the first of
         the later month because it is the break's key, and passing that key as
         the search bound meant an event was only a candidate if it overlapped
         month A plus one single day — so nothing that happened after the 1st of
         the month whose numbers actually moved could ever be offered as a
         cause.

         MEASURED, production /api/breaks?platform=uber on 2026-09-02. The
         largest real break the page shows, 2026-02-01 -> 2026-03-01, -76.2%,
         carries exactly two candidates:

           Ramadan 1447           2026-02-18..2026-03-19
           Dubai high season      2025-11-01..2026-03-31

         Eid al-Fitr 1447 — a multi-day UAE public holiday, written by this
         same file, 2026-03-20..2026-03-22 — sits inside the very month the
         trips collapsed into and was excluded by one bound. The news tier
         above writes single-day rows (starts_on = ends_on = the seendate), so
         by the same arithmetic none of them dated after the 1st of the later
         month could ever have been a candidate either — that part is read off
         the code rather than measured against a stored break. */
      /* A WEB-SEARCH LEAD IS A CANDIDATE ONLY BEHIND THE RECORD'S OWN, AND
         SAYS WHAT IT IS (EVW review, 2026-11-16).
         ───────────────────────────────────────────────────────────────────
         The web tier (events_web.js) writes leads for the next 21 days into
         this same table, and a month after it ships every one of them sits
         inside a finished month — so this lookup, which read no source and
         ranked on confidence alone, would have offered them as causes of a
         break in place of the derived dates and the classified news: a model's
         0.8 for "a concert that will move demand" outranks Dubai high season
         (0.8 ties, 0.75 summer), and one daily search can write a dozen leads
         for a month, re-worded day to day. Eight slots, and the copy the card
         printed carried no source, so a lead read exactly like Ramadan.
         Now `source` and `url` travel with each candidate, web leads sort
         after every other source (then by confidence), and the break card
         labels them "web search" the way the rest of #causes does. Reproduced
         on PGlite in test/events_web.test.mjs: nine 0.95 leads in the later
         month pushed a 0.6 seasonal row out of the candidates. */
      const events = await q(
        `SELECT source, title, category, scope, starts_on, ends_on, expected_effect, confidence, summary, url
         FROM world_event
         WHERE starts_on <= $2 AND coalesce(ends_on, starts_on) >= $1
         ORDER BY (source = 'web'), confidence DESC NULLS LAST LIMIT 8`, [fromDate, lastDayOf(b.m)]);

      /* detected_at is passed rather than left to the column default because
         upsert() builds its DO UPDATE SET from the keys of this object, so a
         column that is not named here is inserted once and never touched
         again — a row re-confirmed by every run since would still carry the
         date it first appeared. Nothing on #causes prints it; it is read when
         someone asks of a stored row "was this still true at the last run, or
         is it left over", which is the whole question the DELETE below exists
         to answer, and the answer is worth more from a timestamp than from
         inference. */
      await upsert('metric_break', {
        metric: 'trips', grain: 'month', platform, fleet_id: null,
        period_from: fromDate, period_to: toDate,
        value_from: a.trips, value_to: b.trips,
        ...verdict, candidate_events: JSON.stringify(events),
        detected_at: new Date(),
      }, ['metric', 'grain', 'platform', 'period_from', 'period_to']);
      confirmed.push(`trips|month|${platform}|${fromDate}|${toDate}`);
      n++;
    }
  }

  // Breaks written by the old row-adjacent logic span months we never observed.
  // Their primary key includes the bogus period, so recomputation cannot
  // overwrite them — they have to be deleted.
  const { rowCount } = await pool.query(
    `DELETE FROM metric_break
     WHERE grain = 'month'
       AND period_to <> (period_from + interval '1 month')::date`);
  if (rowCount) log.info(SRC, 'cleared breaks spanning unobserved months', { removed: rowCount });

  /* And the ones written against a month that had not finished.
     ─────────────────────────────────────────────────────────────────────────
     Deleting is not tidiness, it is the only way these ever leave. The upsert
     above only fires while a pair still qualifies as a break, so once September
     finishes and Aug→Sep turns out to be an ordinary month-over-month move,
     breakBetween returns null, nothing is written, and the -91.9% row inserted
     on 1 September stays on #causes for ever with its partial value_to. The
     four rows production serves today are all of that shape. */
  const stale = await pool.query(
    `DELETE FROM metric_break
     WHERE grain = 'month' AND period_to >= $1::date`, [`${openMonth}-01`]);
  if (stale.rowCount) {
    log.info(SRC, 'cleared breaks measured against an unfinished month',
      { removed: stale.rowCount, month: openMonth });
  }

  /* And — the general case the two DELETEs above are each one instance of — the
     ones this run no longer recognises at all.
     ─────────────────────────────────────────────────────────────────────────
     metric_break is written by upsert and read by /api/breaks, and until this
     statement existed nothing ever removed a pair that had stopped qualifying.
     A row is only rewritten while breakBetween still returns a verdict for it,
     so the moment a backfill fills in the months behind it, or a re-pull
     restates a month, or the pair simply falls back under the 30% threshold,
     the old numbers stop being recomputed and are served for ever.

     RE-MEASURED on 2026-09-05, production /api/breaks against
     /api/trend/monthly?platform=… — bookings plus telematics journeys, which
     is the pair of numbers the count(*) above adds together, because a trip
     row is either a booking or the tracker's own view of one. Thirty-four
     stored rows, of which nine disagree with the live series, and SIX of those
     nine have the sign inverted. The first version of this comment said four:
     it was counting its own example list, which already held five, and it had
     never looked at uber 2026-06 -> 07. All six, in full:

       fms  2025-11 -> 12  stored    714 ->  4,537  +535.4%   live 16,074 -> 11,865  -26.2%
       fms  2025-12 -> 01  stored  4,537 ->    119   -97.4%   live 11,865 -> 13,674  +15.2%
       fms  2026-01 -> 02  stored    119 ->  5,671 +4,665.5%  live 13,674 -> 11,724  -14.3%
       fms  2026-04 -> 05  stored  6,296 ->  3,576   -43.2%   live  6,485 ->  7,781  +20.0%
       fms  2026-05 -> 06  stored  3,576 ->  7,444  +108.2%   live  7,781 ->  7,445   -4.3%
       uber 2026-06 -> 07  stored  6,702 ->  9,676   +44.4%   live 10,047 ->  9,655   -3.9%

     Two of the other three keep the direction and lose the size — uber
     2025-07 -> 08 stored +46.8% against a live +22.6%, uber 2026-05 -> 06
     stored +51.0% against a live +3.5% — and the ninth is fms 2024-09 -> 10,
     which has no live counterpart at all and is the paragraph after next.

     Five of the twelve cards #causes renders are wrong on those numbers,
     re-counted today over the twelve largest absolute changes, which is the
     order the page sorts and slices them in. And the page contradicts itself
     in one screen: its own KPI tile reads "LARGEST MOVE +1,029%" — still
     +1,029%, 2025-03 to 2025-04, on today's series — directly above a card
     list whose largest card is "+115,800%". The tile is computed from the live
     series and the cards are read from this table, so the two only agree when
     this table is a function of the series, which is what deleting the
     unconfirmed rows makes it.

     AND THAT +115,800% CARD IS NOT WHAT THIS COMMENT FIRST CALLED IT. It said
     "a boundary row from before the FMS history was backfilled", and the
     arithmetic refuses that reading. The row is fms 2024-09 -> 10, 6 -> 6,954,
     and 6 + 6,954 = 6,960 — exactly what /api/trend/monthly?platform=fms
     serves for 2024-10 today, and exactly what that month's thirty-one rows on
     /api/trips/daily sum to. A backfill ADDS journeys and would leave today's
     October larger than the pair; this pair conserves them to the journey. It
     was not the data that arrived, it was the month boundary that moved.

     Dubai-bucketed, the FMS telematics history begins on 2024-10-01: every day
     of September 2024 is empty and the first day carries 72 journeys. This
     statement cut the year on the UTC clock until 131ab1f, on 2 September
     2026, gave it AT TIME ZONE 'Asia/Dubai', and Dubai is UTC+4, so the last
     four hours of a UTC month are the first four hours of the next Dubai one.
     Six of that first morning's 72 journeys are stamped before 04:00 Dubai —
     2024-09-30 20:00 UTC or later — and the old query counted those six as the
     whole of September 2024.

     The table still carries the proof: the row keyed 2024-10 -> 11 says
     October was 6,960 and the row keyed 2024-09 -> 10 says it was 6,954, two
     stored values for one month. The Dubai-clock run rewrote the first and
     could not reach the second, because under Dubai months fms has no 2024-09
     at all and no pair with that period_from is ever recomputed. So the row is
     legitimate history of an old bucketing and stale as a statement about the
     fleet, which is the same verdict this DELETE was already written for — a
     row that recomputation cannot restate can only be removed. (6,954 is what
     the UTC clock made of October on the day that row was written, not a
     number today's series can reproduce: the same four-hour shift at the other
     end of the month would have pulled some of 1 November's small hours into
     it. That is the point rather than a caveat.)

     WHAT THE PAGE DOES WITH AN EMPTY RESULT, which this statement makes an
     ordinary state rather than a startup one. api/public/causes.js renders a
     card per stored row, and when it has none while /api/trend/monthly still
     reports a move it prints "Breaks are visible in the trend above, but the
     collector has not yet written its decomposition for them. It runs on the
     next collection." After this DELETE an empty result usually means the
     opposite of that sentence — the run happened and decided the pair is not a
     break. The two sets are built differently on purpose: the endpoint
     compares BOOKINGS alone and compares into the month still running, this
     file compares bookings plus telematics and refuses the running month, so
     they can disagree with neither side wrong. MEASURED on 2026-09-05,
     /api/breaks?platform=yango serves nothing while the same month range on
     /api/trend/monthly?platform=yango reports 2026-08 -> 09 at -76%, and every
     fleet chip is the same shape because every row this file writes carries
     fleet_id NULL. The
     yango case is already live: it is the open-month DELETE above, deployed in
     131ab1f, emptying a platform whose only 30% move ran into the month in
     progress. This statement generalises it to any platform whose stored rows
     the current series no longer supports. Left for the lane that owns
     causes.js — a caption is not this file's to write — and recorded here
     because these two DELETEs are what make it a caption anyone will read.

     WHAT THIS IS SCOPED TO, and why the scope is not optional. A DELETE that
     said only `grain = 'month'` would turn a stale-row bug into a data-loss
     bug, because "not confirmed by this run" and "not true" are only the same
     statement over the space the run actually examined. This run examines
     metric 'trips' at grain 'month' with fleet_id NULL — those three are
     literals in the upsert above — for the platforms in `covered`, and no
     others. So the statement is fenced on all four. A fleet-scoped row, a
     'week' row, a 'revenue' row, or a row for a platform with no trips in the
     table was never a candidate for the upsert and is not this run's to judge;
     it survives. In particular, if the trip table is empty or unreadable,
     `covered` is empty, `platform IN (…)` matches nothing, and a run that
     measured nothing deletes nothing — which is the failure mode that matters,
     since a wrong break row is a correctable embarrassment and a wiped table
     is not.

     The key list is passed as JSON rather than as a text array so that the
     same statement runs unchanged on the driver in production and on PGlite in
     test/break_month_grain.test.mjs. NOT IN over an empty set is true, so a
     platform that was examined and yielded no qualifying pair correctly loses
     all of its rows. */
  const unconfirmed = await pool.query(
    `DELETE FROM metric_break
     WHERE grain = 'month' AND metric = 'trips' AND fleet_id IS NULL
       AND platform IN (SELECT jsonb_array_elements_text($1::jsonb))
       AND metric || '|' || grain || '|' || platform || '|'
           || period_from::text || '|' || period_to::text
           NOT IN (SELECT jsonb_array_elements_text($2::jsonb))`,
    [JSON.stringify(covered), JSON.stringify(confirmed)]);
  if (unconfirmed.rowCount) {
    log.info(SRC, 'cleared breaks the current series no longer supports',
      { removed: unconfirmed.rowCount, kept: confirmed.length, platforms: covered.length });
  }

  return n;
}

export async function collect({ mode = 'incremental' } = {}) {
  /* Three fetches under here swallow independently — the Hijri lookup, each
     news query, and the classifier — and the run status was the literal 'ok'
     above all of them, so this source could only ever report 'ok' or a thrown
     error. It is the same construction that let external.js report ok for two
     days with a dead calendar behind it; fixed here before it does. */
  const failed = [];
  try {
    /* The Dubai year, not the UTC one. Between 20:00 and midnight UTC on 31
       December it is already next year in Dubai, and this is the number that
       decides which years of seasonal and Ramadan rows get written. The window
       is generous (yNow-2 .. yNow+1) so a slip would not have emptied the
       table, but a calendar key taken off the wrong clock is the bug this file
       is being audited for. */
    const yNow = Number(dubaiMonth().slice(0, 4));
    const seasonal = seasonalEvents(yNow - 2, yNow + 1);
    const ramadan = ramadanEvents([yNow - 1, yNow, yNow + 1], failed);
    let rows = [...seasonal, ...ramadan];

    // news tier (best-effort; never blocks the rest)
    let newsRows = [];
    try {
      /* GDELT answers an English query with headlines in every language, and
         the thirty that reach the classifier were partly Chinese, Turkish and
         Dutch: nobody here could read what it kept (src/event_fold.js). */
      const arts = (await fetchNews(failed)).filter((a) => isEnglish(a.title));
      const verdicts = await classifyNews(arts, failed);
      const byIdx = Object.fromEntries(verdicts.map((v) => [v.i, v]));
      newsRows = arts.slice(0, 30).map((a, i) => {
        const v = byIdx[i];
        if (!v || v.effect === 'none' || (v.confidence ?? 0) < 0.4) return null;   // keep only material ones
        const day = a.seendate ? `${a.seendate.slice(0, 4)}-${a.seendate.slice(4, 6)}-${a.seendate.slice(6, 8)}` : null;
        if (!day) return null;
        return { source: 'news', code: a.code, title: (a.title || '').slice(0, 300), category: a.category, scope: a.scope,
          starts_on: day, ends_on: day, expected_effect: v.effect, confidence: v.confidence,
          url: a.url, summary: v.reason, raw: { domain: a.domain } };
      }).filter(Boolean);
    } catch (e) {
      log.warn(SRC, 'news tier skipped', { err: String(e).slice(0, 80) });
      failed.push(`news tier: ${String(e).slice(0, 110)}`);
    }

    /* The web tier (events_web.js). It decides for itself whether a search
       is due (once a Dubai day; six hours after a failure), writes its own
       rows and records its outcome as its own run — source 'events', mode
       'web' — so the reason it could not search stays on /api/status between
       the incremental runs that do not ask. Only a fault in the tier's own
       machinery (reading collection_run, writing world_event) lands here, and
       then it is this run's failure too. */
    let web = { ran: false, written: 0 };
    try {
      web = await collectWeb();
    } catch (e) {
      log.warn(SRC, 'web search tier failed', { err: String(e).slice(0, 120) });
      failed.push(`web search tier: ${String(e).slice(0, 110)}`);
    }

    rows = [...rows, ...newsRows];
    const written = (rows.length ? await upsertMany('world_event', rows, ['source', 'code', 'starts_on', 'title']) : 0)
      + (web.written || 0);
    const breaks = await detectBreaks();
    await logRun({ source: SRC, fleet_id: null, mode, rows_written: written + breaks,
      status: !failed.length ? 'ok' : (written + breaks > 0 ? 'partial' : 'error'),
      error: failed.length ? failed.slice(0, 4).join('; ').slice(0, 400) : null });
    log.info(SRC, 'done', { seasonal: seasonal.length, ramadan: ramadan.length,
      news: newsRows.length, web: web.ran ? (web.written || 0) : 'not due', breaks, failed: failed.length });
  } catch (e) {
    await logRun({ source: SRC, fleet_id: null, mode, status: 'error', error: String(e) });
    log.error(SRC, 'failed', { err: String(e) });
  }
}

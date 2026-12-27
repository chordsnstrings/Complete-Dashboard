/* A tab called Today that did not show today.
   ─────────────────────────────────────────────────────────────────────────
   Measured on production, 5 September 2026 at 06:45 Dubai. The phone's first
   tab was headed "Today", subtitled THIS MONTH, and led with "773 bookings a
   day" over four complete days; its chart was captioned "4 complete days,
   today excluded — it is still filling", and the only mention of the current
   day was the last clause of the lede paragraph. The desktop landed on Unit
   economics over a thirty-day window and had no line about the current day at
   all. Meanwhile /api/day for that date held 21 bookings, 16 completed, AED
   964 in fares and 70 of 264 vehicles reporting a position.

   The exclusion of today from the daily RATE is correct and stays — a part-day
   averaged in reads as a collapse, which is the bug that put it there. What
   was missing is the day stated in its own right, beside the window.

   This file holds down the three things that make that honest:
     · which money figure a live line may show, and which it may not
     · that it is absent rather than zero before the first booking lands
     · that both shells say it the same way, from the same module */
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const mod = readFileSync('api/public/today.js', 'utf8');
const app = readFileSync('api/public/app.js', 'utf8');
const phone = readFileSync('api/public/m/screens.js', 'utf8');
const html = readFileSync('api/public/index.html', 'utf8');
const css = readFileSync('api/public/app.css', 'utf8');
const server = readFileSync('api/server.js', 'utf8');

console.log('\nthe figure it shows is a measurement of today');

/* /api/day carries two money figures and the band now shows both, because they
   answer different questions: `revenue` is the price on the bookings taken
   since midnight, `accounted` is what the fleet is actually credited with — a
   fare where the channel publishes one, the platform's payout where it
   publishes a payout instead.

   This assertion used to FORBID `accounted`, on the argument that it is a
   frozen seventh of a weekly statement and therefore a projection. That did
   not survive measurement: polled minutes apart on the afternoon of 5
   September the fares half stood still at AED 3,211 while the payout half
   moved 20,431.69 to 20,906.66 — the collector writing rows, not a statement
   being re-spread. So the rule it was protecting is unchanged and the test of
   it moves: a live line may carry money in, and must carry the two halves
   beside it, so no reader has to guess which part is a fare and which a
   payout. Pinned to that property rather than to the absence of a word. */
check('it reads the day’s own fares',
  /fares: num\(h\.revenue\)/.test(mod),
  'the price on the bookings taken since midnight');
check('…and money in, the figure the fleet is credited with',
  /money: num\(h\.accounted\)/.test(mod));
/* THREE halves, AND THEY HAVE TO ADD UP TO THE TOTAL ABOVE THEM.
   ──────────────────────────────────────────────────────────────────────────
   api/income_sql.js counts a channel on its statement net where it files one,
   so the band carries that too. The payout line briefly read reported_payouts
   on the argument that accounted_payouts "would have shown the fleet a couple
   of hundred dirhams of payouts on a day it was wired six figures" — true, and
   the cure was worse: on 2026-09-08 at 18:44 the phone drew AED 6,711 over
   "2,649 fares · 17,010 payouts", two numbers summing to 19,659, naming a
   figure /api/kpis reports on the same response as `uncounted_payouts`, and
   omitting the 4,062 of statement net that was most of the total.

   The rule is unchanged and this is what obeying it looks like: the caption
   names the three things `accounted` is made of and nothing else. What was
   wired and not counted is a real question, and it gets a sentence of its own
   under its own name rather than a slot in the tile's arithmetic. */
check('…which never travels without its halves named',
  /moneyFares: num\(h\.accounted_fares\)/.test(mod)
  && /moneyStatements: num\(h\.accounted_statements\)/.test(mod)
  && /moneyPayouts: num\(h\.accounted_payouts\)/.test(mod),
  'a total whose composition is unstated is the figure this product exists to stop printing');
{
  const halves = (mod.match(/export const moneyHalves[\s\S]*?\.filter\(Boolean\)/) || [''])[0];
  check('…and the caption is built only from the halves that ARE in the total',
    /moneyStatements/.test(halves) && /moneyFares/.test(halves)
    && /moneyPayouts/.test(halves) && !/moneyWired/.test(halves),
    'a caption naming a figure the total excludes is worse than no caption');
  check('what a platform wired but the total excludes is carried under its own name',
    /moneyWired: num\(h\.reported_payouts\)/.test(mod)
    && /export const wiredNote/.test(mod)
    && /count the week twice/.test(mod),
    'AED 19,160 of Uber payout invisible beside a five-figure total is how a dashboard gets disbelieved');
}
/* TRIP VALUE — the question the band is actually opened with, and the one it
   could not answer. Measured on production 2026-09-08 at 20:07: AED 2,874 over
   664 bookings, because 0 of the day's 596 Uber bookings had reached the weekly
   report yet, against AED 35,965 over 675 for the day before. The estimate that
   fills the gap lives in this one module so the two shells cannot word it
   differently, and it may never lose the mark that says it is one. */
check('the band carries what the day is expected to come to, not only what is priced',
  /expected: num\(h\.expected_revenue\)/.test(mod)
  && /projectedBookings: num\(h\.projected_bookings\)/.test(mod));
check('…and an estimate can never be printed as a measurement',
  /export const tripValue/.test(mod) && /estimated: true/.test(mod)
  && /estimated \\u00b7/.test(mod),
  'the word estimated stays with it (the rounding went on 2026-12-25: the same estimate read AED 32,040 in the strip and AED 32,038.75 on the page)');
/* The phone's Today was rebuilt on 2026-12-25 (Stage 6): the day's Gross and
   Net Revenue against the target, in the desktop strip's own words, in place of
   the "Today so far" card and its mixed "Net earnings". test/phone_figures
   holds the figures of the two equal; what is read here is that the rules this
   file was written for still stand in the new code. */
check('…and both shells mark it from that one flag, with the same word',
  /const est = R \? R\.estimate : tv\.estimated;/.test(phone) && /est \? `\$\{T\.GROSS_REVENUE\} \(est\.\)` : T\.GROSS_REVENUE/.test(phone) && /tv\.estimated \? 'Gross Revenue \(est\.\)' : 'Gross Revenue'/.test(app));
check('a channel with no settled day behind it is named, not valued at another channel\u2019s price',
  /unrated: num\(h\.unrated_bookings\)/.test(mod)
  && /now\?\.unrated \?/.test(phone) && /not in the estimate\./.test(phone),
  'absent with a reason, and the reason has to be the true one');
/* A stale module is a real state, not a hypothetical: on 2026-09-06 a phone
   rendered a new m/screens.js against a cached today.js with no `money` field
   and printed "no channel has been credited yet today" while /api/day was
   answering 2616.27. The two absences must not share a sentence. */
check('the module reports whether the server answered at all, not just the value',
  /moneyAnswered: h\.accounted !== undefined/.test(mod),
  'a missing field and a nil figure are different facts');
check('…and the phone never says nothing was booked when nothing answered',
  /if \(!R && !P && now\?\.bookings == null\) \{[\s\S]{0,90}Today could not be read just now/.test(phone));
/* And the header that made it possible. A module served
   stale-while-revalidate is USED stale, so two modules of one program drift
   apart for as long as the window allows — seven days, as shipped. */
check('code revalidates before use, so the module graph cannot run mixed versions',
  /\.\(\?:js\|mjs\|css\)\$/.test(server) && /index\.html'\) \|\| code/.test(server),
  'js/css must not carry stale-while-revalidate');

/* The strip's money is Gross and Net Revenue since 2026-12-25 (MASTER-PLAN
   stage 1): Net is the Gross beside it times the share the Income Statement says the
   fleet kept over 14 settled days (keptShare; proved in arkiv_today). The phone's Today does the same sum with the same
   function since its own stage. */
check('the strip prints Net Revenue from the Income Statement, marked as an estimate',
  /finance\/income-statement/.test(mod) && /netEstimate\(tv\.amount, kept\)/.test(app) && /fact\('Net Revenue \(est\.\)'/.test(app) && !/net earnings/.test(app.slice(app.indexOf('async function todayNow('), app.indexOf('async function freshness('))));
check('…and the phone the same figure, from the same function', /net: netEstimate\(gross, kept\)/.test(phone) && !/label: 'Net earnings'/.test(phone));
/* The builder no longer takes the caller's fmt (2026-09-23): the halves are
   money, printed to the fils through ui.js fils(), and fmt() drops decimals. */
check('and the words of its halves have one builder',
  /export const moneyHalves = \(t\) =>/.test(mod) && /\$\{fils\(t\.moneyStatements\)\}/.test(mod),
  'one builder, so a second caller cannot compose the caption differently');
/* Absent, never zero — the same rule the rest of this card is built on. Before
   any channel has been credited today the tile is a sentence, not AED 0. */
check('a day with no Net Revenue says why rather than printing nought',
  /na: x\.net == null \? \(x\.gross == null \? 'needs Gross Revenue first' : kept\?\.why/.test(phone));
check('and it carries the count those fares cover',
  /priced: num\(h\.priced\)/.test(mod),
  'a fare total over an unstated number of bookings is the figure this product spent a month removing');
check('the fleet-wide caveat is stated, because /api/day takes no filters',
  /, both fleets\./.test(phone) && /does not follow the filters above it/.test(app),
  'a band that claimed to honour the channel chips would be lying about a figure it cannot filter');

console.log('\nabsent, never zero');

check('the day is marked started only when a booking has actually landed',
  /started: bookings != null && bookings > 0/.test(mod),
  'zero is a measurement, and before the first booking there is none to report');
check('and the lede says so, with the minute it is speaking at',
  /Nothing collected yet today, as of \$\{t\.asOf\} Dubai/.test(mod),
  'a row of noughts at 06:00 reads as a dead fleet');
check('both shells branch on it rather than printing the figures anyway',
  /if \(t\.started\)/.test(app) && /&& !now\?\.started\) \{/.test(phone));
check('…and the phone still names the cars, which are reporting either way',
  /with a tracker\} are reporting\.|with a tracker are reporting\./.test(phone),
  'a fleet with no trips yet at 06:00 still has vehicles on the road');

console.log('\none module, both shells');

check('the desktop imports the shared shape rather than building its own',
  /import \{ todayLive,.*\} from '\.\/today\.js'/.test(app));
check('and so does the phone',
  /import \{[^}]*\btodayLive\b[^}]*\} from '\.\.\/today\.js'/.test(phone),
  'a rule kept in one shell is a rule the other shell will contradict');
check('the clock is Dubai’s on both, from tz.js',
  /dubaiClock\(\)\.hhmm/.test(mod) && /import \{ dubaiDay, dubaiClock \}/.test(mod));

console.log('\nand it is above every page, not on one of them');

check('the band lives in the shell, outside #view',
  /id="todayNow"/.test(html)
  && html.indexOf('id="todayNow"') < html.indexOf('<section id="view">'),
  'every view replaces #view wholesale, so a band inside it would be one page’s');
check('and is painted on every render, beside freshness and the auth banner',
  /freshness\(\); authBanner\(\); todayNow\(\);/.test(app));
check('it starts hidden, so a failed fetch shows nothing rather than an empty box',
  /id="todayNow" class="todaynow" hidden/.test(html) && /host\.hidden = true/.test(app));
check('the phone puts it FIRST on the tab that is named after it',
  phone.indexOf('deck.append(dayHost)') > 0
  && phone.indexOf('deck.append(dayHost)') < phone.indexOf('await thisMonth('),
  'a Today tab that leads with the month is answering a question nobody opened it to ask');
check('and the tab’s subtitle no longer says only THIS MONTH',
  /today: \['Today', \(\) => `Now, then \$\{windowLabel\(\)/.test(phone));

console.log('\nit is live, and there is one today per screen');

/* api() is stale-while-revalidate: it returns the held body immediately and
   revalidates behind it. That is right for a page about a window and wrong for
   a band that stamps a Dubai clock time on itself — on production the band read
   56 bookings "as of 07:15" while the lede three inches below it, off a
   different endpoint, read 68. */
/* Since sign-in (2026-09-28) the band may also be `quiet` — a role that sees
   bookings only as totals is refused /api/day, and the strip says nothing
   rather than raising the page's withheld banner. Still an options object,
   so still off the store. */
check('the band takes api() off the stale-while-revalidate path',
  /api\(`\$\{path\}&t=\$\{minute\}`, \{ cache: 'no-store'(, \.\.\.\(quiet \? \{ quiet: true \} : \{\}\))? \}\)/.test(mod),
  'passing an options object is what stops api() reading and writing the store');
check('…and stamps the minute, for the caches it cannot pass an option to',
  /const minute = Math\.floor\(Date\.now\(\) \/ 60000\)/.test(mod),
  'the server cache is version-keyed and re-checks every 30s; a per-minute key costs one computation');
check('the phone\u2019s month lede reads the SAME today the card above it shows',
  /Today has \$\{fmt\(now\?\.started \? now\.bookings : soFar\)\} so far/.test(phone),
  'two numbers for today on one screen is the complaint the calendar window was built to answer');

console.log('\nand a low fares ratio is explained as the schedule it is');

check('the reason lives in one place',
  /export const FARES_LAG/.test(mod)
  && /separate payments report that Uber publishes hours after the ride/.test(mod) && /read every hour/.test(mod));
check('the desktop hangs it off the band when the ratio is short',
  /lag \? `[^`]*are priced so far\. \$\{FARES_LAG\}` : null/.test(app));
check('and the phone prints it in one line, having no hover to put it in',
  /x\.est \? 'Uber’s fares arrive hours after each ride, so today is part estimated\.'/.test(phone));

console.log('\nand the window keeps its own rule');

/* The reason the exclusion exists, unchanged: this file must not have been
   "fixed" by averaging a part-day back into the daily rate. */
check('today is still excluded from the daily rate it would distort',
  /today excluded — it is still filling/.test(phone)
  && /const \{ complete, today: partial \} = splitToday\(daily\)/.test(phone),
  'a part-day averaged into a daily rate reads as a collapse — that is why the exclusion is there');

console.log('\nthe band is styled through tokens, so it follows the theme');

check('no literal colour is used in the band’s rules',
  !/\.todaynow[\s\S]{0,1400}?#[0-9a-fA-F]{3,6}/.test(css),
  'a colour that is not a token works in one theme and not the other');
check('and the pulse respects prefers-reduced-motion',
  /prefers-reduced-motion: reduce\)\{\.todaynow \.tn-dot\{animation:none\}\}/.test(css));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

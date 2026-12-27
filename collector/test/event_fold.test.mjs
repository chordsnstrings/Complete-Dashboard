/* One event, one row (src/event_fold.js), and the two routes that read it.
   ──────────────────────────────────────────────────────────────────────────
   Measured on production, 2026-12-25: "What was on in Dubai" and "Coming up"
   listed one shopping festival 28 times and one concert four times, because
   the web search stores a finding a day; and the candidates for a fall in
   bookings were headlines in Chinese, Turkish, Armenian and Dutch.

   Proved by taking each out:
     · same() without the venue rule (return true)            → 3 fail
     · eventCore keeps the year                               → 4 fail
     · startOpen always false                                 → 2 fail
     · /api/events without the headline filter                → 1 fails
     · /api/events/web answering every finding (no fold)      → 2 fail
     · isEnglish without the little-words test (return true)  → 1 fails

     node test/event_fold.test.mjs */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { eventCore, foldEvents, isAboutHere, isEnglish } from '../src/event_fold.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = JSON.stringify;
const row = (title, starts_on, ends_on, found_on, venue = null, more = {}) => ({ source: 'web', title, starts_on, ends_on, found_on, venue, ...more });

console.log('the name of an event, without its year and the words any event carries');
check('a year, a year range and an ordinal are not part of the name', [
  'Dubai Lantern Festival', 'Dubai Lantern Festival 2026', '32nd Dubai Lantern Festival', 'Dubai Lantern Festival 2026-27', 'Dubai Lantern Festival 2026-2027']
  .every((t) => j([...eventCore(t)]) === j(['lantern', 'festival'])), j([...eventCore('32nd Dubai Lantern Festival 2026-27')]));
check('"New Year’s Eve Gala Concert" of a named act is the act', j([...eventCore("Test Singer New Year's Eve Gala Concert")]) === j(['test', 'singer']), j([...eventCore("Test Singer New Year's Eve Gala Concert")]));
check('a title made only of such words keeps them', eventCore("New Year's Eve Concert").size > 0);

console.log('\nfindings in, events out');
const F = foldEvents([
  row('Dubai Lantern Festival', '2026-12-05', '2026-12-25', '2026-12-05'),
  row('Dubai Lantern Festival 2026', '2026-12-08', '2026-12-28', '2026-12-08'),
  row('32nd Dubai Lantern Festival', '2026-12-25', '2027-01-14', '2026-12-25'),
  row("Test Singer New Year's Eve Concert", '2026-12-31', '2026-12-31', '2026-12-14', 'Test Hall'),
  row('Test Singer Live Performance', '2026-12-31', '2026-12-31', '2026-12-18', 'Test Hall Main Auditorium', { url: 'https://example.com/a' }),
  row('Test Singer', '2027-01-20', '2027-01-20', '2026-12-18', 'Test Hall'),
  row('Winter Market', '2026-12-22', '2026-12-30', '2026-12-22', 'North Quay'),
  row('Winter Market', '2026-12-22', '2026-12-30', '2026-12-22', 'South Quay'),
  row('Test Band Concert (Dubai Lantern Festival)', '2026-12-31', '2026-12-31', '2026-12-14', 'Bay Mall'),
]);
const find = (re) => F.filter((e) => re.test(e.title));
const lantern = find(/^\d.*Lantern Festival$|^Dubai Lantern/)[0] || {};
check('a festival found on three days is one row, with the newest finding’s name', find(/^(32nd )?Dubai Lantern Festival/).length === 1
  && lantern.title === '32nd Dubai Lantern Festival' && lantern.found_n === 3, j(F.map((e) => e.title)));
check('…from the earliest day to the latest', lantern.starts_on === '2026-12-05' && lantern.ends_on === '2027-01-14', j(lantern));
check('…and both ends are marked as the edge of a search, not the festival’s dates', lantern.start_open === true && lantern.end_open === true, j(lantern));
const singer = find(/^Test Singer/);
check('one concert under two titles and two spellings of the hall is one row, and keeps the link', singer.length === 2
  && singer[0].found_n === 2 && singer[0].url === 'https://example.com/a', j(singer));
check('…the same act three weeks later is another event', singer[1]?.starts_on === '2027-01-20' && singer[1]?.found_n === 1, j(singer));
check('the same name at two named venues is two events', find(/^Winter Market/).length === 2, j(find(/^Winter/)));
check('…whose start is the search’s edge and whose end is real', find(/^Winter/)[0].start_open === true && find(/^Winter/)[0].end_open === false, j(find(/^Winter/)[0]));
check('a concert that names the festival it belongs to is not folded into the festival', find(/^Test Band/).length === 1, j(F.map((e) => e.title)));
check('soonest first', F.every((e, i) => !i || F[i - 1].starts_on <= e.starts_on));

console.log('\na headline a reader here can use');
check('English and about here', ['UAE fuel prices rise from September 1', 'UAE Fuel Prices: Residents Pay More Per Tank', 'Dubai airport van and taxi rules change'].every((t) => isEnglish(t) && isAboutHere(t)));
check('other alphabets and other languages are not', ['国际油价跌破90美元', 'Benzine gece yarısı indirim', 'Իրանը նախազգուշացրել է', 'Derde schip en bemanningsleden naar Dubai'].every((t) => !isEnglish(t)),
  j(['国际油价跌破90美元', 'Benzine gece yarısı indirim', 'Derde schip en bemanningsleden naar Dubai'].map(isEnglish)));
check('an English headline about somewhere else is not about here', isEnglish('Retail spending falls for third month as fuel costs remain high')
  && !isAboutHere('Retail spending falls for third month as fuel costs remain high'));

console.log('\nthe two routes');
const db = new PGlite();
await applySchema(db);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const D = (n) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const put = (source, title, s, e, raw = {}, code = `${title}:${s}`) => db.query(
  `INSERT INTO world_event (source, code, title, category, scope, starts_on, ends_on, expected_effect, confidence, raw)
   VALUES ($1,$2,$3,'festival','dubai',$4,$5,'demand_up',0.7,$6)`, [source, code, title, s, e, JSON.stringify(raw)]);
for (const n of [-3, -2, -1, 0]) await put('web', `Dubai Lantern Festival${n ? '' : ' 2026'}`, D(n), D(n + 20), { found_on: D(n) });
await put('web', 'Test Singer Concert', D(4), D(4), { found_on: D(0), venue: 'Test Hall' });
await put('web', 'Test Singer Live Show', D(4), D(4), { found_on: D(-1), venue: 'Test Hall' });
await put('news', '国际油价跌破90美元', D(-5), D(-5), {}, 'fuel_energy');
await put('news', 'UAE fuel prices rise', D(-5), D(-5), {}, 'fuel_energy');
await put('calendar', 'Test Holy Month', D(-60), D(-30));
const { get, server } = await mountAll(db);
const web = (await get('/api/events/web')).body || {};
check('/api/events/web: what is still to start, one row an event', web.events?.length === 1 && web.events[0].title === 'Test Singer Concert' && web.total === 1, j(web.events));
check('…and what is on already, on its own', web.running?.length === 1 && /Lantern/.test(web.running[0].title) && web.running[0].end_open === true, j(web.running));
check('…with how many findings stand behind them', web.found === 6, String(web.found));
const past = (await get(`/api/events?from=${D(-90)}&to=${D(0)}`)).body || [];
check('/api/events: the festival once, the holiday kept, newest first', past.filter((e) => /Lantern/.test(e.title)).length === 1
  && past.some((e) => e.title === 'Test Holy Month') && past[0].starts_on >= past[past.length - 1].starts_on, j(past.map((e) => e.title)));
check('…the English headline about here stays and the other goes', past.filter((e) => e.source === 'news').map((e) => e.title).join() === 'UAE fuel prices rise', j(past.filter((e) => e.source === 'news')));
server.close();
await db.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

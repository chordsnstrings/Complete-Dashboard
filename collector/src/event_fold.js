/* One event, one row: the world_event table read for a person.
   ──────────────────────────────────────────────────────────────────────────
   world_event is a log. The web search (src/sources/events_web.js) runs once a
   day over the next 21 days and stores what it finds under (title, start), and
   the news tier stores headlines as they come. Read straight off, #causes
   showed production of 2026-12-25 like this:

     · the Dubai Shopping Festival 28 times, with a different start and end on
       each. Neither date was the festival's: a search asked about 9 December
       to 29 December answers "9 December to 29 December" for anything that
       runs through it, so both ends are the edges of that day's SEARCH;
     · one New Year's Eve concert four times ("Katy Perry New Year's Eve
       Concert", "… Gala Concert", "… Gala Performance", "… New Year Concert");
     · headlines in Chinese, Turkish, Armenian and Dutch about oil prices, as
       candidates for why Dubai bookings moved.

   Nothing is deleted from the table. This is how it is READ, in one place, so
   "What was on" and "Coming up" cannot fold the same event differently. */

/* ── a headline a reader here can use ──────────────────────────────────── */
/* English, and about this city or this country. Letters outside the English
   alphabet settle most of it; a Dutch or German headline has none, so the
   little words settle the rest: more of another language's than of English's. */
const FOREIGN = new Set(['de', 'het', 'een', 'en', 'van', 'naar', 'der', 'die', 'das', 'und', 'nach', 'el', 'los', 'las', 'del', 'para', 'con',
  'les', 'des', 'du', 'et', 'il', 'di', 've', 'bir', 'ile', 'dan', 'yang', 'dengan', 'og', 'och', 'por', 'pour', 'sur']);
const ENGLISH = new Set(['the', 'of', 'in', 'for', 'as', 'to', 'and', 'on', 'from', 'after', 'by', 'with', 'is', 'are', 'at', 'up', 'over', 'new', 'amid', 'will']);
export function isEnglish(title) {
  const s = String(title || '');
  if (!/[a-z]/i.test(s)) return false;
  /* Accents are allowed only on a Latin letter inside a mostly English line
     ("Ushuaïa", "Méridien"): one is a name, several are a language. */
  const odd = [...s].filter((c) => /\p{L}/u.test(c) && !/[a-z]/i.test(c));
  if (odd.some((c) => !/\p{Script=Latin}/u.test(c)) || odd.length > 1) return false;
  const words = s.toLowerCase().match(/[a-z]+/g) || [];
  const count = (set) => words.filter((w) => set.has(w)).length;
  return count(FOREIGN) <= count(ENGLISH);
}
const HERE = /\b(dubai|uae|u\.a\.e|emirates|emirati|emirate|abu dhabi|sharjah|ajman|rta|dxb|dwc)\b/i;
export const isAboutHere = (title) => HERE.test(String(title || ''));

/* ── the same event under two titles ───────────────────────────────────── */
const FILLER = new Set(['the', 'a', 'an', 'of', 'at', 'in', 'on', 'and', 'with', 'for', 'to', 's', 'dubai', 'citywide', 'city', 'presents', 'event',
  'concert', 'concerts', 'show', 'shows', 'gala', 'performance', 'live', 'comedy', 'evening', 'band', 'new', 'year', 'years', 'eve',
  'edition', 'season', 'annual', 'match', 'boxing']);
const SAME_WORD = { automotive: 'auto', car: 'auto', cars: 'auto', motor: 'auto' };
const wordsOf = (s) => (String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2019']/g, "'").toLowerCase()
  .replace(/'s\b/g, '').match(/[\p{L}\p{N}]+/gu) || []);
/* What is left of a title once its year, its ordinal and the words any event
   carries are taken out: "Katy Perry New Year's Eve Gala Concert" is katy
   perry. A title made only of those words keeps them all. */
export function eventCore(title) {
  const all = wordsOf(String(title || '').replace(/\b20\d\d\s*[-\u2013/]\s*(20)?\d\d\b/g, ' ')).filter((w) => !/^(20\d\d|\d+(st|nd|rd|th))$/.test(w));
  const core = all.filter((w) => !FILLER.has(w)).map((w) => SAME_WORD[w] || w);
  return new Set(core.length ? core : all);
}
const PLACELESS = new Set(['dubai', 'citywide', 'across', 'all', 'multiple', 'locations', 'the', 'at', 'of', 'main', 'hotel', 'auditorium', 'arena', 'stadium', 'in', 'including']);
const placeOf = (venue) => new Set(wordsOf(venue).filter((w) => !PLACELESS.has(w)));
const within = (a, b) => [...a].every((w) => b.has(w));
const day = (v) => String(v instanceof Date ? v.toISOString() : v || '').slice(0, 10);

function same(a, b) {
  if (a.starts > b.ends || b.starts > a.ends) return false;            // two dates, two events
  const equal = a.core.size === b.core.size && within(a.core, b.core);
  const nested = within(a.core, b.core) || within(b.core, a.core);
  if (!nested) return false;
  const both = a.place.size && b.place.size;
  const shared = both && (within(a.place, b.place) || within(b.place, a.place));   // "Opera" and "Opera Main Auditorium"
  /* The same name: one event unless two different venues are named. A shorter
     name inside a longer one: only at the same named venue. */
  return equal ? !both || !!shared : !!shared;
}

/* Rows in, one row an event out, soonest first. Each carries the newest
   finding's words, plus:
     starts_on/ends_on   the earliest and the latest day any finding gives;
     start_open/end_open true where that day is only the edge of a search, so
                         the event was already running, or runs on past it;
     found_n             how many findings were folded into it. */
export function foldEvents(rows, { windowDays = 21 } = {}) {
  const groups = [];
  const list = [...(rows || [])].map((r) => {
    const starts = day(r.starts_on), ends = day(r.ends_on) || starts, found = day(r.found_on);
    const edge = found ? new Date(Date.parse(`${found}T12:00:00Z`) + (windowDays - 1) * 864e5).toISOString().slice(0, 10) : null;
    return { r, starts, ends, found, core: eventCore(r.title), place: placeOf(r.venue),
      startOpen: !!found && ends > starts && starts === found, endOpen: !!edge && ends > starts && ends === edge };
  }).sort((a, b) => b.found.localeCompare(a.found) || a.starts.localeCompare(b.starts));
  for (const x of list) {
    /* A festival's findings overlap one another, not all of them the newest. */
    const g = groups.find((y) => (y.r.source || '') === (x.r.source || '') && y.members.some((m) => same(m, x)));
    if (g) g.members.push(x); else groups.push({ r: x.r, members: [x] });
  }
  return groups.map(({ r, members }) => {
    const first = members.reduce((b, m) => (m.starts < b.starts || (m.starts === b.starts && !m.startOpen) ? m : b));
    const last = members.reduce((b, m) => (m.ends > b.ends || (m.ends === b.ends && !m.endOpen) ? m : b));
    const has = (k) => members.map((m) => m.r[k]).find((v) => v != null && v !== '') ?? null;
    return { ...r, venue: has('venue'), area: has('area'), url: has('url'), source_title: r.url ? r.source_title : has('source_title'),
      expected_attendance: has('expected_attendance'), starts_on: first.starts, ends_on: last.ends,
      start_open: first.startOpen, end_open: last.endOpen, found_n: members.length };
  }).sort((a, b) => a.starts_on.localeCompare(b.starts_on) || String(a.title).localeCompare(String(b.title)));
}

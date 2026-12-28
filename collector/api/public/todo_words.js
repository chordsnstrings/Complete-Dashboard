/* THE WORDS OF THE TO-DO LIST, said once for the page (todo.js), the e-mail
   (src/todo_email.js) and the server that collects it (api/todo_sources.js).
   ───────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md. No imports: the collector reads this file too. */

/** The four reasons a line is on the list, in the order they are read. */
export const KINDS = Object.freeze(['late', 'today', 'waiting', 'expiring']);
export const HEAD = Object.freeze({ late: 'Late', today: 'For today', waiting: 'Waiting', expiring: 'Runs out soon' });

const DAY = 864e5;
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);
const days = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'day' : 'days'}`;

/** How old a line is and by when it must be done, in words, or ''.
    `say` writes a day the way its reader writes days. */
export function whenOf(x, today, say) {
  const out = [];
  if (x.due) {
    const n = daysBetween(today, x.due);
    if (x.kind === 'expiring') out.push(n < 0 ? `the first ran out on ${say(x.due)}` : n === 0 ? 'the first runs out today' : `the first on ${say(x.due)}, in ${days(n)}`);
    else out.push(n < 0 ? `due ${say(x.due)}, ${days(-n)} late` : n === 0 ? 'due today' : `due ${say(x.due)}, in ${days(n)}`);
  }
  if (x.oldest && x.oldest < today) out.push(`the oldest is from ${say(x.oldest)}, ${days(daysBetween(x.oldest, today))} ago`);
  return out.join('; ');
}

/** The page a line opens, for a reader with these roles: [page, param, sub].
    One list can be kept on two pages, and a role may be shown only one. */
export function placeOf(x, roles = []) {
  const r = roles.find((k) => x.href_for?.[k]);
  return r && !roles.some((k) => x.owners.includes(k) && !x.href_for[k]) ? x.href_for[r] : x.href;
}

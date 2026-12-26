/* Two records that may be one person, by name alone. A SUSPICION: it is shown
   beside a row for somebody to check on Same person, and nothing is merged or
   counted by it. One rule, read by the headcount page in the browser and by
   /api/retention on the server, so the two cannot suspect different people.

   Same first word, and one name's words a subset of the other's. The first
   word is the guard: a given name leads in every form the platforms file, and
   without it the rule matches on surnames alone. test/roster_twin.test.mjs
   holds the pairs it must catch and the ones it must refuse. No imports: this
   file is loaded by both sides. */
export const nameWords = (n) => String(n || '').toLowerCase().trim().split(/\s+/).filter(Boolean);

export function maybeSamePerson(a, b) {
  const x = nameWords(a), y = nameWords(b);
  if (x.length < 2 || y.length < 2 || x[0] !== y[0] || a === b) return false;
  const X = new Set(x), Y = new Set(y);
  return [...X].every((w) => Y.has(w)) || [...Y].every((w) => X.has(w));
}

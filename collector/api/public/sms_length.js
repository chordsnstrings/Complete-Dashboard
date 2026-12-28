/* HOW LONG A TEXT IS, counted the way the network bills it.
   ─────────────────────────────────────────────────────────────────────────
   One reading for the sender (src/smsala.js) and for the page that writes a text
   (sendtext.js), because a count that differs from what is sent is a bill nobody
   expected. Plain Latin letters travel 160 to a part; one Arabic letter, or one
   curly quote pasted from a phone, turns the whole text into the wider alphabet
   at 70. A text in several parts loses 7 letters (or 3) of each to the numbering. */
export const GSM_ONLY = /^[A-Za-z0-9 \n\r@£$¥!"#%&'()*+,\-./:;<=>?_¡§¿ÄÅÆÇÉÑÖØÜßàäåæèéìñòöøùü]*$/;
export const MAX_PARTS = 4;
export function smsLength(text) {
  const t = String(text ?? ''); const wide = !GSM_ONLY.test(t); const chars = t.length;
  const one = wide ? 70 : 160; const each = wide ? 67 : 153;
  const parts = !chars ? 0 : chars <= one ? 1 : Math.ceil(chars / each);
  return { chars, wide, parts, room: parts <= 1 ? one - chars : parts * each - chars, longest: MAX_PARTS * each,
    odd: wide ? [...new Set([...t].filter((c) => !GSM_ONLY.test(c)))].slice(0, 6) : [] };
}
/* What phones and word processors put in by themselves, back to the plain letter. */
export const plainLetters = (t) => String(t ?? '').replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/\u00a0/g, ' ');

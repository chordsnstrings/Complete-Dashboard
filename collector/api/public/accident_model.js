/* THE WORDS AND THE ONE SUM OF AN ACCIDENT, read by the server and the pages.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md C6; docs/GARAGE-PLAN.md rulings 9 and 10. A code
   is what the database keeps, a label is what a person reads.

   WHERE A CLAIM STANDS IS WORKED OUT, never set by hand: from what was asked,
   what the insurer agreed and what the cost book says arrived. A state picked
   from a list and an amount typed beside it are two answers to one question,
   and the day they differ nobody knows which is true. */
export const REPORT_COLORS = Object.freeze([
  { code: 'at_fault', label: 'Red: our driver at fault', short: 'Red' },
  { code: 'not_at_fault', label: 'Green: the other side at fault', short: 'Green' },
  { code: 'undecided', label: 'Not decided yet', short: 'Not decided' },
]);
export const reportLabel = (c) => REPORT_COLORS.find((x) => x.code === c)?.label || 'Not said';

export const WHOSE = Object.freeze([
  { code: 'ours', label: 'Our own insurer' },
  { code: 'theirs', label: 'The other driver\u2019s insurer' },
]);

export const ACCIDENT_FILES = Object.freeze([
  { code: 'police_report', label: 'Police report' },
  { code: 'photo', label: 'Photo' },
  { code: 'claim', label: 'Claim paper' },
  { code: 'other', label: 'Other' },
]);

export const CLAIM_STATES = Object.freeze({
  none: 'No claim made',
  to_send: 'Claim opened, not sent',
  asked: 'Sent, no answer yet',
  agreed: 'Agreed, waiting for the money',
  part: 'Part of the money arrived',
  paid: 'Paid',
  refused: 'The insurer refused it',
});
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Where a claim stands: { code, label, open, owed }. `owed` is what the
    insurer agreed and has not paid; null while nothing is agreed, because an
    amount only we asked for is owed by nobody. */
export function claimState(c, received = 0) {
  const say = (code, open, owed) => ({ code, label: CLAIM_STATES[code], open, owed });
  if (!c) return say('none', false, null);
  const got = r2(received || 0);
  if (c.refused_on && !got) return say('refused', false, 0);
  if (c.agreed == null) return c.asked == null ? say('to_send', true, null) : say('asked', true, null);
  const left = Math.max(0, r2(Number(c.agreed) - got));
  if (left < 0.005) return say('paid', false, 0);
  return say(got > 0 ? 'part' : 'agreed', !c.refused_on, c.refused_on ? 0 : left);
}

/** Who bears one accident: the repair the company paid, less what came back.
    A visit somebody else pays the garage for is not the company's cost
    (api/cost_statement.js), so it is beside the sum and not in it. */
export function whoBears({ repair = null, insurer = 0, driver = 0 } = {}) {
  if (repair == null && !insurer && !driver) return null;
  /* No bill entered is not a repair that cost nothing. Counted as 0 it made an
     accident the insurer had paid for look like a profit of the whole amount
     (seen on the first drawing of the page), so what the company bears is not
     known until the repair is. */
  return { repair, insurer: r2(insurer), driver: r2(driver), company: repair == null ? null : r2(repair - insurer - driver) };
}

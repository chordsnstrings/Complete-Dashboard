/* WHO PAYS A FINE: THE OPERATOR'S RULE.
   ─────────────────────────────────────────────────────────────────────────
   29 December 2026, in the operator's words: "the fine should be shifted to the
   vehicle that was driven by the driver on that day. Except tinting, the rest
   of the fines need to be on the driver." And, asked the same day: with no
   booking that day it is the driver who had the car before and after; an
   investor pays every fine of the car, tinting too; the whole fee as printed.

   THE RULE PROPOSES, A SECOND PERSON SAYS YES, once for all the fines that wait
   (POST /api/fines/decide, decision "rule"). It names no one by itself: where
   two drivers had the car and the minute settles nothing, or nobody had it, a
   person names the driver first. */
import { planOver } from './pay/facts.js';

/* "2-14 Shading or tinting the taxi or limousine vehicle", 7 of the 318 fines. */
export const TINT = /\btint|\bshading\b|تظليل|تلوين الزجاج/i;
export const RULE_DAY = '29 December 2026';

/** { pays: 'driver' | 'company', why } for one fine. `plan` is the driver's on
    the day of the fine: 'company', 'hotel', 'investor', 'none' or 'gone'. */
export function payerOf({ reason, plan = 'none' }) {
  const tint = TINT.test(String(reason || ''));
  if (tint && plan === 'investor') return { pays: 'driver', tint, why: `The rule of ${RULE_DAY}: an investor pays every fine of the car, tinting too.` };
  if (tint) return { pays: 'company', tint, why: `The rule of ${RULE_DAY}: the company pays for tinting.` };
  return { pays: 'driver', tint, why: `The rule of ${RULE_DAY}: the driver who had the car that day pays.` };
}

/** Whom the rule names: sure (a booking was running, or the same driver before
    and after) or the only one who had bookings on the car that day. */
export const namedBy = (w) => (w?.person_id && (w.strength === 'strong' || w.step === 3) ? Number(w.person_id) : null);

/** The plan each of `list` ([{ person_id, day }]) was on, in the order asked. */
export async function plansOn(q, list) {
  const ids = [...new Set(list.map((x) => x.person_id).filter(Boolean).map(String))]; if (!ids.length) return list.map(() => 'none');
  const by = new Map();
  for (const r of await q(`SELECT person_id::text AS person_id, category, subcategory, to_char(effective_from, 'YYYY-MM-DD') AS effective_from, to_char(new_since, 'YYYY-MM-DD') AS new_since, to_char(last_working_day, 'YYYY-MM-DD') AS last_working_day,
      row_number() OVER (ORDER BY set_at, id)::int AS set_order FROM driver_category_change WHERE person_id = ANY($1::bigint[])`, [ids])) by.set(r.person_id, [...(by.get(r.person_id) || []), r]);
  return list.map((x) => (x.person_id ? planOver(by.get(String(x.person_id)) || [], x.day, x.day).plan : 'none'));
}

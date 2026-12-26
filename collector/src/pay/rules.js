/* THE PAY RULES: what one version holds, how it is checked, how it is said.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 5.2 and 5.3; sql/schema_v164.sql
   pay_rule_version. A rule is a dated setting: changing one makes a new version
   from a month on, prepared by one person and approved by another, and a month
   already paid keeps the version it was paid on.

   A CHOICE NOBODY HAS MADE IS STORED AS "not_decided". The app never makes it
   for the operator: the estimate says which part is not decided, and nobody it
   touches is paid by a run until it is.

   Pure. The page, the engine and the comparison read the same words here. */
export const CHOICES = Object.freeze({
  extra_charging: { label: 'Credit he has not used yet', of: { when_used: 'comes off only when he uses it', when_topped_up: 'comes off when it is put in his wallet' } },
  tips: { label: 'Tips', of: { driver_keeps: 'the driver keeps them, on top of his share', company_keeps: 'the company keeps them' } },
  hotel_jobs: { label: 'Hotel jobs', of: { count: 'count, after any commission', leave_out: 'do not count' } },
  part_month: { label: 'A month he did not work whole', of: { not_decided: 'not decided', whole: 'the steps and a basic salary stay whole', calendar_days: 'the steps and a basic salary shrink by the days he was with us, for joiners and leavers only' } },
  tolls_no_refund: { label: 'Tolls on jobs whose platform states no refund', of: { company: 'the company pays them', driver: 'the driver pays them' } },
  /* Stage 10. A version written before these two existed says neither, which is
     what `unset` answers: not decided. The law pays annual leave at the "full
     wage" (Federal Decree-Law 33 of 2021, Article 29), and nobody has said what
     that is for a man paid by share. */
  leave_pay: { label: 'A day of paid leave, for a driver paid by share', unset: 'not_decided', ask: 'What is the full wage of a driver paid by share?',
    of: { not_decided: 'not decided', basic_wage: 'pays a thirtieth of his basic wage', average_day: 'pays what he was paid a day on average over his last six pay runs' } },
  unpaid_day: { label: 'A day of unpaid leave, for a driver on a salary', unset: 'not_decided', ask: 'What does a day without pay take off a monthly salary?',
    of: { not_decided: 'not decided', by_the_day: 'takes a thirtieth of the salary off' } },
});
/** What a set of rules answers to one choice, one it was written before too. */
export const choiceOf = (rules, k) => rules?.[k] ?? CHOICES[k].unset;
const isMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])-01$/.test(String(s || ''));
const two = (n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
const f2 = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const bad = (error) => ({ error });

/** A whole set of rules, or { error } in a sentence. */
export function checkRules(input) {
  const r = input && typeof input === 'object' && !Array.isArray(input) ? input : null;
  if (!r) return bad('The rules did not arrive.');
  const bands = r.company?.bands;
  if (!Array.isArray(bands) || bands.length < 1 || bands.length > 8) return bad('The company plan needs between 1 and 8 steps.');
  const out = [];
  let last = 0;
  for (const [i, b] of bands.entries()) {
    const pct = Number(b?.pct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100 || !two(pct)) return bad(`The share of step ${i + 1} must be between 0 and 100%.`);
    const end = i === bands.length - 1;
    if (end) { if (b.to != null && b.to !== '') return bad('The last step has no upper end: it is everything above the one before.'); out.push({ pct }); continue; }
    const to = Number(b.to);
    if (!Number.isFinite(to) || to <= 0 || !two(to)) return bad(`Step ${i + 1} needs the amount it goes up to, in AED.`);
    if (to <= last) return bad(`Step ${i + 1} goes up to AED ${f2(to)}, which is not above the step before it.`);
    if (typeof b.to_inclusive !== 'boolean') return bad(`Say whether exactly AED ${f2(to)} belongs to step ${i + 1} or to the next one.`);
    last = to;
    out.push({ to, to_inclusive: b.to_inclusive, pct });
  }
  const rate = Number(r.charging_per_kwh);
  if (!Number.isFinite(rate) || rate < 0 || rate > 20) return bad('The charging rate is an amount in AED for one kWh, like 1.26.');
  if (Math.abs(rate * 1e4 - Math.round(rate * 1e4)) > 1e-6) return bad('The charging rate has at most four decimals.');
  const picked = {};
  for (const [k, c] of Object.entries(CHOICES)) {
    const v = r[k] == null ? c.unset : r[k];
    if (v == null || !Object.hasOwn(c.of, v)) return bad(`${c.label}: choose one of the answers.`);
    picked[k] = v;
  }
  const basic = r.hotel?.basic_salary;
  const salary = basic == null || basic === '' ? null : Number(basic);
  if (salary != null && (!Number.isFinite(salary) || salary <= 0 || salary > 100000 || !two(salary))) return bad('A hotel driver\u2019s basic salary is an amount above 0 a month, in AED.');
  const first = Number(r.payday?.first); const rest = Number(r.payday?.rest);
  if (![first, rest].every((d) => Number.isInteger(d) && d >= 1 && d <= 28) || rest < first) return bad('Payday is a day of the month from 1 to 28, and the rest is paid on that day or after it.');
  if (!isMonth(r.first_paid_month)) return bad('Say the first month that is paid by these rules.');
  return { rules: { first_paid_month: r.first_paid_month, company: { kind: 'share_by_band', applies_to: 'whole', bands: out }, charging_per_kwh: rate,
    ...picked, hotel: { basic_salary: salary }, payday: { first, rest } } };
}

/** The version in force for a month: the latest approved one that starts on or
    before it. Rows as pay_rule_version has them, months as YYYY-MM-01. */
export function versionFor(rows, month) {
  return (rows || []).filter((v) => v.approved_by && !v.refused_by && v.effective_month <= month)
    .sort((a, b) => (a.effective_month < b.effective_month ? 1 : a.effective_month > b.effective_month ? -1 : Number(b.id) - Number(a.id)))[0] || null;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthWords = (m) => `${MONTHS[Number(String(m).slice(5, 7)) - 1]} ${String(m).slice(0, 4)}`;
/** What is said of a month before the first one the rules pay, or null. One
    sentence for the pay run, Driver pay and a driver's Pay tab. */
export const trialOf = (month, rules) => (rules?.first_paid_month && month < rules.first_paid_month
  ? `${monthWords(month)} is a trial month: it is worked out, and nothing of it is approved or paid from here. The first month paid by the rules is ${monthWords(rules.first_paid_month)}.` : null);
const ordinal = (n) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
/** Each step in words: "AED 7,000.01 to 12,499.99". Amounts as pay reads them. */
export function bandWords(bands) {
  let from = null;
  return bands.map((b, i) => {
    const last = i === bands.length - 1;
    const up = last ? null : b.to_inclusive ? b.to : Math.round(b.to * 100 - 1) / 100;
    const words = i === 0 ? (last ? 'Any base' : `Up to AED ${f2(up)}`) : last ? `AED ${f2(from)} and above` : `AED ${f2(from)} to ${f2(up)}`;
    const row = { from: from ?? 0, to: up, pct: b.pct, words };
    from = last ? null : b.to_inclusive ? Math.round(b.to * 100 + 1) / 100 : b.to;
    return row;
  });
}

/** Every rule as one line a person reads: what the page prints and what two
    versions are compared by. */
export function ruleLines(r) {
  return [
    ...bandWords(r.company.bands).map((b, i) => ({ key: `step${i + 1}`, label: `Company plan, step ${i + 1}`, value: `${b.words}: ${b.pct}%` })),
    { key: 'charging_per_kwh', label: 'Charging taken off the base', value: `AED ${r.charging_per_kwh} a kWh` },
    ...Object.entries(CHOICES).map(([k, c]) => ({ key: k, label: c.label, value: c.of[choiceOf(r, k)] })),
    { key: 'basic_salary', label: 'Hotel plan, basic salary', value: r.hotel.basic_salary == null ? 'not typed yet' : `AED ${f2(r.hotel.basic_salary)} a month` },
    { key: 'payday', label: 'Payday', value: `what is final on the ${ordinal(r.payday.first)}, the rest on the ${ordinal(r.payday.rest)}` },
    { key: 'first_paid_month', label: 'First month paid by these rules', value: monthWords(r.first_paid_month) },
  ];
}

/** What differs between two sets of rules: [{ label, was, now }]. */
export function changesBetween(a, b) {
  const A = new Map(ruleLines(a).map((l) => [l.key, l])); const B = new Map(ruleLines(b).map((l) => [l.key, l]));
  return [...new Set([...A.keys(), ...B.keys()])].filter((k) => A.get(k)?.value !== B.get(k)?.value)
    .map((k) => ({ label: (B.get(k) || A.get(k)).label, was: A.get(k)?.value ?? 'not there', now: B.get(k)?.value ?? 'taken out' }));
}

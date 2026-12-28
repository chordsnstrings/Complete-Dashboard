/* ONE DRIVER'S PAY FOR ONE MONTH, FROM HIS FACTS AND THE RULES.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 5; docs/COMPANY-SYSTEM-PLAN.md 5.3, 5.4, 5.7 and
   5.12. The daily estimate, the projection, the check against past months and
   the pay run all call workOut() below, so an estimate and a payslip cannot
   come from two sums. Pure: no clock, no database. EVERY AMOUNT IN HERE IS IN
   FILS, a whole number; the callers turn dirhams into fils and back once.

   THE BASE IS BUILT FROM ITS PARTS, by name (5.12):
       Net Revenue of his (api/net_split.js, the one figure per driver)
     − tips                 they are his, not in the base
     − toll refunds         they pay a toll back, not in the base
     + recovered trips      money received for unauthorized trips
     − charging             the kWh on his wallet at the rate in the rules
     = the base
   Tips and tolls come off once, here, because Net Revenue holds them. Uber's
   own statement figure per driver already leaves them out: taking them from
   that one would take them off twice, and this never reads it.

   THE SHARE IS ON THE WHOLE BASE, so pay jumps at each step: AED 7,000.00 pays
   1,400.00 and 7,000.01 pays 1,750.00. The base is a whole number of fils
   before the step is read, so there is nothing between two steps.

   AFTER THE SHARE, and never before it: tolls the platforms did not pay back,
   decided deductions, and what he agreed to pay back of an advance. AED 100 of
   tolls costs him 100; AED 100 of charging costs him 20 to 35.

   TWO WORDS, USED THE SAME WAY ON EVERY PAGE.
      Driver pay    his share, or his basic salary, his tips and what his leave
                    adds or takes. What the Income Statement counts.
      To transfer   driver pay less what comes off it, and plus what an earlier
                    run took for a deduction that was undone since.

   NOTHING IS GUESSED. What is not known is a line that says "not in yet", and
   what stops a payslip is in `waits`, with whose job it is. */
export const toFils = (aed) => Math.round((Number(aed) || 0) * 100);
export const toAed = (f) => (f == null ? null : Math.round(f) / 100);
const f2 = (f) => toAed(f).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const aed = (f) => `AED ${f2(f)}`;
const dayWords = (n) => `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 1 })} ${Number(n) === 1 ? 'day' : 'days'}`;
const cnt = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${Number(n) === 1 ? one : many}`;
const daysIn = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/** The steps as the first fils of each: [{ from, pct }]. `part` shrinks them
    for a month he was with us for only some of its days. */
export function stepsOf(bands, part = 1) {
  let from = 0;
  return bands.map((b) => {
    const s = { from, pct: b.pct };
    if (b.to != null) from = Math.round(toFils(b.to) * part) + (b.to_inclusive ? 1 : 0);
    return s;
  });
}
export const stepFor = (steps, base) => steps.reduce((at, s, i) => (base >= s.from ? i : at), 0);
/** The share of a base: { pct, step, share }. A base below zero pays nothing,
    and what is below zero is not carried into the next month. */
export function shareOf(steps, base) {
  const step = stepFor(steps, base);
  return { step, pct: steps[step].pct, share: base > 0 ? Math.round((base * steps[step].pct) / 100) : 0 };
}

/** Tolls for one driver and month: what the crossings cost, what the platforms
    paid back, what was kept over from the months before. Charged: the cost less those,
    never below zero; what is over is kept for next month, never paid out. */
export function tollsOf({ cost = 0, refund = 0, carry_in = 0 }) {
  const back = refund + carry_in;
  return { cost, refund, carry_in, used: Math.min(cost, back), charged: Math.max(0, cost - back), carry_out: Math.max(0, back - cost) };
}

/** The next step up: how much more base, how many trips at his own average,
    and what it is worth. null at the top step. */
export function nextStep(steps, base, perTrip = null) {
  const now = shareOf(steps, base);
  const next = steps[now.step + 1];
  if (!next) return null;
  const more = next.from - base;
  const then = shareOf(steps, next.from).share;
  return { pct: next.pct, at: next.from, more, trips: perTrip > 0 ? Math.ceil(more / perTrip) : null, share_then: then, worth: then - now.share };
}

/** How safe the step he is on is. "Reached" only when he is above it by more
    than a usual day's charging; otherwise what one late charge would take. */
export function stepSafety(steps, base, usualCharge) {
  const now = shareOf(steps, base);
  if (!now.step) return null;
  const above = base - steps[now.step].from;
  const charge = Math.max(0, Math.round(usualCharge || 0));
  const after = shareOf(steps, base - charge);
  return { above, usual_charge: charge, safe: after.step === now.step, drop: now.share - after.share, pct_after: after.pct };
}

const PLAN = Object.freeze({ 'company:new': 'company', 'company:commissioned': 'company', 'company:fixed_salary': 'hotel', investor: 'investor' });
/** Which plan a category is on. The operator, 25 December: hotel drivers have a
    basic salary, investors pay the company, company drivers are on the steps. */
export const planOf = (category, subcategory = null) => PLAN[category === 'company' ? `company:${subcategory}` : category] || 'none';
/** What a month can wait for that nobody in the company can clear: Uber has not
    filed it. The pay is worked out all the same: a day without a statement on
    Uber's own fee of each trip, a trip without a fare at nothing. So a named
    person may pay on it and the next run settles the difference
    (src/pay/settle.js). A trip whose COMMISSION is not filed is not in here: it
    stands in the base with nothing off it, and that would pay too much. */
export const KNOWN_ENOUGH = Object.freeze(['no_fare', 'not_filed']);
export const PLAN_WORDS = Object.freeze({ company: 'Company plan', hotel: 'Hotel plan', investor: 'Investor plan', none: 'No plan' });

/** What the law's limits stop: [{ code, text, most, asked }]. Nothing is
    trimmed: the run stops and a named person decides. */
export function overLimits(limits, { pay, month, tolls = 0, advance = 0, deductions = [] }) {
  const out = [];
  const all = tolls + advance + deductions.reduce((a, d) => a + d.take, 0);
  const pct = limits?.all_deductions;
  if (pct && all * 100 > pay * pct) out.push({ code: 'all_deductions', most: Math.floor((pay * pct) / 100), asked: all, text: `${aed(all)} would come off driver pay of ${aed(pay)}. The limit is ${pct}% of the pay, ${aed(Math.floor((pay * pct) / 100))}` });
  const dmg = deductions.filter((d) => d.type === 'damage').reduce((a, d) => a + d.take, 0);
  const most = limits?.damage_days ? Math.floor((pay / daysIn(month)) * limits.damage_days) : null;
  if (most != null && dmg > most) out.push({ code: 'damage_days', most, asked: dmg, text: `${aed(dmg)} for damage would come off. The limit is ${limits.damage_days} days of pay in a month, ${aed(most)}` });
  return out;
}

/** What comes off, in this order: tolls, what he agreed of an advance, decided
    fines and damage. `take` is a named person's answer to a run a limit
    stopped: that much in all, and the rest waits for a later month. */
export function takeOff({ tolls = 0, advance = 0, deductions = [], take = null }) {
  let left = take == null ? Infinity : take;
  const part = (x) => { const y = Math.min(x, left); left -= y; return y; };
  const t = part(tolls); const a = part(advance);
  const d = deductions.map((x) => ({ ...x, take: part(x.left) }));
  return { tolls: t, advance: a, deductions: d.filter((x) => x.take > 0), total: t + a + d.reduce((s, x) => s + x.take, 0),
    left_for_later: (tolls - t) + (advance - a) + d.reduce((s, x) => s + (x.left - x.take), 0) };
}

/** One driver, one month. See the header; `facts` is what src/pay/facts.js
    reads, in fils. */
export function workOut({ rules, limits = null, facts: f, month, take = null }) {
  const plan = f.plan || planOf(f.category, f.subcategory);
  const lines = []; const waits = [];
  const line = (key, label, amount, state, note = null, extra = {}) => { const l = { key, label, amount, state, ...(note ? { note } : {}), ...extra }; lines.push(l); return l; };
  const wait = (code, text, whose) => waits.push({ code, text, whose });
  const over = f.over === true;
  const out = { plan, lines, waits, base: null, pct: null, step: null, share: null, salary: null, tips: null, leave: null, pay: null, tolls: null, take_off: null, given_back: 0, transfer: null, breaches: [], next: null, safety: null };
  /* A month before the first one paid by the rules: worked out beside what
     payroll pays, approved by nobody, so nothing of it is kept for later. */
  const trial = !!rules?.first_paid_month && month < rules.first_paid_month;
  const net = f.net;
  const absent = (f.unmeasured || [])[0] || null;
  const netState = !over || f.no_fare || f.no_fee || f.not_filed ? 'estimate' : 'final';
  const tips = net ? net.tips : 0;

  if (plan === 'none') {
    /* A driver marked Cancelled was told "No category is set", which was not so,
       and HR looked for a category that was there (found 2026-12-28). */
    wait('no_plan', f.gone_on ? `The driver is marked Cancelled with ${f.gone_on} as the last day, and has trips after it`
      : f.category === 'cancelled' ? `The driver is marked Cancelled${f.left_on ? ` with ${f.left_on} as the last day` : ', with no last day,'} and has trips this month, but no category was set for the time before. HR sets the one that applied until then`
        : 'No category is set, so no pay plan applies to the driver', 'HR, on Category');
    return out;
  }
  if (f.changed_on) wait('plan_changed', `His plan changed on ${f.changed_on}, inside the month. The app does not split a month between two plans`, 'Finance');
  /* Two records of one man, each on a step of its own, pay him less than one.
     No name in it: a wait is counted by its words in the company's totals. */
  if (f.other_records) wait('two_records', 'He has a second record that was ruled the same person, and each half of his month would be paid on its own step', 'Whoever looks after this app: the two records have to be joined');
  if (plan === 'investor') {
    line('net_revenue', 'Net Revenue he keeps', absent ? null : net?.net ?? 0, absent ? 'missing' : netState, absent);
    line('fee', 'His fixed amount for the month', f.investor_fee ?? null, f.investor_fee == null ? 'missing' : 'final', f.investor_fee == null ? 'No monthly amount has been typed for him on Category' : null);
    out.not_paid = 'An investor is not paid by the company. He keeps his fares and owes the company a fixed amount a month';
    return out;
  }

  if (over && f.not_filed && !absent) wait('not_filed', `Uber\u2019s statement is not in for ${cnt(f.not_filed, 'day')} he drove, so his tips and the tax on its commission are missing`, 'The app, when Uber files it');

  if (plan === 'hotel') {
    const whole = f.salary ?? (rules.hotel?.basic_salary == null ? null : toFils(rules.hotel.basic_salary));
    /* A PART MONTH IS NOT A WHOLE SALARY. A man on the hotel plan from the 20th
       was given the salary of the whole month, marked final, with nothing to
       stop it: only the company plan asked the question. It is the owner's
       question for both, and until he answers it nobody it touches is paid. */
    const e = f.employed;
    const basic = whole != null && e && rules.part_month === 'calendar_days' ? Math.round((whole * e.days) / e.of) : whole;
    const some = e ? `He was with us ${e.days} of ${e.of} days` : null;
    line('salary', 'Basic salary for the month', basic, basic == null ? 'missing' : e && rules.part_month === 'not_decided' ? 'estimate' : 'final',
      basic == null ? 'No basic salary has been typed for him or for the hotel plan' : !e ? null : rules.part_month === 'calendar_days' ? `${some}, so ${e.days} of ${e.of} parts of ${aed(whole)}` : `${some}. This is the salary of a whole month`);
    if (basic == null) wait('no_salary', 'His basic salary has not been typed', 'Finance, on Pay rules');
    if (e && rules.part_month === 'not_decided') wait('part_month', `${some}, and nobody has decided what a basic salary is for a part month`, 'The owner, on Pay rules');
    out.salary = basic;
  } else {
    /* ── the base ── */
    if (absent || !net) {
      line('net_revenue', 'Net Revenue', absent ? null : 0, absent ? 'missing' : netState, absent);
      if (absent) wait('unmeasured', `Net Revenue cannot be worked out: ${absent}`, 'The app');
    }
    if (net && !absent) {
      line('net_revenue', 'Net Revenue', net.net, netState, f.no_fare ? `${cnt(f.no_fare, 'trip')} ${f.no_fare === 1 ? 'has' : 'have'} no fare from the platform yet` : null);
      line('tips_out', 'Less tips', -net.tips, netState, 'They are not in the base');
      line('refunds_out', 'Less toll refunds', -net.tolls, netState, 'They are not in the base');
      if (rules.hotel_jobs === 'leave_out') line('hotel_out', 'Less hotel jobs', -(net.hotel || 0), netState, 'The rules leave them out');
    }
    if (over && f.no_fare) wait('no_fare', `${cnt(f.no_fare, 'trip')} of the month ${f.no_fare === 1 ? 'has' : 'have'} no fare yet`, 'The app, when Uber files them');
    if (over && f.no_fee && !absent) wait('no_fee', `Uber has not filed its commission on ${cnt(f.no_fee, 'trip')} of the month, so his base is too high`, 'The app, when Uber files it');
    const rec = f.recovered?.amount ?? null;
    line('recovered', 'Plus recovered trips', rec ?? 0, rec == null ? 'missing' : 'final', rec == null ? (f.recovered?.why || 'No money has been recorded for an unauthorized trip') : f.recovered.note || (f.recovered.trips ? cnt(f.recovered.trips, 'trip') : 'None received this month'));
    const kwh = Number(f.kwh) || 0;
    const topped = rules.extra_charging === 'when_topped_up';
    /* Credit is counted in dirhams, so when it comes off as it is put in, the
       sessions come off at what PowerDrive took from the wallet, or one of the
       two would be counted in a different price. */
    const atCost = topped && f.wallet && !f.wallet.fleet_wallet;
    const charging = atCost ? f.charging_cost || 0 : Math.round(kwh * rules.charging_per_kwh * 100);
    const kwhWords = `${kwh.toLocaleString('en-US', { maximumFractionDigits: 1 })} kWh`;
    line('charging', 'Less charging', -charging, f.charging_known === false ? 'missing' : over ? 'final' : 'estimate',
      f.charging_known === false ? 'No PowerDrive wallet is matched to him, so his charging is not known' : kwh ? (atCost ? `${kwhWords}, at what PowerDrive took from his wallet` : `${kwhWords} at AED ${rules.charging_per_kwh}`) : 'No charge in this month');
    /* identity.decide matches a wallet: HR officers, Management, the Owner. Not
       Operations, whom this named first, nor Finance: both are refused there. */
    if (f.charging_known === false && f.should_charge) wait('no_wallet', `He worked ${cnt(f.days_electric ?? f.days_worked, 'day')} in an electric car and no charging is matched to him, so his base is too high`, 'HR, on Possible duplicates');
    let credit = 0;
    if (topped) {
      if (f.wallet?.fleet_wallet) line('credit', 'Less credit not used yet', 0, 'final', 'He charges against the company\u2019s limit, so he has no credit of his own');
      else if (!f.wallet || f.wallet.start == null || f.wallet.end == null) { line('credit', 'Less credit not used yet', null, 'missing', 'His wallet was not read at the start and the end of the month'); wait('no_wallet_day', 'His wallet balance at the start or the end of the month is not known', 'The app'); }
      else { credit = f.wallet.end - f.wallet.start; line('credit', credit < 0 ? 'Plus credit used from before' : 'Less credit not used yet', -credit, over ? 'final' : 'estimate', `His credit went from ${f2(f.wallet.start)} to ${f2(f.wallet.end)}`); }
    }
    if (!absent) {
      const fares = net ? net.net - net.tips - net.tolls - (rules.hotel_jobs === 'leave_out' ? net.hotel || 0 : 0) : 0;
      out.fares = fares;
      out.base = fares + (rec || 0) - charging - credit;
      const e = f.employed;
      if (e && rules.part_month === 'not_decided') wait('part_month', `He was with us ${e.days} of ${e.of} days, and nobody has decided whether the steps shrink for a part month`, 'The owner, on Pay rules');
      const steps = stepsOf(rules.company.bands, e && rules.part_month === 'calendar_days' ? e.days / e.of : 1);
      const s = shareOf(steps, out.base);
      out.pct = s.pct; out.step = s.step; out.share = s.share; out.steps = steps;
      line('base', 'Base', out.base, 'sum', out.base < 0 ? 'Below zero: the share is zero, and nothing is carried into next month' : null);
      /* A share is as final as what it is a share of. Money for unauthorized
         trips that nobody ever recorded is no doubt about the rest. */
      const solid = over && !waits.length && lines.every((l) => l.key === 'recovered' || ['final', 'sum'].includes(l.state));
      line('share', `Share, ${s.pct}% of the whole base`, s.share, solid ? 'final' : 'estimate');
      const perTrip = f.trips ? out.base / f.trips : null;
      out.per_trip = perTrip;
      out.next = nextStep(steps, out.base, perTrip);
      out.safety = stepSafety(steps, out.base, f.usual_charge);
    }
  }

  /* ── tips, on top ── */
  const main = plan === 'hotel' ? out.salary : out.share;
  const keeps = rules.tips === 'driver_keeps';
  out.tips = absent ? null : keeps ? tips : 0;
  if (keeps && !absent) line('tips', 'Plus his tips', tips, netState, 'His own, on top');
  /* ── leave (Stage 10) ──
     Paid leave adds something for a driver paid by share, who earns none of it
     while he is away; a salary goes on through it. Days without pay take
     something off a salary; a share has no day in it to take. What either is
     worth is the owner's to say, and until he does the driver waits.
     DAYS STILL TO COME (`ahead`) are not in pay "so far": of leave from the 8th
     to the 12th all five stood in it on the 10th. They are in where the month is
     likely to end (src/pay/estimate.js). A salary is the whole month's from the
     first day, so all its days without pay come off it. */
  const lv = f.leave;
  const each = (n, what) => `${dayWords(n)} of ${what}`;
  if ((plan === 'company' || plan === 'hotel') && lv?.unsure) {
    line('leave_pay', 'Sick days', null, 'missing', 'The day he joined is not on file, so which of his sick days are paid is not known');
    wait('leave_joined', 'He has more sick days than are paid in full, and the day he joined is not on file, so which of them are paid is not known', 'HR, on Contracts');
  } else if (plan === 'company' && lv?.paid + (lv?.ahead || 0) > 0) {
    const rule = rules.leave_pay ?? 'not_decided';
    const rate = rule === 'basic_wage' ? (lv.basic == null ? null : lv.basic / lv.month_days) : rule === 'average_day' ? lv.average : null;
    out.leave = rate == null ? null : Math.round(rate * lv.paid); out.leave_ahead = rate == null ? 0 : Math.round(rate * (lv.ahead || 0));
    const note = rule === 'not_decided' ? 'Not decided: what a day of paid leave is worth to a driver paid by share' : rate == null ? (rule === 'basic_wage' ? 'His basic wage has not been typed' : 'He is in no approved pay run of the six months before, so there is no average')
      : rule === 'basic_wage' ? `A thirtieth of his basic wage of ${aed(lv.basic)} for each day` : `${aed(Math.round(lv.average))} a day, his average over his last pay runs`;
    if (lv.paid) line('leave_pay', `Plus ${each(lv.paid, 'paid leave')}`, out.leave, out.leave == null ? 'missing' : over ? 'final' : 'estimate', note);
    if (rule === 'not_decided') wait('leave_pay', `He ${lv.paid ? 'was' : 'is'} on paid leave for ${dayWords(lv.paid + (lv.ahead || 0))}, and nobody has decided what such a day pays a driver on a share`, 'The owner, on Pay rules');
    else if (rate == null) wait('leave_rate', note, rule === 'basic_wage' ? 'HR, on Contracts' : 'Finance, on Pay run');
  } else if (plan === 'hotel' && lv?.unpaid > 0 && out.salary != null) {
    const by = (rules.unpaid_day ?? 'not_decided') === 'by_the_day';
    out.leave = !by ? null : lv.unpaid >= lv.of ? -out.salary : -Math.min(out.salary, Math.round((out.salary * lv.unpaid) / lv.month_days));
    line('leave_pay', `Less ${each(lv.unpaid, 'leave without pay')}`, out.leave, by ? (over ? 'final' : 'estimate') : 'missing', by ? 'A thirtieth of his salary for each day' : 'Not decided: what a day without pay takes off a salary');
    if (!by) wait('unpaid_day', `He was away without pay for ${dayWords(lv.unpaid)}, and nobody has decided what a day takes off a salary`, 'The owner, on Pay rules');
  }
  if (main != null && out.tips != null) {
    out.pay = main + out.tips + (out.leave || 0);
    /* AN EARLIER MONTH THAT WAS PAID ON WHAT WAS KNOWN: Uber has filed the rest
       since, and the difference comes in here, on its own line. One that comes
       off never takes the pay below nothing; the rest of it waits. */
    for (const b of f.from_before || []) {
      const amount = Math.max(b.amount, -out.pay); out.pay += amount;
      (out.from_before = out.from_before || []).push({ row: b.row, month: b.month, amount, left: b.amount - amount });
      line('from_before', `${amount < 0 ? 'Less' : 'Plus'} what was left from ${b.label}`, amount, 'final', b.note);
    }
    line('pay', 'Driver pay', out.pay, 'sum');
  }

  /* ── what comes off after ── */
  const t = f.tolls;
  let charged = 0;
  if (plan === 'hotel') out.tolls = null;
  else if (!t || !t.known) {
    out.tolls = { known: false, why: t?.why || 'The Salik statement is not in yet', refund: t?.refund ?? net?.tolls ?? 0 };
    line('tolls', 'Less tolls not refunded', null, 'missing', `${out.tolls.why}. Refunded so far: ${aed(out.tolls.refund)}`);
    if (over) wait('no_tolls', out.tolls.why, 'Finance, on Salik statement');
  } else {
    out.tolls = { known: true, ...tollsOf(t), crossings: t.crossings || 0, waiting: t.waiting || 0 };
    charged = out.tolls.charged;
    line('tolls', 'Less tolls not refunded', -charged, over && !out.tolls.waiting ? 'final' : 'estimate', `Cost ${f2(out.tolls.cost)}, refunded ${f2(out.tolls.refund)}${out.tolls.carry_in ? `, kept over from an earlier month ${f2(out.tolls.carry_in)}` : ''}${out.tolls.carry_out ? `. ${aed(out.tolls.carry_out)} ${trial ? 'more was refunded than spent. In a trial month nothing is kept' : 'is kept for next month'}` : ''}`);
    if (over && out.tolls.waiting) wait('doubtful_tolls', `${cnt(out.tolls.waiting, 'crossing')} may be his and nobody has said yet`, 'Finance, on Salik');
  }
  if (f.typed_tolls != null && plan !== 'hotel') wait('typed_tolls', `A Salik deduction of ${aed(f.typed_tolls)} was typed on his account for this month by hand, and the statement\u2019s tolls would come on top of it. Correct that line on his account, or let the company bear his crossings on Salik`, 'Finance');
  const owed = (f.deductions || []).filter((d) => d.left > 0);
  const adv = f.advance && f.advance.left > 0 && f.advance.a_month != null ? Math.min(f.advance.left, f.advance.a_month) : 0;
  const asked = takeOff({ tolls: charged, advance: adv, deductions: owed });
  /* His run of this month is approved: what it took is what came off, and a
     limit a named person has answered is not asked again. Driver pay said
     "AED 2,600 would come off, the limit is 50%" and AED −600.00 to transfer
     beside a run that had taken 500 and paid him 1,500 (2026-12-26). */
  const ran = f.ran || null; let room = ran?.deductions || 0;
  out.take_off = ran ? takeOff({ tolls: ran.decided ? Math.min(charged, ran.tolls) : charged, advance: Math.min(adv, ran.advance), deductions: owed.map((d) => { const left = Math.min(d.left, room); room -= left; return { ...d, left }; }) })
    : take == null ? asked : takeOff({ tolls: charged, advance: adv, deductions: owed, take });
  if (out.take_off.tolls !== charged) { const l = lines.find((x) => x.key === 'tolls'); if (l) l.amount = -out.take_off.tolls; }
  for (const d of out.take_off.deductions) line('deduction', `Less ${d.label.toLowerCase()}`, -d.take, 'final', d.note || null, { entry: d.id });
  if (f.advance?.left > 0) {
    line('advance', 'Less advance he agreed to pay back', out.take_off.advance ? -out.take_off.advance : 0, 'final',
      f.advance.a_month == null ? `He was advanced ${aed(f.advance.left)}. Nothing is agreed, so nothing comes off` : `${aed(f.advance.left)} was still to pay back`);
  }
  if (out.pay != null) {
    out.breaches = ran ? [] : overLimits(limits, { pay: out.pay, month, tolls: out.take_off.tolls, advance: out.take_off.advance, deductions: out.take_off.deductions });
    /* What an earlier run took for a fine or damage that was undone since. It
       is his money, so it goes back whole and no limit applies to it. */
    out.given_back = f.given_back || 0; out.given_back_trips = f.given_back_trips || 0;
    if (out.given_back) line('given_back', 'Plus taken before and undone since', out.given_back, 'final', 'An earlier pay run took it for a deduction that was corrected or waived after');
    out.transfer = out.pay - out.take_off.total + out.given_back;
    line('transfer', 'To transfer', out.transfer, 'sum');
  }
  return out;
}

/** Why the figure is not what it was: the lines that moved, the largest first,
    and whether the share moved with them. `a` and `b` are two results. */
export function whatChanged(a, b) {
  if (!a || !b) return null;
  const A = new Map(a.lines.filter((l) => l.state !== 'sum').map((l) => [`${l.key}${l.entry ?? ''}`, l]));
  const B = new Map(b.lines.filter((l) => l.state !== 'sum').map((l) => [`${l.key}${l.entry ?? ''}`, l]));
  const moved = [...new Set([...A.keys(), ...B.keys()])].filter((k) => k !== 'share' && k !== 'tips')
    .map((k) => ({ key: (B.get(k) || A.get(k)).key, label: (B.get(k) || A.get(k)).label.replace(/^(Less|Plus) /, ''), was: A.get(k)?.amount ?? null, now: B.get(k)?.amount ?? null, note: B.get(k)?.note || null }))
    .map((x) => ({ ...x, by: (x.now ?? 0) - (x.was ?? 0) })).filter((x) => x.by !== 0 || (x.was == null) !== (x.now == null))
    .sort((x, y) => Math.abs(y.by) - Math.abs(x.by));
  return { pay_was: a.pay, pay_now: b.pay, by: a.pay == null || b.pay == null ? null : b.pay - a.pay, base_was: a.base, base_now: b.base,
    pct_was: a.pct, pct_now: b.pct, step_moved: a.step != null && b.step != null && a.step !== b.step, lines: moved };
}

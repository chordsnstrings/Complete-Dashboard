/* FINANCE › CHECKS › SETTLEMENTS RECEIVED › ASK UBER ABOUT A DAY
   (#payouts/ask) — the one form that used to stand on the register itself.
   ─────────────────────────────────────────────────────────────────────
   Uber's organisation statement is a one-day document, and the nightly job
   asks for a bounded number of days. This page lists the days no statement is
   held for and asks for up to five of them now, through
   POST /api/finance/payouts/verify.

   Moved out of payouts.js on 2026-12-25 (UI audit, payouts 10): a list of 2025
   dates with buttons is a collection job, not a report, and a report page has
   no form on it. The register keeps one line with the count and a link here.

   A DAY WITH NO STATEMENT IS NOT A DAY WITH NO PAYOUT. That is the sentence
   this page may not lose: "nobody asked" and "Uber was asked and refused" both
   leave a day with no measurement, and neither is a nought. */
import { el, esc, panel, loading, tableFrom, note, sourceLabel, money, countOf, dateStr, pill, foldChildren, absenceBand, pageFoot } from './ui.js';
import { qChan, currentGen, alive, href } from './data.js';
import { T, NO_BANK_FEED } from './terms.js';
import { weekdayOf, absent, signedMoney, signedPct, periodRange, REPORT_COL } from './payouts.js';

export const MAX_ASK = 5;      // must equal MAX_DAYS in api/payout_routes.js
const readReconcile = (more) => qChan('/api/finance/payouts/reconcile', more)
  .catch((e) => ({ __error: String(e && e.message ? e.message : e) }));

export async function renderPayoutAsk(root) {
  root.innerHTML = '';
  loading(root);
  const gen = currentGen();
  const rec = await readReconcile();
  if (!alive(gen)) return;
  root.innerHTML = '';
  const back = el('p', 'cap', `<a href="${href('payouts')}">Back to Settlements received</a>`);
  back.dataset.fx = 'keep';
  const host = el('div', 'stack');
  root.append(back, host);
  if (!rec || rec.__error) {
    host.append(note(`The list of days could not be read${rec?.__error ? `: ${rec.__error}` : ''}. That does not mean every day has been collected.`, 'err'));
    return;
  }
  askSection(host, rec, gen);
  const abs = el('div');
  root.append(abs);
  absenceBand(abs, [{ label: T.BANK_STATEMENT, none: 'Not read', why: `${NO_BANK_FEED[0].toUpperCase()}${NO_BANK_FEED.slice(1)}.` }]);
  pageFoot({ basis: 'Asked live, one day at a time. Uber’s answer is stored; nothing here is typed by a person.', colophon: ['The whole record'] }, root);
}

function askSection(host, rec, gen) {
  host.innerHTML = '';
  const dataHost = el('div', 'stack');
  const resultHost = el('div', 'stack');
  host.append(dataHost, resultHost);

  let current = rec;
  /* Shared by every ask control this section builds — see run() below for the
     defect. `buttons` is rebuilt on every paint(), because paint() replaces the
     DOM wholesale and a stale reference would re-enable a detached node. */
  let asking = false;
  /* Found in the DOM rather than threaded through three call sites: paint()
     replaces this subtree wholesale, so a list captured at build time would
     re-enable detached nodes and miss the live ones. */
  const buttons = () => [...host.querySelectorAll('button[data-ask]')];

  function paint() {
    dataHost.innerHTML = '';
    if (!current || current.__error) dataHost.append(note(`The list of days could not be read again${current?.__error ? `: ${current.__error}` : ''}.`, 'err'));
    else drawUnchecked(dataHost, current, run);
  }

  /* CACHE-BUSTED ON PURPOSE. api/cache.js keys on the URL and the route's own
     comment says a verify does not move the data version the reconciliation
     is cached against — so re-reading the same URL straight after an ask
     returns the answer from before it, and the page would report that asking
     Uber changed nothing. The extra parameter is ignored by the route and
     makes the key new. */
  async function refresh() {
    /* qChan here too, and not q(): a refresh that came back on a different
       scope from the paint it replaces would redraw the panel over a different
       population of transfers than the reader was just looking at. */
    const fresh = await readReconcile({ _: Date.now() });
    if (!alive(gen) || !host.isConnected) return;
    current = fresh;
    paint();
  }

  /* ── the live ask ──────────────────────────────────────────────────────
     RAW fetch, not api(), and the reason is the refusal rather than the
     success. api()'s failure() flattens a non-2xx body to one string and
     throws it, which discards `refused[]` — and on a 409 that array IS the
     answer: it names every day that was NOT asked about and why, and a day
     that vanishes from this page because the request came back 409 is a day
     an operator will believe was checked. The 409 is also not a failure. It
     means another ask is walking the same limiter, which is the route doing
     its job, and it is rendered as its own message rather than as an error. */
  /* ONE ASK AT A TIME ON THIS PAGE, TOO, AND FOR A DIFFERENT REASON THAN THE
     ROUTE'S.
     ─────────────────────────────────────────────────────────────────────────
     THE DEFECT. askControl() builds one button per fleet and they shared this
     one resultHost. Pressing Egari's button while Ecosine's three-minute walk
     was running ran `resultHost.innerHTML = ''`, which DETACHES the first run's
     panel without stopping it: the second ask got a fast 409, and the first
     then appended its rows, its per-day reasons and its refused list into a
     node no longer in the document, and re-enabled its own button. The operator
     was left looking at a bare 409 and none of the results Uber's limiter had
     just been spent on — the one cost on this page that cannot be refunded.

     So every ask button on the page is locked for the duration, not just the
     one pressed, and the lock beats the chip selection (see sync()) so a tick
     in the other fleet's control cannot quietly undo it. The panel is only
     ever cleared at the START of an ask, and an ask can no longer start while
     one is running, so nothing writes into a detached node any more. */
  async function run(fleet, days, ui) {
    if (asking) return;
    asking = true;
    buttons().forEach((b) => { b.dataset.locked = '1'; b.disabled = true; });
    ui.go.disabled = true;
    ui.said.textContent = '';

    resultHost.innerHTML = '';
    const p = panel('What Uber said, just now',
      'Asked live, one day at a time. Each row is Uber’s own payment statement for that day, beside what was held before the ask.',
      'payout-verify');
    resultHost.append(p.panel);
    const status = el('div', 'note');
    status.textContent = `Asking Uber about ${countOf(days.length, 'day')} for `
      + `${sourceLabel(fleet)}, one day at a time. One report takes between ten and forty `
      + 'seconds, so this can take a few minutes. Nothing is stored until Uber answers.';
    p.body.append(status);
    p.panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    let res = null; let body = null; let netErr = null;
    try {
      res = await fetch('/api/finance/payouts/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fleet, days }),
      });
      body = await res.json().catch(() => null);
    } catch (e) {
      netErr = String(e && e.message ? e.message : e);
    }
    if (!alive(gen) || !host.isConnected) return;

    ui.go.disabled = false;
    asking = false;
    buttons().forEach((b) => { delete b.dataset.locked; b.disabled = false; });
    status.remove();

    if (netErr) {
      p.body.append(note(`The request did not reach the server: ${netErr}. Uber was not asked, so these days still have no statement.`, 'err'));
      return;
    }
    if (!body || typeof body !== 'object') {
      p.body.append(note(`The server’s answer (${res ? res.status : 'nothing'}) could not be read, so what happened to these days is not known. Open this page again to see which are still missing.`, 'err'));
      return;
    }

    /* A REFUSAL IS ITS OWN MESSAGE, NOT A FAILURE.
       409 means another live ask is holding Uber's report queue. Rendering it
       red beside "the ask never reached the API" would tell an operator
       something is broken when the correct move is to wait a minute. */
    if (res && res.status === 409) {
      p.body.append(note(body.error || 'A live ask is already running, so nothing was asked '
        + 'of Uber. Try again when it finishes.', 'warn'));
    } else if (res && !res.ok) {
      p.body.append(note(body.error || `The server refused this request (${res.status}) and gave no reason.`, 'err'));
    }

    const rows = Array.isArray(body.days) ? body.days : [];
    if (rows.length) p.body.append(verifyTable(rows));

    /* EVERY REASON, VERBATIM, WHERE IT CANNOT BE MISSED.
       A day that came back with a `why` has no numbers at all, so it is one
       line of dashes in the table above and nothing else — which reads as a
       day that was checked and found empty. It was not checked. The reason is
       printed word for word, as the route wrote it, because the difference
       between "Uber's limiter is shut" and "Uber has no statement for this
       day" is the difference between a fact about this minute and a fact
       about the day, and paraphrasing loses exactly that. */
    for (const r of rows) {
      if (r && r.why) p.body.append(note(`${dateStr(r.day)}: ${r.why}`, 'warn'));
    }
    for (const r of (Array.isArray(body.refused) ? body.refused : [])) {
      if (r) p.body.append(note(`${dateStr(r.day)}: ${r.why}`, 'warn'));
    }
    if (!rows.length && !(body.refused || []).length && res && res.ok) {
      p.body.append(note('The server answered with neither a day nor a refusal, so nothing is known about what was asked.', 'warn'));
    }
    if (body.note) p.body.append(note(body.note));

    /* Only when something was actually asked. A 409 changed nothing, and
       re-reading the register after it would spend a query to redraw the same
       numbers — and, worse, look to a reader like a refresh that confirmed
       the refusal was harmless. */
    if (res && res.ok && rows.length) await refresh();
  }

  paint();
}

/* ── the days with no statement ─────────────────────────────────────────── */
function drawUnchecked(hostEl, rec, run) {
  const unchecked = Array.isArray(rec.unchecked) ? rec.unchecked : [];
  const p = panel('Uber statement days not collected',
    'Uber answers one day at a time. These are the days no statement is held for.', 'payout-unchecked');
  hostEl.append(p.panel);

  if (!unchecked.length) {
    /* AN EMPTY LIST AND A FILTERED-OUT LIST ARE NOT THE SAME FACT.
       ────────────────────────────────────────────────────────────────────────
       THE DEFECT. This panel is Uber-only by construction — Uber is the one
       provider with a per-day statement that can be missing — but the page
       sends the global platform chip on every call. With the chip on Bolt or
       Yango the route correctly returns nothing, and this branch then told the
       operator that every day in the window had been asked about. On production
       that is false for roughly twenty-six days per fleet, and it is the exact
       inversion the panel exists to prevent: a page reporting an absence of
       gaps because it had filtered the gaps out of its own question. The route
       now returns the filter it applied, so the two states can be told apart
       and neither is stated as the other. */
    const chip = rec.filters && rec.filters.platform;
    if (chip && chip !== 'uber') {
      p.body.append(note(`The platform filter is set to ${sourceLabel(chip)}, and these are Uber’s daily statements, so there is nothing to show. That does not mean every day has been collected. Clear the platform filter, or set it to Uber.`));
      return;
    }
    p.body.append(note('Every day on record has an Uber statement. Where a day shows no payout, Uber published the payout column and left it empty.'));
    return;
  }

  const countOfPair = (u) => (u.count != null ? u.count : (u.days || []).length);
  const total = unchecked.reduce((a, u) => a + countOfPair(u), 0);

  /* THE SENTENCE. Written here rather than echoed from the endpoint, because
     this is the page's own guarantee and it must not be able to disappear by
     the server rewording its prose. The endpoint's reason is printed under it
     as well, in the provider's own terms. */
  /* "NOBODY HAS ASKED" IS NOT WHAT THIS PANEL KNOWS.
     ────────────────────────────────────────────────────────────────────────
     THE DEFECT, disproved by this change's own measurement. This sentence
     opened "Nobody has asked Uber about N days in this window", which is a
     claim about what was DONE. What the page actually knows is what is HELD:
     there is no statement row for those days. A day that WAS asked and came
     back refused leaves no row either — and that is not hypothetical, it is
     the event this whole batch was built around. On the night of 2026-09-16
     the walk asked eight days for Ecosine and stored four, because Uber's
     report limiter shut. Under the old wording the page would have told an
     operator that nobody asked about the four it was refused.

     The house rule is not "give a reason" but never give a reason that is not
     the true one, so the sentence now names both ways a day lands here and
     asserts neither. Everything downstream — the count, the chips, the button
     — is unchanged by saying it correctly. */
  const said = note(`No Uber statement is held for ${countOf(total, 'day')}. Either the day was never asked for, or Uber refused: its report limit `
    + 'closes for minutes at a time. A day with no statement is not a day with no payout, and none of them is counted as zero. '
    + `The nightly job collects them a few at a time. Pick up to ${MAX_ASK} days to ask for now.`, 'warn');
  said.dataset.fx = 'keep';
  p.body.append(said);

  for (const u of unchecked) {
    const n = countOfPair(u);
    const box = el('div');
    box.style.marginTop = '14px';
    /* "WITH NO STATEMENT", NOT "NOBODY HAS ASKED ABOUT".
       ──────────────────────────────────────────────────────────────────
       The panel's lead sentence was corrected for exactly this and THIS LINE
       WAS MISSED, so the page went on asserting the disproved claim one
       heading further down: a day asked and refused leaves no row either, and
       the walk of 2026-09-16 was cut to four of the eight days it asked for.
       The count is the same number; only the claim about how it got there
       changes, and that claim is the one the page could not support. */
    box.append(el('p', 'cap',
      `<b>${esc(sourceLabel(u.platform))} · ${esc(sourceLabel(u.fleet_id) || u.fleet_id)}</b>: `
      + `${esc(countOf(n, 'day'))} with no statement stored.${(u.days || []).length < n ? ` The ${esc(String((u.days || []).length))} newest are listed.` : ''}`));
    /* THE CAP ON THE LIST, PRINTED WHERE THE LIST IS.
       The count above is the whole backlog; the chips below are the most
       recent slice of it, because the whole register carries 956 unchecked
       days for one fleet and 1,919 across both. A picker that silently shows
       ninety of nine hundred and fifty-six reads as ninety. */
    /* THE SETTLED ABSENCES, BESIDE THE OUTSTANDING ONES AND NOT INSIDE THEM.
       A fleet with 390 days of "nobody has asked" and a fleet with 12
       outstanding days plus 378 Uber has already said it holds nothing for are
       in completely different states, and one total cannot show that. Still
       days with no statement, so still not days with no transfer — which is
       why they are named rather than dropped. */
    if (u.empty_count) box.append(el('p', 'cap dim', esc(`${countOf(u.empty_count, 'more day')} ${u.empty_count === 1 ? 'was' : 'were'} asked for and Uber holds no statement for ${u.empty_count === 1 ? 'it' : 'them'}: not listed, and still not a day with no payout.`)));
    box.append(askControl(u, run));
    p.body.append(box);
  }
}

/* ── the control that asks Uber directly ─────────────────────────────────
   One block per platform+fleet, and the selection never crosses a fleet,
   because the route takes ONE fleet and answers about it — a control that
   let an operator tick days from both would either refuse the whole ask or,
   worse, answer about Ecosine under a request that named Egari.

   Newest first. The backfill fills oldest first for a reason of its own (a
   gap in the middle of the record is worse than a short tail), and a person
   at this page wants last Monday. Mondays are marked, because Uber has only
   ever been seen to wire on one and a day chosen at random is a day almost
   certain to come back with an empty bank column. */
function askControl(u, run) {
  const wrap = el('div');
  const days = [...(u.days || [])].sort().reverse();
  const sel = new Set();

  const chips = el('div', 'chips');
  const row = el('div', 'btnrow');
  row.style.marginTop = '10px';
  const go = el('button', 'btn primary');
  go.type = 'button';
  /* Marked so askSection() can find every ask button on the page and
     lock them all while one ask is walking Uber's limiter — see run(). */
  go.dataset.ask = '1';
  const said = el('span', 'cap');

  const sync = () => {
    [...chips.children].forEach((c) => c.classList.toggle('on', sel.has(c.dataset.day)));
    /* `locked` beats the selection. Without it, ticking a day in the OTHER
       fleet's control while an ask is running called sync() and re-enabled
       that fleet's button, defeating the lock from a path that looks like it
       only touches chips. */
    go.disabled = sel.size === 0 || go.dataset.locked === '1';
    /* .btn.primary sets its own background and colour, so a disabled one is
       painted exactly like a live one — the browser's default disabled
       rendering never gets a look in. The cue is set here rather than in
       app.css because this is the only primary button in the product that
       spends most of its life disabled. */
    go.style.opacity = go.disabled ? '0.45' : '';
    go.style.cursor = go.disabled ? 'not-allowed' : 'pointer';
    go.textContent = sel.size
      ? `Ask Uber about ${countOf(sel.size, 'day')}`
      : 'Ask Uber about these days';
  };

  for (const day of days) {
    const b = el('button', 'chip');
    b.type = 'button';
    b.style.cursor = 'pointer';
    b.dataset.day = day;
    const wd = weekdayOf(day);
    b.textContent = wd === 'Monday' ? `${dateStr(day)} · Mon` : dateStr(day);
    b.title = wd === 'Monday' ? 'Uber pays on a Monday, so a payout is likely on this day.'
      : `A ${wd || 'day'}. Uber has only been seen to pay on a Monday, so this day will most likely come back with no payout, which is still worth knowing.`;
    b.onclick = () => {
      if (sel.has(day)) {
        sel.delete(day);
        said.textContent = '';
      } else if (sel.size >= MAX_ASK) {
        /* REFUSED HERE AND SAID OUT LOUD, rather than sent and refused by the
           route. The cap is not arbitrary: one report is ten to forty seconds
           and Uber's limiter shuts for minutes once about three are in
           flight, so five is roughly three minutes of walking and the most
           one request may hold that queue for. */
        said.textContent = `${MAX_ASK} days is the most for one request: Uber closes its report limit for minutes after about three reports. Remove one first.`;
        return;
      } else {
        sel.add(day);
        said.textContent = '';
      }
      sync();
    };
    chips.append(b);
  }

  /* Folded, because a fleet can be several hundred days behind and a wall of
     three hundred buttons is not a control. */
  foldChildren(wrap, chips, { shown: 28, noun: 'day',
    key: `payout-unasked:${u.platform}:${u.fleet_id}` });

  const mondays = days.filter((x) => weekdayOf(x) === 'Monday');
  if (mondays.length) {
    const mb = el('button', 'btn');
    mb.type = 'button';
    const take = Math.min(MAX_ASK, mondays.length);
    mb.textContent = `Pick the newest ${countOf(take, 'Monday', 'Mondays')}`;
    mb.title = 'Uber pays on a Monday, for the week that ended the day before.';
    mb.onclick = () => {
      sel.clear();
      mondays.slice(0, take).forEach((x) => sel.add(x));
      said.textContent = '';
      sync();
    };
    row.append(mb);
  }

  go.onclick = () => run(u.fleet_id, [...sel].sort(), { go, said });
  row.append(go, said);
  wrap.append(row);
  sync();
  return wrap;
}

/* ── what Uber said, per day ─────────────────────────────────────────────
   Two absences are kept apart at every level of this stack: Uber leaves the
   payout cell BLANK on a day it did not pay, which is a measured nought, and a
   report without the column at all is a change at Uber. The route maps the
   first to 0 and the second to null; so does this table. */
function verifyTable(rows) {
  return tableFrom(rows, [
    { label: 'Day', key: 'day',
      render: (r) => `<b>${esc(dateStr(r.day))}</b><span class="dim"> · ${esc(weekdayOf(r.day) || '')}</span>` },
    { label: 'Uber payout', key: 'wire', num: true,
      render: (r) => {
        if (!r.uber) return absent('nothing learned', r.why || 'Uber was not asked about this day, or did not answer');
        if (r.wire == null) return absent('column missing', 'Uber’s report did not carry the payout column at all, which is a change at Uber and not a day with no payout.');
        return `<b>${money(r.wire > 0.005 ? r.wire : 0, 'AED', 2)}</b>${r.wire > 0.005 ? '' : '<span class="dim"> · no payout that day</span>'}`;
      } },
    { label: 'Period settled', key: 'settles',
      render: (r) => (r.settles && r.settles.period_start && r.settles.period_end
        ? periodRange(r.settles.period_start, r.settles.period_end)
        : absent(r.settles ? 'not stated' : 'no payout', 'No payout left on this day, so there is no week for one to settle.')) },
    { label: 'Held before', key: 'stored_before', num: true,
      render: (r) => {
        const sb = r.stored_before || {};
        const head = sb.wire == null
          ? absent('no payout held', sb.had_statement ? 'A statement for this day was held and it showed no payout.' : 'Nothing was held for this day before.')
          : money(sb.wire, 'AED', 2);
        return `${head}<span class="dim"><br>${sb.had_statement ? 'statement was held' : 'no statement was held'}</span>`;
      } },
    { label: REPORT_COL, key: 'calculated', num: true,
      render: (r) => (!r.calculated ? absent('not compared', r.why || 'No payout left on this day, so there is no week to compare.')
        : r.calculated.value == null ? absent('not held', 'Uber’s payout report is not held for the week this payout settles.')
          : money(r.calculated.value, 'AED', 2)) },
    { label: 'Variance', key: 'delta', num: true,
      render: (r) => (!r.delta || r.delta.value == null
        ? absent('not checkable', r.why || 'Nothing on this day can be compared. That is not a variance of zero.')
        : `<b class="dl">${esc(signedMoney(r.delta.value))}</b>${r.delta.pct == null ? '' : `<span class="dim"> (${esc(signedPct(r.delta.pct))})</span>`}`) },
    /* A DIFFERENCE, NOT A CHECK: on two of three measured Mondays the payout
       was not equal to the balance it left from (see payouts.js). */
    { label: 'Variance vs Uber opening balance', key: 'balance_check', num: true,
      render: (r) => (!r.balance_check ? absent('no balance', 'No opening balance is held for this day, or no payout left on it.')
        : esc(signedMoney(r.balance_check.difference))) },
    { label: 'Stored', key: 'stored',
      render: (r) => (r.stored ? pill('stored', 'ok', 'Uber answered and its statement was stored')
        : pill('not stored', 'warn', r.why || 'Nothing was stored for this day')) },
  ], { sortId: 'payout-verify', cards: true, cardLead: 'day' });
}

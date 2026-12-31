/* Who exactly? — the page behind a number.
   ─────────────────────────────────────────────────────────────────────────
   A tile says "33 insured and idle". This page is the 33: named, ranked, and
   with every source that holds anything about them gathered onto one screen.

   The membership is not recomputed here. The page fetches the SAME endpoint
   the tile fetched and applies the SAME predicate — api/public/cohorts.js
   holds both — so the count in the tile and the number of rows below it are
   the same arithmetic, not two arithmetics that happen to agree today.

   What IS new is the second fetch. /api/cohort/{drivers,vehicles} takes the
   ids and returns what every other system says about them: standing from one
   provider, pay from another's statement, hours from a supplier session, the
   car from custody, harsh braking from a telematics box, papers from the
   fleet portal. That join used to be a page load per person. */
import { el, esc, panel, loading, tableFrom, kpiRow, note, entity, pill,
  dayStr, dtStr, money, fmt, pct, plural, countOf, andList, verdict, foldRows, foldChildren,
  sourceLabel, custody, SEG_SOURCE_LABEL, glance, glanceBand, bandTiles, absenceBand, pageFoot, sourceToken, dateStr } from './ui.js';
import { q, qAll, api, params, unfiltered, windowLabel } from './data.js';
import { T } from './terms.js';
import { empty, hbars } from './charts.js';
import { COHORTS, membersOf, idOf, accountsOf } from './cohorts.js';

const hrs = (min, d = 0) => (min == null ? null : fmt(Number(min) / 60, d));
/* The cars named on a row, whichever of the four shapes this source uses:
   {plate, days} objects on the money ledger, plain strings on the roster and
   the cash list, a COUNT under `plates` on the alert feed (whose array is
   `plate_list`), and nothing at all on the rest. */
const plateList = (r) => {
  const v = Array.isArray(r.plate_list) ? r.plate_list : r.plates;
  return Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' ? x.plate : x)).filter(Boolean) : [];
};
const sumOf = (a, f) => a.reduce((x, r) => x + (Number(f(r)) || 0), 0);

/* One card: everything every source holds about one member. Sections are
   omitted when their source said nothing, and the omission is stated once at
   the bottom rather than as six empty boxes. */
function memberCard(host, kind, row, detail) {
  const card = el('div', 'panel cohort-card');
  const id = idOf(kind, row);
  const name = kind === 'vehicle' ? row.plate : (row.driver_name || row.name || id);
  const head = el('div', 'cohort-head');
  head.innerHTML = `<h3>${entity(kind === 'vehicle' ? 'vehicle' : 'driver', id, name)}</h3>`;
  card.append(head);

  const facts = [];
  const said = [];   // which sources actually answered
  const silent = []; // and which did not

  if (kind === 'vehicle') {
    const d = detail || {};
    const w = d.work || [];
    const bookings = sumOf(w, (r) => r.bookings);
    const journeys = sumOf(w, (r) => r.journeys);
    if (d.spec && (d.spec.make || d.spec.model)) {
      said.push('fleet register');
      head.append(el('p', 'cap', [d.spec.year, d.spec.make, d.spec.model, d.spec.colour]
        .filter(Boolean).join(' ') + (d.spec.vin ? ` · VIN ${d.spec.vin}` : '')));
    }
    if (w.length) {
      said.push('ride platforms');
      facts.push({ label: 'Bookings', value: fmt(bookings),
        sub: `${countOf(w.length, 'channel')} · ${fmt(sumOf(w, (r) => r.km))} km` });
      /* Only where a channel actually priced something. Uber's export carries
         no fare column at all, so summing to zero and printing "AED 0" reads
         as "this car earned nothing" when it means "this channel does not say".
         Uber is nine bookings in ten here, so that tile would be wrong on
         almost every card. */
      const fareSum = sumOf(w, (r) => r.fares);
      if (fareSum) {
        facts.push({ label: T.GROSS_REVENUE, value: money(fareSum),
          sub: `${countOf(w.filter((r) => r.fares).length, 'channel')} prices its own trips` });
      }
    }
    if (journeys) {
      said.push('tracker journeys');
      facts.push({ label: 'Journeys, no booking', value: fmt(journeys),
        sub: `${fmt(sumOf(w, (r) => r.journey_km))} km the tracker saw`,
        tone: bookings ? null : 'critical' });
    }
    if (d.telematics) {
      said.push('tracker');
      facts.push({ label: 'Last fix', value: d.telematics.fix_age_min == null ? '—'
        : d.telematics.fix_age_min > 1440 ? `${fmt(d.telematics.fix_age_min / 1440, 0)} d ago`
          : `${fmt(d.telematics.fix_age_min)} min ago`,
      sub: `${sourceLabel(d.telematics.source)}${d.telematics.status ? ` · ${d.telematics.status}` : ''}`,
      tone: d.telematics.fix_age_min > 1440 ? 'critical' : d.telematics.fix_age_min > 11 ? 'warn' : 'good' });
    } else silent.push('no tracker has ever reported a position');
    if ((d.custody || []).length) {
      said.push('custody');
      const c = d.custody[0];
      facts.push({ label: 'Held by', value: c.driver_name || '—',
        sub: `${countOf(c.days, 'day')} · last ${dayStr(c.last_day)}`
          + (d.custody.length > 1 ? ` · ${d.custody.length - 1} other` : '') });
    } else silent.push('nobody is recorded as having held it in this window');
    const due = (d.documents || []).filter((x) => x.days_left != null);
    if (due.length) {
      said.push('fleet portal');
      const soon = due[0];
      facts.push({ label: 'Nearest paper', value: `${fmt(soon.days_left)} d`,
        sub: `${soon.doc_type}${soon.status ? ` · ${soon.status}` : ''}`,
        tone: soon.days_left < 0 ? 'critical' : soon.days_left < 30 ? 'warn' : 'good' });
    } else silent.push('no document with an expiry date');
    if ((d.alerts || []).length) {
      said.push('driving events');
      facts.push({ label: 'Driving alerts', value: fmt(sumOf(d.alerts, (r) => r.n)),
        sub: `worst: ${d.alerts[0].alert_type}`, tone: 'warn' });
    }
    /* ONE FIGURE, A RIDE ONCE, AND EACH PROVIDER BESIDE IT. The segment rows
       are per car, provider and verdict since FMS became a second seat-sensor
       provider (2026-09-23), and one ride on an FMS car is normally two of
       them — FMS's live count and FMS's journey. Summing the rows would count
       it twice, so the tile reads the server's combined figure (a ride once)
       and the sub-line names each provider's own segment count and the span
       of its timestamps. */
    const unRows = (d.segments || []).filter((x) => x.verdict === 'unauthorized');
    if (unRows.length) {
      said.push('seat sensor');
      const one = d.unauthorized;
      const per = unRows.map((x) => `${x.source_label || SEG_SOURCE_LABEL[x.source] || 'CABMAN DT'} ${fmt(x.n)}`
        + (x.first_at ? ` (${dtStr(x.first_at)}${x.last_at && x.last_at !== x.first_at ? ` – ${dtStr(x.last_at)}` : ''})` : ''))
        .join(' · ');
      facts.push({ label: 'Unauthorized trips', value: fmt(one ? one.n : unRows[0].n),
        sub: `${fmt(one ? one.km : unRows[0].km)} km carried with no booking open, a ride counted once. `
          + `By provider: ${per}`, tone: 'critical' });
    }
    if ((d.utilisation || []).length) {
      said.push('platform utilization');
      const u = d.utilisation[0];
      facts.push({ label: 'Platform hours', value: `${fmt(u.hours_online, 0)} h`,
        sub: `${sourceLabel(u.platform)}${u.utilisation != null ? ` · ${pct(u.utilisation * 100)} used` : ''}` });
    }
  } else {
    const d = detail || {};
    const w = d.work || [];
    const bookings = sumOf(w, (r) => r.bookings);
    const payout = sumOf(d.pay || [], (r) => r.payout);
    const fares = sumOf(w, (r) => r.fares);
    if (w.length) {
      said.push('ride platforms');
      facts.push({ label: 'Bookings', value: fmt(bookings),
        sub: `${countOf(sumOf(w, (r) => r.days) ? new Set(w.map((r) => r.platform)).size : 0, 'channel')}`
          + ` · ${fmt(sumOf(w, (r) => r.km))} km` });
    } else silent.push('no channel reports a booking in this window');
    /* NEVER added together.
       ─────────────────────────────────────────────────────────────────────
       A fare is what a rider was charged for one trip; a payout is a share of
       a net statement after the platform's commission, and for a channel that
       reports both, the product's rule is that one of them counts and the
       other is dropped (see chooseBasis in api/economics_routes.js). Summed
       here, this card showed "AED 79" for the one person on the fleet the page
       behind it calls "drove and was paid nothing" — his Yango booking is
       priced at zero, and the 79 is a statement spanning 31 days that no
       single trip earned. Two tiles, each labelled with the source it came
       from, and no total that belongs to neither. */
    if ((d.pay || []).length) {
      said.push('payout statements');
      const days = Math.max(...d.pay.map((x) => Number(x.payout_days) || 0), 0);
      facts.push({ label: 'Paid by statement', value: money(payout),
        sub: `${andList([...new Set(d.pay.map((x) => sourceLabel(x.platform)))])}`
          + (days ? ` · over ${countOf(days, 'payout day')}` : '') });
    }
    if (fares) {
      said.push('priced bookings');
      facts.push({ label: T.GROSS_REVENUE, value: money(fares),
        sub: 'the rider\u2019s price, on the channels that report one — not a payout' });
    }
    if (!(d.pay || []).length && !fares) silent.push('no statement and no priced booking reaches them');
    const a = d.availability;
    if (a && a.online_min) {
      said.push('supplier availability');
      const idlePct = a.online_min ? Math.round((a.idle_min / a.online_min) * 100) : null;
      facts.push({ label: 'Online', value: `${hrs(a.online_min)} h`,
        sub: idlePct == null ? `${countOf(a.days, 'day')}` : `${idlePct}% with nobody in the car`,
        tone: idlePct != null && idlePct >= 85 ? 'warn' : null });
    } else silent.push('nothing measured how long they were online');
    if ((d.standing || []).length) {
      said.push('provider standing');
      const st = d.standing[0];
      facts.push({ label: 'Standing', value: st.state || '—',
        sub: `${sourceLabel(st.platform)}${st.can_earn === false ? ' · cannot earn' : st.can_earn ? ' · can earn' : ''}`,
        tone: st.can_earn === false ? 'critical' : st.can_earn ? 'good' : 'warn' });
    } else silent.push('no provider describes their standing');
    const lic = (d.compliance || []).find((x) => x.licence_expires);
    if (lic) {
      said.push('compliance');
      facts.push({ label: 'Licence', value: lic.licence_days_left == null ? dayStr(lic.licence_expires)
        : `${fmt(lic.licence_days_left)} d`,
      sub: `${lic.licence_source === 'hr' ? 'HR' : lic.licence_source === 'typed' ? 'typed here' : sourceLabel(lic.platform)} · ${dayStr(lic.licence_expires)}`,
      tone: lic.licence_days_left < 0 ? 'critical' : lic.licence_days_left < 30 ? 'warn' : 'good' });
    }
    if ((d.cars || []).length) {
      said.push('custody');
      const c = d.cars[0];
      facts.push({ label: 'Car held', value: c.plate,
        sub: `${countOf(c.days, 'day')} · last ${dayStr(c.last_day)}`
          + (d.cars.length > 1 ? ` · ${d.cars.length - 1} other` : '') });
    } else silent.push('they held no car in this window');
    if ((d.alerts || []).length) {
      said.push('driving events');
      facts.push({ label: 'Driving alerts', value: fmt(sumOf(d.alerts, (r) => r.n)),
        sub: `worst: ${d.alerts[0].alert_type}`, tone: 'warn' });
    }
    if ((d.performance || []).length) {
      said.push('platform scorecard');
      const p = d.performance[0];
      facts.push({ label: 'Platform hours', value: p.hours_online == null ? '—' : `${fmt(p.hours_online, 0)} h`,
        sub: `${sourceLabel(p.platform)}${p.rating != null ? ` · rated ${fmt(p.rating, 2)}` : ''}` });
    }
    if ((d.not_completed || []).length) {
      const worst = d.not_completed[0];
      facts.push({ label: 'Did not complete', value: fmt(sumOf(d.not_completed, (r) => r.n)),
        /* The channel's own word, not the fold — "not completed" is what the
           number above already said. */
        sub: `most often ${String(worst.status || worst.outcome).replace(/_/g, ' ')}` });
    }
  }

  if (facts.length) card.append(kpiRow(facts));
  else card.append(note('No source holds anything about this one inside the window.'));

  /* Which systems answered, and which had nothing. A card that simply omits a
     section leaves the reader unable to tell "clean" from "not collected". */
  const line = el('p', 'cap');
  line.innerHTML = said.length
    ? `Answered by ${esc(said.join(', '))}.`
      + (silent.length ? ` <span class="dim">Silent: ${esc(silent.join('; '))}.</span>` : '')
    : `<span class="dim">Every source was silent about this one in this window.</span>`;
  card.append(line);
  host.append(card);
}

export async function renderCohort(root, key) {
  const c = COHORTS[key];
  if (!c) {
    empty(root, 'That drill-down does not exist');
    return null;
  }
  /* Under the page contract (plan §4 #cohort): the verdict as the 00
     statement with the tiles beside it — the count it states not repeated
     (ruling 7) — and the plan's TRUTH FIX: "Licences due … expiring within
     30 days" counted every NEGATIVE days_left too, so a set whose members had
     all lapsed read "59 expiring". Under the contract it is two tiles,
     already lapsed and due within 30 days, over the same predicate. Then
     which channels carry the set, the full list and the member cards
     unchanged, what every other system could answer, and a † band. */
  const AKB = glanceBand(root, windowLabel());
  const vHost = AKB.vHost;
  loading(vHost);
  const kpiHost = el('div'); (AKB.tilesHost).append(kpiHost);
  const chanP = c.kind !== 'vehicle' ? panel('Which channels carry them', 'Members of this set by the channels they drive on — a person on two is in both bars', 'cohort-chan') : null;
  if (chanP) root.append(chanP.panel);
  const tblP = panel('The full list', 'Ranked by what is at stake. Click a row to open it.');
  root.append(tblP.panel); loading(tblP.body);
  const cardsP = panel('What each system holds',
    'One card per member, with every system that holds anything about them on the same screen');
  root.append(cardsP.panel); loading(cardsP.body);

  /* The tile's own fetch, repeated exactly — including whether the chips apply
     to it. A cohort read through a different door would be a different set. */
  const payload = await (c.chips ? q(c.source, c.query) : qAll(c.source, c.query));
  const rows = membersOf(key, payload);
  /* Skeletons are REPLACED, not appended past. verdict() and foldRows() both
     append, so leaving the placeholders in place renders a finished page with
     a spinner still turning above it — which is what a reader reads as "this
     never loaded". */
  vHost.innerHTML = '';
  tblP.body.innerHTML = '';
  const ids = [...new Set(rows.flatMap((r) => (c.kind === 'vehicle'
    ? [r.plate] : accountsOf(r))).filter(Boolean))];

  /* A licence set whose members have lapsed is not "expiring": the verdict
     says both words when both are true (the plan's truth fix). */
  const lapsedLic = rows.some((r) => r.licence_days_left != null && r.licence_days_left < 0)
    && /licen[cs]e/i.test(c.label) && /expir/i.test(c.label) && !/expired/i.test(c.label);
  verdict(vHost, {
    claim: rows.length
      ? `${c.kind === 'vehicle' ? countOf(rows.length, 'vehicle')
        : countOf(rows.length, 'person', 'people')} — ${lapsedLic ? 'licence expired or expiring' : c.label.toLowerCase()}`
      /* The label is a name, not a word that follows "is": it read "Nobody is
         drove, no fare in this window" (2026-12-30), and of cars too. */
      : `${c.label}: ${c.kind === 'vehicle' ? 'no vehicle' : 'nobody'} in this window`,
    figure: fmt(rows.length),
    unit: c.kind === 'vehicle' ? plural(rows.length, 'vehicle') : plural(rows.length, 'person', 'people'),
    tone: rows.length ? 'warn' : 'good',
    sub: `${c.question} ${c.why}`,
    meta: `from ${c.fromLabel}`,
  });

  /* What the SET is worth, before the members. A reader arriving from a tile
     knows the count already — what they do not know is whether these thirty
     three cars are a rounding error or a third of the fleet's idle days. Built
     from the rows the source already returned, so it adds no request and can
     never disagree with the table below it.

     Every tile is conditional on its field EXISTING in the rows, not on the
     value: the asset ledger carries no tracker column and the directory
     carries no idle-day one, and a tile reading "No tracker fix 0" over rows
     that were never asked the question is a confident answer to something
     nobody measured. */
  const all = (c.pick ? payload?.[c.pick] : payload) || [];
  const has = (f) => rows.some((r) => r[f] !== undefined);
  /* A registration its source calls EXPIRED with no date is expired, not
     "not due" (FIXLIST V1): Uber files its 11 inactive cars that way. */
  const undated = (r, f) => f === 'doc_days_left' && r.doc_expired_undated;
  const near = (f) => rows.filter((r) => undated(r, f) || (r[f] != null && r[f] < 30)).length;
  const over = (f) => rows.some((r) => undated(r, f) || (r[f] != null && r[f] < 0));
  const COH_TILES = [
    { label: c.kind === 'vehicle' ? plural(rows.length, 'Car') : plural(rows.length, 'Person', 'People'),
      value: fmt(rows.length),
      sub: all.length ? `of ${fmt(all.length)} the source listed` : null },
    rows.some((r) => (r.trips ?? r.bookings) != null)
      ? { label: 'Bookings', value: fmt(sumOf(rows, (r) => r.trips ?? r.bookings)),
          sub: `${fmt(sumOf(rows, (r) => r.km))} km` } : null,
    /* For a set defined by having earned nothing, what it COST is the number
       worth printing — the asset ledger already computes it at each car's own
       daily rate, which is honest in a way a fleet average would not be. */
    !rows.some((r) => (r.money ?? r.revenue ?? r.payout) != null) ? null
      : has('forgone_at_own_rate') && !sumOf(rows, (r) => r.money)
      ? { label: 'Forgone', value: money(sumOf(rows, (r) => r.forgone_at_own_rate)), tone: 'warn',
          sub: 'at each asset’s own daily rate — unearned, not lost' }
      : { label: 'Money', value: money(sumOf(rows, (r) => r.money ?? r.revenue ?? r.payout)),
          sub: 'across the whole set' },
    has('idle_days')
      ? { label: 'Idle days', value: fmt(sumOf(rows, (r) => r.idle_days)), tone: 'warn',
          sub: 'days in these dates with nothing at all' }
      : has('days_worked') || has('days')
        /* Named for what the row IS. On a vehicle set these are days a car
           took a booking, and calling them "person-days" describes a different
           unit on the same screen as the cars themselves. */
        ? { label: c.kind === 'vehicle' ? 'Days with a booking' : 'Days worked',
            value: fmt(sumOf(rows, (r) => r.days_worked ?? r.days)),
            sub: c.kind === 'vehicle' ? 'car-days that earned' : 'person-days inside the window' }
        : null,
    /* Null everywhere and zero are different answers. A set nobody's
       availability was collected for reads "0 h" under a label that implies a
       measurement, which is the one thing this column exists not to do. */
    has('measured_hours_online')
      ? (rows.some((r) => r.measured_hours_online != null)
        ? { label: 'Online', value: `${fmt(sumOf(rows, (r) => r.measured_hours_online), 0)} h`,
            sub: 'measured, where availability was collected' }
        : { label: 'Online', value: '—',
            sub: 'availability was collected for nobody on this list' }) : null,
    has('doc_days_left')
      ? { label: 'Papers due', value: fmt(near('doc_days_left')),
          sub: 'expiring within 30 days', tone: over('doc_days_left') ? 'critical' : null } : null,
    has('licence_days_left')
      ? { label: 'Licences due', value: fmt(near('licence_days_left')),
          sub: 'expiring within 30 days', tone: over('licence_days_left') ? 'critical' : null } : null,
    has('last_fix')
      ? { label: 'No tracker fix', value: fmt(rows.filter((r) => !r.last_fix).length),
          sub: 'nothing can say where they are' } : null,
    has('alerts')
      ? { label: 'Driving alerts', value: fmt(sumOf(rows, (r) => r.alerts)), tone: 'warn',
          sub: 'across the whole set' } : null,
    has('cash_trips')
      ? { label: 'Cash bookings', value: fmt(sumOf(rows, (r) => r.cash_trips)),
          sub: sumOf(rows, (r) => r.cash_value)
            ? `${money(sumOf(rows, (r) => r.cash_value))} of it reports a fare`
            : 'none of them reports a fare at all' } : null,
  ];
  kpiHost.remove();
  cohortGlance(AKB, COH_TILES, rows, all, fmt(rows.length));
  if (chanP) cohortChannels(chanP.body, rows);

  if (!rows.length) {
    empty(tblP.body, 'Nothing matches in this window');
    empty(cardsP.body, 'Nothing to show');
    pageFoot({ colophon: [windowLabel(), `from ${c.fromLabel}`] }, root);
    return { label: c.label, from: c.from, fromLabel: c.fromLabel, n: 0 };
  }

  /* The scanning table first — the same columns the source page ranked on, so
     a reader arriving from a tile sees the numbers they clicked.

     Normalised into a fixed shape before it is rendered. Four different
     endpoints feed this page and each names the same fact differently — the
     asset ledger says `money`, the directory says `revenue` and `payout`; the
     roster says `trips` and `category` where the ledger says `bookings` and
     `state`. A render function can paper over that and the SORT cannot, and
     neither can `absent`: a column keyed on a field these particular rows do
     not carry is pruned as empty and the page prints "no provider describes
     the standing of anybody here" over a list of people every provider has
     described. */
  const view = rows.map((r) => (c.kind === 'vehicle' ? {
    ...r,
    n_bookings: r.trips ?? r.bookings ?? null,
    n_journeys: r.telematics_journeys ?? null,
    n_money: r.money ?? r.revenue ?? r.payout ?? null,
    held: r.current_driver ?? (r.driver_refs || []).map((d) => d.name).join(', ') ?? null,
  } : {
    ...r,
    n_bookings: r.bookings ?? r.trips ?? null,
    n_money: r.money ?? r.payout ?? r.revenue ?? null,
    n_days: r.days_worked ?? r.days ?? null,
    n_online: r.measured_hours_online ?? null,
    standing: r.state || r.category || null,
    channels: (r.platforms || []).map(sourceLabel).join(', ') || null,
    n_plates: plateList(r),
  }));

  const cols = c.kind === 'vehicle'
    ? [
      { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      { label: 'Make & model', key: 'make',
        render: (r) => esc([r.year, r.make, r.model].filter(Boolean).join(' ') || '—'),
        absent: 'No car here is in the fleet register.' },
      /* Null, not zero, where the source counts no bookings at all — the alert
         feed and the retention list measure something else entirely, and a
         column of zeroes under "Bookings" reads as a fleet that did no work
         rather than as a question this source was never asked. */
      { label: 'Bookings', key: 'n_bookings', num: true,
        absent: 'This list does not count bookings.' },
      { label: 'Journeys', key: 'n_journeys', num: true,
        absent: 'No tracker journey is counted on this list.' },
      { label: 'Money', key: 'n_money', num: true, render: (r) => money(r.n_money),
        absent: 'No money figure reaches this list — either nothing was earned, or this source does not carry one.' },
      { label: 'Idle days', key: 'idle_days', num: true,
        absent: 'Idle days are not computed on this list.' },
      { label: 'Papers', key: 'doc_days_left', num: true,
        render: (r) => (r.doc_expired_undated ? pill('expired · no date', 'bad')
          : r.doc_days_left == null ? '—'
          : r.doc_days_left < 0 ? pill(`expired ${fmt(-r.doc_days_left)} d`, 'bad')
            : r.doc_days_left < 30 ? pill(`${fmt(r.doc_days_left)} d`, 'warn')
              : `${fmt(r.doc_days_left)} d`),
        absent: 'No document on any of these carries an expiry date.' },
      /* Two shapes again: the directories name one current holder, the tier
         ledger hands back every custodian as {name, id} pairs. custody() reads
         the pairs and falls back to the comma-joined names, so both render as
         people you can open rather than as text. */
      { label: 'Held by', key: 'held',
        render: (r) => (r.driver_refs?.length ? custody(r)
          : entity('driver', r.current_driver_id, r.current_driver || '—')),
        absent: 'Nobody is recorded as holding any of these.' },
      /* What the tier ledger ranks on. Premium share is the measure; the gap
         is the distance from the best car of the same model, which is why the
         set exists at all. */
      { label: 'Premium jobs', key: 'premium', num: true,
        absent: 'No premium count reaches this list.' },
      { label: 'Behind by', key: 'premium_gap_pct', num: true,
        render: (r) => pct(r.premium_gap_pct, 1),
        absent: 'No premium gap is computed on this list.' },
      /* Whatever the SOURCE ranked on. A set that came from the alert feed is
         ordered by harsh events and had none of its own numbers on screen —
         eight names and a column of zeroes, because every generic column
         describes a window this source does not measure in. Each of these
         prunes itself on the sets that do not carry it. */
      { label: 'Driving alerts', key: 'alerts', num: true,
        absent: 'No driving event is counted on this list.' },
      { label: 'Drivers', key: 'drivers', num: true,
        absent: 'No driver count reaches this list.' },
    ]
    : [
      { label: 'Driver', key: 'driver_name',
        render: (r) => entity('driver', idOf('driver', r), r.driver_name || r.name || '—') },
      { label: 'Channels', key: 'channels',
        absent: 'No channel is named on any of these people.' },
      { label: 'Bookings', key: 'n_bookings', num: true,
        absent: 'This list does not count bookings.' },
      { label: 'Money', key: 'n_money', num: true, render: (r) => money(r.n_money),
        absent: 'No money figure reaches this list — either nobody was paid, or this source does not carry one.' },
      { label: 'Days worked', key: 'n_days', num: true,
        absent: 'No day count reaches this list.' },
      { label: 'Online Hours', key: 'n_online', num: true, render: (r) => fmt(r.n_online, 0),
        absent: 'Availability was not collected for anybody on this list.' },
      { label: 'Standing', key: 'standing',
        absent: 'No provider describes the standing of anybody here.' },
      { label: 'Licence', key: 'licence_days_left', num: true,
        render: (r) => (r.licence_days_left == null ? '—'
          : r.licence_days_left < 0 ? pill(`expired ${fmt(-r.licence_days_left)} d`, 'bad')
            : r.licence_days_left < 30 ? pill(`${fmt(r.licence_days_left)} d`, 'warn')
              : `${fmt(r.licence_days_left)} d`),
        absent: 'No licence date is recorded for anybody here.' },
      /* A leaver's window is empty by definition — that is what made them a
         leaver — so the columns that describe this window say nothing about
         them. What does is how long they ran and when they stopped. Both
         prune themselves on the sets that do not carry them. */
      { label: 'Months active', key: 'months_active', num: true,
        absent: 'No month count reaches this list.' },
      { label: 'Bookings, all time', key: 'lifetime_bookings', num: true,
        absent: 'No lifetime total reaches this list.' },
      { label: 'Last month worked', key: 'last_month',
        absent: 'No last-active month reaches this list.' },
      { label: 'Driving alerts', key: 'alerts', num: true,
        absent: 'No driving event is counted on this list.' },
      { label: 'Per 100 km', key: 'per_100km', num: true,
        absent: 'No per-distance rate reaches this list.' },
      { label: 'Cash bookings', key: 'cash_trips', num: true,
        absent: 'No cash booking is counted on this list.' },
      { label: 'Cash we can see', key: 'cash_value', num: true, render: (r) => money(r.cash_value),
        absent: 'No cash booking on this list reports a fare at all.' },
      /* `plates` is three different things across these sources: an array of
         {plate, days} on the money ledger, an array of strings on the roster
         and cash lists, and a COUNT on the alert feed — where the array is
         called plate_list. Read blind, `.slice` threw and the whole page
         rendered "could not load this view". Normalised once, above. */
      { label: 'Cars', key: 'n_plates',
        render: (r) => esc(r.n_plates.slice(0, 3).join(', ') || '—')
          + (r.n_plates.length > 3 ? ` <span class="dim">+${fmt(r.n_plates.length - 3)}</span>` : ''),
        absent: 'No car is named against anybody here.' },
    ];
  foldRows(tblP.body, tableFrom(view, cols, { compact: true, sortable: true, sortId: 'coh' }),
    { shown: 12, total: rows.length, noun: c.kind === 'vehicle' ? 'vehicle' : 'person', key: `cohort-${key}` });

  /* The all-source join. One request for the whole cohort, not one per member
     — which is the difference between this page and opening 33 of them. */
  const path = c.kind === 'vehicle' ? '/api/cohort/vehicles' : '/api/cohort/drivers';
  const detail = await api(`${path}?${c.chips ? params({ ids: ids.join(',') })
    : unfiltered({ ids: ids.join(',') })}`).catch(() => null);
  cardsP.body.innerHTML = '';
  if (!detail || !(detail.rows || []).length) {
    empty(cardsP.body, 'Could not gather the other sources for this set');
  } else {
    const byId = new Map(detail.rows.map((r) => [c.kind === 'vehicle' ? r.plate : r.id, r]));
    const box = el('div', 'cohort-cards');
    const ones = [];
    /* A person keys on several provider accounts; their card merges what each
       of those accounts was told, because the roster fold already decided the
       accounts are one human. */
    for (const r of rows) {
      const one = c.kind === 'vehicle'
        ? byId.get(r.plate)
        : mergeAccounts(accountsOf(r).map((x) => byId.get(x)).filter(Boolean));
      memberCard(box, c.kind, r, one);
      ones.push(one);
    }
    /* Folded: a hundred and twenty-six cards is a page nobody scrolls, and the
       table above is what a reader uses to pick which of them to read. */
    foldChildren(cardsP.body, box, { shown: 6, total: rows.length,
      noun: c.kind === 'vehicle' ? 'vehicle' : 'person', key: `cohort-cards-${key}` });
    /* A source that caps its own rows caps this set too. The vehicles directory
       stops at 500 and the fleet is a few hundred, so it has never bitten —
       but a page that silently lists "every one of them" from a truncated
       answer is the same lie as a tile that counts a capped list. */
    if (c.cap && all.length >= c.cap) {
      cardsP.body.append(note(`${c.fromLabel} returns at most ${fmt(c.cap)} rows and returned `
        + `${fmt(all.length)}, so this set is drawn from those and may be short.`, 'warn'));
    }
    /* An endpoint that caps its own rows and says so. Reading the flag beats
       guessing from the row count: /api/alerts/by-vehicle returns 65 of a
       larger set with truncated:true, and 65 is not a number anything could
       recognise as a cap. */
    if (c.trunc && payload?.[c.trunc]) {
      cardsP.body.append(note(`${c.fromLabel} truncated its answer, so this set is drawn from the `
        + `${fmt(all.length)} rows it returned and is short of the whole.`, 'warn'));
    }
    if (ids.length >= 400) {
      cardsP.body.append(note('This set is larger than the 400 the detail join will gather at once, '
        + 'so the cards below cover the first 400. The table above is complete.', 'warn'));
    }
    if (c.kind !== 'vehicle') cohortAnswered(root, cardsP, ones, rows.length);
  }
  cohortAbsence(root, { c, all, payload, ids, detail, rows });
  pageFoot({ colophon: [windowLabel(), `from ${c.fromLabel}`] }, root);
  return { label: c.label, from: c.from, fromLabel: c.fromLabel, n: rows.length };
}

/* ── #cohort under the page contract ─────────────────────────────────────── */
/* The tiles, untoned, the one that repeats the verdict's count taken out and
   its sub-line kept as a caption; "…due" split into lapsed and due. The
   licence facts the plan adds are counted off the same rows. */
function cohortGlance(AKB, tiles, rows, all, figure) {
  const split = [];
  for (const t of tiles.filter(Boolean)) {
    const f = t.label === 'Licences due' ? 'licence_days_left' : t.label === 'Papers due' ? 'doc_days_left' : null;
    if (!f) { split.push(t); continue; }
    const lapsed = rows.filter((r) => r[f] != null && r[f] < 0).length;
    const due = rows.filter((r) => r[f] != null && r[f] >= 0 && r[f] < 30).length;
    const what = f === 'licence_days_left' ? 'licence' : 'papers';
    split.push({ label: 'Already lapsed', value: fmt(lapsed), sub: `${what} past the expiry date` });
    split.push({ label: 'Due within 30 days', value: fmt(due), sub: `${what} still valid, expiring inside 30 days` });
  }
  const { tiles: out, dropped } = bandTiles(split, { figure });
  glance(AKB.tilesHost, out);
  const facts = [];
  if (dropped?.sub) facts.push(`${dropped.value} ${String(dropped.label).toLowerCase()} ${dropped.sub}`);
  if (rows.some((r) => r.licence_days_left !== undefined)) {
    if (rows.some((r) => r.can_earn != null)) facts.push(`still marked able to earn ${fmt(rows.filter((r) => r.can_earn === true).length)} of ${fmt(rows.length)}`);
    const tally = new Map();
    rows.forEach((r) => { const d = String(r.licence_expires || '').slice(0, 10); if (d) tally.set(d, (tally.get(d) || 0) + 1); });
    const [d, n] = [...tally.entries()].sort((a, b) => b[1] - a[1])[0] || [null, 0];
    if (n > 1) facts.push(`${fmt(n)} of ${fmt(rows.length)} carry the same expiry date, ${dateStr(`${d}T12:00:00`)}`);
    if (all.length) facts.push(`${fmt(all.filter((r) => !r.licence_expires && r.licence_days_left == null).length)} of the ${fmt(all.length)} in the source have no licence date at all`);
  }
  if (facts.length) AKB.band.append(el('p', 'cap', esc(facts.join(' · '))));
}
function cohortChannels(host, rows) {
  const by = new Map();
  rows.forEach((r) => (r.platforms || []).forEach((p) => by.set(p, (by.get(p) || 0) + 1)));
  if (!by.size) { empty(host, 'No channel is named on any member of this set.'); return; }
  hbars(host, [...by.entries()].sort((a, b) => b[1] - a[1]).map(([p, n]) => ({ label: sourceLabel(p), n, plat: p })),
    { signed: false, colorFor: (x) => sourceToken(x.plat) || '--mk-fill' });
}
/* What every other system could answer — counted off the member cards' own
   join, so it adds no request: for each system, how many members it holds
   anything about. A system that holds nothing on anybody is a gap in the
   SET's evidence, not a clean record, and the † band says so. */
const SYSTEMS = [['work', 'Ride platforms'], ['pay', 'Payouts'], ['standing', 'Standing'], ['compliance', 'Compliance'],
  ['cars', 'Custody'], ['alerts', 'Driving events'], ['performance', 'Performance'], ['availability', 'Availability']];
const answered = (one, k) => !!one && (k === 'availability' ? !!one.availability : (one[k] || []).length > 0);
function cohortAnswered(root, cardsP, ones, n) {
  const p = panel('What every other system could answer', `Of the ${fmt(n)} members, how many each system holds anything about`, 'cohort-answered');
  cardsP.panel.after(p.panel);
  hbars(p.body, SYSTEMS.map(([k, label]) => ({ label, n: ones.filter((o) => answered(o, k)).length })),
    { signed: false, color: '--mk-fill', valueFmt: (v) => `${fmt(v)} of ${fmt(n)}` });
}
function cohortAbsence(root, { c, all, payload, ids, detail, rows }) {
  const cells = [];
  if (detail && (detail.rows || []).length && c.kind !== 'vehicle') {
    const silent = SYSTEMS.filter(([k]) => !detail.rows.some((o) => answered(o, k)));
    silent.slice(0, 3).forEach(([, label]) => cells.push({ label, fig: null, none: 'Holds nothing',
      why: `${label} holds nothing about any member of this set — a gap in what is known about them, not a clean record.` }));
  } else if (!detail) {
    cells.push({ label: 'The other systems', fig: null, none: 'Not gathered',
      why: 'The all-source join could not be read just now, so nothing is known here about what the other systems hold.' });
  }
  const capped = (c.cap && all.length >= c.cap) || (c.trunc && payload?.[c.trunc]);
  cells.push({ label: 'The whole of the source', hl: !!capped, fig: capped ? `${fmt(all.length)} rows` : null, none: 'Complete',
    why: capped ? `${c.fromLabel} capped its answer, so this set is drawn from the rows it returned and may be short.`
      : `${c.fromLabel} returned every row it holds for this window.` });
  if (ids.length >= 400) {
    cells.push({ label: 'Cards beyond 400', fig: `${fmt(ids.length - 400)}`, none: 'None',
      why: 'The detail join gathers 400 at once; the table is complete, the cards are not.' });
  }
  if (!cells.some((x) => x.label !== 'The whole of the source')) {
    cells.push({ label: 'Every system', fig: null, none: 'Answered',
      why: 'Every system holds something about at least one member of this set.' });
  }
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, cells);
}

/* Two provider accounts, one human. Arrays concatenate; availability is summed
   because driver_day is keyed on the account and a person driving under two of
   them was online for the sum of both. */
export function mergeAccounts(list) {
  if (list.length <= 1) return list[0] || null;
  const out = { id: list[0].id, work: [], pay: [], standing: [], compliance: [],
    cars: [], alerts: [], performance: [], not_completed: [], availability: null };
  for (const d of list) {
    for (const k of ['work', 'pay', 'standing', 'compliance', 'cars', 'alerts', 'performance', 'not_completed']) {
      out[k] = out[k].concat(d[k] || []);
    }
    if (d.availability) {
      out.availability = out.availability || { days: 0, online_min: 0, idle_min: 0, on_job_min: 0 };
      for (const k of ['days', 'online_min', 'idle_min', 'on_job_min']) {
        out.availability[k] = (Number(out.availability[k]) || 0) + (Number(d.availability[k]) || 0);
      }
    }
  }
  out.alerts.sort((a, b) => b.n - a.n);
  out.cars.sort((a, b) => b.days - a.days);
  out.not_completed.sort((a, b) => b.n - a.n);
  return out;
}

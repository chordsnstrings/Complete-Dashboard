/* PAPERS DUE (#compliance): licences and vehicle papers, and when each expires.
   ─────────────────────────────────────────────────────────────────────
   Moved out of app.js on 2026-12-25 with not one line of the page changed, so
   that the phone can draw it (see fleetmap.js). */
import { fleetLabel } from './access.js';
import { empty, fmt, gapBars, hbars } from './charts.js';
import { api } from './data.js';
import { CHANNEL_ORDER } from './tokens.js';
import { dubaiDay, monthYear } from './tz.js';
import { absenceBand, bandTiles, countOf, custodyAsOf, dateStr, dayStr, el, entity, esc, foldRows, glance, glanceBand, loading, note, pageFoot, panel, pill, plural, sourceLabel, swatch, tableFrom, verdict } from './ui.js';

/* The answer line loads with the page that draws one (app.js loadAnswer). */
const answer = (root, page, data) => { import('./answers.js').then((m) => m.answer(root, page, data)).catch(() => {}); };

/* Compliance is the one place where the data is unambiguous: a date, and a vehicle
   that is either legal or not. Sorted by urgency, not by plate. */
export async function renderPapersDue(root) {
  /* Under the page contract (plan §4 compliance): the verdict as the 00
     statement with the PEOPLE tiles, "Drivers who cannot legally work" the
     hero (unless it IS the verdict's figure, which then folds into it — ruling
     7); the record-level tiles (a default date, no date at all) move to the †
     band as the size of what is missing, with the person-basis, caveat and
     withheld-number notes. New: the expired people by when each last drove,
     the licence records by channel and what each channel files, the
     checkable dates past and future, and the vehicle papers by the month
     they run out. Both tables unchanged in their columns, sorts and folds —
     drivers first, the order of the question — their Due tags words
     ("expired · −12 d" in the negative colour, due within 45 days in ink at
     weight, in date grey) and their State tags ink. */
  const AKB = glanceBand(root, null);
  const vHost = AKB.vHost;
  const kh = el('div', 'kpis'); (AKB.tilesHost).append(kh); loading(kh);
  const dueAk = (n) => (n < 0
    ? `<span style="color:var(--sem-neg);white-space:nowrap" title="expired ${fmt(Math.abs(n))} days ago">expired · −${fmt(Math.abs(n))} d</span>`
    : n <= 45 ? `<b style="white-space:nowrap">${fmt(n)} d</b>` : `<span class="dim">${fmt(n)} d</span>`);
  /* Each failure is kept (`_err`) beside the empty answer the page draws
     from: the answer line must not read a call that never answered as a
     record with nothing in it (answers.js compliance; review, 2026-11-12). */
  const [vehPage, drvPage] = await Promise.all([
    api('/api/compliance/vehicles').catch((e) => ({ rows: [], totals: {}, _err: e })),
    api('/api/compliance/drivers').catch((e) => ({ drivers: [], totals: {}, _err: e })),
  ]);
  const veh = vehPage.rows || [];
  const drv = drvPage.drivers || [];
  /* null stays null: Number(null) is 0, and a registration Uber calls EXPIRED
     with no date would read "0 d" — due today rather than already expired. */
  const dl = (r) => (r.days_left == null ? null : Number(r.days_left));
  /* Counted in the database, not by filtering the list on screen. Both lists
     are capped — 300 documents, 300 licences — and every tile on this page was
     a .filter().length over whichever rows arrived, under captions like
     "cannot legally work" and "stand down until renewed". They agree today
     because expired rows sort first; they stop agreeing the day the fleet
     crosses the cap, silently. */
  const vt = vehPage.totals || {};
  const vExpired = vt.expired ?? veh.filter((r) => r.expired_undated || (dl(r) != null && dl(r) < 0)).length;
  const vWeek = vt.within_7 ?? veh.filter((r) => dl(r) != null && dl(r) >= 0 && dl(r) <= 7).length;
  const vMonth = vt.within_45 ?? veh.filter((r) => dl(r) != null && dl(r) > 7 && dl(r) <= 45).length;
  /* A licence date shared by most of the roster is what this source writes when
     the field was never filled in. Counted as expiries it read "77 drivers must
     stand down" — while the insight engine, which runs the same check, was
     already refusing to accuse any of them. The two halves of the product
     disagreed about whether 77 people could legally drive. */
  const placeholder = drvPage.placeholder_date;
  /* Which identity columns the API refused to send, and the sentence it gave
     for refusing. An anonymous caller — which every browser is, this product
     having no sign-in — gets ['licence_no','emirates_id'] here and an empty
     cell where the number was. Without this the two renderers below caption
     that cell "this channel publishes no licence number", which is a false
     statement about the provider and precisely the confusion between "never
     sent" and "not shown" the rest of the page exists to prevent. */
  const withheld = new Set(drvPage.identity_withheld || []);
  const withheldWhy = drvPage.identity_withheld_reason
    || 'withheld from an unauthenticated response';
  const dt = drvPage.totals || {};
  /* ── PEOPLE, NOT RECORDS ────────────────────────────────────────────────
     ═════════════════════════════════════════════════════════════════════
     THE DEFECT. Every driver figure on this page was a count of
     driver_compliance ROWS. Measured on production 2026-09-21,
     /api/compliance/drivers returned 437 of them over 810 platform accounts
     belonging to ~349 people, and this page put "140 drivers cannot legally
     work — the licence has expired" above them. A man with a hotel record and
     an Uber record was two of that 140; every other surface in this product
     had by then moved onto the person spine, so this page — the one printing
     the most consequential sentence the product has — was the last one
     disagreeing with all of them.

     `people` is one row per human, carrying each of their accounts' documents
     within it, and `people_totals` counts humans. The account-level `totals`
     are still read, but only where the subject really is a RECORD: how many
     records carry a date at all, how many carry the source's default. The two
     are never mixed in one sentence, and every tile built from `people_totals`
     says "people" in as many words. */
  const ppl = drvPage.people || [];
  const pt = drvPage.people_totals || {};
  /* WHAT THE COUNT IS A COUNT OF. The API answers this in four states and the
     page must not paper over three of them — an empty spine would otherwise
     put one row per ACCOUNT under a heading saying "people", which is the
     exact defect being fixed, wearing the new label. */
  const basis = drvPage.person_basis || null;
  const byPerson = basis === 'spine' || basis === 'spine-partial';
  const dExpired = pt.expired ?? 0;
  /* Records, not people: these two describe the state of the PAPERWORK, and
     the roster has more records than it has drivers. */
  const dPlaceholder = drvPage.placeholder_rows || 0;
  const dNoDate = dt.no_date_at_all || 0;
  /* The people the paperwork cannot answer for, as against the records. */
  const pUnknown = pt.unknown ?? 0;
  const pConflict = pt.with_conflicts ?? 0;
  /* Ruling 7, by NAME: the tile the verdict's figure is, and only when its
     value agrees — a value match alone folds the first equal tile, which is
     not always the right one (COVERAGE, notRepeated). */
  let complFig = null, complFigLabel = null;

  /* Compliance is the one page where the data is unambiguous — a date, and a
     vehicle either legal or not — and it opened on eight tiles with no ranking
     between them, above 235 rows. Expired outranks expiring outranks unknown:
     the first stops a car today, the second stops it this week, the third
     means nobody can say. */
  {
    const soon = vWeek + (dt.within_7 || 0);
    let claim, figure, unit, tone = null, recommend = null;
    if (vExpired || dExpired) {
      tone = 'bad';
      /* "N driver licences have expired" counted RECORDS and read as people.
         It is a count of human beings now, and the noun says so — a driver
         holding a hotel record and an Uber record is one person to stand
         down, not two. */
      const bits = [vExpired ? `${countOf(vExpired, 'vehicle document')}` : '',
        dExpired ? `${countOf(dExpired, 'driver')} ${dExpired === 1 ? 'has' : 'have'} `
          + 'a licence that' : ''].filter(Boolean).join(' and ');
      claim = `${bits} ${vExpired + dExpired === 1 ? 'has' : 'have'} already expired`;
      figure = fmt(vExpired + dExpired); unit = 'expired';
      recommend = 'Those cars and those people cannot legally work today. Both tables below are '
        + 'sorted soonest-first, so they are the rows at the top.'
        /* The distinction the whole change is about, stated where the reader
           already is: the driver figure is people and the licence figures
           below it are records, and the two are different numbers. */
        + (byPerson ? ` The driver figure counts ${countOf(pt.total || 0, 'person')}, not `
          + `${fmt(drvPage.counts?.accounts_on_this_roster ?? drv.length)} platform records — `
          + 'one person can hold several.' : '');
    } else if (soon) {
      tone = 'warn';
      claim = `${fmt(soon)} ${plural(soon, 'document')} ${soon === 1 ? 'expires' : 'expire'} within a week`;
      figure = fmt(soon); unit = 'due this week';
      recommend = 'Nothing has lapsed yet — this is the week to renew rather than the week after.';
    } else {
      claim = 'Nothing has expired and nothing expires this week';
      figure = fmt(vMonth + (dt.within_45 || 0)); unit = 'due in 45 days';
    }
    complFig = figure;
    complFigLabel = (vExpired || dExpired)
      ? (!vExpired ? (byPerson ? 'Drivers who cannot legally work' : 'Expired licence records') : !dExpired ? 'Vehicle docs expired' : null)
      : soon ? (!(dt.within_7 || 0) ? 'Expiring in 7 days' : null)
        : (!(dt.within_45 || 0) ? 'Expiring in 45 days' : null);
    const blind = dPlaceholder + dNoDate;
    const numBlind = drvPage.placeholder_number_rows || 0;
    verdict(vHost, {
      claim, figure, unit, tone, recommend,
      sub: blind
        ? `${fmt(blind)} ${plural(blind, 'licence record')} cannot be checked at all — `
          + `${fmt(dPlaceholder)} carry the source's default date and ${fmt(dNoDate)} carry no date. `
          + 'They are not counted as expired, because an absent date is not an expiry.'
          /* And what that is in PEOPLE, which is the unit the claim above is
             in. A person is only unanswerable when EVERY record they hold is,
             so the two numbers differ and a reader comparing them needs both. */
          + (byPerson && pUnknown ? ` ${countOf(pUnknown, 'person')} `
            + `${pUnknown === 1 ? 'has' : 'have'} no checkable licence date on any record they `
            + 'hold, so whether they can legally drive cannot be answered from what we have.' : '')
          /* The number, not only the date. A roster where every licence number
             is the same string cannot be checked against anything, and the
             verdict is where a reader looks before the table. */
          + (numBlind ? ` The same ${fmt(numBlind)} carry the source's default licence NUMBER `
            + 'as well, so there is nothing on those rows to verify against.' : '')
        : 'Every licence and document on the books carries a real date.',
    });
  }

  answer(root, 'compliance', { vExpired, vWeek, dExpired, dWeek: dt.within_7 || 0, byPerson, dNoDate, pConflict,
    vErr: vehPage._err || null, dErr: drvPage._err || null });
  const COMP_TILES = [
    ['Vehicle docs expired', fmt(vExpired), 'cannot legally work', vExpired ? 'err' : 'ok'],
    ['Expiring in 7 days', fmt(vWeek), 'renew now', vWeek ? 'err' : 'ok'],
    ['Expiring in 45 days', fmt(vMonth), 'start the paperwork', vMonth ? 'warn' : 'ok'],
    /* PEOPLE, AND THE LABEL SAYS SO. This tile read "Driver licences expired /
       stand down until renewed" over a count of driver_compliance rows — 140
       of them on production 2026-09-21, over ~349 people. A reader took it for
       a headcount because every word on it invited them to. Both the label and
       the sub-line now name the unit, and the sub-line carries the record
       count beside it so the two can never again be read as the same number.

       When the spine could not be read, or has not placed these accounts yet,
       the figure is NOT a headcount and the tile must not claim to be one —
       it renders the true unit instead of a number under a false noun. */
    byPerson
      ? ['Drivers who cannot legally work', fmt(dExpired),
        `people — ${countOf(dt.expired ?? 0, 'expired licence record')}`
          + `${placeholder ? ', excluding the default date' : ''}`,
        dExpired ? 'err' : 'ok', 'compliance-expired-people']
      : ['Expired licence records', fmt(dt.expired ?? 0),
        'records, not people — see the note below', (dt.expired ?? 0) ? 'err' : 'ok',
        'compliance-expired-records'],
    /* Vehicles get three horizon tiles and drivers got one. A licence expiring
       in six weeks is a car that stops earning in six weeks, and the number
       was in `totals` and shown nowhere. */
    ...(byPerson && pt.expiring_45 != null
      ? [['Drivers expiring in 45 days', fmt(pt.expiring_45),
        `people — ${countOf(dt.within_45 ?? 0, 'record')}`, pt.expiring_45 ? 'warn' : 'ok']]
      : dt.within_45 != null ? [['Licences expiring in 45 days', fmt(dt.within_45),
        'records, not people', dt.within_45 ? 'warn' : 'ok']] : []),
    /* TWO ACCOUNTS OF ONE PERSON THAT DISAGREE ABOUT A DOCUMENT. Either the
       filing is wrong or the merge is, and both are things this page should
       raise rather than resolve by taking whichever record sorted first. */
    ...(byPerson && pConflict ? [['Drivers whose records disagree', fmt(pConflict),
      'a filing error, or a wrong merge', 'warn']] : []),
    ...(dPlaceholder ? [['Licence dates that are a default', fmt(dPlaceholder),
      'records — a data problem, not an expiry', 'warn']] : []),
    /* The people we hold no expiry date for at all. They were invisible: not
       expired, not expiring, not a placeholder — simply absent from every tile
       on a page whose subject is whether the roster can legally drive. */
    ...(dNoDate ? [['No licence date on file', fmt(dNoDate),
      'records we cannot say are valid', 'warn']] : []),
    /* The fifth element is a handle a test can read the figure off without
       matching the label, which is prose and has to stay improvable. */
  ];
  {
    kh.remove();
    const REC = ['Licence dates that are a default', 'No licence date on file'];
    const list = COMP_TILES.filter(([l, n]) => !REC.includes(l) && !(l === complFigLabel && n === complFig))
      .map(([l, n, d, , k]) => ({ label: l, value: n, sub: d, key: k || null,
        hero: l === 'Drivers who cannot legally work' || l === 'Expired licence records' }));
    /* When the people tile IS the verdict and folds into it, the next most
       urgent figure that is not a nought leads — never a "0" at display size. */
    if (!list.some((x) => x.hero)) {
      const next = ['Vehicle docs expired', 'Expiring in 7 days', 'Drivers expiring in 45 days', 'Licences expiring in 45 days', 'Expiring in 45 days']
        .map((l) => list.find((x) => x.label === l)).find((x) => x && x.value !== '0');
      if (next) next.hero = true;
    }
    glance(AKB.tilesHost, bandTiles(list).tiles);
    /* A TILE THAT FOLDS INTO THE VERDICT KEEPS WHAT IT SAID (as revenue.js
       does, ruling 7). The people tile's sub-line is the only place the
       EXPIRED RECORD count is printed — "people — 3 expired licence records"
       — and the verdict carries the people figure alone. While Classic
       existed its row of tiles still printed it; with Classic removed
       (2026-12-25) a folded tile left the record count nowhere on the page. */
    const folded = COMP_TILES.find(([l, n]) => l === complFigLabel && n === complFig);
    if (folded?.[2]) {
      const c = el('p', 'cap rev-dropped');
      c.innerHTML = `<b>${esc(folded[0])}</b> — ${esc(folded[2])}`;
      AKB.band.append(c);
    }
    complianceExpired(root, ppl, byPerson);
    complianceChannels(root, ppl, placeholder, drvPage);
    complianceDates(root, ppl);
  }

  /* WHAT THE HEADCOUNT IS A COUNT OF — printed, always, not only when it is
     bad news. `person_basis_note` is the API's own sentence and it has four
     states: a clean spine, a spine that has placed only some of these
     accounts, a spine holding none of them, and a spine that could not be
     read at all. The last two mean the figures above are records rather than
     people, and a page that renders them silently under the new label would
     ship the same defect wearing a better noun. */

  /* Said once, above the table, so the Emirates ID column's dashes read as a
     statement about the channels rather than as missing paperwork. */
  /* The licence NUMBER's default, said beside the date's rather than left for a
     reader to notice that every row shows the same digits. */
  /* HR'S ROSTER, AND THAT ITS LICENCE DATE LEADS. Said above the table, with
     how many people it reaches and how many disagree with a platform, so a
     reader comparing this page with yesterday's knows why "cannot legally
     work" moved. Absent with its reason when nothing has been uploaded. */
  if (drvPage.hr_roster) {
    const hrR = drvPage.hr_roster;
    root.append(note(`HR’s roster (the export of ${dateStr(hrR.export_date)}) is attached to `
      + `${countOf(hrR.attached, 'person', 'people')} here`
      + `${hrR.hr_only ? `, ${fmt(hrR.hr_only)} of them on HR’s list with no platform account matched` : ''}. `
      + `${drvPage.licence_precedence || ''}`
      + `${pt.licence_disagreements ? ` ${countOf(pt.licence_disagreements, 'person', 'people')} `
        + `${pt.licence_disagreements === 1 ? 'has' : 'have'} a platform licence date that differs from HR’s.` : ''}`));
  } else if (drvPage.hr_absent_reason) {
    root.append(el('p', 'cap', `HR documents: ${drvPage.hr_absent_reason}`));
  }

  // The data holds registration only; naming three document types implied a
  // completeness this page does not have.
  // From the whole table, not from the rows on screen — the same reason the
  // tiles above stopped counting the array they had just been handed.
  const docTypes = (vehPage.doc_types || []).map((d) => d.doc_type).filter(Boolean);
  const vp = panel('Vehicle documents', docTypes.length
    ? `${docTypes.join(', ')} — the document types this source actually publishes`
    : 'documents with an expiry date');
  root.append(vp.panel);
  if (!veh.length) empty(vp.body, 'No vehicle documents collected yet');
  else foldRows(vp.body, tableFrom(veh.slice(0, 120), [
    { label: 'Due', key: 'days_left', num: true, render: (r) => {
      const d = dl(r);
      if (r.expired_undated) {
        return '<span style="color:var(--sem-neg);white-space:nowrap" title="the source marks it EXPIRED and publishes no date">expired · no date</span>';
      }
      if (d == null) return '—';
      return dueAk(d); } },
    { label: 'Plate', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    // A description, not an identity — the plate beside it is the link.
    { label: 'Make & model', key: 'make', render: (r) => esc([r.make, r.model, r.year].filter(Boolean).join(' ') || '—') },
    { label: 'Document', key: 'doc_type' },
    { label: 'Status', key: 'status',
      render: (r) => (r.status
        ? pill(r.status, null)
        : '<span class="ent-off" title="this source publishes no status for the document">—</span>') },
    { label: 'Expires', key: 'expires_at', render: (r) => dateStr(r.expires_at) },
    { label: 'VIN', key: 'vin',
      render: (r) => (r.vin ? `<span class="plate">${esc(r.vin)}</span>`
        : '<span class="ent-off" title="no VIN on this vehicle’s record">—</span>') },
    /* "Held by", in the present tense, over a custody record that can be nine
       months old — 33 of 97 rows named somebody who last held the car before
       June. `custodyAsOf` was written for exactly this, with a comment saying
       that hiding the date invites somebody to ring the wrong person. */
    { label: 'Last held by', key: 'driver_name', render: (r) => {
      const html = custodyAsOf({ name: r.driver_name, id: r.driver_ext_id, day: r.driver_as_of });
      const ageD = r.driver_as_of ? Math.floor((Date.now() - Date.parse(r.driver_as_of)) / 864e5) : null;
      return html + (ageD != null && ageD > 14
        ? (` <span class="pill" title="the custody record is ${fmt(ageD)} days old — confirm before ringing">stale</span>`)
        : '');
    } },
  ], { sortable: true, sortId: 'vdocs', defaultSort: { key: 'days_left', dir: 'asc' } }),
    { shown: 12, total: Math.min(120, veh.length), noun: 'document', key: 'compl-veh' });
  if (veh.length) vp.body.append(el('p', 'cap',
    `Showing ${fmt(Math.min(120, veh.length))} of ${fmt(vt.total ?? veh.length)} documents with an expiry date`
    + `${vt.vehicles ? ` across ${fmt(vt.vehicles)} vehicles` : ''}, soonest first. `
    + 'The counts above are over all of them, not over this list. "Last held by" is the most recent '
    + 'custody record we hold, which is not necessarily today — the date beside the name says which.'));

  /* ── ONE ROW PER PERSON, THEIR RECORDS' DOCUMENTS WITHIN IT ─────────────
     ═════════════════════════════════════════════════════════════════════
     This table was one row per driver_compliance RECORD, and a person holding
     a hotel record and an Uber record was two rows of it — under tiles that
     called the row count a count of drivers. It is now one row per human,
     headed by the SOONEST expiry across everything they hold, because one
     lapsed licence stands a person down whichever of their records carries
     it; the records themselves are listed inside the row, each with its own
     documents, so a reader can still see which record carries which paper.

     The per-record document cells below are the SAME renderers the old
     per-record table used, moved rather than rewritten: each of them carries
     a finding about telling "never sent" from "not shown" apart, and a
     re-implementation would have been a second place for that to go wrong. */

  /* Two absences, and the second one used to print as a licence.
     ─────────────────────────────────────────────────────────────────────
     An em-dash with nothing behind it read as a licence nobody had filed; the
     number comes from the same record as the expiry, so a blank is the fact
     the Expires cell is already stating. And on production every one of the 94
     numbers on this roster is the identical string "123456" — one distinct
     value across all of them, the same 94 records whose expiry is this
     source's 2026-01-01 default. The date was marked and the number was
     printed as though somebody could check it.

     Withheld before absent, because a withheld column is empty for EVERYBODY
     and would otherwise read as a roster with no licences filed — the
     strongest possible version of the wrong story. BUT ONLY FOR A RECORD THAT
     HAS ONE: identity_withheld names the COLUMN and the column is removed for
     every row, so this branch once printed "withheld" in all 289 cells,
     telling a reader that this product is holding back a licence number for
     the 195 people no channel has ever filed one for. identity_held is
     counted per record on the server before the values are dropped, so it says
     what the record holds and never what it is. */
  const licenceCell = (a) => {
    const held = new Set(a.identity_held || []);
    const notFilled = '<span class="tag dim" title="every licence number on this roster is this '
      + 'same string — the source’s own default, written when the field was never filled '
      + 'in">not filled in</span>';
    if (withheld.has('licence_no') && held.has('licence_no')) {
      return a.licence_no_placeholder ? notFilled
        : `<span class="tag dim" title="${esc(withheldWhy)}">withheld</span>`;
    }
    if (!a.licence_no) {
      return '<span class="ent-off" title="this channel publishes no licence number">—</span>';
    }
    return a.licence_no_placeholder ? notFilled : `<span class="plate">${esc(a.licence_no)}</span>`;
  };
  /* The one government identity number this fleet holds. A blank is a fact
     about the CHANNEL, not the person: the hotel channel is the only one that
     reports an identity number at all. Uber names emiratesId, nationalId,
     passportNumber and licenseNumber absent on every type it exposes — probed
     2026-09-04 — and Bolt files no compliance record. Withheld only for a
     record that HAS one, for the same reason as the licence cell above. */
  const emiratesCell = (a) => {
    if (withheld.has('emirates_id') && new Set(a.identity_held || []).has('emirates_id')) {
      return `<span class="tag dim" title="${esc(withheldWhy)}">withheld</span>`;
    }
    return (a.emirates_id
      ? `<span class="plate">${esc(a.emirates_id)}</span>`
      : `<span class="ent-off" title="${esc(sourceLabel(a.platform))} reports no identity number `
        + '— only the hotel channel does, so this is about which channel onboarded this person '
        + 'and not about their documents">—</span>');
  };
  /* One record's expiry, as it renders INSIDE a person's row. The person's own
     Due cell carries the soonest of these; this is the per-record detail that
     says which one it came from. */
  const acctExpiry = (a) => {
    const d = String(a.licence_expires || '').slice(0, 10);
    if (!d) return '<span class="ent-off" title="this platform publishes no expiry date for the licence">—</span>';
    if (placeholder && d === placeholder) {
      return `<span class="tag dim" title="the source’s own default date, written when the `
        + 'field was never filled in — not an expiry">not filled in</span>';
    }
    const n = dl(a);
    return `${esc(dateStr(a.licence_expires))} ${dueAk(n)}`;
  };

  const dp = panel(byPerson ? 'Driver licences, by person' : 'Driver licences, by record',
    (byPerson
      ? 'One row per person, with every platform record they hold listed inside it. The Due '
        + 'column is the soonest expiry across all of their records. '
      : 'One row per platform record — the person spine could not group these. ')
    + (placeholder
      ? `From the platforms that publish an expiry date. Records carrying ${placeholder} are the `
        + 'source’s default and are marked as such rather than counted as expired.'
      : 'From the platforms that publish an expiry date.'),
  /* A handle a test can find that is not the heading. Four browser tests once
     located their panel by matching prose against the <h3>, and a pass over
     the copy broke all four at once — see panel() in api/public/ui.js. */
  'compliance-people');
  root.append(dp.panel);
  if (!ppl.length) empty(dp.body, 'No driver licence dates collected yet — Hotel publishes these, Uber does not expose them to this role');
  else foldRows(dp.body, tableFrom(ppl.slice(0, 120), [
    { label: 'Due', key: 'days_left', num: true,
      /* A person with no checkable date sorts to the BOTTOM whichever way you
         order, exactly as a placeholder record did before: they are not an
         expiry, and ranking them among real ones puts rows that mean "this
         field was never filled in" above the person who genuinely stops
         working next week. */
      sortValue: (p) => (p.licence_status === 'unknown' ? null : p.days_left),
      render: (p) => {
        if (p.licence_status === 'unknown') {
          /* ABSENT WITH A REASON, AND THE REASON IS THE TRUE ONE — never a
             zero, never "valid". The API computes which of the three it is
             from the records themselves. */
          return `<span class="ent-off" title="${esc(p.licence_unknown_reason
            || 'no licence expiry date on any record this person holds')}">cannot be checked</span>`;
        }
        const n = Number(p.days_left);
        /* HR's date leads where HR has one; the platform's is kept beside it
           when the two differ, never dropped. */
        const src = p.licence_source === 'hr'
          ? '<div class="dim" title="HR’s roster date — it leads wherever HR has one">HR’s date</div>' : '';
        const dis = p.licence_disagreement
          ? `<div>${pill(`${sourceLabel(p.licence_disagreement.platform)} says ${dateStr(p.licence_disagreement.platform_expires)}`,
            'warn', `HR files ${p.licence_disagreement.hr_expires}; ${sourceLabel(p.licence_disagreement.platform)} files `
            + `${p.licence_disagreement.platform_expires} — ${fmt(Math.abs(p.licence_disagreement.days_apart))} days apart. `
            + 'HR’s date is the one counted.')}</div>` : '';
        return `${dueAk(n)}${src}${dis}`;
      } },
    { label: 'Driver', key: 'name',
      render: (p) => entity('driver', p.driver_ext_id, p.name)
        /* HOW MANY RECORDS ARE FOLDED INTO THIS ROW, said on the row itself.
           Without it a reader cannot tell a person from a record and the page
           is back where it started — and an account the spine has not placed
           is not a headcount of one, so it says that instead. */
        + (p.hr_only
          ? '<div class="dim" title="on HR’s roster, and none of HR’s platform ids or the phone matched an account this product holds">on HR’s list only — no account matched</div>'
          : !p.person_placed
          ? '<div class="dim" title="the person spine has not attached this platform account to '
            + 'anybody yet, so this row is one ACCOUNT and not a confirmed person">unplaced account</div>'
          : p.account_count > 1
            ? `<div class="dim">${countOf(p.account_count, 'record')} · ${esc(p.platforms.map(sourceLabel).join(', '))}</div>`
            : '') },
    /* WHICH RECORD CARRIES WHICH PAPER. The whole reason the grouping is safe
       to do: folding the rows would otherwise hide the evidence it was folded
       from. Each record names its channel, its own expiry, and the two
       identity documents in the same three states the per-record table drew
       them in. */
    { label: 'Records and their documents', key: 'accounts',
      render: (p) => (p.accounts || []).map((a) => `<div class="idsub">`
        + `<span class="tag">${esc(sourceLabel(a.platform))}</span>`
        + entity('driver', a.driver_ext_id, a.full_name || a.driver_ext_id)
        + `${a.fleet_id ? `<span class="tag dim">${esc(a.fleet_id)}</span>` : ''}`
        + '</div>'
        + '<div class="idfacts">'
        + `<span><b>Expires</b>${acctExpiry(a)}</span>`
        + `<span><b>Licence</b>${licenceCell(a)}</span>`
        + `<span><b>Emirates ID</b>${emiratesCell(a)}</span>`
        + '</div>').join('') },
    /* HR'S DOCUMENTS — the only source this product has for passport,
       Emirates ID, visa and RTA-permit expiry. Each with its date, how soon,
       and whether HR filed a number; the number itself never reaches this
       page (the driver page is where the Emirates ID and licence number are
       shown). */
    { label: 'HR documents', key: 'hr',
      absent: 'nobody on this list is on HR’s roster — either no HR export has been uploaded, or '
        + 'none of its rows matched these people by platform id or phone',
      sortValue: (p) => (p.hr ? Math.min(...Object.values(p.hr.documents)
        .map((d) => (d.days_left == null ? Infinity : d.days_left))) : null),
      render: (p) => {
        if (!p.hr) {
          return '<span class="ent-off" title="no row on HR’s latest roster matched this person by platform id or phone">not on HR’s list</span>';
        }
        const W = { expired: ['expired', 'err'], d30: ['≤30d', 'err'], d45: ['≤45d', 'warn'],
          d90: ['≤90d', 'warn'], ok: ['ok', 'ok'], missing: ['no date', 'dim'] };
        const L = { passport: 'Passport', emirates_id: 'Emirates ID', licence: 'Licence', visa: 'Visa', rta_permit: 'RTA permit' };
        return `<div class="dim">${esc(fleetLabel(p.hr.fleet_id))} `
          + `<span class="mono">${esc(p.hr.employee_id)}</span>`
          + `${p.hr.hr_compliance_status ? ` · <span title="HR’s own label, not this product’s verdict">HR: ${esc(p.hr.hr_compliance_status)}</span>` : ''}</div>`
          + '<div class="idfacts">' + Object.entries(L).map(([k, label]) => {
            const d = p.hr.documents[k] || {};
            const [w, tone] = W[d.status] || ['—', 'dim'];
            /* Under the contract the HR status is a word, as the Due column's
               is: expired in the negative colour, due soon in ink at weight,
               the rest grey. */
            const word = d.status === 'expired' ? `<span style="color:var(--sem-neg)">${w}</span>`
              : /^d(30|45|90)$/.test(d.status || '') ? `<b>${w}</b>`
                : `<span class="dim"${d.status === 'missing' ? ` title="${esc(d.absent_reason || '')}"` : ''}>${w}</span>`;
            return `<span><b>${label}</b>${d.expires ? esc(dateStr(d.expires)) : ''} ${word || `<span class="tag ${tone}"`
              + `${d.status === 'missing' ? ` title="${esc(d.absent_reason || '')}"` : ''}>${w}</span>`}`
              + `${d.number_on_file === true ? '<span class="dim"> · number on file</span>'
                : d.number_on_file === false ? '<span class="dim"> · no number on file</span>' : ''}</span>`;
          }).join('') + '</div>';
      } },
    /* TWO RECORDS OF ONE PERSON THAT DISAGREE ABOUT A DOCUMENT.
       ─────────────────────────────────────────────────────────────────────
       Either the filing is wrong or the merge is, and both are things this
       page should raise rather than resolve by taking whichever record sorted
       first. The API compares the withheld values SERVER-SIDE and reports only
       that they differ, so this cell can say so without any number reaching
       the browser — which is what lets the check exist at all on a response
       that withholds licence numbers and Emirates IDs. */
    { label: 'Records agree?', key: 'conflict_fields',
      absent: 'no person on this roster holds two records that disagree about a licence number, '
        + 'an identity number or an expiry date — so either the filing is consistent or nobody '
        + 'here holds two records carrying the same document',
      sortValue: (p) => (p.conflicts || []).length,
      render: (p) => {
        const c = p.conflicts || [];
        if (!c.length) {
          return p.account_count > 1
            ? '<span class="ent-off" title="every record this person holds carries the same documents, where they carry them at all">agree</span>'
            : '<span class="ent-off" title="this person holds one record, so there is nothing to compare it against">—</span>';
        }
        const WORD = { licence_no: 'licence number', emirates_id: 'identity number',
          licence_expires: 'expiry date' };
        return c.map((x) => pill(`${WORD[x.field] || x.field} differs`, 'warn',
          `${x.distinct} different values across ${x.accounts.length} of this person’s `
          + `records — a filing error, or evidence the merge is wrong. The values themselves are `
          + 'compared on the server and never sent.')).join(' ');
      } },
    /* The vehicle. A licence expiring in six days is a CAR that stops earning
       in six days, and the row names it rather than leaving it to be worked
       out by hand. */
    { label: 'Vehicle', key: 'vehicle',
      sortValue: (p) => p.vehicle?.plate || null,
      render: (p) => (p.vehicle?.plate
        ? entity('vehicle', p.vehicle.plate, p.vehicle.plate)
          + (p.vehicle.day ? `<span class="dim" title="last custody record"> ${esc(dayStr(`${String(p.vehicle.day).slice(0, 10)}T12:00:00`))}</span>` : '')
        : '<span class="ent-off" title="no custody record attaches a vehicle to any of this person’s records">none attached</span>') },
    { label: 'Phone', key: 'phone',
      render: (p) => (p.phone ? `<span class="plate">${esc(p.phone)}</span>`
        : '<span class="ent-off" title="no record this person holds carries a phone number">—</span>') },
    { label: 'State', key: 'state', render: (p) => (`<span class="pill">${esc(p.state || '—')}</span>`)
      + (p.suspension_reason ? `<div class="dim">${esc(String(p.suspension_reason).slice(0, 90))}</div>` : '') },
    /* WHETHER THE EXPIRY MATTERS.
       ─────────────────────────────────────────────────────────────────────
       "Licence expired — stand down until renewed" is the most consequential
       sentence this product prints, and this list gave no way to tell an
       expiry that matters from one that does not. All 132 production records
       read State "offline" — the hotel channel's own word for every account it
       holds, whether the person drove last night or has never driven — so 243
       days past expiry read identically for a filing job and for a car that
       has to come off the road this morning.

       Across ALL of the person's records, because a man whose hotel account
       is idle and whose Uber account worked last night is a man who drove
       last night. The count is over the whole record, not the window: a
       lapsed licence is not a question about the last thirty days. */
    { label: 'Still driving?', key: 'last_ever',
      sortValue: (p) => (p.last_ever ? Date.parse(p.last_ever) : null),
      absent: 'no driving is recorded for anybody on this list under any of their platform ids '
        + 'or their name, so none of these expiries can be read as urgent or not',
      render: (p) => {
        if (!p.last_ever) {
          return p.lifetime_trips === 0
            ? '<span class="ent-off" title="this person has never taken a booking on any channel we collect">never has</span>'
            : '<span class="ent-off" title="we hold no trip history matching this person by id or by name">not observed</span>';
        }
        const d = p.days_since_last_trip;
        const tone = d != null && d <= 7 ? 'warn' : null;
        return `${dateStr(p.last_ever)}<span class="dim">`
          + `${d != null ? ` · ${fmt(d)}d ago` : ''}`
          + `${p.lifetime_trips != null ? ` · ${fmt(p.lifetime_trips)} trips` : ''}`
          /* Matched on the name rather than on the platform id, which is how
             most of these records resolve — and how two people sharing one
             name would merge. Marked, so a reader can weigh it. */
          + `${p.activity_by_name ? '<span title="matched to this person by name, not by platform id — two people sharing a name would merge here">†</span>' : ''}`
          + '</span>'
          + (tone ? ` ${pill('drove this week', 'warn')}` : '');
      } },
  ], { sortable: true, sortId: 'licences', defaultSort: { key: 'days_left', dir: 'asc' } }),
    { shown: 12, total: Math.min(120, ppl.length),
      noun: byPerson ? 'person' : 'record', key: 'compl-drv' });
  /* THE SENTENCE UNDER THE TABLE, IN BOTH UNITS AT ONCE. It read "N driver
     records" while the tiles above it said "drivers", which is how the two
     came to be read as the same number. Now it names the people, the records
     behind them, and what the records alone can answer. */
  if (ppl.length) dp.body.append(el('p', 'cap',
    `Showing ${fmt(Math.min(120, ppl.length))} of ${countOf(pt.total ?? ppl.length, byPerson ? 'person' : 'record')}`
    + (byPerson ? `, holding ${countOf(pt.accounts ?? dt.total ?? drv.length, 'platform record')} between them` : '')
    + `. ${fmt(dt.with_date ?? 0)} of those records carry an expiry date at all`
    + (dPlaceholder ? `, and ${fmt(dPlaceholder)} of THOSE carry the source's default date rather than a real one` : '')
    + (byPerson && (pt.multi_account || 0)
      ? `. ${countOf(pt.multi_account, 'person')} here ${pt.multi_account === 1 ? 'holds' : 'hold'} more than one record`
      : '')
    + '. The counts above are over all of them, not over this list. Every column here can be sorted.'));
  /* Drivers first, then the papers by month, then the vehicle table — the
     order of the question; the vehicle panel is moved, not rebuilt. */
  complianceMonths(root, veh, vt);
  root.append(vp.panel);
  complianceAbsence(root, { drvPage, dPlaceholder, dNoDate, byPerson, withheldWhy, docTypes, ppl });
}

/* ── #compliance under the page contract ─────────────────────────────────── */
/* The expired people by when each last drove — the question an expiry is
   read with: a lapsed licence on somebody who drove this week is a car to
   take off the road this morning. last_ever, not days_since_last_trip (the
   plan's note on the server). */
function complianceExpired(root, ppl, byPerson) {
  const p = panel('Expired, and when each last drove', byPerson ? 'People whose soonest licence has lapsed, by their last booking on any channel' : 'Expired licence records, by the last booking under them', 'compl-expired');
  root.append(p.panel);
  const exp = ppl.filter((x) => x.licence_status !== 'unknown' && Number(x.days_left) < 0);
  if (!exp.length) { p.body.append(note('Nobody on this list holds a lapsed licence.')); return; }
  const now = Date.now();
  const days = (x) => (x.last_ever ? Math.floor((now - Date.parse(x.last_ever)) / 864e5) : null);
  const B = [['this week', 0, 7], ['within 30 days', 7, 30], ['within 90 days', 30, 90], ['longer ago', 90, Infinity]];
  const bars = B.map(([label, lo, hi]) => ({ label, n: exp.filter((x) => { const d = days(x); return d != null && d >= lo && d < hi; }).length }));
  const never = exp.filter((x) => !x.last_ever && x.lifetime_trips === 0).length;
  const unseen = exp.filter((x) => !x.last_ever && x.lifetime_trips !== 0).length;
  if (never) bars.push({ label: 'never drove', n: never });
  if (unseen) bars.push({ label: 'no driving we can see', n: unseen });
  const box = el('div'); p.body.append(box);
  hbars(box, bars, { signed: false, color: '--mk-fill' });
  p.body.append(el('p', 'cap', `${countOf(exp.length, byPerson ? 'person' : 'record')} with a lapsed licence`
    + (bars[0].n ? `; ${fmt(bars[0].n)} drove this week — those are the cars to stop first` : '') + '.'));
}
/* The licence records by channel, and what each channel files: dated, the
   source's default, no date; a licence number; an Emirates ID (counted from
   identity_held — which record HOLDS one — never from a value, which an
   anonymous response does not carry). */
function complianceChannels(root, ppl, placeholder, drvPage) {
  const p = panel('Licence records, by channel', 'What each channel files against the people on this list', 'compl-chan');
  root.append(p.panel);
  const by = new Map();
  ppl.forEach((x) => (x.accounts || []).forEach((a) => {
    const k = String(a.platform || '').toLowerCase();
    const r = by.get(k) || { platform: k, records: 0, dated: 0, def: 0, none: 0, lic: 0, eid: 0 };
    const d = String(a.licence_expires || '').slice(0, 10);
    r.records++;
    if (!d) r.none++; else if (placeholder && d === placeholder) r.def++; else r.dated++;
    const held = new Set(a.identity_held || []);
    if (held.has('licence_no') || a.licence_no) r.lic++;
    if (held.has('emirates_id') || a.emirates_id) r.eid++;
    by.set(k, r);
  }));
  const rows = [...by.values()].sort((a, b) => (CHANNEL_ORDER.indexOf(a.platform) + 1 || 99) - (CHANNEL_ORDER.indexOf(b.platform) + 1 || 99));
  if (!rows.length) { p.body.append(note('No licence record on this list.')); return; }
  p.body.append(tableFrom(rows, [
    { label: 'Channel', key: 'platform', render: (r) => `<span class="pchip">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>` },
    { label: 'Records', key: 'records', num: true },
    { label: 'A real expiry', key: 'dated', num: true },
    { label: 'The default date', key: 'def', num: true },
    { label: 'No date', key: 'none', num: true },
    { label: 'Licence number', key: 'lic', num: true },
    { label: 'Emirates ID', key: 'eid', num: true },
  ], { compact: true }));
  p.body.append(el('p', 'cap', 'Counts of records, not people. A number counts where the record holds one — shown or withheld alike.'
    + (drvPage.emirates_id_by_platform ? '' : '')));
}
/* The checkable dates, past and future: only people whose date can be
   checked; the rest are in the † band. */
function complianceDates(root, ppl) {
  const p = panel('Checkable licence dates, past and future', 'People with a real expiry date, by how far it is from today', 'compl-dates');
  root.append(p.panel);
  const ok = ppl.filter((x) => x.licence_status !== 'unknown' && x.days_left != null).map((x) => Number(x.days_left));
  if (!ok.length) { p.body.append(note('Nobody on this list has a licence date that can be checked.')); return; }
  const B = [['over a year ago', -Infinity, -365], ['3–12 months ago', -365, -90], ['in the last 90 days', -90, 0],
    ['within 45 days', 0, 46], ['46 days to 6 months', 46, 183], ['6–12 months', 183, 366], ['over a year away', 366, Infinity]];
  const bars = B.map(([label, lo, hi]) => ({ label, n: ok.filter((d) => d >= lo && d < hi).length, past: hi <= 0 }));
  const box = el('div'); p.body.append(box);
  hbars(box, bars, { signed: false, colorFor: (x) => (x.past ? '--mk-neg' : '--mk-fill'),
    legend: [['--mk-fill', 'still to come'], ['--mk-neg', 'already lapsed']] });
  p.body.append(el('p', 'cap', `${countOf(ok.length, 'person')} with a date that can be checked.`));
}
/* The vehicle papers by the month they run out, the current month hatched
   as a month still in progress. Over the documents listed (capped), and
   said so. */
function complianceMonths(root, veh, vt) {
  const p = panel('Vehicle papers, by the month they run out', 'Documents with an expiry date, counted by month', 'compl-months');
  root.append(p.panel);
  const ms = veh.map((r) => String(r.expires_at || '').slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  if (!ms.length) { p.body.append(note('No vehicle document carries an expiry date.')); return; }
  const cur = dubaiDay(new Date()).slice(0, 7);
  const count = new Map(); ms.forEach((m) => count.set(m, (count.get(m) || 0) + 1));
  const series = [];
  for (let t = Date.parse(`${ms[0]}-15T12:00:00Z`); ; t += 30 * 864e5) {
    const m = new Date(t).toISOString().slice(0, 7);
    if (series.length && series[series.length - 1].m === m) continue;
    series.push({ m, label: monthYear(m, { short: true }),
      n: count.get(m) || 0, partial: m === cur });
    if (m >= ms[ms.length - 1] || series.length > 120) break;
  }
  const box = el('div'); p.body.append(box);
  gapBars(box, series, { x: 'label', y: 'n', label: 'documents running out', inProgress: false, aria: 'Vehicle documents by the month they expire' });
  p.body.append(el('p', 'cap', `Over the ${countOf(ms.length, 'document')} listed below`
    + (vt.total && vt.total > ms.length ? `, of ${fmt(vt.total)} on file` : '') + '; the month in progress is drawn as unfinished.'));
}
function complianceAbsence(root, { drvPage, dPlaceholder, dNoDate, byPerson, withheldWhy, docTypes, ppl }) {
  const plats = new Set(ppl.flatMap((x) => (x.accounts || []).map((a) => String(a.platform || '').toLowerCase())));
  const cells = [
    { label: 'Licence dates that are a default', hl: dPlaceholder > 0, fig: dPlaceholder ? countOf(dPlaceholder, 'record') : null, none: 'None',
      why: dPlaceholder ? 'The source writes one default date when the field was never filled in — a data problem, not an expiry, and not counted as one.' : 'No record carries the default date.' },
    { label: 'No licence date on file', fig: dNoDate ? countOf(dNoDate, 'record') : null, none: 'None',
      why: dNoDate ? 'Records we cannot say are valid: no date on them at all.' : 'Every record carries a date.' },
    { label: 'Who is a person', fig: null, none: byPerson ? 'Counted' : 'Records only',
      why: drvPage.person_basis_note || (byPerson ? 'Counted in people through the person register.' : 'The person register could not group these records.') },
    { label: 'Licence and ID numbers', fig: null, none: 'Withheld',
      why: [drvPage.emirates_id_caveat, drvPage.licence_no_caveat, withheldWhy].filter(Boolean).join(' ') },
  ];
  if (!plats.has('bolt')) cells.push({ label: 'Bolt', fig: null, none: 'Files nothing',
    why: 'Bolt files no compliance record for any driver, so nobody working Bolt alone can be checked here.' });
  if (docTypes.length === 1) cells.push({ label: 'Insurance, permits, tests', fig: null, none: 'Not filed',
    why: `The one vehicle document type this source files is ${docTypes[0]}; there is no insurance, permit or test paper to check.` });
  if (drvPage.caveat) cells.push({ label: 'What a record can say', fig: null, none: 'See the note', why: drvPage.caveat });
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, cells);
  pageFoot({ colophon: ['licences and documents', byPerson ? 'counted in people' : 'counted in records'] }, root);
}

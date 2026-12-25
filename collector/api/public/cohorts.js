/* Who exactly? — the sets behind the numbers.
   ─────────────────────────────────────────────────────────────────────────
   Every tile in this product states a count and stops there. "1 driver drove
   and was paid nothing" is a true sentence that cannot be acted on: nobody can
   ring a number. The same is true of "33 insured and idle", "4 moved without
   earning", "126 earned nothing" and two dozen others — each is a set of named
   people or named cars, printed as its cardinality.

   This file is the set, named once. Each entry says which endpoint already
   answers the question, and the PREDICATE that turns its rows into the tile's
   number. The tile and the drill-down then run the same function over the same
   rows, so the page cannot say 33 and the list show 31 — which is the failure
   this exists to prevent, and the one a hand-written second query would
   reintroduce the first time either definition moved.

   Pure: no DOM, no fetch, no imports. api/public/cohort.js renders it and
   test/cohorts.test.mjs checks every predicate against real payload shapes. */

/* Rows of the endpoint named by `source`, asked with `query` where the page
   asks that way too. `pick` says where in the response they are — a bare
   array for the directories, `.rows` for the ledgers. */
export const COHORTS = {
  /* ── Revenue per car and driver · the driver ledger ──────────────────────────────── */
  'unit-drove-unpaid': {
    kind: 'driver', source: '/api/economics/drivers', query: { net: 1 }, pick: 'rows', chips: true,
    from: 'unit', fromLabel: 'Revenue per car and driver',
    label: 'Drove, no fare',
    question: 'Who completed trips in these dates with no fare on any of them?',
    why: 'The trips happened and the platform sent no fare for them, or the account that '
      + 'carries the fares is not the one that drove.',
    test: (r) => r.band === 'drove_unpaid',
  },
  'unit-earned-nothing': {
    kind: 'driver', source: '/api/economics/drivers', query: { net: 1 }, pick: 'rows', chips: true,
    from: 'unit', fromLabel: 'Revenue per car and driver',
    label: 'No completed trip',
    question: 'Who is on the books and completed no trip in these dates?',
    why: 'The revenue per driver divides by the people who earned. These are the people left '
      + 'out of it. Uber lists every account it holds, so many of them do not work here now.',
    test: (r) => r.band === 'idle',
  },
  'unit-no-hours': {
    kind: 'driver', source: '/api/economics/drivers', query: { net: 1 }, pick: 'rows', chips: true,
    from: 'unit', fromLabel: 'Revenue per car and driver',
    label: 'Earning, with no measured hours',
    question: 'Who earned money in a window where nothing measured how long they were online?',
    why: 'The money-per-online-hour rate can only count people whose availability was '
      + 'collected. These earned and are not in it.',
    test: (r) => r.band === 'earning' && !(Number(r.measured_hours_online) > 0),
  },
  'unit-licence-due': {
    kind: 'driver', source: '/api/economics/drivers', query: { net: 1 }, pick: 'rows', chips: true,
    from: 'unit', fromLabel: 'Revenue per car and driver',
    label: 'Licence expiring',
    question: 'Whose licence runs out within 30 days?',
    why: 'A driver whose licence lapses stops earning on the day it does, and the fleet '
      + 'usually finds out from the platform rather than from itself.',
    test: (r) => r.licence_days_left != null && r.licence_days_left < 30,
  },

  /* ── Revenue per car and driver · the car ledger ───────────────────────────────── */
  'unit-idle-documented': {
    kind: 'vehicle', source: '/api/economics/assets', query: { net: 1 }, pick: 'rows', chips: true,
    from: 'unit', fromLabel: 'Revenue per car and driver',
    label: 'Insured cars with no revenue',
    question: 'Which cars had no paid trip while their documents were still in date?',
    why: 'The fleet pays to keep these on the road and gets nothing back.',
    test: (r) => r.band !== 'earning' && r.doc_days_left != null && r.doc_days_left >= 0,
  },
  'unit-moved-unpaid': {
    kind: 'vehicle', source: '/api/economics/assets', query: { net: 1 }, pick: 'rows', chips: true,
    from: 'unit', fromLabel: 'Revenue per car and driver',
    label: 'Moved, no revenue',
    question: 'Which cars drove in these dates with no paid trip?',
    why: 'The tracker saw them drive and no platform reported a trip that pays for it.',
    test: (r) => r.band === 'moved_unpaid',
  },
  'unit-still': {
    kind: 'vehicle', source: '/api/economics/assets', query: { net: 1 }, pick: 'rows', chips: true,
    from: 'unit', fromLabel: 'Revenue per car and driver',
    label: 'Never moved',
    question: 'Which cars did not move at all in this window?',
    why: 'No booking and no journey. An asset with a cost and no output.',
    test: (r) => r.band === 'still',
  },

  /* ── Vehicles · the directory ────────────────────────────────────────── */
  'vehicles-moved-no-booking': {
    kind: 'vehicle', source: '/api/vehicles/directory', pick: null, chips: false, cap: 500,
    from: 'vehicles', fromLabel: 'Vehicles',
    label: 'Moved with no booking',
    question: 'Which cars drove with nothing paying for the journey?',
    why: 'The tracker saw the car move and every channel reported no booking behind it. '
      + 'Unauthorized trips lists the journeys themselves.',
    /* A car (it has a VIN — FIXLIST V2) that took no booking and moved: an FMS
       journey, or CABMAN positions above walking pace (V3). */
    test: (r) => !!r.vin && !r.trips && (r.telematics_journeys > 0 || r.cab_days_moved > 0),
  },
  'vehicles-still': {
    kind: 'vehicle', source: '/api/vehicles/directory', pick: null, chips: false, cap: 500,
    from: 'vehicles', fromLabel: 'Vehicles',
    label: 'Did not move',
    question: 'Which cars produced neither a booking nor a journey?',
    why: 'Nothing at all in this window — the longest-standing of these are where '
      + 'redeployment starts.',
    test: (r) => !!r.vin && !r.trips && !r.telematics_journeys && !r.cab_days_moved,
  },
  'vehicles-untracked': {
    kind: 'vehicle', source: '/api/vehicles/directory', pick: null, chips: false, cap: 500,
    from: 'vehicles', fromLabel: 'Vehicles',
    label: 'No tracker fix',
    question: 'Which cars has no tracker ever reported a position for?',
    why: 'Nothing can say where these are. Every movement-based check on this product '
      + 'is blind to them.',
    test: (r) => !!r.vin && !r.last_fix,
  },
  'vehicles-stale': {
    kind: 'vehicle', source: '/api/vehicles/directory', pick: null, chips: false, cap: 500,
    from: 'vehicles', fromLabel: 'Vehicles',
    label: 'Tracker silent over 24 h',
    question: 'Which cars have a tracker that has sent no position for 24 hours or more?',
    why: 'A dead tracker looks the same as a parked car. Only one of the two needs a repair.',
    /* Live fleet's rule for "silent over a day" (app.js V.live). This list
       had a third rule of its own: any car past its tracker's rhythm. */
    test: (r) => !!r.vin && !!r.last_fix && r.fix_age_min != null && r.fix_age_min >= 1440,
  },
  'vehicles-docs-due': {
    kind: 'vehicle', source: '/api/vehicles/directory', pick: null, chips: false, cap: 500,
    from: 'vehicles', fromLabel: 'Vehicles',
    label: 'Documents due',
    question: 'Which cars have a document that has expired, or expires within 30 days?',
    why: 'A lapsed registration or insurance takes the car off the road on the day it '
      + 'expires, whatever it was earning.',
    test: (r) => !!r.vin && (r.doc_expired_undated || (r.doc_days_left != null && r.doc_days_left < 30)),
  },

  /* ── Roster · who is on the books ────────────────────────────────────
     `category` is computed once, on the server, in the order the claims get
     weaker — a trip that HAPPENED outranks a roster row that CLAIMS. These
     read it rather than re-deriving it, so the tile and the list cannot
     disagree about which bucket somebody is in. */
  'roster-idle': {
    kind: 'driver', source: '/api/roster', pick: 'people', chips: true,
    from: 'roster', fromLabel: 'Headcount and status',
    label: 'Able to earn, earning nothing',
    question: 'Who may legally drive on some platform and took no booking in this window?',
    why: 'Capacity the fleet already carries. A licence and a slot standing still.',
    test: (r) => r.category === 'idle_this_window',
  },
  'roster-never-started': {
    kind: 'driver', source: '/api/roster', pick: 'people', chips: true,
    from: 'roster', fromLabel: 'Headcount and status',
    label: 'Recruited, never driven',
    question: 'Who has a roster record and has never taken a booking on any channel, ever?',
    why: 'Recruitment that never converted. The window does not matter for these — they '
      + 'have no trip in any window.',
    test: (r) => r.category === 'never_started',
  },
  'roster-pipeline': {
    kind: 'driver', source: '/api/roster', pick: 'people', chips: true,
    from: 'roster', fromLabel: 'Headcount and status',
    label: 'Still waiting to start',
    question: 'Who is onboarding or waitlisted?',
    why: 'Nobody here can earn yet. How long each has been waiting is the number that '
      + 'decides whether onboarding is working.',
    test: (r) => r.category === 'in_pipeline',
  },
  'roster-blocked': {
    kind: 'driver', source: '/api/roster', pick: 'people', chips: true,
    from: 'roster', fromLabel: 'Headcount and status',
    label: 'Stopped everywhere',
    question: 'Who is not permitted to work on any platform they hold?',
    why: 'A leaver the fleet may not have recorded as one — and some of them are still '
      + 'holding a car.',
    test: (r) => r.category === 'blocked',
  },
  'roster-blocked-holding': {
    kind: 'driver', source: '/api/roster', pick: 'people', chips: true,
    from: 'roster', fromLabel: 'Headcount and status',
    label: 'Holding a car while stopped',
    question: 'Who cannot drive on any platform and still has a vehicle attached to them?',
    why: 'The car earns nothing and still depreciates, insures and parks. This is the '
      + 'shortest list on the product with the clearest action behind it.',
    test: (r) => !!r.holding_vehicle_while_blocked,
  },
  'roster-unclassified': {
    kind: 'driver', source: '/api/roster', pick: 'people', chips: true,
    from: 'roster', fromLabel: 'Headcount and status',
    label: 'Standing not reported',
    question: 'Whose standing did no provider describe in a word we recognise?',
    why: 'A gap in what we know, not a fact about the person. Filing them anywhere else '
      + 'would assert something no provider said.',
    test: (r) => r.category === 'unclassified',
  },

  /* ── Retention · who left and who arrived ────────────────────────────────
     These two are not filters over a population: the endpoint has already
     decided who stopped and who started by comparing consecutive months, and
     the array IT returns is the set. The predicate is therefore the identity
     one, which is the honest expression of "this list is the answer" — and it
     still runs through the same machinery, so the tile and the page count the
     same rows. */
  'retention-stopped': {
    kind: 'driver', source: '/api/retention', pick: 'stopped_last_month', chips: true,
    from: 'retention', fromLabel: 'Retention',
    label: 'Stopped last month',
    question: 'Who worked the month before last and took no booking last month?',
    why: 'A leaver the fleet may not have recorded as one. Some are still holding a car, '
      + 'and some have a licence the fleet is still renewing.',
    test: () => true,
  },
  'retention-started': {
    kind: 'driver', source: '/api/retention', pick: 'started_last_month', chips: true,
    from: 'retention', fromLabel: 'Retention',
    label: 'Started last month',
    question: 'Who took their first booking anywhere last month?',
    why: 'The recruits whose first month decides whether they stay. What each of them was '
      + 'given to drive, and how much of their time was idle, is what predicts it.',
    test: () => true,
  },

  /* ── Safety · who and what the box flagged ───────────────────────────────
     An alert names a plate and never a person; custody is what reaches one.
     Both endpoints cap their rows and say so, so both carry the flag the page
     reads to warn that a long set is short. */
  'safety-vehicles': {
    kind: 'vehicle', source: '/api/alerts/by-vehicle', pick: 'rows', chips: true,
    trunc: 'truncated',
    from: 'safety', fromLabel: 'Safety',
    label: 'Vehicles with a driving event',
    question: 'Which cars did the telematics box flag for harsh driving?',
    why: 'The events are on the car; the coaching conversation is with whoever was holding it. '
      + 'What else is true of these cars — who held them, what they earned, what their papers say '
      + '— is the difference between a list and a plan.',
    test: (r) => (Number(r.alerts) || 0) > 0,
  },
  'safety-drivers': {
    kind: 'driver', source: '/api/alerts/by-driver', pick: 'rows', chips: true,
    trunc: 'truncated',
    from: 'safety', fromLabel: 'Safety',
    label: 'Drivers with a driving event',
    question: 'Who was holding the car when the box flagged it?',
    /* "(unattributed)" is not a person: it is every event on a plate no
       custody row covers for that day, gathered under one label. Counting it
       as a driver put a fictional worst performer at the top of the list. */
    why: 'People custody could attribute an event to. Events on a car nobody is recorded as '
      + 'holding are counted separately on the page behind this one — they are not a person.',
    test: (r) => r.driver_name !== '(unattributed)' && (Number(r.alerts) || 0) > 0,
  },

  /* ── Settlement · who is holding the fleet's money ───────────────────── */
  'settlement-cash': {
    kind: 'driver', source: '/api/settlement/cash-exposure', pick: 'drivers', chips: true,
    trunc: 'truncated',
    from: 'settlement', fromLabel: 'Settlement',
    label: 'Holding cash',
    question: 'Who took a cash booking and is carrying the fare?',
    why: 'Money the fleet is owed by its own drivers. Most of these fares carry no value at all '
      + 'in the record, so the exposure is larger than the figure — and who is still driving, and '
      + 'who has stopped, decides which of them will be settled.',
    test: (r) => (Number(r.cash_trips) || 0) > 0,
  },

  /* ── Product tiers · which cars carry the premium work ───────────────────
     The benchmark here is one car per model — the best of them — so almost
     every other car is behind it by construction. That is a distance, not a
     failing, and the set is worth opening precisely to see WHICH cars and by
     how much, beside what else is true of them. */
  'tiers-behind': {
    kind: 'vehicle', source: '/api/tiers/by-vehicle', pick: 'vehicles', chips: true,
    from: 'platforms', fromLabel: 'Product tiers',
    label: 'Behind the best car of their own model',
    question: 'Which cars carry a smaller share of premium work than the best car of the same model?',
    why: 'The benchmark is one car per model, so most are behind it by construction — what matters '
      + 'is the size of the gap and who has been driving the ones at the bottom of it.',
    /* Not `> 0`: the page's own tile counts every car that HAS a gap, and a
       car level with the benchmark is still behind none. Matching the tile is
       the contract; a stricter test here is a second definition. */
    test: (r) => r.premium_gap_pct != null,
  },
};

/* Everything a page needs to make a tile clickable, without importing the DOM
   helpers into this file. Returns null for a key nothing declares, so a typo
   in a page renders an ordinary tile rather than a link to a dead page. */
export const cohortOf = (key) => COHORTS[key] || null;

/* Members of a cohort, from the payload its source endpoint returned. Rows are
   taken from `pick` where the endpoint wraps them, and the same predicate the
   tile used is applied here. */
export function membersOf(key, payload) {
  const c = COHORTS[key];
  if (!c) return [];
  const rows = c.pick ? (payload?.[c.pick] || []) : (Array.isArray(payload) ? payload : []);
  /* The payload reaches the predicate too: some sets are defined by a fact the
     RESPONSE carries rather than the row — the licence date a source writes
     when the field was never filled in is one value for the whole payload, and
     a row cannot know it is the placeholder without being told. */
  return rows.filter((r) => { try { return !!c.test(r, payload); } catch { return false; } });
}

/* The entity id of a member row, whichever shape its source uses. A driver row
   from the ledgers carries `ids` (one per platform account) and a directory row
   carries one; a vehicle is always its plate. */
export function idOf(kind, r) {
  if (kind === 'vehicle') return r.plate || null;
  return r.driver_ext_id || (Array.isArray(r.ids) ? r.ids[0] : null) || r.id || null;
}

/* Every provider account behind one person, so the detail endpoint can gather
   what each platform said about them separately. */
export function accountsOf(r) {
  const ids = Array.isArray(r.ids) ? r.ids.filter(Boolean) : [];
  const one = r.driver_ext_id || r.id;
  return [...new Set([...ids, one].filter(Boolean))];
}

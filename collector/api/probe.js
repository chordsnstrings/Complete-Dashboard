/* Live API probes — "what does this provider actually give us?"
   ──────────────────────────────────────────────────────────────────────────
   The collectors map a chosen subset of each provider's response into columns.
   When a question comes up that the mapped data cannot answer — "does Uber
   segregate business trips?" — the only honest way to settle it is to call the
   provider and look, rather than reason from what we happened to keep.

   Two rules make this safe to leave enabled:

   1. Every upstream call is from a fixed allowlist below. There is no
      pass-through of a caller-supplied URL, operation or body, so this cannot
      be turned into an open proxy onto the fleet's credentials.
   2. Responses are reduced to SHAPE before they are returned — field names,
      value cardinality, and sample values only for fields with few enough
      distinct values to be a dimension rather than personal data. Full records
      never leave this module.

   Nothing here writes. */

import { config } from '../src/config.js';
import { http, qs } from '../src/http.js';
import { pool } from '../src/db.js';
import { uberOAuthToken, uberWebHeaders, UBER_WEB_HOST } from '../src/auth/uber.js';
import { probeEarnerWindow, auditTripWindow, uberOrgs } from '../src/sources/uber.js';
import { probeTransactions, txnUrl } from '../src/sources/uber_transactions.js';
import { loadSettings, get } from '../src/settings.js';
/* The portal token exchange, borrowed rather than re-implemented. A probe that
   mints its own credential tests its own minting: the Yango check made exactly
   that mistake once (see YANGO_SURFACES in src/sources/yango.js) and reported a
   dead cookie the collector was using successfully at that moment. */
import { portalToken as boltPortalToken } from '../src/sources/bolt.js';
import { balanceValues, balanceSummary, BALANCE_WINDOW_DAYS } from '../src/sources/bolt_balance.js';
/* And the same borrowing for Yango, for the same reason the comment above
   gives — see the drift this closed, at the /api/probe/yango route below. */
import { YANGO_SURFACES } from '../src/sources/yango.js';
/* The fleet's clock, for the two default windows below. src/util.js owns the
   +04:00 arithmetic and every other server-side day key already goes through
   it or through Postgres's AT TIME ZONE 'Asia/Dubai'; a fourth private copy of
   the offset here is how the two would eventually disagree. */
import { dubaiIso, iso as isoDay } from '../src/util.js';
import { log } from '../src/log.js';
/* The four movement probes (FMS GetVehicleActivity, Yango's order track,
   Bolt's getFleetStateLogs, CABMAN's fix cadence) live in their own module:
   they handle driver positions, which no sibling here does, and their shape
   reducers and scrubber are tested on their own (test/probe_movement.test.mjs).
   Mounted from probeRoutes below so server.js — and test/mount.mjs, which
   slices it — does not change. */
import { movementRoutes } from './probe_movement.js';
/* How a charging wallet was recharged: may our key read it (2026-12-28). */
import { rechargeRoutes } from './probe_recharge.js';

/* The org a probe asks about: the first with a full credential pair. The
   legacy fields carry Ecosine's values where they are set, but on a component
   that holds only one org's cookie the pair must come from ONE entry — the
   Ecosine uuid with the Egari cookie is a 401 wearing a confusing hat. */
const uberOrg = () => config.uber.orgs?.[0] || config.uber;

/* ?fleet= WAS PARSED IN ONE ROUTE AND IGNORED BY EVERY OTHER.
   ─────────────────────────────────────────────────────────────────────────
   uberOrg() above returns the FIRST configured org, and the first configured
   org is Ecosine — config.js builds the list ecosine-then-egari. Every report
   route called it with no argument, so `?fleet=egari` selected nothing and the
   route answered about Ecosine under a query string that said Egari.

   That is the failure mode this file elsewhere calls the worst kind: not an
   error, a confident wrong answer. It cost a measurement directly — the bank
   wire probed on 2026-09-16 (docs/COVERAGE.md, "The exact bank wire EXISTS")
   was asked twice, once with ?fleet=egari, and both answers were Ecosine's,
   so Egari's payout stood unmeasured while looking measured. Only
   /api/probe/uber/audit at :1635 read the parameter at all, which is why the
   bug survived: the one route that honoured it worked.

   orgFor(req) is the fix and it fails LOUDLY: a fleet that is named but not
   configured returns null rather than falling back to the other one, so the
   route refuses by name instead of answering about somebody else. */
const fleetOf = (req) => (['ecosine', 'egari'].includes(String(req?.query?.fleet))
  ? String(req.query.fleet) : null);
const orgFor = (req) => {
  const want = fleetOf(req);
  if (!want) return uberOrg();
  return uberOrgs(want)[0] || null;
};
/* The refusal that goes with it, so each route says the same thing. */
const noOrg = (req, res) => {
  const want = fleetOf(req);
  return res.status(400).json({
    error: want
      ? `no Uber org configured for fleet "${want}" — it has no UBER_ORG_UUID/`
        + 'UBER_WEB_COOKIE pair, and this route will not answer about the other fleet'
      : 'no Uber org configured',
    fleets_configured: uberOrgs().map((o) => o.fleet),
  });
};

/* The API component had its OWN three copies of the host, and fixes 39 and 40
   moved only the collector's. So every live Uber diagnostic on production went
   on posting to a 301 and answering "Not Found" — and /api/probe/uber/tier
   printed "Re-paste the supplier cookie", sending an operator to destroy a
   session that was working at that moment. A diagnostic that is confidently
   wrong is worse than no diagnostic. */
const REPORTS = `${UBER_WEB_HOST}/api/vs-sp-reports-management`;

/* Uber's OWN list, not a guess at it.
   ──────────────────────────────────────────────────────────────────────────
   This was sixteen invented names. Uber publishes sixteen real ones and only
   four overlapped, so the probe reported "only four report types are valid for
   this org" — true of what it asked, and read by everybody as a fact about
   Uber. The twelve it never asked for include all three PAYMENTS_* reports,
   and REPORT_TYPE_PAYMENTS_ORDER is one row per transaction carrying Trip
   UUID, Earnings, Payouts, Cash Collected, Fare Details and Taxes: the
   per-trip fare this product spent a day concluding did not exist.

   Never guess a provider's enum when the provider publishes it.
   https://developer.uber.com/docs/vehicles/references/api/v1/vehicle-suppliers/suppliers/generate-report

   Kept as a fixed list rather than fetched, for the same reason every other
   list here is fixed: nothing the caller sends decides what gets asked. */
const CANDIDATE_REPORTS = [
  /* Already collected. */
  'REPORT_TYPE_TRIP_ACTIVITY',
  'REPORT_TYPE_DRIVER_ACTIVITY',
  /* The INPUTS a tier is computed from — confirmation, cancellation and
     completion rates, ratings over the last 500 trips, earnings and trips per
     hour — per-driver, numeric, and not gated on a driver's personal opt-in. */
  'REPORT_TYPE_DRIVER_QUALITY',
  'REPORT_TYPE_DRIVER_PERFORMANCE',
  /* The money, at three grains. ORDER is the one that matters: one row per
     transaction — trip completion, fare adjustment, tip, settlement — with a
     Trip UUID that joins straight onto trip.external_id. */
  'REPORT_TYPE_PAYMENTS_ORDER',
  'REPORT_TYPE_PAYMENTS_DRIVER',
  'REPORT_TYPE_PAYMENTS_ORGANIZATION',
  /* Unknown to this collector and worth knowing about. */
  'REPORT_TYPE_ORGANIZATION',
  'REPORT_TYPE_DRIVER_STATUS',
  'REPORT_TYPE_VEHICLE_PERFORMANCE',
  'REPORT_TYPE_DRIVER_AUTO_POSITIONING',
  'REPORT_TYPE_BACKFILL_REALTIME_DRIVER_STATUS_CHANGE_WEBHOOK_EVENTS',
  /* Only meaningful if the fleet leases vehicles to its drivers, which this
     one may: asked so the answer is on record either way. */
  'REPORT_TYPE_RENTAL_PAYMENTS_TRANSACTION',
  'REPORT_TYPE_RENTAL_PAYMENTS_CONTRACT',
  'REPORT_TYPE_RENTAL_PAYMENTS_ORGANIZATION',
  'REPORT_TYPE_RENTAL_PAYMENTS_TRANSACTION_STATUS',
];

/* Reduce any JSON to a description of its shape. Values are only echoed for
   fields with few distinct values — a product tier is a dimension worth seeing,
   an address is not. */
function describe(records, { maxValues = 12 } = {}) {
  const rows = Array.isArray(records) ? records : [records];
  const fields = new Map();
  const walk = (obj, prefix = '') => {
    if (obj == null || typeof obj !== 'object') return;
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) { walk(v, path); continue; }
      const f = fields.get(path) || { key: path, present: 0, filled: 0, values: new Set(), type: null };
      f.present++;
      if (v !== null && v !== '' && !(Array.isArray(v) && !v.length)) f.filled++;
      f.type = f.type || (Array.isArray(v) ? 'array' : typeof v);
      if (f.values.size <= maxValues + 1 && !Array.isArray(v)) f.values.add(String(v).slice(0, 48));
      fields.set(path, f);
    }
  };
  rows.slice(0, 200).forEach((r) => walk(r));
  return [...fields.values()].map((f) => ({
    key: f.key, type: f.type,
    fill_pct: f.present ? Math.round((f.filled / f.present) * 100) : 0,
    distinct_seen: f.values.size,
    // A field with a handful of values is a dimension; anything wider is
    // free text or an identifier and its contents are not reported.
    values: f.values.size <= maxValues ? [...f.values] : null,
  })).sort((a, b) => b.fill_pct - a.fill_pct || a.key.localeCompare(b.key));
}


/* Does Uber tell a fleet what tier its drivers are?
   ─────────────────────────────────────────────────────────────────────────
   Uber Pro ranks a driver Blue, Gold, Platinum or Diamond, and nothing in
   this product has ever asked whether that reaches a supplier account. The
   report pipeline does not carry it — REPORT_TYPE_DRIVER_ACTIVITY was probed
   and has exactly six columns, none of them a tier — so if it exists at all
   it is on the GraphQL surface, which we call for exactly one thing.

   Asking is not as simple as guessing a field name, and this endpoint exists
   because there are three ways to ask and they answer differently:

   1. INTROSPECTION. If the server will describe its own schema, that is the
      whole answer in one call and every guess below is unnecessary. Usually
      disabled in production; costs one request to find out.

   2. FIELD PROBING. A GraphQL server answers an unknown field with
      "Cannot query field X on type T" — and very often with
      "Did you mean Y?", which names a REAL field we did not know existed.
      So a wrong guess is not a wasted call: the error is the schema leaking
      one field at a time, and a near-miss is more informative than a hit.

   3. OPERATION PROBING. PERMISSION_DENIED and "Cannot query field" mean
      opposite things at the query root. The first says the operation EXISTS
      and this session may not have it — a credential question, answerable by
      a human with the right login. The second says it does not exist at all,
      and no credential will ever change that. Reporting them as one failure
      would waste somebody's week.

   Every candidate is fixed in this file. Nothing the caller sends becomes
   part of a query, so this cannot be turned into an open GraphQL proxy onto
   the fleet's session. Read-only; writes nothing. */
const TIER_FIELDS = [
  /* The recognition family first, because recognitionRating is the one field
     on this type we KNOW is real — GetDriver returns 4.97 from it — and Uber
     names things by family. A tier living beside a rating would be called
     recognitionSomething long before it would be called proTier.

     recognitionTie is a deliberate near-miss on that known-real prefix. It
     cannot exist, and that is the point: a server that answers it with
     'Did you mean "recognitionRating"?' and NOTHING ELSE has just told us
     there is no other recognition* field on DriverInfo, which is worth more
     than twenty blind guesses. */
  ['driverInfo', 'recognitionTier'], ['driverInfo', 'recognition'],
  ['driverInfo', 'recognitionStatus'], ['driverInfo', 'recognitionLevel'],
  ['driverInfo', 'recognitionTie'],
  /* On the type that already carries completedTripsCount and
     recognitionRating — the likeliest home for a status the same surface
     computes. */
  ['driverInfo', 'proTier'], ['driverInfo', 'tier'], ['driverInfo', 'driverTier'],
  ['driverInfo', 'loyaltyTier'], ['driverInfo', 'rewardsTier'], ['driverInfo', 'uberProTier'],
  ['driverInfo', 'proStatus'], ['driverInfo', 'uberProStatus'], ['driverInfo', 'tierName'],
  ['driverInfo', 'currentTier'], ['driverInfo', 'level'], ['driverInfo', 'driverLevel'],
  ['driverInfo', 'status'], ['driverInfo', 'partnerTier'], ['driverInfo', 'performanceTier'],
  ['driverInfo', 'badge'], ['driverInfo', 'acceptanceRate'], ['driverInfo', 'cancellationRate'],
  ['driverInfo', 'lifetimeTrips'], ['driverInfo', 'rating'],
  /* One level up, on the user rather than the driving record. */
  ['user', 'proTier'], ['user', 'tier'], ['user', 'loyaltyStatus'], ['user', 'driverTier'],
  /* And on the driver itself, beside complianceInfo and associatedVehicles. */
  ['driver', 'proTier'], ['driver', 'tier'], ['driver', 'performanceTier'],
  ['driver', 'driverStatus'], ['driver', 'tierInfo'], ['driver', 'rewards'],
];

/* A name that cannot exist, on each parent and at the query root.
   ─────────────────────────────────────────────────────────────────────────
   The first run of this probe was nearly fooled. Twenty-nine of thirty-one
   candidates came back with an explicit `Cannot query field "proTier" on type
   "DriverInfo"` — the schema naming the type, which is a clean no. Two came
   back with a bare "Invalid GraphQL query" instead, and the naive reading is
   that a field the server declines to name is a field that exists.

   That reading is worth nothing without a control. If a name that certainly
   does not exist ALSO draws the bare error, the bare error is noise and those
   two are no different from the other twenty-nine. If the control is named
   and refused like the rest, then the two the server would not name are
   hiding something, and that is the finding.

   One request per parent, and it settles the whole run. */
const CONTROL_FIELDS = [
  ['driverInfo', 'zzNotARealFieldQx'], ['user', 'zzNotARealFieldQx'], ['driver', 'zzNotARealFieldQx'],
];
const CONTROL_OP = 'zzNotARealOperationQx';

/* And the control in the other direction, which matters more.
   ─────────────────────────────────────────────────────────────────────────
   Every negative result below is worthless if the session is simply not
   working: an expired supplier cookie refuses everything, and a run of thirty
   refusals would read as "Uber does not publish a tier" when it means "we did
   not ask anybody". recognitionRating is known-real on this exact type — it
   is where the roster's 4.97 comes from — so if it does not come back with a
   number, nothing else in the run may be believed. */
const POSITIVE_CONTROL = ['driverInfo', 'recognitionRating'];

/* And one more, for a signature the run leans on and nothing else proves.
   ─────────────────────────────────────────────────────────────────────────
   When a candidate is refused WITHOUT being named, the probe asks again with
   a sub-selection, on the theory that the field exists and is an object we
   asked for as a scalar. That whole branch assumes this server answers a bare
   object with "must have a selection of subfields". If it does not — if it
   folds that into the same generic refusal — the retry proves nothing and
   must be reported as inconclusive rather than as a negative.

   complianceInfo is a known-real object on Driver and is not in the baseline
   selection, so asking for it bare is a clean test of the signature. */
const OBJECT_CONTROL = ['driver', 'complianceInfo'];

/* The control that explains the generic refusal, and on this server it is the
   one that matters most.
   ─────────────────────────────────────────────────────────────────────────
   Measured live: zzNotARealFieldQx on DriverInfo is refused BY NAME —
   'Cannot query field "zzNotARealFieldQx" on type "DriverInfo"' — while
   recognitionTier, recognitionStatus, recognitionLevel and recognitionTie on
   the same type are refused with a bare "Invalid GraphQL query". The naive
   reading is that the four the server would not name are real. But
   recognitionTie is a name this file invented; it cannot exist. So the
   difference is not existence. The likeliest cause is that Apollo attaches a
   "Did you mean recognitionRating?" suggestion to a near miss and Uber's
   gateway scrubs any error carrying one, leaving the generic string behind.

   recognitionRatingg is one letter off a field known to be real, and is
   certainly not a field. If it draws the generic refusal too, then proximity
   and not existence is what produces that error, and no generic refusal in
   this run means anything on its own. */
const NEAR_MISS_CONTROL = ['driverInfo', 'recognitionRatingg'];

/* Whole operations. A tier might not hang off GetDriver at all. */
const TIER_OPS = [
  /* Same family reasoning as the fields, and the same prize: at the query
     root, PERMISSION_DENIED and "Cannot query field" are opposite answers.
     The first says the operation is there and a higher-privilege login would
     reach it — a question a person can act on. The second closes it for ever. */
  'getDriverRecognition', 'getEarnerRecognition',
  'getEarnerProfile', 'getDriverRewards', 'getProTier', 'getDriverTier', 'getRewards',
  'getLoyalty', 'getDriverBadges', 'getEarnerTier', 'getDriverPerformanceTier',
  'getDriverIncentives', 'getPerformanceReport', 'getFleetDrivers',
];

/* ── WRONG, and corrected 2026-09-04. A per-trip amount DOES exist. ───────
   Everything below was run honestly and concluded honestly and the conclusion
   was still wrong, because every check shared one unstated assumption: that
   CANDIDATE_REPORTS named the reports Uber has. It did not. It was sixteen
   invented names, four of which happened to be real, and Uber documents
   REPORT_TYPE_PAYMENTS_ORDER — one row per transaction, carrying Trip UUID,
   Earnings, Payouts, Cash Collected, Fare Details and Taxes. That is the
   per-trip fare, and this file spent thirty requests proving it absent from
   the two surfaces that were asked instead.

   The lesson is not about GraphQL. A probe is only ever evidence about the
   question it asked, and "which report types exist" was answerable by reading
   the provider's published list rather than by guessing at it. The list above
   is Uber's now.

   The GraphQL findings below still hold on their own terms — those operations
   and fields really are absent, and the argument control really does prove the
   generic refusals are not about arguments. They just never were the whole
   surface. Kept for that reason, and because the reasoning is worth not
   repeating.

   ── what the GraphQL surface does NOT have ───────────────────────────────
   Five checks, all run live against production, none of them inference:

     1. The trip export has 15 columns and no fare among them
        (/api/probe/uber/report-columns).
     2. Only four report types are valid for this org — TRIP_ACTIVITY,
        DRIVER_ACTIVITY, DRIVER_QUALITY, DRIVER_PERFORMANCE. Everything that
        sounds like money (PAYMENT_DETAILS, TRIP_DETAILS, EARNINGS, INVOICE)
        answers "invalid report type" (/api/probe/uber/report-types).
     3. getEarnerBreakdownsV2 answers per driver per period: netOutstanding, a
        trip COUNT and a distance. No fare on a ride.
     4. Eleven field spellings on driver / driverInfo / user — trips,
        activities, earnerActivities, tripEarnings, jobs — all NAMED absent,
        with a control that was also named.
     5. Thirteen operation spellings: seven named absent, six refused
        generically. That six looked like operations asked with the wrong
        arguments, and it is not — which the control below settles.

   THE CONTROL THAT CLOSED IT. getEarnerBreakdownsV2 asked with an impossible
   argument answers, in full:

       Unknown argument "zzBogusArgQx" on field "Query.getEarnerBreakdownsV2".
       Field "getEarnerBreakdownsV2" argument "supplierUuid" of type "ID!" is
       required, but it was not provided.

   Argument errors are NAMED on this schema, precisely, including which
   required argument is missing. So a generic refusal cannot mean "right
   operation, wrong arguments": if those six existed, all fifteen shapes below
   would have been told what they got wrong. They were not. The six do not
   exist, and no argument list will make them.

   Keep this round rather than deleting it: it is a true and useful map of what
   the GraphQL surface holds, and re-probing costs thirty requests against a
   live session. Read it as that and not as an answer about Uber, which is the
   mistake it was written to support.

   ── is there a PER-TRIP amount anywhere? ─────────────────────────────────
   The operator is sure the fleet portal shows what each ride paid, and the
   product cannot: Uber's trip export has 15 columns and no fare among them,
   only four report types are valid for this org and none is trip-level, and
   getEarnerBreakdownsV2 answers per driver per WEEK — a net amount, a trip
   count and a distance, never a fare on a ride.

   That is a statement about the two surfaces this collector already uses, not
   about the schema. If the portal renders a per-trip figure then some
   operation serves it, and this gateway names the operations it does not have
   (CONTROL_OP proves that on every run), so the question is answerable by
   asking rather than by arguing from what we happen to call.

   The four verdicts matter here more than anywhere else in this file. "No such
   operation" closes it for good. "Exists — denied to this session" means the
   figure IS served and a higher-privilege login would reach it, which is a
   thing an operator can act on with Uber. Those are opposite answers and the
   difference is worth thirteen requests.

   Spellings from Uber's own families: earner/driver/trip crossed with
   earnings/activities/breakdown, plus the two the driver app is known to use
   for its own trip-by-trip earnings list. */
/* And the same question asked of the driver object, in case the amount hangs
   off a trip the schema already exposes rather than off an operation of its
   own. `status` is the known-real sibling on ComplianceInfo; here the pair
   partner is the driver itself, and zzNotARealFieldQx is the control. */
const TRIP_MONEY_FIELDS = [
  ['driver', 'trips'],
  ['driver', 'activities'],
  ['driver', 'earnerActivities'],
  ['driver', 'tripEarnings'],
  ['driver', 'jobs'],
  ['driverInfo', 'trips'],
  ['driverInfo', 'activities'],
  ['driverInfo', 'tripEarnings'],
  ['user', 'trips'],
  ['user', 'activities'],
  ['driver', 'zzNotARealFieldQx'],
];

const TRIP_MONEY_OPS = [
  'getEarnerActivities', 'getActivities', 'getEarnerTrips', 'getTripEarnings',
  'getEarnerTripEarnings', 'getEarningsBreakdownByTrip', 'getTripEarningsBreakdown',
  'getEarnerActivityFeed', 'getActivityFeed', 'getTripDetails', 'getTripHistory',
  'getEarnerJobs', 'getJobEarnings',
];

/* ── the argument shape those six operations actually take ────────────────
   The operation round found seven of thirteen NAMED absent and six refused
   generically — on a gateway that had just demonstrated it names what it does
   not have. On this schema that is not absence. getActivities, getTripEarnings,
   getEarnerTripEarnings, getEarningsBreakdownByTrip, getTripEarningsBreakdown
   and getActivityFeed are there; the probe asked them with the wrong
   arguments, and Uber scrubs "Unknown argument" into "Invalid GraphQL query"
   the same way it scrubs its Did-you-mean suggestions.

   So the arguments are asked for. The shapes are not guesses from nowhere:
   getEarnerBreakdownsV2 — the operation this collector already calls, in
   src/sources/uber.js — takes (supplierUuid: ID!, timeRange:
   OneOfTimeRange__Input, driverList: [ID!]), and a sibling that itemises the
   same money by trip is far likelier to take that set than a set nobody here
   has seen. The rest are the two other identifiers this schema is known to
   use: the driver uuid the timeline query takes, and a jobuuid, which is what
   GetTimelineInfo calls a trip.

   Each entry is [operation, argument string, variables key]. The variables are
   filled at request time from the org and driver this probe is already
   running against, so nothing here is caller-supplied — the same rule as every
   other list in this file. */
/* The field list this argument round runs with. Same as the tripmoney set —
   the fields are already settled — so the round still carries its control and
   its positive control without spending a second list on them. */
const TRIP_MONEY_ARG_FIELDS = [
  ['driver', 'zzNotARealFieldQx'],
];

const TRIP_MONEY_ARGS = [
  ['getTripEarnings', '(supplierUuid: $supplierUuid, timeRange: $timeRange)', 'supplier_range'],
  ['getEarnerTripEarnings', '(supplierUuid: $supplierUuid, timeRange: $timeRange)', 'supplier_range'],
  ['getEarningsBreakdownByTrip', '(supplierUuid: $supplierUuid, timeRange: $timeRange)', 'supplier_range'],
  ['getTripEarningsBreakdown', '(supplierUuid: $supplierUuid, timeRange: $timeRange)', 'supplier_range'],
  ['getActivities', '(supplierUuid: $supplierUuid, timeRange: $timeRange)', 'supplier_range'],
  ['getActivityFeed', '(supplierUuid: $supplierUuid, timeRange: $timeRange)', 'supplier_range'],
  /* The same six, keyed on one driver rather than the whole supplier. */
  ['getTripEarnings', '(driverUuid: $driverUuid)', 'driver'],
  ['getEarnerTripEarnings', '(earnerUuid: $driverUuid)', 'driver'],
  ['getEarningsBreakdownByTrip', '(driverUuid: $driverUuid)', 'driver'],
  ['getActivities', '(driverUuid: $driverUuid)', 'driver'],
  ['getActivityFeed', '(driverUuid: $driverUuid)', 'driver'],
  /* And on ONE trip, which is the shape that would answer the operator's
     question outright. jobuuid is what GetTimelineInfo calls a trip. */
  ['getTripEarnings', '(jobUuid: $jobUuid)', 'job'],
  ['getEarningsBreakdownByTrip', '(jobUuid: $jobUuid)', 'job'],
  ['getTripEarningsBreakdown', '(tripUuid: $jobUuid)', 'job'],
];

/* ── the contact fields, asked for rather than assumed ────────────────────
   src/sources/uber_profile.js says the portal's own query returns "a picture
   url, a phone number and an email as well", and declines to store them. That
   sentence is a claim about a schema nobody has re-checked, and the operator
   now wants those fields — so before writing any storage for them, ask the
   schema what it actually has and under which spellings.

   Fixed candidates, like every other list in this file: nothing the caller
   sends becomes part of a query, so this cannot become an open GraphQL proxy
   onto the fleet's session. Read-only; writes nothing.

   `user` first, because a phone and an email belong to a person rather than to
   a driving record — and `driver` too, because an address, if it exists, is
   more likely to hang off the driver the org contracted than off the account. */
const CONTACT_FIELDS = [
  ['user', 'phoneNumber'], ['user', 'phone'], ['user', 'mobile'], ['user', 'mobileNumber'],
  ['user', 'mobileCountryIso2'], ['user', 'mobileDigits'],
  ['user', 'email'], ['user', 'emailAddress'],
  ['user', 'firstName'], ['user', 'lastName'], ['user', 'name'],
  ['user', 'pictureUrl'], ['user', 'picture'], ['user', 'photoUrl'], ['user', 'profilePhotoUrl'],
  ['user', 'profilePictureUrl'], ['user', 'avatarUrl'],
  ['user', 'address'], ['user', 'homeAddress'], ['user', 'city'], ['user', 'country'],
  ['driver', 'phoneNumber'], ['driver', 'email'], ['driver', 'address'],
  ['driver', 'pictureUrl'], ['driver', 'profilePhotoUrl'],
  ['driver', 'contactInfo'], ['driver', 'personalInfo'], ['driver', 'documents'],
  ['driverInfo', 'phoneNumber'], ['driverInfo', 'email'],
];

/* ── the sub-fields of the two objects the contact set found ──────────────
   Measured 2026-09-04 against the live schema: user.email and user.pictureUrl
   are scalars and answered outright; user.phone is an object of type
   PhoneNumber and user.name an object of type UserName, both proved by a
   { __typename } retry; and EVERY address spelling — address, homeAddress,
   city, country, on all three parents — is named absent. So there is no
   address on this surface, and the two objects need one more question. */
const CONTACT_SUBFIELDS = [
  ['user', 'phone', ' { countryCode }'], ['user', 'phone', ' { country }'],
  ['user', 'phone', ' { countryIso2 }'], ['user', 'phone', ' { nationalNumber }'],
  ['user', 'phone', ' { number }'], ['user', 'phone', ' { digits }'],
  ['user', 'phone', ' { e164 }'], ['user', 'phone', ' { formatted }'],
  ['user', 'phone', ' { phoneNumber }'], ['user', 'phone', ' { subscriberNumber }'],
  ['user', 'name', ' { firstName }'], ['user', 'name', ' { lastName }'],
  ['user', 'name', ' { fullName }'], ['user', 'name', ' { displayName }'],
  ['user', 'name', ' { given }'], ['user', 'name', ' { family }'],
];

/* ── the number itself ────────────────────────────────────────────────────
   PhoneNumber.countryCode is real and answers "+971" — a dialling code, not a
   number. nationalNumber and countryIso2 came back with the bare "Invalid
   GraphQL query" that this file's NEAR_MISS_CONTROL exists to interpret: on
   this gateway that string is what a near-miss produces, so it is ambiguous
   rather than a no. The way to settle an ambiguous field is to ask for it
   BESIDE a field known to be real — if the pair answers, both exist. */
const CONTACT_PAIRS = [
  ['user', 'phone', ' { countryCode nationalNumber }'],
  ['user', 'phone', ' { countryCode countryIso2 }'],
  ['user', 'phone', ' { countryCode national }'],
  ['user', 'phone', ' { countryCode subscriber }'],
  ['user', 'phone', ' { countryCode value }'],
  ['user', 'phone', ' { countryCode rawNumber }'],
  ['user', 'phone', ' { countryCode numberString }'],
  ['user', 'phone', ' { countryCode phone }'],
  ['user', 'name', ' { firstName lastName fullName }'],
  /* And the whole selection this collector would actually send, so the answer
     is the shape that would ship rather than a field at a time. */
  ['user', 'phone', ' { countryCode nationalNumber countryIso2 }'],
];

/* ── one more round on PhoneNumber, and the proof the method works ────────
   The pair technique settled the interpretation. name { firstName } answers
   "Sabbir Hossain" and name { lastName } answers "Shahalom" — both proven real
   — yet name { firstName lastName fullName } comes back "Invalid GraphQL
   query". Two known-real fields plus one unknown produce the generic refusal,
   so on this gateway the generic refusal IS an absence, scrubbed of its "Did
   you mean" suggestion. Every suggestion in three runs came back stripped,
   which is consistent.

   By that proof nationalNumber and countryIso2 are absent too, and fifteen
   spellings of "the actual digits" have now been refused on PhoneNumber. This
   round is the last of them; if none answers, the type carries a dialling code
   and no subscriber number, and the operator's phone list cannot come from
   this surface. */
const PHONE_LAST = [
  ['user', 'phone', ' { countryCode msisdn }'],
  ['user', 'phone', ' { countryCode localNumber }'],
  ['user', 'phone', ' { countryCode nationalPhoneNumber }'],
  ['user', 'phone', ' { countryCode subscriberNo }'],
  ['user', 'phone', ' { countryCode phoneDigits }'],
  ['user', 'phone', ' { countryCode raw }'],
  ['user', 'phone', ' { countryCode line }'],
  ['user', 'phone', ' { countryCode mobileNumber }'],
  ['user', 'phone', ' { countryCode internationalNumber }'],
  ['user', 'phone', ' { countryCode fullNumber }'],
  /* And the control for THIS round: a name that certainly cannot exist, asked
     the same way. If it draws the same generic refusal as the candidates, the
     round has proved nothing new; if it draws a named absence while a
     candidate draws the generic one, that candidate is interesting. */
  ['user', 'phone', ' { countryCode zzNotARealFieldQx }'],
];

/* ── identity DOCUMENTS, which the contact round never asked about ────────
   The contact round asked for a phone, an email, a picture and an address. It
   never asked whether Uber holds a government identity number, and the fleet's
   own hotel channel DOES — driver_compliance.emirates_id is populated on the
   hotel records and empty everywhere else, so a single identifier that would
   join a person across all four channels may be sitting one field away.

   Asked beside countryCode-style known-real siblings where the parent is an
   object, because on this gateway a bare "Invalid GraphQL query" is an absence
   with its suggestion scrubbed, and a pair with one known-real member is what
   tells the two apart. */
const IDENTITY_FIELDS = [
  ['user', 'emiratesId'], ['user', 'nationalId'], ['user', 'nationalIdNumber'],
  ['user', 'identityNumber'], ['user', 'governmentId'], ['user', 'idNumber'],
  ['user', 'documentNumber'], ['user', 'passportNumber'], ['user', 'nationality'],
  ['user', 'dateOfBirth'], ['user', 'birthDate'],
  ['driver', 'emiratesId'], ['driver', 'nationalId'], ['driver', 'identityDocument'],
  ['driver', 'documentInfo'], ['driver', 'identity'], ['driver', 'kyc'],
  ['driver', 'licenseNumber'], ['driver', 'licence'], ['driver', 'driverLicense'],
  ['driver', 'complianceDocuments'], ['driver', 'backgroundCheck'],
  ['driverInfo', 'licenseNumber'], ['driverInfo', 'nationalId'],
  /* complianceInfo is a type this schema DOES have — GetDriver already selects
     complianceInfo { status } — so a document hanging off it is the likeliest
     home of all. */
  ['driver', 'complianceInfo'],
];

/* ── inside ComplianceInfo, the last place a document could hide ──────────
   Every one of the 25 identity candidates came back named-absent except two,
   and one of those two is real: driver.complianceInfo answers with
   __typename ComplianceInfo. GetDriver already selects complianceInfo
   { status }, so `status` is a known-real sibling — which is exactly what the
   pair technique needs to tell a scrubbed absence from a real field. */
const COMPLIANCE_SUB = [
  ['driver', 'complianceInfo', ' { status documents }'],
  ['driver', 'complianceInfo', ' { status emiratesId }'],
  ['driver', 'complianceInfo', ' { status nationalId }'],
  ['driver', 'complianceInfo', ' { status licenseNumber }'],
  ['driver', 'complianceInfo', ' { status licenseExpiry }'],
  ['driver', 'complianceInfo', ' { status expiresAt }'],
  ['driver', 'complianceInfo', ' { status items }'],
  ['driver', 'complianceInfo', ' { status requirements }'],
  ['driver', 'complianceInfo', ' { status reasons }'],
  ['driver', 'complianceInfo', ' { status __typename }'],
  /* The control for this round: cannot exist, asked the same way. */
  ['driver', 'complianceInfo', ' { status zzNotARealFieldQx }'],
];

/* ── inside complianceInfo.documents ─────────────────────────────────────
   The round above was decisive about ComplianceInfo: its control
   (zzNotARealFieldQx) came back NAMED absent, so this type does not scrub, and
   nine of the ten candidates were named absent for real. One was not.
   `{ status documents }` answered "Invalid GraphQL query" — the generic
   refusal — and on a type that demonstrably names what it does not have, a
   generic refusal is the OTHER signature: a field of object type asked without
   a sub-selection. It is the identical answer `driver.complianceInfo` itself
   gives when asked bare, which the control records, and complianceInfo is
   real.

   So `documents` is asked properly here — with a selection — and the round
   opens with `{ __typename }`, which every object type answers and no scalar
   does. If that answers, `documents` exists and the following candidates are
   asked inside it; if it refuses generically as well, `documents` is a scalar
   or does not exist and nothing below can be read as evidence either way.

   The pair rule still applies: `status` rides along as the known-real sibling,
   and zzNotARealFieldQx is the control for this level. */
const COMPLIANCE_DOCS = [
  ['driver', 'complianceInfo', ' { status documents { __typename } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename zzNotARealFieldQx } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename type } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename name } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename number } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename documentNumber } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename id } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename status } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename expiresAt } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename expiryDate } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename issuedAt } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename country } }'],
  /* The two shapes an Emirates ID could take if it is here at all: a value on
     the document, or a document TYPE the fleet could then read a number off. */
  ['driver', 'complianceInfo', ' { status documents { __typename value } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename documentType } }'],
];

/* ── what KIND of document, and when it expires ──────────────────────────
   The documents round settled the shape and found more than it went looking
   for. driver.complianceInfo.documents is real: a list of DriverDocument, and
   two of its fields answer outright —

     status     ACTIVE / MISSING, per document
     expiresAt  a real timestamp: 2028-02-04T19:59:59Z on this driver

   — while type, name, number, documentNumber, id, issuedAt, country and value
   are all NAMED absent, and the control on DriverDocument is named absent too,
   so that type does not scrub either. Uber is therefore telling us that a
   document exists, whether it is present, and when it runs out. It is not
   telling us the number on it, which is the answer to the Emirates ID
   question and is a No.

   Two candidates came back with the generic refusal rather than a name:
   `documentType` and `expiryDate`. On a type that names its absences that is
   the object-needs-a-selection signature again, the same one that found
   `documents` itself. `documentType` is the field that would say WHICH
   document each of these rows is — and without it the expiry dates are a set
   of dates belonging to nothing nameable, which is not usable on a compliance
   page. So it is asked properly here.

   This matters beyond the identity question. /api/compliance/drivers holds
   289 people, 94 licence dates that are all the identical placeholder
   2026-01-01, and 195 with no date at all — while Uber is answering real
   per-document expiry for the same roster. */
const COMPLIANCE_DOC_TYPE = [
  ['driver', 'complianceInfo', ' { status documents { __typename documentType { __typename } } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename documentType { __typename zzNotARealFieldQx } } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename documentType { __typename name } } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename documentType { __typename id } } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename documentType { __typename type } } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename documentType { __typename key } } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename documentType { __typename label } } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename documentType { __typename displayName } } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename documentType { __typename description } } }'],
  /* And the other generic one, asked the same way. */
  ['driver', 'complianceInfo', ' { status documents { __typename expiryDate { __typename } } }'],
];

/* ── can a DriverDocument be NAMED? ──────────────────────────────────────
   The identity question is settled and this round does not reopen it: on
   DriverDocument, number, documentNumber, value, id, name, type, country and
   issuedAt are all explicitly named absent, and the control is named absent
   too, so that type does not scrub. Uber holds no document NUMBER of any kind,
   Emirates ID included.

   What is still open is worth more than the number was. DriverDocument answers
   `status` (ACTIVE / MISSING) and `expiresAt` (2028-02-04T19:59:59Z on a live
   driver) — real per-document expiry for a roster where our own compliance
   page has 94 licence dates that are all the same never-filled-in placeholder
   and 195 people with no date at all. But a list of expiry dates attached to
   documents nobody can name is not something a compliance page can print: "one
   of this driver's documents expires in six days" is not an instruction.

   `documentType` refuses generically BOTH bare and with a selection, which is
   neither the shape of a scalar (bare would answer) nor of an object (a
   selection would answer) nor of an absent field (it would be named, as its
   siblings are). So it is real and constrained some other way — an argument it
   requires, or a type this role may not read — and no more guessing at its
   shape is worth a round. These are the other spellings a schema uses for
   "which document is this", asked the plain way that has settled every other
   field here. */
const DOC_NAMING = [
  ['driver', 'complianceInfo', ' { status documents { __typename kind } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename category } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename docType } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename title } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename documentName } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename displayName } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename label } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename slug } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename requirementType } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename uuid } }'],
  /* And the two that would make the expiry dates actionable even unnamed: is
     this document the one blocking the driver, and when was it last checked. */
  ['driver', 'complianceInfo', ' { status documents { __typename blocking } }'],
  ['driver', 'complianceInfo', ' { status documents { __typename updatedAt } }'],
  /* The control for this round, on the same type. */
  ['driver', 'complianceInfo', ' { status documents { __typename zzNotARealFieldQx2 } }'],
];

/* GetDriver with one extra field spliced into one of its three selections.
   The rest of the query is the shape already known to work, so a failure is
   about the field and not about the request. */
function driverQueryWith(parent, field) {
  const extra = { driverInfo: '', user: '', driver: '' };
  extra[parent] = field;
  return `query GetDriver($orgUUID: ID!, $driverUUID: ID!) {
    getDriver(orgUUID: $orgUUID, driverUUID: $driverUUID) {
      driver {
        uuid ${extra.driver}
        member { user {
          uuid ${extra.user}
          driverInfo { completedTripsCount ${extra.driverInfo} }
        } }
      }
    }
  }`;
}

export function probeRoutes(app, { wrap }) {
  /* Which report types this org can actually generate. */
  app.get('/api/probe/uber/report-types', wrap(async (req, res) => {
    await loadSettings();
    const org = orgFor(req);
    if (!org?.orgUuid) return noOrg(req, res);
    /* The last three days on the fleet's calendar, not on UTC's.
       ────────────────────────────────────────────────────────────────────
       These defaults were `new Date().toISOString().slice(0, 10)`, which is
       the UTC day, and Dubai is UTC+4 all year: between midnight and 04:00
       local the UTC day is still yesterday. Driven with the clock frozen at
       2026-09-02T21:30:00Z — 01:30 on the 3rd in Dubai — this route printed
       and asked Uber for `window: ["2026-08-30","2026-09-02"]`, a window
       ending the day before the one the operator reading it was standing in.
       Now ["2026-08-31","2026-09-03"]. See test/probe_window_dubai.test.mjs.

       `to` is echoed to the reader in the response below, so the wrong day is
       not merely internal — it is printed as the answer to "which window is
       this?". A ?from/?to from the caller is already a string and is left
       exactly as typed: somebody who names a window is asking for the days
       they typed, not for the fleet's clock. */
    const to = req.query.to || dubaiIso();
    const from = req.query.from || dubaiIso(new Date(Date.now() - 3 * 864e5));
    /* One type, when the caller names it. Without this the ONLY way to ask
       about REPORT_TYPE_PAYMENTS_ORDER is to ask about the eleven types listed
       before it first — which, given the limit below, is the same as not being
       able to ask about it at all. */
    const only = req.query.only ? String(req.query.only).split(',').map((x) => x.trim()) : null;
    const list = only ? CANDIDATE_REPORTS.filter((t) => only.includes(t)) : CANDIDATE_REPORTS;
    if (only && !list.length) {
      return res.status(400).json({ error: 'no such report type in the candidate list',
        asked: only, candidates: CANDIDATE_REPORTS });
    }
    const out = [];
    for (const reportType of list) {
      try {
        const { data } = await http(`${REPORTS}/GenerateReport?localeCode=en-GB`, {
          method: 'POST', timeoutMs: 30000, retries: 0, headers: uberWebHeaders(org),
          body: JSON.stringify({
            orgId: { uuid: { value: org.orgUuid } }, reportType,
            startDate: { value: from }, endDate: { value: to },
            childOrgUuids: [{ uuid: { value: org.orgUuid } }],
          }),
        });
        const ok = data?.status === 'success';
        const detail = ok ? 'accepted'
          : String(JSON.stringify(data?.data?.meta?.details || data?.data || data)).slice(0, 160);
        /* THROTTLED IS NOT INVALID, and this route said it was.
           ────────────────────────────────────────────────────────────────
           Uber allows THREE reports in flight at once and answers the fourth
           with `Code: rate-limited, Message: too many ongoing and in progress
           reports … Limit: 3`. This loop asks for sixteen in a fixed order, so
           the first few are accepted and every one after them is throttled —
           and `valid: ok` booked all of those as FALSE. Measured on production
           2026-09-14 (ecosine, window 2026-09-11..14): the four types at the
           head of CANDIDATE_REPORTS came back `accepted` and the remaining
           twelve came back rate-limited, which is exactly the list order and
           not a fact about Uber.

           This is NOT where the old "only four report types are valid"
           belief came from — that was sixteen INVENTED names, diagnosed and
           fixed at :48 above, and REPORT_TYPE_PAYMENTS_ORDER has been
           collected ever since (src/sources/uber.js:605). Said explicitly
           because the first draft of this comment claimed otherwise, and a
           plausible wrong cause written over a correct one reads just as
           confidently to whoever comes next.

           What IS true is narrower and about this route as it stands: a
           throttled type is UNKNOWN, and booking it as invalid is a reason
           that is not the true one — the one thing this product's own
           principle forbids, in the very route whose job is to find what we
           are NOT collecting. So it answers null and says so, and ?only=
           exists to ask about one type without spending the budget of three
           on the eleven ahead of it. */
        const throttled = /rate-limited|too many ongoing/i.test(detail);
        out.push({ reportType, valid: throttled ? null : ok,
          throttled, detail: throttled ? `not asked — ${detail}` : detail });
      } catch (e) { out.push({ reportType, valid: false, throttled: false, detail: String(e).slice(0, 160) }); }
    }
    const throttled = out.filter((t) => t.throttled).length;
    res.json({
      /* Named, not assumed. This route answered about Ecosine under
         ?fleet=egari for as long as it existed; printing the org it actually
         asked is what makes that impossible to repeat silently. */
      fleet: org.fleet,
      window: [from, to],
      types: out,
      /* Said in the response rather than left for the reader to infer from
         sixteen repeated strings. */
      limit_note: throttled
        ? `${throttled} of ${out.length} were never actually tested: Uber allows three reports `
          + 'in flight at once and refused the rest before looking at the type. They are '
          + 'neither valid nor invalid on this evidence — ask about one directly with '
          + '?only=REPORT_TYPE_… once the in-flight reports have finished.'
        : null,
    });
  }));

  /* The shape of one generated report's CSV header — column names only. */
  app.get('/api/probe/uber/report-columns', wrap(async (req, res) => {
    await loadSettings();
    const org = orgFor(req);
    if (!org?.orgUuid) return noOrg(req, res);
    /* An unrecognised type used to fall through to REPORT_TYPE_TRIP_ACTIVITY,
       which meant a caller asking about a report that does not exist got a
       confident, detailed and completely wrong answer about a different one —
       trip columns presented as the answer to a question about drivers. A
       probe whose failure mode is a plausible wrong answer is worse than no
       probe, so an unknown type is refused by name. */
    if (req.query.type && !CANDIDATE_REPORTS.includes(String(req.query.type))) {
      return res.status(400).json({
        error: `unknown report type ${String(req.query.type).slice(0, 60)}`,
        known: CANDIDATE_REPORTS,
      });
    }
    const reportType = req.query.type ? String(req.query.type) : 'REPORT_TYPE_TRIP_ACTIVITY';
    /* The same UTC-day default as report-types above, and the same fix — but
       here the dates are not only echoed as `window: [from, to]`, they decide
       which rows the report CONTAINS, so a default run started at 01:00 Dubai
       described the columns of a window that stops a day short of today.
       Measured at the same frozen instant: ["2026-08-30","2026-09-02"] before,
       ["2026-08-31","2026-09-03"] after. */
    const to = req.query.to || dubaiIso();
    const from = req.query.from || dubaiIso(new Date(Date.now() - 3 * 864e5));
    const { data: gen } = await http(`${REPORTS}/GenerateReport?localeCode=en-GB`, {
      method: 'POST', timeoutMs: 30000, headers: uberWebHeaders(org),
      body: JSON.stringify({
        orgId: { uuid: { value: org.orgUuid } }, reportType,
        startDate: { value: from }, endDate: { value: to },
        childOrgUuids: [{ uuid: { value: org.orgUuid } }],
      }),
    });
    if (gen?.status !== 'success') {
      return res.json({ fleet: org.fleet, reportType, error: String(JSON.stringify(gen?.data?.meta?.details || gen)).slice(0, 300) });
    }
    const id = gen.data.reportId.uuid.value;
    let url = null;
    for (let i = 0; i < 30 && !url; i++) {
      const { data } = await http(`${REPORTS}/DownloadReport?localeCode=en-GB`, {
        method: 'POST', timeoutMs: 30000, headers: uberWebHeaders(org),
        body: JSON.stringify({ orgId: { uuid: { value: org.orgUuid } }, reportId: { uuid: { value: id } } }),
      });
      url = data?.data?.signedUrl?.value;
      if (!url) await new Promise((r2) => setTimeout(r2, 5000));
    }
    if (!url) {
      /* NOT "not available". Uber generates these asynchronously and a wide
         window over a busy org routinely needs longer than the 150 s this
         loop waits; the same report asked again with a narrower window comes
         back. Saying "unavailable" here would be a reason that is not the
         true one. */
      return res.json({ fleet: org.fleet, reportType, window: [from, to],
        error: 'report did not finish generating within 150s — this is a timeout, '
          + 'not a refusal: ask again, or narrow the window' });
    }
    const { data: csv } = await http(url, { expect: 'text', timeoutMs: 120000 });
    const lines = String(csv).split(/\r?\n/).filter(Boolean);
    const header = (lines[0] || '').split(',').map((h) => h.replace(/^"|"$/g, ''));
    // Cardinality per column, so a low-cardinality column (a dimension) is
    // distinguishable from an identifier without echoing the rows.
    const cells = lines.slice(1, 400).map((l) => l.split(','));

    /* WHAT DOES THIS COLUMN ACTUALLY LOOK LIKE?
       ──────────────────────────────────────────────────────────────────────
       Cardinality alone answers "is this a dimension or an identifier", which
       is what this probe was built for. It does not answer the question that
       comes next, which is how to PARSE the thing — and a date format is the
       one guess in this codebase that fails silently rather than loudly: a
       parser that reads 03/09 as the third of September when the provider
       meant the ninth of March returns a date, not an error, and nothing
       downstream can tell. REPORT_TYPE_DRIVER_STATUS carries a "Last online
       time" with eighteen distinct values across a hundred and fourteen rows,
       which is above the ceiling below and is exactly the column a collector
       has to read.

       So a caller may ask for sample values of ONE named column — and the
       module's own rule still holds: full records never leave here. A column
       is refused if its NAME suggests identity, and refused again if its
       VALUES look like one, which catches a provider that renames a field
       between reports. Both tests, because either alone has a gap: a column
       called "Reference" can hold an email, and a column called "Driver
       email address" might be empty in the sample and pass a value test. */
    const IDENTITY_NAME = /name|email|phone|mobile|uuid|licen[cs]e|emirates|address|passport|iban|account/i;
    const IDENTITY_VALUE = (v) => /@/.test(v)                       // an email
      || /(?:\+|\b00)?\d[\d\s-]{7,}/.test(v)                       // a phone-shaped run of digits
      || /[0-9a-f]{8}-[0-9a-f]{4}-/i.test(v)                        // a uuid
      || /^[0-9a-f]{24}$/i.test(v);                                 // a mongo object id
    let sample = null;
    if (req.query.samples) {
      const want = String(req.query.samples);
      const i = header.findIndex((h) => h.toLowerCase() === want.toLowerCase());
      if (i < 0) {
        sample = { column: want, refused: 'no column of that name in this report' };
      } else if (IDENTITY_NAME.test(header[i])) {
        sample = { column: header[i], refused: 'the column name identifies a person' };
      } else {
        const vals = [...new Set(cells.map((c) => (c[i] || '').replace(/^"|"$/g, '')).filter(Boolean))];
        const unsafe = vals.filter(IDENTITY_VALUE);
        sample = unsafe.length
          ? { column: header[i], refused: `${unsafe.length} of ${vals.length} values are identity-shaped` }
          : { column: header[i], distinct: vals.length, sample: vals.slice(0, 8) };
      }
    }

    /* WHAT SHAPE IS THIS COLUMN, WITHOUT ECHOING A SINGLE VALUE OF IT.
       ────────────────────────────────────────────────────────────────────
       THE DEFECT THIS CLOSES, MET ON 2026-09-17. REPORT_TYPE_PAYMENTS_ORDER
       carries a column called "vs reporting" with one distinct value per row,
       and whether it is a TIMESTAMP or a UUID decides whether a year of payout
       history is one report or fifty-six: if the payout rows can be dated, a
       single wide report carries every wire; if they cannot, each week needs
       its own window. `samples` above cannot answer it — an ISO timestamp is a
       run of digits, dashes and spaces, so IDENTITY_VALUE's phone-shaped arm
       refuses it, correctly and unhelpfully.

       So this reports the SHAPE: how many values fall into each class, and —
       only where the column is predominantly date-like — the earliest and
       latest DATE PART. A date range is a statement about the report's window,
       which the caller supplied, and not about any person in it. Nothing else
       leaves: no value, no fragment, no count small enough to single a row out
       by. The module's rule that full records never leave here is unchanged. */
    let shape = null;
    if (req.query.shape) {
      const want = String(req.query.shape);
      const i = header.findIndex((h) => h.toLowerCase() === want.toLowerCase());
      if (i < 0) {
        shape = { column: want, refused: 'no column of that name in this report' };
      } else {
        const vals = cells.map((c) => (c[i] || '').replace(/^"|"$/g, '')).filter(Boolean);
        const classOf = (v) => (
          /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2})?/.test(v) ? 'date_like'
            : /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i.test(v) ? 'uuid_like'
              : /^\d{10,13}$/.test(v) ? 'epoch_like'
                : /^-?[\d,]*\.?\d+$/.test(v) ? 'numeric'
                  : 'other');
        const counts = {};
        for (const v of vals) { const k = classOf(v); counts[k] = (counts[k] || 0) + 1; }
        const dates = vals.filter((v) => classOf(v) === 'date_like').map((v) => v.slice(0, 10));
        shape = {
          column: header[i],
          values_seen: vals.length,
          classes: counts,
          ...(dates.length
            ? { date_range: [dates.slice().sort()[0], dates.slice().sort().pop()] }
            : {}),
          means: 'Counts per shape, and for a date-like column the earliest and latest DATE '
            + 'only. No value of this column is returned: the question is what KIND of thing '
            + 'it holds, and that is answerable without echoing one.',
        };
      }
    }

    res.json({
      fleet: org.fleet,
      reportType, window: [from, to], rows_sampled: cells.length,
      ...(sample ? { sample } : {}),
      ...(shape ? { shape } : {}),
      columns: header.map((h, i) => {
        const vals = new Set(cells.map((c) => (c[i] || '').replace(/^"|"$/g, '')).filter(Boolean));
        return { column: h, distinct_seen: vals.size, values: vals.size <= 12 ? [...vals] : null };
      }),
    });
  }));

  /* Does Uber report a driver rating? It does, and nothing here asked.
     ──────────────────────────────────────────────────────────────────────
     The roster page has carried a Rating column of dashes for every driver
     since it was built, under a sentence saying nothing reaching this fleet
     reports one. That sentence was written from the surfaces the collector
     happens to call: the roster endpoint returns onboarding status and a
     vehicle, and the earnings breakdown returns trips, distance and money.

     The supplier portal has a third surface neither of those is on. GetDriver
     returns driver.member.user.driverInfo.recognitionRating alongside
     completedTripsCount and isBanned — one driver per call, by uuid. It was
     captured from the portal with a working session months ago and sat
     unread in the reconnaissance folder.

     Probed rather than asserted, because "the capture shows a field" and "the
     field has a value for our drivers" are different claims and only the
     second is worth changing a page for. `driver` takes a uuid so a caller
     can check a specific person; without one it asks about the first driver
     the roster knows, which is enough to answer whether the surface works. */
  app.get('/api/probe/uber/driver', wrap(async (req, res) => {
    await loadSettings();
    const org = orgFor(req);
    if (!org?.orgUuid) return noOrg(req, res);
    let uuid = String(req.query.uuid || '').trim();
    if (!uuid) {
      const { rows } = await pool.query(
        /* Scoped to the org we are about to ask AS. Unscoped, this took the
           newest roster row of either fleet and asked Ecosine about it — and
           an Egari driver asked of Ecosine returns INTERNAL_SERVER_ERROR with
           an empty message, which reads exactly like a dead cookie. A probe
           whose default arguments manufacture a scary error about a healthy
           credential is worse than one that declines to guess. */
        `SELECT driver_ext_id FROM driver_platform_state
          WHERE platform = 'uber' AND fleet_id = $1
            AND coalesce(btrim(driver_ext_id), '') <> ''
          ORDER BY observed_at DESC NULLS LAST LIMIT 1`, [org.fleet]);
      uuid = rows[0]?.driver_ext_id || '';
    }
    if (!uuid) return res.json({ error: 'no uber driver uuid to ask about' });

    const query = `query GetDriver($orgUUID: ID!, $driverUUID: ID!) {
      getDriver(orgUUID: $orgUUID, driverUUID: $driverUUID) {
        orgUUID
        driver {
          uuid
          member { user {
            uuid
            driverInfo { completedTripsCount recognitionRating }
            isBanned
          } }
          associatedVehicles { uuid licensePlate make model year }
          complianceInfo { status }
        }
      }
    }`;
    const { data } = await http(`${UBER_WEB_HOST}/graphql`, {
      method: 'POST', timeoutMs: 30000, headers: uberWebHeaders(org),
      body: JSON.stringify({ operationName: 'GetDriver',
        variables: { orgUUID: org.orgUuid, driverUUID: uuid }, query }),
    });
    /* JSON, not String(). A GraphQL error is an object and half of them carry
       no `message` — String() on one yields "[object Object]", which is a
       diagnostic that diagnoses nothing. The same slip is why the analyst's
       charging-site rule shipped naming no place. */
    const say = (e) => (typeof e === 'string' ? e
      : (e?.message || JSON.stringify(e))).slice(0, 400);
    if (data?.errors?.length) {
      return res.json({ error: say(data.errors[0]), errors: data.errors.length });
    }
    const d = data?.data?.getDriver?.driver;
    if (!d) {
      return res.json({ error: 'no driver in the response',
        keys: Object.keys(data || {}),
        data_keys: Object.keys(data?.data || {}),
        body: JSON.stringify(data).slice(0, 600) });
    }
    const info = d.member?.user?.driverInfo || {};
    /* Shape and the rating itself. A rating is a number about a person, not
       personal data in the sense this module guards against — and the whole
       question is whether it has a value, which a shape summary cannot say. */
    res.json({
      fleet: org.fleet, driver_uuid_asked: uuid,
      recognitionRating: info.recognitionRating ?? null,
      completedTripsCount: info.completedTripsCount ?? null,
      isBanned: d.member?.user?.isBanned ?? null,
      compliance_status: d.complianceInfo?.status ?? null,
      vehicles: (d.associatedVehicles || []).length,
      /* So a reader can see what else this surface carries without another
         round trip. */
      fields_present: {
        driverInfo: Object.keys(info),
        driver: Object.keys(d),
        vehicle: Object.keys((d.associatedVehicles || [])[0] || {}),
      },
    });
  }));

  /* Shape of the OAuth REST surfaces the trip report does not cover. */
  const REST = {
    /* Which organisations this credential can actually reach, and what Uber
       calls each of them.
       ─────────────────────────────────────────────────────────────────────
       Every other surface here needs an org_id and answers 403 "bad key" for a
       wrong one, which is a question you cannot answer with the thing you are
       trying to find. This one takes no org at all — the OAuth scope list
       already asks for vehicle_suppliers.organizations.read — so it is the one
       endpoint that can say what the right value IS.
       
       Egari's REST org id has been refused on every call for as long as there
       are logs, while its GraphQL surface works: the two want different
       identifiers, and the uuid that satisfies GraphQL is not what REST calls
       an org. Confirmed by setting it and watching the 403 persist. An org
       list has two rows, so describe() reports the ids rather than suppressing
       them as free text, which is exactly what makes this answerable. */
    /* `orgs`, not `organizations` — five other spellings answer 404. Measured
       2026-08-26. This is the only surface here that takes no org_id, so it is
       the only one that can say what a valid org_id IS, and it answers with
       exactly the string UBER_ORG_ENCRYPTED wants. */
    orgs: () => 'https://api.uber.com/v1/vehicle-suppliers/orgs',
    'driver-actions': (org) => `https://api.uber.com/v1/vehicle-suppliers/drivers/actions?org_id=${encodeURIComponent(org)}`,
    /* POST, not this URL as a GET — the loop below sends it through
       probeTransactions (src/sources/uber_transactions.js). A GET draws `404
       page not found`, which this route reported as the surface serving
       nothing (docs/COVERAGE.md "Uber's live per-trip feed WORKS"). */
    transactions: (org) => txnUrl(org),
    'earner-payments': (org) => `https://api.uber.com/v1/vehicle-suppliers/earners/payments?org_id=${encodeURIComponent(org)}&limit=50`,
    vehicles: (org) => `https://api.uber.com/v1/vehicle-suppliers/vehicles?org_id=${encodeURIComponent(org)}&limit=50`,
    drivers: (org) => `https://api.uber.com/v1/vehicle-suppliers/drivers?org_id=${encodeURIComponent(org)}&limit=50`,
  };

  app.get('/api/probe/uber/rest', wrap(async (req, res) => {
    await loadSettings();
    const only = req.query.endpoint;
    const names = only && REST[only] ? [only] : Object.keys(REST);
    const token = await uberOAuthToken();
    const out = [];
    for (const name of names) {
      try {
        const { data, status } = name === 'transactions'
          ? await probeTransactions({ org: config.uber.org, token })
          : await http(REST[name](config.uber.org), {
            timeoutMs: 30000, retries: 0, headers: { authorization: `Bearer ${token}` },
          });
        // Find the first array of objects in the response — providers wrap
        // their lists under varying keys.
        const arr = Array.isArray(data) ? data
          : Object.values(data || {}).find((v) => Array.isArray(v) && v.length && typeof v[0] === 'object');
        out.push({ endpoint: name, status: status || 200,
          count: Array.isArray(arr) ? arr.length : 0,
          top_level_keys: data && typeof data === 'object' ? Object.keys(data).slice(0, 20) : [],
          fields: arr ? describe(arr) : describe(data || {}) });
      } catch (e) {
        out.push({ endpoint: name, error: String(e).slice(0, 220) });
      }
    }
    res.json({ endpoints: out });
  }));

  /* ── is a gap in our history recoverable, or is it gone? ──────────────────
     Uber earnings are absent for every month before about March 2026 — 20,016
     bookings in September 2025 with no payout row against any of them. The
     backfill DID ask for those windows: 65 chunks, none failed. They came back
     empty.

     That leaves two possibilities with opposite consequences. Either the
     provider no longer serves data that old, in which case the half-year is
     gone and the product must say so instead of showing a blank; or we asked
     wrongly, in which case re-collecting recovers it. Guessing between them
     decides whether to spend a day on a backfill or on an explanation, and the
     only honest way to settle it is to ask the provider for a window we know
     we are missing and see what comes back.

     Read-only, on the same allowlisted surface the daily probe already calls —
     only the window is a parameter, and it is parsed as a date rather than
     passed through. Counts and field names only; no records leave here. */
  app.get('/api/probe/uber/window', wrap(async (req, res) => {
    await loadSettings();
    const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
    if (!isDay(req.query.from) || !isDay(req.query.to)) {
      return res.status(400).json({ error: 'from and to are required, as YYYY-MM-DD' });
    }
    const from = new Date(`${req.query.from}T00:00:00Z`).getTime();
    const to = new Date(`${req.query.to}T23:59:59Z`).getTime();
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
      return res.status(400).json({ error: 'window is not a range' });
    }
    const org = config.uber.org;
    if (!org) return res.status(400).json({ error: 'no Uber org configured' });

    /* Both money surfaces, because they fail differently: earner-payments is
       what driver_performance is built from, transactions is the ledger beside
       it, and a window that one serves and the other does not is itself the
       answer to a different question. */
    const windowed = {
      'earner-payments': `https://api.uber.com/v1/vehicle-suppliers/earners/payments?${qs({
        org_id: org, start_time: from, end_time: to, page_size: 50 })}`,
    };
    /* The surface that actually feeds driver_performance. The two REST
       endpoints below are the ones the daily probe already watches, and it
       turns out neither is the source: earner-payments returns an empty list
       even for a month we hold AED 140,379 of earnings for, and transactions
       404s outright. Probing only those would have said "the provider serves
       nothing" about a window that is demonstrably served.
       (2026-11-12: the transactions 404 was OUR verb — it is a POST, asked
       below the way it answers. It serves 15-minute windows from the last
       24 hours, so it still cannot answer for a past day; it is not the source
       of driver_performance either.) */
    /* `to` is inclusive to whoever typed it and exclusive to Uber, so the day
       asked about has to be pushed past. Without this a probe for a single day
       asks for a zero-length range and reports "the provider serves nothing"
       about a day it serves — the same off-by-one that was quietly costing the
       collector one day in seven. */
    const until = new Date(to); until.setUTCDate(until.getUTCDate() + 1);
    const graph = await probeEarnerWindow(new Date(from), until)
      .catch((e) => ({ err: String(e).slice(0, 200) }));

    const token = await uberOAuthToken();
    const out = [];
    for (const [name, url] of Object.entries(windowed)) {
      try {
        const { data, status } = await http(url, {
          timeoutMs: 45000, retries: 0, headers: { authorization: `Bearer ${token}` } });
        const arr = Array.isArray(data) ? data
          : Object.values(data || {}).find((v) => Array.isArray(v) && v.length && typeof v[0] === 'object');
        out.push({ surface: name, status: status || 200,
          count: Array.isArray(arr) ? arr.length : 0,
          /* An empty list and a refusal look identical in a row count, and they
             mean opposite things: one says the data is gone, the other says we
             asked wrongly. */
          top_level_keys: data && typeof data === 'object' ? Object.keys(data).slice(0, 20) : [],
          message: data?.message || data?.error || null,
          fields: arr ? describe(arr) : [] });
      } catch (e) { out.push({ surface: name, error: String(e).slice(0, 220) }); }
    }
    /* THE LIVE TRANSACTIONS FEED, which cannot answer for most windows a
       person types here. It serves ranges of at most 15 minutes from the last
       24 hours, ending at least five minutes ago, and is asked with POST. This
       asked it with GET over whole days and recorded the 404 as the surface
       serving nothing. Now: the newest legal quarter hour inside the window,
       asked the way the collector asks (src/sources/uber_transactions.js) —
       or, when the window has none, no request at all and the reason why,
       which is a fact about the feed and not about the provider's data. */
    try {
      const t = await probeTransactions({ org, token, from: new Date(from), to: new Date(to) });
      if (!t.window) {
        out.push({ surface: 'transactions', status: null, count: 0, asked: false,
          message: 'not asked — Uber serves this feed only in windows of at most 15 minutes '
            + 'inside the last 24 hours, and this window holds none', fields: [] });
      } else {
        const arr = Array.isArray(t.data?.transactions) ? t.data.transactions : null;
        out.push({ surface: 'transactions', status: t.status || 200, window: t.window,
          count: arr ? arr.length : 0,
          top_level_keys: t.data && typeof t.data === 'object' ? Object.keys(t.data).slice(0, 20) : [],
          message: t.data?.message || t.data?.error || null,
          fields: arr && arr.length ? describe(arr) : [] });
      }
    } catch (e) { out.push({ surface: 'transactions', error: String(e).slice(0, 220) }); }
    res.json({
      window: [req.query.from, req.query.to],
      // The one that answers the question; the REST pair is context.
      earner_breakdowns: graph,
      surfaces: out,
    });
  }));
  /* THE RAW TIMELINE, FOR ONE DRIVER ON ONE DAY.
     ─────────────────────────────────────────────────────────────────────────
     Every page that says when somebody was online derives it from spans, and a
     span is an inference: ONLINE at one instant, closed by whatever event comes
     next. When a page and the data disagree — Bashir Ahmad Amin on 2026-09-10
     drove three Uber jobs from 08:35 to 11:03 while the day page drew him
     online for 84 minutes ending at 09:59 — the argument cannot be settled from
     the spans, because the spans are the thing in question.

     So this returns the EVENTS, unaggregated and in order, with the trips
     beside them on the same clock. Read-only, one driver, one day. It exists
     because "what did Uber actually send" is a question this codebase has had
     to answer three times from inference and could not answer from a query. */
  app.get('/api/probe/uber/timeline', wrap(async (req, res) => {
    await loadSettings();
    const id = String(req.query.id || '');
    const day = String(req.query.day || '');
    if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      return res.status(400).json({ error: 'id and day (YYYY-MM-DD) are required' });
    }
    /* A day either side, because a span is opened by one event and closed by
       the next: the ONLINE that explains this morning may have been sent last
       night, and the event that closes tonight arrives tomorrow. */
    const evs = await pool.query(
      `SELECT to_char(at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI:SS') AS at_dubai,
              kind, status, state, offline_reason, job_ext_id,
              lat, lon,
              extract(epoch FROM (at AT TIME ZONE 'Asia/Dubai' - $2::timestamp))/60 AS minute
         FROM driver_timeline_event
        WHERE driver_ext_id = $1
          AND at >= (($2::date - 1)::timestamp AT TIME ZONE 'Asia/Dubai')
          AND at <  (($2::date + 2)::timestamp AT TIME ZONE 'Asia/Dubai')
        ORDER BY at`, [id, day]);
    const trips = await pool.query(
      `SELECT to_char(requested_at AT TIME ZONE 'Asia/Dubai', 'HH24:MI:SS') AS started,
              to_char(ended_at AT TIME ZONE 'Asia/Dubai', 'HH24:MI:SS') AS ended,
              status, product, external_id
         FROM trip
        WHERE driver_ext_id = $1 AND platform = 'uber'
          AND (requested_at AT TIME ZONE 'Asia/Dubai')::date = $2::date
        ORDER BY requested_at`, [id, day]);
    const counts = await pool.query(
      `SELECT kind, status, state, count(*)::int AS n
         FROM driver_timeline_event
        WHERE driver_ext_id = $1
          AND at >= (($2::date - 1)::timestamp AT TIME ZONE 'Asia/Dubai')
          AND at <  (($2::date + 2)::timestamp AT TIME ZONE 'Asia/Dubai')
        GROUP BY 1,2,3 ORDER BY 4 DESC`, [id, day]);
    /* What the WHOLE table holds, not just this driver: whether a status value
       exists at all is a fact about the feed, and a driver who never produced
       one says nothing about whether anybody does. */
    const vocab = await pool.query(
      `SELECT kind, status, state, count(*)::int AS n
         FROM driver_timeline_event
        WHERE at > now() - interval '30 days'
        GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 40`);
    /* HOW MANY DRIVERS THIS COSTS, FLEET-WIDE, RIGHT NOW.
       ─────────────────────────────────────────────────────────────────────
       Four of the five places this product builds an online span drop the
       LAST one — `WHERE next_at IS NOT NULL` — so a driver whose most recent
       status event is ONLINE contributes nothing from that instant onward.
       Uber stops sending ONLINE heartbeats while a driver is on a job, so the
       last event before a trip is exactly the one that dangles. This counts
       who is in that state and how much time is being dropped. */
    const dangling = await pool.query(
      `WITH last AS (
         SELECT DISTINCT ON (driver_ext_id) driver_ext_id, at, status
           FROM driver_timeline_event
          WHERE kind = 'status' AND status <> ''
            AND at > now() - interval '7 days'
          ORDER BY driver_ext_id, at DESC)
       SELECT count(*) FILTER (WHERE status = 'ONLINE')::int AS drivers_left_online,
              count(*)::int AS drivers_with_any_event,
              round(sum(extract(epoch FROM (now() - at))/60)
                    FILTER (WHERE status = 'ONLINE'
                        AND at > (now() AT TIME ZONE 'Asia/Dubai')::date
                                 AT TIME ZONE 'Asia/Dubai'))::int AS minutes_dropped_today,
              count(*) FILTER (WHERE status = 'ONLINE'
                           AND at > (now() AT TIME ZONE 'Asia/Dubai')::date
                                    AT TIME ZONE 'Asia/Dubai')::int AS dangling_today
         FROM last`);
    res.json({ id, day,
      events: evs.rows, trips: trips.rows,
      this_driver_this_day: counts.rows,
      every_value_the_feed_has_sent_in_30_days: vocab.rows,
      dangling_online: dangling.rows[0] });
  }));

  /* THE REALTIME TRANSACTION FEED, ASKED WITH THE VERB IT DOCUMENTS.
     ─────────────────────────────────────────────────────────────────────────
     docs/fleet-tracking-api-reference.md:200 documents this surface as
     `POST /v1/vehicle-suppliers/transactions?org_id=…`, a live per-trip feed
     over a window of at most fifteen minutes, carrying transactionUuid,
     tripUuid, processedAt and an earnings breakdown. All three probes in this
     codebase issue it as a GET (src/probe.js:309, api/probe.js:920 and :990),
     collect the 404 that a POST-only route returns to a GET, and record the
     conclusion "the provider serves nothing here". That conclusion is about
     our verb, not about Uber.

     It matters because of what the money chart does without it. Uber files
     this fleet WEEKLY, src/rollup.js spreads `net / days` across the period's
     days, and a week still in progress therefore divides a partial amount
     across seven days — three of which have not happened. Measured 2026-09-10:
     the closed week 31 Aug–6 Sept shows AED 25,768.69/day and the open week
     7–13 Sept shows AED 4,444.39/day, while the fleet's bookings over those
     days were 675/787/763 against 665–820. The work did not fall by 83%; only
     the reporting had not arrived. A per-trip feed is the only thing that can
     answer "what did we earn TODAY" without dividing a week by seven.

     So this probe exists to settle one question empirically rather than by
     reading: does the surface answer at all, and in what shape. It tries the
     documented verb against several plausible parameter placements, because
     Uber's supplier APIs are inconsistent about query-vs-body and snake-vs-
     camel case across endpoints, and a 400 naming the field it wanted is worth
     more than any amount of guessing. The GET is kept as a CONTROL: if it 404s
     while a POST does not, that is the finding stated in one row.

     Read-only despite the verb — it is a query endpoint. It sends no state and
     changes nothing at the provider. */
  /* WHERE THIS SERVER STANDS, AS FAR AS TESLA IS CONCERNED.
     ────────────────────────────────────────────────────────────────────────
     A code exchange from production comes back as HTTP 403 with an Akamai
     "Access Denied" page, while the identical request from another network
     reaches OAuth and gets an ordinary JSON refusal. That is the CALLER being
     refused rather than the credential, and it raises the only question that
     decides whether any of this is possible from here: how deep does the
     refusal go?

       - If only the AUTH host is refused, a token minted elsewhere still
         cannot be refreshed from here — refresh_token goes to the same host —
         so the integration would need its tokens kept alive off this server.
       - If the DATA host is reachable, that workaround at least has somewhere
         to send the token it keeps alive.
       - If both are refused, no arrangement of tokens helps and the answer is
         a different egress address.

     So this asks all three, from production, and reports the address the
     outside world sees us at — which is the thing a Tesla support ticket has
     to name and the thing this diagnosis has so far only inferred.

     NO CREDENTIAL IS SENT. The auth probe deliberately posts an invalid grant
     and the data probe sends no token at all: a reachable host answers both
     with a JSON refusal, and a blocked one answers with HTML. Telling those
     two apart is the whole measurement, and it needs no secret to make. */
  /* COMPLETED TRIPS THAT WENT NOWHERE, and how much money is on them.
     ────────────────────────────────────────────────────────────────────────
     Found on one driver on 2026-09-10: six Yango orders inside eight minutes,
     each `status: complete`, each `mileage: "0.0000"`, each 6–12 AED in CASH,
     and each lasting ten seconds between driving_at and ended_at. The raw
     order for one of them:

         created_at  08:54:08
         driving_at  08:54:11
         ended_at    08:54:21     ten seconds
         mileage     "0.0000"
         price       "12.0000"
         status      "complete"

     That is not a taxi ride, and six of them in a row is not an accident of
     one order. It reached nobody because the product had no reason to look:
     analytics discards a trip whose end precedes its request as "a clock
     artefact" (api/analytics_routes.js TRIP_SECONDS), and until the mapping
     fix in src/sources/yango.js every Yango trip looked like exactly that, so
     the whole shape was inside the discard.

     This counts them so the decision about what to build is taken against a
     number. Six on one driver is a note; six thousand across the fleet is a
     page, and it is not obvious in advance which one this is. */
  app.get('/api/probe/zero-distance', wrap(async (req, res) => {
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 30));
    const { rows } = await pool.query(
      `SELECT platform,
              count(*)::int AS trips,
              /* BOTH READINGS, because this probe genuinely wants the account
                 one and a diagnostic that says drivers where it means accounts
                 is how the whole defect class started.
                 ──────────────────────────────────────────────────────────
                 This counts RECORDS with a zero distance and a price — the
                 question is "how many accounts are filing these", because a
                 malformed export is a property of an account's feed, not of a
                 human. So accounts stays raw and keeps the meaning.

                 A people count is added beside it because trip carries the generated
                 person_key (sql/schema_v53.sql) and the fold is therefore free
                 here, and because the two together answer the question the
                 probe exists for: six of these on one account is a note, six
                 thousand across forty PEOPLE is a page. drivers is kept as an
                 alias of accounts only so an existing caller does not break. */
              count(DISTINCT driver_ext_id)::int AS accounts,
              count(DISTINCT driver_ext_id)::int AS drivers,
              count(DISTINCT coalesce(nullif(person_key, ''), driver_ext_id))::int AS people,
              round(sum(coalesce(price, 0))::numeric, 2) AS money,
              count(*) FILTER (WHERE payment_type = 'cash')::int AS cash_trips,
              /* Under a minute between the two stamps we hold. A real fare
                 takes longer than a lift doors-closed-to-open. */
              count(*) FILTER (WHERE ended_at IS NOT NULL AND requested_at IS NOT NULL
                AND ended_at > requested_at
                AND ended_at < requested_at + interval '60 seconds')::int AS under_a_minute
         FROM trip
        WHERE requested_at >= now() - ($1 || ' days')::interval
          AND status IN ('complete', 'completed')
          AND coalesce(distance_km, 0) = 0
          AND coalesce(price, 0) > 0
        GROUP BY platform
        ORDER BY trips DESC`, [String(days)]);
    const { rows: worst } = await pool.query(
      `SELECT driver_name, driver_ext_id, platform,
              count(*)::int AS trips,
              round(sum(coalesce(price, 0))::numeric, 2) AS money
         FROM trip
        WHERE requested_at >= now() - ($1 || ' days')::interval
          AND status IN ('complete', 'completed')
          AND coalesce(distance_km, 0) = 0
          AND coalesce(price, 0) > 0
        GROUP BY 1, 2, 3
        ORDER BY trips DESC
        LIMIT 15`, [String(days)]);
    res.json({ days, by_platform: rows, worst_drivers: worst,
      what_this_is: 'Bookings marked completed that carry a fare and zero distance. A trip that '
        + 'went nowhere and still charged is either a provider that does not report distance, or '
        + 'a booking that did not happen. The two need telling apart before either is acted on.' });
  }));

  app.get('/api/probe/tesla/egress', wrap(async (_req, res) => {
    const { http } = await import('../src/http.js');
    const shape = (r) => {
      const body = typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? null);
      const html = /<html|access denied/i.test(body);
      return { status: r.status, blocked_at_edge: html,
        /* The reference, decoded, because it is what a ticket is answered
           against — see src/auth/tesla.js for what the escaped version cost. */
        reference: html
          ? (body.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
            .match(/Reference[^#0-9]*(#?[0-9a-f.]{8,})/i) || [])[1] || null
          : null,
        answered: body.slice(0, 200) };
    };
    const out = {};
    /* The address, first, so it is reported even if Tesla refuses everything.
       Two independent services, because one of them being down would look
       exactly like not having an answer. */
    for (const [name, url] of [['ipify', 'https://api.ipify.org?format=json'],
      ['aws', 'https://checkip.amazonaws.com']]) {
      try {
        const r = await http(url, { timeoutMs: 8000, retries: 0, expect: 'text' });
        out[`egress_${name}`] = String(typeof r.data === 'string' ? r.data : (r.data?.ip ?? ''))
          .trim().slice(0, 64) || null;
      } catch (e) { out[`egress_${name}`] = `unreachable: ${String(e.message || e).slice(0, 80)}`; }
    }
    try {
      out.auth_host = shape(await http('https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token', {
        method: 'POST', timeoutMs: 20000, retries: 0,
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=invalid_probe' }));
    } catch (e) { out.auth_host = { error: String(e.message || e).slice(0, 200) }; }
    try {
      out.data_host = shape(await http(
        'https://fleet-api.prd.eu.vn.cloud.tesla.com/api/1/vehicles',
        { timeoutMs: 20000, retries: 0 }));
    } catch (e) { out.data_host = { error: String(e.message || e).slice(0, 200) }; }

    /* WHICH VARIABLE IS ACTUALLY BEING JUDGED — the address, or how the
       request looks?
       ──────────────────────────────────────────────────────────────────────
       The working comparison was made from a different network AND a
       different client, so it changed two things at once and proved neither.
       Akamai scores both, and only one of them is fixable in code: if some
       shape of request gets through from THIS address, the fix is a header
       set; if none does, the address is the rule and only Tesla can move it.

       So the same request is sent several ways from the same place, and the
       answer is read off which — if any — reaches OAuth. A JSON refusal means
       it got through; an HTML page means it did not. */
    out.variants = [];
    const VARIANTS = [
      { name: 'ours', headers: {} },
      /* No user-agent at all. Some rules key on absence, some on the value. */
      { name: 'no-user-agent', headers: { 'user-agent': '' } },
      /* What curl sends, which is what reached OAuth from another network. */
      { name: 'curl-like', headers: { 'user-agent': 'curl/8.5.0', accept: '*/*' } },
      /* A full browser header set. If the rule is a bot-detection score rather
         than an address, this is the shape most likely to clear it. */
      { name: 'browser-like',
        headers: {
          'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 '
            + '(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          accept: 'application/json, text/plain, */*',
          'accept-language': 'en-US,en;q=0.9',
          origin: 'https://fleet-dashboard-wpeqb.ondigitalocean.app',
          referer: 'https://fleet-dashboard-wpeqb.ondigitalocean.app/',
          'sec-ch-ua': '"Chromium";v="128", "Not;A=Brand";v="24"',
          'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"macOS"',
        } },
    ];
    for (const v of VARIANTS) {
      try {
        const r = await http('https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token', {
          method: 'POST', timeoutMs: 20000, retries: 0,
          headers: { 'content-type': 'application/x-www-form-urlencoded', ...v.headers },
          body: 'grant_type=invalid_probe' });
        const sh = shape(r);
        out.variants.push({ variant: v.name, status: sh.status,
          reached_oauth: !sh.blocked_at_edge, answered: sh.answered.slice(0, 90) });
      } catch (e) {
        out.variants.push({ variant: v.name, error: String(e.message || e).slice(0, 120) });
      }
    }
    const through = out.variants.filter((v) => v.reached_oauth).map((v) => v.variant);
    out.variant_reading = through.length
      ? `FIXABLE IN CODE: ${through.join(', ')} reached OAuth from this address, so the rule is `
        + 'about how the request looks rather than where it comes from.'
      : 'Every shape of request is refused from this address, so the rule is the ADDRESS and no '
        + 'header set will clear it. Tesla has to allow it, or the calls have to leave from '
        + 'somewhere else.';

    /* IS THERE ANOTHER DOOR? Tesla's own documentation uses TWO auth hosts:
       the authorize step is documented against auth.tesla.com and the token
       exchange against fleet-auth.prd.vn.cloud.tesla.com. Both answer a token
       POST — verified off-network, both give the same JSON refusal to an
       invalid grant — so they are alternatives rather than one being wrong.
       If the block is per-hostname rather than per-range, the documented
       authorize host may be reachable from here when the token host is not,
       and that is a one-constant fix rather than an infrastructure project. */
    out.hosts = [];
    for (const host of ['https://auth.tesla.com/oauth2/v3/token',
      'https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token']) {
      try {
        const sh = shape(await http(host, { method: 'POST', timeoutMs: 20000, retries: 0,
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: 'grant_type=invalid_probe' }));
        out.hosts.push({ host, status: sh.status, reached_oauth: !sh.blocked_at_edge,
          answered: sh.answered.slice(0, 90) });
      } catch (e) {
        out.hosts.push({ host, error: String(e.message || e).slice(0, 120) });
      }
    }
    const open = out.hosts.filter((h) => h.reached_oauth).map((h) => h.host);
    out.host_reading = open.length
      ? `A DOOR IS OPEN: ${open.join(', ')} reaches OAuth from this address. Point TESLA_AUTH `
        + 'there and the handshake works from production with no proxy and no token-keeper.'
      : 'Both documented auth hosts are refused from this address, so it is the range and not '
        + 'the hostname.';

    out.reading = out.auth_host?.blocked_at_edge && out.data_host?.blocked_at_edge
      ? 'Both Tesla hosts refuse this address at the edge. No arrangement of tokens fixes that '
        + '— it needs a different egress address, or Tesla allowing this one.'
      : out.auth_host?.blocked_at_edge
        ? 'The auth host refuses this address but the data host answers. Tokens cannot be minted '
          + 'or refreshed from here, but they can be USED from here — so keeping a token alive '
          + 'off this server and storing it would work.'
        : 'Tesla answers this address normally. If a sign-in still fails, it is not the egress.';
    res.json(out);
  }));

  app.get('/api/probe/uber/realtime', wrap(async (req, res) => {
    await loadSettings();
    const org = config.uber.org;
    if (!org) return res.status(400).json({ error: 'no Uber org configured' });

    /* At most fifteen minutes, per the documented ceiling — and ending SIX
       MINUTES AGO rather than now. The documentation states that startTime
       must not be within five minutes of the present, which round three's
       window violated by construction: it ended at `new Date()`. "invalid
       start time" is exactly what a request breaching that rule would draw,
       so the window has to be legal before the value's FORMAT can be blamed
       for anything. */
    const LAG_MIN = 6;
    const mins = Math.min(14, Math.max(1, Number(req.query.minutes) || 14));
    const end = new Date(Date.now() - LAG_MIN * 60000);
    const start = new Date(end.getTime() - mins * 60000);
    const ms = (d) => d.getTime();
    const iso = (d) => d.toISOString();

    const token = await uberOAuthToken();
    const base = 'https://api.uber.com/v1/vehicle-suppliers/transactions';
    const auth = { authorization: `Bearer ${token}` };
    const json = { ...auth, 'content-type': 'application/json' };

    /* WHAT UBER HAS TOLD US, round by round, on production 2026-09-10.
       ──────────────────────────────────────────────────────────────────────
       R1, the verb.   GET -> 404 "page not found"; POST -> 400 "required
         field filters not found in data". The surface is REACHABLE and only
         the verb was ever wrong. Three probes here send a GET, collect that
         404, and record "the provider serves nothing" — a statement about our
         request kept as a fact about Uber.

       R2, the envelope.  value as an object -> "ReadArrayCB: expect [ or n",
         so `value` is an ARRAY. operator 'IN_RANGE' -> "unknown enum value",
         so the FILTER_OPERATOR_ prefix is required. filters:[] -> "required
         field pagination_options", so the envelope is SNAKE_CASE — which only
         the attempt expected to fail could have surfaced.

       R3, the field and the units.  filters:[] -> "No Time Range provided in
         request", so the envelope is now correct and a range is mandatory.
         field 'timeRange' -> "invalid start time"; every other spelling
         ('time_range', 'processed_at', 'processedAt', and a deliberate
         nonsense name) -> "Invalid filter passed in request". So timeRange is
         THE field: it is the only one that reached value validation at all.
         Numeric values -> "expected string value, got ValueType(2)", so the
         two instants are STRINGS.

       R4 asks with a legal window — see LAG_MIN above — and varies only the
       string format, which is the one thing left unnamed. */
    const fmts = {
      'epoch millis as strings': [String(ms(start)), String(ms(end))],
      'epoch seconds as strings': [String(Math.floor(ms(start) / 1000)),
        String(Math.floor(ms(end) / 1000))],
      'ISO 8601 without milliseconds': [iso(start).replace(/\.\d{3}Z$/, 'Z'),
        iso(end).replace(/\.\d{3}Z$/, 'Z')],
      'ISO 8601 with milliseconds': [iso(start), iso(end)],
      'RFC3339 at the Dubai offset': [iso(start).replace(/\.\d{3}Z$/, '+00:00'),
        iso(end).replace(/\.\d{3}Z$/, '+00:00')],
    };
    const page = { page_size: 50 };
    const withValue = (value) => ({
      filters: [{ field: 'timeRange', operator: 'FILTER_OPERATOR_IN_RANGE', value }],
      pagination_options: page });

    const attempts = [
      ...Object.entries(fmts).map(([label, value]) => ({
        name: `POST, timeRange IN_RANGE, ${label}`,
        url: `${base}?${qs({ org_id: org })}`, method: 'POST', headers: json,
        body: withValue(value) })),
      /* The control that proves the envelope is still right even when every
         format above is refused: it should keep saying "No Time Range". */
      { name: 'POST, no filters (envelope control — expect "No Time Range")',
        url: `${base}?${qs({ org_id: org })}`, method: 'POST', headers: json,
        body: { filters: [], pagination_options: page } },
      { name: 'GET (control — what the three existing probes send)',
        url: `${base}?${qs({ org_id: org, limit: 50 })}`, method: 'GET', headers: auth },
    ];

    const out = [];
    /* ONE PER SECOND. The documented rate limit is 1 req/s and round two
       collected a 429 on the sixth attempt, which is a refusal about pace
       rather than about shape - and one that would have been read as "this
       shape does not work". */
    const pause = () => new Promise((r) => setTimeout(r, 1100));
    let first = true;
    for (const a of attempts) {
      if (!first) await pause();
      first = false;
      try {
        const { data, status } = await http(a.url, { method: a.method, headers: a.headers,
          timeoutMs: 30000, retries: 0,
          ...(a.method === 'POST' ? { body: JSON.stringify(a.body) } : {}) });
        const arr = Array.isArray(data) ? data
          : Object.values(data || {}).find((v) => Array.isArray(v) && v.length && typeof v[0] === 'object');
        out.push({ attempt: a.name, method: a.method, status: status || 0,
          /* The provider's own words about what was wrong. This is the whole
             value of the probe: a 400 that names a field converges the next
             attempt, where a bare status does not. */
          message: (data && typeof data === 'object'
            ? (data.message || data.error || data.error_description
              || data.errors?.[0]?.message || null)
            : String(data || '').slice(0, 300)) || null,
          top_level_keys: data && typeof data === 'object' && !Array.isArray(data)
            ? Object.keys(data).slice(0, 20) : [],
          count: Array.isArray(arr) ? arr.length : 0,
          fields: arr && arr.length ? describe(arr) : [],
          /* ONE WHOLE ROW, on a shape that answered.
             ──────────────────────────────────────────────────────────────
             describe() flattens one level, and on this surface the money is
             one level deeper: `transactionInfo.breakDowns` is an array of
             {amountE5, currencyCode, …} and renders as an empty [] in a field
             summary. A probe whose whole job is to establish what a surface
             carries has to show the part that matters, so a single record is
             returned verbatim. The fleet's own driver names and its own
             amounts — nothing here belongs to anybody else. */
          sample: Array.isArray(arr) && arr.length && status >= 200 && status < 300
            ? arr[0] : undefined });
      } catch (e) { out.push({ attempt: a.name, method: a.method, error: String(e).slice(0, 240) }); }
    }

    /* Stated rather than left for a reader to work out from seven rows. */
    const answered = out.filter((r) => r.status >= 200 && r.status < 300);
    res.json({
      window: [iso(start), iso(end)], minutes: mins,
      verdict: answered.length
        ? `${answered.length} of ${out.length} shapes answered; the surface is reachable`
        : 'no shape answered — the surface is not reachable with these parameters, '
          + 'which is a different finding from the 404 a GET returns',
      answered: answered.map((r) => r.attempt),
      attempts: out,
    });
  }));

  /* Ask Uber whether the past we hold is the past it has.
     ─────────────────────────────────────────────────────────────────────────
     Every completeness figure in this product is computed from our own rows.
     /api/coverage/calendar reports 376 Uber days with no gaps, and that is
     true and useless for the question actually being asked, because a day we
     collected a tenth of has rows on it too.

     This settles it the only way it can be settled: regenerate the same
     REPORT_TYPE_TRIP_ACTIVITY the backfill uses, for a window we already
     stored, and compare Uber's Trip UUIDs against ours. Costs one Uber report
     — minutes at the provider, one of an org's three in-flight slots — so it
     takes an explicit window rather than sweeping the year.

     Bounded to EIGHT days, which is not Uber's limit — Uber serves 31 — but
     the gateway's. A monthly report for ninety vehicles takes minutes at the
     provider and this platform cuts a request off at seventy-five seconds, so
     a month asked for here would always die half-answered and read as a
     provider failure. A week lands in seconds. A month is what the audit JOB
     is for: it runs in the worker, where minutes are allowed, and keeps its
     verdict in uber_trip_audit rather than in a response nobody kept. */
  app.get('/api/probe/uber/audit', wrap(async (req, res) => {
    await loadSettings();
    const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
    if (!isDay(req.query.from) || !isDay(req.query.to)) {
      return res.status(400).json({ error: 'from and to are required, as YYYY-MM-DD' });
    }
    const from = new Date(`${req.query.from}T00:00:00Z`);
    const to = new Date(`${req.query.to}T00:00:00Z`);
    if (!(to >= from)) return res.status(400).json({ error: 'window is not a range' });
    const days = Math.round((to - from) / 864e5) + 1;
    if (days > 8) {
      return res.status(400).json({
        error: `window is ${days} days; this endpoint serves at most 8`,
        detail: 'a longer report outlives the gateway\'s 75s. Queue the audit job for whole months — it writes uber_trip_audit, which /api/coverage/verified reads.',
      });
    }
    const fleet = ['ecosine', 'egari'].includes(String(req.query.fleet)) ? String(req.query.fleet) : null;
    if (!uberOrgs(fleet).length) return res.status(400).json({ error: 'no Uber org configured' });

    const fleets = await auditTripWindow({ from, to, fleet });
    /* Totalled across fleets as well as reported per fleet, because the
       question a reader arrives with is about the window, not about an org,
       and a reader who has to add two numbers to get their answer will get it
       wrong on the audit that matters. */
    const num = (k) => fleets.reduce((a, f) => a + (Number(f[k]) || 0), 0);
    const measured = fleets.filter((f) => !f.error);
    res.json({
      window: [req.query.from, req.query.to], days, fleets,
      total: measured.length ? {
        uber: num('uber_rows_in_window'), ours: num('ours'),
        uber_only: num('uber_only'), ours_only: num('ours_only'),
        agreement_pct: num('uber_rows_in_window')
          ? Math.round(((num('uber_rows_in_window') - num('uber_only')) / num('uber_rows_in_window')) * 1000) / 10
          : null,
      } : null,
      /* Said in the response rather than left for the reader to infer: this
         verifies TRIPS, for ONE window. It says nothing about whether that
         window has money against it, and nothing at all about ratings, which
         Uber serves only as a current value with no history to check. */
      verifies: 'trips only, for this window, for the fleets listed',
    });
  }));

  app.get('/api/probe/uber/tier', wrap(async (req, res) => {
    await loadSettings();
    const org = orgFor(req);
    if (!org?.orgUuid) return noOrg(req, res);

    let uuid = String(req.query.uuid || '').trim();
    if (!uuid) {
      const { rows } = await pool.query(
        `SELECT driver_ext_id FROM driver_platform_state
          WHERE platform = 'uber' AND fleet_id = $1
            AND coalesce(btrim(driver_ext_id), '') <> ''
          ORDER BY observed_at DESC NULLS LAST LIMIT 1`, [org.fleet]);
      uuid = rows[0]?.driver_ext_id || '';
    }
    if (!uuid) return res.json({ error: 'no uber driver uuid to ask about' });

    const GQL = `${UBER_WEB_HOST}/graphql`;
    const ask = async (query, variables) => {
      try {
        const { data } = await http(GQL, {
          method: 'POST', timeoutMs: 20000, retries: 0, headers: uberWebHeaders(org),
          body: JSON.stringify({ query, variables }),
        });
        return data;
      } catch (e) { return { transportError: String(e?.message || e).slice(0, 200) }; }
    };
    /* GraphQL puts the interesting part in `errors`, and an error object
       stringifies to [object Object] — the trap this codebase has already
       been caught by three times. */
    const errText = (d) => (d?.errors || []).map((e) => e?.message || JSON.stringify(e)).join(' | ');

    /* 1. Introspection. If it answers, nothing below is needed. */
    const introspection = {};
    /* SupplierUserEntity is the type the contact fields actually live on — the
       refusals name it — and PhoneNumber and UserName are the two objects
       hanging off it. Asking about 'User' was asking about a type this schema
       does not use for the driver's account. */
    for (const t of ['DriverInfo', 'Driver', 'User', 'SupplierUserEntity',
      'PhoneNumber', 'UserName']) {
      const d = await ask(`query I($n: String!) { __type(name: $n) { name fields { name } } }`, { n: t });
      const fields = d?.data?.__type?.fields;
      introspection[t] = fields ? fields.map((f) => f.name)
        : { refused: errText(d).slice(0, 160) || 'no such type' };
    }

    /* If the server described DriverInfo, every guess below is answered
       already and forty more requests would only confirm it more slowly. */
    const described = Array.isArray(introspection.DriverInfo) ? introspection : null;

    /* Does this server NAME the fields it does not have? Run the impossible
       names first, so every verdict below is read against a known no. */
    const NAMED = /Cannot query field|Unknown field|FieldUndefined|Unknown argument/i;
    const probeField = async (parent, field, selection = '') => {
      const d = await ask(driverQueryWith(parent, field + selection),
        { orgUUID: org.orgUuid, driverUUID: uuid });
      const err = errText(d);
      const got = d?.data?.getDriver?.driver;
      const value = got
        ? (parent === 'driver' ? got[field]
          : parent === 'user' ? got.member?.user?.[field]
            : got.member?.user?.driverInfo?.[field])
        : undefined;
      return {
        parent, field, selection: selection || null,
        named_absent: NAMED.test(err),
        answered: !err && !d?.transportError,
        value: value === undefined ? null : value,
        suggests: /Did you mean ([^?]+)\?/i.exec(err)?.[1] || null,
        note: (d?.transportError || err || '').slice(0, 200) || null,
      };
    };

    /* The positive control runs FIRST and gates everything. */
    const positive = described ? null : await probeField(POSITIVE_CONTROL[0], POSITIVE_CONTROL[1]);
    const sessionWorks = !!positive && positive.value != null;
    await new Promise((r) => setTimeout(r, 80));

    /* Does a bare object announce itself? The retry branch depends on it. */
    const bareObject = described || !sessionWorks
      ? null : await probeField(OBJECT_CONTROL[0], OBJECT_CONTROL[1]);
    const objectSignatureFires = /must have a selection of subfields/i.test(bareObject?.note || '');
    if (bareObject) await new Promise((r) => setTimeout(r, 80));

    /* And is the generic refusal about proximity rather than existence? */
    const nearMiss = described || !sessionWorks
      ? null : await probeField(NEAR_MISS_CONTROL[0], NEAR_MISS_CONTROL[1]);
    const genericMeansNearMiss = !!nearMiss && !nearMiss.named_absent;
    if (nearMiss) await new Promise((r) => setTimeout(r, 80));

    const controls = [];
    for (const [parent, field] of (described || !sessionWorks ? [] : CONTROL_FIELDS)) {
      controls.push(await probeField(parent, field));
      await new Promise((r) => setTimeout(r, 80));
    }
    /* The whole run's interpretation, in one boolean. */
    const namesItsAbsences = controls.length > 0 && controls.every((c) => c.named_absent);

    /* 2. One field at a time, and the ERROR is the payload. */
    /* WHICH fixed list, never which field. The caller picks a set by name and
       the names in it are all in this file, so this stays what the header
       promises: not an open GraphQL proxy onto the fleet's session. */
    const SETS = { tier: TIER_FIELDS, contact: CONTACT_FIELDS,
      subfields: CONTACT_SUBFIELDS, pairs: CONTACT_PAIRS, phone: PHONE_LAST,
      identity: IDENTITY_FIELDS, compliance: COMPLIANCE_SUB, documents: COMPLIANCE_DOCS,
      doctype: COMPLIANCE_DOC_TYPE, docnames: DOC_NAMING, tripmoney: TRIP_MONEY_FIELDS,
      tripargs: TRIP_MONEY_ARG_FIELDS };
    const wanted = SETS[String(req.query.set || 'tier')] || TIER_FIELDS;
    const fields = [];
    for (const [parent, field, sel] of (described || !sessionWorks ? [] : wanted)) {
      const r = await probeField(parent, field, sel);
      await new Promise((r2) => setTimeout(r2, 80));
      /* A field the server would not name, on a server that names its
         absences, is the only interesting outcome on this surface — and the
         likeliest reason for it is an object type asked for as a scalar. So
         ask again WITH a sub-selection, which is the question that separates
         "does not exist" from "exists and I asked wrongly". */
      /* Retried whenever the server would not name it, whatever the controls
         say about why. The controls decide how to read a REFUSAL; they cannot
         decide how to read an ANSWER, and a sub-selection that comes back with
         a __typename has proved the field exists on its own authority. */
      if (!r.named_absent && !r.answered && namesItsAbsences) {
        r.retry_with_selection = await probeField(parent, field, ' { __typename }');
        await new Promise((r2) => setTimeout(r2, 80));
      }
      fields.push({ ...r, selection: sel || null,
        exists: namesItsAbsences ? !r.named_absent : null });
    }

    /* 3. Whole operations, against the same control. PERMISSION_DENIED is a
       YES about existence; an unnamed refusal is only a YES if the server has
       just demonstrated that it names the operations it does not have. */
    const probeOp = async (name, args) => {
      const d = args
        ? await ask(`query Probe($orgUUID: ID!) { ${name}(orgUUID: $orgUUID) { __typename } }`,
          { orgUUID: org.orgUuid })
        : await ask(`query Probe { ${name} { __typename } }`, {});
      const err = errText(d);
      return { err, transport: d?.transportError || null, named: /Cannot query field|Unknown field/i.test(err) };
    };
    const control = described || !sessionWorks ? null : await probeOp(CONTROL_OP, true);
    const namesItsMissingOps = !!control?.named;

    const ops = [];
    /* Operations are a tier question; the contact set is about fields on a
       driver we already fetch, so it does not spend thirteen more requests. */
    /* Which operation list this run asks about. The tier question and the
       per-trip money question are different lists and neither should spend the
       other's requests; every other set asks about fields only. */
    const opsWanted = wanted === TIER_FIELDS ? TIER_OPS
      : wanted === TRIP_MONEY_FIELDS ? TRIP_MONEY_OPS : [];
    for (const name of (described || !sessionWorks ? [] : opsWanted)) {
      const withArg = await probeOp(name, true);
      await new Promise((r) => setTimeout(r, 80));
      /* An operation that exists but takes different arguments answers the
         argument-free form differently from one that does not exist at all,
         so the second shape is what separates them. */
      const bare = withArg.named ? null : await probeOp(name, false);
      if (bare) await new Promise((r) => setTimeout(r, 80));
      const denied = /PERMISSION_DENIED|UNAUTHENTICATED|FORBIDDEN/i.test(withArg.err + (bare?.err || ''));
      ops.push({
        operation: name,
        /* Four answers, and they lead four different places: absent means no
           credential will ever help; denied means the right login would;
           wrong-arguments means it is there and we have not found its shape;
           unnamed on a server that names things is the one worth chasing. */
        verdict: withArg.transport ? 'transport'
          : withArg.named && (!bare || bare.named) ? 'no such operation'
            : denied ? 'exists — denied to this session'
              : /Unknown argument|used in position expecting/i.test(withArg.err) ? 'exists — wrong arguments'
                : !withArg.err ? 'answered'
                  : namesItsMissingOps ? 'refused without naming it — worth chasing' : 'inconclusive',
        detail: (withArg.transport || withArg.err || '').slice(0, 200) || null,
        without_arguments: bare ? (bare.err || 'answered').slice(0, 160) : null,
      });
    }

    /* ── and what those operations want to be asked ─────────────────────
       Only for the argument set, and only when the operation round has already
       shown these six refusing generically: this is thirteen more requests and
       they are worthless unless that signature is present. */
    const argShapes = [];
    if (!described && sessionWorks && wanted === TRIP_MONEY_ARG_FIELDS) {
      /* THE CONTROL THIS ROUND ACTUALLY NEEDS, and the last one missing.
         ─────────────────────────────────────────────────────────────────
         The whole 'those six operations exist and I asked them wrong' reading
         rests on the assumption that this gateway scrubs ARGUMENT errors into
         the same generic refusal it uses elsewhere. That has never been tested.
         getEarnerBreakdownsV2 is known-real — src/sources/uber.js calls it
         every run — so asking it with an argument that cannot exist separates
         the two worlds:

           named   ("Unknown argument zzBogusArgQx")  argument errors are NOT
                   scrubbed, so a generic refusal on the six means something
                   other than wrong arguments and the theory is dead.
           generic ("Invalid GraphQL query")          argument errors ARE
                   scrubbed, and the six are still worth chasing.

         Without this the round cannot conclude anything either way, which is
         the failure mode this file exists to avoid. */
      const argCtl = await ask(
        'query Probe { getEarnerBreakdownsV2(zzBogusArgQx: 1) { __typename } }', {});
      const argCtlErr = errText(argCtl);
      argShapes.push({ operation: 'getEarnerBreakdownsV2', args: '(zzBogusArgQx: 1)',
        kind: 'control — known-real operation, impossible argument',
        verdict: /Unknown argument|zzBogusArgQx/i.test(argCtlErr)
          ? 'argument errors are NAMED — a generic refusal below is NOT about arguments'
          : 'argument errors are SCRUBBED — a generic refusal below may be about arguments',
        detail: (argCtl?.transportError || argCtlErr || '').slice(0, 200) || null });
      await new Promise((r) => setTimeout(r, 80));
      /* One real trip of this driver's, so the job-keyed shapes are asked with
         an id the provider can actually resolve — a made-up uuid would answer
         "not found" and prove nothing about the argument. */
      /* This driver's newest trip, and failing that ANY recent Uber trip of the
         fleet's. The first version required a trip of the probed driver inside
         60 days and the driver is picked by observed_at, not by whether they
         drove — so all three job-keyed shapes went unasked, which are the ones
         that would answer the operator outright. A trip belonging to someone
         else still tests whether the ARGUMENT is accepted, which is the whole
         question here. */
      const { rows: tr } = await pool.query(
        `SELECT external_id FROM trip
          WHERE platform = 'uber' AND coalesce(btrim(external_id), '') <> ''
          ORDER BY (driver_ext_id = $1) DESC, requested_at DESC NULLS LAST LIMIT 1`, [uuid]);
      const jobUuid = tr[0]?.external_id || null;
      const RANGE = { startsAt: String(Date.now() - 7 * 864e5), endsAt: String(Date.now()) };
      for (const [name, args, kind] of TRIP_MONEY_ARGS) {
        if (kind === 'job' && !jobUuid) { argShapes.push({ operation: name, args, kind,
          verdict: 'not asked — no recent trip of this driver to key on' }); continue; }
        const decl = kind === 'supplier_range'
          ? '($supplierUuid: ID!, $timeRange: OneOfTimeRange__Input)'
          : kind === 'driver' ? '($driverUuid: ID!)' : '($jobUuid: ID!)';
        const vars = kind === 'supplier_range'
          ? { supplierUuid: org.orgUuid, timeRange: { unionType: 'CUSTOM', custom: RANGE } }
          : kind === 'driver' ? { driverUuid: uuid } : { jobUuid };
        const d = await ask(`query Probe${decl} { ${name}${args} { __typename } }`, vars);
        const err = errText(d);
        await new Promise((r) => setTimeout(r, 80));
        argShapes.push({ operation: name, args, kind,
          /* The prize is 'answered' or a complaint about the SELECTION rather
             than the arguments — either means the shape is right and only the
             fields asked for are wrong, which is a solvable problem. */
          verdict: d?.transportError ? 'transport'
            : !err ? 'ANSWERED'
              : /Cannot query field|Unknown field/i.test(err) ? 'no such operation'
                : /must have a selection|selection of subfields/i.test(err)
                  ? 'ARGUMENTS ACCEPTED — wrong selection'
                  : /Unknown argument|used in position expecting|expected type/i.test(err)
                    ? 'wrong arguments, and it says so'
                    : /PERMISSION_DENIED|UNAUTHENTICATED|FORBIDDEN|not authorized/i.test(err)
                      ? 'EXISTS — denied to this session'
                      : 'refused generically',
          detail: (d?.transportError || err || '').slice(0, 200) || null,
          sample: !err && d?.data ? JSON.stringify(d.data).slice(0, 300) : null });
      }
    }

    const found = fields.filter((f) => f.exists);
    res.json({
      arg_shapes: argShapes.length ? argShapes : undefined,
      driver: uuid, org: org.fleet,
      introspection,
      /* The control, stated before any verdict that depends on it. Without it
         "the server would not name this field" is a Rorschach blot. */
      control: {
        /* Stated first and checked first: a run against a dead session
           refuses everything, and thirty refusals read exactly like "Uber
           does not publish a tier" when they mean "we did not ask anybody". */
        positive: positive
          ? { field: 'driverInfo.recognitionRating', value: positive.value,
            session_works: sessionWorks, note: positive.note }
          : null,
        bare_object: bareObject
          ? { field: 'driver.complianceInfo', signature_fires: objectSignatureFires, note: bareObject.note }
          : null,
        /* The one that decides whether a generic refusal is evidence at all. */
        near_miss: nearMiss
          ? { field: 'driverInfo.recognitionRatingg', invented: true,
            refused_generically: genericMeansNearMiss, note: nearMiss.note }
          : null,
        generic_refusal_means: genericMeansNearMiss
          ? 'a near miss on a real name, scrubbed of its suggestion — NOT evidence the field exists'
          : 'unexplained; a generic refusal may be worth chasing',
        fields: controls, names_its_absent_fields: namesItsAbsences,
        operation: control ? { probe: CONTROL_OP, named: control.named, detail: (control.err || '').slice(0, 160) } : null,
        names_its_absent_operations: namesItsMissingOps,
      },
      /* Said plainly, because the three outcomes lead to three different next
         moves and a bare list of nulls reads as all of them at once. */
      verdict: described ? 'the schema described itself — read introspection[], which is the whole answer'
        : !sessionWorks
          ? 'VOID: the known-real field recognitionRating did not answer, so this session is not working '
            + 'and no refusal below would mean anything. Re-paste the supplier cookie and ask again.'
          : !namesItsAbsences ? 'inconclusive: this server does not name the fields it lacks, so a refusal proves nothing'
          : found.some((f) => f.value != null) ? 'a tier-like field answered — see fields[]'
            : found.some((f) => f.retry_with_selection?.answered)
              ? 'a field answered once asked with a sub-selection — see fields_that_exist[]'
              : found.length ? (genericMeansNearMiss
                ? 'no tier field. The ones the server would not name are near misses on real names, and '
                  + 'an invented control name got the same refusal — proximity, not existence'
                : 'fields the server would not name and no control explains why — worth chasing')
              : fields.some((f) => f.suggests) ? 'no candidate existed, but the schema suggested real names'
                : ops.some((o) => o.verdict.startsWith('exists') || o.verdict.startsWith('refused'))
                  ? 'no tier field on GetDriver, but an operation is there — see operations_that_exist[]'
                  : 'nothing on this surface names a driver tier, and the control proves the server would have said so',
      fields_that_exist: found,
      suggestions: [...new Set(fields.map((f) => f.suggests).filter(Boolean))],
      operations_that_exist: ops.filter((o) => o.verdict.startsWith('exists') || o.verdict.startsWith('refused')
        || o.verdict === 'answered'),
      fields, ops,
    });
  }));


  /* Is the FMS history actually gone, or did we ask for it wrongly?
     ─────────────────────────────────────────────────────────────────────────
     The record says six consecutive monthly windows covering August 2025 to
     February 2026 were asked and answered ok with zero rows, while every
     window after them returned thousands. That is the provider's answer as far
     as our collector can tell — but "returned an empty list" and "returned an
     empty list because the request was subtly wrong" are indistinguishable in
     a row count, and the difference decides whether five months of telematics
     are recoverable or gone.

     So this asks FMS the same question the collector asks, for a window the
     caller names, and reports the SHAPE of what comes back: the HTTP status,
     the top-level keys, how many records, and the field names of the first one.
     Same operation, same parameters, same credentials as the collector — a
     different answer here would mean the collector is at fault, and an
     identical empty one means the data is not there.

     Read-only: both operations are report endpoints, the name comes from a
     fixed allowlist rather than from the caller, and only the shape is
     returned.

     The alert operation is here because it is the one that fails. Every FMS
     run on record refused its alert window with HTTP 400 while the trip window
     beside it answered 200, and the fix — one-day windows, against a service
     ceiling measured at roughly 5,000 records and an alert feed running 4,248
     rows a day — could not be verified without a way to ask for a single
     alert day. Sending a multi-hour backfill to find out is not verification;
     it is hoping. */
  /* What this HOST actually sends to Yango, and what Yango answers it.
     ═════════════════════════════════════════════════════════════════════════
     Yango has been red for a day with "HTTP 403; without a cookie: HTTP 401",
     and the fleet's own credentials have been checked twice from outside and
     found sound. Measured 2026-09-07, minutes apart, with production's stored
     YANGO_PARK_ID and YANGO_COOKIE confirmed updated at 08:11:14Z: the same
     URL, method, headers and body, with the same park id and the same session,
     answered HTTP 200 with live orders from one host and HTTP 403 from this
     one. Both hosts answer 401 with the cookie removed.

     That leaves two possibilities and no way to tell them apart from outside:
     this host is holding a different park id from the one that works, or this
     host is the thing being refused. The difference decides whether somebody
     spends an afternoon re-pasting credentials or an afternoon on egress, and
     guessing wrong costs the day.

     So the host reports its own request. It returns SHAPES, never values: the
     park id's length and first and last four characters — which is not a
     secret, `secret: false` in the settings catalogue, and is printed in full
     by the collector's own refusal hint already — the cookie's length and the
     account name inside it, and the two status codes with the first line of
     each body. Nothing here can be replayed by whoever reads it.

     Read-only and allowlisted: one endpoint, the collector's own, with the
     collector's own headers. There is no caller-supplied URL. */
  app.get('/api/probe/yango', wrap(async (req, res) => {
    await loadSettings();
    const park = config.yango.parkId || '';
    const cookie = config.yango.cookie || '';
    const key = config.yango.apiKey || '';
    /* The account the session belongs to, which is the one fact that makes a
       cookie identifiable without exposing it — and the one an operator needs
       to answer "whose session is this?". Same expression src/sources/yango.js
       uses for its hint. */
    const account = (cookie.match(/yandex_login=([^;]+)/) || [])[1] || null;
    const parkInCookie = (cookie.match(/park_id=([0-9a-f]{32})/) || [])[1] || null;
    const shape = (v) => (v
      ? { len: v.length, head: v.slice(0, 4), tail: v.slice(-4) }
      : { len: 0, head: null, tail: null });

    /* ── THIS PROBE WAS ASKING A PATH THE COLLECTOR DOES NOT READ ─────────
       The comment above promises "one endpoint, the collector's own, with the
       collector's own headers", and it was neither. It asked
       /api/reports-api/v1/orders/list; the collector's only remaining console
       surface is YANGO_SURFACES.console.summary, /api/reports-api/v2/summary/
       drivers/list. That is the drift YANGO_SURFACES exists to stop, and
       src/sources/yango.js already records what it cost the LAST time a check
       picked its own path — it reported a dead cookie over an endpoint the
       collector was using successfully at that moment.

       It is not academic here. Measured 2026-09-22 from a network Yango's edge
       does not refuse, with a live session: the v1 path this probe asked
       answers HTTP 400 REQUEST_VALIDATION_ERROR — so on the day the edge block
       lifts, this probe would still report a failure and be read as "the
       console is still broken". The v2 path the collector actually reads
       answered 200 with the fleet's real driver rows in the same pass.

       The headers come from the same place for the same reason: X-API-Key is
       gone from the console request because the console ignores it, and a
       probe that still sent it would go on implying the key is in play. */
    const day = (n) => dubaiIso(new Date(Date.now() - n * 864e5));
    const url = `${config.yango.base}${YANGO_SURFACES.console.summary}`;
    const body = JSON.stringify({
      date_from: day(7), date_to: day(1),
      sort: { field: 'driver_id', direction: 'asc' },
    });
    const ask = async (withCookie) => {
      try {
        const { status, data } = await http(url, {
          method: 'POST', timeoutMs: 30000, retries: 0,
          headers: {
            'X-Park-Id': park,
            'content-type': 'application/json', 'Accept-Language': 'en',
            ...(withCookie && cookie ? { cookie } : {}),
          },
          body,
        });
        /* 400 characters, not 120, and it is the most useful field here.
           ─────────────────────────────────────────────────────────────────
           The first run of this probe returned status 403 with a body opening
           `<!DOCTYPE html><title>403</title>` while the cookie-free call
           returned `{"code":"unauthorized"}` as JSON. That difference is the
           whole diagnosis: every refusal Yango's own API makes is JSON —
           unauthorized, access_denied — so an HTML error page is something in
           FRONT of the API answering, and which edge it is decides the fix. A
           title and a doctype do not say which; four hundred characters
           usually carry the vendor's own name or a request id. */
        const first = typeof data === 'string' ? data.slice(0, 400)
          : JSON.stringify(data ?? null).slice(0, 400);
        /* And whether it is even the API answering, said as a fact rather than
           left for a reader to notice in a string. */
        const isJson = typeof data === 'object' && data !== null;
        return { status, answered_by: isJson ? 'the Yango API (a JSON error)' : 'something in front of the API (an HTML page)', body_starts: first };
      } catch (e) { return { status: null, error: String(e.message || e).slice(0, 140) }; }
    };
    const withCookie = await ask(true);
    const bare = await ask(false);

    res.json({
      host: 'this deployment',
      url,
      park_id: shape(park),
      /* THE COMPARISON THIS ROUTE EXISTS FOR. A session cookie names the park
         it was captured in. If the stored park id is not that one, the
         credential is what is wrong and nothing about egress matters. */
      park_id_matches_the_cookie: parkInCookie ? (parkInCookie === park) : null,
      park_id_in_cookie: shape(parkInCookie || ''),
      cookie: { ...shape(cookie), account },
      /* Reported, but explicitly NOT sent: measured 2026-09-22, this host
         returns a byte-identical body with the real key, with a junk key and
         with no key header at all. It is shown so an operator can see it is
         set, and labelled so nobody reads its presence here as evidence that
         it is in play on this host. */
      api_key_not_sent_to_this_host: shape(key),
      with_cookie: withCookie,
      without_cookie: bare,
      /* The reading, spelled out, because the pair of status codes is the
         whole diagnosis and nobody should have to remember which pair means
         what. */
      reading: withCookie.status === 200
        ? 'this host is accepted — Yango is collecting'
        : withCookie.status === 403 && bare.status === 401
          /* Not "the session authenticates" (2026-09-29): the 403 is Yandex's
             edge and the 401 is Yango's API, two different machines, and the
             edge refused before the API read the session. src/sources/
             yango.js readConsoleAnswer has the table. */
          ? 'Yandex\u2019s edge refused this server before Yango\u2019s API read the session — the 401 '
            + 'without a cookie is the API itself answering, a different machine — so whether the '
            + 'session is signed in cannot be told from here. Settled 2026-09-22 with the same cookie bytes: this '
            + 'deployment gets 403 with an HTML page from a Yandex CDN edge while the identical '
            + 'request from another network answers 200 with the fleet\u2019s driver rows. It is '
            + 'this caller\u2019s address, and no re-paste changes an address'
          : withCookie.status === bare.status
            ? 'the same refusal arrives with no cookie at all, so the session is not what is '
              + 'being rejected — check the park id. Not the API key: this host ignores it'
            : 'an unfamiliar pair; read the two bodies above',
      note: 'Shapes only. The park id is not a secret — the settings catalogue marks it so, and '
        + 'the collector prints it in full in its own refusal hint — and no value here can be '
        + 'replayed against Yango.',
    });
  }));

  /* The other door: Yango's key-based Fleet API, which has no session in it.
     ═════════════════════════════════════════════════════════════════════════
     fleet.yango.com authenticates with a Yandex browser session, and Yandex's
     edge refuses that session when it is replayed from this host. Measured
     2026-09-07 through /api/probe/yango: with the cookie, HTTP 403 whose body
     is an HTML page served from cdn.yandex.net; without it, HTTP 401 as JSON
     from the API itself. Every refusal the Yango API makes is JSON, so the
     HTML page is something in front of it — and the same request from another
     network answers 200 with live orders. No credential can move that, and a
     re-pasted cookie is a week of collection at best.

     fleet-api.yango.tech is the route that does not have the problem:
     X-API-Key and X-Client-ID, no cookie, nothing bound to a network and
     nothing to re-paste. The fleet already holds the key. What is missing is
     the client id, and this route answers whether the key works at all and
     which client id shape the provider accepts — because the documentation
     gives the header and not its format.

     The candidates are WRITTEN HERE, not taken from the caller: a stored
     YANGO_CLIENT_ID if one has been pasted, then the three shapes Yango's
     fleet products use. Same rule as the Uber tier probe above — the caller
     chooses nothing, and what is not in this list is not tried. */
  /* The other door, and everything behind it.
     ─────────────────────────────────────────────────────────────────────────
     fleet.yango.com is the WEB console and wants a Yandex session cookie. It
     has answered 403 since 2026-09-06 — an HTML page from a CDN edge, not the
     JSON every Yango API refusal is — while the same park answers 401 with the
     cookie removed, which from one origin is an unreachable pair unless
     something in front of the API is doing the refusing. The park itself is
     provably right: /api/fleet/ui/v1/parks/users/profile returns 200 and names
     "ECOSINE TRANSPORTS LLC".

     fleet-api.yango.tech is a DIFFERENT product — Yango's own Fleet API, keyed
     rather than cookied — and the stored YANGO_API_KEY already opens it, with
     the client id shaped "taxi/park/<park id>". Measured from production
     2026-09-07: HTTP 200, 145 driver profiles, no cookie anywhere.

     So this probe asks two questions in order. FIRST which client id shape the
     key is accepted under, because that is the credential question. THEN, with
     the shape that won, whether each surface the collector needs exists on
     this host — the driver roster, the order list and the transaction ledger —
     because a door that opens onto one endpoint is not a replacement for a
     collector that reads three. The paths and their request bodies are written
     down here; nothing the caller sends becomes part of any request. */
  app.get('/api/probe/yango/keyapi', wrap(async (req, res) => {
    await loadSettings();
    const park = config.yango.parkId || '';
    const key = config.yango.apiKey || '';
    if (!park || !key) {
      return res.status(400).json({ error: 'YANGO_PARK_ID and YANGO_API_KEY must both be set' });
    }
    const HOST = 'https://fleet-api.yango.tech';
    const stored = get('YANGO_CLIENT_ID') || null;
    const hdrs = (clientId) => ({
      'X-API-Key': key, 'X-Client-ID': clientId,
      'content-type': 'application/json', 'Accept-Language': 'en',
    });
    /* The field names of the first records, and nothing else.
       ─────────────────────────────────────────────────────────────────────
       A collector is written against field NAMES, and the 240-character slice
       above is not enough to read them off — the first order alone is longer
       than that. So for the surfaces that answer, this returns the union of
       the keys the provider actually sent, one level deep, with the type of
       each and nothing of the value. No record, no name, no plate, no id
       leaves this module; the same rule the rest of the file is written to. */
    /* TWO levels, because one is not enough to write a mapper from. This host
       nests what the web API kept flat: an order carries `driver_profile` and
       `car` as objects where the console's own orders/list carried
       `driver_id`, `driver_full_name` and `car_license_number` as strings.
       "driver_profile: object" tells a reader the field exists and nothing
       about which column it fills, which is the question. Depth stops at two:
       a key path, a type and a count is a schema, and going deeper starts
       being a record. */
    const shapeOf = (records, depth = 2) => {
      const seen = new Map();
      const walk = (obj, prefix, d) => {
        for (const [k, v] of Object.entries(obj)) {
          const path = prefix ? `${prefix}.${k}` : k;
          const t = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
          const had = seen.get(path);
          /* "null on the rows we saw" is a different fact from "absent", and a
             collector that maps a column on the strength of one non-null row
             needs to know which it is looking at. */
          if (!had) seen.set(path, { key: path, types: [t], nonNull: t !== 'null' ? 1 : 0 });
          else { if (!had.types.includes(t)) had.types.push(t); if (t !== 'null') had.nonNull += 1; }
          if (t === 'object' && d > 1) walk(v, path, d - 1);
          /* An array of objects is the commonest shape here — route_points,
             accounts, events — and its element shape is what a mapper needs,
             so the FIRST element is walked under a `[]` path and the rest are
             not: twenty rows of the same shape say nothing twenty times. */
          if (t === 'array' && d > 1 && v.length && v[0] && typeof v[0] === 'object'
              && !Array.isArray(v[0])) walk(v[0], `${path}[]`, d - 1);
        }
      };
      for (const rec of records.slice(0, 20)) {
        if (!rec || typeof rec !== 'object') continue;
        walk(rec, '', depth);
      }
      return [...seen.values()].map((f) => ({ key: f.key, type: f.types.join('|'),
        non_null_of_sampled: f.nonNull }));
    };
    const call = async (path, clientId, body, recordKey) => {
      try {
        const { status, data } = await http(`${HOST}${path}`, {
          method: 'POST', timeoutMs: 30000, retries: 0,
          headers: hdrs(clientId), body: JSON.stringify(body),
        });
        const isJson = typeof data === 'object' && data !== null;
        /* SHAPE, not records: the top-level keys and the count the provider
           reports, never the rows. body_starts is a 240-character slice of the
           provider's own words, which is what a refusal is worth reading for. */
        const records = isJson && recordKey && Array.isArray(data[recordKey]) ? data[recordKey] : null;
        return { status, json: isJson,
          answered_by: isJson ? 'the API (a JSON answer)'
            : 'something in front of the API (an HTML page)',
          top_level_keys: isJson && !Array.isArray(data) ? Object.keys(data).slice(0, 20) : null,
          total: isJson && Number.isFinite(data.total) ? data.total : null,
          records_sampled: records ? records.length : null,
          fields: records && records.length ? shapeOf(records) : null,
          body_starts: (typeof data === 'string' ? data : JSON.stringify(data ?? null)).slice(0, 240) };
      } catch (e) { return { status: null, error: String(e.message || e).slice(0, 160) }; }
    };

    /* ── 1. which client id shape the key is accepted under ────────────── */
    const candidates = [
      ...(stored ? [{ label: 'the stored YANGO_CLIENT_ID', value: stored }] : []),
      { label: 'taxi/park/<park id>', value: `taxi/park/${park}` },
      { label: 'the park id alone', value: park },
      { label: 'fleet/<park id>', value: `fleet/${park}` },
    ];
    const probeBody = { query: { park: { id: park } }, limit: 1 };
    const tried = [];
    for (const c of candidates) {
      tried.push({ shape: c.label, ...(await call('/v1/parks/driver-profiles/list', c.value, probeBody)) });
    }
    const wonAt = tried.findIndex((t) => t.status === 200);
    const won = wonAt >= 0 ? tried[wonAt] : null;
    const clientId = wonAt >= 0 ? candidates[wonAt].value : null;

    /* ── 2. and what is behind it ──────────────────────────────────────── */
    /* A seven-day window, so an endpoint that requires one is asked something
       it can answer and a 400 means the SHAPE is wrong rather than the range.
       dubaiIso is the fleet's clock; the +04:00 arithmetic lives in one place. */
    const to = dubaiIso();
    const from = dubaiIso(new Date(Date.now() - 7 * 864e5));
    const at = (d, end) => `${d}T${end ? '23:59:59' : '00:00:00'}+04:00`;
    /* Every surface the collector reads today, and the shape each is asked in.
       `needs` says what src/sources/yango.js uses it for, so a reader of the
       answer can tell a missing nicety from a missing collector. */
    const SURFACES = [
      { path: '/v1/parks/driver-profiles/list', needs: 'the roster and the driver names',
        records: 'driver_profiles',
        body: { query: { park: { id: park } }, limit: 20, offset: 0 } },
      { path: '/v1/parks/cars/list', needs: 'plates, VINs and the car roster',
        records: 'cars',
        body: { query: { park: { id: park } }, limit: 20, offset: 0 } },
      { path: '/v1/parks/orders/list', needs: 'trips, which is the whole of the Yango trip table',
        records: 'orders',
        body: { query: { park: { id: park, order: { booked_at: { from: at(from), to: at(to, true) } } } },
          limit: 20 } },
      { path: '/v1/parks/transactions/list', needs: 'the payment ledger',
        body: { query: { park: { id: park, transaction: { event_at: { from: at(from), to: at(to, true) } } } },
          limit: 5 } },
      { path: '/v1/parks/transactions/categories/list', needs: 'what each ledger row means',
        body: { query: { park: { id: park } } } },
      /* The one the web console serves the weekly driver summary from. It is
         asked here because the collector's pullDrivers() reads exactly this
         aggregate, and a 404 is the finding that says pullDrivers has to be
         rebuilt from the raw orders rather than repointed. */
      { path: '/v1/parks/summary/drivers/list', needs: 'the weekly per-driver aggregate pullDrivers reads',
        body: { query: { park: { id: park } }, date_from: from, date_to: to } },
    ];
    const surfaces = clientId
      ? await Promise.all(SURFACES.map(async (sf) => (
        { path: sf.path, needs: sf.needs, ...(await call(sf.path, clientId, sf.body, sf.records)) })))
      : [];

    const live = surfaces.filter((sf) => sf.status === 200).map((sf) => sf.path);
    const gone = surfaces.filter((sf) => sf.status === 404).map((sf) => sf.path);
    res.json({
      host: HOST,
      park_id: { len: park.length, head: park.slice(0, 4), tail: park.slice(-4) },
      api_key: { len: key.length, head: key.slice(0, 4), tail: key.slice(-4) },
      client_id_stored: !!stored,
      client_id_shape: won ? won.shape : null,
      window: { from, to },
      tried,
      surfaces,
      reading: won
        ? `the key API answers this park with the client id shaped "${won.shape}" — Yango can be `
          + `collected without a cookie, and the weekly paste can stop. ${live.length} of `
          + `${surfaces.length} surfaces answer here`
          + (gone.length ? `; ${gone.length} do not exist on this host (${gone.join(', ')}), so what `
            + 'the collector reads from them has to be rebuilt from what does, not repointed at it' : '')
        : tried.every((t) => t.status === 401 || t.status === 403)
          ? 'the key alone is refused by every client id shape tried. Either the key is not '
            + 'entitled to this park on the fleet API, or the real client id is a value only the '
            + 'Yango portal can show — paste it as YANGO_CLIENT_ID and run this again'
          : 'no shape answered 200; read the bodies above, they carry the provider\u2019s own words',
      note: 'Read-only. One list call per written-down path, one park, four written-down client id '
        + 'shapes. Nothing the caller sends becomes part of any request, and only the first 240 '
        + 'characters of each answer are returned.',
    });
  }));

  /* ── WHAT EACH PLATFORM ACTUALLY PAYS THE COMPANY, AND ON WHICH DATE ─────
     The dashboard's "bank payout" has never been a payout. api/reconcile_
     routes.js:303 sums driver_payout_day.earnings by month and calls the total
     bank_payout — that is Uber's weekly PER-DRIVER earnings spread over the
     days they were earned, which is a different event from a transfer landing
     in the company's account.

     THE "7.1% APART" THIS COMMENT CARRIED WAS A WRONG-WEEK COMPARISON AND IS
     RETRACTED. It read: "Measured on the closed week Mon 7 – Sun 13 Sep 2026
     (Ecosine): the dashboard says 110,962.09 and Uber's own books say the wire
     was 103,567.54. 7.1% apart, and not the same quantity." The arithmetic is
     sound — 7,394.55 / 103,567.54 = 7.14% — and the two figures are not the
     same week, which is the whole reason they disagreed by that much.
     103,567.54 was wired on MONDAY 2026-09-07 and, by the cadence in
     src/sources/uber_payout.js, a Monday wire settles the Mon–Sun week that
     ended the day before — so it settles 31 Aug – 6 Sep. The wire settling
     7–13 Sep is the one paid Monday 2026-09-14, and it is 111,179.66. Asked of
     Uber live on 2026-09-17 and put beside our own 110,962.09, the difference
     is AED 217.57: 0.20%, not 7.1%.

     The DISTINCTION the paragraph above draws survives intact and is the
     reason these probes exist — a week of per-driver earnings is not a wire,
     and the two answer different questions. What does not survive is the idea
     that they are seven percent apart. They agree to a fifth of one percent,
     and that is a stronger argument for keeping both registers than the wrong
     number ever was.

     Uber's side of that is settled: REPORT_TYPE_PAYMENTS_ORGANIZATION carries
     `Payouts : Transferred To Bank Account` and the four balance identities
     close to the fils (docs/COVERAGE.md). These two probes ask the same
     question of the other two platforms that move money for this operator.

     Both are READ-ONLY and return SHAPE, never rows: a count, the field names,
     the earliest and latest date seen, and a total. No driver, no order, no
     account number and no token leaves here. */

  /* Bolt. The Fleet Owner Portal serves the fleet's own finances on three
     paths that the collector has never called — found by reading the portal's
     published bundle (fleets.bolt.eu, apiProvider chunk, version 3.2295.0):

       getPayouts             GET,  no arguments. {list:[{id,sum,currency,finished}]}
       getFleetBalanceSummary POST, no arguments.
       getFleetBalanceDetails POST, takes a window.

     `finished` is a unix SECOND, which is the whole point: Bolt dates each
     payout individually, so unlike Uber this is exact per date with nothing to
     divide. Asked per fleet, because the two fleets are two portal owners with
     two refresh tokens and one of them has historically been missing. */
  app.get('/api/probe/bolt/payouts', wrap(async (req, res) => {
    await loadSettings();
    const companies = config.bolt.companies || [];
    if (!companies.length) return res.status(400).json({ error: 'no Bolt companies configured' });
    const want = ['ecosine', 'egari'].includes(String(req.query.fleet)) ? String(req.query.fleet) : null;
    const asked = want ? companies.filter((c) => c.fleet === want) : companies;
    if (!asked.length) {
      return res.status(400).json({ error: `no Bolt company configured for fleet "${want}"`,
        fleets_configured: companies.map((c) => c.fleet) });
    }

    /* The field names, the count, and the span — never the rows. Same rule as
       shapeOf() in the Yango probe below and for the same reason: a collector
       is written against field names, and a 240-character slice of one record
       is not enough to read them off. */
    const shapeOf = (rows) => {
      const seen = new Map();
      for (const r of rows.slice(0, 50)) {
        if (!r || typeof r !== 'object') continue;
        for (const [k, v] of Object.entries(r)) {
          const t = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
          const had = seen.get(k);
          if (!had) seen.set(k, { key: k, types: [t], nonNull: t !== 'null' ? 1 : 0 });
          else { if (!had.types.includes(t)) had.types.push(t); if (t !== 'null') had.nonNull += 1; }
        }
      }
      return [...seen.values()].map((f) => ({ key: f.key, type: f.types.join('|'),
        non_null_of_sampled: f.nonNull }));
    };

    /* SEVEN DAYS, NOT NINETY. getFleetBalanceDetails refuses a 90-day window
       with code 25810 DATE_RANGE_TOO_BIG and answers over nine days and over
       one (measured 2026-09-23). This default was ninety for the probe's whole
       life, so every run reported the balance ledger as refused and nobody
       learned it held the week's payout. See src/sources/bolt_balance.js. */
    const to = req.query.to || dubaiIso();
    const from = req.query.from || dubaiIso(new Date(Date.now() - BALANCE_WINDOW_DAYS * 864e5));

    const out = [];
    for (const c of asked) {
      const { at, err } = await boltPortalToken(c);
      if (!at) { out.push({ fleet: c.fleet, error: err }); continue; }
      const hdr = { authorization: `Bearer ${at}`, 'content-type': 'application/json' };
      const q = `?language=en-us&version=FO.3.856&company_id=${c.companyId}&user_id=${c.userId}&brand=bolt`;
      const call = async (path, method, body) => {
        try {
          const { status, data } = await http(`${config.bolt.portalBase}/${path}${q}`, {
            method, timeoutMs: 30000, retries: 0, headers: hdr,
            ...(body ? { body: JSON.stringify(body) } : {}),
          });
          /* Bolt answers HTTP 200 on a refusal and puts the truth in its own
             `code` field — the trap src/sources/bolt.js:AUTH_CODES exists for.
             Both numbers are returned so a reader cannot mistake one for the
             other. */
          return { http: status, code: data?.code ?? null, message: data?.message ?? null,
            error_hint: data?.error_hint ?? null, data: data?.data ?? null };
        } catch (e) { return { http: null, error: String(e.message || e).slice(0, 160) }; }
      };

      const payouts = await call('getPayouts', 'GET', null);
      const list = Array.isArray(payouts.data?.list) ? payouts.data.list : null;
      /* The span and the total, which is what makes this worth collecting. A
         payout list with one row a week for ninety days is a settlement
         schedule; a list with one row is a coincidence. */
      const stamps = list ? list.map((r) => Number(r.finished)).filter(Number.isFinite) : [];
      const sums = list ? list.map((r) => Number(r.sum)).filter(Number.isFinite) : [];
      /* THE FLEET'S DAY, NOT UTC'S — and on this route that is not pedantry.
         Dubai is UTC+4 all year, so a payout Bolt finishes at 02:00 local is
         22:00 the previous day in UTC, and a toISOString().slice(0,10) here
         would file it on the wrong date. The whole point of this probe is that
         Bolt dates each payout exactly; getting the date wrong in the act of
         proving the date is exact is the worst available outcome.
         test/probe_window_dubai.test.mjs forbids the UTC spelling outright,
         and it caught this line. */
      const dayOf = (sec) => dubaiIso(new Date(sec * 1000));

      out.push({
        fleet: c.fleet,
        getPayouts: {
          http: payouts.http, code: payouts.code, message: payouts.message,
          rows: list ? list.length : null,
          fields: list && list.length ? shapeOf(list) : null,
          earliest: stamps.length ? dayOf(Math.min(...stamps)) : null,
          latest: stamps.length ? dayOf(Math.max(...stamps)) : null,
          distinct_days: stamps.length ? new Set(stamps.map(dayOf)).size : null,
          currencies: list ? [...new Set(list.map((r) => r.currency).filter(Boolean))] : null,
          total: sums.length ? Number(sums.reduce((a2, b2) => a2 + b2, 0).toFixed(2)) : null,
        },
        /* VALUES, NOT KEY NAMES, for the two balance paths. Key names were all
           this ever returned, which is how a ledger holding the week's payout
           sat unread: the probe proved the path answered and never said what
           it answered. These are the FLEET's balance lines — its own money,
           the same kind of figure the Finance page already shows — and
           balanceValues() drops any key naming a person or an account and
           redacts any value shaped like one, so the route's promise below
           still holds. */
        getFleetBalanceSummary: await (async () => {
          const r = await call('getFleetBalanceSummary', 'POST', {});
          return { http: r.http, code: r.code, message: r.message,
            top_level_keys: r.data && typeof r.data === 'object' ? Object.keys(r.data).slice(0, 25) : null,
            values: Number(r.code) === 0 ? balanceSummary(r.data) : null };
        })(),
        getFleetBalanceDetails: await (async () => {
          const r = await call('getFleetBalanceDetails', 'POST',
            { start_date: from, end_date: to, offset: 0, limit: 25 });
          const stats = { dropped_keys: 0, redacted_values: 0 };
          const values = Number(r.code) === 0 && r.data && typeof r.data === 'object'
            ? balanceValues(r.data, 0, stats) : null;
          return { http: r.http, code: r.code, message: r.message, window: [from, to],
            top_level_keys: r.data && typeof r.data === 'object' ? Object.keys(r.data).slice(0, 25) : null,
            values, withheld: values ? stats : null };
        })(),
      });
    }

    res.json({
      window: [from, to],
      host: config.bolt.portalBase,
      fleets: out,
      note: 'Read-only. getPayouts is summarised as counts and totals; the two balance paths '
        + 'return the fleet\u2019s own balance lines as values. No driver and no account number '
        + 'leaves this route: keys naming either are dropped and values shaped like either are '
        + 'redacted, and `withheld` counts both. Bolt answers HTTP 200 on a refusal and puts the '
        + 'refusal in its own `code` field, so both are printed.',
    });
  }));

  /* Yango. THE LEDGER IS NOT MISSING — WE WERE ASKING v1.
     ──────────────────────────────────────────────────────────────────────
     src/sources/yango.js says, in a comment that has stood since the key host
     was adopted: "/v1/parks/transactions/list and /v1/parks/summary/drivers/
     list both answer 404 path_not_found, so the ledger and the weekly
     per-driver aggregate stay on the console host and stay refused". The 404
     is real. The conclusion drawn from it is not: Yango's own published Fleet
     API index (fleet.yango.com/docs/api/en) lists SEVEN transaction paths and
     every one of them is v2 or v3. There is no v1 under Transactions at all.

       POST /v2/parks/transactions/list             park ledger, event_at window,
                                                    cursor, limit up to 1000
       POST /v2/parks/transactions/categories/list  what each row means
       POST /v2/parks/driver-profiles/transactions/list
       POST /v2/parks/orders/transactions/list

     So this asks BOTH versions of both paths, side by side, in one answer.
     Two 404s and two 200s is the finding; four 404s would mean the docs
     describe a product this key is not entitled to, which is a different
     finding and needs a different fix. Neither is worth guessing at. */
  /* YANGO'S WEEKLY SUMMARY, REBUILT, BESIDE EVERY WEEK THE CONSOLE DELIVERED.
     The console's per-driver weekly aggregate stops at the week ending
     2026-09-06 because Yandex's edge refuses this server; the trips and the
     payment ledger it summarised keep arriving on the API key. This puts the
     rebuild (src/yango_rebuild.js) next to the 855 driver-weeks the console
     did deliver and reports, per figure and per candidate formula, how many
     agree — which is what decides whether the collector may write rebuilt
     rows at all. Database only: no provider is asked, and no driver id or
     name is in the answer. */
  app.get('/api/probe/yango/weekly-rebuild', wrap(async (req, res) => {
    const ISO = /^\d{4}-\d{2}-\d{2}$/;
    /* Calendar arithmetic on dates pinned to 00:00Z, never a clock: the only
       clock read is dubaiIso(), so "today" is Dubai's. */
    const monday = (d) => {
      const x = new Date(`${d}T00:00:00Z`);
      x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
      return isoDay(x);
    };
    const lastClosed = (() => {
      const x = new Date(`${monday(dubaiIso())}T00:00:00Z`);
      x.setUTCDate(x.getUTCDate() - 7);
      return isoDay(x);
    })();
    const { rows: [first] } = await pool.query(
      `SELECT to_char(min(period_start), 'YYYY-MM-DD') AS s FROM driver_performance WHERE platform = 'yango'`);
    const from = monday(ISO.test(String(req.query.from || '')) ? String(req.query.from) : (first?.s || lastClosed));
    const to = monday(ISO.test(String(req.query.to || '')) ? String(req.query.to) : lastClosed);
    if (from > to) return res.status(400).json({ error: `from (${from}) is after to (${to})` });
    const { compareRebuild } = await import('../src/yango_rebuild.js');
    res.set('cache-control', 'no-store');
    res.json(await compareRebuild(pool, { from, to }));
  }));

  app.get('/api/probe/yango/ledger', wrap(async (req, res) => {
    await loadSettings();
    const park = config.yango.parkId || '';
    const key = config.yango.apiKey || '';
    const clientId = get('YANGO_CLIENT_ID') || (park ? `taxi/park/${park}` : '');
    if (!park || !key) {
      return res.status(400).json({ error: 'YANGO_PARK_ID and YANGO_API_KEY must both be set' });
    }
    const HOST = 'https://fleet-api.yango.tech';
    const hdrs = { 'X-API-Key': key, 'X-Client-ID': clientId,
      'content-type': 'application/json', 'Accept-Language': 'en' };

    const to = req.query.to || dubaiIso();
    const from = req.query.from || dubaiIso(new Date(Date.now() - 30 * 864e5));
    const at = (d, end) => `${d}T${end ? '23:59:59' : '00:00:00'}+04:00`;

    const shapeOf = (rows) => {
      const seen = new Map();
      for (const r of rows.slice(0, 50)) {
        if (!r || typeof r !== 'object') continue;
        for (const [k, v] of Object.entries(r)) {
          const t = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
          const had = seen.get(k);
          if (!had) seen.set(k, { key: k, types: [t], nonNull: t !== 'null' ? 1 : 0 });
          else { if (!had.types.includes(t)) had.types.push(t); if (t !== 'null') had.nonNull += 1; }
        }
      }
      return [...seen.values()].map((f) => ({ key: f.key, type: f.types.join('|'),
        non_null_of_sampled: f.nonNull }));
    };

    const call = async (path, body, recordKey) => {
      try {
        const { status, data } = await http(`${HOST}${path}`, {
          method: 'POST', timeoutMs: 30000, retries: 0, headers: hdrs, body: JSON.stringify(body),
        });
        const isJson = typeof data === 'object' && data !== null;
        const rows = isJson && recordKey && Array.isArray(data[recordKey]) ? data[recordKey] : null;
        return { path, status,
          top_level_keys: isJson && !Array.isArray(data) ? Object.keys(data).slice(0, 20) : null,
          rows: rows ? rows.length : null,
          fields: rows && rows.length ? shapeOf(rows) : null,
          /* 240 characters of the provider's own words. On a 404 that is the
             whole of the answer; on a 200 it is a header and a first row, and
             the field list above is what a mapper is written from. */
          body_starts: (typeof data === 'string' ? data : JSON.stringify(data ?? null)).slice(0, 240) };
      } catch (e) { return { path, status: null, error: String(e.message || e).slice(0, 160) }; }
    };

    const ledgerBody = (limit) => ({
      query: { park: { id: park, transaction: { event_at: { from: at(from), to: at(to, true) } } } },
      limit,
    });
    const tried = [
      await call('/v1/parks/transactions/list', ledgerBody(5), 'transactions'),
      await call('/v2/parks/transactions/list', ledgerBody(50), 'transactions'),
      await call('/v1/parks/transactions/categories/list', { query: { park: { id: park } } }, 'categories'),
      await call('/v2/parks/transactions/categories/list', { query: { park: { id: park } } }, 'categories'),
    ];
    const v2 = tried.find((t) => t.path === '/v2/parks/transactions/list');
    const v1 = tried.find((t) => t.path === '/v1/parks/transactions/list');

    /* WHAT THE LEDGER IS MADE OF, which decides what can be collected from it.
       ──────────────────────────────────────────────────────────────────────
       Knowing the endpoint answers is half the finding. The other half is
       which of Yango's categories actually carry money for this park — 89
       categories are published and a park uses a handful. src/sources/yango.js
       says today that "an order carries no commission field, and Yango's
       commission is about 24% of the gross", and that sentence is the reason
       driver_performance.earnings holds the GROSS for this provider while the
       column is described to a reader as "the money that arrived". If a
       commission category is in here with a sum against it, that absence has a
       source and can stop being an absence.

       A category id, a name and a total are not a record: no driver, no order
       and no timestamp goes into this aggregate, and it is the smallest thing
       that can answer "is the commission in here". Pages the whole window
       rather than sampling it, because a category that appears twice in fifty
       rows and four hundred times in the month is exactly the one worth
       knowing about. */
    let byCategory = null;
    let ledgerSpan = null;
    if (v2?.status === 200) {
      const totals = new Map();
      let cursor = null, pages = 0, rows = 0, earliest = null, latest = null;
      /* Capped at forty pages of a thousand. A park that moves more than forty
         thousand ledger rows in the asked window returns what was counted and
         says the count is partial — a silent truncation would read as "this is
         all there is", which is the one thing a probe must never imply. */
      while (pages < 40) {
        const body = { ...ledgerBody(1000), ...(cursor ? { cursor } : {}) };
        const { status, data } = await http(`${HOST}/v2/parks/transactions/list`, {
          method: 'POST', timeoutMs: 45000, retries: 0, headers: hdrs, body: JSON.stringify(body),
        });
        if (status !== 200 || !Array.isArray(data?.transactions)) break;
        for (const t of data.transactions) {
          const k = `${t.category_id}\u0000${t.category_name || ''}\u0000${t.group_id || ''}`;
          const amt = Number(t.amount);
          const cur = totals.get(k) || { rows: 0, sum: 0, negative: 0, positive: 0 };
          cur.rows += 1;
          if (Number.isFinite(amt)) { cur.sum += amt; if (amt < 0) cur.negative += 1; else cur.positive += 1; }
          totals.set(k, cur);
          const day = String(t.event_at || '').slice(0, 10);
          if (day) {
            if (!earliest || day < earliest) earliest = day;
            if (!latest || day > latest) latest = day;
          }
        }
        rows += data.transactions.length;
        pages += 1;
        cursor = data.cursor || null;
        if (!cursor || !data.transactions.length) break;
      }
      byCategory = [...totals.entries()]
        .map(([k, v]) => {
          const [category_id, category_name, group_id] = k.split('\u0000');
          return { category_id, category_name, group_id, rows: v.rows,
            sum: Number(v.sum.toFixed(2)), rows_negative: v.negative, rows_positive: v.positive };
        })
        .sort((x, y) => Math.abs(y.sum) - Math.abs(x.sum));
      ledgerSpan = { rows, pages, earliest, latest, complete: pages < 40 || !cursor };
    }

    /* The whole published vocabulary, so a category that appears in NO row
       this window is still visible to whoever writes the collector. is_
       affecting_driver_balance is the field that separates the park's own
       money from a driver's. */
    const catList = tried.find((t) => t.path === '/v2/parks/transactions/categories/list');
    let categories = null;
    if (catList?.status === 200) {
      const { data } = await http(`${HOST}/v2/parks/transactions/categories/list`, {
        method: 'POST', timeoutMs: 30000, retries: 0, headers: hdrs,
        body: JSON.stringify({ query: { park: { id: park } } }),
      });
      categories = Array.isArray(data?.categories)
        ? data.categories.map((c) => ({ id: c.id, name: c.name, group_id: c.group_id,
          group_name: c.group_name, affects_driver_balance: c.is_affecting_driver_balance }))
        : null;
    }

    res.json({
      host: HOST,
      park_id: { len: park.length, head: park.slice(0, 4), tail: park.slice(-4) },
      client_id_shape: clientId.startsWith('taxi/park/') ? 'taxi/park/<park id>' : 'the stored YANGO_CLIENT_ID',
      window: [from, to],
      tried,
      ledger_span: ledgerSpan,
      by_category: byCategory,
      categories,
      reading: v2?.status === 200 && v1?.status === 404
        ? 'the ledger exists and is v2. The 404 recorded in src/sources/yango.js is a 404 on a '
          + 'path that has never existed — Yango publishes no v1 under Transactions — and the '
          + 'conclusion drawn from it, that the ledger is only on the refused console host, is '
          + 'wrong. It can be collected off the API key, with no cookie.'
        : v2?.status === 200
          ? 'the v2 ledger answers'
          : 'the v2 ledger does not answer here — read the bodies above, they carry the '
            + 'provider’s own words, and a 401/403 is a different problem from a 404',
      note: 'Read-only. Shape and counts only; no transaction row leaves this route.',
    });
  }));

  app.get('/api/probe/fms/window', wrap(async (req, res) => {
    await loadSettings();
    const from = String(req.query.from || '').slice(0, 10);
    const to = String(req.query.to || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      return res.status(400).json({ error: 'from and to are required as YYYY-MM-DD' });
    }
    /* An allowlist, not a passthrough: the caller chooses BETWEEN two named
       report operations and cannot name a third. */
    const OPS = { trips: 'GetTripPassenger', alerts: 'GetAlertData' };
    const op = OPS[String(req.query.op || 'trips')];
    if (!op) {
      return res.status(400).json({ error: `op must be one of ${Object.keys(OPS).join(', ')}` });
    }
    const dot = (d) => d.replace(/-/g, '.');
    const out = [];
    for (const f of (config.fms.fleets || [])) {
      if (!f.username || !f.password) { out.push({ fleet: f.fleet, skipped: 'no credential' }); continue; }
      try {
        const url = `${config.fms.base}/${op}?${qs({
          username: f.username, Password: f.password, vehicleno: 'ALL',
          fromdate: dot(from), todate: dot(to),
        })}`;
        const { status, data } = await http(url, { timeoutMs: 120000, retries: 0 });
        const arr = Array.isArray(data?.Data) ? data.Data : null;
        out.push({
          fleet: f.fleet,
          http: status,
          top_level_keys: data && typeof data === 'object' ? Object.keys(data).slice(0, 20) : [],
          message: data?.Message || data?.message || data?.error || null,
          records: arr ? arr.length : null,
          /* Field NAMES only. A telematics row carries positions and a plate,
             which is the fleet's own data and does not need to leave here to
             answer whether the window is empty. */
          fields: arr && arr.length ? Object.keys(arr[0]).slice(0, 40) : [],
          first_start: arr && arr.length ? String(arr[0]['Start Time'] || '').slice(0, 19) : null,
        });
      } catch (e) { out.push({ fleet: f.fleet, error: String(e).slice(0, 220) }); }
    }
    res.json({ window: [from, to], operation: op, fleets: out });
  }));

  /* GET /api/probe/movement?which=fms_activity|yango_track|bolt_states|cabman_cadence
     — read-only, one probe per request, shape only. See api/probe_movement.js. */
  movementRoutes(app, { wrap });
  rechargeRoutes(app, { wrap });

  log.info('api', 'probe routes mounted (read-only, allowlisted)');
}

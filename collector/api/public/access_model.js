/* WHO MAY SEE WHAT — the one definition, shared by the server and the page.
   ─────────────────────────────────────────────────────────────────────────
   collector/docs/ULM-DESIGN.md §6 is the design this encodes: the classes
   of data, four levels, fourteen built-in roles and the actions each may take.
   It lives in api/public/ so the browser imports the SAME object the server
   enforces with. Two copies — one deciding and one drawing — is how a page ends
   up offering a door the server then slams, or hiding one it would have
   opened; the server is the authority, and this file is only ever read by the
   page to draw what the server has already decided.

   No Node imports here: it is loaded by the browser as an ES module. */

/* The classes. `group` orders them in the Access screens; `plain` is the name
   a person reads in "not shown to your role: <plain>". */
export const CLASSES = Object.freeze([
  { code: 'ID', name: 'Driver identity', plain: 'driver names and ids', group: 'People',
    desc: 'Names, photos and platform numbers of drivers' },
  { code: 'CT', name: 'Contact', plain: 'contact details', group: 'People',
    desc: 'Phone numbers and email addresses' },
  { code: 'DOC', name: 'ID documents', plain: 'ID document numbers', group: 'People',
    desc: 'Emirates ID, licence, passport and permit numbers and their expiry dates' },
  { code: 'EARN', name: 'Driver earnings', plain: 'what each driver earned', group: 'People',
    desc: 'What each driver earned' },
  { code: 'CASH', name: 'Driver cash', plain: 'driver cash', group: 'People',
    desc: 'Deposits, advances, salary lines, balances, the advance limit and receipts' },
  { code: 'COND', name: 'Conduct', plain: 'driver conduct', group: 'People',
    desc: 'Safety events, ratings, quality and cancellations by driver' },
  { code: 'ACCUSE', name: 'Accusations', plain: 'who is named as a likely culprit', group: 'People',
    desc: 'Pages that say who most likely did something, such as a trip without a booking' },
  /* DRIVER PAY IS ITS OWN CLASS (2026-12-28). Pay sat under Payouts, which is what a
     platform paid the company, so an Analyst read each driver's name beside the
     salary the moment sign-in was required, and somebody refused was told that
     "platform payouts" were withheld. */
  { code: 'SAL', name: 'Driver pay', plain: 'driver pay', group: 'People',
    desc: 'Salary, commission, pay runs, end of service, bank file and what a driver asks about pay' },
  { code: 'REV', name: 'Revenue', plain: 'company revenue', group: 'Company',
    desc: 'What the company earned, before and after platform fees' },
  { code: 'PAY', name: 'Payouts', plain: 'platform payouts', group: 'Company',
    desc: 'What the platforms paid out, and what reached the bank' },
  { code: 'BK', name: 'Bookings', plain: 'individual bookings', group: 'Company',
    desc: 'Every trip' },
  { code: 'LOC', name: 'Location', plain: 'locations', group: 'Company',
    desc: 'Live positions, routes, pickup and drop-off places' },
  { code: 'VEH', name: 'Cars', plain: 'cars', group: 'Company',
    desc: 'Cars, how much they are used and their papers' },
  { code: 'GAR', name: 'Garage costs', plain: 'garage costs', group: 'Company',
    desc: 'What each repair cost, invoices and who paid. That a car is in a garage is under Cars' },
  { code: 'COST', name: 'Company costs', plain: 'company costs', group: 'Company',
    desc: 'Supplier bills, office costs, monthly pay and Salik totals, and which months are closed' },
  { code: 'PAX', name: 'Passengers', plain: 'passenger details', group: 'Company',
    desc: 'Hotel guests, room numbers and trip purposes' },
  { code: 'HR', name: 'HR export', plain: 'HR records', group: 'Records',
    desc: 'The list of drivers kept by HR' },
  { code: 'MRG', name: 'Same-person decisions', plain: 'same-person decisions', group: 'Records',
    desc: 'Which records are one person, and merges' },
  { code: 'AUDIT', name: 'Audit log', plain: 'the audit log', group: 'Records',
    desc: 'Who saw and did what' },
  { code: 'CRED', name: 'Platform logins', plain: 'platform logins and collection controls', group: 'System',
    desc: 'The logins of the platforms, and collecting from them' },
  { code: 'SYS', name: 'System health', plain: 'system health', group: 'System',
    desc: 'What is collected, and how new it is' },
  { code: 'RAW', name: 'Raw records', plain: 'raw provider records', group: 'System',
    desc: 'Exactly what a platform sent, before it is read' },
]);
export const CLASS_CODES = Object.freeze(CLASSES.map((c) => c.code));
export const CLASS = Object.freeze(Object.fromEntries(CLASSES.map((c) => [c.code, c])));

/* Levels, weakest first. There is no pseudonymised level: the operator ruled
   "no fake ids, everything real" (2026-09-26). A role either sees the real
   value, the real value's last characters (M), totals only (A), or nothing —
   and nothing is always shown as absent with its reason. */
export const LEVELS = Object.freeze(['', 'A', 'M', 'F']);
export const LEVEL_NAME = Object.freeze({ F: 'Full', M: 'Masked', A: 'Totals only', '': 'Hidden' });
export const rank = (l) => Math.max(0, LEVELS.indexOf(l || ''));
export const maxLevel = (a, b) => (rank(a) >= rank(b) ? (a || '') : (b || ''));
export const minLevel = (a, b) => (rank(a) <= rank(b) ? (a || '') : (b || ''));

/* Actions. Reading is never implied by an action and an action is never
   implied by reading (§8). */
export const CAPS = Object.freeze([
  { code: 'cash.record', name: 'Record cash, advances and receipts', note: 'Above a limit they confirm it is them' },
  { code: 'cash.import', name: 'Preview an imported cash sheet', note: 'Only for people already on file' },
  { code: 'cash.import.commit', name: 'Record an imported cash sheet', note: 'Never the person who prepared it' },
  { code: 'cash.policy', name: 'Move the advance limit', note: 'A reason is required' },
  { code: 'finance.import', name: 'Import statement days', note: '' },
  { code: 'finance.verify', name: 'Ask Uber to confirm payouts', note: 'Counts against Uber’s daily limit' },
  { code: 'hr.import', name: 'Import the HR export', note: 'They confirm it is them first' },
  { code: 'identity.decide', name: 'Decide same-person pairs', note: '' },
  { code: 'identity.merge', name: 'Merge two people', note: 'A second person approves it, and must see cash if a balance moves' },
  { code: 'credentials.test', name: 'Test platform logins', note: '' },
  { code: 'credentials.write', name: 'Apply platform logins', note: 'They confirm it is them first. What is saved is never shown again' },
  { code: 'fleets.link', name: 'Link platform accounts to fleets and choose fleet names', note: 'Changes who can see which cars and drivers' },
  { code: 'collector.run', name: 'Run collection now', note: '' },
  { code: 'collector.backfill', name: 'Collect the last 12 months again', note: 'Counts against the platforms’ limits. One at a time' },
  { code: 'collector.probe', name: 'Try a platform connection', note: 'Counts against the platform’s limits' },
  { code: 'analyst.run', name: 'Run the analyst', note: 'Sends a brief with real names to an outside AI model' },
  { code: 'calendar.edit', name: 'Add a calendar event', note: '' },
  { code: 'finding.own', name: 'Take and close a finding', note: 'Kept with who did it' },
  { code: 'access.manage', name: 'Invite people, give and take back access', note: 'Never more than they hold themselves. A sensitive role needs a second Owner' },
  { code: 'export', name: 'Download CSV exports', note: 'Only what is shown in full. Every file carries the name and the time' },
  /* The chat assistant (api/agent_routes.js). Every person role holds it —
     "for now anyone" (the operator, 2026-10-09) — and it reads nothing a role
     cannot already read: each of its tools is that role's own GET. */
  { code: 'agent.ask', name: 'Ask the assistant', note: 'Reads only what this role already sees. Forgets after 24 hours' },
  /* Low-performer watch lists (api/lowperf_routes.js): save the people below
     target on a day and follow them. The Owner and the Operations managers —
     the operator's ruling of 2026-10-19. */
  { code: 'watchlist.edit', name: 'Keep low-performer watch lists', note: 'Save, rename, add to, remove from and archive a list' },
  /* Driver category (api/driver_category_routes.js, FIX-STATUS DCT): Company ·
     New / Commissioned / Fixed Salary, Investor, Cancelled. "HR or operations
     both should be able to do it" — the operator, 2026-12-17 — so the HR
     officer and the Operations manager hold it, and the Owner holds every cap. */
  { code: 'drivers.categorise', name: 'Set a driver\'s category', note: 'Every change is kept, dated, with who made it' },
  /* Driver tiers (FIX-STATUS TIER): the threshold sets and a person's
     override, "as set by admin" (the operator, 2026-12-17) — the Owner and
     the Access admin, as the plan agreed. */
  { code: 'tiers.configure', name: 'Set tier thresholds and override a tier', note: 'Every change is kept, with its reason' },
  /* The garage (docs/GARAGE-PLAN.md "Access"): the plan's split, approved with
     the garage rulings of 2026-10-14. */
  { code: 'garage.record', name: 'Open and update garage visits', note: 'Every change is kept, with who made it' },
  { code: 'garage.cost', name: 'Enter garage work lines and invoices', note: 'A mistake is voided with a reason, never deleted' },
  { code: 'garage.assign', name: 'Set who is responsible for a car', note: '' },
  { code: 'garage.list', name: 'Keep the list of garages', note: 'A garage no longer used is retired, never deleted' },
  /* Tesla control (api/tesla_control_routes.js, FIX-STATUS TCTL): "They need to be
     able to see tesla, control from here" (the operator, 2026-12-29), said of
     Operations. The dispatcher gets what cannot let anybody into a car. */
  { code: 'tesla.control', name: 'Send a command to a Tesla', note: 'Lights, locking, cooling, charging and the like. Also turns control off. Every command is kept, with who sent it' },
  { code: 'tesla.open', name: 'Unlock, open or start a Tesla', note: 'They confirm it is them first. Only while the car is parked' },
  { code: 'tesla.switch', name: 'Turn Tesla control on and set its monthly limit', note: 'They confirm it is them first' },
  /* The desk of a shift (FIX-STATUS OPSDAY, 2026-12-30). The operator's own words, asked
     which of these a dispatcher may do: "All, texts included". Until then the plan and
     the handover asked for the garage's right or for HR's, so the Dispatcher read the
     shift and could write none of it. */
  { code: 'desk.record', name: 'Plan shifts, hand over cars, write down calls, accidents and why a car stands', note: 'Every change is kept, with who made it' },
  { code: 'texts.send', name: 'Send a text to drivers', note: 'They sign in first. A text to more than 20 drivers waits for a second person' },
  /* "Operations Manager can record cash, Accounts will have to accept that" (the
     operator, 2026-12-30): it is on no account until somebody of Accounts has it. */
  { code: 'cash.take', name: 'Take cash from a driver, for Accounts to accept', note: 'It counts only when Accounts has accepted it' },
  /* The cost book (docs/COMPANY-SYSTEM-PLAN.md 6.4). */
  { code: 'cost.record', name: 'Record costs, monthly totals and Salik statements', note: 'A mistake is undone by a second entry, never deleted' },
  { code: 'cost.approve', name: 'Approve a cost as the second person', note: 'Never one you entered yourself' },
  { code: 'driver.charge', name: 'Decide that a driver pays part of a cost', note: 'Writes one line on the driver\'s account; never for a cost you entered yourself' },
  { code: 'period.close', name: 'Close a month', note: 'Nothing dated in it can be added after that' },
  { code: 'period.reopen', name: 'Reopen a closed month', note: 'With a reason, kept with the name' },
  { code: 'cost.policy', name: 'Set the approval limit and the other figures the cost book works by', note: 'Every change is dated and kept' },
]);
export const CAP_CODES = Object.freeze(CAPS.map((c) => c.code));
export const CAP = Object.freeze(Object.fromEntries(CAPS.map((c) => [c.code, c])));

const lv = (spec) => Object.freeze(Object.fromEntries(
  spec.trim().split(/\s+/).map((t) => { const [c, l = 'F'] = t.split(':'); return [c, l]; })));

/* The fourteen roles (§6.3). `levels` lists what the role holds; a class it
   does not list is hidden. `caps` lists the actions. The Owner holds every
   class at F and every action. `device` roles are held by a screen, never by
   a person. */
export const ROLES = Object.freeze([
  { code: 'OWN', name: 'Owner',
    desc: 'Runs the company. Sees and does everything, and is the only role that can hand out the sensitive grants.',
    levels: lv(CLASS_CODES.join(' ')), caps: CAP_CODES },
  { code: 'MGT', name: 'Management',
    desc: 'Senior managers. Everything except platform logins and raw records; ID documents and HR rows masked.',
    levels: lv('ID CT DOC:M EARN CASH COND ACCUSE SAL REV PAY BK LOC VEH HR:M MRG SYS PAX GAR COST'),
    caps: ['garage.assign', 'cost.approve', 'driver.charge', 'period.close', 'identity.decide', 'identity.merge', 'tiers.configure', 'analyst.run', 'calendar.edit', 'finding.own', 'export', 'agent.ask'] },
  { code: 'FIN', name: 'Finance manager',
    desc: 'Money in and money out: revenue, platform payouts, driver earnings, driver cash and driver pay.',
    levels: lv('ID CT EARN CASH SAL REV PAY BK VEH SYS PAX GAR COST'),
    caps: ['cost.record', 'cost.approve', 'driver.charge', 'period.close', 'cash.record', 'cash.import', 'cash.import.commit', 'cash.policy', 'finance.import', 'finance.verify', 'export', 'agent.ask'] },
  { code: 'CLK', name: 'Cash desk',
    desc: 'Records cash handed in, advances and receipts. Sees drivers and their cash, nothing else — and, beside a PowerDrive wallet, that driver\'s phone numbers.',
    levels: lv('ID CASH SYS'),
    caps: ['cash.record', 'cash.import', 'agent.ask'] },
  { code: 'OPS', name: 'Operations manager',
    desc: 'Runs the fleets day to day: drivers, trips, conduct, earnings and the live map.',
    levels: lv('ID CT EARN COND ACCUSE REV BK LOC VEH SYS PAX:A GAR'),
    caps: ['tesla.control', 'tesla.open', 'desk.record', 'texts.send', 'cash.take', 'garage.record', 'garage.cost', 'garage.assign', 'garage.list', 'collector.run', 'calendar.edit', 'finding.own', 'watchlist.edit', 'drivers.categorise', 'tiers.configure', 'export', 'agent.ask'] },
  { code: 'DSP', name: 'Dispatcher',
    desc: 'Live map, bookings, driver contact, the shift plan, handovers and texts. Conduct as totals only; no money.',
    levels: lv('ID CT COND:A BK LOC VEH SYS PAX:A'),
    caps: ['tesla.control', 'desk.record', 'texts.send', 'export', 'agent.ask'] },
  { code: 'HRO', name: 'HR officer',
    desc: 'ID documents, the HR export, conduct, and deciding who is the same person.',
    levels: lv('ID CT DOC HR MRG COND ACCUSE VEH SYS'),
    caps: ['hr.import', 'identity.decide', 'identity.merge', 'drivers.categorise', 'export', 'agent.ask'] },
  { code: 'SAF', name: 'Safety & compliance',
    desc: 'Conduct, safety events, bookings and positions. ID documents masked.',
    levels: lv('ID CT DOC:M COND ACCUSE BK LOC VEH SYS'),
    caps: ['finding.own', 'export', 'agent.ask'] },
  { code: 'TEC', name: 'Fleet technician',
    desc: 'Cars, positions and system health. Bookings as totals only.',
    levels: lv('ID VEH LOC SYS BK:A GAR'),
    caps: ['tesla.control', 'garage.record', 'garage.cost', 'export', 'agent.ask'] },
  { code: 'ANL', name: 'Analyst',
    desc: 'Performance and revenue analysis under real names. No contact, cash, pay or documents.',
    levels: lv('ID EARN COND REV PAY BK LOC VEH SYS PAX:A'),
    caps: ['analyst.run', 'export', 'agent.ask'] },
  { code: 'AUD', name: 'Auditor',
    desc: 'A time-boxed, read-only review of nearly everything. Contact, documents and HR masked — except the phone numbers beside a PowerDrive wallet, shown as its balance is.',
    levels: lv('ID CT:M DOC:M EARN CASH COND ACCUSE SAL REV PAY BK LOC VEH HR:M MRG SYS PAX:M AUDIT GAR COST'),
    caps: ['agent.ask'], timeboxed: true },
  { code: 'ACC', name: 'Access admin',
    desc: 'Manages who has access and reads the audit log. Sees no business data.',
    levels: lv('SYS AUDIT'),
    caps: ['access.manage', 'agent.ask'] },
  { code: 'CON', name: 'Connections admin',
    desc: 'Manages platform logins and links accounts to fleets. Sees no driver.',
    levels: lv('CRED SYS'),
    caps: ['credentials.test', 'credentials.write', 'fleets.link', 'collector.run', 'collector.backfill', 'collector.probe', 'agent.ask'] },
  { code: 'WALL', name: 'Wall display',
    desc: 'A screen on the wall: company totals, live counts and freshness. A device, not a person.',
    levels: lv('REV SYS BK:A LOC:A VEH:A'),
    caps: [], device: true },
]);
export const ROLE = Object.freeze(Object.fromEntries(ROLES.map((r) => [r.code, r])));

/* What only two Owners together may hand out (§6.4). A grant of any role that
   confers one of these waits for a second Owner — or, where the company has a
   single Owner, for 24 hours with every Access admin told. */
export const SENSITIVE_CLASSES = Object.freeze({ DOC: 'F', SAL: 'A', CASH: 'A', CRED: 'A', ACCUSE: 'A', AUDIT: 'A', RAW: 'A' });
export const SENSITIVE_CAPS = Object.freeze(['access.manage', 'credentials.write', 'credentials.test', 'fleets.link']);
export function roleIsSensitive(role) {
  if (!role) return false;
  if (role.code === 'OWN') return true;
  if ((role.caps || []).some((c) => SENSITIVE_CAPS.includes(c))) return true;
  return Object.entries(SENSITIVE_CLASSES).some(([c, min]) => rank(role.levels?.[c]) >= rank(min));
}

/* Does `grantor` hold at least everything `role` would confer? The ceiling:
   nobody confers more than they hold (§6.4). `grantor` is a principal's
   effective levels + caps (all fleets). */
export function withinCeiling(grantor, role) {
  if (!role) return false;
  for (const c of CLASS_CODES) {
    if (rank(role.levels?.[c]) > rank(grantor.levels?.[c])) return false;
  }
  for (const cap of role.caps || []) if (!grantor.caps?.includes(cap)) return false;
  return true;
}

/* Masking a real value: its last characters stay, everything else becomes a
   bullet. Never a placeholder, never a made-up value (§2.2). */
export function maskValue(v, cls) {
  if (v == null || v === '') return v;
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v);
  const keep = cls === 'CT' ? 2 : 4;
  if (s.length <= keep) return '•'.repeat(s.length);
  return `${'•'.repeat(Math.min(8, s.length - keep))}${s.slice(-keep)}`;
}

/* The sentence a page prints where something is withheld. `holders` is the
   list of role names that can see it, so the reader knows whom to ask. */
export function holdersOf(cls, min = 'A') {
  return ROLES.filter((r) => !r.device && rank(r.levels[cls]) >= rank(min)).map((r) => r.name);
}
export function withheldSentence(cls, { level = '', min = 'A' } = {}) {
  const c = CLASS[cls];
  const what = c ? c.plain : 'this';
  const who = holdersOf(cls, min).filter((n) => n !== 'Owner').slice(0, 3);
  if (level === 'A') return `Only totals of ${what} are shown to your role.`;
  if (level === 'M') return `${what[0].toUpperCase()}${what.slice(1)} are masked for your role.`;
  return `Not shown to your role: ${what}.${who.length ? ` ${who.join(', ')} and the Owner can see ${what}.` : ' The Owner can see them.'}`;
}
/* The same courtesy for an ACTION (RUN, 2026-12-28). A refusal printed the
   code of the right ("Your role cannot do this: garage.record.") and named
   nobody who has it, so the person at the car knew neither what was refused nor
   whom to call. */
export function rolesThatCan(caps) {
  return ROLES.filter((r) => !r.device && r.code !== 'OWN' && caps.some((c) => r.caps.includes(c))).map((r) => r.name);
}
export function cannotSentence(caps, { everyFleet = false } = {}) {
  /* Its first letter only: a whole lower-cased name said "import the hr export". */
  const name = (CAP[caps[0]]?.name || 'this change').replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
  const who = rolesThatCan(caps);
  if (everyFleet) return `Your role can do this for some fleets only, and this acts on every fleet: ${name}. Ask somebody whose access covers every fleet.`;
  return `Your role cannot do this: ${name}. ${who.length ? `${who.join(', ')} and the Owner can.` : 'Only the Owner can.'}`;
}

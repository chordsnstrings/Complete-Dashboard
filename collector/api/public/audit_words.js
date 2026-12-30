/* THE AUDIT LOG IN WORDS — one entry as one sentence.
   ─────────────────────────────────────────────────────────────────────────
   The list printed what the machine wrote: "act:cash.record", "read:/api/
   driver/profile", "{"hashed":"…"}", "user #7" (looked at as an Owner,
   2026-12-28: of the first twenty rows not one said what had changed). Here an
   entry becomes what a person did and to whom, and what it was before and
   after, from what the handler noted (api/access/audit.js changeNote).

   Pure: no page, no network, so test/access_everyday.test.mjs reads every
   action name in the source and asks for a sentence without a code in it.
   A new action nobody has put into words yet falls back to its own name with
   the punctuation taken out, never to the code. */
import { CAP, ROLE } from './access_model.js';
import { TZ } from './tz.js';

const DO = {
  'auth.login': 'Signed in', 'auth.login_failed': 'Tried to sign in with a wrong password', 'auth.login_refused': 'Tried to sign in with an account that is not active',
  'auth.logout': 'Signed out', 'auth.code_failed': 'Typed a wrong sign-in code', 'auth.recovery_code_used': 'Signed in with a recovery code',
  'auth.recovery_codes_made': 'Made new recovery codes', 'auth.recovery_codes_kept': 'Said their recovery codes are kept safe',
  'auth.password_changed': 'Changed their password', 'auth.password_change_failed': 'Typed a wrong current password',
  'auth.password_reset_by_code': 'Set a new password with a code by text',
  'auth.reset_code_sent': 'Was texted a code to set a new password', 'auth.reset_code_failed': 'Could not be texted a code to set a new password',
  'auth.reset_code_no_phone': 'Asked for a code by text, with no phone on the account', 'auth.reset_code_throttled': 'Asked for a code by text again too soon',
  'auth.reset_code_wrong': 'Typed a wrong code while setting a new password',
  'auth.phone_code_sent': 'Was texted a code to add a phone', 'auth.phone_code_failed': 'Could not be texted a code to add a phone',
  'auth.phone_code_wrong': 'Typed a wrong code while adding a phone', 'auth.phone_confirmed': 'Added a phone to their account', 'auth.phone_removed': 'Took the phone off their account',
  'auth.stepup': 'Confirmed it was them', 'auth.stepup_failed': 'Failed to confirm it was them',
  'auth.totp_enabled': 'Turned two-step sign-in on', 'auth.totp_disabled': 'Turned two-step sign-in off', 'auth.totp_moved': 'Moved two-step sign-in to a new phone',
  'auth.name_changed': 'Changed their name', 'auth.link_sent': 'Was sent a sign-in link', 'auth.link_throttled': 'Asked for a sign-in link again too soon',
  'auth.sessions_revoked': 'Signed out everywhere else', 'auth.session_revoked': 'Signed one of their devices out',
  'auth.invite_accepted': 'Accepted their invitation', 'auth.reset_accepted': 'Used a link to set a new password',
  'auth.owner_rescued': 'Got back in with the emergency code', 'auth.owners_told': 'Told the other Owners', 'auth.rescue_failed': 'Failed to get back in with an emergency code',
  'auth.emergency_code_made': 'Made an emergency code',
  'auth.passkey_added': 'Added a passkey', 'auth.passkey_removed': 'Removed a passkey', 'auth.passkey_add_failed': 'Could not add a passkey',
  'auth.passkey_counter_regressed': 'Used a passkey that may have been copied, so it was signed out',
  'auth.sso_linked': 'Linked their account to single sign-on', 'auth.sso_provisioned': 'Got an account through single sign-on', 'auth.sso_refused': 'Was refused by single sign-on',
  'auth.device_signed_in': 'A wall screen signed in',
  'access.housekeeping': 'Daily tidy-up: ended what had reached its end date', 'access.preview_ended': 'Ended a preview',
  'access.review_opened': 'Opened a review of access', 'access.review_closed': 'Closed a review of access', 'access.reveal': 'Asked to see hidden details for ten minutes',
  'access.ask_handled': 'Answered somebody who asked for help with signing in', 'access.review_attested': 'Confirmed a team in a review',
  'access.mode_day_set': 'Chose the day sign-in becomes required', 'access.mode_day_cancelled': 'Took back the day sign-in becomes required',
  'access.mode_day_stopped': 'The day sign-in becomes required was stopped', 'access.mode_required_on_the_day': 'Sign-in became required, as planned',
  'access.guide_line': 'Ticked a line of the sign-in guide', 'access.ready_line': 'Ticked a line of the sign-in guide', 'access.send_test': 'Sent a test message',
  'access.owner_rescue_sent': 'Sent an Owner a way back in',
  'report.sent_to_self': 'Sent the daily report to themselves', 'target.set': 'Changed the monthly target', 'target.class_set': 'Changed the car class targets',
  'target.reweight': 'Worked out the day targets again', 'target.seed': 'Set the first monthly target',
  'finding.taken': 'Took a finding', 'finding.assigned': 'Gave a finding to someone', 'finding.closed': 'Closed a finding', 'finding.reopened': 'Opened a finding again',
  'proposal.declined': 'Turned down a change prepared by someone else', 'proposal.withdrawn': 'Withdrew a change they had prepared',
  'fleet.renamed': 'Renamed a fleet', 'fleet.name_chosen': 'Chose a fleet’s name', 'fleet.change_proposed': 'Asked for a change to the fleets', 'fleet.change_approved': 'Approved a change to the fleets',
  'fleet.account_ignored': 'Set a platform account aside', 'fleet.account_unignored': 'Brought back a platform account', 'fleet.account_renamed': 'A platform account changed its name',
  'fleet.account_discovered': 'Found a new platform account', 'fleet.account_linked_by_configuration': 'Linked a platform account to a fleet',
  'keeper.key': 'Read the Tesla client id and secret', 'keeper.token': 'Saved a new Tesla access token', 'driver.question': 'Sent a question about their pay',
};
/* What an action of the permission list is, said as done. */
const DID = {
  'cash.record': 'Recorded a cash entry', 'cash.import': 'Prepared a cash sheet', 'cash.import.commit': 'Saved a cash sheet', 'cash.policy': 'Changed the advance limit',
  'finance.import': 'Loaded a statement', 'finance.verify': 'Checked payouts', 'hr.import': 'Loaded the HR list', 'identity.decide': 'Decided whether two records are one driver',
  'identity.merge': 'Joined two driver records', 'credentials.write': 'Changed platform logins', 'credentials.test': 'Tested platform logins', 'fleets.link': 'Changed a fleet',
  'collector.run': 'Started a data collection', 'collector.backfill': 'Started a collection of older data', 'collector.probe': 'Asked a platform a test question',
  'analyst.run': 'Ran the analyst', 'calendar.edit': 'Added a calendar event', 'finding.own': 'Worked on a case', export: 'Downloaded a file',
  'agent.ask': 'Asked the assistant', 'watchlist.edit': 'Changed a watch list', 'drivers.categorise': 'Changed a driver’s category', 'tiers.configure': 'Changed the tier limits',
  'garage.record': 'Saved a garage visit', 'garage.cost': 'Saved a garage invoice', 'garage.assign': 'Changed who looks after a car', 'garage.list': 'Changed the list of garages',
  'tesla.control': 'Sent a command to a Tesla', 'tesla.open': 'Sent a Tesla a command that opens or starts it', 'tesla.switch': 'Switched Tesla control',
  'cost.record': 'Recorded a cost', 'cost.approve': 'Answered a cost as the second person', 'driver.charge': 'Decided what a driver pays of a cost',
  'desk.record': 'Worked on the shift', 'texts.send': 'Worked on a text to drivers', 'cash.take': 'Took cash from a driver for Accounts',
  'period.close': 'Closed a month', 'period.reopen': 'Opened a closed month again', 'cost.policy': 'Changed a rule of the cost book', 'access.manage': 'Changed who has access',
};
/* The same permission covers many pages: the address says which. First match wins. */
const AT = [
  [/^\/api\/tesla\/control/, 'Switched Tesla control'],
  [/^\/api\/person\/merge/, 'Joined two driver records'], [/^\/api\/driver-category\/tier-override/, 'Set a driver’s tier by hand'],
  [/^\/api\/driver-category\/thresholds/, 'Changed the tier limits'], [/^\/api\/driver-category\/investor/, 'Changed an investor’s fee'], [/^\/api\/driver-category/, 'Changed a driver’s category'],
  [/^\/api\/pay\/rules\/propose/, 'Prepared new pay rules'], [/^\/api\/pay\/rules\/answer/, 'Answered new pay rules'], [/^\/api\/pay\/term\/answer/, 'Answered a driver’s pay terms'], [/^\/api\/pay\/term/, 'Prepared a driver’s pay terms'],
  [/^\/api\/pay\/run/, 'Worked on the pay run'], [/^\/api\/pay\/(contract|leave)/, 'Changed a driver’s contract or leave'], [/^\/api\/pay\/bank-file/, 'Worked on the bank file'], [/^\/api\/pay/, 'Changed driver pay'],
  [/^\/api\/costs\/reverse/, 'Undid a cost'], [/^\/api\/costs\/approve/, 'Answered a cost as the second person'], [/^\/api\/costs\/payment/, 'Worked on a payment'], [/^\/api\/costs\/bank/, 'Worked on a bank statement'],
  [/^\/api\/costs\/(type|setting|supplier)/, 'Changed the cost book’s lists'],
  [/^\/api\/cars\//, 'Changed a car’s file'], [/^\/api\/hotel-invoices\//, 'Worked on a hotel invoice'], [/^\/api\/accidents\//, 'Worked on an accident'], [/^\/api\/fines/, 'Worked on a fine'],
  [/^\/api\/salik\//, 'Worked on Salik'], [/^\/api\/driver-questions\//, 'Answered a driver’s question'], [/^\/api\/driver-page\//, 'Changed the drivers’ own page'], [/^\/api\/unbooked\//, 'Worked on an unauthorized trip'],
  [/^\/api\/calls/, 'Wrote down a call to a driver'], [/^\/api\/shift-notes/, 'Worked on the note for the next shift'], [/^\/api\/shift\//, 'Changed the shift plan'], [/^\/api\/texts\//, 'Worked on a text to drivers'], [/^\/api\/cash\/taken/, 'Took cash from a driver for Accounts'],
  [/^\/api\/money\/hotel-payment/, 'Recorded a hotel payment'], [/^\/api\/ledger\/receipt/, 'Attached a receipt'], [/^\/api\/picture\//, 'Saved a picture'], [/^\/api\/settings\/trigger/, 'Started a data collection'],
];
const READ = [
  [/^\/api\/export\/|\.csv$|\.xlsx$/, 'Downloaded a file'], [/^\/api\/driver\/|^\/api\/card\/driver|^\/api\/charging\/driver/, 'Opened a driver’s page'],
  [/^\/api\/(drivers|cohort|compliance|economics)\//, 'Opened a list of drivers'], [/^\/api\/hr-roster/, 'Opened the HR list'], [/^\/api\/sms\//, 'Opened the text messages'],
  [/^\/api\/card\//, 'Opened the card payments'], [/^\/api\/charging\//, 'Opened the charging wallets'], [/^\/api\/trip$/, 'Opened a trip'], [/^\/api\/same-person/, 'Opened the same-person list'],
  [/^\/api\/(probe|schema)\//, 'Looked at raw platform data'], [/^\/api\/settings/, 'Opened the platform logins'], [/attachment|receipt|\/file\//, 'Opened an attached file'], [/^\/api\/picture\//, 'Opened a picture'],
  [/^\/api\/pay\//, 'Opened the bank file'], [/^\/api\/insights/, 'Opened the findings'], [/^\/api\/unauthorized\//, 'Opened the unauthorized trips'], [/account_evidence/, 'Looked at a platform account'],
];

const role = (c, w) => (w.role ? w.role(c) : ROLE[c]?.name) || 'a role';
const roles = (l, w) => (Array.isArray(l) ? l : [l]).filter(Boolean).map((r) => role(typeof r === 'object' ? r.role : r, w)).join(', ') || 'a role';
const day = (v) => { const d = new Date(v); return v && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }) : null; };
const bare = (a) => { const s = String(a).replace(/^[a-z]+[.:]/, '').replace(/[_.:/-]+/g, ' ').trim(); return s ? s[0].toUpperCase() + s.slice(1) : 'Changed something'; };

/** The sentence. `w`: { person(id), role(code), team(id) } name what the entry holds by number. */
export function auditSentence(r, w = {}) {
  const d = r.detail || {};
  const someone = (id) => (id != null && w.person?.(id)) || 'a person who is no longer listed';
  const team = (id) => (id != null && w.team?.(id)) || 'a team';
  const whom = r.subject_type === 'user' && r.subject_id ? someone(r.subject_id) : r.subject_type === 'team' ? team(r.subject_id) : d.user ? someone(d.user) : d.team ? team(d.team) : null;
  const until = d.expires ? `, until ${day(d.expires)}` : '';
  const why = d.reason ? ` Reason: ${d.reason}` : '';
  const a = r.action || '';
  switch (a) {
    case 'access.bootstrap_owner': return `The first Owner was made: ${whom}.`;
    case 'access.user_invited': return `Invited ${whom}${d.grants?.length ? ` as ${roles(d.grants, w)}` : ''}.`;
    case 'access.user_rename': return `Changed the name of ${whom}.`;
    case 'access.user_suspend': return `Stopped the account of ${whom}.${d.lists?.length ? ` Their address came off: ${d.lists.join(', ')}.` : ''}${why}`;
    case 'access.user_offboard': return `Recorded that ${whom} left, and ended all their access.${d.lists?.length ? ` Their address came off: ${d.lists.join(', ')}.` : ''}${why}`;
    case 'access.user_reinstate': return `Switched the account of ${whom} on again.`;
    case 'access.user_reset_mfa': return `Reset two-step sign-in for ${whom}.${why}`;
    case 'access.user_remove_passkeys': return `Removed the passkeys of ${whom}.${why}`;
    case 'access.user_unlink_sso': return `Took single sign-on off the account of ${whom}.${why}`;
    case 'access.user_dormant': return `The account of ${whom} was paused: nobody had signed in to it for ${d.days || 60} days.`;
    case 'access.link_issued': case 'access.link_sent': return `Made a sign-in link for ${whom || 'a person'}.`;
    case 'access.sessions_revoked': return `Signed ${whom} out everywhere.`;
    case 'access.grant_created': return `Gave ${whom} the role ${role(d.role, w)}${until}.${d.status === 'pending' ? ' It waits for another Owner.' : ''}${why}`;
    case 'access.grant_approved': return `Approved the role ${role(d.role, w)}${whom ? ` for ${whom}` : ''}.`;
    case 'access.grant_revoked': return `Ended the role ${role(d.role, w)}${whom ? ` of ${whom}` : ''}.${why}`;
    case 'access.team_created': return `Made the team ${d.name || whom}.`;
    case 'access.team_updated': return d.archived ? `Closed the team ${whom}.` : `Changed the team ${whom}.`;
    case 'access.team_member_added': return `Added ${someone(d.user)} to ${whom}.`;
    case 'access.team_member_removed': return `Took ${someone(d.user)} out of ${whom}.`;
    case 'access.team_join_asked': return `Asked to add ${someone(d.user)} to ${whom}. ${d.effective_at ? `It starts ${day(d.effective_at)}.` : 'It waits for another Owner.'}`;
    case 'access.team_join_declined': return `Turned down adding ${someone(d.user)} to ${whom}.`;
    case 'access.role_created': return `Made the role ${d.name || role(r.subject_id, w)}.`;
    case 'access.requested': return `Asked for access${d.role ? `: ${role(d.role, w)}` : ''}.`;
    case 'access.request_approved': return `Said yes to the request of ${whom || 'a person'}: ${role(d.role, w)}${until}.`;
    case 'access.request_declined': return `Said no to the request of ${whom || 'a person'}.${why}`;
    case 'access.device_created': return d.kind === 'tool' ? `Made the checking tool ${d.name}${until}.` : `Set up the wall screen ${d.name || ''}`.trim() + '.';
    case 'access.device_revoked': return `Switched off the ${d.kind === 'tool' ? 'checking tool' : 'wall screen'} ${d.name || ''}`.trim() + '.';
    case 'access.preview_started': return `Started to preview the role ${d.name || role(r.subject_id, w)}.`;
    case 'access.config_changed': return 'Changed the settings of this page.';
    case 'access.review_kept': return `Kept the access of ${whom || 'a person'} in a review.`;
    case 'access.review_revoked': case 'access.review_ended': return `Ended access of ${whom || 'a person'} after a review.${why}`;
    case 'access.review_expired': return `Access of ${whom || 'a person'} ended after a review.`;
    case 'access.review_gone': return `Answered a review line of ${whom || 'a person'} that had already ended.`;
    case 'report.recipient_added': return `Added an address to the e-mail list: ${d.list || 'Daily report'}.`;
    case 'report.recipient_removed': return `Took an address off the e-mail list: ${d.list || 'Daily report'}.`;
    default:
  }
  const about = d.about && typeof d.about === 'object' ? d.about : null;
  const name = about ? about.name || (about.type === 'driver' ? 'a driver' : null) : null;
  const tail = `${name ? `: ${name}` : ''}.`;
  if (DO[a]) return `${DO[a]}${a.startsWith('keeper.') ? '' : name ? tail.slice(0, -1) : ''}.${why}`;
  const [method, path = ''] = String(r.subject_id || '').split(' ');
  if (a.startsWith('propose:')) return `Prepared a change for a second person to save: ${(DID[a.slice(8)] || CAP[a.slice(8)]?.name || 'a change').toLowerCase()}.`;
  if (a.startsWith('read:')) return `${READ.find(([re]) => re.test(a.slice(5)))?.[1] || 'Opened a page that is recorded'}.`;
  if (a.startsWith('act:')) {
    const did = AT.find(([re]) => re.test(path))?.[1] || DID[a.slice(4)] || (CAP[a.slice(4)] ? `Used: ${CAP[a.slice(4)].name.toLowerCase()}` : 'Changed something');
    const refused = Number(d.status) >= 400;
    if (refused) return `Tried, and it was not accepted: ${did[0].toLowerCase()}${did.slice(1)}.`;
    if (method === 'GET') return `${a === 'act:export' ? 'Downloaded a file' : READ.find(([re]) => re.test(path))?.[1] || did}.`;
    if (d.dry) return `Checked a change before saving, nothing was saved: ${did[0].toLowerCase()}${did.slice(1)}${tail}`;
    return `${did}${tail}`;
  }
  return `${bare(a)}.`;
}

/* The settings of the Access page, by name, with their choices in words. */
const SETTING = { mode: 'sign-in', mfa: 'who must use two-step', cash_stepup_aed: 'cash limit for asking again, AED', single_owner_delay_hours: 'hours a sensitive role waits', low_trips_min: 'fewest trips a day',
  sms_cash: 'text about yesterday’s cash', sms_trip: 'text about an unexplained trip', sms_receipt: 'text after a cash hand-in', sms_target: 'text about the day’s goal',
  passkeys: 'passkeys', sso: 'single sign-on', sso_provision: 'accounts from single sign-on', sso_domains: 'single sign-on addresses', public_drivers: 'public list of drivers' };
const CHOICE = { open: 'Optional', enforced: 'Required', on: 'on', off: 'off', dry: 'dry run', admins: 'Owners and Access admins', writers: 'everybody who can change something', none: 'nobody' };
const LABEL = { on: 'control on', limit_usd: 'monthly limit, US dollars', sent: 'what was sent', cars: 'cars', entries_moved: 'account entries moved', why: 'reason', to: 'sent to', undoes: 'undoes an entry', set: 'saved', cleared: 'emptied', kind: 'kind' };

function shown(k, v, w) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
  if (k === 'lead') return w.person?.(v) || null;
  if (Array.isArray(v)) return v.map((x) => (x && typeof x === 'object' ? null : String(x))).filter(Boolean).join(', ') || null;
  if (typeof v === 'object') return null;
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'number') return Math.abs(v) >= 1000 ? v.toLocaleString('en-US') : String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return day(v);
  return v;
}
/** What it was before and is after, as short lines; [] when the entry holds none.
    `config`: the keys and choices are this page's own settings. */
export function auditChanges(r, w = {}) {
  const d = r.detail || {};
  const cfg = r.action === 'access.config_changed';
  /* Rows older than 2026-12-28 hold the new settings alone, with no "before". */
  const flat = cfg && !d.after && !d.before;
  const b = flat ? {} : d.before && typeof d.before === 'object' ? d.before : {};
  const a = flat ? d : d.after && typeof d.after === 'object' ? d.after : {};
  const out = [];
  let hidden = false;
  for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (b[k]?.hashed || a[k]?.hashed) { hidden = true; continue; }
    const words = (v) => { const s = shown(k, v, w); return cfg && s != null && typeof v === 'string' ? CHOICE[v] || s : s; };
    const was = words(b[k]); const now = words(a[k]);
    if (was === now && now == null) continue;
    if (was === now && (k in b) && (k in a)) { if (!cfg) out.push(`${LABEL[k] || k}: ${now}`); continue; }
    const label = cfg ? SETTING[k] || k.replace(/_/g, ' ') : LABEL[k] || k.replace(/_/g, ' ');
    out.push(k in b && k in a ? `${label}: ${was ?? 'nothing'} before, now ${now ?? 'nothing'}` : `${label}: ${now ?? was}`);
  }
  if (hidden) out.push('The amounts are not copied into this log.');
  if (d.withheld) out.push('What changed is not shown to your role.');
  return out.map((s) => s[0].toUpperCase() + s.slice(1));
}

/** Who did it, when it was no person with an account here. */
export function auditActor(label) {
  const s = String(label || '');
  if (/^system/.test(s)) return 'FleetMirror, by itself';
  if (s.startsWith('device:')) return `${s.slice(7)} (a screen or a checking tool)`;
  if (!s || s === 'anonymous' || s === 'public') return 'Somebody who was not signed in';
  return s === 'driver' ? 'A driver, on their own page' : s;
}

/* THE TESLA KEY LIVES IN FLEETMIRROR, AND ONE JOB MAY COLLECT IT.
   ──────────────────────────────────────────────────────────
   The operator, 2026-12-25, on saving the key as GitHub secrets: "do it in
   fleetmirror". So Settings → Tesla holds the client id and secret, like every
   other provider's. But Tesla's sign-in refuses this server's network
   (COVERAGE "Tesla"), so a job on GitHub still has to ask Tesla. These two
   addresses are how that job gets the key and brings back the token:

     POST /api/tesla/keeper/key      the client id and secret, to the job
     POST /api/tesla/keeper/token    the access token, from the job

   WHO IS ASKING is proved, never assumed: this is the only place in the
   product that hands a stored secret to anybody. GitHub signs a short-lived
   statement for each run of a job (OpenID Connect): which repository, which
   branch, which workflow file, what started it. We check the signature against
   GitHub's published keys and then every one of those. No password is shared
   with GitHub and nothing is saved there.

   What each check stops:
     repository_id, owner_id   another repository, and a fork of this one. By
                               number: a name can be given up and taken by
                               somebody else;
     ref, workflow_ref         a branch or a pull request with its own version
                               of the job. Only the file on the production
                               branch counts, so whoever cannot change that
                               branch cannot reach the key;
     event_name                anything but the schedule and a run by hand;
     aud                       a statement this repository asked for to use
                               somewhere else;
     exp, iat, jti             an old statement, or one used twice.

   A repository secret on GitHub is readable by any branch's workflow. This is
   not, so it is the narrower of the two. */
import { createOidc } from './access/oidc.js';
import { get, setSetting, loadSettings } from '../src/settings.js';
import { teslaRegion } from '../src/auth/tesla.js';
import { rightsOf } from '../src/tesla_control.js';
import { log } from '../src/log.js';

export const GITHUB_ISSUER = 'https://token.actions.githubusercontent.com';
export const KEEPER = Object.freeze({
  audience: 'fleetmirror-tesla-token',
  repository_id: '1341454400',
  repository_owner_id: '49343177',
  ref: 'refs/heads/claude/ecosine-egari-tracking-apis-rf9ong',
  workflow: '.github/workflows/tesla-token.yml',
  events: Object.freeze(['schedule', 'workflow_dispatch']),
});

/** Why these claims are not our job's, or null when they are. The reason names
    the claim and never quotes it: the caller chose what is in it. */
export function notOurJob(c, nowS) {
  const file = `${c.repository}/${KEEPER.workflow}@${KEEPER.ref}`;
  if (c.iss !== GITHUB_ISSUER) return 'it was not issued by GitHub Actions';
  if (c.aud !== KEEPER.audience) return 'it was asked for to use somewhere else (aud)';
  if (typeof c.exp !== 'number' || nowS > c.exp + 30) return 'it has expired (exp)';
  if (typeof c.iat !== 'number' || c.iat > nowS + 60 || c.iat < nowS - 900) return 'it was not issued just now (iat)';
  if (c.nbf !== undefined && (typeof c.nbf !== 'number' || c.nbf > nowS + 60)) return 'it is not valid yet (nbf)';
  if (c.repository_id !== KEEPER.repository_id || c.repository_owner_id !== KEEPER.repository_owner_id) return 'it is from another repository (repository_id)';
  if (c.ref !== KEEPER.ref) return 'it is not from the production branch (ref)';
  if (c.workflow_ref !== file) return 'it is from another workflow file (workflow_ref)';
  /* The file whose steps are running. Different from workflow_ref only when a
     workflow calls another one, which ours does not. */
  if (c.job_workflow_ref !== undefined && c.job_workflow_ref !== file) return 'its steps come from another workflow file (job_workflow_ref)';
  if (!KEEPER.events.includes(c.event_name)) return 'the job was not started by its schedule or by hand (event_name)';
  if (c.runner_environment !== undefined && c.runner_environment !== 'github-hosted') return 'it did not run on GitHub\'s own machines (runner_environment)';
  if (typeof c.jti !== 'string' || c.jti.length < 8 || c.jti.length > 200) return 'it has no number of its own (jti)';
  return null;
}

export function teslaKeeperRoutes(app, { q, wrap, http, now = () => Date.now(),
  settings = { get, setSetting, loadSettings } } = {}) {
  const oidc = createOidc({ ...(http ? { http } : {}), now });
  const jwks = { jwks_uri: `${GITHUB_ISSUER}/.well-known/jwks` };
  /* One statement, one use of each address. Held in memory: a restart forgets
     at most fifteen minutes of them, and each is still checked in full. */
  const used = new Map();

  const job = async (req, res, use) => {
    res.set('cache-control', 'no-store');
    const token = (String(req.headers.authorization || '').match(/^Bearer ([A-Za-z0-9_.-]{20,8000})$/) || [])[1];
    const no = (status, error, detail) => { log.warn('api', 'tesla keeper refused', { use, error, detail }); res.status(status).json({ error, detail }); return null; };
    if (!token) return no(401, 'not_the_job', 'This address answers one job on GitHub and nobody else.');
    let c;
    try { c = await oidc.verifySigned(jwks, token); } catch (e) {
      /* Not being able to read GitHub's keys is ours to say, not a refusal. */
      if (e?.code === 'jwks') return no(503, 'github_keys', 'GitHub\'s signing keys could not be read just now, so nobody can be let in.');
      return no(401, 'not_the_job', 'GitHub did not sign this statement.');
    }
    const why = notOurJob(c, Math.floor(now() / 1000));
    if (why) return no(403, 'not_the_job', `GitHub signed this statement, but ${why}.`);
    for (const [k, until] of used) if (until < now()) used.delete(k);
    const once = `${use}|${c.jti}`;
    if (used.has(once)) return no(403, 'used', 'This statement has been used already. Each run asks for its own.');
    used.set(once, now() + 3600_000);
    return c;
  };
  /* When the key was last collected and a token last brought, with the run's
     own number: a secret that leaves is written down. */
  const note = (k, c) => q(`INSERT INTO source_state (source, fleet_id, key, value, updated_at) VALUES ('tesla', '-', 'keeper', $1, now())
    ON CONFLICT (source, fleet_id, key) DO UPDATE SET value = (source_state.value::jsonb || EXCLUDED.value::jsonb)::text, updated_at = now()`,
  [JSON.stringify({ [`${k}_at`]: new Date(now()).toISOString(), [`${k}_run`]: String(c.run_id || '').slice(0, 30) })]);

  app.post('/api/tesla/keeper/key', wrap(async (req, res) => {
    const c = await job(req, res, 'key'); if (!c) return;
    await settings.loadSettings(true);
    const id = String(settings.get('TESLA_CLIENT_ID', '') || '').trim(); const secret = String(settings.get('TESLA_CLIENT_SECRET', '') || '').trim();
    if (!id || !secret) {
      return res.status(409).json({ error: 'no_key', detail: 'No Tesla client id and secret are saved. Save both in FleetMirror: Settings, Tesla.' });
    }
    /* Before the answer: a secret is not given out unrecorded. */
    await note('key', c);
    log.info('api', 'tesla key collected by the token job', { run: String(c.run_id || '').slice(0, 30) });
    res.locals.audit = { by: 'Tesla token job', action: 'keeper.key', about: { type: 'credentials', name: 'the Tesla client id and secret' } };
    res.json({ client_id: id, client_secret: secret, region: teslaRegion() });
  }));

  app.post('/api/tesla/keeper/token', wrap(async (req, res) => {
    const c = await job(req, res, 'token'); if (!c) return;
    const token = req.body?.access_token; const life = Number(req.body?.expires_in);
    if (typeof token !== 'string' || !/^[\x21-\x7e]{20,8000}$/.test(token) || !(life >= 60 && life <= 86400)) {
      return res.status(400).json({ error: 'not_a_token', detail: 'The job must send access_token and expires_in, in seconds. Nothing was stored.' });
    }
    const until = now() + Math.round(life) * 1000;
    await settings.setSetting('TESLA_ACCESS_TOKEN', token);
    await settings.setSetting('TESLA_ACCESS_EXPIRES', String(until));
    /* THE KEY FOR COMMANDS, beside it and apart from it (Tesla control, 2026-12-29).
       Only the module that sends commands reads it. Tesla leaves out a right it
       does not give and still answers 200, so what the token itself lists is
       checked: one without vehicle_cmds is not stored as if it could send. A job
       older than this server brings none, and the last one runs out by itself. */
    const cmd = req.body?.command_token; const cmdLife = Number(req.body?.command_expires_in); let commands = null;
    if (cmd !== undefined && cmd !== null) {
      commands = typeof cmd === 'string' && /^[\x21-\x7e]{20,8000}$/.test(cmd) && cmdLife >= 60 && cmdLife <= 86400 && rightsOf(cmd).includes('vehicle_cmds');
      if (commands) {
        await settings.setSetting('TESLA_COMMAND_TOKEN', cmd);
        await settings.setSetting('TESLA_COMMAND_EXPIRES', String(now() + Math.round(cmdLife) * 1000));
      } else log.warn('api', 'tesla key for commands not stored: it does not carry the right');
    }
    /* The token is stored by now. Losing the line that says so is no reason to
       tell the job it was not. */
    try { await note('token', c); } catch (e) { log.warn('api', 'tesla keeper note not written', { err: String(e?.message || e).slice(0, 120) }); }
    log.info('api', 'tesla token stored by the token job', { until: new Date(until).toISOString() });
    res.locals.audit = { by: 'Tesla token job', action: 'keeper.token', about: { type: 'credentials', name: 'the Tesla access token' } };
    res.json({ ok: true, until, ...(commands === null ? {} : { commands }) });
  }));
}

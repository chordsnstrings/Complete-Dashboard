#!/usr/bin/env node
/* Create, refresh or look at the FMS relay (deploy/fms-relay.mjs).
     node bin/fms-relay.mjs --print              the app's spec, nothing sent
     node bin/fms-relay.mjs --propose            what DigitalOcean would charge
     node bin/fms-relay.mjs --create             make the app (it costs money)
     node bin/fms-relay.mjs --update --app-id X  send this file's code to it
   The token is read the way bin/deploy.mjs reads it. --create refuses when an
   app of that name exists, so running it twice cannot pay twice.

   The relay is one file, so its code travels IN the spec, in base64, and runs on
   the public node:22-slim image: nothing is built, and it does not follow a branch.
   Base64 because App Platform reads ${…} in a value as a reference of its own. */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs, resolveToken, resolveAppId, doRequest, apiError } from './do-api.mjs';
import { SETTING_DEFAULTS as D } from '../src/settings.js';

export const NAME = 'fms-relay';
export function spec({ region = 'blr', code = readFileSync(new URL('../deploy/fms-relay.mjs', import.meta.url)) } = {}) {
  return { name: NAME, region, services: [{
    name: 'relay', image: { registry_type: 'DOCKER_HUB', registry: 'library', repository: 'node', tag: '22-slim' },
    /* "sh -c" is needed: a ready-made image gets this line as plain words, no shell. The first
       try (2026-12-29) therefore printed the whole line, ended with 0 and was called a failed start. */
    run_command: `sh -c 'echo "$RELAY_CODE" | base64 -d > /tmp/relay.mjs && exec node /tmp/relay.mjs'`,
    http_port: 8080, instance_count: 1, instance_size_slug: 'basic-xxs', health_check: { http_path: '/healthz' },
    envs: [{ key: 'RELAY_CODE', value: Buffer.from(code).toString('base64'), scope: 'RUN_TIME' },
      { key: 'RELAY_USERS', value: [D.FMS_ECOSINE_USER, D.FMS_EGARI_USER, D.CABMAN_ECOSINE_USER, D.CABMAN_EGARI_USER].join(','), scope: 'RUN_TIME' }] }] };
}

async function main() {
  const a = parseArgs(process.argv.slice(2), { flags: ['print', 'propose', 'create', 'update'], values: ['app-id', 'token-file', 'region'] });
  if (a.error) throw new Error(a.error);
  const s = spec(a.region ? { region: a.region } : {});
  if (a.print) { console.log(JSON.stringify(s, null, 2)); return; }
  const { token, error } = resolveToken({ tokenFile: a['token-file'] }); if (error) throw new Error(error);
  const send = async (method, path, body) => { const r = await doRequest({ method, path, token, body }); if (!r.ok) throw new Error(apiError(`${method} ${path}`, r, token)); return r.body; };
  if (a.propose) { const r = await send('POST', '/v2/apps/propose', { spec: s }); console.log(`USD ${r.app_cost} a month in ${s.region}; name free: ${r.app_name_available}`); return; }
  if (a.create) {
    const has = (await send('GET', '/v2/apps?per_page=100')).apps?.find((x) => x.spec?.name === NAME);
    if (has) throw new Error(`${NAME} exists already (${has.id}); use --update`);
    const { app } = await send('POST', '/v2/apps', { spec: s }); console.log(`created ${app.id} in ${app.region?.slug || s.region}`); return;
  }
  if (a.update) {
    const id = resolveAppId({ appId: a['app-id'] }); if (id.error) throw new Error(id.error);
    const at = `/v2/apps/${id.appId}`; const now = (await send('GET', at)).app;
    if (now?.spec?.name !== NAME) throw new Error(`that app is ${now?.spec?.name}, not ${NAME}`);
    await send('PUT', at, { spec: { ...s, region: now.spec.region || s.region } }); console.log('sent; it restarts with this code'); return;
  }
  throw new Error('say one of --print, --propose, --create, --update');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e.message); process.exit(1); });

/* The FMS relay (deploy/fms-relay.mjs) passes our own read calls on and nothing
   else, changes nothing in the answer, and never writes an address down: FMS
   takes the password in it. */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { relay, OPS, CABMAN } from '../deploy/fms-relay.mjs';
import { spec, NAME } from '../bin/fms-relay.mjs';
import { SETTING_DEFAULTS as D } from '../src/settings.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${extra}`); } };
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));
const SVC = '/currentinfotest/ItlService.svc/';

const seen = []; let mode = 'ok';
const fms = createServer((req, res) => {
  seen.push(`${req.method} ${req.url}`);
  if (mode === 'refuse') { res.writeHead(400, { 'content-type': 'text/html' }); return res.end('<p>Request Error</p>'); }
  if (mode === 'redirect') { res.writeHead(302, { location: 'http://127.0.0.1:1/' }); return res.end(); }
  if (mode === 'cut') { res.writeHead(200, { 'content-length': '1000' }); res.write('{"Data":['); return setTimeout(() => res.destroy(), 30); }
  if (mode === 'hold') return setTimeout(() => res.end('{}'), 250);
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'set-cookie': 'a=b' }); return res.end('{"Data":[{"Plate No":"Ä1"}]}');
});
const cab = createServer((req, res) => { seen.push(`CABMAN ${req.method} ${req.url} ${JSON.stringify(req.headers)}`); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"IVDDataResult":[]}'); });
const lines = []; const up = await listen(fms); const cabAt = await listen(cab);
const server = relay({ upstream: up, cabman: cabAt, users: ['ours', 'ours2'], log: (l) => lines.push(l) }); const at = await listen(server);
const get = async (p, o) => { try { const r = await fetch(at + p, { redirect: 'manual', ...o }); return { status: r.status, type: r.headers.get('content-type'), cookie: r.headers.get('set-cookie'), text: await r.text() }; } catch (e) { return { threw: e.message }; } };
const q = 'username=ours&Password=se%2Bcret%26&vehicleno=ALL&fromdate=2026.12.27&todate=2026.12.29';

console.log('What it passes on');
let r = await get(`${SVC}GetTripPassenger?${q}`);
ok('a call of ours arrives exactly as it was sent', seen.at(-1) === `GET ${SVC}GetTripPassenger?${q}`, seen.at(-1));
ok('and the answer comes back unchanged', r.status === 200 && r.text === '{"Data":[{"Plate No":"Ä1"}]}' && /json/.test(r.type), JSON.stringify(r));
ok('without FMS\'s cookie', r.cookie === null);
mode = 'refuse'; r = await get(`${SVC}GetAlertData?${q}`);
ok('a refusal stays FMS\'s own refusal (fms.js halves a window on a 400)', r.status === 400 && r.text === '<p>Request Error</p>', JSON.stringify(r));
mode = 'redirect'; r = await get(`${SVC}Login?username=ours2&password=x`);
ok('it does not follow FMS anywhere else', r.status === 302);
mode = 'cut'; r = await get(`${SVC}GetTripPassenger?${q}`);
ok('an answer cut off half way is a failure, not a short answer', !!r.threw, JSON.stringify(r));
mode = 'ok'; r = await get(`${SVC}GetVehicleStatus?UserId=1234`);
ok('the one call that is asked with a user number passes', r.status === 200);

const H = { InterfaceUniqueId: '81', InterfaceUserName: 'ours', InterfacePassword: 'P@$se*cret' };
r = await get(CABMAN, { headers: { ...H, cookie: 'a=b', 'x-other': '1' } });
ok('CABMAN\'s one read call passes, to CABMAN, with its three headers and no other of ours', r.status === 200 && r.text === '{"IVDDataResult":[]}'
  && seen.at(-1).startsWith(`CABMAN GET ${CABMAN} `) && seen.at(-1).includes('"interfaceuniqueid":"81"') && seen.at(-1).includes('"interfacepassword":"P@$se*cret"') && !/cookie|x-other/.test(seen.at(-1)), seen.at(-1));

console.log('What it refuses, before a provider hears of it');
const before = seen.length;
for (const [name, want, p, o] of [
  ['somebody else\'s account', 403, `${SVC}GetTripPassenger?username=other&Password=x`],
  ['two names in one call', 403, `${SVC}GetTripPassenger?username=ours&username=other&Password=x`],
  ['no name', 403, `${SVC}GetTripPassenger?vehicleno=ALL`],
  ['a user number that is none', 403, `${SVC}GetVehicleStatus?UserId=1%20or%201`],
  ['an operation the app does not use', 404, `${SVC}DeleteVehicle?${q}`],
  ['another folder of that server', 404, `/other/GetTripPassenger?${q}`],
  ['a way round the folder', 404, `${SVC}../../GetTripPassenger?${q}`],
  ['CABMAN for somebody else', 403, CABMAN, { headers: { ...H, InterfaceUserName: 'other' } }],
  ['CABMAN with no name', 403, `${CABMAN}?username=ours`],
  ['another page of CABMAN', 404, '/dtcabmanrestservice/api/trackingServices/Other', { headers: H }],
  ['another server', 404, `/http://example.com/?${q}`],
  ['anything but a read', 405, `${SVC}GetTripPassenger?${q}`, { method: 'POST', body: 'x' }],
]) { const a = await get(p, o); ok(`${name}: ${want}`, a.status === want && /^\{"error":"relay: /.test(a.text), JSON.stringify(a)); }
ok('none of those reached a provider', seen.length === before);

console.log('Its own state');
ok('it is up', (await get('/healthz')).status === 200);
ok('it can say whether FMS can be reached', JSON.parse((await get('/reach')).text).reaches === true);
ok('and CABMAN', JSON.parse((await get('/reach?who=cabman')).text).who === 'CABMAN');
mode = 'hold'; const many = await Promise.all(Array.from({ length: 11 }, () => get(`${SVC}GetTripPassenger?${q}`)));
ok('eight calls at a time; the others are told to come back', many.filter((x) => x.status === 200).length === 8 && many.filter((x) => x.status === 503).length === 3, many.map((x) => x.status).join());
mode = 'ok'; ok('and the places are free again afterwards', (await get(`${SVC}GetTripPassenger?${q}`)).status === 200);
{ const c = new AbortController(); mode = 'hold'; const p = get(`${SVC}GetTripPassenger?${q}`, { signal: c.signal }); await new Promise((z) => setTimeout(z, 60)); c.abort(); await p; await new Promise((z) => setTimeout(z, 60)); }
ok('a caller that leaves gives its place back', lines.at(-1).includes('caller left'), lines.at(-1));
fms.closeAllConnections(); await new Promise((z) => fms.close(z)); mode = 'ok';
r = await get(`${SVC}GetTripPassenger?${q}`);
ok('FMS out of reach is a 502 that names the relay', r.status === 502 && /relay: could not read FMS \(ECONNREFUSED\)/.test(r.text), JSON.stringify(r));
r = await get('/reach'); ok('and the reach check says so', r.status === 502 && JSON.parse(r.text).why === 'ECONNREFUSED');
ok('it is still up without FMS, so the platform leaves it alone', (await get('/healthz')).status === 200);
ok('no name, password or date in what it writes down', lines.length > 8 && !/ours|cret|2026|\?/.test(lines.join('\n')), lines.join(' | '));
server.closeAllConnections(); server.close(); cab.closeAllConnections(); cab.close();

console.log('What is sent to DigitalOcean');
const s = spec(); const v = s.services[0]; const env = Object.fromEntries(v.envs.map((e) => [e.key, e.value]));
ok('one small machine in Bangalore', s.name === NAME && s.region === 'blr' && v.instance_count === 1 && v.instance_size_slug === 'basic-xxs');
ok('it carries this very file', Buffer.from(env.RELAY_CODE, 'base64').equals(readFileSync(new URL('../deploy/fms-relay.mjs', import.meta.url))));
ok('for our own accounts, and with no password', env.RELAY_USERS === [D.FMS_ECOSINE_USER, D.FMS_EGARI_USER, D.CABMAN_ECOSINE_USER, D.CABMAN_EGARI_USER].join() && v.envs.length === 2);
const src = ['src/sources/fms.js', 'src/probe.js'].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n');
const used = [...new Set([...src.matchAll(/call\('([A-Z][A-Za-z]+)'/g)].map((m) => m[1]))];
ok('every operation the collector calls is on its list', used.length >= 5 && used.every((o) => OPS.includes(o)), used.join());

/* Started the way the platform starts it: the line cut into words, no shell of its own. */
const words = [...v.run_command.matchAll(/'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2]);
const file = join(mkdtempSync(join(tmpdir(), 'relay-')), 'relay.mjs');
const child = spawn(words[0], words.slice(1).map((w) => w.replaceAll('/tmp/relay.mjs', file)), { env: { PATH: process.env.PATH, PORT: '0', ...env } });
const said = await new Promise((z) => { let out = ''; child.stdout.on('data', (c) => { out += c; if (out.includes('relay up')) z('up'); }); child.on('exit', (c) => z(`ended with ${c}: ${out.slice(0, 80)}`)); child.on('error', (e) => z(e.message)); setTimeout(() => z(`nothing: ${out}`), 8000); });
ok('and it starts from that line', said === 'up', said); child.kill();

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

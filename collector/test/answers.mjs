/* Every GET address of the stand-in app (mockapi.mjs), answered whole, with ids
   found from its own lists. For the suites that judge ANSWERS and not code:
   test/access_leaks.test.mjs. */
import { allEntries } from '../api/access/manifest.js';

export async function everyAnswer(base) {
  const g = async (p) => { try { const r = await fetch(base + p, { signal: AbortSignal.timeout(60000) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { st: r.status, ct: r.headers.get('content-type') || '', j, len: t.length }; } catch (e) { return { st: 0, ct: '', j: null, err: String(e) }; } };
  const find = (o, k, d = 0) => { if (!o || typeof o !== 'object' || d > 8) return undefined; if (!Array.isArray(o) && o[k] != null && typeof o[k] !== 'object') return o[k]; for (const v of Object.values(o)) { const x = find(v, k, d + 1); if (x !== undefined) return x; } return undefined; };
  const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10); const M = today.slice(0, 7); const pm = new Date(Date.UTC(+M.slice(0, 4), +M.slice(5) - 2, 1)).toISOString().slice(0, 7);
  const W = `from=${pm}-01&to=${today}`;
  const dir = (await g(`/api/drivers/directory?${W}`)).j; const rows = dir?.rows || dir?.drivers || dir || [];
  const D = rows.find((x) => (x.ids?.length || 0) > 1 && x.trips > 50) || rows[0] || {}; const id = D.ids?.[0] || D.driver_ext_id || D.id || 'drv-0'; const pid = D.person_id || find(D, 'person_id') || 1;
  const V = (await g(`/api/vehicles?${W}`)).j; const vr = V?.rows || V || []; const plate = (vr.find((x) => x.trips > 50) || vr[0] || {}).plate || find(V, 'plate');
  const L = {}; const list = async (p) => (L[p] ||= (await g(p)).j);
  const idIn = async (p, k = 'id') => { const v = find(await list(p), k); return v == null ? '1' : v; };
  const common = `${W}&id=${encodeURIComponent(id)}&plate=${encodeURIComponent(plate)}&person=${pid}&person_id=${pid}&day=${today}&month=${pm}`;
  const X = {
    '/api/mix': 'by=payment', '/api/mix/detail': 'by=product', '/api/corporate/leakage': 'kind=complimentary', '/api/corporate/approach': 'by=driver', '/api/tiers/mix': 'by=daypart', '/api/slot': 'dow=2&hour=19',
    '/api/corporate/property': `id=${encodeURIComponent(await idIn(`/api/corporate?${W}`, 'property_id').then((x) => (x === '1' ? find(L[`/api/corporate?${W}`], 'id') : x)) || 'p1')}`,
    '/api/trip': await (async () => { const t = await list(`/api/trips?${W}&limit=5`); return `platform=${find(t, 'platform')}&id=${encodeURIComponent(find(t, 'external_id') || find(t, 'id') || 't1')}`; })(),
    '/api/garage/visit': `id=${await idIn('/api/garage/visits')}`, '/api/accidents/one': `id=${await idIn('/api/accidents')}`, '/api/unbooked/case': `id=${await idIn(`/api/unbooked/cases?${W}`)}`,
    '/api/costs/supplier': `id=${await idIn('/api/costs/suppliers')}`, '/api/cars/handover': `id=${await idIn('/api/cars/handovers')}`, '/api/hotel-invoices/one': `id=${await idIn('/api/hotel-invoices')}`,
    '/api/costs/bank/line': `id=${await idIn('/api/costs/bank', 'id')}`, '/api/costs/month/packs': `month=${pm}`, '/api/pay/bank-file': `month=${pm}`, '/api/fines/who': `plate=${plate}&at=${today}T09:00&day=${today}&time=09:00`,
    '/api/costs/who-had': `plate=${plate}&day=${pm}-15`, '/api/leavers/one': `person=${await idIn('/api/leavers', 'person_id')}`, '/api/leavers/money': `person=${await idIn('/api/leavers', 'person_id')}`,
    '/api/cash/box/purchase': `id=${await idIn('/api/cash/box')}`, '/api/schema/raw-values': 'key=client&platform=hotel', '/api/driver/day': `day=${pm}-15`, '/api/overnight': `plates=${plate}`, '/api/hotel-invoices/rides': `property=${await idIn('/api/hotel-invoices', 'property_id')}&month=${pm}`,
    '/api/texts/one': `id=${await idIn('/api/texts')}`, '/api/desk/complaint': `id=${await idIn('/api/desk/complaints')}`, '/api/desk/find': `plate=${plate}&at=${today}T09:00&day=${today}&time=09:00`,
    '/api/where': `plate=${plate}&day=${today}&from=08:00&to=10:00`, '/api/where/fleet': `day=${today}&at=09:00`, '/api/segment': `plate=${plate}&at=${today}T09:00:00Z`, '/api/lowperf/watch/:id': '',
    '/api/history': `entity=driver&id=${encodeURIComponent(id)}`, '/api/person/merge': `a=${pid}&b=${pid}`,
  };
  const payPid = await idIn(`/api/pay/drivers?month=${pm}`, 'person_id').then((x) => (x === '1' ? pid : x));
  const skip = /^\/api\/(probe|me\/|public\/|auth\/|access\/|agent|export\/|tesla\/(connect|status|vehicles))/;
  const todo = allEntries().filter((e) => e.method === 'GET' && !skip.test(e.path) && !e.self && !e.public); const out = {};
  let n = 0; await Promise.all([0, 1, 2, 3].map(async () => { while (n < todo.length) { const e = todo[n++];
    const p = e.path.replace(':platform/:id', `uber/${encodeURIComponent(id)}`).replace(':person', pid).replace(/:id\b/, '1').replace(':sha', 'a'.repeat(64)).replace(':conversation', '1').replace(':file', '1');
    const U = new URLSearchParams(common); for (const [k, v] of new URLSearchParams(X[e.path] || '')) U.set(k, v);
    if (/^\/api\/(pay|salik|people|leavers|driver-page|driver-questions|desk|driver-notes|hr|shift)/.test(e.path) && !/person=/.test(X[e.path] || '')) { U.set('person', payPid); U.set('person_id', payPid); }
    let r = await g(`${p}?${U}`); if (r.st >= 400 || !r.j) { const r2 = await g(`${p}?${X[e.path] || ''}`); if (r2.st < 400 && r2.j) r = r2; }
    out[e.path] = r; } }));
  return out;
}

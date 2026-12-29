/* WHOSE FILE IS THIS? — asked by the two loaders of a downloaded file.
   ─────────────────────────────────────────────────────────────────────────
   src/known_files.js companyOf holds the rule: the cars on the file say, and
   the number printed on it (a Salik account, a traffic file) is remembered from
   the file before. Here are the car list, the memory and the words. Nobody
   types a company and the file's name is never looked at: on the 35 files of
   December 2026 one name was wrong and one said nothing. */
import { garagePlatesSql } from './garage_sql.js';
import { fleetNames } from './cost_statement.js';
import { companyOf } from '../src/known_files.js';

const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (a, max = 6) => `${a.slice(0, max).join(', ')}${a.length > max ? ` and ${a.length - max} more` : ''}`;

/** The day and minute a file was downloaded, from the time its file was saved.
    That time is believed when it is after the newest line and not ahead of now;
    on all 35 files it was. Otherwise null, and a person says. */
export function takenAt(v, newest) {
  const t = typeof v === 'number' ? v : Date.parse(String(v ?? '')); if (!Number.isFinite(t) || t > Date.now() + 3e5) return null;
  /* The newest line is written to the minute. */
  return newest && t < Date.parse(`${newest.replace(' ', 'T')}+04:00`) - 6e4 ? null : new Date(Math.min(t, Date.now())).toISOString();
}

/** → { fleet, name, cars, strange, by }, or a refusal in words through `no`.
    `cars` are the cars of the whole list, as { plate, fleet_id }. */
export async function fileOwner(tq, { what, number, plates, was, chosen, fleet, no }) {
  const cars = await tq(`SELECT plate, fleet_id FROM (${garagePlatesSql}) c`); const nameOf = await fleetNames(tq); const map = new Map();
  /* A plate both companies had says nothing about whose the file is. */
  for (const c of cars) map.set(c.plate, map.has(c.plate) && map.get(c.plate) !== c.fleet_id ? '' : c.fleet_id);
  const strange = plates.filter((p) => !map.has(p)); const told = (l) => l.map((x) => ({ ok: false, text: x }));
  const o = companyOf({ plates: plates.filter((p) => map.get(p)), cars: map, was, chosen: chosen || null });
  if (o.refused) no(`${what} ${number} was ${nameOf(o.was)}’s before, and every car on this file is ${nameOf(o.fleet)}’s. Nothing was saved: check which company this file belongs to.`);
  if (o.ask) {
    if (fleet) o.fleet = fleet;
    else no(o.ask.length ? `The cars on this file belong to ${o.ask.map(nameOf).join(' and ')}. Say which company it is for.` : 'No car on this file is on our car list, and its number is new. Say which company it is for.', { needs: 'fleet_id', fleets: (await tq('SELECT id FROM fleet ORDER BY id')).map((x) => ({ id: x.id, name: nameOf(x.id) })) });
  }
  if (fleet && o.fleet !== fleet) no(`This file is ${nameOf(o.fleet)}’s, and you see ${nameOf(fleet)} only.`);
  const others = plates.filter((p) => map.get(p) && map.get(p) !== o.fleet); const theirs = [...new Set(others.map((p) => nameOf(map.get(p))))].join(' and ');
  const bad = [strange.length ? `${some(strange.length, 'car')} on it ${strange.length === 1 ? 'is' : 'are'} not on our car list: ${list(strange)}.` : null, others.length ? `${some(others.length, 'car')} on it ${others.length === 1 ? 'is' : 'are'} ${theirs}’s on our car list: ${list(others)}.` : null].filter(Boolean);
  return { fleet: o.fleet, name: nameOf(o.fleet), cars, strange, by: o.by || 'person', lines: bad.length ? told(bad) : [{ ok: true, text: `Every car on it is ${nameOf(o.fleet)}’s.` }] };
}

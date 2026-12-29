/* WHAT CAN BE DONE TO A TESLA FROM HERE, one list for the server and the page.
   ─────────────────────────────────────────────────────────────────────────
   The operator, 29 December 2026: "They need to be able to see tesla, control
   from here." Tesla has 72 commands. These are the ones that help somebody run
   a fleet; the rest (erasing a car's data, its PINs, its music) are not here and
   so cannot be asked for: src/tesla_control.js sends only what is on this list.

   Plain data, no imports: the page draws its buttons from it and the server
   checks against it, so a button and its rule can never differ.

     cap     whose right it needs (access_model.js). `tesla.open` is for what
             lets somebody into the car or lets it drive.
     parked  the car is read first, and nothing is sent unless it is parked.
     empty   …nor while the car says somebody is in it.
     ask     the sentence a person agrees to before it is sent.
     many    may be sent to several cars at once.
     args    what the person fills in. `place`: it says where somebody is going, so
             it is told only to a role that sees places (actionPlace).
     done    what is said when Tesla says yes.
     shows   the car is read again afterwards, so the page shows what is true
             and not what was asked for. */
export const GROUPS = Object.freeze([
  ['see', 'See it now'], ['find', 'Find the car'], ['doors', 'Doors and windows'], ['cool', 'Cooling'],
  ['charge', 'Charging'], ['drive', 'Driving'], ['guard', 'Sentry Mode'], ['software', 'Software'],
]);

const C = 'tesla.control'; const O = 'tesla.open';
const A = (code, group, label, o) => Object.freeze({ code, group, label, cap: C, parked: false, empty: false, ask: null, many: false, args: null, note: null, shows: false, ...o });

export const ACTIONS = Object.freeze([
  A('read', 'see', 'Read the car now', { many: true, done: 'Read', note: 'Where it is, its battery, doors, windows and temperature.' }),
  A('wake', 'see', 'Wake the car', { done: 'The car is awake', note: 'A sleeping car answers nothing until it is woken.' }),
  A('flash', 'find', 'Flash the lights', { done: 'The lights flashed', note: 'Only while it is parked.' }),
  A('horn', 'find', 'Sound the horn', { done: 'The horn sounded', ask: 'It is loud, and people near the car will hear it.', note: 'Only while it is parked.' }),
  A('lock', 'doors', 'Lock the doors', { many: true, shows: true, done: 'Locked' }),
  A('unlock', 'doors', 'Unlock the doors', { cap: O, parked: true, shows: true, done: 'Unlocked', ask: 'Anybody standing at the car can then get in.' }),
  A('windows_close', 'doors', 'Close the windows', { parked: true, empty: true, shows: true, done: 'The windows are closing', ask: 'Be sure that no hand, child or animal is at a window. The car may not notice a child or an animal inside.' }),
  A('windows_vent', 'doors', 'Open the windows a little', { cap: O, parked: true, shows: true, done: 'The windows are open a little', ask: 'The windows stay open until somebody closes them.' }),
  A('boot', 'doors', 'Open the boot', { cap: O, parked: true, shows: true, done: 'The boot is open', ask: 'Anybody standing at the car can then reach into it.' }),
  A('cool_on', 'cool', 'Start the cooling', { many: true, shows: true, done: 'The cooling is on', note: 'It uses battery while it runs.' }),
  A('cool_off', 'cool', 'Stop the cooling', { many: true, parked: true, empty: true, shows: true, done: 'The cooling is off', ask: 'The inside gets hot quickly. The car may not notice a child or an animal inside.' }),
  A('temp', 'cool', 'Set the temperature', { many: true, done: 'The temperature is set',
    args: [{ key: 'c', label: 'Degrees', type: 'number', min: 16, max: 28, step: 1, value: 22, unit: '°C' }] }),
  A('charge_start', 'charge', 'Start charging', { shows: true, done: 'Charging has started', note: 'The cable has to be in.' }),
  A('charge_stop', 'charge', 'Stop charging', { shows: true, done: 'Charging has stopped', ask: 'The charge ends now, and the car keeps the level it has.' }),
  A('charge_limit', 'charge', 'Set the charge limit', { many: true, shows: true, done: 'The charge limit is set',
    args: [{ key: 'percent', label: 'Stop charging at', type: 'number', min: 50, max: 100, step: 5, value: 80, unit: '%' }] }),
  A('port_open', 'charge', 'Release the charging cable', { parked: true, done: 'The charge port is open', ask: 'Anybody standing at the car can then take the cable out.' }),
  A('place', 'drive', 'Send a place to the car’s screen', { done: 'The place is on the car’s screen', note: 'The driver sees it and starts the route.',
    args: [{ key: 'text', label: 'Address or name of the place', type: 'text', place: true, min: 3, max: 200, value: '' }] }),
  A('start', 'drive', 'Let it drive without its key', { cap: O, parked: true, done: 'It can be driven away for the next two minutes', ask: 'Whoever sits in the car can drive it away within two minutes.' }),
  A('sentry_on', 'guard', 'Turn Sentry Mode on', { many: true, shows: true, done: 'Sentry Mode is on', note: 'The cameras watch the parked car. It uses battery and keeps the car awake.' }),
  A('sentry_off', 'guard', 'Turn Sentry Mode off', { many: true, shows: true, done: 'Sentry Mode is off' }),
  A('update', 'software', 'Install the software update', { many: true, parked: true, empty: true, done: 'The update is set to install', ask: 'The car cannot be driven while it installs, often for half an hour. Nobody should be in it then.',
    args: [{ key: 'in_hours', label: 'When', type: 'choice', value: '0', options: [['0', 'Now'], ['1', 'In 1 hour'], ['2', 'In 2 hours'], ['4', 'In 4 hours'], ['8', 'In 8 hours']] }] }),
  A('update_cancel', 'software', 'Cancel the software update', { done: 'The update will not install', note: 'Only until it has started.' }),
]);
export const ACTION = Object.freeze(Object.fromEntries(ACTIONS.map((a) => [a.code, a])));
export const CAP_OF = Object.freeze(Object.fromEntries(ACTIONS.map((a) => [a.code, a.cap])));

/* Tesla's price list, in US dollars, read on 29 December 2026: commands 1,000 for
   $1, a live read 500 for $1, a wake-up 50 for $1. */
export const PRICE = Object.freeze({ command: 0.001, read: 0.002, wake: 0.02 });

/** What the person filled in, checked: { args } or { error }. */
export function argsOf(action, given) {
  const out = {}; const g = given && typeof given === 'object' && !Array.isArray(given) ? given : {};
  for (const f of ACTION[action]?.args || []) {
    const v = g[f.key];
    if (f.type === 'number') {
      const n = typeof v === 'number' ? v : /^\d{1,3}$/.test(String(v ?? '').trim()) ? Number(v) : NaN;
      if (!Number.isInteger(n) || n < f.min || n > f.max) return { error: `${f.label}: choose a whole number from ${f.min} to ${f.max}.` };
      out[f.key] = n;
    } else if (f.type === 'choice') {
      const s = String(v ?? f.value);
      if (!f.options.some(([k]) => k === s)) return { error: `${f.label}: choose one from the list.` };
      out[f.key] = s;
    } else {
      // eslint-disable-next-line no-control-regex
      const s = String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
      if (s.length < f.min || s.length > f.max) return { error: `${f.label}: write between ${f.min} and ${f.max} characters.` };
      out[f.key] = s;
    }
  }
  return { args: out };
}
/** The place somebody was sent to, apart from the words: only a role that sees
    places is told it, and the audit log never is. */
export const actionPlace = (action, args) => (ACTION[action]?.args || []).filter((f) => f.place).map((f) => args?.[f.key]).find((v) => v != null) ?? null;
/** "Set the charge limit: 80%", for a list of what was sent. */
export function actionWords(action, args) {
  const a = ACTION[action]; if (!a) return String(action);
  const bits = (a.args || []).map((f) => {
    const v = args?.[f.key]; if (v == null || f.place) return null;
    return f.type === 'choice' ? (f.options.find(([k]) => k === String(v)) || [null, String(v)])[1].toLowerCase() : `${v}${f.unit || ''}`;
  }).filter(Boolean);
  return a.label + (bits.length ? `: ${bits.join(', ')}` : '');
}
/** The most one send can cost, in US dollars. */
export const mostUsd = (action, { wake = false, many = false } = {}) => {
  const a = ACTION[action]; if (!a) return 0;
  const reads = (action === 'read' ? 1 : 0) + (a.parked ? 1 : 0) + (a.shows && !many ? 1 : 0);
  return (['read', 'wake'].includes(action) ? 0 : PRICE.command) + reads * PRICE.read + (wake || action === 'wake' ? PRICE.wake : 0);
};

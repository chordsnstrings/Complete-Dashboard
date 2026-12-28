/* The words of a complaint, once: the server checks against them and writes them
   into the history, the page prints them (api/desk_routes.js, complaints.js). */
export const KINDS = [['lost_item', 'Lost item'], ['driving', 'Driving'], ['behavior', 'Behavior'], ['car', 'The car'], ['price', 'Price'], ['other', 'Other']];
export const REPORTED = [['passenger', 'Passenger'], ['hotel', 'Hotel'], ['driver', 'Driver'], ['office', 'Office']];
export const CHANNELS = [['phone', 'Phone'], ['whatsapp', 'WhatsApp'], ['email', 'E-mail'], ['platform', 'Uber, Bolt or Yango'], ['in_person', 'In person'], ['other', 'Another way']];
export const WHERE = [['not_known', 'Not known yet'], ['in_car', 'In the car'], ['with_driver', 'With the driver'], ['office', 'In the office'], ['given_back', 'Given back'], ['not_found', 'Not found']];
export const OUTCOMES = [['returned', 'Found and given back', ['lost_item']], ['not_found', 'Not found', ['lost_item']], ['refunded', 'Money given back', null], ['warning', 'Warning given to the driver', null], ['not_justified', 'Not justified', null], ['solved', 'Put right another way', null]];
export const nameOf = (list, code) => (list.find((x) => x[0] === code) || [])[1] || code || null;
export const outcomesFor = (kind) => OUTCOMES.filter(([, , only]) => !only || only.includes(kind));
/* Days until somebody must have dealt with it: a start for the form, not a rule. */
export const DUE_IN = { lost_item: 1, driving: 3, behavior: 3, car: 3, price: 3, other: 3 };

/* The words for a provider's own fields, shared by Collection health (what
   each source sends) and Provider fields. Pure, so it is tested by itself. */

/* Is this field one person's, or one thing's?
   A page may show an example of a field that has a few kinds ("inside-dubai",
   "room-charge"); it must never show a name, a phone number, an address, a
   plate or an id to say that the field exists. The daily check withheld some
   (a password, an Emirates ID) and listed others: driver names on two Yango
   endpoints, the hotel drivers' last names, plates and addresses (the audit of
   2026-12-24). Read word by word (driverInfo.lastName, "Plate No",
   order.short_id): matched as letters, "lat" also hid "platform" and "vin"
   hid "driving". */
const ALWAYS = new Set(['phone', 'mobile', 'email', 'mail', 'plate', 'license', 'licence', 'callsign', 'emirates', 'vin', 'address',
  'location', 'lat', 'lon', 'lng', 'latitude', 'longitude', 'password', 'token', 'birth', 'uuid', 'identity', 'image', 'photo', 'rfid',
  'note', 'notes', 'comment', 'comments', 'room', 'names']);
/* "Alert Name", "category_info.name", "color_name": the name of a kind. */
const KIND = new Set(['alert', 'category', 'color', 'colour', 'fuel', 'type', 'company', 'rule', 'product', 'tier', 'service']);
/* "category_id", "group_id": the id IS the kind, and the one thing worth reading. */
const words = (key) => String(key ?? '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
export function personalField(key) {
  const w = words(key);
  if (!w.length) return false;
  if (w.some((x) => ALWAYS.has(x))) return true;
  const last = w[w.length - 1];
  if (last === 'name' || last === 'id' || last === 'ids' || last === 'number') {
    const before = w[w.length - 2];
    return !(KIND.has(before) || before === 'group' || (before === 'info' && KIND.has(w[w.length - 3])));
  }
  return false;
}

/* "string", "number", "boolean", "array", "object" → words. */
export const typeWord = (t) => ({ string: 'text', number: 'number', boolean: 'yes or no', array: 'list', object: 'group' })[t] || (t ? String(t) : 'empty');

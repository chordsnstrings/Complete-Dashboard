/* THE UNIT OF A MEASURE A DRIVER IS COMPARED ON, one answer for the driver page
   and the phone's driver card. The phone printed "Distance driven 1,980" with no
   unit, and "Average trip length 11.4" had none on either (2026-12-26). */
/* The unit of each measure: a bare "Distance driven: 1,963.7" said nothing of
   what it was 1,963.7 of. */
const METRIC_UNIT = { km: 'km', distance: 'km', revenue: 'AED', earnings: 'AED',
  fare: 'AED', 'trip length': 'km', trips: 'trips', bookings: 'bookings', days: 'days', hours: 'h',
  rate: '%', pct: '%', completion: '%', cancellation: '%', acceptance: '%', rating: '★' };
/* And never the word the label already said. The unit exists to disambiguate a
   bare number, so "Bookings (bookings)" disambiguates nothing — and at 1440px
   the longer one clipped to "Bookings a working day (b…", an ellipsis earned
   by a word the row had already used. Both appeared the moment the trips row
   was renamed from "Trips completed" to what it actually counts. */
export const unitFor = (m) => {
  const l = String(m.label || '').toLowerCase();
  const u = m.unit || Object.entries(METRIC_UNIT).find(([k]) => l.includes(k))?.[1] || '';
  return u && l.includes(String(u).toLowerCase()) ? '' : u;
};

/* The words of a call to a driver and of a ready text, for the page and for the
   server (api/reach_routes.js). FIX-STATUS OPSDAY, 2026-12-30. Nothing here may
   import anything a server cannot load. */
export const RESULTS = Object.freeze([
  { code: 'coming', label: 'Coming' },
  { code: 'no_answer', label: 'No answer' },
  { code: 'sick', label: 'Sick' },
  { code: 'day_off', label: 'Day off' },
]);
export const ABOUT = Object.freeze([
  { code: 'late', label: 'A late start' }, { code: 'target', label: 'The target' }, { code: 'live', label: 'Where the car is' }, { code: 'shift', label: 'The shift plan' },
  { code: 'trip', label: 'A trip with no booking' }, { code: 'car', label: 'The car' }, { code: 'cash', label: 'The cash' }, { code: 'other', label: 'Something else' },
]);
/* READY TEXTS. Short enough for one SMS each (160 plain letters), in the plain
   words the drivers already get. `about` puts the one for the page first. */
export const READY = Object.freeze([
  { code: 'late', about: 'late', label: 'Come online', words: 'Your shift has started and you are not online yet. Please go online now or call the office.' },
  { code: 'call', about: 'shift', label: 'Call the office', words: 'Please call the office when you read this.' },
  { code: 'target', about: 'target', label: 'More trips', words: 'You are below your target today. Please stay online and take the next trips. Call the office if there is a problem.' },
  { code: 'trip', about: 'trip', label: 'Register the trip', words: 'Your car drove with a passenger and no booking. Please call your supervisor today and register the trip.' },
  { code: 'car', about: 'car', label: 'Bring the car', words: 'Please bring your car to the office today.' },
  { code: 'cash', about: 'cash', label: 'Hand in cash', words: 'Please hand in your cash at the office today.' },
]);

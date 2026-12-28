/* CARS ADDED BY HAND, for the practice server: the real routes over the made-up
   fleet of mock_upkeep.mjs, which says why. */
import { practiceCars } from './mock_upkeep.mjs';
export function mountFleetAddMocks(app, { plates = () => ['X10001', 'X10002', 'X10003', 'X10004', 'X10005'] } = {}) {
  const real = practiceCars(plates); app.get('/api/fleet/cars', real); app.post(/^\/api\/fleet\/cars(\/|$)/, real);
}

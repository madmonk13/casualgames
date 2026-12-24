// The bridges past the edge of town, for the view (metres: x west, z north, as mapdata.js has
// them): the city's own (CITY.scenery). The ones you can drive are in mapdata.js (MAP.bridges):
// streets like any other, each on a strip of land of its own over the water, dressed by bridges.js.
import { CITY } from './mapdata.js';

// none of the drivable bridges is raised (they're level with the streets): nothing to clear
export const DRIVABLE = [];

// Scenery: polylines out over the water, at deck height y; kind picks the look
export const SCENERY = CITY.scenery || [];

// is (x, z) at the foot of a raised bridge? (none here)
export function atBridgeFoot() {
  return null;
}

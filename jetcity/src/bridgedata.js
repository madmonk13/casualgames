// The bridges past the edge of town, for the view (metres: x west, z north, as mapdata.js has
// them). The one you can drive is in mapdata.js (MAP.bridges): a street like any other, on a strip
// of land of its own over the water, dressed by bridges.js.

// none of the drivable bridges is raised (they're level with the streets): nothing to clear
export const DRIVABLE = [];

// Scenery: polylines out over the water, at deck height y; kind picks the look. (None in Jet City.)
export const SCENERY = [];

// is (x, z) at the foot of a raised bridge? (none here)
export function atBridgeFoot() {
  return null;
}

// The bridges past the edge of town, for the view (metres: x west, z north, as mapdata.js has
// them). The ones you can drive are in mapdata.js (MAP.bridges): streets like any other, each on a
// strip of land of its own over the water, dressed by bridges.js.

// none of the drivable bridges is raised (they're level with the streets): nothing to clear
export const DRIVABLE = [];

// Scenery: polylines out over the water, at deck height y; kind picks the look
export const SCENERY = [
  { name: 'West End Bridge', pts: [[1500, 395], [1500, 351], [1500, -329], [1500, -380]], hw: 9, y: 9, color: 0xf2b01e, kind: 'arch' },
  { name: '31st Street Bridge', pts: [[-1480, 440], [-1490, 467], [-1520, 698], [-1525, 725]], hw: 6, y: 8, color: 0xf2b01e, kind: 'arch' },
  { name: 'Hot Metal Bridge', pts: [[-1560, -380], [-1560, -392], [-1560, -625], [-1560, -640]], hw: 6, y: 7, color: 0x6a5a4a, kind: 'truss' },
];

// is (x, z) at the foot of a raised bridge? (none here)
export function atBridgeFoot() {
  return null;
}

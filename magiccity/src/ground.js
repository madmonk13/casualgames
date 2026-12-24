// What's under your wheels when you leave the road: grass, or null for anything hard (a street, a
// sidewalk, a deck), for the dust the tyres kick up (scenery.js). Downtown, only the parks' lawns
// are grass.

const LIFTED = 0.35; // this far over the ground, you're on a deck or a ramp

// p: your position; world: { city }
export function looseGround(p, { city }) {
  const { x, z } = p;
  if (p.y - city.groundAt(x, z) > LIFTED) return null;
  return city.inPark(x, z) ? 'grass' : null;
}

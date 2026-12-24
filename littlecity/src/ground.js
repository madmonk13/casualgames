// What's under your wheels when you leave the road: grass, dirt, or null for anything hard (a road,
// a pavement, a deck, the railway's ballast), for the dust the tyres kick up (scenery.js). It only
// asks the places themselves where their roads are, so there's nothing to keep in step with the maps.

import { HALF, BLOCK, ROAD_W, LIMIT, EDGE_DEPTH, RAIL_HW, streetAt } from './city.js';
import { HX, HEADLAND } from './harbor.js';
import { EAST, NORTH, SPUR_ZW, linkDist, onHighway } from './links.js';
import { HR_HW, harborRoadDist } from './harborroad.js';
import { railDist } from './rail.js';
import { YARD } from './stunts.js';
import { riverX } from './river.js';

const SPUR_HW = 6; // the spur's half width, and Yard Rd's
const TRACK = 7.5; // and the stunt yard's lanes'
const LIFTED = 0.35; // this far over the ground, you're on a deck or a ramp

const inRect = (R, x, z) => x > R.x0 && x < R.x1 && z > R.z0 && z < R.z1;

// p: your position; world: { city, suburb, countryside }
export function looseGround(p, { city, suburb, countryside }) {
  const { x, z } = p;
  // the stunt yard's loop, and the banked turns at its ends (which are decks, but dirt ones)
  if (z > YARD.out - 12 && z < YARD.back + 12 && x > YARD.x0 - 27 && x < YARD.x1 + 27) {
    if (x < YARD.x0 || x > YARD.x1) return 'dirt';
    if (p.y - city.groundAt(x, z) > LIFTED) return null;
    return Math.min(Math.abs(z - YARD.out), Math.abs(z - YARD.back)) < TRACK ? 'dirt' : countryside.fieldAt(x, z);
  }
  if (p.y - city.groundAt(x, z) > LIFTED) return null;
  // town: only its parks are grass
  if (Math.abs(x) < LIMIT && Math.abs(z) < LIMIT) {
    const i = Math.floor((x + HALF) / BLOCK), j = Math.floor((z + HALF) / BLOCK), edge = ROAD_W / 2 + 3;
    if (!city.parks.has(`${i},${j}`)) return null;
    const u = x - streetAt(i), v = z - streetAt(j);
    return u > edge && u < BLOCK - edge && v > edge && v < BLOCK - edge ? 'grass' : null;
  }
  const A = LIMIT + EDGE_DEPTH;
  if (Math.abs(x) < A && Math.abs(z) < A) return null; // (paved, under and behind the buildings round the edge)
  if (z < 0 && Math.abs(x) < HX + HEADLAND) return null; // the harbor and its tunnel
  // the roads out here
  if (Math.abs(x - NORTH.x) < NORTH.hw && z > 0 && z < SPUR_ZW) return null;
  if (Math.abs(z - EAST.z) < EAST.hw && x > 0) return null;
  if (linkDist(x, z) < SPUR_HW || (x > 0 && onHighway(x, z)) || harborRoadDist(x, z) < HR_HW || railDist(x, z) < RAIL_HW) return null;
  if (x < 0) {
    if (suburb.clearance(x, z) < 2) return null; // a street, or its sidewalk
    const { PLAZA, SCHOOL } = suburb.places;
    if (inRect(PLAZA, x, z)) return null;
    if (inRect(SCHOOL, x, z) && x > SCHOOL.x1 - 46 && z > SCHOOL.z1 - 62) return null; // (its car park)
    const F = suburb.field, far = Math.max(F.x0 - x, x - F.x1, F.z0 - z, z - F.z1);
    if (far > 0 && far < F.edge) return 'dirt'; // (the running track round the pitch)
    if (Math.abs(x - riverX(z)) < 7 && p.y < -0.9) return null; // down in the brook
  }
  return countryside.fieldAt(x, z);
}

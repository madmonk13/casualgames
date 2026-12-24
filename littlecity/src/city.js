// The city: a square grid of two-lane-each-way streets with blocks of buildings between them,
// a few parks, street trees and lamps, and the addresses deliveries go between. Everything
// static is merged into a few meshes per chunk of the city (CHUNK metres square: walls, the
// solid bits on top, the ground, the road markings), so the skyline costs a handful of draw
// calls per chunk and three.js skips the chunks behind you, past the fog or outside the sun's
// shadow box. The town sits on rolling hills (heightAt): the
// roads follow the ground, sidewalks and blocks sit a kerb's height above it, and buildings
// are sunk into the slope so they stand level.

import * as THREE from 'three';
import { worldDetail, manholeTexture, drainTexture } from './look.js';
import { mulberry32, hash2 } from './rng.js';
import { Blobs } from './shadows.js';
import { addLamp } from './nightlights.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const BLOCKS = 8; // blocks across the drivable city (roads = BLOCKS + 1 each way)
export const BLOCK = 80; // metres between street centre lines
export const ROAD_W = 17; // kerb to kerb: two 3.5 m lanes each way, plus a 1.5 m bike lane or shoulder each side
export const SHOULDER = (ROAD_W - 4 * 3.5) / 2;
export const LANE_W = 3.5;
export const SIDEWALK = 3;
export const CURB = 0.15; // sidewalks and blocks sit this high
export const HALF = (BLOCKS * BLOCK) / 2; // the outer streets' centre lines
export const LIMIT = HALF + ROAD_W / 2 + SIDEWALK; // outer edge of the drivable city
const LOT_INSET = 1; // gap between neighbouring buildings (half of it on each side)
export const EDGE_DEPTH = 36; // how deep the wall of buildings round the edge of town is
const ALLEY_W = 7; // an alley cut through the middle of a block
const ALLEY_CHANCE = 0.17; // share of (non-park) blocks that have one
// each district (3×3 blocks) has its own shade of asphalt
const ASPHALT = [0x55585f, 0x5c5955, 0x4f545c, 0x5a5d5e, 0x52565a];
const districtAsphalt = (i, j) => ASPHALT[Math.floor(hash2(Math.floor(i / 3), Math.floor(j / 3), 61) * ASPHALT.length)];
const bikeStreet = (i, ns) => hash2(ns ? i : 99, ns ? 99 : i, ns ? 41 : 42) < 0.3; // green bike lanes either side
// the landmarks: a clock tower downtown by the start, a stadium out east, a TV mast on the highest hill
const CLOCK_BLOCK = [3, 3], STADIUM_BLOCK = [6, 1];
const CELL = 16; // spatial hash cell for collision lookups
// Parking garages: open concrete decks you can drive up, filling the street half of a block.
// In the garage's own frame u runs along the street and v from the street (v = -G_VH) to the back.
// Ramps climb in the two strips along the long sides (the back strip first, then the street-side
// one, then the back again, switching back at the ends), so each level is reached from the one
// below; the middle and the ends of each level are flat deck.
const GARAGES = 3;
const G_UH = 27, G_VH = 15; // half length and half depth
const G_RU = 15; // the ramps run from u = -G_RU to +G_RU
const G_STRIP = 6; // a ramp's width
const G_LEVELS = 3; // decks above the ground floor (the top one is the open roof)
const G_FIRST = 3.6, G_STOREY = 3.4; // headroom under the first deck, then floor to floor
const G_SLAB = 0.35, G_PARAPET = 1.0, G_WALL = 0.3;
const G_ENTRY = 4.5; // half width of the way in from the street
const G_JUMP = 5; // half width of the gaps in the roof's end walls, to drive off
const G_LEVEL_GROUND = 2.6; // how far the ground under a garage may rise and fall
const GARAGE_SIDES = [[0, -1, 's'], [0, 1, 'n'], [-1, 0, 'w'], [1, 0, 'e']]; // the street it faces
const KN_UP = new THREE.Vector3(0, 1, 0), KN_V = new THREE.Vector3(), KN_Q = new THREE.Quaternion();
const KN_M = new THREE.Matrix4(), KN_R = new THREE.Matrix4(), KN_T = new THREE.Matrix4(), KN_W = new THREE.Matrix4();
const SHORT_SOLIDS = new Set(['tree', 'lamp', 'barrier']);
const CLIFF = 2.2; // ground rising more than this per metre is a step, not a slope
const STEP_UP = 0.6; // how far up a surface can be and still be driven onto (kerbs, ramp joins)
// The tunnel to the harbor: north-south street TUNNEL_STREET carries on south out of town
// through a portal in the wall of buildings (see harbor.js)
export const TUNNEL_STREET = 4;
export const TUNNEL_X = TUNNEL_STREET * BLOCK - HALF;
export const TUNNEL_HW = ROAD_W / 2 + 1; // half width between the tunnel's walls (a walkway each side)
export const TUNNEL_H = 6.5; // headroom
const PORTAL_HW = TUNNEL_HW + 0.3; // the gap left in the edge buildings for it
// The highway: elevated over east-west street HIGHWAY_STREET, out through the east edge of town
// and down the coast to the harbor (see highway.js)
export const HIGHWAY_STREET = 6;
export const HIGHWAY_Z = HIGHWAY_STREET * BLOCK - HALF;
export const HIGHWAY_HW = 16.7; // half width of its deck: four lanes each way and a painted median
const HIGHWAY_SETBACK = 6; // how far the buildings along it stand back
// the block its ramp climbs over (wider than the street there), to keep poles and trees off
export const highwayRampAt = (x, z) =>
  x > HIGHWAY_FROM * BLOCK - HALF + ROAD_W / 2 - 3 && x < (HIGHWAY_FROM + 1) * BLOCK - HALF - ROAD_W / 2 + 3 && Math.abs(z - (HIGHWAY_STREET * BLOCK - HALF)) < HIGHWAY_HW + 1;
export const HIGHWAY_FROM = 4; // its ramp climbs off this north-south street (the low point of the hill)
export const HIGHWAY_GAP = 20; // half width of the gap left for it in the east edge buildings
// and one of the east-west streets carries on out through the east edge, down the bank to the coast
// road (links.js)
export const EAST_LINK_Z = 1 * BLOCK - (BLOCKS * BLOCK) / 2;
const EAST_LINK_GAP = ROAD_W / 2 + 1; // half width of its gap in the east edge buildings
// and the middle north-south street (the tunnel's) carries on out through the north edge, down the
// bank and up to the north spur (links.js)
export const NORTH_LINK_X = TUNNEL_X;
const NORTH_LINK_GAP = ROAD_W / 2 + 1; // half width of its gap in the north edge buildings
// The suburb (see suburb.js): these east-west streets carry on out through gaps in the west edge
// of town, down the bank and across to it
export const SUBURB_STREETS = [2, 6];
const SUBURB_GAP = ROAD_W / 2 + 1; // half width of each gap in the west edge buildings
// the bank outside the edge of town reaches out this far (countryside.js), and the fenced-in land
// west of town the suburb stands on (where you can drive, bank and all)
export const BANK_RUN = 60;
// and a strip of fields round it, inside its fence: room to come down in, off a jump over the houses
export const VERGE = 70; // (in line with the ring's fence, ring.js)
export const WEST = { x0: -1040, x1: -(LIMIT - 3), z0: -(LIMIT + EDGE_DEPTH), z1: LIMIT + EDGE_DEPTH };
// and the stunt yard's field (stunts.js), carrying on north from that verge (short of Maple Brook):
// far enough out that nothing launched on the course comes down past the fence
export const YARD_FIELD = { x0: WEST.x0 - VERGE, x1: -472, z0: WEST.z1 + VERGE, z1: 560 };
export const suburbRoadAt = (z) => SUBURB_STREETS.some((j) => Math.abs(z - (j * BLOCK - HALF)) < ROAD_W / 2);
// The railway (see rail.js): east-west through the middle of block row RAIL_ROW in its own fenced
// corridor, the blocks either side backing onto it, with a level crossing on every north-south
// street, then out through the edge of town both ways (under a building bridging the gap)
export const RAIL_ROW = 4;
export const RAIL_Z = RAIL_ROW * BLOCK - HALF + BLOCK / 2;
export const RAIL_HW = 6; // half width of the corridor, fence to fence
export const RAIL_STATION = 3; // the block (along x) the station's in, where the corridor's wider for the platforms
export const RAIL_ST_HW = 9.5;
export const railHW = (x) => (x > RAIL_STATION * BLOCK - HALF && x < (RAIL_STATION + 1) * BLOCK - HALF ? RAIL_ST_HW : RAIL_HW);
export const CHUNK = 4 * BLOCK; // the static meshes are split into squares this big, so they can be culled
const chunkKey = (x, z) => `${Math.floor((x + HALF) / CHUNK)},${Math.floor((z + HALF) / CHUNK)}`;

// Baked shading: how much a wall's colour is darkened dy metres up from the ground it stands on
// (most at its foot, fading out a few metres up), the way the sky's light is blocked down there
export const groundAO = (dy) => 0.58 + 0.42 * (1 - Math.exp(-Math.max(0, dy) / 5));

// x (or z) of street i, 0..BLOCKS
export const streetAt = (i) => i * BLOCK - HALF;
// the street index nearest a coordinate
export const nearestStreet = (x) => Math.max(0, Math.min(BLOCKS, Math.round((x + HALF) / BLOCK)));

// ---------- the lie of the land ----------
// Hilly like a real hill town: every intersection is a level plateau at its own height, each
// block of street between two intersections is one straight grade, and the roads are level from
// kerb to kerb. Where the grade changes at an intersection there's a sharp crest, and taken fast
// that throws you into the air. The blocks between the streets slope to meet all four sides.
// Node heights come from a few broad rises plus a little jitter, so neighbouring blocks differ.
// (laid out for 64 m blocks; HILL_SCALE stretches them to the city's real size)
const HILL_SCALE = BLOCK / 64;
const HILLS = [
  { x: 120, z: -110, r: 105, h: 26 },
  { x: -150, z: 140, r: 95, h: 21 },
  { x: -70, z: -180, r: 70, h: 11 },
  { x: 190, z: 175, r: 80, h: 14 },
].map((b) => ({ ...b, x: b.x * HILL_SCALE, z: b.z * HILL_SCALE, r: b.r * HILL_SCALE }));
const JITTER = 3.2; // metres of random rise or fall at each intersection
const NODE_H = [];
for (let i = 0; i <= BLOCKS; i++) {
  NODE_H.push([]);
  for (let j = 0; j <= BLOCKS; j++) {
    const x = streetAt(i), z = streetAt(j);
    let h = 0;
    for (const b of HILLS) h += b.h * Math.exp(-((x - b.x) ** 2 + (z - b.z) ** 2) / (2 * b.r * b.r));
    NODE_H[i].push(h + (hash2(i, j, 31) - 0.5) * 2 * JITTER + JITTER);
  }
}
// Along one axis: which two intersections a coordinate sits between, and how far. On a street
// (within its kerbs) it snaps to that street, so the road is level across.
function gridAxis(c, out) {
  const n = Math.max(0, Math.min(BLOCKS, Math.round((c + HALF) / BLOCK)));
  if (Math.abs(c - streetAt(n)) <= ROAD_W / 2) {
    out.a = out.b = n;
    out.t = 0;
    return out;
  }
  const a = Math.max(0, Math.min(BLOCKS - 1, Math.floor((c + HALF) / BLOCK)));
  out.a = a;
  out.b = a + 1;
  out.t = Math.max(0, Math.min(1, (c - streetAt(a) - ROAD_W / 2) / (BLOCK - ROAD_W)));
  return out;
}
const AX = { a: 0, b: 0, t: 0 }, AZ = { a: 0, b: 0, t: 0 };
export function heightAt(x, z) {
  gridAxis(x, AX);
  gridAxis(z, AZ);
  const h0 = NODE_H[AX.a][AZ.a] + (NODE_H[AX.b][AZ.a] - NODE_H[AX.a][AZ.a]) * AX.t;
  const h1 = NODE_H[AX.a][AZ.b] + (NODE_H[AX.b][AZ.b] - NODE_H[AX.a][AZ.b]) * AX.t;
  return h0 + (h1 - h0) * AZ.t;
}
// the ground's up vector at (x, z), into out (a Vector3)
export function normalAt(x, z, out) {
  const e = 0.5;
  const dx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e);
  const dz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
  return out.set(-dx, 1, -dz).normalize();
}
const tmpN = new THREE.Vector3();

const RESTAURANTS = [
  'Noodle Nook', 'Taco Tower', 'Burger Barn', 'Pizza Planet Pie', 'Curry Corner', 'Dumpling Den', 'Wrap Star',
  'The Salad Bar', 'Bao Wow', 'Pho Real', 'Sushi Shack', 'Grill Seeker', 'Wok This Way', 'Bagel Bros',
  'Falafel Fiesta', 'Mac Attack', 'Ramen Rocket', 'Kebab Kabin', 'Pasta Point', 'Waffle Wagon', 'Chili Chalet',
  'Poke Pit', 'Soup Dog', 'Crepe Escape',
];
const WALL_TINTS = [0xf1e4d4, 0xd8c0a4, 0xc6d0da, 0xe6c8b8, 0xb9c6b2, 0xf4f3ee];
const AWNING_COLORS = [0xe84a3a, 0xf5b81c, 0x2fb36b, 0x2f7fd4, 0x8a5cd0, 0xff7a2e, 0xe85a9a];

// ---------- textures ----------
// Windows: an 8×8 grid of cells, each 4 m wide and 3.5 m tall in the world. The emissive map
// lights a scattering of them, and glows in at night through addLamp.
const WIN_U = 4, WIN_V = 3.5, WIN_CELLS = 8;
function windowTextures() {
  const size = 512, cell = size / WIN_CELLS;
  const wall = document.createElement('canvas');
  wall.width = wall.height = size;
  const lit = document.createElement('canvas');
  lit.width = lit.height = size;
  const w = wall.getContext('2d'), l = lit.getContext('2d');
  w.fillStyle = '#ffffff';
  w.fillRect(0, 0, size, size);
  l.fillStyle = '#000000';
  l.fillRect(0, 0, size, size);
  const r = mulberry32(77);
  for (let i = 0; i < WIN_CELLS; i++) {
    for (let j = 0; j < WIN_CELLS; j++) {
      const x = i * cell + 10, y = j * cell + 12, ww = cell - 20, hh = cell - 26;
      w.fillStyle = '#3a5170';
      w.fillRect(x, y, ww, hh);
      w.fillStyle = 'rgba(255,255,255,0.18)';
      w.fillRect(x, y, ww, hh * 0.35);
      w.fillStyle = '#d9d9d9';
      w.fillRect(x - 3, y + hh, ww + 6, 4); // sill
      if (r() < 0.4) {
        l.fillStyle = r() < 0.7 ? '#ffd58a' : '#cfe4ff';
        l.fillRect(x, y, ww, hh);
      }
    }
  }
  const mk = (c) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  return { map: mk(wall), emissiveMap: mk(lit) };
}

// ---------- geometry builder ----------
export class Builder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.col = [];
    this.idx = [];
  }

  // a quad from four corners (counter-clockwise seen from the front), with uvs and an optional colour
  // (ao: if given, (x, y, z) => a factor each corner's colour is darkened by: baked shading)
  quad(a, b, c, d, n, uvs = [[0, 0], [1, 0], [1, 1], [0, 1]], color = null, ao = this.ao) {
    const base = this.pos.length / 3;
    for (const p of [a, b, c, d]) this.pos.push(p[0], p[1], p[2]);
    for (let k = 0; k < 4; k++) this.nor.push(n[0], n[1], n[2]);
    for (const t of uvs) this.uv.push(t[0], t[1]);
    if (color) {
      for (const p of [a, b, c, d]) {
        const f = ao ? ao(p[0], p[1], p[2]) : 1;
        this.col.push(color.r * f, color.g * f, color.b * f);
      }
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // a flat rectangle on the ground plane at height y
  flat(x0, z0, x1, z1, y, color = null, uvScale = 0) {
    const uvs = uvScale ? [[x0 / uvScale, z1 / uvScale], [x1 / uvScale, z1 / uvScale], [x1 / uvScale, z0 / uvScale], [x0 / uvScale, z0 / uvScale]] : undefined;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], uvs, color);
  }

  // a flat rectangle facing down (the underside of a deck)
  under(x0, z0, x1, z1, y, color = null) {
    this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [0, -1, 0], undefined, color);
  }

  // a quad from four corners in either winding, turned to face the side hint points to
  face(a, b, c, d, hint, color = null) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) {
      [b, d] = [d, b];
      [nx, ny, nz] = [-nx, -ny, -nz];
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    this.quad(a, b, c, d, [nx / l, ny / l, nz / l], undefined, color);
  }

  // an axis-aligned box's four sides and top (no bottom). wallUV: uvs in window cells
  box(x0, y0, z0, x1, y1, z1, { wallUV = false, color = null, top = true } = {}) {
    const U = (m) => (wallUV ? m / (WIN_U * WIN_CELLS) : 0);
    const V = (m) => (wallUV ? m / (WIN_V * WIN_CELLS) : 0);
    const du = x1 - x0, dw = z1 - z0, h0 = V(y0), h1 = V(y1);
    // +z side, -z side, +x side, -x side
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [[0, h0], [U(du), h0], [U(du), h1], [0, h1]], color);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [[0, h0], [U(du), h0], [U(du), h1], [0, h1]], color);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [[0, h0], [U(dw), h0], [U(dw), h1], [0, h1]], color);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [[0, h0], [U(dw), h0], [U(dw), h1], [0, h1]], color);
    if (top) this.flat(x0, z0, x1, z1, y1, color);
  }

  // a surface draped over the hills: a grid of quads over [x0,x1]×[z0,z1] at about stepX × stepZ,
  // lifted lift above the ground
  grid(x0, z0, x1, z1, stepX, stepZ, lift, color) {
    const nx = Math.max(1, Math.round((x1 - x0) / stepX)), nz = Math.max(1, Math.round((z1 - z0) / stepZ));
    const base = this.pos.length / 3;
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = x0 + ((x1 - x0) * i) / nx, z = z0 + ((z1 - z0) * j) / nz;
        this.pos.push(x, heightAt(x, z) + lift, z);
        normalAt(x, z, tmpN);
        this.nor.push(tmpN.x, tmpN.y, tmpN.z);
        this.uv.push(0, 0);
        if (color) this.col.push(color.r, color.g, color.b);
      }
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = base + j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
        this.idx.push(c, d, b, c, b, a);
      }
    }
  }

  // a strip of quads across [a0, a1] with a vertex at every cut along its length (axis 'x': cuts
  // are x values; 'z': z values), lifted lift above the ground
  strip(cuts, a0, a1, axis, lift, color) {
    for (let k = 0; k < cuts.length - 1; k++) {
      const [u0, u1] = [cuts[k], cuts[k + 1]];
      if (u1 - u0 < 1e-6) continue;
      if (axis === 'x') this.grid(u0, a0, u1, a1, Infinity, Infinity, lift, color);
      else this.grid(a0, u0, a1, u1, Infinity, Infinity, lift, color);
    }
  }

  // the kerb face along a block edge, from just under the road up to the sidewalk, facing (nx, nz)
  skirt(xa, za, xb, zb, nx, nz, step, color) {
    // order the ends so the quads face outward (left to right as seen from outside)
    if ((xb - xa) * nz - (zb - za) * nx < 0) [xa, za, xb, zb] = [xb, zb, xa, za];
    const n = Math.max(1, Math.round(Math.hypot(xb - xa, zb - za) / step));
    for (let k = 0; k < n; k++) {
      const x0 = xa + ((xb - xa) * k) / n, z0 = za + ((zb - za) * k) / n;
      const x1 = xa + ((xb - xa) * (k + 1)) / n, z1 = za + ((zb - za) * (k + 1)) / n;
      const h0 = heightAt(x0, z0), h1 = heightAt(x1, z1);
      this.quad([x0, h0 - 0.6, z0], [x1, h1 - 0.6, z1], [x1, h1 + CURB, z1], [x0, h0 + CURB, z0], [nx, 0, nz], undefined, color);
    }
  }

  // a view of this builder that colours anything not given a colour of its own with hex (so
  // several kinds of thing can share one vertex-coloured mesh)
  tinted(hex) {
    const v = Object.create(this);
    v.defaultColor = hex == null ? null : new THREE.Color(hex);
    return v;
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

// A builder that files each quad (and each draped grid) into the chunk its middle falls in, so the
// result is one mesh per chunk rather than one for the whole city
export class ChunkedBuilder extends Builder {
  constructor() {
    super();
    this.chunks = new Map();
    this.defaultColor = null;
  }

  at(x, z) {
    const k = chunkKey(x, z);
    let b = this.chunks.get(k);
    if (!b) this.chunks.set(k, (b = new Builder()));
    return b;
  }

  quad(a, b, c, d, n, uvs, color = null) {
    this.at((a[0] + b[0] + c[0] + d[0]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4).quad(a, b, c, d, n, uvs, color || this.defaultColor, this.ao);
  }

  grid(x0, z0, x1, z1, stepX, stepZ, lift, color = null) {
    this.at((x0 + x1) / 2, (z0 + z1) / 2).grid(x0, z0, x1, z1, stepX, stepZ, lift, color || this.defaultColor);
  }

  // one mesh per chunk, all sharing mat, added to group
  meshes(group, mat, { shadow = true, receive = false } = {}) {
    for (const b of this.chunks.values()) {
      if (!b.idx.length) continue;
      const m = new THREE.Mesh(b.geometry(), mat);
      m.castShadow = shadow;
      m.receiveShadow = receive;
      group.add(m);
    }
  }
}

// ---------- the city ----------
export class City {
  constructor(scene, seed = 1) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.solids = []; // { x0, z0, x1, z1, kind, h } boxes the car can't drive through
    this.dynamic = []; // { box, kind } temporary ones (roadblocks), checked as well
    this.grid = new Map(); // cell key -> solids overlapping it
    this.spots = []; // delivery addresses: { x, z, dir: [dx, dz] along the kerb, normal: [nx, nz] toward the building, name, restaurant }
    this.parks = new Set(); // "i,j" of park blocks
    this.alleys = []; // { x0, z0, x1, z1 } alleys cut through blocks (drivable, no traffic)
    this.jumps = []; // { x, z, dx } alley mouths facing a park across the street (stunts.js puts a kicker there)
    const r = mulberry32(seed);
    this.r = r;

    const tex = windowTextures();
    // every wall shares one material: the tint is in the vertex colours, multiplying the windows
    this.wallMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex.map, emissiveMap: tex.emissiveMap, emissive: 0x000000 });
    addLamp(this.wallMat, 0xffffff);
    // the four kinds of mesh each chunk is made of
    const wallB = new ChunkedBuilder(); // building walls (windowed)
    const solidB = new ChunkedBuilder(); // roofs, rooftop clutter, awnings, the landmarks: plain colours that cast shadows
    wallB.ao = solidB.ao = (x, y, z) => groundAO(y - heightAt(x, z));
    const surfB = new ChunkedBuilder(); // pavement, kerbs, roads and grass: they take shadows but don't cast them
    const marks = new ChunkedBuilder(); // the paint on the roads
    this.solidB = solidB;
    const walls = WALL_TINTS.map((c) => wallB.tinted(c));
    const roofs = solidB.tinted(0x6d727a);
    const clutter = solidB.tinted(0x9aa0a8); // rooftop AC units and the like
    this.clutter = clutter;
    const awnings = solidB.tinted(null);
    const ground = surfB.tinted(null);
    const road = surfB.tinted(null);
    const grass = surfB.tinted(null);
    const lm = solidB.tinted(null); // the landmarks, in vertex colours
    const signs = [];
    const trees = [];
    const lamps = [];
    const col = new THREE.Color();

    // the streets, draped over the hills: north-south ones run the full length through the
    // intersections, east-west ones fill the gaps between them. They stop at the edge of town.
    const asphalt = new THREE.Color(0x55585f);
    for (let i = 0; i <= BLOCKS; i++) {
      const s = streetAt(i);
      // north-south: each intersection is one level square, each block of street one grade
      for (let j = 0; j <= BLOCKS; j++) {
        const z = streetAt(j);
        road.grid(s - ROAD_W / 2, z - ROAD_W / 2, s + ROAD_W / 2, z + ROAD_W / 2, ROAD_W, ROAD_W, 0, asphalt);
        // (each block of street is one straight ramp, level across: a single flat piece does it)
        if (j < BLOCKS) road.grid(s - ROAD_W / 2, z + ROAD_W / 2, s + ROAD_W / 2, streetAt(j + 1) - ROAD_W / 2, ROAD_W, Infinity, 0, col.setHex(districtAsphalt(i, j)));
      }
      for (let b = 0; b < BLOCKS; b++) {
        road.grid(streetAt(b) + ROAD_W / 2, s - ROAD_W / 2, streetAt(b + 1) - ROAD_W / 2, s + ROAD_W / 2, Infinity, ROAD_W, 0, col.setHex(districtAsphalt(b, i)));
      }
    }
    const pavement = new THREE.Color(0xc4c2bc);
    // the TV mast goes on whichever ordinary block sits highest
    this.landmarkBlocks = new Map([[CLOCK_BLOCK.join(','), 'clock'], [STADIUM_BLOCK.join(','), 'stadium']]);
    let mast = null, mastH = -Infinity;
    for (let i = 0; i < BLOCKS; i++) {
      for (let j = 0; j < BLOCKS; j++) {
        if (this.landmarkBlocks.has(`${i},${j}`) || j === RAIL_ROW) continue;
        const hh = heightAt(streetAt(i) + BLOCK / 2, streetAt(j) + BLOCK / 2);
        if (hh > mastH) [mast, mastH] = [`${i},${j}`, hh];
      }
    }
    this.landmarkBlocks.set(mast, 'mast');
    this.marksB = marks;
    this.garages = []; // see buildGarage
    this.garageBlocks = this.pickGarages();
    this.landmarks = []; // { kind, x, z } for the minimap
    this.tanks = []; // rooftop water tanks: { x, z, y }
    for (let i = 0; i < BLOCKS; i++) {
      for (let j = 0; j < BLOCKS; j++) {
        const cx = streetAt(i) + BLOCK / 2, cz = streetAt(j) + BLOCK / 2;
        const h = BLOCK / 2 - ROAD_W / 2;
        const x0 = cx - h, x1 = cx + h, z0 = cz - h, z1 = cz + h;
        // a block's top only twists gently (bilinear between its four corners): a 3×3 grid is plenty
        // (on the railway's row, two halves either side of its corridor, each edged with a kerb)
        const ra = j === RAIL_ROW ? railHW(cx) : 0;
        const halves = ra ? [[z0, RAIL_Z - ra], [RAIL_Z + ra, z1]] : [[z0, z1]];
        for (const [za, zb] of halves) {
          ground.grid(x0, za, x1, zb, (x1 - x0) / 3, (zb - za) / (ra ? 2 : 3), CURB, pavement);
          ground.skirt(x1, za, x1, zb, 1, 0, Infinity, pavement);
          ground.skirt(x0, za, x0, zb, -1, 0, Infinity, pavement);
        }
        // (a block's edges run straight between its corners, so one piece per kerb)
        ground.skirt(x0, z1, x1, z1, 0, 1, Infinity, pavement);
        ground.skirt(x0, z0, x1, z0, 0, -1, Infinity, pavement);
        if (ra) {
          ground.skirt(x0, RAIL_Z - ra, x1, RAIL_Z - ra, 0, 1, Infinity, pavement);
          ground.skirt(x0, RAIL_Z + ra, x1, RAIL_Z + ra, 0, -1, Infinity, pavement);
        }
        const lot = h - SIDEWALK;
        // along the highway the buildings stand back from the street, clear of its wide deck
        const under = i >= HIGHWAY_FROM;
        const lz0 = cz - lot + (under && j === HIGHWAY_STREET ? HIGHWAY_SETBACK : 0);
        const lz1 = cz + lot - (under && j === HIGHWAY_STREET - 1 ? HIGHWAY_SETBACK : 0);
        let alley = null, clear = null;
        const landmark = this.landmarkBlocks.get(`${i},${j}`);
        if (landmark) {
          this.buildLandmark(landmark, cx, cz, lot, lm, grass, trees, col);
        } else if (ra) {
          // the railway through the middle, buildings either side backing onto it
          this.buildBlock(cx, cz, cx - lot, lz0, cx + lot, RAIL_Z - ra - 1, { n: false }, false, walls, roofs, awnings, signs, r);
          this.buildBlock(cx, cz, cx - lot, RAIL_Z + ra + 1, cx + lot, lz1, { s: false }, false, walls, roofs, awnings, signs, r);
          alley = 'x';
        } else if (this.garageBlocks.has(`${i},${j}`)) {
          clear = this.buildGarage(i, j, cx, cz, lot, walls, roofs, awnings, signs, r);
        } else if (this.isPark(i, j, r)) {
          this.parks.add(`${i},${j}`);
          grass.grid(cx - lot, cz - lot, cx + lot, cz + lot, (2 * lot) / 3, (2 * lot) / 3, CURB + 0.07, col.setHex(0x6fae55)); // clear of the pavement under it, even on a slope
          // an east-west alley coming out right across the street from it makes a jump (stunts.js
          // puts a kicker at its mouth): keep a lane clear through the park to land in
          const a = this.alleys.find((al) => al.x1 - al.x0 > al.z1 - al.z0 && Math.abs((al.z0 + al.z1) / 2 - cz) < 1 && Math.abs(al.x1 - (cx - BLOCK + h)) < 1);
          if (a) {
            this.jumps.push({ x: a.x1, z: cz, dx: 1 });
            alley = 'x';
          }
          this.plantPark(cx, cz, lot, trees, r, a ? 10 : 0);
        } else if (hash2(i, j, 77) < ALLEY_CHANCE) {
          // an alley straight through the middle, north-south or east-west, with buildings either side
          alley = hash2(i, j, 78) < 0.5 ? 'z' : 'x';
          const a = ALLEY_W / 2;
          const strip = alley === 'z' ? { x0: cx - a, z0: z0, x1: cx + a, z1: z1 } : { x0: x0, z0: cz - a, x1: x1, z1: cz + a };
          this.alleys.push(strip);
          road.grid(strip.x0, strip.z0, strip.x1, strip.z1, alley === 'z' ? ALLEY_W : (strip.x1 - strip.x0) / 3, alley === 'z' ? (strip.z1 - strip.z0) / 3 : ALLEY_W, CURB + 0.07, asphalt);
          if (alley === 'z') {
            this.buildBlock(cx, cz, cx - lot, lz0, cx - a - 1, lz1, { e: false }, false, walls, roofs, awnings, signs, r);
            this.buildBlock(cx, cz, cx + a + 1, lz0, cx + lot, lz1, { w: false }, false, walls, roofs, awnings, signs, r);
          } else {
            this.buildBlock(cx, cz, cx - lot, lz0, cx + lot, cz - a - 1, { n: false }, false, walls, roofs, awnings, signs, r);
            this.buildBlock(cx, cz, cx - lot, cz + a + 1, cx + lot, lz1, { s: false }, false, walls, roofs, awnings, signs, r);
          }
        } else {
          this.buildBlock(cx, cz, cx - lot, lz0, cx + lot, lz1, {}, false, walls, roofs, awnings, signs, r);
        }
        this.streetFurniture(cx, cz, h, trees, lamps, r, alley, clear, ra || ALLEY_W / 2);
      }
    }
    // the edge of town: a sidewalk round the outside of the outer streets, then an unbroken
    // wall of tall buildings, so it's plain there's nowhere further to go
    const edge = HALF + ROAD_W / 2, wall = LIMIT + EDGE_DEPTH;
    const cuts = [];
    for (let i = 0; i <= BLOCKS; i++) cuts.push(streetAt(i) - ROAD_W / 2, streetAt(i) + ROAD_W / 2);
    const xs = [-wall, ...cuts, wall], inner = [-edge, ...cuts.filter((c) => c > -edge && c < edge), edge];
    // north, leaving out the roadway where the middle street carries on (links.js draws it)
    for (let k = 0; k < xs.length - 1; k++) {
      if (Math.abs((xs[k] + xs[k + 1]) / 2 - NORTH_LINK_X) < ROAD_W / 2) continue;
      ground.strip([xs[k], xs[k + 1]], edge, wall, 'x', CURB, pavement);
    }
    // south, leaving out the roadway where the tunnel street carries on (it's the harbor's to draw)
    const tunnelRoad = (c) => Math.abs(c - TUNNEL_X) < ROAD_W / 2;
    for (let k = 0; k < xs.length - 1; k++) {
      if (tunnelRoad((xs[k] + xs[k + 1]) / 2)) continue;
      ground.strip([xs[k], xs[k + 1]], -wall, -edge, 'x', CURB, pavement);
    }
    // east and west, leaving out the railway's corridor (rail.js draws its cutting there), and on
    // the west the roadway where the suburb's streets carry on
    const sideCuts = [...new Set([...inner, RAIL_Z - RAIL_HW, RAIL_Z + RAIL_HW])].sort((a, b) => a - b);
    const railGap = (c) => Math.abs(c - RAIL_Z) < RAIL_HW;
    for (let k = 0; k < sideCuts.length - 1; k++) {
      const mid = (sideCuts[k] + sideCuts[k + 1]) / 2;
      if (railGap(mid)) continue;
      if (Math.abs(mid - EAST_LINK_Z) > ROAD_W / 2) ground.strip([sideCuts[k], sideCuts[k + 1]], edge, wall, 'z', CURB, pavement); // (links.js draws the east link there)
      if (!suburbRoadAt(mid)) ground.strip([sideCuts[k], sideCuts[k + 1]], -wall, -edge, 'z', CURB, pavement);
    }
    ground.skirt(-edge, edge, NORTH_LINK_X - ROAD_W / 2, edge, 0, -1, 6, pavement);
    ground.skirt(NORTH_LINK_X + ROAD_W / 2, edge, edge, edge, 0, -1, 6, pavement);
    ground.skirt(NORTH_LINK_X - ROAD_W / 2, edge, NORTH_LINK_X - ROAD_W / 2, wall, 1, 0, 6, pavement);
    ground.skirt(NORTH_LINK_X + ROAD_W / 2, edge, NORTH_LINK_X + ROAD_W / 2, wall, -1, 0, 6, pavement);
    ground.skirt(-edge, -edge, TUNNEL_X - ROAD_W / 2, -edge, 0, 1, 6, pavement);
    ground.skirt(TUNNEL_X + ROAD_W / 2, -edge, edge, -edge, 0, 1, 6, pavement);
    ground.skirt(edge, -edge, edge, EAST_LINK_Z - ROAD_W / 2, -1, 0, 6, pavement);
    ground.skirt(edge, EAST_LINK_Z + ROAD_W / 2, edge, RAIL_Z - RAIL_HW, -1, 0, 6, pavement);
    ground.skirt(edge, EAST_LINK_Z - ROAD_W / 2, wall, EAST_LINK_Z - ROAD_W / 2, 0, 1, 6, pavement);
    ground.skirt(edge, EAST_LINK_Z + ROAD_W / 2, wall, EAST_LINK_Z + ROAD_W / 2, 0, -1, 6, pavement);
    ground.skirt(edge, RAIL_Z + RAIL_HW, edge, edge, -1, 0, 6, pavement);
    {
      // the west kerb, broken where the suburb's streets and the railway go through, and the kerbs
      // along each street's gap
      let z0 = -edge;
      const gaps = [...SUBURB_STREETS.map((j) => [streetAt(j) - ROAD_W / 2, streetAt(j) + ROAD_W / 2, true]), [RAIL_Z - RAIL_HW, RAIL_Z + RAIL_HW, false]].sort((a, b) => a[0] - b[0]);
      for (const [g0, g1, street] of gaps) {
        ground.skirt(-edge, z0, -edge, g0, 1, 0, 6, pavement);
        if (street) {
          ground.skirt(-wall, g0, -edge, g0, 0, 1, 6, pavement);
          ground.skirt(-wall, g1, -edge, g1, 0, -1, 6, pavement);
        }
        z0 = g1;
      }
      ground.skirt(-edge, z0, -edge, edge, 1, 0, 6, pavement);
    }
    this.buildEdge(walls, roofs, r);
    this.paintStreets(marks);
    this.buildManholes();

    const add = (b, mat, { shadow = true, receive = false } = {}) => {
      const m = new THREE.Mesh(b.geometry(), mat);
      m.castShadow = shadow;
      m.receiveShadow = receive;
      this.group.add(m);
      return m;
    };
    wallB.meshes(this.group, this.wallMat);
    solidB.meshes(this.group, new THREE.MeshLambertMaterial({ vertexColors: true }));
    // (with grain and patches laid over them: look.js)
    surfB.meshes(this.group, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.34), { shadow: false, receive: true });
    const markMat = worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0.6); // (worn paint)
    marks.meshes(this.group, markMat, { shadow: false, receive: true });
    this.buildSigns(signs);
    this.buildTrees(trees);
    this.buildLamps(lamps);
    // contact shadows under the trees and lamps
    this.blobs = new Blobs(this.group, trees.length + lamps.length, 0.36);
    for (const t of trees) this.blobs.add(t.x, heightAt(t.x, t.z) + CURB, t.z, 3.6 * t.s, 3.6 * t.s, 0, normalAt(t.x, t.z, new THREE.Vector3()));
    for (const l of lamps) this.blobs.add(l.x, heightAt(l.x, l.z) + CURB, l.z, 1.0, 1.0, 0, normalAt(l.x, l.z, new THREE.Vector3()));
    this.blobs.end();
    this.buildTanks();
    this.buildLandmarkExtras();
  }

  // An unbroken row of tall buildings round the outside of the drivable city, shoulder to
  // shoulder with no gaps, so the edge reads as a wall rather than more road
  buildEdge(walls, roofs, r) {
    const out = LIMIT + EDGE_DEPTH;
    // each side as [along-axis range], and how to turn (t, depth) into a box
    const sides = [
      [-out, out, (t0, t1, d) => [t0, LIMIT, t1, LIMIT + d]], // north (+z)
      [-out, out, (t0, t1, d) => [t0, -LIMIT - d, t1, -LIMIT]], // south
      [-LIMIT, LIMIT, (t0, t1, d) => [LIMIT, t0, LIMIT + d, t1]], // east (+x)
      [-LIMIT, LIMIT, (t0, t1, d) => [-LIMIT - d, t0, -LIMIT, t1]], // west
    ];
    for (const [a, b, rect] of sides) {
      const north = rect === sides[0][2], south = rect === sides[1][2], east = rect === sides[2][2], west = rect === sides[3][2];
      const westGap = (t) => SUBURB_STREETS.map(streetAt).find((zs) => t >= zs - SUBURB_GAP && t < zs + SUBURB_GAP);
      const westNext = (t, w) => SUBURB_STREETS.map(streetAt).find((zs) => t < zs - SUBURB_GAP && t + w > zs - SUBURB_GAP);
      for (let t = a; t < b;) {
        // on the south side, a gap where the tunnel goes through, with a building bridging over it
        if (south && t >= TUNNEL_X - PORTAL_HW && t < TUNNEL_X + PORTAL_HW) {
          const hc = heightAt(TUNNEL_X, -HALF), yb = hc + TUNNEL_H, top = hc + Math.round(40 / WIN_V) * WIN_V + 0.6;
          const [x0, z0, x1, z1] = rect(TUNNEL_X - PORTAL_HW, TUNNEL_X + PORTAL_HW, EDGE_DEPTH);
          walls[0].box(x0, yb, z0, x1, top, z1, { wallUV: true, top: false });
          roofs.flat(x0, z0, x1, z1, top);
          this.portal = { x: TUNNEL_X, z: -LIMIT, y: yb, hc };
          t = TUNNEL_X + PORTAL_HW;
          continue;
        }
        // east and west, a gap for the metro's tunnel mouth (rail.js), with a building over it
        // (its underside the top of the mouth: 5.8 m over the rails, which are 0.1 m up)
        if ((east || west) && t >= RAIL_Z - RAIL_HW && t < RAIL_Z + RAIL_HW) {
          const hc = heightAt(east ? LIMIT : -LIMIT, RAIL_Z), yb = hc + 5.9, top = hc + Math.round(34 / WIN_V) * WIN_V + 0.6;
          const [x0, z0, x1, z1] = rect(RAIL_Z - RAIL_HW, RAIL_Z + RAIL_HW, EDGE_DEPTH);
          walls[1].box(x0, yb, z0, x1, top, z1, { wallUV: true, top: false });
          roofs.flat(x0, z0, x1, z1, top);
          roofs.under(x0, z0, x1, z1, yb);
          t = RAIL_Z + RAIL_HW;
          continue;
        }
        // on the east side, an open gap the highway passes through
        // on the west side, a gap for each of the suburb's streets
        if (west && westGap(t) !== undefined) {
          t = westGap(t) + SUBURB_GAP;
          continue;
        }
        if (east && t >= HIGHWAY_Z - HIGHWAY_GAP && t < HIGHWAY_Z + HIGHWAY_GAP) {
          t = HIGHWAY_Z + HIGHWAY_GAP;
          continue;
        }
        // on the north side, one for the north link
        if (north && t >= NORTH_LINK_X - NORTH_LINK_GAP && t < NORTH_LINK_X + NORTH_LINK_GAP) {
          t = NORTH_LINK_X + NORTH_LINK_GAP;
          continue;
        }
        // and one for the east link
        if (east && t >= EAST_LINK_Z - EAST_LINK_GAP && t < EAST_LINK_Z + EAST_LINK_GAP) {
          t = EAST_LINK_Z + EAST_LINK_GAP;
          continue;
        }
        let w = Math.min(b - t, 12 + r() * 16);
        if (south && t < TUNNEL_X - PORTAL_HW && t + w > TUNNEL_X - PORTAL_HW) w = TUNNEL_X - PORTAL_HW - t;
        if (north && t < NORTH_LINK_X - NORTH_LINK_GAP && t + w > NORTH_LINK_X - NORTH_LINK_GAP) w = NORTH_LINK_X - NORTH_LINK_GAP - t;
        if (east && t < HIGHWAY_Z - HIGHWAY_GAP && t + w > HIGHWAY_Z - HIGHWAY_GAP) w = HIGHWAY_Z - HIGHWAY_GAP - t;
        if (east && t < EAST_LINK_Z - EAST_LINK_GAP && t + w > EAST_LINK_Z - EAST_LINK_GAP) w = EAST_LINK_Z - EAST_LINK_GAP - t;
        if ((east || west) && t < RAIL_Z - RAIL_HW && t + w > RAIL_Z - RAIL_HW) w = RAIL_Z - RAIL_HW - t;
        if (west && westNext(t, w) !== undefined) w = westNext(t, w) - SUBURB_GAP - t;
        const [x0, z0, x1, z1] = rect(t, t + w, EDGE_DEPTH * (0.75 + r() * 0.25));
        const corners = [heightAt(x0, z0), heightAt(x1, z0), heightAt(x0, z1), heightAt(x1, z1)];
        const height = Math.round((26 + r() * 40) / WIN_V) * WIN_V + 0.6;
        const base = Math.min(...corners) - 0.8, top = Math.max(...corners) + CURB + height;
        walls[Math.floor(r() * walls.length)].box(x0, base, z0, x1, top, z1, { wallUV: true, top: false });
        roofs.flat(x0, z0, x1, z1, top);
        roofs.box(x0, top, z0, x1, top + 0.6, z1); // (shoulder to shoulder, so no overhang into the next one)
        this.addSolid(x0, z0, x1, z1, 'building', height);
        t += w;
      }
    }
  }

  // ---------- landmarks ----------
  buildLandmark(kind, cx, cz, lot, lm, grass, trees, col) {
    const g = (x, z) => heightAt(x, z) + CURB;
    const low = Math.min(g(cx - lot, cz - lot), g(cx + lot, cz - lot), g(cx - lot, cz + lot), g(cx + lot, cz + lot)) - 1;
    const C = (hex) => col.setHex(hex).clone();
    if (kind === 'clock') {
      // a plaza with a brick clock tower in the middle and a tree at each corner
      const y = g(cx, cz);
      lm.box(cx - 5, low, cz - 5, cx + 5, y + 6, cz + 5, { color: C(0xb8a88a) }); // stone base
      lm.box(cx - 3.5, y + 6, cz - 3.5, cx + 3.5, y + 36, cz + 3.5, { color: C(0xa0522d) }); // brick shaft
      lm.box(cx - 4.2, y + 36, cz - 4.2, cx + 4.2, y + 44, cz + 4.2, { color: C(0xe8e0cc) }); // clock stage
      // a copper pyramid roof
      const t = y + 44, k = 4.6, peak = [cx, t + 10, cz], copper = C(0x4f8f7a);
      for (const [a, b, n] of [[[cx - k, t, cz + k], [cx + k, t, cz + k], [0, 0.4, 1]], [[cx + k, t, cz + k], [cx + k, t, cz - k], [1, 0.4, 0]],
        [[cx + k, t, cz - k], [cx - k, t, cz - k], [0, 0.4, -1]], [[cx - k, t, cz - k], [cx - k, t, cz + k], [-1, 0.4, 0]]]) {
        lm.quad(a, b, peak, peak, n, undefined, copper);
      }
      lm.box(cx - k, t, cz - k, cx + k, t + 0.05, cz + k, { color: copper }); // the eaves, sitting on (not in) the clock stage
      this.clockFaces = { x: cx, z: cz, y: y + 40, half: 4.2 };
      this.addSolid(cx - 5, cz - 5, cx + 5, cz + 5, 'building', 50);
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const tx = cx + dx * (lot - 4), tz = cz + dz * (lot - 4);
        trees.push({ x: tx, z: tz, s: 1.3 });
        this.addSolid(tx - 0.35, tz - 0.35, tx + 0.35, tz + 0.35, 'tree', 3);
      }
    } else if (kind === 'stadium') {
      // a round stadium filling the block; the walls are built as extras (cylinders). It's solid as
      // a ring of short wall pieces round the outside (a square box would leave invisible corners
      // sticking out past the curve), plus a square well inside it so nothing sees through it
      const R = lot - 1;
      this.stadium = { x: cx, z: cz, low, r: R, h: 18 };
      const N = 32, out = R + 0.3, thick = 1.5, half = out * Math.tan(Math.PI / N) + 0.05;
      for (let k = 0; k < N; k++) {
        const a = ((k + 0.5) / N) * Math.PI * 2, rr = out - thick;
        this.addSolidRotated(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr, thick, half, -a, 'building', 18);
      }
      const inner = R * 0.7;
      this.addSolid(cx - inner, cz - inner, cx + inner, cz + inner, 'building', 18);
      // the floodlight towers round it (built with the extras) are solid too
      for (let k = 0; k < 4; k++) {
        const a = Math.PI / 4 + (k * Math.PI) / 2, px = cx + Math.cos(a) * (R + 2.5), pz = cz + Math.sin(a) * (R + 2.5);
        this.addSolid(px - 0.35, pz - 0.35, px + 0.35, pz + 0.35, 'lamp', 32);
      }
    } else if (kind === 'mast') {
      // a hilltop park with a red-and-white TV mast and its equipment hut
      grass.grid(cx - lot, cz - lot, cx + lot, cz + lot, (2 * lot) / 3, (2 * lot) / 3, CURB + 0.07, col.setHex(0x6fae55));
      const y = g(cx, cz);
      lm.box(cx + 4, low, cz - 3, cx + 10, y + 3.5, cz + 3, { color: C(0xb9bec6) }); // hut
      const sections = 10, sh = 7;
      for (let k = 0; k < sections; k++) {
        const w0 = 1.6 - (k / sections) * 1.1;
        lm.box(cx - w0, k ? y + k * sh : low, cz - w0, cx + w0, y + (k + 1) * sh, cz + w0, { color: C(k % 2 ? 0xf2f2ee : 0xd8332a) });
      }
      this.mastTop = { x: cx, z: cz, y: y + sections * sh };
      this.addSolid(cx - 1.6, cz - 1.6, cx + 1.6, cz + 1.6, 'building', 70);
      this.addSolid(cx + 4, cz - 3, cx + 10, cz + 3, 'building', 4);
    }
    this.landmarks.push({ kind, x: cx, z: cz });
  }

  // the parts of the landmarks that aren't boxes: the clock faces, the stadium bowl and its
  // floodlights, the mast's beacon
  buildLandmarkExtras() {
    if (this.clockFaces) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const x = c.getContext('2d');
      x.fillStyle = '#f7f3e6';
      x.beginPath();
      x.arc(64, 64, 60, 0, Math.PI * 2);
      x.fill();
      x.lineWidth = 6;
      x.strokeStyle = '#2b2622';
      x.stroke();
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        x.lineWidth = k % 3 ? 3 : 6;
        x.beginPath();
        x.moveTo(64 + Math.sin(a) * 44, 64 - Math.cos(a) * 44);
        x.lineTo(64 + Math.sin(a) * 54, 64 - Math.cos(a) * 54);
        x.stroke();
      }
      x.lineCap = 'round';
      for (const [a, len, w] of [[(10 / 12) * Math.PI * 2, 28, 7], [(2 / 12) * Math.PI * 2, 42, 5]]) {
        x.lineWidth = w;
        x.beginPath();
        x.moveTo(64, 64);
        x.lineTo(64 + Math.sin(a) * len, 64 - Math.cos(a) * len);
        x.stroke();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, emissive: 0x000000, emissiveMap: tex });
      addLamp(mat, 0xfff2cc); // the faces glow after dark
      const f = this.clockFaces, b = new Builder(), s = 3.2;
      // four faces, each 6 cm proud of the clock stage
      for (const [nx, nz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        const px = f.x + nx * (f.half + 0.06), pz = f.z + nz * (f.half + 0.06), rx = nz, rz = -nx;
        b.quad([px - rx * s, f.y - s, pz - rz * s], [px + rx * s, f.y - s, pz + rz * s], [px + rx * s, f.y + s, pz + rz * s], [px - rx * s, f.y + s, pz - rz * s], [nx, 0, nz]);
      }
      this.group.add(new THREE.Mesh(b.geometry(), mat));
    }
    if (this.stadium) {
      const S = this.stadium;
      const wall = new THREE.CylinderGeometry(S.r, S.r + 0.6, S.h, 36, 1, true).translate(S.x, S.low + S.h / 2, S.z);
      const band = new THREE.CylinderGeometry(S.r + 0.12, S.r + 0.14, 2.2, 36, 1, true).translate(S.x, S.low + S.h - 3, S.z); // 12 cm proud of the wall
      const rim = new THREE.CylinderGeometry(S.r + 0.3, S.r + 0.3, 0.6, 36, 1, true).translate(S.x, S.low + S.h + 0.3, S.z);
      const bowl = new THREE.CylinderGeometry(S.r, S.r * 0.62, 10, 36, 1, true).translate(S.x, S.low + S.h - 5, S.z);
      const field = new THREE.CircleGeometry(S.r * 0.62, 36).rotateX(-Math.PI / 2).translate(S.x, S.low + S.h - 9.9, S.z);
      const parts = [
        [wall, 0xd9dde4, THREE.FrontSide], [band, 0x2f6fbf, THREE.FrontSide], [rim, 0xb8bec6, THREE.DoubleSide],
        [bowl, 0x8f949e, THREE.BackSide], [field, 0x5fae4a, THREE.FrontSide],
      ];
      for (const [geo, color, side] of parts) {
        const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, side }));
        m.castShadow = geo === wall;
        this.group.add(m);
      }
      // four floodlight towers round the rim
      const lightMat = new THREE.MeshLambertMaterial({ color: 0xfff6d8, emissive: 0x222018 });
      addLamp(lightMat, 0xfff0c0);
      for (let k = 0; k < 4; k++) {
        const a = Math.PI / 4 + (k * Math.PI) / 2, px = S.x + Math.cos(a) * (S.r + 2.5), pz = S.z + Math.sin(a) * (S.r + 2.5);
        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.6, 32, 0.6).translate(px, S.low + 16, pz), new THREE.MeshLambertMaterial({ color: 0x8f949e }));
        const head = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.6, 0.6).translate(0, 0, 0), lightMat);
        head.position.set(px, S.low + 32.5, pz);
        head.lookAt(S.x, S.low + 20, S.z);
        pole.castShadow = true;
        this.group.add(pole, head);
      }
    }
    if (this.mastTop) {
      // the beacon on top blinks red, night and day
      this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2a1e }));
      this.beacon.position.set(this.mastTop.x, this.mastTop.y + 0.9, this.mastTop.z);
      this.group.add(this.beacon);
    }
  }

  buildTanks() {
    if (!this.tanks.length) return;
    const n = this.tanks.length;
    const parts = [
      [new THREE.BoxGeometry(2.0, 1.3, 2.0).translate(0, 0.65, 0), 0x3b3f46], // the stand
      [new THREE.CylinderGeometry(1.2, 1.2, 2.4, 12).translate(0, 1.3 + 1.2, 0), 0x8a6a4a], // the tank
      [new THREE.ConeGeometry(1.35, 0.9, 12).translate(0, 1.3 + 2.4 + 0.45, 0), 0x6d727a], // its lid
    ];
    const m = new THREE.Matrix4();
    for (const [geo, color] of parts) {
      const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true }), n);
      this.tanks.forEach((t, k) => im.setMatrixAt(k, m.makeTranslation(t.x, t.y, t.z)));
      im.castShadow = true;
      this.group.add(im);
    }
  }

  // blink the mast's beacon (clock: seconds)
  update(clock) {
    if (this.beacon) this.beacon.visible = clock % 1.6 < 0.5;
  }

  isPark(i, j, r) {
    // a few parks, never two side by side, and none in the very middle (that's downtown)
    if (Math.abs(i - (BLOCKS - 1) / 2) < 1 && Math.abs(j - (BLOCKS - 1) / 2) < 1) return false;
    for (const [di, dj] of [[-1, 0], [0, -1], [-1, -1], [1, -1]]) if (this.parks.has(`${i + di},${j + dj}`)) return false;
    return r() < 0.14;
  }

  addSolid(x0, z0, x1, z1, kind, h = 30) {
    const s = { x0, z0, x1, z1, kind, h, box: { x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: (x1 - x0) / 2, hl: (z1 - z0) / 2, rot: 0 } };
    // the small things (trees, lamps, barriers) only reach their own height, so a car flying off a
    // garage roof sails over them; buildings stand all the way up
    if (SHORT_SOLIDS.has(kind)) {
      s.y0 = -1e9;
      s.y1 = this.groundAt(s.box.x, s.box.z) + h;
    }
    this.solids.push(s);
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = `${cx},${cz}`;
        if (!this.grid.has(k)) this.grid.set(k, []);
        this.grid.get(k).push(s);
      }
    }
    return s;
  }

  // a box turned to yaw rot (forward along (sin rot, cos rot)): hw across, hl along. It's filed (and
  // seen by insideBuilding) as its bounding square; collisions use the turned box itself.
  addSolidRotated(x, z, hw, hl, rot, kind, h = 30) {
    const c = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
    const ex = hw * c + hl * sn, ez = hw * sn + hl * c;
    const s = this.addSolid(x - ex, z - ez, x + ex, z + ez, kind, h);
    Object.assign(s.box, { hw, hl, rot });
    return s;
  }

  // solids within reach of (x, z), deduplicated into out
  solidsNear(x, z, reach, out) {
    out.length = 0;
    for (let cx = Math.floor((x - reach) / CELL); cx <= Math.floor((x + reach) / CELL); cx++) {
      for (let cz = Math.floor((z - reach) / CELL); cz <= Math.floor((z + reach) / CELL); cz++) {
        const list = this.grid.get(`${cx},${cz}`);
        if (!list) continue;
        for (const s of list) if (!out.includes(s)) out.push(s);
      }
    }
    // and anything temporary (the police's roadblocks) that's close
    for (const s of this.dynamic) if (Math.abs(s.box.x - x) < reach + 4 && Math.abs(s.box.z - z) < reach + 4) out.push(s);
    return out;
  }

  // can you see from (ax, az) to (bx, bz) without a building in the way?
  // (by: the height at (bx, bz), when that's up on a roof: no building lower than that is in the
  // way, the one under you included. Up on the school roof, the cops below can still see you)
  lineOfSight(ax, az, bx, bz, by = null) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 4), y = by === null ? null : by + 1;
    for (let k = 1; k < n; k++) {
      const t = k / n;
      if (this.insideBuilding(ax + (bx - ax) * t, az + (bz - az) * t, 0, y)) return false;
    }
    return true;
  }

  // is (x, z) inside a building (for keeping the camera out of walls)?
  // (y: at this height; a building with a roof you can land on, its solid capped at y1, is only
  // in the way below that)
  insideBuilding(x, z, pad = 0.5, y = null) {
    const list = this.grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (!list) return false;
    for (const s of list) {
      if (s.kind !== 'building' || (y !== null && s.y1 !== undefined && y > s.y1 + 0.5)) continue;
      if (x > s.x0 - pad && x < s.x1 + pad && z > s.z0 - pad && z < s.z1 + pad) return true;
    }
    return false;
  }

  // the surface height: the hills on the roads, a kerb above them everywhere else
  groundAt(x, z) {
    const a = this.areaAt(x, z);
    if (a) return a.height(x, z);
    return heightAt(x, z) + (this.onRoad(x, z) ? 0 : CURB);
  }

  // Places outside the city grid that have ground of their own (the tunnel, the harbor): each
  // { x0, z0, x1, z1, height(x, z), ceiling?(x, z) }. The first that holds (x, z) wins.
  // a: { x0, x1, z0, z1, height(x, z), and optionally contains(x, z) for a shape inside that box }
  // (first: ahead of the ones already there, to take over part of one: the metro's tracks)
  addArea(a, first = false) {
    const list = this.areas || (this.areas = []);
    if (first) list.unshift(a);
    else list.push(a);
  }

  areaAt(x, z) {
    if (!this.areas) return null;
    for (const a of this.areas) if (x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1 && (!a.contains || a.contains(x, z))) return a;
    return null;
  }

  // the ground's up vector, in an area or on the hills (kerbs left out, as on the hills)
  groundNormal(x, z, out) {
    const a = this.areaAt(x, z);
    if (!a) return normalAt(x, z, out);
    const e = 0.5, h = (u, v) => (a.slope ? a.slope(u, v) : a.height(u, v));
    // (steeper than anything you can drive up is a step at the edge of something, not a slope: taken
    // as one, it'd fling the car into the sky)
    const grade = (d) => (Math.abs(d) > CLIFF * 2 * e ? 0 : d / (2 * e));
    return out.set(-grade(h(x + e, z) - h(x - e, z)), 1, -grade(h(x, z + e) - h(x, z - e))).normalize();
  }

  // The surface a car at height y stands on at (x, z): the ground, or in a garage the highest deck
  // or ramp that isn't more than a step above it. With out (a Vector3), also its up vector.
  surfaceAt(x, z, y, out = null) {
    let h = this.groundAt(x, z), best = null, bestG = null;
    const near = this.deckGrid?.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (near) {
      for (const d of near) {
        const dx = x - d.cx, dz = z - d.cz, u = dx * d.ux + dz * d.uz, v = dx * d.vx + dz * d.vz;
        if (u < d.u0 || u > d.u1 || v < d.v0 || v > d.v1) continue;
        if (d.round && dx * dx + dz * dz > d.round * d.round) continue; // (a round one)
        const hs = d.h0 + ((d.h1 - d.h0) * (u - d.u0)) / (d.u1 - d.u0);
        // (a deck can reach further: a pitched roof lifts you onto it from anywhere inside it)
        if (hs <= y + (d.reach ?? STEP_UP) && hs > h) [h, best, bestG] = [hs, d, d];
      }
    }
    for (const g of this.garages) {
      if (x < g.x0 || x > g.x1 || z < g.z0 || z > g.z1) continue;
      const dx = x - g.cx, dz = z - g.cz, u = dx * g.ux + dz * g.uz, v = dx * g.vx + dz * g.vz;
      for (const sf of g.surfaces) {
        if (u < sf.u0 || u > sf.u1 || v < sf.v0 || v > sf.v1) continue;
        const hs = sf.h0 + ((sf.h1 - sf.h0) * (u - sf.u0)) / (sf.u1 - sf.u0);
        if (hs <= y + STEP_UP && hs > h) [h, best, bestG] = [hs, sf, g];
      }
    }
    if (out) {
      if (best) {
        const k = (best.h1 - best.h0) / (best.u1 - best.u0); // the climb per metre along u
        out.set(-k * bestG.ux, 1, -k * bestG.uz).normalize();
      } else this.groundNormal(x, z, out);
    }
    return h;
  }

  // the underside of the nearest deck above height y at (x, z) (Infinity in the open), for keeping
  // the camera under the ceiling in a garage
  ceilingAt(x, z, y) {
    let c = Infinity;
    const near = this.deckGrid?.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (near) {
      for (const d of near) {
        const dx = x - d.cx, dz = z - d.cz, u = dx * d.ux + dz * d.uz, v = dx * d.vx + dz * d.vz;
        if (u < d.u0 || u > d.u1 || v < d.v0 || v > d.v1) continue;
        const under = d.h0 + ((d.h1 - d.h0) * (u - d.u0)) / (d.u1 - d.u0) - d.thick;
        if (under > y + 0.5 && under < c) c = under;
      }
    }
    const a = this.areaAt(x, z);
    if (a?.ceiling) {
      const ac = a.ceiling(x, z);
      if (ac > y + 0.5) c = ac;
    }
    for (const g of this.garages) {
      if (x < g.x0 || x > g.x1 || z < g.z0 || z > g.z1) continue;
      const dx = x - g.cx, dz = z - g.cz, u = dx * g.ux + dz * g.uz, v = dx * g.vx + dz * g.vz;
      for (const sf of g.surfaces) {
        if (u < sf.u0 || u > sf.u1 || v < sf.v0 || v > sf.v1) continue;
        const under = sf.h0 + ((sf.h1 - sf.h0) * (u - sf.u0)) / (sf.u1 - sf.u0) - G_SLAB;
        if (under > y + 0.5 && under < c) c = under;
      }
    }
    return c;
  }

  // A drivable deck anywhere (the highway's): { cx, cz, ux, uz (along), vx, vz (across), u0, u1,
  // v0, v1, h0, h1 (the height at u0 and u1), thick (to its underside), round? (only within that
  // of (cx, cz): a round one) }. Filed by cell for lookups.
  addDeck(d) {
    const xs = [], zs = [];
    for (const u of [d.u0, d.u1]) for (const v of [d.v0, d.v1]) {
      xs.push(d.cx + u * d.ux + v * d.vx);
      zs.push(d.cz + u * d.uz + v * d.vz);
    }
    this.deckGrid = this.deckGrid || new Map();
    for (let cx = Math.floor(Math.min(...xs) / CELL); cx <= Math.floor(Math.max(...xs) / CELL); cx++) {
      for (let cz = Math.floor(Math.min(...zs) / CELL); cz <= Math.floor(Math.max(...zs) / CELL); cz++) {
        const k = `${cx},${cz}`;
        if (!this.deckGrid.has(k)) this.deckGrid.set(k, []);
        this.deckGrid.get(k).push(d);
      }
    }
  }

  // ---------- things that get knocked over (lamps, traffic lights) ----------
  // solid: its collision box; parts: [{ im, k }] the instances that draw it; (x, y, z): its foot
  addKnock(solid, parts, x, y, z) {
    const base = parts.map(({ im, k }) => {
      const m = new THREE.Matrix4();
      im.getMatrixAt(k, m);
      return m;
    });
    const kn = { solid, parts, base, pivot: new THREE.Vector3(x, y, z), dir: new THREE.Vector3(), t: -1 };
    solid.knock = kn;
    (this.knocks || (this.knocks = [])).push(kn);
  }

  // hit hard enough: it stops being solid and topples over the way (dx, dz) it was hit
  knockDown(solid, dx, dz) {
    const kn = solid.knock;
    if (!kn || solid.down) return;
    solid.down = true;
    const l = Math.hypot(dx, dz) || 1;
    kn.dir.set(dx / l, 0, dz / l);
    kn.t = 0;
    (this.falling || (this.falling = [])).push(kn);
  }

  // topple the falling ones: speeding up as they go, a little bounce at the bottom
  updateKnocks(dt) {
    if (!this.falling?.length) return;
    for (let n = this.falling.length - 1; n >= 0; n--) {
      const kn = this.falling[n];
      kn.t += dt;
      const f = Math.min(1, (kn.t / 0.75) ** 2);
      const over = Math.PI / 2 - 0.06; // (lying almost flat, propped on its head)
      const bounce = kn.t > 0.75 ? Math.sin((kn.t - 0.75) * 14) * 0.12 * Math.exp(-(kn.t - 0.75) * 6) : 0;
      const a = f * over - Math.abs(bounce);
      KN_V.set(0, Math.cos(a), 0).addScaledVector(kn.dir, Math.sin(a));
      KN_Q.setFromUnitVectors(KN_UP, KN_V);
      KN_M.makeTranslation(kn.pivot.x, kn.pivot.y, kn.pivot.z).multiply(KN_R.makeRotationFromQuaternion(KN_Q)).multiply(KN_T.makeTranslation(-kn.pivot.x, -kn.pivot.y, -kn.pivot.z));
      kn.parts.forEach(({ im, k }, i) => {
        im.setMatrixAt(k, KN_W.multiplyMatrices(KN_M, kn.base[i]));
        im.instanceMatrix.needsUpdate = true;
      });
      if (kn.t > 1.4) this.falling.splice(n, 1);
    }
  }

  // stand everything back up (a new run)
  resetKnocks() {
    this.falling = [];
    for (const kn of this.knocks || []) {
      if (!kn.solid.down) continue;
      kn.solid.down = false;
      kn.parts.forEach(({ im, k }, i) => {
        im.setMatrixAt(k, kn.base[i]);
        im.instanceMatrix.needsUpdate = true;
      });
    }
  }

  // the garage (x, z) is in, if any
  garageAt(x, z) {
    return this.garages.find((g) => x >= g.x0 && x <= g.x1 && z >= g.z0 && z <= g.z1) || null;
  }

  // Which blocks get a garage, and on which side: wherever its footprint is fairly level (so the
  // ground floor's ramp isn't too steep), not a landmark, an alley or where you start, and never
  // two side by side. Picked by hash, so the same ones every time. Returns "i,j" → side (0-3).
  pickGarages() {
    const cands = [];
    const lot = BLOCK / 2 - ROAD_W / 2 - SIDEWALK;
    for (let i = 0; i < BLOCKS; i++) {
      for (let j = 0; j < BLOCKS; j++) {
        if (this.landmarkBlocks.has(`${i},${j}`) || hash2(i, j, 77) < ALLEY_CHANCE || j === RAIL_ROW) continue;
        if (i >= 3 && i <= 4 && j >= 2 && j <= 3) continue;
        const cx = streetAt(i) + BLOCK / 2, cz = streetAt(j) + BLOCK / 2;
        let best = null;
        GARAGE_SIDES.forEach(([nx, nz], side) => {
          const vx = -nx, vz = -nz, ux = -vz, uz = vx, gx = cx + nx * (lot - G_VH), gz = cz + nz * (lot - G_VH);
          let lo = Infinity, hi = -Infinity;
          for (let u = -G_UH; u <= G_UH; u += 4.5) for (let v = -G_VH; v <= G_VH; v += 5) {
            const hh = heightAt(gx + u * ux + v * vx, gz + u * uz + v * vz);
            lo = Math.min(lo, hh);
            hi = Math.max(hi, hh);
          }
          if (!best || hi - lo < best.range) best = { side, range: hi - lo };
        });
        if (best.range <= G_LEVEL_GROUND) cands.push({ i, j, side: best.side, score: hash2(i, j, 95) });
      }
    }
    cands.sort((a, b) => a.score - b.score);
    const picked = [];
    for (const c of cands) {
      if (picked.length >= GARAGES) break;
      if (picked.some((p) => Math.max(Math.abs(p.i - c.i), Math.abs(p.j - c.j)) < 2)) continue;
      picked.push(c);
    }
    return new Map(picked.map((p) => [`${p.i},${p.j}`, p.side]));
  }

  // A parking garage across the street half of the block at (cx, cz), with buildings behind it.
  // Returns the stretch of sidewalk in front of its way in, to keep clear of trees and lamps.
  buildGarage(i, j, cx, cz, lot, walls, roofs, awnings, signs, r) {
    const [nx, nz, sideKey] = GARAGE_SIDES[this.garageBlocks.get(`${i},${j}`)]; // the street it faces
    const vx = -nx, vz = -nz; // v: in from the street
    const gcx = cx + nx * (lot - G_VH), gcz = cz + nz * (lot - G_VH);
    // u: along the street, whichever way puts the foot of the first ramp (at u = -G_RU, at the
    // back) on the higher ground, so that ramp is as gentle as it can be
    const foot = (sgn) => heightAt(gcx - G_RU * sgn * -vz + (G_VH - G_STRIP / 2) * vx, gcz - G_RU * sgn * vx + (G_VH - G_STRIP / 2) * vz);
    const sgn = foot(1) >= foot(-1) ? 1 : -1;
    const ux = -vz * sgn, uz = vx * sgn;
    const W = (u, v) => [gcx + u * ux + v * vx, gcz + u * uz + v * vz];
    const rect = (u0, u1, v0, v1) => {
      const [ax, az] = W(u0, v0), [bx, bz] = W(u1, v1);
      return [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)];
    };
    const [fx0, fz0, fx1, fz1] = rect(-G_UH, G_UH, -G_VH, G_VH);
    const g = { cx: gcx, cz: gcz, ux, uz, vx, vz, x0: fx0, z0: fz0, x1: fx1, z1: fz1, nx, nz, surfaces: [], levels: [] };
    this.garages.push(g);
    const gAt = (u, v) => this.groundAt(...W(u, v));
    let gMin = Infinity, gMax = -Infinity;
    for (let u = -G_UH; u <= G_UH; u += 4.5) for (let v = -G_VH; v <= G_VH; v += 5) {
      const hh = gAt(u, v);
      gMin = Math.min(gMin, hh);
      gMax = Math.max(gMax, hh);
    }
    const L = [null];
    for (let k = 1; k <= G_LEVELS; k++) L.push(gMax + G_FIRST + (k - 1) * G_STOREY);
    g.levels = L;
    g.ground = [gMin, gMax];
    const IN = G_VH - G_STRIP;
    // strip p (0 the back, 1 the street side) and which ramps climb in it
    const stripV = (p) => (p === 0 ? [IN, G_VH] : [-G_VH, -IN]);
    const rampIn = (p, k) => k >= 0 && k < G_LEVELS && k % 2 === p;

    const C = (hex) => new THREE.Color(hex);
    const SLAB = C(0xb4b7bb), RAMP = C(0xa9adb3), WALL = C(0xcfd2d6), COL = C(0x9da2a9), LINE = C(0xf2f2ee), CEIL = C(0x7d828a), HAZARD = C(0xf2c230);
    const B = this.solidB;
    const box = (u0, u1, v0, v1, y0, y1, color, bottom = null) => {
      const [x0, z0, x1, z1] = rect(u0, u1, v0, v1);
      B.box(x0, y0, z0, x1, y1, z1, { color });
      if (bottom) B.under(x0, z0, x1, z1, y0, bottom);
    };
    // a wall (solid only between y0 and y1). Drawn a hair bigger than it is (grow, and lift on top),
    // by a different hair for each kind of wall, so no two faces ever share a plane and flicker
    // (the decks' edges sit exactly on the walls' lines)
    const solid = (u0, u1, v0, v1, y0, y1, { show = WALL, grow = 0.02, lift = 0 } = {}) => {
      const [x0, z0, x1, z1] = rect(u0, u1, v0, v1);
      const s = this.addSolid(x0, z0, x1, z1, 'wall', y1 - y0);
      s.y0 = y0;
      s.y1 = y1;
      if (show) box(u0 - grow, u1 + grow, v0 - grow, v1 + grow, y0, y1 + lift, show);
    };
    const END = { grow: 0.035, lift: 0.015 }; // the short ends' walls, overlapping the long sides' at the corners
    const surface = (u0, u1, v0, v1, h0, h1 = h0) => g.surfaces.push({ u0, u1, v0, v1, h0, h1 });
    const deck = (u0, u1, v0, v1, y) => {
      surface(u0, u1, v0, v1, y);
      box(u0, u1, v0, v1, y - G_SLAB, y, SLAB, CEIL); // (darker underneath, so the levels read apart)
    };

    // the ramps: k climbs from level k to k + 1 (the ground floor's starts on the ground)
    for (let k = 0; k < G_LEVELS; k++) {
      const p = k % 2, [v0, v1] = stripV(p), up = p === 0 ? 1 : -1; // the back ones climb toward +u
      const lo = k ? L[k] : gAt(-up * G_RU, (v0 + v1) / 2);
      const h0 = up > 0 ? lo : L[k + 1], h1 = up > 0 ? L[k + 1] : lo;
      surface(-G_RU, G_RU, v0, v1, h0, h1);
      const P = (u, v, h) => { const [x, z] = W(u, v); return [x, h, z]; };
      // (the ground floor's ramp is drawn a touch high where it meets the ground, so they don't
      // flicker: from the ground's own height at each corner of its foot, the ground being sloped
      // across it)
      const foot = up > 0 ? -G_RU : G_RU;
      const lift = (u, v, h) => (k === 0 && u === foot ? Math.max(h, gAt(u, v)) + 0.04 : h);
      B.face(P(-G_RU, v0, lift(-G_RU, v0, h0)), P(G_RU, v0, lift(G_RU, v0, h1)), P(G_RU, v1, lift(G_RU, v1, h1)), P(-G_RU, v1, lift(-G_RU, v1, h0)), [0, 1, 0], RAMP);
      B.face(P(-G_RU, v0, h0 - G_SLAB), P(G_RU, v0, h1 - G_SLAB), P(G_RU, v1, h1 - G_SLAB), P(-G_RU, v1, h0 - G_SLAB), [0, -1, 0], CEIL);
      // lane arrows would be nice; a centre line will do
      const vm = (v0 + v1) / 2;
      this.marksB.face(P(-G_RU + 1, vm - 0.08, h0 + (h1 - h0) / 30 + 0.03), P(G_RU - 1, vm - 0.08, h1 - (h1 - h0) / 30 + 0.03),
        P(G_RU - 1, vm + 0.08, h1 - (h1 - h0) / 30 + 0.03), P(-G_RU + 1, vm + 0.08, h0 + (h1 - h0) / 30 + 0.03), [0, 1, 0], LINE);
      // under the ramp's high end on its own level, a wall so you can't drive in under it
      const uw = up > 0 ? [G_RU, G_RU + G_WALL] : [-G_RU - G_WALL, -G_RU];
      solid(uw[0], uw[1], v0, v1, (k ? L[k] : gMin) - G_SLAB - (k ? 0 : 0.5), L[k + 1] - G_SLAB - 0.01, { grow: 0.01 });
      // where it comes up through the next level, a rail across the hole's far end
      const rw = up > 0 ? [-G_RU - G_WALL, -G_RU] : [G_RU, G_RU + G_WALL];
      solid(rw[0], rw[1], v0, v1, L[k + 1] - G_SLAB, L[k + 1] + G_PARAPET, { grow: 0.03, lift: 0.02 });
    }
    // each ramp strip is a walled channel from its lowest ramp to the rail round its top hole
    for (const p of [0, 1]) {
      const ks = [];
      for (let k = 0; k < G_LEVELS; k++) if (rampIn(p, k)) ks.push(k);
      if (!ks.length) continue;
      const y0 = Math.min(...ks.map((k) => (k ? L[k] - G_SLAB : gMin - 0.5)));
      const y1 = Math.max(...ks.map((k) => L[k + 1] + G_PARAPET));
      const [v0, v1] = stripV(p);
      const inner = p === 0 ? [v0 - G_WALL, v0] : [v1, v1 + G_WALL];
      const outer = p === 0 ? [v1 - G_WALL, v1] : [v0, v0 + G_WALL];
      solid(-G_RU, G_RU, inner[0], inner[1], y0, y1, { grow: 0.025 });
      solid(-G_RU, G_RU, outer[0], outer[1], y0, y1, { grow: 0.025 });
    }
    // the decks
    for (let k = 1; k <= G_LEVELS; k++) {
      const y = L[k];
      deck(-G_UH, G_UH, -IN, IN, y);
      for (const [u0, u1] of [[-G_UH, -G_RU], [G_RU, G_UH]]) {
        deck(u0, u1, -G_VH, -IN, y);
        deck(u0, u1, IN, G_VH, y);
      }
      for (const p of [0, 1]) {
        if (rampIn(p, k) || rampIn(p, k - 1)) continue;
        const [v0, v1] = stripV(p);
        deck(-G_RU, G_RU, v0, v1, y);
        const edge = p === 0 ? [v1 - G_WALL, v1] : [v0, v0 + G_WALL];
        solid(-G_RU, G_RU, edge[0], edge[1], y - G_SLAB, y + G_PARAPET, { grow: 0.025 });
      }
      // the parapet round the ends and short sides
      const py0 = y - G_SLAB, py1 = y + G_PARAPET;
      for (const [u0, u1] of [[-G_UH, -G_RU], [G_RU, G_UH]]) {
        solid(u0, u1, -G_VH, -G_VH + G_WALL, py0, py1);
        solid(u0, u1, G_VH - G_WALL, G_VH, py0, py1);
      }
      for (const [u0, u1] of [[-G_UH, -G_UH + G_WALL], [G_UH - G_WALL, G_UH]]) {
        if (k < G_LEVELS) {
          solid(u0, u1, -G_VH, G_VH, py0, py1, END);
          continue;
        }
        // on the roof, a gap in the middle of each end to drive off (striped, so you see it coming)
        solid(u0, u1, -G_VH, -G_JUMP, py0, py1, END);
        solid(u0, u1, G_JUMP, G_VH, py0, py1, END);
        const edge = u0 < 0 ? -G_UH : G_UH, inward = u0 < 0 ? 1 : -1;
        for (let v = -G_JUMP; v < G_JUMP - 0.1; v += 1.2) {
          const [x0, z0, x1, z1] = rect(Math.min(edge, edge + inward * 0.8), Math.max(edge, edge + inward * 0.8), v + 0.1, v + 0.7);
          this.marksB.flat(x0, z0, x1, z1, y + 0.03, HAZARD);
        }
      }
      // parking bays painted either side of the middle
      for (let u = -G_UH + 3; u <= G_UH - 3; u += 2.7) {
        for (const [a, b] of [[-IN + 0.4, -IN + 5.4], [IN - 5.4, IN - 0.4]]) {
          const [x0, z0, x1, z1] = rect(u - 0.06, u + 0.06, a, b);
          this.marksB.flat(x0, z0, x1, z1, y + 0.03, LINE);
        }
      }
    }
    // the ground floor: a low wall all round, open in the middle of the street side
    const gy1 = gMax + G_PARAPET;
    solid(-G_UH, -G_ENTRY, -G_VH, -G_VH + G_WALL, gMin - 0.5, gy1);
    solid(G_ENTRY, G_UH, -G_VH, -G_VH + G_WALL, gMin - 0.5, gy1);
    solid(-G_UH, -G_RU, G_VH - G_WALL, G_VH, gMin - 0.5, gy1);
    solid(G_RU, G_UH, G_VH - G_WALL, G_VH, gMin - 0.5, gy1);
    solid(-G_UH, -G_UH + G_WALL, -G_VH, G_VH, gMin - 0.5, gy1, END);
    solid(G_UH - G_WALL, G_UH, -G_VH, G_VH, gMin - 0.5, gy1, END);
    // columns up the corners and along the long sides (not in the way in)
    const top = L[G_LEVELS] + G_PARAPET + 0.12; // (a little proud of the parapets, so their tops don't meet)
    for (const u of [-G_UH, -G_RU, 0, G_RU, G_UH]) {
      for (const v of [-G_VH, G_VH]) {
        if (u === 0 && v < 0) continue;
        const cu = Math.max(-G_UH + 0.25, Math.min(G_UH - 0.25, u)), cv = v < 0 ? v + 0.25 : v - 0.25;
        solid(cu - 0.25, cu + 0.25, cv - 0.25, cv + 0.25, gMin - 0.5, top, { show: COL, grow: 0.06 });
      }
    }
    // a P sign on the street side, over the way in
    const [sx, sz] = W(0, -G_VH);
    signs.push({ x: sx + nx * 0.08, z: sz + nz * 0.08, y: L[1] + 0.1 - CURB - 3.7, nx, nz, name: 'P  Parking', color: '#2f7fd4' });
    this.landmarks.push({ kind: 'garage', x: gcx, z: gcz });

    // buildings on the back half of the block
    const [bx0, bz0, bx1, bz1] = rect(-lot, lot, G_VH + 2, 2 * lot - G_VH);
    this.buildBlock(cx, cz, bx0, bz0, bx1, bz1, { [sideKey]: false }, false, walls, roofs, awnings, signs, r);
    // keep the sidewalk in front of the way in clear
    const [kx0, kz0, kx1, kz1] = rect(-G_ENTRY - 2.5, G_ENTRY + 2.5, -G_VH - 12, -G_VH);
    return { x0: kx0, z0: kz0, x1: kx1, z1: kz1 };
  }

  onRoad(x, z) {
    const lx = ((x + HALF) % BLOCK + BLOCK) % BLOCK, lz = ((z + HALF) % BLOCK + BLOCK) % BLOCK;
    const onRoadX = lx < ROAD_W / 2 || lx > BLOCK - ROAD_W / 2;
    const onRoadZ = lz < ROAD_W / 2 || lz > BLOCK - ROAD_W / 2;
    const inside = Math.abs(x) <= HALF + ROAD_W / 2 && Math.abs(z) <= HALF + ROAD_W / 2;
    return inside && (onRoadX || onRoadZ);
  }

  // Split a block's lot into 1-3 × 1-2 parcels, each with a building. Every parcel touches
  // a street, so every building gets an address.
  // The lot [lx0,lx1]×[lz0,lz1] of the block centred at (cx, cz); streets: which sides face a
  // street ({ w, e, s, n }, true unless said otherwise; the alley side of a split block doesn't)
  buildBlock(cx, cz, lx0, lz0, lx1, lz1, streets, outer, walls, roofs, awnings, signs, r) {
    const along = r() < 0.5;
    let nx = 1 + Math.floor(r() * 3), nz = 1 + Math.floor(r() * 2);
    if (!along) [nx, nz] = [nz, nx];
    // narrow lots (either side of an alley) get one building across
    if (lx1 - lx0 < 30) nx = 1;
    if (lz1 - lz0 < 30) nz = 1;
    const centre = 1 - Math.min(1, Math.hypot(cx, cz) / (HALF * 1.1)); // 1 downtown, 0 at the edge
    const x0 = lx0, z0 = lz0, w = (lx1 - lx0) / nx, d = (lz1 - lz0) / nz;
    const st = { w: true, e: true, s: true, n: true, ...streets };
    for (let a = 0; a < nx; a++) {
      for (let b = 0; b < nz; b++) {
        const bx0 = x0 + a * w + LOT_INSET, bx1 = x0 + (a + 1) * w - LOT_INSET;
        const bz0 = z0 + b * d + LOT_INSET, bz1 = z0 + (b + 1) * d - LOT_INSET;
        const tall = 8 + r() * 14 + centre * centre * (20 + r() * 60) + (outer ? 10 + r() * 20 : 0);
        const height = Math.round(tall / WIN_V) * WIN_V + 0.6;
        const tint = Math.floor(r() * walls.length);
        // on a slope the walls start below the low corner and the height counts from the high one
        const corners = [heightAt(bx0, bz0), heightAt(bx1, bz0), heightAt(bx0, bz1), heightAt(bx1, bz1)];
        const base = Math.min(...corners) - 0.8, top = Math.max(...corners) + CURB + height;
        walls[tint].box(bx0, base, bz0, bx1, top, bz1, { wallUV: true, top: false });
        roofs.flat(bx0, bz0, bx1, bz1, top);
        // a parapet round the roof
        if (height > 14) roofs.box(bx0 - 0.2, top, bz0 - 0.2, bx1 + 0.2, top + 0.6, bz1 + 0.2);
        // rooftop clutter: a few AC units, and now and then a water tank on legs
        const roofY = height > 14 ? top + 0.6 : top;
        if (height > 10 && bx1 - bx0 > 7 && bz1 - bz0 > 7) {
          const units = Math.floor(r() * 4);
          for (let k = 0; k < units; k++) {
            const ax = bx0 + 1.5 + r() * (bx1 - bx0 - 4.6), az = bz0 + 1.5 + r() * (bz1 - bz0 - 4.2);
            this.clutter.box(ax, roofY, az, ax + 1.6, roofY + 1.0 + r() * 0.4, az + 1.2);
          }
          if (r() < 0.3) this.tanks.push({ x: (bx0 + bx1) / 2 + (r() - 0.5) * 2, z: (bz0 + bz1) / 2 + (r() - 0.5) * 2, y: roofY });
        }
        this.addSolid(bx0, bz0, bx1, bz1, 'building', height);
        if (outer) continue;
        // its street-facing sides; the address goes on one of them
        const faces = [];
        if (a === 0 && st.w) faces.push({ nx: -1, nz: 0 });
        if (a === nx - 1 && st.e) faces.push({ nx: 1, nz: 0 });
        if (b === 0 && st.s) faces.push({ nx: 0, nz: -1 });
        if (b === nz - 1 && st.n) faces.push({ nx: 0, nz: 1 });
        if (!faces.length) continue;
        const f = faces[Math.floor(r() * faces.length)];
        this.addAddress(bx0, bz0, bx1, bz1, f, awnings, signs, r);
      }
    }
  }

  // An address on a building's street face: the kerbside spot in the lane next to it where
  // the car stops. About one in four is a restaurant, with an awning and a sign.
  addAddress(bx0, bz0, bx1, bz1, f, awnings, signs, r) {
    const mx = (bx0 + bx1) / 2, mz = (bz0 + bz1) / 2;
    // the street this face looks onto, and the kerb lane on this side of it
    let sx, sz, dir;
    if (f.nx) {
      const street = streetAt(nearestStreet(f.nx > 0 ? bx1 + 6 : bx0 - 6));
      sx = street - f.nx * LANE_W * 1.5; // the kerb lane
      sz = mz;
      dir = [0, 1];
    } else {
      const street = streetAt(nearestStreet(f.nz > 0 ? bz1 + 6 : bz0 - 6));
      sx = mx;
      sz = street - f.nz * LANE_W * 1.5;
      dir = [1, 0];
    }
    // keep spots out of intersections
    const along = f.nx ? sz : sx;
    const local = ((along + HALF) % BLOCK + BLOCK) % BLOCK;
    if (local < ROAD_W / 2 + 6 || local > BLOCK - ROAD_W / 2 - 6) return;
    const restaurant = this.spots.filter((s) => s.restaurant).length < RESTAURANTS.length && r() < 0.28;
    const spot = { x: sx, z: sz, dir, normal: [-f.nx, -f.nz], restaurant, name: null };
    if (restaurant) {
      spot.name = RESTAURANTS[this.spots.filter((s) => s.restaurant).length];
      const c = new THREE.Color(AWNING_COLORS[Math.floor(r() * AWNING_COLORS.length)]);
      // the face itself, and the awning sticking out over the sidewalk
      const fx = f.nx > 0 ? bx1 : f.nx < 0 ? bx0 : mx;
      const fz = f.nz > 0 ? bz1 : f.nz < 0 ? bz0 : mz;
      const g = heightAt(fx, fz), half = 4.5, out = 1.8, y0 = g + CURB + 3.0, y1 = g + CURB + 3.5;
      if (f.nx) awnings.box(Math.min(fx, fx + f.nx * out), y0, fz - half, Math.max(fx, fx + f.nx * out), y1, fz + half, { color: c });
      else awnings.box(fx - half, y0, Math.min(fz, fz + f.nz * out), fx + half, y1, Math.max(fz, fz + f.nz * out), { color: c });
      signs.push({ x: fx + f.nx * 0.08, z: fz + f.nz * 0.08, y: g, nx: f.nx, nz: f.nz, name: spot.name, color: c.getStyle() });
    }
    this.spots.push(spot);
  }

  // (lane: keep this far either side of the middle, east-west, clear for landing a jump in)
  plantPark(cx, cz, h, trees, r, lane = 0) {
    const n = 10 + Math.floor(r() * 8), here = [];
    for (let k = 0; k < n; k++) {
      const x = cx + (r() * 2 - 1) * (h - 3), z = cz + (r() * 2 - 1) * (h - 3);
      if (Math.abs(z - cz) < lane) continue;
      const s = 0.9 + r() * 0.6;
      // (none growing out of another: the draws stay the same, so the rest of town comes out as before)
      if (here.some((t) => Math.hypot(t.x - x, t.z - z) < 2)) continue;
      here.push({ x, z });
      trees.push({ x, z, s });
      this.addSolid(x - 0.35, z - 0.35, x + 0.35, z + 0.35, 'tree', 3);
    }
  }

  // Street trees and lamps along the sidewalk edges of a block, kept clear of the corners
  // (alley: 'x' or 'z' if one runs through the block that way, so its mouths are kept clear)
  // (clear: { x0, z0, x1, z1 } a stretch of sidewalk to keep free, a garage's way in)
  streetFurniture(cx, cz, h, trees, lamps, r, alley = null, clear = null, alleyHW = ALLEY_W / 2) {
    const edge = h - 0.7; // just in from the kerb
    for (const [ex, ez, along] of [[edge, 0, 'z'], [-edge, 0, 'z'], [0, edge, 'x'], [0, -edge, 'x']]) {
      for (let t = -h + 8; t <= h - 8; t += 12) {
        // an alley (or the railway) running across this edge comes out at t = 0
        if (alley && alley !== along && Math.abs(t) < alleyHW + 3) continue;
        const x = cx + (along === 'x' ? t : ex), z = cz + (along === 'z' ? t : ez);
        if (clear && x > clear.x0 && x < clear.x1 && z > clear.z0 && z < clear.z1) continue;
        if (along === 'x' && Math.abs(z - HIGHWAY_Z) < ROAD_W && x > streetAt(HIGHWAY_FROM)) continue; // (the highway's columns stand there instead)
        if (highwayRampAt(x, z)) continue;
        if (Math.round(t / 12) % 2 === 0) {
          const solid = this.addSolid(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 'lamp', 6);
          lamps.push({ x, z, solid, face: along === 'z' ? (ex > 0 ? 1 : -1) : 0, faceZ: along === 'x' ? (ez > 0 ? 1 : -1) : 0 });
        } else if (r() < 0.8) {
          trees.push({ x, z, s: 0.8 + r() * 0.3 });
          this.addSolid(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 'tree', 3);
        }
      }
    }
  }

  // Manhole covers in the lanes and drain grates along the kerbs, a few to every block of street
  // (not in the intersections, on the metro's crossings or the highway's ramp): two instanced meshes
  buildManholes() {
    const r = mulberry32(31), holes = [], drains = [];
    const ok = (x, z) => !highwayRampAt(x, z) && Math.abs(z - RAIL_Z) > RAIL_HW + 4;
    for (let i = 0; i <= BLOCKS; i++) {
      const s = streetAt(i);
      for (let b = 0; b < BLOCKS; b++) {
        const a0 = streetAt(b) + ROAD_W / 2 + 4, a1 = streetAt(b + 1) - ROAD_W / 2 - 4;
        // along the north-south street i, and along the east-west street i
        for (const ns of [true, false]) {
          const at = (t, o) => (ns ? [s + o, t] : [t, s + o]);
          if (r() < 0.8) {
            const [x, z] = at(a0 + 4 + r() * (a1 - a0 - 8), (r() < 0.5 ? -1 : 1) * (r() < 0.5 ? LANE_W / 2 : LANE_W * 1.5));
            if (ok(x, z) && (ns || Math.abs(z - RAIL_Z) > RAIL_HW + 4)) holes.push({ x, z, yaw: r() * Math.PI });
          }
          for (const t of [a0, a1]) {
            for (const sg of [-1, 1]) {
              const [x, z] = at(t, sg * (ROAD_W / 2 - 0.35));
              if (ok(x, z)) drains.push({ x, z, yaw: ns ? 0 : Math.PI / 2 });
            }
          }
        }
      }
    }
    const put = (list, geo, tex) => {
      const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), n = new THREE.Vector3();
      list.forEach((it, k) => {
        normalAt(it.x, it.z, n);
        q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n).multiply(q2.setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.yaw));
        im.setMatrixAt(k, m.compose(p.set(it.x, heightAt(it.x, it.z) + 0.012, it.z), q, one));
      });
      im.count = list.length;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      this.group.add(im);
    };
    put(holes, new THREE.CircleGeometry(0.42, 20).rotateX(-Math.PI / 2), manholeTexture());
    put(drains, new THREE.PlaneGeometry(0.4, 0.9).rotateX(-Math.PI / 2), drainTexture());
  }

  // Lane lines: double yellow down the middle, dashed white between lanes, stop lines and zebra
  // crossings at each intersection, all as flat quads just above the road.
  paintStreets(m) {
    const white = new THREE.Color(0xf2f2ee), yellow = new THREE.Color(0xf2c230), green = new THREE.Color(0x3f9a5a);
    const lift = 0.04;
    // a painted rectangle on the road (one piece: each block of street is a straight ramp)
    const paint = (x0, z0, x1, z1, c) => {
      const n = 1;
      const alongX = x1 - x0 > z1 - z0;
      for (let k = 0; k < n; k++) {
        const ax = alongX ? x0 + ((x1 - x0) * k) / n : x0, bx = alongX ? x0 + ((x1 - x0) * (k + 1)) / n : x1;
        const az = alongX ? z0 : z0 + ((z1 - z0) * k) / n, bz = alongX ? z1 : z0 + ((z1 - z0) * (k + 1)) / n;
        const y = (x, z) => heightAt(x, z) + lift;
        m.quad([ax, y(ax, bz), bz], [bx, y(bx, bz), bz], [bx, y(bx, az), az], [ax, y(ax, az), az], [0, 1, 0], undefined, c);
      }
    };
    const seg = BLOCK - ROAD_W; // a street between two intersections
    for (let i = 0; i <= BLOCKS; i++) {
      const s = streetAt(i);
      for (let b = 0; b < BLOCKS; b++) {
        const a0 = streetAt(b) + ROAD_W / 2, a1 = a0 + seg;
        for (const vertical of [true, false]) {
          const rect = (u0, v0, u1, v1, c) => (vertical ? paint(s + u0, v0, s + u1, v1, c) : paint(v0, s + u0, v1, s + u1, c));
          rect(-0.3, a0 + 3, -0.12, a1 - 3, yellow);
          rect(0.12, a0 + 3, 0.3, a1 - 3, yellow);
          // a solid white edge line between the traffic lanes and the shoulder (or bike lane)
          const edgeIn = 2 * LANE_W, edgeOut = edgeIn + 0.15;
          rect(-edgeOut, a0 + 3.6, -edgeIn, a1 - 3.6, white);
          rect(edgeIn, a0 + 3.6, edgeOut, a1 - 3.6, white);
          if (bikeStreet(i, vertical)) {
            // green bike lanes in the shoulders (clear of the edge lines, stop lines and crossings)
            rect(-ROAD_W / 2 + 0.2, a0 + 3.6, -edgeOut - 0.1, a1 - 3.6, green);
            rect(edgeOut + 0.1, a0 + 3.6, ROAD_W / 2 - 0.2, a1 - 3.6, green);
          } else if (hash2(i * 17 + b, vertical ? 1 : 2, 43) < 0.2) {
            // a bus stop: a yellow box in the shoulder, mid-block
            const mid = (a0 + a1) / 2, u0 = edgeOut + 0.15, u1 = ROAD_W / 2 - 0.15;
            rect(u0, mid - 6, u1, mid - 5.85, yellow);
            rect(u0, mid + 5.85, u1, mid + 6, yellow);
            rect(u0, mid - 5.85, u0 + 0.15, mid + 5.85, yellow);
            rect(u1 - 0.15, mid - 5.85, u1, mid + 5.85, yellow);
            for (let d = mid - 4.5; d < mid + 5; d += 1.5) rect(u0 + 0.3, d, u1 - 0.3, d + 0.15, yellow);
          }
          for (const lane of [-LANE_W, LANE_W]) {
            for (let d = a0 + 4; d < a1 - 5; d += 6) rect(lane - 0.08, d, lane + 0.08, d + 3, white);
          }
          // stop lines across the incoming half at both ends, then zebra stripes
          rect(-ROAD_W / 2 + 0.3, a1 - 3.4, -0.4, a1 - 3, white);
          rect(0.4, a0 + 3, ROAD_W / 2 - 0.3, a0 + 3.4, white);
          for (let k = -ROAD_W / 2 + 0.8; k < ROAD_W / 2 - 0.5; k += 1.4) {
            rect(k, a0 + 0.4, k + 0.7, a0 + 2.6, white);
            rect(k, a1 - 2.6, k + 0.7, a1 - 0.4, white);
          }
        }
      }
    }
  }

  // Restaurant signs: names painted into one atlas texture, on quads over the awnings
  buildSigns(signs) {
    if (!signs.length) return;
    const cols = 4, rows = Math.ceil(signs.length / cols);
    const cw = 256, ch = 64;
    const c = document.createElement('canvas');
    c.width = cols * cw;
    c.height = THREE.MathUtils.ceilPowerOfTwo(rows * ch);
    const ctx = c.getContext('2d');
    const b = new Builder();
    const draw = () => {
      ctx.clearRect(0, 0, c.width, c.height);
      signs.forEach((s, k) => {
        const x = (k % cols) * cw, y = Math.floor(k / cols) * ch;
        ctx.fillStyle = '#1d2230';
        ctx.fillRect(x + 2, y + 2, cw - 4, ch - 4);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 5;
        ctx.strokeRect(x + 5, y + 5, cw - 10, ch - 10);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 30px Fredoka, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(s.name, x + cw / 2, y + ch / 2 + 2, cw - 24);
      });
    };
    draw();
    signs.forEach((s, k) => {
      const u0 = (k % cols) * cw / c.width, u1 = u0 + cw / c.width;
      const v1 = 1 - Math.floor(k / cols) * ch / c.height, v0 = v1 - ch / c.height;
      const w = 4, y0 = s.y + CURB + 3.7, y1 = y0 + 1;
      // a quad facing out along (nx, nz), read left to right from the street
      const rx = s.nz, rz = -s.nx; // to the viewer's right when looking at the face
      const ax = s.x - rx * w / 2, az = s.z - rz * w / 2, bx = s.x + rx * w / 2, bz = s.z + rz * w / 2;
      b.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [s.nx, 0, s.nz], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    });
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    document.fonts?.load('bold 30px Fredoka').then(() => {
      draw();
      tex.needsUpdate = true;
    });
    const mat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0x000000, emissiveMap: tex });
    addLamp(mat, 0xffffff);
    this.group.add(new THREE.Mesh(b.geometry(), mat));
  }

  // Instanced things (trees, lamps) are split by chunk too, so the ones out of sight (or outside
  // the sun's shadow box) aren't drawn. Returns the items grouped by chunk.
  byChunk(items) {
    const out = new Map();
    for (const it of items) {
      const k = chunkKey(it.x, it.z);
      if (!out.has(k)) out.set(k, []);
      out.get(k).push(it);
    }
    return out.values();
  }

  buildTrees(trees) {
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.2, 2.2, 6).translate(0, 1.1 + CURB, 0);
    const crownGeo = new THREE.IcosahedronGeometry(1.5, 0).translate(0, 3.4 + CURB, 0);
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a32 }), crownMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    const r = mulberry32(5);
    // (each tree's turn and shade are drawn in the original order, so the trees look as they did)
    trees.forEach((t) => {
      t.yaw = r() * Math.PI * 2;
      t.shade = [0.27 + r() * 0.08, 0.32 + r() * 0.1];
    });
    for (const list of this.byChunk(trees)) {
      const trunk = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
      const crown = new THREE.InstancedMesh(crownGeo, crownMat, list.length);
      list.forEach((t, k) => {
        q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.yaw);
        m.compose(p.set(t.x, heightAt(t.x, t.z), t.z), q, s.setScalar(t.s));
        trunk.setMatrixAt(k, m);
        crown.setMatrixAt(k, m);
        crown.setColorAt(k, c.setHSL(t.shade[0], 0.45, t.shade[1]));
      });
      for (const im of [trunk, crown]) {
        im.castShadow = true;
        im.computeBoundingSphere();
        this.group.add(im);
      }
    }
  }

  buildLamps(lamps) {
    // the pole and its arm are one piece (same paint)
    const poleGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.09, 0.12, 6, 6).translate(0, 3 + CURB, 0).toNonIndexed(),
      new THREE.BoxGeometry(0.1, 0.1, 1.6).translate(0, 5.9 + CURB, -0.8).toNonIndexed(),
    ]);
    const headGeo = new THREE.BoxGeometry(0.4, 0.15, 0.7).translate(0, 5.8 + CURB, -1.5);
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x3b4048 });
    const headMat = new THREE.MeshLambertMaterial({ color: 0xfff2cc, emissive: 0x222018 });
    addLamp(headMat, 0xffe7a8);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    for (const list of this.byChunk(lamps)) {
      const ims = [poleGeo, headGeo].map((g, k) => new THREE.InstancedMesh(g, k ? headMat : poleMat, list.length));
      list.forEach((l, k) => {
        // the arm reaches out over the road: rotate so local -z points at the street
        const ang = l.face ? (l.face > 0 ? -Math.PI / 2 : Math.PI / 2) : (l.faceZ > 0 ? Math.PI : 0);
        q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ang);
        m.compose(p.set(l.x, heightAt(l.x, l.z), l.z), q, s);
        for (const im of ims) im.setMatrixAt(k, m);
        this.addKnock(l.solid, ims.map((im) => ({ im, k })), l.x, heightAt(l.x, l.z) + CURB, l.z);
      });
      for (const im of ims) {
        im.castShadow = im.material === poleMat;
        im.computeBoundingSphere();
        this.group.add(im);
      }
    }
  }
}

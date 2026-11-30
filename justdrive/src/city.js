// The city: a square grid of two-lane-each-way streets with blocks of buildings between them,
// a few parks, street trees and lamps, and the addresses deliveries go between. Everything
// static is merged into a handful of meshes (one per wall tint, plus roofs, ground, markings),
// so the whole skyline costs a few draw calls. The town sits on rolling hills (heightAt): the
// roads follow the ground, sidewalks and blocks sit a kerb's height above it, and buildings
// are sunk into the slope so they stand level.

import * as THREE from 'three';
import { mulberry32, hash2 } from './rng.js';
import { addLamp } from './nightlights.js';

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
const EDGE_DEPTH = 36; // how deep the wall of buildings round the edge of town is
const ALLEY_W = 7; // an alley cut through the middle of a block
const ALLEY_CHANCE = 0.17; // share of (non-park) blocks that have one
// each district (3×3 blocks) has its own shade of asphalt
const ASPHALT = [0x55585f, 0x5c5955, 0x4f545c, 0x5a5d5e, 0x52565a];
const districtAsphalt = (i, j) => ASPHALT[Math.floor(hash2(Math.floor(i / 3), Math.floor(j / 3), 61) * ASPHALT.length)];
const bikeStreet = (i, ns) => hash2(ns ? i : 99, ns ? 99 : i, ns ? 41 : 42) < 0.3; // green bike lanes either side
// the landmarks: a clock tower downtown by the start, a stadium out east, a TV mast on the highest hill
const CLOCK_BLOCK = [3, 3], STADIUM_BLOCK = [6, 1];
const CELL = 16; // spatial hash cell for collision lookups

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
class Builder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.col = [];
    this.idx = [];
  }

  // a quad from four corners (counter-clockwise seen from the front), with uvs and an optional colour
  quad(a, b, c, d, n, uvs = [[0, 0], [1, 0], [1, 1], [0, 1]], color = null) {
    const base = this.pos.length / 3;
    for (const p of [a, b, c, d]) this.pos.push(p[0], p[1], p[2]);
    for (let k = 0; k < 4; k++) this.nor.push(n[0], n[1], n[2]);
    for (const t of uvs) this.uv.push(t[0], t[1]);
    if (color) for (let k = 0; k < 4; k++) this.col.push(color.r, color.g, color.b);
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // a flat rectangle on the ground plane at height y
  flat(x0, z0, x1, z1, y, color = null, uvScale = 0) {
    const uvs = uvScale ? [[x0 / uvScale, z1 / uvScale], [x1 / uvScale, z1 / uvScale], [x1 / uvScale, z0 / uvScale], [x0 / uvScale, z0 / uvScale]] : undefined;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], uvs, color);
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
    const r = mulberry32(seed);
    this.r = r;

    const tex = windowTextures();
    this.wallMats = WALL_TINTS.map((c) => {
      const m = new THREE.MeshLambertMaterial({ color: c, map: tex.map, emissiveMap: tex.emissiveMap, emissive: 0x000000 });
      addLamp(m, 0xffffff);
      return m;
    });
    const walls = WALL_TINTS.map(() => new Builder());
    const roofs = new Builder();
    const clutter = new Builder(); // rooftop AC units and the like
    this.clutter = clutter;
    const awnings = new Builder();
    const ground = new Builder();
    const road = new Builder();
    const marks = new Builder();
    const grass = new Builder();
    const lm = new Builder(); // the landmarks, in vertex colours
    const signs = [];
    const trees = [];
    const lamps = [];
    const col = new THREE.Color();

    // the outskirts behind the wall of buildings round the edge, flat and a little low
    const far = LIMIT + 400;
    ground.flat(-far, -far, far, far, -0.4, col.setHex(0x8a8d93));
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
        if (this.landmarkBlocks.has(`${i},${j}`)) continue;
        const hh = heightAt(streetAt(i) + BLOCK / 2, streetAt(j) + BLOCK / 2);
        if (hh > mastH) [mast, mastH] = [`${i},${j}`, hh];
      }
    }
    this.landmarkBlocks.set(mast, 'mast');
    this.landmarks = []; // { kind, x, z } for the minimap
    this.tanks = []; // rooftop water tanks: { x, z, y }
    for (let i = 0; i < BLOCKS; i++) {
      for (let j = 0; j < BLOCKS; j++) {
        const cx = streetAt(i) + BLOCK / 2, cz = streetAt(j) + BLOCK / 2;
        const h = BLOCK / 2 - ROAD_W / 2;
        const x0 = cx - h, x1 = cx + h, z0 = cz - h, z1 = cz + h;
        // a block's top only twists gently (bilinear between its four corners): a 3×3 grid is plenty
        ground.grid(x0, z0, x1, z1, (x1 - x0) / 3, (z1 - z0) / 3, CURB, pavement);
        // (a block's edges run straight between its corners, so one piece per kerb)
        ground.skirt(x0, z1, x1, z1, 0, 1, Infinity, pavement);
        ground.skirt(x0, z0, x1, z0, 0, -1, Infinity, pavement);
        ground.skirt(x1, z0, x1, z1, 1, 0, Infinity, pavement);
        ground.skirt(x0, z0, x0, z1, -1, 0, Infinity, pavement);
        const lot = h - SIDEWALK;
        let alley = null;
        const landmark = this.landmarkBlocks.get(`${i},${j}`);
        if (landmark) {
          this.buildLandmark(landmark, cx, cz, lot, lm, grass, trees, col);
        } else if (this.isPark(i, j, r)) {
          this.parks.add(`${i},${j}`);
          grass.grid(cx - lot, cz - lot, cx + lot, cz + lot, (2 * lot) / 3, (2 * lot) / 3, CURB + 0.07, col.setHex(0x6fae55)); // clear of the pavement under it, even on a slope
          this.plantPark(cx, cz, lot, trees, r);
        } else if (hash2(i, j, 77) < ALLEY_CHANCE) {
          // an alley straight through the middle, north-south or east-west, with buildings either side
          alley = hash2(i, j, 78) < 0.5 ? 'z' : 'x';
          const a = ALLEY_W / 2;
          const strip = alley === 'z' ? { x0: cx - a, z0: z0, x1: cx + a, z1: z1 } : { x0: x0, z0: cz - a, x1: x1, z1: cz + a };
          this.alleys.push(strip);
          road.grid(strip.x0, strip.z0, strip.x1, strip.z1, alley === 'z' ? ALLEY_W : (strip.x1 - strip.x0) / 3, alley === 'z' ? (strip.z1 - strip.z0) / 3 : ALLEY_W, CURB + 0.07, asphalt);
          if (alley === 'z') {
            this.buildBlock(cx, cz, cx - lot, cz - lot, cx - a - 1, cz + lot, { e: false }, false, walls, roofs, awnings, signs, r);
            this.buildBlock(cx, cz, cx + a + 1, cz - lot, cx + lot, cz + lot, { w: false }, false, walls, roofs, awnings, signs, r);
          } else {
            this.buildBlock(cx, cz, cx - lot, cz - lot, cx + lot, cz - a - 1, { n: false }, false, walls, roofs, awnings, signs, r);
            this.buildBlock(cx, cz, cx - lot, cz + a + 1, cx + lot, cz + lot, { s: false }, false, walls, roofs, awnings, signs, r);
          }
        } else {
          this.buildBlock(cx, cz, cx - lot, cz - lot, cx + lot, cz + lot, {}, false, walls, roofs, awnings, signs, r);
        }
        this.streetFurniture(cx, cz, h, trees, lamps, r, alley);
      }
    }
    // the edge of town: a sidewalk round the outside of the outer streets, then an unbroken
    // wall of tall buildings, so it's plain there's nowhere further to go
    const edge = HALF + ROAD_W / 2, wall = LIMIT + EDGE_DEPTH;
    const cuts = [];
    for (let i = 0; i <= BLOCKS; i++) cuts.push(streetAt(i) - ROAD_W / 2, streetAt(i) + ROAD_W / 2);
    const xs = [-wall, ...cuts, wall], inner = [-edge, ...cuts.filter((c) => c > -edge && c < edge), edge];
    ground.strip(xs, edge, wall, 'x', CURB, pavement); // north
    ground.strip(xs, -wall, -edge, 'x', CURB, pavement); // south
    ground.strip(inner, edge, wall, 'z', CURB, pavement); // east (+x)
    ground.strip(inner, -wall, -edge, 'z', CURB, pavement); // west
    ground.skirt(-edge, edge, edge, edge, 0, -1, 6, pavement);
    ground.skirt(-edge, -edge, edge, -edge, 0, 1, 6, pavement);
    ground.skirt(edge, -edge, edge, edge, -1, 0, 6, pavement);
    ground.skirt(-edge, -edge, -edge, edge, 1, 0, 6, pavement);
    this.buildEdge(walls, roofs, r);
    this.paintStreets(marks);

    const add = (b, mat, { shadow = true, receive = false } = {}) => {
      const m = new THREE.Mesh(b.geometry(), mat);
      m.castShadow = shadow;
      m.receiveShadow = receive;
      this.group.add(m);
      return m;
    };
    walls.forEach((b, k) => add(b, this.wallMats[k]));
    add(roofs, new THREE.MeshLambertMaterial({ color: 0x6d727a }));
    add(clutter, new THREE.MeshLambertMaterial({ color: 0x9aa0a8, flatShading: true }));
    add(awnings, new THREE.MeshLambertMaterial({ vertexColors: true }));
    add(ground, new THREE.MeshLambertMaterial({ vertexColors: true }), { shadow: false, receive: true });
    add(road, new THREE.MeshLambertMaterial({ vertexColors: true }), { shadow: false, receive: true });
    add(grass, new THREE.MeshLambertMaterial({ vertexColors: true }), { shadow: false, receive: true });
    const markMat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    add(marks, markMat, { shadow: false, receive: true });
    add(lm, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    this.buildSigns(signs);
    this.buildTrees(trees);
    this.buildLamps(lamps);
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
      for (let t = a; t < b;) {
        const w = Math.min(b - t, 12 + r() * 16);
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
      // a round stadium filling the block; the walls are built as extras (cylinders)
      this.stadium = { x: cx, z: cz, low, r: lot - 1, h: 18 };
      this.addSolid(cx - lot + 1, cz - lot + 1, cx + lot - 1, cz + lot - 1, 'building', 18);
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
  lineOfSight(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 4);
    for (let k = 1; k < n; k++) {
      const t = k / n;
      if (this.insideBuilding(ax + (bx - ax) * t, az + (bz - az) * t, 0)) return false;
    }
    return true;
  }

  // is (x, z) inside a building (for keeping the camera out of walls)?
  insideBuilding(x, z, pad = 0.5) {
    const list = this.grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (!list) return false;
    for (const s of list) if (s.kind === 'building' && x > s.x0 - pad && x < s.x1 + pad && z > s.z0 - pad && z < s.z1 + pad) return true;
    return false;
  }

  // the surface height: the hills on the roads, a kerb above them everywhere else
  groundAt(x, z) {
    return heightAt(x, z) + (this.onRoad(x, z) ? 0 : CURB);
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

  plantPark(cx, cz, h, trees, r) {
    const n = 10 + Math.floor(r() * 8);
    for (let k = 0; k < n; k++) {
      const x = cx + (r() * 2 - 1) * (h - 3), z = cz + (r() * 2 - 1) * (h - 3);
      trees.push({ x, z, s: 0.9 + r() * 0.6 });
      this.addSolid(x - 0.35, z - 0.35, x + 0.35, z + 0.35, 'tree', 3);
    }
  }

  // Street trees and lamps along the sidewalk edges of a block, kept clear of the corners
  // (alley: 'x' or 'z' if one runs through the block that way, so its mouths are kept clear)
  streetFurniture(cx, cz, h, trees, lamps, r, alley = null) {
    const edge = h - 0.7; // just in from the kerb
    for (const [ex, ez, along] of [[edge, 0, 'z'], [-edge, 0, 'z'], [0, edge, 'x'], [0, -edge, 'x']]) {
      for (let t = -h + 8; t <= h - 8; t += 12) {
        // an alley running across this edge comes out at t = 0
        if (alley && alley !== along && Math.abs(t) < ALLEY_W / 2 + 2) continue;
        const x = cx + (along === 'x' ? t : ex), z = cz + (along === 'z' ? t : ez);
        if (Math.round(t / 12) % 2 === 0) {
          lamps.push({ x, z, face: along === 'z' ? (ex > 0 ? 1 : -1) : 0, faceZ: along === 'x' ? (ez > 0 ? 1 : -1) : 0 });
          this.addSolid(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 'lamp', 6);
        } else if (r() < 0.8) {
          trees.push({ x, z, s: 0.8 + r() * 0.3 });
          this.addSolid(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 'tree', 3);
        }
      }
    }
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

  buildTrees(trees) {
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.2, 2.2, 6).translate(0, 1.1 + CURB, 0);
    const crownGeo = new THREE.IcosahedronGeometry(1.5, 0).translate(0, 3.4 + CURB, 0);
    const trunk = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x6b4a32 }), trees.length);
    const crown = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), trees.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    const r = mulberry32(5);
    trees.forEach((t, k) => {
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r() * Math.PI * 2);
      m.compose(p.set(t.x, heightAt(t.x, t.z), t.z), q, s.setScalar(t.s));
      trunk.setMatrixAt(k, m);
      crown.setMatrixAt(k, m);
      crown.setColorAt(k, c.setHSL(0.27 + r() * 0.08, 0.45, 0.32 + r() * 0.1));
    });
    for (const im of [trunk, crown]) {
      im.castShadow = true;
      this.group.add(im);
    }
  }

  buildLamps(lamps) {
    const pole = new THREE.CylinderGeometry(0.09, 0.12, 6, 6).translate(0, 3 + CURB, 0);
    const arm = new THREE.BoxGeometry(0.1, 0.1, 1.6).translate(0, 5.9 + CURB, -0.8);
    const headGeo = new THREE.BoxGeometry(0.4, 0.15, 0.7).translate(0, 5.8 + CURB, -1.5);
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x3b4048 });
    const headMat = new THREE.MeshLambertMaterial({ color: 0xfff2cc, emissive: 0x222018 });
    addLamp(headMat, 0xffe7a8);
    const ims = [pole, arm, headGeo].map((g, k) => new THREE.InstancedMesh(g, k < 2 ? poleMat : headMat, lamps.length));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    lamps.forEach((l, k) => {
      // the arm reaches out over the road: rotate so local -z points at the street
      const ang = l.face ? (l.face > 0 ? -Math.PI / 2 : Math.PI / 2) : (l.faceZ > 0 ? Math.PI : 0);
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ang);
      m.compose(p.set(l.x, heightAt(l.x, l.z), l.z), q, s);
      for (const im of ims) im.setMatrixAt(k, m);
    });
    for (const im of ims) {
      im.castShadow = im.material === poleMat;
      this.group.add(im);
    }
  }
}

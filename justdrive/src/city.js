// The city (mapdata.js and its settings, CITY: see src/cities.js). The streets are the ground
// (asphalt over all the dry land), the blocks between them are raised a kerb's height as
// sidewalk, and the buildings stand on them. Everything static is merged into a few meshes per
// chunk of the city (CHUNK metres square: walls, the solid bits on top, the ground, the road
// markings), so the skyline costs a handful of draw calls per chunk and three.js skips the chunks
// behind you, past the fog or outside the sun's shadow box. A city with hills (MAP.terrain) lays
// all of it over them; one without is flat. The water's a drop below, behind a low wall along the
// bank (or, where there's a beach, the sand runs on down into it).

import * as THREE from 'three';
import { worldDetail, manholeTexture } from './look.js';
import { mulberry32, hash2 } from './rng.js';
import { Blobs } from './shadows.js';
import { addLamp } from './nightlights.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAP, CITY } from './mapdata.js';
import { NODES, EDGES, KIND, LANE_W, PARK_W, at, lanes, nearestRoad } from './roads.js';
import { atBridgeFoot } from './bridgedata.js';

export { LANE_W };
export const ROAD_W = 13.4; // a typical street kerb to kerb (the real ones vary: roads.js)
export const SIDEWALK = 2.4;
export const CURB = 0.15; // sidewalks and blocks sit this high
export const LIMIT = 4000; // (no square edge to town: the walls along the water and the barriers at the edge keep you in)
export const WATER_Y = CITY.waterY ?? -7.5; // the water's surface, below the street
export const CHUNK = 320; // the static meshes are split into squares this big, so they can be culled
const CELL = 16; // spatial hash cell for collision lookups
const BANK_WALL = 1.0; // the wall along the water's edge, this high
const BARRIER_H = 2.2; // the barrier round the edge of town (tall and striped, so it shows against the scenery)
const chunkKey = (x, z) => `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
export const AREA = [];
for (let i = 0; i < MAP.area.length; i += 2) AREA.push([MAP.area[i], MAP.area[i + 1]]);

// Baked shading: how much a wall's colour is darkened dy metres up from the ground it stands on
export const groundAO = (dy) => 0.58 + 0.42 * (1 - Math.exp(-Math.max(0, dy) / 5));

// ---------- the hills ----------
// As in Just Drive: every crossing of the grid's lines (MAP.terrain: the north-south streets' x,
// the east-west streets' z, each with its half width) has a height. On a street, within its
// kerbs, the ground is level across (it snaps to that line), so each intersection is a level
// plateau and each block of street between two is one straight grade; the blocks in between slope
// to meet all four sides. Where the grade changes at an intersection there's a crest, and taken
// fast that throws you into the air. Off the grid (the waterfront, South of Market, the bridges)
// it's all at the water's edge height, 0.
const FLAT = !MAP.terrain; // (no hills: the street is y = 0 everywhere)
const TER = MAP.terrain || { xs: [0], zs: [0], hx: [0], hz: [0], h: [0] };
const TNZ = TER.zs.length;
function axis(c, L, HW, out) {
  const n = L.length;
  if (c <= L[0]) return (out.a = out.b = 0), (out.t = 0), out;
  if (c >= L[n - 1]) return (out.a = out.b = n - 1), (out.t = 0), out;
  let i = 0;
  while (L[i + 1] < c) i++;
  if (c - L[i] <= HW[i]) return (out.a = out.b = i), (out.t = 0), out;
  if (L[i + 1] - c <= HW[i + 1]) return (out.a = out.b = i + 1), (out.t = 0), out;
  out.a = i;
  out.b = i + 1;
  out.t = (c - L[i] - HW[i]) / (L[i + 1] - HW[i + 1] - L[i] - HW[i]);
  return out;
}
const AX = { a: 0, b: 0, t: 0 }, AZ = { a: 0, b: 0, t: 0 };
function gridHeight(x, z) {
  axis(x, TER.xs, TER.hx, AX);
  axis(z, TER.zs, TER.hz, AZ);
  const H = TER.h;
  const h0 = H[AX.a * TNZ + AZ.a] + (H[AX.b * TNZ + AZ.a] - H[AX.a * TNZ + AZ.a]) * AX.t;
  const h1 = H[AX.a * TNZ + AZ.b] + (H[AX.b * TNZ + AZ.b] - H[AX.a * TNZ + AZ.b]) * AX.t;
  return h0 + (h1 - h0) * AZ.t;
}
// What's drawn and what's driven on is that, laid out as triangles: the grid's heights taken at
// every bend each way (BX, BZ below), each cell between split corner to corner (low x low z to high
// x high z), each triangle flat. So everything laid on the ground (the street, the blocks, the
// parks) lies on exactly the same surface, and the car on it too
let HV = null;
export function heightAt(x, z) {
  if (FLAT) return 0;
  const nx = BX.length, nz = BZ.length;
  if (x <= BX[0] || x >= BX[nx - 1] || z <= BZ[0] || z >= BZ[nz - 1]) return gridHeight(x, z);
  if (!HV) {
    HV = new Float32Array(nx * nz);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) HV[i * nz + j] = gridHeight(BX[i], BZ[j]);
  }
  const i = lowerBound(BX, x) - 1, j = lowerBound(BZ, z) - 1;
  const tx = (x - BX[i]) / (BX[i + 1] - BX[i]), tz = (z - BZ[j]) / (BZ[j + 1] - BZ[j]);
  const h00 = HV[i * nz + j], h11 = HV[(i + 1) * nz + j + 1];
  if (tx >= tz) {
    const h10 = HV[(i + 1) * nz + j];
    return h00 + (h10 - h00) * tx + (h11 - h10) * tz;
  }
  const h01 = HV[i * nz + j + 1];
  return h00 + (h01 - h00) * tz + (h11 - h01) * tx;
}
// the ground's up vector at (x, z), into out (a Vector3)
export function normalAt(x, z, out) {
  const e = 0.5;
  const dx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e);
  const dz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
  return out.set(-dx, 1, -dz).normalize();
}
// Where the ground bends: each line's kerbs. Between two of these, along each axis, the ground is
// one bilinear patch, so a mesh with a vertex on every one of them (and one every DRAPE metres
// besides) lies on it with no cracks
const DRAPE = 12;
const bends = (L, HW, extra = []) => {
  const raw = [...new Set([...L.flatMap((c, i) => (HW[i] ? [c - HW[i], c + HW[i]] : [c])), ...extra])].sort((a, b) => a - b);
  const out = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const n = Math.ceil((raw[i] - raw[i - 1]) / DRAPE);
    for (let k = 1; k <= n; k++) out.push(raw[i - 1] + ((raw[i] - raw[i - 1]) * k) / n);
  }
  return out;
};
const AREA_X1 = Math.max(...MAP.area.filter((_, i) => i % 2 === 0));
export const BX = bends(TER.xs, TER.hx, [AREA_X1]); // (and the edge of town, past Van Ness)
export const BZ = bends(TER.zs, TER.hz);
// the cuts along a segment where it crosses those lines (t from 0 to 1, ends included), and every
// DRAPE metres, so it can be laid on the ground in straight pieces
export function cutsAlong(x0, z0, x1, z1, step = DRAPE) {
  const ts = [0, 1];
  const L = Math.hypot(x1 - x0, z1 - z0);
  for (let k = 1; k < L / step; k++) ts.push((k * step) / L);
  if (x1 !== x0) for (const b of BX) { const t = (b - x0) / (x1 - x0); if (t > 1e-4 && t < 1 - 1e-4) ts.push(t); }
  if (z1 !== z0) for (const b of BZ) { const t = (b - z0) / (z1 - z0); if (t > 1e-4 && t < 1 - 1e-4) ts.push(t); }
  ts.sort((a, b) => a - b);
  // (and where it crosses a cell's diagonal, the fold between its two triangles)
  const out = [0];
  for (let k = 0; k < ts.length - 1; k++) {
    const ta = ts[k], tb = ts[k + 1], tm = (ta + tb) / 2;
    const mx = x0 + (x1 - x0) * tm, mz = z0 + (z1 - z0) * tm;
    const i = lowerBound(BX, mx) - 1, j = lowerBound(BZ, mz) - 1;
    if (i >= 0 && j >= 0 && i < BX.length - 1 && j < BZ.length - 1) {
      const f = (t) => (x0 + (x1 - x0) * t - BX[i]) / (BX[i + 1] - BX[i]) - (z0 + (z1 - z0) * t - BZ[j]) / (BZ[j + 1] - BZ[j]);
      const fa = f(ta), fb = f(tb);
      if (fa * fb < 0) out.push(ta + ((tb - ta) * fa) / (fa - fb));
    }
    out.push(tb);
  }
  return out;
}
// a polygon clipped to an axis-aligned box (Sutherland-Hodgman, for the cells it's draped in)
function clipRect(r, x0, z0, x1, z1) {
  let out = r;
  const edge = (inside, cut) => {
    const res = [];
    for (let i = 0; i < out.length; i++) {
      const P = out[i], Q = out[(i + 1) % out.length], a = inside(P), b = inside(Q);
      if (a) res.push(P);
      if (a !== b) res.push(cut(P, Q));
    }
    out = res;
  };
  const cx = (c) => (P, Q) => [c, P[1] + ((Q[1] - P[1]) * (c - P[0])) / (Q[0] - P[0])];
  const cz = (c) => (P, Q) => [P[0] + ((Q[0] - P[0]) * (c - P[1])) / (Q[1] - P[1]), c];
  edge((p) => p[0] >= x0, cx(x0));
  if (out.length) edge((p) => p[0] <= x1, cx(x1));
  if (out.length) edge((p) => p[1] >= z0, cz(z0));
  if (out.length) edge((p) => p[1] <= z1, cz(z1));
  return out;
}
const lowerBound = (A, v) => {
  let lo = 0, hi = A.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (A[m] < v) lo = m + 1;
    else hi = m;
  }
  return lo;
};
// is the ground flat (at 0) all over the box?
export function flatOver(x0, z0, x1, z1) {
  if (FLAT) return true;
  for (let i = Math.max(0, lowerBound(BX, x0) - 1); i < BX.length && BX[i - 1] <= x1 + 1e-6; i++) {
    for (let j = Math.max(0, lowerBound(BZ, z0) - 1); j < BZ.length && BZ[j - 1] <= z1 + 1e-6; j++) {
      const x = Math.max(x0, Math.min(x1, BX[i])), z = Math.max(z0, Math.min(z1, BZ[j]));
      if (heightAt(x, z) !== 0) return false;
    }
  }
  return heightAt(x0, z0) === 0 && heightAt(x1, z1) === 0 && heightAt(x0, z1) === 0 && heightAt(x1, z0) === 0;
}
// A polygon laid on the ground, lift above it: flat if the ground under it is, otherwise cut along
// the bends and every DRAPE metres, each piece triangulated and each vertex at its own height
export function drapePoly(B, r, lift, color) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of r) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  if (flatOver(x0, z0, x1, z1)) return B.poly(r, lift, color);
  const i0 = Math.max(0, lowerBound(BX, x0) - 1), j0 = Math.max(0, lowerBound(BZ, z0) - 1);
  for (let i = i0; i < BX.length - 1 && BX[i] < x1; i++) {
    for (let j = j0; j < BZ.length - 1 && BZ[j] < z1; j++) {
      const cell = clipRect(r, BX[i], BZ[j], BX[i + 1], BZ[j + 1]);
      if (cell.length < 3) continue;
      // (each half of the cell, either side of its fold, on its own)
      const fold = (p) => (p[0] - BX[i]) / (BX[i + 1] - BX[i]) - (p[1] - BZ[j]) / (BZ[j + 1] - BZ[j]);
      for (const piece of [clipHalf(cell, fold), clipHalf(cell, (p) => -fold(p))]) {
      if (piece.length < 3 || Math.abs(polyArea(piece)) < 1e-3) continue;
      const contour = piece.map(([x, z]) => new THREE.Vector2(x, z));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      for (const [a, b, c] of tris) {
        const A = piece[a], Bp = piece[b], C = piece[c];
        const cross = (Bp[0] - A[0]) * (C[1] - A[1]) - (Bp[1] - A[1]) * (C[0] - A[0]);
        const [P, Q] = cross > 0 ? [C, Bp] : [Bp, C];
        const pa = [A[0], heightAt(A[0], A[1]) + lift, A[1]], pb = [P[0], heightAt(P[0], P[1]) + lift, P[1]], pc = [Q[0], heightAt(Q[0], Q[1]) + lift, Q[1]];
        const ux = pb[0] - pa[0], uy = pb[1] - pa[1], uz = pb[2] - pa[2], vx = pc[0] - pa[0], vy = pc[1] - pa[1], vz = pc[2] - pa[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1;
        if (ny < 0) [nx, ny, nz] = [-nx, -ny, -nz];
        B.tri(pa, pb, pc, [nx / l, ny / l, nz / l], color);
      }
      }
    }
  }
}
// the part of a polygon where f (linear) is >= 0
function clipHalf(r, f) {
  const res = [];
  for (let i = 0; i < r.length; i++) {
    const P = r[i], Q = r[(i + 1) % r.length], a = f(P), b = f(Q);
    if (a >= 0) res.push(P);
    if ((a >= 0) !== (b >= 0)) {
      const t = a / (a - b);
      res.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]);
    }
  }
  return res;
}
// a wall along the ground from (x0, z0) to (x1, z1), y0 to y1 over it, in pieces that follow it
export function drapeWall(B, x0, z0, x1, z1, y0, y1, color, u0 = -1) {
  if (heightAt(x0, z0) === 0 && heightAt(x1, z1) === 0 && flatOver(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1))) return B.wall(x0, z0, x1, z1, y0, y1, color, u0);
  const ts = cutsAlong(x0, z0, x1, z1);
  const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1, n = [dz / L, 0, -dx / L];
  for (let k = 0; k < ts.length - 1; k++) {
    const ax = x0 + dx * ts[k], az = z0 + dz * ts[k], bx = x0 + dx * ts[k + 1], bz = z0 + dz * ts[k + 1];
    const ha = heightAt(ax, az), hb = heightAt(bx, bz);
    B.quad([bx, hb + y0, bz], [ax, ha + y0, az], [ax, ha + y1, az], [bx, hb + y1, bz], n, undefined, color);
  }
}

// a flat array [x, z, x, z, ...] as [[x, z], ...]
export const ring = (flat) => {
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
  return out;
};
export function inPoly(x, z, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if (zi > z !== zj > z && x < xi + ((z - zi) * (xj - xi)) / (zj - zi)) c = !c;
  }
  return c;
}
export const polyArea = (r) => {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const [x0, z0] = r[i], [x1, z1] = r[(i + 1) % r.length];
    a += x0 * z1 - x1 * z0;
  }
  return a / 2;
};
export function centroid(r) {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0; i < r.length; i++) {
    const [x0, z0] = r[i], [x1, z1] = r[(i + 1) % r.length];
    const f = x0 * z1 - x1 * z0;
    a += f;
    cx += (x0 + x1) * f;
    cz += (z0 + z1) * f;
  }
  if (Math.abs(a) < 1e-9) return r[0];
  return [cx / (3 * a), cz / (3 * a)];
}

// Delivery's restaurants: the city's own (CITY.restaurants)
const RESTAURANTS = CITY.restaurants;
const WALL_TINTS = [0xc98a6e, 0xd8c0a4, 0xc6c3bb, 0xe6d8c4, 0xb9775e, 0xe9e2d6, 0xa9a49c];
const TOWER_TINTS = [0x8aa0b4, 0x6e7c8c, 0x9aa7b0, 0x7c8a8a, 0xa39a8c];
const AWNING_COLORS = [0xe84a3a, 0xf5b81c, 0x2fb36b, 0x2f7fd4, 0x8a5cd0, 0xff7a2e, 0x1d2230];
// a few by name, in any of the cities: [wall tint, roof]
const NAMED = {
  // Bridge City
  'U.S. Steel Tower': [0x5a3a2c],
  'One PPG Place': [0x3e4a58, 'ppg'],
  'Two PPG Place': [0x3e4a58, 'ppg'],
  'Three PPG Place': [0x3e4a58, 'ppg'],
  'Four PPG Place': [0x3e4a58, 'ppg'],
  'Five PPG Place': [0x3e4a58, 'ppg'],
  'Gulf Tower': [0xd9c9a8, 'gulf'],
  'Fifth Avenue Place': [0x9fb0bf, 'mast'],
  'Highmark Place': [0x9fb0bf, 'mast'],
  'BNY Mellon Center': [0x8a8f96],
  'Tower at PNC Plaza': [0x7f98ab],
  'EQT Plaza': [0x7a7266],
  'Koppers Tower': [0xcbb79a, 'koppers'],
  'Grant Building': [0xd6cdbd],
  'Union Trust Building': [0xe4e0d6],
  'Allegheny County Courthouse': [0x9a8f80],
  'Pittsburgh City-County Building': [0xd8d2c4],
  'Frick Building': [0xd9d6cf],
  'K&L Gates Center': [0xa7b1ba],
  'William Penn Place': [0xb8bcc0],
  // Fog City
  'Transamerica Pyramid': [0xe8e4da, 'pyramid'],
  'Salesforce Tower': [0xa9b7c2, 'crown'],
  '555 California Street': [0x3d3433],
  'One Embarcadero Center': [0xd9d3c6],
  'Four Embarcadero Center': [0xd9d3c6],
  'Millennium Tower': [0x9fb3c2, 'mast'],
  '181 Fremont': [0x8ea2b2, 'mast'],
  'Russ Building': [0xd8cdb8, 'stepped'],
  'Fairmont Hotel': [0xe9e1cf],
  'Mark Hopkins Hotel': [0xe2d6bf, 'stepped'],
  'Palace Hotel': [0xd9c6a3],
  'Ferry Building': [0xe6dcc6, 'clock'],
  'City Hall': [0xe3ddd0, 'dome'],
  'Coit Tower': [0xe9e1cf, 'column'],
  'Ghirardelli Square': [0xa8644e, 'sign'],
  // Jet City
  'Space Needle': [0xe8e6df, 'needle'],
  'Columbia Center': [0x343c46, 'stepped'],
  'Seattle Municipal Tower': [0x4a5868],
  'Rainier Square Tower': [0x9fb3c2],
  '1201 Third Avenue': [0x8a9aa8, 'mast'],
  'Two Union Square': [0x6f8796],
  'Wells Fargo Center': [0x4f555c],
  'Russell Investments Center': [0x7f98ab],
  'Smith Tower': [0xeee6d4, 'cap'],
  'Amazon Doppler': [0x9aa7b0],
  'Westin Seattle': [0xe2d6bf],
  'Climate Pledge Arena': [0xcfd3d4, 'arena'],
  'Pike Place Market': [0xd6c3a0, 'market'],
  'The Spheres 1': [0x9fb8c4, 'sphere'],
  'The Spheres 2': [0x9fb8c4, 'sphere'],
  'The Spheres 3': [0x9fb8c4, 'sphere'],
};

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
export { windowTextures };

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
    // (one normal, or one for each corner)
    for (let k = 0; k < 4; k++) {
      const m = Array.isArray(n[0]) ? n[k] : n;
      this.nor.push(m[0], m[1], m[2]);
    }
    for (const t of uvs) this.uv.push(t[0], t[1]);
    if (color) {
      // (one color, or one for each corner)
      const each = Array.isArray(color);
      [a, b, c, d].forEach((p, k) => {
        const f = ao ? ao(p[0], p[1], p[2]) : 1, q = each ? color[k] : color;
        this.col.push(q.r * f, q.g * f, q.b * f);
      });
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // a triangle (counter-clockwise seen from the front)
  tri(a, b, c, n, color = null, uvs = null) {
    const base = this.pos.length / 3;
    for (const p of [a, b, c]) this.pos.push(p[0], p[1], p[2]);
    for (let k = 0; k < 3; k++) this.nor.push(n[0], n[1], n[2]);
    if (uvs) for (const t of uvs) this.uv.push(t[0], t[1]);
    else this.uv.push(0, 0, 0, 0, 0, 0);
    if (color) for (let k = 0; k < 3; k++) this.col.push(color.r, color.g, color.b);
    this.idx.push(base, base + 1, base + 2);
  }

  // a flat polygon ([[x, z], ...], either winding) facing up at height y
  poly(r, y, color = null) {
    const contour = r.map(([x, z]) => new THREE.Vector2(x, z));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const [i, j, k] of tris) {
      const A = r[i], B = r[j], C = r[k];
      // facing up is clockwise in (x, z)
      const cross = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
      const [p, q] = cross > 0 ? [C, B] : [B, C];
      this.tri([A[0], y, A[1]], [p[0], y, p[1]], [q[0], y, q[1]], [0, 1, 0], color);
    }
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

  // a wall from (x0, z0) to (x1, z1) between heights y0 and y1, facing to the right of that way
  // (out of a counter-clockwise ring). u0 >= 0: uvs in window cells, u0 its start along the ring
  wall(x0, z0, x1, z1, y0, y1, color = null, u0 = -1) {
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1;
    const n = [dz / L, 0, -dx / L];
    let uvs;
    if (u0 >= 0) {
      const a = u0 / (WIN_U * WIN_CELLS), b = (u0 + L) / (WIN_U * WIN_CELLS), v0 = y0 / (WIN_V * WIN_CELLS), v1 = y1 / (WIN_V * WIN_CELLS);
      uvs = [[b, v0], [a, v0], [a, v1], [b, v1]];
    }
    this.quad([x1, y0, z1], [x0, y0, z0], [x0, y1, z0], [x1, y1, z1], n, uvs, color);
  }

  // an axis-aligned box's four sides and top (no bottom). wallUV: uvs in window cells
  box(x0, y0, z0, x1, y1, z1, { wallUV = false, color = null, top = true } = {}) {
    const U = (m) => (wallUV ? m / (WIN_U * WIN_CELLS) : 0);
    const V = (m) => (wallUV ? m / (WIN_V * WIN_CELLS) : 0);
    const du = x1 - x0, dw = z1 - z0, h0 = V(y0), h1 = V(y1);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [[0, h0], [U(du), h0], [U(du), h1], [0, h1]], color);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [[0, h0], [U(du), h0], [U(du), h1], [0, h1]], color);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [[0, h0], [U(dw), h0], [U(dw), h1], [0, h1]], color);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [[0, h0], [U(dw), h0], [U(dw), h1], [0, h1]], color);
    if (top) this.flat(x0, z0, x1, z1, y1, color);
  }

  // a box turned to face (ux, uz) (unit): hl along that, hw across, from y0 up to y1 (sides and top)
  obox(cx, cz, ux, uz, hw, hl, y0, y1, color = null) {
    const vx = -uz, vz = ux; // across
    const c = (a, b) => [cx + ux * a + vx * b, cz + uz * a + vz * b];
    const r = [c(-hl, -hw), c(hl, -hw), c(hl, hw), c(-hl, hw)];
    if (polyArea(r) < 0) r.reverse();
    for (let i = 0; i < 4; i++) this.wall(r[i][0], r[i][1], r[(i + 1) % 4][0], r[(i + 1) % 4][1], y0, y1, color);
    this.poly(r, y1, color);
  }

  // a pyramid over a counter-clockwise ring at height y, up to apex (ax, ay, az)
  pyramid(r, y, ax, ay, az, color = null) {
    for (let i = 0; i < r.length; i++) {
      const [x0, z0] = r[i], [x1, z1] = r[(i + 1) % r.length];
      const ux = x0 - x1, uz = z0 - z1, vx = ax - x1, vy = ay - y, vz = az - z1;
      const nx = 0 * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - 0 * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      this.tri([x1, y, z1], [x0, y, z0], [ax, ay, az], [nx / l, ny / l, nz / l], color);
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

// A builder that files each quad and triangle into the chunk its middle falls in, so the result
// is one mesh per chunk rather than one for the whole city
export class ChunkedBuilder extends Builder {
  // size: how big a piece each mesh covers (bigger for scenery far off: fewer draw calls)
  constructor(size = CHUNK) {
    super();
    this.chunks = new Map();
    this.defaultColor = null;
    this.size = size;
  }

  at(x, z) {
    const k = this.size === CHUNK ? chunkKey(x, z) : `${Math.floor(x / this.size)},${Math.floor(z / this.size)}`;
    let b = this.chunks.get(k);
    if (!b) this.chunks.set(k, (b = new Builder()));
    return b;
  }

  quad(a, b, c, d, n, uvs, color = null) {
    let ao = this.ao;
    const L = this.root().lift;
    if (L) {
      // (raised onto its base: a building on a slope stands on its lowest corner)
      a = [a[0], a[1] + L, a[2]];
      b = [b[0], b[1] + L, b[2]];
      c = [c[0], c[1] + L, c[2]];
      d = [d[0], d[1] + L, d[2]];
      if (ao) ao = (x, y, z) => this.ao(x, y - L, z);
    }
    this.at((a[0] + b[0] + c[0] + d[0]) / 4, (a[2] + b[2] + c[2] + d[2]) / 4).quad(a, b, c, d, n, uvs, color || this.defaultColor, ao);
  }

  tri(a, b, c, n, color = null, uvs = null) {
    const L = this.root().lift;
    if (L) {
      a = [a[0], a[1] + L, a[2]];
      b = [b[0], b[1] + L, b[2]];
      c = [c[0], c[1] + L, c[2]];
    }
    this.at((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3).tri(a, b, c, n, color || this.defaultColor, uvs);
  }

  // (the builder itself, under any tinted views of it)
  root() {
    let b = this;
    while (!Object.prototype.hasOwnProperty.call(b, 'chunks')) b = Object.getPrototypeOf(b);
    return b;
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

// a quick lookup of which polygon (if any) holds a point: polygons filed by the cells their
// bounding boxes cover
export class PolyIndex {
  constructor(polys, cell = 24) {
    this.polys = polys;
    this.cell = cell;
    this.map = new Map();
    polys.forEach((r, i) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of r) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
      for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++) {
        for (let cz = Math.floor(z0 / cell); cz <= Math.floor(z1 / cell); cz++) {
          const k = cx * 100003 + cz;
          if (!this.map.has(k)) this.map.set(k, []);
          this.map.get(k).push(i);
        }
      }
    });
  }

  find(x, z) {
    const list = this.map.get(Math.floor(x / this.cell) * 100003 + Math.floor(z / this.cell));
    if (!list) return -1;
    for (const i of list) if (inPoly(x, z, this.polys[i])) return i;
    return -1;
  }
}

// ---------- the city ----------
export class City {
  constructor(scene, seed = 1) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.solids = []; // { x0, z0, x1, z1 (bounding box), kind, h, box } things the car can't drive through
    this.dynamic = []; // { box, kind } temporary ones (roadblocks), checked as well
    this.grid = new Map(); // cell key -> solids overlapping it
    this.spots = []; // delivery addresses: { x, z, dir: [dx, dz] along the kerb, normal: [nx, nz] toward the building, name, restaurant }
    this.alleys = []; // (the alleys are streets of their own here: roads.js)
    this.jumps = [];
    this.garages = [];
    this.landmarks = []; // { kind, x, z, name } for the minimap
    this.tanks = []; // rooftop water tanks: { x, z, y }
    const r = mulberry32(seed);
    this.r = r;

    this.land = MAP.land.map(ring);
    this.blocks = MAP.blocks.map(ring);
    this.landIndex = new PolyIndex(this.land, 64);
    this.blockIndex = new PolyIndex(this.blocks, 24);
    // park polygons, for the minimap and the dust: the parks, and the grass along the rivers
    this.parks = [...MAP.parks.map((p) => ring(p.r)), ...MAP.riverside.map(ring)];
    this.plazas = MAP.plazas.map(ring); // the paved open ground in the blocks
    this.beach = (MAP.beach || []).map(ring); // the sand, where there's a beach
    this.beachIndex = new PolyIndex(this.beach, 32);
    // the lanes, ramps and lots drawn on the blocks (backdrop.js): 4 m cells they cover, so no tree
    // or lamp is planted in one
    this.paved = new Set();
    const pave = (x, z) => this.paved.add(`${Math.floor(x / 4)},${Math.floor(z / 4)}`);
    for (const [hw, , f] of MAP.inroads) {
      for (let i = 2; i + 1 < f.length; i += 2) {
        const ax = f[i - 2], az = f[i - 1], bx = f[i], bz = f[i + 1], L = Math.hypot(bx - ax, bz - az) || 1;
        const nx = -(bz - az) / L, nz = (bx - ax) / L;
        for (let s = 0; s <= L; s += 2) for (let o = -hw - 1; o <= hw + 1; o += 2) pave(ax + ((bx - ax) * s) / L + nx * o, az + ((bz - az) * s) / L + nz * o);
      }
    }
    for (const f of MAP.inlots) {
      const rr = ring(f);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of rr) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
      for (let x = x0; x <= x1; x += 2) for (let z = z0; z <= z1; z += 2) if (inPoly(x, z, rr)) pave(x, z);
    }
    this.parkIndex = new PolyIndex(this.parks, 32);

    const tex = windowTextures();
    // every wall shares one material: the tint is in the vertex colours, multiplying the windows
    this.wallMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex.map, emissiveMap: tex.emissiveMap, emissive: 0x000000 });
    addLamp(this.wallMat, 0xffffff);
    const wallB = new ChunkedBuilder(); // building walls (windowed)
    const solidB = new ChunkedBuilder(); // roofs, rooftop clutter, awnings, the landmarks: plain colours that cast shadows
    wallB.ao = solidB.ao = (x, y) => groundAO(y);
    const surfB = new ChunkedBuilder(); // sidewalks, kerbs and grass: they take shadows but don't cast them
    const marks = new ChunkedBuilder(); // the paint on the roads
    this.solidB = solidB;
    const roofs = solidB.tinted(0x6d727a);
    const clutter = solidB.tinted(0x9aa0a8);
    this.clutter = clutter;
    const awnings = solidB.tinted(null);
    const ground = surfB.tinted(null);
    const lm = solidB.tinted(null);
    const signs = [];
    const trees = [];
    const lamps = [];

    // the street: asphalt over all the dry land (one mesh: a single big polygon, a hair under the
    // ground's level where it's flat), and over the hills a mesh of cells laid on them
    const asphalt = new Builder();
    const asphaltC = new THREE.Color(0x55585f);
    for (const L of this.land) asphalt.poly(L, FLAT ? 0 : -0.05, asphaltC);
    this.buildHillStreets(asphalt, asphaltC);
    const roadMesh = new THREE.Mesh(asphalt.geometry(), worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.34));
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    // the blocks: sidewalk a kerb's height up, with the kerb round the edge
    const pavement = new THREE.Color(0xc4c2bc), kerb = new THREE.Color(0xb3b1ab);
    for (const b of this.blocks) {
      drapePoly(ground, b, CURB, pavement);
      for (let i = 0; i < b.length; i++) {
        const [x0, z0] = b[i], [x1, z1] = b[(i + 1) % b.length];
        drapeWall(ground, x0, z0, x1, z1, -0.6, CURB, kerb);
      }
    }
    // the parks: grass on top
    const grassC = new THREE.Color(0x6fae55);
    for (const p of this.parks) drapePoly(ground, p, CURB + 0.06, grassC);
    const plazaC = new THREE.Color(this.beach.length ? 0xd9ccb4 : 0xb9ab94); // (paler by the beach)
    for (const p of this.plazas) drapePoly(ground, p, CURB + 0.04, plazaC);
    // the beach: sand from the promenade down to the water
    const sandC = new THREE.Color(0xeedcae);
    for (const p of this.beach) drapePoly(ground, p, CURB + 0.05, sandC);

    // the walls along the water, and the barrier round the edge of town
    this.buildEdges(ground, solidB);
    // the Parkway and the ramps over the Point, up on their piers
    this.buildRamps(solidB);
    // the buildings
    this.buildBuildings(wallB, roofs, clutter, lm, r);
    // street paint, lamps and trees, addresses
    this.paintStreets(marks);
    this.streetFurniture(trees, lamps, r);
    this.plantParks(trees, r);
    this.plantPlazas(trees, r);
    this.addAddresses(awnings, signs, r);
    this.buildManholes();

    wallB.meshes(this.group, this.wallMat);
    solidB.meshes(this.group, new THREE.MeshLambertMaterial({ vertexColors: true }));
    surfB.meshes(this.group, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.34), { shadow: false, receive: true });
    const markMat = worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0.6); // (worn paint)
    marks.meshes(this.group, markMat, { shadow: false, receive: true });
    this.buildSigns(signs);
    this.buildTrees(trees);
    this.buildLamps(lamps);
    // contact shadows under the trees and lamps
    this.blobs = new Blobs(this.group, trees.length + lamps.length, 0.36);
    const up = new THREE.Vector3(0, 1, 0);
    for (const t of trees) this.blobs.add(t.x, t.y, t.z, (t.palm ? 2.4 : 3.6) * t.s, (t.palm ? 2.4 : 3.6) * t.s, 0, normalAt(t.x, t.z, new THREE.Vector3()));
    for (const l of lamps) this.blobs.add(l.x, heightAt(l.x, l.z) + CURB, l.z, 1.0, 1.0, 0, normalAt(l.x, l.z, new THREE.Vector3()));
    this.blobs.end();
    this.buildTanks();
  }

  // the street over the hills: a cell of asphalt between each pair of bends each way, wherever
  // any corner of it is off the flat (and all of it's on the land); the flat polygon under it
  // carries on everywhere else
  buildHillStreets(B, color) {
    for (let i = 0; i < BX.length - 1; i++) {
      for (let j = 0; j < BZ.length - 1; j++) {
        const x0 = BX[i], x1 = BX[i + 1], z0 = BZ[j], z1 = BZ[j + 1];
        const h00 = heightAt(x0, z0), h10 = heightAt(x1, z0), h11 = heightAt(x1, z1), h01 = heightAt(x0, z1);
        if (!(h00 || h10 || h11 || h01)) continue;
        if (!this.onLand(x0, z0) || !this.onLand(x1, z0) || !this.onLand(x1, z1) || !this.onLand(x0, z1)) continue;
        const a = [x0, h00, z0], b = [x1, h10, z0], c = [x1, h11, z1], d = [x0, h01, z1];
        // (facing up is clockwise in (x, z): a d c, a c b)
        for (const [p, q, r] of [[a, d, c], [a, c, b]]) {
          const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
          const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
          B.tri(p, q, r, [nx / l, ny / l, nz / l], color);
        }
      }
    }
  }

  // ---------- the edges: the waterfront and the barrier round town ----------
  buildEdges(ground, solidB) {
    const stone = new THREE.Color(0x9c958a), wallTop = new THREE.Color(0xb8b2a6), sandC = new THREE.Color(0xeedcae);
    const stripes = (CITY.stripes || [0xf2b01e, 0x26282c]).map((c) => new THREE.Color(c)); // (the city's colours)
    const onArea = (x, z) => {
      // is (x, z) on the play area's outline (rather than a riverbank)?
      for (let i = 0; i < AREA.length; i++) {
        const [ax, az] = AREA[i], [bx, bz] = AREA[(i + 1) % AREA.length];
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) < 3) return true;
      }
      return false;
    };
    this.bankSegs = []; // [x0, z0, x1, z1] the riverbank, for the minimap and the bridges
    // (a bridge's strip of land: bridges.js gives it its edges)
    const onBridge = (x, z) => (MAP.bridges || []).some((d) => {
      const L = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]), ux = (d.b[0] - d.a[0]) / L, uz = (d.b[1] - d.a[1]) / L;
      const u = (x - d.a[0]) * ux + (z - d.a[1]) * uz, v = -(x - d.a[0]) * uz + (z - d.a[1]) * ux;
      return u > -5 && u < L + 5 && Math.abs(v) < d.hw + 0.5;
    });
    let stripe = 0;
    for (const L of this.land) {
      if (polyArea(L) < 0) L.reverse();
      const [lcx, lcz] = centroid(L);
      if (onBridge(lcx, lcz)) continue;
      // (in pieces of 6 m at most, so the gaps for the bridges come out the right size)
      const pieces = [];
      for (let i = 0; i < L.length; i++) {
        const [xa, za] = L[i], [xb, zb] = L[(i + 1) % L.length];
        const n = Math.max(1, Math.ceil(Math.hypot(xb - xa, zb - za) / 6));
        for (let k = 0; k < n; k++) pieces.push([xa + ((xb - xa) * k) / n, za + ((zb - za) * k) / n, xa + ((xb - xa) * (k + 1)) / n, za + ((zb - za) * (k + 1)) / n]);
      }
      for (const [x0, z0, x1, z1] of pieces) {
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 0.1) continue;
        const ux = (x1 - x0) / len, uz = (z1 - z0) / len, nx = uz, nz = -ux; // out of the land
        const mx0 = (x0 + x1) / 2, mz0 = (z0 + z1) / 2;
        // (where another piece of land carries on from this one, a bridge: no edge at all)
        if (this.landIndex.find(mx0 + nx * 1.0, mz0 + nz * 1.0) >= 0) continue;
        // (nor anywhere across a bridge's whole width, where it leaves the bank)
        if (onBridge(mx0, mz0)) continue;
        const east = onArea(mx0, mz0);
        if (!east && this.beach.length && this.beachIndex.find(mx0 - nx * 2, mz0 - nz * 2) >= 0) {
          // the beach: the sand runs on down into the water, and you can drive right in
          const o = 9, sy = WATER_Y - 0.8;
          ground.face([x0, CURB + 0.05, z0], [x1, CURB + 0.05, z1], [x1 + nx * o, sy, z1 + nz * o], [x0 + nx * o, sy, z0 + nz * o], [nx, 1, nz], sandC);
          continue;
        }
        // (where a bridge leaves the bank: no wall, and the bridge's own deck carries on out)
        if (!east && atBridgeFoot((x0 + x1) / 2, (z0 + z1) / 2, 0)) {
          drapeWall(ground, x0, z0, x1, z1, WATER_Y - 1, 0, stone);
          continue;
        }
        if (!east) {
          // the bank face, straight down to below the water
          drapeWall(ground, x0, z0, x1, z1, WATER_Y - 1, 0, stone);
          this.bankSegs.push([x0, z0, x1, z1]);
        }
        // a wall along the top: stone on the river; round the edge of town a tall barrier in
        // the city's two colours in stripes, 3 m each
        const h = east ? BARRIER_H : BANK_WALL, t = east ? 0.6 : 0.45;
        const parts = east ? Math.max(1, Math.round(len / 3)) : 1;
        for (let k = 0; k < parts; k++) {
          const pa = k / parts, pb = (k + 1) / parts;
          const sx0 = x0 + (x1 - x0) * pa, sz0 = z0 + (z1 - z0) * pa, sx1 = x0 + (x1 - x0) * pb, sz1 = z0 + (z1 - z0) * pb;
          const c = east ? stripes[stripe++ % 2] : wallTop;
          // its outer face flush with the bank, the inner one t in
          const ax = sx0 - nx * t, az = sz0 - nz * t, bx = sx1 - nx * t, bz = sz1 - nz * t;
          // (stood on the ground at each end: past Van Ness it climbs the hill)
          const g0 = heightAt(sx0, sz0), g1 = heightAt(sx1, sz1);
          solidB.quad([sx1, g1 - 0.5, sz1], [sx0, g0 - 0.5, sz0], [sx0, g0 + h, sz0], [sx1, g1 + h, sz1], [nx, 0, nz], undefined, c);
          solidB.quad([ax, g0 - 0.5, az], [bx, g1 - 0.5, bz], [bx, g1 + h, bz], [ax, g0 + h, az], [-nx, 0, -nz], undefined, c);
          solidB.quad([sx1, g1 + h, sz1], [sx0, g0 + h, sz0], [ax, g0 + h, az], [bx, g1 + h, bz], [0, 1, 0], undefined, c);
        }
        // its collision: a turned box along the segment (a little long, so the joints are closed)
        const mx = (x0 + x1) / 2 - (nx * t) / 2, mz = (z0 + z1) / 2 - (nz * t) / 2;
        this.addSolidRotated(mx, mz, t / 2 + 0.05, len / 2 + 0.3, Math.atan2(ux, uz), 'wall', h + 0.4);
      }
    }
  }

  // ---------- buildings ----------
  buildBuildings(wallB, roofs, clutter, lm, r) {
    const walls = WALL_TINTS.map((c) => wallB.tinted(c));
    const towers = TOWER_TINTS.map((c) => wallB.tinted(c));
    const roofC = new THREE.Color(0x6d727a), parapetC = new THREE.Color(0x8a8f96), roofLight = new THREE.Color(0xd6d2c8);
    MAP.buildings.forEach((b, bi) => {
      const name = b.n !== undefined ? MAP.names[b.n] : null;
      const named = name && NAMED[name];
      const tall = b.h > 70;
      const pal = tall ? towers : walls;
      const own = b.t !== undefined ? wallB.tinted(b.t) : null, theirs = named ? wallB.tinted(named[0]) : null;
      const tint = (CITY.tintFirst ? own || theirs : theirs || own) || pal[Math.floor(hash2(bi, 7, 3) * pal.length)]; // (in some cities the building's own colour wins)
      const rings = b.r.map(ring);
      if (b.k === 'hidden') {
        // (a stadium's outside: the backdrop draws it, this keeps you out)
        for (const rc of b.c) for (const c of rc) this.addSolidPoly(ring(c), 'building', b.h);
        return;
      }
      // it stands on the lowest of the ground under it (its walls carry on down into the slope), and
      // its height counts from the highest: on a hillside the uphill face is still its full height,
      // not a stub, and the downhill one is that much taller
      const [base, peak] = this.baseOf(rings[0], true);
      const rise = peak - base;
      wallB.lift = lm.root().lift = base;
      this.lift = base;
      // what's drawn: its parts if it has them (towers with setbacks), otherwise its footprint
      const pieces = b.p ? b.p.map((p) => ({ r: ring(p.r), h: p.h + rise, m: p.m > 0 ? p.m + rise : 0 })) : rings.map((rr) => ({ r: rr, h: b.h + rise, m: 0 }));
      if (b.p) {
        // (parts that all start above the ground: the footprint carries up to the lowest)
        const low = Math.min(...b.p.map((p) => p.m));
        if (low > 0) for (const rr of rings) pieces.push({ r: rr, h: low + rise, m: 0 });
      }
      const top = Math.max(...pieces.map((p) => p.h));
      for (const pc of pieces) {
        const rr = polyArea(pc.r) < 0 ? [...pc.r].reverse() : pc.r;
        const y0 = pc.m > 0 ? pc.m : -0.8, y1 = pc.h + CURB;
        if (named?.[1] === 'needle') {
          this.needle(rr, y0, lm, named[0]);
          continue;
        }
        if (named?.[1] === 'pyramid' && pc.h === top) {
          // (the Pyramid: its walls lean in all the way up, to a spire)
          const ap = this.taper(rr, y0, y1, 0.12, lm, named[0]);
          const [cx, cz] = centroid(rr);
          lm.pyramid(ap, y1, cx, y1 + 45, cz, new THREE.Color(named[0]));
          continue;
        }
        let u = 0;
        for (let i = 0; i < rr.length; i++) {
          const [x0, z0] = rr[i], [x1, z1] = rr[(i + 1) % rr.length];
          if (named?.[1] === 'column' || named?.[1] === 'sphere' || named?.[1] === 'arena') lm.wall(x0, z0, x1, z1, y0, y1, new THREE.Color(named[0])); // (plain stone: no office windows)
          else tint.wall(x0, z0, x1, z1, y0, y1, null, u);
          u += Math.hypot(x1 - x0, z1 - z0);
        }
        const kind = pc.h === top ? named?.[1] : null;
        if (kind === 'ppg') this.ppgTop(rr, y1, lm);
        else if (kind === 'gulf') this.steppedTop(rr, y1, lm, 0xd9c9a8, 4, 9);
        else if (kind === 'koppers') this.steppedTop(rr, y1, lm, 0x5e7f6a, 2, 10);
        else if (kind === 'mast') this.mastTop(rr, y1, lm);
        else if (kind === 'stepped') this.steppedTop(rr, y1, lm, named[0], 3, 8);
        else if (kind === 'crown') {
          // (Salesforce: the top rounds in, a lit crown)
          let cur = rr, y = y1;
          for (const [f, dh] of [[0.93, 6], [0.82, 6], [0.62, 6], [0.3, 4]]) {
            cur = this.taper(cur, y, y + dh, f, lm, 0xcfd8de, rr); // (each step in on the last)
            y += dh;
          }
          lm.poly(cur, y, new THREE.Color(0xcfd8de));
        } else if (kind === 'clock') {
          // (the Ferry Building: a clock tower over the middle of the long hall)
          roofs.poly(rr, y1, new THREE.Color(0x8a6e5a));
          const [cx, cz] = centroid(rr), w = 5;
          lm.box(cx - w, y1 - 1, cz - w, cx + w, y1 + 50, cz + w, { color: new THREE.Color(named[0]) });
          lm.box(cx - w - 0.3, y1 + 40, cz - w - 0.3, cx + w + 0.3, y1 + 44, cz + w + 0.3, { color: new THREE.Color(0xf4efe2) });
          lm.pyramid([[cx - w, cz - w], [cx + w, cz - w], [cx + w, cz + w], [cx - w, cz + w]], y1 + 50, cx, y1 + 62, cz, new THREE.Color(0x8a6e5a));
          this.landmarks.push({ kind: 'tower', x: cx, z: cz, name });
        } else if (kind === 'dome') {
          // (City Hall: a drum and a dome over the middle, a lantern on top)
          roofs.poly(rr, y1, roofC);
          const [cx, cz] = centroid(rr), R = 11, n = 16;
          const circ = (r) => Array.from({ length: n }, (_, k) => [cx + r * Math.cos((-2 * Math.PI * k) / n), cz + r * Math.sin((-2 * Math.PI * k) / n)]);
          const gold = new THREE.Color(0xc9a64a);
          let ring0 = circ(R), y = y1;
          this.taper(ring0, y, y + 14, 1, lm, named[0]);
          y += 14;
          for (let k = 1; k <= 5; k++) {
            const a0 = ((k - 1) / 5) * (Math.PI / 2), a1 = (k / 5) * (Math.PI / 2);
            const next = circ(R * Math.cos(a1));
            this.taper(ring0, y, y1 + 14 + R * 1.3 * Math.sin(a1), Math.cos(a1) / Math.cos(a0), lm, k > 3 ? 0xc9a64a : 0xbfc7b8);
            ring0 = next;
            y = y1 + 14 + R * 1.3 * Math.sin(a1);
          }
          lm.box(cx - 1.5, y, cz - 1.5, cx + 1.5, y + 8, cz + 1.5, { color: gold });
          lm.pyramid([[cx - 1.6, cz - 1.6], [cx + 1.6, cz - 1.6], [cx + 1.6, cz + 1.6], [cx - 1.6, cz + 1.6]], y + 8, cx, y + 12, cz, gold);
        } else if (kind === 'column') {
          // (Coit Tower: a flared cap of arched windows on its fluted column)
          this.taper(rr, y1, y1 + 4, 1.12, lm, named[0]);
          const [cx, cz] = centroid(rr), cap = rr.map(([x, z]) => [cx + (x - cx) * 1.12, cz + (z - cz) * 1.12]);
          lm.poly(cap, y1 + 4, new THREE.Color(0xd8d0bd));
          this.landmarks.push({ kind: 'tower', x: cx, z: cz, name });
        } else if (kind === 'cap') {
          // (Smith Tower: its pyramid cap, the lantern at the tip)
          const [cx, cz] = centroid(rr);
          lm.pyramid(rr, y1, cx, y1 + 24, cz, new THREE.Color(0xdcd6c4));
          lm.box(cx - 0.3, y1 + 23, cz - 0.3, cx + 0.3, y1 + 30, cz + 0.3, { color: new THREE.Color(0xd0d4d8) });
          this.landmarks.push({ kind: 'tower', x: cx, z: cz, name });
        } else if (kind === 'sphere') {
          // (the Spheres: a glass dome straight up from the ground)
          const [cx, cz] = centroid(rr), R = Math.max(...rr.map(([x, z]) => Math.hypot(x - cx, z - cz)));
          let cur = rr, y = y1;
          for (let k = 1; k <= 6; k++) {
            const a0 = ((k - 1) / 6) * (Math.PI / 2), a1 = (k / 6) * (Math.PI / 2);
            const y2 = y1 + R * 0.9 * Math.sin(a1);
            cur = this.taper(cur, y, y2, k === 6 ? 0.01 : Math.cos(a1) / Math.cos(a0), lm, 0x9fb8c4);
            y = y2;
          }
        } else if (kind === 'arena') {
          // (Climate Pledge: its broad roof swooping up from the eaves)
          const ridge = this.taper(rr, y1, y1 + 7, 0.7, lm, 0xb8c0c4);
          lm.poly(ridge, y1 + 7, new THREE.Color(0xb8c0c4));
        } else if (kind === 'market') {
          // (Pike Place Market: the red sign and clock, facing up Pike Street)
          roofs.poly(rr, y1, roofC);
          let ex = -Infinity, z0 = Infinity;
          for (const [x, z] of rr) {
            ex = Math.max(ex, -x);
            z0 = Math.min(z0, z);
          }
          const x = -ex + 1; // (its east edge: x is west)
          lm.box(x - 0.3, y1, z0 + 2, x + 0.3, y1 + 5, z0 + 26, { color: new THREE.Color(0xc8302a) });
          lm.box(x - 0.35, y1 + 5, z0 + 11, x + 0.35, y1 + 11, z0 + 17, { color: new THREE.Color(0xf4efe2) });
          const [mx, mz] = centroid(rr);
          this.landmarks.push({ kind: 'tower', x: mx, z: mz, name });
        } else if (kind === 'sign') {
          // (Ghirardelli: its big sign on the roof)
          roofs.poly(rr, y1, roofC);
          const [cx, cz] = centroid(rr);
          lm.box(cx - 14, y1, cz - 0.3, cx + 14, y1 + 5, cz + 0.3, { color: new THREE.Color(0xf4efe2) });
        }
        else {
          roofs.poly(rr, y1, CITY.lightRoofs && pc.h < 30 ? roofLight : roofC); // (in a sunny city, low ones roofed pale against the sun)
          // a parapet round the roof of anything taller than a few storeys
          if (pc.h > 14) {
            for (let i = 0; i < rr.length; i++) {
              const [x0, z0] = rr[i], [x1, z1] = rr[(i + 1) % rr.length];
              roofs.wall(x0, z0, x1, z1, y1, y1 + 0.7, parapetC);
            }
          }
          // rooftop clutter: a few AC units, and now and then a water tank on legs
          if (pc.h > 10 && pc.h < 90 && Math.abs(polyArea(rr)) > 120) this.roofClutter(rr, y1, clutter, r);
        }
      }
      wallB.lift = lm.root().lift = 0;
      this.lift = 0;
      // collisions: each convex piece of each footprint
      for (const rc of b.c) for (const c of rc) this.addSolidPoly(ring(c), 'building', peak + b.h);
      if (name && b.h > 150) {
        const [x, z] = centroid(rings[0]);
        this.landmarks.push({ kind: 'tower', x, z, name });
      }
    });
  }

  roofClutter(rr, y, clutter, r) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of rr) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    const n = Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      const ax = x0 + r() * (x1 - x0), az = z0 + r() * (z1 - z0);
      if (!inPoly(ax, az, rr) || !inPoly(ax + 1.6, az + 1.2, rr) || !inPoly(ax + 1.6, az, rr) || !inPoly(ax, az + 1.2, rr)) continue;
      clutter.box(ax, y, az, ax + 1.6, y + 1.0 + r() * 0.4, az + 1.2);
    }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (r() < 0.25 && CITY.tanks !== false && inPoly(cx, cz, rr)) this.tanks.push({ x: cx + (r() - 0.5) * 2, z: cz + (r() - 0.5) * 2, y: y + (this.lift || 0) });
  }

  // PPG Place: dark glass, its roofline a crown of glass spires
  ppgTop(rr, y, lm) {
    const glass = new THREE.Color(0x3e4a58);
    lm.poly(rr, y, glass);
    for (let i = 0; i < rr.length; i++) {
      const [x0, z0] = rr[i], [x1, z1] = rr[(i + 1) % rr.length];
      const L = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(L / 6));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
        const s = 1.1, sq = [[x - s, z - s], [x + s, z - s], [x + s, z + s], [x - s, z + s]];
        lm.pyramid(sq, y, x, y + 5 + (k % 2) * 3, z, glass);
      }
      const s = 1.6, sq = [[x0 - s, z0 - s], [x0 + s, z0 - s], [x0 + s, z0 + s], [x0 - s, z0 + s]];
      lm.pyramid(sq, y, x0, y + 12, z0, glass);
    }
  }

  // a stepped pyramid roof (the Gulf Tower's, after the Mausoleum at Halicarnassus)
  steppedTop(rr, y, lm, hex, steps, rise) {
    const c = new THREE.Color(hex);
    const [cx, cz] = centroid(rr);
    let h = y, cur = rr;
    for (let k = 0; k < steps; k++) {
      const f = 1 - (k + 1) / (steps + 1.5);
      const next = rr.map(([x, z]) => [cx + (x - cx) * f, cz + (z - cz) * f]);
      const hh = h + rise / steps;
      for (let i = 0; i < cur.length; i++) {
        const [x0, z0] = cur[i], [x1, z1] = cur[(i + 1) % cur.length];
        lm.wall(x0, z0, x1, z1, h, hh, c);
      }
      // the ledge between this step and the next
      for (let i = 0; i < cur.length; i++) {
        const a = cur[i], b = cur[(i + 1) % cur.length], A = next[i], B = next[(i + 1) % cur.length];
        lm.quad([b[0], hh, b[1]], [a[0], hh, a[1]], [A[0], hh, A[1]], [B[0], hh, B[1]], [0, 1, 0], undefined, c);
      }
      h = hh;
      cur = next;
    }
    lm.pyramid(cur, h, cx, h + rise * 0.6, cz, c);
  }

  // walls from ring rr at y0, leaning in to the ring scaled by f about its middle (of `about`, if
  // given) at y1; returns the top ring
  taper(rr, y0, y1, f, lm, hex, about = rr) {
    const c = new THREE.Color(hex);
    const [cx, cz] = centroid(about);
    const top = rr.map(([x, z]) => [cx + (x - cx) * f, cz + (z - cz) * f]);
    for (let i = 0; i < rr.length; i++) {
      const a = rr[i], b = rr[(i + 1) % rr.length], A = top[i], B = top[(i + 1) % rr.length];
      const ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez) || 1;
      // (outward, tipped up by the lean)
      const nx = ez / L, nz = -ex / L, lean = Math.hypot((a[0] + b[0]) / 2 - (A[0] + B[0]) / 2, (a[1] + b[1]) / 2 - (A[1] + B[1]) / 2) / Math.max(0.01, y1 - y0);
      const k = 1 / Math.hypot(1, lean), up = f > 1 ? -1 : 1; // (flaring out tips it down)
      lm.quad([b[0], y0, b[1]], [a[0], y0, a[1]], [A[0], y1, A[1]], [B[0], y1, B[1]], [nx * k, up * lean * k, nz * k], undefined, c);
    }
    return top;
  }

  // the Space Needle: three legs' worth of shaft pinched at the waist, the saucer, its roof and spire
  needle(rr, y0, lm, hex) {
    const waist = this.taper(rr, y0, 62, 0.5, lm, hex, rr);
    const neck = this.taper(waist, 62, 146, 1.3, lm, hex, rr);
    const under = this.taper(neck, 146, 153, 4.6, lm, 0xd8d6cf, rr);
    const rim = this.taper(under, 153, 157, 1.04, lm, 0x5f6f7a, rr);
    const roof = this.taper(rim, 157, 161, 0.45, lm, 0xf2f0ea, rr);
    lm.poly(roof, 161, new THREE.Color(0xf2f0ea));
    const [cx, cz] = centroid(rr);
    lm.box(cx - 0.7, 161, cz - 0.7, cx + 0.7, 168, cz + 0.7, { color: new THREE.Color(0xe0ddd5) });
    lm.box(cx - 0.25, 168, cz - 0.25, cx + 0.25, 184, cz + 0.25, { color: new THREE.Color(0xe0ddd5) });
    this.landmarks.push({ kind: 'tower', x: cx, z: cz, name: 'Space Needle' });
  }

  // a glass pyramid with a mast (Fifth Avenue Place)
  mastTop(rr, y, lm) {
    const [cx, cz] = centroid(rr);
    lm.pyramid(rr, y, cx, y + 18, cz, new THREE.Color(0x9fb0bf));
    lm.box(cx - 0.4, y + 18, cz - 0.4, cx + 0.4, y + 52, cz + 0.4, { color: new THREE.Color(0xd0d4d8) });
  }

  // ---------- collisions ----------
  addSolid(x0, z0, x1, z1, kind, h = 30) {
    const s = { x0, z0, x1, z1, kind, h, box: { x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: (x1 - x0) / 2, hl: (z1 - z0) / 2, rot: 0 } };
    // the small things (trees, lamps, walls) only reach their own height, so a car flying over
    // them sails clear; buildings stand all the way up
    if (SHORT_SOLIDS.has(kind)) {
      s.y0 = -1e9;
      s.y1 = this.groundAt(s.box.x, s.box.z) + h;
    }
    this.file(s);
    return s;
  }

  file(s) {
    this.solids.push(s);
    for (let cx = Math.floor(s.x0 / CELL); cx <= Math.floor(s.x1 / CELL); cx++) {
      for (let cz = Math.floor(s.z0 / CELL); cz <= Math.floor(s.z1 / CELL); cz++) {
        const k = `${cx},${cz}`;
        if (!this.grid.has(k)) this.grid.set(k, []);
        this.grid.get(k).push(s);
      }
    }
  }

  // a box turned to yaw rot (forward along (sin rot, cos rot)): hw across, hl along
  addSolidRotated(x, z, hw, hl, rot, kind, h = 30) {
    const c = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
    const ex = hw * c + hl * sn, ez = hw * sn + hl * c;
    const s = this.addSolid(x - ex, z - ez, x + ex, z + ez, kind, h);
    Object.assign(s.box, { hw, hl, rot });
    return s;
  }

  // a convex polygon ([[x, z], ...]), for a piece of a building's footprint
  addSolidPoly(r, kind, h = 30) {
    if (polyArea(r) < 0) r = [...r].reverse();
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of r) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    const poly = r.flat();
    // its edges' outward normals (the separating axes)
    const axes = [];
    for (let i = 0; i < r.length; i++) {
      const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], L = Math.hypot(bx - ax, bz - az) || 1;
      axes.push((bz - az) / L, -(bx - ax) / L);
    }
    const s = { x0, z0, x1, z1, kind, h, box: { x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: (x1 - x0) / 2, hl: (z1 - z0) / 2, rot: 0, poly, axes } };
    this.file(s);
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
    for (const s of this.dynamic) if (Math.abs(s.box.x - x) < reach + 4 && Math.abs(s.box.z - z) < reach + 4) out.push(s);
    return out;
  }

  // can you see from (ax, az) to (bx, bz) without a building in the way?
  lineOfSight(ax, az, bx, bz, by = null) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 4), y = by === null ? null : by + 1;
    for (let k = 1; k < n; k++) {
      const t = k / n;
      if (this.insideBuilding(ax + (bx - ax) * t, az + (bz - az) * t, 0, y)) return false;
    }
    return true;
  }

  // is (x, z) inside a building (or within pad of one)?
  // a tree or a lamp already standing within d of (x, z)? (so no two grow out of each other)
  crowded(x, z, d) {
    const list = this.grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (list) for (const s of list) if ((s.kind === 'tree' || s.kind === 'lamp') && Math.abs(s.box.x - x) < d && Math.abs(s.box.z - z) < d) return true;
    // (one just over a cell's edge)
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (const [ox, oz] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) {
      const fx = Math.floor((x + ox * d) / CELL), fz = Math.floor((z + oz * d) / CELL);
      if (fx === cx && fz === cz) continue;
      const near = this.grid.get(`${fx},${fz}`);
      if (near) for (const s of near) if ((s.kind === 'tree' || s.kind === 'lamp') && Math.abs(s.box.x - x) < d && Math.abs(s.box.z - z) < d) return true;
    }
    return false;
  }

  insideBuilding(x, z, pad = 0.5, y = null) {
    const list = this.grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (!list) return false;
    for (const s of list) {
      if (s.kind !== 'building' || (y !== null && y > s.h + 0.5)) continue;
      if (x < s.x0 - pad || x > s.x1 + pad || z < s.z0 - pad || z > s.z1 + pad) continue;
      const b = s.box;
      if (!b.poly) return true;
      // inside a convex polygon (grown by pad): on the inside of every edge
      let out = -Infinity;
      for (let i = 0; i < b.poly.length; i += 2) out = Math.max(out, (x - b.poly[i]) * b.axes[i] + (z - b.poly[i + 1]) * b.axes[i + 1]);
      if (out < pad) return true;
    }
    return false;
  }

  // ---------- the ground ----------
  onLand(x, z) {
    return this.landIndex.find(x, z) >= 0;
  }

  // on a block (the sidewalk), rather than the street?
  onBlock(x, z) {
    return this.blockIndex.find(x, z) >= 0;
  }

  onRoad(x, z) {
    return this.onLand(x, z) && !this.onBlock(x, z);
  }

  isPaved(x, z) {
    return this.paved.has(`${Math.floor(x / 4)},${Math.floor(z / 4)}`);
  }

  inPark(x, z) {
    return this.parkIndex.find(x, z) >= 0;
  }

  // the surface height: the street, a kerb above it on the blocks, the river below the land
  groundAt(x, z) {
    const a = this.areaAt(x, z);
    if (a) return a.height(x, z);
    if (!this.onLand(x, z)) return WATER_Y - 2; // (in the bay)
    return heightAt(x, z) + (this.onBlock(x, z) ? CURB : 0);
  }

  // the lowest of the ground under a footprint (its corners, and the bends inside it)
  // (with both: [lowest, highest])
  baseOf(r, both = false) {
    let hi = -Infinity, lo = Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of r) {
      lo = Math.min(lo, heightAt(x, z));
      hi = Math.max(hi, heightAt(x, z));
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    for (let x = x0; x <= x1; x += 4) for (let z = z0; z <= z1; z += 4) if (inPoly(x, z, r)) {
      const h = heightAt(x, z);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    return both ? [lo, hi] : lo;
  }

  // Places with ground of their own: { x0, z0, x1, z1, height(x, z), contains?(x, z) }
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

  groundNormal(x, z, out) {
    return this.areaAt(x, z) ? out.set(0, 1, 0) : normalAt(x, z, out);
  }

  // The surface a car at height y stands on at (x, z): the ground, or a deck (a bridge) that
  // isn't more than a step above it. With out (a Vector3), also its up vector.
  surfaceAt(x, z, y, out = null) {
    let h = this.groundAt(x, z), best = null;
    const near = this.deckGrid?.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (near) {
      for (const d of near) {
        const dx = x - d.cx, dz = z - d.cz, u = dx * d.ux + dz * d.uz, v = dx * d.vx + dz * d.vz;
        if (u < d.u0 || u > d.u1 || v < d.v0 || v > d.v1) continue;
        const hs = d.h0 + ((d.h1 - d.h0) * (u - d.u0)) / (d.u1 - d.u0);
        if (hs <= y + (d.reach ?? STEP_UP) && hs > h) [h, best] = [hs, d];
      }
    }
    if (out) {
      if (best) {
        const k = (best.h1 - best.h0) / (best.u1 - best.u0);
        out.set(-k * best.ux, 1, -k * best.uz).normalize();
      } else this.groundNormal(x, z, out);
    }
    return h;
  }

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
    return c;
  }

  // A drivable deck: { cx, cz, ux, uz (along), vx, vz (across), u0, u1, v0, v1, h0, h1, thick }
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

  garageAt() {
    return null;
  }

  update() {}

  // ---------- things that get knocked over (lamps, traffic lights) ----------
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

  knockDown(solid, dx, dz) {
    const kn = solid.knock;
    if (!kn || solid.down) return;
    solid.down = true;
    const l = Math.hypot(dx, dz) || 1;
    kn.dir.set(dx / l, 0, dz / l);
    kn.t = 0;
    (this.falling || (this.falling = [])).push(kn);
  }

  updateKnocks(dt) {
    if (!this.falling?.length) return;
    for (let n = this.falling.length - 1; n >= 0; n--) {
      const kn = this.falling[n];
      kn.t += dt;
      const f = Math.min(1, (kn.t / 0.75) ** 2);
      const over = Math.PI / 2 - 0.06;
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

  // ---------- the street's furniture ----------
  // Lamps and trees along the kerbs: every 13 m or so round each block, just in from the kerb,
  // wherever the kerb faces a street (not the river) and is clear of the corners
  streetFurniture(trees, lamps, r) {
    const near = (x, z) => {
      const n = nearestRoad(x, z);
      return n && n.d < n.e.hw + 1.5 ? n : null;
    };
    const corners = NODES.filter((n) => n.ends.length > 1).map((n) => [n.x, n.z, Math.max(...n.ends.map(({ e }) => e.hw)) + 7]);
    const atCorner = (x, z) => corners.some(([cx, cz, rad]) => Math.abs(cx - x) < rad && Math.abs(cz - z) < rad && Math.hypot(cx - x, cz - z) < rad);
    for (const b of this.blocks) {
      let carry = 6;
      for (let i = 0; i < b.length; i++) {
        const [x0, z0] = b[i], [x1, z1] = b[(i + 1) % b.length];
        const L = Math.hypot(x1 - x0, z1 - z0);
        if (L < 0.01) continue;
        const ux = (x1 - x0) / L, uz = (z1 - z0) / L, nx = uz, nz = -ux; // out of the block
        let t = carry;
        for (; t < L; t += 13) {
          const x = x0 + ux * t - nx * 0.7, z = z0 + uz * t - nz * 0.7;
          const street = near(x + nx * 3, z + nz * 3);
          if (!street || atCorner(x, z) || atBridgeFoot(x, z) || this.insideBuilding(x, z, 1.2) || this.isPaved(x, z)) continue;
          // (where the kerb runs a little into a street's width, not out in its lanes)
          const own = nearestRoad(x, z), inRoad = own && own.d < own.e.hw - 0.2;
          if (Math.round(t / 13 + i) % 2 === 0 && street.e.kind === KIND.street) {
            if (inRoad || this.crowded(x, z, 1.5)) continue; // (or another block's lamp, round a tight corner)
            const solid = this.addSolid(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 'lamp', 6);
            lamps.push({ x, z, solid, yaw: Math.atan2(-nx, -nz) });
          } else if (r() < 0.55) {
            const s = 0.8 + r() * 0.3; // (drawn first, so the dice fall the same either way)
            if (inRoad || this.crowded(x, z, 2.2)) continue;
            trees.push({ x, z, y: heightAt(x, z) + CURB, s });
            this.addSolid(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 'tree', 3);
          }
        }
        carry = t - L;
      }
    }
  }

  // trees in the parks, scattered, clear of the buildings and the streets
  plantParks(trees, r) {
    const stadiums = new Set((MAP.stadiums || []).map((st) => st.name));
    this.parks.forEach((rr, pi) => {
      if (pi < MAP.parks.length && stadiums.has(MAP.parks[pi].n)) return; // (a stadium's lawn is its parking lots)
      const a = Math.abs(polyArea(rr));
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of rr) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
      // (the Point's lawns stay mostly open: a tree per 900 m², elsewhere one per 250)
      const n = Math.min(160, Math.floor(a / (a > 20000 ? 900 : 250)));
      for (let i = 0, tries = 0; i < n && tries < n * 6; tries++) {
        const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0);
        if (!inPoly(x, z, rr) || !this.onBlock(x, z) || atBridgeFoot(x, z, 3) || this.insideBuilding(x, z, 3) || this.isPaved(x, z)) continue;
        const nr = nearestRoad(x, z);
        if (nr && nr.d < nr.e.hw + 3) continue;
        const s = 0.9 + r() * 0.7;
        i++;
        if (this.crowded(x, z, 2.2)) continue; // (one of the street's already there)
        trees.push({ x, z, y: heightAt(x, z) + CURB + 0.06, s });
        this.addSolid(x - 0.35, z - 0.35, x + 0.35, z + 0.35, 'tree', 3);
      }
    });
  }

  // trees in rows across the plazas (a planter's worth of shade), clear of the buildings
  plantPlazas(trees, r) {
    const G = 11;
    for (const rr of this.plazas) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of rr) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
      for (let x = Math.ceil(x0 / G) * G; x < x1; x += G) {
        for (let z = Math.ceil(z0 / G) * G; z < z1; z += G) {
          const jx = x + (r() - 0.5) * 2, jz = z + (r() - 0.5) * 2;
          // (well inside it: a few metres from every edge)
          if (![[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].every(([dx, dz]) => inPoly(jx + dx, jz + dz, rr))) continue;
          if (this.insideBuilding(jx, jz, 3) || atBridgeFoot(jx, jz, 3) || this.isPaved(jx, jz)) continue;
          const s = 0.8 + r() * 0.5;
          if (this.crowded(jx, jz, 2.2)) continue;
          trees.push({ x: jx, z: jz, y: heightAt(jx, jz) + CURB + 0.04, s });
          this.addSolid(jx - 0.35, jz - 0.35, jx + 0.35, jz + 0.35, 'tree', 3);
        }
      }
    }
  }

  // ---------- the raised highways ----------
  // Decks with a parapet each side, on square piers. You drive under them, never on them: only the
  // piers are solid.
  buildRamps(B) {
    const deck = new THREE.Color(0x8d9096), side = new THREE.Color(0xa7a9ad), pier = new THREE.Color(0x9c9ea2), under = new THREE.Color(0x6f7277);
    const T = 1.3; // the deck's depth
    const quad = (a, b, c, d, color, up) => {
      // (wound to face up, or down)
      const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      if ((ny > 0) === up) B.quad(a, b, c, d, [0, up ? 1 : -1, 0], undefined, color);
      else B.quad(d, c, b, a, [0, up ? 1 : -1, 0], undefined, color);
    };
    for (const [hw, f] of MAP.ramps) {
      const P = [];
      for (let i = 0; i + 2 < f.length; i += 3) P.push([f[i], f[i + 1], f[i + 2]]);
      let sincePier = 15;
      for (let i = 1; i < P.length; i++) {
        const [ax, az, ay] = P[i - 1], [bx, bz, by] = P[i];
        const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
        const sx = (-dz / L) * hw, sz = (dx / L) * hw;
        if (Math.max(ay, by) < 1.2) continue; // (still on the ground: the road under it's drawn already)
        const l0 = [ax + sx, ay, az + sz], r0 = [ax - sx, ay, az - sz], l1 = [bx + sx, by, bz + sz], r1 = [bx - sx, by, bz - sz];
        quad(l0, r0, r1, l1, deck, true);
        const d = (p) => [p[0], p[1] - T, p[2]];
        quad(d(l0), d(r0), d(r1), d(l1), under, false);
        // the parapets: both faces, so it reads from under the deck and up on it
        for (const [p, q] of [[l0, l1], [r0, r1]]) {
          B.wall(p[0], p[2], q[0], q[2], Math.min(p[1], q[1]) - T, Math.max(p[1], q[1]) + 0.9, side);
          B.wall(q[0], q[2], p[0], p[2], Math.min(p[1], q[1]) - T, Math.max(p[1], q[1]) + 0.9, side);
        }
        sincePier += L;
        const y = (ay + by) / 2;
        if (sincePier > 28 && y > 4) {
          sincePier = 0;
          // (a square pier, so it needn't turn with the deck)
          const mx = (ax + bx) / 2, mz = (az + bz) / 2, w = 1.2;
          if (this.onRoad(mx, mz)) continue; // (never in the middle of a street)
          B.box(mx - w, -0.5, mz - w, mx + w, y - T, mz + w, { color: pier });
          this.addSolid(mx - w, mz - w, mx + w, mz + w, 'pier', y);
        }
      }
    }
  }

  // ---------- addresses ----------
  // Every building of a fair size facing a street gets a delivery address: the kerb lane in front
  // of it. About one in five is a restaurant, with an awning and a sign over its door.
  addAddresses(awnings, signs, r) {
    const taken = [];
    MAP.buildings.forEach((b) => {
      if (b.h > 120 || b.k) return; // (the towers' lobbies are round the back of their plazas; a stadium has none)
      const rr = ring(b.r[0]);
      if (Math.abs(polyArea(rr)) < 60) return;
      if (polyArea(rr) < 0) rr.reverse();
      // the side of its footprint nearest a street, and that street
      let best = null;
      for (let i = 0; i < rr.length; i++) {
        const [x0, z0] = rr[i], [x1, z1] = rr[(i + 1) % rr.length];
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, L = Math.hypot(x1 - x0, z1 - z0);
        if (L < 6) continue;
        const n = nearestRoad(mx, mz, (e) => e.kind === KIND.street);
        if (!n || n.d - n.e.hw > 9) continue;
        if (!best || n.d - n.e.hw < best.gap) best = { gap: n.d - n.e.hw, n, mx, mz, nx: (z1 - z0) / L, nz: -(x1 - x0) / L, L };
      }
      if (!best) return;
      const { n } = best, e = n.e;
      // keep out of the intersections
      if (n.s < e.clear[0] + 8 || n.s > e.len - e.clear[1] - 8) return;
      const p = at(e, n.s);
      const rx = -p.fz, rz = p.fx; // right of a->b
      const side = n.side, off = e.hw - PARK_W - LANE_W / 2;
      const sx = p.x + rx * side * off, sz = p.z + rz * side * off;
      if (taken.some((q) => Math.hypot(q[0] - sx, q[1] - sz) < 22)) return;
      taken.push([sx, sz]);
      const spot = { x: sx, z: sz, dir: [p.fx, p.fz], normal: [rx * side, rz * side], restaurant: false, name: null };
      spot.face = best;
      this.spots.push(spot);
    });
    // the restaurants: spread over the whole town (each the address furthest from those already
    // picked, from a random start), so there's always one near wherever you are
    const picked = [];
    let next = this.spots[Math.floor(r() * this.spots.length)];
    while (next && picked.length < RESTAURANTS.length) {
      picked.push(next);
      let far = -1;
      next = null;
      for (const q of this.spots) {
        if (q.restaurant || picked.includes(q)) continue;
        const d = Math.min(...picked.map((p) => Math.hypot(p.x - q.x, p.z - q.z))) * (0.75 + r() * 0.5);
        if (d > far) {
          far = d;
          next = q;
        }
      }
    }
    picked.forEach((spot, i) => {
      const best = spot.face;
      spot.restaurant = true;
      spot.name = RESTAURANTS[i];
      const c = new THREE.Color(AWNING_COLORS[Math.floor(r() * AWNING_COLORS.length)]);
      // the awning sticks out over the sidewalk from the face nearest the street
      const half = Math.min(4.5, best.L / 2 - 0.5), out = 1.8;
      const g = heightAt(best.mx, best.mz);
      awnings.root().lift = g;
      awnings.obox(best.mx + (best.nx * out) / 2, best.mz + (best.nz * out) / 2, best.nx, best.nz, half, out / 2, CURB + 3.0, CURB + 3.5, c);
      awnings.root().lift = 0;
      signs.push({ x: best.mx + best.nx * 0.08, z: best.mz + best.nz * 0.08, y: g, nx: best.nx, nz: best.nz, name: spot.name, color: c.getStyle() });
    });
    for (const q of this.spots) delete q.face;
  }

  // ---------- paint ----------
  // Along each street: a double yellow line down the middle of the two-way ones, dashed white
  // between lanes going the same way, and at the lights a stop line and a zebra crossing.
  paintStreets(m) {
    const white = new THREE.Color(0xf2f2ee), yellow = new THREE.Color(0xf2c230);
    const lift = 0.04;
    const A = { x: 0, z: 0, fx: 0, fz: 1 }, B = { x: 0, z: 0, fx: 0, fz: 1 };
    // a strip along e from s0 to s1, between offsets o0 and o1 to the right of a->b
    const strip = (e, s0, s1, o0, o1, c) => {
      if (s1 - s0 < 0.2) return;
      const cuts = [s0, ...e.pts.map((p) => p.s).filter((s) => s > s0 + 0.05 && s < s1 - 0.05), s1];
      for (let k = 0; k < cuts.length - 1; k++) {
        // (the heading of the piece of polyline this bit lies on)
        const mid = (cuts[k] + cuts[k + 1]) / 2;
        const h = at(e, mid);
        const rx = -h.fz, rz = h.fx;
        // (in short lengths, each end on the ground, so it follows the grade)
        const n = Math.max(1, Math.ceil((cuts[k + 1] - cuts[k]) / 4));
        for (let q = 0; q < n; q++) {
          at(e, cuts[k] + ((cuts[k + 1] - cuts[k]) * q) / n, A);
          at(e, cuts[k] + ((cuts[k + 1] - cuts[k]) * (q + 1)) / n, B);
          const P = (o, S) => [S.x + rx * o, heightAt(S.x + rx * o, S.z + rz * o) + lift, S.z + rz * o];
          m.quad(P(o0, A), P(o1, A), P(o1, B), P(o0, B), [0, 1, 0], undefined, c);
        }
      }
    };
    for (const e of EDGES) {
      if (e.kind === KIND.alley) continue;
      const s0 = e.clear[0] + (NODES[e.a].signal ? 3.5 : 1), s1 = e.len - e.clear[1] - (NODES[e.b].signal ? 3.5 : 1);
      const two = e.f && e.r;
      if (s1 - s0 > 3) {
        if (two) {
          strip(e, s0, s1, -0.3, -0.12, yellow);
          strip(e, s0, s1, 0.12, 0.3, yellow);
        }
        // lane lines: dashed white between lanes going the same way
        for (const dir of [1, -1]) {
          const n = lanes(e, dir);
          for (let k = 1; k < n; k++) {
            const o = (two ? k * LANE_W : (k - n / 2) * LANE_W) * dir;
            for (let s = s0 + 2; s < s1 - 3; s += 9) strip(e, s, Math.min(s1, s + 3), o - 0.08, o + 0.08, white);
          }
        }
      }
      // stop lines and crossings where there are lights
      for (const end of [0, 1]) {
        if (!NODES[end ? e.b : e.a].signal) continue;
        const s = end ? e.len - e.clear[1] : e.clear[0];
        const inward = end ? -1 : 1; // which way along the edge leads away from the node
        if (e.len < 12) continue;
        // the zebra: stripes across the whole street, between the node and the stop line
        const zA = s + inward * 0.3, zB = s + inward * 2.9;
        for (let o = -e.hw + 0.7; o < e.hw - 0.5; o += 1.4) strip(e, Math.min(zA, zB), Math.max(zA, zB), o, o + 0.7, white);
        // the stop line across the lanes coming in (on the right of the way in)
        const inLanes = end ? lanes(e, 1) : lanes(e, -1);
        if (!inLanes) continue;
        const sl = s + inward * 3.3;
        const o0 = two ? 0.3 : -e.hw + PARK_W, o1 = e.hw - PARK_W;
        if (end) strip(e, sl - 0.4, sl, o0, o1, white);
        else strip(e, sl, sl + 0.4, -o1, -o0, white);
      }
    }
  }

  // Manhole covers in the lanes, a couple to every street between intersections
  buildManholes() {
    const r = mulberry32(31), holes = [];
    for (const e of EDGES) {
      const s0 = e.clear[0] + 4, s1 = e.len - e.clear[1] - 4;
      if (s1 - s0 < 10) continue;
      const n = 1 + Math.floor(r() * 2);
      for (let k = 0; k < n; k++) {
        const p = at(e, s0 + r() * (s1 - s0));
        const o = (r() * 2 - 1) * (e.hw - PARK_W - 1);
        holes.push({ x: p.x - p.fz * o, z: p.z + p.fx * o, yaw: r() * Math.PI });
      }
    }
    const mat = new THREE.MeshLambertMaterial({ map: manholeTexture(), transparent: true, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const im = new THREE.InstancedMesh(new THREE.CircleGeometry(0.42, 20).rotateX(-Math.PI / 2), mat, Math.max(1, holes.length));
    const mm = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
    const n = new THREE.Vector3(), qt = new THREE.Quaternion();
    holes.forEach((it, k) => {
      // (tipped to the slope)
      q.setFromUnitVectors(UP, normalAt(it.x, it.z, n)).multiply(qt.setFromAxisAngle(UP, it.yaw));
      im.setMatrixAt(k, mm.compose(p.set(it.x, heightAt(it.x, it.z) + 0.012, it.z), q, one));
    });
    im.count = holes.length;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    this.group.add(im);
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
      const u0 = ((k % cols) * cw) / c.width, u1 = u0 + cw / c.width;
      const v1 = 1 - (Math.floor(k / cols) * ch) / c.height, v0 = v1 - ch / c.height;
      const w = 4, y0 = s.y + CURB + 3.7, y1 = y0 + 1;
      const rx = s.nz, rz = -s.nx; // to the viewer's right when looking at the face
      const ax = s.x - (rx * w) / 2, az = s.z - (rz * w) / 2, bx = s.x + (rx * w) / 2, bz = s.z + (rz * w) / 2;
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

  byChunk(items) {
    const out = new Map();
    for (const it of items) {
      const k = chunkKey(it.x, it.z);
      if (!out.has(k)) out.set(k, []);
      out.get(k).push(it);
    }
    return out.values();
  }

  // Round shade trees; in a city with palms (CITY.palms, the share of them), mostly palms: a tall
  // thin trunk with a leaning crown of drooping fronds
  buildTrees(trees) {
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.2, 2.2, 6).translate(0, 1.1, 0);
    const crownGeo = new THREE.IcosahedronGeometry(1.5, 0).translate(0, 3.4, 0);
    const PALM_H = 7.5;
    const palmTrunkGeo = new THREE.CylinderGeometry(0.13, 0.22, PALM_H, 6).translate(0, PALM_H / 2, 0);
    const fronds = [];
    for (let k = 0; k < 7; k++) {
      const f = new THREE.BoxGeometry(0.55, 0.06, 3.0).translate(0, 0, 1.5).rotateX(0.32 + (k % 2) * 0.15).rotateY((k / 7) * Math.PI * 2 + (k % 2) * 0.3).translate(0, PALM_H, 0);
      fronds.push(f.toNonIndexed());
    }
    fronds.push(new THREE.IcosahedronGeometry(0.45, 0).translate(0, PALM_H - 0.1, 0)); // (already non-indexed)
    for (const f of fronds) f.deleteAttribute('uv');
    const palmCrownGeo = mergeGeometries(fronds);
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a32 }), crownMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    const palmTrunkMat = new THREE.MeshLambertMaterial({ color: 0x9c8a6e });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color(), ax = new THREE.Vector3();
    const r = mulberry32(5);
    trees.forEach((t) => {
      t.yaw = r() * Math.PI * 2;
      if (CITY.palms) {
        t.palm = r() < CITY.palms;
        t.lean = t.palm ? 0.03 + r() * 0.12 : 0;
        t.shade = t.palm ? [0.25 + r() * 0.06, 0.3 + r() * 0.08] : [0.27 + r() * 0.08, 0.32 + r() * 0.1];
      } else t.shade = [0.27 + r() * 0.08, 0.32 + r() * 0.1];
    });
    for (const list of this.byChunk(trees)) {
      for (const palm of [true, false]) {
        const some = list.filter((t) => !!t.palm === palm);
        if (!some.length) continue;
        const trunk = new THREE.InstancedMesh(palm ? palmTrunkGeo : trunkGeo, palm ? palmTrunkMat : trunkMat, some.length);
        const crown = new THREE.InstancedMesh(palm ? palmCrownGeo : crownGeo, crownMat, some.length);
        some.forEach((t, k) => {
          q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.yaw);
          // (a palm leans a little, its own way)
          if (t.lean) q.premultiply(q2.setFromAxisAngle(ax.set(Math.cos(t.yaw), 0, Math.sin(t.yaw)), t.lean));
          m.compose(p.set(t.x, t.y, t.z), q, s.setScalar(t.s));
          trunk.setMatrixAt(k, m);
          crown.setMatrixAt(k, m);
          crown.setColorAt(k, c.setHSL(t.shade[0], palm ? 0.5 : 0.45, t.shade[1]));
        });
        for (const im of [trunk, crown]) {
          im.castShadow = true;
          im.computeBoundingSphere();
          this.group.add(im);
        }
      }
    }
  }

  buildLamps(lamps) {
    const poleGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.09, 0.12, 6, 6).translate(0, 3 + CURB, 0).toNonIndexed(),
      new THREE.BoxGeometry(0.1, 0.1, 1.6).translate(0, 5.9 + CURB, -0.8).toNonIndexed(),
    ]);
    const headGeo = new THREE.BoxGeometry(0.4, 0.15, 0.7).translate(0, 5.8 + CURB, -1.5);
    const poleMat = new THREE.MeshLambertMaterial({ color: CITY.poleColor ?? 0x24302a }); // (dark green lamp posts, unless the city's are otherwise)
    const headMat = new THREE.MeshLambertMaterial({ color: 0xfff2cc, emissive: 0x222018 });
    addLamp(headMat, 0xffe7a8);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    for (const list of this.byChunk(lamps)) {
      const ims = [poleGeo, headGeo].map((g, k) => new THREE.InstancedMesh(g, k ? headMat : poleMat, list.length));
      list.forEach((l, k) => {
        // the arm reaches out over the road: local -z toward the street
        q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, l.yaw);
        const g = heightAt(l.x, l.z);
        m.compose(p.set(l.x, g, l.z), q, s);
        for (const im of ims) im.setMatrixAt(k, m);
        this.addKnock(l.solid, ims.map((im) => ({ im, k })), l.x, g + CURB, l.z);
      });
      for (const im of ims) {
        im.castShadow = im.material === poleMat;
        im.computeBoundingSphere();
        this.group.add(im);
      }
    }
  }

  buildTanks() {
    if (!this.tanks.length) return;
    const n = this.tanks.length;
    const parts = [
      [new THREE.BoxGeometry(2.0, 1.3, 2.0).translate(0, 0.65, 0), 0x3b3f46],
      [new THREE.CylinderGeometry(1.2, 1.2, 2.4, 12).translate(0, 1.3 + 1.2, 0), 0x8a6a4a],
      [new THREE.ConeGeometry(1.35, 0.9, 12).translate(0, 1.3 + 2.4 + 0.45, 0), 0x6d727a],
    ];
    const m = new THREE.Matrix4();
    for (const [geo, color] of parts) {
      const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true }), n);
      this.tanks.forEach((t, k) => im.setMatrixAt(k, m.makeTranslation(t.x, t.y, t.z)));
      im.castShadow = true;
      this.group.add(im);
    }
  }
}

const KN_UP = new THREE.Vector3(0, 1, 0), KN_V = new THREE.Vector3(), KN_Q = new THREE.Quaternion();
const KN_M = new THREE.Matrix4(), KN_R = new THREE.Matrix4(), KN_T = new THREE.Matrix4(), KN_W = new THREE.Matrix4();
const SHORT_SOLIDS = new Set(['tree', 'lamp', 'barrier', 'wall']);
const STEP_UP = 0.6; // how far up a surface can be and still be driven onto (kerbs, ramp joins)

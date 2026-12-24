// What you see past the edge of town: the bay and the ocean, the rest of downtown and Brickell's
// towers across the river, the condos on up the beach, the port. None of it is reachable: the
// seawalls and the barriers at the edge keep you in (the beach just runs down into the water).
//
// The ground's one heightfield over the whole view, a cell every STEP metres. Each node is water
// (its floor, under the water), town (hidden under the city's own street, likewise sunk), or
// land, a little up from the water.

import * as THREE from 'three';
import { MAP } from './mapdata.js';
import { ChunkedBuilder, Builder, PolyIndex, ring, polyArea, windowTextures, WATER_Y, CURB, groundAO } from './city.js';
import { SCENERY } from './bridgedata.js';
import { hash2 } from './rng.js';
import { addLamp } from './nightlights.js';
import { worldDetail } from './look.js';

const X0 = -2300, X1 = 2300, Z0 = -1900, Z1 = 1900, STEP = 16;
const BED = WATER_Y - 3; // the bay's floor (and under town)
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// the hills and the buildings over the rivers come in big pieces: far off, each costs a draw call
const BIG = 1150;

export class Backdrop {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    const water = MAP.water.map(ring);
    const area = [];
    for (let i = 0; i < MAP.area.length; i += 2) area.push([MAP.area[i], MAP.area[i + 1]]);
    this.waterIndex = new PolyIndex(water, 64);
    this.areaIndex = new PolyIndex([area], 64);
    this.buildGround();
    this.buildWater();
    this.buildRoads();
    this.buildBuildings();
    this.buildBridges();
    this.buildBoats();
  }

  // ---------- the ground ----------
  buildGround() {
    const nx = Math.round((X1 - X0) / STEP) + 1, nz = Math.round((Z1 - Z0) / STEP) + 1;
    const N = nx * nz;
    const kind = new Uint8Array(N); // 0 land, 1 water, 2 downtown
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const x = X0 + i * STEP, z = Z0 + j * STEP, k = j * nx + i;
        kind[k] = this.areaIndex.find(x, z) >= 0 ? 2 : this.waterIndex.find(x, z) >= 0 ? 1 : 0;
      }
    }
    // how far each node is from the water (a chamfer distance over the grid)
    const dist = new Float32Array(N).fill(1e9);
    for (let k = 0; k < N; k++) if (kind[k] === 1) dist[k] = 0;
    const D = STEP, DD = STEP * Math.SQRT2;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if (i > 0) dist[k] = Math.min(dist[k], dist[k - 1] + D);
        if (j > 0) {
          dist[k] = Math.min(dist[k], dist[k - nx] + D);
          if (i > 0) dist[k] = Math.min(dist[k], dist[k - nx - 1] + DD);
          if (i < nx - 1) dist[k] = Math.min(dist[k], dist[k - nx + 1] + DD);
        }
      }
    }
    for (let j = nz - 1; j >= 0; j--) {
      for (let i = nx - 1; i >= 0; i--) {
        const k = j * nx + i;
        if (i < nx - 1) dist[k] = Math.min(dist[k], dist[k + 1] + D);
        if (j < nz - 1) {
          dist[k] = Math.min(dist[k], dist[k + nx] + D);
          if (i < nx - 1) dist[k] = Math.min(dist[k], dist[k + nx + 1] + DD);
          if (i > 0) dist[k] = Math.min(dist[k], dist[k + nx - 1] + DD);
        }
      }
    }
    // the land round town is all but flat: a metre or so up from the water, rising a little inland
    const h = new Float32Array(N);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i, x = X0 + i * STEP, z = Z0 + j * STEP;
        if (kind[k]) {
          // (under town's own dry land: just under its street, so the ground runs flat out from
          // under the edge instead of diving down to meet it)
          h[k] = kind[k] === 2 && this.waterIndex.find(x, z) < 0 ? -0.4 : BED;
          continue;
        }
        const d = dist[k], n = (hash2(i, j, 41) - 0.5) * 0.6;
        h[k] = 0.3 + 1.2 * smooth(0, 120, d) + n * smooth(10, 60, d);
      }
    }
    this.h = h;
    this.nx = nx;
    this.nz = nz;
    // the mesh, in chunks (so the ground behind you isn't drawn); shaded green to rock up the slopes
    const B = new ChunkedBuilder(BIG);
    const grass = new THREE.Color(0x79a85a), bed = new THREE.Color(0xc9b98f), paved = new THREE.Color(0x9a9c98), sand = new THREE.Color(0xe8d6a8);
    const colorAt = (k) => {
      if (kind[k] === 1 || h[k] < -1) return bed;
      const x = X0 + (k % nx) * STEP;
      // the sand along the ocean; otherwise mostly built up, with a green patch here and there
      if (x < -950) return sand;
      return hash2(k % nx >> 2, Math.floor(k / nx) >> 2, 5) < 0.15 ? grass : paved;
    };
    const P = (i, j) => [X0 + i * STEP, h[j * nx + i], Z0 + j * STEP];
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const k = j * nx + i;
        // (nothing to draw where all four corners are under water or under town)
        if (kind[k] && kind[k + 1] && kind[k + nx] && kind[k + nx + 1]) continue;
        const a = P(i, j), b = P(i + 1, j), cc = P(i + 1, j + 1), d = P(i, j + 1);
        const gx = (b[1] - a[1] + cc[1] - d[1]) / (2 * STEP), gz = (d[1] - a[1] + cc[1] - b[1]) / (2 * STEP);
        const l = Math.hypot(gx, 1, gz);
        // facing up is clockwise in (x, z): a(i, j) d(i, j+1) c(i+1, j+1) b(i+1, j)
        B.quad(a, d, cc, b, [-gx / l, 1 / l, -gz / l], undefined, colorAt(k).clone());
      }
    }
    B.meshes(this.group, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.25, 0.5), { shadow: false });
  }

  // the ground's height at (x, z), from the heightfield
  heightAt(x, z) {
    const fi = (x - X0) / STEP, fj = (z - Z0) / STEP;
    const i = Math.max(0, Math.min(this.nx - 2, Math.floor(fi))), j = Math.max(0, Math.min(this.nz - 2, Math.floor(fj)));
    const u = Math.max(0, Math.min(1, fi - i)), v = Math.max(0, Math.min(1, fj - j)), H = this.h, n = this.nx;
    const a = H[j * n + i], b = H[j * n + i + 1], c = H[(j + 1) * n + i + 1], d = H[(j + 1) * n + i];
    return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * u * v + d * (1 - u) * v;
  }

  // ---------- the rivers ----------
  buildWater() {
    const g = new THREE.PlaneGeometry(X1 - X0 + 2000, Z1 - Z0 + 2000).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({ color: 0x3f9ba3 }); // (shallow, green-blue)
    const m = new THREE.Mesh(g, mat);
    m.position.y = WATER_Y;
    m.receiveShadow = true;
    this.group.add(m);
    this.water = m;
  }

  // ---------- everyone else's streets and parking lots ----------
  // Laid on the hills (cut into lengths of a few metres so they follow the slope), with a polygon
  // offset so they never flicker against the ground under them. Nothing to drive: just so town
  // doesn't stop dead at its edge.
  buildRoads() {
    const B = new ChunkedBuilder(BIG);
    const up = [0, 1, 0], LIFT = 0.25, SEG = 8;
    const road = new THREE.Color(0x5d6067), highway = new THREE.Color(0x62656b), lot = new THREE.Color(0x787a7f);
    const hills = (x, z) => this.heightAt(x, z) + LIFT, town = () => CURB + 0.08; // (over the parks' grass, too, where a ramp comes down in the Point)
    const lay = (list, y) => { for (const [hw, kind, flat] of list) {
      const pts = [];
      for (let i = 0; i + 1 < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
      // cut into short pieces
      const fine = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / SEG));
        for (let k = 1; k <= n; k++) fine.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
      }
      // each point's sideways offset (the average of the pieces either side: a mitre, near enough)
      const side = fine.map((p, i) => {
        const a = fine[Math.max(0, i - 1)], b = fine[Math.min(fine.length - 1, i + 1)];
        const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
        return [(-dz / L) * hw, (dx / L) * hw];
      });
      const c = kind ? highway : road;
      for (let i = 1; i < fine.length; i++) {
        const [ax, az] = fine[i - 1], [bx, bz] = fine[i], [sax, saz] = side[i - 1], [sbx, sbz] = side[i];
        const p0 = [ax - sax, 0, az - saz], p1 = [ax + sax, 0, az + saz], p2 = [bx + sbx, 0, bz + sbz], p3 = [bx - sbx, 0, bz - sbz];
        for (const p of [p0, p1, p2, p3]) p[1] = y(p[0], p[2]);
        B.quad(p0, p1, p2, p3, up, undefined, c);
      }
    } };
    lay(MAP.bgroads, hills);
    for (const flat of MAP.lots) {
      const r = ring(flat);
      let h = 0, lo = Infinity, hi = -Infinity;
      for (const [x, z] of r) {
        const y = this.heightAt(x, z);
        h += y;
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
      if (hi - lo > 2.5) continue; // (one on a slope would be half buried: leave it as ground)
      B.poly(r, h / r.length + LIFT, lot);
    }
    // and inside town, on the blocks' concrete (the lots first, so the lanes into them lie on top)
    for (const flat of MAP.inlots) B.poly(ring(flat), CURB + 0.07, lot);
    lay(MAP.inroads, town);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    B.meshes(this.group, worldDetail(mat, 0.25, 0.5), { shadow: false });
  }

  // ---------- everyone else's buildings ----------
  buildBuildings() {
    const tex = windowTextures();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex.map, emissiveMap: tex.emissiveMap, emissive: 0x000000 });
    addLamp(mat, 0xffffff);
    const walls = new ChunkedBuilder(BIG), roofs = new ChunkedBuilder(BIG);
    const tints = [0xefe6d6, 0xf2efe8, 0xe2d4bf, 0x8fb5c4, 0xa9c2cc, 0xf4c7d0, 0xbfe6dc, 0xdde6ea, 0xf5ead2, 0x7fa4b8].map((c) => new THREE.Color(c));
    const roofC = new THREE.Color(0x6d727a);
    walls.ao = (x, y, z) => groundAO(y - (this._base ?? 0));
    MAP.scenery.forEach(([hgt, flat], n) => {
      const r = ring(flat);
      if (polyArea(r) < 0) r.reverse();
      // it stands on its lowest corner (so it never floats on a slope)
      let base = Infinity;
      for (const [x, z] of r) base = Math.min(base, this.heightAt(x, z));
      if (base < WATER_Y + 1) return; // (in the water)
      this._base = base;
      const tint = tints[Math.floor(hash2(n, 3, 9) * tints.length)];
      const y0 = base - 2, y1 = base + hgt;
      let u = 0;
      for (let i = 0; i < r.length; i++) {
        const [x0, z0] = r[i], [x1, z1] = r[(i + 1) % r.length];
        walls.wall(x0, z0, x1, z1, y0, y1, tint, u);
        u += Math.hypot(x1 - x0, z1 - z0);
      }
      roofs.poly(r, y1, roofC);
    });
    this._base = 0;
    walls.meshes(this.group, mat, { shadow: false });
    roofs.meshes(this.group, new THREE.MeshLambertMaterial({ vertexColors: true }), { shadow: false });
  }

  // ---------- the stadiums on the North Shore ----------
  buildStadiums() {
    const B = new Builder();
    const stands = new THREE.Color(0xb8bcc2), seats = new THREE.Color(0x2a2d33), grass = new THREE.Color(0x4e9a46), gold = new THREE.Color(0xf2b01e);
    // a bowl of stands round an ellipse: from the field's edge (r0) up and out to the rim (r1, top),
    // between angles a0 and a1 (a ballpark's open toward the outfield)
    const bowl = (cx, cz, rx, rz, rot, a0, a1, top, open) => {
      const y = this.heightAt(cx, cz) + 0.2, n = 48;
      const P = (a, s, yy) => {
        const lx = Math.cos(a) * rx * s, lz = Math.sin(a) * rz * s;
        return [cx + lx * Math.cos(rot) - lz * Math.sin(rot), yy, cz + lx * Math.sin(rot) + lz * Math.cos(rot)];
      };
      // the field
      const field = [];
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2, p = P(a, 0.98, y);
        field.push([p[0], p[2]]);
      }
      B.poly(field, y, grass);
      for (let k = 0; k < n; k++) {
        const t0 = a0 + ((a1 - a0) * k) / n, t1 = a0 + ((a1 - a0) * (k + 1)) / n;
        // the seats, raked up and out
        const A = P(t0, 1, y), Bq = P(t1, 1, y), C = P(t1, 1.35, y + top), D = P(t0, 1.35, y + top);
        B.face(A, Bq, C, D, [cx - (A[0] + Bq[0]) / 2, 1.5, cz - (A[2] + Bq[2]) / 2], seats);
        // and the outside wall
        const E = P(t0, 1.35, y - 1), F = P(t1, 1.35, y - 1);
        B.face(E, F, C, D, [(E[0] + F[0]) / 2 - cx, 0, (E[2] + F[2]) / 2 - cz], stands);
        // the rim
        const G = P(t0, 1.38, y + top + 1.2), H = P(t1, 1.38, y + top + 1.2);
        B.face(D, C, H, G, [(D[0] + C[0]) / 2 - cx, 0, (D[2] + C[2]) / 2 - cz], gold);
      }
    };
    // PNC Park: a ballpark, its stands round home plate and open to the river and downtown
    bowl(270, 760, 80, 72, 0.6, -Math.PI * 1.2, -Math.PI * 0.15, 22);
    // Acrisure Stadium: a bowl, open at the end that faces the Point
    bowl(1135, 705, 95, 62, -0.15, Math.PI + 0.35, Math.PI * 3 - 0.35, 30);
    const m = new THREE.Mesh(B.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.receiveShadow = true;
    this.group.add(m);
  }

  // ---------- boats out on the water ----------
  // Motorboats, sailboats and a few big white yachts, anchored about the bay and off the beach:
  // all one mesh (one draw call), still, and nothing you can hit.
  buildBoats() {
    const land = new PolyIndex(MAP.land.map(ring), 64);
    const wet = (x, z) => this.waterIndex.find(x, z) >= 0 && land.find(x, z) < 0;
    // clear of the shore all round (so none sits against a causeway)
    const open = (x, z, d) => {
      if (!wet(x, z)) return false;
      for (let k = 0; k < 8; k++) if (!wet(x + Math.cos(k * 0.785) * d, z + Math.sin(k * 0.785) * d)) return false;
      return true;
    };
    const B = new Builder();
    const C = (h) => new THREE.Color(h);
    const white = C(0xf4f4f0), hullLo = C(0xd8dde0), glass = C(0x2a3a48), deck = C(0xc9a77a), sail = C(0xfafaf5), mast = C(0xb0b4b8);
    const accents = [0x1f5fa8, 0xe86a92, 0xd8453b, 0x22324a, 0xf0b429].map(C);
    const y0 = WATER_Y - 0.3;
    // a hull: a long pentagon (square stern, pointed bow) from y0 up to top, turned to (ux, uz)
    const prism = (r, ya, yb, color) => {
      if (polyArea(r) < 0) r.reverse();
      for (let i = 0; i < r.length; i++) B.wall(r[i][0], r[i][1], r[(i + 1) % r.length][0], r[(i + 1) % r.length][1], ya, yb, color);
      B.poly(r, yb, color);
    };
    const hull = (cx, cz, ux, uz, len, wid, top, color) => {
      const vx = -uz, vz = ux, P = (a, b) => [cx + ux * a + vx * b, cz + uz * a + vz * b];
      prism([P(-len / 2, -wid / 2), P(len * 0.18, -wid / 2), P(len / 2, 0), P(len * 0.18, wid / 2), P(-len / 2, wid / 2)], y0, top, color);
    };
    let placed = 0;
    this.boatSpots = [];
    for (let i = 0; i < 1400 && placed < 60; i++) {
      const x = -1450 + hash2(i, 1, 77) * 2050, z = -1150 + hash2(i, 2, 77) * 2250;
      const kind = hash2(i, 3, 77);
      const big = kind > 0.86;
      if (!open(x, z, big ? 45 : 22)) continue;
      // (fewer far out at sea or past the ends of town: most in the bay)
      if (x < -1150 && hash2(i, 4, 77) < 0.6) continue;
      if (Math.abs(z) > 750 && hash2(i, 9, 77) < 0.5) continue;
      placed++;
      this.boatSpots.push([Math.round(x), Math.round(z)]);
      const a = hash2(i, 5, 77) * Math.PI * 2, ux = Math.cos(a), uz = Math.sin(a), vx = -uz, vz = ux;
      const acc = accents[Math.floor(hash2(i, 6, 77) * accents.length)];
      if (big) {
        // a yacht: a long white hull, two decks stepping back, dark windows
        const len = 28 + hash2(i, 7, 77) * 16, wid = len * 0.2;
        hull(x, z, ux, uz, len, wid, WATER_Y + 2.2, white);
        B.obox(x - ux * len * 0.08, z - uz * len * 0.08, ux, uz, wid * 0.4, len * 0.3, WATER_Y + 2.2, WATER_Y + 3.6, glass);
        B.obox(x - ux * len * 0.08, z - uz * len * 0.08, ux, uz, wid * 0.42, len * 0.31, WATER_Y + 3.6, WATER_Y + 4.0, white);
        B.obox(x - ux * len * 0.14, z - uz * len * 0.14, ux, uz, wid * 0.32, len * 0.18, WATER_Y + 4.0, WATER_Y + 5.1, glass);
        B.obox(x - ux * len * 0.14, z - uz * len * 0.14, ux, uz, wid * 0.34, len * 0.19, WATER_Y + 5.1, WATER_Y + 5.4, white);
      } else if (kind > 0.5) {
        // a sailboat: a hull, a mast and a triangle of sail (both faces)
        const len = 9 + hash2(i, 7, 77) * 5, wid = len * 0.3, top = WATER_Y + 0.9;
        hull(x, z, ux, uz, len, wid, top, hash2(i, 8, 77) < 0.5 ? white : acc);
        const mx = x + ux * len * 0.1, mz = z + uz * len * 0.1, h = len * 1.3;
        B.obox(mx, mz, ux, uz, 0.12, 0.12, top, top + h, mast);
        const A = [mx - ux * 0.2, top + 1.2, mz - uz * 0.2], T = [mx, top + h, mz], E = [mx - ux * len * 0.45, top + 1.2, mz - uz * len * 0.45];
        const F = [mx + ux * 0.2, top + 0.9, mz + uz * 0.2], J = [x + ux * len * 0.48, top, z + uz * len * 0.48];
        B.tri(A, T, E, [vx, 0, vz], sail);
        B.tri(A, E, T, [-vx, 0, -vz], sail);
        B.tri(F, J, T, [vx, 0, vz], sail);
        B.tri(F, T, J, [-vx, 0, -vz], sail);
      } else {
        // a motorboat: a hull with a coloured stripe, a deck and a little windscreen
        const len = 7 + hash2(i, 7, 77) * 6, wid = len * 0.32;
        hull(x, z, ux, uz, len, wid, WATER_Y + 0.25, acc);
        hull(x, z, ux, uz, len, wid, WATER_Y + 1.0, white);
        B.obox(x - ux * len * 0.15, z - uz * len * 0.15, ux, uz, wid * 0.36, len * 0.22, WATER_Y + 1.0, WATER_Y + 1.15, deck);
        B.obox(x + ux * len * 0.08, z + uz * len * 0.08, ux, uz, wid * 0.4, 0.15, WATER_Y + 1.0, WATER_Y + 1.9, glass);
      }
    }
    const m = new THREE.Mesh(B.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.receiveShadow = false;
    this.group.add(m);
    this.boats = m;
    this.boatCount = placed;
  }

  // ---------- the bridges you can't drive ----------
  buildBridges() {
    const B = new Builder();
    const deck = new THREE.Color(0x6a6e74), under = new THREE.Color(0x4a4d52), pier = new THREE.Color(0x9c958a);
    for (const br of SCENERY) {
      const steel = new THREE.Color(br.color);
      const pts = br.pts;
      const yAt = (x, z) => Math.max(br.y, this.heightAt(x, z) + 0.3);
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
        const L = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L, vx = -uz * br.hw, vz = ux * br.hw;
        const n = Math.ceil(L / 20);
        for (let k = 0; k < n; k++) {
          const ax = x0 + (x1 - x0) * (k / n), az = z0 + (z1 - z0) * (k / n), bx = x0 + (x1 - x0) * ((k + 1) / n), bz = z0 + (z1 - z0) * ((k + 1) / n);
          const ya = yAt(ax, az), yb = yAt(bx, bz);
          // the deck: its top, its sides and its underside
          B.face([ax - vx, ya, az - vz], [ax + vx, ya, az + vz], [bx + vx, yb, bz + vz], [bx - vx, yb, bz - vz], [0, 1, 0], deck);
          B.face([ax - vx, ya - 1.6, az - vz], [ax + vx, ya - 1.6, az + vz], [bx + vx, yb - 1.6, bz + vz], [bx - vx, yb - 1.6, bz - vz], [0, -1, 0], under);
          for (const s of [-1, 1]) {
            B.face([ax + s * vx, ya - 1.6, az + s * vz], [bx + s * vx, yb - 1.6, bz + s * vz], [bx + s * vx, yb + 1, bz + s * vz], [ax + s * vx, ya + 1, az + s * vz], [s * vx, 0, s * vz], steel);
          }
        }
        // its steel: an arch over the main span (a bowstring), or a truss along it
        for (const s of [-1, 1]) {
          const ox = s * vx * 1.05, oz = s * vz * 1.05;
          const m = Math.ceil(L / 12);
          for (let k = 0; k < m; k++) {
            const t0 = k / m, t1 = (k + 1) / m;
            const ax = x0 + (x1 - x0) * t0 + ox, az = z0 + (z1 - z0) * t0 + oz, bx = x0 + (x1 - x0) * t1 + ox, bz = z0 + (z1 - z0) * t1 + oz;
            const ya = yAt(ax, az), yb = yAt(bx, bz);
            const rise = br.kind === 'arch' && i === 1 ? Math.min(45, L * 0.17) : br.kind === 'truss' ? 9 : 0;
            if (!rise) continue;
            const ta = br.kind === 'arch' ? 4 * t0 * (1 - t0) : 1, tb = br.kind === 'arch' ? 4 * t1 * (1 - t1) : 1;
            const pa = [ax, ya + rise * ta, az], pb = [bx, yb + rise * tb, bz];
            // the top chord, and a hanger (or a diagonal) down to the deck
            B.face([pa[0], pa[1] - 0.6, pa[2]], [pb[0], pb[1] - 0.6, pb[2]], [pb[0], pb[1] + 0.6, pb[2]], [pa[0], pa[1] + 0.6, pa[2]], [s * vx, 0, s * vz], steel);
            const hx = (k % 2 ? bx : ax), hz = (k % 2 ? bz : az), hy = k % 2 ? yb : ya, tx = k % 2 ? pa : pb;
            B.face([hx - ux * 0.3, hy, hz - uz * 0.3], [hx + ux * 0.3, hy, hz + uz * 0.3], [tx[0] + ux * 0.3, tx[1], tx[2] + uz * 0.3], [tx[0] - ux * 0.3, tx[1], tx[2] - uz * 0.3], [s * vx, 0, s * vz], steel);
          }
        }
        // piers down to the river at each end of the piece
        for (const [px, pz] of [[x0, z0], [x1, z1]]) {
          const top = yAt(px, pz) - 1.6, bot = Math.min(this.heightAt(px, pz), WATER_Y) - 2;
          if (top - bot < 2) continue;
          B.box(px - 2, bot, pz - 2, px + 2, top, pz + 2, { color: pier });
        }
      }
    }
    const m = new THREE.Mesh(B.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.castShadow = true;
    m.receiveShadow = true;
    this.group.add(m);
  }
}

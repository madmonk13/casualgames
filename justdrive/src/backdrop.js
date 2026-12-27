// What you see past the edge of town: the water, the rest of the city round it, everyone else's
// buildings, the bridges you can't drive (bridges.js has the ones you can), and boats where the city
// has them. Also the stadiums and the fountain, which are in town. None of the rest is reachable:
// the walls along the water and the barriers at the edge keep you in.
//
// The ground's one heightfield over the whole view (CITY.view), a cell every STEP metres. Each node
// is water (its bed, under the water), town (hidden under the city's own street, likewise sunk), or
// land: then its height carries the city's hills on out, sloping down to the water's edge, unless
// the city says otherwise (CITY.landHeight: a mountain behind one bank, or nothing but flat).

import * as THREE from 'three';
import { MAP, CITY } from './mapdata.js';
import { ChunkedBuilder, Builder, PolyIndex, ring, polyArea, windowTextures, WATER_Y, CURB, groundAO, heightAt as cityHeight } from './city.js';
import { SCENERY } from './bridgedata.js';
import { hash2 } from './rng.js';
import { addLamp } from './nightlights.js';
import { worldDetail } from './look.js';

const [X0, X1, Z0, Z1] = CITY.view || [-2300, 2300, -1900, 1900], STEP = 16;
const BED = WATER_Y - (CITY.bed ?? 5); // the bed under the water (and under town)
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
    this.buildStadiums();
    this.buildBridges();
    if (CITY.boats) this.buildBoats();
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
    // how far each node is from the water (dist), and from town (dTown), in metres
    const D = STEP, DD = STEP * Math.SQRT2;
    const chamfer = (is) => {
      const dist = new Float32Array(N).fill(1e9);
      for (let k = 0; k < N; k++) if (is(k)) dist[k] = 0;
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
      return dist;
    };
    const dist = chamfer((k) => kind[k] === 1);
    const dTown = CITY.landHeight ? chamfer((k) => kind[k] === 2) : null;
    // which bank each piece of land is on, where the city cares (flooded from a point on each)
    let bank = null;
    if (CITY.banks) {
      bank = new Uint8Array(N);
      for (const [sx, sz, b] of CITY.banks) {
        let i = Math.round((sx - X0) / STEP), j = Math.round((sz - Z0) / STEP);
        const stack = [j * nx + i];
        while (stack.length) {
          const k = stack.pop();
          if (bank[k] || kind[k] !== 0) continue;
          bank[k] = b;
          i = k % nx;
          j = (k - i) / nx;
          // (not along the very edge of the view: a river that stops a cell short of it would
          // join the banks round its end there)
          if (i > 1) stack.push(k - 1);
          if (i < nx - 2) stack.push(k + 1);
          if (j > 1) stack.push(k - nx);
          if (j < nz - 2) stack.push(k + nx);
        }
      }
      // the edge itself goes with the land just inside it
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          if (i > 0 && i < nx - 1 && j > 0 && j < nz - 1) continue;
          const k = j * nx + i, ii = Math.min(nx - 2, Math.max(1, i)), jj = Math.min(nz - 2, Math.max(1, j));
          if (kind[k] === 0) bank[k] = bank[jj * nx + ii];
        }
      }
    }
    const h = new Float32Array(N);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i, x = X0 + i * STEP, z = Z0 + j * STEP;
        if (kind[k]) {
          // (under town's own dry land: just under its street, so the ground runs out from under
          // the edge instead of diving down to meet it)
          h[k] = kind[k] === 2 && this.waterIndex.find(x, z) < 0 ? cityHeight(x, z) - 0.4 : BED;
          continue;
        }
        // the rest of the city: the hills carry on out past the edge, down to the water's edge
        // along the shore (or as the city has it)
        const d = dist[k], n = (hash2(i, j, 41) - 0.5) * 3;
        h[k] = CITY.landHeight
          ? CITY.landHeight({ x, z, d, n, town: dTown[k], bank: bank ? bank[k] : 0, smooth })
          : 0.5 + Math.max(0, cityHeight(x, z)) * smooth(0, 90, d) + n * smooth(60, 200, d);
      }
    }
    // right next to town's dry land, no higher than its sidewalk: the cell between rises from under
    // the street, and from any higher out here it came up through an open stretch of pavement in shards
    for (let j = 1; j < nz - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        if (kind[k]) continue;
        let by = false;
        for (let dj = -1; dj <= 1 && !by; dj++) for (let di = -1; di <= 1; di++) if (kind[k + dj * nx + di] === 2 && h[k + dj * nx + di] > BED) by = true;
        if (by) h[k] = Math.min(h[k], cityHeight(X0 + i * STEP, Z0 + j * STEP) + CURB - 0.08);
      }
    }
    // the shore where the map has it, not a cell's width off: each node under the water next to dry
    // land set as deep as puts the water's edge, on the way up to that land, right on the line
    // (from a node's being wet or dry alone, the shore came out in steps a cell wide)
    {
      const G = 64, segs = new Map();
      for (const flat of MAP.water) {
        const r = ring(flat);
        for (let s = 0; s < r.length; s++) {
          const [ax, az] = r[s], [bx, bz] = r[(s + 1) % r.length];
          for (let gx = Math.floor(Math.min(ax, bx) / G); gx <= Math.floor(Math.max(ax, bx) / G); gx++) {
            for (let gz = Math.floor(Math.min(az, bz) / G); gz <= Math.floor(Math.max(az, bz) / G); gz++) {
              const key = gx * 4096 + gz;
              if (!segs.has(key)) segs.set(key, []);
              segs.get(key).push([ax, az, bx, bz]);
            }
          }
        }
      }
      // how far (x, z) is from the shore, looking no further than a cell or two
      const shore = (x, z) => {
        let best = Infinity;
        const gx0 = Math.floor(x / G), gz0 = Math.floor(z / G);
        for (let gx = gx0 - 1; gx <= gx0 + 1; gx++) {
          for (let gz = gz0 - 1; gz <= gz0 + 1; gz++) {
            for (const [ax, az, bx, bz] of segs.get(gx * 4096 + gz) || []) {
              const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
              const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
              best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
            }
          }
        }
        return best;
      };
      const far = new Map(), dOf = (k) => {
        if (!far.has(k)) far.set(k, shore(X0 + (k % nx) * STEP, Z0 + Math.floor(k / nx) * STEP));
        return far.get(k);
      };
      for (let j = 1; j < nz - 1; j++) {
        for (let i = 1; i < nx - 1; i++) {
          const k = j * nx + i;
          if (kind[k] !== 1) continue;
          let sum = 0, n = 0;
          for (let dj = -1; dj <= 1; dj++) {
            for (let di = -1; di <= 1; di++) {
              const l = k + dj * nx + di;
              if (kind[l] !== 0 || h[l] <= WATER_Y) continue;
              const dw = dOf(k), dl = Math.max(0.5, dOf(l));
              if (dw > 2 * STEP) continue;
              // (straight across to l, the water's edge then falls where the map's shore crosses)
              sum += WATER_Y - (h[l] - WATER_Y) * (dw / dl);
              n++;
            }
          }
          if (n) h[k] = Math.max(WATER_Y - 60, Math.min(WATER_Y - 0.05, sum / n));
        }
      }
    }
    this.h = h;
    this.nx = nx;
    this.nz = nz;
    // the mesh, in chunks (so the ground behind you isn't drawn); shaded green to rock up the slopes
    const B = new ChunkedBuilder(BIG);
    const grass = new THREE.Color(0x7d9a5c), steep = new THREE.Color(0x6f6a58), bed = new THREE.Color(0x4f5a4e), paved = new THREE.Color(0x8c8f8c);
    const c = new THREE.Color();
    const sand = new THREE.Color(0xe8d6a8), flatGrass = new THREE.Color(0x79a85a), flatPaved = new THREE.Color(0x9a9c98), sandBed = new THREE.Color(0xc9b98f);
    const looks = { sand, grass: flatGrass, paved: flatPaved };
    const colorAt = (k, slope) => {
      if (kind[k] === 1 || h[k] < -1) return CITY.landColor ? sandBed : bed;
      if (CITY.landColor) return looks[CITY.landColor({ x: X0 + (k % nx) * STEP, i: k % nx, j: Math.floor(k / nx), hash2 })];
      // (the flat banks built up: grey; slopes wooded; the steep faces rock)
      if (h[k] < 3 && slope < 0.1) return paved;
      return c.copy(grass).lerp(steep, Math.min(1, slope * 1.2));
    };
    const P = (i, j) => [X0 + i * STEP, h[j * nx + i], Z0 + j * STEP];
    // each node's own shade, from the slope round it (blended across each cell: one flat shade a
    // cell made the hillsides a patchwork of squares)
    // and its own normal (one to a cell lit each cell flat, the hills faceted in squares)
    const shade = new Array(N), norm = new Array(N);
    const node = (k) => {
      if (!shade[k]) {
        const i = k % nx, j = (k - i) / nx;
        const i0 = Math.max(0, i - 1), i1 = Math.min(nx - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(nz - 1, j + 1);
        const gx = (h[j * nx + i1] - h[j * nx + i0]) / ((i1 - i0) * STEP), gz = (h[j1 * nx + i] - h[j0 * nx + i]) / ((j1 - j0) * STEP);
        const l = Math.hypot(gx, 1, gz);
        shade[k] = colorAt(k, Math.hypot(gx, gz)).clone();
        norm[k] = [-gx / l, 1 / l, -gz / l];
      }
      return k;
    };
    const at = (k) => shade[node(k)], nAt = (k) => norm[node(k)];
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const k = j * nx + i;
        // (nothing to draw where all four corners are under water or under town)
        if (kind[k] && kind[k + 1] && kind[k + nx] && kind[k + nx + 1]) continue;
        const a = P(i, j), b = P(i + 1, j), cc = P(i + 1, j + 1), d = P(i, j + 1);
        // facing up is clockwise in (x, z): a(i, j) d(i, j+1) c(i+1, j+1) b(i+1, j)
        const q = [k, k + nx, k + nx + 1, k + 1];
        B.quad(a, d, cc, b, q.map(nAt), undefined, q.map(at));
      }
    }
    B.meshes(this.group, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.25, 0.5), { shadow: false });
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
    const area = CITY.boats;
    for (let i = 0; i < 1400 && placed < 60; i++) {
      const x = area.x[0] + hash2(i, 1, 77) * (area.x[1] - area.x[0]), z = area.z[0] + hash2(i, 2, 77) * (area.z[1] - area.z[0]);
      const kind = hash2(i, 3, 77);
      const big = kind > 0.86;
      if (!open(x, z, big ? 45 : 22)) continue;
      // (fewer far out at sea or past the ends of town: most in the bay)
      if (x < area.far && hash2(i, 4, 77) < 0.6) continue;
      if (Math.abs(z) > area.ends && hash2(i, 9, 77) < 0.5) continue;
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

  // the ground's height at (x, z), from the heightfield
  heightAt(x, z) {
    const fi = (x - X0) / STEP, fj = (z - Z0) / STEP;
    const i = Math.max(0, Math.min(this.nx - 2, Math.floor(fi))), j = Math.max(0, Math.min(this.nz - 2, Math.floor(fj)));
    const u = Math.max(0, Math.min(1, fi - i)), v = Math.max(0, Math.min(1, fj - j)), H = this.h, n = this.nx;
    const a = H[j * n + i], b = H[j * n + i + 1], c = H[(j + 1) * n + i + 1], d = H[(j + 1) * n + i];
    // (on the very triangle drawn, a-d-c or a-c-b: a smooth blend of the four corners isn't where
    // the ground is, and things laid on it sank into the crease along the diagonal)
    return v > u ? a + (c - d) * u + (d - a) * v : a + (b - a) * u + (c - b) * v;
  }

  // ---------- the rivers ----------
  buildWater() {
    const g = new THREE.PlaneGeometry(X1 - X0 + 2000, Z1 - Z0 + 2000).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({ color: CITY.waterColor ?? 0x4f6f72 });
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
      // each point's two corners, on the ground...
      const L = fine.map(([x, z], i) => [x - side[i][0], 0, z - side[i][1]]), R = fine.map(([x, z], i) => [x + side[i][0], 0, z + side[i][1]]);
      for (const p of [...L, ...R]) p[1] = y(p[0], p[2]);
      // ...then raised where the ground bulges up between them (over a ridge in the hills' mesh the
      // flat piece of road cut into it, and the grass showed through in shards)
      if (y === hills) {
        for (let i = 1; i < fine.length; i++) {
          const q = [L[i - 1], R[i - 1], R[i], L[i]];
          let lift = 0;
          for (const [s, t] of [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.15], [0.5, 0.85], [0.15, 0.15], [0.85, 0.85], [0.15, 0.85], [0.85, 0.15]]) {
            const lx = q[0][0] + (q[3][0] - q[0][0]) * s, lz = q[0][2] + (q[3][2] - q[0][2]) * s, ly = q[0][1] + (q[3][1] - q[0][1]) * s;
            const rx = q[1][0] + (q[2][0] - q[1][0]) * s, rz = q[1][2] + (q[2][2] - q[1][2]) * s, ry = q[1][1] + (q[2][1] - q[1][1]) * s;
            lift = Math.max(lift, hills(lx + (rx - lx) * t, lz + (rz - lz) * t) - LIFT * 0.4 - (ly + (ry - ly) * t));
          }
          if (lift > 0) for (const p of q) p[1] += lift;
        }
      }
      for (let i = 1; i < fine.length; i++) B.quad(L[i - 1], R[i - 1], R[i], L[i], up, undefined, c);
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
    const tints = (CITY.sceneryTints || [0xc98a6e, 0xd8c0a4, 0xc6c3bb, 0xe6d8c4, 0xb9775e, 0xe9e2d6, 0xa9a49c, 0x9aa7b0]).map((c) => new THREE.Color(c));
    const roofC = new THREE.Color(0x6d727a);
    walls.ao = (x, y, z) => groundAO(y - (this._base ?? 0));
    MAP.scenery.forEach(([hgt, flat], n) => {
      const r = ring(flat);
      if (polyArea(r) < 0) r.reverse();
      // it stands on its lowest corner (so it never floats on a slope)
      let base = Infinity;
      for (const [x, z] of r) base = Math.min(base, this.heightAt(x, z));
      if (base < WATER_Y + 1) return; // (in the river: a bit of an old pier, a barge)
      // (and where it'd be half buried in a hillside, none, in a city whose steep slopes are left
      // bare: CITY.bareSlopes)
      let top = base;
      for (const [x, z] of r) top = Math.max(top, this.heightAt(x, z));
      const [mx, mz] = r.reduce(([ax, az], [x, z]) => [ax + x / r.length, az + z / r.length], [0, 0]);
      top = Math.max(top, this.heightAt(mx, mz));
      if (CITY.bareSlopes && top - base > Math.max(3, hgt * 0.4)) {
        this.buried = (this.buried || 0) + 1;
        return;
      }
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
    const band = new THREE.Color(0x3c4550), fence = new THREE.Color(0x2f5a3a), pierC = new THREE.Color(0xd6d3cc), light = new THREE.Color(0xf4f2e8);
    // a bowl of stands round an ellipse: from the field's edge (r0) up and out to the rim (r1, top),
    // between angles a0 and a1 (a ballpark's open toward the outfield)
    const bowl = (cx, cz, rx, rz, rot, a0, a1, top, open) => {
      const y = Math.max(this.heightAt(cx, cz), CURB) + 0.12, n = 48;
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
        // and the outside wall: concrete below, a dark band of concourse windows, concrete again
        const out = [(C[0] + D[0]) / 2 - cx, 0, (C[2] + D[2]) / 2 - cz];
        const W = (lo, hi, col) => B.face(P(t0, 1.35, y + lo), P(t1, 1.35, y + lo), P(t1, 1.35, y + hi), P(t0, 1.35, y + hi), out, col);
        W(-1, top * 0.45, stands);
        W(top * 0.45, top * 0.75, band);
        W(top * 0.75, top, stands);
        // (a pier every so often, standing out of it)
        if (k % 4 === 0) {
          const a = P(t0, 1.36, y - 1), b2 = P(t0 + (t1 - t0) * 0.35, 1.36, y - 1);
          B.face(a, b2, [b2[0], y + top + 1.2, b2[2]], [a[0], y + top + 1.2, a[2]], out, pierC);
        }
        // the rim
        const G = P(t0, 1.38, y + top + 1.2), H = P(t1, 1.38, y + top + 1.2);
        B.face(D, C, H, G, [(D[0] + C[0]) / 2 - cx, 0, (D[2] + C[2]) / 2 - cz], gold);
      }
      // the open end closed off where the collision is (the rim's line): a wall round the gap
      // (the ballpark's a low outfield wall, the bowl's end a full one) and a scoreboard over it
      const g0 = a1, g1 = a0 + Math.PI * 2, m = 12;
      for (let k = 0; k < m; k++) {
        const t0 = g0 + ((g1 - g0) * k) / m, t1 = g0 + ((g1 - g0) * (k + 1)) / m;
        const A = P(t0, 1.38, y - 1), Bq = P(t1, 1.38, y - 1), C = P(t1, 1.38, y + open), D = P(t0, 1.38, y + open);
        const out = [(A[0] + Bq[0]) / 2 - cx, 0, (A[2] + Bq[2]) / 2 - cz];
        B.face(A, Bq, C, D, out, open < 10 ? fence : stands);
        B.face(Bq, A, D, C, [-out[0], 0, -out[2]], open < 10 ? fence : stands);
        if (open >= 10) {
          const lo = P(t0, 1.381, y + open * 0.45), hi = P(t1, 1.381, y + open * 0.45);
          B.face(lo, hi, P(t1, 1.381, y + open * 0.75), P(t0, 1.381, y + open * 0.75), out, band);
        }
        B.face(D, C, P(t1, 1.36, y + open), P(t0, 1.36, y + open), [0, 1, 0], gold);
      }
      // (the scoreboard: a dark board standing on the wall at the gap's middle, both faces)
      const mid = (g0 + g1) / 2, sw = (g1 - g0) * 0.18;
      const S0 = P(mid - sw, 1.37, y - 1), S1 = P(mid + sw, 1.37, y - 1), sTop = y + open + 12;
      const sOut = [S0[0] + S1[0] - 2 * cx, 0, S0[2] + S1[2] - 2 * cz];
      B.face(S0, S1, [S1[0], sTop, S1[2]], [S0[0], sTop, S0[2]], sOut, seats);
      B.face(S1, S0, [S0[0], sTop, S0[2]], [S1[0], sTop, S1[2]], [-sOut[0], 0, -sOut[2]], seats);
    };
    // light towers round each: a mast and a bank of lamps on top
    const masts = (st) => {
      for (let k = 0; k < 4; k++) {
        const a = Math.PI / 4 + (k * Math.PI) / 2, lx = Math.cos(a) * st.rx * 1.3, lz = Math.sin(a) * st.rz * 1.3;
        const x = st.x + lx * Math.cos(st.rot) - lz * Math.sin(st.rot), z = st.z + lx * Math.sin(st.rot) + lz * Math.cos(st.rot), y = CURB;
        B.box(x - 0.5, y, z - 0.5, x + 0.5, y + 42, z + 0.5, { color: pierC });
        B.box(x - 3, y + 40, z - 3, x + 3, y + 45, z + 3, { color: light });
      }
    };
    for (const st of MAP.stadiums || []) {
      masts(st);
      if (st.kind === 'ball') bowl(st.x, st.z, st.rx, st.rz, st.rot, -Math.PI / 2 + 0.8, -Math.PI / 2 + 0.8 + Math.PI * 1.3, 20, 5);
      else bowl(st.x, st.z, st.rx, st.rz, st.rot, 0.35, Math.PI * 2 - 0.35, 28, 18);
    }
    // round each stadium, parking lots: rows of painted bays two deep with an aisle between,
    // square to the stadium, filling its lawn outside a concourse round the stands; and at the
    // Point, footpaths to the fountain. All flat paint, nothing to hit.
    const G = new Builder();
    const asphalt = new THREE.Color(0x55585e), paint = new THREE.Color(0xe8e8e2), path = new THREE.Color(0xcbc3b2);
    const flat = (pts, y, col) => G.face([pts[0][0], y, pts[0][1]], [pts[1][0], y, pts[1][1]], [pts[2][0], y, pts[2][1]], [pts[3][0], y, pts[3][1]], [0, 1, 0], col);
    const parkRing = (x, z) => {
      for (const p of MAP.parks) {
        const r = ring(p.r);
        let c = false;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [xi, zi] = r[i], [xj, zj] = r[j];
          if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
        }
        if (c) return r;
      }
      return null;
    };
    const inRing = (r, x, z) => {
      let c = false;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, zi] = r[i], [xj, zj] = r[j];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
      }
      return c;
    };
    for (const st of MAP.stadiums || []) {
      const r = parkRing(st.x, st.z);
      if (!r) continue;
      const cs = Math.cos(st.rot), sn = Math.sin(st.rot);
      const W = (u, v) => [st.x + u * cs - v * sn, st.z + u * sn + v * cs];
      const clear = (u, v) => (u / (st.rx * 1.55)) ** 2 + (v / (st.rz * 1.55)) ** 2 > 1;
      const BAY = 2.8, DEEP = 5.5, PERIOD = 2 * DEEP + 7, y = CURB + 0.05;
      const U = st.rx * 2.6, V = st.rz * 2.8;
      for (let v0 = -V; v0 < V; v0 += PERIOD) {
        for (let u0 = -U; u0 < U; u0 += BAY) {
          // the two bays and the aisle beside them
          for (const [a, b, bay] of [[0, DEEP, true], [DEEP, 2 * DEEP, true], [2 * DEEP, PERIOD, false]]) {
            const c = [W(u0, v0 + a), W(u0 + BAY, v0 + a), W(u0 + BAY, v0 + b), W(u0, v0 + b)];
            if (!c.every(([x, z]) => inRing(r, x, z)) || ![[u0, v0 + a], [u0 + BAY, v0 + a], [u0 + BAY, v0 + b], [u0, v0 + b]].every(([u, v]) => clear(u, v))) continue;
            flat(c, y, asphalt);
            if (bay) flat([W(u0, v0 + a + 0.3), W(u0 + 0.14, v0 + a + 0.3), W(u0 + 0.14, v0 + b - 0.3), W(u0, v0 + b - 0.3)], y + 0.02, paint);
          }
        }
      }
    }
    const pointPark = MAP.parks.find((p) => p.n === 'Point State Park');
    if (pointPark && MAP.fountain) {
      const [fx, fz] = MAP.fountain, y = CURB + 0.05, w = 2.2;
      const walk = (ax, az, bx, bz) => {
        const L = Math.hypot(bx - ax, bz - az), nx = (-(bz - az) / L) * w, nz = ((bx - ax) / L) * w;
        flat([[ax - nx, az - nz], [bx - nx, bz - nz], [bx + nx, bz + nz], [ax + nx, az + nz]], y, path);
      };
      const ring0 = ring(pointPark.r), x0 = Math.min(...ring0.map((p) => p[0])) + 1;
      // the promenade down the middle to the fountain, and two diagonals in from the corners
      walk(x0, fz, fx - 23, fz);
      walk(x0 + 6, fz + 70, fx - 21, fz + 8);
      walk(x0 + 6, fz - 70, fx - 21, fz - 8);
      // a ring round the basin
      const n = 28;
      for (let k = 0; k < n; k++) {
        const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
        flat([[fx + Math.cos(a0) * 19, fz + Math.sin(a0) * 19], [fx + Math.cos(a1) * 19, fz + Math.sin(a1) * 19], [fx + Math.cos(a1) * 24, fz + Math.sin(a1) * 24], [fx + Math.cos(a0) * 24, fz + Math.sin(a0) * 24]], y, path);
      }
    }
    const gm = new THREE.Mesh(G.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    gm.receiveShadow = true;
    this.group.add(gm);
    // the fountain at the Point: a round basin, and its jet
    if (MAP.fountain) {
      const [fx, fz] = MAP.fountain, n = 32, R = 16, y = CURB + 0.06;
      const rim = new THREE.Color(0xc9c6bf), water = new THREE.Color(0x5aa0b8), spray = new THREE.Color(0xeef6fa);
      const ringPts = [];
      for (let k = 0; k < n; k++) ringPts.push([fx + Math.cos((k / n) * Math.PI * 2) * R, fz + Math.sin((k / n) * Math.PI * 2) * R]);
      B.poly(ringPts, y + 0.35, water);
      for (let k = 0; k < n; k++) {
        const [x0, z0] = ringPts[k], [x1, z1] = ringPts[(k + 1) % n];
        B.face([x0, y, z0], [x1, y, z1], [x1, y + 0.7, z1], [x0, y + 0.7, z0], [x0 - fx, 0, z0 - fz], rim);
      }
      const jet = [];
      for (let k = 0; k < 8; k++) jet.push([fx + Math.cos((k / 8) * Math.PI * 2) * 1.6, fz + Math.sin((k / 8) * Math.PI * 2) * 1.6]);
      if (polyArea(jet) < 0) jet.reverse();
      B.pyramid(jet, y + 0.35, fx, y + 22, fz, spray);
    }
    // the inclines up Mount Washington: a pair of rails up the slope, a car halfway, a station at the top
    for (const inc of MAP.inclines || []) {
      const [ax, az] = inc.a, [bx, bz] = inc.b, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, vx = -uz, vz = ux;
      const rail = new THREE.Color(0x3a3a3a), car = new THREE.Color(0xd8452f), station = new THREE.Color(0x8a6a50);
      const yA = (s) => this.heightAt(ax + ux * s, az + uz * s) + 1.2;
      const n = Math.ceil(L / 8);
      for (let k = 0; k < n; k++) {
        const s0 = (L * k) / n, s1 = (L * (k + 1)) / n;
        // (one straight incline: from the foot to the top, on trestles)
        const y0 = yA(0) + (yA(L) - yA(0)) * (s0 / L), y1 = yA(0) + (yA(L) - yA(0)) * (s1 / L);
        const P = (s, v, y) => [ax + ux * s + vx * v, y, az + uz * s + vz * v];
        B.face(P(s0, -2.4, y0), P(s0, 2.4, y0), P(s1, 2.4, y1), P(s1, -2.4, y1), [0, 1, 0], rail);
        if (k % 2 === 0) {
          // a trestle leg down to the slope
          const [px, , pz] = P(s0, 0, 0), g = this.heightAt(px, pz);
          if (y0 - g > 0.5) B.box(px - 0.4, g - 1, pz - 0.4, px + 0.4, y0, pz + 0.4, { color: rail });
        }
      }
      const sm = L * 0.45, ym = yA(0) + (yA(L) - yA(0)) * 0.45, [cx, , cz] = [ax + ux * sm, 0, az + uz * sm];
      B.box(cx - 2.2, ym, cz - 2.2, cx + 2.2, ym + 3.6, cz + 2.2, { color: car });
      const top = yA(L);
      B.box(bx - 7, top - 3, bz - 7, bx + 7, top + 6, bz + 7, { color: station });
    }
    const m = new THREE.Mesh(B.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.receiveShadow = true;
    this.group.add(m);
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

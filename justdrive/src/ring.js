// The ring: the grassy bank round the outside of town (countryside.js draws it), drivable all the way
// round, from Maple Grove's fields along the backs of the edge buildings and down to the plain, to
// the harbor's headlands on the south and the coast road on the east. A ranch fence runs round its
// outside, carrying on from Maple Grove's. You get onto it out of Maple Grove, or out of town
// through the gap the highway leaves by.
//
// It's an area the city knows about (city.addArea), ahead of the highway's (whose ground out here is
// just the plain), but behind the railway's, and it leaves out Maple Grove, the harbor's land and
// the town itself. The countryside's trees on it are solid.

import * as THREE from 'three';
import { Builder, LIMIT, EDGE_DEPTH, CURB, heightAt, BANK_RUN, WEST, VERGE } from './city.js';
import { HX, HEADLAND } from './harbor.js';
import { EAST, NORTH } from './links.js';

const A = LIMIT + EDGE_DEPTH; // the backs of the edge buildings (the top of the bank)
const FOOT = -A - BANK_RUN; // Maple Grove's fields reach this far east, beyond its lawns
const HARBOR_HW = HX + HEADLAND - 2; // the harbor's land, on the south, between ±this
export const RING_N = WEST.z1 + VERGE; // its fence north and south (in line with Maple Grove's)
export const RING_E = 405; // and east, short of the coast road (XC 430, less its half width and some)
// (though the ground's the ring's out to past the coast road: jump the fence and you come down on
// the bank, not under it)
const GROUND_E = 455;

// a hump on the east bank, above the coast road: come down the bank at it and it throws you out over
// the fence and down onto the road. Along x it rises (steeper and steeper) from x0 to its lip at xc,
// then drops away again by x1; across z it's flat-topped for hw, with rounded shoulders out to hw + sh
export const HILL = { x0: 386, xc: 401, x1: 404.5, z: -140, hw: 6, sh: 7, h: 4 };
export function hillAt(x, z) {
  const H = HILL;
  if (x <= H.x0 || x >= H.x1) return 0;
  const d = Math.abs(z - H.z);
  if (d >= H.hw + H.sh) return 0;
  const across = d <= H.hw ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (d - H.hw)) / H.sh);
  const along = x <= H.xc ? ((x - H.x0) / (H.xc - H.x0)) ** 3 : 0.5 + 0.5 * Math.cos((Math.PI * (x - H.xc)) / (H.x1 - H.xc));
  return H.h * along * across;
}

export class Ring {
  constructor(scene, { city, countryside }) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.cs = countryside;
    // (as bands round the town rather than one box over it all, so the town's own lookups, which
    // are most of them, never have to ask it: the north and south, less Maple Grove and the
    // harbor's land, and the east between them)
    const height = (x, z) => this.height(x, z), notGrove = (x, z) => !(x <= WEST.x1 && Math.abs(z) <= WEST.z1);
    const bands = [
      { x0: FOOT, x1: GROUND_E, z0: LIMIT, z1: RING_N, contains: notGrove },
      { x0: FOOT, x1: -HARBOR_HW, z0: -RING_N, z1: -LIMIT, contains: notGrove },
      { x0: HARBOR_HW, x1: GROUND_E, z0: -RING_N, z1: -LIMIT },
      { x0: LIMIT, x1: GROUND_E, z0: -LIMIT, z1: LIMIT },
    ];
    for (const band of bands) city.addArea({ ...band, height }, true);
    // the countryside's trees on it, solid
    for (const [x, z, s] of countryside.trees || []) {
      if (!this.contains(x, z) || x > RING_E - 1 || Math.abs(z) > RING_N - 1) continue;
      const h = 0.3 * s;
      city.addSolid(x - h, z - h, x + h, z + h, 'tree', 3);
    }
    this.buildFence(city);
    this.buildHill();
  }

  // the minimap: grass all round (the harbor, Maple Grove and the town go over it)
  drawMap(ctx, tx, tz, k) {
    ctx.fillStyle = '#86b86a';
    ctx.fillRect(tx(RING_E), tz(RING_N), (RING_E - FOOT) * k, 2 * RING_N * k);
  }

  contains(x, z) {
    if (Math.max(Math.abs(x), Math.abs(z)) < LIMIT) return false; // the town
    if (x <= WEST.x1 && Math.abs(z) <= WEST.z1) return false; // Maple Grove
    if (z < -LIMIT && Math.abs(x) < HARBOR_HW) return false; // the harbor, its land, and the tunnel out to it
    return true;
  }

  // the town's own ground behind the edge buildings, then the bank down to the plain
  height(x, z) {
    if (Math.abs(x) < A && Math.abs(z) < A) return heightAt(x, z) + CURB;
    return (this.cs.bankAt(x, z) ?? -0.4) + hillAt(x, z);
  }

  // the hump: a grassy patch over the bank, a metre at a time (a touch over it at its edges, so the
  // two don't flicker)
  buildHill() {
    const B = new Builder(), H = HILL, z0 = H.z - H.hw - H.sh, z1 = H.z + H.hw + H.sh;
    const G = new THREE.Color(0x74ad57);
    const y = (x, z) => this.height(x, z) + 0.04;
    for (let x = H.x0; x < H.x1 - 1e-6; x += 1) {
      for (let z = z0; z < z1 - 1e-6; z += 1) {
        const xb = Math.min(H.x1, x + 1), zb = Math.min(z1, z + 1);
        B.face([x, y(x, z), z], [x, y(x, zb), zb], [xb, y(xb, zb), zb], [xb, y(xb, z), z], [0, 1, 0], G);
      }
    }
    const m = new THREE.Mesh(B.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.receiveShadow = true;
    this.group.add(m);
  }

  buildFence(city) {
    const segs = [];
    const run = (x0, z0, x1, z1) => {
      const l = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(l / 4);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
        segs.push({ x, z, rot: Math.atan2(x1 - x0, z1 - z0), len: l / n });
      }
    };
    // (Maple Grove's fence comes this far: suburb.js)
    // (open where the north link comes down the bank from town: links.js, whose fences carry on north)
    run(FOOT, RING_N, NORTH.x - NORTH.fence, RING_N);
    run(NORTH.x + NORTH.fence, RING_N, RING_E, RING_N);
    // (open behind the hump, so if you come down short of the road you can drive back up the bank)
    const gz0 = HILL.z - HILL.hw - HILL.sh - 10, gz1 = HILL.z + HILL.hw + HILL.sh + 10;
    run(RING_E, RING_N, RING_E, gz1);
    // (and open where the east link comes down the bank to the coast road: links.js)
    const ez = EAST.hw + EAST.side + 0.5;
    run(RING_E, gz0, RING_E, EAST.z + ez);
    run(RING_E, EAST.z - ez, RING_E, -RING_N);
    run(RING_E, -RING_N, HARBOR_HW, -RING_N);
    run(HARBOR_HW, -RING_N, HARBOR_HW, -A);
    run(-HARBOR_HW, -A, -HARBOR_HW, -RING_N);
    run(-HARBOR_HW, -RING_N, FOOT, -RING_N);
    const parts = [
      new THREE.BoxGeometry(0.2, 1.4, 0.2).translate(0, 0.7, 2),
      new THREE.BoxGeometry(0.08, 0.16, 4).translate(0, 1.15, 0),
      new THREE.BoxGeometry(0.08, 0.16, 4).translate(0, 0.65, 0),
    ].map((g) => g.toNonIndexed());
    const geo = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) {
      const arrs = parts.map((g) => g.getAttribute(name).array), arr = new Float32Array(arrs.reduce((n, a) => n + a.length, 0));
      let o = 0;
      for (const a of arrs) arr.set(a, (o += a.length) - a.length);
      geo.setAttribute(name, new THREE.BufferAttribute(arr, 3));
    }
    const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0x8a6a4a }), segs.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    segs.forEach((s, k) => {
      const y = this.height(s.x, s.z) - 0.05;
      im.setMatrixAt(k, m.compose(p.set(s.x, y, s.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.rot), sc.set(1, 1, s.len / 4)));
      const sld = city.addSolidRotated(s.x, s.z, 0.25, s.len / 2 + 0.1, s.rot, 'wall', 1.4);
      sld.y0 = y - 2;
      sld.y1 = y + 1.4;
    });
    im.castShadow = true;
    im.computeBoundingSphere();
    this.group.add(im);
  }
}

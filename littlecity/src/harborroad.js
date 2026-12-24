// Harbor Road: the fork in the loop that leads to the suburb. At the foot of the tunnel, where the
// loop turns east along the quay for the highway, the quay road also carries on west, through a
// cut in the harbor's west headland, down onto the plain, and round in a long sweeping bend north
// across the farmland to Maple Grove's south fence, where it becomes Harbor Rd and meets Maple
// Loop at the foot of Elm St. So there's a second circuit: town, tunnel, harbor, Harbor Road,
// Maple Grove, and back into town along Mill Rd or Orchard Rd.
//
// Its line is three pieces (straight west, a quarter circle, straight north), so the distance to
// it and how far along it a point is are worked out directly. The corridor between its two ranch
// fences is an area the city knows about (city.addArea with a shape), so you can drive on the
// verges too; the fences keep you in.

import * as THREE from 'three';
import { worldDetail } from './look.js';
import { ChunkedBuilder, WEST, VERGE } from './city.js';
import { QUAY_Y, HX, HEADLAND, HARBOR_ROAD_Z, WEST_CUT_HW, signMesh } from './harbor.js';
import { mulberry32 } from './rng.js';

const PLAIN = -0.4;
const LIFT = 0.05; // the road over the plain (as the suburb's streets are)
export const HR_HW = 5; // the road: a 3.5 m lane and a 1.5 m shoulder each way
export const HR_FENCE = 12; // the fences, either side of the centre line
const FENCE = HR_FENCE;
const WIDE = FENCE + 1.5; // the drivable corridor (just past the fences)
const X0 = -12; // it starts at the west edge of the tunnel's road, on the quay
const XA = -470, RA = 250; // the bend: from heading west at (XA, Z0) round to heading north
const Z0 = HARBOR_ROAD_Z;
const CX = XA - RA, CZ = Z0 + RA; // the bend's centre is (XA, CZ); it ends at (CX, CZ)
const ZE = WEST.z0; // and the road reaches the suburb's fence here
const L0 = X0 - XA, L1 = (RA * Math.PI) / 2, L2 = ZE - CZ;
const LEN = L0 + L1 + L2;
export const HR_LEN = LEN;
const CUT_OUT = -(HX + HEADLAND); // the outside face of the west headland
const DOWN0 = X0 - CUT_OUT + 2, DOWN1 = DOWN0 + 60; // it comes down from the quay to the plain between these
const QUAY_END = X0 + HX; // (and it's on the quay itself up to here)
const SPEED = 20; // m/s, for the traffic out on the open road

const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);

// the road's height s metres along it
export function roadY(s) {
  if (s <= DOWN0) return QUAY_Y;
  if (s >= DOWN1) return PLAIN + LIFT;
  return lerp(QUAY_Y, PLAIN + LIFT, ease((s - DOWN0) / (DOWN1 - DOWN0)));
}

// the point s along the line: { x, z, fx, fz (heading), y }
export function along(s) {
  let x, z, fx, fz;
  if (s <= L0) [x, z, fx, fz] = [X0 - s, Z0, -1, 0];
  else if (s <= L0 + L1) {
    const a = -Math.PI / 2 - (s - L0) / RA; // round the bend, clockwise seen from above
    [x, z, fx, fz] = [XA + RA * Math.cos(a), CZ + RA * Math.sin(a), Math.sin(a), -Math.cos(a)];
  } else [x, z, fx, fz] = [CX, CZ + (s - L0 - L1), 0, 1];
  return { x, z, fx, fz, y: roadY(s) };
}

// where (x, z) is relative to the line: { s (how far along), d (signed, as off() in the constructor offsets) }
export function project(x, z) {
  if (x >= XA) return { s: X0 - x, d: Z0 - z };
  if (z >= CZ) return { s: L0 + L1 + (z - CZ), d: CX - x };
  const a = Math.atan2(z - CZ, x - XA); // in [-pi, -pi/2] round the bend
  const t = Math.max(0, Math.min(L1, (-Math.PI / 2 - (a > 0 ? a - 2 * Math.PI : a)) * RA));
  return { s: L0 + t, d: Math.hypot(x - XA, z - CZ) - RA };
}

// how far (x, z) is from the road's centre line (for keeping fields' trees and farms off it)
export function harborRoadDist(x, z) {
  const p = project(x, z);
  if (p.s < 0) return Math.hypot(x - X0, z - Z0);
  if (p.s > LEN) return Math.hypot(x - CX, z - ZE);
  return Math.abs(p.d);
}

export class HarborRoad {
  constructor(scene, city) {
    this.city = city;
    this.group = new THREE.Group();
    scene.add(this.group);
    const C = (hex) => new THREE.Color(hex);
    const UP = [0, 1, 0];

    // ---------- where you can drive: between the fences, from the quay's edge to the suburb ----------
    const sMin = X0 + HX; // (the quay itself is the harbor's)
    this.contains = (x, z) => {
      if (x > -HX || z > ZE) return false;
      const p = project(x, z);
      return p.s >= sMin - 1 && p.s <= LEN + 1 && Math.abs(p.d) < WIDE;
    };
    this.height = (x, z) => {
      const p = project(x, z);
      return roadY(Math.max(0, Math.min(LEN, p.s))) - (Math.abs(p.d) > HR_HW ? 0.03 : 0);
    };
    city.addArea({ x0: CX - WIDE, x1: -HX, z0: Z0 - WIDE, z1: ZE, height: this.height, contains: this.contains });

    // ---------- the road, its verges and paint ----------
    const G = new ChunkedBuilder(), P = new ChunkedBuilder(), B = new ChunkedBuilder();
    const ROAD = C(0x55585f), VERGE = C(0x78b45a), GRAVEL = C(0x8d8a80), WHITE = C(0xf2f2ee), YELLOW = C(0xf2c230), FENCEC = C(0x8a6a4a);
    const STEP = 4;
    const ss = [];
    for (let s = 0; s < LEN; s += STEP) ss.push(s);
    ss.push(LEN);
    const off = (q, d, y) => [q.x - q.fz * d, y, q.z + q.fx * d]; // d to the right of the heading
    let dash = 0;
    for (let k = 0; k < ss.length - 1; k++) {
      const s0 = ss[k], s1 = ss[k + 1], a = along(s0), b = along(s1);
      const onQuay = s1 <= QUAY_END;
      const inCut = s0 < X0 - CUT_OUT;
      const strip = (bld, d0, d1, y0, y1, c) => bld.face(off(a, d0, y0), off(b, d0, y1), off(b, d1, y1), off(a, d1, y0), UP, c);
      if (!onQuay) {
        strip(G, -HR_HW, HR_HW, a.y, b.y, ROAD);
        for (const sg of [-1, 1]) {
          const [d0, d1] = sg < 0 ? [-WIDE, -HR_HW] : [HR_HW, WIDE];
          strip(G, d0, d1, a.y - 0.03, b.y - 0.03, inCut ? GRAVEL : VERGE);
          // where it's up on its embankment coming down to the plain, the embankment's sides
          if (!inCut && a.y > PLAIN + 0.2) {
            const d = sg * WIDE, e = sg * (WIDE + (a.y - PLAIN) * 1.6), e2 = sg * (WIDE + (b.y - PLAIN) * 1.6);
            B.face(off(a, d, a.y - 0.03), off(b, d, b.y - 0.03), off(b, e2, PLAIN - 0.05), off(a, e, PLAIN - 0.05), UP, VERGE);
          }
        }
      }
      // paint: white edge lines out of the quay, and a dashed yellow centre line all the way
      const py0 = a.y + (onQuay ? 0.04 : 0.02), py1 = b.y + (onQuay ? 0.04 : 0.02);
      if (!onQuay) for (const d of [-HR_HW + 0.4, HR_HW - 0.55]) strip(P, d, d + 0.15, py0, py1, WHITE);
      dash += s1 - s0;
      if (s0 > 6 && Math.floor(dash / 6) % 2 === 0) strip(P, -0.08, 0.08, py0, py1, YELLOW);
    }

    // ---------- the fences: ranch fences either side, from the headland to the suburb's ----------
    const segs = [];
    const s0 = X0 - CUT_OUT - 1;
    for (const sg of [-1, 1]) {
      for (let s = s0; s < LEN - 0.01; s += STEP) {
        const e = Math.min(LEN, s + STEP), a = along(s), b = along(e);
        const [x0, , z0] = off(a, sg * FENCE, 0), [x1, , z1] = off(b, sg * FENCE, 0);
        const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
        segs.push({ x, z, y: roadY((s + e) / 2) - 0.03, rot: Math.atan2(x1 - x0, z1 - z0), len: Math.hypot(x1 - x0, z1 - z0) });
      }
    }
    const geo = mergeAll([
      new THREE.BoxGeometry(0.2, 1.4, 0.2).translate(0, 0.7, 2),
      new THREE.BoxGeometry(0.08, 0.16, 4).translate(0, 1.15, 0),
      new THREE.BoxGeometry(0.08, 0.16, 4).translate(0, 0.65, 0),
    ]);
    const fence = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: FENCEC }), segs.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    segs.forEach((f, k) => {
      fence.setMatrixAt(k, m.compose(p.set(f.x, f.y, f.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, f.rot), sc.set(1, 1, f.len / 4)));
      const sld = city.addSolidRotated(f.x, f.z, 0.25, f.len / 2 + 0.15, f.rot, 'wall', 1.4);
      sld.y0 = f.y - 2;
      sld.y1 = f.y + 1.4;
    });
    fence.castShadow = true;
    fence.computeBoundingSphere();
    this.group.add(fence);

    // ---------- trees along it, outside the fences ----------
    const r = mulberry32(5150), trees = [];
    for (let s = DOWN1; s < LEN - VERGE - 20; s += 9 + r() * 14) { // (none in the fields inside the suburb's fence)
      const sg = r() < 0.5 ? -1 : 1, a = along(s), d = sg * (FENCE + 4 + r() * 8);
      trees.push([a.x - a.fz * d, a.z + a.fx * d, 1 + r() * 0.7]);
    }
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.28, 2.6, 6).translate(0, 1.3, 0), new THREE.MeshLambertMaterial({ color: 0x6b4a32 }), trees.length);
    const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.2, 0).translate(0, 4.2, 0), new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), trees.length);
    const col = new THREE.Color();
    trees.forEach(([x, z, s], k) => {
      m.compose(p.set(x, PLAIN - 0.1, z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r() * 6.28), sc.set(s, s * (0.85 + r() * 0.4), s));
      trunk.setMatrixAt(k, m);
      crown.setMatrixAt(k, m);
      crown.setColorAt(k, col.setHSL(0.24 + r() * 0.1, 0.45, 0.26 + r() * 0.1));
    });
    for (const im of [trunk, crown]) {
      im.castShadow = true;
      im.computeBoundingSphere();
      this.group.add(im);
    }

    // ---------- signs ----------
    const POST = C(0x3b4048);
    // two posts with a sign between, at (x, z) facing the way yaw points (0: north)
    const sign = (text, x, z, yaw, y) => {
      const mesh = signMesh(text);
      mesh.position.set(x, y + 3.1, z);
      mesh.rotation.y = yaw;
      this.group.add(mesh);
      const ax = Math.cos(yaw), az = -Math.sin(yaw); // along the sign
      for (const sg of [-1, 1]) {
        const px = x + ax * sg * 3.2 - Math.sin(yaw) * 0.08, pz = z + az * sg * 3.2 - Math.cos(yaw) * 0.08;
        B.box(px - 0.1, y, pz - 0.1, px + 0.1, y + 3.8, pz + 0.1, { color: POST });
        const sld = city.addSolid(px - 0.15, pz - 0.15, px + 0.15, pz + 0.15, 'lamp', 3.8);
        sld.y0 = y - 1;
        sld.y1 = y + 3.8;
      }
    };
    // coming down out of the tunnel: the suburb's off to the left
    sign('⬅  MAPLE GROVE', X0 + 1.5 - 3.6, Z0 + 26, 0, QUAY_Y);
    // coming along the quay from the highway: straight on
    sign('⬆  MAPLE GROVE', 26, Z0 + 12, Math.PI / 2, QUAY_Y);
    // and leaving the suburb, for the way down to the harbor
    sign('⚓  HARBOR', CX - HR_HW - 4.5, ZE - 10, 0, PLAIN + LIFT);

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    B.meshes(this.group, mat, { shadow: true, receive: true });
    G.meshes(this.group, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 0.34), { shadow: false, receive: true });
    P.meshes(this.group, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 0.6), { shadow: false, receive: true });

    // ---------- for the minimap ----------
    this.map = ss.filter((s, k) => k % 4 === 0 || k === ss.length - 1).map(along);
  }

  // Its traffic's route: from the quay, out along it, and on up the suburb's Harbor Rd and Elm St
  // (ground: the suburb's height there)
  trafficRoute(ground) {
    const pts = [];
    for (let s = 0; s < LEN; s += 4) {
      const a = along(s);
      pts.push({ x: a.x, z: a.z, y: a.y, w: 0, limit: s < DOWN0 ? 12 : SPEED });
    }
    for (let z = ZE; z < -30; z += 4) pts.push({ x: CX, z, y: ground(CX, z), w: 0, limit: 10 });
    return pts;
  }

  // Nav points along it for the police, joined to the nearest of nodes (the suburb's) at its north
  // end, and added to them
  joinNav(nodes) {
    const mine = [];
    for (let s = X0 + HX + 6; s < LEN; s += 12) mine.push({ x: along(s).x, z: along(s).z, nb: [] });
    mine.push({ x: CX, z: ZE, nb: [] });
    for (let k = 1; k < mine.length; k++) {
      mine[k - 1].nb.push(mine[k]);
      mine[k].nb.push(mine[k - 1]);
    }
    const end = mine[mine.length - 1];
    const near = nodes.reduce((a, b) => (Math.hypot(b.x - end.x, b.z - end.z) < Math.hypot(a.x - end.x, a.z - end.z) ? b : a));
    near.nb.push(end);
    end.nb.push(near);
    nodes.push(...mine);
    // where it meets the quay: a point either side, for crossing from one place to the other
    this.quaySide = { x: -HX + 10, z: Z0 };
    this.roadSide = { x: -HX - 15, z: Z0 };
  }

  // shown when you're down at the harbor or out at the suburb (it's between them)
  update(player) {
    this.group.visible = player.z < -300 || player.x < -280;
  }

  drawMap(ctx, tx, tz, k) {
    ctx.strokeStyle = '#5b5f68';
    ctx.lineWidth = 2 * HR_HW * k;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath();
    this.map.forEach((p, n) => (n ? ctx.lineTo(tx(p.x), tz(p.z)) : ctx.moveTo(tx(p.x), tz(p.z))));
    ctx.stroke();
  }
}

// several geometries as one (position and normal only)
function mergeAll(geos) {
  const parts = geos.map((g) => g.toNonIndexed());
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const total = parts.reduce((n, g) => n + g.getAttribute(name).array.length, 0);
    const arr = new Float32Array(total);
    let o = 0;
    for (const g of parts) {
      arr.set(g.getAttribute(name).array, o);
      o += g.getAttribute(name).array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  return out;
}

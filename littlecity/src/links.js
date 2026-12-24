// More ways onto the highway, besides its ramp in the middle of town and its far end on the quay:
//
//   - the east link: one of the town's east-west streets (EAST_LINK_STREET) carries on out through a
//     gap in the east edge of town, down the bank and onto the coast road from the side, where the
//     coast road's down at its low run (on its embankment, 2 m up). A short fill at the foot of the
//     bank lifts it to the deck. So the coast road has a way off halfway down, and there's a loop:
//     town, the link, the coast road, back up and over town on the highway.
//   - the north spur: a slip road off the highway's north side, just out of town. It peels off the
//     outer lanes, swings north round a bend, runs north up the coast coming down to the plain, swings
//     west round another bend, and runs west across the fields (over Maple Brook on a bridge) to the
//     stunt yard's field, through a gap in its fence. So the yard's a straight run from the highway.
//     From there it carries on as Yard Rd (one of Maple Grove's streets: suburb.js draws it, from
//     yardLinkLine), past the end of the stunt course and down to Maple Loop.
//   - the north link: the middle north-south street carries on out through a gap in the north edge
//     of town, down the bank, through the ring's fence and up between fences to the spur's run west.
//
// None has traffic of its own (traffic keeps to its routes; the police follow you anyway). It's
// all a handful of merged meshes and an instanced fence or two, hidden while you're well away from them.
//
// The geometry here is pure (no scene), so the highway can leave its barriers out where they join it
// (linkCovers), and the countryside and the ring can keep their trees and fences off them (linkDist).

import * as THREE from 'three';
import { worldDetail } from './look.js';
import { Builder, HALF, LIMIT, EDGE_DEPTH, ROAD_W, CURB, BANK_RUN, heightAt, HIGHWAY_Z, HIGHWAY_HW, EAST_LINK_Z, NORTH_LINK_X, WEST, VERGE, YARD_FIELD } from './city.js';
import { signMesh } from './harbor.js';
import { RIVER_XC, RIVER_BAND, SPAN0 } from './river.js';
import { addLamp } from './nightlights.js';

const PLAIN = -0.4;
const ROAD_Y = PLAIN + 0.05; // a road out on the plain (as Harbor Road and the suburb's streets)
const A = LIMIT + EDGE_DEPTH; // the backs of the edge buildings: the top of the bank
const EDGE = HALF + ROAD_W / 2; // the outer streets' outer kerb
const RUN = BANK_RUN;
const W = HIGHWAY_HW;
const XC = 430; // (highway.js's) the coast road's centre line
const FILL = 2; // (highway.js's LOW) the coast road's deck, along its low run
const THICK = 1.0; // the spur's deck (a little thinner than the highway's, so their undersides don't meet)
const BAR = 0.5, BAR_H = 1.0;
const STEP = 4;
const RING_N = WEST.z1 + VERGE; // (ring.js's) the ring's north fence

// ---------- the east link ----------
export const EAST = { z: EAST_LINK_Z, hw: ROAD_W / 2, x0: EDGE, x1: XC - W, side: 3 }; // side: the fill's sloping sides, how wide
export const EAST_GAP = EAST.hw + 1; // half width of its gap in the edge buildings
const inEast = (x, z, m = 0) => x > EAST.x0 - m && x < EAST.x1 + m && Math.abs(z - EAST.z) < EAST.hw + m;

// ---------- the north spur ----------
const HW2 = 6; // half width: a 3.5 m lane and a 2.5 m shoulder each way
const SX0 = 345, SX1 = 355; // it starts on the highway's outer lanes, heading east, and bends off at SX1
const ZS = HIGHWAY_Z + W - HW2; // (so its north edge is the highway's)
const R2 = 60; // its bends' radius
const XN = SX1 + R2; // the run north, up the coast
const ZT = 440; // the second bend starts here (just past the ring's north fence)
export const SPUR_ZW = ZT + R2; // and the run west is along here
const ZW = SPUR_ZW;
const XE = YARD_FIELD.x1; // to the stunt yard's field
const C1 = [SX1, ZS + R2], C2 = [XN - R2, ZT]; // the bends' centres
const L0 = SX1 - SX0, L1 = (R2 * Math.PI) / 2, L2 = ZT - (ZS + R2), L3 = L1, L4 = C2[0] - XE;
const S1 = L0, S2 = S1 + L1, S3 = S2 + L2, S4 = S3 + L3; // where each piece starts
export const SPUR_LEN = S4 + L4;
const FENCE = 12, WIDE = FENCE + 1.5; // out on the plain: ranch fences either side, and the corridor between
const GRADE = 0.06;
// the bridge over Maple Brook: the deck from SPAN0 either side of the river's middle, and the road
// on the ground across the rest of its band
const BR0 = RIVER_XC - SPAN0, BR1 = RIVER_XC + SPAN0, BRW = HW2 + 0.6;

// ---------- the north link: the middle north-south street out of the north edge to the spur ----------
// (out through a gap in the edge buildings, down the bank, through the ring's fence and across the
// plain between fences to a T junction with the spur's run west)
export const NORTH = { x: NORTH_LINK_X, hw: ROAD_W / 2, z0: EDGE, z1: ZW - HW2, fence: ROAD_W / 2 + 6 };
export const NORTH_GAP = NORTH.hw + 1; // half width of its gap in the edge buildings

// ---------- Yard Rd: on from the spur's end, past the stunt course and down to Maple Loop ----------
// (drawn as one of Maple Grove's streets, suburb.js: north from the loop at x, round a bend, east
// to where the spur comes in through the yard's fence)
export const YARD_LINK = { x: -555, r: 40, hw: HW2 };
export function yardLinkLine(z0, step = 4) {
  const { x: X, r: R } = YARD_LINK, out = [];
  const zb = ZW - R, n = Math.max(1, Math.round((zb - z0) / step));
  for (let k = 0; k < n; k++) out.push({ x: X, z: z0 + ((zb - z0) * k) / n });
  const na = Math.ceil((R * Math.PI) / 2 / step);
  for (let k = 0; k < na; k++) {
    const a = Math.PI - ((Math.PI / 2) * k) / na;
    out.push({ x: X + R + R * Math.cos(a), z: zb + R * Math.sin(a) });
  }
  const m = Math.max(1, Math.round((XE - (X + R)) / step));
  for (let k = 0; k <= m; k++) out.push({ x: X + R + ((XE - X - R) * k) / m, z: ZW });
  return out;
}

// the point s along the spur: { x, z, fx, fz (its heading) }
export function spurAlong(s) {
  if (s <= S1) return { x: SX0 + s, z: ZS, fx: 1, fz: 0 };
  if (s <= S2) {
    const a = (s - S1) / R2;
    return { x: C1[0] + R2 * Math.sin(a), z: C1[1] - R2 * Math.cos(a), fx: Math.cos(a), fz: Math.sin(a) };
  }
  if (s <= S3) return { x: XN, z: ZS + R2 + (s - S2), fx: 0, fz: 1 };
  if (s <= S4) {
    const a = (s - S3) / R2;
    return { x: C2[0] + R2 * Math.cos(a), z: C2[1] + R2 * Math.sin(a), fx: -Math.sin(a), fz: Math.cos(a) };
  }
  return { x: C2[0] - (s - S4), z: ZW, fx: -1, fz: 0 };
}

// out past the ring's fence (the second bend and the run west): how far along (s) and how far off its
// middle (d, signed: + to its right)
function project(x, z) {
  if (x <= C2[0]) return { s: S4 + (C2[0] - x), d: ZW - z };
  const a = Math.max(0, Math.min(Math.PI / 2, Math.atan2(z - C2[1], x - C2[0])));
  return { s: S3 + a * R2, d: Math.hypot(x - C2[0], z - C2[1]) - R2 };
}

// anywhere along the spur: how far along (s) and how far off its middle (d, either way)
function spurProject(x, z) {
  if (z >= ZT) {
    const p = project(x, z);
    return { s: p.s, d: Math.abs(p.d) };
  }
  if (z >= C1[1]) return { s: S2 + z - C1[1], d: Math.abs(x - XN) };
  if (x >= SX1) return { s: S1 + R2 * Math.max(0, Math.min(Math.PI / 2, Math.atan2(x - C1[0], C1[1] - z))), d: Math.abs(Math.hypot(x - C1[0], z - C1[1]) - R2) };
  return { s: x - SX0, d: Math.abs(z - ZS) };
}
// how far along the spur the north link meets it
export const SPUR_T = S4 + C2[0] - NORTH.x;

// how far (x, z) is from the middle of the spur or the east link (for keeping trees and farms off them)
export function linkDist(x, z) {
  const seg = (ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t);
  };
  const arc = (c, a0, a1, [ex0, ez0], [ex1, ez1], r = R2) => {
    const a = Math.atan2(z - c[1], x - c[0]);
    if (a >= a0 && a <= a1) return Math.abs(Math.hypot(x - c[0], z - c[1]) - r);
    return Math.min(Math.hypot(x - ex0, z - ez0), Math.hypot(x - ex1, z - ez1));
  };
  return Math.min(
    seg(EAST.x0, EAST.z, EAST.x1, EAST.z),
    seg(SX0, ZS, SX1, ZS),
    arc(C1, -Math.PI / 2, 0, [SX1, ZS], [XN, C1[1]]),
    seg(XN, C1[1], XN, ZT),
    arc(C2, 0, Math.PI / 2, [XN, ZT], [C2[0], ZW]),
    seg(C2[0], ZW, XE, ZW),
    seg(NORTH.x, A, NORTH.x, ZW),
    seg(YARD_LINK.x, 200, YARD_LINK.x, ZW - YARD_LINK.r),
    arc([YARD_LINK.x + YARD_LINK.r, ZW - YARD_LINK.r], Math.PI / 2, Math.PI, [YARD_LINK.x, ZW - YARD_LINK.r], [YARD_LINK.x + YARD_LINK.r, ZW], YARD_LINK.r),
  );
}

// is (x, z) somewhere a link joins the highway's deck (so its barrier's left out there)?
export function linkCovers(x, z) {
  if (Math.abs(z - EAST.z) < EAST.hw + 2 && Math.abs(x - EAST.x1) < 2) return true; // (a little wider than the road: the barrier comes in 4 m lengths)
  if (x >= SX0 - 0.5 && x <= SX1) return Math.abs(z - ZS) < HW2 + 0.2;
  if (x > SX1 && z < C1[1]) return Math.abs(Math.hypot(x - C1[0], z - C1[1]) - R2) < HW2 + 0.2;
  return false;
}

// is (x, z) on the highway's deck? (its line: east along HIGHWAY_Z, round a corner at (XC - 40, Z - 40),
// south along XC)
export function onHighway(x, z, m = 0) {
  if (x <= XC - 40) return Math.abs(z - HIGHWAY_Z) < W + m;
  if (z >= HIGHWAY_Z - 40) return Math.abs(Math.hypot(x - (XC - 40), z - (HIGHWAY_Z - 40)) - 40) < W + m;
  return Math.abs(x - XC) < W + m;
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.max(0, Math.min(1, t));

export class Links {
  constructor(scene, { city, highway, countryside }) {
    this.east = new THREE.Group();
    this.spur = new THREE.Group();
    this.north = new THREE.Group();
    scene.add(this.east, this.spur, this.north);
    const C = (hex) => new THREE.Color(hex);
    this.C = { ROAD: C(0x55585f), DECK: C(0x4f535a), SIDE: C(0xc8c5bc), BARRIER: C(0xdedad0), UNDER: C(0x7d828a), WHITE: C(0xf2f2ee), YELLOW: C(0xf2c230), GRASS: C(0x74ad57), CONC: C(0xb8b4aa), DARK: C(0x8e8a80), POST: C(0x3b4048) };
    this.buildEast(city, countryside);
    this.buildSpur(city, highway);
    this.buildNorth(city, countryside);
  }

  // the spur's height, s along it
  spurY(s) {
    return this.pts[Math.max(0, Math.min(this.pts.length - 1, Math.round(s / STEP)))].h;
  }

  // is p (x, y, z) on the spur: on its deck, or between its fences out on the plain?
  onSpur(p) {
    const { s, d } = spurProject(p.x, p.z);
    if (s < 0 || s > SPUR_LEN) return false;
    return s < this.sGround ? d < HW2 + 1 && Math.abs(p.y - this.spurY(s)) < 4 : d < WIDE;
  }

  // nav points along the spur for the police, joined to the nearest of nodes (the suburb's: the end
  // of Yard Rd) and added to them
  joinNav(nodes) {
    const mine = [];
    for (let s = 12; s < SPUR_LEN; s += 12) {
      const a = spurAlong(s);
      mine.push({ x: a.x, z: a.z, y: this.spurY(s), nb: [], spur: true });
    }
    for (let k = 1; k < mine.length; k++) {
      mine[k - 1].nb.push(mine[k]);
      mine[k].nb.push(mine[k - 1]);
    }
    const end = mine[mine.length - 1];
    const near = nodes.reduce((a, b) => (Math.hypot(b.x - end.x, b.z - end.z) < Math.hypot(a.x - end.x, a.z - end.z) ? b : a));
    near.nb.push(end);
    end.nb.push(near);
    nodes.push(...mine);
  }

  // street lamps (as the suburb's: they glow after dark and go over when hit): { x, z, rot }, the arm
  // reaching along local -z
  lamps(city, list, group) {
    const pole = mergeBoxes([new THREE.BoxGeometry(0.2, 6, 0.2).translate(0, 3, 0), new THREE.BoxGeometry(0.1, 0.1, 1.6).translate(0, 5.9, -0.8)]);
    const head = new THREE.MeshLambertMaterial({ color: 0xfff2cc, emissive: 0x222018 });
    addLamp(head, 0xffe7a8);
    const ims = [
      new THREE.InstancedMesh(pole, new THREE.MeshLambertMaterial({ color: 0x3b4048 }), list.length),
      new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 0.15, 0.7).translate(0, 5.8, -1.5), head, list.length),
    ];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    list.forEach((it, k) => {
      m.compose(p.set(it.x, PLAIN, it.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, it.rot), one);
      for (const im of ims) im.setMatrixAt(k, m);
      city.addKnock(city.addSolid(it.x - 0.2, it.z - 0.2, it.x + 0.2, it.z + 0.2, 'lamp', 6), ims.map((im) => ({ im, k })), it.x, PLAIN, it.z);
    });
    for (const im of ims) {
      im.computeBoundingSphere();
      group.add(im);
    }
  }

  // ---------- the east link ----------
  buildEast(city, cs) {
    const { ROAD, WHITE, YELLOW, GRASS } = this.C;
    const B = new Builder(), S = new Builder(), P = new Builder();
    // the bank as countryside.js draws it: its top along the east side, and straight between the
    // samples down each ray (so the road lies exactly on it)
    const T = [0, 0.2, 0.4, 0.6, 0.8, 1], E = T.map((t) => t * t * (3 - 2 * t));
    const linEase = (t) => {
      const k = Math.min(T.length - 2, Math.floor(clamp01(t) * 5));
      return lerp(E[k], E[k + 1], (clamp01(t) - T[k]) / 0.2);
    };
    const bank = (x, z) => lerp(cs.sides[2].top(z), PLAIN, linEase((x - A) / RUN));
    // the road: the town's street out to the backs of the edge buildings (coming up to the pavement's
    // height behind them), then down the bank, then level at the deck's height
    const road = (x, z) => (x < A ? heightAt(x, z) + CURB * clamp01((x - EDGE) / (A - EDGE)) : Math.max(bank(x, z), FILL));
    const height = (x, z) => {
      const d = Math.abs(z - EAST.z) - EAST.hw;
      if (d <= 0) return road(x, z);
      return Math.max(bank(x, z), FILL - (d * (FILL - PLAIN)) / EAST.side);
    };
    this.eastHeight = height;
    // (first: ahead of the ring's ground, which it takes over a strip of)
    city.addArea({ x0: EAST.x0, x1: EAST.x1 + 0.7, z0: EAST.z - EAST.hw - EAST.side, z1: EAST.z + EAST.hw + EAST.side, height,
      contains: (x, z) => Math.abs(z - EAST.z) < EAST.hw + (x < A ? 0 : EAST.side) }, true);

    // the surface: every 2 m down the bank (every street-edge vertex of the bank's top is at the
    // road's edges, so straight across)
    // (and a vertex at each of the bank's own: its top, and every sample down it)
    const xs = [];
    for (let x = EAST.x0; x < EAST.x1 - 1e-6; x += 2) xs.push(x);
    xs.push(EAST.x1, ...T.map((t) => A + RUN * t).filter((x) => x < EAST.x1));
    xs.sort((a, b) => a - b);
    const z0 = EAST.z - EAST.hw, z1 = EAST.z + EAST.hw;
    const lift = 0.02;
    for (let k = 0; k < xs.length - 1; k++) {
      const a = xs[k], b = xs[k + 1];
      const y = (x, z) => road(x, z) + lift;
      S.face([a, y(a, z0), z0], [b, y(b, z0), z0], [b, y(b, z1), z1], [a, y(a, z1), z1], [0, 1, 0], ROAD);
      // paint: a double yellow line down the middle, lane lines, white edge lines
      const strip = (d0, d1, c) => P.face([a, y(a, EAST.z + d0) + 0.02, EAST.z + d0], [b, y(b, EAST.z + d0) + 0.02, EAST.z + d0], [b, y(b, EAST.z + d1) + 0.02, EAST.z + d1], [a, y(a, EAST.z + d1) + 0.02, EAST.z + d1], [0, 1, 0], c);
      for (const sg of [-1, 1]) {
        strip(sg * 0.1, sg * 0.25, YELLOW);
        strip(sg * 0.35, sg * 0.5, YELLOW);
        strip(sg * 6.9, sg * 7.05, WHITE);
        if (a > A && Math.floor((a - A) / 2) % 3 === 0) strip(sg * 3.45, sg * 3.6, WHITE);
      }
      // where it's built up over the foot of the bank: the fill's sloping sides
      for (const sg of [-1, 1]) {
        const ze = EAST.z + sg * EAST.hw, zo = EAST.z + sg * (EAST.hw + EAST.side);
        if (road(a, ze) - bank(a, ze) < 0.02 && road(b, ze) - bank(b, ze) < 0.02) continue;
        B.face([a, road(a, ze), ze], [b, road(b, ze), ze], [b, height(b, zo) - 0.02, zo], [a, height(a, zo) - 0.02, zo], [0, 1, sg], GRASS);
      }
    }
    // a sign at the top of the bank for the way out of town
    this.sign(B, this.east, city, '⬆  HIGHWAY', A + 6, EAST.z + EAST.hw + EAST.side + 3.4, -Math.PI / 2, height(A + 6, EAST.z + EAST.hw + EAST.side + 3.4));
    // and on the coast road, either way: the town's off its west side
    const sx = EAST.x1 - 4.2;
    this.sign(B, this.east, city, 'TOWN  ➡', sx, EAST.z - 70, Math.PI, cs.bankAt(sx, EAST.z - 70) ?? PLAIN);
    this.sign(B, this.east, city, '⬅  TOWN', sx, EAST.z + 70, 0, cs.bankAt(sx, EAST.z + 70) ?? PLAIN);

    this.meshes(this.east, B, S, P);
  }

  // ---------- the north link ----------
  buildNorth(city, cs) {
    const { ROAD, WHITE, YELLOW } = this.C;
    const B = new Builder(), S = new Builder(), P = new Builder();
    const N = NORTH;
    // the bank as countryside.js draws it (as the east link's): its top along the north side, and
    // straight between the samples down each ray
    const T = [0, 0.2, 0.4, 0.6, 0.8, 1], E = T.map((t) => t * t * (3 - 2 * t));
    const linEase = (t) => {
      const k = Math.min(T.length - 2, Math.floor(clamp01(t) * 5));
      return lerp(E[k], E[k + 1], (clamp01(t) - T[k]) / 0.2);
    };
    const bank = (x, z) => lerp(cs.sides[0].top(x), PLAIN, linEase((z - A) / RUN));
    // the road: the town's street out to the backs of the edge buildings (up to the pavement's
    // height behind them), down the bank, then just over the plain (as the spur is) to the spur
    const road = (x, z) => (z < A ? heightAt(x, z) + CURB * clamp01((z - EDGE) / (A - EDGE)) : Math.max(bank(x, z), ROAD_Y));
    const height = (x, z) => (Math.abs(x - N.x) < N.hw ? road(x, z) : ROAD_Y - 0.03);
    // (first: ahead of the ring's ground; through the edge and down the bank only the road, out
    // past the ring's fence the corridor between its fences)
    const WN = N.fence + 1.5;
    city.addArea({ x0: N.x - WN, x1: N.x + WN, z0: N.z0, z1: N.z1, height,
      contains: (x, z) => Math.abs(x - N.x) < (z < RING_N ? N.hw : WN) }, true);

    // the surface: every 2 m, and a vertex at each of the bank's own (its top, and down it)
    const zs = [];
    for (let z = N.z0; z < N.z1 - 1e-6; z += 2) zs.push(z);
    zs.push(N.z1, ...T.map((t) => A + RUN * t));
    zs.sort((a, b) => a - b);
    const x0 = N.x - N.hw, x1 = N.x + N.hw, lift = 0.02;
    const y = (x, z) => road(x, z) + lift;
    for (let k = 0; k < zs.length - 1; k++) {
      const a = zs[k], b = zs[k + 1];
      if (b - a < 1e-6) continue;
      S.face([x0, y(x0, a), a], [x0, y(x0, b), b], [x1, y(x1, b), b], [x1, y(x1, a), a], [0, 1, 0], ROAD);
      // paint: a double yellow line down the middle, lane lines, white edge lines (not across the
      // spur's lanes at the top)
      const strip = (d0, d1, c) => P.face([N.x + d0, y(N.x + d0, a) + 0.02, a], [N.x + d0, y(N.x + d0, b) + 0.02, b], [N.x + d1, y(N.x + d1, b) + 0.02, b], [N.x + d1, y(N.x + d1, a) + 0.02, a], [0, 1, 0], c);
      for (const sg of [-1, 1]) {
        strip(sg * 0.1, sg * 0.25, YELLOW);
        strip(sg * 0.35, sg * 0.5, YELLOW);
        strip(sg * 6.9, sg * 7.05, WHITE);
        if (a > A && Math.floor((a - A) / 2) % 3 === 0) strip(sg * 3.45, sg * 3.6, WHITE);
      }
    }
    // and a stop line across its lanes at the top (heading north, they're on its -x side)
    P.face([N.x - 7.05, ROAD_Y + 0.045, N.z1 - 3], [N.x - 7.05, ROAD_Y + 0.045, N.z1 - 2.5], [N.x, ROAD_Y + 0.045, N.z1 - 2.5], [N.x, ROAD_Y + 0.045, N.z1 - 3], [0, 1, 0], WHITE);
    // ranch fences either side from the ring's fence up to the spur's
    const segs = [];
    for (const sg of [-1, 1]) {
      const fx = N.x + sg * N.fence, z0 = RING_N, z1 = ZW - FENCE, n = Math.ceil((z1 - z0) / 4);
      for (let k = 0; k < n; k++) segs.push({ x: fx, z: lerp(z0, z1, (k + 0.5) / n), rot: 0, len: (z1 - z0) / n });
    }
    this.fence(city, segs, this.north);
    // lamps round the junction: two across the top of it, and one either side coming up to it
    this.lamps(city, [-1, 1].flatMap((sg) => [
      { x: N.x + sg * 13, z: ZW + HW2 + 1.5, rot: 0 },
      { x: N.x + sg * (N.hw + 1.5), z: N.z1 - 14, rot: (sg * Math.PI) / 2 },
    ]), this.north);
    // a sign at the top of the bank for the way out of town
    this.sign(B, this.north, city, '⬆  STUNT YARD', N.x - N.hw - 3.4, A + 6, Math.PI, road(N.x - N.hw, A + 6));
    this.meshes(this.north, B, S, P);
  }

  // ---------- the north spur ----------
  buildSpur(city, highway) {
    const { ROAD, DECK, SIDE, BARRIER, UNDER, WHITE, YELLOW, CONC, DARK } = this.C;
    const B = new Builder(), S = new Builder(), P = new Builder();
    // the highway's height along its run east (to match where the spur's on its deck)
    const run = highway.pts.filter((p) => p.z === HIGHWAY_Z);
    const hwAt = (x) => {
      let k = 0;
      while (k < run.length - 2 && run[k + 1].x < x) k++;
      const p = run[k], q = run[k + 1];
      return lerp(p.h, q.h, clamp01((x - p.x) / (q.x - p.x)));
    };
    // the ground under it: the ring's (the bank round town) as far as its fence, the plain past it
    const groundAt = (x, z) => (z < RING_N ? city.groundAt(x, z) : PLAIN);

    // ---------- its line and heights ----------
    const ss = [];
    for (let s = 0; s < SPUR_LEN; s += STEP) ss.push(s);
    ss.push(SPUR_LEN);
    const pts = ss.map((s) => ({ s, ...spurAlong(s) }));
    for (const p of pts) {
      p.rx = -p.fz; // its right
      p.rz = p.fx;
      // each edge: on the highway's deck still?
      p.lOn = onHighway(p.x - p.rx * HW2, p.z - p.rz * HW2, 0.3);
      p.rOn = onHighway(p.x + p.rx * HW2, p.z + p.rz * HW2, 0.3);
      p.on = p.lOn || p.rOn;
    }
    // on the highway, its height; off it, on down at GRADE to the plain, rounding off at the bottom
    const off = pts.find((p) => !p.on);
    const h0 = hwAt(off.x), s0 = off.s, ROUND = GRADE * 15;
    for (const p of pts) {
      if (p.on) {
        p.h = hwAt(p.x);
        continue;
      }
      const u = h0 - GRADE * (p.s - s0) - ROAD_Y;
      p.h = ROAD_Y + (u >= ROUND ? u : u <= -ROUND ? 0 : (u + ROUND) ** 2 / (4 * ROUND));
    }
    const sG = pts.find((p) => !p.on && p.h <= ROAD_Y + 0.005).s; // where it's down on the plain
    this.sGround = sG;
    this.pts = pts;
    for (const p of pts) {
      p.g = groundAt(p.x, p.z);
      p.deck = p.s <= sG;
      p.low = p.h - p.g < 4.5;
      p.bottom = p.low ? p.g - 0.5 : p.h - THICK;
    }

    // ---------- where you can drive, out past the ring's fence ----------
    // (the corridor along the second bend and the run west: under the deck there, the plain; on
    // the plain, the road and its verges; over Maple Brook, only the bridge)
    const contains = (x, z) => {
      const p = project(x, z);
      if (p.s > SPUR_LEN + 1) return false;
      return Math.abs(p.d) < (x > RIVER_BAND[0] && x < RIVER_BAND[1] ? BRW : WIDE);
    };
    const height = (x, z) => {
      const p = project(x, z);
      if (p.s < sG) return PLAIN;
      return ROAD_Y - (Math.abs(p.d) > HW2 ? 0.03 : 0);
    };
    city.addArea({ x0: XE, x1: XN + WIDE, z0: RING_N, z1: ZW + WIDE, height, contains });
    this.contains = (x, z) => z > RING_N && x > XE && contains(x, z);

    // ---------- the deck ----------
    const top = (p) => p.h + 0.005; // (a hair under the highway's, so where it's on that, that wins)
    const at = (p, d, y) => [p.x + p.rx * d, y, p.z + p.rz * d];
    const sweep = (bld, p, q, a, b, ya, yb, hint, color) => bld.face(at(p, a, ya(p)), at(q, a, ya(q)), at(q, b, yb(q)), at(p, b, yb(p)), hint, color);
    const UP = [0, 1, 0], DOWN = [0, -1, 0];
    const cols = [];
    let dash = 0, nose = null;
    for (let k = 0; k < pts.length - 1; k++) {
      const p = pts[k], q = pts[k + 1];
      const out = (sg) => [p.rx * sg, 0, p.rz * sg];
      const lift = (r) => r.h + 0.045;
      dash += q.s - p.s;
      if (!p.deck) {
        // out on the plain: the road, over the river on the bridge (drawn whole, below): a piece
        // reaching onto that is cut off right at its end, so the two meet with no grass between
        const xm = (p.x + q.x) / 2, dx = q.x - p.x;
        const ta = Math.abs(dx) > 1e-6 ? clamp01((BR0 - p.x) / dx) : xm > BR0 && xm < BR1 ? 0 : 1;
        const tb = Math.abs(dx) > 1e-6 ? clamp01((BR1 - p.x) / dx) : xm > BR0 && xm < BR1 ? 1 : 1;
        const cut = (t) => ({ ...p, x: lerp(p.x, q.x, t), z: lerp(p.z, q.z, t), h: lerp(p.h, q.h, t) });
        const atNorth = p.s > S4 && Math.abs(xm - NORTH.x) < NORTH.hw + 1; // (open on its right, south, where the north link joins)
        for (const [u, v] of [[0, Math.min(ta, tb)], [Math.max(ta, tb), 1]]) {
          if (v - u < 1e-4) continue;
          const a = cut(u), b = cut(v);
          sweep(S, a, b, -HW2, HW2, top, top, UP, ROAD);
          for (const d of [-HW2 + 0.5, HW2 - 0.65]) if (!(atNorth && d > 0)) sweep(P, a, b, d, d + 0.15, lift, lift, UP, WHITE);
        }
        // (the centre line carries on over the bridge)
        if (Math.floor(dash / 6) % 2 === 0) sweep(P, p, q, -0.08, 0.08, lift, lift, UP, YELLOW);
        continue;
      }
      // a barrier wherever that edge is off the highway (on it, the highway's own carries on, or it's open)
      // (its right edge starts on the highway's own barrier line, which the highway leaves out there)
      const lBar = !p.lOn && !q.lOn, rBar = true;
      if (!nose && lBar) nose = p; // (where the two split)
      sweep(S, p, q, -HW2, HW2, top, top, UP, DECK);
      if (lBar) {
        for (const d of [-HW2 + 0.5, HW2 - 0.65]) sweep(P, p, q, d, d + 0.15, lift, lift, UP, WHITE);
        if (Math.floor(dash / 6) % 2 === 0) sweep(P, p, q, -0.08, 0.08, lift, lift, UP, YELLOW);
        sweep(B, p, q, -HW2, -HW2, (r) => r.bottom, (r) => r.h + BAR_H, out(-1), SIDE);
      }
      if (!p.rOn && !q.rOn) sweep(B, p, q, HW2, HW2, (r) => r.bottom, (r) => r.h + BAR_H, out(1), SIDE);
      if (!p.on && !q.on && !p.low && !q.low) sweep(B, p, q, -HW2, HW2, (r) => r.h - THICK, (r) => r.h - THICK, DOWN, UNDER);
      if (!p.low && q.low && !p.on) sweep(B, p, q, -HW2, HW2, (r) => r.bottom, (r) => r.bottom, DOWN, SIDE); // the embankment's face
      for (const [sg, on] of [[-1, lBar], [1, rBar]]) {
        if (!on) continue;
        const d = sg * (HW2 - BAR);
        sweep(B, p, q, d, d, top, (r) => r.h + BAR_H, out(-sg), BARRIER);
        sweep(B, p, q, d, sg * HW2, (r) => r.h + BAR_H, (r) => r.h + BAR_H, UP, BARRIER);
      }
      // to drive on
      const len = Math.hypot(q.x - p.x, q.z - p.z), ux = (q.x - p.x) / len, uz = (q.z - p.z) / len, slope = (q.h - p.h) / len;
      const lap = Math.abs(p.fx * q.fz - p.fz * q.fx) > 0.01 ? 1 : 0.4;
      city.addDeck({ cx: p.x, cz: p.z, ux, uz, vx: -uz, vz: ux, u0: -lap, u1: len + lap, v0: -HW2, v1: HW2, h0: p.h - slope * lap, h1: q.h + slope * lap, thick: THICK });
      const rot = Math.atan2(ux, uz), mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2;
      const y0 = p.low || q.low ? Math.min(p.g, q.g) - 1 : Math.min(p.h, q.h) - 0.6, y1 = Math.max(p.h, q.h);
      for (const [sg, on] of [[-1, lBar], [1, rBar]]) {
        if (!on) continue;
        const o = sg * (HW2 - BAR / 2);
        const sld = city.addSolidRotated(mx - uz * o, mz + ux * o, BAR / 2, len / 2 + 0.3, rot, 'wall', BAR_H);
        sld.y0 = y0;
        sld.y1 = y1 + BAR_H;
      }
      if (!p.low && q.low && !p.on) {
        const fs = city.addSolidRotated(q.x - ux * 1.2, q.z - uz * 1.2, HW2, 1.2, rot, 'wall', 4);
        fs.y0 = p.g - 1;
        fs.y1 = p.h - THICK;
      }
      // a column every 32 m where it's up in the air (not in the gap in the edge of town)
      if (k % 8 === 4 && !p.on && !p.low && p.x > A + 4) {
        cols.push({ x: p.x, z: p.z, y0: p.g - 0.5, y1: p.h - THICK });
        const c = city.addSolid(p.x - 1, p.z - 1, p.x + 1, p.z + 1, 'wall', p.h - p.g);
        c.y0 = p.g - 1;
        c.y1 = p.h - THICK;
      }
    }
    // the bridge over Maple Brook: a slab with parapets
    {
      const [x0, x1] = [BR0, BR1], y = ROAD_Y, z0 = ZW - BRW, z1 = ZW + BRW, SL = 0.8, PH = 0.8;
      B.box(x0, y - SL, z0, x1, y, z1, { color: CONC });
      B.under(x0, z0, x1, z1, y - SL, DARK);
      S.face([x0, y + 0.005, ZW - HW2], [x1, y + 0.005, ZW - HW2], [x1, y + 0.005, ZW + HW2], [x0, y + 0.005, ZW + HW2], UP, ROAD);
      for (const d of [-HW2 + 0.5, HW2 - 0.65]) P.face([x0, y + 0.045, ZW + d], [x1, y + 0.045, ZW + d], [x1, y + 0.045, ZW + d + 0.15], [x0, y + 0.045, ZW + d + 0.15], UP, WHITE);
      for (const [za, zb] of [[z0, z0 + 0.35], [z1 - 0.35, z1]]) {
        B.box(x0, y, za, x1, y + PH, zb, { color: CONC });
        for (let x = x0; x < x1 - 1e-6; x += 4) {
          const w = city.addSolid(x, za - 0.05, Math.min(x1, x + 4), zb + 0.05, 'wall', 2);
          w.y0 = y - SL;
          w.y1 = y + PH;
        }
      }
    }
    // a block of concrete at the nose, where it splits from the highway
    if (nose) {
      const x = nose.x - nose.rx * HW2, z = nose.z - nose.rz * HW2, y = nose.h;
      B.box(x - 0.8, y, z - 0.8, x + 0.8, y + BAR_H, z + 0.8, { color: CONC });
      const s = city.addSolid(x - 0.8, z - 0.8, x + 0.8, z + 0.8, 'wall', BAR_H);
      s.y0 = y - 1;
      s.y1 = y + BAR_H;
    }
    this.columns(cols);

    // ---------- the fences along it out on the plain, and across where it reaches the river ----------
    const segs = [];
    const runFence = (x0, z0, x1, z1) => {
      const l = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(l / 4));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        segs.push({ x: lerp(x0, x1, t), z: lerp(z0, z1, t), rot: Math.atan2(x1 - x0, z1 - z0), len: l / n });
      }
    };
    for (const sg of [-1, 1]) {
      const fz = ZW + sg * FENCE;
      // round what's left of the second bend once it's down on the plain, then straight along to the
      // yard, stopping either side of the river's band (and across to the bridge's parapets there)
      for (let s = sG; s < S4 - 1e-6; s += STEP) {
        const a = spurAlong(s), b = spurAlong(Math.min(S4, s + STEP));
        runFence(a.x - a.fz * sg * FENCE, a.z + a.fx * sg * FENCE, b.x - b.fz * sg * FENCE, b.z + b.fx * sg * FENCE);
      }
      const xs = Math.min(C2[0], spurAlong(Math.max(sG, S4)).x);
      if (sg < 0) {
        // (open where the north link comes up from town)
        runFence(xs, fz, NORTH.x + NORTH.fence, fz);
        runFence(NORTH.x - NORTH.fence, fz, RIVER_BAND[1], fz);
      } else runFence(xs, fz, RIVER_BAND[1], fz);
      runFence(RIVER_BAND[0], fz, XE, fz);
      for (const xb of RIVER_BAND) runFence(xb, ZW + sg * BRW, xb, fz);
    }
    this.fence(city, segs);

    // ---------- signs ----------
    // over the highway's eastbound lanes, before it: off to the right
    const gx = 300, gh = hwAt(gx);
    const sign = signMesh('STUNT YARD  ➡');
    sign.scale.setScalar(1.3);
    sign.rotation.y = -Math.PI / 2;
    sign.position.set(gx - 0.4, gh + 6.4, HIGHWAY_Z + W / 2);
    this.spur.add(sign);
    B.box(gx, gh + 5.4, HIGHWAY_Z + 1, gx + 0.6, gh + 5.8, HIGHWAY_Z + W, { color: this.C.POST });
    for (const z of [HIGHWAY_Z + 0.6, HIGHWAY_Z + W - 0.25]) {
      B.box(gx, gh, z - 0.25, gx + 0.6, gh + 5.8, z + 0.25, { color: this.C.POST });
      const s = city.addSolid(gx, z - 0.25, gx + 0.6, z + 0.25, 'wall', 6);
      s.y0 = gh - 1;
      s.y1 = gh + 5.8;
    }
    // and coming along the run west, before the bridge (outside the fence, on its right)
    this.sign(B, this.spur, null, '⬆  STUNT YARD', BR1 + 60, ZW - FENCE - 3.4, Math.PI / 2, PLAIN);
    // where the north link comes in: across the top of it, and either way along it for town
    this.sign(B, this.spur, null, 'STUNT YARD  ➡', NORTH.x, ZW + FENCE + 3.4, Math.PI, PLAIN);
    this.sign(B, this.spur, null, 'TOWN  ➡', NORTH.x + 70, ZW - FENCE - 3.4, Math.PI / 2, PLAIN);
    this.sign(B, this.spur, null, '⬅  TOWN', NORTH.x - 70, ZW + FENCE + 3.4, -Math.PI / 2, PLAIN);

    this.meshes(this.spur, B, S, P);
    // for the minimap: the deck, then the road on the plain
    this.mapDeck = pts.filter((p, k) => p.deck && (k % 3 === 0 || !pts[k + 1]?.deck));
    this.mapRoad = pts.filter((p, k) => p.s >= sG - STEP && (k % 6 === 0 || k === pts.length - 1));
  }

  // two posts with a sign between, at (x, z) facing the way yaw points (0: north), standing at y
  sign(B, group, city, text, x, z, yaw, y) {
    const mesh = signMesh(text);
    mesh.position.set(x, y + 3.1, z);
    mesh.rotation.y = yaw;
    group.add(mesh);
    const ax = Math.cos(yaw), az = -Math.sin(yaw);
    for (const sg of [-1, 1]) {
      const px = x + ax * sg * 3.2 - Math.sin(yaw) * 0.08, pz = z + az * sg * 3.2 - Math.cos(yaw) * 0.08;
      B.box(px - 0.1, y - 0.3, pz - 0.1, px + 0.1, y + 3.8, pz + 0.1, { color: this.C.POST });
      if (!city) continue;
      const s = city.addSolid(px - 0.15, pz - 0.15, px + 0.15, pz + 0.15, 'lamp', 3.8);
      s.y0 = y - 1;
      s.y1 = y + 3.8;
    }
  }

  columns(cols) {
    if (!cols.length) return;
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0xb9b6ad }), cols.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    cols.forEach((c, k) => im.setMatrixAt(k, m.compose(p.set(c.x, c.y0, c.z), q, sc.set(2, c.y1 - c.y0, 2))));
    im.castShadow = true;
    im.computeBoundingSphere();
    this.spur.add(im);
  }

  // ranch fences (as Harbor Road's), all one instanced mesh, solid
  fence(city, segs, group = this.spur) {
    const parts = [
      new THREE.BoxGeometry(0.2, 1.4, 0.2).translate(0, 0.7, 2),
      new THREE.BoxGeometry(0.08, 0.16, 4).translate(0, 1.15, 0),
      new THREE.BoxGeometry(0.08, 0.16, 4).translate(0, 0.65, 0),
    ];
    const geo = mergeBoxes(parts);
    const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0x8a6a4a }), segs.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    segs.forEach((s, k) => {
      const y = PLAIN - 0.02;
      im.setMatrixAt(k, m.compose(p.set(s.x, y, s.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.rot), sc.set(1, 1, s.len / 4)));
      const sld = city.addSolidRotated(s.x, s.z, 0.25, s.len / 2 + 0.1, s.rot, 'wall', 1.4);
      sld.y0 = y - 2;
      sld.y1 = y + 1.4;
    });
    // (no shadow: it's one long instanced mesh, so it'd be drawn whole into the shadow map every frame)
    im.computeBoundingSphere();
    group.add(im);
  }

  // one mesh each for the solid parts, the road and the paint
  meshes(group, B, S, P) {
    const add = (b, mat, shadow) => {
      if (!b.idx.length) return;
      const m = new THREE.Mesh(b.geometry(), mat);
      m.castShadow = shadow;
      m.receiveShadow = true;
      group.add(m);
    };
    add(B, new THREE.MeshLambertMaterial({ vertexColors: true }), true);
    add(S, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 0.34), false);
    add(P, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 0.6), false);
  }

  // shown only from where you'd see them: the east link from the east of town (or looking down its
  // street), the spur from the north-east, up on the highway, out on the north side or from the yard
  update(player) {
    this.east.visible = player.x > 120;
    const upNorth = Math.abs(player.x - NORTH.x) < NORTH.hw + 4 && player.z > 100; // (looking up the street it carries on from, near enough to see out of the fog)
    this.spur.visible = player.x > 240 || player.z > 300 || (player.x < -330 && player.z > 150) || player.y > 14 || upNorth;
    this.north.visible = player.z > 200 || upNorth || (this.spur.visible && player.z > 100);
  }

  // the minimap: the east link and the spur's road on the plain, then its deck over them
  drawMap(ctx, tx, tz, k) {
    ctx.fillStyle = '#5b5f68';
    ctx.fillRect(tx(EAST.x1), tz(EAST.z + EAST.hw), (EAST.x1 - EAST.x0) * k, 2 * EAST.hw * k);
    ctx.fillRect(tx(NORTH.x + NORTH.hw), tz(NORTH.z1), 2 * NORTH.hw * k, (NORTH.z1 - NORTH.z0) * k);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#5b5f68';
    ctx.lineWidth = 2 * HW2 * k;
    ctx.beginPath();
    this.mapRoad.forEach((p, n) => (n ? ctx.lineTo(tx(p.x), tz(p.z)) : ctx.moveTo(tx(p.x), tz(p.z))));
    ctx.stroke();
    ctx.strokeStyle = '#41454d';
    ctx.beginPath();
    this.mapDeck.forEach((p, n) => (n ? ctx.lineTo(tx(p.x), tz(p.z)) : ctx.moveTo(tx(p.x), tz(p.z))));
    ctx.stroke();
  }
}

// several shapes as one (position and normal only)
function mergeBoxes(geos) {
  const parts = geos.map((g) => g.toNonIndexed()), geo = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const arrs = parts.map((g) => g.getAttribute(name).array), arr = new Float32Array(arrs.reduce((n, a) => n + a.length, 0));
    let o = 0;
    for (const a of arrs) arr.set(a, (o += a.length) - a.length);
    geo.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  return geo;
}

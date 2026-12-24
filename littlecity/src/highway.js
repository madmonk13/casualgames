// The highway: the long way round to the harbor. It climbs out of the middle of town (where the
// hill dips) up a ramp that takes over a block of street HIGHWAY_STREET, runs elevated the rest of
// that street (CLEAR metres over each intersection, on columns standing on the sidewalks), leaves
// through a gap in the east edge of town, comes down to just above the plain, turns south and
// runs down the coast, then turns west through a cut in the harbor's headland onto the quay.
// So town, tunnel, harbor and highway make a loop.
//
// It's built from cross-sections every STEP metres along its centre line: the deck, its sides
// and underside, the barriers and the median are swept between them. To drive on, each piece
// between two sections is a deck (city.addDeck); its barriers are walls that only stand at its
// own height, so the streets underneath carry on as before.

import * as THREE from 'three';
import { worldDetail } from './look.js';
import { ChunkedBuilder, HALF, LIMIT, BLOCK, BLOCKS, ROAD_W, CURB, streetAt, heightAt, HIGHWAY_STREET, HIGHWAY_Z, HIGHWAY_HW, HIGHWAY_FROM, HIGHWAY_GAP, highwayRampAt } from './city.js';
import { closeStreet } from './traffic.js';
import { QUAY_Y, HX, HEADLAND, HARBOR_ROAD_Z, signMesh } from './harbor.js';
import { addLamp } from './nightlights.js';
import { linkCovers } from './links.js';

const CLEAR = 7.5; // the deck's surface over each intersection on the street below
const THICK = 1.2; // the deck's depth, surface to underside
const GRADE = 0.06; // how steeply it comes down once it's out of town
const LOW = QUAY_Y; // its height along the coast (the plain is at -0.4)
const PLAIN = -0.4;
const XC = 430; // the coast road runs north-south here
const R = 40; // the corners' radius
const STEP = 4; // metres between cross-sections
const BAR = 0.5, BAR_H = 1.0; // the side barriers: thickness and height
// two places over town where the barrier's broken away, over a cross street: drive out through the
// hole and you drop onto the street below. (i: the cross street; side: +1 the north edge, -1 the
// south; HL: how far along the hole reaches either side of the street's middle)
const BREAKS = [{ i: 6, side: 1 }, { i: 7, side: -1 }];
const BREAK_HL = 9.5;
// a sawhorse's parts: each a shape, a colour, and where it goes on the sawhorse ([dx, dy] from its foot)
const HORSE = [
  { geo: new THREE.BoxGeometry(0.6, 0.25, 0.08), mat: new THREE.MeshLambertMaterial({ color: 0xe8332a }), at: [[-0.3, 0.88], [0.9, 0.88]] },
  { geo: new THREE.BoxGeometry(0.6, 0.25, 0.08), mat: new THREE.MeshLambertMaterial({ color: 0xf4f4ef }), at: [[-0.9, 0.88], [0.3, 0.88]] },
  { geo: new THREE.BoxGeometry(0.1, 0.75, 0.7), mat: new THREE.MeshLambertMaterial({ color: 0x9aa0a8 }), at: [[-1.0, 0.375], [1.0, 0.375]] },
];
const HM = new THREE.Matrix4();
const MED = 1.0; // half width of the painted median down the middle (the lamps stand on it)
const MED_H = 0; // (the lamps' foot, on the median)
const LANE = 3.5, LANES = 4; // four lanes each way

// traffic, the police's routing and the roadworks keep off the block of street the ramp takes up
// (done as soon as this loads, before any of them pick their streets)
closeStreet(HIGHWAY_FROM, HIGHWAY_STREET, HIGHWAY_FROM + 1, HIGHWAY_STREET);

export class Highway {
  constructor(scene, city) {
    this.group = new THREE.Group();
    scene.add(this.group);
    const Z = HIGHWAY_Z, W = HIGHWAY_HW, HRZ = HARBOR_ROAD_Z;
    // traffic (and the police's routing) keeps off the block of street the ramp comes down
    const F = HIGHWAY_FROM;
    // out of town it's over the plain: let the car (and its physics) be there
    // (the first one starts a little inside the edge, so the car's let through before it's turned
    // back; there it's the town's own sidewalk)
    const outside = (x, z) => (x < LIMIT + 1 && z > HRZ + 100 ? heightAt(x, z) + (x > HALF + ROAD_W / 2 ? CURB : 0) : x < HX + HEADLAND && z < HRZ + 60 ? QUAY_Y - 0.06 : PLAIN);
    city.addArea({ x0: LIMIT - 3, x1: XC + 25, z0: Z - 60, z1: Z + 25, height: outside });
    city.addArea({ x0: XC - 60, x1: XC + 25, z0: HRZ - 25, z1: Z + 25, height: outside });
    city.addArea({ x0: HX, x1: XC + 25, z0: HRZ - 25, z1: HRZ + 60, height: outside });

    // ---------- the line and its heights ----------
    // over town: CLEAR above each intersection, smoothed a little so it doesn't bounce with the hills
    const base = [];
    for (let i = 0; i <= BLOCKS; i++) base.push(heightAt(streetAt(i), Z));
    const D = base.map((b, i) => Math.max((base[Math.max(0, i - 1)] + 2 * b + base[Math.min(BLOCKS, i + 1)]) / 4, b) + CLEAR);
    const x0 = streetAt(F) + ROAD_W / 2; // the foot of the ramp, at the edge of the intersection
    const rampTop = streetAt(F + 1) - ROAD_W / 2; // the top, already clear of the cross street it reaches
    const overTown = (x) => {
      // (its foot a touch above the road, so the corner sidewalks it spreads over don't show through)
      if (x <= rampTop) return base[F] + 0.2 + ((D[F + 1] - base[F] - 0.2) * (x - x0)) / (rampTop - x0);
      if (x <= streetAt(F + 1)) return D[F + 1];
      const f = (x + HALF) / BLOCK, i = Math.min(BLOCKS - 1, Math.floor(f));
      return D[i] + (D[i + 1] - D[i]) * (f - i);
    };
    const pts = [];
    let s = 0;
    const add = (x, z) => {
      const last = pts[pts.length - 1];
      if (last) s += Math.hypot(x - last.x, z - last.z);
      pts.push({ x, z, s });
    };
    const arc = (cx, cz, a0, a1) => {
      const n = Math.ceil((R * Math.abs(a1 - a0)) / STEP);
      for (let k = 1; k <= n; k++) {
        const a = a0 + ((a1 - a0) * k) / n;
        add(cx + R * Math.cos(a), cz + R * Math.sin(a));
      }
    };
    for (let x = x0; x < XC - R; x += STEP) add(x, Z);
    add(XC - R, Z);
    arc(XC - R, Z - R, Math.PI / 2, 0); // east, round to south
    for (let z = Z - R - STEP; z > HRZ + R; z -= STEP) add(XC, z);
    add(XC, HRZ + R);
    arc(XC - R, HRZ + R, 0, -Math.PI / 2); // south, round to west
    for (let x = XC - R - STEP; x > HX - 6; x -= STEP) add(x, HRZ);
    const s8 = streetAt(BLOCKS) - x0; // how far along the last intersection in town is
    for (const p of pts) {
      p.town = p.z === Z && p.x <= streetAt(BLOCKS);
      p.h = p.town ? overTown(p.x) : Math.max(LOW, D[BLOCKS] - GRADE * (p.s - s8));
      p.ramp = p.town && p.x < rampTop;
      p.g = city.groundAt(p.x, p.z); // what's underneath
    }
    pts.forEach((p, k) => {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      p.fx = (b.x - a.x) / l;
      p.fz = (b.z - a.z) / l;
      p.rx = -p.fz; // its right
      p.rz = p.fx;
      // the underside: down to the ground on the ramp and wherever it's low out on the plain
      p.low = !p.ramp && !p.town && p.h - p.g < 4.5;
      p.bottom = p.ramp ? p.g - 0.3 : p.low ? p.g - 0.5 : p.h - THICK;
    });
    this.pts = pts;
    // which side's barrier is missing along each piece (0: neither)
    for (let k = 0; k < pts.length - 1; k++) {
      const p = pts[k], q = pts[k + 1];
      const br = p.town && !p.ramp && q.town && BREAKS.find((b) => p.x >= streetAt(b.i) - BREAK_HL - 1e-6 && q.x <= streetAt(b.i) + BREAK_HL + 1e-6);
      p.broken = br ? br.side : 0;
      // and out of town, where the east link or the north spur joins it (links.js): open, no jagged ends
      if (!p.town) {
        for (const sg of [-1, 1]) {
          const o = sg * (W - BAR / 2);
          if (linkCovers((p.x + q.x) / 2 + p.rx * o, (p.z + q.z) / 2 + p.rz * o)) p.broken = sg;
        }
      }
      if (br) {
        br.x0 = Math.min(br.x0 ?? Infinity, p.x);
        br.x1 = Math.max(br.x1 ?? -Infinity, q.x);
      }
    }
    this.onRamp = highwayRampAt;

    // ---------- the deck, swept along the line ----------
    const B = new ChunkedBuilder(), S = new ChunkedBuilder(), M = new ChunkedBuilder();
    const C = (hex) => new THREE.Color(hex);
    const MEDIAN = C(0x8d9096), ROAD = C(0x4f535a), SIDE = C(0xc8c5bc), BARRIER = C(0xdedad0), UNDER = C(0x7d828a), WHITE = C(0xf2f2ee), YELLOW = C(0xf2c230);
    const at = (p, off, y) => [p.x + p.rx * off, y, p.z + p.rz * off];
    const UP = [0, 1, 0], DOWN = [0, -1, 0];
    // one strip from offset a to b (across), y given per section; facing hint per section
    const sweep = (bld, p, q, a, b, ya, yb, hint, color) => bld.face(at(p, a, ya(p)), at(q, a, ya(q)), at(q, b, yb(q)), at(p, b, yb(p)), hint, color);
    // (drawn a hair over the deck's height: where it runs out onto the quay, at the quay's own height,
    // the two would otherwise flicker through each other)
    const top = (p) => p.h + 0.02;
    for (let k = 0; k < pts.length - 1; k++) {
      const p = pts[k], q = pts[k + 1];
      const out = (sg) => [p.rx * sg, 0, p.rz * sg];
      sweep(S, p, q, -W, W, top, top, UP, ROAD);
      // the sides, from the underside to the top of the barriers (or just the deck's edge, where
      // the barrier's broken away)
      const upTo = (sg) => (p.broken === sg ? top : (r) => r.h + BAR_H);
      sweep(B, p, q, -W, -W, (r) => r.bottom, upTo(-1), out(-1), SIDE);
      sweep(B, p, q, W, W, (r) => r.bottom, upTo(1), out(1), SIDE);
      if (p.bottom === p.h - THICK && q.bottom === q.h - THICK) sweep(B, p, q, -W, W, (r) => r.h - THICK, (r) => r.h - THICK, DOWN, UNDER);
      // where the embankment starts: its sloping face, across under the deck
      const face = !p.low && q.low;
      if (face) sweep(B, p, q, -W, W, (r) => r.bottom, (r) => r.bottom, DOWN, SIDE);
      // the barriers along both edges, and the median
      if (p.broken !== -1) {
        sweep(B, p, q, -W + BAR, -W + BAR, top, (r) => r.h + BAR_H, out(1), BARRIER);
        sweep(B, p, q, -W, -W + BAR, (r) => r.h + BAR_H, (r) => r.h + BAR_H, UP, BARRIER);
      }
      if (p.broken !== 1) {
        sweep(B, p, q, W - BAR, W - BAR, top, (r) => r.h + BAR_H, out(-1), BARRIER);
        sweep(B, p, q, W - BAR, W, (r) => r.h + BAR_H, (r) => r.h + BAR_H, UP, BARRIER);
      }
      // the median: a lighter strip between double yellow lines, drawn over the road
      // paint: yellow by the median, white at the outer edges, dashes between the lanes
      const lift = (r) => r.h + 0.04;
      sweep(M, p, q, -MED + 0.45, MED - 0.45, lift, lift, UP, MEDIAN);
      const edge = MED + LANES * LANE;
      for (const sg of [-1, 1]) {
        sweep(M, p, q, sg * (MED - 0.4), sg * (MED - 0.25), lift, lift, UP, YELLOW);
        sweep(M, p, q, sg * (MED - 0.15), sg * MED, lift, lift, UP, YELLOW);
        sweep(M, p, q, sg * edge, sg * (edge + 0.15), lift, lift, UP, WHITE);
        if (Math.floor(p.s / 4) % 3 === 0) {
          for (let l = 1; l < LANES; l++) sweep(M, p, q, sg * (MED + l * LANE - 0.075), sg * (MED + l * LANE + 0.075), lift, lift, UP, WHITE);
        }
      }

      // ---------- to drive on ----------
      const len = Math.hypot(q.x - p.x, q.z - p.z), ux = (q.x - p.x) / len, uz = (q.z - p.z) / len, slope = (q.h - p.h) / len;
      // (each reaches a little past its ends; further on the corners, where they fan apart at the outer edge)
      const lap = Math.abs(p.fx * q.fz - p.fz * q.fx) > 0.01 ? 1 : 0.4;
      city.addDeck({ cx: p.x, cz: p.z, ux, uz, vx: -uz, vz: ux, u0: -lap, u1: len + lap, v0: -W, v1: W, h0: p.h - slope * lap, h1: q.h + slope * lap, thick: THICK });
      // the barriers stand only at the deck's height (on the ramp, all the way down, so nothing
      // drives in under it from the side; the same where it's an embankment, out on the plain)
      const rot = Math.atan2(ux, uz), mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2;
      const y0 = p.ramp || p.low || q.low ? Math.min(p.g, q.g) - 1 : Math.min(p.h, q.h) - 0.6, y1 = Math.max(p.h, q.h);
      for (const off of [-W + BAR / 2, W - BAR / 2]) {
        if (p.broken === Math.sign(off)) continue; // (nothing there to stop you)
        const sld = city.addSolidRotated(mx - uz * off, mz + ux * off, BAR / 2, len / 2 + 0.3, rot, 'wall', BAR_H);
        sld.y0 = y0;
        sld.y1 = y1 + BAR_H;
      }
      // and across the embankment's face, so nothing drives in under the deck head on
      if (face) {
        const fs = city.addSolidRotated(q.x - ux * 1.2, q.z - uz * 1.2, W, 1.2, rot, 'wall', 4);
        fs.y0 = p.g - 1;
        fs.y1 = p.h - THICK;
      }
    }
    // the ramp's top end: a wall across under it, where it lifts clear of the street
    const top0 = pts.find((p) => !p.ramp);
    const gw = city.groundAt(top0.x, Z);
    B.face([top0.x, gw - 0.5, Z - W], [top0.x, gw - 0.5, Z + W], [top0.x, top0.h - THICK, Z + W], [top0.x, top0.h - THICK, Z - W], [1, 0, 0], SIDE);
    const endWall = city.addSolid(top0.x - 0.5, Z - W, top0.x, Z + W, 'wall', 10);
    endWall.y0 = gw - 1;
    endWall.y1 = top0.h - THICK;

    // (the gap in the edge of town is open at street level too: out through it, under the deck, onto
    // the bank round town, ring.js)

    // ---------- columns ----------
    const cols = []; // { x, z, y0, y1, w }
    for (let i = F + 1; i < BLOCKS; i++) {
      // over town: a pair on the sidewalks either side of the street, twice a block, with a cap across
      for (const dx of [-20, 20]) {
        const x = streetAt(i) + BLOCK / 2 + dx, h = overTown(x);
        for (const sg of [-1, 1]) {
          const z = Z + sg * 9, g = city.groundAt(x, z);
          cols.push({ x, z, y0: g - 0.5, y1: h - THICK, w: 1 });
          const c = city.addSolid(x - 0.5, z - 0.5, x + 0.5, z + 0.5, 'lamp', h - g);
          c.y0 = g - 1;
          c.y1 = h - THICK;
        }
        B.box(x - 0.7, h - THICK - 0.8, Z - W, x + 0.7, h - THICK, Z + W, { color: UNDER });
      }
    }
    // out of town, one down the middle every 32 m where it's up off the plain
    for (let k = 4; k < pts.length; k += 8) {
      const p = pts[k];
      if (p.town || p.bottom !== p.h - THICK) continue;
      cols.push({ x: p.x, z: p.z, y0: p.g - 0.5, y1: p.h - THICK, w: 2.4 });
      const c = city.addSolid(p.x - 1.2, p.z - 1.2, p.x + 1.2, p.z + 1.2, 'wall', p.h - p.g);
      c.y0 = p.g - 1;
      c.y1 = p.h - THICK;
    }
    const colMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0xb9b6ad }), cols.length);
    const m = new THREE.Matrix4(), q4 = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
    cols.forEach((c, k) => colMesh.setMatrixAt(k, m.compose(ps.set(c.x, c.y0, c.z), q4.identity(), sc.set(c.w, c.y1 - c.y0, c.w))));
    colMesh.castShadow = true;
    colMesh.computeBoundingSphere();
    this.group.add(colMesh);

    // ---------- lamps down the median ----------
    const lamps = pts.filter((p, k) => k % 12 === 6);
    const poleGeo = new THREE.CylinderGeometry(0.12, 0.16, 9, 6).translate(0, MED_H + 4.5, 0);
    const armGeo = new THREE.BoxGeometry(13, 0.14, 0.14).translate(0, MED_H + 9, 0);
    const headGeo = new THREE.BoxGeometry(0.9, 0.18, 0.45);
    const heads = new THREE.BufferGeometry().copy(headGeo.clone().translate(-6.3, MED_H + 8.85, 0));
    const headPair = mergeTwo(heads, headGeo.clone().translate(6.3, MED_H + 8.85, 0));
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x3b4048 });
    const headMat = new THREE.MeshLambertMaterial({ color: 0xfff2cc, emissive: 0x222018 });
    addLamp(headMat, 0xffe7a8);
    const ims = [[poleGeo, poleMat], [armGeo, poleMat], [headPair, headMat]].map(([g, mt]) => new THREE.InstancedMesh(g, mt, lamps.length));
    lamps.forEach((p, k) => {
      // (the pole's solid, standing on the median)
      const ls = city.addSolid(p.x - 0.25, p.z - 0.25, p.x + 0.25, p.z + 0.25, 'lamp', 9);
      ls.y0 = p.h - 1;
      ls.y1 = p.h + 9;
      m.compose(ps.set(p.x, p.h, p.z), q4.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan2(-p.fx, -p.fz)), sc.set(1, 1, 1));
      for (const im of ims) im.setMatrixAt(k, m);
      city.addKnock(ls, ims.map((im) => ({ im, k })), p.x, p.h, p.z);
    });
    for (const im of ims) {
      im.castShadow = im.material === poleMat;
      im.computeBoundingSphere();
      this.group.add(im);
    }

    // ---------- a sign over the deck, early on, so you know where it goes ----------
    const sp = pts.find((p) => p.x > streetAt(F + 1) + 24);
    const sign = signMesh('⚓  HARBOR  ⬆');
    sign.scale.setScalar(1.3);
    sign.rotation.y = -Math.PI / 2; // facing west, at the traffic coming up the ramp
    sign.position.set(sp.x - 0.4, sp.h + 6.4, Z + W / 2);
    this.group.add(sign);
    B.box(sp.x, sp.h + 5.4, Z - W, sp.x + 0.6, sp.h + 5.8, Z + W, { color: C(0x3b4048) }); // the gantry's beam
    for (const sg of [-1, 1]) B.box(sp.x, sp.h + BAR_H, Z + sg * (W - 0.25) - 0.25, sp.x + 0.6, sp.h + 5.8, Z + sg * (W - 0.25) + 0.25, { color: C(0x3b4048) });

    // ---------- the breaks: jagged ends, rebar, a sawhorse or two and some cones ----------
    this.horses = []; // their solids
    this.cones = []; // [x, z, y] for the roadworks' cones (main.js hands them over)
    const CONC = C(0xb9b6ad), RUST = C(0x8a4a2a);
    for (const br of BREAKS) {
      const sg = br.side, zb = Z + sg * (W - BAR / 2), gx = streetAt(br.i), hAt = (x) => overTown(x);
      // the barrier's broken ends: a chunk stepping down, and bars sticking out into the hole
      for (const [xe, dir] of [[br.x0, 1], [br.x1, -1]]) {
        const h = hAt(xe);
        for (const [len, y1] of [[0.5, 0.75], [1.0, 0.45], [1.5, 0.2]]) {
          const xa = xe, xb2 = xe + dir * len;
          B.box(Math.min(xa, xb2), h, zb - BAR / 2, Math.max(xa, xb2), h + y1, zb + BAR / 2, { color: CONC });
        }
        for (let k = 0; k < 4; k++) {
          const yr = h + 0.15 + k * 0.2, len = 0.4 + ((k * 3) % 4) * 0.2, zr = zb + (k % 2 ? 0.12 : -0.12);
          B.box(Math.min(xe, xe + dir * (1.5 + len)), yr - 0.03, zr - 0.03, Math.max(xe, xe + dir * (1.5 + len)), yr + 0.03, zr + 0.03, { color: RUST });
        }
        // (and what stops you at the jagged ends)
        const s = city.addSolid(Math.min(xe, xe + dir * 1.2), zb - BAR / 2, Math.max(xe, xe + dir * 1.2), zb + BAR / 2, 'wall', 1);
        s.y0 = h - 0.6;
        s.y1 = h + 0.6;
      }
      // a sawhorse each side of the middle, along the shoulder in front of the hole (knock them
      // flying: main.js), and cones along the shoulder leading up to it from the way traffic comes
      const zh = Z + sg * (W - BAR - 0.75);
      for (const dx of [-3, 3]) this.horses.push(this.sawhorse(city, gx + dx, zh, hAt(gx + dx)));
      const up = -sg; // (traffic keeps right: on the north side it's heading east, so it comes from the west)
      for (let d = 8; d <= 22; d += 3.5) this.cones.push([gx + up * d, zh, hAt(gx + up * d) + 0.02]);
      for (const dx of [-BREAK_HL + 1, 0, BREAK_HL - 1]) this.cones.push([gx + dx, zh - sg * 1.2, hAt(gx + dx) + 0.02]);
    }

    this.drawHorses();

    // ---------- meshes ----------
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    B.meshes(this.group, mat, { shadow: true, receive: true });
    S.meshes(this.group, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.34), { shadow: false, receive: true });
    M.meshes(this.group, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0.6), { shadow: false, receive: true });
    this.map = pts.filter((p, k) => k % 3 === 0 || k === pts.length - 1);
  }

  // a sawhorse at (x, z) on the deck at height y, along the road: striped boards on two legs. All
  // of them are drawn as instances of the same few parts (HORSE). Drive into one and it smashes (its
  // solid's smash: main.js throws pieces made with horsePieces())
  sawhorse(city, x, z, y) {
    const s = city.addSolid(x - 1.2, z - 0.3, x + 1.2, z + 0.3, 'barrier', 1);
    s.y0 = y - 0.5;
    s.y1 = y + 1.0;
    s.smash = {
      kind: 'sawhorse', x, y: y + 0.6, z, k: this.horses.length,
      hit: () => {
        s.down = true;
        this.showHorse(s.smash.k, false);
      },
    };
    return s;
  }

  // once they're all placed: an instanced mesh for each kind of part
  drawHorses() {
    this.horseMeshes = HORSE.map(({ geo, mat, at }) => {
      const im = new THREE.InstancedMesh(geo, mat, this.horses.length * at.length);
      im.castShadow = true;
      this.group.add(im);
      return im;
    });
    this.resetHorses();
  }

  showHorse(k, on) {
    const sm = this.horses[k].smash;
    HORSE.forEach(({ at }, n) => {
      const im = this.horseMeshes[n];
      at.forEach(([dx, dy], j) => im.setMatrixAt(k * at.length + j, on ? HM.makeTranslation(sm.x + dx, sm.y - 0.6 + dy, sm.z) : HM.makeScale(0, 0, 0)));
      im.instanceMatrix.needsUpdate = true;
    });
  }

  // the pieces of smashed sawhorse k, where they stood, for main.js to throw
  horsePieces(k) {
    const sm = this.horses[k].smash, out = [];
    for (const { geo, mat, at } of HORSE) {
      for (const [dx, dy] of at) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(sm.x + dx, sm.y - 0.6 + dy, sm.z);
        m.updateMatrixWorld();
        out.push(m);
      }
    }
    return out;
  }

  // the sawhorses back up (a new run)
  resetHorses() {
    this.horses.forEach((s, k) => {
      s.down = false;
      this.showHorse(k, true);
    });
  }


  // the minimap: drawn over the streets, since it's up above them
  drawMap(ctx, tx, tz, k) {
    ctx.strokeStyle = '#41454d';
    ctx.lineWidth = 2 * HIGHWAY_HW * k;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    this.map.forEach((p, n) => (n ? ctx.lineTo(tx(p.x), tz(p.z)) : ctx.moveTo(tx(p.x), tz(p.z))));
    ctx.stroke();
    ctx.strokeStyle = '#f2c230';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

// two geometries' positions and normals as one (for a pair of lamp heads)
function mergeTwo(a, b) {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const A = a.toNonIndexed().getAttribute(name), Bb = b.toNonIndexed().getAttribute(name);
    const arr = new Float32Array(A.array.length + Bb.array.length);
    arr.set(A.array);
    arr.set(Bb.array, A.array.length);
    g.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  return g;
}

// Maple Grove, the suburb west of town. Two of the town's east-west streets (SUBURB_STREETS) carry
// on out through gaps in the west edge of town, down the bank and across to it, so you can drive
// out one and back in the other. Inside: a loop road round the middle (Maple Loop), two streets
// crossing it, cul-de-sacs off both, and a couple of hundred houses with lawns, driveways, picket
// fences, hedges, mailboxes and parked cars. In the middle: a school with a sports field, a park
// with a pond (shallow enough to drive through) and a playground, and a little shopping plaza with
// a diner that takes delivery orders.
//
// The whole fenced-in patch west of town (WEST, bank included) is one area the city knows about
// (city.addArea), so you can drive anywhere in it: on the streets, across the lawns and through the
// park. Fences, hedges, mailboxes and street lamps go over when hit hard, parked cars get knocked
// about (parked.js), and chimneys come off the roofs; houses and trees don't budge. It's drawn as a few chunked meshes and some instanced ones, and hidden while you're
// well inside town.

import * as THREE from 'three';
import { worldDetail } from './look.js';
import { Builder, ChunkedBuilder, HALF, LIMIT, EDGE_DEPTH, ROAD_W, CURB, streetAt, heightAt, SUBURB_STREETS, BANK_RUN, WEST, VERGE, YARD_FIELD, RAIL_Z, RAIL_HW, RAIL_ST_HW, groundAO } from './city.js';
import { Blobs } from './shadows.js';
import { addLamp } from './nightlights.js';
import { signMesh } from './harbor.js';
import { addWings } from './wings.js';
import { HR_HW, HR_FENCE } from './harborroad.js';
import { mulberry32 } from './rng.js';
import { ParkedCars } from './parked.js';
import { YARD } from './stunts.js';
import { SPUR_ZW, YARD_LINK, yardLinkLine } from './links.js';
import { River, RIVER_BAND, SPAN0, riverX, channelY } from './river.js';

const PLAIN = -0.4; // the plain's height
const A = LIMIT + EDGE_DEPTH; // the back of the wall of buildings round town
const EDGE = HALF + ROAD_W / 2; // the outer streets' outer kerb
const FOOT = -A - BANK_RUN; // the foot of the bank: the suburb's lawns start here
const LIFT = 0.05; // the streets (and the ground under cars) sit this far over the lawns
const WALK = 0.03; // sidewalks and paths
const PAVE = 0.04; // driveways and parking lots
const CX = -720, RX = 210, RZ = 265; // Maple Loop: a rounded square round (CX, 0)
const LOOP_HW = 5, STREET_HW = 4.5, ENTRY_HW = ROAD_W / 2;
const SIDEWALK = 2;
const BULB = 13; // a cul-de-sac's turning circle
const LOT_W = 22, LOT_D = 30; // a house's lot: frontage, depth
const LOT_STEP = 24;
const POND = { x: CX + 105, z: 150, rx: 40, rz: 28 };
const LOOP_SPEED = 10; // m/s, for the traffic

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// Maple Loop's east/west x at z, and its north/south z at x
const loopX = (z, side) => CX + side * RX * Math.pow(Math.max(0, 1 - (z / RZ) ** 4), 0.25);
const loopZ = (x, side) => side * RZ * Math.pow(Math.max(0, 1 - ((x - CX) / RX) ** 4), 0.25);

const STREET_NAMES = ['Birch Ct', 'Cedar Ct', 'Willow Ct', 'Aspen Ct', 'Hazel Ct', 'Juniper Ct', 'Linden Way', 'Rowan Way'];
const SHOPS = ['Maple Diner', 'Suds Laundry', 'Corner Pharmacy', 'Pet Pals', 'Hair Today'];
export const DINER = SHOPS[0];

export class Suburb {
  // countryside: for the bank's height (the streets out of town run down it)
  constructor(scene, city, countryside) {
    this.city = city;
    this.cs = countryside;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.entryZ = SUBURB_STREETS.map(streetAt);
    const r = mulberry32(4242);
    const C = (hex) => new THREE.Color(hex);
    this.spots = []; // delivery addresses (and the diner)
    this.lots = []; // for the minimap: { x, z, ax, az, fx, fz } a house's footprint

    // ---------- where you can drive: the whole fenced patch ----------
    city.addArea({ x0: WEST.x0, x1: WEST.x1, z0: WEST.z0, z1: WEST.z1, height: (x, z) => this.ground(x, z) });
    // and the fields round it, out to the fence (VERGE): fly off a roof over the back gardens and you
    // come down in a field, not out of the world. (Not where Harbor Road comes in: that's its own)
    city.addArea({ x0: WEST.x0 - VERGE, x1: FOOT, z0: WEST.z0 - VERGE, z1: WEST.z1 + VERGE, height: (x, z) => this.ground(x, z),
      contains: (x, z) => !(z < WEST.z0 && Math.abs(x - CX) < HR_FENCE + 1.5) });

    city.addArea({ ...YARD_FIELD, height: (x, z) => this.ground(x, z) });

    // ---------- the streets ----------
    const streets = [];
    const street = (name, pts, hw, o = {}) => {
      const s = { name, pts, hw, closed: false, paint: false, walks: true, lots: true, ...o };
      streets.push(s);
      return s;
    };
    // Maple Loop, anticlockwise from the east
    const loopPts = [];
    for (let k = 0; k < 400; k++) {
      const a = (k / 400) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      loopPts.push({ x: CX + RX * Math.sign(c) * Math.sqrt(Math.abs(c)), z: RZ * Math.sign(s) * Math.sqrt(Math.abs(s)) });
    }
    const loop = street('Maple Loop', loopPts, LOOP_HW, { closed: true, paint: true });
    // the two ways in from town: straight out of the gaps, down the bank and across to the loop
    this.entries = this.entryZ.map((zs, k) => {
      const pts = [], end = loopX(zs, 1);
      const xs = [];
      for (let x = -EDGE; x > -A; x -= 4) xs.push(x);
      for (let t = 0; t <= 1.0001; t += 0.2) xs.push(-A - BANK_RUN * t); // (on the bank's own vertices)
      for (let x = FOOT - 4; x > end + 2; x -= 4) xs.push(x);
      xs.push(end);
      // (with a point at each end of the bridge over Maple Brook: river.js draws the road on it)
      const c = riverX(zs);
      for (const x of [c + SPAN0 + 1, c - SPAN0 - 1]) if (!xs.some((v) => Math.abs(v - x) < 0.5)) xs.push(x);
      xs.sort((a, b) => b - a);
      for (const x of xs) pts.push({ x, z: zs });
      return street(k ? 'Orchard Rd' : 'Mill Rd', pts, ENTRY_HW, { paint: true, walks: false, entry: true });
    });
    // Oak Avenue east-west and Elm Street north-south, across the middle
    const line = (x0, z0, x1, z1, step = 4) => {
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / step)), out = [];
      for (let k = 0; k <= n; k++) out.push({ x: lerp(x0, x1, k / n), z: lerp(z0, z1, k / n) });
      return out;
    };
    street('Oak Ave', line(CX - RX, 0, CX + RX, 0), STREET_HW, { paint: true });
    street('Elm St', line(CX, -RZ, CX, RZ), STREET_HW, { paint: true });
    // and on south from the foot of Elm St, out through the fence: Harbor Road, down to the harbor
    street('Harbor Rd', line(CX, -RZ, CX, WEST.z0), HR_HW, { paint: true });
    // and Yard Rd, from the loop's north-east corner up past the stunt course to where the north spur
    // comes in off the highway (links.js): out in the fields, so no houses or sidewalks along it
    street('Yard Rd', yardLinkLine(loopZ(YARD_LINK.x, 1)), YARD_LINK.hw, { paint: true, walks: false, lots: false, edges: true });
    // the cul-de-sacs: from a point on a street, out a way, ending in a turning circle
    const culs = [
      [loopX(140, -1), 140, -1, 0, 55], [loopX(-140, -1), -140, -1, 0, 55],
      [CX - 110, loopZ(CX - 110, 1), 0, 1, 62], [CX + 100, loopZ(CX + 100, 1), 0, 1, 62],
      [CX - 80, loopZ(CX - 80, -1), 0, -1, 62], [CX + 110, loopZ(CX + 110, -1), 0, -1, 62],
      [CX, 130, -1, 0, 125], [CX, -150, 1, 0, 125],
    ];
    culs.forEach(([x, z, dx, dz, len], k) => {
      const s = street(STREET_NAMES[k], line(x, z, x + dx * len, z + dz * len), STREET_HW);
      s.bulb = { x: x + dx * len, z: z + dz * len, dx, dz };
    });
    this.streets = streets;
    this.loop = loop;
    // where streets meet (no centre line painted across them)
    const joins = [{ x: CX, z: 0 }];
    for (const s of streets) {
      if (s.closed) continue;
      for (const p of [s.pts[0], s.pts[s.pts.length - 1]]) if (!s.bulb || p === s.pts[0]) joins.push(p);
    }
    // every street as samples every couple of metres, filed by cell, for "how far from a road"
    this.roadCells = new Map();
    const file = (x, z, hw) => {
      const k = `${Math.floor(x / 16)},${Math.floor(z / 16)}`;
      if (!this.roadCells.has(k)) this.roadCells.set(k, []);
      this.roadCells.get(k).push({ x, z, hw });
    };
    for (const s of streets) {
      const P = s.closed ? [...s.pts, s.pts[0]] : s.pts;
      for (let k = 0; k < P.length - 1; k++) {
        const n = Math.ceil(Math.hypot(P[k + 1].x - P[k].x, P[k + 1].z - P[k].z) / 2);
        for (let j = 0; j < n; j++) file(lerp(P[k].x, P[k + 1].x, j / n), lerp(P[k].z, P[k + 1].z, j / n), s.hw);
      }
      if (s.bulb) file(s.bulb.x, s.bulb.z, BULB);
    }

    // ---------- builders ----------
    const B = new ChunkedBuilder(); // buildings: walls, roofs, doors (vertex colours, cast shadows)
    B.ao = (x, y) => groundAO(y - PLAIN); // (baked shading, darker toward the ground)
    const Wn = new ChunkedBuilder(); // windows (they glow after dark)
    const G = new ChunkedBuilder(); // roads, sidewalks, driveways, lots, the field (take shadows)
    const P = new ChunkedBuilder(); // paint, over the roads
    const ROAD = C(0x55585f), CONCRETE = C(0xc9c6bd), PAINT_Y = C(0xf2c230), PAINT_W = C(0xf2f2ee), LAWN = C(0x6fb04f);
    const UP = [0, 1, 0];

    // the lawns under it all (but not under the metro's line, which has its own bed and goes down
    // into a cutting at the west end: rail.js)
    const lineX0 = -1030, lineZ0 = RAIL_Z - RAIL_HW, lineZ1 = RAIL_Z + RAIL_HW;
    for (let x = WEST.x0; x < FOOT - 0.01; x += 80) {
      for (let z = WEST.z0; z < WEST.z1 - 0.01; z += 80) {
        const z1 = Math.min(WEST.z1, z + 80);
        // (and not over Maple Brook's band, which river.js fills in)
        for (const [xl, x1] of [[x, Math.min(FOOT, x + 80, RIVER_BAND[0])], [Math.max(x, RIVER_BAND[1]), Math.min(FOOT, x + 80)]]) {
          if (x1 - xl < 0.01) continue;
          if (x1 <= lineX0 || z1 <= lineZ0 || z >= lineZ1) {
            G.flat(xl, z, x1, z1, PLAIN, LAWN);
            continue;
          }
          if (xl < lineX0) G.flat(xl, z, lineX0, z1, PLAIN, LAWN);
          const xa = Math.max(xl, lineX0);
          if (z < lineZ0) G.flat(xa, z, x1, lineZ0, PLAIN, LAWN);
          if (z1 > lineZ1) G.flat(xa, lineZ1, x1, z1, PLAIN, LAWN);
        }
      }
    }

    // a strip along a street from offset o0 to o1 (right of the centre line), at y(x, z)
    const strip = (bld, s, o0, o1, y, color, skip = null) => {
      const pts = s.closed ? [...s.pts, s.pts[0]] : s.pts, n = pts.length;
      const nrm = pts.map((p, k) => {
        const a = pts[Math.max(0, k - 1)], b = pts[Math.min(n - 1, k + 1)];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        return [(b.z - a.z) / l, -(b.x - a.x) / l]; // right of the direction of travel
      });
      if (s.closed) nrm[n - 1] = nrm[0];
      for (let k = 0; k < n - 1; k++) {
        if (skip && skip(pts[k], pts[k + 1])) continue;
        const p = pts[k], q = pts[k + 1], np = nrm[k], nq = nrm[k + 1];
        const at = (pt, nn, o) => {
          const x = pt.x + nn[0] * o, z = pt.z + nn[1] * o;
          return [x, y(x, z, pt), z];
        };
        bld.face(at(p, np, o0), at(q, nq, o0), at(q, nq, o1), at(p, np, o1), UP, color);
      }
    };
    const roadY = (x, z, pt) => this.ground(pt.x, pt.z); // (level across the road)
    const nearJoin = (p, q, d) => joins.some((j) => Math.hypot(j.x - (p.x + q.x) / 2, j.z - (p.z + q.z) / 2) < d);
    const onBridge = (p, q) => Math.abs((p.x + q.x) / 2 - riverX((p.z + q.z) / 2)) < SPAN0 + 1;
    for (const s of streets) {
      strip(G, s, -s.hw, s.hw, roadY, ROAD, s.entry ? onBridge : null);
      if (s.walks) {
        const wy = () => PLAIN + WALK;
        strip(G, s, -s.hw - SIDEWALK, -s.hw, wy, CONCRETE);
        strip(G, s, s.hw, s.hw + SIDEWALK, wy, CONCRETE);
      }
      if (s.paint) {
        const py = (x, z, pt) => roadY(x, z, pt) + 0.02;
        if (s.edges) {
          // white edge lines (as the spur's it carries on from), stopping short of the loop
          const nearStart = (p) => Math.hypot(p.x - s.pts[0].x, p.z - s.pts[0].z) < 14;
          strip(P, s, -s.hw + 0.5, -s.hw + 0.65, py, PAINT_W, nearStart);
          strip(P, s, s.hw - 0.65, s.hw - 0.5, py, PAINT_W, nearStart);
        }
        if (s.entry) {
          // a double yellow line, and white edge lines
          strip(P, s, -0.3, -0.12, py, PAINT_Y, (p, q) => nearJoin(p, q, 10) || onBridge(p, q));
          strip(P, s, 0.12, 0.3, py, PAINT_Y, (p, q) => nearJoin(p, q, 10) || onBridge(p, q));
          strip(P, s, -s.hw + 0.4, -s.hw + 0.55, py, PAINT_W, (p, q) => p.x > -EDGE - 1 || nearJoin(p, q, 10) || onBridge(p, q));
          strip(P, s, s.hw - 0.55, s.hw - 0.4, py, PAINT_W, (p, q) => p.x > -EDGE - 1 || nearJoin(p, q, 10) || onBridge(p, q));
        } else {
          let d = 0;
          strip(P, s, -0.08, 0.08, py, PAINT_Y, (p, q) => {
            d += Math.hypot(q.x - p.x, q.z - p.z);
            return Math.floor(d / 4) % 2 === 1 || nearJoin(p, q, s.closed ? 14 : 10);
          });
        }
      }
      if (s.bulb) {
        // the turning circle, and a sidewalk round it
        const b = s.bulb, y = this.ground(b.x, b.z), N = 24;
        for (let k = 0; k < N; k++) {
          const a0 = (k / N) * Math.PI * 2, a1 = ((k + 1) / N) * Math.PI * 2;
          const at = (a, rr, yy) => [b.x + Math.cos(a) * rr, yy, b.z + Math.sin(a) * rr];
          G.face([b.x, y, b.z], at(a0, BULB, y), at(a1, BULB, y), at(a1, BULB, y), UP, ROAD);
          G.face(at(a0, BULB, PLAIN + WALK), at(a0, BULB + SIDEWALK, PLAIN + WALK), at(a1, BULB + SIDEWALK, PLAIN + WALK), at(a1, BULB, PLAIN + WALK), UP, CONCRETE);
        }
      }
    }

    // ---------- the landmarks' plots, kept clear of houses ----------
    const PLAZA = { x0: CX + 70, x1: CX + RX - 18, z0: -64, z1: -STREET_HW - 3 };
    const SCHOOL = { x0: CX - RX + 18, x1: CX - STREET_HW - 4, z0: -RZ + 16, z1: -STREET_HW - 3 };
    const PARK = { x0: CX + STREET_HW + 4, x1: CX + RX - 16, z0: STREET_HW + 3, z1: RZ - 16 };
    const reserved = [PLAZA, SCHOOL, PARK];
    this.places = { PLAZA, SCHOOL, PARK };

    // ---------- instanced bits, gathered first and built at the end ----------
    const trees = []; // [x, z, scale]
    const mailboxes = [], pickets = [], hedges = [], lamps = []; // { x, z, rot }
    const parked = []; // { x, z, rot, type }
    this.chimneys = []; // their solids (each with smash: { k, x, y, z, rot })

    // ---------- houses ----------
    const SIDING = [0xf1ead8, 0xe8dcc0, 0xd7e3ea, 0xe9d3c9, 0xdfe8d2, 0xf4e6b8, 0xcfd6de, 0xe6e1f0].map(C);
    const ROOFS = [0x4a4f57, 0x5a3e33, 0x3f4a55, 0x6b4a3a, 0x52565e].map(C);
    const TRIM = C(0xfafaf6), DOORS = [0x8b2e2e, 0x2e4f8b, 0x2f6b3f, 0x3b3b3b, 0x7a5230].map(C), GARAGE = C(0xe4e2dc);
    const WIN = C(0xffffff);
    const clearance = (x, z) => {
      let best = Infinity;
      for (let cx = Math.floor((x - 20) / 16); cx <= Math.floor((x + 20) / 16); cx++) {
        for (let cz = Math.floor((z - 20) / 16); cz <= Math.floor((z + 20) / 16); cz++) {
          for (const p of this.roadCells.get(`${cx},${cz}`) || []) best = Math.min(best, Math.hypot(p.x - x, p.z - z) - p.hw);
        }
      }
      return best;
    };
    this.clearance = clearance;
    const inRect = (R, x, z, m = 0) => x > R.x0 - m && x < R.x1 + m && z > R.z0 - m && z < R.z1 + m;
    const placed = [];
    const tryLot = (s, px, pz, ax, az, side) => {
      // the lot's frame: a along the street, f toward it (from the lot)
      const nx = -az * side, nz = ax * side; // out from the street to the lot
      const off = s.hw + SIDEWALK + LOT_D / 2;
      const cx = px + nx * off, cz = pz + nz * off, fx = -nx, fz = -nz;
      const a = side > 0 ? [ax, az] : [-ax, -az]; // (so u runs left to right seen from the street)
      for (const [u, v] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const x = cx + a[0] * u * (LOT_W / 2) + fx * v * (LOT_D / 2), z = cz + a[1] * u * (LOT_W / 2) + fz * v * (LOT_D / 2);
        if (x < WEST.x0 + 5 || x > Math.min(FOOT - 4, RIVER_BAND[0] - 2) || z < WEST.z0 + 5 || z > WEST.z1 - 5) return null;
        if (clearance(x, z) < SIDEWALK - 0.3) return null;
        if (reserved.some((R) => inRect(R, x, z, 2))) return null;
        if (Math.abs(z - RAIL_Z) < RAIL_ST_HW + 3) return null; // (the metro runs straight across, east-west)
        const e = ((x - POND.x) / POND.rx) ** 2 + ((z - POND.z) / POND.rz) ** 2;
        if (e < 2) return null;
      }
      if (placed.some((o) => Math.hypot(o.x - cx, o.z - cz) < LOT_W - 0.5)) return null;
      const lot = { x: cx, z: cz, ax: a[0], az: a[1], fx, fz, street: s };
      placed.push(lot);
      return lot;
    };
    // walk each street's sides, and round each turning circle
    for (const s of streets) {
      if (!s.lots) continue;
      const pts = s.closed ? [...s.pts, s.pts[0]] : s.pts;
      let along = 0;
      const marks = [];
      for (let k = 0; k < pts.length - 1; k++) {
        const p = pts[k], q = pts[k + 1], l = Math.hypot(q.x - p.x, q.z - p.z);
        marks.push({ p, q, s0: along, l });
        along += l;
      }
      for (const side of [-1, 1]) {
        for (let d = s.closed ? 0 : 14; d < along - (s.closed ? 0 : 10); d += LOT_STEP) {
          const m = marks.find((mm) => d >= mm.s0 && d < mm.s0 + mm.l) || marks[marks.length - 1];
          const t = (d - m.s0) / m.l, ax = (m.q.x - m.p.x) / m.l, az = (m.q.z - m.p.z) / m.l;
          const lot = tryLot(s, lerp(m.p.x, m.q.x, t), lerp(m.p.z, m.q.z, t), ax, az, side);
          if (lot) this.house(lot, r, B, Wn, G, { SIDING, ROOFS, TRIM, DOORS, GARAGE, WIN, CONCRETE }, trees, mailboxes, pickets, hedges, parked);
        }
      }
      if (s.bulb) {
        const b = s.bulb, back = Math.atan2(-b.dz, -b.dx);
        for (let a = back + 0.9; a < back + Math.PI * 2 - 0.9; a += 0.62) {
          const px = b.x + Math.cos(a) * (BULB - s.hw), pz = b.z + Math.sin(a) * (BULB - s.hw);
          // (tangent, so the lot faces the middle of the circle)
          const lot = tryLot({ hw: s.hw }, px, pz, -Math.sin(a), Math.cos(a), -1);
          if (lot) {
            lot.street = s;
            this.house(lot, r, B, Wn, G, { SIDING, ROOFS, TRIM, DOORS, GARAGE, WIN, CONCRETE }, trees, mailboxes, pickets, hedges, parked);
          }
        }
      }
    }
    this.houseCount = placed.length;

    // ---------- street lamps, along the loop and the avenues ----------
    for (const s of streets) {
      if (!(s.closed || s.name === 'Oak Ave' || s.name === 'Elm St')) continue;
      const pts = s.closed ? [...s.pts, s.pts[0]] : s.pts;
      let d = 0, next = 20;
      for (let k = 0; k < pts.length - 1; k++) {
        const p = pts[k], q = pts[k + 1], l = Math.hypot(q.x - p.x, q.z - p.z);
        d += l;
        if (d < next) continue;
        next = d + 46;
        const ax = (q.x - p.x) / l, az = (q.z - p.z) / l, nx = az, nz = -ax; // right of the street
        const o = s.hw + SIDEWALK - 0.4, x = p.x + nx * o, z = p.z + nz * o;
        if (nearJoin(p, q, 16) || clearance(x, z) < SIDEWALK - 0.6 || Math.abs(z - RAIL_Z) < RAIL_ST_HW + 3 || (x > RIVER_BAND[0] - 1 && x < RIVER_BAND[1] + 1)) continue;
        lamps.push({ x, z, rot: Math.atan2(nx, nz) }); // (its arm, along local -z, reaching over the street)
      }
    }
    // and a pair where Yard Rd leaves the loop
    for (const [sg, dz] of [[1, 14], [-1, 30]]) lamps.push({ x: YARD_LINK.x + sg * (YARD_LINK.hw + 1.5), z: loopZ(YARD_LINK.x, 1) + dz, rot: (sg * Math.PI) / 2 });
    // trees along the ways in, once they're down on the plain
    for (const e of this.entries) {
      for (let x = FOOT - 10; x > e.pts[e.pts.length - 1].x + 20; x -= 16) {
        for (const sg of [-1, 1]) trees.push([x + (r() - 0.5) * 3, e.pts[0].z + sg * (ENTRY_HW + 4 + r() * 2), 1.4 + r() * 0.5]);
      }
    }

    // ---------- the landmarks ----------
    this.buildPlaza(PLAZA, B, Wn, G, P, parked, trees, r);
    this.buildSchool(SCHOOL, B, Wn, G, P, parked, trees, r);
    this.buildPark(PARK, G, trees, r);

    // ---------- the fence round it all ----------
    this.buildFence();
    // Maple Brook, down the east side: Mill Rd's bridge is out, Orchard Rd's isn't
    this.river = new River(scene, city, this.entries.map((e, k) => ({ z: e.pts[0].z, hw: ENTRY_HW, out: k === 0 })));
    this.river.finish(RAIL_Z, RAIL_HW);

    // ---------- meshes ----------
    const vc = new THREE.MeshLambertMaterial({ vertexColors: true });
    B.meshes(this.group, vc, { shadow: true, receive: true });
    const winMat = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0x26384f, emissive: 0x000000 });
    addLamp(winMat, 0xffd98a);
    Wn.meshes(this.group, winMat, { shadow: false });
    G.meshes(this.group, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 0.34), { shadow: false, receive: true });
    P.meshes(this.group, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 0.6), { shadow: false, receive: true });
    this.buildTrees(trees);
    this.buildKnockables(mailboxes, pickets, hedges, lamps);
    this.buildParked(parked);
    this.buildChimneys();

    // ---------- for the traffic, the police and the minimap ----------
    this.trafficRoute = loop.pts.map((p) => ({ x: p.x, z: p.z, y: this.ground(p.x, p.z), w: 0, limit: LOOP_SPEED }));
    this.navNodes = this.buildNav();
    this.mapLines = streets.map((s) => ({ pts: s.closed ? [...s.pts, s.pts[0]] : s.pts, hw: s.hw, bulb: s.bulb }));
  }

  // ---------- the ground ----------
  // The surface height anywhere in the fenced patch: the bank and the plain (a touch up, as the
  // streets are), the street gaps in the edge of town easing from the town's street to the bank's
  // top, and the pond's shallow bowl
  ground(x, z) {
    if (x > -A) {
      for (const zs of this.entryZ) {
        if (Math.abs(z - zs) < ROAD_W / 2 + 0.01) {
          const f = clamp((-EDGE - x) / (A - EDGE), 0, 1);
          return lerp(heightAt(x, z), this.cs.sides[3].top(z) + LIFT, f);
        }
      }
      return heightAt(x, z) + CURB;
    }
    let h = (this.cs.bankAt(x, z) ?? PLAIN) + LIFT;
    const e = ((x - POND.x) / POND.rx) ** 2 + ((z - POND.z) / POND.rz) ** 2;
    if (e < 1) h -= 0.75 * (1 - e) ** 0.7;
    return Math.min(h, channelY(x, z)); // (and Maple Brook's channel)
  }

  inside(p) {
    return p.x >= WEST.x0 && p.x <= WEST.x1 && p.z >= WEST.z0 && p.z <= WEST.z1 && p.x < -LIMIT;
  }

  // or out in the fields round it, or the stunt yard's?
  inFields(p) {
    const F = YARD_FIELD;
    return (p.x >= WEST.x0 - VERGE && p.x <= FOOT && Math.abs(p.z) <= WEST.z1 + VERGE) || (p.x >= F.x0 && p.x <= F.x1 && p.z >= F.z0 && p.z <= F.z1);
  }

  // ---------- one house on its lot ----------
  house(lot, r, B, Wn, G, pal, trees, mailboxes, pickets, hedges, parked) {
    const { x: cx, z: cz, ax, az, fx, fz } = lot;
    const W = (u, v, y) => [cx + ax * u + fx * v, y, cz + az * u + fz * v];
    const Y = PLAIN;
    const lbox = (bld, u0, u1, v0, v1, y0, y1, color, top = true) => {
      bld.face(W(u0, v1, y0), W(u1, v1, y0), W(u1, v1, y1), W(u0, v1, y1), [fx, 0, fz], color);
      bld.face(W(u0, v0, y0), W(u1, v0, y0), W(u1, v0, y1), W(u0, v0, y1), [-fx, 0, -fz], color);
      bld.face(W(u1, v0, y0), W(u1, v1, y0), W(u1, v1, y1), W(u1, v0, y1), [ax, 0, az], color);
      bld.face(W(u0, v0, y0), W(u0, v1, y0), W(u0, v1, y1), W(u0, v0, y1), [-ax, 0, -az], color);
      if (top) bld.face(W(u0, v0, y1), W(u1, v0, y1), W(u1, v1, y1), W(u0, v1, y1), [0, 1, 0], color);
    };
    // a pitched roof over [u0,u1]×[v0,v1] from eaves at y up rise, its ridge along u (or along v)
    const roof = (u0, u1, v0, v1, y, rise, color, wall, alongU) => {
      const o = 0.45;
      if (alongU) {
        const vm = (v0 + v1) / 2;
        B.face(W(u0 - 0.3, v0 - o, y), W(u1 + 0.3, v0 - o, y), W(u1 + 0.3, vm, y + rise), W(u0 - 0.3, vm, y + rise), [-fx, 1, -fz], color);
        B.face(W(u0 - 0.3, v1 + o, y), W(u1 + 0.3, v1 + o, y), W(u1 + 0.3, vm, y + rise), W(u0 - 0.3, vm, y + rise), [fx, 1, fz], color);
        B.face(W(u0, v0, y), W(u0, v1, y), W(u0, vm, y + rise), W(u0, vm, y + rise), [-ax, 0, -az], wall);
        B.face(W(u1, v0, y), W(u1, v1, y), W(u1, vm, y + rise), W(u1, vm, y + rise), [ax, 0, az], wall);
      } else {
        const um = (u0 + u1) / 2;
        B.face(W(u0 - o, v0 - 0.3, y), W(u0 - o, v1 + 0.3, y), W(um, v1 + 0.3, y + rise), W(um, v0 - 0.3, y + rise), [-ax, 1, -az], color);
        B.face(W(u1 + o, v0 - 0.3, y), W(u1 + o, v1 + 0.3, y), W(um, v1 + 0.3, y + rise), W(um, v0 - 0.3, y + rise), [ax, 1, az], color);
        B.face(W(u0, v0, y), W(u1, v0, y), W(um, v0, y + rise), W(um, v0, y + rise), [-fx, 0, -fz], wall);
        B.face(W(u0, v1, y), W(u1, v1, y), W(um, v1, y + rise), W(um, v1, y + rise), [fx, 0, fz], wall);
      }
    };
    const pick = (list) => list[Math.floor(r() * list.length)];
    const wall = pick(pal.SIDING), roofC = pick(pal.ROOFS);
    const two = r() < 0.45, h = two ? 6.0 : 3.3;
    const w = 9 + r() * 3, d = 8 + r() * 2.5;
    const setback = 6.5 + r() * 2;
    const vf = LOT_D / 2 - setback, vb = vf - d; // the house's front and back
    const g = r() < 0.5 ? 1 : -1; // which side the garage is on
    const ub0 = g > 0 ? -LOT_W / 2 + 1 : LOT_W / 2 - 1 - w, ub1 = ub0 + w;
    const gu0 = g > 0 ? ub1 : ub0 - 6.2, gu1 = gu0 + 6.2;
    // the house
    lbox(B, ub0, ub1, vb, vf, Y, Y + h, wall, false);
    const rise = 2.4 + r() * 0.8, alongU = r() < 0.7;
    roof(ub0, ub1, vb, vf, Y + h, rise, roofC, wall, alongU);
    let chimney = null;
    if (r() < 0.4) {
      const u = lerp(ub0 + 1, ub1 - 2, r());
      chimney = [u, u + 1.1, vb + d * 0.3, vb + d * 0.3 + 1.1]; // (drawn with the rest, in buildChimneys)
    }
    // the garage, a flat-roofed box, and its door
    lbox(B, gu0, gu1, vf - 7, vf, Y, Y + 3.0, wall);
    B.face(W(gu0 + 0.5, vf + 0.04, Y), W(gu1 - 0.5, vf + 0.04, Y), W(gu1 - 0.5, vf + 0.04, Y + 2.4), W(gu0 + 0.5, vf + 0.04, Y + 2.4), [fx, 0, fz], pal.GARAGE);
    // the front door, and windows
    const du = g > 0 ? ub0 + w * 0.35 : ub1 - w * 0.35;
    B.face(W(du - 0.5, vf + 0.04, Y), W(du + 0.5, vf + 0.04, Y), W(du + 0.5, vf + 0.04, Y + 2.2), W(du - 0.5, vf + 0.04, Y + 2.2), [fx, 0, fz], pick(pal.DOORS));
    const win = (u, y, face) => {
      const [nx, nz, vv, uu] = face === 'front' ? [fx, fz, vf + 0.05, u] : face === 'back' ? [-fx, -fz, vb - 0.05, u] : null;
      Wn.face(W(uu - 0.6, vv, y), W(uu + 0.6, vv, y), W(uu + 0.6, vv, y + 1.2), W(uu - 0.6, vv, y + 1.2), [nx, 0, nz], pal.WIN);
    };
    for (let u = ub0 + 1.6; u < ub1 - 1; u += 2.6) {
      if (Math.abs(u - du) > 1.4) win(u, Y + 1.0, 'front');
      if (two) win(u, Y + 3.8, 'front');
      win(u, Y + 1.0, 'back');
    }
    // the driveway, across the sidewalk to the street
    G.face(W(gu0 + 0.4, vf, Y + PAVE), W(gu1 - 0.4, vf, Y + PAVE), W(gu1 - 0.4, LOT_D / 2 + SIDEWALK + 0.2, Y + PAVE), W(gu0 + 0.4, LOT_D / 2 + SIDEWALK + 0.2, Y + PAVE), [0, 1, 0], pal.CONCRETE);
    // a path from the door to the sidewalk
    G.face(W(du - 0.6, vf, Y + WALK), W(du + 0.6, vf, Y + WALK), W(du + 0.6, LOT_D / 2, Y + WALK), W(du - 0.6, LOT_D / 2, Y + WALK), [0, 1, 0], pal.CONCRETE);
    // solid: the house and the garage
    const rot = Math.atan2(fx, fz);
    const solid = (u0, u1, v0, v1, top) => {
      const [x, , z] = W((u0 + u1) / 2, (v0 + v1) / 2, 0);
      const s = this.city.addSolidRotated(x, z, (u1 - u0) / 2, (v1 - v0) / 2, rot, 'building', top - Y);
      s.y0 = Y - 1;
      s.y1 = top;
      return s;
    };
    // (each only up to where its roof starts: you can land on the roofs. The house's roof is two
    // slopes, up from the eaves to the ridge, that lift you onto them from anywhere inside them;
    // the garage's is flat)
    solid(ub0, ub1, vb, vf, Y + h);
    solid(gu0, gu1, vf - 7, vf, Y + 3.0);
    if (chimney) {
      // (one you can smash: drive into it across the roof)
      const c = solid(...chimney, Y + h + 3.6);
      c.y0 = Y + h - 0.5;
      c.kind = 'chimney';
      const [x, , z] = W((chimney[0] + chimney[1]) / 2, (chimney[2] + chimney[3]) / 2, 0);
      c.smash = { k: this.chimneys.length, x, y: Y + h + 1.8, z, rot, hit: () => this.smashChimney(c) };
      this.chimneys.push(c);
    }
    const o = 0.45;
    const slope = (along, u0, u1, h0, h1, v0, v1) => {
      // along u (the lot's width) or along v (its depth)
      const [ux, uz, vx, vz] = along === 'u' ? [ax, az, fx, fz] : [fx, fz, ax, az];
      this.city.addDeck({ cx, cz, ux, uz, vx, vz, u0, u1, v0, v1, h0, h1, thick: 1, reach: rise + 0.6 });
    };
    if (alongU) {
      // (the ridge runs along u: the slopes go across v, front and back)
      const vm = (vb + vf) / 2;
      slope('v', vb - o, vm, Y + h, Y + h + rise, ub0 - 0.3, ub1 + 0.3);
      slope('v', vm, vf + o, Y + h + rise, Y + h, ub0 - 0.3, ub1 + 0.3);
    } else {
      const um = (ub0 + ub1) / 2;
      slope('u', ub0 - o, um, Y + h, Y + h + rise, vb - 0.3, vf + 0.3);
      slope('u', um, ub1 + o, Y + h + rise, Y + h, vb - 0.3, vf + 0.3);
    }
    this.city.addDeck({ cx, cz, ux: ax, uz: az, vx: fx, vz: fz, u0: gu0, u1: gu1, v0: vf - 7, v1: vf, h0: Y + 3.0, h1: Y + 3.0, thick: 1 });
    // a car on the driveway, sometimes two
    if (r() < 0.6) {
      const [x, , z] = W((gu0 + gu1) / 2, vf + 3.4, 0);
      parked.push({ x, z, rot: r() < 0.5 ? rot : rot + Math.PI, type: pick(['sedan', 'suv', 'hatch', 'pickup']) });
    }
    // the mailbox, by the sidewalk
    const mu = g > 0 ? gu1 + 0.9 : gu0 - 0.9;
    const [mx, , mz] = W(clamp(mu, -LOT_W / 2 + 0.5, LOT_W / 2 - 0.5), LOT_D / 2 - 0.5, 0);
    mailboxes.push({ x: mx, z: mz, rot });
    // a picket fence or a hedge along the front, with gaps for the driveway and the path
    const front = r();
    if (front < 0.6) {
      const list = front < 0.35 ? pickets : hedges, seg = 2.4, v = LOT_D / 2 - 1.2;
      for (let u = -LOT_W / 2 + seg / 2; u < LOT_W / 2; u += seg) {
        if (u > gu0 - 1.4 && u < gu1 + 1.4) continue;
        if (Math.abs(u - du) < 1.9) continue;
        const [x, , z] = W(u, v, 0);
        list.push({ x, z, rot: Math.atan2(ax, az) });
      }
    }
    // a tree or two
    const nT = Math.floor(r() * 3);
    for (let k = 0; k < nT; k++) {
      const back = r() < 0.5;
      const u = lerp(-LOT_W / 2 + 2, LOT_W / 2 - 2, r()), v = back ? lerp(-LOT_D / 2 + 2, vb - 2.5, r()) : lerp(vf + 2, LOT_D / 2 - 2.5, r());
      if (!back && u > gu0 - 2 && u < gu1 + 2) continue;
      const [x, , z] = W(u, v, 0);
      trees.push([x, z, 1.1 + r() * 0.7]);
    }
    this.lots.push({ x: cx + fx * ((vb + vf) / 2), z: cz + fz * ((vb + vf) / 2), ax, az, fx, fz, hw: w / 2, hd: d / 2 });
    // the delivery address: at the kerb in front
    const [sx, , sz] = W(0, LOT_D / 2 + SIDEWALK + 1.8, 0);
    this.spots.push({ x: sx, z: sz, y: this.ground(sx, sz), dir: [ax, az], normal: [-fx, -fz], restaurant: false, name: null, suburb: true });
  }

  // ---------- the shopping plaza ----------
  buildPlaza(R, B, Wn, G, P, parked, trees, r) {
    const Y = PLAIN, z0 = R.z0, zf = R.z0 + 15, x0 = R.x0 + 6, x1 = R.x1 - 4;
    const C = (h) => new THREE.Color(h);
    B.box(x0, Y, z0, x1, Y + 5.5, zf, { color: C(0xd9cdb2) });
    B.box(x0, Y + 5.5, z0, x1, Y + 6.3, zf, { color: C(0xbfb296) }); // the parapet
    // the lot in front, with bays
    G.flat(R.x0, zf, R.x1, R.z1, Y + PAVE, C(0x5d6067));
    const W = C(0xf2f2ee);
    for (let x = R.x0 + 6; x < R.x1 - 4; x += 3) {
      P.flat(x - 0.06, zf + 8, x + 0.06, zf + 14, Y + PAVE + 0.02, W);
      P.flat(x - 0.06, R.z1 - 18, x + 0.06, R.z1 - 12, Y + PAVE + 0.02, W);
    }
    const AWN = [0xd2483a, 0x2f7fd4, 0x2fb36b, 0xf0a31e, 0x8a4fc2].map(C);
    const shop = (x1 - x0) / SHOPS.length;
    SHOPS.forEach((name, k) => {
      const sx0 = x0 + k * shop, sx1 = sx0 + shop, mx = (sx0 + sx1) / 2;
      B.box(sx0 + 1, Y + 3.0, zf, sx1 - 1, Y + 3.4, zf + 2.2, { color: AWN[k] });
      Wn.face([sx0 + 1.5, Y + 0.4, zf + 0.05], [mx - 1.3, Y + 0.4, zf + 0.05], [mx - 1.3, Y + 2.7, zf + 0.05], [sx0 + 1.5, Y + 2.7, zf + 0.05], [0, 0, 1], C(0xffffff));
      Wn.face([mx + 1.3, Y + 0.4, zf + 0.05], [sx1 - 1.5, Y + 0.4, zf + 0.05], [sx1 - 1.5, Y + 2.7, zf + 0.05], [mx + 1.3, Y + 2.7, zf + 0.05], [0, 0, 1], C(0xffffff));
      B.face([mx - 0.9, Y, zf + 0.04], [mx + 0.9, Y, zf + 0.04], [mx + 0.9, Y + 2.5, zf + 0.04], [mx - 0.9, Y + 2.5, zf + 0.04], [0, 0, 1], C(0x3b4048));
      const sign = signMesh(name);
      sign.scale.setScalar(Math.min(1, (shop - 2) / 7));
      sign.position.set(mx, Y + 4.4, zf + 0.06);
      this.group.add(sign);
      if (k === 0) {
        this.spots.push({ x: mx, z: zf + 6, y: this.ground(mx, zf + 6), dir: [1, 0], normal: [0, -1], restaurant: true, name, suburb: true });
      }
    });
    this.city.addSolid(x0, z0, x1, zf, 'building', 8);
    for (let k = 0; k < 7; k++) {
      const front = r() < 0.5;
      const x = R.x0 + 7.5 + Math.floor(r() * ((R.x1 - R.x0 - 12) / 3)) * 3;
      parked.push({ x, z: front ? zf + 11 : R.z1 - 15, rot: front ? Math.PI : 0, type: ['sedan', 'suv', 'hatch', 'van'][k % 4] });
    }
    for (let x = R.x0 + 4; x < R.x1; x += 14) trees.push([x, R.z1 - 2, 1.2 + r() * 0.4]);
  }

  // ---------- the school, with its sports field ----------
  buildSchool(R, B, Wn, G, P, parked, trees, r) {
    const Y = PLAIN, C = (h) => new THREE.Color(h), BRICK = C(0xb4553f), STONE = C(0xd8d0c0);
    const bx1 = R.x1 - 52, bx0 = bx1 - 78, bz1 = R.z1 - 22, bz0 = bz1 - 30;
    const blocks = [[bx0, bz0, bx1, bz1], [bx0, bz0 - 42, bx0 + 30, bz0]];
    for (const [x0, z0, x1, z1] of blocks) {
      B.box(x0, Y, z0, x1, Y + 8.4, z1, { color: BRICK });
      B.box(x0 - 0.2, Y + 8.4, z0 - 0.2, x1 + 0.2, Y + 9.2, z1 + 0.2, { color: STONE });
      // (solid up to the top of its cornice, and a flat roof up there to land on)
      const sol = this.city.addSolid(x0, z0, x1, z1, 'building', 10);
      sol.y0 = Y - 1;
      sol.y1 = Y + 9.2;
      this.city.addDeck({ cx: x0 - 0.2, cz: z0 - 0.2, ux: 1, uz: 0, vx: 0, vz: 1, u0: 0, u1: x1 - x0 + 0.4, v0: 0, v1: z1 - z0 + 0.4, h0: Y + 9.2, h1: Y + 9.2, thick: 1 });
      // two rows of windows on each long side
      for (const [zf, nz] of [[z1 + 0.05, 1], [z0 - 0.05, -1]]) {
        for (let x = x0 + 2; x < x1 - 2; x += 3.4) {
          for (const y of [Y + 1.3, Y + 5.2]) Wn.face([x, y, zf], [x + 1.8, y, zf], [x + 1.8, y + 1.7, zf], [x, y + 1.7, zf], [0, 0, nz], C(0xffffff));
        }
      }
    }
    this.buildRoofHatch(bx1, (bz0 + bz1) / 2, Y + 9.2, B, C);
    // the entrance: a canopy over double doors, and the sign
    const ex = (bx0 + bx1) / 2 + 10;
    B.box(ex - 5, Y + 3.2, bz1, ex + 5, Y + 3.6, bz1 + 4, { color: STONE });
    B.face([ex - 1.6, Y, bz1 + 0.04], [ex + 1.6, Y, bz1 + 0.04], [ex + 1.6, Y + 2.6, bz1 + 0.04], [ex - 1.6, Y + 2.6, bz1 + 0.04], [0, 0, 1], C(0x2e4f8b));
    const sign = signMesh('MAPLE GROVE SCHOOL');
    sign.position.set(ex, Y + 6.8, bz1 + 0.06);
    this.group.add(sign);
    // the flagpole
    B.box(ex + 14, Y, bz1 + 8, ex + 14.25, Y + 11, bz1 + 8.25, { color: C(0xd0d4da) });
    B.box(ex + 14.25, Y + 9, bz1 + 8.05, ex + 16.6, Y + 10.6, bz1 + 8.2, { color: C(0xd2483a) });
    this.city.addSolid(ex + 13.9, bz1 + 7.9, ex + 14.35, bz1 + 8.35, 'lamp', 11);
    // the parking lot beside it
    const lx0 = bx1 + 6, lx1 = R.x1;
    G.flat(lx0, bz0 - 10, lx1, R.z1, Y + PAVE, C(0x5d6067));
    for (let z = bz0 - 6; z < R.z1 - 4; z += 3) {
      P.flat(lx0 + 2, z - 0.06, lx0 + 8, z + 0.06, Y + PAVE + 0.02, C(0xf2f2ee));
      P.flat(lx1 - 8, z - 0.06, lx1 - 2, z + 0.06, Y + PAVE + 0.02, C(0xf2f2ee));
    }
    for (let k = 0; k < 6; k++) {
      const left = r() < 0.5, z = bz0 - 4.5 + Math.floor(r() * 12) * 3;
      if (z > R.z1 - 4) continue;
      parked.push({ x: left ? lx0 + 5 : lx1 - 5, z, rot: left ? -Math.PI / 2 : Math.PI / 2, type: ['sedan', 'suv', 'hatch', 'pickup'][k % 4] });
    }
    // the sports field and the track round it
    const fx0 = R.x0 + 44, fx1 = R.x1 - 12, fz0 = R.z0 + 14, fz1 = bz0 - 52;
    const TRACK = C(0xb5553f), PITCH = C(0x5fa646), LINE = C(0xf2f2ee);
    // (the track's a ring round the pitch, not a sheet under it: a centimetre apart, the two
    // flickered through each other)
    // (and it stops short of the street and its sidewalk: Maple Loop cuts across its south-west
    // corner, and the two, at the same height, flickered through each other there too)
    const track = (x0, z0, x1, z1) => {
      const xm = (x0 + x1) / 2, zm = (z0 + z1) / 2, d = Math.hypot(x1 - x0, z1 - z0) / 2;
      const c = this.clearance(xm, zm);
      if (c > SIDEWALK + d) return G.flat(x0, z0, x1, z1, Y + WALK, TRACK);
      if (d < 0.2) return c >= SIDEWALK + 0.05 ? G.flat(x0, z0, x1, z1, Y + WALK, TRACK) : null;
      if (c < SIDEWALK - d) return null;
      for (const [ax, bx] of [[x0, xm], [xm, x1]]) for (const [az, bz] of [[z0, zm], [zm, z1]]) track(ax, az, bx, bz);
    };
    track(fx0 - 7, fz0 - 7, fx1 + 7, fz0);
    track(fx0 - 7, fz1, fx1 + 7, fz1 + 7);
    track(fx0 - 7, fz0, fx0, fz1);
    track(fx1, fz0, fx1 + 7, fz1);
    G.flat(fx0, fz0, fx1, fz1, Y + PAVE, PITCH);
    const ly = Y + PAVE + 0.02, mz = (fz0 + fz1) / 2, mx = (fx0 + fx1) / 2;
    // (for the ball, ball.js: the pitch, the track round it, and the goals' lines across x)
    this.field = { x0: fx0, x1: fx1, z0: fz0, z1: fz1, mx, mz, y: Y + PAVE, edge: 7, goals: [fx0 + 2, fx1 - 2], mouth: 3.5, depth: 1.6 };
    P.flat(fx0 + 2, fz0 + 2, fx1 - 2, fz0 + 2.15, ly, LINE);
    P.flat(fx0 + 2, fz1 - 2.15, fx1 - 2, fz1 - 2, ly, LINE);
    P.flat(fx0 + 2, fz0 + 2, fx0 + 2.15, fz1 - 2, ly, LINE);
    P.flat(fx1 - 2.15, fz0 + 2, fx1 - 2, fz1 - 2, ly, LINE);
    P.flat(mx - 0.075, fz0 + 2, mx + 0.075, fz1 - 2, ly, LINE);
    for (let k = 0; k < 24; k++) {
      const a0 = (k / 24) * Math.PI * 2, a1 = ((k + 1) / 24) * Math.PI * 2, rr = 9;
      P.face([mx + Math.cos(a0) * rr, ly, mz + Math.sin(a0) * rr], [mx + Math.cos(a1) * rr, ly, mz + Math.sin(a1) * rr],
        [mx + Math.cos(a1) * (rr - 0.15), ly, mz + Math.sin(a1) * (rr - 0.15)], [mx + Math.cos(a0) * (rr - 0.15), ly, mz + Math.sin(a0) * (rr - 0.15)], [0, 1, 0], LINE);
    }
    // the goals at each end
    for (const gx of [fx0 + 2, fx1 - 2]) {
      const sg = gx < mx ? -1 : 1;
      B.box(gx - 0.1, Y, mz - 3.7, gx + 0.1, Y + 2.4, mz - 3.5, { color: LINE });
      B.box(gx - 0.1, Y, mz + 3.5, gx + 0.1, Y + 2.4, mz + 3.7, { color: LINE });
      B.box(gx - 0.1, Y + 2.3, mz - 3.7, gx + 0.1, Y + 2.5, mz + 3.7, { color: LINE });
      for (const z of [mz - 3.6, mz + 3.6]) this.city.addSolid(gx - 0.15, z - 0.15, gx + 0.15, z + 0.15, 'barrier', 2.4);
      B.box(Math.min(gx, gx + sg * 1.6), Y, mz - 3.6, Math.max(gx, gx + sg * 1.6), Y + 0.05, mz + 3.6, { color: C(0xdddddd) });
    }
    // bleachers: two sets along each side and one at the west end (the east end's too close to the
    // street), each four stepped rows facing the pitch. They're ramps too: you can drive up them
    // from the pitch side (the deck runs edge to edge of the steps) and fly off the back
    const STEP_D = 1.1, STEP_H = 0.6, ROWS = 4, SEATS = C(0xa7adb6);
    const DEEP = ROWS * STEP_D, TOP = ROWS * STEP_H, SLOPE = STEP_H / STEP_D;
    const stands = [];
    // (cx, cz): the middle of its front edge; it rises along (ux, uz); len wide
    const bleachers = (cx, cz, ux, uz, len) => {
      const vx = -uz, vz = ux, rot = Math.atan2(ux, uz);
      const at = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v];
      for (let k = 0; k < ROWS; k++) {
        const [ax, az] = at(k * STEP_D, -len / 2), [bx, bz] = at((k + 1) * STEP_D, len / 2);
        B.box(Math.min(ax, bx), Y, Math.min(az, bz), Math.max(ax, bx), Y + STEP_H * (k + 1), Math.max(az, bz), { color: SEATS });
      }
      // the deck: up through the front edges of the steps (from half a metre out, so you can drive
      // onto it off the grass), then level along the top row
      const UP = (ROWS - 1) * STEP_D, h = (u) => STEP_H + SLOPE * u;
      this.city.addDeck({ cx, cz, ux, uz, vx, vz, u0: -0.5, u1: UP, v0: -len / 2, v1: len / 2, h0: Y + h(-0.5), h1: Y + h(UP), thick: 1 });
      this.city.addDeck({ cx, cz, ux, uz, vx, vz, u0: UP, u1: DEEP, v0: -len / 2, v1: len / 2, h0: Y + TOP, h1: Y + TOP, thick: 1 });
      // sloping ends, so you can drive up onto it from either end too (wings.js); and a wall along
      // the back, low enough that you clear it going off the top
      const [sx, sz] = at(-0.5, 0);
      addWings(this.city, B, { x: sx, z: sz, fx: ux, fz: uz, w: len, ground: () => Y, color: SEATS, ends: true,
        pts: [{ u: 0, y: Y + h(-0.5) }, { u: UP + 0.5, y: Y + TOP }, { u: DEEP + 0.5, y: Y + TOP }] });
      const [bx, bz] = at(DEEP - 0.06, 0);
      const back = this.city.addSolidRotated(bx, bz, len / 2, 0.06, rot, 'wall', 4);
      back.y0 = Y - 1;
      back.y1 = Y + TOP - 1.2;
      stands.push({ x0: Math.min(cx - vx * len / 2, cx + vx * len / 2) - 8, x1: Math.max(cx - vx * len / 2, cx + vx * len / 2) + 8 });
    };
    // (the north pair shifted east, clear of the school's back wing)
    for (const dx of [-28, 28]) bleachers(mx + dx, fz0 - 8, 0, -1, 36);
    for (const dx of [0, 40]) bleachers(mx + dx, fz1 + 8, 0, 1, 36);
    bleachers(fx0 - 8, mz, -1, 0, 36);
    // trees along the south edge, but not behind the bleachers there
    for (let x = R.x0 + 4; x < R.x1; x += 12) {
      if (!stands.some((st) => x > st.x0 && x < st.x1)) trees.push([x, R.z0 + 3, 1.3 + r() * 0.5]);
    }
  }

  // The stairway out onto the school's roof, near its east end: a bulkhead with a sloping top, low
  // at the west and up to door height at the east, where the door is. Its top is a ramp: take the
  // length of the roof at it and you fly off the end, over the parking lot.
  // (xe: the roof's east edge; zc: its middle across; RY: the roof's height)
  buildRoofHatch(xe, zc, RY, B, C) {
    const L = 7, H = 2.4, HW = 2, x0 = xe - 2.5 - L, x1 = xe - 2.5, z0 = zc - HW, z1 = zc + HW;
    const WALL = C(0xb9b4aa), LID = C(0x6c7f73), DOOR = C(0x8a3b2e), YEL = C(0xf0c21e), INK = C(0x1d2230);
    const top = (x) => RY + (H * (x - x0)) / L;
    B.face([x0, RY, z0], [x0, RY, z1], [x1, RY + H, z1], [x1, RY + H, z0], [-H / L, 1, 0], LID);
    B.face([x0, RY, z0], [x1, RY, z0], [x1, RY + H, z0], [x1, RY + H, z0], [0, 0, -1], WALL);
    B.face([x0, RY, z1], [x1, RY, z1], [x1, RY + H, z1], [x1, RY + H, z1], [0, 0, 1], WALL);
    B.face([x1, RY, z0], [x1, RY, z1], [x1, RY + H, z1], [x1, RY + H, z0], [1, 0, 0], WALL);
    // the door, and hazard stripes along the lip you take off from
    B.face([x1 + 0.03, RY, zc - 0.5], [x1 + 0.03, RY, zc + 0.5], [x1 + 0.03, RY + 2.05, zc + 0.5], [x1 + 0.03, RY + 2.05, zc - 0.5], [1, 0, 0], DOOR);
    const lip = 0.5, n = 8;
    for (let k = 0; k < n; k++) {
      const za = z0 + ((z1 - z0) * k) / n, zb = z0 + ((z1 - z0) * (k + 1)) / n, xa = x1 - lip;
      B.face([xa, top(xa) + 0.02, za], [xa, top(xa) + 0.02, zb], [x1, top(x1) + 0.02, zb], [x1, top(x1) + 0.02, za], [-H / L, 1, 0], k % 2 ? INK : YEL);
    }
    // the ramp to drive on
    this.city.addDeck({ cx: x0, cz: zc, ux: 1, uz: 0, vx: 0, vz: 1, u0: 0, u1: L, v0: -HW, v1: HW, h0: RY, h1: RY + H, thick: 1 });
    // sloping sides, so you can drive up onto it from beside it too (wings.js); the door end is low
    // enough that you clear it going off the top
    addWings(this.city, B, { x: x0, z: zc, fx: 1, fz: 0, w: 2 * HW, ground: () => RY, color: WALL, ends: true,
      pts: [{ u: 0, y: RY }, { u: L, y: RY + H }] });
    const back = this.city.addSolid(x1 - 0.12, z0, x1, z1, 'wall', 4);
    back.y0 = RY - 0.5;
    back.y1 = RY + H - 1.2;
    this.hatch = { x0, x1, z0, z1, RY, H };
  }

  // ---------- the park: a pond, paths, a playground and lots of trees ----------
  buildPark(R, G, trees, r) {
    const Y = PLAIN, C = (h) => new THREE.Color(h), N = 40;
    const at = (a, k, y) => [POND.x + Math.cos(a) * POND.rx * k, y, POND.z + Math.sin(a) * POND.rz * k];
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
      // the water (over the bowl the car sinks into), a sandy edge, and a path round it
      G.face([POND.x, Y + 0.035, POND.z], at(a0, 1, Y + 0.035), at(a1, 1, Y + 0.035), at(a1, 1, Y + 0.035), [0, 1, 0], C(0x3f86b8));
      G.face(at(a0, 1, Y + 0.03), at(a0, 1.12, Y + 0.03), at(a1, 1.12, Y + 0.03), at(a1, 1, Y + 0.03), [0, 1, 0], C(0xd9c99a));
      G.face(at(a0, 1.32, Y + WALK), at(a0, 1.42, Y + WALK), at(a1, 1.42, Y + WALK), at(a1, 1.32, Y + WALK), [0, 1, 0], C(0xcfc8b4));
    }
    // paths in from the streets
    const path = (x0, z0, x1, z1, w = 1.4) => {
      const l = Math.hypot(x1 - x0, z1 - z0), nx = (-(z1 - z0) / l) * w, nz = ((x1 - x0) / l) * w;
      G.face([x0 - nx, Y + WALK, z0 - nz], [x1 - nx, Y + WALK, z1 - nz], [x1 + nx, Y + WALK, z1 + nz], [x0 + nx, Y + WALK, z0 + nz], [0, 1, 0], C(0xcfc8b4));
    };
    path(POND.x, R.z0 - 2, POND.x, POND.z - POND.rz * 1.37);
    path(R.x0 - 2, POND.z, POND.x - POND.rx * 1.37, POND.z);
    path(R.x0 + 30, R.z0 - 2, R.x0 + 30, R.z0 + 70);
    // the playground: a sandpit, swings, a merry-go-round and a climbing frame
    const px = R.x0 + 32, pz = R.z0 + 62;
    G.flat(px - 10, pz - 8, px + 10, pz + 8, Y + WALK + 0.005, C(0xe2d3a4));
    const B = new Builder();
    const RED = C(0xd2483a), BLUE = C(0x2f7fd4), YEL = C(0xf0c21e), GRN = C(0x2fb36b), GREY = C(0x8a9098);
    // swings: an A-frame each end and a bar across, two seats
    for (const dx of [-7, -1]) B.box(px + dx - 0.12, Y, pz - 5.5, px + dx + 0.12, Y + 2.6, pz - 5.2, { color: BLUE });
    B.box(px - 7, Y + 2.5, pz - 5.5, px - 1, Y + 2.7, pz - 5.2, { color: BLUE });
    for (const sx of [-5.2, -2.8]) B.box(px + sx - 0.3, Y + 0.6, pz - 5.55, px + sx + 0.3, Y + 0.7, pz - 5.15, { color: GREY });
    // the merry-go-round: a low round platform on a post, turning all the time. Drive (or ride) up
    // onto it and it takes you round with it (spin(), from main.js)
    const MR = 3.2, MTOP = Y + 0.32, mx = px + 5.5, mz = pz - 0.2;
    const M = new Builder();
    const WEDGE = [RED, YEL, BLUE, GRN], NW = 24;
    for (let k = 0; k < NW; k++) {
      const a0 = (k / NW) * Math.PI * 2, a1 = ((k + 1) / NW) * Math.PI * 2;
      const [c0, s0, c1, s1] = [Math.cos(a0), Math.sin(a0), Math.cos(a1), Math.sin(a1)];
      const col = WEDGE[Math.floor((k * 4) / NW)];
      M.face([0, MTOP - Y, 0], [MR * c1, MTOP - Y, MR * s1], [MR * c0, MTOP - Y, MR * s0], [MR * c0, MTOP - Y, MR * s0], [0, 1, 0], col);
      M.face([MR * c0, 0.08, MR * s0], [MR * c0, MTOP - Y, MR * s0], [MR * c1, MTOP - Y, MR * s1], [MR * c1, 0.08, MR * s1], [(c0 + c1) / 2, 0, (s0 + s1) / 2], GREY);
    }
    // the post in the middle, and four rails from its top out to the rim
    const RT = MTOP - Y;
    M.box(-0.12, RT, -0.12, 0.12, RT + 1.0, 0.12, { color: GREY });
    M.box(-0.22, RT + 0.95, -0.22, 0.22, RT + 1.05, 0.22, { color: RED });
    for (const [ax, az] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const ex = ax * (MR - 0.3), ez = az * (MR - 0.3), w = 0.04;
      M.box(Math.min(0, ex) - w, RT + 0.85, Math.min(0, ez) - w, Math.max(0, ex) + w, RT + 0.93, Math.max(0, ez) + w, { color: GREY });
      M.box(ex - w, RT, ez - w, ex + w, RT + 0.9, ez + w, { color: GREY });
    }
    const spinner = new THREE.Mesh(M.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    spinner.position.set(mx, Y, mz);
    spinner.castShadow = true;
    this.group.add(spinner);
    // (round: city.surfaceAt only counts it inside MR of its middle)
    this.city.addDeck({ cx: mx, cz: mz, ux: 1, uz: 0, vx: 0, vz: 1, u0: -MR, u1: MR, v0: -MR, v1: MR, h0: MTOP, h1: MTOP, thick: 0.4, round: MR });
    this.merry = { x: mx, z: mz, r: MR, top: MTOP, mesh: spinner, w: 1.4 };
    // the climbing frame
    for (const [ox, oz] of [[0, 0], [2.2, 0], [0, 2.2], [2.2, 2.2]]) B.box(px - 6 + ox, Y, pz + 2 + oz, px - 5.8 + ox, Y + 2.4, pz + 2.2 + oz, { color: GRN });
    B.box(px - 6.1, Y + 2.3, pz + 1.9, px - 3.5, Y + 2.5, pz + 4.5, { color: GRN });
    const m = new THREE.Mesh(B.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.castShadow = true;
    this.group.add(m);
    for (const [x0, z0, x1, z1] of [[px - 7.2, pz - 5.6, px - 0.8, pz - 5.1], [px - 6.1, pz + 1.9, px - 3.5, pz + 4.5]]) {
      this.city.addSolid(x0, z0, x1, z1, 'barrier', 2.6);
    }
    // trees: lots, but not in the pond, on the paths or in the playground
    for (let k = 0; k < 70; k++) {
      const x = lerp(R.x0 + 3, R.x1 - 3, r()), z = lerp(R.z0 + 3, R.z1 - 3, r());
      const e = ((x - POND.x) / POND.rx) ** 2 + ((z - POND.z) / POND.rz) ** 2;
      if (e < 2.4) continue;
      if (Math.abs(x - px) < 13 && Math.abs(z - pz) < 11) continue;
      if (Math.abs(x - POND.x) < 3 && z < POND.z) continue;
      if (Math.abs(z - POND.z) < 3 && x < POND.x) continue;
      if (Math.abs(x - (R.x0 + 30)) < 3 && z < R.z0 + 72) continue;
      trees.push([x, z, 1.3 + r() * 0.9]);
    }
  }

  // ---------- the fence round the patch (a ranch fence you can't drive through) ----------
  buildFence() {
    const segs = [];
    const run = (x0, z0, x1, z1) => {
      const l = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(l / 4);
      for (let k = 0; k < n; k++) {
        const x = lerp(x0, x1, (k + 0.5) / n), z = lerp(z0, z1, (k + 0.5) / n);
        segs.push({ x, z, rot: Math.atan2(x1 - x0, z1 - z0), len: l / n });
      }
    };
    // (out round the fields beyond the lawns, as far as the foot of the bank: from there on it's
    // the ring's, round the town, ring.js)
    const X0 = WEST.x0 - VERGE, Z0 = WEST.z0 - VERGE, Z1 = WEST.z1 + VERGE;
    run(X0, Z0, X0, Z1);
    run(X0, Z0, CX - HR_FENCE, Z0); // (open where Harbor Road comes in)
    run(CX + HR_FENCE, Z0, FOOT, Z0);
    const F = YARD_FIELD; // (and out round the stunt yard's field)
    run(F.x1, Z1, FOOT, Z1);
    // (open where the north spur comes in from the highway: links.js)
    run(F.x1, Z1, F.x1, SPUR_ZW - 12);
    run(F.x1, SPUR_ZW + 12, F.x1, F.z1);
    run(X0, F.z1, F.x1, F.z1);
    run(X0, Z1, X0, F.z1);
    const parts = [
      new THREE.BoxGeometry(0.2, 1.4, 0.2).translate(0, 0.7, 2),
      new THREE.BoxGeometry(0.08, 0.16, 4).translate(0, 1.15, 0),
      new THREE.BoxGeometry(0.08, 0.16, 4).translate(0, 0.65, 0),
    ];
    const geo = mergeAll(parts);
    const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0x8a6a4a }), segs.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    segs.forEach((s, k) => {
      const y = this.ground(s.x, s.z) - LIFT;
      im.setMatrixAt(k, m.compose(p.set(s.x, y, s.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.rot), sc.set(1, 1, s.len / 4)));
      const sld = this.city.addSolidRotated(s.x, s.z, 0.25, s.len / 2 + 0.1, s.rot, 'wall', 1.4);
      sld.y0 = y - 2;
      sld.y1 = y + 1.4;
    });
    im.castShadow = true;
    im.computeBoundingSphere();
    this.group.add(im);
  }

  // ---------- trees (solid) ----------
  buildTrees(list) {
    const kept = list.filter(([x, z]) => this.clearance(x, z) > 1.2 && x < FOOT - 2 && (x < RIVER_BAND[0] - 1.5 || x > RIVER_BAND[1] + 1.5) && x > WEST.x0 + 2 && z > WEST.z0 + 2 && z < WEST.z1 - 2 && Math.abs(z - RAIL_Z) > RAIL_ST_HW + 2.5);
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.22, 2.4, 5).translate(0, 1.0, 0);
    const crownGeo = new THREE.IcosahedronGeometry(1.6, 0).translate(0, 3.4, 0);
    const trunk = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x6b4a32 }), kept.length);
    const crown = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), kept.length);
    const r = mulberry32(99), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    // contact shadows under them
    const blobs = new Blobs(this.group, kept.length, 0.34);
    for (const [x, z, sc] of kept) blobs.add(x, PLAIN, z, 3.8 * sc, 3.8 * sc);
    blobs.end();
    kept.forEach(([x, z, sc], k) => {
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r() * Math.PI * 2);
      m.compose(p.set(x, PLAIN - 0.1, z), q, s.set(sc, sc * (0.85 + r() * 0.4), sc));
      trunk.setMatrixAt(k, m);
      crown.setMatrixAt(k, m);
      crown.setColorAt(k, c.setHSL(0.22 + r() * 0.12, 0.45, 0.27 + r() * 0.1));
      this.city.addSolid(x - 0.35 * sc, z - 0.35 * sc, x + 0.35 * sc, z + 0.35 * sc, 'tree', 3);
    });
    for (const im of [trunk, crown]) {
      im.castShadow = true;
      im.computeBoundingSphere();
      this.group.add(im);
    }
  }

  // ---------- mailboxes, picket fences, hedges and street lamps: they go over ----------
  buildKnockables(mailboxes, pickets, hedges, lamps) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    const set = (geoMats, list, solidFor) => {
      const ims = geoMats.map(([g, mat]) => new THREE.InstancedMesh(g, mat, Math.max(1, list.length)));
      list.forEach((it, k) => {
        const y = this.ground(it.x, it.z) - LIFT;
        m.compose(p.set(it.x, y, it.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, it.rot), one);
        for (const im of ims) im.setMatrixAt(k, m);
        const sld = solidFor(it);
        this.city.addKnock(sld, ims.map((im) => ({ im, k })), it.x, y, it.z);
      });
      for (const im of ims) {
        im.count = list.length;
        im.castShadow = true;
        im.computeBoundingSphere();
        this.group.add(im);
      }
    };
    const L = (hex) => new THREE.MeshLambertMaterial({ color: hex });
    // a mailbox on a post
    set([[mergeAll([new THREE.BoxGeometry(0.1, 1.1, 0.1).translate(0, 0.55, 0), new THREE.BoxGeometry(0.28, 0.28, 0.5).translate(0, 1.2, 0)]), L(0x3b4048)]], mailboxes,
      (it) => this.city.addSolid(it.x - 0.2, it.z - 0.2, it.x + 0.2, it.z + 0.2, 'lamp', 1.4));
    // a white picket fence panel, 2.4 m
    const pk = [new THREE.BoxGeometry(0.06, 0.08, 2.4).translate(0, 0.35, 0), new THREE.BoxGeometry(0.06, 0.08, 2.4).translate(0, 0.75, 0)];
    for (let k = 0; k < 7; k++) pk.push(new THREE.BoxGeometry(0.05, 1.0, 0.12).translate(0.04, 0.5, -1.05 + k * 0.35));
    set([[mergeAll(pk), L(0xf4f4ef)]], pickets, (it) => this.city.addSolidRotated(it.x, it.z, 0.15, 1.2, it.rot, 'barrier', 1));
    // a low hedge, 2.4 m
    set([[new THREE.BoxGeometry(0.9, 1.1, 2.4).translate(0, 0.55, 0), new THREE.MeshLambertMaterial({ color: 0x3f7f3a, flatShading: true })]], hedges,
      (it) => this.city.addSolidRotated(it.x, it.z, 0.45, 1.2, it.rot, 'barrier', 1.1));
    // street lamps: a pole with an arm reaching over the street
    const head = new THREE.MeshLambertMaterial({ color: 0xfff2cc, emissive: 0x222018 });
    addLamp(head, 0xffe7a8);
    set([
      [mergeAll([new THREE.CylinderGeometry(0.09, 0.12, 6, 6).translate(0, 3, 0), new THREE.BoxGeometry(0.1, 0.1, 1.6).translate(0, 5.9, -0.8)]), L(0x3b4048)],
      [new THREE.BoxGeometry(0.4, 0.15, 0.7).translate(0, 5.8, -1.5), head],
    ], lamps, (it) => this.city.addSolid(it.x - 0.2, it.z - 0.2, it.x + 0.2, it.z + 0.2, 'lamp', 6));
  }

  // ---------- chimneys: one instanced mesh, so each can be knocked off the roof ----------
  buildChimneys() {
    const geo = new THREE.BoxGeometry(1.1, 3.6, 1.1);
    this.brickMat = new THREE.MeshLambertMaterial({ color: 0x8a5a44, flatShading: true });
    const im = (this.chimneyMesh = new THREE.InstancedMesh(geo, this.brickMat, Math.max(1, this.chimneys.length)));
    im.count = this.chimneys.length;
    im.castShadow = true;
    this.resetChimneys();
    im.computeBoundingSphere();
    this.group.add(im);
  }

  // all the chimneys back up (a new run)
  resetChimneys() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (const c of this.chimneys) {
      const sm = c.smash;
      c.down = false;
      this.chimneyMesh.setMatrixAt(sm.k, m.compose(p.set(sm.x, sm.y, sm.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, sm.rot), one));
    }
    this.chimneyMesh.instanceMatrix.needsUpdate = true;
  }

  // chimney c (its solid) is knocked off: gone from the roof (main.js throws the bricks)
  smashChimney(c) {
    c.down = true;
    this.chimneyMesh.setMatrixAt(c.smash.k, new THREE.Matrix4().makeScale(0, 0, 0));
    this.chimneyMesh.instanceMatrix.needsUpdate = true;
  }

  // ---------- parked cars: drawn as instances of a few types, each one knockable (parked.js) ----------
  buildParked(list) {
    this.parked = new ParkedCars(list, this.group, (x, z) => this.ground(x, z) - LIFT + PAVE);
  }

  // ---------- nav points for the police: along every street, joined where streets meet ----------
  buildNav() {
    const nodes = [];
    const link = (a, b) => {
      if (!a.nb.includes(b)) a.nb.push(b);
      if (!b.nb.includes(a)) b.nb.push(a);
    };
    const ends = [];
    for (const s of this.streets) {
      const pts = s.closed ? [...s.pts, s.pts[0]] : s.pts;
      const mine = [];
      let d = 0, next = 0;
      for (let k = 0; k < pts.length; k++) {
        if (k) d += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z);
        if (d < next && k < pts.length - 1) continue;
        next = d + 12;
        mine.push({ x: pts[k].x, z: pts[k].z, nb: [] });
      }
      if (s.closed) mine.pop();
      // (nobody's sent over the gap where Mill Rd's bridge is out, nor started in it)
      for (let k = mine.length - 1; k >= 0; k--) if (this.river?.overGap(mine[k].x, mine[k].z)) mine.splice(k, 1);
      for (let k = 1; k < mine.length; k++) {
        const a = mine[k - 1], b = mine[k];
        if (this.river?.out && Math.abs(a.z - this.river.out.z) < 1 && (a.x - riverX(a.z)) * (b.x - riverX(b.z)) < 0) continue;
        link(a, b);
      }
      if (s.closed) link(mine[mine.length - 1], mine[0]);
      nodes.push(...mine.map((n) => Object.assign(n, { s })));
      if (!s.closed) ends.push(mine[0], mine[mine.length - 1]);
    }
    // each street's ends to the nearest point on another street
    for (const e of ends) {
      let best = null, bd = 18;
      for (const n of nodes) {
        if (n.s === e.s) continue;
        const d = Math.hypot(n.x - e.x, n.z - e.z);
        if (d < bd) [best, bd] = [n, d];
      }
      if (best) link(e, best);
    }
    return nodes;
  }

  // shown wherever you might see it: the west half of town, either street that runs out to it
  // (you can see down them through the gaps in the edge), and down by the harbor and Harbor Road
  // the merry-go-round turns, and takes a car (or bike) on it round with it
  spin(dt, body) {
    const m = this.merry;
    if (!m) return;
    const a = m.w * dt;
    m.mesh.rotation.y += a;
    const dx = body.pos.x - m.x, dz = body.pos.z - m.z;
    if (dx * dx + dz * dz > m.r * m.r || body.airborne || Math.abs(body.pos.y - m.top) > 0.2) return;
    // (as the mesh turns: three.js turns (x, z) by a about y like this)
    const c = Math.cos(a), sn = Math.sin(a);
    body.pos.x = m.x + dx * c + dz * sn;
    body.pos.z = m.z - dx * sn + dz * c;
    body.facing += a;
  }

  update(player) {
    // (and not from further off than you can see through the fog)
    const dx = Math.max(0, player.x + LIMIT), dz = Math.max(0, Math.abs(player.z) - WEST.z1);
    const seen = dx * dx + dz * dz < 540 * 540;
    this.group.visible = seen && (player.x < 0 || player.z < -LIMIT || this.entryZ.some((z) => Math.abs(player.z - z) < ROAD_W));
  }

  // the minimap: lawns, the park, the streets, the houses
  drawMap(ctx, tx, tz, k, car) {
    if (car.pos.x > -EDGE + 160) return; // (off the map)
    const rect = (x0, z0, x1, z1) => ctx.fillRect(tx(x1), tz(z1), (x1 - x0) * k, (z1 - z0) * k);
    ctx.fillStyle = '#86b86a';
    rect(WEST.x0, WEST.z0, -A, WEST.z1);
    rect(WEST.x0 - VERGE, WEST.z0 - VERGE, FOOT, WEST.z1 + VERGE);
    rect(YARD_FIELD.x0, YARD_FIELD.z0, YARD_FIELD.x1, YARD_FIELD.z1);
    const { PARK, SCHOOL, PLAZA } = this.places;
    ctx.fillStyle = '#b8976a';
    for (const z of [YARD.out, YARD.back]) rect(YARD.x0, z - 7.5, YARD.x1, z + 7.5);
    for (const x of [YARD.x0 - 22, YARD.x1]) rect(x, YARD.out - 7.5, x + 22, YARD.back + 7.5);
    ctx.fillStyle = '#5fa646';
    rect(PARK.x0, PARK.z0, PARK.x1, PARK.z1);
    ctx.fillStyle = '#b5553f';
    rect(SCHOOL.x0 + 37, SCHOOL.z0 + 7, SCHOOL.x1 - 5, SCHOOL.z1 - 98);
    ctx.fillStyle = '#4a86b8';
    ctx.beginPath();
    ctx.ellipse(tx(POND.x), tz(POND.z), POND.rx * k, POND.rz * k, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7d8089';
    rect(PLAZA.x0, PLAZA.z0 + 15, PLAZA.x1, PLAZA.z1);
    ctx.strokeStyle = '#5b5f68';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    this.river.drawMap(ctx, tx, tz, k);
    for (const l of this.mapLines) {
      ctx.lineWidth = 2 * l.hw * k;
      ctx.beginPath();
      l.pts.forEach((p, n) => (n ? ctx.lineTo(tx(p.x), tz(p.z)) : ctx.moveTo(tx(p.x), tz(p.z))));
      ctx.stroke();
      if (l.bulb) {
        ctx.fillStyle = '#5b5f68';
        ctx.beginPath();
        ctx.arc(tx(l.bulb.x), tz(l.bulb.z), BULB * k, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    this.river.drawGap(ctx, tx, tz, k);
    // the houses
    ctx.fillStyle = '#c9cbd1';
    for (const h of this.lots) {
      if (Math.abs(h.x - car.pos.x) > 170 || Math.abs(h.z - car.pos.z) > 170) continue;
      ctx.beginPath();
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const x = h.x + h.ax * u * h.hw + h.fx * v * h.hd, z = h.z + h.az * u * h.hw + h.fz * v * h.hd;
        ctx.lineTo(tx(x), tz(z));
      }
      ctx.fill();
    }
    ctx.fillStyle = '#a3a8b0';
    rect(PLAZA.x0 + 6, PLAZA.z0, PLAZA.x1 - 4, PLAZA.z0 + 15);
    ctx.font = '22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🏫', tx((SCHOOL.x0 + SCHOOL.x1) / 2 - 20), tz(SCHOOL.z1 - 36));
    ctx.fillText('🛒', tx((PLAZA.x0 + PLAZA.x1) / 2), tz(PLAZA.z0 + 8));
    ctx.fillText('🏁', tx((YARD.x0 + YARD.x1) / 2), tz((YARD.out + YARD.back) / 2));
    ctx.fillText('🦆', tx(POND.x), tz(POND.z));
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

// The metro. A double-track loop that comes up to the surface in each of the three neighbourhoods
// and runs underground between them:
//   town: straight across, east to west, through the middle of block row RAIL_ROW in its own fenced
//     corridor, with a level crossing on every north-south street and a station (Central) the block
//     west of the tunnel street. Its tunnel mouths are under the buildings at the edge of town.
//   Maple Grove: out of a mouth in the bank below the west edge of town, across the suburb (crossings
//     both sides of Maple Loop and on Elm St, a station by the park), then down a walled ramp into a
//     mouth by the west fence.
//   the harbor: out of the bay's west cliff, along the back of the quay behind the warehouses (a
//     crossing on the road down from the tunnel, a station), and into the east cliff.
// Underground the trains aren't drawn: they just take the time the distance would. Trains keep
// right, so there's a track (and a tunnel bore) for each direction.
//
// The tracks above ground are drivable: in off any crossing, along the line (mind the trains),
// up the ramps onto the platforms. Each bore's mouth is shut by a heavy steel door that lifts only
// for a train going through. Each crossing's lights flash and its bell rings a few seconds before a
// train gets there, then half-barriers come down across the lanes heading toward the tracks:
// traffic and the police wait at the line; you don't have to (weave round them, or snap one).
// Trains stop for nothing but stations, and being hit by one is the end of your car.
//
// Positions along the loop are s (metres, wrapping round at LOOP). Everything's built once; the
// trains are a few dozen small meshes, posed each frame.

import * as THREE from 'three';
import { worldDetail } from './look.js';
import { ChunkedBuilder, BLOCKS, LIMIT, EDGE_DEPTH, ROAD_W, CURB, BANK_RUN, streetAt, heightAt, RAIL_Z, RAIL_HW, RAIL_STATION, RAIL_ST_HW, railHW, TUNNEL_X, TUNNEL_HW } from './city.js';
import { addLamp } from './nightlights.js';
import { signMesh, HX, QUAY_Y, HARBOR_RAIL_Z } from './harbor.js';

const A = LIMIT + EDGE_DEPTH; // the back of the edge buildings
const TRACK = 2.25; // each track's centre off the middle of the corridor
const HG = 0.75; // half the gauge
const TOP = 0.1; // the rails stand this far over a street they cross...
const BED = 0.32; // ...and the ballast's top is this far under the rails
const RIDE = 0.16; // and you drive this far under them (on the sleepers)
const BED_CLEAR = 0.08; // out of town, the ballast stays at least this far over the ground beside it
const PLAIN = -0.4;
// the tunnel mouths
const BORE = 30; // how far into each mouth the track is drawn (it's dark in there)
const HEAD_D = 1.2; // the headwall's thickness...
const FACE = 0.12; // ...and how far it stands proud of the wall or cliff it's in
const DOOR_IN = 0.8; // the doors drop this far inside the headwall's face
const OPEN_H = 5.8; // each bore's height over the rails
const BORE_HW = 2.0; // half a bore's width
const VOID_HW = TRACK + BORE_HW + 0.15; // the dark inside, either side of the middle
const PORTAL_HW = 7.5; // the headwall's half width
const SLOT = 6.6; // the headwall above each bore, where the door goes when it's up
const BLOCK_IN = DOOR_IN + 2.6; // a stop this far in, behind the door, for anything that sneaks in
const DOOR_T = 1.3; // seconds for a door to go up or down
const DOOR_LEAD = 2.2; // a door starts up this long before a train gets to it (it's high enough
// for one a little over halfway up)
const DOOR_AFTER = 2; // ...and starts down once the train's tail is this far past the mouth
// Maple Grove: its mouths, the ramp down to the west one, and the rails' height across it
const MG_E = -395, MG_W = -1030, MG_RAMP = -940;
const SUB_Y = -0.35 + TOP;
const DEEP = 6.4; // (so the tunnel's roof stays under the plain past the west mouth)
// the three stretches above ground, in order round the loop (each from the mouth its trains come
// out of, xa, to the one they go into, xb, heading dx), and the tunnel on from each to the next
const SECTIONS = [
  { name: 'town', z: RAIL_Z, xa: LIMIT, xb: -LIMIT, dx: -1, link: 64, limit: 13 },
  { name: 'suburb', z: RAIL_Z, xa: MG_E, xb: MG_W, dx: -1, link: 900, limit: 15 },
  { name: 'harbor', z: HARBOR_RAIL_Z, xa: -HX, xb: HX, dx: 1, link: 700, limit: 12 },
];
let total = 0;
for (const q of SECTIONS) {
  q.s0 = total; // (BORE inside the mouth its trains come out of)
  q.sa = total + BORE; // the mouth
  q.sb = q.sa + Math.abs(q.xb - q.xa); // the other mouth
  q.s1 = q.sb + BORE;
  total = q.s1 + q.link;
}
export const LOOP = total;
SECTIONS.forEach((q, k) => (q.next = SECTIONS[(k + 1) % SECTIONS.length]));
const LINK_SPEED = 24; // underground
// the stations: which stretch, and their platforms' extent along x
const STATIONS = [
  { name: 'CENTRAL', sec: 0, x0: streetAt(RAIL_STATION) + ROAD_W / 2 + 3, x1: streetAt(RAIL_STATION + 1) - ROAD_W / 2 - 3 },
  { name: 'MAPLE GROVE', sec: 1, x0: -614, x1: -554 },
  { name: 'HARBOR', sec: 2, x0: 46, x1: 104 },
].map((st) => ({ ...st, sec: SECTIONS[st.sec], mid: (st.x0 + st.x1) / 2 }));
const DWELL = 8; // seconds at each station
// the trains
const TRAINS_EACH_WAY = 3;
const ACC = 0.8, BRAKE = 1.1; // m/s²
const GAP = 0.7; // between cars
const CAR_W = 2.95, CAR_L = 16;
const WARN = 9; // a crossing's lights start this many seconds before a train gets to it...
const DOWN = 6.5; // ...and its barriers start down at this
const ARM_DOWN = 3.5, ARM_UP = 3; // seconds for the barriers to come down and go up
const SEEN = 560; // trains further than this are hidden (lost in the haze anyway)

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const C = (hex) => new THREE.Color(hex);
const wrap = (s) => ((s % LOOP) + LOOP) % LOOP;
const xOf = (q, s) => q.xa + q.dx * (s - q.sa);
const sOf = (q, x) => q.sa + (x - q.xa) * q.dx;
const secAt = (s) => SECTIONS.find((q) => s >= q.s0 && s < q.s1) || null;
// between a stretch's two mouths (above ground)
const between = (q, x) => (x - q.xa) * q.dx >= 0 && (x - q.xb) * q.dx <= 0;

// the centre line at s, into out: { x, z, fx, fz (heading toward increasing s), sec (the stretch,
// or null underground) }
export function railAt(s, out = {}) {
  s = wrap(s);
  for (const q of SECTIONS) {
    if (s >= q.s0 && s < q.s1) {
      out.x = xOf(q, s);
      out.z = q.z;
      out.fx = q.dx;
      out.fz = 0;
      out.sec = q;
      return out;
    }
    if (s >= q.s1 && s < q.s1 + q.link) {
      const n = q.next, t = (s - q.s1) / q.link;
      const ax = xOf(q, q.s1), bx = xOf(n, n.s0), l = Math.hypot(bx - ax, n.z - q.z) || 1;
      out.x = lerp(ax, bx, t);
      out.z = lerp(q.z, n.z, t);
      out.fx = (bx - ax) / l;
      out.fz = (n.z - q.z) / l;
      out.sec = null;
      out.link = q;
      out.t = t;
      return out;
    }
  }
  return out;
}

// the rails' top in stretch q at x, o metres right of the middle (as you head toward increasing s)
function secY(q, x, o) {
  if (q.name === 'town') return heightAt(x, q.z + q.dx * o) + TOP;
  if (q.name === 'harbor') return QUAY_Y + TOP;
  const t = clamp((MG_RAMP - x) / (MG_RAMP - MG_W), 0, 1);
  return SUB_Y - DEEP * t * t * (3 - 2 * t);
}

// how far (x, z) is from the line above ground
export function railDist(x, z) {
  let d = Infinity;
  for (const q of SECTIONS) {
    const sx = clamp(x, Math.min(q.xa, q.xb), Math.max(q.xa, q.xb));
    d = Math.min(d, Math.hypot(x - sx, z - q.z));
  }
  return d;
}

// ---------- the cars, as merged boxes (front at +z, the rails' top at y = 0) ----------
class Parts {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
  }
  add(geo, color) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position').array, n = g.getAttribute('normal').array, c = C(color);
    for (let i = 0; i < p.length; i++) {
      this.pos.push(p[i]);
      this.nor.push(n[i]);
    }
    for (let i = 0; i < p.length / 3; i++) this.col.push(c.r, c.g, c.b);
  }
  box(x0, y0, z0, x1, y1, z1, color) {
    this.add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color);
  }
  geometry() {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

const LIVERY = [0x2f6fbf, 0xc8352e, 0x2e8b57, 0xe8862a, 0x7a3e9d, 0x1f9aa6];
const SILVER = 0xd9dde2, DARK = 0x2b2d31, DOORC = 0xa9aeb5;
// a car's meshes ({ main, glass, lights }), cached: 'cab' has a driver's cab at its front, 'mid' doesn't
const carCache = new Map();
function carGeos(kind, livery) {
  const key = `${kind}:${livery}`;
  if (carCache.has(key)) return carCache.get(key);
  const h = CAR_L / 2, w = CAR_W / 2, col = LIVERY[livery];
  const M = new Parts(), G = new Parts(), Li = new Parts();
  for (const zb of [-h + 2.4, h - 2.4]) M.box(-1.15, 0.12, zb - 1.3, 1.15, 0.9, zb + 1.3, DARK); // bogies
  M.box(-w + 0.08, 0.75, -h + 0.6, w - 0.08, 1.1, h - 0.6, DARK); // skirts
  M.box(-w, 1.05, -h + 0.15, w, 3.75, h - 0.15, SILVER);
  M.box(-w + 0.15, 3.75, -h + 0.4, w - 0.15, 4.05, h - 0.4, 0xa9adb3); // roof
  M.box(-w - 0.02, 1.45, -h + 0.15, w + 0.02, 1.75, h - 0.15, col); // the livery stripe
  M.box(-w - 0.02, 3.5, -h + 0.15, w + 0.02, 3.62, h - 0.15, col);
  for (const sx of [-1, 1]) {
    G.box(sx * w - 0.02, 2.2, -h + 0.9, sx * w + 0.02, 3.15, h - 0.9, 0); // a band of windows
    for (const zd of [-h / 2, h / 2]) M.box(sx * (w + 0.03) - 0.02, 1.12, zd - 0.7, sx * (w + 0.03) + 0.02, 3.45, zd + 0.7, DOORC); // doors
  }
  if (kind === 'cab') {
    M.box(-w, 1.05, h - 0.2, w, 3.75, h + 0.05, col); // a painted front
    G.box(-w + 0.25, 2.35, h + 0.04, w - 0.25, 3.35, h + 0.08, 0); // the windscreen
    for (const sx of [-0.95, 0.95]) Li.box(sx - 0.18, 1.48, h + 0.05, sx + 0.18, 1.7, h + 0.09, 0); // headlights
  } else {
    for (const zc of [-h + 0.1, h - 0.1]) M.box(-0.6, 1.1, zc - 0.12, 0.6, 3.4, zc + 0.12, DARK); // the gangways
  }
  const out = { main: M.geometry(), glass: G.geometry(), lights: Li.geometry() };
  carCache.set(key, out);
  return out;
}
const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const glassMat = new THREE.MeshLambertMaterial({ color: 0x2a3850, emissive: 0x000000 });
addLamp(glassMat, 0xffd98a);
const headMat = new THREE.MeshLambertMaterial({ color: 0xfff2c8, emissive: 0x555040 });
addLamp(headMat, 0xfff6d8);
const LAMP_ON = new THREE.MeshLambertMaterial({ color: 0xff3a22, emissive: 0xff2010 });
const LAMP_OFF = new THREE.MeshLambertMaterial({ color: 0x4a1d18 });
const GREEN_ON = new THREE.MeshLambertMaterial({ color: 0x3aff6a, emissive: 0x10c040 });
const AMBER_ON = new THREE.MeshLambertMaterial({ color: 0xffb020, emissive: 0xff8c00 });
const AMBER_OFF = new THREE.MeshLambertMaterial({ color: 0x5a3e14 });
const LAMP_GEO = new THREE.BoxGeometry(0.32, 0.32, 0.22);

function carGroup(kind, livery) {
  const g = carGeos(kind, livery), grp = new THREE.Group();
  const main = new THREE.Mesh(g.main, bodyMat);
  main.castShadow = true;
  grp.add(main);
  if (g.glass) grp.add(new THREE.Mesh(g.glass, glassMat));
  if (g.lights) grp.add(new THREE.Mesh(g.lights, headMat));
  return grp;
}

// ---------- the metro ----------
export class Rail {
  constructor(scene, { city, suburb, countryside }) {
    this.city = city;
    this.cs = countryside;
    this.group = new THREE.Group();
    scene.add(this.group);

    // ---------- the level crossings ----------
    const crossings = [];
    const town = SECTIONS[0], sub = SECTIONS[1], har = SECTIONS[2];
    for (let i = 0; i <= BLOCKS; i++) crossings.push({ sec: town, x: streetAt(i), hw: ROAD_W / 2, walk: 3, y: heightAt(streetAt(i), RAIL_Z), town: true });
    for (const st of suburb.streets) {
      const P = st.closed ? [...st.pts, st.pts[0]] : st.pts;
      for (let k = 0; k < P.length - 1; k++) {
        const a = P[k], b = P[k + 1];
        if (a.z < RAIL_Z === b.z < RAIL_Z) continue;
        const x = a.x + ((b.x - a.x) * (RAIL_Z - a.z)) / (b.z - a.z);
        if (!between(sub, x) || crossings.some((c) => c.sec === sub && Math.abs(c.x - x) < 4)) continue;
        crossings.push({ sec: sub, x, hw: st.hw, walk: st.walks ? 2 : 0.6, y: suburb.ground(x, RAIL_Z), town: false });
      }
    }
    crossings.push({ sec: har, x: TUNNEL_X, hw: ROAD_W / 2, walk: TUNNEL_HW - ROAD_W / 2, y: QUAY_Y, town: false });
    for (const c of crossings) {
      c.zc = c.sec.z;
      c.sc = sOf(c.sec, c.x);
      c.half = c.hw + c.walk;
      c.rhw = RAIL_HW;
      c.eta = Infinity;
      c.occ = false;
      c.beaten = false;
      c.warn = false;
      c.arm = 1; // 1 up, 0 down
      c.on = false;
      c.gates = [];
      c.lamps = [];
    }
    crossings.sort((a, b) => a.sc - b.sc);
    this.crossings = crossings;

    this.buildTrack();
    this.buildPortals();
    this.buildCrossings();
    this.buildStations();
    this.buildFences();
    // the stretches above ground are drivable: the corridor's ground is the track's, ahead of
    // whatever else is there (the suburb's lawns, the quay)
    for (const q of SECTIONS) {
      const x0 = Math.min(q.xa, q.xb), x1 = Math.max(q.xa, q.xb), w = RAIL_ST_HW;
      const own = crossings.filter((c) => c.sec === q);
      city.addArea({
        x0, x1, z0: q.z - w, z1: q.z + w,
        contains: (x, z) => Math.abs(z - q.z) < this.hwAt(q, x) && !own.some((c) => Math.abs(x - c.x) < c.hw),
        height: (x, z) => {
          const y = secY(q, x, clamp((z - q.z) * q.dx, -TRACK, TRACK)) - RIDE;
          // (out of town the bed's raised clear of the ground round it: drive on that, not sunk in it)
          const floor = q.name === 'harbor' ? QUAY_Y + BED_CLEAR : q.name === 'suburb' && y > PLAIN ? PLAIN + BED_CLEAR : -Infinity;
          return Math.max(y, floor);
        },
      }, true);
    }

    // ---------- the trains: three each way, spread round the loop ----------
    this.trains = [];
    this.pool = [];
    for (const dir of [1, -1]) {
      for (let k = 0; k < TRAINS_EACH_WAY; k++) {
        const livery = (k * 2 + (dir > 0 ? 0 : 1)) % LIVERY.length;
        const kinds = ['cab', 'mid', 'cab'];
        let off = 0;
        const cars = kinds.map((kind, n) => {
          const group = carGroup(kind, livery);
          this.group.add(group);
          const rec = {
            train: true, type: 'train', owner: this, group, spec: { W: CAR_W, L: CAR_L }, path: true,
            x: 0, z: 0, y: 0, yaw: 0, vx: 0, vz: 0, speed: 0, box: { x: 0, z: 0, hw: CAR_W / 2, hl: CAR_L / 2, rot: 0 },
          };
          this.pool.push(rec);
          const car = { L: CAR_L, off: off + CAR_L / 2, group, rec, rev: n === kinds.length - 1 };
          off += CAR_L + GAP;
          return car;
        });
        this.trains.push({ dir, cars, len: off - GAP, s: 0, speed: 0, dwell: 0, served: null, lastHorn: -99, wasUnder: true, k, livery });
      }
    }
    this.clock = 0;
    this.bellClock = 0;
    this.events = [];
    this.prev = null;
    this.reset();
  }

  // the corridor's half width (fence to fence) in stretch q at x: wider at the stations
  hwAt(q, x) {
    if (q.name === 'town') return railHW(x);
    return STATIONS.some((st) => st.sec === q && x > Math.min(st.x0, st.x1) - 3 && x < Math.max(st.x0, st.x1) + 3) ? RAIL_ST_HW : RAIL_HW;
  }

  // the rails' top at s, o metres to the right of the middle (heading toward increasing s)
  trackY(s, o) {
    const P = railAt(s, this._ty || (this._ty = {}));
    if (P.sec) return secY(P.sec, P.x, o);
    const q = P.link, n = q.next;
    return lerp(secY(q, xOf(q, q.s1), 0), secY(n, xOf(n, n.s0), 0), P.t);
  }

  trackPoint(s, o, out) {
    railAt(s, out);
    const x = out.x, z = out.z;
    out.x = x - out.fz * o;
    out.z = z + out.fx * o;
    out.y = this.trackY(s, o);
    return out;
  }

  // the lie of the land beside the line
  terrain(q, x, z) {
    if (q.name === 'harbor') return QUAY_Y;
    if (Math.abs(x) <= A && Math.abs(z) <= A) return heightAt(x, z) + CURB;
    return this.cs.bankAt(x, z) ?? PLAIN;
  }

  // ---------- the track: ballast, cuttings, sleepers and rails ----------
  buildTrack() {
    const B = new ChunkedBuilder();
    const BALLAST = C(0x8a8378), GRAVEL = C(0x6f6a62), WALL = C(0xb9b6ad), GRASS = C(0x6ca652), QUAYC = C(0x63676d), STEEL = C(0x6b665e), RUBBER = C(0x2f3135);
    const UP = [0, 1, 0];
    const sleepers = [];
    this.sects = [];
    for (const q of SECTIONS) {
      const own = this.crossings.filter((c) => c.sec === q);
      const sects = [];
      for (let s = q.s0; s <= q.s1 + 1e-6; s += 2) {
        const x = xOf(q, s);
        const c = own.find((cc) => Math.abs(x - cc.x) < cc.half);
        const road = c && Math.abs(x - c.x) < c.hw + 0.2 ? c : null;
        sects.push({ s, x, z: q.z, rz: q.dx, hw: this.hwAt(q, x), town: q.name === 'town', road, surface: between(q, x), g: this.terrain(q, x, q.z), q });
      }
      this.sects.push(...sects);
      const y = (sc, o) => secY(q, sc.x, o);
      // the ballast's top, never under the ground beside it (nor, out of town, under the plain's
      // fields, which carry on under the bank, except on the way down into a tunnel)
      const bedY = (sc, o) => {
        let b = y(sc, o) - BED;
        // (a few centimetres clear: the streets, pavements and paths round it are only a couple
        // apart, and anything closer flickers against them)
        if (!sc.town && sc.surface && b < sc.g + BED_CLEAR && y(sc, o) > sc.g) b = sc.g + BED_CLEAR;
        if (q.name === 'suburb' && y(sc, o) > PLAIN + 0.1) b = Math.max(b, PLAIN + BED_CLEAR);
        return b;
      };
      const at = (sc, o, h) => [sc.x, h, sc.z + sc.rz * o];
      for (let k = 0; k < sects.length - 1; k++) {
        const a = sects[k], b = sects[k + 1];
        if (!(a.road && b.road)) {
          const W = Math.max(a.hw, b.hw);
          const cols = [[-W, -TRACK - 1.8, GRAVEL], [-TRACK - 1.8, TRACK + 1.8, BALLAST], [TRACK + 1.8, W, GRAVEL]];
          for (const [o0, o1, col] of cols) {
            const oa0 = Math.max(o0, -a.hw), oa1 = Math.min(o1, a.hw), ob0 = Math.max(o0, -b.hw), ob1 = Math.min(o1, b.hw);
            B.face(at(a, oa0, bedY(a, oa0)), at(a, oa1, bedY(a, oa1)), at(b, ob1, bedY(b, ob1)), at(b, ob0, bedY(b, ob0)), UP, col);
          }
          // out of town, above ground: a retaining wall up to the ground in a cutting, a bank down to
          // it where it's up on one
          if (!a.town && a.surface && b.surface) {
            for (const sg of [-1, 1]) {
              const side = (sc) => {
                const o = sg * sc.hw, yb = bedY(sc, o), ez = sc.z + sc.rz * o;
                const g = this.terrain(q, sc.x, ez);
                if (g > yb + 0.05) return { wall: true, i: at(sc, o, yb), o: at(sc, o, g + 0.3), out: o, g };
                const w = 1.6 * (yb - g) + 0.6;
                return { wall: false, i: at(sc, o, yb), o: at(sc, o + sg * w, g - 0.15), out: o + sg * w, g };
              };
              const sa = side(a), sb = side(b);
              (a.side = a.side || {})[sg] = sa;
              (b.side = b.side || {})[sg] = sb;
              if (a.road || b.road) continue;
              B.face(sa.i, sa.o, sb.o, sb.i, sa.wall ? [0, 0, -a.rz * sg] : UP, sa.wall || sb.wall ? WALL : q.name === 'harbor' ? QUAYC : GRASS);
              if (sa.wall && sb.wall) {
                const o2 = sg * (a.hw + 0.5);
                B.face(sa.o, at(a, o2, sa.o[1]), at(b, o2, sb.o[1]), sb.o, UP, WALL);
              }
            }
          }
        }
        // where the tracks cross a street: rubber panels between and just outside the rails
        if (a.road && b.road) {
          for (const t of [-TRACK, TRACK]) {
            const o0 = t - 1.25, o1 = t + 1.25;
            B.face(at(a, o0, y(a, t) - 0.02), at(a, o1, y(a, t) - 0.02), at(b, o1, y(b, t) - 0.02), at(b, o0, y(b, t) - 0.02), UP, RUBBER);
          }
        }
        // the rails
        for (const t of [-TRACK, TRACK]) {
          for (const r of [t - HG, t + HG]) {
            const ya = y(a, t), yb = y(b, t);
            B.face(at(a, r - 0.04, ya), at(a, r + 0.04, ya), at(b, r + 0.04, yb), at(b, r - 0.04, yb), UP, STEEL);
            for (const sd of [-0.04, 0.04]) B.face(at(a, r + sd, ya - 0.15), at(a, r + sd, ya), at(b, r + sd, yb), at(b, r + sd, yb - 0.15), [0, 0, a.rz * Math.sign(sd)], STEEL);
          }
        }
      }
      // sleepers, every 1.25 m on each track (not across the streets)
      for (let s = q.s0 + 0.6; s < q.s1; s += 1.25) {
        const x = xOf(q, s);
        if (own.some((c) => Math.abs(x - c.x) < c.hw + 0.3)) continue;
        for (const t of [-TRACK, TRACK]) sleepers.push({ x, y: secY(q, x, t) - 0.21, z: q.z + q.dx * t });
      }
    }
    // the bank over the tunnel between the edge of town and Maple Grove's east mouth (the
    // countryside leaves a gap in it for the line)
    {
      // (the bank's own surface runs straight between points a fifth of the way down it, so this
      // does too, from the same points, a few centimetres under it, and a little wider than the gap:
      // tucked under the bank's edges, so no crack shows the field below)
      const RUN = BANK_RUN, xs = [];
      for (let k = 0; k <= 5; k++) xs.push(-A - RUN * k * 0.2);
      const bank = (xx, zz) => {
        const k = Math.min(4, Math.floor((-A - xx) / (RUN * 0.2))), x0 = xs[k], x1 = xs[k + 1], t = (xx - x0) / (x1 - x0);
        return lerp(this.cs.bankAt(x0, zz) ?? PLAIN, this.cs.bankAt(x1, zz) ?? PLAIN, t) - 0.03;
      };
      const xe = MG_E + HEAD_D, pts = [...xs.filter((x) => x > xe), xe];
      const z0 = RAIL_Z - RAIL_HW - 0.6, z1 = RAIL_Z + RAIL_HW + 0.6;
      for (let k = 0; k < pts.length - 1; k++) {
        const x = pts[k], xb = pts[k + 1];
        B.face([x, bank(x, z0), z0], [xb, bank(xb, z0), z0], [xb, bank(xb, z1), z1], [x, bank(x, z1), z1], UP, GRASS);
      }
    }
    B.meshes(this.group, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.45), { shadow: false, receive: true });
    // (one instanced mesh per 200 m of line, so the stretches out of view are culled)
    const geo = new THREE.BoxGeometry(0.26, 0.14, 2.6), mat = new THREE.MeshLambertMaterial({ color: 0x6b5a48 });
    const m = new THREE.Matrix4();
    const per = Math.round(200 / 1.25) * 2;
    for (let k0 = 0; k0 < sleepers.length; k0 += per) {
      const part = sleepers.slice(k0, k0 + per);
      const im = new THREE.InstancedMesh(geo, mat, part.length);
      part.forEach((sl, k) => im.setMatrixAt(k, m.makeTranslation(sl.x, sl.y, sl.z)));
      im.receiveShadow = true;
      im.computeBoundingSphere();
      this.group.add(im);
    }
  }

  // ---------- the tunnel mouths: a concrete headwall with two bores, each with a lifting door ----------
  buildPortals() {
    const S = new ChunkedBuilder(), D = new ChunkedBuilder();
    const CONC = C(0xb9b6ad), DARKC = C(0x1e2024), YEL = C(0xf0c21e), BLK = C(0x26282c);
    this.portals = [];
    for (const q of SECTIONS) {
      for (const end of ['a', 'b']) {
        const xp = end === 'a' ? q.xa : q.xb;
        const out = end === 'a' ? q.dx : -q.dx; // from the tunnel toward the open air, along x
        const sp = sOf(q, xp), yr = secY(q, xp, 0), bed = yr - BED;
        const inX = (d) => xp - out * d; // d metres into the tunnel
        const zc = q.z;
        const top = q.name === 'town' ? yr + OPEN_H : yr + OPEN_H + SLOT; // (in town the building over it is the lintel)
        const box = (x0, y0, z0, x1, y1, z1, color, B = S) => B.box(Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1), { color });
        // the headwall: jambs either side, a pier between the bores, a lintel over them
        for (const [o0, o1] of [[-PORTAL_HW, -VOID_HW], [-0.25, 0.25], [VOID_HW, PORTAL_HW]]) {
          box(xp + out * FACE, bed - 0.6, zc + o0, inX(HEAD_D), top, zc + o1, CONC);
          this.city.addSolid(Math.min(xp, inX(HEAD_D)), zc + o0, Math.max(xp, inX(HEAD_D)), zc + o1, 'building', top - bed);
        }
        if (q.name !== 'town') box(xp + out * FACE, yr + OPEN_H, zc - PORTAL_HW, inX(HEAD_D), top, zc + PORTAL_HW, CONC);
        // hazard stripes round each bore
        for (const sg of [-1, 1]) {
          const b0 = sg * 0.25, b1 = sg * VOID_HW;
          const zA = zc + Math.min(b0, b1), zB = zc + Math.max(b0, b1);
          for (const zj of [zA, zB]) {
            for (let y = bed; y < yr + OPEN_H - 1e-6; y += 0.6) box(xp + out * (FACE + 0.02), y, zj - 0.18, xp + out * (FACE + 0.07), Math.min(y + 0.6, yr + OPEN_H), zj + 0.18, Math.round((y - bed) / 0.6) % 2 ? YEL : BLK);
          }
          for (let z = zA; z < zB - 1e-6; z += 0.6) box(xp + out * (FACE + 0.02), yr + OPEN_H - 0.36, z, xp + out * (FACE + 0.07), yr + OPEN_H, Math.min(z + 0.6, zB), Math.round((z - zA) / 0.6) % 2 ? YEL : BLK);
        }
        // the dark inside: walls, a ceiling, the far end
        const deep = inX(BORE);
        for (const sg of [-1, 1]) box(inX(HEAD_D), bed - 0.5, zc + sg * VOID_HW, deep, yr + OPEN_H, zc + sg * (VOID_HW + 0.2), DARKC, D);
        box(inX(HEAD_D), yr + OPEN_H, zc - VOID_HW, deep, yr + OPEN_H + 0.3, zc + VOID_HW, DARKC, D);
        box(deep, bed - 0.5, zc - VOID_HW, inX(BORE + 0.3), yr + OPEN_H, zc + VOID_HW, DARKC, D);
        // (in town the gap in the edge buildings is closed off at the back, under the building over it)
        if (q.name === 'town') {
          // (each a few centimetres inside the faces of the buildings round the gap, so they never
          // share a plane with one and flicker)
          const IN = 0.05;
          box(inX(A - LIMIT - 0.4), bed - 6, zc - RAIL_HW + IN, inX(A - LIMIT - IN), yr + OPEN_H + 0.2, zc + RAIL_HW - IN, C(0x9aa0a8));
          // and along both sides, all the way back (the buildings either side aren't all that deep)
          for (const sg of [-1, 1]) box(inX(HEAD_D), bed - 6, zc + sg * (RAIL_HW - IN), inX(A - LIMIT - IN), yr + OPEN_H + 0.2, zc + sg * (RAIL_HW - 0.35), C(0x9aa0a8));
        }
        // a stop behind the doors, for anything that gets in while one's up
        this.city.addSolid(Math.min(inX(BLOCK_IN), inX(BLOCK_IN + 0.6)), zc - VOID_HW, Math.max(inX(BLOCK_IN), inX(BLOCK_IN + 0.6)), zc + VOID_HW, 'building', 40);
        // the doors, one per bore, and a signal over each; a beacon on top
        const bores = [];
        for (const sg of [-1, 1]) {
          const zm = zc + q.dx * sg * TRACK, z0 = zm - BORE_HW, z1 = zm + BORE_HW;
          const door = new THREE.Mesh(doorGeo(), bodyMat);
          door.position.set(inX(DOOR_IN), bed, zm);
          door.rotation.y = Math.PI / 2;
          door.castShadow = true;
          this.group.add(door);
          const solid = this.city.addSolid(Math.min(inX(DOOR_IN - 0.3), inX(DOOR_IN + 0.3)), z0, Math.max(inX(DOOR_IN - 0.3), inX(DOOR_IN + 0.3)), z1, 'wall', 10);
          solid.y0 = bed - 2;
          solid.y1 = yr + OPEN_H;
          const lamp = new THREE.Mesh(LAMP_GEO, LAMP_ON);
          lamp.position.set(xp + out * (FACE + 0.12), q.name === 'town' ? yr + OPEN_H - 0.75 : yr + OPEN_H + 0.6, zm);
          lamp.rotation.y = Math.PI / 2;
          this.group.add(lamp);
          // (a train heading toward increasing s keeps right: it's on the bore to the right of the middle)
          bores.push({ dir: sg > 0 ? 1 : -1, z0, z1, door, solid, lamp, u: 0, base: bed, top: yr + OPEN_H });
        }
        const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), AMBER_OFF);
        beacon.position.set(xp + out * (FACE + 0.25), q.name === 'town' ? yr + OPEN_H - 0.75 : top + 0.25, zc);
        this.group.add(beacon);
        this.portals.push({ q, xp, out, sp, zc, yr, bores, beacon, inX });
      }
    }
    S.meshes(this.group, new THREE.MeshLambertMaterial({ vertexColors: true }), { shadow: true, receive: true });
    D.meshes(this.group, new THREE.MeshLambertMaterial({ vertexColors: true }), { shadow: false, receive: false });
  }

  // ---------- the level crossings: half-barriers, lights and a bell ----------
  buildCrossings() {
    const S = new ChunkedBuilder();
    const GREY = C(0x9aa0a8), WHITE = C(0xf2f2ee), BLACK = C(0x26282c), PAINT = C(0xf4f4f0);
    const UP = [0, 1, 0];
    for (const c of this.crossings) {
      for (const sg of [-1, 1]) {
        // sg -1: the south side, for traffic heading north (on the west half of the road);
        // +1 the north side, for traffic heading south (the east half)
        const zg = c.zc + sg * (c.rhw + 1.3);
        const px = c.x + sg * (c.hw + 0.9);
        // (on the pavement, or where it's cut away for the corridor, its bed)
        const gy = c.town ? heightAt(px, zg) + (Math.abs(zg - c.zc) < railHW(px) ? -0.22 : CURB) : c.y + 0.03;
        S.box(px - 0.1, gy, zg - 0.1, px + 0.1, gy + 3.9, zg + 0.1, { color: GREY });
        S.box(px - 0.3, gy, zg - 0.25, px + 0.3, gy + 1.1, zg + 0.25, { color: C(0x5a5f66) });
        S.box(px - 0.6, gy + 2.62, zg - 0.05, px + 0.6, gy + 2.72, zg + 0.05, { color: BLACK });
        for (const sx of [-1, 1]) {
          const cx = px, cy = gy + 3.55, L = 0.68, w = 0.12;
          for (const fz of [-0.06, 0.06]) {
            const d = [Math.cos(Math.PI / 4) * L, Math.sin(Math.PI / 4) * L * sx];
            const n = [-Math.sin(Math.PI / 4) * w * sx, Math.cos(Math.PI / 4) * w];
            S.face([cx - d[0] - n[0], cy - d[1] - n[1], zg + fz], [cx + d[0] - n[0], cy + d[1] - n[1], zg + fz], [cx + d[0] + n[0], cy + d[1] + n[1], zg + fz], [cx - d[0] + n[0], cy - d[1] + n[1], zg + fz], [0, 0, Math.sign(fz)], WHITE);
          }
        }
        const post = this.city.addSolid(px - 0.3, zg - 0.25, px + 0.3, zg + 0.25, 'lamp', 4);
        post.y0 = gy - 1;
        post.y1 = gy + 4;
        const pair = [];
        for (const sx of [-1, 1]) {
          const lamp = new THREE.Mesh(LAMP_GEO, LAMP_OFF);
          lamp.position.set(px + sx * 0.45, gy + 2.67, zg);
          this.group.add(lamp);
          pair.push(lamp);
        }
        c.lamps.push(pair);
        // the barrier: pivoting on the post, reaching to the middle of the road
        const len = c.hw + 0.9 - 0.25;
        const yaw = new THREE.Group();
        yaw.position.set(px, gy + 1.0, zg);
        yaw.rotation.y = sg < 0 ? 0 : Math.PI;
        const lift = new THREE.Group();
        yaw.add(lift);
        const arm = new THREE.Mesh(armGeo(len), bodyMat);
        arm.castShadow = true;
        lift.add(arm);
        lift.add(new THREE.Mesh(WEIGHT_GEO, bodyMat));
        this.group.add(yaw);
        c.gates.push({ sg, x: px, z: zg, y: gy, len, lift, arm, broken: false });
        // the stop line across the lanes coming toward the tracks
        const zl = c.zc + sg * (c.rhw + 2.8);
        const xa = Math.min(c.x, c.x + sg * c.hw), xb = Math.max(c.x, c.x + sg * c.hw);
        const ry = (x) => (c.town ? heightAt(x, zl) : c.y) + 0.025;
        S.face([xa, ry(xa), zl - 0.25], [xb, ry(xb), zl - 0.25], [xb, ry(xb), zl + 0.25], [xa, ry(xa), zl + 0.25], UP, PAINT);
      }
      // the road's edge where it meets the track bed (which sits a little lower), so there's no
      // crack to see under the road through
      for (const ex of [-1, 1]) {
        const x = c.x + ex * c.hw, w = c.town ? railHW(x + ex) : this.hwAt(c.sec, x + ex);
        const ry = (z) => (c.town ? heightAt(c.x, z) : c.y);
        for (let z = c.zc - w; z < c.zc + w - 1e-6; z += 2) {
          const z1 = Math.min(c.zc + w, z + 2);
          S.face([x, ry(z) - 0.7, z], [x, ry(z1) - 0.7, z1], [x, ry(z1), z1], [x, ry(z), z], [ex, 0, 0], C(0x4a4d52));
        }
      }
    }
    S.meshes(this.group, new THREE.MeshLambertMaterial({ vertexColors: true }), { shadow: false, receive: true });
  }

  // ---------- stations: platforms either side (with ramps up at the ends), canopies, names ----------
  buildStations() {
    const S = new ChunkedBuilder();
    const CONC = C(0xc9c6bd), EDGE_C = C(0xf0c21e), POST = C(0x5a5f66), ROOF = C(0x3f4a55), SIDE = C(0xa9a69d);
    const UP = [0, 1, 0];
    const RAMP = 5, HIGH = 0.95;
    for (const st of STATIONS) {
      const q = st.sec, x0 = Math.min(st.x0, st.x1) + 1, x1 = Math.max(st.x0, st.x1) - 1;
      for (const sg of [-1, 1]) {
        // sg: which side (world z = q.z + sg * o)
        const oIn = TRACK + 1.62, oOut = RAIL_ST_HW - 0.15;
        const rail = (x) => secY(q, x, sg * q.dx * TRACK);
        // the platform's top: level with the doors, ramping down to the track bed at both ends
        const top = (x) => rail(x) - BED + Math.min(1, (x - x0) / RAMP, (x1 - x) / RAMP) * (HIGH + BED);
        const P = (x, o, h) => [x, h, q.z + sg * o];
        const xs = [x0];
        for (let x = x0 + RAMP; x < x1 - RAMP; x += 3) xs.push(x);
        xs.push(x1 - RAMP, x1);
        for (let k = 0; k < xs.length - 1; k++) {
          const x = xs[k], xb = xs[k + 1];
          if (xb - x < 1e-6) continue;
          S.face(P(x, oIn, top(x)), P(xb, oIn, top(xb)), P(xb, oOut, top(xb)), P(x, oOut, top(x)), UP, CONC);
          S.face(P(x, oIn, top(x) + 0.005), P(xb, oIn, top(xb) + 0.005), P(xb, oIn + 0.45, top(xb) + 0.005), P(x, oIn + 0.45, top(x) + 0.005), UP, EDGE_C);
          for (const o of [oIn, oOut]) S.face(P(x, o, rail(x) - BED - 0.2), P(xb, o, rail(xb) - BED - 0.2), P(xb, o, top(xb)), P(x, o, top(x)), [0, 0, o === oIn ? -sg : sg], SIDE);
          // you can drive up it: a deck for each piece
          this.city.addDeck({ cx: x, cz: q.z + (sg * (oIn + oOut)) / 2, ux: 1, uz: 0, vx: 0, vz: 1, u0: 0, u1: xb - x, v0: -(oOut - oIn) / 2, v1: (oOut - oIn) / 2, h0: top(x), h1: top(xb), thick: 1 });
        }
        // and solid sides along the level part
        for (const o of [oIn, oOut]) {
          const zz = q.z + sg * o;
          const sld = this.city.addSolid(x0 + RAMP + 1.5, zz - 0.2, x1 - RAMP - 1.5, zz + 0.2, 'wall', 2);
          sld.y0 = rail(st.mid) - 3;
          sld.y1 = rail(st.mid) + HIGH - 0.5;
        }
        // the canopy: posts down the platform and a roof over it
        const oc = (oIn + oOut) / 2 + 0.6;
        for (let x = x0 + RAMP + 4; x < x1 - RAMP - 2; x += 9) {
          const t = top(x), z = q.z + sg * oc;
          S.box(x - 0.13, t, z - 0.13, x + 0.13, t + 3.6, z + 0.13, { color: POST });
          const ps = this.city.addSolid(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 'lamp', 4);
          ps.y0 = t - 1;
          ps.y1 = t + 3.6;
        }
        for (let x = x0 + RAMP; x < x1 - RAMP - 1e-6; x += 3) {
          const xb = Math.min(x1 - RAMP, x + 3);
          const ya = top(x) + 3.6, yb = top(xb) + 3.6, za = q.z + sg * (oIn + 0.4), zb = q.z + sg * (oOut + 0.1);
          S.face([x, ya + 0.35, za], [xb, yb + 0.35, za], [xb, yb + 0.15, zb], [x, ya + 0.15, zb], UP, ROOF);
          S.face([x, ya, za], [xb, yb, za], [xb, yb + 0.35, za], [x, ya + 0.35, za], [0, 0, -sg], POST);
        }
        // the name, hung under the canopy facing the tracks (and the back of it facing the platform)
        for (const xs2 of [x0 + RAMP + 8, x1 - RAMP - 8]) {
          for (const back of [false, true]) {
            const sign = signMesh(st.name);
            sign.scale.setScalar(0.42);
            sign.position.set(xs2, top(xs2) + 3.1, q.z + sg * (oIn + (back ? 1.02 : 1.0)));
            sign.rotation.y = (sg < 0) !== back ? 0 : Math.PI;
            this.group.add(sign);
          }
        }
      }
    }
    S.meshes(this.group, new THREE.MeshLambertMaterial({ vertexColors: true }), { shadow: true, receive: true });
  }

  // ---------- fences along the corridor, open at the crossings ----------
  buildFences() {
    const segs = [];
    const run = (pts) => {
      for (let k = 0; k < pts.length - 1; k++) {
        const [xa, za, ya, ba = ya] = pts[k], [xb, zb, yb, bb = yb] = pts[k + 1];
        const l = Math.hypot(xb - xa, zb - za), n = Math.max(1, Math.ceil(l / 4));
        for (let j = 0; j < n; j++) {
          const t = (j + 0.5) / n;
          segs.push({ x: lerp(xa, xb, t), z: lerp(za, zb, t), y: lerp(ya, yb, t), bed: lerp(ba, bb, t), rot: Math.atan2(xb - xa, zb - za), len: l / n });
        }
      }
    };
    // in town: kerb to kerb along every block (and out to the mouths at both ends)
    const town = SECTIONS[0];
    const stops = [-LIMIT, ...this.crossings.filter((c) => c.sec === town).flatMap((c) => [c.x - c.half - 0.3, c.x + c.half + 0.3]), LIMIT].sort((a, b) => a - b);
    for (let k = 0; k < stops.length - 1; k += 2) {
      const xa = stops[k], xb = stops[k + 1];
      if (xb - xa < 1) continue;
      for (const sg of [-1, 1]) {
        const pts = [];
        for (let x = xa; x <= xb + 1e-6; x += Math.max(1, (xb - xa) / Math.ceil((xb - xa) / 8))) {
          const z = RAIL_Z + sg * railHW(clamp(x, xa + 0.5, xb - 0.5));
          pts.push([x, z, heightAt(x, z) + CURB]);
        }
        run(pts);
      }
    }
    // Maple Grove and the harbor: along the top of the cutting (or the foot of the bank), every 4 m
    for (const q of SECTIONS.slice(1)) {
      const own = this.crossings.filter((c) => c.sec === q);
      for (const sg of [-1, 1]) {
        let pts = [];
        for (const sc of this.sects) {
          if (sc.q !== q || !sc.surface || Math.round(sc.s / 2) % 2) continue;
          if (own.some((c) => Math.abs(sc.x - c.x) < c.half + 0.3)) {
            if (pts.length > 1) run(pts);
            pts = [];
            continue;
          }
          const sd = sc.side?.[sg * q.dx]; // (o's sign for this side of the line)
          const o = sd ? Math.abs(sd.out) : sc.hw;
          const z = q.z + sg * (o + 0.3);
          // (and the track's height there: down in a deep cutting, the fence's solid reaches all
          // the way down to it, so you can't drive out under it)
          pts.push([sc.x, z, sd ? sd.g : this.terrain(q, sc.x, z), secY(q, sc.x, 0)]);
        }
        if (pts.length > 1) run(pts);
      }
    }
    // (a post and three rails, 4 m long before it's scaled to its piece)
    const parts = [
      new THREE.BoxGeometry(0.12, 1.6, 0.12).translate(0, 0.8, 2),
      ...[0.3, 0.9, 1.5].map((y) => new THREE.BoxGeometry(0.06, 0.07, 4).translate(0, y, 0)),
    ];
    const im = new THREE.InstancedMesh(mergeGeos(parts), new THREE.MeshLambertMaterial({ color: 0x2f3a33 }), Math.max(1, segs.length));
    const m = new THREE.Matrix4(), qq = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0);
    segs.forEach((s, k) => {
      im.setMatrixAt(k, m.compose(p.set(s.x, s.y - 0.05, s.z), qq.setFromAxisAngle(UPV, s.rot), sc.set(1, 1, s.len / 4)));
      const sld = this.city.addSolidRotated(s.x, s.z, 0.2, s.len / 2 + 0.1, s.rot, 'wall', 1.7);
      sld.y0 = Math.min(s.y, s.bed) - 3;
      sld.y1 = s.y + 1.7;
    });
    im.count = segs.length;
    im.computeBoundingSphere();
    this.group.add(im);
  }

  // ---------- the timetable ----------
  reset() {
    // each direction's trains spread evenly round the loop
    for (const t of this.trains) {
      t.s = wrap((t.k / TRAINS_EACH_WAY) * LOOP + (t.dir > 0 ? 0 : LOOP / (2 * TRAINS_EACH_WAY)) + 40);
      t.speed = this.limitAt(t.s);
      t.dwell = 0;
      t.served = null;
      t.wasUnder = !secAt(t.s);
      this.pose(t);
    }
    for (const c of this.crossings) {
      c.arm = 1;
      c.on = false;
      for (const g of c.gates) this.mend(g);
    }
    for (const p of this.portals) for (const b of p.bores) b.u = this.doorNeeded(p, b) ? 1 : 0;
    this.update(0);
  }

  // does a train need bore b of mouth p open: one on its way through, or nearly there?
  doorNeeded(p, b) {
    for (const t of this.trains) {
      if (t.dir !== b.dir) continue;
      const a = this.ahead(t, p.sp);
      if (LOOP - a < t.len + DOOR_AFTER || a < 6 || a / Math.max(t.speed, 3) < DOOR_LEAD) return true;
    }
    return false;
  }

  limitAt(s) {
    return secAt(wrap(s))?.limit ?? LINK_SPEED;
  }

  // how far ahead (in t's direction) s is from t's front, round the loop
  ahead(t, s) {
    return wrap((s - t.s) * t.dir);
  }

  // the next station stop ahead of t: { st, d } (d: metres to where its front stops), or null
  nextStop(t) {
    if (t.served) {
      const d = this.ahead(t, sOf(t.served.sec, t.served.mid) + t.dir * (t.len / 2));
      if (d < LOOP - 60 && d > 5) t.served = null;
    }
    let best = null;
    for (const st of STATIONS) {
      if (st === t.served) continue;
      const d = this.ahead(t, sOf(st.sec, st.mid) + t.dir * (t.len / 2));
      if (!best || d < best.d) best = { st, d };
    }
    return best;
  }

  // roughly how long until t's front has come dist further on
  eta(t, dist) {
    if (t.dwell > 0) return t.dwell + Math.sqrt((2 * dist) / ACC);
    const ns = this.nextStop(t);
    if (ns && ns.d < dist) return (2 * ns.d) / Math.max(t.speed, 1) + DWELL + Math.sqrt((2 * (dist - ns.d)) / ACC);
    return dist / Math.max(t.speed, 3);
  }

  drive(t, dt) {
    let want = LINK_SPEED;
    // easing down ahead of a slower stretch
    for (let d = 0; d <= 300; d += 10) {
      const lim = this.limitAt(t.s + t.dir * d);
      want = Math.min(want, Math.sqrt(lim * lim + 2 * BRAKE * d));
    }
    // keeping well back from the train ahead
    for (const o of this.trains) {
      if (o === t || o.dir !== t.dir) continue;
      const gap = this.ahead(t, o.s - o.dir * o.len);
      if (gap < LOOP / 2) want = Math.min(want, Math.sqrt(2 * BRAKE * Math.max(0, gap - 40)));
    }
    // calling at the stations
    const ns = this.nextStop(t);
    if (ns && ns.d < 400) {
      want = Math.min(want, Math.sqrt(2 * BRAKE * 0.8 * ns.d) + 0.15);
      if (ns.d < 0.6 && t.dwell <= 0) {
        t.speed = 0;
        t.dwell = DWELL;
        t.served = ns.st;
      }
    }
    if (t.dwell > 0) {
      t.dwell -= dt;
      want = 0;
    }
    t.speed += clamp(want - t.speed, -BRAKE * 1.3 * dt, ACC * dt);
    t.speed = Math.max(0, t.speed);
    t.s = wrap(t.s + t.dir * t.speed * dt);
  }

  // the cars along the track behind the front, tilted to the grade; hidden underground
  pose(t, view = null) {
    const P1 = this._p1 || (this._p1 = {}), P2 = this._p2 || (this._p2 = {});
    const o = t.dir * TRACK;
    for (const c of t.cars) {
      const sc = wrap(t.s - t.dir * c.off);
      this.trackPoint(sc + t.dir * c.L * 0.36, o, P1);
      this.trackPoint(sc - t.dir * c.L * 0.36, o, P2);
      const x = (P1.x + P2.x) / 2, z = (P1.z + P2.z) / 2, y = (P1.y + P2.y) / 2;
      const yaw = Math.atan2(P1.x - P2.x, P1.z - P2.z), pitch = Math.atan2(P1.y - P2.y, Math.hypot(P1.x - P2.x, P1.z - P2.z));
      c.group.position.set(x, y, z);
      if (c.rev) c.group.rotation.set(pitch, yaw + Math.PI, 0, 'YXZ');
      else c.group.rotation.set(-pitch, yaw, 0, 'YXZ');
      const q = secAt(sc);
      c.group.visible = !!q && sc - q.s0 > 4 && q.s1 - sc > 4 && (!view || Math.hypot(x - view.x, z - view.z) < SEEN);
      const r = c.rec;
      r.x = r.box.x = x;
      r.z = r.box.z = z;
      r.y = y;
      r.yaw = r.box.rot = yaw;
      r.speed = t.speed;
      r.vx = Math.sin(yaw) * t.speed;
      r.vz = Math.cos(yaw) * t.speed;
    }
  }

  // ---------- each frame ----------
  // player: the player's Car (driving.js); cops: police cars, which can snap barriers too and hold
  // a door up. Returns events: { kind: 'gate', player } a barrier snapped, { kind: 'beat' } you
  // crossed right in front of a train
  update(dt, { player = null, cops = [], sfx = null } = {}) {
    this.clock += dt;
    const ev = this.events;
    ev.length = 0;
    const view = player?.pos ?? null;
    for (const t of this.trains) {
      if (dt > 0) this.drive(t, dt);
      this.pose(t, view);
    }
    const movers = [];
    if (player) movers.push({ p: player.pos, player: true });
    for (const cp of cops) if (cp.active) movers.push({ p: cp.body.pos, player: false });

    // ---------- the crossings: lights, barriers ----------
    const flash = (this.clock * 1.5) % 1 < 0.5;
    for (const c of this.crossings) {
      let eta = Infinity, occ = false;
      for (const t of this.trains) {
        const a = this.ahead(t, c.sc);
        if (a < c.half + 1.5 || LOOP - a < t.len + c.half + 1.5) {
          occ = true;
          break;
        }
        if (a < 700) eta = Math.min(eta, this.eta(t, a - c.half - 1.5));
      }
      c.occ = occ;
      if (!occ && eta > 6) c.beaten = false; // (that train's been through: the next can be beaten)
      c.eta = occ ? 0 : eta;
      const warn = occ || eta < WARN, down = occ || eta < DOWN;
      c.arm = clamp(c.arm + (down ? -dt / ARM_DOWN : dt / ARM_UP), 0, 1);
      c.warn = warn;
      c.on = warn || c.arm < 0.999;
      for (const [a, b] of c.lamps) {
        a.material = c.on && flash ? LAMP_ON : LAMP_OFF;
        b.material = c.on && !flash ? LAMP_ON : LAMP_OFF;
      }
      for (const g of c.gates) {
        const e = c.arm * c.arm * (3 - 2 * c.arm);
        g.lift.rotation.z = g.broken ? -0.05 : e * 1.42;
        if (!c.on && g.broken) this.mend(g);
      }
      // snapping a barrier that's down
      if (c.arm < 0.55) {
        for (const g of c.gates) {
          if (g.broken) continue;
          const lo = Math.min(g.x, g.x - g.sg * g.len), hi = Math.max(g.x, g.x - g.sg * g.len);
          for (const m of movers) {
            if (Math.abs(m.p.z - g.z) < 1.4 && m.p.x > lo - 0.5 && m.p.x < hi + 0.5 && Math.abs(m.p.y - g.y) < 3) {
              g.broken = true;
              g.arm.scale.x = 0.2;
              ev.push({ kind: 'gate', x: m.p.x, z: m.p.z, player: m.player });
              break;
            }
          }
        }
      }
    }

    // ---------- the tunnel doors: up for a train going through, down the rest of the time ----------
    for (const p of this.portals) {
      let moving = false, started = false;
      for (const b of p.bores) {
        const need = this.doorNeeded(p, b);
        // (it won't come down on anything standing in the doorway)
        const into = (m) => (m.p.x - p.xp) * -p.out;
        const inWay = movers.some((m) => into(m) > -1 && into(m) < BLOCK_IN + 0.5 && m.p.z > b.z0 - 1 && m.p.z < b.z1 + 1 && Math.abs(m.p.y - b.base) < 4);
        const was = b.u;
        if (need || (inWay && b.u > 0)) b.u = Math.min(1, b.u + dt / DOOR_T);
        else b.u = Math.max(0, b.u - dt / DOOR_T);
        if (b.u !== was) {
          moving = true;
          if (was === 0 || was === 1) started = true;
        }
        const e = b.u * b.u * (3 - 2 * b.u);
        b.door.position.y = b.base + e * (OPEN_H + 0.5);
        b.solid.y1 = b.u < 0.6 ? b.top : -1e9;
        b.lamp.material = b.u >= 1 ? GREEN_ON : LAMP_ON;
      }
      p.beacon.material = moving && (this.clock * 3) % 1 < 0.5 ? AMBER_ON : AMBER_OFF;
      if (started && sfx && view) {
        const d = Math.hypot(view.x - p.xp, view.z - p.zc);
        if (d < 160) sfx.portal(1 - d / 160);
      }
    }

    // ---------- you, darting across in front of a train ----------
    if (player) {
      const p = player.pos;
      if (this.prev) {
        for (const c of this.crossings) {
          if (Math.abs(p.x - c.x) > c.hw + 1 || Math.abs(p.y - c.y) > 4 || Math.abs(p.z - c.zc) > 20) continue;
          // (once per train: going back and forth over it again before that train has been through
          // doesn't count again)
          if (Math.sign(this.prev.z - c.zc) !== Math.sign(p.z - c.zc) && !c.occ && c.eta < 3 && !c.beaten && player.speed > 3) {
            c.beaten = true;
            ev.push({ kind: 'beat', x: p.x, z: p.z });
          }
        }
      }
      this.prev = { x: p.x, z: p.z };
    }

    // ---------- the sounds: the nearest bell, horns, the rumble of the nearest train ----------
    if (sfx && view) {
      let near = null, nd = 170;
      for (const c of this.crossings) {
        if (!c.on) continue;
        const d = Math.hypot(view.x - c.x, view.z - c.zc);
        if (d < nd) [near, nd] = [c, d];
      }
      this.bellClock -= dt;
      if (near && this.bellClock <= 0) {
        sfx.bell(1 - nd / 170);
        this.bellClock = 0.5;
      }
      let rd = Infinity, rs = 0;
      for (const t of this.trains) {
        for (const c of t.cars) {
          if (!c.group.visible) continue;
          const d = Math.hypot(view.x - c.rec.x, view.z - c.rec.z) - c.L / 2;
          if (d < rd) [rd, rs] = [d, t.speed];
        }
        // a horn as it comes up out of a tunnel, and coming up to a crossing (not every one in
        // town: once each time through)
        const q = secAt(t.s), under = !q;
        if (t.wasUnder && !under) {
          const mx = t.dir > 0 ? q.xa : q.xb, hd = Math.hypot(view.x - mx, view.z - q.z);
          if (hd < 320 && this.clock - t.lastHorn > 6) {
            sfx.trainHorn(1 - hd / 320);
            t.lastHorn = this.clock;
          }
        }
        t.wasUnder = under;
        if (this.clock - t.lastHorn > 14 && t.speed > 4) {
          const next = this.crossings.find((c) => this.ahead(t, c.sc) - c.half < 70 && this.ahead(t, c.sc) > c.half);
          if (next) {
            const hd = Math.hypot(view.x - next.x, view.z - next.zc);
            if (hd < 380) {
              sfx.trainHorn(1 - hd / 380);
              t.lastHorn = this.clock;
            }
          }
        }
      }
      sfx.trainUpdate(rd, rs, dt);
    }
    return ev;
  }

  mend(g) {
    g.broken = false;
    g.arm.scale.x = 1;
  }

  // ---------- for the traffic and the police ----------
  // Something at (x, z) (height y, or null to skip that check) heading (fx, fz) at speed, toward a
  // crossing: how far it is to the stop line it has to wait at (Infinity: carry on). With the lights
  // on it stops if it comfortably can (or the barriers are already down); with them off it still
  // waits at the line, rather than stop on the tracks, if there's no room (room: the clear road
  // ahead of it, len its length) to get right across.
  hold(x, z, y, fx, fz, speed = 0, decel = 4, room = Infinity, len = 4.5) {
    if (Math.abs(fz) < 0.4) return Infinity;
    const c = this.crossingNear(x, z);
    if (!c) return Infinity;
    if (y != null && Math.abs(y - c.y) > 3) return Infinity;
    const toward = (c.zc - z) * Math.sign(fz);
    if (toward < 0) return Infinity;
    const line = c.rhw + 2.8; // the stop line, from the middle
    const stop = toward / Math.abs(fz) - line;
    if (stop < -0.6 || stop > 80) return Infinity; // over the line already (so keep going), or a way off
    if (c.warn) {
      if (c.arm < 0.75 || stop > (speed * speed) / (2 * decel) - 1) return Math.max(0, stop);
      return Infinity; // too close to stop when they came on: go
    }
    if (room < stop + 2 * line + len + 1) return Math.max(0, stop);
    return Infinity;
  }

  crossingNear(x, z) {
    for (const c of this.crossings) if (Math.abs(x - c.x) < c.hw + 1.5 && Math.abs(z - c.zc) < 90) return c;
    return null;
  }

  // on the line's corridor (to keep traffic from turning up right on it)
  onLine(x, z) {
    return SECTIONS.some((q) => Math.abs(z - q.z) < RAIL_ST_HW + 3 && between(q, x));
  }

  // you or a cop rammed a car: trains don't notice
  shove() {}

  // ---------- for the stunts ----------
  // in the air at (x, z, y) over the line: 'train' if right over a train, 'line' over the tracks, or null
  overLine(x, z, y) {
    for (const t of this.trains) {
      for (const c of t.cars) {
        const r = c.rec;
        if (c.group.visible && Math.abs(x - r.x) < c.L / 2 + 0.5 && Math.abs(z - r.z) < CAR_W / 2 + 0.5 && y > r.y + 4.2) return 'train';
      }
    }
    for (const q of SECTIONS) if (between(q, x) && Math.abs(z - q.z) < RAIL_HW + 0.5 && y > secY(q, x, 0) + 1.5) return 'line';
    return null;
  }

  // on one of the station platforms
  onPlatform(x, z) {
    return STATIONS.some((st) => x > Math.min(st.x0, st.x1) && x < Math.max(st.x0, st.x1) && Math.abs(z - st.sec.z) > TRACK + 1.5 && Math.abs(z - st.sec.z) < RAIL_ST_HW);
  }

  // ---------- the minimap ----------
  drawMap(ctx, tx, tz, k) {
    for (const q of SECTIONS) {
      const xa = tx(q.xa), xb = tx(q.xb), y = tz(q.z);
      ctx.lineCap = 'butt';
      ctx.strokeStyle = '#5b544a';
      ctx.lineWidth = Math.max(5, 2 * RAIL_HW * k);
      ctx.beginPath();
      ctx.moveTo(xa, y);
      ctx.lineTo(xb, y);
      ctx.stroke();
      ctx.strokeStyle = '#b3aa9c';
      ctx.lineWidth = Math.max(1.2, 0.6 * k);
      for (const o of [-TRACK, TRACK]) {
        ctx.beginPath();
        ctx.moveTo(xa, tz(q.z + o));
        ctx.lineTo(xb, tz(q.z + o));
        ctx.stroke();
      }
    }
    // the tunnel mouths
    ctx.fillStyle = '#26282c';
    for (const p of this.portals) {
      const x0 = tx(p.xp), x1 = tx(p.inX(4));
      ctx.fillRect(Math.min(x0, x1), tz(p.zc + PORTAL_HW), Math.abs(x1 - x0), 2 * PORTAL_HW * k);
    }
    // the platforms
    ctx.fillStyle = '#d8d4cb';
    for (const st of STATIONS) {
      for (const sg of [-1, 1]) {
        const z0 = st.sec.z + sg * (TRACK + 1.6), z1 = st.sec.z + sg * RAIL_ST_HW;
        ctx.fillRect(tx(Math.max(st.x0, st.x1)), tz(Math.max(z0, z1)), Math.abs(st.x1 - st.x0) * k, Math.abs(z1 - z0) * k);
      }
    }
    // the trains (above ground)
    for (const t of this.trains) {
      ctx.fillStyle = '#' + LIVERY[t.livery].toString(16).padStart(6, '0');
      for (const c of t.cars) {
        if (!c.group.visible) continue;
        const r = c.rec;
        ctx.save();
        ctx.translate(tx(r.x), tz(r.z));
        ctx.rotate(Math.atan2(-Math.cos(r.yaw), -Math.sin(r.yaw)));
        ctx.fillRect((-c.L / 2) * k, -1.5 * k, c.L * k, 3 * k);
        ctx.restore();
      }
    }
    // the crossings' lights, when they're on
    if ((this.clock * 1.5) % 1 < 0.5) {
      ctx.fillStyle = '#ff3a22';
      for (const c of this.crossings) {
        if (!c.on) continue;
        for (const g of c.gates) {
          ctx.beginPath();
          ctx.arc(tx(g.x), tz(g.z), Math.max(3, 1.2 * k), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
}

const WEIGHT_GEO = (() => {
  const p = new Parts();
  p.box(-0.9, -0.22, -0.16, -0.25, 0.22, 0.16, 0x3b4048);
  return p.geometry();
})();
// a barrier arm along +x from its pivot: red and white stripes
const armCache = new Map();
function armGeo(len) {
  const key = len.toFixed(2);
  if (armCache.has(key)) return armCache.get(key);
  const p = new Parts();
  const n = Math.max(2, Math.round(len / 0.9));
  for (let k = 0; k < n; k++) {
    const x0 = (len * k) / n, x1 = (len * (k + 1)) / n, w = 0.085 - (0.03 * k) / n;
    p.box(x0, -w, -w, x1, w, w, k % 2 ? 0xf2f2ee : 0xd2302a);
  }
  const g = p.geometry();
  armCache.set(key, g);
  return g;
}
// a bore's door: a slab of ribbed steel, hazard-striped along the bottom, rising from its foot
// (built along x, the bore's width, and turned to face along the line)
let doorCache = null;
function doorGeo() {
  if (doorCache) return doorCache;
  const p = new Parts(), w = BORE_HW - 0.05, h = OPEN_H + BED + 0.1;
  // (the slab and its ribs stop a little short of the striped bands' ends and edges, so no two faces
  // share a plane and flicker, seen from below when it's up)
  p.box(-w + 0.03, 0.03, -0.18, w - 0.03, h - 0.03, 0.18, 0x6f767e);
  for (let y = 0.9; y < h - 0.3; y += 0.75) p.box(-w + 0.015, y, -0.24, w - 0.015, y + 0.12, 0.24, 0x5a6068); // ribs
  for (let x = -w; x < w - 1e-6; x += 0.5) p.box(x, 0, -0.25, Math.min(w, x + 0.5), 0.6, 0.25, Math.round((x + w) / 0.5) % 2 ? 0xf0c21e : 0x26282c);
  p.box(-w, h - 0.35, -0.25, w, h, 0.25, 0xf0c21e);
  doorCache = p.geometry();
  return doorCache;
}

// several geometries as one (position and normal only)
function mergeGeos(geos) {
  const parts = geos.map((g) => g.toNonIndexed());
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const n = parts.reduce((a, g) => a + g.getAttribute(name).array.length, 0);
    const arr = new Float32Array(n);
    let o = 0;
    for (const g of parts) {
      arr.set(g.getAttribute(name).array, o);
      o += g.getAttribute(name).array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  return out;
}

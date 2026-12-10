// Stunt pieces: kickers, landing ramps, table tops and spines, built from sloping decks the car
// physics already drives on (city.addDeck: drive up one and you leave its far edge with the slope's
// lift), with solid sides so nothing drives through one at ground level. And where they go:
//   - town: an east-west alley that comes out right across the street from a park gets a kicker
//     at its mouth (city.js keeps a lane through the park clear to land in): a street gap jump
//   - Maple Grove: a kicker on the lawn south of the metro's west ramp, launching north over its
//     cutting onto a landing ramp the far side
//   - the field north of Maple Grove: the stunt yard, a dirt course
//   - the harbor: the water jump, out onto a car ferry
// Scoring happens in main.js (airtime, and over the metro: rail.js says when you're over it).

import * as THREE from 'three';
import { ChunkedBuilder, RAIL_Z, WEST, VERGE } from './city.js';
import { worldDetail } from './look.js';
import { signMesh, QUAY_Y, WATER_Y, JUMP_GAP } from './harbor.js';
import { addWings } from './wings.js';
import { addLamp } from './nightlights.js';
import { ParkedCars } from './parked.js';
import { mulberry32 } from './rng.js';

const WOOD = 0xc8a36a, WOOD_SIDE = 0x9c7a48, STEEL = 0x8a9098, STEEL_SIDE = 0x6b7078, YEL = 0xf0c21e, BLK = 0x26282c;
const UNDER = 0.6; // pieces are solid this high from the ground (you drive over the top of that)
const SIDE_FROM = 0.5; // and walled along their sides wherever they're higher than this (you can step up onto lower)

// the stunt yard's two lanes, along x (out: the one heading west, back: the one heading east)
export const YARD = { x0: -880, x1: -640, out: 383, back: 409 };

export class Stunts {
  constructor(scene, { city, harbor }) {
    this.city = city;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.B = new ChunkedBuilder();

    // ---------- town: the alley jumps ----------
    for (const j of city.jumps) {
      // a kicker in the alley's mouth, its lip a metre short of the kerb
      this.piece(j.x - j.dx * 12, j.z, j.dx, 0, 5, [[0, 0], [7, 0.9], [11, 2.0]], { lip: true, style: 'wood', wings: 0 }); // (no room for wings: the alley's walls)
    }

    // ---------- Maple Grove: over the metro's cutting ----------
    {
      const x = -1000;
      this.piece(x, RAIL_Z - 33, 0, 1, 5.5, [[0, 0], [7, 1.2], [11, 2.8]], { lip: true, style: 'wood' });
      // and something to land on, the other side of the fence
      this.piece(x, RAIL_Z + 8.6, 0, 1, 9, [[0, 2.5], [16, 0]], { back: true, style: 'wood' });
    }

    this.buildYard();
    this.buildWaterJump(harbor);
    this.B.meshes(this.group, new THREE.MeshLambertMaterial({ vertexColors: true }), { shadow: true, receive: true });
  }

  // ---------- the stunt yard: a dirt course in the field north of Maple Grove ----------
  // two lanes side by side, out west and back east, so nothing launches at the fence along the
  // field's north edge; and a tall net in front of that, for anything that goes off the side of one
  buildYard() {
    const city = this.city, B = this.B, C = (h) => new THREE.Color(h), F = YARD;
    const G = new ChunkedBuilder(), y = city.groundAt(F.x0, F.out);
    // the dirt: a loop, round both lanes
    const dirt = C(0xa58458), hw = 7.5;
    for (const z of [F.out, F.back]) for (let x = F.x0; x < F.x1 - 1e-6; x += 10) G.flat(x, z - hw, x + 10, z + hw, y + 0.02, dirt);
    for (const x of [F.x0 - 15, F.x1]) for (let z = F.out - hw; z < F.back + hw - 1e-6; z += 6.5) G.flat(x, z, x + 15, z + 6.5, y + 0.02, dirt);
    G.meshes(this.group, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0.5), { shadow: false, receive: true });
    // out, heading west: a kicker, a gap, a landing, then a table top
    this.piece(-690, F.out, -1, 0, 6, [[0, 0], [6, 1.0], [10, 2.3]], { lip: true, style: 'steel', wings: 4 });
    this.piece(-717, F.out, -1, 0, 9, [[0, 2.2], [13, 0]], { back: true, style: 'steel', wings: 4 });
    this.piece(-775, F.out, -1, 0, 7, [[0, 0], [8, 2.4], [18, 2.4], [26, 0]], { style: 'wood', wings: 4 });
    // back, heading east: a kicker, a landing, then a spine
    this.piece(-830, F.back, 1, 0, 6, [[0, 0], [6, 1.0], [10, 2.3]], { lip: true, style: 'steel', wings: 4 });
    this.piece(-803, F.back, 1, 0, 9, [[0, 2.2], [13, 0]], { back: true, style: 'steel', wings: 4 });
    this.piece(-745, F.back, 1, 0, 7, [[0, 0], [7, 1.7], [14, 0]], { style: 'wood', wings: 4 });
    // a sign at the way in, from Maple Grove's side
    const post = C(0x3b4048), sx = F.x1 + 7.5, sz = F.out - hw - 2;
    const sign = signMesh('🏁  STUNT YARD');
    sign.position.set(sx, y + 4.6, sz);
    sign.rotation.y = Math.PI; // (facing south)
    this.group.add(sign);
    for (const x of [sx - 3.4, sx + 3.4]) B.box(x - 0.12, y, sz + 0.05, x + 0.12, y + 5.3, sz + 0.3, { color: post });
    // a few container stacks between the lanes and round the ends
    const CONT = [0xc0392b, 0x2f6fbf, 0x2e8b57, 0xe0a33a], mid = (F.out + F.back) / 2;
    [[-760, mid, 1], [-700, mid, 2], [-820, mid, 1], [F.x0 - 24, mid, 2]].forEach(([x, z, n], k) => {
      for (let h = 0; h < n; h++) B.box(x - 6.1, y + h * 2.6, z - 1.22, x + 6.1, y + (h + 1) * 2.6 - 0.04, z + 1.22, { color: C(CONT[(k + h) % CONT.length]) });
      // solid only to its top, which you can land on (fly over a stack and you clear it)
      const top = y + n * 2.6 - 0.04;
      const s = city.addSolid(x - 6.1, z - 1.22, x + 6.1, z + 1.22, 'building', n * 2.6);
      s.y0 = y - 2;
      s.y1 = top;
      city.addDeck({ cx: x, cz: z, ux: 1, uz: 0, vx: 0, vz: 1, u0: -6.1, u1: 6.1, v0: -1.22, v1: 1.22, h0: top, h1: top, thick: 1 });
    });
    // the net (it stops you however high you are)
    const nx0 = F.x0 - 90, nx1 = F.x1 + 90, nz = WEST.z1 + VERGE - 4, NH = 10;
    for (let x = nx0; x <= nx1 + 1e-6; x += 15) B.box(x - 0.15, y - 0.2, nz - 0.15, x + 0.15, y + NH, nz + 0.15, { color: post });
    for (const h of [0.3, NH / 2, NH - 0.1]) B.box(nx0, y + h, nz - 0.04, nx1, y + h + 0.08, nz + 0.04, { color: post });
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const ctx = c.getContext('2d');
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set((nx1 - nx0) / 0.8, NH / 0.8);
    const net = new THREE.Mesh(new THREE.PlaneGeometry(nx1 - nx0, NH), new THREE.MeshBasicMaterial({ map: tex, color: 0x2b2f36, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
    net.position.set((nx0 + nx1) / 2, y + NH / 2, nz);
    this.group.add(net);
    const ns = city.addSolid(nx0, nz - 0.4, nx1, nz + 0.4, 'wall', NH);
    ns.y0 = y - 2;
    ns.y1 = y + 200;
  }

  // ---------- the water jump: off the quay, over the water, onto a car ferry (and back) ----------
  buildWaterJump(harbor) {
    const q0 = harbor.qz0, g = () => QUAY_Y, B = this.B, C = (h) => new THREE.Color(h), city = this.city;
    const X = (JUMP_GAP[0] + JUMP_GAP[1]) / 2 - 3; // the jump's lane (the way back is a little east of it)
    const BX0 = -158, BX1 = -120, BZ1 = q0 - 20, BZ0 = q0 - 120, DECK = QUAY_Y - 0.6; // (its bow's at BZ1, toward the quay)
    const HOUSE = BZ0 + 18; // the front of the cabin, across its stern
    this.water = { x0: -198, x1: -119, z0: q0 - 140, z1: q0 }; // where you can be out over the water
    this.ferry = { x0: BX0, x1: BX1, z0: BZ0, z1: BZ1, y: DECK };
    harbor.map.ferry = [BX0, BZ0, BX1, BZ1];
    this.respawn = { x: X, z: q0 + 60, facing: Math.PI }; // back on the quay, facing the kicker
    // the kicker, its lip at the water's edge
    this.piece(X, q0 + 10.5, 0, -1, 6, [[0, 0], [6, 1.0], [10, 2.3]], { lip: true, style: 'steel', ground: g, wings: 4 });
    // out over the water the "ground" is the harbor's bottom (you splash long before that); the
    // ferry's deck is a deck, so you land on it from above, and its hull is solid below that
    const w = this.water;
    city.addArea({ x0: w.x0, x1: w.x1, z0: w.z0, z1: w.z1, height: () => WATER_Y - 6 });
    city.addDeck({ cx: BX0, cz: BZ0, ux: 1, uz: 0, vx: 0, vz: 1, u0: 0, u1: BX1 - BX0, v0: 0, v1: BZ1 - BZ0, h0: DECK, h1: DECK, thick: 2 });
    // something solid, from y0 to y1
    const solid = (x0, z0, x1, z1, y0, y1) => Object.assign(city.addSolid(x0, z0, x1, z1, 'wall', 4), { y0, y1 });
    solid(BX0, BZ0, BX1, BZ1, WATER_Y - 4, DECK - 0.25);

    // ---------- the hull and the car deck ----------
    const NAVY = C(0x1f3f73), WHITE = C(0xf2f2ee), RED = C(0xc0392b), DARK = C(0x26282c), STRIPE = C(0xf0c21e);
    B.box(BX0, WATER_Y - 1.5, BZ0, BX1, DECK - 0.05, BZ1, { color: NAVY });
    B.box(BX0 - 0.05, WATER_Y - 0.3, BZ0 - 0.05, BX1 + 0.05, WATER_Y + 0.4, BZ1 + 0.05, { color: RED, top: false });
    B.flat(BX0, BZ0, BX1, BZ1, DECK, C(0x59666b));
    for (const x of [BX0, BX1 - 0.3]) {
      // a bulwark down each side, with a red cap
      B.box(x, DECK - 0.4, BZ0, x + 0.3, DECK + 1.1, BZ1, { color: WHITE });
      B.box(x - 0.06, DECK + 1.1, BZ0, x + 0.36, DECK + 1.22, BZ1, { color: RED });
      solid(x, BZ0, x + 0.3, BZ1, DECK - 0.4, DECK + 1.2);
    }
    // a post at each corner of the open bow
    for (const x of [BX0, BX1 - 1.2]) {
      B.box(x, DECK, BZ1 - 2.4, x + 1.2, DECK + 4.6, BZ1, { color: WHITE });
      B.box(x - 0.1, DECK + 4.6, BZ1 - 2.5, x + 1.3, DECK + 5.1, BZ1 + 0.1, { color: RED });
      solid(x, BZ1 - 2.4, x + 1.2, BZ1, DECK - 0.4, DECK + 5.1);
    }
    // a hazard stripe along the bow
    for (let x = BX0 + 1.2, n = 0; x < BX1 - 1.2 - 1e-6; x += 0.8, n++) B.flat(x, BZ1 - 0.45, Math.min(x + 0.8, BX1 - 1.2), BZ1, DECK + 0.02, n % 2 ? DARK : STRIPE);

    // ---------- the cabin across the stern, the bridge on top of it, and the funnels ----------
    const H1 = DECK + 6.4, H2 = H1 + 3.4, mx = (BX0 + BX1) / 2;
    const W2 = new ChunkedBuilder(); // the windows (lit at night)
    B.box(BX0, DECK - 0.4, BZ0, BX1, H1, HOUSE, { color: WHITE });
    B.box(BX0 - 0.3, H1, BZ0 - 0.3, BX1 + 0.3, H1 + 0.3, HOUSE + 0.3, { color: RED });
    B.box(mx - 10, H1 + 0.3, BZ0 + 5, mx + 10, H2, HOUSE - 2, { color: WHITE });
    B.box(mx - 10.4, H2, BZ0 + 4.6, mx + 10.4, H2 + 0.3, HOUSE - 1.6, { color: NAVY });
    for (let x = BX0 + 3; x < BX1 - 4; x += 3.6) W2.box(x, DECK + 4.0, HOUSE, x + 2.4, DECK + 5.4, HOUSE + 0.06);
    for (let x = mx - 9.2; x < mx + 8.5; x += 3.1) W2.box(x, H1 + 1.2, HOUSE - 2, x + 2.6, H1 + 2.7, HOUSE - 1.94);
    for (const x of [BX0, BX1]) for (let z = BZ0 + 2; z < HOUSE - 3; z += 3.6) W2.box(x - 0.06, DECK + 4.0, z, x + 0.06, DECK + 5.4, z + 2.4);
    // the (shut) doors to more car deck inside
    for (const x of [mx - 13, mx, mx + 13]) {
      B.box(x - 4, DECK, HOUSE, x + 4, DECK + 3.3, HOUSE + 0.08, { color: C(0x8a9098) });
      for (let y = 0.6; y < 3.2; y += 0.6) B.box(x - 4, DECK + y, HOUSE, x + 4, DECK + y + 0.08, HOUSE + 0.12, { color: C(0x6b7078) });
    }
    for (const x of [mx - 14.5, mx + 14.5]) {
      B.box(x - 1.6, H1 + 0.3, BZ0 + 5, x + 1.6, H1 + 5, BZ0 + 10, { color: NAVY });
      B.box(x - 1.65, H1 + 3, BZ0 + 4.95, x + 1.65, H1 + 4, BZ0 + 10.05, { color: STRIPE });
    }
    // lifeboats along the roof's edge
    for (const x of [mx - 16, mx + 16]) B.box(x - 1.1, H1 + 0.7, HOUSE - 6.5, x + 1.1, H1 + 2, HOUSE - 1, { color: C(0xe8742a) });
    B.box(mx - 0.15, H2, HOUSE - 6, mx + 0.15, H2 + 5, HOUSE - 5.7, { color: WHITE }); // the mast
    B.box(mx - 2, H2 + 3.4, HOUSE - 5.95, mx + 2, H2 + 3.6, HOUSE - 5.75, { color: WHITE });
    city.addSolid(BX0, BZ0, BX1, HOUSE, 'building', 12);
    const glass = new THREE.MeshLambertMaterial({ color: 0x2b3a4a });
    addLamp(glass, 0xffe0a0);
    W2.meshes(this.group, glass, { shadow: false });
    const name = signMesh('⛴  HARBOR FERRY');
    name.scale.setScalar(1.3);
    name.position.set(mx, H2 + 1.4, HOUSE - 1.7);
    this.group.add(name);

    // ---------- the cars parked on it ----------
    // three lanes down its west side, a few places empty; the rest of the deck's clear, to land
    // on, and to turn round in front of the cabin
    const cars = [], TYPES = ['sedan', 'suv', 'hatch'], r = mulberry32(61);
    const LANES = [BX0 + 3.2, BX0 + 6.9, BX0 + 10.6], z0 = BZ1 - 14, z1 = BZ1 - 58;
    for (let k = 0; k <= LANES.length; k++) {
      const x = LANES[0] - 1.85 + k * 3.7;
      B.flat(x - 0.07, z1, x + 0.07, z0, DECK + 0.02, STRIPE);
    }
    LANES.forEach((x) => {
      for (let z = z0 - 3.2; z > z1; z -= 6.2) if (r() > 0.22) cars.push({ x: x + (r() - 0.5) * 0.3, z: z + (r() - 0.5) * 0.6, rot: Math.PI, type: TYPES[Math.floor(r() * 3)] });
    });
    const f = this.ferry;
    this.parked = new ParkedCars(cars, harbor.group, (x, z) => (x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1 ? DECK : WATER_Y - 4)); // (knocked over the bow, it sinks)

    // something to land on, under the jump, and a kicker the way back to the quay
    const onDeck = () => DECK;
    this.piece(X, BZ1 - 0.5, 0, -1, 8.5, [[0, 1.0], [12, 0]], { back: true, style: 'steel', ground: onDeck, wings: 3 });
    this.piece(BX1 - 6, BZ1 - 12.5, 0, 1, 7, [[0, 0], [7, 1.2], [12, 2.6]], { lip: true, style: 'steel', ground: onDeck, wings: 1 });
  }

  // out over the water (the ferry included)
  overWater(x, z) {
    const w = this.water;
    return x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1;
  }

  // in the water (off the ferry, under the surface): time for a splash
  inWater(x, z, y) {
    const w = this.water;
    return x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1 && y < WATER_Y + 0.2;
  }

  // A piece along (fx, fz) from (x, z), w wide: prof [[u, h], ...] its height h above the ground u
  // metres along. lip: a kicker's lip (a striped edge, a sheer drop at the end); back: a sheer face
  // at the start (a landing ramp's). ground: the ground's height (city.groundAt by default).
  // wings: the widest its sloping sides may be (0: none; it's walled along its sides instead)
  piece(x, z, fx, fz, w, prof, { lip = false, back = false, style = 'wood', ground = null, wings = Infinity } = {}) {
    const city = this.city, B = this.B;
    const vx = -fz, vz = fx;
    const at = (u, v) => [x + fx * u + vx * v, z + fz * u + vz * v];
    const gAt = (u) => (ground ? ground(...at(u, 0)) : city.groundAt(...at(u, 0)));
    const pts = prof.map(([u, h]) => ({ u, h, y: gAt(u) + h, g: gAt(u) }));
    const top = new THREE.Color(style === 'steel' ? STEEL : WOOD), side = new THREE.Color(style === 'steel' ? STEEL_SIDE : WOOD_SIDE);
    const yel = new THREE.Color(YEL), blk = new THREE.Color(BLK);
    const P = (u, v, y) => { const [px, pz] = at(u, v); return [px, y, pz]; };
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      // the surface you drive on
      city.addDeck({ cx: x, cz: z, ux: fx, uz: fz, vx, vz, u0: a.u, u1: b.u, v0: -w / 2, v1: w / 2, h0: a.y, h1: b.y, thick: 1 });
      B.face(P(a.u, -w / 2, a.y), P(b.u, -w / 2, b.y), P(b.u, w / 2, b.y), P(a.u, w / 2, a.y), [0, 1, 0], top);
      // its sides, down to the ground
      for (const sv of [-1, 1]) B.face(P(a.u, sv * w / 2, a.g - 0.2), P(b.u, sv * w / 2, b.g - 0.2), P(b.u, sv * w / 2, b.y), P(a.u, sv * w / 2, a.y), [vx * sv, 0, vz * sv], side);
      // planks across it (or ribs on steel), for some texture
      for (let u = a.u + 0.9; u < b.u - 0.2; u += 1.2) {
        const t = (u - a.u) / (b.u - a.u), y = a.y + (b.y - a.y) * t + 0.015;
        B.face(P(u - 0.05, -w / 2, y), P(u + 0.05, -w / 2, y), P(u + 0.05, w / 2, y), P(u - 0.05, w / 2, y), [0, 1, 0], side);
      }
    }
    // sloping sides, so you can drive up onto it from beside it too (wings.js)
    const wingAt = wings > 0 ? addWings(city, B, { x, z, fx, fz, w, pts, ground: ground || ((px, pz) => city.groundAt(px, pz)), maxW: wings, color: side }) : () => null;
    // sheer ends: a kicker's lip, a landing ramp's back
    const end = pts[pts.length - 1], start = pts[0];
    if (lip && end.h > 0.1) {
      B.face(P(end.u, -w / 2, end.g - 0.2), P(end.u, w / 2, end.g - 0.2), P(end.u, w / 2, end.y), P(end.u, -w / 2, end.y), [fx, 0, fz], side);
      // a striped edge along the lip
      for (let v = -w / 2, n = 0; v < w / 2 - 1e-6; v += 0.5, n++) {
        const v1 = Math.min(w / 2, v + 0.5);
        B.face(P(end.u - 0.35, v, end.y - 0.05 + 0.02), P(end.u, v, end.y + 0.02), P(end.u, v1, end.y + 0.02), P(end.u - 0.35, v1, end.y - 0.05 + 0.02), [0, 1, 0], n % 2 ? blk : yel);
      }
    }
    if (back && start.h > 0.1) B.face(P(start.u, w / 2, start.g - 0.2), P(start.u, -w / 2, start.g - 0.2), P(start.u, -w / 2, start.y), P(start.u, w / 2, start.y), [-fx, 0, -fz], side);
    // the deck's height at (px, pz), or null off it: a car whose middle is on (or over) the deck is on
    // the ramp, and its own sides and core don't stop it (its corners reach past segments that stand
    // higher, further up)
    const over = (px, pz) => {
      const dx = px - x, dz = pz - z, u = dx * fx + dz * fz, v = dx * vx + dz * vz;
      if (Math.abs(v) > w / 2 || u < pts[0].u || u > end.u) return wingAt(px, pz);
      let k = 0;
      while (k < pts.length - 2 && u > pts[k + 1].u) k++;
      const a = pts[k], b = pts[k + 1];
      return gAt(u) + a.h + ((b.h - a.h) * (u - a.u)) / (b.u - a.u || 1);
    };
    // solid up to UNDER (you're on top of that) where it's high enough that a car driving up it has
    // its middle (the bit that counts) over UNDER by the time its nose gets there
    let ua = Infinity, ub = -Infinity;
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1], slope = Math.abs((b.h - a.h) / (b.u - a.u));
      for (let t = 0; t <= 1.0001; t += 0.05) {
        const h = a.h + (b.h - a.h) * t, u = a.u + (b.u - a.u) * t;
        if (h > UNDER + 0.15 + 2.5 * slope) {
          ua = Math.min(ua, u);
          ub = Math.max(ub, u);
        }
      }
    }
    if (ua < ub) {
      const [cx, cz] = at((ua + ub) / 2, 0);
      const s = city.addSolidRotated(cx, cz, w / 2, (ub - ua) / 2, Math.atan2(fx, fz), 'wall', UNDER);
      const g = gAt((ua + ub) / 2);
      s.y0 = g - 2;
      s.y1 = g + UNDER;
      s.over = over;
    }
    // and its sides, wherever it's too high to step up onto from beside it: thin walls along both
    // edges, a metre at a time, each standing to just under the ramp at its low end. From the side
    // you hit the ramp rather than driving into it (and getting stuck inside); driving up it, between
    // them, you never touch them. (Not with wings: you drive up those onto it)
    for (let k = 0; k < pts.length - 1 && !(wings > 0); k++) {
      const a = pts[k], b = pts[k + 1];
      const n = Math.max(1, Math.ceil(b.u - a.u));
      for (let i = 0; i < n; i++) {
        const u0 = a.u + ((b.u - a.u) * i) / n, u1 = a.u + ((b.u - a.u) * (i + 1)) / n;
        const hAt = (u) => a.h + ((b.h - a.h) * (u - a.u)) / (b.u - a.u);
        const low = Math.min(hAt(u0), hAt(u1));
        if (low < SIDE_FROM) continue;
        for (const sv of [-1, 1]) {
          const [cx, cz] = at((u0 + u1) / 2, sv * (w / 2 - 0.05));
          const s = city.addSolidRotated(cx, cz, 0.06, (u1 - u0) / 2 + 0.02, Math.atan2(fx, fz), 'wall', 4);
          const g = gAt((u0 + u1) / 2);
          s.y0 = g - 2;
          s.y1 = g + low - 0.1;
          s.over = over;
        }
      }
    }
  }
}

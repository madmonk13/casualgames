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
import { ChunkedBuilder, RAIL_Z } from './city.js';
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
export const YARD = { x0: -960, x1: -620, out: 380, back: 412 };

const UP = new THREE.Vector3(0, 1, 0), FP = new THREE.Vector3(), FD = new THREE.Vector3(), FS = new THREE.Vector3(), FQ = new THREE.Quaternion(), FM = new THREE.Matrix4();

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
  // field's north edge (far enough off, YARD_FIELD, that nothing that goes off the side gets to it
  // in the air), with a banked turn at each end
  buildYard() {
    const city = this.city, B = this.B, C = (h) => new THREE.Color(h), F = YARD;
    const G = new ChunkedBuilder(), y = city.groundAt(F.x0, F.out), mid = (F.out + F.back) / 2;
    this.yard = new THREE.Group(); // (what moves: the flames, crates and cars. Hidden from far off)
    this.group.add(this.yard);
    // the dirt: a loop, round both lanes
    const dirt = C(0xa58458), hw = 7.5;
    for (const z of [F.out, F.back]) for (let x = F.x0; x < F.x1 - 1e-6; x += 10) G.flat(x, z - hw, x + 10, z + hw, y + 0.02, dirt);
    for (const x of [F.x0 - 18, F.x1]) G.flat(x, F.out - hw, x + 18, F.back + hw, y + 0.02, dirt);
    G.meshes(this.group, worldDetail(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 0.5), { shadow: false, receive: true });
    this.berm(F.x0, mid, -1, y);
    this.berm(F.x1, mid, 1, y);

    // out, heading west: through the ring of fire onto a landing...
    this.piece(-690, F.out, -1, 0, 6, [[0, 0], [7, 1.2], [12, 2.9]], { lip: true, style: 'steel' });
    this.piece(-717, F.out, -1, 0, 9, [[0, 1.9], [14, 0]], { back: true, style: 'steel' });
    this.buildRing(-710, F.out, y);
    // ...a wall of crates to smash, and a table top
    this.buildCrates(-810, F.out, y);
    this.piece(-865, F.out, -1, 0, 7, [[0, 0], [8, 2.4], [18, 2.4], [26, 0]], { style: 'wood' });

    // back, heading east: over a row of parked cars...
    this.piece(-905, F.back, 1, 0, 6, [[0, 0], [8, 1.5], [13, 3.2]], { lip: true, style: 'steel' });
    this.piece(-877, F.back, 1, 0, 9, [[0, 2.0], [15, 0]], { back: true, style: 'steel' });
    const TYPES = ['sedan', 'suv', 'hatch'];
    this.yardCars = new ParkedCars([0, 1, 2].map((k) => ({ x: -887.5 + k * 3, z: F.back, rot: 0, type: TYPES[k % 3] })), this.yard, (x, z) => city.groundAt(x, z));
    this.carRow = { x0: -889, x1: -880, z0: F.back - 6, z1: F.back + 6 };
    // ...the rollers...
    const roll = [[0, 0]];
    for (let k = 0; k < 4; k++) for (const [u, h] of [[2.5, 0.5], [4, 0.6], [5.5, 0.5], [8, 0]]) roll.push([k * 9 + u, h], ...(h || k === 3 ? [] : [[k * 9 + 9, 0]]));
    this.piece(-815, F.back, 1, 0, 8, roll, { style: 'wood', wings: 1.5 });
    // ...up onto the containers, over the gap between them and down again, and a spine
    this.piece(-750, F.back, 1, 0, 7.3, [[0, 0], [10, 2.6], [16, 2.6], [22.2, 3.2]], { lip: true, style: 'steel', wings: 0 });
    this.piece(-720, F.back, 1, 0, 7.3, [[0, 1.9], [12.2, 1.9], [21, 0]], { back: true, style: 'steel', wings: 0 });
    for (const [x, c, h] of [[-740, 0xc0392b, 2.58], [-720, 0x2f6fbf, 1.88]]) for (const s of [-1, 1]) {
      // (a container's side, over the plain steel one, with its ribs)
      const z = F.back + s * 3.66;
      B.box(x, y, z - 0.06, x + 12.2, y + h, z + 0.06, { color: C(c) });
      for (let k = 0.4; k < 12; k += 0.8) B.box(x + k, y + 0.15, z - 0.1, x + k + 0.25, y + h - 0.13, z + 0.1, { color: C(c).multiplyScalar(0.8) });
    }
    this.piece(-672, F.back, 1, 0, 7, [[0, 0], [7, 1.7], [14, 0]], { style: 'wood' });

    // a sign at the way in, from Maple Grove's side
    const post = C(0x3b4048), sx = -645, sz = F.out - hw - 2;
    const sign = signMesh('🏁  STUNT YARD');
    sign.position.set(sx, y + 4.6, sz);
    sign.rotation.y = Math.PI; // (facing south)
    this.group.add(sign);
    for (const x of [sx - 3.4, sx + 3.4]) B.box(x - 0.12, y, sz + 0.05, x + 0.12, y + 5.3, sz + 0.3, { color: post });
    // a few container stacks between the lanes
    const CONT = [0xc0392b, 0x2f6fbf, 0x2e8b57, 0xe0a33a];
    [[-770, mid, 1], [-685, mid, 2], [-840, mid, 1], [-915, mid, 2]].forEach(([x, z, n], k) => {
      for (let h = 0; h < n; h++) B.box(x - 6.1, y + h * 2.6, z - 1.22, x + 6.1, y + (h + 1) * 2.6 - 0.04, z + 1.22, { color: C(CONT[(k + h) % CONT.length]) });
      // solid only to its top, which you can land on (fly over a stack and you clear it)
      const top = y + n * 2.6 - 0.04;
      const s = city.addSolid(x - 6.1, z - 1.22, x + 6.1, z + 1.22, 'building', n * 2.6);
      s.y0 = y - 2;
      s.y1 = top;
      city.addDeck({ cx: x, cz: z, ux: 1, uz: 0, vx: 0, vz: 1, u0: -6.1, u1: 6.1, v0: -1.22, v1: 1.22, h0: top, h1: top, thick: 1 });
    });
  }

  // a banked turn round (cx, cz), bulging toward sx (±1 along x): slices of sloping deck, shallow
  // then steep, from r = R0 out to R2, tapering away at both ends, with a wall round the back
  berm(cx, cz, sx, y) {
    const city = this.city, B = this.B, R0 = 15, R1 = 20, R2 = 25, H1 = 1.0, H2 = 3.2, A = 1.2, N = 28;
    const col = new THREE.Color(0xa07e52), dark = new THREE.Color(0x7d6140);
    const tall = (a) => Math.sin(Math.min(1, Math.max(0, (A - Math.abs(a)) / 0.5)) * (Math.PI / 2)); // (0..1)
    const P = (a, r, h) => [cx + sx * Math.cos(a) * r, y + h, cz + Math.sin(a) * r];
    const rise = (r) => (r < R0 ? 0 : r < R1 ? (H1 * (r - R0)) / (R1 - R0) : H1 + ((H2 - H1) * (r - R1)) / (R2 - R1));
    const over = (px, pz) => {
      const dx = (px - cx) * sx, dz = pz - cz, r = Math.hypot(dx, dz), a = Math.atan2(dz, dx);
      return r < R0 || r > R2 || Math.abs(a) > A ? null : y + rise(r) * tall(a);
    };
    for (let k = 0; k < N; k++) {
      const a0 = -A + (2 * A * k) / N, a1 = -A + (2 * A * (k + 1)) / N, a = (a0 + a1) / 2, t = tall(a), t0 = tall(a0), t1 = tall(a1);
      const ux = sx * Math.cos(a), uz = Math.sin(a), half = Math.tan(A / N);
      for (const [ra, rb] of [[R0, R1], [R1, R2]]) {
        city.addDeck({ cx, cz, ux, uz, vx: -uz, vz: ux, u0: ra, u1: rb, v0: -half * rb, v1: half * rb, h0: y + rise(ra) * t, h1: y + rise(rb) * t, thick: 1 });
        B.face(P(a0, ra, rise(ra) * t0 + 0.03), P(a1, ra, rise(ra) * t1 + 0.03), P(a1, rb, rise(rb) * t1 + 0.03), P(a0, rb, rise(rb) * t0 + 0.03), [0, 1, 0], k % 2 ? col : col.clone().multiplyScalar(0.96));
      }
      B.face(P(a0, R2, -0.2), P(a1, R2, -0.2), P(a1, R2, H2 * t1 + 0.03), P(a0, R2, H2 * t0 + 0.03), [ux, 0, uz], dark);
      if (H2 * t < SIDE_FROM) continue;
      const [wx, , wz] = P(a, R2 - 0.1, 0);
      const s = city.addSolidRotated(wx, wz, half * R2 + 0.02, 0.1, Math.atan2(ux, uz), 'wall', 4);
      s.y0 = y - 2;
      s.y1 = y + H2 * Math.min(t0, t1) - 0.1;
      s.over = over;
    }
  }

  // the ring of fire: a steel hoop across the lane at (x, z), on a post either side (solid: the
  // hoop itself isn't), with flames all round it
  buildRing(x, z, y) {
    const B = this.B, city = this.city, R = 3.7, cy = y + 5.1;
    this.ring = { x, y: cy, z, r: R, flare: 0, on: 0 };
    const steel = new THREE.Color(0x4a4f57);
    for (const s of [-1, 1]) {
      const pz = z + s * (R + 0.35);
      B.box(x - 0.2, y - 0.2, pz - 0.2, x + 0.2, cy + 1.2, pz + 0.2, { color: steel });
      B.box(x - 1.2, y - 0.2, pz - 0.35, x + 1.2, y + 0.3, pz + 0.35, { color: steel });
      const c = city.addSolid(x - 0.2, pz - 0.2, x + 0.2, pz + 0.2, 'wall', 6);
      c.y0 = y - 2;
      c.y1 = cy + 1.2;
    }
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(R, 0.2, 8, 40).rotateY(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xd8402a, emissive: 0x8a2408 }));
    hoop.position.set(x, cy, z);
    hoop.castShadow = true;
    this.yard.add(hoop);
    // (a flame: a little cone; two to a place, orange with yellow inside it)
    const N = 30, geo = new THREE.ConeGeometry(0.34, 1, 6).translate(0, 0.42, 0);
    this.flames = [[0xff6a14, 1], [0xffd23c, 0.6]].map(([color, size]) => {
      const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }), N);
      im.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, cy + 0.5, z), R + 4); // (they flicker: near enough, always)
      im.renderOrder = size < 1 ? 4 : 3;
      this.yard.add(im);
      return { im, size };
    });
    this.flicker(0);
  }

  // the flames, t seconds in
  flicker(t) {
    const g = this.ring;
    for (const { im, size } of this.flames) {
      for (let k = 0; k < im.count; k++) {
        const a = (k / im.count) * Math.PI * 2, f = 0.8 + 0.3 * Math.sin(t * 11 + k * 2.4) + 0.2 * Math.sin(t * 17 + k * 5.1);
        const h = f * size * (1.1 + g.flare * 2);
        FP.set(g.x, g.y + Math.sin(a) * g.r, g.z + Math.cos(a) * g.r);
        // (they lick outward from the hoop, and up)
        FD.set(Math.sin(t * 5 + k) * 0.12, Math.sin(a) * 0.5 + 0.9, Math.cos(a) * 0.5).normalize();
        im.setMatrixAt(k, FM.compose(FP, FQ.setFromUnitVectors(UP, FD), FS.set(size + g.flare * 0.4, h, size + g.flare * 0.4)));
      }
      im.instanceMatrix.needsUpdate = true;
    }
  }

  // a wall of crates across the lane at (x, z): touch it and it goes everywhere (main.js throws them)
  buildCrates(x, z, y) {
    const S = 1.3, c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#c8985a';
    ctx.fillRect(0, 0, 64, 64);
    ctx.strokeStyle = '#8a6234';
    ctx.lineWidth = 2;
    for (let k = 16; k < 64; k += 16) { ctx.beginPath(); ctx.moveTo(0, k); ctx.lineTo(64, k); ctx.stroke(); }
    ctx.lineWidth = 9;
    ctx.strokeRect(3, 3, 58, 58);
    ctx.beginPath();
    ctx.moveTo(4, 60);
    ctx.lineTo(60, 4);
    ctx.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const at = [];
    [5, 4, 3].forEach((n, row) => { for (let k = 0; k < n; k++) at.push([x + Math.sin(k * 3 + row) * 0.12, y + (row + 0.5) * S, z + (k - (n - 1) / 2) * (S + 0.06)]); });
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(S, S, S), new THREE.MeshLambertMaterial({ map: tex }), at.length);
    at.forEach((p, k) => im.setMatrixAt(k, FM.makeTranslation(...p)));
    im.castShadow = true;
    this.yard.add(im);
    const s = this.city.addSolid(x - S / 2 - 0.1, z - 3.4, x + S / 2 + 0.1, z + 3.4, 'barrier', 3 * S);
    s.y0 = y - 0.5;
    s.smash = { kind: 'crates', x, y: y + 1.5, z, hit: () => { s.down = true; im.visible = false; } };
    this.crates = { im, at, solid: s };
  }

  // the crates where they stood, for main.js to throw
  cratePieces() {
    const { im, at } = this.crates;
    return at.map((p) => {
      const m = new THREE.Mesh(im.geometry, im.material);
      m.position.set(...p);
      return m;
    });
  }

  // was the car's middle inside the ring as it went from a to b this frame? (and up go the flames)
  throughRing(a, b) {
    const g = this.ring;
    if ((a.x - g.x) * (b.x - g.x) > 0 || a.x === b.x) return false;
    const t = (g.x - a.x) / (b.x - a.x), y = a.y + (b.y - a.y) * t + 0.7, z = a.z + (b.z - a.z) * t;
    if (Math.hypot(y - g.y, z - g.z) > g.r) return false;
    g.flare = 1;
    return true;
  }

  // over (or among) the yard's row of parked cars
  overCars(x, z) {
    const r = this.carRow;
    return x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
  }

  // everything knocked about back where it was, for a new run
  reset() {
    this.parked.reset();
    this.yardCars.reset();
    this.crates.solid.down = false;
    this.crates.im.visible = true;
  }

  // at: where the car is
  update(dt, time, at) {
    const g = this.ring;
    this.yard.visible = Math.hypot(at.x - g.x, at.z - g.z) < 540;
    if (!this.yard.visible) return;
    this.yardCars.update(dt);
    g.flare = Math.max(0, g.flare - dt * 1.2);
    this.flicker(time);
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
    // dotted about: a lane and a half of them down its west side, a lane down its east side (short
    // of the kicker back), and a few nose-in to the cabin. The middle's clear, to land on, and to
    // turn round in
    const cars = [], TYPES = ['sedan', 'suv', 'hatch'], r = mulberry32(61);
    const park = (x, z, rot) => cars.push({ x: x + (r() - 0.5) * 0.3, z: z + (r() - 0.5) * 0.6, rot, type: TYPES[Math.floor(r() * 3)] });
    const line = (x, z0, z1) => B.flat(x - 0.07, Math.min(z0, z1), x + 0.07, Math.max(z0, z1), DECK + 0.02, STRIPE);
    // [the lane's middle, where along it from the bow]
    for (const [x, from] of [[BX0 + 2.4, [12, 19, 34, 48, 55, 69]], [BX0 + 6.3, [27, 41, 62]], [BX1 - 2.4, [32, 39, 53, 68]]]) {
      for (const d of from) park(x, BZ1 - d, r() < 0.8 ? Math.PI : 0);
      line(x + (x < mx ? 1.95 : -1.95), BZ1 - Math.min(...from) + 4, BZ1 - Math.max(...from) - 4);
    }
    for (const x of [mx - 7.5, mx - 4.6, mx + 5.5, mx + 18 - 10.5]) park(x, HOUSE + 3.6, Math.PI);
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
    const backWall = back && start.h > 1;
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
    // a landing's sheer back, to just under its edge: come up short and you hit it, rather than flying
    // in underneath
    if (backWall) {
      const [cx, cz] = at(start.u + 0.3, 0);
      const s = city.addSolidRotated(cx, cz, w / 2, 0.3, Math.atan2(fx, fz), 'wall', 4);
      s.y0 = start.g - 2;
      s.y1 = start.y - 0.7;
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

// Stunt pieces: kickers, landing ramps, table tops and spines, built from sloping decks the car
// physics already drives on (city.addDeck: drive up one and you leave its far edge with the slope's
// lift), with solid sides so nothing drives through one at ground level. And where they go:
//   - town: an east-west alley that comes out right across the street from a park gets a kicker
//     at its mouth (city.js keeps a lane through the park clear to land in): a street gap jump
//   - Maple Grove: a kicker on the lawn south of the metro's west ramp, launching north over its
//     cutting onto a landing ramp the far side
//   - the harbor: a stunt yard in the open corner of the quay west of the container yard
// Scoring happens in main.js (airtime, and over the metro: rail.js says when you're over it).

import * as THREE from 'three';
import { ChunkedBuilder, RAIL_Z } from './city.js';
import { signMesh, QUAY_Y, WATER_Y, JUMP_GAP } from './harbor.js';
import { addWings } from './wings.js';

const WOOD = 0xc8a36a, WOOD_SIDE = 0x9c7a48, STEEL = 0x8a9098, STEEL_SIDE = 0x6b7078, YEL = 0xf0c21e, BLK = 0x26282c;
const UNDER = 0.6; // pieces are solid this high from the ground (you drive over the top of that)
const SIDE_FROM = 0.5; // and walled along their sides wherever they're higher than this (you can step up onto lower)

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

    // ---------- the harbor: the stunt yard ----------
    {
      const g = () => QUAY_Y;
      // lane one, heading south off the quay road: kicker, gap, landing, then a table top
      const x1 = -186;
      this.piece(x1, -741, 0, -1, 6, [[0, 0], [6, 1.0], [10, 2.3]], { lip: true, style: 'steel', ground: g, wings: 4 });
      this.piece(x1, -768, 0, -1, 9, [[0, 2.2], [13, 0]], { back: true, style: 'steel', ground: g, wings: 4 });
      this.piece(x1, -790, 0, -1, 7, [[0, 0], [8, 2.4], [18, 2.4], [26, 0]], { style: 'wood', ground: g, wings: 4 });
      // lane two, heading back north: a kicker off the apron, a landing, then a spine
      const x2 = -166;
      this.piece(x2, -833, 0, 1, 6, [[0, 0], [6, 1.0], [10, 2.3]], { lip: true, style: 'steel', ground: g, wings: 4 });
      this.piece(x2, -808, 0, 1, 9, [[0, 2.2], [13, 0]], { back: true, style: 'steel', ground: g, wings: 4 });
      this.piece(x2, -785, 0, 1, 7, [[0, 0], [7, 1.7], [14, 0]], { style: 'wood', ground: g, wings: 4 });
      // a sign at the way in, and a few container stacks round the edge
      const sign = signMesh('🏁  STUNT YARD');
      sign.position.set(-176, QUAY_Y + 4.6, -737);
      this.group.add(sign);
      const post = (x) => this.B.box(x - 0.12, QUAY_Y, -737.2, x + 0.12, QUAY_Y + 5.3, -736.9, { color: new THREE.Color(0x3b4048) });
      post(-179.4);
      post(-172.6);
      const CONT = [0xc0392b, 0x2f6fbf, 0x2e8b57, 0xe0a33a];
      [[-197, -760, 2], [-197, -800, 1], [-155, -760, 1], [-155, -812, 2]].forEach(([x, z, n], k) => {
        for (let h = 0; h < n; h++) this.B.box(x - 1.22, QUAY_Y + h * 2.6, z - 6.1, x + 1.22, QUAY_Y + (h + 1) * 2.6 - 0.04, z + 6.1, { color: new THREE.Color(CONT[(k + h) % CONT.length]) });
        // solid only to its top, which you can land on (fly over a stack and you clear it)
        const top = QUAY_Y + n * 2.6 - 0.04;
        const s = city.addSolid(x - 1.22, z - 6.1, x + 1.22, z + 6.1, 'building', n * 2.6);
        s.y0 = QUAY_Y - 2;
        s.y1 = top;
        city.addDeck({ cx: x, cz: z, ux: 0, uz: 1, vx: -1, vz: 0, u0: -6.1, u1: 6.1, v0: -1.22, v1: 1.22, h0: top, h1: top, thick: 1 });
      });
    }

    this.buildWaterJump(harbor);
    this.B.meshes(this.group, new THREE.MeshLambertMaterial({ vertexColors: true }), { shadow: true, receive: true });
  }

  // ---------- the water jump: off the quay, over the water, onto a barge (and back) ----------
  buildWaterJump(harbor) {
    const q0 = harbor.qz0, g = () => QUAY_Y, B = this.B, C = (h) => new THREE.Color(h);
    const X = (JUMP_GAP[0] + JUMP_GAP[1]) / 2 - 3; // the jump's lane (the way back is a little east of it)
    const BX0 = -150, BX1 = -120, BZ1 = q0 - 20, BZ0 = q0 - 72, DECK = QUAY_Y - 0.6;
    this.water = { x0: -198, x1: -119, z0: q0 - 100, z1: q0 }; // where you can be out over the water
    this.barge = { x0: BX0, x1: BX1, z0: BZ0, z1: BZ1, y: DECK };
    this.respawn = { x: X, z: q0 + 60, facing: Math.PI }; // back on the quay, facing the kicker
    // the kicker, its lip at the water's edge
    this.piece(X, q0 + 10.5, 0, -1, 6, [[0, 0], [6, 1.0], [10, 2.3]], { lip: true, style: 'steel', ground: g, wings: 4 });
    // out over the water the "ground" is the harbor's bottom (you splash long before that); the
    // barge's deck is a deck, so you land on it from above, and its hull is solid below that
    const w = this.water;
    this.city.addArea({ x0: w.x0, x1: w.x1, z0: w.z0, z1: w.z1, height: () => WATER_Y - 6 });
    this.city.addDeck({ cx: BX0, cz: BZ0, ux: 1, uz: 0, vx: 0, vz: 1, u0: 0, u1: BX1 - BX0, v0: 0, v1: BZ1 - BZ0, h0: DECK, h1: DECK, thick: 2 });
    const hull = this.city.addSolid(BX0, BZ0, BX1, BZ1, 'wall', 4);
    hull.y0 = WATER_Y - 4;
    hull.y1 = DECK - 0.25;
    // the barge: a hull, a steel deck, low rails down its long sides
    B.box(BX0, WATER_Y - 1.5, BZ0, BX1, DECK - 0.05, BZ1, { color: C(0x8e2f25) });
    B.box(BX0 - 0.05, WATER_Y - 0.3, BZ0 - 0.05, BX1 + 0.05, WATER_Y + 0.5, BZ1 + 0.05, { color: C(0x26282c), top: false });
    B.flat(BX0, BZ0, BX1, BZ1, DECK, C(0x6f767e));
    for (const x of [BX0, BX1 - 0.3]) {
      B.box(x, DECK, BZ0, x + 0.3, DECK + 0.6, BZ1, { color: C(0xf0c21e) });
      const s = this.city.addSolid(x, BZ0, x + 0.3, BZ1, 'wall', 1);
      s.y0 = DECK - 0.3;
      s.y1 = DECK + 0.6;
    }
    // something to land on, under the jump, and a kicker the way back to the quay
    const onDeck = () => DECK;
    this.piece(X, BZ1 - 0.5, 0, -1, 8.5, [[0, 1.0], [12, 0]], { back: true, style: 'steel', ground: onDeck, wings: 3 });
    this.piece(BX1 - 6, BZ1 - 12.5, 0, 1, 7, [[0, 0], [7, 1.2], [12, 2.6]], { lip: true, style: 'steel', ground: onDeck, wings: 2 });
    // a sign by the run-up
    const sign = signMesh('🌊  WATER JUMP');
    sign.position.set(X - 6, QUAY_Y + 4.6, q0 + 22);
    sign.rotation.y = Math.PI / 2;
    this.group.add(sign);
    B.box(X - 6.15, QUAY_Y, q0 + 18.6, X - 5.85, QUAY_Y + 5.3, q0 + 18.9, { color: C(0x3b4048) });
    B.box(X - 6.15, QUAY_Y, q0 + 25.1, X - 5.85, QUAY_Y + 5.3, q0 + 25.4, { color: C(0x3b4048) });
  }

  // out over the water (the barge included)
  overWater(x, z) {
    const w = this.water;
    return x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1;
  }

  // in the water (off the barge, under the surface): time for a splash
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

// Maple Brook: the river down the east side of Maple Grove, between the backs of the houses on
// Maple Loop's east side and the foot of the bank below town. It comes in under the suburb's north
// fence, meanders south, and goes out under the south fence, on across the fields, through a
// culvert under Harbor Road, and into the sea.
//
// Both ways in from town cross it: Orchard Rd on a bridge, the metro on its own bridge, and Mill
// Rd on a bridge that's out. Its middle has fallen in, and each span's broken end has buckled up
// into a lip, with a gap between them: hit a lip fast enough (around 50 mph) and you clear it;
// short of it, you're in the river, and back on the side you came from.
//
// The channel is cut into the suburb's ground (suburb.ground takes channelY into account) and the
// bridges are decks. The suburb leaves its lawns, houses and trees out of the band the river
// meanders in (RIVER_BAND), and so does the countryside outside the fences (riverFieldPieces).

import * as THREE from 'three';
import { Builder, WEST, VERGE } from './city.js';
import { HARBOR_ROAD_Z } from './harbor.js';

const PLAIN = -0.4;
const LIFT = 0.05; // the streets (and the ground under cars) sit this far over the lawns
const ROAD_Y = PLAIN + LIFT;
export const RIVER_XC = -447; // the river's middle, where it's straight (at the fences and crossings)
const AMP = 5; // how far it meanders either side
const TOP_HW = 14; // the banks' tops, either side of the middle
const BED_HW = 8; // the foot of the banks
const BED_Y = PLAIN - 3.6;
const WATER_Y = PLAIN - 0.9;
const WATER_HW = BED_HW + ((TOP_HW - BED_HW) * (WATER_Y - BED_Y)) / (PLAIN - BED_Y); // where the water meets the banks
// (x) the band it meanders in, kept clear of lawns, lots and trees
export const RIVER_BAND = [RIVER_XC - AMP - TOP_HW - 1, RIVER_XC + AMP + TOP_HW + 1];
// the bridges: each from its abutment (|d| = SPAN0 from the middle) out over the river; Mill Rd's
// level to |d| = BEND, then buckled up by RISE to its broken end at |d| = GAP
export const SPAN0 = TOP_HW + 2;
const BEND = 13, GAP = 6, RISE = 2.0, SLAB = 0.8, PARAPET = 0.8;
const SHORE_S = HARBOR_ROAD_Z - 40; // (countryside.js's) the shore south of Harbor Road
const CULVERT = 14; // the river goes under Harbor Road's corridor (its fences at ±12) in a culvert
const ZS = SHORE_S, ZN = 1900; // how far it's drawn: down to the sea, and north past the fog

const lerp = (a, b, t) => a + (b - a) * t;

// the river's middle at z: straight outside the fences, meandering between the crossings inside
// (each stretch one half sine, alternating sides, so it's straight across every crossing)
const KEYS = [WEST.z0, -160, 40, 160, WEST.z1];
const AMPS = [AMP, -AMP, 3, -AMP];
export function riverX(z) {
  for (let k = 0; k < KEYS.length - 1; k++) {
    if (z >= KEYS[k] && z <= KEYS[k + 1]) return RIVER_XC + AMPS[k] * Math.sin((Math.PI * (z - KEYS[k])) / (KEYS[k + 1] - KEYS[k]));
  }
  return RIVER_XC;
}

// the channel's surface at (x, z): Infinity where there isn't one (the ground there is whatever
// else it is); the suburb takes the lower of this and its own ground
export function channelY(x, z) {
  if (x < RIVER_BAND[0] || x > RIVER_BAND[1]) return Infinity;
  if (Math.abs(z - HARBOR_ROAD_Z) < CULVERT) return Infinity;
  const d = Math.abs(x - riverX(z));
  if (d >= TOP_HW) return Infinity;
  if (d <= BED_HW) return BED_Y;
  return lerp(BED_Y, ROAD_Y, (d - BED_HW) / (TOP_HW - BED_HW));
}

// the countryside's field rectangle [x0, x1] × [z0, z1], less the river's band (outside the
// suburb; except across Harbor Road's corridor, where the river's in a culvert under it)
export function riverFieldPieces(x0, x1, z0, z1) {
  const [b0, b1] = RIVER_BAND;
  if (x1 <= b0 || x0 >= b1) return [[x0, x1, z0, z1]];
  const out = [];
  if (x0 < b0) out.push([x0, b0, z0, z1]);
  if (x1 > b1) out.push([b1, x1, z0, z1]);
  const c0 = Math.max(z0, HARBOR_ROAD_Z - CULVERT), c1 = Math.min(z1, HARBOR_ROAD_Z + CULVERT);
  if (c1 > c0) out.push([Math.max(x0, b0), Math.min(x1, b1), c0, c1]);
  return out;
}

export class River {
  // ways: the streets that cross it ({ z, hw, out }: out, the one whose bridge is out)
  constructor(scene, city, ways) {
    this.city = city;
    this.group = new THREE.Group();
    scene.add(this.group);
    const C = (h) => new THREE.Color(h);
    const B = new Builder();
    const GRASS = C(0x6fb04f), MUD = C(0x8a7a5a), BED = C(0x6d6450);

    // ---------- the channel: grass out to the band's edges, the banks, the bed ----------
    const runs = [[ZS, HARBOR_ROAD_Z - CULVERT], [HARBOR_ROAD_Z + CULVERT, ZN]];
    const water = new Builder();
    for (const [za, zb] of runs) {
      const zs = [];
      for (let z = za; z < zb; z += z > WEST.z0 - 4 && z < WEST.z1 + 4 ? 4 : 40) zs.push(z);
      zs.push(zb);
      for (let k = 0; k < zs.length - 1; k++) {
        const z0 = zs[k], z1 = zs[k + 1], c0 = riverX(z0), c1 = riverX(z1);
        const xs = (c, s) => [RIVER_BAND[s > 0 ? 1 : 0], c + s * TOP_HW, c + s * BED_HW];
        for (const s of [-1, 1]) {
          const [e0, t0, b0] = xs(c0, s), [e1, t1, b1] = xs(c1, s);
          B.face([e0, PLAIN, z0], [t0, PLAIN, z0], [t1, PLAIN, z1], [e1, PLAIN, z1], [0, 1, 0], GRASS);
          B.face([t0, PLAIN, z0], [b0, BED_Y, z0], [b1, BED_Y, z1], [t1, PLAIN, z1], [-s * 0.6, 1, 0], MUD);
        }
        B.face([c0 - BED_HW, BED_Y, z0], [c0 + BED_HW, BED_Y, z0], [c1 + BED_HW, BED_Y, z1], [c1 - BED_HW, BED_Y, z1], [0, 1, 0], BED);
        water.face([c0 - WATER_HW, WATER_Y, z0], [c0 + WATER_HW, WATER_Y, z0], [c1 + WATER_HW, WATER_Y, z1], [c1 - WATER_HW, WATER_Y, z1], [0, 1, 0], C(0x3f86b8));
      }
    }
    // the culvert's headwalls either side of Harbor Road, each with the dark mouth of its pipe
    const CONC = C(0xb8b4aa), DARK = C(0x8e8a80), RUST = C(0x5a3b2c), YEL = C(0xf0c21e), INK = C(0x1d2230), ROAD = C(0x55585f), LINE = C(0xf2f2ee);
    for (const s of [-1, 1]) {
      const z = HARBOR_ROAD_Z + s * CULVERT, c = RIVER_XC;
      B.face([c - TOP_HW, PLAIN + 0.3, z], [c + TOP_HW, PLAIN + 0.3, z], [c + BED_HW, BED_Y, z], [c - BED_HW, BED_Y, z], [0, 0, s], CONC);
      B.face([c - 2.2, BED_Y + 0.02, z + s * 0.03], [c + 2.2, BED_Y + 0.02, z + s * 0.03], [c + 2.2, BED_Y + 2.6, z + s * 0.03], [c - 2.2, BED_Y + 2.6, z + s * 0.03], [0, 0, s], C(0x1d1f24));
    }

    // ---------- the bridges ----------
    // a slab from xa to xb, its top going from ya to yb, between z0 and z1, thick deep
    const slab = (xa, xb, ya, yb, z0, z1, thick, color) => {
      const [x0, x1, y0, y1] = xa < xb ? [xa, xb, ya, yb] : [xb, xa, yb, ya];
      const n = [-(y1 - y0) / (x1 - x0), 1, 0];
      B.face([x0, y0, z0], [x0, y0, z1], [x1, y1, z1], [x1, y1, z0], n, color);
      B.face([x0, y0 - thick, z0], [x0, y0 - thick, z1], [x1, y1 - thick, z1], [x1, y1 - thick, z0], [0, -1, 0], DARK);
      for (const [zz, nz] of [[z0, -1], [z1, 1]]) B.face([x0, y0 - thick, zz], [x1, y1 - thick, zz], [x1, y1, zz], [x0, y0, zz], [0, 0, nz], color);
      for (const [x, y, nx] of [[x0, y0, -1], [x1, y1, 1]]) B.face([x, y - thick, z0], [x, y - thick, z1], [x, y, z1], [x, y, z0], [nx, 0, 0], DARK);
    };
    // a span from |d| = da to db on side s of the middle at c, its top going from ya to yb, for a
    // road hw wide centred on zc: the slab, the road on it, the parapets, and the deck to drive on
    const span = (c, s, zc, hw, da, db, ya, yb, parapetTo = db) => {
      const x = (d) => c + s * d, w = hw + 0.6;
      slab(x(da), x(db), ya, yb, zc - w, zc + w, SLAB, CONC);
      B.face([x(da), ya + 0.01, zc - hw], [x(da), ya + 0.01, zc + hw], [x(db), yb + 0.01, zc + hw], [x(db), yb + 0.01, zc - hw], [0, 1, 0], ROAD);
      // the street's paint carries on across (as the suburb's: a double yellow line, white edges)
      for (const [za, zb, col] of [[-0.3, -0.12, YEL], [0.12, 0.3, YEL], [-hw + 0.4, -hw + 0.55, LINE], [hw - 0.55, hw - 0.4, LINE]]) {
        B.face([x(da), ya + 0.03, zc + za], [x(da), ya + 0.03, zc + zb], [x(db), yb + 0.03, zc + zb], [x(db), yb + 0.03, zc + za], [0, 1, 0], col);
      }
      const yAt = (d) => lerp(ya, yb, (d - da) / (db - da));
      for (const [pa, pb] of [[zc - w, zc - w + 0.35], [zc + w - 0.35, zc + w]]) slab(x(da), x(parapetTo), ya + PARAPET, yAt(parapetTo) + PARAPET, pa, pb, PARAPET, CONC);
      city.addDeck({ cx: x(da), cz: zc, ux: Math.sign(x(db) - x(da)), uz: 0, vx: 0, vz: 1, u0: 0, u1: Math.abs(db - da), v0: -w, v1: w, h0: ya, h1: yb, thick: SLAB });
      // the parapets stop you going over the side
      const step = Math.sign(db - da);
      for (let d = da; step * (parapetTo - d) > 1e-6; d += step) {
        const d1 = step > 0 ? Math.min(parapetTo, d + 1) : Math.max(parapetTo, d - 1);
        for (const zz of [zc - w + 0.17, zc + w - 0.17]) {
          const wl = city.addSolid(Math.min(x(d), x(d1)), zz - 0.2, Math.max(x(d), x(d1)), zz + 0.2, 'wall', 2);
          wl.y0 = Math.min(yAt(d), yAt(d1)) - SLAB;
          wl.y1 = Math.max(yAt(d), yAt(d1)) + PARAPET;
        }
      }
    };
    const pier = (x, zc, hw) => B.box(x - 0.8, BED_Y, zc - hw + 1, x + 0.8, ROAD_Y - SLAB, zc + hw - 1, { color: DARK });
    this.ways = ways;
    for (const wy of ways) {
      const c = riverX(wy.z), zc = wy.z, hw = wy.hw;
      if (!wy.out) {
        // a whole bridge: two spans meeting on a pier in the middle
        span(c, 1, zc, hw, SPAN0 + 1, 0, ROAD_Y, ROAD_Y);
        span(c, -1, zc, hw, SPAN0 + 1, 0, ROAD_Y, ROAD_Y);
        pier(c, zc, hw);
        continue;
      }
      this.out = wy;
      const top = (d) => (d >= BEND ? ROAD_Y : ROAD_Y + (RISE * (BEND - d)) / (BEND - GAP));
      for (const s of [-1, 1]) {
        const x = (d) => c + s * d;
        span(c, s, zc, hw, SPAN0 + 1, BEND, ROAD_Y, ROAD_Y);
        span(c, s, zc, hw, BEND, GAP, ROAD_Y, ROAD_Y + RISE, GAP + 1.2);
        // hazard stripes along the broken lip
        const z0 = zc - hw - 0.6, z1 = zc + hw + 0.6;
        for (let k = 0; k < 12; k++) {
          const za = z0 + ((z1 - z0) * k) / 12, zb = z0 + ((z1 - z0) * (k + 1)) / 12;
          B.face([x(GAP + 0.6), top(GAP + 0.6) + 0.02, za], [x(GAP + 0.6), top(GAP + 0.6) + 0.02, zb], [x(GAP), top(GAP) + 0.02, zb], [x(GAP), top(GAP) + 0.02, za], [0, 1, 0], k % 2 ? INK : YEL);
        }
        // chunks hanging off the broken end, and rebar sticking out
        const xe = x(GAP), ye = top(GAP);
        for (const [za, zb, drop, o] of [[-8.5, -5.6, 1.1, 0.5], [-3.2, -0.2, 0.6, 0.3], [1.8, 4.6, 1.4, 0.6], [6.2, 8.6, 0.8, 0.4]]) {
          B.box(Math.min(xe, xe - s * o * 2), ye - SLAB - drop, zc + za, Math.max(xe, xe - s * o * 2), ye - SLAB + 0.05, zc + zb, { color: DARK });
        }
        for (let k = 0; k < 14; k++) {
          const zr = zc - hw + 0.4 + k * ((2 * hw - 0.8) / 13), len = 0.5 + ((k * 7) % 5) * 0.25, yr = ye - 0.2 - ((k * 3) % 4) * 0.15;
          B.box(Math.min(xe, xe - s * len), yr - 0.04, zr - 0.04, Math.max(xe, xe - s * len), yr + 0.04, zr + 0.04, { color: RUST });
        }
        pier(x(BEND + 1), zc, hw);
        // the barricade that was across the road, pushed aside: a sawhorse at each edge
        const xs = x(SPAN0 + 7);
        for (const sz of [-1, 1]) {
          const zz = zc + sz * (hw - 0.4);
          for (let k = 0; k < 4; k++) {
            const za = zz - 1.2 + k * 0.6;
            B.box(xs - 0.06, ROAD_Y + 0.75, za, xs + 0.06, ROAD_Y + 1.0, za + 0.6, { color: k % 2 ? C(0xe8332a) : C(0xf4f4ef) });
          }
          for (const dz of [-1.1, 1.1]) B.box(xs - 0.35, ROAD_Y, zz + dz - 0.05, xs + 0.35, ROAD_Y + 0.75, zz + dz + 0.05, { color: C(0x9aa0a8) });
          const b = city.addSolid(xs - 0.3, zz - 1.2, xs + 0.3, zz + 1.2, 'barrier', 1);
          b.y1 = ROAD_Y + 1;
        }
      }
      // a piece of the fallen middle, sticking up out of the water
      slab(c - 4.5, c + 3.5, WATER_Y - 1.4, WATER_Y + 1.0, zc - 4, zc + 3, SLAB, CONC);
      // and where you come back after a dip: a way back up the road each side, facing the bridge
      this.eastSide = { x: c + 72, z: zc - hw / 2, facing: -Math.PI / 2 };
      this.westSide = { x: c - 60, z: zc + hw / 2, facing: Math.PI / 2 };
      this.signs = [[c + 46, zc - hw - 1.6, Math.PI / 2], [c - 40, zc + hw + 1.6, -Math.PI / 2]];
    }
    // the metro's bridge: its bed carries straight on over (rail.js keeps it level); here, the
    // girders along its sides and a pier under the middle
    this.railBridge = (z, hw) => {
      const c = riverX(z);
      for (const s of [-1, 1]) {
        const zz = z + s * hw;
        B.face([c - TOP_HW - 1, PLAIN + 0.1, zz], [c + TOP_HW + 1, PLAIN + 0.1, zz], [c + TOP_HW + 1, PLAIN - 0.9, zz], [c - TOP_HW - 1, PLAIN - 0.9, zz], [0, 0, s], DARK);
      }
      B.face([c - TOP_HW - 1, PLAIN - 0.9, z - hw], [c + TOP_HW + 1, PLAIN - 0.9, z - hw], [c + TOP_HW + 1, PLAIN - 0.9, z + hw], [c - TOP_HW - 1, PLAIN - 0.9, z + hw], [0, -1, 0], DARK);
      B.box(c - 0.8, BED_Y, z - hw + 0.5, c + 0.8, PLAIN - 0.9, z + hw - 0.5, { color: DARK });
    };
    this.B = B;
    this.water = water;
  }

  // called once the rest of the suburb's in place: draw it all
  finish(railZ, railHw) {
    this.railBridge(railZ, railHw);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const land = new THREE.Mesh(this.B.geometry(), mat);
    land.receiveShadow = true;
    land.castShadow = true;
    this.group.add(land);
    this.group.add(new THREE.Mesh(this.water.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true })));
    for (const [x, z, rot] of this.signs || []) this.addSign(x, z, rot);
    this.B = this.water = null;
  }

  // a yellow BRIDGE OUT diamond on a post, its front facing yaw rot
  addSign(x, z, rot) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const draw = () => {
      g.clearRect(0, 0, 256, 256);
      g.save();
      g.translate(128, 128);
      g.rotate(Math.PI / 4);
      g.fillStyle = '#111';
      g.fillRect(-88, -88, 176, 176);
      g.fillStyle = '#ffcc00';
      g.fillRect(-80, -80, 160, 160);
      g.restore();
      g.fillStyle = '#111';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '900 38px Overpass, Arial, sans-serif';
      g.fillText('BRIDGE', 128, 110);
      g.fillText('OUT', 128, 150);
    };
    draw();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    document.fonts?.load('900 38px Overpass').then(() => {
      draw();
      tex.needsUpdate = true;
    });
    const y = this.city.groundAt(x, z);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide }));
    face.position.set(x, y + 2.6, z);
    face.rotation.y = rot;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.4, 0.12), new THREE.MeshLambertMaterial({ color: 0x9aa0a8 }));
    post.position.set(x - Math.sin(rot) * 0.08, y + 1.2, z - Math.cos(rot) * 0.08);
    this.group.add(face, post);
    const s = this.city.addSolid(x - 0.15, z - 0.15, x + 0.15, z + 0.15, 'lamp', 3.8);
    s.y1 = y + 3.8;
  }

  // in the water (inside the suburb's fences; outside them you can't get to it)
  inWater(x, z, y) {
    return y < WATER_Y + 0.2 && z > WEST.z0 - VERGE && z < WEST.z1 + VERGE && Math.abs(x - riverX(z)) < WATER_HW + 0.5;
  }

  // over the gap where the bridge is out (also: nobody's sent through it, police or relay)
  overGap(x, z) {
    const o = this.out;
    return !!o && Math.abs(x - riverX(o.z)) < GAP && Math.abs(z - o.z) < o.hw + 2;
  }

  // back on the side you came from (heading west: you came from the east): on Mill Rd, a way back
  // from the bridge; anywhere else, on the bank beside where you went in
  respawn(vx, x, z) {
    const o = this.out;
    if (o && Math.abs(z - o.z) < o.hw + 12) return vx < 0 ? this.eastSide : this.westSide;
    const zz = Math.max(WEST.z0 + 8, Math.min(WEST.z1 - 8, z)), c = riverX(zz);
    return vx < 0 ? { x: c + TOP_HW + 6, z: zz, facing: Math.PI / 2 } : { x: c - TOP_HW - 6, z: zz, facing: -Math.PI / 2 };
  }

  drawMap(ctx, tx, tz, k) {
    ctx.strokeStyle = '#4a86b8';
    ctx.lineWidth = 2 * WATER_HW * k;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let z = ZS, n = 0; z <= ZN; z += 8, n++) {
      if (n) ctx.lineTo(tx(riverX(z)), tz(z));
      else ctx.moveTo(tx(riverX(z)), tz(z));
    }
    ctx.stroke();
  }

  // (after the streets: the gap in Mill Rd)
  drawGap(ctx, tx, tz, k) {
    const o = this.out;
    if (!o) return;
    const c = riverX(o.z);
    ctx.fillStyle = '#4a86b8';
    ctx.fillRect(tx(c + GAP), tz(o.z + o.hw + 1), 2 * GAP * k, 2 * (o.hw + 1) * k);
  }
}

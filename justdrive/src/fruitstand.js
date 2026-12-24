// A fruit stand on a pavement in town, the one every car chase drives through: a table under a
// striped awning, crates of fruit tipped toward the street. Touch it and it goes everywhere (its
// solid's smash: main.js throws the pieces from pieces() and scores a Fruit Salad). It's back for
// each new run, and somewhere else each time the game loads (pickSpot).

import * as THREE from 'three';
import { heightAt, CURB } from './city.js';
import { EDGES, KIND, at } from './roads.js';

const W = 3.4, D = 1.5; // the table: wide along the street, deep across the pavement
const TABLE_H = 0.85, AWN_H = 2.3;
const HW = W / 2 + 0.1, HD = D / 2 + 0.15;
const OUT = 1.35; // the table's middle this far onto the pavement from the kerb
const CORNER = 16; // and at least this far along the street from either end

// somewhere for it: on the pavement of a street within reach of (cx, cz) (where the runs start),
// clear of the corners, in front of a building rather than inside one, on level enough ground, and
// with nothing else in the way (a lamp post, a tree, a signal); anywhere in town if nowhere near
export function pickSpot(city, cx, cz, reach = 650, rand = Math.random) {
  const streets = EDGES.filter((e) => e.kind === KIND.street && e.len > CORNER * 2 + W);
  const near = [];
  const c = { x: 0, z: 0, fx: 0, fz: 1 };
  for (let tries = 0; tries < 600; tries++) {
    const e = streets[Math.floor(rand() * streets.length)];
    if (!e) break;
    const s = CORNER + rand() * (e.len - CORNER * 2);
    at(e, s, c);
    if (tries < 400 && Math.hypot(c.x - cx, c.z - cz) > reach) continue;
    const sg = rand() < 0.5 ? -1 : 1;
    const nx = -c.fz * sg, nz = c.fx * sg; // (out across the pavement, away from the street)
    const off = e.hw + OUT, x = c.x + nx * off, z = c.z + nz * off;
    if (!city.onBlock(x, z) || city.areaAt(x, z) || city.isPaved(x, z)) continue;
    // (the pavement goes back to its posts, and there's no building in the way)
    if (!city.onBlock(x + nx * HD, z + nz * HD) || city.insideBuilding(x, z, HD + 0.2) || city.insideBuilding(x + nx * HD, z + nz * HD, 0.3)) continue;
    // (level: no more than a few centimetres' fall along the table)
    if (Math.abs(heightAt(x + c.fx * HW, z + c.fz * HW) - heightAt(x - c.fx * HW, z - c.fz * HW)) > 0.3) continue;
    const r = HW + 1.5;
    const clear = city.solidsNear(x, z, 5, near).every((q) => q.kind === 'building' || q.x1 < x - r || q.x0 > x + r || q.z1 < z - r || q.z0 > z + r);
    if (!clear) continue;
    // (turned so its local -z, the front, faces the street)
    return { x, z, rot: Math.atan2(nx, nz) };
  }
  return null;
}

const lambert = (color) => new THREE.MeshLambertMaterial({ color });
const WOOD = lambert(0x9a6b3f), CRATE = lambert(0xc89a5c), POST = lambert(0x6d6f73);
const RED = lambert(0xd8342c), WHITE = lambert(0xf4f1e8);
// the fruit: a shape and a colour each
const FRUIT = [
  { geo: new THREE.IcosahedronGeometry(0.09, 0), mat: lambert(0xd42a20) }, // apples
  { geo: new THREE.IcosahedronGeometry(0.09, 0), mat: lambert(0xf28c1c) }, // oranges
  { geo: new THREE.IcosahedronGeometry(0.07, 0), mat: lambert(0x9bd13a) }, // limes
  { geo: new THREE.BoxGeometry(0.26, 0.06, 0.07), mat: lambert(0xf5d33a) }, // bananas
  { geo: new THREE.IcosahedronGeometry(0.2, 0).scale(1, 0.85, 1.25), mat: lambert(0x2f7d32) }, // watermelons
];
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), E = new THREE.Euler();

export class FruitStand {
  // (x, z): the middle of the table; rot: which way it's turned (0: the street's toward -z)
  constructor(scene, city, { x, z, rot = 0 }) {
    const y = heightAt(x, z) + CURB;
    this.x = x;
    this.y = y;
    this.z = z;
    const g = (this.group = new THREE.Group());
    g.position.set(x, y, z);
    g.rotation.y = rot;
    scene.add(g);
    const box = (w, h, d, mat, px, py, pz, ry = 0, rx = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(px, py, pz);
      m.rotation.set(rx, ry, 0);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    // the table and its legs
    box(W, 0.08, D, WOOD, 0, TABLE_H, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.08, TABLE_H, 0.08, WOOD, sx * (W / 2 - 0.1), TABLE_H / 2, sz * (D / 2 - 0.1));
    // the awning: four posts, and red and white stripes sloping down toward the street
    for (const sx of [-1, 1]) {
      box(0.06, AWN_H, 0.06, POST, sx * (W / 2 + 0.05), AWN_H / 2, D / 2);
      box(0.06, AWN_H - 0.3, 0.06, POST, sx * (W / 2 + 0.05), (AWN_H - 0.3) / 2, -D / 2 - 0.3);
    }
    const STRIPES = 8, sw = (W + 0.4) / STRIPES;
    for (let k = 0; k < STRIPES; k++) box(sw, 0.04, D + 0.7, k % 2 ? WHITE : RED, -W / 2 - 0.2 + sw * (k + 0.5), AWN_H - 0.15, -0.15, 0, -0.2);
    // three crates tipped toward the street, each heaped with one fruit, and watermelons along the front
    const heaps = [];
    [-1.1, 0, 1.1].forEach((cx, k) => {
      box(0.95, 0.28, 0.75, CRATE, cx, TABLE_H + 0.18, 0.15, 0, -0.25);
      for (let n = 0; n < 12; n++) heaps.push({ kind: [0, 1, 3][k], x: cx + ((n % 4) - 1.5) * 0.2, y: TABLE_H + 0.36 + Math.floor(n / 4) * 0.06, z: 0.15 + (Math.floor(n / 4) - 1) * 0.18 });
    });
    for (let n = 0; n < 5; n++) heaps.push({ kind: 4, x: -1.4 + n * 0.7, y: TABLE_H + 0.2, z: -D / 2 + 0.25 });
    for (let n = 0; n < 8; n++) heaps.push({ kind: 2, x: -1.6 + n * 0.45, y: TABLE_H + 0.1, z: D / 2 - 0.15 });
    // (each fruit an instance: five draw calls for the lot)
    this.fruit = FRUIT.map(({ geo, mat }, kind) => {
      const at = heaps.filter((h) => h.kind === kind);
      const im = new THREE.InstancedMesh(geo, mat, at.length);
      at.forEach((h, n) => im.setMatrixAt(n, M.compose(P.set(h.x, h.y, h.z), Q.setFromEuler(E.set(h.x * 7, h.z * 11, n)), S)));
      im.castShadow = true;
      g.add(im);
      return { im, at };
    });
    // you can't stand on it, but you can drive through it: it smashes
    // (its footprint, out to the awning's front edge: HW along the street, HD across it, round a
    // middle a little toward the street from the table's)
    const s = (this.solid = city.addSolidRotated(x - Math.sin(rot) * 0.15, z - Math.cos(rot) * 0.15, HW, HD, rot, 'barrier', 2.4));
    s.y0 = y - 0.5;
    s.y1 = y + AWN_H;
    s.smash = {
      kind: 'fruit', x, y: y + TABLE_H, z,
      hit: () => {
        s.down = true;
        this.update(null);
      },
    };
  }

  // the stand's pieces where they stood, for main.js to throw: the table, crates and awning, and
  // a good handful of the fruit (not all of it: there'd be too many bits to keep track of)
  pieces() {
    this.group.updateMatrixWorld(true);
    const out = this.group.children.filter((m) => !m.isInstancedMesh && m.geometry.parameters.width > 0.3);
    for (const { im, at } of this.fruit) {
      for (let n = 0; n < at.length; n += 3) {
        const m = new THREE.Mesh(im.geometry, im.material);
        im.getMatrixAt(n, M);
        M.premultiply(this.group.matrixWorld).decompose(m.position, m.quaternion, m.scale);
        m.updateMatrixWorld();
        out.push(m);
      }
    }
    return out;
  }

  // back up, for a new run
  reset() {
    this.solid.down = false;
    this.group.visible = true;
  }

  // (only drawn when you're near enough to make it out: it's a lot of small parts)
  update(at) {
    this.group.visible = !this.solid.down && (!at || Math.hypot(at.x - this.x, at.z - this.z) < 220);
  }
}

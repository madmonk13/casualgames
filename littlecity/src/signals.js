// Traffic lights. Every intersection runs the same cycle: north-south green, amber, all red,
// then east-west green, amber, all red, offset per intersection so they don't all change at
// once. Each street coming into an intersection has a signal on a pole at the kerb just before
// it, facing the oncoming drivers. The lamps are three instanced meshes (red, amber, green), so
// all of them cost three draw calls, and are recoloured only when a phase changes. Traffic
// obeys them (see traffic.js); you and the police don't have to.

import * as THREE from 'three';
import { BLOCKS, streetAt, ROAD_W, LANE_W, CURB, heightAt, highwayRampAt } from './city.js';
import { hash2 } from './rng.js';

const GREEN = 9; // seconds of green each way...
const AMBER = 2.5; // ...then amber...
const ALL_RED = 1.5; // ...then red both ways for a moment
export const CYCLE = 2 * (GREEN + AMBER + ALL_RED);
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // +x, +z, -x, -z (as in traffic.js)
const POLE_H = 4.2;

const LIT = [new THREE.Color(0xff3020), new THREE.Color(0xffb020), new THREE.Color(0x30ff70)];
const DARK = [new THREE.Color(0x3a1210), new THREE.Color(0x3a2a10), new THREE.Color(0x10301a)];

export class Signals {
  constructor(scene, city) {
    this.heads = []; // { i, j, d } one per street coming into an intersection
    this.phases = new Map(); // "i,j" -> last phase drawn, so lamps only change when it does
    for (let i = 0; i <= BLOCKS; i++) {
      for (let j = 0; j <= BLOCKS; j++) {
        for (let d = 0; d < 4; d++) {
          // traffic heading d into (i, j) comes from the neighbour behind it
          const [fx, fz] = DIRS[d];
          const bi = i - fx, bj = j - fz;
          if (bi < 0 || bj < 0 || bi > BLOCKS || bj > BLOCKS) continue;
          this.heads.push({ i, j, d });
        }
      }
    }

    const poleGeo = new THREE.CylinderGeometry(0.1, 0.12, POLE_H, 6).translate(0, POLE_H / 2, 0);
    const boxGeo = new THREE.BoxGeometry(0.6, 1.75, 0.36).translate(0, POLE_H + 0.6, 0);
    const lampGeo = new THREE.CircleGeometry(0.2, 12);
    const n = this.heads.length;
    this.poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: 0x3b4048 }), n);
    this.boxes = new THREE.InstancedMesh(boxGeo, new THREE.MeshLambertMaterial({ color: 0x23262e }), n);
    // red at the top, amber, green at the bottom; unlit (MeshBasic) so they glow day and night
    this.lamps = [0, 1, 2].map(() => new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), n));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    const UP = new THREE.Vector3(0, 1, 0);
    const corner = ROAD_W / 2 + 1.0; // on the pavement, just round the kerb
    this.heads.forEach((h, k) => {
      const [fx, fz] = DIRS[h.d];
      const rx = -fz, rz = fx; // drivers' right
      // before the intersection, on the right-hand corner, facing back at the drivers
      const x = streetAt(h.i) - fx * corner + rx * corner, z = streetAt(h.j) - fz * corner + rz * corner;
      const y = heightAt(x, z) + CURB;
      q.setFromAxisAngle(UP, Math.atan2(-fx, -fz));
      m.compose(p.set(x, y, z), q, one);
      this.poles.setMatrixAt(k, m);
      this.boxes.setMatrixAt(k, m);
      for (let c = 0; c < 3; c++) {
        // the lamp faces sit on the box's front face (its local +z, which points at the drivers)
        m.compose(p.set(x - fx * 0.22, y + POLE_H + 1.15 - c * 0.55, z - fz * 0.22), q, one); // 4 cm proud of the box
        this.lamps[c].setMatrixAt(k, m);
        this.lamps[c].setColorAt(k, DARK[c]);
      }
      // (a pole that would stand on the highway's ramp isn't put up; its lights still run)
      if (highwayRampAt(x, z)) {
        m.makeScale(0, 0, 0);
        for (const im of [this.poles, this.boxes, ...this.lamps]) im.setMatrixAt(k, m);
        return;
      }
      const solid = city.addSolid(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 'lamp', POLE_H);
      // hit hard, it goes over (the lights keep cycling for the traffic all the same)
      city.addKnock(solid, [this.poles, this.boxes, ...this.lamps].map((im) => ({ im, k })), x, y, z);
    });
    for (const im of [this.poles, this.boxes]) {
      im.castShadow = true;
      scene.add(im);
    }
    for (const im of this.lamps) scene.add(im);
    this.update(0);
  }

  // The light shown to traffic heading d into intersection (i, j): 'green', 'amber' or 'red'
  state(i, j, d, clock) {
    const t = (clock + hash2(i, j, 91) * CYCLE) % CYCLE;
    // the first half of the cycle is the north-south street's turn (d 1 and 3), the second the east-west one's
    const ns = d % 2 === 1;
    const u = ns ? t : (t + CYCLE / 2) % CYCLE;
    if (u < GREEN) return 'green';
    if (u < GREEN + AMBER) return 'amber';
    return 'red';
  }

  update(clock) {
    // (a few times a second is plenty)
    if (Math.abs(clock - this.drawn) < 0.1) return;
    this.drawn = clock;
    let changed = false;
    this.heads.forEach((h, k) => {
      const s = this.state(h.i, h.j, h.d, clock);
      const key = `${h.i},${h.j},${h.d}`;
      if (this.phases.get(key) === s) return;
      this.phases.set(key, s);
      const on = s === 'red' ? 0 : s === 'amber' ? 1 : 2;
      for (let c = 0; c < 3; c++) this.lamps[c].setColorAt(k, c === on ? LIT[c] : DARK[c]);
      changed = true;
    });
    if (changed) for (const im of this.lamps) im.instanceColor.needsUpdate = true;
  }
}

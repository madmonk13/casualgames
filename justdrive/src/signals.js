// Traffic lights, at every intersection of three or more streets (roads.js marks them). The
// streets coming in are split into two groups by the way they point (those near enough in line
// share a phase), and the lights run the first group's green, amber, all red, then the second's,
// offset per intersection so they don't all change at once. Each street coming in has a signal on
// a pole at its right-hand kerb by the stop line, facing the drivers. The lamps are three
// instanced meshes (red, amber, green), so all of them cost three draw calls, and are recoloured
// only when a phase changes. Traffic obeys them (see traffic.js); you and the police don't have to.

import * as THREE from 'three';
import { CURB, heightAt } from './city.js';
import { NODES, leaving, at } from './roads.js';
import { hash1 } from './rng.js';

const GREEN = 9; // seconds of green each way...
const AMBER = 2.5; // ...then amber...
const ALL_RED = 1.5; // ...then red both ways for a moment
export const CYCLE = 2 * (GREEN + AMBER + ALL_RED);
const POLE_H = 4.2;

const LIT = [new THREE.Color(0xff3020), new THREE.Color(0xffb020), new THREE.Color(0x30ff70)];
const DARK = [new THREE.Color(0x3a1210), new THREE.Color(0x3a2a10), new THREE.Color(0x10301a)];

export class Signals {
  constructor(scene, city) {
    this.heads = []; // { n (node id), e, end, g } one per street coming into a signalled intersection
    this.groups = new Map(); // "node,edge,end" -> 0 or 1, the phase that approach belongs to
    this.phases = [];
    for (const n of NODES) {
      if (!n.signal) continue;
      // group the approaches: the first one's axis is group 0, anything near in line with it too
      const legs = n.ends.map(({ e, end }) => ({ e, end, d: leaving(e, end) }));
      const ref = legs[0].d;
      for (const L of legs) {
        const g = Math.abs(L.d.x * ref.x + L.d.z * ref.z) > 0.7 ? 0 : 1;
        this.groups.set(`${n.id},${L.e.id},${L.end}`, g);
        // (only a street with lanes coming in gets a signal)
        const inLanes = L.end === 0 ? L.e.r : L.e.f;
        if (inLanes) this.heads.push({ n: n.id, e: L.e, end: L.end, g, d: L.d });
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
    const pt = { x: 0, z: 0, fx: 0, fz: 1 };
    this.heads.forEach((h, k) => {
      // the stop line: where the street's lanes stop short of the node; traffic arrives heading -d
      const s = h.end === 0 ? h.e.clear[0] : h.e.len - h.e.clear[1];
      at(h.e, s, pt);
      const fx = -h.d.x, fz = -h.d.z; // the way the drivers are heading
      const rx = -fz, rz = fx; // their right
      // on the pavement, just past the kerb; where the corner's kerb curves away there, further
      // out and further back from the junction, to the first spot that is pavement
      let x = pt.x + rx * (h.e.hw + 1.0) + fx * 0.5, z = pt.z + rz * (h.e.hw + 1.0) + fz * 0.5;
      let found = false;
      search: for (let back = 0.5; back > -12; back -= 1.5) {
        for (let out = 1.0; out <= 4.0; out += 0.75) {
          const cx = pt.x + rx * (h.e.hw + out) + fx * back, cz = pt.z + rz * (h.e.hw + out) + fz * back;
          if (city.onBlock(cx, cz) && !city.isPaved(cx, cz) && !city.insideBuilding(cx, cz, 0.5) && !city.crowded(cx, cz, 1.2)) {
            x = cx;
            z = cz;
            found = true;
            break search;
          }
        }
      }
      const y = heightAt(x, z) + CURB;
      q.setFromAxisAngle(UP, Math.atan2(-fx, -fz));
      m.compose(p.set(x, y, z), q, one);
      this.poles.setMatrixAt(k, m);
      this.boxes.setMatrixAt(k, m);
      for (let c = 0; c < 3; c++) {
        // the lamp faces sit on the box's front face (its local +z, which points at the drivers)
        m.compose(p.set(x - fx * 0.22, y + POLE_H + 1.15 - c * 0.55, z - fz * 0.22), q, one);
        this.lamps[c].setMatrixAt(k, m);
        this.lamps[c].setColorAt(k, DARK[c]);
      }
      // (a pole that would stand inside a building, or out in the road where there's no pavement
      // near, isn't put up; its lights still run)
      if (!found || city.insideBuilding(x, z, 0.3)) {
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

  // The light shown to traffic coming into node n along edge e (arriving at its end `end`):
  // 'green', 'amber' or 'red' ('green' where there are no lights)
  state(n, e, end, clock) {
    const g = this.groups.get(`${n},${e.id},${end}`);
    if (g === undefined) return 'green';
    const t = (clock + hash1(n, 91) * CYCLE) % CYCLE;
    const u = g === 0 ? t : (t + CYCLE / 2) % CYCLE;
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
      const s = this.state(h.n, h.e, h.end, clock);
      if (this.phases[k] === s) return;
      this.phases[k] = s;
      const on = s === 'red' ? 0 : s === 'amber' ? 1 : 2;
      for (let c = 0; c < 3; c++) this.lamps[c].setColorAt(k, c === on ? LIT[c] : DARK[c]);
      changed = true;
    });
    if (changed) for (const im of this.lamps) im.instanceColor.needsUpdate = true;
  }
}

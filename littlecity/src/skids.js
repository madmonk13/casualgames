// Skid marks: dark strips left on the road behind the rear wheels while the car slides or brakes
// hard. They live in one fixed pool of quads (one mesh, one draw call), reused oldest first, so
// a long session never costs more than a short one.

import * as THREE from 'three';

const COUNT = 500; // strips in the pool
const STEP = 0.35; // a new strip every this many metres of travel
const LIFT = 0.07; // above the road (and clear of the paint at 0.04)
// (where the rear wheels are, and how wide: the car's handling says, car.handling)

export class Skids {
  constructor(scene) {
    this.pos = new Float32Array(COUNT * 4 * 3);
    const idx = new Uint16Array(COUNT * 6);
    for (let q = 0; q < COUNT; q++) idx.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x15161a, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; // the strips are all over town
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.next = 0;
    this.last = [null, null]; // where each rear wheel's current mark got to
  }

  clear() {
    this.pos.fill(0);
    this.geo.attributes.position.needsUpdate = true;
    this.last = [null, null];
  }

  // car: the Car; on: is it skidding right now?
  update(car, city, on) {
    if (!on) {
      this.last[0] = this.last[1] = null;
      return;
    }
    const fx = Math.sin(car.facing), fz = Math.cos(car.facing), rx = -fz, rz = fx;
    const { rear, track, tyre } = car.handling;
    let changed = false;
    for (let k = 0; k < (track > 0 ? 2 : 1); k++) {
      const side = k ? 1 : -1;
      const x = car.pos.x - fx * rear + rx * side * track, z = car.pos.z - fz * rear + rz * side * track;
      const prev = this.last[k];
      if (!prev) {
        this.last[k] = [x, z];
        continue;
      }
      const dx = x - prev[0], dz = z - prev[1], d = Math.hypot(dx, dz);
      if (d < STEP) continue;
      // a strip from where the mark got to, to here
      const nx = (-dz / d) * (tyre / 2), nz = (dx / d) * (tyre / 2);
      const y0 = city.surfaceAt(prev[0], prev[1], car.pos.y) + LIFT, y1 = city.surfaceAt(x, z, car.pos.y) + LIFT;
      this.pos.set([prev[0] - nx, y0, prev[1] - nz, prev[0] + nx, y0, prev[1] + nz, x + nx, y1, z + nz, x - nx, y1, z - nz], this.next * 12);
      this.next = (this.next + 1) % COUNT;
      this.last[k] = [x, z];
      changed = true;
    }
    if (changed) this.geo.attributes.position.needsUpdate = true;
  }
}

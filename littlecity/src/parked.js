// Maple Grove's parked cars: drawn as instances of a few types (cheap, however many there are),
// but each one is a car that can be knocked about like the traffic (bump.js): hit one and it
// slides and spins off by the two masses, into the next one along if it's in the way, denting as
// it goes; its alarm goes off. Only the ones that have been hit are redrawn, and only while
// they're moving.

import * as THREE from 'three';
import { bump, settle, WRECK } from './bump.js';
import { vehicleParts, buildVehicle, randomPaint } from './vehicles.js';
import { mulberry32 } from './rng.js';

const GRIME = new THREE.Color(0x3b3833), TINT = new THREE.Color();
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

export class ParkedCars {
  // list: [{ x, z, rot, type }]; group: what they're drawn in (shown only when the suburb is);
  // ground(x, z): the height they stand at there
  constructor(list, group, ground) {
    // (no two in the same space: one's dropped if two lots happen to put a car on the same spot)
    list = list.filter((it, i) => !list.some((o, j) => j < i && Math.hypot(o.x - it.x, o.z - it.z) < 2));
    this.group = group;
    this.ground = ground;
    this.cars = [];
    this.moving = new Set();
    const r = mulberry32(7);
    const c = new THREE.Color();
    for (const type of new Set(list.map((it) => it.type))) {
      const these = list.filter((it) => it.type === type);
      const { parts, mats } = vehicleParts(type);
      const spec = buildVehicle.spec(type);
      const ims = [];
      let paintIm = null;
      for (const [key, geo] of Object.entries(parts)) {
        if (key === 'glow' || key === 'blinkL' || key === 'blinkR' || !geo) continue;
        const mat = key === 'paint' ? new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, vertexColors: true }) : mats[key];
        const im = new THREE.InstancedMesh(geo, mat, these.length);
        im.castShadow = key === 'paint';
        ims.push(im);
        if (key === 'paint') paintIm = im;
        group.add(im);
      }
      these.forEach((it, k) => {
        const paint = c.setHex(randomPaint(r, type)).clone();
        const self = this;
        const car = {
          home: { x: it.x, z: it.z },
          parked: true, owner: this, type, spec, k, ims, paintIm, paint,
          x: it.x, z: it.z, yaw0: it.rot, ox: 0, oz: 0, kx: 0, kz: 0, kspin: 0, kyaw: 0, oyaw: 0,
          vx: 0, vz: 0, speed: 0, stun: 0, touch: 0, honked: 0, dmg: 0,
          box: { x: it.x, z: it.z, hw: spec.W / 2, hl: spec.L / 2, rot: it.rot },
          // (the bits of a traffic car's group the physics looks at: whether it's in play, and its height)
          group: { get visible() { return self.group.visible; }, position: { y: ground(it.x, it.z) } },
        };
        this.cars.push(car);
        this.draw(car);
      });
      for (const im of ims) im.computeBoundingSphere();
    }
  }

  // put car's instances where it is now (crumpled by its dents), and its paint as dented
  draw(car) {
    const k = Math.min(1, car.dmg / WRECK);
    car.group.position.y = this.ground(car.x, car.z);
    M.compose(P.set(car.x, car.group.position.y, car.z), Q.setFromAxisAngle(UP, car.yaw0 + car.kyaw), S.set(1 - 0.03 * k, 1 - 0.06 * k, 1 - 0.07 * k));
    for (const im of car.ims) {
      im.setMatrixAt(car.k, M);
      im.instanceMatrix.needsUpdate = true;
    }
    if (car.paintIm) {
      car.paintIm.setColorAt(car.k, TINT.copy(car.paint).lerp(GRIME, 0.45 * k));
      car.paintIm.instanceColor.needsUpdate = true;
    }
  }

  // the player (or a cop) shoved car: it slides off, and its alarm goes off
  shove(car, dx, dz, vel, mass, by = 1, at = null) {
    const moved = bump(car, dx, dz, vel, mass, by, at);
    this.moved(car);
    if (car.honked <= 0 && this.honks) {
      this.honks.push(car);
      car.honked = 4;
    }
    return moved;
  }

  // car's been knocked (by you, or by something knocked into it): keep it moving till it stops
  moved(car) {
    this.moving.add(car);
  }

  // a dent: redrawn
  scar(car) {
    this.draw(car);
  }

  // all back where they were parked, undented (a new run)
  reset() {
    for (const car of this.cars) {
      if (!car.dmg && car.x === car.home.x && car.z === car.home.z && !car.kyaw) continue;
      Object.assign(car, { x: car.home.x, z: car.home.z, ox: 0, oz: 0, kx: 0, kz: 0, kspin: 0, kyaw: 0, oyaw: 0, touch: 0, honked: 0, dmg: 0, wrecked: false, stun: 0 });
      Object.assign(car.box, { x: car.x, z: car.z, rot: car.yaw0 });
      this.draw(car);
    }
    this.moving.clear();
  }

  update(dt) {
    for (const car of this.moving) {
      car.honked = Math.max(0, car.honked - dt);
      settle(car, dt);
      car.box.rot = car.yaw0 + car.kyaw;
      this.draw(car);
      if (!car.kx && !car.kz && !car.kspin && car.touch <= 0 && car.honked <= 0) this.moving.delete(car);
    }
  }
}

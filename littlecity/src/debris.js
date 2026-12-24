// Bits knocked off things: off the player's car (a wing mirror, a bumper, the spoiler), or the
// bricks of a chimney, a fruit stand. A copy of the part tumbles off from where it was, bounces and skids to a
// stop, and lies there a while before it's cleared away. A few dozen at most, so they cost next
// to nothing.

import * as THREE from 'three';

const GRAVITY = 14;
const LIE = 20; // s a part lies in the road
const MAX = 50; // (the oldest goes when there'd be more: a smashed fruit stand is about 30 on its own)
const BOX = new THREE.Box3(), C = new THREE.Vector3(), SZ = new THREE.Vector3(), M = new THREE.Matrix4(), DQ = new THREE.Quaternion(), E = new THREE.Euler();

export class Debris {
  constructor(scene) {
    this.scene = scene;
    this.bits = [];
  }

  // part: an Object3D on the car, still in place; vel: the car's velocity
  throw(part, vel) {
    part.updateWorldMatrix(true, true);
    BOX.setFromObject(part);
    if (BOX.isEmpty()) return;
    BOX.getCenter(C);
    BOX.getSize(SZ);
    const holder = new THREE.Group();
    holder.position.copy(C);
    part.getWorldQuaternion(holder.quaternion);
    holder.updateMatrixWorld();
    const copy = part.clone(); // (sharing the car's geometry and materials)
    M.copy(holder.matrixWorld).invert().multiply(part.matrixWorld);
    M.decompose(copy.position, copy.quaternion, copy.scale);
    copy.visible = true;
    copy.traverse((m) => {
      if (m.isMesh) {
        m.visible = true;
        m.castShadow = true;
      }
    });
    holder.add(copy);
    this.scene.add(holder);
    const r = () => Math.random() - 0.5;
    this.bits.push({
      holder,
      vx: vel.x * 0.75 + r() * 3, vy: 2 + Math.random() * 3, vz: vel.z * 0.75 + r() * 3, // (vel: { x, z })
      spin: new THREE.Vector3(r() * 14, r() * 10, r() * 14),
      half: Math.max(0.03, Math.min(SZ.x, SZ.y, SZ.z) / 2),
      life: LIE,
      resting: false,
    });
    if (this.bits.length > MAX) this.remove(this.bits[0]);
  }

  remove(bit) {
    this.scene.remove(bit.holder);
    this.bits.splice(this.bits.indexOf(bit), 1);
  }

  // groundAt(x, z, y): the surface under a point
  update(dt, groundAt) {
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i], h = b.holder, p = h.position;
      b.life -= dt;
      if (b.life <= 0) {
        this.remove(b);
        continue;
      }
      if (b.resting) continue;
      b.vy -= GRAVITY * dt;
      p.x += b.vx * dt;
      p.y += b.vy * dt;
      p.z += b.vz * dt;
      DQ.setFromEuler(E.set(b.spin.x * dt, b.spin.y * dt, b.spin.z * dt));
      h.quaternion.premultiply(DQ);
      const g = groundAt(p.x, p.z, p.y + 0.5);
      if (p.y - b.half < g) {
        // a bounce, and the road drags it (and its tumble) down
        p.y = g + b.half;
        b.vy = Math.abs(b.vy) > 1.5 ? -b.vy * 0.3 : 0;
        b.vx *= 0.55;
        b.vz *= 0.55;
        b.spin.multiplyScalar(0.5);
        if (!b.vy && Math.hypot(b.vx, b.vz) < 0.3) {
          // settle flat-ish: keep its heading, lose the tilt
          E.setFromQuaternion(h.quaternion, 'YXZ');
          h.quaternion.setFromEuler(E.set(Math.round(E.x / Math.PI) * Math.PI, E.y, Math.round(E.z / Math.PI) * Math.PI, 'YXZ'));
          b.resting = true;
        }
      }
    }
  }

  clear() {
    for (const b of this.bits) this.scene.remove(b.holder);
    this.bits.length = 0;
  }
}

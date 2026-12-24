// An easter egg on the Maple Grove school's pitch: a big soccer ball you can shove about with the
// car. It rolls (and slows) on the grass, bounces off the posts, the sides of the nets and the edge
// of the track round the pitch, and when it rolls over a goal line between the posts, it's a goal.
// It sits in the suburb's group, so it shows when the suburb does. Flat: it rolls, never flies.

import * as THREE from 'three';

const R = 0.6; // its radius: a giant ball, to read next to a car
const ROLL = 0.55; // per second it loses this much of its speed, rolling on the grass
const KICK = 1.5; // how much of the speed you hit it with it takes (more than all: it's light)
const BOUNCE = 0.6; // and keeps this much off a post or the edge
const MAX = 32; // m/s, at most
const POST = 0.15; // the posts' radius (they're 0.2 m square)
const RESET = 3; // seconds after a goal (or out in the net) before it's back on the spot

// a ball of 80 faces, black round the 12 points of the icosahedron it's made from, white between
function ballGeometry() {
  const base = new THREE.IcosahedronGeometry(1, 0).getAttribute('position');
  const tips = [];
  for (let i = 0; i < base.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(base, i);
    if (!tips.some((t) => t.distanceTo(v) < 1e-3)) tips.push(v);
  }
  const g = new THREE.IcosahedronGeometry(R, 1);
  const pos = g.getAttribute('position'), col = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let f = 0; f < pos.count; f += 3) {
    a.fromBufferAttribute(pos, f);
    b.fromBufferAttribute(pos, f + 1);
    c.fromBufferAttribute(pos, f + 2);
    const mid = a.add(b).add(c).normalize();
    const dark = tips.some((t) => t.dot(mid) > 0.9); // (the 5 faces round each point: a pentagon)
    const k = dark ? 0.1 : 0.96;
    for (let i = 0; i < 3; i++) col.push(k, k, k);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export class Ball {
  // field: suburb.field; parent: the suburb's group
  constructor(parent, field) {
    this.f = field;
    this.mesh = new THREE.Mesh(ballGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    this.mesh.castShadow = true;
    parent.add(this.mesh);
    this.vel = new THREE.Vector2();
    this.axis = new THREE.Vector3();
    this.q = new THREE.Quaternion();
    this.reset();
  }

  reset() {
    const f = this.f;
    this.x = f.mx;
    this.z = f.mz;
    this.vel.set(0, 0);
    this.scored = 0; // counting down to the reset after a goal
    this.place();
  }

  get y() {
    return this.f.y + R;
  }

  place() {
    this.mesh.position.set(this.x, this.y, this.z);
  }

  // box: the car's { x, z, hw, hl, rot }; carY its height; vel its velocity. Returns
  // { kicked: speed } when the car hit it, { goal: true } when it went in, or null.
  update(dt, box, carY, vel) {
    const f = this.f;
    let out = null;
    if (this.scored > 0) {
      this.scored -= dt;
      if (this.scored <= 0) this.reset();
    }
    // the car: push it out of the car's box, and give it the car's speed into it (and then some)
    if (Math.abs(carY - f.y) < 1.6 && Math.abs(box.x - this.x) < 6 && Math.abs(box.z - this.z) < 6) {
      const s = Math.sin(box.rot), c = Math.cos(box.rot);
      const dx = this.x - box.x, dz = this.z - box.z;
      const across = dx * c - dz * s, along = dx * s + dz * c;
      const ca = Math.max(-box.hw, Math.min(box.hw, across)), cl = Math.max(-box.hl, Math.min(box.hl, along));
      let nA = across - ca, nL = along - cl, d = Math.hypot(nA, nL);
      if (d < R) {
        if (d < 1e-4) {
          // its middle's inside the box: out the nearest side
          const ea = box.hw - Math.abs(across), el = box.hl - Math.abs(along);
          if (ea < el) [nA, nL] = [Math.sign(across) || 1, 0];
          else [nA, nL] = [0, Math.sign(along) || 1];
          d = 0;
        } else {
          nA /= d;
          nL /= d;
        }
        // back to world: across is (c, -s), along is (s, c)
        const nx = nA * c + nL * s, nz = -nA * s + nL * c;
        const push = R - d + (d === 0 ? Math.min(box.hw, box.hl) : 0);
        this.x += nx * push;
        this.z += nz * push;
        const closing = (vel.x - this.vel.x) * nx + (vel.z - this.vel.y) * nz;
        if (closing > 0) {
          this.vel.x += nx * closing * KICK;
          this.vel.y += nz * closing * KICK;
          out = { kicked: closing };
        }
      }
    }
    const sp = this.vel.length();
    if (sp > MAX) this.vel.multiplyScalar(MAX / sp);
    // roll, and slow down
    const px = this.x, pz = this.z;
    this.x += this.vel.x * dt;
    this.z += this.vel.y * dt;
    this.vel.multiplyScalar(Math.exp(-ROLL * dt));
    if (this.vel.lengthSq() < 0.0025) this.vel.set(0, 0);

    // the goals: posts, the nets' sides and backs, and the line between the posts
    for (const gx of f.goals) {
      const out1 = gx < f.mx ? -1 : 1; // which way's out of the pitch, behind this goal
      for (const pz2 of [f.mz - f.mouth - 0.1, f.mz + f.mouth + 0.1]) this.bounceOff(gx, pz2, POST);
      const behind = (this.x - gx) * out1; // how far past the goal line
      const inMouth = Math.abs(this.z - f.mz) < f.mouth;
      if (behind > -R && behind < f.depth + R) {
        const wasIn = Math.abs(pz - f.mz) < f.mouth;
        if (wasIn && behind > 0) {
          // in the net: kept in by its sides and back
          const lim = f.mouth - R;
          if (Math.abs(this.z - f.mz) > lim) {
            this.z = f.mz + Math.sign(this.z - f.mz) * lim;
            this.vel.y *= -BOUNCE;
          }
          if (behind > f.depth - R) {
            this.x = gx + out1 * (f.depth - R);
            this.vel.x *= -0.2;
          }
        } else if (!wasIn && behind > 0) {
          // outside the net, against its side
          const side = Math.sign(pz - f.mz), edge = f.mz + side * (f.mouth + 0.1);
          if ((this.z - edge) * side < R) {
            this.z = edge + side * R;
            this.vel.y = Math.abs(this.vel.y) * side * BOUNCE;
          }
        }
      }
      // over the line, between the posts: a goal (the whole ball over, as in the rules)
      const before = (px - gx) * out1;
      if (!this.scored && inMouth && before <= R && behind > R) {
        this.scored = RESET;
        out = { goal: true };
      }
    }
    // the edge of the track round the pitch: kept on it
    const x0 = f.x0 - f.edge + R, x1 = f.x1 + f.edge - R, z0 = f.z0 - f.edge + R, z1 = f.z1 + f.edge - R;
    if (this.x < x0 || this.x > x1) {
      this.x = Math.max(x0, Math.min(x1, this.x));
      this.vel.x *= -BOUNCE;
    }
    if (this.z < z0 || this.z > z1) {
      this.z = Math.max(z0, Math.min(z1, this.z));
      this.vel.y *= -BOUNCE;
    }

    // spin with how far it rolled
    const mx = this.x - px, mz = this.z - pz, m = Math.hypot(mx, mz);
    if (m > 1e-5) {
      this.axis.set(mz / m, 0, -mx / m);
      this.q.setFromAxisAngle(this.axis, m / R);
      this.mesh.quaternion.premultiply(this.q);
    }
    this.place();
    return out;
  }

  // off a round post at (x, z) of radius r
  bounceOff(x, z, r) {
    const dx = this.x - x, dz = this.z - z, d = Math.hypot(dx, dz);
    if (d >= R + r || d < 1e-5) return;
    const nx = dx / d, nz = dz / d;
    this.x = x + nx * (R + r);
    this.z = z + nz * (R + r);
    const vn = this.vel.x * nx + this.vel.y * nz;
    if (vn < 0) {
      this.vel.x -= (1 + BOUNCE) * vn * nx;
      this.vel.y -= (1 + BOUNCE) * vn * nz;
    }
  }
}

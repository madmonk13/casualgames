// Roadworks. Each time the game loads, two or three random blocks of street have a lane closed:
// a taper of cones steering traffic out of it, a line of cones along the lane line, striped
// barriers and a flashing arrow board inside. Traffic treats a closed lane as off-limits (it
// changes lane at the intersection before), and no delivery address is left inside one. The
// barriers and arrow boards are solid; the cones aren't: anything that drives into one (you, the
// police, traffic) sends it flying, and it lands on its side where it falls. They're stood back up
// at the start of each run.

import * as THREE from 'three';
import { BLOCKS, streetAt, LANE_W, ROAD_W, heightAt, RAIL_ROW, TUNNEL_STREET } from './city.js';
import { lanePath, laneKey, streetClosed } from './traffic.js';

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const CONE_STEP = 3.5; // metres between cones along the lane line
const TAPER = 12; // the cones fan out across the lane over this far at the start
const KEEP_CLEAR = 70; // no roadworks this close to where you start
const CONE_R = 0.25; // a cone's reach, added to whatever hits it
const CONE_G = 14; // gravity on a flying cone
const CONE_KICK = 1.25; // a cone leaves a little faster than what hit it
const CONE_SLOW = 0.985; // the car loses this share of its speed per cone (a light tap)

export class Construction {
  // start: { x, z } the starting spot, kept clear
  constructor(scene, city, start, count = 2 + Math.floor(Math.random() * 2)) {
    this.scene = scene;
    this.city = city;
    this.closed = new Set(); // laneKey()s of the closed lanes
    this.zones = []; // { x0, z0, x1, z1 } the closed stretches, for keeping addresses out
    const cones = [], barriers = [], boards = [];
    for (let tries = 0; this.zones.length < count && tries < 200; tries++) {
      const i = Math.floor(Math.random() * (BLOCKS + 1)), j = Math.floor(Math.random() * (BLOCKS + 1));
      const d = Math.floor(Math.random() * 4), [fx, fz] = DIRS[d];
      if (i + fx < 0 || j + fz < 0 || i + fx > BLOCKS || j + fz > BLOCKS || streetClosed(i, j, i + fx, j + fz)) continue;
      if (d % 2 === 1 && Math.min(j, j + fz) === RAIL_ROW) continue; // (not across the railway's level crossings)
      if (d % 2 === 0 && i === TUNNEL_STREET) continue; // (nor on the street the Time Trial's circuits use: trial.js)
      const k = Math.random() < 0.7 ? 1 : 0; // mostly the kerb lane
      const lane = lanePath(i, j, d, k);
      const mx = (lane.x0 + lane.x1) / 2, mz = (lane.z0 + lane.z1) / 2;
      if (Math.hypot(mx - start.x, mz - start.z) < KEEP_CLEAR) continue;
      // one closure per block of street, and not on both sides of the same one
      const street = `${Math.min(i, i + fx)},${Math.min(j, j + fz)},${d % 2}`;
      if (this.zones.some((z) => z.street === street)) continue;
      this.closed.add(laneKey(lane));
      const rx = -fz, rz = fx; // traffic's right
      // along the closed lane from a little after its start to a little before its end
      const s0 = 4, s1 = lane.len - 4;
      const at = (s, off) => [lane.x0 + fx * s + rx * off, lane.z0 + fz * s + rz * off];
      // the lane line on the open side of the closed lane, and the far edge of the closed lane
      const inner = k === 1 ? -LANE_W / 2 : LANE_W / 2, outer = k === 1 ? LANE_W / 2 - 0.4 : -LANE_W / 2 + 0.4;
      for (let s = s0; s <= s1; s += CONE_STEP) {
        const t = Math.min(1, (s - s0) / TAPER); // the taper: from the far edge across to the lane line
        cones.push(at(s, outer + (inner - outer) * t));
      }
      for (let s = s0 + TAPER + 4; s < s1 - 3; s += 9) barriers.push({ p: at(s, 0), yaw: Math.atan2(fx, fz) });
      boards.push({ p: at(s0 + 2, outer * 0.2), yaw: Math.atan2(-fx, -fz), right: k === 1 ? -1 : 1 });
      const [ax, az] = at(s0, -LANE_W / 2), [bx, bz] = at(s1, LANE_W / 2);
      this.zones.push({ street, x0: Math.min(ax, bx), z0: Math.min(az, bz), x1: Math.max(ax, bx), z1: Math.max(az, bz) });
    }

    // cones: an orange cone on a black base
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
    this.cones = [];
    this.coneMeshes = [];
    this.addCones(cones);

    // barriers: striped orange and white, alternating
    const bar = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 1.0, 2.2).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0xffffff }), Math.max(1, barriers.length));
    const orange = new THREE.Color(0xff7a1e), white = new THREE.Color(0xf2f2ee);
    bar.count = barriers.length;
    barriers.forEach((b, n) => {
      q.setFromAxisAngle(UP, b.yaw);
      m.compose(p.set(b.p[0], heightAt(b.p[0], b.p[1]), b.p[1]), q, one);
      bar.setMatrixAt(n, m);
      bar.setColorAt(n, n % 2 ? white : orange);
      const hx = Math.abs(Math.sin(b.yaw)) * 1.1 + Math.abs(Math.cos(b.yaw)) * 0.25, hz = Math.abs(Math.cos(b.yaw)) * 1.1 + Math.abs(Math.sin(b.yaw)) * 0.25;
      city.addSolid(b.p[0] - hx, b.p[1] - hz, b.p[0] + hx, b.p[1] + hz, 'barrier', 1);
    });
    bar.castShadow = true;
    scene.add(bar);

    // arrow boards: a trailer-mounted sign facing oncoming traffic, an arrow pointing to the open lane
    this.boards = [];
    for (const b of boards) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.4, 1.4).translate(0, 0.45, 0), new THREE.MeshLambertMaterial({ color: 0xf2c230 })));
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.6, 0.12).translate(0, 1.4, -0.45), new THREE.MeshLambertMaterial({ color: 0x23262e }))); // the post, behind the panel
      g.add(new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.1, 0.12).translate(0, 2.5, -0.3), new THREE.MeshLambertMaterial({ color: 0x1d1f23 })));
      const arrow = new THREE.Mesh(arrowGeometry(b.right).translate(0, 2.5, -0.3 + 0.1), new THREE.MeshBasicMaterial({ color: 0xffc21a, side: THREE.DoubleSide }));
      g.add(arrow);
      g.position.set(b.p[0], heightAt(b.p[0], b.p[1]), b.p[1]);
      g.rotation.y = b.yaw;
      for (const c of g.children) c.castShadow = c !== arrow;
      scene.add(g);
      this.boards.push(arrow);
      city.addSolid(b.p[0] - 1, b.p[1] - 1, b.p[0] + 1, b.p[1] + 1, 'barrier', 2);
    }
  }

  // more cones: each [x, z] on the street, or [x, z, y] standing at height y (up on the highway)
  addCones(list) {
    for (const [x, z, y] of list) this.cones.push({ home: [x, z], homeY: y, x, z, y: 0, vx: 0, vy: 0, vz: 0, q: new THREE.Quaternion(), spin: new THREE.Vector3(), state: 'up', rest: 0 });
    for (const im of this.coneMeshes) {
      this.scene.remove(im);
      im.material.dispose(); // (the geometry's shared: CONE_PARTS)
      im.dispose();
    }
    const n = this.cones.length;
    this.coneMeshes = CONE_PARTS.map(([geo, color]) => {
      const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true }), Math.max(1, n));
      im.count = n;
      im.castShadow = true;
      im.frustumCulled = false; // (they fly about, and the bounds would go stale)
      this.scene.add(im);
      return im;
    });
    this.reset();
  }

  // what a cone lands on: the street, or a deck under it (the highway)
  floor(c) {
    return this.city.surfaceAt(c.x, c.z, c.y + 0.3);
  }

  // is this lane closed?
  isClosed(lane) {
    return this.closed.has(laneKey(lane));
  }

  // is (x, z) inside the roadworks?
  inside(x, z, pad = 2) {
    return this.zones.some((r) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad);
  }

  // stand every cone back up where it was put
  reset() {
    for (const c of this.cones) {
      [c.x, c.z] = c.home;
      c.y = c.homeY ?? heightAt(c.x, c.z);
      c.vx = c.vy = c.vz = 0;
      c.q.identity();
      c.state = 'up';
    }
    this.coneMoved = true;
    this.placeCones();
  }

  placeCones() {
    if (!this.coneMoved) return;
    this.coneMoved = false;
    this.cones.forEach((c, n) => {
      // pivot round the cone's middle while it tumbles; lying down, its side rests on the road
      const lift = c.state === 'up' ? 0 : 0.22;
      CM.compose(CP.set(c.x, c.y + lift, c.z), c.q, ONE).multiply(c.state === 'up' ? ID : CENTRE);
      for (const im of this.coneMeshes) im.setMatrixAt(n, CM);
    });
    for (const im of this.coneMeshes) im.instanceMatrix.needsUpdate = true;
  }

  // movers: things that knock cones over, each { box: { x, z, hw, hl, rot }, vx, vz, car? (a Car,
  // slowed a touch), player? (yours: told what it hit, for the thud) }
  update(clock, dt = 0, movers = []) {
    const on = clock % 1 < 0.6;
    for (const a of this.boards) a.visible = on;
    for (const c of this.cones) {
      if (c.state === 'fly') this.flyCone(c, dt);
      for (const m of movers) {
        if (Math.abs(m.box.x - c.x) > 6 || Math.abs(m.box.z - c.z) > 6) continue;
        const sp = Math.hypot(m.vx, m.vz);
        if (sp < 1.5) continue;
        // into the mover's own frame: across and along it
        const b = m.box, s = Math.sin(b.rot), co = Math.cos(b.rot), dx = c.x - b.x, dz = c.z - b.z;
        const along = dx * s + dz * co, across = dx * co - dz * s;
        if (Math.abs(along) > b.hl + CONE_R || Math.abs(across) > b.hw + CONE_R) continue;
        const my = m.car ? m.car.pos.y : m.y ?? heightAt(b.x, b.z); // (town traffic's always on the street)
        if (Math.abs(c.y - my) > 2.5) continue; // above or below it: the highway and the street under it
        if (c.state === 'fly' && c.y > this.floor(c) + 1.2) continue; // already sailing over it
        this.knock(c, m, sp);
      }
    }
    this.placeCones();
  }

  knock(c, m, sp) {
    const k = CONE_KICK * (0.85 + Math.random() * 0.3);
    // off the front at the car's speed and a bit, fanning out to the side it was hit on
    const side = (Math.random() - 0.5) * 0.5 * sp;
    c.vx = m.vx * k + Math.cos(m.box.rot) * side;
    c.vz = m.vz * k - Math.sin(m.box.rot) * side;
    c.vy = 2.5 + sp * 0.18 + Math.random() * 1.5;
    c.y += 0.05;
    c.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(6 + sp * 0.4);
    if (c.state !== 'fly') c.rest = 0;
    c.state = 'fly';
    this.coneMoved = true;
    if (m.car) {
      m.car.vel.x *= CONE_SLOW;
      m.car.vel.z *= CONE_SLOW;
      // a soft knock: the plastic thud, but too light to rattle the food or throw sparks
      if (m.player) m.car.hits.push({ kind: 'cone', speed: Math.min(3, sp * 0.15), x: c.x, z: c.z });
    }
  }

  flyCone(c, dt) {
    c.vy -= CONE_G * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.z += c.vz * dt;
    // tumble
    DQ.setFromAxisAngle(AX.copy(c.spin).normalize(), c.spin.length() * dt);
    c.q.premultiply(DQ);
    const g = this.floor(c);
    if (c.y <= g) {
      c.y = g;
      // bounce, scrub off speed and spin, and once it's barely moving lay it on its side
      c.vy = -c.vy * 0.3;
      c.vx *= 0.6;
      c.vz *= 0.6;
      c.spin.multiplyScalar(0.5);
      if (Math.hypot(c.vx, c.vz) < 1 && c.vy < 1.2) {
        c.state = 'down';
        // on its side, pointing the way it was going, turned a little at random
        const yaw = Math.atan2(c.vx, c.vz) + (Math.random() - 0.5) * 1.2;
        c.q.setFromAxisAngle(UPV, yaw).multiply(DQ.setFromAxisAngle(XV, Math.PI / 2));
        c.vx = c.vy = c.vz = 0;
      }
    }
    this.coneMoved = true;
  }
}

const CONE_PARTS = [
  [new THREE.BoxGeometry(0.45, 0.06, 0.45).translate(0, 0.03, 0), 0x1d1f23],
  [new THREE.ConeGeometry(0.18, 0.7, 8).translate(0, 0.06 + 0.35, 0), 0xff7a1e],
];
const CM = new THREE.Matrix4(), CP = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), DQ = new THREE.Quaternion(), AX = new THREE.Vector3();
const UPV = new THREE.Vector3(0, 1, 0), XV = new THREE.Vector3(1, 0, 0);
const ID = new THREE.Matrix4(), CENTRE = new THREE.Matrix4().makeTranslation(0, -0.4, 0); // the cone's middle, about which it turns

// a chunky arrow, pointing to the board's own right (dir 1) or left (-1), facing +z
function arrowGeometry(dir) {
  const s = new THREE.Shape();
  const pts = [[-0.75, 0.12], [0.2, 0.12], [0.2, 0.36], [0.75, 0], [0.2, -0.36], [0.2, -0.12], [-0.75, -0.12]];
  pts.forEach(([x, y], n) => (n ? s.lineTo(x * dir, y) : s.moveTo(x * dir, y)));
  return new THREE.ShapeGeometry(s); // (drawn double-sided: the mirrored outline winds the other way)
}

// Roadworks. Each time the game loads, two or three random blocks of street have a lane closed:
// a taper of cones steering traffic out of it, a line of cones along the lane line, striped
// barriers and a flashing arrow board inside. Traffic treats a closed lane as off-limits (it
// changes lane at the intersection before), no delivery address is left inside one, and to you
// it's all solid, though the cones are light and only a barrier hurts much.

import * as THREE from 'three';
import { BLOCKS, streetAt, LANE_W, ROAD_W, heightAt } from './city.js';
import { lanePath, laneKey } from './traffic.js';

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const CONE_STEP = 3.5; // metres between cones along the lane line
const TAPER = 12; // the cones fan out across the lane over this far at the start
const KEEP_CLEAR = 70; // no roadworks this close to where you start

export class Construction {
  // start: { x, z } the starting spot, kept clear
  constructor(scene, city, start, count = 2 + Math.floor(Math.random() * 2)) {
    this.closed = new Set(); // laneKey()s of the closed lanes
    this.zones = []; // { x0, z0, x1, z1 } the closed stretches, for keeping addresses out
    const cones = [], barriers = [], boards = [];
    for (let tries = 0; this.zones.length < count && tries < 200; tries++) {
      const i = Math.floor(Math.random() * (BLOCKS + 1)), j = Math.floor(Math.random() * (BLOCKS + 1));
      const d = Math.floor(Math.random() * 4), [fx, fz] = DIRS[d];
      if (i + fx < 0 || j + fz < 0 || i + fx > BLOCKS || j + fz > BLOCKS) continue;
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
    const coneParts = [
      [new THREE.BoxGeometry(0.45, 0.06, 0.45).translate(0, 0.03, 0), 0x1d1f23],
      [new THREE.ConeGeometry(0.18, 0.7, 8).translate(0, 0.06 + 0.35, 0), 0xff7a1e],
    ];
    for (const [geo, color] of coneParts) {
      const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true }), cones.length);
      cones.forEach(([x, z], n) => im.setMatrixAt(n, m.makeTranslation(x, heightAt(x, z), z)));
      im.castShadow = true;
      scene.add(im);
    }
    for (const [x, z] of cones) city.addSolid(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 'cone', 0.8);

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

  // is this lane closed?
  isClosed(lane) {
    return this.closed.has(laneKey(lane));
  }

  // is (x, z) inside the roadworks?
  inside(x, z, pad = 2) {
    return this.zones.some((r) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad);
  }

  // flash the arrows
  update(clock) {
    const on = clock % 1 < 0.6;
    for (const a of this.boards) a.visible = on;
  }
}

// a chunky arrow, pointing to the board's own right (dir 1) or left (-1), facing +z
function arrowGeometry(dir) {
  const s = new THREE.Shape();
  const pts = [[-0.75, 0.12], [0.2, 0.12], [0.2, 0.36], [0.75, 0], [0.2, -0.36], [0.2, -0.12], [-0.75, -0.12]];
  pts.forEach(([x, y], n) => (n ? s.lineTo(x * dir, y) : s.moveTo(x * dir, y)));
  return new THREE.ShapeGeometry(s); // (drawn double-sided: the mirrored outline winds the other way)
}

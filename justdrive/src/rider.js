// People and motorcycles, built of boxes like everything else.
//
// A Rider is the town's one kind of person: jacket, trousers, gloves and boots, and an open-face
// helmet with goggles and a scarf up over the chin, so there's never a face to draw. Its limbs
// are boxes stretched between joints, so one figure can be posed any way: sitting in the
// roadster with its hands on the wheel, or astride a bike, leaning, tucking or with a foot down.
// Pose it every frame (the player's car), or once and bake it into the vehicle's merged
// geometry (traffic).
//
// bikeParts() is the motorcycle: a sports bike, its frame and bodywork by material key, with the
// fork, front wheel and bars apart so they can steer. Both face +z with +x on the left and the
// origin on the road, like the cars.

import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3();

// a box w across and d deep, one unit long up its y axis from its foot: stretched between two
// joints by aim()
const stick = (w, d) => new THREE.BoxGeometry(w, 1, d).translate(0, 0.5, 0);
function aim(mesh, a, b, k = 1) {
  A.fromArray(a);
  D.fromArray(b).sub(A);
  const len = D.length() || 1e-3;
  mesh.position.copy(A);
  mesh.quaternion.setFromUnitVectors(UP, D.divideScalar(len));
  mesh.scale.set(k, len, k);
}
const mid = (a, b, out = []) => ((out[0] = (a[0] + b[0]) / 2), (out[1] = (a[1] + b[1]) / 2), (out[2] = (a[2] + b[2]) / 2), out);

// A helmet geometry gets white vertex colours when `tint` is set, for a material that has
// vertexColors on (the player's paint) without the height shading it would otherwise be given.
function whiten(g) {
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count * 3).fill(1), 3));
  return g;
}

// the eyes, in the head's own frame (at the goggles' height, a little behind the lenses)
const EYES = new THREE.Vector3(0, 0.23, 0.12);

export class Rider {
  // mats: { helmet, jacket, trousers, dark, glass, scarf }, the material for each part.
  // make(geo, mat, key): optional, makes (and keeps track of) a mesh; by default a plain Mesh.
  // size: how big a person (1 about life size, next to the cars)
  constructor(mats, { make = null, tint = false, size = 1 } = {}) {
    this.group = new THREE.Group();
    this.size = size;
    const mk = (geo, key) => {
      const m = make ? make(geo, mats[key], key) : new THREE.Mesh(geo, mats[key]);
      m.userData.key = key;
      m.castShadow = true;
      if (m.parent !== this.head) this.group.add(m);
      return m;
    };
    this.torso = mk(stick(0.4, 0.24), 'jacket');
    this.upper = [0, 1].map(() => mk(stick(0.11, 0.12), 'jacket'));
    this.fore = [0, 1].map(() => mk(stick(0.1, 0.1), 'jacket'));
    this.thigh = [0, 1].map(() => mk(stick(0.16, 0.17), 'trousers'));
    this.shin = [0, 1].map(() => mk(stick(0.12, 0.13), 'trousers'));
    this.hand = [0, 1].map(() => mk(new THREE.BoxGeometry(0.1, 0.1, 0.12), 'dark'));
    this.boot = [0, 1].map(() => mk(new THREE.BoxGeometry(0.12, 0.1, 0.26).translate(0, 0.02, 0.06), 'dark'));
    // the head, on the neck: helmet and its crown, the goggles' strap and lenses, the scarf
    this.head = new THREE.Group();
    this.head.scale.setScalar(size);
    this.group.add(this.head);
    for (const m of [...this.hand, ...this.boot]) m.scale.setScalar(size);
    const inHead = (geo, key) => {
      const m = mk(geo, key);
      this.head.add(m);
      return m;
    };
    const helmet = (g) => (tint ? whiten(g) : g);
    inHead(new THREE.BoxGeometry(0.13, 0.1, 0.13).translate(0, 0.03, 0), 'jacket'); // collar
    inHead(helmet(new THREE.BoxGeometry(0.27, 0.27, 0.31).translate(0, 0.21, 0.01)), 'helmet');
    inHead(helmet(new THREE.BoxGeometry(0.21, 0.05, 0.25).translate(0, 0.365, 0.01)), 'helmet');
    inHead(new THREE.BoxGeometry(0.29, 0.06, 0.33).translate(0, 0.23, 0.01), 'dark');
    for (const sx of [-1, 1]) inHead(new THREE.BoxGeometry(0.095, 0.07, 0.03).translate(sx * 0.065, 0.23, 0.185), 'glass');
    inHead(new THREE.BoxGeometry(0.22, 0.1, 0.05).translate(0, 0.12, 0.155), 'scarf');
  }

  // where its eyes are (between the goggles' lenses, just behind them), as posed, in the
  // vehicle's frame
  eye(out) {
    return out.copy(this.head.position).add(EYES.clone().multiplyScalar(this.size));
  }

  // p: { hip, neck, hands: [l, r], knees: [l, r], feet: [l, r] }, each [x, y, z] in the
  // vehicle's frame (+x left); `elbows` optional (by default a little out and down from halfway)
  pose(p) {
    const k = this.size;
    aim(this.torso, p.hip, p.neck, k);
    this.head.position.fromArray(p.neck);
    for (let i = 0; i < 2; i++) {
      const sx = i === 0 ? 1 : -1;
      const sh = [p.neck[0] + sx * 0.25 * k, p.neck[1] - 0.07 * k, p.neck[2]];
      const hand = p.hands[i];
      const el = p.elbows?.[i] ?? mid(sh, hand, []);
      if (!p.elbows) {
        el[0] += sx * 0.07 * k;
        el[1] -= 0.06 * k;
      }
      aim(this.upper[i], sh, el, k);
      aim(this.fore[i], el, hand, k);
      this.hand[i].position.fromArray(hand);
      const hip = [p.hip[0] + sx * 0.11 * k, p.hip[1] + 0.02, p.hip[2]];
      aim(this.thigh[i], hip, p.knees[i], k);
      aim(this.shin[i], p.knees[i], p.feet[i], k);
      this.boot[i].position.fromArray(p.feet[i]);
    }
  }

  // the posed figure as geometries by material key, in the vehicle's frame, for merging
  bake(out = {}) {
    this.group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    const m = new THREE.Matrix4();
    this.group.traverse((o) => {
      if (!o.isMesh) return;
      m.multiplyMatrices(inv, o.matrixWorld);
      (out[o.userData.key] ??= []).push(o.geometry.clone().applyMatrix4(m));
    });
    return out;
  }
}

// ---------- the motorcycle ----------

export const BIKE = {
  L: 2.15, W: 0.78, wheelR: 0.31,
  front: 0.72, rear: -0.7, // the axles
  head: [0.95, 0.56], // the steering head: [y, z]
  seat: [0.86, -0.3], // the saddle's top, where the rider sits: [y, z]
  bars: [1.04, 0.5, 0.32], // the grips: [y, z, half width] (steering round the head)
  pegs: [0.4, -0.12, 0.19], // footpegs: [y, z, half width]
  exhaust: [-0.17, 0.4, -0.62], // the silencer's end: [x, y, z]
  tail: [0.9, -0.86], // the tail light: [y, z]
  lamp: [0.97, 0.85], // the headlight: [y, z]
};

function box(w, h, d, x, y, z) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}
// a box between two points in the y-z plane (x across), w wide and t thick
function strut(x, [ya, za], [yb, zb], w, t) {
  const len = Math.hypot(yb - ya, zb - za);
  return new THREE.BoxGeometry(w, len, t).rotateX(Math.atan2(zb - za, yb - ya)).translate(x, (ya + yb) / 2, (za + zb) / 2);
}

// { body: { paint, dark, chrome, glass, head, tail }, fork: { paint, dark, chrome } (about the
// steering head, so it can turn), wheel: { dark, chrome } (one wheel about its axle) }
export function bikeParts() {
  const S = BIKE, r = S.wheelR;
  const body = { paint: [], dark: [], chrome: [], glass: [], head: [], tail: [] };
  const fork = { paint: [], dark: [], chrome: [] };
  // frame from the steering head back over the engine to the saddle; swingarm to the rear axle
  body.dark.push(strut(0, [S.head[0], S.head[1]], [0.7, -0.55], 0.12, 0.09));
  body.dark.push(strut(0, [S.head[0] - 0.1, S.head[1] - 0.04], [0.36, 0.1], 0.1, 0.08));
  for (const sx of [-1, 1]) body.dark.push(strut(sx * 0.1, [0.42, -0.08], [r, S.rear], 0.05, 0.07));
  // engine and its cases, the silencer and the pegs
  body.dark.push(box(0.36, 0.34, 0.5, 0, 0.47, 0.02));
  body.chrome.push(box(0.4, 0.12, 0.2, 0, 0.36, 0.02));
  body.chrome.push(strut(S.exhaust[0], [0.3, 0.12], [S.exhaust[1], -0.3], 0.07, 0.07));
  body.chrome.push(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 10).rotateX(Math.PI / 2).rotateX(0.18).translate(S.exhaust[0], S.exhaust[1], S.exhaust[2] + 0.22));
  for (const sx of [-1, 1]) body.dark.push(box(0.1, 0.04, 0.05, sx * S.pegs[2], S.pegs[0], S.pegs[1]));
  // tank, saddle, side panels and tail
  body.paint.push(new THREE.BoxGeometry(0.42, 0.24, 0.56).rotateX(0.14).translate(0, 0.9, 0.2));
  body.dark.push(box(0.3, 0.08, 0.5, 0, S.seat[0] - 0.04, S.seat[1]));
  body.paint.push(box(0.32, 0.2, 0.5, 0, 0.68, -0.32));
  body.paint.push(new THREE.BoxGeometry(0.26, 0.15, 0.36).rotateX(-0.22).translate(0, 0.88, -0.66));
  body.dark.push(box(0.16, 0.03, 0.3, 0, 0.6, -0.86)); // the hugger over the rear tyre
  body.tail.push(box(0.15, 0.06, 0.04, 0, S.tail[0], S.tail[1]));
  // fork, nose fairing, lamp, screen, mudguard and bars: all turn about the steering head
  const [hy, hz] = S.head;
  for (const sx of [-1, 1]) fork.chrome.push(strut(sx * 0.09, [hy + 0.05, hz - 0.03], [r, S.front], 0.05, 0.05));
  fork.paint.push(new THREE.BoxGeometry(0.42, 0.3, 0.16).rotateX(-0.35).translate(0, hy + 0.02, hz + 0.24));
  fork.paint.push(box(0.15, 0.04, 0.42, 0, r + 0.36, S.front + 0.02));
  fork.dark.push(box(S.bars[2] * 2 - 0.1, 0.035, 0.035, 0, S.bars[0], S.bars[1]));
  for (const sx of [-1, 1]) fork.dark.push(box(0.1, 0.045, 0.045, sx * (S.bars[2] - 0.03), S.bars[0], S.bars[1]));
  const lamp = box(0.2, 0.11, 0.04, 0, S.lamp[0], S.lamp[1]);
  const screen = new THREE.BoxGeometry(0.34, 0.2, 0.02).rotateX(-0.55).translate(0, hy + 0.24, hz + 0.2);
  // (the lamp and screen go with the body for traffic, which doesn't steer: same place either way)
  const wheel = { dark: [], chrome: [] };
  wheel.dark.push(new THREE.CylinderGeometry(r, r, 0.13, 16).rotateZ(Math.PI / 2));
  wheel.chrome.push(new THREE.CylinderGeometry(r * 0.6, r * 0.6, 0.15, 10).rotateZ(Math.PI / 2));
  wheel.chrome.push(new THREE.BoxGeometry(0.17, r * 1.1, 0.05));
  wheel.chrome.push(new THREE.BoxGeometry(0.165, 0.05, r * 1.1));
  return { body, fork, wheel, lamp, screen };
}

// Joint positions for a rider on the bike, in its frame. steer: the bars' angle; tuck: 0..1,
// flat over the tank; footDown: 0..1, the left boot down on the road
export function bikePose(steer = 0, tuck = 0, footDown = 0, out = null) {
  const S = BIKE;
  const p = out ?? { hip: [], neck: [], hands: [[], []], knees: [[], []], feet: [[], []] };
  const [sy, sz] = S.seat;
  p.hip = [0, sy + 0.06, sz - 0.02 - tuck * 0.06];
  p.neck = [0, 1.38 - tuck * 0.2, -0.06 + tuck * 0.22];
  const [by, bz, bw] = S.bars, [hy, hz] = S.head;
  const c = Math.cos(steer), s = Math.sin(steer);
  for (let k = 0; k < 2; k++) {
    const sx = k === 0 ? 1 : -1;
    // the grip, swung round the steering head
    const gx = sx * (bw - 0.03), gz = bz - hz;
    p.hands[k] = [gx * c + gz * s, by + 0.02, hz - gx * s + gz * c];
    const peg = [sx * (S.pegs[2] + 0.04), S.pegs[0] + 0.03, S.pegs[1] - 0.04];
    const knee = [sx * 0.2, 0.74, 0.14 - tuck * 0.04];
    if (k === 0 && footDown > 0) {
      const t = footDown;
      p.feet[k] = [peg[0] + (0.44 - peg[0]) * t, peg[1] + (0.05 - peg[1]) * t, peg[2] + (0.08 - peg[2]) * t];
      p.knees[k] = [knee[0] + (0.33 - knee[0]) * t, knee[1] + (0.52 - knee[1]) * t, knee[2] + (0.12 - knee[2]) * t];
    } else {
      p.feet[k] = peg;
      p.knees[k] = knee;
    }
  }
  p.elbows = null;
  return p;
}

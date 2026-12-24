// The player's car, in one of several body styles picked in Settings (coupe, muscle car, hot
// hatch, pickup, supercar, roadster). Each body is an extruded side profile with a racing
// stripe; the wheels are separate so they can spin and the front pair can steer. Nesting:
// group (placed and oriented on the road by main.js) > spin (crash tumbles, pivoting
// at the car's middle) > tilt (body roll and squat) > body parts and wheels. As it takes
// damage the paint dulls, the front bumper sags and the spoiler (if it has one) works loose, and
// then bits fall off: the wing mirrors, the bumpers, the spoiler.
// Every style shares the same footprint (the physics hitbox), though each drives its own way
// (driving.js).

import * as THREE from 'three';
import { DEFAULT_COLORS, DEFAULT_STYLE } from './save.js';
import { tailMat, headMat, glassMat } from './vehicles.js';
import { glowGeometry, glowMesh, addHeadlamps, shareHeadlamp, poolMesh, poolSingle, setPool } from './nightlights.js';
import { TILE, tileUV, shadeByHeight, noiseTexture } from './look.js';
import { Rider, bikeParts, bikePose, BIKE } from './rider.js';

export const CAR_L = 4.4;
export const CAR_W = 1.9;
const PIVOT_Y = 0.6;

// Side profiles (z forward, y up), extruded across the car's width. `cabin` gives the indexes
// of the cowl, the front and back of the roof, and the rear deck, which the windows are drawn
// from. bumper: [front y, front z, rear y, rear z]; head and tail: [y, z, tilt] of the lights;
// exhaust: [y, z]; wing: the spoiler's { y, z, w, strut } or null.
export const STYLES = {
  coupe: {
    name: 'Coupe',
    body: [[-2.2, 0.28], [2.2, 0.28], [2.26, 0.5], [2.16, 0.7], [0.95, 0.83], [0.15, 1.18], [-0.85, 1.21], [-1.75, 0.95], [-2.2, 0.9], [-2.26, 0.6]],
    cabin: [4, 5, 6, 7],
    wheel: { r: 0.34, front: 1.4, rear: -1.35 },
    bumper: [0.36, 2.22, 0.36, -2.24],
    head: [0.6, 2.215, -0.46],
    tail: [0.78, -2.23, 0],
    exhaust: [0.3, -2.3],
    wing: { y: 1.18, z: -1.98, w: CAR_W - 0.1, strut: 0.26 },
  },
  muscle: {
    name: 'Muscle',
    body: [[-2.25, 0.3], [2.25, 0.3], [2.3, 0.55], [2.25, 0.82], [0.7, 0.9], [-0.02, 1.25], [-0.75, 1.27], [-1.6, 1.0], [-2.25, 0.96], [-2.3, 0.6]],
    cabin: [4, 5, 6, 7],
    wheel: { r: 0.37, front: 1.45, rear: -1.35 },
    bumper: [0.38, 2.31, 0.38, -2.31],
    head: [0.68, 2.29, -0.15],
    tail: [0.8, -2.29, 0],
    exhaust: [0.32, -2.35],
    wing: { y: 1.0, z: -2.12, w: CAR_W - 0.06, strut: 0 }, // a ducktail on the boot lid
    extras: (add, m) => {
      // hood scoop
      add(new THREE.BoxGeometry(0.62, 0.12, 0.8).translate(0, 0.93, 1.35), m.paint);
      add(new THREE.BoxGeometry(0.5, 0.07, 0.04).translate(0, 0.95, 1.76), m.dark, false);
    },
  },
  hatch: {
    name: 'Hot Hatch',
    body: [[-2.05, 0.3], [2.1, 0.3], [2.18, 0.55], [2.1, 0.78], [1.0, 0.92], [0.2, 1.38], [-1.68, 1.38], [-2.0, 1.05], [-2.08, 0.9], [-2.1, 0.6]],
    cabin: [4, 5, 6, 7],
    wheel: { r: 0.33, front: 1.35, rear: -1.3 },
    bumper: [0.38, 2.12, 0.38, -2.1],
    head: [0.66, 2.13, -0.5],
    tail: [0.95, -2.06, 0],
    exhaust: [0.3, -2.14],
    wing: { y: 1.42, z: -1.78, w: CAR_W - 0.2, strut: 0 }, // a roof spoiler over the hatch
  },
  pickup: {
    name: 'Pickup',
    body: [[-2.25, 0.38], [2.25, 0.38], [2.3, 0.62], [2.22, 0.98], [1.15, 1.06], [0.55, 1.58], [-0.5, 1.6], [-0.62, 1.12], [-2.25, 1.12], [-2.3, 0.7]],
    cabin: [4, 5, 6, 7],
    wheel: { r: 0.42, front: 1.5, rear: -1.4 },
    bumper: [0.48, 2.32, 0.48, -2.32],
    head: [0.82, 2.27, -0.2],
    tail: [0.92, -2.3, 0],
    exhaust: [0.36, -2.36],
    wing: null,
    extras: (add, m) => {
      // a cover over the load bed, and a light bar on the cab roof
      add(new THREE.BoxGeometry(CAR_W - 0.16, 0.06, 1.5).translate(0, 1.15, -1.38), m.dark, false);
      add(new THREE.BoxGeometry(1.1, 0.1, 0.16).translate(0, 1.66, -0.05), m.dark, false);
      for (const sx of [-0.36, 0, 0.36]) add(new THREE.BoxGeometry(0.22, 0.07, 0.03).translate(sx, 1.66, 0.04), headMat, false);
    },
  },
  supercar: {
    name: 'Supercar',
    body: [[-2.25, 0.25], [2.25, 0.25], [2.32, 0.38], [2.0, 0.55], [0.68, 0.72], [-0.15, 1.11], [-0.95, 1.12], [-2.0, 0.88], [-2.3, 0.85], [-2.3, 0.5]], // (the windscreen starts low and the roof's a touch taller than it looks, so there's a view out from inside)
    cabin: [4, 5, 6, 7],
    wheel: { r: 0.36, front: 1.42, rear: -1.42 },
    bumper: [0.3, 2.28, 0.32, -2.33],
    head: [0.5, 2.13, -1.0],
    tail: [0.72, -2.32, 0],
    exhaust: [0.34, -2.36],
    wing: { y: 1.12, z: -2.02, w: CAR_W, strut: 0.24 },
    extras: (add, m) => {
      // side intakes behind the doors
      for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.22, 0.6).translate(sx * (CAR_W / 2 + 0.015), 0.55, -0.85), m.dark, false);
    },
  },
  roadster: {
    name: 'Roadster',
    body: [[-2.15, 0.3], [2.15, 0.3], [2.22, 0.5], [2.12, 0.68], [0.75, 0.82], [-1.1, 0.84], [-1.8, 0.87], [-2.15, 0.84], [-2.2, 0.55]],
    cabin: null, // open top: just a windscreen, no roof
    // someone at the wheel (it shows, with no roof): where they sit and where the wheel is
    // (a touch smaller than life, to sit in proportion with the car)
    driver: { size: 0.8, hip: [0.4, 0.93, -0.5], neck: [0.4, 1.27, -0.59], knees: [0.4, 0.98, -0.08], feet: [0.4, 0.62, 0.18], wheel: [0.4, 1.06, 0.0] },
    wheel: { r: 0.33, front: 1.35, rear: -1.3 },
    bumper: [0.36, 2.17, 0.36, -2.18],
    head: [0.6, 2.17, -0.55],
    tail: [0.74, -2.18, 0],
    exhaust: [0.3, -2.25],
    wing: null,
    extras: (add, m, both) => {
      // cockpit, two seats with headrests, roll hoops and the windscreen in its frame (which shows
      // from the driver's seat too)
      add(new THREE.BoxGeometry(CAR_W - 0.34, 0.06, 1.5).translate(0, 0.86, -0.25), m.dark, false);
      for (const sx of [-0.4, 0.4]) {
        add(new THREE.BoxGeometry(0.5, 0.42, 0.14).rotateX(-0.2).translate(sx, 1.02, -0.72), m.dark);
        add(new THREE.BoxGeometry(0.3, 0.2, 0.1).translate(sx, 1.32, -0.78), m.dark, false);
        add(new THREE.TorusGeometry(0.24, 0.035, 5, 10, Math.PI).translate(sx, 1.06, -0.95), m.rims);
      }
      add(new THREE.BoxGeometry(CAR_W - 0.12, 0.42, 0.04).rotateX(-0.55).translate(0, 1.0, 0.66), glassMat, false);
      both(add(new THREE.BoxGeometry(CAR_W - 0.06, 0.05, 0.12).rotateX(-0.55).translate(0, 1.18, 0.55), m.dark, false));
      for (const sx of [-1, 1]) both(add(bar(0.04, 0.05, sx * (CAR_W / 2 - 0.04), [0.79, 0.8], [0.56, 1.17]), m.dark, false));
    },
  },
  // a motorcycle (rider.js): narrower and quicker, see driving.js
  bike: { name: 'Motorcycle', bike: true },
};

// The windows: windscreen, side windows and rear glass. The windscreen and rear window stand
// GLASS_LIFT off the body, clear of the racing stripes (STRIPE_LIFT) that run under them; along
// the roof the glass tucks under the painted roof, where the stripes ride on top.
const STRIPE_LIFT = 0.025, GLASS_LIFT = 0.05;
const EYE_BACK = 0.2; // the in-car camera sits this far behind a drawn rider's eyes, to take in a bit more
const CABIN_IN = 0.09; // how far the cabin's sides step in from the body's
const WHEEL_R = 0.17, WHEEL_TILT = 0.4; // the steering wheel's radius, and its top leaning away from the driver
const DIAL_R = 0.055; // the gauges' radius
const SPEEDO_TOP = 44.7; // m/s at the speedometer's full sweep (100 mph)
const GEAR = 14; // m/s per gear, for the rev counter (as for the engine note, in audio.js)

// where the driver's eyes are in a car with a roof: just under the roof, and well forward toward
// the windscreen, so it fills as much of the view as it can (these cabins are low: further back,
// the roof's front edge comes down and the dashboard up, and the view out shrinks to a slot)
function cabinEye(S) {
  const [fz, fy] = S.body[S.cabin[1]];
  return [0.38, fy - 0.15, fz - 0.21];
}
function glassProfile(body, [ci, fi, bi, di]) {
  const out = inflate(body, GLASS_LIFT);
  const [cowl, rf, rb, deck] = [out[ci], out[fi], out[bi], out[di]];
  const [rf0, rb0] = [body[fi], body[bi]];
  const belt = body[ci][1] + 0.02;
  return [
    cowl, rf, [rf0[0] - 0.12, rf0[1] - 0.06],
    [rb0[0] + 0.08, rb0[1] - 0.06], rb, deck,
    [body[di][0] + 0.15, belt], [body[ci][0] - 0.15, belt],
  ];
}

// The same outline grown outward by d along every edge (corners mitred), for layers that sit
// on the body (the racing stripes). Lifting a copy straight up isn't enough: on steep faces
// (the nose, the tail) it would sit right on the paint and flicker through it.
function inflate(points, d) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [z0, y0] = points[i], [z1, y1] = points[(i + 1) % points.length];
    area += z0 * y1 - z1 * y0;
  }
  const out = Math.sign(area) || 1; // which side of each edge is outside
  const n = points.length;
  const normal = (a, b) => {
    const dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy) || 1;
    return [(dy / l) * out, (-dz / l) * out];
  };
  return points.map((p, i) => {
    const n1 = normal(points[(i - 1 + n) % n], p), n2 = normal(p, points[(i + 1) % n]);
    let mz = n1[0] + n2[0], my = n1[1] + n2[1];
    const k = Math.max(0.3, (mz * n2[0] + my * n2[1]) / (Math.hypot(mz, my) || 1)); // mitre, capped at sharp corners
    const l = Math.hypot(mz, my) || 1;
    mz /= l;
    my /= l;
    return [p[0] + (mz * d) / k, p[1] + (my * d) / k];
  });
}

function profileGeo(points, width, lift = 0) {
  const s = new THREE.Shape();
  points.forEach(([z, y], i) => (i ? s.lineTo(z, y + lift) : s.moveTo(z, y + lift)));
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: false });
  g.rotateY(-Math.PI / 2); // shape x -> +z, extrusion -> -x
  g.translate(width / 2, 0, 0);
  return g;
}

// a strip over the top of a run of profile points (z, y), `half` wide either side of x, lifted
// `lift` clear of the body, facing both ways
function hoodGeo(points, half, x, lift) {
  const v = [];
  for (let k = 0; k + 1 < points.length; k++) {
    const [za, ya] = points[k], [zb, yb] = points[k + 1];
    const ar = [x - half, ya + lift, za], al = [x + half, ya + lift, za], bl = [x + half, yb + lift, zb], br = [x - half, yb + lift, zb];
    v.push(...ar, ...al, ...bl, ...ar, ...bl, ...br, ...ar, ...bl, ...al, ...ar, ...br, ...bl);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

// an upright panel across the car at x, along a run of profile points (z, y) down to y0, facing
// both ways (the doors' insides)
function panelGeo(points, x, y0) {
  const v = [];
  for (let k = 0; k + 1 < points.length; k++) {
    const [za, ya] = points[k], [zb, yb] = points[k + 1];
    const a = [x, ya, za], b = [x, yb, zb], c = [x, y0, zb], d = [x, y0, za];
    v.push(...a, ...b, ...c, ...a, ...c, ...d, ...a, ...c, ...b, ...a, ...d, ...c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

function box(w, h, d, x, y, z) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

// a bar w wide (across the car) and t thick, at x, from a to b (profile points (z, y))
function bar(w, t, x, [za, ya], [zb, yb]) {
  const l = Math.hypot(zb - za, yb - ya);
  return new THREE.BoxGeometry(w, t, l).rotateX(Math.atan2(ya - yb, zb - za)).translate(x, (ya + yb) / 2, (za + zb) / 2);
}

// a gauge's face: ticks round three quarters of a turn (clockwise from the bottom left), the
// last stretch red on the rev counter
function dialTexture(red) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#0c0e12';
  g.beginPath();
  g.arc(64, 64, 63, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#7d828c';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(64, 64, 60, 0, Math.PI * 2);
  g.stroke();
  for (let i = 0; i <= 20; i++) {
    const t = i / 20, a = ((-135 + 270 * t - 90) * Math.PI) / 180, major = i % 2 === 0;
    g.strokeStyle = red && t > 0.79 ? '#ff4a3a' : '#e9edf3';
    g.lineWidth = major ? 5 : 2.5;
    const r0 = major ? 38 : 45;
    g.beginPath();
    g.moveTo(64 + Math.cos(a) * r0, 64 + Math.sin(a) * r0);
    g.lineTo(64 + Math.cos(a) * 53, 64 + Math.sin(a) * 53);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildCar(styleName = DEFAULT_STYLE) {
  const group = new THREE.Group();
  const spin = new THREE.Group();
  spin.position.y = PIVOT_Y;
  spin.rotation.order = 'YXZ';
  const tilt = new THREE.Group();
  tilt.position.y = -PIVOT_Y;
  group.add(spin);
  spin.add(tilt);

  const paint = new THREE.MeshPhongMaterial({ color: DEFAULT_COLORS.body, shininess: 60, specular: 0x444444, flatShading: true, vertexColors: true });
  // mud: thrown up low on the sides and splashed about, more of it the more damage you've taken
  const dirt = { value: 0 };
  paint.onBeforeCompile = (sh) => {
    sh.uniforms.uDirt = dirt;
    sh.uniforms.dirtMap = { value: noiseTexture() };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCarPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCarPos;\nuniform float uDirt;\nuniform sampler2D dirtMap;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float low = 1.0 - smoothstep(0.3, 1.1, vCarPos.y);
          float n = texture2D(dirtMap, vCarPos.zx * 0.45 + vCarPos.y * 0.21).r * 0.6 + texture2D(dirtMap, vCarPos.zy * 0.9 + 0.5).r * 0.4;
          float a = clamp(uDirt * (low * 1.5 + 0.3) * (n * 1.8 - 0.25), 0.0, 0.85);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.29, 0.24, 0.18), a);
        }`);
  };
  const stripe = new THREE.MeshPhongMaterial({ color: DEFAULT_COLORS.stripe, shininess: 60, specular: 0x444444, flatShading: true });
  const rims = new THREE.MeshLambertMaterial({ color: DEFAULT_COLORS.rims });
  const dark = new THREE.MeshLambertMaterial({ color: 0x1b1c20, flatShading: true });
  const grip = new THREE.MeshLambertMaterial({ color: 0x4a4d55, flatShading: true }); // the steering wheel's (to stand out against the dashboard)
  const mats = { paint, stripe, rims, dark };
  // the inside: a dark dashboard, grey door trim with softer tops, a pale roof lining and pillars
  const dashMat = new THREE.MeshLambertMaterial({ color: 0x25272d, flatShading: true });
  const trim = new THREE.MeshLambertMaterial({ color: 0x34373f, flatShading: true });
  const soft = new THREE.MeshLambertMaterial({ color: 0x4a4e57, flatShading: true });
  const liner = new THREE.MeshLambertMaterial({ color: 0xa9a398, flatShading: true });
  // (lit from behind, so they read at night too)
  const speedMat = new THREE.MeshBasicMaterial({ map: dialTexture(false) });
  const revMat = new THREE.MeshBasicMaterial({ map: dialTexture(true) });
  const needleMat = new THREE.MeshBasicMaterial({ color: 0xff6a2a });
  const screenMat = new THREE.MeshBasicMaterial({ color: 0x1c3a55 });
  const scarf = new THREE.MeshLambertMaterial({ color: 0xe9e4d8, flatShading: true });
  const chrome = new THREE.MeshLambertMaterial({ color: 0xc4c9cf, flatShading: true });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x66d9ff, transparent: true, opacity: 0.85, depthWrite: false });
  const flameCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });

  // the parts of the current body style, rebuilt whenever the style changes
  let style, bumper, wing, flames, wheels, wheelR, cockpit, steering, steeringSpin;
  // the parts that come off as it's damaged: { obj, at (the damage, 0..1, it goes at), gone }
  let loose = [];
  let shedHook = null; // (main.js: a copy of each one tumbles off down the road)
  let bothViews = []; // (shown from inside the car as well as out: an open car's dashboard and wheel)
  let outsideOnly = []; // (the body's own shell, hidden from inside, where the cockpit stands in for it)
  let needles = []; // the gauges' needles: { g, kind: 'speed' | 'rev' }
  // the person on board (roadster and bike), the bike's fork, and how its rider's sitting
  let rider = null, fork = null, pose = null, lean = 0, tuck = 0, footDown = 0;
  const eyeAt = new THREE.Vector3();
  const riderMats = () => ({ helmet: paint, jacket: stripe, trousers: dark, dark, glass: glassMat, scarf });
  const geos = [];

  // the roadster's driver: hands at a quarter to three on the rim, turning with it
  function handsOnWheel(a) {
    const P = steering.position, t = steering.rotation.x, R = 0.16;
    for (let k = 0; k < 2; k++) {
      const sx = k === 0 ? 1 : -1;
      const x = sx * R * Math.cos(a), y = sx * R * Math.sin(a);
      pose.hands[k] = [P.x + x, P.y + y * Math.cos(t), P.z + y * Math.sin(t)];
    }
    rider.pose(pose);
  }

  // the motorcycle, and its rider
  function buildBike(add) {
    const P = bikeParts(), r = BIKE.wheelR, hz = BIKE.head[1];
    const keyMat = { paint, dark, chrome, glass: glassMat, head: headMat, tail: tailMat };
    for (const [k, list] of Object.entries(P.body)) for (const g of list) add(g, keyMat[k], k === 'paint' || k === 'dark');
    // racing stripes over the tank and the tail
    for (const sx of [-0.06, 0.06]) {
      add(new THREE.BoxGeometry(0.07, 0.02, 0.5).rotateX(0.14).translate(sx, 1.025, 0.2), stripe, false);
      add(new THREE.BoxGeometry(0.06, 0.02, 0.32).rotateX(-0.22).translate(sx, 0.965, -0.66), stripe, false);
    }
    // the fork and all on it turn about the steering head
    fork = new THREE.Group();
    fork.position.z = hz;
    tilt.add(fork);
    for (const [k, list] of Object.entries(P.fork)) for (const g of list) add(g.translate(0, 0, -hz), keyMat[k], true, fork);
    add(P.lamp.translate(0, 0, -hz), headMat, false, fork);
    add(P.screen.translate(0, 0, -hz), glassMat, false, fork);
    wheelR = r;
    wheels = [];
    for (const front of [true, false]) {
      const pivot = new THREE.Group();
      pivot.position.set(0, r, front ? BIKE.front - hz : BIKE.rear);
      const spinner = new THREE.Group();
      pivot.add(spinner);
      for (const g of P.wheel.dark) add(g.clone(), dark, true, spinner);
      for (const g of P.wheel.chrome) add(g.clone(), rims, false, spinner);
      (front ? fork : tilt).add(pivot);
      wheels.push({ pivot, spinner, front: false }); // (the fork does the steering)
    }
    bumper = new THREE.Group();
    tilt.add(bumper);
    wing = null;
    cockpit = [];
    steering = new THREE.Group();
    steeringSpin = new THREE.Group();
    steering.add(steeringSpin);
    // after dark: the tail-light's halo; on boost, a flame from the silencer
    const glowGeo = glowGeometry({ tails: [[0, BIKE.tail[0], BIKE.tail[1]]], size: 0.55 });
    geos.push(glowGeo);
    tilt.add(glowMesh(glowGeo));
    const [ex, ey, ez] = BIKE.exhaust;
    const f = new THREE.Group();
    add(new THREE.ConeGeometry(0.09, 0.7, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.35), flameMat, false, f);
    add(new THREE.ConeGeometry(0.045, 0.4, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.2), flameCoreMat, false, f);
    f.position.set(ex, ey + 0.04, ez - 0.02);
    f.visible = false;
    tilt.add(f);
    flames = [f];
    rider = new Rider(riderMats(), { make: (g, m) => add(g, m, true), tint: true, size: 0.9 });
    tilt.add(rider.group);
    pose = bikePose();
    rider.pose(pose);
  }

  function build(name) {
    for (const g of geos) g.dispose();
    geos.length = 0;
    tilt.clear();
    bothViews = [];
    outsideOnly = [];
    needles = [];
    loose = [];
    style = STYLES[name] || STYLES[DEFAULT_STYLE];
    const S = style;
    // where its headlights are: a car's pair, or the motorcycle's one
    nose = S.bike ? { single: true, y: BIKE.lamp[0], z: BIKE.lamp[1] } : { single: false, y: S.head[0], z: S.head[1] };
    fitLights();
    const add = (geo, mat, shadow = true, parent = tilt) => {
      // (the lamps take the lens from the cars' atlas; the paint its baked shading, darker low down)
      if ((mat === headMat || mat === tailMat) && !geo.userData.tiled) tileUV(geo, TILE.lens);
      if (mat === paint && !geo.getAttribute('color')) shadeByHeight(geo, 0.25, 1.1, 0.62, 1.0);
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = shadow;
      parent.add(m);
      geos.push(geo);
      return m;
    };
    rider = fork = null;
    lean = tuck = footDown = 0;
    if (S.bike) {
      buildBike(add);
      const d = shownDamage;
      shownDamage = -1;
      showDamage(Math.max(0, d));
      return;
    }
    // the body up to the waistline, and the cabin on it a little narrower, so the sides step in
    // above the doors (an open car is all one piece)
    const cowl = S.body[S.cabin ? S.cabin[0] : 4];
    if (S.cabin) {
      const [ci, , , di] = S.cabin;
      outsideOnly.push(
        add(profileGeo(S.body.filter((_, k) => !(k > ci && k < di)), CAR_W), paint),
        add(profileGeo(S.cabin.map((k) => S.body[k]), CAR_W - 2 * CABIN_IN), paint),
      );
    } else outsideOnly.push(add(profileGeo(S.body, CAR_W), paint));
    // (every layer on the body stands a few centimetres clear of it, so they never flicker)
    if (S.cabin) add(profileGeo(glassProfile(S.body, S.cabin), CAR_W - 2 * CABIN_IN + 0.06), glassMat, false);
    // wheel arches (dark, behind the tyres) and wing mirrors (none on the open car; and only seen
    // from outside: from the driver's seat they'd show nothing)
    for (const sx of [-1, 1]) {
      for (const z of [S.wheel.front, S.wheel.rear]) add(new THREE.CylinderGeometry(S.wheel.r + 0.09, S.wheel.r + 0.09, 0.03, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(sx * (CAR_W / 2 + 0.005), S.wheel.r, z), dark, false);
      if (!S.cabin) continue;
      const mirror = new THREE.Group(); // (each one can be knocked off)
      tilt.add(mirror);
      add(box(0.16, 0.04, 0.05, sx * (CAR_W / 2 - CABIN_IN + 0.06), cowl[1] + 0.06, cowl[0] - 0.12), dark, false, mirror);
      outsideOnly.push(add(box(0.1, 0.13, 0.17, sx * (CAR_W / 2 - CABIN_IN + 0.17), cowl[1] + 0.1, cowl[0] - 0.12), paint, true, mirror));
      add(box(0.08, 0.1, 0.01, sx * (CAR_W / 2 - CABIN_IN + 0.17), cowl[1] + 0.1, cowl[0] - 0.216), glassMat, false, mirror); // its glass, facing back
      loose.push({ obj: mirror, at: sx > 0 ? 0.35 : 0.5 });
    }
    for (const sx of [-0.18, 0.18]) add(profileGeo(inflate(S.body, STRIPE_LIFT), 0.2).translate(sx, 0, 0), stripe, false);
    // The inside, as seen from the driver's seat: shown only in the in-car view (see setInside),
    // where the body's own shell is hidden. The bonnet out over the dashboard; the dashboard with
    // its gauges and vents; the steering wheel; the doors' insides; and under a roof, the pillars
    // up the windscreen's sides and the roof lining.
    const hoodPts = [2, 3, 4].map((k) => S.body[k]); // the nose's top edge back to the windscreen
    const [cz, cy] = S.body[S.cabin ? S.cabin[0] : 4]; // the foot of the windscreen
    cockpit = [
      add(hoodGeo(hoodPts, CAR_W / 2 - 0.02, 0, 0.01), paint, false),
      ...[-0.18, 0.18].map((sx) => add(hoodGeo(hoodPts, 0.1, sx, 0.02), stripe, false)),
    ];
    const shown = S.driver ? bothViews : cockpit; // (an open car's dashboard and wheel show from outside too)
    const inner = (geo, mat, list = cockpit) => {
      const m = add(geo, mat, false);
      list.push(m);
      return m;
    };
    // the wheel: a forearm's length in front of the driver and low, so its top half shows at the
    // foot of the view, the rim standing a little proud of the dashboard
    let wheelAt, dashY;
    if (S.driver) {
      wheelAt = S.driver.wheel;
      dashY = wheelAt[1] - 0.06;
    } else {
      // (the dashboard rises toward the driver when they sit high over the windscreen's foot, and
      // in a low car the wheel's kept down out of the way of the road)
      const [ex, ey, ez] = cabinEye(S);
      dashY = Math.max(cy, ey - 0.24);
      const rimTop = Math.min(dashY + 0.07, ey - 0.17);
      wheelAt = [ex, rimTop - WHEEL_R * Math.cos(WHEEL_TILT), ez + 0.48];
    }
    const dashZ = wheelAt[2] + 0.15; // the dashboard's face, clear of the rim
    const DW = CAR_W / 2 - 0.07; // (the dashboard's and the door panels' half width)
    // the dashboard: from a way forward under the bonnet, just beneath it (the body's hidden from
    // in here, so looking across the bonnet's back edge at a shallow angle would otherwise see the
    // road through the gap) back to over the driver's knees, then down (not far in the open car,
    // where the driver's legs go under it)
    const [[hz0, hy0], [hz1, hy1]] = hoodPts.slice(1), under = cz + 0.35;
    inner(hoodGeo([[under, hy1 + ((under - hz1) / (hz0 - hz1)) * (hy0 - hy1) - 0.01], [cz - 0.02, cy - 0.005], [dashZ + 0.07, dashY], [dashZ, dashY - 0.03], [dashZ, dashY - (S.driver ? 0.2 : 0.5)]], DW, 0, 0), dashMat, shown);
    // vents across its face; under a roof, a screen in the middle and a brow over the gauges
    for (const x of [DW - 0.12, 0.1, -0.1, 0.12 - DW]) inner(box(0.14, 0.045, 0.02, x, dashY - 0.075, dashZ - 0.008), dark, shown);
    if (S.cabin) {
      inner(box(0.25, 0.15, 0.02, 0, dashY - 0.2, dashZ - 0.008), dark);
      inner(new THREE.PlaneGeometry(0.22, 0.12).rotateY(Math.PI).translate(0, dashY - 0.2, dashZ - 0.02), screenMat);
      inner(hoodGeo([[dashZ + 0.12, dashY], [dashZ + 0.04, dashY + 0.05], [dashZ - 0.045, dashY + 0.04]], 0.17, wheelAt[0], 0), dashMat);
    }
    // the gauges, rev counter and speedometer, each in a pod turned to face the driver's eyes
    const gauges = (x, y, z, eye, list) => {
      const up = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4();
      for (const [dx, mat, kind] of [[0.075, revMat, 'rev'], [-0.075, speedMat, 'speed']]) {
        const pod = new THREE.Group();
        pod.position.set(x + dx, y, z);
        pod.quaternion.setFromRotationMatrix(m4.lookAt(eye, pod.position, up));
        tilt.add(pod);
        list.push(
          add(new THREE.CircleGeometry(DIAL_R, 24), mat, false, pod),
          add(new THREE.CylinderGeometry(DIAL_R + 0.012, DIAL_R + 0.012, 0.05, 16).rotateX(Math.PI / 2).translate(0, 0, -0.027), dark, false, pod),
        );
        const n = new THREE.Group();
        n.position.z = 0.004;
        pod.add(n);
        list.push(add(box(0.007, DIAL_R * 0.85, 0.003, 0, DIAL_R * 0.32, 0), needleMat, false, n));
        needles.push({ g: n, kind });
      }
    };
    // the doors' insides, up to the windowsills (padded under a roof, painted in the open car)
    const [dz, dy] = S.body[S.cabin ? S.cabin[3] : 5];
    const sillAt = (z) => [z, cy + ((z - cz) / (dz - cz)) * (dy - cy)];
    const sill = [sillAt(cz), sillAt((S.driver ? S.driver.hip[2] : cabinEye(S)[2]) - 0.6)];
    for (const sx of [-1, 1]) {
      inner(panelGeo(sill, sx * DW, 0.4), trim);
      inner(hoodGeo(sill, 0.05, sx * (DW + 0.03), 0.004), S.cabin ? soft : paint);
    }
    if (S.cabin) {
      const [, fi, bi] = S.cabin;
      const [fz, fy] = S.body[fi], [bz, by] = S.body[bi];
      const CW = CAR_W / 2 - CABIN_IN;
      // the roof lining, and a slim rail over the windscreen
      inner(hoodGeo([[fz - 0.02, fy - 0.03], [bz + 0.04, by - 0.03]], CW - 0.01, 0, 0), liner);
      inner(box(2 * CW - 0.02, 0.03, 0.06, 0, fy - 0.045, fz - 0.04), liner);
      // the pillars up the windscreen's sides, just inside the glass, and the rails over the side windows
      const l = Math.hypot(cz - fz, fy - cy), nz = -(fy - cy) / l, ny = -(cz - fz) / l; // (off the glass, into the car)
      const off = ([z, y], d) => [z + nz * d, y + ny * d];
      for (const sx of [-1, 1]) {
        inner(bar(0.1, 0.05, sx * (CW - 0.04), off([cz, cy], 0.04), off([fz, fy], 0.04)), liner);
        inner(box(0.05, 0.04, fz - bz, sx * (CW - 0.03), fy - 0.05, (fz + bz) / 2), liner);
      }
      gauges(wheelAt[0], dashY - 0.1, dashZ - 0.03, new THREE.Vector3(...cabinEye(S)), cockpit);
    }
    // the steering wheel, on its column into the dashboard; it turns with the front wheels
    steering = new THREE.Group();
    steering.position.fromArray(wheelAt);
    steering.rotation.x = WHEEL_TILT;
    steeringSpin = new THREE.Group();
    steering.add(steeringSpin);
    tilt.add(steering);
    shown.push(
      add(new THREE.TorusGeometry(WHEEL_R, 0.022, 6, 20), grip, true, steeringSpin),
      add(new THREE.BoxGeometry(2 * WHEEL_R - 0.02, 0.035, 0.02), dark, true, steeringSpin), // spokes at a quarter to three...
      add(box(0.035, WHEEL_R - 0.03, 0.02, 0, -(WHEEL_R + 0.03) / 2, 0), dark, true, steeringSpin), // ...and down
      add(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 12).rotateX(Math.PI / 2), dark, true, steeringSpin),
      add(box(0.03, 0.045, 0.05, 0, WHEEL_R, 0), stripe, false, steeringSpin), // a mark at the top of the rim
      add(box(0.06, 0.06, 0.22, 0, 0, 0.13), dark, false, steering),
    );
    if (S.driver) {
      // the driver
      rider = new Rider(riderMats(), { make: (g, m) => add(g, m, true), tint: true, size: S.driver.size });
      tilt.add(rider.group);
      const D = S.driver;
      pose = {
        hip: D.hip, neck: D.neck, hands: [[], []],
        knees: [1, -1].map((sx) => [D.knees[0] + sx * 0.09, D.knees[1], D.knees[2]]),
        feet: [1, -1].map((sx) => [D.feet[0] + sx * 0.1, D.feet[1], D.feet[2]]),
      };
      handsOnWheel(0);
      // (no roof: the gauges stand on top of the dashboard, where they can be seen over the wheel)
      gauges(wheelAt[0], dashY + 0.06, dashZ + 0.03, rider.eye(new THREE.Vector3()), bothViews);
    }
    for (const m of cockpit) m.visible = false;

    // front bumper hangs from its left end, so it can droop at the right when it's damaged
    const [byF, bzF, byR, bzR] = S.bumper;
    bumper = new THREE.Group();
    const BW = CAR_W + 0.12; // bumpers stand 6 cm past the body sides
    bumper.position.set(-BW / 2, byF, bzF);
    add(box(BW, 0.16, 0.12, BW / 2, 0, 0), dark, true, bumper);
    tilt.add(bumper);
    const rear = new THREE.Group();
    tilt.add(rear);
    add(box(BW, 0.16, 0.12, 0, byR, bzR), dark, false, rear);
    loose.push({ obj: bumper, at: 0.62 }, { obj: rear, at: 0.85 });

    // spoiler, on a pivot at its left end so it can work loose
    wing = null;
    if (S.wing) {
      const { y, z, w, strut } = S.wing;
      wing = new THREE.Group();
      wing.position.set(-0.6, y, z);
      add(box(w, 0.06, 0.38, 0.6, 0, 0), stripe, true, wing);
      tilt.add(wing);
      loose.push({ obj: wing, at: 0.72 });
      if (strut) for (const sx of [-0.6, 0.6]) add(box(0.06, strut, 0.12, sx, y - strut / 2 - 0.02, z), dark, false);
    }

    const [hy, hz, ht] = S.head, [ty, tz, tt] = S.tail, [ey, ez] = S.exhaust;
    for (const sx of [-1, 1]) {
      // tilted to sit flush on the nose (rotate before placing, or it swings round the origin)
      // (lights stand 3 cm proud of the body along their facing; exhausts sit under the bumper)
      add(new THREE.BoxGeometry(0.42, 0.11, 0.05).translate(0, 0, 0.03).rotateX(ht).translate(sx * 0.62, hy, hz), headMat, false);
      add(new THREE.BoxGeometry(0.46, 0.12, 0.05).translate(0, 0, -0.03).rotateX(tt).translate(sx * 0.62, ty, tz), tailMat, false);
      add(box(0.1, 0.08, 0.3, sx * 0.4, Math.min(ey, byR - 0.13), ez), dark, false); // exhausts
    }
    S.extras?.(add, mats, (m) => bothViews.push(m));

    // after dark: tail-light halos
    const glowGeo = glowGeometry({ tails: [-1, 1].map((sx) => [sx * 0.62, ty, tz]) });
    geos.push(glowGeo);
    tilt.add(glowMesh(glowGeo));

    // boost flames out of the exhausts
    flames = [];
    for (const sx of [-1, 1]) {
      const f = new THREE.Group();
      add(new THREE.ConeGeometry(0.12, 0.9, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.45), flameMat, false, f);
      add(new THREE.ConeGeometry(0.06, 0.5, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.25), flameCoreMat, false, f);
      f.position.set(sx * 0.4, ey, ez - 0.15);
      f.visible = false;
      tilt.add(f);
      flames.push(f);
    }

    // wheels: a pivot (steers) holding a spinner (rolls) holding tyre and rim
    wheelR = S.wheel.r;
    const tyreGeo = new THREE.CylinderGeometry(wheelR, wheelR, 0.28, 14).rotateZ(Math.PI / 2);
    // tyre 0.28 wide; the rim 3 cm proud of each face, the spokes 3 cm proud of the rim and
    // short enough to stay inside it, so no two faces sit close enough to flicker
    const rimGeo = new THREE.CylinderGeometry(wheelR * 0.62, wheelR * 0.62, 0.34, 10).rotateZ(Math.PI / 2);
    const spokeGeo = new THREE.BoxGeometry(0.4, wheelR * 1.0, 0.07);
    geos.push(tyreGeo, rimGeo, spokeGeo);
    wheels = [];
    for (const [sx, z, front] of [[-1, S.wheel.front, true], [1, S.wheel.front, true], [-1, S.wheel.rear, false], [1, S.wheel.rear, false]]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * (CAR_W / 2 - 0.06), wheelR, z); // the tyres stand 8 cm proud of the body sides
      const spinner = new THREE.Group();
      pivot.add(spinner);
      const tyre = new THREE.Mesh(tyreGeo, dark);
      tyre.castShadow = true;
      spinner.add(tyre, new THREE.Mesh(rimGeo, rims));
      for (let k = 0; k < 2; k++) {
        const sp = new THREE.Mesh(spokeGeo, rims);
        if (k) sp.scale.x = 1.15; // the crossed spoke a touch wider, so their ends don't share a plane
        sp.rotation.x = (k * Math.PI) / 2;
        spinner.add(sp);
      }
      tilt.add(pivot);
      wheels.push({ pivot, spinner, front });
    }
    const d = shownDamage;
    shownDamage = -1;
    showDamage(Math.max(0, d));
  }

  let roll = 0, squat = 0, steerAngle = 0, wheelAngle = 0;
  let crashYaw = 0, crashYawV = 0, crashRoll = 0, crashRollV = 0;
  let jolt = 0, joltSide = 1; // a shudder after each hit
  const basePaint = new THREE.Color(DEFAULT_COLORS.body), baseStripe = new THREE.Color(DEFAULT_COLORS.stripe);
  const grime = new THREE.Color(0x3b3833);
  let shownDamage = -1;
  function showDamage(d) {
    if (Math.abs(d - shownDamage) < 0.01) return;
    shownDamage = d;
    paint.color.copy(basePaint).lerp(grime, d * 0.15);
    dirt.value = d;
    stripe.color.copy(baseStripe).lerp(grime, d * 0.5);
    bumper.rotation.z = -Math.max(0, d - 0.3) * 0.35;
    if (wing) wing.rotation.z = -Math.max(0, d - 0.55) * 0.5;
  }

  // the light the headlights throw (see lights()), put where this body style's headlights are
  let lamps = null, pool = null, nose = { single: false, y: 0.6, z: 2.2 };
  function fitLights() {
    const { single, y, z } = nose;
    // (each aimed straight ahead; the beam's middle meets the road far out, so it's dimmer close up)
    if (lamps) {
      lamps.forEach((l, i) => {
        const x = single ? 0 : (i ? -1 : 1) * 0.62;
        l.position.set(x, y + 0.05, z + 0.1);
        l.target.position.set(x, -0.3, z + 40);
        shareHeadlamp(l, single ? (i ? 0 : 1.3) : 1);
      });
    }
    if (pool) {
      pool.position.z = z + 0.1;
      poolSingle(pool, single);
    }
  }
  build(styleName);
  let inside = false;

  return {
    group,
    // the light the headlights throw: real spotlights, or (low: on low graphics) a pool on the road
    lights(low) {
      if (low) group.add((pool = poolMesh(3.6, 18, 0)));
      else lamps = addHeadlamps(group);
      fitLights();
    },
    // how far the road is clear ahead of the headlights: the pool stops short of what's in front
    setPool(free, dt) {
      if (pool) setPool(pool, free, dt);
    },
    setStyle(name) {
      build(name);
      this.setInside(inside);
    },
    // where the driver's eyes are, in the car's own frame (z forward, y up, +x the left side).
    // With someone drawn on board (the roadster, the bike), the drawn head's: so it follows the
    // bike's lean and the rider's tuck (call with the group's matrices up to date). Otherwise on
    // the left, under the roof's front edge (see cabinEye).
    eye() {
      if (rider) {
        rider.group.localToWorld(rider.eye(eyeAt));
        group.worldToLocal(eyeAt);
        eyeAt.z -= EYE_BACK;
        return eyeAt.toArray();
      }
      return cabinEye(style);
    },
    // how far the view from the driver's eyes rolls (about the way it's facing): on the bike, its
    // lean, so the horizon tilts with you through a turn
    // how far below level the view from the driver's eyes looks: under a roof, straight ahead, so
    // the windscreen sits square in the view; with the sky overhead, a touch down onto the road
    eyeDip() {
      return style.cabin ? 0 : 0.06;
    },
    eyeRoll() {
      return style.bike ? tilt.rotation.z : 0;
    },
    // from the driver's seat only the painted bodywork and the light halos are drawn: the glass, the stripes (slabs through the middle of the body) and the
    // rest would all be in the way, or seen from inside out
    setInside(on) {
      inside = on;
      if (rider) rider.group.visible = !on;
      tilt.traverse((m) => {
        if (!m.isMesh) return;
        if (cockpit.includes(m)) m.visible = on;
        else if (outsideOnly.includes(m)) m.visible = !on;
        else m.visible = !on || m.material === paint || m.material.blending === THREE.AdditiveBlending || bothViews.includes(m);
      });
    },
    setColors(c) {
      basePaint.set(c.body);
      baseStripe.set(c.stripe);
      rims.color.set(c.rims);
      const d = shownDamage;
      shownDamage = -1;
      showDamage(Math.max(0, d));
    },
    // a hit: the body shudders
    dent() {
      jolt = 1;
      joltSide = Math.random() < 0.5 ? -1 : 1;
    },
    // fn(part): called as each part comes off, while it's still in place on the car (to throw a copy)
    onShed(fn) {
      shedHook = fn;
    },
    reset() {
      for (const l of loose) {
        l.gone = false;
        l.obj.visible = true;
      }
      roll = squat = steerAngle = wheelAngle = jolt = 0;
      showDamage(0);
      crashYaw = crashYawV = crashRoll = crashRollV = 0;
      spin.rotation.set(0, 0, 0);
      tilt.rotation.set(0, 0, 0);
      for (const f of flames) f.visible = false;
    },
    // s: { steer, airborne, boosting, crashed, conked, speed, damage: 0..1 }
    animate(dt, s) {
      showDamage(s.damage);
      // battered enough, bits fall off: the mirrors, then the front bumper, the spoiler, the back bumper
      for (const l of loose) {
        if (l.gone || s.damage < l.at) continue;
        l.gone = true;
        shedHook?.(l.obj);
        l.obj.visible = false;
      }
      jolt = Math.max(0, jolt - dt * 4);
      const k = 1 - Math.exp(-dt * 10);
      wheelAngle += (s.speed / wheelR) * dt;
      steerAngle += (s.steer * 0.42 - steerAngle) * k;
      for (const w of wheels) {
        w.spinner.rotation.x = wheelAngle;
        w.pivot.rotation.y = w.front ? -steerAngle : 0;
      }
      steeringSpin.rotation.z = steerAngle * 2.4; // (the steering wheel turns a lot more than the road wheels)
      // the gauges: speed, and revs climbing through each gear (as the engine note does); dead when the engine is
      const v = Math.abs(s.speed), gear = Math.floor(v / GEAR);
      for (const n of needles) {
        let t = Math.min(1, v / SPEEDO_TOP);
        if (n.kind === 'rev') t = s.conked ? 0 : v > 0.5 ? 0.3 + 0.7 * ((v % GEAR) / GEAR) * Math.max(0.5, 1 - gear * 0.04) : 0.12;
        n.g.rotation.z = (0.75 - 1.5 * t) * Math.PI; // (clockwise as the driver sees it, from the bottom left)
      }
      if (style.driver) handsOnWheel(steeringSpin.rotation.z);
      // lean out of turns, squat under boost, and droop the suspension in the air
      let rollTarget = s.airborne || s.crashed ? 0 : s.steer * 0.06 * Math.min(1, s.speed / 20);
      if (style.bike) {
        // a bike leans into the turn, more the faster it's going; the rider tucks in on boost and
        // puts a foot down when it stops
        fork.rotation.y = -steerAngle * 0.8;
        const slow = Math.abs(s.speed) < 1.2 && !s.airborne && !s.crashed;
        footDown += ((slow ? 1 : 0) - footDown) * Math.min(1, dt * 6);
        tuck += ((s.boosting ? 1 : 0) - tuck) * k;
        lean += ((s.airborne || s.crashed ? 0 : s.steer * Math.min(0.55, Math.abs(s.speed) / 30)) - lean) * k;
        rollTarget = lean - footDown * 0.09; // (a little over onto the foot that's down, the left)
        rider.pose(bikePose(fork.rotation.y, tuck, footDown, pose));
      }
      roll += (rollTarget - roll) * k;
      squat += ((s.boosting ? 0.04 : 0) - squat) * k;
      const shudder = jolt * jolt * Math.sin(jolt * 40) * 0.06;
      tilt.rotation.z = roll + shudder * joltSide;
      tilt.rotation.x = -squat + shudder * 0.5;
      for (const w of wheels) w.pivot.position.y = wheelR - (s.airborne ? 0.08 : 0);

      for (const f of flames) {
        f.visible = s.boosting;
        if (s.boosting) f.scale.set(1, 1, 0.7 + Math.random() * 0.6);
      }

      if (s.crashed && s.conked) {
        // the engine died: it just rolls to a stop on its wheels
        spin.rotation.set(0, 0, 0);
        return;
      }
      if (s.crashed) {
        if (crashYawV === 0 && crashRollV === 0) {
          // first frame of the wreck: set it spinning, and rolling if it was fast (a bike always
          // goes over)
          crashYawV = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.min(6, s.speed * 0.15));
          crashRollV = s.speed > 25 ? (Math.random() < 0.5 ? -1 : 1) * Math.min(10, s.speed * 0.2) : 0.001;
          if (style.bike && Math.abs(crashRollV) < 3) crashRollV = (Math.random() < 0.5 ? -1 : 1) * 3;
        }
        crashYaw += crashYawV * dt;
        crashYawV *= Math.exp(-dt * 1.6);
        crashRoll += crashRollV * dt;
        crashRollV *= Math.exp(-dt * 1.4);
        // settle back on its wheels (or its roof) once the roll dies down
        if (Math.abs(crashRollV) < 1.5) {
          // (on its side, for a bike)
          const step = style.bike ? Math.PI / 2 : Math.PI;
          let rest = Math.round(crashRoll / step) * step;
          if (style.bike && Math.abs(rest) < 1) rest = Math.sign(crashRoll || 1) * step;
          crashRoll += (rest - crashRoll) * Math.min(1, dt * 4);
        }
        spin.rotation.set(0, crashYaw, crashRoll);
        return;
      }
      spin.rotation.set(0, 0, 0);
    },
  };
}

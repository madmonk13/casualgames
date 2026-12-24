// Low-poly traffic: sedans, hatchbacks, SUVs, pickups, vans, box trucks, buses and semis, and
// the cable cars and streetcars (traffic.js runs those up and down their lines).
// Each type's parts are merged into one geometry per material and built once, so a vehicle
// is a handful of meshes that share geometry; only the paint material differs between them.
// Vehicles face +z with their origin on the road under their centre.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowGeometry, glowMesh, addLamp, poolMesh } from './nightlights.js';
import { carAtlas, TILE, tileUV, shadeByHeight } from './look.js';
import { Rider, bikeParts, bikePose, BIKE } from './rider.js';

const SPECS = {
  motorbike: { L: BIKE.L, W: BIKE.W, H: 1.8, wheelR: BIKE.wheelR, axles: [BIKE.front, BIKE.rear], bike: true },
  sedan: { L: 4.5, W: 1.8, H: 1.48, wheelR: 0.33, axles: [1.4, -1.4], lower: [0.3, 0.92], cabin: { z0: -1.3, z1: 0.8, y1: 1.42, inset: 0.12 } },
  hatch: { L: 3.9, W: 1.75, H: 1.5, wheelR: 0.31, axles: [1.2, -1.2], lower: [0.3, 0.92], cabin: { z0: -1.85, z1: 0.5, y1: 1.44, inset: 0.1 } },
  suv: { L: 4.8, W: 1.95, H: 1.82, wheelR: 0.4, axles: [1.5, -1.5], lower: [0.4, 1.12], cabin: { z0: -2.3, z1: 0.9, y1: 1.75, inset: 0.1 } },
  pickup: { L: 5.3, W: 2.0, H: 1.86, wheelR: 0.42, axles: [1.7, -1.7], lower: [0.42, 1.12], cabin: { z0: -0.4, z1: 1.2, y1: 1.8, inset: 0.1 }, bed: true },
  van: { L: 5.2, W: 2.0, H: 2.3, wheelR: 0.38, axles: [1.7, -1.8], tall: { y0: 0.38, y1: 2.3, band: [1.4, 1.9] } },
  boxtruck: { L: 7.6, W: 2.4, H: 3.5, wheelR: 0.5, axles: [2.6, -2.4], cab: { z0: 2.0, z1: 3.8, y0: 0.5, y1: 2.6, band: [1.65, 2.25] }, cargo: { z0: -3.8, z1: 1.9, y0: 0.75, y1: 3.5 } },
  bus: { L: 11.5, W: 2.5, H: 3.2, wheelR: 0.52, axles: [3.8, -3.4], tall: { y0: 0.45, y1: 3.2, band: [1.7, 2.6] } },
  cablecar: { L: 8.6, W: 2.45, H: 3.25, wheelR: 0.36, axles: [2.6, -2.6], cable: true },
  streetcar: { L: 13, W: 2.45, H: 3.35, wheelR: 0.36, axles: [4.2, -4.2], cable: true, tram: true },
  semi: { L: 17, W: 2.5, H: 4.0, wheelR: 0.52, axles: [7.2, 4.4, 3.3, -6.2, -7.3], cab: { z0: 5.0, z1: 8.5, y0: 0.6, y1: 3.3, band: [2.1, 2.8] }, cargo: { z0: -8.5, z1: 4.4, y0: 1.25, y1: 4.0 } },
};
export const VEHICLE_TYPES = Object.keys(SPECS);
export const VEHICLE_NAMES = {
  motorbike: 'a motorbike',
  sedan: 'a sedan', hatch: 'a hatchback', suv: 'an SUV', pickup: 'a pickup', van: 'a van',
  boxtruck: 'a box truck', bus: 'a bus', semi: 'a semi truck', cablecar: 'a cable car', streetcar: 'a streetcar',
};

const PAINTS = [0xd8dde2, 0xf4f4f0, 0x23262b, 0xc0392b, 0x2f6fbf, 0x5a6470, 0x2e8b57, 0xe0a33a, 0x7a3e9d, 0x1f4e79, 0xd8dde2, 0xf4f4f0, 0x5a6470];
const BUS_PAINTS = [0xf2b417, 0xf2b417, 0xf4f4f0, 0x2f6fbf];
export function randomPaint(r = Math.random, type = 'sedan') {
  if (type === 'cablecar') return r() < 0.7 ? 0x7d2628 : 0x2c4a78; // maroon, a few in blue
  if (type === 'streetcar') return [0xe0582a, 0xc8302a, 0x3f8a4a, 0x6a4a9a][Math.floor(r() * 4)]; // the streetcars' colours
  const list = type === 'bus' ? BUS_PAINTS : PAINTS;
  return list[Math.floor(r() * list.length)];
}

const paintMats = new Map();
function paintMat(hex) {
  let m = paintMats.get(hex);
  if (!m) paintMats.set(hex, (m = new THREE.MeshLambertMaterial({ color: hex, flatShading: true, vertexColors: true }))); // (the body's baked shading is in its vertex colours)
  m.userData.paint = hex;
  return m;
}
// (dark parts, chrome and the lamps take their detail from the cars' atlas, look.js: each part
// points at its tile, the plain dark or chrome one if nothing fancier)
const atlas = carAtlas();
export const glassMat = new THREE.MeshPhongMaterial({ color: 0x23303d, shininess: 90, specular: 0x8899aa });
const trafficGlass = new THREE.MeshPhongMaterial({ color: 0x23303d, shininess: 90, specular: 0x8899aa, vertexColors: true }); // (a sky-ish sheen toward the top)
export const darkMat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: atlas, flatShading: true });
export const tailMat = new THREE.MeshLambertMaterial({ color: 0xff3a30, emissive: 0xa01010, map: atlas });
export const headMat = new THREE.MeshLambertMaterial({ color: 0xfff6d8, emissive: 0x8a8060, map: atlas });
addLamp(tailMat, 0xff2a1a);
addLamp(headMat, 0xfff2c8);
export const chromeMat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: atlas });
const cargoMat = new THREE.MeshLambertMaterial({ color: 0xeef0f2, flatShading: true });
// one material for every broken-down car's hazard lights, blinked by Terrain.animate()
export const hazardMat = new THREE.MeshLambertMaterial({ color: 0xffa83a, emissive: 0xff9a1a });
// turn signals: shown or hidden per vehicle by the traffic
export const blinkerMat = new THREE.MeshLambertMaterial({ color: 0xffb030, emissive: 0xff8a00 });

function box(w, h, d, x, y, z) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}


// Side profiles for the shaped bodies (z forward, y up): `body` the lower body up to the beltline
// (bonnet, sides, boot), `green` the greenhouse on top of it [cowl, roof front, roof back, deck],
// drawn narrower than the body so the sides step in above the waistline. A type can have a few,
// picked per vehicle.
const SHAPES = {
  sedan: [
    { // saloon
      body: [[-2.25, 0.3], [2.25, 0.3], [2.28, 0.52], [2.2, 0.76], [0.95, 0.9], [-1.5, 0.9], [-2.15, 0.88], [-2.28, 0.72], [-2.28, 0.45]],
      green: [[0.95, 0.9], [0.1, 1.4], [-0.95, 1.42], [-1.55, 0.9]],
    },
    { // fastback
      body: [[-2.25, 0.3], [2.25, 0.3], [2.28, 0.52], [2.2, 0.76], [0.95, 0.9], [-1.9, 0.9], [-2.2, 0.86], [-2.28, 0.7], [-2.28, 0.45]],
      green: [[0.95, 0.9], [0.15, 1.38], [-0.7, 1.4], [-1.95, 0.92]],
    },
    { // estate
      body: [[-2.25, 0.3], [2.25, 0.3], [2.28, 0.52], [2.2, 0.76], [0.95, 0.9], [-2.15, 0.9], [-2.28, 0.78], [-2.28, 0.45]],
      green: [[0.95, 0.9], [0.1, 1.4], [-2.0, 1.42], [-2.17, 0.92]],
    },
  ],
  hatch: [{
    body: [[-1.95, 0.3], [1.95, 0.3], [1.98, 0.52], [1.9, 0.76], [0.75, 0.92], [-1.88, 0.92], [-1.98, 0.8], [-1.98, 0.45]],
    green: [[0.75, 0.92], [0.0, 1.44], [-1.6, 1.46], [-1.9, 0.94]],
  }],
  suv: [{
    body: [[-2.4, 0.4], [2.4, 0.4], [2.42, 0.65], [2.35, 0.98], [1.1, 1.12], [-2.28, 1.12], [-2.4, 1.0], [-2.42, 0.55]],
    green: [[1.1, 1.12], [0.35, 1.76], [-2.1, 1.78], [-2.3, 1.14]],
  }],
  pickup: [{
    body: [[-2.65, 0.42], [2.65, 0.42], [2.68, 0.7], [2.6, 1.05], [1.35, 1.12], [-2.6, 1.12], [-2.68, 0.95], [-2.68, 0.55]],
    green: [[1.35, 1.12], [0.7, 1.8], [-0.25, 1.82], [-0.4, 1.12]],
  }],
};
export const variants = (type) => SHAPES[type]?.length ?? 1;

// the same outline grown outward by d along every edge (corners mitred)
function inflate(points, d) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [z0, y0] = points[i], [z1, y1] = points[(i + 1) % points.length];
    area += z0 * y1 - z1 * y0;
  }
  const out = Math.sign(area) || 1, n = points.length;
  const normal = (a, b) => {
    const dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy) || 1;
    return [(dy / l) * out, (-dz / l) * out];
  };
  return points.map((p, i) => {
    const n1 = normal(points[(i - 1 + n) % n], p), n2 = normal(p, points[(i + 1) % n]);
    let mz = n1[0] + n2[0], my = n1[1] + n2[1];
    const k = Math.max(0.3, (mz * n2[0] + my * n2[1]) / (Math.hypot(mz, my) || 1)), l = Math.hypot(mz, my) || 1;
    return [p[0] + ((mz / l) * d) / k, p[1] + ((my / l) * d) / k];
  });
}

// a side profile extruded across `width`, centred on x = 0
function profileGeo(points, width) {
  const sh = new THREE.Shape();
  points.forEach(([z, y], i) => (i ? sh.lineTo(z, y) : sh.moveTo(z, y)));
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: width, bevelEnabled: false });
  g.rotateY(-Math.PI / 2); // shape x -> +z, extrusion -> -x
  g.translate(width / 2, 0, 0);
  return g;
}
// a flat panel across `width` between two profile points, lifted `lift` off the face (windscreens)
function panel(a, b, width, lift, x = 0) {
  const dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy);
  const ny = -dz / l, nz = dy / l; // (the outward normal, for a pair running up and back from the nose)
  return new THREE.BoxGeometry(width, 0.03, l).rotateX(-Math.atan2(dy, dz)).translate(x, (a[1] + b[1]) / 2 + ny * lift, (a[0] + b[0]) / 2 + nz * lift);
}
// a wheel arch: a dark half disc on the body side behind the tyre, a little bigger than it
function arch(r, x, z) {
  return new THREE.CylinderGeometry(r + 0.1, r + 0.1, 0.03, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(x, r, z);
}

// Parts for one type (and body variant), grouped by material key: paint, glass, dark, cargo,
// tail, head, chrome, and the blinkers.
function partsFor(type, variant = 0) {
  const s = SPECS[type];
  if (s.bike) return bikeTraffic(s);
  const P = { paint: [], glass: [], dark: [], cargo: [], tail: [], head: [], chrome: [], blinkL: [], blinkR: [] };
  const { L, W } = s;
  let tailY = 0.8, headY = 0.75, frontZ = L / 2, rearZ = -L / 2, mirror = null, nose = null;
  const shape = SHAPES[type]?.[variant % SHAPES[type].length];
  if (shape) {
    // the lower body, and the greenhouse on it, 9 cm in each side
    const GW = W - 0.18;
    P.paint.push(profileGeo(shape.body, W));
    const [cowl, rf, rb, deck] = shape.green;
    P.paint.push(profileGeo(shape.green, GW));
    // the glass: the greenhouse grown a little all round (so it shows in front of the paint), but
    // ducking under the painted roof along the top
    const [gc, gf, gb, gd] = inflate(shape.green, 0.025);
    const glass = [gc, gf, [rf[0] - 0.12, rf[1] - 0.06], [rb[0] + 0.1, rb[1] - 0.06], gb, gd];
    P.glass.push(profileGeo(glass, GW + 0.04));
    // pillars: the windscreen's and the back window's edges, and one between the side windows
    const mid = (rf[0] + rb[0]) / 2 - 0.1;
    for (const sx of [-1, 1]) {
      P.paint.push(new THREE.BoxGeometry(0.03, rf[1] - cowl[1] - 0.04, 0.12).translate(sx * (GW / 2 + 0.025), (rf[1] + cowl[1]) / 2, mid));
      // door lines down the side, and a dark sill
      for (const zl of [cowl[0] - 0.1, mid]) P.dark.push(new THREE.BoxGeometry(0.02, cowl[1] - s.wheelR - 0.12, 0.035).translate(sx * (W / 2 + 0.01), (cowl[1] + s.wheelR + 0.12) / 2, zl));
      P.dark.push(new THREE.BoxGeometry(0.03, 0.09, L - 1.4).translate(sx * (W / 2 + 0.01), shape.body[0][1] + 0.1, 0));
    }
    // the back of the cab, for the pickup's load bed
    if (s.bed) {
      const bz0 = -L / 2 + 0.05, bz1 = deck[0];
      const y1 = deck[1];
      for (const sx of [-1, 1]) P.paint.push(new THREE.BoxGeometry(0.08, 0.42, bz1 - bz0).translate(sx * (W / 2 - 0.04), y1 + 0.21, (bz0 + bz1) / 2));
      P.paint.push(new THREE.BoxGeometry(W - 0.16, 0.42, 0.08).translate(0, y1 + 0.21, bz0 + 0.04));
      P.dark.push(new THREE.BoxGeometry(W - 0.22, 0.05, bz1 - bz0 - 0.1).translate(0, y1 + 0.025, (bz0 + bz1) / 2));
    }
    const sill = shape.body[0][1];
    // bumpers: dark bands across the nose and tail
    P.dark.push(box(W + 0.06, 0.2, 0.12, 0, sill + 0.12, L / 2 + 0.02), box(W + 0.06, 0.2, 0.12, 0, sill + 0.12, -L / 2 - 0.02));
    tailY = cowl[1] - 0.16;
    headY = shape.body[3][1] - 0.12;
    frontZ = shape.body[3][0] + 0.06;
    rearZ = shape.body[shape.body.length - 2][0] - 0.02;
    mirror = { y: cowl[1] + 0.1, z: cowl[0] - 0.15, x: GW / 2 };
    nose = { y: headY - 0.02, z: frontZ, w: W * 0.42, h: 0.16 };
  } else if (s.tram) {
    // a streetcar: low floor in its colour, a long band of glass, a white roof line, the
    // pantograph up on top to the wire
    const y0 = 0.42, belt = 1.0, win = [1.05, 2.45], eave = 3.0;
    P.paint.push(box(W, belt - y0, L, 0, (y0 + belt) / 2, 0));
    P.glass.push(box(W + 0.02, win[1] - win[0], L - 0.4, 0, (win[0] + win[1]) / 2, 0));
    P.paint.push(box(W, 0.3, L, 0, win[1] + 0.15, 0)); // the colour band over the windows
    P.cargo.push(box(W - 0.04, eave - win[1] - 0.3, L - 0.2, 0, (win[1] + 0.3 + eave) / 2, 0)); // the white roof line
    for (const sz of [-1, 1]) {
      P.glass.push(box(W - 0.3, win[1] - win[0] + 0.2, 0.05, 0, (win[0] + win[1]) / 2 + 0.1, sz * (L / 2 + 0.01))); // the windscreens
      P.paint.push(box(W - 0.06, belt - y0, 0.1, 0, (y0 + belt) / 2, sz * (L / 2 + 0.03)));
    }
    for (const sx of [-1, 1]) for (const zd of [-L / 4, L / 4]) P.dark.push(box(0.04, win[1] - 0.6, 1.3, sx * (W / 2 + 0.02), (0.6 + win[1]) / 2, zd)); // the doors
    P.dark.push(box(W - 0.6, 0.3, 3.0, 0, eave + 0.15, 0)); // the gear on the roof
    P.chrome.push(box(0.06, 1.1, 0.06, 0, eave + 0.85, 0.6), box(1.4, 0.05, 0.1, 0, eave + 1.4, 0.9)); // the pantograph
    P.dark.push(box(W - 0.4, 0.2, L - 0.6, 0, y0 - 0.1, 0)); // the running gear
    tailY = headY = belt - 0.25;
    frontZ = L / 2 + 0.06;
    rearZ = -L / 2;
  } else if (s.cable) {
    // a cable car: maroon below, cream above, a closed cabin at each end with windows all round,
    // the open middle with its posts and the bench down the centre, a clerestory roof on top
    const END = 2.5, y0 = 0.42, belt = 1.3, win = [1.55, 2.45], eave = 2.85;
    P.paint.push(box(W, belt - y0, L, 0, (y0 + belt) / 2, 0));
    P.cargo.push(box(W - 0.06, 0.25, L, 0, belt + 0.125, 0)); // the cream band under the windows
    for (const sz of [-1, 1]) {
      const zc = sz * (L / 2 - END / 2);
      P.cargo.push(box(W - 0.06, eave - belt - 0.25, END, 0, (belt + 0.25 + eave) / 2, zc)); // the closed ends
      P.glass.push(box(W + 0.02, win[1] - win[0], END - 0.5, 0, (win[0] + win[1]) / 2, zc)); // their windows
      P.glass.push(box(W - 0.5, win[1] - win[0], 0.04, 0, (win[0] + win[1]) / 2, sz * (L / 2 + 0.01)));
      P.paint.push(box(W - 0.06, 0.16, 0.06, 0, belt + 0.06, sz * (L / 2 + 0.02))); // a maroon dash
    }
    const mid = L - 2 * END;
    for (const sx of [-1, 1]) {
      for (let i = 0; i <= 4; i++) P.chrome.push(box(0.07, eave - belt, 0.07, sx * (W / 2 - 0.08), (belt + eave) / 2, -mid / 2 + (i * mid) / 4)); // the posts
    }
    P.dark.push(box(0.9, 0.5, mid - 0.2, 0, belt + 0.25, 0)); // the bench
    P.cargo.push(box(W + 0.16, 0.12, L + 0.2, 0, eave + 0.06, 0)); // the roof
    P.paint.push(box(W * 0.55, 0.26, L - 0.8, 0, eave + 0.25, 0)); // the clerestory
    P.dark.push(box(W - 0.4, 0.2, L - 0.6, 0, y0 - 0.1, 0)); // the running gear
    for (const sz of [-1, 1]) P.dark.push(box(W - 0.2, 0.12, 0.3, 0, y0 + 0.2, sz * (L / 2 + 0.12))); // the fenders
    tailY = headY = belt - 0.25;
    frontZ = L / 2 + 0.04;
    rearZ = -L / 2;
  } else if (s.tall) {
    // a van or a bus: a box with a rounded, raked front and a big windscreen
    const t = s.tall, rake = type === 'bus' ? 0.25 : 0.85;
    const pts = [[-L / 2, t.y0], [L / 2, t.y0], [L / 2 + 0.03, t.band[0] - 0.3], [L / 2 - rake * 0.35, t.band[0]], [L / 2 - rake, t.y1 - 0.08], [L / 2 - rake - 0.12, t.y1], [-L / 2 + 0.1, t.y1], [-L / 2, t.y1 - 0.12]];
    P.paint.push(profileGeo(pts, W));
    P.glass.push(box(W + 0.04, t.band[1] - t.band[0], L - rake - 0.9, 0, (t.band[0] + t.band[1]) / 2, -rake / 2 - 0.1));
    P.glass.push(panel([L / 2 - rake * 0.35, t.band[0] + 0.05], [L / 2 - rake + 0.02, t.y1 - 0.15], W - 0.24, 0.03));
    P.dark.push(box(W + 0.08, 0.24, 0.14, 0, t.y0 + 0.1, L / 2 + 0.02), box(W + 0.08, 0.24, 0.14, 0, t.y0 + 0.1, -L / 2 - 0.02));
    for (const sx of [-1, 1]) P.dark.push(new THREE.BoxGeometry(0.03, 0.1, L - 0.6).translate(sx * (W / 2 + 0.01), t.y0 + 0.12, 0));
    if (type === 'bus') {
      // the destination board over the windscreen, and the doors down the kerb side
      P.head.push(tileUV(box(W - 0.7, 0.26, 0.05, 0, t.y1 - 0.2, L / 2 - rake - 0.09), TILE.white));
      for (const zd of [L / 2 - 1.6, -0.6]) P.glass.push(box(0.04, t.y1 - t.y0 - 0.5, 1.1, -(W / 2 + 0.01), (t.y0 + t.y1) / 2 - 0.05, zd));
    }
    tailY = t.y0 + 0.55;
    headY = t.y0 + 0.45;
    frontZ = L / 2 + 0.04;
    mirror = { y: t.band[0] + 0.1, z: L / 2 - rake * 0.4, x: W / 2 };
    nose = { y: t.y0 + 0.55, z: L / 2 + 0.035, w: W * 0.5, h: 0.22 };
  } else {
    // a truck: a cab with a raked windscreen, and the box (or trailer) behind it
    const c = s.cab, g = s.cargo;
    const pts = [[c.z0, c.y0], [c.z1, c.y0], [c.z1 + 0.04, c.band[0] - 0.2], [c.z1 - 0.12, c.band[0]], [c.z1 - 0.4, c.y1 - 0.05], [c.z1 - 0.55, c.y1], [c.z0, c.y1]];
    P.paint.push(profileGeo(pts, W));
    P.glass.push(box(W + 0.04, c.band[1] - c.band[0], c.z1 - c.z0 - 1.0, 0, (c.band[0] + c.band[1]) / 2, (c.z0 + c.z1) / 2 - 0.35));
    P.glass.push(panel([c.z1 - 0.12, c.band[0] + 0.04], [c.z1 - 0.38, c.y1 - 0.1], W - 0.3, 0.03));
    P.cargo.push(box(W + 0.04, g.y1 - g.y0, g.z1 - g.z0, 0, (g.y0 + g.y1) / 2, (g.z0 + g.z1) / 2));
    P.dark.push(box(W - 0.3, 0.32, L - 0.2, 0, 0.62, 0));
    P.dark.push(box(W + 0.12, 0.24, 0.14, 0, c.y0 + 0.1, L / 2 + 0.03), box(W + 0.12, 0.24, 0.14, 0, 0.7, -L / 2));
    tailY = 0.95;
    headY = c.y0 + 0.4;
    frontZ = L / 2 + 0.06;
    mirror = { y: c.band[0] + 0.15, z: c.z1 - 0.3, x: W / 2 };
    nose = { y: c.y0 + 0.75, z: c.z1 + 0.045, w: W * 0.55, h: 0.5 };
  }
  // the grille, the number plates and the wing mirrors
  if (nose) P.dark.push(tileUV(box(nose.w, nose.h, 0.04, 0, nose.y, nose.z), TILE.grille));
  if (!s.cable) P.chrome.push(tileUV(box(0.5, 0.12, 0.03, 0, Math.max(0.35, headY - 0.3), frontZ + 0.05), TILE.plate), tileUV(box(0.5, 0.12, 0.03, 0, tailY - 0.25, rearZ - 0.09), TILE.plate));
  if (mirror) {
    for (const sx of [-1, 1]) {
      P.dark.push(box(0.16, 0.04, 0.05, sx * (mirror.x + 0.06), mirror.y - 0.04, mirror.z));
      P.paint.push(box(0.1, 0.14, 0.18, sx * (mirror.x + 0.17), mirror.y, mirror.z));
    }
  }
  for (const sx of [-1, 1]) {
    P.tail.push(tileUV(box(0.36, 0.14, 0.05, sx * (W / 2 - 0.28), tailY, rearZ - 0.02), TILE.lens));
    P.head.push(tileUV(box(0.34, 0.13, 0.05, sx * (W / 2 - 0.3), headY, frontZ + 0.02), TILE.lens));
    const bl = sx > 0 ? P.blinkL : P.blinkR;
    bl.push(box(0.14, 0.14, 0.06, sx * (W / 2 - 0.06), tailY, rearZ - 0.03), box(0.12, 0.1, 0.06, sx * (W / 2 - 0.05), headY, frontZ + 0.03));
  }
  // after dark: halos round the tail lights
  const glow = glowGeometry({
    tails: [-1, 1].map((sx) => [sx * (W / 2 - 0.28), tailY, rearZ]),
    size: W > 2.2 ? 1.2 : 1,
  });
  // wheels: a treaded tyre with the wheel's face (sidewall, spoked rim, hub) on its outside, under
  // a dark arch on the body side
  const tw = type === 'semi' || type === 'boxtruck' || type === 'bus' ? 0.4 : s.cable ? 0.2 : 0.26;
  for (const z of s.axles) {
    for (const sx of [-1, 1]) {
      // the tyres stand proud of the body sides: flush faces flicker through each other at a distance
      const x = sx * (W / 2 - tw / 2 + 0.09);
      P.dark.push(tileUV(new THREE.CylinderGeometry(s.wheelR, s.wheelR, tw, 16, 1, true).rotateZ(Math.PI / 2).translate(x, s.wheelR, z), TILE.tread));
      P.dark.push(tileUV(new THREE.CircleGeometry(s.wheelR, 18).rotateY((sx * Math.PI) / 2).translate(x + (sx * tw) / 2, s.wheelR, z), TILE.wheel));
      P.dark.push(tileUV(new THREE.CircleGeometry(s.wheelR, 10).rotateY((-sx * Math.PI) / 2).translate(x - (sx * tw) / 2, s.wheelR, z), TILE.dark));
      P.dark.push(arch(s.wheelR, sx * (W / 2 + 0.005), z));
    }
  }
  return finish(P, glow, s);
}

// a motorbike and its rider (rider.js), all in one piece: the rider's helmet takes the paint
function bikeTraffic(s) {
  const B = bikeParts(), r = BIKE.wheelR;
  const P = { paint: [], glass: [], dark: [], chrome: [], tail: [], head: [] };
  for (const part of [B.body, B.fork]) for (const [k, list] of Object.entries(part)) P[k].push(...list);
  P.head.push(tileUV(B.lamp, TILE.lens));
  P.glass.push(B.screen);
  for (const z of [BIKE.front, BIKE.rear]) for (const [k, list] of Object.entries(B.wheel)) P[k].push(...list.map((g) => g.clone().translate(0, r, z)));
  const rider = new Rider({}, { size: 0.9 });
  rider.pose(bikePose());
  const KEY = { helmet: 'paint', jacket: 'dark', trousers: 'dark', dark: 'dark', glass: 'glass', scarf: 'chrome' };
  for (const [k, list] of Object.entries(rider.bake())) P[KEY[k]].push(...list);
  const glow = glowGeometry({ tails: [[0, BIKE.tail[0], BIKE.tail[1]]], size: 0.55 });
  return finish(P, glow, s);
}

function finish(P, glow, s) {
  // every other part takes its key's plain tile
  const plain = { dark: TILE.dark, chrome: TILE.chrome, head: TILE.white, tail: TILE.white };
  const out = { glow };
  for (const [k, list] of Object.entries(P)) {
    if (!list.length) continue;
    out[k] = mergeGeometries(list.map((g) => {
      if (plain[k] && !g.userData.tiled) tileUV(g, plain[k]);
      return g.index ? g.toNonIndexed() : g;
    }));
  }
  // the body's baked shading: darker low down, toward the sills; the glass with a sheen of sky at the top
  if (out.paint) shadeByHeight(out.paint, 0.25, Math.max(1.0, s.H * 0.72), 0.6, 1.0);
  if (out.glass) shadeByHeight(out.glass, s.H * 0.45, s.H, 0.8, 1.7);
  return out;
}

const cache = new Map();
const MAT = { glass: trafficGlass, dark: darkMat, cargo: cargoMat, tail: tailMat, head: headMat, chrome: chromeMat, blinkL: blinkerMat, blinkR: blinkerMat };

// Where the steam rises from a broken-down car's raised bonnet: [height above the road, z from the middle].
export function steamPoint(type) {
  const s = SPECS[type];
  return [(s.cabin ? s.lower[1] : s.tall ? s.tall.y0 + 0.8 : s.cab.y0 + 1.4) + 0.3, s.L / 2 - 0.6];
}

// Raised bonnet and hazard lights for a broken-down car (the steam is Smoke's job).
function brokenExtras(s, paint) {
  const g = new THREE.Group();
  const top = s.cabin ? s.lower[1] : s.tall ? s.tall.y0 + 0.8 : s.cab.y0 + 1.4;
  const hoodLen = s.cabin ? s.L / 2 - s.cabin.z1 - 0.1 : 0.9;
  // hinged at its back edge (by the windscreen) and swung up at the front
  const hood = new THREE.Mesh(shadeByHeight(new THREE.BoxGeometry(s.W - 0.1, 0.05, hoodLen).translate(0, 0, hoodLen / 2), -2, -1), paintMat(paint));
  hood.position.set(0, top + 0.02, s.cabin ? s.cabin.z1 + 0.05 : s.L / 2 - hoodLen);
  hood.rotation.x = -0.9;
  hood.castShadow = true;
  g.add(hood);
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.08), hazardMat);
    h.position.set(sx * (s.W / 2 - 0.08), (s.cabin ? s.lower[1] : 1.0) - 0.1, sz * (s.L / 2 + 0.04));
    g.add(h);
  }
  return g;
}

// Returns { group, spec, blinkers: [left, right], pool } (pool: its headlights' light, see nightlights.js)
// (variant: a number in [0, 1) to pick one of the type's body shapes; 0 for the first)
export function buildVehicle(type, paint, { broken = false, variant = 0 } = {}) {
  const vi = Math.floor(variant * variants(type));
  const key = `${type}:${vi}`;
  let parts = cache.get(key);
  if (!parts) cache.set(key, (parts = partsFor(type, vi)));
  const s = SPECS[type];
  const group = new THREE.Group();
  const blinkers = [];
  for (const [k, geo] of Object.entries(parts)) {
    if (k === 'glow') {
      if (!broken) group.add(glowMesh(geo)); // a broken-down car's lights are off
      continue;
    }
    const mesh = new THREE.Mesh(geo, k === 'paint' ? paintMat(paint) : MAT[k]);
    mesh.castShadow = k === 'paint' || k === 'cargo';
    if (k === 'blinkL' || k === 'blinkR') {
      mesh.visible = false;
      blinkers[k === 'blinkL' ? 0 : 1] = mesh;
    }
    group.add(mesh);
  }
  if (broken) group.add(brokenExtras(s, paint));
  // after dark, its headlights' light on the road ahead (one lamp on a motorbike; none broken down).
  // It starts at half its reach: whoever drives it can let it out to what's clear ahead (setPool)
  let pool = null;
  if (!broken) group.add((pool = poolMesh(s.W + 1.6, Math.min(18, 10 + s.W * 2.5), s.L / 2 + 0.1, { single: !!s.bike, reach: 0.5 })));
  return { group, spec: s, blinkers, pool };
}
buildVehicle.spec = (type) => SPECS[type];

// How a traffic vehicle shows its dents (v.dmg, from bump.js; WRECK of them wrecks it): the body
// crumples a little shorter and squatter, the paint goes scuffed and dull, and once it's wrecked
// the bonnet's up and the hazards blink (main.js adds the steam). Only a dented car gets its own
// paint material (and loses it again when it's recycled clean); nothing changes per frame, so it
// costs nothing to draw.
const GRIME = new THREE.Color(0x3b3833);
export function damageLook(v, wreckAt) {
  const g = v.group;
  if (!g?.isObject3D || v.spec?.bike) return;
  const d = v.dmg ?? 0, k = Math.min(1, d / wreckAt);
  g.scale.set(1 - 0.03 * k, 1 - 0.06 * k, 1 - 0.07 * k);
  for (const m of g.children) {
    if (!m.isMesh || m.material?.userData?.paint === undefined) continue;
    const hex = m.material.userData.paint;
    if (d > 0) {
      if (!m.material.userData.dented) {
        m.material = m.material.clone();
        m.material.userData = { paint: hex, dented: true };
      }
      m.material.color.setHex(hex).lerp(GRIME, 0.45 * k);
    } else if (m.material.userData.dented) {
      m.material.dispose();
      m.material = paintMat(hex);
    }
  }
  const wreck = g.userData.wreck;
  if (v.wrecked && !wreck) {
    const paint = g.children.find((m) => m.material?.userData?.paint !== undefined)?.material.userData.paint ?? 0x888888;
    g.add((g.userData.wreck = brokenExtras(v.spec, paint)));
  } else if (!v.wrecked && wreck) {
    g.remove(wreck);
    g.userData.wreck = null;
  }
}

// A type's parts, grouped by material key (paint, glass, dark, …; plus glow and the blinkers),
// and the material for each key but paint: for drawing many parked copies as instanced meshes
export function vehicleParts(type) {
  const key = `${type}:0`;
  let parts = cache.get(key);
  if (!parts) cache.set(key, (parts = partsFor(type, 0)));
  return { parts, mats: MAT };
}

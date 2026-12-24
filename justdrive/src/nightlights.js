// Lights after dark. Mostly faked so they cost next to nothing: the lamp materials glow brighter and
// soft halos sit round the tail lights (each vehicle's glow is one merged mesh, one draw call, with a
// single additive material, so the whole lot fades in and out with one opacity).
//
// Headlights light what they shine on, rather than glowing on top of it:
//   your car: a real spotlight in each headlight (one, on the motorcycle: addHeadlamps), so the
//     street, the kerbs, the buildings and the cars ahead all catch it, brighter close up and fading
//     off with distance. Left out on low graphics.
//   traffic, the police and your rivals (and you, on low graphics): a pool of light on the road
//     ahead of each one (poolMesh), drawn so it multiplies the road's own colour rather than adding
//     to it: white paint lights up, asphalt only a little, as real light would. The traffic's stop
//     short of whatever's in front and of the next intersection (setPool), so they don't paint
//     across the back of a car or round a corner into a wall.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// a soft round spot, for the halos
const glowTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
})();

const glowMat = new THREE.MeshBasicMaterial({
  map: glowTex, vertexColors: true, transparent: true, opacity: 0, depthWrite: false,
  blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
});
glowMat.visible = false;

const TAIL = new THREE.Color(0xff2a1e);
const HEAD = new THREE.Color(0xfff6dc);

function quad(w, h, color, strength) {
  const g = new THREE.PlaneGeometry(w, h);
  const n = g.attributes.position.count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(cols, i * 3);
  for (let i = 0; i < cols.length; i++) cols[i] *= strength;
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

// One vehicle's tail-light halos, in its own frame (z forward, y up, ground at 0):
// tails/heads: [[x, y, z], ...] lamp centres. The halos stand well clear of the body: bumpers and
// lamps poke out a few centimetres, and a halo cutting through them flickers as the car moves.
const HALO_GAP = 0.25;
export function glowGeometry({ tails = [], heads = [], size = 1 }) {
  const parts = [];
  for (const [x, y, z] of tails) parts.push(quad(1.2 * size, 0.75 * size, TAIL, 1).rotateY(Math.PI).translate(x, y, z - HALO_GAP));
  for (const [x, y, z] of heads) parts.push(quad(1.0 * size, 0.7 * size, HEAD, 0.8).translate(x, y, z + HALO_GAP));
  return mergeGeometries(parts);
}

export function glowMesh(geo) {
  const m = new THREE.Mesh(geo, glowMat);
  m.renderOrder = 2; // after the opaque world
  return m;
}

// ---------- headlight pools ----------
// The shape of the light from headlights on the road, as a mask (r, g, b the same): from a pair, two
// lobes side by side from the nose, spreading and merging further out; from one (a motorbike), a
// single lobe. Brightest a few metres ahead, fading out toward the far end and softly at the edges.
function poolTexture(lobes) {
  const W = 64, H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H);
  for (let j = 0; j < H; j++) {
    const v = j / (H - 1); // 0 at the nose, 1 at the far end
    const along = Math.min(1, v / 0.08) * (1 - THREE.MathUtils.smoothstep(v, 0.35, 1)) ** 1.3;
    for (let i = 0; i < W; i++) {
      const u = (i / (W - 1)) * 2 - 1; // -1..1 across
      let k = 0;
      for (const lx of lobes) {
        const spread = (lobes.length > 1 ? 0.34 : 0.3) + v * 0.5; // each lobe widens with distance
        const d = (u - lx * (1 - v * 0.7)) / spread;
        k += Math.exp(-d * d * 2.2) * (lobes.length > 1 ? 0.62 : 1); // (a pair overlaps in the middle)
      }
      k *= 1 - THREE.MathUtils.smoothstep(Math.abs(u), 0.8, 1); // (soft at the sides, never cut off)
      const val = Math.round(255 * Math.min(1, k * along));
      const o = (j * W + i) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = val;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; // (row 0, the nose, at v = 0)
  return t;
}

// result = road * (1 + light): the pool scales whatever's under it, so it reads as light on the
// road's own colour. It fades out with the fog's distance (the fog is drawn into the road already).
// (both kinds share the strength and fade)
const poolShared = {
  uColor: { value: new THREE.Color(1.0, 0.82, 0.55) }, // (warm, against the blue of the night)
  uStrength: { value: 0 },
  uFade: { value: new THREE.Vector2(60, 200) },
};
const poolMat = (lobes) => {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...poolShared, map: { value: poolTexture(lobes) } },
    vertexShader: `
      varying vec2 vUv;
      varying float vDepth;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D map;
      uniform vec3 uColor;
      uniform float uStrength;
      uniform vec2 uFade;
      varying vec2 vUv;
      varying float vDepth;
      void main() {
        float k = texture2D(map, vUv).r * uStrength * (1.0 - smoothstep(uFade.x, uFade.y, vDepth));
        gl_FragColor = vec4(uColor * k, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.OneFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  m.visible = false;
  return m;
};
const PAIR = poolMat([-0.4, 0.4]), SINGLE = poolMat([0]);

// A pool len metres long and w wide, on the road from the nose (z, in its vehicle's frame) forward.
// single: from one headlight (a motorbike). Starts at full length times `reach`.
const poolGeos = new Map();
export function poolMesh(w, len, z, { single = false, reach = 1 } = {}) {
  const key = `${w.toFixed(2)}:${len}`;
  let g = poolGeos.get(key);
  if (!g) {
    g = new THREE.PlaneGeometry(w, len).rotateX(-Math.PI / 2).translate(0, 0.04, len / 2);
    // (laid flat, the plane's v = 1 edge ends up at the nose: flip v so the nose is at v = 0, row 0)
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) < 0.5 ? 1 : 0);
    poolGeos.set(key, g);
  }
  const m = new THREE.Mesh(g, single ? SINGLE : PAIR);
  m.position.z = z;
  m.scale.z = reach;
  m.userData.len = len;
  m.renderOrder = 1; // (after the road, before the halos)
  m.frustumCulled = false; // (it's scaled; cheap anyway)
  m.castShadow = m.receiveShadow = false;
  return m;
}

// switch a pool between a pair's and a single lamp's light
export function poolSingle(mesh, single) {
  mesh.material = single ? SINGLE : PAIR;
}

// Shorten a pool to stop `free` metres ahead of where it starts (Infinity: nothing in the way). It
// reaches a little past the thing it hits, so the light spills onto it, and eases in and out.
export function setPool(mesh, free, dt) {
  const target = Math.min(1, Math.max(0.05, (free + 1) / mesh.userData.len));
  mesh.scale.z += (target - mesh.scale.z) * Math.min(1, dt * 10);
}

// The pools fade out with the fog: near and far, as the fog's are
export function setPoolFade(near, far) {
  poolShared.uFade.value.set(near * 0.6, far * 0.9);
}

// ---------- your headlamps ----------
// A spotlight in each headlight, aimed a little down the road ahead. Always in the scene (adding or
// removing a light rebuilds every shader), just at no strength by day. Each has a share of the
// strength: 1 apiece for a car's pair; on the motorcycle one carries a single lamp's and the other
// none (rather than taking a light out).
const HEADLAMP = 152; // one headlight's strength at full night (candela)
const headlamps = [];
let lampK = 0;
export function addHeadlamps(parent) {
  for (let i = 0; i < 2; i++) {
    const l = new THREE.SpotLight(0xffe7c4, 0, 120, 0.42, 0.75, 1.25);
    l.castShadow = false;
    l.userData.share = 1;
    parent.add(l, l.target);
    headlamps.push(l);
  }
  return headlamps;
}
export function shareHeadlamp(l, share) {
  l.userData.share = share;
  l.intensity = HEADLAMP * lampK * share;
}

// lamp materials that glow brighter after dark: { mat, day, night } emissive colours
const lamps = [];
export function addLamp(mat, nightEmissive) {
  lamps.push({ mat, day: mat.emissive.clone(), night: new THREE.Color(nightEmissive) });
}

// dark: 0 by day, 1 at full night
export function setNight(dark) {
  const k = THREE.MathUtils.smoothstep(dark, 0.25, 0.85);
  glowMat.opacity = k;
  glowMat.visible = k > 0.01;
  poolShared.uStrength.value = 1.76 * k;
  PAIR.visible = SINGLE.visible = k > 0.01;
  lampK = k;
  for (const l of headlamps) l.intensity = HEADLAMP * k * l.userData.share;
  for (const l of lamps) l.mat.emissive.copy(l.day).lerp(l.night, k);
}

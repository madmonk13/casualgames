// Gulls, wheeling over the piers and along the beach. One InstancedMesh for the lot (one draw
// call), the wings flapped in the vertex shader; hidden whenever the sea's out of sight.

import * as THREE from 'three';
import { mulberry32 } from './rng.js';

const SEEN = 420; // as far off as they show (the fog has them by then anyway)

export class Gulls {
  // flocks: [{ x, z, y (the lowest they fly), r (how wide they wheel), n (how many) }]
  constructor(scene, flocks) {
    const r = mulberry32(4242);
    this.flocks = flocks;
    this.birds = [];
    for (const f of flocks) {
      for (let k = 0; k < f.n; k++) {
        this.birds.push({
          f, r: f.r * (0.35 + 0.65 * r()), y: f.y + r() * 14, a: r() * Math.PI * 2,
          w: (r() < 0.5 ? -1 : 1) * (7 + r() * 4), // (metres a second, either way round)
          ox: (r() - 0.5) * f.r, oz: (r() - 0.5) * f.r, seed: r() * 10,
        });
      }
    }
    const n = this.birds.length;
    const geo = birdGeometry();
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(this.birds.map((b) => b.seed)), 1));
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x333639 });
    this.time = { value: 0 };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.time;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aSeed;\nuniform float uTime;')
        // a few beats, then a glide with the wings held up a little; the tips bend more than the elbows
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float beating = smoothstep(-0.2, 0.5, sin(uTime * 0.7 + aSeed * 3.0));
          float flap = mix(0.18, sin(uTime * 9.0 + aSeed * 7.0) * 0.5 + 0.1, beating);
          transformed.y += abs(position.x) * flap;`);
    };
    mat.customProgramCacheKey = () => 'gulls';
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  // at: the camera; seaside: could you see the sea from there at all?
  update(dt, at, seaside) {
    this.time.value += dt;
    this.mesh.visible = seaside && this.flocks.some((f) => Math.hypot(f.x - at.x, f.z - at.z) < SEEN);
    if (!this.mesh.visible) return;
    const t = this.time.value;
    this.birds.forEach((b, k) => {
      b.a += (dt * b.w) / b.r;
      const way = Math.sign(b.w);
      E.set(0, -b.a + (way > 0 ? 0 : Math.PI), way * 0.35); // (leaning into the turn)
      Q.setFromEuler(E);
      V.set(b.f.x + b.ox + Math.cos(b.a) * b.r, b.y + Math.sin(t * 0.4 + b.seed) * 2.5, b.f.z + b.oz + Math.sin(b.a) * b.r);
      this.mesh.setMatrixAt(k, M.compose(V, Q, SIZE));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), SIZE = new THREE.Vector3(1.7, 1.7, 1.7);
const E = new THREE.Euler(0, 0, 0, 'YXZ');

// a gull, facing +z: a white body and tail, grey wings with black tips (a bit over life size, or
// you'd never see them)
function birdGeometry() {
  const pos = [], col = [];
  const tri = (a, b, c, hex) => {
    const k = new THREE.Color(hex);
    for (const p of [a, b, c]) {
      pos.push(...p);
      col.push(k.r, k.g, k.b);
    }
  };
  const WHITE = 0xf6f6f2, GREY = 0xc3c9cf, TIP = 0x2c2f34, BEAK = 0xe8a33a;
  // the body: a long diamond
  const nose = [0, 0.02, 0.55], tail = [0, 0.02, -0.6], top = [0, 0.13, 0.05], bottom = [0, -0.14, 0.05], l = [-0.13, 0, 0.05], r = [0.13, 0, 0.05];
  for (const [a, b] of [[top, l], [l, bottom], [bottom, r], [r, top]]) {
    tri(nose, a, b, WHITE);
    tri(tail, b, a, WHITE);
  }
  tri([-0.16, 0.02, -0.78], [0.16, 0.02, -0.78], [0, 0.03, -0.4], WHITE);
  tri([-0.03, 0.01, 0.53], [0.03, 0.01, 0.53], [0, -0.01, 0.7], BEAK);
  for (const s of [-1, 1]) {
    const a = [s * 0.08, 0.05, 0.25], b = [s * 0.08, 0.05, -0.15], c = [s * 0.75, 0.05, 0.32], d = [s * 0.75, 0.05, -0.1];
    const e = [s * 1.2, 0.05, 0.12], f = [s * 1.2, 0.05, -0.1], g = [s * 1.5, 0.05, -0.16];
    tri(a, b, c, GREY);
    tri(b, d, c, GREY);
    tri(c, d, e, GREY);
    tri(d, f, e, GREY);
    tri(e, f, g, TIP);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

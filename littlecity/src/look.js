// Surface detail, all generated (no image files):
//   - a tiling noise texture, laid over the ground's materials by world position (worldDetail), so
//     asphalt, pavement, grass and ballast get grain and patches without any texture coordinates
//   - an atlas of small car details (grille mesh, tyre tread, a wheel's face, lamp lenses, number
//     plates), placed on a part with tileUV
//   - manhole covers and drain grates
//   - shadeByHeight: baked shading for car bodies, darker low down
// Everything here just changes how existing materials colour a pixel: no extra draw calls.

import * as THREE from 'three';

// ---------- the ground's noise ----------
// R: fine grain; G: broad patches; both tile seamlessly (value noise on a wrapped lattice)
let noiseTex = null;
export function noiseTexture() {
  if (noiseTex) return noiseTex;
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d'), img = x.createImageData(N, N);
  // a few octaves of wrapped value noise
  const lattice = (n, seed) => {
    const a = new Float32Array(n * n);
    let s = seed;
    for (let k = 0; k < a.length; k++) {
      s = (s * 1664525 + 1013904223) >>> 0;
      a[k] = s / 4294967296;
    }
    return a;
  };
  const sample = (a, n, u, v) => {
    const fu = u * n, fv = v * n, i = Math.floor(fu), j = Math.floor(fv), tu = fu - i, tv = fv - j;
    const g = (ii, jj) => a[((jj % n) + n) % n * n + (((ii % n) + n) % n)];
    const su = tu * tu * (3 - 2 * tu), sv = tv * tv * (3 - 2 * tv);
    return (g(i, j) * (1 - su) + g(i + 1, j) * su) * (1 - sv) + (g(i, j + 1) * (1 - su) + g(i + 1, j + 1) * su) * sv;
  };
  const octaves = (seed, base, count) => {
    const ls = [];
    for (let o = 0; o < count; o++) ls.push(lattice(base << o, seed + o * 77));
    return (u, v) => {
      let sum = 0, amp = 1, tot = 0;
      for (let o = 0; o < count; o++) {
        sum += sample(ls[o], base << o, u, v) * amp;
        tot += amp;
        amp *= 0.5;
      }
      return sum / tot;
    };
  };
  const fine = octaves(11, 16, 4), broad = octaves(29, 4, 3);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const u = i / N, v = j / N, k = (j * N + i) * 4;
      img.data[k] = Math.round(255 * fine(u, v));
      img.data[k + 1] = Math.round(255 * broad(u, v));
      img.data[k + 2] = 128;
      img.data[k + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  noiseTex = new THREE.CanvasTexture(c);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.colorSpace = THREE.NoColorSpace;
  return noiseTex;
}

// How wet the ground is (0..1, setWet): shared by every material below. `sky` is what it reflects,
// and `dry` a patch that's under cover: [x0, z0, x1, z1] (the tunnel)
const wet = { level: { value: 0 }, sky: { value: new THREE.Color(0x9fb4c4) }, dry: { value: new THREE.Vector4() } };
export function setWet(level, sky) {
  wet.level.value = level;
  wet.sky.value.copy(sky);
}
export function keepDry(x0, z0, x1, z1) {
  wet.dry.value.set(x0, z0, x1, z1);
}

// Lay the noise over material mat by world position: fine grain every few metres, broad patches
// every few tens of metres, each darkening or lightening its colour by up to `strength`. In the rain it all goes darker, in
// patches at first (and dries in patches), and what's grey (roads, paving) picks up a sheen
export function worldDetail(mat, strength = 0.3, scale = 1) {
  const tex = noiseTexture();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.detailMap = { value: tex };
    sh.uniforms.detailStrength = { value: strength };
    sh.uniforms.detailScale = { value: scale };
    sh.uniforms.wetLevel = wet.level;
    sh.uniforms.wetSky = wet.sky;
    sh.uniforms.wetDry = wet.dry;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDetailPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;\nuniform sampler2D detailMap;\nuniform float detailStrength;\nuniform float detailScale;\nuniform float wetLevel;\nuniform vec3 wetSky;\nuniform vec4 wetDry;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float wetSheen = 0.0;
        {
          vec2 dp = vDetailPos.xz * detailScale;
          float fine = texture2D(detailMap, dp * 0.31).r;
          float broad = texture2D(detailMap, dp * 0.027 + 0.37).g;
          diffuseColor.rgb *= 1.0 + ((fine - 0.5) * 1.3 + (broad - 0.5) * 2.6) * detailStrength;
          if (wetLevel > 0.0) {
            float w = smoothstep(0.0, 1.0, wetLevel * 1.7 - broad * 0.7);
            vec2 d0 = step(wetDry.xy, vDetailPos.xz) * step(vDetailPos.xz, wetDry.zw);
            w *= 1.0 - d0.x * d0.y;
            float grey = 1.0 - smoothstep(0.06, 0.2, max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) - min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b));
            diffuseColor.rgb *= 1.0 - w * (0.14 + 0.36 * grey);
            wetSheen = w * grey * (1.0 - smoothstep(0.4, 0.6, broad));
          }
        }`)
      .replace('#include <opaque_fragment>', `if (wetSheen > 0.0) {
          float graze = 1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
          outgoingLight = mix(outgoingLight, wetSky, wetSheen * 0.34 * pow(graze, 4.0));
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `detail${strength}:${scale}`;
  return mat;
}

// ---------- the cars' atlas ----------
// 256 px, a 4×4 grid of 64 px tiles (the wheel's face takes a 2×2 block)
const T = 64, AT = 256;
const tileRect = (i, j, w = 1, h = 1) => {
  const pad = 2 / AT; // (kept off the edges, so the tiles don't bleed into each other)
  return { u0: (i * T) / AT + pad, v0: 1 - ((j + h) * T) / AT + pad, u1: ((i + w) * T) / AT - pad, v1: 1 - (j * T) / AT - pad };
};
export const TILE = {
  dark: tileRect(0, 0), white: tileRect(1, 0), chrome: tileRect(2, 0), grille: tileRect(3, 0),
  tread: tileRect(0, 1), lens: tileRect(1, 1), plate: tileRect(2, 1), wheel: tileRect(0, 2, 2, 2),
};
let atlasTex = null;
export function carAtlas() {
  if (atlasTex) return atlasTex;
  const c = document.createElement('canvas');
  c.width = c.height = AT;
  const x = c.getContext('2d');
  const at = (i, j) => [i * T, j * T];
  // plain tiles
  x.fillStyle = '#1d1f23';
  x.fillRect(...at(0, 0), T, T);
  x.fillStyle = '#ffffff';
  x.fillRect(...at(1, 0), T, T);
  x.fillStyle = '#b8bec6';
  x.fillRect(...at(2, 0), T, T);
  // a grille: dark, with a lighter diamond mesh
  {
    const [ox, oy] = at(3, 0);
    x.fillStyle = '#16181b';
    x.fillRect(ox, oy, T, T);
    x.strokeStyle = '#4a4f57';
    x.lineWidth = 2;
    for (let k = -T; k < T * 2; k += 8) {
      x.beginPath();
      x.moveTo(ox + k, oy);
      x.lineTo(ox + k + T, oy + T);
      x.moveTo(ox + k + T, oy);
      x.lineTo(ox + k, oy + T);
      x.stroke();
    }
  }
  // tyre tread: grooves across, a zigzag down the middle
  {
    const [ox, oy] = at(0, 1);
    x.fillStyle = '#1b1c1f';
    x.fillRect(ox, oy, T, T);
    x.strokeStyle = '#0c0d0f';
    x.lineWidth = 3;
    for (let k = 0; k < T; k += 8) {
      x.beginPath();
      x.moveTo(ox, oy + k);
      x.lineTo(ox + T * 0.35, oy + k + 4);
      x.lineTo(ox + T * 0.65, oy + k);
      x.lineTo(ox + T, oy + k + 4);
      x.stroke();
    }
  }
  // a lamp lens: bright in the middle, a reflector ring, a darker rim
  {
    const [ox, oy] = at(1, 1);
    const g = x.createRadialGradient(ox + T / 2, oy + T / 2, 2, ox + T / 2, oy + T / 2, T * 0.62);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.45, '#e9e9e9');
    g.addColorStop(0.75, '#bdbdbd');
    g.addColorStop(1, '#7a7a7a');
    x.fillStyle = g;
    x.fillRect(ox, oy, T, T);
    x.strokeStyle = 'rgba(255,255,255,0.7)';
    x.lineWidth = 2;
    for (const r of [10, 18]) {
      x.beginPath();
      x.arc(ox + T / 2, oy + T / 2, r, 0, Math.PI * 2);
      x.stroke();
    }
  }
  // a number plate: pale, a dark border, made-up characters
  {
    const [ox, oy] = at(2, 1);
    x.fillStyle = '#f2efe2';
    x.fillRect(ox, oy, T, T);
    x.strokeStyle = '#2a2c30';
    x.lineWidth = 4;
    x.strokeRect(ox + 3, oy + 3, T - 6, T - 6);
    x.fillStyle = '#2a2c30';
    x.font = 'bold 22px monospace';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('JD·42', ox + T / 2, oy + T / 2 + 1);
  }
  // a wheel's face: the tyre's sidewall, a silver rim with five spokes, the hub
  {
    const [ox, oy] = at(0, 2), S = T * 2, cx = ox + S / 2, cy = oy + S / 2, R = S / 2;
    x.fillStyle = '#1b1c1f';
    x.fillRect(ox, oy, S, S);
    x.fillStyle = '#26282c';
    x.beginPath();
    x.arc(cx, cy, R - 2, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = '#34363b';
    x.lineWidth = 3;
    x.beginPath();
    x.arc(cx, cy, R * 0.86, 0, Math.PI * 2);
    x.stroke();
    const rim = R * 0.64;
    x.fillStyle = '#c6ccd3';
    x.beginPath();
    x.arc(cx, cy, rim, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = '#5c6168';
    x.beginPath();
    x.arc(cx, cy, rim * 0.86, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = '#d7dce2';
    x.lineWidth = 9;
    x.lineCap = 'round';
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
      x.beginPath();
      x.moveTo(cx + Math.cos(a) * rim * 0.22, cy + Math.sin(a) * rim * 0.22);
      x.lineTo(cx + Math.cos(a) * rim * 0.84, cy + Math.sin(a) * rim * 0.84);
      x.stroke();
    }
    x.fillStyle = '#aeb4bb';
    x.beginPath();
    x.arc(cx, cy, rim * 0.26, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = '#3b3f45';
    x.beginPath();
    x.arc(cx, cy, rim * 0.09, 0, Math.PI * 2);
    x.fill();
  }
  atlasTex = new THREE.CanvasTexture(c);
  atlasTex.colorSpace = THREE.SRGBColorSpace;
  atlasTex.anisotropy = 4;
  return atlasTex;
}

// Point geometry g's texture coordinates (0..1 per face, as boxes, discs and cylinders have them)
// into one tile of the atlas
export function tileUV(g, tile) {
  const uv = g.getAttribute('uv');
  if (!uv) return g;
  for (let k = 0; k < uv.count; k++) {
    uv.setXY(k, tile.u0 + uv.getX(k) * (tile.u1 - tile.u0), tile.v0 + uv.getY(k) * (tile.v1 - tile.v0));
  }
  uv.needsUpdate = true;
  g.userData.tiled = true;
  return g;
}

// Baked shading for a body: each vertex's colour from its height, darkest at y0 (the sills), full
// at y1 and above (the shoulders), so every paint colour gets it (the paint multiplies it)
export function shadeByHeight(g, y0, y1, lo = 0.6, hi = 1.0) {
  const pos = g.getAttribute('position'), n = pos.count, col = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    let t = (pos.getY(k) - y0) / (y1 - y0);
    t = Math.max(0, Math.min(1, t));
    const f = lo + (hi - lo) * t * t * (3 - 2 * t);
    col[k * 3] = col[k * 3 + 1] = col[k * 3 + 2] = f;
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// ---------- manholes and drains ----------
let manholeTex = null, drainTex = null;
export function manholeTexture() {
  if (manholeTex) return manholeTex;
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  x.clearRect(0, 0, S, S);
  x.fillStyle = '#2f3134';
  x.beginPath();
  x.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2);
  x.fill();
  x.strokeStyle = '#55595f';
  x.lineWidth = 5;
  x.beginPath();
  x.arc(S / 2, S / 2, S / 2 - 5, 0, Math.PI * 2);
  x.stroke();
  // a raised grid pattern
  x.save();
  x.beginPath();
  x.arc(S / 2, S / 2, S / 2 - 10, 0, Math.PI * 2);
  x.clip();
  x.strokeStyle = '#4a4e54';
  x.lineWidth = 3;
  for (let k = 0; k < S; k += 12) {
    x.beginPath();
    x.moveTo(k, 0);
    x.lineTo(k, S);
    x.moveTo(0, k);
    x.lineTo(S, k);
    x.stroke();
  }
  x.restore();
  manholeTex = new THREE.CanvasTexture(c);
  manholeTex.colorSpace = THREE.SRGBColorSpace;
  return manholeTex;
}
export function drainTexture() {
  if (drainTex) return drainTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#3a3d41';
  x.fillRect(0, 0, 128, 64);
  x.fillStyle = '#0d0e10';
  for (let k = 10; k < 118; k += 12) x.fillRect(k, 10, 6, 44);
  drainTex = new THREE.CanvasTexture(c);
  drainTex.colorSpace = THREE.SRGBColorSpace;
  return drainTex;
}

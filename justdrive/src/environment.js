// Time of day and weather. A day/night cycle recolours the sky, fog, lights and clouds
// (no extra lights: night is a bright moonlit blue so the road stays easy to read),
// and rain showers come and go, as often and as hard as the city's settings say (CITY.weather).
// Some cities have fog too (CITY.fog): in most mornings, and banks of it rolling in off the water
// now and then, closing in the view and greying the sky. Out on the horizon, in the same far-off
// ring as the hills, a city can have its landmarks (CITY.horizon): the Golden Gate and Alcatraz,
// or Mount Rainier and the Olympics. Rain is one Points object animated entirely in the vertex
// shader (each point drawn as a thin streak), wrapped in a box that travels with the camera.

import * as THREE from 'three';
import { CITY } from './mapdata.js';

export const DAY_LENGTH = 1200; // seconds for a full day and night
const SNOW_DESKTOP = 5000;
const SNOW_MOBILE = 2500;
const SNOW_BOX = new THREE.Vector3(50, 30, 64);
const FLAKE_SIZE = 0.9; // metres: the height of a raindrop's streak
const FOG_NEAR = 90;
const FOG_FAR = 520;
const SOAK = 14, DRY = 50; // seconds for the roads to get soaked, and to dry out again
const FOG_FAR_SNOW = 300; // visibility closes in during heavy rain

// Keyframes around the day; t = 0 is sunrise. Colours are hex, light values are intensities.
const KEYS = [
  { t: 0.0, top: 0x4a6fa8, mid: 0xf0b48a, horizon: 0xffd9b0, fog: 0xead8cc, sun: 0xffc890, sunI: 1.3, sky: 0xffe6d0, ground: 0xc0c4d6, hemiI: 1.45, cloud: 0xffe2cc, night: 0.15 },
  { t: 0.08, top: 0x5aa9e6, mid: 0xa9d6fa, horizon: 0xd4ecff, fog: 0xd4ecff, sun: 0xfff3dd, sunI: 2.0, sky: 0xe2f2ff, ground: 0xb4c6da, hemiI: 1.7, cloud: 0xffffff, night: 0 },
  { t: 0.42, top: 0x5aa9e6, mid: 0xa9d6fa, horizon: 0xd4ecff, fog: 0xd4ecff, sun: 0xfff3dd, sunI: 2.0, sky: 0xe2f2ff, ground: 0xb4c6da, hemiI: 1.7, cloud: 0xffffff, night: 0 },
  { t: 0.5, top: 0x3d5a9a, mid: 0xe89a7a, horizon: 0xffc79a, fog: 0xe6c6b8, sun: 0xff9a60, sunI: 1.2, sky: 0xffd8c0, ground: 0xb0a8be, hemiI: 1.35, cloud: 0xffc8a8, night: 0.2 },
  { t: 0.58, top: 0x0c1838, mid: 0x1f3466, horizon: 0x3a5488, fog: 0x34497a, sun: 0xa8c0ff, sunI: 0.75, sky: 0xa8bcf0, ground: 0x6f82a8, hemiI: 1.25, cloud: 0x7083ad, night: 1 },
  { t: 0.92, top: 0x0c1838, mid: 0x1f3466, horizon: 0x3a5488, fog: 0x34497a, sun: 0xa8c0ff, sunI: 0.75, sky: 0xa8bcf0, ground: 0x6f82a8, hemiI: 1.25, cloud: 0x7083ad, night: 1 },
];
// Sun and moon share one low arc across the sky ahead of the course (+z), kept in front of
// the chase camera so you can watch them cross: rising ahead-left (+x, "east"), highest
// straight ahead, setting ahead-right. The sun is up for the first half of the cycle and
// the moon for the second.
const ARC_SIDE = 0.8; // with ARC_AHEAD: rises and sets 45° either side of straight ahead
const ARC_AHEAD = 0.8;
const ARC_SWELL = 0.4; // swings a little further ahead at its height
const ARC_RISE = 0.344; // highest point about 16° above the horizon, just over the mountains
const SKY_DIST = 1400;
// Distant hills: two ridges in a ring round the camera, out past the fog, just inside the far
// plane (HILLS_AT of it). Heights are in units of that distance, so they keep their size whatever
// it is: the far ridge stands up to about 6° over the horizon, the near one about 3.5°. Each fades
// into the horizon colour at its foot, the far one hazier.
const HILLS_AT = 0.86;
const HILL = new THREE.Color(0x5f7d63); // their colour, before the haze
const RIDGES = CITY.ridges || [
  { r: 1, lo: 0.018, hi: 0.1, haze: 0.4, seed: 1.7, n: 200 },
  { r: 0.93, lo: 0.006, hi: 0.06, haze: 0.2, seed: 5.3, n: 160 },
];
const WEATHER = CITY.weather || { first: 90, shower: [25, 25], strength: [0.4, 0.6], dry: [120, 120] };
const FOG = CITY.fog; // (null: no fog in this city)
// The light follows the same sweep from left to right so shadows swing through the day,
// but it stays behind the player, high enough to keep the course front-lit and shadows short.
const LIGHT_ELEV_MIN = THREE.MathUtils.degToRad(32);
const LIGHT_ELEV_MAX = THREE.MathUtils.degToRad(58);
const HANDOVER = 0.04;
// The fog: how far you can see when it's thickest, and its colour (by day, by night)
const FOG_FAR_THICK = 210, FOG_NEAR_THICK = 25;
const FOG_DAY = new THREE.Color(0xdfe5ea), FOG_NIGHT = new THREE.Color(0x4a5670);
// Far-off landmarks, in the hills' units (see HILLS_AT): which way (x west, z north), how far out in
// the ring, and their colours before the haze. The fog bank sits in front of them all.
const RAINIER = { dir: [-0.55, -0.83], r: 0.97, color: new THREE.Color(0x56667a), haze: 0.32 };
const OLYMPICS = { dir: [0.97, 0.25], r: 0.985, color: new THREE.Color(0x4f6075), haze: 0.42 };
const SNOW = new THREE.Color(0xf4f6fa);
const GATE = { dir: [0.866, 0.5], r: 0.9, color: new THREE.Color(0xb8402c), haze: 0.28 };
const ROCK = { dir: [-0.09, 0.996], r: 0.89, color: new THREE.Color(0x5c5e4c), haze: 0.18, size: 1.9 };
const ROCK_TOP = new THREE.Color(0xd8d2c2);
const BANK_R = 0.86, BANK_N = 160; // share of the cycle over which the light swaps between sun and moon

// Where a body sits on the arc; theta 0 = rising, PI/2 = highest, PI = setting.
function arc(theta, out) {
  const s = Math.sin(theta);
  return out.set(Math.cos(theta) * ARC_SIDE, s * ARC_RISE, ARC_AHEAD + s * ARC_SWELL).normalize();
}

// Light direction for a body at theta, clamped to the part of the arc where it is up.
function lightFor(theta, out) {
  const t = Math.min(Math.PI, Math.max(0, theta));
  const elev = LIGHT_ELEV_MIN + (LIGHT_ELEV_MAX - LIGHT_ELEV_MIN) * Math.sin(t);
  const hx = Math.cos(t) * 0.75, hz = -1; // swings left to right, always from behind
  const hl = Math.hypot(hx, hz);
  return out.set((hx / hl) * Math.cos(elev), Math.sin(elev), (hz / hl) * Math.cos(elev));
}

// Angle along the arc for a body that is up during [start, start + 0.5) of the cycle.
// Below the horizon it snaps to whichever end it is nearer, for the light handover.
function arcAngle(phase, start) {
  const u = (((phase - start) % 1) + 1) % 1;
  return u < 0.5 ? u * 2 * Math.PI : u < 0.75 ? Math.PI : 0;
}

const COLOR_FIELDS = ['top', 'mid', 'horizon', 'fog', 'sun', 'sky', 'ground', 'cloud'];
const NUM_FIELDS = ['sunI', 'hemiI', 'night'];
for (const k of KEYS) for (const f of COLOR_FIELDS) k[f] = new THREE.Color(k[f]);

function smooth(t) {
  return t * t * (3 - 2 * t);
}

function glowTexture(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  draw(c.getContext('2d'));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const SNOW_VERT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uOrigin;
  uniform vec3 uBox;
  uniform float uScale;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform float uIntensity;
  uniform vec2 uWind;
  uniform vec3 uCamVel;
  uniform float uAspect;
  attribute float aSeed;
  varying float vAlpha;
  varying vec2 vDir;
  varying float vLen;
  void main() {
    vec3 p = position;
    float fall = 16.0 + aSeed * 6.0;
    p.y -= uTime * fall;
    p.x += uTime * uWind.x;
    p.z += uTime * uWind.y;
    p = mod(p - uOrigin + uBox * 0.5, uBox) + uOrigin - uBox * 0.5;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
    // a drop's streak lies along its motion relative to the car: straight down when parked,
    // swept back and out from the road ahead at speed
    vec3 rel = vec3(uWind.x, -fall, uWind.y) - uCamVel;
    vec4 a = gl_Position;
    vec4 b = projectionMatrix * (mv + modelViewMatrix * vec4(rel * 0.05, 0.0));
    vec2 d = vec2(0.0, 1.0);
    if (a.w > 0.01 && b.w > 0.01) {
      vec2 s = (b.xy / b.w - a.xy / a.w) * vec2(uAspect, 1.0);
      if (dot(s, s) > 1e-10) d = normalize(s);
    }
    vDir = d;
    vLen = clamp(length(rel) / 22.0, 1.0, 2.5); // faster past, longer streak
    float dist = max(0.5, -mv.z);
    gl_PointSize = max(1.0, uScale * vLen * (0.6 + aSeed * 0.8) / dist);
    // aSeed doubles as the threshold, so light rain is just fewer drops
    vAlpha = step(aSeed, uIntensity) * clamp(1.6 - dist / (uBox.z * 0.5), 0.0, 1.0);
  }
`;
const SNOW_FRAG = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uColor;
  varying float vAlpha;
  varying vec2 vDir;
  varying float vLen;
  void main() {
    #include <logdepthbuf_fragment>
    vec2 c = gl_PointCoord - 0.5;
    c.y = -c.y;
    float along = dot(c, vDir);
    float across = dot(c, vec2(-vDir.y, vDir.x));
    if (abs(across) > 0.035 / vLen || vAlpha <= 0.0) discard;
    gl_FragColor = vec4(uColor, vAlpha * (1.0 - abs(along) * 2.0) * 0.55);
  }
`;

export class Environment {
  constructor(scene, { hemi, sun, clouds }) {
    this.scene = scene;
    this.hemi = hemi;
    this.sun = sun;
    this.clouds = clouds;
    this.clock = DAY_LENGTH * 0.12; // start in the morning
    this.p = {};
    for (const f of COLOR_FIELDS) this.p[f] = new THREE.Color();

    // sky gradient, redrawn a few times a second as the colours drift
    this.skyCanvas = document.createElement('canvas');
    this.skyCanvas.width = 2;
    this.skyCanvas.height = 256;
    this.skyTex = new THREE.CanvasTexture(this.skyCanvas);
    this.skyTex.colorSpace = THREE.SRGBColorSpace;
    scene.background = this.skyTex;
    scene.fog = new THREE.Fog(0xd4ecff, FOG_NEAR, FOG_FAR);
    this.skyTimer = 0;

    // sky bodies: stars on a dome, and a sun and moon that travel the arc
    this.sky = new THREE.Group();
    const n = 900;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const y = 0.08 + Math.random() * 0.92; // upper hemisphere only
      const r = Math.sqrt(1 - y * y);
      pos.set([Math.cos(a) * r * 1500, y * 1500, Math.sin(a) * r * 1500], i * 3);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xffffff, size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0, depthWrite: false,
    });
    this.stars = new THREE.Points(starGeo, this.starMat);
    this.stars.frustumCulled = false;
    this.moonMat = new THREE.SpriteMaterial({
      map: glowTexture((ctx) => {
        const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 64);
        g.addColorStop(0, 'rgba(220,232,255,0.7)');
        g.addColorStop(1, 'rgba(220,232,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);
        ctx.fillStyle = '#f4f7ff';
        ctx.beginPath();
        ctx.arc(64, 64, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(170,184,214,0.5)'; // a few maria
        for (const [x, y, r] of [[57, 57, 6], [72, 68, 5], [60, 74, 4]]) {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }),
      fog: false, transparent: true, opacity: 0, depthWrite: false,
    });
    this.moon = new THREE.Sprite(this.moonMat);
    this.moon.scale.setScalar(300);
    this.sunMat = new THREE.SpriteMaterial({
      map: glowTexture((ctx) => {
        const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 64);
        g.addColorStop(0, 'rgba(255,250,230,0.9)');
        g.addColorStop(0.35, 'rgba(255,236,190,0.35)');
        g.addColorStop(1, 'rgba(255,236,190,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);
        ctx.fillStyle = '#fffaf0';
        ctx.beginPath();
        ctx.arc(64, 64, 20, 0, Math.PI * 2);
        ctx.fill();
      }),
      fog: false, transparent: true, depthWrite: false,
    });
    this.sunSprite = new THREE.Sprite(this.sunMat);
    this.sunSprite.scale.setScalar(360);
    // drawn before the clouds (which don't write depth and are drawn at the default order 0), so the
    // sun and moon sit behind drifting clouds; stars go first of all. Hills and mountains write
    // depth, so they still hide all three as they rise and set behind the scenery
    this.stars.renderOrder = -2;
    this.moon.renderOrder = this.sunSprite.renderOrder = -1;
    this.sky.add(this.stars, this.moon, this.sunSprite);
    this.lightDir = lightFor(arcAngle(this.phase, 0), new THREE.Vector3()); // unit vector toward the sun or moon light
    this.tmpA = new THREE.Vector3();
    this.tmpB = new THREE.Vector3();
    scene.add(this.sky);
    this.buildHills();
    this.buildLandmarks();

    // rain
    const count = matchMedia('(pointer: coarse)').matches ? SNOW_MOBILE : SNOW_DESKTOP;
    const sp = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      sp.set([Math.random() * SNOW_BOX.x, Math.random() * SNOW_BOX.y, Math.random() * SNOW_BOX.z], i * 3);
      seeds[i] = Math.random();
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    this.snowMat = new THREE.ShaderMaterial({
      vertexShader: SNOW_VERT,
      fragmentShader: SNOW_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uOrigin: { value: new THREE.Vector3() },
        uBox: { value: SNOW_BOX.clone() },
        uScale: { value: 300 },
        uCamVel: { value: new THREE.Vector3() },
        uAspect: { value: 1 },
        uIntensity: { value: 0 },
        uWind: { value: new THREE.Vector2(1.2, -3.0) },
        uColor: { value: new THREE.Color(0xffffff) },
      },
      transparent: true,
      depthWrite: false,
    });
    this.snow = new THREE.Points(snowGeo, this.snowMat);
    this.snow.frustumCulled = false;
    this.snow.visible = false;
    scene.add(this.snow);

    // weather: alternate clear spells and showers of varying strength
    this.snowing = false;
    this.weatherTimer = WEATHER.first; // the first shower
    this.snowTarget = 0;
    this.camPrev = new THREE.Vector3();
    this.camVel = new THREE.Vector3();
    this.tmpC = new THREE.Vector3();
    this.camSeen = false;
    this.snowLevel = 0;
    this.wet = 0; // how wet the ground is: soaks in as it rains, dries off slowly afterwards
    this.forced = null;
    // the fog: banks rolling in and out (fogBank), on top of the morning fog
    this.fogging = false;
    this.fogTimer = FOG ? FOG.first : Infinity;
    this.fogBank = 0;
    this.fogTarget = 0;
    this.fogLevel = 0;
    this.fogCol = new THREE.Color();
  }

  // for resuming after a reload: the time of day and the weather
  snapshot() {
    return {
      clock: this.clock, snowing: this.snowing, weatherTimer: this.weatherTimer, snowTarget: this.snowTarget, snowLevel: this.snowLevel, wet: this.wet,
      fogging: this.fogging, fogTimer: this.fogTimer, fogTarget: this.fogTarget, fogBank: this.fogBank,
    };
  }

  restore(d) {
    if (!d) return;
    for (const k of ['clock', 'weatherTimer', 'snowTarget', 'snowLevel', 'wet', 'fogTimer', 'fogTarget', 'fogBank']) if (Number.isFinite(d[k])) this[k] = d[k];
    this.snowing = !!d.snowing;
    this.fogging = !!d.fogging;
  }

  // 0..1 through the day, 0 = sunrise
  get phase() {
    return (this.clock / DAY_LENGTH) % 1;
  }

  setPhase(t) {
    this.clock = ((t % 1) + 1) % 1 * DAY_LENGTH;
  }

  // Debug/override: a number 0..1 pins the fog at that thickness, null hands it back to the weather.
  setFog(level) {
    this.fogForced = level;
  }

  // Debug/override: a number 0..1 pins the rain at that strength, null hands it back to the weather.
  setSnow(level) {
    this.forced = level;
  }

  palette(t) {
    let i = KEYS.length - 1;
    for (let k = 0; k < KEYS.length; k++) if (KEYS[k].t <= t) i = k;
    const a = KEYS[i], b = KEYS[(i + 1) % KEYS.length];
    const span = (b.t - a.t + 1) % 1 || 1;
    const u = smooth(((t - a.t + 1) % 1) / span);
    for (const f of COLOR_FIELDS) this.p[f].copy(a[f]).lerp(b[f], u);
    for (const f of NUM_FIELDS) this.p[f] = a[f] + (b[f] - a[f]) * u;
    return this.p;
  }

  updateWeather(dt) {
    this.weatherTimer -= dt;
    if (this.weatherTimer <= 0) {
      this.snowing = !this.snowing;
      this.snowTarget = this.snowing ? WEATHER.strength[0] + Math.random() * WEATHER.strength[1] : 0;
      this.weatherTimer = this.snowing ? WEATHER.shower[0] + Math.random() * WEATHER.shower[1] : WEATHER.dry[0] + Math.random() * WEATHER.dry[1];
    }
    const target = this.forced ?? this.snowTarget;
    this.snowLevel += (target - this.snowLevel) * Math.min(1, dt * 0.25);
    if (Math.abs(target - this.snowLevel) < 0.002) this.snowLevel = target;
    // fog banks: clear spells, then one rolls in for a while
    this.fogTimer -= dt;
    if (this.fogTimer <= 0) {
      this.fogging = !this.fogging;
      this.fogTarget = this.fogging ? FOG.thick[0] + Math.random() * FOG.thick[1] : 0;
      this.fogTimer = this.fogging ? FOG.bank[0] + Math.random() * FOG.bank[1] : FOG.clear[0] + Math.random() * FOG.clear[1];
    }
    this.fogBank += (this.fogTarget - this.fogBank) * Math.min(1, dt * 0.12);
    // and the morning fog, in from before dawn and burnt off by late morning
    const ph = this.phase;
    const clamp01 = (x) => Math.min(1, Math.max(0, x));
    const morning = ph > 0.85 ? smooth(clamp01((ph - 0.85) / 0.12)) : 1 - smooth(clamp01((ph - 0.06) / 0.16));
    this.fogLevel = this.fogForced ?? (FOG ? Math.min(1, Math.max(this.fogBank, morning * FOG.morning)) : 0);
    const soak = Math.min(1, this.snowLevel * 1.6);
    this.wet = soak > this.wet ? Math.min(soak, this.wet + dt / SOAK) : Math.max(soak, this.wet - dt / DRY);
  }

  // the ring of hills (see RIDGES): a band of quads round each ridge, its foot a little under the
  // horizon so there's never a gap, coloured per vertex (top: hill, foot: horizon) by tintHills
  buildHills() {
    const pos = [], idx = [];
    this.hillVerts = []; // per vertex: { layer, top }
    for (const [li, L] of RIDGES.entries()) {
      const base = pos.length / 3;
      // rolling ridges with a few sharper peaks: a sum of sines at unrelated frequencies
      const h = (a) => {
        const t = a + L.seed;
        const v = 0.5 + 0.22 * Math.sin(t * 3) + 0.16 * Math.sin(t * 7.3 + 1.1) + 0.09 * Math.sin(t * 17.1 + 2.3) + 0.04 * Math.sin(t * 41 + 0.7);
        const peak = Math.max(0, Math.sin(t * 2 + 0.4)) ** 6 * 0.35;
        return L.lo + (L.hi - L.lo) * Math.min(1, Math.max(0, v + peak));
      };
      for (let i = 0; i <= L.n; i++) {
        const a = (i / L.n) * Math.PI * 2, x = Math.cos(a) * L.r, z = Math.sin(a) * L.r;
        pos.push(x, h(a), z, x, -0.05, z);
        this.hillVerts.push({ layer: li, top: true }, { layer: li, top: false });
        if (i < L.n) {
          const k = base + i * 2;
          idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
    g.setIndex(idx);
    // (not tone mapped, like the sky behind them, so their feet melt into it)
    this.hills = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, toneMapped: false }));
    this.hills.frustumCulled = false;
    this.sky.add(this.hills);
  }

  // The city's far-off landmarks, and the fog bank on the water: children of the hills, so they're
  // scaled with them. Each landmark is built in its own frame (u along it, y up, w across) at its
  // place in the ring, out of thin boxes.
  buildLandmarks() {
    const mat = () => new THREE.MeshBasicMaterial({ fog: false, side: THREE.DoubleSide, toneMapped: false });
    const piece = (L, ang) => {
      const pos = [];
      const [dx, dz] = L.dir, c = Math.hypot(dx, dz), ox = (dx / c) * L.r, oz = (dz / c) * L.r;
      // u: along the landmark, turned ang off square-on to the view; w: across it
      const ux = -dz / c, uz = dx / c, ca = Math.cos(ang), sa = Math.sin(ang);
      const Ux = ux * ca + (dx / c) * sa, Uz = uz * ca + (dz / c) * sa, Wx = -Uz, Wz = Ux;
      const P = (u, y, w) => [ox + Ux * u + Wx * w, y, oz + Uz * u + Wz * w];
      const box = (u0, y0, w0, u1, y1, w1) => {
        const v = [];
        for (const [u, y, w] of [[u0, y0, w0], [u1, y0, w0], [u1, y1, w0], [u0, y1, w0], [u0, y0, w1], [u1, y0, w1], [u1, y1, w1], [u0, y1, w1]]) v.push(P(u, y, w));
        for (const f of [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7]]) pos.push(...v[f[0]], ...v[f[1]], ...v[f[2]], ...v[f[0]], ...v[f[2]], ...v[f[3]]);
      };
      // a thin rod from (u0, y0) to (u1, y1), t thick, at w
      const rod = (u0, y0, u1, y1, t, w) => {
        const l = Math.hypot(u1 - u0, y1 - y0), nu = (-(y1 - y0) / l) * t, ny = ((u1 - u0) / l) * t;
        for (const sw of [-t, t]) {
          const a = P(u0 - nu, y0 - ny, w + sw), b = P(u1 - nu, y1 - ny, w + sw), c2 = P(u1 + nu, y1 + ny, w + sw), d = P(u0 + nu, y0 + ny, w + sw);
          pos.push(...a, ...b, ...c2, ...a, ...c2, ...d);
        }
      };
      const mesh = (m) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos.splice(0), 3));
        const out = new THREE.Mesh(g, m);
        out.frustumCulled = false;
        return out;
      };
      const tri = (u0, y0, u1, y1, u2, y2, w) => pos.push(...P(u0, y0, w), ...P(u1, y1, w), ...P(u2, y2, w));
      return { box, rod, tri, mesh };
    };

    if (CITY.horizon === 'goldengate') {
    // the Golden Gate: two towers, the deck out to each shore, the main cables and their side spans
    {
      const { box, rod, mesh } = piece(GATE, 0.55);
      const S = 0.085, T = 0.062, D = 0.016, LEG = 0.0018, WD = 0.0028, END = 0.17;
      for (const su of [-S, S]) {
        for (const sw of [-WD, WD]) box(su - LEG, -0.02, sw - LEG * 0.7, su + LEG, T, sw + LEG * 0.7);
        for (const y of [D + 0.006, 0.033, 0.046, T - 0.004]) box(su - LEG * 0.8, y, -WD, su + LEG * 0.8, y + 0.0022, WD); // the portals between the legs
      }
      box(-END, D - 0.0022, -WD, END, D, WD); // the deck
      box(-END, D - 0.0045, -WD * 0.8, END, D - 0.0022, WD * 0.8); // its truss
      const sag = (u) => D + 0.003 + (T - 0.002 - D - 0.003) * (u / S) ** 2;
      for (const sw of [-WD, WD]) {
        for (let i = 0; i < 16; i++) rod((-S * (8 - i)) / 8, sag((-S * (8 - i)) / 8), (-S * (7 - i)) / 8, sag((-S * (7 - i)) / 8), 0.0006, sw);
        for (const sg of [-1, 1]) rod(sg * S, T - 0.002, sg * END * 0.82, D, 0.0006, sw);
      }
      for (let i = 1; i < 16; i++) { const u = -S + (i * S) / 8; rod(u, D, u, sag(u), 0.00025, WD); } // a few suspenders
      this.gate = mesh(mat());
    }
    // Alcatraz: the rock, the cellhouse along its top, and the lighthouse
    {
      const { box: box1, mesh } = piece(ROCK, 0.2);
      const K = ROCK.size, box = (...a) => box1(...a.map((v) => v * K)); // (bigger than life, so it reads)
      const hump = [[-0.03, 0], [-0.022, 0.004], [-0.01, 0.0065], [0.006, 0.0072], [0.018, 0.0055], [0.026, 0.003], [0.032, 0]];
      for (let i = 0; i + 1 < hump.length; i++) {
        const [u0, y0] = hump[i], [u1, y1] = hump[i + 1];
        box(u0, -0.02, -0.006, u1, (y0 + y1) / 2, 0.006);
      }
      this.rock = mesh(mat());
      box(-0.009, 0.006, -0.003, 0.012, 0.0115, 0.003); // the cellhouse
      box(-0.016, 0.0055, -0.002, -0.009, 0.0085, 0.002); // the warden's house
      box(0.013, 0.0055, -0.0006, 0.0145, 0.019, 0.0006); // the lighthouse
      box(0.022, 0.004, -0.002, 0.026, 0.0065, 0.002); // the water tower's block
      this.rockTop = mesh(mat());
    }
    }
    if (CITY.horizon === 'rainier') {
    // Mount Rainier: one broad cone, its top a little flat and lopsided, the snow well down its flanks
    {
      const { tri: tri1, mesh } = piece(RAINIER, 0);
      const KU = 1.5, KY = 1.9, tri = (u0, y0, u1, y1, u2, y2, w) => tri1(u0 * KU, y0 * KY, u1 * KU, y1 * KY, u2 * KU, y2 * KY, w); // (bigger than life, so it looms)
      const cone = [[-0.24, -0.02], [-0.13, 0.026], [-0.06, 0.058], [-0.022, 0.08], [0.004, 0.086], [0.03, 0.08], [0.06, 0.064], [0.12, 0.034], [0.24, -0.02]];
      for (let i = 0; i + 1 < cone.length; i++) tri(0, -0.02, ...cone[i], ...cone[i + 1], 0);
      this.peak = mesh(mat());
      const snow = [[-0.098, 0.042], [-0.07, 0.05], [-0.05, 0.043], [-0.03, 0.054], [-0.008, 0.045], [0.018, 0.055], [0.04, 0.046], [0.065, 0.052], [0.088, 0.043],
        [0.06, 0.064], [0.03, 0.08], [0.004, 0.086], [-0.022, 0.08], [-0.06, 0.058], [-0.098, 0.042]];
      for (let i = 0; i + 1 < snow.length; i++) tri(0, 0.065, ...snow[i], ...snow[i + 1], 0.002);
      this.peakTop = mesh(mat());
    }
    // the Olympics: a long jagged range across the water, snow along its tops
    {
      const { tri, mesh } = piece(OLYMPICS, 0);
      const n = 36, prof = [];
      for (let i = 0; i <= n; i++) {
        const u = -0.36 + (0.72 * i) / n, e = 1 - (Math.abs(u) / 0.36) ** 2;
        const y = e * (0.022 + 0.012 * Math.abs(Math.sin(i * 1.7 + 0.4)) + 0.008 * Math.sin(i * 0.53)) + (i % 2 ? 0.004 * e : 0);
        prof.push([u, y]);
      }
      for (let i = 0; i < n; i++) tri(prof[i][0], -0.02, prof[i + 1][0], -0.02, ...prof[i + 1], 0), tri(prof[i][0], -0.02, ...prof[i + 1], ...prof[i], 0);
      this.range = mesh(mat());
      for (let i = 0; i < n; i++) {
        const [u0, y0] = prof[i], [u1, y1] = prof[i + 1], s0 = 0.024 + 0.003 * Math.sin(i * 2.3), s1 = 0.024 + 0.003 * Math.sin((i + 1) * 2.3);
        if (y0 > s0 && y1 > s1) tri(u0, s0, u1, s1, u1, y1, 0.002), tri(u0, s0, u1, y1, u0, y0, 0.002);
        else if (y0 > s0 || y1 > s1) {
          const t = (y0 > s0 ? y0 - s0 : y1 - s1) / (Math.abs(y0 - s0) + Math.abs(y1 - s1)), um = y0 > s0 ? u0 + (u1 - u0) * t : u1 - (u1 - u0) * t;
          if (y0 > s0) tri(u0, s0, um, s0, u0, y0, 0.002);
          else tri(um, s1, u1, s1, u1, y1, 0.002);
        }
      }
      this.rangeTop = mesh(mat());
    }
    }
    // the fog bank: a band round the horizon, solid low down, feathered to nothing along its lumpy top
    {
      const n = BANK_N, pos = new Float32Array((n + 1) * 3 * 3), col = new Float32Array((n + 1) * 3 * 4), idx = [];
      this.bankTop = new Float32Array(n + 1);
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2, x = Math.cos(a) * BANK_R, z = Math.sin(a) * BANK_R;
        // (the top: lumps at unrelated frequencies, between about half and all of the bank's height)
        this.bankTop[i] = 0.75 + 0.14 * Math.sin(a * 5 + 0.3) + 0.08 * Math.sin(a * 13 + 1.7) + 0.05 * Math.sin(a * 29 + 0.9);
        for (let r = 0; r < 3; r++) {
          pos.set([x, 0, z], (i * 3 + r) * 3);
          col.set([1, 1, 1, r === 2 ? 0 : r === 1 ? 0.7 : 0.88], (i * 3 + r) * 4);
        }
        if (i < n) {
          const k = i * 3;
          for (let r = 0; r < 2; r++) idx.push(k + r, k + r + 1, k + 3 + r + 1, k + r, k + 3 + r + 1, k + 3 + r);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 4));
      g.setIndex(idx);
      this.bankMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, toneMapped: false });
      this.bank = new THREE.Mesh(g, this.bankMat);
      this.bank.frustumCulled = false;
      this.bankH = -1;
    }
    for (const m of [this.gate, this.rock, this.rockTop, this.peak, this.peakTop, this.range, this.rangeTop]) if (m) this.hills.add(m);
    this.hills.add(this.bank);
    this.bank.visible = !!FOG; // (no fog, no bank of it)
  }

  // the fog bank's height (h, in the hills' units) and colour
  shapeBank(h, color) {
    this.bankMat.color.copy(color);
    if (Math.abs(h - this.bankH) < 0.0002) return;
    this.bankH = h;
    const pos = this.bank.geometry.getAttribute('position');
    for (let i = 0; i <= BANK_N; i++) {
      const top = h * this.bankTop[i];
      pos.setY(i * 3, -0.05);
      pos.setY(i * 3 + 1, top * 0.55);
      pos.setY(i * 3 + 2, top);
    }
    pos.needsUpdate = true;
  }

  // p: this frame's palette; snow: how hard it's raining (more haze)
  tintHills(p, snow) {
    const col = this.hills.geometry.getAttribute('color');
    const dim = 1 - 0.5 * p.night; // (darker at night, a dark silhouette on the night sky)
    const tops = RIDGES.map((L) => HILL.clone().multiplyScalar(dim).lerp(p.horizon, Math.min(0.92, L.haze + snow * 0.3)));
    this.hillVerts.forEach((v, i) => {
      const c = v.top ? tops[v.layer] : p.horizon;
      col.setXYZ(i, c.r, c.g, c.b);
    });
    col.needsUpdate = true;
    // the landmarks, hazed like the hills (more in fog), and the fog bank, deeper the thicker the fog
    const f = this.fogLevel;
    const tint = (L, m, base = L.color) => m.color.copy(base).multiplyScalar(dim).lerp(p.horizon, Math.min(0.94, L.haze + snow * 0.3 + f * 0.3));
    if (this.gate) {
      tint(GATE, this.gate.material);
      tint(ROCK, this.rock.material);
      tint(ROCK, this.rockTop.material, ROCK_TOP);
    }
    if (this.peak) {
      tint(RAINIER, this.peak.material);
      tint(RAINIER, this.peakTop.material, SNOW);
      tint(OLYMPICS, this.range.material);
      tint(OLYMPICS, this.rangeTop.material, SNOW);
    }
    this.shapeBank(0.007 + 0.03 * f + snow * 0.008, this.fogCol);
  }

  update(dt, camera, renderer) {
    this.clock += dt;
    this.updateWeather(dt);
    const p = this.palette(this.phase);
    const snow = this.snowLevel;

    // overcast while it rains: flatten the sky toward the horizon colour and soften the sun
    const grey = snow * 0.55;
    p.top.lerp(p.horizon, grey);
    p.mid.lerp(p.horizon, grey);
    this.hemi.color.copy(p.sky);
    this.hemi.groundColor.copy(p.ground);
    this.hemi.intensity = p.hemiI + snow * 0.15;
    this.sun.color.copy(p.sun);
    this.sun.intensity = p.sunI * (1 - snow * 0.4);
    // fog: in it, the view closes in, the sky greys over toward the fog's colour and the sun's softer
    const f = this.fogLevel;
    this.fogCol.copy(FOG_DAY).lerp(FOG_NIGHT, p.night).lerp(p.horizon, 0.4);
    if (f > 0) {
      p.horizon.lerp(this.fogCol, 0.75 * f);
      p.mid.lerp(p.horizon, 0.6 * f);
      p.top.lerp(p.horizon, 0.5 * f);
      p.fog.lerp(this.fogCol, 0.8 * f);
      this.sun.intensity *= 1 - 0.3 * f;
      this.hemi.intensity += 0.12 * f;
    }
    this.scene.fog.color.copy(p.fog);
    this.scene.fog.far = Math.min(FOG_FAR + (FOG_FAR_SNOW - FOG_FAR) * snow, FOG_FAR + (FOG_FAR_THICK - FOG_FAR) * f);
    this.scene.fog.near = FOG_NEAR + (FOG_NEAR_THICK - FOG_NEAR) * f;
    if (this.clouds) this.clouds.setTint(p.cloud);

    this.skyTimer -= dt;
    if (this.skyTimer <= 0) {
      this.skyTimer = 0.2;
      const ctx = this.skyCanvas.getContext('2d');
      const grad = ctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, `#${p.top.getHexString()}`);
      grad.addColorStop(0.55, `#${p.mid.getHexString()}`);
      grad.addColorStop(1, `#${p.horizon.getHexString()}`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 2, 256);
      this.skyTex.needsUpdate = true;
      this.tintHills(p, snow);
    }

    const clear = 1 - snow * 0.85; // sun, moon and stars hide behind the rain clouds
    this.dark = p.night; // how dark it is, for the headlights (rain clouds don't hide them)
    const night = p.night * clear;
    this.starMat.opacity = night;
    this.stars.visible = night > 0.01;
    this.sky.position.copy(camera.position);
    this.hills.scale.setScalar(camera.far * HILLS_AT);

    // sun and moon on their arcs, fading as they reach the horizon
    const phase = this.phase;
    const sunTheta = arcAngle(phase, 0), moonTheta = arcAngle(phase, 0.5);
    const horizonFade = (y) => Math.min(1, Math.max(0, (y + 0.01) / 0.06));
    arc(sunTheta, this.sunSprite.position).multiplyScalar(SKY_DIST);
    arc(moonTheta, this.moon.position).multiplyScalar(SKY_DIST);
    const sunUp = phase < 0.5 ? horizonFade(this.sunSprite.position.y / SKY_DIST) : 0;
    const moonUp = phase >= 0.5 ? horizonFade(this.moon.position.y / SKY_DIST) : 0;
    this.sunMat.opacity = sunUp * clear;
    this.sunMat.color.copy(p.sun);
    this.sunSprite.visible = this.sunMat.opacity > 0.01;
    this.moonMat.opacity = moonUp * clear;
    this.moon.visible = this.moonMat.opacity > 0.01;

    // light from whichever body is up, blended across sunrise and sunset
    const w = 0.5 + 0.5 * Math.max(-1, Math.min(1, Math.sin(phase * 2 * Math.PI) / Math.sin(HANDOVER * 2 * Math.PI)));
    lightFor(sunTheta, this.tmpA);
    lightFor(moonTheta, this.tmpB);
    this.lightDir.copy(this.tmpB).lerp(this.tmpA, w * w * (3 - 2 * w)).normalize();

    // how the camera is moving, so the rain's streaks can lean into it (smoothed; a jump is not a speed)
    if (this.camSeen && dt > 0) {
      const v = this.tmpC.copy(camera.position).sub(this.camPrev).divideScalar(dt);
      if (v.length() > 150) v.set(0, 0, 0);
      this.camVel.lerp(v, 1 - Math.exp(-dt * 10));
    }
    this.camPrev.copy(camera.position);
    this.camSeen = true;

    this.snow.visible = snow > 0.01;
    if (this.snow.visible) {
      const u = this.snowMat.uniforms;
      u.uTime.value = this.clock % 10000;
      u.uIntensity.value = snow * (1 - (this.shelter || 0)); // none under a garage deck
      // centre the box a little ahead of the camera, where the car is heading
      camera.getWorldDirection(u.uOrigin.value);
      u.uOrigin.value.y = 0;
      u.uOrigin.value.multiplyScalar(14).add(camera.position);
      u.uCamVel.value.copy(this.camVel);
      u.uAspect.value = camera.aspect;
      // pixels per metre at 1 m: keeps flakes the same real size on any screen
      const h = renderer.domElement.height;
      u.uScale.value = (FLAKE_SIZE * h) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
      u.uColor.value.setRGB(0.8, 0.86, 0.95).lerp(p.sky, 0.3 + 0.4 * p.night);
    }
  }
}

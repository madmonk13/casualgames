// Just Drive: a city (src/cities.js, chosen before this loads: boot.js), six ways to drive it.
//   Delivery: pick up takeout from restaurants and race it to customers before the shift clock runs out.
//   Getaway:  the police are after you; stay free as long as you can.
//   Joyride:  no clock, no orders, no police.
//   Relay:    one checkpoint after another, each against the clock.
//   Trial:    laps of a circuit on empty streets, against a ghost of your best.

import * as THREE from 'three';
import { City, WATER_Y } from './city.js';
import { CITY } from './mapdata.js';
import { Backdrop } from './backdrop.js';
import { Bridges } from './bridges.js';
import { NODES, EDGES, KIND, lanes, nearestRoad, at } from './roads.js';
import { lanePath, sample } from './traffic.js';
import { buildCar } from './car.js';
import { damageLook, steamPoint } from './vehicles.js';
import { Debris } from './debris.js';
import { FruitStand, pickSpot } from './fruitstand.js';
import { setNight, setPoolFade } from './nightlights.js';
import { setWet } from './look.js';
import { looseGround } from './ground.js';
import { Gulls } from './gulls.js';
import { Car, CAR_HW, CAR_HL, MAX_HEALTH, GRAVITY, boxOverlap } from './driving.js';
import { Traffic } from './traffic.js';
import { setBumpCity, setBumpPeers, setScarLook, WRECK } from './bump.js';
import { Signals } from './signals.js';
import { Skids } from './skids.js';
import { Deliveries } from './deliveries.js';
import { Police } from './police.js';
import { poseArrow } from './arrow.js';
import { Relay } from './relay.js';
import { Trial, gap, lapTime, crossing } from './trial.js';
import { Race, ordinal, FIELD } from './race.js';
import { Blobs } from './shadows.js';
import { Input } from './input.js';
import { UI, clock, money } from './ui.js';
import { loadSave, writeSave, clearSave, defaultSave, loadGraphics, loadRun, writeRun, clearRun } from './save.js';
import { Clouds, Smoke } from './scenery.js';
import { Environment } from './environment.js';
import { Sfx } from './audio.js';

const STEP = 1 / 120;
const WATER_WORD = CITY.water || 'water'; // (what you fly over off a wall: the river, the bay...)
const CITY_SEED = 7; // the same town every time, so you get to know it
// where you start: the kerb lane of the city's start street (CITY.start), heading away from the
// crossing it names the way it says
const START = (() => {
  const { street, cross, toward: [tx, tz] } = CITY.start;
  const n = crossing(street, cross);
  const away = (e) => { const o = NODES[e.a === n ? e.b : e.a]; return (o.x - NODES[n].x) * tx + (o.z - NODES[n].z) * tz; };
  const e = EDGES.filter((e) => e.name === street && (e.a === n || e.b === n)).sort((a, b) => away(b) - away(a))[0];
  return laneSpot(e, n, 0.35);
})();
// a point a share k of the way along the kerb lane of edge e, going from node `from`, facing along it
function laneSpot(e, from, k) {
  const dir = e.a === from ? 1 : -1;
  const L = lanePath(e, dir, Math.max(0, lanes(e, dir) - 1)), p = sample(L, L.len * k, { x: 0, z: 0, fx: 0, fz: 1 });
  return { x: p.x, z: p.z, facing: Math.atan2(p.fx, p.fz) };
}
const COUNT_STEP = 0.6; // seconds per countdown beat
const WRECK_TIME = 3; // seconds to watch a totaled car roll to a stop
// Delivery
const DEFAULT_SHIFT = 2; // minutes on the clock at the start of a shift, if none's been picked (the choices are in ui.js)
const BONUS_TIME = 8; // every delivery adds this...
const QUICK_BONUS = 14; // ...plus up to this much more for getting there fast
const BUMP_MIN = 4; // hits slower than this don't count as bumps
// Getaway. Busted: crawl slower than BUST_SPEED with a cop within BUST_RANGE and the meter fills in BUST_TIME
const BUST_RANGE = 7.5, BUST_SPEED = 3.5, BUST_TIME = 2.2, BUST_DRAIN = 0.6;
const EVADE_TIME = 8; // out of every cop's sight this long and you drop a star
const HEAT_RATE = 1 / 35; // stars per second of chase
const RAM_HEAT = 0.35; // and per cop you ram
const RAM_SPEED = 6; // a hit this hard counts as ramming
const POINTS = 10; // per second per star
const SCORE_SPEED = 6.7; // m/s (15 mph): slower than this, the chase score stops (no parking somewhere they can't reach)
const EVADE_BONUS = 250; // per star you had when you lost them
const LIE_LOW = 10; // after shaking off a one-star chase, the next one starts this much later
const BUSTED_TIME = 2.2; // seconds to watch them close in before the results
const ROADBLOCK_BONUS = 150; // per star, for getting past a roadblock
// Joyride stunts: points per second in the air, per second of drift, and per near miss
const AIR_POINTS = 100, DRIFT_POINTS = 80, NEAR_MISS_POINTS = 0; // (0: no near miss bonus, they just honk at you; it was 50)
const FRUIT_POINTS = 250; // driving through the fruit stand
// stunts within COMBO_WINDOW seconds of each other chain into a combo: each one in it is worth
// COMBO_STEP more of itself than the last, up to COMBO_MAX times
const COMBO_WINDOW = 3, COMBO_STEP = 0.5, COMBO_MAX = 4;
const DRIFT_SLIP = 3.5; // sliding this fast sideways (m/s) at speed, or braking into a slide, is a drift...
const DRIFT_MIN = 0.4; // ...and one this long scores
const NEAR_GAP = 1.0; // squeezing past traffic with less room than this (m) is a near miss
const NEAR_SPEED = 8; // (at least this much faster than it)
const NEAR_MOVING = 10; // (and going at least this fast yourself: sitting still while traffic squeezes past you doesn't count)

// ---------- renderer & scene ----------
// The loading screen (in index.html, so it's up before any of this loads): the world's built in
// stages, each pausing a moment so the bar can move, and it fades once the first frame's drawn
const loadFill = document.getElementById('load-fill'), loadText = document.getElementById('load-text');
function loadStep(text, k) {
  if (loadText) loadText.textContent = text;
  if (loadFill) loadFill.style.width = `${Math.round(k * 100)}%`;
  // (an animation frame, so it's drawn; or a moment, in a tab that isn't showing)
  return new Promise((r) => {
    requestAnimationFrame(() => setTimeout(r, 0));
    setTimeout(r, 60);
  });
}
let loadingShown = true;
function loadDone() {
  if (!loadingShown) return;
  loadingShown = false;
  if (loadFill) loadFill.style.width = '100%';
  const el = document.getElementById('loading');
  if (!el) return;
  el.classList.add('done');
  setTimeout(() => el.remove(), 600);
}
await loadStep('Starting the engine', 0.05);

const canvas = document.getElementById('game');
// a logarithmic depth buffer keeps depth sharp from the bonnet to the skyline, so parts that
// nearly touch (window bands, bumpers, tyres) never flicker through each other at a distance
// Graphics (Settings): high is everything below; low (picked, or on 'auto' after it was too slow
// here last time) leaves out what costs older phones and tablets most: the logarithmic depth buffer
// (writing depth from the shader stops the GPU skipping hidden pixels: every building behind
// another gets drawn), antialiasing, the sun's shadows (the contact shadows stay), and some pixels
const GFX = loadGraphics();
const LOW = GFX.low;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOW, logarithmicDepthBuffer: !LOW });
// 1.5 looks as sharp as 2-3x on a phone for well under half the pixels; and if frames run slow it
// eases down (see adaptResolution), as far as MIN_RATIO
const MAX_RATIO = LOW ? 1 : 1.5, MIN_RATIO = LOW ? 0.6 : 0.75;
let pixelRatio = Math.min(window.devicePixelRatio, MAX_RATIO);
renderer.setPixelRatio(pixelRatio);
renderer.shadowMap.enabled = !LOW;
renderer.shadowMap.type = THREE.PCFShadowMap;
// filmic tone mapping: highlights roll off instead of clipping, and the colours sit together
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.3, LOW ? 900 : 1500); // a near plane this far keeps the depth buffer sharp (without the log buffer, a nearer far plane helps too)

const hemi = new THREE.HemisphereLight(0xe2f2ff, 0xb4c6da, 1.7);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff3dd, 2.0);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);
const SUN_DIST = 120;

const clouds = new Clouds(scene);
const env = new Environment(scene, { hemi, sun, clouds });
const smoke = new Smoke(scene);
const skids = new Skids(scene);
await loadStep('Building the city', 0.15);
const city = new City(scene, CITY_SEED);
setBumpCity(city); // (so shoved traffic stops at walls, posts and trees)
const signals = new Signals(scene, city);
const traffic = new Traffic(scene, city, signals, LOW ? 18 : 30);
const deliveries = new Deliveries(scene, city);
// a fruit stand on a pavement within reach of the start (a new spot each load), waiting for a car chase
const fruitSpot = pickSpot(city, START.x, START.z);
const fruitStand = fruitSpot ? new FruitStand(scene, city, fruitSpot) : null;
const police = new Police(scene, city);
await loadStep(CITY.crossing || 'Across the water', 0.45);
// the bay, the rest of the city round it all, and the bridge off it
const backdrop = new Backdrop(scene);
const bridges = new Bridges(scene, city, backdrop);
await loadStep('Calling in the traffic', 0.9);
const world = { city }; // (for what's under your wheels: ground.js)
// gulls over the water, where the city has them
const gulls = new Gulls(scene, CITY.gulls || []);
const allTraffic = { vehicles: [], honks: traffic.honks, shove: (v, ...a) => (v.owner || traffic).shove(v, ...a) };
// (a knocked vehicle can be knocked into any other, parked ones too; and shows its dents)
setBumpPeers(allTraffic.vehicles, traffic.honks);
setScarLook((v) => damageLook(v, WRECK));
// contact shadows under everything that moves: traffic, trains, the police and you
const carBlobs = new Blobs(scene, 220, 0.5);
// vehicles lost in the fog aren't drawn (a vehicle's several parts, and there are a lot of them). By
// layers, not visible, which means more than that to the rest of the game: whether it's in play
const FAR_OFF = 470;
function hideFar() {
  const p = body.pos;
  for (const v of allTraffic.vehicles) {
    if (v.parked || !v.group.isObject3D) continue;
    const far = Math.hypot(v.group.position.x - p.x, v.group.position.z - p.z) > FAR_OFF;
    if (far === (v.farOff ?? false)) continue;
    v.farOff = far;
    v.group.traverse((o) => o.layers.set(far ? 1 : 0));
  }
}
function updateBlobs() {
  carBlobs.begin();
  hideFar();
  for (const v of allTraffic.vehicles) if (v.path && v.group.visible && !v.farOff) carBlobs.under(v.group, v.spec.W * 1.25, v.spec.L * 1.12);
  for (const c of police.cops) if (c.active) carBlobs.under(c.model.group, 2.2, 5.0);
  if (race.circuit) for (const R of race.rivals) carBlobs.under(R.mesh, 2.3, 5.0);
  if (car.group.visible) carBlobs.under(car.group, body.box.hw * 2.6, body.box.hl * 2.3);
  carBlobs.end();
}
function gatherTraffic() {
  allTraffic.vehicles.length = 0;
  for (const v of traffic.vehicles) allTraffic.vehicles.push(v);
}
// steam out of the wrecks near you
function steamWrecks(dt) {
  const p = body.pos;
  for (const v of allTraffic.vehicles) {
    if (!v.wrecked || v.spec?.bike || !v.group.visible || Math.abs(v.x - p.x) > 90 || Math.abs(v.z - p.z) > 90) continue;
    const [h, z] = steamPoint(v.type), yaw = v.box.rot;
    smoke.vent(v.x + Math.sin(yaw) * z, v.group.position.y + h, v.z + Math.cos(yaw) * z, dt);
  }
}
// Relay's checkpoints, all over the map
const relay = new Relay(scene, { city });
// and the Time Trial's circuits
const trial = new Trial(scene, { city });
const race = new Race(scene, city);
const sfx = new Sfx();

// ---------- game state ----------
let save = loadSave();
const body = new Car();
body.setStyle(save.style);
const car = buildCar(save.style);
car.setColors(save.colors);
car.lights(LOW); // its headlights: real spotlights, or a cheap pool of light on the road on low graphics
scene.add(car.group);
// bits knocked off it tumble off down the road
const debris = new Debris(scene);
car.onShed((part) => {
  debris.throw(part, body.vel);
  sfx.knock();
});

const input = new Input(canvas);
input.setSensitivity(save.steerSensitivity);
let state = 'menu'; // menu | intro (the mode's tips) | ready | run | ending (totaled or busted, playing out) | results
let run = null; // the current run; run.mode is 'delivery', 'getaway', 'joyride', 'relay' or 'trial'
let accumulator = 0;
// physics runs in fixed steps; the car is drawn part way between the last two
const prevPos = new THREE.Vector3();
let prevFacing = 0;
const view = { pos: new THREE.Vector3(), facing: 0 };
let steerSmooth = 0;
let shake = 0;
let time = 0;
let countdown = 0;
let airClock = 0;

const ui = new UI({
  // choice: what was picked for it (a shift's minutes, or a circuit), or none for the same as last time
  play: (mode, choice) => startRun(mode, null, choice),
  resume: () => {
    const d = loadRun();
    if (d) startRun(d.mode, d);
  },
  endRun: () => state === 'run' && endRun({ gaveUp: true }),
  pause: (on) => setPaused(on),
  style: (id) => {
    car.setStyle(id);
    body.setStyle(id); // (each style drives its own way)
    player.hw = body.box.hw;
    player.hl = body.box.hl;
    writeSave(save);
  },
  colors: (colors) => {
    car.setColors(colors);
    writeSave(save);
  },
  sensitivity: (k) => {
    input.setSensitivity(k);
    writeSave(save);
  },
  intros: () => writeSave(save),
  view: () => writeSave(save),
  arrow: () => writeSave(save),
  start: () => writeSave(save),
  bulletTime: () => writeSave(save),
  // a new graphics setting builds a new renderer: start again with it
  graphics: (mode) => {
    save.graphics = mode;
    save.autoLow = false;
    writeSave(save);
    location.reload();
  },
  reset: () => {
    const { style, colors, steerSensitivity, view, arrow, start } = save; // resetting scores keeps the car and your controls
    clearSave();
    save = defaultSave();
    Object.assign(save, { style, colors, steerSensitivity, view, arrow, start });
    writeSave(save);
    ui.showMenu(save);
  },
});

function parkAtStart(at = START) {
  body.reset(at.x, at.z, at.facing);
  body.pos.y = city.groundAt(at.x, at.z);
  // (and tilted to the hill it's parked on: the physics, which would do it, isn't running yet)
  city.groundNormal(at.x, at.z, body.normal);
  prevPos.copy(body.pos);
  prevFacing = body.facing;
  view.pos.copy(body.pos);
  view.facing = body.facing;
  accumulator = 0;
  steerSmooth = 0;
}

// Somewhere random to start (Settings: Start, Anywhere): in the kerb lane of a street downtown,
// facing along it (not right by an intersection); the same place as always if nowhere turns up.
function randomStart() {
  const streets = EDGES.filter((e) => e.kind === KIND.street && e.len > 50);
  for (let tries = 0; tries < 30; tries++) {
    const e = streets[Math.floor(Math.random() * streets.length)];
    const from = Math.random() < 0.5 ? e.a : e.b, dir = e.a === from ? 1 : -1;
    if (!lanes(e, dir)) continue;
    const spot = laneSpot(e, from, 0.25 + Math.random() * 0.5);
    if (city.insideBuilding(spot.x, spot.z, 2)) continue;
    return spot;
  }
  return START;
}
const startArea = () => 'town';

// Time Trial has the streets to itself: no traffic, and no trains. (on: empty them; otherwise it's
// all put back, round where you are)
let empty = false;
function fillStreets(on = true) {
  empty = !on;
  traffic.reset(body.pos.x, body.pos.z);
  if (empty) {
    for (const v of traffic.vehicles) {
      v.path = null;
      v.group.visible = false;
    }
  }
  gatherTraffic();
}

const FIRST_CIRCUIT = Object.keys(CITY.circuits)[0];
const picked = { delivery: DEFAULT_SHIFT, trial: FIRST_CIRCUIT, race: FIRST_CIRCUIT }; // what was last chosen for the modes with a choice

// mode: which; resume: a saved run to carry on (see snapshotRun), or null for a new one;
// choice: a shift's length in minutes, or which circuit
function startRun(mode, resume = null, choice = null) {
  if (!resume) clearRun();
  if (resume) choice = resume.run.shift;
  if (choice && mode in picked) picked[mode] = choice;
  const circuit = mode === 'race' || mode === 'trial'; // (a circuit's streets are emptied for it)
  parkAtStart(!resume && !circuit && save.start === 'random' ? randomStart() : START);
  skids.clear();
  debris.clear();
  fruitStand?.reset();
  car.reset();
  fillStreets(!circuit);
  police.reset();
  city.resetKnocks();
  if (mode === 'delivery') deliveries.reset(body.pos);
  else deliveries.hide();
  if (mode === 'relay') relay.reset(body.pos, startArea(body.pos));
  else relay.hide();
  if (mode === 'trial') trial.reset(picked.trial);
  else if (mode === 'race') trial.reset(picked.race, true);
  else trial.hide();
  if (mode === 'race') parkAtStart(race.reset(trial.circuit, body.handling.top)); // (at the back of the grid)
  else race.hide();
  run = {
    mode, time: mode === 'delivery' ? picked.delivery * 60 : 0, bestAir: 0, bumps: 0, warned: false, wreck: null, ending: 0,
    // Delivery
    shift: picked.delivery, cash: 0, fares: 0, tips: 0, drops: 0, onTime: 0, food: 0,
    // Time Trial
    circuit: mode === 'race' ? picked.race : picked.trial, laps: [], finished: false,
    // Race (place: where you are, or where you finished)
    place: FIELD, standings: null,
    // Relay
    checkpoints: 0, gates: 0, spare: 0,
    // Getaway (the first cops turn up a few seconds in)
    stunts: 0, blocks: 0,
    score: 0, heat: 0, level: 1, topLevel: 1, bust: 0, evade: 0, hidden: 0, seen: false, chasers: 0, spotted: false, lost: 0, rams: 0, calm: 3,
  };
  countdown = 0;
  placeWas = FIELD;
  placeSince = 0;
  airClock = 0;
  combo = 0;
  comboAt = -99;
  ui.combo(0, 1);
  ui.resetHud();
  if (resume) applyResume(resume);
  // the mode's intro tips first (if they're still on), then the countdown (straight to the
  // countdown, carrying on a run)
  state = 'intro';
  ui.setMode('intro', mode);
  ui.updateHud(run, body, deliveries);
  updateCamera(0, true);
  if (resume) {
    state = 'ready';
    ui.setMode('ready');
    return;
  }
  ui.maybeTour(mode, () => {
    state = 'ready';
    ui.setMode('ready');
  });
}

// ---------- carrying a run on after a reload ----------
// What's saved: the run's numbers, where the car was (and its damage), the time of day and the
// weather, and the delivery order or relay checkpoint in hand. It comes back at a standstill with
// the countdown; the traffic, trains and police are placed afresh round it.
function snapshotRun() {
  if (state !== 'run' || !run || body.crashed || run.mode === 'trial' || run.mode === 'race') return; // (a lap that's been broken off isn't worth carrying on)
  writeRun({
    t: Date.now(), mode: run.mode, run: { ...run, wreck: null },
    car: { x: body.pos.x, y: body.pos.y, z: body.pos.z, facing: body.facing, health: body.health },
    env: env.snapshot(),
    deliveries: run.mode === 'delivery' ? deliveries.snapshot() : null,
    relay: run.mode === 'relay' ? relay.snapshot() : null,
  });
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && snapshotRun());
window.addEventListener('pagehide', snapshotRun);

function applyResume(d) {
  Object.assign(run, d.run, { mode: d.mode, wreck: null, ending: 0, shift: picked.delivery });
  const c = d.car;
  body.reset(c.x, c.z, c.facing);
  body.pos.y = city.surfaceAt(c.x, c.z, c.y + 0.5);
  city.groundNormal(c.x, c.z, body.normal);
  if (Number.isFinite(c.health)) body.health = c.health;
  prevPos.copy(body.pos);
  prevFacing = body.facing;
  view.pos.copy(body.pos);
  view.facing = body.facing;
  traffic.reset(body.pos.x, body.pos.z);
  gatherTraffic();
  env.restore(d.env);
  if (d.mode === 'delivery') deliveries.restore(d.deliveries, body.pos);
  if (d.mode === 'relay') relay.restore(d.relay, body.pos);
}

// what the menu's Continue button says
function resumeLabel(d) {
  const r = d.run;
  const detail = {
    delivery: `${money(r.cash || 0)} · ${clock(Math.max(0, r.time || 0))} left`,
    getaway: `${Math.round(r.score || 0)} points`,
    relay: `checkpoint #${(r.checkpoints || 0) + 1}`,
    joyride: `${r.stunts || 0} stunt points`,
  }[d.mode];
  const name = { delivery: 'shift', getaway: 'getaway', relay: 'relay', joyride: 'joyride' }[d.mode];
  return `▶  Continue your ${name}${detail ? ` · ${detail}` : ''}`;
}

function go() {
  state = 'run';
  ui.setMode('run');
  sfx.count(true);
  ui.toast('Go!');
}

// how: { gaveUp, totaled }
function endRun(how = {}) {
  clearRun();
  deliveries.hide();
  relay.hide();
  trial.hide();
  race.hide();
  input.release();
  save.plays += 1;
  police.reset(); // (clears any roadblock)
  if (run.mode === 'joyride') {
    // nothing to score: straight back to the menu
    save.bestAir = Math.max(save.bestAir, run.bestAir);
    if (run.stunts > save.bestStunts) {
      save.bestStunts = run.stunts;
      ui.toast(`New stunt best: ${run.stunts}!`);
    }
    writeSave(save);
    state = 'menu';
    parkAtStart();
    car.reset();
    police.reset();
    ui.showMenu(save);
    return;
  }
  state = 'results';
  let newBest = false;
  if (run.mode === 'delivery') {
    const best = (save.shifts[run.shift] ??= { cash: 0, drops: 0 }); // (each length of shift has its own)
    newBest = run.cash > best.cash;
    if (newBest) best.cash = run.cash;
    best.drops = Math.max(best.drops, run.drops);
  } else if (run.mode === 'trial') {
    // (the best lap's kept as each lap's finished: updateTrial)
    const best = save.trials[run.circuit], total = run.laps.reduce((a, b) => a + b, 0);
    newBest = !!run.bestLap || (run.finished && (!best.total || total < best.total));
    if (run.finished && (!best.total || total < best.total)) best.total = total;
    fillStreets();
  } else if (run.mode === 'race') {
    const best = save.races[run.circuit], total = run.laps.reduce((a, b) => a + b, 0);
    newBest = run.finished && (!best.place || run.place < best.place || (run.place === best.place && total < best.total));
    if (newBest) Object.assign(best, { place: run.place, total });
    fillStreets();
  } else if (run.mode === 'relay') {
    newBest = run.checkpoints > save.bestRelay && !how.gaveUp;
    if (newBest) save.bestRelay = run.checkpoints;
    save.longestRelay = Math.max(save.longestRelay, run.time);
  } else {
    newBest = run.score > save.bestScore && !how.gaveUp;
    if (newBest) save.bestScore = Math.floor(run.score);
    save.longest = Math.max(save.longest, run.time);
  }
  writeSave(save);
  sfx.runEnd(newBest);
  ui.showResults({ ...run, ...how, newBest }, save);
}

// ---------- pause ----------
let paused = false;
function setPaused(on) {
  if (on && (paused || state !== 'run')) return;
  if (!on && !paused) return;
  paused = on;
  input.release();
  ui.showPause(on);
  if (!on) ui.setMode(state);
}
// leaving the app (switching tabs, locking the phone) pauses a run
document.addEventListener('visibilitychange', () => {
  if (document.hidden) setPaused(true);
});

// ---------- sound controls ----------
const muteBtn = document.getElementById('btn-mute');
// speaker with sound waves, or with a cross when muted
function muteIcon(muted) {
  const line = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"';
  const waves = muted
    ? `<path d="M16 9l6 6M22 9l-6 6" ${line}/>`
    : `<path d="M15.5 8.5a5 5 0 0 1 0 7" ${line}/><path d="M18 6a9 9 0 0 1 0 12" ${line}/>`;
  return `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9H3z"/>${waves}</svg>`;
}
function showMute() {
  muteBtn.innerHTML = muteIcon(sfx.muted);
  muteBtn.setAttribute('aria-label', sfx.muted ? 'Unmute sound' : 'Mute sound');
}
function toggleMute() {
  sfx.toggleMute();
  showMute();
}
muteBtn.onclick = toggleMute;
showMute();
// soft tick on menu buttons
document.addEventListener('click', (e) => {
  if (e.target.closest('button') && e.target.closest('.overlay')) sfx.click();
});

input.onKeyDown = (code) => {
  if (code === 'KeyM') return toggleMute();
  if (code === 'Escape' && ui.picking) return ui.showMenu(save);
  if (code === 'KeyP' || code === 'Escape') return setPaused(!paused);
  if (paused || ui.prefsOpen) return;
  if (ui.picking) {
    // (one of the choices on the picker, or back to the menu)
    const n = Number(/^Digit(\d)$/.exec(code)?.[1]);
    if (n) ui.pickNth(n - 1);
    return;
  }
  if (code === 'KeyC') return setView(save.view === 'car' ? 'chase' : 'car');
  if (state === 'results' && code === 'Enter') startRun(run.mode);
  if (state === 'menu') {
    const mode = { Digit1: 'delivery', Digit2: 'relay', Digit3: 'trial', Digit4: 'race', Digit5: 'getaway', Digit6: 'joyride' }[code]; // top to bottom on the menu
    if (mode) ui.choose(mode);
  }
};

// ---------- per-state updates ----------

// 3, 2, 1, Go!
function updateReady(dt) {
  const beat = Math.floor(countdown / COUNT_STEP);
  countdown += dt;
  const next = Math.floor(countdown / COUNT_STEP);
  if (next !== beat || countdown === dt) {
    if (next >= 3) return go();
    sfx.count(false);
    ui.toast(String(3 - next));
  }
}

function stepCar(dt, ctl) {
  accumulator += dt;
  while (accumulator >= STEP) {
    prevPos.copy(body.pos);
    prevFacing = body.facing;
    body.step(STEP, ctl, city, allTraffic);
    accumulator -= STEP;
  }
}

function updateRun(dt) {
  // (a sharper setting also has the wheel settle on where you're steering sooner)
  steerSmooth += (input.steer(dt) - steerSmooth) * Math.min(1, dt * 12 * Math.max(1, save.steerSensitivity));
  stepCar(dt, { throttle: input.throttle(), steer: steerSmooth, brake: input.brake() });
  snapClock += dt;
  if (snapClock >= 3) {
    snapClock = 0;
    snapshotRun();
  }
  handleHits();
  handleSmashes();
  handleWater();
  handleAir(dt);
  if (body.crashed) return startEnding({ totaled: true });

  if (run.mode === 'delivery') updateDelivery(dt);
  else if (run.mode === 'getaway') updateGetaway(dt);
  else if (run.mode === 'relay') updateRelay(dt);
  else if (run.mode === 'trial') updateTrial(dt);
  else if (run.mode === 'race') updateRace(dt);
  else {
    run.time += dt;
    handleDrift(dt);
    handleNearMisses();
  }
  if (state === 'run') ui.updateHud(run, body, deliveries);
}

// ---------- Relay ----------
function updateRelay(dt) {
  run.time += dt;
  relay.update(dt, body, time);
  for (const e of relay.events) {
    if (e.type === 'reached') {
      run.checkpoints = e.n;
      run.spare += e.spare;
      sfx.coin();
      const c = relay.cp;
      ui.toast(`#${e.n}! ${c.name ? `${c.name}: ` : ''}${c.limit}s`);
    } else if (e.type === 'tick') sfx.count(false);
    else if (e.type === 'timeout') {
      relay.events.length = 0;
      ui.toast("Time's up!");
      return endRun();
    }
  }
  relay.events.length = 0;
}

// ---------- Time Trial ----------
function updateTrial(dt) {
  run.time += dt;
  trial.update(dt, body, time, save.style);
  const best = save.trials[run.circuit];
  let finished = false;
  for (const e of trial.events) {
    if (e.type === 'split') {
      sfx.coin();
      if (e.delta != null) ui.toast(gap(e.delta), e.delta <= 0 ? 'guide' : '');
    } else if (e.type === 'lap') {
      run.laps.push(e.time);
      sfx.chime();
      const record = !best.lap || e.time < best.lap;
      if (record) {
        best.lap = e.time;
        run.bestLap = true;
        writeSave(save);
      }
      ui.toast(`${record ? 'Best lap! ' : ''}${lapTime(e.time)}${e.delta != null ? ` · ${gap(e.delta)}` : ''}`, record ? 'guide' : '');
    } else finished = true;
  }
  trial.events.length = 0;
  if (finished) {
    run.finished = true;
    endRun();
  }
}

// ---------- Race ----------
let placeWas = FIELD, placeSince = 0; // (a change of place is called out once it's held a moment)
function updateRace(dt) {
  run.time += dt;
  trial.update(dt, body, time, save.style);
  race.update(dt, body, race.yours(trial, body.pos), allTraffic);
  for (const h of race.hits) {
    body.damage(Car.hitDamage(h.impact, 0.6), 'car');
    if (h.impact > 3) {
      run.bumps++;
      sfx.crash(h.impact * 1.2);
      shake = Math.max(shake, Math.min(0.6, 0.12 + h.impact * 0.03));
      smoke.sparks({ x: h.x, y: body.pos.y + 0.6, z: h.z, side: 0 }, body.vel);
    }
  }
  race.hits.length = 0;
  let finished = false;
  for (const e of trial.events) {
    if (e.type === 'split') sfx.coin();
    else if (e.type === 'lap') {
      run.laps.push(e.time);
      sfx.chime();
      const laps = trial.circuit.laps;
      if (e.lap < laps) ui.toast(`${e.lap + 1 === laps ? 'Final lap!' : `Lap ${e.lap + 1}`} · ${lapTime(e.time)}`, 'guide');
    } else finished = true;
  }
  trial.events.length = 0;
  run.standings = race.standings(race.yours(trial, body.pos), finished ? run.time : 0);
  run.place = run.standings.findIndex((s) => !s.rival) + 1;
  if (finished) {
    run.finished = true;
    return endRun();
  }
  if (run.place !== placeWas) {
    placeSince += dt;
    if (placeSince > 0.6 && run.time > 3) {
      ui.toast(run.place < placeWas ? `Up to ${ordinal(run.place)}!` : `Down to ${ordinal(run.place)}`, run.place < placeWas ? 'guide' : '');
      placeWas = run.place;
    }
  } else placeSince = 0;
}

// ---------- Delivery ----------
function updateDelivery(dt) {
  deliveries.update(dt, body, time);
  for (const e of deliveries.events) onDeliveryEvent(e);
  deliveries.events.length = 0;
  run.time -= dt;
  if (run.time <= 0) {
    run.time = 0;
    ui.toast("Time's up!");
    endRun();
  }
}

function onDeliveryEvent(e) {
  if (e.type === 'pickup') {
    sfx.refill();
    ui.toast(`Got it! ${e.limit}s to deliver`);
  } else if (e.type === 'delivered') {
    run.cash += e.pay + e.tip;
    run.fares += e.pay;
    run.tips += e.tip;
    run.drops++;
    run.food += e.condition;
    if (!e.late) run.onTime++;
    const bonus = Math.round(BONUS_TIME + QUICK_BONUS * e.frac);
    run.time += bonus;
    sfx.coin();
    sfx.chime();
    ui.toast(e.late ? `Late… ${money(e.pay)} · +${bonus}s` : `${money(e.pay)} + ${money(e.tip)} tip · +${bonus}s`);
  } else if (e.type === 'late') {
    sfx.noBrakes();
    ui.toast('Running late! Half pay, no tip');
  } else if (e.type === 'bump') {
    ui.bump();
  }
}

// ---------- Getaway ----------
function updateGetaway(dt) {
  run.calm = Math.max(0, run.calm - dt);
  police.update(dt, run.level, body, allTraffic, run.calm <= 0);
  police.updateBlock(dt, run.level, body);
  for (const b of police.passed) {
    const bonus = ROADBLOCK_BONUS * run.level;
    run.score += bonus;
    run.blocks = (run.blocks || 0) + 1;
    sfx.chime();
    ui.toast(`Through the roadblock! +${bonus}`);
  }
  police.passed.length = 0;
  bumpCops();
  run.chasers = police.active.length;
  run.seen = police.anySeeing();

  run.time += dt;
  // (the score only runs while you're on the move; the heat keeps building either way)
  run.scoring = run.chasers > 0 && Math.abs(body.speed) >= SCORE_SPEED;
  if (run.scoring) run.score += dt * POINTS * run.level;
  if (run.chasers > 0) {
    run.heat += dt * HEAT_RATE;
  }
  setLevel();

  // Busted: stopped (or crawling) with a cop right on you
  if (police.nearest(body.pos.x, body.pos.z, body.pos.y) < BUST_RANGE && body.speed < BUST_SPEED) run.bust += dt / BUST_TIME;
  else run.bust = Math.max(0, run.bust - dt * BUST_DRAIN);
  if (run.bust >= 1) {
    run.bust = 1;
    return startEnding({ busted: true });
  }

  // Lose 'em: out of every cop's sight long enough and you drop a star (once they've spotted you:
  // hiding from cops that are still looking doesn't count)
  if (run.seen) run.spotted = true;
  if (run.spotted && run.chasers > 0 && !run.seen) run.hidden += dt;
  else run.hidden = Math.max(0, run.hidden - dt * 2);
  run.evade = Math.min(1, run.hidden / EVADE_TIME);
  if (run.hidden >= EVADE_TIME) loseThem();
}

function setLevel() {
  const level = Math.max(1, Math.min(5, 1 + Math.floor(run.heat)));
  if (level > run.level) {
    ui.toast(`Wanted level ${level}!`);
    sfx.horn(true);
  }
  run.level = level;
  run.topLevel = Math.max(run.topLevel, level);
}

function loseThem() {
  const bonus = EVADE_BONUS * run.level;
  run.score += bonus;
  run.lost++;
  run.hidden = 0;
  run.spotted = false;
  sfx.chime();
  sfx.coin();
  if (run.level > 1) {
    run.heat = run.level - 2; // drop to the start of the star below
    ui.toast(`Lost them! ★ down · +${bonus}`);
  } else {
    // shook off a one-star chase: they give up for a while, then the next lot come
    run.heat = 0;
    run.calm = LIE_LOW;
    ui.toast(`Lost them! Lie low… +${bonus}`);
  }
  setLevel();
}

// You and the police cars bump each other: split the push, swap some speed. Ramming a cop
// raises the heat, and every hit costs the car health.
function bumpCops() {
  const me = body.box;
  for (const c of police.active) {
    const m = {};
    if (Math.abs(c.body.pos.y - body.pos.y) > 2) continue; // a deck between you
    if (!boxOverlap(me, c.body.box, m)) continue;
    const depth = m.depth / 2;
    body.pos.x += m.nx * depth;
    body.pos.z += m.nz * depth;
    c.body.pos.x -= m.nx * depth;
    c.body.pos.z -= m.nz * depth;
    const rvx = body.vel.x - c.body.vel.x, rvz = body.vel.z - c.body.vel.z;
    const vn = rvx * m.nx + rvz * m.nz;
    if (vn >= 0) continue;
    const j = -vn * 0.6; // an even, slightly bouncy swap
    body.vel.x += m.nx * j;
    body.vel.z += m.nz * j;
    c.body.vel.x -= m.nx * j;
    c.body.vel.z -= m.nz * j;
    const impact = -vn;
    body.damage(Car.hitDamage(impact, 1.1), 'cop');
    if (impact > 3) {
      sfx.crash(impact * 1.5);
      shake = Math.max(shake, Math.min(0.7, 0.15 + impact * 0.03));
      smoke.sparks({ x: (body.pos.x + c.body.pos.x) / 2, y: body.pos.y + 0.6, z: (body.pos.z + c.body.pos.z) / 2, side: 0 }, body.vel);
    }
    // it only counts as ramming if you were the one driving into it
    const mine = -(body.vel.x * m.nx + body.vel.z * m.nz);
    if (state === 'run' && impact > RAM_SPEED && mine > RAM_SPEED * 0.6 && time - (c.rammedAt ?? -9) > 2) {
      c.rammedAt = time;
      run.rams++;
      run.heat += RAM_HEAT;
      ui.toast('Rammed a cop!');
    }
  }
}

// ---------- endings ----------
// Totaled (any mode) or busted (Getaway): it plays out for a moment before the results. On a
// joyride a totaled car just gets patched up after the moment and you carry on.
function startEnding(how) {
  state = 'ending';
  run.ending = 0;
  run.how = how;
  input.release();
  if (how.totaled) {
    sfx.conk();
    ui.toast('Totaled!');
  } else {
    sfx.crash(12);
    ui.toast('BUSTED!');
  }
  ui.setMode('ending');
}

function updateEnding(dt) {
  stepCar(dt, { throttle: 0, steer: 0, brake: true });
  if (run.mode === 'getaway') {
    police.update(dt, run.level, body, allTraffic, true);
    bumpCops();
  }
  if (run.how.totaled) smoke.steam(body, dt);
  run.ending += dt;
  ui.updateHud(run, body, deliveries);
  if (run.ending < (run.how.busted ? BUSTED_TIME : WRECK_TIME)) return;
  if (run.mode === 'joyride') {
    body.crashed = null;
    body.health = MAX_HEALTH;
    car.reset();
    run.warned = false;
    sfx.repair();
    ui.toast('Patched up!');
    state = 'run';
    ui.setMode('run');
    return;
  }
  endRun(run.how);
}

// the fruit stand: crates, awning and fruit, everywhere, and a bonus
function handleSmashes() {
  for (const c of body.smashed) {
    if (c.smash.kind !== 'fruit' || !fruitStand) continue;
    for (const part of fruitStand.pieces()) {
      const k = 0.4 + Math.random() * 0.7;
      debris.throw(part, { x: body.vel.x * k + (Math.random() - 0.5) * 6, z: body.vel.z * k + (Math.random() - 0.5) * 6 });
    }
    sfx.thud('crate');
    sfx.crash(Math.min(10, body.speed));
    shake = Math.max(shake, 0.25);
    if (run.mode === 'joyride') stunt('Fruit Salad! 🍉', FRUIT_POINTS);
    else if (run.mode === 'getaway') {
      run.score += FRUIT_POINTS;
      ui.toast(`Fruit Salad! 🍉 +${FRUIT_POINTS}`);
    } else ui.toast('Fruit Salad! 🍉');
  }
  body.smashed.length = 0;
}

// Everything the car bumped into since last frame: sounds, sparks, shake, damage, and the food
function handleHits() {
  for (const hit of body.hits) {
    if (hit.kind === 'traffic') {
      sfx.crash(hit.speed * 1.5);
      if (hit.vehicle) hit.vehicle.touched = true; // no near miss for a car you hit
    } else {
      sfx.thud(hit.kind === 'tree' ? 'hay' : hit.kind === 'lamp' || hit.kind === 'cone' ? 'barrel' : 'barrier');
      if (hit.speed > 8) sfx.crash(hit.speed * 1.5);
    }
    if (hit.speed > 5) smoke.sparks({ x: hit.x, y: body.pos.y + 0.5, z: hit.z, side: 0 }, body.vel);
    shake = Math.max(shake, Math.min(0.7, 0.15 + hit.speed * 0.03));
    if (hit.speed >= BUMP_MIN) {
      run.bumps++;
      deliveries.bump(hit.speed);
    }
  }
  body.hits.length = 0;
  let hurt = 0;
  for (const h of body.damageHits) hurt += h.amount;
  body.damageHits.length = 0;
  if (hurt >= 1) {
    ui.damage();
    car.dent();
    if (body.health < MAX_HEALTH * 0.25 && !run.warned && !body.crashed) {
      run.warned = true;
      ui.toast('Engine smoking!');
    }
  }
  for (const v of traffic.honks) {
    const d = Math.hypot(v.x - body.pos.x, v.z - body.pos.z);
    if (d < 60) {
      if (v.cable) sfx.clang(1 - d / 70);
      else sfx.horn(v.type === 'bus' || v.type === 'boxtruck');
    }
  }
  traffic.honks.length = 0;
}

// Airtime: a toast for a good jump; a hard landing rattles the food like a bump does
// (and, while you're up there, whether you went out over the river)
let airOver = null;
const RIVER_JUMP_POINTS = 300; // off the end of a closed bridge, or the bank, and back onto land
function handleAir(dt) {
  if (body.airborne) {
    airClock += dt;
    if (!city.onLand(body.pos.x, body.pos.z) && !bridges.at(body.pos.x, body.pos.z)) airOver = 'river';
  } else {
    if (airClock > 0) {
      // (Joyride scores even a short hop; elsewhere only a real jump gets a callout)
      if (airClock > (run.mode === 'joyride' ? 0.3 : 0.5)) {
        run.bestAir = Math.max(run.bestAir, airClock);
        if (run.mode === 'joyride') {
          const list = [[`Air ${airClock.toFixed(1)}s`, Math.round(airClock * AIR_POINTS)]];
          if (airOver === 'river') list.push([`Over the ${WATER_WORD}`, RIVER_JUMP_POINTS]);
          scoreStunts(list);
        } else ui.toast(airOver === 'river' ? `Over the ${WATER_WORD}!` : `Airtime ${airClock.toFixed(1)}s!`);
        sfx.chime();
      }
      airClock = 0;
      airOver = null;
    }
    if (body.contact && city.onLand(body.pos.x, body.pos.z) && !bridges.at(body.pos.x, body.pos.z)) lastGround = { x: body.pos.x, z: body.pos.z };
  }
  if (body.landing > 0) {
    sfx.landing(body.landing * 2);
    shake = Math.max(shake, Math.min(0.6, body.landing * 0.05));
    camKick = Math.max(camKick, Math.min(0.9, body.landing * 0.07)); // the camera dips with the landing
    deliveries.bump(body.landing * 0.6);
    body.landing = 0;
  }
}

// ---------- Joyride stunts ----------
let combo = 0, comboAt = -99, lastGround = null, snapClock = 0;
const comboMult = () => Math.min(COMBO_MAX, 1 + COMBO_STEP * (combo - 1));
function stunt(what, points) {
  scoreStunts([[what, points]]);
}
// into the river (off the bank, off a bridge, or over the barricade): a splash, and you're back on
// the street nearest where you last had your wheels on the ground, facing along it
function handleWater() {
  if (body.pos.y > WATER_Y + 0.6 || city.onLand(body.pos.x, body.pos.z)) return;
  sfx.splash();
  ui.toast('Splash!');
  const g = lastGround || START;
  const n = nearestRoad(g.x, g.z, (e) => e.kind === KIND.street);
  let r = START;
  if (n) {
    // (a little way back from the end of its street, facing away from the water)
    const s = Math.max(n.e.clear[0] + 4, Math.min(n.e.len - n.e.clear[1] - 4, n.s));
    const p = at(n.e, s), q = at(n.e, n.e.len / 2);
    const toward = (q.x - p.x) * p.fx + (q.z - p.z) * p.fz >= 0 ? 1 : -1;
    r = { x: p.x - p.fz * toward * 1.7, z: p.z + p.fx * toward * 1.7, facing: Math.atan2(p.fx * toward, p.fz * toward) };
  }
  body.reset(r.x, r.z, r.facing);
  body.pos.y = city.surfaceAt(r.x, r.z, 50);
  prevPos.copy(body.pos);
  prevFacing = body.facing;
  airClock = 0;
  airOver = null;
  updateCamera(0, true);
}

// several at once (a jump that went over a train): one toast for them all
function scoreStunts(list) {
  let total = 0;
  for (const [, points] of list) {
    combo = time - comboAt < COMBO_WINDOW ? combo + 1 : 1;
    comboAt = time;
    total += Math.round(points * comboMult());
  }
  run.stunts += total;
  ui.toast(`${list.map(([what]) => what).join(' + ')} +${total}`);
  ui.combo(combo, comboMult());
}

// drifts: sliding sideways at speed; scored when the slide ends
let driftClock = 0, driftCalm = 0;
function handleDrift(dt) {
  if (body.contact && body.speed > 8 && (body.sliding || body.slip - (body.braking ? 2.6 : 0) > DRIFT_SLIP) && !body.crashed) {
    driftClock += dt;
    driftCalm = 0;
  } else if (driftClock > 0) {
    driftCalm += dt;
    if (driftCalm > 0.25) {
      if (driftClock > DRIFT_MIN) {
        stunt(`Drift ${driftClock.toFixed(1)}s`, Math.round(driftClock * DRIFT_POINTS));
        sfx.chime();
      }
      driftClock = 0;
    }
  }
}

// near misses: how close you came to each car you passed; once you're clear of it, as long as you
// didn't touch it, it honks (and scores, if NEAR_MISS_POINTS isn't 0)
function handleNearMisses() {
  const p = body.pos;
  for (const v of allTraffic.vehicles) {
    if (!v.path) continue;
    const dx = p.x - v.x, dz = p.z - v.z, d = Math.hypot(dx, dz);
    // (only ones you can see, at about your level: not a metro train out of sight under the
    // ground, nor the town's traffic parked out of sight while you're away)
    const there = v.group.visible && Math.abs(v.group.position.y - p.y) < 3;
    // one that vanished or jumped since last frame (put back somewhere out of sight, as the loop's
    // cars are when they come off the end of their route at the foot of the highway's ramp) didn't
    // drive away from you: no near miss for it
    if (v.nearGap !== undefined && (!there || Math.hypot(v.x - v.nearX, v.z - v.nearZ) > 15)) {
      v.nearGap = undefined;
      v.touched = false;
    }
    v.nearX = v.x;
    v.nearZ = v.z;
    if (d < 10 && there) {
      const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
      // the gap between your car and its box, roughly
      const gap = Math.max(Math.abs(dx * c - dz * s) - v.spec.W / 2, Math.abs(dx * s + dz * c) - v.spec.L / 2) - body.box.hw;
      const rel = Math.hypot(body.vel.x - v.vx, body.vel.z - v.vz);
      if (rel > NEAR_SPEED && body.speed > NEAR_MOVING) v.nearGap = Math.min(v.nearGap ?? Infinity, gap);
    } else if (d > 14 && v.nearGap !== undefined) {
      if (v.nearGap < NEAR_GAP && !v.touched) {
        if (NEAR_MISS_POINTS) stunt('Near miss', NEAR_MISS_POINTS);
        if (v.train) sfx.trainHorn(0.9);
        else if (v.cable) sfx.clang(0.9);
        else sfx.horn(v.type === 'bus' || v.type === 'boxtruck');
      }
      v.nearGap = undefined;
      v.touched = false;
    }
  }
}

// ---------- visuals ----------
const qTarget = new THREE.Quaternion();
const basis = new THREE.Matrix4();
const F = new THREE.Vector3(), U = new THREE.Vector3(), X = new THREE.Vector3();

function updateCarVisual(dt) {
  const a = state === 'run' ? accumulator / STEP : 1;
  view.pos.lerpVectors(prevPos, body.pos, a);
  view.facing = prevFacing + (body.facing - prevFacing) * a;
  car.group.position.copy(view.pos);
  // sit on the slope on the ground; in the air, pitch with the flight path
  F.set(Math.sin(view.facing), 0, Math.cos(view.facing));
  if (body.contact) {
    U.copy(body.normal);
  } else {
    const vh = Math.max(4, body.speed);
    const pitch = THREE.MathUtils.clamp(Math.atan2(body.vy, vh), -0.45, 0.45) * Math.sign(body.forwardSpeed || 1);
    U.set(0, 1, 0).applyAxisAngle(X.set(F.z, 0, -F.x), -pitch);
  }
  X.crossVectors(U, F).normalize();
  F.crossVectors(X, U);
  basis.makeBasis(X, U, F);
  qTarget.setFromRotationMatrix(basis);
  car.group.quaternion.slerp(qTarget, 1 - Math.exp(-dt * 12));
  car.animate(dt, {
    steer: state === 'run' ? steerSmooth : 0,
    airborne: body.airborne,
    boosting: false,
    crashed: !!body.crashed,
    conked: !!body.crashed, // a totaled car just rolls to a stop on its wheels
    speed: body.forwardSpeed,
    damage: 1 - body.health / MAX_HEALTH,
  });
}

const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const camTarget = new THREE.Vector3();
const lookTarget = new THREE.Vector3();
let camYaw = 0;
let prefsShift = 0;
let camKick = 0; // metres the chase camera dips after a hard landing, easing back
let camLean = 0; // radians it rolls into a turn
let wide = 0; // how much of a phone on its side the screen is (wide and short), 0–1: set in resize

// the in-car view: the camera rides fixed at the driver's eye, looking out over the bonnet
const EYE = new THREE.Vector3(), AHEAD = new THREE.Vector3();
let carInside = false; // the car is drawn as seen from inside (its glass hidden)
function driverView() {
  car.group.updateMatrixWorld();
  car.group.localToWorld(camTarget.fromArray(car.eye()));
  AHEAD.set(0, -car.eyeDip(), 1).applyQuaternion(car.group.quaternion);
  lookTarget.copy(camTarget).addScaledVector(AHEAD, 10);
}
function setView(v) {
  save.view = v;
  writeSave(save);
  if (ui.prefsOpen) ui.refreshPrefs();
  ui.toast(v === 'car' ? 'In the car' : 'Behind the car');
}

// never inside a building: slide the camera in toward the car (at p) until it's clear
function clearOfBuildings(c, p) {
  for (let k = 0; k < 8 && city.insideBuilding(c.x, c.z, 0.8, c.y); k++) {
    c.x += (p.x - c.x) * 0.2;
    c.z += (p.z - c.z) * 0.2;
    c.y += 0.6;
  }
}

// Bullet time: on a big jump (one that climbs for BT_CLIMB s of game time or more, going by how
// fast it's still rising) the world slows right down (to BT_SLOW of normal) for the rest of the way
// up, and the camera swings up over the car and back down behind it. It's all over by the top: from just past it
// the world's back to normal speed, with the camera behind the car again, so you can steer for the
// landing as on any other jump. Black bars top and bottom while it lasts. Once a jump. (Unless it's
// switched off in Settings)
const BULLET_TIME = false; // (switched off for now, setting and all: true brings it back)
const BT_CLIMB = 0.5; // (seconds of climb, all told)
const BT_FROM = 0.3; // (starting once it's been climbing this long)
const BT_SLOW = 0.2, BT_MAX = 3, BT_RISE = 1.0; // (how far up over the car it swings, radians: to about 73°, looking down)
const BT_PAST = 1.2; // (it's over once it's falling this fast, m/s: just past the top)
const bt = { on: false, used: false, climb: 0, t: 0, game: 0, rise: 1, k: 1 };
const btBars = document.getElementById('bullet-time');
if (!BULLET_TIME) document.getElementById('pref-bullet-time').style.display = 'none';
function updateBulletTime(real) {
  const flying = state === 'run' && body.airborne;
  if (!flying) {
    bt.climb = 0;
    bt.used = false;
  } else if (body.vy > 0) bt.climb += real * bt.k;
  // (how much longer it'll be rising: vy / GRAVITY)
  if (!bt.on && BULLET_TIME && save.bulletTime && flying && !bt.used && body.vy > 0 && bt.climb >= BT_FROM && bt.climb + body.vy / GRAVITY >= BT_CLIMB) {
    bt.on = bt.used = true;
    bt.t = bt.game = 0;
    bt.rise = body.vy / GRAVITY + BT_PAST / GRAVITY; // (game seconds till it's over)
    btBars.classList.add('on');
  }
  if (bt.on) {
    bt.t += real;
    bt.game += real * bt.k;
    if (!flying || body.vy < -BT_PAST || bt.t > BT_MAX) {
      bt.on = false;
      btBars.classList.remove('on');
    }
  }
  // (easing into the slow-down quickly, and out of it quickly too: the drop's at full speed)
  const want = bt.on ? BT_SLOW : 1;
  bt.k += (want - bt.k) * Math.min(1, real * 12);
  if (!bt.on && (bt.k > 0.98 || state !== 'run')) bt.k = 1;
}

// how far the road's clear ahead of your nose (for your headlights' pool on low graphics): the
// nearest vehicle in front, out to the pool's reach
function clearAhead(reach = 18) {
  const fx = Math.sin(body.facing), fz = Math.cos(body.facing), p = body.pos, nose = 2.3;
  let free = reach;
  for (const v of allTraffic.vehicles) {
    if (!v.group?.visible) continue;
    const dx = v.x - p.x, dz = v.z - p.z;
    const along = dx * fx + dz * fz - nose - v.spec.L / 2;
    if (along < -v.spec.L || along >= free || Math.abs(dx * fz - dz * fx) > 1.4 + v.spec.W / 2) continue;
    free = Math.max(0, along);
  }
  return free;
}

function updateCamera(dt, snap = false) {
  const p = view.pos;
  const inside = save.view === 'car' && (state === 'run' || state === 'ready') && !bt.on;
  if (inside !== carInside) {
    car.setInside((carInside = inside));
    // from the driver's seat the wheel and the roof lining are close: bring the near plane in
    // (less far without the log depth buffer, which keeps the distance sharp)
    camera.near = inside ? (LOW ? 0.12 : 0.05) : 0.3;
    camera.updateProjectionMatrix();
  }
  if (state === 'menu' && ui.prefsOpen) {
    // close-up, circling the car so the paint job can be seen
    const a = time * 0.5;
    camTarget.set(p.x + Math.sin(a) * 6, p.y + 1.8, p.z + Math.cos(a) * 6);
    lookTarget.set(p.x, p.y + 0.6, p.z);
  } else if (state === 'menu' || state === 'results' || state === 'ending') {
    // a slow drift round the car (pulled back to watch the cops close in)
    const busted = state === 'ending' && run.how.busted;
    const a = view.facing + Math.PI + Math.sin(time * 0.2) * 0.8;
    const r = busted ? 12 : 9;
    camTarget.set(p.x + Math.sin(a) * r, p.y + (busted ? 6 : 3.4), p.z + Math.cos(a) * r);
    lookTarget.set(p.x, p.y + 1.2, p.z);
  } else if (bt.on) {
    // bullet time: rising from behind up over the car, looking down on it as it hangs there, and
    // back down behind by the top of the jump. (Still following the car round as it turns in the
    // air, as the chase cam does, so behind is behind where it's heading now; and never quite
    // straight over it, so there's always a way that's up on the screen)
    let d = view.facing - camYaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    camYaw += d * Math.min(1, dt * 3.2);
    const e = Math.min(1, bt.game / bt.rise), s = Math.sin(e * Math.PI);
    const a = camYaw + Math.PI, el = 0.28 + s * BT_RISE; // (how far up, as an angle: from the chase cam's to nearly overhead)
    const r = 8.5 + s * 1.5;
    camTarget.set(p.x + Math.sin(a) * Math.cos(el) * r, p.y + 0.6 + Math.sin(el) * r, p.z + Math.cos(a) * Math.cos(el) * r);
    clearOfBuildings(camTarget, p);
    camTarget.y = Math.max(camTarget.y, city.surfaceAt(camTarget.x, camTarget.z, p.y) + 1.2);
    lookTarget.set(p.x, p.y + 0.5, p.z);
  } else if (inside) {
    driverView();
    camYaw = view.facing; // (so switching back to the chase view starts square behind)
  } else {
    // chase cam: swings round behind the car as it turns, a little behind the pace
    let d = view.facing - camYaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    camYaw = snap ? view.facing : camYaw + d * Math.min(1, dt * 3.2);
    const sp = body.speed;
    // on a wide, short screen (a phone on its side) it comes in close behind the car and lower, looking
    // further up the road, so the car sits at the foot of the picture with the road ahead above it
    // (and it hardly drops back with speed: see also the follow and the field of view below)
    const fast = 1 - wide * 0.8;
    const back = 8 - wide * 2.4 + Math.min(2.5, sp * 0.06) * fast, up = 3.9 - wide * 1.4 + Math.min(1.2, sp * 0.03) * fast;
    const ahead = 7 + wide * 5;
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    camTarget.set(p.x - fx * back, p.y + up, p.z - fz * back);
    clearOfBuildings(camTarget, p);
    // never under a hill either
    camTarget.y = Math.max(camTarget.y, city.surfaceAt(camTarget.x, camTarget.z, p.y) + 1.6);
    // and in a garage, under the deck above (the one over the car or over the camera, whichever's lower)
    const ceil = Math.min(city.ceilingAt(p.x, p.z, p.y), city.ceilingAt(camTarget.x, camTarget.z, p.y));
    if (ceil < Infinity) camTarget.y = Math.max(p.y + 1.2, Math.min(camTarget.y, ceil - 0.45));
    camTarget.y -= camKick;
    lookTarget.set(p.x + fx * ahead, p.y + 1.1 - camKick * 0.5, p.z + fz * ahead);
  }

  if (snap || inside) {
    camPos.copy(camTarget);
    camLook.copy(lookTarget);
  } else {
    // (following closer on a phone on its side, so it doesn't trail so far behind at speed)
    camPos.lerp(camTarget, 1 - Math.exp(-dt * (8 + wide * 14)));
    camLook.lerp(lookTarget, 1 - Math.exp(-dt * 10));
  }
  camera.position.copy(camPos);
  camera.lookAt(camLook);
  camKick *= Math.exp(-dt * 5);
  // lean a little into turns, more the faster you're going
  const lean = state === 'run' && !inside ? steerSmooth * 0.045 * Math.min(1, body.speed / 22) : 0;
  // (and from the bike's saddle, with the bike: the camera looks the opposite way to its frame's z)
  camLean = inside ? -car.eyeRoll() : camLean + (lean - camLean) * Math.min(1, dt * 4);
  camera.rotateZ(camLean);
  if (shake > 0) {
    shake = Math.max(0, shake - dt * 1.4);
    const a = shake * shake;
    camera.position.x += (Math.random() - 0.5) * a;
    camera.position.y += (Math.random() - 0.5) * a;
  }

  const fov = bt.on ? 50 : state === 'run' ? 60 + Math.min(14, body.speed * 0.35) * (1 - wide * 0.6) : 60;
  if (Math.abs(camera.fov - fov) > 0.05) {
    camera.fov += (fov - camera.fov) * Math.min(1, dt * 3);
    camera.updateProjectionMatrix();
  }

  // slide the picture clear of the preferences panel (right of it in landscape, below it in portrait)
  const want = state === 'menu' && ui.prefsOpen ? 1 : 0;
  const shiftAmt = snap ? want : prefsShift + (want - prefsShift) * Math.min(1, dt * 6);
  if (Math.abs(shiftAmt - prefsShift) > 1e-3 || (snap && shiftAmt !== prefsShift)) {
    prefsShift = shiftAmt;
    const w = window.innerWidth, h = window.innerHeight;
    if (prefsShift < 1e-3) camera.clearViewOffset();
    else if (w >= h) camera.setViewOffset(w, h, -prefsShift * w * 0.2, 0, w, h);
    else camera.setViewOffset(w, h, 0, -prefsShift * h * 0.25, w, h);
  }

  sun.position.copy(p).addScaledVector(env.lightDir, SUN_DIST);
  sun.target.position.copy(p);
  clouds.update(dt, camera); // the clouds ride a ring round the camera, far off over the rooftops
  // no rain under a garage deck
  const roofed = city.ceilingAt(camera.position.x, camera.position.z, camera.position.y - 0.5) < Infinity ? 1 : 0;
  env.shelter = (env.shelter || 0) + (roofed - (env.shelter || 0)) * Math.min(1, dt * 6);
  env.update(dt, camera, renderer);
  setNight(env.dark ?? 0);
  if (scene.fog) setPoolFade(scene.fog.near, scene.fog.far);
  traffic.lit = (env.dark ?? 0) > 0.25; // (dark enough for the headlights' light to show)
  if (LOW && traffic.lit) car.setPool(clearAhead(), dt);
  setWet(env.wet, env.p.horizon);
}

// the guide arrow, in whichever mode has one (arrow.js), now the camera's in place
let hudEnd = 0, hudEndAt = -9; // where the readouts end, in pixels down the screen: measured now and then
function poseArrows() {
  for (const m of [deliveries, relay, trial]) {
    if (!m.arrow.visible) continue;
    const sideways = wide > 0.5;
    if (time - hudEndAt > 1) {
      hudEndAt = time;
      // (sideways, the meters and the order are off to the left: there's only the row of readouts above it)
      hudEnd = document.querySelector(sideways ? '#hud .hud-row' : '#hud').getBoundingClientRect().bottom;
    }
    const pinned = sideways || window.innerHeight > window.innerWidth; // (a phone, either way up)
    poseArrow(m.arrow, camera, view, { style: save.arrow, inside: carInside, wide: sideways, pinned, top: hudEnd, h: window.innerHeight, time });
  }
}

// ---------- loop ----------
function resize() {
  hudEndAt = -9;
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  wide = Math.min(1, Math.max(0, (w / h - 1.5) / 0.5)) * Math.min(1, Math.max(0, (640 - h) / 160));
}
window.addEventListener('resize', resize);
resize();

// Frame pacing: play runs at 60fps and the menu, results and pause at 30, landing on whole
// display refreshes, so 90/120 Hz screens draw every other refresh instead of doubling the work.
let refresh = 1000 / 60; // ms between display refreshes, measured below
let rafPrev = 0;
const rafGaps = [];
function noteRefresh(now) {
  const d = now - rafPrev;
  rafPrev = now;
  if (d <= 2 || d >= 60) return;
  rafGaps.push(d);
  if (rafGaps.length < 45) return;
  rafGaps.sort((a, b) => a - b);
  refresh = rafGaps[22];
  rafGaps.length = 0;
}
// Resolution that follows the frame rate: while you're driving, if frames take much longer than
// they should the pixel ratio comes down a step (as far as MIN_RATIO), and goes back up when there's
// room again. On 'auto', still too slow at the lowest step: the sun's shadows go, and it starts on
// low next time.
let mapClock = 0, frameAvg = 1 / 60, adaptClock = 0, slowChecks = 0;
function adaptResolution(dt) {
  // (not in a window that's behind another: browsers slow those down, which says nothing about this machine)
  if (document.hidden || !document.hasFocus()) {
    frameAvg = 1 / 60;
    adaptClock = slowChecks = 0;
    return;
  }
  frameAvg += (dt - frameAvg) * 0.05;
  adaptClock += dt;
  if (adaptClock < 2) return;
  adaptClock = 0;
  const target = frameGap(false) / 1000 + refresh / 2000;
  let next = pixelRatio;
  if (frameAvg > target * 1.3) next = Math.max(MIN_RATIO, pixelRatio * 0.85);
  else if (frameAvg < target * 1.05) next = Math.min(MAX_RATIO, window.devicePixelRatio, pixelRatio * 1.1);
  if (Math.abs(next - pixelRatio) > 0.01) {
    pixelRatio = next;
    renderer.setPixelRatio(pixelRatio);
    resize();
  }
  if (GFX.mode === 'auto' && !LOW && pixelRatio <= MIN_RATIO + 0.01 && frameAvg > target * 1.5) {
    if (++slowChecks >= 2 && renderer.shadowMap.enabled) {
      renderer.shadowMap.enabled = false;
      scene.traverse((o) => o.material && [].concat(o.material).forEach((m) => (m.needsUpdate = true)));
      save.autoLow = true;
      save.autoLowAt = Date.now();
      writeSave(save);
      ui.toast('Lighter graphics on (see Settings)');
    }
  } else slowChecks = 0;
}

function frameGap(idle) {
  const want = idle ? 1000 / 30 : 1000 / 60;
  const k = Math.max(1, Math.floor(want / refresh + 0.25)); // refreshes per drawn frame
  return k * refresh - refresh * 0.5;
}

const player = { x: 0, z: 0, hw: body.box.hw, hl: body.box.hl, rot: 0, vx: 0, vz: 0 };
const speedLines = document.getElementById('speed-lines');
let speedLinesShown = 0;

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  noteRefresh(now);
  if (now - last < frameGap(paused || state === 'menu' || state === 'results')) return;
  const real = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (paused) {
    sfx.update({ running: false, idle: false, speed: 0, contact: false, slip: 0, airborne: false, boosting: false, health: 1 });
    sfx.sirenUpdate(Infinity, time);
    sfx.trainUpdate(Infinity, 0, 0);
    renderer.render(scene, camera);
    return;
  }
  // (in bullet time the world runs slow: everything but the camera takes the slowed time)
  updateBulletTime(real);
  const dt = real * bt.k;
  time += dt;

  if (state === 'ready') updateReady(dt);
  else if (state === 'run') updateRun(dt);
  else if (state === 'ending') updateEnding(dt);
  // traffic keeps moving behind the menu too, so the city feels alive
  player.x = body.pos.x;
  player.z = body.pos.z;
  player.rot = body.facing;
  gulls.update(dt, camera.position, true);
  if (empty) traffic.clock += dt; // (the lights still change)
  else traffic.update(dt, player);
  gatherTraffic();
  signals.update(traffic.clock);
  fruitStand?.update(body.pos);
  city.update(time);
  city.updateKnocks(dt);
  const loose = body.contact && body.speed > 5 ? looseGround(body.pos, world) : null;
  smoke.emit(body, dt, loose, env.wet);
  steamWrecks(dt);
  smoke.update(dt);
  debris.update(dt, (x, z, y) => city.surfaceAt(x, z, y));
  // tyre marks while sliding or braking hard
  const skidding = state !== 'menu' && body.contact && body.speed > 4 && (body.slip > 3 || (body.braking && body.forwardSpeed > 8));
  skids.update(body, city, skidding);
  // and the screech that goes with them: harder the more sideways you are, or the faster you're braking from
  const skid = skidding ? Math.min(1, Math.max(0.35 + (body.slip - 3) / 5, body.braking ? body.forwardSpeed / 30 : 0)) : 0;
  // speed lines at the edges of the screen above about 50 mph
  const lines = state === 'run' ? Math.max(0, Math.min(1, (body.speed - 22) / 10)) : 0;
  if (Math.abs(lines - speedLinesShown) > 0.02) {
    speedLinesShown = lines;
    speedLines.style.opacity = (lines * 0.5).toFixed(2);
  }
  const playing = state === 'run' || state === 'ending';
  const chase = playing && run.mode === 'getaway';
  sfx.update({
    running: state === 'run', idle: state === 'ready', speed: body.speed, contact: body.contact,
    slip: state === 'run' ? body.slip : 0, skid: state === 'run' ? skid : 0, airborne: body.airborne, boosting: false, health: body.health / MAX_HEALTH,
    // how hard the engine's working: your foot on the gas (or backing up), none while braking
    throttle: state === 'run' ? (body.reversing ? Math.abs(input.throttle()) : Math.max(0, input.throttle())) : 0,
  });
  sfx.sirenUpdate(chase ? police.nearest(body.pos.x, body.pos.z) : Infinity, time);
  // a damaged car trails smoke: grey and thin at first, thick and dark near the end
  if (state === 'run' && body.health < MAX_HEALTH * 0.5) smoke.damaged(body, 1 - body.health / (MAX_HEALTH * 0.5), dt);
  updateCarVisual(dt);
  updateCamera(real);
  poseArrows();
  // (the minimap's a lot of canvas drawing: a dozen or so times a second is plenty)
  mapClock -= dt;
  if ((state === 'intro' || state === 'ready' || playing) && mapClock <= 0) {
    mapClock = LOW ? 1 / 10 : 1 / 15;
    ui.drawMap(body, allTraffic, run.mode === 'delivery' ? deliveries : null, run.mode === 'getaway' ? police : null);
  }
  if (playing) adaptResolution(real);
  updateBlobs();
  renderer.render(scene, camera);
  loadDone();
}

ui.city = city; // the minimap draws the parks and alleys
ui.relay = relay;
ui.trial = trial;
ui.race = race;
parkAtStart();
traffic.reset(body.pos.x, body.pos.z);
gatherTraffic();
deliveries.hide();
updateCamera(0, true);
ui.showMenu(save);
{
  const d = loadRun();
  ui.offerResume(d ? resumeLabel(d) : null);
}
// Compile every material's shaders now, not the first time each comes into view (which stalls a
// frame mid-drive): everything in the scene, the hidden things too (police, rivals, markers...)
{
  const hidden = [];
  scene.traverse((o) => {
    if (!o.visible) {
      hidden.push(o);
      o.visible = true;
    }
  });
  try {
    if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
    else renderer.compile(scene, camera);
  } catch (e) {
    console.warn('shader warm-up', e);
  }
  for (const o of hidden) o.visible = false;
}
requestAnimationFrame(frame);

// handy for debugging from the console
window.__justdrive = window.__city = { fruitStand, input, body, sfx, traffic, signals, police, deliveries, city, env, car, get state() { return state; }, get run() { return run; }, renderer, scene, camera, backdrop, bridges, gulls, relay, trial, race, get bt() { return bt; } };

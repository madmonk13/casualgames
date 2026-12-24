// Each mode's bests, and the car's style and colours, stored in localStorage. Every access is guarded so the
// game still runs (without saving) in private windows or when storage is blocked.
// Each city keeps its own bests, runs and ghosts, under the name it always has (CITY.save); the
// preferences (the car, the controls, the view, the graphics) are kept once for them all.
import { CITY } from './mapdata.js';

const KEY = `${CITY.save}.save.v1`;
const PREFS_KEY = 'justdrive.prefs.v1';
const PREFS = ['style', 'colors', 'steerSensitivity', 'start', 'view', 'arrow', 'bulletTime', 'graphics', 'autoLow', 'autoLowAt'];
const CIRCUIT_IDS = Object.keys(CITY.circuits);

export const DEFAULT_SENSITIVITY = 1; // steering: 1 = a 70 px slide (or a steering key) is full lock; lower is gentler (see input.js)
export const SENS_MIN = 0.3;
export const SENS_MAX = 1.5;
export const DEFAULT_COLORS = { body: '#e84a3a', stripe: '#f7f7f2', rims: '#c0c6cc' };
export const DEFAULT_STYLE = 'coupe';
export const STYLE_IDS = ['coupe', 'muscle', 'hatch', 'pickup', 'supercar', 'roadster', 'bike'];
const HEX = /^#[0-9a-f]{6}$/i;

export function defaultSave() {
  return {
    version: 1,
    shifts: { 2: { cash: 0, drops: 0 }, 5: { cash: 0, drops: 0 }, 10: { cash: 0, drops: 0 } }, // Delivery: most earned, and most deliveries, for each length of shift (minutes)
    bestScore: 0, // Getaway: best score
    longest: 0, // Getaway: longest time free, in seconds
    bestAir: 0, // Joyride: longest jump, in seconds
    bestStunts: 0, // Joyride: most stunt points in one ride
    bestRelay: 0, // Relay: most checkpoints in one relay
    longestRelay: 0, // Relay: longest relay, in seconds
    trials: Object.fromEntries(CIRCUIT_IDS.map((id) => [id, { lap: 0, total: 0 }])), // Time Trial: each circuit's best lap and best run, in seconds (0: none yet)
    races: Object.fromEntries(CIRCUIT_IDS.map((id) => [id, { place: 0, total: 0 }])), // Race: each circuit's best finish (1st...; 0: none yet) and the time it took
    plays: 0,
    intros: { delivery: true, getaway: true, joyride: true, relay: true, trial: true, race: true }, // show each mode's intro tips when it starts
    style: DEFAULT_STYLE, // preference: the car's body style
    colors: { ...DEFAULT_COLORS }, // preferences: body, stripe and rim colours
    steerSensitivity: DEFAULT_SENSITIVITY, // preference: how sharply the steering answers a slide or a key
    start: 'fixed', // preference: where a run starts, 'fixed' (the same street corner) or 'random' (anywhere in town or Maple Grove)
    view: 'chase', // preference: the camera while driving, 'chase' (behind the car) or 'car' (the driver's seat)
    arrow: '3d', // preference: the guide arrow, '3d' (a solid one) or 'flat' (like a sat nav's)
    bulletTime: true, // preference: slow motion and a swing round the car on the way up a big jump
    graphics: 'auto', // preference: 'auto' (sharp, easing off if it's slow), 'high' or 'low' (for older phones and tablets)
    autoLow: false, // on 'auto', it was too slow here last time: start light...
    autoLowAt: 0, // ...for a week from then (Date.now()), and then try again
  };
}

// keep only well-formed colours, so a hand-edited or old save can't break the car
function cleanColors(colors) {
  const out = { ...DEFAULT_COLORS };
  for (const k of Object.keys(out)) if (typeof colors?.[k] === 'string' && HEX.test(colors[k])) out[k] = colors[k].toLowerCase();
  return out;
}

// each entry's numbers over the defaults, anything else left out
function cleanBests(defaults, saved) {
  const num = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
  return Object.fromEntries(Object.entries(defaults).map(([id, d]) => [id, Object.fromEntries(Object.keys(d).map((k) => [k, num(saved?.[id]?.[k])]))]));
}

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY), prefs = localStorage.getItem(PREFS_KEY);
    if (!raw && !prefs) return defaultSave();
    // (the preferences shared by every city over this one's own; before they were shared, each
    // city kept its own, and this city's stand until they're next changed)
    const save = { ...defaultSave(), ...JSON.parse(raw || '{}'), ...JSON.parse(prefs || '{}') };
    save.colors = cleanColors(save.colors);
    // (shifts were all two minutes before: that best carries over)
    if (save.bestCash !== undefined) save.shifts = { ...save.shifts, 2: { cash: save.bestCash, drops: save.bestDrops } };
    delete save.bestCash;
    delete save.bestDrops;
    save.shifts = cleanBests(defaultSave().shifts, save.shifts);
    save.trials = cleanBests(defaultSave().trials, save.trials);
    save.races = cleanBests(defaultSave().races, save.races);
    if (!STYLE_IDS.includes(save.style)) save.style = DEFAULT_STYLE;
    if (save.view !== 'car') save.view = 'chase';
    if (save.arrow !== 'flat') save.arrow = '3d';
    if (save.start !== 'random') save.start = 'fixed';
    save.bulletTime = save.bulletTime !== false;
    if (!['auto', 'high', 'low'].includes(save.graphics)) save.graphics = 'auto';
    save.autoLow = save.autoLow === true && Date.now() - save.autoLowAt < 7 * 24 * 3600e3;
    save.intros = { ...defaultSave().intros, ...(typeof save.intros === 'object' ? save.intros : {}) };
    const sens = Number(save.steerSensitivity ?? save.touchSensitivity); // (it was touch-only, and called that, before)
    delete save.touchSensitivity;
    save.steerSensitivity = Number.isFinite(sens) ? Math.min(SENS_MAX, Math.max(SENS_MIN, sens)) : DEFAULT_SENSITIVITY;
    return save;
  } catch {
    return defaultSave();
  }
}

// Just the graphics preference, read before anything's built (the renderer's set up from it)
export function loadGraphics() {
  const s = loadSave();
  return { mode: s.graphics, low: s.graphics === 'low' || (s.graphics === 'auto' && s.autoLow) };
}

// The run in progress, kept apart from the scores and settings: saved every few seconds (and
// whenever the page goes out of sight), so a run survives a reload or the tablet dropping the app
// in the background. Older than a few hours, it's let go.
const RUN_KEY = `${CITY.save}.run.v1`;
const RUN_MAX_AGE = 6 * 3600 * 1000;
export function loadRun() {
  try {
    const d = JSON.parse(localStorage.getItem(RUN_KEY));
    if (!d || !d.mode || !d.run || !d.car || Date.now() - d.t > RUN_MAX_AGE) return null;
    return d;
  } catch {
    return null;
  }
}
export function writeRun(d) {
  try {
    localStorage.setItem(RUN_KEY, JSON.stringify(d));
  } catch {
    // storage unavailable: no resuming
  }
}
export function clearRun() {
  try {
    localStorage.removeItem(RUN_KEY);
  } catch {
    // ignore
  }
}

// Time Trial's ghosts: each circuit's best lap as it was driven (see trial.js), kept apart from the
// scores, being a lot bigger. checkpoints: how many the circuit has (a lap of one that's changed
// since is no use)
const GHOST_KEY = `${CITY.save}.ghost.v1.`;
export function loadGhost(id, checkpoints) {
  try {
    const g = JSON.parse(localStorage.getItem(GHOST_KEY + id));
    const nums = (a) => Array.isArray(a) && a.every(Number.isFinite);
    if (!g || !(g.time > 0) || !STYLE_IDS.includes(g.style) || !nums(g.splits) || g.splits.length !== checkpoints || !nums(g.pts) || g.pts.length < 8 || g.pts.length % 4) return null;
    return g;
  } catch {
    return null;
  }
}
export function writeGhost(id, ghost) {
  try {
    localStorage.setItem(GHOST_KEY + id, JSON.stringify(ghost));
  } catch {
    // storage unavailable or full: the ghost lasts for this run only
  }
}

export function writeSave(save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
    localStorage.setItem(PREFS_KEY, JSON.stringify(Object.fromEntries(PREFS.map((k) => [k, save[k]]))));
  } catch {
    // storage unavailable; scores last for this session only
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(KEY);
    for (const k of Object.keys(localStorage)) if (k.startsWith(GHOST_KEY)) localStorage.removeItem(k);
  } catch {
    // ignore
  }
}

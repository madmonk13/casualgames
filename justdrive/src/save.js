// Each mode's bests, and the car's style and colours, stored in localStorage. Every access is guarded so the
// game still runs (without saving) in private windows or when storage is blocked.

const KEY = 'justdrive.save.v1';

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
    bestCash: 0, // Delivery: most earned in one shift
    bestDrops: 0, // Delivery: most deliveries in one shift
    bestScore: 0, // Getaway: best score
    longest: 0, // Getaway: longest time free, in seconds
    bestAir: 0, // Joyride: longest jump, in seconds
    bestStunts: 0, // Joyride: most stunt points in one ride
    bestRelay: 0, // Relay: most checkpoints in one relay
    longestRelay: 0, // Relay: longest relay, in seconds
    plays: 0,
    intros: { delivery: true, getaway: true, joyride: true, relay: true }, // show each mode's intro tips when it starts
    style: DEFAULT_STYLE, // preference: the car's body style
    colors: { ...DEFAULT_COLORS }, // preferences: body, stripe and rim colours
    steerSensitivity: DEFAULT_SENSITIVITY, // preference: how sharply the steering answers a slide or a key
    start: 'fixed', // preference: where a run starts, 'fixed' (the same street corner) or 'random' (anywhere in town or Maple Grove)
    view: 'chase', // preference: the camera while driving, 'chase' (behind the car) or 'car' (the driver's seat)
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

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultSave();
    const save = { ...defaultSave(), ...JSON.parse(raw) };
    save.colors = cleanColors(save.colors);
    if (!STYLE_IDS.includes(save.style)) save.style = DEFAULT_STYLE;
    if (save.view !== 'car') save.view = 'chase';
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
const RUN_KEY = 'justdrive.run.v1';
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

export function writeSave(save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // storage unavailable; scores last for this session only
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

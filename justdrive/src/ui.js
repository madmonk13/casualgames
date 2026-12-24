// DOM overlays: menu (with the five modes), the pickers some modes have, settings, each mode's intro tips, the HUD (whose stats change with the
// mode: the shift and the current order in Delivery, the wanted level and the Busted and Lose 'em
// meters in Getaway), the minimap, the start hint and results.

import { gap, lapTime } from './trial.js';
import { ordinal, FIELD } from './race.js';
import { DEFAULT_COLORS, DEFAULT_STYLE, STYLE_IDS, DEFAULT_SENSITIVITY, SENS_MIN, SENS_MAX } from './save.js';
import { STYLES } from './car.js';
import { MAP, CITY } from './mapdata.js';
import { EDGES } from './roads.js';
import { DRIVABLE } from './bridgedata.js';
import { MAX_HEALTH } from './driving.js';

const $ = (id) => document.getElementById(id);
export const MPH = 2.23694; // m/s -> mph
export const money = (n) => `$${n.toFixed(2)}`;
const fmt = (n) => Math.floor(n).toLocaleString();
export const clock = (s) => {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
const metres = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);
export const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
const END_LABEL = { delivery: 'End shift', getaway: 'Give up', joyride: 'End joyride', relay: 'End relay', trial: 'End run', race: 'Retire' };

// Modes with something to choose before they start (a picker sign, between the menu and the run):
// each choice's value (what main.js starts it with), its name and what's written under it
const PICKERS = {
  delivery: {
    title: 'How long a shift?',
    choices: (ui) => [[2, 'Short', '2 minutes'], [5, 'Half day', '5 minutes'], [10, 'Full day', '10 minutes']].map(([value, name, about]) => {
      const b = ui.save.shifts[value];
      return { value, name, about: `${about} · ${b.cash > 0 ? `best ${money(b.cash)}` : 'no best yet'}` };
    }),
    note: 'Every delivery adds a little more time.',
  },
  trial: {
    title: 'Which circuit?',
    choices: (ui) => Object.values(ui.trial.circuits).map((c) => {
      const b = ui.save.trials[c.id];
      return { value: c.id, name: c.name, icon: ui.trial.outline(c.id), about: `${(c.length / 1000).toFixed(1)} km · ${c.laps} laps · ${b.lap > 0 ? `best lap ${lapTime(b.lap)}` : 'no lap yet'}` };
    }),
    note: 'Empty streets. Your best lap comes back as a ghost.',
  },
  race: {
    title: 'Which circuit?',
    choices: (ui) => Object.values(ui.trial.circuits).map((c) => {
      const b = ui.save.races[c.id];
      return { value: c.id, name: c.name, icon: ui.trial.outline(c.id), about: `${(c.length / 1000).toFixed(1)} km · ${c.laps} laps · ${b.place > 0 ? `best ${ordinal(b.place)}` : 'not raced yet'}` };
    }),
    note: `You start at the back of ${FIELD}. Empty streets, apart from them.`,
  },
};

// ---------- mode intros ----------
// A few tips when a mode starts, each pointing at the part of the screen it's about (el: CSS
// selectors to spotlight; none for a card in the middle). b() is the tip's HTML.
const touch = () => matchMedia('(pointer: coarse)').matches;
const DRIVE = {
  t: 'Driving', el: [],
  b: () => (touch()
    ? '<p><b>Left thumb</b> anywhere on the left half: push up to go, pull down to brake. Keep pulling once you\'ve stopped to reverse.</p><p><b>Right thumb</b> anywhere on the right half: slide left or right to steer.</p>'
    : '<p><b>↑ / ↓</b> (or W / S) to go and brake; keep holding ↓ once you\'ve stopped to reverse. <b>Space</b> is the brake alone.</p><p><b>← / →</b> (or A / D) to steer.</p>')
    + '<p>Brake hard into a turn and the back end slides round. Over a crest at speed, you\'ll fly.</p>',
};
const damage = (end) => ({
  t: 'Damage', el: ['#meter-health'],
  b: () => `<p>Every crash costs the car health: more the faster you hit and the harder the thing. Below half it smokes. At zero it's totaled ${end}.</p>`,
});
const PAUSE = {
  t: 'Pause &amp; sound', el: ['#btn-pause', '#btn-mute'],
  b: () => '<p>Pause any time (that\'s where you end the run too), and turn the sound on or off. These intros can be switched back on in <b>Settings</b>.</p>',
};
const TOURS = {
  delivery: [
    DRIVE,
    { t: 'Pick up an order', el: ['#order'], b: () => '<p>Three orders glow <b class="or">orange</b> outside restaurants, each showing what it pays. Pull into one and <b>stop</b> to pick it up.</p>' },
    { t: 'Deliver it', el: ['#map'], b: () => '<p>The customer\'s door glows <b class="gr">green</b>. Follow the arrow over your car, or the map, and stop in the circle before the order timer runs out.</p><p>Quick and careful earns a bigger tip. Late orders pay half.</p>' },
    { t: 'The shift', el: ['.hud-row'], b: () => '<p>You start with the shift you picked on the clock, and every delivery buys more: more the quicker you were. When it runs out, the shift is over.</p>' },
    damage('and the shift is over'),
    PAUSE,
  ],
  getaway: [
    DRIVE,
    { t: 'Wanted', el: ['.hud-row'], b: () => '<p>The police are coming. The longer they chase you, and every cop you ram, the more <b>stars</b>: more cops, and faster ones. You score more every second at each star, but only while you keep moving.</p>' },
    { t: 'Busted', el: ['#meter-bust'], b: () => '<p>Stop or crawl with a cop right on you and this fills. Fill it and you\'re caught. Keep moving and it drains.</p>' },
    { t: 'Lose \'em', el: ['#meter-evade'], b: () => '<p>Once they\'ve spotted you, get out of every cop\'s sight (round a corner, behind a block) and this fills. Fill it to drop a star, for a big bonus.</p>' },
    { t: 'The map', el: ['#map'], b: () => '<p>Cops flash red and blue on the map. Listen too: the siren gets louder and sharper as they close in.</p>' },
    { t: 'Roadblocks', el: [], b: () => '<p>From three stars, the police park across the street ahead of you. There\'s one tight gap to thread; or smash through (it hurts), or find a way round. Getting past one scores a bonus.</p>' },
    damage('and you\'re done'),
    PAUSE,
  ],
  joyride: [
    DRIVE,
    { t: 'Joyride', el: ['.hud-row'], b: () => '<p>No clock, no orders, no police. Explore the city: there\'s a clock tower, a stadium and a TV mast on the highest hill.</p>' },
    { t: 'Stunts', el: ['.hud-row'], b: () => '<p>Score points for <b>air</b> (where the streets tip over the hills) and <b>drifts</b> (brake hard into a turn). Your best is saved.</p>' },
    damage('(here it just gets patched up)'),
    PAUSE,
  ],
  relay: [
    DRIVE,
    { t: 'Checkpoints', el: ['#relay'], b: () => '<p>Drive through the glowing <b class="bl">blue</b> checkpoint before its clock runs out, and the next one lights up. No need to stop. Run out of time and the relay\'s over.</p>' },
    { t: 'Finding it', el: ['#map'], b: () => '<p>Follow the arrow over your car, or the blue dot on the map. Each checkpoint gets a little less time than the last.</p>' },
    { t: 'Which street', el: ['#relay'], b: () => '<p>Each checkpoint is named for the street it\'s on. Mind the one-way streets: the traffic does.</p>' },
    damage('and the relay\'s over'),
    PAUSE,
  ],
  trial: [
    DRIVE,
    { t: 'The circuit', el: ['#map'], b: () => '<p>Follow the <b>purple</b> line on the map and the arrow over your car. The streets are empty, so go as fast as you dare.</p>' },
    { t: 'Checkpoints', el: ['#trial'], b: () => '<p>Drive through every glowing checkpoint in turn. Miss one and you\'ll have to go back for it. At each one you\'ll see how far ahead (−) or behind (+) your best lap you are.</p>' },
    { t: 'The ghost', el: [], b: () => '<p>Once you\'ve finished a lap, the best one drives round with you as a see-through car. You can\'t hit it. Beat it and it becomes your new lap.</p>' },
    damage('and the run\'s over'),
    PAUSE,
  ],
  race: [
    DRIVE,
    { t: 'The race', el: ['#hud .hud-row'], b: () => `<p>Five rivals, and you start at the back. Your place is up top. First over the line after the last lap wins.</p>` },
    { t: 'The circuit', el: ['#map', '#trial'], b: () => '<p>Follow the <b>purple</b> line on the map and the arrow. Drive through every checkpoint in turn: miss one and you\'ll have to go back for it.</p>' },
    { t: 'Rubbing', el: [], b: () => '<p>You can bump and shove the others. It costs your car a little health, so don\'t make a habit of it.</p>' },
    damage('and you\'re out of the race'),
    PAUSE,
  ],
};

const PALETTE = [
  '#e84a3a', '#ff9a2e', '#f5c518', '#2fb36b', '#1fb5b5',
  '#2f7fd4', '#8a5cd0', '#f06292', '#f7f7f2', '#23262e',
];

export class UI {
  constructor(handlers) {
    this.h = handlers; // { play(mode), endRun, pause, reset, style(id), colors(colors), sensitivity(k), intros(), view(v), start(where), bulletTime() }
    this.prefsOpen = false; // the preferences panel is up; main.js frames the car close-up
    this.tour = { open: false, steps: [], i: 0, mode: null, done: null };
    this.buildTour();
    this.lastBig = null;
    this.lastStars = 0;
    this.buildPrefs();
    this.map = $('map');
    this.mapCtx = this.map.getContext('2d');
    for (const mode of ['delivery', 'getaway', 'joyride', 'relay', 'trial', 'race']) $(`btn-${mode}`).onclick = () => this.choose(mode);
    this.picking = null; // the mode whose picker is up
    $('btn-picker-back').onclick = () => this.showMenu(this.save);
    $('btn-again').onclick = () => this.h.play(this.mode);
    $('btn-menu').onclick = () => this.showMenu(this.save);
    $('btn-pause').onclick = () => this.h.pause(true);
    $('btn-resume').onclick = () => this.h.pause(false);
    $('btn-pause-end').onclick = () => {
      this.h.pause(false);
      this.h.endRun();
    };
    $('btn-reset').onclick = () => {
      if (confirm('Reset your best scores?')) this.h.reset();
    };
  }

  show(screen) {
    for (const id of ['menu', 'results', 'prefs', 'pause', 'picker']) $(id).classList.toggle('hidden', id !== screen);
    if (screen !== 'picker') this.picking = null;
    this.prefsOpen = screen === 'prefs';
  }

  // a mode's been picked on the menu: start it, or ask what it needs to know first
  choose(mode) {
    const P = PICKERS[mode];
    if (!P) return this.h.play(mode);
    this.picks = P.choices(this);
    $('picker-title').textContent = P.title;
    $('picker-note').textContent = P.note;
    $('picker-choices').replaceChildren(...this.picks.map((c, n) => {
      const b = document.createElement('button');
      b.className = 'exit';
      b.innerHTML = `${c.icon ?? ''}<span class="exit-name">${c.name}<small>${c.about}</small></span><span class="go" aria-hidden="true">›</span>`;
      b.onclick = () => this.pickNth(n);
      return b;
    }));
    this.show('picker');
    this.picking = mode;
  }

  pickNth(n) {
    if (this.picking && this.picks[n]) this.h.play(this.picking, this.picks[n].value);
  }

  // ---------- preferences: body style; body, stripe and rim colours; steering ----------
  buildPrefs() {
    const styles = document.querySelector('#pref-style .styles');
    for (const id of STYLE_IDS) {
      const b = document.createElement('button');
      b.className = 'style-chip';
      b.dataset.style = id;
      b.textContent = STYLES[id].name;
      b.onclick = () => this.setStyle(id);
      styles.append(b);
    }
    // one row of swatches, for whichever part (paint, stripes, rims) is picked in the tabs above it
    this.colorPart = 'body';
    for (const t of document.querySelectorAll('.color-tabs .side-chip')) {
      t.onclick = () => {
        this.colorPart = t.dataset.part;
        this.refreshPrefs();
      };
    }
    const box = document.querySelector('#pref-colors .swatches');
    for (const color of PALETTE) {
      const b = document.createElement('button');
      b.className = 'swatch';
      b.style.background = color;
      b.dataset.color = color;
      b.setAttribute('aria-label', `colour ${color}`);
      b.onclick = () => this.setColor(this.colorPart, color);
      box.append(b);
    }
    // any other colour, via the browser's own picker
    const custom = document.createElement('label');
    custom.className = 'swatch custom';
    custom.title = 'Pick any colour';
    const input = document.createElement('input');
    input.type = 'color';
    input.setAttribute('aria-label', 'custom colour');
    input.oninput = () => this.setColor(this.colorPart, input.value);
    custom.append(input);
    box.append(custom);
    $('btn-prefs').onclick = () => this.showPrefs();
    $('btn-intros').onclick = () => {
      // one switch for all of them: on brings every mode's intro back
      const on = !Object.values(this.save.intros).some(Boolean);
      for (const k of Object.keys(this.save.intros)) this.save.intros[k] = on;
      this.h.intros();
      this.refreshPrefs();
    };
    for (const b of document.querySelectorAll('#view-chips .side-chip')) {
      b.onclick = () => {
        this.save.view = b.dataset.view;
        this.h.view(b.dataset.view);
        this.refreshPrefs();
      };
    }
    for (const b of document.querySelectorAll('#arrow-chips .side-chip')) {
      b.onclick = () => {
        this.save.arrow = b.dataset.arrow;
        this.h.arrow();
        this.refreshPrefs();
      };
    }
    for (const b of document.querySelectorAll('#bt-chips .side-chip')) {
      b.onclick = () => {
        this.save.bulletTime = b.dataset.bt === 'on';
        this.h.bulletTime();
        this.refreshPrefs();
      };
    }
    for (const b of document.querySelectorAll('#start-chips .side-chip')) {
      b.onclick = () => {
        this.save.start = b.dataset.start;
        this.h.start(b.dataset.start);
        this.refreshPrefs();
      };
    }
    for (const b of document.querySelectorAll('#gfx-chips .side-chip')) {
      b.onclick = () => {
        if (b.dataset.gfx === this.save.graphics) return;
        this.h.graphics(b.dataset.gfx);
      };
    }
    $('btn-prefs-done').onclick = () => this.showMenu(this.save);
    $('btn-prefs-reset').onclick = () => {
      this.save.style = DEFAULT_STYLE;
      this.h.style(DEFAULT_STYLE);
      this.save.colors = { ...DEFAULT_COLORS };
      this.h.colors(this.save.colors);
      this.save.steerSensitivity = DEFAULT_SENSITIVITY;
      this.h.sensitivity(DEFAULT_SENSITIVITY);
      for (const k of Object.keys(this.save.intros)) this.save.intros[k] = true;
      this.h.intros();
      this.save.view = 'chase';
      this.h.view('chase');
      this.save.arrow = '3d';
      this.h.arrow();
      this.save.start = 'fixed';
      this.h.start('fixed');
      this.save.bulletTime = true;
      this.h.bulletTime();
      this.refreshPrefs();
    };
    const sens = $('sens');
    sens.min = SENS_MIN;
    sens.max = SENS_MAX;
    sens.step = 0.05;
    sens.oninput = () => {
      this.save.steerSensitivity = Number(sens.value);
      this.h.sensitivity(this.save.steerSensitivity);
      this.showSensitivity();
    };
  }

  showPrefs() {
    this.refreshPrefs();
    this.show('prefs');
  }

  setStyle(id) {
    this.save.style = id;
    this.h.style(id);
    this.refreshPrefs();
  }

  setColor(key, color) {
    this.save.colors = { ...this.save.colors, [key]: color };
    this.h.colors(this.save.colors);
    this.refreshPrefs();
  }

  showSensitivity() {
    $('sens').value = this.save.steerSensitivity;
    $('sens-value').textContent = `${Math.round(this.save.steerSensitivity * 100)}%`;
  }

  // mark the swatch matching each current colour; a colour outside the palette lights up the custom one
  refreshPrefs() {
    this.showSensitivity();
    for (const b of document.querySelectorAll('#view-chips .side-chip')) b.classList.toggle('selected', b.dataset.view === this.save.view);
    for (const b of document.querySelectorAll('#arrow-chips .side-chip')) b.classList.toggle('selected', b.dataset.arrow === this.save.arrow);
    for (const b of document.querySelectorAll('#start-chips .side-chip')) b.classList.toggle('selected', b.dataset.start === this.save.start);
    for (const b of document.querySelectorAll('#bt-chips .side-chip')) b.classList.toggle('selected', (b.dataset.bt === 'on') === this.save.bulletTime);
    for (const b of document.querySelectorAll('#gfx-chips .side-chip')) b.classList.toggle('selected', b.dataset.gfx === this.save.graphics);
    const intros = Object.values(this.save.intros).filter(Boolean).length;
    $('btn-intros').textContent = intros === Object.keys(this.save.intros).length ? 'On' : intros === 0 ? 'Off' : 'On for some modes';
    $('btn-intros').classList.toggle('selected', intros > 0);
    for (const b of document.querySelectorAll('.style-chip')) b.classList.toggle('selected', b.dataset.style === this.save.style);
    for (const t of document.querySelectorAll('.color-tabs .side-chip')) t.classList.toggle('selected', t.dataset.part === this.colorPart);
    const row = $('pref-colors'), current = this.save.colors[this.colorPart];
    let matched = false;
    for (const s of row.querySelectorAll('.swatch:not(.custom)')) {
      const on = s.dataset.color === current;
      s.classList.toggle('selected', on);
      matched ||= on;
    }
    row.querySelector('.swatch.custom').classList.toggle('selected', !matched);
    row.querySelector('input').value = current;
  }

  showMenu(save) {
    this.save = save;
    const shift = Object.entries(save.shifts).reduce((a, b) => (b[1].cash > a[1].cash ? b : a)); // (the best-paid of any length)
    $('best-delivery').textContent = shift[1].cash > 0 ? `Best shift ${money(shift[1].cash)} in ${shift[0]} min` : 'Race takeout across town';
    const laps = Object.values(save.trials).map((b) => b.lap);
    $('best-trial').textContent = laps.some((l) => l > 0) ? `Best laps ${laps.map((l) => (l > 0 ? lapTime(l) : '–')).join(' · ')}` : 'Laps against your own ghost';
    const places = Object.values(save.races).map((b) => b.place);
    $('best-race').textContent = places.some((p) => p > 0) ? `Best ${places.map((p) => (p > 0 ? ordinal(p) : '–')).join(' · ')}` : 'Five rivals, one circuit';
    $('best-getaway').textContent = save.bestScore > 0 ? `Best ${fmt(save.bestScore)} · longest ${clock(save.longest)}` : 'Shake off the police';
    $('best-joyride').textContent = save.bestStunts > 0 ? `Best stunts ${fmt(save.bestStunts)} · air ${save.bestAir.toFixed(1)}s` : 'Jumps and drifts';
    $('best-relay').textContent = save.bestRelay > 0 ? `Best ${save.bestRelay} checkpoint${save.bestRelay === 1 ? '' : 's'} · longest ${clock(save.longestRelay)}` : 'Checkpoint after checkpoint';
    $('btn-continue').classList.add('hidden');
    this.show('menu');
    this.setMode('menu');
  }

  // offer to carry on an interrupted run (label: what it was), or not (null)
  offerResume(label) {
    const b = $('btn-continue');
    b.classList.toggle('hidden', !label);
    if (!label) return;
    b.textContent = label;
    b.onclick = () => {
      b.classList.add('hidden');
      this.h.resume();
    };
  }

  // which in-world UI is visible for a game state, and for which mode
  setMode(state, mode = this.mode) {
    this.mode = mode;
    const playing = state === 'intro' || state === 'ready' || state === 'run' || state === 'ending';
    $('hud').classList.toggle('hidden', !playing);
    $('map').classList.toggle('hidden', !playing);
    $('btn-pause').classList.toggle('hidden', state !== 'run' && state !== 'intro');
    $('hint').classList.toggle('hidden', state !== 'ready');
    $('order').classList.toggle('hidden', mode !== 'delivery');
    $('chase').classList.toggle('hidden', mode !== 'getaway');
    $('relay').classList.toggle('hidden', mode !== 'relay');
    $('trial').classList.toggle('hidden', mode !== 'trial' && mode !== 'race');
    $('btn-pause-end').textContent = END_LABEL[mode] || 'End';
    if (!playing) $('zone-hint').classList.add('hidden');
    if (state !== 'menu') this.show(null);
  }

  // ---------- mode intros ----------
  buildTour() {
    $('tour-next').onclick = () => this.tourStep(1);
    $('tour-back').onclick = () => this.tourStep(-1);
    $('tour-skip').onclick = () => this.closeTour();
    window.addEventListener('keydown', (e) => {
      if (!this.tour.open) return;
      e.stopImmediatePropagation();
      if (e.key === 'Escape') this.closeTour();
      else if (e.key === 'ArrowRight' || e.key === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) this.tourStep(1);
      } else if (e.key === 'ArrowLeft') this.tourStep(-1);
    }, { capture: true });
    window.addEventListener('resize', () => this.drawTour());
  }

  // Show a mode's intro if it's still switched on; done() runs when it's closed (or straight away)
  maybeTour(mode, done) {
    if (!this.save.intros[mode]) return done();
    Object.assign(this.tour, { open: true, steps: TOURS[mode], i: 0, mode, done });
    $('tour-never').checked = false;
    $('tour').classList.add('open');
    // let the HUD lay itself out before measuring what to point at
    requestAnimationFrame(() => this.drawTour());
  }

  closeTour() {
    if (!this.tour.open) return;
    this.tour.open = false;
    $('tour').classList.remove('open');
    if ($('tour-never').checked) {
      this.save.intros[this.tour.mode] = false;
      this.h.intros();
    }
    this.tour.done?.();
  }

  tourStep(d) {
    const n = this.tour.i + d;
    if (n < 0) return;
    if (n >= this.tour.steps.length) return this.closeTour();
    this.tour.i = n;
    this.drawTour();
  }

  // Punch a hole in the dimmer over each thing the tip is about, ring it, and put the card
  // beside it (below, else above, else to the side), or in the middle when it's about nothing
  drawTour() {
    const T = this.tour;
    if (!T.open) return;
    const S = T.steps[T.i], W = innerWidth, H = innerHeight, pad = 6, card = $('tour-card');
    $('tour-n').textContent = `Tip ${T.i + 1} of ${T.steps.length}`;
    $('tour-title').innerHTML = S.t;
    $('tour-body').innerHTML = S.b();
    $('tour-dots').innerHTML = T.steps.map((x, k) => `<i class="${k === T.i ? 'on' : ''}"></i>`).join('');
    $('tour-back').style.visibility = T.i ? 'visible' : 'hidden';
    $('tour-skip').style.display = T.i < T.steps.length - 1 ? '' : 'none';
    $('tour-next').textContent = T.i < T.steps.length - 1 ? 'Next' : "Let's go";
    const rs = S.el.map((q) => document.querySelector(q)).filter((e) => e && e.getClientRects().length)
      .map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ l: r.left - pad, t: r.top - pad, r: r.right + pad, b: r.bottom + pad }));
    const NS = 'http://www.w3.org/2000/svg', holes = $('tour-holes'), rings = $('tour-rings');
    holes.innerHTML = '';
    rings.innerHTML = '';
    for (const r of rs) {
      const h = document.createElementNS(NS, 'rect');
      for (const [k, v] of [['x', r.l], ['y', r.t], ['width', r.r - r.l], ['height', r.b - r.t], ['rx', 14], ['fill', '#000']]) h.setAttribute(k, v);
      holes.append(h);
      const d = document.createElement('div');
      d.className = 'tour-ring';
      Object.assign(d.style, { left: `${r.l}px`, top: `${r.t}px`, width: `${r.r - r.l}px`, height: `${r.b - r.t}px` });
      rings.append(d);
    }
    let cw = Math.min(W - 24, 340);
    card.style.width = `${cw}px`;
    let ch = card.offsetHeight, x, y;
    if (!rs.length) {
      x = (W - cw) / 2;
      y = (H - ch) / 2;
    } else {
      const U = { l: Math.min(...rs.map((r) => r.l)), t: Math.min(...rs.map((r) => r.t)), r: Math.max(...rs.map((r) => r.r)), b: Math.max(...rs.map((r) => r.b)) };
      const cx = (U.l + U.r) / 2, cy = (U.t + U.b) / 2;
      if (rs.length > 1 && U.r - U.l > W * 0.6 && U.b - U.t > H * 0.3) {
        x = (W - cw) / 2;
        y = (H - ch) / 2;
      } else if (H - U.b - 12 >= ch + 8) {
        x = cx - cw / 2;
        y = U.b + 12;
      } else if (U.t - 12 >= ch + 8) {
        x = cx - cw / 2;
        y = U.t - 12 - ch;
      } else {
        const room = Math.max(W - U.r, U.l) - 24;
        cw = Math.min(340, room);
        card.style.width = `${cw}px`;
        ch = card.offsetHeight;
        x = W - U.r > U.l ? U.r + 12 : U.l - 12 - cw;
        y = cy - ch / 2;
      }
    }
    card.style.left = `${Math.max(12, Math.min(W - cw - 12, x))}px`;
    card.style.top = `${Math.max(12, Math.min(H - ch - 12, y))}px`;
  }

  stat(n, label, value) {
    $(`label-${n}`).textContent = label;
    $(`stat-${n}`).textContent = value;
  }

  // the middle stat pops when it goes up (cash, score)
  big(label, value) {
    this.stat(2, label, value);
    if (this.lastBig !== null && value !== this.lastBig) {
      const el = $('stat-2');
      el.classList.remove('pop');
      void el.offsetWidth;
      el.classList.add('pop');
    }
    this.lastBig = value;
  }

  // run: the current run (see main.js); car: the player's Car; deliveries: the Deliveries
  updateHud(run, car, deliveries) {
    const health = car.health / MAX_HEALTH;
    const hm = $('meter-health');
    hm.querySelector('.fill').style.transform = `scaleX(${health})`;
    hm.classList.toggle('warn', health <= 0.5 && health > 0.25);
    hm.classList.toggle('low', health <= 0.25);
    const mph = `${Math.round(car.speed * MPH)} mph`;
    if (run.mode === 'delivery') this.deliveryHud(run, car, deliveries, mph);
    else if (run.mode === 'getaway') this.getawayHud(run, mph);
    else if (run.mode === 'relay') this.relayHud(run, car, mph);
    else if (run.mode === 'trial') this.trialHud(run, car, mph);
    else if (run.mode === 'race') this.raceHud(run, car, mph);
    else {
      this.stat(1, 'Time', clock(run.time));
      this.big('Stunts', fmt(run.stunts));
      this.stat(3, 'Speed', mph);
    }
  }

  deliveryHud(run, car, deliveries, mph) {
    this.stat(1, 'Shift', clock(run.time));
    $('stat-1').parentElement.classList.toggle('low', run.time < 15);
    this.big('Cash', money(run.cash));
    this.stat(3, 'Speed', mph);
    const o = deliveries.order;
    const line = $('order-text').parentElement;
    line.classList.toggle('pickup', !o);
    line.classList.toggle('dropoff', !!o);
    $('order-text').textContent = o ? `🥡 ${o.from.name} → customer` : '🍔 Pick up an order';
    $('order-dist').textContent = metres(deliveries.distance(car));
    $('order-meters').classList.toggle('hidden', !o);
    if (o) {
      const frac = Math.max(0, o.left / o.limit);
      const tm = $('meter-time');
      tm.querySelector('.fill').style.transform = `scaleX(${frac})`;
      tm.classList.toggle('warn', frac <= 0.5 && frac > 0.2);
      tm.classList.toggle('low', frac <= 0.2);
      $('order-left').textContent = o.late ? 'late' : `${Math.ceil(o.left)}s`;
      $('meter-food').querySelector('.fill').style.transform = `scaleX(${o.condition / 100})`;
    }
    $('zone-hint').classList.toggle('hidden', !deliveries.inZoneMoving(car));
  }

  relayHud(run, car, mph) {
    const r = this.relay, cp = r.cp;
    this.stat(1, 'Time', clock(run.time));
    this.big('Checkpoints', fmt(run.checkpoints));
    this.stat(3, 'Speed', mph);
    if (!cp) return;
    $('relay-text').textContent = r.describe();
    $('relay-dist').textContent = metres(r.distance(car));
    const frac = Math.max(0, cp.left / cp.limit);
    const tm = $('meter-relay');
    tm.querySelector('.fill').style.transform = `scaleX(${frac})`;
    tm.classList.toggle('warn', frac <= 0.5 && frac > 0.25);
    tm.classList.toggle('low', frac <= 0.25);
    $('relay-left').textContent = `${Math.ceil(cp.left)}s`;
  }

  trialHud(run, car, mph) {
    const t = this.trial, c = t.circuit;
    if (!c) return;
    this.stat(1, 'Lap time', lapTime(t.t));
    this.big('Lap', `${t.lap}/${c.laps}`);
    this.stat(3, 'Speed', mph);
    $('trial-text').textContent = t.ghost ? `👻 Best lap ${lapTime(t.ghost.time)}` : `🏁 Checkpoint ${t.at + 1} of ${c.cps.length}`;
    const d = $('trial-gap');
    d.textContent = t.ghost && t.delta != null ? gap(t.delta) : metres(t.distance(car));
    d.classList.toggle('up', !!t.ghost && t.delta != null && t.delta <= 0);
    d.classList.toggle('down', !!t.ghost && t.delta > 0);
  }

  raceHud(run, car, mph) {
    const t = this.trial, c = t.circuit;
    if (!c) return;
    this.stat(1, 'Time', lapTime(run.time));
    this.big('Place', `${ordinal(run.place)}/${FIELD}`);
    this.stat(3, 'Speed', mph);
    $('trial-text').textContent = `🏁 Lap ${t.lap}/${c.laps} · ${t.at + 1} of ${c.cps.length}`;
    const d = $('trial-gap');
    d.textContent = metres(t.distance(car));
    d.classList.remove('up', 'down');
  }

  getawayHud(run, mph) {
    this.stat(1, 'Time', clock(run.time));
    $('stat-1').parentElement.classList.remove('low');
    const st = $('stat-2');
    $('label-2').textContent = 'Wanted';
    st.textContent = stars(run.level);
    st.classList.add('stars');
    if (run.level !== this.lastStars) {
      st.classList.remove('flash');
      void st.offsetWidth;
      st.classList.add('flash');
      this.lastStars = run.level;
    }
    this.stat(3, 'Score', fmt(run.score));
    $('stat-3').parentElement.classList.toggle('idle', run.chasers > 0 && !run.scoring);
    $('chase-speed').textContent = mph;
    $('meter-bust').querySelector('.fill').style.transform = `scaleX(${run.bust})`;
    $('meter-bust').classList.toggle('hot', run.bust > 0.5);
    $('meter-evade').querySelector('.fill').style.transform = `scaleX(${run.evade})`;
    const line = $('status');
    line.classList.toggle('chased', run.seen);
    line.classList.toggle('hidden-from', !run.seen && run.spotted);
    $('status-text').textContent = run.chasers > 0 && !run.scoring ? '🛑 Keep moving for points'
      : run.chasers === 0 || !run.spotted ? 'Here they come…'
      : run.seen ? `🚨 ${run.chasers} cop${run.chasers > 1 ? 's' : ''} on you`
      : '🫥 Out of sight. Keep it up!';
  }

  resetHud() {
    this.lastBig = null;
    this.lastStars = 0;
    $('stat-2').classList.remove('stars', 'flash', 'pop');
    $('stat-1').parentElement.classList.remove('low');
    $('stat-3').parentElement.classList.remove('idle');
  }

  // the car took a hit: shake the damage meter
  damage() {
    const el = $('meter-health');
    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
  }

  // the food took a knock: shake its meter
  bump() {
    const el = $('meter-food');
    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
  }

  // ---------- minimap: north-up, centred on the car ----------
  // deliveries and police are optional: whichever the mode has
  drawMap(car, traffic, deliveries, police) {
    const ctx = this.mapCtx, W = this.map.width, R = 150; // metres from centre to edge
    const k = W / 2 / R;
    const tx = (x) => W / 2 - (x - car.pos.x) * k; // +x is to the west on screen (north is +z)
    const tz = (z) => W / 2 - (z - car.pos.z) * k;
    ctx.fillStyle = CITY.mapWater || '#5d7f86'; // (the water)
    ctx.fillRect(0, 0, W, W);
    // the town, drawn once to a canvas of its own at this scale, then just copied each frame
    if (!this.townMap || this.townMap.k !== k) this.townMap = renderTown(k);
    const T = this.townMap;
    ctx.drawImage(T.canvas, tx(T.x1), tz(T.z1));
    const city = this.city;
    this.trial?.drawMap(ctx, tx, tz, k);
    // the landmarks, as little icons
    if (city?.landmarks) {
      ctx.font = '22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const l of city.landmarks) {
        const icon = { stadium: '🏟️', fountain: '⛲', fort: '🏰' }[l.kind];
        if (icon) ctx.fillText(icon, tx(l.x), tz(l.z));
      }
    }
    ctx.fillStyle = '#e8ecf2';
    for (const v of traffic.vehicles) {
      if (!v.path || v.train) continue;
      ctx.fillRect(tx(v.x) - 2, tz(v.z) - 2, 4, 4);
    }
    // a dot, pinned to the edge when it's off the map
    const dot = (x, z, color, r) => {
      let px = tx(x), pz = tz(z);
      const dx = px - W / 2, dz = pz - W / 2, m = Math.max(Math.abs(dx), Math.abs(dz)), lim = W / 2 - r - 3;
      if (m > lim) {
        px = W / 2 + (dx / m) * lim;
        pz = W / 2 + (dz / m) * lim;
      }
      ctx.beginPath();
      ctx.arc(px, pz, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    };
    if (deliveries?.order) dot(deliveries.order.to.x, deliveries.order.to.z, '#2fd37a', 11);
    else if (deliveries) for (const o of deliveries.offers) dot(o.from.x, o.from.z, '#ff8a1e', 9);
    if (this.mode === 'relay' && this.relay?.cp) dot(this.relay.cp.x, this.relay.cp.z, '#3fa9ff', 11);
    if (this.mode === 'race') this.race?.drawMap(dot);
    if ((this.mode === 'trial' || this.mode === 'race') && this.trial?.circuit) dot(this.trial.cp.x, this.trial.cp.z, '#b98cff', 11);
    if (police) {
      // cops flash red and blue
      const flash = performance.now() % 500 < 250;
      for (const c of police.cops) if (c.active) dot(c.body.pos.x, c.body.pos.z, flash === c.phase > 0.5 ? '#ff2a2a' : '#2a6aff', 8);
    }
    // the car: an arrowhead pointing the way it faces
    ctx.save();
    ctx.translate(W / 2, W / 2);
    ctx.rotate(-car.facing); // facing 0 is north (+z), and +x is west on this map
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(10, 11);
    ctx.lineTo(0, 5);
    ctx.lineTo(-10, 11);
    ctx.closePath();
    ctx.fillStyle = police ? '#f5c518' : '#e8332a';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = police ? '#1d2230' : '#ffffff';
    ctx.stroke();
    ctx.restore();
  }

  // the Paused card covers the game; the pause button steps aside while it's up
  showPause(on) {
    this.show(on ? 'pause' : null);
    $('btn-pause').classList.toggle('hidden', on);
  }

  // the combo counter under the HUD: how many stunts in a row, and what they're worth (n < 2: hide it)
  combo(n, mult) {
    let el = $('combo');
    if (!el) {
      el = document.createElement('div');
      el.id = 'combo';
      document.body.appendChild(el);
    }
    clearTimeout(this.comboTimer);
    if (n < 2) {
      el.classList.remove('show', 'pop');
      return;
    }
    el.textContent = `COMBO ×${Number.isInteger(mult) ? mult : mult.toFixed(1)}  ·  ${n} in a row`;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('show', 'pop');
    this.comboTimer = setTimeout(() => el.classList.remove('show'), 3000);
  }

  // a pop-up sign: yellow, or a green guide sign for directions (kind 'guide')
  toast(text, kind = '') {
    const el = $('toast');
    el.textContent = text;
    el.classList.toggle('guide', kind === 'guide');
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  showResults(r, save) {
    this.save = save;
    const delivery = r.mode === 'delivery', relay = r.mode === 'relay', race = r.mode === 'race', trial = r.mode === 'trial' || race;
    $('res-delivery').classList.toggle('hidden', !delivery);
    $('res-relay').classList.toggle('hidden', !relay);
    $('res-trial').classList.toggle('hidden', !trial);
    $('res-getaway').classList.toggle('hidden', delivery || relay || trial);
    $('res-best-badge').classList.toggle('hidden', !r.newBest);
    if (delivery) {
      $('res-title').textContent = r.totaled ? 'Totaled!' : r.newBest ? 'Best shift yet!' : 'Shift over';
      $('res-big').textContent = money(r.cash);
      $('res-drops').textContent = String(r.drops);
      $('res-fares').textContent = money(r.fares);
      $('res-tips').textContent = money(r.tips);
      $('res-ontime').textContent = `${r.onTime} of ${r.drops}`;
      $('res-food').textContent = r.drops ? `${Math.round(r.food / r.drops)}%` : '–';
      $('res-bumps').textContent = String(r.bumps);
      $('res-best').textContent = money(save.shifts[r.shift].cash);
      $('res-shift').textContent = `${r.shift} minutes`;
    } else if (race) {
      const b = save.races[r.circuit], won = r.finished && r.place === 1;
      $('res-title').textContent = r.totaled ? 'Totaled!' : won ? 'You won!' : r.finished ? 'Finished!' : 'Retired';
      $('res-big').textContent = r.finished ? `${ordinal(r.place)} of ${FIELD}` : '–';
      $('res-best').textContent = b.place ? `${ordinal(b.place)}${b.total ? ` · ${lapTime(b.total)}` : ''}` : '–';
      const row = (name, value, you) => {
        const tr = document.createElement('tr');
        for (const text of [name, value]) tr.appendChild(document.createElement('td')).textContent = text;
        tr.classList.toggle('you', !!you);
        return tr;
      };
      const best = r.laps.length ? Math.min(...r.laps) : 0;
      $('res-trial').replaceChildren(
        row('Circuit', this.trial.circuits[r.circuit].name),
        ...(r.standings ?? []).map((s, k) => row(`${ordinal(k + 1)} ${s.rival ? s.rival.name : 'You'}`, s.done ? lapTime(s.done) : s.rival ? 'still racing' : r.totaled ? 'totaled' : 'retired', !s.rival)),
        row('Best lap', best ? lapTime(best) : '–'),
        row('Bumps', String(r.bumps)),
      );
    } else if (trial) {
      // the whole run's time if you finished it, or the best lap you got in
      const best = r.laps.length ? Math.min(...r.laps) : 0, b = save.trials[r.circuit];
      $('res-title').textContent = r.totaled ? 'Totaled!' : r.finished ? 'Finished!' : 'Run ended';
      $('res-big').textContent = r.finished ? lapTime(r.laps.reduce((a, l) => a + l, 0)) : best ? lapTime(best) : '–';
      $('res-best').textContent = b.lap ? `lap ${lapTime(b.lap)}${b.total ? ` · run ${lapTime(b.total)}` : ''}` : '–';
      const row = (name, value) => {
        const tr = document.createElement('tr');
        for (const text of [name, value]) tr.appendChild(document.createElement('td')).textContent = text;
        return tr;
      };
      $('res-trial').replaceChildren(
        row('Circuit', this.trial.circuits[r.circuit].name),
        ...r.laps.map((l, k) => row(`Lap ${k + 1}`, `${l === best && r.laps.length > 1 ? '★ ' : ''}${lapTime(l)}`)),
        row('Bumps', String(r.bumps)),
      );
    } else if (relay) {
      $('res-title').textContent = r.gaveUp ? 'Relay ended' : r.totaled ? 'Totaled!' : r.newBest ? 'Best relay yet!' : "Time's up!";
      $('res-big').textContent = `${r.checkpoints} 🏁`;
      $('res-cps').textContent = String(r.checkpoints);
      $('res-gates').textContent = String(r.gates);
      $('res-rtime').textContent = clock(r.time);
      $('res-spare').textContent = `${Math.round(r.spare)}s`;
      $('res-rbumps').textContent = String(r.bumps);
      $('res-best').textContent = String(save.bestRelay);
    } else {
      $('res-title').textContent = r.gaveUp ? 'You gave up' : r.totaled ? 'Totaled!' : 'Busted!';
      $('res-big').textContent = fmt(r.score);
      $('res-time').textContent = clock(r.time);
      $('res-stars').textContent = stars(r.topLevel);
      $('res-lost').textContent = String(r.lost);
      $('res-rams').textContent = String(r.rams);
      $('res-air').textContent = `${r.bestAir.toFixed(1)}s`;
      $('res-blocks').textContent = String(r.blocks || 0);
      $('res-best').textContent = fmt(save.bestScore);
    }
    this.setMode('results');
    this.show('results');
  }
}

// The Triangle for the minimap: the land, the blocks, the parks, the streets and the bridges as far
// as they go, drawn at k pixels a metre (+x to the left, as on the map), on a canvas whose top-left
// corner is the world's (x1, z1)
function renderTown(k) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < MAP.area.length; i += 2) {
    x0 = Math.min(x0, MAP.area[i]);
    x1 = Math.max(x1, MAP.area[i]);
    z0 = Math.min(z0, MAP.area[i + 1]);
    z1 = Math.max(z1, MAP.area[i + 1]);
  }
  x0 -= 40;
  z0 -= 40;
  x1 += 40;
  z1 += 40;
  const c = document.createElement('canvas');
  c.width = Math.ceil((x1 - x0) * k);
  c.height = Math.ceil((z1 - z0) * k);
  const ctx = c.getContext('2d');
  const X = (x) => (x1 - x) * k, Z = (z) => (z1 - z) * k;
  const poly = (flat) => {
    ctx.beginPath();
    for (let i = 0; i < flat.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, X(flat[i]), Z(flat[i + 1]));
    ctx.closePath();
    ctx.fill();
  };
  ctx.fillStyle = '#5b5f68';
  for (const L of MAP.land) poly(L);
  ctx.fillStyle = '#c9cbd1';
  for (const b of MAP.blocks) poly(b);
  ctx.fillStyle = '#7cbf5e';
  for (const p of MAP.parks) poly(p.r);
  ctx.fillStyle = '#a3a8b0';
  for (const b of MAP.buildings) for (const r of b.r) poly(r);
  // the bridges, out as far as the barricade
  ctx.strokeStyle = '#5b5f68';
  ctx.lineCap = 'butt';
  for (const d of DRIVABLE) {
    ctx.lineWidth = (d.hw * 2 + 3) * k;
    ctx.beginPath();
    ctx.moveTo(X(d.a[0]), Z(d.a[1]));
    ctx.lineTo(X(d.a[0] + d.ux * d.stop), Z(d.a[1] + d.uz * d.stop));
    ctx.stroke();
  }
  // the alleys, narrow and darker
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const e of EDGES) {
    if (!e.kind) continue;
    ctx.strokeStyle = '#6e737c';
    ctx.lineWidth = e.hw * 2 * k;
    ctx.beginPath();
    e.pts.forEach((p, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, X(p.x), Z(p.z)));
    ctx.stroke();
  }
  return { canvas: c, k, x1, z1 };
}

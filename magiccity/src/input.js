// Keyboard plus split-screen touch. On touch screens each half of the screen is a joystick
// that appears wherever your thumb lands: the left half is the pedals (push up to accelerate,
// pull down to brake and, once stopped, reverse) and the right half is the wheel (slide left
// or right to steer). Let go and that stick springs back to centre. Mouse drags work the same
// way, for testing on a computer.

const BLOCKED = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space']);
const STEER_PX = 70; // slide this far for full lock (at sensitivity 1)
// The keys: at sensitivity 1 and up, a steering key is full lock straight away. Below 1 it's
// gentler: it only goes so far, and leans on over a moment rather than snapping, so a tap is a
// nudge (at the lowest setting, about half lock, reached in about a fifth of a second)
const KEY_LOCK_MIN = 0.55; // how far a key turns the wheel at the lowest sensitivity
const KEY_RAMP = 0.3; // seconds to that turn at sensitivity 0, none at 1
const PEDAL_PX = 70; // and this far for full throttle or brake

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.steerPx = STEER_PX;
    this.sens = 1;
    this.keySteer = 0; // where the keys have the wheel, easing toward where they want it
    this.pedal = null; // { id, x0, y0, x, y } the left-half finger
    this.wheel = null; // { id, x0, y0, x, y } the right-half finger
    this.onKeyDown = null;
    this.sticks = { pedal: document.getElementById('stick-pedal'), wheel: document.getElementById('stick-wheel') };

    window.addEventListener('keydown', (e) => {
      if (BLOCKED.has(e.code)) e.preventDefault();
      if (!e.repeat) this.onKeyDown?.(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => this.release());

    canvas.addEventListener('pointerdown', (e) => {
      const slot = e.clientX < window.innerWidth / 2 ? 'pedal' : 'wheel';
      if (this[slot]) return; // that stick already has a thumb on it
      this[slot] = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // a synthetic or already-gone pointer: carry on without capture
      }
      this.showStick(slot);
    });
    canvas.addEventListener('pointermove', (e) => {
      for (const slot of ['pedal', 'wheel']) {
        const p = this[slot];
        if (!p || p.id !== e.pointerId) continue;
        p.x = e.clientX;
        p.y = e.clientY;
        this.showStick(slot);
      }
    });
    const end = (e) => {
      for (const slot of ['pedal', 'wheel']) {
        if (this[slot]?.id !== e.pointerId) continue;
        this[slot] = null;
        this.showStick(slot);
      }
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  release() {
    this.keys.clear();
    this.keySteer = 0;
    this.pedal = this.wheel = null;
    this.showStick('pedal');
    this.showStick('wheel');
  }

  // Draw the joystick under a thumb: a track through where it landed, and a knob where it is now
  showStick(slot) {
    const el = this.sticks[slot];
    if (!el) return;
    const p = this[slot];
    el.classList.toggle('on', !!p);
    if (!p) return;
    el.style.left = `${p.x0}px`;
    el.style.top = `${p.y0}px`;
    const knob = el.firstElementChild;
    if (slot === 'pedal') knob.style.transform = `translate(-50%, -50%) translateY(${-this.throttleTouch() * PEDAL_PX}px)`;
    else knob.style.transform = `translate(-50%, -50%) translateX(${this.steerTouch() * this.steerPx}px)`;
  }

  // 1 is the original feel; lower needs a longer slide for the same turn (and from the keys, a
  // smaller, slower turn), higher a shorter slide
  setSensitivity(k) {
    this.sens = k;
    this.steerPx = STEER_PX / k;
  }

  down(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  steerTouch() {
    return this.wheel ? Math.max(-1, Math.min(1, (this.wheel.x - this.wheel.x0) / this.steerPx)) : 0;
  }

  throttleTouch() {
    return this.pedal ? Math.max(-1, Math.min(1, (this.pedal.y0 - this.pedal.y) / PEDAL_PX)) : 0;
  }

  // -1..1, positive = right (dt: since the last call, once a frame)
  steer(dt = 0) {
    let want = 0;
    if (this.down('ArrowLeft', 'KeyA')) want -= 1;
    if (this.down('ArrowRight', 'KeyD')) want += 1;
    const gentle = Math.max(0, Math.min(1, (1 - this.sens) / 0.7)); // 0 at sensitivity 1 and up, 1 at the lowest
    want *= 1 - gentle * (1 - KEY_LOCK_MIN);
    const step = gentle > 0 ? dt / (KEY_RAMP * gentle) : Infinity;
    this.keySteer += Math.max(-step, Math.min(step, want - this.keySteer));
    return Math.max(-1, Math.min(1, this.steerTouch() + this.keySteer));
  }

  // -1..1: positive accelerates, negative brakes (and reverses once stopped)
  throttle() {
    let t = this.throttleTouch();
    if (this.down('ArrowUp', 'KeyW')) t += 1;
    if (this.down('ArrowDown', 'KeyS')) t -= 1;
    return Math.max(-1, Math.min(1, t));
  }

  // Space is a straight brake that never reverses
  brake() {
    return this.down('Space');
  }
}

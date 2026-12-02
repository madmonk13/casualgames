// How a traffic car takes a knock from the player (or a cop), shared by the town's traffic and the
// loop roads'. The car sits on its lane at an offset (v.ox, v.oz) that a shove moves it along:
//  - the overlap is resolved at once, box and all, so the next physics step (several run per
//    frame) sees it already moved and doesn't push it out again;
//  - the hit's speed becomes a sliding knock (v.kx, v.kz) that friction takes off over a moment,
//    rather than a jump; repeat touches in the same contact top it up, never stack it;
//  - the offset only eases back to the lane once nothing has touched it for a little while, so it
//    doesn't creep back into you and get knocked out again, over and over.

const KNOCK = 0.5; // of the closing speed, for a car of mass 1
const KNOCK_MAX = 7; // m/s
const FRICTION = 3.5; // per second, on the knock
const SETTLE = 1.2; // per second, back to the lane
const HOLD = 0.6; // s after the last touch before it starts back

export function bump(v, dx, dz, vel, mass) {
  v.ox += dx;
  v.oz += dz;
  v.x += dx;
  v.z += dz;
  v.box.x = v.x;
  v.box.z = v.z;
  const d = Math.hypot(dx, dz);
  if (d > 1e-6) {
    const nx = dx / d, nz = dz / d;
    const closing = (vel.x - v.vx) * nx + (vel.z - v.vz) * nz;
    const want = Math.min(KNOCK_MAX, (Math.max(0, closing) * KNOCK) / mass);
    const now = (v.kx ?? 0) * nx + (v.kz ?? 0) * nz;
    if (want > now) {
      v.kx = (v.kx ?? 0) + (want - now) * nx;
      v.kz = (v.kz ?? 0) + (want - now) * nz;
    }
  }
  v.touch = HOLD;
}

// slide on the knock, then ease back into the lane
export function settle(v, dt) {
  if (v.kx || v.kz) {
    v.ox += v.kx * dt;
    v.oz += v.kz * dt;
    const f = Math.exp(-dt * FRICTION);
    v.kx *= f;
    v.kz *= f;
    if (Math.abs(v.kx) + Math.abs(v.kz) < 0.02) v.kx = v.kz = 0;
  }
  if (v.touch > 0) {
    v.touch -= dt;
    return;
  }
  const ease = Math.exp(-dt * SETTLE);
  v.ox *= ease;
  v.oz *= ease;
}

export function clearBump(v) {
  v.ox = v.oz = v.kx = v.kz = v.touch = 0;
}

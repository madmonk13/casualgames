// Wings: sloping sides down from a ramp's edges to the ground, so you can drive up onto a jump
// from beside it, at an angle, as well as head on. Each wing is a run of narrow decks (city.addDeck),
// a metre of the ramp's length at a time, each rising from the ground at the wing's outer edge to
// the ramp's height at its edge there.

const MAX_SLOPE = 0.45; // the steepest a wing gets (about 24°)

// x, z: the ramp's start (the middle of its first edge); fx, fz: the way it runs; w: its width;
// pts: [{ u, y }] its surface's height (absolute) along its middle; ground(px, pz): the ground's
// height; maxW: the widest a wing may be (room either side); color: its top. Returns
// over(px, pz): the wing's height at (px, pz), or null off the wings.
export function addWings(city, B, { x, z, fx, fz, w, pts, ground, maxW = Infinity, color }) {
  const vx = -fz, vz = fx;
  const at = (u, v) => [x + fx * u + vx * v, z + fz * u + vz * v];
  const P = (u, v, y) => { const [px, pz] = at(u, v); return [px, y, pz]; };
  const yAt = (u) => {
    let k = 0;
    while (k < pts.length - 2 && u > pts[k + 1].u) k++;
    const a = pts[k], b = pts[k + 1];
    return a.y + ((b.y - a.y) * (u - a.u)) / (b.u - a.u || 1);
  };
  const tall = Math.max(...pts.map((p) => p.y - ground(...at(p.u, 0))));
  const W = Math.min(maxW, Math.max(1, tall / MAX_SLOPE));
  const u0 = pts[0].u, u1 = pts[pts.length - 1].u;
  for (const sv of [-1, 1]) {
    const e = sv * (w / 2), o = sv * (w / 2 + W);
    // the decks, a metre at a time
    const n = Math.max(1, Math.ceil(u1 - u0));
    for (let i = 0; i < n; i++) {
      const ua = u0 + ((u1 - u0) * i) / n, ub = u0 + ((u1 - u0) * (i + 1)) / n, um = (ua + ub) / 2;
      const g = ground(...at(um, o)), h = yAt(um);
      if (h - g < 0.15) continue;
      const [cx, cz] = at(ua, o);
      // (rising inward, from the wing's outer edge to just inside the ramp's)
      city.addDeck({ cx, cz, ux: -sv * vx, uz: -sv * vz, vx: fx, vz: fz, u0: 0, u1: W + 0.3, v0: 0, v1: ub - ua, h0: g, h1: h + (0.3 * (h - g)) / W, thick: 1 });
    }
    // and what you see: the slope, and a triangle at each end
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      const ga = ground(...at(a.u, o)), gb = ground(...at(b.u, o));
      B.face(P(a.u, o, ga), P(b.u, o, gb), P(b.u, e, b.y), P(a.u, e, a.y), [vx * sv * 0.6, 1, vz * sv * 0.6], color);
    }
    for (const [u, f] of [[u0, -1], [u1, 1]]) {
      const y = yAt(u), g = ground(...at(u, o)), gi = ground(...at(u, e));
      if (y - gi < 0.1) continue;
      B.face(P(u, e, gi - 0.2), P(u, o, g - 0.2), P(u, o, g), P(u, e, y), [fx * f, 0, fz * f], color);
    }
  }
  // the wings' height at (px, pz), or null off them
  return (px, pz) => {
    const dx = px - x, dz = pz - z, u = dx * fx + dz * fz, v = Math.abs(dx * vx + dz * vz);
    if (u < u0 || u > u1 || v < w / 2 || v > w / 2 + W) return null;
    const g = ground(px, pz), h = yAt(u);
    return g + ((h - g) * (w / 2 + W - v)) / W;
  };
}

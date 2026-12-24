// Bridges. Magic City's causeways are part of the street network (on fill, at street level), so
// there are none of the old kinds: no bridge closed halfway (DRIVABLE) and none of scenery
// (SCENERY). Kept so the shared code (bridges.js, city.js, main.js) still has the lists to read.

export const DRIVABLE = [];
for (const d of DRIVABLE) {
  const dx = d.b[0] - d.a[0], dz = d.b[1] - d.a[1], L = Math.hypot(dx, dz);
  d.len = L;
  d.ux = dx / L;
  d.uz = dz / L;
  d.stop = d.bank + (L - d.bank) * 0.5; // halfway over the water
}

// Scenery: polylines out over the water, at deck height y; kind picks the look
export const SCENERY = [];

// is (x, z) at the foot of one of the drivable bridges (so no wall, lamp or tree there)?
export function atBridgeFoot(x, z, pad = 1) {
  for (const d of DRIVABLE) {
    const rx = x - d.a[0], rz = z - d.a[1];
    const u = rx * d.ux + rz * d.uz, v = -rx * d.uz + rz * d.ux;
    if (u > 4 && u < d.bank + 6 && Math.abs(v) < d.hw + 1.2 + pad) return d;
  }
  return null;
}

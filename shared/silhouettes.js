/* ============================================================
   silhouettes.js — picture shapes shared by Match and Super Match
   Each shape is a list of sub-paths drawn around (0,0), sized by r
   (the shape fits inside about ±r). Sub-paths may overlap: fill them
   one at a time (silFill) so overlaps never cancel out, and use
   silPath for one combined path to stroke or clip with.
   ============================================================ */
(function () {
  const TAU = Math.PI * 2;
  const poly = pts => (c, r) => {
    c.moveTo(pts[0][0] * r, pts[0][1] * r);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0] * r, pts[i][1] * r);
    c.closePath();
  };
  const circ = (x, y, rad) => (c, r) => { c.moveTo((x + rad) * r, y * r); c.arc(x * r, y * r, rad * r, 0, TAU); c.closePath(); };
  const ell = (x, y, rx, ry, rot = 0) => (c, r) => {
    c.moveTo(x * r + Math.cos(rot) * rx * r, y * r + Math.sin(rot) * rx * r);
    c.ellipse(x * r, y * r, rx * r, ry * r, rot, 0, TAU); c.closePath();
  };
  const rect = (x, y, w, h) => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
  const starPts = (n, ro, ri, rot = -Math.PI / 2, cy = 0) => {
    const p = [];
    for (let i = 0; i < n * 2; i++) {
      const a = rot + i * Math.PI / n, rr = i % 2 ? ri : ro;
      p.push([Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
    return p;
  };

  const S = {
    heart: [(c, r) => {
      c.moveTo(0, 0.88 * r);
      c.bezierCurveTo(-1.3 * r, 0.02 * r, -0.78 * r, -1.08 * r, 0, -0.42 * r);
      c.bezierCurveTo(0.78 * r, -1.08 * r, 1.3 * r, 0.02 * r, 0, 0.88 * r);
      c.closePath();
    }],
    star: [poly(starPts(5, 1, 0.44, -Math.PI / 2, 0.08))],
    moon: [(c, r) => {
      const a0 = Math.PI * 0.3, cx = 0.5, x1 = Math.cos(-a0), y1 = Math.sin(-a0);
      const R2 = Math.hypot(x1 - cx, y1), a = Math.atan2(y1, x1 - cx);
      c.moveTo(Math.cos(a0) * r, Math.sin(a0) * r);
      c.arc(0, 0, r, a0, TAU - a0, false);
      c.arc(cx * r, 0, R2 * r, a, -a, true);
      c.closePath();
    }],
    cloud: [circ(-0.5, 0.18, 0.36), circ(0.02, -0.16, 0.5), circ(0.52, 0.14, 0.38), rect(-0.5, 0.12, 1.02, 0.42)],
    drop: [(c, r) => {
      c.moveTo(0, -r);
      c.arc(0, 0.3 * r, 0.64 * r, -Math.PI * 0.2, Math.PI * 1.2, false);
      c.closePath();
    }],
    leaf: [(c, r) => {
      c.moveTo(0.05 * r, -r);
      c.bezierCurveTo(0.95 * r, -0.55 * r, 0.8 * r, 0.5 * r, 0, 0.72 * r);
      c.bezierCurveTo(-0.8 * r, 0.5 * r, -0.95 * r, -0.55 * r, 0.05 * r, -r);
      c.closePath();
    }, rect(-0.06, 0.6, 0.12, 0.38)],
    bolt: [poly([[0.15, -1], [0.72, -1], [0.28, -0.18], [0.7, -0.18], [-0.32, 1], [-0.05, 0.12], [-0.52, 0.12]])],
    bell: [(c, r) => {
      c.moveTo(-0.85 * r, 0.55 * r);
      c.quadraticCurveTo(-0.55 * r, 0.35 * r, -0.56 * r, -0.12 * r);
      c.arc(0, -0.12 * r, 0.56 * r, Math.PI, 0, false);
      c.quadraticCurveTo(0.55 * r, 0.35 * r, 0.85 * r, 0.55 * r);
      c.closePath();
    }, circ(0, 0.72, 0.17), rect(-0.08, -0.85, 0.16, 0.2)],
    house: [poly([[0, -0.98], [0.42, -0.58], [0.42, -0.86], [0.64, -0.86], [0.64, -0.37], [1, -0.03], [0.72, -0.03], [0.72, 0.88], [-0.72, 0.88], [-0.72, -0.03], [-1, -0.03]])],
    fish: [(c, r) => {
      c.moveTo(0.88 * r, 0.02 * r);
      c.bezierCurveTo(0.52 * r, -0.66 * r, -0.25 * r, -0.62 * r, -0.5 * r, -0.06 * r);
      c.lineTo(-0.96 * r, -0.5 * r);
      c.lineTo(-0.8 * r, 0);
      c.lineTo(-0.96 * r, 0.5 * r);
      c.lineTo(-0.5 * r, 0.06 * r);
      c.bezierCurveTo(-0.25 * r, 0.62 * r, 0.52 * r, 0.66 * r, 0.88 * r, 0.02 * r);
      c.closePath();
    }],
    crown: [poly([[-0.86, 0.62], [0.86, 0.62], [0.98, -0.58], [0.46, -0.08], [0, -0.82], [-0.46, -0.08], [-0.98, -0.58]])],
    flame: [(c, r) => {
      c.moveTo(0.02 * r, -r);
      c.bezierCurveTo(0.3 * r, -0.5 * r, 0.82 * r, -0.2 * r, 0.72 * r, 0.36 * r);
      c.bezierCurveTo(0.64 * r, 0.78 * r, 0.3 * r, 0.98 * r, 0, 0.98 * r);
      c.bezierCurveTo(-0.3 * r, 0.98 * r, -0.7 * r, 0.78 * r, -0.72 * r, 0.34 * r);
      c.bezierCurveTo(-0.74 * r, -0.05 * r, -0.35 * r, -0.2 * r, -0.22 * r, -0.5 * r);
      c.bezierCurveTo(-0.08 * r, -0.2 * r, 0.12 * r, -0.55 * r, 0.02 * r, -r);
      c.closePath();
    }],
    mushroom: [(c, r) => {
      c.moveTo(-0.98 * r, 0.06 * r);
      c.bezierCurveTo(-0.98 * r, -1.02 * r, 0.98 * r, -1.02 * r, 0.98 * r, 0.06 * r);
      c.lineTo(0.34 * r, 0.06 * r);
      c.lineTo(0.4 * r, 0.9 * r);
      c.lineTo(-0.4 * r, 0.9 * r);
      c.lineTo(-0.34 * r, 0.06 * r);
      c.closePath();
    }],
    mug: [rect(-0.78, -0.62, 1.08, 1.45), (c, r) => {
      c.moveTo(0.3 * r, -0.36 * r);
      c.arc(0.3 * r, 0.1 * r, 0.46 * r, -Math.PI / 2, Math.PI / 2, false);
      c.lineTo(0.3 * r, 0.34 * r);
      c.arc(0.3 * r, 0.1 * r, 0.24 * r, Math.PI / 2, -Math.PI / 2, true);
      c.closePath();
    }],
    umbrella: [(c, r) => {
      const y = -0.15 * r, s = r / 3;
      c.moveTo(-r, y);
      c.arc(0, y, r, Math.PI, TAU, false);
      c.arc(2 * s, y, s, 0, Math.PI, true);
      c.arc(0, y, s, 0, Math.PI, true);
      c.arc(-2 * s, y, s, 0, Math.PI, true);
      c.closePath();
    }, (c, r) => {
      c.moveTo(0.07 * r, -0.2 * r);
      c.lineTo(0.07 * r, 0.7 * r);
      c.arc(-0.14 * r, 0.7 * r, 0.21 * r, 0, Math.PI, false);
      c.lineTo(-0.21 * r, 0.7 * r);
      c.arc(-0.14 * r, 0.7 * r, 0.07 * r, Math.PI, 0, true);
      c.lineTo(-0.07 * r, -0.2 * r);
      c.closePath();
    }],
    tree: [poly([[0, -1], [0.46, -0.46], [-0.46, -0.46]]), poly([[0, -0.66], [0.66, 0.06], [-0.66, 0.06]]), poly([[0, -0.2], [0.86, 0.62], [-0.86, 0.62]]), rect(-0.15, 0.6, 0.3, 0.38)],
    sun: [poly(starPts(12, 1, 0.7, 0))],
    apple: [(c, r) => {
      c.moveTo(0, -0.42 * r);
      c.bezierCurveTo(0.35 * r, -0.74 * r, 0.96 * r, -0.55 * r, 0.86 * r, 0.12 * r);
      c.bezierCurveTo(0.78 * r, 0.72 * r, 0.36 * r, 0.98 * r, 0, 0.8 * r);
      c.bezierCurveTo(-0.36 * r, 0.98 * r, -0.78 * r, 0.72 * r, -0.86 * r, 0.12 * r);
      c.bezierCurveTo(-0.96 * r, -0.55 * r, -0.35 * r, -0.74 * r, 0, -0.42 * r);
      c.closePath();
    }, poly([[0.02, -0.98], [0.13, -0.98], [0.1, -0.4], [-0.01, -0.4]]), ell(0.34, -0.78, 0.24, 0.11, -0.45)],
    gem: [poly([[-0.56, -0.66], [0.56, -0.66], [1, -0.18], [0, 0.92], [-1, -0.18]])],
    shield: [(c, r) => {
      c.moveTo(0, -0.96 * r);
      c.quadraticCurveTo(0.45 * r, -0.72 * r, 0.86 * r, -0.72 * r);
      c.lineTo(0.86 * r, -0.02 * r);
      c.quadraticCurveTo(0.8 * r, 0.66 * r, 0, 0.99 * r);
      c.quadraticCurveTo(-0.8 * r, 0.66 * r, -0.86 * r, -0.02 * r);
      c.lineTo(-0.86 * r, -0.72 * r);
      c.quadraticCurveTo(-0.45 * r, -0.72 * r, 0, -0.96 * r);
      c.closePath();
    }],
    rocket: [(c, r) => {
      c.moveTo(0, -r);
      c.bezierCurveTo(0.42 * r, -0.7 * r, 0.4 * r, -0.1 * r, 0.33 * r, 0.45 * r);
      c.lineTo(0.64 * r, 0.86 * r);
      c.lineTo(0.22 * r, 0.7 * r);
      c.lineTo(-0.22 * r, 0.7 * r);
      c.lineTo(-0.64 * r, 0.86 * r);
      c.lineTo(-0.33 * r, 0.45 * r);
      c.bezierCurveTo(-0.4 * r, -0.1 * r, -0.42 * r, -0.7 * r, 0, -r);
      c.closePath();
    }, poly([[-0.14, 0.68], [0.14, 0.68], [0, 1]])],
    cat: [circ(0, 0.14, 0.74), poly([[-0.74, -0.02], [-0.66, -0.96], [-0.14, -0.52]]), poly([[0.74, -0.02], [0.14, -0.52], [0.66, -0.96]])],
    note: [ell(-0.28, 0.62, 0.38, 0.27, -0.42), rect(0.02, -0.94, 0.15, 1.52), (c, r) => {
      c.moveTo(0.17 * r, -0.94 * r);
      c.bezierCurveTo(0.5 * r, -0.66 * r, 0.82 * r, -0.46 * r, 0.6 * r, 0.06 * r);
      c.bezierCurveTo(0.64 * r, -0.3 * r, 0.42 * r, -0.42 * r, 0.17 * r, -0.52 * r);
      c.closePath();
    }],
    bulb: [circ(0, -0.22, 0.64), poly([[-0.46, 0.12], [0.46, 0.12], [0.3, 0.46], [-0.3, 0.46]]), rect(-0.3, 0.44, 0.6, 0.38), poly([[-0.2, 0.8], [0.2, 0.8], [0.1, 0.98], [-0.1, 0.98]])],
    paw: [ell(0, 0.38, 0.52, 0.44), ell(-0.66, -0.16, 0.2, 0.27, -0.35), ell(-0.26, -0.62, 0.2, 0.27, -0.1), ell(0.26, -0.62, 0.2, 0.27, 0.1), ell(0.66, -0.16, 0.2, 0.27, 0.35)],
  };
  function silPath(c, name, r) { c.beginPath(); for (const f of S[name]) f(c, r); }
  function silFill(c, name, r) { for (const f of S[name]) { c.beginPath(); f(c, r); c.fill(); } }
  window.SILHOUETTES = S;
  window.SIL_NAMES = Object.keys(S);
  window.silPath = silPath;
  window.silFill = silFill;
})();

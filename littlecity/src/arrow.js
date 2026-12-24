// The guide arrow: points the way to whatever's next (Delivery, Relay and the Time Trial each have
// one). Two looks (Settings, Guide arrow):
//   3d:   a solid cone and shaft. It floats over the car; on a phone, where that's in the way of
//         the road, it's up under the readouts instead.
//   flat: an arrow lying on a tilted pane under the readouts, like a sat nav's.
// Either way it turns on a plane that's tipped toward the camera, so up the screen is always straight
// on, and it never ends up pointing straight into or out of the picture, where you can't tell which way.
// It's drawn last of all, over everything, so a lorry ahead won't hide it.

import * as THREE from 'three';

const TIP = { '3d': 1.05, flat: 0.72 }; // how far the plane's tipped (radians: 0 is edge on, 1.57 is face on)
const LENGTH = 2.15; // how long they both are, nose to tail, in their own units
const NEAR = 4; // under the readouts: this far in front of the camera (it only has to be somewhere; the size is in pixels)

// an arrow along +z in the x-z plane, grown by g all round
function flatArrow(g) {
  const s = new THREE.Shape(), nose = 1.15 + g * 1.7, barb = -0.02 - g, w = 0.95 + g * 1.9, stem = 0.36 + g, tail = -1.0 - g;
  s.moveTo(0, nose).lineTo(w, barb).lineTo(stem, barb).lineTo(stem, tail).lineTo(-stem, tail).lineTo(-stem, barb).lineTo(-w, barb).closePath();
  return new THREE.ShapeGeometry(s).rotateX(Math.PI / 2); // (the shape's y along +z; both sides are drawn)
}

// It's small on the screen, so it'd hardly show any perspective: this exaggerates it, the near end
// swelling and the far end shrinking, about its middle
const DEPTH = 0.36;
function perspective(sh) {
  sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
    {
      vec4 mid = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      vec3 off = mvPosition.xyz - mid.xyz;
      off.xy /= 1.0 - off.z / length(modelMatrix[0].xyz) * ${DEPTH.toFixed(2)};
      gl_Position = projectionMatrix * vec4(mid.xyz + off, 1.0);
    }`);
}

export function makeArrow(scene, color) {
  const arrow = new THREE.Group();
  // (transparent only so that they're drawn after everything that is)
  const mat = new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.45, transparent: true, fog: false });
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.1, 16).rotateX(Math.PI / 2).translate(0, 0, 0.75), mat);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.1, 12).rotateX(Math.PI / 2).translate(0, 0, -0.3), mat);
  head.renderOrder = 1000;
  shaft.renderOrder = 1001;
  // over everything, but still solid: forget how far off the rest is, just before it's drawn
  head.onBeforeRender = (renderer) => {
    renderer.state.buffers.depth.setMask(true);
    renderer.clearDepth();
  };
  const solid = new THREE.Group();
  solid.add(head, shaft);
  const layer = (g, c, order) => {
    const m = new THREE.Mesh(flatArrow(g), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    m.material.onBeforeCompile = perspective;
    m.renderOrder = order;
    return m;
  };
  const flat = new THREE.Group(), fill = layer(0, color, 1002);
  flat.add(layer(0.19, 0x1a1a1a, 1000), layer(0.12, 0xffffff, 1001), fill);
  arrow.add(solid, flat);
  arrow.traverse((m) => (m.frustumCulled = false));
  arrow.userData = { solid, flat, mat, fill: fill.material, yaw: 0 };
  arrow.visible = false;
  scene.add(arrow);
  return arrow;
}

export function colorArrow(arrow, hex) {
  const { mat, fill } = arrow.userData;
  mat.color.setHex(hex);
  mat.emissive.setHex(hex);
  fill.color.setHex(hex);
}

// turn it toward target ({ x, z }), from the car
export function aimArrow(arrow, car, target, dt) {
  const u = arrow.userData;
  const d = Math.atan2(target.x - car.pos.x, target.z - car.pos.z) - u.yaw;
  u.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 10);
}

const at = new THREE.Vector3(), fwd = new THREE.Vector3(), q = new THREE.Quaternion();
const ACROSS = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0);

// Put it in the picture, once the camera's where it'll be this frame.
// car: the car as drawn ({ pos, facing }); style: '3d' or 'flat'; inside: the driver's view; wide: a phone
// held sideways; pinned: up under the readouts whichever style (on a phone, where over the car it's in
// the way of the road); top: where the readouts end, in pixels down a screen h high
export function poseArrow(arrow, camera, car, { style, inside, wide, pinned, top, h, time }) {
  const u = arrow.userData, flat = style === 'flat';
  u.solid.visible = !flat;
  u.flat.visible = flat;
  const bob = Math.sin(time * 3);
  if (flat || pinned) {
    const tan = Math.tan((camera.fov * Math.PI) / 360), px = wide ? 62 : 92; // (its length, face on)
    const y = top + px * 0.5 + 2 + bob * 1.5;
    at.set(0, (1 - (2 * y) / h) * tan * NEAR, -NEAR);
    arrow.scale.setScalar(((px / LENGTH) * 2 * tan * NEAR) / h);
    arrow.position.copy(at).applyQuaternion(camera.quaternion).add(camera.position);
  } else {
    // over the roof; or from the driver's seat, where that's in the way, out past the windscreen
    const out = inside ? 7 : 0.4, p = car.pos;
    arrow.position.set(p.x + Math.sin(car.facing) * out, p.y + (inside ? 1.5 + bob * 0.04 : 2.7 + bob * 0.08), p.z + Math.cos(car.facing) * out);
    arrow.scale.setScalar(inside ? 0.55 : 1.1);
    at.copy(arrow.position).sub(camera.position).applyQuaternion(q.copy(camera.quaternion).invert());
  }
  // (how far above the middle of the picture it is counts too: from there you're looking up at it)
  const up = Math.atan2(at.y, -at.z);
  camera.getWorldDirection(fwd);
  const turn = u.yaw - Math.atan2(fwd.x, fwd.z);
  arrow.quaternion.copy(camera.quaternion)
    .multiply(q.setFromAxisAngle(ACROSS, TIP[flat ? 'flat' : '3d'] + up))
    .multiply(q.setFromAxisAngle(UP, Math.PI + turn));
}

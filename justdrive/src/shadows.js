// Contact shadows: a soft dark patch on the ground under things, so they sit on it rather than
// float. The sun's real shadows only reach a short way round you; these are everywhere, and
// cheap: each lot (the trees and lamps, which never move; the vehicles, which do) is one instanced
// mesh of flat quads with a blurred blob texture.

import * as THREE from 'three';

let tex = null;
function blobTexture() {
  if (tex) return tex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.6)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  tex = new THREE.CanvasTexture(c);
  return tex;
}

const UP = new THREE.Vector3(0, 1, 0);

export class Blobs {
  // max: how many at most; opacity: how dark at the middle
  constructor(scene, max, opacity = 0.42) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: blobTexture(), color: 0x000000, transparent: true, opacity, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.max = max;
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.p = new THREE.Vector3();
    this.s = new THREE.Vector3();
    this.n = new THREE.Vector3();
  }

  begin() {
    this.mesh.count = 0;
  }

  // one lying on the ground at (x, y, z) facing up along normal (or straight up), w across and l
  // along heading yaw
  add(x, y, z, w, l, yaw = 0, normal = null) {
    if (this.mesh.count >= this.max) return;
    this.q.setFromAxisAngle(UP, yaw);
    if (normal) this.q.premultiply(new THREE.Quaternion().setFromUnitVectors(UP, this.n.copy(normal).normalize()));
    this.mesh.setMatrixAt(this.mesh.count++, this.m.compose(this.p.set(x, y + 0.04, z), this.q, this.s.set(w, 1, l)));
  }

  // one under an object (a vehicle's group), tilted with it
  under(obj, w, l) {
    if (this.mesh.count >= this.max) return;
    this.s.set(w, 1, l);
    this.m.compose(obj.position, obj.quaternion, this.s);
    // (a little above the group's origin, which is on the road)
    this.m.elements[13] += 0.04;
    this.mesh.setMatrixAt(this.mesh.count++, this.m);
  }

  end() {
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

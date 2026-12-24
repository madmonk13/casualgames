// Signs: white text on a dark blue panel (the time trial's start gantry, the bridges' closures)

import * as THREE from 'three';
import { addLamp } from './nightlights.js';

// a lit sign: white text on dark blue, on a canvas (bg: another panel colour)
export function signMesh(text, bg = '#1f3f73') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const x = c.getContext('2d');
  const draw = () => {
    x.fillStyle = bg;
    x.fillRect(0, 0, c.width, c.height);
    x.strokeStyle = '#f2f2ee';
    x.lineWidth = 6;
    x.strokeRect(8, 8, c.width - 16, c.height - 16);
    x.fillStyle = '#ffffff';
    x.font = 'bold 56px Fredoka, system-ui, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(text, c.width / 2, c.height / 2 + 3);
  };
  draw();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  document.fonts?.load('bold 56px Fredoka').then(() => {
    draw();
    tex.needsUpdate = true;
  });
  const mat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0x000000, emissiveMap: tex });
  addLamp(mat, 0xffffff);
  return new THREE.Mesh(new THREE.PlaneGeometry(7, 1.3), mat);
}

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from '../../../core/random';
import { painted } from '../../geometry';
import { canvasTexture } from '../../materials';

/** Letters on a coloured board above the shop window. */
export const shopBoard = (name: string, color: string) =>
  canvasTexture(1024, 128, (c) => {
    c.fillStyle = color;
    c.fillRect(0, 0, 1024, 128);
    c.strokeStyle = 'rgba(255,255,255,.35)';
    c.lineWidth = 4;
    c.strokeRect(10, 10, 1004, 108);
    c.fillStyle = '#f6efdd';
    c.font = '600 72px Georgia, serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.letterSpacing = '10px';
    c.fillText(name, 512, 68, 960);
  });

/** A look into a shop: a lit room with shelves and goods. */
export const shopRoom = (seed: number) =>
  canvasTexture(512, 256, (c) => {
    const random = seeded(seed);
    const wall = c.createLinearGradient(0, 0, 0, 256);
    wall.addColorStop(0, '#6b5a45');
    wall.addColorStop(0.7, '#a08a68');
    wall.addColorStop(1, '#4b3d2e');
    c.fillStyle = wall;
    c.fillRect(0, 0, 512, 256);
    for (const y of [70, 122, 174]) {
      for (let x = 14; x < 492; ) {
        const [w, h] = [10 + random() * 24, 14 + random() * 28];
        c.fillStyle = `hsl(${random() * 60 + (random() < 0.3 ? 180 : 10)} ${30 + random() * 40}% ${30 + random() * 35}%)`;
        if (random() < 0.85) c.fillRect(x, y - h, w, h);
        x += w + 3 + random() * 8;
      }
      c.fillStyle = '#3a2c1f';
      c.fillRect(8, y, 496, 6);
    }
    c.fillStyle = '#4a3726';
    c.fillRect(60, 196, 240, 60);
    for (const x of [90, 256, 420]) {
      const lamp = c.createRadialGradient(x, 14, 2, x, 14, 70);
      lamp.addColorStop(0, 'rgba(255,236,190,.95)');
      lamp.addColorStop(1, 'rgba(255,220,150,0)');
      c.fillStyle = lamp;
      c.fillRect(x - 70, 0, 140, 90);
    }
  });

/** Frame of a shop window `w` metres wide, with bars. */
export function shopFrame(w: number, color: string) {
  const box = (bw: number, bh: number, d: number, x: number, y: number, z: number) =>
    painted(new THREE.BoxGeometry(bw, bh, d).translate(x, y, z), color);
  const parts = [box(w + 0.3, 0.5, 0.16, 0, 0.42, 0.06), box(w + 0.3, 0.14, 0.2, 0, 2.55, 0.08)];
  const bars = Math.max(2, Math.round(w / 1.8));
  for (let k = 0; k <= bars; k++) parts.push(box(0.11, 2.1, 0.16, (k / bars - 0.5) * w, 1.55, 0.06));
  return mergeGeometries(parts)!;
}

/** A striped cloth roof above the window. */
export function awning(w: number, color: string) {
  const parts: THREE.BufferGeometry[] = [];
  const stripes = Math.round(w / 0.4);
  for (let k = 0; k < stripes; k++) {
    const x = ((k + 0.5) / stripes - 0.5) * w;
    const c = k % 2 ? '#efe9dc' : color;
    parts.push(painted(new THREE.BoxGeometry(w / stripes, 0.03, 1.25).rotateX(0.38).translate(x, 2.98, 0.68), c));
    parts.push(painted(new THREE.BoxGeometry(w / stripes, 0.24, 0.02).translate(x, 2.64, 1.26), c));
  }
  return mergeGeometries(parts)!;
}

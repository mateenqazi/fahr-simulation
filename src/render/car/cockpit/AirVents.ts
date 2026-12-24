import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { roundedShape } from '../../geometry';
import type { Parts } from './InteriorMaterials';

const WIDE = 0.165;
const HIGH = 0.062;

/** A frame, lamellas that point upwards, others behind them, and a small wheel in the middle */
export function addVent(parts: Parts, x: number, y: number, z: number) {
  const place = (g: THREE.BufferGeometry, dx = 0, dy = 0, dz = 0) => g.translate(x + dx, y + dy, z + dz);
  parts.add('gloss', '#030303', place(new THREE.PlaneGeometry(WIDE, HIGH), 0, 0, -0.03));
  const ring = (more: number, depth: number) => {
    const shape = roundedShape(WIDE + more, HIGH + more, 0.014 + more / 2);
    shape.holes.push(new THREE.Path(roundedShape(WIDE - 0.004, HIGH - 0.004, 0.012).getPoints(6)));
    return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: 0.001, bevelThickness: 0.001, bevelSegments: 2, curveSegments: 6 });
  };
  parts.add('plastic', '#101113', place(ring(0.012, 0.03), 0, 0, -0.031));
  parts.add('chrome', '#b9bfc4', place(ring(0.004, 0.0015), 0, 0, 0.001));
  for (let k = 0; k < 7; k++) parts.add('plastic', '#141618', place(new THREE.BoxGeometry(0.0015, HIGH - 0.008, 0.012), (k - 3) * 0.022, 0, -0.022));
  for (let k = 0; k < 4; k++) {
    const lamella = new RoundedBoxGeometry(WIDE - 0.008, 0.0042, 0.017, 2, 0.0018).rotateX(0.32);
    parts.add('plastic', '#2a2d30', place(lamella, 0, (k - 1.5) * 0.0135, -0.006));
  }
  parts.add('chrome', '#9aa0a5', place(new RoundedBoxGeometry(0.019, 0.007, 0.012, 2, 0.002), 0, 0.0068, 0.002));
}

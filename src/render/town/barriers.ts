import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { instanced, painted } from '../geometry';
import { canvasTexture, matt } from '../materials';
import { once, onceShape } from '../once';
import type { Part } from './part';

/** Red and white boards across streets that are closed or leave the map */
export function addBarriers(scene: THREE.Object3D, part: Part) {
  if (!part.barriers.length) return;
  const places = part.barriers.map(({ x, z, heading, width }) => new THREE.Matrix4().makeRotationY(-heading).scale(new THREE.Vector3(width / 7.4, 1, 1)).setPosition(x, 0, z));
  const stripes = once('stripes', () => canvasTexture(1024, 48, (c) => {
    c.fillStyle = '#f2f2f0';
    c.fillRect(0, 0, 1024, 48);
    c.fillStyle = '#c1121c';
    for (let x = -48; x < 1024; x += 96) {
      c.beginPath();
      for (const [dx, y] of [[0, 48], [48, 48], [96, 0], [48, 0]]) c.lineTo(x + dx, y);
      c.fill();
    }
  }));
  const board = onceShape('board', () => new THREE.BoxGeometry(7.2, 0.28, 0.05).translate(0, 0.95, 0));
  const legs = onceShape('legs', () => mergeGeometries([-3, 0, 3].flatMap((x) => [
    painted(new THREE.BoxGeometry(0.06, 1.1, 0.06).translate(x, 0.55, 0.06), '#8d9296'),
    painted(new THREE.BoxGeometry(0.3, 0.1, 0.9).translate(x, 0.05, 0), '#2b2d2f'),
  ]))!);
  scene.add(
    instanced(board, once('board material', () => matt('#ffffff', { map: stripes, emissiveMap: stripes, emissive: '#ffffff', emissiveIntensity: 0.1, roughness: 0.5 })), places),
    instanced(legs, once('coloured', () => matt('#ffffff', { vertexColors: true })), places),
  );
}

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PAVEMENT } from '../../core/town';
import { instanced } from '../geometry';
import { matt } from '../materials';
import { once, onceShape } from '../once';
import type { Part } from './part';
import { addSolids } from './roadside';

/** Metres of one piece, its height, and its place behind the kerb: at the edge of the pavement on a bridge */
const PIECE = { long: 2, high: 1.1, behind: 3.5 };

const shape = () => {
  const bar = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const { long, high } = PIECE;
  return mergeGeometries([
    // The edge of the bridge, which hides that the water lies almost as high as the road
    bar(0.35, 0.3, long, 0, -0.02, 0), bar(0.08, 0.07, long, 0, high, 0), bar(0.04, 0.04, long, 0, 0.25, 0),
    ...Array.from({ length: 10 }, (_, k) => bar(0.02, high - 0.25, 0.02, 0, (high + 0.25) / 2, -long / 2 + (k + 0.5) * (long / 10))),
    bar(0.07, high, 0.07, 0, high / 2, -long / 2),
  ])!;
};

/** Railings where a street goes over water. The place is that of the map; how they look is estimated, the same for all bridges. */
export function addRailings(scene: THREE.Object3D, part: Part) {
  const places: THREE.Matrix4[] = [];
  const { town } = part;
  for (const road of part.roads) {
    const { path, half } = road;
    for (let s = PIECE.long / 2; s < path.length; s += PIECE.long) {
      if (part.owns && !part.owns(road, s)) continue;
      for (const side of [-1, 1]) {
        if (!town.isInWater(path.beside(s, side * (half + PIECE.behind + 1.5)))) continue;
        const p = path.beside(s, side * (half + PIECE.behind));
        // Where another street begins, it has to stay open.
        if (town.network.onRoad(p) || town.network.junctionAt(p)) continue;
        places.push(new THREE.Matrix4().makeRotationY(-p.heading).setPosition(p.x, PAVEMENT, p.z));
      }
    }
  }
  if (!places.length) return;
  scene.add(instanced(onceShape('railing', shape), once('railing metal', () => matt('#4d5a52', { metalness: 0.3, roughness: 0.6 })), places));
  addSolids(part.objects, places.map((m) => ({ x: m.elements[12], z: m.elements[14] })), 0.5);
}

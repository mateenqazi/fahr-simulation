import * as THREE from 'three/webgpu';
import { texture, uv } from 'three/tsl';
import { LIVE } from '../../conditions';
import { instanced } from '../../geometry';
import { matt } from '../../materials';
import { once, onceShape } from '../../once';
import { awning, shopBoard, shopFrame, shopRoom } from '../houses/shops';

const SHOPS = [
  ['BÄCKEREI', '#774733'],
  ['BLUMEN', '#25564a'],
  ['CAFÉ', '#33475e'],
];

/** Fictional shopfronts. Share one frame, sign and window per style across the whole city. */
export class Storefronts {
  private readonly shops = SHOPS.map(() => [] as THREE.Matrix4[]);

  add(style: number, matrix: THREE.Matrix4) {
    this.shops[style % SHOPS.length].push(matrix);
  }

  build(group: THREE.Group) {
    this.shops.forEach((places, n) => {
      if (!places.length) return;
      const [name, tint] = SHOPS[n];
      const frame = onceShape('shop frame ' + n, () => shopFrame(5, tint));
      const canopy = onceShape('canopy ' + n, () => awning(5, tint).scale(1, 1, 0.8));
      const wood = once('store paint', () => matt('#ffffff', { vertexColors: true, roughness: 0.55 }));
      const sign = once('sign ' + n, () => matt('#ffffff', { map: shopBoard(name, tint) }));
      const room = once('shop interior ' + n, () => {
        const map = shopRoom(n + 23);
        const material = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.18 });
        material.emissiveNode = texture(map, uv()).rgb.mul(LIVE.lamps.mul(0.7).add(0.28));
        return material;
      });
      const pane = onceShape('shop glass', () => new THREE.PlaneGeometry(5, 1.94).translate(0, 1.55, 0.045));
      const fascia = onceShape('shop fascia', () => new THREE.PlaneGeometry(5, 0.55).translate(0, 3.28, 0.13));
      group.add(instanced(frame, wood, places, false), instanced(canopy, wood, places),
        instanced(pane, room, places, false), instanced(fascia, sign, places, false));
    });
  }
}

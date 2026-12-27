import * as THREE from 'three/webgpu';
import { texture, uv } from 'three/tsl';
import { LIVE } from '../../conditions';
import { instanced } from '../../geometry';
import { canvasTexture, matt } from '../../materials';
import { once, onceShape } from '../../once';
import { awning, shopBoard, shopFrame, shopRoom } from '../houses/shops';

import type { Business } from '../../../core/town/details';

const STYLES = new Map(Object.entries({ bakery: 0, florist: 1, cafe: 2, greengrocer: 3, restaurant: 4, books: 5, supermarket: 6, pharmacy: 7 }));
const SHOPS = [
  ['BÄCKEREI', '#774733'],
  ['BLUMEN', '#25564a'],
  ['CAFÉ', '#33475e'],
  ['OBST & GEMÜSE', '#35613b'],
  ['MARKTHALLE', '#8a4734'],
  ['BUCHHANDLUNG', '#36475b'],
  ['LEBENSMITTEL', '#744323'],
  ['DROGERIE', '#385553'],
];

/** Reuse the window and canopy meshes while keeping named signs local to the loaded tile. */
export class Storefronts {
  private readonly shops = SHOPS.map(() => [] as THREE.Matrix4[]);

  private readonly names = new Map<THREE.Matrix4, string>();

  add(style: number, matrix: THREE.Matrix4, business?: Business) {
    const n = business ? STYLES.get(business.category) ?? 2 : style % SHOPS.length;
    this.shops[n].push(matrix);
    if (business) this.names.set(matrix, business.name);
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
      // Mount small posters inside selected display bays, away from the footway.
      if (n === 3 || n === 5) {
        const panel = onceShape('street poster', () => new THREE.PlaneGeometry(1.25, 1.55).translate(-1.36, 1.55, .07));
        const poster = once('street poster '+n, () => matt('#fff', { map: canvasTexture(400, 500, c => {
          c.fillStyle = n === 3 ? '#f1d594' : '#bdd8df';
          c.fillRect(0, 0, 400, 500);
          c.fillStyle = tint;
          c.textAlign = 'center';
          c.font = 'bold 46px sans-serif';
          c.fillText(n === 3 ? 'REGIONAL' : 'LESEZEIT', 200, 82);
          for (let i = 0; i < 5; i++) {
            c.fillStyle = ['#b14731', tint, '#d78a34'][i % 3];
            if (n === 3) {
              c.beginPath();
              c.arc(107 + (i % 3)*92 + (i > 2 ? 46 : 0), 205 + Math.floor(i/3)*91, 48, 0, 2*Math.PI);
              c.fill();
            } else c.fillRect(68 + i*54, 140 + i%3*24, 49, 220 - i%3*24);
          }
          c.fillStyle = tint;
          c.font = 'italic 36px Georgia';
          c.fillText(n === 3 ? 'Frisch vom Hof' : 'Neue Bücher', 200, 446);
        }) }));
        group.add(instanced(panel, poster, places, false));
      }
      const pane = onceShape('shop glass', () => new THREE.PlaneGeometry(5, 1.94).translate(0, 1.55, 0.045));
      const fascia = onceShape('shop fascia', () => new THREE.PlaneGeometry(5, 0.55).translate(0, 3.28, 0.13));
      group.add(instanced(frame, wood, places, false), instanced(canopy, wood, places),
        instanced(pane, room, places, false));
      const generic = places.filter(place => !this.names.has(place));
      if (generic.length) group.add(instanced(fascia, sign, generic, false));
      for (const place of places) {
        const label = this.names.get(place);
        if (!label) continue;
        const map = shopBoard(label, tint);
        const material = matt('#ffffff', { map, emissiveMap: map, emissive: '#393939' });
        const board = new THREE.Mesh(fascia, material);
        board.applyMatrix4(place);
        board.userData.own = [map, material];
        group.add(board);
      }
    });
  }
}

import * as THREE from 'three/webgpu';
import { markets } from '../../core/town/transport.json';
import type { Town, Point } from '../../core/town';
import { merged, painted } from '../geometry';
import { matt } from '../materials';
import { once } from '../once';
import { shopBoard } from './houses/shops';
import type { Part } from './part';

// Search only the immediate market square. Leave the kerb and cycle strip clear.
export function stallSite(town: Town, centre: Point) {
  for (const radius of [0, 4, 8, 12]) for (let i = 0; i < (radius ? 12 : 1); i++) {
    const x = centre.x + radius * Math.cos(i * Math.PI / 6);
    const z = centre.z + radius * Math.sin(i * Math.PI / 6);
    const { road, far, along } = town.network.locate({ x, z });
    if (far < road.half + 5 || far > road.half + 40) continue;
    const target = road.path.pose(along);
    const yaw = Math.atan2(target.x - x, target.z - z);
    const clear = [-1.6, 0, 1.6].every(a => [-1.2, 0, 1.2].every(b => {
      const p = { x: x + a*Math.cos(yaw) + b*Math.sin(yaw), z: z - a*Math.sin(yaw) + b*Math.cos(yaw) };
      return !town.hitsBuilding(p) && !town.network.onRoad(p);
    }));
    if (clear) return { x, z, yaw };
  }
}

export function addMarkets(group: THREE.Group, { square, town }: Part) {
  if (!square || !town.squares) return;
  const { size } = town.squares;
  for (const market of markets) {
    if (market.x < square.x || market.x >= square.x + size || market.z < square.z || market.z >= square.z + size) continue;
    const site = stallSite(town, market);
    if (!site) continue;
    const parts: THREE.BufferGeometry[] = [];
    function box(w: number, h: number, d: number, x: number, y: number, z: number, colour: string) {
      parts.push(painted(new THREE.BoxGeometry(w,h,d).translate(x,y,z), colour));
    }
    for (const x of [-1.38,1.38]) for (const z of [-0.85,0.85]) box(.06,2.4,.06,x,1.2,z,'#574436');
    for (let i = -4; i <= 4; i++) {
      const tint = i % 2 ? '#f6edce' : '#39694a';
      parts.push(painted(new THREE.BoxGeometry(.35,.07,2.25).rotateX(.14).translate(i*.35,2.45,0),tint));
      box(.35,.19,.04,i*.35,2.21,1.1,tint);
    }
    box(2.7,.85,.85,0,.425,.55,'#886544');
    ['#bf4027','#92ae48','#ea9437','#803849'].forEach((colour,i) => {
      const x = (i-1.5)*.65;
      box(.62,.16,.68,x,.93,.55,'#c29b66');
      for (let a=-1;a<=1;a++) for (let b=-1;b<=1;b++)
        parts.push(painted(new THREE.SphereGeometry(.095,7,5).translate(x+a*.19,1.03,.55+b*.19),colour));
    });
    const stall = merged(parts, once('market timber', () => matt('#ffffff', { vertexColors:true })));
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.65,.33),
      once('market sign '+market.name, () => matt('#ffffff', { map: shopBoard(market.name, '#31543d') })));
    board.position.set(0,2.19,1.14);
    stall.add(board);
    stall.position.set(site.x,0,site.z);
    stall.rotation.y = site.yaw;
    group.add(stall);
  }
}

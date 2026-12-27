import type { Site } from './amenities';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from '../../core/random';
import { boxInMetres, instanced, merged, painted } from '../geometry';
import { matt } from '../materials';
import { once, onceShape } from '../once';
import { surface } from '../surfaces/library';
import { wallMaterial } from '../surfaces/wallMaterial';
import { eachApproach, hasRoom, isBeforeRing, isTight } from './approaches';
import { onWall } from './houses/shell';
import { inSquare, middleOf } from './furniture/room';
import { planHouse } from './houses/plan';
import type { Part } from './part';

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) =>
  painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);

function bench() {
  const wood = '#8a5f3c';
  const parts = [0, 1, 2].map((k) => box(1.7, 0.04, 0.12, 0, 0.45, -0.14 + k * 0.14, wood));
  parts.push(box(1.7, 0.12, 0.04, 0, 0.66, -0.24, wood), box(1.7, 0.12, 0.04, 0, 0.84, -0.27, wood));
  for (const x of [-0.7, 0.7]) parts.push(box(0.06, 0.45, 0.42, x, 0.22, 0, '#2c3032'), box(0.06, 0.5, 0.05, x, 0.68, -0.29, '#2c3032'));
  return mergeGeometries(parts)!;
}

function bin() {
  return mergeGeometries([
    painted(new THREE.CylinderGeometry(0.2, 0.17, 0.62, 14).translate(0, 0.72, 0), '#c9621f'),
    painted(new THREE.CylinderGeometry(0.21, 0.21, 0.05, 14).translate(0, 1.05, 0), '#3a3d3f'),
    painted(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 8).translate(0, 0.55, -0.22), '#6f7476'),
  ])!;
}

/** Hedges in front of the houses, benches and bins. */
export function addGardens(scene: THREE.Object3D, part: Part, sites: Site[] = []) {
  const { town } = part;
  const hedges: THREE.BufferGeometry[] = [];
  for (const b of part.buildings) {
    const plan = planHouse(b, town);
    const front = plan.walls.find((w) => w.isFront);
    if (!front || plan.shop || b.style % 3 === 2) continue;
    const count = Math.max(1, Math.round(front.width / 2.7));
    const door = ((b.style % count) + 0.5) / count - 0.5;
    const height = 0.75 + (b.style % 4) * 0.12;
    // A gap leads to the door.
    for (const [from, to] of [[-0.5, door], [door, 0.5]]) {
      const w = (to - from) * front.width - 1.1;
      if (w < 0.8) continue;
      const middle = ((from + to) / 2) * front.width + (from === -0.5 ? -0.4 : 0.4);
      hedges.push(painted(boxInMetres(w, height, 0.5).translate(0, height / 2 + 0.1, 0).applyMatrix4(onWall(front, middle, 0, 1.1)), '#ffffff'));
    }
  }
  if (hedges.length) scene.add(merged(hedges, wallMaterial(surface('hedge'), { bumps: 1.6 })));

  // Where the city has mapped its benches or bins, nobody needs invented ones.
  const isMapped = (kind: 'benches' | 'bins') => {
    if (!town.life || !part.square) return false;
    const [middle, half] = [middleOf(part), town.squares!.size / 2];
    return inSquare(part, kind === 'bins' ? town.life.near(kind, middle, half) : town.life.benches.near(middle, half)).length > 0;
  };
  const [hasBenches, hasBins] = [isMapped('benches'), isMapped('bins')];
  const random = seeded(99 + part.seed);
  const benches: THREE.Matrix4[] = [];
  const bins: THREE.Matrix4[] = [];
  const posts: THREE.Matrix4[] = [], racks: THREE.Matrix4[] = [];
  for (const { kind, x, z, yaw } of sites) {
    const list = kind === 'bench' ? benches : kind === 'bin' ? bins : kind === 'rack' ? racks : kind === 'post' ? posts : null;
    if (!list) continue;
    list.push(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0.14, z));
    const wide = kind === 'bench' || kind === 'rack';
    for (const u of wide ? [-.64, 0, .64] : [0]) part.objects?.push({
      kind: 'fixture', x: x + u*Math.cos(yaw), z: z - u*Math.sin(yaw), radius: wide ? .22 : .17, tilt() {},
    });
  }
  if (!town.details) eachApproach(part, (link, at) => {
    if (!hasRoom(link, 25)) return;
    const put = (list: THREE.Matrix4[], along: number) => {
      const p = at(along, link.road.half + 3.35);
      if (isTight(town, at(along, link.road.half + 4)) || !isBeforeRing(link, -along - 1)) return;
      // They look to the road.
      list.push(new THREE.Matrix4().makeRotationY(-p.heading - Math.PI / 2).setPosition(p.x, 0.12, p.z));
    };
    if (random() < 0.4 && !hasBenches) put(benches, -20);
    if (random() < 0.55 && !hasBins) put(bins, -17.5);
  });
  const material = once('furniture', () => matt('#ffffff', { vertexColors: true, roughness: 0.6 }));
  if (posts.length) scene.add(instanced(onceShape('post box', () => mergeGeometries([
    box(.08,.98,.08,0,.49,0,'#444948'), box(.54,.55,.35,0,1.19,0,'#ffcb13'),
    box(.58,.05,.38,0,1.48,0,'#edb312'), box(.39,.045,.02,0,1.33,.18,'#25272a'),
    box(.22,.15,.02,0,1.1,.18,'#f1efe3'),
  ])!), material, posts));
  if (racks.length) scene.add(instanced(onceShape('cycle stands', () => mergeGeometries(
    [-.72, 0, .72].flatMap(x => [box(.045,.83,.045,x,.415,-.29,'#818b91'),
      box(.045,.83,.045,x,.415,.29,'#818b91'), box(.045,.045,.625,x,.83,0,'#818b91')])
  )!), material, racks));
  scene.add(instanced(onceShape('bench', bench), material, benches), instanced(onceShape('bin', bin), material, bins));
}

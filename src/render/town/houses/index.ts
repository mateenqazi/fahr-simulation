import * as THREE from 'three/webgpu';
import { color, float, hash, instanceIndex, mix, positionLocal, smoothstep, step, vec3 } from 'three/tsl';
import type { Town } from '../../../core/town';
import { LIVE } from '../../conditions';
import { instanced, merged } from '../../geometry';
import { matt } from '../../materials';
import { surface } from '../../surfaces/library';
import { wallMaterial } from '../../surfaces/wallMaterial';
import { balcony, door, doorFrame, shutters, WINDOW, windowFrame } from './parts';
import { FLOOR, planHouse } from './plan';
import { awning, shopBoard, shopFrame, shopRoom } from './shops';
import { chimney, dormers, gables, onWall, roof, trim, walls } from './shell';

/** Glass with curtains behind it. At night some rooms are lit. */
export function glassMaterial() {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.06, metalness: 0 });
  const number = hash(instanceIndex);
  const side = positionLocal.x.abs().div(WINDOW.w / 2);
  const curtain = smoothstep(number.mul(0.5).add(0.35), number.mul(0.5).add(0.45), side).mul(step(0.35, number));
  const room = mix(color('#141b21'), color('#2c3438'), positionLocal.y.div(WINDOW.h).add(0.5));
  material.colorNode = mix(room, color('#b9b4a8'), curtain.mul(0.55));
  const lit = step(0.52, hash(instanceIndex.add(911)));
  const warm = mix(color('#ffb765'), color('#ffe2b0'), number);
  material.emissiveNode = vec3(warm).mul(lit).mul(LIVE.lamps).mul(mix(float(0.75), float(0.4), curtain)).mul(smoothstep(0.7, 1, LIVE.lamps).mul(0.8).add(0.2));
  return material;
}

/** All houses. Equal parts are drawn together, so that the picture stays fast. */
export function addHouses(scene: THREE.Object3D, town: Town) {
  if (!town.buildings.length) return;
  const parts = { plaster: [], brick: [], trim: [], roof: [], extra: [] } as Record<string, THREE.BufferGeometry[]>;
  const places = { window: [], shutter: [], balcony: [], door: [], frame: [] } as Record<string, THREE.Matrix4[]>;
  const colors = { shutter: [] as string[], door: [] as string[] };
  const boards = new Map<string, { name: string; color: string; parts: THREE.BufferGeometry[] }>();
  const rooms: THREE.BufferGeometry[][] = [[], [], []];

  for (const b of town.buildings) {
    const plan = planHouse(b, town);
    const wallList = plan.brick ? parts.brick : parts.plaster;
    wallList.push(walls(b, plan), gables(b, plan));
    parts.brick.push(chimney(b, plan));
    parts.trim.push(...trim(b, plan));
    parts.roof.push(roof(b, plan));
    const small = dormers(b, plan);
    parts.plaster.push(...small.walls);
    parts.trim.push(...small.roofs);
    places.window.push(...small.windows);

    for (const w of plan.walls) {
      const count = Math.max(1, Math.round(w.width / 2.7));
      const doorAt = w.isFront ? (b.style % count) : -1;
      const alongOf = (k: number) => ((k + 0.5) / count - 0.5) * w.width;
      const shop = w.isFront && count > 3 ? plan.shop : null;
      for (let floor = 0; floor < plan.floors; floor++)
        for (let k = 0; k < count; k++) {
          if (floor === 0 && (k === doorAt || shop)) continue;
          const y = floor * FLOOR + 1.85;
          places.window.push(onWall(w, alongOf(k), y, 0.02));
          if (plan.shutters && w.width / count > 2.35) {
            places.shutter.push(onWall(w, alongOf(k), y, 0));
            colors.shutter.push(plan.shutters);
          }
          if (plan.balconies && w.isFront && floor > 0 && k % 2 === b.style % 2 && count > 2)
            places.balcony.push(onWall(w, alongOf(k), floor * FLOOR + 0.92, 0));
        }
      if (doorAt < 0) continue;
      const doorPlace = shop ? (doorAt < count / 2 ? 0 : count - 1) : doorAt;
      places.door.push(onWall(w, alongOf(doorPlace), 0.1, 0.02));
      places.frame.push(onWall(w, alongOf(doorPlace), 0.1, 0));
      colors.door.push(plan.door);
      if (!shop) continue;
      const width = (w.width / count) * (count - 1) - 0.8;
      const middle = (doorPlace ? -1 : 1) * (w.width / count / 2);
      const place = onWall(w, middle, 0.12, 0.03);
      parts.extra.push(shopFrame(width, shop.color).applyMatrix4(place));
      if (b.style % 2) parts.extra.push(awning(width, shop.color).applyMatrix4(place));
      rooms[b.style % 3].push(new THREE.PlaneGeometry(width, 1.9).translate(0, 1.55, 0.04).applyMatrix4(place));
      const key = shop.name + shop.color;
      if (!boards.has(key)) boards.set(key, { ...shop, parts: [] });
      boards.get(key)!.parts.push(new THREE.PlaneGeometry(Math.min(width, 5), 0.62).translate(0, 3.2, 0.12).applyMatrix4(place));
    }
  }

  scene.add(
    merged(parts.plaster, wallMaterial(surface('plaster'))),
    merged(parts.brick, wallMaterial(surface('brick'))),
    merged(parts.trim, wallMaterial(surface('plaster'), { bumps: 0.4 })),
    merged(parts.roof, wallMaterial(surface('roofTiles'), { side: THREE.DoubleSide })),
    merged(parts.extra, matt('#ffffff', { vertexColors: true, side: THREE.DoubleSide })),
  );
  const glass = new THREE.PlaneGeometry(WINDOW.w, WINDOW.h);
  scene.add(
    instanced(windowFrame(), matt('#ffffff', { vertexColors: true, roughness: 0.6 }), places.window, false),
    instanced(glass, glassMaterial(), places.window, false),
    instanced(balcony(), matt('#ffffff', { vertexColors: true, roughness: 0.6 }), places.balcony),
    instanced(doorFrame(), matt('#ffffff', { vertexColors: true }), places.frame),
  );
  const inColors = (geometry: THREE.BufferGeometry, list: THREE.Matrix4[], paints: string[]) => {
    const mesh = instanced(geometry, matt('#ffffff', { vertexColors: true, roughness: 0.55 }), list, false);
    paints.forEach((c, n) => mesh.setColorAt(n, new THREE.Color(c)));
    scene.add(mesh);
  };
  inColors(shutters(), places.shutter, colors.shutter);
  inColors(door(), places.door, colors.door);

  rooms.forEach((list, n) => {
    if (!list.length) return;
    const map = shopRoom(n + 31);
    const material = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.35, roughness: 0.08 });
    scene.add(merged(list, material, false));
  });
  for (const board of boards.values()) {
    const map = shopBoard(board.name, board.color);
    scene.add(merged(board.parts, matt('#ffffff', { map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.12, roughness: 0.5 }), false));
  }
}


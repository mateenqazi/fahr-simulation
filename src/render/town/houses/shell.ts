import * as THREE from 'three/webgpu';
import type { Building } from '../../../core/town';
import { boxInMetres, painted } from '../../geometry';
import type { HousePlan, Wall } from './plan';

const ROOF_HEIGHT = 3.8;
const OVERHANG = 0.45;

/** Turns something built for z = 0 to a wall and moves it there. */
export const onWall = (w: Wall, along: number, y: number, out = 0) =>
  new THREE.Matrix4()
    .makeRotationY(Math.atan2(w.out.x, w.out.z))
    .setPosition(w.x + w.along.x * along + w.out.x * out, y, w.z + w.along.z * along + w.out.z * out);

/** Base, ledges and pipes; everything that is not the plain wall. */
export function trim(b: Building, plan: HousePlan) {
  const band = (y: number, h: number, out: number, color: string) =>
    painted(boxInMetres(plan.w + out * 2, h, plan.d + out * 2).rotateY(-plan.skew).translate(b.x, y, b.z), color);
  const parts = [band(0.35, 0.7, 0.05, plan.brick ? '#8d8a84' : '#a39e94'), band(b.height - 0.12, 0.3, 0.16, '#ddd8cc')];
  if (!plan.brick) parts.push(band(3.15, 0.16, 0.07, '#ddd8cc'));
  for (const w of plan.walls.filter((wall) => wall.isFront)) {
    const pipe = new THREE.CylinderGeometry(0.05, 0.05, b.height, 8).translate(w.width / 2 - 0.2, b.height / 2, 0.12);
    parts.push(painted(pipe.applyMatrix4(onWall(w, 0, 0)), '#7f8486'));
    const gutter = new THREE.CylinderGeometry(0.09, 0.09, w.width, 8).rotateZ(Math.PI / 2).translate(0, b.height + 0.04, OVERHANG);
    parts.push(painted(gutter.applyMatrix4(onWall(w, 0, 0)), '#7f8486'));
  }
  return parts;
}

export const walls = (b: Building, plan: HousePlan) =>
  painted(boxInMetres(plan.w, b.height, plan.d).rotateY(-plan.skew).translate(b.x, b.height / 2, b.z), plan.wall);

/** Two slopes. The texture place runs along the house and down the slope, in metres. */
export function roof(b: Building, plan: HousePlan) {
  const long = (plan.alongX ? plan.w : plan.d) / 2 + 0.12;
  const deep = (plan.alongX ? plan.d : plan.w) / 2 + OVERHANG;
  const low = -(ROOF_HEIGHT * OVERHANG) / (deep - OVERHANG);
  const slope = Math.hypot(deep, ROOF_HEIGHT - low);
  const position: number[] = [];
  const uv: number[] = [];
  const quad = (points: number[][], places: number[][]) => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      position.push(...points[k]);
      uv.push(...places[k]);
    }
  };
  for (const s of [1, -1]) {
    const [a, c] = [-long * s, long * s];
    const at = [[0, slope], [2 * long, slope], [2 * long, 0], [0, 0]];
    quad([[a, low, deep * s], [c, low, deep * s], [c, ROOF_HEIGHT, 0], [a, ROOF_HEIGHT, 0]], at);
    // Below, so that the overhang is not hollow
    quad([[c, low - 0.12, deep * s], [a, low - 0.12, deep * s], [a, ROOF_HEIGHT - 0.12, 0], [c, ROOF_HEIGHT - 0.12, 0]], at);
    quad([[a, low - 0.12, deep * s], [c, low - 0.12, deep * s], [c, low, deep * s], [a, low, deep * s]], [[0, 0.1], [2 * long, 0.1], [2 * long, 0], [0, 0]]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  if (!plan.alongX) geometry.rotateY(Math.PI / 2);
  return painted(geometry.rotateY(-plan.skew).translate(b.x, b.height, b.z), plan.roof);
}

/** The two pointed walls below the roof. */
export function gables(b: Building, plan: HousePlan) {
  const long = (plan.alongX ? plan.w : plan.d) / 2;
  const deep = (plan.alongX ? plan.d : plan.w) / 2;
  const top = ROOF_HEIGHT - 0.1;
  const position: number[] = [];
  const uv: number[] = [];
  for (const s of [1, -1]) {
    position.push(long * s, 0, deep * s, long * s, 0, -deep * s, long * s, top, 0);
    uv.push(-deep, b.height / 2, deep, b.height / 2, 0, b.height / 2 + top);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  if (!plan.alongX) geometry.rotateY(Math.PI / 2);
  return painted(geometry.rotateY(-plan.skew).translate(b.x, b.height, b.z), plan.wall);
}

export function chimney(b: Building, plan: HousePlan) {
  const off = ((plan.alongX ? plan.w : plan.d) / 2) * 0.5 * (b.style % 2 ? 1 : -1);
  const [x, z] = plan.alongX ? [off, 0.8] : [0.8, off];
  return painted(boxInMetres(0.7, 1.7, 0.7).translate(x, 0, z).rotateY(-plan.skew).translate(b.x, b.height + ROOF_HEIGHT - 0.1, b.z), '#e0c0b0');
}

/** Small houses with a window on the slope to the street. */
export function dormers(b: Building, plan: HousePlan) {
  const front = plan.walls.find((w) => w.isFront);
  if (!front || !plan.dormers) return { walls: [], roofs: [], windows: [] };
  const count = Math.max(1, Math.round(front.width / 5.5));
  const out: { walls: THREE.BufferGeometry[]; roofs: THREE.BufferGeometry[]; windows: THREE.Matrix4[] } = { walls: [], roofs: [], windows: [] };
  for (let k = 0; k < count; k++) {
    const along = ((k + 0.5) / count - 0.5) * front.width;
    const place = onWall(front, along, b.height, -1.2);
    out.walls.push(painted(boxInMetres(1.5, 1.8, 2.4).translate(0, 0.95, -1.2).applyMatrix4(place), plan.wall));
    out.roofs.push(painted(boxInMetres(1.8, 0.12, 2.9).rotateX(0.1).translate(0, 1.95, -1.1).applyMatrix4(place), '#6a6e72'));
    out.windows.push(onWall(front, along, b.height + 1.02, -1.2));
  }
  return out;
}

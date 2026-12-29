import * as THREE from 'three/webgpu';
import type { Terrain } from '../../core/town';
import { merged } from '../geometry';
import { attributesOf, cut, shapeFrom, type Corner } from './drape';

/** What lies lower than this has to follow the ground exactly: tracks, stones and paint are only millimetres above it. */
const FLAT = 0.05;
/**
 * Metres that kerbs and pavements, and lawns, may be wrong, and the shortest edge that is divided. They are 12 and 14
 * centimetres above the road, so nobody sees it; a lawn is large, and each small fold in it would cost hundreds of triangles.
 */
const PAVED = { wrong: 0.015, edge: 2 }, LAWN = { wrong: 0.06, edge: 6, from: 0.135 };
/** Metres that a piece of paint may be wrong before it is cut: less than its height above the road */
const HIDDEN = 0.004;
/** Metres; a triangle that is less wide is only a line */
const NARROW = 0.03;
/** So many cuts are one step */
const STEP = 250;

/** The width of a triangle across its longest edge */
function widthOf([a, b, c]: Corner[]) {
  const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const longest = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(vx - ux, vy - uy, vz - uz));
  return longest ? Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / longest : 0;
}

/** Metres from the ground to a straight line between two places, at the worst of three points */
function gap(terrain: Terrain, a: Corner, b: Corner) {
  const [low, high] = [terrain.heightAt({ x: a[0], z: a[2] }), terrain.heightAt({ x: b[0], z: b[2] })];
  let worst = 0;
  for (const t of [0.25, 0.5, 0.75]) worst = Math.max(worst, Math.abs(terrain.heightAt({ x: a[0] + (b[0] - a[0]) * t, z: a[2] + (b[2] - a[2]) * t }) - low - (high - low) * t));
  return worst;
}

/**
 * Divides kerbs, pavements and lawns only where the ground is bent. Whether an edge is divided depends on this edge alone, so
 * neighbours always do the same and no gap opens. The undersides, which nobody sees, are left out.
 */
function* divide(shape: THREE.BufferGeometry, terrain: Terrain, rule: { wrong: number; edge: number }): Generator<void, THREE.BufferGeometry | null> {
  const list = attributesOf(shape);
  const { array: position, count: points } = list[0][1];
  const index = shape.index?.array;
  const count = (index?.length ?? points) / 3;
  const kept = new Uint32Array(count * 3);
  let still = 0, steps = 0;
  const added: Corner[] = [];
  const half = (a: Corner, b: Corner) => a.map((v, k) => (v + b[k]) / 2);
  for (let n = 0; n < count; n++) {
    if (++steps % STEP === 0) yield;
    const corners = [0, 1, 2].map((k) => (index ? index[3 * n + k] : 3 * n + k));
    if (corners.every((c) => position[3 * c + 1] < 0.001)) continue;
    const first = corners.map((c) => list.flatMap(([, { array, itemSize }]) => Array.from({ length: itemSize }, (_, k) => array[c * itemSize + k])));
    const open = [first];
    let isWhole = true;
    while (open.length) {
      if (++steps % STEP === 0) yield;
      const t = open.pop()!;
      // A triangle without width cannot be seen, and dividing it would never end.
      if (widthOf(t) < NARROW) {
        if (isWhole) for (const c of corners) kept[still++] = c;
        else added.push(...t);
        continue;
      }
      // The longest bent edge first. Any other order would make ever thinner triangles.
      let edge = -1, longest = rule.edge;
      for (let k = 0; k < 3; k++) {
        const [a, b] = [t[k], t[(k + 1) % 3]];
        const long = Math.hypot(a[0] - b[0], a[2] - b[2]);
        if (long > longest && gap(terrain, a, b) > rule.wrong) [edge, longest] = [k, long];
      }
      if (edge < 0) {
        if (isWhole) for (const c of corners) kept[still++] = c;
        else added.push(...t);
        continue;
      }
      isWhole = false;
      const [a, b, c] = [t[edge], t[(edge + 1) % 3], t[(edge + 2) % 3]], middle = half(a, b);
      open.push([a, middle, c], [middle, b, c]);
    }
  }
  return added.length || still < count * 3 ? shapeFrom(list, kept.subarray(0, still), added) : null;
}

/** Cuts the triangles of a shape along the lines at which the ground bends, in small steps. Returns null when there is nothing to cut. */
function* follow(shape: THREE.BufferGeometry, terrain: Terrain): Generator<void, THREE.BufferGeometry | null> {
  const { x, z, cell } = terrain.file;
  const list = attributesOf(shape);
  const { array: position, count: points } = list[0][1];
  const index = shape.index?.array;
  const count = (index?.length ?? points) / 3;
  const kept = new Uint32Array(count * 3);
  let still = 0, cuts = 0;
  const added: Corner[] = [];
  for (let n = 0; n < count; n++) {
    const corners = [0, 1, 2].map((k) => (index ? index[3 * n + k] : 3 * n + k));
    const [xs, ys, zs] = [0, 1, 2].map((axis) => corners.map((c) => position[3 * c + axis]));
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    if (Math.max(...ys) > FLAT || !terrain.touches(left, right, top, bottom)) {
      for (const c of corners) kept[still++] = c;
      continue;
    }
    let parts = [corners.map((c) => list.flatMap(([, { array, itemSize }]) => Array.from({ length: itemSize }, (_, k) => array[c * itemSize + k])))];
    // Lines from north to south, from west to east, and through the cells from the north-east to the south-west
    const lines: ((c: Corner) => number)[] = [(c) => (c[0] - x) / cell, (c) => (c[2] - z) / cell, (c) => (c[0] - x + c[2] - z) / cell];
    for (const [k, line] of lines.entries()) {
      const next: Corner[][] = [];
      for (const part of parts) {
        const at = part.map(line);
        const most = (terrain.file.count - 1) * (k === 2 ? 2 : 1);
        let rest = [part];
        for (let m = Math.max(0, Math.ceil(Math.min(...at) + 1e-6)); m <= Math.min(most, Math.max(...at) - 1e-6); m++) {
          const behind: Corner[][] = [];
          for (const piece of rest) for (const t of cut(piece, (c) => line(c) - m)) (Math.max(...t.map(line)) <= m + 1e-5 ? next : behind).push(t);
          rest = behind;
          if (++cuts % STEP === 0) yield;
        }
        next.push(...rest);
      }
      parts = next;
    }
    if (parts.length === 1) for (const c of corners) kept[still++] = c;
    else for (const t of parts) added.push(...t);
  }
  return added.length ? shapeFrom(list, kept.subarray(0, still), added) : null;
}

/** Lets everything that lies on the ground bend with the hills. What stands on it needs nothing. */
export function* layOnHills(root: THREE.Object3D, terrain: Terrain | undefined): Generator<void> {
  if (!terrain) return;
  const found: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) found.push(o);
  });
  const place = new THREE.Matrix4(), box = new THREE.Box3();
  for (const mesh of found) {
    yield;
    if (!(mesh instanceof THREE.InstancedMesh)) {
      mesh.geometry.computeBoundingBox();
      const { min, max } = mesh.geometry.boundingBox!;
      // Walls and signs only touch the ground.
      if (max.y > 0.3 || !terrain.touches(min.x, max.x, min.z, max.z)) continue;
      mesh.geometry = (yield* max.y > FLAT ? divide(mesh.geometry, terrain, max.y > LAWN.from ? LAWN : PAVED) : follow(mesh.geometry, terrain)) ?? mesh.geometry;
      continue;
    }
    const { geometry } = mesh;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (geometry.boundingBox!.max.y - geometry.boundingBox!.min.y > FLAT) continue;
    const bent: THREE.BufferGeometry[] = [];
    for (let n = 0; n < mesh.count; n++) {
      mesh.getMatrixAt(n, place);
      box.copy(geometry.boundingBox!).applyMatrix4(place);
      const { min, max } = box;
      if (max.y - min.y > FLAT || !terrain.touches(min.x, max.x, min.z, max.z) || !isBent(terrain, min, max)) continue;
      const shape = yield* follow(geometry.clone().applyMatrix4(place), terrain);
      if (!shape) continue;
      bent.push(shape);
      mesh.setMatrixAt(n, new THREE.Matrix4().makeScale(0, 0, 0).setPosition((min.x + max.x) / 2, 0, (min.z + max.z) / 2));
    }
    if (!bent.length) continue;
    const copy = merged(bent, mesh.material as THREE.Material, mesh.castShadow);
    copy.receiveShadow = mesh.receiveShadow;
    copy.renderOrder = mesh.renderOrder;
    copy.layers.mask = mesh.layers.mask;
    mesh.parent!.add(copy);
  }
}

/** Is the ground below this box so bent that something flat would be below it? */
function isBent(terrain: Terrain, min: THREE.Vector3, max: THREE.Vector3) {
  const at = (x: number, z: number) => terrain.heightAt({ x: min.x + (max.x - min.x) * x, z: min.z + (max.z - min.z) * z });
  const middle = at(0.5, 0.5);
  return [[0, 0, 1, 1], [1, 0, 0, 1], [0.5, 0, 0.5, 1], [0, 0.5, 1, 0.5]].some(([a, b, c, d]) => Math.abs(middle - (at(a, b) + at(c, d)) / 2) > HIDDEN);
}

/** The road surface below everything: one plate with a hole for the hills, and in the hole all triangles of the ground */
export function groundPlates(terrain: Terrain, left: number, right: number, top: number, bottom: number) {
  const { x, z, cell, count } = terrain.file;
  const end = terrain.size;
  const position: number[] = [], index: number[] = [];
  const plate = (x0: number, x1: number, z0: number, z1: number) => {
    const k = position.length / 3;
    position.push(x0, 0, z0, x1, 0, z0, x0, 0, z1, x1, 0, z1);
    index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
  };
  plate(left, right, top, z);
  plate(left, right, z + end, bottom);
  plate(left, x, z, z + end);
  plate(x + end, right, z, z + end);
  const first = position.length / 3;
  for (let j = 0; j < count; j++) for (let i = 0; i < count; i++) {
    position.push(x + i * cell, 0, z + j * cell);
    if (!i || !j) continue;
    const d = first + j * count + i, [a, b, c] = [d - count - 1, d - count, d - 1];
    index.push(a, c, b, b, c, d);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, k) => Number(k % 3 === 1)), 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
  shape.setIndex(index);
  return shape;
}

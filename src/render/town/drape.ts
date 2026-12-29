import * as THREE from 'three/webgpu';
import { DROP, KERB_WIDE, lengthOf, PAVEMENT_TOP, RAMP, seenAlong, type Kerb, type Point, type Raised, type RaisedJunction, type Relief } from '../../core/town';
import { merged } from '../geometry';
import { once } from '../once';
import { groundMaterial } from '../surfaces/groundMaterial';
import { surface } from '../surfaces/library';
import { flatShape, junctionFaces } from './cobbles';
import type { Part } from './part';

/** Lower than this above the road, something lies on it: paint, tracks, stones. In metres. */
const FLAT = 0.05;
export type Corner = number[];

type Attributes = [name: string, attribute: THREE.BufferAttribute][];
/** The place first: the first three numbers of a corner are always x, y and z. */
export const attributesOf = (shape: THREE.BufferGeometry): Attributes =>
  Object.entries(shape.attributes as Record<string, THREE.BufferAttribute>).sort(([a], [b]) => Number(b === 'position') - Number(a === 'position'));

/** A shape from the corners `kept` of another one and some new corners, which are rows of numbers with all attributes */
export function shapeFrom(list: Attributes, kept: Uint32Array, added: readonly Corner[]) {
  const shape = new THREE.BufferGeometry();
  let at = 0;
  for (const [name, { array, itemSize, normalized }] of list) {
    const data = new (array.constructor as Float32ArrayConstructor)((kept.length + added.length) * itemSize);
    let n = 0;
    for (const corner of kept) for (let k = 0; k < itemSize; k++) data[n++] = array[corner * itemSize + k];
    for (const corner of added) for (let k = 0; k < itemSize; k++) data[n++] = corner[at + k];
    shape.setAttribute(name, new THREE.BufferAttribute(data, itemSize, normalized));
    at += itemSize;
  }
  return shape;
}

/** Cuts a triangle where `side` is zero; both parts together are the same surface. */
export function cut(triangle: Corner[], side: (c: Corner) => number): Corner[][] {
  const far = triangle.map(side);
  if (far.every((d) => d >= -1e-5) || far.every((d) => d <= 1e-5)) return [triangle];
  const [front, back]: [Corner[], Corner[]] = [[], []];
  for (let k = 0; k < 3; k++) {
    const [a, b, da, db] = [triangle[k], triangle[(k + 1) % 3], far[k], far[(k + 1) % 3]];
    if (da >= 0) front.push(a);
    if (da <= 0) back.push(a);
    if (da * db < 0) {
      const middle = a.map((v, n) => v + ((b[n] - v) * da) / (da - db));
      front.push(middle);
      back.push(middle);
    }
  }
  return [front, back].flatMap((ring) => ring.slice(2).map((c, k) => [ring[0], ring[k + 1], c]));
}

/** Something flat that was tilted looks in its new direction. The normal follows the place in each corner. */
function turnUp(triangle: Corner[], normalAt: number) {
  const [a, b, c] = triangle.map((t) => new THREE.Vector3(t[0], t[1], t[2]));
  const n = b.sub(a).cross(c.sub(a)).normalize();
  if (n.y < 0) n.negate();
  if (n.y > 0.5) for (const t of triangle) [t[normalAt], t[normalAt + 1], t[normalAt + 2]] = [n.x, n.y, n.z];
}

const pointOf = (c: Corner): Point => ({ x: c[0], z: c[2] });
const centreOf = (triangle: Corner[]): Point => ({ x: (triangle[0][0] + triangle[1][0] + triangle[2][0]) / 3, z: (triangle[0][2] + triangle[1][2] + triangle[2][2]) / 3 });

/** The lines along which the ground bends, in the directions of a place: `s` ahead, `r` to the right */
interface Zone {
  at: Point & { sin: number; cos: number };
  /** The box with everything that changes */
  s: [number, number];
  r: [number, number];
  cuts: { s: number[]; r: number[] };
  /** Heights of flat things to which this happens */
  level: [number, number];
}

const NONE: readonly Zone[] = [];
/** The zones that a triangle reaches; `corners` are its three numbers in the list of places. */
function touching(position: ArrayLike<number>, corners: readonly [number, number, number], zones: readonly Zone[], isLand: boolean): readonly Zone[] {
  const [y0, y1, y2] = [position[3 * corners[0] + 1], position[3 * corners[1] + 1], position[3 * corners[2] + 1]];
  const low = Math.min(y0, y1, y2), high = Math.max(y0, y1, y2);
  let found = NONE;
  for (const zone of zones) {
    if (isLand ? high < 0.01 : low < zone.level[0] || high > zone.level[1]) continue;
    const { x, z, sin, cos } = zone.at;
    let s0 = Infinity, s1 = -Infinity, r0 = Infinity, r1 = -Infinity;
    for (const corner of corners) {
      const dx = position[3 * corner] - x, dz = position[3 * corner + 2] - z;
      const s = dx * sin - dz * cos, r = dx * cos + dz * sin;
      s0 = Math.min(s0, s);
      s1 = Math.max(s1, s);
      r0 = Math.min(r0, r);
      r1 = Math.max(r1, r);
    }
    if (s1 > zone.s[0] && s0 < zone.s[1] && r1 > zone.r[0] && r0 < zone.r[1]) found = [...found, zone];
  }
  return found;
}

/** The shape with its ground changed, or null where nothing changes. Only the triangles in a zone are taken apart. */
function change(shape: THREE.BufferGeometry, zones: readonly Zone[], relief: Relief, isLand = false) {
  const list = attributesOf(shape);
  const { array: position, count: points } = list[0][1];
  const index = shape.index?.array;
  const count = (index?.length ?? points) / 3;
  const kept = new Uint32Array(count * 3);
  let still = 0;
  const added: Corner[] = [];
  const before = list.findIndex(([name]) => name === 'normal');
  const normalAt = before < 0 ? -1 : list.slice(0, before).reduce((sum, [, { itemSize }]) => sum + itemSize, 0);
  const cornerOf = (k: number) => {
    const corner: Corner = [];
    for (const [, { array, itemSize }] of list) for (let n = 0; n < itemSize; n++) corner.push(array[k * itemSize + n]);
    return corner;
  };
  for (let n = 0; n < count; n++) {
    const corners: [number, number, number] = index ? [index[3 * n], index[3 * n + 1], index[3 * n + 2]] : [3 * n, 3 * n + 1, 3 * n + 2];
    const touched = touching(position, corners, zones, isLand);
    if (!touched.length) {
      for (const corner of corners) kept[still++] = corner;
      continue;
    }
    let parts = [corners.map(cornerOf)];
    for (const zone of touched) {
      for (const at of zone.cuts.s) parts = parts.flatMap((t) => cut(t, (c) => seenAlong(zone.at, pointOf(c)).s - at));
      for (const at of zone.cuts.r) parts = parts.flatMap((t) => cut(t, (c) => seenAlong(zone.at, pointOf(c)).r - at));
    }
    for (const part of parts) {
      // Neighbours share the corners of the source.
      const t = part.map((c) => [...c]);
      const middle = centreOf(t);
      let isMoved = false;
      if (!isLand && Math.max(...t.map((c) => c[1])) < FLAT) {
        isMoved = relief.roadAt(middle) > 0;
        if (isMoved) for (const c of t) c[1] += relief.roadAt(pointOf(c));
      } else {
        isMoved = relief.kerbShare(middle) < 1;
        if (isMoved) for (const c of t) c[1] = isLand ? c[1] * relief.kerbShare(pointOf(c)) : c[1] - PAVEMENT_TOP * (1 - relief.kerbShare(pointOf(c)));
      }
      if (isMoved && normalAt >= 0) turnUp(t, normalAt);
      added.push(...t);
    }
  }
  return added.length ? shapeFrom(list, kept.subarray(0, still), added) : null;
}

const both = (list: readonly number[]) => [...new Set(list.flatMap((v) => [v, -v]))];

/** The road goes up here, from kerb to kerb. */
const raising = (at: Raised): Zone => ({
  at, s: [-lengthOf(at), lengthOf(at)], r: [-at.road.half, at.road.half],
  cuts: { s: both(at.profile.map(([s]) => s)), r: [-at.road.half, at.road.half] }, level: [-1, FLAT],
});
/** A raised junction bends at the ramp of each street. */
const raisingAll = ({ node, arms }: RaisedJunction): Zone[] => arms.map((arm) => ({
  at: arm, s: [-2 * node.reach, RAMP.long], r: [-arm.half - node.reach, arm.half + node.reach],
  cuts: { s: [0, RAMP.long], r: [-arm.half, arm.half] }, level: [-1, FLAT],
}));

/** Kerb and pavement go down here. Slopes that meet are bent, so they get some more lines. */
const lowering = (at: Kerb): Zone => ({
  at, s: [-DROP.half - DROP.flare, DROP.half + DROP.flare], r: [-0.4, KERB_WIDE + DROP.deep],
  cuts: { s: both([DROP.half, DROP.half + DROP.flare / 2, DROP.half + DROP.flare]), r: [0, KERB_WIDE, KERB_WIDE + DROP.deep / 2, KERB_WIDE + DROP.deep] }, level: [FLAT, 0.2],
});

const RADIUS = 6;
/** What lies within the box of a shape */
function near<T extends Point>(shape: THREE.BufferGeometry, find: (p: Point, radius: number) => Iterable<T>) {
  if (!shape.boundingBox) shape.computeBoundingBox();
  const { min, max } = shape.boundingBox!;
  return [...find({ x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 }, Math.max(max.x - min.x, max.z - min.z) / 2 + RADIUS)]
    .filter((p) => p.x > min.x - RADIUS && p.x < max.x + RADIUS && p.z > min.z - RADIUS && p.z < max.z + RADIUS);
}

/** Lowers kerb and pavement in a piece of land where people cross. */
export function lowerKerbs(shape: THREE.BufferGeometry, relief: Relief | undefined) {
  if (!relief?.kerbs.length) return shape;
  const kerbs = near(shape, (p, radius) => relief.kerbsNear(p, radius));
  return (kerbs.length && change(shape, kerbs.map(lowering), relief, true)) || shape;
}

/** The surface of the raised parts themselves. ESTIMATE: the map does not say what they are made of. Most are paved with blocks, so that a driver sees them. */
function addRaised(scene: THREE.Object3D, { owns, nodes }: Part, raised: readonly Raised[], junctions: readonly RaisedJunction[]) {
  const shapes: THREE.BufferGeometry[] = [];
  for (const at of raised) {
    if (owns && !owns(at.road, at.metres)) continue;
    const { half } = at.road;
    const lines = [...at.profile.map(([s, y]) => [-s, y]).reverse(), ...at.profile.slice(1)];
    const position: number[] = [], normal: number[] = [], place: number[] = [], across: number[] = [], index: number[] = [];
    for (let k = 1; k < lines.length; k++) {
      const [[a, low], [b, high]] = [lines[k - 1], lines[k]];
      if (b - a < 1e-6) continue;
      const long = Math.hypot(b - a, high - low);
      const first = position.length / 3;
      for (const [s, y] of [[a, low], [b, high]]) for (const r of [-half, half]) {
        position.push(at.x + s * at.sin + r * at.cos, y, at.z - s * at.cos + r * at.sin);
        normal.push((-(high - low) / long) * at.sin, (b - a) / long, ((high - low) / long) * at.cos);
        place.push(r, s);
        across.push(at.cos, at.sin);
      }
      index.push(first, first + 1, first + 2, first + 1, first + 3, first + 2);
    }
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    shape.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    shape.setAttribute('place', new THREE.Float32BufferAttribute(place, 2));
    shape.setAttribute('across', new THREE.Float32BufferAttribute(across, 2));
    shape.setIndex(index);
    shapes.push(shape);
  }
  const own = junctions.filter(({ node }) => nodes.includes(node));
  const tops = own.flatMap(({ node, arms }) => [
    flatShape(junctionFaces(node, RAMP.high)),
    ...arms.map((arm) => {
      const spot = (s: number, r: number, y: number) => ({ x: arm.x + s * arm.sin + r * arm.cos, z: arm.z - s * arm.cos + r * arm.sin, y, right: r, along: s, across: { x: arm.cos, z: arm.sin } });
      return flatShape([[spot(0, -arm.half, RAMP.high), spot(0, arm.half, RAMP.high), spot(RAMP.long, arm.half, 0), spot(RAMP.long, -arm.half, 0)]]);
    }),
  ]);
  for (const list of [shapes, tops]) {
    if (!list.length) continue;
    const mesh = merged(list, once('raised road', () => groundMaterial(surface('blocks'), { puddles: 0.9, isAlong: true, tint: '#c9b5a8' })), false);
    mesh.name = 'raised road';
    scene.add(mesh);
  }
}

/** Lays everything on the ground as it is there: paint, tracks and stones bend with the ramps of a raised road, and plates and posts at a lowered kerb go down. */
export function* drape(root: THREE.Object3D, part: Part, centre: Point, radius: number): Generator<void> {
  const { relief } = part.town;
  if (!relief) return;
  const raised = [...relief.raisedNear(centre, radius)];
  const junctions = [...relief.junctionsNear(centre, radius)];
  const zones = [...raised.map(raising), ...junctions.flatMap(raisingAll), ...[...relief.kerbsNear(centre, radius)].map(lowering)];
  if (!zones.length) return;
  const found: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && !o.userData.isLand) found.push(o);
  });
  const place = new THREE.Matrix4(), box = new THREE.Box3();
  for (const mesh of found) {
    // In small steps, so that the picture does not stop while driving
    yield;
    if (!(mesh instanceof THREE.InstancedMesh)) {
      const shape = change(mesh.geometry, zones, relief);
      if (shape) mesh.geometry = shape;
      continue;
    }
    const { geometry } = mesh;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bent: THREE.BufferGeometry[] = [];
    let isChanged = false;
    for (let n = 0; n < mesh.count; n++) {
      mesh.getMatrixAt(n, place);
      const { x, z } = new THREE.Vector3().setFromMatrixPosition(place);
      const close = zones.filter(({ at }) => Math.hypot(x - at.x, z - at.z) < 24);
      if (!close.length) continue;
      box.copy(geometry.boundingBox!).applyMatrix4(place);
      if (box.max.y - box.min.y > FLAT) {
        // Something that stands there, or hangs on what stands there
        const up = relief.lift({ x, z });
        if (up) mesh.setMatrixAt(n, place.setPosition(x, place.elements[13] + up, z));
        isChanged ||= !!up;
        continue;
      }
      const shape = change(geometry.clone().applyMatrix4(place), close, relief);
      if (!shape) continue;
      bent.push(shape);
      mesh.setMatrixAt(n, place.makeScale(0, 0, 0).setPosition(x, 0, z));
    }
    if (isChanged || bent.length) mesh.computeBoundingSphere();
    if (!bent.length) continue;
    const copy = merged(bent, mesh.material as THREE.Material, mesh.castShadow);
    copy.receiveShadow = mesh.receiveShadow;
    copy.renderOrder = mesh.renderOrder;
    copy.layers.mask = mesh.layers.mask;
    mesh.parent!.add(copy);
  }
  addRaised(root, part, raised, junctions);
}

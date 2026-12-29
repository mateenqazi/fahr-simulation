import * as THREE from 'three/webgpu';
import { attribute, float, min, mix, smoothstep } from 'three/tsl';
import { aroundHole, CORNER, cutOut, islandOf, lawnOf, outline, Path, turnBetween, type Box, type Face, type Node, type Point, type Road, type Town } from '../../core/town';
import { LIVE } from '../conditions';
import { merged } from '../geometry';
import { once } from '../once';
import { groundMaterial } from '../surfaces/groundMaterial';
import { surface } from '../surfaces/library';
import { addCobbles, prepareCobbles } from './cobbles';
import { groundPlates } from './hills';
import type { LandMap } from './LandMap';
import { lowerKerbs } from './drape';
import { parkingMaterials } from './parkingBays';
import type { Part } from './part';

/** The land around the town goes on for so many metres. */
const FAR = 500;
const KERB = 0.2;

/** Flat land from one line to the next one, which is farther away from the roads, or without a next one all the rest. */
function slab(face: Face, { middle, size }: Town, line: Point[], next: Point[] | null, top: number) {
  const vectors = (points: Point[]) => points.map((p) => new THREE.Vector2(p.x, p.z));
  const far = size / 2 + FAR;
  const world = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => new THREE.Vector2(middle.x + x * far, middle.z + z * far));
  const inner = next && vectors(next);
  // Around the town, the lines farther away from the roads are the longer ones.
  const [border, hole] = face.isOutside ? [inner ?? world, vectors(line)] : [vectors(line), inner];
  const shape = new THREE.Shape(border);
  if (hole) shape.holes.push(new THREE.Path(hole));
  return new THREE.ExtrudeGeometry(shape, { depth: top, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, top, 0);
}

/** The island of a roundabout: a kerb around it, and grass inside of the kerb */
function islandSlab(node: Node, inside: number, hole: number | null, top: number) {
  const line = (metres: number) => islandOf(node, node.round!, metres).map((p) => new THREE.Vector2(p.x, p.z));
  const shape = new THREE.Shape(line(inside));
  if (hole !== null) shape.holes.push(new THREE.Path(line(hole)));
  return new THREE.ExtrudeGeometry(shape, { depth: top, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, top, 0);
}

/** The tracks around an island, as a road that ends where it begins */
function ringBand(node: Node) {
  const { radius, outer } = node.round!;
  const line = islandOf(node, { ...node.round!, inner: radius });
  const path = new Path([...line, line[0]]);
  return bandOn(path, 0, path.length, line.length, outer - radius, [[0], [0]], line);
}

/** A band on a whole road. `side` tells the material how far a point is from the centre line. */
function band(road: Road, owns?: Part['owns']) {
  const { path, links, half, oneway } = road;
  // The middle of the lanes on each half of the road; beside a cycle lane they are nearer to the centre line.
  const [there, back] = links.map((link) => link.lanes);
  const halves = [oneway ? there : back.map((right) => -right), there];
  // Where no road goes on behind the junction, the tracks go on to the kerb.
  const beyond = links.map(({ arrival, to }) => (to.round ? -to.round.outer : to.arms.some((arm) => turnBetween(arrival.heading, arm.heading) === 'straight') ? 0 : half));
  const [start, end] = [-beyond[1], path.length + beyond[0]];
  // The pieces of a straight road only matter where it goes through several squares.
  const isWhole = !owns || [0, 0.25, 0.5, 0.75, 1].every((share) => owns(road, path.length * share)) && path.length < 80;
  const pieces = path.points.length === 2 ? (isWhole ? 1 : Math.ceil(path.length / 20)) : Math.ceil(path.length / 3);
  return bandOn(path, start, end, pieces, half, halves, undefined, isWhole ? undefined : (s) => owns(road, s));
}

/** With `ring`, the points of a closed line are given, so that its two ends fit together exactly. */
function bandOn(path: Path, start: number, end: number, pieces: number, half: number, halves: (readonly number[])[], ring?: readonly Point[], owns?: (s: number) => boolean) {
  const position: number[] = [];
  const side: number[] = [];
  const lanes: number[] = [];
  const edge: number[] = [];
  const index: number[] = [];
  for (let k = 0; k <= pieces; k++) {
    for (const [n, right] of [-half, 0, 0, half].entries()) {
      const p = ring ? besideRing(ring, k % ring.length, right) : path.beside(start + ((end - start) * k) / pieces, right);
      const [first, second = first] = halves[n >> 1];
      position.push(p.x, 0.003, p.z);
      side.push(right);
      lanes.push(first, second);
      edge.push(half);
    }
    if (k && (!owns || owns(start + ((end - start) * (k - 0.5)) / pieces))) for (const n of [4 * k, 4 * k + 2]) index.push(n - 4, n, n - 3, n - 3, n, n + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('side', new THREE.Float32BufferAttribute(side, 1));
  g.setAttribute('lanes', new THREE.Float32BufferAttribute(lanes, 2));
  g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
  g.setIndex(index);
  // The points of pieces in other squares are not needed.
  return owns ? g.toNonIndexed() : g;
}

/** A place beside a point of a circle */
function besideRing(ring: readonly Point[], k: number, right: number): Point {
  const i = k + Math.floor(ring.length / 2);
  const a = ring[i % ring.length], b = ring[(i + ring.length % 2) % ring.length];
  const opposite = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  const across = { x: ring[k].x - opposite.x, z: ring[k].z - opposite.z };
  const long = Math.hypot(across.x, across.z);
  return { x: ring[k].x + (across.x / long) * right, z: ring[k].z + (across.z / long) * right };
}

/** Darker tracks where the wheels of the cars roll */
function trackMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({
    color: '#000000', transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const side = attribute<'float'>('side', 'float');
  const fromCentre = side.abs();
  const lanes = attribute<'vec2'>('lanes', 'vec2');
  const edge = attribute<'float'>('edge', 'float');
  const wheel = min(side.sub(lanes.x).abs(), side.sub(lanes.y).abs()).sub(0.75).abs();
  // From the edge of the track to its middle
  const track = float(1).sub(smoothstep(0.05, 0.55, wheel)).mul(float(1).sub(smoothstep(edge.sub(0.4), edge, fromCentre)));
  // In snow, the wheels bring the wet road back.
  material.opacityNode = track.mul(mix(float(0.17), float(0.55), LIVE.snow));
  return material;
}

/** The road surface below everything */
export function addAsphalt(scene: THREE.Object3D, { middle, size, tags, terrain }: Town) {
  const half = size / 2 + 10;
  const road = new THREE.Mesh(
    terrain ? groundPlates(terrain, middle.x - half, middle.x + half, middle.z - half, middle.z + half) : new THREE.PlaneGeometry(size + 20, size + 20).rotateX(-Math.PI / 2).translate(middle.x, 0, middle.z),
    groundMaterial(surface('asphalt'), { puddles: 1 }),
  );
  road.receiveShadow = true;
  scene.add(road);
  if (tags) prepareCobbles(scene, middle, parkingMaterials());
}

/** Stones where the map has them, and the tracks of the wheels on all roads */
export function addTracks(scene: THREE.Object3D, part: Part) {
  const { roads, nodes, owns } = part;
  addCobbles(scene, part);
  const bands = roads.map((road) => band(road, owns)).filter((shape) => shape.getAttribute('position').count);
  bands.push(...nodes.filter((n) => n.round).map(ringBand));
  if (!bands.length) return;
  const tracks = merged(bands, once('tracks', trackMaterial), false);
  tracks.receiveShadow = false;
  // Below all other things that lie on the road
  tracks.renderOrder = -1;
  scene.add(tracks);
}

/** Removes the walls along the border of a square. The land goes on behind it, and on a road they would stand like a kerb. */
export function withoutCuts(shape: THREE.BufferGeometry, [x0, x1, z0, z1]: Box) {
  const position = shape.getAttribute('position');
  const kept: number[] = [];
  const lieOn = (first: number, get: (k: number) => number, border: number) => [0, 1, 2].every((n) => Math.abs(get(first + n) - border) < 0.01);
  for (let k = 0; k < position.count; k += 3) {
    const x = (n: number) => position.getX(n);
    const z = (n: number) => position.getZ(n);
    if (lieOn(k, x, x0) || lieOn(k, x, x1) || lieOn(k, z, z0) || lieOn(k, z, z1)) continue;
    kept.push(k, k + 1, k + 2);
  }
  for (const [name, { array, itemSize }] of Object.entries(shape.attributes as Record<string, THREE.BufferAttribute>))
    shape.setAttribute(name, new THREE.Float32BufferAttribute(kept.flatMap((k) => Array.from(array.slice(k * itemSize, (k + 1) * itemSize))), itemSize));
  shape.clearGroups();
  return shape;
}

/** The land between the roads: kerb, pavement and lawn. They lie side by side: one above the other, they would flicker from far away. */
export class LandShapes {
  private readonly layers: { top: number; material: THREE.Material; slabs: THREE.BufferGeometry[] }[];

  constructor(private readonly town: Town, map?: LandMap) {
    this.layers = [
      { top: 0.12, material: once('kerb', () => groundMaterial(surface('plaster'), { tint: '#8f8d87', puddles: 0.2 })), slabs: [] },
      { top: 0.125, material: once('paving', () => groundMaterial(surface('paving'), { puddles: 0.6 })), slabs: [] },
      { top: 0.14, material: once('lawn', () => groundMaterial(surface('grass'), { land: map?.node })), slabs: [] },
    ];
  }

  /** Works in small steps, so that the picture does not stop while driving. */
  *add(face: Face): Generator<void> {
    const paving = outline(face, KERB, CORNER - KERB);
    const lines = [outline(face, 0, CORNER), paving, lawnOf(face, paving)];
    for (const [k, { top, slabs }] of this.layers.entries()) {
      yield;
      if (lines[k]) slabs.push(slab(face, this.town, lines[k], lines[k + 1] ?? null, top));
    }
  }

  /** The islands of the roundabouts lie on the road like all other land. */
  addIslands(nodes: readonly Node[]) {
    const [kerb, , lawn] = this.layers;
    for (const node of nodes) {
      if (!node.round) continue;
      kerb.slabs.push(islandSlab(node, 0, KERB, kerb.top));
      lawn.slabs.push(islandSlab(node, KERB, null, lawn.top));
    }
  }

  /** The part of wide land in one square */
  *addWide(land: WideLand, box: Box): Generator<void> {
    for (const [k, { top, slabs }] of this.layers.entries()) {
      yield;
      const line = cutOut(land[k], box);
      if (line.length < 3) continue;
      const shape = new THREE.Shape(line.map((p) => new THREE.Vector2(p.x, p.z)));
      slabs.push(withoutCuts(new THREE.ExtrudeGeometry(shape, { depth: top, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, top, 0), box));
    }
  }

  *build(scene: THREE.Object3D): Generator<void> {
    for (const [k, { material, slabs }] of this.layers.entries()) {
      if (slabs.length) {
        // The lawn begins behind the slope of a lowered kerb.
        const shapes: THREE.BufferGeometry[] = [];
        for (const slab of slabs) {
          const shape = k < 2 ? lowerKerbs(slab, this.town.relief) : slab;
          shapes.push(shape);
          if (shape !== slab) yield;
        }
        const land = merged(shapes, material, false);
        land.userData.isLand = true;
        scene.add(land);
      }
      yield;
    }
  }
}

/** Land that is too wide for one square: the lines around its kerb, pavement and lawn */
export type WideLand = Point[][];

export function wideLand(face: Face, { middle, size }: Town): WideLand {
  const paving = outline(face, KERB, CORNER - KERB);
  const [kerb, lawn] = [outline(face, 0, CORNER), lawnOf(face, paving) ?? paving];
  if (!face.isOutside) return [aroundHole(kerb, paving), aroundHole(paving, lawn), lawn];
  // Around the city, the line begins in the east, where the way from the edge of the world to it is free.
  const east = lawn.reduce((a, b) => (b.x > a.x ? b : a));
  const far = size / 2 + FAR;
  const [left, right, top, bottom] = [middle.x - far, middle.x + far, middle.z - far, middle.z + far];
  const world = [{ x: right, z: east.z }, { x: right, z: bottom }, { x: left, z: bottom }, { x: left, z: top }, { x: right, z: top }];
  return [aroundHole(paving, kerb), aroundHole(lawn, paving), aroundHole(world, lawn)];
}

import * as THREE from 'three/webgpu';
import type { Node, Path, Point, RoadSurface } from '../../core/town';
import { instanced, merged } from '../geometry';
import { matt } from '../materials';
import { once, onceShape } from '../once';
import { groundMaterial } from '../surfaces/groundMaterial';
import { surface } from '../surfaces/library';
import type { Part } from './part';

/** Just above the asphalt, and below the tracks of the wheels, the covers and the paint */
const HEIGHT = 0.002;
/** Metres of a piece on straight and on bent roads. Each square draws its own pieces. */
const PIECE = { straight: 10, bent: 1.5 };
/** Width of the row of stones where the surface changes */
const EDGE = 0.24;

/** Surfaces with their own picture. Gravel is too rare for one: it stays asphalt to the eye. */
const PAVED = {
  sett: () => groundMaterial(surface('sett'), { puddles: 0.9, isAlong: true, tint: '#f4f1ec' }),
  cobble: () => groundMaterial(surface('cobble'), { puddles: 0.9, isAlong: true, tint: '#f4f1ec' }),
  paving: () => groundMaterial(surface('blocks'), { puddles: 0.9, isAlong: true }),
  concrete: () => groundMaterial(surface('plaster'), { puddles: 0.9, isAlong: true, tint: '#918f89' }),
} satisfies Partial<Record<RoadSurface, () => THREE.Material>>;
type Paved = keyof typeof PAVED;
export const hasPicture = (name: RoadSurface): name is Paved => name in PAVED;
export const pavedMaterial = (name: Paved) =>
  once(`road ${name}`, () => Object.assign(PAVED[name](), { polygonOffset: true, polygonOffsetFactor: -0.5, polygonOffsetUnits: -0.5 }));

/** Points with their place in the picture: metres to the right and along, and the direction to the right */
interface Spot extends Point {
  y: number;
  right: number;
  along: number;
  across: Point;
}

/** Flat faces between spots that all look up. Each face is a list of corners, one after the other around it. */
export function flatShape(faces: readonly (readonly Spot[])[]) {
  const lists = { position: [] as number[], normal: [] as number[], place: [] as number[], across: [] as number[], uv: [] as number[] };
  const put = ({ x, y, z, right, along, across }: Spot) => {
    lists.position.push(x, y, z);
    lists.normal.push(0, 1, 0);
    lists.place.push(right, along);
    lists.across.push(across.x, across.z);
    lists.uv.push(right, along);
  };
  for (const face of faces)
    for (let k = 2; k < face.length; k++) {
      const [a, b, c] = [face[0], face[k - 1], face[k]];
      const up = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
      if (Math.abs(up) < 1e-6) continue;
      (up > 0 ? [a, b, c] : [a, c, b]).forEach(put);
    }
  const g = new THREE.BufferGeometry();
  for (const [name, list] of Object.entries(lists)) g.setAttribute(name, new THREE.Float32BufferAttribute(list, name === 'position' || name === 'normal' ? 3 : 2));
  return g;
}

/** A spot beside a path */
export function spotOn(path: Path, along: number, right: number, y = HEIGHT): Spot {
  const { x, z, heading } = path.beside(along, right);
  return { x, z, y, right, along, across: { x: Math.cos(heading), z: Math.sin(heading) } };
}

/** The ground of a whole junction: its arms up to the edge, and the corners. The pavements lie above what is too much. */
export function junctionFaces(node: Node, y = HEIGHT): Spot[][] {
  const { heading } = node.arms[0];
  const across = { x: Math.cos(heading), z: Math.sin(heading) };
  const spot = ({ x, z }: Point): Spot => ({
    x, z, y, across, right: (x - node.x) * across.x + (z - node.z) * across.z, along: (x - node.x) * across.z - (z - node.z) * across.x,
  });
  const { round } = node;
  if (round) return [Array.from({ length: 40 }, (_, k) => spot({ x: node.x + round.outer * Math.cos((k * Math.PI) / 20), z: node.z + round.outer * Math.sin((k * Math.PI) / 20) }))];
  const arms = node.arms.map(({ out: { path, road: { half } } }) => [[0, -half], [0, half], [node.reach, half], [node.reach, -half]].map(([along, right]) => spot(path.beside(along, right))));
  return [...arms, ...node.corners.map(({ shape }) => shape.map(spot))];
}

/** Stone pavements on the roads and junctions where the map has them. All other roads show the asphalt below. */
export function addCobbles(scene: THREE.Object3D, { town, roads, nodes, owns }: Part) {
  const { tags } = town;
  if (!tags) return;
  const shapes: Partial<Record<Paved, Spot[][]>> = {};
  const add = (name: Paved, faces: Spot[][]) => (shapes[name] ??= []).push(...faces);
  const edges: THREE.Matrix4[] = [];
  for (const node of nodes) {
    const name = tags.surfaceOfNode(node)?.surface;
    if (name && hasPicture(name)) add(name, junctionFaces(node));
  }
  for (const road of roads) {
    const { path, half, links } = road;
    const ends = [links[0].from.reach, path.length - links[0].to.reach];
    const step = path.points.length === 2 ? PIECE.straight : PIECE.bent;
    for (const { from, to, surface: name } of tags.surfacesOf(road)) {
      if (!hasPicture(name)) continue;
      const [start, end] = [Math.max(from, ends[0]), Math.min(to, ends[1])];
      if (end - start < 1) continue;
      const count = Math.ceil((end - start) / step);
      for (let k = 0; k < count; k++) {
        const [a, b] = [start + ((end - start) * k) / count, start + ((end - start) * (k + 1)) / count];
        if (!owns || owns(road, (a + b) / 2)) add(name, [[spotOn(path, a, -half), spotOn(path, a, half), spotOn(path, b, half), spotOn(path, b, -half)]]);
      }
      // A row of larger stones holds the edge where another surface begins.
      for (const [s, inwards] of [[start, 1], [end, -1]] as const) {
        const node = s === ends[0] ? links[0].from : s === ends[1] ? links[0].to : null;
        const beyond = node ? tags.surfaceOfNode(node) : tags.surfaceAt(road, s - inwards * 0.5);
        if (beyond?.surface === name || (owns && !owns(road, s))) continue;
        const p = path.beside(s + (inwards * EDGE) / 2, 0);
        edges.push(new THREE.Matrix4().makeRotationY(-p.heading).scale(new THREE.Vector3(2 * half, 1, EDGE)).setPosition(p.x, 0.0045, p.z));
      }
    }
  }
  for (const [name, faces] of Object.entries(shapes) as [Paved, Spot[][]][]) scene.add(merged([flatShape(faces)], pavedMaterial(name), false));
  if (edges.length) scene.add(instanced(onceShape('flat', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), once('edge stones', () => matt('#77746e', { roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })), edges, false));
}

/**
 * Small pieces below the road that show every stone pavement once, so that its picture and its shader are ready before the
 * drive and not only when the first paved street comes.
 */
export function prepareCobbles(scene: THREE.Object3D, { x, z }: Point, more: THREE.Material[] = []) {
  const across = { x: 1, z: 0 };
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]): Spot => ({ x: x + a, z: z + b, y: -0.5, right: a, along: b, across }));
  for (const material of [...(Object.keys(PAVED) as Paved[]).map(pavedMaterial), ...more]) {
    const mesh = merged([flatShape([corners])], material, false);
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
}

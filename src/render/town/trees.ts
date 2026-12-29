import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { float, positionLocal, positionWorld, sin, texture, uv, vec3, vertexColor } from 'three/tsl';
import { isSurveyTree } from '../../core/town/inventory';
import { Grid } from '../../core/town/Grid';
import { seeded } from '../../core/random';
import { hasCycleTrack, isInside, type Land, type Point } from '../../core/town';
import { LIVE } from '../conditions';
import { instanced, painted } from '../geometry';
import { canvasTexture, matt } from '../materials';
import { once, onceShape } from '../once';
import { surface } from '../surfaces/library';
import { wallMaterial } from '../surfaces/wallMaterial';
import { eachApproach, hasRoom, isBeforeRing, isTight } from './approaches';
import { roadsideInstances } from './roadside';
import type { Part } from './part';

interface Species {
  height: number;
  /** Radius and height of the crown */
  crown: [number, number];
  /** Height of the lowest branches */
  clear: number;
  leaf: 'round' | 'lobed' | 'slim';
  leafSize: number;
  color: string;
  bark: string;
  cards: number;
}

/** Lime, maple and birch */
export const SPECIES: Species[] = [
  { height: 7.4, crown: [2, 2.7], clear: 2.7, leaf: 'round', leafSize: 0.95, color: '#7fa04c', bark: '#8d8274', cards: 330 },
  { height: 6.6, crown: [2.2, 2.2], clear: 2.6, leaf: 'lobed', leafSize: 1.05, color: '#6f9440', bark: '#7c7266', cards: 310 },
  { height: 8, crown: [1.55, 3.1], clear: 2.6, leaf: 'slim', leafSize: 0.85, color: '#93ad58', bark: '#dedbd2', cards: 330 },
];
const SHAPES_EACH = 2;

/** A twig with many leaves on a clear background. */
function twig(kind: Species['leaf']) {
  const size = 256;
  return canvasTexture(size, size, (c) => {
    const random = seeded(kind.length * 17);
    const leaf = (x: number, y: number, angle: number, long: number, light: number) => {
      c.save();
      c.translate(x, y);
      c.rotate(angle);
      c.fillStyle = `rgb(${190 * light},${200 * light},${150 * light})`;
      c.beginPath();
      if (kind === 'lobed') {
        for (let k = 0; k <= 20; k++) {
          const a = (k / 20) * Math.PI * 2;
          const r = long * (0.36 + 0.2 * Math.abs(Math.cos(a * 2.5)));
          c.lineTo(long * 0.45 + Math.cos(a) * r, Math.sin(a) * r);
        }
      } else {
        const wide = long * (kind === 'round' ? 0.46 : 0.3);
        c.moveTo(0, 0);
        c.bezierCurveTo(long * 0.25, -wide * 1.35, long * 0.8, -wide, long, 0);
        c.bezierCurveTo(long * 0.8, wide, long * 0.25, wide * 1.35, 0, 0);
      }
      c.fill();
      c.strokeStyle = `rgba(230,235,190,${0.35 * light})`;
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(long * 0.9, 0);
      c.stroke();
      c.restore();
    };
    c.strokeStyle = '#6a5a44';
    c.lineWidth = 3;
    const middle = size / 2;
    for (let branch = 0; branch < 7; branch++) {
      const angle = (branch / 7) * Math.PI * 2 + random();
      const long = 74 + random() * 26;
      const [ex, ey] = [middle + Math.cos(angle) * long, middle + Math.sin(angle) * long];
      c.beginPath();
      c.moveTo(middle, middle);
      c.lineTo(ex, ey);
      c.stroke();
      for (let k = 1; k <= 8; k++) {
        const t = k / 8;
        for (const s of [-1, 1])
          leaf(middle + (ex - middle) * t, middle + (ey - middle) * t, angle + s * (0.6 + random() * 0.6), 25 + random() * 12, 0.62 + random() * 0.38);
      }
    }
  });
}

/** A round stick from a to b. */
function stick(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, sides: number, color: string) {
  const long = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(rb, ra, long, sides, 1, true);
  const places = g.attributes.uv;
  for (let k = 0; k < places.count; k++) places.setXY(k, places.getX(k) * 0.8, places.getY(k) * long);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  return painted(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color);
}

/** Trunk, branches and leaves of one tree. */
export function growTree(s: Species, seed: number) {
  const random = seeded(seed);
  const wood: THREE.BufferGeometry[] = [];
  const middle = new THREE.Vector3(0, s.height - s.crown[1], 0);
  const trunk = [new THREE.Vector3(0, 0, 0)];
  for (let k = 1; k <= 5; k++)
    trunk.push(new THREE.Vector3((random() - 0.5) * 0.16 * k * 0.6, (k / 5) * s.height * 0.86, (random() - 0.5) * 0.16 * k * 0.6));
  const thick = (t: number) => 0.17 * (1 - t * 0.85) + (t === 0 ? 0.05 : 0);
  for (let k = 0; k < 5; k++) wood.push(stick(trunk[k], trunk[k + 1], thick(k / 5), thick((k + 1) / 5), 9, s.bark));
  const ends: THREE.Vector3[] = [];
  for (let k = 0; k < 13; k++) {
    const t = k / 13;
    const y = s.clear + t * (s.height * 0.8 - s.clear);
    const angle = k * 2.4 + random() * 0.6;
    const from = new THREE.Vector3(0, y, 0);
    const out = s.crown[0] * (0.62 + random() * 0.25) * Math.sqrt(Math.max(0.15, 1 - ((y + 0.7 - middle.y) / s.crown[1]) ** 2));
    const to = new THREE.Vector3(Math.cos(angle) * out, y + 0.45 + random() * 0.8, Math.sin(angle) * out);
    wood.push(stick(from, to, 0.055 * (1.2 - t), 0.014, 5, s.bark));
    ends.push(to);
  }

  // All leaves go straight into one geometry: hundreds of small ones that are joined later take seconds.
  const [positions, normals, places, colors] = [3, 3, 2, 3].map((size) => new Float32Array(s.cards * 4 * size));
  const index = new Uint16Array(s.cards * 6);
  const card = new THREE.PlaneGeometry(1, 1);
  const { position: corners, uv: cardPlaces } = card.attributes;
  const cardIndex = card.index!.array;
  const crown = new THREE.Vector3(s.crown[0], s.crown[1], s.crown[0]);
  const paint = new THREE.Color();
  for (let k = 0; k < s.cards; k++) {
    // Most leaves grow near the outside of the crown and around the branches.
    const dir = new THREE.Vector3(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1).normalize();
    const p = dir.multiplyScalar(0.62 + random() * 0.4).multiply(crown).add(middle);
    if (k % 3 === 0) p.lerp(ends[k % ends.length], 0.7);
    const half = (s.leafSize * (0.75 + random() * 0.5)) / 2;
    corners.setXYZ(0, -half, half, 0).setXYZ(1, half, half, 0).setXYZ(2, -half, -half, 0).setXYZ(3, half, -half, 0);
    card.rotateX(random() * Math.PI).rotateY(random() * Math.PI).translate(p.x, p.y, p.z);
    // Light falls on the crown as on one round body, not on each flat card.
    const out = p.clone().sub(middle).divide(crown);
    const inside = out.length();
    const normal = out.normalize();
    paint.set(s.color).multiplyScalar((0.42 + 0.62 * Math.min(1, inside)) * (0.85 + random() * 0.3));
    positions.set(corners.array, k * 12);
    places.set(cardPlaces.array, k * 8);
    for (let v = 0; v < 4; v++) {
      const at = (k * 4 + v) * 3;
      normals[at] = normal.x;
      normals[at + 1] = normal.y * 0.8 + 0.25;
      normals[at + 2] = normal.z;
      colors[at] = paint.r;
      colors[at + 1] = paint.g;
      colors[at + 2] = paint.b;
    }
    for (let i = 0; i < 6; i++) index[k * 6 + i] = cardIndex[i] + k * 4;
  }
  const leaves = new THREE.BufferGeometry();
  for (const [name, data, size] of [['position', positions, 3], ['normal', normals, 3], ['uv', places, 2], ['color', colors, 3]] as const) {
    leaves.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  leaves.setIndex(new THREE.BufferAttribute(index, 1));
  return { wood: mergeGeometries(wood)!, leaves };
}

function leafMaterial(kind: Species['leaf']) {
  const material = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.75 });
  const picture = texture(twig(kind), uv());
  material.colorNode = picture.rgb.mul(vertexColor().rgb).mul(LIVE.foliage).mul(1.5);
  material.opacityNode = picture.a.mul(LIVE.leafCover);
  material.alphaTest = 0.45;
  // Soft edges; hard ones flicker.
  material.alphaToCoverage = true;
  // Wind: the top moves more than the trunk.
  const sway = sin(LIVE.time.mul(1.3).add(positionWorld.x.mul(0.4)).add(positionWorld.z.mul(0.3)))
    .add(sin(LIVE.time.mul(3.1).add(positionLocal.x.mul(4)).add(positionLocal.y.mul(3))).mul(0.35));
  const amount = positionLocal.y.sub(2).max(0).mul(0.008).add(float(0.004)).mul(LIVE.wind);
  material.positionNode = positionLocal.add(vec3(sway.mul(amount), 0, sway.mul(amount).mul(0.6)));
  return material;
}

/** Metres between the trees in a forest and in a park, and how far from a street somebody can see them */
const WOODS = { forest: 9, park: 17 };
const SEEN_FROM_ROAD = 75;

type Edge = readonly [a: Point, b: Point];
/**
 * The lines of an outline that can matter for a place in this box. The outline of a forest is kilometres long; the lines
 * above, below and to the left of the box never count for `isWithin`.
 */
export const edgesFor = (ring: readonly Point[], left: number, top: number, bottom: number): Edge[] =>
  ring.map((a, k): Edge => [a, ring[(k || ring.length) - 1]])
    .filter(([a, b]) => Math.max(a.z, b.z) > top - 1 && Math.min(a.z, b.z) < bottom + 1 && Math.max(a.x, b.x) > left - 1);
/** The same answer as `isInside` for the whole outline */
export function isWithin(p: Point, edges: readonly Edge[]) {
  let inside = false;
  for (const [a, b] of edges) if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  return inside;
}

/** Places for trees in the forests and parks of a square, one row in each step */
function* woods({ town, land, seed }: Part, x0: number, z0: number, size: number): Generator<void, Point[]> {
  const random = seeded(500 + seed);
  const found: Point[] = [];
  for (const { kind, rings } of land as Land[]) {
    if (kind === 'water') continue;
    const step = WOODS[kind];
    const [xs, zs] = [rings[0].map((p) => p.x), rings[0].map((p) => p.z)];
    const [left, right] = [Math.max(x0, Math.min(...xs)), Math.min(x0 + size, Math.max(...xs))];
    const [top, bottom] = [Math.max(z0, Math.min(...zs)), Math.min(z0 + size, Math.max(...zs))];
    if (left >= right || top >= bottom) continue;
    const [border, ...islands] = rings.map((ring) => edgesFor(ring, left, top, bottom + step)).filter((edges, n) => !n || edges.length);
    for (let x = left; x < right; x += step) {
      yield;
      for (let z = top; z < bottom; z += step) {
        const p = { x: x + random() * step, z: z + random() * step };
        if (!isWithin(p, border) || islands.some((r) => isWithin(p, r))) continue;
        const { far, road } = town.network.locate(p);
        if (far > road.half + 4.5 && far < SEEN_FROM_ROAD && !town.network.roundNear(p, 4.5) && !isTight(town, { ...p, heading: 0 }, 2)) found.push(p);
      }
    }
  }
  return found;
}

/** Fill some empty residential courtyards, leaving the pavements, junctions and water clear. */
function courtyardTrees({ blocks, town, land }: Part) {
  const trees: { x: number; z: number }[] = [];
  const water = land.filter(l => l.kind === 'water');
  for (const { kind, style, outline, tower } of blocks) {
    if (kind !== 'old' || tower || style % 3 !== 0) continue;
    const i = style % outline.length;
    const a = outline[i], b = outline[(i + 1) % outline.length];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d < 7) continue;
    const x = (a.x + b.x) / 2 + (b.z - a.z) * 4.5 / d;
    const z = (a.z + b.z) / 2 - (b.x - a.x) * 4.5 / d;
    const p = { x, z, heading: 0 };
    const { far, road } = town.network.locate(p);
    if (far < road.half + 6 || town.network.junctionAt(p) || isTight(town, p, 2.65)) continue;
    if (water.some(w => isInside(p, w.rings[0])) || trees.some(t => Math.hypot(x - t.x, z - t.z) < 5)) continue;
    trees.push({ x, z });
  }
  return trees;
}

/** Distant trees share a low-poly trunk and layered crown, without transparent leaf cards. */
function distantTree() {
  const trunk = painted(new THREE.CylinderGeometry(0.1, 0.19, 4.5, 5).translate(0, 2.25, 0).toNonIndexed(), '#685343');
  const crown = (x: number, y: number, r: number, tint: string) =>
    painted(new THREE.IcosahedronGeometry(r, 0).scale(1, 1.25, 1).translate(x, y, 0), tint);
  return mergeGeometries([trunk, crown(-0.56, 4.55, 1.72, '#3e5e2e'), crown(0.58, 4.7, 1.66, '#547839'), crown(0, 5.95, 1.35, '#6c8841')])!;
}

/** Trees along the streets, in courtyards and in the woods. A forest is much work, so it comes in small steps. */
export function* addTrees(scene: THREE.Object3D, part: Part, distant?: THREE.Group): Generator<void> {
  const { town } = part;
  const random = seeded(21 + part.seed);
  const places: THREE.Matrix4[][] = SPECIES.flatMap(() => Array.from({ length: SHAPES_EACH }, () => []));
  if (!town.details) eachApproach(part, (link, at) => {
    // One street has one kind of tree.
    const quarter = Math.round(link.arrival.heading / (Math.PI / 2)) + 4;
    const species = (link.to.style + (quarter % 4)) % SPECIES.length;
    for (const along of [-30, -46, -62]) {
      if (!hasRoom(link, 5 - along) || random() < 0.3) continue;
      const size = 0.72 + random() * 0.24;
      const p = at(along + random() * 4, link.road.half + (hasCycleTrack(link) ? 2.7 : 1.6));
      if (isTight(town, p, 1.9) || !isBeforeRing(link, -along - 4)) continue;
      places[species * SHAPES_EACH + Math.floor(random() * SHAPES_EACH)].push(
        new THREE.Matrix4().makeRotationY(random() * 6).scale(new THREE.Vector3(size, size, size)).setPosition(p.x, 0.1, p.z),
      );
    }
  });
  const { squares } = town;
  const corner = part.square;
  yield;
  let trees = [...part.trees, ...courtyardTrees(part)];
  if (squares && corner) {
    const size = squares.size;
    const forest = yield* woods(part, corner.x, corner.z, size);
    if (town.details) {
      const centre = { x: corner.x + size / 2, z: corner.z + size / 2 };
      const survey = part.trees.filter(isSurveyTree);
      const positions = new Grid<Point>(8);
      for (const tree of survey) positions.add(tree, [tree]);
      const nearSurvey = (p: Point, radius: number) => [...positions.near(p, radius)].some(t => Math.hypot(p.x-t.x, p.z-t.z) <= radius);
      const osm = [...town.details.trees.near(centre, size / 2)].filter(p => !nearSurvey(p, 3));
      const mapped = [...survey, ...osm].filter(p => {
        if (p.x < corner.x || p.x >= corner.x + size || p.z < corner.z || p.z >= corner.z + size) return false;
        const { road, far, right } = town.network.locate(p);
        const track = hasCycleTrack(road.links[right >= 0 ? 0 : 1]);
        return far > road.half + (track ? 2.5 : 0.55) && !town.network.junctionAt(p) && !town.hitsBuilding(p);
      });
      // Keep procedural woodland only away from individual mapped trees.
      trees = [...mapped, ...forest.filter(p => !nearSurvey(p, 5) && ![...town.details!.trees.near(p, 5)].some(t => Math.hypot(p.x - t.x, p.z - t.z) < 5))];
    } else trees.push(...forest);
  }
  yield;
  const radii = new Map<THREE.Matrix4, number>();
  for (const p of trees) {
    const tree = isSurveyTree(p) ? p : null;
    const size = 0.85 + random() * 0.55;
    const genus = tree?.species.split(' ')[0];
    const n = genus === 'Betula' ? 2 : genus === 'Acer' || genus === 'Platanus' ? 1 :
      genus ? 0 : Math.floor(random() * SPECIES.length);
    const model = SPECIES[n];
    const width = tree?.width ? tree.width / (2 * model.crown[0]) : size;
    const height = tree?.height ? tree.height / model.height : size;
    const matrix = new THREE.Matrix4().makeRotationY(random() * 6).scale(new THREE.Vector3(width, height, width)).setPosition(p.x, 0.1, p.z);
    if (tree?.diameter) radii.set(matrix, tree.diameter / 200);
    places[n * SHAPES_EACH + Math.floor(random() * SHAPES_EACH)].push(matrix);
  }
  if (distant) {
    const tree = onceShape('distant tree', distantTree);
    const paint = once('distant foliage', () => matt('#ffffff', { vertexColors: true, roughness: 0.9 }));
    distant.add(instanced(tree, paint, places.flat(), false));
  }
  const wood = once('bark', () => wallMaterial(surface('bark'), { bumps: 1.4 }));
  for (const [n, s] of SPECIES.entries()) {
    const leaf = once(`leaf ${n}`, () => leafMaterial(s.leaf));
    for (let shape = 0; shape < SHAPES_EACH; shape++) {
      yield;
      const tree = once(`tree ${n} ${shape}`, () => growTree(s, n * 10 + shape + 1));
      const list = places[n * SHAPES_EACH + shape];
      const trunk = instanced(onceShape(`wood ${n} ${shape}`, () => tree.wood), wood, list);
      const foliage = instanced(onceShape(`leaves ${n} ${shape}`, () => tree.leaves), leaf, list);
      scene.add(trunk, foliage);
      if (part.objects) roadsideInstances(part.objects, 'tree', list, [[trunk, list], [foliage, list]], radii);
    }
  }
}

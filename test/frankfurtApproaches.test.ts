import * as THREE from 'three/webgpu';
import { expect, it, vi } from 'vitest';
import { isCycleStreet, exitsByLane, exitsOf, isAllowed, limitSigns, turnInto, type Link, type Point } from '../src/core/town';
import { once } from '../src/render/once';
import { addLaneArrows } from '../src/render/town/laneArrows';
import { addMarkings } from '../src/render/town/markings';
import type { Part } from '../src/render/town/part';
import { signFaces, type SignKind } from '../src/render/town/signFaces';
import { addSigns } from '../src/render/town/signs';
import { frankfurt } from './helpers/city';

vi.mock('../src/render/materials', async importOriginal => ({
  ...await importOriginal<typeof import('../src/render/materials')>(), canvasTexture: () => new THREE.Texture(),
}));

// Every approach of the whole city, not only those with rules from the map data
const town = frankfurt();
const { network } = town;
const part: Part = { town, nodes: network.nodes, seed: 1, roads: [], crossings: [], buildings: [], blocks: [], trees: [], barriers: [], land: [] };
const approaches = network.links.filter(l => isAllowed(l));

type Item = Point & { wide: number; long: number; heading: number };
const cell = (x: number, z: number) => Math.round(x) * 100003 + Math.round(z);
/** All things of a scene with this material, by their place */
function itemsOf(scene: THREE.Object3D, fits: (material: THREE.Material) => boolean = () => true) {
  const found = new Map<number, Item[]>();
  const [m, p, q, s] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
  for (const mesh of scene.children) {
    if (!(mesh instanceof THREE.InstancedMesh) || !fits(mesh.material as THREE.Material)) continue;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      m.decompose(p, q, s);
      const key = cell(p.x, p.z);
      found.set(key, [...(found.get(key) ?? []), { x: p.x, z: p.z, wide: s.x, long: s.z, heading: -new THREE.Euler().setFromQuaternion(q, 'YXZ').y }]);
    }
  }
  return (at: Point, far = 0.05) => [-1, 0, 1].flatMap(i => [-1, 0, 1].flatMap(j => found.get(cell(at.x + i, at.z + j)) ?? []))
    .filter(o => Math.hypot(o.x - at.x, o.z - at.z) < far);
}

const paint = new THREE.Group();
addMarkings(paint, part);
const linesAt = itemsOf(paint);
const before = ({ path, to }: Link, metres: number, right: number) => path.beside(path.length - to.reach - metres, right);
const nameOf = (l: Link) => `${l.road.name} at ${l.to.x}, ${l.to.z}`;

it('has a solid line over all lanes at each STOP and light, and a dashed one where one gives way', () => {
  const count = { solid: 0, dashed: 0, none: 0 };
  for (const link of approaches) {
    const { road: { oneway, half }, arrival: { control } } = link;
    const [left, right] = [oneway ? -half : 0, half];
    // What lies on this side of the road, from the centre line to the kerb
    const here = new Set<Item>();
    for (let r = left + 0.2; r < right; r += 0.4) linesAt(before(link, 0.4, r), 0.3).forEach(o => here.add(o));
    const pieces = [...here].filter(o => Math.cos(o.heading - before(link, 0.4, 0).heading) > 0.999);
    const covered = pieces.reduce((sum, o) => sum + o.wide, 0);
    if (control === 'stop' || control === 'light') {
      expect(pieces.length, nameOf(link)).toBe(1);
      expect(covered, nameOf(link)).toBeGreaterThan((right - left) * 0.85);
      // It touches every lane.
      for (const lane of link.lanes) expect(Math.abs(link.path.project(pieces[0]).right - lane), nameOf(link)).toBeLessThan(covered / 2);
      count.solid++;
    } else if (control === 'yield') {
      expect(pieces.length, nameOf(link)).toBeGreaterThan(oneway ? 7 : 3);
      expect(covered / (right - left), nameOf(link)).toBeGreaterThan(0.45);
      expect(covered / (right - left), nameOf(link)).toBeLessThan(0.75);
      count.dashed++;
    } else {
      expect(pieces.length, nameOf(link)).toBe(0);
      count.none++;
    }
  }
  expect(count.solid).toBeGreaterThan(2000);
  expect(count.dashed).toBeGreaterThan(700);
});

it('stands the right sign at each STOP and give way, and the signs with limits where the limit changes', () => {
  const faces = new Map<SignKind, ReturnType<typeof itemsOf>>();
  const signs = new THREE.Group();
  addSigns(signs, part);
  const at = (kind: SignKind) => {
    if (!faces.has(kind)) {
      const material = once<THREE.MeshStandardMaterial>(`sign ${kind}`, () => { throw new Error(`no sign ${kind}`); });
      faces.set(kind, itemsOf(signs, m => m === material));
    }
    return faces.get(kind)!;
  };
  for (const link of approaches) {
    const { control } = link.arrival;
    const place = before(link, 0.6, link.road.half + 0.7);
    for (const kind of ['stop', 'yield'] as const) expect(at(kind)(place).length, nameOf(link)).toBe(control === kind ? 1 : 0);
    for (const { kind, limit, along } of limitSigns(link)) {
      // The sign of a cycle street says 30 km/h already.
      if (kind === 'limit' && limit === 30 && isCycleStreet(link.road)) continue;
      const name = `${kind}${limit}` as SignKind;
      expect(signFaces[name], name).toBeDefined();
      expect(at(name)(link.path.beside(along, link.road.half + 0.7)).length, `${name} ${nameOf(link)}`).toBe(1);
    }
  }
});

it('paints on each lane the arrows of the ways that are open from it', () => {
  const scene = new THREE.Group();
  addLaneArrows(scene, part);
  const all = itemsOf(scene);
  const kinds = new Map<string, ReturnType<typeof itemsOf>>();
  const arrowsAt = (kind: string) => {
    if (!kinds.has(kind)) {
      const material = once<THREE.Material>(`lane arrow ${kind}`, () => new THREE.MeshBasicMaterial());
      kinds.set(kind, itemsOf(scene, m => m === material));
    }
    return kinds.get(kind)!;
  };
  let count = 0;
  for (const link of approaches.filter(l => !l.closed && l.arrival.control !== 'bend')) {
    const lists = exitsByLane(link);
    expect(new Set(lists.flat().map(l => l.id))).toEqual(new Set(exitsOf(link).map(l => l.id)));
    link.lanes.forEach((right, lane) => {
      const open = new Set(lists[lane].map(exit => turnInto(link, exit)));
      const kind = (['left', 'straight', 'right'] as const).filter(turn => open.has(turn)).join('+');
      for (let metres = 1; metres < 64; metres += 0.5) {
        if (metres > link.path.length - link.to.reach - link.from.reach) break;
        const place = before(link, metres, right);
        const found = all(place, 0.3);
        if (!found.length) continue;
        count += found.length;
        expect(arrowsAt(kind)(place, 0.3).length, nameOf(link)).toBe(found.length);
      }
    });
  }
  expect(count).toBeGreaterThan(1000);
});

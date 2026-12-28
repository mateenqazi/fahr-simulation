import * as THREE from 'three/webgpu';
import { expect, it, vi } from 'vitest';
import { knowsLanes, lanePoint, ZEBRA, type Point } from '../src/core/town';
import { addLaneArrows } from '../src/render/town/laneArrows';
import { addMarkings } from '../src/render/town/markings';
import type { Part } from '../src/render/town/part';
import { signFaces } from '../src/render/town/signFaces';
import { addSigns } from '../src/render/town/signs';
import { frankfurt } from './helpers/city';

// No browser canvas in the test runner. Keep the actual scene geometry and give each face its own texture.
vi.mock('../src/render/materials', async importOriginal => ({
  ...await importOriginal<typeof import('../src/render/materials')>(), canvasTexture: () => new THREE.Texture(),
}));

const town = frankfurt();
const links = town.network.links.filter(l => l.arrival.turnLanes || l.arrival.control === 'stop');
const part: Part = {
  town, nodes: [...new Set(links.map(l => l.to))], seed: 1, roads: [], crossings: [], buildings: [], blocks: [], trees: [], barriers: [], land: [],
};

function positions(group: THREE.Group, texture?: THREE.Texture) {
  const result: THREE.Vector3[] = [];
  for (const mesh of group.children) {
    if (!(mesh instanceof THREE.InstancedMesh) || (texture && mesh.material.map !== texture)) continue;
    const m = new THREE.Matrix4();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      result.push(new THREE.Vector3().setFromMatrixPosition(m));
    }
  }
  return result;
}
const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z) < 0.02;

it('places a STOP face and solid line on each checked approach', () => {
  const stop = vi.spyOn(signFaces, 'stop');
  const signs = new THREE.Group(), paint = new THREE.Group();
  addSigns(signs, part);
  addMarkings(paint, part);
  expect(stop).toHaveBeenCalled();
  const faces = positions(signs, stop.mock.results[0].value);
  const lines = positions(paint);
  const stops = links.filter(l => l.arrival.control === 'stop');
  expect(faces).toHaveLength(stops.length);
  for (const { path, to, road } of stops) {
    const edge = path.length - to.reach;
    expect(faces.some(p => near(p, path.beside(edge - 0.6, road.half + 0.7))), road.name).toBe(true);
    expect(lines.some(p => near(p, path.beside(edge - 0.4, road.oneway ? 0 : road.half / 2))), road.name).toBe(true);
  }
});

it('draws arrows even on short mapped approaches without painting over zebra crossings', () => {
  const scene = new THREE.Group();
  addLaneArrows(scene, part);
  const arrows = positions(scene);
  for (const link of links.filter(l => l.arrival.turnLanes && knowsLanes(l))) {
    const end = link.path.length - link.to.reach;
    const centre = (link.from.reach + end) / 2;
    for (const [lane] of link.lanes.entries()) {
      const expected = [centre, end - 12, end - 34, end - 62].map(s => lanePoint(link, s, lane));
      expect(arrows.some(p => expected.some(q => near(p, q))), link.road.name).toBe(true);
    }
    for (const c of town.crossings.filter(c => c.road === link.road)) {
      const along = link.road.links[0] === link ? c.metres : link.path.length - c.metres;
      expect(arrows.some(p => {
        const q = link.path.project(p);
        return q.far < link.road.half && Math.abs(q.along - along) < ZEBRA / 2 + 2.6;
      }), link.road.name).toBe(false);
    }
  }
});

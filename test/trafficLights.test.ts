import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { CAR } from '../src/core/car';
import { JunctionCheck } from '../src/core/exam/checks/junction';
import { lanePoint, lightState, PRACTICE_TOWN, type Link } from '../src/core/town';
import type { Part } from '../src/render/town/part';
import { addMarkings } from '../src/render/town/markings';
import { addTrafficLights } from '../src/render/town/trafficLights';
import { frankfurt } from './helpers/city';
import { QUIET } from './helpers/robot';

/** The places of the things in a group */
const placesIn = (scene: THREE.Object3D) => scene.children.flatMap((mesh) => {
  if (!(mesh instanceof THREE.InstancedMesh)) return [];
  const m = new THREE.Matrix4();
  return Array.from({ length: mesh.count }, (_, k) => (mesh.getMatrixAt(k, m), new THREE.Vector3().setFromMatrixPosition(m)));
});

/** Does the exam count it when a car drives into the junction on red? */
function countsRed(link: Link, check: JunctionCheck, faults: string[]) {
  const red = Array.from({ length: 200 }, (_, k) => k / 2).find((t) => lightState(link.arrival, t).startsWith('red'))!;
  const car = { speed: 5, steer: 0, reverse: false };
  // In small steps, like a real car: where two junctions are close together, the exam sees the second one a little later.
  const line = link.path.length - link.to.reach - CAR.length / 2;
  for (let s = line - 0.5; s < line + 4; s += 0.05) check.update(red, { ...car, ...lanePoint(link, s) }, QUIET);
  return faults.includes('red');
}

it('counts a red light exactly where one is drawn, with a stop line', () => {
  let deadEnds = 0;
  for (const town of [PRACTICE_TOWN, frankfurt()]) {
    const part = { town, nodes: town.network.nodes, roads: [], crossings: [], barriers: [] } as unknown as Part;
    const [lights, lines] = [new THREE.Group(), new THREE.Group()];
    addTrafficLights(lights, part);
    addMarkings(lines, part);
    const [poles, painted] = [placesIn(lights), placesIn(lines)];
    const isAt = (list: THREE.Vector3[], { x, z }: { x: number; z: number }) => list.some((p) => Math.hypot(p.x - x, p.z - z) < 0.05);
    for (const link of town.network.links) {
      if (link.arrival.control !== 'light') continue;
      const { path, to, road, lanes } = link;
      const isDrawn = isAt(poles, path.beside(path.length - to.reach + 0.3, road.half + 0.75));
      const faults: string[] = [];
      expect(countsRed(link, new JunctionCheck((id) => faults.push(id), town.network), faults), `${road.name} ${link.id}`).toBe(isDrawn);
      expect(isAt(painted, path.beside(path.length - to.reach - 0.4, road.oneway ? 0 : road.half / 2)), `line, ${road.name} ${lanes.length}`).toBe(isDrawn);
      if (link.isDeadEnd) {
        deadEnds++;
        expect(isDrawn, `${road.name}, into a dead end`).toBe(true);
      }
    }
  }
  // The map has some of them. How many changes with each new map.
  expect(deadEnds).toBeGreaterThan(5);
});

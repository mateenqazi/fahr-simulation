import * as THREE from 'three/webgpu';
import { Roadside } from '../../core/car/roadside';
import { facesOf, type Town } from '../../core/town';
import { addBarriers } from './barriers';
import { CityView } from './CityView';
import { addCycleways } from './cycleways';
import { addGardens } from './gardens';
import { addAsphalt, addTracks, LandShapes } from './ground';
import { addHouses } from './houses';
import { addLaneArrows } from './laneArrows';
import { addMarkings } from './markings';
import type { Part } from './part';
import { addRoadDetails } from './roadDetails';
import { addSigns } from './signs';
import { addLampLight, addStreetLamps } from './streetLamps';
import { addTrafficLights } from './trafficLights';
import { addTrees } from './trees';

export interface TownView {
  readonly roadside: Roadside;
  /** Moves everything on that changes; x and z are the place of the camera. When the picture `isLate`, building new streets waits. */
  update(time: number, x: number, z: number, isLate?: boolean): void;
  /** Builds everything around the start at once, before the first picture. */
  finish(): void;
}

/** Nothing in the town moves, so its places need not be calculated again in each picture. */
export function freeze(root: THREE.Object3D) {
  root.traverse((o) => {
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  });
}

/** Everything of a part that is ready in one step */
export function addStreets(group: THREE.Object3D, part: Part) {
  addTracks(group, part);
  addRoadDetails(group, part);
  addMarkings(group, part);
  addLaneArrows(group, part);
  addSigns(group, part);
  addBarriers(group, part);
}

/** Builds the town: a small one completely, a city only around the driver. */
export function addTown(scene: THREE.Scene, town: Town): TownView {
  if (town.squares) return new CityView(scene, town);
  const group = new THREE.Group();
  const { network, crossings, buildings, barriers, land } = town;
  const roadside = new Roadside();
  const objects: NonNullable<Part['objects']> = [];
  const part: Part = { town, objects, seed: 0, nodes: network.nodes, roads: network.roads, crossings, buildings, blocks: [], trees: [], barriers, land };
  addAsphalt(group, town);
  const shapes = new LandShapes(town);
  // The small town is built at once.
  for (const face of facesOf(network)) for (const _ of shapes.add(face));
  shapes.addIslands(network.nodes);
  for (const _ of shapes.build(group));
  addStreets(group, part);
  for (const _ of addCycleways(group, part));
  addHouses(group, town);
  addGardens(group, part);
  for (const _ of addTrees(group, part));
  const switchLights = addTrafficLights(group, part);
  const heads = addStreetLamps(group, part);
  roadside.add(objects);
  freeze(group);
  scene.add(group);
  const lightLamps = addLampLight(scene);
  return {
    roadside,
    update(time, x, z) {
      switchLights(time);
      lightLamps(heads, x, z);
    },
    finish() {},
  };
}

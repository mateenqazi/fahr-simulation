import * as THREE from 'three/webgpu';
import type { Town } from '../../core/town';
import { addGardens } from './gardens';
import { addGround } from './ground';
import { addHouses } from './houses';
import { addMarkings } from './markings';
import { addRoadDetails } from './roadDetails';
import { addSigns } from './signs';
import { addStreetLamps } from './streetLamps';
import { addTrafficLights } from './trafficLights';
import { addTrees } from './trees';

/** Builds the town. Returns a function that moves everything on that changes. */
export function addTown(scene: THREE.Scene, town: Town) {
  addGround(scene, town);
  addRoadDetails(scene, town);
  addMarkings(scene, town);
  addSigns(scene, town);
  addHouses(scene, town);
  addGardens(scene, town);
  addTrees(scene, town);
  const switchLights = addTrafficLights(scene, town);
  const moveLamps = addStreetLamps(scene, town);
  return (time: number, x: number, z: number) => {
    switchLights(time);
    moveLamps(x, z);
  };
}

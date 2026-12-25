import * as THREE from 'three/webgpu';
import type { Town } from '../../core/town';
import { addBarriers } from './barriers';
import { addBlocks } from './blocks';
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
  addBarriers(scene, town);
  addGardens(scene, town);
  addTrees(scene, town);
  const switchLights = addTrafficLights(scene, town);
  const moveLamps = addStreetLamps(scene, town);
  const showWindows = addBlocks(scene, town);
  // Nothing in the town moves, so its places need not be calculated again in each picture.
  scene.traverse((o) => {
    if (o === scene || o instanceof THREE.Light || o.parent instanceof THREE.Light) return;
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  });
  return (time: number, x: number, z: number) => {
    switchLights(time);
    moveLamps(x, z);
    showWindows(x, z);
  };
}

import * as THREE from 'three/webgpu';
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
export function addTown(scene: THREE.Scene) {
  addGround(scene);
  addRoadDetails(scene);
  addMarkings(scene);
  addSigns(scene);
  addHouses(scene);
  addGardens(scene);
  addTrees(scene);
  const switchLights = addTrafficLights(scene);
  const moveLamps = addStreetLamps(scene);
  return (time: number, x: number, z: number) => {
    switchLights(time);
    moveLamps(x, z);
  };
}

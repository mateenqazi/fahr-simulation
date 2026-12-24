import * as THREE from 'three';
import { addDaylight } from './daylight';
import { addGround } from './ground';
import { addHouses } from './houses';
import { addMarkings } from './markings';
import { addSigns } from './signs';
import { addTrafficLights } from './trafficLights';
import { addTrees } from './trees';

export function buildTown() {
  const scene = new THREE.Scene();
  const moveSun = addDaylight(scene);
  addGround(scene);
  addMarkings(scene);
  addSigns(scene);
  addHouses(scene);
  addTrees(scene);
  const switchLights = addTrafficLights(scene);
  return {
    scene,
    update(time: number, x: number, z: number) {
      switchLights(time);
      moveSun(x, z);
    },
  };
}

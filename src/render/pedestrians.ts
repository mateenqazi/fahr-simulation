import * as THREE from 'three';
import type { Pedestrian } from '../core/pedestrians';
import { lambert } from './materials';

const JACKETS = ['#b5482f', '#2f5d7c', '#d9a441', '#4d6b4a', '#6b4a68', '#c7c3b8', '#33383d'];
const TROUSERS = ['#2b3440', '#5a5148', '#3d3d3f'];
const SKIN = ['#e3b594', '#b07a55', '#7a4f36', '#f0cbb0'];
const HAIR = ['#2a211c', '#6b4a2e', '#a98c5f', '#8a8a88'];

const TORSO = new THREE.CapsuleGeometry(0.19, 0.36, 4, 10).translate(0, 1.17, 0);
const HEAD = new THREE.SphereGeometry(0.125, 14, 12).translate(0, 1.64, 0);
const CAP = new THREE.SphereGeometry(0.137, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5).translate(0, 1.66, 0.015);
const LEG = new THREE.CapsuleGeometry(0.075, 0.72, 3, 8).translate(0, -0.42, 0);
const ARM = new THREE.CapsuleGeometry(0.052, 0.5, 3, 8).translate(0, -0.28, 0);

const pick = <T>(list: T[], n: number) => list[n % list.length];

/** One figure. It looks to -z, like the cars. */
function buildPerson(n: number) {
  const group = new THREE.Group();
  const jacket = lambert(pick(JACKETS, n));
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, 0);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  add(TORSO, jacket);
  add(HEAD, lambert(pick(SKIN, n * 3 + 1)));
  add(CAP, lambert(pick(HAIR, n * 5 + 2)));
  const trousers = lambert(pick(TROUSERS, n));
  const legs = [-0.095, 0.095].map((x) => add(LEG, trousers, x, 0.92));
  const arms = [-0.25, 0.25].map((x) => add(ARM, jacket, x, 1.38));
  return {
    group,
    /** `swing` moves the left leg and the right arm forward, or the other way round. */
    pose(swing: number) {
      legs.forEach((leg, k) => (leg.rotation.x = k ? -swing : swing));
      arms.forEach((arm, k) => (arm.rotation.x = k ? swing : -swing));
    },
  };
}

/** Draws the people. The figures stay and are used again for the next drive. */
export function buildPedestrians(scene: THREE.Scene) {
  const figures: ReturnType<typeof buildPerson>[] = [];
  return (people: readonly Pedestrian[]) => {
    people.forEach((person, n) => {
      if (!figures[n]) {
        figures[n] = buildPerson(n);
        scene.add(figures[n].group);
      }
      const { group, pose } = figures[n];
      group.position.set(person.x, person.isOnRoad ? 0 : 0.13, person.z);
      group.rotation.y = -person.heading;
      pose(person.walking ? Math.sin(person.walked * 4.4) * 0.5 : 0);
    });
    figures.forEach((figure, n) => (figure.group.visible = n < people.length));
  };
}

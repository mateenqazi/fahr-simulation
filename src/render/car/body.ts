import * as THREE from 'three';
import { CAR, type CarState } from '../../core/car';
import { box, MATERIALS } from './parts';

export interface CarLights {
  braking: boolean;
  /** -1 left, 0 none, 1 right */
  signal: number;
  /** Is the indicator lamp lit at this moment? */
  blink: boolean;
}

/** The car seen from outside. */
export function buildBody() {
  const group = new THREE.Group();
  box(group, MATERIALS.paint, CAR.width, 0.55, CAR.length, 0, 0.6, 0);
  const top = box(group, MATERIALS.glass, 1.5, 0.5, 2.1, 0, 1.12, 0.3);
  top.scale.x = 0.98;
  box(group, MATERIALS.paint, 1.42, 0.06, 1.8, 0, 1.4, 0.3);
  const lamp = (color: string) => new THREE.MeshBasicMaterial({ color });
  const brake = lamp('#6d1410');
  const amber = [-1, 1].map(() => lamp('#5a3a10'));
  for (const s of [-1, 1]) {
    box(group, lamp('#f4f1e2'), 0.36, 0.14, 0.05, 0.62 * s, 0.68, -2.1);
    box(group, brake, 0.3, 0.14, 0.05, 0.58 * s, 0.72, 2.1);
    for (const z of [-2.1, 2.1]) box(group, amber[s < 0 ? 0 : 1], 0.12, 0.14, 0.05, 0.81 * s, 0.7, z);
  }
  const wheels: THREE.Object3D[] = [];
  for (const z of [-CAR.wheelbase / 2, CAR.wheelbase / 2])
    for (const x of [-0.8, 0.8]) {
      const tyre = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 22).rotateZ(Math.PI / 2), MATERIALS.black);
      tyre.position.set(x, 0.32, z);
      tyre.castShadow = true;
      group.add(tyre);
      if (z < 0) wheels.push(tyre);
    }

  return {
    group,
    update(car: CarState, { braking, signal, blink }: CarLights) {
      wheels.forEach((w) => (w.rotation.y = -car.steer));
      brake.color.set(braking ? '#ff2a1c' : '#6d1410');
      amber.forEach((m, n) => m.color.set(blink && signal === (n ? 1 : -1) ? '#ffa51e' : '#5a3a10'));
    },
  };
}

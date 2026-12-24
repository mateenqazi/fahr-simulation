import * as THREE from 'three';
import type { CarState } from '../../core/car';
import { buildBody, type CarLights } from './body';
import { buildCockpit } from './cockpit';
import { buildMirror } from './mirror';

export type { CarLights };

/** The eyes of the driver. In the car model, forward is -z and right is +x. */
export const EYE = new THREE.Vector3(-0.37, 1.24, 0.3);

export function buildCar() {
  const group = new THREE.Group();
  const cockpit = buildCockpit();
  const body = buildBody();
  const mirror = buildMirror(EYE);
  cockpit.group.add(mirror.mirror);
  group.add(cockpit.group, body.group, mirror.camera);

  return {
    group,
    update(car: CarState, inside: boolean, lights: CarLights) {
      group.position.set(car.x, 0, car.z);
      group.rotation.y = -car.heading;
      cockpit.group.visible = inside;
      body.group.visible = !inside;
      cockpit.update(car);
      body.update(car.steer, lights);
    },
    /** Draws the view to the back, without the car itself. */
    renderMirror(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
      const parts = [cockpit.group, body.group];
      const visible = parts.map((p) => p.visible);
      parts.forEach((p) => (p.visible = false));
      mirror.render(renderer, scene);
      parts.forEach((p, n) => (p.visible = visible[n]));
    },
  };
}

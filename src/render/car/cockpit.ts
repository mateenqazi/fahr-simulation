import * as THREE from 'three';
import type { CarState } from '../../core/car';
import { beam, box, MATERIALS } from './parts';

function addInterior(group: THREE.Group) {
  const bonnet = box(group, MATERIALS.paint, 1.6, 0.12, 1.15, 0, 0.82, -1.45);
  bonnet.rotation.x = -0.09;
  box(group, MATERIALS.plastic, 1.62, 0.3, 0.5, 0, 0.76, -0.68);
  box(group, MATERIALS.soft, 0.42, 0.1, 0.22, -0.37, 0.93, -0.56);
  box(group, MATERIALS.soft, 0.3, 0.17, 0.03, 0.06, 0.94, -0.46);
  for (const s of [-1, 1]) {
    beam(group, new THREE.Vector3(0.8 * s, 0.9, -0.92), new THREE.Vector3(0.66 * s, 1.5, -0.2), 0.045, MATERIALS.plastic);
    beam(group, new THREE.Vector3(0.66 * s, 1.5, -0.2), new THREE.Vector3(0.66 * s, 1.5, 1.3), 0.07, MATERIALS.lining);
    beam(group, new THREE.Vector3(0.82 * s, 0.85, 0.62), new THREE.Vector3(0.68 * s, 1.5, 0.66), 0.1, MATERIALS.plastic);
    beam(group, new THREE.Vector3(0.82 * s, 0.85, 1.75), new THREE.Vector3(0.66 * s, 1.5, 1.3), 0.12, MATERIALS.plastic);
    box(group, MATERIALS.plastic, 0.1, 0.5, 2.6, 0.82 * s, 0.66, 0.42);
    box(group, MATERIALS.paint, 0.17, 0.12, 0.08, 0.97 * s, 0.97, -0.62);
  }
  box(group, MATERIALS.lining, 1.36, 0.03, 1.5, 0, 1.54, 0.55);
  box(group, MATERIALS.soft, 0.46, 0.62, 0.12, 0.37, 0.85, 0.55);
  box(group, MATERIALS.soft, 1.4, 0.5, 0.14, 0, 0.75, 1.4);
}

function steeringWheel() {
  const wheel = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.016, 10, 40), MATERIALS.black);
  wheel.add(rim);
  box(wheel, MATERIALS.black, 0.34, 0.035, 0.02, 0, 0, 0);
  box(wheel, MATERIALS.black, 0.035, 0.17, 0.02, 0, -0.09, 0);
  box(wheel, MATERIALS.black, 0.11, 0.09, 0.04, 0, 0, 0);
  const column = new THREE.Group();
  column.position.set(-0.37, 0.9, -0.3);
  column.rotation.x = -0.4;
  column.add(wheel);
  return { column, wheel };
}

/** What the driver sees from the seat. */
export function buildCockpit() {
  const group = new THREE.Group();
  addInterior(group);
  const { column, wheel } = steeringWheel();
  group.add(column);
  return {
    group,
    update(car: CarState) {
      wheel.rotation.z = -car.steer * 6;
    },
  };
}

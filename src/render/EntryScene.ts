import * as THREE from 'three/webgpu';
import type { CarState } from '../core/car';
import { ease, type Entry } from '../core/entry';
import { contactShadows } from './car/cockpit/InteriorMaterials';
import { buildEntryCar } from './car/EntryCar';
import type { CarLevel } from './models/carModel';
import type { PersonModel } from './models/personModel';
import type { Suspension } from './Suspension';
import { buildDriver } from './people/Driver';

/** Dolly around the driver's side, then follow the driver down to window height. */
export function buildEntryScene(level: CarLevel, person: PersonModel) {
  const group = new THREE.Group();
  const vehicle = buildEntryCar(level), driver = buildDriver(person);
  group.add(vehicle.group, driver.root);
  // Sun shadows span an entire street. Small contact shadows anchor the shoes even in shade.
  const shoes = driver.feet.map(() => contactShadows([new THREE.PlaneGeometry(0.25, 0.42)
    .rotateX(-Math.PI / 2).translate(0, 0, 0.046)], 0.56));
  const chassis = contactShadows([new THREE.PlaneGeometry(2.42, 4.82).rotateX(-Math.PI / 2)], 0.67);
  chassis.position.y = 0.016;
  vehicle.group.add(chassis, ...shoes);
  group.visible = false;
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-4.86, 1.48, -3.66), new THREE.Vector3(-4.98, 1.45, -0.75),
    new THREE.Vector3(-3.98, 1.42, 1.19), new THREE.Vector3(-2.98, 1.28, 1.39),
    new THREE.Vector3(-2.02, 1.155, 0.26),
  ]);
  return {
    group,
    drive(cockpit: { group: THREE.Group; wheel: THREE.Object3D }, motion: Suspension, entry?: Entry) {
      // The arms share the cockpit's visibility in the mirrors and the chase camera.
      if (driver.root.parent !== cockpit.group) cockpit.group.add(driver.root);
      driver.drive(cockpit.wheel, motion, entry);
    },
    draw(camera: THREE.PerspectiveCamera, car: CarState, entry: Entry) {
      const { time, open } = entry;
      if (driver.root.parent !== group) group.add(driver.root);
      group.position.set(car.x, 0, car.z);
      group.rotation.y = -car.heading;
      group.updateMatrixWorld(true);
      driver.pose(entry, vehicle.pose(open));
      shoes.forEach((shadow, i) => {
        const foot = group.worldToLocal(driver.feet[i].getWorldPosition(new THREE.Vector3()));
        shadow.position.set(foot.x, 0.017, foot.z);
        shadow.rotation.y = driver.root.rotation.y;
        shadow.material.opacity = 0.56 * (1 - ease(foot.y, 0.08, 0.27));
      });
      const sit = ease(time, 2.3, 4.1), close = ease(time, 4, 5.42);
      const focus = new THREE.Vector3(-0.49 - 0.43 * ease(time, 0, 2.5) + 0.41 * sit, 0.87 + 0.21 * close, 0.07);
      const eye = path.getPoint(0.54 * ease(time, -0.55, 2.72) + 0.46 * ease(time, 2.16, 5.83));
      const width = Math.min(1.7, 1.48 / camera.aspect);
      if (width > 1) eye.sub(focus).multiplyScalar(width).add(focus);
      camera.position.copy(group.localToWorld(eye));
      camera.fov = 34 + 9 * ease(time, 1.2, 4.5) + Math.max(0, 0.9 - camera.aspect) * 55;
      camera.updateProjectionMatrix();
      camera.lookAt(group.localToWorld(focus));
    },
  };
}

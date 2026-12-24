import * as THREE from 'three';
import type { CarState } from '../core/car';
import { TOWN_SIZE } from '../core/town';
import { EYE } from './car';

const MIDDLE = TOWN_SIZE / 2;
const SHOULDER_ANGLE = 1.75;

/** The three views: over the town (menu), from the seat, and from behind the car. */
export class ViewCamera {
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.05, 600);
  inside = true;
  private yaw = 0;
  private chase: THREE.Vector3 | null = null;

  constructor() {
    this.camera.rotation.order = 'YXZ';
  }

  resize(width: number, height: number) {
    this.camera.aspect = width / height;
    // In a narrow window, look wider so that the mirror stays in view.
    const wide = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(38)) / this.camera.aspect);
    this.camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(wide), 62, 90);
    this.camera.updateProjectionMatrix();
  }

  reset() {
    this.yaw = 0;
    this.chase = null;
  }

  circleTown(seconds: number) {
    const angle = seconds / 14;
    this.camera.position.set(MIDDLE + Math.sin(angle) * 95, 38, MIDDLE + Math.cos(angle) * 95);
    this.camera.lookAt(MIDDLE, 4, MIDDLE);
  }

  follow(dt: number, car: CarState, look: number) {
    this.yaw += (-look * SHOULDER_ANGLE - this.yaw) * Math.min(1, dt * 9);
    if (this.inside) this.sit(car);
    else this.followBehind(dt, car);
  }

  private sit(car: CarState) {
    // Lean a little towards the side window when looking over the shoulder.
    const eye = EYE.clone();
    eye.x -= this.yaw * 0.05;
    eye.applyEuler(new THREE.Euler(0, -car.heading, 0));
    this.camera.position.set(car.x + eye.x, eye.y, car.z + eye.z);
    this.camera.rotation.set(-0.06, -car.heading + this.yaw, 0);
  }

  private followBehind(dt: number, car: CarState) {
    const back = car.heading - this.yaw;
    const want = new THREE.Vector3(car.x - Math.sin(back) * 7.5, 3.2, car.z + Math.cos(back) * 7.5);
    this.chase ??= want.clone();
    this.chase.lerp(want, Math.min(1, dt * 6));
    this.camera.position.copy(this.chase);
    this.camera.lookAt(car.x, 1.2, car.z);
  }
}

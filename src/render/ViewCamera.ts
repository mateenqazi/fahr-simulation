import * as THREE from 'three/webgpu';
import type { CarState } from '../core/car';
import type { Point } from '../core/town';
import { EYE } from './car';
import { Suspension } from './Suspension';

const SHOULDER_ANGLE = 1.75;
/** Where the mirror in the cabin is, seen from the seat, and how much closer it looks */
const MIRROR = { yaw: -0.4, pitch: 0.13, zoom: 0.62 };

/** Where the driver looks */
export interface Eyes {
  /** Over the left (-1) or right (1) shoulder */
  look: number;
  mirror: boolean;
}

/** The three views: over the town (menu), from the seat, and from behind the car. */
export class ViewCamera {
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.05, 900);
  readonly suspension = new Suspension();
  inside = true;
  private yaw = 0;
  /** 0 looks at the road, 1 into the mirror */
  private glance = 0;
  private wide = 62;
  private chase: THREE.Vector3 | null = null;

  constructor() {
    this.camera.rotation.order = 'YXZ';
  }

  resize(width: number, height: number) {
    this.camera.aspect = width / height;
    // In a narrow window, look wider so that the mirror stays in view.
    const wide = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(38)) / this.camera.aspect);
    this.wide = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(wide), 58, 90);
    this.setAngle(1);
  }

  private setAngle(share: number) {
    this.camera.fov = this.wide * share;
    this.camera.updateProjectionMatrix();
  }

  reset() {
    this.yaw = 0;
    this.glance = 0;
    this.chase = null;
    this.suspension.reset();
  }

  circleTown(seconds: number, { x, z }: Point) {
    this.setAngle(1);
    const angle = seconds / 14;
    this.camera.position.set(x + Math.sin(angle) * 95, 30, z + Math.cos(angle) * 95);
    this.camera.lookAt(x, 4, z);
  }

  follow(dt: number, car: CarState, { look, mirror }: Eyes) {
    this.glance += (Number(mirror && !look && this.inside) - this.glance) * Math.min(1, dt * 11);
    this.setAngle(1 + (MIRROR.zoom - 1) * this.glance);
    this.yaw += (-look * SHOULDER_ANGLE - this.yaw) * Math.min(1, dt * 9);
    this.suspension.update(dt, car);
    if (this.inside) this.sit(car);
    else this.followBehind(dt, car);
  }

  private sit(car: CarState) {
    const { pitch, roll, bounce } = this.suspension;
    // Lean a little towards the side window when looking over the shoulder.
    const eye = EYE.clone();
    eye.x += -this.yaw * 0.05 + roll * 0.5;
    eye.y += bounce;
    eye.z += pitch * 0.6;
    eye.applyEuler(new THREE.Euler(0, -car.heading, 0));
    this.camera.position.set(car.x + eye.x, eye.y, car.z + eye.z);
    // The driver looks a little into the curve.
    const intoCurve = -car.steer * 0.22 * Math.min(1, Math.abs(car.speed) / 4);
    this.camera.rotation.set(
      -0.075 + pitch * 0.35 + (MIRROR.pitch + 0.075) * this.glance,
      -car.heading + this.yaw + intoCurve * (1 - this.glance) + MIRROR.yaw * this.glance,
      roll * 0.45,
    );
  }

  private followBehind(dt: number, car: CarState) {
    const back = car.heading - this.yaw;
    const want = new THREE.Vector3(car.x - Math.sin(back) * 6.6, 2.7, car.z + Math.cos(back) * 6.6);
    this.chase ??= want.clone();
    this.chase.lerp(want, Math.min(1, dt * 6));
    this.camera.position.copy(this.chase);
    this.camera.lookAt(car.x, 1.05, car.z);
  }
}

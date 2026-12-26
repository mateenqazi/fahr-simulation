import * as THREE from 'three/webgpu';
import type { CarState } from '../core/car';
import { lookingInMirror } from '../core/exam/types';
import type { Point } from '../core/town';
import { EYE } from './car';
import { REAR_CENTRE } from './car/mirrors';
import { Suspension } from './Suspension';

const SHOULDER_ANGLE = 1.75;
/** The driver looks a little downwards. */
const PITCH = -0.137;
/** Where the mirror in the cabin is, seen from the seat, and how much closer it looks */
const toMirror = REAR_CENTRE.clone().sub(EYE);
const MIRROR = {
  yaw: -Math.atan2(toMirror.x, -toMirror.z),
  pitch: Math.atan2(toMirror.y, Math.hypot(toMirror.x, toMirror.z)),
  zoom: 0.55,
};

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
  /** Position of the seat: 0 is right, 1 is close to the wheel, -1 far back */
  seat = 0;
  private yaw = 0;
  /** 0 looks at the road, 1 into the mirror */
  private glance = 0;
  /** On a hill, the bonnet points up. */
  private grade = 0;
  private wide = 62;
  private shoulder = 62;
  private chase: THREE.Vector3 | null = null;

  constructor() {
    this.camera.rotation.order = 'YXZ';
  }

  resize(width: number, height: number) {
    this.camera.aspect = width / height;
    // In a narrow window, look wider so that the mirror stays in view.
    const wide = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(44)) / this.camera.aspect);
    this.wide = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(wide), 61, 93);
    // Keep the passenger mirror in view even at the end of a full shoulder check.
    const side = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(51)) / this.camera.aspect);
    this.shoulder = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(side), this.wide, 97);
    this.setAngle(1);
  }

  private setAngle(share: number) {
    this.camera.fov = this.wide * share;
    this.camera.updateProjectionMatrix();
  }

  reset() {
    this.grade = 0;
    this.yaw = 0;
    this.glance = 0;
    this.chase = null;
    this.suspension.reset();
  }

  circleTown(seconds: number, { x, z }: Point, size: number, skyline = false) {
    this.setAngle(1);
    // Over a large town, the way is longer and higher.
    const wide = Math.max(1, Math.min(2.2, size / 500));
    // In Frankfurt start north of the district, facing the bank towers over the roofs.
    const angle = seconds / 14 / wide + (skyline ? Math.PI : 0);
    this.camera.position.set(x + Math.sin(angle) * 95 * wide, 30 * wide, z + Math.cos(angle) * 95 * wide);
    this.camera.lookAt(x, skyline ? 22 : 4, z);
  }

  follow(dt: number, car: CarState, { look, mirror }: Eyes, grade = 0) {
    this.grade += (Math.atan(grade) * 0.6 - this.grade) * Math.min(1, dt * 2);
    this.glance += (Number(lookingInMirror(look, mirror) && this.inside) - this.glance) * Math.min(1, dt * 11);
    this.yaw += (-look * SHOULDER_ANGLE - this.yaw) * Math.min(1, dt * 9);
    const right = this.inside ? Math.max(0, -this.yaw / SHOULDER_ANGLE) : 0;
    this.setAngle(1 + (MIRROR.zoom - 1) * this.glance + (this.shoulder / this.wide - 1) * right);
    this.suspension.update(dt, car);
    if (this.inside) this.sit(car);
    else this.followBehind(dt, car);
  }

  /** Settle into the normal seat view after looking down at the ignition. */
  settle(progress: number) {
    const down = 1 - progress;
    this.camera.rotation.x -= down * 0.23;
    this.camera.rotation.y -= down * 0.16;
    this.camera.position.y += down * 0.032;
    this.setAngle(1 - down * 0.16);
  }

  private sit(car: CarState) {
    const { pitch, roll, bounce } = this.suspension;
    // Lean a little towards the side window when looking over the shoulder.
    const eye = EYE.clone();
    eye.x += -this.yaw * 0.05 - roll * 0.5;
    eye.y += bounce;
    eye.z += pitch * 0.6 - this.seat * 0.16;
    eye.y += this.seat * 0.02;
    eye.applyEuler(new THREE.Euler(0, -car.heading, 0));
    this.camera.position.set(car.x + eye.x, eye.y, car.z + eye.z);
    // The driver looks a little into the curve.
    const intoCurve = car.motion
      ? -Math.max(-0.12, Math.min(0.12, car.motion.yawRate * 0.18))
      : -car.steer * 0.22 * Math.min(1, Math.abs(car.speed) / 4);
    this.camera.rotation.set(
      PITCH + this.grade + pitch * 0.35 + (MIRROR.pitch - PITCH) * this.glance,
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

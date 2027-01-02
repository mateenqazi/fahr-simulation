import * as THREE from 'three/webgpu';
import type { CarState } from '../core/car';
import { lookingInMirror } from '../core/exam/types';
import type { SignalAhead } from '../core/signalAhead';
import type { Point } from '../core/town';
import { EYE } from './car';
import { REAR_CENTRE } from './car/mirrors';
import type { Sight } from './menu/shots';
import { LAYER } from './layers';
import { FLAT, type Stand } from '../core/town';
import { Suspension } from './Suspension';

const SHOULDER_ANGLE = 1.75;
// Radians above/below the normal road view and response rate per second between webcam frames.
const HEAD = { up: 0.48, down: 0.62, response: 15 };
/** The driver looks a little downwards. */
const PITCH = -0.137;
/** Where the mirror in the cabin is, seen from the seat, and how much closer it looks */
const toMirror = REAR_CENTRE.clone().sub(EYE);
/** The outside mirrors are at the edge of the picture. A part of the way is enough to see them well. */
const OUTSIDE = { left: 0.42, right: 0.68, zoom: 0.8 };
/** With calm looks, so much of each turn is left. */
const CALM_LOOK = { turn: 0.35, speed: 0.55 };
const MIRROR = {
  yaw: -Math.atan2(toMirror.x, -toMirror.z),
  pitch: Math.atan2(toMirror.y, Math.hypot(toMirror.x, toMirror.z)),
  zoom: 0.55,
};

/** Where the driver looks */
export interface Eyes {
  /** Continuous calibrated webcam travel, from -1 to 1 on each axis. */
  head?: { right: number; up: number };
  /** Over the left (-1) or right (1) shoulder */
  look: number;
  mirror: boolean;
  /** Into the left (-1) or right (1) outside mirror */
  side?: number;
  /** For people who feel sick when the picture turns: the head turns only a little, and softly */
  calm?: boolean;
  /** Looks far ahead: the view gets narrow, so that a sign is as large as for a real eye */
  far?: boolean;
}

/**
 * The view while the driver looks far ahead, in degrees from top to bottom. A usual screen shows the wide view about half as
 * large as an eye sees it. How large exactly depends on the size and distance of the screen, which nobody knows here.
 */
const FAR = { fov: 35, pitch: -0.04 };

/**
 * At the stop line, the edge of the roof hides the lamps. A driver then leans forward and down to look up below it.
 * Metres from the usual eye, by how far the pole stands to the right of the car: the shortest ways after which all three lamps
 * are free, found with rays against the real cabin (test/signalView.test.ts).
 */
const LEAN: [right: number, x: number, y: number, z: number][] = [
  [2.9, 0.12, -0.2, -0.22], [3.6, 0.02, -0.2, -0.23], [4.8, -0.06, -0.15, -0.33], [6, 0.1, -0.2, -0.04], [7.1, 0.05, -0.16, -0.03],
];
/** Height of the red lamp, and metres from the pole at which it hangs */
const RED = { up: 3.07, near: 0.235 };
/** From this distance to the line and below this speed in m/s, the driver looks for the light; the second numbers end it. */
const WAIT = { metres: [10, 11], speed: [0.4, 1.1] };
export const SIGNAL_VIEW = WAIT.metres[1];
/** How quickly the body follows. It takes about a second and a half, without a jump. */
const CALM = 3.4;

/** Leaning forward, in the axes of the car, and turning the head */
class Lean {
  readonly eye = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  private readonly speeds = [0, 0, 0, 0, 0];

  reset() {
    this.eye.set(0, 0, 0);
    this.yaw = this.pitch = 0;
    this.speeds.fill(0);
  }

  /** Moves on like a damped spring that never swings over. */
  update(dt: number, to: readonly number[]) {
    const from = [this.eye.x, this.eye.y, this.eye.z, this.yaw, this.pitch];
    const fade = Math.exp(-CALM * dt);
    const [x, y, z, yaw, pitch] = from.map((value, n) => {
      const off = value - to[n], push = (this.speeds[n] + CALM * off) * dt;
      this.speeds[n] = (this.speeds[n] - CALM * push) * fade;
      return to[n] + (off + push) * fade;
    });
    this.eye.set(x, y, z);
    [this.yaw, this.pitch] = [yaw, pitch];
  }
}
const UPRIGHT = [0, 0, 0, 0, 0];

function poseFor(right: number) {
  const k = LEAN.findIndex(([at]) => at >= right);
  if (k <= 0) return LEAN[k ? LEAN.length - 1 : 0].slice(1);
  const [a, b] = [LEAN[k - 1], LEAN[k]];
  const share = (right - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map((n) => a[n] + (b[n] - a[n]) * share);
}

/** In the film, a narrow window still shows at least so many degrees from left to right. */
const FILM_WIDTH = 30;
/** From this width in pixels on, the menu stands on the left; its right edge is `edge` pixels from the left. In a narrower window, it covers all below the top quarter. */
const MENU = { beside: 760, edge: (width: number) => Math.min(64, Math.max(16, width * 0.04)) + 448 };

/** Radians that the film behind the menu turns at most when the mouse is at the edge of the window */
const SWAY = { side: 0.04, up: 0.018 };

/** The three views: the film behind the menu, from the seat, and from behind the car. */
export class ViewCamera {
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.05, 900);
  readonly suspension = new Suspension();
  inside = true;
  /** Position of the seat: 0 is right, 1 is close to the wheel, -1 far back */
  seat = 0;
  private yaw = 0;
  private headPitch = 0;
  /** 0 looks at the road, 1 into the mirror */
  private glance = 0;
  /** On a hill, the bonnet points up. */
  private grade = 0;
  /** The height of the hill at a place; the world itself is flat, see bend.ts. */
  heightAt: (p: Point) => number = () => 0;
  /** How the car leans on the hill, in radians: nose up, right side up */
  hill = { pitch: 0, roll: 0 };
  private readonly lean = new Lean();
  private isWaiting = false;
  /** 1 while the driver looks far ahead */
  private far = 0;
  /** -1 to 1: how far the driver looks into an outside mirror */
  private aside = 0;
  private wide = 62;
  private shoulder = 62;
  private chase: THREE.Vector3 | null = null;
  /** The middle of what the menu leaves free, from the middle of the window, as a part of half its size */
  private free = { right: 0, up: 0 };
  /** How far the film looks after the mouse, from -1 to 1 */
  private sway = { x: 0, y: 0 };

  constructor() {
    this.camera.rotation.order = 'YXZ';
    this.camera.layers.enable(LAYER.small);
  }

  resize(width: number, height: number) {
    this.camera.aspect = width / height;
    this.free = width < MENU.beside ? { right: 0, up: 0.75 } : { right: Math.min(0.46, MENU.edge(width) / width), up: 0 };
    // In a narrow window, look wider so that the mirror stays in view.
    const wide = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(45.5)) / this.camera.aspect);
    this.wide = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(wide), 63, 95);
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
    this.headPitch = 0;
    this.yaw = 0;
    this.glance = 0;
    this.aside = 0;
    this.far = 0;
    this.isWaiting = false;
    this.lean.reset();
    this.chase = null;
    this.camera.clearViewOffset();
    this.suspension.reset();
  }

  /** A picture of the film behind the menu. The lens moves its middle, or the `star`, to where the menu leaves it free, without turning the camera. */
  /** The town behind the menu turns softly after the mouse, as if somebody turned the head. */
  look(dt: number, { x, y }: { x: number; y: number }) {
    const share = 1 - Math.exp(-Math.min(dt, 0.1) * 2.6);
    this.sway.x += (x - this.sway.x) * share;
    this.sway.y += (y - this.sway.y) * share;
  }

  film({ eye, aim, fov, aside = 1 }: Sight, star: Point | null = null) {
    const { camera } = this;
    const { aspect } = camera;
    const half = (degrees: number) => Math.tan(THREE.MathUtils.degToRad(degrees / 2));
    // The numbers are made for 16:9. In a narrow window, the lens gets wider so that the car still fits.
    const across = Math.max(half(fov) * Math.min(aspect, 1.78), half(FILM_WIDTH) * Math.min(1.9, half(fov) / half(30)));
    camera.fov = THREE.MathUtils.clamp(2 * THREE.MathUtils.radToDeg(Math.atan(across / aspect)), 10, 82);
    camera.setViewOffset(aspect, 1, (-aside * this.free.right * aspect) / 2, this.free.up / 2, aspect, 1);
    camera.position.set(eye.x, eye.y, eye.z);
    // Above the menu there is only a strip: the car has to be in its middle, not below it.
    if (this.free.up && star) camera.lookAt(star.x, 0.8 + this.above(star), star.z);
    else camera.lookAt(aim.x, aim.y + this.above(aim), aim.z);
    camera.rotation.y -= this.sway.x * SWAY.side;
    camera.rotation.x -= this.sway.y * SWAY.up;
  }

  follow(dt: number, car: CarState, { look, mirror, far, side = 0, calm = false, head }: Eyes, grade = 0, signal: SignalAhead | null = null, stand: Stand = FLAT) {
    this.grade += (Math.atan(grade) * 0.6 - this.grade) * Math.min(1, dt * 2);
    const [part, pace] = calm ? [CALM_LOOK.turn, CALM_LOOK.speed] : [1, 1];
    this.glance += (Number(lookingInMirror(look, mirror) && !side && this.inside) * part - this.glance) * Math.min(1, dt * 11 * pace);
    this.aside += ((this.inside && !look ? side : 0) * part - this.aside) * Math.min(1, dt * 9 * pace);
    const tracked = this.inside ? head : undefined;
    const follow = 1 - Math.exp(-HEAD.response * pace * dt);
    const up = tracked?.up ?? 0;
    this.headPitch += (up * (up < 0 ? HEAD.down : HEAD.up) * part - this.headPitch) * follow;
    const turn = -(tracked?.right ?? look) * SHOULDER_ANGLE * part;
    const outside = (this.aside < 0 ? OUTSIDE.left : OUTSIDE.right) * this.aside;
    this.yaw += (turn - outside - this.yaw) * (tracked ? follow : Math.min(1, dt * 9 * pace));
    this.far += (Number(!!far && !look && !mirror && this.inside) - this.far) * Math.min(1, dt * 8);
    const right = this.inside ? Math.max(0, -this.yaw / SHOULDER_ANGLE) : 0;
    this.setAngle(1 + (MIRROR.zoom - 1) * this.glance + (this.shoulder / this.wide - 1) * right * (1 - Math.abs(this.aside)) + (OUTSIDE.zoom - 1) * Math.abs(this.aside) + (Math.min(1, FAR.fov / this.wide) - 1) * this.far);
    this.lookForLight(dt, car, signal);
    this.suspension.update(dt, car);
    if (this.inside) this.sit(car, stand);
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

  /** Near a traffic light, the driver who waits leans forward until the lamps are free, and turns the head until they are in the picture. */
  private lookForLight(dt: number, car: CarState, signal: SignalAhead | null) {
    if (!this.inside) return this.lean.reset();
    const n = Number(this.isWaiting);
    this.isWaiting = !!signal && signal.metres < WAIT.metres[n] && Math.abs(car.speed) < WAIT.speed[n] && !car.reverse;
    if (!signal || !this.isWaiting) return this.lean.update(dt, UPRIGHT);
    const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
    const [dx, dz] = [signal.x - car.x, signal.z - car.z];
    const right = dx * cos + dz * sin, ahead = dx * sin - dz * cos - RED.near;
    const [x, y, z] = poseFor(right);
    const away = { right: right - EYE.x - x, ahead: ahead + EYE.z + z, up: RED.up - EYE.y - y };
    // Half of the picture, with some space beside and above the lamps
    const up = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const half = [Math.atan(up * this.camera.aspect * 0.8), Math.atan(up * 0.8)];
    const side = Math.atan2(away.right, away.ahead);
    const turn = Math.sign(side) * Math.min(0.9, Math.max(0, Math.abs(side) - half[0]));
    const forward = Math.hypot(away.right, away.ahead) * Math.cos(side - turn);
    const pitch = Math.min(0.6, Math.max(0, Math.atan2(away.up, forward) - half[1] - PITCH));
    // The place of the head is the same for every seat.
    this.lean.update(dt, [x, y - this.seat * 0.02, z + this.seat * 0.16, -turn, pitch]);
  }

  private sit(car: CarState, stand: Stand) {
    const { pitch, roll, bounce } = this.suspension;
    // Lean a little towards the side window when looking over the shoulder.
    const eye = EYE.clone();
    eye.x += -this.yaw * 0.05 - roll * 0.5;
    eye.y += bounce;
    eye.z += pitch * 0.6 - this.seat * 0.16;
    eye.y += this.seat * 0.02;
    // Whoever looks into a mirror or over the shoulder sits up again.
    const lean = Math.max(0, 1 - this.glance - Math.abs(this.yaw / SHOULDER_ANGLE));
    eye.addScaledVector(this.lean.eye, lean);
    eye.applyEuler(new THREE.Euler(stand.pitch, -car.heading, stand.roll, 'YXZ'));
    this.camera.position.set(car.x + eye.x, stand.up + eye.y, car.z + eye.z);
    // The driver looks a little into the curve.
    const intoCurve = car.motion
      ? -Math.max(-0.12, Math.min(0.12, car.motion.yawRate * 0.18))
      : -car.steer * 0.22 * Math.min(1, Math.abs(car.speed) / 4);
    this.camera.rotation.set(
      PITCH + this.headPitch + this.grade + this.hill.pitch + stand.pitch + pitch * 0.35 + (MIRROR.pitch - PITCH) * this.glance + (FAR.pitch - PITCH) * this.far + this.lean.pitch * lean,
      -car.heading + this.yaw + intoCurve * (1 - this.glance) + MIRROR.yaw * this.glance + this.lean.yaw * lean,
      this.hill.roll + stand.roll + roll * 0.45,
    );
  }

  /** How much higher the hill is there than below the camera */
  private above(p: Point) {
    return this.heightAt(p) - this.heightAt(this.camera.position);
  }

  private followBehind(dt: number, car: CarState) {
    const back = car.heading - this.yaw;
    const want = new THREE.Vector3(car.x - Math.sin(back) * 6.6, 2.7, car.z + Math.cos(back) * 6.6);
    this.chase ??= want.clone();
    this.chase.lerp(want, Math.min(1, dt * 6));
    this.camera.position.copy(this.chase);
    this.camera.lookAt(car.x, 1.05 + this.above(car), car.z);
  }
}

import { clamp } from '../math';
import type { Gaze, Reading } from './gaze';

/** What one picture of the camera says. Angles in degrees as the driver sees them: right and up are positive. No picture and no face is ever kept. */
export interface HeadSample {
  /** Seconds, on the clock of the pictures */
  at: number;
  /** Number of faces; everything but one is no reading */
  faces: number;
  yaw: number;
  pitch: number;
  /** 0 to 1 */
  confidence: number;
}

/** The head angles of one person in front of one camera. A camera beside the screen shifts all of them. */
export interface Calibration {
  neutral: { yaw: number; pitch: number };
  /** Angles from the neutral position to each target */
  leftShoulder: number;
  rightShoulder: number;
  leftMirror: number;
  rightMirror: number;
  interiorMirror: { yaw: number; pitch: number };
  /** 0.6 to 1.6: with a larger number, smaller movements are enough */
  sensitivity: number;
  /** Degrees around the neutral position in which nothing counts */
  deadZone: number;
  /** 0 (at once) to 0.9 (slow and calm) */
  smoothing: number;
}

/** Before a calibration: angles that are comfortable in front of a screen, not those of a real car. Estimated. */
export const USUAL: Calibration = {
  neutral: { yaw: 0, pitch: 0 }, leftShoulder: -38, rightShoulder: 38, leftMirror: -20, rightMirror: 20, interiorMirror: { yaw: 13, pitch: 9 }, sensitivity: 1, deadZone: 6, smoothing: 0.4,
};

/** Seconds for which the head has to stay at a target until it is a look: longer than a twitch, shorter than any real glance */
const DWELL = 0.16;
/** To leave a target, the head has to turn back by this part of the way: so it does not flicker at the edge. */
const LEAVE = 0.72;
/** A step of more degrees than this between two pictures is no head but a mistake. */
const JUMP = 55;
/** Seconds between two pictures after which the smoothing begins anew */
const BREAK = 0.6;

// Degrees of head tilt for the full vertical viewing range.
const PITCH_RANGE = 24;
function travel(angle: number, range: number, quiet: number) {
  // A large user-selected dead zone must still leave usable travel after calibration.
  const start = Math.min(quiet, range / 2);
  return Math.sign(angle) * clamp((Math.abs(angle) - start) / (range - start));
}

/** Turns the angles of the head into looks. Turning the head stands for attention; where the eyes look, nobody knows. */
export class HeadTracker {
  private yaw = 0;
  private pitch = 0;
  private last: number | null = null;
  private gaze: Gaze = 'forward';
  private wanted: { gaze: Gaze; since: number } | null = null;

  constructor(public calibration: Calibration = USUAL) {}

  reset() {
    this.last = null;
    this.gaze = 'forward';
    this.wanted = null;
  }

  /** The smoothed angles from the neutral position, for the view in the cockpit */
  get turned() {
    return { yaw: this.last === null ? 0 : this.yaw, pitch: this.last === null ? 0 : this.pitch };
  }

  /** Fractions of the comfortable turn to either shoulder, independent of exam dwell.
   * Pitch uses a smaller quiet zone so a slight nod can reveal the dashboard. */
  cockpitTurn() {
    const { yaw, pitch } = this.turned;
    const { leftShoulder, rightShoulder, deadZone } = this.calibration;
    const shoulder = Math.abs(yaw < 0 ? leftShoulder : rightShoulder);
    return {
      right: travel(yaw, shoulder, deadZone),
      up: travel(pitch, PITCH_RANGE, deadZone / 2),
    };
  }

  read(sample: HeadSample): Reading {
    const { at, faces, confidence } = sample;
    const say = (gaze: Reading['gaze'], sure = confidence): Reading => ({ source: 'webcam', gaze, confidence: sure, at });
    if (this.last !== null && at <= this.last) return say('unknown', 0);
    if (faces !== 1 || !(confidence > 0) || !Number.isFinite(sample.yaw + sample.pitch)) {
      this.reset();
      return say('unknown', 0);
    }
    const { neutral, sensitivity, smoothing } = this.calibration;
    const yaw = (sample.yaw - neutral.yaw) * sensitivity, pitch = (sample.pitch - neutral.pitch) * sensitivity;
    const isNew = this.last === null || at - this.last > BREAK;
    if (!isNew && Math.abs(yaw - this.yaw) > JUMP) {
      this.last = at;
      return say('unknown', 0);
    }
    // The same calm at any rate of pictures; `smoothing` belongs to thirty a second.
    const share = isNew ? 1 : 1 - smoothing ** ((at - this.last!) * 30);
    this.yaw += (yaw - this.yaw) * share;
    this.pitch += (pitch - this.pitch) * share;
    if (isNew) this.wanted = null;
    this.last = at;

    const next = this.target();
    if (next === this.gaze) this.wanted = null;
    else if (this.wanted?.gaze !== next) this.wanted = { gaze: next, since: at };
    // A shoulder look passes the mirror on its way: from there, it needs no second wait.
    else if (at - this.wanted.since >= DWELL) {
      this.gaze = next;
      this.wanted = null;
    }
    return say(this.gaze);
  }

  /** The target that the head points to now. The one that already counts keeps some of its neighbourhood. */
  private target(): Gaze {
    const { calibration: c, yaw, pitch, gaze } = this;
    const side = yaw < 0 ? 'left' : 'right';
    const [shoulder, mirror] = [Math.abs(c[`${side}Shoulder`]), Math.abs(c[`${side}Mirror`])];
    const turned = Math.abs(yaw);
    // The border to the next target lies between both.
    const toShoulder = (shoulder + mirror) / 2, toMirror = Math.max(c.deadZone, mirror * 0.7);
    const keeps = (wanted: Gaze) => (gaze === wanted ? LEAVE : 1);
    if (turned > toShoulder * keeps(`${side}Shoulder`)) return `${side}Shoulder`;
    const { interiorMirror: inside } = c;
    const far = Math.hypot(yaw - inside.yaw, pitch - inside.pitch);
    const near = Math.max(4, Math.hypot(inside.yaw, inside.pitch) * 0.45) / keeps('interiorMirror');
    if (far < near && Math.hypot(yaw, pitch) > c.deadZone * keeps('interiorMirror')) return 'interiorMirror';
    return turned > toMirror * keeps(`${side}Mirror`) ? `${side}Mirror` : 'forward';
  }
}

/**
 * Degrees from the matrix that the face model gives: 16 numbers, column by column, from the face to the camera. The camera looks at the
 * driver, so a turn to the right of the driver is one to the left in its picture. Nothing here depends on a mirrored preview.
 */
export function anglesOf(matrix: ArrayLike<number>) {
  // The third column is the direction in which the face looks, towards the camera at rest.
  const [x, y, z] = [matrix[8], matrix[9], matrix[10]];
  const degrees = 180 / Math.PI;
  return { yaw: -Math.atan2(x, z) * degrees, pitch: Math.atan2(y, Math.hypot(x, z)) * degrees };
}

/** Reads saved numbers. Anything strange becomes the usual value. */
export function readCalibration(data: unknown): Calibration | null {
  const c = data as Partial<Calibration> | null;
  const all = [c?.neutral?.yaw, c?.neutral?.pitch, c?.leftShoulder, c?.rightShoulder, c?.leftMirror, c?.rightMirror, c?.interiorMirror?.yaw, c?.interiorMirror?.pitch, c?.sensitivity, c?.deadZone, c?.smoothing];
  if (!all.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const { neutral, interiorMirror, ...rest } = c as Calibration;
  return {
    neutral: { yaw: clamp(neutral.yaw, -60, 60), pitch: clamp(neutral.pitch, -60, 60) }, interiorMirror: { yaw: clamp(interiorMirror.yaw, -60, 60), pitch: clamp(interiorMirror.pitch, -40, 40) },
    leftShoulder: clamp(rest.leftShoulder, -90, -8), rightShoulder: clamp(rest.rightShoulder, 8, 90), leftMirror: clamp(rest.leftMirror, -60, -4), rightMirror: clamp(rest.rightMirror, 4, 60),
    sensitivity: clamp(rest.sensitivity, 0.6, 1.6), deadZone: clamp(rest.deadZone, 2, 15), smoothing: clamp(rest.smoothing, 0, 0.9),
  };
}

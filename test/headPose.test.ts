import { describe, expect, it } from 'vitest';
import { Calibrator, STEPS, type CalibrationStep } from '../src/core/observation/calibrate';
import { gazeOf, isMirror, sideOf, type Reading, type Seen } from '../src/core/observation/gaze';
import { anglesOf, HeadTracker, readCalibration, USUAL, type HeadSample } from '../src/core/observation/headPose';
import { Observer } from '../src/core/observation/Observer';
import { seeded } from '../src/core/random';
import { Drive } from '../src/app/Drive';

// All movements here are calculated. No camera and no picture of a person is used.
const face = (at: number, yaw: number, pitch = 0, more: Partial<HeadSample> = {}): HeadSample => ({ at, yaw, pitch, faces: 1, confidence: 0.95, ...more });
/** Turns the head from one angle to the next: [seconds, yaw, pitch] */
function play(tracker: HeadTracker, way: [number, number, number?][], rate = 15, noise = 0, start = 0) {
  const random = seeded(4);
  const seen: { at: number; gaze: Seen }[] = [];
  let [yaw, pitch, at] = [0, 0, start];
  for (const [seconds, toYaw, toPitch = 0] of way) {
    const steps = Math.max(1, Math.round(seconds * rate));
    const [fromYaw, fromPitch] = [yaw, pitch];
    for (let k = 1; k <= steps; k++) {
      // A head needs about a third of a second for a turn.
      const share = Math.min(1, (k / rate) / 0.3);
      yaw = fromYaw + (toYaw - fromYaw) * share;
      pitch = fromPitch + (toPitch - fromPitch) * share;
      at += 1 / rate;
      seen.push({ at, gaze: tracker.read(face(at, yaw + (random() - 0.5) * noise, pitch + (random() - 0.5) * noise)).gaze });
    }
  }
  return seen;
}
const looks = (seen: { gaze: Seen }[]) => seen.map((s) => s.gaze).filter((g, k, all) => g !== all[k - 1]);

describe('the direction of the head', () => {
  it('becomes a look into a mirror or over the shoulder, at fast and slow cameras', () => {
    for (const rate of [8, 15, 30, 60]) {
      const seen = looks(play(new HeadTracker(), [[1, 0], [0.8, 13, 9], [0.8, 0], [0.8, -20], [0.8, 0], [0.8, 40], [0.8, 0], [0.8, -40], [1, 0]], rate));
      const wanted = seen.filter((g) => g !== 'forward');
      expect(wanted, `${rate} a second`).toEqual(expect.arrayContaining(['interiorMirror', 'leftMirror', 'rightShoulder', 'leftShoulder']));
      expect(seen.at(-1)).toBe('forward');
    }
  });

  it('does not count a twitch, and does not flicker at an edge', () => {
    expect(looks(play(new HeadTracker(), [[1, 0], [0.12, 40], [1, 0]], 30))).toEqual(['forward']);
    // At the border between the mirror and the shoulder, with a restless picture
    const seen = looks(play(new HeadTracker(), [[1, 0], [4, 29]], 30, 5));
    expect(seen.length).toBeLessThanOrEqual(4);
    expect(looks(play(new HeadTracker(), [[1, 0], [3, 0]], 30, 7))).toEqual(['forward']);
  });

  it('is nothing with two faces, without a face, or when the model is unsure', () => {
    const tracker = new HeadTracker();
    play(tracker, [[1, 0], [1, 40]]);
    expect(tracker.read(face(2.1, 40, 0, { faces: 2 }))).toMatchObject({ gaze: 'unknown', confidence: 0 });
    expect(tracker.read(face(2.2, 40, 0, { faces: 0 }))).toMatchObject({ gaze: 'unknown', confidence: 0 });
    expect(tracker.read(face(2.3, NaN))).toMatchObject({ gaze: 'unknown' });
    // Afterwards it begins anew and does not still look over the shoulder.
    expect(tracker.read(face(2.4, 40)).gaze).toBe('forward');
  });

  it('leaves out pictures in the wrong order and jumps that no head can make', () => {
    const tracker = new HeadTracker();
    play(tracker, [[1, 0]]);
    expect(tracker.read(face(0.5, 40)).confidence).toBe(0);
    expect(tracker.read(face(1.1, 75)).gaze).toBe('unknown');
    expect(tracker.read(face(1.2, 1)).gaze).toBe('forward');
  });

  it('fits people who sit beside the camera and turn the head only a little', () => {
    const small = { ...USUAL, neutral: { yaw: 25, pitch: -8 }, leftShoulder: -14, rightShoulder: 14, leftMirror: -7, rightMirror: 7, interiorMirror: { yaw: 4, pitch: 5 }, deadZone: 2.5 };
    const seen = looks(play(new HeadTracker(small), [[1, 25, -8], [1, 40, -8], [1, 25, -8], [1, 18, -8], [1, 25, -8]], 30));
    expect(seen).toContain('rightShoulder');
    expect(seen).toContain('leftMirror');
    expect(seen).not.toContain('leftShoulder');
  });

  it('reads right and left as the driver sees them, whatever a preview shows', () => {
    const matrix = (yaw: number, pitch: number) => {
      // The face looks to the camera (+z). A turn to the right of the driver goes to the left of the picture.
      const [y, p] = [(-yaw * Math.PI) / 180, (pitch * Math.PI) / 180];
      const forward = [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
      return [1, 0, 0, 0, 0, 1, 0, 0, ...forward, 0, 0, 0, -40, 1];
    };
    for (const [yaw, pitch] of [[0, 0], [35, 0], [-35, 0], [12, 9], [-50, -5]]) {
      const angles = anglesOf(matrix(yaw, pitch));
      expect(angles.yaw).toBeCloseTo(yaw, 5);
      expect(angles.pitch).toBeCloseTo(pitch, 5);
    }
  });
});

describe('the calibration', () => {
  const person: Record<CalibrationStep, [number, number]> = { neutral: [12, -4], interiorMirror: [23, 3], leftMirror: [-6, -5], rightMirror: [31, -5], leftShoulder: [-24, -4], rightShoulder: [50, -4] };
  const hold = (c: Calibrator, [yaw, pitch]: [number, number], from: number, seconds = 1.2, more: Partial<HeadSample> = {}) => {
    const { step } = c;
    let at = from;
    for (; at < from + seconds && c.step === step; at += 1 / 15) c.add(face(at, yaw, pitch, more));
    return at;
  };

  it('measures each position and then finds all looks of this person', () => {
    const c = new Calibrator();
    let at = 0;
    for (const step of STEPS) {
      expect(c.step).toBe(step);
      at = hold(c, person[step], at) + 0.2;
    }
    expect(c.step).toBeNull();
    const result = c.result!;
    expect(result.neutral).toEqual({ yaw: 12, pitch: -4 });
    expect(result.leftShoulder).toBeCloseTo(-36, 5);
    for (const step of STEPS.slice(1)) {
      const tracker = new HeadTracker(result);
      const seen = play(tracker, [[1, 12, -4], [1.2, ...person[step]]], 20);
      expect(seen.at(-1)!.gaze, step).toBe(step);
    }
    expect(readCalibration(JSON.parse(JSON.stringify(result)))).toEqual(result);
  });

  it('says what is wrong instead of measuring it', () => {
    const c = new Calibrator();
    hold(c, [0, 0], 0, 1, { faces: 0 });
    expect(c.trouble).toBe('noFace');
    hold(c, [0, 0], 2, 1, { faces: 2 });
    expect(c.trouble).toBe('manyFaces');
    hold(c, [0, 0], 4, 1, { confidence: 0.3 });
    expect(c.trouble).toBe('unsure');
    for (let k = 0; k < 30; k++) c.add(face(6 + k / 15, k * 3));
    expect([c.trouble, c.step]).toEqual(['moving', 'neutral']);
    hold(c, [0, 0], 10);
    c.skip();
    hold(c, [18, 0], 12);
    expect([c.trouble, c.step]).toEqual(['wrongSide', 'leftMirror']);
    hold(c, [-2, 0], 14);
    expect(c.trouble).toBe('tooSmall');
    hold(c, [-18, 0], 16);
    hold(c, [18, 0], 18);
    hold(c, [-19, 0], 20);
    expect([c.trouble, c.step]).toEqual(['sameAsMirror', 'leftShoulder']);
  });

  it('lets somebody skip a position, and keeps the shoulder farther out than the mirror', () => {
    const c = new Calibrator();
    hold(c, [0, 0], 0);
    c.skip();
    hold(c, [-34, 0], 2);
    while (c.step) c.skip();
    const { leftMirror, leftShoulder } = c.result!;
    expect(leftMirror).toBe(-34);
    expect(leftShoulder).toBeLessThan(leftMirror - 4);
  });

  it('refuses broken numbers from an old visit', () => {
    for (const bad of [null, 5, {}, { ...USUAL, deadZone: 'x' }, { ...USUAL, neutral: null }]) expect(readCalibration(bad)).toBeNull();
    expect(readCalibration({ ...USUAL, sensitivity: 99 })!.sensitivity).toBe(1.6);
  });
});

describe('the looks of all sources together', () => {
  const key = (at: number, look: number, mirror = false): Reading => ({ source: 'keyboard', gaze: gazeOf(look, mirror), confidence: 1, at });
  const cam = (at: number, gaze: Seen, confidence = 0.9): Reading => ({ source: 'webcam', gaze, confidence, at });

  it('knows sides and mirrors', () => {
    expect(['leftShoulder', 'rightShoulder', 'leftMirror', 'forward', 'unknown'].map((g) => sideOf(g as Seen))).toEqual([-1, 1, 0, 0, 0]);
    expect(isMirror('rightMirror') && isMirror('interiorMirror') && !isMirror('leftShoulder')).toBe(true);
    expect(gazeOf(1, true)).toBe('rightShoulder');
  });

  it('counts a look that two sources report once, and a key more than the camera', () => {
    const o = new Observer('combined');
    o.add(cam(1, 'leftMirror'), 1);
    o.add(key(1, 1), 1);
    expect(o.at(1)).toMatchObject({ look: 1, mirror: false, source: 'keyboard' });
    o.add(key(1.02, 0), 1.02);
    expect(o.at(1.02)).toMatchObject({ look: 0, mirror: true, source: 'webcam' });
  });

  it('forgets old readings, and takes none from the past or the future', () => {
    const o = new Observer('webcam');
    expect(o.add(cam(2, 'leftShoulder'), 2)).toBe(true);
    expect(o.at(2.3).look).toBe(-1);
    expect(o.at(2.6)).toMatchObject({ gaze: 'unavailable', look: 0, mirror: false });
    expect(o.add(cam(1.5, 'rightShoulder'), 2.6)).toBe(false);
    expect(o.add(cam(9, 'rightShoulder'), 2.6)).toBe(false);
  });

  it('gives nothing for an unsure camera, and proves nothing for a while after it', () => {
    const o = new Observer('webcam');
    for (let t = 0; t < 12; t += 0.1) {
      o.add(cam(t, 'forward'), t);
      o.at(t);
    }
    expect(o.isProof(12)).toBe(true);
    o.add(cam(12, 'leftShoulder', 0.3), 12);
    expect(o.at(12)).toMatchObject({ gaze: 'unknown', look: 0 });
    expect(o.isProof(12)).toBe(false);
    for (let t = 12.1; t < 23; t += 0.1) {
      o.add(cam(t, 'forward'), t);
      o.at(t);
    }
    expect(o.isProof(21)).toBe(false);
    expect(o.isProof(22.5)).toBe(true);
  });

  it('reach the examiner as the same looks as keys, at the moment when the picture was taken', () => {
    const drive = new Drive('free');
    drive.observer.mode = 'webcam';
    const rest = { look: 0 as const, mirror: false };
    const pedals = { throttle: 0, brake: 1, steer: 0 };
    const seen: string[] = [];
    for (let t = 0; t < 4; t += 1 / 60) {
      const { time } = drive.exam;
      if (Math.round(t * 60) % 4 === 0) drive.observer.add(cam(Math.max(0, time - 0.08), t < 1 ? 'forward' : t < 2 ? 'leftMirror' : t < 3 ? 'rightShoulder' : 'forward'), time);
      drive.update(1 / 60, pedals, rest);
      const { look, mirror, unproven } = drive.driver(rest);
      const now = `${look} ${mirror}${unproven ? ' ?' : ''}`;
      if (seen.at(-1) !== now) seen.push(now);
    }
    expect(seen).toEqual(['0 false', '0 true', '1 false', '0 false']);
    // A key wins at once.
    expect(drive.driver({ look: -1, mirror: false }).look).toBe(-1);
  });

  it('never needs the camera in the other modes, and keys work in every mode', () => {
    for (const mode of ['keyboard', 'wheel', 'webcam', 'combined'] as const) {
      const o = new Observer(mode);
      o.add(key(1, -1), 1);
      expect(o.at(1).look, mode).toBe(-1);
    }
    const o = new Observer('keyboard');
    expect(o.add(cam(1, 'leftShoulder'), 1)).toBe(false);
    expect(o.at(1).gaze).toBe('forward');
    expect(o.isProof(1)).toBe(true);
  });
});

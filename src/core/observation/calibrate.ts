import { USUAL, type Calibration, type HeadSample } from './headPose';

export const STEPS = ['neutral', 'interiorMirror', 'leftMirror', 'rightMirror', 'leftShoulder', 'rightShoulder'] as const;
export type CalibrationStep = (typeof STEPS)[number];

/** Seconds for which the head has to be still, and degrees that count as still */
const STILL = { seconds: 0.8, degrees: 4 };
/** Pictures that are enough for one position, also with a slow camera */
const LEAST = 6;
/** The smallest movement from the neutral position in degrees. It is small on purpose: some people can turn the head only a little. */
const TURN: Record<Exclude<CalibrationStep, 'neutral'>, number> = { interiorMirror: 4, leftMirror: 5, rightMirror: 5, leftShoulder: 9, rightShoulder: 9 };
/** A shoulder look has to go farther than the mirror on the same side. */
const APART = 4;

export type Trouble = 'noFace' | 'manyFaces' | 'unsure' | 'moving' | 'wrongSide' | 'tooSmall' | 'sameAsMirror';

/** Leads through the positions one after the other and measures them. Nothing but these few angles is kept. */
export class Calibrator {
  private n = 0;
  private samples: HeadSample[] = [];
  private readonly found = new Map<CalibrationStep, { yaw: number; pitch: number }>();
  trouble: Trouble | null = null;

  constructor(private readonly before: Calibration = USUAL) {}

  get step(): CalibrationStep | null {
    return STEPS[this.n] ?? null;
  }

  /** 0 to 1: how long the head has been still */
  get progress() {
    const { samples } = this;
    return samples.length < 2 ? 0 : Math.min(1, (samples.at(-1)!.at - samples[0].at) / STILL.seconds, samples.length / LEAST);
  }

  /** Goes on without this position. The usual angle is taken for it. */
  skip() {
    if (this.step && this.step !== 'neutral') this.next();
  }

  back() {
    this.n = Math.max(0, this.n - 1);
    this.samples = [];
    this.trouble = null;
  }

  private next() {
    this.n++;
    this.samples = [];
    this.trouble = null;
  }

  /** Returns true when a position was measured. */
  add(sample: HeadSample): boolean {
    const { step } = this;
    if (!step) return false;
    const stop = (trouble: Trouble) => {
      this.trouble = trouble;
      this.samples = [];
      return false;
    };
    if (sample.faces < 1) return stop('noFace');
    if (sample.faces > 1) return stop('manyFaces');
    if (sample.confidence < 0.6) return stop('unsure');
    const last = this.samples.at(-1);
    if (last && sample.at <= last.at) return false;
    // Only a turned head counts, so that nobody has to be quick between two positions.
    const wrong = this.check(step, sample);
    if (wrong) return stop(wrong);
    const [first] = this.samples;
    if (first && Math.hypot(sample.yaw - first.yaw, sample.pitch - first.pitch) > STILL.degrees) {
      this.trouble = 'moving';
      this.samples = [sample];
      return false;
    }
    this.samples.push(sample);
    // A note that comes and goes with each picture cannot be read.
    if (this.samples.length > 2) this.trouble = null;
    if (this.progress < 1) return false;
    const middle = (of: (s: HeadSample) => number) => this.samples.map(of).sort((a, b) => a - b)[this.samples.length >> 1];
    this.found.set(step, { yaw: middle((s) => s.yaw), pitch: middle((s) => s.pitch) });
    this.next();
    return true;
  }

  private check(step: CalibrationStep, { yaw, pitch }: HeadSample): Trouble | null {
    const neutral = this.found.get('neutral');
    if (step === 'neutral' || !neutral) return null;
    const [right, up] = [yaw - neutral.yaw, pitch - neutral.pitch];
    if (step === 'interiorMirror') return Math.hypot(right, up) < TURN.interiorMirror ? 'tooSmall' : null;
    const side = step.startsWith('left') ? -1 : 1;
    if (Math.abs(right) < TURN[step]) return 'tooSmall';
    if (Math.sign(right) !== side) return 'wrongSide';
    if (step.endsWith('Mirror')) return null;
    const mirror = this.found.get(side < 0 ? 'leftMirror' : 'rightMirror');
    return mirror && Math.abs(right) < Math.abs(mirror.yaw - neutral.yaw) + APART ? 'sameAsMirror' : null;
  }

  /** The result, as soon as at least the neutral position is known */
  get result(): Calibration | null {
    const neutral = this.found.get('neutral');
    if (!neutral) return null;
    const angle = (step: CalibrationStep) => this.found.get(step);
    const yawOf = (step: 'leftMirror' | 'rightMirror' | 'leftShoulder' | 'rightShoulder') => (angle(step) ? angle(step)!.yaw - neutral.yaw : USUAL[step]);
    const inside = angle('interiorMirror');
    const result = {
      ...this.before, neutral, leftMirror: yawOf('leftMirror'), rightMirror: yawOf('rightMirror'), leftShoulder: yawOf('leftShoulder'), rightShoulder: yawOf('rightShoulder'),
      interiorMirror: inside ? { yaw: inside.yaw - neutral.yaw, pitch: inside.pitch - neutral.pitch } : USUAL.interiorMirror,
    };
    // A skipped position must not lie on the wrong side of a measured one.
    for (const side of ['left', 'right'] as const) {
      const sign = side === 'left' ? -1 : 1;
      const mirror = Math.abs(result[`${side}Mirror`]), shoulder = Math.abs(result[`${side}Shoulder`]);
      if (shoulder >= Math.max(mirror + APART, mirror * 1.25)) continue;
      if (angle(`${side}Shoulder`)) result[`${side}Mirror`] = sign * Math.max(4, shoulder * 0.55);
      else result[`${side}Shoulder`] = sign * mirror * 1.7;
    }
    const nearest = Math.min(Math.abs(result.leftMirror), Math.abs(result.rightMirror), Math.hypot(result.interiorMirror.yaw, result.interiorMirror.pitch));
    return { ...result, deadZone: Math.min(result.deadZone, nearest * 0.6) };
  }
}

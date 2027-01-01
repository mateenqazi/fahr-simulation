import { FRAME_TIMING } from '../core/simulationConfig';
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type QualityChoice = Quality | 'auto';

export interface Level {
  quality: Quality;
  /** Highest number of pixels per CSS pixel */
  pixels: number;
  shadowSize: number;
  /** Shadows are drawn again in every n-th picture. */
  shadowEvery: number;
  mirrorSize: number;
  /** Glow around lamps */
  glow: boolean;
  /** Light from wall to wall and reflections in wet roads */
  realism: boolean;
}

const level = (quality: Quality, pixels: number): Level => ({
  quality,
  pixels,
  shadowSize: { low: 1024, medium: 2048, high: 4096, ultra: 4096 }[quality],
  shadowEvery: quality === 'low' ? 2 : 1,
  mirrorSize: { low: 256, medium: 384, high: 512, ultra: 512 }[quality],
  glow: quality !== 'low',
  realism: quality === 'ultra',
});

/** From the fastest to the most beautiful picture. */
const LADDER = [
  level('low', 0.7), level('low', 1), level('medium', 1), level('medium', 1.4), level('high', 1.5), level('high', 2),
];
const FIXED: Record<Quality, Level> = { low: LADDER[1], medium: LADDER[3], high: LADDER[5], ultra: level('ultra', 1.25) };
// `ultra` is not on the ladder: on an Apple M1 it takes about twice as long, so only the person can choose it.

/** Use wall time so skipped frames cannot coincide with every scheduled mirror update. */
export class MirrorSchedule {
  private last = -Infinity;

  due(now: number, quality: Quality, late: boolean, force = false) {
    const interval = late ? 1 / 15 : quality === 'low' ? 1 / 30 : 0;
    if (!force && now - this.last + 0.0001 < interval) return false;
    this.last = now;
    return true;
  }
}

const SLOW = FRAME_TIMING.lateSeconds;
const SMOOTH = FRAME_TIMING.smoothSeconds;
/** While driving, only a picture that is really slow is a reason to change what one sees. */
const SLOW_DRIVING = FRAME_TIMING.slowDrivingSeconds;
/** This part of the pictures, the slowest ones, does not count: a single stop says nothing about the graphics. */
const HITCHES = FRAME_TIMING.trimFraction;
const CHECK_SECONDS = FRAME_TIMING.sampleSeconds;
const CLIMB_AFTER = 8;
/** A lower level helps when a picture takes at most this part of the time before. */
const HELPS = 0.9;

/** Chooses the graphics. With `auto` it measures the speed and goes down or up one step at a time. */
export class QualityControl {
  private step = 3;
  /** The highest step that this computer has not failed at. */
  private ceiling = LADDER.length - 1;
  private readonly times: number[] = [];
  private seconds = 0;
  private smoothFor = 0;
  /** Slow checks one after the other */
  private slowChecks = 0;
  /** What it was like before going down, until it is clear whether that helps. */
  private trial: { step: number; ceiling: number; each: number } | null = null;
  /** Seconds for one picture that no level can improve, for example because the screen allows only 30 per second. */
  private limit = 0;

  constructor(public choice: QualityChoice = 'auto') {}

  get level(): Level {
    return this.choice === 'auto' ? LADDER[this.step] : FIXED[this.choice];
  }

  /**
   * Counts one picture. Returns true when the level has changed. While the car `drives`, a change would be seen as a
   * jump: a better picture waits until it stands, and a simpler one comes only when it is really needed.
   */
  measure(seconds: number, drives = false) {
    // A long break is a hidden tab or loading, not a slow computer.
    if (this.choice !== 'auto' || seconds <= 0 || seconds > 0.5) return false;
    this.times.push(seconds);
    this.seconds += seconds;
    if (this.seconds < CHECK_SECONDS) return false;
    const usual = this.times.sort((a, b) => a - b).slice(0, Math.ceil(this.times.length * (1 - HITCHES)));
    const average = usual.reduce((sum, t) => sum + t, 0) / usual.length;
    // A trimmed mean hides frequent hitches. Test a lighter level only if several frames
    // exceed both the absolute and relative hitch thresholds. The existing trial restores detail
    // when reducing graphics work does not help (for example during CPU-bound traffic).
    const slowFrames = this.times.filter(t => t >= Math.max(FRAME_TIMING.hitchSeconds, FRAME_TIMING.hitchMultiple * average));
    const recurring = slowFrames.length >= Math.max(FRAME_TIMING.minHitches, this.times.length * FRAME_TIMING.hitchFraction);
    const each = recurring ? slowFrames.reduce((sum, t) => sum + t, 0) / slowFrames.length : average;
    this.smoothFor = each < SMOOTH ? this.smoothFor + this.seconds : 0;
    this.times.length = this.seconds = 0;
    const before = this.step;
    this.decide(each, drives);
    return this.step !== before;
  }

  private decide(each: number, drives: boolean) {
    if (this.trial && each < this.trial.each * HELPS) this.trial = null;
    if (each <= SLOW) this.limit = 0;
    const slow = each > Math.max(drives ? SLOW_DRIVING : SLOW, this.limit / HELPS);
    this.slowChecks = slow ? this.slowChecks + 1 : 0;
    // One slow moment, for example while streets are loaded, is no reason.
    if (slow && !this.trial && this.slowChecks < 2) return;
    if (slow && this.step > 0) {
      this.trial ??= { step: this.step, ceiling: this.ceiling, each };
      this.step--;
      this.ceiling = this.step;
      this.smoothFor = 0;
    } else if (slow && this.trial) {
      // Even the lowest level is not faster, so the graphics are not the reason: back to the better picture.
      this.step = this.trial.step;
      this.ceiling = this.trial.ceiling;
      this.limit = each;
      this.trial = null;
    } else if (!drives && this.smoothFor > CLIMB_AFTER && this.step < this.ceiling) {
      this.step++;
      this.smoothFor = 0;
    }
  }
}

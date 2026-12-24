export type Quality = 'low' | 'medium' | 'high';
export type QualityChoice = Quality | 'auto';

export interface Level {
  quality: Quality;
  /** Highest number of pixels per CSS pixel */
  pixels: number;
  shadowSize: number;
  /** Shadows are drawn again in every n-th picture. */
  shadowEvery: number;
  /** A mirror is drawn in every n-th picture. */
  mirrorEvery: number;
  mirrorSize: number;
  /** Glow around lamps */
  glow: boolean;
}

const level = (quality: Quality, pixels: number): Level => ({
  quality,
  pixels,
  shadowSize: { low: 1024, medium: 2048, high: 4096 }[quality],
  shadowEvery: quality === 'low' ? 2 : 1,
  mirrorEvery: { low: 3, medium: 2, high: 1 }[quality],
  mirrorSize: { low: 256, medium: 384, high: 512 }[quality],
  glow: quality !== 'low',
});

/** From the fastest to the most beautiful picture. */
const LADDER = [
  level('low', 0.7), level('low', 1), level('medium', 1), level('medium', 1.4), level('high', 1.5), level('high', 2),
];
const FIXED: Record<Quality, Level> = { low: LADDER[1], medium: LADDER[3], high: LADDER[5] };

const SLOW = 1 / 45;
const SMOOTH = 1 / 55;
const CHECK_SECONDS = 1.5;
const CLIMB_AFTER = 8;

/** Chooses the graphics. With `auto` it measures the speed and goes down or up one step at a time. */
export class QualityControl {
  private step = 3;
  /** The highest step that this computer has not failed at. */
  private ceiling = LADDER.length - 1;
  private pictures = 0;
  private seconds = 0;
  private smoothFor = 0;

  constructor(public choice: QualityChoice = 'auto') {}

  get level(): Level {
    return this.choice === 'auto' ? LADDER[this.step] : FIXED[this.choice];
  }

  /** Counts one picture. Returns true when the level has changed. */
  measure(seconds: number) {
    // A long break is a hidden tab or loading, not a slow computer.
    if (this.choice !== 'auto' || seconds <= 0 || seconds > 0.5) return false;
    this.pictures++;
    this.seconds += seconds;
    if (this.seconds < CHECK_SECONDS) return false;
    const each = this.seconds / this.pictures;
    this.smoothFor = each < SMOOTH ? this.smoothFor + this.seconds : 0;
    this.pictures = this.seconds = 0;
    if (each > SLOW && this.step > 0) {
      this.step--;
      this.ceiling = this.step;
      this.smoothFor = 0;
      return true;
    }
    if (this.smoothFor > CLIMB_AFTER && this.step < this.ceiling) {
      this.step++;
      this.smoothFor = 0;
      return true;
    }
    return false;
  }
}

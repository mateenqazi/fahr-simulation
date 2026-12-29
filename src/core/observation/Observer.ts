import type { Side } from '../exam/types';
import { isMirror, sideOf, SOURCES, usesWebcam, type ObservationMode, type Reading, type Seen, type Source } from './gaze';

/** Seconds after which a reading says nothing any more. Keys report in every step, a camera about fifteen times a second. */
const OLDEST: Record<Source, number> = { keyboard: 0.1, wheel: 0.1, webcam: 0.45 };
/** With less confidence, the head may be anywhere. */
export const SURE = 0.6;
/** Seconds after a gap of the camera in which a missing look proves nothing: the longest time for which a look counts */
export const GAP_COUNTS = 10;

/** What the examiner and the picture get to know */
export interface Attention {
  gaze: Seen;
  source: Source | null;
  look: Side;
  mirror: boolean;
}

/** Puts the readings of all sources together, on the clock of the drive. One look that two sources report is one look. */
export class Observer {
  private readonly last = new Map<Source, Reading>();
  private lastGap = -Infinity;
  private since = 0;

  constructor(public mode: ObservationMode = 'keyboard') {}

  /** Older readings than the last one of the same source are out of order and are left out, and so are those from the future. */
  add(reading: Reading, now: number) {
    if (!SOURCES[this.mode].includes(reading.source) || reading.at > now + 0.02) return false;
    const before = this.last.get(reading.source);
    if (before && reading.at < before.at) return false;
    this.last.set(reading.source, reading);
    return true;
  }

  /** After a pause, a restart or with another device, nothing from before counts. */
  reset(now = 0) {
    this.last.clear();
    this.lastGap = -Infinity;
    this.since = now;
  }

  private fresh(source: Source, now: number) {
    const reading = this.last.get(source);
    return reading && now - reading.at <= OLDEST[source] ? reading : null;
  }

  /** The state at this moment. Keys and buttons count more than the camera, because somebody pressed them on purpose. */
  at(now: number): Attention {
    for (const source of ['keyboard', 'wheel'] as const) {
      const reading = this.fresh(source, now);
      if (reading && reading.gaze !== 'forward') return this.tell(reading.gaze, source);
    }
    if (!usesWebcam(this.mode)) return this.tell('forward', null);
    const camera = this.fresh('webcam', now);
    // The first pictures need a moment.
    if (!camera) {
      if (now - this.since > OLDEST.webcam) this.lastGap = now;
      return this.tell('unavailable', 'webcam');
    }
    if (camera.gaze === 'unavailable' || camera.gaze === 'unknown' || camera.confidence < SURE) {
      this.lastGap = now;
      return this.tell(camera.gaze === 'unavailable' ? 'unavailable' : 'unknown', 'webcam');
    }
    return this.tell(camera.gaze, 'webcam');
  }

  private tell(gaze: Seen, source: Source | null): Attention {
    return { gaze, source, look: sideOf(gaze), mirror: isMirror(gaze) };
  }

  /** Has the camera seen everything lately? If not, a look that seems to be missing may have happened. */
  isProof(now: number) {
    return !usesWebcam(this.mode) || now - this.lastGap > GAP_COUNTS;
  }
}

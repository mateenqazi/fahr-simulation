import type { Side } from '../exam/types';

/** Where a driver looks, whatever tells it: keys, buttons of a wheel, or the direction of the head in front of a camera */
export const GAZES = ['forward', 'interiorMirror', 'leftMirror', 'rightMirror', 'leftShoulder', 'rightShoulder'] as const;
export type Gaze = (typeof GAZES)[number];
/**
 * `unknown`: the source works, but cannot tell at this moment, for example because the face is half hidden.
 * `unavailable`: the source gives nothing, for example because the camera was unplugged.
 */
export type Seen = Gaze | 'unknown' | 'unavailable';
export type Source = 'keyboard' | 'wheel' | 'webcam';

export interface Reading {
  source: Source;
  gaze: Seen;
  /** 0 to 1; keys and buttons are always 1 */
  confidence: number;
  /** Seconds of the drive at which it was true. Pictures of a camera arrive later than that. */
  at: number;
}

/** What the player has chosen. Keys work in every mode, so that nobody depends on a device. */
export type ObservationMode = 'keyboard' | 'wheel' | 'webcam' | 'combined';
export const SOURCES: Record<ObservationMode, readonly Source[]> = {
  keyboard: ['keyboard'], wheel: ['keyboard', 'wheel'], webcam: ['keyboard', 'webcam'], combined: ['keyboard', 'wheel', 'webcam'],
};
export const usesWebcam = (mode: ObservationMode) => SOURCES[mode].includes('webcam');

export const sideOf = (gaze: Seen): Side => (gaze === 'leftShoulder' ? -1 : gaze === 'rightShoulder' ? 1 : 0);
export const isMirror = (gaze: Seen) => gaze === 'interiorMirror' || gaze === 'leftMirror' || gaze === 'rightMirror';
/** Keys for looking, as a gaze: a shoulder look counts more when both are held. */
export const gazeOf = (look: number, mirror: boolean): Gaze => (look < 0 ? 'leftShoulder' : look > 0 ? 'rightShoulder' : mirror ? 'interiorMirror' : 'forward');

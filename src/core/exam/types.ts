/** `training` gives directions like a test, but nobody can fail. */
export type Mode = 'exam' | 'training' | 'free';
/** -1 left, 0 none, 1 right */
export type Side = -1 | 0 | 1;

/** A shoulder look takes precedence when both controls are held. */
export const lookingInMirror = (look: number, mirror: boolean) => mirror && look === 0;

export interface Text {
  de: string;
  en: string;
}

/** What the person at the wheel does besides steering and pedals. */
export interface Driver {
  signal: Side;
  /** Looks over the left or right shoulder */
  look: Side;
  /** Looks into the mirror */
  mirror: boolean;
  /** What tells where the driver looks has gaps: then a look that seems to be missing is no fault. */
  unproven?: boolean;
  /** Has the low beam on */
  lights: boolean;
  /** Has the wipers on */
  wipers: boolean;
}

import type { Fall } from './Fall';
import type { Point } from '../town/geometry';

/** What the picture has to know about a person */
export interface Walker extends Point {
  readonly heading: number;
  /** Metres walked, for the movement of the legs */
  readonly walked: number;
  readonly walking: boolean;
  /** Metres per second */
  readonly pace: number;
  readonly isOnRoad: boolean;
  readonly fall?: Fall;
}

export type { Pedestrian } from './Pedestrian';
export { WALK } from './pace';
export { Pedestrians } from './Pedestrians';
export { Stroller, Strollers } from './Strollers';
export { lengthOf, placeOnRun, type Run } from './pavement';
export { paceOf } from './pace';

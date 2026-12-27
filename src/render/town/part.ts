import type { RoadObject } from '../../core/car/roadside';
import type { Barrier, Block, Building, Crossing, Land, Node, Point, Road, Town } from '../../core/town';

/** What is drawn at once: a whole small town, or one square of a city */
export interface Part {
  town: Town;
  objects?: RoadObject[];
  /** Another number for each square, so that they do not look the same */
  seed: number;
  nodes: readonly Node[];
  /** All roads that touch this part. A long one goes through several squares, and each draws its own piece. */
  roads: readonly Road[];
  /** Does this place, some metres along a road, belong to this part? Without it, everything does. */
  owns?: (road: Road, metres: number) => boolean;
  crossings: readonly Crossing[];
  buildings: readonly Building[];
  blocks: readonly Block[];
  trees: readonly Point[];
  barriers: readonly Barrier[];
  land: readonly Land[];
  /** The corner in the north-west of a square */
  square?: Point;
}

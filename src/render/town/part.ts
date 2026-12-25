import type { Barrier, Block, Building, Crossing, Land, Node, Point, Road, Town } from '../../core/town';

/** What is drawn at once: a whole small town, or one square of a city */
export interface Part {
  town: Town;
  /** Another number for each square, so that they do not look the same */
  seed: number;
  nodes: readonly Node[];
  roads: readonly Road[];
  crossings: readonly Crossing[];
  buildings: readonly Building[];
  blocks: readonly Block[];
  trees: readonly Point[];
  barriers: readonly Barrier[];
  land: readonly Land[];
  /** The corner in the north-west of a square */
  square?: Point;
}

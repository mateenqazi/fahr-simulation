import { wallsOf, type Building } from './buildings';
import { crossingOn, type Crossing } from './crossings';
import type { Point, Pose } from './geometry';
import { lanePoint } from './junctions';
import type { Link, Network } from './network';

export interface TownDefinition {
  network: Network;
  buildings: Building[];
  /** Number of the road and metres along its centre line */
  crossings: { road: number; along: number }[];
  /** Where every drive begins: on the way from one node to another, some metres after the first */
  start: { from: number; to: number; along: number };
}

/** A place to drive in. Everything else in the program asks it and knows nothing about its shape. */
export class Town {
  readonly network: Network;
  readonly buildings: readonly Building[];
  readonly crossings: readonly Crossing[];
  readonly start: Pose & { link: Link };
  /** Is this point inside a building? */
  readonly hitsBuilding: (p: Point) => boolean;
  /** Middle and size of the area with roads */
  readonly middle: Point;
  readonly size: number;

  constructor({ network, buildings, crossings, start }: TownDefinition) {
    this.network = network;
    this.buildings = buildings;
    this.crossings = crossings.map((c) => crossingOn(network.roads[c.road], c.along));
    this.hitsBuilding = wallsOf(buildings);
    const link = network.links.find((l) => l.from.id === start.from && l.to.id === start.to)!;
    this.start = { ...lanePoint(link, start.along), link };
    const points = network.roads.flatMap((r) => [...r.path.points]);
    const range = (values: number[]) => [Math.min(...values), Math.max(...values)];
    const [[x0, x1], [z0, z1]] = [range(points.map((p) => p.x)), range(points.map((p) => p.z))];
    this.middle = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
    this.size = Math.max(x1 - x0, z1 - z0);
  }
}

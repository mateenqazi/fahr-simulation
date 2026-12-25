import type { CarModel, Vehicle } from '../car';
import { wallsOf, type Block, type Building } from './buildings';
import { crossingOn, type Crossing } from './crossings';
import type { Point, Pose } from './geometry';
import { lanePoint } from './junctions';
import type { Link, Network } from './network';

/** A car that stands beside the road all the time */
export type ParkedCar = Vehicle & { model: CarModel };

export interface TownDefinition {
  name: string;
  network: Network;
  buildings: Building[];
  /** Number of the road and metres along its centre line */
  crossings: { road: number; along: number }[];
  /** Where every drive begins: on the way from one node to another, some metres after the first */
  start: { from: number; to: number; along: number };
  /** Real buildings with ground plans of any shape */
  blocks?: Block[];
  parked?: ParkedCar[];
  /** Trees away from the streets, for example in parks */
  trees?: Point[];
  /** How many cars drive around */
  cars?: number;
  /** Who made the map */
  credit?: string;
}

/** Behind the first car length of a closed street, so that everybody can see it from the junction, and at the end of the map */
function barriersOf(network: Network): Pose[] {
  return network.links.flatMap((link) => {
    const open = link.from.arms.length > 1;
    if (open && !link.road.closed) return [];
    return [link.path.beside(open ? link.from.reach + 4 : 1, 0)];
  });
}

/** A place to drive in. Everything else in the program asks it and knows nothing about its shape. */
export class Town {
  readonly network: Network;
  readonly name: string;
  readonly credit: string;
  readonly buildings: readonly Building[];
  readonly blocks: readonly Block[];
  readonly parked: readonly ParkedCar[];
  /** Where a street is closed or leaves the map */
  readonly barriers: readonly Pose[];
  readonly trees: readonly Point[];
  readonly carCount: number;
  readonly crossings: readonly Crossing[];
  readonly start: Pose & { link: Link };
  /** Is this point inside a building? */
  readonly hitsBuilding: (p: Point) => boolean;
  /** Middle and size of the area with roads */
  readonly middle: Point;
  readonly size: number;

  constructor({ name, network, buildings, crossings, start, blocks = [], parked = [], trees = [], cars = 10, credit = '' }: TownDefinition) {
    this.name = name;
    this.credit = credit;
    this.blocks = blocks;
    this.parked = parked;
    this.trees = trees;
    this.carCount = cars;
    this.network = network;
    this.buildings = buildings;
    this.crossings = crossings.map((c) => crossingOn(network.roads[c.road], c.along));
    this.barriers = barriersOf(network);
    this.hitsBuilding = wallsOf([...buildings, ...this.barriers.map((b) => ({ ...b, width: 7.4, depth: 0.3, height: 1, style: 0 }))], blocks);
    const link = network.links.find((l) => l.from.id === start.from && l.to.id === start.to)!;
    this.start = { ...lanePoint(link, start.along), link };
    const points = network.roads.flatMap((r) => [...r.path.points]);
    const range = (values: number[]) => [Math.min(...values), Math.max(...values)];
    const [[x0, x1], [z0, z1]] = [range(points.map((p) => p.x)), range(points.map((p) => p.z))];
    this.middle = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
    this.size = Math.max(x1 - x0, z1 - z0);
  }
}

import type { Vehicle } from '../car/geometry';
import { crossingOn, type Crossing } from './crossings';
import { angleBetween, type Point } from './geometry';
import { Grid } from './Grid';
import { blockersOf, clearing, PEOPLE, redTime, type Light } from './signals';
import type { Arrival, Link, Network, Node, Road } from './network';

/** The file that tools/importFords.mjs writes: road, tenths of a metre along it (or -1 and -2 for its two ends), and flags */
export interface FordFile {
  date?: string;
  /** The number of roads of the map to which it belongs */
  roads?: number;
  fords?: [road: number, along: number, flags: number][];
}

/**
 * A "Fußgängerfurt": a crossing between two broken lines. It is no zebra. With lights, people walk at green, and whoever
 * turns has to let them cross, although the car has green, too.
 */
export interface Ford extends Crossing {
  hasLights: boolean;
  /** A place in the middle of the road where people can wait */
  hasIsland: boolean;
  isTactile: boolean;
  forBicycles: boolean;
  /** The junction at which it is, or null along a road */
  node: Node | null;
  /** The light of the cars that cross it when they drive straight on; null where people have a light of their own or none */
  arrival: Arrival | null;
  /** All whose cars drive over it without turning: people walk while every one of them has red. */
  blockers: readonly Arrival[];
}

/** How long a ford is in the direction of the road, and the place of its middle before the edge of the junction */
export const FORD = 3;
/** The first one leaves one metre to the stop line. Where a street meets another at a sharp angle, that would be on the other road. */
const INSIDE = [2.4, 2.2, 2];
/** The line for cars, in metres before the middle of a crossing with lights along a road */
export const FORD_LINE = FORD / 2 + 1.2;

/**
 * Lights along a road: the seconds at which green, yellow and red end. Most of the time, cars have green. The real programs
 * are not known, but the rule for yellow is: 3 seconds at 50 km/h, 4 at 60 and 5 at 70, so that everybody can stop.
 * Red lasts as long as people need for the width of this road.
 */
function programOf({ road }: Ford) {
  const green = 34;
  const yellow = green + (road.limit > 60 ? 5 : road.limit > 50 ? 4 : 3);
  const all = yellow + PEOPLE.after + PEOPLE.green + clearing(road);
  return { green, yellow, red: all - 1, all };
}

/** Neighbours do not change at the same moment. */
const shiftOf = ({ x, z }: Point) => Math.abs(Math.round(x * 7 + z * 13)) % 53;

/** The light for cars at a crossing along a road */
export function lightAt(ford: Ford, time: number): Light {
  if (!ford.hasLights || ford.node) return 'green';
  const { green, yellow, red, all } = programOf(ford);
  const t = (time + shiftOf(ford)) % all;
  return t < green ? 'green' : t < yellow ? 'yellow' : t < red ? 'red' : 'redyellow';
}

/** May people begin to cross now? They need the whole way before the cars get green. */
export function mayWalk(ford: Ford, time: number) {
  if (!ford.hasLights) return false;
  if (!ford.node) {
    const { yellow, all } = programOf(ford);
    const t = (time + shiftOf(ford)) % all;
    return t >= yellow + PEOPLE.after && t + clearing(ford.road) <= all;
  }
  return ford.blockers.length > 0 && ford.blockers.every((arrival) => {
    const red = redTime(arrival, time);
    return !!red && red.since >= PEOPLE.after && red.until >= clearing(ford.road);
  });
}

/** The light that stops the cars which would drive over this arm of a junction: its own, or that of the arm on the other side */
function lightOver(node: Node, road: Road): Arrival | null {
  const arm = node.arms.find((a) => a.in.road === road);
  if (!arm) return null;
  if (arm.in.arrival.control === 'light' && !arm.in.closed) return arm.in.arrival;
  const opposite = node.arms.find(({ in: link }) => link.road !== road && !link.closed && link.arrival.control === 'light' && Math.abs(angleBetween(link.arrival.heading, arm.heading)) < 0.6);
  return opposite?.in.arrival ?? null;
}

/** Does a crossing there keep off the other roads of the junction? */
function isClear(node: Node, road: Road, inside: number) {
  const link = road.links.find((l) => l.from === node)!;
  const edge = [-road.half, 0, road.half].map((right) => link.path.beside(node.reach - inside - FORD / 2, right));
  return node.arms.every(({ out }) => out.road === road || edge.every((p) => {
    const { along, far } = out.path.project(p);
    return along <= 0 || far >= out.road.half - 0.01;
  }));
}

export class Fords {
  readonly all: Ford[] = [];
  private readonly grid = new Grid<Ford>(60);
  private readonly byNode = new Map<Node, Ford[]>();

  constructor({ roads, fords = [] }: FordFile, network: Network) {
    // A list from another version of the map would put crossings anywhere.
    if (roads !== network.roads.length) return;
    for (const [id, along, flags] of fords) {
      const road = network.roads[id];
      if (road.closed) continue;
      const isAtJunction = along < 0;
      const node = !isAtJunction ? null : along === -1 ? road.links[0].from : road.links[0].to;
      const arrival = node && lightOver(node, road);
      if (node && !arrival) continue;
      const before = node && node.reach - (INSIDE.find((inside) => isClear(node, road, inside)) ?? INSIDE[INSIDE.length - 1]);
      const metres = before === null ? along / 10 : along === -1 ? before : road.path.length - before;
      const ford: Ford = {
        ...crossingOn(road, metres), hasLights: !!(flags & 1), hasIsland: !!(flags & 2) && !node && !road.oneway, isTactile: !!(flags & 4), forBicycles: !!(flags & 16), node, arrival, blockers: node ? blockersOf(node, road).map((l) => l.arrival) : [],
      };
      this.all.push(ford);
      this.grid.add(ford, [ford]);
      if (node) this.byNode.set(node, [...(this.byNode.get(node) ?? []), ford]);
    }
  }

  near(p: Point, radius: number): Set<Ford> {
    return this.grid.near(p, radius);
  }

  /** The crossing over the road into which somebody turns */
  over(link: Link): Ford | undefined {
    return this.byNode.get(link.from)?.find((f) => f.road === link.road);
  }

  /** All on one road, for whoever needs free space along it */
  along(road: Road): Ford[] {
    const { path } = road;
    return [...this.near(path.pose(path.length / 2), path.length / 2 + 10)].filter((f) => f.road === road);
  }
}

export const isFord = (crossing: Crossing): crossing is Ford => 'hasLights' in crossing;

/** Metres from the front bumper to the line of the next crossing with lights along the road, and its light; null if there is none within `view` */
export function lightAhead(car: Vehicle, fords: Fords | undefined, time: number, ownLength: number, metresTo: (ford: Ford) => number | null, view = 60) {
  let nearest: { ford: Ford; distance: number; light: Light } | null = null;
  for (const ford of fords?.near(car, view) ?? []) {
    if (!ford.hasLights || ford.node) continue;
    const metres = metresTo(ford);
    if (metres === null) continue;
    const distance = metres - FORD_LINE - ownLength / 2;
    if (distance < -1 || distance > view || (nearest && distance > nearest.distance)) continue;
    nearest = { ford, distance, light: lightAt(ford, time) };
  }
  return nearest;
}

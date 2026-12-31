import { Bridges } from './bridges';
import { isInside } from './buildings';
import { CAR_MODELS, FLEET, type CarModel, type Vehicle } from '../car';
import { seeded } from '../random';
import { isNear, wallsOf, type Block, type Building, type Tower } from './buildings';
import { firstLane } from './busLanes';
import { crossingOn, type Crossing } from './crossings';
import { paintedBand } from './cycleways';
import type { Point, Pose } from './geometry';
import { Grid } from './Grid';
import { lanePoint } from './lanes';
import { HALF_ROAD, type Link, type Network, type Road } from './network';
import { bayRowsOf, carsInBays, hasRoomAtKerb, taggedShare, type BayRow } from './parking';
import type { RoadTags } from './roadTags';
import type { Timetable } from '../transit/timetable';

/** A car that stands beside the road all the time */
export type ParkedCar = Vehicle & {
  model: CarModel;
  /** Metres above the road, for a place behind the kerb */
  up?: number;
};

/** Water, a forest or a park. The first line is the border, the others are islands. */
/** Metres of pavement on both sides of a bridge */
const BRIDGE_PAVEMENT = 4;

export interface Land {
  kind: 'water' | 'forest' | 'park';
  rings: Point[][];
}

/** Something with a real name by which people know the area */
export interface Landmark extends Point {
  kind: 'church' | 'school' | 'hospital' | 'culture' | 'public' | 'tower' | 'park' | 'mall' | 'university' | 'tramStop';
  name: string;
}

/** What stands in one square of a large town */
export interface Square {
  key: string;
  /** The corner in the north-west */
  x: number;
  z: number;
  blocks: Block[];
  trees: Point[];
}

/** Large towns are loaded in squares. */
export interface Squares {
  /** Tall silhouettes remain visible beyond the loaded streets. */
  skyline?: Tower[];
  /** Length of a side in metres */
  size: number;
  has(key: string): boolean;
  load(key: string): Promise<Pick<Square, 'blocks' | 'trees'>>;
}

export interface TownDefinition {
  name: string;
  network: Network;
  buildings: Building[];
  /** Number of the road and metres along its centre line */
  crossings: { road: number; along: number }[];
  /** Where every drive begins: on the way from one node to another, some metres after the first */
  start: { from: number; to: number; along: number };
  squares?: Squares;
  land?: Land[];
  landmarks?: Landmark[];
  /** Do cars stand on both sides of the one-way streets? */
  hasParkedCars?: boolean;
  /** How many cars drive around */
  cars?: number;
  /** Who made the map */
  credit?: string;
}

export type Barrier = Pose & { width: number };

/** Closed streets, seen from the junction behind the first car length, and one-way streets that begin at the edge of the map */
function barriersOf(network: Network): Barrier[] {
  return network.links.flatMap((link) => {
    const width = 2 * link.road.half - 0.6;
    if (link.from.arms.length > 1) return link.road.closed ? [{ ...link.path.beside(link.from.reach + 4, 0), width }] : [];
    return link.road.links.some((l) => l.isDeadEnd) ? [] : [{ ...link.path.beside(1, 0), width }];
  });
}

/** Metres without parked cars before junctions and zebra crossings, as the law wants it, and the place for one car */
const FREE = { junction: 6, zebra: 8, start: 11, narrower: 18 };
const PLACE = 6.3;
/** Metres that buildings reach from their first corner; in Frankfurt, 80 of 122,713 are longer. */
const LONG = 200;

/** A place to drive in. Everything else in the program asks it and knows nothing about its shape. */
export class Town {
  profiles?: Record<number, [number, number][]>;
  cover?: [number, number][];
  details?: import('./details').StreetDetails;
  /** Real shops, stops and street furniture; only Frankfurt has them. */
  life?: import('./life').StreetLife;
  /** Lines of buses and trams with their usual frequency; missing where no timetable is known */
  timetable?: Timetable;
  /** Real surface and parking of the streets */
  tags?: RoadTags;
  readonly network: Network;
  readonly bridges: Bridges;
  readonly name: string;
  readonly credit: string;
  readonly buildings: readonly Building[];
  readonly land: readonly Land[];
  /** Where a street is closed or leaves the map */
  readonly barriers: readonly Barrier[];
  readonly carCount: number;
  readonly crossings: readonly Crossing[];
  readonly start: Pose & { link: Link };
  /** Middle and size of the area with roads */
  readonly middle: Point;
  readonly size: number;
  /** Does it load on the way? Then traffic and people stay around the driver. */
  readonly squares?: Squares;
  /** The squares that are there now */
  readonly loaded = new Map<string, Square>();
  private readonly walls = new Map<string, (p: Point) => boolean>();
  private readonly waiting = new Map<string, Promise<void>>();
  /** Squares whose houses could not be loaded, for example without connection */
  private readonly missing = new Set<string>();
  private readonly solid: (p: Point) => boolean;
  private readonly crossingGrid = new Grid<Crossing>(60);
  private readonly landGrid = new Grid<Land>(500);
  private readonly landmarkGrid = new Grid<Landmark>(200);
  private readonly parking = new Map<Road, ParkedCar[]>();
  private readonly rows = new Map<Road, BayRow[]>();
  private night = false;
  private readonly hasParkedCars: boolean;

  constructor({ name, network, buildings, crossings, start, squares, land = [], landmarks = [], hasParkedCars = false, cars = 10, credit = '' }: TownDefinition) {
    this.name = name;
    this.credit = credit;
    this.land = land;
    this.squares = squares;
    this.hasParkedCars = hasParkedCars;
    this.carCount = cars;
    this.network = network;
    this.bridges = new Bridges(network);
    this.buildings = buildings;
    this.crossings = crossings.map((c) => crossingOn(network.roads[c.road], c.along));
    for (const c of this.crossings) this.crossingGrid.add(c, [c]);
    for (const l of land) {
      // The whole box counts: a forest is wider than a square of the grid.
      const [xs, zs] = [l.rings[0].map((p) => p.x), l.rings[0].map((p) => p.z)];
      this.landGrid.add(l, [{ x: Math.min(...xs), z: Math.min(...zs) }, { x: Math.max(...xs), z: Math.max(...zs) }]);
    }
    for (const l of landmarks) this.landmarkGrid.add(l, [l]);
    this.barriers = barriersOf(network);
    this.solid = wallsOf([...buildings, ...this.barriers.map((b) => ({ ...b, depth: 0.3, height: 1, style: 0 }))]);
    const link = network.links.find((l) => l.from.id === start.from && l.to.id === start.to)!;
    this.start = { ...lanePoint(link, start.along, firstLane(link)), link };
    const box = [Infinity, -Infinity, Infinity, -Infinity];
    for (const { path } of network.roads)
      for (const { x, z } of path.points) [box[0], box[1], box[2], box[3]] = [Math.min(box[0], x), Math.max(box[1], x), Math.min(box[2], z), Math.max(box[3], z)];
    this.middle = { x: (box[0] + box[1]) / 2, z: (box[2] + box[3]) / 2 };
    this.size = Math.max(box[1] - box[0], box[3] - box[2]);
  }

  /** Is this point inside a building? In a large town, only the loaded squares are known. */
  readonly hitsBuilding = (p: Point) => {
    if (this.solid(p)) return true;
    if (!this.squares) return false;
    const [i, j] = this.squareAt(p);
    // A building belongs to the square of its first corner and may reach into the next one.
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) if (this.walls.get(`${a}_${b}`)?.(p)) return true;
    return false;
  };

  crossingsNear(p: Point, radius: number): Set<Crossing> {
    return this.crossingGrid.near(p, radius);
  }

  /** Crossings for people that are no zebras; only Frankfurt has them. */
  fords?: import('./fords').Fords;

  /** Hills; only where heights were imported. Everything else is flat. */
  terrain?: import('./terrain').Terrain;

  /** Raised parts of the roads and lowered kerbs; only where the map knows them */
  relief?: import('./relief').Relief;

  /** Zebra crossings, and those between broken lines: nobody parks or builds something on any of them. */
  walkwaysNear(p: Point, radius: number): Iterable<Crossing> {
    const zebras = this.crossingsNear(p, radius);
    return this.fords ? [...zebras, ...this.fords.near(p, radius)] : zebras;
  }

  /** Is this point in a river or lake, and not on a bridge with its pavements? */
  isInWater(p: Point) {
    for (const { kind, rings: [outline, ...islands] } of this.landGrid.near(p, 1)) {
      if (kind !== 'water' || !isInside(p, outline) || islands.some((ring) => isInside(p, ring))) continue;
      const { road, far } = this.network.locate(p);
      return far > road.half + BRIDGE_PAVEMENT;
    }
    return false;
  }

  /** Water, forests and parks near a place */
  landNear(p: Point, radius: number): Set<Land> {
    return this.landGrid.near(p, radius);
  }

  /** Known places around a point */
  landmarksNear(p: Point, radius: number): Landmark[] {
    return [...this.landmarkGrid.near(p, radius)].filter((l) => Math.hypot(l.x - p.x, l.z - p.z) < radius);
  }

  /** The rows of places behind the kerb of this road */
  bayRowsOn(road: Road): readonly BayRow[] {
    let rows = this.rows.get(road);
    if (!rows) this.rows.set(road, (rows = this.hasParkedCars ? bayRowsOf(this, road) : []));
    return rows;
  }

  /** At night, more places are taken. The drive says it before anybody asks for the cars. */
  get isNight() {
    return this.night;
  }

  set isNight(night: boolean) {
    if (night === this.night) return;
    this.night = night;
    this.parking.clear();
  }

  /** The cars that stand beside this road; always the same ones */
  parkedOn(road: Road): readonly ParkedCar[] {
    let cars = this.parking.get(road);
    if (!cars) this.parking.set(road, (cars = this.hasParkedCars ? [...(hasRoomAtKerb(road) ? this.park(road) : []), ...carsInBays(this, this.bayRowsOn(road))] : []));
    return cars;
  }

  *parkedNear(p: Point, radius: number): Generator<ParkedCar> {
    if (!this.hasParkedCars) return;
    for (const road of this.network.roadsNear(p, radius)) yield* this.parkedOn(road);
  }

  private park(road: Road) {
    const { id, path, links } = road;
    const random = seeded(60325 + id * 31);
    const zebras = [...this.walkwaysNear(path.pose(path.length / 2), path.length / 2 + 10)].filter((c) => c.road === road);
    const cars: ParkedCar[] = [];
    // Where a two-way street goes on as this one, everybody moves from the right lane to the middle. That needs room.
    const isNarrower = links[0].from.arms.length === 2 && links[0].from.arms.some((arm) => !arm.out.road.oneway);
    const [start, end] = [links[0].from.reach + (isNarrower ? FREE.narrower : FREE.junction), path.length - links[0].to.reach - FREE.junction];
    for (const side of [-1, 1]) {
      // Nobody may park on a cycle lane.
      if (paintedBand(links[side > 0 ? 0 : 1])) continue;
      for (let s = start + PLACE / 2; s < end - PLACE / 2; s += PLACE) {
        const [there, which, shift] = [random(), random(), random()];
        const along = s + (shift - 0.5) * 0.7;
        // Half of the places are taken where nobody has mapped the parking.
        if (there > (taggedShare(this, road, side, along) ?? 0.5) || zebras.some((z) => Math.abs(z.metres - along) < FREE.zebra)) continue;
        // On bent streets, a car needs more room.
        if (path.bends.some((b) => Math.abs(b.at - along) < 4 && b.radius < 45)) continue;
        const model = FLEET[Math.floor(which * FLEET.length)];
        const size = CAR_MODELS[model];
        const place = path.beside(along, side * (HALF_ROAD - 0.12 - size.width / 2));
        if (Math.hypot(place.x - this.start.x, place.z - this.start.z) > FREE.start) cars.push({ ...place, speed: 0, size, model });
      }
    }
    return cars;
  }

  squareAt({ x, z }: Point): [number, number] {
    const size = this.squares?.size ?? Infinity;
    return [Math.floor(x / size), Math.floor(z / size)];
  }

  /** Loads all squares of which a part is closer than `radius`, and forgets those far away. */
  async loadAround(p: Point, radius: number) {
    if (!this.squares) return;
    const { size } = this.squares;
    const wanted: Promise<void>[] = [];
    for (let i = Math.floor((p.x - radius) / size); i <= Math.floor((p.x + radius) / size); i++)
      for (let j = Math.floor((p.z - radius) / size); j <= Math.floor((p.z + radius) / size); j++) wanted.push(this.loadSquare(i, j));
    for (const [key, { x, z }] of this.loaded)
      if (Math.abs(x + size / 2 - p.x) > radius + size * 1.5 || Math.abs(z + size / 2 - p.z) > radius + size * 1.5) {
        this.loaded.delete(key);
        this.walls.delete(key);
        this.missing.delete(key);
      }
    await Promise.all(wanted);
  }

  /** Are there streets without their houses? `loadAround` asks for them again. */
  get hasMissing() {
    return this.missing.size > 0;
  }

  /** The houses around any place. What is loaded around the driver stays as it is. */
  async blocksNear(p: Point, radius: number): Promise<Block[]> {
    if (!this.squares) return [];
    const { has, load } = this.squares;
    // A building belongs to the square of its first corner, and may reach far into the next one.
    const wide = radius + LONG;
    const [[left, top], [right, bottom]] = [this.squareAt({ x: p.x - wide, z: p.z - wide }), this.squareAt({ x: p.x + wide, z: p.z + wide })];
    const lists: (Block[] | Promise<Block[]>)[] = [];
    for (let i = left; i <= right; i++)
      for (let j = top; j <= bottom; j++) {
        const key = `${i}_${j}`;
        const there = this.loaded.get(key);
        if (there) lists.push(there.blocks);
        else if (has(key)) lists.push(load(key).then(({ blocks }) => blocks, () => []));
      }
    return (await Promise.all(lists)).flat().filter((block) => isNear(block, p, radius));
  }

  private loadSquare(i: number, j: number): Promise<void> {
    const key = `${i}_${j}`;
    if (this.loaded.has(key) && !this.missing.has(key)) return Promise.resolve();
    const { size, has, load } = this.squares!;
    const put = ({ blocks, trees }: Pick<Square, 'blocks' | 'trees'>) => {
      this.walls.set(key, wallsOf([], blocks));
      this.loaded.set(key, { key, x: i * size, z: j * size, blocks, trees });
      this.waiting.delete(key);
      this.missing.delete(key);
    };
    // Without connection, the square stays empty until the next try; the streets are known anyway.
    const fail = () => {
      if (!this.loaded.has(key)) put({ blocks: [], trees: [] });
      this.waiting.delete(key);
      this.missing.add(key);
    };
    let job = this.waiting.get(key);
    if (!job) {
      job = has(key) ? load(key).then(put, fail) : Promise.resolve(put({ blocks: [], trees: [] }));
      if (has(key)) this.waiting.set(key, job);
    }
    return job;
  }
}

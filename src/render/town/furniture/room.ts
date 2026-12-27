import { cycleBands, ZEBRA, type Point, type Road, type Town } from '../../../core/town';
import { markets } from '../../../core/town/transport.json';
import { Grid } from '../../../core/town/Grid';
import { stallSite } from '../markets';
import type { Part } from '../part';

/** Metres between the kerb and the edge of a thing */
export const KERB = 0.6;
/** The streets of the simulator are simpler than the real ones: a thing may move so many metres to stand behind the kerb. */
export const MOST = 3;
/** Half the width of a tram with some air, and of a cycle track that is drawn apart from the road */
const HALF_TRAM = 1.45, HALF_TRACK = 0.95;
/** The pavement before a zebra crossing stays free, so that people can be seen. */
const BEFORE_ZEBRA = 3;

const AROUND = Array.from({ length: 8 }, (_, k) => ({ x: Math.cos((k * Math.PI) / 4), z: Math.sin((k * Math.PI) / 4) }));
/** Other places for a thing, the nearest first */
const ASIDE = [0.5, 1, 1.5, 2, 2.5, 3].flatMap((far) => Array.from({ length: 12 }, (_, k) => ({ x: far * Math.cos((k * Math.PI) / 6), z: far * Math.sin((k * Math.PI) / 6), far })));

interface Taken extends Point {
  r: number;
}

/** Knows what is already there in one square, and finds free places on the pavement. */
export class Room {
  private readonly taken = new Grid<Taken>(8);
  /** Trees and traffic lights that have been noted */
  private known = 0;

  constructor(private readonly part: Part) {
    const { square, town } = part;
    if (!square || !town.squares) return;
    const middle = { x: square.x + town.squares.size / 2, z: square.z + town.squares.size / 2 };
    for (const market of markets) {
      if (Math.max(Math.abs(market.x - middle.x), Math.abs(market.z - middle.z)) > town.squares.size / 2) continue;
      const site = stallSite(town, market);
      if (site) this.take(site, 1.9);
    }
  }

  take({ x, z }: Point, r: number) {
    this.taken.add({ x, z, r }, [{ x, z }], r);
  }

  private isTaken(p: Point, r: number) {
    const { objects = [] } = this.part;
    for (; this.known < objects.length; this.known++) this.take(objects[this.known], 0.3);
    for (const o of this.taken.near(p, r)) if (Math.hypot(o.x - p.x, o.z - p.z) < o.r + r) return true;
    return false;
  }

  /** Can a round thing stand here: beside the road, the rails, the cycle tracks and the houses? */
  isFree(p: Point, r: number) {
    if (this.isTaken(p, r)) return false;
    const { town } = this.part;
    const { network } = town;
    if (network.junctionAt(p) || network.onRoad(p) || town.hitsBuilding(p)) return false;
    for (const { x, z } of AROUND) {
      if (network.onRoad({ x: p.x + x * (r + KERB), z: p.z + z * (r + KERB) })) return false;
      if (town.hitsBuilding({ x: p.x + x * (r + 0.1), z: p.z + z * (r + 0.1) })) return false;
    }
    const { road, along, right } = network.locate(p);
    for (const band of cycleBands(road)) {
      if (!band.isTrack) continue;
      const isBack = band.link !== road.links[0];
      const [s, side] = isBack ? [road.path.length - along, -right] : [along, right];
      if (s > band.start - r && s < band.end + r && side > band.from - r && side < band.to + r) return false;
    }
    for (const c of town.crossingsNear(p, 12)) {
      const [x, z] = [p.x - c.x, p.z - c.z];
      if (Math.abs(x * c.along.x + z * c.along.z) < ZEBRA / 2 + 0.4 + r && Math.abs(x * c.across.x + z * c.across.z) < c.road.half + BEFORE_ZEBRA + r) return false;
    }
    for (const { a, b, kind, separated } of town.details?.lines.near(p, 3) ?? []) {
      if (!separated && toLine(p, a, b) < (kind === 'cycle' ? HALF_TRACK : HALF_TRAM) + r) return false;
    }
    return true;
  }

  /** Is a rectangle free? `yaw` turns its front, the side of `deep`, as in a picture. */
  fits(p: Point, yaw: number, wide: number, deep: number) {
    const [columns, rows] = [Math.max(1, Math.ceil(wide)), Math.max(1, Math.ceil(deep))];
    // The corners fail most often, so ask them first.
    const cells: [number, number][] = [];
    for (let i = 0; i <= columns; i++) for (let j = 0; j <= rows; j++) cells.push([i / columns - 0.5, j / rows - 0.5]);
    cells.sort((a, b) => Math.hypot(...b) - Math.hypot(...a));
    return cells.every(([a, b]) => this.isFree(beside(p, yaw, a * wide, b * deep), 0.15));
  }

  /** The nearest free place, or null if the thing would have to move too far */
  settle(p: Point, r: number): Point | null {
    const search = this.search(p, r, (q) => this.isFree(q, r));
    for (;;) {
      const step = search.next();
      if (step.done) return step.value;
    }
  }

  /** The same for larger things, where each place takes longer: it stops now and then, so that the picture goes on. */
  *search(p: Point, r: number, isFree: (q: Point) => boolean): Generator<void, Point | null> {
    const { network } = this.part.town;
    const { road, along, far } = network.locate(p);
    const missing = road.half + KERB + r + 0.05 - far;
    const isOn = along > 0 && along < road.path.length;
    if (isOn && missing > MOST) return null;
    if (missing <= 0 || !isOn) {
      if (isFree(p)) return p;
    } else if (far > 0.1) {
      // Straight away from the road: a row of things stays a row.
      const foot = road.path.pose(along);
      const q = { x: p.x + ((p.x - foot.x) / far) * missing, z: p.z + ((p.z - foot.z) / far) * missing };
      if (isFree(q)) return q;
    }
    let tried = 0;
    for (const { x, z, far: moved } of ASIDE) {
      if (isOn && moved < missing) continue;
      if (++tried % 4 === 0) yield;
      const q = { x: p.x + x, z: p.z + z };
      if (isFree(q)) return q;
    }
    return null;
  }
}

const rooms = new WeakMap<Part, Room>();
/** Lamps and furniture of one square share it. */
export function roomOf(part: Part) {
  let room = rooms.get(part);
  if (!room) rooms.set(part, (room = new Room(part)));
  return room;
}

/** A place seen from a thing whose front looks to `yaw`: `right` and `ahead` are x and z of its model. */
export const beside = ({ x, z }: Point, yaw: number, right: number, ahead: number): Point => ({
  x: x + right * Math.cos(yaw) + ahead * Math.sin(yaw), z: z - right * Math.sin(yaw) + ahead * Math.cos(yaw),
});

function toLine(p: Point, a: Point, b: Point) {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

export interface Beside {
  road: Road;
  /** Turns the front of a model to the road */
  yaw: number;
  /** Metres from the kerb; negative on the road */
  kerb: number;
  /** 1 on the right of the centre line, -1 on the left */
  side: 1 | -1;
  along: number;
}

/** The nearest road, seen from a thing */
export function roadBeside(town: Town, p: Point): Beside {
  const { road, along, right, far } = town.network.locate(p);
  const foot = road.path.pose(Math.min(road.path.length, Math.max(0, along)));
  return { road, along, side: right < 0 ? -1 : 1, kerb: far - road.half, yaw: Math.atan2(foot.x - p.x, foot.z - p.z) };
}

/** Farther than about this from all roads, nobody sees small things from a car, and the search for the next road would take long. */
const IN_SIGHT = 80;

/** The mapped things of one square that can be seen from a road; those on its edge belong to one square only. */
export function inSquare<T extends Point>(part: Part, items: Iterable<T>, space = 0): T[] {
  const { square, town } = part;
  if (!square || !town.squares) return [];
  const { size } = town.squares;
  return [...items].filter((p) => p.x >= square.x - space && p.x < square.x + size + space && p.z >= square.z - space && p.z < square.z + size + space && town.network.roadsNear(p, IN_SIGHT).size > 0);
}

export const middleOf = ({ square, town }: Part): Point => ({ x: square!.x + town.squares!.size / 2, z: square!.z + town.squares!.size / 2 });

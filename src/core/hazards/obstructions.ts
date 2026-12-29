import { tramLinks } from './tram';
import { CAR_MODELS, FLEET, type CarModel, type Vehicle } from '../car';
import { seeded } from '../random';
import { paintedBand, type Link, type Point, type Road, type Town } from '../town';

export type ObstructionKind = 'roadworks' | 'delivery' | 'narrow';

/** Something that blocks a part of one lane. Whoever has it on their side gives way. */
export interface Obstruction {
  kind: ObstructionKind;
  /** The direction whose lane is blocked */
  link: Link;
  /** Metres along the link */
  from: number;
  to: number;
  /** Metres from the right kerb to its edge */
  width: number;
  /** What a car can hit */
  bodies: readonly (Vehicle & { model?: CarModel })[];
}

/** Metres on which a car moves to the side before the obstacle and back behind it */
export const RAMP = 14;
/** Metres that stay free before a junction, besides the ramps */
const CLEAR = 14;
/** Free space beside the obstacle */
const SIDE = 0.45;
const WIDTH: Record<ObstructionKind, number> = { roadworks: 2.5, delivery: 2.2, narrow: 2.05 };
const LENGTH: Record<ObstructionKind, number> = { roadworks: 11, delivery: 6.2, narrow: 11.5 };

const zebrasOn = (town: Town, road: Road) => [...town.walkwaysNear(road.path.pose(road.path.length / 2), road.path.length / 2 + 10)].filter((c) => c.road === road);

/** Can people drive around something here, one after the other? */
export function isNarrowable(town: Town, road: Road) {
  const [there] = road.links;
  if (road.oneway || road.closed || there.lanes.length > 1 || road.limit > 50 || road.links.some((l) => l.closed)) return false;
  return road.path.bends.every((b) => b.radius > 70) && !zebrasOn(town, road).length;
}

function bodiesOf(kind: ObstructionKind, link: Link, from: number, to: number, random: () => number): Obstruction['bodies'] {
  const beside = (along: number, width: number) => link.path.beside(along, link.road.half - 0.12 - width / 2);
  if (kind === 'roadworks') return [{ ...link.path.beside((from + to) / 2, link.road.half - WIDTH.roadworks / 2), speed: 0, size: { length: to - from, width: WIDTH.roadworks } }];
  const car = (model: CarModel, along: number) => ({ ...beside(along, CAR_MODELS[model].width), speed: 0, size: CAR_MODELS[model], model });
  if (kind === 'delivery') return [car('van', (from + to) / 2)];
  return [0.27, 0.77].map((share) => car(FLEET.filter((m) => m !== 'van')[Math.floor(random() * 8)], from + share * (to - from)));
}

export function obstructionOn(link: Link, kind: ObstructionKind, middle: number, random: () => number): Obstruction {
  const [from, to] = [middle - LENGTH[kind] / 2, middle + LENGTH[kind] / 2];
  return { kind, link, from, to, width: WIDTH[kind], bodies: bodiesOf(kind, link, from, to, random) };
}

/** Decides for each road whether something stands there. The same seed gives the same obstacles. */
export class Obstructions {
  private readonly known = new Map<Road, Obstruction[]>();
  /** Things that belong to an exercise */
  extra: Obstruction[] = [];
  /** Things that a test has put on a road before the driver could see it. They stay for the whole drive. */
  private readonly planned = new Map<Road, Obstruction>();

  /** Puts an obstacle on a free road, if one can drive around it there. */
  plan(link: Link, along: number, random: () => number): Obstruction | null {
    const { road } = link;
    if (!isNarrowable(this.town, road) || this.on(road).length || road.links.some((l) => tramLinks(this.town).has(l))) return null;
    const kind: ObstructionKind = random() < 0.5 ? 'roadworks' : 'delivery';
    const room = LENGTH[kind] / 2 + RAMP + CLEAR;
    if (along < link.from.reach + room || along > link.path.length - link.to.reach - room) return null;
    // Not on top of a parked car
    const isTaken = this.town.parkedOn(road).some((p) => {
      const at = link.path.project(p);
      return Math.abs(at.along - along) < LENGTH[kind] / 2 + 3 && at.right > 0 && at.right < road.half + 0.5;
    });
    if (isTaken) return null;
    const o = obstructionOn(link, kind, along, random);
    this.planned.set(road, o);
    return o;
  }

  /** Changes whenever something is put on a road or taken away during a drive */
  get added() {
    return this.extra.length + this.planned.size;
  }

  constructor(private readonly town: Town, private readonly seed: number, private readonly share: number, private readonly free: Point) {}

  on(road: Road): readonly Obstruction[] {
    let list = this.known.get(road);
    if (!list) this.known.set(road, (list = this.make(road)));
    const extra = this.extra.filter((o) => o.link.road === road);
    const planned = this.planned.get(road);
    // An exercise needs the road for itself.
    return extra.length ? extra : planned ? [planned] : list;
  }

  /** The obstacles that a car sees in its own lane */
  readonly of = (link: Link) => this.on(link.road).filter((o) => o.link === link);

  *near(p: Point, radius: number): Generator<Obstruction> {
    for (const road of this.town.network.roadsNear(p, radius)) yield* this.on(road);
  }

  private make(road: Road): Obstruction[] {
    if (!this.share || !isNarrowable(this.town, road) || road.links.some(link => tramLinks(this.town).has(link))) return [];
    const random = seeded(this.seed + road.id * 7919);
    if (random() > this.share) return [];
    const link = road.links[random() < 0.5 ? 0 : 1];
    // Residential streets are narrow because of parked cars, but not where a cycle lane forbids parking.
    const kind: ObstructionKind = random() < (road.limit <= 30 ? 0.6 : 0.2) && !paintedBand(link) ? 'narrow' : random() < 0.5 ? 'roadworks' : 'delivery';
    const room = LENGTH[kind] / 2 + RAMP + CLEAR;
    const [first, last] = [link.from.reach + room, link.path.length - link.to.reach - room];
    if (last < first) return [];
    const o = obstructionOn(link, kind, first + random() * (last - first), random);
    // Nobody starts in front of an obstacle.
    return o.bodies.some((b) => Math.hypot(b.x - this.free.x, b.z - this.free.z) < 45) ? [] : [o];
  }
}

/** How far a car of this width goes to the left of its usual line, at a place along the link. The line is `offset` metres beside the middle of the lane. */
export function detourAt(o: Obstruction, along: number, width: number, offset = 0) {
  const lane = o.link.lanes[0];
  const wanted = Math.min(0, o.link.road.half - o.width - SIDE - width / 2 - lane - offset);
  const share = Math.min(1, Math.max(0, along < o.from ? 1 - (o.from - 3 - along) / RAMP : 1 - (along - o.to - 3) / RAMP));
  return wanted * share * share * (3 - 2 * share);
}

import { BRIDGES } from '../simulationConfig';
import { dress, FLEET, forward, lookOf, overlap, sizeOfModel, type CarState, type SpecialModel, type Vehicle, type VehicleModel } from '../car';
import { visibilityOf, type Conditions } from '../conditions';
import { SPECIALS, tramLinks, type Density, type Hazards } from '../hazards';
import { busPlacesOn, tramWay } from '../hazards/tram';
import { areApart, busLaneOf, cycleOf, exitsOf, firstLane, laneAt, PRACTICE_TOWN, type Link, type Node, type Point, type Town, isFord } from '../town';
import { CROWDS, drawOf, pick, roomOn, towards, type Crowd } from './crowd';
import { Demand, type Kind } from './demand';
import { windowFor, type Window } from '../transit/calendar';
import type { Line } from '../transit/timetable';
import { mayClear, mayEnter } from './enter';
import { approachOf, hasRed, sameNode, sameSide, waysMeet, type Approach } from './priority';
import { TrafficCar } from './TrafficCar';

const FREE_AT_START = 45;

/** Metres up to which a road is short */
const SHORT = 45;
/** Vehicles from this length on are long */
const LONG = 8;
/** In a bend nobody crosses, but two lanes may end in one. */
const isOnlyBend = (link: Link, exit: Link) => link.arrival.control === 'bend' && !link.arrival.level && link.lanes.length <= exit.lanes.length;

/** In busy times, the others let somebody go who has stood at the line for so many seconds. Nobody is polite for longer than this. */
const LET_GO = { after: 30, longest: 5 };
/** At a light, everybody stands for a while: only who did not get through in a whole cycle has waited too long. */
const hasStoodLong = (car: TrafficCar) => {
  const { arrival } = car.here.link;
  return car.stood > (arrival.control === 'light' ? cycleOf(arrival) + 6 : LET_GO.after);
};

/** Metres between the lines of two cars, one of which drives past the other one in a junction */
const BESIDE = 2.3;
/** Would this car touch somebody from the same lane who waits in the junction to turn left, `at` metres into it? */
function passesClose(me: Approach, o: Approach, at: number) {
  if (o.arrival !== me.arrival || o.lane !== me.lane || o.exit === me.exit) return false;
  let metres = 0;
  return o.way.some((p, k) => {
    if (k) metres += Math.hypot(p.x - o.way[k - 1].x, p.z - o.way[k - 1].z);
    return metres > at - o.length && metres < at + 0.5 && me.way.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < BESIDE);
  });
}

export interface Player {
  car: CarState;
  signal: number;
}

/** In a large town, the cars drive only around the player. Those far away begin anew, but never closer than this; see also `Crowd`. */
const NEAR = 190;
/** In front of the driver, within this angle, cars neither come nor go: a straight street can be seen for a long way. */
const VIEW = { cos: Math.cos(0.82), mirror: 320, metres: 520 };
/** A new car needs so many free metres in its lane. */
const ROOM = 34;
const LOOK_EVERY = 0.5;
/** In a queue: metres from the junction to the first bumper, and between two cars */
const QUEUE = { line: 1.6, gap: 2.4 };

/**
 * Where the rails of the simulator end, a tram must not stand in the way for ever. It begins with so many metres of rails before it, or at
 * least the smaller number where there is nothing better. Near the end it goes as soon as nobody sees it, and in any case after some seconds.
 */
const RAILS = { long: 700, least: 200, end: 150, near: 60, stands: 8 };

/** An emergency vehicle comes after so many seconds, so many metres behind the driver, and leaves when it is far away. */
const EMERGENCY = { first: 70, pause: 150, spread: 90, behind: 130, gone: 220, longest: 75 };
/** Others make way when the siren is so many metres away. */
const HEARD = 75;

/** Is this car on the way of the siren, in front of it? */
export function hears(car: Vehicle, siren: Vehicle) {
  const [dx, dz] = [car.x - siren.x, car.z - siren.z];
  if (Math.hypot(dx, dz) > HEARD) return false;
  const f = forward(siren.heading);
  const [ahead, side] = [dx * f.x + dz * f.z, dz * f.x - dx * f.z];
  return ahead > -4 && Math.abs(side) < 12 && Math.abs(Math.cos(car.heading - siren.heading)) > 0.8;
}

/** Metres of a practised stop: from the player to the middle of the vehicle's place at least, and from there back to where it begins */
const MEET = { least: 52, before: 22 };

/** How full buses and trams are; estimated, not counted */
const FILLED: Record<Density, number> = { quiet: 0.08, light: 0.18, normal: 0.3, dense: 0.45, rush: 0.65 };

/**
 * Buses and trams of a timetable. Between stops, junctions and lights they move at about `speed` m/s on average, which says how many of them are on
 * the roads around the driver. Two of the same line keep the part `headway` of the time between two departures, and at least `apart` metres.
 */
const SCHEDULE = { speed: 5, headway: 0.35, apart: 130, most: 600, look: 3 };

/** All other cars in the town. */
export class Traffic {
  readonly cars: TrafficCar[] = [];
  private untilLook = LOOK_EVERY;
  /** In the real city with a known time of the day: how much traffic belongs to the place of the driver */
  private readonly demand: Demand | null = null;
  private readonly crowd: Crowd;
  private readonly density: Density;
  /** The hour of the timetable in which this drive takes place; null without conditions */
  readonly window: Window | null;
  private untilSchedule = 0;
  /** The people at the stops around the driver; without them, only their number counts. */
  welcome: TrafficCar['welcome'] = null;
  /** Where the traffic gathers, and the number of cars on each road */
  private middle: Point;
  private readonly sight: number;
  private readonly onRoads = new Map<Link, number>();

  constructor(
    private readonly random: () => number = Math.random, start?: Vehicle, private readonly grip = 1, count?: number, private readonly town: Town = PRACTICE_TOWN,
    private readonly hazards: Hazards | null = null, conditions?: Conditions,
  ) {
    this.window = conditions ? windowFor(conditions) : null;
    this.sight = conditions ? visibilityOf(conditions) : Infinity;
    const { network } = town;
    const middle = start ?? town.start;
    this.middle = { x: middle.x, z: middle.z };
    this.density = hazards?.settings.density ?? 'normal';
    this.crowd = CROWDS[this.density];
    const links = network.nodes.flatMap((node) => node.arms.map((arm) => arm.in)).filter((link) => !link.closed && (!town.squares || this.isAround(link, middle, 0)));
    if (conditions && town.squares) this.demand = new Demand(town, conditions, count ?? town.carCount, middle);
    const wanted = this.demand?.count ?? count ?? town.carCount;
    if (this.crowd.gathers) this.addQueues(links, start ? FREE_AT_START : 0, wanted * this.crowd.queued);
    const isFree = (car: TrafficCar) => (!start || Math.hypot(car.x - start.x, car.z - start.z) > FREE_AT_START) && (!this.crowd.gathers || (this.isAlone(car, null) && !this.beginsAtObstacle(car))) && this.keepsApart(car, null);
    while (this.cars.length < wanted && links.length) {
      const [link] = links.splice(this.demand ? links.indexOf(pick(links, this.attraction, random)) : Math.floor(random() * links.length), 1);
      const car = this.carOn(link, this.cars.length);
      if (isFree(car)) this.cars.push(car);
    }
    this.normal = this.cars.length;
    if (hazards?.settings.hazards) this.addSpecials(middle);
    this.untilEmergency = EMERGENCY.first + (hazards ? random() * EMERGENCY.spread : 0);
  }

  /** At busy junctions, cars wait already when the drive begins: on several arms, one behind the other. */
  private addQueues(links: readonly Link[], free: number, wanted: number) {
    const { random, middle, crowd, cars } = this;
    const open = new Set(links);
    const nodes = new Set(links.map((l) => l.to).filter(({ arms }) => arms.length > 2));
    // Those close to the driver and on main streets come first.
    const drawOfNode = (node: Node) => {
      // Larger circles contain more junctions. In Frankfurt, offset that growth so queues cluster near the start.
      const distance = 60 + Math.hypot(node.x - middle.x, node.z - middle.z);
      return Math.max(...node.arms.map((arm) => drawOf(arm.in))) / (this.town.squares ? distance ** 3 : distance);
    };
    while (cars.length < wanted && nodes.size) {
      const node = pick([...nodes], drawOfNode, random);
      nodes.delete(node);
      for (const { in: link } of node.arms) {
        if (!open.has(link)) continue;
        // Whoever has priority does not wait: one car is enough there.
        const row = link.arrival.control === 'priority' || link.arrival.control === 'right' ? 1 : 1 + Math.floor(random() * crowd.row);
        for (let lane = 0; lane < link.lanes.length; lane++) for (let k = 0; k < row && cars.length < wanted; k++) {
          const car = this.lastInQueue(link, lane, cars.length);
          if (!car || Math.hypot(car.x - middle.x, car.z - middle.z) < free) break;
          cars.push(car);
        }
      }
    }
  }

  /** A car behind the others who wait at the end of this road, or null if there is no room */
  private lastInQueue(link: Link, lane: number, n: number): TrafficCar | null {
    const { town, cars } = this;
    const kind = this.kindOf(n);
    const { length } = sizeOfModel(kind.model);
    const there = cars.filter((c) => c.here.link === link && !c.here.inJunction).map((c) => ({ c, ...link.path.project(c) })).filter(({ right }) => laneAt(link, right) === lane);
    const line = link.path.length - link.to.reach - QUEUE.line;
    const front = Math.min(line, ...there.map(({ c, along }) => along - c.size.length / 2 - QUEUE.gap));
    const along = front - length / 2;
    // Before a bus lane, only those who turn right wait in the right lane, on its last metres.
    if (along - length / 2 < Math.max(link.from.reach + 4, lane < firstLane(link) ? busLaneOf(link)!.open : 0)) return null;
    const { x, z } = link.path.pose(along);
    // Nobody waits on a zebra crossing or beside an obstacle. The crossing of a junction with lights is behind the line.
    if ([...town.walkwaysNear({ x, z }, 12)].some((c) => c.road === link.road && !(isFord(c) && c.node) && Math.hypot(c.x - x, c.z - z) < 7)) return null;
    if (this.isAtObstacle(link, along)) return null;
    return this.gather(this.make(kind.model, link, along - link.from.reach, this.care(), lane, null, kind.isTaxi));
  }

  /** Would a new car touch this one, or appear in front of it, so that it has to brake? */
  private disturbs(fresh: TrafficCar, o: TrafficCar) {
    const [dx, dz] = [fresh.x - o.x, fresh.z - o.z];
    const far = Math.hypot(dx, dz);
    if (far < (o.size.length + fresh.size.length) / 2 + 2) return true;
    const f = forward(o.heading);
    return o.speed > 1 && far < 15 + o.speed * 4 && dx * f.x + dz * f.z > far * 0.7;
  }

  /** In busy times, drivers prefer main streets and come to where the driver is, but nobody drives into a full street. */
  private gather(car: TrafficCar) {
    if ((this.crowd.gathers || this.demand) && !car.isOnRails) car.attraction = this.attraction;
    return car;
  }
  private readonly attraction = (link: Link) => {
    const draw = drawOf(link) * roomOn(link, this.onRoads.get(link) ?? 0) * (this.demand?.pull(link) ?? 1);
    return this.crowd.gathers ? draw * towards(link, this.middle) : draw;
  };

  /** The kind of the n-th car: always the same ones, or those that belong to the place */
  private kindOf(n: number): Partial<Kind> & Pick<Kind, 'model'> {
    return this.demand?.kind(this.random) ?? { model: FLEET[n % FLEET.length] };
  }

  /** Is there still room behind the junction when all who stand or drive there have moved up? In a jam, nobody may block the junction. */
  private fitsBehind(me: Approach, others: readonly TrafficCar[], approachOfCar: (car: TrafficCar) => Approach) {
    const { exit, into } = me;
    const long = exit.path.length - exit.from.reach - exit.to.reach;
    // On a short road, the next junction may be closed, too.
    let room = long < SHORT ? long : Infinity;
    let taken = me.length + QUEUE.gap;
    const there: { rear: number; car: TrafficCar }[] = [];
    for (const car of others) {
      const { link, inJunction } = car.here;
      if (link === exit && !inJunction) {
        const { along, right } = exit.path.project(car);
        if (laneAt(exit, right) === into) there.push({ rear: along - exit.from.reach - car.size.length / 2, car });
      } else if (link.to === exit.from) {
        const a = approachOfCar(car);
        if (a.entered && a.exit === exit && a.into === into) taken += car.size.length + QUEUE.gap;
      }
    }
    for (const { rear, car } of there.sort((a, b) => a.rear - b.rear)) {
      if (car.speed < 1.5) {
        room = Math.min(room, rear);
        break;
      }
      taken += car.size.length + QUEUE.gap;
    }
    // A bus may be longer than a short road; it still has to get through.
    return taken <= room || taken === me.length + QUEUE.gap && !there.length;
  }

  private countRoads() {
    this.onRoads.clear();
    for (const { here: { link } } of this.cars) this.onRoads.set(link, (this.onRoads.get(link) ?? 0) + 1);
  }

  private keepsApart(car: TrafficCar, except: TrafficCar | null) {
    const { apart } = this.crowd;
    return !apart || !this.town.squares || this.cars.every((o) => o === except || Math.hypot(o.x - car.x, o.z - car.z) > apart);
  }

  /** The number of normal cars; the special vehicles come after them, and an emergency vehicle is always the last. */
  private normal: number;
  private readonly specials: SpecialModel[] = [];
  private untilEmergency: number;
  private emergencyFor = 0;

  private addSpecials(middle: Point, isInView?: (p: Point) => boolean) {
    const entering = !!isInView;
    // The practice town is small: more buses and cyclists than usual would fill it up.
    const { density } = this.hazards!.settings;
    const { cyclist } = SPECIALS[this.crowd.gathers && !this.town.squares ? 'normal' : density];
    const [bus, tram] = (['bus', 'tram'] as const).map((kind) => this.wantedOf(kind, middle));
    const have = (kind: SpecialModel) => this.specials.filter((m) => m === kind).length;
    const wanted: SpecialModel[] = entering ? [...(have('tram') < tram ? ['tram' as const] : []), ...(this.hasTimes('bus', middle) && have('bus') < bus ? ['bus' as const] : [])] : [...Array(bus).fill('bus'), ...Array(tram).fill('tram'), ...Array(cyclist).fill('cyclist')];
    for (const model of wanted) {
      const links = this.linksFor(model, middle, entering ? NEAR : 0);
      if (!links.length) continue;
      // Try nearby tracks first at startup. Later arrivals stay outside the visible area.
      const nearby = model === 'tram' && !entering ? links.filter(link => {
        const p = link.path.pose(link.path.length / 2);
        return Math.hypot(p.x - middle.x, p.z - middle.z) < 210;
      }) : [];
      for (let attempt = 0; attempt < 12; attempt++) {
        const pool = nearby.length && attempt < 6 ? nearby : links;
        const car = this.carOn(this.linkFrom(pool, model), this.cars.length, model);
        if (Math.hypot(car.x - middle.x, car.z - middle.z) < (entering ? NEAR : FREE_AT_START) || isInView?.(car) || !this.clearOfCrossings(car) || !this.isAlone(car, null) || !this.keepsHeadway(car, null)) continue;
        this.cars.push(car);
        this.specials.push(model);
        break;
      }
    }
  }

  /** The lines on this road in the hour of the drive, with their departures */
  private linesOn(link: Link, kind: 'bus' | 'tram') {
    const { window, town: { timetable } } = this;
    return (window && timetable?.linesOn(link, kind) || []).map((line) => ({ line, perHour: line.perHour(window!) })).filter((l) => l.perHour > 0);
  }

  /** Does the timetable know this kind of vehicle around this place, on such a day? Otherwise, the usual estimate counts. */
  private hasTimes(kind: VehicleModel, p: Point) {
    const { window, town: { timetable, network } } = this;
    if ((kind !== 'bus' && kind !== 'tram') || !window || !timetable?.isKnown(window)) return false;
    return [...network.roadsNear(p, this.crowd.most)].some((r) => r.links.some((l) => timetable.linesOn(l, kind).length));
  }

  /** How many buses or trams belong around the driver: from the departures in this hour and the length of the roads, up to a limit for each density */
  private wantedOf(kind: 'bus' | 'tram', p: Point) {
    const usual = SPECIALS[this.crowd.gathers && !this.town.squares ? 'normal' : this.density][kind];
    if (!this.hasTimes(kind, p)) return usual;
    let metres = 0;
    for (const road of this.town.network.roadsNear(p, this.crowd.most)) for (const link of road.links) if (this.isAround(link, p, 0)) for (const { perHour } of this.linesOn(link, kind)) metres += perHour * link.path.length;
    return Math.min(Math.max(1, usual * 2), Math.round(metres / SCHEDULE.speed / 3600));
  }

  /** One of these roads; buses and trams of a timetable come more often where more of them run. */
  private linkFrom(links: readonly Link[], model: VehicleModel | undefined) {
    if (model !== 'bus' && model !== 'tram') return links[Math.floor(this.random() * links.length)];
    const weights = new Map(links.map((l) => [l, this.linesOn(l, model).reduce((sum, { perHour }) => sum + perHour, 0) * l.path.length]));
    if (![...weights.values()].some(Boolean)) return links[Math.floor(this.random() * links.length)];
    return pick(links, (l) => weights.get(l)!, this.random);
  }

  /** Nobody waits for ten minutes and then sees two buses of the same line at once. */
  private keepsHeadway(car: TrafficCar, except: TrafficCar | null) {
    const { service, window } = car.service ? { service: car.service, window: this.window! } : { service: null, window: null };
    if (!service) return true;
    const least = Math.min(SCHEDULE.most, Math.max(SCHEDULE.apart, (SCHEDULE.headway * SCHEDULE.speed * 3600) / Math.max(1, service.perHour(window!))));
    return this.cars.every((o) => o === except || !o.service || o.service.kind !== service.kind || Math.cos(o.heading - car.heading) < 0
      || Math.hypot(o.x - car.x, o.z - car.z) > (o.service.name === service.name && o.service.to === service.to ? least : SCHEDULE.apart / 2));
  }

  /** The roads on which such a vehicle may begin */
  private linksFor(model: VehicleModel, p: Point, near: number): Link[] {
    const { network, squares } = this.town;
    const roads = squares ? [...network.roadsNear(p, this.crowd.most)] : network.roads;
    const trams = model === 'tram' ? tramLinks(this.town) : null;
    const room = model === 'bus' || model === 'tram' ? 60 : ROOM;
    const links = roads.flatMap((r) => r.links).filter((l) => {
      if (l.closed || l.path.length - l.from.reach - l.to.reach < room || (squares && !this.isAround(l, p, near))) return false;
      if (trams) return trams.has(l) && tramWay(l) >= RAILS.least;
      if (model === 'cyclist') return l.road.limit <= 50;
      return model !== 'bus' || l.road.limit > 30 || !!busPlacesOn(this.town, l, sizeOfModel('bus').length)?.length;
    });
    if ((model === 'bus' || model === 'tram') && this.hasTimes(model, p)) return links.filter((l) => this.linesOn(l, model).length);
    if (trams) {
      const long = links.filter((l) => tramWay(l) >= RAILS.long);
      return long.length ? long : links;
    }
    // Buses belong to the streets on which their lines run.
    const lines = model === 'bus' ? links.filter((l) => busPlacesOn(this.town, l, sizeOfModel('bus').length)?.length) : [];
    return lines.length ? lines : links;
  }

  /** A replacement vehicle has no approach phase in which pedestrians can see it. */
  private clearOfCrossings(car: TrafficCar, isInQueue = false) {
    const radius = car.size.length / 2 + 5;
    for (const crossing of this.town.walkwaysNear(car, radius))
      // Whoever waits at the lights has the crossing of the junction right in front.
      if (Math.hypot(car.x - crossing.x, car.z - crossing.z) < radius && !(isInQueue && isFord(crossing) && crossing.node)) return false;
    return true;
  }

  private readonly isAlone = (car: TrafficCar, except: TrafficCar | null) =>
    this.cars.every((o) => o === except || Math.hypot(o.x - car.x, o.z - car.z) > 10 + (o.size.length + car.size.length) / 2);

  /** The emergency vehicle that is on its way now */
  get emergency(): TrafficCar | null {
    const last = this.cars[this.cars.length - 1];
    return last?.hasSiren ? last : null;
  }

  /** Sends an emergency vehicle from behind along the road of the driver, and takes it away when it has passed. */
  private updateEmergency(dt: number, player: Player | null) {
    if (!this.hazards?.settings.hazards || !player) return;
    const { car } = player;
    const now = this.emergency;
    if (now) {
      this.emergencyFor += dt;
      const { link } = this.town.network.linkOf(car, car.heading);
      now.goal = new Set([link]);
      if (Math.hypot(now.x - car.x, now.z - car.z) < EMERGENCY.gone && this.emergencyFor < EMERGENCY.longest) return;
      this.cars.pop();
      this.untilEmergency = EMERGENCY.pause + this.random() * EMERGENCY.spread;
      return;
    }
    this.untilEmergency -= dt;
    if (this.untilEmergency > 0 || car.speed < 4 || this.town.network.junctionAt(car)) return;
    const fresh = this.behind(car);
    if (!fresh) {
      this.untilEmergency = 5;
      return;
    }
    this.cars.push(fresh);
    this.emergencyFor = 0;
  }

  private behind(car: CarState) {
    const { link, along } = this.town.network.linkOf(car, car.heading);
    if (link.road.oneway || link.closed) return null;
    const before = link.from.arms.map((a) => a.in).filter((l) => !l.closed && !l.road.oneway && l.road !== link.road && exitsOf(l).includes(link) && l.path.length > 60);
    const places: [Link, number][] = along > EMERGENCY.behind ? [[link, along - EMERGENCY.behind - link.from.reach]] : before.map((l) => [l, 14]);
    for (const [on, s] of places) {
      const fresh = this.make('ambulance', on, s, 0.97, on.lanes.length > 1 ? 1 : 0, new Set([link]));
      if (Math.hypot(fresh.x - car.x, fresh.z - car.z) > 55 && this.isAlone(fresh, null)) return fresh;
    }
    return null;
  }

  private make(model: VehicleModel, link: Link, s: number, care: number, lane: number, goal: ReadonlySet<Link> | null = null, isTaxi?: boolean) {
    const car = new TrafficCar(model, this.town.network, link, s, care, this.random, this.grip, lane);
    car.sight = this.sight;
    car.crowd = this.crowd;
    car.isTaxi = dress(car, isTaxi).isTaxi;
    if (goal) car.follow(goal);
    if (car.capacity) {
      car.onBoard = Math.round(car.capacity * FILLED[this.density] * (0.6 + 0.8 * ((lookOf(car).seed % 997) / 997)));
      car.welcome = (...visit) => this.welcome?.(...visit) ?? null;
    }
    if (this.hazards) car.obstructionsOf = this.hazards.obstructions.of;
    const lines = model === 'bus' || model === 'tram' ? this.linesOn(link, model) : [];
    if (lines.length) {
      const line: Line = pick(lines, (l) => l.perHour, this.random).line;
      car.runOn(line, (l) => this.town.timetable!.placesOf(line, l));
    } else if (model === 'bus' && this.town.life) car.serve((l) => busPlacesOn(this.town, l, car.size.length));
    return car;
  }

  private isAtObstacle(link: Link, along: number) {
    return !!this.hazards?.obstructions.on(link.road).some((o) => {
      const at = o.link === link ? along : link.path.length - along;
      return at > o.from - 26 && at < o.to + 26;
    });
  }

  /** Two cars that begin on both sides of an obstacle would wait for each other. */
  private beginsAtObstacle({ here: { link }, x, z }: TrafficCar) {
    return this.isAtObstacle(link, link.path.project({ x, z }).along);
  }

  private carOn(link: Link, n: number, special?: VehicleModel) {
    const { model, isTaxi }: { model: VehicleModel; isTaxi?: boolean } = special ? { model: special } : this.kindOf(n);
    const { random } = this;
    const room = link.path.length - link.from.reach - link.to.reach;
    // A tram stands with its whole length on the road.
    const start = model === 'tram' ? sizeOfModel(model).length / 2 + 1 : 8;
    const place = () => {
      for (let attempt = 0; ; attempt++) {
        const s = start + random() * Math.max(0, room - start - 24);
        const along = s + link.from.reach;
        // Nobody begins inside of an obstacle, or on the way around it.
        if (attempt > 6 || !this.isAtObstacle(link, along)) return s;
      }
    };
    const s = place();
    const care = this.care();
    const lane = link.lanes.length < 2 || model === 'cyclist' || model === 'bus' ? 0 : model === 'tram' ? link.lanes.length - 1 : Math.max(firstLane(link), Math.floor(random() * link.lanes.length));
    return this.gather(this.make(model, link, s, care, lane, null, isTaxi));
  }

  private readonly care = () => 0.82 + this.random() * 0.15;

  /** Is this road long enough for a new car, and between `near` and the greatest distance to a place? */
  private isAround(link: Link, p: Point, near: number) {
    if (link.path.length - link.from.reach - link.to.reach < ROOM) return false;
    const { x, z } = link.path.pose(link.path.length / 2);
    const far = Math.hypot(x - p.x, z - p.z);
    return far >= near && far < this.crowd.most;
  }

  /** Cars that are far behind come back on another street around the player. */
  private stayAround(p: Point & { heading?: number }) {
    const { cars, random, town, crowd } = this;
    /** Would the driver see how a car comes or goes at this place? */
    const isInView = ({ x, z }: Point) => {
      if (p.heading === undefined) return false;
      const [far, f] = [Math.hypot(x - p.x, z - p.z), forward(p.heading)];
      const ahead = (x - p.x) * f.x + (z - p.z) * f.z;
      // Also in the mirrors, straight behind
      return (far < VIEW.metres && ahead > far * VIEW.cos) || (far < VIEW.mirror && -ahead > far * 0.97);
    };
    const isUsual = crowd === CROWDS.normal && !this.demand;
    for (let n = this.specials.length - 1; n >= 0; n--) {
      const car = cars[this.normal + n];
      if (!car?.isOnRails || car.railsLeft > RAILS.end) continue;
      const isUnseen = Math.hypot(car.x - p.x, car.z - p.z) > RAILS.near && !isInView(car);
      if (!isUnseen && car.atEnd < RAILS.stands) continue;
      cars.splice(this.normal + n, 1);
      this.specials.splice(n, 1);
    }
    // A drive can start outside the rail network and reach it later.
    if (this.hazards?.settings.hazards && !this.emergency && cars.length === this.normal + this.specials.length && (this.untilSchedule -= LOOK_EVERY) < 0) {
      this.untilSchedule = this.town.timetable ? SCHEDULE.look : 0;
      this.thinOut(p, isInView);
      this.addSpecials(p, isInView);
    }
    cars.forEach((car, n) => {
      if (Math.hypot(car.x - p.x, car.z - p.z) < crowd.far || car.hasSiren || (!isUsual && isInView(car))) return;
      if (n >= this.normal) {
        const model = this.specials[n - this.normal];
        const places = this.linksFor(model, p, NEAR);
        if (!places.length) return;
        const next = this.carOn(this.linkFrom(places, model), n, model);
        // `linksFor` measures to the middle of a road, but on a long one the vehicle may begin much closer.
        if (this.demand && (Math.hypot(next.x - p.x, next.z - p.z) < NEAR || isInView(next))) return;
        if (this.clearOfCrossings(next) && this.isAlone(next, car) && this.keepsHeadway(next, car)) cars[n] = next;
        return;
      }
      const links = [...town.network.roadsNear(p, this.crowd.most)].flatMap((r) => r.links).filter((l) => !l.closed && this.isAround(l, p, NEAR));
      if (!links.length) return;
      if (!isUsual) {
        const fresh = this.comes(links, p, isInView, n, car);
        if (fresh) cars[n] = fresh;
        return;
      }
      const fresh = this.carOn(links[Math.floor(random() * links.length)], n);
      if (this.clearOfCrossings(fresh) && cars.every((o) => o === car || Math.hypot(o.x - fresh.x, o.z - fresh.z) > 18)) cars[n] = fresh;
    });
    if (this.demand) this.fitPlace(this.demand, p, isInView);
  }

  /** Where fewer lines run, buses and trams that nobody sees go away. */
  private thinOut(p: Point, isInView: (p: Point) => boolean) {
    for (const kind of ['bus', 'tram'] as const) {
      if (!this.hasTimes(kind, p)) continue;
      const own = this.specials.flatMap((m, n) => (m === kind ? [n] : []));
      if (own.length <= this.wantedOf(kind, p)) continue;
      const far = (n: number) => Math.hypot(this.cars[this.normal + n].x - p.x, this.cars[this.normal + n].z - p.z);
      const n = own.filter((k) => far(k) > NEAR && !isInView(this.cars[this.normal + k])).sort((a, b) => far(b) - far(a))[0];
      if (n === undefined) continue;
      this.cars.splice(this.normal + n, 1);
      this.specials.splice(n, 1);
    }
  }

  /** A new car that the driver cannot see coming, instead of `old`; null when this place does not fit */
  private comes(links: readonly Link[], p: Point, isInView: (p: Point) => boolean, n: number, old: TrafficCar | null) {
    const { crowd, random } = this;
    const link = crowd.gathers || this.demand ? pick(links, this.attraction, random) : links[Math.floor(random() * links.length)];
    // New cars join the end of a queue, or are on their way to it.
    const queued = random() < crowd.queued ? this.lastInQueue(link, Math.floor(random() * link.lanes.length), n) : null;
    const fresh = queued ?? this.carOn(link, n);
    const isFar = Math.hypot(fresh.x - p.x, fresh.z - p.z) > NEAR && !isInView(fresh) && !this.beginsAtObstacle(fresh);
    return isFar && this.clearOfCrossings(fresh, !!queued) && this.cars.every((o) => o === old || !this.disturbs(fresh, o)) && this.keepsApart(fresh, old) ? fresh : null;
  }

  /** On the way into a busier or quieter part of the city, single cars come or go where nobody sees it. */
  private fitPlace(demand: Demand, p: Point, isInView: (p: Point) => boolean) {
    const { cars, normal } = this;
    demand.look(p);
    const missing = demand.count - normal;
    // One car more or less is not worth it.
    if (Math.abs(missing) < 2) return;
    if (missing > 0) {
      const links = [...this.town.network.roadsNear(p, this.crowd.most)].flatMap((r) => r.links).filter((l) => !l.closed && this.isAround(l, p, NEAR));
      const fresh = links.length ? this.comes(links, p, isInView, normal, null) : null;
      if (!fresh) return;
      // The special vehicles stay behind the normal ones.
      cars.splice(normal, 0, fresh);
      this.normal++;
      return;
    }
    const distance = (c: TrafficCar) => Math.hypot(c.x - p.x, c.z - p.z);
    let last = -1;
    for (let n = 0; n < normal; n++) if (distance(cars[n]) > NEAR && !isInView(cars[n]) && !cars[n].isInJunction && (last < 0 || distance(cars[n]) > distance(cars[last]))) last = n;
    if (last < 0) return;
    cars.splice(last, 1);
    this.normal--;
  }

  /** `stopFor` gives the metres to a zebra where a car has to let somebody cross. */
  update(dt: number, time: number, player: Player | null, stopFor: (car: Vehicle) => number = () => Infinity) {
    this.untilLook -= dt;
    if (this.untilLook < 0 && (this.town.squares || this.crowd.gathers)) {
      this.untilLook = LOOK_EVERY;
      const p = player?.car ?? this.town.start;
      this.middle = { x: p.x, z: p.z };
      if (this.crowd.gathers || this.demand) this.countRoads();
      if (this.town.squares) this.stayAround(p);
    }
    this.updateEmergency(dt, player);
    const { emergency } = this;
    const person: Vehicle | null = player && { ...player.car, signal: player.signal };
    const playerApproach = player && approachOf(player.car, player.signal, this.town.network);
    // Everybody asks where all others want to go. A car changes only in its own turn, so one answer is enough until then.
    const known = new Map<TrafficCar, Approach>();
    const approachOfCar = (car: TrafficCar) => {
      let approach = known.get(car);
      if (!approach) known.set(car, (approach = car.approach));
      return approach;
    };
    /** In busy times, people leave junctions free when it goes on slowly behind them, and let those go who wait for too long. */
    const inCrowd = (car: TrafficCar, others: readonly TrafficCar[], approaches: Approach[], vehicles: Vehicle[]) => {
      const me = car.approach;
      const meets = (a: Approach, b: Approach) => sameNode(a, b) && !sameSide(a, b) && waysMeet(a, b);
      const isLongTurn = me.length >= LONG && me.turn !== 'straight';
      if (others.some((o) => o.holdsAt !== null && sameNode(me, approachOfCar(o)) && (isLongTurn || passesClose(me, approachOfCar(o), o.holdsAt)))) return 'closed';
      if (!this.fitsBehind(me, others, approachOfCar)) return 'closed';
      const letsGo = car.polite < LET_GO.longest && others.some((o) => {
        if (!hasStoodLong(o) || o.stood < car.stood || !meets(me, approachOfCar(o)) || hasRed(approachOfCar(o), time)) return false;
        // It helps only if nobody stands in the way.
        return approaches.every((a) => a === approachOfCar(o) || !a.entered || a.speed > 0.3 || !meets(approachOfCar(o), a));
      });
      if (letsGo) {
        car.polite += dt;
        return 'wait';
      }
      // As soon as this car drives, those who can still stop will do so. Only a person at the wheel does not know that.
      const nearby = hasStoodLong(car) && !hasRed(me, time) ? approaches.filter((a) => a.entered || a === playerApproach) : approaches;
      return mayEnter(me, nearby, vehicles, time, car.waited);
    };
    const nearBridge = (v: Vehicle) => this.town.bridges.spans.some(({ left }) =>
      Math.abs(left.from.x - v.x) < 40 && Math.abs(left.from.z - v.z) < 40);
    for (const car of this.cars) {
      const checkLevels = nearBridge(car);
      const near = (v: Vehicle) => Math.abs(v.x - car.x) < BRIDGES.interactionRange && Math.abs(v.z - car.z) < BRIDGES.interactionRange;
      const apart = (v: Vehicle) => checkLevels && near(v) && this.town.bridges.apart(car, v);
      const others = this.cars.filter((c) => c !== car && !apart(c));
      const vehicles: Vehicle[] = person && !apart(person) ? [...others, person] : others;
      const ask = () => {
        if (car.hasSiren) {
          const me = car.approach;
          return others.some((o) => sameNode(me, approachOfCar(o)) && approachOfCar(o).entered && !sameSide(me, approachOfCar(o)) && waysMeet(me, approachOfCar(o))) ? 'wait' : 'go';
        }
        if (!car.clearsNext(time)) return 'closed';
        const approaches: Approach[] = others.map(approachOfCar);
        if (playerApproach) approaches.push(playerApproach);
        // Below or above a bridge that is flat here, the learner sees no reason to wait.
        const p = playerApproach;
        if (p && !car.isInJunction && areApart(car.approach.arrival, p.arrival) && (p.entered || (p.speed > 0.3 && p.distance < 45)) && waysMeet(car.approach, p)) return 'closed';
        if (car.isHolding && car.isInJunction) return mayClear(car.approach, approaches, time, car.held);
        // In a bend, only a bus needs the road for itself: its rear swings into the other lane.
        const { arrival, exit, length } = car.approach;
        if (isOnlyBend(car.here.link, exit) && length < LONG && !approaches.some((o) => o.arrival.node === arrival.node && o.length >= LONG)) return 'go';
        if (this.crowd.gathers && !arrival.node.round) return inCrowd(car, others, approaches, vehicles);
        return mayEnter(car.approach, approaches, vehicles, time, car.waited);
      };
      car.makesWay = !!emergency && car !== emergency && hears(car, emergency);
      car.update(dt, vehicles, ask, stopFor(car), !car.hasSiren && hasRed(approachOfCar(car), time));
      known.delete(car);
    }
  }

  /**
   * Puts a bus or tram a few metres before the next stop on the road of the player, for practice. Those who drive there already make room.
   * Returns false when the road has no stop with enough distance.
   */
  meet(model: 'bus' | 'tram', p: Point & { heading: number }, stops: readonly { kind: string; along: number }[]) {
    const { link, along } = this.town.network.linkOf(p, p.heading);
    const stop = stops.find((s) => s.kind === model && s.along > along + MEET.least);
    if (!stop) return false;
    const lane = model === 'tram' ? link.lanes.length - 1 : 0;
    const car = this.make(model, link, stop.along - MEET.before - link.from.reach, 0.9, lane);
    car.speed = Math.min(6, link.road.limit / 3.6);
    const isInWay = (o: TrafficCar) => o.here.link === link && !o.here.inJunction && link.path.project(o).along > along - 12;
    for (let n = this.cars.length - 1; n >= 0; n--) {
      if (!isInWay(this.cars[n])) continue;
      this.cars.splice(n, 1);
      if (n < this.normal) this.normal--;
      else if (n - this.normal < this.specials.length) this.specials.splice(n - this.normal, 1);
    }
    // The special vehicles come after the normal ones, and a siren is always the last.
    this.cars.splice(this.normal + this.specials.length, 0, car);
    this.specials.push(model);
    return true;
  }

  /** Puts a car or a cyclist on a road for a situation of the test, if there is room. It then drives by itself like all others. */
  send(model: 'car' | 'cyclist', link: Link, metres: number, goal?: Link): TrafficCar | null {
    const isCar = model === 'car';
    const kind = isCar ? this.kindOf(this.cars.length) : { model: 'cyclist' as const };
    const car = this.make(kind.model, link, metres, this.care(), 0, goal ? new Set([goal]) : null, 'isTaxi' in kind ? kind.isTaxi : undefined);
    if (!this.clearOfCrossings(car) || !this.isAlone(car, null) || this.isAtObstacle(link, metres + link.from.reach)) return null;
    car.speed = Math.min(isCar ? 7 : 4, link.road.limit / 3.6);
    // The special vehicles come after the normal ones, and a siren is always the last.
    if (isCar) this.cars.splice(this.normal++, 0, car);
    else {
      this.cars.splice(this.normal + this.specials.length, 0, car);
      this.specials.push('cyclist');
    }
    return car;
  }

  withdraw(car: TrafficCar) {
    const n = this.cars.indexOf(car);
    if (n < 0) return;
    this.cars.splice(n, 1);
    if (n < this.normal) this.normal--;
    else this.specials.splice(n - this.normal, 1);
  }

  /** Takes the cars away that stand where the player is put. In a small town, they begin somewhere else. */
  clearAround(p: Point) {
    const { network } = this.town;
    this.cars.forEach((car, n) => {
      if (car.hasSiren || Math.hypot(car.x - p.x, car.z - p.z) > 22) return;
      const model = n < this.normal ? undefined : this.specials[n - this.normal];
      const links = model ? this.linksFor(model, p, 0) : [...network.roadsNear(p, this.crowd.most)].flatMap((r) => r.links).filter((l) => !l.closed && this.isAround(l, p, 0));
      for (let attempt = 0; attempt < 30 && links.length; attempt++) {
        const fresh = this.carOn(links[Math.floor(this.random() * links.length)], n, model);
        if (Math.hypot(fresh.x - p.x, fresh.z - p.z) < 60 || !this.clearOfCrossings(fresh) || !this.isAlone(fresh, car)) continue;
        this.cars[n] = fresh;
        return;
      }
    });
  }

  /** The car that touches this one, if there is one. */
  hit(vehicle: Vehicle): Vehicle | undefined {
    const other = this.cars.find((c) => overlap(c, vehicle) && !this.town.bridges.apart(c, vehicle));
    if (other) return other;
    if (this.hazards) for (const { body } of this.hazards.bodiesNear(vehicle)) if (overlap(body, vehicle) && !this.town.bridges.apart(body, vehicle)) return body;
    for (const p of this.town.parkedNear(vehicle, 8)) if (Math.abs(p.x - vehicle.x) < 6 && Math.abs(p.z - vehicle.z) < 6 && overlap(p, vehicle) && !this.town.bridges.apart(p, vehicle)) return p;
    return undefined;
  }
}

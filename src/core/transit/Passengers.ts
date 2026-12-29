import { forward, sizeOf, type Vehicle } from '../car/geometry';
import { busPlacesOn, tramLinks, tramStop } from '../hazards/tram';
import { sizeOfModel } from '../car/models';
import { lengthOf, paceOf, placeOnRun, Stroller, type Run, type Strollers } from '../pedestrians';
import { seeded } from '../random';
import type { Link, Point, Town } from '../town';
import type { TrafficCar } from '../traffic';
import type { Boarding } from './boarding';
import { besideDoor, DOORS, doorsAhead } from './doors';
import type { StopHost, StopVisit } from './StopVisit';

/** Metres around the driver in which people wait at stops, and after which they are forgotten */
const AROUND = { wait: 150, gone: 190, host: 140 };
const LOOK = 0.5;
/** At most so many people wait at one stop, and so large a part of all people do so; estimated */
const WAITING = { most: 5, share: 0.35 };
/** Seconds until the next one comes to a stop with room, at the busiest hour; estimated */
const NEXT = 18;
/** At most so many people get off where the driver sees it. The others stay inside. */
const OFF = 4;
/** Metres along the pavement from a door to the first person who waits beside it, and between two of them: the way out stays free */
const QUEUE = { first: 1.2, gap: 0.65 };
/** Seconds between two people at one door */
const BEHIND = 1.1;
/** Metres inside of the door at which somebody comes and goes */
const INSIDE = 0.55;
/** A door is clear when nobody is closer than this to its middle. */
const CLEAR = 0.85;

type Mission = 'arrive' | 'wait' | 'board' | 'alight' | null;

/** Somebody on the way to a bus or tram, or from it. Afterwards, the same person walks on along the pavement like everybody else. */
export class Passenger extends Stroller {
  mission: Mission = null;
  /** The place on the pavement where this one waits */
  slot = 0;
  private way: Point[] = [];
  door = 0;
  /** The line for which this person waits; null takes every one */
  line: string | null = null;
  /** Says whether a point is on the road, so that others know whom they see there */
  private readonly onRoad: (p: Point) => boolean;

  constructor(run: Run, dir: 1 | -1, pace: number, onRoad: (p: Point) => boolean) {
    super(run, dir, pace);
    this.onRoad = onRoad;
    this.pause = Infinity;
    this.walking = false;
  }

  go(mission: Mission, way: Point[]) {
    this.mission = mission;
    this.way = way;
  }

  /** The person has reached the end of the way. */
  get isThere() {
    return !this.way.length;
  }

  update(dt: number): boolean {
    if (this.fall || !this.mission) return super.update(dt);
    if (this.mission === 'arrive') {
      const rest = this.slot - this.s;
      const step = Math.min(Math.abs(rest), this.pace * dt);
      this.s += Math.sign(rest) * step;
      this.moveTo(placeOnRun(this.run, this.s, this.aside));
      if (Math.abs(this.slot - this.s) < 0.01) this.wait();
      return false;
    }
    let step = this.way.length ? this.pace * dt : 0;
    this.walking = step > 0;
    let at: Point = this;
    while (step > 0 && this.way.length) {
      const [to] = this.way;
      const rest = Math.hypot(to.x - at.x, to.z - at.z);
      if (rest <= step) {
        at = to;
        step -= rest;
        this.way.shift();
      } else {
        at = { x: at.x + ((to.x - at.x) * step) / rest, z: at.z + ((to.z - at.z) * step) / rest };
        step = 0;
      }
    }
    if (at !== this) this.moveTo(at);
    this.isOnRoad = this.onRoad(this);
    return false;
  }

  private moveTo(to: Point) {
    const [dx, dz] = [to.x - this.x, to.z - this.z];
    const far = Math.hypot(dx, dz);
    this.walking = far > 1e-6;
    if (!this.walking) return;
    this.heading = Math.atan2(dx, -dz);
    this.walked += far;
    this.x = to.x;
    this.z = to.z;
  }

  /** Stands still and looks at the road */
  wait() {
    this.mission = 'wait';
    this.way = [];
    this.walking = false;
    this.isOnRoad = false;
    const out = this.run.outwards[Math.round(this.s)];
    this.heading = Math.atan2(-out.x, out.z);
  }

  /** From now on, an ordinary walk along the pavement */
  stroll(s: number) {
    this.mission = null;
    this.way = [];
    this.pause = 0;
    this.isOnRoad = false;
    const to = placeOnRun(this.run, s, 0);
    const from = { x: this.x, z: this.z };
    this.s = s;
    this.aside = 0;
    this.corner = { from, to, metres: 0, long: Math.max(0.05, Math.hypot(to.x - from.x, to.z - from.z)) };
  }
}

/** A stop that buses or trams really serve in this direction */
export interface StopPlace { kind: 'bus' | 'tram'; link: Link; along: number; boarding: Boarding; name: string }

const BUS = sizeOfModel('bus').length;
/** All places on this road where a bus or tram stands when people get on */
export function stopsOn(town: Town, link: Link): StopPlace[] {
  const stop = tramLinks(town).has(link) ? tramStop(link) : undefined;
  const list: StopPlace[] = (town.life ? busPlacesOn(town, link, BUS) ?? [] : []).map((s) => ({ kind: 'bus', link, along: s + link.from.reach, boarding: 'pavement', name: '' }));
  if (stop?.side) list.push({ kind: 'tram', link, along: stop.along, boarding: stop.side.boarding, name: stop.name });
  return list;
}

interface Group {
  place: StopPlace;
  /** The pavement with the places in front of the doors, as metres along it; null when nobody can get there */
  run: Run | null;
  doors: number[];
  people: Passenger[];
  wanted: number;
  untilNext: number;
  random: () => number;
}

const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

/** The people at the stops around the driver. The same seed gives the same people. */
export class Passengers {
  private readonly groups = new Map<string, Group>();
  private readonly hosts = new Set<Host>();
  private untilLook = 0;
  private filled = -1;
  private vehicles: readonly Vehicle[] = [];

  constructor(readonly town: Town, private readonly seed: number, readonly strollers: Strollers, private readonly linesAt: (place: StopPlace) => readonly { name: string; weight: number }[] = () => []) {
    strollers.leavesStops = true;
  }

  /** Everybody who waits, gets on or gets off */
  get people(): Passenger[] {
    return this.strollers.people.filter((p): p is Passenger => p instanceof Passenger && !!p.mission);
  }

  /** Those who are between the pavement and a vehicle now */
  get onRoad() {
    return this.people.filter((p) => p.isOnRoad && !p.fall);
  }

  /** Call it after the strollers have moved. */
  update(dt: number, vehicles: readonly Vehicle[], driver: Vehicle | null) {
    this.vehicles = vehicles;
    const isFresh = this.strollers.filled !== this.filled;
    if (isFresh) {
      // Everybody is gone: the driver was put somewhere else, or the drive begins.
      this.filled = this.strollers.filled;
      this.groups.clear();
      for (const host of this.hosts) host.leave();
      this.hosts.clear();
      this.untilLook = 0;
    }
    for (const host of this.hosts) {
      host.update(dt);
      if (host.isOver) this.hosts.delete(host);
    }
    if (!driver) return;
    this.untilLook -= dt;
    if (this.untilLook > 0) return;
    this.look(driver, LOOK, isFresh);
    this.untilLook = LOOK;
  }

  private look(driver: Vehicle, seconds: number, isFresh: boolean) {
    const { groups, strollers, town } = this;
    const isSeen = (p: Point) => strollers.isSeen(p, driver);
    for (const [key, group] of groups) {
      if (far(group.place.link.path.pose(group.place.along), driver) < AROUND.gone || group.people.some(isSeen)) continue;
      for (const p of group.people) this.take(p);
      groups.delete(key);
    }
    let count = this.people.length;
    const most = Math.floor(strollers.most * WAITING.share);
    for (const road of town.network.roadsNear(driver, AROUND.wait)) for (const link of road.links) {
      const runs = link.closed ? [] : strollers.runsOf(link);
      if (!runs.length) continue;
      for (const place of stopsOn(town, link)) {
        const key = `${place.kind} ${link.id} ${Math.round(place.along)}`;
        const at = link.path.pose(place.along);
        if (groups.has(key) || far(at, driver) > AROUND.wait) continue;
        const group = this.open(place, runs);
        groups.set(key, group);
        // When the drive begins, they are there already. Later, where the driver could see it, they come one after the other.
        while (group.people.length < Math.min(group.wanted, most - count)) {
          const p = this.passengerFor(group);
          p.put(p.slot, p.aside);
          if (!isFresh && isSeen(p)) break;
          p.wait();
          this.add(group, p);
          count++;
        }
      }
    }
    for (const group of groups.values()) {
      group.people = group.people.filter((p) => strollers.people.includes(p) && !p.fall && (p.mission === 'wait' || p.mission === 'arrive'));
      group.untilNext -= seconds * Math.max(0.1, strollers.bustle);
      if (group.untilNext > 0 || group.people.length >= group.wanted || count >= most) continue;
      group.untilNext = NEXT * (0.5 + group.random());
      if (this.comes(group, isSeen)) count++;
    }
  }

  /** Finds the pavement in front of the doors. At an island, there is none in the simplified road. */
  private open(place: StopPlace, runs: readonly Run[]): Group {
    const { link, along, kind, boarding } = place;
    const random = seeded(this.seed + link.id * 7919 + Math.round(along));
    const spots = doorsAhead(kind).map((ahead) => link.path.beside(along + ahead, link.road.half + 1.5));
    let best: { run: Run; doors: number[] } | null = null;
    if (boarding !== 'island') for (const run of runs) {
      const doors = spots.map((spot) => {
        let [s, metres] = [-1, 3];
        run.points.forEach((q, k) => {
          const m = far(q, spot);
          if (m < metres) [s, metres] = [k, m];
        });
        return s;
      });
      if (doors.some((s) => s >= 0) && (!best || doors.filter((s) => s >= 0).length > best.doors.filter((s) => s >= 0).length)) best = { run, doors };
    }
    const wanted = best ? Math.floor(random() * (WAITING.most * this.strollers.bustle + 1)) : 0;
    return { place, run: best?.run ?? null, doors: best?.doors ?? [], people: [], wanted, untilNext: NEXT * random(), random };
  }

  private passengerFor(group: Group) {
    const { random, run, place } = group;
    const open = group.doors.flatMap((s, k) => (s < 0 ? [] : [k]));
    // The first free place beside a door
    let [door, slot] = [open[0], group.doors[open[0]]];
    search: for (let row = 0; row < 6; row++) for (const side of [-1, 1]) for (const k of open) {
      const s = group.doors[k] + side * (QUEUE.first + row * QUEUE.gap);
      if (s < 0 || s > lengthOf(run!) || group.people.some((p) => Math.abs(p.slot - s) < QUEUE.gap - 0.05) || open.some((o) => Math.abs(group.doors[o] - s) < QUEUE.first - 0.05)) continue;
      [door, slot] = [k, s];
      break search;
    }
    const p = new Passenger(run!, 1, paceOf(random), (q) => this.town.network.onRoad(q));
    Object.assign(p, { door, slot, aside: (random() - 0.5) * 0.4 });
    const lines = this.linesAt(place);
    let draw = random() * lines.reduce((sum, l) => sum + l.weight, 0);
    p.line = lines.find((l) => (draw -= l.weight) < 0)?.name ?? null;
    return p;
  }

  /** Somebody walks to the stop from a place that the driver does not see. */
  private comes(group: Group, isSeen: (p: Point) => boolean) {
    const p = this.passengerFor(group);
    const long = lengthOf(p.run);
    const from = [0, long, p.slot - 30, p.slot + 30, p.slot - 15, p.slot + 15].filter((s) => s >= 0 && s <= long && Math.abs(s - p.slot) > 5 && !isSeen(placeOnRun(p.run, s, p.aside)));
    if (!from.length) return false;
    const s = from[Math.floor(group.random() * from.length)];
    p.dir = s < p.slot ? 1 : -1;
    p.put(s, p.aside);
    p.go('arrive', []);
    this.add(group, p);
    return true;
  }

  private add(group: Group, p: Passenger) {
    group.people.push(p);
    this.strollers.people.push(p);
  }

  /** Takes somebody away who is out of sight, for example inside of a bus. */
  take(p: Passenger) {
    const n = this.strollers.people.indexOf(p);
    if (n >= 0) this.strollers.people.splice(n, 1);
  }

  /** Lets somebody get off who has been inside until now. */
  bring(p: Passenger) {
    this.strollers.people.push(p);
  }

  get hasRoom() {
    return this.strollers.people.length < this.strollers.most + OFF;
  }

  /** A bus or tram asks for the people at its stop. Null: far away or without a pavement, only their number counts. */
  readonly welcome = (car: TrafficCar, visit: StopVisit): StopHost | null => {
    const { link } = car.here;
    const { along } = link.path.project(car);
    for (const group of this.groups.values()) {
      const { place, run } = group;
      if (place.link !== link || place.kind !== car.model || Math.abs(place.along - along) > 3 || !run) continue;
      const host = new Host(this, car, visit, group as Group & { run: Run });
      if (!host.ways.some(Boolean)) return null;
      this.hosts.add(host);
      return host;
    }
    return null;
  };

  /**
   * May somebody step into the lane between the pavement and a tram? Everybody who drives there has to stand, or be able to stop softly.
   * Without a lane in between, it is only a step over the gutter; there only bicycles come past.
   */
  isLaneFree(vehicle: TrafficCar, at: Point) {
    const f = forward(vehicle.heading);
    return this.vehicles.every((v) => {
      if (v === vehicle || Math.cos(v.heading - vehicle.heading) < 0.5) return true;
      const [dx, dz] = [v.x - at.x, v.z - at.z];
      const [ahead, right] = [dx * f.x + dz * f.z, dz * f.x - dx * f.z];
      if (Math.abs(right) > 3.5 || ahead > sizeOf(v).length / 2 + 0.5) return true;
      const rest = -ahead - sizeOf(v).length / 2 - 1;
      return rest > 0 && (Math.abs(v.speed) < 0.3 ? rest > 0.3 : rest > v.speed + (v.speed * v.speed) / 5);
    });
  }

  /** Metres to the place where somebody who drives past on the right has to stop for people at the doors; Infinity when there is nobody */
  distanceToStop(car: Vehicle) {
    let least = Infinity;
    for (const host of this.hosts) least = Math.min(least, host.distanceFor(car));
    return least;
  }

  /** The visits at which the driver can see people, for the examiner */
  get visits(): readonly Host[] {
    return [...this.hosts];
  }
}

/** The people at the doors of one vehicle */
export class Host implements StopHost {
  /** Everybody who got off here or still wants to */
  private readonly off: Passenger[] = [];
  private left: number;
  private readonly untilNext: number[];
  /** For each door the way from its sill to the pavement; null where something stands in between */
  readonly ways: (Point[] | null)[];
  private boarding: Passenger[] = [];
  private isGone = false;

  constructor(private readonly all: Passengers, readonly car: TrafficCar, readonly visit: StopVisit, private readonly group: Group & { run: Run }) {
    const { run, doors } = group;
    this.ways = DOORS[group.place.kind].map((door, k) => {
      if (doors[k] < 0) return null;
      const from = besideDoor(car, door, 0.35), to = placeOnRun(run, doors[k], 0);
      const long = far(from, to);
      for (let m = 0; m <= long; m += 0.25) {
        const p = { x: from.x + ((to.x - from.x) * m) / long, z: from.z + ((to.z - from.z) * m) / long };
        if (!all.town.network.onRoad(p) && !all.strollers.isFree(p)) return null;
      }
      return [from, to];
    });
    this.untilNext = this.ways.map((_, k) => 0.2 * k);
    this.left = Math.min(OFF, visit.exchange.off, car.onBoard);
  }

  get boardsOverLane() {
    return this.group.place.boarding === 'carriageway';
  }

  get isOver() {
    return this.isGone || this.visit.isOver;
  }

  /** The vehicle goes on without this host. */
  leave() {
    this.isGone = true;
    this.visit.host = null;
  }

  private inside(k: number): Point {
    return besideDoor(this.car, DOORS[this.group.place.kind][k], -INSIDE);
  }

  private get doors() {
    return this.ways.flatMap((way, k) => (way ? [k] : []));
  }

  /** Is somebody in this door or right in front of it? */
  private isTaken(k: number, except?: Passenger) {
    const sill = besideDoor(this.car, DOORS[this.group.place.kind][k]);
    return [...this.off, ...this.boarding].some((p) => p !== except && p.mission && far(p, sill) < CLEAR);
  }

  update(dt: number) {
    const { visit, all, car } = this;
    for (const k of this.doors) this.untilNext[k] -= dt;
    if (visit.phase === 'alighting' && visit.isOpen) for (const k of this.doors) {
      if (!this.left || this.untilNext[k] > 0 || this.isTaken(k)) continue;
      const [from, to] = this.ways[k]!;
      if (!all.isLaneFree(car, from)) continue;
      this.untilNext[k] = BEHIND;
      this.left--;
      car.onBoard--;
      if (!all.hasRoom) continue;
      const p = new Passenger(this.group.run, this.group.random() < 0.5 ? 1 : -1, paceOf(this.group.random), (q) => all.town.network.onRoad(q));
      Object.assign(p, this.inside(k), { door: k, heading: car.heading + Math.PI / 2 });
      p.go('alight', [from, to]);
      this.off.push(p);
      all.bring(p);
    }
    for (const p of this.off) if (p.mission === 'alight' && p.isThere && !p.fall) p.stroll(this.group.doors[p.door]);
    for (const p of [...this.boarding]) {
      if (p.fall || !p.isThere) continue;
      this.boarding.splice(this.boarding.indexOf(p), 1);
      car.onBoard++;
      all.take(p);
    }
  }

  hasAlighted() {
    // Those who are on the pavement no longer stand in anybody's way.
    return !this.left && this.off.every((p) => p.fall || p.mission !== 'alight' || !p.isOnRoad);
  }

  hasBoarded(last: boolean) {
    const { group, car, all } = this;
    if (last || car.onBoard >= car.capacity) return !this.boarding.length;
    const waiting = group.people.filter((p) => p.mission === 'wait' && !p.fall && (!p.line || !car.service || p.line === car.service.name));
    if (!waiting.length || !this.doors.length) return !this.boarding.length;
    for (const k of this.doors) {
      if (this.untilNext[k] > 0 || this.isTaken(k)) continue;
      const mine = waiting.filter((p) => p.door === k || !this.ways[p.door]);
      const next = mine.sort((a, b) => Math.abs(a.s - group.doors[k]) - Math.abs(b.s - group.doors[k]))[0];
      if (!next) continue;
      const [from, to] = this.ways[k]!;
      if (!all.isLaneFree(car, from)) continue;
      this.untilNext[k] = BEHIND;
      waiting.splice(waiting.indexOf(next), 1);
      group.people.splice(group.people.indexOf(next), 1);
      next.go('board', [to, from, this.inside(k)]);
      this.boarding.push(next);
    }
    return false;
  }

  isClear() {
    return !this.boarding.some((p) => !p.fall) && this.doors.every((k) => !this.isTaken(k));
  }

  /** People who are on the road between the vehicle and the pavement */
  get exposed() {
    return [...this.off, ...this.boarding].filter((p) => p.isOnRoad && !p.fall);
  }

  /** Whoever comes along between the vehicle and the pavement stops before the first door that people use. */
  distanceFor(o: Vehicle) {
    const { car, visit } = this;
    if (o === car || !visit.open || Math.cos(o.heading - car.heading) < 0.7 || far(o, car) > 70) return Infinity;
    const f = forward(car.heading);
    const [dx, dz] = [o.x - car.x, o.z - car.z];
    const right = dz * f.x - dx * f.z;
    if (right < car.size.width / 2 - 0.3 || right > car.size.width / 2 + 5) return Infinity;
    const isBusy = this.left > 0 || visit.phase === 'opening' || this.exposed.length > 0 || this.boarding.length > 0;
    if (!isBusy) return Infinity;
    const doors = this.doors.map((k) => besideDoor(car, DOORS[this.group.place.kind][k])).map((p) => (p.x - o.x) * f.x + (p.z - o.z) * f.z - sizeOf(o).length / 2 - 1.2);
    const ahead = doors.filter((rest) => rest > -0.5);
    return ahead.length ? Math.max(0, Math.min(...ahead)) : Infinity;
  }
}

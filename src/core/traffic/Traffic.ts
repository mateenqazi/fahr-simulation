import { FLEET, forward, overlap, type CarState, type SpecialModel, type Vehicle, type VehicleModel } from '../car';
import { tramExit, SPECIALS, tramLinks, type Hazards } from '../hazards';
import { exitsOf, PRACTICE_TOWN, type Link, type Point, type Town } from '../town';
import { mayEnter } from './enter';
import { approachOf, hasRed, sameNode, sameSide, waysMeet, type Approach } from './priority';
import { TrafficCar } from './TrafficCar';

const FREE_AT_START = 45;

export interface Player {
  car: CarState;
  signal: number;
}

/** In a large town, the cars drive only around the player. Farther away than `far`, they begin anew somewhere between the other two. */
const AROUND = { near: 190, most: 420, far: 520 };
/** A new car needs so many free metres in its lane. */
const ROOM = 34;
const LOOK_EVERY = 0.5;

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

/** All other cars in the town. */
export class Traffic {
  readonly cars: TrafficCar[] = [];
  private untilLook = LOOK_EVERY;

  constructor(
    private readonly random: () => number = Math.random, start?: Vehicle, private readonly grip = 1, count?: number, private readonly town: Town = PRACTICE_TOWN,
    private readonly hazards: Hazards | null = null,
  ) {
    const { network } = town;
    const middle = start ?? town.start;
    const links = network.nodes.flatMap((node) => node.arms.map((arm) => arm.in)).filter((link) => !link.closed && (!town.squares || this.isAround(link, middle, 0)));
    while (this.cars.length < (count ?? town.carCount) && links.length) {
      const [link] = links.splice(Math.floor(random() * links.length), 1);
      const car = this.carOn(link, this.cars.length);
      if (!start || Math.hypot(car.x - start.x, car.z - start.z) > FREE_AT_START) this.cars.push(car);
    }
    this.normal = this.cars.length;
    if (hazards?.settings.hazards) this.addSpecials(middle);
    this.untilEmergency = EMERGENCY.first + (hazards ? random() * EMERGENCY.spread : 0);
  }

  /** The number of normal cars; the special vehicles come after them, and an emergency vehicle is always the last. */
  private readonly normal: number;
  private readonly specials: SpecialModel[] = [];
  private untilEmergency: number;
  private emergencyFor = 0;

  private addSpecials(middle: Point, entering = false) {
    const { cyclist, bus, tram } = SPECIALS[this.hazards!.settings.density];
    const wanted: SpecialModel[] = entering ? ['tram'] : [...Array(bus).fill('bus'), ...Array(tram).fill('tram'), ...Array(cyclist).fill('cyclist')];
    for (const model of wanted) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const links = this.linksFor(model, middle, entering ? AROUND.near : 0);
        if (!links.length) break;
        const car = this.carOn(links[Math.floor(this.random() * links.length)], this.cars.length, model);
        if (Math.hypot(car.x - middle.x, car.z - middle.z) < (entering ? AROUND.near : FREE_AT_START) || !this.clearOfCrossings(car) || !this.isAlone(car, null)) continue;
        this.cars.push(car);
        this.specials.push(model);
        break;
      }
    }
  }

  /** The roads on which such a vehicle may begin */
  private linksFor(model: VehicleModel, p: Point, near: number): Link[] {
    const { network, squares } = this.town;
    const roads = squares ? [...network.roadsNear(p, AROUND.most)] : network.roads;
    const trams = model === 'tram' ? tramLinks(this.town) : null;
    const room = model === 'bus' || model === 'tram' ? 60 : ROOM;
    return roads.flatMap((r) => r.links).filter((l) => {
      if (l.closed || l.path.length - l.from.reach - l.to.reach < room || (squares && !this.isAround(l, p, near))) return false;
      if (trams) return trams.has(l) && !!tramExit(l);
      if (model === 'cyclist') return l.road.limit <= 50;
      return model !== 'bus' || l.road.limit > 30;
    });
  }

  /** A replacement vehicle has no approach phase in which pedestrians can see it. */
  private clearOfCrossings(car: TrafficCar) {
    const radius = car.size.length / 2 + 5;
    for (const crossing of this.town.crossingsNear(car, radius))
      if (Math.hypot(car.x - crossing.x, car.z - crossing.z) < radius) return false;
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

  private make(model: VehicleModel, link: Link, s: number, care: number, lane: number, goal: ReadonlySet<Link> | null = null) {
    const car = new TrafficCar(model, this.town.network, link, s, care, this.random, this.grip, lane);
    if (goal) car.follow(goal);
    if (this.hazards) car.obstructionsOf = this.hazards.obstructions.of;
    return car;
  }

  private carOn(link: Link, n: number, model: VehicleModel = FLEET[n % FLEET.length]) {
    const { random } = this;
    const room = link.path.length - link.from.reach - link.to.reach;
    const place = () => {
      for (let attempt = 0; ; attempt++) {
        const s = 8 + random() * (room - 32);
        const along = s + link.from.reach;
        // Nobody begins inside of an obstacle, or on the way around it.
        if (attempt > 6 || !this.hazards || !this.hazards.obstructions.on(link.road).some((o) => {
          const at = o.link === link ? along : link.path.length - along;
          return at > o.from - 26 && at < o.to + 26;
        })) return s;
      }
    };
    const s = place();
    const care = 0.82 + random() * 0.15;
    const lane = link.lanes.length < 2 || model === 'cyclist' || model === 'bus' ? 0 : model === 'tram' ? link.lanes.length - 1 : Math.floor(random() * link.lanes.length);
    return this.make(model, link, s, care, lane);
  }

  /** Is this road long enough for a new car, and between `near` and the greatest distance to a place? */
  private isAround(link: Link, p: Point, near: number) {
    if (link.path.length - link.from.reach - link.to.reach < ROOM) return false;
    const { x, z } = link.path.pose(link.path.length / 2);
    const far = Math.hypot(x - p.x, z - p.z);
    return far >= near && far < AROUND.most;
  }

  /** Cars that are far behind come back on another street around the player. */
  private stayAround(p: Point) {
    const { cars, random, town } = this;
    // A drive can start outside the rail network and reach it later.
    if (this.hazards?.settings.hazards && !this.emergency && cars.length === this.normal + this.specials.length &&
        this.specials.filter(model => model === 'tram').length < SPECIALS[this.hazards.settings.density].tram)
      this.addSpecials(p, true);
    cars.forEach((car, n) => {
      if (Math.hypot(car.x - p.x, car.z - p.z) < AROUND.far || car.hasSiren) return;
      if (n >= this.normal) {
        const model = this.specials[n - this.normal];
        const places = this.linksFor(model, p, AROUND.near);
        if (!places.length) return;
        const next = this.carOn(places[Math.floor(random() * places.length)], n, model);
        if (this.clearOfCrossings(next) && this.isAlone(next, car)) cars[n] = next;
        return;
      }
      const links = [...town.network.roadsNear(p, AROUND.most)].flatMap((r) => r.links).filter((l) => !l.closed && this.isAround(l, p, AROUND.near));
      if (!links.length) return;
      const fresh = this.carOn(links[Math.floor(random() * links.length)], n);
      if (this.clearOfCrossings(fresh) && cars.every((o) => o === car || Math.hypot(o.x - fresh.x, o.z - fresh.z) > 18)) cars[n] = fresh;
    });
  }

  /** `stopFor` gives the metres to a zebra where a car has to let somebody cross. */
  update(dt: number, time: number, player: Player | null, stopFor: (car: Vehicle) => number = () => Infinity) {
    this.untilLook -= dt;
    if (this.town.squares && this.untilLook < 0) {
      this.untilLook = LOOK_EVERY;
      this.stayAround(player?.car ?? this.town.start);
    }
    this.updateEmergency(dt, player);
    const { emergency } = this;
    const person: Vehicle | null = player && { ...player.car, signal: player.signal };
    const playerApproach = player && approachOf(player.car, player.signal, this.town.network);
    for (const car of this.cars) {
      const others = this.cars.filter((c) => c !== car);
      const vehicles: Vehicle[] = person ? [...others, person] : others;
      const ask = () => {
        if (car.hasSiren) {
          const me = car.approach;
          return others.some((o) => sameNode(me, o.approach) && o.approach.entered && !sameSide(me, o.approach) && waysMeet(me, o.approach)) ? 'wait' : 'go';
        }
        const approaches: Approach[] = others.map((c) => c.approach);
        if (playerApproach) approaches.push(playerApproach);
        return mayEnter(car.approach, approaches, vehicles, time, car.waited, car.stood);
      };
      car.makesWay = !!emergency && car !== emergency && hears(car, emergency);
      car.update(dt, vehicles, ask, stopFor(car), !car.hasSiren && hasRed(car.approach, time));
    }
  }

  /** Takes the cars away that stand where the player is put. In a small town, they begin somewhere else. */
  clearAround(p: Point) {
    const { network } = this.town;
    this.cars.forEach((car, n) => {
      if (car.hasSiren || Math.hypot(car.x - p.x, car.z - p.z) > 22) return;
      const model = n < this.normal ? undefined : this.specials[n - this.normal];
      const links = model ? this.linksFor(model, p, 0) : [...network.roadsNear(p, AROUND.most)].flatMap((r) => r.links).filter((l) => !l.closed && this.isAround(l, p, 0));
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
    const other = this.cars.find((c) => overlap(c, vehicle));
    if (other) return other;
    if (this.hazards) for (const { body } of this.hazards.bodiesNear(vehicle)) if (overlap(body, vehicle)) return body;
    for (const p of this.town.parkedNear(vehicle, 8)) if (Math.abs(p.x - vehicle.x) < 6 && Math.abs(p.z - vehicle.z) < 6 && overlap(p, vehicle)) return p;
    return undefined;
  }
}

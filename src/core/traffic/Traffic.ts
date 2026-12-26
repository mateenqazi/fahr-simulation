import { FLEET, overlap, type CarState, type Vehicle } from '../car';
import { PRACTICE_TOWN, type Link, type Point, type Town } from '../town';
import { mayEnter } from './enter';
import { approachOf, hasRed, type Approach } from './priority';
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

/** All other cars in the town. */
export class Traffic {
  readonly cars: TrafficCar[] = [];
  private untilLook = LOOK_EVERY;

  constructor(
    private readonly random: () => number = Math.random, start?: Vehicle, private readonly grip = 1, count?: number, private readonly town: Town = PRACTICE_TOWN,
  ) {
    const { network } = town;
    const middle = start ?? town.start;
    const links = network.nodes.flatMap((node) => node.arms.map((arm) => arm.in)).filter((link) => !link.closed && (!town.squares || this.isAround(link, middle, 0)));
    while (this.cars.length < (count ?? town.carCount) && links.length) {
      const [link] = links.splice(Math.floor(random() * links.length), 1);
      const car = this.carOn(link, this.cars.length);
      if (!start || Math.hypot(car.x - start.x, car.z - start.z) > FREE_AT_START) this.cars.push(car);
    }
  }

  private carOn(link: Link, n: number) {
    const { random } = this;
    const room = link.path.length - link.from.reach - link.to.reach;
    return new TrafficCar(FLEET[n % FLEET.length], this.town.network, link, 8 + random() * (room - 32), 0.82 + random() * 0.15, random, this.grip, link.lanes.length > 1 ? Math.floor(random() * link.lanes.length) : 0);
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
    cars.forEach((car, n) => {
      if (Math.hypot(car.x - p.x, car.z - p.z) < AROUND.far) return;
      const links = [...town.network.roadsNear(p, AROUND.most)].flatMap((r) => r.links).filter((l) => !l.closed && this.isAround(l, p, AROUND.near));
      if (!links.length) return;
      const fresh = this.carOn(links[Math.floor(random() * links.length)], n);
      if (cars.every((o) => o === car || Math.hypot(o.x - fresh.x, o.z - fresh.z) > 18)) cars[n] = fresh;
    });
  }

  /** `stopFor` gives the metres to a zebra where a car has to let somebody cross. */
  update(dt: number, time: number, player: Player | null, stopFor: (car: Vehicle) => number = () => Infinity) {
    this.untilLook -= dt;
    if (this.town.squares && this.untilLook < 0) {
      this.untilLook = LOOK_EVERY;
      this.stayAround(player?.car ?? this.town.start);
    }
    const person: Vehicle | null = player && { ...player.car, signal: player.signal };
    const playerApproach = player && approachOf(player.car, player.signal, this.town.network);
    for (const car of this.cars) {
      const others = this.cars.filter((c) => c !== car);
      const vehicles: Vehicle[] = person ? [...others, person] : others;
      const ask = () => {
        const approaches: Approach[] = others.map((c) => c.approach);
        if (playerApproach) approaches.push(playerApproach);
        return mayEnter(car.approach, approaches, vehicles, time, car.waited, car.stood);
      };
      car.update(dt, vehicles, ask, stopFor(car), hasRed(car.approach, time));
    }
  }

  /** The car that touches this one, if there is one. */
  hit(vehicle: Vehicle): Vehicle | undefined {
    const other = this.cars.find((c) => overlap(c, vehicle));
    if (other) return other;
    for (const p of this.town.parkedNear(vehicle, 8)) if (Math.abs(p.x - vehicle.x) < 6 && Math.abs(p.z - vehicle.z) < 6 && overlap(p, vehicle)) return p;
    return undefined;
  }
}

import { FLEET, overlap, type CarState, type Vehicle } from '../car';
import { PRACTICE_TOWN, type Town } from '../town';
import { mayEnter } from './enter';
import { approachOf, hasRed, type Approach } from './priority';
import { TrafficCar } from './TrafficCar';

const FREE_AT_START = 45;

export interface Player {
  car: CarState;
  signal: number;
}

/** Puts cars on different roads, away from the start of the player. */
function createCars(count: number, random: () => number, grip: number, { network }: Town, keepFree?: Vehicle) {
  const links = network.nodes.flatMap((node) => node.arms.map((arm) => arm.in)).filter((link) => !link.closed);
  const cars: TrafficCar[] = [];
  while (cars.length < count && links.length) {
    const [link] = links.splice(Math.floor(random() * links.length), 1);
    const room = link.path.length - link.from.reach - link.to.reach;
    const start = 8 + random() * (room - 32);
    const car = new TrafficCar(FLEET[cars.length % FLEET.length], network, link, start, 0.82 + random() * 0.15, random, grip);
    if (!keepFree || Math.hypot(car.x - keepFree.x, car.z - keepFree.z) > FREE_AT_START) cars.push(car);
  }
  return cars;
}

/** All other cars in the town. */
export class Traffic {
  readonly cars: TrafficCar[];

  constructor(random: () => number = Math.random, start?: Vehicle, grip = 1, count?: number, private readonly town: Town = PRACTICE_TOWN) {
    this.cars = createCars(count ?? town.carCount, random, grip, town, start);
  }

  /** `stopFor` gives the metres to a zebra where a car has to let somebody cross. */
  update(dt: number, time: number, player: Player | null, stopFor: (car: Vehicle) => number = () => Infinity) {
    const playerApproach = player && approachOf(player.car, player.signal, this.town.network);
    for (const car of this.cars) {
      const others = this.cars.filter((c) => c !== car);
      const vehicles: Vehicle[] = player ? [...others, player.car] : others;
      const ask = () => {
        const approaches: Approach[] = others.map((c) => c.approach);
        if (playerApproach) approaches.push(playerApproach);
        return mayEnter(car.approach, approaches, vehicles, time, car.waited);
      };
      car.update(dt, vehicles, ask, stopFor(car), hasRed(car.approach, time));
    }
  }

  /** The car that touches this one, if there is one. */
  hit(vehicle: Vehicle) {
    return this.cars.find((c) => overlap(c, vehicle)) ?? this.town.parked.find((p) => Math.abs(p.x - vehicle.x) < 6 && Math.abs(p.z - vehicle.z) < 6 && overlap(p, vehicle));
  }
}

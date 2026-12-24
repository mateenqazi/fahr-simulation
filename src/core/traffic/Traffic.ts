import { FLEET, overlap, type CarState, type Vehicle } from '../car';
import { arms, GRID, turnDir, type Dir } from '../town';
import { mayEnter } from './enter';
import { approachOf, hasRed, type Approach } from './priority';
import { TrafficCar } from './TrafficCar';

export const CAR_COUNT = 10;
const FREE_AT_START = 45;

export interface Player {
  car: CarState;
  signal: number;
}

/** Puts cars on different roads, away from the start of the player. */
function createCars(count: number, random: () => number, keepFree?: Vehicle) {
  const roads: { i: number; j: number; dir: Dir }[] = [];
  for (let i = 0; i < GRID; i++)
    for (let j = 0; j < GRID; j++) for (const arm of arms(i, j)) roads.push({ i, j, dir: turnDir(arm, 2) });
  const cars: TrafficCar[] = [];
  while (cars.length < count && roads.length) {
    const [{ i, j, dir }] = roads.splice(Math.floor(random() * roads.length), 1);
    const car = new TrafficCar(FLEET[cars.length % FLEET.length], i, j, dir, 8 + random() * 50, 0.82 + random() * 0.15, random);
    if (!keepFree || Math.hypot(car.x - keepFree.x, car.z - keepFree.z) > FREE_AT_START) cars.push(car);
  }
  return cars;
}

/** All other cars in the town. */
export class Traffic {
  readonly cars: TrafficCar[];

  constructor(random: () => number = Math.random, start?: Vehicle, count = CAR_COUNT) {
    this.cars = createCars(count, random, start);
  }

  /** `stopFor` gives the metres to a zebra where a car has to let somebody cross. */
  update(dt: number, time: number, player: Player | null, stopFor: (car: Vehicle) => number = () => Infinity) {
    const playerApproach = player && approachOf(player.car, player.signal);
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
    return this.cars.find((c) => overlap(c, vehicle));
  }
}

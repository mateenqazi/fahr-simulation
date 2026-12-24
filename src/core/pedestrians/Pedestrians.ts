import { CAR, forward, type Vehicle } from '../car';
import { crossingAhead, CROSSINGS, type Point } from '../town';
import { Pedestrian } from './Pedestrian';

const BODY = 0.25;

/** Is a person, or the place where they step next, in front of or below this car? */
function touches(car: Vehicle, p: Point, space = BODY) {
  const f = forward(car.heading);
  const dx = p.x - car.x;
  const dz = p.z - car.z;
  return Math.abs(dx * f.x + dz * f.z) < CAR.length / 2 + space && Math.abs(dz * f.x - dx * f.z) < CAR.width / 2 + space;
}

/** People step onto the road only when each car stands or can still stop without trouble. */
function letsPass(car: Vehicle, person: Pedestrian) {
  const ahead = crossingAhead(car);
  if (!ahead || ahead.crossing !== person.crossing) return true;
  if (ahead.distance < 0) return false;
  return car.speed < 0.3 || ahead.distance - 1 > (car.speed * car.speed) / 6 + car.speed * 0.8;
}

/** All people in the town. */
export class Pedestrians {
  readonly people: Pedestrian[];

  constructor(random: () => number = Math.random) {
    this.people = CROSSINGS.flatMap((crossing) => {
      const first = new Pedestrian(crossing, random() < 0.5 ? 1 : -1, -0.9, random);
      return random() < 0.6 ? [first, new Pedestrian(crossing, random() < 0.5 ? 1 : -1, 0.9, random)] : [first];
    });
  }

  update(dt: number, cars: readonly Vehicle[]) {
    for (const person of this.people) {
      person.update(
        dt,
        () => cars.every((car) => letsPass(car, person)),
        () => cars.some((car) => Math.abs(car.speed) > 0.3 && touches(car, person, 1)),
      );
    }
  }

  /** Metres to the zebra if this car has to let somebody cross, otherwise Infinity. */
  distanceToStop(car: Vehicle) {
    const ahead = crossingAhead(car);
    if (!ahead || ahead.distance < 0) return Infinity;
    const somebody = this.people.some((p) => p.crossing === ahead.crossing && p.isInWayOf(ahead.heading));
    return somebody ? ahead.distance : Infinity;
  }

  hit(car: Vehicle) {
    return this.people.find((p) => touches(car, p));
  }
}

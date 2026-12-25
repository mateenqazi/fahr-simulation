import { covers, type Vehicle } from '../car';
import { crossingAhead, PRACTICE_TOWN, type Crossing, type CrossingAhead, type Point, type Town } from '../town';
import { Pedestrian } from './Pedestrian';

/** Half the width of a person */
const BODY = 0.25;
/** Below this speed in m/s, a car stands */
const STANDING = 0.3;
/** People keep this distance in metres to cars that move and to cars that stand. */
const SPACE = { moving: 1, standing: BODY + 0.1 };

/** A car and the zebra crossing that it will reach next */
interface Coming {
  car: Vehicle;
  ahead: CrossingAhead | null;
}

/** People step onto the road only when each car stands or can still stop without trouble. */
function letsPass({ car, ahead }: Coming, person: Pedestrian) {
  if (!ahead || ahead.crossing !== person.crossing) return true;
  if (ahead.distance < 0) return false;
  return car.speed < STANDING || ahead.distance - 1 > (car.speed * car.speed) / 6 + car.speed * 0.8;
}

/** Does this car stand on the zebra? */
const standsOn = ({ car, ahead }: Coming, person: Pedestrian) =>
  Math.abs(car.speed) < STANDING && ahead?.crossing === person.crossing && ahead.distance < 0;

/** Is this car in the way of the next step? Walking away from a car is always possible. */
function blocks(car: Vehicle, person: Pedestrian, next: Point) {
  const space = Math.abs(car.speed) < STANDING ? SPACE.standing : SPACE.moving;
  const far = (p: Point) => Math.hypot(p.x - car.x, p.z - car.z);
  return covers(car, next, space) && far(next) < far(person);
}

/** Metres around the driver of a large town in which people walk */
const AROUND = 330;

/** All people in the town. */
export class Pedestrians {
  people: readonly Pedestrian[];
  private readonly known = new Map<Crossing, Pedestrian[]>();
  /** Where the people were chosen the last time */
  private middle: Point;

  constructor(private readonly random: () => number = Math.random, private readonly town: Town = PRACTICE_TOWN) {
    this.middle = town.start;
    this.people = this.peopleAround();
  }

  /** In a large town, only the crossings around the driver have people. */
  private peopleAround() {
    const { town } = this;
    const crossings = town.squares ? [...town.crossingsNear(this.middle, AROUND)] : town.crossings;
    return crossings.flatMap((crossing) => {
      let people = this.known.get(crossing);
      if (!people) this.known.set(crossing, (people = this.peopleAt(crossing)));
      return people;
    });
  }

  private peopleAt(crossing: Crossing) {
    const { random } = this;
    const first = new Pedestrian(crossing, random() < 0.5 ? 1 : -1, -0.9, random);
    return random() < 0.6 ? [first, new Pedestrian(crossing, random() < 0.5 ? 1 : -1, 0.9, random)] : [first];
  }

  /** Follows the driver through a large town. */
  follow(p: Point) {
    if (!this.town.squares || Math.hypot(p.x - this.middle.x, p.z - this.middle.z) < AROUND / 5) return;
    this.middle = { x: p.x, z: p.z };
    this.people = this.peopleAround();
  }

  update(dt: number, cars: readonly Vehicle[]) {
    const coming = cars.map((car) => ({ car, ahead: crossingAhead(car, this.town) }));
    for (const person of this.people) {
      person.zebraIsBlocked = coming.some((c) => standsOn(c, person));
      person.update(
        dt,
        () => coming.every((c) => letsPass(c, person)),
        (next) => cars.some((car) => blocks(car, person, next)),
      );
    }
  }

  /** Metres to the zebra if this car has to let somebody cross, otherwise Infinity. */
  distanceToStop(car: Vehicle) {
    const ahead = crossingAhead(car, this.town);
    if (!ahead || ahead.distance < 0) return Infinity;
    const somebody = this.people.some((p) => p.crossing === ahead.crossing && p.isInWayOf(ahead.heading));
    return somebody ? ahead.distance : Infinity;
  }

  hit(car: Vehicle) {
    return this.people.find((p) => covers(car, p, BODY));
  }
}

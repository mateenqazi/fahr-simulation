import { covers, sizeOf, type Vehicle } from '../car';
import { WALKERS, type Density } from '../hazards/settings';
import { seeded } from '../random';
import { crossingAhead, crossingOn, HALF_ROAD, metresOnRoad, PRACTICE_TOWN, ZEBRA, type Crossing, type CrossingAhead, type Point, type Road, type Town } from '../town';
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

/** Metres to the ends of a road and to zebra crossings in which nobody crosses just like that */
const STRAY = { ends: 16, zebra: 30, seen: 60 };

/** Metres from the bumper to the line on which somebody without a zebra crosses, or null on another road */
function toStray(car: Vehicle, person: Pedestrian) {
  if (Math.hypot(person.x - car.x, person.z - car.z) > STRAY.seen) return null;
  const ahead = metresOnRoad(person.crossing, car);
  const distance = ahead && ahead.metres - sizeOf(car).length / 2 - 1;
  return ahead && distance !== null && distance > -sizeOf(car).length - 2 ? { distance, heading: ahead.heading } : null;
}

/** People look first: they go when every car can still stop without trouble. */
function hasTime(car: Vehicle, person: Pedestrian) {
  const ahead = toStray(car, person);
  if (!ahead) return true;
  return ahead.distance > 1 && (car.speed < STANDING || ahead.distance > (car.speed * car.speed) / 7 + car.speed * 1.1);
}

/** All people in the town. */
export class Pedestrians {
  people: readonly Pedestrian[];
  private readonly known = new Map<Crossing, Pedestrian[]>();
  /** Where the people were chosen the last time */
  private middle: Point;

  constructor(private readonly random: () => number = Math.random, private readonly town: Town = PRACTICE_TOWN,
    /** The part of the roads on which somebody crosses without a zebra */
    private readonly strayShare = 0, private readonly seed = 0, middle: Point = town.start, private readonly density: Density = 'normal',
  ) {
    this.middle = { x: middle.x, z: middle.z };
    this.people = this.peopleAround();
  }

  /** In a large town, only the crossings around the driver have people. */
  private peopleAround() {
    const { town } = this;
    const crossings = town.squares ? [...town.crossingsNear(this.middle, AROUND)] : town.crossings;
    const atZebras = crossings.flatMap((crossing) => {
      let people = this.known.get(crossing);
      if (!people) this.known.set(crossing, (people = this.peopleAt(crossing)));
      return people;
    });
    if (!this.strayShare) return atZebras;
    const roads = town.squares ? town.network.roadsNear(this.middle, AROUND) : town.network.roads;
    return [...atZebras, ...[...roads].flatMap((road) => this.strayOn(road) ?? [])];
  }

  private readonly strays = new Map<Road, Pedestrian | null>();
  private strayOn(road: Road) {
    const known = this.strays.get(road);
    if (known !== undefined) return known;
    const random = seeded(this.seed + road.id * 104729);
    const [first, last] = [road.links[0].from.reach + STRAY.ends, road.path.length - road.links[0].to.reach - STRAY.ends];
    let person: Pedestrian | null = null;
    const fits = road.half === HALF_ROAD && !road.closed && road.limit <= 50 && last - first > 12;
    if (fits && random() < this.strayShare) {
      const crossing = crossingOn(road, first + random() * (last - first));
      const isFree = [...this.town.crossingsNear(crossing, STRAY.zebra + ZEBRA)].every((c) => Math.hypot(c.x - crossing.x, c.z - crossing.z) > STRAY.zebra);
      if (isFree) person = new Pedestrian(crossing, random() < 0.5 ? 1 : -1, 0, this.random, true);
    }
    this.strays.set(road, person);
    return person;
  }

  private peopleAt(crossing: Crossing) {
    const { random } = this;
    const { second, third, rest } = WALKERS[this.density];
    const walker = (lane: number) => new Pedestrian(crossing, random() < 0.5 ? 1 : -1, lane, random, false, rest);
    const people = [walker(-0.9)];
    if (random() < second) people.push(walker(0.9));
    if (third && random() < third) people.push(walker(0));
    return people;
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
      if (!person.fall && person.isOnRoad) {
        const hit = cars.find((car) => Math.abs(car.speed) > STANDING && Math.abs(car.x - person.x) < sizeOf(car).length && covers(car, person, BODY));
        if (hit) person.struckBy(hit);
      }
      if (person.fall) {
        person.fall.update(dt, person);
        continue;
      }
      if (person.isStray) {
        person.update(dt, () => cars.every((car) => hasTime(car, person)), (next) => cars.some((car) => blocks(car, person, next)));
        continue;
      }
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
    return Math.min(this.toZebra(car), this.toStrays(car));
  }

  /** Metres to somebody who is on the road without a zebra */
  private toStrays(car: Vehicle) {
    let least = Infinity;
    if (!this.strayShare) return least;
    for (const p of this.people) {
      if (!p.isStray || !p.isOnRoad) continue;
      const ahead = toStray(car, p);
      if (ahead && ahead.distance > 0 && p.isInWayOf(ahead.heading)) least = Math.min(least, ahead.distance);
    }
    return least;
  }

  private toZebra(car: Vehicle) {
    const ahead = crossingAhead(car, this.town);
    if (!ahead || ahead.distance < 0) return Infinity;
    const somebody = this.people.some((p) => p.crossing === ahead.crossing && p.isInWayOf(ahead.heading));
    return somebody ? ahead.distance : Infinity;
  }

  hit(car: Vehicle) {
    return this.people.find((p) => {
      if (covers(car, p, BODY)) return true;
      if (!p.fall) return false;
      const { direction, angle } = p.fall;
      const reach = 1.5 * Math.sin(angle);
      return [0.5, 1].some((t) => covers(car, { x: p.x + direction.x * reach * t, z: p.z + direction.z * reach * t }, BODY));
    });
  }
}

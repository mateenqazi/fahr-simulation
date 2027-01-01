import { BRIDGES } from '../simulationConfig';
import { covers, sizeOf, type Vehicle } from '../car';
import { WALKERS, type Density } from '../hazards/settings';
import { seeded } from '../random';
import { crossingsAhead, crossingOn, HALF_ROAD, isFord, lightAhead, mayWalk, metresOnRoad, PRACTICE_TOWN, ZEBRA, type Crossing, type CrossingAhead, type Point, type Road, type Town } from '../town';
import { BODY, isHit } from './Fall';
import { Pedestrian, type Ground } from './Pedestrian';
import { WALK } from './pace';

/** Below this speed in m/s, a car stands */
const STANDING = 0.3;
/** People keep this distance in metres to cars that move and to cars that stand. */
const SPACE = { moving: 1, standing: BODY + 0.1 };

/** A car and the crossings that it will reach */
interface Coming {
  car: Vehicle;
  ahead: readonly CrossingAhead[];
}

/** At a zebra without lights, trams go first (section 26 (1) StVO). */
const railsFirst = (car: Vehicle, crossing: Crossing) => !!car.isOnRails && !isFord(crossing);

/** People step onto the road only when each car stands or can still stop without trouble. */
function letsPass({ car, ahead: all }: Coming, person: Pedestrian) {
  const ahead = all.find((a) => a.crossing === person.crossing);
  // Nobody knows where the learner turns to: people wait while that car moves near them.
  if (!ahead) return !!car.onto || Math.abs(car.speed) < STANDING || Math.hypot(car.x - person.crossing.x, car.z - person.crossing.z) > 9;
  if (ahead.distance < 0) return false;
  // Before a tram that moves, only who will be on the other side in time
  if (railsFirst(car, person.crossing) && car.speed >= STANDING && ahead.distance < car.speed * ((2 * person.crossing.road.half) / WALK + 1)) return false;
  return car.speed < STANDING || ahead.distance - 1 > (car.speed * car.speed) / 6 + car.speed * 0.8;
}

/** Does this car stand on the zebra? */
const standsOn = ({ car, ahead }: Coming, person: Pedestrian) =>
  Math.abs(car.speed) < STANDING && ahead.some((a) => a.crossing === person.crossing && a.distance < 0);

/** Is this car in the way of the next step? Walking away from a car is always possible. */
function blocks(car: Vehicle, person: Pedestrian, next: Point) {
  const space = Math.abs(car.speed) < STANDING ? SPACE.standing : SPACE.moving;
  return (car.parts ?? [car]).some((part) => {
    const far = (p: Point) => Math.hypot(p.x - part.x, p.z - part.z);
    return covers(part, next, space) && far(next) < far(person);
  });
}

/** Metres between a person and a wall */
const AIR = 0.3;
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
  private time = 0;
  private readonly known = new Map<Crossing, Pedestrian[]>();
  /** Nobody walks through a house or stands on another road. */
  private readonly ground: Ground = {
    isRoad: (p) => this.town.network.onRoad(p),
    isFree: (p) => ![[0, 0], [AIR, 0], [-AIR, 0], [0, AIR], [0, -AIR]].some(([x, z]) => this.town.hitsBuilding({ x: p.x + x, z: p.z + z })) && !this.town.network.onRoad(p)
      && ![...this.town.parkedNear(p, 8)].some((car) => car.up && covers(car, p, BODY)),
  };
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
    // Crossings without lights and zebra are only marks: there, cars go first.
    const crossings = town.squares ? [...town.walkwaysNear(this.middle, AROUND)].filter((c) => !isFord(c) || c.hasLights) : town.crossings;
    // Who was left far behind would stand still in the middle of the road until somebody comes back.
    const here = new Set<Crossing>(crossings);
    for (const crossing of this.known.keys()) if (!here.has(crossing)) this.known.delete(crossing);
    const atZebras = crossings.flatMap((crossing) => {
      let people = this.known.get(crossing);
      if (!people) this.known.set(crossing, (people = this.peopleAt(crossing)));
      return people;
    });
    if (!this.strayShare) return atZebras;
    const roads = town.squares ? town.network.roadsNear(this.middle, AROUND) : town.network.roads;
    return [...atZebras, ...[...roads].flatMap((road) => this.strayOn(road) ?? [])];
  }

  /** The cars behind the kerb: where they are along the road, how much of it they take, and whether they stand across the pavement */
  private behindKerb(road: Road) {
    return this.town.parkedOn(road).filter((car) => car.up).map((car) => {
      const { along } = road.path.project(car);
      const cos = Math.min(1, Math.abs(Math.cos(car.heading - road.path.pose(along).heading)));
      const { length, width } = sizeOf(car);
      return { along, reach: (length * cos + width * Math.sqrt(1 - cos ** 2)) / 2 + BODY, isAcross: cos < 0.9 };
    });
  }

  /** The nearest place where nobody would have to step out of a parked car; null if there is none */
  private gapNear(road: Road, wanted: number, first: number, last: number): number | null {
    const cars = this.behindKerb(road);
    for (let far = 0; far < 30; far += 0.5) for (const s of [wanted + far, wanted - far]) if (s >= first && s <= last && cars.every((c) => Math.abs(c.along - s) > c.reach)) return s;
    return null;
  }

  /** How far people can walk on the pavement to both sides of a crossing, up to the first car across it */
  private roomAt({ road, metres }: Crossing): [number, number] {
    const room: [number, number] = [Infinity, Infinity];
    for (const { along, reach, isAcross } of this.behindKerb(road)) {
      const side = along < metres ? 0 : 1;
      if (isAcross) room[side] = Math.min(room[side], Math.max(0, Math.abs(along - metres) - reach));
    }
    return room;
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
      const wanted = first + random() * (last - first);
      const crossing = crossingOn(road, this.gapNear(road, wanted, first, last) ?? wanted);
      const isFree = [...this.town.crossingsNear(crossing, STRAY.zebra + ZEBRA)].every((c) => Math.hypot(c.x - crossing.x, c.z - crossing.z) > STRAY.zebra);
      if (isFree && this.gapNear(road, crossing.metres, first, last) !== null) person = new Pedestrian(crossing, random() < 0.5 ? 1 : -1, 0, this.random, true, undefined, this.roomAt(crossing), this.ground);
    }
    this.strays.set(road, person);
    return person;
  }

  private peopleAt(crossing: Crossing) {
    const { random } = this;
    const { second, third, rest } = WALKERS[this.density];
    // There are many crossings with lights: at some of them, nobody waits just now.
    if (isFord(crossing) && random() > second + 0.1) return [];
    const walker = (lane: number) => new Pedestrian(crossing, random() < 0.5 ? 1 : -1, lane, random, false, rest, this.roomAt(crossing), this.ground);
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

  /** `time` is that of the lights; without it, the people count for themselves. */
  update(dt: number, cars: readonly Vehicle[], time = this.time + dt) {
    this.time = time;
    const coming = cars.map((car) => ({ car, ahead: crossingsAhead(car, this.town, true) }));
    for (const person of this.people) {
      if (!person.fall && person.isOnRoad) {
        const hit = cars.find((car) => Math.abs(car.speed) > STANDING && Math.abs(car.x - person.x) < sizeOf(car).length && covers(car, person, BODY));
        if (hit) person.struckBy(hit.parts?.find((part) => covers(part, person, BODY)) ?? hit);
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
      const { crossing } = person;
      person.hasGreen = !isFord(crossing) || mayWalk(crossing, time);
      person.update(
        dt,
        () => person.hasGreen && coming.every((c) => letsPass(c, person)),
        (next) => cars.some((car) => blocks(car, person, next)),
      );
    }
  }

  /** Metres to the zebra if this car has to let somebody cross, or to a red light along the road; otherwise Infinity. */
  distanceToStop(car: Vehicle) {
    return Math.min(this.distanceToPeople(car), this.toLight(car));
  }

  distanceToPeople(car: Vehicle) {
    return Math.min(this.toZebra(car), this.toStrays(car));
  }

  /** Metres to the line of a crossing with lights along the road, when it is not green */
  private toLight(car: Vehicle) {
    if (!this.town.fords) return Infinity;
    const ahead = lightAhead(car, this.town.fords, this.time, sizeOf(car).length, (ford) => metresOnRoad(ford, car)?.metres ?? null);
    // At yellow, only those stop who can do so softly.
    if (!ahead || ahead.distance < 0 || ahead.light === 'green' || (ahead.light === 'yellow' && ahead.distance < (car.speed * car.speed) / 6)) return Infinity;
    return ahead.distance;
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
    // A tram brakes only for people who are already on their way over the road.
    const ahead = crossingsAhead(car, this.town, true).find(({ crossing, distance, heading, isBehindTurn }) =>
      distance >= 0 && this.people.some((p) => p.crossing === crossing && (p.phase === 'cross' || !railsFirst(car, crossing)) && p.isInWayOf(heading, isBehindTurn)));
    return ahead?.distance ?? Infinity;
  }

  hit(car: Vehicle) {
    // Foot traffic is drawn on the ground, including pavements below a deck.
    if ((this.town.bridges.at(car)?.up ?? 0) > BRIDGES.groundPedestrianClearance) return;
    return this.people.find((p) => isHit(car, p));
  }
}

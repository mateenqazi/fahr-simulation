import { CAR, carPoint, type CarState } from '../../car';
import type { Pedestrian, Pedestrians } from '../../pedestrians';
import { FORD, FORD_LINE, lightAt, metresOnRoad, type Ford, type Link, type Town } from '../../town';
import type { ReportFault } from '../faults';

/** Somebody who was on the road for so many seconds was easy to see. */
const SEEN = 1.2;
/** Beside this many metres from the middle of the road, the front of the car is not on the crossing. */
const BESIDE = 0.5;

/** Watches crossings between broken lines: their red light along a road, and the people beside a turning car, who go first. */
export class FordCheck {
  /** Seconds that people have been in the way of this driver */
  private readonly watched = new Map<Pedestrian, number>();
  private readonly on = new Set<Ford>();
  /** Metres to the line at the last moment, for each crossing along the road */
  private readonly before = new Map<Ford, number>();
  /** Does the car stand because of a red light or of somebody who crosses? */
  isWaiting = false;

  constructor(private readonly report: ReportFault, private readonly town: Town) {}

  /** `arrived` is the road on which the car has come into the junction where it is now. */
  update(dt: number, time: number, car: CarState, pedestrians: Pedestrians | undefined, arrived: Link | null) {
    const { fords } = this.town;
    this.isWaiting = false;
    if (!fords) return;
    const front = carPoint(car, CAR.length / 2);
    const near = fords.near(car, 40);
    for (const ford of this.before.keys()) if (!near.has(ford)) this.before.delete(ford);
    for (const ford of near) {
      if (!ford.hasLights) continue;
      if (ford.node) this.turn(dt, ford, car, front, pedestrians, arrived);
      else this.drive(ford, time, car);
    }
  }

  /** A crossing with lights along a road is like a junction with lights: at red, the front stays before the line. */
  private drive(ford: Ford, time: number, car: CarState) {
    const ahead = metresOnRoad(ford, car);
    if (!ahead) return void this.before.delete(ford);
    const distance = ahead.metres - FORD_LINE - CAR.length / 2;
    const last = this.before.get(ford);
    this.before.set(ford, distance);
    const isRed = lightAt(ford, time).startsWith('red');
    if (isRed && distance >= 0 && distance < 15) this.isWaiting = true;
    if (isRed && car.speed > 0 && last !== undefined && last >= 0 && distance < 0) this.report('red', 3, { measurements: { light: 'red' } });
  }

  private turn(dt: number, ford: Ford, car: CarState, front: { x: number; z: number }, pedestrians: Pedestrians | undefined, arrived: Link | null) {
    // On a wide road, somebody at the other side is no reason to wait yet.
    const isNear = (p: Pedestrian) => ford.road.half <= 4 || Math.hypot(p.x - front.x, p.z - front.z) < 6.5;
    // Only whoever turns into this road meets people at green. The way into the junction has its own light.
    const people = arrived && arrived.to === ford.node && arrived.road !== ford.road ? pedestrians?.people.filter((p) => p.crossing === ford && p.isOnRoad && isNear(p) && p.isInWayOf(car.heading)) ?? [] : [];
    for (const person of this.watched.keys()) if (person.crossing === ford && !people.includes(person)) this.watched.delete(person);
    for (const person of people) this.watched.set(person, (this.watched.get(person) ?? 0) + dt);
    const { along, far } = ford.road.path.project(front);
    const isOn = Math.abs(along - ford.metres) < FORD / 2 && far < ford.road.half + BESIDE && car.speed > 0.3;
    if (people.length && !isOn && Math.hypot(front.x - ford.x, front.z - ford.z) < 12) this.isWaiting = true;
    if (isOn && !this.on.has(ford) && people.some((p) => (this.watched.get(p) ?? 0) > SEEN)) this.report('turnPerson', 5, {
      measurements: { duration: Math.max(...people.map(p => this.watched.get(p) ?? 0)), thresholdSeconds: SEEN },
    });
    if (isOn) this.on.add(ford);
    else this.on.delete(ford);
  }

  reset() {
    this.watched.clear();
    this.on.clear();
    this.before.clear();
  }
}

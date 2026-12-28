import { CAR, forward, sizeOf, type CarState, type Vehicle } from '../../car';
import type { Hazards } from '../../hazards';
import type { Pedestrians } from '../../pedestrians';
import { angleBetween, isCycleStreet, paintedBand, type Link, type Network, type Town } from '../../town';
import type { TrafficCar } from '../../traffic';
import type { ReportFault } from '../faults';

/** Metres to a cyclist in town and on faster roads. Below `danger`, it is a serious fault in the report of the examiner. */
const CYCLIST = { town: 1.5, outside: 2, tolerance: 0.15 };
/** On a cycle lane behind a solid line, cyclists have their own part of the road: who drives in the lane beside it keeps enough room. */
const OWN_LANE = 0.8;
/** km/h beside a bus with hazard lights: walking pace, with some room for the speedometer */
const BUS = 15;
const DOOR = { gap: 0.7, speed: 30 / 3.6, seconds: 1 };
/** Seconds for which a siren may wait behind the car */
const SIREN = 7;
/** Metres beside a person on the road, and the speed from which it is dangerous, in m/s */
const PERSON = { beside: 1.6, speed: 3.5 };

/** Where another one is, seen from the car: metres ahead and to the right */
function seenFrom(car: CarState, p: { x: number; z: number }) {
  const f = forward(car.heading);
  const [dx, dz] = [p.x - car.x, p.z - car.z];
  return { ahead: dx * f.x + dz * f.z, right: dz * f.x - dx * f.z };
}

/** Cyclists, buses, obstacles, people on the road, open doors and emergency vehicles */
export class HazardCheck {
  private readonly network: Network;
  private doorTime = 0;
  private sirenTime = 0;
  private narrowTime = 0;
  private wasCut = false;

  constructor(private report: ReportFault, private town: Town, private hazards: Hazards) {
    this.network = town.network;
  }

  /** Does the car have to drive on the left side at the moment, because something stands or rolls in its lane? */
  isPassing(car: CarState, cars: readonly TrafficCar[]) {
    const isInWay = (v: Vehicle) => {
      const { ahead, right } = seenFrom(car, v);
      return ahead > -sizeOf(v).length / 2 - 9 && ahead < 16 + sizeOf(v).length / 2 && right > 0 && right < 5;
    };
    for (const { body } of this.hazards.bodiesNear(car, 20)) if (isInWay(body)) return true;
    return cars.some((c) => (c.model === 'cyclist' || c.speed < 1) && Math.cos(c.heading - car.heading) > 0.7 && isInWay(c));
  }

  update(dt: number, car: CarState, cars: readonly TrafficCar[], pedestrians: Pedestrians | undefined, arrived: Link | null) {
    const limit = this.network.limitAt(car);
    for (const other of cars) {
      if (Math.abs(other.x - car.x) > 40 || Math.abs(other.z - car.z) > 40) continue;
      if (other.model === 'cyclist') this.besideCyclist(car, other, limit, arrived);
      if (other.isAtStop && other.hasHazardLights) this.besideBus(car, other);
    }
    if (!arrived) this.wasCut = false;
    this.atObstacle(dt, car, cars, arrived);
    this.besidePeople(car, pedestrians);
    this.besideParked(dt, car);
    this.beforeSiren(dt, car, cars);
  }

  private besideCyclist(car: CarState, cyclist: TrafficCar, limit: number, arrived: Link | null) {
    const { ahead, right } = seenFrom(car, cyclist);
    const isSameWay = Math.cos(cyclist.heading - car.heading) > 0.8;
    if (arrived) {
      // Turning right across the way of somebody who goes straight on
      const turned = angleBetween(arrived.arrival.heading, car.heading);
      if (this.wasCut || turned < 0.2 || turned > 2 || car.speed < 1 || right < 0.6 || right > 4 || ahead > 1.5 || ahead < -7) return;
      if (Math.cos(cyclist.heading - arrived.arrival.heading) < 0.9 || cyclist.signal === 1) return;
      this.wasCut = true;
      this.report('cyclistCut', 6, { car: cyclist });
      return;
    }
    if (!isSameWay || Math.abs(ahead) > (CAR.length + cyclist.size.length) / 2 || car.speed < Math.max(4, cyclist.speed + 1)) return;
    const gap = Math.abs(right) - (CAR.width + cyclist.size.width) / 2;
    const band = paintedBand(this.network.linkOf(cyclist, cyclist.heading).link);
    // In a cycle street, cyclists use the whole road, so there is no part of their own.
    const least = band?.isSolid && !isCycleStreet(band.link.road) ? OWN_LANE : limit > 50 ? CYCLIST.outside : CYCLIST.town;
    if (right > 0 && gap < least - CYCLIST.tolerance) this.report('cyclistGap', 8, { car: cyclist });
  }

  private besideBus(car: CarState, bus: TrafficCar) {
    const { ahead, right } = seenFrom(car, bus);
    if (Math.abs(ahead) < bus.size.length / 2 && Math.abs(right) < 7 && Math.abs(car.speed) * 3.6 > BUS) this.report('busPass', 12, { car: bus });
  }

  /** Whoever has the obstacle in the own lane waits for oncoming traffic. */
  private atObstacle(dt: number, car: CarState, cars: readonly TrafficCar[], arrived: Link | null) {
    const { link, along, right } = this.network.linkOf(car, car.heading);
    const obstacle = !arrived && car.speed > 1 && right < 0.75 ? this.hazards.obstructions.of(link).find((o) => along > o.from - 14 && along < o.to + 4) : undefined;
    const oncoming = obstacle && cars.find((c) => {
      if (Math.cos(c.heading - car.heading) > -0.7 || c.speed < 1 || c.model === 'cyclist') return false;
      const { ahead } = seenFrom(car, c);
      return ahead > 0 && ahead < 45 && ahead < (car.speed + c.speed) * 1.6 + 4 && Math.abs(link.path.project(c).right) < link.road.half;
    });
    this.narrowTime = oncoming ? this.narrowTime + dt : 0;
    if (oncoming && this.narrowTime > 0.4) this.report('oncoming', 10, { car: oncoming });
  }

  private besidePeople(car: CarState, pedestrians: Pedestrians | undefined) {
    if (!pedestrians || car.speed < PERSON.speed) return;
    for (const p of pedestrians.people) {
      if (!p.isStray || !p.isOnRoad) continue;
      const { ahead, right } = seenFrom(car, p);
      if (Math.abs(ahead) < CAR.length / 2 + 0.6 && Math.abs(right) < CAR.width / 2 + PERSON.beside - 0.6) this.report('pedestrianClose', 6);
    }
  }

  private besideParked(dt: number, car: CarState) {
    let isClose = false;
    if (car.speed > DOOR.speed) {
      for (const parked of this.town.parkedNear(car, 10)) {
        const { ahead, right } = seenFrom(car, parked);
        if (Math.abs(ahead) < 4 && Math.abs(right) - (CAR.width + sizeOf(parked).width) / 2 < DOOR.gap) isClose = true;
      }
    }
    this.doorTime = isClose ? this.doorTime + dt : 0;
    if (this.doorTime > DOOR.seconds) this.report('doorZone', 20);
  }

  private beforeSiren(dt: number, car: CarState, cars: readonly TrafficCar[]) {
    const siren = cars.find((c) => c.hasSiren);
    const front = siren && siren.speed < 4 ? siren.waitsBehind : null;
    const isMe = !!front && Math.hypot(front.x - car.x, front.z - car.z) < 0.5;
    this.sirenTime = isMe ? this.sirenTime + dt : 0;
    if (this.sirenTime > SIREN) this.report('emergencyBlocked', 20, { car: siren });
  }
}

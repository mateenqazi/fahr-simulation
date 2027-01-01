import { speedKmh } from '../../car/speed';
import { CAR, forward, type CarState } from '../../car';
import type { Network } from '../../town';
import type { TrafficCar } from '../../traffic';
import type { Host, Passengers } from '../../transit/Passengers';
import type { FaultId, ReportFault } from '../faults';

/** km/h: walking pace, with some room for the speedometer */
const WALKING = 15;
/** Metres in which buses and trams matter */
const NEAR = 90;
/** A driver needs so many seconds to react, and brakes with so many m/s² without danger for anybody behind. */
const REACTS = 1.2, BRAKES = 3.5;
/** Metres beside and before the car in which a person is in danger, and the speed from which it counts, in m/s */
const PERSON = { beside: 0.9, ahead: 1.5, speed: 1.5 };

/** Where the car is, seen from a bus or tram: metres in front of its middle and to its right */
export function seenFrom(vehicle: { x: number; z: number; heading: number }, p: { x: number; z: number }) {
  const f = forward(vehicle.heading);
  const [dx, dz] = [p.x - vehicle.x, p.z - vehicle.z];
  return { ahead: dx * f.x + dz * f.z, right: dz * f.x - dx * f.z };
}
const canStop = (rest: number, speed: number, grip: number) => rest > speed * REACTS + speed ** 2 / (2 * BRAKES * grip);

/** What the driver has seen of one vehicle at one stop. A situation counts only when there was time to react to it. */
interface Seen {
  /** Its warning: hazard lights, open doors, the signal to leave. False: it came too late for this driver. */
  warned: Partial<Record<'hazard' | 'doors' | 'leaves', boolean>>;
  wasBehind: boolean;
  /** Each fault counts once for each stop. */
  told: Set<FaultId>;
}

/**
 * Section 20 StVO: driving past buses and trams at stops. Nothing here asks for more than the law: a protected platform, a bus without
 * hazard lights and people on the pavement are no reason for walking pace.
 */
export class TransitCheck {
  private readonly seen = new WeakMap<TrafficCar, Seen>();

  constructor(private readonly report: ReportFault, private readonly network: Network, private readonly grip = 1) {}

  update(car: CarState, cars: readonly TrafficCar[], passengers?: Passengers) {
    let road: unknown;
    for (const o of cars) {
      if ((o.model !== 'bus' && !o.isOnRails) || Math.abs(o.x - car.x) > NEAR || Math.abs(o.z - car.z) > NEAR) continue;
      const isNearStop = !!o.visit || (o.toStop !== null && o.hasHazardLights) || o.wantsToLeave;
      if (!isNearStop) {
        // On the first metres behind its stop, a bus still needs its place.
        if (!(o.model === 'bus' && o.signal === -1 && o.speed < 3)) this.seen.delete(o);
        continue;
      }
      // Another carriageway beside this one is another road.
      road ??= this.network.linkOf(car, car.heading).link.road;
      if (road !== o.here.link.road) continue;
      this.beside(car, o, passengers?.visits.find((h) => h.car === o) ?? null);
    }
  }

  private beside(car: CarState, o: TrafficCar, host: Host | null) {
    let seen = this.seen.get(o);
    if (!seen) this.seen.set(o, (seen = { warned: {}, wasBehind: false, told: new Set() }));
    const { ahead, right } = seenFrom(o, car);
    const isSameWay = Math.cos(car.heading - o.heading) > 0.7;
    const speed = Math.abs(car.speed);
    const long = (o.size.length + CAR.length) / 2;
    /** Free metres until the car is beside the vehicle; it comes from behind or from ahead. */
    const rest = (isSameWay ? -ahead : ahead) - long;
    /** Speed that the driver has to lose: down to walking pace beside a vehicle that stands, or to the one of a bus that still drives */
    const closing = Math.max(0, speed - (isSameWay && o.speed > 1 ? o.speed : WALKING / 3.6));
    const warn = (kind: keyof Seen['warned'], isOn: boolean) => {
      if (isOn) seen.warned[kind] ??= canStop(rest, closing, this.grip) || speed * 3.6 < WALKING;
      return isOn && !!seen.warned[kind];
    };
    const tell = (id: FaultId, note: string) => {
      if (seen.told.has(id)) return;
      seen.told.add(id);
      this.report(id, 0, { car: o, note, measurements: { lateralMetres: right, longitudinalMetres: ahead } });
    };
    const name = nameOf(o);
    const isBeside = Math.abs(ahead) < long - 0.5 && Math.abs(right) < 7;

    const hasHazard = warn('hazard', o.model === 'bus' && o.hasHazardLights && (o.isAtStop || o.toStop !== null));
    if (isSameWay && rest > 0) seen.wasBehind = true;
    if (hasHazard && o.isAtStop && isBeside && speed * 3.6 > WALKING) tell('busPass', `${name} stood at its stop with hazard lights, ${isSameWay ? 'on your side' : 'on the other side'} of the road. Walking pace was expected, with enough distance that nobody is in danger.`);
    if (hasHazard && !o.isAtStop && isSameWay && seen.wasBehind && o.speed > 0.5 && ahead > 0 && ahead < long + 4) tell('busOvertake', `${name} was on its way to the stop with hazard lights. You had to stay behind it.`);

    // Trams, and buses beside whose doors somebody can drive: only on the right, where the people are.
    const crossesLane = o.boardsFromRoad || !!host?.boardsOverLane;
    const isOpen = !!o.visit && o.visit.open > 0;
    const exposed = host?.exposed ?? [];
    if (warn('doors', isOpen && (crossesLane || exposed.length > 0)) && isSameWay && right > 1 && isBeside && speed * 3.6 > WALKING)
      tell('stopPass', `People got off and on ${name} over the lane on its right side, the one that you used. Walking pace was expected, and a stop if somebody was in the way.`);
    if (seen.warned.doors !== false && speed > PERSON.speed) for (const p of exposed) {
      const at = seenFrom(car, p);
      if (Math.abs(at.right) > CAR.width / 2 + PERSON.beside || at.ahead < -CAR.length / 2 || at.ahead > CAR.length / 2 + PERSON.ahead) continue;
      tell('passengerDanger', `A passenger was between ${name} and the pavement, ${Math.max(0, Math.abs(at.right) - CAR.width / 2).toFixed(1)} m beside your way${crossesLane ? ', in the lane that you used' : ''}. You had to wait until nobody was on the road any more.`);
      break;
    }

    // With two lanes for each direction, the bus stays in the right one, and nobody has to wait for it.
    const wants = warn('leaves', o.wantsToLeave && o.here.link.lanes.length === 1);
    if ((wants || (seen.warned.leaves && o.signal === -1 && o.speed < 3)) && isSameWay && seen.wasBehind && speed > 1 && ahead > 1 && ahead < long + 3)
      tell('busLeave', `${name} had shut its doors and signalled to the left before you reached it. You had to let it leave its stop.`);
  }
}

export const nameOf = (o: TrafficCar) => `The ${o.isOnRails ? 'tram' : 'bus'}${o.service ? ` ${o.service.name}` : ''}`;

export type TransitAdvice = 'busAhead' | 'busStands' | 'peopleAtDoors' | 'busLeaves';
/** What an instructor says before the driver reaches a bus or tram at its stop */
export function transitAdvice(car: CarState, cars: readonly TrafficCar[], network: Network, stopWay: number): TransitAdvice | null {
  for (const o of cars) {
    if ((o.model !== 'bus' && !o.isOnRails) || Math.abs(o.x - car.x) > NEAR || Math.abs(o.z - car.z) > NEAR || !(o.visit || o.hasHazardLights)) continue;
    const { ahead, right } = seenFrom(o, car);
    const isSameWay = Math.cos(car.heading - o.heading) > 0.7;
    const rest = (isSameWay ? -ahead : ahead) - (o.size.length + CAR.length) / 2;
    if (rest > stopWay + 12 || rest < -o.size.length - CAR.length || Math.abs(right) > 9 || network.linkOf(car, car.heading).link.road !== o.here.link.road) continue;
    if (o.model === 'bus' && o.hasHazardLights) {
      if (o.isAtStop) return speedKmh(car.speed) > WALKING - 5 ? 'busStands' : null;
      if (o.toStop !== null && isSameWay) return 'busAhead';
    }
    if (!isSameWay) continue;
    if (o.wantsToLeave && o.here.link.lanes.length === 1 && rest > 0) return 'busLeaves';
    if (o.boardsFromRoad && right > -1) return 'peopleAtDoors';
  }
  return null;
}

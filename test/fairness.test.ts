import { describe, expect, it } from 'vitest';
import { isLeaving, touching } from '../src/app/contact';
import type { CarState } from '../src/core/car';
import { TrafficCheck } from '../src/core/exam/checks/traffic';
import { standsInTraffic } from '../src/core/exam/checks/pullOver';
import { QUIET } from './helpers/robot';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { lanePoint, lightState, PRACTICE_TOWN, type Link } from '../src/core/town';
import { Traffic, type TrafficCar } from '../src/core/traffic';
import { linkTo } from './helpers/places';

const DT = 1 / 60;
const car = (more: Partial<CarState> = {}): CarState => ({ x: 102, z: 250, heading: 0, speed: 0, steer: 0, reverse: false, ...more });
const nobody = QUIET;

/** The cars that a test looks for, in a few towns. */
function* passing(want: (c: TrafficCar) => boolean) {
  for (let seed = 1; seed <= 6; seed++) {
    const traffic = new Traffic(seeded(seed));
    for (let t = 0; t < 300; t += DT) {
      traffic.update(DT, t, null);
      for (const c of traffic.cars) if (want(c)) yield { c, t };
    }
  }
}

/** Reports of the check when the player enters the junction at the end of `arrived` while `other` is there. */
function enter(player: CarState, arrived: Link, other: TrafficCar, time: number, signal: -1 | 0 | 1 = 0) {
  const reports: string[] = [];
  new TrafficCheck((id) => reports.push(id)).update(DT, time, player, { ...QUIET, signal }, [other], arrived);
  return reports;
}

describe('giving way', () => {
  // The player drives east from the stop sign at (1, 2); the other car goes straight on to the north.
  const player = car({ x: 88.5, z: 202, heading: Math.PI / 2, speed: 10 });
  const arrived = linkTo(1, 2, 1);
  const straightNorth = (c: TrafficCar) => {
    const a = c.approach;
    return a.arrival === linkTo(1, 2, 0).arrival && a.turn === 'straight' && a.speed > 8 && a.distance < 20;
  };

  it('a car that comes across is a fault, one that is almost gone is not', () => {
    const early = new Set<string>();
    const late = new Set<string>();
    let gone = 0;
    for (const { c, t } of passing(straightNorth)) {
      const reports = enter(player, arrived, c, t);
      if (c.z > 215) reports.forEach((r) => early.add(r));
      if (c.isInJunction && c.z < 194) {
        gone++;
        reports.forEach((r) => late.add(r));
      }
    }
    expect([...early]).toEqual(['giveWay']);
    expect(gone).toBeGreaterThan(10);
    expect([...late]).toEqual([]);
  });

  it('rolling to the edge is no fault as long as one can still stop, but driving on is', () => {
    let seen = 0;
    for (const { c, t } of passing((c) => straightNorth(c) && c.approach.distance > 5 && c.approach.distance < 9)) {
      const reports: string[] = [];
      const check = new TrafficCheck((id) => reports.push(id));
      const at = (x: number, speed: number) => check.update(DT, t, { ...player, x, speed }, QUIET, [c], arrived);
      at(88.5, 3);
      at(90, 2);
      at(91, 0);
      expect(reports).toEqual([]);
      at(97, 4);
      at(98, 4);
      expect(reports).toEqual(['giveWay']);
      if (++seen > 20) break;
    }
    expect(seen).toBeGreaterThan(5);
  });

  it('turning left on yellow in front of an oncoming car is a fault', () => {
    const oncoming = (c: TrafficCar) => {
      const a = c.approach;
      return a.arrival.control === 'light' && a.turn === 'straight' && a.speed > 8 && a.entered && !c.isInJunction && a.distance < 15;
    };
    let seen = 0;
    for (const { c, t } of passing(oncoming)) {
      const { arrival } = c.approach;
      if (lightState(arrival, t) !== 'yellow') continue;
      seen++;
      const opposite = arrival.node.arms.find((arm) => Math.cos(arm.in.arrival.heading - arrival.heading) < -0.9)!.in;
      const me = car({ ...lanePoint(opposite, opposite.path.length - 11), speed: 9 });
      expect(enter(me, opposite, c, t, -1)).toEqual(['giveWay']);
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('the end of the test', () => {
  const inFront = (z: number, heading = 0) => [{ x: 102, z, heading, speed: 0 } as unknown as TrafficCar];
  it('does not come behind another car or in front of a junction', () => {
    expect(standsInTraffic(car(), nobody, inFront(243), PRACTICE_TOWN.network)).toBe(true);
    expect(standsInTraffic(car({ z: 213 }), nobody, [], PRACTICE_TOWN.network)).toBe(true);
  });
  it('comes on a free road', () => {
    expect(standsInTraffic(car(), nobody, [], PRACTICE_TOWN.network)).toBe(false);
    expect(standsInTraffic(car(), nobody, inFront(225), PRACTICE_TOWN.network)).toBe(false);
  });
});

describe('a car that stands on a zebra', () => {
  const parked = car({ z: 150 });
  it('does not stop the traffic in the other lane for long', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const people = new Pedestrians(seeded(seed));
      const traffic = new Traffic(seeded(seed + 1));
      const still = traffic.cars.map(() => 0);
      for (let t = 0; t < 300; t += DT) {
        traffic.update(DT, t, { car: parked, signal: 0 }, (c) => people.distanceToStop(c));
        people.update(DT, [...traffic.cars, parked]);
        traffic.cars.forEach((c, n) => {
          const oncoming = c.x < 100 && c.x > 96 && c.z < 150 && c.z > 105;
          still[n] = oncoming && c.speed < 0.1 ? still[n] + DT : 0;
          expect(still[n], `seed ${seed}, car ${n}`).toBeLessThan(30);
        });
      }
    }
  });

  it('people do not walk into it', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const people = new Pedestrians(seeded(seed));
      const here = people.people.filter((p) => p.crossing.x === 100 && p.crossing.z === 150);
      const middle = () => here.some((p) => p.phase === 'cross' && Math.abs(p.x - 98) < 1);
      // The car appears from nowhere, so nobody may stand at its place.
      for (let t = 0; t < 120 && !(middle() && !people.hit(parked)); t += DT) people.update(DT, []);
      for (let t = 0; t < 60; t += DT) {
        people.update(DT, [parked]);
        expect(people.hit(parked)).toBeUndefined();
      }
      // Whoever had to give up is back on the pavement.
      expect(here.every((p) => p.phase !== 'cross')).toBe(true);
    }
  });
});

describe('touching', () => {
  it('a car can move away from somebody, but not through', () => {
    const none = { hit: () => undefined } as unknown as Pedestrians;
    const other = { x: 102, z: 246 };
    const traffic = { hit: (c: CarState) => (Math.abs(c.z - other.z) < 4.2 ? other : undefined) } as unknown as Traffic;
    const contact = touching(car(), traffic, none)!;
    expect(contact.kind).toBe('car');
    expect(isLeaving(car(), car({ z: 249.9 }), contact, traffic, none)).toBe(false);
    expect(isLeaving(car(), car({ z: 250.1 }), contact, traffic, none)).toBe(true);
    expect(isLeaving(car({ z: 251 }), car(), contact, traffic, none)).toBe(false);
  });
});

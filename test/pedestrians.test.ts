import { describe, expect, it } from 'vitest';
import type { CarState } from '../src/core/car';
import { Exam, type Mode } from '../src/core/exam';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { crossingAhead, PRACTICE_TOWN } from '../src/core/town';
import { QUIET } from './helpers/robot';
import { Traffic } from '../src/core/traffic';

const DT = 1 / 60;
const car = (more: Partial<CarState> = {}): CarState => ({ x: 102, z: 190, heading: 0, speed: 0, steer: 0, reverse: false, ...more });
const nobody = QUIET;

describe('zebra crossings', () => {
  it('are found by cars in both directions', () => {
    const zebra = PRACTICE_TOWN.crossings.find((c) => c.x === 100 && c.z === 150)!;
    // Its road leads from north to south.
    expect(Math.abs(zebra.along.z)).toBeCloseTo(1);
    expect(Math.abs(zebra.across.x)).toBeCloseTo(1);
    expect(crossingAhead(car(), PRACTICE_TOWN)!.distance).toBeCloseTo(40 - 4.1);
    expect(crossingAhead(car({ x: 98, z: 140, heading: Math.PI }), PRACTICE_TOWN)!.distance).toBeCloseTo(10 - 4.1);
    expect(crossingAhead(car({ z: 140 }), PRACTICE_TOWN)).toBeNull();
    expect(crossingAhead(car({ x: 120, z: 98, heading: -Math.PI / 2 }), PRACTICE_TOWN)).toBeNull();
  });
});

describe('pedestrians', () => {
  it('cross the road, and only on a zebra', () => {
    const town = new Pedestrians(seeded(1));
    const crossed = new Set<unknown>();
    for (let t = 0; t < 180; t += DT) {
      town.update(DT, []);
      for (const p of town.people) {
        if (p.phase === 'cross') crossed.add(p);
        else if (PRACTICE_TOWN.network.onRoad(p)) throw new Error(`on the road at ${t.toFixed(1)}: ${p.x}, ${p.z}`);
        if (PRACTICE_TOWN.hitsBuilding(p)) throw new Error(`in a house at ${t.toFixed(1)}: ${p.x}, ${p.z}`);
      }
    }
    expect(crossed.size).toBe(town.people.length);
  });

  /** Runs until somebody waits at (100, 150), while a car drives there at a steady speed. */
  const passing = (speed: number, distance: number, mode: Mode = 'exam') => {
    const town = new Pedestrians(seeded(2));
    const at = { x: 100, z: 150 };
    const waiting = () => town.people.some((p) => p.crossing.x === at.x && p.crossing.z === at.z && p.phase === 'wait');
    while (!waiting()) town.update(DT, []);
    const exam = new Exam(mode, seeded(1));
    const c = car({ z: 150 + 4.1 + distance, speed });
    for (let t = 0; t < 12 && c.z > 135; t += DT) {
      c.z -= c.speed * DT;
      town.update(DT, [c]);
      exam.update(DT, c, nobody, { pedestrians: town });
    }
    return exam.faults.map((f) => f.id);
  };
  it('not stopping is a serious fault', () => expect(passing(12, 35)).toEqual(['zebra']));
  it('nobody can stop at once: no fault', () => expect(passing(12, 8)).toEqual([]));

  it('are never hit by the other cars, and nothing jams', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const town = new Pedestrians(seeded(seed));
      const traffic = new Traffic(seeded(seed + 50));
      const still = traffic.cars.map(() => 0);
      let stops = 0;
      for (let t = 0; t < 400; t += DT) {
        traffic.update(DT, t, null, (c) => town.distanceToStop(c));
        town.update(DT, traffic.cars);
        traffic.cars.forEach((c, n) => {
          if (town.hit(c)) throw new Error(`seed ${seed}: person hit at ${t.toFixed(1)}`);
          still[n] = c.speed < 0.1 ? still[n] + DT : 0;
          if (still[n] > 90) throw new Error(`seed ${seed}: jam at ${t.toFixed(1)}`);
          if (c.speed < 0.1 && town.distanceToStop(c) < 3) stops++;
        });
      }
      expect(stops).toBeGreaterThan(0);
    }
  });
});

it('populates distant Frankfurt crossings when the same car moves', async () => {
  const { frankfurt } = await import('./helpers/city');
  const town = frankfurt('Bornheim');
  const driver = { ...town.start };
  const people = new Pedestrians(seeded(5), town, 0, 2, driver);
  const far = town.crossings.find(c => Math.hypot(c.x - driver.x, c.z - driver.z) > 1000)!;
  const populated = () => people.people.some(p => p.crossing === far);
  expect(populated()).toBe(false);
  Object.assign(driver, { x: far.x, z: far.z });
  people.follow(driver);
  expect(populated()).toBe(true);
});

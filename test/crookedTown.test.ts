import { describe, expect, it } from 'vitest';
import { overlap } from '../src/core/car';
import { Exam, startIn } from '../src/core/exam';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { Traffic } from '../src/core/traffic';
import { CROOKED_TOWN } from './helpers/crookedTown';
import { driveExam, type Habits } from './helpers/robot';

const DT = 1 / 60;

describe('a town without a grid', () => {
  const town = CROOKED_TOWN;

  it('has traffic and people without crashes, jams or red lights', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const traffic = new Traffic(seeded(seed), undefined, 1, 7, town);
      const people = new Pedestrians(seeded(seed + 30), town);
      const still = traffic.cars.map(() => 0);
      let way = 0;
      for (let t = 0; t < 400; t += DT) {
        traffic.update(DT, t, null, (c) => people.distanceToStop(c));
        people.update(DT, traffic.cars);
        traffic.cars.forEach((car, n) => {
          const where = `seed ${seed}, car ${n} at ${t.toFixed(1)} near ${car.x.toFixed()}, ${car.z.toFixed()}`;
          still[n] = car.speed < 0.1 ? still[n] + DT : 0;
          way += car.speed * DT;
          if (still[n] > 60) throw new Error(`jam: ${where}`);
          if (!town.network.onRoad(car)) throw new Error(`off the road: ${where}`);
          if (people.hit(car)) throw new Error(`person hit: ${where}`);
          if (traffic.cars.some((o, m) => m > n && overlap(car, o))) throw new Error(`crash: ${where}`);
        });
      }
      expect(way / traffic.cars.length, `seed ${seed}`).toBeGreaterThan(1500);
    }
  }, 180000);

  const drive = (seed: number, habits: Partial<Habits> = {}) =>
    driveExam(
      new Exam('exam', seeded(seed), undefined, town), habits, new Traffic(seeded(seed + 100), startIn(town), 1, 5, town),
      new Pedestrians(seeded(seed + 200), town), undefined, 600, town,
    );

  it('lets a careful driver pass', () => {
    for (let seed = 0; seed < 12; seed++) {
      const exam = drive(seed);
      expect({ seed, faults: exam.faults.map((f) => f.id), passed: !!exam.passed }).toEqual({ seed, faults: [], passed: true });
    }
  }, 180000);

  it('finds the faults of a careless driver', () => {
    const faults = (habits: Partial<Habits>) => new Set(Array.from({ length: 6 }, (_, seed) => drive(seed, habits).faults.map((f) => f.id)).flat());
    expect(faults({ signal: false })).toContain('signal');
    expect(faults({ look: false })).toContain('shoulder');
    expect(faults({ stop: false })).toContain('stop');
  }, 180000);
});

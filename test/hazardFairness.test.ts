import { describe, expect, it } from 'vitest';
import { Exam, startIn } from '../src/core/exam';
import { Hazards } from '../src/core/hazards';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { Traffic } from '../src/core/traffic';
import { frankfurt } from './helpers/city';
import { driveExam } from './helpers/robot';

/** The robot cannot drive around obstacles, but it knows cars, bicycles, buses and people. */
describe('a careful driver among cyclists, buses, trams and people on the road', () => {
  for (const [seed, name] of ['Bornheim', 'Gallus', 'Westend-Süd', 'Ostend'].entries())
    it(`gets no unfair faults in ${name}`, () => {
      const town = frankfurt(name);
      const hazards = new Hazards(town, seed, { density: 'normal', hazards: true });
      Object.assign(hazards.obstructions, { share: 0 });
      Object.assign(hazards.doors, { share: 0 });
      const exam = new Exam('training', seeded(seed), undefined, town, { hazards });
      const traffic = new Traffic(seeded(seed + 1), startIn(town), 1, 26, town, hazards);
      // A siren needs a driver who moves aside.
      Object.assign(traffic, { untilEmergency: Infinity });
      driveExam(exam, {}, traffic, new Pedestrians(seeded(seed + 2), town, 0.3, seed), undefined, 240, town);
      expect(exam.passed).toBeGreaterThan(3);
      expect(exam.faults.map((f) => `${f.id} ${f.place.link.road.name} ${Math.round(f.time)}`)).toEqual([]);
    });
});

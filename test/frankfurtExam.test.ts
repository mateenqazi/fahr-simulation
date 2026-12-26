import { describe, expect, it } from 'vitest';
import { Exam, startIn } from '../src/core/exam';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { Traffic } from '../src/core/traffic';
import { frankfurt } from './helpers/city';
import { driveExam, SHORT } from './helpers/robot';

describe('the exam in Frankfurt', () => {
  const districts = [
    'Westend-Süd', 'Innenstadt', 'Bornheim', 'Sachsenhausen-Nord', 'Höchst', 'Gallus', 'Kalbach-Riedberg',
    'Fechenheim', 'Schwanheim', 'Bonames', 'Rödelheim', 'Nordend-West', 'Flughafen', 'Sachsenhausen-Süd',
  ];
  for (const [seed, name] of districts.entries())
    it(`lets a careful driver pass in ${name}`, () => {
      const town = frankfurt(name);
      const exam = new Exam('exam', seeded(seed), undefined, town, SHORT);
      driveExam(exam, {}, new Traffic(seeded(seed + 100), startIn(town), 1, undefined, town), new Pedestrians(seeded(seed + 200), town), undefined, 1200, town);
      expect({ faults: exam.faults.map((f) => f.id), result: exam.result }).toEqual({ faults: [], result: 'passed' });
    });
});

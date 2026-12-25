import { describe, expect, it } from 'vitest';
import { Exam, startIn } from '../src/core/exam';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { FRANKFURT as town } from '../src/core/town/frankfurt';
import { Traffic } from '../src/core/traffic';
import { driveExam } from './helpers/robot';

describe('the exam in Frankfurt', () => {
  for (const first of [0, 4, 8])
    it(`lets a careful driver pass (${first})`, () => {
      for (let seed = first; seed < first + 4; seed++) {
        const exam = new Exam('exam', seeded(seed), undefined, town);
        driveExam(exam, {}, new Traffic(seeded(seed + 100), startIn(town), 1, undefined, town), new Pedestrians(seeded(seed + 200), town), undefined, 900, town);
        expect({ seed, faults: exam.faults.map((f) => f.id), finished: exam.finished }).toEqual({ seed, faults: [], finished: true });
      }
    }, 180000);
});

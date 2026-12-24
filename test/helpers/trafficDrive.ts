import { Exam, START } from '../../src/core/exam';
import { Pedestrians } from '../../src/core/pedestrians';
import { seeded } from '../../src/core/random';
import { Traffic } from '../../src/core/traffic';
import { driveExam, type Habits } from './robot';

/** One exam of the robot in a town with other cars and pedestrians. */
export const driveInTraffic = (seed: number, habits: Partial<Habits> = {}) => {
  const exam = driveExam(new Exam('exam', seeded(seed)), habits, new Traffic(seeded(seed + 100), START), new Pedestrians(seeded(seed + 200)));
  return { seed, faults: exam.faults.map((f) => f.id), finished: exam.finished, passed: exam.passed };
};

/** All faults that a robot with these habits gets on 25 routes. */
export const faultsWith = (habits: Partial<Habits>) => new Set([...Array(25).keys()].flatMap((seed) => driveInTraffic(seed, habits).faults));


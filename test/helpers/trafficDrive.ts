import { CLEAR_DAY, gripOf } from '../../src/core/conditions';
import { Exam, START } from '../../src/core/exam';
import { Pedestrians } from '../../src/core/pedestrians';
import { seeded } from '../../src/core/random';
import { Traffic } from '../../src/core/traffic';
import { driveExam, SHORT, type Habits } from './robot';

/** One exam of the robot in a town with other cars and pedestrians. */
export const driveInTraffic = (seed: number, habits: Partial<Habits> = {}, conditions = CLEAR_DAY, minutes = SHORT.minutes) => {
  const exam = driveExam(
    new Exam('exam', seeded(seed), conditions, undefined, { minutes }), habits, new Traffic(seeded(seed + 100), START, gripOf(conditions)),
    new Pedestrians(seeded(seed + 200)), conditions,
  );
  return { seed, faults: exam.faults.map((f) => f.id), finished: exam.finished, passed: exam.passed > 3 };
};

/** All faults that a robot with these habits gets on 25 routes. */
export const faultsWith = (habits: Partial<Habits>) => new Set([...Array(25).keys()].flatMap((seed) => driveInTraffic(seed, habits).faults));


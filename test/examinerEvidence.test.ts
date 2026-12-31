import { expect, it } from 'vitest';
import { Exam, START } from '../src/core/exam';
import { assess } from '../src/core/exam/assess';
import { progressOf, recordOf, reportPage } from '../src/core/progress';
import { seeded } from '../src/core/random';
import { PRACTICE_TOWN } from '../src/core/town';
import { linkTo } from './helpers/places';
import { TrafficCar } from '../src/core/traffic';
import { QUIET } from './helpers/robot';

const day = { daytime: 'day', weather: 'clear' } as const;
const session = { kind: 'exam', seed: 7, map: 'practice', minutes: 3 } as const;
const car = { ...START, x: 0, z: 0, heading: 0, speed: 5 };
const rider = { ...car, model: 'cyclist', z: 8, speed: 1 };

it('does not fail a shoulder check because a slower cyclist follows in line', () => {
  expect(assess('shoulder', false, { car, cars: [rider], people: [], conditions: day, limit: 50, before: 0 }).serious).toBe(false);
});

it('preserves uncertain looks through JSON, progress and print', () => {
  const exam = new Exam('exam');
  exam.time = 90;
  exam.unproven.mirror = 1;
  exam.encounters.counts.stop = 1;
  const saved = JSON.parse(JSON.stringify(recordOf(exam, session, day)));
  expect(progressOf([saved]).course[0].points.observation).toBe(0);
  expect(reportPage(saved)).toMatch(/Observation<\/td><td>Not assessed/);
});

it('tracks the same vehicle after array removal and replacement', () => {
  const { recorder } = new Exam('free');
  const create = (s: number) => new TrafficCar('hatchback', PRACTICE_TOWN.network, linkTo(1, 2, 0), s, 1, seeded(1));
  const a = create(1), b = create(6);
  recorder.update(.2, 1, car, QUIET, [a, b], []);
  const id = recorder.numberOf(b);
  recorder.update(.2, 1.2, car, QUIET, [b, a], []);
  expect(recorder.numberOf(b)).toBe(id);
  expect(recorder.numberOf(a)).not.toBe(id);
});

it('records the threshold, time and conditions at the speeding event without retaining live objects', () => {
  const exam = new Exam('free');
  const driver = { ...QUIET };
  for (let i = 0; i < 31; i++) exam.update(.1, { ...START, z: 250, speed: 57 / 3.6 }, driver);
  driver.signal = 1;
  const fault = exam.faults.find(f => f.id === 'speed')!;
  expect(fault.decision).toMatchObject({ rule: 'speed', limit: 50, driver: { signal: 0 },
    measurements: { thresholdKmh: 54, thresholdSeconds: 2.5 } });
  const saved = JSON.parse(JSON.stringify(recordOf(exam, session, day)));
  expect(saved.faults.find((f: { id: string }) => f.id === 'speed').decision).toEqual(fault.decision);
});

it('does not escalate for cyclists on the opposite flank or riding away across the road', () => {
  for (const person of [{ ...rider, x: -2, z: 1 }, { ...rider, x: 2, z: 1, heading: Math.PI / 2 }]) {
    expect(assess('shoulder', false, { car, cars: [person], side: 1, people: [], conditions: day, limit: 50, before: 0 }).serious).toBe(false);
  }
});

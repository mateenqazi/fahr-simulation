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

it('requires a tracked closing rear impact, never excuses reversing into the same vehicle', () => {
  for (const speed of [0, 3, -3]) {
    const exam = new Exam('exam');
    const other = new TrafficCar('hatchback', PRACTICE_TOWN.network, linkTo(1, 2, 0), 5, 1, seeded(1));
    Object.assign(other, { x: 0, z: 8, heading: 0, speed: 10 });
    exam.recorder.update(.1, 0, { ...car, speed, z: speed * .4 }, QUIET, [other], []);
    exam.time = .4;
    other.z = 4;
    exam.vehicleContact({ ...car, speed }, other);
    expect(exam.failed).toBe(speed < 0);
    if (speed >= 0) expect(recordOf(exam, session, day).reviewedContacts?.[0].cause).toBe(speed ? 'struckFromBehind' : 'stopped');
    else expect(exam.faults[0].decision?.contact?.cause).toBe('contact');
  }
});

it('separates late lateral entry from following too closely and rejects discontinuous history', async () => {
  const { reviewContact } = await import('../src/core/exam/contactReview');
  const player = { ...car, speed: 15 };
  const other = { ...car, speed: 5, z: -4 };
  const previous = (x: number) => ({ ...player, ...QUIET, time: 0, z: 6, people: new Map(),
    cars: new Map([[0, { ...other, x, z: -2, signal: 0, length: 4, width: 1.8 }]]) });
  expect(reviewContact(.4, player, other, 0, [previous(2.2)], 1).cause).toBe('lateCutIn');
  for (const x of [0, 50]) expect(reviewContact(.4, player, other, 0, [previous(x)], 1).cause).toBe('contact');
  expect(reviewContact(.4, player, other, 0, [], 1).cause).toBe('contact');
});

it('separates inconclusive exams from passes and failures, without hiding proven serious faults', async () => {
  const { driveExam, SHORT } = await import('./helpers/robot');
  const { isRecord } = await import('../src/core/progress');
  const exam = new Exam('exam', seeded(4), day, PRACTICE_TOWN, SHORT);
  exam.unproven.mirror = 1;
  driveExam(exam);
  expect(exam.result).toBe('insufficient');
  const d = recordOf(exam, session, day);
  expect(isRecord(d)).toBe(true);
  expect(isRecord({ ...d, uncertainLooks: -1 })).toBe(false);
  expect(progressOf([d]).tests).toBe(0);
  expect(reportPage(d)).toContain('Insufficient evidence');
  const failed = new Exam('exam');
  failed.unproven.shoulder = 1;
  failed.crash();
  expect(failed.result).toBe('failed');
});

it('demonstrates braking along a continuous recorded path only when there was room', async () => {
  const { brakingExample } = await import('../src/core/exam/braking');
  const frames = Array.from({ length: 61 }, (_, i) => ({ ...car, ...QUIET, time: i / 10, speed: 10, z: 60 - i, cars: new Map(), people: new Map() }));
  const example = brakingExample('stop', 6, 1, frames)!;
  expect(example.pose(example.start - .1)).toBeUndefined();
  expect(example.pose(example.start + 1)!.z).toBeCloseTo(60 - example.start * 10 - 10);
  expect(example.pose(example.stop)!.z).toBeGreaterThanOrEqual(2);
  expect(example.pose(example.stop + 2)).toEqual(example.pose(example.stop));
  expect(brakingExample('red', 6, 1, frames.slice(-8))).toBeUndefined();
  expect(brakingExample('mirror', 6, 1, frames)).toBeUndefined();
  frames[55].x = 50;
  expect(brakingExample('stop', 6, 1, frames)).toBeUndefined();
});

it('never rewards uncertain tracking in a practice streak or a longer-test recommendation', async () => {
  const { learningPlan } = await import('../src/core/learning/plan');
  const { recommend } = await import('../src/core/progress');
  const exam = new Exam('free');
  exam.time = 90;
  exam.unproven.mirror = 1;
  exam.encounters.counts.observation = 3;
  const records = [1, 2, 3].map(seed => recordOf(exam, { ...session, seed }, day));
  expect(learningPlan(records).find(x => x.topic === 'observation')?.streak).toBe(0);
  expect(recommend(records).some(r => r.kind === 'test')).toBe(false);
});

it('keeps older records readable, rejects corrupt decisions and escapes report data', async () => {
  const { isRecord } = await import('../src/core/progress');
  const exam = new Exam('exam');
  exam.crash();
  const saved = recordOf(exam, session, day);
  expect(isRecord(saved)).toBe(true);
  const fault = saved.faults[0];
  const decision = fault.decision!;
  decision.policy = '<script>alert(1)</script>';
  expect(reportPage(saved)).not.toContain('<script>');
  expect(isRecord({ ...saved, faults: [{ ...fault, decision: { ...decision, measurements: null } }] })).toBe(false);
  delete fault.decision;
  delete saved.uncertainLooks;
  delete saved.reviewedContacts;
  expect(isRecord(saved)).toBe(true);
});

it('shows the same bilingual decision measurements for every registered fault type', async () => {
  const { decisionLines, ruleSource } = await import('../src/core/exam/feedback');
  const { AREA_OF } = await import('../src/core/exam/competencies');
  const { decisionFor } = await import('../src/core/exam/decision');
  const exam = new Exam('exam');
  exam.crash();
  for (const id of Object.keys(AREA_OF) as (keyof typeof AREA_OF)[]) {
    const d = decisionFor({ ...exam.faults[0], id }, day, 0, { duration: 1.5 });
    expect(decisionLines(d, 'en').join(' ')).toContain('Duration 1.5 s');
    expect(decisionLines(d, 'de').join(' ')).toContain('Dauer 1,5 s');
    const source = ruleSource(id);
    if (source) expect(source.url).toMatch(/^https:\/\/www\.gesetze-im-internet\.de\/stvo_2013\/__\d+\.html$/);
  }
  expect(ruleSource('red')?.label).toBe('StVO § 37');
  expect(ruleSource('taskFailed')).toBeNull();
});

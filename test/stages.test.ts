import { describe, expect, it } from 'vitest';
import { Exam, startIn } from '../src/core/exam';
import { Stages } from '../src/core/exam/stages';
import { seeded } from '../src/core/random';
import { PRACTICE_TOWN, type Town } from '../src/core/town';
import { FAST } from '../src/core/routing';
import { frankfurt } from './helpers/city';
import { driveExam, DT, QUIET } from './helpers/robot';

describe('the parts of a test', () => {
  it('follow the time, and leave out what the place does not offer', () => {
    const stages = new Stages(600, true);
    expect([0, 200, 280, 460, 599, 700].map((t) => stages.due(t))).toEqual(['city', 'city', 'outside', 'task', 'task', 'finish']);
    const plain = new Stages(600, false);
    plain.close('outside');
    expect([280, 460, 601].map((t) => plain.due(t))).toEqual(['city', 'city', 'finish']);
  });

  it('gives a careful driver directions as long as the test lasts, also on a fast road', () => {
    const town: Town = frankfurt('Oberrad');
    const exam = driveExam(new Exam('exam', seeded(3), undefined, town, { minutes: 20 }), {}, undefined, undefined, undefined, 1800, town);
    expect(exam.result).toBe('passed');
    // The robot may brush the kerb once when it pulls in; its directions must never lead it into anything worse.
    expect(exam.faults.filter((f) => f.id !== 'kerb')).toEqual([]);
    expect(exam.weight).toBeLessThanOrEqual(1);
    expect(exam.time).toBeGreaterThan(1200);
    expect(exam.stages.log.map((s) => s.id)).toEqual(['city', 'outside', 'city', 'finish']);
    expect(exam.recorder.track.some((p) => town.network.locate(p).road.limit >= FAST)).toBe(true);
    // Every stage begins where the last one ends.
    exam.stages.log.forEach((s, k, all) => k && expect(s.from).toBe(all[k - 1].to));
  });

  it('gives two attempts for an exercise and fails whoever drives on', () => {
    const exam = new Exam('exam', seeded(2), undefined, PRACTICE_TOWN, { minutes: 3, withTask: true });
    driveExam(exam);
    expect(exam.taskResults.map((t) => [t.passed, t.attempt])).toEqual([[false, 1], [false, 2]]);
    expect({ result: exam.result, last: exam.faults.at(-1)?.id }).toEqual({ result: 'failed', last: 'taskFailed' });
    expect(exam.stages.log.map((s) => s.id)).toContain('task');
  });

  it('counts a badly prepared car once, when it moves off', async () => {
    const { Preparation } = await import('../src/core/vehicle/preparation');
    const exam = new Exam('exam', seeded(1), undefined, PRACTICE_TOWN, { preparation: new Preparation(seeded(1)) });
    const car = startIn(PRACTICE_TOWN);
    for (let t = 0; t < 1; t += DT) exam.update(DT, car, QUIET);
    expect(exam.faults).toHaveLength(0);
    for (let t = 0; t < 1; t += DT) exam.update(DT, { ...car, speed: 3 }, QUIET);
    expect(exam.faults.map((f) => f.id)).toEqual(['seat', 'mirrorsSet', 'belt', 'vehicleCheck']);
    expect(exam.finished).toBe(false);
  });
});

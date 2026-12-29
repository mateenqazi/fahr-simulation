import { describe, expect, it } from 'vitest';
import { Exam, START, type Mode } from '../src/core/exam';
import { seeded } from '../src/core/random';
import { driveExam, DT, QUIET, SHORT, type Habits } from './helpers/robot';

const ids = (exam: Exam) => exam.faults.map((f) => f.id);
const make = (seed: number, mode: Mode = 'exam') => new Exam(mode, seeded(seed), undefined, undefined, SHORT);

describe('exam', () => {
  it('passes a careful driver on many routes', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const exam = driveExam(make(seed));
      expect(exam.result, String(seed)).toBe('passed');
      expect({ seed, faults: ids(exam), finished: exam.finished, passed: exam.passed > 3 }).toEqual({ seed, faults: [], finished: true, passed: true });
    }
  });
  it('sees a missing signal and a missing shoulder check', () => {
    expect(ids(driveExam(make(3), { signal: false }))).toContain('signal');
    expect(ids(driveExam(make(3), { look: false }))).toContain('shoulder');
  });
  const seen = (habits: Partial<Habits>) => new Set([1, 2, 3, 4, 5, 6, 7, 8].flatMap((s) => ids(driveExam(make(s), habits))));
  it('fails a driver who ignores stop signs or red lights', () => {
    expect(seen({ stop: false })).toEqual(new Set(['stop']));
    expect(seen({ lights: false })).toEqual(new Set(['red']));
  });
  it('sees speeding', () => {
    const at = (kmh: number) => {
      const exam = make(1);
      for (let t = 0; t < 4; t += DT) exam.update(DT, { ...START, z: 250, speed: kmh / 3.6 }, QUIET);
      return ids(exam);
    };
    expect(at(52)).toEqual([]);
    expect(at(60)).toEqual(['speed']);
    expect(at(75)).toEqual(['speedHigh']);
  });
  it('sees the wrong side, the kerb and leaving the road', () => {
    const put = (x: number, speed: number, seconds: number) => {
      const exam = make(1);
      const car = { ...START, x, speed };
      for (let t = 0; t < seconds; t += DT) exam.update(DT, car, QUIET);
      return ids(exam);
    };
    expect(put(98, 5, 3)).toEqual(['wrongSide']);
    expect(put(103.5, 5, 1)).toEqual(['kerb']);
    expect(put(105, 5, 1)).toEqual(['offRoad']);
  });
  it('allows one ungraded continuation after failure and never converts it to a pass', () => {
    const exam = make(1);
    expect(exam.continuePractice()).toBe(false);
    const plan = exam.plan;
    exam.crash();
    expect(exam.result).toBe('failed');
    expect(exam.continuePractice()).toBe(true);
    expect(exam.plan).toBe(plan);
    exam.update(DT, START, QUIET);
    expect(exam.finished).toBe(false);
    exam.endDrive();
    expect(exam.result).not.toBe('passed');
    expect(exam.continuePractice()).toBe(false);
  });
  it('does not end a free drive after a serious fault', () => {
    const exam = make(1, 'free');
    exam.crash();
    expect(exam.finished).toBe(false);
    expect(exam.failed).toBe(true);
  });
});

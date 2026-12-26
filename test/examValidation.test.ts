import { describe, expect, it } from 'vitest';
import { verdict } from '../src/app/report';
import { Exam, MAX_MINOR, START, adviceFor, isSpeeding } from '../src/core/exam';
import { atRightKerb, PullOverCheck } from '../src/core/exam/checks/pullOver';
import { PRACTICE_TOWN } from '../src/core/town';
import { QUIET } from './helpers/robot';

describe('exam results', () => {
  it('never awards a pass for ending a drive manually', () => {
    const exam = new Exam('exam');
    expect(verdict(exam).look).not.toBe('good');
    exam.endDrive();
    expect(exam.result).toBe('cancelled');
    expect(verdict(exam).look).not.toBe('good');
    exam.crash();
    expect(exam.faults).toHaveLength(0);
    const free = new Exam('free');
    free.endDrive();
    expect(verdict(free).title).toBe('Drive finished');
  });

  it('fails when the minor faults weigh more than five, and the same fault counts more from the third time on', () => {
    const exam = new Exam('exam');
    const kerb = { ...START, x: 103.5 };
    for (let i = 0; i < 4; i++) exam.update(6.1, kerb, QUIET);
    expect(exam.weight).toBe(MAX_MINOR);
    expect(exam.result).toBe('active');
    exam.update(6.1, kerb, QUIET);
    expect(exam.result).toBe('failed');
    exam.endDrive();
    expect(verdict(exam).look).toBe('bad');
  });

  it('requires a separate continuous second of serious speeding', () => {
    const exam = new Exam('exam');
    const at = (kmh: number) => ({ ...START, z: 250, speed: kmh / 3.6 });
    expect(isSpeeding(at(54).speed, 50)).toBe(false);
    expect(isSpeeding(at(54.4).speed, 50)).toBe(true);
    expect(adviceFor(exam, at(54.4), QUIET)).toBe('tooFast');
    exam.update(1.5, at(54.4), QUIET);
    exam.update(0.2, at(71), QUIET);
    expect(exam.faults).toHaveLength(0);
    exam.update(0.1, at(54), QUIET);
    exam.update(0.9, at(71), QUIET);
    expect(exam.result).toBe('active');
    exam.update(0.2, at(71), QUIET);
    expect(exam.result).toBe('failed');
    expect(exam.faults.map((f) => f.id)).toEqual(['speedHigh']);
  });
});

describe('finishing at the kerb', () => {
  const car = { ...START, x: 102.75, z: 250 };
  it('rejects the lane centre, a crooked stop, a zebra, a junction and the pavement', () => {
    expect(atRightKerb(car, PRACTICE_TOWN)).toBe(true);
    for (const change of [{ x: 102 }, { heading: 0.4 }, { z: 150 }, { z: 211 }, { x: 103.4 }]) {
      expect(atRightKerb({ ...car, ...change }, PRACTICE_TOWN)).toBe(false);
    }
  });

  it('rejects stale preparations and observations made after stopping', () => {
    const faults: string[] = [];
    const stop = new PullOverCheck((id) => faults.push(id), PRACTICE_TOWN);
    const prepared = { ...QUIET, mirror: true, signal: 1 as const };
    stop.update(0.1, { ...car, speed: 4 }, prepared, false);
    stop.update(11, { ...car, speed: 4 }, QUIET, false);
    expect(stop.update(1.5, car, prepared, false)).toBe(true);
    expect(faults).toEqual(['pullOverMirror', 'pullOver']);
  });

  it('requires 1.5 continuous seconds at the edge, excluding traffic waits', () => {
    const stop = new PullOverCheck(() => {}, PRACTICE_TOWN);
    expect(stop.update(2, { ...car, x: 102 }, QUIET, false)).toBe(false);
    expect(stop.update(1, car, QUIET, false)).toBe(false);
    expect(stop.update(2, car, QUIET, true)).toBe(false);
    expect(stop.update(1, car, QUIET, false)).toBe(false);
    expect(stop.update(0.5, car, QUIET, false)).toBe(true);
  });
});

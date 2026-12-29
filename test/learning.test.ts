import { expect, it } from 'vitest';
import { learningPlan } from '../src/core/learning/plan';
import type { DriveRecord } from '../src/core/progress/record';

const drive = (day: number, failed = false) => ({
  date: '2026-01-0' + day, encounters: { light: 4 }, tasks: [],
  faults: failed ? [{ id: 'red', serious: true }] : [],
}) as unknown as DriveRecord;

it('prioritises mistakes, then spaces out a skill after three separate clean sessions', () => {
  const history = [drive(1, true)];
  expect(learningPlan(history)[0].topic).toBe('light');
  history.push(drive(2), drive(3), drive(4));
  const result = learningPlan(history);
  expect(result.find(s => s.topic === 'light')).toMatchObject({ streak: 3, status: 'Consistent', count: 16 });
  expect(result[0].status).toBe('Not assessed');
  expect(learningPlan([...history, drive(5, true)])[0].status).toBe('Review');
});

it('does not award success for topics absent from a drive', () => {
  expect(learningPlan([drive(1)]).find(s => s.topic === 'bay')?.sessions).toBe(0);
});

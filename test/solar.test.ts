import { expect, test } from 'vitest';
import { solar } from '../src/core/solar';

test('Frankfurt solar noon, daylight seasons and east/south axes', () => {
  const at = (date: string) => solar(Date.parse('2026-' + date + ':00Z'));
  expect(at('06-21T11:26').elevation).toBeCloseTo(63.3, 0);
  expect(at('12-21T11:26').elevation).toBeCloseTo(16.45, 0);
  expect(at('03-21T06:00').from[0]).toBeGreaterThan(0.9);
  expect(at('03-21T17:00').from[0]).toBeLessThan(-0.9);
  expect(at('12-21T11:26').from[2]).toBeGreaterThan(0.9);
  expect(at('06-21T23:00').daytime).toBe('night');
});

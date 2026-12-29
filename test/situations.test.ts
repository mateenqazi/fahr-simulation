import { describe, expect, it } from 'vitest';
import { gripOf, type Conditions } from '../src/core/conditions';
import { planFor, stopWay } from '../src/core/exam/situations';
import { seeded } from '../src/core/random';

const RAIN: Conditions = { daytime: 'day', weather: 'rain' };

describe('the plan of a test', () => {
  it('has one situation for about four minutes, at most six, in another order each time', () => {
    expect([3, 10, 20, 30, 45].map((m) => planFor(m, seeded(1)).length)).toEqual([0, 2, 5, 6, 6]);
    for (let seed = 0; seed < 30; seed++) {
      const list = planFor(30, seeded(seed));
      expect(new Set(list.slice(0, 5).map((s) => s.id)).size).toBe(5);
      for (const [n, s] of list.entries()) {
        expect(s.due).toBeGreaterThan(120);
        expect(s.due).toBeLessThan(28 * 60);
        if (n) expect(s.due - list[n - 1].due).toBeGreaterThan(90);
      }
    }
    expect(planFor(30, seeded(5))).toEqual(planFor(30, seeded(5)));
    expect(new Set([1, 2, 3, 4, 5, 6].map((s) => planFor(30, seeded(s)).map((x) => x.id).join())).size).toBeGreaterThan(3);
  });
  it('leaves enough room to stop, more on a wet road', () => {
    expect(stopWay(50 / 3.6)).toBeGreaterThan(55);
    expect(stopWay(50 / 3.6, gripOf(RAIN))).toBeGreaterThan(stopWay(50 / 3.6) + 10);
  });
});

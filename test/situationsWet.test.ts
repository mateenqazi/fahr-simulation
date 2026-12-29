import { beforeAll, describe, expect, it } from 'vitest';
import { CLEAR_DAY, type Conditions } from '../src/core/conditions';
import type { Town } from '../src/core/town';
import { frankfurt } from './helpers/city';
import { longTest } from './helpers/longTest';

const CONDITIONS: Conditions = { daytime: 'day', weather: 'rain' };
/** A careful driver gets none of these because of a situation that was arranged. */
const SERIOUS = ['giveWay', 'crashCar', 'crashPerson', 'crashCyclist', 'zebra', 'cyclistGap', 'oncoming', 'pedestrianClose'];

describe('situations of a test in Frankfurt, on a wet road', () => {
  let town: Town;
  beforeAll(async () => {
    town = frankfurt('Bornheim');
    await town.loadAround(town.start, 2600);
  }, 60_000);

  it('come one after the other, out of sight, and a careful driver has no trouble with them', () => {
    const { list, sent, going, faults } = longTest(town, 8, CONDITIONS, 20);
    expect(going).toBeLessThanOrEqual(1);
    for (const s of sent) {
      expect(s.hidden).toBe(true);
      expect(s.far).toBeGreaterThan(39);
    }
    expect(faults.filter((id) => SERIOUS.includes(id))).toEqual([]);
    // Not every place offers everything, but most of the plan has to happen. Nothing is claimed that did not.
    const met = list.filter((s) => s.state === 'met').sort((a, b) => a.time! - b.time!);
    expect(met.length).toBeGreaterThanOrEqual(3);
    for (let n = 1; n < met.length; n++) expect(met[n].time! - met[n - 1].time!).toBeGreaterThan(20);
    for (const s of list) {
      expect(['met', 'cancelled']).toContain(s.state);
      expect(s.state === 'met').toBe(s.time !== undefined);
    }
  }, 120_000);

  it('are the same for the same seed', () => {
    const [a, b] = [1, 1].map((seed) => longTest(town, seed, CLEAR_DAY, 6).list);
    expect(a).toEqual(b);
  }, 120_000);
});

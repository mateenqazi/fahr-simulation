import { beforeAll, describe, expect, it } from 'vitest';
import { Hazards, isNarrowable } from '../src/core/hazards';
import { seeded } from '../src/core/random';
import type { Town } from '../src/core/town';
import { frankfurt } from './helpers/city';

describe('an obstacle that a test puts on a road', () => {
  let town: Town;
  beforeAll(async () => {
    town = frankfurt('Bornheim');
    await town.loadAround(town.start, 800);
  }, 60_000);

  it('is seen by the traffic, is drawn at once, and never stands on a parked car or twice on a road', () => {
    const { obstructions } = new Hazards(town, 5, { density: 'light', hazards: true });
    let put = 0;
    for (const road of town.network.roadsNear(town.start, 800)) {
      const [link] = road.links;
      const had = obstructions.on(road).length;
      const before = obstructions.added;
      const o = obstructions.plan(link, link.path.length / 2, seeded(road.id));
      if (!o) {
        expect(obstructions.added).toBe(before);
        continue;
      }
      put++;
      expect(had).toBe(0);
      expect(isNarrowable(town, road)).toBe(true);
      expect(obstructions.of(link)).toEqual([o]);
      expect(obstructions.added).toBe(before + 1);
      expect(obstructions.plan(link, link.path.length / 2, seeded(1))).toBeNull();
      for (const p of town.parkedOn(road)) {
        const { along, right } = link.path.project(p);
        if (right > 0 && right < road.half) expect(along < o.from - 1 || along > o.to + 1).toBe(true);
      }
    }
    expect(put).toBeGreaterThan(3);
  });
});

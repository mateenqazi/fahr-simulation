import { describe, expect, it } from 'vitest';
import { placeStart, PRACTICE_PLACES } from '../src/core/practicePlaces';
import { seeded } from '../src/core/random';
import { generateRoute, isFast } from '../src/core/routing';
import { nameOn, spotAt } from '../src/core/town';
import { frankfurt } from './helpers/city';

const town = frankfurt();

describe('places for practice', () => {
  it.each(PRACTICE_PLACES.map((p) => [p.id, p] as const))('%s begins in its own street, on the right side, not on a fast road', (_id, place) => {
    const start = placeStart(town, place)!;
    expect(start).not.toBeNull();
    const { link, along, right } = town.network.linkOf(start, start.heading);
    expect(nameOn(link, along)).toBe(place.street);
    expect(link.closed).toBeFalsy();
    expect(isFast(link)).toBe(false);
    expect(right).toBeGreaterThan(0);
    expect(link.path.length - link.to.reach - along).toBeGreaterThan(20);
    expect(Math.hypot(start.x - place.near.x, start.z - place.near.z)).toBeLessThan(700);
  });

  it.each(PRACTICE_PLACES.map((p) => [p.id, p] as const))('%s offers what it promises', (_id, place) => {
    const start = spotAt(town, placeStart(town, place)!, placeStart(town, place)!.heading)!;
    for (let seed = 1; seed <= 3; seed++) expect(generateRoute(town, start.link, place.wanted, seeded(seed), 1500).missing).toEqual([]);
  });

  it('claims nothing official', () => {
    for (const { about } of PRACTICE_PLACES) expect(about).not.toMatch(/official|T[ÜU]V|DEKRA|guarantee/i);
  });
});

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createCity, exitsOf, type CityFiles, type Link, type Point, type Town } from '../src/core/town';

const read = (name: string) => JSON.parse(readFileSync(`public/maps/frankfurt/${name}.json`, 'utf8'));
let town: Town;
beforeAll(() => (town = createCity({ streets: read('streets'), land: read('land'), square: async (key: string) => read(key) } as CityFiles, 'Gallus')));

/** The way counts whole sections of a road; the last one may be so long. */
const SECTION = 650;

/** Metres that a car has to drive from one place of a street to another one, as the signs allow it */
function drive(street: string, from: Point, to: Point) {
  const at = (p: Point) => {
    const far = (l: Link) => l.path.project(p).far + Math.max(0, -l.path.project(p).along, l.path.project(p).along - l.path.length);
    const links = town.network.links.filter((l) => l.road.name === street && !l.closed);
    const best = Math.min(...links.map(far));
    return links.filter((l) => far(l) < best + 1);
  };
  const goals = new Set(at(to));
  const way = new Map<Link, number>(at(from).map((l) => [l, 0]));
  const open = new Set(way.keys());
  while (open.size) {
    const link = [...open].reduce((a, b) => (way.get(a)! <= way.get(b)! ? a : b));
    open.delete(link);
    if (goals.has(link)) return way.get(link)!;
    for (const next of exitsOf(link)) {
      const metres = way.get(link)! + next.path.length;
      if (metres < (way.get(next) ?? 12000)) {
        way.set(next, metres);
        open.add(next);
      }
    }
  }
  return Infinity;
}

describe('main streets of Frankfurt', () => {
  // Places from the real map, where the street once was cut in two
  const TRIPS: [string, Point, Point][] = [
    ['Mainzer Landstraße', { x: -4800, z: 2045 }, { x: -5900, z: 2050 }],
    ['Miquelallee', { x: 0, z: -1440 }, { x: -453, z: -1060 }],
    ['Kennedyallee', { x: -516, z: 4199 }, { x: -300, z: 3560 }],
    ['Mörfelder Landstraße', { x: 1047, z: 2802 }, { x: 491, z: 3274 }],
  ];
  it.each(TRIPS)('leads through %s in both directions without a long detour', (street, a, b) => {
    const direct = Math.hypot(a.x - b.x, a.z - b.z);
    for (const [from, to] of [[a, b], [b, a]]) expect(drive(street, from, to)).toBeLessThan(direct * 1.6 + SECTION);
  });
  it('leads along the whole Mainzer Landstraße, from the towers to Nied', () => {
    const [east, west] = [{ x: 60, z: 860 }, { x: -7000, z: 2120 }];
    for (const [from, to] of [[east, west], [west, east]]) expect(drive('Mainzer Landstraße', from, to)).toBeLessThan(9500);
  });
});

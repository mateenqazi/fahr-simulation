import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { prepareSession } from '../src/core/session';
import { EXAM_AREA, REBSTOCK_SITE, placeStart, PRACTICE_PLACES } from '../src/core/practicePlaces';
import { seeded } from '../src/core/random';
import { generateRoute, isFast, mapOf } from '../src/core/routing';
import { AddressBook, nameOn, spotAt, PRACTICE_TOWN } from '../src/core/town';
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

describe('practice near the Frankfurt-Rebstock site', () => {
  it('uses the mapped house and three distinct nearby roads', () => {
    const book = new AddressBook(JSON.parse(readFileSync('public/maps/frankfurt/addresses.json', 'utf8')));
    expect(book.find('Am Römerhof 15')).toMatchObject({ isExact: true, address: { ...REBSTOCK_SITE, isEstimated: false } });
    expect(new Set(EXAM_AREA.map(p => p.street)).size).toBe(3);
    for (const place of EXAM_AREA) {
      const start = placeStart(town, place)!;
      expect(Math.hypot(start.x - REBSTOCK_SITE.x, start.z - REBSTOCK_SITE.z)).toBeLessThan(place.byAddress ? 130 : 600);
      for (const kind of ['free', 'exam'] as const) {
        const session = JSON.parse(JSON.stringify({ kind, start, seed: 1, map: mapOf(town) }));
        const actual = prepareSession(town, session).start!;
        expect(Math.hypot(actual.x - start.x, actual.z - start.z)).toBeLessThan(.1);
      }
    }
  });

  it('never silently substitutes a distant street, another map or an unknown address', () => {
    for (const place of EXAM_AREA) {
      expect(placeStart(PRACTICE_TOWN, place)).toBeNull();
      expect(placeStart(town, { ...place, near: { x: 0, z: 0 } })).toBeNull();
      expect(placeStart(town, { ...place, street: 'Unmapped street' })).toBeNull();
    }
  });
});

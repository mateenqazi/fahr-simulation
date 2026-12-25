import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { CLEAR_DAY } from '../src/core/conditions';
import { Exam } from '../src/core/exam';
import { createCity, findStreet, isInside, lanePoint, PRACTICE_TOWN, streetNames, type CityFiles, type Town } from '../src/core/town';
import { shortName } from '../src/render/town/names';

const read = (name: string) => JSON.parse(readFileSync(`public/maps/frankfurt/${name}.json`, 'utf8'));
const files = { streets: read('streets'), land: read('land'), places: read('places'), square: async (key: string) => read(key) } as CityFiles;
let town: Town;
beforeAll(() => (town = createCity(files, 'Innenstadt', 'Hochstraße')));

describe('streets that a driver knows', () => {
  it('begins in the chosen street, near the chosen district', () => {
    expect(town.start.link.road.name).toBe('Hochstraße');
    expect(town.name).toBe('Frankfurt Hochstraße');
    const usual = createCity(files, 'Innenstadt');
    expect(Math.hypot(town.start.x - usual.start.x, town.start.z - usual.start.z)).toBeLessThan(1500);
  });
  it('finds a street however somebody writes it', () => {
    for (const written of ['Mainzer Landstraße', 'mainzer landstrasse', ' Mainzer Landstr. ']) expect(findStreet(town.network, written)).toBe('Mainzer Landstraße');
    expect(findStreet(town.network, 'Champs-Élysées')).toBeNull();
    expect(findStreet(PRACTICE_TOWN.network, '')).toBeNull();
  });
  it('can really begin in every street of the list, on the road and with room ahead', () => {
    const names = streetNames(town.network);
    expect(names.length).toBeGreaterThan(2200);
    for (let k = 0; k < names.length; k += 180) {
      const one = createCity(files, 'Altstadt', names[k]);
      const { start, network } = one;
      if (start.link.road.name !== names[k]) throw new Error(`No start in ${names[k]}`);
      expect(network.onRoad(start)).toBe(true);
      expect(start.link.closed).toBeFalsy();
      expect(() => new Exam('exam', Math.random, CLEAR_DAY, one)).not.toThrow();
      expect(Math.hypot(start.x - lanePoint(start.link, 0).x, start.z - lanePoint(start.link, 0).z)).toBeLessThan(start.link.path.length);
    }
  });
});

describe('names of real places', () => {
  it('knows famous places where they are', () => {
    const near = (name: string, street: string) => {
      const place = files.places!.find((p) => p[1] === name)!;
      const at = { x: place[2], z: place[3] };
      return Math.min(...town.network.roads.filter((r) => r.name === street).map((r) => r.path.project(at).far));
    };
    expect(near('Alte Oper', 'Hochstraße')).toBeLessThan(150);
    expect(near('Messeturm', 'Friedrich-Ebert-Anlage')).toBeLessThan(200);
    expect(near('Senckenberg Naturmuseum', 'Senckenberganlage')).toBeLessThan(120);
  });
  it('shows historic buildings without the glass of an office', async () => {
    const [, , x, z] = files.places!.find((p) => p[1] === 'Börse')!;
    await town.loadAround({ x, z }, 100);
    const block = [...town.loaded.values()].flatMap((s) => s.blocks).find((b) => isInside({ x, z }, b.outline))!;
    expect(block.kind).toBe('old');
  });
  it('uses no names of hotels, companies or bare numbers', () => {
    for (const [, name] of files.places!) expect(name).not.toMatch(/hotel|gmbh|praxis|^haus \d|^\d+$/i);
  });
  it('writes street names as short as on real signs', () => {
    expect(shortName('Mainzer Landstraße')).toBe('Mainzer Landstr.');
    expect(shortName('Eschersheimer Straße')).toBe('Eschersheimer Str.');
    expect(shortName('Straßenbahnring')).toBe('Straßenbahnring');
  });
});

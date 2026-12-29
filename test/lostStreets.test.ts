import { describe, expect, it } from 'vitest';
import { frankfurt } from './helpers/city';

const { network } = frankfurt();
/** Streets that importCity.mjs puts back after the simplification (tools/lostStreets.mjs): name, a place on them, and whether cars may use them */
const BACK: [name: string, isOpen: boolean][] = [
  ['Wilhelmshöher Straße', true], ['Stockholmer Straße', false], ['Schopenhauerstraße', true],
  ['Niddastraße', false], ['Breitlacherstraße', true], ['Bechtenwaldstraße', true],
];

describe('streets that the simplification had lost', () => {
  const added = network.roads.slice(8604);

  it('are back at the end of the list, so that all other roads keep their numbers', () => {
    for (const [name, isOpen] of BACK) {
      const road = added.find((r) => r.name === name);
      expect(road, name).toBeDefined();
      expect(road!.links.some((l) => !l.closed), name).toBe(isOpen);
    }
    // The others are second pieces of roads that got a new junction.
    for (const road of added) expect(BACK.some(([name]) => name === road.name) || network.roads.slice(0, 8604).some((r) => r.name === road.name), road.name).toBe(true);
  });

  it('have room between their junctions', () => {
    for (const { path, links: [link], name } of added) expect(path.length - link.from.reach - link.to.reach, name).toBeGreaterThan(11);
  });

  it('open the streets around the Heideplatz again', () => {
    const roads = network.roads.filter((r) => ['Heideplatz', 'Schleiermacherstraße'].includes(r.name));
    expect(roads.length).toBeGreaterThan(3);
    for (const road of roads) expect(road.links.some((l) => !l.closed), road.name).toBe(true);
  });
});

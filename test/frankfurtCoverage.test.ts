import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createCity, lanePoint, type CityFiles } from '../src/core/town';
import { streetSites } from '../src/render/town/amenities';
import { platformSite } from '../src/render/town/platforms';

const read = (key: string) => JSON.parse(readFileSync('public/maps/frankfurt/' + key + '.json', 'utf8'));
const streets: CityFiles['streets'] = read('streets');
const city = createCity({ streets, land: read('land'), places: read('places'), details: read('details'),
  square: async key => read(key) }, 'Altstadt');

it('streams mapped streets and usable furniture around every selectable district start', async () => {
  expect(streets.districts.map(d => d.name)).toEqual(read('districts'));
  expect(streets.districts).toHaveLength(46);
  for (const d of streets.districts) {
    const link = city.network.links.find(l => l.from.id === d.from && l.to.id === d.to)!;
    const start = lanePoint(link, d.along);
    await city.loadAround(start, 720);
    expect(city.hasMissing, d.name).toBe(false);
    const sites = [...city.loaded.values()].flatMap(square => streetSites(city, square))
      .filter(s => Math.hypot(s.x-start.x, s.z-start.z) <= 600);
    expect(sites.length, d.name).toBeGreaterThan(0);
    expect(sites.every(s => Number.isFinite(s.yaw) && !city.hitsBuilding(s) && !city.network.onRoad(s)), d.name).toBe(true);
    expect(sites.some(s => s.kind !== 'bus' && s.kind !== 'entrance'), d.name).toBe(true);
  }
});

it('checks every mapped tram platform against its surrounding city blocks', async () => {
  let placed = 0, sheltered = 0;
  const platforms = [...city.details!.platforms.near(city.middle, city.size)];
  expect(platforms.length).toBe(read('details').platforms.length);
  for (const p of platforms.sort((a,b) => a.x-b.x)) {
    await city.loadAround(p, 410);
    const site = platformSite(city, p);
    if (!site) continue;
    expect(city.network.onRoad(site) || city.hitsBuilding(site), p.name).toBe(false);
    placed++;
    if (site.shelter) sheltered++;
  }
  expect(placed).toBeGreaterThanOrEqual(263);
  expect(sheltered).toBeGreaterThanOrEqual(202);
});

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

it('visits every city tile, including mapped fixtures outside building tiles', async () => {
  const size = streets.square;
  const keys = new Set(streets.squares);
  for (const [,x,z] of read('details').amenities)
    keys.add(city.squareAt({x:x/10,z:z/10}).join('_'));
  let blocks = 0;
  const totals: Record<string, number> = {};
  // Walk adjacent cells in strips to reuse the neighbouring buildings for collision checks.
  const cells = [...keys].map(key => key.split('_').map(Number)).sort(([x,z],[a,b]) => x-a || z-b);
  for (const [i,j] of cells) {
    await city.loadAround({ x:(i+.5)*size, z:(j+.5)*size }, size);
    if (city.hasMissing) throw Error('Missing Frankfurt tile near '+i+'_'+j);
    const square = city.loaded.get(i+'_'+j)!;
    blocks += square.blocks.length;
    for (const site of streetSites(city, square)) {
      if (!Number.isFinite(site.x + site.z + site.yaw) || city.network.onRoad(site) || city.hitsBuilding(site))
        throw Error('Unsafe '+site.kind+' at '+site.x+', '+site.z);
      totals[site.kind] = (totals[site.kind] ?? 0) + 1;
    }
  }
  console.info({ tiles: keys.size, blocks, totals });
  expect(blocks).toBeGreaterThan(120000);
  for (const kind of ['bus','entrance','lamp','post','bench','bin','rack'])
    expect(totals[kind], kind).toBeGreaterThan(0);
});

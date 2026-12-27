import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createCity, type CityFiles, type Town } from '../src/core/town';
import { sidesOf } from '../src/render/town/blocks/plan';
import { shopfrontsOf, shopsByBlock, type Shopfront } from '../src/render/town/blocks/shopPlan';

const read = (name: string) => JSON.parse(readFileSync(`public/maps/frankfurt/${name}.json`, 'utf8'));
const files: CityFiles = { streets: read('streets'), land: read('land'), life: read('life'), square: async (key) => read(key) };

/** All shopfronts of the squares around a start */
async function frontsAround(district: string): Promise<{ town: Town; fronts: Shopfront[]; mapped: number }> {
  const town = createCity(files, district);
  await town.loadAround(town.start, 500);
  const fronts: Shopfront[] = [];
  let mapped = 0;
  for (const square of town.loaded.values()) {
    const found = shopsByBlock(town, square.blocks, square);
    for (const [block, shops] of found.inside) {
      mapped += shops.length;
      fronts.push(...shopfrontsOf(shops, sidesOf(block, town), town));
    }
  }
  return { town, fronts, mapped };
}

describe('real shops', () => {
  for (const district of ['Innenstadt', 'Bornheim', 'Höchst'])
    it(`stand on the walls of ${district}, next to each other and near their real place`, async () => {
      const { fronts, mapped } = await frontsAround(district);
      const far = fronts.map((f) => Math.hypot(f.side.from.x + f.side.along.x * f.s - f.shop.x, f.side.from.z + f.side.along.z * f.s - f.shop.z)).sort((a, b) => a - b);
      expect(far[far.length >> 1]).toBeLessThan(5);
      expect(fronts.length).toBeGreaterThan(mapped * 0.9);
      for (const { side, s, width } of fronts) {
        expect(width).toBeGreaterThan(2.5);
        expect(s - width / 2).toBeGreaterThan(0);
        expect(s + width / 2).toBeLessThan(side.width);
      }
      const bySide = new Map<Shopfront['side'], Shopfront[]>();
      for (const f of fronts) bySide.set(f.side, [...(bySide.get(f.side) ?? []), f]);
      for (const list of bySide.values()) {
        list.sort((a, b) => a.s - b.s);
        for (let k = 1; k < list.length; k++) expect(list[k].s - list[k].width / 2).toBeGreaterThan(list[k - 1].s + list[k - 1].width / 2);
      }
    });

  it('are the ones that people know', () => {
    const { life } = createCity(files, 'Innenstadt');
    const names = (x: number, z: number, radius: number) => [...life!.shops.near({ x, z }, radius)].map((s) => s.name);
    expect(names(1300, 400, 250).length).toBeGreaterThan(60);
    expect(read('life').shops.length).toBeGreaterThan(7000);
    expect([...life!.stops.near({ x: 120, z: 1200 }, 300)].some((s) => s.name.includes('Hauptbahnhof'))).toBe(true);
  });
});

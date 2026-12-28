import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { createCity, describeHouses, type Block, type CityFiles, type Era } from '../src/core/town';
import { plainFrame, glassBalcony } from '../src/render/town/houses/parts';
import { ERAS } from '../src/render/town/blocks/eras';
import { drawRoof, roofPlan } from '../src/render/town/blocks/roofs';
import { Surfaces } from '../src/render/town/blocks/surfaces';

const read = (name: string) => JSON.parse(readFileSync(`public/maps/frankfurt/${name}.json`, 'utf8'));
const files: CityFiles = { streets: read('streets'), land: read('land'), houses: read('houses'), square: async (key) => read(key) };

/** How many houses of each time stand around the start of a district */
async function erasIn(district: string) {
  const town = createCity(files, district);
  await town.loadAround(town.start, 350);
  const blocks = [...town.loaded.values()].flatMap((s) => s.blocks);
  const count: Record<Era | 'none', number> = { founders: 0, village: 0, postwar: 0, modern: 0, none: 0 };
  for (const { era } of blocks) count[era ?? 'none']++;
  /** The part of the tall houses that is from the founders' years; low buildings in the yards do not count. */
  const tall = blocks.filter((b) => b.era && b.height >= 10.5);
  return { count, founders: tall.filter((b) => b.era === 'founders').length / Math.max(1, tall.length) };
}

describe('houses of each part of Frankfurt', () => {
  it('are from the founders’ years in the Nordend, new on the Riedberg, low in an old village and plain elsewhere', async () => {
    const [nordend, riedberg, seckbach, sossenheim] = [await erasIn('Nordend-Ost'), await erasIn('Kalbach-Riedberg'), await erasIn('Seckbach'), await erasIn('Sossenheim')];
    expect(nordend.founders).toBeGreaterThan(0.6);
    expect(sossenheim.founders).toBe(0);
    expect(nordend.count.modern).toBe(0);
    // Around the start also stand old Kalbach and houses whose mapped roofs are not flat: those are older.
    expect(riedberg.count.modern).toBeGreaterThan(riedberg.count.postwar);
    expect(seckbach.count.village).toBeGreaterThan(seckbach.count.founders + seckbach.count.modern);
    expect(sossenheim.count.postwar).toBeGreaterThan(20);
    expect(sossenheim.count.founders).toBe(0);
  });

  it('know their use from the map, for the right number of buildings in every square', () => {
    const { squares, districts } = read('houses');
    expect(districts).toHaveLength(48);
    for (const key of ['0_0', '1_-1', '-3_2'])
      expect(squares[key][0]).toHaveLength(read(key).blocks.length);
    const all = Object.values(squares as Record<string, [string]>).map(([uses]) => uses).join('');
    expect(all.length).toBeGreaterThan(120000);
    expect(all.replaceAll('-', '').length / all.length).toBeGreaterThan(0.45);
  });

  it('keep their old look when the list is missing or belongs to another map', () => {
    const block = (): Block => ({ kind: 'old', height: 14, style: 3, outline: [{ x: 0, z: 0 }, { x: 14, z: 0 }, { x: 14, z: 11 }, { x: 0, z: 11 }] });
    for (const file of [undefined, {}, { districts: ['Bornheim'], squares: { a: ['aa', 'aa', '--', 0] as [string, string, string, number] } }]) {
      const blocks = [block()];
      describeHouses(file, 'a', blocks);
      expect(blocks[0].era).toBeUndefined();
    }
  });

  it('have roofs and parts without holes in the numbers', () => {
    for (const era of Object.keys(ERAS) as Era[]) for (const height of [7, 16]) {
      const block: Block = { kind: 'old', era, height, style: 8, outline: [{ x: 0, z: 0 }, { x: 14, z: 0 }, { x: 14, z: 11 }, { x: 0, z: 11 }] };
      const plan = roofPlan(block);
      if (ERAS[era].roof === 'flat') expect(plan.rise).toBe(0);
      else expect(plan.rise).toBeGreaterThan(1);
      const [tiles, walls] = [new Surfaces(), new Surfaces()];
      drawRoof(tiles, walls, block, plan, new THREE.Color('white'));
      for (const g of [tiles.build(), walls.build()]) expect(Array.from(g.attributes.position.array).every(Number.isFinite)).toBe(true);
    }
    for (const g of [plainFrame(), plainFrame('#3b4045'), glassBalcony()]) expect(g.attributes.position.count).toBeGreaterThan(50);
  });
});

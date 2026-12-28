import { expect, it } from 'vitest';
import { frankfurt } from './helpers/city';

it('the Main is solid, but not its bridges and banks', () => {
  const town = frankfurt('Innenstadt');
  // Between the Untermainbrücke and the Eiserner Steg, in the middle of the river
  let wet = 0;
  for (let x = 900; x <= 1300; x += 50) for (let z = 1000; z <= 1500; z += 20) if (town.isInWater({ x, z })) wet++;
  expect(wet).toBeGreaterThan(20);
  for (const road of town.network.roads) for (let s = 0; s < road.path.length; s += 40)
    for (const right of [-road.half - 2, 0, road.half + 2]) expect(town.isInWater(road.path.beside(s, right)), road.name).toBe(false);
  expect(town.isInWater(town.start)).toBe(false);
}, 60000);

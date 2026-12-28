import { expect, it } from 'vitest';
import { lights } from 'three/tsl';
import { buildHeadlight, lowBeam } from '../src/render/car/headlight';

it('has a beam that three.js can use: the app did not start with a plain function', () => {
  const { light } = buildHeadlight();
  const node = lights([light]) as unknown as { customCacheKey(): unknown };
  expect(() => node.customCacheKey()).not.toThrow();
});

it('lights the road and the right kerb, but not the upper floors', () => {
  const onRoad = lowBeam(0, -0.03);
  expect(lowBeam(0, 0.15)).toBeLessThan(onRoad / 20);
  expect(lowBeam(0.15, 0.01)).toBeGreaterThan(lowBeam(-0.15, 0.01) * 5);
});

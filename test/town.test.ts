import { describe, expect, it } from 'vitest';
import { lightState, PRACTICE_TOWN } from '../src/core/town';
import { linkTo } from './helpers/places';

const { network, buildings } = PRACTICE_TOWN;
const onRoad = (x: number, z: number) => network.onRoad({ x, z });

describe('town', () => {
  it('has roads where cars drive and no road through the blocks', () => {
    expect(onRoad(100, 150)).toBe(true);
    expect(onRoad(150, 150)).toBe(false);
    expect(onRoad(-5, 100)).toBe(false);
    expect(onRoad(105, 105)).toBe(true);
    expect(onRoad(108, 108)).toBe(false);
  });
  it('keeps houses off the road and apart', () => {
    // All houses of the practice town look to the north, east, south or west.
    const boxes = buildings.map((b) => {
      const turned = Math.abs(Math.sin(b.heading)) > 0.5;
      return { ...b, w: turned ? b.depth : b.width, d: turned ? b.width : b.depth };
    });
    for (const b of boxes)
      for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) expect(onRoad(b.x + (sx * b.w) / 2, b.z + (sz * b.d) / 2)).toBe(false);
    boxes.forEach((a, n) =>
      boxes.slice(n + 1).forEach((b) => {
        const apart = Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 0.01 || Math.abs(a.z - b.z) >= (a.d + b.d) / 2 - 0.01;
        expect(apart, `${JSON.stringify(a)} ${JSON.stringify(b)}`).toBe(true);
      }),
    );
  });
  it('never shows green to crossing roads', () => {
    for (let t = 0; t < 48; t += 0.1)
      for (const n of [1, 2])
        if (lightState(linkTo(n, n, 0).arrival, t) !== 'red') expect(['red', 'redyellow']).toContain(lightState(linkTo(n, n, 1).arrival, t));
  });
  it('gives each junction a rule', () => {
    expect(network.links).toHaveLength(48);
    for (const { arrival } of network.links) expect(arrival.control).toBeTruthy();
  });
});

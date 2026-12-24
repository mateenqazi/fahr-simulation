import { describe, expect, it } from 'vitest';
import { arms, BUILDINGS, control, GRID, lightState, onRoad } from '../src/core/town';

describe('town', () => {
  it('has roads where cars drive and no road through the blocks', () => {
    expect(onRoad(100, 150)).toBe(true);
    expect(onRoad(150, 150)).toBe(false);
    expect(onRoad(-5, 100)).toBe(false);
    expect(onRoad(105, 105)).toBe(true);
    expect(onRoad(108, 108)).toBe(false);
  });
  it('keeps houses off the road and apart', () => {
    for (const b of BUILDINGS)
      for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) expect(onRoad(b.x + (sx * b.w) / 2, b.z + (sz * b.d) / 2)).toBe(false);
    BUILDINGS.forEach((a, n) =>
      BUILDINGS.slice(n + 1).forEach((b) => {
        const apart = Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 0.01 || Math.abs(a.z - b.z) >= (a.d + b.d) / 2 - 0.01;
        expect(apart, `${JSON.stringify(a)} ${JSON.stringify(b)}`).toBe(true);
      }),
    );
  });
  it('never shows green to crossing roads', () => {
    for (let t = 0; t < 48; t += 0.1)
      for (const n of [1, 2])
        if (lightState(n, n, 0, t) !== 'red') expect(['red', 'redyellow']).toContain(lightState(n, n, 1, t));
  });
  it('gives each junction a rule', () => {
    for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) for (const d of arms(i, j)) expect(control(i, j, d)).toBeTruthy();
  });
});

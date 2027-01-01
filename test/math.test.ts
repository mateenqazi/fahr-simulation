import { expect, it } from 'vitest';
import { clamp, lerp, moveTowards, smoothstep } from '../src/core/math';
import { displayedKmh, speedKmh } from '../src/core/car/speed';

it('limits pedals and signed controls without overshooting a target', () => {
  expect(clamp(-0.2)).toBe(0);
  expect(clamp(1.2)).toBe(1);
  expect(clamp(-0.5, -1, 1)).toBe(-0.5);
  expect(moveTowards(0.9, 1, 0.2)).toBe(1);
  expect(moveTowards(0.1, 0, 0.2)).toBe(0);
});

it('allows linear extrapolation and bounds descending easing', () => {
  expect(lerp(2, 4, 1.5)).toBe(5);
  expect(smoothstep(10, 0, 12)).toBe(0);
  expect(smoothstep(10, 0, 5)).toBe(0.5);
  expect(smoothstep(10, 0, -2)).toBe(1);
});

it('preserves fractional speed for assessment in either direction', () => {
  for (const velocity of [14, -14]) {
    expect(speedKmh(velocity)).toBeCloseTo(50.4);
    expect(displayedKmh(velocity)).toBe(50);
  }
});

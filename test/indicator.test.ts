import { describe, expect, it } from 'vitest';
import { Indicator } from '../src/app/Indicator';
import type { Side } from '../src/core/exam';

/** Seconds of driving with this steering; the direction changes from `from` to `to` in radians. */
function drive(indicator: Indicator, seconds: number, steer: number, from: number, to = from, changed: Side = 0) {
  const steps = Math.round(seconds * 60);
  for (let k = 1; k <= steps; k++) indicator.update(1 / 60, { steer, heading: from + ((to - from) * k) / steps }, k === steps ? changed : 0);
}

describe('the turn signal', () => {
  for (const side of [-1, 1] as const) {
    const name = side < 0 ? 'left' : 'right';

    it(`stops after a turn to the ${name}`, () => {
      const indicator = new Indicator(() => {});
      indicator.toggle(side);
      drive(indicator, 1, 0, 3);
      drive(indicator, 2, side * 0.4, 3, 3 + side * 1.5);
      expect(indicator.side).toBe(side);
      drive(indicator, 0.2, 0, 3 + side * 1.5);
      expect(indicator.side).toBe(0);
    });

    it(`stays on until the car is in the ${name} lane`, () => {
      const indicator = new Indicator(() => {});
      indicator.toggle(side);
      drive(indicator, 0.5, side * 0.25, 0, side * 0.2);
      // Steering back a little in the middle of the change
      drive(indicator, 1, 0, side * 0.2);
      expect(indicator.side).toBe(side);
      drive(indicator, 0.5, -side * 0.2, side * 0.2, side * 0.1, side);
      expect(indicator.side).toBe(side);
      drive(indicator, 0.2, 0, 0);
      expect(indicator.side).toBe(0);
    });
  }

  it('begins anew with each signal', () => {
    const indicator = new Indicator(() => {});
    drive(indicator, 1, 0.3, 0, 2);
    indicator.toggle(1);
    drive(indicator, 1, 0, 2);
    expect(indicator.side).toBe(1);
  });
});

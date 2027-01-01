import { expect, it, vi } from 'vitest';
import { manualGearbox, selectGear } from '../src/core/car/powertrain';
import { SpeedCheck } from '../src/core/exam/checks/speed';
import { FAULT_NAMES } from '../src/core/exam/faults';
import { PRACTICE_TOWN } from '../src/core/town';

// Deliberately different from production so a copied numeric literal cannot pass.
vi.mock('../src/core/simulationConfig', async importOriginal => {
  const config = await importOriginal<typeof import('../src/core/simulationConfig')>();
  return {
    ...config,
    SPEED_CHECK: { ...config.SPEED_CHECK, seriousExcessKmh: 17, seriousDurationSeconds: .8 },
    CLUTCH: { ...config.CLUTCH, shiftThreshold: .8 },
  };
});

it('keeps detection, evidence and both fault labels aligned when the threshold changes', () => {
  const report = vi.fn();
  const check = new SpeedCheck(report, PRACTICE_TOWN.network);
  const car = { ...PRACTICE_TOWN.start, speed: 68 / 3.6, steer: 0, reverse: false };
  expect(PRACTICE_TOWN.network.limitAt(car)).toBe(50);
  check.update(.8, car);
  expect(report).not.toHaveBeenCalled();
  check.update(.01, car);
  expect(report).toHaveBeenCalledWith('speedHigh', expect.any(Number), {
    measurements: { duration: .81, thresholdKmh: 67, thresholdSeconds: .8 },
  });
  expect(FAULT_NAMES).toContainEqual(expect.objectContaining({
    en: 'More than 17 km/h over the limit', de: 'Mehr als 17 km/h zu schnell',
  }));
});

it('uses the same clutch threshold for shifting and restarting in gear', () => {
  const first = selectGear(manualGearbox(), 1, 0, .8);
  expect(first.gear).toBe(1);
  expect(selectGear({ ...first, stalled: true }, 'restart', 0, .8).stalled).toBe(false);
  expect(selectGear(first, 2, 0, .79).gear).toBe(1);
  expect(selectGear({ ...first, stalled: true }, 'restart', 0, .79).stalled).toBe(true);
});

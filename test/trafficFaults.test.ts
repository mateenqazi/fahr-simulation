import { expect, it } from 'vitest';
import { faultsWith } from './helpers/trafficDrive';

it('fails a driver who does not give way', () => {
  const faults = faultsWith({ giveWay: false });
  expect(faults).toContain('giveWay');
  expect([...faults].every((f) => f === 'giveWay' || f === 'crashCar')).toBe(true);
}, 180000);

it('sees a crash with the car in front', () => {
  expect(faultsWith({ distance: false })).toContain('crashCar');
}, 180000);

it('fails a driver who does not stop at the zebra', () => {
  expect(faultsWith({ zebra: false })).toEqual(new Set(['zebra']));
}, 180000);

import { expect, it } from 'vitest';
import { driveInTraffic } from './helpers/trafficDrive';

it('passes a careful driver in traffic', () => {
  for (let seed = 1; seed <= 40; seed++)
    expect(driveInTraffic(seed)).toEqual({ seed, faults: [], finished: true, passed: 8 });
}, 180000);

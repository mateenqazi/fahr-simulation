import { describe, expect, it } from 'vitest';
import type { CarState } from '../src/core/car';
import { explain, type Fault, type FaultId } from '../src/core/exam';
import { followSeconds, TrafficCheck } from '../src/core/exam/checks/traffic';
import type { Evidence } from '../src/core/exam/faults';
import { PRACTICE_TOWN } from '../src/core/town';
import type { TrafficCar } from '../src/core/traffic';
import { DT, QUIET } from './helpers/robot';

const kmh = (v: number) => v / 3.6;

/** Drives north for some seconds behind a car with this gap in metres; `gaps` may change with the time. */
function follow(speed: number, gaps: (time: number) => number | null, seconds: number, grip = 1) {
  const reports: { id: FaultId; time: number; evidence?: Evidence }[] = [];
  let time = 0;
  const check = new TrafficCheck((id, _pause, evidence) => reports.push({ id, time, evidence }), grip);
  const other = { x: 0, z: 0, heading: 0, speed: kmh(speed) } as unknown as TrafficCar;
  const length = 4.2;
  for (; time < seconds; time += DT) {
    const gap = gaps(time);
    const car = { x: 0, z: 0, heading: 0, speed: kmh(speed) } as CarState;
    other.z = -((gap ?? 0) + length);
    check.update(DT, time, car, QUIET, gap === null ? [] : [other], null);
  }
  return reports;
}
/** Comes closer from a fair distance. */
const closing = (gap: number) => (t: number) => Math.max(gap, 38 - 20 * t);

describe('the distance to the car in front', () => {
  it('is as before in a town, and grows with the speed on fast roads', () => {
    expect([20, 30, 50].map((v) => followSeconds(kmh(v)))).toEqual([0.5, 0.5, 0.5]);
    expect(followSeconds(kmh(65))).toBeCloseTo(0.7);
    expect(followSeconds(kmh(80))).toBeCloseTo(0.9);
    expect(followSeconds(kmh(130))).toBeCloseTo(0.9);
  });

  it('counts at 100 km/h what is fine at 50 km/h in seconds', () => {
    // 0.7 seconds each
    expect(follow(50, closing(9.7), 8)).toEqual([]);
    expect(follow(100, closing(19.4), 8).map((r) => r.id)).toContain('distance');
    expect(follow(100, closing(29), 8)).toEqual([]);
    // On a wet road, the same gap is too small.
    expect(follow(100, closing(29), 8, 0.7).map((r) => r.id)).toContain('distance');
  });

  it('tells the smallest gap', () => {
    const [{ evidence }] = follow(100, closing(14), 8);
    expect(evidence!.gap!.metres).toBeGreaterThan(12);
    expect(evidence!.gap!.metres).toBeLessThan(16);
    expect(evidence!.gap!.seconds).toBeCloseTo(evidence!.gap!.metres / kmh(100));
  });

  it('gives time to fall back when somebody else moves in front', () => {
    const cutIn = (until: number) => (t: number) => (t < 1 ? null : t < until ? 15 : 36);
    expect(follow(100, cutIn(4.5), 9)).toEqual([]);
    const late = follow(100, cutIn(20), 9);
    // The check reports as long as it lasts; the list of faults counts it once in ten seconds.
    expect(late.length).toBeGreaterThan(0);
    expect(late[0].time).toBeGreaterThan(5.9);
  });

  it('explains the rule that fits to the road', () => {
    const about = (limit: number, speed: number) => explain({
      id: 'distance', serious: false, weight: 1, time: 1, de: '', en: '', gap: { metres: 14.2, seconds: 0.51 },
      place: { x: 0, z: 0, heading: 0, time: 1, speed: kmh(speed), limit, link: PRACTICE_TOWN.start.link },
    } satisfies Fault);
    expect(about(100, 100).happened).toContain('about 14 metres, or 0.5 seconds');
    expect(about(100, 100).right).toContain('50 metres at 100 km/h');
    expect(about(50, 50).right).toContain('15 metres at 50 km/h');
  });
});

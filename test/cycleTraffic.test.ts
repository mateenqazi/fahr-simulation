import { describe, expect, it } from 'vitest';
import type { CarState } from '../src/core/car';
import { Exam } from '../src/core/exam';
import { AREA_OF } from '../src/core/exam/competencies';
import { siteOn } from '../src/core/exam/tasks';
import { Obstructions } from '../src/core/hazards/obstructions';
import { seeded } from '../src/core/random';
import { RouteGuide } from '../src/core/routing';
import { cycleBand, Network, Town, type CycleDefinition, type Link } from '../src/core/town';
import { TrafficCar } from '../src/core/traffic';
import { QUIET } from './helpers/robot';

/** Two long roads one after the other, from the west to the east, with a side road between them. Each has its own cycle lane. */
function town(first?: CycleDefinition, second?: CycleDefinition, lanes?: 2) {
  const network = new Network(
    [{ x: 0, z: 0, control: 'signs', priority: [1, 2], minor: 'yield' }, { x: -300, z: 0, control: 'right' }, { x: 300, z: 0, control: 'right' }, { x: 0, z: 200, control: 'right' }],
    [{ from: 1, to: 0, limit: 30, cycle: first, lanes }, { from: 0, to: 2, limit: 30, cycle: second, lanes }, { from: 0, to: 3, limit: 30 }],
  );
  return new Town({ name: 'Cycle town', network, buildings: [], crossings: [], start: { from: 1, to: 0, along: 20 } });
}
const [first, second] = [0, 2];
const link = (t: Town, n: number): Link => t.network.links[n];

describe('cyclists and cycle lanes', () => {
  const rides = (t: Town) => {
    const l = link(t, first);
    const rider = new TrafficCar('cyclist', t.network, l, 60, 0.9, seeded(1));
    for (let s = 0; s < 5; s += 1 / 60) rider.update(1 / 60, [], () => 'go', Infinity, false);
    return l.path.project(rider).right;
  };
  it('ride in the middle of the cycle lane on every kind of road', () => {
    for (const [kind, lanes] of [['advisory', undefined], ['lane', undefined], ['lane', 2]] as const) {
      const t = town({ right: kind }, undefined, lanes);
      const { from, to } = cycleBand(link(t, first))!;
      expect(rides(t)).toBeCloseTo((from + to) / 2, 1);
    }
  });
  it('ride at the right side of the lane where there is none, also beside a track', () => {
    expect(rides(town())).toBeCloseTo(3.25, 1);
    expect(rides(town({ right: 'track' }))).toBeCloseTo(3.25, 1);
  });
});

describe('cycle lanes and exercises', () => {
  it('are no place for parking, but for the other exercises', () => {
    for (const cycle of [{ right: 'advisory' }, { right: 'track' }] as CycleDefinition[])
      for (const id of ['parallel', 'bay'] as const) expect(siteOn(town(cycle), id, link(town(cycle), first)), id).toBeNull();
    const [free, busy] = [town(), town({ right: 'advisory' })];
    expect(siteOn(free, 'parallel', link(free, first))).not.toBeNull();
    expect(siteOn(busy, 'emergency', link(busy, first))).not.toBeNull();
  });
  it('are not blocked by rows of parked cars', () => {
    const kinds = (cycle?: CycleDefinition) => {
      const t = town(cycle, cycle);
      return new Set(Array.from({ length: 60 }, (_, seed) => new Obstructions(t, seed, 1, { x: -9999, z: 0 }).on(t.network.roads[0])).flat().map((o) => o.kind));
    };
    expect(kinds()).toContain('narrow');
    const both = kinds({ right: 'advisory', left: 'advisory' });
    expect(both).not.toContain('narrow');
    expect(both).toContain('delivery');
  });
  it('belong to an area of the result', () => {
    expect([AREA_OF.cycleLane, AREA_OF.pullOverCycle]).toEqual(['positioning', 'positioning']);
  });
});

describe('the end of a route', () => {
  /** Drives along both roads, as a route with these two. */
  const end = (cycle?: CycleDefinition) => {
    const t = town(undefined, cycle);
    const exam = new Exam('training', seeded(1), undefined, t, { guide: () => new RouteGuide([link(t, first), link(t, second)]) });
    const car: CarState = { x: -270, z: 2, heading: Math.PI / 2, speed: 8, steer: 0, reverse: false };
    for (; car.x < 60; car.x += 8 / 60) exam.update(1 / 60, car, QUIET);
    return exam.isPullingOver;
  };
  it('is a stop at the kerb, but never on a cycle lane', () => {
    expect(end()).toBe(true);
    expect(end({ right: 'track' })).toBe(true);
    expect(end({ right: 'advisory' })).toBe(false);
  });
});

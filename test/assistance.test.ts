import { describe, expect, it } from 'vitest';
import { stepCar, type CarState } from '../src/core/car';
import { gripOf } from '../src/core/conditions';
import { adviceFor, Exam, routeAhead, START, type Advice, type Driver, type Side } from '../src/core/exam';
import { seeded } from '../src/core/random';
import { PRACTICE_TOWN } from '../src/core/town';
import { exitOf, linkTo } from './helpers/places';
import { driveExam, QUIET, SHORT } from './helpers/robot';

const DT = 1 / 120;
const { network } = PRACTICE_TOWN;
const car = (more: Partial<CarState> = {}): CarState => ({ x: 102, z: 280, heading: 0, speed: 0, steer: 0, reverse: false, ...more });
const drive = (c: CarState, throttle: number, seconds: number, grip = 1) => {
  for (let t = 0; t < seconds; t += DT) stepCar(c, { throttle, brake: 0, steer: 0 }, DT, grip);
  return c;
};

describe('parking brake', () => {
  it('holds the car against the engine, also in rain', () => {
    for (const grip of [1, gripOf({ daytime: 'day', weather: 'rain' })]) expect(drive(car({ handbrake: true }), 1, 3, grip).z).toBe(280);
    expect(drive(car(), 1, 3).z).toBeLessThan(275);
  });
  it('stops a moving car, but later than the pedal', () => {
    const way = (more: Partial<CarState>, brake: number) => {
      const c = car({ speed: 10, ...more });
      while (c.speed > 0) stepCar(c, { throttle: 0, brake, steer: 0 }, DT);
      return 280 - c.z;
    };
    expect(way({ handbrake: true }, 0)).toBeGreaterThan(way({}, 1) * 1.5);
    expect(way({ handbrake: true }, 0)).toBeLessThan(15);
  });
  it('is a small fault while driving, not while standing', () => {
    const faults = (speed: number) => {
      const exam = new Exam('exam', seeded(1));
      for (let t = 0; t < 5; t += DT) exam.update(DT, car({ speed, handbrake: true }), QUIET);
      return exam.faults.map((f) => `${f.id} ${f.serious}`);
    };
    expect(faults(8)).toEqual(['handbrake false']);
    expect(faults(0)).toEqual([]);
  });
});

describe('advice', () => {
  const now = (c: CarState, driver: Partial<Driver> = {}, exam = new Exam('free', seeded(1))) => adviceFor(exam, c, { ...QUIET, ...driver });

  it('begins with the parking brake, and is quiet when all is well', () => {
    expect(now(car({ handbrake: true }))).toBe('handbrake');
    expect(now(car({ speed: 10 }))).toBeNull();
  });
  it('knows the limit, the lights and the wipers', () => {
    expect(now(car({ speed: 16 }))).toBe('tooFast');
    const rain = new Exam('free', seeded(1), { daytime: 'day', weather: 'rain' });
    expect(now(car(), {}, rain)).toBe('lights');
    expect(now(car(), { lights: true }, rain)).toBe('wipers');
    expect(now(car(), { lights: true, wipers: true }, rain)).toBeNull();
    expect(now(car(), { wipers: true })).toBe('wipersOff');
  });
  it('warns in time of a stop sign and is quiet after the stop', () => {
    const exam = new Exam('free', seeded(1));
    const east = (x: number, speed: number) => car({ x, z: 202, heading: Math.PI / 2, speed });
    expect(now(east(40, 10), {}, exam)).toBeNull();
    expect(now(east(70, 10), {}, exam)).toBe('stopSign');
    exam.update(DT, east(88, 0), QUIET);
    expect(now(east(88, 0), {}, exam)).toBeNull();
  });

  it('leads a driver through the test who only does what it says', () => {
    const given = new Set<Advice>();
    for (let seed = 0; seed < 40; seed++) {
      const exam = new Exam('exam', seeded(seed), undefined, undefined, SHORT);
      const update = exam.update.bind(exam);
      let signal: Side = 0;
      let plan = exam.plan;
      exam.update = (dt, c, driver, others) => {
        if (exam.plan !== plan) signal = 0;
        plan = exam.plan;
        const advice = adviceFor(exam, c, { ...driver, signal }, others?.pedestrians);
        if (advice) given.add(advice);
        if (advice === 'signalLeft') signal = -1;
        if (advice === 'signalRight') signal = 1;
        const look: Side = advice === 'lookLeft' ? -1 : advice === 'lookRight' ? 1 : 0;
        update(dt, c, { ...driver, signal, look, mirror: advice === 'mirror' }, others);
      };
      driveExam(exam, { signal: false, look: false, mirror: false });
      expect({ seed, faults: exam.faults.map((f) => f.id), finished: exam.finished }).toEqual({ seed, faults: [], finished: true });
    }
    for (const advice of ['mirror', 'signalLeft', 'signalRight', 'lookLeft', 'lookRight', 'stopSign', 'redLight', 'pullOver'] as const) expect(given).toContain(advice);
  });
});

describe('the route for the navigation', () => {
  const link = linkTo(1, 2, 0);
  const plan = (announced: boolean) => ({ link, exit: exitOf(link, 'right'), turn: 'right' as const, announced });
  const end = (points: { x: number; z: number }[]) => points[points.length - 1];

  it('does not give away the turn before the examiner says it', () => {
    expect(end(routeAhead(network, { ...START }, plan(false)))).toMatchObject({ x: 102, z: 209 });
    expect(end(routeAhead(network, { ...START }, null))).toMatchObject({ x: 102, z: 209 });
    expect(end(routeAhead(network, { ...START }, plan(true))).x).toBeGreaterThan(160);
  });
  it('stays on the road, goes forward, and follows bends', () => {
    const bend = car({ x: 2, z: 60, heading: 0 });
    for (const points of [routeAhead(network, { ...START }, plan(true)), routeAhead(network, bend, null)]) {
      for (const p of points) expect(network.onRoad(p)).toBe(true);
      for (let k = 1; k < points.length; k++) expect(Math.hypot(points[k].x - points[k - 1].x, points[k].z - points[k - 1].z)).toBeLessThan(9);
    }
    expect(end(routeAhead(network, bend, null)).x).toBeGreaterThan(80);
  });
  it('knows a name for every street', () => {
    for (const road of network.roads) expect(road.name).not.toBe('');
    expect(new Set(network.roads.map((r) => r.name)).size).toBe(8);
  });
});

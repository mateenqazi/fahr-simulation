import { describe, expect, it } from 'vitest';
import { CAR, type CarState } from '../src/core/car';
import { adviceFor, Exam, type Driver } from '../src/core/exam';
import { hasPlaceToStop, isNoStopping, PullOverCheck } from '../src/core/exam/checks/pullOver';
import { canStopAtYellow, JunctionCheck } from '../src/core/exam/checks/junction';
import { explain } from '../src/core/exam/explain';
import { HazardCheck } from '../src/core/exam/checks/hazards';
import { siteOn } from '../src/core/exam/tasks';
import { Hazards } from '../src/core/hazards';
import { seeded } from '../src/core/random';
import { RouteGuide } from '../src/core/routing';
import { exitsOf, laneInto, lanePoint, lanesFor, lightState, mayStopAtKerb, PARKING_FLAGS, PRACTICE_TOWN, turnInto, type Link } from '../src/core/town';
import { TrafficCar } from '../src/core/traffic';
import { StopVisit } from '../src/core/transit/StopVisit';
import { frankfurt } from './helpers/city';
import { driveExam, DT, QUIET } from './helpers/robot';

const at = (link: Link, along: number, lane: number, speed: number): CarState => ({ ...lanePoint(link, along, lane), speed, steer: 0, reverse: false });

describe('a yellow light', () => {
  const { network } = PRACTICE_TOWN;
  const approach = network.links.find((l) => l.arrival.control === 'light' && !l.closed && l.path.length > 90 && new Set(exitsOf(l).map((e) => turnInto(l, e))).size === 3)!;
  /** The light becomes yellow when the front of the car is `metres` before the line. Then the car goes on with `speed`. */
  function pass(metres: number, before: number, speed: number, turn: 'left' | 'straight', grip = 1) {
    const faults: string[] = [];
    const check = new JunctionCheck((id) => faults.push(id), network, grip);
    const exit = exitsOf(approach).find((e) => turnInto(approach, e) === turn)!;
    const [lane] = lanesFor(approach, exit);
    let time = 0;
    while (lightState(approach.arrival, time) !== 'yellow' || lightState(approach.arrival, time - DT) === 'yellow') time += DT;
    const driver: Driver = { ...QUIET, signal: turn === 'left' ? -1 : 0 };
    const line = approach.path.length - approach.to.reach - 0.4 - CAR.length / 2;
    let along = line - metres;
    check.update(time - DT, at(approach, along - before * DT, lane, before), driver);
    check.update(time, at(approach, along, lane, before), driver);
    for (; along < line + 3; time += DT) check.update(time, at(approach, (along += speed * DT), lane, speed), driver);
    check.update(time, at(exit, exit.from.reach + 8, laneInto(approach, lane, exit), speed), driver);
    return faults.filter((id) => id === 'yellow' || id === 'red');
  }

  it('is a fault for whoever could have stopped, and for nobody else', () => {
    const speed = 30 / 3.6;
    // One second to react and 3.5 m/s² need 18.3 metres.
    expect(pass(22, speed, speed, 'straight')).toEqual(['yellow']);
    expect(pass(19, speed, speed, 'straight')).toEqual([]);
    expect(pass(10, speed, speed, 'straight')).toEqual([]);
    expect(pass(-0.5, speed, speed, 'straight')).toEqual([]);
    // Faster than before, to come through
    expect(pass(35, speed, 50 / 3.6, 'straight')).toEqual(['yellow']);
    // Too late: only the red light counts
    expect(pass(40, speed, speed, 'straight')).toEqual(['red']);
  });

  it('needs a longer way on a wet road', () => {
    expect(canStopAtYellow(30 / 3.6, 22)).toBe(true);
    expect(canStopAtYellow(30 / 3.6, 22, 0.62)).toBe(false);
    expect(pass(22, 30 / 3.6, 30 / 3.6, 'straight', 0.62)).toEqual([]);
  });

  it('lets a car go that has waited at the line to turn left', () => {
    expect(pass(1.5, 0, 4, 'left')).toEqual([]);
    expect(pass(1.5, 0, 4, 'straight')).toEqual(['yellow']);
    expect(pass(22, 30 / 3.6, 30 / 3.6, 'left')).toEqual(['yellow']);
  });
});

describe('a sign that forbids stopping', () => {
  const town = frankfurt();
  const { links } = town.network;
  const isBanned = (l: Link, s: number) => isNoStopping(town, l, s);
  const inner = (l: Link) => [l.from.reach + 8, l.path.length - l.to.reach - 8];
  const steps = (l: Link) => {
    const [a, b] = inner(l);
    return Array.from({ length: Math.max(0, Math.floor((b - a) / 3)) }, (_, k) => a + 3 * k);
  };
  const usable = links.filter((l) => !l.closed && mayStopAtKerb(l) && l.path.length > 80);
  const whole = usable.filter((l) => steps(l).length > 10 && steps(l).every((s) => isBanned(l, s)));

  it('is read for the side of the driver', () => {
    const one = usable.find((l) => !l.road.oneway && steps(l).length > 10 && steps(l).every((s) => isBanned(l, s)) && !steps(l.road.links.find((o) => o !== l)!).some((s) => isBanned(l.road.links.find((o) => o !== l)!, s)))!;
    const section = town.tags!.parkingOf(one.road, one === one.road.links[0] ? 1 : -1)[0];
    expect(section.flags & PARKING_FLAGS.NO_STOPPING).toBeTruthy();
  });

  it('makes a stop at the end of the test a fault', () => {
    const stop = (link: Link, along: number) => {
      const faults: string[] = [];
      const check = new PullOverCheck((id) => faults.push(id), town);
      const car: CarState = { ...link.path.beside(along, link.road.half - CAR.width / 2 - 0.3), speed: 0, steer: 0, reverse: false };
      check.update(0.1, { ...car, speed: 4 }, { ...QUIET, mirror: true, signal: 1 }, false);
      return check.update(1.6, car, { ...QUIET, signal: 1 }, false) ? faults : null;
    };
    const tried = whole.map((l) => stop(l, l.path.length / 2)).filter((f) => f !== null);
    expect(tried.length).toBeGreaterThan(20);
    for (const faults of tried) expect(faults).toEqual(['pullOverSign']);
    const free = usable.filter((l) => !steps(l).some((s) => isBanned(l, s))).slice(0, 200).map((l) => stop(l, l.path.length / 2)).filter((f) => f !== null);
    expect(free.length).toBeGreaterThan(20);
    for (const faults of free) expect(faults).toEqual([]);
  });

  it('is no place for the end of the test, and the advice is to drive on', () => {
    for (const link of whole) expect(hasPlaceToStop(town, link, link.from.reach)).toBe(false);
    const link = whole[0];
    const exam = new Exam('training', seeded(1), undefined, town, { start: { ...lanePoint(link, inner(link)[0], 0), link } });
    exam.pullOver = new PullOverCheck(() => {}, town);
    expect(adviceFor(exam, at(link, link.path.length / 2, 0, 5), QUIET)).toBeNull();
    // Behind the last legal place, there is none any more.
    const partly = usable.find((l) => hasPlaceToStop(town, l, l.from.reach) && steps(l).slice(0, 12).every((s) => !isBanned(l, s)) && steps(l).slice(-10).every((s) => isBanned(l, s)))!;
    expect(hasPlaceToStop(town, partly, partly.path.length - partly.to.reach - 20)).toBe(false);
  });

  it('sends the driver on to a legal place, and a careful driver finds it', () => {
    let count = 0;
    for (const link of whole) {
      const before = link.from.arms.map((a) => a.in).find((l) => !l.closed && l.lanes.length === 1 && link.lanes.length === 1 && exitsOf(l).includes(link) && l.path.length - l.from.reach - l.to.reach > 45);
      if (!before) continue;
      const start = { ...lanePoint(before, before.path.length - before.to.reach - 38, 0), link: before };
      const exam = new Exam('training', seeded(count), undefined, town, { start, guide: () => new RouteGuide([before, link]) });
      driveExam(exam, {}, undefined, undefined, undefined, 600, town);
      expect({ road: link.id, result: exam.result, faults: exam.faults.map((f) => f.id) }).toEqual({ road: link.id, result: 'trained', faults: [] });
      if (++count === 6) break;
    }
    expect(count).toBe(6);
  });

  it('has its own words, and is no place for a parking exercise', () => {
    const exam = new Exam('free', seeded(1), undefined, town);
    (exam as unknown as { report(id: string): void }).report('pullOverSign');
    const [fault] = exam.faults;
    expect(fault).toMatchObject({ de: 'Im Haltverbot angehalten', serious: false });
    expect(explain(fault).happened).toContain('forbids stopping');
    for (const link of whole) for (const id of ['parallel', 'bay'] as const) {
      const site = siteOn(town, id, link);
      if (site) expect(isBanned(link, site.along)).toBe(false);
    }
  });
});

describe('hazard lights', () => {
  it('ask for walking pace only beside a bus at its stop', () => {
    const { network } = PRACTICE_TOWN;
    const link = network.links.find((l) => !l.closed && l.path.length > 80 && l.lanes.length === 1 && l.road.limit >= 50)!;
    const faults = (model: 'bus' | 'sedan', prepare: (car: TrafficCar) => void) => {
      const other = new TrafficCar(model, network, link, 40, 0.95, seeded(1));
      other.speed = 0;
      prepare(other);
      const found: string[] = [];
      const check = new HazardCheck((id) => found.push(id), PRACTICE_TOWN, new Hazards(PRACTICE_TOWN, 1, { density: 'light', hazards: false }));
      const { along } = link.path.project(other);
      check.update(DT, { ...link.path.beside(along, -1.5), speed: 10, steer: 0, reverse: false }, [other], undefined, null);
      expect(other.hasHazardLights).toBe(true);
      return found.filter((id) => id === 'busPass');
    };
    const waits = (car: TrafficCar) => Object.assign(car, { visit: new StopVisit({ off: 1, on: 1, slow: false }, 2) });
    const crashed = (car: TrafficCar) => Object.assign(car, { impactBrake: 2 });
    expect(faults('bus', waits)).toEqual(['busPass']);
    expect(faults('bus', crashed)).toEqual([]);
    expect(faults('sedan', crashed)).toEqual([]);
  });
});

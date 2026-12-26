import { describe, expect, it } from 'vitest';
import { Drive } from '../src/app/Drive';
import { stepsBefore } from '../src/app/FaultMap';
import { verdict } from '../src/app/report';
import type { CarState } from '../src/core/car';
import { BEFORE_TURN, Exam, explain, frameAt, START, startIn, type Driver, type Fault, type FaultId, type Frame } from '../src/core/exam';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { curve, isNear, lanePoint, lightState, Path, PRACTICE_TOWN, type Block } from '../src/core/town';
import { Traffic } from '../src/core/traffic';
import { AVENUE_TOWN } from './helpers/avenueTown';
import { frankfurt } from './helpers/city';
import { exitOf, linkTo } from './helpers/places';
import { driveExam, DT, QUIET, type Habits, SHORT } from './helpers/robot';

const drive = (seed: number, habits: Partial<Habits>, town = PRACTICE_TOWN) => {
  const exam = new Exam('exam', seeded(seed), undefined, town, SHORT);
  return driveExam(exam, habits, new Traffic(seeded(seed + 100), startIn(town), 1, undefined, town), new Pedestrians(seeded(seed), town), undefined, 900, town);
};
const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe('the record of a drive', () => {
  const CARELESS: Partial<Habits>[] = [{ signal: false }, { look: false }, { mirror: false }, { stop: false }, { lights: false }, { zebra: false }, { giveWay: false }, { distance: false }];
  const exams = [PRACTICE_TOWN, AVENUE_TOWN].flatMap((town) => CARELESS.flatMap((habits) => [1, 2, 3].map((seed) => drive(seed, habits, town))));
  const faults = exams.flatMap((exam) => exam.faults.map((fault) => ({ exam, fault })));

  it('has a scene with the moment of each fault', () => {
    expect(faults.length).toBeGreaterThan(60);
    for (const { exam, fault } of faults) {
      const frames = exam.recorder.scenes.get(fault)!;
      expect(frames.length, fault.id).toBeGreaterThan(10);
      // It is about the car at its place, not where the fault was noticed.
      expect(far(frameAt(frames, fault.place.time), fault.place), fault.id).toBeLessThan(1.5);
      expect(fault.place.time).toBeLessThanOrEqual(fault.time);
      expect(Math.abs(frames.at(-1)!.time - fault.time) < 2.2, fault.id).toBe(true);
      expect(frames[0].time).toBeGreaterThan(fault.time - (BEFORE_TURN.has(fault.id) ? 60 : 8.2));
      for (let k = 1; k < frames.length; k++) expect(frames[k].time).toBeGreaterThan(frames[k - 1].time);
      // The place lies on the recorded way.
      expect(Math.min(...frames.map((f) => far(f, fault.place))), fault.id).toBeLessThan(3);
    }
  });

  it('puts faults with signals and looks where the car came into the junction', () => {
    const turns = faults.filter(({ fault }) => BEFORE_TURN.has(fault.id));
    expect(turns.length).toBeGreaterThan(20);
    for (const { fault: { place, id } } of turns) {
      const { link } = place;
      expect(Math.abs(link.path.length - link.to.reach - link.path.project(place).along), id).toBeLessThan(4);
    }
  });

  it('shows the steps before a turn in their order, on the right side of the road', () => {
    const steps = faults.map(({ fault }) => ({ fault, list: stepsBefore(fault) })).filter(({ list }) => list.length === 3);
    expect(steps.length).toBeGreaterThan(10);
    for (const { fault: { place: { link } }, list } of steps) {
      expect(list.map((s) => s.text)).toEqual(['Mirror', 'Signal', 'Shoulder']);
      const places = list.map((s) => link.path.project(s));
      expect(places[0].along).toBeLessThan(places[1].along);
      expect(places[1].along).toBeLessThan(places[2].along);
      for (const p of places) expect(p.right).toBeGreaterThanOrEqual(0);
    }
  });

  it('keeps short looks, and the cars around', () => {
    const exam = drive(1, { signal: false });
    const [fault] = exam.faults;
    const frames = exam.recorder.scenes.get(fault)!;
    expect(frames.some((f) => f.mirror)).toBe(true);
    expect(frames.some((f) => f.look)).toBe(true);
    expect(frames.every((f) => f.signal === 0)).toBe(true);
    const quick = new Exam('free');
    for (let t = 0; t < 1; t += DT) quick.update(DT, { ...START, z: 250, speed: 5 }, { ...QUIET, mirror: Math.abs(t - 0.5) < DT / 2 });
    quick.crash();
    expect(quick.recorder.scenes.get(quick.faults[0])!.filter((f) => f.mirror)).toHaveLength(1);
    expect(faults.some(({ exam: e, fault: f }) => e.recorder.scenes.get(f)!.some(({ cars }) => cars.size > 0))).toBe(true);
  });

  it('writes the whole way without gaps', () => {
    for (const { recorder: { track } } of exams)
      for (let k = 1; k < track.length; k++) expect(far(track[k - 1], track[k])).toBeLessThan(5);
  });
});

it('moves evenly between two frames, also through north', () => {
  const frame = (time: number, x: number, heading: number): Frame => ({
    time, x, z: 0, heading, speed: 10, signal: 0, look: 0, mirror: false, people: new Map(),
    cars: new Map([[4, { x: x + 10, z: 0, heading, length: 4, width: 2, signal: 0 }], [5, { x: time * 100, z: 0, heading, length: 4, width: 2, signal: 0 }]]),
  });
  const frames = [frame(1, 0, -0.1), frame(2, 4, 2 * Math.PI + 0.1)];
  const middle = frameAt(frames, 1.5);
  expect(middle.x).toBeCloseTo(2);
  expect(Math.sin(middle.heading)).toBeCloseTo(0);
  expect(middle.cars.get(4)!.x).toBeCloseTo(12);
  // Another car has got this number: it does not fly through the town.
  expect(middle.cars.get(5)!.x).toBe(100);
  expect(frameAt(frames, 0)).toBe(frames[0]);
  expect(frameAt(frames, 9)).toBe(frames[1]);
});

describe('what was right', () => {
  const place = (speed: number): Fault['place'] => ({ x: 0, z: 0, heading: 0, time: 20, speed, limit: 30, link: PRACTICE_TOWN.start.link });
  const about = (id: FaultId, more: Partial<Fault> = {}) => explain({ id, serious: false, weight: 1, time: 1, de: '', en: '', place: place(8), ...more });
  it('names the real speed and the limit', () => {
    const { happened, right } = explain({ id: 'speed', serious: false, weight: 1, time: 1, de: '', en: '', place: place(12.5) });
    expect(happened).toBe('You drove 45 km/h. 30 km/h is allowed.');
    expect(right).toContain('30 km/h');
  });
  it('explains who goes first with the signs of this junction', () => {
    const texts = PRACTICE_TOWN.network.links.filter((l) => !l.closed).map((link) => [link.arrival.control, explain({ id: 'giveWay', serious: true, weight: 5, time: 1, de: '', en: 'x', place: { ...place(8), link } }).right] as const);
    for (const [control, text] of texts) {
      expect(text.includes('from the right')).toBe(control === 'right');
      expect(text.includes('stop sign')).toBe(control === 'stop');
      // On a left turn, they can be the ones, whatever the sign.
      expect(text).toContain('oncoming cars go first');
    }
  });
  it('does not promise the usual distances on a road that is shorter', () => {
    const town = frankfurt();
    const free = (l: typeof town.start.link) => l.path.length - l.from.reach - l.to.reach;
    for (const link of town.network.links) {
      const here = { place: { ...place(8), link } };
      expect(about('mirror', here).right.includes('60 metres')).toBe(free(link) >= 60);
      if (link.to.round) {
        expect(about('mirrorEarly', here).right).toContain('before you leave the roundabout');
        expect(about('signal', here).right).toContain('Signal right before you leave');
        expect(about('signal', here).right).not.toContain('50 metres');
        continue;
      }
      expect(about('mirrorEarly', here).right.includes('60 metres')).toBe(free(link) >= 60);
      expect(about('signal', here).right.includes('50 metres')).toBe(free(link) >= 50);
    }
  });
  it('says how long ago a look was that came too early', () => {
    expect(about('mirrorEarly', { looked: 7.8 }).happened).toContain('13 seconds before the junction');
    // More than the 10 seconds that are allowed
    expect(about('mirrorEarly', { looked: 9.9 }).happened).toContain('11 seconds');
  });
  it('is not false in rain, and not for somebody who stopped at the zebra', () => {
    expect(about('distance').happened).not.toMatch(/second behind/);
    expect(about('zebra').happened).not.toMatch(/not stop/);
  });
});

describe('a look that came too early', () => {
  /** Drives north to the traffic light at (1, 1), waits there and turns right. */
  function wait(id: FaultId, eyes: (metres: number) => Partial<Driver>) {
    const link = linkTo(1, 1, 0);
    const exit = exitOf(link, 'right');
    const way = new Path([lanePoint(link, 12), ...curve(link, exit), lanePoint(exit, 40)]);
    const exam = new Exam('free');
    const line = link.path.length - link.to.reach - 12 - 3;
    let s = 0;
    for (let t = 0; s < way.length; t += DT) {
      const waits = s >= line && s < line + 1 && (t < 25 || lightState(link.arrival, exam.time) !== 'green');
      const speed = waits ? 0 : 6;
      s += speed * DT;
      const car: CarState = { ...way.pose(s), speed, steer: 0, reverse: false };
      exam.update(DT, car, { ...QUIET, signal: 1, ...eyes(line - s) });
    }
    const fault = exam.faults.find((f) => f.id === id)!;
    return { fault, frames: exam.recorder.scenes.get(fault)! };
  }
  it('is in the scene, however long the driver waited', () => {
    const mirror = wait('mirrorEarly', (m) => ({ mirror: m < 45 && m > 43, look: m < 0 ? 1 : 0 }));
    expect(mirror.fault.place.time - mirror.fault.looked!).toBeGreaterThan(10);
    expect(mirror.frames.some((f) => f.mirror)).toBe(true);
    expect(mirror.frames[0].time).toBeLessThan(mirror.fault.looked! - 1);
    const shoulder = wait('shoulderEarly', (m) => ({ mirror: m < 0, look: m < 30 && m > 28 ? 1 : 0 }));
    expect(shoulder.fault.place.time - shoulder.fault.looked!).toBeGreaterThan(8);
    expect(shoulder.frames.some((f) => f.look > 0)).toBe(true);
  });
});

it('writes one accident down once, not again while the car stands there', () => {
  const exam = new Exam('free');
  const place = { ...START, z: 250 };
  const stand = (x: number, speed: number, seconds: number) => {
    for (let t = 0; t < seconds; t += DT) exam.update(DT, { ...place, x, speed }, QUIET);
  };
  stand(102, 5, 1);
  stand(106, 5, 1);
  stand(106, 0, 60);
  stand(106, -2, 5);
  expect(exam.faults.map((f) => f.id)).toEqual(['offRoad']);
  // Back on the road and off it again: that is a new one.
  stand(102, 5, 2);
  stand(106, 5, 2);
  expect(exam.faults.map((f) => f.id)).toEqual(['offRoad', 'offRoad']);
  for (const fault of exam.faults) expect(explain(fault).happened).toBe('Your car left the road at 18 km/h.');
});

it('writes one crash down once, although the driver goes on pushing', () => {
  const drive = new Drive('free');
  // Straight at the houses beside the first road
  Object.assign(drive.car, { heading: Math.PI / 2, handbrake: false });
  drive.traffic.cars.length = 0;
  const go = (seconds: number, throttle: number) => {
    for (let t = 0; t < seconds; t += DT) drive.update(DT, { throttle, brake: 0, steer: 0 }, { look: 0, mirror: false });
  };
  go(25, 1);
  expect(drive.car.speed).toBeLessThan(0.1);
  const crashes = () => drive.exam.faults.filter((f) => f.id === 'crash');
  expect(crashes()).toHaveLength(1);
  expect(explain(crashes()[0]).happened).toMatch(/at [1-9]\d* km\/h/);
  // Backwards and into it again: that is a new one.
  drive.toggleReverse();
  // Back away a few metres and brake before reaching the opposite house.
  go(1.2, 1);
  for (let t = 0; t < 2; t += DT) drive.update(DT, { throttle: 0, brake: 1, steer: 0 }, { look: 0, mirror: false });
  expect(drive.car.speed).toBe(0);
  expect(crashes()).toHaveLength(1);
  drive.toggleReverse();
  go(6, 1);
  expect(crashes()).toHaveLength(2);
});

it('names the reason of a failed exam beside the verdict', () => {
  const failed = new Exam('exam');
  failed.crash('car');
  expect(verdict(failed).text).toBe('Not passed: Hit another car.');
  const careless = new Exam('exam');
  while (!careless.finished) careless.update(6.1, { ...START, x: 103.5 }, QUIET);
  expect(verdict(careless).text).toBe('Not passed: the minor faults together weigh more than 5.');
});

it('finds houses far from the driver without loading them for the picture', async () => {
  const town = frankfurt('Innenstadt');
  await town.loadAround(town.start, 300);
  const before = [...town.loaded.keys()];
  const blocks = await town.blocksNear({ x: town.start.x + 1500, z: town.start.z }, 100);
  expect(blocks.length).toBeGreaterThan(3);
  expect([...town.loaded.keys()]).toEqual(before);
});

it('finds a long house also from its far end', async () => {
  const town = frankfurt('Innenstadt');
  await town.loadAround(town.start, 700);
  const reach = ({ outline: [first, ...others] }: Block) => others.reduce((a, b) => (far(b, first) > far(a, first) ? b : a));
  const long = [...town.loaded.values()].flatMap((s) => s.blocks).filter((b) => far(b.outline[0], reach(b)) > 70);
  expect(long.length).toBeGreaterThan(10);
  for (const block of long) {
    const end = reach(block);
    expect(isNear(block, end, 40)).toBe(true);
    expect(isNear(block, { x: end.x + 5000, z: end.z }, 40)).toBe(false);
    expect((await town.blocksNear(end, 40)).some((b) => b.outline.length === block.outline.length && far(b.outline[0], block.outline[0]) < 0.1)).toBe(true);
  }
});

import { describe, expect, it } from 'vitest';
import { stepsBefore } from '../src/app/FaultMap';
import { BEFORE_TURN, Exam, explain, frameAt, START, startIn, type Fault, type Frame } from '../src/core/exam';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { PRACTICE_TOWN } from '../src/core/town';
import { Traffic } from '../src/core/traffic';
import { AVENUE_TOWN } from './helpers/avenueTown';
import { frankfurt } from './helpers/city';
import { driveExam, DT, QUIET, type Habits } from './helpers/robot';

const drive = (seed: number, habits: Partial<Habits>, town = PRACTICE_TOWN) => {
  const exam = new Exam('exam', seeded(seed), undefined, town);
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
  const place = (speed: number): Fault['place'] => ({ x: 0, z: 0, heading: 0, speed, limit: 30, link: PRACTICE_TOWN.start.link });
  it('names the real speed and the limit', () => {
    const { happened, right } = explain({ id: 'speed', serious: false, time: 1, de: '', en: '', place: place(12.5) });
    expect(happened).toBe('You drove 45 km/h. 30 km/h is allowed.');
    expect(right).toContain('30 km/h');
  });
  it('explains who goes first with the signs of this junction', () => {
    const texts = PRACTICE_TOWN.network.links.filter((l) => !l.closed).map((link) => [link.arrival.control, explain({ id: 'giveWay', serious: true, time: 1, de: '', en: 'x', place: { ...place(8), link } }).right] as const);
    for (const [control, text] of texts) {
      expect(text.includes('from the right')).toBe(control === 'right');
      expect(text.includes('stop sign')).toBe(control === 'stop');
    }
  });
});

it('finds houses far from the driver without loading them for the picture', async () => {
  const town = frankfurt('Innenstadt');
  await town.loadAround(town.start, 300);
  const before = [...town.loaded.keys()];
  const blocks = await town.blocksNear({ x: town.start.x + 1500, z: town.start.z }, 100);
  expect(blocks.length).toBeGreaterThan(3);
  expect([...town.loaded.keys()]).toEqual(before);
});

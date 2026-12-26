import { afterEach, describe, expect, it, vi } from 'vitest';
import { FaultMap, stepsBefore } from '../src/app/FaultMap';
import type { CarState } from '../src/core/car';
import { BEFORE_TURN, Exam, frameAt, startIn, stepsOn, type Fault } from '../src/core/exam';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { curve, exitsOf, lanePoint, Path, PRACTICE_TOWN, turnBetween, turnInto, type Town } from '../src/core/town';
import { Traffic } from '../src/core/traffic';
import { AVENUE_TOWN } from './helpers/avenueTown';
import { FakeCanvas, fakePage, type Drawn } from './helpers/canvas';
import { frankfurt } from './helpers/city';
import { driveExam, DT, QUIET, type Habits, SHORT } from './helpers/robot';

afterEach(() => vi.unstubAllGlobals());

const drive = (seed: number, habits: Partial<Habits>, town = PRACTICE_TOWN) =>
  driveExam(new Exam('exam', seeded(seed), undefined, town, SHORT), habits, new Traffic(seeded(seed + 100), startIn(town), 1, undefined, town), new Pedestrians(seeded(seed), town), undefined, 900, town);

/** The usual size of the map in pixels */
const USUAL = [598, 374] as const;
function open(exam: Exam, fault: Fault | null, [width, height]: readonly [number, number] = USUAL, reducedMotion = false) {
  const canvas = new FakeCanvas(width, height);
  const page = fakePage(canvas, reducedMotion);
  const map = new FaultMap(canvas as unknown as HTMLCanvasElement, () => {});
  map.open(exam);
  map.show(fault);
  return { canvas, page, map };
}
const [BLUE, INK] = ['#144e8c', '#10202e'];
const ownCar = (drawn: Drawn[]) => drawn.find((d) => d.kind === 'box' && d.color === BLUE)!;
/** The ring around the place of the fault: the only circle of this size */
const ring = (drawn: Drawn[]) => drawn.find((d) => d.kind === 'circle' && d.radius >= 18)!;
const apart = (a: Drawn, b: Drawn) => Math.hypot(a.x - b.x, a.y - b.y);
const isIn = ({ x, y }: { x: number; y: number }, [w, h]: readonly [number, number] = USUAL) => x > 0 && y > 0 && x < w && y < h;

const PICTURES = 20;
/** Plays a scene, with this number of pictures a second. */
function* play(page: ReturnType<typeof fakePage>, seconds: number) {
  for (let n = 0; n < seconds * PICTURES; n++) yield page.advance(1 / PICTURES);
}

describe('the replay of a fault', () => {
  it('marks the moment when the car is at the place, also for faults that are noticed behind the junction', () => {
    const faults = [{ signal: false }, { look: false }, { stop: false }, { lights: false }].flatMap((habits) => [1, 2].flatMap((seed) => {
      const exam = drive(seed, habits);
      return exam.faults.map((fault) => ({ exam, fault }));
    }));
    expect(faults.filter(({ fault }) => BEFORE_TURN.has(fault.id)).length).toBeGreaterThan(15);
    for (const { exam, fault } of faults) {
      const { page } = open(exam, fault);
      let [largest, distance] = [0, Infinity];
      for (const drawn of play(page, 25)) {
        const [car, circle] = [ownCar(drawn), ring(drawn)];
        if (circle.radius > largest) [largest, distance] = [circle.radius, apart(car, circle)];
      }
      expect(largest, fault.id).toBeGreaterThan(23);
      // At most 2 metres, at the highest scale of 8 pixels for a metre
      expect(distance, fault.id).toBeLessThan(16);
      // The still picture for people who do not want movement shows the same moment.
      const still = open(exam, fault, USUAL, true).canvas.context.drawn;
      expect(apart(ownCar(still), ring(still)), fault.id).toBeLessThan(16);
    }
  });

  it('shows the car that had priority, and says which one it is', () => {
    const traffic = new Traffic(seeded(5), undefined, 1, 24);
    const links = PRACTICE_TOWN.network.links.filter((l) => !l.closed && l.arrival.control === 'right' && l.path.length > 70);
    let seen = 0;
    for (let round = 0, time = 0; round < 40 && seen < 20; round++) {
      // Somebody drives into each of these junctions without a look at the others.
      const exams = links.map((link) => ({ link, exam: new Exam('exam') }));
      for (let s = 45; s > -4; s -= 6 * DT, time += DT) {
        traffic.update(DT, time, null);
        for (const { link, exam } of exams) exam.update(DT, { ...lanePoint(link, link.path.length - link.to.reach - s), speed: 6, steer: 0, reverse: false }, QUIET, { cars: traffic.cars });
      }
      for (const { link, exam } of exams) {
        const fault = exam.faults.find((f) => f.id === 'giveWay');
        if (!fault) continue;
        seen++;
        const { page, map } = open(exam, fault);
        const { frames } = map as unknown as { frames: { time: number }[] };
        // The picture that stays at the end: the exam was over at the fault.
        const last = [...play(page, frames.at(-1)!.time - frames[0].time + 0.5)].at(-1)!;
        const car = last.find((d) => d.kind === 'box' && d.color === INK);
        const name = last.find((d) => d.text === 'Had priority');
        const where = `round ${round}, road ${link.id}`;
        expect(car && name && isIn(car) && isIn(name) && Math.abs(car.x - name.x) < 1, where).toBe(true);
        // It is close, and it does not come from behind.
        const other = frameAt(exam.recorder.scenes.get(fault)!, fault.place.time).cars.get(fault.other!)!;
        expect(Math.hypot(other.x - fault.place.x, other.z - fault.place.z), where).toBeLessThan(45);
        const comesFrom = turnBetween(link.arrival.heading, other.heading);
        expect(comesFrom !== 'straight' || Math.hypot(other.x - link.to.x, other.z - link.to.z) < link.to.reach, where).toBe(true);
      }
    }
    expect(seen).toBeGreaterThanOrEqual(20);
  });

  it('keeps a short look on the screen, also while the car stands', () => {
    const exam = new Exam('free');
    const { x, z, heading } = exam.town.start;
    for (let t = 0; t < 8; t += DT) {
      const stands = t > 3 && t < 6;
      const mirror = t > 4 && t < 4.12;
      exam.update(DT, { x, z: z - Math.min(t, 3) * 4 - Math.max(0, t - 6) * 4, heading, speed: stands ? 0 : 4, steer: 0, reverse: false }, { ...QUIET, mirror });
    }
    exam.crash();
    const { page } = open(exam, exam.faults[0]);
    const pictures = [...play(page, 9)].filter((drawn) => drawn.some((d) => d.text === 'Mirror')).length;
    expect(pictures / PICTURES).toBeGreaterThan(0.9);
    expect(pictures / PICTURES).toBeLessThan(1.6);
  });

  it('shows the parked car and the barrier that were hit', () => {
    const town = frankfurt();
    const parked = [...town.parkedNear(town.start, 400)].slice(0, 20);
    expect(parked).toHaveLength(20);
    const crashAt = (place: { x: number; z: number; heading: number }) => {
      const exam = new Exam('free', undefined, undefined, town);
      const car: CarState = { ...place, speed: 6, steer: 0, reverse: false };
      for (let s = -12; s < -4; s += 0.1) exam.update(DT, { ...car, x: place.x + Math.sin(place.heading) * s, z: place.z - Math.cos(place.heading) * s }, QUIET);
      exam.crash('car');
      const { page, map } = open(exam, exam.faults[0]);
      const { x, y } = (map as unknown as { toScreen(p: object): { x: number; y: number } }).toScreen(place);
      return page.ground.filter((d) => Math.hypot(d.x - x, d.y - y) < 1);
    };
    for (const car of parked) expect(crashAt(car).some((d) => d.kind === 'box' && d.color === '#9aa5aa')).toBe(true);
    for (const barrier of town.barriers.slice(0, 20)) expect(crashAt(barrier).some((d) => d.kind === 'line' && d.color === '#c1121c')).toBe(true);
  });
});

describe('the size of the picture', () => {
  /** A search without an end would freeze the page: here it is an error. */
  const watched = (town: Town) => Object.create(town, {
    landNear: { value: (p: { x: number; z: number }, radius: number) => {
      if (!(radius < 1e5)) throw new Error(`looks for things within ${radius} metres`);
      return town.landNear(p, radius);
    } },
  }) as Town;

  it('may be very small', () => {
    const exam = drive(1, { signal: false }, watched(PRACTICE_TOWN));
    for (const width of [598, 232, 130, 115, 90, 40, 8, 1])
      for (const fault of [null, exam.faults[0]]) expect(() => open(exam, fault, [width, Math.round(width / 1.6)]), `${width} pixels`).not.toThrow();
  });

  it('never hides the marks or the place of the fault', () => {
    const exam = drive(2, { look: false, mirror: false });
    expect(exam.faults.length).toBeGreaterThan(3);
    for (const size of [USUAL, [482, 302], [302, 189]] as const)
      for (const fault of exam.faults) {
        const { canvas } = open(exam, fault, size);
        const names = canvas.context.drawn.filter((d) => ['Mirror', 'Signal', 'Shoulder'].includes(d.text));
        expect(names.map((d) => d.text)).toEqual(['Mirror', 'Signal', 'Shoulder']);
        for (const thing of [...names, ring(canvas.context.drawn)]) expect(isIn(thing, size), `${size}: ${thing.text}`).toBe(true);
        // No name lies on another one.
        for (const a of names) for (const b of names) if (a !== b) expect(Math.abs(a.x - b.x) >= 50 || Math.abs(a.y - b.y) >= 20, `${a.text} and ${b.text}`).toBe(true);
      }
  });
});

it('shows an early look together with the right places, and gives it up before them', () => {
  const link = AVENUE_TOWN.network.links.find((l) => l.from.id === 3 && l.to.id === 0)!;
  const exit = exitsOf(link).find((e) => turnInto(link, e) === 'right')!;
  const end = link.path.length - link.to.reach;
  /** Drives along the avenue, looks into the mirror so many metres before the junction, and turns right. */
  const look = (metres: number) => {
    const way = new Path([lanePoint(link, end - 230), ...curve(link, exit), lanePoint(exit, exit.from.reach + 30)]);
    const exam = new Exam('free', undefined, undefined, AVENUE_TOWN);
    for (let s = 0; s < way.length; s += 10 * DT)
      exam.update(DT, { ...way.pose(s), speed: 10, steer: 0, reverse: false }, { ...QUIET, signal: 1, mirror: Math.abs(230 - s - metres) < 2, look: s > 215 && s < 225 ? 1 : 0 });
    return { exam, fault: exam.faults.find((f) => f.id === 'mirrorEarly')! };
  };
  for (const [metres, size, isShown] of [[120, USUAL, true], [220, USUAL, true], [220, [302, 189], false]] as const) {
    const { exam, fault } = look(metres);
    const { drawn } = open(exam, fault, size).canvas.context;
    const points = drawn.filter((d) => d.kind === 'circle' && Math.abs(d.radius - 5) < 0.01);
    const where = `${metres} metres, ${size}`;
    expect(points.map((p) => p.color), where).toEqual(['#1b7a3d', '#1b7a3d', '#1b7a3d', '#8a5a00']);
    expect(points.slice(0, 3).every((p) => isIn(p, size)), where).toBe(true);
    expect(isIn(points[3], size), where).toBe(isShown);
    // The name points to it even then.
    expect(isIn(drawn.find((d) => d.text === 'Your look')!, size), where).toBe(true);
  }
});

it('finds a place for each step before a turn, also on short roads', () => {
  let short = 0;
  for (const town of [PRACTICE_TOWN, frankfurt()])
    for (const link of town.network.links) {
      if (link.closed || link.arrival.control === 'bend' || !exitsOf(link).some((exit) => turnInto(link, exit) !== 'straight')) continue;
      const [start, end] = [link.from.reach, link.path.length - link.to.reach];
      if (end - start < 60) short++;
      const places = stepsOn(link).map((s) => s.along);
      expect(places[0]).toBeGreaterThan(start);
      expect(places[1]).toBeGreaterThan(places[0]);
      expect(places[2]).toBeGreaterThan(places[1]);
      expect(places[2]).toBeLessThan(end);
      const place = { ...link.path.pose(end), time: 0, speed: 5, limit: 30, link };
      expect(stepsBefore({ id: 'mirror', serious: false, weight: 1, time: 0, de: '', en: '', place }).map((m) => m.text)).toEqual(['Mirror', 'Signal', 'Shoulder']);
    }
  expect(short).toBeGreaterThan(2000);
});

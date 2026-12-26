import { describe, expect, it } from 'vitest';
import { overlap, type CarState } from '../src/core/car';
import { adviceFor, Exam, startIn, type Advice, type Driver, type Side } from '../src/core/exam';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { exitsByLane, laneInto, turnInto, type Link, type Turn } from '../src/core/town';
import { Traffic, type TrafficCar } from '../src/core/traffic';
import { AVENUE_TOWN as town } from './helpers/avenueTown';
import { driveExam, QUIET, type Habits, SHORT } from './helpers/robot';

const DT = 1 / 60;
const { network } = town;
const link = (from: number, to: number) => network.links.find((l) => l.from.id === from && l.to.id === to)!;
const turns = (l: Link, lane: number) => exitsByLane(l)[lane].map((exit) => turnInto(l, exit)).sort();
const SOUTH = link(3, 0);

describe('lanes and their directions', () => {
  it('right lane: straight on and right, left lane: straight on and left', () => {
    expect(SOUTH.lanes).toEqual([5.25, 1.75]);
    expect(turns(SOUTH, 0)).toEqual(['right', 'straight']);
    expect(turns(SOUTH, 1)).toEqual(['left', 'straight']);
  });
  it('a lane that ends behind the junction is only for turning', () => {
    // At junction 2, the avenue goes on with one lane.
    expect(turns(link(0, 2), 0)).toEqual(['right', 'straight']);
    expect(turns(link(0, 2), 1)).toEqual(['left']);
  });
  it('one turns from the right lane into the right one and from the left lane into the left one', () => {
    const exit = (turn: Turn) => exitsByLane(SOUTH).flat().find((e) => turnInto(SOUTH, e) === turn)!;
    expect(laneInto(SOUTH, 0, exit('right'))).toBe(0);
    expect(laneInto(SOUTH, 1, exit('left'))).toBe(1);
    expect([0, 1].map((lane) => laneInto(SOUTH, lane, exit('straight')))).toEqual([0, 1]);
  });
  it('gives every exit at least one lane', () => {
    for (const l of network.links) if (!l.closed && l.lanes.length > 1) expect(new Set(exitsByLane(l).flat()).size, `${l.id}`).toBe(l.to.arms.filter((a) => a.out.road !== l.road && !a.out.closed).length);
  });
});

/** Drives along the avenue to the north and changes the lane after 60 metres. */
function change(from: number, to: number, driver: (t: number) => Partial<Driver>, others: Partial<TrafficCar>[] = []) {
  const exam = new Exam('free', seeded(1), undefined, town);
  const speed = 10;
  const cars = others.map((o) => ({ speed, ...o })) as TrafficCar[];
  for (let t = 0; t < 14; t += DT) {
    const s = 40 + t * speed;
    // The change begins after six seconds and takes three.
    const share = Math.min(1, Math.max(0, (t - 6) / 3));
    const right = SOUTH.lanes[from] + (SOUTH.lanes[to] - SOUTH.lanes[from]) * share;
    const place = SOUTH.path.beside(s, right);
    const car: CarState = { ...place, speed, steer: 0, reverse: false };
    const here = cars.map((c) => ({ ...c, ...SOUTH.path.beside(s + (c as unknown as { ahead: number }).ahead + (c.speed - speed) * (t - 7), SOUTH.lanes[to]) })) as TrafficCar[];
    exam.update(DT, car, { ...QUIET, ...driver(t) }, { cars: here });
  }
  return exam.faults.map((f) => f.id);
}
const during = (t: number, from: number, to: number) => t > from && t < to;

describe('changing the lane', () => {
  for (const [from, to, side] of [[0, 1, -1], [1, 0, 1]] as const) {
    const name = side < 0 ? 'to the left' : 'to the right';
    const good = (t: number): Partial<Driver> => ({ mirror: during(t, 3, 4), signal: during(t, 4, 9) ? side : 0, look: during(t, 5, 6) ? side : 0 });
    it(`${name}: mirror, signal, shoulder is right`, () => expect(change(from, to, good)).toEqual([]));
    it(`${name}: without signal`, () => expect(change(from, to, (t) => ({ ...good(t), signal: 0 }))).toEqual(['laneSignal']));
    it(`${name}: with the wrong signal`, () => expect(change(from, to, (t) => ({ ...good(t), signal: -side as Side }))).toEqual(['laneSignal']));
    it(`${name}: without mirror`, () => expect(change(from, to, (t) => ({ ...good(t), mirror: false }))).toEqual(['laneMirror']));
    it(`${name}: without or with the wrong shoulder check`, () => {
      expect(change(from, to, (t) => ({ ...good(t), look: 0 }))).toEqual(['laneShoulder']);
      expect(change(from, to, (t) => ({ ...good(t), look: during(t, 5, 6) ? (-side as Side) : 0 }))).toEqual(['laneShoulder']);
    });
    it(`${name}: into a gap that is too small is a serious fault`, () => {
      const with_ = (ahead: number, speed = 10) => change(from, to, good, [{ ahead, speed } as unknown as Partial<TrafficCar>]);
      expect(with_(-5)).toEqual(['laneCut']);
      expect(with_(-14, 18)).toEqual(['laneCut']);
      expect(with_(-14)).toEqual([]);
      expect(with_(-60, 14)).toEqual([]);
    });
  }
  it('driving between the lanes is a fault, staying in one is not', () => {
    const drive = (right: number) => {
      const exam = new Exam('free', seeded(1), undefined, town);
      for (let t = 0; t < 8; t += DT) exam.update(DT, { ...SOUTH.path.beside(40 + t * 10, right), speed: 10, steer: 0, reverse: false }, QUIET);
      return exam.faults.map((f) => f.id);
    };
    expect(drive(3.5)).toEqual(['betweenLanes']);
    expect(drive(5.25)).toEqual([]);
    expect(drive(1.75)).toEqual([]);
    expect(drive(-1.75)).toContain('wrongSide');
  });
});

describe('two lanes with traffic', () => {
  const town_ = town;
  for (const seed of [1, 2, 3])
    it(`no crashes and no jams (${seed})`, () => {
      const traffic = new Traffic(seeded(seed), undefined, 1, undefined, town_);
      const still = traffic.cars.map(() => 0);
      let beside = 0;
      for (let t = 0; t < 600; t += DT) {
        traffic.update(DT, t, null);
        traffic.cars.forEach((car, n) => {
          const where = `car ${n} at ${t.toFixed(1)} near ${car.x.toFixed()}, ${car.z.toFixed()}`;
          still[n] = car.speed < 0.1 ? still[n] + DT : 0;
          if (still[n] > 75) throw new Error(`jam: ${where}`);
          if (!network.onRoad(car)) throw new Error(`off the road: ${where}`);
          traffic.cars.forEach((o, m) => {
            if (m <= n) return;
            if (overlap(car, o)) throw new Error(`crash: ${where}`);
            const apart = Math.hypot(o.x - car.x, o.z - car.z);
            const ahead = Math.abs((o.x - car.x) * Math.sin(car.heading) - (o.z - car.z) * Math.cos(car.heading));
            if (apart < 30 && Math.abs(Math.sqrt(apart ** 2 - ahead ** 2) - 3.5) < 0.3 && Math.cos(o.heading - car.heading) > 0.99) beside++;
          });
        });
      }
      // Cars really use both lanes next to each other.
      expect(beside).toBeGreaterThan(20);
    });

  const drive = (seed: number, habits: Partial<Habits> = {}, watch?: (exam: Exam) => void) => {
    const exam = new Exam('exam', seeded(seed), undefined, town, SHORT);
    watch?.(exam);
    return driveExam(exam, habits, new Traffic(seeded(seed + 100), startIn(town), 1, undefined, town), new Pedestrians(seeded(seed), town), undefined, 900, town);
  };
  it('lets a careful driver pass, who really changes lanes', () => {
    let changes = 0;
    for (let seed = 0; seed < 14; seed++) {
      const exam = drive(seed, {}, (e) => {
        const isReady = e.laneChange.isReady.bind(e.laneChange);
        e.laneChange.isReady = (...a) => (a[2] === 0 && changes++, isReady(...a));
      });
      expect({ seed, faults: exam.faults.map((f) => f.id), finished: exam.finished }).toEqual({ seed, faults: [], finished: true });
    }
    expect(changes).toBeGreaterThan(15);
  });
  it('finds the faults of careless drivers', () => {
    const faults = (habits: Partial<Habits>) => new Set(Array.from({ length: 10 }, (_, seed) => drive(seed, habits).faults.map((f) => f.id)).flat());
    expect(faults({ look: false })).toContain('laneShoulder');
    expect(faults({ mirror: false })).toContain('laneMirror');
    expect(faults({ signal: false })).toContain('laneSignal');
  });

  it('leads into the right lane with its hints', () => {
    const given = new Set<Advice>();
    for (let seed = 0; seed < 14; seed++)
      drive(seed, {}, (exam) => {
        const update = exam.update.bind(exam);
        exam.update = (dt, car, driver, others) => {
          const advice = adviceFor(exam, car, { ...driver, look: 0, mirror: false }, undefined, others?.cars);
          if (advice) given.add(advice);
          update(dt, car, driver, others);
        };
      });
    for (const advice of ['changeLeft', 'changeRight', 'signalLeft', 'signalRight', 'lookLeft', 'mirror'] as const) expect(given).toContain(advice);
  });
});

it('credits only the shoulder when both gaze controls are held throughout a lane change', () => {
  expect(change(0, 1, () => ({ signal: -1, look: -1, mirror: true }))).toEqual(['laneMirror']);
});

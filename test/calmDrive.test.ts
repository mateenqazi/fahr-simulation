import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Exam } from '../src/core/exam';
import { seeded } from '../src/core/random';
import { lanePoint, PRACTICE_TOWN, Town, type Link } from '../src/core/town';
import { approachOn, approachOf, mayEnter, Traffic, TrafficCar } from '../src/core/traffic';
import { addMarkings } from '../src/render/town/markings';
import type { Part } from '../src/render/town/part';
import { AVENUE_TOWN } from './helpers/avenueTown';
import { frankfurt } from './helpers/city';
import { linkTo } from './helpers/places';
import { QUIET } from './helpers/robot';

const DT = 1 / 60;
const { network } = PRACTICE_TOWN;
const longest = (links: readonly Link[]) => [...links].filter((l) => !l.closed).sort((a, b) => b.path.length - a.path.length)[0];
const make = (link: Link, s: number, model: 'hatchback' | 'cyclist' = 'hatchback', net = network) => new TrafficCar(model, net, link, s, 0.95, seeded(1));

describe('other drivers', () => {
  it('brake softly for somebody who is slow on a fast road', () => {
    const town = frankfurt('Gallus');
    // A single Frankfurt road can have several limits. The whole approach must allow 70 km/h.
    const link = longest(town.network.links.filter((l) => l.lanes.length === 1 && l.limits[0][1] === 70 && (l.limits[1]?.[0] ?? l.path.length) > l.from.reach + 150));
    const car = make(link, 5, 'hatchback', town.network);
    expect(town.network.limitAt(car)).toBe(70);
    car.speed = 18;
    const slow = { ...link.path.beside(link.from.reach + 110, link.lanes[0]), speed: 3 };
    let hardest = 0;
    // Others close the last metres slowly, as people do.
    for (let t = 0; t < 20; t += DT) {
      const before = car.speed;
      car.update(DT, [slow], () => 'go', Infinity, false);
      hardest = Math.max(hardest, (before - car.speed) / DT);
      const p = link.path.project(slow);
      Object.assign(slow, link.path.beside(p.along + slow.speed * DT, link.lanes[0]));
    }
    expect(car.speed).toBeCloseTo(3, 0);
    expect(hardest).toBeLessThan(4.5);
  });

  const withCyclist = (oncoming: boolean) => {
    const link = linkTo(1, 2, 0);
    const back = link.road.links[link === link.road.links[0] ? 1 : 0];
    const [car, cyclist] = [make(link, 4), make(link, 14, 'cyclist')];
    const other = make(back, back.path.length - 60);
    [car.speed, cyclist.speed] = [5, 2];
    let [closest, passed] = [Infinity, false];
    for (let t = 0; t < 30 && !passed && car.here.link === link; t += DT) {
      // The cyclist is slow, so that this road is long enough.
      cyclist.speed = Math.min(cyclist.speed, 2);
      if (oncoming) other.speed = Math.min(other.speed, 0.5);
      const all = oncoming ? [car, cyclist, other] : [car, cyclist];
      for (const c of all) c.update(DT, all.filter((o) => o !== c), () => 'wait', Infinity, false);
      const along = (c: TrafficCar) => link.path.project(c);
      if (Math.abs(along(car).along - along(cyclist).along) < 2) closest = Math.min(closest, along(cyclist).right - along(car).right - 0.9 - 0.3);
      passed = along(car).along > along(cyclist).along + 4;
    }
    return { closest, passed };
  };
  it('pass a cyclist with 1.5 metres of space, but not when somebody comes', () => {
    const free = withCyclist(false);
    expect(free.passed).toBe(true);
    expect(free.closest).toBeGreaterThan(1.45);
    expect(withCyclist(true).passed).toBe(false);
  });

  it('wait inside the junction to turn left, and are out of it before the others get green', () => {
    let held = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const traffic = new Traffic(seeded(seed), undefined, 1, 14);
      const since = new Map<TrafficCar, number>();
      for (let t = 0; t < 300; t += DT) {
        traffic.update(DT, t, null);
        for (const c of traffic.cars) {
          if (!c.isHolding || !c.isInJunction || c.speed > 0.2) {
            since.delete(c);
            continue;
          }
          if (!since.has(c)) held++;
          since.set(c, (since.get(c) ?? 0) + DT);
          // Green and yellow together last 11 seconds.
          expect(since.get(c)).toBeLessThan(12);
        }
      }
    }
    expect(held).toBeGreaterThan(3);
  });

  it('drive on while the learner stands before their way', () => {
    // The learner comes from the stop sign in the west and has rolled a little over the line.
    const arrived = linkTo(1, 2, 1);
    const main = linkTo(1, 2, 0);
    const learner = (x: number, speed: number) => approachOf({ x, z: 202, heading: Math.PI / 2, speed, steer: 0, reverse: false }, 0, network)!;
    const me = { ...approachOn(main, { ...lanePoint(main, 60), speed: 8, steer: 0, reverse: false }, 0, 10)!, entered: false };
    expect(learner(90.5, 0).arrival).toBe(arrived.arrival);
    expect(learner(90.5, 0).entered).toBe(true);
    expect(mayEnter(me, [learner(90.5, 0)], [], 0, 0)).toBe('go');
    expect(mayEnter(me, [learner(97, 5)], [], 0, 0)).toBe('closed');
  });

  it('do not take the signal for another lane for a turn', () => {
    const link = AVENUE_TOWN.network.links.find((l) => l.lanes.length > 1 && l.arrival.control === 'light')!;
    const at = (lane: number, signal: number) => approachOn(link, { ...lanePoint(link, 60, lane), speed: 10, steer: 0, reverse: false }, signal, 80)!.turn;
    expect(at(1, 1)).toBe('straight');
    expect(at(0, -1)).toBe('straight');
    expect(at(0, 1)).toBe('right');
  });
});

describe('the examiner', () => {
  const link = linkTo(1, 2, 0);
  /** Metres before the junction at which the direction comes at this speed */
  const saidAt = (speed: number) => {
    const exam = new Exam('exam', seeded(1));
    const on = exam.plan!.link;
    for (let s = on.from.reach; s < on.path.length; s += speed * DT) {
      exam.update(DT, { ...lanePoint(on, s), speed, steer: 0, reverse: false }, QUIET);
      if (exam.time > 3.1 && exam.plan?.announced) return exam.metresToPlan({ ...lanePoint(on, s), speed, steer: 0, reverse: false })!;
    }
    return 0;
  };
  it('speaks earlier when the car is faster', () => {
    expect(link.path.length).toBeGreaterThan(90);
    const town = frankfurt('Gallus');
    const road = longest(town.network.links.filter((l) => l.lanes.length === 1 && l.arrival.control !== 'bend' && l.road.limit === 50));
    const said = (speed: number) => {
      const from = road.path.length - 700;
      const exam = new Exam('exam', seeded(1), undefined, town, { start: { ...lanePoint(road, from), link: road } });
      for (let s = from; s < road.path.length; s += speed * DT) {
        const car = { ...lanePoint(road, s), speed, steer: 0, reverse: false };
        exam.update(DT, car, QUIET);
        if (exam.plan?.announced) return { metres: exam.metresToPlan(car)!, words: exam.speech.map((x) => x.en) };
      }
      throw new Error('no direction');
    };
    expect(said(14).metres / 14).toBeGreaterThan(9.5);
    expect(said(5).metres).toBeCloseTo(70, 0);
    // On such a long road, the examiner says once that the drive goes on.
    expect(road.path.length).toBeGreaterThan(800);
    expect(said(14).words.filter((w) => w.includes('stay on this road'))).toHaveLength(1);
    expect(saidAt(4)).toBeLessThan(71);
  });

  it('chooses many different ways for the same start', () => {
    for (const name of ['Bornheim', 'Gallus']) {
      const town = frankfurt(name);
      const ways = Array.from({ length: 20 }, (_, n) => new Exam('exam', seeded(n * 991 + 3), undefined, town).route);
      expect(new Set(ways).size, name).toBe(20);
    }
    const exam = new Exam('exam', seeded(1), undefined, frankfurt('Gallus'));
    expect(exam.route).not.toBe('');
    expect(new Exam('exam', seeded(1), undefined, frankfurt('Gallus')).route).toBe(exam.route);
  });
});

describe('a long street', () => {
  it('has its lines in the square where they are, each one once', () => {
    const town = frankfurt('Gallus');
    const road = [...town.network.roads].filter((r) => r.links[0].lanes.length === 1 && !r.plain && !r.oneway).sort((a, b) => b.path.length - a.path.length)[0];
    expect(road.path.length).toBeGreaterThan(900);
    const linesOf = (owns?: Part['owns']) => {
      const group = new THREE.Group();
      addMarkings(group, { town, nodes: [], roads: [road], crossings: [], owns } as unknown as Part);
      const mesh = group.children[0] as THREE.InstancedMesh;
      return Array.from({ length: mesh.count }, (_, n) => {
        const m = new THREE.Matrix4();
        mesh.getMatrixAt(n, m);
        return `${m.elements[12].toFixed(2)} ${m.elements[14].toFixed(2)}`;
      });
    };
    const key = (metres: number) => Math.floor(metres / 250);
    const pieces = Array.from({ length: key(road.path.length) + 1 }, (_, k) => linesOf((_r, metres) => key(metres) === k));
    expect(pieces.length).toBeGreaterThan(3);
    expect(pieces.flat().sort()).toEqual(linesOf().sort());
  });
});

describe('houses without connection', () => {
  it('are asked for again, and come when the connection is back', async () => {
    let isOnline = false;
    const town = new Town({
      name: 'x', network, buildings: [], crossings: [], start: { from: 0, to: network.links.find((l) => l.from.id === 0)!.to.id, along: 20 },
      squares: { size: 200, has: () => true, load: async () => {
        if (!isOnline) throw new Error('offline');
        return { blocks: [], trees: [{ x: 1, z: 1 }] };
      } },
    });
    await town.loadAround({ x: 100, z: 100 }, 50);
    expect(town.hasMissing).toBe(true);
    const empty = [...town.loaded.values()][0];
    expect(empty.trees).toHaveLength(0);
    isOnline = true;
    await town.loadAround({ x: 100, z: 100 }, 50);
    expect(town.hasMissing).toBe(false);
    expect(town.loaded.get(empty.key)!.trees).toHaveLength(1);
  });
});

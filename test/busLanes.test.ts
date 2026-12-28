import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { overlap, type CarState } from '../src/core/car';
import { adviceFor, Exam, routeAhead, startIn, type Driver } from '../src/core/exam';
import { explain } from '../src/core/exam/explain';
import { seeded } from '../src/core/random';
import { RouteGuide } from '../src/core/routing';
import { siteOn, TASK_IDS } from '../src/core/exam/tasks';
import { busLaneOf, CROSS_BUS_LANE, createCity, exitsByLane, exitsOf, hasGreenArrow, isBusOnly, laneAt, laneInto, lanePoint, lanesFor, mayStopAtKerb, spotAt, turnInto, type BusLaneFile, type Link } from '../src/core/town';
import { Traffic } from '../src/core/traffic';
import { TrafficCar } from '../src/core/traffic/TrafficCar';
import { busLaneOfTags } from '../tools/busLanes';
import { frankfurt } from './helpers/city';
import { driveExam, DT, QUIET } from './helpers/robot';

const file: BusLaneFile = JSON.parse(readFileSync('public/maps/frankfurt/buslanes.json', 'utf8'));
const town = frankfurt();
const { network } = town;
const lanes = Object.keys(file.lanes).map((id) => network.links[Number(id)]);
const named = (name: string, has: 'right' | 'none') => lanes.find((l) => l.road.name === name && exitsOf(l).some((e) => turnInto(l, e) === 'right') === (has === 'right'))!;
/** Nearly 500 m long, with a light and a turn to the right at its end */
const GINNHEIM = named('Ginnheimer Landstraße', 'right');
const MARBACHWEG = named('Marbachweg', 'right');
const on = (link: Link, along: number, lane: number, speed = 8): CarState => ({ ...lanePoint(link, along, lane), speed, steer: 0, reverse: false });

describe('the tags of a bus lane', () => {
  it('are read as they are written', () => {
    expect(busLaneOfTags({ oneway: 'yes', 'bus:lanes': 'yes|designated', 'cycleway:right': 'share_busway' }, 'forward')).toEqual({ taxi: false, bicycle: true });
    expect(busLaneOfTags({ oneway: 'yes', 'psv:lanes': 'yes|yes|designated' }, 'forward')).toEqual({ taxi: true, bicycle: false });
    expect(busLaneOfTags({ 'lanes:bus:backward': '1' }, 'backward')).toEqual({ taxi: false, bicycle: false });
    expect(busLaneOfTags({ 'lanes:bus:backward': '1' }, 'forward')).toBeNull();
    expect(busLaneOfTags({ oneway: 'yes', 'bus:lanes:conditional': 'yes|yes|designated @ Mo-Sa 06:00-10:00' }, 'forward')).toEqual({ taxi: false, bicycle: false, hours: 'Mo-Sa 06:00-10:00' });
  });

  it('are not taken for one where there is none', () => {
    // Buses may use these lanes, too, but they are not only for them.
    expect(busLaneOfTags({ oneway: 'yes', 'bus:lanes': 'yes|yes|no' }, 'forward')).toBeNull();
    // Zeichen 237, a cycle lane that buses may use
    expect(busLaneOfTags({ oneway: 'yes', 'cycleway:right': 'lane', 'bicycle:lanes': '|designated', 'bus:lanes': 'yes|designated' }, 'forward')).toBeNull();
    // Beside the tram in the middle of the road, and left of a lane for turning right
    expect(busLaneOfTags({ oneway: 'yes', 'psv:lanes': 'designated|yes|yes' }, 'forward')).toBe('middle');
    expect(busLaneOfTags({ oneway: 'yes', 'psv:lanes': 'yes|designated|yes' }, 'forward')).toBe('middle');
  });
});

describe('the bus lanes of Frankfurt', () => {
  it('lie only where the road of the game has two lanes, and are counted', () => {
    expect(file.roads).toBe(network.roads.length);
    expect(lanes.length).toBe(file.count.matched);
    expect(lanes.length).toBeGreaterThanOrEqual(10);
    expect(file.count.waysMatched + file.count.waysTooNarrow + file.count.waysTooShort + file.count.waysUnmatched).toBe(file.count.waysInSource);
    for (const link of lanes) {
      const lane = busLaneOf(link)!;
      expect(link.lanes.length).toBe(2);
      expect(link.closed).toBe(false);
      expect(lane.to - lane.from).toBeGreaterThanOrEqual(40);
      expect(lane.open).toBeGreaterThanOrEqual(lane.from);
      // The plate below the sign shows these hours.
      if (lane.hours) expect(lane.hours).toBe('Mo-Sa 06:00-10:00');
    }
  });

  it('belong only to this map', () => {
    const streets = JSON.parse(readFileSync('public/maps/frankfurt/streets.json', 'utf8'));
    const other = createCity({ streets, land: [], buslanes: { ...file, roads: 3 }, square: async () => ({ blocks: [], trees: [] }) }, 'Innenstadt');
    expect(other.network.links.some((l) => busLaneOf(l))).toBe(false);
  });

  it('leave a legal way for cars to every exit', () => {
    for (const link of lanes) for (const exit of exitsOf(link)) {
      const [lane, ...more] = lanesFor(link, exit);
      expect(more).toEqual([]);
      const isRight = link.arrival.control !== 'bend' && turnInto(link, exit) === 'right';
      expect(lane, `${link.road.name} ${link.id}`).toBe(isRight && exitsOf(link).length > 1 ? 0 : 1);
      if (!lane) expect(link.path.length - link.to.reach - busLaneOf(link)!.open).toBeGreaterThanOrEqual(CROSS_BUS_LANE - 0.1);
    }
    for (const link of network.links) for (const exit of link.closed ? [] : exitsOf(link)) if (busLaneOf(exit)) for (const k of link.lanes.keys()) expect(laneInto(link, k, exit)).toBe(1);
  });

  it('are no place to stop, to begin or for an exercise', () => {
    for (const link of lanes) {
      expect(mayStopAtKerb(link)).toBe(false);
      for (const id of TASK_IDS) expect(siteOn(town, id, link)).toBeNull();
      const { from, open } = busLaneOf(link)!;
      const p = lanePoint(link, (from + open) / 2, 0);
      expect(laneAt(link, link.path.project(spotAt(town, p, p.heading)!).right)).toBe(1);
    }
  });

  it('has the green arrows for bicycles at lights with a turn to the right', () => {
    expect(file.arrows.length).toBe(file.count.greenArrows);
    for (const id of file.arrows) {
      const link = network.links[id];
      expect(hasGreenArrow(link)).toBe(true);
      expect(link.arrival.control).toBe('light');
      expect(exitsOf(link).some((e) => turnInto(link, e) === 'right')).toBe(true);
    }
  });
});

describe('the learner', () => {
  const { from, open } = busLaneOf(GINNHEIM)!;
  /** The faults after some seconds on this line */
  const drive = (link: Link, start: number, lane: number, seconds: number, driver: Partial<Driver> = {}) => {
    const exam = new Exam('free', seeded(1), undefined, town);
    for (let t = 0; t < seconds; t += DT) exam.update(DT, on(link, start + t * 8, lane), { ...QUIET, ...driver });
    return exam.faults.filter((f) => f.id === 'busLane');
  };

  it('does not drive along in a bus lane', () => {
    const [fault] = drive(GINNHEIM, from + 60, 0, 5);
    expect(fault).toMatchObject({ de: 'Auf dem Busfahrstreifen gefahren', serious: false });
    expect(explain(fault).happened).toContain('bus lane');
    expect(drive(GINNHEIM, from + 60, 1, 5)).toEqual([]);
    expect(drive(GINNHEIM, from + 60, 0, 2.5)).toEqual([]);
    // Just turned into the road
    expect(drive(GINNHEIM, from - 5, 0, 4)).toEqual([]);
  });

  it('crosses it before a right turn', () => {
    expect(drive(MARBACHWEG, busLaneOf(MARBACHWEG)!.open - 5, 0, 4, { signal: 1 })).toEqual([]);
  });

  it('is told to leave it, and the way on the map never leads along it', () => {
    const exam = new Exam('training', seeded(1), undefined, town, { start: { ...lanePoint(GINNHEIM, from + 100, 0), link: GINNHEIM } });
    const car = on(GINNHEIM, from + 100, 0);
    exam.update(DT, car, QUIET);
    expect(['mirror', 'signalLeft', 'lookLeft', 'changeLeft']).toContain(adviceFor(exam, car, QUIET));
    for (const exit of exitsOf(GINNHEIM)) {
      const way = routeAhead(network, on(GINNHEIM, from + 100, 1), { link: GINNHEIM, exit, turn: turnInto(GINNHEIM, exit), announced: true });
      for (const p of way.slice(1)) {
        const { along, right, far } = GINNHEIM.path.project(p);
        if (far < GINNHEIM.road.half && along < open - 1) expect(laneAt(GINNHEIM, right)).toBe(1);
      }
    }
  });

  // The robot drives like a person: into the road, along the bus lane and out of it to every side.
  for (const [n, link] of lanes.entries())
    it(`passes along the bus lane in ${link.road.name} (${link.id})`, () => {
      for (const exit of exitsOf(link)) {
        const before = link.from.arms.map((a) => a.in).find((l) => !l.closed && l !== link && exitsOf(l).includes(link) && l.path.length - l.from.reach - l.to.reach > 40);
        const first = before ?? link;
        const start = { ...lanePoint(first, first.path.length - first.to.reach - 35, lanesFor(first, before ? link : exit)[0]), link: first };
        const route = before ? [before, link, exit] : [link, exit];
        const exam = new Exam('training', seeded(n), undefined, town, { start: before ? start : { ...lanePoint(link, link.from.reach + 6, 1), link }, guide: () => new RouteGuide(route), atEnd: 'repeat' });
        const traffic = new Traffic(seeded(n + 40), startIn(town, exam.startSpot), 1, 12, town);
        driveExam(exam, {}, traffic, undefined, undefined, 300, town);
        expect({ exit: exit.id, result: exam.result, faults: exam.faults.map((f) => `${f.id} ${f.place.link.id}`) }).toEqual({ exit: exit.id, result: 'trained', faults: [] });
      }
    });
});

describe('the traffic', () => {
  const usesIt = (car: TrafficCar, link: Link) => car.model === 'bus' || car.model === 'cyclist' || (car.isTaxi && busLaneOf(link)!.taxi);

  it('keeps out of the bus lane, crosses it to turn right, and does not stop for ever', () => {
    const seen = { beside: 0, right: 0, bus: 0 };
    for (const [n, link] of [GINNHEIM, MARBACHWEG].entries()) for (const seed of [1, 2, 3]) {
      const traffic = new Traffic(seeded(seed), undefined, 1, 0, town);
      // Somebody beside the road; otherwise all cars would go to the start of the town.
      const watcher = { car: { ...link.path.beside(link.path.length / 2, 60), speed: 0, steer: 0, reverse: false }, signal: 0 };
      const add = (s: number, lane: number, model: 'hatchback' | 'bus') => traffic.cars.push(new TrafficCar(model, network, link, s, 0.95, seeded(seed * 9 + s + n), 1, lane));
      for (let s = 20; s < 250; s += 22) add(s, 1, 'hatchback');
      add(60, 0, 'bus');
      const [bus, turned] = [traffic.cars[traffic.cars.length - 1], new Set<TrafficCar>()];
      const [still, stood] = [new Map<TrafficCar, number>(), new Map<TrafficCar, number>()];
      for (let t = 0; t < 150; t += DT) {
        traffic.update(DT, t, watcher);
        for (const car of traffic.cars) {
          const { link: at, inJunction } = car.here;
          still.set(car, car.speed < 0.2 ? (still.get(car) ?? 0) + DT : 0);
          stood.set(car, Math.max(stood.get(car) ?? 0, still.get(car)!));
          if (at !== link || inJunction) continue;
          const { along, right } = link.path.project(car);
          if (laneAt(link, right) === 1) seen.beside++;
          else if (car !== bus) {
            expect(isBusOnly(link, along), `${car.model} at ${along.toFixed(0)}`).toBe(false);
            turned.add(car);
          }
        }
        for (const [k, a] of traffic.cars.entries()) for (const b of traffic.cars.slice(k + 1)) if (Math.hypot(a.x - b.x, a.z - b.z) < 9 && overlap(a, b)) throw new Error(`crash of ${[a, b].map((c) => `${c.model} ${c.here.link.id} ${c.here.inJunction} >${c.onto.link.id} ${c.approach.lane}>${c.approach.into} ${c.speed.toFixed(1)}`).join(' and ')} at ${t.toFixed(1)}`);
        if (bus.here.link === link && laneAt(link, link.path.project(bus).right) === 0) seen.bus++;
      }
      seen.right += turned.size;
      // Nobody waits for longer than some changes of the light.
      expect(Math.max(...stood.values()), `${link.road.name} ${seed}`).toBeLessThan(75);
    }
    expect(seen.right).toBeGreaterThan(3);
    expect(seen.bus).toBeGreaterThan(1000);
  });

  it('begins in the right lane only where it may', () => {
    for (const link of [GINNHEIM, named('Miquelallee', 'none')]) for (let seed = 0; seed < 6; seed++) {
      const { x, z, heading } = lanePoint(link, link.path.length / 2, 1);
      const traffic = new Traffic(seeded(seed), { x: x + 300, z, heading, speed: 0 }, 1, 40, town);
      for (const car of traffic.cars) {
        const at = car.here.link;
        if (!busLaneOf(at) || usesIt(car, at)) continue;
        const { along, right } = at.path.project(car);
        expect(laneAt(at, right) === 0 && isBusOnly(at, along)).toBe(false);
      }
    }
  });

  it('lets taxis into the bus lane only where the map says so', () => {
    const taxis = lanes.find((l) => busLaneOf(l)!.taxi && l.from.arms.some((a) => a.in.lanes.length > 1 && exitsOf(a.in).includes(l) && turnInto(a.in, l) === 'straight'))!;
    const before = taxis.from.arms.map((a) => a.in).find((l) => l.lanes.length > 1 && exitsOf(l).includes(taxis) && turnInto(l, taxis) === 'straight')!;
    expect([laneInto(before, 0, taxis, true), laneInto(before, 0, taxis)]).toEqual([0, 1]);
    expect(exitsByLane(taxis, true)[0].length).toBeGreaterThan(0);
  });
});

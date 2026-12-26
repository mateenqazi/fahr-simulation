import { tracks } from '../src/core/town/transport.json';
import { tramExit, tramStop } from '../src/core/hazards/tram';
import { beforeAll, describe, expect, it } from 'vitest';
import { overlap, type SpecialModel } from '../src/core/car';
import { gripOf } from '../src/core/conditions';
import { Exam, startIn } from '../src/core/exam';
import { Hazards, isNarrowable, tramLinks, type Obstruction } from '../src/core/hazards';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { PRACTICE_TOWN, type Town } from '../src/core/town';
import { Traffic, TrafficCar } from '../src/core/traffic';
import { hears } from '../src/core/traffic/Traffic';
import { frankfurt } from './helpers/city';
import { DT, QUIET } from './helpers/robot';

const SETTINGS = { density: 'normal', hazards: true } as const;
let city: Town;
beforeAll(() => void (city = frankfurt('Bornheim')));

const obstacle = (town: Town, hazards: Hazards): Obstruction => {
  for (const road of town.network.roads) for (const o of hazards.obstructions.on(road)) return o;
  throw new Error('none');
};

describe('obstacles', () => {
  it('are the same for the same seed, stand on one side only, and never at a zebra crossing', () => {
    const [a, b, c] = [5, 5, 6].map((seed) => new Hazards(city, seed, SETTINGS));
    const all = (h: Hazards) => city.network.roads.flatMap((r) => [...h.obstructions.on(r)]);
    expect(all(a).map((o) => [o.link.id, o.from, o.kind])).toEqual(all(b).map((o) => [o.link.id, o.from, o.kind]));
    expect(all(a).map((o) => o.link.id)).not.toEqual(all(c).map((o) => o.link.id));
    expect(new Set(all(a).map((o) => o.kind))).toEqual(new Set(['roadworks', 'delivery', 'narrow']));
    for (const o of all(a)) {
      expect(isNarrowable(city, o.link.road)).toBe(true);
      for (const body of o.bodies) expect(o.link.path.project(body).right).toBeGreaterThan(1);
    }
  });

  it('lets cars from both sides pass one after the other', () => {
    const hazards = new Hazards(PRACTICE_TOWN, 1, { density: 'dense', hazards: true }, { x: -999, z: -999 });
    const o = obstacle(PRACTICE_TOWN, hazards);
    const back = o.link.road.links.find((l) => l !== o.link)!;
    const make = (link: typeof o.link, s: number, seed: number) => {
      const car = new TrafficCar('sedan', PRACTICE_TOWN.network, link, s, 0.95, seeded(seed));
      car.obstructionsOf = hazards.obstructions.of;
      return car;
    };
    const cars = [make(o.link, 4, 1), make(back, 4, 2)];
    let nearest = Infinity;
    let [passed, waited] = [new Set<TrafficCar>(), 0];
    for (let t = 0; t < 45; t += DT) {
      for (const car of cars) {
        car.update(DT, cars.filter((c) => c !== car), () => 'go', Infinity, false);
        if (car.here.link !== (car === cars[0] ? o.link : back)) passed.add(car);
        for (const body of o.bodies) expect(overlap(car, body)).toBe(false);
      }
      if (cars[0].speed < 0.2 && t > 2 && !passed.has(cars[0])) waited += DT;
      nearest = Math.min(nearest, Math.hypot(cars[0].x - cars[1].x, cars[0].z - cars[1].z));
      expect(overlap(cars[0], cars[1])).toBe(false);
    }
    expect(passed.size).toBe(2);
    expect(waited).toBeGreaterThan(0);
  });
});

describe('special traffic', () => {
  const count = (traffic: Traffic, model: SpecialModel) => traffic.cars.filter((c) => c.model === model).length;

  it('has cyclists, buses and trams in the city, and nobody drives into anybody', () => {
    let [stops, slow] = [0, 0];
    for (let seed = 0; seed < 3; seed++) {
      const hazards = new Hazards(city, seed, SETTINGS);
      const traffic = new Traffic(seeded(seed), undefined, 1, 26, city, hazards);
      expect(count(traffic, 'cyclist')).toBeGreaterThan(1);
      expect(count(traffic, 'bus')).toBeGreaterThan(0);
      const hits = new Set<string>();
      let time = 0;
      for (; time < 100; time += 1 / 30) {
        traffic.update(1 / 30, time, null);
        if (Math.round(time * 30) % 10) continue;
        for (const [i, a] of traffic.cars.entries()) {
          if (a.model === 'bus' && a.hasHazardLights) stops++;
          if (a.model === 'cyclist') expect(a.speed).toBeLessThan(5.3);
          for (const b of traffic.cars.slice(i + 1)) if (!a.isInJunction && !b.isInJunction && a.here.link === b.here.link && overlap(a, b)) hits.add(`${a.model}-${b.model}`);
          for (const { body } of hazards.bodiesNear(a, 14)) if (overlap(a, body)) hits.add(`${a.model} obstacle`);
        }
      }
      expect([...hits], String(seed)).toEqual([]);
      slow += traffic.cars.filter((c) => c.speed < 0.1).length / traffic.cars.length;
    }
    expect(stops).toBeGreaterThan(0);
    // The town still moves.
    expect(slow / 3).toBeLessThan(0.7);
  });

  it('keeps tram movements on mapped tracks and stops clear of junctions', () => {
    const lines = tramLinks(city);
    expect(lines.size).toBeGreaterThan(20);
    let named = 0;
    for (const link of lines) {
      expect(tracks.some(t => t.id === link.road.id && t.name === link.road.name)).toBe(true);
      const next = tramExit(link);
      if (next) expect(lines.has(next)).toBe(true);
      const stop = tramStop(link);
      if (!stop) continue;
      expect(stop.name).toBeTruthy();
      expect(stop.along).toBeGreaterThan(link.from.reach + 14);
      expect(stop.along).toBeLessThan(link.path.length - link.to.reach - 14);
      named++;
    }
    expect(named).toBeGreaterThan(20);
  });

  it('sends an ambulance from behind that passes whoever makes way, and blames whoever does not', () => {
    const drive = (aside: boolean) => {
      const start = city.network.links.find((l) => !l.closed && !l.road.oneway && l.lanes.length === 1 && l.path.length > 330 && l.road.limit === 50 && !l.path.bends.some((b) => b.radius < 80))!;
      const hazards = new Hazards(city, 3, { density: 'light', hazards: true }, start.path.pose(150));
      const at = (along: number, right: number) => ({ ...start.path.beside(along, right), speed: 5, steer: 0, reverse: false });
      const exam = new Exam('free', seeded(1), undefined, city, { hazards });
      const traffic = new Traffic(seeded(2), at(150, 2), 1, 2, city, hazards);
      traffic.cars.length = 0;
      let [along, passed] = [150, false];
      for (let t = 0; t < 230 && !passed; t += DT) {
        const siren = traffic.emergency;
        // The driver rolls around the same place until the siren is there.
        const stands = !!siren && aside && hears({ ...at(along, 2) }, siren);
        const car = { ...at(along, stands ? 2.85 : 2), speed: stands ? 0 : siren ? 1.2 : 5 };
        if (siren && !stands) along += car.speed * DT;
        if (along > start.path.length - 30) break;
        traffic.update(DT, t, { car, signal: 0 });
        exam.update(DT, car, QUIET, { cars: traffic.cars });
        if (siren && start.path.project(siren).along > along + 8 && siren.here.link === start) passed = true;
      }
      return { passed, faults: exam.faults.map((f) => f.id).filter((id) => id === 'emergencyBlocked') };
    };
    expect(drive(true)).toEqual({ passed: true, faults: [] });
    expect(drive(false).faults.length).toBeGreaterThan(0);
  });
});

describe('people away from zebra crossings', () => {
  it('cross only when cars can still stop, and cars stop for them', () => {
    const traffic = new Traffic(seeded(1), undefined, 1, 10, PRACTICE_TOWN);
    const people = new Pedestrians(seeded(2), PRACTICE_TOWN, 1, 4);
    expect(people.people.filter((p) => p.isStray).length).toBeGreaterThan(3);
    const crossed = new Set<unknown>();
    for (let t = 0; t < 240; t += 1 / 30) {
      traffic.update(1 / 30, t, null, (car) => people.distanceToStop(car));
      people.update(1 / 30, traffic.cars);
      for (const p of people.people) if (p.isStray && p.isOnRoad) crossed.add(p);
      for (const car of traffic.cars) expect(people.hit(car), `at ${t}`).toBeUndefined();
    }
    expect(crossed.size).toBeGreaterThan(3);
  });
});

describe('faults with others', () => {
  const link = PRACTICE_TOWN.start.link;
  const at = (along: number, right: number, speed: number) => ({ ...link.path.beside(along, right), speed, steer: 0, reverse: false });
  const faults = (right: number, speed: number, cyclistAlong: number) => {
    const hazards = new Hazards(PRACTICE_TOWN, 1, { density: 'light', hazards: false });
    const exam = new Exam('free', seeded(1), undefined, PRACTICE_TOWN, { hazards });
    const cyclist = new TrafficCar('cyclist', PRACTICE_TOWN.network, link, cyclistAlong - link.from.reach, 1, seeded(1));
    for (let t = 0, s = 30; t < 1.2; t += DT, s += speed * DT) exam.update(DT, at(s, right, speed), { ...QUIET }, { cars: [cyclist] });
    return exam.faults.map((f) => f.id);
  };
  it('needs 1.5 metres beside a cyclist', () => {
    expect(faults(2, 10, 36)).toContain('cyclistGap');
    expect(faults(0.3, 10, 36)).toEqual([]);
  });
  it('lets the driver use the left side around an obstacle, but not in front of oncoming cars', () => {
    const hazards = new Hazards(PRACTICE_TOWN, 1, { density: 'dense', hazards: true }, { x: -999, z: -999 });
    const o = obstacle(PRACTICE_TOWN, hazards);
    const around = (left: number, speed: number, oncoming: boolean) => {
      const exam = new Exam('free', seeded(1), undefined, PRACTICE_TOWN, { hazards });
      const back = o.link.road.links.find((l) => l !== o.link)!;
      const other = new TrafficCar('sedan', PRACTICE_TOWN.network, back, back.path.length - o.to - 8 - back.from.reach, 0.95, seeded(1));
      other.speed = 6;
      for (let t = 0, s = o.from - 8; t < 2.6; t += DT, s += speed * DT) exam.update(DT, { ...o.link.path.beside(s, left), speed, steer: 0, reverse: false }, QUIET, { cars: oncoming ? [other] : [] });
      return exam.faults.map((f) => f.id);
    };
    expect(around(-0.6, 3, false)).toEqual([]);
    expect(around(-0.6, 6, true)).toContain('oncoming');
  });
  it('knows where everybody starts', () => expect(gripOf({ daytime: 'day', weather: 'clear' }) + startIn(city).speed).toBe(1));
});

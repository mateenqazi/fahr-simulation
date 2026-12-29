import { beforeAll, describe, expect, it } from 'vitest';
import { CAR, type CarState } from '../src/core/car';
import { adviceFor, Exam } from '../src/core/exam';
import { explain } from '../src/core/exam/explain';
import { tramLinks, tramStop } from '../src/core/hazards/tram';
import { topicFor } from '../src/core/learning/topics';
import { seeded } from '../src/core/random';
import { prepareSession, type Session } from '../src/core/session';
import { PRACTICE_TOWN, type Link, type Town } from '../src/core/town';
import { TrafficCar } from '../src/core/traffic';
import type { Host, Passengers } from '../src/core/transit/Passengers';
import { StopVisit } from '../src/core/transit/StopVisit';
import { Drive } from '../src/app/Drive';
import { topicSession } from '../src/app/training/topics';
import { AVENUE_TOWN } from './helpers/avenueTown';
import { frankfurt, fullFrankfurt } from './helpers/city';
import { DT, QUIET } from './helpers/robot';

const longest = (town: Town, lanes: number, limit: (kmh: number) => boolean) =>
  town.network.links.filter((l) => !l.closed && !l.road.oneway && l.lanes.length === lanes && limit(l.road.limit)).sort((a, b) => b.path.length - a.path.length)[0];
const street = longest(PRACTICE_TOWN, 1, (kmh) => kmh >= 50);
const back = (link: Link) => link.road.links.find((l) => l !== link)!;

/** A car drives at a steady speed along a road where a bus or tram stands or drives. `change` may move the vehicle while time goes on. */
function pass(town: Town, link: Link, o: TrafficCar, { from, to, right, kmh, on = link, passengers, change }: {
  from: number; to: number; right: number; kmh: number | ((along: number, time: number) => number); on?: Link; passengers?: Passengers; change?: (time: number) => void;
}) {
  const exam = new Exam('free', seeded(1), undefined, town);
  for (let along = from, time = 0; along < to && time < 60; time += DT) {
    change?.(time);
    const speed = (typeof kmh === 'number' ? kmh : kmh(along, time)) / 3.6;
    along += speed * DT;
    exam.update(DT, { ...on.path.beside(along, right), speed, steer: 0, reverse: false }, QUIET, { cars: [o], passengers });
  }
  const ids = new Set(['busPass', 'busOvertake', 'busLeave', 'stopPass', 'passengerDanger']);
  return exam.faults.filter((f) => ids.has(f.id));
}
const idsOf = (faults: { id: string }[]) => faults.map((f) => f.id);
const standing = (model: 'bus' | 'tram', town: Town, link: Link, along: number, phase: StopVisit['phase'] = 'boarding') => {
  const o = new TrafficCar(model, town.network, link, along - link.from.reach, 0.95, seeded(1), 1, model === 'tram' ? link.lanes.length - 1 : 0);
  o.speed = 0;
  o.visit = new StopVisit({ off: 1, on: 1, slow: false }, 2);
  o.visit.phase = phase;
  o.visit.open = phase === 'ready' ? 0 : 1;
  return o;
};
const middle = street.path.length / 2;

describe('a bus with hazard lights at its stop (section 20 (4) StVO)', () => {
  const bus = () => standing('bus', PRACTICE_TOWN, street, middle);
  it('is passed at walking pace, from both sides', () => {
    expect(bus().hasHazardLights).toBe(true);
    const scene = { from: 8, to: street.path.length - 8, right: -1.5 };
    expect(idsOf(pass(PRACTICE_TOWN, street, bus(), { ...scene, kmh: 30 }))).toEqual(['busPass']);
    expect(pass(PRACTICE_TOWN, street, bus(), { ...scene, kmh: 10 })).toEqual([]);
    const slow = (along: number) => (Math.abs(along - middle) < 12 ? 9 : 30);
    expect(pass(PRACTICE_TOWN, street, bus(), { ...scene, kmh: slow })).toEqual([]);
    const oncoming = { ...scene, right: 2, on: back(street) };
    expect(idsOf(pass(PRACTICE_TOWN, street, bus(), { ...oncoming, kmh: 30 }))).toEqual(['busPass']);
    expect(pass(PRACTICE_TOWN, street, bus(), { ...oncoming, kmh: 10 })).toEqual([]);
  });
  it('counts once for each stop, with what was there and what was expected', () => {
    const [fault] = pass(PRACTICE_TOWN, street, bus(), { from: 8, to: street.path.length - 8, right: -1.5, kmh: 40 });
    expect(fault.note).toContain('on your side of the road. Walking pace was expected');
    expect(explain(fault).happened).toMatch(/km\/h\. The bus stood at its stop with hazard lights/);
    expect(topicFor(fault.id)).toBe('bus');
  });
  it('is no fault when the lights came on too late to react', () => {
    const o = bus();
    o.visit = null;
    const change = (time: number) => {
      // The car is right behind the bus when it begins.
      if (time > 0.1 && !o.visit) o.visit = standing('bus', PRACTICE_TOWN, street, middle).visit;
    };
    expect(pass(PRACTICE_TOWN, street, o, { from: middle - 9, to: middle + 20, right: -1.5, kmh: 45, change })).toEqual([]);
  });
  it('asks for nothing without hazard lights', () => {
    const quiet = longest(PRACTICE_TOWN, 1, (kmh) => kmh < 50);
    const o = standing('bus', PRACTICE_TOWN, quiet, quiet.path.length / 2);
    expect(o.hasHazardLights).toBe(false);
    expect(pass(PRACTICE_TOWN, quiet, o, { from: 8, to: quiet.path.length - 8, right: -1.5, kmh: 28 })).toEqual([]);
  });
});

describe('a bus on its way to the stop with hazard lights (section 20 (3))', () => {
  const city = frankfurt();
  const long = longest(city, 1, (kmh) => kmh === 50);
  const scene = (kmh: number) => {
    const [town, street] = [city, long];
    const stop = 250 - street.from.reach;
    const bus = new TrafficCar('bus', town.network, street, stop - 39, 0.95, seeded(3));
    bus.serve(() => [stop]);
    bus.speed = 7;
    return pass(town, street, bus, { from: street.path.project(bus).along - 40, to: 280, right: -1.6, kmh, change: () => bus.update(DT, [], () => 'go', Infinity, false) });
  };
  it('must not be overtaken', () => {
    expect(idsOf(scene(60))).toContain('busOvertake');
    // Behind the bus, one may follow it to its stop.
    expect(idsOf(scene(14))).toEqual([]);
    const [fault] = scene(60);
    expect(fault.serious).toBe(true);
  });
});

describe('a bus that wants to leave (section 20 (5))', () => {
  const leaving = () => {
    const o = standing('bus', PRACTICE_TOWN, street, middle, 'ready');
    Object.assign(o, { wantsOut: 1 });
    expect(o.wantsToLeave).toBe(true);
    expect(o.hasHazardLights).toBe(false);
    return o;
  };
  it('goes first when the car behind can still stop', () => {
    expect(idsOf(pass(PRACTICE_TOWN, street, leaving(), { from: 6, to: street.path.length - 6, right: -1.5, kmh: 30 }))).toEqual(['busLeave']);
  });
  it('waits for a car that is already beside it, and for oncoming cars', () => {
    expect(pass(PRACTICE_TOWN, street, leaving(), { from: middle - 10, to: street.path.length - 6, right: -1.5, kmh: 40 })).toEqual([]);
    expect(pass(PRACTICE_TOWN, street, leaving(), { from: 6, to: street.path.length - 6, right: 2, on: back(street), kmh: 40 })).toEqual([]);
  });
  it('has its own lane on a large street', () => {
    const wide = longest(AVENUE_TOWN, 2, () => true);
    const o = standing('bus', AVENUE_TOWN, wide, wide.path.length / 2, 'ready');
    Object.assign(o, { wantsOut: 1 });
    expect(pass(AVENUE_TOWN, wide, o, { from: 20, to: wide.path.length - 20, right: wide.lanes[1], kmh: 45 })).toEqual([]);
  });
});

describe('people who get off a tram (section 20 (2))', () => {
  let town: Town;
  beforeAll(() => void (town = fullFrankfurt()));
  const at = (boarding: string) => [...tramLinks(town)].find((l) => tramStop(l)?.side?.boarding === boarding && l.lanes.length === 2)!;
  const tramAt = (link: Link) => standing('tram', town, link, tramStop(link)!.along);
  const scene = (link: Link, kmh: number, passengers?: Passengers) => {
    const { along } = tramStop(link)!;
    return pass(town, link, tramAt(link), { from: along - 45, to: Math.min(link.path.length - 5, along + 25), right: link.lanes[0], kmh, passengers });
  };
  /** Somebody stands on the road between the tram and the pavement. */
  const with1 = (link: Link, right: number) => {
    const p = link.path.beside(tramStop(link)!.along, right);
    const o = tramAt(link);
    return { visits: [{ get car() { return current ?? o; }, exposed: [p], boardsOverLane: true } as unknown as Host], people: [] } as unknown as Passengers;
  };
  let current: TrafficCar | null = null;

  it('over the lane: walking pace on the right side', () => {
    const link = at('carriageway');
    expect(idsOf(scene(link, 40))).toEqual(['stopPass']);
    expect(scene(link, 10)).toEqual([]);
  });

  it('at a platform of its own: no walking pace, however fast others drive there', () => {
    const link = at('island');
    expect(tramAt(link).boardsFromRoad).toBe(false);
    expect(scene(link, 45)).toEqual([]);
  });

  it('is serious when somebody is on the road beside the car, and says how close it was', () => {
    const link = at('carriageway');
    const along = tramStop(link)!.along;
    current = tramAt(link);
    const passengers = with1(link, link.lanes[0] - 1.5);
    const faults = pass(town, link, current, { from: along - 45, to: along + 10, right: link.lanes[0], kmh: 14, passengers });
    expect(idsOf(faults)).toEqual(['passengerDanger']);
    expect(faults[0]).toMatchObject({ serious: true });
    expect(faults[0].note).toMatch(/0\.6 m beside your way, in the lane that you used/);
    // On the pavement or far enough away, nobody is in danger.
    expect(pass(town, link, (current = tramAt(link)), { from: along - 45, to: along + 10, right: link.lanes[0], kmh: 14, passengers: with1(link, link.lanes[0] - 2.4) })).toEqual([]);
    current = null;
  });

  it('is no fault for a car that waits before the first door', () => {
    const link = at('carriageway');
    const along = tramStop(link)!.along;
    current = tramAt(link);
    const kmh = (s: number) => (s > along - 6 ? 0 : s > along - 22 ? Math.min(12, (along - 6 - s) * 4) : 30);
    expect(idsOf(pass(town, link, current, { from: along - 60, to: along, right: link.lanes[0], kmh, passengers: with1(link, link.lanes[0]) }))).toEqual([]);
    current = null;
  });
});

describe('practice at stops', () => {
  it('always has a bus or tram there, tells the driver what to do, and the bus leaves again', async () => {
    const town = fullFrankfurt('Bornheim');
    await town.loadAround(town.start, 720);
    for (const topic of ['bus', 'tram'] as const) {
      const session = { ...topicSession(town, topic), seed: 5, map: 'frankfurt' } as Session;
      expect(session.meets).toBe(topic);
      expect(() => prepareSession(town, session)).not.toThrow();
      const drive = new Drive('training', { daytime: 'day', weather: 'clear' }, town, session);
      const { link, along } = town.network.linkOf(drive.car, drive.car.heading);
      const vehicle = drive.traffic.cars.find((c) => c.model === topic && c.here.link === link)!;
      expect(vehicle, topic).toBeDefined();
      expect(link.path.project(vehicle).along - along).toBeGreaterThan(25);
      let served = false;
      const advice = new Set<string | null>();
      const near = (): CarState => ({ ...link.path.beside(link.path.project(vehicle).along - (vehicle.size.length + CAR.length) / 2 - 6, link.lanes[0]), speed: 6, steer: 0, reverse: false });
      for (let t = 0; t < 70 && !(served && !vehicle.visit); t += 1 / 60) {
        // The car of the learner waits where it began.
        drive.moveOthers(1 / 60, t, { car: drive.car, signal: 0 });
        served ||= !!vehicle.visit;
        if (Math.round(t * 60) % 30 === 0 && vehicle.here.link === link) advice.add(adviceFor(drive.exam, near(), QUIET, drive.pedestrians, drive.traffic.cars));
      }
      expect(served, topic).toBe(true);
      expect(vehicle.visit, topic).toBeNull();
      if (topic === 'bus') for (const a of ['busAhead', 'busStands', 'busLeaves']) expect([...advice]).toContain(a);
    }
  });
});

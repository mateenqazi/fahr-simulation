import { describe, expect, it } from 'vitest';
import { CAR, forward, type CarState } from '../src/core/car';
import { Exam, startIn } from '../src/core/exam';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { clearing, FORD_LINE, lightAt, lightState, mayWalk, type Ford } from '../src/core/town';
import { Traffic } from '../src/core/traffic';
import { frankfurt } from './helpers/city';
import { QUIET } from './helpers/robot';

const DT = 1 / 60;
const town = frankfurt('Innenstadt');
const fords = town.fords!.all;
const alone = fords.filter((f) => f.hasLights && !f.node);

describe('crossings between broken lines', () => {
  it('are there in the number of the map, on the road and outside of the middle of a junction', () => {
    expect(fords.filter((f) => f.node).length).toBeGreaterThan(1000);
    expect(alone.length).toBeGreaterThan(120);
    expect(fords.filter((f) => f.hasIsland).length).toBeGreaterThan(40);
    for (const f of fords) {
      expect(f.metres).toBeGreaterThan(0);
      expect(f.metres).toBeLessThan(f.road.path.length);
      if (!f.node) expect(town.network.junctionAt(f)).toBeFalsy();
    }
  });

  it('give people green only while the cars of this road have red, for the whole way', () => {
    let starts = 0;
    for (const f of fords.filter((_, n) => n % 9 === 0)) for (let t = 5; t < 110; t += 0.25) {
      if (!mayWalk(f, t)) continue;
      starts++;
      const seconds = clearing(f.road);
      for (let s = 0; s < seconds - 0.8; s += 0.25)
        for (const light of f.node ? f.blockers.map((a) => lightState(a, t + s)) : [lightAt(f, t + s)]) expect(light).not.toBe('green');
    }
    expect(starts).toBeGreaterThan(500);
  });

  it('stop the traffic at a red light along the road, and everybody gets a turn', () => {
    const traffic = new Traffic(seeded(4), startIn(town), 1, 40, town);
    const people = new Pedestrians(seeded(5), town);
    const seen = new Map<object, number>();
    let [passed, crossed] = [0, 0];
    const walking = new Set<object>();
    for (let t = 0; t < 240; t += DT) {
      traffic.update(DT, t, null, (c) => people.distanceToStop(c));
      people.update(DT, traffic.cars, t);
      for (const p of people.people) {
        if (p.phase === 'cross' && 'hasLights' in p.crossing) { if (!walking.has(p)) crossed++; walking.add(p); } else walking.delete(p);
      }
      for (const c of traffic.cars) {
        seen.set(c, c.speed < 0.1 && !c.hasHazardLights ? (seen.get(c) ?? 0) + DT : 0);
        if (seen.get(c)! > 110) throw new Error(`jam at ${c.x.toFixed()}, ${c.z.toFixed()} after ${t.toFixed()}`);
        const hit = people.hit(c);
        if (hit) {
          const { crossing } = hit;
          throw new Error(`person hit at ${t.toFixed(1)} s by ${c.model} at ${c.speed.toFixed(1)} m/s, ${hit.phase}, ${'hasLights' in crossing ? ((crossing as Ford).node ? 'at a junction' : 'along a road') : 'zebra'}, half ${crossing.road.half}, ${crossing.road.name}, turning ${c.approach.turn}, inside ${c.isInJunction}, on ${c.here.link.road.name}, across ${crossing.road.path.project(hit).right.toFixed(1)}`);
        }
      }
    }
    passed = traffic.cars.filter((c) => c.speed > 1).length;
    expect(passed).toBeGreaterThan(5);
    expect(crossed).toBeGreaterThan(10);
  }, 120000);
});

describe('the examiner at such a crossing', () => {
  const carOn = (ford: Ford, before: number, speed: number): CarState => {
    const link = ford.road.links[0];
    const p = link.path.beside(ford.metres - before - CAR.length / 2, link.lanes[0]);
    return { ...p, speed, steer: 0, reverse: false };
  };
  const pass = (ford: Ford, red: boolean) => {
    const exam = new Exam('free', seeded(1), undefined, town);
    let t = 0;
    while (lightAt(ford, t).startsWith('red') !== red || lightAt(ford, t + 2).startsWith('red') !== red) t += 0.5;
    exam.time = t;
    for (let before = FORD_LINE + 3; before > FORD_LINE - 2; before -= 5 * DT) exam.update(DT, carOn(ford, before, 5), QUIET);
    return exam.faults.map((f) => f.id);
  };
  const straight = alone.find((f) => f.road.path.points.length === 2 && f.road.half === 4)!;
  it('sees a red light along the road, and nothing at green', () => {
    expect(pass(straight, true)).toEqual(['red']);
    expect(pass(straight, false)).toEqual([]);
  });

  it('blames whoever turns in front of somebody who crosses, but not who waits', () => {
    // A right turn into a road with a crossing
    const found = fords.flatMap((ford) => {
      const into = ford.node && ford.road.half === 4 && ford.road.links.find((l) => l.from === ford.node && !l.closed);
      const from = into && ford.node!.arms.map((a) => a.in).find((l) => l.road !== ford.road && !l.closed && l.arrival.control === 'light' && Math.abs(Math.cos(l.arrival.heading - into.path.pose(0).heading)) < 0.2);
      return into && from ? [{ ford, into, from }] : [];
    })[0];
    const turn = (waits: boolean) => {
      const { ford, into, from } = found;
      const exam = new Exam('free', seeded(1), undefined, town);
      const heading = into.path.pose(1).heading;
      const lane = into.path.beside(Math.max(0, into === ford.road.links[0] ? ford.metres : ford.road.path.length - ford.metres), into.lanes[0]);
      const f = forward(heading);
      const person = { crossing: ford, isOnRoad: true, isInWayOf: () => true, phase: 'cross', x: ford.x, z: ford.z };
      const people = { people: [person], distanceToStop: () => Infinity } as unknown as Pedestrians;
      // First on the way into the junction, then beside the crossing, and at last over it
      const start = from.path.beside(from.path.length - from.to.reach + 2, from.lanes[0]);
      exam.update(DT, { ...start, speed: 3, steer: 0, reverse: false }, { ...QUIET, signal: 1 }, { pedestrians: people });
      const at = (metres: number, speed: number) => ({ x: lane.x - f.x * (metres + CAR.length / 2), z: lane.z - f.z * (metres + CAR.length / 2), heading, speed, steer: 0, reverse: false });
      for (let t = 0; t < 2; t += DT) exam.update(DT, at(2.5, 0), { ...QUIET, signal: 1 }, { pedestrians: people });
      if (waits) person.isOnRoad = false;
      for (let m = 2.5; m > 0; m -= 3 * DT) exam.update(DT, at(m, 3), { ...QUIET, signal: 1 }, { pedestrians: people });
      return exam.faults.map((x) => x.id).filter((id) => id === 'turnPerson');
    };
    expect(turn(false)).toEqual(['turnPerson']);
    expect(turn(true)).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { overlap, type CarState } from '../src/core/car';
import { Exam } from '../src/core/exam';
import { JunctionCheck } from '../src/core/exam/checks/junction';
import { planRoute } from '../src/core/exam/route';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { crossingAhead, exitsByLane, exitsOf, lanePath, lanePoint, lightState } from '../src/core/town';
import { districtName } from '../src/core/town/districtNames';
import { Traffic } from '../src/core/traffic';
import { DISTRICTS, frankfurt } from './helpers/city';
import { QUIET } from './helpers/robot';

const DT = 1 / 60;
const town = frankfurt();
const { network } = town;

describe('the whole city of Frankfurt', () => {
  it('has streets in all districts, and the traffic gets stuck nowhere', () => {
    expect(DISTRICTS).toHaveLength(46);
    expect(new Set(DISTRICTS).size).toBe(46);
    expect(DISTRICTS).toEqual(expect.arrayContaining(['Flughafen', 'Sachsenhausen-Nord', 'Sachsenhausen-Süd', 'Kalbach-Riedberg']));
    const names = new Set(network.roads.map((r) => r.name));
    for (const name of ['Bockenheimer Landstraße', 'Zeil', 'Berger Straße', 'Schweizer Straße', 'Eschersheimer Landstraße', 'Mainzer Landstraße', 'Hanauer Landstraße']) expect(names, name).toContain(name);
    for (const link of network.links) if (!link.closed && !exitsOf(link).length) throw new Error(`stuck in ${link.road.name}`);
    // From the start, one reaches all other open streets, besides the ways out of dead ends.
    const seen = new Set([town.start.link]);
    for (const link of seen) exitsOf(link).forEach((next) => seen.add(next));
    const open = network.links.filter((l) => !l.closed && !l.road.links.some((m) => m.isDeadEnd));
    expect(open.filter((l) => seen.has(l)).length / open.length).toBeGreaterThan(0.97);
  });

  it('resolves saved places from the earlier maps', () => {
    for (const old of ['frankfurt', 'Westend Süd', 'Nordend Ost', 'Riedberg', 'Kalbach', 'Sachsenhausen']) {
      expect(DISTRICTS).toContain(districtName(old));
    }
    expect(districtName('Sachsenhausen')).toBe('Sachsenhausen-Nord');
    expect(districtName('Kalbach')).toBe('Kalbach-Riedberg');
  });

  it('has a distinct, open starting road and a route for every district', () => {
    const starts = new Set<number>();
    for (const name of DISTRICTS) {
      const city = frankfurt(name);
      expect(city.name).toBe('Frankfurt ' + name);
      const { start } = city;
      expect(starts.has(start.link.road.id), name).toBe(false);
      starts.add(start.link.road.id);
      expect(city.crossings.every((c) => Math.hypot(c.x - start.x, c.z - start.z) >= 10), name).toBe(true);
      expect(new Exam('exam', seeded(1), undefined, city).plan, name).not.toBeNull();
      expect(start.link.closed).toBe(false);
      expect(network.onRoad(start)).toBe(true);
    }
  });

  it('keeps the prohibited left into Siesmayerstraße out of directions and reports the turn', () => {
    const incoming = network.links.find((l) => !l.closed && l.road.name === 'Bockenheimer Landstraße' &&
      l.from.x < l.to.x && l.to.arms.some((a) => a.out.road.name === 'Siesmayerstraße'))!;
    const left = incoming.to.arms.find((a) => a.out.road.name === 'Siesmayerstraße')!.out;
    expect(left.closed).toBe(false);
    expect(incoming.forbidden?.has(left)).toBe(true);
    expect(exitsOf(incoming).includes(left)).toBe(false);
    expect(exitsByLane(incoming).flat().includes(left)).toBe(false);
    expect(planRoute(incoming, seeded(1))?.exit === left).toBe(false);

    const faults: string[] = [];
    const check = new JunctionCheck((fault) => faults.push(fault), network);
    const green = Array.from({ length: 24 }, (_, i) => i).find((t) => lightState(incoming.arrival, t) === 'green')!;
    const car = { speed: 4, steer: 0, reverse: false };
    check.update(green, { ...car, ...lanePoint(incoming, incoming.path.length - incoming.to.reach - 1) }, QUIET);
    check.update(green + 4, { ...car, ...lanePoint(left, left.from.reach + 5) }, QUIET);
    expect(faults).toEqual(['forbiddenTurn']);
  });

  it('knows one-way streets and dead ends', () => {
    const drive = (path: { pose(s: number): { x: number; z: number; heading: number }; length: number }, back: number) => {
      const exam = new Exam('free', seeded(1), undefined, town);
      const place = path.pose(path.length / 2);
      const car: CarState = { ...place, heading: place.heading + back, speed: 6, steer: 0, reverse: false };
      for (let t = 0; t < 2; t += DT) exam.update(DT, car, QUIET);
      return exam.faults.map((f) => f.id);
    };
    const long = network.links.filter((l) => l.path.length > 80 && l.path.points.length === 2 && l.road.limit >= 30);
    const wrong = long.find((l) => l.road.oneway && l.closed && !l.road.closed)!;
    expect(drive(wrong.path, Math.PI)).toEqual([]);
    expect(drive(wrong.path, 0)).toEqual(['noEntry']);
    expect(drive(long.find((l) => l.isDeadEnd)!.path, 0)).toEqual([]);
  });

  it('gives no direction in a dead end, and the next one after turning around', () => {
    const exam = new Exam('exam', seeded(1), undefined, town);
    // Without a traffic light, because this car does not wait for green.
    const dead = network.links.find((l) => l.isDeadEnd && l.to.arms.length === 1 && l.path.length > 80 && l.path.points.length === 2 && l.from.arms.length === 3
      && l.from.arms.every((a) => a.in.arrival.control !== 'light'))!;
    const drive = (path: { pose(s: number): { x: number; z: number; heading: number } }, from: number, to: number) => {
      for (let s = from; s < to; s += 5 * DT) exam.update(DT, { ...path.pose(s), speed: 5, steer: 0, reverse: false }, QUIET);
    };
    const into = dead.from.arms.map((a) => a.in).find((l) => l.road !== dead.road && !l.closed)!;
    drive(into.path, into.path.length - 25, into.path.length - 1);
    drive(dead.path, 1, dead.path.length - 6);
    expect(exam.plan).toBeNull();
    const back = dead.road.links.find((l) => l !== dead)!;
    drive(back.path, 1, back.path.length - 1);
    const out = exitsOf(back)[0];
    drive(out.path, 1, out.from.reach + 12);
    expect(exam.plan?.link.closed).toBe(false);
  });

  it('sees the nearer one of two zebra crossings', () => {
    expect(town.crossings.length).toBeGreaterThan(500);
    for (const crossing of town.crossings)
      for (const link of crossing.road.links) {
        if (link.closed) continue;
        const along = link === crossing.road.links[0] ? crossing.metres : link.path.length - crossing.metres;
        const car = { ...link.path.beside(along - 8, link.lanes[0]), speed: 5 };
        expect(crossingAhead(car, town)?.crossing, link.road.name).toBe(crossing);
      }
  });

  it('loads its houses around the driver; they stand beside the streets', async () => {
    for (const name of ['Innenstadt', 'Bornheim', 'Höchst', 'Sachsenhausen', 'Riedberg']) {
      const here = frankfurt(name);
      await here.loadAround(here.start, 700);
      const count = [...here.loaded.values()].reduce((sum, s) => sum + s.blocks.length, 0);
      expect(count, name).toBeGreaterThan(150);
      for (const road of here.network.roadsNear(here.start, 600))
        for (const link of road.links) {
          if (link.closed) continue;
          const lane = lanePath(link);
          for (let s = 0; s <= lane.length; s += 2) for (const side of [-1.5, 1.5]) if (here.hitsBuilding(lane.beside(s, side))) throw new Error(`house on ${road.name}, ${name}`);
          for (const p of here.parkedOn(road)) if (here.hitsBuilding(p) || here.network.junctionAt(p)) throw new Error(`parked car in ${road.name}, ${name}`);
        }
    }
    // Far away, the old squares are forgotten.
    await town.loadAround(town.start, 500);
    const before = [...town.loaded.keys()];
    await town.loadAround({ x: town.start.x + 5000, z: town.start.z }, 500);
    expect(before.some((key) => town.loaded.has(key))).toBe(false);
  });

  for (const [seed, name] of [[1, 'Westend Süd'], [2, 'Innenstadt'], [3, 'Bornheim'], [4, 'Sachsenhausen'], [5, 'Höchst'], [6, 'Gallus']] as const)
    it(`has traffic without crashes or jams in ${name}`, () => {
      const here = frankfurt(name);
      const traffic = new Traffic(seeded(seed), undefined, 1, undefined, here);
      const people = new Pedestrians(seeded(seed + 30), here);
      expect(traffic.cars).toHaveLength(here.carCount);
      const still = traffic.cars.map(() => 0);
      let last = [...traffic.cars];
      let way = 0;
      let frame = 0;
      for (let t = 0; t < 300; t += DT) {
        traffic.update(DT, t, null, (c) => people.distanceToStop(c));
        people.update(DT, traffic.cars);
        frame++;
        traffic.cars.forEach((car, n) => {
          const where = `car ${n} at ${t.toFixed(1)} near ${car.x.toFixed()}, ${car.z.toFixed()}`;
          still[n] = car.speed < 0.1 && last[n] === car ? still[n] + DT : 0;
          way += car.speed * DT;
          // Lights take up to 80 seconds for one round: whoever misses one waits for the next.
          if (still[n] > 130) throw new Error(`jam: ${where}`);
          if (!here.network.onRoad(car)) throw new Error(`off the road: ${where}`);
          if (people.hit(car)) throw new Error(`person hit: ${where}`);
          if (traffic.cars.some((o, m) => m > n && Math.abs(o.x - car.x) < 8 && overlap(car, o))) throw new Error(`crash: ${where}`);
          // Parked cars do not move: every tenth picture is enough.
          if (frame % 10 === 0) for (const p of here.parkedNear(car, 8)) if (Math.hypot(p.x - car.x, p.z - car.z) < 7 && overlap(p, car)) throw new Error(`parked car hit: ${where}`);
        });
        last = [...traffic.cars];
      }
      expect(way / traffic.cars.length).toBeGreaterThan(800);
      // They stay around the driver.
      for (const car of traffic.cars) expect(Math.hypot(car.x - here.start.x, car.z - here.start.z)).toBeLessThan(560);
    });
});

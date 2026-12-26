import { describe, expect, it } from 'vitest';
import { stepsBefore } from '../src/app/FaultMap';
import { Indicator } from '../src/app/Indicator';
import { corners } from '../src/core/car';
import { adviceFor, Exam, explain, routeAhead, startIn, type Advice, type Driver, type Plan, type Side } from '../src/core/exam';
import { takeExit } from '../src/core/exam/phrases';
import { Pedestrians } from '../src/core/pedestrians';
import { seeded } from '../src/core/random';
import { angleBetween, curve, directionInRing, exitNumber, exitsInRing, isInRing, lanePoint, Path, stepsInRing, type Link } from '../src/core/town';
import { Traffic } from '../src/core/traffic';
import { driveExam, DT, QUIET, type Habits } from './helpers/robot';
import { roundabout, ROUND_TOWN } from './helpers/roundTown';

const SHAPES: [string, ReturnType<typeof roundabout>][] = [
  ...[7, 9, 12, 16, 20].map((r): [string, ReturnType<typeof roundabout>] => [`four arms, ${r} m`, roundabout([0, 90, 180, 270], r)]),
  ...[7, 12, 20].map((r): [string, ReturnType<typeof roundabout>] => [`three arms, ${r} m`, roundabout([10, 100, 205], r)]),
  ...[7, 12, 20].map((r): [string, ReturnType<typeof roundabout>] => [`close arms, ${r} m`, roundabout([0, 50, 110, 170, 250, 312], r)]),
  ...[7, 12].map((r): [string, ReturnType<typeof roundabout>] => [`very close arms, ${r} m`, roundabout([0, 40, 180], r)]),
  ['two-way arms from 45 degrees', roundabout([0, 45, 95, 150, 210, 275], 10)],
  ['one-way arms', roundabout([0, 75, 180, 260], 11, { oneway: [75], out: [260] })],
];

describe.each(SHAPES)('a roundabout with %s', (_name, network) => {
  const [node] = network.nodes;
  const ways = node.arms.flatMap(({ in: link }) => (link.closed ? [] : exitsInRing(link).map((exit) => ({ link, exit, way: new Path(curve(link, exit)) }))));

  it('leads around the island against the clock, on the road and without edges', () => {
    for (const { link, exit, way } of ways) {
      const name = `${link.road.name} to ${exit.road.name}`;
      const [a, b] = [lanePoint(link, link.path.length - node.reach), lanePoint(exit, node.reach)];
      expect(Math.hypot(way.pose(0).x - a.x, way.pose(0).z - a.z), name).toBeLessThan(0.01);
      expect(Math.hypot(way.pose(way.length).x - b.x, way.pose(way.length).z - b.z), name).toBeLessThan(0.01);
      expect(Math.abs(angleBetween(way.pose(0).heading, a.heading)), name).toBeLessThan(0.1);
      expect(Math.abs(angleBetween(way.pose(way.length).heading, b.heading)), name).toBeLessThan(0.1);
      for (let s = 0; s <= way.length; s += 0.4) {
        const p = way.pose(s);
        for (const c of corners({ ...p, speed: 0, steer: 0, reverse: false })) expect(network.onRoad(c), `${name} at ${s.toFixed(1)} of ${way.length.toFixed(1)}`).toBe(true);
        if (isInRing(p, node)) expect(Math.cos(angleBetween(p.heading, directionInRing(p, node))), `${name} at ${s.toFixed(1)}`).toBeGreaterThan(0.3);
      }
      for (const { radius } of way.bends) expect(radius, name).toBeGreaterThan(4.5);
    }
  });

  it('has a yield sign for everybody and an island that is no road', () => {
    for (const { in: link } of node.arms) expect(link.arrival.control).toBe('yield');
    expect(network.onRoad(node)).toBe(false);
    expect(network.isInside(node, node)).toBe(true);
  });
});

it('counts only exits into which one may drive', () => {
  const network = roundabout([0, 90, 180, 270], 11, { oneway: [90] });
  const arm = (d: number) => network.nodes[0].arms.find((a) => a.out.road.name === `Arm ${d}`)!;
  const count = (from: number, to: number) => exitNumber(arm(from).in as Link, arm(to).out);
  expect(count(180, 0)).toBe(1);
  expect(count(180, 270)).toBe(2);
  expect(count(180, 180)).toBe(3);
  expect(count(270, 180)).toBe(1);
});


/** Drives from one arm of the first roundabout to another one; `act` gets the metres on the way since the line. */
function drive(from: string, to: string, act: (along: number, steps: { signal: number; leave: number }) => Partial<Driver>, speed = 5) {
  const node = ROUND_TOWN.network.nodes[0];
  const arm = (name: string) => node.arms.find((a) => a.out.road.name === name)!;
  const [link, exit] = [arm(from).in, arm(to).out];
  const ring = new Path(curve(link, exit));
  const steps = stepsInRing(link, exit, ring);
  const line = link.path.length - node.reach;
  const way = new Path([lanePoint(link, line - 60), lanePoint(link, line - 30), ...curve(link, exit), lanePoint(exit, node.reach + 15)]);
  const exam = new Exam('free', seeded(1), undefined, ROUND_TOWN);
  for (let s = 0; s < way.length; s += speed * DT) exam.update(DT, { ...way.pose(s), speed, steer: 0, reverse: false }, { ...QUIET, ...act(s - 60 + 2.1, steps) });
  return { ids: exam.faults.map((f) => f.id), exam, exit, link };
}
const right = (along: number, { signal, leave }: { signal: number; leave: number }): Partial<Driver> => ({
  mirror: Math.abs(along + 40) < 2 || Math.abs(along - signal) < 1,
  signal: along - 2.1 > signal && along < leave + 6 ? 1 : 0,
  look: along - 2.1 > signal && along - 2.1 < leave ? 1 : 0,
});

describe('the exam at a roundabout', () => {
  const EXITS = ['Oststraße', 'Nordstraße', 'Weststraße', 'Südstraße'];
  it('has nothing to say about a correct way to each exit', () => {
    for (const exit of EXITS) expect(drive('Südstraße', exit, right).ids, exit).toEqual([]);
  });
  it('finds a signal on the way in, a missing one, and one that comes before another exit', () => {
    for (const exit of EXITS) {
      const signal = (when: (along: number, steps: { signal: number; leave: number }) => -1 | 0 | 1) => drive('Südstraße', exit, (s, steps) => ({ ...right(s, steps), signal: when(s, steps) })).ids;
      expect(signal(() => 0), exit).toEqual(['signal']);
      expect(signal((s, { leave }) => (s < leave && s < 3 ? -1 : right(s, { signal: 0, leave }).signal as 1)), exit).toContain('signalWrong');
      expect(signal(() => 1), exit).toEqual(['signalWrong']);
      expect(signal(() => -1), exit).toEqual(['signalWrong', 'signal']);
      if (exit !== EXITS[0]) expect(signal((s) => (s > 6 ? 1 : 0)), exit).toEqual(['signalWrong']);
    }
  });
  it('wants the look over the right shoulder just before leaving', () => {
    const look = (when: (along: number, steps: { signal: number; leave: number }) => -1 | 0 | 1) => drive('Südstraße', 'Weststraße', (s, steps) => ({ ...right(s, steps), look: when(s, steps) })).ids;
    expect(look(() => 0)).toEqual(['shoulder']);
    expect(look(() => -1)).toEqual(['mirror', 'shoulder']); // A continuous left look also blocks the mirror.
    expect(look((s) => (s < 0 && s > -5 ? 1 : 0))).toEqual(['shoulderEarly']);
    expect(look((s, { leave }) => (s > leave + 3 ? 1 : 0))).toEqual(['shoulderLate']);
    // A look to the left on the way in is good, and changes nothing.
    expect(look((s, steps) => (s < 0 ? -1 : (right(s, steps).look as 0 | 1)))).toEqual([]);
  });
  it('explains the faults with words about roundabouts, and marks the places in the ring', () => {
    const { exam } = drive('Südstraße', 'Nordstraße', () => ({}));
    expect(exam.faults.map((f) => f.id)).toEqual(['signal', 'mirror', 'shoulder']);
    for (const fault of exam.faults) {
      expect(Object.values(explain(fault)).join(' ')).toContain('roundabout');
      const node = ROUND_TOWN.network.nodes[0];
      const marks = stepsBefore(fault);
      expect(marks.map((m) => m.text)).toEqual(['Mirror', 'Signal', 'Shoulder']);
      expect(marks.map((m) => isInRing(m, node))).toEqual([false, true, true]);
      expect(isInRing(fault.place, node) || Math.hypot(fault.place.x, fault.place.z) < node.reach).toBe(true);
    }
    expect(explain(exam.faults[0]).happened).toContain('exit 2');
  });
  it('sees who drives around the island with the clock', () => {
    const exam = new Exam('free', seeded(1), undefined, ROUND_TOWN);
    for (let t = 0; t < 2; t += DT) {
      const a = Math.PI + (t * 5) / 12;
      exam.update(DT, { x: Math.sin(a) * 12, z: -Math.cos(a) * 12, heading: a + Math.PI / 2, speed: 5, steer: 0, reverse: false }, QUIET);
    }
    expect(exam.faults.map((f) => f.id)).toEqual(['wrongSide']);
    expect(explain(exam.faults[0]).happened).toContain('with the clock');
  });
  it('says which exit to take, and the map leads there', () => {
    const { link, exit } = drive('Weststraße', 'Nordstraße', right);
    expect(exitNumber(link, exit)).toBe(3);
    expect(takeExit(2)).toEqual({ de: 'Nehmen Sie im Kreisverkehr die zweite Ausfahrt.', en: 'At the roundabout, take the second exit.' });
    const plan: Plan = { link, exit, turn: 'left', ringExit: 3, announced: true };
    const way = new Path(curve(link, exit));
    for (let s = 1; s < way.length; s += 3) {
      const route = routeAhead(ROUND_TOWN.network, { ...way.pose(s), speed: 4, steer: 0, reverse: false }, plan);
      for (const p of route) expect(ROUND_TOWN.network.onRoad(p)).toBe(true);
      expect(route.length).toBeGreaterThan(5);
      expect(exit.path.project(route.at(-1)!).along).toBeGreaterThan(50);
      for (let k = 1; k < route.length; k++) expect(Math.hypot(route[k].x - route[k - 1].x, route[k].z - route[k - 1].z)).toBeLessThan(9);
    }
  });

  const exams = (seed: number, habits: Partial<Habits>, prepare: (exam: Exam) => Partial<Habits> = () => ({})) => {
    const exam = new Exam('exam', seeded(seed), undefined, ROUND_TOWN, { minutes: 3 });
    const more = prepare(exam);
    return driveExam(exam, { ...habits, ...more }, new Traffic(seeded(seed + 100), startIn(ROUND_TOWN), 1, 14, ROUND_TOWN), new Pedestrians(seeded(seed + 200), ROUND_TOWN), undefined, 900, ROUND_TOWN);
  };
  it('lets a careful driver pass, in traffic', () => {
    for (let seed = 0; seed < 25; seed++) {
      const exam = exams(seed, {});
      expect({ seed, faults: exam.faults.map((f) => f.id), result: exam.result }).toEqual({ seed, faults: [], result: 'passed' });
    }
  });
  it('finds the faults of a careless driver', () => {
    const faults = (habits: Partial<Habits>, length = 6) => new Set(Array.from({ length }, (_, seed) => exams(seed, habits).faults.filter((f) => f.place.link.to.round).map((f) => f.id)).flat());
    expect(faults({ signal: false })).toContain('signal');
    expect(faults({ look: false })).toContain('shoulder');
    expect(faults({ mirror: false })).toContain('mirror');
    // On route 6 a circulating car reaches the entrance on Südstraße as the driver pulls in.
    expect(faults({ giveWay: false }, 7)).toContain('giveWay');
  });
  it('leads a driver through the test who only does what the hints say', () => {
    for (let seed = 0; seed < 15; seed++) {
      const given = new Set<Advice>();
      const exam = exams(seed, {}, (e) => {
        const update = e.update.bind(e);
        let signal: Side = 0;
        let plan = e.plan;
        e.update = (dt, c, driver, others) => {
          if (e.plan !== plan) signal = 0;
          plan = e.plan;
          const advice = adviceFor(e, c, { ...driver, signal }, others?.pedestrians);
          if (advice) given.add(advice);
          if (advice === 'signalLeft') signal = -1;
          if (advice === 'signalRight') signal = 1;
          if (advice === 'signalOffRing') signal = 0;
          update(dt, c, { ...driver, signal, look: advice === 'lookLeft' ? -1 : advice === 'lookRight' ? 1 : 0, mirror: advice === 'mirror' }, others);
        };
        return { signal: false, look: false, mirror: false };
      });
      expect({ seed, faults: exam.faults.map((f) => f.id), result: exam.result }).toEqual({ seed, faults: [], result: 'passed' });
      expect(given).toContain('signalRight');
    }
  });
  it('switches the signal off behind the roundabout', () => {
    const { ids } = drive('Südstraße', 'Oststraße', right);
    expect(ids).toEqual([]);
    const indicator = new Indicator(() => {});
    indicator.toggle(1);
    indicator.update(DT, { steer: 0.2, heading: 0 }, 1);
    expect(indicator.side).toBe(1);
    indicator.update(DT, { steer: 0, heading: 0 });
    expect(indicator.side).toBe(0);
  });
});

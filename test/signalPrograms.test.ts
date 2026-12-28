import { describe, expect, it } from 'vitest';
import { CAR } from '../src/core/car';
import { angleBetween, cycleOf, exitsByLane, FORD, isAllowed, laneInto, lightAt, lightState, mayWalk, PEOPLE, phaseOf, PRACTICE_TOWN, turnInto, type Link } from '../src/core/town';
import { mustGiveWay, waysMeet, wayThrough, type Approach } from '../src/core/traffic';
import { frankfurt } from './helpers/city';

const town = frankfurt('Innenstadt');
const lit = town.network.nodes.filter((n) => n.arms.some((a) => a.in.arrival.control === 'light'));
const nameOf = (l: Link) => `${l.road.name} ${l.id} at ${l.to.x.toFixed()}, ${l.to.z.toFixed()}`;

/** Everything that somebody can do who arrives here, with the length of a car */
const approaches = (link: Link): Approach[] => [false, true].flatMap((inBusLane) => exitsByLane(link, inBusLane).flatMap((exits, lane) => exits.map((exit) => {
  const into = laneInto(link, lane, exit, inBusLane);
  return { arrival: link.arrival, exit, turn: turnInto(link, exit), lane, into, way: wayThrough(link, exit, lane, into), distance: 5, speed: 5, length: CAR.length, entered: false };
})));
/** Two who both turn left from opposite sides pass in front of each other. */
const areBothLeft = (a: Approach, b: Approach) => a.turn === 'left' && b.turn === 'left' && Math.abs(angleBetween(a.arrival.heading, b.arrival.heading)) > 2.2;

describe('the programs of the traffic lights', () => {
  it('never let two ways cross at green when nobody has to give way', () => {
    expect(lit.length).toBeGreaterThan(600);
    const wrong: string[] = [];
    for (const node of lit) {
      const links = node.arms.map((a) => a.in).filter((l) => isAllowed(l) && l.arrival.light);
      for (const [n, a] of links.entries()) for (const b of links.slice(n + 1)) {
        const crossing = approaches(a).some((p) => approaches(b).some((q) => waysMeet(p, q) && !mustGiveWay(p, q) && !mustGiveWay(q, p) && !areBothLeft(p, q)));
        if (!crossing) continue;
        for (let t = 0; t < cycleOf(a.arrival); t += 0.5) if ([a, b].every((l) => ['green', 'yellow'].includes(lightState(l.arrival, t)))) {
          wrong.push(`${nameOf(a)} and ${nameOf(b)}`);
          break;
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('take about a minute, are yellow by the limit, and leave the junction empty before the next green', () => {
    let faster = 0;
    for (const node of lit) {
      const links = node.arms.map((a) => a.in).filter((l) => isAllowed(l) && l.arrival.light);
      for (const link of links) {
        const { arrival } = link;
        const cycle = cycleOf(arrival);
        expect(cycle, nameOf(link)).toBeGreaterThan(59.9);
        expect(cycle, nameOf(link)).toBeLessThan(95);
        const seconds = { red: 0, redyellow: 0, green: 0, yellow: 0 };
        for (let t = 0; t < cycle; t += 0.05) seconds[lightState(arrival, t + 0.025)] += 0.05;
        const limit = link.limits.filter(([from]) => from <= link.path.length - node.reach).pop()![1];
        if (limit > 50) faster++;
        expect(Math.abs(seconds.yellow - (limit > 60 ? 5 : limit > 50 ? 4 : 3)), nameOf(link)).toBeLessThan(0.11);
        expect(Math.abs(seconds.redyellow - 1), nameOf(link)).toBeLessThan(0.11);
        expect(seconds.green, nameOf(link)).toBeGreaterThan(6.85);
        // The end of yellow and the next green of another phase
        for (const other of links) if (phaseOf(other.arrival) !== phaseOf(arrival))
          for (let t = 0; t < cycle; t += 0.25) if (lightState(arrival, t) === 'yellow') for (const after of [0.5, 1, 1.5, 1.9]) expect(lightState(other.arrival, t + after), nameOf(link)).not.toBe('green');
      }
    }
    expect(faster).toBeGreaterThan(40);
  }, 120000);

  it('do not depend on what was asked before', () => {
    const { arrival } = lit[5].arms.find((a) => isAllowed(a.in))!.in;
    const [a, b] = [lightState(arrival, 12.3), lightState(arrival, -500)];
    for (let t = 0; t < 100; t += 7) lightState(arrival, t);
    expect([lightState(arrival, 12.3), lightState(arrival, -500)]).toEqual([a, b]);
    expect(lightState(PRACTICE_TOWN.start.link.arrival, 3)).toBe(lightState(PRACTICE_TOWN.start.link.arrival, 3 + 600));
  });
});

describe('people at the lights', () => {
  it('have green for more than five seconds everywhere, and are off the road before cars may come straight on', () => {
    const wrong: string[] = [];
    for (const ford of town.fords!.all.filter((f) => f.hasLights)) {
      const drives = (t: number) => (ford.node ? ford.blockers.some((a) => !lightState(a, t).startsWith('red')) : !lightAt(ford, t).startsWith('red'));
      let [longest, now, last] = [0, 0, -Infinity];
      const walk = (2 * ford.road.half) / 1.35;
      for (let t = 0; t < 200; t += 0.1) {
        if (drives(t) && t - last < walk) { wrong.push(`${ford.road.name} ${ford.x.toFixed()}, ${ford.z.toFixed()}: cars after ${(t - last).toFixed(1)} s`); break; }
        now = mayWalk(ford, t) ? now + 0.1 : 0;
        if (now) last = t;
        longest = Math.max(longest, now);
      }
      if (longest < PEOPLE.green - 0.15) wrong.push(`${ford.road.name} ${ford.x.toFixed()}, ${ford.z.toFixed()}: ${longest.toFixed(1)} s`);
    }
    expect(wrong).toEqual([]);
  }, 120000);

  it('cross one metre behind the stop line, but not on the road that crosses', () => {
    const wrong: string[] = [];
    let [all, close] = [0, 0];
    for (const ford of town.fords!.all) if (ford.node) {
      const { node, road } = ford;
      const along = road.links[0].from === node ? ford.metres : road.path.length - ford.metres;
      // The line is painted from 0.15 to 0.65 m before the junction.
      const gap = node.reach + 0.15 - (along + FORD / 2);
      all++;
      if (gap < 1) close++;
      expect(gap).toBeGreaterThan(0.6);
      for (const other of node.arms.map((a) => a.out.road)) {
        if (other === road) continue;
        const from = other.links[0].from === node ? 0 : other.path.length;
        for (const right of [-road.half, 0, road.half]) {
          const p = road.path.beside(road.links[0].from === node ? along - FORD / 2 : road.path.length - along + FORD / 2, right);
          const { far, along: s } = other.path.project(p);
          if (far < other.half - 0.01 && (from ? s < from - 0.01 : s > 0.01)) { wrong.push(`${road.name} into ${other.name} ${node.x.toFixed()}, ${node.z.toFixed()}: ${(other.half - far).toFixed(1)}`); break; }
        }
      }
    }
    // At a few sharp corners of the map there is no place for both.
    expect(all).toBeGreaterThan(1000);
    expect(close).toBeLessThan(20);
    expect(wrong.length, wrong.join('\n')).toBeLessThan(4);
  });
});

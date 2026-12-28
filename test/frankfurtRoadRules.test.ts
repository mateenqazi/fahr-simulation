import { describe, expect, it } from 'vitest';
import { CAR } from '../src/core/car';
import { JunctionCheck } from '../src/core/exam/checks/junction';
import { planRoute } from '../src/core/exam/route';
import { seeded } from '../src/core/random';
import { knowsLanes, curve, exitsByLane, exitsOf, isAllowed, lanePoint, lanesFor, turnsOfLane, type Link } from '../src/core/town';
import { approachOn, mustGiveWay } from '../src/core/traffic';
import { TrafficCar } from '../src/core/traffic/TrafficCar';
import { frankfurt } from './helpers/city';
import { QUIET } from './helpers/robot';

const { network } = frankfurt('Innenstadt');
const approaching = (street: string, cross: string) => network.links.find(l =>
  !l.closed && l.road.name === street && l.to.arms.some(a => a.in.road.name === cross))!;
const car = (link: Link, before: number, speed: number, lane = 0) => ({
  ...lanePoint(link, link.path.length - link.to.reach - CAR.length / 2 - before, lane), steer: 0, speed, reverse: false,
});

function crossingFaults(link: Link, speed: number, before = 1) {
  const faults: string[] = [];
  const check = new JunctionCheck(id => faults.push(id), network);
  check.update(0, car(link, before, speed), QUIET);
  for (let n = 0; n < 60; n++) check.update(1 + n / 60, car(link, 1 - n * 0.05, 3), QUIET);
  return faults;
}

describe('Frankfurt road controls', () => {
  it('requires a complete stop on Alte Rothofstraße before Junghofstraße, then yields to cross traffic', () => {
    const link = approaching('Alte Rothofstraße', 'Junghofstraße');
    const main = link.to.arms.find(a => a.in.road.name === 'Junghofstraße' && !a.in.closed)!.in;
    expect(link.arrival.control).toBe('stop');
    expect(main.arrival.control).toBe('priority');
    expect(crossingFaults(link, 0)).toEqual([]);
    expect(crossingFaults(link, 0.1)).toEqual(['stop']);
    expect(crossingFaults(link, 0, 4)).toEqual(['stop']);
    expect(crossingFaults(main, 5)).toEqual([]);
    const me = approachOn(link, car(link, 1, 0), -1, 1)!;
    const through = approachOn(main, car(main, 10, 7), 0, 10)!;
    expect(mustGiveWay(me, through)).toBe(true);
    expect(mustGiveWay(through, me)).toBe(false);
  });

  it('stops simulated traffic before the line even on an empty road, then lets it continue', () => {
    const link = approaching('Alte Rothofstraße', 'Junghofstraße');
    const other = new TrafficCar('sedan', network, link, 2, 0.95, seeded(5));
    let stopped = false;
    for (let frame = 0; frame < 60 * 40 && !other.isInJunction; frame++) {
      other.update(1 / 60, [], () => 'go', Infinity, false);
      if (other.speed === 0 && other.approach.distance > 0 && other.approach.distance <= 2.5) stopped = true;
    }
    expect(stopped).toBe(true);
    expect(other.isInJunction).toBe(true);
  });

  it('uses the correct incoming streets in the Bahnhofsviertel and checks all mapped STOPs', () => {
    expect(approaching('Niddastraße', 'Weserstraße').arrival.control).toBe('stop');
    expect(approaching('Elbestraße', 'Niddastraße').arrival.control).toBe('stop');
    const stops = network.links.filter(l => l.arrival.control === 'stop');
    expect(stops.length).toBeGreaterThan(30);
    for (const link of stops) {
      expect(isAllowed(link), link.road.name).toBe(true);
      expect(crossingFaults(link, 4), link.road.name).toEqual(['stop']);
      expect(crossingFaults(link, 0), link.road.name).toEqual([]);
    }
  });

  it('keeps the inside lane of Dieselstraße for left turns at Felix-Wankel-Straße', () => {
    const link = approaching('Dieselstraße', 'Felix-Wankel-Straße');
    const straight = exitsOf(link).find(out => out.road.name === 'Dieselstraße')!;
    expect(turnsOfLane(link, 0)).toEqual(['straight']);
    expect(turnsOfLane(link, 1)).toEqual(['left']);
    expect(lanesFor(link, straight)).toEqual([0]);
    expect(planRoute(link, seeded(1), 1)?.turn).toBe('left');
    expect(approachOn(link, car(link, 1, 3, 1), 0, 1)?.turn).toBe('left');
    for (const lane of [0, 1]) {
      const faults: string[] = [];
      const check = new JunctionCheck(id => faults.push(id), network);
      check.update(0, car(link, 1, 4, lane), QUIET);
      check.update(0.5, car(link, -1, 4, lane), QUIET);
      check.update(8, { ...car(link, -1, 4, lane), ...lanePoint(straight, straight.from.reach + 6, lane) }, QUIET);
      expect(faults).toEqual(lane === 0 ? [] : ['turnLane']);
    }
  });

  it('keeps every mapped lane on the road and every legal exit reachable', () => {
    // One mapped approach leads from the right lane to the left and from the left one to the right: the game does not believe it.
    const marked = network.links.filter(l => l.arrival.turnLanes && knowsLanes(l));
    expect(marked.length).toBeGreaterThan(40);
    for (const link of marked) {
      const lists = exitsByLane(link);
      expect(link.closed).toBe(false);
      expect(lists.length).toBe(link.arrival.turnLanes!.length);
      expect(new Set(lists.flat().map(e => e.id))).toEqual(new Set(exitsOf(link).map(e => e.id)));
      lists.forEach((exits, lane) => {
        expect(exits.length).toBeGreaterThan(0);
        expect(turnsOfLane(link, lane)).toEqual(link.arrival.turnLanes![lane]);
        for (const exit of exits) expect(curve(link, exit, lane).every(p => network.onRoad(p))).toBe(true);
      });
    }
  });
});

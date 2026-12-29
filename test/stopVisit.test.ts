import { beforeAll, describe, expect, it } from 'vitest';
import type { Vehicle } from '../src/core/car';
import { tramExits, tramLinks, tramStop } from '../src/core/hazards/tram';
import { seeded } from '../src/core/random';
import { PRACTICE_TOWN, type Link, type Town } from '../src/core/town';
import { TrafficCar } from '../src/core/traffic';
import { besideDoor, DOORS } from '../src/core/transit/doors';
import { StopVisit, type StopHost, type StopPhase } from '../src/core/transit/StopVisit';
import { fullFrankfurt } from './helpers/city';

const DT = 1 / 60;
const EXCHANGE = { off: 2, on: 3, slow: false };

describe('a visit to a stop', () => {
  const run = (visit: StopVisit, seconds: number, speed = () => 0, mayGo = () => true) => {
    const phases: StopPhase[] = [];
    for (let t = 0; t < seconds && !visit.isOver; t += DT) {
      visit.update(DT, speed(), mayGo);
      if (phases.at(-1) !== visit.phase) phases.push(visit.phase);
    }
    return phases;
  };

  it('lets people off before others get on, and shuts the doors before it is over', () => {
    const visit = new StopVisit(EXCHANGE, 2);
    expect(run(visit, 60)).toEqual(['opening', 'alighting', 'boarding', 'clearing', 'closing', 'ready', 'over']);
    expect(visit.open).toBe(0);
    expect(visit.standing).toBeGreaterThan(8);
  });

  it('never opens a door while the wheels turn', () => {
    const visit = new StopVisit(EXCHANGE, 2);
    expect(run(visit, 20, () => 0.05)).toEqual(['opening']);
    expect(visit.open).toBe(0);
    run(visit, 3);
    expect(visit.open).toBe(1);
    // Pushed from behind: the doors close.
    run(visit, 3, () => 0.4);
    expect(visit.open).toBe(0);
  });

  it('waits for the people at the doors, and opens again for somebody in between', () => {
    const state = { off: false, on: false, clear: true };
    const host: StopHost = { hasAlighted: () => state.off, hasBoarded: () => state.on, isClear: () => state.clear };
    const visit = new StopVisit(EXCHANGE, 2);
    visit.host = host;
    run(visit, 20);
    expect(visit.phase).toBe('alighting');
    state.off = true;
    run(visit, 10);
    expect(visit.phase).toBe('boarding');
    state.on = true;
    run(visit, 1.5);
    expect(visit.phase).toBe('closing');
    state.clear = false;
    run(visit, 30);
    expect(visit).toMatchObject({ open: 1, phase: 'clearing', reopened: 1 });
    state.clear = true;
    run(visit, 10);
    expect(visit.isOver).toBe(true);
  });

  it('calls the last ones after a while, so that nobody keeps the doors open for ever', () => {
    const asked: boolean[] = [];
    const visit = new StopVisit(EXCHANGE, 2);
    visit.host = { hasAlighted: () => true, hasBoarded: (last) => (asked.push(last), last), isClear: () => true };
    run(visit, 90);
    expect(visit.isOver).toBe(true);
    expect(asked[0]).toBe(false);
    expect(visit.standing).toBeGreaterThan(35);
    expect(visit.standing).toBeLessThan(45);
  });

  it('stays with shut doors until the way is free', () => {
    let isFree = false;
    const visit = new StopVisit(EXCHANGE, 2);
    run(visit, 60, undefined, () => isFree);
    expect(visit).toMatchObject({ phase: 'ready', open: 0 });
    isFree = true;
    run(visit, 2, undefined, () => isFree);
    expect(visit.isOver).toBe(true);
  });

  it('keeps the doors shut where nobody knows the side of the platform', () => {
    const visit = new StopVisit(EXCHANGE, 2, false);
    for (let t = 0; t < 60; t += DT) {
      visit.update(DT, 0, () => true);
      expect(visit.open).toBe(0);
    }
    expect(visit.isOver).toBe(true);
    expect(visit.standing).toBeGreaterThan(8);
  });
});

describe('trams and buses at their stops', () => {
  let town: Town;
  beforeAll(() => void (town = fullFrankfurt()));
  const approachOf = (link: Link, seed = 1) => new TrafficCar('tram', town.network, link, tramStop(link)!.along - link.from.reach - 30, 0.9, seeded(seed));
  const stops = () => [...tramLinks(town)].filter((l) => tramStop(l) && tramStop(l)!.along - l.from.reach > 46);

  it('stand still and beside their platform whenever a door is open, on every side of the city', () => {
    const links = stops();
    expect(links.length).toBeGreaterThan(40);
    for (const link of links) {
      const tram = approachOf(link, link.id);
      let opened = false;
      for (let k = 0; k < 60 * 60 && !(opened && !tram.visit); k++) {
        const before = { x: tram.x, z: tram.z };
        tram.update(DT, [], () => 'go', Infinity, false);
        if (!tram.visit?.open) continue;
        opened = true;
        expect(Math.hypot(tram.x - before.x, tram.z - before.z)).toBeLessThan(1e-9);
        if (tram.visit.open < 1) continue;
        // All doors open to the right of the track, also on a curve.
        const middle = link.lanes[link.lanes.length - 1];
        for (const door of DOORS.tram) expect(link.path.project(besideDoor(tram, door, 0.3)).right).toBeGreaterThan(middle + 1);
      }
      expect(opened, `${link.road.name}`).toBe(true);
    }
  });

  it('see a stop right behind a junction in time, and stand exactly at it', () => {
    let near = 0;
    for (const link of [...tramLinks(town)].filter((l) => tramStop(l) && tramStop(l)!.along - l.from.reach < 30)) {
      const before = [...tramLinks(town)].find((l) => tramExits(l)[0] === link && l.path.length > 80);
      if (!before) continue;
      const tram = new TrafficCar('tram', town.network, before, before.path.length - before.from.reach - before.to.reach - 50, 0.9, seeded(link.id));
      tram.speed = 9;
      for (let k = 0; k < 60 * 90 && !(tram.here.link === link && tram.visit?.open === 1); k++) {
        tram.update(DT, [], () => 'go', Infinity, false);
      }
      expect(tram.here.link.id, link.road.name).toBe(link.id);
      expect(Math.abs(link.path.project(tram).along - tramStop(link)!.along), link.road.name).toBeLessThan(0.8);
      near++;
    }
    expect(near).toBeGreaterThan(8);
  });

  it('do not leave at a red light, or while somebody crosses in front', () => {
    const link = stops().find((l) => l.path.length - l.to.reach - tramStop(l)!.along < 38)!;
    const tram = approachOf(link);
    const drive = (seconds: number, toPeople: number, isRed: boolean) => {
      for (let t = 0; t < seconds; t += DT) tram.update(DT, [], () => (isRed ? 'closed' : 'go'), toPeople, isRed);
    };
    drive(45, Infinity, true);
    expect(tram.visit).toMatchObject({ phase: 'ready', open: 0 });
    drive(10, 2, false);
    expect(tram.visit?.phase).toBe('ready');
    drive(6, Infinity, false);
    expect(tram.visit).toBeNull();
    expect(tram.speed).toBeGreaterThan(1);
  });

  const busStreet = () => PRACTICE_TOWN.network.links.filter((l) => !l.closed && l.lanes.length === 1 && l.road.limit >= 50).sort((a, b) => b.path.length - a.path.length)[0];
  const busAt = (metres: number) => {
    const bus = new TrafficCar('bus', PRACTICE_TOWN.network, busStreet(), 8, 0.95, seeded(3));
    bus.serve(() => [metres]);
    return bus;
  };

  it('let a car pass that cannot stop any more, and signal to the left before they move', () => {
    const link = busStreet();
    const bus = busAt(70);
    const place = (behind: number, speed: number): Vehicle => ({ ...link.path.beside(70 + link.from.reach - behind, -1.4), speed });
    let signalled = 0;
    // A stream of cars that pass closely one after the other
    let time = 0;
    for (; time < 60; time += DT) {
      const behind = 12 - ((time * 10) % 24);
      bus.update(DT, bus.visit ? [place(behind, 10), place(behind + 24, 10)] : [], () => 'go', Infinity, false);
      if (bus.visit?.phase === 'ready' && bus.signal === -1) signalled += DT;
    }
    expect(bus.visit?.phase).toBe('ready');
    expect(bus.wantsToLeave).toBe(true);
    expect(signalled).toBeGreaterThan(5);
    // The next one is far away and has to wait: section 20 (5).
    for (let k = 0; k < 180; k++) bus.update(DT, [place(75, 10)], () => 'go', Infinity, false);
    expect(bus.visit).toBeNull();
    expect(bus.speed).toBeGreaterThan(0.5);
    expect(bus.signal).toBe(-1);
  });

  it('show hazard lights already on the way to the stop, but not when they leave', () => {
    const bus = busAt(60);
    const seen = new Set<string>();
    for (let k = 0; k < 60 * 60 && !(seen.size > 2 && !bus.visit); k++) {
      bus.update(DT, [], () => 'go', Infinity, false);
      const { toStop } = bus;
      if (!bus.visit && toStop !== null) seen.add(`${toStop < 40 ? 'near' : 'far'} ${bus.hasHazardLights}`);
      if (bus.visit) seen.add(`${bus.wantsToLeave ? 'leaves' : 'stands'} ${bus.hasHazardLights}`);
    }
    expect([...seen]).toEqual(['far false', 'near true', 'stands true', 'leaves false']);
  });
});

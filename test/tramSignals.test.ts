import * as THREE from 'three/webgpu';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { tramExit, tramLinks } from '../src/core/hazards';
import { seeded } from '../src/core/random';
import { cycleBand, exitsOf, hasGreenArrow, laneInto, lightState, turnInto, type Link } from '../src/core/town';
import { Traffic } from '../src/core/traffic';
import { TrafficCar } from '../src/core/traffic/TrafficCar';
import { addCycleSignals, hasCycleSignal } from '../src/render/town/cycleSignals';
import type { Part } from '../src/render/town/part';
import { addTramSignals, tramSignal, tramTurn } from '../src/render/town/tramSignals';
import { frankfurt } from './helpers/city';

const town = frankfurt();
const { network } = town;
const part = { town, nodes: network.nodes, roads: [], crossings: [], barriers: [] } as unknown as Part;
const signals = network.links.filter((l) => tramTurn(part, l));

/** Accepts every drawing command. */
const pen: object = new Proxy({}, { get: () => () => {}, set: () => true });
beforeAll(() => void vi.stubGlobal('document', { createElement: () => ({ getContext: () => pen }) }));

/** The places of the poles: the first mesh of each group is not always one, so only the names of the shapes would tell. */
const placesOf = (add: typeof addTramSignals) => {
  const scene = new THREE.Group();
  const update = add(scene, part);
  const m = new THREE.Matrix4();
  const meshes = scene.children as THREE.InstancedMesh[];
  const places = meshes.map((mesh) => Array.from({ length: mesh.count }, (_, k) => (mesh.getMatrixAt(k, m), new THREE.Vector3().setFromMatrixPosition(m))));
  return { update, meshes, places };
};

describe('the signals for trams', () => {
  it('have their own signs', () => {
    expect((['red', 'redyellow', 'green', 'yellow'] as const).map((l) => tramSignal(l))).toEqual(['stop', 'stop', 'straight', 'prepare']);
    expect(tramSignal('green', 'left')).toBe('left');
  });

  it('stand only where a tram goes on over a junction with lights', () => {
    expect(signals.length).toBeGreaterThan(150);
    for (const link of signals) {
      expect(tramLinks(town).has(link)).toBe(true);
      expect(link.arrival.control).toBe('light');
      expect(exitsOf(link)).toContain(tramExit(link));
    }
  });

  it('show what the trams really do', () => {
    let [entered, started, waited] = [0, 0, 0];
    // Every tenth place is enough, but with every moment of the program.
    const long = signals.filter((l) => l.path.length - l.from.reach - l.to.reach > 70);
    for (const [n, link] of long.filter((_, k) => k % 10 === 0).entries()) for (const wait of [0, 5, 11, 17]) {
      const traffic = new Traffic(seeded(n), undefined, 1, 0, town);
      const lane = link.lanes.length - 1;
      const tram = new TrafficCar('tram', network, link, link.path.length - link.from.reach - link.to.reach - 45, 0.95, seeded(n), 1, lane);
      traffic.cars.push(tram);
      const watcher = { car: { ...link.path.beside(link.path.length / 2, 60), speed: 0, steer: 0, reverse: false }, signal: 0 };
      let stood = false;
      for (let t = wait; t < wait + 60 && tram.here.link === link; t += 1 / 30) {
        const isBefore = !tram.isInJunction;
        const stands = isBefore && tram.isWaitingAtLine;
        const now = tramSignal(lightState(link.arrival, t), tramTurn(part, link)!);
        const before = tram.speed;
        traffic.update(1 / 30, t, watcher);
        if (stands) waited++;
        // Rolling the last centimetres to the line is no start.
        if (stood && before <= 1.2 && tram.speed > 1.2) {
          expect(['straight', 'left', 'right'], `${link.road.name} starts`).toContain(now);
          started++;
        }
        stood ||= stands;
        if (isBefore && tram.isInJunction) {
          expect(now, `${link.road.name} drives in`).not.toBe('stop');
          expect(tram.onto.link).toBe(tramExit(link));
          entered++;
        }
      }
    }
    expect(entered).toBeGreaterThan(20);
    expect(started).toBeGreaterThan(5);
    expect(waited).toBeGreaterThan(20);
  });
});

describe('the poles', () => {
  it('stand behind the kerb, not on a cycle track, and clear of the crossings for people', () => {
    const [trams, cycles] = [placesOf(addTramSignals), placesOf(addCycleSignals)];
    const heads = network.links.filter(hasCycleSignal);
    expect(trams.places[0].length).toBeGreaterThan(signals.length * 0.95);
    expect(Math.max(...cycles.places.map((p) => p.length / 3))).toBeGreaterThan(heads.length * 0.9);
    const poles = [trams.places[0], ...cycles.meshes.flatMap((mesh, k) => (mesh.count === heads.length || k === 1 ? [cycles.places[k]] : []))].flat();
    for (const { x, z } of poles) {
      expect(network.onRoad({ x, z })).toBe(false);
      const { road, right } = network.locate({ x, z });
      const band = road.links.map(cycleBand).find((b) => b && b.isTrack && (b.link === road.links[0]) === right > 0);
      if (band && Math.abs(right) < road.half + 4) expect(Math.abs(right) > band.from && Math.abs(right) < band.to, `${road.name}`).toBe(false);
    }
    // A pole for people stands 0.75 m behind the kerb.
    for (const a of trams.places[0]) for (const f of town.fords?.near(a, 12) ?? []) {
      const { along, far } = f.road.path.project(a);
      if (far < f.road.half + 0.9) expect(Math.abs(along - f.metres)).toBeGreaterThan(1.7);
    }
  });

  it('switch their lamps with the program', () => {
    const { update, meshes } = placesOf(addTramSignals);
    const isOn = (mesh: THREE.InstancedMesh, k: number) => {
      const c = new THREE.Color();
      mesh.getColorAt(k, c);
      return c.r > 1;
    };
    const drawn = signals.filter((_, k) => k < 5);
    for (let t = 0; t < 24; t++) {
      update(t);
      const on = meshes.slice(1).map((mesh) => drawn.map((_, k) => isOn(mesh, k)));
      for (const k of drawn.keys()) expect(on.filter((list) => list[k]).length).toBe(1);
    }
  });

  it('the green arrow for bicycles is only where it is tagged', () => {
    const arrows = network.links.filter((l: Link) => hasGreenArrow(l));
    expect(arrows.length).toBe(5);
    const { meshes } = placesOf(addCycleSignals);
    expect(meshes[0].count).toBeLessThanOrEqual(arrows.length);
    for (const link of arrows) expect(exitsOf(link).some((e) => turnInto(link, e) === 'right' && laneInto(link, 0, e) >= 0)).toBe(true);
  });
});

import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CAR, type CarState } from '../src/core/car';
import { signalAhead } from '../src/core/signalAhead';
import { createCity, isAllowed, LINE_EDGE, PRACTICE_TOWN, type Link, type Town } from '../src/core/town';
import { EYE } from '../src/render/car';
import { SIGNAL_VIEW, ViewCamera } from '../src/render/ViewCamera';
import { cabin } from './helpers/cabin';

const read = (name: string) => JSON.parse(readFileSync(`public/maps/frankfurt/${name}.json`, 'utf8'));
// With the mapped signals: they move some poles.
const city = createCity({ streets: read('streets'), land: read('land'), roads: read('roads'), fords: read('fords'), buslanes: read('buslanes'), details: read('details'), square: async (key) => read(key) }, 'Westend Süd');
const between = cabin();
const eyes = { look: 0, mirror: false };
const WINDOWS = [[1280, 720], [1024, 768], [812, 375], [375, 812]];

/** The car in a lane, its front `metres` before the stop line */
function at(link: Link, lane: number, metres: number): CarState {
  const { x, z, heading } = link.path.beside(link.path.length - link.to.reach - LINE_EDGE - metres - CAR.length / 2, link.lanes[lane]);
  return { x, z, heading, speed: 0, steer: 0, reverse: false };
}
const settle = (view: ViewCamera, car: CarState, town: Town, look = eyes, seconds = 5) => {
  for (let t = 0; t < seconds; t += 1 / 30) view.follow(1 / 30, car, look, 0, signalAhead(town, car, SIGNAL_VIEW));
  view.camera.updateMatrixWorld(true);
};
/** A place in the axes of the car */
const inCar = (car: CarState, p: THREE.Vector3) => p.clone().sub(new THREE.Vector3(car.x, 0, car.z)).applyEuler(new THREE.Euler(0, car.heading, 0));
const lampsOf = (car: CarState, town: Town) => {
  const pole = signalAhead(town, car, SIGNAL_VIEW)!;
  const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
  return [3.07, 2.75, 2.43].map((y) => new THREE.Vector3(pole.x - sin * 0.235, y, pole.z + cos * 0.235));
};

/** One lane of each layout: how far to the right of the car the pole stands, in steps of 10 cm */
const layouts = new Map<string, { town: Town; link: Link; lane: number }>();
for (const town of [PRACTICE_TOWN, city]) for (const link of town.network.links) {
  if (link.arrival.control !== 'light' || !isAllowed(link) || link.path.length < 2 * link.to.reach + 15 || link.path.bends.length) continue;
  link.lanes.forEach((x, lane) => {
    const key = `${(link.road.half - x).toFixed(1)} ${lane}`;
    if (!layouts.has(key)) layouts.set(key, { town, link, lane });
  });
}

describe('the traffic light seen from the stop line', () => {
  it('shows all three lamps in every lane layout, in the picture and free of roof and mirror', () => {
    expect(layouts.size).toBeGreaterThan(5);
    let before = 0;
    const hidden: string[] = [];
    for (const [key, { town, link, lane }] of layouts) for (const metres of [0.05, 0.5, 1]) {
      const car = at(link, lane, metres);
      expect(signalAhead(town, car, SIGNAL_VIEW)?.metres, key).toBeCloseTo(metres, 1);
      const lamps = lampsOf(car, town);
      before += lamps.filter((p) => between(EYE, inCar(car, p))).length;
      for (const [w, h] of WINDOWS) {
        const view = new ViewCamera();
        view.resize(w, h);
        settle(view, car, town);
        const eye = inCar(car, view.camera.position);
        lamps.forEach((p, n) => {
          const what = between(eye, inCar(car, p));
          if (what) hidden.push(`${key} at ${metres} m, lamp ${n}: ${what}`);
          const seen = p.clone().project(view.camera);
          if (Math.max(Math.abs(seen.x), Math.abs(seen.y)) > 0.95) hidden.push(`${key} at ${metres} m, ${w}x${h}, lamp ${n}: outside ${seen.x.toFixed(2)} ${seen.y.toFixed(2)}`);
        });
      }
    }
    // Without leaning, most of them are behind the roof.
    expect(before).toBeGreaterThan(layouts.size * 9 * 0.7);
    expect(hidden).toEqual([]);
  });

  const { town, link, lane } = [...layouts.values()].find((l) => l.town === city)!;
  const car = at(link, lane, 0.5);
  const fresh = () => {
    const view = new ViewCamera();
    view.resize(1280, 720);
    return view;
  };

  it('leans calmly and sits back when the car moves', () => {
    const view = fresh();
    settle(view, { ...car, speed: 5 }, town);
    const usual = view.camera.position.clone(), rotation = view.camera.rotation.clone();
    let last = view.camera.position.clone(), turned = view.camera.rotation.x;
    const go = (state: CarState, seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        view.follow(1 / 60, state, eyes, 0, signalAhead(town, state, SIGNAL_VIEW));
        expect(view.camera.position.distanceTo(last)).toBeLessThan(0.01);
        expect(Math.abs(view.camera.rotation.x - turned)).toBeLessThan(0.02);
        [last, turned] = [view.camera.position.clone(), view.camera.rotation.x];
      }
    };
    go(car, 5);
    expect(last.distanceTo(usual)).toBeGreaterThan(0.2);
    go({ ...car, speed: 2 }, 5);
    expect(last.distanceTo(usual)).toBeLessThan(0.01);
    expect(view.camera.rotation.x).toBeCloseTo(rotation.x, 2);
  });

  it('gives the same view for every seat, and leaves the mirror, the shoulder and the view from outside alone', () => {
    const [near, usual, back] = [1, 0, -1].map((seat) => {
      const view = fresh();
      view.seat = seat;
      settle(view, car, town);
      return view.camera.position.clone();
    });
    expect(near.distanceTo(usual)).toBeLessThan(0.001);
    expect(back.distanceTo(usual)).toBeLessThan(0.001);
    for (const look of [{ look: 0, mirror: true }, { look: 1, mirror: false }, { look: -1, mirror: false }]) {
      const [leaning, still] = [fresh(), fresh()];
      settle(leaning, car, town, look);
      for (let t = 0; t < 5; t += 1 / 30) still.follow(1 / 30, car, look);
      expect(leaning.camera.position.distanceTo(still.camera.position)).toBeLessThan(0.001);
      expect(leaning.camera.quaternion.angleTo(still.camera.quaternion)).toBeLessThan(0.001);
    }
    const [outside, plain] = [fresh(), fresh()];
    outside.inside = plain.inside = false;
    settle(outside, car, town);
    for (let t = 0; t < 5; t += 1 / 30) plain.follow(1 / 30, car, eyes);
    expect(outside.camera.position.distanceTo(plain.camera.position)).toBeLessThan(0.001);
  });

  it('knows only lights on the own way', () => {
    expect(signalAhead(town, at(link, lane, 20), SIGNAL_VIEW)).toBeNull();
    const own = signalAhead(town, car, SIGNAL_VIEW)!, back = signalAhead(town, { ...car, heading: car.heading + Math.PI }, SIGNAL_VIEW);
    if (back) expect(Math.hypot(back.x - own.x, back.z - own.z)).toBeGreaterThan(5);
  });

  it('finds the lights of a crossing along a road', () => {
    const ford = [...city.fords!.near({ x: 0, z: 0 }, 9000)].find((f) => f.hasLights && !f.node && !f.road.path.bends.length && !f.road.links[0].closed && f.metres > 20)!;
    const [way] = ford.road.links;
    const pole = way.path.beside(ford.metres - 2.7 + 0.5, ford.road.half + 0.75);
    const stands = { ...way.path.beside(ford.metres - 2.7 - 0.5 - 1 - CAR.length / 2, way.lanes[0]), speed: 0, steer: 0, reverse: false };
    const found = signalAhead(city, stands, SIGNAL_VIEW)!;
    expect(found.metres).toBeCloseTo(1);
    expect(Math.hypot(found.x - pole.x, found.z - pole.z)).toBeLessThan(0.01);
  });
});

it('looks far ahead with a narrow view while the key is held', () => {
  const view = new ViewCamera(), car = { x: 0, z: 0, heading: 0, speed: 10, steer: 0, reverse: false };
  for (const [w, h] of WINDOWS) {
    view.resize(w, h);
    for (let t = 0; t < 2; t += 1 / 30) view.follow(1 / 30, car, { ...eyes, far: true });
    expect(view.camera.fov).toBeCloseTo(35, 0);
    for (let t = 0; t < 2; t += 1 / 30) view.follow(1 / 30, car, eyes);
    expect(view.camera.fov).toBeGreaterThan(60);
  }
});

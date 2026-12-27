import * as THREE from 'three/webgpu';
import { instanced } from '../../geometry';
import { matt } from '../../materials';
import { once, onceShape } from '../../once';
import { addSolids } from '../roadside';
import type { Part } from '../part';
import * as models from './models';
import { clockFace, metroSign, platesOf, posters, stopSign, type Plate } from './pictures';
import { entranceName, hasSuburban, hasUnderground, planFurniture, type Thing, type ThingKind } from './plan';
import { beside } from './room';

/** The pavement lies a little above the road. */
const GROUND = 0.1;
/** Farther away from a square than this, its smallest things are not drawn. */
const TINY = 130;
/** Radius in metres of what a car can hit. Longer things are a row of circles, `beside` or `ahead` of their middle. */
const SOLID: Partial<Record<ThingKind, { radius: number; beside?: number[]; ahead?: number[] }>> = {
  stops: { radius: 0.06 }, shelters: { radius: 0.55, beside: [-1.3, -0.45, 0.45, 1.3] }, metro: { radius: 1.1, ahead: [-1.4, 0, 1.4] }, metroSigns: { radius: 0.08 },
  fuel: { radius: 0.85, beside: [-4, -2, 2, 4] }, prices: { radius: 0.4 }, memorials: { radius: 0.35 }, fountains: { radius: 1.3 }, clocks: { radius: 0.1 }, columns: { radius: 0.65 }, recycling: { radius: 0.65 },
  post: { radius: 0.25 }, cabinets: { radius: 0.35 }, benches: { radius: 0.3, beside: [-0.5, 0.5] }, bins: { radius: 0.2 }, bollards: { radius: 0.08 },
};
/** Glass in three colours and paper */
const CONTAINERS = ['#3f6b45', '#d5d8d3', '#6b4a31', '#2f5f91'].map((c) => new THREE.Color(c));
const BICYCLES = ['#22282c', '#8c2f2b', '#2d5a7c', '#d3d6d5', '#4c6b4e', '#c28b2c'].map((c) => new THREE.Color(c));

const placeOf = ({ x, z, yaw }: Thing, y = GROUND) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
/** The place of a plate that belongs to a thing, seen in its own directions; `turn` turns the plate. */
function plateAt(thing: Thing, right: number, up: number, ahead: number, turn = 0) {
  const { x, z } = beside(thing, thing.yaw, right, ahead);
  return new THREE.Matrix4().makeRotationY(thing.yaw + turn).setPosition(x, up, z);
}

/**
 * Draws the real street furniture of one square in small steps. `small` disappears with the other small things; the result
 * is a function that hides the smallest ones even earlier.
 */
export function* addFurniture(small: THREE.Object3D, part: Part): Generator<void, (x: number, z: number) => void> {
  const { square, town } = part;
  if (!town.life || !square || !town.squares) return () => {};
  const plan = yield* planFurniture(part);
  // Models, inferred headings and offsets have no field survey.
  small.userData.furniture = Object.entries(plan).map(([kind, items]) => ({
    kind, count: items.length, placement: 'approximate',
  }));
  for (const [kind, { radius, beside: across = [0], ahead = [0] }] of Object.entries(SOLID) as [ThingKind, NonNullable<(typeof SOLID)[ThingKind]>][])
    for (const thing of plan[kind]) addSolids(part.objects, across.flatMap((a) => ahead.map((b) => beside(thing, thing.yaw, a * (kind === 'fuel' ? thing.scale ?? 1 : 1), b * (thing.scale ?? 1)))), radius);
  const tiny = new THREE.Group();
  small.add(tiny);
  const paint = once('furniture paint', () => matt('#ffffff', { vertexColors: true, roughness: 0.6 }));
  const show = (name: Exclude<keyof typeof models, 'join'>, things: readonly Thing[], more: { to?: THREE.Object3D; material?: THREE.Material; shadow?: boolean; colors?: readonly THREE.Color[]; places?: THREE.Matrix4[] } = {}) => {
    if (!things.length) return;
    const { to = small, material = paint, shadow = true, colors, places = things.map((t) => placeOf(t)) } = more;
    const mesh = instanced(onceShape(`furniture ${name}`, models[name]), material, places, shadow);
    if (colors) things.forEach((_, n) => mesh.setColorAt(n, colors[n % colors.length]));
    to.add(mesh);
  };
  const signs = (name: string, make: () => THREE.BufferGeometry, material: THREE.Material, places: THREE.Matrix4[]) => {
    if (places.length) small.add(instanced(onceShape(`furniture ${name}`, make), material, places, false));
  };
  const plates: Plate[] = [];
  const both = (size: THREE.BufferGeometry, off: number) => {
    // Seen from both directions of the road
    const back = size.clone().rotateY(Math.PI);
    return [size.translate(0, 0, off), back.translate(0, 0, -off)];
  };

  show('stopPole', plan.stops);
  show('shelterFrame', plan.shelters);
  show('shelterGlass', plan.shelters, {
    shadow: false, material: once('shelter glass finish', () => matt('#b9d2d2', { transparent: true, opacity: 0.24, roughness: 0.08, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false })),
  });
  const ACROSS = Math.PI / 2;
  signs('stop face', () => models.join(both(new THREE.CircleGeometry(0.33, 28), 0.045)), stopSign(), plan.stops.map((s) => plateAt(s, 0, GROUND + 2.85, 0, ACROSS)));
  for (const stop of plan.stops) {
    const w = Math.min(2.3, Math.max(0.8, 0.24 + stop.name!.length * 0.105));
    // The plate ends above the kerb and grows away from the road.
    plates.push({ text: stop.name!, look: 'stop', w, h: 0.27, both: true, place: plateAt(stop, 0, GROUND + 2.34, 0.42 - w / 2, ACROSS) });
  }
  yield;

  show('entrance', plan.metro, { places: plan.metro.map((m) => placeOf(m, 0.02).scale(new THREE.Vector3(1, 1, m.scale))) });
  show('metroPole', plan.metroSigns);
  const underground = plan.metroSigns.filter(({ name }) => hasUnderground(name!));
  // Where both stop, the green sign hangs beside the blue one, away from the road.
  const suburban = plan.metroSigns.filter(({ name }) => hasSuburban(name!)).map((s) => (hasUnderground(s.name!) ? { ...s, ...beside(s, s.yaw, 0, -0.92) } : s));
  show('metroBox', underground);
  show('suburbanDisc', suburban);
  signs('metro face', () => models.join(both(new THREE.PlaneGeometry(0.82, 0.82), 0.09)), metroSign(false), underground.map((m) => plateAt(m, 0, GROUND + 3.25, 0, ACROSS)));
  signs('suburban face', () => models.join(both(new THREE.CircleGeometry(0.42, 28), 0.09)), metroSign(true), suburban.map((m) => plateAt(m, 0, GROUND + 3.25, 0, ACROSS)));
  for (const sign of plan.metroSigns) {
    const text = entranceName(sign.name!);
    const w = Math.min(2.4, 0.3 + text.length * 0.11);
    if (text) plates.push({ text, look: 'metro', w, h: 0.28, both: true, place: plateAt(sign, 0, GROUND + 2.62, 0.43 - w / 2, ACROSS) });
  }
  yield;

  show('canopy', plan.fuel, { places: plan.fuel.map((f) => placeOf(f).scale(new THREE.Vector3(f.scale, 1, f.scale))) });
  // Across the road, so that drivers see it from both sides
  const poles = plan.prices.map((p) => ({ ...p, yaw: p.yaw + ACROSS }));
  show('pricePole', poles);
  for (const pole of poles) {
    const text = (name: string, look: Plate['look'], up: number, h: number) => {
      for (const turn of [0, Math.PI]) {
        const at = beside(pole, pole.yaw + turn, 0, 0.1);
        plates.push({ text: name, look, w: 1.2, h, place: new THREE.Matrix4().makeRotationY(pole.yaw + turn).setPosition(at.x, up, at.z) });
      }
    };
    text(pole.name || 'Tankstelle', 'fuel', 3.85, 0.42);
    ['Diesel 1,72', 'Super E10 1,74', 'Super 1,80'].forEach((line, k) => text(line, 'price', 3.3 - k * 0.42, 0.34));
  }
  show('stele', plan.memorials);
  for (const m of plan.memorials) plates.push({ text: m.name!, look: 'memorial', w: 0.66, h: 0.2, place: plateAt(m, 0, GROUND + 1.35, 0.14) });
  if (plates.length) small.add(platesOf(plates));
  yield;

  show('fountain', plan.fountains);
  show('water', plan.fountains, { shadow: false, material: once('fountain water finish', () => matt('#4f7f8c', { roughness: 0.12, metalness: 0.25 })) });
  show('clockPole', plan.clocks);
  signs('clock face', () => models.join(both(new THREE.CircleGeometry(0.38, 24), 0.125)), clockFace(), plan.clocks.map((c) => plateAt(c, 0, GROUND + 3.6, 0)));
  show('columnBody', plan.columns);
  show('columnPosters', plan.columns, { material: posters() });
  show('container', plan.recycling, { colors: CONTAINERS });
  yield;

  show('postBox', plan.post, { to: tiny });
  show('cabinet', plan.cabinets, { to: tiny });
  show('seat', plan.benches, { to: tiny });
  show('bin', plan.bins, { to: tiny });
  show('bollard', plan.bollards, { to: tiny, shadow: false });
  yield;
  show('hoop', plan.hoops, { to: tiny, shadow: false });
  show('bicycle', plan.bicycles, { to: tiny, colors: BICYCLES });

  const { size } = town.squares;
  const outside = (at: number, from: number) => Math.max(0, from - at, at - from - size);
  return (x, z) => (tiny.visible = Math.hypot(outside(x, square.x), outside(z, square.z)) < TINY);
}

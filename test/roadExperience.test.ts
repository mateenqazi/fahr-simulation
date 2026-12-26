import { expect, it } from 'vitest';
import { Drive } from '../src/app/Drive';
import { impact } from '../src/core/car/impact';
import { stepCar, type CarState } from '../src/core/car';
import { roadStudy, studyRoute } from '../src/core/roadStudy';
import { mappedExits, turnInto, PRACTICE_TOWN } from '../src/core/town';
import { surfaceFeatures, surfaceHeight } from '../src/core/town/roadSurface';
import { Suspension } from '../src/render/Suspension';
import { frankfurt } from './helpers/city';

const car = (speed: number): CarState => ({ x: 0, z: 0, heading: 0, speed, steer: 0, reverse: false });
const city = frankfurt();
it('uses the mapped Frankfurt approach and hides the planned exit until announced', () => {
  const link = city.network.links.find(l => !l.closed && l.lanes.length > 1 && l.arrival.turnLanes &&
    l.path.length > l.to.reach + 16 && mappedExits(l, l.arrival.turnLanes)?.[0].some(e => e.road.name && !mappedExits(l, l.arrival.turnLanes!)![1].includes(e)))!;
  const lanes = mappedExits(link, link.arrival.turnLanes!)!;
  const exit = lanes[0].find(e => e.road.name && !lanes[1].includes(e))!;
  const plan = { link, exit, turn: turnInto(link, exit), announced: false };
  const at = link.path.length - link.to.reach - 12;
  expect(roadStudy(link, at, link.lanes[1], plan)?.title).not.toContain('Spur');
  plan.announced = true;
  const guide = roadStudy(link, at, link.lanes[0], plan)!;
  expect(guide.detail).toContain(exit.road.name);
  expect(guide.title).toContain('Spur rechts ✓');
  expect(roadStudy(link, at, link.lanes[1], plan)?.title).not.toContain('✓');
  expect(roadStudy(link, link.path.length, 0, plan)).toBeNull();
});
it('shows STOP and right-before-left only on their own approaches', () => {
  for (const [control, text] of [['stop', 'STOP'], ['right', 'Rechts vor links'], ['light', 'Ampel']]) {
    const link = city.network.links.find(l => !l.closed && l.arrival.control === control && l.path.length > 40 && l.limits.length === 1)!;
    expect(roadStudy(link, link.path.length - link.to.reach - 8, link.lanes[0], null)?.title).toContain(text);
  }
});
it('uses the oncoming section of the selected direction for limit changes', () => {
  const l = city.network.links.find(l => !l.closed && l.limits.some(([s]) => s > 20 && s < l.path.length - l.to.reach))!;
  const [s, limit] = l.limits.find(([at]) => at > 20 && at < l.path.length - l.to.reach)!;
  expect(roadStudy(l, s - 1, l.lanes[0], null)?.title).toContain(limit + ' km/h');
});
it('gives a jolt at the drawn manhole and settles on level road', () => {
  const road = PRACTICE_TOWN.network.roads.find(r => surfaceFeatures(r, PRACTICE_TOWN).some(f => f.kind === 'manhole'))!;
  const features = surfaceFeatures(road, PRACTICE_TOWN);
  const cover = features.find(f => f.kind === 'manhole')!;
  expect(surfaceHeight(cover, features)).toBeLessThan(0);
  const c = { ...car(8), heading: -cover.turn, x: cover.x - 0.77 * cover.cos + 2.2 * cover.sin, z: cover.z + 0.77 * cover.sin + 2.2 * cover.cos };
  const pulses = [];
  for (let k = 0; k < 120; k++) {
    stepCar(c, { throttle: 0, brake: 0, steer: 0, simulation: true }, 1 / 120);
    pulses.push(c.motion!.jolt);
  }
  expect(Math.max(...pulses.slice(0, 25))).toBeGreaterThan(0.008);
  expect(pulses[119]).toBeLessThan(0.003);
});
it('distinguishes a parking tap, a glancing blow and a fast head-on closing speed', () => {
  expect(impact(car(2)).glass).toBe(0);
  expect(impact(car(15), { x: 3, z: -0.5 }).glass).toBe(0);
  expect(impact(car(9), { x: 0, z: -4, heading: 0, speed: 8 }).glass).toBe(0);
  expect(impact(car(9), { x: 0, z: -4, heading: Math.PI, speed: 8 }).glass).toBe(2);
  expect(impact(car(-12)).glass).toBe(0);
});
it('keeps glass damage after a hard building strike and lets the suspension settle', () => {
  const drive = new Drive('free');
  drive.traffic.cars.length = 0;
  Object.assign(drive.car, { heading: Math.PI / 2, handbrake: false, speed: 19 });
  const s = new Suspension();
  for (let i = 0; i < 180 && !drive.car.impact; i++)
    drive.update(1 / 60, { throttle: 0, steer: 0, brake: 0 }, { look: 0, mirror: false });
  expect(drive.car.glass).toBe(2);
  s.update(0.04, drive.car);
  expect(s.pitch).toBeLessThan(-0.02);
  for (let i = 0; i < 180; i++) s.update(1 / 60, drive.car);
  expect(Math.abs(s.pitch)).toBeLessThan(0.001);
  expect(new Drive('free').car.glass).toBeUndefined();
});

it('ends the preview at the selected pin without teaching the next junction or later limit', () => {
  const link = city.network.links.find(l => !l.closed && l.limits.length === 2 && l.limits[1][0] > 30 && l.limits[0][1] !== l.limits[1][1])!;
  const end = link.limits[1][0] - 5;
  const [last] = studyRoute([link], 2, end);
  expect(last.limits).toContain(link.limits[0][1] + ' km/h');
  expect(last.limits).not.toContain('→');
  expect(last.point).toEqual(link.path.pose(end));
  expect(last.action).toBe('Destination');
  expect(last.notes).toBe(link.road.oneway ? 'One-way' : '');
});

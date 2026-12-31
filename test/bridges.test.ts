import { expect, it } from 'vitest';
import { frankfurt } from './helpers/city';
import { bridgeMesh } from '../src/render/town/bridges';
import { exitsOf, LEVELS } from '../src/core/town';
import { Traffic, TrafficCar } from '../src/core/traffic';
import { mustGiveWay, waysMeet } from '../src/core/traffic/priority';
import { seeded } from '../src/core/random';

const town = frankfurt();
const { bridges } = town;

it('builds one span per verified through crossing and preserves unresolved ramp connections', () => {
  expect(bridges.spans.map(b => b.left.from.id)).toEqual(LEVELS.filter(p => !p.isOpen).map(p => p.node));
  expect(bridges.spans.find(b => b.left.from.id === 5391)?.left.road.name).toMatch(/Emser/);
  for (const span of bridges.spans) {
    for (const arm of span.left.from.arms) {
      expect(exitsOf(arm.in).some(l => span.below.includes(l) !== span.below.includes(arm.out))).toBe(false);
    }
    const mesh = bridgeMesh(span);
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox!.max.y).toBeCloseTo(6.38);
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

for (const span of bridges.spans) {
  it('keeps vehicles on their own road at crossing ' + span.left.from.id, () => {
    const upper = span.path.pose(span.centre);
    const lower = span.below[0].path.pose(0);
    expect(bridges.at(upper)?.up).toBeCloseTo(5.6);
    expect(bridges.at(lower)).toBeUndefined();
    expect(bridges.apart(upper, lower)).toBe(true);
    const traffic = new Traffic(seeded(4), undefined, 1, 0, town);
    const other = new TrafficCar('hatchback', town.network, span.below[0], 0, 1, seeded(4));
    Object.assign(other, lower);
    traffic.cars.push(other);
    const approaches = span.left.from.arms.filter(a => !a.in.closed && exitsOf(a.in).length).map(a => new TrafficCar('hatchback', town.network, a.in, 0, 1, seeded(4)).approach);
    const a = approaches.find(p => p.arrival.level === 1)!;
    const b = approaches.find(p => p.arrival.level === 2)!;
    expect(waysMeet(a, b)).toBe(false);
    expect(mustGiveWay(a, b)).toBe(false);
    expect(mustGiveWay(b, a)).toBe(false);
    expect(traffic.hit({ ...upper, speed: 0 })).toBeUndefined();
    expect(traffic.hit({ ...lower, speed: 0 })).toBe(other);
    expect(bridges.hitsEdge(upper, lower)).toBe(true);
    expect(bridges.hitsEdge(span.path.beside(span.centre, span.half - 1), span.path.beside(span.centre, span.half - .6))).toBe(true);
    for (const link of [span.left, span.right]) {
      for (const offset of link.lanes) for (let s = 0; s < 12; s++) {
        expect(bridges.at(link.path.beside(s, offset))?.up).toBeGreaterThan(3.5);
      }
    }
    for (const link of span.below) {
      for (let s = 0; s < 20; s++) expect(bridges.at(link.path.pose(s))).toBeUndefined();
    }
  });

  it('climbs continuously in both directions at crossing ' + span.left.from.id, () => {
    expect(span.height(span.start)).toBeCloseTo(0);
    expect(span.height(span.end)).toBeCloseTo(0);
    for (let s = span.start + .5; s < span.end; s += 1) {
      const pose = span.path.pose(s);
      const sample = bridges.at(pose)!;
      expect(sample.up).toBeCloseTo(span.height(s), 4);
      expect(sample.grade).toBeCloseTo(-bridges.at({ ...pose, heading: pose.heading + Math.PI })!.grade);
      expect(Math.abs(sample.grade)).toBeLessThan(.3);
    }
  });
}

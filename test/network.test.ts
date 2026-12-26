import { describe, expect, it } from 'vitest';
import { seeded } from '../src/core/random';
import { curve, exitsOf, facesOf, islandOf, lanePath, lawnOf, Network, outline, PRACTICE_TOWN, type Point, type Town } from '../src/core/town';
import { frankfurt } from './helpers/city';
import { AVENUE_TOWN } from './helpers/avenueTown';
import { CROOKED_TOWN } from './helpers/crookedTown';
import { ROUND_TOWN } from './helpers/roundTown';

const TOWNS: [string, Town][] = [['practice town', PRACTICE_TOWN], ['crooked town', CROOKED_TOWN], ['avenue town', AVENUE_TOWN], ['round town', ROUND_TOWN], ['whole city of Frankfurt', frankfurt()]];

const isIn = (p: Point, shape: Point[]) => {
  let inside = false;
  shape.forEach((a, k) => {
    const b = shape[(k + 1) % shape.length];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  });
  return inside;
};

describe.each(TOWNS)('the roads of the %s', (_name, town) => {
  const { network, buildings } = town;

  it('hold every lane and every way through a junction', () => {
    for (const link of network.links) {
      if (link.closed) continue;
      for (let n = 1; n < link.lanes.length; n++) for (let s = 0; s <= lanePath(link, n).length; s += 0.5) expect(network.onRoad(lanePath(link, n).pose(s))).toBe(true);
      const lane = lanePath(link);
      for (let s = 0; s <= lane.length; s += 0.5) expect(network.onRoad(lane.pose(s))).toBe(true);
      for (const exit of exitsOf(link)) for (const p of curve(link, exit)) expect(network.onRoad(p), `${link.id} to ${exit.id}`).toBe(true);
    }
  });

  it('are drawn exactly where the rules see them', () => {
    const faces = facesOf(network);
    expect(faces.filter((f) => f.isOutside)).toHaveLength(1);
    // Every piece of land between roads: roads - junctions + 1
    expect(faces).toHaveLength(network.roads.length - network.nodes.length + 2);
    const shapes = faces.map((f) => ({ line: outline(f, 0, 5), isOutside: f.isOutside }));
    const islands = network.nodes.flatMap((n) => (n.round ? [islandOf(n, n.round)] : []));
    const isDrawn = (p: Point) => !shapes.some(({ line, isOutside }) => isIn(p, line) !== isOutside) && !islands.some((line) => isIn(p, line));
    const random = seeded(5);
    let wrong = 0;
    // Asking all lines of a whole city takes long.
    for (let k = 0; k < (town.squares ? 1500 : 40000); k++) {
      const p = { x: town.middle.x + (random() - 0.5) * (town.size + 40), z: town.middle.z + (random() - 0.5) * (town.size + 40) };
      if (isDrawn(p) === network.onRoad(p)) continue;
      // Only the edge itself may differ, by the few centimetres between the points of a curve.
      const isEdge = [[0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.12]].some(([x, z]) => network.onRoad({ x: p.x + x, z: p.z + z }) !== network.onRoad(p));
      if (!isEdge) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it('have a pavement around them that never covers the road', () => {
    const onRoad = { yes: 0, no: 0 };
    const behind = { yes: 0, no: 0 };
    for (const face of facesOf(network)) {
      const kerb = outline(face, 0.2, 4.8);
      const lawn = lawnOf(face, kerb) ?? [];
      // Seen from the road, the lawn begins behind the kerb.
      // Asking all points of the line around a whole city takes long.
      if (lawn.length > 5000) continue;
      for (const p of lawn) behind[isIn(p, kerb) !== face.isOutside ? 'yes' : 'no']++;
      for (const p of kerb) onRoad[network.onRoad(p) ? 'yes' : 'no']++;
    }
    expect(behind.no / (behind.yes + behind.no)).toBeLessThanOrEqual(town.squares ? 0.001 : 0);
    // In a real city, a few corners of very wide junctions touch the next junction.
    expect(onRoad.yes / (onRoad.yes + onRoad.no)).toBeLessThanOrEqual(town.squares ? 0.001 : 0);
  });

  it('are free of houses', () => {
    if (town.squares || !buildings.length) return; // see frankfurt.test.ts
    expect(buildings.length).toBeGreaterThan(20);
    for (const link of network.links) {
      if (link.closed) continue;
      for (let n = 1; n < link.lanes.length; n++) for (let s = 0; s <= lanePath(link, n).length; s += 0.5) expect(network.onRoad(lanePath(link, n).pose(s))).toBe(true);
      const lane = lanePath(link);
      for (let s = 0; s <= lane.length; s += 1) for (const side of [-2, 0, 2]) expect(town.hitsBuilding(lane.beside(s, side))).toBe(false);
    }
  });
});

describe('a network', () => {
  it('refuses a road without room between its junctions', () => {
    const node = (x: number) => ({ x, z: 0, control: 'right' as const });
    expect(() => new Network([node(0), node(12)], [{ from: 0, to: 1, limit: 50 }])).toThrow('Road 0');
  });
});

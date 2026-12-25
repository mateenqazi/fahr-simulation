import { describe, expect, it } from 'vitest';
import { exitsOf } from '../src/core/exam';
import { seeded } from '../src/core/random';
import { curve, facesOf, lanePath, Network, outline, PRACTICE_TOWN, type Point, type Town } from '../src/core/town';
import { FRANKFURT } from '../src/core/town/frankfurt';
import { CROOKED_TOWN } from './helpers/crookedTown';

const TOWNS: [string, Town][] = [['practice town', PRACTICE_TOWN], ['crooked town', CROOKED_TOWN], ['Frankfurt Westend', FRANKFURT]];

const isIn = (p: Point, shape: Point[]) => {
  let inside = false;
  shape.forEach((a, k) => {
    const b = shape[(k + 1) % shape.length];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  });
  return inside;
};

describe.each(TOWNS)('the roads of the %s', (_name, town) => {
  const { network, buildings, blocks } = town;

  it('hold every lane and every way through a junction', () => {
    for (const link of network.links) {
      if (link.closed) continue;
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
    const shapes = faces.map((f) => ({ line: outline(f, 4, 5), isOutside: f.isOutside }));
    const isDrawn = (p: Point) => !shapes.some(({ line, isOutside }) => isIn(p, line) !== isOutside);
    const random = seeded(5);
    let wrong = 0;
    for (let k = 0; k < 40000; k++) {
      const p = { x: town.middle.x + (random() - 0.5) * (town.size + 40), z: town.middle.z + (random() - 0.5) * (town.size + 40) };
      if (isDrawn(p) === network.onRoad(p)) continue;
      // Only the edge itself may differ, by the few centimetres between the points of a curve.
      const isEdge = [[0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.12]].some(([x, z]) => network.onRoad({ x: p.x + x, z: p.z + z }) !== network.onRoad(p));
      if (!isEdge) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it('have a pavement around them that never covers the road', () => {
    for (const face of facesOf(network)) {
      const [kerb, lawn] = [outline(face, 4.2, 4.8), outline(face, 7.5, 0)];
      // Seen from the road, the lawn begins behind the kerb.
      for (const p of lawn) expect(isIn(p, kerb), `${p.x.toFixed()}, ${p.z.toFixed()} beside ${face.links[0].road.name}`).toBe(!face.isOutside);
      for (const p of kerb) expect(network.onRoad({ x: p.x, z: p.z })).toBe(false);
    }
  });

  it('are free of houses', () => {
    expect(buildings.length + blocks.length).toBeGreaterThan(20);
    for (const link of network.links) {
      if (link.closed) continue;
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
